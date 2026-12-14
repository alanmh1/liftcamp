import { createStage } from './engine.js';
import { EXERCISES } from './exercises.js';
import BODY from './body.json';

const $ = (id) => document.getElementById(id);
const oldS = createStage($('old')); const dOld = window.__dbg;
const newS = createStage($('new'), { mesh: BODY }); window.__dbgs = [dOld, window.__dbg];
window.__stages = { oldS, newS };
const sel = $('ex');
sel.innerHTML = EXERCISES.map((e, i) => `<option value="${i}">${i + 1}. ${e.name}</option>`).join('');
let cur = EXERCISES.findIndex((e) => e.slug === (location.hash.slice(1) || 'barbell-squat')); if (cur < 0) cur = 0;
sel.value = cur;
let build = 'male';
function show() {
  const e = EXERCISES[cur];
  for (const s of [oldS, newS]) { s.setBuild(build, e.muscles); s.show(e.motion, e.muscles); }
  try { history.replaceState(null, '', '#' + e.slug); } catch {}
}
sel.addEventListener('change', () => { cur = +sel.value; show(); });
document.querySelectorAll('[data-build]').forEach((b) => b.addEventListener('click', () => {
  build = b.dataset.build; document.querySelectorAll('[data-build]').forEach((x) => x.setAttribute('aria-pressed', String(x === b))); show();
}));
$('muscles').addEventListener('click', (ev) => { const on = ev.currentTarget.getAttribute('aria-pressed') !== 'true'; ev.currentTarget.setAttribute('aria-pressed', String(on)); oldS.setMuscles(on); newS.setMuscles(on); });
let playing = true;
$('play').addEventListener('click', (ev) => { playing = !playing; oldS.setPlaying(playing); newS.setPlaying(playing); ev.currentTarget.textContent = playing ? 'Pause' : 'Play'; });
document.querySelectorAll('[data-view]').forEach((b) => b.addEventListener('click', () => { for (const s of [oldS, newS]) { s.resetRotate(); s.setView(b.dataset.view); } }));
show();
