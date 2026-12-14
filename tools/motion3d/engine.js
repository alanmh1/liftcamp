// LiftCamp motion engine: one renderer, one body, many tiny exercise files.
// Exercise files hold equipment + a few key poses (hip, torso angle, foot and hand targets).
// The engine interpolates the keys and solves the limbs with two-bone IK every frame.
import {
  WebGLRenderer, Scene, PerspectiveCamera, SphereGeometry, CylinderGeometry, BoxGeometry,
  ShaderMaterial, MeshBasicMaterial, LatheGeometry, Vector2, Mesh, Matrix4, Vector3, Vector4, Color,
  CanvasTexture, BackSide, DoubleSide, PlaneGeometry, GridHelper, Group, SRGBColorSpace, Raycaster,
} from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { createBody, MUSCLE_IDS } from './body.js';

const V = (x = 0, y = 0, z = 0) => new Vector3(x, y, z);
const lerp = (a, b, t) => a + (b - a) * t;
const rad = (d) => (d * Math.PI) / 180;
const UP = V(0, 1, 0), FWD = V(1, 0, 0);

// ---------- Materials ----------
function makeMatcap() {
  const c = document.createElement('canvas'); c.width = c.height = 256;
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(100, 88, 6, 128, 128, 128);
  grd.addColorStop(0, '#ffffff'); grd.addColorStop(0.35, '#e6e1da');
  grd.addColorStop(0.75, '#a9a39b'); grd.addColorStop(1, '#6f6a64');
  g.fillStyle = grd; g.fillRect(0, 0, 256, 256);
  const img = g.getImageData(0, 0, 256, 256);
  for (let i = 0; i < img.data.length; i += 4) {
    const n = (Math.random() - 0.5) * 10;
    img.data[i] += n; img.data[i + 1] += n; img.data[i + 2] += n;
  }
  g.putImageData(img, 0, 0);
  const t = new CanvasTexture(c); t.colorSpace = SRGBColorSpace; return t;
}
const vs = `
varying vec3 vN; varying vec3 vLN; varying float vY;
void main(){ vN = normalize(normalMatrix*normal); vLN = normal; vY = position.y;
gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }`;
// Regions: x = side (1 front, -1 back, 0 all), y/z = range along the bone (0 proximal, 1 distal), w = strength.
const fs = `
uniform sampler2D uMat; uniform vec3 uColor; uniform float uLen; uniform float uCut;
uniform vec4 uR0; uniform vec4 uR1; uniform vec4 uR2; uniform vec4 uR3; uniform float uOn; uniform float uPulse;
uniform vec3 uDark; uniform vec3 uLight;
varying vec3 vN; varying vec3 vLN; varying float vY;
float region(vec4 r, float t){
  if (r.w <= 0.0) return 0.0;
  float side = r.x == 0.0 ? 1.0 : smoothstep(0.05, 0.45, r.x * normalize(vLN).x);
  float along = smoothstep(r.y - 0.06, r.y + 0.06, t) * (1.0 - smoothstep(r.z - 0.06, r.z + 0.06, t));
  return side * along * r.w;
}
void main(){
  float tt = vY / uLen + 0.5;
  if (tt > uCut) discard;
  float t = clamp(tt, 0.0, 1.0);
  float a = max(max(region(uR0, t), region(uR1, t)), max(region(uR2, t), region(uR3, t))) * uOn;
  vec3 tint = mix(uLight, uDark, smoothstep(0.55, 0.95, a));
  float w = (a > 0.0 ? 0.92 : 0.0) * (0.55 + 0.45 * uPulse) * smoothstep(0.0, 0.25, a);
  vec3 alb = mix(uColor, tint, w);
  vec3 lit = texture2D(uMat, vN.xy * 0.495 + 0.5).rgb;
  gl_FragColor = vec4(alb * lit * 1.18, 1.0);
  #include <colorspace_fragment>
}`;
const OUT = 0.011;
const BODY = '#dcd6ce';

// ---------- Muscles: database names -> where they show on the body ----------
// Each muscle lists body parts and an optional region on that part.
const MUSCLE_PARTS = {
  quads: [['thigh', { side: 1, y0: 0.08, y1: 0.92 }], ['quad']],
  hamstrings: [['thigh', { side: -1, y0: 0.12, y1: 0.88 }], ['ham']],
  glutes: [['glute']], abductors: [['glute']],
  'lower back': [['torso', { side: -1, y0: 0.55, y1: 1.0 }]],
  'upper back': [['torso', { side: -1, y0: 0.2, y1: 0.55 }], ['top', { side: -1, y0: 0.2, y1: 0.55 }]],
  traps: [['torso', { side: -1, y0: -0.1, y1: 0.22 }], ['top', { side: -1, y0: -0.1, y1: 0.22 }]],
  lats: [['lat'], ['torso', { side: -1, y0: 0.25, y1: 0.6 }]],
  chest: [['chest'], ['torso', { side: 1, y0: 0.05, y1: 0.4 }], ['top', { side: 1, y0: 0.05, y1: 0.45 }]],
  abs: [['torso', { side: 1, y0: 0.45, y1: 1.0 }]],
  shoulders: [['delt']], biceps: [['bicep']], triceps: [['tricep']],
  forearms: [['fArm', { side: 0, y0: -0.2, y1: 1.2 }]],
  calves: [['calf'], ['shin', { side: -1, y0: 0.1, y1: 0.6 }]],
  neck: [['neck', { side: 0, y0: -0.2, y1: 1.2 }]],
};
const WHOLE = { side: 0, y0: -0.5, y1: 1.5 };

// ---------- Builds: body shape lives here, never in exercise files ----------
export const BUILDS = {
  male: {
    scale: 1, shin: 0.43, thigh: 0.45, torso: 0.48, upperArm: 0.29, forearm: 0.26, shoulderZ: 0.19, hipZ: 0.1,
    thighR: [0.088, 0.056], shinR: [0.054, 0.034], uArmR: [0.05, 0.04], fArmR: [0.043, 0.03], delt: 0.068,
    torsoR: [0.125, 0.11, 0.035], torsoScale: [0.82, 1, 1.32], pelvisScale: [0.76, 0.9, 1.33],
    glute: [0.105, [1.12, 0.78, 0.82]], chest: { r: 0.13, s: [0.85, 0.62, 1.0], at: 0.085, depth: 0.045, out: 0.075 },
    biceps: 0.056, triceps: 0.058, calf: 0.07, quad: 0.078, ham: 0.072,
    lat: [0.115, [1.5, 0.42, 0.78]], head: 0.1, neck: 0.05, hair: null, top: null,
  },
  female: {
    scale: 0.95, shin: 0.41, thigh: 0.43, torso: 0.44, upperArm: 0.27, forearm: 0.24, shoulderZ: 0.165, hipZ: 0.105,
    thighR: [0.085, 0.052], shinR: [0.05, 0.031], uArmR: [0.043, 0.034], fArmR: [0.037, 0.026], delt: 0.056,
    torsoR: [0.112, 0.094, 0.03], torsoScale: [0.82, 1, 1.28], pelvisScale: [0.78, 0.92, 1.4],
    glute: [0.107, [1.12, 0.8, 0.84]], chest: { r: 0.09, s: [0.82, 0.52, 1.4], at: 0.115, depth: 0.05, out: 0 },
    biceps: 0.042, triceps: 0.044, calf: 0.06, quad: 0.068, ham: 0.065,
    lat: null, head: 0.094, neck: 0.043, hair: '#5a3a28', top: '#c2456b',
  },
};

// Motion files are authored on this body (the original male). Other bodies remap targets from it.
const AUTHOR = BUILDS.male;
// Realistic bodies (MakeHuman CC0 base mesh): proportions measured from the rigged mesh.
export function meshBuilds(data) {
  const out = {};
  const dims = (m, k = 1) => ({
    thigh: m.thigh * k, shin: m.shin * k, upperArm: m.upperArm * k, forearm: m.forearm * k, hipZ: m.hipZ * k,
    shoulderZ: m.sh[2] * k, torso: m.sh[1] * k + 0.05, shFwd: m.sh[0] * k, ankleH: m.ankleH, gripR: m.palm * 0.86 * k,
    torsoW: m.torsoW.map((r) => [r[0] * k, r[1] * k, r[2] * k, r[3] * k]),
  });
  const F = data.builds.female.m;
  for (const [name, d] of Object.entries(data.builds)) {
    const m = d.m;
    // The male moves exactly like the female: his solver skeleton is hers, scaled to his leg length, and his
    // mesh is fitted onto it (limbs and torso stretched slightly where his proportions differ). He keeps his
    // own shoulder width; hand positions are placed relative to the shoulders, so the arm angles still match hers.
    const k = name === 'male' ? (m.thigh + m.shin) / (F.thigh + F.shin) : 1;
    out[name] = { ...BUILDS[name], bname: name, scale: 1, mesh: d, poleOut: 1, ...(name === 'male' ? { ...dims(F, k), ankleH: m.ankleH, shoulderZ: m.sh[2], gripR: m.palm * 0.86 } : dims(m)), meshDims: dims(m) };
  }
  return out;
}

// ---------- Geometry helpers ----------
// Tapered limb with rounded ends; local +Y runs proximal -> distal, +X is the limb's front.
function taperGeo(r1, r2, len, bulge = 0, peak = 0.4, pad = 0) {
  const pts = [], N = 10, M = 18, R1 = r1 + pad, R2 = r2 + pad;
  for (let i = 0; i <= N; i++) { const a = -Math.PI / 2 + (i / N) * Math.PI / 2; pts.push(new Vector2(R1 * Math.cos(a), -len / 2 + R1 * Math.sin(a))); }
  for (let i = 1; i < M; i++) {
    const t = i / M, b = bulge * Math.exp(-(((t - peak) / 0.28) ** 2));
    pts.push(new Vector2(lerp(R1, R2, t) + b, -len / 2 + len * t));
  }
  for (let i = 0; i <= N; i++) { const a = (i / N) * Math.PI / 2; pts.push(new Vector2(Math.max(R2 * Math.cos(a), 1e-4), len / 2 + R2 * Math.sin(a))); }
  return new LatheGeometry(pts, 28);
}
const HEMI = (r) => new SphereGeometry(r, 28, 14, 0, Math.PI * 2, 0, Math.PI / 2);
const _x = V(), _y = V(), _z = V(), _mid = V(), _mat = new Matrix4(), _sc = new Matrix4();
function setFrame(part, center, dirY, front) {
  _y.copy(dirY).normalize();
  _x.copy(front).addScaledVector(_y, -front.dot(_y));
  if (_x.lengthSq() < 1e-8) _x.set(1, 0, 0).addScaledVector(_y, -_y.x);
  _x.normalize();
  _z.crossVectors(_x, _y);
  _mat.makeBasis(_x, _y, _z).setPosition(center).multiply(_sc.makeScale(...part.scale));
  for (const m of part.meshes) { m.matrix.copy(_mat); m.matrixWorldNeedsUpdate = true; }
}
function place(part, a, b, front) { _mid.addVectors(a, b).multiplyScalar(0.5); setFrame(part, _mid, b.clone().sub(a), front); }
// `soft` eases the last few millimetres of reach (soft lockout): near full extension the bend changes with
// distance like a square root, so without it a joint can snap from straight to ~10 degrees bent in one frame.
function twoBone(root, target, l1, l2, pole, soft = 0) {
  const d = target.clone().sub(root); let dist = d.length();
  if (soft > 0) { const Ls = l1 + l2 - soft; if (dist > Ls) dist = Ls + soft * (1 - Math.exp(-(dist - Ls) / soft)); }
  dist = Math.min(Math.max(dist, 1e-4), l1 + l2 - 1e-4); d.normalize();
  const a = (l1 * l1 + dist * dist - l2 * l2) / (2 * dist);
  const h = Math.sqrt(Math.max(l1 * l1 - a * a, 0));
  const p = pole.clone().addScaledVector(d, -pole.dot(d)).normalize();
  return root.clone().addScaledVector(d, a).addScaledVector(p, h);
}
const ARM_SOFT = 0.006, LEG_SOFT = 0.004;   // legs ease into lockout too (a rear knee used to pop straight in one frame)
const sagFront = (a, b) => { const d = b.clone().sub(a); return V(-d.y, d.x, 0); };

// ---------- Stage ----------
export function createStage(wrap, opts = {}) {
  const BODIES = opts.mesh ? meshBuilds(opts.mesh) : BUILDS;
  const renderer = new WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.outputColorSpace = SRGBColorSpace;
  wrap.appendChild(renderer.domElement);
  const scene = new Scene();
  const camera = new PerspectiveCamera(38, 1, 0.05, 50);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true; controls.enablePan = false;
  controls.minDistance = 1.2; controls.maxDistance = 9;
  controls.maxPolarAngle = Math.PI * 0.55;
  // opts.autoRotate false (14 Dec, Alan): no turntable spin; the view moves only when someone drags it
  controls.autoRotate = opts.autoRotate !== false && !matchMedia('(prefers-reduced-motion: reduce)').matches; controls.autoRotateSpeed = 1.2;
  renderer.domElement.addEventListener('pointerdown', () => { controls.autoRotate = false; });
  const dbgJ = [], dbgAxis = [], dbgL = [];
  window.__dbg = { rack: () => rackNow, camera, controls, scene, joints: dbgJ, legs: dbgL, qa: () => (MB ? MB.qa() : null), foot: () => (MB ? MB.footMinY() : null), step: (u) => { solve(u); scene.updateMatrixWorld(true); return MB ? MB.qa() : null; }, mb: () => MB };

  const shared = {
    uMat: { value: makeMatcap() }, uOn: { value: 1 }, uPulse: { value: 0 },
    uDark: { value: new Color('#c0262d') }, uLight: { value: new Color('#f3958f') },
  };
  const outlineMat = new MeshBasicMaterial({ color: '#23272f', side: BackSide });
  let muscleOf = () => 0; // name -> strength (1 primary, 0.5 secondary)
  const regionsFor = (partName) => {
    const out = [];
    for (const [m, parts] of Object.entries(MUSCLE_PARTS)) {
      const amt = muscleOf(m); if (!amt) continue;
      for (const [p, r] of parts) if (p === partName) out.push({ ...(r || WHOLE), amt });
    }
    return out.sort((a, b) => b.amt - a.amt).slice(0, 4);
  };
  function clayMat(color, len = 1, regions = [], side) {
    const R = [0, 1, 2, 3].map((i) => { const r = regions[i]; return r ? new Vector4(r.side, r.y0, r.y1, r.amt) : new Vector4(0, 0, 0, 0); });
    const m = new ShaderMaterial({
      vertexShader: vs, fragmentShader: fs,
      uniforms: { ...shared, uColor: { value: new Color(color) }, uLen: { value: len }, uCut: { value: 9 }, uR0: { value: R[0] }, uR1: { value: R[1] }, uR2: { value: R[2] }, uR3: { value: R[3] } },
    });
    if (side) m.side = side;
    return m;
  }

  // World holds body + equipment; scaled per build so one exercise file fits every body.
  const world = new Group(); scene.add(world);
  const bodyRoot = new Group(); world.add(bodyRoot);
  const equipRoot = new Group(); world.add(equipRoot); window.__dbg.equip = equipRoot; window.__dbg.wclr = () => wClr && { N: wClr.N, tab: wClr.tab.map((T) => T.map((v) => [+v.x.toFixed(4), +v.z.toFixed(4)])) }; window.__dbg.world = world;
  const fixed = (m) => { m.matrixAutoUpdate = false; return m; };
  function seg(parent, r1, r2, len, o = {}) {
    const { bulge = 0, peak = 0.4, color = BODY, part, scale = [1, 1, 1], outline = true } = o;
    const meshes = [fixed(new Mesh(taperGeo(r1, r2, len, bulge, peak), clayMat(color, len + r1 + r2, part ? regionsFor(part) : [])))];
    if (outline) meshes.unshift(fixed(new Mesh(taperGeo(r1, r2, len, bulge, peak, OUT), outlineMat)));
    parent.add(...meshes); return { meshes, scale };
  }
  function ball(parent, r, o = {}) {
    const { color = BODY, part, scale = [1, 1, 1], outline = true } = o;
    const meshes = [fixed(new Mesh(new SphereGeometry(r, 28, 20), clayMat(color, r * 2, part ? regionsFor(part) : [])))];
    if (outline) meshes.unshift(fixed(new Mesh(new SphereGeometry(r + OUT, 28, 20), outlineMat)));
    parent.add(...meshes); return { meshes, scale };
  }
  function hemi(parent, r, o = {}) {
    const { color = BODY, part, scale = [1, 1, 1], outline = true } = o;
    const meshes = [fixed(new Mesh(HEMI(r), clayMat(color, r * 2, part ? regionsFor(part) : [], DoubleSide)))];
    if (outline) meshes.unshift(fixed(new Mesh(HEMI(r + OUT), outlineMat)));
    parent.add(...meshes); return { meshes, scale };
  }
  const pair = (f) => [f(), f()];

  // ---------- Body ----------
  let B = BODIES.male, P = null, MB = null;
  const musU = { uMus: { value: new Array(21).fill(0) } };
  function buildBody() {
    bodyRoot.clear();
    const r = bodyRoot;
    P = {
      thighs: pair(() => seg(r, B.thighR[0], B.thighR[1], B.thigh - 0.05, { bulge: 0.01, peak: 0.3, part: 'thigh' })),
      shins: pair(() => seg(r, B.shinR[0], B.shinR[1], B.shin - 0.05, { bulge: 0.004, peak: 0.25, part: 'shin' })),
      shoes: pair(() => seg(r, 0.042, 0.036, 0.17, { color: '#4b515d', scale: [0.82, 1, 1.25] })),
      soles: pair(() => seg(r, 0.034, 0.034, 0.2, { color: '#f3f1ec', scale: [0.42, 1, 1.4] })),
      ankles: pair(() => ball(r, 0.04, { scale: [1.05, 1, 1.15] })),
      uArms: pair(() => seg(r, B.uArmR[0], B.uArmR[1], B.upperArm - 0.04, { bulge: 0.003, peak: 0.45, part: 'uArm' })),
      fArms: pair(() => seg(r, B.fArmR[0], B.fArmR[1], B.forearm - 0.04, { bulge: 0.008, peak: 0.25, part: 'fArm' })),
      delts: pair(() => ball(r, B.delt, { part: 'delt' })),
      torso: seg(r, B.torsoR[0], B.torsoR[1], B.torso - 0.2, { bulge: B.torsoR[2], peak: 0.28, scale: B.torsoScale, part: 'torso' }),
      pelvis: ball(r, 0.12, { scale: B.pelvisScale }),
      chest: pair(() => hemi(r, B.chest.r * (B.top ? 1.04 : 1), { color: B.top || BODY, scale: B.chest.s, part: 'chest', outline: false })),
      biceps: pair(() => hemi(r, B.biceps, { scale: [1.9, 1.0, 0.7], part: 'bicep', outline: false })),
      triceps: pair(() => hemi(r, B.triceps, { scale: [2.1, 0.95, 0.7], part: 'tricep', outline: false })),
      calves: pair(() => hemi(r, B.calf, { scale: [1.9, 1.0, 0.65], part: 'calf', outline: false })),
      quads: pair(() => hemi(r, B.quad, { scale: [2.6, 0.85, 0.75], part: 'quad', outline: false })),
      hams: pair(() => hemi(r, B.ham, { scale: [3.1, 0.8, 0.75], part: 'ham', outline: false })),
      lats: B.lat ? pair(() => hemi(r, B.lat[0], { scale: B.lat[1], part: 'lat', outline: false })) : null,
      glutes: pair(() => hemi(r, B.glute[0], { scale: B.glute[1], part: 'glute' })),
      neck: seg(r, B.neck, B.neck, 0.06, { part: 'neck' }),
      head: ball(r, B.head, { scale: [1.05, 1.12, 0.92] }),
      hair: B.hair ? ball(r, B.head + 0.007, { color: B.hair, scale: [1.05, 1.12, 0.92] }) : null,
      pony: B.hair ? seg(r, 0.036, 0.014, 0.2, { color: B.hair, bulge: 0.016, peak: 0.3 }) : null,
      tie: B.hair ? seg(r, 0.021, 0.021, 0.012, { color: '#3f8f8a' }) : null,
      top: null,
      hands: [makeHand(r, -1), makeHand(r, 1)],
    };
    if (B.top) {
      // Sporty crop top: a slightly larger copy of the torso, cut off below the ribs.
      const len = B.torso - 0.2, m = clayMat(B.top, len + B.torsoR[0] + B.torsoR[1], regionsFor('top'), DoubleSide);
      m.uniforms.uCut.value = 0.5;
      const mesh = fixed(new Mesh(taperGeo(B.torsoR[0], B.torsoR[1], len, B.torsoR[2], 0.28, 0.006), m));
      r.add(mesh); P.top = { meshes: [mesh], scale: B.torsoScale };
    }
    if (B.mesh) {
      // Realistic body: hide the procedural parts (hands are kept as grip frames) and add the skinned mesh.
      bodyRoot.traverse((o) => { if (o.isMesh) o.visible = false; });
      const ids = Array(21).fill(0);
      for (const [m, list] of Object.entries(MUSCLE_IDS)) { const a = muscleOf(m); if (a) list.forEach((id) => { ids[id] = Math.max(ids[id], a); }); }
      musU.uMus.value = ids;
      MB = createBody(opts.mesh, B === BODIES.male ? 'male' : 'female', shared.uMat.value, { ...shared, ...musU });
      bodyRoot.add(MB.group);
    } else MB = null;
  }

  // ---------- Hands ----------
  // Built around a handle in a local frame: handle along +Z, angles around it (0 = local +X, 90 = +Y).
  // A grip hand is re-aimed every frame so its wrist points at the elbow.
  const BAR_R = 0.016, HAND_OUT = 0.005, WRIST_DEG = 256, WRIST_SIGN = -1, NEU_SIGN = -1;
  const radial = (d, r, z) => V(Math.cos(rad(d)) * r, Math.sin(rad(d)) * r, z);
  const FINGERS = [
    { z: -0.027, r: 0.0095, a: [150, 88, 18, -38] }, { z: -0.009, r: 0.0098, a: [150, 84, 12, -46] },
    { z: 0.009, r: 0.0094, a: [150, 88, 20, -34] }, { z: 0.026, r: 0.0085, a: [150, 98, 40, -6] },
  ];
  function makeHand(parent, side) {
    const g = new Group(); g.matrixAutoUpdate = false; parent.add(g);
    const piece = (a, b, r1, r2, front, scale = [1, 1, 1]) => {
      const len = Math.max(a.distanceTo(b), 0.001);
      const p = { meshes: [new Mesh(taperGeo(r1, r2, len, 0, 0.4, HAND_OUT), outlineMat), new Mesh(taperGeo(r1, r2, len), clayMat(BODY, len + r1 + r2))], scale };
      p.meshes.forEach((m) => { m.matrixAutoUpdate = false; g.add(m); });
      place(p, a, b, front);
    };
    const inward = -side;
    piece(radial(WRIST_DEG, B.gripR || 0.072, 0), radial(150, BAR_R + 0.014, 0), 0.027, 0.029, radial(203, 1, 0), [0.5, 1, 1.38]);
    for (const f of FINGERS) {
      const pts = f.a.map((d, k) => radial(d, BAR_R + f.r + (k === 0 ? 0.006 : 0.0005), side * f.z));
      for (let k = 0; k < 3; k++) piece(pts[k], pts[k + 1], f.r, f.r * 0.92, radial((f.a[k] + f.a[k + 1]) / 2, 1, 0));
    }
    const t0 = radial(212, BAR_R + 0.026, inward * 0.036), t1 = radial(268, BAR_R + 0.012, inward * 0.034), t2 = radial(325, BAR_R + 0.011, inward * 0.03);
    piece(t0, t1, 0.0125, 0.0112, radial(240, 1, 0));
    piece(t1, t2, 0.0112, 0.0098, radial(296, 1, 0));
    return { g, wristLocal: radial(WRIST_DEG, B.gripR || 0.072, 0) };
  }
  const _hm = new Matrix4();
  // Frame for a hand gripping at `p` around `axis`, with the wrist pointing along `w` (perpendicular to axis).
  // The hand turns around the handle until its palm line (wrist -> knuckles) continues the forearm,
  // so the wrist stays straight. `w` points from the wrist back toward the elbow.
  // Knuckle line radius around the handle: the realistic hand's palm is thicker, so its knuckles sit further out.
  const KNUCK = () => BAR_R + (B.mesh ? (globalThis.__kn || 0.03) : 0.014);
  const palmDeg = (r) => { const W = radial(WRIST_DEG, r, 0), K = radial(150, KNUCK(), 0); return (Math.atan2(K.y - W.y, K.x - W.x) * 180) / Math.PI; };
  function handFrame(hand, p, axis, w, ext = 0) {
    const PALM_DEG = palmDeg(B.gripR || 0.072);
    const Z = axis.clone().normalize();
    let wp = w.clone().addScaledVector(Z, -w.dot(Z)).normalize().negate();
    // Wrist extension: tip the palm line off the forearm line by `ext` degrees.
    if (ext) wp = wp.clone().multiplyScalar(Math.cos(rad(ext))).addScaledVector(Z.clone().cross(wp), Math.sin(rad(ext)) * WRIST_SIGN * Math.sign(Z.z || 1)).normalize();
    const zxw = Z.clone().cross(wp);
    const a = -rad(PALM_DEG);
    const X = wp.clone().multiplyScalar(Math.cos(a)).addScaledVector(zxw, Math.sin(a)).normalize();
    const Y = Z.clone().cross(X);
    _hm.makeBasis(X, Y, Z).setPosition(p);
    hand.g.matrix.copy(_hm); hand.g.matrixWorldNeedsUpdate = true;
    return hand.wristLocal.clone().applyMatrix4(_hm);
  }

  // ---------- Equipment ----------
  let EQ = [];
  const steelC = '#a9b1bb', plateC = '#e86a3e', frameC = '#5a6170', padC = '#2f3440';
  function box(parent, w, h, d, color) {
    const g = new Group(); parent.add(g);
    g.add(new Mesh(new BoxGeometry(w + OUT * 2, h + OUT * 2, d + OUT * 2), outlineMat), new Mesh(new BoxGeometry(w, h, d), clayMat(color)));
    return g;
  }
  function rod(parent, a, b, r, color) {
    const len = a.distanceTo(b), g = new Group(); parent.add(g);
    g.add(new Mesh(new CylinderGeometry(r + OUT, r + OUT, len + OUT * 2, 16), outlineMat), new Mesh(new CylinderGeometry(r, r, len, 16), clayMat(color)));
    g.position.copy(a).add(b).multiplyScalar(0.5);
    g.quaternion.setFromUnitVectors(UP, b.clone().sub(a).normalize());
    return g;
  }
  function disc(parent, r, thick, z, color) {
    const g = new Group(); parent.add(g);
    g.add(new Mesh(new CylinderGeometry(r + OUT, r + OUT, thick + OUT * 2, 40), outlineMat), new Mesh(new CylinderGeometry(r, r, thick, 40), clayMat(color)));
    g.rotation.x = Math.PI / 2; g.position.z = z; return g;
  }
  // A rod whose ends move every frame (cables, ropes, lever arms).
  function dynRod(parent, r, color) {
    const g = new Group(); parent.add(g); g.userData.dyn = r;
    g.add(new Mesh(new CylinderGeometry(r + OUT * 0.6, r + OUT * 0.6, 1, 12), outlineMat), new Mesh(new CylinderGeometry(r, r, 1, 12), clayMat(color)));
    return Object.assign((a, b) => {
      const d = b.clone().sub(a), L = Math.max(d.length(), 1e-4);
      g.position.copy(a).add(b).multiplyScalar(0.5); g.scale.set(1, L, 1);
      g.quaternion.setFromUnitVectors(UP, d.divideScalar(L));
    }, { g });
  }
  // A rubber band segment that can bend once round a limb: two soft strips meeting at a waypoint
  function bandSeg(parent, r, color) {
    const S = Array.from({ length: 14 }, () => dynRod(parent, r, color)); S.forEach((f) => { f.g.userData.soft = true; f.g.userData.bend = true; });
    // w: one waypoint, or a list of up to six (a band pressed along a body); unused pieces hide
    return Object.assign((a, b, w) => { const P = [a, ...(Array.isArray(w) ? w : w ? [w] : []).slice(0, 13), b];
      S.forEach((f, k) => { if (k < P.length - 1) { f(P[k], P[k + 1]); f.g.visible = true; } else f.g.visible = false; }); }, { g: S[0].g });
  }
  // A taut band laid over the body and equipment: a string of points pulled straight between its ends and pushed out of every
  // capsule it would cut into, relaxed a few dozen times from a straight line each frame (so it never jumps between bends)
  function relaxPath(a, b, caps, w, n = 12, it = 40, prev = null) {
    // warm start from last frame's shape (moved with the ends), so the band slides over a limb instead of flipping sides
    const P = prev && prev.length === n - 1 ? prev.map((p, k) => p.clone().add(a.clone().lerp(b, (k + 1) / n).sub(prev.a.clone().lerp(prev.b, (k + 1) / n)))) : Array.from({ length: n - 1 }, (_, k) => a.clone().lerp(b, (k + 1) / n));
    const push = (p) => { for (const [c0, c1, r] of caps) { const d = c1.clone().sub(c0), L2 = d.lengthSq(); const t = L2 > 1e-9 ? Math.min(Math.max(p.clone().sub(c0).dot(d) / L2, 0), 1) : 0;
      const q = c0.clone().addScaledVector(d, t), v = p.clone().sub(q), dl = v.length(), need = r + w + 0.004; if (dl < need) { if (dl < 1e-6) v.set(0, 0, Math.sign(p.z) || 1); else v.divideScalar(dl); p.copy(q).addScaledVector(v, need); } } };
    for (let k = 0; k < it; k++) {
      for (let i = 0; i < P.length; i++) { const pr = i ? P[i - 1] : a, nx = i < P.length - 1 ? P[i + 1] : b; P[i].lerp(pr.clone().add(nx).multiplyScalar(0.5), 0.6); }
      P.forEach(push);
    }
    P.a = a.clone(); P.b = b.clone();
    return P;
  }
  const relaxMem = new Map();
  const relaxKeep = (key, a, b, caps, w) => { const pv = relaxMem.get(key), P = relaxPath(a, b, caps, w, 12, pv ? (window.__rit ?? 150) : 600, pv); relaxMem.set(key, P); return P; };
  // up to three bends: bend round the worst limb, then check each half again
  function wrapPath(a, b, caps, w, depth = 2) { const m = wrapPoint(a, b, caps, w); if (!m) return []; if (!depth) return [m];
    return [...wrapPath(a, m, caps, w, depth - 1), m, ...wrapPath(m, b, caps, w, depth - 1)].slice(0, 7); }
  // closest points between segments p1-q1 and p2-q2
  function segSeg(p1, q1, p2, q2) {
    const d1 = q1.clone().sub(p1), d2 = q2.clone().sub(p2), r = p1.clone().sub(p2), a = d1.dot(d1), e = d2.dot(d2), f = d2.dot(r);
    let s_ = 0, t = 0; const c = d1.dot(r), b = d1.dot(d2), den = a * e - b * b;
    s_ = den > 1e-9 ? Math.min(Math.max((b * f - c * e) / den, 0), 1) : 0;
    t = (b * s_ + f) / e; if (t < 0) { t = 0; s_ = Math.min(Math.max(-c / a, 0), 1); } else if (t > 1) { t = 1; s_ = Math.min(Math.max((b - c) / a, 0), 1); }
    return [p1.clone().addScaledVector(d1, s_), p2.clone().addScaledVector(d2, t), s_];
  }
  // the solved limbs as capsules [p, q, r]: thighs, shins, upper arms, forearms
  function limbCaps(legs) {
    const c = []; (legs || []).forEach((L) => { if (L) c.push([L.hip, L.knee, window.__thr ?? 0.108], [L.knee, L.ankle, 0.066], [L.ankle.clone().addScaledVector(L.fN, -0.03), L.ankle.clone().addScaledVector(L.fDir, 0.16).addScaledVector(L.fN, -0.05), 0.045]); });
    if (legs && legs[0] && legs[1] && dbgJ[0] && dbgJ[1]) { const Hm = legs[0].hip.clone().add(legs[1].hip).multiplyScalar(0.5), Sm = V(...dbgJ[0].shoulder).add(V(...dbgJ[1].shoulder)).multiplyScalar(0.5);
      c.push([Hm.clone().lerp(Sm, 0.1), Hm.clone().lerp(Sm, window.__tt ?? 1.0), window.__tor ?? 0.2]); }
    dbgJ.forEach((J) => { if (J) { const S_ = V(...J.shoulder), E_ = V(...J.elbow); c.push([S_.clone(), S_.clone().addScaledVector(E_.clone().sub(S_), 0.15), window.__dr ?? 0.085], [S_.clone().addScaledVector(E_.clone().sub(S_), -0.25), E_, window.__uar ?? 0.085],   /* the deltoid cap, then the upper arm */ [E_, V(...J.wrist).addScaledVector(V(...J.wrist).sub(E_).normalize(), window.__fx ?? 0), window.__far ?? 0.052]); } });
    return c;
  }
  // where a straight band a-b would cut into a limb, the point it should bend round instead (null if it clears)
  function wrapPoint(a, b, caps, w) {
    let best = null, bd = 0;
    for (const [p, q, r] of caps) {
      const [c1, c2, t] = segSeg(a, b, p, q), d = c1.distanceTo(c2), need = r + w + 0.006;
      if (d >= need || t < 0.04 || t > (window.__wt ?? 0.99) || need - d <= bd) continue;
      let n = c1.clone().sub(c2); if (n.length() < 1e-5) n = V(0, 0, Math.sign(c2.z) || 1);
      bd = need - d; best = c2.clone().addScaledVector(n.normalize(), need);
    }
    return best;
  }
  const COL = () => ({ pad: padC, frame: frameC, steel: steelC, plate: plateC, block: '#9aa2ad' });
  // Selectorized weight stack: a column of plates on two guide rods. The top `k` plates (the selected weight)
  // ride up and down with the cable; the rest stay on the base. set(lift) moves them, top() is where the cable hooks on.
  // track(len) feeds the cable length each frame and lifts the plates by how much longer than its shortest it is.
  function weightStack(parent, x, z, { w = 0.16, d = 0.3, n = 14, k = 5, ratio = 1, y0 = 0.09 } = {}) {
    const PH = 0.034, GAP = 0.004, H = n * (PH + GAP);
    for (const dz of [-0.07, 0.07]) rod(parent, V(x, 0.04, z + dz), V(x, y0 + H + 0.75, z + dz), 0.008, steelC);
    box(parent, w + 0.03, 0.05, d + 0.03, frameC).position.set(x, 0.05, z);
    for (let j = 0; j < n - k; j++) box(parent, w, PH, d, '#9aa2ad').position.set(x, y0 + j * (PH + GAP) + PH / 2, z);
    const up = new Group(); parent.add(up);
    for (let j = n - k; j < n; j++) box(up, w, PH, d, j === n - 1 ? '#c3c9d1' : '#9aa2ad').position.set(x, y0 + j * (PH + GAP) + PH / 2, z);
    rod(up, V(x, y0 + (n - k) * (PH + GAP), z), V(x, y0 + H + 0.03, z), 0.01, steelC);   // selector stem
    const topY = y0 + H + 0.03;
    let lo = Infinity, lift = 0;
    return {
      set(l) { lift = Math.min(Math.max(l, 0), 0.6); up.position.y = lift; },
      top: () => V(x, topY + lift, z),
      track(len) { if (len < lo) lo = len; this.set((len - lo) * ratio); },
    };
  }
  // Housing for a weight stack's cable: guide rods capped by a top bar with a pulley over the stack; the cable runs
  // over it, down the side of the stack facing the machine, round a floor pulley and along the floor to under the
  // moving part, then up to it (so no cable ever ends in the air). Returns route(anchor) for the moving last leg.
  function stackRoute(g, x, z, top, anchor0) {
    const C = '#2f3440', side = Math.sign((anchor0 ? anchor0.x : x + 1) - x) || 1, bx = x + side * 0.13;
    for (const dz of [-0.07, 0.07]) rod(g, V(x, 0.05, z + dz), V(x, top, z + dz), 0.008, steelC);
    rod(g, V(x, top + 0.03, z - 0.13), V(x, top + 0.03, z + 0.13), 0.025, frameC);
    for (const px of [x, bx]) { const d = disc(g, 0.045, 0.03, 0, steelC); d.position.set(px, top, z); d.rotation.set(0, 0, 0); }
    rod(g, V(x, top + 0.045, z), V(bx, top + 0.045, z), 0.005, C);
    rod(g, V(bx + side * 0.045, top, z), V(bx + side * 0.045, 0.08, z), 0.005, C);
    const fl = disc(g, 0.04, 0.03, 0, steelC); fl.position.set(bx, 0.08, z); fl.rotation.set(0, 0, 0);
    rod(g, V(bx, 0.03, z), V(bx, 0.12, z), 0.02, frameC);
    const a = dynRod(g, 0.005, C), b = dynRod(g, 0.005, C);
    const route = (p) => { const f = V(p.x, 0.04, p.z); a(V(bx, 0.04, z), f); b(f, p); };
    if (anchor0) route(anchor0);
    return route;
  }
  function orient(obj, xDir, yDir, pos) {
    const x = xDir.clone().normalize(), y = yDir.clone().normalize(), z = x.clone().cross(y);
    obj.quaternion.setFromRotationMatrix(new Matrix4().makeBasis(x, y, z)); obj.position.copy(pos);
  }
  const EQUIPMENT = {
    // Olympic barbell. attach 'back' rides the upper back; otherwise the key's `bar` sets its position.
    barbell(e) {
      const g = new Group(); equipRoot.add(g);
      const HL = e.len || 0.95;
      if (e.ez) {
        // EZ curl bar: the middle section zig-zags (angled grips); straight sleeves outside
        const B_ = e.ezBend || 0.03, P_ = [[0, -HL], [0, -0.3], [B_, -0.22], [0, -0.14], [0, 0.14], [B_, 0.22], [0, 0.3], [0, HL]];
        for (let i = 0; i < P_.length - 1; i++) rod(g, V(P_[i][0], 0, P_[i][1]), V(P_[i + 1][0], 0, P_[i + 1][1]), 0.016, steelC);
      } else rod(g, V(0, 0, -HL), V(0, 0, HL), 0.016, steelC);
      if (!e.plain) for (const s of [-1, 1]) {
        const PZ = e.plateZ || (e.smith ? 0.68 : 0.58);   // (Alan 8 Dec) Smith: plates sit outside the rails and back uprights (z 0.6)
        (e.plates || [0.225, 0.2]).forEach((r, i) => disc(g, r, 0.045, s * (PZ + i * 0.055), plateC));
        disc(g, 0.03, 0.04, s * (PZ - 0.05), steelC);
      }
      // A back squat grip sits a set distance outside the torso, so a broader torso takes a wider grip
      // (scaled from the female body, whose arm position is the reference).
      let w = e.width || 0.33;
      if ((e.attach === 'back' || e.attach === 'front') && B.mesh) {
        // Same hand placement relative to the shoulders as the female body (the reference), scaled to arm reach.
        const reach = B.upperArm + B.forearm + B.gripR, REF = { sz: 0.1585, reach: 0.24 + 0.217 + 0.095 * 0.86 };
        w = B.shoulderZ + (w - REF.sz) * reach / REF.reach;
      }
      // `pad`: foam sleeve on the middle of the bar (hip thrusts). `smith`: the bar rides in two vertical rails at x.
      if (e.pad) rod(g, V(0, 0, -0.21), V(0, 0, 0.21), 0.045, padC);
      let railX = null, railG = null;
      if (e.smith) {
        const fr = new Group(); equipRoot.add(fr); railX = e.smith.x; railG = fr;
        // (Alan 7 Dec) a real Smith machine: the two guide rails stand straight up; a base frame runs back from them, joined by a
        // cross bar at the back; from the two back corners an upright leans forward to the top, where a short bar joins it to the
        // rail; a cross bar joins the rail tops. `back`: which way the base runs from the rails (-1 = behind the lifter).
        const T = e.smith.top, RZ = 0.55, BZ = 0.6, bk = e.smith.back ?? -1, BL = e.smith.depth ?? 0.8, FR = 0.25, LN = 0.3;
        const xb = railX + bk * BL, xt = railX + bk * LN, xf = railX - bk * FR;
        for (const sz of [-1, 1]) {
          rod(fr, V(railX, 0.03, sz * RZ), V(railX, T, sz * RZ), 0.025, steelC);                       // guide rail
          rod(fr, V(xf, 0.03, sz * BZ), V(xb, 0.03, sz * BZ), 0.035, frameC);                           // base side
          rod(fr, V(railX, 0.03, sz * RZ), V(railX, 0.03, sz * BZ), 0.03, frameC);                     // rail foot to base
          rod(fr, V(xb, 0.03, sz * BZ), V(xt, T, sz * BZ), 0.035, frameC);                              // back upright, leaning forward
          rod(fr, V(railX, T, sz * RZ), V(xt, T, sz * BZ), 0.03, frameC);                               // short top bar
        }
        rod(fr, V(xb, 0.03, -BZ), V(xb, 0.03, BZ), 0.035, frameC);   // open at the front, where the lifter stands
        rod(fr, V(railX, T, -RZ - 0.03), V(railX, T, RZ + 0.03), 0.03, frameC); rod(fr, V(xt, T, -BZ), V(xt, T, BZ), 0.03, frameC);
        // the carriage hooks on each rail
        for (const sz of [-1, 1]) box(g, 0.07, 0.12, 0.05, frameC).position.set(0, 0, sz * 0.55);
      }
      return {
        update(s) {
          if (e.attach === 'back') {
            // Rest the bar on the upper back of whichever body is under it (thicker backs push it out).
            let off = e.offset ?? 0.06, hb = B.torso - 0.04;
            if (B.torsoW && B.mesh) {
              // High-bar position: the bar rests on the upper traps, touching the back. Measured on this body's
              // own mesh (the male's torso keeps its own depth even though his skeleton is scaled from hers).
              const D = B.meshDims || B, T = D.torsoW, sy = (B.torso - 0.05) / (D.torso - 0.05);
              hb = B.torso - 0.04 + 0.035;   // on top of the traps, at the base of the neck
              const h = hb / sy; let i = 0; while (i < T.length - 2 && h > T[i + 1][0]) i++;
              const f = Math.min(Math.max((h - T[i][0]) / (T[i + 1][0] - T[i][0]), 0), 1);
              off = T[i][3] + (T[i + 1][3] - T[i][3]) * f + BAR_R - 0.008;   // the traps round out above the measured depth: settle the bar onto them
            } else if (B.torsoW) { const h = B.torso - 0.04, T = B.torsoW; let i = 0; while (i < T.length - 2 && h > T[i + 1][0]) i++;
              const f = Math.min(Math.max((h - T[i][0]) / (T[i + 1][0] - T[i][0]), 0), 1); off = Math.max(off, T[i][3] + (T[i + 1][3] - T[i][3]) * f + 0.03); }
            g.position.copy(s.H).addScaledVector(s.ax, hb).addScaledVector(s.back, off);
            if (railX !== null && !window.__nopin) { if (railG.userData.x == null) railG.userData.x = railG.position.x = g.position.x - railX; g.position.x = railG.userData.x + railX; }   // Smith squat: the rails are placed under the bar once and stay put; the bar only moves up and down them
          } else if (e.attach === 'front') {
            // front rack: the bar rests across the front delts, against the throat, just above the shoulder joints
            // per-body adjustment (`male` / `female`: {up, offset} added on top), so the bar clears each neck
            const pb = (B === BODIES.male ? e.male : e.female) || {};
            const fy = (B.torso - 0.05) + (e.up ?? 0.03) + (pb.up || 0), ff = (B.shFwd ?? 0.035) + (e.offset ?? 0.085) + BAR_R + (pb.offset || 0);
            g.position.copy(s.H).addScaledVector(s.ax, fy).addScaledVector(s.front, ff);
          }
          else { g.position.copy(s.bar); if (railX !== null) { if (railG.userData.x == null) railG.userData.x = railG.position.x = s.bar.x - railX; g.position.x = railG.userData.x + railX; }
            // key `rack` (0..1): blend a free bar into the front-rack position (same placement as attach 'front', from this
            // body's own shoulders), so a clean's catch lands where a front squat holds the bar on every body
            if (s.k.rack) { const R_ = e.rack || {}, pb = (B === BODIES.male ? R_.male : R_.female) || {};
              const fy = (B.torso - 0.05) + (R_.up ?? 0.03) + (pb.up || 0), ff = (B.shFwd ?? 0.035) + (R_.offset ?? 0.085) + BAR_R + (pb.offset || 0);
              const rp = s.H.clone().addScaledVector(s.ax, fy).addScaledVector(s.front, ff); rp.z = 0; g.position.lerp(rp, Math.min(Math.max(s.k.rack, 0), 1)); }
            // EZ bar: the hands stay where the keys put them, so the bar sits back by the angled grips' offset
            if (e.ez) g.position.x -= (e.ezBend || 0.03) * Math.min(Math.max(((e.width || 0.33) - 0.14) / 0.08, 0), 1); }
        },
        // EZ bar: the hands sit on the angled grips, so the grip point and handle axis follow that bent section (a straight
        // axis there left the fingers wrapped around air, partly inside the real bar)
        grips: () => [-1, 1].map((sd) => {
          if (e.ez) { const B_ = e.ezBend || 0.03, t = Math.min(Math.max((w - 0.14) / 0.08, 0), 1);
            return { p: g.position.clone().add(V(B_ * t, 0, sd * w)), axis: V(sd * B_, 0, 0.08).normalize().multiplyScalar(e.grip === 'under' ? -1 : 1) }; }
          return { p: g.position.clone().add(V(0, 0, sd * w)), axis: V(0, 0, e.grip === 'under' ? -1 : 1) };
        }),
        clr: () => (!e.attach && railX === null ? [{ g, bar: true }] : []),
        freeBar: () => !e.attach && railX === null,   /* held in the hands and free to move: see buildReach */   /* free bar held in the hands: see clearWeights */
      };
    },
    // A pair of dumbbells held in the hands; handle axis 'z' (pronated) or 'x' (neutral).
    // `side: 'r'|'l'` = one dumbbell in that hand only; `prop` = one dumbbell placed at the key `bell`
    // (not gripped: goblet hold, across the hips), handle along `axis`.
    dumbbells(e) {
      if (e.prop) {
        const g = new Group(), k = e.len || 1; equipRoot.add(g);   // `len`: scale the dumbbell's length (a shorter hex dumbbell)
        rod(g, V(0, 0, -0.07 * k), V(0, 0, 0.07 * k), 0.016, steelC);
        for (const s of [-1, 1]) disc(g, e.r || 0.065, 0.05 * k, s * 0.095 * k, plateC);
        g.quaternion.setFromUnitVectors(V(0, 0, 1), V(...(e.axis || [0, 0, 1])).normalize());
        // key `bellAxis`: the dumbbell's handle direction changes through the rep (overhead triceps extension: it tilts with the forearms)
        return { update(s) { if (s.bell) g.position.copy(s.bell); if (s.k.bellAxis) g.quaternion.setFromUnitVectors(V(0, 0, 1), V(...s.k.bellAxis).normalize()); } };
      }
      const bells = [-1, 1].map(() => {
        const g = new Group(); equipRoot.add(g);
        rod(g, V(0, 0, -0.07), V(0, 0, 0.07), 0.016, steelC);
        for (const s of [-1, 1]) disc(g, e.r || 0.065, 0.05, s * 0.095, plateC);
        return g;
      });
      let last = null;
      return {
        update(s) {
          last = s.hands;
          bells.forEach((g, i) => {
            g.position.copy(s.hands[i]);
            const ax = s.handAxis ? s.handAxis[i] : V(0, 0, 1);
            g.quaternion.setFromUnitVectors(V(0, 0, 1), ax.clone().normalize());
          });
        },
        // Dumbbells turn freely, so the engine keeps the handle square to the forearm (no wrist deviation).
        grips: (s) => s.hands.map((p, i) => (e.side && 'lr'[i] !== e.side ? null : {
          p, free: true, level: !!e.level, sign: e.grip === 'under' ? -1 : 1,
          axis: (s.handAxis ? s.handAxis[i].clone() : V(0, 0, 1)).multiplyScalar(e.grip === 'under' ? -1 : 1),
          apply: (a) => { bells[i].position.copy(p); bells[i].quaternion.setFromUnitVectors(V(0, 0, 1), a.clone().normalize()); },   /* position too: `wristPin` moves the grip point after update() */
        })),
        init() { if (e.side) bells['lr'.indexOf(e.side) ^ 1].visible = false; },
        clr: () => bells.map((g, i) => ({ g, hand: i })).filter((c) => c.g.visible),
      };
    },
    // Flat bench, or an adjustable bench when `incline` (degrees above horizontal) and the seated `hip` are given.
    bench(e) {
      const g = new Group(); equipRoot.add(g);
      // The one standard bench, placed for other uses than sitting or lying back on it (10 Dec, Alan: use this bench everywhere, not
      // one-off pads). `z`: moved sideways. `flip`: mirrored front to back about the hip point, so the backrest rises toward the
      // lifter's head for chest-down work. `fit` (deg): the bench follows this body's shoulder, as `shFit` does for fixed parts, for
      // a torso leaning that many degrees, so a taller body's chest or arm meets the pad where the author's does.
      // `adj` { male: [dx, dy], female: [dx, dy] }: a last nudge per body, for contact the shoulder fit cannot place (a forehead resting on the pad)
      // `turn` (flat bench built at x 0): turned to run across in front of the lifter, centred at x = `tx`
      const place = () => { if (e.z) g.position.z = e.z; if (e.turn) { g.rotation.y = Math.PI / 2; g.position.x = e.tx || 0; } if (e.adj && B.bname && e.adj[B.bname]) { g.position.x += e.adj[B.bname][0]; g.position.y += e.adj[B.bname][1]; }
        if (e.flip) { g.scale.x = -1; g.position.x = 2 * (e.hip ? e.hip[0] : (e.x ?? -0.2)); g.traverse((o) => { if (o.material) o.material.side = DoubleSide; }); }
        if (e.fit != null && B !== AUTHOR) { const p = rad(e.fit); const d = V(Math.sin(p), Math.cos(p), 0).multiplyScalar(B.torso - AUTHOR.torso).add(V(Math.cos(p), -Math.sin(p), 0).multiplyScalar((B.shFwd ?? 0.035) - (AUTHOR.shFwd ?? 0.035))); if (e.turn) d.y = 0;   /* a bench standing on the floor only slides along it */
          g.position.add(d); } };
      if (e.incline) {
        const H0 = V(...e.hip, 0), phi = -rad(90 - e.incline);
        const ax = V(Math.sin(phi), Math.cos(phi), 0), back = V(-Math.cos(phi), Math.sin(phi), 0);
        // `backLen`: a shorter backrest (seated overhead triceps work, where the weight drops behind the head); same bottom edge
        const BL = e.backLen || 0.74;
        const bp = new Group(); g.add(bp); box(bp, 0.07, BL, 0.3, padC);
        orient(bp, back.clone().negate(), ax, H0.clone().addScaledVector(ax, 0.38 - (0.74 - BL) / 2).addScaledVector(back, 0.135));
        const seat = box(g, 0.42, 0.08, 0.32, padC); seat.position.set(H0.x + 0.1, H0.y - 0.145, 0);
        const foot = H0.clone().addScaledVector(ax, 0.2).addScaledVector(back, 0.18);
        rod(g, V(H0.x + 0.1, 0.03, 0), V(H0.x + 0.1, H0.y - 0.19, 0), 0.035, frameC);
        rod(g, V(foot.x, 0.03, 0), foot, 0.03, frameC);
        rod(g, V(Math.min(foot.x, H0.x) - 0.25, 0.03, 0), V(H0.x + 0.45, 0.03, 0), 0.035, frameC);
        // cross feet at both ends of the base rail, so the bench stands on a |---| footprint
        for (const x of [Math.min(foot.x, H0.x) - 0.22, H0.x + 0.42]) rod(g, V(x, 0.03, -0.17), V(x, 0.03, 0.17), 0.035, frameC);
        place();
        return { update() {}, fitSeat(dy) { seat.position.y = H0.y - 0.145 - dy; } };
      }
      // `topAdj` { male, female }: a few centimetres of pad height per body, for a bench a body has to just touch (squat to a bench)
      const len = e.length || 1.15, top = (e.top ?? 0.44) + ((e.topAdj && B.bname && e.topAdj[B.bname]) || 0);
      const pad = box(g, len, 0.08, 0.3, padC);
      pad.position.set((e.x ?? -0.2), top - 0.04, 0);
      for (const x of [-0.45, 0.35]) rod(g, V((e.x ?? -0.2) + x, 0.02, 0), V((e.x ?? -0.2) + x, top - 0.08, 0), 0.035, frameC);
      rod(g, V((e.x ?? -0.2) - 0.6, e.railY ?? 0.03, 0), V((e.x ?? -0.2) + 0.5, e.railY ?? 0.03, 0), 0.035, frameC);   // `railY`: base rail raised on the cross feet (a band can pass under it)
      // cross feet under each leg (a |---| footprint, not a single rail)
      for (const x of [-0.45, 0.35]) rod(g, V((e.x ?? -0.2) + x, 0.03, -0.17), V((e.x ?? -0.2) + x, 0.03, 0.17), 0.035, frameC);
      place();
      return { update() {} };
    },
    // Static machine parts: boxes [x, y, z, w, h, d, rotZ deg, color] and rods [x1, y1, z1, x2, y2, z2, r, color].
    // `seat: true` marks a seated/lying machine (bodies keep the authored hip position).
    parts(e) {
      const g = new Group(); equipRoot.add(g); const C = COL();
      // `shFit` { phi, boxes: [i, ...], rods: [[i, 'a' | 'b' | 'ab'], ...] }: parts that support the arm near the shoulder (preacher pad,
      // the top of an incline bench an arm lies over) are authored against the author body's shoulder. A taller torso lifted the arms
      // off them and pushed the chest into them (Alan 10 Dec), so those parts move by the difference between this body's shoulder and
      // the author's, for a torso leaning `phi` degrees. Rod ends not listed stay where they are, so legs still reach the floor.
      const sf = e.shFit, sd = V(0, 0, 0);
      if (sf && B !== AUTHOR) { const p = rad(sf.phi || 0); sd.set(Math.sin(p), Math.cos(p), 0).multiplyScalar(B.torso - AUTHOR.torso).add(V(Math.cos(p), -Math.sin(p), 0).multiplyScalar((B.shFwd ?? 0.035) - (AUTHOR.shFwd ?? 0.035))); }
      (e.boxes || []).forEach((b, i) => { const bx = box(g, b[3], b[4], b[5], C[b[7]] || b[7] || padC); bx.position.set(b[0], b[1], b[2]); if (sf && (sf.boxes || []).includes(i)) bx.position.add(sd); bx.rotation.z = rad(b[6] || 0); });
      (e.rods || []).forEach((r, i) => { const A_ = V(r[0], r[1], r[2]), B_ = V(r[3], r[4], r[5]), m = sf && (sf.rods || []).find((q) => q[0] === i);
        if (m) { if (m[1].includes('a')) A_.add(sd); if (m[1].includes('b')) B_.add(sd); }
        rod(g, A_, B_, r[6] || 0.03, C[r[7]] || r[7] || frameC); });
      // `atHands` (authored x of the hands' midpoint): the whole prop sits under this body's hands
      return { update(s) { if (e.atHands != null && s && s.hands) g.position.x = (s.hands[0].x + s.hands[1].x) / 2 - e.atHands; } };
    },
    // Fixed handles gripped by both hands: right-side [x, y, z, axis x, y, z] (left mirrors z).
    handles(e) {
      const g = new Group(); equipRoot.add(g);
      // `neu`: handles held palms-in (handle front-to-back or vertical), so the left hand's handle points the other way
      const H = [-1, 1].map((sd) => { const h = e.at; return { p: V(h[0], h[1], h[2] * sd), axis: V(h[3], h[4], h[5] * sd).normalize().multiplyScalar(e.neu ? -sd : 1) }; });
      const rods = e.hidden ? null : H.map((h) => rod(g, h.p.clone().addScaledVector(h.axis, -0.075), h.p.clone().addScaledVector(h.axis, 0.075), 0.016, steelC));
      // Handles never sit further than this body's arm can reach: an out-of-reach handle is drawn closer along the
      // shoulder-to-handle line (a smaller body's forearms used to stretch up to 29% to get there).
      let cur = H.map((h) => h.p.clone());
      return {
        update(s) {
          cur = H.map((h, i) => {
            const sd = i ? 1 : -1;
            let p = h.p.clone();
            const sh = s.Sh.clone().addScaledVector(s.ax, -0.05).addScaledVector(s.front, B.shFwd ?? 0.035).add(V(0, 0, sd * B.shoulderZ));
            const reach = (B.upperArm + B.forearm + (B.gripR || 0.072)) * 0.97, d = p.clone().sub(sh);
            if (d.length() > reach) p = sh.clone().addScaledVector(d.normalize(), reach);
            if (rods) rods[i].position.copy(p);
            return p;
          });
        },
        grips: () => H.map((h, i) => ({ p: cur[i].clone(), axis: h.axis.clone() })),
      };
    },
    // Lever with a roller pad on the lower shin (leg extension: pad in front; leg curls: pad behind the
    // ankles). The lever pivots at the knee, so it follows the leg on every body.
    lever(e) {
      const g = new Group(); equipRoot.add(g);
      const pad = new Group(); g.add(pad);
      pad.add(new Mesh(new CylinderGeometry(0.05 + OUT, 0.05 + OUT, 0.42 + OUT * 2, 24), outlineMat), new Mesh(new CylinderGeometry(0.05, 0.05, 0.42, 24), clayMat(padC)));
      pad.rotation.x = Math.PI / 2;
      const arms = [dynRod(g, 0.022, frameC), dynRod(g, 0.022, frameC)], hub = [0, 1].map(() => { const d = disc(g, 0.06, 0.04, 0, frameC); return d; });
      const zp = e.z || 0.25;
      const stk = e.stack ? weightStack(g, e.stack.x, e.stack.z, { w: 0.2, d: 0.24, n: 12, k: 5 }) : null, stkCab = e.stack ? dynRod(g, 0.005, '#2f3440') : null;
      let a0 = null;
      return {
        update(s) {
          if (!s.fkKnee) return;
          const kn = s.fkKnee[0].clone().add(s.fkKnee[1]).multiplyScalar(0.5).setZ(0), an = s.ankles[0].clone().add(s.ankles[1]).multiplyScalar(0.5).setZ(0);
          const d = an.clone().sub(kn).normalize(), n = V(-d.y, d.x, 0).multiplyScalar(e.side === 'back' ? -1 : 1);
          const pc = an.clone().addScaledVector(d, -(e.up ?? 0.05)).addScaledVector(n, 0.045 + 0.05);
          pad.position.copy(pc);
          // `one`: a single lever arm on the left (weight-stack) side, the roller sticking out from it across both shins
          // `stack`: the lever's cam winds the cable as it turns. The first pose solved is the contracted end (u=0,
          // the warm-up starts there), so the plates sit highest there and come down to rest at the stretched end.
          if (stk) { const ang = Math.atan2(d.y, d.x); if (a0 === null) a0 = ang;
            let da = ang - a0; da = Math.atan2(Math.sin(da), Math.cos(da)); stk.track(-Math.abs(da) * 0.11);
            stkCab(V(e.stack.x, e.stack.top, e.stack.z), stk.top()); }
          if (stk) { if (!this._rt) this._rt = stackRoute(g, e.stack.x, e.stack.z, e.stack.top, null); this._rt(kn.clone().setZ(-zp)); }
          [-1, 1].forEach((sd, j) => { if (e.one && sd > 0) { hub[j].visible = false; arms[j](pc, pc.clone().add(V(0, 0.0001, 0))); return; }
            const pv = kn.clone().setZ(sd * zp); hub[j].position.copy(pv); arms[j](pv, pc.clone().setZ(sd * zp)); });
        },
      };
    },
    // Cable station: weight stack tower, pulley, cable to the attachment. att 'bar' (straight bar, key `bar`,
    // `width` apart), 'rope' (two rope ends in the hands, key `hand`), 'vbar' (close neutral handles, key `hand`).
    cable(e) {
      const g = new Group(); equipRoot.add(g);
      const P = V(e.pulley[0], e.pulley[1], 0), TX = e.tower ?? P.x + 0.3, TOP = Math.max(e.top ?? 2.15, P.y + 0.12);
      for (const z of [-0.22, 0.22]) rod(g, V(TX, 0.03, z), V(TX, TOP, z), 0.035, frameC);
      rod(g, V(TX, TOP, -0.22), V(TX, TOP, 0.22), 0.035, frameC);
      for (const z of [-0.3, 0.3]) rod(g, V(TX - 0.25, 0.03, z), V(TX + 0.25, 0.03, z), 0.035, frameC);
      const stack = weightStack(g, TX, 0);
      // boom from the tower to the pulley when it hangs out in front, or a column carrying it on the tower
      // (two arms from the side posts, so the rising plates in the middle never pass through it)
      if (Math.abs(P.x - TX) > 0.05) { const by = P.y + 0.06, bx = TX + Math.sign(P.x - TX) * Math.min(0.13, Math.abs(TX - P.x));
        for (const sz of [-1, 1]) rod(g, V(TX, by, sz * 0.22), V(bx, by, sz * 0.22), 0.025, frameC);
        rod(g, V(bx, by, -0.22), V(bx, by, 0.22), 0.025, frameC); rod(g, V(bx, by, 0), V(P.x, by, 0), 0.025, frameC); }
      { const w = disc(g, 0.045, 0.025, 0, steelC); w.position.copy(P); }
      const cab = dynRod(g, 0.0045, '#2f3440'), drop = dynRod(g, 0.0045, '#2f3440'), T1top = V(TX, TOP - 0.06, 0);
      // the rest of the cable: straight up the middle of the machine from the pulley, over the top pulleys,
      // and down to the weight stack
      { const yT = TOP - 0.06, T0 = V(P.x, yT, 0), T1 = V(TX, yT, 0);
        if (yT - P.y > 0.08) rod(g, P, T0, 0.0045, '#2f3440');
        if (Math.abs(TX - P.x) > 0.02) rod(g, T0, T1, 0.0045, '#2f3440');
        for (const q of [T0, T1]) { const w2 = disc(g, 0.04, 0.025, 0, steelC); w2.position.copy(q); }
        // a centre column carries the pulley block when it sits off the tower
        if (Math.abs(TX - P.x) > 0.05 && yT - P.y > 0.3) rod(g, V(P.x, P.y + 0.06, -0.03), V(P.x, yT, -0.03), 0.012, frameC); }
      let attach = null, hands = null;
      // `dhandle`: double D-handle (close-grip pulldown / row handle): two parallel front-to-back grips hung by
      // triangles from a flat top plate; the bar key is the middle between the grips
      const DH = { z: e.width || 0.065, h: 0.16, half: 0.075 };
      if (e.att === 'dhandle') {
        attach = new Group(); g.add(attach);
        box(attach, 2 * DH.half - 0.01, 0.055, 0.012, steelC).position.set(0, DH.h, 0);   // flat plate (cable hole) running along the grips
        for (const sd of [-1, 1]) {
          rod(attach, V(-DH.half - 0.02, 0, sd * DH.z), V(DH.half + 0.02, 0, sd * DH.z), 0.016, steelC);
          for (const ex of [-1, 1]) rod(attach, V(ex * (DH.half - 0.01), 0, sd * DH.z), V(ex * (DH.half - 0.01), DH.h - 0.02, 0), 0.008, steelC);   // each end: a Λ joining the two grips
        }
      }
      if (e.att === 'bar') {
        attach = new Group(); g.add(attach);
        const w = e.barLen || 0.6;
        if (e.lat) {
          // lat bar: straight middle, the ends bent down and out
          // the ends bend down (pulldowns) or, with `dir: 'back'`, back toward the lifter (rows: the cable pulls the middle forward)
          const S = e.lat.straight, dr = (w - S) * Math.tan(rad(e.lat.bend)), bd = e.lat.dir === 'back' ? V(-1, 0, 0) : V(0, -1, 0);
          rod(attach, V(0, 0, -S), V(0, 0, S), 0.014, steelC);
          for (const sd of [-1, 1]) rod(attach, V(0, 0, sd * S), bd.clone().multiplyScalar(dr).add(V(0, 0, sd * w)), 0.014, steelC);
          // `ends`: round stoppers on the grip ends (V-bar)
          if (e.lat.ends) for (const sd of [-1, 1]) { const c = new Group(); attach.add(c); disc(c, 0.03, 0.012, 0, steelC); c.position.set(0, -dr, sd * w);
            c.quaternion.setFromUnitVectors(V(0, 0, 1), V(0, -sd * Math.sin(rad(e.lat.bend)), Math.cos(rad(e.lat.bend))).multiplyScalar(sd)); }
          disc(attach, 0.028, 0.04, 0, steelC); rod(attach, V(0, 0, 0), V(0, 0.07, 0), 0.008, steelC);
        } else rod(attach, V(0, 0, -w), V(0, 0, w), 0.014, steelC);
      }
      // rope halves are drawn as a chain of short pieces so they can bend: each half curves from the junction into
      // the fist along the grip, so the rope follows the hands as the wrists turn
      let lastBack = V(-1, 0, 0);
      const RN = 10, ropeSegs = e.att === 'rope' ? [0, 1].map(() => Array.from({ length: RN + 1 }, () => dynRod(g, 0.009, '#3b3f48'))) : null;
      const drawRope = (i, J_, E, d, bp) => {
        const L = J_.distanceTo(E), C = E.clone().addScaledVector(d, -0.22 * L), pts = [];
        for (let j = 0; j <= RN; j++) { const t = j / RN, a = (1 - t) * (1 - t), b = 2 * (1 - t) * t, c = t * t;
          pts.push(J_.clone().multiplyScalar(a).addScaledVector(C, b).addScaledVector(E, c)); }
        for (let j = 0; j < RN; j++) ropeSegs[i][j](pts[j], pts[j + 1]);
        ropeSegs[i][RN](E, bp);
      };
      const ropes = ropeSegs ? [0, 1].map((i) => (a, b) => { const d = b.clone().sub(a).normalize(); drawRope(i, a, b.clone().addScaledVector(d, -0.05), d, b); }) : null;
      const vb = e.att === 'vbar' ? [dynRod(g, 0.012, steelC), dynRod(g, 0.012, steelC)] : null;
      const knobs = e.att === 'vbar' ? [0, 1].map(() => { const k = new Group(); g.add(k);
        rod(k, V(0, 0, -0.06), V(0, 0, 0.06), 0.016, steelC); return k; }) : null;
      // rope: the hands hold the rope itself, right up against a bell-shaped stopper on each end
      const bells = e.att === 'rope' ? [0, 1].map(() => { const b = new Group(); g.add(b);
        const geo = (o) => new CylinderGeometry(0.011 + o, 0.027 + o, 0.04 + o * 2, 18);
        b.add(new Mesh(geo(OUT), outlineMat), new Mesh(geo(0), clayMat('#2b2f37'))); return b; }) : null;
      let J = null;
      return {
        update(s) {
          if (attach && s.bar) { attach.position.copy(s.bar); cab(P, e.att === 'dhandle' ? s.bar.clone().add(V(0, DH.h + 0.015, 0)) : s.bar); }
          if (s.back) lastBack = s.back.clone();
          { // the stack rises by however much more cable is pulled out past the pulley than at its shortest
            const E = s.bar ? s.bar : s.hands ? s.hands[0].clone().add(s.hands[1]).multiplyScalar(0.5) : null;
            if (E) stack.track(P.distanceTo(E));
            drop(T1top, stack.top()); }
          if ((knobs || bells) && s.hands) {
            hands = s.hands;
            const mid = s.hands[0].clone().add(s.hands[1]).multiplyScalar(0.5);
            // rope: each half is a fixed length, so the junction rises as the hands come together and drops as they spread
            const hw = s.hands[0].distanceTo(s.hands[1]) / 2, RL = 0.32;
            J = mid.clone().addScaledVector(P.clone().sub(mid).normalize(), e.att === 'rope' ? Math.sqrt(Math.max(RL * RL - hw * hw, 0.0025)) : 0.09);
            cab(P, J);
            s.hands.forEach((h, i) => { if (knobs) knobs[i].position.copy(h); (ropes || vb)[i](J, h); });
          }
        },
        grips: (s) => {
          if (attach && e.att === 'dhandle') return [-1, 1].map((sd) => ({ p: s.bar.clone().add(V(0, 0, sd * DH.z)), axis: V(sd, 0, 0) }));
          if (attach && e.lat) {
            const S = e.lat.straight, t = Math.tan(rad(e.lat.bend)), w = e.width || 0.3, c = Math.cos(rad(e.lat.bend)), sn = Math.sin(rad(e.lat.bend));
            const bd = e.lat.dir === 'back' ? V(-1, 0, 0) : V(0, -1, 0);
            return [-1, 1].map((sd) => w > S ? { p: s.bar.clone().addScaledVector(bd, (w - S) * t).add(V(0, 0, sd * w)), axis: bd.clone().multiplyScalar(sd * sn).add(V(0, 0, c)) } : { p: s.bar.clone().add(V(0, 0, sd * w)), axis: V(0, 0, 1) });
          }
          if (attach) return [-1, 1].map((sd) => ({ p: s.bar.clone().add(V(0, 0, sd * (e.width || 0.3))), axis: V(0, 0, e.grip === 'under' ? -1 : 1) }));
          return s.hands.map((p, i) => ({ p, free: true, axis: V(0, 0, 1), apply: (a) => {
            if (knobs) { knobs[i].quaternion.setFromUnitVectors(V(0, 0, 1), a.clone().normalize()); return; }
            // the rope runs through the fist along the grip axis (in at the thumb side, out at the pinky side to the
            // stopper) and curves from the fist back up to the junction
            // the grip axis keeps one orientation relative to the hand, so the stopper always sits on the pinky side
            // (choosing the side by where the junction is made it flip when the rope ran square to the fist)
            // (`stopper: 'thumb'` for a rope pulled up from a low pulley, which leaves the stoppers on top of the fists)
            const d = a.clone().normalize();
            // low-pulley rope (hammer curl): stoppers on top of both fists; otherwise they hang below and behind them
            const ref = e.stopper === 'thumb' ? V(0, 1, 0).addScaledVector(lastBack, -0.3) : V(0, -1, 0).addScaledVector(lastBack, 0.7);
            if (e.stopper === 'away' && J) {
              // high-pulley overhead rope: stoppers on the side away from the junction (out past the fists along the arc),
              // and when the rope runs square to the fist keep the previous side so it never flips
              const away = p.clone().sub(J).normalize(), k_ = d.dot(away);
              const prev = (this._pd = this._pd || [null, null])[i];
              if (Math.abs(k_) > 0.25 || !prev) { if (k_ < 0) d.negate(); } else if (d.dot(prev) < 0) d.negate();
              this._pd[i] = d.clone();
            } else if (e.stopper === 'out') {
              // face pull: stoppers stick out past the outside of each fist, away from the body's midline
              if (d.z * (i ? 1 : -1) < 0) d.negate();
            } else if (d.dot(ref) < 0) d.negate();   // grip axes are mirrored per hand
            const bp = p.clone().addScaledVector(d, 0.068);
            bells[i].position.copy(bp); bells[i].quaternion.setFromUnitVectors(V(0, 1, 0), d.clone().negate());
            // the stiff braid comes in mostly straight from the junction and only turns near the fist
            if (J) { const din = d.clone().add(p.clone().sub(J).normalize().multiplyScalar(1.8)).normalize();
              drawRope(i, J, p.clone().addScaledVector(d, -0.075), din, bp.clone().addScaledVector(d, -0.02)); }
          } }));
        },
      };
    },
    // Standing calf raise machine: a yoke with two shoulder pads rides on the shoulders (it moves with the
    // lifter), carried by a beam from a column behind; hands hold the yoke bar like a back squat bar.
    // Standing calf machine, lifter facing it: weight stack and rails in front, a carriage arm reaching back over the
    // lifter to two shoulder pads resting on top of the shoulders, vertical handles at the front of the pads.
    calfPads(e) {
      const g = new Group(); equipRoot.add(g);
      const cx = e.col ?? 0.62, RZ = 0.2, TOPY = 2.05;
      // tower: two rails, a top bar, a base and the stack
      for (const sz of [-1, 1]) { rod(g, V(cx, 0.03, sz * RZ), V(cx, TOPY, sz * RZ), 0.03, frameC); rod(g, V(cx - 0.35, 0.03, sz * 0.32), V(cx + 0.25, 0.03, sz * 0.32), 0.04, frameC); }
      rod(g, V(cx, TOPY, -RZ - 0.03), V(cx, TOPY, RZ + 0.03), 0.035, frameC);
      rod(g, V(cx + 0.25, 0.03, -0.32), V(cx + 0.25, 0.03, 0.32), 0.04, frameC);
      rod(g, V(cx - 0.35, 0.03, -0.32), V(cx - 0.35, 0.03, 0.32), 0.04, frameC);
      const wst = weightStack(g, cx - 0.05, 0, { w: 0.16, d: 0.26, n: 12, k: 4 });
      const pin = dynRod(g, 0.008, steelC);
      const pads = [-1, 1].map(() => { const p = new Group(); g.add(p); box(p, 0.2, 0.07, 0.12, padC); return p; });
      const sled = new Group(); g.add(sled); box(sled, 0.08, 0.2, 2 * RZ + 0.08, frameC);
      const arm = [-1, 1].map(() => dynRod(g, 0.028, frameC)), cross = dynRod(g, 0.028, frameC), hs = [-1, 1].map(() => dynRod(g, 0.016, steelC)), hb = [-1, 1].map(() => dynRod(g, 0.018, frameC));
      const HY = e.hy ?? -0.01, HZ = e.hz ?? 0.07, HL = 0.2, GA = e.ga ?? 1;
      let lo = null;
      const at = (s) => {
        const B_ = s.B;
        // pad underside on top of the shoulders: the joint plus the deltoid/trap thickness above it
        const c = s.Sh.clone().addScaledVector(s.ax, 0.105).addScaledVector(s.front, (B_.shFwd ?? 0.035) - 0.03);
        return { c, hx: c.x + 0.2, w: 0.13 };
      };
      return {
        update(s) {
          const { c, hx, w } = at(s);
          pads.forEach((p, j) => p.position.copy(c).add(V(0, 0, (j ? 1 : -1) * w)));
          const ty = c.y + 0.07;                 // carriage arm just above the pads
          sled.position.set(cx - 0.05, ty, 0);
          for (const [j, sz] of [[0, -1], [1, 1]]) arm[j](V(c.x - 0.04, ty, sz * w), V(cx - 0.05, ty, sz * w));
          cross(V(c.x - 0.04, ty, -w), V(c.x - 0.04, ty, w));
          // handles rise from the front of each pad
          // horizontal handles running forward from the front of each pad, held with a neutral (palms-in) grip
          hs.forEach((h, j) => { const sz = j ? 1 : -1; h(V(c.x + 0.07, c.y + HY, sz * (w + HZ)), V(c.x + 0.07 + HL, c.y + HY, sz * (w + HZ))); });
          hb.forEach((h, j) => { const sz = j ? 1 : -1; h(V(c.x + 0.07, c.y + HY, sz * (w + HZ)), V(c.x + 0.07, c.y + 0.035, sz * w)); });
          lo = lo === null ? c.y : Math.min(lo, c.y);
          // the selected plates rise with the shoulder pads; cable straight up from them to the carriage
          wst.set(c.y - lo);
          pin(wst.top(), V(cx - 0.05, ty - 0.1, 0.0));
        },
        grips: (s) => { const { c, w } = at(s); return [-1, 1].map((sd) => ({ p: V(c.x + 0.07 + HL * 0.6, c.y + HY, sd * (w + HZ)), axis: V(sd * GA, 0, 0) })); },   /* 10 Dec: mirrored per hand. With the same axis for both, the left palm faced straight out (found by the new palm_out check) */
      };
    },
    // Machine handles on lever arms (shoulder press, chest fly, machine row, ab crunch): a handle at each hand, held
    // in the key's grip, on an arm swinging from a fixed pivot (right side [x, y, z]; left mirrors z). `stack`
    // {x, z, top}: a weight stack whose plates rise as the arm swings away from where it starts.
    leverArms(e) {
      const g = new Group(); equipRoot.add(g);
      const piv = [-1, 1].map((sd) => V(e.pivot[0], e.pivot[1], e.pivot[2] * sd));
      const hs = [0, 1].map(() => { const h = new Group(); g.add(h); rod(h, V(0, 0, -(e.hl || 0.075)), V(0, 0, e.hl || 0.075), BAR_R, steelC); return h; });   // the hand closes round BAR_R
      const roller = e.roller ? dynRod(g, e.roller.r || 0.05, padC) : null;
      const shPads = e.shPads ? [0, 1].map(() => dynRod(g, 0.05, padC)) : null;
      const drops = e.drop ? [0, 1].map(() => dynRod(g, e.armR || 0.022, frameC)) : null;
      const arms = [0, 1].map(() => dynRod(g, e.armR || 0.022, frameC)), hubs = piv.map((p) => { const d = disc(g, 0.05, 0.05, 0, frameC); d.position.copy(p); d.rotation.set(0, 0, 0); return d; });
      const stk = e.stack ? weightStack(g, e.stack.x, e.stack.z, { w: 0.18, d: 0.26, n: 12, k: 5 }) : null, stkCab = e.stack ? dynRod(g, 0.005, '#2f3440') : null;
      let a0 = null, hand = [null, null]; const L0 = [null, null];
      // `plates` {at, r}: plate-loaded levers: a loading horn sticks out sideways from each arm, `at` of the way from the axle
      // to the handle, carrying plates of radius `r` (a list, inner first)
      const horns = e.plates ? [-1, 1].map((sd) => { const pg = new Group(); g.add(pg);
        (e.plates.r || [0.225, 0.2]).forEach((r, k) => disc(pg, r, 0.045, sd * (0.1 + k * 0.055), plateC)); disc(pg, 0.03, 0.04, sd * 0.05, steelC);
        return { pg, rod: dynRod(g, 0.022, steelC), ext: (e.plates.at ?? 0.45) < 0 ? dynRod(g, e.armR || 0.026, frameC) : null }; }) : null;   // ext: the lever carried on past its pivot to a horn behind it (plates.at < 0)
      const pivAxis = V(...(e.pivAxis || [0, 0, 1])).normalize();
      return {
        update(s) {
          if (!s.hands) return;
          if (e.rigid !== false && !this._r) this._r = s.hands.map((p, i) => { const r = p.clone().sub(piv[i]), a = r.dot(pivAxis); return [r.addScaledVector(pivAxis, -a).length(), a]; });
          if (this._r) s.hands = s.hands.map((p, i) => { const r = p.clone().sub(piv[i]), a = r.dot(pivAxis); r.addScaledVector(pivAxis, -a);
            return piv[i].clone().addScaledVector(pivAxis, this._r[i][1]).addScaledVector(r.normalize(), this._r[i][0]); });
          hand = s.hands.map((h) => h.clone());
          if (shPads) {
            // shoulder pads hang under the handles and rest on top of each shoulder (front to back)
            const [dx, dy, L] = e.shPads;
            hand.forEach((h, i) => { const c = h.clone().add(V(dx, dy, 0)); shPads[i](c.clone().add(V(L / 2, 0, 0)), c.clone().add(V(-L / 2, 0, 0))); });
          }
          if (roller) {
            // the roller sits across the chest above the handles, a little wider than them
            const up = V(...(e.roller.off || [0.02, 0.09, 0])), m = hand[0].clone().add(hand[1]).multiplyScalar(0.5).add(up), w = e.roller.w || 0.24;
            roller(V(m.x, m.y, -w), V(m.x, m.y, w));
          }
          if (stk) {
            const r = hand[1].clone().sub(piv[1]); r.addScaledVector(pivAxis, -r.dot(pivAxis));
            const ref = Math.abs(pivAxis.y) > 0.9 ? V(1, 0, 0) : V(0, 1, 0), ang = Math.atan2(r.clone().cross(ref).dot(pivAxis), r.dot(ref));
            if (a0 === null) a0 = ang; let da = ang - a0; da = Math.atan2(Math.sin(da), Math.cos(da));
            stk.track(-Math.abs(da) * (e.stack.k || 0.3)); stkCab(V(e.stack.x, e.stack.top, e.stack.z), stk.top());
            if (!this._rt && !e.stack.noRoute) this._rt = stackRoute(g, e.stack.x, e.stack.z, e.stack.top, piv[0]);
          }
        },
        grips: (s) => s.hands.map((p, i) => ({ p, free: true, axis: V(0, 0, 1), apply: (a) => {
          const d = a.clone().normalize();
          hs[i].position.copy(p); hs[i].quaternion.setFromUnitVectors(V(0, 0, 1), d);
          // the arm meets the handle at its end nearest the pivot
          const e1 = p.clone().addScaledVector(d, e.hl || 0.075), e2 = p.clone().addScaledVector(d, -(e.hl || 0.075));
          const end = e.mid ? p : (e1.distanceTo(piv[i]) < e2.distanceTo(piv[i]) ? e1 : e2);
          // `drop`: an L-shaped arm, level out from the hub then straight down to the handle (pec deck)
          if (drops) {
            const h = V(end.x - piv[i].x, 0, end.z - piv[i].z); if (!L0[i]) L0[i] = [h.length(), end.y - piv[i].y];
            const k = piv[i].clone().addScaledVector(h.normalize(), L0[i][0]); arms[i](piv[i], k); drops[i](k, k.clone().add(V(0, L0[i][1], 0)));
          } else if (e.rigid === false) arms[i](piv[i], end);
          else { const d_ = end.clone().sub(piv[i]); if (!L0[i]) L0[i] = d_.length(); arms[i](piv[i], piv[i].clone().addScaledVector(d_.normalize(), L0[i]));
            if (horns) { const sd = i ? 1 : -1, hp = piv[i].clone().addScaledVector(d_, L0[i] * (e.plates.at ?? 0.45));
              horns[i].rod(hp, hp.clone().add(V(0, 0, sd * 0.26))); horns[i].pg.position.copy(hp); horns[i].pg.position.z += sd * 0.13;
              if (horns[i].ext) horns[i].ext(piv[i], hp); } }
        } })),
      };
    },
    // Chest pad that sits against this body's own chest (male and female chests differ in depth): its back face is
    // placed on the torso's front surface `h` above the hip, measured from the body's cross-sections, on a post to the floor.
    chestPad(e) {
      const g = new Group(); equipRoot.add(g);
      const T = B.torsoW || [], h = e.h, phi = rad(e.phi || 0), ax_ = V(Math.sin(phi), Math.cos(phi), 0), fr = V(Math.cos(phi), -Math.sin(phi), 0);
      let fd = 0.13;
      for (let i = 0; i < T.length - 1; i++) if (h >= T[i][0] && h <= T[i + 1][0]) { const t = (h - T[i][0]) / (T[i + 1][0] - T[i][0]); fd = T[i][2] + (T[i + 1][2] - T[i][2]) * t; }
      const H = V(e.hip[0], e.hip[1], 0), th = e.thick || 0.07;
      const c = H.clone().addScaledVector(ax_, h).addScaledVector(fr, fd + (e.gap ?? 0.004) + th / 2);
      const pad = box(g, th, e.ht || 0.34, e.w || 0.32, padC); pad.position.copy(c); pad.rotation.z = -phi;
      const back = c.clone().addScaledVector(fr, th / 2);
      const elbow = V(back.x + 0.14, c.y - 0.12, 0);
      rod(g, back, elbow, 0.035, frameC); rod(g, elbow, V(elbow.x, 0.03, 0), 0.04, frameC);
      return { update() {} };
    },
    // Hold-down pad across the tops of the thighs (leg extension): sits on this body's own thighs, so a thicker thigh
    // lifts it (it used to sink into the male's thighs). Its arm runs back to a post beside the seat.
    thighHold(e) {
      const g = new Group(); equipRoot.add(g);
      const [x, y0, hx, hy] = [e.x, e.y, e.hip[0], e.hip[1]], [w, h, d] = e.size;
      let y = y0;
      if (MB && MB.thighProf) { const t = Math.min(Math.max((x - hx) / B.thigh, 0), 1), f = t * 5, j = Math.min(Math.floor(f), 4);
        const r = lerp(MB.thighProf[j], MB.thighProf[j + 1], f - j); y = Math.max(y0, hy + r + (e.gap ?? 0.004) + h / 2); }
      const pad = box(g, w, h, d, padC); pad.position.set(x, y, 0);
      rod(g, V(x, y, -d / 2), V(e.post[0], y, e.post[1]), 0.025, frameC); rod(g, V(e.post[0], y, e.post[1]), V(e.post[0], e.postY, e.post[1]), 0.03, frameC);
      return { update() {} };
    },
    // A pad set against this body: centre = c + n * (front depth of the body at height h + gap + half thickness),
    // so thicker bodies get the pad moved out instead of sinking into it.
    padFit(e) {
      const g = new Group(); equipRoot.add(g);
      const T = B.torsoW || [], h = e.h ?? -0.05; let fd = 0.11;
      for (let i = 0; i < T.length - 1; i++) if (h >= T[i][0] && h <= T[i + 1][0]) { const t = (h - T[i][0]) / (T[i + 1][0] - T[i][0]); fd = T[i][2] + (T[i + 1][2] - T[i][2]) * t; }
      const n = V(e.n[0], e.n[1], 0).normalize(), c = V(e.c[0], e.c[1], 0).addScaledVector(n, fd + (e.gap ?? 0) + e.size[1] / 2);
      const pad = box(g, e.size[0], e.size[1], e.size[2], padC); pad.position.copy(c); pad.rotation.z = rad(e.rot || 0);
      if (e.post) rod(g, c.clone().addScaledVector(n, e.size[1] / 2), V(...e.post), 0.04, frameC);
      return { update() {} };
    },
    // Thigh pads for the hip abduction / adduction machine: a pad on the outside (`out`) or inside of each knee,
    // on an arm from a pivot under the front of the seat; plates rise as the knees move from where they start.
    thighPads(e) {
      const g = new Group(); equipRoot.add(g);
      const pads = [0, 1].map(() => { const p = new Group(); g.add(p); box(p, 0.16, 0.13, 0.05, padC); return p; });
      const arms = [0, 1].map(() => dynRod(g, 0.022, frameC)), pegs = [0, 1].map(() => dynRod(g, 0.022, padC)), struts = [0, 1].map(() => dynRod(g, 0.018, frameC));
      const stk = e.stack ? weightStack(g, e.stack.x, e.stack.z, { w: 0.18, d: 0.26, n: 12, k: 5 }) : null, stkCab = e.stack ? dynRod(g, 0.005, '#2f3440') : null;
      let w0 = null; const padOut = [0, 0];
      return {
        update() {},
        // (9 Dec) the pads were placed a fixed 7.5 cm from the thigh bone, which is inside the skin on the inner thigh. At
        // load, each pad backs off along its own direction until this body's thigh only presses 3 mm into it.
        fitBody() {
          if (!MB) return; legSkinIdx();
          // (9 Dec, Alan: the adductor's pads weren't touching) it works both ways now: a pad standing clear of the thigh for
          // the whole rep steps in 4 mm at a time until it touches, then settles to the same 3 mm press
          for (let it = 0; it < 24; it++) { const worst = [0, 0];
            for (let j = 0; j <= 8; j++) { solve(j / 8); scene.updateMatrixWorld(true); legSkin(); pads.forEach((p, i) => { worst[i] = Math.max(worst[i], weightDepth(p, false, i)[0]); }); }
            let moved = false; worst.forEach((d, i) => {
              if (d > 0.004 && padOut[i] < 0.04) { padOut[i] += d - 0.003; moved = true; }
              else if (d < 0.0015 && padOut[i] > -0.06) { padOut[i] -= 0.004; moved = true; } });
            this._rig = null; w0 = null; if (!moved) break; }
          solve(0);
        },
        post(legs) {
          legs.forEach((L, i) => {
            const sd = i ? 1 : -1, td = L.knee.clone().sub(L.hip).normalize();
            let n = V(0, 0, sd * (e.mode === 'in' ? -1 : 1)); n.addScaledVector(td, -n.dot(td)).normalize();
            const c = L.hip.clone().lerp(L.knee, 0.8).addScaledVector(n, (e.r || 0.075) + 0.025 + padOut[i]);
            orient(pads[i], td, V(0, 1, 0).addScaledVector(td, -td.y).normalize(), c);
            // `hub`: the carriage turns on a vertical post under the hip joint: a level arm out to under the pad, a strut up
            // into it (rigid, since the leg turns about the same axis)
            const pv = e.hub ? V(L.hip.x, e.pivot[1], L.hip.z) : V(e.pivot[0], e.pivot[1], sd * e.pivot[2]);
            const ay = L.ankle.y - (B.ankleH || 0.085) - 0.024;   // peg top just under the sole
            let under = V(c.x, e.pivot[1], c.z), pk = V(L.ankle.x + 0.07, ay, L.ankle.z), cTop = c.clone().add(V(0, -0.06, 0));
            if (e.hub) {
              // rigid carriage: shape taken at the first frame, then only turned about the post by the thigh's swing
              const yaw = Math.atan2(td.z, td.x);
              const rig = (this._rig = this._rig || [null, null]);
              if (!rig[i]) rig[i] = { yaw, u: under.clone().sub(pv), c: cTop.clone().sub(pv), k: pk.clone().sub(pv), s: pk.clone().add(V(-0.03, -0.01, 0)).sub(pv) };
              const rot = (v) => v.clone().applyAxisAngle(V(0, 1, 0), -(yaw - rig[i].yaw)).add(pv);
              under = rot(rig[i].u); cTop = rot(rig[i].c); pk = rot(rig[i].k); rig[i].sNow = rot(rig[i].s);
            }
            if (e.hub) { arms[i](pv, under); (this._up = this._up || [0, 1].map(() => dynRod(g, 0.02, frameC)))[i](under, cTop); }
            else arms[i](pv, cTop);
            // foot peg under the ball of the foot, carried on a strut from the same pivot (it swings with the leg)
            pegs[i](pk.clone().add(V(-0.03, 0, -sd * 0.04)), pk.clone().add(V(0.05, 0, sd * 0.04)));
            const pkS = e.hub ? this._rig[i].sNow : pk.clone().add(V(-0.03, -0.01, 0));
            if (e.hub) {
              // strut drops straight down from the carriage arm, then runs forward under the foot to the peg
              const corner = V(under.x, pkS.y, under.z);
              (this._drp = this._drp || [0, 1].map(() => dynRod(g, 0.018, frameC)))[i](under, corner); struts[i](corner, pkS);
            } else struts[i](pv, pkS);
          });
          if (stk) { const w = Math.abs(legs[1].knee.z - legs[0].knee.z); if (w0 === null) w0 = w;
            stk.track(-Math.abs(w - w0) * 0.6); stkCab(V(e.stack.x, e.stack.top, e.stack.z), stk.top());
            if (!this._rt) this._rt = stackRoute(g, e.stack.x, e.stack.z, e.stack.top, V(e.pivot[0], e.pivot[1], 0)); }
        },
      };
    },
    // Arm pads on levers (machine lateral raise): each lever turns about a front-to-back axle behind the shoulder, in line
    // with the shoulder joint, carrying a pad on the outside of the upper arm and a handle in front. Placed from the arm
    // the solver posed, so it stays on this body's own arm. `pivot` [x behind the shoulder]; `stack` as leverArms.
    // Cable crossover station with low pulleys and single stirrup handles; each hand holds the cable from the opposite tower
    // (`cross: true`), so the cables cross in front of the body. `pulley` [x, y, z] is the right tower's pulley (left mirrors z).
    crossover(e) {
      const g = new Group(); equipRoot.add(g);
      const [PX, PY, PZ] = e.pulley, TOP = e.top || 2.2, C = '#2f3440';
      const towers = [-1, 1].map((sd) => {
        const z = sd * (PZ + 0.12);
        for (const dx of [-0.2, 0.2]) rod(g, V(PX + dx, 0.03, z), V(PX + dx, TOP, z), 0.035, frameC);
        rod(g, V(PX - 0.2, TOP, z), V(PX + 0.2, TOP, z), 0.035, frameC); rod(g, V(PX - 0.3, 0.03, z), V(PX + 0.3, 0.03, z), 0.04, frameC);
        rod(g, V(PX, 0.03, z - sd * 0.25), V(PX, 0.03, z + sd * 0.0), 0.04, frameC);
        const st = weightStack(g, PX, z + sd * 0.12, { ratio: 0.5 });   // half ratio: the long cable travel would run the plates into their top stop
        const w = disc(g, 0.045, 0.025, 0, steelC); w.position.set(PX, PY, sd * PZ);
        rod(g, V(PX, PY, sd * PZ), V(PX, PY, z), 0.02, frameC);
        return { st, p: V(PX, PY, sd * PZ), up: rod(g, V(PX, PY, z), V(PX, TOP - 0.06, z), 0.0045, C), drop: dynRod(g, 0.0045, C), topW: V(PX, TOP - 0.06, z) };
      });
      rod(g, V(PX, TOP, -(PZ + 0.12)), V(PX, TOP, PZ + 0.12), 0.04, frameC);
      const cabs = [0, 1].map(() => dynRod(g, 0.0045, C));
      // stirrup handles: a rubber grip with a nylon strap from both ends to a steel ring, where the cable clips on
      const GRIP = '#25282e', STRAP = '#3a3d44', HL = 0.07, APEX = 0.15;
      const hs = [0, 1].map(() => { const h = new Group(); g.add(h); rod(h, V(0, 0, -HL), V(0, 0, HL), 0.019, GRIP); return h; });
      const straps = [0, 1].map(() => [0, 1, 2, 3].map(() => dynRod(g, 0.007, STRAP)));
      const rings = [0, 1].map(() => { const r = disc(g, 0.016, 0.006, 0, steelC); return r; });
      const tw = (i) => towers[e.cross ? 1 - i : i];
      return {
        update(s) {
          if (!s.hands) return;
          s.hands.forEach((h, i) => { const T = tw(i); T.st.track(T.p.distanceTo(h) - APEX); T.drop(T.topW, T.st.top()); });
        },
        grips: (s) => s.hands.map((p, i) => ({ p, free: true, axis: V(0, 0, 1), apply: (a) => {
          const d = a.clone().normalize(); hs[i].position.copy(p); hs[i].quaternion.setFromUnitVectors(V(0, 0, 1), d);
          // the ring sits toward the pulley, square to the grip, so the strap forms a triangle around the back of the hand
          const T = tw(i), toP = T.p.clone().sub(p); toP.addScaledVector(d, -toP.dot(d)).normalize();
          const apex = p.clone().addScaledVector(toP, APEX);
          // each strap leaves its end of the grip square to it (clear of the hand's edge), then turns in to the ring
          [1, -1].forEach((sg, j) => { const e0 = p.clone().addScaledVector(d, sg * (HL - 0.004)), e1 = e0.clone().addScaledVector(toP, 0.09);
            straps[i][2 * j](e0, e1); straps[i][2 * j + 1](e1, apex); });
          rings[i].position.copy(apex); rings[i].quaternion.setFromUnitVectors(V(0, 1, 0), d);
          cabs[i](T.p, apex);
        } })),
      };
    },
    // Single-handle cable station (one-arm pulldowns, pushdowns, raises): a tower with a weight stack, one pulley at `pulley`
    // [x, y, z] and a stirrup handle in one hand (`side` 'l' | 'r'). `tower` [x, z]: where the tower stands.
    cable1(e) {
      const g = new Group(); equipRoot.add(g);
      const P = V(...e.pulley), [TX, TZ] = e.tower || [P.x + 0.25, P.z], TOP = e.top || 2.15, C = '#2f3440';
      for (const dz of [-0.2, 0.2]) rod(g, V(TX, 0.03, TZ + dz), V(TX, TOP, TZ + dz), 0.035, frameC);
      rod(g, V(TX, TOP, TZ - 0.23), V(TX, TOP, TZ + 0.23), 0.035, frameC);
      for (const dz of [-0.28, 0.28]) rod(g, V(TX - 0.28, 0.03, TZ + dz), V(TX + 0.28, 0.03, TZ + dz), 0.035, frameC);
      const st = weightStack(g, TX, TZ, { ratio: 0.5 });
      // arm from the tower carrying the pulley, then the cable over the top to the stack
      const arm = V(TX, P.y, TZ); if (arm.distanceTo(P) > 0.03) rod(g, arm, P, 0.025, frameC);
      { const w = disc(g, 0.045, 0.025, 0, steelC); w.position.copy(P); }
      const yT = TOP - 0.06; rod(g, P, V(P.x, Math.max(yT, P.y), P.z), 0.0045, C);
      if (yT > P.y + 0.05) { rod(g, V(P.x, yT, P.z), V(TX, yT, TZ), 0.0045, C); }
      const drop = dynRod(g, 0.0045, C), cab = dynRod(g, 0.0045, C);
      const GRIP = '#25282e', STRAP = '#3a3d44', HL = 0.065, APEX = 0.13;
      const hs = new Group(); g.add(hs); rod(hs, V(0, 0, -HL), V(0, 0, HL), 0.018, GRIP);
      const straps = [0, 1].map(() => dynRod(g, 0.007, STRAP)), ring = disc(g, 0.016, 0.006, 0, steelC);
      const hi = e.side === 'l' ? 0 : 1;
      return {
        update(s) { if (!s.hands) return; st.track(P.distanceTo(s.hands[hi]) - APEX); drop(V(TX, yT, TZ), st.top()); },
        grips: (s) => s.hands.map((p, i) => (i !== hi ? null : { p, free: true, axis: V(0, 0, 1), apply: (a) => {
          const d = a.clone().normalize(); hs.position.copy(p); hs.quaternion.setFromUnitVectors(V(0, 0, 1), d);
          const toP = P.clone().sub(p); toP.addScaledVector(d, -toP.dot(d)).normalize(); const apex = p.clone().addScaledVector(toP, APEX);
          [1, -1].forEach((sg, j) => straps[j](p.clone().addScaledVector(d, sg * (HL - 0.004)), apex));
          ring.position.copy(apex); ring.quaternion.setFromUnitVectors(V(0, 1, 0), d); cab(P, apex);
        } })),
      };
    },
    // Kettlebells: `n` bells (1 = one bell held in both hands by its handle, key `bar` = handle middle; 2 = one per hand, key
    // `hand`). The bell body hangs from the handle along the key's `kb` direction ({l, r} for two), or along the arm when
    // none is given (swing).
    kettlebell(e) {
      const KB = '#2f3440', R = e.r || 0.095, HW = e.hw || 0.075;
      const mk = () => { const g = new Group(); equipRoot.add(g);
        const body = new Group(); g.add(body); body.add(new Mesh(new SphereGeometry(R + OUT, 28, 20), outlineMat), new Mesh(new SphereGeometry(R, 28, 20), clayMat(KB))); body.children[1].userData.qaSphere = true;   /* the bell itself: QA checks skin against it */
        // handle: a bar across the top with two posts down into the bell
        const bar = new Group(); g.add(bar); rod(bar, V(0, 0, -HW), V(0, 0, HW), 0.014, KB);
        const posts = [dynRod(g, 0.013, KB), dynRod(g, 0.013, KB)];
        return { g, body, bar, posts }; };
      const bells = Array.from({ length: e.n || 1 }, mk);
      const place = (b, h, axis, dir) => {
        const ax = axis.clone().normalize(), d = dir.clone().addScaledVector(ax, -dir.dot(ax)).normalize();
        b.bar.position.copy(h); b.bar.quaternion.setFromUnitVectors(V(0, 0, 1), ax);
        const c = h.clone().addScaledVector(d, R + 0.075); b.body.position.copy(c);
        [-1, 1].forEach((sg, j) => b.posts[j](h.clone().addScaledVector(ax, sg * HW), c.clone().addScaledVector(ax, sg * R * 0.55).addScaledVector(d, -R * 0.6)));
      };
      // `prop`: one bell placed at the key `bell` (its centre), not gripped: held by its body in cupped hands (goblet hold). Key `kb` is the
      // direction from the handle to the bell (default up: the handle hangs below it)
      if (e.prop) return { update(s) { if (!s.bell) return; const d = s.k.kb ? V(...s.k.kb).normalize() : V(0, 1, 0); place(bells[0], s.bell.clone().addScaledVector(d, -(R + 0.075)), V(0, 0, 1), d); } };
      let last = null, curSide = e.side, restP = null;
      return {
        update(s) { last = s; },
        grips: (s) => {
          if ((e.n || 1) === 1) {
            const c = s.bar, sh = s.Sh.clone().add(s.front.clone().multiplyScalar(0.03)), dir = s.k.kb ? V(...s.k.kb) : c.clone().sub(sh).normalize();
            place(bells[0], c, V(0, 0, 1), dir);
            return [-1, 1].map((sd) => ({ p: c.clone().add(V(0, 0, sd * 0.042)), axis: V(0, 0, 1) }));
          }
          // `side` 'l' | 'r' with n: 2: one bell, held in that hand only (the other hand is free), as with dumbbells
          // key `kbSide` 'l' | 'r' (hand-to-hand passes): which hand holds the one bell at this key, overriding `side`. Key `kbShift`
          // {l: [x, y, z], r: [...]}: the bell's handle centre offset from the holding hand, so two hands side by side on one handle
          // hold the same bell and it does not move when it changes hands.
          const sideNow = s.k.kbSide || e.side; curSide = sideNow;
          // kbSide 'none' with key `kbAt` [x, y, z] (handle centre): nobody holds the bell at this key; it stands at kbAt (plyo push-up, hands in the air)
          if (sideNow === 'none') { bells.forEach((b, i) => { b.g.visible = i === 1; }); const at = restP || (s.k.kbAt ? V(s.k.kbAt[0], s.k.kbAt[1], s.k.kbAt[2]) : null); if (at) bells.forEach((b) => place(b, at, e.axisFix ? V(...e.axisFix) : V(0, 0, 1), V(0, -1, 0))); return [null, null]; }   /* both placed (one shown), so neither jumps when a hand takes it */
          if (s.k.kbSide) bells.forEach((b, i) => { b.g.visible = 'lr'[i] === sideNow; });
          return s.hands.map((p, i) => (sideNow && 'lr'[i] !== sideNow ? null : { p, free: true, axis: V(0, 0, 1), apply: (a, fore) => {
            const kb = s.k.kb ? V(...(i ? s.k.kb.r : s.k.kb.l)) : V(0, -1, 0);
            if (s.k.kb && i === 0) kb.z = -kb.z;   // authored for the right hand; mirrored for the left
            // `free: degrees` on the equipment with key `kbTurn` {l: [w], r: [w]} 0..1 (cleans): the bell is placed relative to the
            // hand, not the world. At 0 it hangs out past the fist along the line of the forearm; as w goes to 1 it turns about
            // the handle, over the back of the hand, by up to `free` degrees, to rest against the back of the forearm (the rack).
            // A keyed world direction cannot do this: the forearm turns right over under the fist on the way to the rack, and a
            // bell left pointing "down" ends up inside it.
            if (e.free && fore) {
              const w = s.k.kbTurn ? (i ? s.k.kbTurn.r : s.k.kbTurn.l)[0] : 0, bi = B === BODIES.male ? 0 : 1, fr = Array.isArray(e.free) ? e.free[bi] : e.free, fo = e.freeOver ? (Array.isArray(e.freeOver) ? e.freeOver[bi] : e.freeOver) : fr, phi = rad(w <= 1 ? fr * w : fr + (fo - fr) * Math.min(w - 1, 1)), ax = a.clone().normalize();   /* `freeOver`: kbTurn 1..2 carries on from the rack angle to this one (overhead, where the bell rests on the back of the hand, not the shoulder) */   /* `free` [male, female]: each body's own angle, so the racked bell rests on its shoulder */
              const f = fore.clone().addScaledVector(ax, -fore.dot(ax)).normalize(), dors = ax.clone().cross(f);   /* the grip axis is already mirrored for the left hand, so one rule serves both */
              kb.copy(f).multiplyScalar(Math.cos(phi)).addScaledVector(dors, Math.sin(phi));
            }
            const shf = s.k.kbShift ? (i ? s.k.kbShift.r : s.k.kbShift.l) : null;
            { const bp = shf ? p.clone().add(V(shf[0], shf[1], shf[2])) : p.clone(), ba = e.axisFix ? V(...e.axisFix) : a; if (e.restZ != null) bp.z = e.restZ; if (s.k.kbLoose && restP) bp.copy(restP); else if (s.k.kbSide) restP = bp.clone();   /* key `kbLoose`: this hand is closing on the handle but is not on it yet (reaching for a bell on the floor): the hand takes its grip shape, the bell stays where it stands */   /* `restZ`: the bell stands on this line whichever hand is on it (each body's hands land a little differently). With nobody holding it (kbSide 'none') it stays where it was last held: each body's hands are placed under its own shoulders, so a fixed spot would not be under them */
            place(bells[i], bp, ba, kb); if (s.k.kbSide && bells[1 - i]) place(bells[1 - i], bp, ba, kb); }   /* with kbSide the hidden twin rides along, so it is already in place when the bell changes hands */   /* `axisFix`: the handle keeps this direction whatever the hand does (a bell standing on the floor while the hands are in the air) */
          } }));
        },
        init() { if (e.side && bells[1]) bells['lr'.indexOf(e.side) ^ 1].g.visible = false; },
        clr: () => (e.noClr ? [] : (e.n || 1) === 2 ? bells.map((b, i) => ({ g: b.body, hand: i })).filter((c) => !curSide || 'lr'[c.hand] === curSide) : []),   /* a bell in each hand: kept clear of the legs like dumbbells */
      };
    },
    // Resistance bands: each band runs from a fixed anchor [x, y, z] to a hand (`hand` 0 | 1) or to the bar (`bar` z offset
    // along it), drawn as a stretched strip; `handles`: the hands hold band handles (free grips).
    band(e) {
      const g = new Group(); equipRoot.add(g);
      // `loop` {x, z}: one closed loop band (Alan 7 Dec): flat under both soles between x, +-z, up each side to a fist, and across
      // the top from fist to fist. All of it is soft rubber; the fists close round it.
      if (e.loop) {
        const L = e.loop, w = e.w || 0.014, col = e.color || '#c9502c', S = [0, 1, 2, 3].map(() => bandSeg(g, w, col)), ends = []; let cur = null;
        const A = [V(L.x, L.y ?? -0.01, -L.z), V(L.x, L.y ?? -0.01, L.z)], up = V(...(L.top || [0.075, 0.02, 0])), out = L.out ?? 0.05;
        return {
          // the sides leave the outer edge of each fist (down the outside of the forearm); the top runs over the front of the knuckles
          // (Alan 7 Dec) the band runs through each fist (held in a C grip like a bar): the sides leave the little-finger edge of the
          // fist, the top runs fist to fist, bending round the face rather than through it
          update(s) { if (!s.hands) return; cur = s; const h0 = s.hands[0], h1 = s.hands[1];
            ends[1] = [A[0], h0.clone().add(V(0, 0, -out))]; ends[2] = [A[1], h1.clone().add(V(0, 0, out))]; ends[3] = [h0.clone(), h1.clone()];
            S[0](A[0], A[1]); S[1](...ends[1]); S[2](...ends[2]); S[3](...ends[3]); },
          post: (legs) => { const caps = limbCaps(legs);
            if (legs && legs[0] && legs[1] && dbgJ[0] && dbgJ[1]) { const Sm = V(...dbgJ[0].shoulder).add(V(...dbgJ[1].shoulder)).multiplyScalar(0.5), Hm = legs[0].hip.clone().add(legs[1].hip).multiplyScalar(0.5), up_ = Sm.clone().sub(Hm).normalize();
              const fw = cur && cur.hands ? cur.hands[0].clone().add(cur.hands[1]).multiplyScalar(0.5).sub(Sm) : V(1, 0, 0); fw.y = 0; fw.z = 0; if (fw.lengthSq() < 1e-6) fw.set(1, 0, 0); fw.normalize();
              caps.push([Sm.clone().addScaledVector(up_, 0.1).addScaledVector(fw, window.__hf ?? 0.03), Sm.clone().addScaledVector(up_, 0.32).addScaledVector(fw, window.__hf ?? 0.03), window.__hr ?? 0.15]); }   // neck and head (face toward the hands)
            [1, 2, 3].forEach((j) => { if (ends[j]) S[j](ends[j][0], ends[j][1], relaxKeep(S[j], ends[j][0], ends[j][1], caps, w)); }); },
          grips: (s) => s.hands.map((p) => ({ p, free: true, axis: V(0, 0, 1), apply: () => {} })),
        };
      }
      const strips = (e.bands || []).map(() => (e.wrap ? bandSeg : dynRod)(g, e.w || 0.011, e.color || '#c9502c')), ends = [];
      strips.forEach((f) => { f.g.userData.soft = true; });
      // `foot`: the band runs down to under that foot's sole; `footLoop`: the piece joining the two under the soles (feet in the loop)
      const under = e.footLoop ? dynRod(g, e.w || 0.011, e.color || '#c9502c') : null; if (under) under.g.userData.soft = true;
      const soleOf = (L) => L.ankle.clone().addScaledVector(L.fDir, 0.045).addScaledVector(L.fN, -((window.__soleD ?? 0.125) + (e.w || 0.011) + 0.002));   // rubber: it stretches and rests on skin (QA treats it as a pad, not steel)
      // `under`: the band runs along the floor under the foot first (fixed points), then up from `a` to the bar or hand
      for (const b of e.bands || []) if (b.under) { const pts = [b.a, ...b.under]; for (let k = 0; k < pts.length - 1; k++) rod(g, V(...pts[k]), V(...pts[k + 1]), e.w || 0.011, e.color || '#c9502c'); }
      // `handles`: triangle (stirrup) handles: a foam grip with a strap from each end to a ring, the band clipped to the ring
      const GRIP = '#25282e', STRAP = '#3a3d44', HL = 0.065, APEX = 0.13;
      const hs = e.handles ? [0, 1].map(() => { const h = new Group(); g.add(h); rod(h, V(0, 0, -HL), V(0, 0, HL), BAR_R, GRIP);   // the hand closes round BAR_R
        return { h, straps: [0, 1].map(() => (e.wrap ? bandSeg : dynRod)(g, 0.007, STRAP)), sEnds: [], ring: disc(g, 0.016, 0.006, 0, steelC), apex: null }; }) : null;
      const draw = (s) => (e.bands || []).forEach((b, j) => {
        if (b.knee != null) return;
        let end = b.hand != null ? (s.hands ? s.hands[b.hand] : null) : s.bar ? s.bar.clone().add(V(0, 0, b.bar)) : null;
        if (hs && b.hand != null && hs[b.hand].apex) end = hs[b.hand].apex;
        if (end) strips[j](V(...b.a), end);
      });
      let cur = null;
      return {
        update(s) { cur = s; draw(s); },
        // `knee`: a loop round the knees (band-assisted pull-up), drawn once the legs are solved
        post: (e.bands || []).some((b) => b.knee != null || b.foot != null) || e.wrap ? (legs) => { if (e.wrap && hs) {
            // `ringForearm` (Alan 8 Dec, band squat): the strap triangle's ring rides on the back of the forearm, halfway down it, and the
            // band runs from there down past the back of the elbow; the short fabric straps lie along the forearm to the handle ends
            if (e.ringForearm) hs.forEach((H, i) => { const J = dbgJ[i]; if (!J || !H.sEnds[0]) return; const E_ = V(...J.elbow), W_ = V(...J.wrist), fa = W_.clone().sub(E_).normalize();
              const bk = V(...e.ringForearm.dir); bk.addScaledVector(fa, -bk.dot(fa)).normalize(); const ring = E_.clone().lerp(W_, e.ringForearm.at ?? 0.5).addScaledVector(bk, (e.ringForearm.r ?? 0.045) + 0.01);
              H.apex = ring; H.ring.position.copy(ring); H.sEnds.forEach((se) => { se[1] = ring.clone(); });
              (e.bands || []).forEach((b, j) => { if (b.hand === i && ends[j]) ends[j][1] = ring.clone(); }); });
            const cp = limbCaps(legs); hs.forEach((H) => H.sEnds.forEach((se, k) => { if (se) H.straps[k](se[0], se[1], relaxKeep(H.straps[k], se[0], se[1], cp, 0.007)); })); }   // the fabric straps lie over a limb too
          (e.bands || []).forEach((b, j) => {
          if (b.foot != null) { if (!legs[b.foot]) return; const L = legs[b.foot], P = soleOf(L), A = V(...b.a), w = e.w || 0.011;
            // down the front of the knee and shin, round the toes, under the sole; above the knee it bends round whatever it meets
            // (Alan 7 Dec) down the front of the leg and the outside of the foot, then flat under the sole (no hook round the toes)
            const lat = L.fDir.clone().cross(L.fN).normalize(); if (lat.z * Math.sign(L.ankle.z || 1) < 0) lat.negate();
            const kf = L.knee.clone().addScaledVector(L.kneeFront, (window.__kf ?? 0.095) + w).addScaledVector(lat, window.__kl ?? 0.03);
            const sideF = L.ankle.clone().addScaledVector(lat, (window.__fl ?? 0.06) + w).addScaledVector(L.fDir, window.__ff ?? 0.08).addScaledVector(L.fN, -(window.__fd ?? 0.07));
            const caps = limbCaps(legs);
            const Hm = legs[0] && legs[1] ? legs[0].hip.clone().add(legs[1].hip).multiplyScalar(0.5) : L.hip.clone(), upD = A.clone().sub(Hm).normalize();
            const fr = L.kneeFront.clone().addScaledVector(upD, -L.kneeFront.dot(upD)).normalize();
            const chestV = Hm.clone().addScaledVector(upD, window.__bcu ?? 0.3).addScaledVector(fr, window.__bcf ?? 0.19).addScaledVector(lat, 0.03);   // in front of the belly: the band hangs down the front of the body
            // (Alan 8 Dec) taut: one straight pull from the bar to the outside of the foot, touching the body only where it presses on
            // it. First time round it starts bowed out in front of the body, so it settles over the front, not the back.
            const capsH = caps.slice(); if (dbgJ[0] && dbgJ[1]) { const Sm = V(...dbgJ[0].shoulder).add(V(...dbgJ[1].shoulder)).multiplyScalar(0.5); capsH.push([Sm.clone().addScaledVector(upD, 0.1).addScaledVector(fr, window.__hfo ?? -0.04), Sm.clone().addScaledVector(upD, 0.3).addScaledVector(fr, window.__hfo ?? -0.04), window.__hrr ?? 0.13]); }
            if (!relaxMem.has(strips[j])) { const n = 12, seed = Array.from({ length: n - 1 }, (_, k) => { const t = (k + 1) / n; return A.clone().lerp(sideF, t).addScaledVector(fr, 0.35 * Math.sin(Math.PI * t)); }); seed.a = A.clone(); seed.b = sideF.clone(); relaxMem.set(strips[j], seed); }
            const run = relaxKeep(strips[j], A, sideF, capsH, w);
            strips[j](A, P, [...run, sideF]);
            if (under && j === (e.bands || []).length - 1 && legs[0] && legs[1]) under(soleOf(legs[0]), soleOf(legs[1])); return; }
          if (e.wrap && b.knee == null) { if (ends[j]) { const caps = limbCaps(legs).concat((e.edges || []).map(([p, q, r]) => [V(...p), V(...q), r]));   // `edges`: equipment edges it can bend round [p, q, r]
            if (b.edgeY != null) {   // (Alan 8 Dec) one bend point at the pad's edge height: on the straight line when the band clears the pad, pushed out round the edge only when it would cut in, so it never zig-zags
              const a0 = ends[j][0], b0 = ends[j][1], t = (b.edgeY - a0.y) / ((b0.y - a0.y) || 1e-6), Vp = a0.clone().lerp(b0, Math.min(Math.max(t, 0), 1)), sz = Math.sign(b.a[2]) || 1;
              if (Vp.z * sz < b.edgeZ) Vp.z = sz * b.edgeZ; const lc = limbCaps(legs);
              for (const [c0, c1, r] of lc) { const d = c1.clone().sub(c0), t2 = Math.min(Math.max(Vp.clone().sub(c0).dot(d) / Math.max(d.lengthSq(), 1e-9), 0), 1), q = c0.clone().addScaledVector(d, t2), v = Vp.clone().sub(q), need = r + (e.w || 0.011) + 0.004;
                if (v.length() < need) Vp.copy(q).addScaledVector(v.lengthSq() > 1e-12 ? v.normalize() : V(0, 0, sz), need); }   // an elbow dropped beside the pad pushes the bend out round it
              const lo = relaxPath(a0, Vp, lc, e.w || 0.011, 4, 40); strips[j](a0, b0, [...lo, Vp, ...relaxKeep(strips[j], Vp, b0, lc, e.w || 0.011).filter((_, k) => k % 2 === 0)]); } else
            if (b.via) { const Vp = V(...b.via); strips[j](ends[j][0], ends[j][1], [Vp, ...relaxKeep(strips[j], Vp, ends[j][1], limbCaps(legs), e.w || 0.011)]); } else   // `via`: a fixed corner the band always bends over (a bench pad edge)
            { if (e.seed && !relaxMem.has(strips[j])) { const a0 = ends[j][0], b0 = ends[j][1], n = 12, sd = V(e.seed[0], e.seed[1], Math.sign(b0.z) * (e.seed[2] || 0)), seed = Array.from({ length: n - 1 }, (_, k) => { const t = (k + 1) / n; return a0.clone().lerp(b0, t).addScaledVector(sd, Math.sin(Math.PI * t)); }); seed.a = a0.clone(); seed.b = b0.clone(); relaxMem.set(strips[j], seed); }   // `seed`: which side of the body the band first settles on
            strips[j](ends[j][0], ends[j][1], relaxKeep(strips[j], ends[j][0], ends[j][1], caps, e.w || 0.011)); } } return; }
          if (b.knee == null || !legs[b.knee]) return; const L = legs[b.knee];
          strips[j](V(...b.a), L.knee.clone().addScaledVector(L.kneeFront, 0.065).addScaledVector(L.knee.clone().sub(L.hip).normalize(), 0.06));   // over the front of the knee, just past the kneecap so it clears the thigh
        }); } : undefined,
        grips: e.handles ? (s) => s.hands.map((p, i) => ({ p, free: true, axis: V(0, 0, 1), apply: (a) => {
          const H = hs[i], d = a.clone().normalize(); H.h.position.copy(p); H.h.quaternion.setFromUnitVectors(V(0, 0, 1), d);
          const b = (e.bands || []).find((x) => x.hand === i), A = b ? V(...b.a) : p.clone().add(V(0, 1, 0));
          const toA = A.clone().sub(p); if (e.apexSide) toA.normalize().add(Array.isArray(e.apexSide) ? V(e.apexSide[0], e.apexSide[1], Math.sign(p.z) * (e.apexSide[2] || 0)) : V(0, 0, Math.sign(p.z) * e.apexSide));   // [x, y, out]: out is away from the midline on each side toA.addScaledVector(d, -toA.dot(d)).normalize();   // `apexSide`: the ring leans out to the outside of the arm
          // the band leaves from the outer end of the handle (toward its anchor), clear of the forearm
          const sgA = Math.min(Math.max(A.clone().sub(p).dot(d) / 0.05, -1), 1);   // which end faces the anchor, blended through the middle (a hard sign made it hop ends)
          H.apex = p.clone().addScaledVector(toA, e.apexLen ?? APEX).addScaledVector(d, sgA * (e.apexOut ?? HL * 0.9));
          [1, -1].forEach((sg, j) => { H.sEnds[j] = [p.clone().addScaledVector(d, sg * (HL - 0.004)), H.apex.clone()]; H.straps[j](...H.sEnds[j]); });
          H.ring.position.copy(H.apex); H.ring.quaternion.setFromUnitVectors(V(0, 1, 0), d);
          if (b) { const j = (e.bands || []).indexOf(b); ends[j] = [A, H.apex.clone()]; strips[j](A, H.apex); }
        } })) : undefined,
      };
    },
    // A carriage that rides with the body (hack squat sled): parts given in the torso's own frame, origin at the hip joint,
    // a = along the spine (toward the head), b = out from the back, z = to the right. `backPad` [a0, a1, width]: a pad placed
    // against this body's own back depth; `handles` [a, b, z] (right side, left mirrors z): what the hands hold.
    carriage(e) {
      const g = new Group(); equipRoot.add(g); g.matrixAutoUpdate = false;
      const C = COL();
      for (const b of e.boxes || []) { const bx = box(g, b[3], b[4], b[5], C[b[6]] || b[6] || padC); bx.position.set(b[0], b[1], b[2]); }
      for (const r of e.rods || []) rod(g, V(r[0], r[1], r[2]), V(r[3], r[4], r[5]), r[6] || 0.03, C[r[7]] || r[7] || frameC);
      if (e.backPad) {
        // the pad sits against the most prominent part of this body's back over its length (glutes or upper back), so no part sinks through
        const [a0, a1, w] = e.backPad, T = B.torsoW || [], mid = (a0 + a1) / 2; let bd = T.length ? 0 : 0.11;
        for (const r of T) if (r[0] >= a0 && r[0] <= a1) bd = Math.max(bd, r[3]);
        if (window.__dbgPad) console.log('backPad', bd, T.map((r) => r.map((x) => +x.toFixed(3))));
        const pad = box(g, a1 - a0, 0.07, w, padC); pad.position.set(mid, bd + 0.035 + (e.gap ?? 0.002), 0);
        rod(g, V(mid, bd + 0.07, 0), V(mid, bd + 0.16, 0), 0.04, frameC);
      }
      const H_ = (e.handles || null);
      const hs = H_ ? [0, 1].map(() => { const h = new Group(); equipRoot.add(h); rod(h, V(0, 0, -0.06), V(0, 0, 0.06), 0.016, steelC); return h; }) : null;
      const M_ = new Matrix4();
      let frameNow = null;
      // `tethers`: rods from a fixed point [x, y, z] (world) to a point [a, b, z] on the carriage (hip thrust machine's lap-pad arms)
      const teth = (e.tethers || []).map(() => dynRod(g.parent, e.tetherR || 0.026, e.tetherC || frameC));
      // `stack` {x, z, top, k}: a weight stack whose selected plates rise as the carriage rises (hip thrust belt: the hips lift
      // the belt, the cables lift the plates); the cable runs from a pulley at the top of the tower down to the top plate
      const stk = e.stack ? weightStack(g.parent, e.stack.x, e.stack.z, { w: 0.16, d: 0.26, n: 12, k: 5, ratio: e.stack.k ?? 1 }) : null, stkCab = e.stack ? dynRod(g.parent, 0.005, '#2f3440') : null;   // tetherR/tetherC: thin cables instead of arms
      return {
        update(s) {
          // the carriage's length along the spine follows this body's torso (shoulder pads sit on its own shoulders)
          M_.makeBasis(s.ax.clone().multiplyScalar((B.torso - 0.05) / 0.43), s.back, V(0, 0, 1)).setPosition(s.H); g.matrix.copy(M_); g.matrixWorldNeedsUpdate = true;
          frameNow = { H: s.H.clone(), ax: s.ax.clone(), back: s.back.clone() };
          (e.tethers || []).forEach((t, j) => teth[j](V(t[0], t[1], t[2]), V(t[3], t[4], t[5]).applyMatrix4(M_)));
          if (stk) { stk.track(s.H.y); stkCab(V(e.stack.x, e.stack.top, e.stack.z), stk.top()); }
          if (e.track) e.track(s);
        },
        grips: H_ ? () => [-1, 1].map((sd) => ({ p: frameNow.H.clone().addScaledVector(frameNow.ax, H_[0] * (B.torso - 0.05) / 0.43).addScaledVector(frameNow.back, H_[1]).add(V(0, 0, sd * H_[2])), free: true, axis: V(0, 0, 1), apply: (a) => { const i = sd > 0 ? 1 : 0, p = frameNow.H.clone().addScaledVector(frameNow.ax, H_[0] * (B.torso - 0.05) / 0.43).addScaledVector(frameNow.back, H_[1]).add(V(0, 0, sd * H_[2])); hs[i].position.copy(p); hs[i].quaternion.setFromUnitVectors(V(0, 0, 1), a.clone().normalize()); } })) : undefined,
      };
    },
    armPads(e) {
      // one rigid lever per arm, turning about a front-to-back axle through the shoulder: the angle comes from where the key puts
      // the hand; the pad, lever and handle are placed from that angle with this body's own arm lengths, and the hand grips the handle
      const g = new Group(); equipRoot.add(g);
      const pads = [0, 1].map(() => dynRod(g, 0.045, padC)), levers = [0, 1].map(() => dynRod(g, 0.026, frameC)), arms2 = [0, 1].map(() => dynRod(g, 0.022, frameC)), stubs = [0, 1].map(() => dynRod(g, 0.018, frameC));
      const hubs = [0, 1].map(() => { const d = disc(g, 0.06, 0.05, 0, frameC); d.rotation.set(0, 0, Math.PI / 2); return d; });
      const hs = [0, 1].map(() => { const h = new Group(); g.add(h); rod(h, V(0, 0, -0.06), V(0, 0, 0.06), 0.017, steelC); return h; });
      const stk = e.stack ? weightStack(g, e.stack.x, e.stack.z, { w: 0.18, d: 0.26, n: 12, k: 5 }) : null, stkCab = e.stack ? dynRod(g, 0.005, '#2f3440') : null;
      let a0 = null, F = [null, null];
      const X = V(1, 0, 0), OFF = 0.05 + 0.045;
      return {
        update(s) {
          if (!s.hands) return;
          F = s.hands.map((p, i) => {
            const sd = i ? 1 : -1;
            const S = s.Sh.clone().addScaledVector(s.ax, -0.05).addScaledVector(s.front, B.shFwd ?? 0.035).add(V(0, 0, sd * B.shoulderZ));
            const d = p.clone().sub(S); d.x = 0; const r = d.normalize(), n = r.clone().cross(X).normalize().multiplyScalar(sd);
            const Lu = B.upperArm, E = S.clone().addScaledVector(r, Lu), H = E.clone().addScaledVector(X, B.forearm + (B.gripR || 0.072) * 0.85);
            return { S, r, n, E, H, sd };
          });
          F.forEach((f, i) => {
            const p0 = f.S.clone().addScaledVector(f.r, 0.4 * B.upperArm).addScaledVector(f.n, OFF), p1 = f.S.clone().addScaledVector(f.r, 0.92 * B.upperArm).addScaledVector(f.n, OFF);
            pads[i](p0, p1);
            const hub = f.S.clone().addScaledVector(X, e.pivot[0]); hubs[i].position.copy(hub);
            levers[i](hub, hub.clone().addScaledVector(f.n, OFF).addScaledVector(f.r, 0.4 * B.upperArm));   // back of the lever: hub out to the pad's height
            arms2[i](hub.clone().addScaledVector(f.n, OFF).addScaledVector(f.r, 0.4 * B.upperArm), p0);
            // handle post: from the pad's elbow end forward beside the forearm to the bottom of the upright handle
            // handle post: from the pad's elbow end to the bottom of the upright handle, below the fist (clear of the thumb)
            stubs[i](p1, f.H.clone().addScaledVector(f.n, OFF).addScaledVector(X, -0.03)); hs[i].position.copy(f.H);   // ends beside the fist, outside the thumb
          });
          if (stk) { const ang = Math.atan2(F[1].r.z, -F[1].r.y); if (a0 === null) a0 = ang; stk.track(-Math.abs(ang - a0) * (e.stack.k || 0.3)); stkCab(V(e.stack.x, e.stack.top, e.stack.z), stk.top()); }
        },
        grips: (s) => F.map((f, i) => ({ p: f.H.clone(), free: true, axis: V(0, 0, 1), apply: (a) => hs[i].quaternion.setFromUnitVectors(V(0, 0, 1), a.clone().normalize()) })),
      };
    },
    // Seated calf raise: a pad resting on top of both knees on a lever that turns about a fixed axle `pivot` [x, y]; a loading horn
    // carries plates past the pad. The pad is placed on this body's own knees each frame (solved the same way as the legs), and the
    // handles at its ends are what the hands hold.
    kneeLever(e) {
      const g = new Group(); equipRoot.add(g);
      const PL = e.len || 0.16, PW = e.w || 0.42, PT = 0.07, HZ = PW / 2 + 0.045;
      const pad = new Group(); g.add(pad); box(pad, PL, PT, PW, padC);
      for (const sd of [-1, 1]) { rod(pad, V(-0.03, 0, sd * PW / 2), V(-0.03, 0, sd * HZ), 0.016, frameC); rod(pad, V(-0.09, 0, sd * HZ), V(0.09, 0, sd * HZ), 0.018, steelC); }
      const arms = [-1, 1].map(() => dynRod(g, 0.024, frameC)), horn = dynRod(g, 0.024, steelC);
      const hubs = [-1, 1].map((sd) => { const d = disc(g, 0.05, 0.05, 0, frameC); d.position.set(e.pivot[0], e.pivot[1], sd * (HZ + 0.05)); return d; });
      const pl = new Group(); g.add(pl); (e.plates || [0.225]).forEach((r, k) => disc(pl, r, 0.045, k * 0.05, plateC));
      const P = V(e.pivot[0], e.pivot[1], 0), G = e.grips;
      // `grips` {x, z, h}: an upright handle on top of the pad at each side, held palms in
      if (G) for (const sd of [-1, 1]) { rod(pad, V(G.x, PT / 2, sd * G.z), V(G.x, PT / 2 + G.h + 0.03, sd * G.z), 0.016, steelC); }
      let L0 = null, c = V(), dir = V(1, 0, 0);
      return {
        update(s) {
          const k = s.k, kn = [0, 1].map((i) => {
            const side = i ? 1 : -1, hip = V(s.H.x, s.H.y, (s.H.z || 0) + side * B.hipZ), an = s.ankles[i].clone(), d = an.clone().sub(hip), Lr = B.thigh + B.shin - 0.002;
            if (d.length() > Lr) an.copy(hip).addScaledVector(d.normalize(), Lr);
            return twoBone(hip, an, B.thigh, B.shin, k.kneePole ? sideVal(k.kneePole, i) : V(1, 0.1, 0), LEG_SOFT);
          });
          const m = kn[0].clone().add(kn[1]).multiplyScalar(0.5).setZ(0), tr = MB && MB.thighProf ? Math.max(MB.thighProf[4], MB.thighProf[5]) : 0.06;
          const want = m.clone().add(V(-(e.back ?? 0.05), tr + PT / 2 + (e.gap ?? 0.004), 0));
          const r = want.clone().sub(P); if (L0 === null) L0 = r.length();
          dir = r.normalize(); c = P.clone().addScaledVector(dir, L0);
          pad.position.copy(c); pad.rotation.z = 0;
          [-1, 1].forEach((sd, j) => arms[j](V(P.x, P.y, sd * (HZ + 0.05)), c.clone().add(V(0, 0, sd * (HZ + 0.05)))));

          const hEnd = c.clone().addScaledVector(dir.clone().setY(0).normalize(), e.horn || 0.42);
          horn(c.clone().add(V(PL / 2, 0, 0)), hEnd);
          pl.position.copy(hEnd).add(V(-0.06, 0, 0)); pl.quaternion.setFromUnitVectors(V(0, 0, 1), V(1, 0, 0));
        },
        grips: G ? () => [-1, 1].map((sd) => ({ p: c.clone().add(V(G.x, PT / 2 + G.h * 0.55, sd * G.z)), axis: V(0, -sd, 0) })) : undefined,
      };
    },
    // 45 degree plate-loaded leg press. The sled follows the feet; hands hold the seat handles.
    legPress45(e) {
      const g = new Group(); equipRoot.add(g);
      const R2 = Math.SQRT1_2, rail = V(R2, R2, 0), plateUp = V(-R2, R2, 0);
      const H0 = V(...(e.hip || [0, 0.55]), 0), beta = rad(e.backrest || 45);
      const AX = V(-Math.sin(beta), Math.cos(beta), 0), FRONT = V(Math.cos(beta), Math.sin(beta), 0);
      const back = new Group(); g.add(back); box(back, 0.07, 0.78, 0.42, padC);
      orient(back, FRONT, AX, H0.clone().addScaledVector(AX, 0.36).addScaledVector(FRONT, -0.135));
      const seat = new Group(); g.add(seat); box(seat, 0.4, 0.07, 0.42, padC);
      orient(seat, V(Math.cos(rad(18)), Math.sin(rad(18)), 0), V(-Math.sin(rad(18)), Math.cos(rad(18)), 0), H0.clone().add(V(0.06, -0.13, 0)));
      for (const z of [-0.3, 0.3]) {
        // Rails run parallel to the feet's path, 22 cm under the footplate surface.
        const off = (e.feetOffset ?? 0.1) + 0.22;
        const rA = H0.clone().addScaledVector(rail, 0.25).addScaledVector(plateUp, -off), rB = H0.clone().addScaledVector(rail, 1.55).addScaledVector(plateUp, -off);
        const backBase = H0.clone().addScaledVector(AX, 0.5).addScaledVector(FRONT, -0.17);
        rod(g, V(backBase.x - 0.1, 0.04, z), V(rB.x + 0.1, 0.04, z), 0.035, frameC);
        rod(g, V(H0.x + 0.02, 0.04, z), V(H0.x + 0.06, H0.y - 0.17, z), 0.03, frameC);
        rod(g, V(backBase.x, 0.04, z), V(backBase.x, backBase.y, z), 0.03, frameC);
        rod(g, rA, rB, 0.03, steelC);
        rod(g, V(rA.x, 0.04, z), rA, 0.03, frameC);
        rod(g, V(rB.x, 0.04, z), rB, 0.035, frameC);
      }
      {
        const backBase = H0.clone().addScaledVector(AX, 0.5).addScaledVector(FRONT, -0.17);
        const rB = H0.clone().addScaledVector(rail, 1.55).addScaledVector(plateUp, -((e.feetOffset ?? 0.1) + 0.22));
        rod(g, V(backBase.x - 0.1, 0.04, -0.3), V(backBase.x - 0.1, 0.04, 0.3), 0.035, frameC);
        rod(g, V(rB.x + 0.1, 0.04, -0.3), V(rB.x + 0.1, 0.04, 0.3), 0.035, frameC);
      }
      const sled = new Group(); g.add(sled);
      const plate = new Group(); sled.add(plate); box(plate, 0.035, 0.56, 0.62, '#9aa2ad');
      orient(plate, rail, plateUp, rail.clone().multiplyScalar(0.0175));
      for (const z of [-1, 1]) {
        const base = rail.clone().multiplyScalar(0.12).addScaledVector(plateUp, -0.12);
        rod(sled, base.clone().add(V(0, 0, z * 0.34)), base.clone().add(V(0, 0, z * 0.52)), 0.025, steelC);
        (e.plates || [0.225, 0.2]).forEach((r, i) => { const d = disc(sled, r, 0.045, 0, plateC); d.position.copy(base).add(V(0, 0, z * (0.39 + i * 0.055))); });
        const c0 = rail.clone().multiplyScalar(0.06).add(V(0, 0, z * 0.3));
        rod(sled, c0.clone().addScaledVector(plateUp, 0.22), c0.clone().addScaledVector(plateUp, -0.22), 0.022, frameC);
      }
      // `ballEdge` (calf press): slide the platform up so its lower edge sits under the balls of the feet, heels hanging off it
      if (e.ballEdge) sled.children.forEach((c) => c.position.addScaledVector(plateUp, e.ballEdge));
      const handle = H0.clone().add(V(0.02, -0.04, 0));
      for (const z of [-1, 1]) {
        rod(g, handle.clone().add(V(0, 0, z * 0.21)), handle.clone().add(V(0, 0, z * 0.37)), 0.016, steelC);
        rod(g, handle.clone().add(V(0, 0, z * 0.37)), V(H0.x + 0.06, H0.y - 0.25, z * 0.3), 0.018, frameC);
      }
      const w = e.handleWidth || 0.27;
      return {
        update(s) { sled.position.copy(s.ankles[0]).add(s.ankles[1]).multiplyScalar(0.5).setZ(0).addScaledVector(rail, 0.085 + (s.k.sled || 0)); /* `sled`: calf press, the platform rides on the balls of the feet */ },
        grips: () => [-1, 1].map((sd) => ({ p: handle.clone().add(V(0, 0, sd * w)), axis: V(0, 0, 1) })),
      };
    },
  };

  // ---------- Exercise playback ----------
  let EX = null, gripSrc = null;
  const prevElbow = [V(0, -1, -1), V(0, -1, 1)];
  const prevHinge = [V(0, 0, -1), V(0, 0, -1)], prevAxis = [V(0, 0, 1), V(0, 0, 1)];
  const prevBDir = [V(1, 0, 0), V(1, 0, 0)], prevEW = [0, 0];
  // Height of a raised platform the feet stand on (calf raise block), so the toes rest on its top.
  let _bt = null, _btEx = null;
  function blockTop() {
    if (_btEx !== EX) { _btEx = EX; _bt = 0; for (const e of EX?.equipment || []) if (e.type === 'parts') { for (const b of e.boxes || []) if (b[7] === 'block') _bt = Math.max(_bt, b[1] + b[4] / 2); if (e.footTop) _bt = Math.max(_bt, e.footTop); } }   // `footTop`: the feet rest on this part's top (decline push-up bench)
    return _bt;
  }
  // Seat settling: authored seat heights fit one body; a body whose hips or back sit higher above the joint floats over
  // the seat. At load, measure the gap between the lowest trunk skin (torso and upper thighs) and the equipment surface
  // straight below it over the rep, and lower the hips by it so the body rests on the pad (2 mm into the foam).
  let headC = null, headCMB = null, headV = null;
  let seatDrop = 0, trunkIdx = null, trunkMB = null, backDrop = null, backIdx = null, backMB = null, backFlex = null, flexAdd = 0;
  const _ray = new Raycaster(), _dn = V(0, -1, 0);
  let upMB = null, upIdx = [];
  function settleSeat() {
    seatDrop = 0; backDrop = null; backFlex = null; flexAdd = 0;
    if (!MB || !EX) return;
    if (EX.settle === 'floor' && EX.backFloor) {
      // (Alan 8 Dec) lying ab work: the back itself rests on the floor all rep. Per frame, lower the body until its lowest
      // back skin (torso, low back, shoulder blades, on the back half) just presses into the floor; hands and feet don't
      // count (they sit on the floor by their own targets), so the whole back never hovers.
      backDrop = null;
      if (backMB !== MB) { backMB = MB; backIdx = [];
        const si = MB.geo.attributes.skinIndex.array, P = MB.pos, R = MB.R;
        for (let i = 0; i < P.length / 3; i += 2) { const b = MB.names[si[i * 4]];
          if (/^(torso|lumbar|clav\d|shoulder\d|lat\d|mush)$/.test(b) && P[i * 3] < R.torso.x - 0.02) backIdx.push(i); } }
      // Upper back and glutes both down: where the upper back (above the lumbar pivot) hovers while the glutes touch, tuck the
      // pelvis a little more (extra flex) until both rest on the floor; then lower the body onto it.
      const v = V(), N = 24, tab = [], ftab = [], hS = MB.R.uarm1.y - MB.R.torso.y, yP = MB.R.torso.y + (EX.flexAt ?? 0.38) * hS;
      for (let j = 0; j <= N; j++) { let add = 0, lo = Infinity;
        for (let it = 0; it < 6; it++) {
          flexAdd = add; solve(j / N); scene.updateMatrixWorld(true); let up = Infinity, dn = Infinity;
          for (const i of backIdx) { const y = MB.mesh.getVertexPosition(i, v).applyMatrix4(MB.mesh.matrixWorld).y; if (MB.pos[i * 3 + 1] > yP) up = Math.min(up, y); else dn = Math.min(dn, y); }
          lo = Math.min(up, dn); const gap = up - dn;
          if (gap < 0.002 || !EX.keys.some((k) => k.flex != null)) break;
          add += Math.min(gap / 0.2, 0.15) * 180 / Math.PI;
        }
        ftab.push(add); tab.push((lo + (EX.backPress ?? 0.003)) / (B.scale || 1)); }
      flexAdd = 0; backDrop = tab; backFlex = ftab;
      return;
    }
    if (EX.settle === 'floor') {
      // lying on the floor (superman): set this body's lowest skin on the floor over the rep (thicker bodies rise, thinner ones sink)
      const v = V(); let lo = Infinity;
      for (const u of [0, 0.25, 0.5, 0.75, 1]) { solve(u); scene.updateMatrixWorld(true);   // quarter points too: a dead bug's glutes dip lowest at full reach
        for (let i = 0; i < MB.pos.length / 3; i += 4) lo = Math.min(lo, MB.mesh.getVertexPosition(i, v).applyMatrix4(MB.mesh.matrixWorld).y); }
      if (lo !== Infinity) seatDrop = (lo + 0.002) / (B.scale || 1);
      return;
    }
    if (EX.settle === 'knees') {
      // (11 Dec, Alan: "knees just need to touch floor") kneeling with the feet placed by their own targets: the knee's height came from
      // each body's leg lengths, so one body's knees hovered. The hips come down (or up) until the lowest knee skin rests on the floor.
      const v = V(), si = MB.geo.attributes.skinIndex.array, idx = [];
      for (let i = 0; i < MB.pos.length / 3; i += 2) if (/^(uleg|lleg)\d$/.test(MB.names[si[i * 4]])) idx.push(i);
      for (let it = 0; it < 4; it++) { let lo = Infinity;
        for (const u of [0, 0.5, 1]) { solve(u); scene.updateMatrixWorld(true); for (const i of idx) lo = Math.min(lo, MB.mesh.getVertexPosition(i, v).applyMatrix4(MB.mesh.matrixWorld).y); }
        if (lo === Infinity || Math.abs(lo + 0.002) < 0.001) break;
        seatDrop += (lo + 0.002) / (B.scale || 1); }
      return;
    }
    const seated = (EX.equipment || []).some((e) => (e.type === 'bench' && !e.stand) || e.type === 'legPress45' || e.seat);
    if (!seated || EX.keys.some((k) => k.anchor)) return;
    if (trunkMB !== MB) {
      trunkMB = MB; trunkIdx = [];
      const si = MB.geo.attributes.skinIndex.array, P = MB.pos, R = MB.R;
      for (let i = 0; i < P.length / 3; i += 2) {
        const b = MB.names[si[i * 4]];
        if (b === 'torso') { trunkIdx.push(i); continue; }
        const m = /^uleg(\d)$/.exec(b); if (!m) continue;
        const A = R[`uleg${m[1]}`], Bk = R[`lleg${m[1]}`], ab = Bk.clone().sub(A);
        if (V(P[i * 3], P[i * 3 + 1], P[i * 3 + 2]).sub(A).dot(ab) / ab.lengthSq() < 0.5) trunkIdx.push(i);
      }
    }
    const surf = []; equipRoot.traverse((o) => { if (o.isMesh && o.material.uniforms && o.material.uniforms.uColor) surf.push(o); });
    const v = V(); let gap = Infinity, gapUp = Infinity;
    // (11 Dec, Alan: "her back is floating an inch off bench") lying flat on the back, the glutes touched first on the female and
    // held her upper back off the pad. The upper back is measured separately so it can be brought down too (below).
    const lying = EX.keys.every((k) => k.torso != null && k.torso <= -80 && k.torso >= -100), hS = MB.R.uarm1.y - MB.R.torso.y, yUp = MB.R.torso.y + 0.45 * hS;
    for (const u of [0, 0.25, 0.5, 0.75, 1]) {
      solve(u); scene.updateMatrixWorld(true);
      const all = trunkIdx.map((i) => { const q = MB.mesh.getVertexPosition(i, v).applyMatrix4(MB.mesh.matrixWorld).clone(); return q; }).sort((a, b) => a.y - b.y);
      const pts = all.slice(0, 40); let ups = [];
      if (lying) { if (upMB !== MB) { upMB = MB; upIdx = []; const si = MB.geo.attributes.skinIndex.array, P = MB.pos;
          for (let i = 0; i < P.length / 3; i += 2) if (/^(torso|lumbar|clav\d|shoulder\d|lat\d|mush)$/.test(MB.names[si[i * 4]]) && P[i * 3] < MB.R.torso.x - 0.02 && P[i * 3 + 1] > yUp) upIdx.push(i); }
        ups = upIdx.map((i) => { const q = MB.mesh.getVertexPosition(i, v).applyMatrix4(MB.mesh.matrixWorld).clone(); q.up = true; return q; }).sort((a, b) => a.y - b.y).slice(0, 30); }
      for (const p of pts.concat(ups)) {
        _ray.set(V(p.x, p.y + 0.04, p.z), _dn); _ray.far = 0.3;
        const h = _ray.intersectObjects(surf, false).find((x) => x.face && x.face.normal.clone().transformDirection(x.object.matrixWorld).y > 0.8);
        if (h) { if (pts.includes(p)) gap = Math.min(gap, p.y - h.point.y); if (p.up) gapUp = Math.min(gapUp, p.y - h.point.y); }
      }
    }
    // the glutes may press up to 2 cm into the foam so the upper back rests on the pad
    if (lying && gap !== Infinity && gapUp !== Infinity && gapUp > gap + 0.005) { const g = Math.min(gapUp, gap + (EX.gluteSink ?? 0.014)); if (g > 0.004) { seatDrop = Math.min(g + 0.002, 0.05) / (B.scale || 1); return; } }
    // only settle a body that floats (never lift one), and never by more than 5 cm
    if (gap !== Infinity && gap > 0.004) seatDrop = Math.min(gap + 0.002, 0.05) / (B.scale || 1);
    // (9 Dec) an adjustable bench's seat sits a fixed distance under the hip joint, which fits the male; the female's glutes
    // and thighs reach further below her hip joint, so she sat 2.5 cm inside the seat with her thighs cut by its edges.
    // Her legs set where she sits (feet on the floor), so the seat comes down to meet her, as an adjustable seat would:
    // a seat more than 8 mm inside the body is lowered until the body rests 4 mm into the foam. The body doesn't move.
    else if (gap !== Infinity && gap < -0.008 && !window.__nolift) EQ.forEach((q) => q.fitSeat && q.fitSeat(Math.min(-gap - 0.004, 0.05)));
  }
  // Weight clearance (9 Dec): motions are authored against the solver's leg capsules, but the skinned thighs are thicker
  // (and the female's hips are wider under narrower shoulders), so a hanging dumbbell or bar sank up to 2.5 cm into the
  // legs. At load, per body: step through the rep, find how deep this body's own leg skin sits inside each hand-held weight,
  // and store a small sideways/forward offset per point in the rep that moves the weight (and the hand holding it) just
  // clear. Only switched on when the weight is more than 3 mm inside the leg somewhere in the rep, so exercises that were
  // already clear are untouched. Off for weights that ride on the hips, contact hands and racked bars.
  // Reach limit (9 Dec): hand and bar targets are authored on the male body and re-placed for each build. Where a target
  // ends up further from the shoulder than the arm is long, the forearm stretched to get there (the female at the hang on
  // deadlifts, shrugs and upright rows, up to 10%; both bodies at lockout on kickbacks and overhead rope work, 7%). At load,
  // per body: step through the rep, read how much each forearm is stretched, and store how far to pull that hand's target
  // (or the bar) back toward the shoulder at each point in the rep. Only switched on when a forearm is stretched more than
  // 5 mm somewhere; a target that pulling doesn't help (a fixed machine handle) is left alone.
  let rTab = null;
  // Shoulder rise (9 Dec): when the arm goes overhead the shoulder blade turns up and the collarbone lifts, so the shoulder
  // joint itself rises several centimetres toward the ear. The solver kept the joint where it sits with the arm hanging, so an
  // overhead arm pivoted about a point that was too low: the deltoid pinched and a V opened between the trapezius and the
  // arm. At load, per body and per side: read how far the upper arm is raised through the rep and store how far the joint
  // rises along the spine (nothing below 80 degrees, 4.5 cm with the arm straight up; the mesh adds its own 3 cm). The
  // hand, and whatever it holds, rises with it, so the elbow keeps its angle and a lockout stays locked out. Only for free
  // hands and free bars; hands on a fixed handle or bar, or planted on the floor, keep the old behaviour.
  let pinH = null;   /* hands held where they first land (equipment option `pinHands`) */
  let aSh = null; const gFree = [false, false], SH_IN = window.__ain ?? 0;   /* SH_IN: how far the joint moves toward the neck per metre it rises */
  const armElev = (i) => { const J = dbgJ[i]; if (!J) return 0; const d = V(...J.elbow).sub(V(...J.shoulder)).normalize(); return Math.acos(Math.max(-1, Math.min(1, -d.dot(V(...J.ax))))); };
  function buildShrug() {
    aSh = null;
    const AMT = window.__ash ?? 0.045;
    if (!EX || !AMT) return;
    if (EX.keys.some((k) => k.rel || k.contact || k.anchor || k.rack)) return;
    const bar = EQ.some((q) => q.freeBar && q.freeBar());
    const N = 24, tab = [0, 1].map(() => new Array(N + 1).fill(0));
    for (let j = 0; j <= N; j++) { solve(j / N); solve(j / N);
      [0, 1].forEach((i) => { if (!bar && !gFree[i]) return; const t = Math.min(Math.max((armElev(i) - 80 * Math.PI / 180) / (90 * Math.PI / 180), 0), 1); tab[i][j] = AMT * t * t * (3 - 2 * t); }); }
    if (bar) for (let j = 0; j <= N; j++) tab[0][j] = tab[1][j] = (tab[0][j] + tab[1][j]) / 2;   /* one bar: both shoulders rise together */
    if (tab.every((T) => T.every((v) => v < 0.002))) return;
    const blur = (T) => T.map((_, j) => (T[Math.max(j - 1, 0)] + 2 * T[j] + T[Math.min(j + 1, N)]) / 4);
    aSh = { bar, tab: tab.map(blur) };
  }
  const shrugOf = (k, i, u) => (k.shrug || 0) + (aSh ? _tabAt(aSh.tab[i], u) : 0);
  const armOver = (i) => { const J = dbgJ[i]; return J ? V(...J.elbow).distanceTo(V(...J.wrist)) - B.forearm : 0; };
  const _smooth = (T) => { const N = T.length - 1, D = T.map((_, j) => Math.max(T[Math.max(j - 1, 0)], T[j], T[Math.min(j + 1, N)]));
    return D.map((_, j) => Math.max((D[Math.max(j - 1, 0)] + 2 * D[j] + D[Math.min(j + 1, N)]) / 4, D[j] * 0.9)); };
  const _tabAt = (T, u) => { const N = T.length - 1, x = Math.min(Math.max(u, 0), 1) * N, j = Math.min(Math.floor(x), N - 1), f = x - j;
    return Math.max(_cr(T[Math.max(j - 1, 0)], T[j], T[j + 1], T[Math.min(j + 2, N)], f), 0); };
  function buildReach() {
    rTab = null;
    if (!EX || window.__noreach) return;
    if (EX.keys.some((k) => k.rel || k.contact || k.anchor || k.rack)) return;
    const bar = EQ.some((q) => q.freeBar && q.freeBar()), hands = !bar && EX.keys.some((k) => k.hand);
    if (!bar && !hands) return;
    const N = 24; let worst = 0;
    for (let j = 0; j <= N; j += 2) { solve(j / N); solve(j / N); worst = Math.max(worst, armOver(0), armOver(1)); }
    if (worst < 0.005) return;
    const tab = [0, 1].map(() => new Array(N + 1).fill(0)), dead = [false, false];
    rTab = { bar, tab };
    for (let j = 0; j <= N; j++) { let prev = [Infinity, Infinity];
      for (let it = 0; it < 6; it++) { solve(j / N); solve(j / N); let moved = false;
        const o = bar ? [Math.max(armOver(0), armOver(1)), 0] : [armOver(0), armOver(1)];
        o.forEach((d, i) => { if (dead[i] || (bar && i) || d < 0.001) return;
          if (it && d > prev[i] - 0.0003) { dead[i] = true; return; }   /* pulling the target didn't shorten the arm */
          prev[i] = d; if (tab[i][j] < 0.06) { tab[i][j] += d; moved = true; } });
        if (!moved) break; } }
    dead.forEach((x, i) => { if (x) tab[i].fill(0); });
    if (tab.every((T) => T.every((v) => v === 0))) { rTab = null; return; }
    rTab.tab = tab.map(_smooth);
  }
  let wClr = null, legIdx = null, legMB = null, legW = null;
  let legSide = null;
  function legSkinIdx() { if (legMB !== MB) { legMB = MB; legIdx = []; legSide = []; const si = MB.geo.attributes.skinIndex.array;
      for (let i = 0; i < MB.pos.length / 3; i += 2) { const nm = MB.names[si[i * 4]]; if (/^(uleg|lleg)\d$/.test(nm)) { legIdx.push(i); legSide.push(+nm.slice(-1)); } } } }
  function legSkin() {   /* this frame's leg skin, worked out once and shared by every weight part */
    if (!legW || legW.length !== legIdx.length * 3) legW = new Float32Array(legIdx.length * 3);
    for (let q = 0; q < legIdx.length; q++) { MB.mesh.getVertexPosition(legIdx[q], _wv).applyMatrix4(MB.mesh.matrixWorld); legW[q * 3] = _wv.x; legW[q * 3 + 1] = _wv.y; legW[q * 3 + 2] = _wv.z; }
  }
  const _wv = V(), _wl = V(), _wi = new Matrix4();
  function weightDepth(g, long, side) {   /* side 0/1: only that leg's skin */   // deepest leg-skin vertex inside this weight: [depth m, direction to move the weight (level)]
    let best = 0, dir = null;
    g.traverse((o) => {
      if (!o.isMesh || !o.visible) return; const t = o.geometry.type; if (t !== 'BoxGeometry' && t !== 'CylinderGeometry' && !(t === 'SphereGeometry' && o.userData.qaSphere)) return;
      const P = o.geometry.parameters, m = o.matrixWorld.elements, sx = Math.hypot(m[0], m[1], m[2]), sy = Math.hypot(m[4], m[5], m[6]), sz = Math.hypot(m[8], m[9], m[10]);
      _wi.copy(o.matrixWorld).invert();
      const c = V().setFromMatrixPosition(o.matrixWorld), R = (t === 'BoxGeometry' ? Math.hypot(P.width * sx, P.height * sy, P.depth * sz) / 2 : t === 'SphereGeometry' ? P.radius * sx : Math.hypot(Math.max(P.radiusTop, P.radiusBottom) * sx, P.height * sy / 2)) + 0.002;
      for (let q = 0; q < legIdx.length; q++) {
        const i = legIdx[q]; if (side != null && legSide[q] !== side) continue; _wv.set(legW[q * 3], legW[q * 3 + 1], legW[q * 3 + 2]);
        if (_wv.distanceToSquared(c) > R * R) continue;
        _wl.copy(_wv).applyMatrix4(_wi); let d, n;
        if (t === 'BoxGeometry') { const f = [(P.width / 2 - Math.abs(_wl.x)) * sx, (P.height / 2 - Math.abs(_wl.y)) * sy, (P.depth / 2 - Math.abs(_wl.z)) * sz];
          d = Math.min(...f); const a = f.indexOf(d); n = V().setComponent(a, Math.sign(_wl.getComponent(a)) || 1); }
        else if (t === 'SphereGeometry') { d = (P.radius - _wl.length()) * sx; n = _wl.clone().normalize(); }
        else { const r = Math.max(P.radiusTop, P.radiusBottom), fr = (r - Math.hypot(_wl.x, _wl.z)) * sx, fy = (P.height / 2 - Math.abs(_wl.y)) * sy;
          d = Math.min(fr, fy); n = fr < fy ? V(_wl.x, 0, _wl.z).normalize() : V(0, Math.sign(_wl.y) || 1, 0); }
        if (d > best) { best = d; const nm = MB.names[MB.geo.attributes.skinIndex.array[i * 4]], sd = nm.slice(-1);
          /* push level, straight away from the leg bone the skin belongs to (the nearest face can point through the leg) */
          const a = V().setFromMatrixPosition(MB.bones[MB.idx[nm]].matrixWorld), b = V().setFromMatrixPosition(MB.bones[MB.idx[(nm[0] === 'u' ? 'lleg' : 'foot') + sd]].matrixWorld);
          const ab = b.clone().sub(a), tt = Math.min(Math.max(c.clone().sub(a).dot(ab) / ab.lengthSq(), 0), 1);
          dir = (long ? c.clone().setZ(_wv.z) : c.clone()).sub(a.addScaledVector(ab, tt)); if (long) dir.z = 0; }   /* a bar only moves forward or back, measured where it crosses the leg */
      }
    });
    if (dir) { dir.y = 0; if (dir.length() < 0.005) dir = null; else dir.normalize(); }
    return [best / (B.scale || 1), dir];
  }
  function clearWeights() {
    wClr = null;
    if (!MB || !EX || window.__noclr) return;
    if (EX.keys.some((k) => k.rel || k.contact || k.anchor || k.rack || k.keepZ)) return;
    const W = []; EQ.forEach((q) => { if (q.clr) W.push(...q.clr()); });
    if (!W.length) return;
    legSkinIdx();
    const N = EX.loop ? 48 : 24, tab = W.map(() => Array.from({ length: N + 1 }, () => V())); let worst = 0;   /* loops pack two or more strokes into the cycle */
    /* quick look first (9 points): most exercises are clear and stop here */
    for (let j = 0; j <= N; j += 3) { solve(j / N); scene.updateMatrixWorld(true); legSkin(); W.forEach((w) => { worst = Math.max(worst, weightDepth(w.g, w.bar)[0]); }); }
    if (worst < 0.003) return;
    wClr = { W, tab, N };
    for (let j = 0; j <= N; j++) for (let it = 0; it < 10; it++) {
      solve(j / N); solve(j / N); scene.updateMatrixWorld(true); legSkin(); let moved = false;   /* two passes: the arm solve eases toward its answer */
      W.forEach((w, q) => { const [d, dir] = weightDepth(w.g, w.bar);
        if (d > 0.002 && dir && tab[q][j].length() < 0.09) { tab[q][j].addScaledVector(dir, d - 0.001); moved = true; } });   /* rests against the leg (up to 2 mm into the skin), no gap */
      if (!moved) break;
    }
    // never less than a neighbouring point needs, then smoothed, so the weight eases out and back instead of twitching
    wClr.tab = tab.map((T) => { const D = T.map((_, j) => [T[Math.max(j - 1, 0)], T[j], T[Math.min(j + 1, N)]].reduce((a, b) => (b.lengthSq() > a.lengthSq() ? b : a)).clone());
      const S = D.map((_, j) => D[Math.max(j - 1, 0)].clone().addScaledVector(D[j], 2).add(D[Math.min(j + 1, N)]).multiplyScalar(0.25));
      return S.map((v, j) => (v.lengthSq() > D[j].lengthSq() * 0.81 ? v : D[j].clone().multiplyScalar(0.9).lerp(v, 0.5))); });
  }
  const _cr = (p0, p1, p2, p3, t) => 0.5 * (2 * p1 + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (-p0 + 3 * p1 - 3 * p2 + p3) * t * t * t);
  function wClrAt(q, u) {
    const T = wClr.tab[q], N = wClr.N, x = Math.min(Math.max(u, 0), 1) * N, j = Math.min(Math.floor(x), N - 1), f = x - j;
    const a = T[Math.max(j - 1, 0)], b = T[j], c = T[j + 1], d = T[Math.min(j + 2, N)];
    return V(_cr(a.x, b.x, c.x, d.x, f), 0, _cr(a.z, b.z, c.z, d.z, f));
  }
  function load(ex, muscles) {
    EX = ex;
    const pri = new Set(muscles?.primary || []), sec = new Set(muscles?.secondary || []);
    // `muscles.sub` (the exercises table's sub_muscles): when it names delt heads, "shoulders" lights only those heads.
    // rear-delts -> the rear delt region; front-delts and side-delts -> the front and side of the cap (one region).
    { const sub = new Set(muscles?.sub || []), rear = sub.has('rear-delts'), fs = sub.has('front-delts') || sub.has('side-delts');
      if (rear || fs) for (const set of [pri, sec]) if (set.has('shoulders')) { set.delete('shoulders'); if (rear) set.add('rear delts'); if (fs) set.add('front delts'); } }
    muscleOf = (m) => (pri.has(m) ? 1 : sec.has(m) ? 0.5 : 0);
    if (typeof window !== 'undefined' && window.__mus) muscleOf = (m) => window.__mus[m] || 0;   /* debug: light any muscles, e.g. __mus = { adductors: 1, obliques: 0.5 } */
    buildBody();
    equipRoot.clear();
    EQ = (ex.equipment || []).map((e) => EQUIPMENT[e.type](e));
    EQ.forEach((q) => q.init && q.init());
    gripSrc = EQ.find((q) => q.grips) || null;
    // one quiet pass through the rep (from the contracted end) so moving parts like weight stacks know their range
    seatDrop = 0; wClr = null; rTab = null; aSh = null; pinH = null;
    for (let j = 0; j <= 24; j++) solve(j / 24);
    settleSeat();
    buildShrug();
    buildReach();
    clearWeights();
    if (!window.__nofit) EQ.forEach((q) => q.fitBody && q.fitBody());
    const T = ex.tempo || [1.6, 0.3, 1.2, 0.6];
    cycle = T.reduce((a, b) => a + b, 0);
    target.set(...(ex.cam || [0, 0.8, 0]));
  }
  function setBuild(name, muscles) { B = BODIES[name]; world.scale.setScalar(B.scale); if (EX) load(EX, muscles); }

  // Interpolate the key poses at progress u (0 = first key, 1 = last key).
  function sample(u) {
    const K = EX.keys;
    let i = 0; while (i < K.length - 2 && u > K[i + 1].t) i++;
    const a = K[i], b = K[Math.min(i + 1, K.length - 1)];
    const f = b.t > a.t ? Math.min(Math.max((u - a.t) / (b.t - a.t), 0), 1) : 0;
    // Smooth (Catmull-Rom) between keys so paths like a curl's arc stay round, not segmented.
    // looping motions wrap round, so the curve keeps its speed through the first/last key instead of stopping there
    // `walk`: a looping motion that travels (walking lunge): it restarts from the first pose, so the curve doesn't wrap round
    const wrap = EX.loop && !EX.walk;
    const k0 = wrap && i === 0 ? K[K.length - 2] : K[Math.max(i - 1, 0)], k3 = wrap && i + 2 > K.length - 1 ? K[1] : K[Math.min(i + 2, K.length - 1)];
    const cr = (p0, p1, p2, p3, t) => 0.5 * (2 * p1 + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (-p0 + 3 * p1 - 3 * p2 + p3) * t * t * t);
    const mix = (k, d) => {
      const va = a[k] ?? d, vb = b[k] ?? va;
      if (typeof va === 'number') { const v0 = k0[k] ?? va, v3 = k3[k] ?? vb; return cr(v0, va, vb, v3, f); }
      if (Array.isArray(va)) { const v0 = k0[k] ?? va, v3 = k3[k] ?? vb; return va.map((x, j) => cr(v0[j], x, vb[j], v3[j], f)); }
      if (va && typeof va === 'object') {
        // per-side values ({l, r}): smooth like the rest, so a stepping foot doesn't change speed abruptly at a key
        const sd = (q) => { const v0 = (k0[k] && k0[k][q]) || va[q], v3 = (k3[k] && k3[k][q]) || vb[q]; return va[q].map((x, j) => cr(v0[j], x, vb[q][j], v3[j], f)); };
        return { l: sd('l'), r: sd('r') };
      }
      return va;
    };
    const mix2 = (va, vb) => va.map((x, j) => lerp(x, vb[j], f));
    return {
      hip: mix('hip', [0, 0.95]), torso: mix('torso', 0), roll: mix('roll', 0), flex: mix('flex', 0),
      ankle: mix('ankle', [0, 0.085, 0.15]), foot: mix('foot', 0),
      hand: mix('hand', null), bar: mix('bar', null), shrug: mix('shrug', 0), barR: a.barR, armRef: a.armRef, air: mix('air', null), railX: a.railX, bellR: a.bellR, bellTouch: a.bellTouch,
      kneePole: mix('kneePole', null), toeOut: mix('toeOut', 0), elbow: mix('elbow', [1, 0.3, 0.3]), wristAng: a.wristAng != null ? mix('wristAng', null) : null, foreVert: mix('foreVert', 0), rack: mix('rack', 0), toeAim: a.toeAim ?? null,
      rel: a.rel, relax: a.relax, axisPull: a.axisPull, pw: a.pw != null ? mix('pw', 0) : null, sled: a.sled != null ? mix('sled', 0) : null, head: mix('head', [0, 0]), wristExt: mix('wristExt', 0), wristPin: a.wristPin, handKnee: a.handKnee, gripRoll: mix('gripRoll', 0), elbowW: mix('elbowW', 0), grip: a.grip || 'pro', neuRef: a.neuRef, handAxis: a.handAxis ? ((h) => [h, h])(mix('handAxis', null)) : null,
      // batch 2: flat palms on a surface [palm-facing xyz, fingers xyz] (right side; left mirrors z),
      // contact hands keep their authored height, legs by angle [thigh deg from straight down toward the
      // front, knee flex deg], a prop dumbbell position, and which point other bodies are anchored to.
      flat: mix('flat', null), handHead: a.handHead ? mix('handHead', null) : null, contact: a.contact, fkSide: a.fkSide, line: a.line, lineY: a.lineY, freeLeg: a.freeLeg, pivot: a.pivot, plant: a.plant, ballPin: a.ballPin, toePivot: a.toePivot || b.toePivot, thumbC: a.thumbC, thumbZ: a.thumbZ, fist: a.fist, cup: a.cup, bulk: a.bulk, fill: a.fill, kb: a.kb ? mix('kb', null) : null, kbTurn: a.kbTurn ? mix('kbTurn', null) : null, kbSide: a.kbSide, kbLoose: a.kbLoose, kbAt: a.kbAt, kbShift: a.kbShift ? mix('kbShift', null) : null, cupT: a.cupT, cupF: a.cupF, keepZ: a.keepZ, fk: mix('fk', null), bell: mix('bell', null), bellRel: mix('bellRel', null), bellAxis: mix('bellAxis', null), anchor: a.anchor, deltFade: a.deltFade, heelFloor: a.heelFloor, heelY: a.heelY, heelX: a.heelX,
    };
  }
  // per body, per side: ankle -> toe-joint offset in the foot frame [along, normal, lateral], read from posed bones
  const ballOffCache = new Map(), lastFoot = [{}, {}];
  let rackNow = false;   // this frame holds a barbell in the front rack (QA checks those wrists against the rack limit)
  function measureBallOff() {
    if (!MB || !MB.bones || !MB.idx) return; const c = ballOffCache.get(MB) || [null, null];
    // re-measured every frame (bones from the previous frame); a reading taken across an exercise or body switch is
    // nonsense, so only a plausible foot is kept
    [0, 1].forEach((i) => { if (!lastFoot[i].ankle) return; const tb = MB.bones[MB.idx[`toe${i}`]]; if (!tb) return;
      const d = V().setFromMatrixPosition(tb.matrixWorld).sub(lastFoot[i].ankle), F = lastFoot[i], o = [d.dot(F.fDir), d.dot(F.fN), d.dot(F.lat)];
      if (o[0] > 0.08 && o[0] < 0.2 && Math.abs(o[1]) < 0.12 && Math.abs(o[2]) < 0.06) c[i] = o; });
    ballOffCache.set(MB, c);
    if (typeof window !== 'undefined' && window.__boDebug) { const tb = MB.bones[MB.idx.toe0]; if (tb && lastFoot[0].ankle) { const d = V().setFromMatrixPosition(tb.matrixWorld).sub(lastFoot[0].ankle), F = lastFoot[0];
      (window.__boLog = window.__boLog || []).push([d.dot(F.fDir), d.dot(F.fN), d.dot(F.lat)].map((x) => +x.toFixed(3))); } }
  }
  const sideVal = (v, i) => {
    if (v && !Array.isArray(v)) return V(...(i === 0 ? v.l : v.r));
    const s = i === 0 ? -1 : 1; return V(v[0], v[1], v[2] * s);
  };

  // Keep the elbow (and the upper arm leading to it) outside the torso: if it would sink in, swing it
  // outward around the shoulder-to-wrist line until it clears. Hand positions never change.
  function clearElbow(E, S, W, H, ax, front, lat) {
    const T = B.torsoW; if (!T || window.__noclr) return E;
    const inside = (P) => {
      const r = P.clone().sub(H), h = r.dot(ax);
      let i = 0; while (i < T.length - 2 && h > T[i + 1][0]) i++;
      const a = T[i], b = T[i + 1], f = Math.min(Math.max((h - a[0]) / (b[0] - a[0]), 0), 1);
      if (h < T[0][0] - 0.05 || h > T[T.length - 1][0] + 0.02) return -1;
      const hw = a[1] + (b[1] - a[1]) * f, fr = a[2] + (b[2] - a[2]) * f, bk = a[3] + (b[3] - a[3]) * f;
      const c = (fr - bk) / 2, dpt = (fr + bk) / 2, R = 0.04;
      const l = r.dot(lat), q = r.dot(front) - c;
      // boxy cross-section (superellipse): a torso's back and sides are flatter than an ellipse
      return 1 - Math.hypot(l / (hw + R), q / (dpt + R));   // > 0 means inside
    };
    const hit = (e) => inside(e);
    if (hit(E) <= 0) return E;
    // Push the elbow straight out to the side by the depth it sinks in, then re-solve the arm toward that
    // point (smooth: the push grows and shrinks with the overlap, no searching or flipping).
    const pen = hit(E);
    const tgt = E.clone().addScaledVector(lat, pen * 0.22 + 0.01 * Math.min(pen / 0.05, 1));   // continuous at first contact (the old fixed 1 cm step made the elbow flicker)
    const mid = S.clone().lerp(W, 0.5);
    return twoBone(S, W, B.upperArm, B.forearm, tgt.sub(mid), ARM_SOFT);
  }

  function solve(u) {
    measureBallOff();
    const k = sample(u);
    if (flexAdd) k.flex = (k.flex || 0) + flexAdd;
    else if (backFlex) { const N = backFlex.length - 1, x = Math.min(Math.max(u, 0), 1) * N, j = Math.min(Math.floor(x), N - 1), f = x - j; k.flex = (k.flex || 0) + backFlex[j] + (backFlex[j + 1] - backFlex[j]) * f; }
    const JM = { legs: [], arms: [] };
    // Straight body pivoting on the toes (pushups, plank): each body gets its own angle off the floor, so its
    // shoulders sit as high as its own arms reach (authored on the male; arm lengths differ per body).
    let authAxF = null;
    if (k.line && B !== AUTHOR) {
      // `pivot`: the body pivots on the knees instead of the toes (knee pushups)
      const A = k.pivot || (Array.isArray(k.ankle) ? k.ankle : [(k.ankle.l[0] + k.ankle.r[0]) / 2, (k.ankle.l[1] + k.ankle.r[1]) / 2]), L0 = rad(90 - k.torso)   /* per-side ankles allowed in a plank (feet that shuffle sideways): pivot about their midpoint */, d0 = Math.hypot(k.hip[0] - A[0], k.hip[1] - A[1]);
      authAxF = { hip: V(k.hip[0], k.hip[1], 0), phi: rad(k.torso) };
      const legR = k.pivot ? B.thigh / AUTHOR.thigh : (B.thigh + B.shin) / (AUTHOR.thigh + AUTHOR.shin), armR = (B.upperArm + B.forearm) / (AUTHOR.upperArm + AUTHOR.forearm);
      const shY = (b, L, d) => A[1] + (d + b.torso - 0.05) * Math.sin(L) - (b.shFwd ?? 0.035) * Math.cos(L);
      const handY = k.lineY ?? sideVal(k.hand, 1).y, target = handY + (shY(AUTHOR, L0, d0) - handY) * armR, d = d0 * legR;
      let lo = -rad(40), hi = rad(60);   // negative: feet higher than the hands (decline push-up)
      for (let it = 0; it < 40; it++) { const m = (lo + hi) / 2; if (shY(B, m, d) < target) lo = m; else hi = m; }
      const L = (lo + hi) / 2;
      k.torso = 90 - (L * 180) / Math.PI; k.hip = [A[0] + Math.cos(L) * d, A[1] + Math.sin(L) * d, k.hip[2] || 0];   /* keeps a sideways hip offset (plyo push-up crossing a bell); it used to be dropped here, so the plank never left the centre line */
      // kneeling (pivot on the knees): the thigh turns with the body, and the shin keeps its angle to the floor
      if (k.pivot && k.fk) { const dd = ((L - L0) * 180) / Math.PI; k.fk = [k.fk[0] + dd, k.fk[1] + dd]; }
    }
    const phi = rad(k.torso);
    let ax = V(Math.sin(phi), Math.cos(phi), 0), back = V(-Math.cos(phi), Math.sin(phi), 0), front = back.clone().negate();
    const H = V(k.hip[0], k.hip[1], k.hip[2] || 0);
    const Hauth = H.clone();   // hip as authored (on the author body), before any per-body adjustment
    // A bell standing on a fixed line (equipment `restZ`) with the body crossing over it from side to side (plyo push-up): hand
    // targets are re-fitted to each body's shoulder width and arm length, so a narrower body's hand came down beside the handle
    // (Alan 10 Dec: the female's fist sat 6 cm off it). Slide that body sideways until the hand nearer the line lands where it
    // was authored. The correction fades out as the body passes over the line, where it would change sign.
    { const rq = (EX.equipment || []).find((q) => q.restZ != null);
      if (rq && B !== AUTHOR && k.hand && k.anchor !== 'hands' && Math.abs(H.z) > 1e-6) {
        const sd = H.z < 0 ? 1 : -1, pz = sideVal(k.hand, sd > 0 ? 1 : 0).z, ratio = (B.upperArm + B.forearm + (B.gripR || 0.072)) / (AUTHOR.upperArm + AUTHOR.forearm + 0.072);
        const rz = sd * B.shoulderZ + (pz - sd * AUTHOR.shoulderZ) * ratio /* hand targets are sideways distances from the hips */, w = Math.min(1, Math.abs(H.z) / 0.12);
        H.z += (pz - rz) * w * w * (3 - 2 * w); } }
    // Standing and hinging motions are authored on the male legs. On a shorter-legged build, pull the hips
    // toward the feet in proportion so the knees keep the same bend instead of locking straight.
    // (Seated and lying exercises keep the hips where the bench or machine puts them.)
    const seated = (EX.equipment || []).some((e) => (e.type === 'bench' && !e.stand) || e.type === 'legPress45' || e.seat);
    // seated or lying: this body sits down onto the seat or bench under it (measured at load by settleSeat)
    if (((seated && !k.anchor) || EX.settle === 'floor' || EX.settle === 'knees') && seatDrop) H.y -= seatDrop;
    // Feet flat on the floor: put the ankle joint at this body's ankle height (sole on the floor).
    // Per-side ankles ({l, r}) for split stances: the lower foot is the one standing on the floor.
    const split = !Array.isArray(k.ankle);
    // `plant`: the foot that stays on the floor through a stepping move (lunges), so the reference never switches
    // feet mid-rep; the floor correction then fades out smoothly for a foot lifting off or rising onto its toes.
    // `pw` (0 = left foot, 1 = right): which foot other bodies are scaled toward, blended smoothly (walking lunge: the weight moves
    // from the back foot to the front one while both are down, so the reference foot can't switch in one frame)
    // `ballPin` {l|r: [x, y, z]}: hold this foot's ball (the toe joint) at x, z while the heel rises or drops, on every
    // body: the ankle is placed from this body's own ankle-to-ball offset (measured once from its posed bones), before the
    // hips are fitted to the feet, so a longer foot doesn't get pulled back in by the reach limits and slide the ball.
    // symmetric feet (push-ups, planks): `ballPin` [x, y, z] pins both balls the same way (z mirrored)
    if (k.ballPin && !split && Array.isArray(k.ballPin)) {
      const c = ballOffCache.get(MB) || [null, null], o = c[1] || c[0] || [0.135, -0.065, 0], bp = k.ballPin;
      const fa = rad(Array.isArray(k.foot) ? k.foot[1] : k.foot || 0), to = rad(Array.isArray(k.toeOut) ? k.toeOut[1] : k.toeOut || 0);
      const fD = [Math.cos(fa) * Math.cos(to), Math.sin(fa), Math.cos(fa) * Math.sin(to)], fNn = [-Math.sin(fa) * Math.cos(to), Math.cos(fa), -Math.sin(fa) * Math.sin(to)];
      const by = (B.ankleH ?? 0.085) + o[1] + (bp[1] || 0);
      k.ankle = [bp[0] - (fD[0] * o[0] + fNn[0] * o[1]), by - (fD[1] * o[0] + fNn[1] * o[1]), Math.abs(bp[2] - (fD[2] * o[0] + fNn[2] * o[1] + o[2]))];
    }
    if (k.ballPin && split) {
      const c = ballOffCache.get(MB) || [null, null], an = { l: k.ankle.l.slice(), r: k.ankle.r.slice() };
      [0, 1].forEach((i) => { const sd = 'lr'[i], bp = k.ballPin[sd]; if (!bp) return;
        const side = i ? 1 : -1, fa = rad(Array.isArray(k.foot) ? k.foot[i] : k.foot || 0), to = rad(Array.isArray(k.toeOut) ? k.toeOut[i] : k.toeOut || 0);
        const fD = [Math.cos(fa) * Math.cos(to), Math.sin(fa), side * Math.cos(fa) * Math.sin(to)], fNn = [-Math.sin(fa) * Math.cos(to), Math.cos(fa), -side * Math.sin(fa) * Math.sin(to)];
        const o = c[i] || [0.135, -0.065, 0];
        an[sd][0] = bp[0] - (fD[0] * o[0] + fNn[0] * o[1]); an[sd][2] = bp[2] - (fD[2] * o[0] + fNn[2] * o[1] + side * o[2]);
        // height: the ball stays at the height it has with this body's foot flat on the floor (plus bp[1] if lifted)
        const by = (B.ankleH ?? 0.085) + o[1] + (bp[1] || 0); an[sd][1] = by - (fD[1] * o[0] + fNn[1] * o[1]); });
      if (typeof window !== 'undefined' && window.__boDebug) (window.__pinLog = window.__pinLog || []).push([k.ankle.l.map((x) => +x.toFixed(3)), an.l.map((x) => +x.toFixed(3)), (ballOffCache.get(MB) || [])[0]]);
      k.ankle = an;
    }
    // `toePivot` [along, below] (push press, Alan 9 Dec): the key lifts the heel by turning the foot about its toe joint, written
    // for a foot whose ankle sits `along` behind and `below` above that joint. Each body's own foot is a different length, so the
    // ankle is moved to where this body's foot keeps the same joint on the floor (a shorter foot's toes would hang in the air).
    let toeDone = false;
    if (k.toePivot && !split && k.foot) {
      const fa = rad(k.foot), to = rad(k.toeOut || 0), own = B === BODIES.male ? [0.143, 0.047] : [0.12, 0.046], da = own[0] - k.toePivot[0], db = own[1] - k.toePivot[1];
      const al = da * (1 - Math.cos(fa)) - db * Math.sin(fa);
      // plus this body's ankle height, added here for every heel-up frame (the flat-foot rule below is skipped for them: it
      // only works within 10 mm of flat and would let go with a 3 mm step)
      const y0 = k.ankle[1] - da * Math.sin(fa) - db * (1 - Math.cos(fa)), aH = B.ankleH != null ? B.ankleH - 0.085 : 0, dy = y0 + aH - k.ankle[1];
      k.ankle = [k.ankle[0] + al * Math.cos(to), y0 + aH, k.ankle[2] + al * Math.sin(to)];
      toeDone = true;
      H.y += dy;   // the body rides on the feet: a straight leg would otherwise carry the foot up with the hips
    }
    const floorAnk = split ? (k.pw != null ? [0, 1, 2].map((q) => lerp(k.ankle.l[q], k.ankle.r[q], Math.min(Math.max(k.pw, 0), 1))) : k.plant ? k.ankle[k.plant] : k.ankle.l[1] <= k.ankle.r[1] ? k.ankle.l : k.ankle.r) : k.ankle;
    const ankleShift = !toeDone && B.ankleH != null && (k.plant || Math.abs(floorAnk[1] - 0.085) < 0.01) ? B.ankleH - 0.085 : 0;
    if (ankleShift && k.plant) {
      const sh_ = (a) => [a[0], a[1] + ankleShift * Math.min(Math.max(1 - (a[1] - 0.085) / 0.12, 0), 1), a[2]];
      k.ankle = { l: sh_(k.ankle.l), r: sh_(k.ankle.r) };
    } else if (ankleShift) {
      const sh_ = (a) => (Math.abs(a[1] - 0.085) < 0.01 ? [a[0], a[1] + ankleShift, a[2]] : a);
      k.ankle = split ? { l: sh_(k.ankle.l), r: sh_(k.ankle.r) } : sh_(k.ankle);
    }
    if (B !== AUTHOR && !seated && k.anchor !== 'shoulder' && k.anchor !== 'hands' && !k.line) {
      const MB = AUTHOR, ratio = (B.thigh + B.shin) / (MB.thigh + MB.shin);
      const A = V(floorAnk[0], floorAnk[1], 0);
      H.x = A.x + (H.x - A.x) * ratio; H.y = A.y + (H.y - A.y) * ratio + ankleShift;
    }
    // Split stance on a shorter body: if a foot is out of the leg's reach, sit the hips down until both feet
    // reach (rather than stretching the shin to the foot or sliding the planted foot).
    if (split && !seated && !k.anchor && !k.line && !k.fk) {
      // soft minimum (no kink as a leg reaches straight) and a little short of full length so the knee keeps a soft bend
      const L = B.thigh + B.shin - 0.012, kS = 0.012, smin = (x, y) => Math.min(x, y) - kS * Math.log(1 + Math.exp(-Math.abs(x - y) / kS));
      for (const [a, sd] of [[k.ankle.l, -1], [k.ankle.r, 1]]) {
        // `freeLeg` 'l' | 'r' (pistol squat): that leg is held out in the air, so a shorter body does not sit down to reach its
        // foot; the foot comes in along the same line to where the leg is just straight
        if (k.freeLeg === (sd < 0 ? 'l' : 'r')) { const hj = V(H.x, H.y, H.z + sd * B.hipZ), d = V(a[0], a[1], a[2]).sub(hj), len = d.length(); d.multiplyScalar(smin(len, L) / len).add(hj); a[0] = d.x; a[1] = d.y; a[2] = d.z; continue; }
        const dx = a[0] - H.x, dz = a[2] - H.z - sd * B.hipZ, h2 = L * L - dx * dx - dz * dz;
        if (h2 > 0) H.y = smin(H.y, a[1] + Math.sqrt(h2));
      }
    }
    // Anchored at the shoulders (hip thrust: upper back on the bench edge): other bodies keep the authored
    // shoulder position and hang their own torso length below it.
    if (B !== AUTHOR && k.anchor === 'shoulder') {
      const sh0 = (b) => ax.clone().multiplyScalar(b.torso - 0.05).addScaledVector(front, b.shFwd ?? 0.035);
      H.copy(Hauth).add(sh0(AUTHOR)).sub(sh0(B));
    }
        // (after the shoulder anchor, which re-places the hips from the authored ones)
    if (backDrop) { const N = backDrop.length - 1, x = Math.min(Math.max(u, 0), 1) * N, j = Math.min(Math.floor(x), N - 1), f = x - j; H.y -= backDrop[j] + (backDrop[j + 1] - backDrop[j]) * f; }
    if (B !== AUTHOR && k.anchor === 'hands') {
      const MB = AUTHOR, armR = (B.upperArm + B.forearm + (B.gripR || 0.072)) / (MB.upperArm + MB.forearm + 0.072), legR = (B.thigh + B.shin) / (MB.thigh + MB.shin);
      const g0 = k.bar ? V(k.bar[0], k.bar[1], 0) : V(k.hand[0], k.hand[1], 0);
      const shOf = (b, h) => h.clone().addScaledVector(ax, b.torso - 0.05).addScaledVector(front, b.shFwd ?? 0.035);
      const sh1 = g0.clone().add(shOf(MB, Hauth).sub(g0).multiplyScalar(armR));
      // `foreVert` (0..1): put this body's shoulder at the height where its elbow sits straight above the wrist (dips: forearms
      // vertical at the bottom). Scaling from the hands by whole-arm length kept the author's upper-arm to forearm split,
      // which tipped a differently built body's forearms off vertical.
      if (k.foreVert) {
        const hz = k.hand ? Math.abs(sideVal(k.hand, 1).z) : 0.25, dz = hz - B.shoulderZ, Lu = Math.sqrt(Math.max(B.upperArm ** 2 - dz * dz, 1e-6));
        const E = g0.clone().add(V(0, B.forearm + (B.gripR || 0.072) * 0.9, 0)), dx = sh1.x - E.x;
        const yT = E.y - Math.sqrt(Math.max(Lu * Lu - dx * dx, 0));
        sh1.y += (yT - sh1.y) * Math.min(Math.max(k.foreVert, 0), 1);
      }
      H.copy(sh1).sub(shOf(B, V(0, 0, 0)));
      const mv = (a) => { const r = V(a[0], a[1], 0).sub(Hauth).multiplyScalar(legR).add(H); return [r.x, r.y, a[2]]; };
      k.ankle = split ? { l: mv(k.ankle.l), r: mv(k.ankle.r) } : mv(k.ankle);
      // heels on the floor (inverted row): swing the straight body about the shoulders until the heels touch down
      if (k.heelFloor && !split) {
        // Heels planted at (heelX, floor): the straight body (this body's own torso + leg length, never stretched)
        // pivots about them. The shoulder is where the circle round the heel meets the circle round the bar at this
        // body's shoulder-to-bar distance, so the heels never slide as the body rows up and down.
        const yT = (k.heelY || 0.085) + (B.ankleH != null ? B.ankleH - 0.085 : 0);
        const toHip = H.clone().sub(sh1), dT = toHip.length(), legL = (B.thigh + B.shin) * 0.995, R0 = dT + legL;
        // shorter bodies plant their heels proportionally closer to the bar, so the whole row stays the same shape
        const A_ = AUTHOR, R0a = (A_.torso - 0.05) + (A_.thigh + A_.shin) * 0.995;
        const hx = k.heelX != null ? g0.x + (k.heelX - g0.x) * (R0 / R0a) : (sh1.x + R0), dB = sh1.distanceTo(g0);
        const dx = hx - g0.x, dy = yT - g0.y, D = Math.hypot(dx, dy), aa = (dB * dB - R0 * R0 + D * D) / (2 * D), hh = Math.sqrt(Math.max(dB * dB - aa * aa, 0));
        const mx = g0.x + aa * dx / D, my = g0.y + aa * dy / D, p1 = V(mx + hh * dy / D, my - hh * dx / D, sh1.z), p2 = V(mx - hh * dy / D, my + hh * dx / D, sh1.z);
        const cr = (q) => dx * (q.y - g0.y) - dy * (q.x - g0.x), shN = cr(p1) < cr(p2) ? p1 : p2;   // the side below the bar-to-heel line
        const dirOld = toHip.clone().normalize(), dir = V(hx, yT, 0).sub(shN).setZ(0).normalize();
        const d = Math.atan2(dir.y, dir.x) - Math.atan2(dirOld.y, dirOld.x);
        H.copy(shN).addScaledVector(dir, dT); H.z = 0;
        k.ankle = [hx, yT, k.ankle[2]];
        k.torso -= (d * 180) / Math.PI; const p2_ = rad(k.torso);
        ax = V(Math.sin(p2_), Math.cos(p2_), 0); back = V(-Math.cos(p2_), Math.sin(p2_), 0); front = back.clone().negate();
        // keep the shoulder exactly on shN after the torso turns (hip = shoulder - torso offset)
        H.copy(shN).sub(shOf(B, V(0, 0, 0)));
      }
    }
    // Leg press: the feet sit on the sled at the authored knee bend, so scale the hip-to-foot reach to this
    // body's leg length (otherwise shorter legs get stretched to reach the plate).
    if (B !== AUTHOR && (EX.equipment || []).some((e) => e.type === 'legPress45')) {
      const ratio = (B.thigh + B.shin) / (AUTHOR.thigh + AUTHOR.shin);
      k.ankle = [H.x + (k.ankle[0] - H.x) * ratio, H.y + (k.ankle[1] - H.y) * ratio, k.ankle[2]];
    }
    // `flex` (deg): the lower back rounds (lumbar flexion, Alan 8 Dec: reverse crunch, hip raise). The key's hip and torso
    // set the upper back; the pelvis turns about a pivot `flexAt` of the way up the spine (fraction of hip to shoulder), so
    // the hips and glutes curl up and in toward the chest while everything above the pivot keeps its place. HL = real hips.
    let HL = H, flexJ = null;
    if (k.flex) {
      const Lp = (EX.flexAt ?? 0.38) * (B.torso - 0.05), f = rad(k.flex), P_ = H.clone().addScaledVector(ax, Lp);
      HL = P_.clone().addScaledVector(ax, -Lp * Math.cos(f)).addScaledVector(front, Lp * Math.sin(f));
      flexJ = { P: P_, n: front.clone().cross(ax).normalize(), f };
    }
    JM.flex = flexJ;
    const Sh = H.clone().addScaledVector(ax, B.torso);
    const fo = front.clone().multiplyScalar(B.shFwd ?? 0.035);
    const ankles = [0, 1].map((i) => sideVal(k.ankle, i));
    rackNow = (k.rack || 0) >= 0.5 || (EX.equipment || []).some((q) => q.type === 'barbell' && q.attach === 'front');
    const s = { H, ax, back, front, Sh, ankles, k, B, bellOff: null, bellRemap: null, bar: k.bar ? V(k.bar[0], k.bar[1], 0) : null, hands: k.hand ? [0, 1].map((i) => sideVal(k.hand, i)) : null };
    // Motion files are authored on the male body. For other builds, hand and bar targets are moved with
    // the shoulders and scaled to the arm length, so the elbows bend the same way on every body.
    if (B !== AUTHOR && k.anchor !== 'hands') {
      const MB = AUTHOR, ratio = (B.upperArm + B.forearm + (B.gripR || 0.072)) / (MB.upperArm + MB.forearm + 0.072);
      // Targets are taken relative to the author's shoulder (at the authored hip) and re-placed relative to this
      // body's shoulder (at its own, possibly lowered, hip).
      const shAt = (b, z, h, a_ = ax, f_ = front) => h.clone().addScaledVector(a_, b.torso - 0.05).addScaledVector(f_, b.shFwd ?? 0.035).add(V(0, 0, z));
      // (straight-body floor work re-angles the body, so the author's shoulder comes from the authored pose)
      const authSh = (z) => (authAxF ? shAt(MB, z, authAxF.hip, V(Math.sin(authAxF.phi), Math.cos(authAxF.phi), 0), V(Math.cos(authAxF.phi), -Math.sin(authAxF.phi), 0)) : shAt(MB, z, Hauth));
      const remap = (p, z) => shAt(B, z * B.shoulderZ / MB.shoulderZ, H).add(p.clone().sub(authSh(z)).multiplyScalar(ratio));
      if (k.rel === 'hip') {
        // targets that ride on the hips (hip thrust): keep them where they sit relative to the hips
        const mv = (p) => p.clone().sub(Hauth).add(H);
        if (s.hands) s.hands = s.hands.map(mv);
        if (s.bar) s.bar = mv(s.bar);
        if (k.bell) s.bellOff = H.clone().sub(Hauth);
      } else {
        s.remapPt = remap;
        // `rel: 'surface'`: the hands rest on something of fixed height (forearms on a bench top), so they keep their authored height
        if (s.hands) s.hands = s.hands.map((p, i) => { const r = remap(p, (i ? 1 : -1) * MB.shoulderZ); if (k.rel === 'surface') r.y = p.y + ((EX.equipment || []).reduce((t, q) => t + ((q.topAdj && B.bname && q.topAdj[B.bname]) || 0), 0)); return r; });   /* the surface itself may sit lower or higher for this body (bench `topAdj`) */
        if (s.bar) { const z = s.bar.z; s.bar = remap(s.bar, 0); s.bar.z = z; }
        if (k.bell) s.bellRemap = (b) => { const z = b.z; const r = remap(b, 0); r.z = z; return r; };
      }
    }
    // `keepZ`: both hands on one object whose size doesn't change with the body (one dumbbell held overhead): keep the
    // authored distance between the hands, or a narrower body's hands closed in on the handle
    if (k.keepZ && s.hands && k.hand) s.hands.forEach((p, i) => { p.z = sideVal(k.hand, i).z; });
    /* shoulder rise: the hand (or bar) goes up with its shoulder (table built at load, see buildShrug) */
    // Equipment option `pinHands` (hands planted on a prop: push-up off a dumbbell): the per-body re-fit let the hands creep a few
    // centimetres as the body lowered, so they slid about on the prop (Alan 11 Dec). They stay where they land at the top of the rep.
    if (s.hands && (EX.equipment || []).some((q) => q.pinHands)) { if (!pinH) pinH = s.hands.map((p) => p.clone()); s.hands = pinH.map((p) => p.clone()); }
    if (aSh) { if (aSh.bar) { if (s.bar) s.bar.addScaledVector(ax, _tabAt(aSh.tab[0], u)); } else if (s.hands && k.bell == null) s.hands.forEach((p, i) => { const d = _tabAt(aSh.tab[i], u); p.addScaledVector(ax, d); p.z -= (i ? 1 : -1) * d * SH_IN; }); }   /* a prop held in both hands stays where the key puts it: the shoulders rise, the elbows take it up */
    /* reach limit: pull a target the arm can't reach back toward the shoulder (table built at load, see buildReach) */
    if (rTab) { const shAt = (z) => Sh.clone().addScaledVector(ax, -0.05 + (k.shrug || 0)).addScaledVector(front, B.shFwd ?? 0.035).add(V(0, 0, z));
      if (rTab.bar) { if (s.bar) { const d = _tabAt(rTab.tab[0], u), sh = shAt(s.bar.z); if (d > 0) s.bar.addScaledVector(sh.sub(s.bar).normalize(), d); } }
      else if (s.hands) s.hands.forEach((p, i) => { const d = _tabAt(rTab.tab[i], u); if (d > 0) p.addScaledVector(shAt((i ? 1 : -1) * B.shoulderZ).sub(p).normalize(), d); }); }
    /* weight clearance: move a hand-held weight just clear of this body's legs (table built at load, see clearWeights) */
    /* the weight swings out about the shoulder (same reach as authored), so a straight arm is never asked to grow */
    if (wClr) wClr.W.forEach((w, q) => { const o = wClrAt(q, u), p = w.bar ? s.bar : s.hands && s.hands[w.hand]; if (!p) return;
      const sh = Sh.clone().addScaledVector(ax, -0.05).addScaledVector(front, B.shFwd ?? 0.035).add(V(0, 0, w.bar ? 0 : (w.hand ? 1 : -1) * B.shoulderZ));
      if (w.bar) { o.z = 0; sh.z = p.z; }
      const r = p.distanceTo(sh); p.add(o).sub(sh).setLength(r).add(sh); });
    // Contact hands (palms on the floor or a bench) keep their authored height on every body.
    if (s.hands && k.contact && k.hand) s.hands.forEach((p, i) => { p.y = sideVal(k.hand, i).y + (k.flat ? 0.012 : 0); });   // flat fingers rest on the floor, not in it
    // Legs set by angle (machines, lying): thigh angle from straight down toward the front, knee flex
    // bending the shin back. Each body uses its own segment lengths, so the knee lands on the machine pivot.
    const fkKnee = [null, null];
    if (k.fk) {
      const ta = rad(k.fk[0]), sa = ta - rad(k.fk[1]);
      [0, 1].forEach((i) => {
        if (k.fkSide && 'lr'[i] !== k.fkSide) return;   // one leg by angle, the other reaches its ankle target
        const z = (i ? 1 : -1) * B.hipZ;
        const kn = V(HL.x + Math.sin(ta) * B.thigh, HL.y - Math.cos(ta) * B.thigh, z);
        fkKnee[i] = kn; s.ankles[i] = kn.clone().add(V(Math.sin(sa) * B.shin, -Math.cos(sa) * B.shin, 0));
      });
      s.fkKnee = fkKnee;
    }
    if (k.bell) { s.bell = V(k.bell[0], k.bell[1], k.bell[2] || 0); if (s.bellOff) s.bell.add(s.bellOff); else if (s.bellRemap) s.bell = s.bellRemap(s.bell); }
    // `bellRel`: the dumbbell is placed from where the hands are (its offset from the point between them), so on every body it
    // sits in the palms the same way (remapping it on its own moved it relative to a smaller body's hands)
    if (k.bellRel && s.hands) s.bell = s.hands[0].clone().add(s.hands[1]).multiplyScalar(0.5).add(V(...k.bellRel));
    // A free bar (deadlifts, rows, curls) never sits inside the front of the hips or torso: at its height,
    // keep it a bar radius plus the shorts and a little air in front of the body's front surface.
    if (s.bar && B.torsoW && k.anchor !== 'hands') {
      const T = B.torsoW, r = s.bar.clone().sub(H), h = r.dot(ax);
      if (h > T[0][0] - 0.15 && h < T[T.length - 1][0]) {
        let i = 0; while (i < T.length - 2 && h > T[i + 1][0]) i++;
        const f = Math.min(Math.max((h - T[i][0]) / (T[i + 1][0] - T[i][0]), 0), 1);
        const need = T[i][2] + (T[i + 1][2] - T[i][2]) * f + (k.barR ?? BAR_R) + (k.air ?? 0.02);   // `barR`: a padded bar sits further out
        const have = r.dot(front);
        if (have < need) s.bar.addScaledVector(front, need - have);
      }
    }
    // Smith bar (key `railX`): it can only slide up and down its rails, so settle it vertically onto the body's
    // front surface (touching it) at the rail position.
    if (s.bar && k.railX != null && B.torsoW) {
      const T = B.torsoW; s.bar.x = k.railX + (H.x - Hauth.x);   // rails sit over this body's own hips
      for (let it = 0; it < 8; it++) {
        const r = s.bar.clone().sub(H), h = r.dot(ax);
        let i = 0; while (i < T.length - 2 && h > T[i + 1][0]) i++;
        const f = Math.min(Math.max((h - T[i][0]) / (T[i + 1][0] - T[i][0]), 0), 1);
        const need = T[i][2] + (T[i + 1][2] - T[i][2]) * f + (k.barR ?? BAR_R) + (k.air ?? 0.005);
        s.bar.y += (need - r.dot(front)) / Math.max(front.y, 0.3);
      }
    }
    // A dumbbell held against the body (goblet, hip thrust: key `bellR` = its radius) rests on the body's front
    // surface: authored a little inside, it is pushed out to touch it; hands on it move with it.
    if (s.bell && k.bellR && B.torsoW) {
      const T = B.torsoW, r = s.bell.clone().sub(H), h = r.dot(ax);
      let i = 0; while (i < T.length - 2 && h > T[i + 1][0]) i++;
      const f = Math.min(Math.max((h - T[i][0]) / (T[i + 1][0] - T[i][0]), 0), 1);
      const need = T[i][2] + (T[i + 1][2] - T[i][2]) * f + k.bellR + (k.air ?? 0.01), have = r.dot(front);
      if (have < need || k.bellTouch) { const d = front.clone().multiplyScalar(need - have); s.bell.add(d); if (s.hands) s.hands.forEach((p) => p.add(d)); }
    }
    // Left hand mirrors the right across the body's midline (kept pointing +z so the grip stays right-handed).
    if (k.handAxis) s.handAxis = k.handAxis.map((a, i) => (i ? V(a[0], a[1], a[2]) : V(-a[0], -a[1], a[2])));
    // `handHead` [ca, rh, up, wrap] (Alan 8 Dec, reverse crunch): palms cup the back and sides of the skull. Each palm's middle
    // is placed on this body's own head (same head frame the head is drawn with, so it follows the head's tilt): `rh` out from
    // the head's centre in the back/side plane (`ca` of it toward the back, the rest out to the side) plus `up` toward the
    // crown; palm facing the head's centre, fingers wrapping round toward the midline (tipped `wrap` toward the crown)
    let headHands = null;
    if (k.handHead && s.hands) {
      const tw_ = Math.min(Math.max((Math.abs(k.torso) - 40) / 45, 0), 1), bw_ = tw_ * tw_ * (3 - 2 * tw_), hk_ = k.head || [0, 0];
      let nd = ax.clone().add(V(0, 0.9, 0)).normalize().lerp(ax.clone().addScaledVector(front, 0.2).normalize(), bw_).normalize();
      if (hk_[0]) nd = nd.clone().multiplyScalar(Math.cos(rad(hk_[0]))).addScaledVector(back, Math.sin(rad(hk_[0]))).normalize();
      // the skull's centre on this body's own mesh, carried the way the body poses it (torso stretched to the solved shoulders,
      // head turned about the neck joint along the neck direction)
      let hc = Sh.clone().addScaledVector(nd, 0.2).addScaledVector(front, lerp(0.025, 0.01, bw_)).add(fo).addScaledVector(back, hk_[1]);
      if (MB && MB.R && MB.R.neck) {
        if (headCMB !== MB) { headCMB = MB; const si = MB.geo.attributes.skinIndex.array, hI = MB.names.indexOf('head'); headC = V(); let c = 0;
          for (let i = 0; i < MB.pos.length / 3; i++) if (si[i * 4] === hI) { headC.x += MB.pos[i * 3]; headC.y += MB.pos[i * 3 + 1]; c++; }
          headC.multiplyScalar(1 / c); headC.z = 0;
          headV = []; for (let i = 0; i < MB.pos.length / 3; i++) if (si[i * 4] === hI) headV.push(V(MB.pos[i * 3], MB.pos[i * 3 + 1], MB.pos[i * 3 + 2]).sub(headC)); }
        const R_ = MB.R, sy = (B.torso - 0.05) / (R_.uarm1.y - R_.torso.y), dn = R_.neck.clone().sub(R_.torso), dh = headC.clone().sub(R_.neck);
        const fr = front.clone().addScaledVector(ax, -front.dot(ax)).normalize(), f2 = front.clone().addScaledVector(nd, -front.dot(nd)).normalize();
        hc = H.clone().addScaledVector(ax, dn.y * sy).addScaledVector(fr, dn.x).addScaledVector(nd, dh.y).addScaledVector(f2, dh.x);
      }
      // `rh` below 0.06 means a gap beyond this body's own skull surface in that direction (measured on its mesh)
      const rel = k.handHead[1] < 0.06;
      const hb = back.clone().addScaledVector(nd, -back.dot(nd)).normalize(), [ca, rh, up, wr] = k.handHead, cb = Math.sqrt(Math.max(1 - ca * ca, 0));
      headHands = [0, 1].map((i) => { const sd = i ? 1 : -1, z = V(0, 0, sd);
        const r = hb.clone().multiplyScalar(ca).addScaledVector(z, cb);
        let rr = rh;
        if (rel && headV) { const rr0 = V(-ca, 0, cb * sd); let m = 0; for (const v of headV) m = Math.max(m, v.dot(rr0)); rr = m + rh; }
        s.hands[i] = hc.clone().addScaledVector(r, rr).addScaledVector(nd, up);
        return { pn: r.clone().negate(), fd: hb.clone().multiplyScalar(cb).addScaledVector(z, -ca).addScaledVector(nd, wr).normalize() }; });
    }
    EQ.forEach((q) => q.update(s));
    const grips = gripSrc ? gripSrc.grips(s) : null;

    place(P.torso, Sh.clone().addScaledVector(ax, -0.06).add(fo), H.clone().addScaledVector(ax, 0.16).add(fo), front);
    if (P.top) place(P.top, Sh.clone().addScaledVector(ax, -0.06).add(fo), H.clone().addScaledVector(ax, 0.16).add(fo), front);
    { const aP = flexJ ? ax.clone().multiplyScalar(Math.cos(flexJ.f)).addScaledVector(front, -Math.sin(flexJ.f)) : ax, fP = flexJ ? front.clone().multiplyScalar(Math.cos(flexJ.f)).addScaledVector(ax, Math.sin(flexJ.f)) : front;
      setFrame(P.pelvis, HL.clone().addScaledVector(aP, 0.04).addScaledVector(fP, 0.005), aP, fP); }
    const perSide = (v, i) => (Array.isArray(v) ? v[i] : v);

    [0, 1].forEach((i) => {
      const side = i === 0 ? -1 : 1, lat = V(0, 0, side);
      const fa = rad(perSide(k.foot, i)), to = rad(perSide(k.toeOut, i));
      // Feet point forward, turned out by toeOut; knees track over the toes unless a pole is given.
      const fDir = V(Math.cos(fa) * Math.cos(to), Math.sin(fa), side * Math.cos(fa) * Math.sin(to));
      const fN = V(-Math.sin(fa) * Math.cos(to), Math.cos(fa), -side * Math.sin(fa) * Math.sin(to));
      // Legs
      const hip = V(HL.x, HL.y, (HL.z || 0) + side * B.hipZ), ankle = ankles[i];   /* the leg roots move sideways with the hips (they stayed at +-hipZ, so a sideways hip offset slid the torso off the legs) */
      // `ballPin` {l|r: [x, y, z]}: hold this foot's ball (the toe joint) at x, z while the heel rises or drops, on every
      // body. The ankle-to-ball offset in the foot's own frame is this body's own (measured once from its posed bones), so
      // a different foot length no longer slides the ball along the floor.
      lastFoot[i] = { fDir: fDir.clone(), fN: fN.clone(), lat: lat.clone(), ankle: null };
      if (!fkKnee[i]) { const d_ = ankle.clone().sub(hip), Lr = B.thigh + B.shin - 0.002; if (d_.length() > Lr) ankle.copy(hip).addScaledVector(d_.normalize(), Lr); }
      const knee = fkKnee[i] || twoBone(hip, ankle, B.thigh, B.shin, k.kneePole ? sideVal(k.kneePole, i) : fDir.clone().add(V(0, 0.1, 0)), LEG_SOFT);
      {
        const la = ankle.clone().sub(hip).normalize(); let kf = knee.clone().sub(hip.clone().lerp(ankle, 0.5)); kf.addScaledVector(la, -kf.dot(la));
        const bend = kf.length(); const fd = fDir.clone().addScaledVector(la, -fDir.dot(la)).normalize();
        kf = bend > 1e-5 ? kf.normalize().multiplyScalar(Math.min(bend / 0.03, 1)).addScaledVector(fd, Math.max(0, 1 - bend / 0.03)) : fd;
        JM.legs[i] = { hip, knee, ankle, fDir, fN, kneeFront: kf.normalize() };
        lastFoot[i].ankle = ankle.clone();
      }
      const tdir = knee.clone().sub(hip).normalize(), qDir = sagFront(hip, knee).normalize();
      // key `handKnee` { l: [dx, dy, dz], r: [...] }: that hand's target is this far from this body's own knee on that side (a hand or
      // forearm resting on the knee or thigh: bodies differ in leg length, so a fixed target floated on one and sank on another)
      if (k.handKnee && s.hands) { const o = k.handKnee[i ? 'r' : 'l']; if (o) s.hands[i].set(knee.x + o[0], knee.y + o[1], knee.z + o[2]); }
      place(P.thighs[i], hip, knee, qDir); dbgL[i] = { hip: hip.toArray(), knee: knee.toArray(), ankle: ankle.toArray() };
      setFrame(P.quads[i], hip.clone().lerp(knee, 0.52).addScaledVector(qDir, B.quad * 0.32), qDir, tdir);
      setFrame(P.hams[i], hip.clone().lerp(knee, 0.5).addScaledVector(qDir, -B.ham * 0.32), qDir.clone().negate(), tdir);
      place(P.shins[i], knee, ankle, sagFront(knee, ankle));
      const sd = ankle.clone().sub(knee).normalize(), calfDir = sagFront(knee, ankle).normalize().negate();
      setFrame(P.calves[i], knee.clone().lerp(ankle, 0.3).addScaledVector(calfDir, B.calf * 0.17), calfDir, sd);
      const onFoot = (a, h, z) => ankle.clone().addScaledVector(fDir, a).addScaledVector(fN, h).add(V(0, 0, side * z));
      place(P.shoes[i], onFoot(-0.04, -0.035, 0.004), onFoot(0.15, -0.045, 0.03), fN);
      place(P.soles[i], onFoot(-0.055, -0.069, 0.004), onFoot(0.165, -0.069, 0.032), fN);
      setFrame(P.ankles[i], ankle, fN, fDir);
      const thighBack = V(tdir.y, -tdir.x, 0).normalize();
      const gDir = back.clone().multiplyScalar(0.8).addScaledVector(thighBack, 1.2).normalize();
      setFrame(P.glutes[i], hip.clone().addScaledVector(lat, -0.035).addScaledVector(gDir, 0.045).addScaledVector(tdir, 0.06), gDir, ax);
      // Torso detail
      const shoulder = Sh.clone().addScaledVector(ax, -0.05 + shrugOf(k, i, u)).add(fo).addScaledVector(lat, B.shoulderZ - (aSh ? _tabAt(aSh.tab[i], u) * SH_IN : 0));
      setFrame(P.delts[i], shoulder, ax, front);
      const C = B.chest;
      setFrame(P.chest[i], Sh.clone().addScaledVector(ax, -C.at).add(fo).addScaledVector(front, C.depth).addScaledVector(lat, C.out),
        front.clone().addScaledVector(lat, 0.15).addScaledVector(ax, 0.1), ax);
      if (P.lats) setFrame(P.lats[i], Sh.clone().addScaledVector(ax, -0.13).add(fo).addScaledVector(back, 0.045).addScaledVector(lat, B.shoulderZ - 0.055),
        back.clone().addScaledVector(lat, 0.8), ax.clone().addScaledVector(lat, 0.45));
      // Arms: grip the equipment, or reach a free hand target.
      const e = sideVal(k.elbow, i);
      const pole = ax.clone().multiplyScalar(-e.x).addScaledVector(back, e.y).addScaledVector(lat, Math.abs(e.z) * (B.poleOut || 1));
      // Grip is one of three fixed orientations relative to the body (key `grip`):
      // 'pro' overhand (handle across the body), 'sup' underhand, 'neu' neutral (handle front to back).
      // The handle is only tipped to stay square to the forearm, so the wrist never twists.
      const hingeFor = (wristPt) => {
        let h = wristPt.clone().sub(shoulder).cross(pole);
        if (h.lengthSq() < 1e-8) h = prevHinge[i].clone();
        return h.normalize();
      };
      const gripAxis = (fore) => {
        const f = fore.clone().normalize();
        let a;
        if (k.grip === 'neu' && k.neuRef === 'frontUp') {
          // Neutral grip with the thumbs leading forward when the arms hang and upward when they reach forward
          // (straight-arm pulldowns): forward-and-up made square to the forearm, never ill-defined.
          const r = front.clone().multiplyScalar(0.4).add(V(0, 1, 0));
          a = r.addScaledVector(f, -r.dot(f));
          if (a.lengthSq() < 1e-4) a = prevAxis[i].clone();
          a.normalize().multiplyScalar(NEU_SIGN * side);
        } else if (k.grip === 'neu' && (k.neuRef === 'ax' || k.neuRef === 'axNeg')) {
          // Neutral grip with the handle along the spine (flyes: palms facing, thumbs toward the head)
          a = ax.clone().addScaledVector(f, -ax.dot(f));
          if (a.lengthSq() < 1e-4) a = prevAxis[i].clone();
          a.normalize().multiplyScalar(NEU_SIGN * side * (k.neuRef === 'axNeg' ? -1 : 1));
        } else if (k.grip === 'neu' && k.neuRef === 'palmIn') {
          // Palms facing the midline whichever way the forearm points (overhead work): the handle is square to the
          // forearm and to the side direction, so the palm never turns over as the forearm swings past horizontal.
          a = f.clone().cross(V(0, 0, side));
          if (a.lengthSq() < 1e-4) a = prevAxis[i].clone();
          a.normalize().multiplyScalar(-NEU_SIGN);
        } else if (k.neuRef === 'key' && k.handAxis) {
          // handle direction set by the key (both hands; left mirrored), made square to the forearm
          const h = k.handAxis[1], hv = i ? V(h[0], h[1], h[2]) : V(-h[0], -h[1], h[2]);   // mirrored for hand 0, as the props are
          a = hv.addScaledVector(f, -hv.dot(f));
          if (a.lengthSq() < 1e-4) a = prevAxis[i].clone();
          a.normalize();
        } else if (k.grip === 'neu' && k.neuRef === 'front') {
          // Neutral grip with the handle running front-to-back (lateral raises): the body's forward direction,
          // made square to the forearm. Never ill-defined while the forearm points out or down.
          a = front.clone().addScaledVector(f, -front.dot(f));
          if (a.lengthSq() < 1e-4) a = prevAxis[i].clone();
          a.normalize().multiplyScalar(NEU_SIGN * side);
        } else if (k.grip === 'neu') {
          // Neutral: handle square to both the forearm and the elbow hinge (thumbs lead the movement).
          a = f.clone().cross(hingeFor(shoulder.clone().addScaledVector(f, 0.3).add(prevElbow[i]).sub(shoulder))).normalize().multiplyScalar(NEU_SIGN * side);
        } else {
          a = V(0, 0, 1).addScaledVector(f, -f.z);
          if (a.lengthSq() < 1e-4) a = prevAxis[i].clone();
          a.normalize().multiplyScalar(k.grip === 'sup' ? -1 : 1);
        }
        // `axisPull` [x, y, z, k]: lean a free handle k of the way toward a world direction (dumbbell upright row: the handles stay
        // nearer level across the body than square to the inward-sloping forearms, the wrists taking the rest as a sideways bend)
        if (k.axisPull) { const ap = V(k.axisPull[0], k.axisPull[1], k.axisPull[2]); if (ap.dot(a) < 0) ap.negate(); a.lerp(ap, k.axisPull[3]).normalize(); }
        // `gripRoll` (deg): turn the handle about the forearm (positive = toward supination on both hands)
        if (k.gripRoll) a.applyAxisAngle(f, rad(k.gripRoll) * side * (window.__rollSign ?? 1));
        return a;
      };
      let wrist, elbow, hinge, flatF = null;
      gFree[i] = !grips || !grips[i] || !!grips[i].free;   /* nothing fixed in this hand: see buildShrug */
      if (grips && grips[i]) {
        const gp = grips[i];
        let w = prevElbow[i].clone().sub(gp.p);
        // `wristAng` (deg): where the forearm leaves the bar, as an angle round it in the side view (0 = toward the front,
        // 90 = straight up). Normally that comes from where the elbow ends up, which depends on the wrist in turn; with the
        // hand right by the shoulder (a clean's catch) that loop has several answers and the wrist jumped between them.
        // Set by the key, the wrist goes where it says and the elbow follows.
        let WA = null;
        if (k.wristAng != null) {
          // search near the keyed angle for one the arm agrees with (the forearm the IK gives points along it), the keyed
          // value breaking ties: always the answer nearest the key, so it moves smoothly from frame to frame
          const ax0 = gp.free ? null : gp.axis.clone().multiplyScalar(k.grip === 'sup' ? -1 : 1), SPAN = window.__was ?? 40;
          let best = null, bestC = 1e9;
          for (let da = -SPAN; da <= SPAN; da += 1) {
            const a_ = rad(k.wristAng + da), wv = V(Math.cos(a_), Math.sin(a_), 0);
            const wr = handFrame(P.hands[i], gp.p, ax0 || gripAxis(wv.clone().negate()), wv.clone().multiplyScalar(0.3), k.wristExt);
            const el = twoBone(shoulder, wr, B.upperArm, B.forearm, pole, ARM_SOFT), fv = el.clone().sub(wr);
            const fa = Math.atan2(fv.y, fv.x), dm = Math.atan2(Math.sin(fa - a_), Math.cos(fa - a_));
            const c = dm * dm + (window.__wak ?? 0.15) * rad(da) ** 2;
            if (c < bestC) { bestC = c; best = wv; }
          }
          WA = best;
        }
        if (WA) w = WA.clone().multiplyScalar(0.3);
        let axis = gp.axis;
        for (let it = 0; it < (WA ? 1 + (window.__war ?? 0) : 12); it++) {
          hinge = hingeFor(gp.p.clone().addScaledVector(w.clone().normalize(), 0.07));
          const want = gripAxis(w.clone().negate());
          if (gp.free) axis = want;
          else axis = gp.axis.clone().multiplyScalar(k.grip === 'sup' ? -1 : 1);
          wrist = handFrame(P.hands[i], gp.p, axis, w, k.wristExt);
          elbow = twoBone(shoulder, wrist, B.upperArm, B.forearm, pole, ARM_SOFT);
          w = elbow.clone().sub(wrist);   // with wristAng: one refinement from the keyed start (a single step stays continuous)
        }
        // Optional key `elbowW`: hold the elbows this many shoulder-widths apart (1 = straight under the
        // shoulders) by rolling the elbow around the shoulder-to-wrist line; of the rolls that do it, take the
        // one with the elbow furthest back. Hands don't move.
        let target = elbow;
        if (k.elbowW) {
          const L = B.shoulderZ * k.elbowW, axisSW = wrist.clone().sub(shoulder).normalize(), v0 = elbow.clone().sub(shoulder);
          const reach = B.upperArm + B.forearm + (B.gripR || 0.072), tol = (window.__tol || 0.02) * reach / 0.55;
          // Smooth choice: minimise (width error / tol)^2 - backness, plus a small pull toward last frame's
          // angle so the elbow can't hop between two equally good solutions.
          let bestA = 0, bestC = 1e9;
          for (let a = -rad(80); a <= rad(80); a += rad(0.5)) {
            const p_ = v0.clone().applyAxisAngle(axisSW, a), pw = p_.clone().add(shoulder).sub(H);
            // never narrower than the torso at the elbow's height (plus the arm's thickness)
            let Lh = L;
            if (B.torsoW) { const h = pw.dot(ax), T = B.torsoW; let i2 = 0; while (i2 < T.length - 2 && h > T[i2 + 1][0]) i2++;
              const f2 = Math.min(Math.max((h - T[i2][0]) / (T[i2 + 1][0] - T[i2][0]), 0), 1); Lh = Math.max(L, T[i2][1] + (T[i2 + 1][1] - T[i2][1]) * f2 + 0.035); }
            const v = Math.abs(pw.dot(lat) - Lh), bk = p_.dot(back) - 0.5 * Math.max(0, p_.dot(ax));
            const c = (v / tol) ** 2 - 6 * bk / reach + ((a - prevEW[i]) / rad(12)) ** 2;
            if (c < bestC) { bestC = c; bestA = a; }
          }
          prevEW[i] = bestA;
          target = v0.clone().applyAxisAngle(axisSW, bestA).add(shoulder);
        }
        // Clear the torso once, after the grip has settled; then re-seat the hand on the moved forearm.
        const cleared = clearElbow(target, shoulder, wrist, H, ax, front, lat);
        if (cleared !== elbow && WA) elbow = twoBone(shoulder, wrist, B.upperArm, B.forearm, cleared.clone().sub(shoulder.clone().lerp(wrist, 0.5)), ARM_SOFT);
        else if (cleared !== elbow) {
          for (let it = 0; it < 2; it++) {
            w = cleared.clone().sub(wrist);
            wrist = handFrame(P.hands[i], gp.p, gp.free ? gripAxis(w.clone().negate()) : axis, w, k.wristExt);
            const mid = shoulder.clone().lerp(wrist, 0.5);
            elbow = twoBone(shoulder, wrist, B.upperArm, B.forearm, cleared.clone().sub(mid), ARM_SOFT);
          }
          if (gp.free) axis = gripAxis(elbow.clone().sub(wrist).negate());
        }
        // key `wristPin` (wrist curls): the key's hand target is where the WRIST stays; the grip point is found from it, so the
        // forearm lies still while `wristExt` swings the hand and the weight about the wrist.
        if (k.wristPin && gp.free) { const tgt = gp.p.clone();
          for (let it = 0; it < 3; it++) { gp.p.add(tgt.clone().sub(wrist)); const w2 = elbow.clone().sub(gp.p);
            wrist = handFrame(P.hands[i], gp.p, gripAxis(w2.clone().negate()), w2, k.wristExt);
            elbow = twoBone(shoulder, wrist, B.upperArm, B.forearm, pole, ARM_SOFT); }
          axis = gripAxis(elbow.clone().sub(wrist).negate()); }
        prevElbow[i].copy(elbow);
        if (gp.apply) gp.apply(axis, wrist.clone().sub(elbow).normalize());   /* second argument: the forearm's direction, elbow to wrist */
        dbgAxis[i] = axis;
      } else if (k.flat && s.hands) {
        // Flat palm pressed on a surface: the contact point is the middle of the palm; the wrist sits behind it
        // (against the fingers' direction) and a palm's thickness off the surface.
        const pn = headHands ? headHands[i].pn.clone() : V(k.flat[0], k.flat[1], k.flat[2] * side).normalize(), fd = headHands ? headHands[i].fd.clone() : V(k.flat[3], k.flat[4], k.flat[5] * side);
        fd.addScaledVector(pn, -fd.dot(pn)).normalize();
        wrist = s.hands[i].clone().addScaledVector(fd, -0.045).addScaledVector(pn, -0.016);
        elbow = clearElbow(twoBone(shoulder, wrist, B.upperArm, B.forearm, pole, ARM_SOFT), shoulder, wrist, H, ax, front, lat);
        hinge = hingeFor(wrist);
        prevElbow[i].copy(elbow);
        flatF = { pn, fd };
        handFrame(P.hands[i], wrist.clone().addScaledVector(fd, 0.07), V(0, 0, 1), fd.clone().negate());
        dbgAxis[i] = V(0, 0, 1);
      } else {
        wrist = s.hands ? s.hands[i] : shoulder.clone().addScaledVector(ax, -0.5);
        // `relax`: a hand holding nothing (one-arm exercises, crunches) hangs open and relaxed, palm toward the body's midline;
        // without it the hand was solved as if gripping an invisible handle (and slid along the forearm to clear it)
        if (k.relax) { const fdr = wrist.clone().sub(twoBone(shoulder, wrist, B.upperArm, B.forearm, pole, ARM_SOFT)).normalize(), pnr = V(0, 0, -side).addScaledVector(fdr, -fdr.z * -side).normalize(); flatF = { pn: pnr.addScaledVector(fdr, -pnr.dot(fdr)).normalize(), fd: fdr }; }
        elbow = clearElbow(twoBone(shoulder, wrist, B.upperArm, B.forearm, pole, ARM_SOFT), shoulder, wrist, H, ax, front, lat);
        hinge = hingeFor(wrist);
        handFrame(P.hands[i], wrist.clone().addScaledVector(wrist.clone().sub(elbow).normalize(), 0.07), gripAxis(wrist.clone().sub(elbow)), elbow.clone().sub(wrist));
      }
      prevHinge[i].copy(hinge);
      if (grips && grips[i]) prevAxis[i].copy(dbgAxis[i]);
      const Kw = radial(150, KNUCK(), 0).applyMatrix4(P.hands[i].g.matrix);
      {
        const org = V().setFromMatrixPosition(P.hands[i].g.matrix), pd = Kw.clone().sub(wrist).normalize();
        const pn = org.clone().sub(wrist); pn.addScaledVector(pd, -pn.dot(pd)).normalize();
        JM.arms[i] = flatF ? { shoulder, elbow, wrist, palmDir: flatF.fd, palmN: flatF.pn, flat: true, fist: !!k.fist, cup: !!k.cup, cupT: k.cupT, cupF: k.cupF, gripC: null, gripZ: null }
          : { shoulder, elbow, wrist, palmDir: pd, palmN: pn, thumbSign: 1, thumbC: !!k.thumbC, thumbZ: k.thumbZ, gripC: org, gripZ: V().setFromMatrixColumn(P.hands[i].g.matrix, 2).normalize() };
      }
      dbgJ[i] = { shoulder: shoulder.toArray(), elbow: elbow.toArray(), wrist: wrist.toArray(), ax: ax.toArray(), knuckle: Kw.toArray(), grip: V().setFromMatrixPosition(P.hands[i].g.matrix).toArray(), axis: (dbgAxis[i] || V(0, 0, 1)).toArray() };
      // Arm segments take their roll from the elbow's bend direction, so they never spin.
      // Biceps face the forearm side of the elbow bend. Taken from the actual arm, not the pole key:
      // press keys aim the pole along the upper arm, which left the old direction undefined (flicker).
      const ua = elbow.clone().sub(shoulder).normalize();
      const fore = wrist.clone().sub(elbow).normalize();
      // Blend in a fixed anatomical direction so a nearly straight arm has a stable answer and the muscles turn
      // smoothly as the elbow starts to bend. It matches where a slightly bent arm's biceps already face, so
      // straightening never rolls the arm: forward below shoulder height, toward the head (and slightly back)
      // as the upper arm rises overhead.
      // With the arm reaching straight out in front of the chest (pushups, bench lockout) "forward" lines up with
      // the arm itself, so the crease faces toward the head and in instead.
      const el = Math.min(Math.max(ua.dot(ax) / 0.8, 0), 1), elS = el * el * (3 - 2 * el);
      const af = Math.max(0, ua.dot(front)) ** 2;
      let ref = front.clone().multiplyScalar(1 - elS * 1.3).addScaledVector(lat, -(elS + 0.3 * af)).addScaledVector(ax, 0.3 * af).normalize();
      // `armRef` [front, out]: the direction this exercise's forearms bend toward, so a near-straight arm already
      // faces the way it will bend (no roll as it starts to bend; e.g. narrow pushdowns bend forward and in)
      if (k.armRef) ref = front.clone().multiplyScalar(k.armRef[0]).addScaledVector(lat, k.armRef[1]).addScaledVector(ax, k.armRef[2] || 0).normalize();
      const fb = fore.clone().addScaledVector(ua, -fore.dot(ua));
      const wRef = 0.05 + 0.7 * Math.max(0, 1 - fb.length() / 0.45) ** 2;
      let bDir = fb.addScaledVector(ref.addScaledVector(ua, -ref.dot(ua)), wRef);
      if (bDir.lengthSq() < 1e-6) bDir = prevBDir[i].clone();
      bDir.normalize(); prevBDir[i].copy(bDir); dbgJ[i].bdir = bDir.toArray();
      const poleN = bDir.clone().negate();
      JM.arms[i].bDir = bDir.clone();
      place(P.uArms[i], shoulder, elbow, poleN);
      place(P.fArms[i], elbow, wrist, poleN);
      const at = (t) => shoulder.clone().lerp(elbow, t);
      setFrame(P.biceps[i], at(0.55).addScaledVector(bDir, B.biceps * 0.27), bDir, ua);
      setFrame(P.triceps[i], at(0.42).addScaledVector(bDir, -B.triceps * 0.28), bDir.clone().negate(), ua);
    });
    s.JM = JM; EQ.forEach((q) => q.post && q.post(JM.legs, s));
    // Head: upright gaze when the torso is upright-ish, otherwise in line with the spine.
    // Blend smoothly from an upright gaze to a neutral spine as the torso tips forward (no snap at any angle).
    const tw = Math.min(Math.max((Math.abs(k.torso) - 40) / 45, 0), 1), bw = tw * tw * (3 - 2 * tw);
    let neckDir = ax.clone().add(V(0, 0.9, 0)).normalize().lerp(ax.clone().addScaledVector(front, 0.2).normalize(), bw).normalize();
    // Optional head key [tilt back in degrees, pull back in meters], e.g. to clear a bar passing the face.
    const hk = k.head || [0, 0];
    if (hk[0]) neckDir = neckDir.clone().multiplyScalar(Math.cos(rad(hk[0]))).addScaledVector(back, Math.sin(rad(hk[0]))).normalize();
    const neckBase = Sh.clone().addScaledVector(ax, 0.02).add(fo).addScaledVector(back, hk[1] * 0.5);
    place(P.neck, neckBase, neckBase.clone().addScaledVector(neckDir, 0.1), front);
    const hp = Sh.clone().addScaledVector(neckDir, 0.2).addScaledVector(front, lerp(0.025, 0.01, bw)).add(fo).addScaledVector(back, hk[1]);
    setFrame(P.head, hp, neckDir, front);
    if (P.hair) {
      setFrame(P.hair, hp.clone().addScaledVector(back, 0.016).addScaledVector(neckDir, 0.01), neckDir, front);
      const top = hp.clone().addScaledVector(neckDir, 0.045).addScaledVector(back, B.head * 0.95);
      const hang = V(0, -0.15, 0).lerp(ax.clone().multiplyScalar(0.12).add(V(0, -0.06, 0)), bw);
      place(P.pony, top, top.clone().addScaledVector(back, 0.05).add(hang), back);
    }
    shadow.position.set(H.x * B.scale, 0.001, 0);
    if (MB) {
      const { headM, rest } = MB.pose({ H, ax, front, neckDir, B, floorY: blockTop(), toeAim: k.toeAim ?? null, shrug: [shrugOf(k, 0, u), shrugOf(k, 1, u)], deltFade: !!k.deltFade, bulk: k.bulk || null, fill: k.fill ?? null, ...JM });
      if (P.pony) {
        // Ponytail hangs from the back of the mesh head.
        // high ponytail gathered at the crown/back of the head with a teal tie, hanging down past the nape
        const top = rest.head.clone().add(V(-0.098, 0.112, 0)).applyMatrix4(headM);
        const hb = V(-1, 0, 0).transformDirection(headM), hu = V(0, 1, 0).transformDirection(headM);
        // gravity: the tail hangs down from the back of the head in any pose (bent over, prone, lying)
        const hang = V(0, -0.2, 0).addScaledVector(hb.clone().setY(0), 0.045);
        const root = top.clone().addScaledVector(hb, 0.035).addScaledVector(hu, 0.01);
        let tip = root.clone().addScaledVector(hb, 0.04).add(hang);
        // lying down: the tail rests on the floor instead of hanging through it
        if (tip.y < 0.03) {
          const L = tip.distanceTo(root), dy = Math.max(root.y - 0.03, 0);
          let h = tip.clone().sub(root).setY(0); if (h.lengthSq() < 1e-6) h = hb.clone().setY(0); if (h.lengthSq() < 1e-6) h.set(-1, 0, 0);
          tip = root.clone().addScaledVector(h.normalize(), Math.sqrt(Math.max(L * L - dy * dy, 0.0025))); tip.y = 0.03;
        }
        place(P.pony, root, tip, hb);
        if (P.tie) { place(P.tie, top.clone().addScaledVector(hb, 0.018), top.clone().addScaledVector(hb, 0.034), hu); P.tie.meshes.forEach((m) => { m.visible = true; }); }
        P.pony.meshes.forEach((m) => { m.visible = true; });
      }
    }
  }

  // ---------- Floor, camera, loop ----------
  const sh = document.createElement('canvas'); sh.width = sh.height = 128;
  const sg = sh.getContext('2d'), sgr = sg.createRadialGradient(64, 64, 4, 64, 64, 64);
  sgr.addColorStop(0, 'rgba(0,0,0,0.3)'); sgr.addColorStop(1, 'rgba(0,0,0,0)');
  sg.fillStyle = sgr; sg.fillRect(0, 0, 128, 128);
  const shadow = new Mesh(new PlaneGeometry(1.8, 1.2), new MeshBasicMaterial({ map: new CanvasTexture(sh), transparent: true, depthWrite: false }));
  shadow.rotation.x = -Math.PI / 2; scene.add(shadow);
  const grid = new GridHelper(5, 20, 0x8892a0, 0x8892a0);
  grid.material.transparent = true; grid.material.opacity = 0.16; scene.add(grid);

  // Branded floor (Alan 14 Dec, proposal): the LiftCamp mark in rings around the lifter, so it stays centred while the
  // camera orbits. Off by default ('grid' is the look on the site today); setFloor(k) or opts.floor picks a style.
  // The canvas maps straight onto the floor: canvas x -> world x, canvas y -> world z, lifter at the centre.
  const FLOOR_S = 4.4, FLOOR_PX = 2048, floorTex = {};
  const GLYPH = new Path2D('M316.579 164.404C315.533 183.395 307.048 187.407 289.126 186.228C263.967 184.642 259.585 180.977 259.931 155.786C260.062 146.244 259.198 136.524 267.403 129.82C276.236 122.603 291.211 126.035 301.917 127.184L327.8 129.911C332.932 130.441 338.356 130.668 343.393 131.423C367.21 134.991 373.826 152.494 377.865 172.534L390.114 231.533C393.545 247.778 395.334 261.24 393.313 277.75C385.979 338.198 326.007 376.487 267.73 368.039C253.996 366.048 241.158 362.142 228.428 357.627C206.665 349.907 203.927 342.75 185.807 360.778L173.942 372.714C171.207 375.502 167.735 379.356 164.373 381.318C156.923 385.667 146.907 383.455 143.728 374.796C141.549 369.589 139.051 364.635 136.704 359.506L126.446 336.646C124.243 331.79 119.437 321.947 118.502 317.455C112.091 286.661 139.186 254.636 168.616 247.718C191.697 242.293 210.044 251.652 227.874 265.032C235.171 270.508 244.529 263.482 252.035 262.111C274.15 258.074 290.362 270.577 308.237 281.418C315.783 285.995 324.159 290.62 331.547 295.39C328.979 292.255 324.945 288.568 322.042 285.458C307.09 269.441 309.66 248.659 320.144 230.921C324.018 224.368 329.978 217.084 333.181 210.357C337.353 201.595 341.557 176.682 334.235 168.63C330.249 164.247 322.304 164.696 316.579 164.404Z');
  const TILE = new Path2D('M154.33 63.8605C154.735 63.8286 155.221 63.7839 155.625 63.787L334.96 63.8631C346.512 63.8626 358.302 63.1032 369.538 65.4435C412.342 74.3585 441.754 110.631 441.969 154.538L442.007 338.766C442.011 351.632 442.745 365.236 440.098 377.848C432.091 415.993 397.028 446.925 357.438 447.5C352.937 447.703 347.612 447.506 343.015 447.504L176.886 447.501C166.067 447.507 153.794 448.189 143.27 446.337C104.089 439.44 73.0083 404.626 70.3225 364.977C69.8948 358.664 69.9981 352.265 70.0021 345.936L70.003 179.365C70.0032 165.657 69.1366 150.142 71.6172 136.77C79.158 96.1199 113.607 66.612 154.33 63.8605Z');
  // The word "LiftCamp" from apps/web/public/liftcamp-wordmark.png as an alpha mask (3/5 scale, 16 levels), tinted when drawn.
  // Lockup units are that PNG's pixels: tile from (51, 47), 305 tall; text box 494..1766 x 67..352; whole lockup 51..1766 x 47..352.
  const WORD = new Image(); WORD.src = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAvsAAACrCAQAAABSmZsbAAAWb0lEQVR42u2d7XWrOBeF98y6DWhKkEuQS8Al4BJwCbgEU4IpwS7BlGBKiEp4VULeHybJTUJiQEcC2fvJmjuz1tyYD8PW0dbROf+84klQcLOfgYGGgoaD6v7LwgHvf95+CCEkIP88sOwb6E5oFQAFwAFwsLBoowmsgoJBBg0Nffdvv51d0w0FhBBC2R8k+CXMXZFt0KAOKq4ZcmQDxL5/AGhxRs1HlBBC2b8ntQeYEeJaowog/Rolcijvz3E4o0bLB5UQQtnv54higrRWqBYo+R+csaPlQwih7H/nhHzib25xXqjk32ixofATQij7nzmg9PjttYCVkuEUQPIBwGLFh5UQIsG/eKRlXHjZQ/7DziWQ6AMNH1VCCGX/q+j6Dhs5/AymMuDV0eAhhFD2v4h25v0ZpUdu/sVz0MBdk4cQQkT4g0dJ25QYOsxEf/8yImUUNHkGbXFTQLfjQXf/WCg4KFg4WDg4zoEIoezDOw+nnWTvhBb95xA43e2qHrafGZ3w33Zct5wPEYLBmTwnmMmiorAXSnz0jQ7/J/I5FfYRk0YxIn1zLTY8apwXNohkMMhgPJfDbyUtWm5tI+R+tJ95vW5mEbLvxOLNseQRRF/C2dcwyLuCFc1CZF/BeBSv6Jsr5AAszmjQ0gAi5GfZd16y7xZiD8zzOUog7TO07GddNL0scmRBtrXdNsyVcKjRMO2VkMf19tVMxy0jHdlOXKA2gaTVV/KL4MOQQokSFnu6/oQ86pIuEtwgFkb2b2aHCb7MPC0Sz1GIzc2GHO8UrNgeIZT9h8BF3SCGEUu6QzecGe+l0XASXE4okycT92eoWcKakMeSfTuD7Otofvm9hisaGTTyiFE0Jhg7xxmHI4MjyoVknRFC2U+2dEE2e6yv3uN7LHzl5Rgl3+m+4VNjx1eekEcxec4iwtIs0uLp98iNZ+ptLAocFnOeBTLsmN9DKPuPQRtZ9qUl173PWdS3T257KgBppLHv9rCAOP/zGV2wF22qQwhlfzbZl/gMG93iabu9pW8FGN7avRtk70NLk2ym02WR85EDMmz46hPKfuo0aL097v0oSZM45+qbpL9V32lRQyFD6VE6A0+8iHtv0L5Q+AlYeDl59vAV4WZUWQH/JombO0d0OGOdaDPFIlifMTnhJ4Syn3y8v/csw4YRDrHyFv1m8HW5BFveHLH8mq0UfkLZT57KIy97O8pB12yHHqyncUzhP1EACGU/dbaT9mJabEYOGNrTjqLoYzHrD4RQ9hNnh/UoCbeosB6dK+Mj+/VD540XCYn+7XwLigABM3mQeirntqvjbgYI8DTnXHttLMMD98c6IL3ZScManYSy/wjS3wJQyLqcG/2lfk8De7fSDYIUg3APHOvrhebp405W1gFbCgGh7ONBKvWcF5hvhIdte57K3mH01P9nfU4CevskjMnzuHZCmajoA8Ah4XMnhLL/0N28sOBkyDLp75MZPYSyT7DszgDL88cR3LL7KFcXYthivE9Ab58QDDZ4TLCleYv203CpoKGRiXcRK1mLn1D2CcHAlY4iQP+E5sfEyha3UhoGuWBPsfzBt9ERApo8RC5OVqJmzh4rbFHfNcRa7LHCWqToNqC4cYtQ9glB9H2uZ6xRjVoBabEWsmdKLtUT0OQhZIDsQ2y5e2rDwxpnnLxb3yhkQXZ6qPeKrbqns4Lz2jiIxRp/+q8rtt31usBXqt6r434+bsqJFKZrvKTer8j+9fRQ9vEszd7dghrOZ2KLuQ22XrufN7h4C7+U7GsoaGTQUN3PvRwlhxauW8JOWewNMujuuvuutO1+rPCwav6629+PauG6LnYuuTupe65HwcKi7aoNTOCf1xevRbEl9SUtvCTos7Vgfo1i88l2QCvgRCvP/rTnSQ9/v/VyFIr2zyIFEnyF3+E/7/lC3sne9DlP+8tyNqJvqHOD+lgoFMgG332HFmeBa9TIYWAGX5dFi7PA0J5PfM7qAW+/QgEz+A2feidfX159KF+xmJ+T15Xknz6reCWfyXruuH79n8hnX4SeAOV9JvnEI+vX4vUier+vr8WrFn0/pr7p6s7nZpOv/PhqJl9N/nqY+PRdXw+ed3aq0hR3n99y4rc08k7+SwMlgPWBp/H1lZC9I/UE7Gbq03XF0dti+urpHnHFRXDtxAW69ulzrAJXnCbMQXJccZq8BG9Q4sVrX7YLsLtfocR1cpmQkXfyX5ZMILOmPLZenr5cN4MWO6xGGwAFrrggC/TsKWQ44kVoeJU/u5PAekqOFxxHiJ3GCSeBFaUCV0+zFKLlAK/elaFG3EkmcJLpkZ4SaYwjG4XuJ8RuNbZYD9gp0PeaGYRf3juKRv0yhQdzQdksBldvLQWPanCKXCpc4aeKUCehbYcFXoY8KZR9Mmfq5l5os9XfUXsz6m/vscJudJRvcBJ7VYdaPksqbF0KX73Gy926TgonHIRlOosq/PqHguWyQ/rxfoUsyj6ZbkDAO1M/RB5YNWJr2BrVhNlGPotBkOGyiDqnCpcgpffKXz/VBLrnBtdowu96BoJrgPliicvvn0rZJ1NFaA5DBoOWiJu7w80e/2E7aaZxm5JjtqaVx5nXzJSAnz9e+E3AuU68rnCq58g6WIhgKPtkebIfrvtZc2eHwGpSjH/jNHPtniL6oKO/iL4Jah4dZrBiTCThV98ifR10TmYo+0T6VVlmrP9zm/oWFVbYegw2ISNdjLCYTrMd+xJ8Cft7EW+FU3BRNrjMkAelgptxirJP5GuuwMPXD9fp2H6zb1psscbea1+ownUBon8T/sss0X4ZIW8J3wa1U5RI3ERdN1ERBtDbE6so+wSLSd6sg26QO/9lJVVYYy0wyCwpkyabwePPI/RQe1vBwF95KVm0jsom2gB6iDKA3pJ/KftkMc5+E/T82k78d1iJJInGic4wyuMvH7bfcPn+fJmoKymHSO5+HvGqeo9F2SdzyH4rnq//3cffYCs2pzgtxN6J0cqyP0Y9Rd3YdPjB8An9VGcRRF9Fnqn17HWg7BNMrAG+3Fj/VjeySUYOlh9/x74DtxqUh+i2WhH4G1MAjpFLbajvgydln8xR/eic1PVesNThN482s0B0AdYzHDUPPINy0LNs9Csp+yRMlRaMyrVJh+OCz+0QIXJUMDPMdjJcMY91lvr6Qf9RNWWfzJuz3yRU5tosurW6jnJ2hyeqqJsHPW4+W9XPgrJP5n0hGeunZL8sc2UjpDQ/kln2cWRF2SdzmjwN0on1jWghLiveMF0tqGo8mKUW3B4VGXLYQp1M8XqfJdovRPYMN12zawXX5XMYZGLNWfLEFshT2IroHrJQ+nslKso+iW3xuGRk3z+SblB/2jH89meLGhqlyLDyqDI137euA+8q+a2oiIXtzkFBi+YVKZi3eTZlHz+23xjok2F8WQLr+fWVnvXonVeEbhbY0xULXN6zqFD/+v93qAXalShkM8b7DRwsLCw0NDRMFCOj7Y7pAGgoZKICGV/2HepeXTDIkYvd0ZKy77OLtPCU/dZbjnR02ZeM9t0TLO412Ax6zjYCtX7mkX2LFtW3Z1nBBK0443BG1SOQGqVYFo6JfD+rH0PBFi0qFJ6B5sdzom/H4ZJueibJ3L+PJ4n2fabY9SDRv4nn2tv0mqNa0A6r3kY1Dg3WwYpq11hj13u/LHYiBfdi30+HzZ3KsA4VVkLzj5yZPJQ9zORgpiL7avI3vAv2t5eQH9Jg/at9BVTYiH/P7kfJ/3iytiJtOnVEV2EzKK/NYSMi/AVln6SXhIYkLJ6teBvI0LlVY+2rdsDf2kE6Km4HNe85JxQADhdzGeHv+mRQ9gnBD3WDzpNmZlNEvEpmKG4G21eNSOQ9XvR23vMMFckI3Y56vhw2Ak6BoewTmly/ydYW/2GNHc6j4qz9pGPZRGR/FzF54G+BbBfQo1mW8TVincBAmlH2yRwSY5FWTleNLdZYYduTt9I3R2g9GsMsnXGRtLuzAhBq/lQjhRWueobkb0b7JNFMoLle0zP2WGOFDapf7J/zLAUr1EKlqhFKcPTtpTx+wxaCJ2264MkC/bKvmbdPmIk0VlIsmm4Z9fajRaJ2m4Ds7yfMYZz3uZ0nDB7NwlpgysT6b3ag9n1WKPuE0f60wa/p5F8hf5d/m5iFNXa+M2VrnvLO1cfDWWZnL8ur8HT3W8o+eWxvPrz8vy20GRiPmVC7+KG4mXhd2ruQ3eM9o43XkFH4rs1R9klsk8fgGQt6hBVutdgI1c4ikBKzjJCBU+NZBUn5yT6XdAnhHCpc3VTnPZg+Hs2sv09vnxAsYbUkW3yzlLlWLezE31pytN/OGiIoKMo+iR2Xckn4o9SbRva2Yf5Bv3XLaF/8mlrfAg2UfcKaPnGvXsMgg45WAmBe2fczedwDpgv7z5t87wmjfcJMHsTp2JTBCPdLSilC5bMm+V14WliUfRI91niqrsO629TF3RrcGvix7uCfNKwY7ZPUIl/70Nf3sYNXcbAni5vBUPZJ9CwJ9aDx/m151iSyREu75YkHYco+mZLBbRJrUR1a7o1YH1fy6IPNAq6Jsk+mPLgmqRbVoci6ajyEJBWoUPZJ/HglQ/r+fYHsAa6DPGPgRW+fzCD7aXvfGgUKWjokWRxln8yRwplqLo9CSckniW95tCzFRjDD1p08yesucEVJ0SepQ9knc2wvzyJI9Am5qJ10wPHJC0uQB2lTRJOHzNE8w0AF3gCUI0MOB4sGZ4GdkUfP5haEYCkrW4z2CSI3hXsrWxA6l/7tOCWuuOKCYvILp3Gl6JPFRPu+Gx7p7ZOZ3P2wMmp6hoEjXvCC44SNVacIufktHyrKfqx97jR5yDR3v/WUwhwmoNRlvyZfOrSd9TOEMqDoW7Ro0cICeOFjhWcpvT1vzwomcJLJ0amvGJbYBoun8rvdrDIc0KJFg+ZX3z/HAfIJsA0sWti/Bj7mBz1PtK9m7UbtYCn7BBPd/cJ70TXUsu7QJEsD8x77N71zD4WjoNjfhL7pjfUo+88U77cz5sE5RvtktlYPAI5B4n01ckBSXZkFi+Zb7C+Tpf82rLB4MbnJ9nlOi4eZPMQndoV3vG+CZOyryUUXTrh4DCD9s6I11tjfsZLIM2Fm/f2Gsk+mUwl8xgkhLB4I1RvyjfUbrLBljg75Jtvaa66gGe2TuWgE6upoQe/8xsVTqmuxEhI1NiPuEL39ZyLHfIVNLGWfSEkkJlsyJSRd00zMuvLrktVgF3XiT55F9jP/HSKUfXC7iIfsO5FaN0ZM9E/eTrwTer32fNDIL4N8NpPFY2nycEEJnrFxLfI5V5HSbJm3wQM0QlFVM9rRZ8uW56KcGLKdBDLwKPuM9me3eQDg4r0pKhNYHrafEutMxEY0irKPZ0viLALuSLkT2FD2QV/RS94asejHp/JNKRDpf81NUhEr7LAB+/NxHP2dK4F1sJayj0Qz5t2M6WMI5mHnuOAwQf4yXEUKKNhPcxc/GVZP0XaG+M5xxz1TF6ndNpT9Z+Qgulu3gmTLwnEFknOccBFarTh/SS1V0WS/oMWD51xlO40SfSM1n/3jnX5nZnGnW2ZKeMXV+Yjt4RrqV9OiEu0ua3AE0NytkHmrpxNueVpFa6WhBabutIhSfRMv2A1YCTI4ijzrjYzs65l6xeinln0nsDt2M9CVL3DE+dfaOQ478d22twqZFg4NHCxui6S32oUZdIDnrv3y8rlI2VIKJ4Fr0cG7lREEWtq9Yv8pcfj7E3IQ6k7RvoVvf55W+JB0tXsI+Io19r/eR4282/6k7tojTRCbQkfbxmS/ba7yjfbLQeaXErKoGO0j4cy6I0rUvbNbg8I7U7/HxmQFzmeVfaBAgQrNt4boCgYG+q8IQw1Y2L0i7fpCVjiwOAzY1ZAJNmU/jNwVTLCoUswHHLp30XWzNyWcfEHZR+rVcCCWNll+MVFUTxsIc7cfUItKtMgCIvcOqAMMrUdo1D9+jsFBdIZUoGbRN6Ru+CBoKRVL2We0/7mdubkTjdi78b5ONg2x+iFNVnkPqgXO3+TYwCALcK9O2Hu3tid4hoq5lH0kubJhIy+lmwEzjC2uSRYUq36Ikq3A1aiud6/thhEt0FLv56H5hAYtbDdgKeSoOBCQr7E+ZT9dW6KM7D0OYYtrcouLzY85Ya3YIKaiDYdfK5Ayu4f0zGi5XQuJtjTEAsu32WBN0cOJ/ibCCgoz3siCYn3KPp64xUmI7UdNUsLvfj3b9HvfushPCRlb3Hum1SvK/vN2ssUom0IPfqjTEf7try+gTT4zxjHaX2TIVkd/zi1lHw/i1bmFVuk/Y5OE3Gzv2jg1HzMSIISqENcQ/rasT9lHsu7+eZE2z5vVs3Th3wy4f+fE431aPEudhe0jHqtn9Yqyny77xcr+8oV/aEWiCvGd34ay/wRz9XZOV4Cyz5ghhOwDDdYLlR2L1WBpPUe+Bout4FBDZ//Zg7aq/2mi7KcdMzQRvX01QV4rLC+PYtxwFHeBejupDy+jfSS4sLuNoA8/DC6U/bTZRnu1p+0u3WOzKPHZjTaf2oglznad4O8p+3iGRM5qHtGn7CN5oyeelaInb4iqFrIIvp6Um1NHmpDv3s+uEbpjNHmwcKPnHHBQ+eWppeynL/yx4ulscsy5x3rmnBjndQ5VhIh/+2lI2gvcL2btP0IS8dQB5VcLibKPB6jHGUf4rWekvZ1N+musPePnOqjwt1h9i/v87TvK/nMK/4C0AMr+Ywj/OrCRYicaJF8XU7fRK93UWA3qVnr/czaBzr3uNeosNt7DJGU/jdn6TtjKvGsdUfYfJ5kzVDRtscNK6LPP2GATaferFZN8vK9SSJ95g9WPL731XBXhgi6SKZQms8vFYof1kE/6l43F8TiZAfJGSoudQJz/Vep2WGEfMO53aLDFWlDy8b7suhFahnNosbtjz90Gc8r3M7y7K9ReCnZbvRr4pv6baPNlBek20gqxGlar4NIvUePvFiuvPR/Gnz+9wgYr7IRzGRzO2GGFTbA6h7cBpfY8yxrrgZ9yxvpOq/uhhaPneWrVghRi2UHr9ADLYo/VmCpdf1AnKfy29zF3kSrY+90zGzxyOEMhQw49ob2HRYs20u5Uixo1FDJkMCOqfPYXSb6ddYw5X4sd9siRQ48uWtGOrqbkUKFChmJwS+0W557huvbqyGYn36t6lq7Ry35HfzZpKpQw0APPvkU7pYfyP6+cYD0yuuvcil8epFvGh0WLpmv+N1d8pqBhoGF6G7l/PefbTwuLdjYj5HbG+Q+t5z8k5O3uWu+jZZ0ofD6aw626vu3aKpKQHFHAJ7myGvBNZ8iQ9T5Tt7fVdiHEJCj7eJpyr29SoT9FNG/yubwB6+PfHw+/ff/30s5ZdbOVj3N172LsAt2ft2Mt9Tuk7E+V/a/f8u2bfgvQvL9r9tLF0+T6uCRtPJvQ/bUsqkxS+JaZwEkIIU8FZZ8QQij7hBBCKPuEEEIo+4QQQij7hBBCKPuEEEIo+4QQQij7hBBCKPuEEEIo+4QQQij7hBBCKPuEEEIo+4QQQtknhBBC2SeEEELZJ4QQQtknhBBC2SeEEELZJ4QQQtknhBBC2SeEEELZJ4QQQtknhBBC2SeEEELZJ4QQyj4hhBDKPiGEEMo+IYQQyj4hhBDKPiGEEMo+IYQQyj4hhBDKPiGEEHH+8BYQQsgILBzc5N9281/A/wG2h8zPYi359AAAAABJRU5ErkJggg==';
  const FLOORS = {
    // deep navy disc between thin ring lines; full-colour mark, gold word
    rings: { base: '#132440', edge: 0.92, lines: [[0.86, 0.10], [1.84, 0.08]], lock: { r: 1.36, n: 6, w: 0.9, tile: 'full', tileA: 0.6, text: '#F5D272', textA: 0.42 } },
    // slate disc, bigger lockups, full-colour mark and white word (the logo as it sits on a dark page)
    tile: { base: '#1d2a3b', edge: 0.9, lines: [], lock: { r: 1.46, n: 6, w: 1.02, tile: 'full', tileA: 0.75, text: '#e9edf3', textA: 0.5 } },
    // charcoal floor, soft light pool under the lifter; everything in faint white, the arm cut out of the tile
    spot: { base: '#16191f', edge: 0.95, pool: ['rgba(120,160,230,0.20)', 1.25], lines: [[1.02, 0.10]], lock: { r: 1.32, n: 6, w: 0.86, tile: 'mono', tileA: 0.26, text: '#e9edf3', textA: 0.26 } },
  };
  function floorTexture(k) {
    if (floorTex[k]) return floorTex[k];
    const F = FLOORS[k], cv = document.createElement('canvas'); cv.width = cv.height = FLOOR_PX;
    const g = cv.getContext('2d'), c = FLOOR_PX / 2, px = FLOOR_PX / FLOOR_S, R = c * F.edge;
    const disc = g.createRadialGradient(c, c, R * 0.55, c, c, R);
    disc.addColorStop(0, F.base); disc.addColorStop(1, F.base + '00');
    g.fillStyle = disc; g.beginPath(); g.arc(c, c, R, 0, Math.PI * 2); g.fill();
    if (F.pool) { const p = g.createRadialGradient(c, c, 0, c, c, F.pool[1] * px); p.addColorStop(0, F.pool[0]); p.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = p; g.fillRect(0, 0, FLOOR_PX, FLOOR_PX); }
    g.lineWidth = 0.008 * px; for (const [r, a] of F.lines) { g.strokeStyle = `rgba(233,237,243,${a})`; g.beginPath(); g.arc(c, c, r * px, 0, Math.PI * 2); g.stroke(); }
    const L = F.lock, wordOk = WORD.complete && WORD.naturalWidth > 0;
    // the word, tinted once on its own canvas
    let word = null;
    if (wordOk) { word = document.createElement('canvas'); word.width = WORD.naturalWidth; word.height = WORD.naturalHeight;
      const wg = word.getContext('2d'); wg.drawImage(WORD, 0, 0); wg.globalCompositeOperation = 'source-in'; wg.fillStyle = L.text; wg.fillRect(0, 0, word.width, word.height); }
    // one lockup, 512-unit tile paths scaled to the PNG's 305-pixel tile (tile path spans 70..442 = 372 units)
    const ts = 305 / 372, part = document.createElement('canvas'), pg = part.getContext('2d');
    part.width = 1720; part.height = 310;
    pg.save(); pg.translate(51 - 70 * ts - 49, 47 - 63.8 * ts - 45); pg.scale(ts, ts);
    if (L.tile === 'full') { pg.globalAlpha = L.tileA; pg.fillStyle = '#1B5FA8'; pg.fill(TILE); pg.fillStyle = '#F5D272'; pg.fill(GLYPH); }
    else { pg.globalAlpha = L.tileA; pg.fillStyle = '#e9edf3'; pg.fill(TILE); pg.globalAlpha = 1; pg.globalCompositeOperation = 'destination-out'; pg.fill(GLYPH); pg.globalCompositeOperation = 'source-over'; }
    pg.restore();
    if (word) { pg.globalAlpha = L.textA; pg.drawImage(word, 494 - 49, 67 - 45, 1272, 285); pg.globalAlpha = 1; }
    for (let i = 0; i < L.n; i++) {
      const th = (i / L.n) * Math.PI * 2 + Math.PI / L.n, s = (L.w * px) / 1715;   // half a step off the front
      g.save(); g.translate(c + Math.cos(th) * L.r * px, c + Math.sin(th) * L.r * px); g.rotate(th + Math.PI / 2);   // top of the lockup points away from the lifter, so the far side of the ring (what the camera sees behind the lifter) reads the right way up
      g.scale(s, s); g.drawImage(part, -1715 / 2, -305 / 2); g.restore();
    }
    const t = new CanvasTexture(cv); t.colorSpace = SRGBColorSpace; t.anisotropy = renderer.capabilities.getMaxAnisotropy();
    if (wordOk) floorTex[k] = t;   // without the word yet (image still decoding) draw again next time
    return t;
  }
  const floorMat = new MeshBasicMaterial({ transparent: true, depthWrite: false });
  const floor = new Mesh(new PlaneGeometry(FLOOR_S, FLOOR_S), floorMat);
  floor.rotation.x = -Math.PI / 2; floor.position.y = -0.002; floor.renderOrder = -2; floor.visible = false; scene.add(floor);
  shadow.renderOrder = -1;
  let floorK = null;
  function setFloor(k) {
    floorK = k; const on = !!FLOORS[k]; grid.visible = !on; floor.visible = on;
    if (on) { floorMat.map = floorTexture(k); floorMat.needsUpdate = true; }
  }
  WORD.onload = () => { if (FLOORS[floorK]) setFloor(floorK); };
  setFloor(opts.floor);

  const target = V(0, 0.8, 0);
  const VIEWS = { front: [1, 0.25, 0.02], side: [0.12, 0.25, 1], threeq: [1, 0.45, 1] };
  let view = 'threeq';
  function setView(k) {
    view = k; controls.target.copy(target).multiplyScalar(B.scale);
    const tan = Math.tan((camera.fov * Math.PI) / 360);
    const span = EX?.span || 1.0;
    const d = Math.min(8, Math.max(2.6, span / (tan * Math.max(camera.aspect, 0.3))));
    camera.position.copy(controls.target).add(V(...VIEWS[k]).normalize().multiplyScalar(d));
    controls.update();
  }
  function resize() {
    const w = wrap.clientWidth, h = wrap.clientHeight;
    renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix();
  }
  new ResizeObserver(resize).observe(wrap);

  let cycle = 3.7, clock = 0, last = performance.now(), pulse = 0, speed = 1, playing = true;
  const ease = (x) => (x < 0.5 ? 2 * x * x : 1 - (-2 * x + 2) ** 2 / 2);
  function phase(t) {
    const [dn, bt, upT, tp] = EX.tempo || [1.6, 0.3, 1.2, 0.6];
    // `loop`: a one-way cycle (the last key is the first pose again), played 0 -> 1 and round again; key spacing sets the pace
    if (EX.loop) { const c = dn + bt + upT + tp; return { u: (t % c) / c, effort: 0.8 }; }
    t %= dn + bt + upT + tp;
    if (t < dn) return { u: ease(t / dn), effort: 0.45 };
    t -= dn; if (t < bt) return { u: 1, effort: 0.7 };
    t -= bt; if (t < upT) return { u: 1 - ease(t / upT), effort: 1 };
    return { u: 0, effort: 0.25 };
  }
  function frame(now) {
    const dt = Math.min((now - last) / 1000, 0.05); last = now;
    if (EX) {
      if (playing) clock += dt * speed;
      const ph = window.__dbg.forceU != null ? { u: window.__dbg.forceU, effort: 1 } : phase(clock);
      pulse += (ph.effort - pulse) * Math.min(1, dt * 6);
      shared.uPulse.value = pulse;
      solve(ph.u);
    }
    controls.update();
    renderer.render(scene, camera);
    requestAnimationFrame(frame);
  }
  resize();
  requestAnimationFrame(frame);

  return {
    show(ex, muscles) { clock = 0; load(ex, muscles); setView(view); },
    setBuild, setView, setFloor,
    setMuscles(on) { shared.uOn.value = on ? 1 : 0; },
    setPlaying(p) { playing = p; }, setSpeed(s) { speed = s; },
    resetRotate() { controls.autoRotate = false; },
  };
}
