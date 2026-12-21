import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// ════════════════════════════════════════════════════════════════
//  พื้นฐาน
// ════════════════════════════════════════════════════════════════
const $ = (id) => document.getElementById(id);
const PARAMS = new URLSearchParams(location.search);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const num = (v, d = 0) => v == null || isNaN(v) ? '—' : Number(v).toLocaleString('th-TH', { maximumFractionDigits: d, minimumFractionDigits: d });
const LAT = 6.43, LON = 101.82;   // นราธิวาส — มุมดวงอาทิตย์จริง

// คุณภาพ: 0 = 省 ประหยัด, 1 = 中 สมดุล (ค่าเริ่มต้น), 2 = 精 สวยสุด
const QN = ['省', '中', '精'];
let Q = PARAMS.get('q') === 'eco' ? 0 : PARAMS.get('q') === 'hq' ? 2 : Number(localStorage.getItem('wuxia.q') ?? 1);
if (![0, 1, 2].includes(Q)) Q = 1;
const QP = [
  { dpr: 1, fps: 24, grass: 1400, petals: 160, aa: false, shadows: false },
  { dpr: 1.25, fps: 30, grass: 3200, petals: 360, aa: true, shadows: false },
  { dpr: 2, fps: 60, grass: 5600, petals: 640, aa: true, shadows: true },
][Q];
$('t-qv').textContent = QN[Q];

const renderer = new THREE.WebGLRenderer({ canvas: $('gl'), antialias: QP.aa, powerPreference: 'high-performance' });
let dprNow = Math.min(devicePixelRatio || 1, QP.dpr);
renderer.setPixelRatio(dprNow);
renderer.setSize(innerWidth, innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
if (QP.shadows) { renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap; renderer.shadowMap.autoUpdate = false; }

const scene = new THREE.Scene();
scene.fog = new THREE.Fog(0xdfe6df, 90, 420);
const camera = new THREE.PerspectiveCamera(40, innerWidth / innerHeight, 0.5, 1800);
const HOME_CAM = new THREE.Vector3(124, 100, 138), HOME_TGT = new THREE.Vector3(-2, 0, -2);
if (PARAMS.get('cam')) {
  const c = PARAMS.get('cam').split(',').map(Number);
  if (c.length === 6 && c.every(Number.isFinite)) { HOME_CAM.set(c[0], c[1], c[2]); HOME_TGT.set(c[3], c[4], c[5]); }
}
camera.position.copy(HOME_CAM);
const controls = new OrbitControls(camera, renderer.domElement);
controls.target.copy(HOME_TGT);
controls.enableDamping = true; controls.dampingFactor = 0.14;
controls.screenSpacePanning = false;          // ลากเลื่อนขนานพื้นเมืองเสมอ ไม่จมดินไม่ลอยฟ้า
controls.zoomToCursor = true;                 // ซูมเข้าหาตำแหน่งที่ปลายเมาส์ชี้อยู่จริง
controls.minPolarAngle = 0.08;                // มองมุมแผนที่ด้านบนได้เกือบ 90° โดยไม่ติด gimbal
controls.maxPolarAngle = Math.PI * 0.485;     // ก้มลงระดับถนนและสันหลังคาได้
controls.minDistance = 4.5;                   // ซูมเข้าไปดูตัวละคร/ร้านค้า/หลังคาใกล้ๆ ได้
controls.maxDistance = 320;
controls.rotateSpeed = 0.72;
controls.panSpeed = 1.1;
controls.zoomSpeed = 1.15;
controls.autoRotateSpeed = 0.38;

const TIME = { value: 0 }, WIND = { value: 0.5 }, NIGHT = { value: 0 }, LATE = { value: 0 }, FEST = { value: 0 };

// ── สุ่มแบบคงที่ + noise ────────────────────────────────────────
let _seed = 20261221;
const rnd = () => { _seed = (_seed * 16807) % 2147483647; return (_seed - 1) / 2147483646; };
const hash2 = (x, z) => { const s = Math.sin(x * 127.1 + z * 311.7) * 43758.5453; return s - Math.floor(s); };
function vnoise(x, z) {
  const xi = Math.floor(x), zi = Math.floor(z), xf = x - xi, zf = z - zi;
  const u = xf * xf * (3 - 2 * xf), v = zf * zf * (3 - 2 * zf);
  return lerp(lerp(hash2(xi, zi), hash2(xi + 1, zi), u), lerp(hash2(xi, zi + 1), hash2(xi + 1, zi + 1), u), v);
}
const fbm = (x, z) => vnoise(x, z) * 0.5 + vnoise(x * 2.03 + 7, z * 2.03) * 0.25 + vnoise(x * 4.01, z * 4.01 + 3) * 0.125 + vnoise(x * 8.1, z * 8.1) * 0.0625;

// ════════════════════════════════════════════════════════════════
//  ภูมิประเทศ: หุบเขา แม่น้ำ ทะเลสาบ ลานสำนัก
// ════════════════════════════════════════════════════════════════
const CAM_AZ = Math.atan2(HOME_CAM.z, HOME_CAM.x);
// ผังเมือง: เมืองกำแพงล้อมสี่เหลี่ยม ถนนเป็นตาราง มีคูเมืองรอบ และคลองขุดตัดฝั่งเหนือ
const CITY_Y = 0.6, WALL = 62, WALL_T = 3.4, WALL_H = 6.5, MOAT = 70.5, CANAL_Z = -36;
const RIVERS = [
  [[-33, -136], [-35, -114], [-30, -92], [-28, -72]],   // น้ำตก → คูเมืองเหนือ
  [[-72, 66], [-86, 72], [-94, 76]],                     // คูเมือง → ทะเลสาบ
];
const LAKE = { x: -106, z: 80, r: 20 };
const WATER_Y = -0.9;
const LOTS = [];      // { x, z, r, h }
const PATHS = [];     // ถนนดินนอกเมือง [[x,z],[x,z]]
function segDist(px, pz, a, b) {
  const dx = b[0] - a[0], dz = b[1] - a[1], l2 = dx * dx + dz * dz;
  const t = l2 ? clamp(((px - a[0]) * dx + (pz - a[1]) * dz) / l2, 0, 1) : 0;
  return Math.hypot(px - a[0] - t * dx, pz - a[1] - t * dz);
}
const riverDist = (x, z) => { let m = 1e9; for (const R of RIVERS) for (let i = 0; i < R.length - 1; i++) m = Math.min(m, segDist(x, z, R[i], R[i + 1])); return m; };
const pathDist = (x, z) => { let m = 1e9; for (const p of PATHS) m = Math.min(m, segDist(x, z, p[0], p[1])); return m; };
const cityD = (x, z) => Math.max(Math.abs(x), Math.abs(z));
function rawH(x, z) {
  const r = Math.hypot(x, z);
  let h = fbm(x * 0.045, z * 0.045) * 3.2 - 0.4;
  // ช่องเขาเปิดด้านหน้ากล้อง (ไม่ให้ภูเขาบังเมือง)
  let da = Math.abs(Math.atan2(z, x) - CAM_AZ); if (da > Math.PI) da = 2 * Math.PI - da;
  const m = smooth(98, 150, r) * (1 - 0.88 * (1 - smooth(0.55, 1.15, da)));
  h += m * (16 + fbm(x * 0.028 + 5, z * 0.028) * 46);
  const cd = cityD(x, z);
  h = lerp(h, CITY_Y, 1 - smooth(MOAT + 4, MOAT + 16, cd));                 // พื้นเมืองราบ
  h = lerp(h, -2.4, 1 - smooth(2.6, 4.2, Math.abs(cd - MOAT)));             // คูเมือง
  if (Math.abs(x) < MOAT) h = lerp(h, -2.4, 1 - smooth(3.6, 4.6, Math.abs(z - CANAL_Z)));   // คลองในเมือง
  const rk = 1 - smooth(3.5, 9, riverDist(x, z));
  h = lerp(h, -2.4, rk * (1 - smooth(132, 140, r)));
  const ld = Math.hypot(x - LAKE.x, z - LAKE.z);
  h = lerp(h, -2.8, 1 - smooth(LAKE.r - 7, LAKE.r + 5, ld));
  return h;
}
function groundH(x, z) {
  let h = rawH(x, z);
  for (const L of LOTS) { const k = 1 - smooth(L.r, L.r + 6, Math.hypot(x - L.x, z - L.z)); if (k > 0) h = lerp(h, L.h, k); }
  return h;
}

// ════════════════════════════════════════════════════════════════
//  ท้องฟ้า (shader เดียว: ไล่สี + ดวงอาทิตย์ + จันทร์ + ดาว)
// ════════════════════════════════════════════════════════════════
const skyU = { uTop: { value: new THREE.Color() }, uBot: { value: new THREE.Color() }, uSunDir: { value: new THREE.Vector3(0, 1, 0) }, uMoonDir: { value: new THREE.Vector3(0, 1, 0) }, uSunCol: { value: new THREE.Color() }, uNight: NIGHT, uT: TIME };
const sky = new THREE.Mesh(new THREE.SphereGeometry(1500, 32, 16), new THREE.ShaderMaterial({
  uniforms: skyU, side: THREE.BackSide, depthWrite: false, fog: false,
  vertexShader: `varying vec3 vD; void main(){ vD = normalize(position); vec4 p = projectionMatrix * modelViewMatrix * vec4(position,1.0); gl_Position = p.xyww; }`,
  fragmentShader: `uniform vec3 uTop, uBot, uSunDir, uMoonDir, uSunCol; uniform float uNight, uT; varying vec3 vD;
    void main(){
      float h = max(vD.y, 0.0);
      vec3 c = mix(uBot, uTop, pow(h, 0.55));
      float sd = max(dot(vD, uSunDir), 0.0);
      c += uSunCol * (smoothstep(0.9990, 0.9995, sd) * 2.2 + pow(sd, 9.0) * 0.32 + pow(sd, 2.0) * 0.06);
      float md = dot(vD, uMoonDir);
      float disc = smoothstep(0.99935, 0.99955, md);
      vec2 cr = vD.xz * 900.0; float crater = 0.9 + 0.1 * sin(cr.x * 1.3) * sin(cr.y * 1.1);
      c = mix(c, vec3(0.96, 0.95, 0.86) * crater, disc * uNight);
      c += vec3(0.55, 0.62, 0.85) * pow(max(md, 0.0), 40.0) * 0.35 * uNight;
      vec3 sp = floor(vD * 260.0);
      float s = fract(sin(dot(sp, vec3(12.9898, 78.233, 37.719))) * 43758.5453);
      c += step(0.9972, s) * uNight * smoothstep(0.02, 0.35, vD.y) * (0.55 + 0.45 * sin(uT * 1.7 + s * 90.0));
      gl_FragColor = vec4(c, 1.0);
    }`,
}));
sky.renderOrder = -10; sky.frustumCulled = false;
scene.add(sky);

const hemi = new THREE.HemisphereLight(0xffffff, 0x6b7a5a, 0.9);
scene.add(hemi);
const sun = new THREE.DirectionalLight(0xffffff, 2);
sun.position.set(80, 120, 40);
if (QP.shadows) {
  sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -100, right: 100, top: 100, bottom: -100, near: 10, far: 420 });
  sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.4;
}
scene.add(sun, sun.target);

// ════════════════════════════════════════════════════════════════
//  วัสดุ + พื้นผิวที่วาดด้วย canvas (โหลดเร็ว ไม่มีไฟล์ภาพ)
// ════════════════════════════════════════════════════════════════
function canvasTex(w, h, draw, { repeat = false, srgb = true } = {}) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  return t;
}
// ผนังบานหน้าต่างกระดาษ + กรอบไม้แดง
function latticeDraw(glow) {
  return (g, w, h) => {
    g.fillStyle = glow ? '#000' : '#7c2119'; g.fillRect(0, 0, w, h);
    const px = 10, top = 12, bot = h * 0.70;
    g.fillStyle = glow ? '#ffd9a0' : '#eadcb9'; g.fillRect(px, top, w - px * 2, bot - top);
    g.strokeStyle = glow ? '#000' : '#5a1a12'; g.lineWidth = 3;
    for (let x = px; x <= w - px; x += (w - px * 2) / 6) { g.beginPath(); g.moveTo(x, top); g.lineTo(x, bot); g.stroke(); }
    for (let y = top; y <= bot; y += (bot - top) / 8) { g.beginPath(); g.moveTo(px, y); g.lineTo(w - px, y); g.stroke(); }
    g.lineWidth = 2; g.strokeStyle = glow ? '#000' : '#6e2a1c';
    for (let i = 0; i < 3; i++) { g.strokeRect(px + 6 + i * 4, top + 6 + i * 4, w - px * 2 - 12 - i * 8, bot - top - 12 - i * 8); }
    if (!glow) { g.fillStyle = '#5c1a14'; g.fillRect(px, bot + 6, w - px * 2, h - bot - 14); g.strokeStyle = '#a8832f'; g.lineWidth = 2; g.strokeRect(px + 8, bot + 12, w - px * 2 - 16, h - bot - 26); }
    g.fillStyle = glow ? '#000' : '#5a1a12'; g.fillRect(0, 0, px, h); g.fillRect(w - px, 0, px, h);
  };
}
const latTex = canvasTex(128, 192, latticeDraw(false), { repeat: true });
const latGlow = canvasTex(128, 192, latticeDraw(true), { repeat: true });
const tileTex = canvasTex(64, 64, (g, w, h) => {
  g.fillStyle = '#d8d8d8'; g.fillRect(0, 0, w, h);
  for (let x = 0; x < w; x += 16) { const gr = g.createLinearGradient(x, 0, x + 16, 0); gr.addColorStop(0, '#9a9a9a'); gr.addColorStop(0.45, '#f4f4f4'); gr.addColorStop(1, '#8a8a8a'); g.fillStyle = gr; g.fillRect(x, 0, 16, h); }
  g.fillStyle = 'rgba(0,0,0,.18)'; for (let y = 0; y < h; y += 16) g.fillRect(0, y, w, 2);
}, { repeat: true });

// ผนังบ้านชาวบ้าน: ปูนขาว โครงไม้ หน้าต่างบานเล็ก
function houseDraw(glow) {
  return (g, w, h) => {
    g.fillStyle = glow ? '#000' : '#eee6d4'; g.fillRect(0, 0, w, h);
    if (!glow) { g.fillStyle = 'rgba(120,100,70,.10)'; for (let i = 0; i < 40; i++) g.fillRect(Math.random() * w, Math.random() * h, 6, 3); }
    g.fillStyle = glow ? '#000' : '#4a3424'; g.fillRect(0, 0, 7, h); g.fillRect(w - 7, 0, 7, h); g.fillRect(0, 0, w, 9);
    if (!glow) { g.fillStyle = '#8d877a'; g.fillRect(0, h - 16, w, 16); }
    const x0 = 38, x1 = w - 38, y0 = 34, y1 = 82;
    g.fillStyle = glow ? '#ffcf86' : '#d9c79a'; g.fillRect(x0, y0, x1 - x0, y1 - y0);
    g.strokeStyle = glow ? '#000' : '#4a3424'; g.lineWidth = 2;
    for (let x = x0; x <= x1; x += (x1 - x0) / 4) { g.beginPath(); g.moveTo(x, y0); g.lineTo(x, y1); g.stroke(); }
    for (let y = y0; y <= y1; y += (y1 - y0) / 4) { g.beginPath(); g.moveTo(x0, y); g.lineTo(x1, y); g.stroke(); }
    g.lineWidth = 4; g.strokeRect(x0, y0, x1 - x0, y1 - y0);
  };
}
// หน้าร้าน: บานไม้เปิด เห็นชั้นสินค้าข้างใน
function shopDraw(glow) {
  return (g, w, h) => {
    g.fillStyle = glow ? '#000' : '#5b3a22'; g.fillRect(0, 0, w, h);
    const y0 = 18, y1 = h - 20;
    g.fillStyle = glow ? '#ffb45e' : '#2e1c12'; g.fillRect(12, y0, w - 24, y1 - y0);
    if (!glow) {
      const cols = ['#b8452e', '#d9b25a', '#6d8a4e', '#e8dcc0', '#4f6f8a', '#a8743a'];
      for (let r = 0; r < 3; r++) { g.fillStyle = '#6a4a2e'; g.fillRect(12, y0 + 18 + r * 30, w - 24, 4); for (let i = 0; i < 6; i++) { g.fillStyle = cols[(r * 5 + i * 7) % cols.length]; g.fillRect(16 + i * 17, y0 + 4 + r * 30, 12, 14); } }
      g.fillStyle = '#7a5434'; for (let x = 12; x < w - 12; x += 26) g.fillRect(x, y0, 3, y1 - y0);
    } else { g.fillStyle = '#000'; for (let r = 0; r < 3; r++) g.fillRect(12, y0 + 18 + r * 30, w - 24, 4); }
    g.fillStyle = glow ? '#000' : '#3a2416'; g.fillRect(0, 0, 10, h); g.fillRect(w - 10, 0, 10, h); g.fillRect(0, 0, w, 14);
  };
}
const houseTex = canvasTex(128, 128, houseDraw(false), { repeat: true });
const houseGlow = canvasTex(128, 128, houseDraw(true), { repeat: true });
const shopTex = canvasTex(128, 128, shopDraw(false), { repeat: true });
const shopGlow = canvasTex(128, 128, shopDraw(true), { repeat: true });
const brickTex = canvasTex(128, 128, (g, w, h) => {
  g.fillStyle = '#8e877b'; g.fillRect(0, 0, w, h);
  for (let y = 0; y < h; y += 16) for (let x = (y / 16) % 2 ? -16 : 0; x < w; x += 32) { const v = 120 + Math.floor(Math.random() * 30); g.fillStyle = `rgb(${v + 22},${v + 16},${v + 4})`; g.fillRect(x + 1, y + 1, 30, 14); }
}, { repeat: true });
const paveTex = canvasTex(128, 128, (g, w, h) => {
  g.fillStyle = '#9d968a'; g.fillRect(0, 0, w, h);
  for (let y = 0; y < h; y += 32) for (let x = (y / 32) % 2 ? -24 : 0; x < w; x += 48) { const v = 178 + Math.floor(Math.random() * 26); g.fillStyle = `rgb(${v},${v - 6},${v - 18})`; g.fillRect(x + 2, y + 2, 44, 28); }
}, { repeat: true });
const laneTex = canvasTex(64, 64, (g, w, h) => {
  g.fillStyle = '#c7b48e'; g.fillRect(0, 0, w, h);
  for (let i = 0; i < 160; i++) { const v = Math.random(); g.fillStyle = v < 0.5 ? 'rgba(120,96,60,.18)' : 'rgba(255,245,220,.22)'; g.fillRect(Math.random() * w, Math.random() * h, 2, 2); }
}, { repeat: true });
// ไฟหน้าต่างทยอยติดตามความมืด (ต่อหลัง) และทยอยดับตอนดึก — คำนวณบน GPU
function staggerLit(mat, key) {
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uNight = NIGHT; sh.uniforms.uLate = LATE;
    sh.vertexShader = 'attribute float aLit; varying float vLit;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n  vLit = aLit;');
    sh.fragmentShader = 'uniform float uNight; uniform float uLate; varying float vLit;\n' + sh.fragmentShader.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      totalEmissiveRadiance *= smoothstep(vLit, vLit + 0.06, uNight * 1.08) * (1.0 - step(fract(vLit * 13.7), uLate * 0.8));`);
  };
  mat.customProgramCacheKey = () => 'lit-' + key;
  return mat;
}
const lam = (c, o = {}) => new THREE.MeshLambertMaterial({ color: c, ...o });
const M = {
  stone: lam(0xc4bcab), stoneD: lam(0x8f887a), red: lam(0xa02a20), redD: lam(0x6e1d18), wood: lam(0x6a4a2e), woodD: lam(0x45301e),
  plaster: lam(0xece4d0), black: lam(0x2a2a30), white: lam(0xf3efe4), bronze: lam(0x8c6a36), jade: lam(0x5d9e8a),
  gold: lam(0xd8a845, { emissive: 0x3a2808 }),
  wall: lam(0xffffff, { map: latTex, emissiveMap: latGlow, emissive: 0xffb860, emissiveIntensity: 0 }),
  paper: lam(0xf3e2bd, { emissive: 0xffc070, emissiveIntensity: 0 }),
  roofDark: lam(0x59616c, { map: tileTex, side: THREE.DoubleSide }),
  roofJade: lam(0x3f8a76, { map: tileTex, side: THREE.DoubleSide }),
  roofGold: lam(0xe0ad48, { map: tileTex, side: THREE.DoubleSide }),
  roofBlue: lam(0x3c6188, { map: tileTex, side: THREE.DoubleSide }),
  thatch: lam(0xb89a62, { side: THREE.DoubleSide }),
  ember: lam(0x331000, { emissive: 0xff6a1a, emissiveIntensity: 1 }),
  lanternR: lam(0xc0281f, { emissive: 0xff4a24, emissiveIntensity: 0.3 }),
  water2: lam(0x3f7f86),
  hwall: staggerLit(lam(0xffffff, { map: houseTex, emissiveMap: houseGlow, emissive: 0xffb860, emissiveIntensity: 1.1 }), 'house'),
  shopf: staggerLit(lam(0xffffff, { map: shopTex, emissiveMap: shopGlow, emissive: 0xffa850, emissiveIntensity: 1.2 }), 'shop'),
  roofBrown: lam(0x6e625a, { map: tileTex, side: THREE.DoubleSide }),
  cityWall: lam(0xffffff, { map: brickTex }),
  pave: lam(0xffffff, { map: paveTex, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }),
  lane: lam(0xffffff, { map: laneTex, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }),
  clothR: lam(0xb0362a, { side: THREE.DoubleSide }), clothB: lam(0x3d5f7a, { side: THREE.DoubleSide }), clothY: lam(0xc9a24a, { side: THREE.DoubleSide }), clothW: lam(0xe8dcc0, { side: THREE.DoubleSide }),
  clothG: lam(0x4b7a5e, { side: THREE.DoubleSide }), clothO: lam(0xc86b32, { side: THREE.DoubleSide }), clothP: lam(0x744c6c, { side: THREE.DoubleSide }),
  roofSlate: lam(0x485461, { map: tileTex, side: THREE.DoubleSide }), roofClay: lam(0x82624c, { map: tileTex, side: THREE.DoubleSide }),
  plasterWarm: lam(0xe6d6bc), armorBronze: lam(0x8d6c3a), armorSteel: lam(0x525a66),
  veg: lam(0x6f9a4a), well: lam(0x7d776c),
};

// ── แผนที่ใบหน้า 8 แบบ (4×2) + ชุดจีนโบราณ 8 แบบ (4×2) สำหรับ NPC ──
const faceAtlasTex = canvasTex(512, 256, (g) => {
  // แต่ละช่อง 128×128: u=0.5 คือด้านหน้า (+Z), ด้านข้างและหลังเป็นผม/ท้ายทอย
  const styles = [
    { hair: '#1c1816', brow: '#1a1614', beard: 0, lips: '#b8685c', blush: 0, mask: 0, skin: '#f6dec4' },       // 0 บัณฑิตหนุ่ม
    { hair: '#a8a298', brow: '#8e887e', beard: 2, lips: '#a86b5e', blush: 0, mask: 0, skin: '#ecd2b6' },       // 1 ผู้เฒ่าหนวดขาว
    { hair: '#1b1715', brow: '#161210', beard: 1, lips: '#9e5d52', blush: 0, mask: 0, skin: '#e8c4a0', stern: 1 }, // 2 ทหาร/องครักษ์
    { hair: '#16161a', brow: '#121216', beard: 3, lips: '#a56054', blush: 0, mask: 0, skin: '#f0d4b8', stern: 1 }, // 3 จอมยุทธพเนจร
    { hair: '#1a1416', brow: '#2a1d1f', beard: 0, lips: '#c93e3a', blush: 1, mask: 0, skin: '#fbe7d4' },       // 4 หญิงสาว/จอมยุทธหญิง
    { hair: '#2a221d', brow: '#251e1a', beard: 1, lips: '#b8685a', blush: 1, mask: 0, skin: '#f2d3b2', smile: 1 }, // 5 พ่อค้าอารมณ์ดี
    { hair: '#141418', brow: '#101014', beard: 0, lips: '#222228', blush: 0, mask: 1, skin: '#e8ccb0', stern: 1 }, // 6 มือสังหารปิดหน้า
    { hair: '#2c241d', brow: '#221b15', beard: 3, lips: '#a06354', blush: 0, mask: 0, skin: '#dfb892', smile: 1 }, // 7 ชาวบ้าน/หาบเร่
  ];
  styles.forEach((st, idx) => {
    const ox = (idx % 4) * 128, oy = Math.floor(idx / 4) * 128;
    // พื้นสีผิว
    g.fillStyle = st.skin; g.fillRect(ox, oy, 128, 128);
    // ผมด้านบน + ท้ายทอย (u ริมซ้าย-ขวา คือด้านหลังศีรษะ)
    g.fillStyle = st.hair;
    g.fillRect(ox, oy, 128, 36);
    g.fillRect(ox, oy, 30, 108);
    g.fillRect(ox + 98, oy, 30, 108);
    // แนวไรผมด้านหน้าโค้งมน
    g.beginPath(); g.ellipse(ox + 64, oy + 26, 40, 18, 0, 0, Math.PI * 2); g.fill();
    // จอนผมสองข้าง
    g.fillRect(ox + 28, oy + 32, 8, 32); g.fillRect(ox + 92, oy + 32, 8, 32);
    // แก้มระเรื่อ
    if (st.blush) {
      g.fillStyle = 'rgba(220,105,100,0.34)';
      g.beginPath(); g.ellipse(ox + 48, oy + 72, 8, 5, 0, 0, Math.PI * 2); g.fill();
      g.beginPath(); g.ellipse(ox + 80, oy + 72, 8, 5, 0, 0, Math.PI * 2); g.fill();
    }
    // คิ้ว
    g.strokeStyle = st.brow; g.lineWidth = st.stern ? 4 : 3; g.lineCap = 'round';
    g.beginPath();
    g.moveTo(ox + 43, oy + (st.stern ? 52 : 54)); g.lineTo(ox + 57, oy + (st.stern ? 56 : 53));
    g.moveTo(ox + 85, oy + (st.stern ? 52 : 54)); g.lineTo(ox + 71, oy + (st.stern ? 56 : 53));
    g.stroke();
    // ดวงตา (ตาขาว + ตาดำ)
    g.fillStyle = '#fff9f2';
    g.beginPath(); g.ellipse(ox + 51, oy + 63, 6.5, 4.2, 0, 0, Math.PI * 2); g.fill();
    g.beginPath(); g.ellipse(ox + 77, oy + 63, 6.5, 4.2, 0, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#181414';
    g.beginPath(); g.arc(ox + 51, oy + 63, 3.2, 0, Math.PI * 2); g.fill();
    g.beginPath(); g.arc(ox + 77, oy + 63, 3.2, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#ffffff';
    g.fillRect(ox + 52, oy + 61, 1.5, 1.5); g.fillRect(ox + 78, oy + 61, 1.5, 1.5);
    // สันจมูกเงาอ่อน
    g.fillStyle = 'rgba(130,85,60,0.28)';
    g.fillRect(ox + 62, oy + 65, 4, 12);
    if (st.mask) {
      // ผ้าปิดหน้าสีดำ (มือสังหาร/ผู้ไล่ล่า)
      g.fillStyle = '#1d1c22'; g.fillRect(ox + 26, oy + 72, 76, 44);
      g.fillStyle = '#383640'; g.fillRect(ox + 26, oy + 72, 76, 4);
    } else {
      // ปาก
      g.strokeStyle = st.lips; g.lineWidth = st.blush ? 4.2 : 3.2;
      g.beginPath();
      if (st.smile) { g.arc(ox + 64, oy + 81, 8, 0.15 * Math.PI, 0.85 * Math.PI); }
      else { g.moveTo(ox + 56, oy + 86); g.lineTo(ox + 72, oy + 86); }
      g.stroke();
      // หนวดเครา
      if (st.beard === 1) {
        g.strokeStyle = st.hair; g.lineWidth = 3;
        g.beginPath(); g.moveTo(ox + 51, oy + 81); g.quadraticCurveTo(ox + 64, oy + 77, ox + 77, oy + 81); g.stroke();
      } else if (st.beard === 2) {
        g.fillStyle = st.hair;
        g.beginPath(); g.moveTo(ox + 52, oy + 82); g.lineTo(ox + 76, oy + 82); g.lineTo(ox + 64, oy + 114); g.closePath(); g.fill();
      } else if (st.beard === 3) {
        g.fillStyle = 'rgba(40,32,26,0.24)'; g.fillRect(ox + 50, oy + 86, 28, 14);
      }
    }
  });
});

const outfitAtlasTex = canvasTex(512, 256, (g) => {
  // 8 ลวดลายเสื้อผ้า (สีฐานสว่างเพื่อให้คูณกับ instanceColor ได้หลากสี ยกเว้นเกราะ)
  for (let idx = 0; idx < 8; idx++) {
    const ox = (idx % 4) * 128, oy = Math.floor(idx / 4) * 128;
    g.fillStyle = idx === 6 ? '#7e8690' : '#ece8df'; g.fillRect(ox, oy, 128, 128);
    // เงารอยพับผ้าเล็กน้อย
    g.fillStyle = 'rgba(0,0,0,0.08)';
    for (let x = 8; x < 128; x += 22) g.fillRect(ox + x, oy + 14, 5, 114);
    if (idx === 0 || idx === 1) {
      // ชุดฮั่นฝูคอไขว้ (交领右衽) + ผ้าคาดเอว + หยกห้อย
      g.strokeStyle = idx === 1 ? '#d8b45c' : '#3a2d24'; g.lineWidth = 7;
      g.beginPath(); g.moveTo(ox + 44, oy + 6); g.lineTo(ox + 82, oy + 62); g.moveTo(ox + 84, oy + 6); g.lineTo(ox + 58, oy + 44); g.stroke();
      g.fillStyle = idx === 1 ? '#5b2a22' : '#4a3a2a'; g.fillRect(ox, oy + 76, 128, 14);
      g.fillStyle = '#d4a948'; g.fillRect(ox + 56, oy + 75, 16, 16);
      g.fillStyle = '#5fa890'; g.beginPath(); g.arc(ox + 64, oy + 104, 6, 0, Math.PI * 2); g.fill();
    } else if (idx === 2) {
      // เสื้อชาวบ้าน + ผ้าคาดเอวผ้าดิบ
      g.strokeStyle = '#5a4a38'; g.lineWidth = 5;
      g.beginPath(); g.moveTo(ox + 48, oy + 8); g.lineTo(ox + 76, oy + 54); g.stroke();
      g.fillStyle = '#6c5a44'; g.fillRect(ox, oy + 80, 128, 12);
      g.fillStyle = '#9c8668'; g.fillRect(ox + 58, oy + 78, 12, 22);
    } else if (idx === 3) {
      // เสื้อกั๊กพ่อค้ามีลายขอบทอง + ถุงเงิน
      g.fillStyle = 'rgba(30,20,10,0.22)'; g.fillRect(ox + 26, oy + 10, 76, 72);
      g.strokeStyle = '#d4a644'; g.lineWidth = 4; g.strokeRect(ox + 28, oy + 12, 72, 68);
      g.fillStyle = '#4e2c1e'; g.fillRect(ox, oy + 78, 128, 14);
      g.fillStyle = '#d9b44a'; g.beginPath(); g.arc(ox + 78, oy + 96, 8, 0, Math.PI * 2); g.fill();
    } else if (idx === 4) {
      // ชุดจอมยุทธกระชับตัว (劲装) + สายคาดไขว้หน้าอก + ปลอกแขน
      g.strokeStyle = '#2d221c'; g.lineWidth = 8;
      g.beginPath(); g.moveTo(ox + 28, oy + 6); g.lineTo(ox + 96, oy + 82); g.moveTo(ox + 100, oy + 6); g.lineTo(ox + 32, oy + 82); g.stroke();
      g.fillStyle = '#2a1d18'; g.fillRect(ox, oy + 74, 128, 18);
      g.fillStyle = '#d8a845'; g.fillRect(ox + 54, oy + 74, 20, 18);
    } else if (idx === 5) {
      // ชุดสตรีราชวงศ์ซ่ง (襦裙) เอวสูง + ริบบิ้นผ้าไหม
      g.fillStyle = '#f8f2e4'; g.fillRect(ox, oy, 128, 52);
      g.strokeStyle = '#c85a52'; g.lineWidth = 5;
      g.beginPath(); g.moveTo(ox + 46, oy + 6); g.lineTo(ox + 76, oy + 48); g.stroke();
      g.fillStyle = '#c94c42'; g.fillRect(ox, oy + 48, 128, 12);
      g.fillStyle = '#f0c86a'; g.fillRect(ox + 56, oy + 54, 6, 48); g.fillRect(ox + 68, oy + 54, 6, 44);
    } else if (idx === 6) {
      // เกราะเกล็ดทหารป้อมวาฮิด (宋代札甲) + ผ้าคาดแดง + ตราอกสีทอง
      g.fillStyle = '#3a424d'; g.fillRect(ox, oy, 128, 128);
      g.fillStyle = '#7c8794';
      for (let y = 10; y < 118; y += 14) for (let x = (y % 28 ? 0 : 8); x < 128; x += 18) g.fillRect(ox + x + 1, oy + y, 15, 11);
      g.fillStyle = '#b4281f'; g.fillRect(ox, oy + 74, 128, 18);
      g.fillStyle = '#dfb24a'; g.beginPath(); g.arc(ox + 64, oy + 44, 16, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#8b1e16'; g.beginPath(); g.arc(ox + 64, oy + 44, 10, 0, Math.PI * 2); g.fill();
    } else {
      // ชุดนักฆ่า/ผู้ไล่ล่า คอสูง รัดรูป ผ้าคาดแดงเข้ม
      g.fillStyle = '#3a3842'; g.fillRect(ox, oy, 128, 128);
      g.strokeStyle = '#9c2420'; g.lineWidth = 6;
      g.beginPath(); g.moveTo(ox + 42, oy + 8); g.lineTo(ox + 86, oy + 72); g.stroke();
      g.fillStyle = '#9c2420'; g.fillRect(ox, oy + 76, 128, 14);
    }
  }
});

function atlasMat(tex, key) {
  const mat = new THREE.MeshLambertMaterial({ color: 0xffffff, map: tex });
  mat.onBeforeCompile = (sh) => {
    sh.vertexShader = 'attribute vec2 aTile;\n' + sh.vertexShader.replace(
      '#include <uv_vertex>',
      '#include <uv_vertex>\n#ifdef USE_MAP\n  vMapUv = uv * vec2(0.25, 0.5) + aTile;\n#endif'
    );
  };
  mat.customProgramCacheKey = () => 'atlas-' + key;
  return mat;
}
M.npcHead = atlasMat(faceAtlasTex, 'face');
M.npcOutfit = atlasMat(outfitAtlasTex, 'outfit');

// ── ลม: ใส่ใน vertex shader (GPU ทำ CPU ไม่ต้องขยับอะไร) ──────
function windify(mat, amp = 1, ref = 1, key = 'w') {
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uT = TIME; sh.uniforms.uWind = WIND;
    sh.vertexShader = 'uniform float uT; uniform float uWind;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      {
        vec4 wp0 = vec4(position, 1.0);
        #ifdef USE_INSTANCING
          wp0 = instanceMatrix * wp0;
        #endif
        wp0 = modelMatrix * wp0;
        float k = pow(max(position.y, 0.0) / ${ref.toFixed(2)}, 1.6) * ${amp.toFixed(3)};
        float ph = wp0.x * 0.13 + wp0.z * 0.09;
        float s = sin(uT * 1.8 + ph) * 0.6 + sin(uT * 3.3 + ph * 2.7) * 0.22;
        float gust = smoothstep(0.45, 1.0, sin(uT * 0.42 + wp0.x * 0.025 - wp0.z * 0.018));
        transformed.x += k * uWind * (s * 0.3 + gust * 0.85 + 0.25);
        transformed.z += k * uWind * (s * 0.16 + gust * 0.32);
      }`);
  };
  mat.customProgramCacheKey = () => `wind-${key}-${amp}-${ref}`;
  return mat;
}
const leafPine = windify(lam(0x2f5a45), 0.35, 6, 'pine');
const leafPlum = windify(lam(0xf0a6bd), 0.35, 5, 'plum');
const leafMaple = windify(lam(0xc8502e), 0.35, 5, 'maple');
const bambooStalk = windify(lam(0x86ad5e), 1.0, 9, 'bam');
const bambooLeaf = windify(lam(0x5f9a4c, { side: THREE.DoubleSide }), 1.0, 9, 'baml');

// ════════════════════════════════════════════════════════════════
//  ชุดประกอบ: รวม geometry ต่อวัสดุ → draw call น้อย = CPU เบา
// ════════════════════════════════════════════════════════════════
const _o = new THREE.Object3D();
function kit(withLit = false) {
  const parts = {};
  const api = {
    lit: 0,
    add(mk, geo, x = 0, y = 0, z = 0, ry = 0, rx = 0, rz = 0, sx = 1, sy = 1, sz = 1) {
      _o.position.set(x, y, z); _o.rotation.set(rx, ry, rz, 'YXZ'); _o.scale.set(sx, sy, sz); _o.updateMatrix();
      const g = (geo.index ? geo.toNonIndexed() : geo.clone()); g.applyMatrix4(_o.matrix);
      if (!g.attributes.uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
      for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
      if (withLit) g.setAttribute('aLit', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count).fill(api.lit), 1));
      (parts[mk] ||= []).push(g);
      return api;
    },
    box(mk, w, h, d, x, y, z, ry = 0) { return api.add(mk, new THREE.BoxGeometry(w, h, d), x, y, z, ry); },
    cyl(mk, rt, rb, h, x, y, z, seg = 10) { return api.add(mk, new THREE.CylinderGeometry(rt, rb, h, seg), x, y, z); },
    build(g) {
      for (const [mk, arr] of Object.entries(parts)) {
        const mesh = new THREE.Mesh(mergeGeometries(arr, false), typeof mk === 'string' && M[mk] ? M[mk] : mk);
        mesh.castShadow = mesh.receiveShadow = QP.shadows;
        g.add(mesh);
      }
      return g;
    },
  };
  return api;
}
// ผนังที่ uv ซ้ำตามความกว้าง (หน้าต่างไม่ยืด)
function wallGeo(w, h, d) {
  const g = new THREE.BoxGeometry(w, h, d), uv = g.attributes.uv, sc = [d, d, w, w, w, w];
  for (let f = 0; f < 6; f++) for (let i = 0; i < 4; i++) { const k = f * 4 + i; uv.setX(k, uv.getX(k) * Math.max(1, Math.round(sc[f] / 2.4))); }
  return g;
}
// กล่องที่ uv ซ้ำตามขนาดจริง (อิฐ/หินไม่ยืด)
function boxTiled(w, h, d, ts = 2) {
  const g = new THREE.BoxGeometry(w, h, d), uv = g.attributes.uv, sz = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
  for (let f = 0; f < 6; f++) for (let i = 0; i < 4; i++) { const k = f * 4 + i; uv.setXY(k, uv.getX(k) * sz[f][0] / ts, uv.getY(k) * sz[f][1] / ts); }
  return g;
}
// หลังคาโค้งแอ่น ชายคางอนขึ้นที่มุม (สไตล์ซ่ง)
function roofGeo(W, D, H, curl = 0.9, R = null, N = 12, Mm = 7) {
  R = R ?? Math.max(0, W - D);
  const pos = [], uv = [], idx = [];
  const w = W / 2, d = D / 2, r = R / 2;
  const slope = (eA, eB, rA, rB) => {
    const base = pos.length / 3, len = Math.hypot(eB[0] - eA[0], eB[1] - eA[1]);
    for (let j = 0; j <= Mm; j++) {
      const t = j / Mm;
      for (let i = 0; i <= N; i++) {
        const u = i / N;
        const ex = lerp(eA[0], eB[0], u), ez = lerp(eA[1], eB[1], u), rx = lerp(rA[0], rB[0], u), rz = lerp(rA[1], rB[1], u);
        const uu = Math.abs(u * 2 - 1);
        const y = H * Math.pow(t, 1.75) + curl * Math.pow(1 - t, 2.2) * Math.pow(uu, 5);
        pos.push(lerp(ex, rx, t), y, lerp(ez, rz, t)); uv.push(u * len / 1.1, t * 3);
      }
    }
    for (let j = 0; j < Mm; j++) for (let i = 0; i < N; i++) {
      const a = base + j * (N + 1) + i, b = a + 1, c = a + N + 1, e = c + 1;
      idx.push(a, b, c, b, e, c);
    }
  };
  slope([-w, d], [w, d], [-r, 0], [r, 0]);
  slope([w, -d], [-w, -d], [r, 0], [-r, 0]);
  slope([w, d], [w, -d], [r, 0], [r, 0]);
  slope([-w, -d], [-w, d], [-r, 0], [-r, 0]);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx); g.computeVertexNormals();
  return g;
}
const LANTERNS = [];   // ตำแหน่งโลกของโคมแดง (สร้างเป็น InstancedMesh ทีเดียว)
const GLOWS = [];      // แสงเรืองกลางคืน {p, c, s}
const lanternAt = (g, x, y, z, big = 1) => LANTERNS.push({ g, v: new THREE.Vector3(x, y, z), s: big });

// อาคารชั้นเดียว: ฐานหิน เสาแดง ผนังหน้าต่างกระดาษ หลังคาแอ่น — คืนค่าความสูงยอด
function hall(K, g, { w, d, h = 3.4, base = 0.9, roof = 'roofDark', roofH, curl = 1.0, ov = 1.5, x = 0, y = 0, z = 0, steps = true, ridge = true, lanterns = true, platform = true }) {
  let yb = y;
  if (platform) {
    K.box('stone', w + 2, base, d + 2, x, y + base / 2, z);
    K.box('stoneD', w + 2.3, 0.18, d + 2.3, x, y + base - 0.05, z);
    if (steps) for (let i = 0; i < 3; i++) K.box('stone', Math.min(4, w * 0.5), base / 3, 0.7, x, y + base / 3 * (i + 0.5), z + d / 2 + 1 + 0.7 * (3 - i) - 0.35);
    yb = y + base;
  }
  K.add('wall', wallGeo(w, h, d), x, yb + h / 2, z);
  const cx = Math.max(2, Math.round(w / 2.3)), cz = Math.max(1, Math.round(d / 2.3));
  for (let i = 0; i <= cx; i++) for (const s of [-1, 1]) K.cyl('red', 0.2, 0.22, h, x - w / 2 + w * i / cx, yb + h / 2, z + s * (d / 2 + 0.3), 8);
  for (let i = 1; i < cz; i++) for (const s of [-1, 1]) K.cyl('red', 0.2, 0.22, h, x + s * (w / 2 + 0.3), yb + h / 2, z - d / 2 + d * i / cz, 8);
  K.box('red', w + 0.9, 0.38, d + 0.9, x, yb + h - 0.05, z);
  K.box('gold', w + 1.0, 0.08, d + 1.0, x, yb + h - 0.28, z);
  K.box('jade', w + 0.7, 0.3, d + 0.7, x, yb + h + 0.25, z);   // คานทาสีเขียวหยก (斗拱)
  const RH = roofH ?? Math.max(1.6, Math.min(w, d) * 0.42);
  const W = w + ov * 2, D = d + ov * 2, yr = yb + h + 0.35;
  K.add(roof, roofGeo(W, D, RH, curl), x, yr, z);
  if (ridge && W > D) {
    const R = W - D;
    K.box(roof === 'roofGold' ? 'gold' : 'black', R + 0.4, 0.42, 0.42, x, yr + RH + 0.12, z);
    for (const s of [-1, 1]) K.add(roof === 'roofGold' ? 'gold' : 'black', new THREE.ConeGeometry(0.28, 1.2, 6), x + s * (R / 2 + 0.25), yr + RH + 0.5, z, 0, 0, -s * 0.35);
  }
  if (lanterns) for (const sx of [-1, 1]) lanternAt(g, x + sx * (W / 2 - 0.4), yr + curl - 0.75, z + D / 2 - 0.4);
  return yr + RH;
}
// ชั้นเจดีย์ (ไม่มีฐาน) คืนค่า y ที่ชั้นถัดไปควรเริ่ม
function tier(K, g, { s, h, y, roof = 'roofJade', curl = 1.2, ov = 1.7, next = 0, lanterns = true, balcony = true }) {
  K.add('wall', wallGeo(s, h, s), 0, y + h / 2, 0);
  for (const a of [-1, 1]) for (const b of [-1, 1]) K.cyl('red', 0.22, 0.24, h, a * (s / 2 + 0.25), y + h / 2, b * (s / 2 + 0.25), 8);
  if (balcony) { K.box('wood', s + 1.6, 0.25, s + 1.6, 0, y + 0.12, 0); for (const r of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) K.add('red', new THREE.BoxGeometry(s + 1.5, 0.5, 0.08), Math.sin(r) * (s / 2 + 0.75), y + 0.5, Math.cos(r) * (s / 2 + 0.75), r); }
  K.box('red', s + 0.8, 0.36, s + 0.8, 0, y + h - 0.05, 0);
  K.box('jade', s + 0.6, 0.28, s + 0.6, 0, y + h + 0.22, 0);
  const W = s + ov * 2, RH = 1.7, yr = y + h + 0.32;
  K.add(roof, roofGeo(W, W, RH, curl, 0), 0, yr, 0);
  if (lanterns) for (const a of [-1, 1]) for (const b of [-1, 1]) lanternAt(g, a * (W / 2 - 0.35), yr + curl - 0.8, b * (W / 2 - 0.35));
  const tn = next ? clamp(1 - (next + 0.5) / W, 0, 1) : 1;
  return yr + RH * Math.pow(tn, 1.75);
}
// ป้ายอักษร (canvas) แปะหน้าอาคาร
function plaque(text, { w = 4, h = 1.3, bg = '#1d2a3a', fg = '#e8c56a', font = 'Ma Shan Zheng', vertical = false } = {}) {
  const t = canvasTex(vertical ? 128 : 512, vertical ? 512 : 160, (g, cw, ch) => {
    g.fillStyle = bg; g.fillRect(0, 0, cw, ch);
    g.strokeStyle = fg; g.lineWidth = 8; g.strokeRect(10, 10, cw - 20, ch - 20);
    g.fillStyle = fg; g.textAlign = 'center'; g.textBaseline = 'middle';
    if (vertical) { const chars = [...text]; const fs = Math.min(100, 440 / chars.length); g.font = `${fs}px "${font}"`; chars.forEach((c, i) => g.fillText(c, cw / 2, 40 + fs * (i + 0.5))); }
    else { g.font = `${Math.min(110, 900 / Math.max(2, [...text].length))}px "${font}"`; g.fillText(text, cw / 2, ch / 2 + 6); }
  });
  return new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshLambertMaterial({ map: t, emissive: 0xffffff, emissiveMap: t, emissiveIntensity: 0.12 }));
}
// ธงผ้าโบก (โบกด้วย vertex shader)
function flagMat(tex) {
  const m = new THREE.MeshLambertMaterial({ map: tex, side: THREE.DoubleSide });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uT = TIME; sh.uniforms.uWind = WIND;
    sh.vertexShader = 'uniform float uT; uniform float uWind;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      float fx = max(position.x, 0.0);
      transformed.z += sin(uT * 4.2 + fx * 1.7) * fx * 0.16 * (0.5 + uWind);
      transformed.y += sin(uT * 3.1 + fx * 1.2) * fx * 0.04;`);
  };
  m.customProgramCacheKey = () => 'flag';
  return m;
}
function banner(text, { len = 4, hgt = 1.6, bg = '#a3231a', fg = '#f6e7c1' } = {}) {
  const t = canvasTex(256, 96, (g, w, h) => {
    g.fillStyle = bg; g.fillRect(0, 0, w, h);
    g.fillStyle = 'rgba(0,0,0,.2)'; g.fillRect(0, 0, w, 8); g.fillRect(0, h - 8, w, 8);
    g.fillStyle = fg; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.font = `${Math.min(70, 420 / Math.max(2, [...text].length))}px "Ma Shan Zheng", "Noto Serif Thai"`; g.fillText(text, w / 2, h / 2 + 4);
  });
  const geo = new THREE.PlaneGeometry(len, hgt, 14, 1); geo.translate(len / 2, 0, 0);
  const m = new THREE.Mesh(geo, flagMat(t));
  m.userData.tex = t;
  return m;
}
function flagPole(K, g, text, x, z, y0, { h = 9, len = 3.6, bg } = {}) {
  K.cyl('woodD', 0.12, 0.16, h, x, y0 + h / 2, z, 6);
  K.add('gold', new THREE.SphereGeometry(0.22, 8, 6), x, y0 + h + 0.1, z);
  const b = banner(text, { len, hgt: 1.5, bg }); b.position.set(x, y0 + h - 1, z); g.add(b);
  return b;
}

// ════════════════════════════════════════════════════════════════
//  ระบบอนุภาคบน GPU (ควัน ไฟ กลีบดอก หิ่งห้อย โคมลอย) — CPU แค่ส่งเวลา
// ════════════════════════════════════════════════════════════════
const PARTICLE_HEAD = `uniform float uT; uniform float uWind; attribute float aSeed; varying float vA; varying float vK;
  float h1(float n){ return fract(sin(n * 91.345) * 47453.13); }`;
function emitter({ n = 24, c1 = 0xffffff, c2 = 0x888888, size = 6, rise = 6, spread = 0.8, life = 3, additive = false, alpha = 0.6, drift = 3 }) {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(n * 3), 3));
  geo.setAttribute('aSeed', new THREE.Float32BufferAttribute(Float32Array.from({ length: n }, (_, i) => (i + 0.5) / n), 1));
  const u = { uT: TIME, uWind: WIND, uRate: { value: 1 }, uAlpha: { value: alpha }, uC1: { value: new THREE.Color(c1) }, uC2: { value: new THREE.Color(c2) }, uPx: { value: renderer.getPixelRatio() } };
  const p = new THREE.Points(geo, new THREE.ShaderMaterial({
    uniforms: u, transparent: true, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    vertexShader: `${PARTICLE_HEAD} uniform float uRate; uniform float uPx;
      void main(){
        float t = fract(uT / ${life.toFixed(2)} + aSeed * 7.31);
        vec3 p = vec3((h1(aSeed) - 0.5) * ${spread.toFixed(2)} * (0.3 + t), t * ${rise.toFixed(2)}, (h1(aSeed * 1.7) - 0.5) * ${spread.toFixed(2)} * (0.3 + t));
        p.x += uWind * t * t * ${drift.toFixed(2)};
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;
        float on = step(aSeed, uRate);
        gl_PointSize = on * ${size.toFixed(2)} * (0.5 + t * 1.4) * uPx * (220.0 / -mv.z);
        vA = (1.0 - t) * smoothstep(0.0, 0.12, t); vK = t;
      }`,
    fragmentShader: `uniform vec3 uC1, uC2; uniform float uAlpha; varying float vA; varying float vK;
      void main(){ float d = length(gl_PointCoord - 0.5); if (d > 0.5) discard; float a = smoothstep(0.5, 0.0, d) * vA * uAlpha; gl_FragColor = vec4(mix(uC1, uC2, vK), a); }`,
  }));
  p.frustumCulled = false; p.userData.u = u;
  PIXEL_U.push(u.uPx);
  return p;
}
const PIXEL_U = [];
