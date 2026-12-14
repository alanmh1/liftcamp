import {
  WebGLRenderer, Scene, PerspectiveCamera, CapsuleGeometry, SphereGeometry, CylinderGeometry,
  ShaderMaterial, MeshBasicMaterial, LatheGeometry, Vector2, Mesh, Matrix4, Vector3, Color, CanvasTexture, BackSide, DoubleSide,
  PlaneGeometry, GridHelper, Group, SRGBColorSpace,
} from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';

// ---------- The exercise file (this is all that ships per exercise) ----------
const DEF = {
  id: 'barbell-back-squat',
  equipment: [{ type: 'barbell', plates: [0.225, 0.2] }],
  stance: { ankleZ: 0.15, hipZ: 0.1, kneeOut: 0.05 },
  keys: { shin: [5, 19], thigh: [3, 100] },
  constraints: [{ bar: 'overMidfoot', backOffset: 0.06 }, { hands: 'onBar', width: 0.33 }],
  tempo: { down: 1.6, bottom: 0.3, up: 1.2, top: 0.6 },
  muscles: { primary: ['quads', 'glutes'], secondary: ['hamstrings', 'lowerBack'] },
};
document.getElementById('bytes').textContent = JSON.stringify(DEF).length;
document.getElementById('json').textContent = JSON.stringify(DEF, null, 2);

// ---------- Renderer ----------
const wrap = document.getElementById('stage');
const renderer = new WebGLRenderer({ antialias: true, alpha: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.outputColorSpace = SRGBColorSpace;
wrap.appendChild(renderer.domElement);
const scene = new Scene();
const camera = new PerspectiveCamera(38, 1, 0.1, 50);
const controls = new OrbitControls(camera, renderer.domElement);
controls.target.set(0, 0.78, 0);
controls.enableDamping = true;
window.__dbg = { camera, controls };
controls.enablePan = false;
controls.minDistance = 2.2; controls.maxDistance = 7.5;
controls.maxPolarAngle = Math.PI * 0.52;
controls.autoRotate = true; controls.autoRotateSpeed = 1.2;
renderer.domElement.addEventListener('pointerdown', () => { controls.autoRotate = false; });

const VIEWS = { front: [1, 0.12, 0], side: [0.4, 0.2, 1], threeq: [1, 0.3, 1] };
function setView(k) {
  const tan = Math.tan((camera.fov * Math.PI) / 360);
  const d = Math.min(6.5, Math.max(3.4, (k === 'front' ? 1.12 : 0.95) / (tan * Math.max(camera.aspect, 0.3))));
  const v = new Vector3(...VIEWS[k]).normalize().multiplyScalar(d);
  camera.position.copy(controls.target).add(v); controls.update();
}

function resize() {
  const w = wrap.clientWidth, h = wrap.clientHeight;
  renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix();
}
new ResizeObserver(resize).observe(wrap);

// ---------- Clay matcap (generated, no image file) ----------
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
const matcap = makeMatcap();

// ---------- Shader: clay + muscle regions in each segment's local frame ----------
// Local frame per segment: +Y runs along the bone (proximal -> distal), +X is the bone's front.
const vs = `
varying vec3 vN; varying vec3 vLN; varying float vY;
void main(){ vN = normalize(normalMatrix*normal); vLN = normal; vY = position.y;
gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }`;
const fs = `
uniform sampler2D uMat; uniform vec3 uColor; uniform float uLen;
uniform vec4 uR0; uniform vec4 uR1; uniform float uOn; uniform float uPulse;
uniform vec3 uDark; uniform vec3 uLight; uniform float uCut;
varying vec3 vN; varying vec3 vLN; varying float vY;
float region(vec4 r, float t){
  if (r.w <= 0.0) return 0.0;
  float side = r.x == 0.0 ? 1.0 : smoothstep(0.05, 0.45, r.x * normalize(vLN).x);
  float along = smoothstep(r.y - 0.06, r.y + 0.06, t) * (1.0 - smoothstep(r.z - 0.06, r.z + 0.06, t));
  return side * along * r.w;
}
void main(){
  float t = clamp(vY / uLen + 0.5, 0.0, 1.0);
  if (vY / uLen + 0.5 > uCut) discard;
  float a = max(region(uR0, t), region(uR1, t)) * uOn;
  vec3 tint = mix(uLight, uDark, smoothstep(0.55, 0.95, a));
  float w = (a > 0.0 ? 0.92 : 0.0) * (0.55 + 0.45 * uPulse) * smoothstep(0.0, 0.25, a);
  vec3 alb = mix(uColor, tint, w);
  vec3 lit = texture2D(uMat, vN.xy * 0.495 + 0.5).rgb;
  gl_FragColor = vec4(alb * lit * 1.18, 1.0);
  #include <colorspace_fragment>
}`;

const shared = {
  uMat: { value: matcap }, uOn: { value: 1 }, uPulse: { value: 0 },
  uDark: { value: new Color('#2b63d9') }, uLight: { value: new Color('#86aef2') },
};
function clayMat(color, len = 1, regions = []) {
  const r = (i) => new Vector3(0, 0, 0);
  const toV4 = (x) => x ? { value: [x.side, x.y0, x.y1, x.amt] } : { value: [0, 0, 0, 0] };
  return new ShaderMaterial({
    vertexShader: vs, fragmentShader: fs,
    uniforms: { ...shared, uColor: { value: new Color(color) }, uLen: { value: len }, uCut: { value: 9 },
      uR0: toV4(regions[0]), uR1: toV4(regions[1]) },
  });
}
const outlineMat = new MeshBasicMaterial({ color: '#23272f', side: BackSide });
const OUT = 0.011;

const P = 1, S = 0.5; // primary, secondary strength
const muscleRegion = {
  quads: { side: 1, y0: 0.08, y1: 0.92, amt: P },
  hamstrings: { side: -1, y0: 0.12, y1: 0.88, amt: S },
  glutes: { side: -1, y0: -0.2, y1: 1.2, amt: P },
  lowerBack: { side: -1, y0: 0.55, y1: 1.0, amt: S },
};
const strength = (m) => DEF.muscles.primary.includes(m) ? P : DEF.muscles.secondary.includes(m) ? S : 0;
function regionsFor(list) {
  return list.map((m) => ({ ...muscleRegion[m], amt: strength(m) })).filter((r) => r.amt > 0);
}

const lerp = (a, b, t) => a + (b - a) * t;
const rad = (d) => d * Math.PI / 180;
const V = (x, y, z) => new Vector3(x, y, z);
// ---------- Segments ----------
const root = new Group(); scene.add(root);
const bodyRoot = new Group(); root.add(bodyRoot);
const BODY = '#dcd6ce';
// Tapered limb: rounded ends of radius r1 (proximal) and r2 (distal), with a muscle bulge
// of size `bulge` peaking at fraction `peak` along the bone. Local +Y runs proximal -> distal.
function taperGeo(r1, r2, len, bulge = 0, peak = 0.4, pad = 0) {
  const pts = [], N = 10, M = 18;
  const R1 = r1 + pad, R2 = r2 + pad;
  for (let i = 0; i <= N; i++) { const a = -Math.PI / 2 + (i / N) * Math.PI / 2; pts.push(new Vector2(R1 * Math.cos(a), -len / 2 + R1 * Math.sin(a))); }
  for (let i = 1; i < M; i++) {
    const t = i / M;
    const b = bulge * Math.exp(-(((t - peak) / 0.28) ** 2));
    pts.push(new Vector2(lerp(R1, R2, t) + b, -len / 2 + len * t));
  }
  for (let i = 0; i <= N; i++) { const a = (i / N) * Math.PI / 2; pts.push(new Vector2(Math.max(R2 * Math.cos(a), 1e-4), len / 2 + R2 * Math.sin(a))); }
  return new LatheGeometry(pts, 28);
}
function segment(r1, r2, len, opts = {}) {
  const { bulge = 0, peak = 0.4, color = BODY, regions = [], scale = [1, 1, 1] } = opts;
  const m = new Mesh(taperGeo(r1, r2, len, bulge, peak), clayMat(color, len + r1 + r2, regions));
  const o = new Mesh(taperGeo(r1, r2, len, bulge, peak, OUT), outlineMat);
  m.matrixAutoUpdate = o.matrixAutoUpdate = false;
  bodyRoot.add(o, m);
  return { m, o, scale };
}
function ball(radius, opts = {}) {
  const { color = BODY, regions = [], scale = [1, 1, 1] } = opts;
  const m = new Mesh(new SphereGeometry(radius, 28, 20), clayMat(color, radius * 2, regions));
  const o = new Mesh(new SphereGeometry(radius + OUT, 28, 20), outlineMat);
  m.matrixAutoUpdate = o.matrixAutoUpdate = false;
  bodyRoot.add(o, m); return { m, o, scale };
}
const _x = new Vector3(), _y = new Vector3(), _z = new Vector3(), _mid = new Vector3(), _mat = new Matrix4(), _sc = new Matrix4();
function setFrame(seg, center, dirY, front) {
  _y.copy(dirY).normalize();
  _x.copy(front).addScaledVector(_y, -front.dot(_y)).normalize();
  _z.crossVectors(_x, _y);
  _mat.makeBasis(_x, _y, _z).setPosition(center);
  _mat.multiply(_sc.makeScale(...seg.scale));
  seg.m.matrix.copy(_mat); seg.o.matrix.copy(_mat);
  seg.m.matrixWorldNeedsUpdate = seg.o.matrixWorldNeedsUpdate = true;
}
// Place a segment from a (proximal) to b (distal), with `front` as the reference for its +X side.
function place(seg, a, b, front) {
  _mid.addVectors(a, b).multiplyScalar(0.5);
  setFrame(seg, _mid, b.clone().sub(a), front);
}

// ---------- Builds: body shape lives in the renderer, not in the exercise file ----------
const BUILDS = {
  male: {
    shin: 0.43, thigh: 0.45, torso: 0.48, upperArm: 0.29, forearm: 0.26, shoulderZ: 0.19, hipZ: 0.1,
    thighR: [0.088, 0.056], shinR: [0.054, 0.034], uArmR: [0.05, 0.04], fArmR: [0.043, 0.03], delt: 0.068,
    torsoR: [0.125, 0.11, 0.035], torsoScale: [0.82, 1, 1.32], pelvisScale: [0.76, 0.9, 1.33],
    glute: [0.105, [1.12, 0.78, 0.82]], chest: { r: 0.13, s: [0.85, 0.62, 1.0], at: 0.085, depth: 0.045, out: 0.075 },
    biceps: 0.056, triceps: 0.058, calf: 0.07, quad: 0.078, ham: 0.072, lat: [0.115, [1.5, 0.42, 0.78]], head: 0.1, neck: 0.05, hair: null,
  },
  female: {
    shin: 0.41, thigh: 0.43, torso: 0.44, upperArm: 0.27, forearm: 0.24, shoulderZ: 0.165, hipZ: 0.105,
    thighR: [0.085, 0.052], shinR: [0.05, 0.031], uArmR: [0.043, 0.034], fArmR: [0.037, 0.026], delt: 0.056,
    torsoR: [0.112, 0.094, 0.03], torsoScale: [0.82, 1, 1.28], pelvisScale: [0.78, 0.92, 1.4],
    glute: [0.107, [1.12, 0.8, 0.84]], chest: { r: 0.09, s: [0.82, 0.52, 1.4], at: 0.115, depth: 0.05, out: 0 }, // one smooth shelf under the top
    biceps: 0.042, triceps: 0.044, calf: 0.06, quad: 0.068, ham: 0.065, lat: null, head: 0.094, neck: 0.043, hair: '#5b4031', top: '#c2456b',
  },
};
let B = BUILDS.male;
const pair = (f) => [f(), f()];
function hemi(radius, opts = {}) {
  const { color = BODY, regions = [], scale = [1, 1, 1] } = opts;
  const m = new Mesh(new SphereGeometry(radius, 28, 14, 0, Math.PI * 2, 0, Math.PI / 2), clayMat(color, radius * 2, regions));
  const o = new Mesh(new SphereGeometry(radius + OUT, 28, 14, 0, Math.PI * 2, 0, Math.PI / 2), outlineMat);
  m.matrixAutoUpdate = o.matrixAutoUpdate = false;
  bodyRoot.add(o, m); return { m, o, scale };
}
// Pecs and lats: soft domes with no outline, so they read as muscle definition on the torso.
function softHemi(radius, scale, color = BODY, regions = []) {
  const mat = clayMat(color, radius * 2, regions); mat.side = DoubleSide;
  const m = new Mesh(new SphereGeometry(radius, 28, 14, 0, Math.PI * 2, 0, Math.PI / 2), mat);
  const o = new Mesh();
  m.matrixAutoUpdate = o.matrixAutoUpdate = false;
  bodyRoot.add(m); return { m, o, scale };
}
let quads, hams, top, thighs, shins, shoes, soles, uArms, fArms, delts, torso, pelvis, pecs, biceps, triceps, calves, lats, glutes, ankles, neck, head, hairCap, pony;
function buildBody(build) {
  B = build;
  bodyRoot.clear();
  thighs = pair(() => segment(B.thighR[0], B.thighR[1], B.thigh - 0.05, { bulge: 0.01, peak: 0.3, regions: regionsFor(['quads', 'hamstrings']) }));
  shins = pair(() => segment(B.shinR[0], B.shinR[1], B.shin - 0.05, { bulge: 0.004, peak: 0.25 }));
  // Simple sneakers: a graphite upper on a white sole.
  shoes = pair(() => segment(0.042, 0.036, 0.17, { color: '#4b515d', scale: [0.82, 1, 1.25] }));
  soles = pair(() => segment(0.034, 0.034, 0.2, { color: '#f3f1ec', scale: [0.42, 1, 1.4] }));
  uArms = pair(() => segment(B.uArmR[0], B.uArmR[1], B.upperArm - 0.04, { bulge: 0.003, peak: 0.45 }));
  fArms = pair(() => segment(B.fArmR[0], B.fArmR[1], B.forearm - 0.04, { bulge: 0.008, peak: 0.25 }));
  delts = pair(() => ball(B.delt));
  // Torso: chest wider than waist, flattened front to back.
  torso = segment(B.torsoR[0], B.torsoR[1], B.torso - 0.2, { bulge: B.torsoR[2], peak: 0.28, scale: B.torsoScale, regions: regionsFor(['lowerBack']) });
  pelvis = ball(0.12, { scale: B.pelvisScale });
  pecs = [0, 1].map(() => softHemi(B.chest.r * (B.top ? 1.04 : 1), B.chest.s, B.top || BODY));
  // Sporty crop top: a slightly larger copy of the torso, cut off below the ribs.
  top = null;
  if (B.top) {
    const len = B.torso - 0.2, mat = clayMat(B.top, len + B.torsoR[0] + B.torsoR[1]);
    mat.uniforms.uCut.value = 0.5; mat.side = DoubleSide;
    const m = new Mesh(taperGeo(B.torsoR[0], B.torsoR[1], len, B.torsoR[2], 0.28, 0.006), mat);
    m.matrixAutoUpdate = false; bodyRoot.add(m);
    top = { m, o: new Mesh(), scale: B.torsoScale };
  }
  biceps = [0, 1].map(() => softHemi(B.biceps, [1.9, 1.0, 0.7]));
  triceps = [0, 1].map(() => softHemi(B.triceps, [2.1, 0.95, 0.7]));
  calves = [0, 1].map(() => softHemi(B.calf, [1.9, 1.0, 0.65]));
  // Quads and hamstrings: long domes on the front and back of the thigh, tinted like the thigh itself.
  const whole = (m) => regionsFor([m]).map((r) => ({ ...r, side: 0, y0: -0.5, y1: 1.5 }));
  quads = [0, 1].map(() => softHemi(B.quad, [2.6, 0.85, 0.75], BODY, whole('quads')));
  hams = [0, 1].map(() => softHemi(B.ham, [3.1, 0.8, 0.75], BODY, whole('hamstrings')));
  lats = B.lat ? [0, 1].map(() => softHemi(B.lat[0], B.lat[1])) : null;
  // Glutes: domes whose flat face sits against the hip, facing between the torso's back and the thigh's back.
  glutes = pair(() => hemi(B.glute[0], { scale: B.glute[1], regions: regionsFor(['glutes']).map((r) => ({ ...r, side: 0 })) }));
  ankles = pair(() => ball(0.04, { scale: [1.05, 1, 1.15] }));
  neck = segment(B.neck, B.neck, 0.06);
  head = ball(B.head, { scale: [1.05, 1.12, 0.92] });
  hairCap = B.hair ? ball(B.head + 0.007, { color: B.hair, scale: [1.05, 1.12, 0.92] }) : null;
  pony = B.hair ? segment(0.032, 0.016, 0.13, { color: B.hair, bulge: 0.01, peak: 0.35 }) : null;
}
buildBody(BUILDS.male);

// Barbell
const bar = new Group(); root.add(bar);
const steel = clayMat('#a9b1bb');
const barMesh = new Mesh(new CylinderGeometry(0.016, 0.016, 1.9, 16), steel);
barMesh.rotation.x = Math.PI / 2; bar.add(barMesh);
const barOut = new Mesh(new CylinderGeometry(0.016 + OUT, 0.016 + OUT, 1.9 + 0.02, 16), outlineMat);
barOut.rotation.x = Math.PI / 2; bar.add(barOut);
const plateMat = clayMat('#e86a3e');
for (const s of [-1, 1]) {
  DEF.equipment[0].plates.forEach((r, i) => {
    const z = s * (0.58 + i * 0.055);
    const p = new Mesh(new CylinderGeometry(r, r, 0.045, 40), plateMat);
    p.rotation.x = Math.PI / 2; p.position.z = z; bar.add(p);
    const po = new Mesh(new CylinderGeometry(r + OUT, r + OUT, 0.045 + OUT * 2, 40), outlineMat);
    po.rotation.x = Math.PI / 2; po.position.z = z; bar.add(po);
  });
  const c = new Mesh(new CylinderGeometry(0.03, 0.03, 0.04, 20), steel);
  c.rotation.x = Math.PI / 2; c.position.z = s * 0.53; bar.add(c);
}

// Hands: built once in the bar's own frame, since a grip doesn't move relative to the bar.
// Angles go around the bar axis: 0 = front (+x), 90 = up, 180 = back.
const BAR_R = 0.016, HAND_OUT = 0.005;
const radial = (deg, r, z) => V(Math.cos(rad(deg)) * r, Math.sin(rad(deg)) * r, z);
function staticSeg(a, b, r1, r2, front, scale = [1, 1, 1]) {
  const len = Math.max(a.distanceTo(b), 0.001);
  const m = new Mesh(taperGeo(r1, r2, len), clayMat(BODY, len + r1 + r2));
  const o = new Mesh(taperGeo(r1, r2, len, 0, 0.4, HAND_OUT), outlineMat);
  const seg = { m, o, scale };
  m.matrixAutoUpdate = o.matrixAutoUpdate = false;
  bar.add(o, m);
  place(seg, a, b, front);
  return seg;
}
const GRIP = { palm: 150, wrist: 256 }; // wrist under the bar, straight line from forearm to knuckles
const FINGERS = [ // z offset toward the body's midline (index) to outside (pinky), wrap angles
  { z: -0.027, r: 0.0095, a: [150, 88, 18, -38] },
  { z: -0.009, r: 0.0098, a: [150, 84, 12, -46] },
  { z: 0.009, r: 0.0094, a: [150, 88, 20, -34] },
  { z: 0.026, r: 0.0085, a: [150, 98, 40, -6] },
];
const wristLocal = [];
for (const side of [-1, 1]) {
  const hz = side * DEF.constraints[1].width;
  const inward = -side; // toward the midline
  const W = radial(GRIP.wrist, 0.072, hz);
  const K = radial(GRIP.palm, BAR_R + 0.014, hz);
  wristLocal.push(W);
  const out = radial((GRIP.palm + GRIP.wrist) / 2, 1, 0);
  staticSeg(W, K, 0.027, 0.029, out, [0.5, 1, 1.38]);
  for (const f of FINGERS) {
    const pts = f.a.map((deg, k) => radial(deg, BAR_R + f.r + (k === 0 ? 0.006 : 0.0005), hz + side * f.z));
    for (let k = 0; k < 3; k++) {
      const outward = radial((f.a[k] + f.a[k + 1]) / 2, 1, 0);
      staticSeg(pts[k], pts[k + 1], f.r, f.r * 0.92, outward);
    }
  }
  // Thumb: from the palm's lower inner corner, wrapping under the bar toward the fingers.
  const t0 = radial(212, BAR_R + 0.026, hz + inward * 0.036);
  const t1 = radial(268, BAR_R + 0.012, hz + inward * 0.034);
  const t2 = radial(325, BAR_R + 0.011, hz + inward * 0.03);
  staticSeg(t0, t1, 0.0125, 0.0112, radial(240, 1, 0));
  staticSeg(t1, t2, 0.0112, 0.0098, radial(296, 1, 0));
}

// Floor: soft shadow + faint grid
const sh = document.createElement('canvas'); sh.width = sh.height = 128;
const sg = sh.getContext('2d'); const sgr = sg.createRadialGradient(64, 64, 4, 64, 64, 64);
sgr.addColorStop(0, 'rgba(0,0,0,0.35)'); sgr.addColorStop(1, 'rgba(0,0,0,0)');
sg.fillStyle = sgr; sg.fillRect(0, 0, 128, 128);
const shadow = new Mesh(new PlaneGeometry(1.3, 1.0), new MeshBasicMaterial({ map: new CanvasTexture(sh), transparent: true, depthWrite: false }));
shadow.rotation.x = -Math.PI / 2; shadow.position.set(0.02, 0.001, 0); scene.add(shadow);
const grid = new GridHelper(4, 16, 0x8892a0, 0x8892a0);
grid.material.transparent = true; grid.material.opacity = 0.18; scene.add(grid);

// ---------- Generator: pose from depth u in [0,1] with constraints ----------
const ANKLE_Y = 0.085, MIDFOOT_X = 0.03;
const st = DEF.stance;
const bc = DEF.constraints[0];

function twoBone(root, target, l1, l2, pole) {
  const d = target.clone().sub(root); let dist = d.length();
  dist = Math.min(dist, l1 + l2 - 1e-4); d.normalize();
  const a = (l1 * l1 + dist * dist - l2 * l2) / (2 * dist);
  const h = Math.sqrt(Math.max(l1 * l1 - a * a, 0));
  const p = pole.clone().addScaledVector(d, -pole.dot(d)).normalize();
  return root.clone().addScaledVector(d, a).addScaledVector(p, h);
}

function pose(u) {
  const s = rad(lerp(DEF.keys.shin[0], DEF.keys.shin[1], u));
  const th = rad(lerp(DEF.keys.thigh[0], DEF.keys.thigh[1], u));
  const knee2 = [B.shin * Math.sin(s), ANKLE_Y + B.shin * Math.cos(s)];
  const hip2 = [knee2[0] - B.thigh * Math.sin(th), knee2[1] + B.thigh * Math.cos(th)];
  // Constraint: bar stays over midfoot. Solve torso lean by bisection.
  const barX = (phi) => hip2[0] + (B.torso - 0.04) * Math.sin(phi) - bc.backOffset * Math.cos(phi);
  let lo = rad(-10), hi = rad(80);
  for (let i = 0; i < 30; i++) { const m = (lo + hi) / 2; (barX(m) < MIDFOOT_X ? lo = m : hi = m); }
  const phi = (lo + hi) / 2;
  const ax = V(Math.sin(phi), Math.cos(phi), 0);         // torso axis, hip -> shoulder
  const back = V(-Math.cos(phi), Math.sin(phi), 0);
  const front = back.clone().negate();
  const H = V(hip2[0], hip2[1], 0);
  const Sh = H.clone().addScaledVector(ax, B.torso);
  const barP = H.clone().addScaledVector(ax, B.torso - 0.04).addScaledVector(back, bc.backOffset);
  return { u, s, th, knee2, hip2, H, Sh, ax, front, barP };
}

const up = V(0, 1, 0), fwd = V(1, 0, 0);
function apply(p) {
  const { H, Sh, ax, front, barP, knee2, u } = p;
  const back = front.clone().negate();
  // The spine sits behind the body's centre line, so the flesh is drawn slightly forward of the skeleton.
  const fo = front.clone().multiplyScalar(0.035);
  place(torso, Sh.clone().addScaledVector(ax, -0.06).add(fo), H.clone().addScaledVector(ax, 0.16).add(fo), front);
  if (top) place(top, Sh.clone().addScaledVector(ax, -0.06).add(fo), H.clone().addScaledVector(ax, 0.16).add(fo), front);
  // Pelvis sits a touch behind the belly line so it fills the hips without pushing the lower abdomen out.
  setFrame(pelvis, H.clone().addScaledVector(ax, 0.04).addScaledVector(front, 0.005), ax, front);
  [-1, 1].forEach((side, i) => {
    const hip = V(H.x, H.y, side * B.hipZ);
    const knee = V(knee2[0], knee2[1], side * (st.ankleZ + st.kneeOut * u));
    const ankle = V(0, ANKLE_Y, side * st.ankleZ);
    const rot = (a, b) => { const d = b.clone().sub(a); return V(-d.y, d.x, 0); };
    place(thighs[i], hip, knee, rot(hip, knee));
    const tdir = knee.clone().sub(hip).normalize();
    const qDir = rot(hip, knee).normalize();
    setFrame(quads[i], hip.clone().lerp(knee, 0.52).addScaledVector(qDir, B.quad * 0.32), qDir, tdir);
    setFrame(hams[i], hip.clone().lerp(knee, 0.5).addScaledVector(qDir, -B.ham * 0.32), qDir.clone().negate(), tdir);
    place(shins[i], knee, ankle, rot(knee, ankle));
    const sd = ankle.clone().sub(knee).normalize();
    const calfDir = rot(knee, ankle).normalize().negate();
    setFrame(calves[i], knee.clone().lerp(ankle, 0.3).addScaledVector(calfDir, B.calf * 0.17), calfDir, sd);
    place(shoes[i], V(-0.04, 0.05, side * (st.ankleZ + 0.004)), V(0.15, 0.04, side * (st.ankleZ + 0.03)), up);
    place(soles[i], V(-0.055, 0.016, side * (st.ankleZ + 0.004)), V(0.165, 0.016, side * (st.ankleZ + 0.032)), up);
    setFrame(ankles[i], ankle, up, fwd);
    const td = knee.clone().sub(hip).normalize();
    const thighBack = V(td.y, -td.x, 0).normalize();
    const gDir = back.clone().multiplyScalar(0.8).addScaledVector(thighBack, 1.2).normalize();
    const gc = hip.clone().add(V(0, 0, -side * 0.035)).addScaledVector(gDir, 0.045).addScaledVector(td, 0.06);
    setFrame(glutes[i], gc, gDir, ax);
    const shoulder = Sh.clone().addScaledVector(ax, -0.05).add(fo).add(V(0, 0, side * B.shoulderZ));
    setFrame(delts[i], shoulder, ax, front);
    const lat = V(0, 0, side);
    // Pecs: big domes set deep in the chest so only a shallow curve breaks the surface.
    const C = B.chest;
    setFrame(pecs[i], Sh.clone().addScaledVector(ax, -C.at).add(fo).addScaledVector(front, C.depth).addScaledVector(lat, C.out),
      front.clone().addScaledVector(lat, 0.15).addScaledVector(ax, 0.1), ax);
    if (lats) setFrame(lats[i], Sh.clone().addScaledVector(ax, -0.13).add(fo).addScaledVector(back, 0.045).addScaledVector(lat, B.shoulderZ - 0.055),
      back.clone().addScaledVector(lat, 0.8), ax.clone().addScaledVector(lat, 0.45));
    const hand = barP.clone().add(wristLocal[i]);
    // Elbows point down along the torso (toward the hips), not toward the floor, so they stay tucked as he leans.
    const pole = ax.clone().negate().addScaledVector(back, 0.3).add(V(0, 0, side * 0.3));
    const elbow = twoBone(shoulder, hand, B.upperArm, B.forearm, pole);
    place(uArms[i], shoulder, elbow, fwd);
    place(fArms[i], elbow, hand, fwd);
    // Biceps face the forearm (the inside of the elbow); triceps face the other way.
    const ua = elbow.clone().sub(shoulder).normalize();
    const fa = hand.clone().sub(elbow).normalize();
    const bDir = fa.clone().addScaledVector(ua, -fa.dot(ua)).normalize();
    const uaAt = (t) => shoulder.clone().lerp(elbow, t);
    setFrame(biceps[i], uaAt(0.55).addScaledVector(bDir, B.biceps * 0.27), bDir, ua);
    setFrame(triceps[i], uaAt(0.42).addScaledVector(bDir, -B.triceps * 0.28), bDir.clone().negate(), ua);
  });
  const neckDir = ax.clone().add(V(0, 0.9, 0)).normalize();
  const neckBase = Sh.clone().addScaledVector(ax, 0.02).add(fo);
  place(neck, neckBase, neckBase.clone().addScaledVector(neckDir, 0.1), front);
  const hp = Sh.clone().addScaledVector(neckDir, 0.2).addScaledVector(front, 0.025).add(fo);
  setFrame(head, hp, neckDir, front);
  if (hairCap) {
    // Hair: a cap over the top and back of the head, and a ponytail hanging from the crown.
    // Same shape as the head, nudged back and up so the face stays clear.
    setFrame(hairCap, hp.clone().addScaledVector(back, 0.016).addScaledVector(neckDir, 0.01), neckDir, front);
    const ponyTop = hp.clone().addScaledVector(neckDir, 0.045).addScaledVector(back, B.head * 0.95);
    const ponyEnd = ponyTop.clone().addScaledVector(back, 0.05).add(V(0, -0.15, 0));
    place(pony, ponyTop, ponyEnd, back);
  }
  bar.position.copy(barP);
  shadow.position.x = H.x * 0.4 + 0.02;
}

// ---------- Tempo ----------
const T = DEF.tempo, CYCLE = T.down + T.bottom + T.up + T.top;
const ease = (x) => x < 0.5 ? 2 * x * x : 1 - (-2 * x + 2) ** 2 / 2;
function phase(t) {
  t %= CYCLE;
  if (t < T.down) return { u: ease(t / T.down), effort: 0.45 };
  t -= T.down; if (t < T.bottom) return { u: 1, effort: 0.7 };
  t -= T.bottom; if (t < T.up) return { u: 1 - ease(t / T.up), effort: 1 };
  return { u: 0, effort: 0.25 };
}

// ---------- UI ----------
let speed = 1, playing = true, clock = 0, last = performance.now(), pulse = 0;
const $ = (id) => document.getElementById(id);
$('muscles').addEventListener('click', (e) => {
  const on = e.currentTarget.getAttribute('aria-pressed') !== 'true';
  e.currentTarget.setAttribute('aria-pressed', on); shared.uOn.value = on ? 1 : 0;
  $('legend').hidden = !on;
});
document.querySelectorAll('[data-build]').forEach((b) => b.addEventListener('click', () => {
  document.querySelectorAll('[data-build]').forEach((x) => x.setAttribute('aria-pressed', x === b));
  buildBody(BUILDS[b.dataset.build]);
}));
$('play').addEventListener('click', (e) => {
  playing = !playing; e.currentTarget.textContent = playing ? 'Pause' : 'Play';
});
$('speed').addEventListener('click', (e) => {
  speed = speed === 1 ? 0.5 : 1; e.currentTarget.textContent = speed === 1 ? 'Speed 1×' : 'Speed ½×';
});
document.querySelectorAll('[data-view]').forEach((b) => b.addEventListener('click', () => {
  controls.autoRotate = false; setView(b.dataset.view);
}));
$('copy').addEventListener('click', async (e) => {
  try { await navigator.clipboard.writeText($('json').textContent); e.target.textContent = 'Copied'; }
  catch { e.target.textContent = 'Copy blocked'; }
  setTimeout(() => (e.target.textContent = 'Copy'), 1500);
});
if (matchMedia('(prefers-reduced-motion: reduce)').matches) controls.autoRotate = false;

function frame(now) {
  const dt = Math.min((now - last) / 1000, 0.05); last = now;
  if (playing) clock += dt * speed;
  const ph = phase(clock);
  pulse += (ph.effort - pulse) * Math.min(1, dt * 6);
  shared.uPulse.value = pulse;
  apply(pose(ph.u));
  controls.update();
  renderer.render(scene, camera);
  requestAnimationFrame(frame);
}
resize(); setView('threeq');
requestAnimationFrame(frame);
