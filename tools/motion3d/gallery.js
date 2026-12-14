import { createStage } from './engine.js';
import { EXERCISES } from './exercises.js';
import BODY from './body.json';

const $ = (id) => document.getElementById(id);
const stage = createStage($('stage'), { mesh: BODY });
let current = 0, build = 'male';

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
// Exercises changed in the latest feedback round: marked in the list, with a filter to show only them.
const UPDATED = new Set(["dumbbell-romanian-deadlift", "romanian-deadlift", "good-morning", "goblet-squat", "barbell-full-squat", "seated-dumbbell-press", "standing-dumbbell-press", "standing-palms-in-dumbbell-press", "standing-alternating-dumbbell-press", "standing-palm-in-one-arm-dumbbell-press", "dumbbell-bench-press-with-neutral-grip", "hammer-grip-incline-db-bench-press", "close-grip-dumbbell-press", "one-arm-dumbbell-bench-press", "tate-press", "dumbbell-alternate-bicep-curl", "standing-dumbbell-reverse-curl", "zottman-curl", "standing-inner-biceps-curl", "seated-dumbbell-inner-biceps-curl", "incline-inner-biceps-curl", "flexor-incline-dumbbell-curls", "dumbbell-prone-incline-curl", "lying-supine-dumbbell-curl", "standing-concentration-curl", "two-arm-dumbbell-preacher-curl", "preacher-hammer-dumbbell-curl", "zottman-preacher-curl", "standing-one-arm-dumbbell-curl-over-incline-bench", "front-two-dumbbell-raise", "dumbbell-raise", "dumbbell-one-arm-upright-row", "one-arm-side-laterals", "standing-dumbbell-straight-arm-front-delt-raise-above-head", "front-incline-dumbbell-raise", "dumbbell-incline-shoulder-raise", "around-the-worlds", "iron-cross", "bent-over-dumbbell-rear-delt-raise-with-head-on-bench", "dumbbell-incline-row", "reverse-flyes-with-external-rotation", "dumbbell-lying-rear-lateral-raise", "dumbbell-lying-one-arm-rear-lateral-raise", "cuban-press", "decline-dumbbell-flyes", "incline-dumbbell-flyes-with-a-twist", "one-arm-flat-bench-dumbbell-flye", "straight-arm-dumbbell-pullover", "decline-dumbbell-triceps-extension", "dumbbell-tricep-extension-pronated-grip", "one-arm-pronated-dumbbell-triceps-extension", "one-arm-supinated-dumbbell-triceps-extension", "standing-bent-over-two-arm-dumbbell-triceps-extension", "standing-bent-over-one-arm-dumbbell-triceps-extension", "seated-bent-over-one-arm-dumbbell-triceps-extension", "standing-one-arm-dumbbell-triceps-extension", "dumbbell-squat-to-a-bench", "single-leg-dumbbell-romanian-deadlift", "dumbbell-clean", "close-grip-push-up-off-of-a-dumbbell", "seated-dumbbell-palms-up-wrist-curl", "seated-dumbbell-palms-down-wrist-curl", "seated-one-arm-dumbbell-palms-up-wrist-curl", "seated-one-arm-dumbbell-palms-down-wrist-curl", "palms-up-dumbbell-wrist-curl-over-a-bench", "palms-down-dumbbell-wrist-curl-over-a-bench", "plyo-kettlebell-pushups", "dumbbell-bench-press", "incline-dumbbell-press", "side-lateral-raise", "preacher-curl", "seated-side-lateral-raise", "dumbbell-one-arm-triceps-extension", "decline-dumbbell-bench-press", "concentration-curls", "dumbbell-shoulder-press", "arnold-dumbbell-press", "dumbbell-one-arm-shoulder-press", "see-saw-press-alternating-side-press", "shoulder-press-with-bands", "two-arm-kettlebell-military-press", "kettlebell-seesaw-press", "alternating-kettlebell-press", "kettlebell-thruster", "double-kettlebell-push-press", "one-arm-kettlebell-military-press-to-the-side", "one-arm-kettlebell-push-press", "kettlebell-seated-press", "kettlebell-arnold-press"]);   /* batch 15, waiting on Alan */
// Batches (by position in the list): collapsible groups, plus a search box and the "only updated" filter.
const BATCHES = [[0, 15, 'Batch 1 (live)'], [15, 33, 'Batch 2 (live)'], [33, 50, 'Batch 3 (live)'], [50, 75, 'Batch 4 (live)'], [75, 87, 'Batch 5 (live)'], [87, 98, 'Batch 5 round 2'], [98, 118, 'Batch 6 (live)'], [118, 139, 'Batch 7 (live)'], [139, 160, 'Batch 8 (live)'], [160, 180, 'Kettlebells: batches 9 to 13 (live)'], [180, 189, 'Kettlebells: batch 14'], [189, 999, 'Dumbbells: batch 15']];
const batchOf = (i) => BATCHES.findIndex(([a, b]) => i >= a && i < b);
const exBtn = (e, i) => `<button class="ex${UPDATED.has(e.slug) ? ' upd' : ''}" data-i="${i}" data-q="${esc((e.name + ' ' + e.tag).toLowerCase())}"><span class="n">${i + 1}</span><span class="nm">${esc(e.name)}${UPDATED.has(e.slug) ? '<span class="new">New</span>' : ''}</span><span class="tg">${esc(e.tag)}</span></button>`;
$('list').innerHTML = `<input id="q" type="search" placeholder="Search exercises" aria-label="Search exercises" autocomplete="off">
  <label class="flt"><input type="checkbox" id="onlyNew"> Only new (${EXERCISES.filter((e) => UPDATED.has(e.slug)).length})</label>` +
  BATCHES.map(([a, b, name], k) => { const xs = EXERCISES.slice(a, b); if (!xs.length) return '';
    return `<details class="batch" data-k="${k}"><summary>${name}<span class="cnt">${xs.length}</span></summary><div class="exs">${xs.map((e, j) => exBtn(e, a + j)).join('')}</div></details>`; }).join('');
const applyFilter = () => {
  const q = $('q').value.trim().toLowerCase(), only = $('onlyNew').checked;
  document.querySelectorAll('.batch').forEach((d) => {
    let n = 0;
    d.querySelectorAll('.ex').forEach((b) => { const ok = (!q || b.dataset.q.includes(q)) && (!only || b.classList.contains('upd')); b.hidden = !ok; n += ok; });
    d.hidden = n === 0;
    if (q || only) d.open = n > 0;
    d.querySelector('.cnt').textContent = n;
  });
};
$('q').addEventListener('input', applyFilter);
$('onlyNew').addEventListener('change', applyFilter);

function show(i) {
  current = i;
  const e = EXERCISES[i];
  document.querySelectorAll('.ex').forEach((b) => b.setAttribute('aria-current', String(+b.dataset.i === i)));
  const d = document.querySelector(`.batch[data-k="${batchOf(i)}"]`); if (d) d.open = true;
  $('title').textContent = `${i + 1}. ${e.name}`;
  $('primary').textContent = e.muscles.primary.join(', ') || 'none';
  $('secondary').textContent = e.muscles.secondary.filter((m) => !e.muscles.primary.includes(m)).join(', ') || 'none';
  $('bytes').textContent = JSON.stringify(e.motion).length;
  $('json').textContent = JSON.stringify(e.motion, null, 1);
  stage.show(e.motion, e.muscles);
  try { location.hash = e.slug; } catch {}
}
$('list').addEventListener('click', (ev) => { const b = ev.target.closest('.ex'); if (b) show(+b.dataset.i); });
document.querySelectorAll('[data-build]').forEach((b) => b.addEventListener('click', () => {
  build = b.dataset.build;
  document.querySelectorAll('[data-build]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
  stage.setBuild(build, EXERCISES[current].muscles);
}));
$('muscles').addEventListener('click', (e) => {
  const on = e.currentTarget.getAttribute('aria-pressed') !== 'true';
  e.currentTarget.setAttribute('aria-pressed', String(on)); stage.setMuscles(on); $('legend').hidden = !on;
});
// 8 Dec trial: flip the shoulder rise on and off in place (same pose, same camera) to compare. R does the same.
const flipRise = () => { const b = $('rise'), on = b.getAttribute('aria-pressed') !== 'true';
  b.setAttribute('aria-pressed', String(on)); b.textContent = `Shoulder rise: ${on ? 'on' : 'off'}`; window.__ash = on ? undefined : 0; stage.setBuild(build, EXERCISES[current].muscles); };
$('rise').addEventListener('click', flipRise);
// 8 Dec proof: the new shoulder skinning (rotations blended about each vertex's own centre), flipped in place. N does the same.
const setSkin = (on) => { const b = $('skin'); b.setAttribute('aria-pressed', String(on)); b.textContent = `New shoulder: ${on ? 'on' : 'off'}`;
  window.__cor = on ? undefined : false; };   /* on is the default now; off shows the old blending */
const flipSkin = () => { setSkin($('skin').getAttribute('aria-pressed') !== 'true'); stage.setBuild(build, EXERCISES[current].muscles); };
$('skin').addEventListener('click', flipSkin);
// volume dial for the new shoulder: 0 = the old collapse, 100 = full (overfilled); read every frame, so it moves live
const setVol = () => { const v = +$('vol').value; window.__cork = v / 100; $('volv').textContent = v; };
$('vol').addEventListener('input', setVol); setVol();
addEventListener('keydown', (e) => { if ((e.key === 'n' || e.key === 'N') && !/INPUT|TEXTAREA/.test(document.activeElement.tagName)) flipSkin(); });
addEventListener('keydown', (e) => { if ((e.key === 'r' || e.key === 'R') && !/INPUT|TEXTAREA/.test(document.activeElement.tagName)) flipRise(); });
let playing = true, speed = 1;
// Floor proposal (14 Dec): try the branded floors; the stage background follows the floor
const setFloorPick = (k) => { stage.setFloor(k); $('stage').dataset.floor = k; document.querySelectorAll('[data-floor]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.floor === k))); try { localStorage.setItem('lc-floor', k); } catch {} };
document.querySelectorAll('[data-floor]').forEach((b) => b.addEventListener('click', () => setFloorPick(b.dataset.floor)));
// Rings chosen 14 Dec; the other styles stay in the picker for comparison
let floor0 = 'rings'; try { floor0 = localStorage.getItem('lc-floor') || 'rings'; } catch {} setFloorPick(floor0);
$('play').addEventListener('click', (e) => { playing = !playing; stage.setPlaying(playing); e.currentTarget.textContent = playing ? 'Pause' : 'Play'; });
$('speed').addEventListener('click', (e) => { speed = speed === 1 ? 0.5 : 1; stage.setSpeed(speed); e.currentTarget.textContent = speed === 1 ? 'Speed 1×' : 'Speed ½×'; });
document.querySelectorAll('[data-view]').forEach((b) => b.addEventListener('click', () => { stage.resetRotate(); stage.setView(b.dataset.view); }));
$('copy').addEventListener('click', async (e) => {
  try { await navigator.clipboard.writeText($('json').textContent); e.target.textContent = 'Copied'; } catch { e.target.textContent = 'Copy blocked'; }
  setTimeout(() => (e.target.textContent = 'Copy'), 1500);
});
setSkin(true);
const start = Math.max(0, EXERCISES.findIndex((e) => e.slug === (location.hash || '').slice(1)));
show(start);
