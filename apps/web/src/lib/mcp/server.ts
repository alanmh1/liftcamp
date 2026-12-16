import {
  createMcpHandler,
  isLegacyRequest,
  McpServer,
  WebStandardStreamableHTTPServerTransport,
  type McpHttpHandler,
} from "@modelcontextprotocol/server";
import { supabaseCatalog, type Catalog } from "./catalog";
import type { McpSource } from "./links";
import { registerTools } from "./tools";

/** Requests over this are refused before the SDK sees them. */
export const MAX_BODY_BYTES = 64 * 1024;

export const CORS_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
  // Mcp-Method and Mcp-Name are sent by 2026-07-28 clients.
  "Access-Control-Allow-Headers":
    "Content-Type, Accept, Mcp-Session-Id, Mcp-Protocol-Version, Mcp-Method, Mcp-Name",
  "Access-Control-Expose-Headers": "Mcp-Session-Id",
};

const INSTRUCTIONS =
  "LiftCamp is a strength training app for people in their first six months of lifting. These tools read its public catalog: routines, exercise guides, exercise swaps and strength levels. Answers are general fitness information, not medical or injury advice. Each result ends with a link to start in LiftCamp; keep it when you answer.";

export function withCors(res: Response): Response {
  const headers = new Headers(res.headers);
  for (const [k, v] of Object.entries(CORS_HEADERS)) headers.set(k, v);
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
}

function jsonError(status: number, message: string, extra: Record<string, string> = {}): Response {
  return new Response(
    JSON.stringify({ jsonrpc: "2.0", error: { code: -32000, message }, id: null }),
    {
      status,
      headers: { "Content-Type": "application/json", ...extra },
    },
  );
}

// ---------------------------------------------------------------------------
// Rate limit: a token bucket per IP per function instance. A backstop only;
// the data is public and Vercel spreads load across instances.
// ---------------------------------------------------------------------------

const BUCKET_SIZE = 60;
const REFILL_PER_MS = BUCKET_SIZE / 60_000;
const MAX_TRACKED_IPS = 10_000;
const buckets = new Map<string, { tokens: number; at: number }>();

export function clientIp(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for");
  return forwarded?.split(",")[0]?.trim() || request.headers.get("x-real-ip") || "unknown";
}

/** Seconds to wait, or 0 when the request may go ahead. */
export function takeToken(ip: string, now = Date.now()): number {
  if (buckets.size > MAX_TRACKED_IPS) buckets.clear();
  const b = buckets.get(ip) ?? { tokens: BUCKET_SIZE, at: now };
  b.tokens = Math.min(BUCKET_SIZE, b.tokens + (now - b.at) * REFILL_PER_MS);
  b.at = now;
  buckets.set(ip, b);
  if (b.tokens >= 1) {
    b.tokens -= 1;
    return 0;
  }
  return Math.ceil((1 - b.tokens) / REFILL_PER_MS / 1000);
}

export function resetRateLimit(): void {
  buckets.clear();
}

// ---------------------------------------------------------------------------
// Refusals: one log line per 4xx or 5xx, so Vercel's request log explains
// itself. Vercel keeps no request bodies, and without this a refused MCP
// request shows only a status code.
// ---------------------------------------------------------------------------

/** The JSON-RPC method names in a parsed body, for the refusal log. */
export function rpcMethods(body: unknown): string[] {
  const items = Array.isArray(body) ? body : [body];
  return items
    .map((m) => (m && typeof m === "object" ? (m as { method?: unknown }).method : undefined))
    .filter((m): m is string => typeof m === "string")
    .slice(0, 10);
}

/** What the refusal log records. Headers and method names only, never params. */
export function refusalRecord(
  request: Request,
  status: number,
  reason: string,
  body?: unknown,
): Record<string, unknown> {
  const h = request.headers;
  return {
    mcp_refused: status,
    method: request.method,
    reason: reason.slice(0, 300),
    rpc: rpcMethods(body),
    ua: (h.get("user-agent") ?? "").slice(0, 120),
    accept: (h.get("accept") ?? "").slice(0, 120),
    protocol: h.get("mcp-protocol-version"),
    session: h.has("mcp-session-id"),
    contentType: h.get("content-type"),
    length: h.get("content-length"),
  };
}

async function logRefusal(request: Request, res: Response, body?: unknown): Promise<Response> {
  if (res.status < 400) return res;
  try {
    // Read the reason from a copy so the response body still reaches the
    // caller. Awaited so the line is written before the function is frozen.
    const text = await res.clone().text();
    let reason = text;
    try {
      reason = JSON.parse(text)?.error?.message ?? text;
    } catch {
      // not JSON: log the raw text
    }
    console.warn(JSON.stringify(refusalRecord(request, res.status, reason, body)));
  } catch {
    // logging must never break a response
  }
  return res;
}

// ---------------------------------------------------------------------------
// The MCP handler
// ---------------------------------------------------------------------------

function buildServer(source: McpSource, catalog: Catalog): McpServer {
  const server = new McpServer(
    {
      name: "liftcamp",
      title: "LiftCamp",
      version: "1.0.0",
      websiteUrl: "https://liftcamp.app/mcp",
    },
    { instructions: INSTRUCTIONS },
  );
  registerTools(server, source, catalog);
  // The tool list is fixed, so say so. Registering a tool advertises
  // tools.listChanged, and a 2026-07-28 client answers that by opening a
  // subscriptions/listen stream, which a serverless function holds open
  // until the platform kills it (300 seconds on Vercel, every connection).
  server.server.registerCapabilities({ tools: { listChanged: false } });
  return server;
}

/**
 * 2026-07-28 requests: the library's per-request handler, strict (it never
 * serves the older protocol itself). Built once per source and reused.
 */
function createModernHandler(source: McpSource, catalog: Catalog): McpHttpHandler {
  return createMcpHandler(() => buildServer(source, catalog), {
    legacy: "reject",
    maxRequestBodySize: MAX_BODY_BYTES,
    onerror: (error) => console.warn("mcp handler", error.message),
  });
}

const modernHandlers = new Map<McpSource, McpHttpHandler>();

// A caller passing its own catalog (the tests) gets a fresh handler.
function modernHandlerFor(source: McpSource, catalog: Catalog): McpHttpHandler {
  if (catalog !== supabaseCatalog) return createModernHandler(source, catalog);
  let handler = modernHandlers.get(source);
  if (!handler) {
    handler = createModernHandler(source, catalog);
    modernHandlers.set(source, handler);
  }
  return handler;
}

/**
 * 2025-era requests (the initialize handshake and everything after it):
 * stateless Streamable HTTP as before, one server and transport per request,
 * a single JSON response and no session id.
 */
async function handleLegacy(
  request: Request,
  parsedBody: unknown,
  source: McpSource,
  catalog: Catalog,
): Promise<Response> {
  const server = buildServer(source, catalog);
  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  });
  await server.connect(transport);
  try {
    return await transport.handleRequest(request, { parsedBody });
  } finally {
    await server.close();
  }
}

const LISTEN_METHOD = "subscriptions/listen";

/** A JSON-RPC "method not found" for a subscriptions/listen request. */
function listenRefusal(body: unknown): Response {
  const first = Array.isArray(body) ? body[0] : body;
  const id = first && typeof first === "object" ? ((first as { id?: unknown }).id ?? null) : null;
  return new Response(
    JSON.stringify({
      jsonrpc: "2.0",
      id,
      error: {
        code: -32601,
        message:
          "Method not found: this server's tools never change, so it offers no subscriptions",
      },
    }),
    { status: 200, headers: { "Content-Type": "application/json" } },
  );
}

// ---------------------------------------------------------------------------
// One request
// ---------------------------------------------------------------------------

/**
 * Serves both protocol eras from the same four tools: 2026-07-28 requests
 * through the library's per-request handler, and 2025-era clients through the
 * stateless path above. No session id either way. GET is refused with 405, which the spec allows for a server
 * that offers no standalone SSE stream; in stateless mode the stream would
 * have nothing to send and would hold the function open.
 */
export async function handleMcpRequest(
  request: Request,
  source: McpSource,
  catalog: Catalog = supabaseCatalog,
): Promise<Response> {
  if (request.method === "OPTIONS")
    return new Response(null, { status: 204, headers: CORS_HEADERS });

  const wait = takeToken(clientIp(request));
  if (wait > 0)
    return withCors(jsonError(429, "Too many requests", { "Retry-After": String(wait) }));

  if (request.method === "GET") {
    return logRefusal(
      request,
      withCors(jsonError(405, "Method not allowed", { Allow: "POST, DELETE, OPTIONS" })),
    );
  }

  let parsedBody: unknown;
  if (request.method === "POST") {
    const declared = Number(request.headers.get("content-length") ?? 0);
    if (declared > MAX_BODY_BYTES) return withCors(jsonError(413, "Request too large"));
    const raw = await request.text();
    if (new TextEncoder().encode(raw).byteLength > MAX_BODY_BYTES) {
      return withCors(jsonError(413, "Request too large"));
    }
    try {
      parsedBody = JSON.parse(raw);
    } catch {
      return logRefusal(
        request,
        withCors(
          new Response(
            JSON.stringify({
              jsonrpc: "2.0",
              error: { code: -32700, message: "Parse error" },
              id: null,
            }),
            {
              status: 400,
              headers: { "Content-Type": "application/json" },
            },
          ),
        ),
      );
    }
  }

  // Nothing here ever changes, so there is nothing to subscribe to. Answer a
  // subscription request at once instead of opening a stream that would run
  // until the platform's timeout. Logged, since a client should not send one
  // now that listChanged is off.
  if (rpcMethods(parsedBody).includes(LISTEN_METHOD)) {
    console.warn(
      JSON.stringify(refusalRecord(request, 200, "subscriptions not offered", parsedBody)),
    );
    return withCors(listenRefusal(parsedBody));
  }

  // The library's own classifier decides the era, so this routing can never
  // disagree with how its handler would have routed the request.
  const res = (await isLegacyRequest(request, parsedBody))
    ? await handleLegacy(request, parsedBody, source, catalog)
    : await modernHandlerFor(source, catalog).fetch(request, { parsedBody });
  return logRefusal(request, withCors(res), parsedBody);
}
