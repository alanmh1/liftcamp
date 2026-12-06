import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { pacificLocalToIso, parseYouTubeId, toPacificLocal } from "@/lib/youtube-short";

/**
 * One row per public exercise with a 3D motion: paste its YouTube Short and
 * when it goes public. Saves through admin_set_youtube_short
 * (docs/exercise-3d-web/3d-demos-web.sql), which checks the admin role. The
 * exercise page shows the Short card once the public time has passed.
 */

type ShortRow = {
  slug: string;
  name: string;
  youtube_short_id: string | null;
  youtube_short_published_at: string | null;
};

const QUERY_KEY = ["admin", "youtube-shorts"];

export function YouTubeShortsSection() {
  const [missingOnly, setMissingOnly] = useState(true);
  const rows = useQuery({
    queryKey: QUERY_KEY,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("exercises")
        .select("slug, name, youtube_short_id, youtube_short_published_at")
        .is("owner_id", null)
        .not("motion", "is", null)
        .order("name");
      if (error) throw error;
      return (data ?? []) as ShortRow[];
    },
  });

  const all = rows.data ?? [];
  const missing = all.filter((r) => !r.youtube_short_id).length;
  const shown = missingOnly ? all.filter((r) => !r.youtube_short_id) : all;

  return (
    <section className="mt-8">
      <h2 className="font-display text-xl">YouTube Shorts</h2>
      <p className="mt-1 text-[13px] text-muted-foreground">
        Paste a Shorts URL, a youtu.be URL, a watch URL or the 11-character ID. Goes public is
        Pacific time; the exercise page shows the Short card after it.
      </p>

      <label className="mt-3 inline-flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={missingOnly}
          onChange={(e) => setMissingOnly(e.target.checked)}
        />
        Missing a Short
        <span className="text-muted-foreground tabular-nums">
          ({missing} of {all.length})
        </span>
      </label>

      {rows.isLoading && <p className="mt-3 text-sm text-muted-foreground">Loading…</p>}
      {rows.error && (
        <p className="mt-3 text-sm text-destructive">
          {rows.error instanceof Error ? rows.error.message : String(rows.error)}
        </p>
      )}

      {rows.data && (
        <ul className="mt-3 divide-y divide-border rounded-lg border border-border">
          {shown.map((r) => (
            <ShortRowEditor key={r.slug} row={r} />
          ))}
          {shown.length === 0 && (
            <li className="px-3 py-2 text-sm text-muted-foreground">
              Every 3D exercise has a Short.
            </li>
          )}
        </ul>
      )}
    </section>
  );
}

function ShortRowEditor({ row }: { row: ShortRow }) {
  const queryClient = useQueryClient();
  const [video, setVideo] = useState(row.youtube_short_id ?? "");
  const [when, setWhen] = useState(() =>
    toPacificLocal(
      row.youtube_short_published_at ? Date.parse(row.youtube_short_published_at) : Date.now(),
    ),
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);

  const parsed = parseYouTubeId(video);
  const badInput = video.trim() !== "" && !parsed;

  async function write(p_video: string | null, p_published_at: string | null) {
    setBusy(true);
    setError(null);
    setSaved(null);
    const { error } = await supabase.rpc("admin_set_youtube_short", {
      p_slug: row.slug,
      p_video,
      p_published_at,
    });
    setBusy(false);
    if (error) {
      setError(error.message);
      return false;
    }
    await queryClient.invalidateQueries({ queryKey: QUERY_KEY });
    return true;
  }

  async function save() {
    if (!parsed) {
      setError("That isn't a YouTube URL or ID.");
      return;
    }
    const at = pacificLocalToIso(when);
    if (!at) {
      setError("Pick when it goes public.");
      return;
    }
    if (await write(parsed, at)) {
      setVideo(parsed);
      setSaved(`Saved ${parsed}, public ${when.replace("T", " ")} Pacific`);
    }
  }

  async function clear() {
    if (await write(null, null)) {
      setVideo("");
      setWhen(toPacificLocal(Date.now()));
      setSaved("Cleared");
    }
  }

  const live =
    row.youtube_short_id && row.youtube_short_published_at
      ? Date.parse(row.youtube_short_published_at) <= Date.now()
      : false;

  return (
    <li className="px-3 py-3 text-sm">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <a
          href={`/exercises/${row.slug}`}
          target="_blank"
          rel="noopener"
          className="font-medium underline-offset-4 hover:underline"
        >
          {row.name}
        </a>
        {row.youtube_short_id && (
          <span className="text-[13px] text-muted-foreground">
            {row.youtube_short_id} · {live ? "public" : "scheduled"}
          </span>
        )}
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <input
          type="text"
          value={video}
          onChange={(e) => {
            setVideo(e.target.value);
            setError(null);
            setSaved(null);
          }}
          placeholder="Shorts URL or ID"
          aria-label={`${row.name} Short`}
          aria-invalid={badInput || undefined}
          className="h-9 min-w-0 flex-1 basis-56 rounded-md border border-border bg-background px-2 text-sm"
        />
        <label className="inline-flex items-center gap-1 text-[13px] text-muted-foreground">
          Goes public
          <input
            type="datetime-local"
            value={when}
            onChange={(e) => setWhen(e.target.value)}
            className="h-9 rounded-md border border-border bg-background px-2 text-sm text-foreground"
          />
        </label>
        <button
          type="button"
          onClick={save}
          disabled={busy || !parsed}
          className="h-9 rounded-md bg-primary px-3 text-sm font-medium text-primary-foreground disabled:opacity-50"
        >
          Save
        </button>
        <button
          type="button"
          onClick={clear}
          disabled={busy || !row.youtube_short_id}
          className="h-9 rounded-md border border-border px-3 text-sm disabled:opacity-50"
        >
          Clear
        </button>
      </div>
      {badInput && (
        <p className="mt-1 text-[13px] text-destructive">That isn't a YouTube URL or ID.</p>
      )}
      {error && !badInput && <p className="mt-1 text-[13px] text-destructive">{error}</p>}
      {saved && <p className="mt-1 text-[13px] text-muted-foreground">{saved}</p>}
    </li>
  );
}
