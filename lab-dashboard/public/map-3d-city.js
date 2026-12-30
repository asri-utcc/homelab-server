/* Personal Map OS — Three.js Real 3D Architectural City Layer v2 (Phase 3.5 + Phase 4)
 * - Solid DoubleSide pitched hip/gable/thai/dome roofs with white overhanging fascia & ridge caps
 * - True 2026 Google Satellite sampled roof colors (`properties.rc`) for every building in Rueso
 * - High-res 1024x512 procedural Thai architectural facade atlas + warm glowing night windows
 * - Blender-crafted Hero GLB landmarks (incl. accurate User Red-Roof Home + Attached House v2)
 * - Phase 4 Dynamic Regional 3D Tile Streaming across Southern Thailand (Narathiwat, Yala, Pattani,
 *   Sungai Kolok, Hat Yai) with LRU tile memory management for smooth mobile 60 FPS!
 */
import * as THREE from 'three';
import { GLTFLoader } from '/vendor/three/addons/loaders/GLTFLoader.js';

const ORIGIN_LNG = 101.5161127;
const ORIGIN_LAT = 6.38614;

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

// ── High-Detail 1024x512 Procedural Thai Architectural Facade Atlas ─────────
function createFacadeAtlas() {
  const W = 1024, H = 512;
  const colCanvas = document.createElement('canvas');
  colCanvas.width = W; colCanvas.height = H;
  const ctx = colCanvas.getContext('2d');

  const emCanvas = document.createElement('canvas');
  emCanvas.width = W; emCanvas.height = H;
  const ectx = emCanvas.getContext('2d');
  ectx.fillStyle = '#000000';
  ectx.fillRect(0, 0, W, H);

  // 4 style bands (each 256px wide x 512px tall = ~7m wide x 2 floors tall)
  const bands = [
    { x: 0, base: '#f3efe6', shadow: '#dfd8ca', trim: '#ffffff', frame: '#2a2d34', glass: '#3e6889', glow: '#ffd480', style: 'house' },
    { x: 256, base: '#eceef2', shadow: '#d2d8e2', trim: '#f8fafc', frame: '#1e293b', glass: '#366080', glow: '#ffe194', style: 'shophouse' },
    { x: 512, base: '#f4f6f9', shadow: '#d8e0ea', trim: '#ffffff', frame: '#3b4a5e', glass: '#467fa5', glow: '#c8ecff', style: 'civic' },
    { x: 768, base: '#f9f7f0', shadow: '#e4dfd1', trim: '#10b981', frame: '#0f766e', glass: '#296860', glow: '#ffe290', style: 'mosque' }
  ];

  for (const b of bands) {
    // Base plaster with subtle vertical ambient occlusion gradient per floor
    ctx.fillStyle = b.base;
    ctx.fillRect(b.x, 0, 256, H);

    for (const fy of [0, 256]) {
      const g = ctx.createLinearGradient(0, fy, 0, fy + 256);
      g.addColorStop(0, 'rgba(0,0,0,0.11)');
      g.addColorStop(0.14, 'rgba(0,0,0,0.0)');
      g.addColorStop(0.88, 'rgba(0,0,0,0.0)');
      g.addColorStop(1, 'rgba(0,0,0,0.09)');
      ctx.fillStyle = g;
      ctx.fillRect(b.x, fy, 256, 256);
    }

    // Architectural concrete floor slabs & cornice ledges
    ctx.fillStyle = b.trim;
    ctx.fillRect(b.x, 0, 256, 14);
    ctx.fillRect(b.x, 248, 256, 16);
    ctx.fillRect(b.x, 496, 256, 16);
    ctx.fillStyle = b.shadow;
    ctx.fillRect(b.x, 14, 256, 6);
    ctx.fillRect(b.x, 264, 256, 6);

    // Subtle corner pilasters
    ctx.fillStyle = b.trim;
    ctx.fillRect(b.x, 0, 10, H);
    ctx.fillRect(b.x + 246, 0, 10, H);

    if (b.style === 'house') {
      // Lower wainscot band on ground floor
      ctx.fillStyle = b.shadow;
      ctx.fillRect(b.x + 10, 430, 236, 66);
      // 2 floors x 2 realistic Thai sliding glass windows with white rain-hoods & sills
      for (const fy of [52, 304]) {
        for (const wx of [30, 142]) {
          // Rain drip hood + shadow
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(b.x + wx - 8, fy - 12, 98, 10);
          ctx.fillStyle = 'rgba(0,0,0,0.18)';
          ctx.fillRect(b.x + wx - 6, fy - 2, 94, 6);
          // Bronze aluminum frame
          ctx.fillStyle = b.frame;
          ctx.fillRect(b.x + wx - 3, fy + 2, 88, 114);
          // Reflective glass panes
          const gg = ctx.createLinearGradient(0, fy, 0, fy + 114);
          gg.addColorStop(0, '#2a4c68');
          gg.addColorStop(0.5, b.glass);
          gg.addColorStop(1, '#5d8eb0');
          ctx.fillStyle = gg;
          ctx.fillRect(b.x + wx + 3, fy + 8, 76, 102);
          // Mullions
          ctx.fillStyle = b.frame;
          ctx.fillRect(b.x + wx + 39, fy + 8, 4, 102);
          ctx.fillRect(b.x + wx + 3, fy + 70, 76, 3);
          // White window sill
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(b.x + wx - 7, fy + 116, 96, 8);
          // Warm interior night glow (varied per room so city looks alive!)
          const lit = (wx === 30 || fy === 304);
          ectx.fillStyle = lit ? b.glow : '#3a2b14';
          ectx.fillRect(b.x + wx + 6, fy + 12, 30, 54);
          ectx.fillRect(b.x + wx + 45, fy + 12, 30, 54);
          ectx.fillStyle = lit ? '#e5aa52' : '#261b0c';
          ectx.fillRect(b.x + wx + 6, fy + 76, 30, 30);
          ectx.fillRect(b.x + wx + 45, fy + 76, 30, 30);
        }
      }
    } else if (b.style === 'shophouse') {
      // Upper floor: Thai shophouse balcony + twin glass doors + railing
      ctx.fillStyle = '#cbd5e1';
      ctx.fillRect(b.x + 14, 30, 228, 206);
      ctx.fillStyle = b.frame;
      ctx.fillRect(b.x + 26, 44, 92, 146);
      ctx.fillRect(b.x + 138, 44, 92, 146);
      ctx.fillStyle = b.glass;
      ctx.fillRect(b.x + 32, 50, 80, 134);
      ctx.fillRect(b.x + 144, 50, 80, 134);
      // Balcony steel rail
      ctx.fillStyle = '#1e293b';
      ctx.fillRect(b.x + 14, 168, 228, 7);
      for (let rx = 20; rx < 238; rx += 16) ctx.fillRect(b.x + rx, 172, 4, 64);
      ectx.fillStyle = b.glow;
      ectx.fillRect(b.x + 34, 52, 76, 110);
      ectx.fillRect(b.x + 146, 52, 76, 110);

      // Ground floor: Bright Thai shopfront + sign fascia
      ctx.fillStyle = '#0f766e';
      ctx.fillRect(b.x + 14, 272, 228, 30);
      ctx.fillStyle = '#f8fafc';
      ctx.fillRect(b.x + 28, 282, 120, 10);
      ctx.fillStyle = '#1e293b';
      ctx.fillRect(b.x + 18, 308, 220, 184);
      ctx.fillStyle = '#6da2c2';
      ctx.fillRect(b.x + 28, 320, 200, 164);
      // Glass vertical dividers
      ctx.fillStyle = '#1e293b';
      ctx.fillRect(b.x + 94, 320, 5, 164);
      ctx.fillRect(b.x + 162, 320, 5, 164);
      ectx.fillStyle = '#fff1be';
      ectx.fillRect(b.x + 32, 324, 58, 156);
      ectx.fillRect(b.x + 102, 324, 56, 156);
      ectx.fillRect(b.x + 170, 324, 54, 156);
    } else if (b.style === 'civic') {
      // School / Hospital / Civic wide ribbon windows + vertical columns
      for (const fy of [52, 304]) {
        ctx.fillStyle = b.frame;
        ctx.fillRect(b.x + 20, fy, 216, 118);
        ctx.fillStyle = b.glass;
        ctx.fillRect(b.x + 28, fy + 8, 200, 102);
        // Center column
        ctx.fillStyle = b.base;
        ctx.fillRect(b.x + 120, fy - 8, 16, 134);
        // Window mullions
        ctx.fillStyle = b.frame;
        ctx.fillRect(b.x + 74, fy + 8, 4, 102);
        ctx.fillRect(b.x + 178, fy + 8, 4, 102);
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(b.x + 16, fy + 118, 224, 8);
        ectx.fillStyle = b.glow;
        ectx.fillRect(b.x + 30, fy + 12, 86, 94);
        ectx.fillRect(b.x + 140, fy + 12, 86, 94);
      }
    } else if (b.style === 'mosque') {
      // Emerald Islamic trim + pointed arch windows
      ctx.fillStyle = '#0d9488';
      ctx.fillRect(b.x, 240, 256, 28);
      ctx.fillStyle = '#eab308';
      ctx.fillRect(b.x, 236, 256, 5);
      ctx.fillRect(b.x, 268, 256, 5);
      for (const fy of [52, 308]) {
        for (const wx of [44, 152]) {
          ctx.fillStyle = b.frame;
          ctx.beginPath();
          ctx.arc(b.x + wx + 30, fy + 32, 34, Math.PI, 0);
          ctx.lineTo(b.x + wx + 64, fy + 136);
          ctx.lineTo(b.x + wx - 4, fy + 136);
          ctx.closePath();
          ctx.fill();

          ctx.fillStyle = b.glass;
          ctx.beginPath();
          ctx.arc(b.x + wx + 30, fy + 34, 26, Math.PI, 0);
          ctx.lineTo(b.x + wx + 56, fy + 128);
          ctx.lineTo(b.x + wx + 4, fy + 128);
          ctx.closePath();
          ctx.fill();

          ectx.fillStyle = b.glow;
          ectx.beginPath();
          ectx.arc(b.x + wx + 30, fy + 34, 24, Math.PI, 0);
          ectx.lineTo(b.x + wx + 54, fy + 126);
          ectx.lineTo(b.x + wx + 6, fy + 126);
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
  ctx.fillStyle = '#e5e5e5';
  ctx.fillRect(0, 0, S, S);

  // Overlapping Thai CPAC Monier / terracotta tile courses
  for (let y = 0; y < S; y += 16) {
    const grad = ctx.createLinearGradient(0, y, 0, y + 16);
    grad.addColorStop(0, '#ffffff');
    grad.addColorStop(0.7, '#dedede');
    grad.addColorStop(1, '#929292');
    ctx.fillStyle = grad;
    ctx.fillRect(0, y, S, 16);
  }
  // Vertical rib flutes
  for (let x = 0; x < S; x += 12) {
    ctx.fillStyle = 'rgba(0,0,0,0.16)';
    ctx.fillRect(x, 0, 3, S);
    ctx.fillStyle = 'rgba(255,255,255,0.20)';
    ctx.fillRect(x + 3, 0, 3, S);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

// ── Fast Dynamic Geometry Batcher (Flat Typed Arrays -> Minimal Draw Calls) ─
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

  // Ensures roof / upward surface normal always points +Y (fixes shading & lighting!)
  addUpwardTri(ax, ay, az, bx, by, bz, cx, cy, cz, r, g, b, ua = 0, va = 0, ub = 0, vb = 0, uc = 0, vc = 0) {
    const e1x = bx - ax, e1y = by - ay, e1z = bz - az;
    const e2x = cx - ax, e2y = cy - ay, e2z = cz - az;
    const ny = e1z * e2x - e1x * e2z;
    if (ny < 0) {
      this.addTri(ax, ay, az, cx, cy, cz, bx, by, bz, r, g, b, ua, va, uc, vc, ub, vb);
    } else {
      this.addTri(ax, ay, az, bx, by, bz, cx, cy, cz, r, g, b, ua, va, ub, vb, uc, vc);
    }
  }

  addQuad(ax, ay, az, bx, by, bz, cx, cy, cz, dx, dy, dz, r, g, b, u0 = 0, v0 = 0, u1 = 1, v1 = 1) {
    this.addTri(ax, ay, az, bx, by, bz, cx, cy, cz, r, g, b, u0, v0, u1, v0, u1, v1);
    this.addTri(ax, ay, az, cx, cy, cz, dx, dy, dz, r, g, b, u0, v0, u1, v1, u0, v1);
  }

  addUpwardQuad(ax, ay, az, bx, by, bz, cx, cy, cz, dx, dy, dz, r, g, b, u0 = 0, v0 = 0, u1 = 1, v1 = 1) {
    this.addUpwardTri(ax, ay, az, bx, by, bz, cx, cy, cz, r, g, b, u0, v0, u1, v0, u1, v1);
    this.addUpwardTri(ax, ay, az, cx, cy, cz, dx, dy, dz, r, g, b, u0, v0, u1, v1, u0, v1);
  }

  addOrientedBox(cx, cz, y0, y1, halfL, halfW, ux, uz, vx, vz, r, g, b) {
    const p0x = cx - halfL * ux - halfW * vx, p0z = cz - halfL * uz - halfW * vz;
    const p1x = cx + halfL * ux - halfW * vx, p1z = cz + halfL * uz - halfW * vz;
    const p2x = cx + halfL * ux + halfW * vx, p2z = cz + halfL * uz + halfW * vz;
    const p3x = cx - halfL * ux + halfW * vx, p3z = cz - halfL * uz + halfW * vz;
    this.addUpwardQuad(p0x, y1, p0z, p1x, y1, p1z, p2x, y1, p2z, p3x, y1, p3z, r, g, b);
    this.addQuad(p1x, y0, p1z, p0x, y0, p0z, p0x, y1, p0z, p1x, y1, p1z, r * 0.90, g * 0.90, b * 0.90);
    this.addQuad(p2x, y0, p2z, p1x, y0, p1z, p1x, y1, p1z, p2x, y1, p2z, r * 0.84, g * 0.84, b * 0.84);
    this.addQuad(p3x, y0, p3z, p2x, y0, p2z, p2x, y1, p2z, p3x, y1, p3z, r * 0.90, g * 0.90, b * 0.90);
    this.addQuad(p0x, y0, p0z, p3x, y0, p3z, p3x, y1, p3z, p0x, y1, p0z, r * 0.84, g * 0.84, b * 0.84);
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
          this.addUpwardTri(bx, y0, bz, ax, y0, az, cx, y1, cz, r, g, b);
        } else {
          this.addUpwardQuad(bx, y0, bz, ax, y0, az, dx, y1, dz, ex, y1, ez, r, g, b);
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

function ensureOutwardRing(pts) {
  let area2 = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length];
    area2 += (a[0] * b[1] - b[0] * a[1]);
  }
  return area2 > 0 ? pts.slice().reverse() : pts;
}

function polygonArea2D(pts) {
  let a = 0;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i], q = pts[(i + 1) % pts.length];
    a += p[0] * q[1] - q[0] * p[1];
  }
  return Math.abs(a) * 0.5;
}

// Fast 2D ear-clipping triangulation for L-shaped / U-shaped / complex building roofs (no floating wings!)
function triangulatePolygon2D(pts) {
  const n = pts.length;
  if (n < 3) return [];
  if (n === 3) return [[0, 1, 2]];
  // Ensure CCW winding in (x, z)
  let signedA = 0;
  for (let i = 0; i < n; i++) {
    const a = pts[i], b = pts[(i + 1) % n];
    signedA += a[0] * b[1] - b[0] * a[1];
  }
  const idx = Array.from({ length: n }, (_, i) => i);
  if (signedA < 0) idx.reverse();

  const cross = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  const ptInTri = (p, a, b, c) => {
    const c1 = cross(a, b, p), c2 = cross(b, c, p), c3 = cross(c, a, p);
    return (c1 >= -1e-6 && c2 >= -1e-6 && c3 >= -1e-6);
  };

  const tris = [];
  let guard = n * n;
  while (idx.length > 3 && guard-- > 0) {
    let clipped = false;
    const m = idx.length;
    for (let i = 0; i < m; i++) {
      const i0 = idx[(i + m - 1) % m], i1 = idx[i], i2 = idx[(i + 1) % m];
      const a = pts[i0], b = pts[i1], c = pts[i2];
      if (cross(a, b, c) <= 1e-6) continue;
      let anyInside = false;
      for (let j = 0; j < m; j++) {
        const k = idx[j];
        if (k === i0 || k === i1 || k === i2) continue;
        if (ptInTri(pts[k], a, b, c)) { anyInside = true; break; }
      }
      if (!anyInside) {
        tris.push([i0, i1, i2]);
        idx.splice(i, 1);
        clipped = true;
        break;
      }
    }
    if (!clipped) break;
  }
  if (idx.length === 3) tris.push([idx[0], idx[1], idx[2]]);
  return tris;
}

function addExactPolygonRoof(roofs, details, ring, eaveY, rc, dc) {
  const [rr, rg, rb] = rc;
  const tris = triangulatePolygon2D(ring);
  const fCol = [0.95, 0.95, 0.94];
  const py = eaveY + 0.45;
  // Exact-footprint roof deck (never overhangs empty L-shape notch!)
  for (const [i0, i1, i2] of tris) {
    const a = ring[i0], b = ring[i1], c = ring[i2];
    roofs.addUpwardTri(a[0], py, a[1], b[0], py, b[1], c[0], py, c[1], rr, rg, rb, a[0] * 0.25, a[1] * 0.25, b[0] * 0.25, b[1] * 0.25, c[0] * 0.25, c[1] * 0.25);
  }
  // Crisp white fascia + raised roof border along exact polygon perimeter
  for (let k = 0; k < ring.length; k++) {
    const a = ring[k], b = ring[(k + 1) % ring.length];
    details.addQuad(a[0], eaveY - 0.14, a[1], b[0], eaveY - 0.14, b[1], b[0], py + 0.18, b[1], a[0], py + 0.18, a[1], fCol[0], fCol[1], fCol[2]);
  }
}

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
  if (halfW > halfL) {
    const tmp = halfL; halfL = halfW; halfW = tmp;
    return { cx, cz, halfL, halfW, ux: vx, uz: vz, vx: -ux, vz: -uz };
  }
  return { cx, cz, halfL, halfW, ux, uz, vx, vz };
}

const WALL_PALETTES = {
  house: ['#f6f2ea', '#f2eadf', '#ecf0eb', '#f5ede4', '#ebf1f6', '#f7f3e8'],
  small: ['#f0ebe1', '#e9e3d7', '#e7edf1', '#f2e8dc'],
  shophouse: ['#f3f0e8', '#e9eff4', '#f6eadc', '#e9f0ec', '#f0ebf4', '#f5efdc'],
  civic: ['#f5f7fa', '#eff4f8', '#f5f1e9'],
  hospital: ['#f8fafc'],
  market: ['#f6f0df'],
  mosque: ['#f9f8f3'],
  work: ['#e5eff9'],
  home: ['#f7f1e5']
};

const ROOF_PALETTES = {
  house: ['#b84232', '#9e3b2c', '#3c5e82', '#7d4a36', '#2b6e5e', '#525d6b', '#c45338'],
  small: ['#924836', '#4d6175', '#6b7280', '#7a523c'],
  shophouse: ['#4c5b6e', '#58677a', '#64748b', '#415165'],
  civic: ['#2c5178', '#96342a', '#1d6159', '#3f536e'],
  hospital: ['#1e4d78'],
  market: ['#1e6b92'],
  mosque: ['#0e8f65'],
  work: ['#2563eb'],
  home: ['#b83932']
};

const AWNING_PALETTES = ['#ea580c', '#0d9488', '#2563eb', '#dc2626', '#d97706', '#059669'];
const TCODE_MAP = { h: 'house', s: 'shophouse', c: 'civic', m: 'mosque', p: 'hospital', k: 'small' };
const RCODE_MAP = { M: 'motorway', T: 'trunk', P: 'primary', S: 'secondary', E: 'tertiary', U: 'unclassified', R: 'residential', L: 'living_street', V: 'service', K: 'track', X: 'rail' };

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
  return 0;
}

export function createRuesoCity3DLayer({ map, onModelsStatus, onRegionalUpdate, onRegionalRoadsChanged }) {
  const originMerc = maplibregl.MercatorCoordinate.fromLngLat([ORIGIN_LNG, ORIGIN_LAT], 0);
  const meterScale = originMerc.meterInMercatorCoordinateUnits();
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

  // Warm Natural Lighting
  const hemiLight = new THREE.HemisphereLight(0xe0f2fe, 0x3b4859, 1.05);
  scene.add(hemiLight);
  const sunLight = new THREE.DirectionalLight(0xfff8ed, 1.48);
  sunLight.position.set(170, 290, -150);
  scene.add(sunLight);
  const fillLight = new THREE.DirectionalLight(0xa5d8ff, 0.52);
  fillLight.position.set(-150, 140, 190);
  scene.add(fillLight);

  // Materials — DoubleSide prevents MapLibre negative-Y scale matrix from ever culling roofs/walls!
  const { map: facadeMap, emissiveMap: facadeEmissive } = createFacadeAtlas();
  const roofTex = createRoofTileTexture();

  const wallMat = new THREE.MeshStandardMaterial({
    map: facadeMap,
    emissive: new THREE.Color(0xffd27d),
    emissiveMap: facadeEmissive,
    emissiveIntensity: 0.58,
    vertexColors: true,
    roughness: 0.76,
    metalness: 0.04,
    side: THREE.DoubleSide
  });

  const roofMat = new THREE.MeshStandardMaterial({
    map: roofTex,
    vertexColors: true,
    roughness: 0.48,
    metalness: 0.08,
    side: THREE.DoubleSide
  });

  const detailMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.50,
    metalness: 0.12,
    side: THREE.DoubleSide
  });

  const treeMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.84,
    metalness: 0.0,
    side: THREE.DoubleSide
  });

  const cityGroup = new THREE.Group();
  const regionalGroup = new THREE.Group();
  const heroGroup = new THREE.Group();
  const customModelsGroup = new THREE.Group();
  const routeGroup = new THREE.Group();
  const carGroup = new THREE.Group();
  const highlightGroup = new THREE.Group();
  scene.add(cityGroup, regionalGroup, heroGroup, customModelsGroup, routeGroup, carGroup, highlightGroup);

  let gltfLoader = new GLTFLoader();
  let glbCache = new Map();
  let heroManifest = null;
  let hiddenIdsByHero = new Set();
  let heroExclusionZones = []; // [{ lng, lat, radiusM }]
  let carLoaded = false;
  let carLngLat = [ORIGIN_LNG, ORIGIN_LAT];
  let carBearing = 0;
  let visible = true;
  let terrainEnabled = false;
  let currentMode = 'sat';
  let lastBuildingsGeo = null;
  let lastPoisData = null;
  let lastOverrides = {};
  let selectedId = '';

  // Phase 4 Regional 3D Tile Streaming State
  let regionalIndex = null;
  let regionalIndexTried = false;
  const regionalTileGroups = new Map(); // tileKey -> { group, count, roads, lastUsed }
  const regionalTileLoading = new Set();
  const MAX_ACTIVE_REGIONAL_TILES = 16;

  // Road spatial grid (local meters, 30m cells) -> guarantees 0 trees ever spawn on roads!
  const roadSegs = []; // [{ ax, az, bx, bz, clearR }]
  const roadGrid = new Map();

  function setRoadsData(roadsGeo) {
    roadSegs.length = 0;
    roadGrid.clear();
    if (!roadsGeo || !Array.isArray(roadsGeo.features)) return;
    for (const f of roadsGeo.features) {
      const coords = f.geometry && f.geometry.coordinates;
      if (!Array.isArray(coords) || coords.length < 2) continue;
      const w = Number(f.properties && f.properties.w) || 5.2;
      const clearR = w * 0.5 + 2.6;
      for (let i = 0; i < coords.length - 1; i++) {
        const [ax, az] = lngLatToLocal(coords[i][0], coords[i][1]);
        const [bx, bz] = lngLatToLocal(coords[i + 1][0], coords[i + 1][1]);
        const idx = roadSegs.length;
        roadSegs.push({ ax, az, bx, bz, clearR });
        const gx0 = Math.floor((Math.min(ax, bx) - clearR) / 30);
        const gx1 = Math.floor((Math.max(ax, bx) + clearR) / 30);
        const gz0 = Math.floor((Math.min(az, bz) - clearR) / 30);
        const gz1 = Math.floor((Math.max(az, bz) + clearR) / 30);
        for (let gx = gx0; gx <= gx1; gx++) {
          for (let gz = gz0; gz <= gz1; gz++) {
            const k = `${gx},${gz}`;
            let arr = roadGrid.get(k);
            if (!arr) { arr = []; roadGrid.set(k, arr); }
            arr.push(idx);
          }
        }
      }
    }
  }

  function isPointClearOfRoads(x, z, extra = 0) {
    if (!roadSegs.length) return true;
    const gx = Math.floor(x / 30), gz = Math.floor(z / 30);
    const arr = roadGrid.get(`${gx},${gz}`);
    if (!arr) return true;
    for (let i = 0; i < arr.length; i++) {
      const s = roadSegs[arr[i]];
      const dx = s.bx - s.ax, dz = s.bz - s.az;
      const l2 = dx * dx + dz * dz;
      const t = l2 > 1e-4 ? Math.max(0, Math.min(1, ((x - s.ax) * dx + (z - s.az) * dz) / l2)) : 0;
      const px = s.ax + t * dx, pz = s.az + t * dz;
      const d2 = (x - px) * (x - px) + (z - pz) * (z - pz);
      const r = s.clearR + extra;
      if (d2 < r * r) return false;
    }
    return true;
  }

  function emitRegionalRoads() {
    if (!onRegionalRoadsChanged) return;
    const feats = [];
    for (const rec of regionalTileGroups.values()) {
      if (!rec.roads) continue;
      for (let i = 0; i < rec.roads.length; i++) {
        const [coords, w, ccode] = rec.roads[i];
        feats.push({
          type: 'Feature',
          geometry: { type: 'LineString', coordinates: coords },
          properties: { c: RCODE_MAP[ccode] || 'residential', w: w || 5.2 }
        });
      }
    }
    onRegionalRoadsChanged({ type: 'FeatureCollection', features: feats });
  }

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
      hemiLight.color.setHex(0x7c93b2);
      hemiLight.groundColor.setHex(0x0f172a);
      hemiLight.intensity = 0.78;
      sunLight.color.setHex(0x93c5fd);
      sunLight.intensity = 0.72;
      fillLight.color.setHex(0x38bdf8);
      fillLight.intensity = 0.38;
      wallMat.emissiveIntensity = 1.12;
    } else if (currentMode === 'street') {
      hemiLight.color.setHex(0xf0f9ff);
      hemiLight.groundColor.setHex(0x64748b);
      hemiLight.intensity = 1.12;
      sunLight.color.setHex(0xfffbeb);
      sunLight.intensity = 1.50;
      fillLight.color.setHex(0xbae6fd);
      fillLight.intensity = 0.48;
      wallMat.emissiveIntensity = 0.06;
    } else {
      hemiLight.color.setHex(0xe0f2fe);
      hemiLight.groundColor.setHex(0x3b4859);
      hemiLight.intensity = 1.05;
      sunLight.color.setHex(0xfff8ed);
      sunLight.intensity = 1.48;
      fillLight.color.setHex(0xa5d8ff);
      fillLight.intensity = 0.50;
      wallMat.emissiveIntensity = 0.36;
    }
    if (map) map.triggerRepaint();
  }

  function disposeGroup(grp) {
    while (grp.children.length) {
      const ch = grp.children[0];
      grp.remove(ch);
      if (ch.geometry) ch.geometry.dispose();
    }
  }

  // ── Solid Pitched Roof + White Overhanging Eave Fascia + Ridge Cap ────────
  function addRoofGeometry(roofs, details, obb, eaveY, roofType, hTotal, rc, dc, hash) {
    const { cx, cz, halfL, halfW, ux, uz, vx, vz } = obb;
    const [rr, rg, rb] = rc;
    const [dr, dg, db] = dc;
    const ov = roofType === 'flat' ? 0.08 : 0.24; // crisp Thai eaves — strictly zero road spill!
    const L = Math.max(1.5, halfL + ov);
    const W = Math.max(1.5, halfW + ov);
    const roofH = Math.min(4.8, Math.max(1.4, W * 0.44));

    const pt = (u, v) => [cx + u * ux + v * vx, cz + u * uz + v * vz];
    const [p0x, p0z] = pt(-L, -W);
    const [p1x, p1z] = pt(L, -W);
    const [p2x, p2z] = pt(L, W);
    const [p3x, p3z] = pt(-L, W);

    if (roofType === 'flat') {
      const py = eaveY + 0.68;
      roofs.addUpwardQuad(p0x, eaveY + 0.1, p0z, p1x, eaveY + 0.1, p1z, p2x, eaveY + 0.1, p2z, p3x, eaveY + 0.1, p3z, rr, rg, rb, 0, 0, L * 0.3, W * 0.3);
      const ptRim = 0.32;
      details.addOrientedBox(cx - (W - ptRim) * vx, cz - (W - ptRim) * vz, eaveY, py, L, ptRim, ux, uz, vx, vz, dr, dg, db);
      details.addOrientedBox(cx + (W - ptRim) * vx, cz + (W - ptRim) * vz, eaveY, py, L, ptRim, ux, uz, vx, vz, dr, dg, db);
      details.addOrientedBox(cx - (L - ptRim) * ux, cz - (L - ptRim) * uz, eaveY, py, ptRim, W, ux, uz, vx, vz, dr, dg, db);
      details.addOrientedBox(cx + (L - ptRim) * ux, cz + (L - ptRim) * uz, eaveY, py, ptRim, W, ux, uz, vx, vz, dr, dg, db);
      if (L > 3.5 && W > 2.5) {
        details.addOrientedBox(cx + 0.3 * L * ux, cz + 0.3 * L * uz, eaveY + 0.1, eaveY + 1.35, 0.85, 0.85, ux, uz, vx, vz, 0.35, 0.56, 0.78);
      }
      if (hTotal >= 5.0 && L >= 4.0) {
        const awnCol = hexToRgb01(AWNING_PALETTES[hash % AWNING_PALETTES.length]);
        const ayTop = Math.min(eaveY - 0.8, 3.55);
        const ayBot = ayTop - 0.42;
        const aOut = W + 0.52;
        const [a0x, a0z] = pt(-L * 0.92, W - 0.1);
        const [a1x, a1z] = pt(L * 0.92, W - 0.1);
        const [a2x, a2z] = pt(L * 0.92, aOut);
        const [a3x, a3z] = pt(-L * 0.92, aOut);
        details.addUpwardQuad(a0x, ayTop, a0z, a1x, ayTop, a1z, a2x, ayBot, a2z, a3x, ayBot, a3z, awnCol[0], awnCol[1], awnCol[2]);
      }
      return;
    }

    if (roofType === 'dome') {
      roofs.addUpwardQuad(p0x, eaveY, p0z, p1x, eaveY, p1z, p2x, eaveY, p2z, p3x, eaveY, p3z, rr * 0.78, rg * 0.78, rb * 0.78, 0, 0, 2, 2);
      const domeR = Math.min(L, W) * 0.62;
      const domeH = domeR * 1.18;
      details.addDome(cx, cz, eaveY, domeR, domeH, 14, 6, rr, rg, rb);
      details.addCone(cx, cz, eaveY + domeH - 0.1, eaveY + domeH + Math.max(1.5, domeR * 0.48), 0.22, 0.03, 6, 0.95, 0.76, 0.22);
      return;
    }

    // Crisp white overhanging fascia trim board around pitched roof base!
    const fy0 = eaveY - 0.16, fy1 = eaveY + 0.10;
    const fCol = [0.95, 0.95, 0.94];
    details.addQuad(p0x, fy0, p0z, p1x, fy0, p1z, p1x, fy1, p1z, p0x, fy1, p0z, fCol[0], fCol[1], fCol[2]);
    details.addQuad(p1x, fy0, p1z, p2x, fy0, p2z, p2x, fy1, p2z, p1x, fy1, p1z, fCol[0] * 0.92, fCol[1] * 0.92, fCol[2] * 0.92);
    details.addQuad(p2x, fy0, p2z, p3x, fy0, p3z, p3x, fy1, p3z, p2x, fy1, p2z, fCol[0], fCol[1], fCol[2]);
    details.addQuad(p3x, fy0, p3z, p0x, fy0, p0z, p0x, fy1, p0z, p3x, fy1, p3z, fCol[0] * 0.92, fCol[1] * 0.92, fCol[2] * 0.92);
    // Solid eave soffit underside so roofs NEVER look hollow from below!
    details.addQuad(p0x, eaveY - 0.04, p0z, p3x, eaveY - 0.04, p3z, p2x, eaveY - 0.04, p2z, p1x, eaveY - 0.04, p1z, 0.72, 0.70, 0.68);

    if (roofType === 'gable') {
      const [r0x, r0z] = pt(-L, 0);
      const [r1x, r1z] = pt(L, 0);
      const topY = eaveY + roofH;
      const uTile = Math.max(1, L * 0.45);
      const vTile = Math.max(1, Math.hypot(W, roofH) * 0.55);
      roofs.addUpwardQuad(p0x, eaveY, p0z, p1x, eaveY, p1z, r1x, topY, r1z, r0x, topY, r0z, rr, rg, rb, 0, 0, uTile, vTile);
      roofs.addUpwardQuad(p2x, eaveY, p2z, p3x, eaveY, p3z, r0x, topY, r0z, r1x, topY, r1z, rr * 0.90, rg * 0.90, rb * 0.90, 0, 0, uTile, vTile);
      // Gable end wall triangles
      details.addTri(p1x, eaveY, p1z, p2x, eaveY, p2z, r1x, topY, r1z, dr, dg, db);
      details.addTri(p3x, eaveY, p3z, p0x, eaveY, p0z, r0x, topY, r0z, dr * 0.94, dg * 0.94, db * 0.94);
      // White ridge cap beam
      details.addOrientedBox(cx, cz, topY - 0.06, topY + 0.14, L, 0.16, ux, uz, vx, vz, fCol[0], fCol[1], fCol[2]);
      return;
    }

    // Hip Roof (หลังคาปั้นหยา) or Thai 2-tier stepped hip roof ('thai')
    const ridgeHalf = Math.max(0.3, L - W * 0.68);
    const [r0x, r0z] = pt(-ridgeHalf, 0);
    const [r1x, r1z] = pt(ridgeHalf, 0);
    const topY = eaveY + roofH;
    const uTile = Math.max(1, L * 0.45);
    const vTile = Math.max(1, Math.hypot(W, roofH) * 0.55);

    roofs.addUpwardQuad(p0x, eaveY, p0z, p1x, eaveY, p1z, r1x, topY, r1z, r0x, topY, r0z, rr, rg, rb, 0, 0, uTile, vTile);
    roofs.addUpwardQuad(p2x, eaveY, p2z, p3x, eaveY, p3z, r0x, topY, r0z, r1x, topY, r1z, rr * 0.90, rg * 0.90, rb * 0.90, 0, 0, uTile, vTile);
    roofs.addUpwardTri(p1x, eaveY, p1z, p2x, eaveY, p2z, r1x, topY, r1z, rr * 0.85, rg * 0.85, rb * 0.85, 0, 0, vTile, 0, vTile * 0.5, vTile);
    roofs.addUpwardTri(p3x, eaveY, p3z, p0x, eaveY, p0z, r0x, topY, r0z, rr * 0.85, rg * 0.85, rb * 0.85, 0, 0, vTile, 0, vTile * 0.5, vTile);
    // White ridge cap
    details.addOrientedBox(cx, cz, topY - 0.05, topY + 0.14, ridgeHalf + 0.12, 0.16, ux, uz, vx, vz, fCol[0], fCol[1], fCol[2]);

    if (roofType === 'thai' && L > 5 && W > 3) {
      const L2 = L * 0.62, W2 = W * 0.52;
      const y2 = eaveY + roofH * 0.68;
      const top2 = y2 + roofH * 0.58;
      const r2 = Math.max(0.25, L2 - W2 * 0.68);
      const [q0x, q0z] = pt(-L2, -W2), [q1x, q1z] = pt(L2, -W2);
      const [q2x, q2z] = pt(L2, W2), [q3x, q3z] = pt(-L2, W2);
      const [t0x, t0z] = pt(-r2, 0), [t1x, t1z] = pt(r2, 0);
      roofs.addUpwardQuad(q0x, y2, q0z, q1x, y2, q1z, t1x, top2, t1z, t0x, top2, t0z, rr * 1.05, rg * 1.05, rb * 1.05, 0, 0, uTile * 0.6, vTile * 0.5);
      roofs.addUpwardQuad(q2x, y2, q2z, q3x, y2, q3z, t0x, top2, t0z, t1x, top2, t1z, rr * 0.94, rg * 0.94, rb * 0.94, 0, 0, uTile * 0.6, vTile * 0.5);
      roofs.addUpwardTri(q1x, y2, q1z, q2x, y2, q2z, t1x, top2, t1z, rr * 0.88, rg * 0.88, rb * 0.88, 0, 0, 1, 0, 0.5, 1);
      roofs.addUpwardTri(q3x, y2, q3z, q0x, y2, q0z, t0x, top2, t0z, rr * 0.88, rg * 0.88, rb * 0.88, 0, 0, 1, 0, 0.5, 1);
      details.addOrientedBox(cx, cz, top2 - 0.04, top2 + 0.14, r2 + 0.1, 0.14, ux, uz, vx, vz, fCol[0], fCol[1], fCol[2]);
    }
  }

  function addTreeToBatch(trees, x, z, baseY, scale, hash) {
    const trunkH = 2.0 * scale;
    const crownR = 1.65 * scale;
    const crownH = 2.35 * scale;
    trees.addCone(x, z, baseY - 0.5, baseY + trunkH, 0.24 * scale, 0.15 * scale, 5, 0.34, 0.22, 0.13);
    const greenVar = (hash % 3 === 0) ? [0.13, 0.46, 0.18] : (hash % 3 === 1 ? [0.18, 0.52, 0.22] : [0.11, 0.40, 0.17]);
    trees.addDome(x, z, baseY + trunkH * 0.70, crownR, crownH, 7, 3, greenVar[0], greenVar[1], greenVar[2]);
    trees.addDome(x + 0.45 * scale, z - 0.32 * scale, baseY + trunkH * 1.05, crownR * 0.74, crownH * 0.74, 6, 3, greenVar[0] * 1.18, greenVar[1] * 1.14, greenVar[2] * 1.06);
    trees.addDome(x - 0.40 * scale, z + 0.34 * scale, baseY + trunkH * 0.92, crownR * 0.68, crownH * 0.68, 6, 3, greenVar[0] * 0.92, greenVar[1] * 0.96, greenVar[2] * 0.95);
  }

  // Reusable architectural building builder for both Rueso Core & Phase 4 Regional Tiles
  function appendBuildingToBatches(walls, roofs, details, trees, rawRing, center, id, type, totalH, satRoofHex, ov = {}, addTrees = true) {
    if (!rawRing || rawRing.length < 4) return;
    const hash = hashStr(String(id));
    const roofType = ov.roof || defaultRoofFor(type, totalH, hash);
    const baseY = getGroundY(center[0], center[1]);

    const pts = [];
    for (let k = 0; k < rawRing.length - 1; k++) {
      pts.push(lngLatToLocal(rawRing[k][0], rawRing[k][1]));
    }
    const ring = ensureOutwardRing(pts);
    const obb = computeOBB(ring);

    const wallH = (roofType === 'flat' || roofType === 'dome')
      ? totalH
      : Math.max(2.9, totalH * 0.72);
    const yBot = baseY - 2.2;
    const yTop = baseY + wallH;

    const wallPal = WALL_PALETTES[type] || WALL_PALETTES.house;
    const roofPal = ROOF_PALETTES[type] || ROOF_PALETTES.house;
    const wallHex = ov.wallColor || ov.c || wallPal[hash % wallPal.length];
    // Priority: User override roofColor -> True 2026 Satellite roof color (p.rc) -> Natural Thai palette!
    const roofHex = ov.roofColor || (ov.c ? ov.c : (satRoofHex || roofPal[(hash >>> 3) % roofPal.length]));
    const [wr, wg, wb] = hexToRgb01(wallHex);
    const [rr, rg, rb] = hexToRgb01(roofHex);

    const band = facadeBandFor(type);
    const uMin = band * 0.25 + 0.004;
    const uMax = (band + 1) * 0.25 - 0.004;
    const vFloors = Math.max(0.5, wallH / 6.2);

    for (let k = 0; k < ring.length; k++) {
      const a = ring[k];
      const b = ring[(k + 1) % ring.length];
      const segLen = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (segLen < 0.3) continue;
      const bays = Math.max(1, Math.min(12, Math.round(segLen / 6.8)));
      for (let bi = 0; bi < bays; bi++) {
        const t0 = bi / bays, t1 = (bi + 1) / bays;
        const ax = a[0] + (b[0] - a[0]) * t0, az = a[1] + (b[1] - a[1]) * t0;
        const bx = a[0] + (b[0] - a[0]) * t1, bz = a[1] + (b[1] - a[1]) * t1;
        walls.addQuad(ax, yBot, az, bx, yBot, bz, bx, yTop, bz, ax, yTop, az, wr, wg, wb, uMin, vFloors, uMax, 0);
      }
    }

    // Subtle concrete ground plinth foundation (only for near-rectangular footprints)
    const polyArea = polygonArea2D(ring);
    const obbArea = Math.max(1, 4 * obb.halfL * obb.halfW);
    const rectRatio = polyArea / obbArea;

    if (rectRatio >= 0.88 && obb.halfL < 28 && obb.halfW < 24) {
      details.addOrientedBox(obb.cx, obb.cz, baseY - 0.4, baseY + 0.30, obb.halfL + 0.08, obb.halfW + 0.08, obb.ux, obb.uz, obb.vx, obb.vz, 0.56, 0.55, 0.53);
    }

    if (rectRatio < 0.88 && roofType !== 'dome') {
      // L-shaped / U-shaped / complex building: fit roof EXACTLY to polygon so zero wings float over roads or air!
      addExactPolygonRoof(roofs, details, ring, yTop, [rr, rg, rb], [wr, wg, wb]);
    } else {
      addRoofGeometry(roofs, details, obb, yTop, roofType, totalH, [rr, rg, rb], [wr, wg, wb], hash);
    }

    if (addTrees && (type === 'house' || type === 'civic' || type === 'mosque') && (hash % 7 === 0) && obb.halfL < 20) {
      const side = (hash % 2 === 0) ? 1 : -1;
      const tx = obb.cx + side * (obb.halfW + 2.4) * obb.vx + 1.2 * obb.ux;
      const tz = obb.cz + side * (obb.halfW + 2.4) * obb.vz + 1.2 * obb.uz;
      if (isPointClearOfRoads(tx, tz, 0.6)) {
        addTreeToBatch(trees, tx, tz, baseY, 0.82 + ((hash % 4) * 0.11), hash);
      }
    }
  }

  function makeGroupFromBatches(walls, roofs, details, trees, prefix) {
    const grp = new THREE.Group();
    const add = (batch, mat, name) => {
      if (!batch.pos.length) return;
      const mesh = new THREE.Mesh(batch.toGeometry(), mat);
      mesh.name = `${prefix}-${name}`;
      mesh.frustumCulled = false;
      grp.add(mesh);
    };
    add(walls, wallMat, 'walls');
    add(roofs, roofMat, 'roofs');
    add(details, detailMat, 'details');
    add(trees, treeMat, 'trees');
    return grp;
  }

  // ── Rebuild Rueso Core Architectural City (<65ms) ─────────────────────────
  function rebuildCity(buildingsGeo, poisData, overrides = {}) {
    if (!buildingsGeo || !buildingsGeo.features) return;
    lastBuildingsGeo = buildingsGeo;
    lastPoisData = poisData || lastPoisData;
    lastOverrides = overrides || {};

    disposeGroup(cityGroup);

    const walls = new MeshBatcher(true);
    const roofs = new MeshBatcher(true);
    const details = new MeshBatcher(false);
    const trees = new MeshBatcher(false);

    const customModelEntries = [];
    const customHiddenIds = new Set();
    for (const [bid, ov] of Object.entries(lastOverrides)) {
      if (ov && ov.modelUrl) {
        customHiddenIds.add(bid);
        let lng = null, lat = null;
        if (ov.customGeom) {
          lng = ov.customGeom.lng; lat = ov.customGeom.lat;
        } else {
          const feat = buildingsGeo.features.find((f) => f.properties.id === bid);
          if (feat) {
            let c = feat.properties.c;
            if (typeof c === 'string') try { c = JSON.parse(c); } catch (_) {}
            lng = c[0]; lat = c[1];
          }
        }
        if (lng != null && lat != null) {
          customModelEntries.push({
            id: bid,
            url: ov.modelUrl,
            lng, lat,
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
      const totalH = Math.max(3.2, Number(ov.h !== undefined ? ov.h : p.h) || 5.8);
      const rawRing = f.geometry && f.geometry.coordinates && f.geometry.coordinates[0];
      if (!rawRing || rawRing.length < 4) continue;

      let center = p.c;
      if (typeof center === 'string') try { center = JSON.parse(center); } catch (_) { center = rawRing[0]; }
      // Skip any duplicate Overture/MS polygon sitting directly inside a Hero GLB landmark footprint!
      let insideHero = false;
      for (const z of heroExclusionZones) {
        const dx = (center[0] - z.lng) * 110600;
        const dy = (center[1] - z.lat) * 110540;
        if (dx * dx + dy * dy <= z.radiusM * z.radiusM) { insideHero = true; break; }
      }
      if (insideHero) continue;
      appendBuildingToBatches(walls, roofs, details, trees, rawRing, center, id, type, totalH, p.rc || '', ov, true);
    }

    // Lush tropical tree clusters around parks, schools, mosques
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
          const tx = px + Math.cos(ang) * dist;
          const tz = pz + Math.sin(ang) * dist;
          if (isPointClearOfRoads(tx, tz, 0.8)) {
            addTreeToBatch(trees, tx, tz, by, 1.0 + (t % 3) * 0.25, ph + t);
          }
        }
      }
    }

    const built = makeGroupFromBatches(walls, roofs, details, trees, 'rueso');
    while (built.children.length) cityGroup.add(built.children[0]);

    syncCustomUserModels(customModelEntries);
    updateSelectionHighlight(selectedId);
    if (map) map.triggerRepaint();
  }

  // ── Phase 4: Dynamic Southern Thailand Regional 3D Tile Streaming ─────────
  async function ensureRegionalIndex() {
    if (regionalIndex || regionalIndexTried) return regionalIndex;
    regionalIndexTried = true;
    try {
      const r = await fetch('/data/tiles3d/index.json?v=2');
      if (r.ok) {
        regionalIndex = await r.json();
        if (onRegionalUpdate) onRegionalUpdate(getStats());
      }
    } catch (_) {}
    return regionalIndex;
  }

  async function loadRegionalTile(key) {
    if (regionalTileGroups.has(key) || regionalTileLoading.has(key)) return;
    regionalTileLoading.add(key);
    try {
      const r = await fetch(`/data/tiles3d/t_${key}.json?v=2`);
      if (!r.ok) return;
      const data = await r.json();
      const blds = data && data.b;
      if (!Array.isArray(blds) || !blds.length) return;

      const walls = new MeshBatcher(true);
      const roofs = new MeshBatcher(true);
      const details = new MeshBatcher(false);
      const trees = new MeshBatcher(false);

      for (let i = 0; i < blds.length; i++) {
        const [ring, h, tcode, clng, clat] = blds[i];
        const btype = TCODE_MAP[tcode] || 'house';
        appendBuildingToBatches(walls, roofs, details, trees, ring, [clng, clat], `r_${key}_${i}`, btype, h || 6.0, '', {}, false);
      }
      const grp = makeGroupFromBatches(walls, roofs, details, trees, `reg-${key}`);
      regionalGroup.add(grp);
      regionalTileGroups.set(key, { group: grp, count: blds.length, roads: Array.isArray(data.r) ? data.r : [], lastUsed: Date.now() });

      // LRU eviction if > MAX_ACTIVE_REGIONAL_TILES
      if (regionalTileGroups.size > MAX_ACTIVE_REGIONAL_TILES) {
        const entries = Array.from(regionalTileGroups.entries()).sort((a, b) => a[1].lastUsed - b[1].lastUsed);
        while (regionalTileGroups.size > MAX_ACTIVE_REGIONAL_TILES && entries.length) {
          const [oldKey, rec] = entries.shift();
          regionalGroup.remove(rec.group);
          disposeGroup(rec.group);
          regionalTileGroups.delete(oldKey);
        }
      }
      emitRegionalRoads();
      if (onRegionalUpdate) onRegionalUpdate(getStats());
      if (map) map.triggerRepaint();
    } catch (_) {
    } finally {
      regionalTileLoading.delete(key);
    }
  }

  async function updateRegionalTiles() {
    if (!map || !visible) return;
    if (map.getZoom() < 13.6) return;
    const idx = await ensureRegionalIndex();
    if (!idx || !idx.tiles) return;

    const tileDeg = idx.tileDeg || 0.03;
    const b = map.getBounds();
    const minIx = Math.floor(b.getWest() / tileDeg);
    const maxIx = Math.floor(b.getEast() / tileDeg);
    const minIy = Math.floor(b.getSouth() / tileDeg);
    const maxIy = Math.floor(b.getNorth() / tileDeg);

    // Prioritize tiles closest to map center
    const c = map.getCenter();
    const cIx = c.lng / tileDeg;
    const cIy = c.lat / tileDeg;
    const wanted = [];
    for (let ix = minIx; ix <= maxIx; ix++) {
      for (let iy = minIy; iy <= maxIy; iy++) {
        const key = `${ix}_${iy}`;
        if (idx.tiles[key]) {
          const d2 = (ix + 0.5 - cIx) ** 2 + (iy + 0.5 - cIy) ** 2;
          wanted.push({ key, d2 });
        }
      }
    }
    wanted.sort((a, b) => a.d2 - b.d2);
    const top = wanted.slice(0, 9);
    const now = Date.now();
    for (const w of top) {
      const existing = regionalTileGroups.get(w.key);
      if (existing) {
        existing.lastUsed = now;
      } else {
        loadRegionalTile(w.key);
      }
    }
  }

  function getStats() {
    let regLoaded = 0;
    for (const rec of regionalTileGroups.values()) regLoaded += rec.count;
    return {
      coreCount: lastBuildingsGeo ? lastBuildingsGeo.features.length : 0,
      regionalLoaded: regLoaded,
      activeTiles: regionalTileGroups.size,
      totalRegionalCatalog: regionalIndex ? regionalIndex.totalBuildings : 0,
      heroCount: heroGroup.children.length,
      carLoaded
    };
  }

  // ── Load GLB Helper ───────────────────────────────────────────────────────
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
      clone.position.set(lx, baseY - 0.12, lz);
      clone.rotation.set(0, -((item.rotateDeg || 0) * Math.PI) / 180, 0);
      const s = item.scale || 1.0;
      clone.scale.set(s, s, s);
      clone.userData = { item };
      clone.traverse((o) => {
        if (o.isMesh) {
          o.frustumCulled = false;
          if (o.material) {
            if (Array.isArray(o.material)) o.material.forEach((m) => { m.side = THREE.DoubleSide; });
            else o.material.side = THREE.DoubleSide;
          }
        }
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
      const res = await fetch('/data/rueso-3d-models.json?v=7');
      heroManifest = await res.json();
      hiddenIdsByHero.clear();
      heroExclusionZones = [];
      const models = heroManifest.models || [];
      for (const m of models) {
        if (Array.isArray(m.replacesIds)) m.replacesIds.forEach((id) => hiddenIdsByHero.add(id));
        if (m.hideRadiusM && m.lng && m.lat) {
          heroExclusionZones.push({ lng: m.lng, lat: m.lat, radiusM: Number(m.hideRadiusM) });
        }
      }
      if (lastBuildingsGeo) rebuildCity(lastBuildingsGeo, lastPoisData, lastOverrides);

      disposeGroup(heroGroup);
      let loadedCount = 0;
      await Promise.all(models.map(async (m) => {
        if (await placeModelInto(heroGroup, m)) loadedCount++;
      }));

      if (heroManifest.carModel && heroManifest.carModel.url && !carLoaded) {
        try {
          const carScene = await loadGLB(heroManifest.carModel.url);
          const car = carScene.clone(true);
          const cs = heroManifest.carModel.scale || 2.15;
          car.scale.set(cs, cs, cs);
          car.traverse((o) => {
            if (o.isMesh) {
              o.frustumCulled = false;
              if (o.material) o.material.side = THREE.DoubleSide;
            }
          });
          const ringGeo = new THREE.RingGeometry(2.6, 3.4, 28);
          ringGeo.rotateX(-Math.PI / 2);
          const ringMat = new THREE.MeshBasicMaterial({ color: 0x00d4b8, transparent: true, opacity: 0.78, side: THREE.DoubleSide });
          const ringMesh = new THREE.Mesh(ringGeo, ringMat);
          ringMesh.position.y = 0.22;
          ringMesh.frustumCulled = false;

          disposeGroup(carGroup);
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
    disposeGroup(customModelsGroup);
    if (!entries || !entries.length) return;
    await Promise.all(entries.map((e) => placeModelInto(customModelsGroup, e)));
  }

  function refreshHeroElevations() {
    for (const ch of heroGroup.children) {
      const it = ch.userData && ch.userData.item;
      if (it) ch.position.y = getGroundY(it.lng, it.lat) + (it.altitude || 0) - 0.12;
    }
    for (const ch of customModelsGroup.children) {
      const it = ch.userData && ch.userData.item;
      if (it) ch.position.y = getGroundY(it.lng, it.lat) + (it.altitude || 0) - 0.12;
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
    carGroup.rotation.set(0, -(carBearing * Math.PI) / 180, 0);
    if (map) map.triggerRepaint();
  }

  function updateSelectionHighlight(id) {
    selectedId = id || '';
    disposeGroup(highlightGroup);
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
      return new THREE.Vector3(x, baseY + h + 2.5, z);
    });
    const geo = new THREE.BufferGeometry().setFromPoints(pts);
    const mat = new THREE.LineBasicMaterial({ color: 0xfde047, linewidth: 2 });
    const loop = new THREE.Line(geo, mat);
    loop.frustumCulled = false;
    highlightGroup.add(loop);

    const [cx, cz] = lngLatToLocal(center[0], center[1]);
    const beaconGeo = new THREE.OctahedronGeometry(1.6, 0);
    const beaconMat = new THREE.MeshBasicMaterial({ color: 0xfde047 });
    const beacon = new THREE.Mesh(beaconGeo, beaconMat);
    beacon.position.set(cx, baseY + h + 6.0, cz);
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
        ensureRegionalIndex().then(() => updateRegionalTiles());
      }
    },
    render(gl, matrix) {
      if (!renderer || !visible) return;
      camera.projectionMatrix = new THREE.Matrix4().fromArray(matrix).multiply(baseModelMatrix);
      renderer.resetState();
      // Clear stale MapLibre fill-extrusion depth buffer so invisible 0.01-opacity click boxes
      // NEVER punch holes through our 3D pitched roofs or Blender GLB houses!
      if (!terrainEnabled) {
        gl.depthMask(true);
        gl.clear(gl.DEPTH_BUFFER_BIT);
      }
      renderer.render(scene, camera);
    },
    onRemove() {}
  };

  function setRouteCoords(coordsList) {
    disposeGroup(routeGroup);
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
        batch.addUpwardQuad(ax - nx, y, az - nz, ax + nx, y, az + nz, bx + nx, y, bz + nz, bx - nx, y, bz - nz, col[0], col[1], col[2]);
      }
      if (batch.pos.length) {
        const mat = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.88, side: THREE.DoubleSide });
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
    setRoadsData,
    applyLighting,
    updateCar,
    setRouteCoords,
    updateSelectionHighlight,
    refreshHeroElevations,
    updateRegionalTiles,
    getStats,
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
