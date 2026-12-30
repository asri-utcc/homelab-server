/* Personal Map OS — Three.js Real 3D Architectural City Layer
 * Renders ALL 2,584 Rueso buildings with pitched hip/gable/thai/dome roofs,
 * procedural textured Thai facades + glowing night windows, shophouse awnings,
 * tropical trees, Blender-crafted Hero GLB landmarks, and a 3D Navigation SUV.
 * Runs in <15 WebGL draw calls at 60 FPS inside MapLibre GL Custom Layer.
 */
import * as THREE from 'three';
import { GLTFLoader } from '/vendor/three/addons/loaders/GLTFLoader.js';

const ORIGIN_LNG = 101.5161127;
const ORIGIN_LAT = 6.38614;

// Deterministic hash from building ID string
function hashStr(s) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h;
}

function hexToRgb01(hex) {
  const c = new THREE.Color(hex || '#e2e8f0');
  return [c.r, c.g, c.b];
}

// ── Procedural Canvas Textures (Zero external images, instant load) ─────────
function createFacadeAtlas() {
  const W = 512, H = 256;
  const colCanvas = document.createElement('canvas');
  colCanvas.width = W; colCanvas.height = H;
  const ctx = colCanvas.getContext('2d');

  const emCanvas = document.createElement('canvas');
  emCanvas.width = W; emCanvas.height = H;
  const ectx = emCanvas.getContext('2d');
  ectx.fillStyle = '#000000';
  ectx.fillRect(0, 0, W, H);

  // 4 horizontal style bands (each 128px wide, representing ~6m wide x 2 floors tall)
  // Band 0 (0..128): Thai House (plaster + sliding glass windows)
  // Band 1 (128..256): Thai Shophouse (ground storefront + upper balcony windows)
  // Band 2 (256..384): Civic / School / Hospital (vertical columns + wide windows)
  // Band 3 (384..512): Mosque / Heritage (clean arches + emerald trim)

  const bands = [
    { x: 0, base: '#eceae2', trim: '#d5d0c4', winFrame: '#334155', winGlass: '#4c7596', glow: '#ffd07a', style: 'house' },
    { x: 128, base: '#e5e7eb', trim: '#cbd5e1', winFrame: '#1e293b', winGlass: '#3b6a8c', glow: '#ffdf8e', style: 'shophouse' },
    { x: 256, base: '#f1f5f9', trim: '#cbd5e1', winFrame: '#475569', winGlass: '#4f8cb0', glow: '#bfe8ff', style: 'civic' },
    { x: 384, base: '#f7f5ee', trim: '#10b981', winFrame: '#0f766e', winGlass: '#2e6f68', glow: '#ffe08a', style: 'mosque' }
  ];

  for (const b of bands) {
    ctx.fillStyle = b.base;
    ctx.fillRect(b.x, 0, 128, H);

    // Subtle horizontal plaster texture & floor slabs
    ctx.fillStyle = b.trim;
    ctx.fillRect(b.x, 0, 128, 8);
    ctx.fillRect(b.x, 124, 128, 9);
    ctx.fillRect(b.x, 246, 128, 10);

    if (b.style === 'house') {
      // 2 floors, 2 windows per band
      for (const fy of [24, 150]) {
        for (const wx of [16, 72]) {
          // Window recess & frame
          ctx.fillStyle = b.winFrame;
          ctx.fillRect(b.x + wx - 2, fy - 2, 44, 62);
          ctx.fillStyle = b.winGlass;
          ctx.fillRect(b.x + wx + 2, fy + 2, 36, 54);
          // Glass mullion cross
          ctx.fillStyle = b.winFrame;
          ctx.fillRect(b.x + wx + 19, fy + 2, 2, 54);
          ctx.fillRect(b.x + wx + 2, fy + 34, 36, 2);
          // Sill
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(b.x + wx - 4, fy + 58, 48, 4);
          // Warm interior glow (varying brightness per pane)
          ectx.fillStyle = (wx === 16 || fy === 150) ? b.glow : '#443318';
          ectx.fillRect(b.x + wx + 3, fy + 3, 15, 30);
          ectx.fillRect(b.x + wx + 22, fy + 3, 15, 30);
        }
      }
    } else if (b.style === 'shophouse') {
      // Upper floor: Thai balcony railing + twin glass doors
      ctx.fillStyle = '#64748b';
      ctx.fillRect(b.x + 6, 14, 116, 102);
      ctx.fillStyle = b.winGlass;
      ctx.fillRect(b.x + 14, 22, 44, 72);
      ctx.fillRect(b.x + 70, 22, 44, 72);
      // Balcony vertical bars
      ctx.fillStyle = '#1e293b';
      ctx.fillRect(b.x + 6, 86, 116, 4);
      for (let rx = 10; rx < 120; rx += 10) ctx.fillRect(b.x + rx, 86, 2, 30);
      ectx.fillStyle = b.glow;
      ectx.fillRect(b.x + 16, 24, 40, 56);
      ectx.fillRect(b.x + 72, 24, 40, 56);

      // Ground floor: Bright Thai shopfront / shutter
      ctx.fillStyle = '#334155';
      ctx.fillRect(b.x + 8, 140, 112, 106);
      ctx.fillStyle = '#6fa2be';
      ctx.fillRect(b.x + 14, 152, 100, 88);
      // Shop signage stripe
      ctx.fillStyle = '#f59e0b';
      ctx.fillRect(b.x + 8, 134, 112, 14);
      ectx.fillStyle = '#fff0b8';
      ectx.fillRect(b.x + 16, 154, 96, 82);
    } else if (b.style === 'civic') {
      // Vertical concrete pilasters + horizontal ribbon windows
      for (const fy of [26, 152]) {
        ctx.fillStyle = b.winFrame;
        ctx.fillRect(b.x + 10, fy, 108, 60);
        ctx.fillStyle = b.winGlass;
        ctx.fillRect(b.x + 14, fy + 4, 100, 52);
        // Pilasters
        ctx.fillStyle = b.base;
        ctx.fillRect(b.x + 60, fy - 4, 8, 68);
        ectx.fillStyle = b.glow;
        ectx.fillRect(b.x + 16, fy + 6, 42, 46);
        ectx.fillRect(b.x + 70, fy + 6, 42, 46);
      }
    } else if (b.style === 'mosque') {
      // Emerald ornamental band + arched windows
      ctx.fillStyle = '#0d9488';
      ctx.fillRect(b.x, 120, 128, 14);
      for (const fy of [26, 154]) {
        for (const wx of [22, 76]) {
          ctx.fillStyle = b.winFrame;
          ctx.beginPath();
          ctx.arc(b.x + wx + 16, fy + 16, 17, Math.PI, 0);
          ctx.lineTo(b.x + wx + 33, fy + 70);
          ctx.lineTo(b.x + wx - 1, fy + 70);
          ctx.closePath();
          ctx.fill();

          ctx.fillStyle = b.winGlass;
          ctx.beginPath();
          ctx.arc(b.x + wx + 16, fy + 17, 13, Math.PI, 0);
          ctx.lineTo(b.x + wx + 29, fy + 66);
          ctx.lineTo(b.x + wx + 3, fy + 66);
          ctx.closePath();
          ctx.fill();

          ectx.fillStyle = b.glow;
          ectx.beginPath();
          ectx.arc(b.x + wx + 16, fy + 17, 12, Math.PI, 0);
          ectx.lineTo(b.x + wx + 28, fy + 65);
          ectx.lineTo(b.x + wx + 4, fy + 65);
          ectx.closePath();
          ectx.fill();
        }
      }
    }
  }

  const map = new THREE.CanvasTexture(colCanvas);
  map.wrapS = THREE.ClampToEdgeWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;

  const emissiveMap = new THREE.CanvasTexture(emCanvas);
  emissiveMap.wrapS = THREE.ClampToEdgeWrapping;
  emissiveMap.wrapT = THREE.RepeatWrapping;
  emissiveMap.colorSpace = THREE.SRGBColorSpace;
  return { map, emissiveMap };
}

function createRoofTileTexture() {
  const S = 256;
  const c = document.createElement('canvas');
  c.width = S; c.height = S;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#dcdcdc';
  ctx.fillRect(0, 0, S, S);

  // Horizontal overlapping Thai roof tile courses
  for (let y = 0; y < S; y += 16) {
    const grad = ctx.createLinearGradient(0, y, 0, y + 16);
    grad.addColorStop(0, '#ffffff');
    grad.addColorStop(0.75, '#dadada');
    grad.addColorStop(1, '#9c9c9c');
    ctx.fillStyle = grad;
    ctx.fillRect(0, y, S, 16);
  }
  // Vertical corrugated ridges
  for (let x = 0; x < S; x += 12) {
    ctx.fillStyle = 'rgba(0,0,0,0.12)';
    ctx.fillRect(x, 0, 3, S);
    ctx.fillStyle = 'rgba(255,255,255,0.16)';
    ctx.fillRect(x + 3, 0, 3, S);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

// ── Fast Dynamic Geometry Batcher (Flat Typed Arrays -> Single Draw Call) ───
class MeshBatcher {
  constructor(withUV = true) {
    this.withUV = withUV;
    this.pos = [];
    this.nor = [];
    this.col = [];
    this.uv = [];
  }

  addTri(ax, ay, az, bx, by, bz, cx, cy, cz, r, g, b, ua = 0, va = 0, ub = 0, vb = 0, uc = 0, vc = 0) {
    const e1x = bx - ax, e1y = by - ay, e1z = bz - az;
    const e2x = cx - ax, e2y = cy - ay, e2z = cz - az;
    let nx = e1y * e2z - e1z * e2y;
    let ny = e1z * e2x - e1x * e2z;
    let nz = e1x * e2y - e1y * e2x;
    const len = Math.hypot(nx, ny, nz) || 1;
    nx /= len; ny /= len; nz /= len;

    this.pos.push(ax, ay, az, bx, by, bz, cx, cy, cz);
    this.nor.push(nx, ny, nz, nx, ny, nz, nx, ny, nz);
    this.col.push(r, g, b, r, g, b, r, g, b);
    if (this.withUV) this.uv.push(ua, va, ub, vb, uc, vc);
  }

  addQuad(ax, ay, az, bx, by, bz, cx, cy, cz, dx, dy, dz, r, g, b, u0 = 0, v0 = 0, u1 = 1, v1 = 1) {
    this.addTri(ax, ay, az, bx, by, bz, cx, cy, cz, r, g, b, u0, v0, u1, v0, u1, v1);
    this.addTri(ax, ay, az, cx, cy, cz, dx, dy, dz, r, g, b, u0, v0, u1, v1, u0, v1);
  }

  // Axis-aligned or oriented box centered at (cx, y0..y1, cz) aligned to (ux, uz) and (vx, vz)
  addOrientedBox(cx, cz, y0, y1, halfL, halfW, ux, uz, vx, vz, r, g, b) {
    const p0x = cx - halfL * ux - halfW * vx, p0z = cz - halfL * uz - halfW * vz;
    const p1x = cx + halfL * ux - halfW * vx, p1z = cz + halfL * uz - halfW * vz;
    const p2x = cx + halfL * ux + halfW * vx, p2z = cz + halfL * uz + halfW * vz;
    const p3x = cx - halfL * ux + halfW * vx, p3z = cz - halfL * uz + halfW * vz;
    // Top face (+Y normal)
    this.addQuad(p0x, y1, p0z, p1x, y1, p1z, p2x, y1, p2z, p3x, y1, p3z, r, g, b);
    // 4 outward sides (u x v = +Y => p0->p1 has outward -v => p1->p0->p0_top->p1_top)
    this.addQuad(p1x, y0, p1z, p0x, y0, p0z, p0x, y1, p0z, p1x, y1, p1z, r * 0.9, g * 0.9, b * 0.9);
    this.addQuad(p2x, y0, p2z, p1x, y0, p1z, p1x, y1, p1z, p2x, y1, p2z, r * 0.85, g * 0.85, b * 0.85);
    this.addQuad(p3x, y0, p3z, p2x, y0, p2z, p2x, y1, p2z, p3x, y1, p3z, r * 0.9, g * 0.9, b * 0.9);
    this.addQuad(p0x, y0, p0z, p3x, y0, p3z, p3x, y1, p3z, p0x, y1, p0z, r * 0.85, g * 0.85, b * 0.85);
  }

  addDome(cx, cz, yBase, radius, height, segs, rings, r, g, b) {
    for (let ri = 0; ri < rings; ri++) {
      const phi0 = (ri / rings) * (Math.PI * 0.5);
      const phi1 = ((ri + 1) / rings) * (Math.PI * 0.5);
      const y0 = yBase + Math.sin(phi0) * height;
      const y1 = yBase + Math.sin(phi1) * height;
      const r0 = Math.cos(phi0) * radius;
      const r1 = Math.cos(phi1) * radius;
      for (let si = 0; si < segs; si++) {
        const t0 = (si / segs) * Math.PI * 2;
        const t1 = ((si + 1) / segs) * Math.PI * 2;
        const ax = cx + Math.cos(t0) * r0, az = cz + Math.sin(t0) * r0;
        const bx = cx + Math.cos(t1) * r0, bz = cz + Math.sin(t1) * r0;
        const dx = cx + Math.cos(t0) * r1, dz = cz + Math.sin(t0) * r1;
        const ex = cx + Math.cos(t1) * r1, ez = cz + Math.sin(t1) * r1;
        if (ri === rings - 1) {
          this.addTri(bx, y0, bz, ax, y0, az, cx, y1, cz, r, g, b);
        } else {
          this.addQuad(bx, y0, bz, ax, y0, az, dx, y1, dz, ex, y1, ez, r, g, b);
        }
      }
    }
  }

  addCone(cx, cz, y0, y1, rBot, rTop, segs, r, g, b) {
    for (let si = 0; si < segs; si++) {
      const t0 = (si / segs) * Math.PI * 2;
      const t1 = ((si + 1) / segs) * Math.PI * 2;
      const ax = cx + Math.cos(t0) * rBot, az = cz + Math.sin(t0) * rBot;
      const bx = cx + Math.cos(t1) * rBot, bz = cz + Math.sin(t1) * rBot;
      if (rTop <= 0.02) {
        this.addTri(bx, y0, bz, ax, y0, az, cx, y1, cz, r, g, b);
      } else {
        const dx = cx + Math.cos(t0) * rTop, dz = cz + Math.sin(t0) * rTop;
        const ex = cx + Math.cos(t1) * rTop, ez = cz + Math.sin(t1) * rTop;
        this.addQuad(bx, y0, bz, ax, y0, az, dx, y1, dz, ex, y1, ez, r, g, b);
      }
    }
  }

  toGeometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    if (this.withUV) g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    return g;
  }
}

// Ensure 2D polygon in (x=East, z=South) has outward-facing walls under MapLibre's S(s,-s,s)*RotX(+90) matrix
function ensureOutwardRing(pts) {
  let area2 = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length];
    area2 += (a[0] * b[1] - b[0] * a[1]);
  }
  return area2 > 0 ? pts.slice().reverse() : pts;
}

// Compute Oriented Bounding Box (OBB) aligned with the building's longest edge
function computeOBB(pts) {
  let bestLen = 0, ux = 1, uz = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length];
    const dx = b[0] - a[0], dz = b[1] - a[1];
    const len = Math.hypot(dx, dz);
    if (len > bestLen) {
      bestLen = len;
      ux = dx / len;
      uz = dz / len;
    }
  }
  // Right-handed perpendicular in X-Z so (u x v) points +Y => vx = -uz, vz = ux? Check:
  // (ux, 0, uz) x (-uz, 0, ux) = (0, -(ux*ux + uz*uz), 0) = -Y
  // So use vx = uz, vz = -ux => (ux, 0, uz) x (uz, 0, -ux) = (0, +1, 0) = +Y!
  const vx = uz, vz = -ux;
  let minU = Infinity, maxU = -Infinity, minV = Infinity, maxV = -Infinity;
  for (const [x, z] of pts) {
    const u = x * ux + z * uz;
    const v = x * vx + z * vz;
    if (u < minU) minU = u;
    if (u > maxU) maxU = u;
    if (v < minV) minV = v;
    if (v > maxV) maxV = v;
  }
  const midU = (minU + maxU) * 0.5;
  const midV = (minV + maxV) * 0.5;
  const cx = midU * ux + midV * vx;
  const cz = midU * uz + midV * vz;
  let halfL = (maxU - minU) * 0.5;
  let halfW = (maxV - minV) * 0.5;
  // Ensure halfL >= halfW (ridge runs along u)
  if (halfW > halfL) {
    const tmp = halfL; halfL = halfW; halfW = tmp;
    return { cx, cz, halfL, halfW, ux: vx, uz: vz, vx: -ux, vz: -uz };
  }
  return { cx, cz, halfL, halfW, ux, uz, vx, vz };
}

// ── Natural Southern Thai / Rueso Architectural Palettes ────────────────────
const WALL_PALETTES = {
  house: ['#f4efe6', '#efe5d8', '#e8ece6', '#f2e8df', '#e6edf2', '#f5f0e4'],
  small: ['#ece7dc', '#e5dfd2', '#e2e8ec', '#efe3d5'],
  shophouse: ['#f1ede4', '#e6edf2', '#f4e6d8', '#e5ece8', '#ede7f2', '#f3ecd8'],
  civic: ['#f4f6f8', '#eef3f7', '#f3efe6'],
  hospital: ['#f8fafc'],
  market: ['#f5eedc'],
  mosque: ['#f8f7f2'],
  work: ['#e2edf8'],
  home: ['#f6efe2']
};

const ROOF_PALETTES = {
  house: ['#b84a32', '#9e3e2c', '#3c5a7a', '#7c4b37', '#2f6b5d', '#4b5563', '#c25938'],
  small: ['#8f4a36', '#4c5f72', '#6b7280', '#7a523c'],
  shophouse: ['#475569', '#526071', '#64748b', '#3f4f63'],
  civic: ['#2d4e73', '#8c3329', '#1e5b54', '#3b4d66'],
  hospital: ['#1e4970'],
  market: ['#1e688c'],
  mosque: ['#0e8a62'],
  work: ['#2563eb'],
  home: ['#c24d32']
};

const AWNING_PALETTES = ['#ea580c', '#0d9488', '#2563eb', '#dc2626', '#d97706', '#059669'];

function defaultRoofFor(type, h, hash) {
  if (type === 'mosque') return 'dome';
  if (type === 'shophouse') return 'flat';
  if (type === 'market') return 'gable';
  if (type === 'civic' || type === 'hospital') return (hash % 3 === 0) ? 'thai' : 'hip';
  if (type === 'small') return (hash % 2 === 0) ? 'gable' : 'hip';
  return (hash % 5 < 3) ? 'hip' : 'gable';
}

function facadeBandFor(type) {
  if (type === 'shophouse') return 1;
  if (type === 'civic' || type === 'hospital' || type === 'work' || type === 'market') return 2;
  if (type === 'mosque') return 3;
  return 0; // house / small / home
}

// ── Main Exported Factory for MapLibre Custom Layer ─────────────────────────
export function createRuesoCity3DLayer({ map, onModelsStatus }) {
  const originMerc = maplibregl.MercatorCoordinate.fromLngLat([ORIGIN_LNG, ORIGIN_LAT], 0);
  const meterScale = originMerc.meterInMercatorCoordinateUnits();
  // Official MapLibre GL Three.js transform: S(s, -s, s) * RotX(+90 deg)
  // Three.js (x=East, y=Up, z=South) -> Mercator (ox + x*s, oy + z*s, oz + y*s)
  // Keeps gl_FrontFacing === true for all CCW meshes (GLBs, pitched roofs, walls)!
  const rotX = new THREE.Matrix4().makeRotationAxis(new THREE.Vector3(1, 0, 0), Math.PI / 2);
  const baseModelMatrix = new THREE.Matrix4()
    .makeTranslation(originMerc.x, originMerc.y, originMerc.z)
    .scale(new THREE.Vector3(meterScale, -meterScale, meterScale))
    .multiply(rotX);

  function lngLatToLocal(lng, lat) {
    const m = maplibregl.MercatorCoordinate.fromLngLat([lng, lat], 0);
    return [
      (m.x - originMerc.x) / meterScale,
      (m.y - originMerc.y) / meterScale
    ];
  }

  let renderer = null;
  const scene = new THREE.Scene();
  const camera = new THREE.Camera();

  // Dynamic Lighting (Day / Night / Satellite)
  const hemiLight = new THREE.HemisphereLight(0xdbeafe, 0x334155, 0.95);
  scene.add(hemiLight);
  const sunLight = new THREE.DirectionalLight(0xfff7ed, 1.35);
  sunLight.position.set(160, 260, -140);
  scene.add(sunLight);
  const fillLight = new THREE.DirectionalLight(0x93c5fd, 0.45);
  fillLight.position.set(-140, 120, 180);
  scene.add(fillLight);

  // Materials
  const { map: facadeMap, emissiveMap: facadeEmissive } = createFacadeAtlas();
  const roofTex = createRoofTileTexture();

  const wallMat = new THREE.MeshStandardMaterial({
    map: facadeMap,
    emissive: new THREE.Color(0xffd27d),
    emissiveMap: facadeEmissive,
    emissiveIntensity: 0.72,
    vertexColors: true,
    roughness: 0.78,
    metalness: 0.05
  });

  const roofMat = new THREE.MeshStandardMaterial({
    map: roofTex,
    vertexColors: true,
    roughness: 0.56,
    metalness: 0.08
  });

  const detailMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.52,
    metalness: 0.14
  });

  const treeMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.85,
    metalness: 0.0
  });

  const cityGroup = new THREE.Group();
  const heroGroup = new THREE.Group();
  const customModelsGroup = new THREE.Group();
  const routeGroup = new THREE.Group();
  const carGroup = new THREE.Group();
  const highlightGroup = new THREE.Group();
  scene.add(cityGroup, heroGroup, customModelsGroup, routeGroup, carGroup, highlightGroup);

  let cityMeshes = [];
  let gltfLoader = new GLTFLoader();
  let glbCache = new Map();
  let heroManifest = null;
  let hiddenIdsByHero = new Set();
  let carLoaded = false;
  let carLngLat = [ORIGIN_LNG, ORIGIN_LAT];
  let carBearing = 0;
  let visible = true;
  let terrainEnabled = true;
  let currentMode = 'sat';
  let lastBuildingsGeo = null;
  let lastPoisData = null;
  let lastOverrides = {};
  let selectedId = '';

  function getGroundY(lng, lat) {
    if (!terrainEnabled || !map || typeof map.queryTerrainElevation !== 'function') return 0;
    try {
      const e = map.queryTerrainElevation([lng, lat], { exaggerated: true });
      return (typeof e === 'number' && Number.isFinite(e)) ? e : 0;
    } catch (_) {
      return 0;
    }
  }

  function applyLighting(mode) {
    currentMode = mode || 'sat';
    if (currentMode === 'dark') {
      hemiLight.color.setHex(0x64748b);
      hemiLight.groundColor.setHex(0x0f172a);
      hemiLight.intensity = 0.72;
      sunLight.color.setHex(0x93c5fd);
      sunLight.intensity = 0.68;
      fillLight.color.setHex(0x38bdf8);
      fillLight.intensity = 0.35;
      wallMat.emissiveIntensity = 1.05;
    } else if (currentMode === 'street') {
      hemiLight.color.setHex(0xf0f9ff);
      hemiLight.groundColor.setHex(0x64748b);
      hemiLight.intensity = 1.05;
      sunLight.color.setHex(0xfffbeb);
      sunLight.intensity = 1.45;
      fillLight.color.setHex(0xbae6fd);
      fillLight.intensity = 0.42;
      wallMat.emissiveIntensity = 0.08;
    } else {
      // Satellite
      hemiLight.color.setHex(0xe0f2fe);
      hemiLight.groundColor.setHex(0x334155);
      hemiLight.intensity = 0.95;
      sunLight.color.setHex(0xfff7ed);
      sunLight.intensity = 1.38;
      fillLight.color.setHex(0x93c5fd);
      fillLight.intensity = 0.45;
      wallMat.emissiveIntensity = 0.42;
    }
    if (map) map.triggerRepaint();
  }

  function clearGroup(grp) {
    while (grp.children.length) {
      const ch = grp.children[0];
      grp.remove(ch);
      if (ch.geometry) ch.geometry.dispose();
    }
  }

  // ── Add Pitched Roof Geometry (Hip / Gable / Flat-Parapet / Thai / Dome) ──
  function addRoofGeometry(roofs, details, obb, eaveY, roofType, hTotal, rc, dc, hash) {
    const { cx, cz, halfL, halfW, ux, uz, vx, vz } = obb;
    const [rr, rg, rb] = rc;
    const [dr, dg, db] = dc;
    const ov = roofType === 'flat' ? 0.15 : 0.55; // overhanging eaves!
    const L = Math.max(1.5, halfL + ov);
    const W = Math.max(1.5, halfW + ov);
    const roofH = Math.min(5.2, Math.max(1.3, W * 0.48));

    const pt = (u, v) => [cx + u * ux + v * vx, cz + u * uz + v * vz];
    const [p0x, p0z] = pt(-L, -W);
    const [p1x, p1z] = pt(L, -W);
    const [p2x, p2z] = pt(L, W);
    const [p3x, p3z] = pt(-L, W);

    if (roofType === 'flat') {
      // Flat roof slab + raised parapet border + rooftop water tank/AC box + front shophouse awning
      const py = eaveY + 0.65;
      roofs.addQuad(p0x, eaveY + 0.1, p0z, p1x, eaveY + 0.1, p1z, p2x, eaveY + 0.1, p2z, p3x, eaveY + 0.1, p3z, rr, rg, rb, 0, 0, L * 0.3, W * 0.3);
      // 4 Parapet rim beams
      const ptRim = 0.35;
      details.addOrientedBox(cx - (W - ptRim) * vx, cz - (W - ptRim) * vz, eaveY, py, L, ptRim, ux, uz, vx, vz, dr, dg, db);
      details.addOrientedBox(cx + (W - ptRim) * vx, cz + (W - ptRim) * vz, eaveY, py, L, ptRim, ux, uz, vx, vz, dr, dg, db);
      details.addOrientedBox(cx - (L - ptRim) * ux, cz - (L - ptRim) * uz, eaveY, py, ptRim, W, ux, uz, vx, vz, dr, dg, db);
      details.addOrientedBox(cx + (L - ptRim) * ux, cz + (L - ptRim) * uz, eaveY, py, ptRim, W, ux, uz, vx, vz, dr, dg, db);
      // Rooftop AC unit / Thai water tank
      if (L > 3.5 && W > 2.5) {
        details.addOrientedBox(cx + 0.3 * L * ux, cz + 0.3 * L * uz, eaveY + 0.1, eaveY + 1.35, 0.9, 0.9, ux, uz, vx, vz, 0.55, 0.65, 0.78);
      }
      // Colorful projecting street awning at ~3.2m height along front edge
      if (hTotal >= 5.0 && L >= 4.0) {
        const awnCol = hexToRgb01(AWNING_PALETTES[hash % AWNING_PALETTES.length]);
        const ayTop = Math.min(eaveY - 0.8, 3.5);
        const ayBot = ayTop - 0.65;
        const aOut = W + 1.35;
        const [a0x, a0z] = pt(-L * 0.92, W - 0.1);
        const [a1x, a1z] = pt(L * 0.92, W - 0.1);
        const [a2x, a2z] = pt(L * 0.92, aOut);
        const [a3x, a3z] = pt(-L * 0.92, aOut);
        details.addQuad(a0x, ayTop, a0z, a1x, ayTop, a1z, a2x, ayBot, a2z, a3x, ayBot, a3z, awnCol[0], awnCol[1], awnCol[2]);
      }
      return;
    }

    if (roofType === 'dome') {
      // Mosque flat cornice + emerald/gold central dome + spire!
      roofs.addQuad(p0x, eaveY, p0z, p1x, eaveY, p1z, p2x, eaveY, p2z, p3x, eaveY, p3z, rr * 0.75, rg * 0.75, rb * 0.75, 0, 0, 2, 2);
      const domeR = Math.min(L, W) * 0.62;
      const domeH = domeR * 1.15;
      details.addDome(cx, cz, eaveY, domeR, domeH, 14, 6, rr, rg, rb);
      // Golden finial spire
      details.addCone(cx, cz, eaveY + domeH - 0.1, eaveY + domeH + Math.max(1.4, domeR * 0.45), 0.22, 0.03, 6, 0.94, 0.74, 0.22);
      return;
    }

    if (roofType === 'gable') {
      // Pitched Gable Roof (หลังคาจั่ว)
      const [r0x, r0z] = pt(-L, 0);
      const [r1x, r1z] = pt(L, 0);
      const topY = eaveY + roofH;
      const uTile = Math.max(1, L * 0.45);
      const vTile = Math.max(1, Math.hypot(W, roofH) * 0.55);
      // 2 sloped roof planes
      roofs.addQuad(p0x, eaveY, p0z, p1x, eaveY, p1z, r1x, topY, r1z, r0x, topY, r0z, rr, rg, rb, 0, 0, uTile, vTile);
      roofs.addQuad(p2x, eaveY, p2z, p3x, eaveY, p3z, r0x, topY, r0z, r1x, topY, r1z, rr * 0.92, rg * 0.92, rb * 0.92, 0, 0, uTile, vTile);
      // 2 gable end wall triangles
      details.addTri(p1x, eaveY, p1z, p2x, eaveY, p2z, r1x, topY, r1z, dr, dg, db);
      details.addTri(p3x, eaveY, p3z, p0x, eaveY, p0z, r0x, topY, r0z, dr * 0.95, dg * 0.95, db * 0.95);
      return;
    }

    // Hip Roof (หลังคาปั้นหยา) or Thai 2-tier stepped hip roof ('thai')
    const ridgeHalf = Math.max(0.25, L - W * 0.72);
    const [r0x, r0z] = pt(-ridgeHalf, 0);
    const [r1x, r1z] = pt(ridgeHalf, 0);
    const topY = eaveY + roofH;
    const uTile = Math.max(1, L * 0.45);
    const vTile = Math.max(1, Math.hypot(W, roofH) * 0.55);

    // 4 sloped hip planes
    roofs.addQuad(p0x, eaveY, p0z, p1x, eaveY, p1z, r1x, topY, r1z, r0x, topY, r0z, rr, rg, rb, 0, 0, uTile, vTile);
    roofs.addQuad(p2x, eaveY, p2z, p3x, eaveY, p3z, r0x, topY, r0z, r1x, topY, r1z, rr * 0.92, rg * 0.92, rb * 0.92, 0, 0, uTile, vTile);
    roofs.addTri(p1x, eaveY, p1z, p2x, eaveY, p2z, r1x, topY, r1z, rr * 0.86, rg * 0.86, rb * 0.86, 0, 0, vTile, 0, vTile * 0.5, vTile);
    roofs.addTri(p3x, eaveY, p3z, p0x, eaveY, p0z, r0x, topY, r0z, rr * 0.86, rg * 0.86, rb * 0.86, 0, 0, vTile, 0, vTile * 0.5, vTile);

    if (roofType === 'thai' && L > 5 && W > 3) {
      // Upper stepped tier (หลังคาไทยซ้อนชั้น)
      const L2 = L * 0.62, W2 = W * 0.52;
      const y2 = eaveY + roofH * 0.68;
      const top2 = y2 + roofH * 0.58;
      const r2 = Math.max(0.2, L2 - W2 * 0.68);
      const [q0x, q0z] = pt(-L2, -W2), [q1x, q1z] = pt(L2, -W2);
      const [q2x, q2z] = pt(L2, W2), [q3x, q3z] = pt(-L2, W2);
      const [t0x, t0z] = pt(-r2, 0), [t1x, t1z] = pt(r2, 0);
      roofs.addQuad(q0x, y2, q0z, q1x, y2, q1z, t1x, top2, t1z, t0x, top2, t0z, rr * 1.05, rg * 1.05, rb * 1.05, 0, 0, uTile * 0.6, vTile * 0.5);
      roofs.addQuad(q2x, y2, q2z, q3x, y2, q3z, t0x, top2, t0z, t1x, top2, t1z, rr * 0.96, rg * 0.96, rb * 0.96, 0, 0, uTile * 0.6, vTile * 0.5);
      roofs.addTri(q1x, y2, q1z, q2x, y2, q2z, t1x, top2, t1z, rr * 0.9, rg * 0.9, rb * 0.9, 0, 0, 1, 0, 0.5, 1);
      roofs.addTri(q3x, y2, q3z, q0x, y2, q0z, t0x, top2, t0z, rr * 0.9, rg * 0.9, rb * 0.9, 0, 0, 1, 0, 0.5, 1);
    }
  }

  function addTreeToBatch(trees, x, z, baseY, scale, hash) {
    const trunkH = 2.0 * scale;
    const crownR = 1.65 * scale;
    const crownH = 2.4 * scale;
    trees.addCone(x, z, baseY - 0.5, baseY + trunkH, 0.25 * scale, 0.16 * scale, 5, 0.36, 0.24, 0.15);
    const greenVar = (hash % 3 === 0) ? [0.14, 0.44, 0.18] : (hash % 3 === 1 ? [0.18, 0.50, 0.22] : [0.11, 0.38, 0.17]);
    trees.addDome(x, z, baseY + trunkH * 0.72, crownR, crownH, 7, 3, greenVar[0], greenVar[1], greenVar[2]);
    trees.addDome(x + 0.35 * scale, z - 0.25 * scale, baseY + trunkH * 1.15, crownR * 0.72, crownH * 0.72, 6, 3, greenVar[0] * 1.15, greenVar[1] * 1.12, greenVar[2] * 1.05);
  }

  // ── Rebuild Entire 2,584-Building Real Architectural City (<45ms) ─────────
  function rebuildCity(buildingsGeo, poisData, overrides = {}) {
    if (!buildingsGeo || !buildingsGeo.features) return;
    lastBuildingsGeo = buildingsGeo;
    lastPoisData = poisData || lastPoisData;
    lastOverrides = overrides || {};

    clearGroup(cityGroup);
    cityMeshes = [];

    const walls = new MeshBatcher(true);
    const roofs = new MeshBatcher(true);
    const details = new MeshBatcher(false);
    const trees = new MeshBatcher(false);

    // Collect custom GLB overrides so we skip procedural mesh underneath them too
    const customModelEntries = [];
    const customHiddenIds = new Set();
    for (const [bid, ov] of Object.entries(lastOverrides)) {
      if (ov && ov.modelUrl) {
        customHiddenIds.add(bid);
        const feat = buildingsGeo.features.find((f) => f.properties.id === bid);
        if (feat) {
          let c = feat.properties.c;
          if (typeof c === 'string') try { c = JSON.parse(c); } catch (_) {}
          customModelEntries.push({
            id: bid,
            url: ov.modelUrl,
            lng: c[0],
            lat: c[1],
            scale: Number(ov.modelScale || 1.0),
            rotateDeg: Number(ov.modelRot || 0)
          });
        }
      }
    }

    const feats = buildingsGeo.features;
    for (let i = 0; i < feats.length; i++) {
      const f = feats[i];
      const p = f.properties;
      const id = p.id;
      if (hiddenIdsByHero.has(id) || customHiddenIds.has(id)) continue;

      const ov = lastOverrides[id] || {};
      const type = ov.type || p.t || 'house';
      const totalH = Math.max(3.2, Number(ov.h !== undefined ? ov.h : p.h) || 6.0);
      const hash = hashStr(String(id));
      const roofType = ov.roof || defaultRoofFor(type, totalH, hash);

      const rawRing = f.geometry && f.geometry.coordinates && f.geometry.coordinates[0];
      if (!rawRing || rawRing.length < 4) continue;

      let center = p.c;
      if (typeof center === 'string') try { center = JSON.parse(center); } catch (_) { center = rawRing[0]; }
      const baseY = getGroundY(center[0], center[1]);

      // Convert ring to local meters (drop duplicate closing point)
      const pts = [];
      for (let k = 0; k < rawRing.length - 1; k++) {
        pts.push(lngLatToLocal(rawRing[k][0], rawRing[k][1]));
      }
      const ring = ensureOutwardRing(pts);
      const obb = computeOBB(ring);

      // Wall height vs Roof height split
      const wallH = (roofType === 'flat' || roofType === 'dome')
        ? totalH
        : Math.max(2.8, totalH * 0.74);
      const yBot = baseY - 2.2; // anchor into terrain so nothing ever floats!
      const yTop = baseY + wallH;

      // Pick authentic wall & roof colors
      const wallPal = WALL_PALETTES[type] || WALL_PALETTES.house;
      const roofPal = ROOF_PALETTES[type] || ROOF_PALETTES.house;
      const wallHex = ov.wallColor || ov.c || wallPal[hash % wallPal.length];
      const roofHex = ov.roofColor || (ov.c ? ov.c : roofPal[(hash >>> 3) % roofPal.length]);
      const [wr, wg, wb] = hexToRgb01(wallHex);
      const [rr, rg, rb] = hexToRgb01(roofHex);

      // Facade UV band (0..3 -> each 0.25 of atlas width)
      const band = facadeBandFor(type);
      const uMin = band * 0.25 + 0.004;
      const uMax = (band + 1) * 0.25 - 0.004;
      const vFloors = Math.max(0.5, wallH / 6.2); // 1 texture height = 2 floors (~6.2m)

      for (let k = 0; k < ring.length; k++) {
        const a = ring[k];
        const b = ring[(k + 1) % ring.length];
        const segLen = Math.hypot(b[0] - a[0], b[1] - a[1]);
        if (segLen < 0.3) continue;
        // Subdivide long walls into ~6.5m bays so windows never stretch!
        const bays = Math.max(1, Math.min(12, Math.round(segLen / 6.5)));
        for (let bi = 0; bi < bays; bi++) {
          const t0 = bi / bays, t1 = (bi + 1) / bays;
          const ax = a[0] + (b[0] - a[0]) * t0, az = a[1] + (b[1] - a[1]) * t0;
          const bx = a[0] + (b[0] - a[0]) * t1, bz = a[1] + (b[1] - a[1]) * t1;
          walls.addQuad(ax, yBot, az, bx, yBot, bz, bx, yTop, bz, ax, yTop, az, wr, wg, wb, uMin, vFloors, uMax, 0);
        }
      }

      // Add real 3D pitched roof / dome / shophouse parapet+awning
      addRoofGeometry(roofs, details, obb, yTop, roofType, totalH, [rr, rg, rb], [wr, wg, wb], hash);

      // Scatter occasional yard trees beside standalone houses (keeps Rueso lush & tropical!)
      if ((type === 'house' || type === 'civic' || type === 'mosque') && (hash % 7 === 0) && obb.halfL < 22) {
        const side = (hash % 2 === 0) ? 1 : -1;
        const tx = obb.cx + side * (obb.halfW + 3.2) * obb.vx + 1.5 * obb.ux;
        const tz = obb.cz + side * (obb.halfW + 3.2) * obb.vz + 1.5 * obb.uz;
        addTreeToBatch(trees, tx, tz, baseY, 0.85 + ((hash % 5) * 0.12), hash);
      }
    }

    // Extra lush tropical tree clusters around parks & schools from POIs
    if (lastPoisData && Array.isArray(lastPoisData.pois)) {
      for (const poi of lastPoisData.pois) {
        if (!['park', 'playground', 'school', 'mosque', 'hospital'].includes(poi.cat)) continue;
        const [px, pz] = lngLatToLocal(poi.lng, poi.lat);
        const by = getGroundY(poi.lng, poi.lat);
        const n = poi.cat === 'park' ? 14 : 5;
        const rad = poi.cat === 'park' ? 28 : 18;
        const ph = hashStr(poi.name || 'p');
        for (let t = 0; t < n; t++) {
          const ang = (t / n) * Math.PI * 2 + (ph % 7);
          const dist = rad * (0.45 + ((t * 37) % 10) * 0.06);
          addTreeToBatch(trees, px + Math.cos(ang) * dist, pz + Math.sin(ang) * dist, by, 1.0 + (t % 3) * 0.25, ph + t);
        }
      }
    }

    const addBatchMesh = (batch, mat, name) => {
      if (!batch.pos.length) return;
      const mesh = new THREE.Mesh(batch.toGeometry(), mat);
      mesh.name = name;
      mesh.frustumCulled = false;
      cityGroup.add(mesh);
      cityMeshes.push(mesh);
    };

    addBatchMesh(walls, wallMat, 'rueso-walls');
    addBatchMesh(roofs, roofMat, 'rueso-roofs');
    addBatchMesh(details, detailMat, 'rueso-details');
    addBatchMesh(trees, treeMat, 'rueso-trees');

    syncCustomUserModels(customModelEntries);
    updateSelectionHighlight(selectedId);
    if (map) map.triggerRepaint();
  }

  // ── Load GLB Helper with Caching ──────────────────────────────────────────
  function loadGLB(url) {
    if (glbCache.has(url)) return glbCache.get(url);
    const p = new Promise((resolve, reject) => {
      gltfLoader.load(url, (gltf) => resolve(gltf.scene), undefined, (err) => reject(err));
    });
    glbCache.set(url, p);
    return p;
  }

  async function placeModelInto(group, item) {
    try {
      const template = await loadGLB(item.url);
      const clone = template.clone(true);
      const [lx, lz] = lngLatToLocal(item.lng, item.lat);
      const baseY = getGroundY(item.lng, item.lat) + (item.altitude || 0);
      clone.position.set(lx, baseY - 0.15, lz);
      clone.rotation.set(0, -((item.rotateDeg || 0) * Math.PI) / 180, 0);
      const s = item.scale || 1.0;
      clone.scale.set(s, s, s);
      clone.userData = { item };
      clone.traverse((o) => {
        if (o.isMesh) o.frustumCulled = false;
      });
      group.add(clone);
      if (map) map.triggerRepaint();
      return true;
    } catch (e) {
      console.warn('[map-3d-city] GLB load failed:', item.url, e);
      return false;
    }
  }

  async function loadHeroManifest() {
    try {
      const res = await fetch('/data/rueso-3d-models.json');
      heroManifest = await res.json();
      hiddenIdsByHero.clear();
      const models = heroManifest.models || [];
      for (const m of models) {
        if (Array.isArray(m.replacesIds)) m.replacesIds.forEach((id) => hiddenIdsByHero.add(id));
      }
      // Rebuild city so hero footprints are cleanly swapped out
      if (lastBuildingsGeo) rebuildCity(lastBuildingsGeo, lastPoisData, lastOverrides);

      clearGroup(heroGroup);
      let loadedCount = 0;
      await Promise.all(models.map(async (m) => {
        if (await placeModelInto(heroGroup, m)) loadedCount++;
      }));

      // Load 3D Navigation Car
      if (heroManifest.carModel && heroManifest.carModel.url && !carLoaded) {
        try {
          const carScene = await loadGLB(heroManifest.carModel.url);
          const car = carScene.clone(true);
          const cs = heroManifest.carModel.scale || 2.15;
          car.scale.set(cs, cs, cs);
          car.traverse((o) => { if (o.isMesh) o.frustumCulled = false; });
          // Subtle glowing cyan navigation halo ring underneath the 3D SUV
          const ringGeo = new THREE.RingGeometry(2.6, 3.4, 28);
          ringGeo.rotateX(-Math.PI / 2);
          const ringMat = new THREE.MeshBasicMaterial({ color: 0x00d4b8, transparent: true, opacity: 0.78, side: THREE.DoubleSide });
          const ringMesh = new THREE.Mesh(ringGeo, ringMat);
          ringMesh.position.y = 0.22;
          ringMesh.frustumCulled = false;

          clearGroup(carGroup);
          carGroup.add(car, ringMesh);
          carLoaded = true;
          updateCar(carLngLat[0], carLngLat[1], carBearing);
        } catch (e) {
          console.warn('[map-3d-city] Car GLB failed:', e);
        }
      }

      if (onModelsStatus) onModelsStatus({ count: loadedCount, total: models.length, carLoaded });
    } catch (e) {
      console.warn('[map-3d-city] manifest load failed:', e);
    }
  }

  async function syncCustomUserModels(entries) {
    clearGroup(customModelsGroup);
    if (!entries || !entries.length) return;
    await Promise.all(entries.map((e) => placeModelInto(customModelsGroup, e)));
  }

  function refreshHeroElevations() {
    for (const ch of heroGroup.children) {
      const it = ch.userData && ch.userData.item;
      if (it) ch.position.y = getGroundY(it.lng, it.lat) + (it.altitude || 0) - 0.15;
    }
    for (const ch of customModelsGroup.children) {
      const it = ch.userData && ch.userData.item;
      if (it) ch.position.y = getGroundY(it.lng, it.lat) + (it.altitude || 0) - 0.15;
    }
    updateCar(carLngLat[0], carLngLat[1], carBearing);
  }

  function updateCar(lng, lat, bearingDeg) {
    if (typeof lng === 'number' && typeof lat === 'number') carLngLat = [lng, lat];
    if (typeof bearingDeg === 'number' && Number.isFinite(bearingDeg)) carBearing = bearingDeg;
    if (!carGroup.children.length) return;
    const [lx, lz] = lngLatToLocal(carLngLat[0], carLngLat[1]);
    const baseY = getGroundY(carLngLat[0], carLngLat[1]);
    carGroup.position.set(lx, baseY + 0.12, lz);
    // In (X=East, Y=Up, Z=South), glTF car forward (-Z = North) rotates to compass brg via rotY = -brg!
    carGroup.rotation.set(0, -(carBearing * Math.PI) / 180, 0);
    if (map) map.triggerRepaint();
  }

  function updateSelectionHighlight(id) {
    selectedId = id || '';
    clearGroup(highlightGroup);
    if (!selectedId || !lastBuildingsGeo) {
      if (map) map.triggerRepaint();
      return;
    }
    const feat = lastBuildingsGeo.features.find((f) => f.properties.id === selectedId);
    if (!feat) return;
    const ring = feat.geometry.coordinates[0];
    let center = feat.properties.c;
    if (typeof center === 'string') try { center = JSON.parse(center); } catch (_) { center = ring[0]; }
    const ov = lastOverrides[selectedId] || {};
    const h = Number(ov.h !== undefined ? ov.h : feat.properties.h) || 7;
    const baseY = getGroundY(center[0], center[1]);
    const pts = ring.map(([lng, lat]) => {
      const [x, z] = lngLatToLocal(lng, lat);
      return new THREE.Vector3(x, baseY + h + 2.2, z);
    });
    const geo = new THREE.BufferGeometry().setFromPoints(pts);
    const mat = new THREE.LineBasicMaterial({ color: 0xfde047, linewidth: 2 });
    const loop = new THREE.Line(geo, mat);
    loop.frustumCulled = false;
    highlightGroup.add(loop);

    // Floating golden beacon diamond above selected building
    const [cx, cz] = lngLatToLocal(center[0], center[1]);
    const beaconGeo = new THREE.OctahedronGeometry(1.6, 0);
    const beaconMat = new THREE.MeshBasicMaterial({ color: 0xfde047 });
    const beacon = new THREE.Mesh(beaconGeo, beaconMat);
    beacon.position.set(cx, baseY + h + 5.8, cz);
    beacon.frustumCulled = false;
    highlightGroup.add(beacon);
    if (map) map.triggerRepaint();
  }

  let heroLoaded = false;
  const customLayer = {
    id: 'rueso-city-3d-layer',
    type: 'custom',
    renderingMode: '3d',
    onAdd(_map, gl) {
      // Reuse the SAME WebGLRenderer across MapLibre setStyle() switches so all GPU buffers/textures stay valid!
      if (!renderer) {
        renderer = new THREE.WebGLRenderer({
          canvas: _map.getCanvas(),
          context: gl,
          antialias: true
        });
        renderer.autoClear = false;
        renderer.outputColorSpace = THREE.SRGBColorSpace;
      }
      if (!heroLoaded) {
        heroLoaded = true;
        loadHeroManifest();
      }
    },
    render(gl, matrix) {
      if (!renderer || !visible) return;
      camera.projectionMatrix = new THREE.Matrix4().fromArray(matrix).multiply(baseModelMatrix);
      renderer.resetState();
      renderer.render(scene, camera);
    },
    onRemove() {
      // Intentionally preserve renderer & GPU meshes across basemap style switches!
    }
  };

  function setRouteCoords(coordsList) {
    clearGroup(routeGroup);
    if (!Array.isArray(coordsList) || !coordsList.length) {
      if (map) map.triggerRepaint();
      return;
    }
    for (const r of coordsList) {
      const coords = r && r.coords;
      if (!Array.isArray(coords) || coords.length < 2) continue;
      const batch = new MeshBatcher(false);
      const col = hexToRgb01(r.color || '#00d4b8');
      const halfW = 2.4;
      for (let i = 0; i < coords.length - 1; i++) {
        const [ax, az] = lngLatToLocal(coords[i][0], coords[i][1]);
        const [bx, bz] = lngLatToLocal(coords[i + 1][0], coords[i + 1][1]);
        const dx = bx - ax, dz = bz - az;
        const len = Math.hypot(dx, dz);
        if (len < 0.1) continue;
        const nx = (-dz / len) * halfW;
        const nz = (dx / len) * halfW;
        const y = getGroundY(coords[i][0], coords[i][1]) + 0.35;
        batch.addQuad(ax - nx, y, az - nz, ax + nx, y, az + nz, bx + nx, y, bz + nz, bx - nx, y, bz - nz, col[0], col[1], col[2]);
      }
      if (batch.pos.length) {
        const mat = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.85, side: THREE.DoubleSide });
        const mesh = new THREE.Mesh(batch.toGeometry(), mat);
        mesh.frustumCulled = false;
        routeGroup.add(mesh);
      }
    }
    if (map) map.triggerRepaint();
  }

  return {
    layer: customLayer,
    rebuildCity,
    applyLighting,
    updateCar,
    setRouteCoords,
    updateSelectionHighlight,
    refreshHeroElevations,
    setVisible(v) {
      visible = !!v;
      if (map) map.triggerRepaint();
    },
    isVisible: () => visible,
    setTerrainEnabled(on) {
      terrainEnabled = !!on;
      refreshHeroElevations();
      if (lastBuildingsGeo) rebuildCity(lastBuildingsGeo, lastPoisData, lastOverrides);
    },
    hasCarModel: () => carLoaded,
    getHeroCount: () => heroGroup.children.length
  };
}
