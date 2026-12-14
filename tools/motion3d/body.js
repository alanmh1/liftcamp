// Realistic LiftCamp body: a skinned MakeHuman (CC0) mesh posed from the motion solver's joints.
// The solver still decides where every joint goes (grips, collisions, vertical forearms...);
// this module only turns those joints into bone transforms for the mesh.
import {
  BufferGeometry, BufferAttribute, SkinnedMesh, Skeleton, Bone, Matrix4, Vector3, Quaternion,
  MeshMatcapMaterial, MeshBasicMaterial, BackSide, Color, Group, Texture,
} from 'three';

const V = (x = 0, y = 0, z = 0) => new Vector3(x, y, z);
const b64 = (s, T) => { const bin = atob(s), u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return new T(u.buffer); };
const rad = (d) => (d * Math.PI) / 180;
const W_dF = () => typeof window !== 'undefined' && window.__noDF === true;
const ARM_FIX = () => (typeof window === 'undefined' || window.__armFix !== false);
function twoBone(root, target, l1, l2, pole) {
  const d = target.clone().sub(root); const dist = Math.min(Math.max(d.length(), 1e-4), l1 + l2 - 1e-4); d.normalize();
  const a = (l1 * l1 + dist * dist - l2 * l2) / (2 * dist), h = Math.sqrt(Math.max(l1 * l1 - a * a, 0));
  const p = pole.clone().addScaledVector(d, -pole.dot(d)); if (p.lengthSq() < 1e-10) p.set(1, 0, 0).addScaledVector(d, -d.x); p.normalize();
  return root.clone().addScaledVector(d, a).addScaledVector(p, h);
}
const COR_CACHE = new Map();   // centres of rotation per body, worked out once (see MUSH)
const LAT_K = (typeof window !== 'undefined' && window.__latK != null) ? window.__latK : null;   // metres the lats flare out (the wing) with the arm fully overhead (null = per body, set in createBody)

// Muscle ids baked into the mesh (see build_body.py).
export const MUSCLE_IDS = {
  quads: [1], hamstrings: [2], glutes: [3], 'lower back': [4], 'upper back': [5, 6], traps: [6], lats: [7], chest: [8], abs: [9],
  shoulders: [10, 18], biceps: [11], triceps: [12], forearms: [13], calves: [14], neck: [15], abductors: [16, 3],
  // muscle map 2 (tools/muscle_patch.py): adductors are in the library; the other three are ready for when it names them
  adductors: [17], 'rear delts': [18], obliques: [19], 'hip flexors': [20],
  'front delts': [10],   // the front and side of the cap share one region; rear delts have their own
};
export const MUSCLE_N = 21;   // ids 0..20
// Paint ids: 0 skin, 1 shorts, 2 top, 3 shoe, 4 hair, 5 eye white, 6 iris, 7 sole, 8 brow, 9 lips
const PAINT = {
  // Squatch / Squatchette look: warm tan clay skin, white eyes with a dark brown iris, strong dark brows;
  // his hair chestnut, hers dark brown
  male: ['#d9ab86', '#5d6573', '#5d6573', '#4b515d', '#8a5634', '#f2efe9', '#3a2619', '#f3f1ec', '#4a2f20', '#c98a76'],
  female: ['#dcae8a', '#5d6573', '#a3a8b0', '#4b515d', '#5a3a28', '#f2efe9', '#3a2619', '#f3f1ec', '#3d281c', '#c9806f'],
};

// Rotation taking frame (d0, u0) onto frame (d1, u1): d = main axis, u = secondary axis.
const _a = new Matrix4(), _b = new Matrix4();
function frame(d, u, m) {
  const x = d.clone().normalize();
  const y = u.clone().addScaledVector(x, -u.dot(x)); if (y.lengthSq() < 1e-10) y.set(0, 0, 1).addScaledVector(x, -x.z); y.normalize();
  const z = x.clone().cross(y);
  return m.makeBasis(x, y, z);
}
function aim(d0, u0, d1, u1) { frame(d1, u1, _a); frame(d0, u0, _b); return new Matrix4().multiplyMatrices(_a, _b.transpose()); }
// Rigid transform: rotation R about rest pivot p0, moved to p1.
function rigid(R, p0, p1) { return new Matrix4().makeTranslation(p1.x, p1.y, p1.z).multiply(R).multiply(new Matrix4().makeTranslation(-p0.x, -p0.y, -p0.z)); }
const rotAbout = (axis, ang, p) => rigid(new Matrix4().makeRotationAxis(axis.clone().normalize(), ang), p, p);
// Rigid transform that also stretches the bone along its rest direction d0 by k (fits a limb to a longer/shorter solved segment).
function rigidS(R, p0, p1, d0, k) {
  const d = d0.clone().normalize(), e = d.toArray(), S = new Matrix4();
  const m = (i, j) => (i === j ? 1 : 0) + (k - 1) * e[i] * e[j];
  S.set(m(0, 0), m(0, 1), m(0, 2), 0, m(1, 0), m(1, 1), m(1, 2), 0, m(2, 0), m(2, 1), m(2, 2), 0, 0, 0, 0, 1);
  return new Matrix4().makeTranslation(p1.x, p1.y, p1.z).multiply(R).multiply(S).multiply(new Matrix4().makeTranslation(-p0.x, -p0.y, -p0.z));
}

export function createBody(data, buildName, matcap, uniforms) {
  const d = data.builds[buildName];
  const LATK = LAT_K ?? 0;   // his lats flare wider than hers
  const R = Object.fromEntries(Object.entries(d.rest).map(([k, v]) => [k, V(...v)]));
  const pos = b64(d.pos, Float32Array), tris = b64(d.tris, Uint16Array);
  const geo = new BufferGeometry();
  geo.setAttribute('position', new BufferAttribute(pos.slice(), 3));   // own copy: the shoulder mush writes posed positions into it, `pos` stays the rest shape (QA and setup read it)
  geo.setIndex(new BufferAttribute(tris, 1));
  geo.computeVertexNormals();
  geo.setAttribute('skinIndex', new BufferAttribute(new Uint16Array(b64(d.skinIndex, Uint8Array)), 4));
  const sw = b64(d.skinWeight, Uint8Array), swf = new Float32Array(sw.length); for (let i = 0; i < sw.length; i++) swf[i] = sw[i] / 255;
  geo.setAttribute('skinWeight', new BufferAttribute(swf, 4));
  // Crotch midline: the skin there was weighted mostly to one leg per vertex, so a wide stance (sumo) pulled neighbouring
  // vertices toward opposite legs and tore tiny edges open. Near the midline, below the hip joints, the two legs share
  // their weight evenly (fading back to the original weights 4 cm out to each side).
  { const si = geo.attributes.skinIndex.array, W0 = typeof window !== 'undefined' ? window : {}, ZC = W0.__cz ?? 0.1;
    const l0 = data.names.indexOf('uleg0'), l1 = data.names.indexOf('uleg1'), hy = Math.max(R.uleg0.y, R.uleg1.y);
    for (let i = 0; i < pos.length / 3; i++) {
      const az = Math.abs(pos[i * 3 + 2]); if (az > ZC || pos[i * 3 + 1] > hy) continue;
      let k0 = -1, k1 = -1; for (let j = 0; j < 4; j++) { if (si[i * 4 + j] === l0 && swf[i * 4 + j] > 0) k0 = j; if (si[i * 4 + j] === l1 && swf[i * 4 + j] > 0) k1 = j; }
      if (k0 < 0 && k1 < 0) continue;
      if (k0 < 0 || k1 < 0) {   // only one leg: give the other one a slot (a free one, else the weakest non-leg one, folded into the leg)
        const have = k0 < 0 ? k1 : k0; let f = -1; for (let j = 0; j < 4; j++) if (swf[i * 4 + j] === 0) { f = j; break; }
        if (f < 0) { let mn = 9; for (let j = 0; j < 4; j++) if (j !== have && swf[i * 4 + j] < mn) { mn = swf[i * 4 + j]; f = j; } swf[i * 4 + have] += swf[i * 4 + f]; }
        si[i * 4 + f] = k0 < 0 ? l0 : l1; swf[i * 4 + f] = 0; if (k0 < 0) k0 = f; else k1 = f;
      }
      const t = Math.min(Math.max((ZC - az) / ZC, 0), 1), s = t * t * (3 - 2 * t), h = (swf[i * 4 + k0] + swf[i * 4 + k1]) / 2;
      swf[i * 4 + k0] += (h - swf[i * 4 + k0]) * s; swf[i * 4 + k1] += (h - swf[i * 4 + k1]) * s;
    }
  }
  // (Off: LW 0. Aiming this bone at the arm opened a crease behind the armpit in side view; kept for experiments.)
  // Lat wing: the lats attach to the upper arm, so when the arm rises the side of the back stretches up with it into a
  // smooth V that meets the arm under the back of the shoulder. Plain skinning left that skin on the torso, so a raised
  // arm pulled away from it and the side of the back looked scooped out. A helper bone per side (latN) turns about the
  // shoulder joint by part of the arm's swing, and the back/side skin below the armpit takes some of its weight from the
  // torso, most near the armpit and fading out toward the waist and the spine.
  const NAMES = [...data.names, 'lat0', 'lat1', 'mush', 'lumbar', 'hip0', 'hip1'];
  R.hip0 = R.uleg0.clone(); R.hip1 = R.uleg1.clone();
  for (const sd of [0, 1]) { const C = R[`uarm${sd}`], W0 = typeof window !== 'undefined' ? window : {}; R[`lat${sd}`] = V(C.x - (W0.__lox ?? 0.07), C.y - (W0.__loy ?? 0.4), C.z * (W0.__loz ?? 0.55)); }
  { const si = geo.attributes.skinIndex.array, tI = data.names.indexOf('torso'), W0 = typeof window !== 'undefined' ? window : {};
    const LW = W0.__lw ?? 0, ss = (a, b, x) => { const t = Math.min(Math.max((x - a) / (b - a), 0), 1); return t * t * (3 - 2 * t); };
    for (let i = 0; i < pos.length / 3; i++) {
      // torso skin and the back of the shoulder-girdle skin both hand over (the skin right under the armpit is mostly girdle)
      const x0 = pos[i * 3 + 2] > 0 ? 1 : 0, gI = [tI, data.names.indexOf(`shoulder${x0}`), data.names.indexOf(`clav${x0}`)];
      let k = -1; for (let j = 0; j < 4; j++) if (gI.includes(si[i * 4 + j]) && swf[i * 4 + j] > 0 && (k < 0 || swf[i * 4 + j] > swf[i * 4 + k])) k = j;
      if (k < 0) continue;
      const x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2], sd = z > 0 ? 1 : 0, C = R[`uarm${sd}`], az = Math.abs(z), cz = Math.abs(C.z);
      const v = ss(C.y - (W0.__lwy ?? 0.36), C.y - 0.1, y) * ss(C.y + (W0.__lt1 ?? 0.0), C.y - (W0.__lt2 ?? 0.08), y),   // peak at armpit height, none on top of the shoulder
         lat = ss(cz * 0.35, cz * 0.8, az), fb = ss(C.x + 0.04, C.x - 0.03, x);
      const w = LW * Math.pow(v, 1.3) * lat * fb; if (w < 0.01) continue;
      // a free influence slot, or else the weakest other one (its weight folds into the torso's first, so nothing is lost:
      // skipping these vertices left them behind their moving neighbours and tore the skin)
      let f = -1; for (let j = 0; j < 4; j++) if (swf[i * 4 + j] === 0) { f = j; break; }
      if (f < 0) { let mn = 9; for (let j = 0; j < 4; j++) if (j !== k && swf[i * 4 + j] < mn) { mn = swf[i * 4 + j]; f = j; } swf[i * 4 + k] += swf[i * 4 + f]; swf[i * 4 + f] = 0; }
      const moved = swf[i * 4 + k] * w; swf[i * 4 + k] -= moved; si[i * 4 + f] = NAMES.indexOf(`lat${sd}`); swf[i * 4 + f] = moved;
    }
  }
  // Lumbar (Alan 8 Dec): the lower back can round. Torso skin below the pivot hands its weight to a 'lumbar' bone, fully
  // below FL0 of the way from the hips to the shoulders and fading out by FL1, so a turned pelvis bends the low back in a
  // smooth curve instead of folding at one line (the engine turns it about the same point, `flexAt` of the way up).
  { const si = geo.attributes.skinIndex.array, tI = data.names.indexOf('torso'), lI = NAMES.indexOf('lumbar'), W0 = typeof window !== 'undefined' ? window : {};
    const hS = R.uarm1.y - R.torso.y, y0 = R.torso.y + (W0.__fl0 ?? 0.12) * hS, y1 = R.torso.y + (W0.__fl1 ?? 0.6) * hS;
    for (let i = 0; i < pos.length / 3; i++) {
      let k = -1; for (let j = 0; j < 4; j++) if (si[i * 4 + j] === tI && swf[i * 4 + j] > 0) k = j;
      if (k < 0) continue;
      const t = Math.min(Math.max((y1 - pos[i * 3 + 1]) / (y1 - y0), 0), 1), w = t * t * (3 - 2 * t); if (w < 1e-3) continue;
      if (w > 0.999) { si[i * 4 + k] = lI; continue; }
      let f = -1; for (let j = 0; j < 4; j++) if (swf[i * 4 + j] === 0) { f = j; break; }
      if (f < 0) { let mn = 9; for (let j = 0; j < 4; j++) if (j !== k && swf[i * 4 + j] < mn) { mn = swf[i * 4 + j]; f = j; } swf[i * 4 + k] += swf[i * 4 + f]; swf[i * 4 + f] = 0; }
      const moved = swf[i * 4 + k] * w; swf[i * 4 + k] -= moved; si[i * 4 + f] = lI; swf[i * 4 + f] = moved;
    }
  }
  // Glute half-angle helper (Alan 11 Dec, #239): glute and upper-hamstring skin is split between the pelvis ('lumbar') and the
  // thigh. In a deep hinge plain blending averages two frames about 140 degrees apart, so that skin falls in toward the hip
  // joint and the glute goes flat and angular. A helper bone per hip ('hipN') takes an equal share from both. Its transform is
  // the plain average of the two below about 45 degrees of hip flexion (so the mesh is exactly as before there) and turns into
  // the pelvis turned half way to the thigh about the hip joint by 75 degrees, which keeps the volume on the arc.
  { const si = geo.attributes.skinIndex.array, lI = NAMES.indexOf('lumbar'), W0 = typeof window !== 'undefined' ? window : {};
    const GK = W0.__ghk ?? 0.4, ss = (a, b, x) => { const t = Math.min(Math.max((x - a) / (b - a), 0), 1); return t * t * (3 - 2 * t); };
    for (let i = 0; i < pos.length / 3 && GK > 0; i++) {
      const sd = pos[i * 3 + 2] > 0 ? 1 : 0, H = R[`uleg${sd}`], uI = data.names.indexOf(`uleg${sd}`);
      let kL = -1, kT = -1; for (let j = 0; j < 4; j++) { if (si[i * 4 + j] === lI && swf[i * 4 + j] > 0) kL = j; if (si[i * 4 + j] === uI && swf[i * 4 + j] > 0) kT = j; }
      if (kL < 0 || kT < 0) continue;
      const x = pos[i * 3], y = pos[i * 3 + 1];
      const fb = ss(H.x + (W0.__gfb0 ?? 0.12), H.x - (W0.__gfb1 ?? 0.0), x) * ss(H.y - (W0.__gy0 ?? 0.3), H.y - (W0.__gy1 ?? 0.2), y);   // back of the hip and the top of the hamstrings only
      const m = GK * Math.min(swf[i * 4 + kL], swf[i * 4 + kT]) * fb; if (m < 1e-3) continue;
      let f = -1; for (let j = 0; j < 4; j++) if (swf[i * 4 + j] === 0) { f = j; break; }
      if (f < 0) { let mn = 9; for (let j = 0; j < 4; j++) if (j !== kL && j !== kT && swf[i * 4 + j] < mn) { mn = swf[i * 4 + j]; f = j; } if (f < 0 || mn > (W0.__gfm ?? 0)) continue; swf[i * 4 + kL] += swf[i * 4 + f]; swf[i * 4 + f] = 0; }
      swf[i * 4 + kL] -= m; swf[i * 4 + kT] -= m; si[i * 4 + f] = NAMES.indexOf(`hip${sd}`); swf[i * 4 + f] = 2 * m;
    }
  }
  // Side of the torso below the armpit: some of that skin is partly weighted to the upper arm, so a raised arm dragged it out
  // into a wide lat 'wing'. Hand that share back to the torso, fully from a hand's width below the armpit, fading out toward
  // the armpit itself (where the skin does have to follow the arm).
  { const si = geo.attributes.skinIndex.array, tI = data.names.indexOf('torso'), W0 = typeof window !== 'undefined' ? window : {}, UW = W0.__uw ?? 0;
    for (let i = 0; i < pos.length / 3 && UW > 0; i++) {
      const sd = pos[i * 3 + 2] > 0 ? 1 : 0, C = R[`uarm${sd}`], uI = data.names.indexOf(`uarm${sd}`);
      let mk = 0; for (let j = 1; j < 4; j++) if (swf[i * 4 + j] > swf[i * 4 + mk]) mk = j;
      if (si[i * 4 + mk] !== tI) continue;
      const y = pos[i * 3 + 1], f = UW * Math.min(Math.max((C.y - (W0.__uy0 ?? 0.03) - y) / (W0.__uyr ?? 0.07), 0), 1); if (f <= 0) continue;
      for (let j = 0; j < 4; j++) if (si[i * 4 + j] === uI && swf[i * 4 + j] > 0) { const m = swf[i * 4 + j] * f; swf[i * 4 + j] -= m; swf[i * 4 + mk] += m; }
    }
  }
  const mus = b64(d.muscle, Uint8Array), paint = b64(d.paint, Uint8Array);
  geo.setAttribute('muscle', new BufferAttribute(new Float32Array(mus), 1));
  const mw = b64(d.muscleW, Uint8Array), tf = b64(d.tint, Uint8Array), tintable = new Float32Array(paint.length);
  // Skin takes the full muscle tint; clothing a lighter wash; hair, shoes and eyes none. Edges fade softly.
  const wash = new Float32Array(paint.length);
  paint.forEach((p, i) => { tintable[i] = (tf[i] > 0 ? 1 : 0) * (mw[i] / 255); wash[i] = tf[i] / 255; });
  geo.setAttribute('wash', new BufferAttribute(wash, 1));
  const cols = PAINT[buildName].map((c, i) => new Color(i === 0 && d.bands.skin ? d.bands.skin : c)), col = new Float32Array(paint.length * 3);
  cols[10] = cols[4].clone().lerp(cols[0], 0.3); cols[11] = cols[4].clone().lerp(cols[0], 0.6);
  paint.forEach((p, i) => { col[i * 3] = cols[p].r; col[i * 3 + 1] = cols[p].g; col[i * 3 + 2] = cols[p].b; });
  geo.setAttribute('color', new BufferAttribute(col, 3));
  geo.setAttribute('tintable', new BufferAttribute(tintable, 1));
  // Muscle highlight, smoothed (Alan 9 Dec: the highlights looked pixelated). Each vertex belongs to one muscle, so a highlight's
  // edge used to follow the mesh's triangles in a staircase. Here each muscle's coverage is spread over the surface a few
  // edges wide (vertices that share a position count as one, so it crosses seams), and every vertex carries its four strongest
  // muscles with their shares. The shader draws the edge where the summed share of the lit muscles passes about 40%, which
  // sits where the old edge was but runs as a smooth line. `window.__musK` sets the number of smoothing passes (0 = the old look).
  { const NV = mus.length, weld = new Int32Array(NV), seen = new Map(); let nW = 0;
    for (let i = 0; i < NV; i++) { const k = Math.round(pos[i * 3] * 5e3) + ',' + Math.round(pos[i * 3 + 1] * 5e3) + ',' + Math.round(pos[i * 3 + 2] * 5e3); let w = seen.get(k); if (w === undefined) { w = nW++; seen.set(k, w); } weld[i] = w; }
    const nb = Array.from({ length: nW }, () => new Set());
    for (let t = 0; t < tris.length; t += 3) { const a = weld[tris[t]], c = weld[tris[t + 1]], e = weld[tris[t + 2]]; if (a !== c) { nb[a].add(c); nb[c].add(a); } if (c !== e) { nb[c].add(e); nb[e].add(c); } if (a !== e) { nb[a].add(e); nb[e].add(a); } }
    const M = MUSCLE_N; let f = new Float32Array(nW * M), g = new Float32Array(nW * M);
    for (let i = 0; i < NV; i++) if (mus[i] > 0) { const j = weld[i] * M + mus[i]; f[j] = Math.max(f[j], tintable[i]); }
    const passes = typeof window !== 'undefined' && window.__musK != null ? window.__musK : 3;
    for (let p = 0; p < passes; p++) { for (let v = 0; v < nW; v++) { const n = nb[v], o = v * M; if (!n.size) { for (let m = 1; m < M; m++) g[o + m] = f[o + m]; continue; }
        for (let m = 1; m < M; m++) { let s = 0; for (const u of n) s += f[u * M + m]; g[o + m] = 0.5 * f[o + m] + 0.5 * s / n.size; } } [f, g] = [g, f]; }
    const mId = new Float32Array(NV * 4), mWt = new Float32Array(NV * 4);
    for (let i = 0; i < NV; i++) { if (!(tf[i] > 0)) continue; const o = weld[i] * M, top = [];
      for (let m = 1; m < M; m++) if (f[o + m] > 0.01) top.push([f[o + m], m]);
      top.sort((a, c) => c[0] - a[0]); for (let k = 0; k < Math.min(4, top.length); k++) { mId[i * 4 + k] = top[k][1]; mWt[i * 4 + k] = top[k][0]; } }
    geo.setAttribute('musId', new BufferAttribute(mId, 4)); geo.setAttribute('musW', new BufferAttribute(mWt, 4)); }

  const bones = NAMES.map(() => new Bone());
  bones.forEach((b) => { b.matrixAutoUpdate = false; });
  const restOf = (n) => R[n] || R.torso;
  const inverses = NAMES.map((n) => { const p = restOf(n); return new Matrix4().makeTranslation(-p.x, -p.y, -p.z); });
  const skeleton = new Skeleton(bones, inverses);

  const zone = b64(d.zone, Uint8Array), olw = b64(d.olw, Uint8Array);
  // Finger thickness per segment, measured from the mesh: how far the skin sits from each finger bone's
  // axis. The grip solver keeps every segment at least (handle radius + this) from the handle's axis.
  const FT = {}, fingerM = [[], []], gripCache = [null, null], gripCount = [0, 0];
  { const si = geo.attributes.skinIndex.array, nm = data.names, acc = {};
    for (let i = 0; i < pos.length / 3; i++) {
      if (swf[i * 4] < 0.7) continue;
      const n = nm[si[i * 4]]; const m = /^f(\d)_(\d)([01])$/.exec(n); if (!m) continue;
      const j = +m[2], s_ = m[3], a = R[n];
      const b = j < 3 ? R[`f${m[1]}_${j + 1}${s_}`] : V(...d.extra[`tip${s_}`][+m[1] - 1]);
      const ab = b.clone().sub(a), p = V(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]).sub(a);
      const t = Math.max(0, Math.min(1, p.dot(ab) / ab.lengthSq()));
      (acc[n] = acc[n] || []).push(p.sub(ab.multiplyScalar(t)).length());
    }
    for (const [n, arr] of Object.entries(acc)) { arr.sort((x, y) => x - y); FT[n] = arr[Math.floor(arr.length * 0.8)]; }
  }
  // Glute cleft (Alan 11 Dec): the outline is a dark shell pushed out along the normals, and in a hinge the two cheeks close
  // over the cleft, so one side's shell showed through the other as a dark diamond in the crease. No outline along the cleft
  // (fading back in a few centimetres out to each side), from the top of the shorts down to the crotch.
  { const W7 = typeof window !== 'undefined' ? window : {}, CZ = W7.__ocz ?? 0.045, hy = R.uleg1.y, hx = R.uleg1.x, ss = (a, b, x) => { const t = Math.min(Math.max((x - a) / (b - a), 0), 1); return t * t * (3 - 2 * t); };
    const o = Float32Array.from(olw, (v) => v / 255);
    for (let i = 0; i < o.length; i++) { const x = pos[i * 3], y = pos[i * 3 + 1] - hy, az = Math.abs(pos[i * 3 + 2]);
      if (az > CZ || x > hx + 0.02 || y > 0.12 || y < -0.3) continue;
      o[i] *= 1 - (1 - ss(CZ * 0.4, CZ, az)) * ss(hx + 0.02, hx - 0.02, x) * ss(0.12, 0.08, y); }
    geo.setAttribute('olw', new BufferAttribute(o, 1)); }
  geo.setAttribute('zone', new BufferAttribute(new Float32Array(zone), 1));
  // Optional photo face texture (MakeHuman CC0 skin, head region only): per-vertex UVs into it and a blend weight
  const FT_ = d.bands.faceTex, faceTex = new Texture();
  if (FT_) {
    const fu = b64(FT_.fuv, Uint16Array), fwa = b64(FT_.fw, Uint8Array);
    geo.setAttribute('fuv', new BufferAttribute(Float32Array.from(fu, (v) => v / 65535), 2));
    // the photo skin is for the face: fade it out down the neck and behind the ears (it showed as grey blotches on the nape and
    // the upper traps)
    const W5 = typeof window !== 'undefined' ? window : {}, NY = R.neck.y, HX = R.head.x, sst = (a, c, x) => { const t = Math.min(Math.max((x - a) / (c - a), 0), 1); return t * t * (3 - 2 * t); };
    const fwf = Float32Array.from(fwa, (v, i) => v / 255 * Math.max(sst(NY + (W5.__fny0 ?? 0.04), NY + (W5.__fny1 ?? 0.09), pos[i * 3 + 1]), sst(HX - (W5.__fhx ?? 0.0), HX + 0.04, pos[i * 3])) * sst(NY - 0.01, NY + 0.03, pos[i * 3 + 1]));
    geo.setAttribute('fw', new BufferAttribute(fwf, 1));
    const img = new Image(); img.onload = () => { faceTex.image = img; faceTex.needsUpdate = true; }; img.src = 'data:image/webp;base64,' + FT_.webp;
  } else {
    geo.setAttribute('fuv', new BufferAttribute(new Float32Array(pos.length / 3 * 2), 2));
    geo.setAttribute('fw', new BufferAttribute(new Float32Array(pos.length / 3), 1));
  }
  const bandU = {
    uShorts: { value: d.bands.shorts }, uTop: { value: d.bands.top || [9, 9] },
    uShortsC: { value: new Color(PAINT[buildName][1]) }, uTopC: { value: new Color(PAINT[buildName][2]) },
    uHairC: { value: new Color(PAINT[buildName][4]) },
    uEye: { value: d.bands.hair.eye }, uEar: { value: d.bands.hair.ear },
    uFace: { value: faceTex }, uFaceOn: { value: FT_ ? 1 : 0 },
  };
  const mat = new MeshMatcapMaterial({ matcap, vertexColors: true });
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms, bandU);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 restPos; attribute float muscle; attribute float tintable; attribute vec4 musId; attribute vec4 musW; attribute float zone; attribute float wash; attribute vec2 fuv; attribute float fw; varying vec2 vFuv; varying float vFw; uniform float uMus[21]; varying float vMus; varying float vCov; varying vec3 vRest; varying float vZone; varying float vWash;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvec4 lit = vec4(uMus[int(musId.x + 0.5)], uMus[int(musId.y + 0.5)], uMus[int(musId.z + 0.5)], uMus[int(musId.w + 0.5)]); vMus = dot(musW, lit); vCov = dot(musW, step(0.001, lit)); vRest = restPos; vZone = zone; vWash = wash; vFuv = fuv; vFw = fw;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vMus; varying float vCov; uniform float uOn; uniform float uPulse; uniform vec3 uDark; uniform vec3 uLight;\nvarying vec3 vRest; varying float vZone; varying float vWash; uniform vec2 uShorts; uniform vec2 uTop; uniform vec3 uShortsC; uniform vec3 uTopC; uniform vec3 uHairC; uniform vec2 uEye; uniform vec2 uEar; varying vec2 vFuv; varying float vFw; uniform sampler2D uFace; uniform float uFaceOn;')
      .replace('#include <color_fragment>', `#include <color_fragment>
        if (uFaceOn > 0.5 && vFw > 0.001) diffuseColor.rgb = mix(diffuseColor.rgb, pow(texture2D(uFace, vFuv).rgb, vec3(2.2)), vFw);
        // Clothing edges are cut per pixel along rest-pose heights, so the hems are clean lines.
        float body = (vZone < 0.5 && vColor.g > 0.45) ? 1.0 : 0.0;
        float fw = fwidth(vRest.y) + 1e-4;
        float inS = smoothstep(uShorts.x - fw, uShorts.x + fw, vRest.y) * (1.0 - smoothstep(uShorts.y - fw, uShorts.y + fw, vRest.y));
        float inT = smoothstep(uTop.x - fw, uTop.x + fw, vRest.y) * (1.0 - smoothstep(uTop.y - fw, uTop.y + fw, vRest.y));
        // Skin under the 3D shorts/top is not drawn, so it can never poke through the fabric when joints fold.
        if ((vZone < 0.5 && (inS > 0.5 || inT > 0.5)) || abs(vZone - 6.0) < 0.5) discard;
        diffuseColor.rgb = mix(diffuseColor.rgb, uShortsC, inS * body);
        diffuseColor.rgb = mix(diffuseColor.rgb, uTopC, inT * body);
        // Hairline: across the forehead a little above the brow (rising slightly at the temples), sloping down
        // over the crown to the nape; sideburns in front of the ears; ears stay clear.
        vec3 r = vRest;
        float yl = uEye.y + 0.05 + 1.6 * r.z * r.z - max(0.0, uEye.x + 0.01 - r.x) * 0.72;
        float side = smoothstep(0.048, 0.066, abs(r.z)) * (1.0 - smoothstep(uEar.x + 0.03, uEar.x + 0.06, r.x));
        yl = mix(yl, min(yl, uEar.y - 0.014), side);
        float hd = r.y - yl;
        vec2 e = vec2((r.x - uEar.x) / 0.04, (r.y - uEar.y) / 0.046);
        float ear = (length(e) - 1.0) * 0.04 + (1.0 - smoothstep(0.055, 0.065, abs(r.z))) * 0.05;
        hd = min(hd, ear);
        float hw = fwidth(hd) + 1e-4;
        float hair = 0.0;
        diffuseColor.rgb = mix(diffuseColor.rgb, uHairC, hair);
        // vCov: how much of this point belongs to lit muscles (the edge); vMus / vCov: how strongly they are lit (primary or
        // secondary), kept apart so a primary muscle's soft edge does not pass through the secondary colour on its way out
        float a = vMus / max(vCov, 1e-4);
        vec3 tint = mix(uLight, uDark, smoothstep(0.55, 0.95, a));
        float w = 0.92 * (0.55 + 0.45 * uPulse) * smoothstep(0.28, 0.52, vCov * uOn) * vWash;
        diffuseColor.rgb = mix(diffuseColor.rgb, tint, w);`)
      .replace('#include <colorspace_fragment>', 'gl_FragColor.rgb *= 1.12;\n#include <colorspace_fragment>');
  };
  const outline = new MeshBasicMaterial({ color: '#23272f', side: BackSide });
  outline.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, bandU);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec3 restPos; attribute float olw; attribute float zone; varying vec3 vRest; varying float vZone;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvRest = restPos; vZone = zone;\ntransformed += normal * 0.0055 * olw;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vRest; varying float vZone; uniform vec2 uShorts; uniform vec2 uTop;')
      .replace('void main() {', 'void main() {\n  if ((vZone < 0.5 && ((vRest.y > uShorts.x && vRest.y < uShorts.y) || (vRest.y > uTop.x && vRest.y < uTop.y))) || abs(vZone - 6.0) < 0.5) discard;');
  };

  const group = new Group();
  // Corrective shapes for raised arms: linear skinning flattens the deltoid when the arm goes overhead, so push
  // the deltoid cap out along its normal (one shape per side, driven by how far that arm is raised).
  { const nrm = geo.attributes.normal.array, n = pos.length / 3, sh = [new Float32Array(n * 3), new Float32Array(n * 3)];
    // Smooth falloff around the deltoid cap (just outside each shoulder joint), on skin facing out or up.
    for (let i = 0; i < n; i++) {
      const sd = pos[i * 3 + 2] > 0 ? 1 : 0, sg = sd ? 1 : -1, C = R[`uarm${sd}`];
      const dx = pos[i * 3] - C.x, dy = pos[i * 3 + 1] - (C.y - 0.01), dz = pos[i * 3 + 2] - (C.z + sg * 0.025);
      const g = Math.exp(-(dx * dx + dy * dy * 0.6 + dz * dz) / (0.055 * 0.055));
      if (g < 0.02) continue;
      const face = Math.min(Math.max((nrm[i * 3 + 2] * sg * 0.8 + nrm[i * 3 + 1] * 0.6) / 0.6, 0), 1);
      const w = g * face * face * (3 - 2 * face);
      for (let c = 0; c < 3; c++) sh[sd][i * 3 + c] = nrm[i * 3 + c] * w;
    }
    // Lat stretch: with the arm overhead the side of the torso under the armpit stays put under linear skinning,
    // leaving a hollow crease where the lat should sweep up into the arm. Lift that skin up toward the armpit and a
    // little out, so the lats read as long and flared on overhead movements.
    const lt = [new Float32Array(n * 3), new Float32Array(n * 3)], siA = geo.attributes.skinIndex.array, tI = data.names.indexOf('torso');
    // The lat wing as a V: the side of the back is pushed out by an amount that grows in a straight ramp from the waist up
    // to the armpit and carries on into the armpit itself, so seen from behind the torso widens steadily up to where the
    // arm leaves it instead of bulging at mid-back and curving sharply in under the arm. Torso and shoulder-girdle skin
    // both take it (the skin right under the armpit is girdle-weighted; leaving it out was what made the notch).
    { const W1 = typeof window !== 'undefined' ? window : {}, gB = (sd) => [tI, data.names.indexOf(`shoulder${sd}`), data.names.indexOf(`clav${sd}`)];
      const ss = (a, b, x) => { const t = Math.min(Math.max((x - a) / (b - a), 0), 1); return t * t * (3 - 2 * t); };
      const LO = W1.__vlo ?? 0.4, HI = W1.__vhi ?? 0.04, TOP = W1.__vtop ?? 0.03, UP = W1.__vup ?? 0.35;
      for (let i = 0; i < n; i++) {
        const sd = pos[i * 3 + 2] > 0 ? 1 : 0, sg = sd ? 1 : -1, C = R[`uarm${sd}`];
        if (!gB(sd).includes(siA[i * 4])) continue;
        const x = pos[i * 3], y = pos[i * 3 + 1], az = Math.abs(pos[i * 3 + 2]), cz = Math.abs(C.z);
        // ramp: 0 at the waist, 1 just under the armpit; fades off over the top of the shoulder
        const r = Math.min(Math.max((y - (C.y - LO)) / (LO - HI), 0), 1) * ss(C.y + TOP, C.y - 0.02, y);
        const side = ss(cz * 0.3, cz * 0.75, az);                       // out at the sides of the back, not along the spine
        const back = ss(C.x + 0.06, C.x - 0.0, x);                      // back and side, not the chest
        const w = r * side * back; if (w < 0.01) continue;
        lt[sd][i * 3 + 1] = UP * w * 0.5; lt[sd][i * 3 + 2] = sg * w;
      }
    }
    // Trap bulk: with the arm raised (upright row, overhead work) the upper traps bunch up between the neck and the
    // shoulder; linear skinning flattens that slope, so push the trap skin up and back as the arm rises.
    const tp = [new Float32Array(n * 3), new Float32Array(n * 3)], nkI = data.names.indexOf('neck');
    for (let i = 0; i < n; i++) {
      if (siA[i * 4] !== tI && siA[i * 4] !== nkI && !String(data.names[siA[i * 4]]).startsWith('clav')) continue;
      const sd = pos[i * 3 + 2] > 0 ? 1 : 0, sg = sd ? 1 : -1, C = R[`uarm${sd}`];
      const dx = pos[i * 3] - (C.x - 0.04), dy = pos[i * 3 + 1] - (C.y + 0.07), dz = pos[i * 3 + 2] - sg * Math.abs(C.z) * 0.55;
      const g = Math.exp(-(dx * dx / (0.06 * 0.06) + dy * dy / (0.07 * 0.07) + dz * dz / (0.075 * 0.075)));
      if (g < 0.02) continue;
      const up = Math.min(Math.max(nrm[i * 3 + 1] * 0.8 - nrm[i * 3] * 0.4, 0), 1);   // skin facing up or back
      const w = g * (0.3 + 0.7 * up);
      tp[sd][i * 3] = -0.3 * w; tp[sd][i * 3 + 1] = 1.0 * w; tp[sd][i * 3 + 2] = -sg * 0.15 * w;
    }
    // Rear and outer shoulder mass (rear deltoid, teres, top of the lat where it wraps the arm): with the arm overhead that
    // corner sits on the outside of the shoulder seen from behind, and plain skinning leaves it thin and hollow. Push the skin
    // there out along its normal, round at the back of the shoulder just below the joint.
    const rd = [new Float32Array(n * 3), new Float32Array(n * 3)];
    { const W3 = typeof window !== 'undefined' ? window : {}, RX = W3.__rdx ?? 0.05, RY = W3.__rdy ?? 0.07, RS = W3.__rds ?? 0.065;
      for (let i = 0; i < n; i++) {
        const sd = pos[i * 3 + 2] > 0 ? 1 : 0, sg = sd ? 1 : -1, C = R[`uarm${sd}`];
        const dx = pos[i * 3] - (C.x - RX), dy = pos[i * 3 + 1] - (C.y - RY), dz = pos[i * 3 + 2] - (C.z + sg * 0.0);
        const g = Math.exp(-(dx * dx + dy * dy * 0.7 + dz * dz) / (RS * RS)); if (g < 0.02) continue;
        const face = Math.min(Math.max(-nrm[i * 3] * 0.7 + nrm[i * 3 + 2] * sg * 0.7, 0), 1);   // skin facing back or out
        const w = g * face; for (let c = 0; c < 3; c++) rd[sd][i * 3 + c] = nrm[i * 3 + c] * w;
      } }
    // Glute fill (Alan 11 Dec): in a deep hinge the glute is stretched over the hip and reads flat even with the helper
    // above. Push the glute skin back and a little down (never out to the side, so the hips don't widen), strongest on the
    // lower half of the cheek and fading out at the cleft, the top of the shorts and the gluteal fold. Driven by hip flexion.
    const gl = [new Float32Array(n * 3), new Float32Array(n * 3)];
    { const W4 = typeof window !== 'undefined' ? window : {}, ss = (a, b, x) => { const t = Math.min(Math.max((x - a) / (b - a), 0), 1); return t * t * (3 - 2 * t); };
      const GY = W4.__gly ?? -0.04, GDN = W4.__gdn ?? 0.35;
      for (let i = 0; i < n; i++) {
        const sd = pos[i * 3 + 2] > 0 ? 1 : 0, H = R[`uleg${sd}`], hz = Math.abs(H.z);
        const x = pos[i * 3], y = pos[i * 3 + 1] - H.y, az = Math.abs(pos[i * 3 + 2]);
        const back = ss(0.15, 0.6, -nrm[i * 3]) * ss(H.x - 0.02, H.x - 0.05, x);
        const vert = y < GY ? ss(-0.17, GY, y) : ss(W4.__gtop ?? 0.04, GY, y);
        const lat = ss(0.005, 0.035, az) * ss(hz + (W4.__glo ?? 0.07), hz + (W4.__glo ?? 0.07) - 0.06, az);
        const w = back * vert * lat; if (w < 0.01) continue;
        gl[sd][i * 3] = -w; gl[sd][i * 3 + 1] = -GDN * w; gl[sd][i * 3 + 2] = 0;
      } }
    geo.morphAttributes.position = [...sh, ...lt, ...tp, ...rd, ...gl].map((a) => new BufferAttribute(a, 3)); geo.morphTargetsRelative = true; }
  geo.setAttribute('restPos', new BufferAttribute(pos.slice(), 3));
  // ---- Delta mush around the shoulders ----
  // Linear blend skinning can't make an armpit: with the arms raised, the skin between the side of the back and the arm
  // either collapses (the notch) or folds. Delta mush is the standard fix: skin the region as usual, smooth it (which
  // removes the folds and fills the notch), then add back the surface detail the rest pose had over its own smoothed
  // version, carried in a frame that turns with the surface. Done on the CPU for the shoulder and armpit region of each
  // side; those vertices then follow a pass-through bone ('mush') whose position is written each frame.
  // Armpit weight smoothing: the skin weights jump between the torso-weighted side of the chest and back and the
  // arm-weighted armpit, so a raised arm tore the skin there and an arm at the side crushed it. A few passes of
  // neighbour averaging over a band round each armpit make the change gradual (top four influences kept).
  { const W0 = typeof window !== 'undefined' ? window : {}, AR = W0.__ar ?? 0.15, AIT = W0.__ait ?? 10, n = pos.length / 3;
    if (AIT > 0) {
      const si = geo.attributes.skinIndex.array, zone = new Float32Array(n), nbW = new Map();
      for (let i = 0; i < n; i++) { const sd = pos[i * 3 + 2] > 0 ? 1 : 0, C = R[`uarm${sd}`];
        const dd = Math.hypot(pos[i * 3] - (C.x - 0.01), pos[i * 3 + 1] - (C.y - 0.06), pos[i * 3 + 2] - C.z * 0.9);
        const t = Math.min(Math.max((AR - dd) / (AR * 0.5), 0), 1); zone[i] = t * t * (3 - 2 * t); }
      const add = (a, c) => { if (!nbW.has(a)) nbW.set(a, new Set()); nbW.get(a).add(c); };
      for (let f = 0; f < tris.length; f += 3) { const a = tris[f], b2 = tris[f + 1], c = tris[f + 2];
        if (zone[a] > 0 || zone[b2] > 0 || zone[c] > 0) { add(a, b2); add(a, c); add(b2, a); add(b2, c); add(c, a); add(c, b2); } }
      const get = (i) => { const m = new Map(); for (let k = 0; k < 4; k++) { const w = swf[i * 4 + k]; if (w > 0) m.set(si[i * 4 + k], (m.get(si[i * 4 + k]) || 0) + w); } return m; };
      let cur = new Map(); for (const i of nbW.keys()) cur.set(i, get(i));
      for (let it = 0; it < AIT; it++) { const nx = new Map();
        for (const [i, m] of cur) { if (!(zone[i] > 0)) { nx.set(i, m); continue; }
          const acc = new Map(); const N = nbW.get(i); for (const j of N) for (const [bn, w] of (cur.get(j) || get(j))) acc.set(bn, (acc.get(bn) || 0) + w / N.size);
          const out = new Map(); const z = zone[i] * 0.5;
          for (const bn of new Set([...m.keys(), ...acc.keys()])) out.set(bn, (m.get(bn) || 0) * (1 - z) + (acc.get(bn) || 0) * z);
          nx.set(i, out); }
        cur = nx; }
      if (typeof window !== 'undefined') window.__azn = [...zone].filter((z) => z > 0).length + '/' + cur.size;
      for (const [i, m] of cur) { if (!(zone[i] > 0)) continue;
        const top = [...m.entries()].sort((p, q) => q[1] - p[1]).slice(0, 4), s = top.reduce((x, e) => x + e[1], 0) || 1;
        for (let k = 0; k < 4; k++) { si[i * 4 + k] = top[k] ? top[k][0] : 0; swf[i * 4 + k] = top[k] ? top[k][1] / s : 0; } }
    }
  }
  const MUSH = (() => {
    const W2 = typeof window !== 'undefined' ? window : {};
    if (W2.__mush === false) return null;
    const n = pos.length / 3, si0 = geo.attributes.skinIndex.array.slice(), sw0 = swf.slice(), rest = pos.slice(), names = data.names;
    const RAD = W2.__mr ?? 0.27, CORE = W2.__mc ?? 0.15, IT = W2.__mi ?? 24;
    const ok = new Set((W2.__mua ? ['torso', 'shoulder0', 'shoulder1', 'clav0', 'clav1', 'uarm0', 'uarm1', 'neck'] : ['torso', 'shoulder0', 'shoulder1', 'clav0', 'clav1', 'neck']).map((x) => names.indexOf(x)));
    const alpha = new Float32Array(n), trapW = new Float32Array(n), ss_ = (a, b, x) => { const t = Math.min(Math.max((x - a) / (b - a), 0), 1); return t * t * (3 - 2 * t); };
    for (let i = 0; i < n; i++) {
      if (!ok.has(si0[i * 4])) continue;
      const sd = rest[i * 3 + 2] > 0 ? 1 : 0, C = R[`uarm${sd}`];
      // centred a little below and behind the shoulder joint (the armpit), reaching down the side of the back
      const dx = rest[i * 3] - (C.x - 0.02), dy = (rest[i * 3 + 1] - (C.y - 0.08)) * 0.8, dz = rest[i * 3 + 2] - C.z * 0.85;
      const d = Math.hypot(dx, dy, dz);
      // a second centre on the trapezius between the neck and the shoulder: overhead, the arm rises beside the head and the
      // trap has to slope up to meet it (left alone it stays low and leaves a deep notch between neck and arm)
      const TR = W2.__tr ?? 0.13, TY = W2.__ty ?? 0.08, d2 = Math.hypot(rest[i * 3] - (C.x - 0.03), rest[i * 3 + 1] - (C.y + TY), rest[i * 3 + 2] - C.z * 0.55);
      const t1 = Math.min(Math.max((RAD - d) / (RAD - CORE), 0), 1), t2 = Math.min(Math.max((TR - d2) / (TR * 0.45), 0), 1), t = Math.max(t1, t2);
      if (t <= 0) continue; alpha[i] = t * t * (3 - 2 * t); trapW[i] = Math.exp(-(d2 * d2) / ((W2.__tws ?? 0.09) ** 2)) * ss_(C.x + 0.06, C.x - 0.02, rest[i * 3]);
    }
    // clothing (the crop top, shorts) is a separate shell over the skin: smoothing it on its own pulled its hems in and
    // left it out of step with the skin under it. It is left out of the smoothing and instead moves with the nearest
    // skin vertex's correction.
    const zoneA = b64(d.zone, Uint8Array), cloth = [], clothTo = new Map(), clothA = new Map();
    // cloth = the shells (top, shorts, hair: painted anything but skin). Skin with a non-zero zone (the neck and the skin
    // around it) stays in the smoothing: treated as cloth it took other vertices' corrections and showed as grey blotches
    const paintA = b64(d.paint, Uint8Array);
    for (let i = 0; i < n; i++) if (alpha[i] > 0 && zoneA[i] !== 0 && paintA[i] !== 0) { cloth.push(i); clothA.set(i, alpha[i]); alpha[i] = 0; }
    const reg = []; for (let i = 0; i < n; i++) if (alpha[i] > 0) reg.push(i);
    // each cloth vertex takes a distance-weighted blend of the corrections of the skin within CR under it (a single nearest
    // skin vertex gave neighbouring cloth vertices different corrections, which made the neckline jagged)
    const CR = W2.__cr ?? 0.08;
    for (const c of cloth) { const ks = [], ws = []; let sw = 0;
      for (const i of reg) { const dd = Math.sqrt((rest[i * 3] - rest[c * 3]) ** 2 + (rest[i * 3 + 1] - rest[c * 3 + 1]) ** 2 + (rest[i * 3 + 2] - rest[c * 3 + 2]) ** 2);
        if (dd < CR) { const w = (1 - dd / CR) ** 2; ks.push(i); ws.push(w); sw += w; } }
      if (sw > 0) clothTo.set(c, [ks, ws.map((w) => w / sw)]); }
    // neighbours (one ring) from the triangles
    const nb = new Map(); const addN = (a, b) => { if (!nb.has(a)) nb.set(a, new Set()); nb.get(a).add(b); };
    for (let f = 0; f < tris.length; f += 3) { const a = tris[f], b = tris[f + 1], c = tris[f + 2];
      if (alpha[a] > 0 || alpha[b] > 0 || alpha[c] > 0) { addN(a, b); addN(a, c); addN(b, a); addN(b, c); addN(c, a); addN(c, b); } }
    const nbr = new Map(reg.map((i) => [i, [...(nb.get(i) || [])]]));
    // fade the mush out toward any skin vertex left outside the region (the armpit's arm-weighted skin): a fully smoothed
    // vertex beside one that isn't smoothed at all opened thin slits there. Hops through the mesh from that edge.
    { const inR = new Set(reg), clothS = new Set(clothTo.keys()), HOPS = W2.__mh ?? 6, hop = new Map(); let front = [];
      for (const i of reg) if ((nbr.get(i) || []).some((j) => !inR.has(j) && !clothS.has(j))) { hop.set(i, 1); front.push(i); }
      for (let h = 2; h <= HOPS && front.length; h++) { const nx = []; for (const i of front) for (const j of nbr.get(i)) if (inR.has(j) && !hop.has(j)) { hop.set(j, h); nx.push(j); } front = nx; }
      for (const [i, h] of hop) { const t = (h - 1) / HOPS; alpha[i] *= t * t * (3 - 2 * t); } }
    const ext = [];
    if (W2.__cor !== false) { const inR = new Set(reg), armB = new Set(['uarm0', 'uarm1'].map((x) => names.indexOf(x))), gird = new Set(['torso', 'shoulder0', 'shoulder1', 'clav0', 'clav1', 'neck'].map((x) => names.indexOf(x)));
      for (let i = 0; i < n; i++) { if (inR.has(i) || clothTo.has(i) || !armB.has(si0[i * 4])) continue;
        let g = 0; for (let k = 1; k < 4; k++) if (gird.has(si0[i * 4 + k])) g += sw0[i * 4 + k]; if (g > 0.005) ext.push(i); } }
    const active = new Set(reg); for (const i of reg) for (const j of nbr.get(i)) active.add(j); for (const i of ext) active.add(i);
    for (const c of clothTo.keys()) active.add(c);
    const act = [...active];
    const triR = []; for (let f = 0; f < tris.length; f += 3) if (alpha[tris[f]] > 0 || alpha[tris[f + 1]] > 0 || alpha[tris[f + 2]] > 0) triR.push(f);
    const smooth = (P) => {   // P: Map-like Float32Array over all verts (only active ones meaningful); smooths region verts only
      let A = P.slice(), B = P.slice();   // never write into the input (it was overwriting the stored rest shape)
      for (let it = 0; it < IT; it++) {
        for (const i of reg) { const N = nbr.get(i); let x = 0, y = 0, z = 0; for (const j of N) { x += A[j * 3]; y += A[j * 3 + 1]; z += A[j * 3 + 2]; }
          const k = 1 / N.length; B[i * 3] = x * k; B[i * 3 + 1] = y * k; B[i * 3 + 2] = z * k; }
        const t = A; A = B; B = t; for (const i of reg) { B[i * 3] = A[i * 3]; B[i * 3 + 1] = A[i * 3 + 1]; B[i * 3 + 2] = A[i * 3 + 2]; }
      }
      return A;
    };
    let normalsOf = (P) => { const N = new Float32Array(n * 3);
      for (const f of triR) { const a = tris[f], b = tris[f + 1], c = tris[f + 2];
        const ux = P[b * 3] - P[a * 3], uy = P[b * 3 + 1] - P[a * 3 + 1], uz = P[b * 3 + 2] - P[a * 3 + 2], vx = P[c * 3] - P[a * 3], vy = P[c * 3 + 1] - P[a * 3 + 1], vz = P[c * 3 + 2] - P[a * 3 + 2];
        const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
        for (const q of [a, b, c]) { N[q * 3] += nx; N[q * 3 + 1] += ny; N[q * 3 + 2] += nz; } }
      return N; };
    const frameAt = (S, N, i) => { const nn = V(N[i * 3], N[i * 3 + 1], N[i * 3 + 2]).normalize(), j = nbr.get(i)[0];
      const t = V(S[j * 3] - S[i * 3], S[j * 3 + 1] - S[i * 3 + 1], S[j * 3 + 2] - S[i * 3 + 2]); t.addScaledVector(nn, -t.dot(nn)).normalize();
      return [t, nn.clone().cross(t), nn]; };
    // rest: detail = rest - smoothed rest, in the smoothed surface's local frame
    // face winding check: our face normals must point the same way as the mesh's own (outward) normals
    { const N0 = normalsOf(rest), gn = geo.attributes.normal.array; let dp = 0; for (const i of reg) dp += N0[i * 3] * gn[i * 3] + N0[i * 3 + 1] * gn[i * 3 + 1] + N0[i * 3 + 2] * gn[i * 3 + 2];
      if (dp < 0) { const nO = normalsOf; normalsOf = (P) => { const N = nO(P); for (let k = 0; k < N.length; k++) N[k] = -N[k]; return N; }; } }
    const Sr = smooth(rest), Nr = normalsOf(Sr), delta = new Float32Array(n * 3);
    for (const i of reg) { const [t, b, nn] = frameAt(Sr, Nr, i), d = V(rest[i * 3] - Sr[i * 3], rest[i * 3 + 1] - Sr[i * 3 + 1], rest[i * 3 + 2] - Sr[i * 3 + 2]);
      delta[i * 3] = d.dot(t); delta[i * 3 + 1] = d.dot(b); delta[i * 3 + 2] = d.dot(nn); }
    // the region follows the pass-through bone; morph shapes off there (the mush takes their place)
    const si = geo.attributes.skinIndex.array, mI = NAMES.indexOf('mush');
    for (const i of [...reg, ...clothTo.keys(), ...ext]) { si[i * 4] = mI; si[i * 4 + 1] = 0; si[i * 4 + 2] = 0; si[i * 4 + 3] = 0; swf[i * 4] = 1; swf[i * 4 + 1] = 0; swf[i * 4 + 2] = 0; swf[i * 4 + 3] = 0; }
    // keep the shapes (deltoid, trap, lat) for the mush's own skinning pass, then take them out of the drawn region
    const morph0 = (geo.morphAttributes.position || []).map((a) => a.array.slice());
    for (const a of geo.morphAttributes.position || []) for (const i of [...reg, ...clothTo.keys(), ...ext]) a.array.set([0, 0, 0], i * 3);
    // ---- Centres of rotation (9 Dec trial, window.__cor) ----
    // Linear blending averages where each bone would put a vertex. With the arm overhead the torso side and the arm are
    // about 170 degrees apart, so a vertex shared between them lands near the joint axis and the skin collapses into a flat
    // flap (the pinched deltoid). The fix used here: blend the bones' ROTATIONS (as quaternions) instead of their end
    // positions, and turn each vertex about its own centre of rotation, a point worked out once from the rest pose as the
    // average position of the skin whose weights are most like this vertex's (Le and Hodgins 2016). The centre itself
    // still moves by the ordinary blend, so the surface stays attached; the volume round the joint is kept.
    let cor = COR_CACHE.get(buildName + ':' + n) || null;
    const COR_ON = W2.__cor !== false;   /* on by default since 8 Dec (Alan); window.__cor = false gives the old blending */
    if (COR_ON && !cor) {
      const SIG = 0.1, pairT = new Map(), nT = tris.length / 3;
      // per triangle: averaged weights, centroid, area; listed under every pair of bones it is weighted to
      for (let f = 0; f < nT; f++) { const a = tris[f * 3], b_ = tris[f * 3 + 1], c = tris[f * 3 + 2], w = new Map();
        for (const v of [a, b_, c]) for (let k = 0; k < 4; k++) { const x = sw0[v * 4 + k]; if (x > 0) w.set(si0[v * 4 + k], (w.get(si0[v * 4 + k]) || 0) + x / 3); }
        if (w.size < 2) continue;
        const ux = rest[b_ * 3] - rest[a * 3], uy = rest[b_ * 3 + 1] - rest[a * 3 + 1], uz = rest[b_ * 3 + 2] - rest[a * 3 + 2], vx = rest[c * 3] - rest[a * 3], vy = rest[c * 3 + 1] - rest[a * 3 + 1], vz = rest[c * 3 + 2] - rest[a * 3 + 2];
        const ar = 0.5 * Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx);
        const cx = (rest[a * 3] + rest[b_ * 3] + rest[c * 3]) / 3, cy = (rest[a * 3 + 1] + rest[b_ * 3 + 1] + rest[c * 3 + 1]) / 3, cz = (rest[a * 3 + 2] + rest[b_ * 3 + 2] + rest[c * 3 + 2]) / 3;
        const ks = [...w.keys()].sort((p, q) => p - q);
        for (let p = 0; p < ks.length; p++) for (let q = p + 1; q < ks.length; q++) { const key = ks[p] * 256 + ks[q]; if (!pairT.has(key)) pairT.set(key, []); pairT.get(key).push([w.get(ks[p]), w.get(ks[q]), cx, cy, cz, ar]); } }
      cor = new Float32Array(n * 3).fill(NaN);
      for (const i of act) { const bw = []; for (let k = 0; k < 4; k++) if (sw0[i * 4 + k] > 0.001) bw.push([si0[i * 4 + k], sw0[i * 4 + k]]);
        if (bw.length < 2) continue; bw.sort((p, q) => p[0] - q[0]);
        let sx = 0, sy = 0, sz = 0, sw_ = 0;
        for (let p = 0; p < bw.length; p++) for (let q = p + 1; q < bw.length; q++) { const L = pairT.get(bw[p][0] * 256 + bw[q][0]); if (!L) continue; const wj = bw[p][1], wk = bw[q][1];
          for (const [tj, tk, cx, cy, cz, ar] of L) { const d = wj * tk - wk * tj, s = wj * wk * tj * tk * Math.exp(-(d * d) / (SIG * SIG)) * ar; sx += s * cx; sy += s * cy; sz += s * cz; sw_ += s; } }
        if (sw_ > 1e-12) { cor[i * 3] = sx / sw_; cor[i * 3 + 1] = sy / sw_; cor[i * 3 + 2] = sz / sw_; } }
      COR_CACHE.set(buildName + ':' + n, cor);
    }
    if (!COR_ON) cor = null;
    return { clothTo, clothA, trapW, morph0, reg, act, alpha, si0, sw0, rest, delta, smooth, normalsOf, frameAt, n, cor, ext, extQ: new Float32Array(ext.length * 4), extI: new Map(ext.map((i, k) => [i, k])), nrm0: geo.attributes.normal.array.slice() };
  })();
  const mesh = new SkinnedMesh(geo, mat), line = new SkinnedMesh(geo, outline);
  mesh.add(...bones);
  for (const m of [mesh, line]) { m.frustumCulled = false; m.bind(skeleton, new Matrix4()); }
  group.add(mesh, line);

  const idx = Object.fromEntries(NAMES.map((n, i) => [n, i]));
  const set = (name, M) => { const b = bones[idx[name]]; const p = restOf(name); b.matrix.copy(M).multiply(new Matrix4().makeTranslation(p.x, p.y, p.z)); b.matrixWorldNeedsUpdate = true; };
  const X = V(1, 0, 0), Y = V(0, 1, 0);

  // Rest-pose hand frames: palm line (wrist -> middle knuckle) and palm normal (toward the thumb's pad).
  const handRest = [0, 1].map((s) => {
    const w = R[`hand${s}`], dir = R[`f3_1${s}`].clone().sub(w).normalize();
    const lat = R[`f5_1${s}`].clone().sub(R[`f2_1${s}`]).normalize();
    let n = dir.clone().cross(lat).normalize();
    const thumb = V(...d.extra[`tip${s}`][0]).sub(w);
    if (thumb.dot(n) < 0) n.negate();
    return { dir, n, lat };
  });
  // How far each finger fans out from the middle finger at rest (around the palm normal); posed hands
  // close that gap so the fingers sit together on the handle.
  const spread = [0, 1].map((s) => {
    const n = handRest[s].n, proj = (v) => v.clone().addScaledVector(n, -v.dot(n)).normalize();
    const mid = proj(R[`f3_2${s}`].clone().sub(R[`f3_1${s}`]));
    return [1, 2, 3, 4, 5].map((f) => { const d_ = proj(R[`f${f}_2${s}`].clone().sub(R[`f${f}_1${s}`])); return Math.atan2(n.dot(d_.clone().cross(mid)), d_.dot(mid)); });
  });
  // Foot direction at rest: the long axis of the sole (the toe joint sits ~6 deg off it, which turned the feet in).
  const footRest = [0, 1].map((s) => {
    const si = geo.attributes.skinIndex.array, fi = idx[`foot${s}`]; let n = 0, mx = 0, mz = 0, sxx = 0, sxz = 0, szz = 0;
    for (let i = 0; i < pos.length / 3; i++) if (si[i * 4] === fi && pos[i * 3 + 1] < 0.06) { const x = pos[i * 3], z = pos[i * 3 + 2]; n++; mx += x; mz += z; sxx += x * x; sxz += x * z; szz += z * z; }
    mx /= n; mz /= n; const a = sxx / n - mx * mx, b = sxz / n - mx * mz, c = szz / n - mz * mz;
    const th = 0.5 * Math.atan2(2 * b, a - c); const f = V(Math.cos(th), 0, Math.sin(th)); if (f.x < 0) f.negate(); return f;
  });
  const TOE_SIGN = globalThis.__toeSign ?? 1;
  const CURL = [[0, 0, 0], [62, 78, 48], [66, 80, 46], [68, 80, 44], [70, 82, 42]];

  const BAR_R = 0.016;
  const axDist = (A, p) => { const v = p.clone().sub(A.gripC); v.addScaledVector(A.gripZ, -v.dot(A.gripZ)); return v; };
  const handAt = (A, fdir, hr, s, k = 1) => {
    const pD = A.palmDir.clone().multiplyScalar(k).addScaledVector(fdir, 1 - k).normalize();
    const pn = A.palmN.clone().addScaledVector(pD, -A.palmN.dot(pD)).normalize();
    const Rh_ = aim(hr.dir, hr.n, pD, pn);
    return { pD, pn, Rh_, Mh_: rigid(Rh_, R[`hand${s}`], A.wrist) };
  };
  // Palm-side skin of each hand (rest pose), used to keep the palm on the handle's surface instead of in it.
  const palmVerts = [0, 1].map((s) => {
    const w = R[`hand${s}`], { n } = handRest[s], si = geo.attributes.skinIndex.array, out = [];
    const ok = new Set([idx[`hand${s}`]]);
    for (let i = 0; i < pos.length / 3; i += 1) {
      if (!ok.has(si[i * 4]) || swf[i * 4] < 0.6) continue;
      const p = V(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]);
      if (p.clone().sub(w).dot(n) > 0) out.push(p);
    }
    return out;
  });
  // ---- QA hooks (used by qa.py): hand skin vertices per side, sampled ----
  const handVerts = [0, 1].map((s) => {
    const si = geo.attributes.skinIndex.array, out = [];
    const ok = new Set([`hand${s}`, ...[1, 2, 3, 4, 5].flatMap((f) => [1, 2, 3].map((j) => `f${f}_${j}${s}`))].map((n) => idx[n]));
    for (let i = 0; i < pos.length / 3; i++) if (ok.has(si[i * 4]) && swf[i * 4] >= 0.5) out.push(i);
    return out.filter((_, k) => k % 3 === 0);
  });
  const tipVert = [0, 1].map((s) => [1, 2, 3, 4, 5].map((f) => {
    const t = V(...d.extra[`tip${s}`][f - 1]); let best = -1, bd = 9;
    for (const i of handVerts[s]) { const dd = V(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]).distanceTo(t); if (dd < bd) { bd = dd; best = i; } }
    return best;
  }));
  const idxVert = [0, 1].map((s) => { const c = R[`f2_1${s}`].clone().lerp(R[`f2_2${s}`], 0.5); let best = -1, bd = 9;
    for (const i of handVerts[s]) { const dd = V(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]).distanceTo(c); if (dd < bd) { bd = dd; best = i; } } return best; });
  const lastA = [null, null], K = {}, hipFlex = [0, 0], elevS = [0, 0], newS = [0, 0];   /* newS: how far each side has switched to the new shoulder (0 arm low .. 1 arm raised) */
  function qa() {
    const v = V(), out = [];
    for (let s = 0; s < 2; s++) {
      const A = lastA[s]; if (!A || !A.gripC) { out.push(null); continue; }
      const world = (i) => mesh.applyBoneTransform(i, v.set(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2])).clone();
      let pen = 9, penAt = '';
      for (const i of handVerts[s]) {
        const p = world(i), r = p.clone().sub(A.gripC), along = r.dot(A.gripZ);
        if (Math.abs(along) > 0.065) continue;
        const c = r.addScaledVector(A.gripZ, -along).length() - BAR_R;
        if (c < pen) { pen = c; penAt = data.names[geo.attributes.skinIndex.array[i * 4]]; }
      }
      const tips = tipVert[s].map((i) => world(i).toArray());
      const tt = world(tipVert[s][0]), tr = tt.clone().sub(A.gripC); tr.addScaledVector(A.gripZ, -tr.dot(A.gripZ));
      out.push({ pen, penAt, thumbOut: tr.length() - BAR_R, tips, idx: world(idxVert[s]).toArray(), grip: A.gripC.toArray(), gz: A.gripZ.toArray() });
    }
    return out;
  }
  // The solver places the wrist for its simple hand; the real palm pad is thicker, so slide the wrist
  // (and with it the whole hand) back off the handle until no palm or knuckle skin is inside it.
  function seatHand(A0, s) {
    if (!A0.gripC) return A0;
    const A = { ...A0, wrist: A0.wrist.clone() };
    // Push along one direction (bar axis -> palm centre) by a smooth maximum of the overlaps, so the
    // correction changes smoothly from frame to frame instead of jumping between the deepest vertices.
    const pc = R[`hand${s}`].clone().lerp(R[`f3_1${s}`], 0.6).addScaledVector(handRest[s].n, 0.012);
    // The hand keeps its orientation (taken from the solver's forearm) and only slides, so the push can't
    // feed back into the hand's angle.
    const fd0 = A0.wrist.clone().sub(A0.elbow).normalize();
    const dir = axDist(A, pc.clone().applyMatrix4(handAt(A, fd0, handRest[s], s).Mh_)).normalize();
    for (let it = 0; it < 3; it++) {
      const H = handAt(A, fd0, handRest[s], s);
      let sum = 0; const tau = 0.0015;
      for (const p of palmVerts[s]) {
        const pen = BAR_R + 0.0015 - axDist(A, p.clone().applyMatrix4(H.Mh_)).length();
        if (pen > 0) sum += pen ** 4;
      }
      // the knuckles (finger base joints) also stay a finger's thickness off the handle, so every finger
      // has room to wrap around it instead of starting inside it
      for (let f = 2; f <= 5; f++) {
        const n = `f${f}_1${s}`, pen = BAR_R + (FT[n] || 0.009) + 0.002 - axDist(A, R[n].clone().applyMatrix4(H.Mh_)).length();
        if (pen > 0) sum += pen ** 4;
      }
      const worst = sum ** 0.25;   // smooth maximum of the overlaps (no bias when nothing overlaps)
      if (window.__seatDbg && it === 0) { let pm = -9, km = -9; for (const p of palmVerts[s]) pm = Math.max(pm, BAR_R + 0.0015 - axDist(A, p.clone().applyMatrix4(H.Mh_)).length());
        for (let f = 2; f <= 5; f++) { const n = `f${f}_1${s}`; km = Math.max(km, BAR_R + (FT[n] || 0.009) + 0.002 - axDist(A, R[n].clone().applyMatrix4(H.Mh_)).length()); }
        (window.__sd = window.__sd || [])[s] = [+(pm * 1000).toFixed(1), +(km * 1000).toFixed(1)]; }
      if (worst <= 0) break;
      A.wrist.addScaledVector(dir, Math.min(worst, 0.025 - A.wrist.distanceTo(A0.wrist)));
    }
    (window.__seat = window.__seat || [])[s] = +(A.wrist.distanceTo(A0.wrist) * 1000).toFixed(1);
    return A;
  }
  function pose(J) {
    // Torso: rigid, from the solver's hip centre and spine axis.
    const Rt = aim(Y, X, J.ax, J.front);
    // If the solver's torso is a different size than this mesh's (male driven by the female's skeleton),
    // stretch the torso so its shoulders land on the solved shoulders.
    let Mt = rigid(Rt, R.torso, J.H);
    if (J.B && J.B.meshDims) {
      const rs = R.uarm1.clone().sub(R.torso), sy = (J.B.torso - 0.05) / rs.y, sz = J.B.shoulderZ / rs.z;
      Mt = new Matrix4().makeTranslation(J.H.x, J.H.y, J.H.z).multiply(Rt).multiply(new Matrix4().makeScale(1, sy, sz)).multiply(new Matrix4().makeTranslation(-R.torso.x, -R.torso.y, -R.torso.z));
    }
    set('torso', Mt);
    if (J.flex) { const { P: P_, n: n_, f: f_ } = J.flex;
      set('lumbar', new Matrix4().makeTranslation(P_.x, P_.y, P_.z).multiply(new Matrix4().makeRotationAxis(n_, f_)).multiply(new Matrix4().makeTranslation(-P_.x, -P_.y, -P_.z)).multiply(Mt));
    } else set('lumbar', Mt);
    // Neck + head turn together along the solver's neck direction.
    const neckP = R.neck.clone().applyMatrix4(Mt);
    const Rn = aim(Y, X, J.neckDir, J.front);
    const Mn = rigid(Rn, R.neck, neckP);
    set('neck', Mn); set('head', Mn);
    const RtInv = Rt.clone().transpose();
    for (let s = 0; s < 2; s++) {
      const L = J.legs[s], A = { ...seatHand(J.arms[s], s) }; lastA[s] = A;
      // Shoulder girdle follows the arm a little so raised arms don't crease the shoulder.
      const armRest = R[`farm1${s}`].clone().sub(R[`uarm${s}`]).normalize();
      const armNow = A.elbow.clone().sub(A.shoulder).applyMatrix4(RtInv).normalize();
      const q = new Quaternion().setFromUnitVectors(armRest, armNow);
      // Arms overhead: the shoulder blade rotates up and the shoulder shrugs, so the delts ride up and out
      // instead of folding into the upper chest. Lift the girdle and the top of the arm with elevation.
      const elev = Math.acos(Math.max(-1, Math.min(1, -armNow.y)));   // 0 = arm hanging, PI = straight up (torso frame)
      const lt = Math.min(Math.max((elev - rad(80)) / rad(90), 0), 1), lk = lt * lt * (3 - 2 * lt);
      elevS[s] = elev;
      /* the new shoulder comes in as the arm rises (nothing below 50 degrees, all of it from 100), so arms-down exercises keep the shoulders Alan signed off */
      { const t_ = Math.min(Math.max((elev - rad(50)) / rad(50), 0), 1); newS[s] = (MUSH && MUSH.cor) ? t_ * t_ * (3 - 2 * t_) : 0; }
      const LF_ = (typeof window !== 'undefined' && window.__lf != null) ? window.__lf : 1; const liftL = V(0, 0.03 * lk * LF_, (s ? 1 : -1) * 0.012 * lk * LF_);   // up 3 cm, out 1.2 cm at full elevation
      const lift = liftL.clone().transformDirection(Mt).multiplyScalar(liftL.length());
      // shrug: the whole shoulder girdle rides up the spine (the engine already raised the shoulder joint)
      const shrugV = J.ax.clone().multiplyScalar((Array.isArray(J.shrug) ? J.shrug[s] : J.shrug) || 0); lift.add(shrugV);   /* per side: an overhead arm raises its own shoulder */
      // The lifted shoulder must still reach the hand with a full-length upper arm. Raise it only as far as the
      // arm can still reach the grip, then re-bend the elbow from the lifted shoulder (hand stays put). Without
      // this the upper arm was squashed 10-13% on every overhead and hanging movement.
      if (ARM_FIX()) {
        const Lu = A.shoulder.distanceTo(A.elbow), Lf = A.elbow.distanceTo(A.wrist), Lmax = Lu + Lf - 0.003;
        const armL = lift.clone().sub(shrugV);   // the shrug is already in the solver's shoulder
        const reach = (f) => A.wrist.distanceTo(A.shoulder.clone().addScaledVector(armL, f));
        let f = 1;
        if (reach(1) > Lmax) { if (reach(0) >= Lmax) f = 0; else { let lo = 0, hi = 1; for (let it = 0; it < 14; it++) { const m = (lo + hi) / 2; if (reach(m) > Lmax) hi = m; else lo = m; } f = lo; } }
        armL.multiplyScalar(f); lift.copy(armL).add(shrugV);
        const S1_ = A.shoulder.clone().add(armL);
        A.elbow = twoBone(S1_, A.wrist, Lu, Lf, A.elbow.clone().sub(S1_.clone().lerp(A.wrist, 0.5)));
      }
      // deltoid fullness for this arm (metres along the skin normal at full elevation)
      // The cap shape fills out a raised arm's deltoid (built for arms raised out to the side). With the arm raised forward
      // and the elbow pointing forward (overhead triceps extension) that cap turns to face backward and pushed out a bump
      // behind the shoulder, so fade it out as the raise turns from out-to-the-side to straight forward. Opt-in per exercise
      // (now on for every exercise: with the girdle taking a share of the arm's twist, the cap was only adding a bump).
      const fwdR = Math.max(armNow.x, 0) / (Math.max(armNow.x, 0) + Math.abs(armNow.z) + 1e-3), fq = Math.min(Math.max((fwdR - 0.4) / 0.3, 0), 1);
      const dFlex = W_dF() ? 1 : 1 - fq * fq * (3 - 2 * fq) * Math.min(Math.max((elev - rad(110)) / rad(40), 0), 1);
      if (typeof window !== 'undefined' && window.__dfLog) window.__dfMin = Math.min(window.__dfMin ?? 1, dFlex);
      for (const m_ of [mesh, line]) {
        m_.morphTargetInfluences[s] = ((typeof window !== 'undefined' && window.__dK != null) ? window.__dK : 0.035) * Math.min(Math.max((elev - rad(60)) / rad(100), 0), 1) * dFlex;
        const te = Math.min(Math.max((elev - rad(40)) / rad(60), 0), 1); m_.morphTargetInfluences[4 + s] = ((typeof window !== 'undefined' && window.__trK != null) ? window.__trK : 0.025) * te * te * (3 - 2 * te);
        const re = Math.min(Math.max((elev - rad(80)) / rad(80), 0), 1); m_.morphTargetInfluences[6 + s] = ((typeof window !== 'undefined' && window.__rdK != null) ? window.__rdK : (buildName === 'male' ? 0.05 : 0.035)) * (J.bulk && buildName === 'male' ? J.bulk[1] : 1) * re * re * (3 - 2 * re);
        const le = Math.min(Math.max((elev - rad(85)) / rad(80), 0), 1); m_.morphTargetInfluences[2 + s] = ((typeof window !== 'undefined' && window.__latK != null) ? window.__latK : LATK) * (J.bulk && buildName === 'male' ? J.bulk[0] : 1) * le * le * (3 - 2 * le);   // `bulk` [lats, rear delts]: per-exercise multipliers for him (a loaded overhead hold flexes them harder; her lats were already too wide)
      }
      if (MUSH && MUSH.cor) { const FX = 1 + (((typeof window !== 'undefined' && window.__corfx != null) ? window.__corfx : 0) - 1) * newS[s];   /* new skinning: the fill shapes that propped up the collapse are scaled back (deltoid cap, lat wing, rear deltoid) */
        for (const m_ of [mesh, line]) { const I_ = m_.morphTargetInfluences; if (I_) for (const m of [s, 2 + s, 6 + s]) if (I_[m] != null) I_[m] *= FX; } }
      // Overhead, the shoulder blade rotates up with the arm: the collarbone and shoulder follow the arm more,
      // so the deltoid and the side of the chest ride up with it instead of folding into a crease.
      const W_ = typeof window !== 'undefined' ? window : {}, NEW_ = newS[s], CA = W_.__ca ?? 0.6 * (1 - NEW_), SA = W_.__sa ?? 0.25 * (1 - NEW_);   /* new skinning: the swing is shared evenly (collarbone 35%, shoulder 67%) at every elevation */
      // Twist: the upper arm bone turns about its own axis (biceps toward the elbow bend) as well as swinging. The girdle
      // bones only swung, so with the arm overhead and turned (presses, overhead extensions) the skin between them
      // twisted like a candy wrapper and the shoulder went thin. Hand the girdle a share of the arm's twist too.
      const Ru = aim(armRest, X, A.elbow.clone().sub(A.shoulder), A.bDir), Qu = new Quaternion().setFromRotationMatrix(RtInv.clone().multiply(Ru));
      const Tw = q.clone().invert().multiply(Qu);   // the arm's rotation left after the swing: a turn about its rest axis
      // only for raised arms (from 60 deg up to fully overhead), so hanging and low-arm exercises keep their shoulders as signed off
      const te_ = Math.min(Math.max((elev - rad(60)) / rad(60), 0), 1), TWS = (W_.__tw ?? 0.9 * (1 - newS[s])) * te_ * te_ * (3 - 2 * te_);   /* with the new skinning the girdle takes none of the twist: blended rotations already carry it, and a share on top wrung the skin into creases from the neck to the shoulder blade */
      for (const [n, f, l, ft] of [[`clav${s}`, 0.35 + CA * lk, 0.5, TWS * 0.4], [`shoulder${s}`, Math.min((W_.__sb ?? (0.75 + (0.67 - 0.75) * NEW_)) + SA * lk, 1), 1, TWS]]) {
        const qf = new Quaternion().slerp(q, f).multiply(new Quaternion().slerp(Tw, ft));
        set(n, new Matrix4().makeTranslation(lift.x * l, lift.y * l, lift.z * l).multiply(Mt.clone().multiply(rigid(new Matrix4().makeRotationFromQuaternion(qf), R[n], R[n]))));
      }
      { // the lat runs from its origin low on the side of the back to its insertion just below the shoulder joint on the
        // upper arm: aim and stretch that line at the arm's current insertion point, so the skin below the armpit follows
        // the arm up in a straight-sided V instead of staying behind on the torso
        const O = R[`lat${s}`], Ow = O.clone().applyMatrix4(Mt), LI = (typeof window !== "undefined" && window.__li != null) ? window.__li : 0.07, Ir = R[`uarm${s}`].clone().addScaledVector(armRest, LI);
        const Sp = A.shoulder.clone().add(lift).sub(shrugV), Iw = Sp.clone().addScaledVector(A.elbow.clone().sub(Sp).normalize(), LI);
        const d0 = Ir.clone().sub(O), d1 = Iw.clone().sub(Ow), kL = Math.min(Math.max(d1.length() / d0.length(), 0.85), 1.5);
        set(`lat${s}`, rigidS(aim(d0, X, d1, J.front), O, Ow, d0, kL)); }
      const S1 = A.shoulder.clone().add(lift).sub(shrugV);
      // Upper arm and elbow half of the forearm roll with the elbow bend (biceps side = bDir).
      const uaRest = armRest, faRest = R[`hand${s}`].clone().sub(R[`farm1${s}`]).normalize();
      const kU = A.elbow.distanceTo(S1) / R[`farm1${s}`].distanceTo(R[`uarm${s}`]);
      const kF = A.wrist.distanceTo(A.elbow) / R[`hand${s}`].distanceTo(R[`farm1${s}`]);
      K[`uarm${s}`] = kU; K[`farm${s}`] = kF;
      set(`uarm${s}`, rigidS(aim(uaRest, X, A.elbow.clone().sub(S1), A.bDir), R[`uarm${s}`], S1, uaRest, kU));
      const fore = A.wrist.clone().sub(A.elbow);
      const hr = handRest[s];
      // The hand follows the solver's grip frame exactly (k = 1 in handAt), so the hand holds the handle the
      // same way all rep and the cached finger shape stays valid.
      const fdir = J.arms[s].wrist.clone().sub(J.arms[s].elbow).normalize();
      const H_ = handAt(A, fdir, hr, s);
      const pDir = H_.pD, pN = H_.pn, Rh = H_.Rh_;
      // Forearm twist (pronation/supination) = how far the hand has turned from the elbow's frame. Spread it
      // along the forearm (elbow half takes 45%, wrist half 90%) so the skin doesn't pinch into an hourglass.
      // The forearm's roll is referenced to the elbow hinge axis (upper arm x biceps side), which stays
      // well defined at any elbow bend (the biceps direction itself lines up with a fully bent forearm).
      const ua = A.elbow.clone().sub(A.shoulder).normalize();
      const hinge = ua.clone().cross(A.bDir).normalize();
      const xr = X.clone().addScaledVector(uaRest, -X.dot(uaRest)).normalize(), hinge0 = uaRest.clone().cross(xr).normalize();
      const R1 = aim(faRest, hinge0, fore, hinge), fa = fore.clone().normalize();
      const a1 = hr.n.clone().transformDirection(R1); a1.addScaledVector(fa, -a1.dot(fa)).normalize();
      const a2 = pN.clone().addScaledVector(fa, -pN.dot(fa)).normalize();
      const tw = Math.atan2(fa.dot(a1.clone().cross(a2)), a1.dot(a2));
      (window.__twist = window.__twist || [])[s] = tw * 180 / Math.PI;
      const twisted = (f) => new Matrix4().makeRotationAxis(fa, tw * f).multiply(R1);
      set(`farm1${s}`, rigidS(twisted(0.45), R[`farm1${s}`], A.elbow, faRest, kF));
      const midP = A.elbow.clone().addScaledVector(fore, R[`farm2${s}`].distanceTo(R[`farm1${s}`]) / R[`hand${s}`].distanceTo(R[`farm1${s}`]));
      set(`farm2${s}`, rigidS(twisted(0.9), R[`farm2${s}`], midP, faRest, kF));
      const Mh = H_.Mh_;
      { const hd = R[`f3_1${s}`].clone().applyMatrix4(Mh).sub(A.wrist).normalize(); const fz = fore.clone().normalize();
        const ang = Math.acos(Math.min(1, hd.dot(fz))) * 180 / Math.PI; const sgn = Math.sign(hd.clone().sub(fz).dot(pN));
        (window.__wrist = window.__wrist || [])[s] = +(ang * sgn).toFixed(1); }
      set(`hand${s}`, Mh);
      // Fingers wrap the handle: each joint bends just until the next knuckle sits on the handle's surface
      // (handle radius + finger thickness from the handle's axis), so fingers never sink into the bar.
      // Fingers and thumb are solved once the grip has settled (a few frames in) and then held fixed relative
      // to the hand for the rest of the exercise, so they never twitch: the hand holds the handle the same way
      // through the whole rep. Until then they are solved every frame.
      if (A.flat) {
        // Flat palm on a surface: fingers relaxed and straight, closed together, thumb at rest beside them.
        // `fist`: fingers curled into a loose fist (forearm plank), thumb resting over them.
        const curlAx = pDir.clone().cross(pN).normalize();
        for (let f = 1; f <= 5; f++) {
          let M = Mh.clone();
          if (f > 1) M = rotAbout(pN, spread[s][f - 1] * (A.fist || A.cup ? 0.7 : 1.0), R[`f${f}_1${s}`].clone().applyMatrix4(Mh)).multiply(M);
          // Weight on a flat hand (pushups): the thumb lies flat in the plane of the palm, spread out to the side,
          // instead of hanging below it (and through the floor).
          if (f === 1 && !A.fist && !A.cup) {
            const base = R[`f1_1${s}`].clone().applyMatrix4(M), tip0 = V(...d.extra[`tip${s}`][0]), plane = R[`f2_1${s}`].clone().applyMatrix4(Mh);
            const h = (MM) => tip0.clone().applyMatrix4(MM).sub(plane).dot(pN) - 0.004;
            const tip = tip0.clone().applyMatrix4(M), ax_ = tip.clone().sub(base).cross(pN).normalize();
            for (const sg of [1, -1]) { let MM = M.clone(), it = 0; while (h(MM) > 0 && it++ < 60) MM = rotAbout(ax_, rad(1.5 * sg), base).multiply(MM); if (h(MM) <= 0) { M = MM; break; } }
          }
          for (let j = 1; j <= 3; j++) {
            // `cup`: fingers bent part way, wrapping up around the rim of a dumbbell head held from below
            if (A.fist || A.cup) { const ang = A.cup ? (f === 1 ? (globalThis.__ct || A.cupT || [15, 30, 25])[j - 1] : (globalThis.__cf || A.cupF || [55, 40, 20])[j - 1])   // `cupF` / `cupT`: the fingers' / thumb's three bends; `cupT`: the thumb's three bends (negative turns it away from the palm)
               : f === 1 ? [10, 25, 20][j - 1] : CURL[f - 1][j - 1]; const ax_ = f === 1 ? pDir.clone().multiplyScalar(s ? -1 : 1) : curlAx;
              M = rotAbout(ax_, rad(ang), R[`f${f}_${j}${s}`].clone().applyMatrix4(M)).multiply(M); }
            set(`f${f}_${j}${s}`, M);
          }
        }
      } else if (gripCache[s] && A.gripC) {
        for (const [n, L] of gripCache[s]) set(n, Mh.clone().multiply(L));
      } else {
      const rec = new Map(), setF = (n, M) => { rec.set(n, M); set(n, M); };
      const curlAxis = pDir.clone().cross(pN).normalize();
      const distAx = (p) => axDist(A, p).length(), Zh = A.gripZ;
      fingerM[s] = [];
      for (let f = 1; f <= 5; f++) {
        let M = Mh.clone();
        if (f > 1) M = rotAbout(pN, spread[s][f - 1] * 1.0, R[`f${f}_1${s}`].clone().applyMatrix4(Mh)).multiply(M);
        const axisF = f === 1 ? pDir.clone().multiplyScalar(s ? -1 : 1) : curlAxis;
        for (let j = 1; j <= 3; j++) {
          const n = `f${f}_${j}${s}`, p = R[n].clone().applyMatrix4(M);
          const tipRest = j < 3 ? R[`f${f}_${j + 1}${s}`] : V(...d.extra[`tip${s}`][f - 1]);
          const RT = BAR_R + (FT[n] || 0.0085) + 0.001;
          // clearance of the whole segment (several points along it, not just its end) at bend angle a
          const clr = (a) => {
            const Ma = rotAbout(axisF, rad(a), p).multiply(M); let mn = 9;
            for (const t of [0.35, 0.65, 1]) mn = Math.min(mn, distAx(R[n].clone().lerp(tipRest, t).applyMatrix4(Ma)));
            return mn - RT;
          };
          const maxA = f === 1 ? 45 : 115;
          let best;
          if (f === 1) { setF(n, M); continue;   // thumb is solved after the fingers (below)
          } else {
            // Continuous curl: starting open (-30 deg), bend until the segment first touches the handle. If it
            // can't clear even fully open, take the angle with the least overlap. No branch switching.
            const LO = -30;
            const cLO = clr(LO);
            if (window.__fdbg) (window.__fd = window.__fd || {})[`${s}${f}${j}`] = [+cLO.toFixed(4)];
            if (cLO >= 0) {
              best = maxA;
              for (let a = LO + 2.5; a <= maxA; a += 2.5) if (clr(a) < 0) { let lo = a - 2.5, hi = a; for (let k = 0; k < 7; k++) { const mid = (lo + hi) / 2; if (clr(mid) < 0) hi = mid; else lo = mid; } best = lo; break; }
            } else {
              let bc = -9; best = LO;
              for (let a = LO; a <= maxA; a += 2.5) { const c = clr(a); if (c > bc) { bc = c; best = a; } }
            }
          }
          if (window.__fdbg && window.__fd[`${s}${f}${j}`]) window.__fd[`${s}${f}${j}`].push(+best.toFixed(1));
          M = rotAbout(axisF, rad(best), p).multiply(M);
          setF(n, M);
          if (j === 2) fingerM[s][f] = M;
        }
      }
      // Thumb: wraps the handle from the other side and tucks against the index finger (a power grip). Its tip
      // aims at a point just outside the index finger's middle segment; three CCD passes from the rest pose
      // each frame (deterministic, so it moves only as the hand moves), then each joint opens just enough to
      // clear the handle.
      {
        // target: resting on the outside of the index finger's middle segment (a closed power grip)
        const idxMid = R[`f2_2${s}`].clone().lerp(R[`f2_3${s}`], 0.4).applyMatrix4(fingerM[s][2]);
        const out = axDist(A, idxMid).normalize();
        const tgt = idxMid.clone().addScaledVector(out, (FT[`f2_2${s}`] || 0.008) + (FT[`f1_3${s}`] || 0.009) * 0.9);
        // `thumbC`: a C-shaped grip, the thumb wrapping the bar from the other side and resting on the bar itself
        // just beyond the index finger, instead of folding over the top of it
        if (A.thumbC) {
          const zT = R[`f2_1${s}`].clone().sub(R[`f3_1${s}`]).applyMatrix4(new Matrix4().extractRotation(Mh));
          const zs = Math.sign(zT.dot(A.gripZ)) || 1;
          const axPt = idxMid.clone().sub(axDist(A, idxMid));
          // the thumb lies over the bar (about 45 deg bend), its pad on the near-top of the bar, not hooked round the back
          const TB = globalThis.__tb ?? 0.15;
          const back = out.clone().negate().lerp(A.palmDir.clone().negate(), TB).normalize();
          tgt.copy(axPt).addScaledVector(back.addScaledVector(A.gripZ, -back.dot(A.gripZ)).normalize(), BAR_R + (FT[`f1_3${s}`] || 0.009) * 1.2 + (globalThis.__tr ?? 0.02)).addScaledVector(A.gripZ, zs * (A.thumbZ ?? (globalThis.__tz ?? -0.04)));   // `thumbZ`: how far past the index finger the thumb rests (EZ bars bend away just beyond it)
        }
        const tipR = V(...d.extra[`tip${s}`][0]);
        const Ms = [Mh.clone(), null, null, null];
        const rots = [new Matrix4(), new Matrix4(), new Matrix4()];   // per-joint world rotations (about the joint)
        const chain = () => {
          let M = Mh.clone();
          for (let j = 1; j <= 3; j++) { const p = R[`f1_${j}${s}`].clone().applyMatrix4(M); M = rigid(rots[j - 1], p, p).multiply(M); Ms[j] = M; }
          return M;
        };
        for (let pass = 0; pass < 4; pass++) {
          for (let j = 3; j >= 1; j--) {
            const Mtip = chain(), tip = tipR.clone().applyMatrix4(Mtip);
            const pj = R[`f1_${j}${s}`].clone().applyMatrix4(Ms[j]);
            const a = tip.clone().sub(pj), b = tgt.clone().sub(pj);
            if (a.lengthSq() < 1e-10 || b.lengthSq() < 1e-10) continue;
            const q = new Quaternion().setFromUnitVectors(a.normalize(), b.normalize());
            // limit each step so the solve stays smooth
            const ang = 2 * Math.acos(Math.min(1, Math.abs(q.w))); if (ang > 0.6) q.slerp(new Quaternion(), 1 - 0.6 / ang);
            rots[j - 1].premultiply(new Matrix4().makeRotationFromQuaternion(q));
          }
        }
        // C grip: the thumb's two outer joints bend about half as far (roughly 45 deg instead of a sharp hook)
        if (A.thumbC) { const TK = globalThis.__tk ?? 0.3;   // Alan 2026-12-04: thumb curled round, tip just over the index finger
          for (const r of [1, 2]) { const q = new Quaternion().setFromRotationMatrix(rots[r]).slerp(new Quaternion(), TK); rots[r] = new Matrix4().makeRotationFromQuaternion(q); } }
        chain();
        for (let j = 1; j <= 3; j++) {
          const n = `f1_${j}${s}`, RT = BAR_R + (FT[n] || 0.009) + 0.0005;
          const segEnd = j < 3 ? R[`f1_${j + 1}${s}`] : tipR;
          const pen = (M) => { let mn = 9; for (const t of [0.4, 0.75, 1]) mn = Math.min(mn, distAx(R[n].clone().lerp(segEnd, t).applyMatrix4(M))); return mn - RT; };
          let M = Ms[j];
          if (pen(M) < 0) {
            const p = R[n].clone().applyMatrix4(M), ax = R[n].clone().lerp(segEnd, 1).applyMatrix4(M).sub(p).cross(axDist(A, p)).normalize();
            for (let a = 1; a <= 40 && pen(M) < 0; a += 1) M = rotAbout(ax, rad(1), p).multiply(M);
            const fix = M.clone().multiply(Ms[j].clone().invert());
            for (let jj = j; jj <= 3; jj++) Ms[jj] = fix.clone().multiply(Ms[jj]);
          }
          setF(n, Ms[j]);
        }
        if (window.__thumbDbg) (window.__thumbTip = window.__thumbTip || [])[s] = tipR.clone().applyMatrix4(Ms[3]).toArray();
      }
      if (A.gripC && ++gripCount[s] >= 6) { const inv = Mh.clone().invert(); gripCache[s] = [...rec].map(([n, M]) => [n, inv.clone().multiply(M)]); }
      }
      // Legs: thigh and shin roll with the knee's front; the foot follows the solver's foot frame.
      const thR = R[`lleg${s}`].clone().sub(R[`uleg${s}`]), shR = R[`foot${s}`].clone().sub(R[`lleg${s}`]);
      K[`uleg${s}`] = L.knee.distanceTo(L.hip) / thR.length(); K[`lleg${s}`] = L.ankle.distanceTo(L.knee) / shR.length();
      set(`uleg${s}`, rigidS(aim(thR, X, L.knee.clone().sub(L.hip), L.kneeFront), R[`uleg${s}`], L.hip, thR, L.knee.distanceTo(L.hip) / thR.length()));
      set(`lleg${s}`, rigidS(aim(shR, X, L.ankle.clone().sub(L.knee), L.kneeFront), R[`lleg${s}`], L.knee, shR, L.ankle.distanceTo(L.knee) / shR.length()));
      const Mf = rigid(aim(footRest[s], Y, L.fDir, L.fN), R[`foot${s}`], L.ankle);
      set(`foot${s}`, Mf);
      // Toes: with the heel up and the ball of the foot on the floor, bend the toes back so they lie flat on the
      // floor instead of going through it (pushups, planks, lunges). Off the floor they stay in line with the foot.
      if (R[`toe${s}`]) {
        const ball = R[`toe${s}`].clone().applyMatrix4(Mf), pitch = Math.asin(Math.min(Math.max(-L.fDir.y, -1), 1));
        // On a raised block (calf raises) the toes follow its top both ways: bent back with the heel up and
        // curled down over it with the heel dropped below it.
        const fy = J.floorY || 0;
        const onFloor = Math.min(Math.max((fy + 0.06 - ball.y) / 0.03, 0), 1);
        let ang = Math.min(Math.max(pitch, fy > 0 ? -rad(35) : 0), rad(80)) * onFloor * TOE_SIGN;
        // `toeAim` (deg, the foot-angle convention: 0 forward, 90 up): the toes lie along this direction in the side plane (a
        // platform the ball of the foot presses on), bending back from the foot as the ankle points
        if (J.toeAim != null) ang = Math.min(Math.max(rad(J.toeAim) - Math.atan2(L.fDir.y, L.fDir.x), -rad(35)), rad(80)) * TOE_SIGN;
        const lat = L.fDir.clone().cross(L.fN).normalize();
        set(`toe${s}`, ang ? rotAbout(lat, ang, ball).multiply(Mf) : Mf);
      }
    }
    // Glute helpers and fill (see 'hipN' and the glute fill shape): hip flexion measured in the pelvis's own side plane
    { const W6 = typeof window !== 'undefined' ? window : {}, ss = (a, b, x) => { const t = Math.min(Math.max((x - a) / (b - a), 0), 1); return t * t * (3 - 2 * t); };
      const sk = (nm) => bones[idx[nm]].matrix.clone().multiply(new Matrix4().makeTranslation(-restOf(nm).x, -restOf(nm).y, -restOf(nm).z));
      const ML = sk('lumbar'), lin = new Matrix4().copy(ML).setPosition(0, 0, 0), linI = lin.clone().invert();
      for (let s = 0; s < 2; s++) {
        const L = J.legs[s], MT = sk(`uleg${s}`), t0 = R[`lleg${s}`].clone().sub(R[`uleg${s}`]).normalize();
        const t = L.knee.clone().sub(L.hip).applyMatrix4(linI).normalize();
        const flex = Math.atan2(t.x, -t.y) - Math.atan2(t0.x, -t0.y);
        hipFlex[s] = flex;
        const g = W6.__ghg != null ? W6.__ghg : ss(rad(W6.__gg0 ?? 80), rad(W6.__gg1 ?? 110), flex);
        const avg = new Matrix4(); for (let e = 0; e < 16; e++) avg.elements[e] = 0.5 * (ML.elements[e] + MT.elements[e]);
        let M = avg;
        if (g > 0) {
          const qh = W6.__gsag === false ? new Quaternion().slerp(new Quaternion().setFromUnitVectors(t0, t), 0.5) : new Quaternion().setFromAxisAngle(V(0, 0, 1), flex / 2), H0 = R[`uleg${s}`];   // half the flexion only (a sumo stance's spread and turn stay out of it)
          const half = ML.clone().multiply(rigid(new Matrix4().makeRotationFromQuaternion(qh), H0, H0)), hp = H0.clone().applyMatrix4(half);
          half.premultiply(new Matrix4().makeTranslation(L.hip.x - hp.x, L.hip.y - hp.y, L.hip.z - hp.z));
          M = new Matrix4(); for (let e = 0; e < 16; e++) M.elements[e] = (1 - g) * avg.elements[e] + g * half.elements[e];
        }
        set(`hip${s}`, M);
        const gk = (W6.__glk != null ? W6.__glk : (buildName === 'male' ? 0.010 : 0.011)) * ss(rad(60), rad(120), flex);
        for (const m_ of [mesh, line]) if (m_.morphTargetInfluences && m_.morphTargetInfluences.length > 8 + s) m_.morphTargetInfluences[8 + s] = gk;
      }
      }
    if (MUSH) {
      // plain linear-blend skinning of the region and its neighbours (with the morph shapes), from the bones just set
      const { reg, act, alpha, si0, sw0, rest, delta, n } = MUSH, P = new Float32Array(n * 3), v = V(), acc = V(), Mb = new Matrix4();
      const mats = bones.map((b, k) => Mb.clone().multiplyMatrices(b.matrix, inverses[k]));
      const infl = mesh.morphTargetInfluences, mA = geo.morphAttributes.position || [], morph0 = MUSH.morph0; let quats = null; const CK = (typeof window !== 'undefined' && window.__cork != null) ? window.__cork : 0.4; const W_dbg = (typeof window !== 'undefined' && window.__cordbg) ? (window.__cordbg = {}) : null;
      for (const i of act) {
        v.set(rest[i * 3], rest[i * 3 + 1], rest[i * 3 + 2]);
        for (let m = 0; m < morph0.length; m++) if (infl[m]) v.x += morph0[m][i * 3] * infl[m], v.y += morph0[m][i * 3 + 1] * infl[m], v.z += morph0[m][i * 3 + 2] * infl[m];
        acc.set(0, 0, 0);
        const C_ = MUSH.cor;
        if (C_ && C_[i * 3] === C_[i * 3]) {
          // centre-of-rotation skinning: the centre moves by the ordinary blend, the vertex turns about it by the blended rotation
          if (!quats) quats = mats.map((M) => { const q_ = new Quaternion(); M.decompose(V(), q_, V()); return q_; });
          const c0 = v.clone().set(C_[i * 3], C_[i * 3 + 1], C_[i * 3 + 2]); let qx = 0, qy = 0, qz = 0, qw = 0, ref = null, bw = 0;
          for (let k = 0; k < 4; k++) { const w = sw0[i * 4 + k]; if (w > bw) { bw = w; ref = quats[si0[i * 4 + k]]; } }
          for (let k = 0; k < 4; k++) { const w = sw0[i * 4 + k]; if (!w) continue; const j = si0[i * 4 + k], q_ = quats[j], sg = q_.dot(ref) < 0 ? -w : w;
            qx += q_.x * sg; qy += q_.y * sg; qz += q_.z * sg; qw += q_.w * sg; acc.addScaledVector(c0.clone().applyMatrix4(mats[j]), w); }
          const qb = new Quaternion(qx, qy, qz, qw).normalize(); acc.add(v.clone().sub(c0).applyQuaternion(qb));
          /* volume dial: plain blending collapses, turning about the centre keeps (and at this angle overfills) the volume; mix them */
          const CKs = CK * newS[rest[i * 3 + 2] > 0 ? 1 : 0];
          if (CKs < 1) { const l = V(); for (let k = 0; k < 4; k++) { const w = sw0[i * 4 + k]; if (w) l.addScaledVector(v.clone().applyMatrix4(mats[si0[i * 4 + k]]), w); } acc.lerpVectors(l, acc, CKs); }
          const eK = MUSH.extI.get(i); if (eK != null) MUSH.extQ.set([qb.x, qb.y, qb.z, qb.w], eK * 4);
          if (W_dbg && bw > 0.97) { const l = V(); for (let k = 0; k < 4; k++) { const w = sw0[i * 4 + k]; if (w) l.addScaledVector(v.clone().applyMatrix4(mats[si0[i * 4 + k]]), w); }
            const nm = NAMES[si0[i * 4 + [0, 1, 2, 3].reduce((p, k) => (sw0[i * 4 + k] > sw0[i * 4 + p] ? k : p), 0)]], d = l.distanceTo(acc); const o = (W_dbg[nm] = W_dbg[nm] || { n: 0, max: 0, cd: 0 }); o.n++; o.max = Math.max(o.max, +d.toFixed(4)); o.cd = Math.max(o.cd, +v.distanceTo(c0).toFixed(3)); }
        } else
        for (let k = 0; k < 4; k++) { const w = sw0[i * 4 + k]; if (!w) continue; acc.addScaledVector(v.clone().applyMatrix4(mats[si0[i * 4 + k]]), w); }
        P[i * 3] = acc.x; P[i * 3 + 1] = acc.y; P[i * 3 + 2] = acc.z;
      }
      const P0 = P.slice();   // plain skinning, before the trap lift: the cloth follows the skin's whole change from this
      // overhead, the upper trapezius rises with the shoulder blade and fills the space between the neck and the arm
      { const TL = (typeof window !== 'undefined' && window.__tl != null) ? window.__tl : 0.12, up = J.ax;
        for (const i of reg) { const tw = MUSH.trapW[i]; if (!tw) continue; const sd = rest[i * 3 + 2] > 0 ? 1 : 0;
          const e = Math.min(Math.max((elevS[sd] - rad(90)) / rad(70), 0), 1), k = TL * tw * alpha[i] * e * e * (3 - 2 * e);   // faded with the region's edge, or the lift stepped there
          P[i * 3] += up.x * k; P[i * 3 + 1] += up.y * k; P[i * 3 + 2] += up.z * k; } }
      const S = MUSH.smooth(P), N = MUSH.normalsOf(S), pa = geo.attributes.position.array;
      const out = P.slice();
      for (const i of reg) {
        const [t, b, nn] = MUSH.frameAt(S, N, i), a = alpha[i];
        const qx = S[i * 3] + t.x * delta[i * 3] + b.x * delta[i * 3 + 1] + nn.x * delta[i * 3 + 2];
        const qy = S[i * 3 + 1] + t.y * delta[i * 3] + b.y * delta[i * 3 + 1] + nn.y * delta[i * 3 + 2];
        const qz = S[i * 3 + 2] + t.z * delta[i * 3] + b.z * delta[i * 3 + 1] + nn.z * delta[i * 3 + 2];
        out[i * 3] = P[i * 3] + (qx - P[i * 3]) * a; out[i * 3 + 1] = P[i * 3 + 1] + (qy - P[i * 3 + 1]) * a; out[i * 3 + 2] = P[i * 3 + 2] + (qz - P[i * 3 + 2]) * a;
      }
      // upper trapezius with the arm raised: the trap skin is weighted to the collarbone and shoulder bones, which turn with
      // the arm, so on the raised side the slope from the neck to the shoulder collapsed into a flat line while the resting
      // side kept it. Pull the trap back toward its rest shape carried by the torso (plus a small rise), fading out toward
      // the deltoid. Starts from about 20 deg of elevation, so presses keep the trap through the whole rep.
      { const W2 = typeof window !== 'undefined' ? window : {}, TK = W2.__tk2 ?? 0.85, TP = W2.__tlp ?? 0.012, up = J.ax, Mt = mats[idx.torso];
        for (const i of reg) { const tw = MUSH.trapW[i]; if (!tw) continue; const sd = rest[i * 3 + 2] > 0 ? 1 : 0;
          const e = Math.min(Math.max((elevS[sd] - rad(20)) / rad(70), 0), 1), w = TK * tw * alpha[i] * e * e * (3 - 2 * e); if (w < 1e-3) continue;
          v.set(rest[i * 3], rest[i * 3 + 1], rest[i * 3 + 2]).applyMatrix4(Mt).addScaledVector(up, TP * e);
          out[i * 3] += (v.x - out[i * 3]) * w; out[i * 3 + 1] += (v.y - out[i * 3 + 1]) * w; out[i * 3 + 2] += (v.z - out[i * 3 + 2]) * w; } }
      // lat hold: with the arm raised the side of the torso below the armpit is dragged out after the arm (the girdle bones
      // carry it), which read as a big lat 'wing'. Pull that skin back toward where the torso alone would carry it, fully from
      // a hand's width below the armpit and fading out toward the armpit, so the skin there still meets the arm (no gape).
      { const W2 = typeof window !== 'undefined' ? window : {}, LH = W2.__lh ?? (buildName === 'male' ? 1 : 0.5), Y0 = W2.__lhy0 ?? 0.0, YR = W2.__lhyr ?? 0.12, Mt = mats[idx.torso];
        for (const i of reg) { const sd = rest[i * 3 + 2] > 0 ? 1 : 0, C = R[`uarm${sd}`];
          const r = Math.min(Math.max((C.y - Y0 - rest[i * 3 + 1]) / YR, 0), 1); if (!r) continue;
          const e = Math.min(Math.max((elevS[sd] - rad(40)) / rad(60), 0), 1), w = LH * r * r * (3 - 2 * r) * alpha[i] * e * e * (3 - 2 * e); if (w < 1e-3) continue;
          v.set(rest[i * 3], rest[i * 3 + 1], rest[i * 3 + 2]).applyMatrix4(Mt);
          out[i * 3] += (v.x - out[i * 3]) * w; out[i * 3 + 1] += (v.y - out[i * 3 + 1]) * w; out[i * 3 + 2] += (v.z - out[i * 3 + 2]) * w; } }
      // armpit fill: with the arm raised, linear skinning leaves a hollow under the shoulder joint between the chest and the
      // back (the 'gaping hole'). Push the skin there out along the smoothed surface's normal, most at the hollow's middle,
      // so the chest and back folds run into the arm with mass under the joint. Grows from 60 to 150 deg of elevation.
      { const W2 = typeof window !== 'undefined' ? window : {}, AK = (W2.__axk ?? 0) * (J.fill ?? 1), AS = W2.__axs ?? 0.1;
        for (const i of reg) { const sd = rest[i * 3 + 2] > 0 ? 1 : 0, sg = sd ? 1 : -1, C = R[`uarm${sd}`];
          const dx = rest[i * 3] - (C.x + (W2.__axx ?? 0.0)), dy = rest[i * 3 + 1] - (C.y - (W2.__axy ?? 0.1)), dz = rest[i * 3 + 2] - sg * Math.abs(C.z) * (W2.__axz ?? 0.85);
          const fx = Math.min(Math.max((C.x + (W2.__axf ?? 0.04) - rest[i * 3]) / 0.06, 0), 1);   // fade out over the chest: the fill is for the hollow, not the pec
          const g = Math.exp(-(dx * dx + dy * dy + dz * dz) / (AS * AS)) * fx * fx * (3 - 2 * fx); if (g < 0.02) continue;
          const e0 = Math.min(Math.max((elevS[sd] - rad(60)) / rad(50), 0), 1), e1 = Math.min(Math.max((elevS[sd] - rad(W2.__axe ?? 125)) / rad(45), 0), 1), k = AK * g * alpha[i] * e0 * e0 * (3 - 2 * e0) * (1 - (1 - (W2.__axo ?? 0.1)) * e1 * e1 * (3 - 2 * e1));   // peaks with the arm out at shoulder height and above; mostly off with the arm straight overhead, where the lats already fill the side and more mass read as wings if (k < 1e-4) continue;
          const l = Math.hypot(N[i * 3], N[i * 3 + 1], N[i * 3 + 2]) || 1;
          out[i * 3] += N[i * 3] / l * k; out[i * 3 + 1] += N[i * 3 + 1] / l * k; out[i * 3 + 2] += N[i * 3 + 2] / l * k; } }
      // the pass-through bone is the identity, so these posed positions are drawn as they are; normals from the posed surface
      const NN = MUSH.normalsOf(out), na = geo.attributes.normal.array;
      for (const i of reg) { pa[i * 3] = out[i * 3]; pa[i * 3 + 1] = out[i * 3 + 1]; pa[i * 3 + 2] = out[i * 3 + 2];
        const l = Math.hypot(NN[i * 3], NN[i * 3 + 1], NN[i * 3 + 2]) || 1; na[i * 3] = NN[i * 3] / l; na[i * 3 + 1] = NN[i * 3 + 1] / l; na[i * 3 + 2] = NN[i * 3 + 2] / l; }
      for (const [c, [ks, ws]] of MUSH.clothTo) { let dx = 0, dy = 0, dz = 0, nx = 0, ny = 0, nz = 0;
        for (let q = 0; q < ks.length; q++) { const k = ks[q], w = ws[q]; dx += (out[k * 3] - P0[k * 3]) * w; dy += (out[k * 3 + 1] - P0[k * 3 + 1]) * w; dz += (out[k * 3 + 2] - P0[k * 3 + 2]) * w;
          nx += na[k * 3] * w; ny += na[k * 3 + 1] * w; nz += na[k * 3 + 2] * w; }
        pa[c * 3] = P[c * 3] + dx; pa[c * 3 + 1] = P[c * 3 + 1] + dy; pa[c * 3 + 2] = P[c * 3 + 2] + dz;   // the skin's change already carries its own fade
        const l = Math.hypot(nx, ny, nz) || 1; na[c * 3] = nx / l; na[c * 3 + 1] = ny / l; na[c * 3 + 2] = nz / l; }
      /* arm-led skin beside the region: drawn where the centre-of-rotation pass put it, normal turned by its blended rotation */
      { const E = MUSH.ext, Q = MUSH.extQ, n0 = MUSH.nrm0, q_ = new Quaternion(), nv = V();
        for (let k = 0; k < E.length; k++) { const i = E[k]; pa[i * 3] = P[i * 3]; pa[i * 3 + 1] = P[i * 3 + 1]; pa[i * 3 + 2] = P[i * 3 + 2];
          q_.set(Q[k * 4], Q[k * 4 + 1], Q[k * 4 + 2], Q[k * 4 + 3]); if (q_.lengthSq() < 0.5) continue; nv.set(n0[i * 3], n0[i * 3 + 1], n0[i * 3 + 2]).applyQuaternion(q_); na[i * 3] = nv.x; na[i * 3 + 1] = nv.y; na[i * 3 + 2] = nv.z; } }
      geo.attributes.position.needsUpdate = true; geo.attributes.normal.needsUpdate = true;
      set('mush', new Matrix4());
    }
    return { headM: Mn, rest: R };
  }
  // lowest point of the feet (debug / QA): skin vertices whose main bone is a foot or toe
  function footMinY() {
    const v = V(), si = geo.attributes.skinIndex.array, fb = new Set(['foot0', 'foot1', 'toe0', 'toe1'].map((n) => idx[n]).filter((x) => x != null));
    let mn = 9; for (let i = 0; i < pos.length / 3; i++) if (fb.has(si[i * 4])) { mesh.applyBoneTransform(i, v.set(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2])); if (v.y < mn) mn = v.y; }
    return mn;
  }
  // Thigh thickness along the thigh (rest pose, 85th percentile of skin distance from the bone axis), in 6 steps
  // from hip to knee: the engine keeps hanging dumbbells this far off the thigh.
  const thighProf = (() => { const si = geo.attributes.skinIndex.array, A = R.uleg1, Bk = R.lleg1, ab = Bk.clone().sub(A), bins = [[], [], [], [], [], []];
    for (let i = 0; i < pos.length / 3; i++) { if (si[i * 4] !== idx.uleg1 || swf[i * 4] < 0.6) continue;
      const p = V(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]).sub(A), t = p.dot(ab) / ab.lengthSq(); if (t < 0 || t > 1) continue;
      bins[Math.min(5, Math.floor(t * 6))].push(p.sub(ab.clone().multiplyScalar(t)).length()); }
    return bins.map((b) => { b.sort((x, y) => x - y); return b.length ? b[Math.floor(b.length * 0.85)] : 0.06; }); })();
  return { group, pose, R, qa, footMinY, K, mesh, bones, names: NAMES, idx, geo, pos, tris, thighProf, hipFlex, dispose() { geo.dispose(); mat.dispose(); outline.dispose(); } };
}
