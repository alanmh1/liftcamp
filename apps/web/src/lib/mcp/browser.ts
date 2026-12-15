/**
 * True when a person opened an MCP endpoint in a browser tab, as opposed to an
 * MCP client talking to it. Directories that list the connector link straight
 * to /mcp/claude, and a browser GET there used to show a raw JSON-RPC
 * "Method not allowed" error.
 *
 * MCP clients never match: they POST, or they GET with
 * Accept: text/event-stream to ask for a stream.
 */
export function isBrowserVisit(request: Request): boolean {
  if (request.method !== "GET" && request.method !== "HEAD") return false;
  const accept = (request.headers.get("accept") ?? "").toLowerCase();
  if (accept.includes("text/event-stream")) return false;
  return accept.includes("text/html");
}

/** Where browser visitors to an MCP endpoint are sent: the page about the connector. */
export const MCP_LANDING_PATH = "/mcp";
