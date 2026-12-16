import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { beforeEach, describe, expect, it } from "vitest";
import { ex, fakeCatalog } from "./fixtures.test-helpers";
import { handleMcpRequest, resetRateLimit } from "./server";

// Real MCP clients talking to the real handler, in process. This is the guard
// against the endpoint falling behind the protocol again: in Dec 2026 Claude's
// client moved to 2026-07-28 and every new connection began with a refused
// request, because the server only spoke the 2025 revisions.

type Seen = { method: string; status: number; rpc: string };
type Negotiation = "legacy" | "auto" | { pin: string };

const TOOL_NAMES = ["exercise_guide", "exercise_swaps", "find_routine", "strength_level"];

async function session(mode: Negotiation, opts: { watchTools?: boolean } = {}) {
  const catalog = fakeCatalog([ex("Barbell Squat")], { routines: [] });
  const seen: Seen[] = [];
  const fetchImpl = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const request = new Request(input, init);
    let rpc = "";
    try {
      rpc = (JSON.parse(String(init?.body ?? "")) as { method?: string }).method ?? "";
    } catch {
      // GET and DELETE carry no body
    }
    const res = await handleMcpRequest(request, "claude", catalog);
    seen.push({ method: request.method, status: res.status, rpc });
    return res;
  };
  const client = new Client(
    { name: "compat-test", version: "1.0.0" },
    {
      versionNegotiation: { mode },
      // A client that wants to hear about tool changes, the way Claude's does.
      ...(opts.watchTools ? { listChanged: { tools: { onChanged: () => {} } } } : {}),
    },
  );
  await client.connect(
    new StreamableHTTPClientTransport(new URL("http://localhost/mcp/claude"), {
      fetch: fetchImpl,
    }),
  );
  const tools = await client.listTools();
  const call = await client.callTool({
    name: "strength_level",
    arguments: { lift: "bench", weight: 135, reps: 5, sex: "male", bodyweight: 180 },
  });
  const version = client.getNegotiatedProtocolVersion();
  await client.close();
  return { seen, tools, call, version };
}

describe("MCP client compatibility", () => {
  beforeEach(() => resetRateLimit());

  it("serves a client pinned to 2026-07-28 with no refused request", async () => {
    const { seen, tools, call, version } = await session({ pin: "2026-07-28" });
    expect(version).toBe("2026-07-28");
    expect(tools.tools.map((t) => t.name).sort()).toEqual(TOOL_NAMES);
    expect(JSON.stringify(call.content)).toContain("Bench Press");
    expect(seen.filter((s) => s.status >= 400)).toEqual([]);
    expect(seen.some((s) => s.rpc === "initialize")).toBe(false);
  });

  it("lets a negotiating client settle on 2026-07-28 without falling back", async () => {
    const { seen, tools, version } = await session("auto");
    expect(version).toBe("2026-07-28");
    expect(tools.tools).toHaveLength(4);
    expect(seen.filter((s) => s.status >= 400)).toEqual([]);
    expect(seen.some((s) => s.rpc === "initialize")).toBe(false);
  });

  it("still serves a 2025-era client through the initialize handshake", async () => {
    const { seen, tools, call, version } = await session("legacy");
    expect(version).toBe("2025-11-25");
    expect(tools.tools.map((t) => t.name).sort()).toEqual(TOOL_NAMES);
    expect(JSON.stringify(call.content)).toContain("Bench Press");
    // The one refusal is the optional GET stream, which a stateless server
    // answers with 405 by design. Every POST succeeds.
    expect(seen.filter((s) => s.status >= 400)).toEqual([{ method: "GET", status: 405, rpc: "" }]);
  });
  // 16 Dec 2026: the first 2026-07-28 build advertised tools.listChanged, so
  // Claude's client opened a subscriptions/listen stream on every connection
  // and each one ran until Vercel's 300 second timeout.
  it("gives a client watching for tool changes nothing to subscribe to", async () => {
    const { seen, tools } = await session({ pin: "2026-07-28" }, { watchTools: true });
    expect(tools.tools).toHaveLength(4);
    expect(seen.map((s) => s.rpc)).not.toContain("subscriptions/listen");
    expect(seen.filter((s) => s.status >= 400)).toEqual([]);
  });

  it("answers an uninvited subscription request at once instead of streaming", async () => {
    const catalog = fakeCatalog([ex("Barbell Squat")], { routines: [] });
    const res = await handleMcpRequest(
      new Request("http://localhost/mcp/claude", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json, text/event-stream",
          "Mcp-Protocol-Version": "2026-07-28",
          "Mcp-Method": "subscriptions/listen",
        },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: "listen:0",
          method: "subscriptions/listen",
          params: {
            _meta: {
              "io.modelcontextprotocol/protocolVersion": "2026-07-28",
              "io.modelcontextprotocol/clientInfo": { name: "t", version: "1" },
              "io.modelcontextprotocol/clientCapabilities": {},
            },
            notifications: { toolsListChanged: true },
          },
        }),
      }),
      "claude",
      catalog,
    );
    expect(res.headers.get("content-type")).toBe("application/json");
    // res.json() only resolves once the body has ended, so this also proves
    // the response is not an open stream.
    const json = (await res.json()) as { id: string; error: { code: number } };
    expect(json.id).toBe("listen:0");
    expect(json.error.code).toBe(-32601);
  });
});
