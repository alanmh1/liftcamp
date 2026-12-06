// YouTube Shorts for the exercise pages: the /admin input parser and the rule
// for when a page shows its Short card.

const ID_RE = /^[A-Za-z0-9_-]{11}$/;

/**
 * The 11-character video ID from what an admin pastes: a Shorts URL, a
 * youtu.be URL, a watch URL (also embed and live URLs), or a bare ID. Null
 * when it doesn't parse. The database CHECK uses the same ID pattern.
 */
export function parseYouTubeId(input: string): string | null {
  const raw = input.trim();
  if (!raw) return null;
  if (ID_RE.test(raw)) return raw;

  let url: URL;
  try {
    url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : `https://${raw}`);
  } catch {
    return null;
  }
  const host = url.hostname.toLowerCase().replace(/^(www\.|m\.|music\.)/, "");
  const parts = url.pathname.split("/").filter(Boolean);
  let id: string | null | undefined = null;

  if (host === "youtu.be") {
    id = parts[0];
  } else if (host === "youtube.com" || host === "youtube-nocookie.com") {
    if (parts[0] === "watch") id = url.searchParams.get("v");
    else if (["shorts", "embed", "live", "v"].includes(parts[0] ?? "")) id = parts[1];
  }
  return id && ID_RE.test(id) ? id : null;
}

/** True once the exercise has a Short and its public time has passed. A Short
 *  scheduled in YouTube Studio has its ID before it goes public. */
export function shortIsLive(
  ex: { youtube_short_id: string | null; youtube_short_published_at: string | null },
  now: number = Date.now(),
): boolean {
  if (!ex.youtube_short_id || !ex.youtube_short_published_at) return false;
  const at = Date.parse(ex.youtube_short_published_at);
  return Number.isFinite(at) && at <= now;
}

// /admin's "Goes public" field is a datetime-local read as Pacific time,
// whatever the admin's own browser is set to.
const PACIFIC = "America/Los_Angeles";

function pacificParts(ms: number): Record<string, number> {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: PACIFIC,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(new Date(ms));
  const out: Record<string, number> = {};
  for (const p of parts) if (p.type !== "literal") out[p.type] = Number(p.value);
  return out;
}

/** Pacific's offset from UTC at an instant, in ms (negative: behind UTC). */
function pacificOffset(ms: number): number {
  const p = pacificParts(ms);
  const wall = Date.UTC(p.year!, p.month! - 1, p.day!, p.hour!, p.minute!, p.second!);
  return wall - Math.floor(ms / 1000) * 1000;
}

const pad = (n: number) => String(n).padStart(2, "0");

/** An instant as a datetime-local value ("YYYY-MM-DDTHH:mm") in Pacific time. */
export function toPacificLocal(ms: number): string {
  const p = pacificParts(ms);
  return `${p.year}-${pad(p.month!)}-${pad(p.day!)}T${pad(p.hour!)}:${pad(p.minute!)}`;
}

/** A datetime-local value read as Pacific time, as an ISO UTC string. Null
 *  when it doesn't parse. */
export function pacificLocalToIso(value: string): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(value.trim());
  if (!m) return null;
  const wall = Date.UTC(+m[1]!, +m[2]! - 1, +m[3]!, +m[4]!, +m[5]!, +(m[6] ?? 0));
  // Two passes settle the offset on either side of a DST change.
  let ms = wall - pacificOffset(wall);
  ms = wall - pacificOffset(ms);
  return new Date(ms).toISOString();
}
