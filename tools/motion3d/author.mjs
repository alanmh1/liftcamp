// Authoring script: turns movement descriptions into motion files (exercises.json).
// Helpers solve constraints offline (bar over midfoot, arms hanging straight, elbows pinned)
// and only the resulting key poses ship. Coordinates: meters, male build, facing +x, z = right side.
import { writeFileSync } from 'node:fs';

const rad = (d) => (d * Math.PI) / 180, deg = (r) => (r * 180) / Math.PI;
const lerp = (a, b, t) => a + (b - a) * t;
const r3 = (x) => Math.round(x * 1000) / 1000;
const R = (arr) => arr.map(r3);
const M = { torso: 0.48, upperArm: 0.29, forearm: 0.26, shoulderZ: 0.19, hipZ: 0.1, thigh: 0.45, shin: 0.43 };
const HANG = (M.upperArm + M.forearm) * 0.985 + 0.072; // shoulder to grip point with a straight arm
const ANKLE = [0, 0.085, 0.15];
const STANCE = [0, 0.085, 0.17], STANCE_TOE = 12;   // shoulder-width stance, toes turned out a little
const SEAT_TOE = 20;   // seated and lying: feet wide, toes follow the thighs outward
const ax = (phi) => [Math.sin(rad(phi)), Math.cos(rad(phi))];
const frontV = (phi) => [Math.cos(rad(phi)), -Math.sin(rad(phi))];
// Shoulder joint (right side) for a hip position and torso angle, matching the engine.
function shoulder(hip, phi) {
  const a = ax(phi), f = frontV(phi);
  return [hip[0] + a[0] * (M.torso - 0.05) + f[0] * 0.035, hip[1] + a[1] * (M.torso - 0.05) + f[1] * 0.035, M.shoulderZ];
}
// Standing hip height for a given hip x with soft knees (hip-to-ankle distance d).
const standHip = (x = 0.01, d = 0.87) => R([x, ANKLE[1] + Math.sqrt(d * d - x * x - (M.hipZ - ANKLE[2]) ** 2)]);
// Hinge pose: torso angle phi with the bar hanging under the shoulders at height barY (bar over midfoot).
function hinge(phi, barY, barX = 0.03) {
  const p = rad(phi);
  const hx = barX + 0.03 - ((M.torso - 0.05) * Math.sin(p) + 0.035 * Math.cos(p));
  const hy = barY + HANG - ((M.torso - 0.05) * Math.cos(p) - 0.035 * Math.sin(p));
  return { hip: R([hx, hy]), torso: r3(phi), bar: R([barX, barY]) };
}
// Hinge with the knees held soft: pick the torso angle and the hip-to-ankle distance d (0.88 = locked),
// then solve where the hips sit (shoulders over the bar) and how high the bar hangs.
function hingeSoft(phi, d, barX) {
  const p = rad(phi);
  const hx = barX + 0.03 - ((M.torso - 0.05) * Math.sin(p) + 0.035 * Math.cos(p));
  const hy = ANKLE[1] + Math.sqrt(d * d - hx * hx - (M.hipZ - ANKLE[2]) ** 2);
  const barY = hy - HANG + ((M.torso - 0.05) * Math.cos(p) - 0.035 * Math.sin(p));
  return { hip: R([hx, hy]), torso: r3(phi), bar: R([barX, barY]) };
}
// Curl arc: elbow pinned under the shoulder, forearm swinging up by theta (0 = hanging).
// The handle sits 7.2 cm past the wrist, angled ~20 degrees off the forearm line (palm side), so offset it
// the same way or the elbow drifts. `side` picks which way that offset points for the grip in use.
let CURL_SIDE = 1, HAMMER_SIDE = 1;
function curlGrip(sh, theta, z, elbowFwd = 0.03, hammer = false) {
  const E = [sh[0] + elbowFwd, sh[1] - M.upperArm * 0.98];
  const t = rad(theta), dir = [Math.sin(t), -Math.cos(t)], perp = [Math.cos(t), Math.sin(t)];
  const a = 0.072 * Math.cos(rad(19.8)), b = 0.072 * Math.sin(rad(19.8));
  const L = M.forearm;
  if (hammer) return R([E[0] + (L + a) * dir[0], E[1] + (L + a) * dir[1], z + HAMMER_SIDE * b]);
  return R([E[0] + (L + a) * dir[0] + CURL_SIDE * b * perp[0], E[1] + (L + a) * dir[1] + CURL_SIDE * b * perp[1], z]);
}

// Stacked press bottom: put the elbow where we want it (tucked `tuck` degrees out from the torso,
// `dip` degrees below the torso plane) and the dumbbell straight above it, so the forearm is vertical.
let SHIFT = -1;
const handAxisFor = (plane) => { const a = plane === 'bench' ? [0.45, 0, 1] : [-0.6, 0, 1]; const n = Math.hypot(...a); return a.map((x) => x / n); };
// Dumbbell presses keep the elbows tucked 30 to 45 degrees forward of the shoulder line, which is easier on the shoulder joint than
// pressing with them flared straight out to the sides (Alan 10 Dec). `tuck` is measured from the tucked direction, so 90 = full flare:
// overhead presses use PRESS_FWD (38 degrees in front of the shoulder line), bench, incline and decline presses PRESS_TUCK (40 degrees
// down from it toward the hips).
const LAT_FWD = rad(Number(process.env.LFW ?? 12)), latPour = (elev) => { const x = Math.min(Math.max((elev - 62) / 24, 0), 1); return r3(Number(process.env.LPR ?? -16) * x * x * (3 - 2 * x)); };
const PRESS_FWD = Number(process.env.PFW ?? 52), PRESS_TUCK = Number(process.env.PTK ?? 50);
// Band and kettlebell presses were built on the dumbbell press paths as they were before this (elbows 70 / 55) and are approved as
// they are, so those keep reading the earlier path from here.
const LEG = {}, legacy = (slug, keys) => { const m = EX.find((e) => e.slug === slug).motion; LEG[slug] = { motion: { ...m, keys } }; };
function stackedPress(hip, phi, tuck, dip, plane = 'bench', axis = null) {
  const sh = shoulder(hip, phi);
  const a = ax(phi), f = frontV(phi);
  const AX = [a[0], a[1], 0], BACK = [-f[0], -f[1], 0], FRONT = [f[0], f[1], 0], LAT = [0, 0, 1];
  // bench presses tuck toward the hips; seated overhead presses angle the elbows forward
  const along = plane === 'bench' ? AX.map((x) => -x) : FRONT;
  const below = plane === 'bench' ? BACK : AX.map((x) => -x);
  const t = rad(tuck), d = rad(dip);
  const v = [0, 1, 2].map((q) => (along[q] * Math.cos(t) + LAT[q] * Math.sin(t)) * Math.cos(d) + below[q] * Math.sin(d));
  const E = [sh[0] + v[0] * M.upperArm, sh[1] + v[1] * M.upperArm, sh[2] + v[2] * M.upperArm];
  // The handle sits ~2.4 cm to the palm side of the wrist line; shift it so the wrist stacks over the elbow.
  const hx = axis ? (() => { const n = Math.hypot(...axis); return axis.map((v) => v / n); })() : handAxisFor(plane), off = [hx[2], 0, -hx[0]].map((x) => x * 0.0244 * SHIFT);
  const grip = R([E[0] + off[0], E[1] + M.forearm + 0.067, E[2] + off[2]]);
  const dot = (p, q) => p[0] * q[0] + p[1] * q[1] + p[2] * q[2];
  const elbow = R([-dot(v, AX), dot(v, BACK), dot(v, LAT)]);
  return { sh, grip, elbow, v, off };
}
// Keys for a press where the forearm stays vertical: lockout over the shoulder, then stacked poses
// as the elbow travels down to `dips` (degrees below the torso plane, last = bottom).
function stackedKeys(base, tuck, dips, handAxis, plane, top) {
  const sh = shoulder(base.hip, base.torso);
  const first = stackedPress(base.hip, base.torso, tuck, dips[0], plane, handAxis);
  const keys = [{ t: 0, ...base, hand: R([sh[0] + top[0], sh[1] + top[1], top[2]]), elbow: first.elbow }];
  dips.forEach((d, i) => {
    const b = stackedPress(base.hip, base.torso, tuck, d, plane, handAxis);
    keys.push({ t: r3((i + 1) / dips.length), ...base, hand: b.grip, elbow: b.elbow });
  });
  return keys;
}

// Dumbbell press with the forearms vertical the whole rep: the dumbbell is always straight above the
// elbow. The upper arm swings from straight up (lockout) to the stacked bottom (tuck/dip as stackedPress).
function verticalPress(seat, tuck, dip, dx = 0.038, plane = 'bench', turn = false) {
  const sh = shoulder(seat.hip, seat.torso);
  const bot = stackedPress(seat.hip, seat.torso, tuck, dip, plane, [0, 0, 1]);
  const a = ax(seat.torso), f = frontV(seat.torso);
  const AX = [a[0], a[1], 0], BACK = [-f[0], -f[1], 0], LAT = [0, 0, 1];
  const dot = (p, q) => p[0] * q[0] + p[1] * q[1] + p[2] * q[2];
  const norm = (p) => { const n = Math.hypot(...p); return p.map((x) => x / n); };
  const up = [0, 1, 0], vb = bot.v, ang = Math.acos(dot(up, vb));
  const slerp = (t) => { const s0 = Math.sin((1 - t) * ang) / Math.sin(ang), s1 = Math.sin(t * ang) / Math.sin(ang); return norm(up.map((x, q) => x * s0 + vb[q] * s1)); };
  return [0, 1 / 6, 2 / 6, 3 / 6, 4 / 6, 5 / 6, 1].map((t) => {
    // Lockout keeps a slight elbow bend, and the upper arm starts moving right away (t^0.6 offsets the
    // slow start of the playback easing), so the arms never hang straight at the top.
    const v = slerp(lerp(0.09, 1, t ** 0.6));
    const E = [0, 1, 2].map((q) => sh[q] + v[q] * M.upperArm);
    const ext = 0.067;
    // `turn` (Alan 10 Dec): the wrist stays neutral, so seen from above the dumbbell points the same way as the upper arm instead of
    // staying square across the body (which twisted the wrist once the elbows came forward)
    const hx = turn ? (() => { const n = Math.hypot(vb[0], vb[2]) || 1, sg = Number(process.env.PTS ?? 1); return { neuRef: 'key', handAxis: R([sg * vb[0] / n, 0, vb[2] / n]) }; })() : {};
    return { t, ...seat, hand: R([E[0] + bot.off[0] + dx, E[1] + M.forearm + ext, E[2] + bot.off[2]]), elbow: R([-dot(v, AX), dot(v, BACK), dot(v, LAT)]), ...hx };
  });
}
const keysFrom = (list) => list.map((k, i) => ({ t: r3(k.t ?? i / (list.length - 1)), ...k }));

const EX = [];
const add = (slug, name, tag, motion) => EX.push({ slug, name, tag, motion: { v: 1, ...motion } });

// ---------- Squat: bar over midfoot solved per key ----------
{
  const keys = [];
  // Shoulder-width stance, toes out 15 degrees, knees tracking over the toes, depth to parallel.
  const SQ = [0, 0.085, 0.17];
  for (const u of [0, 0.25, 0.5, 0.75, 1]) {
    const s = rad(lerp(5, 36, u)), th = rad(lerp(3, 92, u));
    const k = [M.shin * Math.sin(s), ANKLE[1] + M.shin * Math.cos(s)];
    const h = [k[0] - M.thigh * Math.sin(th), k[1] + M.thigh * Math.cos(th)];
    const bx = (p) => h[0] + (M.torso - 0.04) * Math.sin(p) - 0.06 * Math.cos(p);
    let lo = rad(-10), hi = rad(80);
    for (let i = 0; i < 40; i++) { const m = (lo + hi) / 2; bx(m) < 0.03 ? (lo = m) : (hi = m); }
    // Elbows lift behind the torso as he sinks; wrists stay neutral (in line with the forearm) the whole rep.
    keys.push({ t: u, hip: R(h), torso: Math.round(deg((lo + hi) / 2) * 10) / 10, ankle: SQ, toeOut: 15, elbow: R([1.0, lerp(0.85, 0.95, u), lerp(0.9, 0.8, u)]), elbowW: 1, wristExt: 0 });
  }
  add('barbell-squat', 'Barbell Squat', 'Barbell', {
    equipment: [{ type: 'barbell', attach: 'back', offset: 0.06, width: 0.27 }],
    tempo: [1.6, 0.3, 1.2, 0.6], cam: [0, 0.78, 0], span: 0.95, keys,
  });
}

// ---------- Leg press ----------
add('leg-press', 'Leg Press', 'Machine', {
  equipment: [{ type: 'legPress45', backrest: 62, hip: [0, 0.5], feetOffset: 0.02 }], tempo: [2, 0.3, 1.3, 0.6], cam: [0.3, 0.65, 0], span: 1.3,
  // Matched to reference: seat reclined about 28 degrees above horizontal, feet high on the plate,
  // legs press from soft-locked to knees at about 90 degrees.
  keys: [0.86, 0.5].map((d, i) => {
    const e = 0.02, s = Math.sqrt(d * d - e * e), R2 = Math.SQRT1_2;
    return { t: i, hip: [0, 0.5], torso: -62, ankle: R([R2 * s + R2 * e, 0.5 + R2 * s - R2 * e, 0.16]), foot: 135, kneePole: [-0.4, 1, 0.3], elbow: [1, 0.2, 0.8] };
  }),
});

// ---------- Flat bench: lying pose shared by presses ----------
const LIE = { hip: [0.15, 0.545], torso: -90, ankle: [0.55, 0.085, 0.27], toeOut: SEAT_TOE, kneePole: [0.6, 1, 0.4] };
add('dumbbell-bench-press', 'Dumbbell Bench Press', 'Dumbbell', {
  equipment: [{ type: 'bench', x: -0.2, top: 0.44 }, { type: 'dumbbells' }],
  tempo: [1.8, 0.3, 1.1, 0.5], cam: [-0.1, 0.65, 0], span: 1.1,
  keys: (() => {
    return verticalPress(LIE, PRESS_TUCK, 22, 0.038, 'bench', true);
  })(),
});
legacy('dumbbell-bench-press', verticalPress(LIE, 55, 22));
add('barbell-bench-press', 'Barbell Bench Press', 'Barbell', {
  equipment: [{ type: 'bench', x: -0.2, top: 0.44 }, { type: 'barbell', width: 0.36 }],
  tempo: [1.8, 0.3, 1.1, 0.5], cam: [-0.1, 0.65, 0], span: 1.15,
  keys: [
    { t: 0, ...LIE, bar: [-0.24, 1.13], elbow: [0.8, 1, 1] },
    { t: 1, ...LIE, bar: [-0.12, 0.735], elbow: [0.8, 1, 1] },
  ],
});

// ---------- Incline dumbbell press (30 degree bench) ----------
{
  const hip = [0.1, 0.58], phi = -45, sh = shoulder(hip, phi);
  const seat = { hip, torso: phi, ankle: [0.6, 0.085, 0.28], toeOut: SEAT_TOE, kneePole: [0.6, 1, 0.4] };
  add('incline-dumbbell-press', 'Incline Dumbbell Press', 'Dumbbell', {
    equipment: [{ type: 'bench', incline: 45, hip }, { type: 'dumbbells' }],
    tempo: [1.8, 0.3, 1.1, 0.5], cam: [-0.05, 0.85, 0], span: 1.1,
    keys: (() => {
      return verticalPress(seat, PRESS_TUCK, 22, 0.038, 'bench', true);
    })(),
  });
}

// ---------- Seated dumbbell shoulder press (upright bench) ----------
{
  const hip = [0.02, 0.58], phi = -5, sh = shoulder(hip, phi);
  const seat = { hip, torso: phi, ankle: [0.5, 0.085, 0.3], toeOut: SEAT_TOE, kneePole: [1, 0.2, 0.3] };
  add('dumbbell-shoulder-press', 'Dumbbell Shoulder Press', 'Dumbbell', {
    equipment: [{ type: 'bench', incline: 85, hip }, { type: 'dumbbells' }],
    tempo: [1.6, 0.3, 1.1, 0.5], cam: [0.05, 1.0, 0], span: 1.05,
    keys: [
      // Elbows angled about 45 degrees forward of the shoulder line, dumbbells turned to match.
      // Forearms stay vertical the whole way: the dumbbell rises straight above the elbow.
      ...verticalPress(seat, PRESS_FWD, 10, 0.038, 'overhead', true),
    ],
  });
  legacy('dumbbell-shoulder-press', verticalPress(seat, 70, 10, 0.038, 'overhead'));
}

// ---------- Standing barbell overhead (military) press ----------
{
  const hip = standHip(0.0, 0.855), phi = 2, sh = shoulder(hip, phi);
  const stand = { hip, torso: phi, ankle: STANCE, toeOut: STANCE_TOE };
  // Matched to the reference: grip about 1.5x shoulder width, bar starts at the collarbones with forearms
  // vertical (elbows under the hands, slightly forward), and locks out with straight arms over the midfoot.
  const W = 0.3, lock = Math.sqrt((HANG - 0.005) ** 2 - (W - M.shoulderZ) ** 2);
  // Matched to the references: grip about 1.5x shoulder width, bar starts at the collarbones with forearms
  // vertical. As the bar passes the face the head pulls back and tilts up, then pushes forward under the
  // bar at lockout, with straight arms over the midfoot. The torso leans back slightly at the bottom.
  const lean = -4, shB = shoulder(hip, lean);
  const k = (t, torso, bar, head, elbow) => ({ t, hip, torso, ankle: STANCE, toeOut: STANCE_TOE, bar: R(bar), head, elbow });
  add('standing-military-press', 'Standing Military Press', 'Barbell', {
    equipment: [{ type: 'barbell', width: W }],
    tempo: [1.6, 0.3, 1.1, 0.5], cam: [0, 1.15, 0], span: 1.3,
    keys: [
      k(0, 2, [0.04, sh[1] + lock], [0, -0.015], [1, -0.3, 1.2]),
      k(0.3, 0, [0.09, sh[1] + 0.42], [12, 0.03], [1, -0.4, 1.2]),
      k(0.55, -3, [0.16, shB[1] + 0.27], [20, 0.06], [1, -0.5, 1.2]),
      k(0.78, lean, [0.17, shB[1] + 0.16], [16, 0.05], [1, -0.6, 1.2]),
      k(1, lean, [0.15, shB[1] + 0.09], [8, 0.03], [1, -0.6, 1.2]),
    ],
  });
}

// ---------- Side lateral raise ----------
// Upper arms rise straight out to the sides in line with the shoulders; the forearms angle slightly
// forward and the elbows stay a touch above the wrists.
{
  const hip = standHip(0.0), phi = 4, sh = shoulder(hip, phi);
  const AX = [...ax(phi), 0], FRONT = [...frontV(phi), 0], BACK = FRONT.map((x) => -x), LAT = [0, 0, 1], DOWN = AX.map((x) => -x);
  const add3 = (...vs) => [0, 1, 2].map((q) => vs.reduce((s, [v, k]) => s + v[q] * k, 0));
  const norm = (v) => { const n = Math.hypot(...v); return v.map((x) => x / n); };
  const dot = (p, q) => p[0] * q[0] + p[1] * q[1] + p[2] * q[2];
  const stand = { hip, torso: phi, ankle: STANCE, toeOut: STANCE_TOE };
  const raise = (t, elev) => {
    const e = rad(elev);
    // (Alan 10 Dec, every dumbbell side lateral) the arms rise about 12 degrees in front of the line straight out to the sides, the
    // elbows stay slightly bent with the forearms a little forward, and right at the top the wrists tip the front of the dumbbell
    // down a little, as if pouring from a jug.
    const u = add3([DOWN, Math.cos(e)], [LAT, Math.sin(e) * Math.cos(LAT_FWD)], [FRONT, Math.sin(e) * Math.sin(LAT_FWD)]);
    const f = norm(add3([u, Math.cos(rad(20))], [FRONT, Math.sin(rad(20))], [DOWN, 0.2 * Math.sin(e)]));
    const E = add3([sh, 1], [u, M.upperArm]);
    const hand = add3([E, 1], [f, M.forearm + 0.07]);
    return { t, ...stand, hand: R(hand), elbow: R([-dot(u, AX), dot(u, BACK), dot(u, LAT)]), grip: 'neu', neuRef: 'front', gripRoll: latPour(elev) };
  };
  add('side-lateral-raise', 'Side Lateral Raise', 'Dumbbell', {
    equipment: [{ type: 'dumbbells' }],
    tempo: [1.6, 0.2, 1.0, 0.6], cam: [0, 1.0, 0], span: 1.15,
    keys: [raise(0, 88), raise(0.35, 60), raise(0.7, 30), raise(1, 8)],
  });
}

// ---------- Curls: elbows pinned, forearm swings ----------
function curl(slug, name, tag, equipment, zGrip, axis) { // axis 'sagittal' = handle square to the forearm in the side plane (hammer grip)
  const hip = standHip(0.0, 0.855), phi = 3, sh = shoulder(hip, phi);
  const stand = { hip, torso: phi, ankle: STANCE, toeOut: STANCE_TOE };
  const thetas = [148, 120, 92, 64, 36, 8]; // top -> bottom
  const keys = thetas.map((th, i) => {
    // Elbows drift slightly forward at the top so the weight finishes near the shoulders (as in the references).
    const g = curlGrip(sh, th, zGrip, 0.03 + 0.07 * Math.max(0, (th - 90) / 58), axis === 'sagittal');
    const k = { t: r3(i / (thetas.length - 1)), ...stand, elbow: [1, 0.35, 0.1] };
    if (equipment[0].type === 'barbell') k.bar = [g[0], g[1]]; else k.hand = g;
    k.grip = axis === 'sagittal' ? 'neu' : 'sup';
    if (equipment[0].ez) { k.thumbC = true; k.thumbZ = -0.02; }   // C grip: thumb resting on the bar beside the index finger, like the preacher curl
    else if (equipment[0].type === 'barbell') k.thumbC = true;   // straight-bar curl: same C grip (Alan 2026-12-02)
    return k;
  });
  add(slug, name, tag, { equipment, tempo: [1.5, 0.2, 1.0, 0.4], cam: [0, 1.0, 0], span: 0.95, keys });
}
curl('barbell-curl', 'Barbell Curl', 'Barbell', [{ type: 'barbell', width: 0.22 }], 0.22);
curl('dumbbell-bicep-curl', 'Dumbbell Bicep Curl', 'Dumbbell', [{ type: 'dumbbells' }], 0.23, [0, 0, 1]);
curl('hammer-curls', 'Hammer Curls', 'Dumbbell', [{ type: 'dumbbells' }], 0.23, 'sagittal');

// ---------- Hinges and pulls: the weight hangs from straight arms and stays in front of the legs ----------
// Body pose comes from three numbers per key: torso angle phi, hip-to-ankle distance d (knee bend), and
// shoulder x (sx, how far forward the shoulders sit). The weight hangs straight down from the shoulders unless
// the legs are in the way; then it rests against the front of the shins or thighs and rolls along them.
const smooth = (a, b, x) => { const t = Math.min(Math.max((x - a) / (b - a), 0), 1); return t * t * (3 - 2 * t); };
function legKnee(hip, ank) {
  const dx = ank[0] - hip[0], dy = ank[1] - hip[1], L2 = Math.hypot(dx, dy), dz = (ank[2] ?? 0.15) - M.hipZ, L3 = Math.hypot(L2, dz);
  const s = L2 / L3, l1 = M.thigh * s, l2 = M.shin * s, L = Math.min(L2, l1 + l2 - 1e-4);
  const a = (l1 * l1 + L * L - l2 * l2) / (2 * L), h = Math.sqrt(Math.max(l1 * l1 - a * a, 0));
  const d = [dx / L2, dy / L2]; let p = [-d[1], d[0]]; if (p[0] < 0) p = [-p[0], -p[1]];
  return [hip[0] + d[0] * a + p[0] * h, hip[1] + d[1] * a + p[1] * h];
}
// x of the front surface of the leg (with outline) at height y.
function legFront(hip, knee, ank, y) {
  const seg = (p, q, r) => { const t = (y - p[1]) / (q[1] - p[1]); const x = lerp(p[0], q[0], t); const tilt = Math.atan2(Math.abs(q[0] - p[0]), Math.abs(q[1] - p[1])); return x + (r(t) + 0.011) / Math.cos(tilt); };
  if (y <= knee[1]) return seg(ank, knee, (t) => lerp(0.034, 0.054, t) + 0.004);
  return seg(knee, hip, (t) => Math.max(lerp(0.056, 0.088, t), 0.091 * (1 - ((t - 0.48) / 0.5) ** 2)));
}
function pullPose(phi, d, sx, gz, clear, ankle = ANKLE, ks = 1) {
  const p = rad(phi);
  const hx = sx - ((M.torso - 0.05) * Math.sin(p) + 0.035 * Math.cos(p));
  const hy = ankle[1] + Math.sqrt(Math.max(d * d - (hx - ankle[0]) ** 2 - (M.hipZ - ankle[2]) ** 2, 0.01));
  const hip = [hx, hy], sh = shoulder(hip, phi), knee0 = legKnee(hip, ankle);
  // ks < 1: knees pushed out to the sides (sumo), so less of the knee bend shows up as forward travel
  const kt = Math.min(Math.max((knee0[1] - hip[1]) / (ankle[1] - hip[1]), 0), 1), kl = [lerp(hip[0], ankle[0], kt), knee0[1]];
  const knee = [kl[0] + (knee0[0] - kl[0]) * ks, knee0[1]];
  const reach = Math.sqrt(HANG * HANG - (gz - sh[2]) ** 2);
  let x = sh[0], y = sh[1] - reach;
  for (let it = 0; it < 6; it++) {
    const need = Array.isArray(clear) ? -9 : (y < hy ? legFront(hip, knee, ankle, y) : -9) + clear;
    x = Math.max(sh[0], need);
    y = sh[1] - Math.sqrt(Math.max(reach * reach - (x - sh[0]) ** 2, 0));
  }
  return { hip: R(hip), torso: r3(phi), grip: R([x, y]), knee, ankle, sh, reach };
}
// Sample a pull at n keys from control points [t, phi, d, sx] (top first).
function pullKeys(ctrl, gz, clear, extra, n = 7, ankle = ANKLE, ks = 1) {
  // Catmull-Rom through the control points: no stop-and-go at each control point (smoothstep per segment
  // made the RDL pause slightly at every one).
  const cr = (p0, p1, p2, p3, t) => 0.5 * (2 * p1 + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (-p0 + 3 * p1 - 3 * p2 + p3) * t * t * t);
  const at = (t) => {
    let i = 0; while (i < ctrl.length - 2 && t > ctrl[i + 1][0]) i++;
    const a = ctrl[i], b = ctrl[i + 1], c0 = ctrl[Math.max(i - 1, 0)], c3 = ctrl[Math.min(i + 2, ctrl.length - 1)], f = (t - a[0]) / (b[0] - a[0]);
    return [1, 2, 3].map((q) => cr(c0[q], a[q], b[q], c3[q], f));
  };
  const Ps = Array.from({ length: n }, (_, k) => { const t = k / (n - 1), [phi, d, sx] = at(t); return pullPose(phi, d, sx, gz, clear, ankle, ks); });
  // clear as an array: measured clearance (QA lab clearance probe) - how far in front of the shoulder line the weight must
  // hang to stay off the legs, sampled evenly from the top of the rep (bar highest) to the bottom (bar lowest)
  if (Array.isArray(clear)) {
    const y0 = Ps[0].grip[1], y1 = Ps[n - 1].grip[1];
    for (const P of Ps) {
      const f = Math.min(Math.max((y0 - P.grip[1]) / (y0 - y1), 0), 1) * (clear.length - 1), i = Math.min(Math.floor(f), clear.length - 2);
      const gx = P.grip[0] + lerp(clear[i], clear[i + 1], f - i) + (clear.margin ?? 0.004);   // swing forward on the same arm length
      P.grip = R([gx, P.sh[1] - Math.sqrt(Math.max(P.reach * P.reach - (gx - P.sh[0]) ** 2, 0))]);
    }
  }
  return Ps.map((P, k) => ({ t: r3(k / (n - 1)), hip: P.hip, torso: P.torso, ankle, ...extra(P) }));
}
const BAR_CLEAR = 0.016 + 0.011 + 0.004, DB_CLEAR = 0.065 + 0.011 + 0.004;
const barKey = (P) => ({ bar: P.grip, toeOut: 8, elbow: [1, 0.2, 0.15] });

add('romanian-deadlift', 'Romanian Deadlift', 'Barbell', {
  equipment: [{ type: 'barbell', width: 0.25 }], tempo: [1.8, 0.3, 1.2, 0.5], cam: [0, 0.75, 0], span: 1.0,
  // Stands tall (hips over ankles, no forward lean), then pushes the hips back on soft knees; the bar
  // slides down the thighs to just below the knees.
  keys: pullKeys([[0, 0, 0.876, 0.035], [1 / 3, 21, 0.869, 0.075], [2 / 3, 41, 0.86, 0.09], [1, 60, 0.85, 0.09]], 0.25, BAR_CLEAR, barKey, 9),
});
add('barbell-deadlift', 'Barbell Deadlift', 'Barbell', {
  equipment: [{ type: 'barbell', width: 0.25 }], tempo: [1.4, 0.4, 1.3, 0.6], cam: [0, 0.7, 0], span: 1.0,
  // From the floor the knees straighten first (torso angle nearly constant) as the bar rolls up the shins;
  // once it clears the knees the hips drive forward and the bar slides up the thighs to a tall lockout.
  keys: pullKeys([[0, 0, 0.876, 0.035], [0.3, 22, 0.86, 0.07], [0.6, 46, 0.8, 0.09], [0.8, 58, 0.73, 0.1], [1, 66, 0.676, 0.11]], 0.25, BAR_CLEAR,
    (P) => ({ bar: P.grip, toeOut: 8, kneePole: [1, 0.1, 0.25], elbow: [1, 0.2, 0.15] }), 9),
});
add('dumbbell-romanian-deadlift', 'Dumbbell Romanian Deadlift', 'Dumbbell', {
  equipment: [{ type: 'dumbbells' }], tempo: [1.8, 0.3, 1.2, 0.5], cam: [0, 0.75, 0], span: 1.0,
  // Dumbbells rest on the front of the thighs; a deeper hip hinge than the barbell version at the bottom.
  keys: pullKeys([[0, 0, 0.876, 0.035], [0.4, 32, 0.866, 0.09], [0.75, 55, 0.852, 0.11], [1, 72, 0.84, 0.12]], 0.19, DB_CLEAR,
    (P) => ({ hand: [P.grip[0], P.grip[1], 0.19], toeOut: 8, elbow: [1, 0.2, 0.15] })),
});

// ---------- Bent over barbell row (matched to reference) ----------
// Matched to reference: torso about 45 degrees, soft knees a little ahead of the ankles, bar hanging from
// straight arms just above the knees and rows straight up to the lower chest: the
// touch point on the torso is picked directly above where the bar hangs, so the path is vertical.
{
  const RA = [0, 0.085, 0.17], phi = 46;
  const low = pullPose(phi, 0.82, 0.17, 0.26, BAR_CLEAR, RA);
  const a = ax(phi), f = frontV(phi), FR = 0.2;
  const s = Math.min(Math.max((low.grip[0] - low.hip[0] - FR * f[0]) / a[0], 0.28), 0.4);
  const top = [low.hip[0] + a[0] * s + f[0] * FR, low.hip[1] + a[1] * s + f[1] * FR];
  const mid = [(top[0] + low.grip[0]) / 2, (top[1] + low.grip[1]) / 2];
  if (process.env.DEBUG_ROW) console.log('row', { hip: low.hip, knee: R(low.knee), low: low.grip, top: R(top), s: r3(s) });
  const k = (t, bar, elbow) => ({ t, hip: low.hip, torso: phi, ankle: RA, toeOut: 8, bar: R(bar), elbow });
  add('bent-over-barbell-row', 'Bent Over Barbell Row', 'Barbell', {
    equipment: [{ type: 'barbell', width: 0.26 }], tempo: [1.4, 0.3, 1.0, 0.5], cam: [0, 0.8, 0], span: 1.0,
    keys: [k(0, top, [0.5, 1, 0.12]), k(0.5, mid, [0.7, 1, 0.15]), k(1, low.grip, [0.9, 0.6, 0.2])],
  });
}

// ==================== Batch 2 ====================
// Flat bench built from parts so it can sit anywhere: pad centred at (x, z), long axis along x (or z).
function benchParts(x, z, len = 1.15, top = 0.44, alongZ = false) {
  const w = alongZ ? 0.3 : len, d = alongZ ? len : 0.3, legs = alongZ ? [[x, z - len / 2 + 0.12], [x, z + len / 2 - 0.12]] : [[x - len / 2 + 0.12, z], [x + len / 2 - 0.12, z]];
  const rods = [];
  for (const [lx, lz] of legs) {
    rods.push([lx, 0.02, lz, lx, top - 0.08, lz, 0.035, 'frame']);
    rods.push(alongZ ? [lx - 0.17, 0.03, lz, lx + 0.17, 0.03, lz, 0.035, 'frame'] : [lx, 0.03, lz - 0.17, lx, 0.03, lz + 0.17, 0.035, 'frame']);
  }
  rods.push(alongZ ? [x, 0.03, legs[0][1], x, 0.03, legs[1][1], 0.035, 'frame'] : [legs[0][0], 0.03, z, legs[1][0], 0.03, z, 0.035, 'frame']);
  return { boxes: [[x, top - 0.04, z, w, 0.08, d, 0, 'pad']], rods };
}
const add3 = (...vs) => [0, 1, 2].map((q) => vs.reduce((s, [v, k]) => s + v[q] * k, 0));

// ---------- One-arm dumbbell row: left knee and left hand on the bench, right arm rows ----------
{
  const phi = 80, hip = [-0.1, 0.935], sh = shoulder(hip, phi);
  const knee = [hip[0] + 0.05, 0.49], lAnk = [knee[0] - 0.43, 0.487, -0.1], rAnk = [hip[0] + 0.02, 0.085, 0.3];
  const bench = benchParts(-0.1, -0.12, 1.2);
  const supp = [sh[0] + 0.03, 0.44, -0.2];   // left palm on the bench under the left shoulder
  const row = (t, u) => {
    // hand path: straight down under the shoulder -> up beside the lower ribs, elbow driving up and back
    const hand = R([lerp(sh[0] + 0.02, sh[0] - 0.13, u), lerp(sh[1] - 0.585, sh[1] - 0.17, u), lerp(0.2, 0.19, u)]);
    return { t, hip, torso: phi, ankle: { l: lAnk, r: rAnk }, foot: [192, 0], toeOut: [0, 10], kneePole: { l: [0.3, -1, 0], r: [1, 0.3, 0.2] },
      hand: { l: supp, r: hand }, contact: false, flat: [0, -1, 0, 1, 0, -0.15], elbow: [0.5, 1, 0.12], grip: 'neu', head: [0, 0] };
  };
  add('one-arm-dumbbell-row', 'One-Arm Dumbbell Row', 'Dumbbell', {
    equipment: [{ type: 'parts', seat: true, ...bench }, { type: 'dumbbells', side: 'r' }],
    tempo: [1.3, 0.3, 1.0, 0.5], cam: [0, 0.7, 0], span: 1.2,
    keys: [0, 0.35, 0.7, 1].map((u, i, a) => row(r3(i / (a.length - 1)), 1 - u)),
  });
}

// ---------- Bulgarian split squat: rear foot on the bench, dumbbells hanging ----------
{
  // Front foot about 85 cm ahead of the rear foot; laces of the rear foot at the bench's front edge. At the top
  // the whole front leg leans back from the foot; at the bottom the front thigh is level, the front shin
  // near vertical and the rear knee a hand's width off the floor.
  const front = [0.38, 0.085, 0.13], rear = [-0.48, Number(process.env.RY ?? 0.47), -0.12];
  const BX = Number(process.env.BX ?? -0.66);   // bench turned crosswise behind the lifter; the laces rest on its front half
  const keys = [0, 0.33, 0.67, 1].map((u, i) => {
    const s_ = rad(lerp(-20, 8, u)), kn = [front[0] + M.shin * Math.sin(s_), front[1] + M.shin * Math.cos(s_)];
    const th = rad(lerp(25, 90, u)), hip = [kn[0] - M.thigh * Math.sin(th), kn[1] + M.thigh * Math.cos(th)];
    const phi = lerp(6, 22, u), sh = shoulder(hip, phi);
    // bells hang just outside the thighs (the front thigh comes level under them at the bottom)
    const DZ = Number(process.env.DZ ?? 0.29), hand = [sh[0] + 0.0, sh[1] - HANG * 0.985, lerp(0.24, DZ, u)];
    return { t: r3(i / 3), hip: R(hip), torso: r3(phi), ankle: { l: rear, r: front }, foot: [196, 0], toeOut: [0, 8],
      kneePole: { l: [0.2, -1, -0.1], r: [1, 0.2, 0.15] }, hand: R(hand), grip: 'neu', neuRef: 'front', elbow: [1, 0.2, 0.15] };
  });
  add('bulgarian-split-squat', 'Bulgarian Split Squat', 'Dumbbell', {
    equipment: [{ type: 'parts', ...benchParts(BX, 0, 1.15, 0.44, true) }, { type: 'dumbbells' }],
    tempo: [1.6, 0.3, 1.2, 0.5], cam: [-0.15, 0.7, 0], span: 1.3, keys,
  });
}

// ---------- Goblet squat: dumbbell held upright at the chest, palms cupping the top plate ----------
{
  const SQ = [0, 0.085, 0.17];
  const keys = [0, 0.25, 0.5, 0.75, 1].map((u) => {
    const s_ = rad(lerp(5, 38, u)), th = rad(lerp(3, 100, u));
    const kn = [M.shin * Math.sin(s_), ANKLE[1] + M.shin * Math.cos(s_)];
    const hip = [kn[0] - M.thigh * Math.sin(th), kn[1] + M.thigh * Math.cos(th)];
    const phi = lerp(4, 30, u), sh = shoulder(hip, phi), a = ax(phi), f = frontV(phi);
    // bell upright against the chest; its top plate sits just under the collarbones
    const bell = [sh[0] + f[0] * 0.1 - a[0] * 0.07, sh[1] + f[1] * 0.1 - a[1] * 0.07];   // pushed out to rest against the chest
    // "horns" hold: palms pressed on the two sides of the top plate, fingers hooked over its rim, forearms vertical
    // cupped hold: the heels of the palms under the top plate carry the weight, fingers wrapped up its sides
    const GY = Number(process.env.GY ?? 0.052), GZ = Number(process.env.GZ ?? 0.06);
    const hand = [bell[0] + 0.01, bell[1] + GY, GZ];
    return { t: u, hip: R(hip), torso: r3(phi), ankle: SQ, toeOut: 18, bell: R(bell), bellR: 0.068, air: 0.012, hand: R(hand), contact: false,
      flat: [0, 0.95, -0.3, 0.35, 0, 0.94], cup: true, elbow: [1, -0.35, 0.25] };
  });
  add('goblet-squat', 'Goblet Squat', 'Dumbbell', {
    equipment: [{ type: 'dumbbells', prop: true, axis: [0, 1, 0] }],
    tempo: [1.6, 0.3, 1.2, 0.6], cam: [0, 0.78, 0], span: 0.95, keys,
  });
}

// ---------- Hip thrusts: upper back on the bench edge, weight across the hips (dumbbell, barbell, smith machine) ----------
function hipThrust(slug, name, tag, kind) {
  const E = [-0.4, 0.42], ank = [0.4, 0.085, 0.15], BA_ = Number(process.env.BLA ?? 0.1), BF_ = Number(process.env.BLF ?? 0.14);   // belt (machine): along the spine from the hip, and in front of it
  const pose = (u) => {
    const phi = lerp(-90, -52, u), a = ax(phi), f = frontV(phi);
    // shoulder joint a back's depth off the bench edge, contact just below the shoulder blades
    const sh = [E[0] + f[0] * 0.075 + a[0] * 0.06, E[1] + f[1] * 0.075 + a[1] * 0.06];
    const hip = [sh[0] - a[0] * (M.torso - 0.05) - f[0] * 0.035, sh[1] - a[1] * (M.torso - 0.05) - f[1] * 0.035];
    // the weight sits in the hip crease, riding up onto the lower belly as the hips sink
    const BF = 0.1, BA = kind === 'db' ? lerp(0.06, Number(process.env.DBA ?? 0.12), u) : lerp(0.06, Number(process.env.BAB ?? 0.07), u);   // a bar settles into the hip crease at the bottom   // authored just inside the body; the engine settles it onto the surface
    return { phi, a, f, hip, w: [hip[0] + f[0] * BF + a[0] * BA, hip[1] + f[1] * BF + a[1] * BA] };
  };
  const us = [0, 0.33, 0.67, 1];
  // smith bar runs in vertical rails: one x for the whole rep (the hips' path is close to vertical)
  const smX = kind === 'smith' ? us.reduce((m, u) => m + pose(u).w[0], 0) / us.length : null;
  const keys = us.map((u, i) => {
    const { phi, a, f, hip, w } = pose(u);
    const k = { t: r3(i / 3), hip: R(hip), torso: r3(phi), ankle: ank, toeOut: 10, kneePole: [1, 0.6, 0.15], anchor: 'shoulder', rel: 'hip',
      head: [r3(lerp(-50, -25, u)), 0] };
    if (kind === 'db') return { ...k, bell: R(w), bellR: 0.065, air: r3(lerp(0.004, Number(process.env.DAIR ?? 0.0), u)), bellTouch: true, hand: R([w[0] + f[0] * 0.066, w[1] + f[1] * 0.066, 0.095]), flat: R([-f[0], -f[1], 0, -a[0], -a[1], 0]), elbow: [0.2, 0.7, 1] };
    if (kind === 'machine') { const p = [hip[0] + f[0] * (BF_ + 0.045) + a[0] * BA_, hip[1] + f[1] * (BF_ + 0.045) + a[1] * BA_];   // palms flat on top of the belt near its ends
      return { ...k, hand: R([p[0], p[1], 0.25]), flat: R([-f[0], -f[1], 0, -a[0], -a[1], -0.1]), elbow: [0.2, 0.7, 1] }; }   // fingers point on toward the knees, in line with the forearm (straight wrist)
    const bar = [kind === 'smith' ? smX : w[0], w[1]];
    return { ...k, bar: R(bar), barR: 0.047, air: r3(lerp(0.003, 0.025, u * u)), ...(kind === 'smith' ? { railX: r3(smX) } : {}), elbow: [0.3, 0.6, 1] };
  });
  const bench = { type: 'parts', seat: true, ...benchParts(-0.55, 0, 1.2, 0.42, true) };
  const eq = kind === 'db' ? [bench, { type: 'dumbbells', prop: true, axis: [0, 0, 1] }]
    : kind === 'bar' ? [bench, { type: 'barbell', width: 0.3, pad: true }]
    : kind === 'machine' ? (() => {
      // Belt hip thrust machine (reference video): upper back on a low pad, feet on the platform; a padded belt across the
      // front of the hips, its ends on cables that run straight down each side of the body to floor pulleys, then along the
      // floor to the weight stack at the foot end
      const BX = us.reduce((m, u) => { const { hip, a, f } = pose(u); return m + hip[0] + a[0] * BA_ + f[0] * BF_; }, 0) / us.length, Z = 0.29, CAB = '#2f3440';
      return [{ type: 'parts', seat: true, boxes: [[-0.55, 0.38, 0, 0.3, 0.08, 0.36, 0, 'pad'], [0.48, 0.0, 0, 0.36, 0.012, 0.5, 0, 'frame']],
          rods: [[-0.55, 0.03, 0, -0.55, 0.34, 0, 0.05, 'frame'], [-0.85, 0.03, 0, 1.1, 0.03, 0, 0.045, 'frame'], [-0.85, 0.03, -0.3, -0.85, 0.03, 0.3, 0.04, 'frame'],
            [r3(BX), 0.03, -0.36, r3(BX), 0.03, 0.36, 0.04, 'frame'], [1.1, 0.03, -0.36, 1.1, 0.03, 0.36, 0.04, 'frame'],
            [r3(BX), 0.035, -0.4, 1.1, 0.035, -0.4, 0.035, 'frame'], [r3(BX), 0.035, 0.4, 1.1, 0.035, 0.4, 0.035, 'frame'],
            [0.9, 0.03, -0.18, 0.9, 1.6, -0.18, 0.035, 'frame'], [0.9, 0.03, 0.18, 0.9, 1.6, 0.18, 0.035, 'frame'], [0.9, 1.6, -0.2, 0.9, 1.6, 0.2, 0.035, 'frame'],
            // floor pulleys under each end of the belt, and the cables along the floor to the stack
            [r3(BX), 0.07, -Z - 0.025, r3(BX), 0.07, -Z + 0.025, 0.045, 'steel'], [r3(BX), 0.07, Z - 0.025, r3(BX), 0.07, Z + 0.025, 0.045, 'steel'],
            [r3(BX), 0.028, -Z, 0.9, 0.028, -0.05, 0.005, CAB], [r3(BX), 0.028, Z, 0.9, 0.028, 0.05, 0.005, CAB], [0.9, 0.028, -0.05, 0.9, 0.028, 0.05, 0.005, CAB],
            // up from the floor beside the stack, over the top pulley (the drop to the stack's top plate moves with it)
            [1.0, 0.05, 0, 1.0, 1.55, 0, 0.005, CAB], [0.9, 1.6, 0, 1.0, 1.6, 0, 0.005, CAB], [0.9, 0.028, 0, 1.0, 0.028, 0, 0.005, CAB],
            [0.95, 1.6, -0.02, 0.95, 1.6, 0.02, 0.05, 'steel'], [1.0, 0.07, -0.02, 1.0, 0.07, 0.02, 0.04, 'steel']] },
        { type: 'carriage', boxes: [[BA_, -BF_, 0, 0.11, 0.035, 0.5, 'pad'], [BA_, -BF_, -0.27, 0.05, 0.05, 0.04, 'steel'], [BA_, -BF_, 0.27, 0.05, 0.05, 0.04, 'steel']],
          tethers: [[r3(BX), 0.115, -Z, BA_, -BF_, -0.27], [r3(BX), 0.115, Z, BA_, -BF_, 0.27]], tetherR: 0.005, tetherC: CAB, stack: { x: 0.9, z: 0, top: 1.6, k: 1 } }]; })()
    : [bench, { type: 'barbell', width: 0.3, pad: true, smith: { x: r3(smX), top: 2.1 } }];
  add(slug, name, tag, { equipment: eq, tempo: [1.4, 0.5, 1.0, 0.5], cam: [0, 0.5, 0], span: 1.35, keys });
}
hipThrust('dumbbell-hip-thrust', 'Dumbbell Hip Thrust', 'Dumbbell', 'db');

// ---------- Incline dumbbell curl: arms hang straight down behind the torso line, forearms swing up ----------
{
  const hip = [0.1, 0.58], phi = -45, sh = shoulder(hip, phi);
  const seat = { hip, torso: phi, ankle: [0.6, 0.085, 0.28], toeOut: SEAT_TOE, kneePole: [0.6, 1, 0.4] };
  const thetas = [135, 108, 80, 52, 26, 6];
  // arms angled out in a slight V so the bells clear the sides of the torso all the way up
  const ZV = Number(process.env.ZV ?? 0.33);
  const keys = thetas.map((th, i) => ({ t: r3(i / (thetas.length - 1)), ...seat, hand: curlGrip(sh, th, r3(ZV - 0.03 * (1 - th / 135)), 0), grip: 'sup', elbow: [0.5, 0.92, 0.45] }));
  add('incline-dumbbell-curl', 'Incline Dumbbell Curl', 'Dumbbell', {
    equipment: [{ type: 'bench', incline: 45, hip }, { type: 'dumbbells' }],
    tempo: [1.5, 0.3, 1.0, 0.4], cam: [-0.05, 0.85, 0], span: 1.1, keys,
  });
}

// ---------- Standing calf raise (machine): balls of the feet on the block, shoulders under the pads ----------
{
  const Bx = 0.1;   // front edge of the block under the balls of the feet
  const keys = [0, 0.5, 1].map((u, i) => {
    const fa = lerp(-28, 14, u), d = [Math.cos(rad(fa)), Math.sin(rad(fa))], n = [-Math.sin(rad(fa)), Math.cos(rad(fa))];
    const ball = [Bx, 0.08];
    const ank = [ball[0] - d[0] * 0.135 + n[0] * 0.075, ball[1] - d[1] * 0.135 + n[1] * 0.075];
    // shoulders rise straight up under the pads (the carriage only moves vertically), so the hips keep one x
    const hip = [-0.035, ank[1] + 0.865];
    return { t: i / 2, hip: R(hip), torso: 2, ankle: R([ank[0], ank[1], 0.14]), foot: r3(fa), toeOut: 6, elbow: [1, -0.4, 0.35] };
  });
  add('standing-calf-raises', 'Standing Calf Raises', 'Machine', {
    equipment: [{ type: 'parts', boxes: [[Bx + 0.1, 0.04, 0, 0.24, 0.08, 0.7, 0, 'block']] }, { type: 'calfPads' }],
    tempo: [1.2, 0.5, 1.0, 0.6], cam: [0, 1.0, 0], span: 1.2, keys,
  });
}

// ---------- Cable station: shared seat helper ----------
const seatBox = (hip, w = 0.42, d = 0.36) => [hip[0] + 0.06, hip[1] - 0.145, 0, w, 0.08, d, 0, 'pad'];

// ---------- Wide-grip lat pulldown: seated, thighs under the knee pad, wide bar from overhead to the upper chest ----------
{
  const hip = [0, 0.56], W = 0.38;
  const keys = [0, 0.2, 0.4, 0.6, 0.8, 1].map((u, i) => {
    const phi = lerp(-20, -6, u), sh = shoulder(hip, phi), f = frontV(phi);
    const reach = Math.sqrt((HANG - 0.01) ** 2 - (W - M.shoulderZ) ** 2);
    const PX = Number(process.env.PX ?? 0.26);   // bar runs in front of the face, then in to the upper chest
    const top = [sh[0] + PX, sh[1] + Math.sqrt(reach ** 2 - PX ** 2) * 0.985], bot = [sh[0] + f[0] * 0.17 + 0.01, sh[1] + 0.03];
    // the bar travels in a near-vertical line, curving in to the chest at the end
    const v = 1 - u, bar = [lerp(bot[0], top[0], Math.min(1, v * 2.2) ** 0.7), lerp(bot[1], top[1], v)];   // stays forward until it clears the chin
    return { t: r3(i / 5), hip, torso: r3(phi), ankle: [0.46, 0.085, 0.15], toeOut: 10, kneePole: [1, 0.6, 0.2], bar: R(bar), elbow: [1, 0.25, 1.3] };
  });
  // keys run contracted (u = 0, bar at the chest) -> arms overhead (u = 1)
  keys.reverse().forEach((k, i) => { k.t = r3(i / 5); });
  add('wide-grip-lat-pulldown', 'Wide-Grip Lat Pulldown', 'Cable', {
    equipment: [
      { type: 'parts', seat: true, boxes: [seatBox(hip), [0.33, hip[1] + 0.13, 0, 0.12, 0.08, 0.5, 0, 'pad']],
        rods: [[0.06, 0.03, 0, 0.06, hip[1] - 0.19, 0, 0.04, 'frame'], [0.33, hip[1] + 0.08, 0, 0.52, hip[1] + 0.08, 0, 0.03, 'frame'], [0.52, 0.03, 0, 0.52, hip[1] + 0.08, 0, 0.035, 'frame'], [-0.25, 0.03, 0, 0.75, 0.03, 0, 0.04, 'frame']] },
      { type: 'cable', att: 'bar', width: W, barLen: 0.62, lat: { straight: 0.3, bend: 25 }, pulley: [0.24, 2.32], tower: 0.8, top: 2.45 },
    ],
    tempo: [1.4, 0.3, 1.1, 0.5], cam: [0.1, 1.15, 0], span: 1.5, keys,
  });
}

// ---------- Seated cable row: feet on the plate, V-handle pulled to the stomach ----------
{
  const hip = [0, 0.52], ank = [0.68, 0.3, 0.13];
  const keys = [0, 0.33, 0.67, 1].map((u, i) => {
    const phi = lerp(-6, 14, u), sh = shoulder(hip, phi);
    const hand = [lerp(sh[0] + 0.16, sh[0] + 0.57, u), lerp(sh[1] - 0.27, sh[1] - 0.22, u), 0.065];   // handle stays near navel height
    return { t: r3(i / 3), hip, torso: r3(phi), ankle: ank, foot: 55, toeOut: 6, kneePole: [0.4, 1, 0.15], hand: R(hand), grip: 'neu', elbow: [0.7, 1, 0.25] };
  });
  add('seated-cable-rows', 'Seated Cable Rows', 'Cable', {
    equipment: [
      { type: 'parts', seat: true, boxes: [[0.1, 0.4, 0, 1.0, 0.08, 0.32, 0, 'pad'], [0.805, 0.3, 0, 0.04, 0.38, 0.5, -35, 'frame']],
        rods: [[-0.3, 0.03, 0, 1.15, 0.03, 0, 0.04, 'frame'], [-0.25, 0.03, 0, -0.25, 0.36, 0, 0.035, 'frame'], [0.45, 0.03, 0, 0.45, 0.36, 0, 0.035, 'frame'], [0.8, 0.03, 0, 0.8, 0.2, 0, 0.035, 'frame']] },
      { type: 'cable', att: 'vbar', pulley: [1.0, 0.76], tower: 1.15, top: 1.9 },
    ],
    tempo: [1.4, 0.3, 1.0, 0.5], cam: [0.3, 0.7, 0], span: 1.5, keys,
  });
}

// ---------- Triceps pushdown: elbows pinned at the sides, straight bar pushed from chest to thighs ----------
{
  const hip = standHip(0.0, 0.86), phi = 8, sh = shoulder(hip, phi);
  const stand = { hip, torso: phi, ankle: STANCE, toeOut: STANCE_TOE };
  const thetas = [6, 22, 40, 59, 78];   // forearm angle above straight down: 6 (locked out, the contracted end) -> 78 (bar at the chest)
  const keys = thetas.map((th, i) => {
    const E = [sh[0] + 0.02, sh[1] - M.upperArm * 0.98], t = rad(180 - th);
    // pronated hand: the handle sits on the forearm line just past the wrist
    const bar = [E[0] - Math.sin(t) * (M.forearm + 0.06) * -1, E[1] + Math.cos(t) * (M.forearm + 0.06)];
    return { t: r3(i / (thetas.length - 1)), ...stand, bar: R(bar), elbow: [1, 0.35, 0.1], armRef: [1,1] };
  });
  add('triceps-pushdown', 'Triceps Pushdown', 'Cable', {
    equipment: [{ type: 'cable', att: 'bar', width: 0.13, barLen: 0.25, pulley: [0.46, 2.05], tower: 0.62, top: 2.15 }],
    tempo: [1.2, 0.4, 1.0, 0.5], cam: [0.1, 1.05, 0], span: 1.2, keys,
  });
}

// ---------- Rope triceps pushdown: neutral grip on the rope ends, hands spread apart past the thighs at the bottom ----------
{
  const hip = standHip(0.0, 0.86), phi = 8, sh = shoulder(hip, phi);
  const stand = { hip, torso: phi, ankle: STANCE, toeOut: STANCE_TOE };
  const thetas = [14, 28, 44, 61, 78];
  const keys = thetas.map((th, i) => {
    const E = [sh[0] + 0.02, sh[1] - M.upperArm * 0.98], t = rad(180 - th), q = i / (thetas.length - 1);
    const hand = [E[0] + Math.sin(t) * (M.forearm + 0.07), E[1] + Math.cos(t) * (M.forearm + 0.07), lerp(0.25, 0.075, q ** 0.7)];
    return { t: r3(q), ...stand, hand: R(hand), grip: 'neu', elbow: [1, 0.35, 0.1], armRef: [1, 0.6] };
  });
  add('triceps-pushdown-rope-attachment', 'Triceps Pushdown (Rope)', 'Cable', {
    equipment: [{ type: 'cable', att: 'rope', pulley: [0.46, 2.05], tower: 0.62, top: 2.15 }],
    tempo: [1.2, 0.4, 1.0, 0.5], cam: [0.1, 1.05, 0], span: 1.2, keys,
  });
}

// ---------- Face pull: rope from a high pulley to the face, elbows high and wide ----------
{
  const hip = standHip(-0.02, 0.86), phi = -4, sh = shoulder(hip, phi);
  const stand = { hip, torso: phi, ankle: STANCE, toeOut: STANCE_TOE };
  const keys = [0, 0.33, 0.67, 1].map((u, i) => {
    const hand = [lerp(sh[0] + 0.13, sh[0] + 0.56, u), lerp(sh[1] + 0.2, sh[1] + 0.12, u), lerp(0.2, 0.04, u)];
    return { t: r3(i / 3), ...stand, hand: R(hand), grip: 'neu', gripRoll: r3(lerp(41, 33, u)), elbow: [-0.4, 0.3, 1.2] };   // rope runs level through the fists
  });
  add('face-pull', 'Face Pull', 'Cable', {
    equipment: [{ type: 'cable', att: 'rope', stopper: 'out', pulley: [0.98, 1.6], tower: 1.08, top: 2.15 }],
    tempo: [1.3, 0.4, 1.0, 0.5], cam: [0.3, 1.25, 0], span: 1.5, keys,
  });
}

// ---------- Pad machines: legs set by angle (thigh angle, knee flex), the lever pivots at the knee ----------
// Foot stays square to the shin, so its pitch equals the shin angle (thigh - flex).
const legKey = (thigh, flex) => ({ fk: [r3(thigh), r3(flex)], foot: r3(thigh - flex), toeOut: 4 });
function seatedMachine(slug, name, flexes, side, curl) {
  // leg extension: seat back reclined a little, handles at the sides of the seat.
  // seated curl: deeper recline, a lap pad clamping the thighs with upright handles on it, roller behind the ankles.
  const hip = [0, 0.56], phi = curl ? -24 : -14;
  const keys = flexes.map((fl, i) => ({ t: r3(i / (flexes.length - 1)), hip, torso: phi, ankle: [0.45, 0.085, 0.12], ...legKey(90, fl), thumbC: true, elbow: curl ? [1, 0.3, 0.35] : [1, 0.4, 0.4] }));
  const a = ax(phi), f = frontV(phi);
  // back pad: behind the torso, tilted with it
  const back = [hip[0] - f[0] * 0.15 + a[0] * 0.34, hip[1] - f[1] * 0.15 + a[1] * 0.34, 0, 0.07, 0.66, 0.38, -phi, 'pad'];
  const SEAT = Number(process.env.SEAT ?? 0.1);   // seat pad centre below the hip joint (its top meets the backs of the thighs)
  const boxes = [[0.05, hip[1] - SEAT, 0, 0.5, 0.08, 0.4, 0, 'pad'], back];
  const SZ = -0.5;   // weight stack beside the seat (lifter's left)
  const rods = [
    [0.02, 0.03, 0, 0.02, hip[1] - 0.19, 0, 0.045, 'frame'], [-0.4, 0.03, 0, 0.78, 0.03, 0, 0.04, 'frame'],
    [-0.4, 0.03, 0.25, -0.4, 0.03, SZ - 0.12, 0.04, 'frame'], [0.78, 0.03, 0.25, 0.78, 0.03, SZ - 0.12, 0.04, 'frame'],
    // backrest strut
    [-0.1, hip[1] - 0.17, 0, hip[0] - f[0] * 0.19 + a[0] * 0.2, hip[1] - f[1] * 0.19 + a[1] * 0.2, 0, 0.035, 'frame'],
    // stack tower: two rails, top bar, cable to the lever cam
    [-0.25, 0.03, SZ, -0.25, 1.45, SZ, 0.03, 'frame'], [0.15, 0.03, SZ, 0.15, 1.45, SZ, 0.03, 'frame'], [-0.28, 1.45, SZ, 0.18, 1.45, SZ, 0.035, 'frame'],
    [-0.05, 1.38, SZ, 0.33, 1.38, SZ, 0.005, '#2f3440'], [0.33, 1.38, SZ, 0.42, hip[1] + 0.02, -0.26, 0.005, '#2f3440'],
    // lever pivot post from the base up to the knee, on the stack side
    [0.42, 0.03, -0.3, 0.42, hip[1] - 0.04, -0.3, 0.04, 'frame'],
  ];
  let handles, thighHold = null;
  if (curl) {
    // lap pad across the lower thighs, upright handles rising from its ends
    boxes.push([0.3, hip[1] + 0.13, 0, 0.13, 0.07, 0.46, 0, 'pad']);
    rods.push([0.3, hip[1] + 0.13, -0.24, 0.42, hip[1] - 0.04, -0.3, 0.03, 'frame']);
    handles = { type: 'handles', neu: true, at: [0.28, hip[1] + 0.27, 0.27, 0, 1, 0] };
    rods.push([0.28, hip[1] + 0.13, 0.27, 0.28, hip[1] + 0.2, 0.27, 0.016, 'steel'], [0.28, hip[1] + 0.13, -0.27, 0.28, hip[1] + 0.2, -0.27, 0.016, 'steel'],
      [0.3, hip[1] + 0.13, 0.23, 0.28, hip[1] + 0.13, 0.27, 0.02, 'frame'], [0.3, hip[1] + 0.13, -0.23, 0.28, hip[1] + 0.13, -0.27, 0.02, 'frame']);
  } else {
    handles = { type: 'handles', neu: true, at: [0.12, hip[1] - 0.08, 0.27, 1, 0, 0] };
    // hold-down pad across the lower thighs (between mid-quad and knee), on an arm from the lever post
    const TP = Number(process.env.TPY ?? 0.125);
    thighHold = { type: 'thighHold', gap: 0.012, x: 0.3, y: hip[1] + TP, size: [0.11, 0.08, 0.46], hip, post: [0.42, -0.3], postY: hip[1] - 0.04 };
    rods.push([0.05, hip[1] - 0.12, 0.27, 0.05, hip[1] - 0.12, -0.27, 0.03, 'frame']);
  }
  add(slug, name, 'Machine', {
    equipment: [{ type: 'parts', seat: true, boxes, rods }, ...(thighHold ? [thighHold] : []), { type: 'lever', side, z: 0.24, one: true, stack: { x: -0.05, z: SZ, top: 1.38 } }, handles],
    tempo: [1.6, 0.3, 1.1, 0.5], cam: [0.2, 0.62, 0], span: 1.35, keys,
  });
}
// leg extension: concentric = straightening (u = 0 straight, u = 1 knees at 90)
seatedMachine('leg-extensions', 'Leg Extensions', [6, 35, 65, 92], 'front', false);
// seated curl: concentric = curling under (u = 0 curled, u = 1 legs out in front)
seatedMachine('seated-hamstring-curl', 'Seated Hamstring Curl', [112, 75, 40, 10], 'back', true);

// ---------- Lying hamstring curl: face down on an angled bench (hips high, chest sloping down), roller on the lower calves ----------
{
  const hip = [0, 0.72], phi = 103, a = ax(phi), f = frontV(phi);   // f points down (prone)
  const flexes = [118, 80, 42, 6];
  const keys = flexes.map((fl, i) => ({ t: r3(i / 3), hip, torso: phi, ankle: [-0.8, 0.72, 0.12], ...legKey(-90, fl), head: [32, 0], thumbC: true, elbow: [Number(process.env.LEX ?? 0.6), -0.8, Number(process.env.LEZ ?? 0.0)] }));
  const chest = add3([hip.concat(0), 1], [a.concat(0), 0.36], [f.concat(0), 0.155]);
  const SZ = -0.55;
  const boxes = [
    [chest[0], chest[1], 0, 0.66, 0.07, 0.34, 90 - phi, 'pad'],          // chest pad, sloping down to the head end
    [-0.18, hip[1] - 0.135, 0, 0.5, 0.07, 0.34, 0, 'pad'],                 // thigh pad, level
  ];
  const lowEnd = add3([chest, 1], [a.concat(0), 0.3], [f.concat(0), 0.05]);
  const rods = [
    [-0.55, 0.03, 0, 0.85, 0.03, 0, 0.04, 'frame'], [-0.3, 0.03, 0.22, -0.3, 0.03, SZ - 0.12, 0.04, 'frame'], [0.6, 0.03, 0.22, 0.6, 0.03, SZ - 0.12, 0.04, 'frame'],
    [-0.25, 0.03, 0, -0.25, hip[1] - 0.17, 0, 0.045, 'frame'], [lowEnd[0], 0.03, 0, lowEnd[0], lowEnd[1] - 0.03, 0, 0.045, 'frame'],
    [-0.25, hip[1] - 0.17, 0, lowEnd[0], lowEnd[1] - 0.03, 0, 0.035, 'frame'],
    // stack tower and cable to the lever cam at the knee
    [-0.25, 0.03, SZ, -0.25, 1.4, SZ, 0.03, 'frame'], [0.15, 0.03, SZ, 0.15, 1.4, SZ, 0.03, 'frame'], [-0.28, 1.4, SZ, 0.18, 1.4, SZ, 0.035, 'frame'],
    [-0.05, 1.33, SZ, -0.4, 1.33, SZ, 0.005, '#2f3440'], [-0.4, 1.33, SZ, -0.45, hip[1] - 0.05, -0.26, 0.005, '#2f3440'],
    // lever pivot post at the knee, stack side
    [-0.45, 0.03, -0.3, -0.45, hip[1] - 0.06, -0.3, 0.04, 'frame'],
    // handle frame under the front of the chest pad
    [lowEnd[0] - 0.1, lowEnd[1] - 0.005, 0.24, lowEnd[0] - 0.1, lowEnd[1] - 0.005, -0.24, 0.025, 'frame'], [lowEnd[0] - 0.1, lowEnd[1] - 0.005, 0.24, lowEnd[0] - 0.1, lowEnd[1] - 0.11, 0.2, 0.016, 'steel'], [lowEnd[0] - 0.1, lowEnd[1] - 0.005, -0.2, lowEnd[0] - 0.1, lowEnd[1] - 0.11, -0.2, 0.016, 'steel'],
  ];
  const hx = r3(lowEnd[0] - 0.1), hy = r3(lowEnd[1] - 0.07);
  add('lying-hamstring-curl', 'Lying Hamstring Curl', 'Machine', {
    equipment: [
      { type: 'parts', seat: true, boxes, rods },
      { type: 'lever', side: 'back', z: 0.24, one: true, up: 0.11, stack: { x: -0.05, z: SZ, top: 1.33 } },
      { type: 'handles', neu: true, hidden: true, at: [hx, hy, 0.2, 0, 1, 0] },
    ],
    tempo: [1.3, 0.3, 1.1, 0.5], cam: [0.0, 0.65, 0], span: 1.5, keys,
  });
}

// ---------- Floor: a straight body pivoting on the toes ----------
// Body line from the ankles at `lift` degrees above the floor; hips a straight leg's length up the line.
function floorBody(ank, lift, legD = 0.865) {
  const L = rad(lift), dir = [Math.cos(L), Math.sin(L)];
  const hip = [ank[0] + dir[0] * legD, ank[1] + dir[1] * legD];
  const phi = 90 - lift;
  return { hip: R(hip), phi, sh: shoulder(hip, phi) };
}
const KS = Number(process.env.KS ?? 20), KF = Number(process.env.KF ?? -35);   // knee pushup: shins tilt up, feet point down so the toes rest on the floor
const FLOOR_ANK = Number(process.env.FA ?? 0.135);   // ankle height with the toes bent flat on the floor
const TOES = { foot: -72, toeOut: 4, kneePole: [0, -1, 0] };
// the ball of each foot pinned where the author's foot puts it, so every body's own foot length rests its toes on the floor
{ const fa = rad(-72), d = [Math.cos(fa), Math.sin(fa)], n = [-Math.sin(fa), Math.cos(fa)];
  TOES.ballPin = R([-0.95 + d[0] * 0.135 + n[0] * -0.065, Number(process.env.TPY ?? -0.004), 0.13]); }

// Pushups: hands a little wider than the shoulders, elbows tucked about 45 degrees, chest to a few cm off the floor.
{
  const ank = [-0.95, FLOOR_ANK, 0.13];
  const TOP = Number(process.env.PU_TOP ?? 21), top = floorBody(ank, TOP), handX = top.sh[0] + 0.02;
  const keys = [0, 0.33, 0.67, 1].map((u, i) => {
    const B_ = floorBody(ank, lerp(TOP, 5.5, u));
    return { t: r3(i / 3), hip: B_.hip, torso: r3(B_.phi), ankle: ank, ...TOES, line: true, hand: [handX, 0.012, 0.25], contact: true,
      flat: [0, -1, 0, 1, 0, 0.1], elbow: [1, 0.25, 0.75] };
  });
  add('pushups', 'Pushups', 'Bodyweight', { equipment: [], tempo: [1.4, 0.2, 1.0, 0.4], cam: [-0.25, 0.35, 0], span: 1.6, keys });
}

// Plank: forearms on the floor with the elbows under the shoulders, body in one straight line (held; a slow breath).
{
  const ank = [-0.95, FLOOR_ANK, 0.13];
  const keys = [0, 1].map((u) => {
    const B_ = floorBody(ank, Number(process.env.PLL ?? 9.8) - 0.5 * u);
    // elbows under the shoulders, forearms angled in so the fists meet near the centre line, pinky edge on the floor
    return { t: u, hip: B_.hip, torso: r3(B_.phi), ankle: ank, ...TOES, line: true, hand: [r3(B_.sh[0] + 0.27), 0.045, 0.06], contact: true,
      flat: [-0.35, 0.2, -0.92, 0.92, 0, -0.38], fist: true, elbow: [0, -1, 0.3] };
  });
  add('plank', 'Plank', 'Bodyweight', { equipment: [], tempo: [2.2, 0.6, 2.2, 0.6], cam: [-0.25, 0.3, 0], span: 1.6, keys });
}

// ---------- Batch 2 variants (added after round 1 feedback) ----------
hipThrust('barbell-hip-thrust', 'Barbell Hip Thrust', 'Barbell', 'bar');
hipThrust('smith-machine-hip-thrust', 'Smith Machine Hip Thrust', 'Machine', 'smith');

// ==================== Batch 3: cable attachments, pushup and lunge families ====================

// ---------- Triceps pushdown variants (same station as the bar/rope versions) ----------
function pushdown(slug, name, att, opts) {
  const hip = standHip(0.0, 0.86), phi = 8, sh = shoulder(hip, phi);
  const stand = { hip, torso: phi, ankle: STANCE, toeOut: STANCE_TOE };
  const thetas = opts.thetas || [6, 22, 40, 59, 78];
  const keys = thetas.map((th, i) => {
    const E = [sh[0] + 0.02, sh[1] - M.upperArm * 0.98], t = rad(180 - th), q = i / (thetas.length - 1);
    const L = M.forearm + (opts.reach ?? 0.06), p = [E[0] + Math.sin(t) * L, E[1] + Math.cos(t) * L];
    const k = { t: r3(q), ...stand, elbow: [1, 0.35, 0.1], armRef: opts.armRef || [1, 1] };
    // V-bar: a rigid inverted V; the hands sit on its sloping arms, so the apex rides above them
    if (opts.vbar) return { ...k, bar: R([p[0], p[1] + opts.vbar.w * Math.tan(rad(opts.vbar.bend))]) };
    if (att === 'bar') return { ...k, bar: R(p), ...(opts.sup ? { grip: 'sup', thumbC: true } : {}) };
    return { ...k, hand: R([p[0], p[1], opts.z]), grip: 'neu' };
  });
  const cab = opts.vbar ? { att: 'bar', width: opts.vbar.w, barLen: opts.vbar.len, lat: { straight: 0.012, bend: opts.vbar.bend, ends: true } } : { att, width: opts.width, barLen: opts.barLen };
  add(slug, name, 'Cable', {
    equipment: [{ type: 'cable', ...cab, pulley: [0.46, 2.05], tower: 0.62, top: 2.15 }],
    tempo: [1.2, 0.4, 1.0, 0.5], cam: [0.1, 1.05, 0], span: 1.2, keys,
  });
}
pushdown('triceps-pushdown-v-bar-attachment', 'Triceps Pushdown (V-Bar)', 'vbar', { vbar: { w: 0.085, len: 0.15, bend: 38 }, reach: 0.06, thetas: [16, 37, 58, 79, 100], armRef: [1, -0.25] });   // stops about 4 cm short of straight down: the bar meets the thighs
pushdown('reverse-grip-triceps-pushdown', 'Reverse Grip Triceps Pushdown', 'bar', { sup: true, width: 0.14, barLen: 0.25, reach: 0.065, thetas: [18, 34, 50, 66, 82], armRef: [1, 0] });

// ---------- Pulldown variants (same seat and tower as the wide-grip pulldown) ----------
function pulldown(slug, name, o) {
  const hip = [0, 0.56], W = o.W, n = 6;
  const keys = Array.from({ length: n }, (_, i) => i / (n - 1)).map((u, i) => {
    const phi = lerp(o.lean[0], o.lean[1], u), sh = shoulder(hip, phi), f = frontV(phi);
    const reach = Math.sqrt((HANG - 0.01) ** 2 - (W - M.shoulderZ) ** 2);
    const PX = o.px ?? 0.26;
    const top = [sh[0] + PX, sh[1] + Math.sqrt(reach ** 2 - PX ** 2) * 0.985], bot = [sh[0] + f[0] * (o.chest ?? 0.17) + 0.01, sh[1] + (o.botY ?? 0.03)];
    const v = 1 - u, bar = [lerp(bot[0], top[0], Math.min(1, v * 2.2) ** 0.7), lerp(bot[1], top[1], v)];
    const k = { t: r3(i / (n - 1)), hip, torso: r3(phi), ankle: [0.46, 0.085, 0.15], toeOut: 10, kneePole: [1, 0.6, 0.2], elbow: o.elbow };
    if (o.att === 'dhandle') return { ...k, bar: R([bar[0], bar[1] - 0.03]), armRef: [1, 0.3], thumbC: true };
    return { ...k, bar: R(bar), ...(o.sup ? { grip: 'sup', thumbC: true } : {}) };
  });
  keys.reverse().forEach((k, i) => { k.t = r3(i / (n - 1)); });
  add(slug, name, 'Cable', {
    equipment: [
      { type: 'parts', seat: true, boxes: [seatBox(hip), [0.33, hip[1] + 0.13, 0, 0.12, 0.08, 0.5, 0, 'pad']],
        rods: [[0.06, 0.03, 0, 0.06, hip[1] - 0.19, 0, 0.04, 'frame'], [0.33, hip[1] + 0.08, 0, 0.52, hip[1] + 0.08, 0, 0.03, 'frame'], [0.52, 0.03, 0, 0.52, hip[1] + 0.08, 0, 0.035, 'frame'], [-0.25, 0.03, 0, 0.75, 0.03, 0, 0.04, 'frame']] },
      { type: 'cable', att: o.att, width: W, barLen: o.barLen, ...(o.lat ? { lat: o.lat } : {}), pulley: [0.24, 2.32], tower: 0.8, top: 2.45 },
    ],
    tempo: [1.4, 0.3, 1.1, 0.5], cam: [0.1, 1.15, 0], span: 1.5, keys,
  });
}
pulldown('close-grip-front-lat-pulldown', 'Close-Grip Front Lat Pulldown', { att: 'bar', W: 0.15, barLen: 0.62, lat: { straight: 0.3, bend: 25 }, lean: [-20, -8], elbow: [1, 0.3, 0.6] });
pulldown('underhand-cable-pulldowns', 'Underhand Cable Pulldown', { att: 'bar', W: 0.21, barLen: 0.62, lat: { straight: 0.3, bend: 25 }, sup: true, lean: [-20, -8], elbow: [1, 0.15, 0.55] });
pulldown('v-bar-pulldown', 'V-Bar Pulldown', { att: 'dhandle', W: 0.065, lean: [-24, -8], chest: 0.2, botY: 0.0, elbow: [1, 0.1, 0.25] });

// ---------- Wide-grip seated cable row: straight bar, elbows flared ----------
{
  const hip = [0, 0.52], ank = [0.68, 0.3, 0.13];
  const keys = [0, 0.33, 0.67, 1].map((u, i) => {
    // upright torso (slight lean at the reach), bar pulled level to the lower chest with the elbows flared wide and high
    const phi = lerp(-4, 8, u), sh = shoulder(hip, phi);
    const bar = [lerp(sh[0] + 0.24, sh[0] + 0.55, u), lerp(sh[1] - 0.22, sh[1] - 0.2, u)];   // to the bottom of the ribcage
    return { t: r3(i / 3), hip, torso: r3(phi), ankle: ank, foot: 55, toeOut: 6, kneePole: [0.4, 1, 0.15], bar: R(bar), elbow: [0.1, 0.9, 1.4] };
  });
  add('wide-grip-seated-cable-row', 'Wide-Grip Seated Cable Row', 'Cable', {
    equipment: [
      { type: 'parts', seat: true, boxes: [[0.1, 0.4, 0, 1.0, 0.08, 0.32, 0, 'pad'], [0.805, 0.3, 0, 0.04, 0.38, 0.5, -35, 'frame']],
        rods: [[-0.3, 0.03, 0, 1.15, 0.03, 0, 0.04, 'frame'], [-0.25, 0.03, 0, -0.25, 0.36, 0, 0.035, 'frame'], [0.45, 0.03, 0, 0.45, 0.36, 0, 0.035, 'frame'], [0.8, 0.03, 0, 0.8, 0.2, 0, 0.035, 'frame']] },
      { type: 'cable', att: 'bar', width: 0.225, barLen: 0.4, lat: { straight: 0.24, bend: 30, dir: 'back' }, pulley: [1.0, 0.77], tower: 1.15, top: 1.9 },
    ],
    tempo: [1.4, 0.3, 1.0, 0.5], cam: [0.3, 0.7, 0], span: 1.5, keys,
  });
}

// ---------- Cable curls from the low pulley: elbows pinned, facing the tower ----------
function cableCurl(slug, name, att) {
  const hip = standHip(0.0, 0.855), phi = 2, sh = shoulder(hip, phi);
  const stand = { hip, torso: phi, ankle: STANCE, toeOut: STANCE_TOE };
  const thetas = [138, 112, 86, 62, 40, 20];
  const keys = thetas.map((th, i) => {
    const k = { t: r3(i / (thetas.length - 1)), ...stand, elbow: [1, 0.35, 0.1] };
    const elF = 0.04;   // elbows pinned at the sides for the whole curl
    if (att === 'bar') { const g = curlGrip(sh, th, 0.18, elF); return { ...k, bar: [g[0], g[1]], grip: 'sup', thumbC: true }; }
    // rope: hands close together, starting in front of the thighs (the rope pulls them forward and in)
    const g = curlGrip(sh, Math.max(th, 50), r3(lerp(0.06, 0.08, th / 140)), elF + 0.04, true);
    return { ...k, hand: g, grip: 'neu', thumbC: true };
  });
  add(slug, name, 'Cable', {
    equipment: [{ type: 'cable', att, width: 0.18, barLen: 0.25, stopper: 'thumb', pulley: [0.6, 0.12], tower: 0.75, top: 2.15 }],
    tempo: [1.5, 0.2, 1.0, 0.4], cam: [0.15, 1.0, 0], span: 1.15, keys,
  });
}
cableCurl('standing-biceps-cable-curl', 'Standing Biceps Cable Curl', 'bar');
cableCurl('cable-hammer-curls-rope-attachment', 'Cable Hammer Curls (Rope)', 'rope');

// ---------- Straight-arm pulldown: hips back, arms straight, the bar sweeps from eye level to the thighs ----------
function straightArm(slug, name, att) {
  // deep hip hinge (torso ~45 deg), soft knees; arms reach up and forward toward the high pulley, then sweep down to the thighs
  const hip = standHip(-0.17, 0.8), phi = 45, sh = shoulder(hip, phi);
  const stand = { hip, torso: phi, ankle: STANCE, toeOut: STANCE_TOE, kneePole: [1, 0.3, 0.1] };
  const angs = [-4, 26, 56, 86, 116];   // arm angle forward from straight down (world): at the thighs -> reaching up toward the pulley
  const keys = angs.map((a_, i) => {
    const t = rad(a_), L = HANG * 0.985, q = i / (angs.length - 1);
    const p = [sh[0] + Math.sin(t) * L, sh[1] - Math.cos(t) * L];
    const k = { t: r3(q), ...stand, elbow: [-0.4, 0.2, 1], armRef: [0.3, -1, 0] };   // straight arms: crease faces up and in throughout
    if (att === 'bar') return { ...k, bar: R(p) };
    return { ...k, hand: R([p[0], p[1], lerp(0.17, 0.08, q)]), grip: 'neu', neuRef: 'frontUp', thumbC: true };
  });
  add(slug, name, 'Cable', {
    equipment: [{ type: 'cable', att, width: 0.2, barLen: 0.32, pulley: [1.1, 1.95], tower: 1.2, top: 2.2 }],
    tempo: [1.3, 0.4, 1.0, 0.5], cam: [0.25, 1.1, 0], span: 1.5, keys,
  });
}
straightArm('straight-arm-pulldown', 'Straight-Arm Pulldown', 'bar');
straightArm('rope-straight-arm-pulldown', 'Rope Straight-Arm Pulldown', 'rope');

// ---------- Pushup family: a straight body pivoting on the toes (or knees), hands on the floor or a bench ----------
function pushVariant(slug, name, o) {
  const ank = [-0.95, FLOOR_ANK, 0.13], handY = o.handY ?? 0;
  const pivot = o.knees ? [-0.5, Number(process.env.KPY ?? 0.08), 0.1] : null;
  const base = (lift) => {
    const P = pivot || ank, legD = o.knees ? M.thigh : 0.865;
    return floorBody([P[0], P[1], P[2]], lift, legD);
  };
  // lift (body angle off the floor) that puts the shoulders a given height above the hands
  const liftFor = (dy) => { let lo = 0, hi = 70; for (let it = 0; it < 40; it++) { const m = (lo + hi) / 2; if (base(m).sh[1] - handY < dy) lo = m; else hi = m; } return (lo + hi) / 2; };
  const std = floorBody(ank, 21), stdLow = floorBody(ank, 5.5);
  const topL = liftFor(std.sh[1] - 0.0), lowL = liftFor(stdLow.sh[1] + (o.lowAdd ?? 0));
  const handX = base(topL).sh[0] + (o.handFwd ?? 0.02);
  const keys = [0, 0.33, 0.67, 1].map((u, i) => {
    const L = lerp(topL, lowL, u), B_ = base(L);
    const k = { t: r3(i / 3), hip: B_.hip, torso: r3(B_.phi), ankle: ank, ...TOES, line: true, hand: [r3(handX), r3(handY + 0.012), o.handZ], contact: true,
      flat: [0, -1, 0, 1, 0, o.fingerIn ?? 0.1], elbow: o.elbow };
    if (o.knees) {
      // thighs in line with the body, shins resting on the floor behind the knees, feet relaxed
      const th = -(90 - L);
      return { ...k, pivot: pivot, ankle: undefined, ballPin: undefined, fk: [r3(th), r3(L + KS)], foot: r3(th - (L + KS) - KF), toeOut: 4, kneePole: undefined };
    }
    return k;
  });
  keys.forEach((k) => Object.keys(k).forEach((q) => k[q] === undefined && delete k[q]));
  const eq = o.bench ? [{ type: 'parts', ...benchParts(handX + 0.1, 0, 1.15, handY, true) }] : [];
  add(slug, name, 'Bodyweight', { equipment: eq, tempo: [1.4, 0.2, 1.0, 0.4], cam: [-0.25, 0.4, 0], span: 1.6, keys });
}
pushVariant('knee-push-up', 'Knee Push-Up', { knees: true, handZ: 0.25, elbow: [1, 0.25, 0.75] });
pushVariant('incline-push-up', 'Incline Push-Up', { bench: true, handY: 0.44, handZ: 0.24, elbow: [1, 0.25, 0.75], lowAdd: Number(process.env.LA ?? 0.08) });
pushVariant('push-up-wide', 'Push-Up Wide', { handZ: 0.36, elbow: [1, 0.15, 1.2], fingerIn: 0.25, lowAdd: 0.01 });
pushVariant('push-ups-close-triceps-position', 'Push-Ups (Close Triceps Position)', { handZ: 0.11, elbow: [1, 0.5, 0.1], fingerIn: -0.05, lowAdd: 0.02 });

// ---------- Lunge family: front foot flat, rear foot up on the ball, dumbbells hanging ----------
// Ankle position for a foot standing on the ball of the foot at ballX with pitch fa (negative = heel up).
const toeAnkle = (ballX, fa, z) => { const d = [Math.cos(rad(fa)), Math.sin(rad(fa))], n = [-Math.sin(rad(fa)), Math.cos(rad(fa))];
  return R([ballX - d[0] * 0.135 + n[0] * 0.075, 0.0 - d[1] * 0.135 + n[1] * 0.075 + 0.01, z]); };
const FRONT = [0.42, 0.085, 0.13], REAR_BALL = -0.36;
// split-squat pose: front shin angle s, front thigh angle th (from vertical) -> hip, torso, hands
function lungePose(u, front) {
  const s_ = rad(lerp(-12, 6, u)), kn = [front[0] + M.shin * Math.sin(s_), front[1] + M.shin * Math.cos(s_)];
  const th = rad(lerp(28, 86, u)), hip = [kn[0] - M.thigh * Math.sin(th), kn[1] + M.thigh * Math.cos(th)];
  const phi = lerp(4, 12, u), sh = shoulder(hip, phi);
  return { hip, phi, hand: [sh[0], sh[1] - HANG * 0.985, lerp(0.275, 0.325, u)] };
}
function lungeKey(t, hip, phi, hand, lAnk, rAnk, lFoot, rFoot, plant) {
  return { t: r3(t), ...(plant ? { plant } : {}), hip: R(hip), torso: r3(phi), ankle: { l: R(lAnk), r: R(rAnk) }, foot: [r3(lFoot), r3(rFoot)], toeOut: [4, 8],
    kneePole: { l: [1, -0.4, 0], r: [1, 0.2, 0.15] }, hand: R(hand), grip: 'neu', neuRef: 'front', elbow: [1, 0.2, 0.15] };
}
// Split squat: feet stay put, straight down and up
{
  const keys = [0, 0.33, 0.67, 1].map((u, i) => {
    const P = lungePose(u, FRONT), fa = lerp(-38, -55, u);
    return { ...lungeKey(i / 3, P.hip, P.phi, P.hand, toeAnkle(REAR_BALL, fa, -0.12), FRONT, fa, 0), ballPin: { l: [REAR_BALL, 0, -0.12] } };   /* the rear ball stays put on every foot length */
  });
  add('split-squat-with-dumbbells', 'Split Squat with Dumbbells', 'Dumbbell', { equipment: [{ type: 'dumbbells' }], tempo: [1.5, 0.3, 1.1, 0.5], cam: [0, 0.85, 0], span: 1.45, keys });
}
// Stepping lunges: start standing on one foot's spot, step out, sink, and step back (the reverse half replays it)
function stepLunge(slug, name, forward) {
  const keys = [];
  const P1 = lungePose(0.35, FRONT), Pb = lungePose(1, FRONT);
  if (forward) {
    // rear (left) foot stays; the right foot steps forward from beside it
    const lHome = toeAnkle(REAR_BALL, 0, -0.12), home = [lHome[0], 0.085, 0.13], st0 = standHip(0.02, 0.865), stand = [st0[0] + home[0], st0[1]], sh0 = shoulder(stand, 2);
    const hand0 = [sh0[0], sh0[1] - HANG * 0.985, 0.27];
    keys.push(lungeKey(0, stand, 2, hand0, lHome, home, 0, 0, 'l'));
    keys.push(lungeKey(0.23, [stand[0] + 0.12, stand[1] - 0.03], 3, [hand0[0] + 0.12, hand0[1] - 0.03, 0.28], toeAnkle(REAR_BALL, -18, -0.12), [0.05, 0.21, 0.13], -18, 8, 'l'));
    keys.push(lungeKey(0.47, P1.hip, P1.phi, P1.hand, toeAnkle(REAR_BALL, -38, -0.12), FRONT, -38, 0, 'l'));
    keys.push(lungeKey(0.74, lungePose(0.55, FRONT).hip, lungePose(0.55, FRONT).phi, lungePose(0.55, FRONT).hand, toeAnkle(REAR_BALL, -47, -0.12), FRONT, -47, 0, 'l'));
    keys.push(lungeKey(1, Pb.hip, Pb.phi, Pb.hand, toeAnkle(REAR_BALL, -55, -0.12), FRONT, -55, 0, 'l'));
  } else {
    // front (right) foot stays; the left foot steps back from beside it
    const st0 = standHip(-0.02, 0.865), stand = [st0[0] + FRONT[0], st0[1]], sh0 = shoulder(stand, 2);
    const hand0 = [sh0[0], sh0[1] - HANG * 0.985, 0.27];
    keys.push(lungeKey(0, stand, 2, hand0, [FRONT[0], 0.085, -0.12], FRONT, 0, 0, 'r'));
    keys.push(lungeKey(0.22, [stand[0] - 0.08, stand[1] - 0.04], 5, [hand0[0] - 0.08, hand0[1] - 0.04, 0.28], [0.02, 0.2, -0.12], FRONT, -18, 0, 'r'));
    keys.push(lungeKey(0.42, P1.hip, P1.phi, P1.hand, toeAnkle(REAR_BALL, -38, -0.12), FRONT, -38, 0, 'r'));
    keys.push(lungeKey(0.72, lungePose(0.55, FRONT).hip, lungePose(0.55, FRONT).phi, lungePose(0.55, FRONT).hand, toeAnkle(REAR_BALL, -47, -0.12), FRONT, -47, 0, 'r'));
    keys.push(lungeKey(1, Pb.hip, Pb.phi, Pb.hand, toeAnkle(REAR_BALL, -55, -0.12), FRONT, -55, 0, 'r'));
  }
  // the rear foot rolls up onto its ball while the ball stays put on every body's own foot length
  if (forward) for (const k of keys) k.ballPin = { l: [REAR_BALL, 0, -0.12] };
  add(slug, name, 'Dumbbell', { equipment: [{ type: 'dumbbells' }], tempo: [1.8, 0.3, 1.5, 0.5], cam: [0, 0.9, 0], span: 1.6, keys: evenKeys(keys, 41) });   /* a planted foot stays planted */
}
stepLunge('dumbbell-lunges', 'Dumbbell Lunges', true);
stepLunge('dumbbell-rear-lunge', 'Dumbbell Rear Lunge', false);

// ==================== Batch 4 ====================
const unit = (v) => { const n = Math.hypot(...v); return v.map((x) => x / n); };
const dot3 = (p, q) => p[0] * q[0] + p[1] * q[1] + p[2] * q[2];
// elbow key from a world direction of the upper arm (shoulder -> elbow), in the torso frame the engine uses
const elbowKey = (v, phi) => { const a = [...ax(phi), 0], b = [-frontV(phi)[0], -frontV(phi)[1], 0]; return R([-dot3(v, a), dot3(v, b), v[2]]); };

// ---------- Dumbbell flyes: lying on a flat bench, arms open wide in an arc with soft elbows ----------
{
  const sh = shoulder(LIE.hip, LIE.torso), L = Number(process.env.FL ?? 0.56);
  const angs = [-6, 20, 45, 66, 80];   // arm angle out from straight up (top -> bottom)
  const keys = angs.map((a_, i) => {
    const a = rad(a_), hand = [sh[0] + 0.03, sh[1] + L * Math.cos(a), M.shoulderZ + L * Math.sin(a) - 0.02];
    return { t: r3(i / (angs.length - 1)), ...LIE, hand: R(hand), grip: 'neu', neuRef: process.env.FREF ?? 'ax', elbow: [0.25, 0.9, 1] };
  });
  add('dumbbell-flyes', 'Dumbbell Flyes', 'Dumbbell', {
    equipment: [{ type: 'bench', x: -0.2, top: 0.44 }, { type: 'dumbbells' }],
    tempo: [1.8, 0.3, 1.2, 0.5], cam: [-0.1, 0.7, 0], span: 1.4, keys,
  });
}

// ---------- Bent over two-dumbbell row: hips back, torso ~60 degrees forward, palms in (handles front to back), dumbbells rowed to the waist ----------
{
  const RA = [0, 0.085, 0.17], phi = Number(process.env.BR_PHI ?? 60), GZ = 0.22;
  const low = pullPose(phi, 0.79, 0.13, GZ, DB_CLEAR, RA);
  const a = ax(phi), f = frontV(phi);
  // top: beside the waist, just in front of the hip crease, elbows driven up past the back
  const top = [low.hip[0] + a[0] * 0.16 + f[0] * 0.07, low.hip[1] + a[1] * 0.16 + f[1] * 0.07];
  const k = (t, h, z, el) => ({ t, hip: low.hip, torso: phi, ankle: RA, toeOut: 8, kneePole: [1, 0.1, 0.12], hand: R([h[0], h[1], z]), grip: 'neu', neuRef: 'ax', thumbC: true, elbow: el, head: [-8, 0] });
  const mid = (w) => [lerp(top[0], low.grip[0], w) + f[0] * 0.03 * Math.sin(Math.PI * w), lerp(top[1], low.grip[1], w) + f[1] * 0.03 * Math.sin(Math.PI * w)];
  add('bent-over-two-dumbbell-row', 'Bent Over Two-Dumbbell Row', 'Dumbbell', {
    equipment: [{ type: 'dumbbells' }], tempo: [1.4, 0.3, 1.0, 0.5], cam: [0, 0.8, 0], span: 1.0,
    keys: [k(0, top, 0.25, [0.45, 1, 0.55]), k(0.33, mid(0.33), 0.245, [0.6, 1, 0.5]), k(0.67, mid(0.67), 0.235, [0.8, 0.8, 0.4]), k(1, low.grip, GZ, [1, 0.5, 0.3])],
  });
}

// ---------- Reverse flyes: hinged forward, arms raised out to the sides with soft elbows ----------
{
  const RA = [0, 0.085, 0.17], phi = 62;
  const P = pullPose(phi, 0.83, 0.13, 0.2, DB_CLEAR, RA), sh = shoulder(P.hip, phi), L = 0.56;
  const angs = [78, 55, 30, 8];   // arm angle out from straight down (top -> bottom)
  const keys = angs.map((a_, i) => {
    const a = rad(a_);
    return { t: r3(i / (angs.length - 1)), hip: P.hip, torso: phi, ankle: RA, toeOut: 8, hand: R([sh[0] + 0.02, sh[1] - L * Math.cos(a), M.shoulderZ + L * Math.sin(a) - 0.05]),
      grip: 'neu', neuRef: process.env.RREF ?? 'ax', elbow: [0.1, 0.5, 1] };
  });
  add('reverse-flyes', 'Reverse Flyes', 'Dumbbell', {
    equipment: [{ type: 'dumbbells' }], tempo: [1.4, 0.3, 1.0, 0.5], cam: [0, 0.9, 0], span: 1.2, keys,
  });
}

// ---------- Tricep kickback: hinged forward, upper arms held along the torso, forearms extend straight back ----------
{
  const RA = [0, 0.085, 0.17], phi = 60;
  const P = pullPose(phi, 0.83, 0.12, 0.2, DB_CLEAR, RA), sh = shoulder(P.hip, phi), a = ax(phi), f = frontV(phi);
  // elbow beside the ribs, upper arm parallel to the torso (pointing at the hips, a touch up)
  const E = [sh[0] - a[0] * M.upperArm * 0.97 - f[0] * 0.03, sh[1] - a[1] * M.upperArm * 0.97 - f[1] * 0.03];
  const thetas = [0, 30, 60, 90];   // forearm angle down from the straight-back line (extended -> hanging)
  const back = [-a[0], -a[1]];       // along the upper arm, toward the hips
  const keys = thetas.map((th, i) => {
    const t = rad(th), d = [back[0] * Math.cos(t), back[1] * Math.cos(t) - Math.sin(t)];
    const n = Math.hypot(...d), Lf = M.forearm + 0.072;
    return { t: r3(i / 3), hip: P.hip, torso: phi, ankle: RA, toeOut: 8, hand: R([E[0] + d[0] / n * Lf, E[1] + d[1] / n * Lf, 0.34]), grip: 'neu', elbow: [0.7, 1, 0.35], armRef: [1, 0] };
  });
  add('tricep-dumbbell-kickback', 'Tricep Dumbbell Kickback', 'Dumbbell', {
    equipment: [{ type: 'dumbbells' }], tempo: [1.2, 0.4, 1.0, 0.4], cam: [0, 0.85, 0], span: 1.1, keys,
  });
}

// ---------- Alternate hammer curl: one arm curls while the other lowers ----------
{
  const hip = standHip(0.0, 0.855), phi = 3, sh = shoulder(hip, phi);
  const stand = { hip, torso: phi, ankle: STANCE, toeOut: STANCE_TOE };
  const thetas = [148, 120, 92, 64, 36, 8];
  const g = (th) => curlGrip(sh, th, 0.23, 0.03 + 0.07 * Math.max(0, (th - 90) / 58), true);
  const keys = thetas.map((th, i) => {
    const r = g(th), l = g(thetas[thetas.length - 1 - i]);
    return { t: r3(i / (thetas.length - 1)), ...stand, hand: { l: [l[0], l[1], -l[2]], r }, grip: 'neu', elbow: [1, 0.35, 0.1] };
  });
  add('alternate-hammer-curl', 'Alternate Hammer Curl', 'Dumbbell', { equipment: [{ type: 'dumbbells' }], tempo: [1.3, 0.2, 1.3, 0.2], cam: [0, 1.0, 0], span: 0.95, keys });
}

// ---------- Standing dumbbell calf raise: balls of the feet on a step, dumbbells hanging at the sides ----------
{
  const Bx = 0.1;
  const keys = [0, 0.5, 1].map((u, i) => {
    const fa = lerp(-28, 14, u), d = [Math.cos(rad(fa)), Math.sin(rad(fa))], n = [-Math.sin(rad(fa)), Math.cos(rad(fa))];
    const ball = [Bx, 0.08];
    const ank = [ball[0] - d[0] * 0.135 + n[0] * 0.075, ball[1] - d[1] * 0.135 + n[1] * 0.075];
    const hip = [ank[0] - 0.01, ank[1] + 0.865], sh = shoulder(hip, 2);
    return { t: i / 2, hip: R(hip), torso: 2, ankle: R([ank[0], ank[1], 0.14]), foot: r3(fa), toeOut: 6, hand: R([sh[0] + 0.01, sh[1] - HANG * 0.985, 0.25]), grip: 'neu', neuRef: 'front', elbow: [1, 0.2, 0.15] };
  });
  add('standing-dumbbell-calf-raise', 'Standing Dumbbell Calf Raise', 'Dumbbell', {
    equipment: [{ type: 'parts', boxes: [[Bx + 0.1, 0.04, 0, 0.24, 0.08, 0.7, 0, 'block']] }, { type: 'dumbbells' }],
    tempo: [1.2, 0.5, 1.0, 0.6], cam: [0, 0.9, 0], span: 1.2, keys,
  });
}

// ---------- Overhead rope extension (high pulley): facing away from a high pulley in a split stance, torso leaning
// well forward, upper arms forward beside the head; the forearms extend from behind the head to straight ahead ----------
{
  const front = [0.42, 0.085, 0.13], rear = [-0.32, 0.085, -0.12];
  const hip = [0.02, 0.8], phi = Number(process.env.OHL ?? 56), sh = shoulder(hip, phi);
  // upper arm: a little above the line of the torso, so the elbows sit by the ears
  const ua = unit(ax(phi - Number(process.env.OHU ?? -12))), E = [sh[0] + ua[0] * M.upperArm, sh[1] + ua[1] * M.upperArm];
  const thetas = [3, 45, 90, 130];   // forearm bent back from the line of the upper arm (extended -> behind the head)
  const keys = thetas.map((th, i) => {
    const t = rad(th), Lf = M.forearm + 0.07, dir = [ua[0] * Math.cos(t) - ua[1] * Math.sin(t), ua[0] * Math.sin(t) + ua[1] * Math.cos(t)];
    return { t: r3(i / 3), hip, torso: phi, ankle: { l: rear, r: front }, foot: [0, 0], toeOut: [6, 8], kneePole: { l: [1, 0.1, -0.1], r: [1, 0.2, 0.15] },
      hand: R([E[0] + dir[0] * Lf, E[1] + dir[1] * Lf, r3(lerp(0.07, 0.09, i / 3))]), grip: 'neu', neuRef: 'palmIn', thumbC: true, elbow: [-1, -0.8, 0.2], head: [-12, 0] };
  });
  add('triceps-overhead-extension-with-rope', 'Triceps Overhead Extension with Rope', 'Cable', {
    equipment: [{ type: 'cable', att: 'rope', stopper: 'away', pulley: [-0.62, 2.05], tower: -0.78, top: 2.15 }],
    tempo: [1.3, 0.3, 1.0, 0.5], cam: [0.2, 1.1, 0], span: 2.15, keys,
  });
}

// ---------- Upright barbell row: overhand grip a bit outside the shoulders so the wrists stay straight (hands hang
// straight down from the forearms), bar pulled up close to the body to the lower chest, elbows up and out above the wrists ----------
{
  const hip = standHip(0.0, 0.86), phi = 3, sh = shoulder(hip, phi), W = Number(process.env.URW ?? 0.3);
  const reach = Math.sqrt(HANG * HANG - (W - M.shoulderZ) ** 2) * 0.99;
  const ys = [sh[1] - Number(process.env.URT ?? 0.24), sh[1] - 0.31, sh[1] - 0.44, sh[1] - reach];   // top (lower chest) -> hanging at the thighs
  const keys = ys.map((y, i) => ({ t: r3(i / 3), hip, torso: phi, ankle: STANCE, toeOut: STANCE_TOE, bar: R([sh[0] + 0.07, y]), air: 0.012,
    elbow: [r3(lerp(-0.5, 0.8, i / 3)), [0.45, Number(process.env.URB ?? 0.08), -0.12, 0.25][i], Number(process.env.URE ?? 0.3)] }));
  add('upright-barbell-row', 'Upright Barbell Row', 'Barbell', { equipment: [{ type: 'barbell', width: W, plates: [0.13], plateZ: 0.5 }], tempo: [1.3, 0.3, 1.0, 0.5], cam: [0, 1.0, 0], span: 1.0, keys });
}

// ---------- Barbell shrug: bar hanging at the thighs on straight arms, shoulders lift toward the ears ----------
{
  const hip = standHip(0.0, 0.86), phi = 3, sh = shoulder(hip, phi), W = 0.24;
  const reach = Math.sqrt(HANG * HANG - (W - M.shoulderZ) ** 2) * 0.99;
  const keys = [0, 0.5, 1].map((u, i) => {
    const up = lerp(0.055, 0, u);
    return { t: i / 2, hip, torso: phi, ankle: STANCE, toeOut: STANCE_TOE, shrug: r3(up), bar: R([sh[0] + 0.035, sh[1] + up - reach]), elbow: [1, 0.2, 0.3] };
  });
  add('barbell-shrug', 'Barbell Shrug', 'Barbell', { equipment: [{ type: 'barbell', width: W }], tempo: [1.0, 0.2, 0.9, 0.8], cam: [0, 1.0, 0], span: 1.0, keys });
}

// ---------- Single leg glute bridge: on the back, one foot planted, the other leg straight in line with the thigh ----------
{
  const SHY = 0.09;   // shoulder joint height lying on the floor
  const keys = [0, 0.33, 0.67, 1].map((u, i) => {
    const phi = lerp(Number(process.env.GB0 ?? -116), -94, u), a = ax(phi), f = frontV(phi);
    const shX = -0.55, sh = [shX, SHY];
    const hip = [sh[0] - a[0] * (M.torso - 0.05) - f[0] * 0.035, sh[1] - a[1] * (M.torso - 0.05) - f[1] * 0.035];
    const ankR = [0.26, 0.085, 0.13];
    // left leg straight, along the line of the right thigh
    const knR = legKnee(hip, ankR), td0 = Math.atan2(knR[0] - hip[0], -(knR[1] - hip[1])), td = lerp(td0, rad(140), u);
    return { t: r3(i / 3), hip: R(hip), torso: r3(phi), anchor: 'shoulder', ankle: { l: [0.4, 0.3, -0.1], r: ankR }, fk: [r3(deg(td)), 2], fkSide: 'l', foot: [r3(deg(td) - 2 - 90 + 60), 0], toeOut: [0, 8],
      kneePole: { l: [1, 1, 0], r: [1, 0.8, 0.1] }, hand: [0.0, 0.012, 0.3], contact: true, flat: [0, -1, 0, 1, 0, 0.05], elbow: [0.2, -0.5, 1], head: [r3(lerp(-30, 0, u)), 0] };
  });
  add('single-leg-glute-bridge', 'Single Leg Glute Bridge', 'Bodyweight', { equipment: [], tempo: [1.3, 0.4, 1.0, 0.6], cam: [-0.15, 0.3, 0], span: 1.5, keys });
}

// ---------- Dumbbell step ups: right foot on a box, step up to stand on it, step back down ----------
{
  const BOX = 0.42, fr = [0.32, BOX + 0.085, 0.13];
  const leftHome = [-0.08, 0.085, -0.12], leftTop = [0.32, BOX + 0.085, -0.12];
  const ctrl = [
    // [hip x, hip y, torso, left ankle, left pitch]
    [-0.02, 0.84, 14, [-0.14, 0.16, -0.12], -32],
    [0.12, 1.0, 12, [-0.12, 0.33, -0.12], -24],
    [0.26, 1.22, 7, [0.1, 0.64, -0.12], 4],
    [0.32, BOX + 0.085 + 0.865, 3, leftTop, 0],
  ];
  const keys = ctrl.map(([hx, hy, phi, la, lp], i) => {
    const hip = [hx, hy], sh = shoulder(hip, phi);
    return { t: r3(i / 3), plant: 'r', hip: R(hip), torso: phi, ankle: { l: R(la), r: fr }, foot: [lp, 0], toeOut: [6, 6],
      kneePole: { l: [1, 0.2, -0.1], r: [1, 0.2, 0.15] }, hand: R([sh[0] + 0.01, sh[1] - HANG * 0.985, 0.31]), grip: 'neu', neuRef: 'front', elbow: [1, 0.2, 0.15] };
  });
  keys.reverse().forEach((k, i) => { k.t = r3(i / 3); });   // u = 0 standing on the box (the top), u = 1 back on the floor
  add('dumbbell-step-ups', 'Dumbbell Step Ups', 'Dumbbell', {
    equipment: [{ type: 'parts', boxes: [[0.47, BOX / 2, 0, 0.5, BOX, 0.6, 0, '#9aa2ad']] }, { type: 'dumbbells' }],
    tempo: [1.5, 0.3, 1.4, 0.5], cam: [0.15, 1.1, 0], span: 1.95, keys,
  });
}

// ---------- Pull-up bar: hanging from a fixed bar; other bodies hang their own arm's length below it ----------
const BAR_Y = 2.3;
const pullFrame = (x) => ({ type: 'parts', rods: [[x, 0.03, -0.62, x, BAR_Y + 0.04, -0.62, 0.035, 'frame'], [x, 0.03, 0.62, x, BAR_Y + 0.04, 0.62, 0.035, 'frame'],
  [x - 0.35, 0.03, -0.62, x + 0.35, 0.03, -0.62, 0.04, 'frame'], [x - 0.35, 0.03, 0.62, x + 0.35, 0.03, 0.62, 0.04, 'frame']] });
function hang(slug, name, o) {
  const W = o.W, bar = [0, BAR_Y], reach = Math.sqrt((HANG - 0.01) ** 2 - (W - M.shoulderZ) ** 2);
  const keys = [0, 0.25, 0.5, 0.75, 1].map((u, i) => {
    // u = 0 at the top (chin over the bar), 1 at the bottom (arms straight)
    const phi = lerp(o.lean[0], o.lean[1], u), a = ax(phi), f = frontV(phi);
    const sh = [lerp(bar[0] - o.topBack, bar[0] - 0.02, u), lerp(bar[1] - o.topDrop, bar[1] - reach * 0.985, u ** 0.85)];
    const hip = [sh[0] - a[0] * (M.torso - 0.05) - f[0] * 0.035, sh[1] - a[1] * (M.torso - 0.05) - f[1] * 0.035];
    // knees bent about 90 degrees, feet back, ankles crossed (left over right)
    const ank = [hip[0] - 0.36, hip[1] - 0.66];
    return { t: r3(i / 4), anchor: 'hands', hip: R(hip), torso: r3(phi), ankle: { l: [ank[0] - 0.1, ank[1] + 0.06, 0.03], r: [ank[0] + 0.07, ank[1], -0.02] }, foot: -30, toeOut: 0,
      kneePole: { l: [1, -0.25, -0.05], r: [1, -0.25, 0.05] }, bar, elbow: o.elbow(u), ...(o.sup ? { grip: 'sup', thumbC: true } : {}), ...(o.wristExt != null ? { wristExt: o.wristExt } : {}), head: [r3(lerp(Number(process.env.PHD ?? 12), 0, u)), 0] };
  });
  add(slug, name, 'Bodyweight', { equipment: [pullFrame(0), { type: 'barbell', plain: true, len: 0.6, width: W, fixed: true }], tempo: [1.6, 0.3, 1.2, 0.5], cam: [0, 1.5, 0], span: 1.6, keys });
}
hang('pullups', 'Pullups', { wristExt: Number(process.env.PUW ?? 0), W: Number(process.env.PUWD ?? 0.35), lean: [-24, -8], topBack: 0.24, topDrop: 0.13, elbow: (u) => [r3(lerp(0.3, -0.4, u)), 0.15, Number(process.env.PUZ ?? 1)] });
hang('chin-up', 'Chin-Up', { W: 0.19, lean: [-22, -8], topBack: 0.22, topDrop: 0.14, sup: true, elbow: (u) => [r3(lerp(0.6, -0.4, u)), Number(process.env.CUY ?? -0.4), Number(process.env.CUZ ?? 0.2)] });

// ---------- Hanging leg raise: hanging still, straight legs raised to level ----------
{
  const W = 0.24, bar = [0, BAR_Y], reach = Math.sqrt((HANG - 0.01) ** 2 - (W - M.shoulderZ) ** 2);
  const keys = [0, 0.33, 0.67, 1].map((u, i) => {
    const phi = lerp(Number(process.env.HLT ?? -30), -3, u), a = ax(phi), f = frontV(phi), sh = [bar[0] + lerp(-0.06, -0.01, u), bar[1] - reach * 0.985];
    const hip = [sh[0] - a[0] * (M.torso - 0.05) - f[0] * 0.035, sh[1] - a[1] * (M.torso - 0.05) - f[1] * 0.035];
    return { t: r3(i / 3), anchor: 'hands', hip: R(hip), torso: r3(phi), ankle: [hip[0] + 0.5, hip[1] - 0.6, 0.12], fk: [r3(lerp(Number(process.env.HLL ?? 108), 6, u)), 3], foot: r3(lerp(Number(process.env.HLL ?? 108), 6, u) - 32), toeOut: 0, bar, elbow: [0.2, 0.2, 0.8] };
  });
  add('hanging-leg-raise', 'Hanging Leg Raise', 'Bodyweight', { equipment: [pullFrame(0), { type: 'barbell', plain: true, len: 0.6, width: W, fixed: true }], tempo: [1.4, 0.3, 1.1, 0.5], cam: [0, 1.4, 0], span: 1.6, keys });
}

// ---------- Dips: supported on parallel bars, body lowers until the upper arms are about level ----------
const DIP_Y = 1.42;
// Dip station (like a vertical knee raise / dip tower): back pad and step pads behind, parallel handles reaching forward.
function dipStation(HZ) {
  const X0 = -0.6, rods = [], boxes = [];
  for (const sd of [-1, 1]) {
    const z = sd * HZ;
    rods.push([X0 + 0.02, DIP_Y, z, 0.32, DIP_Y, z, 0.016, 'steel']);                      // handle (the hand closes round 16 mm)
    rods.push([X0 - 0.06, 0.04, z, X0, DIP_Y, z, 0.035, 'frame']);                           // rear upright (slight lean)
    rods.push([X0 - 0.3, 0.04, sd * (HZ + 0.06), X0, DIP_Y - 0.25, z, 0.032, 'frame']);   // rear brace (stays behind the body)
    rods.push([X0 - 0.32, 0.035, sd * (HZ + 0.06), X0 + 0.45, 0.035, sd * (HZ + 0.06), 0.035, 'frame']);   // base rail
    rods.push([X0, DIP_Y, z, X0, DIP_Y + 0.3, sd * 0.16, 0.03, 'frame']);                    // up to the back pad
    boxes.push([X0 + 0.06, 0.52, sd * 0.13, 0.2, 0.03, 0.12, 0, '#2f3440']);                // step pads
    rods.push([X0, 0.52, sd * 0.07, X0, 0.52, sd * HZ, 0.02, 'frame']);
    boxes.push([X0 + 0.45, 0.02, sd * (HZ + 0.06), 0.09, 0.04, 0.12, 0, '#2f3440']);         // rubber feet
    boxes.push([X0 - 0.32, 0.02, sd * (HZ + 0.06), 0.09, 0.04, 0.12, 0, '#2f3440']);
  }
  rods.push([X0 - 0.32, 0.035, -(HZ + 0.06), X0 - 0.32, 0.035, HZ + 0.06, 0.035, 'frame']);
  rods.push([X0, DIP_Y - 0.4, -HZ, X0, DIP_Y - 0.4, HZ, 0.03, 'frame']);
  boxes.push([X0 - 0.01, DIP_Y + 0.27, 0, 0.06, 0.22, 0.3, 0, 'pad']);                        // back pad
  return { type: 'parts', rods, boxes };
}
function dip(slug, name, o) {
  const HZ = 0.27, hand = [0.0, DIP_Y + 0.017, HZ];
  const NK = o.nk ?? 4;
  const keys = Array.from({ length: NK }, (_, i) => i / (NK - 1)).map((u, i) => {
    // u = 0 at the top (arms straight, shoulders over the hands), 1 at the bottom (forearms vertical, elbows back,
    // shoulders lowered in front of the elbows)
    const e = u * u * (3 - 2 * u), phi = lerp(o.lean[0], o.lean[1], e), a = ax(phi), f = frontV(phi);
    const sh = [hand[0] + lerp(o.top ?? Number(process.env.DT0 ?? 0.15), o.fwd, e), hand[1] + lerp(o.topH ?? 0.52, o.low, e)];
    const hip = [sh[0] - a[0] * (M.torso - 0.05) - f[0] * 0.035, sh[1] - a[1] * (M.torso - 0.05) - f[1] * 0.035];
    // knees bent about 90 degrees, feet back and side by side (not crossed)
    const ank = [hip[0] + o.feet[0], hip[1] + o.feet[1]];
    // foot hangs relaxed, a little past square to the shin
    const kn = legKnee(hip, [ank[0], ank[1], 0.075]), sh_ = deg(Math.atan2(ank[0] - kn[0], kn[1] - ank[1]));
    const footP = r3(Number(process.env.DFS ?? 1) * sh_ + Number(process.env.DFO ?? -12));
    return { t: r3(i / (NK - 1)), anchor: 'hands', hip: R(hip), torso: r3(phi), ankle: { l: [ank[0], ank[1], -0.075], r: [ank[0], ank[1], 0.075] }, foot: footP, toeOut: 0,
      kneePole: { l: [1, -0.3, -0.02], r: [1, -0.3, 0.02] }, hand, grip: 'neu', thumbC: true, elbow: [0, 1, o.flare], ...(o.foreVert ? { foreVert: r3(e) } : {}), ...(o.wristExt != null ? { wristExt: o.wristExt } : {}) };
  });
  add(slug, name, 'Bodyweight', {
    equipment: [dipStation(HZ), { type: 'handles', neu: true, hidden: true, at: [hand[0], hand[1] - 0.017, HZ, 1, 0, 0] }],
    tempo: [1.6, 0.3, 1.1, 0.5], cam: [0, 1.2, 0], span: 1.9, keys,
  });
}
// chest: more forward lean, shoulders further in front of the hands, elbows a touch wider; triceps: upright, elbows tucked
dip('dips-chest-version', 'Dips - Chest Version', { lean: [8, 34], fwd: Number(process.env.DCF ?? 0.25), low: Number(process.env.DCL ?? 0.2), flare: Number(process.env.DFL ?? 0.15), feet: [-0.42, -0.42], foot: 30 });
dip('dips-triceps-version', 'Dips - Triceps Version', { nk: Number(process.env.DNK ?? 9), topH: Number(process.env.DTH ?? 0.57), foreVert: true, wristExt: Number(process.env.DTW ?? 0), lean: [2, Number(process.env.TL ?? 14)], top: 0.0, fwd: Number(process.env.DTF ?? 0.27), low: Number(process.env.DTL ?? 0.2), flare: Number(process.env.DTFL ?? 0.5), feet: [-0.16, -0.64], foot: 10 });   // arms straight over the hands at the top, forearms upright at the bottom (wrists straight)

// ---------- Inverted row: body straight under a bar at hip height, heels on the floor, chest pulled to the bar ----------
{
  const W = 0.27, bar = [0, 1.0];
  const reach = Math.sqrt((HANG - 0.01) ** 2 - (W - M.shoulderZ) ** 2), BL = M.torso - 0.05 + (M.thigh + M.shin) * 0.995;
  // The heels stay planted: the straight body pivots about them. The shoulder lies where a circle round the heel
  // (body length) meets a circle round the bar (shoulder-to-bar distance, short at the top, a full arm at the bottom).
  const HY = 0.058, shB = [bar[0] - 0.01, bar[1] - reach * 0.985];
  // at the top the bar sits between chin and chest: the shoulder a few cm past the bar toward the feet, a chest's depth below it
  const shT = [bar[0] + Number(process.env.IRX ?? 0.13), bar[1] - Number(process.env.IRT ?? 0.165)], heelX = r3(shT[0] + Math.sqrt(BL * BL - (shT[1] - HY) ** 2) - Number(process.env.IRH ?? 0.3));
  const circ = (c1, r1, c2, r2) => { const dx = c2[0] - c1[0], dy = c2[1] - c1[1], D = Math.hypot(dx, dy), a = (r1 * r1 - r2 * r2 + D * D) / (2 * D), h = Math.sqrt(Math.max(r1 * r1 - a * a, 0));
    const mx = c1[0] + a * dx / D, my = c1[1] + a * dy / D; const p1 = [mx + h * dy / D, my - h * dx / D], p2 = [mx - h * dy / D, my + h * dx / D]; const cr = (q) => dx * (q[1] - c1[1]) - dy * (q[0] - c1[0]); return cr(p1) < cr(p2) ? p1 : p2; };
  const keys = [0, 0.33, 0.67, 1].map((u, i) => {
    const dB = lerp(Math.hypot(shT[0] - bar[0], shT[1] - bar[1]), reach * 0.985, u);
    const sh = circ(bar, dB, [heelX, HY], BL);
    const L = Math.asin((sh[1] - HY) / BL), dir = [Math.cos(L), -Math.sin(L)];   // shoulder -> heel (ankle joint above the heel's contact)
    const phi = -(90 - deg(L)), f = frontV(phi);
    const hip = [sh[0] + dir[0] * (M.torso - 0.05) - f[0] * 0.035, sh[1] + dir[1] * (M.torso - 0.05) - f[1] * 0.035];
    const heel = [sh[0] + dir[0] * BL, HY, 0.13];
    return { t: r3(i / 3), anchor: 'hands', heelFloor: true, heelY: Number(process.env.IRY ?? 0.1), heelX, hip: R(hip), torso: r3(phi), ankle: R(heel), foot: r3(90 - deg(L) - 20), toeOut: 6, kneePole: [0, 1, 0], bar, elbow: JSON.parse(process.env.IRE ?? '[0.6, 0.4, 0.4]'), wristExt: Number(process.env.IRW ?? 0) };
  });
  add('inverted-row', 'Inverted Row', 'Bodyweight', {
    // Smith machine (the shared Smith frame): the bar is hooked on its rails at hip height
    equipment: [
      { type: 'barbell', plain: true, len: 0.68, width: W, fixed: true, smith: { x: 0, top: 2.1 } }],
    tempo: [1.4, 0.3, 1.0, 0.5], cam: [0.3, 0.6, 0], span: 1.6, keys,
  });
}

// ---------- Preacher curl: seated, upper arms resting on a sloped pad, curl bar swings up ----------
{
  const hip = [0, 0.6], phi = 5, sh = shoulder(hip, phi), AA = rad(50);
  const d = [Math.sin(AA), -Math.cos(AA)], E = [sh[0] + d[0] * M.upperArm * 0.98, sh[1] + d[1] * M.upperArm * 0.98];
  const nrm = [-Math.cos(AA), -Math.sin(AA)];   // under the upper arm
  const betas = [88, 57, 27, 0, -28];   // forearm direction above horizontal (top -> bottom); stops before the bar reaches the face
  const keys = betas.map((b, i) => {
    const t = rad(b), L = M.forearm + 0.07;
    return { t: r3(i / (betas.length - 1)), hip, torso: phi, ankle: [0.38, 0.085, 0.16], toeOut: 10, kneePole: [1, 0.5, 0.2], bar: R([E[0] + Math.cos(t) * L, E[1] + Math.sin(t) * L]), air: 0.01, grip: 'sup', thumbC: true, elbow: JSON.parse(process.env.PCE ?? '[1, -0.3, 0]'), ...(process.env.PCA ? { armRef: JSON.parse(process.env.PCA) } : {}) };
  });
  // pad starts just past the armpit and runs under the whole upper arm, clear of the chest
  const mid = [sh[0] + d[0] * Number(process.env.PPD ?? 0.36) + nrm[0] * Number(process.env.PPN ?? 0.11), sh[1] + d[1] * Number(process.env.PPD ?? 0.36) + nrm[1] * Number(process.env.PPN ?? 0.11)];   // (Alan 10 Dec) further down the arm and a little lower: it was in the chest and the triceps were in it
  add('preacher-curl', 'Preacher Curl', 'Barbell', {
    equipment: [
      { type: 'parts', seat: true, shFit: { phi, boxes: [1], rods: [[1, 'b']] }, boxes: [[hip[0] + 0.04, hip[1] - 0.145, 0, 0.36, 0.08, 0.36, 0, 'pad'], [mid[0], mid[1], 0, 0.22, 0.065, 0.5, deg(Math.atan2(d[1], d[0])), 'pad']],
        rods: [[hip[0] + 0.04, 0.03, 0, hip[0] + 0.04, hip[1] - 0.19, 0, 0.04, 'frame'], [mid[0] + 0.12, 0.03, 0, mid[0] + nrm[0] * 0.075 + d[0] * 0.03, mid[1] + nrm[1] * 0.075 + d[1] * 0.03, 0, 0.028, 'frame'], [hip[0] - 0.25, 0.03, 0, mid[0] + 0.3, 0.03, 0, 0.04, 'frame'],
        // cross feet at both ends of the base (a T at the back, another under the pad) so it can't tip
        [hip[0] - 0.25, 0.03, -0.3, hip[0] - 0.25, 0.03, 0.3, 0.04, 'frame']] },
      { type: 'barbell', ez: true, width: 0.18, len: 0.62, plates: [0.12, 0.1], plateZ: 0.45 },
    ],
    tempo: [1.6, 0.3, 1.0, 0.4], cam: [0.2, 0.9, 0], span: 1.2, keys,
  });
}

// ---------- Back extension (45 degree bench): hips on the pad, heels under the roller, torso hinges down and up ----------
{
  const hip = [0.0, 1.0], legDir = [-Math.SQRT1_2, -Math.SQRT1_2], ank = [hip[0] + legDir[0] * 0.86, hip[1] + legDir[1] * 0.86];
  const phis = [45, 75, 105, 135];   // torso: in line with the legs (top) -> hanging toward the floor
  const keys = phis.map((p_, i) => {
    const a = ax(p_), f = frontV(p_), sh = shoulder(hip, p_);
    // hands crossed flat on the chest
    const hand = [sh[0] + f[0] * 0.13 - a[0] * 0.09, sh[1] + f[1] * 0.13 - a[1] * 0.09, 0.07];
    return { t: r3(i / 3), hip, torso: p_, ankle: [ank[0], ank[1], 0.12], foot: -45, toeOut: 4, kneePole: [Math.SQRT1_2, -Math.SQRT1_2, 0], hand: R(hand), flat: R([-f[0], -f[1], 0, -a[0] * 0.3, -a[1] * 0.3, -1]), elbow: [0.4, -0.2, 1], head: [-10, 0] };
  });
  // pad under the front of the upper thighs, its top edge just below the hip crease so the torso folds over it
  const fP = frontV(45), PF = Number(process.env.HEP ?? 0.135), pc = [hip[0] + fP[0] * PF + legDir[0] * 0.25, hip[1] + fP[1] * PF + legDir[1] * 0.25];
  const roll = [ank[0] - fP[0] * 0.075 + legDir[0] * -0.04, ank[1] - fP[1] * 0.075 + legDir[1] * -0.04];
  const plate = [ank[0] + Number(process.env.HPX ?? -0.025), ank[1] - Number(process.env.HPY ?? 0.118)];   // flat foot platform under the soles
  add('hyperextensions-back-extensions', 'Back Hyperextension', 'Machine', {
    equipment: [{ type: 'parts', seat: true,
      boxes: [[plate[0], plate[1], 0, 0.3, 0.03, 0.4, Number(process.env.HPA ?? -50), 'frame']],
      rods: [[roll[0], roll[1], -0.16, roll[0], roll[1], 0.16, 0.04, 'pad'], [pc[0] - 0.05, pc[1] - 0.06, 0, roll[0] + 0.05, 0.03, 0, 0.04, 'frame'],
        [roll[0], roll[1], 0, roll[0] - 0.1, 0.03, 0, 0.035, 'frame'], [roll[0] - 0.25, 0.03, 0, pc[0] + 0.3, 0.03, 0, 0.04, 'frame']] },
      { type: 'padFit', c: [hip[0] + legDir[0] * 0.25, hip[1] + legDir[1] * 0.25], n: [fP[0], fP[1]], h: -0.05, gap: -0.005, size: [0.28, 0.07, 0.42], rot: 45 }],
    tempo: [1.4, 0.3, 1.1, 0.5], cam: [0.0, 0.8, 0], span: 1.5, keys,
  });
}

// ---------- Ab crunch machine (shoulder pad style): seated, handles beside the head on pads resting on the shoulders,
// shins hooked behind a low roller, torso curls forward pulling the pads down ----------
{
  const hip = [0, 0.56], ANK = [0.27, 0.1, 0.11];
  const keys = [0, 0.33, 0.67, 1].map((u, i) => {
    const e = u * u * (3 - 2 * u), phi = lerp(-6, 34, e), a = ax(phi), f = frontV(phi), sh = shoulder(hip, phi);
    // hands up beside the ears holding the handles
    const hand = [sh[0] + a[0] * 0.2 + f[0] * 0.02, sh[1] + a[1] * 0.2 + f[1] * 0.02, 0.17];
    return { t: r3(i / 3), hip, torso: r3(phi), ankle: ANK, foot: 12, toeOut: 6, kneePole: [1, 0.5, 0.15], hand: R(hand), grip: 'neu', neuRef: 'palmIn', thumbC: true,
      elbow: [0.3, -1, 0.5], head: [r3(lerp(0, 26, e)), 0] };
  });
  // the arms pivot on hubs level with the hip joint, so the handles (fixed to the curling torso) stay on a circle round
  // the hub and the arms keep their length
  const P = [hip[0], hip[1]], BZ = 0.36;
  const shroud = '#c3c8cf';
  add('ab-crunch-machine', 'Ab Crunch Machine', 'Machine', {
    equipment: [
      { type: 'parts', seat: true,
        boxes: [[0.03, hip[1] - 0.145, 0, 0.42, 0.08, 0.4, 0, 'pad'], [-0.2, hip[1] + 0.12, 0, 0.07, 0.34, 0.34, 4, 'pad'],
          [-0.5, 0.82, 0, 0.18, 1.6, 0.74, 0, shroud], [-0.08, 0.02, 0, 0.54, 0.04, 0.5, 0, shroud]],
        rods: [[0.03, 0.04, 0, 0.03, hip[1] - 0.19, 0, 0.05, shroud], [0.36, 0.04, 0, 0.36, 0.15, 0, 0.035, shroud],
          [0.37, 0.16, -0.2, 0.37, 0.16, 0.2, 0.048, 'pad'], [-0.4, hip[1] + 0.12, 0, -0.24, hip[1] + 0.12, 0, 0.035, shroud],
          [-0.42, P[1], -BZ, P[0], P[1], -BZ, 0.045, shroud], [-0.42, P[1], BZ, P[0], P[1], BZ, 0.045, shroud]] },
      { type: 'leverArms', pivot: [P[0], P[1], BZ], hl: 0.06, rigid: false, shPads: [-0.04, -0.12, 0.2] },
    ],
    tempo: [1.2, 0.4, 1.0, 0.5], cam: [0.0, 0.9, 0], span: 1.5, keys,
  });
}

// ---------- Butterfly (pec deck): seated upright, arms swing in front of the chest on vertical handles ----------
{
  const hip = [0, 0.56], phi = -6, sh = shoulder(hip, phi);
  const gams = [4, 28, 52, 76];   // arm angle out from straight ahead (together -> open)
  const keys = gams.map((g, i) => {
    const t = rad(g);
    return { t: r3(i / 3), hip, torso: phi, ankle: [0.4, 0.085, 0.18], toeOut: 12, kneePole: [1, 0.5, 0.25], hand: R([sh[0] + 0.5 * Math.cos(t), sh[1] - 0.03, 0.07 + 0.55 * Math.sin(t)]), grip: 'neu', neuRef: 'frontUp', thumbC: true, elbow: [0.3, 0.8, 1] };
  });
  const back = [hip[0] - 0.17, hip[1] + 0.33], UX = -0.42, TOP = 2.05, PY = sh[1] + 0.3, BZ = 0.42;
  const rods = [
    // base: two side rails with cross members and rubber feet
    [UX - 0.12, 0.03, -BZ, 0.5, 0.03, -BZ, 0.04, 'frame'], [UX - 0.12, 0.03, BZ, 0.5, 0.03, BZ, 0.04, 'frame'],
    [UX, 0.03, -BZ, UX, 0.03, BZ, 0.04, 'frame'], [0.04, 0.03, -BZ, 0.04, 0.03, BZ, 0.04, 'frame'],
    // seat post and backrest support
    [0.04, 0.03, 0, 0.04, hip[1] - 0.19, 0, 0.045, 'frame'], [UX, back[1] - 0.15, 0, back[0] - 0.04, back[1] - 0.15, 0, 0.035, 'frame'], [UX, hip[1] - 0.17, 0, 0.04, hip[1] - 0.17, 0, 0.035, 'frame'],
    // rear uprights, top cross bar, beams forward to the pivot hubs, hub posts
    [UX, 0.03, -BZ, UX, TOP, -BZ, 0.045, 'frame'], [UX, 0.03, BZ, UX, TOP, BZ, 0.045, 'frame'], [UX, TOP, -BZ, UX, TOP, BZ, 0.045, 'frame'],
    [UX, TOP, -0.22, sh[0], TOP, -0.22, 0.04, 'frame'], [UX, TOP, 0.22, sh[0], TOP, 0.22, 0.04, 'frame'],
    [sh[0], TOP, -0.22, sh[0], PY, -0.22, 0.035, 'frame'], [sh[0], TOP, 0.22, sh[0], PY, 0.22, 0.035, 'frame'],
    [UX, 0.03, 0, UX, TOP, 0, 0.04, 'frame'],
    // stack housing: two posts beside the stack, tied into the top frame
    [UX - 0.34, 0.03, -0.17, UX - 0.34, TOP, -0.17, 0.035, 'frame'], [UX - 0.34, 0.03, 0.17, UX - 0.34, TOP, 0.17, 0.035, 'frame'],
    [UX - 0.34, TOP, -0.17, UX - 0.34, TOP, 0.17, 0.035, 'frame'], [UX - 0.34, TOP, 0, UX, TOP, 0, 0.035, 'frame'],
    // cable: over a pulley above the stack, forward under the top frame, then split to each arm's hub
    [UX - 0.2, TOP - 0.07, 0, sh[0] - 0.12, TOP - 0.07, 0, 0.005, '#2f3440'],
    [sh[0] - 0.12, TOP - 0.07, 0, sh[0], TOP - 0.07, -0.22, 0.005, '#2f3440'], [sh[0] - 0.12, TOP - 0.07, 0, sh[0], TOP - 0.07, 0.22, 0.005, '#2f3440'],
    [sh[0], TOP - 0.07, -0.22, sh[0], PY + 0.05, -0.22, 0.005, '#2f3440'], [sh[0], TOP - 0.07, 0.22, sh[0], PY + 0.05, 0.22, 0.005, '#2f3440'],
  ];
  // pulley wheels: a short fat rod reads as a wheel side-on
  rods.push([UX - 0.2, TOP - 0.07, -0.02, UX - 0.2, TOP - 0.07, 0.02, 0.05, 'steel'], [sh[0] - 0.12, TOP - 0.07, -0.02, sh[0] - 0.12, TOP - 0.07, 0.02, 0.04, 'steel']);
  const feet = [[UX - 0.12, -BZ], [UX - 0.12, BZ], [0.5, -BZ], [0.5, BZ]].map(([x, z]) => [x, 0.015, z, 0.08, 0.03, 0.08, 0, '#2f3440']);
  add('butterfly', 'Butterfly', 'Machine', {
    equipment: [
      { type: 'parts', seat: true, boxes: [[0.04, hip[1] - 0.145, 0, 0.42, 0.08, 0.4, 0, 'pad'], [back[0], back[1], 0, 0.07, 0.7, 0.36, 6, 'pad'], ...feet], rods },
      { type: 'leverArms', pivot: [sh[0], PY, 0.22], pivAxis: [0, 1, 0], hl: 0.09, drop: true, stack: { x: UX - 0.2, z: 0, top: TOP - 0.12, k: 0.3, noRoute: true } },
    ],
    tempo: [1.4, 0.3, 1.1, 0.5], cam: [0.1, 1.05, 0], span: 1.55, keys,
  });
}

// ---------- Leverage shoulder press: seated, palms facing in on handles beside the shoulders, pressed up on long levers
// pivoting behind the seat; plates load on horns on the levers ----------
{
  const hip = [0, 0.56], phi = -8, sh = shoulder(hip, phi), HZ = 0.3;
  const S = [sh[0] + 0.04, sh[1] + Number(process.env.SPB ?? 0.1)];
  const P = [S[0] - 1.0, S[1] + 0.02], R0 = Math.hypot(S[0] - P[0], S[1] - P[1]), A0 = Math.atan2(S[1] - P[1], S[0] - P[0]);
  const angs = [30, 20, 10, 0];   // lever angle above the start (top -> bottom)
  const keys = angs.map((g, i) => {
    const a = A0 + rad(g);
    return { t: r3(i / 3), hip, torso: phi, ankle: [0.36, 0.085, 0.2], toeOut: 12, kneePole: [1, 0.5, 0.25], hand: R([P[0] + R0 * Math.cos(a), P[1] + R0 * Math.sin(a), r3(lerp(0.27, HZ, i / 3))]), grip: 'neu', neuRef: 'palmIn', thumbC: true, elbow: [1, -0.15, 0.9] };
  });
  const back = [hip[0] - 0.17, hip[1] + 0.36], BZ = 0.38, sk = '#c3c8cf';
  const rods = [
    // seat post on a T base tied back to the rear frame
    [0.04, 0.03, 0, 0.04, hip[1] - 0.19, 0, 0.05, 'frame'], [0.04, 0.03, -0.3, 0.04, 0.03, 0.3, 0.04, 'frame'], [P[0], 0.03, 0, 0.04, 0.03, 0, 0.045, 'frame'],
    // backrest support
    [back[0] - 0.05, hip[1] - 0.17, 0, 0.04, hip[1] - 0.17, 0, 0.035, 'frame'], [back[0] - 0.05, hip[1] - 0.17, 0, back[0] - 0.08, back[1] + 0.3, 0, 0.035, 'frame'],
    // rear A-frame carrying the lever axle
    [P[0], 0.03, -BZ, P[0], 0.03, BZ, 0.045, 'frame'], [P[0] - 0.25, 0.03, -BZ, P[0] + 0.25, 0.03, -BZ, 0.04, 'frame'], [P[0] - 0.25, 0.03, BZ, P[0] + 0.25, 0.03, BZ, 0.04, 'frame'],
    [P[0], 0.03, -BZ, P[0], P[1], -BZ, 0.045, 'frame'], [P[0], 0.03, BZ, P[0], P[1], BZ, 0.045, 'frame'], [P[0], P[1], -BZ - 0.03, P[0], P[1], BZ + 0.03, 0.035, 'steel'],
    [P[0] - 0.25, 0.03, -BZ, P[0], P[1] - 0.45, -BZ, 0.03, 'frame'], [P[0] - 0.25, 0.03, BZ, P[0], P[1] - 0.45, BZ, 0.03, 'frame'],
  ];
  const boxes = [
    [0.04, hip[1] - 0.145, 0, 0.42, 0.08, 0.4, 0, 'pad'], [back[0], back[1], 0, 0.07, 0.72, 0.36, 8, 'pad'],
  ];   // plate-loaded (Alan 2026-12-03: "leverage" = round plates on horns on the levers; no weight stack)
  add('leverage-shoulder-press', 'Leverage Shoulder Press', 'Machine', {
    equipment: [
      { type: 'parts', seat: true, boxes, rods },
      { type: 'leverArms', pivot: [P[0], P[1], HZ], hl: 0.075, armR: 0.026, plates: { at: Number(process.env.LSPA ?? 0.45), r: [0.225] } },
      { type: 'parts', rods: [[P[0] + 0.05, P[1] + 0.03, -HZ, P[0] + 0.05, P[1] + 0.03, HZ, 0.03, 'frame']] },
    ],
    tempo: [1.6, 0.3, 1.1, 0.5], cam: [-0.2, 1.15, 0], span: 1.7, keys,
  });
}

// ---------- Seated machine row: chest on the pad, overhand handles on levers rising from a low pivot in front, elbows pulled back wide ----------
{
  const hip = [0, 0.56], phi = 2, sh = shoulder(hip, phi), f = frontV(phi), a = ax(phi), HZ = 0.24;
  const P = [sh[0] + 0.62, 0.3];   // lever pivot axle, on the low front frame
  const keys = [0, 0.33, 0.67, 1].map((u, i) => {
    // u = 0 pulled (hands beside the chest, elbows back and out), 1 = arms reaching forward at shoulder height
    // the handles ride on a circle round the lever axle (rigid levers): forward at shoulder height, pulled in to the lower chest
    const F = [sh[0] + 0.6, sh[1] - 0.04], R0 = Math.hypot(F[0] - P[0], F[1] - P[1]), A1 = Math.atan2(F[1] - P[1], F[0] - P[0]);
    const xP = sh[0] + 0.16;
    const ang = lerp(Math.acos((xP - P[0]) / R0), A1, u);
    const hand = [P[0] + R0 * Math.cos(ang), P[1] + R0 * Math.sin(ang), r3(lerp(0.27, HZ, u))];
    return { t: r3(i / 3), hip, torso: phi, ankle: [0.4, 0.17, 0.16], foot: 4, toeOut: 10, kneePole: [1, 0.5, 0.2], hand: R(hand), elbow: [r3(lerp(0.2, 0.6, u)), 0.6, 1.1] };
  });
  const UX = -0.44, BZ = 0.36, TOP = 1.78;
  // arched frame: a column of points along an n-shaped arch from (x0, 0) up and over to (x1, 0) at the top height
  const arch = (x0, x1, top, z, r) => {
    const pts = [], n = 8, mid = (x0 + x1) / 2, w = (x1 - x0) / 2;
    pts.push([x0, 0.03]); pts.push([x0, top - w]);
    for (let i = 0; i <= n; i++) { const t = Math.PI * (1 - i / n); pts.push([mid + w * Math.cos(t), top - w + w * Math.sin(t)]); }
    pts.push([x1, top - w]); pts.push([x1, 0.03]);
    const out = []; for (let i = 0; i < pts.length - 1; i++) out.push([pts[i][0], pts[i][1], z, pts[i + 1][0], pts[i + 1][1], z, r, 'frame']);
    return out;
  };
  const rods = [
    // rear: a tall arched frame on each side of the weight stack, behind the seat
    ...arch(UX - 0.2, UX + 0.04, TOP, -0.2, 0.04), ...arch(UX - 0.2, UX + 0.04, TOP, 0.2, 0.04),
    [UX + 0.04, TOP - 0.12, -0.2, UX + 0.04, TOP - 0.12, 0.2, 0.035, 'frame'], [UX - 0.2, 0.03, -0.2, UX - 0.2, 0.03, 0.2, 0.04, 'frame'],
    // base: a spine from the rear frame forward under the seat to the front frame, plus side feet
    [UX + 0.04, 0.035, 0, P[0] + 0.05, 0.035, 0, 0.045, 'frame'], [UX - 0.25, 0.035, -0.26, UX - 0.25, 0.035, 0.26, 0.04, 'frame'],
    [P[0] + 0.05, 0.035, -BZ, P[0] + 0.05, 0.035, BZ, 0.04, 'frame'],
    // seat post and seat arm from the rear frame
    [0.0, 0.035, 0, 0.0, hip[1] - 0.19, 0, 0.05, 'frame'], [UX + 0.04, hip[1] - 0.22, 0, 0.0, hip[1] - 0.22, 0, 0.035, 'frame'],
    // front: a low arched frame carrying the lever axle, on each side
    ...arch(P[0] - 0.07, P[0] + 0.17, 0.62, -BZ, 0.035), ...arch(P[0] - 0.07, P[0] + 0.17, 0.62, BZ, 0.035),
    [P[0], P[1], -BZ - 0.02, P[0], P[1], BZ + 0.02, 0.03, 'steel'],
    // footrest
    [0.4, 0.062, -0.22, 0.4, 0.062, 0.22, 0.025, 'steel'], [0.4, 0.062, 0, 0.4, 0.035, 0, 0.03, 'frame'],
  ];
  const feet = [[UX - 0.25, -0.26], [UX - 0.25, 0.26], [P[0] + 0.05, -BZ], [P[0] + 0.05, BZ]].map(([x, z]) => [x, 0.015, z, 0.09, 0.03, 0.09, 0, '#2f3440']);
  add('seated-machine-row', 'Seated Machine Row', 'Machine', {
    equipment: [
      { type: 'parts', seat: true, boxes: [[0.0, hip[1] - 0.145, 0, 0.4, 0.08, 0.4, 0, 'pad'], ...feet], rods },
      { type: 'chestPad', hip, phi, h: 0.33, ht: 0.32, w: 0.3 },
      { type: 'leverArms', pivot: [P[0], P[1], HZ + 0.02], hl: 0.08, mid: true, stack: { x: UX - 0.08, z: 0, top: TOP - 0.15, k: 0.45 } },
    ],
    tempo: [1.0, 0.3, 1.4, 0.5], cam: [0.15, 0.9, 0], span: 1.5, keys,
  });
}

// ---------- Hip abduction / adduction machine: seated, knees pressed apart or squeezed together against pads ----------
function hipMachine(slug, name, out) {
  const hip = [0, 0.56], phi = -18;
  // each leg swings as one rigid piece about a vertical axis through its hip joint (the machine's carriage turns with
  // it), so the pads, shin plates and footrests never change length
  // adductor: the two inner pads meet between the knees at about 9 degrees, so the legs close to there and no further
  // (at 0 each pad sat inside the other thigh)
  const ths = out ? [34, 22, 11, 0] : [9, 17, 26, 34];   // leg angle out from straight ahead (contracted -> stretched)
  const keys = ths.map((th, i) => { const t = rad(th), c = Math.cos(t), sn = Math.sin(t);
    return { t: r3(i / 3), hip, torso: phi, ankle: [r3(0.43 * c - 0.01 * sn), 0.27, r3(M.hipZ + 0.01 * c + 0.43 * sn)], foot: 20, toeOut: r3(4 + th), kneePole: [r3(0.6 * c), 1, r3(0.6 * sn + 0.04)],
      elbow: [1, 0.2, 0.3] }; });
  // backrest: its front face 10 cm behind the spine line, as on the adjustable bench (it sat 7 cm further forward, so the
  // whole back was inside the pad on both bodies)
  const back = [hip[0] - 0.238, hip[1] + 0.298], TX = 0.98, sk = '#c3c8cf', TOP = 1.45;
  add(slug, name, 'Machine', {
    equipment: [
      // (Alan 9 Dec: awkward wrist) the grips tilt up and forward, square to the forearm as it comes down to them (forearm
      // measured at 43 to 54 degrees below level on the two bodies), so the wrist stays straight. They were level.
      { type: 'handles', neu: true, at: [0.06, hip[1] - 0.06, 0.29, Number(process.env.HAX ?? 0.72), Number(process.env.HAY ?? 0.69), 0] },
      { type: 'parts', seat: true,
        boxes: [[0.04, hip[1] - 0.145, 0, 0.42, 0.08, 0.42, 0, 'pad'], [back[0], back[1], 0, 0.07, 0.66, 0.38, 18, 'pad'],
          // stack tower in front: side panels and a cap around the plates
          [TX, TOP / 2, -0.17, 0.3, TOP, 0.03, 0, sk], [TX, TOP / 2, 0.17, 0.3, TOP, 0.03, 0, sk], [TX, TOP + 0.05, 0, 0.32, 0.05, 0.37, 0, sk],
          [TX, 0.02, 0, 0.36, 0.04, 0.5, 0, sk], [-0.25, 0.02, 0, 0.12, 0.04, 0.6, 0, sk]],
        rods: [
          // base spine from the seat to the tower, seat post, backrest strut
          [-0.25, 0.04, 0, TX - 0.15, 0.04, 0, 0.045, sk], [0.04, 0.04, 0, 0.04, hip[1] - 0.19, 0, 0.05, sk],
          [-0.14, hip[1] - 0.17, 0, back[0] - 0.05, back[1] - 0.1, 0, 0.035, sk], [-0.25, 0.04, 0, -0.14, hip[1] - 0.17, 0, 0.035, sk],
          // handle stems, and the post carrying the pad pivots under the front of the seat
          // grip stubs: each meets its grip at the lower back end, below the fist (they ran into the middle of the grip, through the fingers)
          [r3(0.06 - 0.72 * 0.085), r3(hip[1] - 0.06 - 0.69 * 0.085), 0.29, 0.06, hip[1] - 0.17, 0.22, 0.02, sk], [r3(0.06 - 0.72 * 0.085), r3(hip[1] - 0.06 - 0.69 * 0.085), -0.29, 0.06, hip[1] - 0.17, -0.22, 0.02, sk],
          [0.0, 0.04, 0, 0.0, hip[1] - 0.27, 0, 0.045, sk], [0.0, hip[1] - 0.27, -0.12, 0.0, hip[1] - 0.27, 0.12, 0.04, sk]] },
      { type: 'thighPads', mode: out ? 'out' : 'in', hub: true, pivot: [0.0, hip[1] - 0.27, 0.1], r: 0.075, stack: { x: TX, z: 0, top: TOP - 0.04 } },
    ],
    tempo: [1.3, 0.3, 1.0, 0.5], cam: [0.3, 0.7, 0], span: 1.6, keys,
  });
}
hipMachine('thigh-abductor', 'Thigh Abductor', true);
hipMachine('thigh-adductor', 'Thigh Adductor', false);

// ==================== Batch 5 (picked by how often LiftCamp users log them) ====================
const B5_START = EX.length;
// ---------- Barbell full squat: same bar-over-midfoot solve as the squat, hips down below the knees ----------
{
  const keys = [], SQ = [0, 0.085, 0.17];
  for (const u of [0, 0.25, 0.5, 0.75, 1]) {
    const s_ = rad(lerp(5, 40, u)), th = rad(lerp(3, 116, u));
    const k = [M.shin * Math.sin(s_), ANKLE[1] + M.shin * Math.cos(s_)];
    const h = [k[0] - M.thigh * Math.sin(th), k[1] + M.thigh * Math.cos(th)];
    const bx = (p) => h[0] + (M.torso - 0.04) * Math.sin(p) - 0.06 * Math.cos(p);
    let lo = rad(-10), hi = rad(80);
    for (let i = 0; i < 40; i++) { const m = (lo + hi) / 2; bx(m) < 0.03 ? (lo = m) : (hi = m); }
    keys.push({ t: u, hip: R(h), torso: Math.round(deg((lo + hi) / 2) * 10) / 10, ankle: SQ, toeOut: 18, elbow: R([1.0, lerp(0.85, 0.95, u), lerp(0.9, 0.8, u)]), elbowW: 1, wristExt: 0 });
  }
  add('barbell-full-squat', 'Barbell Full Squat', 'Barbell', {
    equipment: [{ type: 'barbell', attach: 'back', offset: 0.06, width: 0.27 }],
    tempo: [1.8, 0.3, 1.3, 0.6], cam: [0, 0.72, 0], span: 0.95, keys,
  });
}
// ---------- Dumbbell squat: squat to parallel with dumbbells hanging at the sides, chest up ----------
{
  const keys = [], SQ = [0, 0.085, 0.17];
  for (const u of [0, 0.25, 0.5, 0.75, 1]) {
    const s_ = rad(lerp(5, 34, u)), th = rad(lerp(3, 92, u));
    const k = [M.shin * Math.sin(s_), ANKLE[1] + M.shin * Math.cos(s_)];
    const h = [k[0] - M.thigh * Math.sin(th), k[1] + M.thigh * Math.cos(th)];
    // shoulders (and the hanging dumbbells) over the middle of the feet
    const sx = (p) => h[0] + (M.torso - 0.05) * Math.sin(p) + 0.035 * Math.cos(p);
    let lo = rad(-10), hi = rad(80);
    for (let i = 0; i < 40; i++) { const m = (lo + hi) / 2; sx(m) < 0.05 ? (lo = m) : (hi = m); }
    const phi = deg((lo + hi) / 2), sh = shoulder(R(h), phi);
    keys.push({ t: u, hip: R(h), torso: r3(phi), ankle: SQ, toeOut: 10, kneePole: [1, 0.15, 0.08], hand: R([sh[0] + 0.01, sh[1] - HANG * 0.985, 0.34]), grip: 'neu', neuRef: 'front', elbow: [1, 0.2, 0.15] });
  }
  add('dumbbell-squat', 'Dumbbell Squat', 'Dumbbell', { equipment: [{ type: 'dumbbells' }], tempo: [1.6, 0.3, 1.2, 0.6], cam: [0, 0.75, 0], span: 1.0, keys });
}
// ---------- Good morning: bar on the upper back, soft knees, hips push back as the torso hinges toward level ----------
{
  const RA = [0, 0.085, 0.17];
  const keys = [0, 22, 44, 64, 78].map((phi, i) => {
    const P = pullPose(phi, lerp(0.872, 0.85, i / 4), lerp(0.04, 0.09, i / 4), 0.25, BAR_CLEAR, RA);
    return { t: r3(i / 4), hip: P.hip, torso: phi, ankle: RA, toeOut: 10, kneePole: [1, 0.1, 0.2], elbow: [1.0, 0.9, 0.85], elbowW: 1, wristExt: 0, head: [r3(lerp(0, 55, i / 4)), 0] };
  });
  add('good-morning', 'Good Morning', 'Barbell', {
    equipment: [{ type: 'barbell', attach: 'back', offset: 0.06, width: 0.27 }], tempo: [1.8, 0.3, 1.3, 0.5], cam: [0, 0.85, 0], span: 1.1, keys,
  });
}
// ---------- Seated barbell shoulder press: upright bench, bar from the collarbones to lockout over the head ----------
{
  const hip = [0.02, 0.58], phi = -5, sh = shoulder(hip, phi);
  const seat = { hip, torso: phi, ankle: [0.5, 0.085, 0.3], toeOut: SEAT_TOE, kneePole: [1, 0.2, 0.3] };
  const W = 0.3, lock = Math.sqrt((HANG - 0.005) ** 2 - (W - M.shoulderZ) ** 2);
  const k = (t, bar, head, elbow) => ({ t, ...seat, bar: R(bar), head, elbow });
  add('barbell-shoulder-press', 'Barbell Shoulder Press', 'Barbell', {
    equipment: [{ type: 'bench', incline: 85, hip }, { type: 'barbell', width: W }],
    tempo: [1.6, 0.3, 1.1, 0.5], cam: [0.05, 1.05, 0], span: 1.25,
    keys: [k(0, [sh[0] + 0.02, sh[1] + lock], [0, -0.015], [1, -0.3, 1.2]), k(0.3, [sh[0] + 0.07, sh[1] + 0.42], [12, 0.03], [1, -0.4, 1.2]),
      k(0.55, [sh[0] + 0.14, sh[1] + 0.27], [20, 0.06], [1, -0.5, 1.2]), k(0.78, [sh[0] + 0.15, sh[1] + 0.16], [16, 0.05], [1, -0.6, 1.2]),
      k(1, [sh[0] + 0.13, sh[1] + 0.09], [8, 0.03], [1, -0.6, 1.2])],
  });
}
// ---------- Seated side lateral raise: the standing raise, sitting tall on an upright bench ----------
{
  const hip = [0.02, 0.58], phi = -2, sh = shoulder(hip, phi);
  const AX = [...ax(phi), 0], FRONT = [...frontV(phi), 0], BACK = FRONT.map((x) => -x), LAT = [0, 0, 1], DOWN = AX.map((x) => -x);
  const norm = (v) => { const n = Math.hypot(...v); return v.map((x) => x / n); };
  const dot = (p, q) => p[0] * q[0] + p[1] * q[1] + p[2] * q[2];
  const seat = { hip, torso: phi, ankle: [0.5, 0.085, 0.3], toeOut: SEAT_TOE, kneePole: [1, 0.2, 0.3] };
  const raise = (t, elev) => {
    const e = rad(elev), u = add3([DOWN, Math.cos(e)], [LAT, Math.sin(e) * Math.cos(LAT_FWD)], [FRONT, Math.sin(e) * Math.sin(LAT_FWD)]);
    const f = norm(add3([u, Math.cos(rad(20))], [FRONT, Math.sin(rad(20))], [DOWN, 0.2 * Math.sin(e)]));
    const E = add3([sh, 1], [u, M.upperArm]), hand = add3([E, 1], [f, M.forearm + 0.07]);
    return { t, ...seat, hand: R(hand), elbow: R([-dot(u, AX), dot(u, BACK), dot(u, LAT)]), grip: 'neu', neuRef: 'front', gripRoll: latPour(elev) };
  };
  add('seated-side-lateral-raise', 'Seated Side Lateral Raise', 'Dumbbell', {
    equipment: [{ type: 'bench', incline: 85, hip }, { type: 'dumbbells' }], tempo: [1.6, 0.2, 1.0, 0.6], cam: [0.05, 1.0, 0], span: 1.15,
    keys: [raise(0, 88), raise(0.35, 62), raise(0.7, 38), raise(1, 22)],
  });
}
// ---------- EZ-bar curl: the barbell curl on an EZ bar (hands on the angled grips) ----------
curl('ez-bar-curl', 'EZ-Bar Curl', 'Barbell', [{ type: 'barbell', ez: true, width: 0.1775, len: 0.62, plates: [0.12, 0.1], plateZ: 0.45 }], 0.1775);
// ---------- Incline curls (45 degree bench): hammer grip, and alternating arms ----------
{
  const hip = [0.1, 0.58], phi = -45, sh = shoulder(hip, phi);
  const seat = { hip, torso: phi, ankle: [0.6, 0.085, 0.28], toeOut: SEAT_TOE, kneePole: [0.6, 1, 0.4] };
  const thetas = [135, 108, 80, 52, 26, 6], ZV = 0.33;
  const zAt = (th) => r3(ZV - 0.03 * (1 - th / 135));
  add('incline-hammer-curls', 'Incline Hammer Curls', 'Dumbbell', {
    equipment: [{ type: 'bench', incline: 45, hip }, { type: 'dumbbells' }], tempo: [1.5, 0.3, 1.0, 0.4], cam: [-0.05, 0.85, 0], span: 1.1,
    keys: thetas.map((th, i) => ({ t: r3(i / (thetas.length - 1)), ...seat, hand: curlGrip(sh, th, zAt(th), 0, true), grip: 'neu', neuRef: 'palmIn', elbow: [0.5, 0.92, 0.45] })),   // handle stays upright in the curl's plane (no inward tilt)
  });
  const g = (th) => curlGrip(sh, th, zAt(th), 0);
  add('alternate-incline-dumbbell-curl', 'Alternate Incline Dumbbell Curl', 'Dumbbell', {
    equipment: [{ type: 'bench', incline: 45, hip }, { type: 'dumbbells' }], tempo: [1.3, 0.2, 1.3, 0.2], cam: [-0.05, 0.85, 0], span: 1.1,
    keys: thetas.map((th, i) => { const r = g(th), l = g(thetas[thetas.length - 1 - i]);
      return { t: r3(i / (thetas.length - 1)), ...seat, hand: { l: [l[0], l[1], -l[2]], r }, grip: 'sup', elbow: [0.5, 0.92, 0.45] }; }),
  });
}
// ---------- Cross body hammer curl: neutral grip, each dumbbell curls up across the body toward the opposite chest ----------
{
  const hip = standHip(0.0, 0.855), phi = 3, sh = shoulder(hip, phi);
  const stand = { hip, torso: phi, ankle: STANCE, toeOut: STANCE_TOE };
  const thetas = [140, 112, 84, 56, 30, 8];
  const g = (th) => { const p = curlGrip(sh, th, 0.25, 0.03 + 0.05 * Math.max(0, (th - 90) / 50), true); p[2] = r3(lerp(0.25, -0.03, smooth(15, 140, th))); return p; };   // ends at the middle of the chest
  add('cross-body-hammer-curl', 'Cross Body Hammer Curl', 'Dumbbell', {
    equipment: [{ type: 'dumbbells' }], tempo: [1.3, 0.2, 1.3, 0.2], cam: [0, 1.0, 0], span: 0.95,
    keys: thetas.map((th, i) => { const r = g(th), l = g(thetas[thetas.length - 1 - i]);
      return { t: r3(i / (thetas.length - 1)), ...stand, hand: { l: [l[0], l[1], -l[2]], r }, grip: 'neu', elbow: [1, 0.35, 0.25] }; }),
  });
}
// ---------- Lying dumbbell triceps extension: on a flat bench, upper arms angled slightly toward the head, forearms lower beside the head ----------
{
  const sh = shoulder(LIE.hip, LIE.torso), tilt = rad(12), Lu = M.upperArm;
  const E = [sh[0] - Math.sin(tilt) * Lu, sh[1] + Math.cos(tilt) * Lu];
  const flex = [6, 32, 60, 86, 106];   // elbow bend: arms straight (top) -> dumbbells beside the head
  const keys = flex.map((f, i) => {
    const a = tilt + rad(f), hand = [E[0] - Math.sin(a) * (M.forearm + 0.07), E[1] + Math.cos(a) * (M.forearm + 0.07), 0.2];
    return { t: r3(i / (flex.length - 1)), ...LIE, hand: R(hand), grip: 'neu', elbow: [0.2, -1, 0.15] };
  });
  add('lying-dumbbell-tricep-extension', 'Lying Dumbbell Tricep Extension', 'Dumbbell', {
    equipment: [{ type: 'bench', x: -0.2, top: 0.44 }, { type: 'dumbbells' }], tempo: [1.6, 0.2, 1.1, 0.5], cam: [-0.15, 0.75, 0], span: 1.25, keys,
  });
}
// ---------- Seated bent-over rear delt raise: sitting on the end of a bench, chest folded toward the thighs, arms raised out to the sides ----------
{
  const hip = [0.05, 0.545], phi = 66, sh = shoulder(hip, phi), L = 0.56;   // seated on the bench end (glutes on the pad)
  const angs = [80, 58, 36, 16];   // dumbbells start just outside the shins
  const keys = angs.map((a_, i) => { const a = rad(a_);
    return { t: r3(i / (angs.length - 1)), hip, torso: phi, ankle: [0.59, 0.085, 0.12], toeOut: 6, kneePole: [1, 0.6, 0.1], hand: R([sh[0] - 0.03, sh[1] - L * Math.cos(a), M.shoulderZ + L * Math.sin(a) - 0.05]),
      grip: 'neu', neuRef: 'ax', elbow: [0.1, 0.5, 1] }; });
  add('seated-bent-over-rear-delt-raise', 'Seated Bent-Over Rear Delt Raise', 'Dumbbell', {
    equipment: [{ type: 'bench', x: -0.36, top: 0.44 }, { type: 'dumbbells' }], tempo: [1.4, 0.3, 1.0, 0.5], cam: [0.1, 0.75, 0], span: 1.2, keys,
  });
}
// ---------- Cable rope overhead triceps extension: the same movement as the high-pulley rope extension ----------
{
  const src = EX.find((e) => e.slug === 'triceps-overhead-extension-with-rope');
  EX.push({ slug: 'cable-rope-overhead-triceps-extension', name: 'Cable Rope Overhead Triceps Extension', tag: 'Cable', motion: JSON.parse(JSON.stringify(src.motion)) });
}

// ==================== Batch 5 round 2 (from Alan's reference videos, 2 Dec 2026) ====================
const B5B_START = EX.length;
// ---------- Raises in any direction: azimuth 0 = out to the side, 90 = straight in front; soft elbows ----------
function raiseAt(hip, phi, stand, elev, az) {
  const sh = shoulder(hip, phi);
  const AX = [...ax(phi), 0], FRONT = [...frontV(phi), 0], BACK = FRONT.map((x) => -x), LAT = [0, 0, 1], DOWN = AX.map((x) => -x);
  const norm = (v) => { const n = Math.hypot(...v); return v.map((x) => x / n); };
  const e = rad(elev), a = rad(az);
  const P = add3([LAT, Math.cos(a)], [FRONT, Math.sin(a)]);
  // upper arm drifts a touch inward in a front raise so the hands stay about shoulder width
  const u = norm(add3([DOWN, Math.cos(e)], [P, Math.sin(e)], [LAT, -0.12 * Math.sin(a) * Math.sin(e)]));
  // forearm: in line with the upper arm, bent 15-20 deg forward/up (soft elbow)
  const f = norm(add3([u, Math.cos(rad(18))], [FRONT, Math.sin(rad(18)) * Math.cos(a)], [AX, Math.sin(rad(18)) * Math.sin(a) * Math.sin(e)], [DOWN, 0.2 * Math.sin(e) * Math.cos(a)]));
  const E = add3([sh, 1], [u, M.upperArm]), hand = add3([E, 1], [f, M.forearm + 0.07]);
  const dot = (p, q) => p[0] * q[0] + p[1] * q[1] + p[2] * q[2];
  // the elbows point down, back and out the whole time (a fixed pole: the upper-arm-based one flipped as the arm swept from side to front)
  return { ...stand, hand: R(hand), elbow: [0.5, 0.5, 0.7], grip: 'neu', neuRef: 'frontUp' };   // thumbs forward when hanging, up when the arm is raised (well defined in every direction)
}
{
  // Reference video (Alan, 2 Dec 2026): the dumbbells stay level the whole time, palms down. Hanging, the handles point front to
  // back; raised in front they lie across the body; raised to the side, front to back again. So they turn 90 deg as the arms move
  // between front and side, and turn back as a front raise lowers. Each exercise is a one-way loop (engine `loop`), not there-and-back.
  const hip = standHip(0.0), phi = 4, stand = { hip, torso: phi, ankle: STANCE, toeOut: STANCE_TOE };
  const sm = (a, b, x) => { const t = Math.min(Math.max((x - a) / (b - a), 0), 1); return t * t * (3 - 2 * t); };
  const handleAt = (e, az) => { const azE = rad(az * sm(14, 70, e)); return R([-Math.cos(azE), 0, Math.sin(azE)]); };   // level, square to the arm
  const crv = (p0, p1, p2, p3, t) => 0.5 * (2 * p1 + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (-p0 + 3 * p1 - 3 * p2 + p3) * t * t * t);
  const dir = ([e, a]) => [Math.sin(rad(e)) * Math.cos(rad(a)), -Math.cos(rad(e)), Math.sin(rad(e)) * Math.sin(rad(a))];
  // closed smooth curve through the control points (wrapping), sampled densely, keys spaced by how far the arm travels
  const loopKeys = (ctrl, k = 3) => {
    const n = ctrl.length - 1, P = (i) => ctrl[((i % n) + n) % n], pts = [];
    for (let i = 0; i < n; i++) for (let j = 0; j < k + 1; j++) { const f = j / (k + 1); pts.push([0, 1].map((m) => crv(P(i - 1)[m], P(i)[m], P(i + 1)[m], P(i + 2)[m], f))); }
    pts.push(pts[0].slice());
    const d = [0]; for (let i = 1; i < pts.length; i++) { const a = dir(pts[i - 1]), b = dir(pts[i]); d.push(d[i - 1] + Math.acos(Math.min(1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2])) + 1e-3); }
    return pts.map(([e, az], i) => ({ t: r3(d[i] / d[d.length - 1]), ...raiseAt(hip, phi, stand, e, az), neuRef: 'key', handAxis: handleAt(e, az) }));
  };
  const HANG = 16, TOP = 86;
  // side laterals to front raise: up to the side, sweep round to the front at shoulder height, lower in front
  add('side-laterals-to-front-raise', 'Side Laterals to Front Raise', 'Dumbbell', {
    equipment: [{ type: 'dumbbells' }], loop: true, tempo: [2.4, 0.3, 2.4, 0.9], cam: [0, 1.0, 0], span: 1.15,
    keys: loopKeys([[HANG, 45], [45, 4], [TOP - 2, 0], [TOP, 30], [TOP, 60], [TOP - 2, 80], [45, 80], [HANG, 45]]),
  });
  // front raise to side laterals (the reference video's direction; this is the library's "Alternating Deltoid Raise", renamed)
  add('alternating-deltoid-raise', 'Front Raise to Side Laterals', 'Dumbbell', {
    equipment: [{ type: 'dumbbells' }], loop: true, tempo: [2.4, 0.3, 2.4, 0.9], cam: [0, 1.0, 0], span: 1.15,
    keys: loopKeys([[HANG, 45], [45, 80], [TOP - 2, 80], [TOP, 60], [TOP, 30], [TOP - 2, 0], [45, 4], [HANG, 45]]),
  });
}

// ---------- Arnold press (reference video): seated tall on an upright bench; starts like the top of a curl (dumbbells in front of
// the chin, palms facing the face, elbows in front), then the dumbbells rise and turn as the elbows swing out, finishing
// overhead with the palms forward ----------
{
  const hip = [0.02, 0.58], phi = -5, sh = shoulder(hip, phi);
  const seat = { hip, torso: phi, ankle: [0.5, 0.085, 0.3], toeOut: SEAT_TOE, kneePole: [1, 0.2, 0.3] };
  const AR = JSON.parse(process.env.ARN ?? 'null');
  const pts = AR || [   // [t, x fwd of shoulder, y above shoulder, z, roll (deg, + = toward palms facing you), elbow pole]
    [0, 0.02, 0.6, 0.26, -88, [0, -0.2, 1]],        // arms straight overhead (no stretch on either body)
    [0.3, 0.05, 0.44, 0.4, -60, [0.3, -0.3, 1]],     // pressing: hands out over the elbows, forearms upright
    [0.6, 0.14, 0.26, 0.3, 5, [0.8, -0.6, 0.6]],
    [1, 0.21, 0.13, 0.18, 84, [1, -0.8, 0.15]],   // in front of the chin, wide enough that the female's dumbbells clear each other
  ];
  add('arnold-dumbbell-press', 'Arnold Dumbbell Press', 'Dumbbell', {
    equipment: [{ type: 'bench', incline: 85, hip }, { type: 'dumbbells' }], tempo: [1.8, 0.3, 1.3, 0.5], cam: [0.05, 1.05, 0], span: 1.15,
    keys: pts.map(([t, x, y, z, roll, el]) => ({ t, ...seat, hand: R([sh[0] + x, sh[1] + y, z]), grip: 'neu', neuRef: 'palmIn', gripRoll: roll, elbow: el })),
  });
}

// ---------- Standing dumbbell triceps extension: one dumbbell held overhead in both hands, palms up under the top plate with
// the handle between the thumbs; upper arms stay up beside the head while the forearms lower the dumbbell behind it.
// The dumbbell hangs nearly upright from the palms the whole rep (it only tips a little with the forearms). ----------
{
  const ohKeys = (hip, phi, stand, head) => { const sh = shoulder(hip, phi);
  const norm = (v) => { const n = Math.hypot(...v); return v.map((x) => x / n); };
  const ua = norm([Number(process.env.STF ?? 0.12), 1, Number(process.env.STI ?? 0.15)]), E = add3([sh, 1], [ua, M.upperArm]);   // elbows up by the ears
  const HZ = Number(process.env.SHZ ?? 0.075), TIP = Number(process.env.STT ?? -0.5);
  const flex = [Number(process.env.SF0 ?? 14), 44, 68, 92, 116];   // elbow bend: arms nearly straight overhead -> dumbbell low behind the head
  const keys = flex.map((fl, i) => {
    const t = rad(fl), sag = [Math.sin(rad(8)) * Math.cos(t) - Math.sin(t), Math.cos(t), 0];   // forearm direction in the side view (bends back)
    const dz = (HZ - E[2]) / M.forearm, d = norm([sag[0] * Math.sqrt(1 - dz * dz), sag[1] * Math.sqrt(1 - dz * dz), dz]);
    const wrist = add3([E, 1], [d, M.forearm]);
    // dumbbell handle: upright at the top (hanging straight under the palms, in front of the head), tipping as the forearms lower
    const axS = norm(add3([[0, 1, 0], 1], [[sag[0], sag[1] - 1, 0], TIP]));
    const fing = norm([-axS[1], axS[0], 0]);   // fingers point back along the underside of the top plate
    const SFW = Number(process.env.SFW ?? 0.04), fwdS = [axS[1], -axS[0], 0];   // shift hands and dumbbell forward together (away from the head)
    const hand = add3([wrist, 1], [fing, 0.045], [axS, 0.016], [fwdS, SFW]);   // palm centre (the engine puts the wrist back here)
    // palms under the back half of the top plate, so the dumbbell sits a little forward of the hands (clear of the head)
    const mid = [hand[0], hand[1], 0], bell = add3([mid, 1], [axS, -Number(process.env.SBO ?? 0.015)], [[axS[1], -axS[0], 0], Number(process.env.SBF ?? 0.02)]);
    return { t: r3(i / (flex.length - 1)), ...stand, bell: R(bell), bellAxis: R(axS), hand: R(hand), contact: false,
      flat: R([axS[0], axS[1], 0, fing[0], fing[1], 0]), cup: process.env.SCUP !== '0', keepZ: true, cupT: JSON.parse(process.env.SCT ?? '[-30,-10,0]'), elbow: process.env.STE ? JSON.parse(process.env.STE) : elbowKey(ua, phi), head };
  });
  return keys; };
  { const hip = standHip(0.0, 0.86), phi = 2;
    add('standing-dumbbell-triceps-extension', 'Standing Dumbbell Triceps Extension', 'Dumbbell', {
      equipment: [{ type: 'dumbbells', prop: true, axis: [0, 1, 0], r: 0.055, len: Number(process.env.SDL ?? 0.7) }], tempo: [1.8, 0.3, 1.2, 0.5], cam: [0, 1.25, 0], span: 1.15,
      keys: ohKeys(hip, phi, { hip, torso: phi, ankle: STANCE, toeOut: STANCE_TOE }, [-20, 0]) }); }
  // Seated triceps press (Alan's references): the same one-dumbbell grip seated tall against an upright back pad: the dumbbell
  // held upright, both palms overlapping under its top plate, upper arms up by the head
  { const hip = [0.02, 0.58], phi = Number(process.env.STP ?? -3);
    add('seated-triceps-press', 'Seated Triceps Press', 'Dumbbell', {
      equipment: [{ type: 'bench', incline: 87, hip, backLen: Number(process.env.STB ?? 0.42) }, { type: 'dumbbells', prop: true, axis: [0, 1, 0], r: 0.055, len: Number(process.env.SDL ?? 0.7) }], tempo: [1.8, 0.3, 1.2, 0.5], cam: [0, 1.15, 0], span: 1.2,
      keys: ohKeys(hip, phi, { hip, torso: phi, ankle: [Number(process.env.STA ?? 0.44), 0.085, 0.3], toeOut: SEAT_TOE, kneePole: [1, 0.2, 0.3] }, [Number(process.env.STHD ?? -20), 0]) }); }
}

// ---------- Reverse pec deck (reference video): seated facing the machine, chest against the pad, arms reaching forward at
// shoulder height on vertical handles, swept out to the sides until they line up with the shoulders ----------
{
  const hip = [0, 0.56], phi = Number(process.env.RPP ?? 4), sh = shoulder(hip, phi);
  const RAD = Number(process.env.RPR ?? 0.56), PZ = 0.11, PY = sh[1] + 0.6;   // hubs high enough that the arms pass over the head
  const gams = [88, 62, 34, 6];   // arm angle out from straight ahead (contracted at the sides -> together in front)
  const keys = gams.map((g, i) => { const t = rad(g);
    return { t: r3(i / 3), hip, torso: phi, ankle: [0.4, 0.085, 0.18], toeOut: 12, kneePole: [1, 0.5, 0.25],
      hand: R([sh[0] + RAD * Math.cos(t), sh[1] - 0.02, PZ + RAD * Math.sin(t)]), grip: 'neu', neuRef: 'frontUp', thumbC: true, elbow: [0.3, 0.6, 1] }; });
  const UX = 0.78, TOP = 2.05, BZ = 0.42;
  const rods = [
    // base rails, seat post, front uprights and top frame reaching back over the shoulders to the pivot hubs
    [-0.25, 0.03, -BZ, UX + 0.15, 0.03, -BZ, 0.04, 'frame'], [-0.25, 0.03, BZ, UX + 0.15, 0.03, BZ, 0.04, 'frame'],
    [-0.25, 0.03, -BZ, -0.25, 0.03, BZ, 0.04, 'frame'], [UX, 0.03, -BZ, UX, 0.03, BZ, 0.04, 'frame'],
    [0.04, 0.03, 0, 0.04, hip[1] - 0.19, 0, 0.045, 'frame'], [-0.25, 0.035, 0, UX, 0.035, 0, 0.04, 'frame'],
    [UX, 0.03, -BZ, UX, TOP, -BZ, 0.045, 'frame'], [UX, 0.03, BZ, UX, TOP, BZ, 0.045, 'frame'], [UX, TOP, -BZ, UX, TOP, BZ, 0.045, 'frame'],
    [UX, TOP, -PZ, sh[0], TOP, -PZ, 0.04, 'frame'], [UX, TOP, PZ, sh[0], TOP, PZ, 0.04, 'frame'],
    [sh[0], TOP, -PZ, sh[0], PY, -PZ, 0.035, 'frame'], [sh[0], TOP, PZ, sh[0], PY, PZ, 0.035, 'frame'],
    // stack housing off to the lifter's left (as in the reference), so the view from the front stays clear
    [UX - 0.17, 0.03, -0.66, UX - 0.17, TOP, -0.66, 0.035, 'frame'], [UX + 0.17, 0.03, -0.66, UX + 0.17, TOP, -0.66, 0.035, 'frame'],
    [UX - 0.17, TOP, -0.66, UX + 0.17, TOP, -0.66, 0.035, 'frame'], [UX, TOP, -0.66, UX, TOP, -BZ, 0.035, 'frame'],
    [UX - 0.17, 0.03, -0.66, UX - 0.17, 0.03, -BZ, 0.035, 'frame'], [UX + 0.17, 0.03, -0.66, UX + 0.17, 0.03, -BZ, 0.035, 'frame'],
  ];
  const feet = [[-0.25, -BZ], [-0.25, BZ], [UX + 0.15, -BZ], [UX + 0.15, BZ]].map(([x, z]) => [x, 0.015, z, 0.08, 0.03, 0.08, 0, '#2f3440']);
  add('reverse-machine-flyes', 'Reverse Machine Flyes', 'Machine', {
    equipment: [
      { type: 'parts', seat: true, boxes: [[0.04, hip[1] - 0.145, 0, 0.42, 0.08, 0.4, 0, 'pad'], ...feet], rods },
      { type: 'chestPad', hip, phi, h: 0.3, ht: 0.36, w: 0.3, gap: 0.015 },
      { type: 'leverArms', pivot: [sh[0], PY, PZ], pivAxis: [0, 1, 0], hl: 0.115, drop: true, stack: { x: UX, z: -0.66, top: TOP - 0.12, k: 0.3, noRoute: true } },
    ],
    tempo: [1.4, 0.4, 1.1, 0.4], cam: [0.15, 1.05, 0], span: 1.6, keys,
  });
}

// ---------- Chest press, seated (reference video): seated tall against the back pad, overhand grip on handles at the top of
// levers that rise from an axle low in front of the seat; the handles travel forward from the chest in a shallow arc.
// Two machines share the motion (Alan 2026-12-03): Leverage Chest Press is plate-loaded (plates on horns on the levers),
// Machine Bench Press is the pin-loaded one with a weight stack to the lifter's left ----------
function chestPress(slug, name, plate) {
  const hip = [0, 0.56], phi = -10, sh = shoulder(hip, phi), HZ = 0.25;
  const S = [sh[0] + 0.17, sh[1] - 0.1], X = [sh[0] + 0.56, sh[1] - 0.1];   // handles at the chest, and at the reach
  // pin-loaded: axle near the floor, under the middle of the travel; plate-loaded (reference video): the levers hang from an
  // axle high above, over the middle of the travel, with the plate horns near the top
  const P = [(S[0] + X[0]) / 2, plate ? sh[1] + Number(process.env.LCH ?? 0.8) : Number(process.env.LCY ?? 0.2)];
  const R0 = Math.hypot(S[0] - P[0], S[1] - P[1]), aS = Math.atan2(S[1] - P[1], S[0] - P[0]), aX = Math.atan2(X[1] - P[1], X[0] - P[0]);
  const keys = [0, 1 / 3, 2 / 3, 1].map((u, i) => { const a = lerp(aX, aS, u);   // u = 0 arms extended, 1 = handles at the chest
    return { t: r3(u), hip, torso: phi, ankle: [0.42, 0.085, 0.2], toeOut: 12, kneePole: [1, 0.5, 0.25], hand: R([P[0] + R0 * Math.cos(a), P[1] + R0 * Math.sin(a), r3(lerp(0.22, HZ, u))]),
      grip: 'pro', elbow: [0.6, 0.15, 1] }; });
  const back = [hip[0] - 0.2, hip[1] + 0.36], BZ = 0.5, PX = P[0], sk = '#c3c8cf';
  const rods = [
    // seat post on a T base, backrest support
    [0.04, 0.03, 0, 0.04, hip[1] - 0.19, 0, 0.05, 'frame'], [0.04, 0.03, -0.3, 0.04, 0.03, 0.3, 0.04, 'frame'],
    [back[0] - 0.05, hip[1] - 0.17, 0, 0.04, hip[1] - 0.17, 0, 0.035, 'frame'], [back[0] - 0.05, hip[1] - 0.17, 0, back[0] - 0.08, back[1] + 0.3, 0, 0.035, 'frame'],
    // floor frame: rails from behind the seat forward to the lever axle, which sits on short posts low in front
    [-0.45, 0.03, -BZ, -0.45, 0.03, BZ, 0.045, 'frame'], [-0.6, 0.03, -BZ, PX + 0.12, 0.03, -BZ, 0.04, 'frame'], [-0.6, 0.03, BZ, PX + 0.12, 0.03, BZ, 0.04, 'frame'],
    [PX, 0.03, -BZ, PX, P[1], -BZ, 0.045, 'frame'], [PX, 0.03, BZ, PX, P[1], BZ, 0.045, 'frame'], [PX, P[1], -BZ - 0.03, PX, P[1], BZ + 0.03, 0.035, 'steel'],
  ];
  // open stack frame to the lifter's left (posts only, so the lifter stays visible from behind), tied into the floor frame
  if (!plate) rods.push([-0.64, 0.03, -0.72, -0.64, 2.0, -0.72, 0.03, 'frame'], [-0.26, 0.03, -0.72, -0.26, 2.0, -0.72, 0.03, 'frame'], [-0.45, 0.03, -0.72, -0.45, 0.03, -BZ, 0.04, 'frame']);
  const boxes = [
    [0.04, hip[1] - 0.145, 0, 0.42, 0.08, 0.4, 0, 'pad'], [back[0], back[1], 0, 0.07, 0.72, 0.36, 10, 'pad'],
  ];
  // stack housing to the lifter's left
  if (!plate) boxes.push([-0.45, 2.0, -0.72, 0.42, 0.04, 0.35, 0, sk], [-0.45, 0.02, -0.72, 0.46, 0.04, 0.38, 0, sk]);
  add(slug, name, 'Machine', {
    equipment: [
      { type: 'parts', seat: true, boxes, rods },
      { type: 'leverArms', pivot: [PX, P[1], 0.46],   // axle ends wide of the thighs
      hl: 0.075, armR: 0.026, ...(plate ? { plates: { at: Number(process.env.LPA ?? 0.18), r: [0.225, 0.2] } } : { stack: { x: -0.45, z: -0.72, top: 1.93, k: 0.5 } }) },
    ],
    tempo: [1.6, 0.3, 1.1, 0.5], cam: [0.15, 1.05, 0], span: 1.7, keys,
  });
}
chestPress('leverage-chest-press', 'Leverage Chest Press', true);

// ---------- Machine lateral raise (reference video): seated tall, elbows bent about 90 deg with the forearms forward on the
// handles, pads on the outside of the upper arms; the elbows lead the arms up and out to shoulder height ----------
{
  const hip = [0, 0.56], phi = -2, sh = shoulder(hip, phi);
  const AX = [...ax(phi), 0], FRONT = [...frontV(phi), 0], LAT = [0, 0, 1], DOWN = AX.map((x) => -x);
  const norm = (v) => { const n = Math.hypot(...v); return v.map((x) => x / n); };
  const elevs = [84, 62, 38, 14];   // upper arm out from the side (top -> bottom)
  const keys = elevs.map((el, i) => { const e = rad(el), ua = norm(add3([DOWN, Math.cos(e)], [LAT, Math.sin(e)])), E = add3([sh, 1], [ua, M.upperArm]);
    const fore = norm(add3([FRONT, 1], [ua, -0.05])), hand = add3([E, 1], [fore, M.forearm + 0.06]);
    return { t: r3(i / 3), hip, torso: phi, ankle: [0.42, 0.085, 0.2], toeOut: 12, kneePole: [1, 0.5, 0.25], hand: R(hand), grip: 'neu', neuRef: 'frontUp', thumbC: true,
      elbow: R([-(ua[0] * AX[0] + ua[1] * AX[1]), -(ua[0] * FRONT[0] + ua[1] * FRONT[1]) + 0.25, ua[2]]) }; });   // pole along the upper arm, so the elbow sits out where the pad holds it
  const BX = -0.42, back = [hip[0] - 0.17, hip[1] + 0.34], TOP = 1.9;
  const rods = [
    [0.04, 0.03, 0, 0.04, hip[1] - 0.19, 0, 0.05, 'frame'], [0.04, 0.03, -0.3, 0.04, 0.03, 0.3, 0.04, 'frame'], [BX, 0.03, 0, 0.04, 0.03, 0, 0.045, 'frame'],
    [back[0] - 0.05, hip[1] - 0.17, 0, 0.04, hip[1] - 0.17, 0, 0.035, 'frame'], [back[0] - 0.05, hip[1] - 0.17, 0, back[0] - 0.06, back[1] + 0.2, 0, 0.035, 'frame'],
    // column behind the seat, arms out to the two pivot hubs behind the shoulders
    [BX, 0.03, 0, BX, TOP, 0, 0.05, 'frame'], [BX - 0.2, 0.03, -0.35, BX - 0.2, 0.03, 0.35, 0.045, 'frame'], [BX - 0.2, 0.03, 0, BX, 0.03, 0, 0.045, 'frame'],
    [BX, sh[1], -0.24, BX, sh[1], 0.24, 0.04, 'frame'], [BX, sh[1], -0.24, sh[0] - 0.26, sh[1], -0.24, 0.035, 'frame'], [BX, sh[1], 0.24, sh[0] - 0.26, sh[1], 0.24, 0.035, 'frame'],
    [BX, TOP, 0, BX, TOP, -0.5, 0.04, 'frame'], [BX, 0.03, -0.5, BX, TOP, -0.5, 0.04, 'frame'],
  ];
  add('machine-lateral-raise', 'Machine Lateral Raise', 'Machine', {
    equipment: [
      { type: 'parts', seat: true, boxes: [[0.04, hip[1] - 0.145, 0, 0.42, 0.08, 0.4, 0, 'pad'], [back[0], back[1], 0, 0.07, 0.56, 0.34, 2, 'pad']], rods },
      { type: 'armPads', pivot: [-0.24], stack: { x: BX - 0.05, z: -0.5, top: TOP - 0.1, k: 0.35 } },
    ],
    tempo: [1.5, 0.4, 1.0, 0.5], cam: [0.0, 1.05, 0], span: 1.5, keys,
  });
}

// ---------- Cable rear delt fly (reference video): bent over at the hips between two low pulleys, each hand holding the
// handle from the opposite side so the cables cross; straight-ish arms sweep from crossed below the chest out to the sides ----------
{
  const RA = [0, 0.085, 0.2], phi = Number(process.env.CRP ?? 58);
  const P = pullPose(phi, 0.83, 0.13, 0.2, DB_CLEAR, RA), sh = shoulder(P.hip, phi), L = 0.57;
  const angs = [84, 56, 28, 2, -24];   // arm angle out from straight down (out at the sides -> crossed in front)
  const keys = angs.map((a_, i) => { const a = rad(a_);
    return { t: r3(i / (angs.length - 1)), hip: P.hip, torso: phi, ankle: RA, toeOut: 10, kneePole: [1, 0.1, 0.15],
      // where the hands cross, the right one passes a little in front of the left
      // where the hands cross, the right one passes in front of and above the left so the handles don't meet
      hand: (() => { const c = Math.min(1, Math.max(0, -Math.sin(a)) / 0.47); return {
        r: R([sh[0] + 0.02 + 0.07 * c, sh[1] - L * Math.cos(a) + 0.035 * c, M.shoulderZ + L * Math.sin(a) - 0.05]),
        l: R([sh[0] + 0.02 - 0.07 * c, sh[1] - L * Math.cos(a) - 0.035 * c, -(M.shoulderZ + L * Math.sin(a) - 0.05)]) }; })(),
      grip: 'neu', neuRef: 'ax', thumbC: true, elbow: [0.1, 0.5, 1], head: [-6, 0] }; });   // C grip: thumb beside the index finger (Alan 2026-12-02)
  add('cable-rear-delt-fly', 'Cable Rear Delt Fly', 'Cable', {
    equipment: [{ type: 'crossover', cross: true, pulley: [r3(sh[0] + 0.05), 0.14, 1.0], top: 2.2 }],
    tempo: [1.4, 0.3, 1.0, 0.5], cam: [0.1, 0.95, 0], span: 2.3, keys,
  });
}

// ---------- Front barbell squat (reference video): bar racked on the front delts with a clean grip, elbows high and forward,
// torso upright; squats to just below parallel with the bar staying over the middle of the feet ----------
{
  const keys = [], SQ = [0, 0.085, 0.17], FO = 0.035 + Number(process.env.FSO ?? 0.065) + 0.016;
  for (const u of [0, 0.25, 0.5, 0.75, 1]) {
    const s_ = rad(lerp(5, 40, u)), th = rad(lerp(3, 104, u));
    const k = [M.shin * Math.sin(s_), ANKLE[1] + M.shin * Math.cos(s_)];
    const h = [k[0] - M.thigh * Math.sin(th), k[1] + M.thigh * Math.cos(th)];
    // bar over the middle of the feet: front-rack bar sits in front of the shoulders
    const bx = (p) => h[0] + (M.torso - 0.02) * Math.sin(p) + FO * Math.cos(p);
    let lo = rad(-20), hi = rad(70);
    for (let i = 0; i < 40; i++) { const m = (lo + hi) / 2; bx(m) < 0.05 ? (lo = m) : (hi = m); }
    keys.push({ t: u, hip: R(h), torso: Math.round(deg((lo + hi) / 2) * 10) / 10, ankle: SQ, toeOut: 18, kneePole: [1, 0.1, 0.25],
      elbow: [r3(lerp(Number(process.env.FSE0 ?? 0.15), Number(process.env.FSE1 ?? 0.0), u)), Number(process.env.FSEY ?? -0.5), Number(process.env.FSEZ ?? 0.1)], wristExt: r3(lerp(Number(process.env.FSW ?? -65), Number(process.env.FSW1 ?? -85), u)), head: [0, 0] });
  }
  add('front-barbell-squat', 'Front Barbell Squat', 'Barbell', {
    equipment: [{ type: 'barbell', attach: 'front', width: Number(process.env.FSWD ?? 0.19), offset: Number(process.env.FSO ?? 0.065), up: Number(process.env.FSU ?? 0.12), male: { up: -0.025, offset: 0.025 }, female: { up: -0.025 } }],   // Alan 2026-12-02: bar off the neck
    tempo: [1.8, 0.3, 1.3, 0.6], cam: [0, 0.85, 0], span: 1.35, keys,
  });
}

// ---------- Hack squat (reference video, lying sled machine): back flat on a pad that slides along rails angled about 35 deg
// above the floor, shoulders under the shoulder pads, feet on a fixed angled platform; the sled rides down as the knees bend ----------
{
  const RAIL = rad(Number(process.env.HKR ?? 35)), u_ = [-Math.cos(RAIL), Math.sin(RAIL)];   // up the rail, toward the head
  const phi = -(90 - deg(RAIL)), A = [0.42, Number(process.env.HKA ?? 0.32), 0.15];          // ankles on the platform
  const ds = [0.85, 0.7, 0.54, 0.4];   // hip-to-ankle distance along the rail (legs nearly straight -> knees past 90 deg)
  const keys = ds.map((d, i) => ({ t: r3(i / (ds.length - 1)), hip: R([A[0] + u_[0] * d, A[1] + u_[1] * d]), torso: r3(phi), ankle: A, foot: r3(90 - deg(RAIL)), toeOut: 14,
    kneePole: [0.4, 1, 0.25], grip: 'pro', elbow: [0.6, 0.6, 0.8], head: [8, 0] }));
  const PA = Number(process.env.HPA ?? 0.53), PB = Number(process.env.HPB ?? -0.03), PZ = Number(process.env.HPZ ?? 0.14);   // shoulder pads: along the spine, out from the back
  const off = 0.2, rail0 = [A[0] + 0.05, A[1] - 0.15], len = 1.75;   // rails run under the sled, parallel to the legs' line
  const ry = (t) => [rail0[0] + u_[0] * t - Math.sin(RAIL) * off, rail0[1] + u_[1] * t - Math.cos(RAIL) * off];
  const r0 = ry(0), r1 = ry(len), plate = [A[0] - u_[0] * 0.085 + Math.sin(RAIL) * 0.05, A[1] - u_[1] * 0.085 + Math.cos(RAIL) * 0.05];
  add('hack-squat', 'Hack Squat', 'Machine', {
    equipment: [
      { type: 'parts', rods: [[r0[0], r0[1], -0.22, r1[0], r1[1], -0.22, 0.03, 'steel'], [r0[0], r0[1], 0.22, r1[0], r1[1], 0.22, 0.03, 'steel'],
          [r0[0], 0.03, -0.3, r0[0], r0[1], -0.22, 0.04, 'frame'], [r0[0], 0.03, 0.3, r0[0], r0[1], 0.22, 0.04, 'frame'],
          [r1[0], 0.03, -0.3, r1[0], r1[1], -0.22, 0.045, 'frame'], [r1[0], 0.03, 0.3, r1[0], r1[1], 0.22, 0.045, 'frame'],
          [r1[0] - 0.1, 0.03, -0.35, r0[0] + 0.3, 0.03, -0.35, 0.04, 'frame'], [r1[0] - 0.1, 0.03, 0.35, r0[0] + 0.3, 0.03, 0.35, 0.04, 'frame'],
          [r0[0] + 0.3, 0.03, -0.35, r0[0] + 0.3, 0.03, 0.35, 0.04, 'frame'], [r1[0] - 0.1, 0.03, -0.35, r1[0] - 0.1, 0.03, 0.35, 0.04, 'frame'],
          [plate[0] + 0.05, 0.03, -0.3, plate[0], plate[1], -0.3, 0.035, 'frame'], [plate[0] + 0.05, 0.03, 0.3, plate[0], plate[1], 0.3, 0.035, 'frame']],
        boxes: [[plate[0], plate[1], 0, 0.04, 0.5, 0.62, -deg(RAIL), '#2f3440']] },
      // shoulder pads resting on top of the shoulders, handles just outside them
      { type: 'carriage', backPad: [-0.24, 0.58, 0.34], handles: [0.5, -0.07, 0.3],
        boxes: [[PA, PB, -PZ, 0.07, 0.15, 0.07, 'pad'], [PA, PB, PZ, 0.07, 0.15, 0.07, 'pad']],
        rods: [[0.3, 0.2, -0.22, 0.3, 0.2, 0.22, 0.035, 'frame'], [PA + 0.02, 0.2, -0.11, PA + 0.02, PB + 0.07, -0.11, 0.03, 'frame'], [PA + 0.02, 0.2, 0.11, PA + 0.02, PB + 0.07, 0.11, 0.03, 'frame'],
          [0.6, 0.12, -0.11, 0.6, 0.12, -0.3, 0.025, 'frame'], [0.6, 0.12, 0.11, 0.6, 0.12, 0.3, 0.025, 'frame'],
          [0.6, 0.12, -0.3, 0.56, 0.04, -0.3, 0.02, 'frame'], [0.6, 0.12, 0.3, 0.56, 0.04, 0.3, 0.02, 'frame']] },   // stems stop short of the handles (the hands turn the handles)
    ],
    tempo: [1.8, 0.3, 1.3, 0.6], cam: [0.1, 0.7, 0], span: 1.8, keys,
  });
}

// ---------- Superman (Alan's reference GIF): face down on the floor, arms reaching overhead with the thumbs up and the wrists
// neutral (hands in line with the arms); the chest,
// arms and straight legs lift off the floor together and hold, then lower ----------
{
  const HY = Number(process.env.SMH ?? 0.16);   // hip joint height lying face down (belly on the floor)
  const lifts = [[1, 15, 13, 22], [0.5, 8, 7, 12], [0, 0, 0, 2]].reverse();   // [t, chest lift, leg lift, arm lift above the spine] (u=0 lifted)
  const keys = [[0, 15, 14, 22], [0.5, 8, 8, 12], [1, 0, 3, 2]].map(([t, ch, lg, ar]) => {
    const phi = 90 - ch, hip = [0, HY], sh = shoulder(hip, phi);
    const L = rad(lg), ank = [hip[0] - 0.85 * Math.cos(L), HY - 0.0 + 0.85 * Math.sin(L)];
    const A = rad(ch + ar), hand = [sh[0] + 0.55 * Math.cos(A), sh[1] + 0.55 * Math.sin(A), 0.2];
    return { t, hip, torso: r3(phi), ankle: { l: R([ank[0], ank[1], -0.11]), r: R([ank[0], ank[1], 0.11]) }, foot: r3(-160 - lg), toeOut: 0, kneePole: [0, -1, 0],
      hand: R(hand), flat: R([0, 0, -1, Math.cos(A), Math.sin(A), 0]), elbow: [0, -1, 0.2], head: [r3(lerp(22, 30, t)), 0] };   // face just off the floor when lying flat
  });
  add('superman', 'Superman', 'Bodyweight', { equipment: [], settle: 'floor', tempo: [1.2, 0.4, 1.0, 1.8], cam: [-0.1, 0.35, 0], span: 1.8, keys });
}

// ==================== Batch 6 ====================
const B6_START = EX.length;
// Machine Bench Press: the pin-loaded seated chest press (first built as the leverage chest press)
chestPress('machine-bench-press', 'Machine Bench Press', false);


// ---------- Batch 6 motions (from Alan's reference videos, 3 Dec 2026) ----------
{
  const hip = standHip(0.0, 0.86), phi = 2, sh = shoulder(hip, phi), stand = { hip, torso: phi, ankle: STANCE, toeOut: STANCE_TOE };
  const hangL = R([sh[0] + 0.03, sh[1] - (M.upperArm + M.forearm) * 0.92, -0.235]), hangElbow = [1, 0.2, 0.15];   // a free hand: the target is the wrist
  const mirror = (p) => [p[0], p[1], -p[2]];
  // presses use the seated dumbbell shoulder press's arm path (#6): elbows out about 70 deg from straight ahead, forearms vertical,
  // which is the path whose shoulders and lats look right overhead
  const PR = verticalPress(stand, PRESS_FWD, 10, 0.038, 'overhead', true);

  // One-arm dumbbell shoulder press: standing, right arm presses, left arm hangs at the side
  add('dumbbell-one-arm-shoulder-press', 'Dumbbell One-Arm Shoulder Press', 'Dumbbell', {
    equipment: [{ type: 'dumbbells', side: 'r' }], tempo: [1.6, 0.3, 1.1, 0.5], cam: [0, 1.05, 0], span: 1.1,
    keys: PR.map((k) => ({ ...k, hand: { l: hangL, r: k.hand }, elbow: { l: hangElbow, r: k.elbow } })),
  });
  // See-saw press: the same press, one arm up while the other comes down
  add('see-saw-press-alternating-side-press', 'See-Saw Press (Alternating Side Press)', 'Dumbbell', {
    equipment: [{ type: 'dumbbells' }], tempo: [1.4, 0.2, 1.4, 0.2], cam: [0, 1.05, 0], span: 1.1,
    keys: PR.map((k, i) => { const o = PR[PR.length - 1 - i]; return { ...k, hand: { l: mirror(o.hand), r: k.hand }, elbow: { l: o.elbow, r: k.elbow } }; }),
  });
  { const P7 = verticalPress(stand, 70, 10, 0.038, 'overhead'); legacy('see-saw-press-alternating-side-press', P7.map((k, i) => { const o = P7[P7.length - 1 - i]; return { ...k, hand: { l: mirror(o.hand), r: k.hand }, elbow: { l: o.elbow, r: k.elbow } }; })); }
  // Front dumbbell raise: both arms together to a little above shoulder height, palms down
  add('front-dumbbell-raise', 'Front Dumbbell Raise', 'Dumbbell', {
    equipment: [{ type: 'dumbbells' }], tempo: [1.6, 0.2, 1.0, 0.6], cam: [0, 1.0, 0], span: 1.15,
    keys: [95, 68, 44, 22].map((el, i) => ({ t: r3(i / 3), ...raiseAt(hip, 4, { ...stand, torso: 4 }, el, 80), grip: 'pro', neuRef: undefined })),   // stops just in front of the thighs
  });
  // Front cable raise: facing away from a low pulley, the cable between the legs, right arm raises in front
  add('front-cable-raise', 'Front Cable Raise', 'Cable', {
    equipment: [{ type: 'cable1', side: 'r', pulley: [-0.32, 0.12, Number(process.env.FCZ ?? 0.22)], tower: [-0.55, Number(process.env.FCZ ?? 0.22)] }], tempo: [1.6, 0.2, 1.0, 0.6], cam: [0, 1.0, 0], span: 1.3,
    keys: [95, 67, 40, 16].map((el, i) => { const r = raiseAt(hip, 4, { ...stand, torso: 4 }, el, 82); return { t: r3(i / 3), ...r, hand: { l: hangL, r: r.hand }, elbow: { l: hangElbow, r: r.elbow }, grip: 'pro', neuRef: undefined }; }),
  });
  // Dumbbell upright row (Alan's reference video, 4 Dec 2026): overhand, the two dumbbells side by side in front of the thighs, hands
  // close together. They're pulled straight up close to the body to chin height, the elbows leading up and out to the sides and
  // finishing above the shoulders and above the hands; the hands stay close together the whole way.
  { const sh3 = shoulder(hip, 3), st3 = { ...stand, torso: 3 }, HZ = Number(process.env.URZ ?? 0.17);
    const hangY = Math.sqrt((HANG * 0.95) ** 2 - (M.shoulderZ - HZ) ** 2 - 0.1 ** 2);
    // [t, x forward of the shoulder, y relative to the shoulder, elbow pole] (top -> bottom)
    const P = process.env.URP ? JSON.parse(process.env.URP) : [[0, 0.21, 0.04, [-0.7, 0.1, 1.3]], [0.3, 0.26, -0.14, [-0.3, 0.15, 1.2]], [0.6, 0.21, -0.33, [0.3, 0.25, 1.0]], [1, Number(process.env.URB ?? 0.19), -hangY, [1, 0.2, 0.45]]];
    add('standing-dumbbell-upright-row', 'Standing Dumbbell Upright Row', 'Dumbbell', {
      equipment: [{ type: 'dumbbells' }], tempo: [1.3, 0.3, 1.0, 0.5], cam: [0, 1.05, 0], span: 1.0,
      keys: P.map(([t, x, y, el]) => ({ t, ...st3, hand: R([sh3[0] + x, sh3[1] + y, HZ]), keepZ: true, axisPull: [0, 0, 1, Number(process.env.URA ?? 0.65)], elbow: el })) }); }
  // Cable one-arm triceps extension: facing a high pulley, underhand single handle, elbow pinned at the side
  { const thetas = [12, 28, 45, 62, 80];
    add('cable-one-arm-tricep-extension', 'Cable One Arm Tricep Extension', 'Cable', {
      equipment: [{ type: 'cable1', side: 'r', pulley: [0.46, 2.05, 0.21], tower: [0.66, 0.21] }], tempo: [1.2, 0.4, 1.0, 0.5], cam: [0.1, 1.05, 0], span: 1.25,
      keys: thetas.map((th, i) => { const E = [sh[0] + 0.02, sh[1] - M.upperArm * 0.98], t = rad(180 - th), L = M.forearm + 0.065;
        return { t: r3(i / 4), ...stand, hand: { l: hangL, r: R([E[0] + Math.sin(t) * L, E[1] + Math.cos(t) * L, 0.27]) }, grip: 'sup', thumbC: true, elbow: { l: hangElbow, r: [1, 0.35, 0.1] }, armRef: [1, 0] }; }) }); }
  // One-arm dumbbell triceps extension: right arm up beside the head (upper arm as in the two-hand version), the forearm lowering
  // the dumbbell behind the head toward the middle of the back; left hand on the hip
  { const ua = unit([0.12, 1, 0.15]), E = add3([shoulder(hip, phi), 1], [ua, M.upperArm]);
    const flex = [10, 40, 72, 104, 128];
    add('dumbbell-one-arm-triceps-extension', 'Dumbbell One-Arm Triceps Extension', 'Dumbbell', {
      equipment: [{ type: 'dumbbells', side: 'r' }], tempo: [1.6, 0.2, 1.1, 0.5], cam: [0, 1.25, 0], span: 1.2,
      keys: flex.map((fl, i) => { const t = rad(fl), f = unit([Math.sin(rad(8)) * Math.cos(t) - Math.sin(t), Math.cos(t), -0.5 * Math.sin(t)]);
        return { t: r3(i / 4), ...stand, flat: [0, 0, -1, 0.15, -1, 0], contact: false, hand: { l: R([hip[0], hip[1] + 0.03, -0.2]), r: R(add3([E, 1], [f, M.forearm + 0.07])) }, elbow: { l: [0.2, 0.8, 1], r: elbowKey(ua, phi) }, head: [-8, 0], fill: 0 }; }) }); }
  // Banded lat pulldown: standing in a rack facing the band's anchor overhead, handles pulled from overhead down to the
  // shoulders, elbows out to the sides (the press path in reverse)
  { const st = { ...stand, torso: -4 }, K = verticalPress(st, 82, 22, 0.02, 'overhead').reverse().map((k, i, A) => ({ ...k, t: r3(i / (A.length - 1)), torso: -4 }));
    const AY = 2.25, AX = 0.28;
    add('banded-lat-pulldown', 'Banded Lat Pulldown', 'Bands', {
      equipment: [{ type: 'parts', rods: [[0.62, 0.03, -0.6, 0.62, 2.35, -0.6, 0.035, 'frame'], [0.62, 0.03, 0.6, 0.62, 2.35, 0.6, 0.035, 'frame'], [-0.45, 0.03, -0.6, -0.45, 2.35, -0.6, 0.035, 'frame'],
          [-0.45, 0.03, 0.6, -0.45, 2.35, 0.6, 0.035, 'frame'], [0.62, 2.35, -0.62, 0.62, 2.35, 0.62, 0.035, 'frame'], [-0.45, 2.35, -0.62, -0.45, 2.35, 0.62, 0.035, 'frame'],
          [-0.47, 2.35, -0.6, 0.64, 2.35, -0.6, 0.035, 'frame'], [-0.47, 2.35, 0.6, 0.64, 2.35, 0.6, 0.035, 'frame'], [AX, 2.33, -0.62, AX, 2.33, 0.62, 0.025, 'steel']] },
        { type: 'band', handles: true, w: 0.01, bands: [{ a: [AX, AY + 0.07, -0.05], hand: 0 }, { a: [AX, AY + 0.07, 0.05], hand: 1 }] }],
      tempo: [1.2, 0.3, 1.2, 0.5], cam: [0, 1.25, 0], span: 1.5, keys: K }); }
  // Close-grip EZ-bar curl with band: a band from each end of the bar down to the floor beside each foot
  curl('close-grip-ez-bar-curl-with-band', 'Close-Grip EZ-Bar Curl with Band', 'Barbell', [{ type: 'barbell', ez: true, width: 0.1775, len: 0.62, plain: true },
    { type: 'band', color: '#3f8f5a', bands: [-1, 1].map((s) => ({ a: [0.06, 0.012, s * 0.25], under: [[0.06, 0.004, s * 0.2], [0.06, 0.004, s * 0.13], [0.06, 0.004, s * 0.06], [0.06, 0.004, 0]], bar: s * 0.58 })) }], 0.1775);   // each band rises from the outside of a foot and runs under its sole   // close grip: hands on the inner bends
  // Stiff-leg good morning: bar on the upper back, legs straight, hinging until the torso is about level
  { const RA = [0, 0.085, 0.17];
    add('stiff-leg-barbell-good-morning', 'Stiff Leg Barbell Good Morning', 'Barbell', {
      equipment: [{ type: 'barbell', attach: 'back', offset: 0.06, width: 0.27 }], tempo: [1.8, 0.3, 1.3, 0.5], cam: [0, 0.85, 0], span: 1.15,
      keys: [0, 22, 44, 64, 82].map((ph, i) => { const P = pullPose(ph, 0.875, lerp(0.04, 0.0, i / 4), 0.25, BAR_CLEAR, RA);
        return { t: r3(i / 4), hip: P.hip, torso: ph, ankle: RA, toeOut: 8, kneePole: [1, 0.05, 0.2], elbow: [1.0, 0.9, 0.85], elbowW: 1, wristExt: 0, head: [r3(lerp(0, 55, i / 4)), 0] }; }) }); }
  // Kettlebell swing: hike the bell back between the legs, snap the hips to stand tall as it floats up to chest height
  { const RA = [0, 0.085, 0.22];
    const ctrl = [[2, 0.875, 0.03, 88], [16, 0.865, 0.07, 55], [38, 0.845, 0.13, 10], [Number(process.env.KST ?? 60), 0.815, 0.17, Number(process.env.KSA ?? -32)]];   // [torso, hip-ankle, shoulder x, arm angle fwd of straight down]
    add('kettlebell-swing', 'Kettlebell Swing', 'Kettlebell', {
      equipment: [{ type: 'kettlebell' }], tempo: [0.75, 0.05, 0.75, 0.15], cam: [0, 0.85, 0], span: 1.3,
      keys: ctrl.map(([ph, d, sx, aw], i) => { const P = pullPose(ph, d, sx, 0.05, BAR_CLEAR, RA), s = shoulder(P.hip, ph), L = HANG * 0.97;
        return { t: r3(i / 3), hip: P.hip, torso: ph, ankle: RA, toeOut: 14, kneePole: [1, 0.1, 0.3], bar: R([s[0] + Math.sin(rad(aw)) * L, s[1] - Math.cos(rad(aw)) * L]), air: 0.0, elbow: [1, 0.2, 0.1] }; }) }); }
  // Alternating hang clean: two kettlebells between the feet, wide stance, overhand grip (handle across the hand). The wrists
  // only flex and extend: the bell hangs in front of the hand, flips up and over the fist as the elbow bends, rests on the
  // back of the forearm against the shoulder, then flips back over, forward and down. One loop is a clean on each side.
  { const RA = [0, 0.085, 0.24], sw = (u) => { const P = pullPose(lerp(22, 4, u), lerp(0.8, 0.86, u), lerp(0.08, 0.04, u), 0.12, DB_CLEAR, RA); return P; };
    const hangAt = (P) => { const s = shoulder(P.hip, P.torso); return [s[0] + Number(process.env.HHX ?? 0.1), s[1] - HANG * 0.95, 0.12]; };
    const rackAt = (P) => { const s = shoulder(P.hip, P.torso), f = frontV(P.torso), a = ax(P.torso); return [s[0] + Number(process.env.HRX ?? 0.12), s[1] + Number(process.env.HRY ?? 0.17), 0.19]; };   // rack: elbow forward and down under the fist, forearm upright
    const kh = [0.25, -1, 0], kr = JSON.parse(process.env.HKR ?? "[-1, -0.4, 0.35]");   // hanging (bell a little in front of the hand); racked (behind the fist, on the forearm and shoulder)
    // the flip: bell direction and how far the hand is from hang to rack
    const FLIP = { up: [[0.9, 0.45, 0], 0.55], over: [[0.1, 1, 0.2], 0.85] };
    const K = (t, u, side, ph) => { const P = sw(u), hg = hangAt(P), rk = rackAt(P), f = ph ? FLIP[ph][1] : 1, at = hg.map((v, j) => lerp(v, rk[j], f));
      const kb = ph ? FLIP[ph][0] : kr, on = (sd) => side === sd, s = shoulder(P.hip, P.torso);
      if (ph) { const [fw, dn] = ph === 'up' ? [0.33, 0.42] : [0.35, 0.1]; at[0] = s[0] + fw; at[1] = s[1] - dn; at[2] = 0.2; }   // the elbow comes forward and up under the hand as the bell flips over
      const hand = (sd) => (on(sd) ? at : hg);
      return { t, hip: P.hip, torso: P.torso, ankle: RA, toeOut: 20, kneePole: [1, 0.15, 0.4], hand: { l: R(mirror(hand('l'))), r: R(hand('r')) }, neuRef: 'key', handAxis: [0, 0, 1],
        kb: { l: on('l') ? kb : kh, r: on('r') ? kb : kh }, elbow: { l: on('l') ? [0.8, -0.8, 0.2] : [1, 0.2, 0.15], r: on('r') ? [0.8, -0.8, 0.2] : [1, 0.2, 0.15] } }; };
    add('alternating-hang-clean', 'Alternating Hang Clean', 'Kettlebell', {
      equipment: [{ type: 'kettlebell', n: 2, r: 0.08 }], loop: true, tempo: [1.4, 0.2, 1.4, 0.2], cam: [0, 0.9, 0], span: 1.3,
      keys: [K(0, 0, null), K(0.08, 0.5, 'r', 'up'), K(0.14, 0.85, 'r', 'over'), K(0.2, 1, 'r'), K(0.3, 1, 'r'), K(0.36, 0.85, 'r', 'over'), K(0.42, 0.5, 'r', 'up'), K(0.5, 0, null),
        K(0.58, 0.5, 'l', 'up'), K(0.64, 0.85, 'l', 'over'), K(0.7, 1, 'l'), K(0.8, 1, 'l'), K(0.86, 0.85, 'l', 'over'), K(0.92, 0.5, 'l', 'up'), K(1, 0, null)] }); }
  // Crunch (reference video): on the back, knees bent, feet flat; the arms reach up as the shoulders curl off the floor
  { const ank = [0.42, 0.085, 0.13];
    add('crunches', 'Crunches', 'Bodyweight', {
      equipment: [], settle: 'floor', tempo: [1.0, 0.4, 1.0, 0.4], cam: [-0.1, 0.35, 0], span: 1.6,
      keys: [0, 1 / 3, 2 / 3, 1].map((u, i) => { const ph = lerp(-55, -90, u), hp = [0, 0.11], s = shoulder(hp, ph), aD = rad(lerp(12, 84, u));   // arm angle from straight up toward the head
        const hd = [-Math.sin(aD), Math.cos(aD)];
        return { t: r3(i / 3), hip: hp, torso: r3(ph), ankle: ank, foot: 0, toeOut: 6, kneePole: [0.3, 1, 0.15], hand: R([s[0] + hd[0] * 0.52, s[1] + hd[1] * 0.52, 0.17]), elbow: [0, 0, 1], head: [r3(lerp(-25, 0, u)), 0] }; }) }); }
  // Incline dumbbell flyes: 45 deg bench, arms open wide in an arc with soft elbows, palms facing in
  { const hp = [0.1, 0.58], ph = -45, s = shoulder(hp, ph), f = frontV(ph), a = ax(ph), L = 0.56;
    const seat = { hip: hp, torso: ph, ankle: [0.6, 0.085, 0.28], toeOut: SEAT_TOE, kneePole: [0.6, 1, 0.4] };
    add('incline-dumbbell-flyes', 'Incline Dumbbell Flyes', 'Dumbbell', {
      equipment: [{ type: 'bench', incline: 45, hip: hp }, { type: 'dumbbells' }], tempo: [1.8, 0.3, 1.2, 0.5], cam: [-0.05, 0.85, 0], span: 1.4,
      keys: [-6, 20, 45, 66, 80].map((g, i) => { const t = rad(g);
        return { t: r3(i / 4), ...seat, hand: R([s[0] + f[0] * L * Math.cos(t) - a[0] * 0.03, s[1] + f[1] * L * Math.cos(t) - a[1] * 0.03, M.shoulderZ + L * Math.sin(t) - 0.02]), grip: 'neu', neuRef: 'ax', elbow: [0.25, 0.9, 1] }; }) }); }
  // EZ-bar skullcrusher: on a flat bench, close grip, upper arms a little back toward the head; the bar lowers to the forehead
  { const s = shoulder(LIE.hip, LIE.torso), tilt = rad(14), E = [s[0] - Math.sin(tilt) * M.upperArm, s[1] + Math.cos(tilt) * M.upperArm], L = M.forearm + 0.065;
    add('ez-bar-skullcrusher', 'EZ-Bar Skullcrusher', 'Barbell', {
      equipment: [{ type: 'bench', x: -0.2, top: 0.44 }, { type: 'barbell', ez: true, width: 0.1775, len: 0.62, plates: [0.12, 0.1], plateZ: 0.45 }], tempo: [1.6, 0.2, 1.1, 0.5], cam: [-0.15, 0.75, 0], span: 1.3,
      keys: [6, 34, 62, 86, 102].map((fl, i) => { const t = tilt + rad(fl); return { t: r3(i / 4), ...LIE, bar: R([E[0] - Math.sin(t) * L, E[1] + Math.cos(t) * L]), air: 0.01, elbow: [0.2, -1, 0.15] }; }) }); }
  // Bent-arm dumbbell pullover: on a flat bench, one dumbbell held in both palms under its top plate (as in the overhead triceps
  // extension) over the chest; elbows held a little bent while the arms swing back past the head
  { const s = shoulder(LIE.hip, LIE.torso), BEND = rad(20), HZ = 0.075;
    add('bent-arm-dumbbell-pullover', 'Bent-Arm Dumbbell Pullover', 'Dumbbell', {
      equipment: [{ type: 'bench', x: -0.2, top: 0.44 }, { type: 'dumbbells', prop: true, axis: [0, 1, 0], r: 0.055, len: Number(process.env.SDL ?? 0.7) }], tempo: [1.8, 0.3, 1.3, 0.5], cam: [-0.15, 0.75, 0], span: 1.4,
      keys: JSON.parse(process.env.PUA ?? "[8, 34, 58, 78]").map((g, i) => { const aA = rad(g), ua = unit([-Math.sin(aA), Math.cos(aA), 0.12]), E = add3([s, 1], [ua, M.upperArm]);
        const fa = aA + BEND, sag = [-Math.sin(fa), Math.cos(fa)], dz = (HZ - E[2]) / M.forearm, d = unit([sag[0] * Math.sqrt(1 - dz * dz), sag[1] * Math.sqrt(1 - dz * dz), dz]);
        const wrist = add3([E, 1], [d, M.forearm]), axS = [0, 1, 0], fing = [-1, 0, 0];   // the dumbbell hangs straight down from the palms the whole time (gravity)
        const hand = add3([wrist, 1], [fing, 0.03], [axS, 0.016]), mid = [hand[0], hand[1], 0], bell = add3([mid, 1], [axS, -0.035], [fing, -0.01]);
        return { t: r3(i / 3), ...LIE, bell: R(bell), bellAxis: R(axS), hand: R(hand), contact: false, flat: R([...axS, ...fing]), cup: true, keepZ: true, cupT: [-30, -10, 0], elbow: elbowKey(ua, LIE.torso) }; }) }); }
  // Single-arm cable pulldown: seated facing the stack, thighs under the pad, the right hand pulls a single handle from
  // overhead down to the shoulder, elbow to the side (the press path in reverse); left hand palm down on top of the knee pad
  { const hp = [0, 0.56], st = { hip: hp, torso: -8, ankle: [0.46, 0.085, 0.15], toeOut: 10, kneePole: [1, 0.6, 0.2] }, s = shoulder(hp, -8);
    const K = verticalPress(st, 75, 22, 0.02, 'overhead').reverse();
    add('one-arm-lat-pulldown', 'One Arm Lat Pulldown', 'Cable', {
      equipment: [{ type: 'parts', seat: true, boxes: [seatBox(hp), [0.33, hp[1] + 0.13, 0, 0.12, 0.08, 0.5, 0, 'pad']],
          rods: [[0.06, 0.03, 0, 0.06, hp[1] - 0.19, 0, 0.04, 'frame'], [0.33, hp[1] + 0.08, 0, 0.52, hp[1] + 0.08, 0, 0.03, 'frame'], [0.52, 0.03, 0, 0.52, hp[1] + 0.08, 0, 0.035, 'frame'], [-0.25, 0.03, 0, 0.75, 0.03, 0, 0.04, 'frame']] },
        { type: 'cable1', side: 'r', pulley: [r3(s[0] + 0.12), 2.3, 0.19], tower: [0.95, 0.19], top: 2.4 }],
      tempo: [1.3, 0.3, 1.1, 0.5], cam: [0.1, 1.15, 0], span: 1.55,
      keys: K.map((k, i) => ({ ...k, t: r3(i / (K.length - 1)), hand: { l: R([0.31, hp[1] + Number(process.env.KPY ?? 0.12), -0.17]), r: k.hand }, flat: [0, -1, 0, 1, 0, 0.15], elbow: { l: [0.3, 0.8, 1], r: k.elbow }, contact: false })) }); }
  // Cable seated (rear) lateral raise (reference video): sitting on the end of a bench folded over the thighs, the right hand
  // holds a single handle from the low pulley on the left; the arm sweeps from across the shins out to the side
  { const hp = [0.05, 0.545], ph = 66, s = shoulder(hp, ph), L = 0.56, cf = frontV(ph), ca = ax(ph), CD = Number(process.env.CSD ?? 0.15);
    const chest = [s[0] - ca[0] * 0.13 + cf[0] * CD, s[1] - ca[1] * 0.13 + cf[1] * CD, -0.1];   // left palm flat on the chest
    add('cable-seated-lateral-raise', 'Cable Seated Lateral Raise', 'Cable', {
      equipment: [{ type: 'bench', x: -0.36, top: 0.44 }, { type: 'cable1', side: 'r', pulley: [r3(s[0] + 0.08), 0.1, -0.6], tower: [r3(s[0] + 0.08), -0.85] }], tempo: [1.4, 0.3, 1.0, 0.5], cam: [0.1, 0.75, 0], span: 1.5,
      keys: [80, 56, 32, 10, -8].map((g, i) => { const t = rad(g), fx = lerp(0.04, 0.16, i / 4);   // hand a little forward and the feet back so the cable clears the shins
        return { t: r3(i / 4), hip: hp, torso: ph, ankle: [0.54, 0.085, 0.12], toeOut: 6, kneePole: [1, 0.6, 0.1], flat: [-cf[0], -cf[1], 0, ca[0], ca[1], -0.6], hand: { l: R(chest), r: R([s[0] + fx, s[1] - L * Math.cos(t), M.shoulderZ + L * Math.sin(t) - 0.05]) },
          grip: 'neu', neuRef: 'ax', elbow: { l: [0.3, 0.5, 1], r: [0.1, 0.5, 1] } }; }) }); }
}
hipThrust('hip-thrust-machine', 'Hip Thrust Machine', 'Machine', 'machine');
// one-handed batch 6 exercises (and crunches): the hand holding nothing hangs relaxed
for (const e of EX) if (['dumbbell-one-arm-shoulder-press', 'front-cable-raise', 'cable-one-arm-tricep-extension', 'dumbbell-one-arm-triceps-extension', 'crunches',
  'one-arm-lat-pulldown', 'cable-seated-lateral-raise'].includes(e.slug)) e.motion.keys.forEach((k) => { k.relax = true; });


// ==================== Batch 7 (variations of approved demos, from Alan's reference videos, 4 Dec 2026) ====================
const B7_START = EX.length;
// Decline bench (about 20 deg, head low): back pad from the hips down to the head, hips at the high end, shins hooked under
// rollers at the top. Returns the lying pose and the bench parts.
const DEC = 20;
function declineSetup() {
  const hip = [0.15, 0.66], phi = -(90 + DEC), a = ax(phi), f = frontV(phi), bk = [-f[0], -f[1]];
  const along = (d, o) => [hip[0] + a[0] * d + bk[0] * o, hip[1] + a[1] * d + bk[1] * o];
  const c = along(0.36, 0.14), pHi = along(-0.08, 0.19), pLo = along(0.72, 0.19);
  const ank = [hip[0] + 0.5, 0.36, 0.13], kn = legKnee(hip, ank), sd_ = [kn[0] - ank[0], kn[1] - ank[1]], sl = Math.hypot(...sd_), su = [sd_[0] / sl, sd_[1] / sl];
  const FA = Number(process.env.DFF ?? 28), fd = [Math.cos(rad(FA)), Math.sin(rad(FA))], fn = [-fd[1], fd[0]];   // feet flexed up (toes toward the shins)
  const RH = Number(process.env.DRH ?? 0.05), roll = [ank[0] + fd[0] * Number(process.env.DRF ?? 0.1) + fn[0] * RH, ank[1] + fd[1] * Number(process.env.DRF ?? 0.1) + fn[1] * RH];   // roller on the instep, pressed into the front of the ankle
  const pose = { hip, torso: phi, ankle: ank, foot: FA, toeOut: 4, kneePole: [0.2, 1, 0.12] };
  const parts = { type: 'parts', seat: true,
    boxes: [[c[0], c[1], 0, 1.0, 0.07, 0.3, DEC, 'pad']],
    rods: [[pHi[0], 0.03, 0, pHi[0], pHi[1], 0, 0.04, 'frame'], [pLo[0], 0.03, 0, pLo[0], pLo[1], 0, 0.04, 'frame'],
      [pLo[0] - 0.12, 0.03, 0, roll[0] + 0.1, 0.03, 0, 0.04, 'frame'],
      [pLo[0] - 0.12, 0.03, -0.2, pLo[0] - 0.12, 0.03, 0.2, 0.04, 'frame'], [roll[0] + 0.1, 0.03, -0.2, roll[0] + 0.1, 0.03, 0.2, 0.04, 'frame'],
      // leg holder: a post up to a pair of foam rollers in front of the ankles, braced back to the bench
      [roll[0] + 0.06, 0.03, 0, roll[0] + 0.06, roll[1], 0, 0.035, 'frame'], [pHi[0], pHi[1] - 0.06, 0, roll[0] + 0.06, Math.min(roll[1], pHi[1] - 0.06), 0, 0.03, 'frame'],
      [roll[0], roll[1], -0.2, roll[0], roll[1], 0.2, 0.042, 'pad'], [roll[0], roll[1], 0, roll[0] + 0.06, roll[1], 0, 0.03, 'frame']] };
  return { pose, parts };
}
// Barbell bench press family: the bar's lockout is straight above the shoulders, its touch point on the chest set per variant.
function benchBar(slug, name, o) {
  const P = o.pose, sh = shoulder(P.hip, P.torso), a = ax(P.torso), f = frontV(P.torso), W = o.W;
  const lock = Math.min(0.55, Math.sqrt((HANG - 0.005) ** 2 - (W - M.shoulderZ) ** 2) * 0.93);
  const top = [sh[0] + (o.topX ?? 0.04), sh[1] + lock], bot = [sh[0] + f[0] * o.d - a[0] * o.along, sh[1] + f[1] * o.d - a[1] * o.along];
  add(slug, name, 'Barbell', {
    equipment: [o.bench, { type: 'barbell', width: W }], tempo: [1.8, 0.3, 1.1, 0.5], cam: o.cam || [-0.1, 0.65, 0], span: 1.2,
    keys: [{ t: 0, ...P, bar: R(top), elbow: o.elbow }, { t: 1, ...P, bar: R(bot), elbow: o.elbow, ...(o.air ? { air: o.air } : {}) }],
  });
}
const FLAT = { type: 'bench', x: -0.2, top: 0.44 };
const INC = { hip: [0.1, 0.58], torso: -45, ankle: [0.6, 0.085, 0.28], toeOut: SEAT_TOE, kneePole: [0.6, 1, 0.4] };
const DS = declineSetup();
benchBar('close-grip-barbell-bench-press', 'Close-Grip Barbell Bench Press', { pose: LIE, bench: FLAT, W: 0.17, d: 0.15, along: 0.19, elbow: [1, 1, 0.35] });
benchBar('incline-barbell-bench-press', 'Incline Barbell Bench Press', { pose: INC, bench: { type: 'bench', incline: 45, hip: INC.hip }, W: 0.34, d: 0.165, along: 0.07, topX: 0.02, elbow: [0.8, 1, 1], cam: [-0.05, 0.85, 0] });
benchBar('decline-barbell-bench-press', 'Decline Barbell Bench Press', { pose: DS.pose, bench: DS.parts, W: 0.34, d: 0.15, along: 0.2, elbow: [0.8, 1, 1], cam: [0, 0.6, 0] });
benchBar('wide-grip-barbell-bench-press', 'Wide-Grip Barbell Bench Press', { pose: LIE, bench: FLAT, W: 0.41, d: 0.155, along: 0.14, elbow: [0.5, 1, 1.3] });
benchBar('wide-grip-decline-barbell-bench-press', 'Wide-Grip Decline Barbell Bench Press', { pose: DS.pose, bench: DS.parts, W: 0.41, d: 0.15, along: 0.18, elbow: [0.5, 1, 1.3], cam: [0, 0.6, 0] });
// guillotine: the bar comes down over the neck with the elbows flared straight out to the sides
benchBar('barbell-guillotine-bench-press', 'Barbell Guillotine Bench Press', { pose: LIE, bench: FLAT, W: 0.38, d: 0.14, along: Number(process.env.GLA ?? -0.05), elbow: [0.05, 1, 1.6], air: 0.03 });

// ---------- Seated calf raise (reference video): seated, thighs level, pad on top of the knees on a plate-loaded lever,
// balls of the feet on a block; the heels drop and rise ----------
{
  const hip = [0, 0.53], Bx = Number(process.env.SCB ?? 0.6), BT = 0.08, BL = Number(process.env.CBL ?? 0.025);
  const keys = [0, 0.5, 1].map((u, i) => {
    const fa = lerp(Number(process.env.CFT ?? -20), 16, u), d = [Math.cos(rad(fa)), Math.sin(rad(fa))], n = [-Math.sin(rad(fa)), Math.cos(rad(fa))];
    const ank = [Bx - d[0] * 0.135 + n[0] * 0.075, BT + BL - d[1] * 0.135 + n[1] * 0.075];
    return { t: i / 2, hip: [hip[0], r3(hip[1] - Number(process.env.SCH ?? 0.01) * (1 - u))], torso: 8, ankle: R([ank[0], ank[1], 0.13]), foot: r3(fa), toeOut: 6, kneePole: [0.3, 1, 0.1], elbow: [1, 0.3, 0.5] };
  });
  add('seated-calf-raise', 'Seated Calf Raise', 'Machine', {
    equipment: [{ type: 'parts', seat: true, boxes: [seatBox(hip, 0.4, 0.4), [Bx + 0.08, BT / 2, 0, 0.2, BT, 0.5, 0, 'block']],
        rods: [[0.06, 0.03, 0, 0.06, hip[1] - 0.19, 0, 0.045, 'frame'], [-0.25, 0.03, 0, Bx + 0.25, 0.03, 0, 0.04, 'frame'],
          [-0.25, 0.03, -0.3, -0.25, 0.03, 0.3, 0.04, 'frame'], [Bx + 0.25, 0.03, -0.3, Bx + 0.25, 0.03, 0.3, 0.04, 'frame'],
          [0.2, 0.03, -0.34, 0.2, 0.5, -0.34, 0.04, 'frame'], [0.2, 0.03, 0.34, 0.2, 0.5, 0.34, 0.04, 'frame']] },
      { type: 'kneeLever', pivot: [0.2, Number(process.env.SCP ?? 0.62)], w: 0.4, horn: 0.45, grips: { x: Number(process.env.SGX ?? 0.0), z: Number(process.env.SGZ ?? 0.17), h: 0.11 } }],
    tempo: [1.2, 0.5, 1.0, 0.6], cam: [0.2, 0.6, 0], span: 1.4, keys,
  });
}

// ---------- Bodyweight calf raise: the dumbbell calf raise on the step, hands relaxed at the sides ----------
{
  const Bx = 0.1, BL = Number(process.env.CBL ?? 0.025);
  const keys = [0, 0.5, 1].map((u, i) => {
    const fa = lerp(Number(process.env.CFT ?? -20), 14, u), d = [Math.cos(rad(fa)), Math.sin(rad(fa))], n = [-Math.sin(rad(fa)), Math.cos(rad(fa))];
    const ank = [Bx - d[0] * 0.135 + n[0] * 0.075, 0.08 + BL - d[1] * 0.135 + n[1] * 0.075];
    const hip = [ank[0] - 0.01, ank[1] + 0.865], sh = shoulder(hip, 2);
    return { t: i / 2, hip: R(hip), torso: 2, ankle: R([ank[0], ank[1], 0.14]), foot: r3(fa), toeOut: 6, hand: R([sh[0] + 0.02, sh[1] - (M.upperArm + M.forearm) * 0.93, 0.235]), relax: true, elbow: [1, 0.2, 0.15] };
  });
  add('bodyweight-calf-raise', 'Bodyweight Calf Raise', 'Bodyweight', { equipment: [{ type: 'parts', boxes: [[Bx + 0.1, 0.04, 0, 0.24, 0.08, 0.7, 0, 'block']] }], tempo: [1.2, 0.5, 1.0, 0.6], cam: [0, 0.9, 0], span: 1.2, keys });
}

// ---------- Bodyweight squat (reference video): arms straight out in front at shoulder height, palms down; squats below parallel ----------
{
  const SQ = [0, 0.085, 0.17];
  const keys = [0, 0.25, 0.5, 0.75, 1].map((u) => {
    const s_ = rad(lerp(5, 37, u)), th = rad(lerp(3, Number(process.env.BST ?? 95), u));
    const kn = [M.shin * Math.sin(s_), ANKLE[1] + M.shin * Math.cos(s_)];
    const hip = [kn[0] - M.thigh * Math.sin(th), kn[1] + M.thigh * Math.cos(th)];
    const phi = lerp(3, Number(process.env.BSP ?? 29), u), sh = shoulder(hip, phi), L = 0.56, HZ = 0.13, dy = lerp(0.0, Number(process.env.BSY ?? 0.22), u);
    return { t: u, hip: R(hip), torso: r3(phi), ankle: SQ, toeOut: 18, hand: R([sh[0] + Math.sqrt(L * L - (M.shoulderZ - HZ) ** 2 - dy * dy), sh[1] - dy, HZ]),
      flat: [0, -1, 0, 1, 0, 0], elbow: [1, 0.1, 0.4] };
  });
  add('bodyweight-squat', 'Bodyweight Squat', 'Bodyweight', { equipment: [], tempo: [1.6, 0.3, 1.2, 0.6], cam: [0.1, 0.8, 0], span: 1.05, keys });
}

// ---------- Split squats (reference video): the split squat with the hands clasped in front of the chest ----------
{
  const keys = [0, 0.33, 0.67, 1].map((u, i) => {
    const P = lungePose(u, FRONT), fa = lerp(-38, -55, u), ra = toeAnkle(REAR_BALL, fa, -0.12), k = lungeKey(i / 3, P.hip, P.phi, P.hand, [ra[0], ra[1] + 0.024 * u, ra[2]], FRONT, fa, 0);
    const sh = shoulder(P.hip, P.phi), a = ax(P.phi), f = frontV(P.phi), c = [sh[0] + f[0] * 0.2 - a[0] * 0.13, sh[1] + f[1] * 0.2 - a[1] * 0.13];
    delete k.grip; delete k.neuRef;
    return { ...k, hand: { l: R([c[0], c[1], -0.03]), r: R([c[0], c[1], 0.03]) }, flat: [0, 0.15, -1, R(a)[0] + 0.35, R(a)[1], 0], elbow: [1, 0, 0.7] };
  });
  add('split-squats', 'Split Squats', 'Bodyweight', { equipment: [], tempo: [1.5, 0.3, 1.1, 0.5], cam: [0, 0.85, 0], span: 1.45, keys });
}

// ---------- Bodyweight walking lunge (reference video): hands on the hips; the right foot steps forward into a lunge, the left
// foot comes through to stand beside it, then the left steps forward and the right comes through. Travels forward and restarts. ----------
{
  const D = FRONT[0] - toeAnkle(REAR_BALL, 0, -0.12)[0];   // one stride
  const mirror = (a) => [a[0], a[1], -a[2]];
  // a key with the right leg in front (side 1) or the left leg in front (side -1), moved forward by dx
  const K = (t, hip, phi, rear, front, rearF, frontF, plantFront, side, dx, w) => {
    const rr = [rear[0] + dx, rear[1], rear[2]], ff = [front[0] + dx, front[1], front[2]], h = [hip[0] + dx, hip[1]];
    const ankle = side > 0 ? { l: R(rr), r: R(ff) } : { l: R(mirror(ff)), r: R(mirror(rr)) };
    const foot = side > 0 ? [r3(rearF), r3(frontF)] : [r3(frontF), r3(rearF)];
    const plant = plantFront ? (side > 0 ? 'r' : 'l') : (side > 0 ? 'l' : 'r');
    const a = ax(phi), f = frontV(phi), hp = [h[0] + a[0] * 0.15 - f[0] * 0.01, h[1] + a[1] * 0.15 - f[1] * 0.01];
    const poleRear = [1, 0.1, 0.08], poleFront = [1, 0.1, 0.08];   // one pole for both legs: it changes sides when the legs swap roles
    return { t: r3(t), plant, pw: r3(side > 0 ? w : 1 - w), hip: R(h), torso: r3(phi), ankle, foot, toeOut: [4, 4],
      kneePole: side > 0 ? { l: poleRear, r: poleFront } : { l: [poleFront[0], poleFront[1], -poleFront[2]], r: [poleRear[0], poleRear[1], -poleRear[2]] },
      hand: R([hp[0], hp[1], Number(process.env.WLZ ?? 0.19)]), flat: [0, 0, -1, 0.5, -0.85, 0], elbow: [0.1, 0.35, 1] };
  };
  const home = toeAnkle(REAR_BALL, 0, -0.12), H0 = [home[0], 0.085, 0.13], st0 = standHip(0.02, 0.865), stand = [st0[0] + home[0], st0[1]];
  const P1 = lungePose(0.35, FRONT), Pm = lungePose(0.6, FRONT), Pb = lungePose(1, FRONT), end = [FRONT[0] + 0.02, stand[1]];
  // each half is laid out as smooth curves and sampled densely, so the engine's spline between keys can't overshoot a planted foot
  const ss = (a_, b_, x) => smooth(a_, b_, x), crv = (pts, x) => {   // Catmull-Rom through [s, value...] control points
    let i = 0; while (i < pts.length - 2 && x > pts[i + 1][0]) i++;
    const A = pts[i], B = pts[i + 1], C0 = pts[Math.max(i - 1, 0)], C3 = pts[Math.min(i + 2, pts.length - 1)], f = (x - A[0]) / (B[0] - A[0]);
    const cr = (p0, p1, p2, p3, t) => 0.5 * (2 * p1 + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (-p0 + 3 * p1 - 3 * p2 + p3) * t * t * t);
    return A.slice(1).map((_, q) => cr(C0[q + 1], A[q + 1], B[q + 1], C3[q + 1], f)); };
  const HIP = [[0, ...stand, 2], [0.14, stand[0] + Number(process.env.WH1 ?? 0.22), stand[1] - 0.05, 3], [0.3, ...P1.hip, P1.phi], [0.5, ...Pb.hip, Pb.phi], [0.62, ...Pm.hip, Pm.phi], [0.8, end[0] - 0.1, end[1] - 0.04, 4], [1, ...end, 2]];
  const PITCH = [[0, 0], [0.33, -34], [0.5, -47], [0.62, -45]];
  const half = (side, dx, t0, sp, S) => S.map((s_) => {
    const [hx, hy, phi] = crv(HIP, s_);
    // front foot: forward to its spot by s 0.25, then straight down onto it by 0.3
    const fp = ss(0.06, 0.3, s_), fy = Math.sin(Math.PI * ss(0.06, 0.34, s_)) * 0.12;
    const front = [lerp(H0[0], FRONT[0], fp), 0.085 + fy, 0.13], frontF = 8 * Math.sin(Math.PI * ss(0.06, 0.32, s_));
    // back foot: rolls up onto the ball (ball stays put), then from 0.62 swings through to beside the front foot
    const pt = s_ <= 0.62 ? crv(PITCH, s_)[0] : lerp(-45, 0, ss(0.62, 0.9, s_)), lift = Number(process.env.WRL ?? 0.03) * ss(0.3, 0.5, s_);
    const ra = toeAnkle(REAR_BALL, pt, -0.12), rp = ss(0.63, 0.88, s_), ry = Math.sin(Math.PI * ss(0.62, 0.9, s_)) * 0.11;
    const rear = s_ <= 0.62 ? [ra[0], ra[1] + lift, -0.12] : [lerp(ra[0], FRONT[0], rp), lerp(ra[1] + lift, 0.085, ss(0.62, 0.9, s_)) + ry, -0.12];
    const w = ss(0.38, 0.6, s_);
    return K(t0 + sp * s_, [hx, hy], phi, rear, front, pt, frontF, s_ > 0.45, side, dx, w);
  });
  const S = [0, 0.07, 0.14, 0.21, 0.28, 0.34, 0.42, 0.5, 0.62, 0.69, 0.76, 0.83, 0.9, 0.96];
  const keys = [...half(1, 0, 0, 0.5, S), ...half(-1, D, 0.5, 0.5, S), ...half(-1, D, 0.5, 0.5, [1]).map((k) => ({ ...k, t: 1 }))];
  add('bodyweight-walking-lunge', 'Bodyweight Walking Lunge', 'Bodyweight', { equipment: [], loop: true, walk: true, tempo: [2.6, 0.2, 2.6, 0.2], cam: [r3(D * 0.75), 0.9, 0], span: 2.6, keys });
}

// ---------- Pike push-up (reference GIF): hips high in an inverted V on straight legs, hands on the floor; the elbows bend and
// the head drops toward the floor just in front of the hands, then presses back up ----------
{
  const HAND = [Number(process.env.PKH ?? 0.35), 0.0, 0.2], FA = -48;
  const pose = (sh, phi) => { const a = ax(phi), f = frontV(phi); return [sh[0] - a[0] * (M.torso - 0.05) - f[0] * 0.035, sh[1] - a[1] * (M.torso - 0.05) - f[1] * 0.035]; };
  const shTop = [HAND[0] - 0.19, Number(process.env.PKY ?? 0.56)], phiTop = Number(process.env.PKT ?? 132), hipTop = pose(shTop, phiTop);
  const ankY = toeAnkle(0, FA, 0)[1] + Number(process.env.PKA ?? 0.008), LEG = 0.86, ankX = hipTop[0] - Math.sqrt(LEG * LEG - (hipTop[1] - ankY) ** 2 - (M.hipZ - 0.12) ** 2);
  const ank = [r3(ankX), r3(ankY), 0.12];
  const shBot = [HAND[0] - Number(process.env.PKX ?? 0.12), Number(process.env.PKB ?? 0.42)];
  const keys = [0, 0.33, 0.67, 1].map((u, i) => {
    const sh = [lerp(shTop[0], shBot[0], u), lerp(shTop[1], shBot[1], u)];
    // torso angle that keeps the legs straight (hip-to-ankle = LEG)
    let lo = 100, hi = 175; const err = (p) => { const h = pose(sh, p); return Math.hypot(h[0] - ank[0], h[1] - ank[1], M.hipZ - 0.12) - LEG; };
    for (let it = 0; it < 50; it++) { const m = (lo + hi) / 2; if (err(m) > 0) hi = m; else lo = m; }
    const phi = (lo + hi) / 2;
    return { t: r3(i / 3), hip: R(pose(sh, phi)), torso: r3(phi), ankle: ank, foot: FA, toeOut: 4, kneePole: [0, -1, 0], hand: [HAND[0], 0.012, HAND[2]], contact: true,
      flat: [0, -1, 0, 1, 0, 0.1], elbow: [1, 0.15, 0.55], head: [r3(lerp(0, Number(process.env.PKHD ?? 15), u)), 0] };
  });
  if (process.env.DEBUG_PIKE) console.log('pike', ank, keys.map((k) => [k.hip, k.torso]));
  add('pike-push-up', 'Pike Push-Up', 'Bodyweight', { equipment: [], tempo: [1.4, 0.2, 1.0, 0.4], cam: [0, 0.5, 0], span: 1.6, keys });
}

// ---------- Decline push-up (reference video): the pushup with the feet up on a bench; the straight body slopes down to the hands ----------
{
  const BT = 0.44, DFA = Number(process.env.DFA ?? -82), ank = [-0.95, BT + toeAnkle(0, DFA, 0)[1] + Number(process.env.DPA ?? 0.004), 0.13];
  const std = floorBody([-0.95, FLOOR_ANK, 0.13], 21), stdLow = floorBody([-0.95, FLOOR_ANK, 0.13], 5.5);
  const liftFor = (y) => { let lo = -45, hi = 30; for (let it = 0; it < 50; it++) { const m = (lo + hi) / 2; if (floorBody(ank, m).sh[1] < y) lo = m; else hi = m; } return (lo + hi) / 2; };
  const topL = liftFor(std.sh[1]), lowL = liftFor(stdLow.sh[1] + Number(process.env.DPL ?? 0.06)), handX = floorBody(ank, topL).sh[0] + 0.02;
  const keys = [0, 0.33, 0.67, 1].map((u, i) => {
    const B_ = floorBody(ank, lerp(topL, lowL, u));
    const fa = rad(DFA), bpin = R([ank[0] + Math.cos(fa) * 0.135 - Math.sin(fa) * -0.065, BT - 0.004, 0.13]);   /* ball on the bench top, from this body's own foot */
    return { t: r3(i / 3), hip: B_.hip, torso: r3(B_.phi), ankle: ank, ...TOES, ballPin: bpin, foot: DFA, line: true, hand: [r3(handX), 0.012, 0.25], contact: true, flat: [0, -1, 0, 1, 0, 0.1], elbow: [1, 0.25, 0.75] };
  });
  add('decline-push-up', 'Decline Push-Up', 'Bodyweight', { equipment: [{ type: 'parts', footTop: BT, ...benchParts(ank[0] + 0.02, 0, 1.15, BT, true) }], tempo: [1.4, 0.2, 1.0, 0.4], cam: [-0.25, 0.45, 0], span: 1.7, keys });
}

// ---------- Dumbbell presses on other benches ----------
// incline, palms facing in (reference GIF): handles along the body, elbows closer to the sides
add('incline-dumbbell-bench-with-palms-facing-in', 'Incline Dumbbell Bench With Palms Facing In', 'Dumbbell', {
  equipment: [{ type: 'bench', incline: 45, hip: INC.hip }, { type: 'dumbbells' }], tempo: [1.8, 0.3, 1.1, 0.5], cam: [-0.05, 0.85, 0], span: 1.1,
  keys: verticalPress(INC, Number(process.env.INT ?? 30), 22, 0.02).map((k) => ({ ...k, grip: 'neu', neuRef: 'ax' })),
});
// decline (reference video): forearms vertical, overhand, on the decline bench
add('decline-dumbbell-bench-press', 'Decline Dumbbell Bench Press', 'Dumbbell', {
  equipment: [DS.parts, { type: 'dumbbells' }], tempo: [1.8, 0.3, 1.1, 0.5], cam: [0, 0.6, 0], span: 1.2, keys: verticalPress(DS.pose, PRESS_TUCK, 22, 0.038, 'bench', true),
});
// floor press (reference video): lying on the floor, knees up and feet flat; the upper arms come down to rest on the floor
{
  const pose = { hip: [0, 0.11], torso: -90, ankle: [0.42, 0.085, 0.13], foot: 0, toeOut: 6, kneePole: [0.3, 1, 0.15] };
  add('dumbbell-floor-press', 'Dumbbell Floor Press', 'Dumbbell', {
    equipment: [{ type: 'dumbbells' }], settle: 'floor', tempo: [1.6, 0.4, 1.1, 0.5], cam: [0, 0.4, 0], span: 1.3, keys: verticalPress(pose, 45, Number(process.env.FPD ?? 12)),
  });
}

// ---------- Barbell glute bridge (reference video): shoulders on the floor, knees bent, the bar across the hips with the plates
// resting on the floor at the bottom; the hips drive up until the body is in line from the shoulders to the knees ----------
{
  const SHY = 0.09, ank = [Number(process.env.GBA ?? 0.27), 0.085, 0.16];
  const keys = [0, 0.33, 0.67, 1].map((u, i) => {
    const phi = lerp(Number(process.env.GBT ?? -121), -94, u), a = ax(phi), f = frontV(phi), sh = [-0.55, SHY];
    const hip = [sh[0] - a[0] * (M.torso - 0.05) - f[0] * 0.035, sh[1] - a[1] * (M.torso - 0.05) - f[1] * 0.035];
    const w = [hip[0] + f[0] * 0.1 + a[0] * Number(process.env.GBB ?? 0.08), hip[1] + f[1] * 0.1 + a[1] * Number(process.env.GBB ?? 0.08)];
    return { t: r3(i / 3), hip: R(hip), torso: r3(phi), anchor: 'shoulder', rel: 'hip', ankle: ank, toeOut: 10, kneePole: [1, 0.6, 0.15], bar: R(w), air: r3(lerp(0.014, 0.026, u * u)), elbow: [0.3, 0.6, 1], head: [r3(lerp(-30, -5, u)), 0] };
  });
  add('barbell-glute-bridge', 'Barbell Glute Bridge', 'Barbell', { equipment: [{ type: 'barbell', width: 0.3 }], settle: 'floor', tempo: [1.4, 0.5, 1.0, 0.5], cam: [-0.1, 0.4, 0], span: 1.4, keys });
}

// ---------- Reverse grip bent over row (reference video): the barbell row with an underhand grip, rowed to the lower stomach ----------
{
  const RA = [0, 0.085, 0.17], phi = Number(process.env.RGP ?? 42);
  const low = pullPose(phi, 0.82, 0.16, 0.24, BAR_CLEAR, RA);
  const a = ax(phi), f = frontV(phi), FR = 0.2;
  const s = Math.min(Math.max((low.grip[0] - low.hip[0] - FR * f[0]) / a[0], 0.18), 0.28);
  const top = [low.hip[0] + a[0] * s + f[0] * FR, low.hip[1] + a[1] * s + f[1] * FR];
  const mid = [(top[0] + low.grip[0]) / 2, (top[1] + low.grip[1]) / 2];
  const k = (t, bar, elbow) => ({ t, hip: low.hip, torso: phi, ankle: RA, toeOut: 8, bar: R(bar), grip: 'sup', thumbC: true, elbow });
  add('reverse-grip-bent-over-rows', 'Reverse Grip Bent-Over Rows', 'Barbell', {
    equipment: [{ type: 'barbell', width: 0.24 }], tempo: [1.4, 0.3, 1.0, 0.5], cam: [0, 0.8, 0], span: 1.0,
    keys: [k(0, top, [0.5, 1, 0.08]), k(0.5, mid, [0.7, 1, 0.1]), k(1, low.grip, [0.9, 0.6, 0.15])],
  });
}

// ---------- Dumbbell shrug (reference video): dumbbells hanging at the sides, palms in; the shoulders lift toward the ears ----------
{
  const hip = standHip(0.0, 0.86), phi = 3, sh = shoulder(hip, phi);
  const keys = [0, 0.5, 1].map((u, i) => {
    const up = lerp(0.055, 0, u);
    return { t: i / 2, hip, torso: phi, ankle: STANCE, toeOut: STANCE_TOE, shrug: r3(up), hand: R([sh[0] + 0.0, sh[1] + up - HANG * 0.985, Number(process.env.DSZ ?? 0.27)]), grip: 'neu', neuRef: 'front', elbow: [1, 0.2, 0.15] };
  });
  add('dumbbell-shrug', 'Dumbbell Shrug', 'Dumbbell', { equipment: [{ type: 'dumbbells' }], tempo: [1.0, 0.2, 0.9, 0.8], cam: [0, 1.0, 0], span: 1.0, keys });
}

// ---------- Seated dumbbell curl: sitting tall on the end of a flat bench, dumbbells curled with the elbows pinned ----------
{
  const hip = [0.05, 0.545], phi = -2, sh = shoulder(hip, phi);
  const seat = { hip, torso: phi, ankle: [0.52, 0.085, 0.15], toeOut: 6, kneePole: [1, 0.6, 0.12] };
  const thetas = [148, 122, 96, 70, 48, 30];
  const keys = thetas.map((th, i) => ({ t: r3(i / (thetas.length - 1)), ...seat, hand: curlGrip(sh, th, Number(process.env.SDZ ?? 0.34), 0.03 + 0.07 * Math.max(0, (th - 90) / 58)), grip: 'sup', gripRoll: r3(-Number(process.env.SDR ?? 75) * (1 - smooth(30, 110, th))), elbow: [1, 0.35, 0.15] }));   // palms turn up as the dumbbells rise (neutral at the bottom, clear of the thighs)
  add('seated-dumbbell-curl', 'Seated Dumbbell Curl', 'Dumbbell', {
    equipment: [{ type: 'bench', x: -0.36, top: 0.44 }, { type: 'dumbbells' }], tempo: [1.5, 0.2, 1.0, 0.4], cam: [0, 0.9, 0], span: 1.05, keys,
  });
}

// ---------- Lying triceps press (Alan's reference video): the skullcrusher with a straight barbell and a slightly wider grip; the bar
// lowers past the forehead to just behind the top of the head ----------
{
  const s = shoulder(LIE.hip, LIE.torso), tilt = rad(Number(process.env.LTT ?? 12)), E = [s[0] - Math.sin(tilt) * M.upperArm, s[1] + Math.cos(tilt) * M.upperArm], L = M.forearm + 0.065;
  add('lying-triceps-press', 'Lying Triceps Press', 'Barbell', {
    equipment: [FLAT, { type: 'barbell', width: 0.15 }], tempo: [1.6, 0.2, 1.1, 0.5], cam: [-0.15, 0.75, 0], span: 1.3,
    keys: [6, 34, 62, 86, Number(process.env.LTF ?? 96)].map((fl, i) => { const t = tilt + rad(fl); return { t: r3(i / 4), ...LIE, bar: R([E[0] - Math.sin(t) * L, E[1] + Math.cos(t) * L]), air: 0.01, elbow: [0.2, -1, 0.15] }; }),
  });
}


// ==================== Batch 8 (GIF-only exercises in system routines, plus Alan's reference videos, 6 Dec 2026) ====================
const B8_START = EX.length;
// Smith machine squat (reference video): the back squat with the bar locked in vertical rails; feet a little ahead of the bar,
// so the torso stays more upright than a free squat
{ const keys = [], BX = Number(process.env.SMX ?? -0.05);
  for (const u of [0, 0.25, 0.5, 0.75, 1]) {
    const s_ = rad(lerp(3, 22, u)), th = rad(lerp(3, 96, u));
    const k = [M.shin * Math.sin(s_), ANKLE[1] + M.shin * Math.cos(s_)], h = [k[0] - M.thigh * Math.sin(th), k[1] + M.thigh * Math.cos(th)];
    const bx = (p) => h[0] + (M.torso - 0.04) * Math.sin(p) - 0.06 * Math.cos(p);
    const BXu = BX + Number(process.env.SMC ?? 0.06) * (0.5 - u);   // the body's measured back moves the bar ~9 cm over the rep: aim against it so the bar runs straight in the rails
    let lo = rad(-20), hi = rad(80); for (let i = 0; i < 40; i++) { const m = (lo + hi) / 2; bx(m) < BXu ? (lo = m) : (hi = m); }
    keys.push({ t: u, hip: R(h), torso: Math.round(deg((lo + hi) / 2) * 10) / 10, ankle: [0, 0.085, 0.17], toeOut: 12, elbow: R([1.0, lerp(0.85, 0.95, u), lerp(0.9, 0.8, u)]), elbowW: 1, wristExt: 0 });
  }
  add('smith-machine-squat', 'Smith Machine Squat', 'Machine', {
    equipment: [{ type: 'barbell', attach: 'back', offset: 0.06, width: 0.3, smith: { x: BX, top: 2.1 } }], tempo: [1.6, 0.3, 1.2, 0.6], cam: [0, 0.85, 0], span: 1.2, keys });
}
// Sumo deadlift (reference video): very wide stance with the toes turned well out, hands inside the knees, chest up; the torso
// stays more upright than a conventional pull
{ const SA = [0, 0.085, Number(process.env.SUZ ?? 0.31)];
  add('sumo-deadlift', 'Sumo Deadlift', 'Barbell', {
    equipment: [{ type: 'barbell', width: Number(process.env.SUG ?? 0.165) }], tempo: [1.4, 0.4, 1.3, 0.6], cam: [0, 0.7, 0], span: 1.1,
    keys: pullKeys(JSON.parse(process.env.SUC ?? '[[0,0,0.878,0.04],[0.3,12,0.84,0.04],[0.6,26,0.74,0.04],[0.8,34,0.66,0.04],[1,42,0.585,0.04]]'), Number(process.env.SUG ?? 0.165), JSON.parse(process.env.SUCT ?? '[0.145, 0.155, 0.085, 0.055, 0.043, 0.05, 0.054, 0.053, 0.029, 0.006, 0]'),
      (P) => ({ bar: P.grip, toeOut: 32, kneePole: JSON.parse(process.env.SUKP ?? '[1, 0.05, 1.2]'), elbow: [1, 0.2, 0.05] }), 9, SA, Number(process.env.SUKS ?? 0.4)),   // legs are out to the sides, so the bar hangs straight under the shoulders (no shin clearance push)
  });
}
// Stiff-legged dumbbell deadlift (reference video): knees almost locked, a deep hip hinge with the dumbbells hanging in front
// of the shins
add('stiff-legged-dumbbell-deadlift', 'Stiff-Legged Dumbbell Deadlift', 'Dumbbell', {
  equipment: [{ type: 'dumbbells' }], tempo: [1.8, 0.3, 1.2, 0.5], cam: [0, 0.75, 0], span: 1.05,
  keys: pullKeys([[0, 0, 0.88, 0.035], [0.4, 34, 0.879, 0.09], [0.75, 62, 0.876, 0.11], [1, Number(process.env.SDP ?? 80), 0.873, 0.12]], 0.2, JSON.parse(process.env.SDCT ?? '[0.2, 0.091, 0.006, 0, 0, 0, 0, 0, 0, 0, 0]'),
    (P) => ({ hand: [P.grip[0], P.grip[1], 0.2], toeOut: 6, elbow: [1, 0.2, 0.15] })),
});
// Calf press on the leg press: legs straight on the platform, balls of the feet on its lower edge; the ankles push the
// platform out and let it back, nothing else moves
{ const d = 0.865, e = 0.02, s_ = Math.sqrt(d * d - e * e), R2 = Math.SQRT1_2, ank = R([R2 * s_ + R2 * e, 0.5 + R2 * s_ - R2 * e, 0.16]);
  const F = JSON.parse(process.env.CPF ?? '[148, 130, 112]'), BALL = 0.135;   // heels dropped a little (stretch) -> up on the balls (ankles pointed)
  add('calf-press-on-the-leg-press-machine', 'Calf Press On The Leg Press Machine', 'Machine', {
    equipment: [{ type: 'legPress45', backrest: 62, hip: [0, 0.5], feetOffset: 0.035, ballEdge: Number(process.env.CPE ?? 0.37), plates: [0.225] }], tempo: [1.0, 0.5, 0.9, 0.6], cam: [0.3, 0.65, 0], span: 1.3,
    keys: F.map((f, i) => ({ t: r3(i / (F.length - 1)), hip: [0, 0.5], torso: -62, ankle: ank, foot: f, kneePole: [-0.4, 1, 0.3], elbow: [1, 0.2, 0.8],
      toeAim: 135, sled: r3(BALL * Math.sin(rad(135 - f)) * Number(process.env.CPS ?? 1)) })),   // the ball stays on the platform, which moves with it; the toes lie flat on it
  });
}
// Barbell lunge: the dumbbell lunge step with the bar across the upper back
{ const src = EX.find((x) => x.slug === 'dumbbell-lunges');
  add('barbell-lunge', 'Barbell Lunge', 'Barbell', {
    equipment: [{ type: 'barbell', attach: 'back', offset: 0.06, width: 0.3 }], tempo: [1.8, 0.3, 1.5, 0.5], cam: [0, 0.95, 0], span: 1.6,
    keys: src.motion.keys.map((k) => { const { hand, grip, neuRef, ...rest } = k; return { ...rest, elbow: [1.0, 0.9, 0.85], elbowW: 1, wristExt: 0 }; }),
  });
}
// Concentration curl (reference video): sitting on the end of a bench leaning forward, feet wide, the back of the right upper
// arm braced on the inside of the right thigh; only the forearm moves. Left hand on the left knee.
{ const hip = [0.0, 0.53], phi = Number(process.env.CCP ?? 48), sh = shoulder(hip, phi);
  const seat = { hip, torso: phi, ankle: [0.46, 0.085, 0.3], toeOut: 24, kneePole: [1, 0.2, 0.7] };
  const ET = JSON.parse(process.env.CCET ?? '[0.25, 0.6, 0.19]'), E = add3([sh, 1], [unit([ET[0] - sh[0], ET[1] - sh[1], ET[2] - sh[2]]), M.upperArm]);   // (Alan 7 Dec) elbow pressed into the inside of the right thigh, toward the knee
  const A = JSON.parse(process.env.CCA ?? '[18, 44, 68, 90, 106]'), L = M.forearm + 0.07;
  add('concentration-curls', 'Concentration Curls', 'Dumbbell', {
    equipment: [{ type: 'bench', x: -0.41, top: 0.44 }, { type: 'dumbbells', side: 'r' }], tempo: [1.4, 0.3, 1.1, 0.4], cam: [0.1, 0.8, 0], span: 1.1,
    keys: A.map((a, i) => { const t = rad(a), CI = rad(Number(process.env.CCI ?? 30)), d = unit([Math.sin(t) * Math.cos(CI), -Math.cos(t), -Math.sin(t) * Math.sin(CI)]);   // curls about 45 deg across toward the left shoulder
      return { t: r3(i / (A.length - 1)), ...seat, hand: { l: R(JSON.parse(process.env.CCL ?? '[0.39, 0.6, -0.33]')), r: R(add3([E, 1], [d, L])) }, flat: [0, -1, 0, 1, 0, 0], grip: 'sup', neuRef: 'key', handAxis: R([-Math.sin(CI), 0, -Math.cos(CI)]), elbow: { l: [0.2, 0.6, -1], r: JSON.parse(process.env.CCE ?? '[1, 0.1, 0.15]') }, head: [12, 0] }; }),
  });
}
// Leverage incline chest press (reference video, plate-loaded; Alan 7 Dec: seat upright so the press itself runs on the incline): the handles start by the upper chest and are
// pressed up and forward on levers that swing from an axle behind and above the head
{ const hip = [0, 0.56], phi = Number(process.env.LIP ?? -14), sh = shoulder(hip, phi), f = frontV(phi), a = ax(phi), HZ = 0.25;
  const LIS = Number(process.env.LIS ?? 0.18), S = [sh[0] + f[0] * LIS - a[0] * 0.09, sh[1] + f[1] * LIS - a[1] * 0.09], dir = [Math.cos(rad(Number(process.env.LID ?? 50))), Math.sin(rad(Number(process.env.LID ?? 50)))];
  const X = [S[0] + dir[0] * 0.44, S[1] + dir[1] * 0.44], mid = [(S[0] + X[0]) / 2, (S[1] + X[1]) / 2], perp = [-dir[1], dir[0]];
  const P = [mid[0] + perp[0] * Number(process.env.LIR ?? 0.85), mid[1] + perp[1] * Number(process.env.LIR ?? 0.85)];
  const R0 = Math.hypot(S[0] - P[0], S[1] - P[1]), aS = Math.atan2(S[1] - P[1], S[0] - P[0]), aX = Math.atan2(X[1] - P[1], X[0] - P[0]);
  const keys = [0, 1 / 3, 2 / 3, 1].map((u) => { const q = lerp(aX, aS, u);
    return { t: r3(u), hip, torso: phi, ankle: [0.42, 0.085, 0.2], toeOut: 12, kneePole: [1, 0.5, 0.25], hand: R([P[0] + R0 * Math.cos(q), P[1] + R0 * Math.sin(q), r3(lerp(0.22, HZ, u))]), grip: 'pro', elbow: [0.6, 0.15, 1] }; });
  const bk = [-f[0], -f[1]], back = [hip[0] + a[0] * 0.36 + bk[0] * 0.14, hip[1] + a[1] * 0.36 + bk[1] * 0.14], BZ = 0.5, PX = P[0];
  const rods = [
    [0.04, 0.03, 0, 0.04, hip[1] - 0.19, 0, 0.05, 'frame'], [0.04, 0.03, -0.3, 0.04, 0.03, 0.3, 0.04, 'frame'],
    [back[0] - 0.05, hip[1] - 0.17, 0, 0.04, hip[1] - 0.17, 0, 0.035, 'frame'], [back[0] - 0.05, hip[1] - 0.17, 0, back[0] - 0.08, back[1] + 0.2, 0, 0.035, 'frame'],
    [PX - 0.25, 0.03, -BZ, PX + 0.25, 0.03, -BZ, 0.04, 'frame'], [PX - 0.25, 0.03, BZ, PX + 0.25, 0.03, BZ, 0.04, 'frame'], [-0.1, 0.03, -BZ, -0.1, 0.03, BZ, 0.045, 'frame'],
    [PX - 0.25, 0.03, -BZ, -0.1, 0.03, -BZ, 0.04, 'frame'], [PX - 0.25, 0.03, BZ, -0.1, 0.03, BZ, 0.04, 'frame'],
    [PX, 0.03, -BZ, PX, P[1], -BZ, 0.045, 'frame'], [PX, 0.03, BZ, PX, P[1], BZ, 0.045, 'frame'], [PX, P[1], -BZ - 0.03, PX, P[1], BZ + 0.03, 0.035, 'steel'],
  ];
  const boxes = [[0.04, hip[1] - 0.145, 0, 0.42, 0.08, 0.4, 0, 'pad'], [back[0], back[1], 0, 0.07, 0.8, 0.36, -phi, 'pad']];
  add('leverage-incline-chest-press', 'Leverage Incline Chest Press', 'Machine', {
    equipment: [{ type: 'parts', seat: true, boxes, rods }, { type: 'leverArms', pivot: [PX, P[1], 0.46], hl: 0.075, armR: 0.026, plates: { at: 0.2, r: [0.225, 0.2] } }],
    tempo: [1.6, 0.3, 1.1, 0.5], cam: [0, 1.05, 0], span: 1.8, keys,
  });
}


// ---------- Batch 8, floor and bodyweight group ----------
// Lying floor-ab helpers: hip from a back contact point that stays on the floor (the torso rocks about it); the back of the
// head (the head key tilts it, negative = chin toward the chest), and a foot held at a relaxed angle to the shin
const rockHip = (C, dB, phi) => { const a = ax(phi); return [C[0] - a[0] * dB, C[1] - a[1] * dB]; };
const backOfHead = (hip, phi, tilt) => {
  const s = shoulder(hip, phi), a = ax(phi), f = frontV(phi), n0 = unit([a[0] + f[0] * 0.2, a[1] + f[1] * 0.2, 0]), bk = [-f[0], -f[1], 0];
  const t = rad(tilt), n = unit([n0[0] * Math.cos(t) + bk[0] * Math.sin(t), n0[1] * Math.cos(t) + bk[1] * Math.sin(t), 0]);
  const nb = [-n[1], n[0], 0];   // perpendicular to the neck, toward the back of the head when lying face up
  const hp = [s[0] + n[0] * 0.2 + f[0] * 0.015, s[1] + n[1] * 0.2 + f[1] * 0.015];
  return { hp, n, back: (nb[0] * bk[0] + nb[1] * bk[1] > 0 ? nb : [-nb[0], -nb[1], 0]) };
};
// Reverse crunch (Alan's reference video): on the back, fingers laced behind the head with the elbows about halfway between out to
// the sides and up, head and shoulders held curled up; knees bent, shins never lower than level; the lower abs roll the hips up
// off the floor and bring the knees in toward the chest, the upper back stays down
{ const C = [Number(process.env.RCC ?? -0.3), 0.11], dB = Number(process.env.RCD ?? 0.38);
  const ta = JSON.parse(process.env.RCTA ?? '[158, 236]'), sh = JSON.parse(process.env.RCSH ?? '[96, 92]'), ph = JSON.parse(process.env.RCPH ?? '[-90, -91]');
  const HT = JSON.parse(process.env.RCHT ?? '[-12, -58]');
  const keys = [0, 0.25, 0.5, 0.75, 1].map((u) => { const e = u * u * (3 - 2 * u), phi = lerp(ph[0], ph[1], e), hip = rockHip(C, dB, phi), T = lerp(ta[0], ta[1], e), S = lerp(sh[0], sh[1], e), ht = lerp(HT[0], HT[1], e);
    // (Alan 8 Dec) palms cup the back and sides of the skull: each palm's middle sits on the head's surface, back and out to its
    // side (radial r in the back/side plane), palm facing the head's centre, fingers wrapping round toward the midline
    const H = backOfHead(hip, phi, ht), RH = Number(process.env.RCRH ?? 0.105), CA = Number(process.env.RCCA ?? 0.62), CB = Math.sqrt(1 - CA * CA), HUP = Number(process.env.RCHU ?? 0.02);
    const hand = (sd) => R([H.hp[0] + H.back[0] * CA * RH + H.n[0] * HUP, H.hp[1] + H.back[1] * CA * RH + H.n[1] * HUP, sd * CB * RH]);
    const fdv = unit([H.back[0] * CB + H.n[0] * 0.35, H.back[1] * CB + H.n[1] * 0.35, -CA]);
    const FX = JSON.parse(process.env.RCF ?? '[2, 40]');   // lower back rounds: the hips and glutes curl up and in (Alan 8 Dec)
    return { t: r3(u), hip: R(hip), torso: r3(phi), flex: r3(lerp(FX[0], FX[1], e)), anchor: 'shoulder', ankle: [hip[0] + 0.4, hip[1] + 0.4, 0.12], fk: [r3(T), r3(T - S)], foot: r3(S - Number(process.env.RCFA ?? 12)), toeOut: 0,
      hand: { l: hand(-1), r: hand(1) }, flat: [r3(-H.back[0] * CA), r3(-H.back[1] * CA), r3(-CB), r3(fdv[0]), r3(fdv[1]), r3(fdv[2])], cup: true, cupF: JSON.parse(process.env.RCCF ?? '[10, 14, 8]'), cupT: JSON.parse(process.env.RCCT ?? '[-25, 0, 0]'), handHead: JSON.parse(process.env.RCHH ?? '[0.55, 0.03, 0.03, 0.35]'), elbow: (() => { const E0 = JSON.parse(process.env.RCE ?? '[0, -1, 0.45]'), E1 = JSON.parse(process.env.RCE1 ?? '[0.6, -1, 0.3]'); return E0.map((v, j) => r3(lerp(v, E1[j], e))); })(), head: [r3(ht), 0] }; });   // the elbows come forward toward the knees with the crunch
  add('reverse-crunch', 'Reverse Crunch', 'Bodyweight', {
    equipment: [], settle: 'floor', backFloor: true, flexAt: Number(process.env.FLA ?? 0.48), tempo: [1.1, 0.3, 1.2, 0.4], cam: [-0.1, 0.35, 0], span: 1.6, keys: evenKeys(keys, 13),
  });
}
// Bent-knee hip raise (Alan's reference video): on the back, arms long by the sides with the palms flat, head down; knees bent with
// the feet just off the floor; the hips and glutes curl up off the floor and the thighs come in almost to the chest while the
// upper back stays down and the head lifts a little. Ankles at a relaxed angle, not pointed.
{ const C = [Number(process.env.BKC ?? -0.3), Number(process.env.BKY ?? 0.11)], dB = Number(process.env.BKD ?? 0.34), hands = { l: [Number(process.env.FAX ?? 0.09), 0.012, -Number(process.env.FAZ ?? 0.4)], r: [Number(process.env.FAX ?? 0.09), 0.012, Number(process.env.FAZ ?? 0.4)] };
  const ta = JSON.parse(process.env.BKTA ?? '[128, 232]'), sh = JSON.parse(process.env.BKSH ?? '[62, 150]'), ph = JSON.parse(process.env.BKPH ?? '[-90, -90]');
  const keys = [0, 0.25, 0.5, 0.75, 1].map((u) => { const e = u * u * (3 - 2 * u), phi = lerp(ph[0], ph[1], e), hip = rockHip(C, dB, phi), T = lerp(ta[0], ta[1], e), S = lerp(sh[0], sh[1], e);
    // arms lie along the floor: each palm sits a straight arm's length from this key's shoulder (back of the arm on the floor)
    const shp = shoulder(hip, phi), HZ2 = Number(process.env.BKHZ ?? 0.3), dy = shp[1] - 0.03 - Number(process.env.BKDY ?? 0.045), rx = Math.sqrt(Math.max((HANG * Number(process.env.BKHR ?? 0.93)) ** 2 - dy * dy - (HZ2 - M.shoulderZ) ** 2, 0));
    const hnd = { l: R([shp[0] + rx, 0.012, -HZ2]), r: R([shp[0] + rx, 0.012, HZ2]) };
    const FX = JSON.parse(process.env.BKF ?? '[0, 40]');   // lower back rounds: glutes on the floor at rest, curling up and in (Alan 8 Dec)
    return { t: r3(u), hip: R(hip), torso: r3(phi), flex: r3(lerp(FX[0], FX[1], e)), anchor: 'shoulder', ankle: [hip[0] + 0.6, hip[1] + 0.1, 0.12], fk: [r3(T), r3(T - S)], foot: r3(S - Number(process.env.BKFA ?? 10)), toeOut: 0,
      hand: hnd, contact: true, flat: [0, -1, 0, 1, 0, 0], elbow: JSON.parse(process.env.FAE ?? '[0, 1, 0.3]'), head: [r3(lerp(-4, Number(process.env.BKH ?? -30), e)), 0] }; });
  add('bent-knee-hip-raise', 'Bent-Knee Hip Raise', 'Bodyweight', {
    equipment: [], settle: 'floor', backFloor: true, flexAt: Number(process.env.FLA ?? 0.48), tempo: [1.1, 0.3, 1.2, 0.4], cam: [-0.1, 0.35, 0], span: 1.6, keys: evenKeys(keys, 13),
  });
}
// Dead bug (catalog GIF): on the back, arms straight up, hips and knees at 90 deg; the opposite arm and leg reach out long
// and low together, come back, then the other pair. One loop is one rep each side.
{ const hp = [0, 0.11], phi = -90, sh = shoulder(hp, phi), up = Number(process.env.DBU ?? 0.5);   // short of full reach: the body settles onto the floor
  const armUp = (z) => R([sh[0], sh[1] + up, z]), armOut = (z) => R([sh[0] - up * Math.cos(rad(Number(process.env.DBA ?? 14))), sh[1] + up * Math.sin(rad(Number(process.env.DBA ?? 14))), z]);
  const legUp = (z) => R([hp[0] + 0.43, hp[1] + 0.45, z]), legOut = (z) => R([hp[0] + Number(process.env.DBL ?? 0.8) * Math.cos(rad(Number(process.env.DBLA ?? 22))), hp[1] + Number(process.env.DBL ?? 0.8) * Math.sin(rad(Number(process.env.DBLA ?? 18))), z]);
  // each side reaches out over its half of the cycle as sin^2: no speed at rest or at full reach, so the reversal is smooth
  const mixP = (p, q, f) => R(p.map((v, j) => v + (q[j] - v) * f));
  const DBF = JSON.parse(process.env.DBF ?? '[48, 75]');
  const K = (t) => { const sn = Math.sin(2 * Math.PI * t), fr = sn > 0 ? sn * sn : 0, fl = sn < 0 ? sn * sn : 0;
    return { t: r3(t), hip: hp, torso: phi,
      ankle: { l: mixP(legUp(-0.12), legOut(-0.12), fl), r: mixP(legUp(0.12), legOut(0.12), fr) },
      foot: [r3(lerp(DBF[0], DBF[1], fl)), r3(lerp(DBF[0], DBF[1], fr))], toeOut: [0, 0], kneePole: { l: [0, 1, 0], r: [0, 1, 0] },   // (Alan's reference) tabletop foot pointed a little more than the reaching leg's
      hand: { l: mixP(armUp(-0.2), armOut(-0.2), fr), r: mixP(armUp(0.2), armOut(0.2), fl) }, elbow: { l: [0, 0.2, -1], r: [0, 0.2, 1] }, relax: true, head: [-8, 0] }; };
  add('dead-bug', 'Dead Bug', 'Bodyweight', {
    equipment: [], settle: 'floor', loop: true, tempo: [2.6, 0.2, 2.6, 0.2], cam: [-0.1, 0.4, 0], span: 1.6,
    keys: Array.from({ length: 17 }, (_, i) => K(i / 16)),
  });
}
// Mountain climbers (catalog GIF): push-up top position, hands under the shoulders; the knees drive in toward the chest one at a
// time while the other foot stays back on the toes. The hips pike up a little as a knee comes in (shoulders stay over the hands)
// and the foot lifts off on its way forward, so the knee swings through under the chest instead of scraping the floor.
{ const ank = [-0.95, FLOOR_ANK, 0.13], top = floorBody(ank, Number(process.env.MCL ?? 17)), hand = [r3(top.sh[0] + 0.02), 0.012, 0.25];
  const MKZ = Number(process.env.MKZ ?? 0.05);
  const PK = Number(process.env.MCP ?? -3), PB = Number(process.env.MCB0 ?? 9);   // knee fully in: hips sink a little (upper body still)
  const pose = (pk) => { const phi = top.phi + pk, a = ax(phi), f = frontV(phi);
    return { hip: R([top.sh[0] - a[0] * (M.torso - 0.05) - f[0] * 0.035, top.sh[1] - a[1] * (M.torso - 0.05) - f[1] * 0.035]), torso: r3(phi) }; };
  const back = (z) => [r3(ank[0] + Number(process.env.MCB ?? 0.06)), FLOOR_ANK + 0.015, z];   // inside full leg reach (the split-stance clamp would drop the hips)
  const tuck = (h, z) => [h[0] - Number(process.env.MCX ?? 0.12), Number(process.env.MCY ?? 0.2), z];
  // each knee drives in over its half of the cycle as sin^2 (no speed at rest or at the chest); the foot lifts on an arc on the way,
  // and the hips pike most mid-swing, when the thigh passes vertical
  const bez = (p, q, r, f) => p.map((v, j) => (1 - f) * (1 - f) * v + 2 * f * (1 - f) * q[j] + f * f * r[j]);
  const K = (t) => { const sn = Math.sin(2 * Math.PI * t), dr = sn > 0 ? sn * sn : 0, dl = sn < 0 ? sn * sn : 0, d = Math.max(dr, dl);
    const dp = Number(process.env.MCPM ?? 5) * Math.sin(Math.PI * d) + PK * d * d, P = pose(PB + dp);   // hips held a little high the whole time; only a small rise and dip on top
    const foot = (sd, f) => { const z = sd === 'l' ? -0.13 : 0.13, zf = (sd === 'l' ? -1 : 1) * Number(process.env.MCZ ?? 0.17), b0 = back(z), t0 = tuck(P.hip, zf);
      return R(bez(b0, [lerp(b0[0], t0[0], 0.45), Number(process.env.MCM ?? 0.32), lerp(z, zf, 0.5)], t0, f)); };
    return { t: r3(t), ...P, hand, contact: true, flat: [0, -1, 0, 1, 0, 0.1], elbow: [1, 0.25, 0.75], ankle: { l: foot('l', dl), r: foot('r', dr) },
      foot: [dl, dr].map((f) => r3(lerp(-72, Number(process.env.MCFT ?? -130), Math.sin(Math.PI / 2 * f)))), /* (Alan's reference) the swing ankle points most with the knee in, then flexes back onto bent toes */ toeOut: [4, 4], kneePole: { l: [1.5, -0.6, -MKZ], r: [1.5, -0.6, MKZ] }, head: [r3(Number(process.env.MCHD ?? 1) * dp), 0] }; };   /* the head counters the small torso tilt so it stays still (Alan 7 Dec) */
  add('mountain-climbers', 'Mountain Climbers', 'Bodyweight', {
    equipment: [], loop: true, tempo: [1.4, 0.05, 1.4, 0.05], cam: [-0.25, 0.4, 0], span: 1.6,
    keys: Array.from({ length: 25 }, (_, n) => K(n / 24)),
  });
}
// Bench dips (catalog GIF): hands on the edge of a bench behind the hips, fingers forward, knees bent with the feet flat;
// the elbows bend straight back and the hips drop in front of the bench, then press back up
{ const BX = -0.4, BT = 0.44, HX = -0.27, hand = { l: [HX, BT + 0.012, -0.2], r: [HX, BT + 0.012, 0.2] };
  // (Alan's reference videos) the shoulders drop nearly straight down, the back just clearing the bench edge; the elbows go back
  // behind the hands; shins upright
  const S0 = JSON.parse(process.env.BDS0 ?? '[-0.21, 0.93]'), S1 = JSON.parse(process.env.BDS1 ?? '[-0.12, 0.7]');
  add('bench-dips', 'Bench Dips', 'Bodyweight', {
    equipment: [{ type: 'parts', ...benchParts(BX, 0, 1.15, BT, true) }], tempo: [1.4, 0.2, 1.0, 0.4], cam: [0, 0.6, 0], span: 1.3,
    keys: [0, 1 / 3, 2 / 3, 1].map((u, i) => { const e = u * u * (3 - 2 * u), phi = lerp(-7, 2, e), a = ax(phi), f = frontV(phi), sh = [lerp(S0[0], S1[0], e), lerp(S0[1], S1[1], u)];
      const hip = [sh[0] - a[0] * (M.torso - 0.05) - f[0] * 0.035, sh[1] - a[1] * (M.torso - 0.05) - f[1] * 0.035];
      return { t: r3(i / 3), anchor: 'shoulder', hip: R(hip), torso: r3(phi), ankle: [Number(process.env.BDA ?? 0.3), 0.085, 0.13], toeOut: 6, kneePole: [1, 0.5, 0.1], hand, contact: true,
        flat: [0, -1, 0, 1, 0, 0], elbow: JSON.parse(process.env.BDE ?? '[-0.3, 1, 0.2]'), head: [4, 0] }; }),
  });
}

// ---------- Batch 8, bands and machines ----------
// Long resistance band with handles, standing on it: it rises from under the outside of each foot to a handle
// (Alan 7 Dec) one tube band: flat under both soles, out past the outside edge of each foot, then straight up to each handle
const footBands = (x = 0.04, side = null) => ({ type: 'band', handles: true, wrap: true, ...(side ? { apexSide: side, apexLen: Number(process.env.SWAL ?? 0.14), ringForearm: { dir: JSON.parse(process.env.SWRD ?? '[-0.4, 0, 1]'), at: Number(process.env.SWRA ?? 0.6), r: Number(process.env.SWRR ?? 0.055) }, ...(process.env.SWSD ? { seed: JSON.parse(process.env.SWSD) } : {}) } : {}), w: 0.012, color: '#2f6fb3', bands: [-1, 1].map((sg, i) => ({ a: [x, -0.012, sg * Number(process.env.FBZ ?? 0.24)], under: [[x, -0.012, 0]], hand: i })) });
const STAND = { hip: [0, 0.944], torso: 3, ankle: [0, 0.085, 0.17], toeOut: 12 };
// Shoulder press with bands (catalog GIF): standing on the band, handles from the shoulders to straight overhead
{ const src = LEG['dumbbell-shoulder-press'], k0 = src.motion.keys[0], from = shoulder(k0.hip, k0.torso), to = shoulder(STAND.hip, STAND.torso);
  // (Alan 7 Dec) a loop band: flat under both feet, up the outside of the body to the fists, across the top between them
  add('shoulder-press-with-bands', 'Shoulder Press - With Bands', 'Bands', {
    equipment: [{ type: 'band', loop: { x: Number(process.env.SBX ?? 0.04), z: Number(process.env.SBZ ?? 0.25) }, w: 0.014, color: '#c98a2c' }], tempo: [1.4, 0.3, 1.1, 0.5], cam: [0, 1.15, 0], span: 1.2,
    keys: src.motion.keys.map((k) => ({ ...k, ...STAND, kneePole: undefined, hand: R([k.hand[0] - from[0] + to[0] + 0.01, k.hand[1] - from[1] + to[1], k.hand[2]]) })),
  });
}
// Squats with bands (Alan's reference): standing on one tube band, fists at the front of the shoulders through the squat
{ const src = EX.find((x) => x.slug === 'bodyweight-squat');
  add('squats-with-bands', 'Squats with Bands', 'Bands', {
    equipment: [footBands(Number(process.env.SWX ?? 0.0), JSON.parse(process.env.SWS ?? '[-2.5, 0, 0.3]'))], tempo: [1.6, 0.3, 1.2, 0.6], cam: [0, 0.85, 0], span: 1.1,
    keys: src.motion.keys.map((k) => { const s_ = shoulder(k.hip, k.torso), f = frontV(k.torso), a = ax(k.torso);
      const { flat, ...rest } = k; return { ...rest, hand: R([s_[0] + f[0] * Number(process.env.SWF ?? 0.14) + a[0] * Number(process.env.SWA ?? 0.0), s_[1] + f[1] * Number(process.env.SWF ?? 0.14) + a[1] * Number(process.env.SWA ?? 0.0), 0.23]), grip: process.env.SWG ?? 'pro', neuRef: process.env.SWN ?? 'front', elbow: JSON.parse(process.env.SWE ?? '[1, -0.3, 0.5]'), wristExt: Number(process.env.SWW ?? -40) }; }),
  });
}
// Bench press with bands (Alan's reference video): lying on a flat bench, one tube band runs flat on the floor under the bench's
// base rail (under the shoulders) and straight up each side to a handle, bending round the back of the upper arm when it presses
// on it; the dumbbell bench press path
{ const src = LEG['dumbbell-bench-press'], AX = Number(process.env.BBX ?? -0.35), RY = 0.065, RR = 0.035, W = 0.012;
  // (Alan 7 Dec) the band wraps the underside of the base rail (round tube) and runs straight up from its sides, bending round the
  // pad's edge or the back of the upper arm only where it actually presses on them
  const ED = [[[-0.8, 0.4, -0.15], [0.4, 0.4, -0.15], 0.04], [[-0.8, 0.4, 0.15], [0.4, 0.4, 0.15], 0.04]];
  add('bench-press-with-bands', 'Bench Press with Bands', 'Bands', {
    equipment: [{ type: 'bench', x: -0.2, top: 0.44, railY: 0.065 }, { type: 'band', handles: true, wrap: true, wrapDepth: Number(process.env.BWD ?? 2), edges: ED, apexOut: 0, apexLen: Number(process.env.BBL ?? 0.1), apexSide: JSON.parse(process.env.BBS ?? '[-0.4, 0, 0.8]'), w: W, color: '#2f6fb3', bands: [-1, 1].map((sg, i) => { const c = (deg_) => [AX, r3(RY - Math.cos(rad(deg_)) * (RR + W)), r3(sg * Math.sin(rad(deg_)) * (RR + W))];
      return { a: c(90), under: [c(60), c(30), c(0)], hand: i, edgeY: Number(process.env.BEY ?? 0.45), edgeZ: r3(0.15 + W + Number(process.env.BEZ ?? 0.008)) }; }) }],   // straight up from the rail; bends on the pad edge only if it reaches it
    tempo: [1.6, 0.3, 1.1, 0.5], cam: [-0.1, 0.65, 0], span: 1.2, keys: src.motion.keys.map((k) => ({ ...k })),
  });
}
// Band-assisted pull-up (Alan's reference GIF): parallel handles on a power tower, palms facing each other; a band looped over
// the crossbar and under both feet (Alan 7 Dec: feet in the loop, legs hanging nearly straight) takes some of the bodyweight
{ const HZ = 0.25, HX = 0.2, HY = BAR_Y, reach = Math.sqrt((HANG - 0.01) ** 2 - (HZ - M.shoulderZ) ** 2);
  const tower = { type: 'parts', rods: [...pullFrame(0).rods, [0, BAR_Y + 0.02, -0.62, 0, BAR_Y + 0.02, 0.62, 0.03, 'frame'],
    [0, BAR_Y + 0.02, -HZ, 0.44, BAR_Y + 0.02, -HZ, 0.016, 'steel'], [0, BAR_Y + 0.02, HZ, 0.44, BAR_Y + 0.02, HZ, 0.016, 'steel'],
    [0.44, BAR_Y + 0.02, -HZ - 0.01, 0.44, BAR_Y + 0.02, HZ + 0.01, 0.02, 'steel']] };
  const keys = [0, 0.25, 0.5, 0.75, 1].map((u, i) => {
    const phi = lerp(-14, -5, u), a = ax(phi), f = frontV(phi);
    const sh = [lerp(HX + 0.01, HX - 0.02, u), lerp(HY - 0.15, HY - reach * Number(process.env.PUR ?? 0.955), u ** 0.85)];
    const hip = [sh[0] - a[0] * (M.torso - 0.05) - f[0] * 0.035, sh[1] - a[1] * (M.torso - 0.05) - f[1] * 0.035], ank = [hip[0] + Number(process.env.BPX ?? -0.04), hip[1] - (M.thigh + M.shin) * Number(process.env.BPL ?? 0.97)];   // (Alan 7 Dec) feet in the band loop: legs hang nearly straight
    return { t: r3(i / 4), anchor: 'hands', hip: R(hip), torso: r3(phi), ankle: { l: [ank[0], ank[1], -0.06], r: [ank[0], ank[1], 0.06] }, foot: Number(process.env.BPF ?? -30), toeOut: 0,
      kneePole: { l: [1, 0, -0.02], r: [1, 0, 0.02] }, hand: [HX, HY - 0.0, HZ], grip: 'neu', thumbC: true, elbow: [r3(lerp(0.6, -0.3, u)), -0.2, 0.5], head: [r3(lerp(10, 0, u)), 0] };
  });
  // (Alan 7 Dec) the pull-up itself: overhand grip on a long straight bar, palms facing away; the band loops over the bar between
  // the hands and runs down the front of the legs, round the outside of the feet and under them
  const pu = EX.find((x) => x.slug === 'pullups'), BY = pu.motion.keys[0].bar[1];
  add('band-assisted-pull-up', 'Band Assisted Pull-Up', 'Bodyweight', {
    equipment: [...pu.motion.equipment, { type: 'band', w: 0.016, color: '#3f8f5a', wrap: true, footLoop: true, bands: [{ a: [0.0, BY + 0.03, -0.035], foot: 0 }, { a: [0.0, BY + 0.03, 0.035], foot: 1 }] }],
    tempo: pu.motion.tempo, cam: pu.motion.cam, span: pu.motion.span,
    keys: pu.motion.keys.map((k) => { const ax_ = [Number(process.env.BPX ?? 0.02), (M.thigh + M.shin) * Number(process.env.BPL ?? 0.97)];
      return { ...k, ankle: { l: [r3(k.hip[0] + ax_[0]), r3(k.hip[1] - ax_[1]), -0.06], r: [r3(k.hip[0] + ax_[0]), r3(k.hip[1] - ax_[1]), 0.06] }, foot: Number(process.env.BPF ?? -30), kneePole: { l: [1, 0, -0.02], r: [1, 0, 0.02] } }; }),
  });
}
// Leverage high row (catalog GIF, plate-loaded): seated with the thighs under a pad, both handles start high and in front with
// the arms long; the elbows pull down and back to the sides of the chest on levers that swing from an axle in front
{ const hip = [0, 0.5], phi = 6, sh = shoulder(hip, phi), HZ = 0.27;
  const LS = JSON.parse(process.env.LHS ?? '[0.3, 0.46]'), S = [sh[0] + LS[0], sh[1] + LS[1]], X = [sh[0] + 0.2, sh[1] - 0.12], mid = [(S[0] + X[0]) / 2, (S[1] + X[1]) / 2], d = unit([X[0] - S[0], X[1] - S[1], 0]);
  const P = [mid[0] - d[1] * -Number(process.env.LHR ?? 0.75), mid[1] + d[0] * -Number(process.env.LHR ?? 0.75)];
  const R0 = Math.hypot(S[0] - P[0], S[1] - P[1]), aS = Math.atan2(S[1] - P[1], S[0] - P[0]), aX = Math.atan2(X[1] - P[1], X[0] - P[0]);
  const keys = [0, 1 / 3, 2 / 3, 1].map((u) => { const q = lerp(aS, aX, u);
    return { t: r3(u), hip, torso: phi, ankle: [0.42, 0.085, 0.16], toeOut: 8, kneePole: [1, 0.5, 0.2], hand: R([P[0] + R0 * Math.cos(q), P[1] + R0 * Math.sin(q), r3(lerp(Number(process.env.LHZ0 ?? 0.21), HZ, u))]), grip: 'neu', neuRef: process.env.LHN ?? 'palmIn', elbow: (() => { const E0 = JSON.parse(process.env.LHE0 ?? '[0.5, -1, -0.1]'), E1 = JSON.parse(process.env.LHE ?? '[1, 0.6, -0.1]'), w_ = Math.min(u / Number(process.env.LHEU ?? 0.5), 1); return E0.map((v, j) => r3(lerp(v, E1[j], w_))); })() }; });   // (Alan 8 Dec) elbows point at the floor all the way: forward-down while the arms are up, down-back as they come in
  const BZ = 0.5, rods = [[0.02, 0.03, 0, 0.02, hip[1] - 0.17, 0, 0.05, 'frame'], [0.02, 0.03, -0.3, 0.02, 0.03, 0.3, 0.04, 'frame'],
    [P[0], 0.03, -BZ, P[0], P[1], -BZ, 0.045, 'frame'], [P[0], 0.03, BZ, P[0], P[1], BZ, 0.045, 'frame'], [P[0], P[1], -BZ - 0.03, P[0], P[1], BZ + 0.03, 0.035, 'steel'],
    [0.02, 0.03, 0, P[0], 0.03, 0, 0.045, 'frame'], [P[0], 0.03, -BZ, P[0], 0.03, BZ, 0.045, 'frame'],
    [0.42, 0.03, 0, 0.42, 0.66, 0, 0.035, 'frame']];
  const boxes = [[0.02, hip[1] - 0.135, 0, 0.42, 0.08, 0.4, 0, 'pad'], [0.36, 0.7, 0, 0.12, 0.08, 0.42, 0, 'pad']];
  add('leverage-high-row', 'Leverage High Row', 'Machine', {
    equipment: [{ type: 'parts', seat: true, boxes, rods }, { type: 'leverArms', pivot: [P[0], P[1], Number(process.env.LHZ ?? 0.6)], hl: Number(process.env.LHL ?? 0.12), armR: 0.026, plates: { at: -0.25, r: [0.225, 0.2] } }],
    tempo: [1.4, 0.4, 1.1, 0.5], cam: [0.1, 1.05, 0], span: 1.8, keys,
  });
}
// Decline close-grip bench to skull crusher (catalog GIF): on the decline bench, a close-grip press to the chest, back to lockout,
// then a skull crusher to the forehead and back; one loop is one of each
{ const dec = EX.find((x) => x.slug === 'decline-barbell-bench-press').motion, cg = EX.find((x) => x.slug === 'close-grip-barbell-bench-press').motion.keys, sk = EX.find((x) => x.slug === 'lying-triceps-press').motion.keys;
  const d0 = dec.keys[0];
  // each source bar position moved into the decline frame about that source's own hip and torso angle
  const T = (b, k) => { const rot = rad(d0.torso - k.torso), c = Math.cos(-rot), sn = Math.sin(-rot), v = [b[0] - k.hip[0], b[1] - k.hip[1]];
    return R([d0.hip[0] + v[0] * c - v[1] * sn, d0.hip[1] + v[0] * sn + v[1] * c]); };
  const base = { hip: d0.hip, torso: d0.torso, ankle: d0.ankle, foot: d0.foot, toeOut: d0.toeOut, kneePole: d0.kneePole, head: [Number(process.env.DSH ?? 22), 0] };   // (Alan 7 Dec) back of the head stays on the bench
  const mixA = (p, q, f) => p.map((v, j) => v + (q[j] - v) * f);
  const top = cg[0], chest = cg[cg.length - 1], skTop = sk[0], skBot = { ...sk[sk.length - 1], bar: [Number(process.env.SKX ?? -0.5), Number(process.env.SKY ?? 0.83)] };   // to the forehead, not past the head
  add('decline-close-grip-bench-to-skull-crusher', 'Decline Close-Grip Bench To Skull Crusher', 'Barbell', {
    equipment: [dec.equipment[0], { type: 'barbell', width: 0.17 }], loop: true, tempo: [3.2, 0.2, 3.2, 0.2], cam: dec.cam, span: dec.span,
    keys: (() => {
      // eased segments sampled densely (each starts and ends at rest): the press runs straight, the skull crusher follows the
      // source's arc round the elbows, so nothing cuts a corner and no reversal snaps
      const cr = (p0, p1, p2, p3, t) => 0.5 * (2 * p1 + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (-p0 + 3 * p1 - 3 * p2 + p3) * t * t * t);
      // a true skull crusher: the elbow stays put (one upper arm from the shoulder, one forearm-and-hand from the bar at lockout)
      // and the bar swings on the forearm toward the head by SKF degrees
      const P0 = T(skTop.bar, skTop), SH = shoulder(d0.hip, d0.torso), Lf = M.forearm + 0.072, Lu = Math.sqrt(Math.max(M.upperArm ** 2 - (M.shoulderZ - 0.17) ** 2, 0));
      const dx = P0[0] - SH[0], dy = P0[1] - SH[1], dd = Math.hypot(dx, dy), aa = (Lu * Lu - Lf * Lf + dd * dd) / (2 * dd), hh = Math.sqrt(Math.max(Lu * Lu - aa * aa, 0));
      const cands = [1, -1].map((sg) => [SH[0] + dx / dd * aa - sg * dy / dd * hh, SH[1] + dy / dd * aa + sg * dx / dd * hh]);
      const Ec = cands.sort((p, q) => q[0] - p[0])[0];   // the elbow on the feet side of the shoulder-to-bar line
      const a0 = Math.atan2(P0[1] - Ec[1], P0[0] - Ec[0]), FL = rad(Number(process.env.SKF ?? 75));
      const skPts = Array.from({ length: 9 }, (_, i) => { const q = a0 + FL * i / 8; return [Ec[0] + Lf * Math.cos(q), Ec[1] + Lf * Math.sin(q)]; });
      const skEl = skPts.map(() => skTop.elbow);
      const along = (P, f) => { const n = P.length - 1, x = Math.min(f * n, n - 1e-9), i = Math.floor(x), u = x - i, g = (j) => P[Math.max(0, Math.min(n, j))];
        return P[0].map((_, q) => cr(g(i - 1)[q], g(i)[q], g(i + 1)[q], g(i + 2)[q], u)); };
      const tB0 = T(top.bar, top), tB = mixA(tB0, T(chest.bar, chest), Number(process.env.SKT ?? 0.06)), cB0 = T(chest.bar, chest), cB = [cB0[0], cB0[1] + Number(process.env.SKC ?? 0.03)];   /* just off the chest, so the torso clamp never grabs the bar */
      const seg = [[0, 0.17, (f) => [mixA(tB, cB, f), mixA(top.elbow, chest.elbow, f)]], [0.17, 0.34, (f) => [mixA(cB, tB, f), mixA(chest.elbow, top.elbow, f)]],
        [0.34, 0.5, (f) => [mixA(tB, skPts[0], f), mixA(top.elbow, skEl[0], f)]], [0.5, 0.67, (f) => [along(skPts, f), along(skEl, f)]],
        [0.67, 0.84, (f) => [along(skPts, 1 - f), along(skEl, 1 - f)]], [0.84, 1, (f) => [mixA(skPts[0], tB, f), mixA(skEl[0], top.elbow, f)]]];
      return Array.from({ length: 51 }, (_, n) => { const t = n / 50, [a0, a1, fn] = seg.find((q) => t <= q[1] + 1e-9), f = 0.5 - 0.5 * Math.cos(Math.PI * (t - a0) / (a1 - a0));
        const [bar, elbow] = fn(f); return { t: r3(t), ...base, bar: R(bar), elbow: elbow.map(r3) }; });
    })(),
  });
}

// Even key spacing for unevenly timed keys: the engine's Catmull-Rom treats every key gap as the same length, so uneven gaps
// change speed abruptly at each key. This samples a time-aware Hermite curve (tangents from the real key times) at n even
// steps. Numbers, arrays and per-side {l, r} values are smoothed; anything else comes from the nearest earlier key.
function evenKeys(keys, n, loop = false) {
  const N = keys.length, T = keys.map((k) => k.t);
  const nb = (i) => { if (!loop) return [Math.max(i - 1, 0), Math.min(i + 1, N - 1)]; return [i === 0 ? N - 2 : i - 1, i === N - 1 ? 1 : i + 1]; };
  const dt = (a, b) => { let d = T[b] - T[a]; if (loop && d <= 0) d += 1; return d; };
  const same = (p, q) => p.every((x, j) => Math.abs(x - q[j]) < 1e-6);
  // a value held still across a neighbouring gap gets no speed at this key (a planted foot must not drift after it lands)
  const tan = (get, i) => { const [a, b] = nb(i), va = get(a), vb = get(b), vi = get(i), d = dt(a, i) + dt(i, b);
    if (same(vi, va) || same(vi, vb)) return vi.map(() => 0); return va.map((x, j) => (vb[j] - x) / (d || 1)); };
  const herm = (p0, p1, m0, m1, f, h) => { const f2 = f * f, f3 = f2 * f; return p0.map((x, j) => (2 * f3 - 3 * f2 + 1) * x + (f3 - 2 * f2 + f) * h * m0[j] + (-2 * f3 + 3 * f2) * p1[j] + (f3 - f2) * h * m1[j]); };
  return Array.from({ length: n }, (_, q) => {
    const t = q / (n - 1); let i = 0; while (i < N - 2 && t > T[i + 1]) i++;
    const h = T[i + 1] - T[i], f = h > 0 ? (t - T[i]) / h : 0, out = { ...keys[f < 0.5 ? i : i + 1], t: r3(t) };
    for (const key of Object.keys(keys[i])) {
      if (key === 't') continue;
      const v = keys[i][key];
      const curve = (get) => R(herm(get(i), get(i + 1), tan(get, i), tan(get, i + 1), f, h));
      if (typeof v === 'number' && keys.every((k) => typeof k[key] === 'number')) out[key] = r3(curve((j) => [keys[j][key]])[0]);
      else if (Array.isArray(v) && keys.every((k) => Array.isArray(k[key]) && k[key].length === v.length && typeof v[0] === 'number')) out[key] = curve((j) => keys[j][key]);
      else if (v && typeof v === 'object' && v.l && v.r && keys.every((k) => k[key] && k[key].l && k[key].r)) out[key] = { l: curve((j) => keys[j][key].l), r: curve((j) => keys[j][key].r) };
    }
    return out; });
}
// Power clean (Alan's reference video): deadlift off the floor to the thighs, an explosive extension with the elbows driving
// high and out, then the elbows whip under and the bar is caught on the front delts in a quarter squat; stand tall in the
// front rack, then lower the bar to the thighs and back to the floor. The feet stay flat (no jump) as in the reference.
{ const dl = EX.find((x) => x.slug === 'barbell-deadlift').motion.keys, fs = EX.find((x) => x.slug === 'front-barbell-squat').motion.keys;
  const A = [0, 0.085, 0.15], FO = Number(process.env.PCF ?? 0.16);
  const rack = (k) => { const a = ax(k.torso), f = frontV(k.torso); const up = M.torso - 0.02 + Number(process.env.PCU ?? 0.06); return R([k.hip[0] + a[0] * up + f[0] * FO, k.hip[1] + a[1] * up + f[1] * FO]); };   /* same rack height as the front squat's bar */
  const D = (t, k) => ({ t, rack: 0, hip: k.hip, torso: k.torso, ankle: A, toeOut: 10, kneePole: [1, 0.1, 0.25], bar: k.bar[1] < k.hip[1] ? R([k.bar[0] + Number(process.env.PCB ?? 0.008), k.bar[1]]) : k.bar, elbow: [1, 0.2, 0.15], wristExt: 0, head: [0, 0] });
  const RK = (t, k0) => { const k = { ...k0, torso: Math.max(k0.torso, Number(process.env.PCR ?? 0)) }; return ({ t, hip: k.hip, torso: k.torso, ankle: A, toeOut: 10, kneePole: [1, 0.1, 0.25], bar: rack(k), rack: 1, elbow: JSON.parse(process.env.PCE ?? '[1, -0.2, 0.15]'), wristExt: Number(process.env.PCW ?? -65), head: [Number(process.env.PCH ?? 8), 0] }); };   /* stand upright in the rack: leaning back brought the chin over the bar */
  const top = dl[0], floor = dl[dl.length - 1], pull = { ...D(0.37, top), hip: R([top.hip[0] + 0.03, top.hip[1] + 0.012]), torso: -6, bar: R([0.07, 1.13]), elbow: JSON.parse(process.env.PCPE ?? '[-0.35, 0.8, 1]'), wristExt: Number(process.env.PCPW ?? -20) };
  const N = dl.length - 1, up = dl.map((k, i) => D(r3(0.3 * (N - i) / N), k)).reverse(), down = dl.map((k, i) => D(r3(Number(process.env.PCD ?? 0.89) + (1 - Number(process.env.PCD ?? 0.89)) * i / N), k));
  // lockout keys hold the bar 2 cm short of a dead hang: the fast pull and unrack on the other side overshoot it otherwise
  for (const k of [up[N], down[0]]) k.bar = R([k.bar[0], k.bar[1] + Number(process.env.PCT ?? 0.04)]);
  // the elbows turn round the bar at the catch and again at the unrack: in-between keys turn the elbow direction gradually
  // (normalised blend) with the bar and wrist, so the arm never has to pick a side all at once
  const nrm = (v) => { const l = Math.hypot(...v) || 1; return v.map((x) => r3(x / l)); };
  const turn = (t, A, Bk, f) => ({ ...A, t, hip: R(A.hip.map((v, j) => v + (Bk.hip[j] - v) * f)), torso: r3(A.torso + (Bk.torso - A.torso) * f),
    bar: R(A.bar.map((v, j) => v + (Bk.bar[j] - v) * f)), elbow: nrm(A.elbow.map((v, j) => v + (Bk.elbow[j] - v) * f)), wristExt: r3(A.wristExt + (Bk.wristExt - A.wristExt) * (Math.abs(Bk.wristExt) > Math.abs(A.wristExt) ? f * f : 1 - (1 - f) ** 2)), rack: r3((A.rack || 0) + ((Bk.rack || 0) - (A.rack || 0)) * f) });
  const cK = { ...D(0.42, top), hip: R([top.hip[0] + 0.02, top.hip[1] - 0.03]), torso: 2, bar: R([0.11, 1.3]), elbow: JSON.parse(process.env.PCKE ?? '[0.6, 0.3, 0.5]'), wristExt: Number(process.env.PCCW ?? -25) }, rK = RK(0.53, fs[1]);
  const catchIn = [0.25, 0.5, 0.75].map((f) => turn(r3(0.42 + 0.11 * f), cK, rK, f));
  const keys = [...up, pull, cK, ...catchIn, rK, RK(0.6, fs[0]), RK(0.63, fs[0]),
    ...(() => { const oK = { ...D(0.75, top), hip: R([top.hip[0] + 0.02, top.hip[1] - 0.02]), torso: 1, bar: R(JSON.parse(process.env.PCO ?? '[0.15, 1.3]')), elbow: JSON.parse(process.env.PCKE ?? '[0.6, 0.3, 0.5]'), wristExt: Number(process.env.PCCW ?? -25) }, r2 = RK(0.63, fs[0]);
      return [...[0.25, 0.5, 0.75].map((f) => turn(r3(0.63 + 0.12 * f), r2, oK, f)), oK]; })(),   /* elbows out to the sides on the way down, as in the catch */
    { ...D(Number(process.env.PCM ?? 0.8), top), hip: R([top.hip[0] + 0.02, top.hip[1] + 0.01]), torso: -3, bar: R(JSON.parse(process.env.PCV ?? '[0.12, 1.12]')), elbow: [0.9, 0, 0.25], wristExt: -15 }, ...down];
  // the forearm's direction from the wrist toward the elbow (side view, measured from the solve where it is stable): up at
  // the hang, back over the bar in the pull, then round underneath to the rack and back again; smooth through the turnovers
  const WA = [[0, 103], [0.263, 108], [0.3, 127], [0.37, 171], [0.42, 168], [0.53, 257], [0.6, 263], [0.63, 263], [0.75, 168], [0.79, 171], [0.83, 127], [0.852, 108], [1, 103]];
  const waAt = (t) => { let i = 0; while (i < WA.length - 2 && t > WA[i + 1][0]) i++; const [t0, a0] = WA[i], [t1, a1] = WA[i + 1], f = Math.min(Math.max((t - t0) / (t1 - t0), 0), 1); return r3(a0 + (a1 - a0) * (0.5 - 0.5 * Math.cos(Math.PI * f))); };
  if (process.env.PCWA === '1') for (const k of keys) k.wristAng = waAt(k.t);
  add('power-clean', 'Power Clean', 'Barbell', {
    equipment: [{ type: 'barbell', width: Number(process.env.PCGW ?? 0.25), rack: { up: 0.12, offset: 0.065, male: { up: -0.025, offset: 0.025 }, female: { up: -0.025 } } }], tempo: [3.6, 0, 0, 0], loop: true, cam: [0, 0.85, 0], span: 1.3,
    keys: evenKeys(keys, Number(process.env.PCN ?? 61), true),   /* even spacing: the catch's close keys next to wider gaps changed speed at every key */
  });
}
// Freehand jump squat (Alan's reference video): fists together in front of the chest, a half squat, then an explosive jump with the
// arms swinging down to the sides and the toes pointed in the air; land on the balls of the feet and sink straight into the next squat
{ const sq = (s0, th0, phi) => { const s_ = rad(s0), th = rad(th0), k = [M.shin * Math.sin(s_), ANKLE[1] + M.shin * Math.cos(s_)]; return { hip: R([k[0] - M.thigh * Math.sin(th), k[1] + M.thigh * Math.cos(th)]), torso: phi }; };
  const Z = 0.15, feet = (y, x = 0) => ({ l: [x, y, -Z], r: [x, y, Z] });
  const chest = (k) => { const sh = shoulder(k.hip, k.torso), f = frontV(k.torso), a = ax(k.torso); return R([sh[0] + f[0] * 0.27 - a[0] * Number(process.env.JSC ?? 0.07), sh[1] + f[1] * 0.27 - a[1] * Number(process.env.JSC ?? 0.07), 0.06]); };
  const sideAt = (fw) => (k) => { const sh = shoulder(k.hip, k.torso), f = frontV(k.torso), a = ax(k.torso); const SD = Number(process.env.JSD ?? 0.44); return R([sh[0] + f[0] * fw - a[0] * SD, sh[1] + f[1] * fw - a[1] * SD, Number(process.env.JSZ ?? 0.3)]); }, side = sideAt(0.06);
  const SW = JSON.parse(process.env.JSW ?? '[0.06, 0.06, 0.06]');   // the arms keep swinging a little back through the jump instead of stopping dead at the sides
  const K = (t, pose, y, foot, arms, el) => ({ t, ...pose, ankle: feet(y), plant: 'l', foot, toeOut: 10, kneePole: [1, 0.1, 0.2], hand: arms(pose), relax: true, cup: true, cupF: [28, 22, 12], cupT: [10, 12, 6], elbow: el, head: [0, 0] });
  const stand = { hip: [0, 0.944], torso: 3 }, low = sq(...JSON.parse(process.env.JSL ?? '[19, 97, 28]')), mid = sq(...JSON.parse(process.env.JSM ?? '[10, 40, 14]')), air = { hip: [0, 0.944 + 0.17], torso: 2 };
  // (Alan 7 Dec, reference video) elbows tucked down at the sides with the fists together at the chest; the arms drop straight down
  // past the hips (elbows pointing back, never out) and hang a little out from the sides in the air
  const IN = JSON.parse(process.env.JSI ?? '[1, 0.7, 0.2]'), OUT = JSON.parse(process.env.JSO ?? '[0.6, 1, 0.25]');
  const half = (k) => { const sh = shoulder(k.hip, k.torso), f = frontV(k.torso), a = ax(k.torso); const HF = JSON.parse(process.env.JSHF ?? '[0.26, 0.34, 0.16]'); return R([sh[0] + f[0] * HF[0] - a[0] * HF[1], sh[1] + f[1] * HF[0] - a[1] * HF[1], HF[2]]); }, HALF = JSON.parse(process.env.JSH ?? '[0.8, 0.85, 0.22]');
  const keys = [K(0, low, 0.085, 0, chest, IN), K(Number(process.env.JST ?? 0.2), mid, 0.085, 0, half, HALF), K(Number(process.env.JSTO ?? 0.31), { hip: [0, 0.96], torso: 2 }, 0.115, -18, sideAt(SW[0]), OUT),
    K(0.45, air, 0.085 + 0.15, -26, sideAt(SW[1]), OUT), K(0.59, { hip: [0, 0.95], torso: 3 }, 0.1, -10, sideAt(SW[2]), OUT), K(Number(process.env.JSR ?? 0.74), mid, 0.085, 0, half, HALF), K(1, low, 0.085, 0, chest, IN)];
  const even = evenKeys(keys, 33, true);
  add('freehand-jump-squat', 'Freehand Jump Squat', 'Bodyweight', { equipment: [], tempo: [2.2, 0, 0, 0], loop: true, cam: [0, 0.95, 0], span: 1.2, keys: even });
}

// ==================== Batch 9 (9 Dec 2026): kettlebell family A, variations of approved dumbbell demos ====================
// New process: the form spec goes into qa_specs.json first; each exercise is then derived from an approved parent and changes
// only what the kettlebell changes (the equipment, where the bell hangs from the handle, and who moves when).
{
  const parent = (slug) => JSON.parse(JSON.stringify(EX.find((e) => e.slug === slug).motion));
  const KB2 = { type: 'kettlebell', n: 2, r: 0.08 };
  const late = [], addLate = (slug, name, tag, motion) => late.push({ slug, name, tag, motion: { v: 1, ...motion } });   /* Batch 14 on: appended after this block, so earlier exercises keep their numbers */
  const mir = (p) => [p[0], p[1], -p[2]];
  // one arm's path through an approved both-arms parent: [{hand, elbow}] for the right arm, first key to last
  const armPath = (m, s = 'r') => m.keys.map((k) => ({ hand: Array.isArray(k.hand) ? k.hand : (s === 'r' ? k.hand.r : mir(k.hand.l)), elbow: Array.isArray(k.elbow) ? k.elbow : k.elbow[s] }));
  const body = (k) => { const { hand, elbow, t, ...rest } = k; return rest; };
  // alternating (a loop): the right arm goes from rest out to work and back while the left waits at rest, then the left.
  // `path` runs rest -> work. Each stroke eases in and out (no speed at the ends), with a short hold at the far end, and the
  // loop is written as evenly spaced keys so the engine's own smoothing has nothing to overshoot.
  const crv = (p0, p1, p2, p3, f) => p1.map((_, c) => 0.5 * (2 * p1[c] + (-p0[c] + p2[c]) * f + (2 * p0[c] - 5 * p1[c] + 4 * p2[c] - p3[c]) * f * f + (-p0[c] + 3 * p1[c] - 3 * p2[c] + p3[c]) * f * f * f));
  const pathAt = (path, p, what) => { const n = path.length - 1, x = Math.min(Math.max(p, 0), 1) * n, i = Math.min(Math.floor(x), n - 1), g = (k) => path[Math.min(Math.max(k, 0), n)][what];
    return crv(g(i - 1), g(i), g(i + 1), g(i + 2), x - i); };
  const ss = (x) => { const t = Math.min(Math.max(x, 0), 1); return t * t * t * (t * (6 * t - 15) + 10); };   /* starts and stops with no jolt */
  const stroke = (tau) => (tau < 0 || tau >= 0.5 ? 0 : tau < 0.21 ? ss(tau / 0.21) : tau < 0.27 ? 1 : ss((0.48 - tau) / 0.21));
  // the hand covers the path at an even pace under the ease (the parents' own keys bunch the travel into the last step
  // before lockout, which is a whip when the stroke is this short): p is the share of the path's length, not of its keys
  const byLength = (path) => { const L = [0]; for (let i = 1; i < path.length; i++) L.push(L[i - 1] + Math.hypot(...path[i].hand.map((v, c) => v - path[i - 1].hand[c])));
    const n = path.length - 1; return (p) => { const d = Math.min(Math.max(p, 0), 1) * L[n]; let i = 0; while (i < n - 1 && d > L[i + 1]) i++; return (i + (d - L[i]) / (L[i + 1] - L[i] || 1)) / n; }; };
  const alternate = (m, path, extra = {}, N = 48) => { const B = body(m.keys[0]), len = byLength(path);
    return Array.from({ length: N + 1 }, (_, j) => { const tau = (j % N) / N, pr = len(stroke(tau)), pl = len(stroke(tau - 0.5));
      return { t: r3(j / N), ...B, ...extra, hand: { l: mir(pathAt(path, pl, 'hand')), r: pathAt(path, pr, 'hand') }, elbow: { l: pathAt(path, pl, 'elbow'), r: pathAt(path, pr, 'elbow') },
        ...(path[0].kb ? { kb: { l: pathAt(path, pl, 'kb'), r: pathAt(path, pr, 'kb') } } : {}) }; }); };
  // --- rows: bent over, a bell hanging from each hand (handle along the forearm's hinge, bell straight down)
  { const P = parent('bent-over-two-dumbbell-row'), path = armPath(P);
    // reference GIFs (9 Dec): the kettlebell rows are pulled palms-back, not palms-in like the dumbbell parent
    const PR = { ...P, keys: P.keys.map((k) => { const { neuRef, ...r } = k; return { ...r, grip: 'pro' }; }) };
    add('two-arm-kettlebell-row', 'Two-Arm Kettlebell Row', 'Kettlebell', { ...PR, equipment: [KB2] });
    add('alternating-kettlebell-row', 'Alternating Kettlebell Row', 'Kettlebell', { ...P, equipment: [KB2], loop: true, tempo: [3.4, 0.2, 3.4, 0.2], keys: alternate(PR, path.slice().reverse()) });
    // Batch 12 (9 Dec, reference GIF): one-arm row in a staggered stance, left foot forward, the left forearm braced on the left thigh
    { const sh0 = shoulder(PR.keys[0].hip, PR.keys[0].torso), hip = [Number(process.env.RHX ?? -0.08), Number(process.env.RHY ?? 0.84)], torso = 55, s1 = shoulder(hip, torso);
      const { ankle: _a, toeOut: _t, kneePole: _k, hip: _h, torso: _o, hand: _hd, elbow: _e, t: _tt, ...rest } = PR.keys[0];
      add('one-arm-kettlebell-row', 'One-Arm Kettlebell Row', 'Kettlebell', { ...PR, equipment: [{ type: 'kettlebell', n: 2, r: 0.08, side: 'r' }], cam: [0, 0.75, 0], span: 1.15,
        keys: PR.keys.map((k, i) => { const h = path[i].hand; return { ...rest, t: k.t, hip, torso, ankle: { l: [0.25, 0.085, -0.13], r: [-0.35, 0.085, 0.17] }, toeOut: [5, 10], kneePole: { l: [1, 0.2, -0.1], r: [1, 0.1, 0.2] },
          flat: [0, -1, 0, 1, -0.3, 0], hand: { l: [Number(process.env.TX ?? 0.2), Number(process.env.TY ?? 0.66), -0.14], r: R([s1[0] + h[0] - sh0[0], s1[1] + h[1] - sh0[1], h[2]]) }, elbow: { l: [0, 0.3, -1], r: path[i].elbow } }; }) }); } }
  // --- presses: standing, from the rack (fist in front of the shoulder, elbow down under it, the bell on the back of the forearm
  // against the shoulder, as the approved hang clean catches it) up to the dumbbell press's approved lockout
  { const P = JSON.parse(JSON.stringify(LEG['see-saw-press-alternating-side-press'].motion)), top = armPath(P)[0], B0 = body(P.keys[0]), sh = shoulder(B0.hip, B0.torso);
    const rack = { hand: [sh[0] + Number(process.env.KRX ?? 0.15), sh[1] + Number(process.env.KRY ?? 0.2), 0.2], elbow: [0.8, -0.8, 0.2], kb: [-1, Number(process.env.KRD ?? -0.2), 0.35] }, up = { ...top, kb: [-1, -0.45, 0.1] };   /* 114 degrees round from the forearm: about where the bell meets the back of the hand (118 puts it 6 mm in) */   /* the bell sits level behind the fist, on top of the shoulder */
    // rest (rack) -> work (lockout): the fist rises past the face and moves out over the shoulder; the elbow swings out to the side on the way
    const path = [0, 0.2, 0.4, 0.6, 0.8, 1].map((p) => { const w = Math.sin(Math.PI * p), L3 = (k) => rack[k].map((v, c) => lerp(v, up[k][c], p));
      const h = L3('hand'), e = L3('elbow'); h[2] += 0.05 * w; h[0] += 0.02 * w; e[2] += 0.7 * w; e[1] -= 0.1 * w;
      return { hand: R(h), elbow: R(e), kb: R(L3('kb')) }; });
    const n = path.length - 1, key = (t, r, l) => ({ t: r3(t), ...B0, hand: { l: mir(path[l].hand), r: path[r].hand }, elbow: { l: path[l].elbow, r: path[r].elbow }, kb: { l: path[l].kb, r: path[r].kb } });
    add('two-arm-kettlebell-military-press', 'Two-Arm Kettlebell Military Press', 'Kettlebell', { ...P, equipment: [KB2], cam: [0, 1.2, 0], span: 1.8, tempo: [1.6, 0.3, 1.1, 0.5], keys: path.map((_, i) => key(i / n, n - i, n - i)) });
    // seesaw press, as the reference GIF shows it (9 Dec): one arm presses while the other waits in the rack, and the lifter
    // shifts a little away from the working arm and looks up at the bell
    { const lenS = byLength(path), N = 48;
      add('kettlebell-seesaw-press', 'Kettlebell Seesaw Press', 'Kettlebell', { ...P, equipment: [KB2], cam: [0, 1.2, 0], span: 1.8, loop: true, tempo: [3.9, 0.2, 3.9, 0.2],
        keys: Array.from({ length: N + 1 }, (_, j) => { const tau = (j % N) / N, sr = stroke(tau), sl = stroke(tau - 0.5), pr = lenS(sr), pl = lenS(sl);
          return { t: r3(j / N), ...B0, hip: [B0.hip[0], B0.hip[1], r3(0.012 * (sl - sr))], head: [r3(-10 * Math.max(sr, sl)), 0],
            hand: { l: mir(pathAt(path, pl, 'hand')), r: R(pathAt(path, pr, 'hand')) }, elbow: { l: R(pathAt(path, pl, 'elbow')), r: R(pathAt(path, pr, 'elbow')) }, kb: { l: R(pathAt(path, pl, 'kb')), r: R(pathAt(path, pr, 'kb')) } }; }) }); }
    add('alternating-kettlebell-press', 'Alternating Kettlebell Press', 'Kettlebell', { ...P, equipment: [KB2], cam: [0, 1.2, 0], span: 1.8, loop: true, tempo: [3.7, 0.2, 3.7, 0.2], keys: alternate(P, path) });
    // ---- Batch 10 (9 Dec, from the reference GIFs): the rack and press above on squatting legs ----
    // Legs: the approved front barbell squat's hip path (deep, heels down), with the torso a little more upright than a bar
    // needs. The fist keeps its place relative to the shoulder as the body moves: the rack/press path is stored as an
    // offset from the standing shoulder and turned with the torso.
    const SQ = parent('front-barbell-squat'), sqB = body(SQ.keys[0]), TOR = [2, 8, 15, 19, 14];
    const sqAt = (d) => { const n = SQ.keys.length - 1, x = Math.min(Math.max(d, 0), 1) * n, i = Math.min(Math.floor(x), n - 1), f = x - i, g = (k) => SQ.keys[Math.min(Math.max(k, 0), n)].hip, tg = (k) => [TOR[Math.min(Math.max(k, 0), n)]];
      return { hip: R(crv(g(i - 1), g(i), g(i + 1), g(i + 2), f)), torso: r3(crv(tg(i - 1), tg(i), tg(i + 1), tg(i + 2), f)[0]) }; };
    const len = byLength(path), tor0 = B0.torso;
    const frame = (t, depth, press, extra = {}) => { const b = sqAt(depth), s = shoulder(b.hip, b.torso), p = len(press), h = pathAt(path, p, 'hand'), a = rad(b.torso - tor0), turn = (v) => [v[0] * Math.cos(a) + v[1] * Math.sin(a), -v[0] * Math.sin(a) + v[1] * Math.cos(a), v[2]];
      const ox = h[0] - sh[0], oy = h[1] - sh[1], hand = R([s[0] + ox * Math.cos(a) + oy * Math.sin(a), s[1] - ox * Math.sin(a) + oy * Math.cos(a), h[2]]), el = R(turn(pathAt(path, p, 'elbow'))), kb = R(turn(pathAt(path, p, 'kb')));
      return { t: r3(t), ...sqB, head: undefined, wristExt: undefined, ...b, ...extra, hand: { l: mir(hand), r: hand }, elbow: { l: el, r: el }, kb: { l: kb, r: kb } }; };
    const ramp = (tau, a, b) => ss((tau - a) / (b - a));   /* 0 before a, 1 after b, eased */
    add('front-squats-with-two-kettlebells', 'Front Squats With Two Kettlebells', 'Kettlebell', { equipment: [KB2], tempo: [1.8, 0.3, 1.3, 0.6], cam: [0, 0.85, 0], span: 1.35,
      keys: SQ.keys.map((k, i) => frame(k.t, i / (SQ.keys.length - 1), 0)) });
    const loopKeys = (N, depth, press) => Array.from({ length: N + 1 }, (_, j) => { const tau = (j % N) / N; return frame(j / N, depth(tau), press(tau)); });
    // thruster: down into the full squat with the bells racked, then stand and press in one motion; lower to the rack
    add('kettlebell-thruster', 'Kettlebell Thruster', 'Kettlebell', { equipment: [KB2], loop: true, tempo: [2.5, 0.1, 2.5, 0.1], cam: [0, 1.05, 0], span: 2.0,
      keys: loopKeys(48, (u) => ramp(u, 0, 0.28) - ramp(u, 0.32, 0.6), (u) => ramp(u, 0.44, 0.71) - ramp(u, 0.75, 1)) });
    // push press: a quarter-squat dip, then a fast drive from the legs that launches the press (Alan 9 Dec: deeper dip, more push off the ground)
    // Alan 9 Dec: the drive is nearly a jump. The heels come off the floor as the legs finish straightening and the hips ride up
    // with them; the balls of the feet stay pinned where they stand and the toes stay flat on the floor. Heels settle as the arms lock out.
    const HEEL = 26, TO = rad(18);   /* heel-up pitch at the top of the drive; this stance's toe-out */
    // the foot turns about its ball, as the approved calf raises do it: the ankle is 0.14 behind and 0.047 above the toe joint along the foot (measured on the male mesh; the female's is 0.12 and 0.046)
    const onToes = (k, h) => { const fa = rad(-HEEL * h), along = 0.14 * (1 - Math.cos(fa)) - 0.047 * Math.sin(fa), d = [along * Math.cos(TO), -0.14 * Math.sin(fa) - 0.047 * (1 - Math.cos(fa)), along * Math.sin(TO)];
      const up = (p) => R([p[0] + 0.7 * d[0], p[1] + d[1], p[2]]);   /* the whole body rides up on the feet: hips and hands together */
      return { ...k, foot: r3(-HEEL * h), ...(h > 0 ? { toePivot: [0.14, 0.047] } : {}), ankle: R([k.ankle[0] + d[0], k.ankle[1] + d[1], k.ankle[2] + d[2]]), hip: R([k.hip[0] + 0.7 * d[0], k.hip[1] + d[1]]), hand: { l: up(k.hand.l), r: up(k.hand.r) } }; };
    // timing (Alan 9 Dec): a small jump. An unhurried dip, then the legs launch in half a second and the heels snap up with them;
    // the heels drop back quicker than the arms finish extending
    add('double-kettlebell-push-press', 'Double Kettlebell Push Press', 'Kettlebell', { equipment: [KB2], loop: true, tempo: [2.1, 0.1, 2.1, 0.1], cam: [0, 1.15, 0], span: 1.85,
      keys: loopKeys(48, (u) => 0.5 * (ramp(u, 0, 0.2) - ramp(u, 0.2, 0.31)), (u) => ramp(u, 0.23, 0.43) - ramp(u, 0.55, 0.95)).map((k) => onToes(k, ramp(k.t, 0.24, 0.32) - ramp(k.t, 0.35, 0.44))) });
    // ---- Batch 11 (9 Dec, reference GIFs): one bell in the right hand, the left arm hanging relaxed at the side ----
    const KB1 = { type: 'kettlebell', n: 2, r: 0.08, side: 'r' }, hang0 = shoulder([0, 0.944], 2), HOFF = [-0.01 - hang0[0], 1.104 - hang0[1]];
    const oneArm = (k) => { const s = shoulder(k.hip, k.torso); return { ...k, relax: true, hand: { l: R([s[0] + 0.01 + 0.12 * Math.sin(rad(k.torso)), s[1] - HANG * 0.88, -0.27]), r: k.hand.r }, elbow: { l: [1, 0.2, 0.15], r: k.elbow.r } }; };   /* left arm hangs straight down from the shoulder, a little clear of the hip */
    add('one-arm-kettlebell-military-press-to-the-side', 'One-Arm Kettlebell Military Press To The Side', 'Kettlebell', { ...P, equipment: [KB1], cam: [0, 1.2, 0], span: 1.8, tempo: [1.6, 0.3, 1.1, 0.5], keys: path.map((_, i) => oneArm(key(i / n, n - i, n - i))) });
    add('one-arm-kettlebell-push-press', 'One-Arm Kettlebell Push Press', 'Kettlebell', { equipment: [KB1], loop: true, tempo: [2.1, 0.1, 2.1, 0.1], cam: [0, 1.15, 0], span: 1.85,
      keys: loopKeys(48, (u) => 0.5 * (ramp(u, 0, 0.2) - ramp(u, 0.2, 0.31)), (u) => ramp(u, 0.23, 0.43) - ramp(u, 0.55, 0.95)).map((k) => onToes(oneArm(k), ramp(k.t, 0.24, 0.32) - ramp(k.t, 0.35, 0.44))) });
    // jerk: dip, drive the bell up off the legs, drop under it into a second dip with the arm locked, stand, lower to the rack
    add('one-arm-kettlebell-jerk', 'One-Arm Kettlebell Jerk', 'Kettlebell', { equipment: [KB1], loop: true, tempo: [2.5, 0.1, 2.5, 0.1], cam: [0, 1.15, 0], span: 1.85,
      keys: loopKeys(48, (u) => 0.4 * (ramp(u, 0, 0.13) - ramp(u, 0.13, 0.24)) + 0.45 * (ramp(u, 0.25, 0.37) - ramp(u, 0.43, 0.6)), (u) => ramp(u, 0.17, 0.34) - ramp(u, 0.66, 0.96))
        .map((k) => onToes(oneArm(k), ramp(k.t, 0.17, 0.24) - ramp(k.t, 0.25, 0.33))) });
    // ---- Batch 12 (9 Dec, reference GIFs): cleans. One generator: stance and hinge of the approved hang clean, the bell hangs
    // from a straight arm, the legs dip and drive, and the hand travels up close to the body into the rack while the bell turns
    // round the outside of the wrist (it never flips over the top of the fist, which is what put it through the shoulder before).
    const HC = parent('alternating-hang-clean'), hcB = body(HC.keys[0]), hcLo = HC.keys[0], hcHi = HC.keys[3], rk0 = shoulder([0, 0.944], 2), RK = [0.2 - rk0[0], 1.573 - rk0[1]];
    const nrm = (v) => { const l = Math.hypot(...v); return v.map((x) => x / l); };
    // The arm: the fist rises close to the body with the elbow leading up and out, then the elbow drops under it into the rack. The bell
    // is not keyed: the equipment's `free` option hangs it from the fist and lets the forearm push it round into the rack.
    const E0 = (name, dflt) => (process.env[name] != null ? JSON.parse(process.env[name]) : dflt);
    const FREE = [Number(process.env.FLM ?? 94), Number(process.env.FLIM ?? 80)], OVER = E0('FOV', [116, 118]);   /* male, female: the angle at which the racked bell touches the shoulder */
    const cleanArm = (s, c, low) => { const e = Math.sin(Math.PI * c), q = (a, m, z) => (1 - c) * (1 - c) * a + 2 * c * (1 - c) * m + c * c * z,
        hang = [s[0] + 0.08, s[1] - HANG * 0.95, low ? Number(process.env.HZ ?? 0.17) : 0.09], rack = [s[0] + RK[0], s[1] + RK[1], 0.2];
      return { hand: R([lerp(hang[0], rack[0], c) + 0.1 * e + Number(process.env.BF ?? 0.12) * Math.sin(Math.PI * c * c), lerp(hang[1], rack[1], c), lerp(hang[2], rack[2], c) + 0.03 * e + Number(process.env.BZ ?? 0) * Math.sin(Math.PI * c * c)]),   /* comes into the rack from in front, so the turning bell clears the chest */
        elbow: R(nrm([q(1, Number(process.env.EMX ?? 0.3), 0.8), q(0.2, Number(process.env.EMY ?? 0.4), -0.8), q(0.15, Number(process.env.EMZ ?? 1), 0.2)])) , turn: r3(((x) => x * x * (3 - 2 * x))(Math.min(Math.max((c - 0.15) / 0.8, 0), 1))) }; };
    // past the rack (1 to 2) the arm follows the press path to lockout, the bell staying on the back of the forearm: 0 hang, 1 rack, 2 overhead
    const OVT = 2;   /* Alan 10 Dec: kbTurn 1 = the rack angle (`free`), 2 = the overhead angle (`freeOver`), where the bell is clear of the shoulder and rests on the back of the hand */
    const armP = (s, p, wide) => { if (p <= 1) return cleanArm(s, p, wide); const x = len(p - 1), h = pathAt(path, x, 'hand');
      return { hand: R([s[0] + h[0] - sh[0], s[1] + h[1] - sh[1], h[2]]), elbow: R(nrm(pathAt(path, x, 'elbow'))), turn: r3(1 + x * x * (3 - 2 * x)) }; };   /* past the rack the bell is clear of the shoulder and settles further down the forearm */
    const cleanKey = (t, d, cl, cr, one) => { const hip = R(hcHi.hip.map((v, i) => lerp(v, hcLo.hip[i], d))), torso = r3(lerp(hcHi.torso, hcLo.torso, d)), s = shoulder(hip, torso), L = armP(s, cl, !one), Rr = armP(s, cr, !one);   /* two bells hang wider apart, so they clear each other */
      const k = { t: r3(t), ...hcB, neuRef: undefined, handAxis: undefined, hip, torso, hand: { l: mir(L.hand), r: Rr.hand }, elbow: { l: L.elbow, r: Rr.elbow }, kbTurn: { l: [L.turn], r: [Rr.turn] } };
      return one ? { ...k, relax: true, hand: { l: R([s[0] + 0.01 + 0.12 * Math.sin(rad(torso)), s[1] - HANG * 0.88, -0.27]), r: k.hand.r }, elbow: { l: [1, 0.2, 0.15], r: k.elbow.r } } : k; };
    // Alan 9 Dec: the bells are yanked up, not lifted. Dip 0.7 s, leg drive under half a second, and the pull to the rack takes about 0.55 s, starting while the legs are still driving; lowering is unhurried, with a small give in the knees
    const DIP = (u) => ramp(u, 0, 0.16) - ramp(u, 0.16, 0.27) + 0.6 * (ramp(u, 0.68, 0.8) - ramp(u, 0.8, 0.95)), UP = (u) => ramp(u, 0.19, 0.32) - ramp(u, 0.58, 0.84);
    const cleanLoop = (N, f) => Array.from({ length: N + 1 }, (_, j) => f(j / N, (j % N) / N));
    add('kettlebell-hang-clean', 'Kettlebell Hang Clean', 'Kettlebell', { equipment: [{ ...KB1, free: FREE, freeOver: OVER }], loop: true, tempo: [2.1, 0.1, 2.1, 0.1], cam: [0, 0.9, 0], span: 1.3,
      keys: cleanLoop(48, (t, u) => cleanKey(t, DIP(u), 0, UP(u), true)) });
    add('two-arm-kettlebell-clean', 'Two-Arm Kettlebell Clean', 'Kettlebell', { equipment: [{ ...KB2, free: FREE, freeOver: OVER }], loop: true, tempo: [2.1, 0.1, 2.1, 0.1], cam: [0, 0.9, 0], span: 1.3,
      keys: cleanLoop(48, (t, u) => cleanKey(t, DIP(u), UP(u), UP(u))) });
    // #112 keeps its place in the list: the old motion (bell flipped over the fist; 27 to 41 mm inside the shoulder, 32 mm jumps) is replaced
    EX.find((e) => e.slug === 'alternating-hang-clean').motion = ({ v: 1, equipment: [{ ...KB2, free: FREE, freeOver: OVER }], loop: true, tempo: [4.2, 0.1, 4.2, 0.1], cam: [0, 0.9, 0], span: 1.3,
      keys: cleanLoop(96, (t, u) => { const h = (u * 2) % 1; return cleanKey(t, DIP(h), u < 0.5 ? 0 : UP(h), u < 0.5 ? UP(h) : 0); }) });
    // ---- Batch 13 (9 Dec, reference GIFs): snatches and the clean and jerk, from the same generator ----
    // the snatch has its own arm path: one line from the hang to lockout (going by way of the rack puts a corner in it)
    const LK = path[path.length - 1], lkE = nrm(LK.elbow);
    const snArm = (s, c, wide) => { const e = Math.sin(Math.PI * c), q = (a, m, z) => (1 - c) * (1 - c) * a + 2 * c * (1 - c) * m + c * c * z, hang = [s[0] + 0.08, s[1] - HANG * 0.95, wide ? 0.17 : Number(process.env.SZ ?? 0.17)], top = [s[0] + LK.hand[0] - sh[0], s[1] + LK.hand[1] - sh[1], LK.hand[2]];
      return { hand: R([lerp(hang[0], top[0], c) + 0.16 * e, lerp(hang[1], top[1], c), lerp(hang[2], top[2], c) + 0.03 * e]), elbow: R(nrm([q(1, 0.3, lkE[0]), q(0.2, 0.4, lkE[1]), q(0.15, 1, lkE[2])])),
        turn: r3(((x) => x * x * (3 - 2 * x))(Math.min(Math.max((c - 0.3) / 0.55, 0), 1)) + ((x) => x * x * (3 - 2 * x))(Math.min(Math.max((c - Number(process.env.SNO ?? 0.55)) / 0.45, 0), 1))) }; };   /* the second term: on to the overhead resting angle, late, once the arm is nearly straight */
    const snKey = (t, d, cl, cr, one) => { const k = cleanKey(t, d, 0, 0, one), s = shoulder(k.hip, k.torso), L = snArm(s, cl, !one), Rr = snArm(s, cr, !one);
      return { ...k, hand: { l: one ? k.hand.l : mir(L.hand), r: Rr.hand }, elbow: { l: one ? k.elbow.l : L.elbow, r: Rr.elbow }, kbTurn: { l: [L.turn], r: [Rr.turn] } }; };
    const SN = (u) => ramp(u, 0.19, 0.36) - ramp(u, 0.6, 0.88);   /* hang to overhead in one pull, about 0.75 s */
    add('one-arm-kettlebell-snatch', 'One-Arm Kettlebell Snatch', 'Kettlebell', { equipment: [{ ...KB1, free: FREE, freeOver: OVER }], loop: true, tempo: [2.1, 0.1, 2.1, 0.1], cam: [0, 1.1, 0], span: 1.9,
      keys: cleanLoop(48, (t, u) => snKey(t, DIP(u), 0, SN(u), true)) });
    add('double-kettlebell-snatch', 'Double Kettlebell Snatch', 'Kettlebell', { equipment: [{ ...KB2, free: FREE, freeOver: OVER }], loop: true, tempo: [2.1, 0.1, 2.1, 0.1], cam: [0, 1.1, 0], span: 1.9,
      keys: cleanLoop(48, (t, u) => snKey(t, DIP(u), SN(u), SN(u))) });
    // clean to the rack, pause, then the jerk: dip, drive, drop under the bell with the arm locked, stand; lower to the rack, then to the hang
    const CJd = (u) => ramp(u, 0, 0.1) - ramp(u, 0.1, 0.17) + 0.4 * (ramp(u, 0.3, 0.36) - ramp(u, 0.36, 0.42)) + 0.45 * (ramp(u, 0.43, 0.5) - ramp(u, 0.56, 0.66)) + 0.6 * (ramp(u, 0.86, 0.92) - ramp(u, 0.92, 0.99));
    const CJp = (u) => ramp(u, 0.12, 0.2) + ramp(u, 0.39, 0.49) - ramp(u, 0.72, 0.82) - ramp(u, 0.84, 0.96);
    add('one-arm-kettlebell-clean-and-jerk', 'One-Arm Kettlebell Clean And Jerk', 'Kettlebell', { equipment: [{ ...KB1, free: FREE, freeOver: OVER }], loop: true, tempo: [3.5, 0.1, 3.5, 0.1], cam: [0, 1.1, 0], span: 1.9,
      keys: cleanLoop(72, (t, u) => cleanKey(t, CJd(u), 0, CJp(u), true)) });
    // ==== Batch 14 (9 Dec evening, reference GIFs) ====
    const E = (name, dflt) => (process.env[name] != null ? JSON.parse(process.env[name]) : dflt);
    // the rack/press arms carried on any body pose (as `frame` does for the squat): offsets from the shoulder, turned with the torso
    const armsOn = (b, press) => { const s = shoulder(b.hip, b.torso), p = len(press), h = pathAt(path, p, 'hand'), a = rad(b.torso - tor0), turn = (v) => [v[0] * Math.cos(a) + v[1] * Math.sin(a), -v[0] * Math.sin(a) + v[1] * Math.cos(a), v[2]];
      const ox = h[0] - sh[0], oy = h[1] - sh[1], hand = R([s[0] + ox * Math.cos(a) + oy * Math.sin(a), s[1] - ox * Math.sin(a) + oy * Math.cos(a), h[2]]), el = R(turn(pathAt(path, p, 'elbow'))), kb = R(turn(pathAt(path, p, 'kb')));
      return { hand: { l: mir(hand), r: hand }, elbow: { l: el, r: el }, kb: { l: kb, r: kb } }; };
    // seated press: sitting upright on the floor, legs straight and wide apart, one bell pressed overhead, the free arm out to the side
    { const hipS = [0, 0.1], sS = shoulder(hipS, 0);
      addLate('kettlebell-seated-press', 'Kettlebell Seated Press', 'Kettlebell', { equipment: [KB1], settle: 'floor', cam: [0.2, 0.75, 0], span: 1.7, tempo: [1.6, 0.3, 1.1, 0.5],
        keys: path.map((_, i) => { const p = path[n - i]; return { t: r3(i / n), hip: hipS, torso: 0, ankle: { l: [0.8, 0.1, -0.55], r: [0.8, 0.1, 0.55] }, foot: [75, 75], toeOut: [38, 38], kneePole: { l: [0, 1, -0.2], r: [0, 1, 0.2] },
          relax: true, hand: { l: R([sS[0] + 0.09, sS[1] - 0.42, -0.19 - 0.41]), r: R([sS[0] + p.hand[0] - sh[0], sS[1] + p.hand[1] - sh[1], p.hand[2]]) }, elbow: { l: [-1, -0.3, 0], r: p.elbow }, kb: { l: p.kb, r: p.kb }, thumbC: true }; }) }); }
    // Arnold press: the fist starts in front of the chin with the palm toward the face and the bell out in front of it; the arm
    // opens out to the side as it presses, the bell coming round the outside of the fist to sit behind it at lockout
    // Alan 10 Dec, from the reference: the elbow first swings out to the side with the fist coming up beside the head (the bottom of an
    // ordinary press), and only then presses; on the way down it lowers to that side position first and swings in to the chest last.
    { const AS = { hand: [sh[0] + E('AX', 0.24), sh[1] + E('AY', 0.1), E('AZ', 0.06)], elbow: E('AEL', [1, -0.7, 0.15]) }, AW = { hand: [sh[0] + E('AWX', 0.04), sh[1] + E('AWY', 0.2), E('AWZ', 0.4)], elbow: E('AWE', [0.1, -1, 0.7]) }, SW = E('ASW', 0.45);
      const aPath = Array.from({ length: 11 }, (_, j) => { const p = j / 10, g = p <= SW ? p / SW : (p - SW) / (1 - SW), A = p <= SW ? AS : AW, Z = p <= SW ? AW : top, L3 = (a, z) => a.map((v, c) => lerp(v, z[c], g));
        return { hand: R(L3(A.hand, Z.hand)), elbow: R(L3(A.elbow, Z.elbow)) }; });
      addLate('kettlebell-arnold-press', 'Kettlebell Arnold Press', 'Kettlebell', { ...P, equipment: [{ ...KB1, free: E('AFR', [116, 120]) }], cam: [0, 1.2, 0], span: 1.8, tempo: [1.8, 0.3, 1.3, 0.5],
        keys: Array.from({ length: 13 }, (_, i) => { const u = i / 12, p = 1 - u, k = oneArm(key(u, 0, 0)), s0 = shoulder(k.hip, k.torso), roll = 1 - ss(p / SW);
          // free arm held out from the side to balance the bell
          return { ...k, hand: { l: R([s0[0] + 0.03, s0[1] - 0.5, -0.19 - E('ALZ', 0.3)]), r: R(pathAt(aPath, p, 'hand')) }, elbow: { l: [-1, 0.2, 0], r: R(pathAt(aPath, p, 'elbow')) }, kb: undefined, kbTurn: { l: [1], r: [1] }, gripRoll: r3(E('AGR', 180) * roll) }; }) }); }
    // double jerk, as the reference shows it (Alan 10 Dec, with the GIF): rack with the palms facing in and the bells outside the
    // forearms; dip, then explode up so both feet leave the floor; in the air the left foot goes forward and the right foot back
    // together, and the arms lock out as the feet land in the split; recover to standing with the bells overhead, lower to the rack.
    // Legs: the approved lunge's (mirrored, left foot forward), with half its forward travel taken out so both feet move.
    { const LG = parent('dumbbell-lunges'), nL = LG.keys.length - 1, X0 = LG.keys[0].hip[0], DEPTH = E('JD', 0.66), BK = E('JB', 0.5);
      const { hand: _h, elbow: _e, grip: _g, neuRef: _n, t: _t, hip: _hp, torso: _to, ankle: _a, foot: _f, ballPin: bp, plant: _p, kneePole: KP, toeOut: TO, ...lgB } = LG.keys[0];
      const lgAt = (d) => { const x = Math.min(Math.max(d, 0), 1) * nL, i = Math.min(Math.floor(x), nL - 1), f = x - i, a = LG.keys[i], b = LG.keys[i + 1], L3 = (p, q) => p.map((v, c) => lerp(v, q[c], f)), back = BK * (lerp(a.hip[0], b.hip[0], f) - X0), sx = (v) => [v[0] - X0 - back, ...v.slice(1)];
        return { hip: sx(L3(a.hip, b.hip)), torso: 2 + (lerp(a.torso, b.torso, f) - 2) * E('JTO', 0.1), ankle: { l: sx(L3(a.ankle.l, b.ankle.l)), r: sx(L3(a.ankle.r, b.ankle.r)) }, foot: L3(a.foot, b.foot), pin: [bp.l[0] - X0 - back, bp.l[1], bp.l[2]] }; };
      const mz = (v) => [v[0], v[1], -v[2]];
      // Alan 10 Dec (2): no floating. The jump is one gravity arc with no hang at the top, about 0.35 s in the air, and the legs
      // split inside it. The recovery is two ordinary steps with the hips never lifted: the front foot steps back, then the back
      // foot steps forward, each foot lifted on its own while the other stays planted.
      const J0 = E('JJ0', 0.1), J1 = E('JJ1', 0.175), cl = (x) => Math.min(Math.max(x, 0), 1), arc = (x) => 4 * cl(x) * (1 - cl(x));
      const jk = (t, u) => { const dip = ramp(u, 0, 0.06) - ramp(u, 0.06, J0 + 0.005), air = arc((u - J0) / (J1 - J0)), sp = ((x) => x * x * (3 - 2 * x))(cl((u - J0 - 0.003) / (J1 - J0 - 0.006)));   /* the legs travel for the whole flight, evenly */
        const dF = sp - ramp(u, 0.5, 0.6), dR = sp - ramp(u, 0.6, 0.7), stF = arc((u - 0.5) / 0.1), stR = arc((u - 0.6) / 0.1), pr = ramp(u, J0 - 0.005, E('JP', J1 + 0.012)) - ramp(u, 0.74, 0.94);
        const bF = lgAt(dF * DEPTH), bR = lgAt(dR * DEPTH), bH = lgAt(0.5 * (dF + dR) * DEPTH), jump = E('JH', 0.11) * air;
        const hip = R([bH.hip[0] - 0.03 * dip, bH.hip[1] - 0.1 * dip + 1.1 * jump]), torso = r3(bH.torso + 4 * dip), up = (v, h) => R([v[0], v[1] + h, v[2]]);
        // mirrored: the lunge's stepping right foot becomes the left (front) foot
        return { t: r3(t), ...lgB, plant: E('JPL', 'r'), kneePole: { l: mz(KP.r), r: mz(KP.l) }, toeOut: [TO[1], TO[0]], hip, torso,
          ankle: { l: up(mz(bF.ankle.r), jump + E('JSF', 0.04) * stF), r: up(mz([bR.ankle.l[0], bR.ankle.l[1] + E('JRY', 0.016) * dR, bR.ankle.l[2]]), jump + E('JSF', 0.04) * stR) }, foot: R([bF.foot[1], bR.foot[0]]),
          ...(({ kb: _k, ...arms }) => arms)(armsOn({ hip, torso }, pr)), kbTurn: { l: [1], r: [1] }, gripRoll: r3(E('JGR', 90) * (1 - ss(pr / 0.6))) }; };
      addLate('double-kettlebell-jerk', 'Double Kettlebell Jerk', 'Kettlebell', { equipment: [{ ...KB2, free: E('JFR', [116, 120]) }], loop: true, tempo: [2.6, 0.1, 2.6, 0.1], cam: [0.1, 1.1, 0], span: 2.0, keys: cleanLoop(96, jk) }); }
    // bottoms-up clean (Alan 10 Dec, reference video): a swing clean. From the hang the hips hinge and the bell is hiked back between
    // the legs; the hips drive, the bell swings forward and up, and it finishes standing upside down over the fist, forearm upright in
    // front of the shoulder, elbow tucked, palm facing in. The bell stays in line with the forearm the whole way (`free`, kbTurn 0),
    // which is exactly what bottoms-up is once the forearm points up; the fist turns palm-in on the way (gripRoll).
    { const SW = parent('kettlebell-swing'), st = SW.keys[0], hg = SW.keys[3], { bar: _b, air: _a, elbow: _e, t: _t, hip: _h, torso: _o, thumbC: _c, ...swB } = st;
      const s3 = (x) => x * x * (3 - 2 * x);
      addLate('bottoms-up-clean-from-the-hang-position', 'Bottoms-Up Clean From The Hang Position', 'Kettlebell', { equipment: [{ ...KB1, free: FREE }], loop: true, tempo: [2.3, 0.1, 2.3, 0.1], cam: [0, 1.0, 0], span: 1.7,
        keys: cleanLoop(72, (t, u) => { const hin = E('BUH', 1) * (ramp(u, 0.05, 0.2) - ramp(u, 0.22, 0.34)), bk = ramp(u, 0.05, 0.2) - ramp(u, 0.22, 0.31), c = ramp(u, 0.25, E('BUT', 0.42)) - ramp(u, 0.64, 0.9);
          const hip = R(st.hip.map((v, i) => lerp(v, hg.hip[i], hin))), torso = r3(lerp(st.torso, hg.torso, hin)), s = shoulder(hip, torso);
          const hang = [s[0] + E('BHX', 0.15) + 0.1 * Math.sin(rad(torso)), s[1] - HANG * 0.95, 0.09], back = [hip[0] + E('BBX', 0), hip[1] - E('BBY', 0.27), E('BBZ', 0)], tp = [s[0] + E('BUX', 0.3), s[1] + E('BUY', 0.1), 0.17], e = Math.sin(Math.PI * c);
          const lo = hang.map((v, i) => lerp(v, back[i], bk)), hand = R([lerp(lo[0], tp[0], c) + E('BUO', 0.12) * e, lerp(lo[1], tp[1], c), lerp(lo[2], tp[2], c)]);
          return { t: r3(t), ...swB, ankle: [0, 0.085, E('BAZ', 0.3)], relax: true, hip, torso, hand: { l: R([s[0] + 0.01 + 0.12 * Math.sin(rad(torso)) - E('BLB', 0.12) * bk, s[1] - HANG * 0.86, -E('BLZ', 0.33)]), r: hand }, elbow: { l: [1, 0.2, 0.15], r: R(nrm([1, lerp(0.2, -1, c), lerp(0.15, 0.1, c)])) },
            kbTurn: { l: [0], r: [0] }, gripRoll: r3(E('BGR', 90) * s3(c)) }; }) }); }
    // sumo high pull: a wide squat with both hands on one bell between the feet; stand and pull it up the body to the chin, elbows high and out
    { const SD = parent('sumo-deadlift').keys[0], lo = { hip: E('SHL', [-0.27, 0.46]), torso: E('SHT', 42) }, hi = { hip: [SD.hip[0], SD.hip[1] - E('SHD', 0.012)], torso: 0 };   /* knees a touch soft at the top: locked dead straight, the knee direction is undefined and the leg jumped 13 mm as the squat began */
      const { bar: _b, elbow: _e, t: _t, hip: _h, torso: _o, ...sdB } = SD;
      addLate('kettlebell-sumo-high-pull', 'Kettlebell Sumo High Pull', 'Kettlebell', { equipment: [{ type: 'kettlebell', r: 0.08 }], tempo: [1.2, 0.2, 1.0, 0.4], cam: [0, 0.85, 0], span: 1.5,
        keys: Array.from({ length: 13 }, (_, i) => { const p = i / 12, d = ss((p - E('SSQ', 0.42)) / (1 - E('SSQ', 0.42))), pull = 1 - ss(p / E('SPL', 0.46))   /* Alan 10 Dec: up = legs stand first, then the arms pull; down = arms lower first, then the squat */, hip = R(hi.hip.map((v, c) => lerp(v, lo.hip[c], d))), torso = r3(lerp(hi.torso, lo.torso, d)), s = shoulder(hip, torso);
          const hang = [s[0] + lerp(E('SHX', 0.21), 0.03, Math.pow(d, E('SHP', 2))), s[1] - E('SHR', 0.555)], tp = [s[0] + E('SHF', 0.25), s[1] + E('SHY', -0.1)];
          return { t: r3(p), ...sdB, kneePole: E('SKP', [1, 0.05, 0.55]), toeOut: E('STO', 26), hip, torso, bar:   /* Alan 10 Dec: knees over the toes, not splayed (the deadlift's are 1.2 out, toes 32) */
             R([lerp(hang[0], tp[0], pull), lerp(hang[1], tp[1], pull)]), kb: [0, -1, 0], elbow: (() => { const EP = [[0, E('SEH', [-0.2, 0.15, 1])], [0.4, E('SE0', [-0.2, 0.15, 1])], [0.7, [-0.45, 0.12, 1.15]], [1, E('SEP', [-0.7, 0.1, 1.3])]];   /* out and a little back the whole way: the elbows never swap sides of the arm */ let j = 0; while (j < 2 && pull > EP[j + 1][0]) j++; const g = (pull - EP[j][0]) / (EP[j + 1][0] - EP[j][0]); return R(EP[j][1].map((v, c) => lerp(v, EP[j + 1][1][c], g))); })() }; }) }); }   /* elbow directions of the approved dumbbell upright row */
    // pistol squats (Alan 10 Dec, two reference clips): bells held by the handle in the rack, palms in. Single rack: one bell, the other
    // arm straight out in front for balance. Double rack: a bell on each shoulder. Down on the right leg until the thigh is a little
    // below level (not folded right up: at full depth the torso went into the thigh and the glutes flattened), left leg held straight
    // out in front with the heel just off the floor.
    { const FS = parent('barbell-full-squat'), nF = FS.keys.length - 1, fsAt = (d) => { const x = d * nF, i = Math.min(Math.floor(x), nF - 1), f = x - i, g = (k) => FS.keys[Math.min(Math.max(k, 0), nF)].hip, tg = (k) => [FS.keys[Math.min(Math.max(k, 0), nF)].torso];
        return { hip: crv(g(i - 1), g(i), g(i + 1), g(i + 2), f), torso: crv(tg(i - 1), tg(i), tg(i + 1), tg(i + 2), f)[0] }; };
      const LEG = (M.thigh + M.shin) * E('PLS', 0.985), DEP = E('PDP', 0.8);
      const pistol = (single) => Array.from({ length: 9 }, (_, i) => { const p = i / 8, b = fsAt(p * DEP), hip = R([b.hip[0], b.hip[1]]), torso = r3(b.torso + E('PT', 4) * p)   /* Alan 10 Dec: no sideways hip shift (the torso does not follow it, so the spine looked bent) and the feet evenly either side */, s = shoulder(hip, torso), w = ss(p / 0.8);
        const hy = E('PLY', 0.13), reach = Math.sqrt(Math.max(LEG * LEG - (hip[1] - hy) ** 2, 0.01)), arms = armsOn({ hip, torso }, 0);
        const k = { t: r3(p), hip, torso, plant: 'r', freeLeg: 'l', ankle: { l: R([lerp(0.14, hip[0] + reach, w), lerp(0.13, hy, w), -0.13]), r: [0, 0.085, E('PRZ', 0.13)] }, foot: [r3(lerp(8, 60, w)), 0], toeOut: [0, 8], kneePole: { l: [0.3, 1, 0], r: [1, 0.1, 0.1] },
          hand: arms.hand, elbow: ((el) => ({ l: el, r: el }))(R(arms.elbow.r.map((v, c) => lerp(v, E('PEB', [0.5, -0.4, 1])[c], w)))), kbTurn: { l: [1], r: [1] }, gripRoll: E('PGR', 90),   /* elbows swing out past the thigh as it comes up under them (pointing down, the female's elbow was shoved clear of the thigh in one frame and the bell jumped 333 mm) */
          head: [r3(-8 * p), 0] };
        return single ? { ...k, relax: true, hand: { l: R([s[0] + E('PAX', 0.57), s[1] - 0.02, -0.2]), r: k.hand.r }, elbow: { l: [0, -1, -0.2], r: k.elbow.r } } : k; });
      addLate('kettlebell-pistol-squat', 'Kettlebell Pistol Squat', 'Kettlebell', { equipment: [{ ...KB1, free: E('PFR', [116, 120]), noClr: true }], tempo: [2.0, 0.3, 1.6, 0.6], cam: [0.2, 0.75, 0], span: 1.6, keys: pistol(true) });
      addLate('kettlebell-double-rack-pistol-squat', 'Kettlebell Double Rack Pistol Squat', 'Kettlebell', { equipment: [{ ...KB2, free: E('PFR', [116, 120]), noClr: true }], tempo: [2.0, 0.3, 1.6, 0.6], cam: [0.2, 0.75, 0], span: 1.6, keys: pistol(false) }); }
    // renegade row: a plank with a bell under each hand; one bell is rowed to the ribs while the other arm holds the plank, then the other side
    { const PU = parent('pushups').keys[0], Hh = 0.237, A = PU.ankle, LEG = Math.hypot(PU.hip[0] - A[0], PU.hip[1] - A[1]);
      let phi = 60, hip, s; for (let it = 0; it < 40; it++) { hip = [A[0] + LEG * Math.sin(rad(phi)), A[1] + LEG * Math.cos(rad(phi))]; s = shoulder(hip, phi); phi += (s[1] - HANG * E('RRA', 1.0) - Hh) * 60; }   /* Alan 10 Dec: supporting arms locked straight, shoulders stacked over the handles (at 0.97 they were visibly bent) */
      const B = { hip: R(hip), torso: r3(phi), ankle: [A[0], A[1], 0.28], foot: E('RRF', PU.foot), toeOut: 4, kneePole: PU.kneePole, ballPin: [PU.ballPin[0], PU.ballPin[1], 0.28], line: true, lineY: Hh, grip: 'neu', neuRef: E('RRN', 'palmIn') };   /* Alan 10 Dec: 'front' turns the palms outward in a plank (the body's front faces the floor there) */
      const rest = { hand: [s[0], Hh, 0.2], elbow: E('RRE', [1, 0.2, 0.15]) }   /* Alan 10 Dec (2): checked from the side. With this direction the elbow tucks back toward the feet as the arm bends; [-1, 0, 0.15] and the first [-0.3, 0.2, 1] both sent it forward of the shoulder and wrist half way up the row */, work = { hand: [s[0] - E('RRX', 0.14), s[1] - E('RRY', 0.2), 0.25], elbow: [-0.6, 1, 0.35] };
      const rPath = [0, 0.25, 0.5, 0.75, 1].map((p) => ({ hand: R(rest.hand.map((v, c) => lerp(v, work.hand[c], p))), elbow: R(rest.elbow.map((v, c) => lerp(v, work.elbow[c], p))) }));
      addLate('alternating-renegade-row', 'Alternating Renegade Row', 'Kettlebell', { equipment: [KB2], loop: true, tempo: [3.4, 0.2, 3.4, 0.2], cam: [-0.3, 0.5, 0], span: 1.7,
        keys: alternate({ keys: [B] }, rPath, { kb: { l: [0, -1, 0], r: [0, -1, 0] } }) }); }
    // plyo push-up over one bell (Alan 10 Dec, reference video): one hand on the handle, one on the floor. Each half runs bottom to
    // bottom: a short load at the bottom, an explosive press that throws the torso up off the hands, a flight on a gravity curve
    // (fastest at take-off and landing, slowest at the top) during which the body crosses over and the hands change places, then
    // the landing is caught and ridden straight down into the next bottom. No pause at the top.
    { const PU = parent('pushups'), k0 = PU.keys[0], k1 = PU.keys[PU.keys.length - 1], HB = E('PPH', 0.224), FL = k0.hand[1], ZS = E('PPZ', 0.27), IN = E('PPZ', 0.27), OUT = E('PPO', 0.26), FZ = E('PPF', 0.2),   /* Alan 10 Dec (2): the upper body hops right over the bell, so it ends up outside each hand in turn; feet stay planted */
       DEP = E('PPD', 0.5), LIFT = E('PPL', 0.9);
      const { hand: _h, hip: _hp, torso: _t, t: _tt, ankle: A0, ballPin: BP, ...puB } = k0, T0 = E('PT0', 0.14), T1 = E('PT1', 0.36), T2 = E('PT2', 0.68), cl = (x) => Math.min(Math.max(x, 0), 1);
      addLate('plyo-kettlebell-pushups', 'Plyo Kettlebell Pushups', 'Kettlebell', { equipment: [{ ...KB2, noClr: true, axisFix: [1, 0, 0], restZ: 0 }],   /* one bell: whichever hand is on it grips the handle (kbSide), and kbShift holds it on the floor while the hands are in the air */
        loop: true, tempo: [1.4, 0.05, 1.4, 0.05], cam: PU.cam, span: 1.8,
        keys: cleanLoop(96, (t, u) => { const h = (u * 2) % 1, sg = u < 0.5 ? 1 : -1, xp = cl((h - T0) / (T1 - T0)), xa = cl((h - T1) / (T2 - T1)), xl = cl((h - T2) / (1 - T2));
          // depth: bottom -> top (speeding up), flight above the top (parabola), top -> bottom (slowing down)
          const dd = h < T1 ? DEP * (1 - xp * xp * xp) : h < T2 ? -LIFT * 4 * xa * (1 - xa) : DEP * (1 - (1 - xl) * (1 - xl)), air = h >= T1 && h < T2 ? 4 * xa * (1 - xa) : 0, w = ss(xa), zB = -sg * ZS * (1 - 2 * w);
          const torso = r3(lerp(k0.torso, k1.torso, dd)), LEGP = Math.hypot(k0.hip[0] - A0[0], k0.hip[1] - A0[1]), hip = R([A0[0] + LEGP * Math.sin(rad(torso)), A0[1] + LEGP * Math.cos(rad(torso)), zB]), rise = E('PPR', 0.33) * LIFT * air;   /* the body swings up about the feet as one straight line (a straight blend past the top stretched the legs and dragged the feet 70 to 85 mm) */
          // hands (world z, then made relative to the body, which the engine carries sideways with the hips). Alan 10 Dec (3): half way
          // across, with the chest right over the bell, both arms hang straight down with the hands either side of the handle
          const bR = sg > 0 ? 1 - w : w, bL = 1 - bR, FAR = IN + OUT, NEAR = E('PPN', 0.075), HOV = HB + E('PPV', 0.07), bump = 4 * w * (1 - w), flying = h >= T1 && h < T2;
          const zOn = (bb) => (bb > 0.5 ? lerp(NEAR, 0, ss((bb - 0.5) * 2)) : lerp(FAR, NEAR, ss(bb * 2))), sY = shoulder(hip, torso)[1], yOn = (bb) => r3(Math.max(lerp(FL, HB, ss(bb)) + bump * (HOV - (FL + HB) / 2), flying ? sY - E('PPG', 0.55) : 0));   /* in the air a hand is never further below the shoulder than the arm is long: it leaves the floor as the torso goes up */
          const hx = k0.hand[0] - E('PPX', 0.04) * bump, hl = R([hx, yOn(bL), -zOn(bL) - zB]), hr = R([hx, yOn(bR), zOn(bR) - zB]), HC = [k0.hand[0], HB + 0.012, 0], sh3 = (hh) => R([HC[0] - hh[0], HC[1] - (hh[1] + 0.012), HC[2] - (hh[2] + zB)]);
          // feet: they cannot stay put while the hips cross 0.54 m (straight legs are too short for it and the engine cannot turn the body about the feet), so they shuffle half as far on their toes
          const fz = E('PFS', 0.5) * zB, fy = A0[1];
          // the hand on the bell grips the handle (it runs along the body), palm facing in; in the air nobody holds it and both hands are open
          const AF = E('PAF', [0, -0.25, -1, 0.35, -1, 0]), fb = flying ? Math.min(1, 2.5 * bump) : 0;   /* in the air the open hands turn palm-in with the fingers pointing down, as in the reference */
          return { ...puB, flat: R(puB.flat.map((v, c) => lerp(v, AF[c], fb))), t: r3(t), hip, torso, ankle: { l: R([A0[0], fy, fz - FZ]), r: R([A0[0], fy, fz + FZ]) }, ballPin: { l: R([BP[0], BP[1], fz - FZ]), r: R([BP[0], BP[1], fz + FZ]) }, lineY: FL, grip: 'neu', neuRef: 'palmIn', kb: { l: [0, -1, 0], r: [0, -1, 0] },
            // Alan 10 Dec (4): the catching hand closes into its grip on the way down, so it lands already gripping (it landed flat and
            // snapped shut a frame later). From `CL` of the way through the flight it is the holder, with the bell left standing (kbLoose).
            ...(flying && xa >= E('PCL', 0.72) ? { kbSide: sg > 0 ? 'l' : 'r', kbLoose: true } : { kbSide: flying ? 'none' : bR > 0.5 ? 'r' : 'l' }), kbAt: HC, hand: { l: hl, r: hr } }; }) }); }
    // the library lists the same movement twice; the second entry shares the motion
    add('double-kettlebell-alternating-hang-clean', 'Double Kettlebell Alternating Hang Clean', 'Kettlebell', parent('alternating-hang-clean')); }
  // --- floor press: on the back, both bells held up; one arm lowers until the upper arm rests on the floor and presses back, then the other
  { const P = parent('dumbbell-floor-press'), path = armPath(P), back = [-1, -0.45, 0], kb = { l: back, r: back };
    const LEGS = { ankle: [Number(process.env.FPX ?? 0.88), Number(process.env.FPY ?? 0.1), 0.12], foot: Number(process.env.FPF ?? 75), toeOut: 10, kneePole: [0, 1, 0.1] };   /* reference GIF (9 Dec): legs straight on the floor, toes up */   /* palms toward the feet, so the back of the forearm faces the head */
    add('alternating-floor-press', 'Alternating Floor Press', 'Kettlebell', { ...P, equipment: [KB2], loop: true, tempo: [3.4, 0.2, 3.4, 0.2], keys: alternate(P, path, { kb, ...LEGS }) });
    // Batch 12 (9 Dec, reference GIF): one bell pressed with the right arm, the left arm resting on the floor out to the side, palm down
    add('one-arm-kettlebell-floor-press', 'One-Arm Kettlebell Floor Press', 'Kettlebell', { ...P, equipment: [{ type: 'kettlebell', n: 2, r: 0.08, side: 'r' }],
      keys: P.keys.map((k, i) => ({ ...body(k), t: k.t, ...LEGS, kb, relax: undefined, flat: [0, -1, 0, 1, 0, 0.35], hand: { l: [Number(process.env.LX ?? -0.1), Number(process.env.LY ?? 0.035), Number(process.env.LZ ?? -0.6)], r: path[i].hand }, elbow: { l: [Number(process.env.LEX ?? 0.3), Number(process.env.LEY ?? 0.3), -1], r: path[i].elbow } })) }); }
  EX.push(...late);
}
// C grip (Alan 2026-12-04): thumb wrapped round the bar or handle opposite the fingers
// ==================== Batch 15 (10 Dec): dumbbells, from the library's reference GIFs (tmp-dumbbell-gifs) ====================
const B15 = (() => {
  const E = (name, dflt) => (process.env[name] != null ? JSON.parse(process.env[name]) : dflt);
  const cl = (x) => Math.min(Math.max(x, 0), 1), s5 = (x) => { const t = cl(x); return t * t * t * (t * (6 * t - 15) + 10); }, ramp = (u, a, b) => s5((u - a) / (b - a));
  const mir = (p) => [p[0], p[1], -p[2]];
  // a point part-way along a list of poses (0 = first, 1 = last), straight between neighbours
  const at = (path, p, f) => { const x = cl(p) * (path.length - 1), i = Math.min(Math.floor(x), path.length - 2), g = x - i; return R(path[i][f].map((v, c) => lerp(v, path[i + 1][f][c], g))); };
  // looping, one arm at a time: right arm works in the first half of the loop, left arm in the second. `path` runs rest -> work.
  const altLoop = (base, path, extra = {}, N = 48) => Array.from({ length: N + 1 }, (_, i) => { const u = i / N, pr = ramp(u, 0.02, 0.2) - ramp(u, 0.27, 0.47), pl = ramp(u, 0.52, 0.7) - ramp(u, 0.77, 0.97);
    return { t: r3(u), ...base, hand: { l: mir(at(path, pl, 'hand')), r: at(path, pr, 'hand') }, elbow: { l: at(path, pl, 'elbow'), r: at(path, pr, 'elbow') }, ...(typeof extra === 'function' ? extra(pr, pl) : extra) }; });
  const strip = ({ t, hand, elbow, ...b }) => b;
  return { E, cl, s5, ramp, mir, at, altLoop, strip };
})();
// ---- 15a: presses ----
{
  const { E, mir, altLoop, strip } = B15;
  const hipS = standHip(0.0, 0.86), stand = { hip: hipS, torso: 2, ankle: STANCE, toeOut: STANCE_TOE }, shS = shoulder(hipS, 2);
  const hangL = R([shS[0] + 0.03, shS[1] - (M.upperArm + M.forearm) * 0.92, -0.235]), hangElbow = [1, 0.2, 0.15];
  const PR = verticalPress(stand, PRESS_FWD, 10, 0.038, 'overhead', true);                 // overhand, as the seated shoulder press (#6)
  const PN = verticalPress(stand, E('PNT', 30), 10, 0.02, 'overhead').map((k) => ({ ...k, grip: 'neu', neuRef: 'palmIn' }));   // palms in: elbows forward of the body
  // seated on a flat bench with no back support (reference), overhand
  { const seat = { hip: [0.05, 0.545], torso: -2, ankle: [0.5, 0.085, 0.24], toeOut: 14, kneePole: [1, 0.5, 0.25] };
    add('seated-dumbbell-press', 'Seated Dumbbell Press', 'Dumbbell', { equipment: [{ type: 'bench', x: -0.36, top: 0.44 }, { type: 'dumbbells' }], tempo: [1.6, 0.3, 1.1, 0.5], cam: [0.05, 1.0, 0], span: 1.1, keys: verticalPress(seat, PRESS_FWD, 10, 0.038, 'overhead', true) }); }
  add('standing-dumbbell-press', 'Standing Dumbbell Press', 'Dumbbell', { equipment: [{ type: 'dumbbells' }], tempo: [1.6, 0.3, 1.1, 0.5], cam: [0, 1.05, 0], span: 1.1, keys: PR });
  add('standing-palms-in-dumbbell-press', 'Standing Palms-In Dumbbell Press', 'Dumbbell', { equipment: [{ type: 'dumbbells' }], tempo: [1.6, 0.3, 1.1, 0.5], cam: [0, 1.05, 0], span: 1.1, keys: PN });
  // one arm at a time from the shoulders, palms in (reference)
  add('standing-alternating-dumbbell-press', 'Standing Alternating Dumbbell Press', 'Dumbbell', { equipment: [{ type: 'dumbbells' }], loop: true, tempo: [3.2, 0.1, 3.2, 0.1], cam: [0, 1.05, 0], span: 1.1,
    keys: altLoop(strip(PN[0]), [...PN].reverse()) });
  // one arm, palm in; the reference steadies the free hand on a bench back, here it hangs at the side as in the approved one-arm press
  add('standing-palm-in-one-arm-dumbbell-press', 'Standing Palm-In One-Arm Dumbbell Press', 'Dumbbell', { equipment: [{ type: 'dumbbells', side: 'r' }], tempo: [1.6, 0.3, 1.1, 0.5], cam: [0, 1.05, 0], span: 1.1,
    keys: PN.map((k) => ({ ...k, relax: true, hand: { l: hangL, r: k.hand }, elbow: { l: hangElbow, r: k.elbow } })) });
  // flat bench, palms facing in
  const BENCH = [{ type: 'bench', x: -0.2, top: 0.44 }, { type: 'dumbbells' }];
  const BN = verticalPress(LIE, E('BNT', 30), 22, 0.02).map((k) => ({ ...k, grip: 'neu', neuRef: 'ax' }));
  add('dumbbell-bench-press-with-neutral-grip', 'Dumbbell Bench Press with Neutral Grip', 'Dumbbell', { equipment: BENCH, tempo: [1.8, 0.3, 1.1, 0.5], cam: [-0.1, 0.65, 0], span: 1.1, keys: BN });
  // the library's second name for the incline palms-in press (#133): same motion
  add('hammer-grip-incline-db-bench-press', 'Hammer Grip Incline DB Bench Press', 'Dumbbell', JSON.parse(JSON.stringify((({ v, ...m }) => m)(EX.find((e) => e.slug === 'incline-dumbbell-bench-with-palms-facing-in').motion))));
  // close grip: the two dumbbells pressed together, palms in, elbows close to the ribs
  { const CG = verticalPress(LIE, E('CGT', 12), E('CGD', 20), 0.02).map((k) => ({ ...k, grip: 'neu', neuRef: 'ax', hand: R([k.hand[0], k.hand[1], E('CGZ', 0.085)]) }));
    add('close-grip-dumbbell-press', 'Close-Grip Dumbbell Press', 'Dumbbell', { equipment: BENCH, tempo: [1.8, 0.3, 1.1, 0.5], cam: [-0.1, 0.65, 0], span: 1.1, keys: CG }); }
  // one arm; the other hand rests on the stomach
  { const OB = verticalPress(LIE, PRESS_TUCK, 22, 0.038, 'bench', true), shL = shoulder(LIE.hip, LIE.torso), rest = R([shL[0] + E('OBX', 0.36), shL[1] + E('OBY', 0.155), -E('OBZ', 0.08)]);
    add('one-arm-dumbbell-bench-press', 'One Arm Dumbbell Bench Press', 'Dumbbell', { equipment: [{ type: 'bench', x: -0.2, top: 0.44 }, { type: 'dumbbells', side: 'r' }], tempo: [1.8, 0.3, 1.1, 0.5], cam: [-0.1, 0.65, 0], span: 1.1,
      keys: OB.map((k) => ({ ...k, relax: true, flat: E('OBF', [0, -1, 0, 0.4, 0, -1]), hand: { l: rest, r: k.hand }, elbow: { l: E('OBE', [0.2, -0.3, -1]), r: k.elbow } })) }); }
  // Tate press: from straight arms the elbows stay up and out while the forearms fold in, bringing the dumbbells down to the chest
  { const shL = shoulder(LIE.hip, LIE.torso), top = { hand: [shL[0] + 0.0, shL[1] + HANG * 0.97, 0.2], elbow: [0, 0.2, 1] }, bot = { hand: [shL[0] + E('TPX', 0.02), shL[1] + E('TPY', 0.29), E('TPZ', 0.09)], elbow: [0, 0.2, 1] };
    add('tate-press', 'Tate Press', 'Dumbbell', { equipment: BENCH, tempo: [1.6, 0.3, 1.1, 0.5], cam: [-0.1, 0.7, 0], span: 1.15,
      keys: [0, 0.25, 0.5, 0.75, 1].map((p) => ({ t: p, ...LIE, hand: R(top.hand.map((v, c) => lerp(v, bot.hand[c], p))), elbow: top.elbow })) }); }
}
// Face down on a bench sloping up to the chest, legs straight back with the toes on the floor (shared by the prone rows and raises)
B15.prone = (ph, hipY, gap = 0.1, ay = 0.235) => {
  const hp = [0, hipY], a = ax(ph), f = frontV(ph), S = shoulder(hp, ph), leg = (M.thigh + M.shin) * 0.985, axk = -Math.sqrt(leg * leg - (hp[1] - ay) ** 2);
  const base = { hip: hp, torso: ph, ankle: [r3(axk), ay, B15.E('PRZ', 0.32)], foot: -72, toeOut: 10, kneePole: [0, -1, 0], head: [-25, 0] };
  // the standard adjustable bench, turned round: its backrest (0.74 long) lies under the trunk with its top edge `gap` short of the shoulders
  const c = Math.hypot(S[0] - hp[0], S[1] - hp[1]) - gap - 0.37, off = B15.E('PRO', 0.2);
  const hv = [hp[0] + a[0] * (c - 0.38) + f[0] * (off - 0.135), hp[1] + a[1] * (c - 0.38) + f[1] * (off - 0.135)];
  const bench = { type: 'bench', incline: 90 - ph, hip: R(hv), flip: true, fit: ph, stand: true };
  return { base, S, bench, a, f };
};
// ---- 15b: curls ----
{
  const { E, cl, s5, ramp, mir } = B15;
  const hip = standHip(0.0, 0.855), phi = 3, sh = shoulder(hip, phi), stand = { hip, torso: phi, ankle: STANCE, toeOut: STANCE_TOE };
  const TH = [148, 120, 92, 64, 36, 8], fwd = (th) => 0.03 + 0.07 * Math.max(0, (th - 90) / 58), DB = [{ type: 'dumbbells' }];
  const L = M.forearm + 0.07, lin = (n) => Array.from({ length: n }, (_, i) => i / (n - 1));
  const copyOf = (slug) => JSON.parse(JSON.stringify((({ v, ...m }) => m)(EX.find((e) => e.slug === slug).motion)));
  // forearm swinging up from an elbow point `Ep`, in a vertical plane turned `a` degrees outward from straight ahead (0 = hanging)
  const swing = (Ep, th, a) => { const t = rad(th), c = rad(a); return R([Ep[0] + L * Math.sin(t) * Math.cos(c), Ep[1] - L * Math.cos(t), Ep[2] + L * Math.sin(t) * Math.sin(c)]); };
  // alternating, palms up: one arm curls while the other lowers
  { const g = (th) => curlGrip(sh, th, 0.23, fwd(th));
    add('dumbbell-alternate-bicep-curl', 'Dumbbell Alternate Bicep Curl', 'Dumbbell', { equipment: DB, tempo: [1.3, 0.2, 1.3, 0.2], cam: [0, 1.0, 0], span: 0.95,
      keys: TH.map((th, i) => { const r = g(th), l = g(TH[TH.length - 1 - i]); return { t: r3(i / (TH.length - 1)), ...stand, hand: { l: mir(l), r }, grip: 'sup', thumbC: true, elbow: [1, 0.35, 0.1] }; }) }); }
  // reverse curl: palms down
  { CURL_SIDE = -1; const keys = TH.map((th, i) => ({ t: r3(i / (TH.length - 1)), ...stand, hand: curlGrip(sh, Math.min(th, E('RCT', 135)), 0.23, fwd(th) + 0.035), grip: 'pro', thumbC: true, elbow: [1, 0.35, 0.1] })); CURL_SIDE = 1;
    add('standing-dumbbell-reverse-curl', 'Standing Dumbbell Reverse Curl', 'Dumbbell', { equipment: DB, tempo: [1.5, 0.2, 1.0, 0.4], cam: [0, 1.0, 0], span: 0.95, keys }); }
  // Zottman: up palms up, turn over at the top, down palms down, turn back at the bottom. `pt(th)` gives the grip point for the two grips.
  const zott = (pt, base, N = 48, top = 140, bot = 8, zOut = 0) => Array.from({ length: N + 1 }, (_, i) => { const u = i / N;
    const p = ramp(u, 0.0, 0.36) - ramp(u, 0.5, 0.88), roll = ramp(u, 0.36, 0.5) - ramp(u, 0.88, 1.0), th = bot + (top - bot) * p;
    const a = pt(th, 1), b = pt(th, -1);
    return { t: r3(u), ...base, hand: R(a.map((v, c) => lerp(v, b[c], roll) + (c === 2 ? zOut * 4 * roll * (1 - roll) : 0))), grip: 'sup', gripRoll: r3(-180 * roll), thumbC: true }; });
  add('zottman-curl', 'Zottman Curl', 'Dumbbell', { equipment: DB, loop: true, tempo: [3.2, 0.1, 3.2, 0.1], cam: [0, 1.0, 0], span: 0.95,
    keys: zott((th, s) => { CURL_SIDE = s; const g = curlGrip(sh, th, 0.23, fwd(th) + (s < 0 ? 0.035 : 0)); CURL_SIDE = 1; return g; }, { ...stand, elbow: [1, 0.35, 0.1] }, 48, 140, 14, E('ZZO', 0.05)) });
  // inner-biceps curls: upper arms turned out, so the forearms swing up and outward and the dumbbells finish outside the shoulders
  const IA = E('IBA', 42), ITH = [138, 113, 88, 63, 38, 13], iAxis = R([-Math.sin(rad(IA)), 0, Math.cos(rad(IA))]);
  // (Alan 10 Dec, reference GIF) the upper arms stay pointing down as in an ordinary curl. The dumbbells start in a neutral grip at the
  // sides; as they come up the wrists turn palms-up and the forearms open outward, so the dumbbells finish outside the shoulders.
  const inner = (base, S, z, pole, roll = 1) => ITH.map((th, i) => { const p = B15.cl((th - ITH[ITH.length - 1]) / (ITH[0] - ITH[ITH.length - 1])), o = B15.s5(p), tw = B15.s5(B15.cl(p / E('IBT', 0.7)));
    return { t: r3(i / (ITH.length - 1)), ...base, hand: swing([S[0] + E('IBX', 0.02), S[1] - M.upperArm * 0.98, z], th, IA * o), grip: 'sup', gripRoll: r3(roll * E('IBR', -80) * (1 - tw)), thumbC: true, elbow: pole, ...(roll ? {} : { gripRoll: r3(E('IIR', 25) * B15.s5(B15.cl((p - 0.35) / 0.65))) }) }; });   // no wrist turn (incline): the handle stays square to the forearm as seen from the front, so one end tips as the forearm leans out
  add('standing-inner-biceps-curl', 'Standing Inner-Biceps Curl', 'Dumbbell', { equipment: DB, tempo: [1.5, 0.2, 1.0, 0.4], cam: [0, 1.0, 0], span: 0.95, keys: inner(stand, sh, 0.245, E('IBE', [1, 0.35, 0.1])) });
  { const hp = [0.02, 0.58], seat = { hip: hp, torso: -5, ankle: [0.5, 0.085, 0.3], toeOut: SEAT_TOE, kneePole: [1, 0.2, 0.3] };
    add('seated-dumbbell-inner-biceps-curl', 'Seated Dumbbell Inner Biceps Curl', 'Dumbbell', { equipment: [{ type: 'bench', incline: 85, hip: hp }, { type: 'dumbbells' }], tempo: [1.5, 0.2, 1.0, 0.4], cam: [0.05, 0.9, 0], span: 1.1,
      keys: inner(seat, shoulder(hp, -5), 0.25, E('IBE', [1, 0.35, 0.1])) }); }
  { const hp = [0.1, 0.58], seat = { hip: hp, torso: -45, ankle: [0.6, 0.085, 0.28], toeOut: SEAT_TOE, kneePole: [0.6, 1, 0.4] }, S = shoulder(hp, -45);
    add('incline-inner-biceps-curl', 'Incline Inner Biceps Curl', 'Dumbbell', { equipment: [{ type: 'bench', incline: 45, hip: hp }, { type: 'dumbbells' }], tempo: [1.5, 0.3, 1.0, 0.4], cam: [-0.05, 0.85, 0], span: 1.1,
      keys: inner(seat, [S[0] - 0.02, S[1]], E('IIZ', 0.295), E('IIE', [0.5, 0.92, 0.12]), 0) }); }   // (Alan 10 Dec) no wrist turn here: the handle stays square to the forearm; elbows point at the floor, not out
  // the library's second incline curl: same motion as the incline dumbbell curl
  { const m = copyOf('incline-dumbbell-curl'); add('flexor-incline-dumbbell-curls', 'Flexor Incline Dumbbell Curls', 'Dumbbell', { ...m, keys: m.keys.map((k) => ({ ...k, gripRoll: E('FIR', -20) })) }); }   // (Alan 10 Dec) wrists turned in a little
  // prone incline curl: chest down on a low incline bench, legs straight back with the toes on the floor, arms hanging; forearms curl toward the face
  { const P = B15.prone(E('PIP', 62), E('PIH', 0.66)), S = P.S, PTH = [128, 104, 80, 56, 32, 8], Ep = [S[0], S[1] - M.upperArm * 0.98, 0.27];
    add('dumbbell-prone-incline-curl', 'Dumbbell Prone Incline Curl', 'Dumbbell', { tempo: [1.5, 0.3, 1.0, 0.4], cam: [0.1, 0.6, 0], span: 1.5, equipment: [P.bench, { type: 'dumbbells' }],
      keys: PTH.map((th, i) => ({ t: r3(i / (PTH.length - 1)), ...P.base, hand: swing(Ep, th, 0), grip: 'sup', thumbC: true, elbow: E('PIE', [0.85, -0.55, 0.2]) })) }); }
  // lying supine curl: flat on a bench, arms hanging down beside it and back toward the hips; the forearms fold up until the dumbbells are over the shoulders
  { const S = shoulder(LIE.hip, LIE.torso), UA = rad(E('LSA', 48)), Ep = [S[0] + Math.sin(UA) * M.upperArm * 0.98, S[1] - Math.cos(UA) * M.upperArm * 0.98, E('LSZ', 0.35)];
    const A = lin(6).map((p) => lerp(E('LST', 178), E('LSA', 48) + 4, p));   // forearm direction, degrees round from straight down toward the feet and up
    add('lying-supine-dumbbell-curl', 'Lying Supine Dumbbell Curl', 'Dumbbell', { equipment: [{ type: 'bench', x: -0.2, top: 0.44 }, { type: 'dumbbells' }], tempo: [1.6, 0.3, 1.1, 0.5], cam: [-0.1, 0.55, 0], span: 1.2,
      keys: A.map((an, i) => ({ t: r3(i / (A.length - 1)), ...LIE, hand: R([Ep[0] + L * Math.sin(rad(an)), Ep[1] - L * Math.cos(rad(an)), Ep[2]]), grip: 'sup', gripRoll: E('LSR', -25), thumbC: true, elbow: E('LSE', [1, 1, 0.3]) })) }); }   // (Alan 10 Dec) wrists turned in a little more
  // standing concentration curl: bent over with a wide stance, left hand on the left knee, right arm hanging between the legs and curling to the chest
  { const ph = E('SCP', 76), hp = [E('SCX', -0.3), E('SCH', 0.84)], S = shoulder(hp, ph), base = { hip: hp, torso: ph, ankle: [0, 0.085, E('SCZ', 0.26)], toeOut: 14, kneePole: E('SCK', [1, 0.1, 0.18]), head: [10, 0] };   // (Alan 10 Dec) feet and thighs no wider than this: a wide knee direction on a deep hinge splays the thighs and widens the hips
    const CI = rad(E('SCI', 50)), Ep = add3([[S[0], S[1], M.shoulderZ], 1], [unit([0.05, -1, -0.3]), M.upperArm * 0.98]), A = E('SCA', [108, 87, 66, 45, 24, 4]);
    add('standing-concentration-curl', 'Standing Concentration Curl', 'Dumbbell', { equipment: [{ type: 'dumbbells', side: 'r' }], tempo: [1.4, 0.3, 1.1, 0.4], cam: [0, 0.75, 0], span: 1.2,
      keys: A.map((an, i) => { const t = rad(an), d = [Math.sin(t) * Math.cos(CI), -Math.cos(t), -Math.sin(t) * Math.sin(CI)];
        return { t: r3(i / (A.length - 1)), ...base, hand: { l: R(E('SCL', [-0.136, 0.658, -0.174])), r: R(add3([Ep, 1], [d, L])) }, flat: E('SCF', [-0.75, -0.55, 0.1, 0.56, -0.74, -0.37]), grip: 'sup', neuRef: 'key', handAxis: R([E('SCS', -1) * Math.sin(CI), 0, E('SCS', -1) * Math.cos(CI)]), thumbC: true,   /* (Alan 11 Dec) the handle stays on the elbow's own hinge line for the whole curl, so the wrist never turns */ elbow: { l: E('SCEL', [0.2, 0.6, -1]), r: E('SCE', [0.8, -0.6, 0.2]) } }; }) }); }
  // preacher bench with dumbbells: both arms, palms up / palms in / Zottman
  { const src = EX.find((e) => e.slug === 'preacher-curl').motion, eq = [src.equipment[0], { type: 'dumbbells' }], PZ = 0.17;
    const strip2 = ({ bar, air, ...k }) => k, body = strip2(src.keys[0]); delete body.t;
    add('two-arm-dumbbell-preacher-curl', 'Two-Arm Dumbbell Preacher Curl', 'Dumbbell', { equipment: eq, tempo: src.tempo, cam: src.cam, span: src.span, keys: src.keys.map((k) => ({ ...strip2(k), hand: [k.bar[0], k.bar[1], PZ] })) });
    add('preacher-hammer-dumbbell-curl', 'Preacher Hammer Dumbbell Curl', 'Dumbbell', { equipment: eq, tempo: src.tempo, cam: src.cam, span: src.span, keys: src.keys.map((k) => ({ ...strip2(k), hand: [k.bar[0], k.bar[1], PZ], grip: 'neu', neuRef: 'palmIn' })) });
    const top = src.keys[0].bar, bot = src.keys[src.keys.length - 1].bar, kk = src.keys, pth = (p) => { const x = cl(p) * (kk.length - 1), i = Math.min(Math.floor(x), kk.length - 2), g = x - i; return [lerp(kk[i].bar[0], kk[i + 1].bar[0], g), lerp(kk[i].bar[1], kk[i + 1].bar[1], g), PZ]; };
    add('zottman-preacher-curl', 'Zottman Preacher Curl', 'Dumbbell', { equipment: eq, loop: true, tempo: [3.2, 0.1, 3.2, 0.1], cam: src.cam, span: src.span,
      keys: zott((th) => pth(1 - th / 100), body, 48, 100, 0) }); }
  // one arm over the back of an incline bench: standing behind it, knees soft, the upper arm lying down the pad; left hand on the top of the pad
  { const ph = E('OIP', 30), hp = [E('OIX', -0.2), E('OIH', 0.82)], S = shoulder(hp, ph), AA = rad(E('OIA', 42)), d = [Math.sin(AA), -Math.cos(AA)], nrm = [-Math.cos(AA), -Math.sin(AA)];
    const base = { hip: hp, torso: ph, ankle: [E('OIF', -0.1), 0.085, 0.2], toeOut: 12, kneePole: [1, 0.1, 0.2], head: [8, 0] };
    const Ep = [S[0] + d[0] * M.upperArm * 0.98, S[1] + d[1] * M.upperArm * 0.98], PL = 0.9, pz = E('OIZ', 0.16), c = add3([[S[0], S[1], 0], 1], [[d[0], d[1], 0], E('OIS', 0.14) + PL / 2], [[nrm[0], nrm[1], 0], E('OIN', 0.115)]);
    const pt = [c[0] - d[0] * PL / 2, c[1] - d[1] * PL / 2], pb = [c[0] + d[0] * PL / 2, c[1] + d[1] * PL / 2], B = [88, 62, 36, 10, -16, -36];
    // the standard adjustable bench with its backrest raised: the lifter stands behind it and the upper arm lies down the pad
    const H0 = R([S[0] + d[0] * E('OID', 0.89) - nrm[0] * E('OIN2', 0.03), S[1] + d[1] * E('OID', 0.89) - nrm[1] * E('OIN2', 0.03)]);
    add('standing-one-arm-dumbbell-curl-over-incline-bench', 'Standing One-Arm Dumbbell Curl Over Incline Bench', 'Dumbbell', { tempo: [1.5, 0.3, 1.0, 0.4], cam: [0.15, 0.8, 0], span: 1.4,
      equipment: [{ type: 'bench', incline: 90 - E('OIA', 42), hip: H0, z: pz, stand: true, fit: ph }, { type: 'dumbbells', side: 'r' }],
      keys: B.map((b, i) => { const t = rad(b); return { t: r3(i / (B.length - 1)), ...base, hand: { l: R(E('OIL', [S[0] + 0.03, S[1] - 0.57, -0.25])), r: R([Ep[0] + Math.cos(t) * L, Ep[1] + Math.sin(t) * L, M.shoulderZ + 0.01]) }, relax: true, grip: 'sup', thumbC: true, elbow: { l: [1, 0.3, 0.3], r: E('OIE', [0.75, -0.7, 0.1]) } }; }) }); }   // left arm hangs at the side (reaching across to the pad put it through the chest)
}
// ---- 15c: raises, rear delts, rows ----
{
  const { E, cl, s5, ramp, mir, at } = B15;
  const hip = standHip(0.0), stand = { hip, torso: 4, ankle: STANCE, toeOut: STANCE_TOE }, sh = shoulder(hip, 4), DB = [{ type: 'dumbbells' }], DBR = [{ type: 'dumbbells', side: 'r' }];
  const src = (slug) => JSON.parse(JSON.stringify(EX.find((e) => e.slug === slug).motion)), lin = (n) => Array.from({ length: n }, (_, i) => i / (n - 1));
  const onHip = { hand: R(E('OHH', [0.0, hip[1] + 0.03, -0.2])), elbow: E('OHE', [0.2, 0.8, 1]), flat: E('OHF', [0, 0, -1, 0.15, -1, 0]) };   // (Alan 10 Dec) left palm flat against the side of the hip, fingers down   // left hand resting on the hip
  const oneArm = (keys) => keys.map((k) => ({ ...k, relax: true, flat: onHip.flat, contact: false, hand: { l: onHip.hand, r: k.hand }, elbow: { l: onHip.elbow, r: k.elbow } }));
  // front raise with the two dumbbells side by side, palms facing in
  add('front-two-dumbbell-raise', 'Front Two-Dumbbell Raise', 'Dumbbell', { equipment: DB, tempo: [1.6, 0.2, 1.0, 0.6], cam: [0, 1.0, 0], span: 1.15,
    keys: [92, 68, 44, 22].map((el, i) => { const k = raiseAt(hip, 4, stand, el, 84); return { t: r3(i / 3), ...k, hand: R([k.hand[0], k.hand[1], E('F2Z', 0.1)]), grip: 'neu', neuRef: 'frontUp' }; }) });
  // "dumbbell raise": the library's second upright row, dumbbells a little wider
  { const m = src('standing-dumbbell-upright-row'); delete m.v;
    // (Alan 10 Dec) with the elbows pulled as high as the approved upright row's top, the skin round the shoulders and upper lats caves in
    // and wrinkles on these two. They stop lower, elbows about level with the shoulders, where the skin holds up.
    { const f = E('URT', 0.35), A = m.keys[0], Bk = m.keys[1]; m.keys[0] = { ...A, hand: R(A.hand.map((v, c) => lerp(Bk.hand[c], v, f))), elbow: R(A.elbow.map((v, c) => lerp(Bk.elbow[c], v, f))) };
      const sg = E('URS', 0.04); if (sg) m.keys = m.keys.map((k, i) => ({ ...k, shrug: r3(sg * [1, 0.6, 0.2, 0][i]) })); }
    add('dumbbell-raise', 'Dumbbell Raise', 'Dumbbell', { ...m, keys: m.keys });   // same path as the approved upright row (4 cm wider hands pushed the shoulders further into a pose the skin handles badly)
    add('dumbbell-one-arm-upright-row', 'Dumbbell One-Arm Upright Row', 'Dumbbell', { ...m, equipment: DBR, keys: oneArm(m.keys) }); }
  add('one-arm-side-laterals', 'One-Arm Side Laterals', 'Dumbbell', { ...(({ v, ...m }) => m)(src('side-lateral-raise')), equipment: DBR, keys: oneArm(src('side-lateral-raise').keys) });
  // straight arms from the thighs all the way overhead
  add('standing-dumbbell-straight-arm-front-delt-raise-above-head', 'Standing Dumbbell Straight-Arm Front Delt Raise Above Head', 'Dumbbell', { equipment: DB, tempo: [2.0, 0.2, 1.6, 0.5], cam: [0, 1.1, 0], span: 1.3,
    keys: E('AHE', [160, 128, 96, 64, 32, 12]).map((el, i, A) => ({ t: r3(i / (A.length - 1)), ...raiseAt(hip, 4, stand, el, 86), grip: 'pro', neuRef: undefined, elbow: R([Math.sin(rad(el)), Math.cos(rad(el)), 0.15]) })) });   // (Alan 10 Dec) the elbow's bend direction turns with the arm (back when hanging, down in front, forward overhead); held fixed, the upper arm rolled as it rose and the shoulder and arm muscles wobbled
  // incline bench
  const hpI = [0.1, 0.58], seatI = { hip: hpI, torso: -45, ankle: [0.6, 0.085, 0.28], toeOut: SEAT_TOE, kneePole: [0.6, 1, 0.4] }, INC = [{ type: 'bench', incline: 45, hip: hpI }, { type: 'dumbbells' }];
  add('front-incline-dumbbell-raise', 'Front Incline Dumbbell Raise', 'Dumbbell', { equipment: INC, tempo: [1.6, 0.2, 1.0, 0.6], cam: [-0.05, 0.9, 0], span: 1.2,
    keys: E('FIE', [132, 104, 76, 50]).map((el, i, A) => { const k = raiseAt(hpI, -45, seatI, el, 82); return { t: r3(i / (A.length - 1)), ...k, hand: R([k.hand[0], k.hand[1], Math.max(k.hand[2], 0.3)]), grip: 'pro', neuRef: undefined }; }) });
  // incline shoulder raise: arms straight up, only the shoulders push the dumbbells a few centimetres higher
  // (Alan's video, 10 Dec) arms locked straight up, shoulder width apart, palms facing each other; the shoulders push up off the bench
  // and the dumbbells rise a few centimetres. The rig can only lift the shoulders along the torso (`shrug`), so the lift is part
  // shrug and part a hair more elbow lock.
  { const S = shoulder(hpI, -45), a = ax(-45), reach = HANG * E('ISR', 0.975), lift = E('ISD', 0.04);
    add('dumbbell-incline-shoulder-raise', 'Dumbbell Incline Shoulder Raise', 'Dumbbell', { equipment: INC, tempo: [1.0, 0.4, 0.9, 0.4], cam: [-0.05, 1.0, 0], span: 1.2,
      keys: [0, 0.5, 1].map((p) => ({ t: p, ...seatI, shrug: r3(E('ISS', 0.03) * (1 - p)), hand: R([S[0] + a[0] * E('ISS', 0.03) * (1 - p) + 0.01, S[1] + reach - lift * p, M.shoulderZ + 0.01]), grip: 'neu', neuRef: 'ax', thumbC: true, elbow: E('ISE', [0.3, 0.3, 1]), bulk: E('ISB', [0.3, 1]) })) }); }   // `bulk` (Alan 11 Dec): his lats flared too wide with the arms straight up; the wing is held to 30% here
  // around the worlds: flat on a bench, straight arms sweep level from beside the hips out wide and round to overhead, palms up
  { const S = shoulder(LIE.hip, LIE.torso), sg = E('AWS', -1);
    add('around-the-worlds', 'Around The Worlds', 'Dumbbell', { equipment: [{ type: 'bench', x: -0.2, top: 0.44 }, { type: 'dumbbells' }], tempo: [2.0, 0.3, 2.0, 0.3], cam: [-0.1, 0.6, 0], span: 1.5,
      keys: E('AWE', [156, 128, 100, 72, 44, 18]).map((el, i, A) => { const k = raiseAt(LIE.hip, LIE.torso, LIE, el, 0), e = rad(el); return { t: r3(i / (A.length - 1)), ...k, elbow: E('AWP', [0, 1, 0.3]), grip: 'neu', neuRef: 'key', grip: E('AWG', 'neu'), handAxis: R([-sg * Math.sin(e), 0, sg * Math.cos(e)]) }; }) }); }
  // iron cross: squat with the arms straight out in front, stand up while they open out to the sides
  { const sq = src('dumbbell-squat');
    add('iron-cross', 'Iron Cross', 'Dumbbell', { equipment: DB, tempo: [1.8, 0.3, 1.4, 0.5], cam: [0, 0.8, 0], span: 1.2,
      keys: lin(7).map((p) => { const x = p * (sq.keys.length - 1), i = Math.min(Math.floor(x), sq.keys.length - 2), g = x - i, A = sq.keys[i], Bk = sq.keys[i + 1];
        const hp = R([lerp(A.hip[0], Bk.hip[0], g), lerp(A.hip[1], Bk.hip[1], g)]), tor = r3(lerp(A.torso, Bk.torso, g)), base = { hip: hp, torso: tor, ankle: A.ankle, toeOut: A.toeOut, kneePole: A.kneePole };
        const az = E('ICZ', 84) * s5(p), k = raiseAt(hp, tor, base, 88 + tor * Math.sin(rad(az)), az);
        return { t: r3(p), ...k }; }) }); }
  // bent-over rear delt raise with the forehead resting on the top of an incline bench
  { const m = src('reverse-flyes'); delete m.v; const th = E('HBI', 55), F = E('HBF', [0.5, 1.12]), p = -rad(90 - th), bx = [Math.sin(p), Math.cos(p)], bk = [-Math.cos(p), Math.sin(p)];
    const H0 = R([F[0] - bx[0] * 0.75 - bk[0] * 0.135 + E('HBDX', 0.02), F[1] - bx[1] * 0.75 - bk[1] * 0.135 + E('HBDY', -0.04)]);   // the backrest's top end sits just under the forehead
    add('bent-over-dumbbell-rear-delt-raise-with-head-on-bench', 'Bent Over Dumbbell Rear Delt Raise With Head On Bench', 'Dumbbell', { ...m, cam: [0.3, 0.85, 0], span: 1.5,
      equipment: [{ type: 'bench', incline: th, hip: H0, stand: true, fit: 62, adj: { male: E('HBM', [-0.055, -0.01]), female: E('HBW', [-0.01, 0]) } }, { type: 'dumbbells' }],
      keys: m.keys.map((k) => ({ ...k, head: E('HBH', [10, 0]) })) }); }
  // prone on an incline bench: row
  { const P = B15.prone(62, 0.66), S = P.S, bot = [S[0], S[1] - HANG * 0.97, 0.27], top = [S[0] + E('IRX', -0.01), S[1] + E('IRY', -0.23), 0.3];
    add('dumbbell-incline-row', 'Dumbbell Incline Row', 'Dumbbell', { equipment: [P.bench, { type: 'dumbbells' }], tempo: [1.3, 0.3, 1.1, 0.5], cam: [0.1, 0.6, 0], span: 1.5,
      keys: lin(5).map((p) => ({ t: p, ...P.base, hand: R(top.map((v, c) => lerp(v, bot[c], p))), grip: 'pro', thumbC: true, elbow: E('IRE', [0.3, 1, 0.8]) })) });
    // reverse fly finishing with the thumbs turned up
    const L = 0.56, angs = [80, 56, 32, 8];
    add('reverse-flyes-with-external-rotation', 'Reverse Flyes With External Rotation', 'Dumbbell', { equipment: [P.bench, { type: 'dumbbells' }], tempo: [1.5, 0.3, 1.1, 0.5], cam: [0.1, 0.6, 0], span: 1.6,
      keys: angs.map((a_, i) => { const a = rad(a_); return { t: r3(i / (angs.length - 1)), ...P.base, hand: R([S[0] + 0.02, S[1] - L * Math.cos(a), M.shoulderZ + L * Math.sin(a) - 0.03]), grip: 'pro', gripRoll: r3(E('RER', 90) * (a_ - 8) / 72), thumbC: true, elbow: [0.1, 0.5, 1] }; }) }); }
  // prone on a flat, tall bench: rear lateral raise, both arms and one arm
  { const hp = [0, E('LRHY', 0.6)], ph = 90, S = shoulder(hp, ph), leg = (M.thigh + M.shin) * 0.985, ay = 0.2, L = 0.56, angs = [82, 58, 34, 10];
    const P = { base: { hip: hp, torso: ph, ankle: [E('LRAX', -0.86), E('LRAY', 0.56), 0.1], foot: E('LRF', -62), toeOut: 4, kneePole: [0, -1, 0] }, bench: { type: 'bench', x: E('LRX', -0.16), top: 0.44 } };   // lying full length on the bench, chest at its front end, feet off the back
    // the standard flat bench is low, so the arms cannot hang straight: at the bottom the elbows stay bent with the dumbbells just off the floor
    const keys = angs.map((a_, i) => { const a = rad(a_); return { t: r3(i / (angs.length - 1)), ...P.base, head: [-12, 0], hand: R([S[0] + 0.02, Math.max(S[1] - L * Math.cos(a), E('LRY', 0.14)), M.shoulderZ + L * Math.sin(a) - 0.03]), grip: 'neu', neuRef: 'ax', thumbC: true, elbow: [0.1, 0.5, 1] }; });
    add('dumbbell-lying-rear-lateral-raise', 'Dumbbell Lying Rear Lateral Raise', 'Dumbbell', { equipment: [P.bench, { type: 'dumbbells' }], tempo: [1.5, 0.3, 1.1, 0.5], cam: [0.1, 0.6, 0], span: 1.6, keys });
    const rest = R(E('LRR', [S[0] - 0.12, 0.338, -0.1]));   // (Alan 10 Dec) free hand pressed up against the underside of the bench
    add('dumbbell-lying-one-arm-rear-lateral-raise', 'Dumbbell Lying One-Arm Rear Lateral Raise', 'Dumbbell', { equipment: [P.bench, { type: 'dumbbells', side: 'r' }], tempo: [1.5, 0.3, 1.1, 0.5], cam: [0.1, 0.6, 0], span: 1.6,
      keys: keys.map((k) => ({ ...k, relax: true, flat: [0, 1, 0, 0.2, 0, -1], contact: false, hand: { l: rest, r: k.hand }, elbow: { l: E('LRE', [0.3, -1, 0.5]), r: k.elbow } })) }); }
  // Cuban press (Alan's reference video, 10 Dec): upright row until the elbows are level with the shoulders and the dumbbells hang at
  // chest height; the forearms then swing forward and up about the elbows, which stay where they are, to a goalpost position; press
  // overhead; and back down the same way.
  { const El = [sh[0] + E('CBX', 0.0), sh[1] + E('CBY', -0.03), M.shoulderZ + E('CBZ', 0.27)], F = M.forearm + 0.07, fa = (a) => [El[0] + F * Math.cos(rad(a)) * 0.98 + 0.02, El[1] + F * Math.sin(rad(a)), El[2] - 0.03 * Math.cos(rad(a))];
    const pts = [[sh[0] + 0.01, sh[1] + HANG * 0.95, 0.25], [sh[0] + 0.02, sh[1] + 0.47, 0.34], fa(84), fa(55), fa(25), fa(-5), fa(-35), fa(-62), fa(-84), [sh[0] + 0.07, sh[1] - 0.46, 0.33], [sh[0] + 0.05, sh[1] - HANG * 0.97, 0.26]];
    const d = [0]; for (let i = 1; i < pts.length; i++) d.push(d[i - 1] + Math.hypot(...pts[i].map((v, c) => v - pts[i - 1][c])));
    add('cuban-press', 'Cuban Press', 'Dumbbell', { equipment: DB, tempo: [3.0, 0.3, 3.0, 0.4], cam: [0, 1.1, 0], span: 1.3,
      keys: pts.map((h, i) => ({ t: r3(d[i] / d[d.length - 1]), ...stand, hand: R(h), grip: 'pro', thumbC: true, elbow: E('CBP', [0.1, 0.3, 1]), shrug: r3(E('CBS', 0.04) * [0.25, 0.6, 1, 1, 1, 1, 1, 1, 0.9, 0.4, 0][i]) })) }); }   // shoulders lift with the elbows, which keeps the skin between the traps and the delts from caving in
}
// ---- 15d: flyes, pullover, triceps, legs ----
{
  const { E, cl, s5, ramp, mir } = B15;
  const src = (slug) => JSON.parse(JSON.stringify((({ v, ...m }) => m)(EX.find((e) => e.slug === slug).motion))), lin = (n) => Array.from({ length: n }, (_, i) => i / (n - 1));
  const SL = shoulder(LIE.hip, LIE.torso), BENCH = [{ type: 'bench', x: -0.2, top: 0.44 }, { type: 'dumbbells' }], BENCHR = [{ type: 'bench', x: -0.2, top: 0.44 }, { type: 'dumbbells', side: 'r' }];
  const dec = src('decline-dumbbell-bench-press'), decBase = (({ t, hand, elbow, ...b }) => b)(dec.keys[0]), SD = shoulder(decBase.hip, decBase.torso);
  // the arm work of a flat-bench exercise carried onto the decline bench: same hand positions relative to the shoulders
  const onDecline = (keys) => keys.map((k) => ({ ...k, ...decBase, hand: R([k.hand[0] - SL[0] + SD[0], k.hand[1] - SL[1] + SD[1], k.hand[2]]) }));
  const restL = R([SL[0] + E('OBX', 0.36), SL[1] + E('OBY', 0.155), -E('OBZ', 0.08)]), restE = E('OBE', [0.2, -0.3, -1]), restF = E('OBF', [0, -1, 0, 0.4, 0, -1]);   // left hand resting on the stomach
  const fly = src('dumbbell-flyes'), ext = src('lying-dumbbell-tricep-extension');
  add('decline-dumbbell-flyes', 'Decline Dumbbell Flyes', 'Dumbbell', { ...fly, equipment: dec.equipment, cam: dec.cam, span: dec.span, keys: onDecline(fly.keys) });
  { const m = src('incline-dumbbell-flyes');   // palms turn to face forward as the arms open, and back to facing each other at the top
    add('incline-dumbbell-flyes-with-a-twist', 'Incline Dumbbell Flyes With A Twist', 'Dumbbell', { ...m, keys: m.keys.map((k) => ({ ...k, gripRoll: r3(E('IFR', -75) * s5(k.t)) })) }); }
  add('one-arm-flat-bench-dumbbell-flye', 'One-Arm Flat Bench Dumbbell Flye', 'Dumbbell', { ...fly, equipment: BENCHR, keys: fly.keys.map((k) => ({ ...k, relax: true, flat: restF, hand: { l: restL, r: k.hand }, elbow: { l: restE, r: k.elbow } })) });
  // straight-arm pullover: the bent-arm pullover's grip on one dumbbell, arms kept long
  { const m = src('bent-arm-dumbbell-pullover'), r = E('SPR', 0.56), A = E('SPA', [4, 32, 60, 86]);
    add('straight-arm-dumbbell-pullover', 'Straight-Arm Dumbbell Pullover', 'Dumbbell', { ...m, keys: m.keys.map((k, i) => { const a = rad(A[i]), b = [SL[0] - r * Math.sin(a), SL[1] + r * Math.cos(a)];
      // (Alan 11 Dec, second pass) the grip is the one in his reference: the dumbbell hangs upright and both palms press up against the
      // underside of its top plate, wrists bent back, fingers turned in round the bar so one hand's fingers lie over the other's.
      // The dumbbell is placed from the hands (bellRel) so it sits in them on every body.
      const d = [-Math.sin(a), Math.cos(a)], tau = rad(Math.max(0, E('SPT', 25) - A[i])), n = [Math.sin(tau), Math.cos(tau)], f = [-n[1], n[0]];   // n: plate normal (up, tipped toward the feet at the top so the wrists bend back 65 deg at most); f: fingers, toward the head
      const inA = rad(E('SPI', 45)), c = Math.cos(inA), sI = Math.sin(inA), W = [SL[0] + r * d[0], SL[1] + r * d[1]], wz = E('SPZ', 0.058), drop = E('SPD', 0.012), pc = E('SPP', 0), under = E('SPU', 0.012);
      const { flat, cup, cupT, thumbC, contact, bell, bellAxis, ...kk } = k;
      return { ...kk, hand: { l: R([W[0] - n[0] * drop, W[1] - n[1] * drop, -wz]), r: R([W[0], W[1], wz]) }, contact: false, flat: R([n[0], n[1], 0, f[0] * c, f[1] * c, -sI]), ...(E('SPK', 0) ? { cup: true, cupT: E('SPC', [-30, -10, 0]) } : {}), thumbC: true,
        bellRel: R([f[0] * c * pc - n[0] * (under + drop / 2), f[1] * c * pc - n[1] * (under + drop / 2), 0]), bellAxis: R([n[0], n[1], 0]), elbow: E('SPE', [0, 0, 1]) }; }), equipment: [m.equipment[0], { ...m.equipment[1], r: E('SPQ', 0.075) }] }); }
  // lying triceps extensions
  add('decline-dumbbell-triceps-extension', 'Decline Dumbbell Triceps Extension', 'Dumbbell', { ...ext, equipment: dec.equipment, cam: dec.cam, span: dec.span, keys: onDecline(ext.keys).map((k) => ({ ...k, grip: 'neu', neuRef: 'palmIn' })) });   // (Alan's video 11 Dec) neutral grip, palms facing each other
  add('dumbbell-tricep-extension-pronated-grip', 'Dumbbell Tricep Extension - Pronated Grip', 'Dumbbell', { ...ext, keys: ext.keys.map((k) => ({ ...k, grip: 'pro', hand: R([k.hand[0], k.hand[1], k.hand[2] + E('TPW', 0.09) * k.t]) })) });
  // one arm (Alan's video, 11 Dec): the upper arm stays upright and the dumbbell comes down beside the head on its own side, as in the
  // two-arm lying extension; the free hand reaches across and holds the working upper arm just below the elbow
  // (Alan 11 Dec) the holding hand went into the biceps. Its palm now lies on the front of the working upper arm (the side toward the
  // feet), fingers across the arm and curled round it.
  { const hold = R(E('OPH', [SL[0] + 0.052, SL[1] + 0.197, 0.14])), HF = { flat: E('OPF', [-0.97, -0.26, 0, 0, 0, -1]), cup: true, cupF: E('OPC', [22, 16, 8]), contact: false };
    const one = (grip) => ext.keys.map((k) => ({ ...k, relax: true, ...HF, grip, hand: { l: hold, r: R([k.hand[0], k.hand[1], k.hand[2] + E('TPW', 0.09) * k.t]) }, elbow: { l: E('OPE', [1, -0.6, -0.3]), r: k.elbow } }));
    // pronated (Alan's second video): the upper arm still stays upright, but the forearm folds across, the dumbbell coming down over the
    // upper chest and chin toward the other shoulder, above the holding arm
    { const top = ext.keys[0].hand, bot = E('OPB', [-0.3, 0.95, -0.04]);
      add('one-arm-pronated-dumbbell-triceps-extension', 'One Arm Pronated Dumbbell Triceps Extension', 'Dumbbell', { ...ext, equipment: BENCHR,
        keys: lin(5).map((p) => ({ ...ext.keys[0], t: p, relax: true, ...HF, grip: 'pro', hand: { l: hold, r: R(top.map((v, c) => lerp(v, bot[c], p))) }, elbow: { l: E('OPE', [1, -0.6, -0.3]), r: E('OPR', [0, -1, 0.3]) } })) }); }
    add('one-arm-supinated-dumbbell-triceps-extension', 'One Arm Supinated Dumbbell Triceps Extension', 'Dumbbell', { ...ext, equipment: BENCHR, keys: one('sup') }); }
  // kickbacks
  { const kb = src('tricep-dumbbell-kickback'), K0 = kb.keys[0], SK = shoulder(K0.hip, K0.torso);
    add('standing-bent-over-two-arm-dumbbell-triceps-extension', 'Standing Bent-Over Two-Arm Dumbbell Triceps Extension', 'Dumbbell', kb);
    const lh = R(E('KBL', [-0.02, 0.69, -0.17]));
    add('standing-bent-over-one-arm-dumbbell-triceps-extension', 'Standing Bent-Over One-Arm Dumbbell Triceps Extension', 'Dumbbell', { ...kb, equipment: [{ type: 'dumbbells', side: 'r' }],
      keys: kb.keys.map((k) => ({ ...k, relax: true, flat: E('KBF', [-0.78, -0.62, 0, 0.62, -0.78, 0.1]), contact: false, handKnee: { l: E('KBK', [-0.026, 0.176, 0.017]) }, hand: { l: lh, r: k.hand }, elbow: { l: [0.3, 0.6, 1], r: k.elbow } })) });   // (Alan 11 Dec) left palm flat on the left thigh, placed from each body's own knee
    const sb = src('seated-bent-over-rear-delt-raise'), B0 = (({ t, hand, elbow, grip, neuRef, ...b }) => b)(sb.keys[0]), SS = shoulder(B0.hip, B0.torso), dphi = rad(B0.torso - K0.torso);
    const rot = (h) => { const dx = h[0] - SK[0], dy = h[1] - SK[1]; return R([SS[0] + dx * Math.cos(dphi) + dy * Math.sin(dphi), SS[1] - dx * Math.sin(dphi) + dy * Math.cos(dphi), h[2]]); };
    add('seated-bent-over-one-arm-dumbbell-triceps-extension', 'Seated Bent-Over One-Arm Dumbbell Triceps Extension', 'Dumbbell', { ...kb, equipment: [sb.equipment[0], { type: 'dumbbells', side: 'r' }], cam: sb.cam, span: sb.span,
      keys: (() => { const P = kb.keys.map((k) => rot(k.hand)), [a, b, c] = [P[0], P[1], P[P.length - 1]];
        // the forearm turns about the elbow: find that point from the hand path, then let the arm finish further back, close to level (Alan 11 Dec)
        const d = 2 * (a[0] * (b[1] - c[1]) + b[0] * (c[1] - a[1]) + c[0] * (a[1] - b[1])), q = (v) => v[0] * v[0] + v[1] * v[1];
        const cx = (q(a) * (b[1] - c[1]) + q(b) * (c[1] - a[1]) + q(c) * (a[1] - b[1])) / d, cy = (q(a) * (c[0] - b[0]) + q(b) * (a[0] - c[0]) + q(c) * (b[0] - a[0])) / d, rr = Math.hypot(a[0] - cx, a[1] - cy);
        const an = (v) => Math.atan2(v[1] - cy, v[0] - cx), a0 = an(a) - rad(E('SKB', 14)), a1 = an(c);
        return kb.keys.map((k, i) => { const t = lerp(a0, a1, i / (kb.keys.length - 1)); return { ...k, ...B0, relax: true, flat: E('WCFL', [0, -1, 0, 1, -0.25, 0]), contact: false, handKnee: { l: E('SKK', [-0.03, 0.095, 0]) },
          hand: { l: R(E('SKL', [0.4, 0.6, -0.16])), r: R([cx + rr * Math.cos(t), cy + rr * Math.sin(t), P[i][2]]) }, elbow: { l: E('SKE', [0.6, -0.2, 1]), r: k.elbow } }; }); })() }); }
  add('standing-one-arm-dumbbell-triceps-extension', 'Standing One-Arm Dumbbell Triceps Extension', 'Dumbbell', src('dumbbell-one-arm-triceps-extension'));
  // squat down to touch a bench
  { const sq = src('dumbbell-squat'), yb = E('SBY', 0.56), ks = sq.keys; let p = 1;
    for (let i = 0; i < ks.length - 1; i++) if (ks[i].hip[1] >= yb && ks[i + 1].hip[1] < yb) p = (i + (ks[i].hip[1] - yb) / (ks[i].hip[1] - ks[i + 1].hip[1])) / (ks.length - 1);
    const at = (q) => { const x = q * (ks.length - 1), i = Math.min(Math.floor(x), ks.length - 2), g = x - i, A = ks[i], Bk = ks[i + 1]; return { ...A, hip: R([lerp(A.hip[0], Bk.hip[0], g), lerp(A.hip[1], Bk.hip[1], g)]), torso: r3(lerp(A.torso, Bk.torso, g)), hand: R(A.hand.map((v, c) => lerp(v, Bk.hand[c], g))) }; };
    const bot = at(p);
    add('dumbbell-squat-to-a-bench', 'Dumbbell Squat To A Bench', 'Dumbbell', { ...sq, cam: [-0.1, 0.75, 0], span: 1.3, equipment: [{ type: 'bench', x: r3(bot.hip[0] - 0.55), top: 0.44, stand: true, topAdj: { male: E('SBM', 0.02), female: E('SBW', -0.03) } }, { type: 'dumbbells' }],
      keys: lin(5).map((q) => ({ ...at(q * p), t: q })) }); }
  // single-leg Romanian deadlift (Alan's video, 11 Dec): standing on the right leg, knee soft throughout; the left leg starts behind with
  // its toes on the floor and the heel up, then rises behind in line with the back, knee slightly bent, as the trunk hinges forward
  { const hip0 = standHip(0.0, E('SRH', 0.84)), leg = (M.thigh + M.shin) * E('SRK', 0.94), la0 = E('SRA', 22), la1 = E('SRB', 86);
    add('single-leg-dumbbell-romanian-deadlift', 'Single Leg Dumbbell Romanian Deadlift', 'Dumbbell', { equipment: [{ type: 'dumbbells' }], tempo: [1.8, 0.3, 1.4, 0.5], cam: [-0.2, 0.8, 0], span: 1.7,
      keys: E('SRP', [84, 66, 48, 30, 14, 4]).map((ph, i, A) => { const p = (ph - 4) / 80, hp = R([hip0[0] - 0.08 * p, hip0[1] - 0.02 * p]), S = shoulder(hp, ph), la = rad(lerp(la0, la1, p));
        const al = [hp[0] - leg * Math.sin(la), Math.max(hp[1] - leg * Math.cos(la), E('SRT', 0.2)), -0.12];
        return { t: r3(i / (A.length - 1)), hip: hp, torso: ph, plant: 'r', freeLeg: 'l', ankle: { l: R(al), r: [0, 0.085, 0.12] }, foot: [r3(lerp(E('SRF', -40), -72, s5(p))), 0], toeOut: [0, 8], kneePole: { l: [Math.cos(la), -Math.sin(la), 0].map(r3), r: [1, 0.1, 0.12] },
          hand: R([S[0] + 0.02 + E('SRX', 0.1) * (1 - p), S[1] - HANG * 0.985 + 0.02 * (1 - p), E('SRZ', 0.17)]), grip: 'neu', neuRef: 'palmIn', thumbC: true, elbow: [1, 0.2, 0.15], head: [r3(-10 * p), 0] }; }) }); }
  // dumbbell clean (Alan's video, 11 Dec), one continuous loop: from a squat with the dumbbells by the ankles, drive up hard to
  // standing; the dumbbells ride that momentum up and turn over onto the shoulders as the lifter drops under them into a squat; stand
  // up with them racked; lower them in front and squat back down to the floor.
  { const sq = src('dumbbell-squat'), ks = sq.keys, N = 60;
    const body = (q, lean) => { const x = B15.cl(q) * (ks.length - 1), i = Math.min(Math.floor(x), ks.length - 2), g = x - i, A = ks[i], Bk = ks[i + 1]; return { hip: R([lerp(A.hip[0], Bk.hip[0], g), lerp(A.hip[1], Bk.hip[1], g)]), torso: r3(lerp(A.torso, Bk.torso, g) + lean), ankle: A.ankle, toeOut: A.toeOut, kneePole: A.kneePole }; };
    const up = (u, a, b) => ramp(u, a, b);
    add('dumbbell-clean', 'Dumbbell Clean', 'Dumbbell', { equipment: [{ type: 'dumbbells' }], loop: true, tempo: [2.8, 0.1, 2.8, 0.1], cam: [0, 0.8, 0], span: 1.3,
      keys: lin(N + 1).map((u) => { const q = 1 - up(u, 0, 0.14) + E('DCQ', 0.85) * (up(u, 0.17, 0.32) - up(u, 0.42, 0.6)) + up(u, 0.84, 1), lean = E('DCL', 10) * (1 - up(u, 0, 0.12) + up(u, 0.86, 1));
        const b = body(q, lean), S = shoulder(b.hip, b.torso), w = up(u, 0.09, 0.26) - up(u, 0.7, 0.84);
        const hang = [S[0] + 0.01, Math.max(S[1] - HANG * 0.985, E('DCF', 0.15)), 0.34], rack = [S[0] + E('DCX', 0.06), S[1] + E('DCY', 0.09), E('DCZ', 0.23)], mid = [S[0] + 0.27, S[1] - 0.28, 0.31];
        const hnd = w < 0.5 ? hang.map((v, c) => lerp(v, mid[c], w * 2)) : mid.map((v, c) => lerp(v, rack[c], w * 2 - 1)), pl = E('DCE', [1, 0.1, 0.2]), pr = pl;
        return { t: r3(u), ...b, hand: R(hnd), grip: 'neu', neuRef: 'palmIn', thumbC: true, elbow: R(pl.map((v, c) => lerp(v, pr[c], w))) }; }) }); }
}
// close-grip push-up with both hands on the top plate of a dumbbell standing on end
pushVariant('close-grip-push-up-off-of-a-dumbbell', 'Close-Grip Push-Up off of a Dumbbell', { handY: 0.3, handZ: 0.055, elbow: [1, 0.5, 0.1], fingerIn: -0.05, lowAdd: 0.07 });
{ const e = EX[EX.length - 1], hx = e.motion.keys[0].hand[0] + Number(process.env.CPX ?? 0.07); e.tag = 'Dumbbell';
  e.motion.equipment = [{ type: 'parts', pinHands: true, atHands: e.motion.keys[0].hand[0], boxes: [], rods: [[hx, 0.06, 0, hx, 0.24, 0, 0.018, 'frame'], [hx, 0.0, 0, hx, 0.07, 0, 0.11, 'frame'], [hx, 0.23, 0, hx, 0.3, 0, 0.11, 'frame']] }]; }
// ---- 15e: wrist curls ----
// The forearm lies still (on the thighs or across a bench) and only the hand moves: the grip point swings about the wrist and the
// key's `wristExt` bends the wrist by the same angle, so the forearm stays where it is.
{
  const { E, mir } = B15;
  const lin = (n) => Array.from({ length: n }, (_, i) => i / (n - 1));
  const wristKeys = (base, W, fd, grip, a0, a1, pole, n = 5, sgn = E('WXS', 1)) => lin(n).map((p) => { const a = lerp(a0, a1, p), t = rad(a) + fd;
    return { t: p, ...base, hand: R(W), wristPin: true, grip, wristExt: r3(sgn * a * (grip === 'sup' ? 1 : -1)), thumbC: true, elbow: pole }; });
  // seated, leaning forward, forearms lying along the thighs with the wrists on top of the knees and the hands just past them. The
  // wrist and the resting hand are placed from each body's own knee (`handKnee`), so they touch on both (Alan 11 Dec).
  const seat = { hip: [0.05, 0.545], torso: E('WCT', 46), ankle: [0.5, 0.085, 0.16], toeOut: 6, kneePole: [1, 0.6, 0.12], head: [10, 0] }, SEQ = { type: 'bench', x: -0.36, top: 0.44 };
  const W = E('WCW', [0.5, 0.63, 0.16]), fd = 0, pole = E('WCE', [0.97, -0.16, 0.04]), WK = E('WCK', [0.06, 0.088, 0.0]), RK = E('WCR', [0.0, 0.072, 0.0]);
  const hk = (keys, one) => keys.map((k) => ({ ...k, handKnee: one ? { l: [RK[0], RK[1], -RK[2]], r: WK } : { l: [WK[0], WK[1], -WK[2]], r: WK } }));
  const up = hk(wristKeys(seat, W, fd, 'sup', -30, 30, pole)), dn = hk(wristKeys(seat, W, fd, 'pro', 28, -24, pole));
  // (Alan 11 Dec) the resting hand cups the knee: palm tipped forward over the kneecap, fingers a little bent round it
  const one = (keys) => hk(keys, true).map((k) => ({ ...k, relax: true, flat: E('WCFO', [-0.5, -0.866, 0, 0.866, -0.5, 0]), cup: true, cupF: E('WCCF', [22, 25, 15]), cupT: E('WCCT', [10, 15, 10]), contact: false, hand: { l: R([W[0] - 0.05, W[1], -0.16]), r: k.hand }, elbow: { l: [0.9, -0.2, 0.3], r: k.elbow } }));
  const T = [1.0, 0.3, 0.9, 0.3];
  add('seated-dumbbell-palms-up-wrist-curl', 'Seated Dumbbell Palms-Up Wrist Curl', 'Dumbbell', { equipment: [SEQ, { type: 'dumbbells' }], tempo: T, cam: [0.15, 0.7, 0], span: 1.1, keys: up });
  add('seated-dumbbell-palms-down-wrist-curl', 'Seated Dumbbell Palms-Down Wrist Curl', 'Dumbbell', { equipment: [SEQ, { type: 'dumbbells' }], tempo: T, cam: [0.15, 0.7, 0], span: 1.1, keys: dn });
  add('seated-one-arm-dumbbell-palms-up-wrist-curl', 'Seated One-Arm Dumbbell Palms-Up Wrist Curl', 'Dumbbell', { equipment: [SEQ, { type: 'dumbbells', side: 'r' }], tempo: T, cam: [0.15, 0.7, 0], span: 1.1, keys: one(up) });
  add('seated-one-arm-dumbbell-palms-down-wrist-curl', 'Seated One-Arm Dumbbell Palms-Down Wrist Curl', 'Dumbbell', { equipment: [SEQ, { type: 'dumbbells', side: 'r' }], tempo: T, cam: [0.15, 0.7, 0], span: 1.1, keys: one(dn) });
  // kneeling behind the standard flat bench, which runs across in front: shins and the tops of the feet on the floor, forearms lying
  // on the pad, hands and dumbbells past its far edge (Alan 11 Dec)
  { const kx = E('KWK', 0.02), al = rad(E('KWL', -8)), hipK = R([kx + M.thigh * Math.sin(al), E('KWKY', 0.06) + M.thigh * Math.cos(al)]), ph = E('KWT', 56), S = shoulder(hipK, ph);
    const kn = { rel: 'surface', hip: hipK, torso: ph, ankle: R([kx - M.shin * Math.cos(Math.asin((E('KWAY', 0.15) - 0.06) / M.shin)), E('KWAY', 0.15), 0.11]), foot: E('KWF', -72), ballPin: R([kx - M.shin * Math.cos(Math.asin((E('KWAY', 0.15) - 0.06) / M.shin)) - 0.02, -0.004, 0.11]), toeOut: 0,   /* (Alan 11 Dec) toes tucked under on the floor, heels up, shins rising from the knees */ kneePole: [1, -1, 0], head: [12, 0] };
    // forearm level on the pad (top 0.44): elbow under the shoulder, wrist a forearm further on, just past the pad's far edge
    const fy = 0.44 + E('KWFY', 0.025), ex = S[0] + E('KWEX', 0.0), Wk = R([ex + M.forearm * 0.98, fy, 0.16]), tx = r3(Wk[0] - E('KWO', 0.085) - 0.15), pk = E('KWE', [0.64, -0.77, 0.1]);
    const bench = { type: 'bench', x: 0, top: 0.44, turn: true, tx, stand: true, fit: ph, adj: { male: E('KWM', [0, 0]), female: E('KWW', [-0.04, 0]) }, topAdj: { male: E('KWTM', 0), female: E('KWTF', -0.04) } };   /* her shoulders sit lower once her knees are on the floor: the pad comes down to her forearms */
    add('palms-up-dumbbell-wrist-curl-over-a-bench', 'Palms-Up Dumbbell Wrist Curl Over A Bench', 'Dumbbell', { settle: 'knees', equipment: [bench, { type: 'dumbbells' }], tempo: T, cam: [0.2, 0.55, 0], span: 1.3, keys: wristKeys(kn, Wk, 0, 'sup', -30, 30, pk) });
    add('palms-down-dumbbell-wrist-curl-over-a-bench', 'Palms-Down Dumbbell Wrist Curl Over A Bench', 'Dumbbell', { settle: 'knees', equipment: [bench, { type: 'dumbbells' }], tempo: T, cam: [0.2, 0.55, 0], span: 1.3, keys: wristKeys(kn, Wk, 0, 'pro', 28, -24, pk) }); }
}
for (const e of EX) if (['close-grip-barbell-bench-press', 'incline-barbell-bench-press', 'decline-barbell-bench-press', 'wide-grip-barbell-bench-press',
  'wide-grip-decline-barbell-bench-press', 'barbell-guillotine-bench-press', 'seated-calf-raise', 'decline-dumbbell-bench-press', 'dumbbell-floor-press',
  'barbell-glute-bridge', 'lying-triceps-press'].includes(e.slug)) e.motion.keys.forEach((k) => { k.thumbC = true; });
// Proper grip everywhere (Alan 2026-12-04, photo): every gripped bar, handle and dumbbell uses the C grip, thumb curled round to touch
// the index finger (keys with flat, cupped or relaxed hands never reach the grip solver, so this changes nothing for them)
for (const e of EX) e.motion.keys.forEach((k) => { if (!k.thumbC) k.thumbC = true; });
// Batch 2 onward: round every number to the millimetre / 0.001 so the motion files stay small.
// (Batch 1 is left exactly as it was loaded into the database.)
const roundDeep = (v) => (Array.isArray(v) ? v.map(roundDeep) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, roundDeep(x)])) : typeof v === 'number' ? r3(v) : v);
EX.slice(15).forEach((e) => { e.motion = roundDeep(e.motion); });
// Overhead presses (Alan 11 Dec): the shoulders lift as the hands go up past them. Without it the skin between the traps and the delts
// caves in and the upper traps wrinkle. Strongest while the elbows are about level with the shoulders, eased toward full lockout, where
// more lift overstretches the skin. One arm working (or the two out of step) gets a smaller lift, since `shrug` moves both shoulders.
{ const PRESS_SHRUG = ['dumbbell-shoulder-press', 'arnold-dumbbell-press', 'dumbbell-one-arm-shoulder-press', 'see-saw-press-alternating-side-press', 'shoulder-press-with-bands',
    'two-arm-kettlebell-military-press', 'kettlebell-seesaw-press', 'alternating-kettlebell-press', 'kettlebell-thruster', 'double-kettlebell-push-press', 'one-arm-kettlebell-military-press-to-the-side', 'one-arm-kettlebell-push-press',
    'kettlebell-seated-press', 'kettlebell-arnold-press', 'seated-dumbbell-press', 'standing-dumbbell-press', 'standing-palms-in-dumbbell-press', 'standing-alternating-dumbbell-press', 'standing-palm-in-one-arm-dumbbell-press'];
  const amp = Number(process.env.PSH ?? 0.04), sm = (x, a, b) => { const t = Math.min(Math.max((x - a) / (b - a), 0), 1); return t * t * (3 - 2 * t); };
  const w = (h) => sm(h, -0.05, 0.2) * (1 - Number(process.env.PSL ?? 0.85) * sm(h, 0.32, 0.6));
  for (const e of EX) if (PRESS_SHRUG.includes(e.slug)) for (const k of e.motion.keys) { if (k.shrug != null || !k.hand || !k.hip) continue;
    const sy = shoulder(k.hip, k.torso || 0)[1], hs = Array.isArray(k.hand) ? [k.hand, k.hand] : [k.hand.l, k.hand.r], ws = hs.map((h) => (h ? w(h[1] - sy) : 0));
    const v = Math.max(...ws) * (Math.abs(ws[0] - ws[1]) > 0.5 ? 0.6 : 1) * amp; if (v <= 0.002) continue; k.shrug = r3(v);
    // the hands (and whatever they hold) ride up with the shoulders, so the arms keep the shape they were authored with
    const t = rad(k.torso || 0), up = (h) => (h && h[1] - sy > -0.3 ? R([h[0] + v * Math.sin(t), h[1] + v * Math.cos(t), h[2]]) : h);
    k.hand = Array.isArray(k.hand) ? up(k.hand) : { ...k.hand, l: up(k.hand.l), r: up(k.hand.r) }; } }
writeFileSync('exercises.json', JSON.stringify(EX));
for (const e of EX) console.log(e.slug.padEnd(28), JSON.stringify(e.motion).length, 'bytes');
