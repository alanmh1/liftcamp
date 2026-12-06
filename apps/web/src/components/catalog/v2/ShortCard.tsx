import { useState } from "react";
import { Play } from "lucide-react";

/**
 * "Watch the narrated walkthrough", under How to do it. Nothing loads from
 * YouTube until the reader taps the thumbnail; then the thumbnail becomes a
 * youtube-nocookie embed and the card turns into a column.
 */
export function ShortCard({ videoId, name }: { videoId: string; name: string }) {
  const [playing, setPlaying] = useState(false);
  const watchUrl = `https://www.youtube.com/shorts/${videoId}`;

  return (
    <aside
      aria-labelledby="short-heading"
      className={`mt-ds-lg flex gap-ds-md rounded-xl border border-border bg-card p-ds-md shadow-sm ${
        playing ? "flex-col" : "flex-row items-center"
      }`}
    >
      {playing ? (
        <div className="aspect-[9/16] w-full max-w-[320px] overflow-hidden rounded-lg bg-black">
          <iframe
            src={`https://www.youtube-nocookie.com/embed/${videoId}?autoplay=1&playsinline=1&rel=0`}
            title={`${name} YouTube Short`}
            allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
            allowFullScreen
            className="block h-full w-full border-0"
          />
        </div>
      ) : (
        <button
          type="button"
          onClick={() => setPlaying(true)}
          aria-label={`Play the ${name} Short`}
          className="relative aspect-[9/16] w-24 shrink-0 overflow-hidden rounded-lg bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring md:w-[120px]"
        >
          <img
            src={`https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`}
            alt=""
            loading="lazy"
            decoding="async"
            className="absolute inset-0 h-full w-full object-cover"
          />
          <span className="absolute inset-0 flex items-center justify-center">
            <span className="flex h-11 w-11 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-sm">
              <Play className="ml-0.5 h-5 w-5" fill="currentColor" aria-hidden />
            </span>
          </span>
        </button>
      )}

      <div className="min-w-0">
        <p className="m-0 font-caption text-caption font-semibold tracking-wide text-muted-foreground">
          YOUTUBE SHORT
        </p>
        <h3
          id="short-heading"
          className="mt-ds-xs font-heading text-xl font-extrabold tracking-tight text-foreground"
        >
          Watch the narrated walkthrough
        </h3>
        <p className="mt-ds-xs font-body text-body text-muted-foreground">
          {name} in 3D, with form cues.
        </p>
        <a
          href={watchUrl}
          target="_blank"
          rel="noopener"
          className="mt-ds-sm inline-block font-label text-label font-semibold text-primary underline-offset-4 hover:underline"
        >
          Watch on YouTube
        </a>
      </div>
    </aside>
  );
}
