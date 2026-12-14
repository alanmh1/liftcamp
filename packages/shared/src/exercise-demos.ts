// The rendered 3D demo loops, shared by the web app and the mobile app.
// exercise-demos.json is the render's manifest (tools/exercise-3d/render.mjs
// writes it to out/; copy it here after uploading the clips). A slug listed
// there has a demo, which is the only test. The clips live in the public
// Supabase bucket `exercise-demos` as <slug>-<male|female>-<rev>.mp4 and .webp.
//
// The revision tag in the file name is the cache key: a new look renders under
// a new REV, so new files never share a URL with cached old ones. An entry
// without a rev points at the first render's unversioned names.
import manifest from "./exercise-demos.json";

export type DemoBuild = "male" | "female";

export const DEMO_BUILDS: readonly DemoBuild[] = ["male", "female"];

export type DemoManifestEntry = { seconds: number; rendered: string; rev?: string };

export const DEMO_MANIFEST = manifest as Record<string, DemoManifestEntry>;

/** The manifest entry for a slug, or null when it has no demo. */
export function demoEntry(slug: string | null | undefined): DemoManifestEntry | null {
  if (!slug || !Object.prototype.hasOwnProperty.call(DEMO_MANIFEST, slug)) return null;
  return DEMO_MANIFEST[slug];
}

/** A clip's public URL: <slug>-<build>-<rev>.<ext>, or <slug>-<build>.<ext> with no rev. */
export function demoFileUrl(
  supabaseUrl: string,
  slug: string,
  build: DemoBuild,
  ext: "mp4" | "webp",
  rev?: string,
): string {
  const name = rev ? `${slug}-${build}-${rev}` : `${slug}-${build}`;
  return `${supabaseUrl}/storage/v1/object/public/exercise-demos/${name}.${ext}`;
}
