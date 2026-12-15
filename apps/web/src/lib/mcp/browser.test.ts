import { describe, expect, it } from "vitest";
import { isBrowserVisit } from "./browser";

const req = (method: string, accept?: string) =>
  new Request("https://liftcamp.app/mcp/claude", {
    method,
    headers: accept ? { accept } : {},
  });

describe("isBrowserVisit", () => {
  it("matches a browser tab opening the endpoint", () => {
    expect(
      isBrowserVisit(req("GET", "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8")),
    ).toBe(true);
  });

  it("matches a crawler HEAD request that accepts HTML", () => {
    expect(isBrowserVisit(req("HEAD", "text/html"))).toBe(true);
  });

  it("leaves an MCP client asking for a stream alone", () => {
    expect(isBrowserVisit(req("GET", "text/event-stream"))).toBe(false);
    expect(isBrowserVisit(req("GET", "application/json, text/event-stream"))).toBe(false);
  });

  it("leaves a stream request alone even if it also lists HTML", () => {
    expect(isBrowserVisit(req("GET", "text/html, text/event-stream"))).toBe(false);
  });

  it("leaves POST, DELETE and OPTIONS alone", () => {
    for (const m of ["POST", "DELETE", "OPTIONS"]) {
      expect(isBrowserVisit(req(m, "text/html"))).toBe(false);
    }
  });

  it("leaves requests with no Accept header or a wildcard alone", () => {
    expect(isBrowserVisit(req("GET"))).toBe(false);
    expect(isBrowserVisit(req("GET", "*/*"))).toBe(false);
  });
});
