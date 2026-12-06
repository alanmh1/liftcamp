import { describe, expect, it } from "vitest";
import { pacificLocalToIso, parseYouTubeId, shortIsLive, toPacificLocal } from "./youtube-short";

const ID = "dQw4w9WgXcQ";

describe("parseYouTubeId", () => {
  it.each([
    [ID],
    [`  ${ID}  `],
    [`https://www.youtube.com/shorts/${ID}`],
    [`https://youtube.com/shorts/${ID}?feature=share`],
    [`youtube.com/shorts/${ID}`],
    [`https://m.youtube.com/shorts/${ID}`],
    [`https://youtu.be/${ID}`],
    [`https://youtu.be/${ID}?si=abc123`],
    [`https://www.youtube.com/watch?v=${ID}`],
    [`https://www.youtube.com/watch?feature=share&v=${ID}&t=4s`],
    [`https://www.youtube.com/embed/${ID}`],
    [`https://www.youtube-nocookie.com/embed/${ID}?autoplay=1`],
  ])("reads %s", (input) => {
    expect(parseYouTubeId(input)).toBe(ID);
  });

  it("keeps - and _ in an ID", () => {
    expect(parseYouTubeId("https://youtu.be/a-b_c-d_e-f")).toBe("a-b_c-d_e-f");
  });

  it.each([
    [""],
    ["   "],
    ["dQw4w9WgXc"],
    ["dQw4w9WgXcQQ"],
    ["dQw4w9Wg!cQ"],
    [`https://vimeo.com/shorts/${ID}`],
    [`https://www.youtube.com/@liftcamp`],
    [`https://www.youtube.com/watch?list=${ID}`],
    [`https://www.youtube.com/shorts/`],
    ["not a url at all"],
  ])("refuses %j", (input) => {
    expect(parseYouTubeId(input)).toBeNull();
  });
});

describe("shortIsLive", () => {
  const now = Date.parse("2026-12-06T12:00:00Z");

  it("needs an ID and a time", () => {
    expect(shortIsLive({ youtube_short_id: null, youtube_short_published_at: null }, now)).toBe(
      false,
    );
    expect(shortIsLive({ youtube_short_id: ID, youtube_short_published_at: null }, now)).toBe(
      false,
    );
    expect(
      shortIsLive(
        { youtube_short_id: null, youtube_short_published_at: "2026-12-01T00:00:00Z" },
        now,
      ),
    ).toBe(false);
  });

  it("waits for the public time", () => {
    const at = (t: string) =>
      shortIsLive({ youtube_short_id: ID, youtube_short_published_at: t }, now);
    expect(at("2026-12-06T11:59:59Z")).toBe(true);
    expect(at("2026-12-06T12:00:00Z")).toBe(true);
    expect(at("2026-12-06T12:00:01Z")).toBe(false);
    expect(at("2026-12-06 04:00:00-08")).toBe(true);
    expect(at("garbage")).toBe(false);
  });
});

describe("Pacific datetime-local", () => {
  it("reads a summer and a winter time", () => {
    expect(pacificLocalToIso("2026-07-01T09:30")).toBe("2026-07-01T16:30:00.000Z");
    expect(pacificLocalToIso("2026-12-06T09:30")).toBe("2026-12-06T17:30:00.000Z");
  });

  it("writes an instant as Pacific wall time", () => {
    expect(toPacificLocal(Date.parse("2026-07-01T16:30:00Z"))).toBe("2026-07-01T09:30");
    expect(toPacificLocal(Date.parse("2026-12-06T07:05:00Z"))).toBe("2026-12-05T23:05");
  });

  it("round-trips", () => {
    for (const v of ["2026-03-08T01:30", "2026-11-01T12:00", "2027-01-01T00:00"]) {
      expect(toPacificLocal(Date.parse(pacificLocalToIso(v)!))).toBe(v);
    }
  });

  it("refuses junk", () => {
    expect(pacificLocalToIso("")).toBeNull();
    expect(pacificLocalToIso("tomorrow")).toBeNull();
  });
});
