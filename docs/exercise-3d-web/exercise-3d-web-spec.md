# 3D exercise demos on liftcamp.app

Branch `exercise-3d-web`, worktree `~/code/liftcamp-exercise-3d-web`. Web only (apps/web). No mobile changes, nothing ships OTA.

## Goal

Every exercise with a 3D motion (139 today) gets a rotating 3D demo at the top of its `/exercises/<slug>` page:

1. A poster image that paints first, then a silent 360-degree orbit loop (MP4) playing over it.
2. A Male / Female toggle on the video.
3. A "Rotate in 3D" button that loads the interactive viewer on tap.
4. VideoObject structured data and a video sitemap.
5. Once a YouTube Short exists for the exercise and has gone public, a "Watch the narrated walkthrough" card under "How to do it". With no Short, the card does not render and nothing else on the page changes.

Mockup of both page states: https://claude.ai/artifact/RwGiRWNkqshTDc8RKp55Ef. It is condensed. The real layout keeps the current header grid, with the demo in the right column where the clay art or the GIF and muscle diagram sit today.

## Files Claude prepared (already in the main checkout, copy them into the worktree)

All under `docs/exercise-3d-web/` in `~/code/liftcamp`:

| File | Goes to | What it is |
|---|---|---|
| `3d-demos-web.sql` | stays in docs | Alan runs it in Supabase. Adds the columns, the bucket, the admin RPC and the beginner notes. Do not run it. |
| `engine.js`, `body.js` | `apps/web/src/lib/exercise-3d/` | The 3D engine and body solver from the motion workspace. Keep them byte-for-byte. They import `three` and `three/examples/jsm/controls/OrbitControls.js`. |
| `body.json` | `apps/web/public/3d/body.json` | Both body meshes (2 MB). Fetched only when someone taps Rotate in 3D. |
| `render/` (render.mjs, bg.png, exercises.json, gallery.html, README) | `tools/exercise-3d/` | Renders the MP4 loops and posters. Commit `render.mjs`, `bg.png`, `exercises.json`, `README.md`. Gitignore `tools/exercise-3d/gallery.html` and `tools/exercise-3d/out/`. |

## 1. Data

### Demo manifest

`apps/web/src/lib/exercise-demos.json` comes from the render (`tools/exercise-3d/out/exercise-demos.json`). Shape:

```json
{ "barbell-bench-press": { "seconds": 7.42, "rendered": "2026-12-06" } }
```

A slug in the manifest has a demo; that is the only test. Same pattern as `EXERCISE_ART_SLUGS`. Add `apps/web/src/lib/exercise-demos.ts`:

- `exerciseDemo(slug)` returns `null` or `{ seconds, rendered, video(build), poster(build) }`.
- URLs: `${VITE_SUPABASE_URL}/storage/v1/object/public/exercise-demos/<slug>-<male|female>.mp4` and `.webp`, with `?v=<rendered>` so a re-render busts caches.
- `type DemoBuild = "male" | "female"`.

### Exercise row

Add `youtube_short_id` and `youtube_short_published_at` to `EXERCISE_COLUMNS` and `PublicExercise` in `src/lib/public-catalog.functions.ts`. Regenerate or hand-edit `database.types.ts` for the two columns. Check the mobile typecheck still passes, since `packages/shared` may import those types.

Add a server function `getExerciseMotion({ slug })` returning `{ motion, primary: string[], secondary: string[] }` for a public row with a motion. `primary` and `secondary` come from `all_primary_muscles` (or `primary_muscle`) and `secondary_muscles`, split on `|`, trimmed, empty strings dropped. Do not add `motion` to `EXERCISE_COLUMNS`. It would ride along in every page's loader payload.

## 2. Hero: `ExerciseDemo` component

`src/components/catalog/v2/ExerciseDemo.tsx`. `DetailHeader` gets a `demo` prop. Precedence in the right column: demo, then `art`, then the current animation plus muscle diagram. With a demo, the clay art and the diagram do not render in the header. The clay art keeps its other jobs (og image via `exerciseOgPath`, HowTo image, cards elsewhere).

Page styling stays as it is: `DetailHeader` keeps its `<PageGlow />` and the page keeps the Highland background, so the yellow and blue header glow and gradient are unchanged. Only the right column's content changes. Use the existing Highland tokens (`rounded-xl`, `border-border`, `shadow-sm`, `font-heading`, `text-muted-foreground`, button styles) for everything new, including the Short card; no new colors beyond the video box's dark ground.

Layout and behaviour:

- A 16:9 box, `rounded-xl`, `overflow-hidden`, background `#0E131B`, the same frame the clay art uses today.
- `<video autoPlay muted loop playsInline preload="auto" poster={poster} aria-label="{name}, 3D demonstration">` with one `<source type="video/mp4">`. The poster gets `fetchPriority` high via a `<link rel="preload" as="image">` in `head()` for the default build.
- `prefers-reduced-motion: reduce`: no autoplay. Show the poster with a centred Play button (real `<button>`, 44 px minimum) that starts the video.
- Male / Female toggle, top-right inside the box: a two-button segmented control, labels exactly **Male** and **Female**, `aria-pressed` on each. Default Male. Switching swaps the video `src` and `poster` and keeps playing. Remember the choice in `localStorage` under `lc-3d-build`, in try/catch, read after mount so server HTML always renders Male (no hydration mismatch).
- Under the box: a **Rotate in 3D** button (primary style) and one line of muted caption text: `Highlighted muscles are the ones this exercise works.`
- Rotate in 3D: dynamic `import()` of a viewer module (below), fetch `/3d/body.json` and `getExerciseMotion` in parallel, show a spinner in the box while loading, then replace the video with the canvas in the same box. The toggle keeps working (`stage.setBuild`). Add a **Back to video** button. Once loaded, keep the stage alive for the page (hide it on Back, reuse it on the next Rotate). If WebGL fails, keep the video and show `3D view isn't available on this browser.`
- Mobile: the header grid already stacks, so the box sits under the title and chips at full width. Check the toggle and buttons don't overflow at 375 px.

### Viewer module

`src/components/catalog/v2/exercise-3d-viewer.ts`, only ever loaded through `import()`:

```ts
import { createStage } from "@/lib/exercise-3d/engine.js";
export function mountViewer(el: HTMLElement, mesh: unknown, motion: unknown, muscles: { primary: string[]; secondary: string[] }, build: "male" | "female") { ... }
```

- `createStage(el, { mesh })`, then `stage.setBuild(build, muscles)` if female, then `stage.show(motion, muscles)` and `stage.setMuscles(true)`.
- Add `apps/web/src/lib/exercise-3d/engine.d.ts` declaring `createStage` and the stage methods used (`show`, `setBuild`, `setMuscles`, `setPlaying`, `resetRotate`) loosely typed. Don't convert the engine to TypeScript.
- `three` goes in `apps/web/package.json` at `^0.187.0` (the version the engine was built and QA'd on). Confirm with the build output that three, the engine and body.js land in a separate chunk and the exercise page's entry chunk does not grow by more than a few KB.
- The engine sets `window.__dbg`. Leave it.

## 3. Structured data and sitemap

In the exercise branch of `head()`, when `exerciseDemo(ex.slug)` exists, push a VideoObject:

```json
{
  "@context": "https://schema.org",
  "@type": "VideoObject",
  "name": "<Exercise name> 3D demonstration",
  "description": "A 3D model doing the <exercise name>, rotating all the way around so you can see the form from every side. The highlighted muscles are the ones it works.",
  "thumbnailUrl": "<male poster URL>",
  "contentUrl": "<male mp4 URL>",
  "uploadDate": "<rendered>T08:00:00Z",
  "duration": "PT<round(seconds)>S"
}
```

Keep the HowTo and FAQPage blocks as they are.

Video sitemap: a new route `src/routes/sitemap-video[.]xml.ts`, same cache headers as `sitemap.xml`. One `<url>` per page that is both in the manifest and in `indexedExercises()` (reuse it, so a noindexed page never appears), with `<video:video>` carrying `thumbnail_loc`, `title`, `description` (same strings as the VideoObject), `content_loc`, `duration` (whole seconds), `publication_date`. Namespace `xmlns:video="http://www.google.com/schemas/sitemap-video/1.1"`. Add `Sitemap: https://liftcamp.app/sitemap-video.xml` to `public/robots.txt`. Put the XML building in a pure function in `src/lib/sitemap.ts` (or a sibling file) with a unit test, like the main sitemap.

## 4. YouTube Short card

`src/components/catalog/v2/ShortCard.tsx`, rendered inside the "How to do it" column directly after the steps `<ol>`, only when `youtube_short_id` is set **and** `youtube_short_published_at` is in the past at render time.

- White card, `border`, `rounded-xl`, flex row: a 9:16 thumbnail (about 96 px wide on mobile, 120 px on desktop) and text.
- Text: eyebrow `YOUTUBE SHORT`, heading `Watch the narrated walkthrough`, one line `{Exercise name} in 3D, with form cues.`, and a text link `Watch on YouTube` to `https://www.youtube.com/shorts/<id>` (`target="_blank" rel="noopener"`).
- Thumbnail: `https://i.ytimg.com/vi/<id>/hqdefault.jpg`, `object-cover`, with a play icon over it. The whole thumbnail is a `<button aria-label="Play the {name} Short">`. On tap, replace it with an iframe `https://www.youtube-nocookie.com/embed/<id>?autoplay=1&playsinline=1&rel=0` in a 9:16 box (max 320 px wide; the card switches to a column layout). Nothing from YouTube loads before the tap.
- No JSON-LD for the Short. The page's VideoObject stays the self-hosted loop.

## 5. /admin: Shorts section

A new section on `/admin`, after Feature flags, titled **YouTube Shorts**:

- Lists every public exercise with a motion (`select slug, name, youtube_short_id, youtube_short_published_at from exercises where owner_id is null and motion is not null order by name`), with a "Missing a Short" filter on by default and a count.
- Each row: name (links to the page), an input that accepts a Shorts URL, a youtu.be URL, a watch URL or a bare 11-character ID (parse to the ID; show an inline error if it doesn't parse), a `datetime-local` for "Goes public" defaulting to now in Pacific time, Save and Clear.
- Save and Clear call `supabase.rpc("admin_set_youtube_short", { p_slug, p_video, p_published_at })` (Clear passes nulls). Show the saved state in the row.
- Put the URL-to-ID parser in a small pure module with a unit test.

## 6. Other changes

- `CANONICAL_SLUG_OVERRIDES` in `src/lib/muscle-regions.ts` gains two entries, with a comment like the existing ones:
  - `"ez-bar-skullcrusher": "lying-triceps-press"` (same lift; lying-triceps-press already ranks as "skull crusher").
  - `"stiff-leg-barbell-good-morning": "good-morning"` (a variation of the same lift, split queries).
- `src/lib/llms-notes.ts`: one hand-written line saying exercise pages for 139 lifts show a rotating 3D demo with male and female models and highlighted muscles.

## 7. Rendering the videos (on Alan's Mac)

In the worktree:

```bash
cd ~/code/liftcamp-exercise-3d-web/tools/exercise-3d
which ffmpeg || brew install ffmpeg
npm init -y >/dev/null 2>&1; npm i -D playwright@1 && npx playwright install chromium
node render.mjs
```

It renders 278 clips (139 exercises, both bodies) into `tools/exercise-3d/out/`, prints progress and an ETA, and writes `out/exercise-demos.json`. Re-running only the failed or changed ones: `node render.mjs <slug> <slug>`. When it finishes, copy `out/exercise-demos.json` to `apps/web/src/lib/exercise-demos.json`. Do not commit `out/`. The `npm init` here only makes a scratch package for the render tool; do not add playwright to the web app.

Spot-check 3 clips before handing over: open `out/barbell-bench-press-male.mp4`, `out/bodyweight-walking-lunge-female.mp4` and `out/leg-press-male.mp4` and confirm the lifter stays in frame for the whole loop and the loop restarts without a jump.

## 8. Out of scope

- The mobile app (no 3D player there yet).
- Any change to the noindex rule or `beginner_notes` (the SQL handles the 18 new notes).
- Auto-filling Short IDs from the YouTube API (later).

## Done when

- `pnpm --filter @liftcamp/web typecheck`, `test` and `build` pass, and the mobile typecheck passes.
- Build output shows the viewer, engine and three in their own lazy chunk.
- Nothing is merged or deployed. Alan runs the SQL, uploads the clips, checks the Vercel preview and merges.
