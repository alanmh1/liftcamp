// LiftCamp motion QA lab: loads one exercise on one body, steps it through a rep and measures the
// problems that kept coming back in review. Driven by qa2.py through window.__lab.run().
import { Vector3, Matrix4, Box3, Quaternion, Raycaster } from 'three';
import { createStage } from './engine.js';
import { EXERCISES } from './exercises.js';
import BODY from './body.json';

const stage = createStage(document.getElementById('stage'), { mesh: BODY });
const dbg = window.__dbg;
const V = () => new Vector3();
const UP = new Vector3(0, 1, 0);
const PADC = '2f3440';
const HANDS = /^(hand|f\d_)/;

const segOf = (n) => {
  const m = /^(uarm|farm[12]|uleg|lleg|foot|toe)(\d)$/.exec(n); if (!m) return null;
  const k = m[1].startsWith('farm') ? 'farm' : m[1] === 'toe' ? 'foot' : m[1];
  return k + m[2];
};
const SEG = (s) => ({ [`uarm${s}`]: [`uarm${s}`, `farm1${s}`], [`farm${s}`]: [`farm1${s}`, `hand${s}`], [`uleg${s}`]: [`uleg${s}`, `lleg${s}`], [`lleg${s}`]: [`lleg${s}`, `foot${s}`], [`foot${s}`]: [`foot${s}`, `toe${s}`] });
const SEGS = { ...SEG(0), ...SEG(1) };
const PAIRS = [];
for (const s of [0, 1]) for (const t of [0, 1]) {
  for (const a of ['uarm', 'farm']) for (const b of ['uleg', 'lleg']) PAIRS.push([a + s, b + t]);
  if (s < t) for (const a of ['uleg', 'lleg', 'foot']) for (const b of ['uleg', 'lleg', 'foot']) if (!(a === 'uleg' && b === 'uleg')) PAIRS.push([a + s, b + t]);  // thighs may touch
}

function distSeg(p, a, b) { // distance to segment ab and position along it (0..1)
  const ab = b.clone().sub(a), t = Math.min(Math.max(p.clone().sub(a).dot(ab) / ab.lengthSq(), 0), 1);
  return [p.distanceTo(a.clone().addScaledVector(ab, t)), t];
}

let cache = null;
function prep(mb) {
  if (cache && cache.mb === mb) return cache;
  const n = mb.pos.length / 3, si = mb.geo.attributes.skinIndex.array, names = mb.names;
  const bone = (i) => names[si[i * 4]];
  const rest = (i) => new Vector3(mb.pos[i * 3], mb.pos[i * 3 + 1], mb.pos[i * 3 + 2]);
  // segment membership and core radius (30th percentile of skin distance to the bone axis in the rest pose)
  const members = {}, radius = {};
  for (let i = 0; i < n; i++) { const s = segOf(bone(i)); if (s) (members[s] = members[s] || []).push(i); }
  for (const [s, [a, b]] of Object.entries(SEGS)) {
    const A = mb.R[a], B = mb.R[b]; if (!A || !B || !members[s]) continue;
    const d = members[s].map((i) => distSeg(rest(i), A, B)[0]).sort((x, y) => x - y);
    radius[s] = d[Math.floor(d.length * 0.3)];
  }
  const sample = [], handS = []; for (let i = 0; i < n; i += 3) (HANDS.test(bone(i)) ? handS : sample).push(i);
  // trunk core for the hand-in-torso check: the thin (front to back) half-depth of the torso between the hips and the chest
  let trunkR = 0;
  if (mb.R.torso && mb.R.neck) { const d = []; for (let i = 0; i < n; i += 2) if (bone(i) === 'torso') { const [dd, t] = distSeg(rest(i), mb.R.torso, mb.R.neck); if (t > 0.15 && t < 0.75) d.push(dd); }
    d.sort((x, y) => x - y); trunkR = d.length ? d[Math.floor(d.length * 0.1)] : 0; }
  // unique mesh edges with rest lengths
  const seen = new Set(), edges = [];
  const T = mb.tris; for (let f = 0; f < T.length; f += 3) for (let e = 0; e < 3; e++) {
    const a = T[f + e], b = T[f + (e + 1) % 3], key = a < b ? a * 65536 + b : b * 65536 + a;
    if (seen.has(key)) continue; seen.add(key);
    const L = rest(a).distanceTo(rest(b)); if (L > 0.003) edges.push([a, b, L]);
  }
  const base = []; for (let i = 0; i < n; i += 8) base.push(i);
  // trunk skin for the seat check: torso plus the upper half of each thigh (the part that sits on a seat)
  const trunk = [];
  for (let i = 0; i < n; i += 2) {
    const b = bone(i);
    if (b === 'torso') { trunk.push(i); continue; }
    const m = /^uleg(\d)$/.exec(b); if (!m) continue;
    const A = mb.R[`uleg${m[1]}`], B = mb.R[`lleg${m[1]}`]; if (distSeg(rest(i), A, B)[1] < 0.5) trunk.push(i);
  }
  cache = { mb, n, bone, members, radius, sample, handS, edges, base, trunk, trunkR };
  return cache;
}

function worldVerts(mb, n) {
  const out = new Float32Array(n * 3), v = V(), M = mb.mesh.matrixWorld;
  for (let i = 0; i < n; i++) { mb.mesh.getVertexPosition(i, v); v.applyMatrix4(M); out[i * 3] = v.x; out[i * 3 + 1] = v.y; out[i * 3 + 2] = v.z; }
  return out;
}
const boneW = (mb, name) => V().setFromMatrixPosition(mb.bones[mb.idx[name]].matrixWorld);
const visible = (o) => { for (let x = o; x; x = x.parent) if (!x.visible) return false; return true; };

function equipMeshes() {
  const out = [];
  dbg.equip.traverse((o) => {
    if (!o.isMesh || !o.material.uniforms || !o.material.uniforms.uColor || !visible(o)) return;
    const t = o.geometry.type; if (t !== 'BoxGeometry' && t !== 'CylinderGeometry' && !(t === 'SphereGeometry' && o.userData.qaSphere)) return;   // spheres only when tagged (kettlebell bells)
    const dyn = o.parent && o.parent.userData.dyn;
    const col = o.material.uniforms.uColor.value.getHexString();
    const kind = dyn != null && dyn < 0.0095 ? 'cable' : t === 'SphereGeometry' ? 'hard' : col === PADC ? 'pad' : 'hard';
    out.push({ o, kind, col, id: out.length });
  });
  return out;
}
function dynGroups() { const out = []; dbg.equip.traverse((o) => { if (o.userData.dyn != null && visible(o)) out.push(o); }); return out; }

function run(slug, build, opts = {}) {
  const ex = EXERCISES.find((e) => e.slug === slug); if (!ex) return { error: 'no exercise ' + slug };
  stage.setBuild(build, ex.muscles); stage.show(ex.motion, ex.muscles); dbg.controls.autoRotate = false; loaded = '';
  dbg.forceU = 0;
  const step = (u) => dbg.step(u);
  // warm up a full rep (grip caches and smoothing settle), as the viewer sees it after the first rep
  for (let k = 0; k <= 100; k++) step(k / 100); for (let k = 100; k >= 0; k--) step(k / 100);
  const mb = dbg.mb(); if (!mb) return { error: 'no body' };
  const C = prep(mb);
  const res = { slug, build, k: {}, rigid: [], equip: {}, self: {}, floorMin: 9, slide: [0, 0], jerk: { v: 0 }, wrist: [0, 0], strain: { hi: 1, lo: 1 }, base: {}, seat: null, handle: [], pts: {} };
  const M_ = ex.motion, K0 = M_.keys[0];
  // seated or lying on equipment (same rule as the engine), unless the spec turns the seat check off or on
  const seatedEq = (M_.equipment || []).some((e) => (e.type === 'bench' && !e.stand) || e.type === 'legPress45' || e.seat);
  const doSeat = opts.support === 'none' ? false : opts.support ? true : seatedEq && !K0.anchor;
  res.wb = K0.anchor === 'hands';   // body weight hangs on or presses through the hands (dips, pull-ups)

  // ---- fine pass: jerk on every joint and every moving equipment rod end, limb stretch ----
  const dyn = dynGroups();
  const track = [];
  // looping motions pack several movements into one cycle (an alternating press is two presses), so a 1% step covers more
  // time the longer the loop is: for loops the step is 20 ms of the cycle, never coarser than 1%. (20 ms is about what 1% is
  // on a one-movement demo, 13 to 18 ms per stroke, so a squat inside a loop is held to the same limit as a squat on its own.)
  const NS = M_.loop ? Math.max(100, Math.round((M_.tempo || [3.7]).reduce((a, b) => a + b, 0) / 0.02)) : 100;
  for (let k = 0; k <= NS; k++) {
    step(k / NS);
    const pts = mb.names.filter((nm) => !HANDS.test(nm)).map((nm) => [nm, boneW(mb, nm)]);
    dyn.forEach((g, j) => {
      const d = UP.clone().applyQuaternion(g.getWorldQuaternion(new Quaternion())).multiplyScalar(g.scale.y * 0.5);
      const c = g.getWorldPosition(V());
      pts.push([`rod${j}a(r${g.userData.dyn})`, c.clone().add(d)], [`rod${j}b(r${g.userData.dyn})`, c.clone().sub(d)]);
    });
    track.push(pts);
    // free weights against each other (two kettlebells hanging between the legs): tagged spheres, pairwise overlap
    { const sp = []; dbg.equip.traverse((o) => { if (o.isMesh && o.geometry.type === 'SphereGeometry' && o.userData.qaSphere && visible(o)) sp.push([o.getWorldPosition(V()), o.geometry.parameters.radius * o.getWorldScale(V()).x]); });
      for (let a = 0; a < sp.length; a++) for (let b = a + 1; b < sp.length; b++) { const ov = (sp[a][1] + sp[b][1] - sp[a][0].distanceTo(sp[b][0])) * 1000;
        if (!res.bells || ov > res.bells.v) res.bells = { v: +ov.toFixed(1), at: +(k / NS).toFixed(2) }; } }
    for (const [s, v] of Object.entries(mb.K)) { const r = res.k[s] || (res.k[s] = [9, 0]); r[0] = Math.min(r[0], v); r[1] = Math.max(r[1], v); }
  }
  for (let t = 1; t < track.length - 1; t++) for (let q = 0; q < track[t].length; q++) {
    const a = track[t - 1][q], b = track[t][q], c = track[t + 1][q]; if (!a || !c || a[0] !== c[0]) continue;
    const j = c[1].clone().addScaledVector(b[1], -2).add(a[1]).length() * 1000;
    if (j > res.jerk.v) res.jerk = { v: +j.toFixed(1), at: +(t / NS).toFixed(2), what: b[0] };
  }
  // lengths of rigid moving parts (radius >= 12 mm) must not change
  dyn.forEach((g, j) => {
    if (g.userData.dyn < 0.012 || g.userData.soft) return;   // bands are meant to stretch
    let mn = 9, mx = 0; for (let k = 0; k <= 100; k += 5) { step(k / 100); mn = Math.min(mn, g.scale.y); mx = Math.max(mx, g.scale.y); }
    if (mx - mn > 0.002) res.rigid.push({ rod: j, r: g.userData.dyn, minL: +mn.toFixed(3), maxL: +mx.toFixed(3), mm: +((mx - mn) * 1000).toFixed(1) });
  });

  // ---- coarse pass: skin vs equipment, skin vs skin, floor, feet, wrists, skin strain ----
  const EQ = equipMeshes(), inv = new Matrix4(), p = V(), box = new Box3(), sc = V();
  const ray = new Raycaster(), DOWN = new Vector3(0, -1, 0), eqObjs = EQ.map((e) => e.o);
  if (doSeat) res.seat = { gap: -9, u: 0, over: true };
  const footPrev = [null, null], footRun = [0, 0], heelRun = [0, 0];
  const restAng = [0, 1].map((s) => {
    const fa = mb.R[`hand${s}`].clone().sub(mb.R[`farm1${s}`]).normalize(), h = mb.R[`f3_1${s}`].clone().sub(mb.R[`hand${s}`]).normalize();
    return Math.acos(Math.min(Math.max(fa.dot(h), -1), 1));
  });
  for (let k = 0; k <= 20; k++) {
    const u = k / 20; const qa = step(u) || [];
    const W = worldVerts(mb, C.n);
    const at = (i) => p.set(W[i * 3], W[i * 3 + 1], W[i * 3 + 2]);
    // equipment
    for (const e of EQ) {
      box.setFromObject(e.o); if (box.isEmpty()) continue;
      inv.copy(e.o.matrixWorld).invert();
      const m = e.o.matrixWorld.elements; sc.set(Math.hypot(m[0], m[1], m[2]), Math.hypot(m[4], m[5], m[6]), Math.hypot(m[8], m[9], m[10]));
      const P = e.o.geometry.parameters;
      const verts = e.kind === 'hard' ? C.sample.concat(C.handS) : C.sample;
      for (const i of verts) {
        at(i); if (!box.containsPoint(p)) continue;
        const l = p.clone().applyMatrix4(inv); let d, nl;
        if (P.width != null) {
          const f = [(P.width / 2 - Math.abs(l.x)) * sc.x, (P.height / 2 - Math.abs(l.y)) * sc.y, (P.depth / 2 - Math.abs(l.z)) * sc.z];
          d = Math.min(...f); const a = f.indexOf(d); nl = V().setComponent(a, Math.sign(l.getComponent(a)) || 1);
        } else if (e.o.geometry.type === 'SphereGeometry') {
          d = (P.radius - l.length()) * sc.x; nl = l.clone().normalize();
        } else {
          const r = Math.max(P.radiusTop, P.radiusBottom), fr = (r - Math.hypot(l.x, l.z)) * sc.x, fy = (P.height / 2 - Math.abs(l.y)) * sc.y;
          d = Math.min(fr, fy); nl = fr < fy ? V().set(l.x, 0, l.z).normalize() : V().set(0, Math.sign(l.y) || 1, 0);
        }
        if (d <= 0) continue;
        // pads: the body may sink into a pad it rests on (top face pointing up: seats, benches); a pad pressing on it
        // from the side or above (thigh hold-down, hip machine pads, chest pad) must only touch
        let kind = HANDS.test(C.bone(i)) ? 'hand' : e.kind;   // fingers and palms inside a bar or handle
        if (kind === 'pad') {
          const nw = nl.transformDirection(e.o.matrixWorld);
          // resting on it: nearest face points up, or (a level pad) the skin is within 4 cm of its top surface
          const up = V().setFromMatrixColumn(e.o.matrixWorld, 1).normalize();
          const topH = P.width != null ? P.height / 2 : null;
          const onTop = topH != null && up.y > 0.7 && (topH - l.y) * sc.y < 0.04;
          if (nw.y < 0.5 && !onTop) kind = 'padside';
        }
        const key = `${kind}#${e.id}:${C.bone(i)}`;
        const cur = res.equip[key]; if (!cur || d > cur.mm / 1000) res.equip[key] = { kind, part: e.id, col: e.col, bone: C.bone(i), mm: +(d * 1000).toFixed(1), u };
      }
    }
    // skin vs skin (core capsules of non-adjacent limb segments)
    const axis = {}; for (const [s, [a, b]] of Object.entries(SEGS)) if (mb.idx[a] != null && mb.idx[b] != null) axis[s] = [boneW(mb, a), boneW(mb, b)];
    for (const [A, Bs] of PAIRS) {
      const ax = axis[Bs], rB = C.radius[Bs]; if (!ax || !rB || !C.members[A]) continue;
      for (const i of C.members[A]) {
        if (i % 2) continue;
        const [d, t] = distSeg(at(i).clone(), ax[0], ax[1]); if (t < 0.05 || t > 0.95) continue;
        const pen = rB - d; if (pen <= 0) continue;
        const key = `${A}~${Bs}`; const cur = res.self[key]; if (!cur || pen * 1000 > cur.mm) res.self[key] = { mm: +(pen * 1000).toFixed(1), u };
      }
    }
    // floor
    for (let i = 0; i < C.n; i++) if (W[i * 3 + 1] < res.floorMin) { res.floorMin = W[i * 3 + 1]; res.floorAt = C.bone(i) + '@u' + u; }
    // planted feet must not slide: ball of the foot on the floor between consecutive frames
    for (const s of [0, 1]) {
      if (mb.idx[`toe${s}`] == null) continue;
      const b = boneW(mb, `toe${s}`); let low = 9;
      for (const i of C.members[`foot${s}`] || []) low = Math.min(low, W[i * 3 + 1]);
      const planted = low < 0.004 || (opts.blockY != null && Math.abs(low - opts.blockY) < 0.012);
      // a planted foot pivots about its ball (heel rising) or its heel (toes rising, inverted rows): track both and
      // count the one that stays put
      const hb = boneW(mb, `foot${s}`), prev = footPrev[s];
      if (planted && prev) { footRun[s] += Math.hypot(b.x - prev.b.x, b.z - prev.b.z); heelRun[s] += Math.hypot(hb.x - prev.h.x, hb.z - prev.h.z);
        res.slide[s] = Math.max(res.slide[s], +(Math.min(footRun[s], heelRun[s]) * 1000).toFixed(1)); }
      else { footRun[s] = 0; heelRun[s] = 0; }
      footPrev[s] = planted ? { b, h: hb } : null;
    }
    // wrist bend away from the rest (neutral) angle
    for (const s of [0, 1]) {
      if (!qa[s]) continue;   // only while gripping a handle or bar
      const fa = boneW(mb, `hand${s}`).sub(boneW(mb, `farm1${s}`)).normalize(), h = boneW(mb, `f3_1${s}`).sub(boneW(mb, `hand${s}`)).normalize();
      const dev = Math.abs(Math.acos(Math.min(Math.max(fa.dot(h), -1), 1)) - restAng[s]) * 180 / Math.PI;
      // a front rack holds the bar on the fingers with the wrists bent well back: checked against its own limit
      if (dbg.rack && dbg.rack()) { res.wristRack = res.wristRack || [0, 0]; res.wristRack[s] = Math.max(res.wristRack[s], +dev.toFixed(1)); }
      else res.wrist[s] = Math.max(res.wrist[s], +dev.toFixed(1));
      // palm turned outward (10 Dec, Alan: wrists twisted so the palms faced out on a neutral-grip handle, and nothing caught it).
      // The palm side of a gripping hand is where the fingers curl to: the fingertip's offset from the knuckle, less its part along
      // the hand. Its component along the outward side axis (+z right hand, -z left) is recorded: near 1 = the palm faces straight
      // out away from the body, which no shoulder and forearm can do under load.
      { const kn = boneW(mb, `f3_1${s}`), tip = boneW(mb, `f3_3${s}`), wr = boneW(mb, `hand${s}`), hd = kn.clone().sub(wr).normalize(), c = tip.clone().sub(kn);
        c.addScaledVector(hd, -c.dot(hd)); if (c.length() > 0.012) { const po = c.normalize().z * (s ? 1 : -1); res.palmOut = res.palmOut || [-1, -1]; if (po > res.palmOut[s]) { res.palmOut[s] = +po.toFixed(2); res.palmOutAt = u; } } }
      // empty fist (10 Dec, Alan: the female's hand closed beside a kettlebell handle instead of round it, and nothing caught it).
      // While a hand is gripping, the space inside its curled fingers must hold some part of the equipment: the gap from there to
      // the nearest part's surface is recorded (0 when the point is inside a part).
      { const pc = boneW(mb, `f3_1${s}`).add(boneW(mb, `f3_2${s}`)).add(boneW(mb, `f3_3${s}`)).multiplyScalar(1 / 3).lerp(boneW(mb, `hand${s}`), 0.25); let g = 9;   /* inside the curl of the fingers */
        for (const e of EQ) { const P = e.o.geometry.parameters, m = e.o.matrixWorld.elements, k1 = Math.hypot(m[0], m[1], m[2]), k2 = Math.hypot(m[4], m[5], m[6]), k3 = Math.hypot(m[8], m[9], m[10]);
          const l = pc.clone().applyMatrix4(inv.copy(e.o.matrixWorld).invert()); let d;
          if (P.width != null) d = Math.hypot(Math.max(Math.abs(l.x) - P.width / 2, 0) * k1, Math.max(Math.abs(l.y) - P.height / 2, 0) * k2, Math.max(Math.abs(l.z) - P.depth / 2, 0) * k3);
          else if (e.o.geometry.type === 'SphereGeometry') d = Math.max(l.length() - P.radius, 0) * k1;
          else d = Math.hypot(Math.max(Math.hypot(l.x, l.z) - Math.max(P.radiusTop, P.radiusBottom), 0) * k1, Math.max(Math.abs(l.y) - P.height / 2, 0) * k2);
          if (d < g) g = d; }
        if (g < 9) { res.gripGap = res.gripGap || [0, 0]; const mm = +(g * 1000).toFixed(1); if (mm > res.gripGap[s]) { res.gripGap[s] = mm; res.gripGapAt = u; } } }
    }
    // hand sunk into the torso (10 Dec, Alan: a hand resting on the stomach was half inside it and nothing caught it): hand and
    // finger skin closer to the spine line than the torso's own thin half-depth
    if (C.trunkR && mb.idx.torso != null && mb.idx.neck != null) { const a0 = boneW(mb, 'torso'), a1 = boneW(mb, 'neck');
      for (const i of C.handS) { const [d, t] = distSeg(at(i).clone(), a0, a1); if (t < 0.12 || t > 0.8) continue; const pen = (C.trunkR - d) * 1000;
        if (pen > 0 && (!res.handIn || pen > res.handIn.mm)) res.handIn = { mm: +pen.toFixed(1), u, bone: C.bone(i) }; } }
    // seat: the lowest trunk skin must rest on the equipment under it (no floating, not off the edge)
    if (doSeat) {
      const low = C.trunk.map((i) => [W[i * 3 + 1], i]).sort((a, b) => a[0] - b[0]).slice(0, 40);
      let gap = 9;
      for (const [y, i] of low) {
        ray.set(new Vector3(W[i * 3], y + 0.04, W[i * 3 + 2]), DOWN); ray.far = 0.3;
        const h = ray.intersectObjects(eqObjs, false)[0]; if (h) gap = Math.min(gap, y - h.point.y);
      }
      const g = gap > 8 ? 999 : +(gap * 1000).toFixed(1);
      if (g > res.seat.gap) res.seat = { gap: g, u, over: gap <= 8 };
    }
    // handle direction in each gripping hand, and joint positions for the per-exercise spec checks
    const J = dbg.joints, L = dbg.legs;
    res.handle.push([u, [0, 1].map((s) => (qa[s] && J[s] && J[s].axis ? J[s].axis.map((x) => +x.toFixed(3)) : null))]);
    // sideways wrist bend (10 Dec, Alan: wrists should stay neutral, not tip toward the thumb or the little finger): how far the
    // handle is from square to the forearm, in degrees, for each hand gripping a free weight
    for (const s of [0, 1]) { if (!(qa[s] && J[s] && J[s].axis)) continue; const f = boneW(mb, `hand${s}`).sub(boneW(mb, `farm1${s}`)).normalize(), ax = new Vector3(...J[s].axis).normalize();
      const dv = Math.abs(Math.asin(Math.min(1, Math.abs(f.dot(ax))))) * 180 / Math.PI; res.wristDev = res.wristDev || [0, 0]; if (dv > res.wristDev[s]) { res.wristDev[s] = +dv.toFixed(1); res.wristDevAt = u; } }
    if (J[0] && J[1] && L[0] && L[1]) {
      const r3 = (a) => a.map((x) => +x.toFixed(3));
      res.pts[u] = { hand_l: r3(J[0].grip), hand_r: r3(J[1].grip), wrist_l: r3(J[0].wrist), wrist_r: r3(J[1].wrist), elbow_l: r3(J[0].elbow), elbow_r: r3(J[1].elbow),
        shoulder_l: r3(J[0].shoulder), shoulder_r: r3(J[1].shoulder), hip_l: r3(L[0].hip), hip_r: r3(L[1].hip), knee_l: r3(L[0].knee), knee_r: r3(L[1].knee), ankle_l: r3(L[0].ankle), ankle_r: r3(L[1].ankle) };
    }
    // skin strain: edge length vs rest
    const ws = Math.hypot(...mb.mesh.matrixWorld.elements.slice(0, 3));
    const rs = [];
    for (const [a, b, L] of C.edges) {
      if (HANDS.test(C.bone(a)) || HANDS.test(C.bone(b))) continue;
      const r = Math.hypot(W[a * 3] - W[b * 3], W[a * 3 + 1] - W[b * 3 + 1], W[a * 3 + 2] - W[b * 3 + 2]) / L / ws;
      rs.push([r, a]);
    }
    rs.sort((x, y) => x[0] - y[0]);
    const q = Math.floor(rs.length * 0.0015), hi = rs[rs.length - 1 - q], lo = rs[q];
    if (hi[0] > res.strain.hi) res.strain = { ...res.strain, hi: +hi[0].toFixed(2), hiAt: C.bone(hi[1]), hiU: u, hiMax: +rs[rs.length - 1][0].toFixed(2) };
    if (lo[0] < res.strain.lo) res.strain = { ...res.strain, lo: +lo[0].toFixed(2), loAt: C.bone(lo[1]), loU: u };
    if (k % 10 === 0) res.base[u] = C.base.map((i) => [Math.round(W[i * 3] * 1e4), Math.round(W[i * 3 + 1] * 1e4), Math.round(W[i * 3 + 2] * 1e4)]);
  }
  res.floorMin = +(res.floorMin * 1000).toFixed(1);
  res.equip = Object.values(res.equip).sort((a, b) => b.mm - a.mm);
  for (const s in res.k) res.k[s] = res.k[s].map((x) => +x.toFixed(3));
  res.baseBones = C.base.map((i) => C.bone(i));
  return res;
}
let loaded = '';
function pose(slug, build, u, dir) {
  const ex = EXERCISES.find((e) => e.slug === slug);
  if (loaded !== slug + build) { stage.setBuild(build, ex.muscles); stage.show(ex.motion, ex.muscles); loaded = slug + build; }
  dbg.controls.autoRotate = false; dbg.forceU = u; stage.setView('threeq');
  const t = dbg.controls.target, d = dbg.camera.position.distanceTo(t) * 0.9;
  dbg.camera.position.copy(t).add(new Vector3(...dir).normalize().multiplyScalar(d)); dbg.controls.update();
}
// diagnostic: the most-stretched skin edges at the current pose (rest positions, bones and skin weights of both ends)
function strainTop(n = 20) {
  const mb = dbg.mb(), C = prep(mb), W = worldVerts(mb, C.n || mb.pos.length / 3), ws = Math.hypot(...mb.mesh.matrixWorld.elements.slice(0, 3));
  const si = mb.geo.attributes.skinIndex.array, sw = mb.geo.attributes.skinWeight.array, nm = mb.names;
  const wts = (i) => [0, 1, 2, 3].filter((k) => sw[i * 4 + k] > 0.02).map((k) => nm[si[i * 4 + k]] + ':' + sw[i * 4 + k].toFixed(2)).join(' ');
  const out = [];
  for (const [a, b, L] of C.edges) {
    if (HANDS.test(C.bone(a)) || HANDS.test(C.bone(b))) continue;
    const r = Math.hypot(W[a * 3] - W[b * 3], W[a * 3 + 1] - W[b * 3 + 1], W[a * 3 + 2] - W[b * 3 + 2]) / L / ws;
    out.push([r, a, b, L]);
  }
  out.sort((x, y) => y[0] - x[0]);
  const q = Math.floor(out.length * 0.0015);
  const lowS = out.slice().sort((x, y) => x[0] - y[0]);
  const fmt = ([r, a, b, L]) => ({ r: +r.toFixed(2), L: +(L * 1000).toFixed(1), a: [mb.pos[a * 3], mb.pos[a * 3 + 1], mb.pos[a * 3 + 2]].map((v) => +v.toFixed(3)), wa: wts(a), wb: wts(b) });
  return { count: out.length, p0015: +lowS[q][0].toFixed(2), low: lowS.slice(0, n).map(fmt), p9985: +out[q][0].toFixed(2), top: out.slice(0, n).map(([r, a, b, L]) => ({ r: +r.toFixed(2), L: +(L * 1000).toFixed(1),
    a: [mb.pos[a * 3], mb.pos[a * 3 + 1], mb.pos[a * 3 + 2]].map((v) => +v.toFixed(3)), wa: wts(a), wb: wts(b) })) };
}

// For pulls: at each frame, how far forward (x) the weight's grip must move so the legs stay clear of the bar or dumbbells.
// Returns rows {u, gy (grip height), gx, need (min grip x), dx = need - gx}. r: weight radius + margin.
function clearance(slug, build, r = 0.016 + 0.006, N = 40, zHalf = 9) {
  const ex = EXERCISES.find((e) => e.slug === slug);
  stage.setBuild(build, ex.muscles); stage.show(ex.motion, ex.muscles); dbg.controls.autoRotate = false; loaded = ''; dbg.forceU = 0;
  const step = (u) => dbg.step(u);
  for (let k = 0; k <= 100; k++) step(k / 100); for (let k = 100; k >= 0; k--) step(k / 100);
  const mb = dbg.mb(), C = prep(mb), out = [];
  for (let k = 0; k <= N; k++) {
    const u = k / N; step(u); const W = worldVerts(mb, C.n); const g = dbg.joints[1].grip, gx = g[0], gy = g[1];
    let need = -9, wv = null;
    for (let i = 0; i < C.n; i++) { if (!/^(u|l)leg\d$/.test(C.bone(i))) continue; const vx = W[i * 3], vy = W[i * 3 + 1], dy = vy - gy;
      if (Math.abs(dy) >= r || vx > gx + 0.06 || Math.abs(Math.abs(W[i * 3 + 2]) - Math.abs(g[2])) > zHalf) continue; const nd = vx + Math.sqrt(r * r - dy * dy); if (nd > need) { need = nd; wv = [vx, vy, W[i * 3 + 2]].map((v) => +v.toFixed(3)); } }
    out.push({ u, gy: +gy.toFixed(3), gx: +gx.toFixed(3), need: +need.toFixed(3), dx: +(need - gx).toFixed(3), wv, hip: dbg.legs[1].hip.map((v) => +v.toFixed(3)) });
  }
  return out;
}
// diagnostic: height of the back above the floor, per 4 cm band of rest height (hips to head), lowest posed vertex on
// the back half of the body (rest x behind the hip line). Rows [restHeightAboveHip_cm, minY_mm].
function backProfile(slug, build, u) {
  pose(slug, build, u, [0, 0, 1]); dbg.stage && dbg.stage.render && dbg.stage.render();
  const mb = dbg.mb(), n = mb.pos.length / 3, W = worldVerts(mb, n), H = mb.R.torso, bins = {};
  for (let i = 0; i < n; i++) { const x = mb.pos[i * 3], y = mb.pos[i * 3 + 1]; if (x > H.x - 0.02) continue; const nm = mb.names[mb.geo.attributes.skinIndex.array[i * 4]]; if (/^(uarm|farm|hand|f\d)/.test(nm)) continue;
    const b = Math.floor((y - H.y) / 0.04); if (b < -4 || b > 18) continue; bins[b] = Math.min(bins[b] ?? 9, W[i * 3 + 1]); }
  return Object.keys(bins).map(Number).sort((a, b) => a - b).map((b) => [b * 4, +(bins[b] * 1000).toFixed(0)]);
}
// diagnostic: how far hand skin sinks into the head (mm, per side): nearest head vertex q to each hand vertex p, outward
// direction q - head centre; depth = -(p - q).n. Also the gap (closest hand skin to head skin) per side.
function handHead(slug, build, u) {
  pose(slug, build, u, [0, 0, 1]);
  const mb = dbg.mb(), n = mb.pos.length / 3, W = worldVerts(mb, n), si = mb.geo.attributes.skinIndex.array, nm = mb.names, sw = mb.geo.attributes.skinWeight.array;
  const head = [], hands = [[], []], c = V();
  for (let i = 0; i < n; i++) { const b = nm[si[i * 4]]; if ((b === 'head') && sw[i * 4] > 0.9) head.push(i); const m = /^(hand|f\d_\d)(\d)$/.exec(b); if (m) hands[+m[2]].push(i); }
  for (const i of head) c.add(V().set(W[i * 3], W[i * 3 + 1], W[i * 3 + 2])); c.multiplyScalar(1 / head.length);
  return hands.map((H) => { let dep = -9, gap = 9, who = '';
    for (const i of H) { const p = V().set(W[i * 3], W[i * 3 + 1], W[i * 3 + 2]); let best = 9, q = null;
      for (const j of head) { const d = (W[j * 3] - p.x) ** 2 + (W[j * 3 + 1] - p.y) ** 2 + (W[j * 3 + 2] - p.z) ** 2; if (d < best) { best = d; q = j; } }
      const Q = V().set(W[q * 3], W[q * 3 + 1], W[q * 3 + 2]), nn = Q.clone().sub(c).normalize(), d = -p.clone().sub(Q).dot(nn);
      if (d > dep) { dep = d; who = nm[si[i * 4]]; } gap = Math.min(gap, Math.sqrt(best)); }
    return [+(dep * 1000).toFixed(1), +(gap * 1000).toFixed(1), who]; });
}
window.__lab = { handHead, run, pose, strainTop, clearance, backProfile, exercises: EXERCISES, slugs: EXERCISES.map((e) => e.slug), ready: true };
