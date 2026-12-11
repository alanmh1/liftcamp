// Renders the web hero loops for the 3D exercise demos: one seamless 360-degree orbit per
// exercise and body, on the LiftCamp dark hero background. Outputs, per exercise and build:
//   out/<slug>-<male|female>-<rev>.mp4   silent H.264, 1280x720, 24 fps, whole reps, loops cleanly
//   out/<slug>-<male|female>-<rev>.webp  poster, the loop's first frame
// and out/exercise-demos.json, the manifest the web app reads (which slugs have a demo,
// loop length, render date, revision).
//
// REV (default v2) is the revision tag in every file name and manifest entry. Bump it when
// the look changes (a new bg.png, lighting), so the new files never share a URL with
// cached old ones.
//
// Needs: node 20+, `npx playwright install chromium`, ffmpeg with libx264 and libwebp
// (brew install ffmpeg).
//
//   REV=v3 node render.mjs          the same, tagged v3
//   node render.mjs                  every exercise in gallery.html, both bodies
//   node render.mjs leg-press pushups   only these slugs (merged into the existing manifest)
//
// exercises.json lists the slugs, each one's rep length in seconds, and walk: true for
// lifts that travel (the camera follows the hips).
// gallery.html is the 3D gallery build (engine, both bodies and all 139 motions in one file).
// Rebuild it from the motion workspace when motions change, then re-render the changed slugs.

import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import { mkdtemp, mkdir, writeFile, readFile, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir, cpus } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const GALLERY = join(HERE, 'gallery.html');
const BG = join(HERE, 'bg.png');
const OUT = join(HERE, process.env.OUT_DIR || "out");
const REV = process.env.REV || 'v2';
if (!/^[a-z0-9]+$/i.test(REV)) throw new Error(`REV must be letters and digits, got "${REV}"`);
const FPS = 24, W = 1280, H = 720;
const ZOOM = 1.3;          // camera pulled back from the gallery default so bars and feet stay in frame
const ELEVATION = 12;      // degrees above the target
const TARGET_SECONDS = 9;  // loop length aims here, rounded to whole reps
const BUILDS = ['male', 'female'];
let PERIOD = {}, WALK = {};
// WORKERS=8 node render.mjs to run more at once (default: half the cores, at most 4)
const WORKERS = Math.max(1, Number(process.env.WORKERS) || Math.min(4, Math.floor(cpus().length / 2)));

// A virtual clock, so every frame is exact whatever the machine's speed.
const INIT = `(() => { let now = 0, cbs = [];
  performance.now = () => now;
  window.requestAnimationFrame = (f) => { cbs.push(f); return cbs.length; };
  window.__tick = (ms) => { now += ms; const c = cbs; cbs = []; c.forEach((f) => f(now)); };
})();`;
const CSS = 'main>h1,.sub,#list,.controls,#legend,.size,details,#title{display:none!important} body{margin:0;background:transparent!important} main{padding:0!important;max-width:none!important} .wrap{display:block!important} #stage{position:fixed!important;inset:0!important;height:100vh!important;width:100vw!important;border:0!important;border-radius:0!important;background:transparent!important}';

function run(cmd, args) {
  return new Promise((ok, fail) => {
    const p = spawn(cmd, args, { stdio: ['ignore', 'ignore', 'pipe'] });
    let err = ''; p.stderr.on('data', (d) => (err += d));
    p.on('close', (c) => (c === 0 ? ok() : fail(new Error(`${cmd} exited ${c}: ${err.slice(-400)}`))));
  });
}

async function renderOne(browser, slug, build) {
  const frames = await mkdtemp(join(tmpdir(), `lc3d-${slug}-${build}-`));
  const page = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
  try {
    await page.addInitScript(INIT);
    await page.goto(pathToFileURL(GALLERY).href + '#' + slug);
    await page.addStyleTag({ content: CSS });
    for (let k = 0; k < 3; k++) await page.evaluate('__tick(16)');
    const shown = await page.evaluate(() => location.hash.slice(1));
    if (shown !== slug) throw new Error(`gallery has no exercise "${slug}"`);
    if (build === 'female') {
      await page.evaluate("document.querySelector('[data-build=female]').click()");
      for (let k = 0; k < 3; k++) await page.evaluate('__tick(16)');
    }
    const info = await page.evaluate(() => {
      const d = window.__dbg; d.controls.autoRotate = false; d.controls.enableDamping = false;
      const c = d.camera; c.aspect = innerWidth / innerHeight; c.updateProjectionMatrix();
      return { t: d.controls.target.toArray(), p: c.position.toArray() };
    });
    const period = PERIOD[slug];
    const reps = Math.max(1, Math.round(TARGET_SECONDS / period));
    const n = Math.round(reps * period * FPS);
    const [tx, ty, tz] = info.t, [px, , pz] = info.p;
    const r = Math.hypot(info.p[0] - tx, info.p[1] - ty, info.p[2] - tz) * (WALK[slug] ? 0.85 : ZOOM);
    const az0 = Math.atan2(pz - tz, px - tx), el = (ELEVATION * Math.PI) / 180;
    // settle two whole reps first so frame 0 and frame n land on the same point of the rep
    for (let k = 0; k < Math.round(2 * period * FPS); k++) await page.evaluate(`__tick(${1000 / FPS})`);
    for (let k = 0; k < n; k++) {
      const az = az0 + (2 * Math.PI * k) / n;
      const pos = [tx + r * Math.cos(el) * Math.cos(az), ty + r * Math.sin(el), tz + r * Math.cos(el) * Math.sin(az)];
      const url = await page.evaluate(([pos, tgt, ms, follow]) => {
        const d = window.__dbg;
        if (follow) {
          // walking lifts move across the floor: step the clock, then aim at the hips and redraw
          window.__tick(ms);
          let m; d.scene.traverse((o) => { if (o.isSkinnedMesh && !m) m = o; });
          const h = m.skeleton.bones[0];
          for (let pass = 0; pass < 2; pass++) {   // the skeleton settles on draw, so aim twice
            h.updateWorldMatrix(true, false);
            const dx = h.matrixWorld.elements[12] - tgt[0]; tgt[0] += dx; pos[0] += dx;
            d.camera.position.set(...pos); d.camera.lookAt(...tgt); window.__tick(0);
          }
        } else {
          d.camera.position.set(...pos); d.camera.lookAt(...tgt); window.__tick(ms);
        }
        return document.querySelector('#stage canvas').toDataURL('image/png');
      }, [pos, [tx, ty, tz], 1000 / FPS, !!WALK[slug]]);
      await writeFile(join(frames, `f${String(k).padStart(4, '0')}.png`), Buffer.from(url.split(',')[1], 'base64'));
    }
    const base = join(OUT, `${slug}-${build}-${REV}`);
    await run('ffmpeg', ['-y', '-loglevel', 'error', '-loop', '1', '-framerate', String(FPS), '-i', BG,
      '-framerate', String(FPS), '-i', join(frames, 'f%04d.png'),
      '-filter_complex', '[0:v][1:v]overlay=shortest=1,format=yuv420p', '-an',
      '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '30', '-profile:v', 'high', '-movflags', '+faststart', base + '.mp4']);
    await run('ffmpeg', ['-y', '-loglevel', 'error', '-i', BG, '-i', join(frames, 'f0000.png'),
      '-filter_complex', '[0:v][1:v]overlay', '-frames:v', '1', '-c:v', 'libwebp', '-quality', '82', base + '.webp']);
    return { seconds: +(n / FPS).toFixed(2), reps };
  } finally {
    await page.close();
    await rm(frames, { recursive: true, force: true });
  }
}

async function main() {
  if (!existsSync(GALLERY)) throw new Error('gallery.html is missing next to render.mjs');
  await mkdir(OUT, { recursive: true });
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined, args: ['--ignore-gpu-blocklist', '--enable-unsafe-swiftshader'] });
  const all = JSON.parse(await readFile(join(HERE, 'exercises.json'), 'utf8'));
  const want = process.argv.slice(2);
  const unknown = want.filter((s) => !all.some((e) => e.slug === s));
  if (unknown.length) throw new Error(`not in exercises.json: ${unknown.join(', ')}`);
  const list = want.length ? all.filter((e) => want.includes(e.slug)) : all;
  const slugs = list.map((e) => e.slug);
  PERIOD = Object.fromEntries(all.map((e) => [e.slug, e.period]));
  WALK = Object.fromEntries(all.map((e) => [e.slug, !!e.walk]));
  const manifestPath = join(OUT, 'exercise-demos.json');
  const manifest = existsSync(manifestPath) ? JSON.parse(await readFile(manifestPath, 'utf8')) : {};
  const today = new Date().toISOString().slice(0, 10);
  const jobs = slugs.flatMap((s) => BUILDS.map((b) => [s, b]));
  console.log(`${slugs.length} exercises, ${jobs.length} renders, ${WORKERS} at a time, rev ${REV}`);
  let next = 0, done = 0; const t0 = Date.now(); const failed = [];
  await Promise.all(Array.from({ length: WORKERS }, async () => {
    while (next < jobs.length) {
      const [slug, build] = jobs[next++];
      try {
        const res = await renderOne(browser, slug, build);
        if (build === 'male') manifest[slug] = { seconds: res.seconds, rendered: today, rev: REV };
      } catch (e) { failed.push(`${slug} ${build}: ${e.message}`); }
      done++;
      const eta = ((Date.now() - t0) / done) * (jobs.length - done) / 60000;
      process.stdout.write(`\r${done}/${jobs.length}  about ${eta.toFixed(0)} min left   `);
    }
  }));
  await browser.close();
  const sorted = Object.fromEntries(Object.keys(manifest).sort().map((k) => [k, manifest[k]]));
  await writeFile(manifestPath, JSON.stringify(sorted, null, 2) + '\n');
  console.log(`\nwrote ${manifestPath}`);
  if (failed.length) { console.error('FAILED:\n' + failed.join('\n')); process.exitCode = 1; }
}
main().catch((e) => { console.error(e); process.exit(1); });
