import {
  WebGLRenderer, Scene, PerspectiveCamera, CapsuleGeometry, SphereGeometry, CylinderGeometry,
  ShaderMaterial, MeshBasicMaterial, LatheGeometry, Vector2, Mesh, Matrix4, Vector3, Color, CanvasTexture, BackSide, DoubleSide,
  PlaneGeometry, GridHelper, Group, SRGBColorSpace, BoxGeometry,
} from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';

// ---------- The exercise file (this is all that ships per exercise) ----------
const DEF = {
  id: 'leg-press',
  equipment: [{ type: 'legPress45', rail: 45, plates: [0.225, 0.2] }],
  body: { shin: 0.43, thigh: 0.45, torso: 0.48, upperArm: 0.29, forearm: 0.26 },
  seat: { hip: [0, 0.55], backrest: 45 },
  feet: { width: 0.16, belowHipLine: 0.1 },
  keys: { hipToAnkle: [0.84, 0.47] },
  constraints: [{ feet: 'flatOnPlate' }, { hands: 'onHandles', width: 0.27 }],
  tempo: { down: 2.0, bottom: 0.3, up: 1.3, top: 0.6 },
  muscles: { primary: ['quads'], secondary: ['glutes', 'hamstrings'] },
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
controls.target.set(0.25, 0.65, 0);
controls.enableDamping = true;
window.__dbg = { camera, controls };
controls.enablePan = false;
controls.minDistance = 2.2; controls.maxDistance = 8.5;
controls.maxPolarAngle = Math.PI * 0.52;
controls.autoRotate = true; controls.autoRotateSpeed = 1.2;
renderer.domElement.addEventListener('pointerdown', () => { controls.autoRotate = false; });

const VIEWS = { front: [1, 0.75, 0], side: [0.1, 0.22, 1], threeq: [0.75, 0.55, 1] };
function setView(k) {
  const tan = Math.tan((camera.fov * Math.PI) / 360);
  const d = Math.min(7.5, Math.max(3.4, (k === 'front' ? 0.95 : 1.15) / (tan * Math.max(camera.aspect, 0.3))));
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
uniform vec3 uDark; uniform vec3 uLight;
varying vec3 vN; varying vec3 vLN; varying float vY;
float region(vec4 r, float t){
  if (r.w <= 0.0) return 0.0;
  float side = r.x == 0.0 ? 1.0 : smoothstep(0.05, 0.45, r.x * normalize(vLN).x);
  float along = smoothstep(r.y - 0.06, r.y + 0.06, t) * (1.0 - smoothstep(r.z - 0.06, r.z + 0.06, t));
  return side * along * r.w;
}
void main(){
  float t = clamp(vY / uLen + 0.5, 0.0, 1.0);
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
    uniforms: { ...shared, uColor: { value: new Color(color) }, uLen: { value: len },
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
  root.add(o, m);
  return { m, o, scale };
}
function ball(radius, opts = {}) {
  const { color = BODY, regions = [], scale = [1, 1, 1] } = opts;
  const m = new Mesh(new SphereGeometry(radius, 28, 20), clayMat(color, radius * 2, regions));
  const o = new Mesh(new SphereGeometry(radius + OUT, 28, 20), outlineMat);
  m.matrixAutoUpdate = o.matrixAutoUpdate = false;
  root.add(o, m); return { m, o, scale };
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

const B = DEF.body;
const pair = (f) => [f(), f()];
const thighs = pair(() => segment(0.088, 0.056, B.thigh - 0.05, { bulge: 0.01, peak: 0.3, regions: regionsFor(['quads', 'hamstrings']) }));
const shins = pair(() => segment(0.054, 0.034, B.shin - 0.05, { bulge: 0.004, peak: 0.25 }));
// Simple sneakers: a graphite upper on a white sole.
const shoes = pair(() => segment(0.042, 0.036, 0.17, { color: '#4b515d', scale: [0.82, 1, 1.25] }));
const soles = pair(() => segment(0.034, 0.034, 0.2, { color: '#f3f1ec', scale: [0.42, 1, 1.4] }));
const uArms = pair(() => segment(0.05, 0.04, B.upperArm - 0.04, { bulge: 0.003, peak: 0.45 }));
const fArms = pair(() => segment(0.043, 0.03, B.forearm - 0.04, { bulge: 0.008, peak: 0.25 }));
const delts = pair(() => ball(0.068));
// Torso: chest wider than waist, flattened front to back.
const torso = segment(0.125, 0.115, B.torso - 0.2, { bulge: 0.035, peak: 0.28, scale: [0.82, 1, 1.32], regions: regionsFor(['lowerBack']) });
const pelvis = ball(0.12, { scale: [0.95, 0.9, 1.35] });
function hemi(radius, opts = {}) {
  const { color = BODY, regions = [], scale = [1, 1, 1] } = opts;
  const m = new Mesh(new SphereGeometry(radius, 28, 14, 0, Math.PI * 2, 0, Math.PI / 2), clayMat(color, radius * 2, regions));
  const o = new Mesh(new SphereGeometry(radius + OUT, 28, 14, 0, Math.PI * 2, 0, Math.PI / 2), outlineMat);
  m.matrixAutoUpdate = o.matrixAutoUpdate = false;
  root.add(o, m); return { m, o, scale };
}
// Pecs and lats: soft domes with no outline, so they read as muscle definition on the torso.
function softHemi(radius, scale) {
  const mat = clayMat(BODY, radius * 2); mat.side = DoubleSide;
  const m = new Mesh(new SphereGeometry(radius, 28, 14, 0, Math.PI * 2, 0, Math.PI / 2), mat);
  const o = new Mesh();
  m.matrixAutoUpdate = o.matrixAutoUpdate = false;
  root.add(m); return { m, o, scale };
}
const pecs = [0, 1].map(() => softHemi(0.13, [0.85, 0.62, 1.0]));
const biceps = [0, 1].map(() => softHemi(0.045, [1.9, 0.65, 1.0]));
const triceps = [0, 1].map(() => softHemi(0.046, [2.1, 0.6, 1.0]));
const calves = [0, 1].map(() => softHemi(0.058, [1.9, 0.85, 0.8]));
const lats = [0, 1].map(() => softHemi(0.115, [1.5, 0.42, 0.78]));
// Glutes: domes whose flat face sits against the hip, facing between the torso's back and the thigh's back.
const glutes = pair(() => hemi(0.105, { scale: [1.12, 0.78, 0.82], regions: regionsFor(['glutes']).map((r) => ({ ...r, side: 0 })) }));
const ankles = pair(() => ball(0.04, { scale: [1.05, 1, 1.15] }));
const neck = segment(0.05, 0.05, 0.06);
const head = ball(0.1, { scale: [1.05, 1.12, 0.92] });


// ---------- Machine: 45 degree plate-loaded leg press ----------
const R2 = Math.SQRT1_2;
const rail = V(R2, R2, 0);        // sled travel direction (up and away from the lifter)
const plateUp = V(-R2, R2, 0);    // along the footplate face, heel to toe
const toLifter = rail.clone().negate();
const BETA = rad(DEF.seat.backrest);
const H0 = V(DEF.seat.hip[0], DEF.seat.hip[1], 0);
const AX = V(-Math.sin(BETA), Math.cos(BETA), 0);      // torso axis, hip -> shoulder (reclined)
const FRONT = V(Math.cos(BETA), Math.sin(BETA), 0);    // the chest faces up and toward the sled
const BACKV = FRONT.clone().negate();

const frameMat = clayMat('#5a6170'), padMat = clayMat('#2f3440'), steel = clayMat('#a9b1bb'), plateMat = clayMat('#e86a3e');
function box(w, h, d, mat, parent = root) {
  const m = new Mesh(new BoxGeometry(w, h, d), mat);
  const o = new Mesh(new BoxGeometry(w + OUT * 2, h + OUT * 2, d + OUT * 2), outlineMat);
  parent.add(o, m); return { m, o };
}
function rod(a, b, r, mat, parent = root) {
  const len = a.distanceTo(b);
  const g = new Group(); parent.add(g);
  const m = new Mesh(new CylinderGeometry(r, r, len, 16), mat);
  const o = new Mesh(new CylinderGeometry(r + OUT, r + OUT, len + OUT * 2, 16), outlineMat);
  g.add(o, m);
  g.position.copy(a).add(b).multiplyScalar(0.5);
  g.quaternion.setFromUnitVectors(V(0, 1, 0), b.clone().sub(a).normalize());
  return g;
}
function orient(obj, xDir, yDir, pos) {
  const x = xDir.clone().normalize(), y = yDir.clone().normalize(), z = x.clone().cross(y);
  obj.quaternion.setFromRotationMatrix(new Matrix4().makeBasis(x, y, z));
  obj.position.copy(pos);
}
// Pads: backrest behind the torso, seat under the hips.
{
  const back = new Group(); root.add(back); box(0.07, 0.78, 0.42, padMat, back);
  orient(back, FRONT, AX, H0.clone().addScaledVector(AX, 0.36).addScaledVector(BACKV, 0.135));
  const seat = new Group(); root.add(seat); box(0.4, 0.07, 0.42, padMat, seat);
  orient(seat, V(Math.cos(rad(18)), Math.sin(rad(18)), 0), V(-Math.sin(rad(18)), Math.cos(rad(18)), 0), H0.clone().add(V(0.06, -0.13, 0)));
}
// Base frame and rails.
for (const z of [-0.3, 0.3]) {
  rod(V(-0.75, 0.04, z), V(1.25, 0.04, z), 0.035, frameMat);
  rod(V(0.0, 0.04, z), V(0.06, 0.38, z), 0.03, frameMat);              // seat post
  rod(V(-0.55, 0.04, z), V(-0.5, 0.62, z), 0.03, frameMat);            // backrest post
  rod(V(0.15, 0.25, z), V(1.15, 1.25, z), 0.03, steel);                // rail
  rod(V(1.15, 0.04, z), V(1.15, 1.25, z), 0.035, frameMat);            // rail upright
}
rod(V(-0.75, 0.04, -0.3), V(-0.75, 0.04, 0.3), 0.035, frameMat);
rod(V(1.25, 0.04, -0.3), V(1.25, 0.04, 0.3), 0.035, frameMat);
// Sled: footplate on a carriage that rides the rails, with a plate horn on each side.
const sled = new Group(); root.add(sled);
{
  const plate = new Group(); sled.add(plate); box(0.035, 0.56, 0.62, clayMat('#9aa2ad'), plate);
  orient(plate, rail, plateUp, V(0.0175, 0, 0).applyAxisAngle(V(0, 0, 1), Math.PI / 4));
  for (const z of [-1, 1]) {
    const hornA = V(0, 0, z * 0.34), hornB = V(0, 0, z * 0.52);
    const base = rail.clone().multiplyScalar(0.12).addScaledVector(plateUp, -0.12);
    rod(base.clone().add(hornA), base.clone().add(hornB), 0.025, steel, sled);
    DEF.equipment[0].plates.forEach((r, i) => {
      const p = new Group(); sled.add(p);
      const pm = new Mesh(new CylinderGeometry(r, r, 0.045, 40), plateMat);
      const po = new Mesh(new CylinderGeometry(r + OUT, r + OUT, 0.045 + OUT * 2, 40), outlineMat);
      p.add(po, pm); p.rotation.x = Math.PI / 2;
      p.position.copy(base).add(V(0, 0, z * (0.39 + i * 0.055)));
    });
    // Carriage arms down to the rail.
    const c0 = rail.clone().multiplyScalar(0.06).add(V(0, 0, z * 0.3));
    rod(c0, c0.clone().addScaledVector(plateUp, -0.22), 0.022, frameMat, sled);
    rod(c0.clone().addScaledVector(plateUp, 0.22), c0.clone().addScaledVector(plateUp, -0.22), 0.022, frameMat, sled);
  }
}
// Handles beside the seat, with the same grip as the barbell (built in the handle's frame).
const BAR_R = 0.016, HAND_OUT = 0.005;
const radial = (deg, r, z) => V(Math.cos(rad(deg)) * r, Math.sin(rad(deg)) * r, z);
const grips = new Group(); root.add(grips);
const HANDLE = H0.clone().add(V(0.02, -0.04, 0));
grips.position.copy(HANDLE);
for (const z of [-1, 1]) {
  const g = new Mesh(new CylinderGeometry(BAR_R, BAR_R, 0.16, 16), steel);
  const go = new Mesh(new CylinderGeometry(BAR_R + OUT, BAR_R + OUT, 0.16 + OUT * 2, 16), outlineMat);
  g.rotation.x = go.rotation.x = Math.PI / 2; g.position.z = go.position.z = z * 0.29;
  grips.add(go, g);
  rod(HANDLE.clone().add(V(0, 0, z * 0.37)), V(0.06, 0.3, z * 0.3), 0.018, frameMat);
}
function staticSeg(a, b, r1, r2, front, scale = [1, 1, 1]) {
  const len = Math.max(a.distanceTo(b), 0.001);
  const m = new Mesh(taperGeo(r1, r2, len), clayMat(BODY, len + r1 + r2));
  const o = new Mesh(taperGeo(r1, r2, len, 0, 0.4, HAND_OUT), outlineMat);
  const seg = { m, o, scale };
  m.matrixAutoUpdate = o.matrixAutoUpdate = false;
  grips.add(o, m);
  place(seg, a, b, front);
  return seg;
}
const GRIP = { palm: 150, wrist: 256 };
const FINGERS = [
  { z: -0.027, r: 0.0095, a: [150, 88, 18, -38] },
  { z: -0.009, r: 0.0098, a: [150, 84, 12, -46] },
  { z: 0.009, r: 0.0094, a: [150, 88, 20, -34] },
  { z: 0.026, r: 0.0085, a: [150, 98, 40, -6] },
];
const wristLocal = [];
for (const side of [-1, 1]) {
  const hz = side * DEF.constraints[1].width;
  const inward = -side;
  const W = radial(GRIP.wrist, 0.072, hz);
  const K = radial(GRIP.palm, BAR_R + 0.014, hz);
  wristLocal.push(W);
  staticSeg(W, K, 0.027, 0.029, radial((GRIP.palm + GRIP.wrist) / 2, 1, 0), [0.5, 1, 1.38]);
  for (const f of FINGERS) {
    const pts = f.a.map((deg, k) => radial(deg, BAR_R + f.r + (k === 0 ? 0.006 : 0.0005), hz + side * f.z));
    for (let k = 0; k < 3; k++) staticSeg(pts[k], pts[k + 1], f.r, f.r * 0.92, radial((f.a[k] + f.a[k + 1]) / 2, 1, 0));
  }
  const t0 = radial(212, BAR_R + 0.026, hz + inward * 0.036);
  const t1 = radial(268, BAR_R + 0.012, hz + inward * 0.034);
  const t2 = radial(325, BAR_R + 0.011, hz + inward * 0.03);
  staticSeg(t0, t1, 0.0125, 0.0112, radial(240, 1, 0));
  staticSeg(t1, t2, 0.0112, 0.0098, radial(296, 1, 0));
}
// Turn the grip so the wrist points back toward the shoulder (the handle sits below and ahead of it).
{
  const sh = H0.clone().addScaledVector(AX, DEF.body.torso - 0.05);
  const d = sh.clone().sub(HANDLE);
  grips.rotation.z = Math.atan2(d.y, d.x) - rad(GRIP.wrist) - rad(25);
}
grips.updateMatrixWorld(true);

// Floor: soft shadow + faint grid
const sh = document.createElement('canvas'); sh.width = sh.height = 128;
const sg = sh.getContext('2d'); const sgr = sg.createRadialGradient(64, 64, 4, 64, 64, 64);
sgr.addColorStop(0, 'rgba(0,0,0,0.35)'); sgr.addColorStop(1, 'rgba(0,0,0,0)');
sg.fillStyle = sgr; sg.fillRect(0, 0, 128, 128);
const shadow = new Mesh(new PlaneGeometry(2.6, 1.2), new MeshBasicMaterial({ map: new CanvasTexture(sh), transparent: true, depthWrite: false }));
shadow.rotation.x = -Math.PI / 2; shadow.position.set(0.02, 0.001, 0); scene.add(shadow);
const grid = new GridHelper(4, 16, 0x8892a0, 0x8892a0);
grid.material.transparent = true; grid.material.opacity = 0.18; scene.add(grid);

// ---------- Generator: pose from depth u in [0,1] with constraints ----------
const fe = DEF.feet;
function twoBone(root, target, l1, l2, pole) {
  const d = target.clone().sub(root); let dist = d.length();
  dist = Math.min(dist, l1 + l2 - 1e-4); d.normalize();
  const a = (l1 * l1 + dist * dist - l2 * l2) / (2 * dist);
  const h = Math.sqrt(Math.max(l1 * l1 - a * a, 0));
  const p = pole.clone().addScaledVector(d, -pole.dot(d)).normalize();
  return root.clone().addScaledVector(d, a).addScaledVector(p, h);
}


function pose(u) {
  const d = lerp(DEF.keys.hipToAnkle[0], DEF.keys.hipToAnkle[1], u);
  // Ankles ride a line parallel to the rail, a little below the hip line; solve how far along it.
  const e = fe.belowHipLine;
  const s = Math.sqrt(Math.max(d * d - e * e, 0));
  const ankleC = H0.clone().addScaledVector(rail, s).addScaledVector(plateUp, -e);
  return { u, H: H0, Sh: H0.clone().addScaledVector(AX, DEF.body.torso), ax: AX, front: FRONT, ankleC, s };
}

const up = V(0, 1, 0), fwd = V(1, 0, 0);
function apply(p) {
  const { H, Sh, ax, front, ankleC, u } = p;
  const back = front.clone().negate();
  const fo = front.clone().multiplyScalar(0.035);
  place(torso, Sh.clone().addScaledVector(ax, -0.06).add(fo), H.clone().addScaledVector(ax, 0.16).add(fo), front);
  setFrame(pelvis, H.clone().addScaledVector(ax, 0.04).add(fo), ax, front);
  // Footplate surface sits under the soles: ankle is 0.085 off the plate.
  const plateC = ankleC.clone().addScaledVector(rail, 0.085);
  sled.position.copy(plateC);
  const onPlate = (a, h, z) => ankleC.clone().addScaledVector(rail, 0.085).addScaledVector(plateUp, a).addScaledVector(toLifter, h).add(V(0, 0, z));
  [-1, 1].forEach((side, i) => {
    const hip = V(H.x, H.y, side * 0.1);
    const ankle = ankleC.clone().add(V(0, 0, side * fe.width));
    const pole = V(-0.25, 1, side * 0.35);
    const knee = twoBone(hip, ankle, B.thigh, B.shin, pole);
    const rot = (a, b) => { const d = b.clone().sub(a); return V(-d.y, d.x, 0); };
    place(thighs[i], hip, knee, rot(hip, knee));
    place(shins[i], knee, ankle, rot(knee, ankle));
    const sd = ankle.clone().sub(knee).normalize();
    const calfDir = rot(knee, ankle).normalize().negate();
    setFrame(calves[i], knee.clone().lerp(ankle, 0.3).addScaledVector(calfDir, 0.022), calfDir, sd);
    const z = side * fe.width;
    place(shoes[i], onPlate(-0.04, 0.05, z + side * 0.004), onPlate(0.15, 0.04, z + side * 0.03), toLifter);
    place(soles[i], onPlate(-0.055, 0.016, z + side * 0.004), onPlate(0.165, 0.016, z + side * 0.032), toLifter);
    setFrame(ankles[i], ankle, plateUp, rail);
    const td = knee.clone().sub(hip).normalize();
    const thighBack = V(td.y, -td.x, 0).normalize();
    const gDir = back.clone().multiplyScalar(0.8).addScaledVector(thighBack, 1.2).normalize();
    const gc = hip.clone().add(V(0, 0, -side * 0.035)).addScaledVector(gDir, 0.045).addScaledVector(td, 0.06);
    setFrame(glutes[i], gc, gDir, ax);
    const shoulder = Sh.clone().addScaledVector(ax, -0.05).add(fo).add(V(0, 0, side * 0.19));
    setFrame(delts[i], shoulder, ax, front);
    const lat = V(0, 0, side);
    setFrame(pecs[i], Sh.clone().addScaledVector(ax, -0.085).add(fo).addScaledVector(front, 0.045).addScaledVector(lat, 0.075),
      front.clone().addScaledVector(lat, 0.15).addScaledVector(ax, 0.1), ax);
    setFrame(lats[i], Sh.clone().addScaledVector(ax, -0.13).add(fo).addScaledVector(back, 0.045).addScaledVector(lat, 0.135),
      back.clone().addScaledVector(lat, 0.8), ax.clone().addScaledVector(lat, 0.45));
    const hand = wristLocal[i].clone().applyMatrix4(grips.matrixWorld);
    // Arms run down the sides of the torso, elbows slightly out.
    const armPole = ax.clone().negate().addScaledVector(back, 0.2).add(V(0, 0, side * 0.8));
    const elbow = twoBone(shoulder, hand, B.upperArm, B.forearm, armPole);
    place(uArms[i], shoulder, elbow, fwd);
    place(fArms[i], elbow, hand, fwd);
    const ua = elbow.clone().sub(shoulder).normalize();
    const fa = hand.clone().sub(elbow).normalize();
    const bDir = fa.clone().addScaledVector(ua, -fa.dot(ua)).normalize();
    const uaAt = (t) => shoulder.clone().lerp(elbow, t);
    setFrame(biceps[i], uaAt(0.55).addScaledVector(bDir, 0.033), bDir, ua);
    setFrame(triceps[i], uaAt(0.42).addScaledVector(bDir, -0.036), bDir.clone().negate(), ua);
  });
  // Head rests on the pad, chin slightly tucked.
  const neckDir = ax.clone().addScaledVector(front, 0.35).normalize();
  const neckBase = Sh.clone().addScaledVector(ax, 0.02).add(fo);
  place(neck, neckBase, neckBase.clone().addScaledVector(neckDir, 0.1), front);
  const hp = Sh.clone().addScaledVector(neckDir, 0.2).addScaledVector(front, 0.01).add(fo);
  setFrame(head, hp, neckDir, front);
  shadow.position.x = 0.2;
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
