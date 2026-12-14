// The rendered 3D demo loops: the manifest and file names live in
// @liftcamp/shared (exercise-demos.ts and .json), shared with the mobile app.
// This file adds the web's own URLs and the VideoObject and sitemap helpers.
import {
  DEMO_BUILDS,
  DEMO_MANIFEST,
  demoEntry,
  demoFileUrl as sharedDemoFileUrl,
  type DemoBuild,
} from "@liftcamp/shared";

export { DEMO_BUILDS, type DemoBuild };

export type ExerciseDemo = {
  /** Loop length in seconds: whole reps over one full turn. */
  seconds: number;
  /** YYYY-MM-DD the clips were rendered. */
  rendered: string;
  video: (build: DemoBuild) => string;
  poster: (build: DemoBuild) => string;
};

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
  return sharedDemoFileUrl(SUPABASE_URL, slug, build, ext, rev);
}

export function exerciseDemo(slug: string): ExerciseDemo | null {
  const entry = demoEntry(slug);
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
  return Object.keys(DEMO_MANIFEST);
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
