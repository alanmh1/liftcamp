import { describe, expect, it } from "vitest";
import { refusalRecord, rpcMethods } from "./server";

describe("rpcMethods", () => {
  it("reads the method from a single message", () => {
    expect(rpcMethods({ jsonrpc: "2.0", id: 1, method: "tools/list" })).toEqual(["tools/list"]);
  });

  it("reads every method from a batch and skips junk", () => {
    expect(rpcMethods([{ method: "initialize" }, null, 4, { id: 2 }, { method: "ping" }])).toEqual([
      "initialize",
      "ping",
    ]);
  });

  it("returns nothing for a missing body", () => {
    expect(rpcMethods(undefined)).toEqual([]);
  });
});

describe("refusalRecord", () => {
  it("records headers and method names, never params", () => {
    const request = new Request("https://liftcamp.app/mcp/claude", {
      method: "POST",
      headers: {
        "user-agent": "Claude-User",
        accept: "application/json, text/event-stream",
        "mcp-protocol-version": "2099-01-01",
        "mcp-session-id": "abc",
        "content-type": "application/json",
      },
    });
    const body = {
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: { name: "x", arguments: { secret: "s" } },
    };
    const record = refusalRecord(request, 400, "Bad Request: Unsupported protocol version", body);
    expect(record).toMatchObject({
      mcp_refused: 400,
      method: "POST",
      reason: "Bad Request: Unsupported protocol version",
      rpc: ["tools/call"],
      ua: "Claude-User",
      protocol: "2099-01-01",
      session: true,
    });
    expect(JSON.stringify(record)).not.toContain("secret");
    expect(JSON.stringify(record)).not.toContain("abc");
  });
});
