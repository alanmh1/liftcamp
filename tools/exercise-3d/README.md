# Exercise 3D demo renders

Makes the web hero loops: for each exercise and body (male, female), a silent 1280x720 MP4 of one seamless 360-degree orbit over whole reps, and a WebP poster of its first frame, on the LiftCamp dark hero background.

Files:

- `render.mjs`: the renderer. `node render.mjs` for everything, `node render.mjs <slug> ...` for some.
- `exercises.json`: slugs, rep length in seconds, and `walk: true` for lifts that travel (camera follows the hips).
- `bg.png`: the background plate.
- `gallery.html`: the 3D gallery build from the motion workspace (engine, both bodies, all motions). Not committed. Rebuild it when motions change.
- `out/`: renders plus `exercise-demos.json`. Not committed. Upload the MP4 and WebP files to the `exercise-demos` Supabase bucket and copy the manifest to `packages/shared/src/exercise-demos.json` (shared by web and mobile).

Needs Node 20+, Playwright's Chromium (`npx playwright install chromium`) and ffmpeg with libx264 and libwebp (`brew install ffmpeg`).
