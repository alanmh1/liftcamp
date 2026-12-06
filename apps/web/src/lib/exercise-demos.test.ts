import { describe, expect, it } from "vitest";
import { demoFileUrl } from "./exercise-demos";

const BUCKET = "/storage/v1/object/public/exercise-demos/";

describe("demoFileUrl", () => {
  it("puts the revision in the file name", () => {
    expect(demoFileUrl("barbell-bench-press", "male", "mp4", "v2")).toMatch(
      new RegExp(`${BUCKET}barbell-bench-press-male-v2\\.mp4$`),
    );
    expect(demoFileUrl("leg-press", "female", "webp", "v2")).toMatch(
      new RegExp(`${BUCKET}leg-press-female-v2\\.webp$`),
    );
  });

  it("falls back to the unversioned name without a revision", () => {
    expect(demoFileUrl("leg-press", "male", "mp4")).toMatch(
      new RegExp(`${BUCKET}leg-press-male\\.mp4$`),
    );
    expect(demoFileUrl("leg-press", "male", "webp", "")).toMatch(
      new RegExp(`${BUCKET}leg-press-male\\.webp$`),
    );
  });

  it("adds no query string", () => {
    expect(demoFileUrl("leg-press", "male", "mp4", "v2")).not.toContain("?");
  });
});
