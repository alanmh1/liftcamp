// The rendered 3D demo loops, one per exercise with a motion, from
// tools/exercise-3d (render.mjs). exercise-demos.json is that render's
// manifest: a slug listed there has a demo, which is the only test, the same
// pattern as EXERCISE_ART_SLUGS. The clips live in the public Supabase bucket
// `exercise-demos` as <slug>-<male|female>-<rev>.mp4 and .webp.
//
// The revision tag in the file name is the cache key: a new look renders under
// a new REV (render.mjs), so new files never share a URL with cached old ones.
// Upload the files, then copy the new manifest here. An entry without a rev
// points at the first render's unversioned names.
import manifest from "./exercise-demos.json";

export type DemoBuild = "male" | "female";

export const DEMO_BUILDS: readonly DemoBuild[] = ["male", "female"];

export type ExerciseDemo = {
  /** Loop length in seconds: whole reps over one full turn. */
  seconds: number;
  /** YYYY-MM-DD the clips were rendered. */
  rendered: string;
  video: (build: DemoBuild) => string;
  poster: (build: DemoBuild) => string;
};

type ManifestEntry = { seconds: number; rendered: string; rev?: string };
const DEMOS = manifest as Record<string, ManifestEntry>;

// Public project URL as the fallback, so a build or test without the env var
// still gets working links.
const SUPABASE_URL: string =
  import.meta.env.VITE_SUPABASE_URL || "https://mnsigwjyskxfuszeegtp.supabase.co";

/** A clip's public URL: <slug>-<build>-<rev>.<ext>, or <slug>-<build>.<ext> with no rev. */
export function demoFileUrl(
  slug: string,
  build: DemoBuild,
  ext: "mp4" | "webp",
  rev?: string,
): string {
  const name = rev ? `${slug}-${build}-${rev}` : `${slug}-${build}`;
  return `${SUPABASE_URL}/storage/v1/object/public/exercise-demos/${name}.${ext}`;
}

export function exerciseDemo(slug: string): ExerciseDemo | null {
  const entry = Object.prototype.hasOwnProperty.call(DEMOS, slug) ? DEMOS[slug] : undefined;
  if (!entry) return null;
  return {
    seconds: entry.seconds,
    rendered: entry.rendered,
    video: (build) => demoFileUrl(slug, build, "mp4", entry.rev),
    poster: (build) => demoFileUrl(slug, build, "webp", entry.rev),
  };
}

/** Every slug with a demo, in manifest order. */
export function demoSlugs(): string[] {
  return Object.keys(DEMOS);
}

/** Name and description shared by the page's VideoObject and the video sitemap. */
export function demoVideoTitle(name: string): string {
  return `${name} 3D demonstration`;
}

export function demoVideoDescription(name: string): string {
  return `A 3D model doing the ${name}, rotating all the way around so you can see the form from every side. The highlighted muscles are the ones it works.`;
}

/** ISO 8601 upload time, morning UTC on the render date. */
export function demoUploadDate(demo: Pick<ExerciseDemo, "rendered">): string {
  return `${demo.rendered}T08:00:00Z`;
}

/** Whole seconds, for the sitemap's <video:duration> and the PT..S duration. */
export function demoDurationSeconds(demo: Pick<ExerciseDemo, "seconds">): number {
  return Math.round(demo.seconds);
}
