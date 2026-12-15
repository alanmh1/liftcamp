import { createFileRoute } from "@tanstack/react-router";
import type {} from "@tanstack/react-start";
import { isBrowserVisit, MCP_LANDING_PATH } from "@/lib/mcp/browser";
import { isMcpSource } from "@/lib/mcp/links";
import { handleMcpRequest } from "@/lib/mcp/server";

// Remote MCP server over the public catalog, one URL per directory listing it
// (/mcp/chatgpt, /mcp/claude) so links say where a visit came from. No auth,
// no user data, read-only. The tools live in src/lib/mcp/.
async function handle({ request, params }: { request: Request; params: { source: string } }) {
  if (!isMcpSource(params.source)) return new Response("Not found", { status: 404 });
  // A person (or a search crawler) following a directory's "Visit website"
  // link gets the page about the connector, not a JSON-RPC error. 302 and
  // no-store so nothing caches the redirect for a real MCP client.
  if (isBrowserVisit(request)) {
    return new Response(null, {
      status: 302,
      headers: {
        Location: new URL(MCP_LANDING_PATH, request.url).toString(),
        "Cache-Control": "no-store",
        Vary: "Accept",
      },
    });
  }
  return handleMcpRequest(request, params.source);
}

export const Route = createFileRoute("/mcp_/$source")({
  server: {
    handlers: {
      GET: handle,
      POST: handle,
      DELETE: handle,
      OPTIONS: handle,
    },
  },
});
