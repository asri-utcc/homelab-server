// IRON DOMINION — Grounded Isometric Diorama Renderer (v8)
//
// Why this exists: the building/unit art is pre-rendered at a fixed ~35° isometric angle.
// Standing those images up as billboards under a free perspective camera made every
// building look like a cut-out floating over a blurry plane. This renderer instead:
//   • locks an orthographic camera to the exact angle the art was painted at (35.26° / 45°),
//   • scales every building so the base drawn in its image matches its real footprint,
//   • plants each sprite on its ground anchor with soft sun-cast shadows + contact shadows,
//   • paints the ground from CC0 aerial photo textures (grass, soil, rock, shore, forest floor)
//     blended per tile, with worn-earth aprons under every building and real relief/lighting,
//   • renders rivers with ripples, shore foam and sun glints, and fog of war as drifting cloud.
import * as THREE from '../../vendor/three/three.module.min.js';
import { BUILDINGS, TILE_SIZE } from '../config/catalog.js';
import { FACTIONS } from '../config/factions.js';
import { getBuildingSpriteKey, getUnitSpriteKey } from './spriteKeys.js';
import { QuadBatch, RibbonBatch } from './isoBatches.js';
import { TERRAIN_VS, TERRAIN_FS, WATER_VS, WATER_FS, ZONE_FS } from './isoShaders.js';
import * as TX from './isoTextures.js';

const T = TILE_SIZE;
const DEG = Math.PI / 180;
const PITCH = 35.26 * DEG;
const YAW = 45 * DEG;
const SIN_P = Math.sin(PITCH);
const CAM_DIST = 6000;
const RIGHT_X = Math.cos(YAW), RIGHT_Z = -Math.sin(YAW);    // screen right on the ground
const TOWARD_X = Math.sin(YAW), TOWARD_Z = Math.cos(YAW);   // screen down on the ground
const SUN = new THREE.Vector3(-RIGHT_X * 0.62 + TOWARD_X * 0.36, 1.0, -RIGHT_Z * 0.62 + TOWARD_Z * 0.36).normalize();
const SHADOW_SHEAR = [0.74, 0.27];
const AIR_SHADOW_SHEAR = [0.1, 0.32];
const BRIDGE_Y = 3;
const WATER_Y = -5;

export function detectDeviceGraphicsTier() {
  const coarse = typeof window !== 'undefined' && window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
  const narrow = typeof window !== 'undefined' && window.innerWidth <= 860;
  const touchUa = typeof navigator !== 'undefined' && /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent || '');
  return (coarse || narrow || touchUa) ? 'mobile' : 'pc';
}

export const GRAPHICS_TIERS = {
  pc: {
    id: 'pc', label: 'PC คมชัดสูง (Ultra HD)', shortLabel: '🖥️ PC HD',
    maxDpr: 2.0, antialias: true, hq: true, texSuffix: '', terrainSub: 3, border: 12, treeRing: 7,
    treesPerTile: 3, tufts: 1.6, splatRes: 8, fogEvery: 2, minimapEvery: 2, anisotropy: 8
  },
  mobile: {
    id: 'mobile', label: 'มือถือ ลื่นไหลประหยัดพลังงาน', shortLabel: '📱 Mobile Lite',
    maxDpr: 1.6, antialias: false, hq: false, texSuffix: '_m', terrainSub: 2, border: 8, treeRing: 5,
    treesPerTile: 2, tufts: 0.6, splatRes: 6, fogEvery: 5, minimapEvery: 6, anisotropy: 2
  }
};

const THEMES = {
  temperate: {
    layers: { grassA: 'rocky_terrain_02', grassB: 'grass_ground', dirt: 'aerial_ground_rock', rock: 'aerial_rocks_02', shore: 'river_small_rocks', forest: 'brown_mud_leaves_01' },
    clear: 0x0c1014, sun: [1.04, 0.99, 0.9], sky: [0.9, 0.95, 1.02], tint: [1, 1, 1],
    deep: [0.05, 0.19, 0.23], shallow: [0.22, 0.4, 0.37], skyRefl: [0.55, 0.7, 0.78],
    trees: [['env_tree_oak', 0.42], ['env_tree_pine', 0.58]],
    mini: { 0: '#5d7a3a', 1: '#6e7a52', 2: '#2f4a24', 3: '#2b5a68', 4: '#8a6a44', 5: '#77766c', 6: '#8f7656' }
  },
  autumn: {
    layers: { grassA: 'leafy_grass', grassB: 'sparse_grass', dirt: 'forrest_sand_01', rock: 'aerial_rocks_02', shore: 'river_small_rocks', forest: 'leaves_forest_ground' },
    clear: 0x120e0b, sun: [1.08, 0.97, 0.84], sky: [0.98, 0.93, 0.88], tint: [1.02, 0.99, 0.95],
    deep: [0.06, 0.17, 0.2], shallow: [0.25, 0.36, 0.32], skyRefl: [0.7, 0.66, 0.6],
    trees: [['env_tree_autumn', 0.66], ['env_tree_pine', 0.2], ['env_tree_oak', 0.14]],
    mini: { 0: '#7a6a3a', 1: '#7a6e52', 2: '#7a3e1c', 3: '#2b5060', 4: '#8a6a44', 5: '#77706a', 6: '#8f7656' }
  },
  desert: {
    layers: { grassA: 'sand_01', grassB: 'withered_grass', dirt: 'gravelly_sand', rock: 'aerial_ground_rock', shore: 'coast_sand_01', forest: 'sparse_grass' },
    clear: 0x14100b, sun: [1.08, 1.0, 0.88], sky: [1.0, 0.96, 0.9], tint: [1, 0.99, 0.96],
    deep: [0.04, 0.22, 0.26], shallow: [0.26, 0.46, 0.42], skyRefl: [0.66, 0.74, 0.78],
    trees: [['env_tree_oak', 0.7], ['env_tree_pine', 0.3]],
    mini: { 0: '#c4a874', 1: '#b09a72', 2: '#6a7a3a', 3: '#2b6a78', 4: '#8a6a44', 5: '#8a7a64', 6: '#a88a5e' }
  },
  tundra: {
    layers: { grassA: 'snow_03', grassB: 'snow_field_aerial', dirt: 'dry_mud_field_001', rock: 'aerial_rocks_02', shore: 'river_small_rocks', forest: 'grass_path_3' },
    clear: 0x0d1116, sun: [0.98, 1.0, 1.06], sky: [0.92, 0.97, 1.06], tint: [0.98, 1.0, 1.03],
    deep: [0.05, 0.16, 0.24], shallow: [0.25, 0.38, 0.44], skyRefl: [0.7, 0.8, 0.9],
    trees: [['env_tree_pine', 1.0]],
    mini: { 0: '#b8c0c4', 1: '#9aa4a8', 2: '#3a5048', 3: '#2b4a68', 4: '#8a6a44', 5: '#7a8088', 6: '#8a8476' }
  }
};

// World-unit sizing for squads. h = figure height, w = vehicle width (camera-plane units)
const UNIT_CFG = {
  rifle: { mode: 'infantry', h: 23, members: [[0, -8, 1], [-9, 1, 0.97], [9, 1, 0.98], [0, 10, 0.96]] },
  rocket: { mode: 'infantry', h: 23, members: [[-8, -4, 1], [8, -3, 0.98], [0, 8, 1]] },
  commando: { mode: 'infantry', h: 25, members: [[-6, -3, 1.02], [6, 4, 0.98]] },
  engineer: { mode: 'infantry', h: 23, members: [[-6, -2, 1], [6, 5, 0.96]] },
  cavalry: { mode: 'cavalry', h: 31, members: [[0, -11, 1.03], [-13, 6, 0.97], [13, 6, 0.98]] },
  scout: { mode: 'cavalry', h: 29, members: [[0, -10, 1.02], [-12, 6, 0.96], [12, 6, 0.97]] },
  samurai_cavalry: { mode: 'cavalry', h: 32, members: [[0, -11, 1.04], [-13, 7, 0.98], [13, 7, 0.98]] },
  mamluk_cavalry: { mode: 'cavalry', h: 32, members: [[0, -11, 1.04], [-13, 7, 0.98], [13, 7, 0.98]] },
  war_elephant: { mode: 'elephant', h: 50, members: [[0, 0, 1]] },
  hero_elephant: { mode: 'elephant', h: 60, members: [[0, 0, 1]] },
  hero_horse: { mode: 'hero', h: 40, members: [[0, 0, 1]] },
  harvester: { mode: 'vehicle', w: 54, members: [[0, 0, 1]] },
  tank: { mode: 'vehicle', w: 46, members: [[0, 0, 1]] },
  heavy_tank: { mode: 'vehicle', w: 54, members: [[0, 0, 1]] },
  artillery: { mode: 'vehicle', w: 52, members: [[0, 0, 1]] },
  prism_tank: { mode: 'vehicle', w: 52, members: [[0, 0, 1]] },
  apocalypse_tank: { mode: 'vehicle', w: 60, members: [[0, 0, 1]] },
  zhuge_rocket: { mode: 'vehicle', w: 48, members: [[0, 0, 1]] },
  chopper: { mode: 'air', w: 58, alt: 58, members: [[0, 0, 1]] }
};
const NATIVE_FACING = { unit_mamluk_cavalry: -1 };
const BUILD_FIT = {
  hq: 1.08, superweapon: 1.06, wall: 1.16, gate: 1.08, pillbox: 1.3, sam_turret: 1.3,
  prism_tower: 1.42, tesla_coil: 1.42, flame_tower: 1.42, naga_cannon: 1.36, shogun_tower: 1.42, siphon_tower: 1.36
};
const SMOKESTACKS = { refinery: 'smoke', factory: 'smoke', power: 'steam', reactor: 'steam', tech_center: 'steam' };

function hash2(x, y) {
  let n = Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263);
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
}

function valueNoise(x, y) {
  const xi = Math.floor(x), yi = Math.floor(y);
  const xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const a = hash2(xi, yi), b = hash2(xi + 1, yi), c = hash2(xi, yi + 1), d = hash2(xi + 1, yi + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

function boxBlur(src, w, h, r, passes = 2) {
  let a = src, b = new Float32Array(src.length);
  const inv = 1 / (2 * r + 1);
  for (let p = 0; p < passes; p++) {
    for (let y = 0; y < h; y++) {
      const row = y * w;
      let acc = 0;
      for (let k = -r; k <= r; k++) acc += a[row + Math.min(w - 1, Math.max(0, k))];
      for (let x = 0; x < w; x++) {
        b[row + x] = acc * inv;
        acc += a[row + Math.min(w - 1, x + r + 1)] - a[row + Math.max(0, x - r)];
      }
    }
    for (let x = 0; x < w; x++) {
      let acc = 0;
      for (let k = -r; k <= r; k++) acc += b[Math.min(h - 1, Math.max(0, k)) * w + x];
      for (let y = 0; y < h; y++) {
        a[y * w + x] = acc * inv;
        acc += b[Math.min(h - 1, y + r + 1) * w + x] - b[Math.max(0, y - r) * w + x];
      }
    }
  }
  return a;
}

const _colorCache = new Map();
function parseColor(str, fallback = [1, 0.7, 0.3]) {
  if (!str) return fallback;
  let c = _colorCache.get(str);
  if (c) return c;
  c = fallback;
  if (str[0] === '#') {
    const h = str.length === 4 ? str.slice(1).split('').map(ch => ch + ch).join('') : str.slice(1, 7);
    const v = parseInt(h, 16);
    if (!Number.isNaN(v)) c = [((v >> 16) & 255) / 255, ((v >> 8) & 255) / 255, (v & 255) / 255];
  } else {
    const m = str.match(/rgba?\(([^)]+)\)/);
    if (m) {
      const p = m[1].split(',').map(s => parseFloat(s));
      c = [p[0] / 255, p[1] / 255, p[2] / 255, p[3] ?? 1];
    }
  }
  _colorCache.set(str, c);
  return c;
}

export class BattlefieldRenderer {
  constructor(canvas, minimapCanvas, overlayCanvas = null, graphicsMode = 'auto') {
    this.canvas = canvas;
    this.miniCanvas = minimapCanvas;
    this.miniCtx = minimapCanvas ? minimapCanvas.getContext('2d') : null;
    this.graphicsMode = graphicsMode || 'auto';
    this.activeTierId = this.graphicsMode === 'auto' ? detectDeviceGraphicsTier() : this.graphicsMode;
    this.tier = GRAPHICS_TIERS[this.activeTierId] || GRAPHICS_TIERS.pc;
    this._frameCount = 0;

    if (!overlayCanvas) {
      overlayCanvas = document.createElement('canvas');
      overlayCanvas.id = 'hud2dCanvas';
      overlayCanvas.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;pointer-events:none;z-index:2;';
      canvas.parentNode.insertBefore(overlayCanvas, canvas.nextSibling);
    }
    this.overlayCanvas = overlayCanvas;
    this.ctx = overlayCanvas.getContext('2d');
    this.width = window.innerWidth;
    this.height = window.innerHeight;
    this.dpr = Math.min(window.devicePixelRatio || 1, this.tier.maxDpr);

    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: !!this.tier.antialias,
      powerPreference: this.activeTierId === 'pc' ? 'high-performance' : 'default',
      alpha: false
    });
    this.renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
    this.renderer.toneMapping = THREE.NoToneMapping;
    this.renderer.autoClear = false;
    this.renderer.setClearColor(0x0c1014, 1);

    // Fixed isometric orthographic camera — the angle the art was painted at
    this.camera3d = new THREE.OrthographicCamera(-1, 1, 1, -1, 50, CAM_DIST * 2);
    this.camera3d.position.set(Math.sin(YAW) * Math.cos(PITCH), Math.sin(PITCH), Math.cos(YAW) * Math.cos(PITCH)).multiplyScalar(CAM_DIST);
    this.camera3d.lookAt(0, 0, 0);
    this.camera3d.updateMatrixWorld();
    this.camRight = new THREE.Vector3();
    this.camUp = new THREE.Vector3();
    const back = new THREE.Vector3();
    this.camera3d.matrixWorld.extractBasis(this.camRight, this.camUp, back);
    this.forward = back.clone().negate();
    this.viewDir = back.clone();
    this._camOffset = this.camera3d.position.clone();
    this._target = new THREE.Vector3();
    this._ppu = 0;

    // HUD compatibility (the view no longer tilts or spins)
    this.pitchAngles = [PITCH, PITCH, PITCH];
    this.pitchMode = 0;
    this.targetPitch = PITCH;
    this.yawAngle = 0;

    this.groundScene = new THREE.Scene();
    this.spriteScene = new THREE.Scene();
    this.fxScene = new THREE.Scene();
    const hemi = new THREE.HemisphereLight(0xdfe8f0, 0x4a4030, 1.1);
    const sun = new THREE.DirectionalLight(0xfff1dc, 1.6);
    sun.position.copy(SUN).multiplyScalar(1000);
    this.groundScene.add(hemi, sun);

    this.loader = new THREE.TextureLoader();
    this._texCache = new Map();
    this.meta = null;
    fetch('assets/iso/meta.json?v=8').then(r => r.json()).then(m => { this.meta = m; }).catch(() => { this.meta = {}; });

    this.tex = {
      glow: TX.makeGlowTexture(),
      smoke: TX.makeSmokeTexture(),
      flame: TX.makeFlameTexture(),
      ring: TX.makeRingTexture(0.09, 0.2),
      dashRing: TX.makeDashRingTexture(),
      blob: TX.makeBlobTexture(false),
      blobSq: TX.makeBlobTexture(true),
      footprint: TX.makeFootprintTexture(),
      crate: TX.makeCrateTexture(),
      beam: TX.makeBeamTexture(),
      plank: TX.makePlankTexture()
    };

    this._makeFxBatches();
    this._sprites = new Map();   // key -> { m, sprite, shadow }
    this._banners = new Map();   // color -> QuadBatch
    this._tufts = null;
    this._staticKeys = new Set();
    this._facing = new Map();
    this._screenInfo = new Map(); // entity id -> { topH }
    this._amb = [];
    this._lastTime = performance.now();
    this.world = null;
    this._builtMapKey = null;
    this._miniBase = null;

    this.resize();
  }

  // ═════════════════════════════════════════════════════════════════════════
  // SETUP
  // ═════════════════════════════════════════════════════════════════════════
  _makeFxBatches() {
    const t = this.tex;
    const G = (o) => { const b = new QuadBatch({ orient: 'ground', ...o }); this.groundScene.add(b.mesh); return b; };
    const F = (o) => { const b = new QuadBatch({ orient: 'camera', depthTest: true, ...o }); this.fxScene.add(b.mesh); return b; };
    // ground-lying layers, in draw order
    this.aoStatic = G({ texture: t.blob, renderOrder: 3, capacity: 1024 });
    this.aoBatch = G({ texture: t.blob, renderOrder: 3, capacity: 256 });
    this.aoSqBatch = G({ texture: t.blobSq, renderOrder: 3, capacity: 96 });
    this.groundGlow = G({ texture: t.glow, blending: 'additive', renderOrder: 6, capacity: 128 });
    this.ringBatch = G({ texture: t.ring, renderOrder: 6, capacity: 256 });
    this.ringAdd = G({ texture: t.ring, blending: 'additive', renderOrder: 6, capacity: 128 });
    this.dashBatch = G({ texture: t.dashRing, blending: 'additive', renderOrder: 6, capacity: 64 });
    this.footBatch = G({ texture: t.footprint, renderOrder: 6, capacity: 96 });
    this.pathRibbons = new RibbonBatch(t.beam, { capacity: 1400, depthTest: false, renderOrder: 6 });
    this.groundScene.add(this.pathRibbons.mesh);
    // airborne effects (depth-tested against sprites)
    this.smokeBatch = F({ texture: t.smoke, renderOrder: 20, capacity: 400 });
    this.flameBatch = F({ texture: t.flame, anchor: [0.5, 0.04], blending: 'additive', renderOrder: 21, capacity: 200 });
    this.glowBatch = F({ texture: t.glow, blending: 'additive', renderOrder: 22, capacity: 900 });
    this.ribbons = new RibbonBatch(t.beam, { capacity: 700, renderOrder: 23 });
    this.fxScene.add(this.ribbons.mesh);
    this._fxBatches = [this.aoBatch, this.aoSqBatch, this.groundGlow, this.ringBatch, this.ringAdd, this.dashBatch,
      this.footBatch, this.smokeBatch, this.flameBatch, this.glowBatch];
  }

  _loadTex(url, { repeat = false } = {}) {
    let tex = this._texCache.get(url);
    if (tex) return tex;
    tex = this.loader.load(url);
    tex.colorSpace = THREE.NoColorSpace;
    tex.anisotropy = this.tier.anisotropy;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.magFilter = THREE.LinearFilter;
    if (repeat) tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    this._texCache.set(url, tex);
    return tex;
  }

  _spriteSet(key, air = false) {
    const id = air ? `${key}#air` : key;
    let s = this._sprites.get(id);
    if (s) return s;
    const m = this.meta && this.meta[key];
    if (!m) return null;
    const sprite = new QuadBatch({
      texture: this._loadTex(`assets/iso/${key}.webp?v=8`),
      anchor: [m.ax / m.w, 1 - m.ay / m.h],
      depthTest: true, depthWrite: true, alphaTest: 0.32, renderOrder: 10, capacity: 24, desat: 0.6,
      sway: key.startsWith('env_tree') ? 0.022 : 0
    });
    const pad = m.shPad;
    const fullW = m.w + pad * 2;
    const fullH = m.h + pad * 2;
    const below = air ? m.h - m.ay + pad : pad * 0.55;
    const quadH = m.ay + pad + below;
    const shadow = new QuadBatch({
      texture: this._loadTex(`assets/iso/${key}_sh.webp?v=8`),
      anchor: [(m.ax + pad) / fullW, below / quadH],
      uvMin: [0, (m.h - m.ay + pad - below) / fullH], uvMax: [1, 1],
      shear: air ? AIR_SHADOW_SHEAR : SHADOW_SHEAR,
      renderOrder: 4, capacity: 24
    });
    sprite.setView(this.camRight, this.camUp);
    shadow.setView(this.camRight, this.camUp);
    this.spriteScene.add(sprite.mesh);
    this.groundScene.add(shadow.mesh);
    s = { m, sprite, shadow, shW: fullW / m.w, shH: quadH / m.h };
    this._sprites.set(id, s);
    return s;
  }

  _banner(color) {
    let b = this._banners.get(color);
    if (!b) {
      b = new QuadBatch({ texture: TX.makeBannerTexture(color), anchor: [0.25, 0.01], depthTest: true, depthWrite: true, alphaTest: 0.3, renderOrder: 10, capacity: 32, sway: 0.05 });
      b.setView(this.camRight, this.camUp);
      this.spriteScene.add(b.mesh);
      this._banners.set(color, b);
    }
    return b;
  }

  // ═════════════════════════════════════════════════════════════════════════
  // CAMERA & PICKING
  // ═════════════════════════════════════════════════════════════════════════
  setGraphicsMode(mode = 'auto') {
    this.graphicsMode = ['auto', 'pc', 'mobile'].includes(mode) ? mode : 'auto';
    const next = this.graphicsMode === 'auto' ? detectDeviceGraphicsTier() : this.graphicsMode;
    const changed = next !== this.activeTierId;
    this.activeTierId = next;
    this.tier = GRAPHICS_TIERS[next] || GRAPHICS_TIERS.pc;
    this.resize();
    if (changed) this._builtMapKey = null;
    return this.tier;
  }

  resize() {
    if (this.graphicsMode === 'auto') {
      const autoId = detectDeviceGraphicsTier();
      if (autoId !== this.activeTierId) {
        this.activeTierId = autoId;
        this.tier = GRAPHICS_TIERS[autoId];
        this._builtMapKey = null;
      }
    }
    this.dpr = Math.min(window.devicePixelRatio || 1, this.tier.maxDpr);
    this.width = window.innerWidth;
    this.height = window.innerHeight;
    this.renderer.setPixelRatio(this.dpr);
    this.renderer.setSize(this.width, this.height, false);
    this.overlayCanvas.width = Math.floor(this.width * this.dpr);
    this.overlayCanvas.height = Math.floor(this.height * this.dpr);
    this.overlayCanvas.style.width = `${this.width}px`;
    this.overlayCanvas.style.height = `${this.height}px`;
    this._ppu = 0;
  }

  cyclePitch() { return 'มุมไอโซเมตริกคงที่'; }
  rotateCamera() { /* fixed isometric view: art is painted from one angle */ }
  resetCameraAngle() { /* nothing to reset */ }

  _syncCamera(cam) {
    const ppu = Math.max(0.05, cam.zoom);
    let tx = cam.x + this.width / (2 * cam.zoom);
    let tz = cam.y + this.height / (2 * cam.zoom);
    if (cam.shake > 0) {
      tx += (Math.random() - 0.5) * cam.shake * 1.4;
      tz += (Math.random() - 0.5) * cam.shake * 1.4;
    }
    this._target.set(tx, 0, tz);
    this.camera3d.position.set(tx + this._camOffset.x, this._camOffset.y, tz + this._camOffset.z);
    if (ppu !== this._ppu || this._camW !== this.width || this._camH !== this.height) {
      this._ppu = ppu;
      this._camW = this.width;
      this._camH = this.height;
      const hw = this.width / (2 * ppu), hh = this.height / (2 * ppu);
      this.camera3d.left = -hw; this.camera3d.right = hw;
      this.camera3d.top = hh; this.camera3d.bottom = -hh;
      this.camera3d.updateProjectionMatrix();
    }
    this.camera3d.updateMatrixWorld();
  }

  _groundHit(px, py, pz, h0) {
    const f = this.forward;
    const t = (h0 - py) / f.y;
    return [px + f.x * t, pz + f.z * t];
  }

  screenToWorld(sx, sy, camera) {
    const cam = camera;
    const ppu = Math.max(0.05, cam.zoom);
    const tx = cam.x + this.width / (2 * cam.zoom);
    const tz = cam.y + this.height / (2 * cam.zoom);
    const dx = (sx - this.width * 0.5) / ppu;
    const dy = (sy - this.height * 0.5) / ppu;
    const px = tx + this.camRight.x * dx - this.camUp.x * dy;
    const py = this.camRight.y * dx - this.camUp.y * dy;
    const pz = tz + this.camRight.z * dx - this.camUp.z * dy;
    let [x, z] = this._groundHit(px, py, pz, 0);
    if (this.world) {
      const h = this.getTerrainHeight(x, z);
      [x, z] = this._groundHit(px, py, pz, h);
    }
    return { x, y: z };
  }

  worldToScreen(wx, wy, camera, elev = 0) {
    const t = this._target;
    const vx = wx - t.x, vy = elev - t.y, vz = wy - t.z;
    const ppu = this._ppu || camera.zoom;
    return {
      x: this.width * 0.5 + (vx * this.camRight.x + vy * this.camRight.y + vz * this.camRight.z) * ppu,
      y: this.height * 0.5 - (vx * this.camUp.x + vy * this.camUp.y + vz * this.camUp.z) * ppu,
      visible: true
    };
  }

  // Screen-pixel drag -> camera move on the ground ("grab the land")
  panByScreen(camera, startX, startY, dxPx, dyPx) {
    const z = Math.max(0.05, camera.zoom);
    const gx = RIGHT_X * dxPx / z + TOWARD_X * dyPx / (z * SIN_P);
    const gz = RIGHT_Z * dxPx / z + TOWARD_Z * dyPx / (z * SIN_P);
    camera.x = startX - gx;
    camera.y = startY - gz;
  }

  zoomAt(camera, sx, sy, nextZoom) {
    const before = this.screenToWorld(sx, sy, camera);
    camera.zoom = nextZoom;
    const after = this.screenToWorld(sx, sy, camera);
    camera.x += before.x - after.x;
    camera.y += before.y - after.y;
  }

  // Screen-space picking (tall sprites are tapped by their body, not the ground behind them)
  pickUnitAt(sx, sy, game, ownerFilter = null) {
    let best = null, bestD = Infinity;
    const z = this._ppu || game.camera.zoom;
    for (const u of game.units) {
      if (u.hp <= 0) continue;
      if (ownerFilter !== null && u.owner !== ownerFilter) continue;
      if (u.owner === 2 && (!game.fog.isVisibleWorld(u.x, u.y) || u.stealthed)) continue;
      const info = this._screenInfo.get(u.id);
      const lift = info ? info.topH * 0.45 : 12;
      const p = this.worldToScreen(u.x, u.y, game.camera, this.getTerrainHeight(u.x, u.y) + lift);
      const d = Math.hypot(p.x - sx, p.y - sy);
      const r = Math.max(24, (u.radius + 8) * z * 1.6);
      if (d < r && d < bestD) { bestD = d; best = u; }
    }
    return best;
  }

  pickBuildingAt(sx, sy, game, ownerFilter = null) {
    let best = null, bestDepth = -Infinity;
    for (const b of game.buildings) {
      if (b.hp <= 0) continue;
      if (ownerFilter !== null && b.owner !== ownerFilter) continue;
      if (b.owner === 2 && !game.fog.isVisibleWorld(b.x, b.y)) continue;
      const info = this._screenInfo.get(b.id);
      if (!info) continue;
      const base = this.worldToScreen(b.x, b.y, game.camera, info.y);
      const z = this._ppu;
      const halfW = info.halfW * z;
      if (sx < base.x - halfW || sx > base.x + halfW) continue;
      if (sy > base.y + info.below * z || sy < base.y - info.topH * z * 0.92) continue;
      const depth = b.x + b.y;
      if (depth > bestDepth) { bestDepth = depth; best = b; }
    }
    return best;
  }

  // ── Minimap (diamond, matches the isometric view) ──
  _miniLayout(W, H) {
    const mc = this.miniCanvas;
    const k = Math.SQRT1_2;
    const minX = -H * k, maxX = W * k, maxY = (W + H) * k * SIN_P;
    const sc = Math.min((mc.width - 6) / (maxX - minX), (mc.height - 6) / maxY);
    const ox = (mc.width - (maxX - minX) * sc) * 0.5;
    const oy = (mc.height - maxY * sc) * 0.5;
    return { k, minX, sc, ox, oy };
  }

  _miniProject(L, x, z) {
    return [L.ox + ((x - z) * L.k - L.minX) * L.sc, L.oy + (x + z) * L.k * SIN_P * L.sc];
  }

  minimapToWorld(nx, ny, game) {
    if (!this.miniCanvas || !game.terrain) return null;
    const L = this._miniLayout(game.terrain.width, game.terrain.height);
    const mx = nx * this.miniCanvas.width, my = ny * this.miniCanvas.height;
    const a = ((mx - L.ox) / L.sc + L.minX) / L.k;          // x - z
    const b = ((my - L.oy) / L.sc) / (L.k * SIN_P);          // x + z
    return {
      x: Math.max(0, Math.min(game.terrain.width, (a + b) * 0.5)),
      y: Math.max(0, Math.min(game.terrain.height, (b - a) * 0.5))
    };
  }

  // ═════════════════════════════════════════════════════════════════════════
  // TERRAIN HEIGHT
  // ═════════════════════════════════════════════════════════════════════════
  _heightAt(wx, wz) {
    const w = this.world;
    if (!w) return 0;
    const fx = wx / T + w.M - 0.5;
    const fz = wz / T + w.M - 0.5;
    const x0 = Math.max(0, Math.min(w.ec - 2, Math.floor(fx)));
    const z0 = Math.max(0, Math.min(w.er - 2, Math.floor(fz)));
    const ax = Math.max(0, Math.min(1, fx - x0)), az = Math.max(0, Math.min(1, fz - z0));
    const H = w.Ht, ec = w.ec;
    const h00 = H[z0 * ec + x0], h10 = H[z0 * ec + x0 + 1];
    const h01 = H[(z0 + 1) * ec + x0], h11 = H[(z0 + 1) * ec + x0 + 1];
    const h = h00 + (h10 - h00) * ax + (h01 - h00) * az + (h00 - h10 - h01 + h11) * ax * az;
    return h + (valueNoise(wx * 0.02, wz * 0.02) - 0.5) * 2.2;
  }

  getTerrainHeight(wx, wy) {
    const w = this.world;
    if (!w) return 0;
    const tx = Math.floor(wx / T), ty = Math.floor(wy / T);
    if (tx >= 0 && ty >= 0 && tx < w.cols && ty < w.rows && w.bridgeWater[ty * w.cols + tx]) return BRIDGE_Y;
    return Math.max(this._heightAt(wx, wy), WATER_Y + 1);
  }

  // ═════════════════════════════════════════════════════════════════════════
  // WORLD BUILD
  // ═════════════════════════════════════════════════════════════════════════
  _disposeWorld() {
    const w = this.world;
    if (!w) return;
    for (const obj of w.objects) {
      obj.parent?.remove(obj);
      obj.traverse?.(o => { o.geometry?.dispose(); });
    }
    for (const br of w.bridges || []) for (const [mat] of br.mats) mat.dispose();
    w.splatTex?.dispose();
    w.zoneTex?.dispose();
    w.zoneMat?.dispose();
    w.waterTex?.dispose();
    w.fogTex?.dispose();
    w.terrainMat?.dispose();
    w.waterMat?.dispose();
    for (const s of this._sprites.values()) { s.sprite.reset(); s.shadow.reset(); s.sprite.commit(); s.shadow.commit(); }
    if (this._tufts) for (const t of this._tufts) { t.reset(); t.commit(); }
    this.aoStatic.reset(); this.aoStatic.commit();
    this.world = null;
  }

  _buildWorld(game) {
    this._disposeWorld();
    const md = game.mapData;
    const cols = md.cols, rows = md.rows;
    const tier = this.tier;
    const M = tier.border;
    const ec = cols + M * 2, er = rows + M * 2;
    const themeName = THEMES[md.def.theme] ? md.def.theme : 'temperate';
    const theme = THEMES[themeName];
    const W = cols * T, H = rows * T;

    // 1. Bridges: which bridge tiles actually span water?
    const g = md.grid;
    const at = (x, y) => (x < 0 || y < 0 || x >= cols || y >= rows) ? -1 : g[y][x];
    const scan = (x, y, dx, dy) => {
      for (let i = 1; i < 30; i++) {
        const t = at(x + dx * i, y + dy * i);
        if (t !== 4) return t === 3;
      }
      return false;
    };
    const bridgeWater = new Uint8Array(cols * rows);
    for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
      if (g[y][x] !== 4) continue;
      if ((scan(x, y, 0, -1) && scan(x, y, 0, 1)) || (scan(x, y, -1, 0) && scan(x, y, 1, 0))) bridgeWater[y * cols + x] = 1;
    }

    // 2. Extended type grid (battlefield + natural border of forest, hills and continuing rivers)
    const eg = new Uint8Array(ec * er);
    for (let ey = 0; ey < er; ey++) for (let ex = 0; ex < ec; ex++) {
      const x = ex - M, y = ey - M;
      let t;
      if (x >= 0 && y >= 0 && x < cols && y < rows) {
        t = g[y][x];
        if (t === 4 && bridgeWater[y * cols + x]) t = 3;
        else if (t === 4) t = 6;
      } else {
        const cx = Math.max(0, Math.min(cols - 1, x)), cy = Math.max(0, Math.min(rows - 1, y));
        const edgeT = g[cy][cx];
        const d = Math.max(cx - x, x - cx, cy - y, y - cy);
        const n = valueNoise(x * 0.23, y * 0.23);
        if (edgeT === 3 || (edgeT === 4 && bridgeWater[cy * cols + cx])) t = 3;
        else if (d > 3 && n > 0.64) t = 5;
        else if (d > 1 && hash2(x * 7, y * 13) < 0.35 + d * 0.09 + (n - 0.5) * 0.4) t = 2;
        else t = edgeT === 5 ? 5 : (edgeT === 2 ? 2 : (edgeT === 1 ? 1 : 0));
      }
      eg[ey * ec + ex] = t;
    }

    // 3. Heights at tile centres, smoothed into natural slopes
    let Ht = new Float32Array(ec * er);
    for (let i = 0; i < ec * er; i++) {
      const t = eg[i];
      const ex = i % ec, ey = (i / ec) | 0;
      Ht[i] = t === 3 ? -16 : (t === 5 ? 46 + hash2(ex, ey) * 30 : (t === 1 ? 19 : (t === 2 ? 1.5 : 0)));
    }
    for (let pass = 0; pass < 2; pass++) {
      const out = new Float32Array(ec * er);
      for (let y = 0; y < er; y++) for (let x = 0; x < ec; x++) {
        let s = 0, ws = 0;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
          const xx = Math.max(0, Math.min(ec - 1, x + dx)), yy = Math.max(0, Math.min(er - 1, y + dy));
          const wgt = (dx === 0 && dy === 0) ? 4 : (dx === 0 || dy === 0 ? 2 : 1);
          s += Ht[yy * ec + xx] * wgt; ws += wgt;
        }
        out[y * ec + x] = s / ws;
      }
      Ht = out;
    }
    // keep building pads & flat plains truly flat
    for (let i = 0; i < ec * er; i++) {
      const t = eg[i];
      if ((t === 0 || t === 6) && Ht[i] > -3 && Ht[i] < 4) Ht[i] *= 0.35;
    }

    const world = {
      key: null, cols, rows, M, ec, er, W, H, eg, Ht, bridgeWater, theme, themeName,
      objects: [], buildingSig: '', oreSig: '', apronMask: new Uint8Array(cols * rows)
    };
    this.world = world;

    // 4. Splat map (R dirt/road, G rock, B shore, A forest floor)
    const S = tier.splatRes;
    const sw = ec * S, sh = er * S;
    const chR = new Float32Array(sw * sh), chG = new Float32Array(sw * sh), chB = new Float32Array(sw * sh), chA = new Float32Array(sw * sh);
    const fillTile = (ch, ex, ey, v) => {
      for (let py = ey * S; py < (ey + 1) * S; py++) {
        const row = py * sw;
        for (let px = ex * S; px < (ex + 1) * S; px++) if (ch[row + px] < v) ch[row + px] = v;
      }
    };
    const isWater = (ex, ey) => ex >= 0 && ey >= 0 && ex < ec && ey < er && eg[ey * ec + ex] === 3;
    for (let ey = 0; ey < er; ey++) for (let ex = 0; ex < ec; ex++) {
      const t = eg[ey * ec + ex];
      if (t === 6) fillTile(chR, ex, ey, 1);
      if (t === 5) fillTile(chG, ex, ey, 1);
      if (t === 1) fillTile(chG, ex, ey, 0.38 + hash2(ex, ey) * 0.25);
      if (t === 2) fillTile(chA, ex, ey, 1);
      if (t === 3) fillTile(chB, ex, ey, 1);
      else if (isWater(ex - 1, ey) || isWater(ex + 1, ey) || isWater(ex, ey - 1) || isWater(ex, ey + 1)) fillTile(chB, ex, ey, 0.62);
    }
    for (const o of md.ore || []) fillTile(chR, o.tx + M, o.ty + M, 0.5);
    world.splat = { S, sw, sh, baseR: boxBlur(chR, sw, sh, Math.round(S * 0.6)), G: boxBlur(chG, sw, sh, Math.round(S * 0.6)), B: boxBlur(chB, sw, sh, Math.round(S * 0.7)), A: boxBlur(chA, sw, sh, Math.round(S * 0.6)) };
    world.splatData = new Uint8Array(sw * sh * 4);
    world.splatTex = new THREE.DataTexture(world.splatData, sw, sh, THREE.RGBAFormat);
    world.splatTex.magFilter = world.splatTex.minFilter = THREE.LinearFilter;
    world.splatTex.flipY = false;
    this._paintAprons(game, true);

    // 5. Water mask
    const WS = 4;
    const wmw = ec * WS, wmh = er * WS;
    const wm = new Float32Array(wmw * wmh);
    for (let ey = 0; ey < er; ey++) for (let ex = 0; ex < ec; ex++) {
      if (eg[ey * ec + ex] !== 3) continue;
      for (let py = ey * WS; py < (ey + 1) * WS; py++) for (let px = ex * WS; px < (ex + 1) * WS; px++) wm[py * wmw + px] = 1;
    }
    boxBlur(wm, wmw, wmh, 2, 3);
    const wmData = new Uint8Array(wmw * wmh * 4);
    for (let i = 0; i < wm.length; i++) wmData[i * 4] = Math.min(255, wm[i] * 255);
    world.waterTex = new THREE.DataTexture(wmData, wmw, wmh, THREE.RGBAFormat);
    world.waterTex.magFilter = world.waterTex.minFilter = THREE.LinearFilter;
    world.waterTex.needsUpdate = true;

    // 6. Fog texture (map res x4)
    const FS = 4;
    world.fogW = cols * FS; world.fogH = rows * FS;
    world.fogField = new Float32Array(world.fogW * world.fogH);
    world.burnField = new Float32Array(world.fogW * world.fogH);
    world.fogData = new Uint8Array(world.fogW * world.fogH * 4).fill(255);
    world.fogTex = new THREE.DataTexture(world.fogData, world.fogW, world.fogH, THREE.RGBAFormat);
    world.fogTex.magFilter = world.fogTex.minFilter = THREE.LinearFilter;
    world.fogTex.needsUpdate = true;

    // 7. Terrain mesh
    const sub = tier.terrainSub;
    const geo = new THREE.PlaneGeometry(ec * T, er * T, ec * sub, er * sub);
    geo.rotateX(-Math.PI / 2);
    geo.translate(ec * T * 0.5 - M * T, 0, er * T * 0.5 - M * T);
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) pos.setY(i, this._heightAt(pos.getX(i), pos.getZ(i)));
    geo.computeVertexNormals();
    const suffix = tier.texSuffix;
    const L = theme.layers;
    const lt = (k) => this._loadTex(`assets/ground/${k}${suffix}.webp?v=8`, { repeat: true });
    const uExt = new THREE.Vector4(-M * T, -M * T, ec * T, er * T);
    const uMapSize = new THREE.Vector2(W, H);
    world.terrainMat = new THREE.ShaderMaterial({
      uniforms: {
        tGrassA: { value: lt(L.grassA) }, tGrassB: { value: lt(L.grassB) }, tDirt: { value: lt(L.dirt) },
        tRock: { value: lt(L.rock) }, tShore: { value: lt(L.shore) }, tForest: { value: lt(L.forest) },
        tSplat: { value: world.splatTex }, tFog: { value: world.fogTex },
        uExt: { value: uExt }, uMapSize: { value: uMapSize },
        uSunDir: { value: SUN.clone() },
        uSunCol: { value: new THREE.Vector3(...theme.sun) },
        uSkyCol: { value: new THREE.Vector3(...theme.sky) },
        uGroundTint: { value: new THREE.Vector3(...theme.tint) },
        uTime: { value: 0 }, uFogOn: { value: 1 }, uScale: { value: 230 }
      },
      vertexShader: TERRAIN_VS,
      fragmentShader: TERRAIN_FS,
      defines: tier.hq ? { HQ: 1 } : {},
      depthWrite: false
    });
    const terrain = new THREE.Mesh(geo, world.terrainMat);
    terrain.renderOrder = 0;
    terrain.frustumCulled = false;
    this.groundScene.add(terrain);
    world.objects.push(terrain);

    // Buildable-zone overlay drapes over the same terrain surface (shown while placing)
    const ZS = 6;
    world.zoneW = cols * ZS; world.zoneH = rows * ZS; world.zoneRes = ZS;
    world.zoneData = new Uint8Array(world.zoneW * world.zoneH * 4);
    world.zoneTex = new THREE.DataTexture(world.zoneData, world.zoneW, world.zoneH, THREE.RGBAFormat);
    world.zoneTex.magFilter = world.zoneTex.minFilter = THREE.LinearFilter;
    world.zoneMat = new THREE.ShaderMaterial({
      uniforms: { tZone: { value: world.zoneTex }, uMapSize: { value: uMapSize }, uTime: { value: 0 }, uColor: { value: new THREE.Vector3(0.45, 1, 0.62) } },
      vertexShader: TERRAIN_VS,
      fragmentShader: ZONE_FS,
      transparent: true,
      depthTest: false,
      depthWrite: false
    });
    world.zoneMesh = new THREE.Mesh(geo, world.zoneMat);
    world.zoneMesh.renderOrder = 6;
    world.zoneMesh.frustumCulled = false;
    world.zoneMesh.visible = false;
    world.zoneSig = '';
    this.groundScene.add(world.zoneMesh);
    world.objects.push(world.zoneMesh);

    // 8. Water surface
    const wgeo = new THREE.PlaneGeometry(ec * T, er * T, 1, 1);
    wgeo.rotateX(-Math.PI / 2);
    wgeo.translate(ec * T * 0.5 - M * T, WATER_Y, er * T * 0.5 - M * T);
    world.waterMat = new THREE.ShaderMaterial({
      uniforms: {
        tMask: { value: world.waterTex }, tFog: { value: world.fogTex },
        uExt: { value: uExt }, uMapSize: { value: uMapSize },
        uSunDir: { value: SUN.clone() }, uViewDir: { value: this.viewDir.clone() },
        uDeep: { value: new THREE.Vector3(...theme.deep) },
        uShallow: { value: new THREE.Vector3(...theme.shallow) },
        uSky: { value: new THREE.Vector3(...theme.skyRefl) },
        uTime: { value: 0 }, uFogOn: { value: 1 }
      },
      vertexShader: WATER_VS,
      fragmentShader: WATER_FS,
      defines: tier.hq ? { HQ: 1 } : {},
      transparent: true,
      depthWrite: false
    });
    const water = new THREE.Mesh(wgeo, world.waterMat);
    water.renderOrder = 1;
    water.frustumCulled = false;
    this.groundScene.add(water);
    world.objects.push(water);

    // 9. Bridges over water
    this._buildBridges(world, g);

    // 10. Static props: trees, boulders, grass tufts
    this._scatterProps(world, game);
    this.renderer.setClearColor(theme.clear, 1);
    this._miniBase = null;
  }

  _buildBridges(world, g) {
    const { cols, rows, bridgeWater } = world;
    const seen = new Uint8Array(cols * rows);
    const group = new THREE.Group();
    world.bridges = [];
    group.renderOrder = 5;
    for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
      const i = y * cols + x;
      if (g[y][x] !== 4 || seen[i]) continue;
      // flood-fill the whole bridge component to learn its travel axis
      const stack = [[x, y]];
      seen[i] = 1;
      let minX = x, maxX = x, minY = y, maxY = y;
      let wMinX = Infinity, wMaxX = -Infinity, wMinY = Infinity, wMaxY = -Infinity;
      while (stack.length) {
        const [cx, cy] = stack.pop();
        minX = Math.min(minX, cx); maxX = Math.max(maxX, cx); minY = Math.min(minY, cy); maxY = Math.max(maxY, cy);
        if (bridgeWater[cy * cols + cx]) {
          wMinX = Math.min(wMinX, cx); wMaxX = Math.max(wMaxX, cx); wMinY = Math.min(wMinY, cy); wMaxY = Math.max(wMaxY, cy);
        }
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const nx = cx + dx, ny = cy + dy;
          if (nx < 0 || ny < 0 || nx >= cols || ny >= rows) continue;
          const ni = ny * cols + nx;
          if (seen[ni] || g[ny][nx] !== 4) continue;
          seen[ni] = 1;
          stack.push([nx, ny]);
        }
      }
      if (wMinX === Infinity) continue;
      const deckMat = new THREE.MeshLambertMaterial({ map: this.tex.plank });
      const beamMat = new THREE.MeshLambertMaterial({ color: 0x4a2f1c });
      const railMat = new THREE.MeshLambertMaterial({ color: 0x7a2a1e });
      const capMat = new THREE.MeshLambertMaterial({ color: 0xd8b25a });
      world.bridges.push({
        tx: Math.floor((wMinX + wMaxX) / 2), ty: Math.floor((wMinY + wMaxY) / 2),
        mats: [[deckMat, 0xffffff], [beamMat, 0x4a2f1c], [railMat, 0x7a2a1e], [capMat, 0xd8b25a]]
      });
      const alongX = (maxX - minX) >= (maxY - minY);
      const x0 = (alongX ? wMinX - 0.6 : minX) * T, x1 = (alongX ? wMaxX + 1.6 : maxX + 1) * T;
      const z0 = (alongX ? minY : wMinY - 0.6) * T, z1 = (alongX ? maxY + 1 : wMaxY + 1.6) * T;
      const lx = x1 - x0, lz = z1 - z0;
      const deckGeo = new THREE.BoxGeometry(lx, 4, lz);
      const uv = deckGeo.attributes.uv;
      // boards run across the direction of travel, ~6 units wide
      for (let k = 0; k < uv.count; k++) {
        const u0 = uv.getX(k), v0 = uv.getY(k);
        if (alongX) uv.setXY(k, v0, u0 * lx / 96);
        else uv.setXY(k, u0, v0 * lz / 96);
      }
      const deck = new THREE.Mesh(deckGeo, deckMat);
      deck.position.set((x0 + x1) / 2, BRIDGE_Y - 2, (z0 + z1) / 2);
      if (!alongX) deck.rotation.y = 0;
      group.add(deck);
      const len = alongX ? lx : lz;
      const posts = Math.max(2, Math.round(len / 34));
      for (const side of [0, 1]) {
        const rail = new THREE.Mesh(new THREE.BoxGeometry(alongX ? lx : 2.6, 2.6, alongX ? 2.6 : lz), railMat);
        rail.position.set(alongX ? (x0 + x1) / 2 : (side ? x1 - 2 : x0 + 2), BRIDGE_Y + 6, alongX ? (side ? z1 - 2 : z0 + 2) : (z0 + z1) / 2);
        group.add(rail);
        for (let p = 0; p <= posts; p++) {
          const f = p / posts;
          const post = new THREE.Mesh(new THREE.BoxGeometry(3.2, 9, 3.2), beamMat);
          const px = alongX ? x0 + lx * f : (side ? x1 - 2 : x0 + 2);
          const pz = alongX ? (side ? z1 - 2 : z0 + 2) : z0 + lz * f;
          post.position.set(px, BRIDGE_Y + 3.5, pz);
          group.add(post);
          const cap = new THREE.Mesh(new THREE.BoxGeometry(3.8, 1.6, 3.8), capMat);
          cap.position.set(px, BRIDGE_Y + 8.4, pz);
          group.add(cap);
        }
      }
      // piers into the river
      const piers = Math.max(1, Math.round(len / 70));
      for (let p = 1; p <= piers; p++) {
        const f = p / (piers + 1);
        const pier = new THREE.Mesh(new THREE.BoxGeometry(alongX ? 6 : lx * 0.9, 22, alongX ? lz * 0.9 : 6), beamMat);
        pier.position.set(alongX ? x0 + lx * f : (x0 + x1) / 2, BRIDGE_Y - 13, alongX ? (z0 + z1) / 2 : z0 + lz * f);
        group.add(pier);
      }
    }
    group.traverse(o => { o.renderOrder = 5; o.frustumCulled = false; });
    this.groundScene.add(group);
    world.objects.push(group);
  }

  _scatterProps(world, game) {
    const { eg, ec, er, M, cols, rows, theme, themeName } = world;
    const tier = this.tier;
    const trees = [], rocks = [], tufts = [];
    const pickTree = (r) => {
      let acc = 0;
      for (const [k, p] of theme.trees) { acc += p; if (r <= acc) return k; }
      return theme.trees[0][0];
    };
    const players = game.players || {};
    const hasShogun = Object.values(players).some(p => p && p.faction === 'shogun');
    const TREE_H = { env_tree_pine: [80, 102], env_tree_oak: [74, 92], env_tree_autumn: [64, 80], env_tree_sakura: [60, 74] };
    for (let ey = 0; ey < er; ey++) for (let ex = 0; ex < ec; ex++) {
      const t = eg[ey * ec + ex];
      const x = ex - M, y = ey - M;
      const inside = x >= 0 && y >= 0 && x < cols && y < rows;
      const d = inside ? 0 : Math.max(-x, x - cols + 1, -y, y - rows + 1);
      if (t === 2 && d <= tier.treeRing) {
        const n = inside ? tier.treesPerTile : Math.max(1, tier.treesPerTile - 1 - (d > 3 ? 1 : 0));
        for (let i = 0; i < n; i++) {
          const r = hash2(ex * 31 + i, ey * 17 + i * 7);
          let key = pickTree(hash2(ex * 13 + i, ey * 29));
          if (hasShogun && themeName === 'temperate' && r > 0.86) key = 'env_tree_sakura';
          const [h0, h1] = TREE_H[key];
          trees.push({
            key,
            x: (x + 0.18 + hash2(ex + i * 3, ey * 5) * 0.64) * T,
            z: (y + 0.18 + hash2(ex * 7, ey + i * 11) * 0.64) * T,
            hgt: h0 + (h1 - h0) * hash2(ex + i, ey - i),
            flip: hash2(ex - i, ey + 3) > 0.5 ? 1 : -1,
            tx: x, ty: y, inside
          });
        }
      } else if (t === 5 && d <= tier.treeRing + 2) {
        const n = 2;
        for (let i = 0; i < n; i++) {
          rocks.push({
            x: (x + 0.15 + hash2(ex * 3 + i, ey) * 0.7) * T, z: (y + 0.15 + hash2(ex, ey * 3 + i) * 0.7) * T,
            wid: 46 + hash2(ex + i, ey * 2) * 44, flip: hash2(ex, ey + i) > 0.5 ? 1 : -1, tx: x, ty: y, inside
          });
        }
      } else if (t === 1 && inside) {
        const edge = [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => {
          const nx = ex + dx, ny = ey + dy;
          return nx >= 0 && ny >= 0 && nx < ec && ny < er && eg[ny * ec + nx] !== 1;
        });
        if (edge && hash2(ex * 5, ey * 9) > 0.55) {
          rocks.push({ x: (x + 0.5 + (hash2(ex, ey * 7) - 0.5) * 0.6) * T, z: (y + 0.5 + (hash2(ex * 7, ey) - 0.5) * 0.6) * T, wid: 22 + hash2(ex, ey) * 16, flip: 1, tx: x, ty: y, inside });
        }
      }
      if ((t === 0 || t === 1) && d <= tier.treeRing) {
        // tufts gather in natural meadow patches instead of being sprinkled evenly
        const meadow = valueNoise(x * 0.17 + 3.1, y * 0.17 + 7.7);
        const dens = tier.tufts * (inside ? 1 : 0.6) * Math.max(0, (meadow - 0.38) * 2.4);
        const cnt = Math.floor(dens) + (hash2(ex * 19, ey * 23) < dens % 1 ? 1 : 0);
        for (let i = 0; i < cnt; i++) {
          tufts.push({
            x: (x + hash2(ex * 3 + i * 5, ey * 7)) * T, z: (y + hash2(ex * 11, ey * 5 + i * 3)) * T,
            v: Math.floor(hash2(ex + i * 7, ey * 3) * 3), s: 0.75 + hash2(ex * 2 + i, ey) * 0.6,
            flip: hash2(ex, ey * 2 + i) > 0.5 ? 1 : -1, tx: x, ty: y, inside
          });
        }
      } else if (t === 0 && inside && hash2(ex * 41, ey * 43) > 0.975) {
        rocks.push({ x: (x + 0.5) * T, z: (y + 0.5) * T, wid: 13 + hash2(ex, ey) * 9, flip: 1, tx: x, ty: y, inside });
      }
    }
    for (const t of trees) t.y = this._heightAt(t.x, t.z);
    for (const r of rocks) r.y = this._heightAt(r.x, r.z);
    for (const t of tufts) t.y = this._heightAt(t.x, t.z);
    world.trees = trees;
    world.rocks = rocks;
    world.tufts = tufts;

    if (!this._tufts || this._tuftTheme !== themeName) {
      if (this._tufts) for (const b of this._tufts) { this.spriteScene.remove(b.mesh); b.dispose(); }
      this._tufts = [0, 1, 2].map(v => {
        const b = new QuadBatch({ texture: TX.makeTuftTexture(v, themeName), anchor: [0.5, 0.02], depthTest: true, depthWrite: true, alphaTest: 0.45, renderOrder: 10, capacity: 512, sway: 0.06, desat: 0.6 });
        b.setView(this.camRight, this.camUp);
        this.spriteScene.add(b.mesh);
        return b;
      });
      this._tuftTheme = themeName;
    }
  }

  // Worn earth under & around every building (repainted only when the base layout changes)
  _paintAprons(game, force = false) {
    const w = this.world;
    const sig = game.buildings.filter(b => b.hp > 0).map(b => `${b.id}:${b.tx},${b.ty}`).join('|');
    if (!force && sig === w.buildingSig) return false;
    w.buildingSig = sig;
    const { S, sw, sh } = w.splat;
    const apron = new Float32Array(sw * sh);
    w.apronMask.fill(0);
    for (const b of game.buildings) {
      if (b.hp <= 0) continue;
      const grow = b.type === 'hq' ? 0.95 : (b.isWall ? 0.25 : 0.6);
      const x0 = Math.floor((b.tx + w.M - grow) * S), x1 = Math.ceil((b.tx + b.w + w.M + grow) * S);
      const y0 = Math.floor((b.ty + w.M - grow) * S), y1 = Math.ceil((b.ty + b.h + w.M + grow) * S);
      const r = S * 0.9;
      for (let py = Math.max(0, y0); py < Math.min(sh, y1); py++) for (let px = Math.max(0, x0); px < Math.min(sw, x1); px++) {
        const dx = Math.max(0, x0 + r - px, px - (x1 - r)), dy = Math.max(0, y0 + r - py, py - (y1 - r));
        if (dx * dx + dy * dy <= r * r) apron[py * sw + px] = 1;
      }
      for (let ty = Math.floor(b.ty - grow); ty <= Math.floor(b.ty + b.h + grow); ty++) for (let tx = Math.floor(b.tx - grow); tx <= Math.floor(b.tx + b.w + grow); tx++) {
        if (tx >= 0 && ty >= 0 && tx < w.cols && ty < w.rows) w.apronMask[ty * w.cols + tx] = 1;
      }
    }
    boxBlur(apron, sw, sh, Math.round(S * 0.5));
    const d = w.splatData, sp = w.splat;
    for (let i = 0; i < sw * sh; i++) {
      d[i * 4] = Math.min(255, Math.max(sp.baseR[i], apron[i] * 0.95) * 255);
      d[i * 4 + 1] = Math.min(255, sp.G[i] * 255);
      d[i * 4 + 2] = Math.min(255, sp.B[i] * 255);
      d[i * 4 + 3] = Math.min(255, sp.A[i] * 255);
    }
    w.splatTex.needsUpdate = true;
    w.propsDirty = true;
    return true;
  }

  _updateFog(game) {
    const w = this.world;
    const fog = game.fog;
    const FS = 4, fw = w.fogW, fh = w.fogH;
    const vis = w.fogField, burnt = w.burnField;
    const burntArr = game.terrain.burnt;
    for (let ty = 0; ty < w.rows; ty++) for (let tx = 0; tx < w.cols; tx++) {
      const s = fog.enabled ? fog.state[ty * fog.cols + tx] : 2;
      const v = s === 2 ? 1 : (s === 1 ? 0.5 : 0);
      const bv = burntArr[ty * w.cols + tx] ? 1 : 0;
      for (let py = ty * FS; py < (ty + 1) * FS; py++) for (let px = tx * FS; px < (tx + 1) * FS; px++) {
        vis[py * fw + px] = v;
        burnt[py * fw + px] = bv;
      }
    }
    boxBlur(vis, fw, fh, 2, 2);
    boxBlur(burnt, fw, fh, 2, 1);
    const d = w.fogData;
    for (let i = 0; i < fw * fh; i++) {
      d[i * 4] = vis[i] * 255;
      d[i * 4 + 1] = burnt[i] * 255;
    }
    w.fogTex.needsUpdate = true;
  }

  _fogTint(game, tx, ty) {
    if (!game.fog.enabled) return 1;
    const w = this.world;
    const cx = Math.max(0, Math.min(w.cols - 1, tx)), cy = Math.max(0, Math.min(w.rows - 1, ty));
    const s = game.fog.state[cy * game.fog.cols + cx];
    return s === 2 ? 1 : (s === 1 ? 0.58 : 0.2);
  }

  // Trees, boulders, tufts & ore: rebuilt on fog refresh (cheap), static positions
  _rebuildStatic(game) {
    const w = this.world;
    for (const key of this._staticKeys) {
      const s = this._sprites.get(key);
      if (s) { s.sprite.reset(); s.shadow.reset(); }
    }
    this.aoStatic.reset();
    for (const b of this._tufts) b.reset();
    const burnt = game.terrain.burnt;

    for (const t of w.trees) {
      const s = this._spriteSet(t.key);
      if (!s) continue;
      this._staticKeys.add(t.key);
      const sc = t.hgt / s.m.h;
      let f = this._fogTint(game, t.tx, t.ty);
      if (!t.inside) f *= 0.85;
      const isBurnt = t.inside && burnt[t.ty * w.cols + t.tx];
      const r = isBurnt ? 0.24 : f, gg = isBurnt ? 0.2 : f, bb = isBurnt ? 0.17 : f;
      s.sprite.add(t.x, t.y, t.z, s.m.w * sc * t.flip, s.m.h * sc * (isBurnt ? 0.8 : 1), 0, r, gg, bb, 1);
      s.shadow.add(t.x, t.y, t.z, s.m.w * s.shW * sc * t.flip, s.m.h * s.shH * sc, 0, 0, 0, 0, 0.36);
      this.aoStatic.add(t.x, t.y + 0.2, t.z, 34, 34, 0, 0, 0, 0, 0.34);
    }
    for (const r of w.rocks) {
      const s = this._spriteSet('env_rock');
      if (!s) break;
      this._staticKeys.add('env_rock');
      const sc = r.wid / s.m.w;
      const f = this._fogTint(game, r.tx, r.ty) * (r.inside ? 1 : 0.85);
      s.sprite.add(r.x, r.y, r.z, s.m.w * sc * r.flip, s.m.h * sc, 0, f, f, f, 1);
      s.shadow.add(r.x, r.y, r.z, s.m.w * s.shW * sc * r.flip, s.m.h * s.shH * sc, 0, 0, 0, 0, 0.32);
    }
    for (const t of w.tufts) {
      if (t.inside && w.apronMask[t.ty * w.cols + t.tx]) continue;
      const f = this._fogTint(game, t.tx, t.ty) * (t.inside ? 1 : 0.85);
      if (f < 0.3) continue;
      const isBurnt = t.inside && burnt[t.ty * w.cols + t.tx];
      const sz = 11 * t.s;
      this._tufts[t.v].add(t.x, t.y, t.z, sz * t.flip, sz, 0, isBurnt ? 0.2 : f, isBurnt ? 0.18 : f, isBurnt ? 0.16 : f, 1);
    }
    for (const br of w.bridges || []) {
      const f = this._fogTint(game, br.tx, br.ty);
      for (const [mat, hex] of br.mats) mat.color.setHex(hex).multiplyScalar(f);
    }
    // ore fields (revealed once explored)
    for (const o of game.ore) {
      if (o.amount <= 0) continue;
      if (this._fogTint(game, o.tx, o.ty) < 0.3) continue;
      const key = o.type === 'gem' ? 'env_ore_crystal' : 'env_ore_gold';
      const s = this._spriteSet(key);
      if (!s) continue;
      this._staticKeys.add(key);
      const ratio = 0.55 + 0.45 * Math.max(0, Math.min(1, o.amount / o.maxAmount));
      const wid = (o.type === 'gem' ? 34 : 36) * ratio * (0.82 + hash2(o.tx, o.ty) * 0.36);
      const x = (o.tx + 0.5 + (hash2(o.tx * 3, o.ty) - 0.5) * 0.42) * T;
      const z = (o.ty + 0.5 + (hash2(o.tx, o.ty * 3) - 0.5) * 0.42) * T;
      const y = this._heightAt(x, z);
      const sc = wid / s.m.w;
      const f = this._fogTint(game, o.tx, o.ty);
      const flip = hash2(o.tx * 5, o.ty * 9) > 0.5 ? 1 : -1;
      s.sprite.add(x, y, z, s.m.w * sc * flip, s.m.h * sc, 0, f, f, f, 1);
      s.shadow.add(x, y, z, s.m.w * s.shW * sc * flip, s.m.h * s.shH * sc, 0, 0, 0, 0, 0.3);
      this.aoStatic.add(x, y + 0.2, z, wid * 0.95, wid * 0.95, 0, 0, 0, 0, 0.3);
    }
    for (const key of this._staticKeys) {
      const s = this._sprites.get(key);
      if (s) { s.sprite.commit(); s.shadow.commit(); }
    }
    this.aoStatic.commit();
    for (const b of this._tufts) b.commit();
    w.propsDirty = false;
  }

  // ═════════════════════════════════════════════════════════════════════════
  // FRAME
  // ═════════════════════════════════════════════════════════════════════════
  renderShowcase() {
    // Title, wizard & result screens sit on painted key art or over the last battlefield
    // frame, so the GPU stays idle here (the canvas keeps its last image).
  }

  render(game, uiState) {
    if (!game.terrain || !game.mapData) return;
    if (!this.meta) { this.renderer.clear(true, true, true); return; }

    const mapKey = `${game.options.mapId}_${game.mapData.cols}_${game.buildings[0]?.id || 0}_${this.activeTierId}`;
    if (this._builtMapKey !== mapKey) {
      this._buildWorld(game);
      this._builtMapKey = mapKey;
      this._updateFog(game);
      this._rebuildStatic(game);
    }

    const now = performance.now();
    const realDt = Math.min(0.1, (now - this._lastTime) / 1000);
    this._lastTime = now;
    const simDt = (game.paused || game.winner) ? 0 : realDt * (game.speedMult || 1);
    const rt = now / 1000;

    this._syncCamera(game.camera);
    this._frameCount++;
    const w = this.world;
    w.terrainMat.uniforms.uTime.value = rt;
    w.terrainMat.uniforms.uFogOn.value = game.fog.enabled ? 1 : 0;
    w.waterMat.uniforms.uTime.value = rt;
    w.waterMat.uniforms.uFogOn.value = game.fog.enabled ? 1 : 0;

    const apronChanged = this._paintAprons(game);
    const oreSig = this._frameCount % 20 === 0 ? game.ore.reduce((a, o) => a + (o.amount > 0 ? Math.ceil(o.amount / 200) : 0), 0) : w.oreSig;
    if (this._frameCount % this.tier.fogEvery === 0 || apronChanged || oreSig !== w.oreSig || w.propsDirty) {
      w.oreSig = oreSig;
      this._updateFog(game);
      this._rebuildStatic(game);
    }

    for (const [key, s] of this._sprites) {
      if (this._staticKeys.has(key)) continue;
      s.sprite.reset(); s.shadow.reset();
    }
    for (const b of this._banners.values()) b.reset();
    for (const b of this._fxBatches) b.reset();
    this.ribbons.reset();
    this.pathRibbons.reset();
    this.ribbons.viewDir.copy(this.viewDir);

    this._drawBuildings(game, rt, simDt);
    this._drawUnits(game, rt, simDt);
    this._drawCrates(game, rt);
    this._drawFires(game, rt, simDt);
    this._drawProjectiles(game);
    this._drawBeams(game);
    this._drawParticles(game);
    this._drawAmbient(simDt);
    this._drawOrders(game, rt);
    this._drawGhost(game, uiState, rt);

    for (const [key, s] of this._sprites) {
      if (this._staticKeys.has(key)) continue;
      s.sprite.commit(); s.shadow.commit();
    }
    for (const b of this._banners.values()) { b.uniforms.uTime.value = rt; b.commit(); }
    for (const s of this._sprites.values()) s.sprite.uniforms.uTime.value = rt;
    for (const b of this._tufts) b.uniforms.uTime.value = rt;
    for (const b of this._fxBatches) b.commit();
    this.ribbons.commit();
    this.pathRibbons.commit();

    const r = this.renderer;
    r.clear(true, true, true);
    r.render(this.groundScene, this.camera3d);
    r.clearDepth();
    r.render(this.spriteScene, this.camera3d);
    r.render(this.fxScene, this.camera3d);

    this._render2DOverlay(game, uiState);
    if (this.miniCtx && (this._frameCount % this.tier.minimapEvery === 0)) {
      const wrap = this.miniCanvas?.parentElement;
      if (!wrap || !wrap.classList.contains('mini-closed')) this._renderMinimap(game);
    }
  }

  // ── Buildings ──
  _drawBuildings(game, rt, dt) {
    const sel = game.selectedBuildingId;
    for (const b of game.buildings) {
      if (b.hp <= 0) { this._screenInfo.delete(b.id); continue; }
      if (b.owner === 2 && !game.fog.isVisibleWorld(b.x, b.y)) continue;
      const p = game.players[b.owner];
      const fac = p ? p.faction : 'siam';
      const key = getBuildingSpriteKey(b.type, fac);
      const s = this._spriteSet(key);
      if (!s) continue;
      const fp = (b.w + b.h) * T * Math.SQRT1_2;
      const sc = fp * (BUILD_FIT[b.type] || 1.04) / s.m.baseW;
      const y = this._heightAt(b.x, b.y);
      const prog = Math.max(0, Math.min(1, b.buildProgress ?? 1));
      const rise = prog < 1 ? 0.45 + 0.55 * prog : 1;
      let r = 1, g = 1, bl = 1;
      if (prog < 1) { r = 0.98; g = 0.9; bl = 0.74; }
      else if (b.hp < b.maxHp * 0.4) {
        const fl = 0.86 + Math.sin(rt * 7 + b.id) * 0.08;
        r = 1; g = fl * 0.86; bl = fl * 0.8;
      }
      if (sel === b.id) { r *= 1.08; g *= 1.08; bl *= 1.06; }
      if (b.owner !== 1 && game.fog.enabled && !game.fog.isVisibleWorld(b.x, b.y)) {
        const f = this._fogTint(game, Math.floor(b.x / T), Math.floor(b.y / T));
        r *= f; g *= f; bl *= f;
      }
      s.sprite.add(b.x, y, b.y, s.m.w * sc, s.m.h * sc * rise, 0, r, g, bl, prog < 1 ? 0.92 : 1);
      s.shadow.add(b.x, y, b.y, s.m.w * s.shW * sc, s.m.h * s.shH * sc * rise, 0, 0, 0, 0, 0.5 * rise);
      this.aoSqBatch.add(b.x, y + 0.3, b.y, b.w * T * 1.22, b.h * T * 1.22, 0, 0, 0, 0, b.isWall ? 0.35 : 0.5);
      this._screenInfo.set(b.id, { y, halfW: s.m.w * sc * 0.5, topH: s.m.ay * sc * rise, below: (s.m.h - s.m.ay) * sc });

      // Team banner at the footprint's left corner
      if (p && b.w >= 2 && b.h >= 2 && !b.isWall) {
        const bx = (b.tx + 0.32) * T + TOWARD_X * 3, bz = (b.ty + b.h - 0.32) * T + TOWARD_Z * 3;
        this._banner(p.color).add(bx, this._heightAt(bx, bz), bz, 17, 34, 0, 1, 1, 1, 1);
      }
      if (sel === b.id) {
        this.ringAdd.add(b.x, y + 0.5, b.y, (b.w + 0.9) * T, (b.h + 0.9) * T, rt * 0.4, 0.95, 0.78, 0.38, 0.9);
      }
      // Living base: chimney smoke & steam, battle-damage smoke
      if (dt > 0 && prog >= 1) {
        const stack = SMOKESTACKS[b.type];
        const topH = s.m.ay * sc;
        if (stack && Math.random() < dt * 3.2) {
          const ox = (Math.random() - 0.5) * s.m.w * sc * 0.3;
          this._emit(b.x + RIGHT_X * ox, y + topH * 0.82, b.y + RIGHT_Z * ox, stack === 'steam' ? 'steam' : 'smoke', 2.8);
        }
        if (b.hp < b.maxHp * 0.55 && Math.random() < dt * (b.hp < b.maxHp * 0.3 ? 9 : 4)) {
          const ox = (Math.random() - 0.5) * s.m.w * sc * 0.5;
          this._emit(b.x + RIGHT_X * ox, y + topH * (0.3 + Math.random() * 0.4), b.y + RIGHT_Z * ox, 'dark', 2.4);
        }
      }
    }
  }

  // ── Units ──
  _drawUnits(game, rt, dt) {
    for (const u of game.units) {
      if (u.hp <= 0) { this._screenInfo.delete(u.id); continue; }
      if (u.owner === 2 && (!game.fog.isVisibleWorld(u.x, u.y) || u.stealthed)) continue;
      const p = game.players[u.owner];
      if (!p) continue;
      const isHero = !!u.isHero || u.type === 'hero';
      const key = getUnitSpriteKey(u.type, p.faction, isHero);
      const cfgKey = isHero ? (p.faction === 'siam' ? 'hero_elephant' : 'hero_horse') : u.type;
      const cfg = UNIT_CFG[cfgKey] || UNIT_CFG.rifle;
      const air = cfg.mode === 'air' || u.domain === 'air';
      const s = this._spriteSet(key);
      const sh = air ? this._spriteSet(key, true) : s;
      if (!s || !sh) continue;
      const sc = cfg.h ? cfg.h / s.m.h : cfg.w / s.m.w;
      const ground = this.getTerrainHeight(u.x, u.y);
      const alt = air ? (cfg.alt || 56) + Math.sin(rt * 2.2 + u.id) * 3 : 0;

      // facing from heading projected on the screen's horizontal axis
      const hx = Math.cos(u.angle || 0) * RIGHT_X + Math.sin(u.angle || 0) * RIGHT_Z;
      let facing = this._facing.get(u.id) || 1;
      if (Math.abs(hx) > 0.18) facing = hx > 0 ? 1 : -1;
      this._facing.set(u.id, facing);
      const flip = facing * (NATIVE_FACING[key] || 1);
      const moving = !!(u.path && u.path.length > 0);
      const stealthA = u.stealthed ? 0.5 : 1;
      const selected = game.selectedUnitIds.has(u.id);
      const speed = cfg.mode === 'cavalry' || cfg.mode === 'hero' ? 11 : (cfg.mode === 'infantry' ? 9.5 : (cfg.mode === 'elephant' ? 5.5 : 7));

      for (let i = 0; i < cfg.members.length; i++) {
        const [ox, oz, ms] = cfg.members[i];
        const mx = u.x + ox, mz = u.y + oz;
        const my = cfg.members.length > 1 ? this.getTerrainHeight(mx, mz) : ground;
        const ph = rt * speed + i * 1.7 + u.id * 0.37;
        let bob = 0, tilt = 0;
        if (air) {
          tilt = moving ? -flip * 0.07 : Math.sin(rt * 1.7 + u.id) * 0.025;
        } else if (moving) {
          if (cfg.mode === 'infantry') { bob = Math.abs(Math.sin(ph)) * 1.6; tilt = Math.sin(ph) * 0.05; }
          else if (cfg.mode === 'cavalry' || cfg.mode === 'hero') { bob = Math.abs(Math.sin(ph)) * 3; tilt = Math.sin(ph) * 0.07; }
          else if (cfg.mode === 'elephant') { bob = Math.abs(Math.sin(ph)) * 1.6; tilt = Math.sin(ph) * 0.03; }
          else { bob = Math.abs(Math.sin(ph * 2.3)) * 0.5; }
        }
        const W = s.m.w * sc * ms, Hh = s.m.h * sc * ms;
        s.sprite.add(mx, my + alt + bob, mz, W * flip, Hh, tilt, 1, 1, 1, stealthA);
        sh.shadow.add(mx, my, mz, W * sh.shW * flip, Hh * sh.shH, 0, 0, 0, 0, (air ? 0.32 : 0.42) * stealthA);
        const ao = cfg.mode === 'vehicle' || cfg.mode === 'elephant' ? W * 0.75 : (cfg.mode === 'infantry' ? 10 : W * 0.55);
        if (!air) this.aoBatch.add(mx, my + 0.25, mz, ao, ao, 0, 0, 0, 0, 0.42 * stealthA);
        if (moving && dt > 0 && !air && (cfg.mode === 'vehicle' || cfg.mode === 'cavalry' || cfg.mode === 'elephant') && Math.random() < dt * 5) {
          this._emit(mx - Math.cos(u.angle) * 10, my + 2, mz - Math.sin(u.angle) * 10, 'dust', 1.2);
        }
      }
      const topH = s.m.ay * sc + alt;
      this._screenInfo.set(u.id, { topH });

      const ringD = (u.radius || 10) * 2.7 + (cfg.members.length > 1 ? 12 : 4);
      if (selected) {
        this.ringAdd.add(u.x, ground + 0.6, u.y, ringD, ringD, 0, 0.98, 0.84, 0.42, 0.95);
      } else if (u.owner === 2) {
        this.ringBatch.add(u.x, ground + 0.5, u.y, ringD * 0.9, ringD * 0.9, 0, 0.92, 0.22, 0.18, 0.55);
      }
      if (isHero) {
        this.dashBatch.add(u.x, ground + 0.6, u.y, ringD * 1.35, ringD * 1.35, rt * 0.6, 0.9, 0.72, 0.3, 0.55);
      }
      if (u.shieldTimer > 0 || u.invulnTimer > 0) {
        const red = u.invulnTimer > 0;
        this.glowBatch.add(u.x, ground + topH * 0.5, u.y, ringD * 1.5, ringD * 1.5, 0, red ? 0.7 : 0.25, red ? 0.12 : 0.55, red ? 0.08 : 0.75, 0.5);
      }
    }
  }

  _drawCrates(game, rt) {
    const s = this._crateBatch || (this._crateBatch = (() => {
      const b = new QuadBatch({ texture: this.tex.crate, anchor: [0.5, 0.08], depthTest: true, depthWrite: true, alphaTest: 0.3, renderOrder: 10, capacity: 16 });
      b.setView(this.camRight, this.camUp);
      this.spriteScene.add(b.mesh);
      this._fxBatches.push(b);
      return b;
    })());
    for (const c of game.crates) {
      if (!game.fog.isVisibleWorld(c.x, c.y)) continue;
      const y = this.getTerrainHeight(c.x, c.y);
      s.add(c.x, y + Math.abs(Math.sin(rt * 2.4 + c.id)) * 3, c.y, 26, 26, 0, 1, 1, 1, 1);
      this.aoBatch.add(c.x, y + 0.3, c.y, 22, 22, 0, 0, 0, 0, 0.45);
      this.glowBatch.add(c.x, y + 26 + Math.sin(rt * 3 + c.id) * 2, c.y, 18, 18, 0, 1, 0.82, 0.35, 0.9);
    }
  }

  _drawFires(game, rt, dt) {
    for (const [key, f] of game.terrain.fires.entries()) {
      const y = this.getTerrainHeight(f.x, f.y);
      const k = f.intensity || 1;
      for (let i = 0; i < 3; i++) {
        const ox = (hash2(f.tx * 3 + i, f.ty) - 0.5) * 26, oz = (hash2(f.tx, f.ty * 3 + i) - 0.5) * 26;
        const flick = 0.8 + Math.sin(rt * 13 + i * 2.1 + f.tx) * 0.2;
        this.flameBatch.add(f.x + ox, y, f.y + oz, 14 * k * flick, 30 * k * flick, Math.sin(rt * 5 + i) * 0.08, 1, 0.9, 0.8, 0.95);
      }
      this.groundGlow.add(f.x, y + 0.5, f.y, 70 * k, 70 * k, 0, 1, 0.45, 0.12, 0.55);
      if (dt > 0 && Math.random() < dt * 5) this._emit(f.x + (Math.random() - 0.5) * 20, y + 26, f.y + (Math.random() - 0.5) * 20, 'dark', 3);
      void key;
    }
  }

  _drawProjectiles(game) {
    for (const pr of game.projectiles) {
      const base = this.getTerrainHeight(pr.x, pr.y) + 12;
      const yy = base + (pr.z || 0);
      const type = pr.type;
      let col = [1, 0.93, 0.7], size = 9;
      if (type === 'flame' || type === 'flame_rocket') { col = [1, 0.5, 0.15]; size = 16; }
      else if (type === 'artillery') { col = [1, 0.78, 0.35]; size = 14; }
      else if (type === 'missile') { col = [1, 0.6, 0.3]; size = 12; }
      else if (type === 'cannon') { col = [1, 0.85, 0.5]; size = 11; }
      this.glowBatch.add(pr.x, yy, pr.y, size, size, 0, col[0], col[1], col[2], 1);
      const dx = (pr.tx ?? pr.x) - (pr.startX ?? pr.x), dz = (pr.ty ?? pr.y) - (pr.startY ?? pr.y);
      const len = Math.hypot(dx, dz);
      if (len > 1) {
        const tl = type === 'bullet' ? 22 : 30;
        this.ribbons.add(pr.x - dx / len * tl, yy + (pr.arcHeight ? 3 : 0), pr.y - dz / len * tl, pr.x, yy, pr.y, size * 0.45, col[0], col[1], col[2], 0.75);
      }
    }
  }

  _drawBeams(game) {
    for (const bm of game.beams) {
      const c = parseColor(bm.color || '#7ae8ff');
      const a = Math.max(0.15, bm.life / (bm.maxLife || 1));
      const wdt = Math.max(2.5, (bm.width || 4) * 0.9);
      const sky = Math.abs(bm.x1 - bm.x2) < 2 && bm.y2 - bm.y1 > 300;
      const g2 = this.getTerrainHeight(bm.x2, bm.y2);
      let p1, p2;
      if (sky) {
        p1 = [bm.x2, g2 + 900, bm.y2];
        p2 = [bm.x2, g2, bm.y2];
      } else {
        p1 = [bm.x1, this.getTerrainHeight(bm.x1, bm.y1) + 30, bm.y1];
        p2 = [bm.x2, g2 + 14, bm.y2];
      }
      if (bm.kind === 'lightning' || bm.isLightning) {
        const segs = 7;
        let prev = p1;
        for (let i = 1; i <= segs; i++) {
          const t = i / segs, j = i === segs ? 0 : 10;
          const nx = [p1[0] + (p2[0] - p1[0]) * t + (Math.random() - 0.5) * j, p1[1] + (p2[1] - p1[1]) * t + (Math.random() - 0.5) * j, p1[2] + (p2[2] - p1[2]) * t + (Math.random() - 0.5) * j];
          this.ribbons.add(prev[0], prev[1], prev[2], nx[0], nx[1], nx[2], wdt * 1.6, c[0], c[1], c[2], a);
          prev = nx;
        }
      } else {
        this.ribbons.add(p1[0], p1[1], p1[2], p2[0], p2[1], p2[2], wdt * 2.2, c[0], c[1], c[2], a);
        this.ribbons.add(p1[0], p1[1], p1[2], p2[0], p2[1], p2[2], wdt * 0.7, 1, 1, 1, a);
      }
      this.glowBatch.add(p2[0], p2[1], p2[2], wdt * 6, wdt * 6, 0, c[0], c[1], c[2], a);
    }
  }

  _drawParticles(game) {
    for (const pt of game.particles) {
      const ratio = Math.max(0.05, pt.life / (pt.maxLife || 1));
      const g = this.getTerrainHeight(pt.x, pt.y);
      const c = parseColor(pt.color || '#ff9d3b');
      const sz = (pt.size || 6) * (2.4 - ratio);
      if (c.length > 3 && c[3] < 0.9) {
        this.smokeBatch.add(pt.x, g + 14 + (1 - ratio) * 16, pt.y, sz * 2.2, sz * 2.2, 0, c[0], c[1], c[2], ratio * 0.6);
      } else {
        this.glowBatch.add(pt.x, g + 10 + (1 - ratio) * 26, pt.y, sz * 1.6, sz * 1.6, 0, c[0], c[1], c[2], ratio);
      }
    }
    for (const pg of game.pings) {
      const k = pg.life / (pg.maxLife || 1);
      const c = parseColor(pg.color || '#58e07c');
      const g = this.getTerrainHeight(pg.x, pg.y);
      if (pg.isBlast) {
        const r = (pg.radius || 60) * (1.15 - k * 0.6) * 2;
        this.ringAdd.add(pg.x, g + 0.8, pg.y, r, r, 0, c[0], c[1], c[2], k);
        this.groundGlow.add(pg.x, g + 0.6, pg.y, r * 0.9, r * 0.9, 0, c[0], c[1] * 0.8, c[2] * 0.6, k * 0.8);
        if (k > 0.6) this.glowBatch.add(pg.x, g + 18, pg.y, r * 0.55, r * 0.55, 0, 1, 0.9, 0.7, (k - 0.6) * 2.4);
      } else {
        const r = (1 - k) * 60 + 14;
        this.ringAdd.add(pg.x, g + 0.8, pg.y, r, r, 0, c[0], c[1], c[2], k);
      }
    }
    for (const rz of game.radZones) {
      const g = this.getTerrainHeight(rz.x, rz.y);
      const a = Math.min(0.55, rz.life * 0.05);
      this.dashBatch.add(rz.x, g + 0.6, rz.y, rz.radius * 2, rz.radius * 2, performance.now() * 0.0003, 0.6, 1, 0.3, a);
      this.groundGlow.add(rz.x, g + 0.5, rz.y, rz.radius * 2, rz.radius * 2, 0, 0.35, 0.8, 0.15, a * 0.6);
    }
  }

  // Renderer-side ambience: chimney smoke, steam, battle smoke, hoof & track dust
  _emit(x, y, z, kind, life) {
    if (this._amb.length > 260) return;
    this._amb.push({ x, y, z, kind, life, max: life, vx: (Math.random() - 0.5) * 6, vy: kind === 'dust' ? 4 : 14 + Math.random() * 8, vz: (Math.random() - 0.5) * 6, size: kind === 'dust' ? 9 : 12 });
  }

  _drawAmbient(dt) {
    const arr = this._amb;
    for (let i = arr.length - 1; i >= 0; i--) {
      const p = arr[i];
      p.life -= dt;
      if (p.life <= 0) { arr.splice(i, 1); continue; }
      p.x += (p.vx + 5) * dt; p.y += p.vy * dt; p.z += (p.vz - 3) * dt;
      const k = p.life / p.max;
      const grow = 1 + (1 - k) * (p.kind === 'dust' ? 1.6 : 2.4);
      let r = 0.85, g = 0.85, b = 0.85, a = k * 0.5;
      if (p.kind === 'dark') { r = 0.22; g = 0.21; b = 0.2; a = k * 0.6; }
      else if (p.kind === 'steam') { r = 0.97; g = 0.98; b = 1; a = k * 0.42; }
      else if (p.kind === 'dust') { r = 0.66; g = 0.58; b = 0.46; a = k * 0.4; }
      else { r = 0.55; g = 0.53; b = 0.5; a = k * 0.5; }
      this.smokeBatch.add(p.x, p.y, p.z, p.size * grow, p.size * grow, p.life, r, g, b, a);
    }
  }

  // March lines, destination rings & clash halos (player only)
  _drawOrders(game, rt) {
    const seen = new Set();
    for (const u of game.units) {
      if (u.owner !== 1 || u.hp <= 0 || u.isHarvester) continue;
      const selected = game.selectedUnitIds.has(u.id);
      const pts = [];
      let attack = false;
      if (u.path && u.path.length > 0) {
        if (!selected && u.path.length > 10) continue;
        pts.push({ x: u.x, y: u.y }, ...u.path);
        attack = !!u.attackMoveTarget || !!u.targetId;
      } else if (u.targetId && selected) {
        const tgt = game.units.find(x => x.id === u.targetId) || game.buildings.find(x => x.id === u.targetId);
        if (tgt && tgt.hp > 0 && tgt.owner !== 1) { pts.push({ x: u.x, y: u.y }, { x: tgt.x, y: tgt.y }); attack = true; }
      }
      if (pts.length < 2) continue;
      const col = attack ? [1, 0.38, 0.26] : [0.42, 1, 0.62];
      const a = selected ? 0.9 : 0.45;
      const dash = 9, gap = 9;
      let acc = (rt * 36) % (dash + gap);
      for (let i = 0; i < pts.length - 1; i++) {
        const p0 = pts[i], p1 = pts[i + 1];
        const len = Math.hypot(p1.x - p0.x, p1.y - p0.y);
        if (len < 1) continue;
        const ux = (p1.x - p0.x) / len, uy = (p1.y - p0.y) / len;
        let d = -acc;
        while (d < len) {
          const s0 = Math.max(0, d), s1 = Math.min(len, d + dash);
          if (s1 > s0) {
            const ax = p0.x + ux * s0, ay = p0.y + uy * s0, bx = p0.x + ux * s1, by = p0.y + uy * s1;
            this.pathRibbons.add(ax, this.getTerrainHeight(ax, ay) + 0.8, ay, bx, this.getTerrainHeight(bx, by) + 0.8, by, 3.4, col[0], col[1], col[2], a, true);
          }
          d += dash + gap;
        }
        acc = (acc + len) % (dash + gap);
      }
      const end = pts[pts.length - 1];
      const key = `${Math.round(end.x / 30)}_${Math.round(end.y / 30)}`;
      if (!seen.has(key)) {
        seen.add(key);
        const pulse = 34 + Math.sin(rt * 5) * 3;
        this.ringAdd.add(end.x, this.getTerrainHeight(end.x, end.y) + 0.8, end.y, pulse, pulse, 0, col[0], col[1], col[2], a);
      }
    }
    // gentle clash halo where fighting is happening (visible enemies only)
    const clusters = [];
    for (const u of game.units) {
      if (u.hp <= 0 || !u.targetId || (u.fireCd || 0) <= 0) continue;
      if (u.owner === 2 && !game.fog.isVisibleWorld(u.x, u.y)) continue;
      if (!clusters.some(c => Math.hypot(c.x - u.x, c.y - u.y) < 120)) clusters.push({ x: u.x, y: u.y });
    }
    for (const c of clusters) {
      const pr = 150 + Math.sin(rt * 5 + c.x) * 8;
      this.dashBatch.add(c.x, this.getTerrainHeight(c.x, c.y) + 0.7, c.y, pr, pr, -rt * 0.5, 1, 0.4, 0.25, 0.35);
    }
  }

  _showBuildZone(game, rt) {
    const w = this.world;
    const zones = game.buildings.filter(b => b.owner === 1 && b.hp > 0)
      .map(b => [b.tx + b.w / 2, b.ty + b.h / 2, (b.buildRadius || 5) + (b.type === 'hq' ? ((b.level || 1) - 1) * 1.5 : 0)]);
    const sig = zones.map(z => z.join(',')).join('|');
    if (sig !== w.zoneSig) {
      w.zoneSig = sig;
      const ZS = w.zoneRes, zw = w.zoneW, zh = w.zoneH;
      const field = new Float32Array(zw * zh);
      for (const [cx, cy, r] of zones) {
        const x0 = Math.max(0, Math.floor((cx - r) * ZS)), x1 = Math.min(zw - 1, Math.ceil((cx + r) * ZS));
        const y0 = Math.max(0, Math.floor((cy - r) * ZS)), y1 = Math.min(zh - 1, Math.ceil((cy + r) * ZS));
        const rr = r * ZS * r * ZS;
        for (let py = y0; py <= y1; py++) for (let px = x0; px <= x1; px++) {
          const dx = px + 0.5 - cx * ZS, dy = py + 0.5 - cy * ZS;
          if (dx * dx + dy * dy <= rr) field[py * zw + px] = 1;
        }
      }
      boxBlur(field, zw, zh, 2, 2);
      for (let i = 0; i < field.length; i++) w.zoneData[i * 4] = field[i] * 255;
      w.zoneTex.needsUpdate = true;
    }
    w.zoneMat.uniforms.uTime.value = rt;
    w.zoneMesh.visible = true;
  }

  _drawGhost(game, ui, rt) {
    this.world.zoneMesh.visible = false;
    if (ui.wallLineTiles && ui.placingBuilding) {
      this._showBuildZone(game, rt);
      for (const wt of ui.wallLineTiles) {
        const ok = game.canPlaceBuilding(1, ui.placingBuilding, wt.tx, wt.ty).ok;
        const x = (wt.tx + 0.5) * T, z = (wt.ty + 0.5) * T;
        this.footBatch.add(x, this._heightAt(x, z) + 0.8, z, T * 0.96, T * 0.96, 0, ok ? 0.35 : 1, ok ? 1 : 0.3, ok ? 0.5 : 0.25, 0.85);
      }
      return;
    }
    if (ui.placingBuilding && ui.ghostTile) {
      const def = BUILDINGS[ui.placingBuilding];
      const gt = ui.ghostTile;
      const ok = game.canPlaceBuilding(1, ui.placingBuilding, gt.tx, gt.ty).ok;
      const x = (gt.tx + def.w * 0.5) * T, z = (gt.ty + def.h * 0.5) * T;
      const y = this._heightAt(x, z);
      this._showBuildZone(game, rt);
      this.footBatch.add(x, y + 0.8, z, def.w * T, def.h * T, 0, ok ? 0.35 : 1, ok ? 1 : 0.3, ok ? 0.5 : 0.25, 0.9);
      const fac = game.players[1]?.faction || 'siam';
      const s = this._spriteSet(getBuildingSpriteKey(ui.placingBuilding, fac));
      if (s) {
        const sc = (def.w + def.h) * T * Math.SQRT1_2 * (BUILD_FIT[ui.placingBuilding] || 1.04) / s.m.baseW;
        s.sprite.add(x, y, z, s.m.w * sc, s.m.h * sc, 0, ok ? 0.85 : 1, ok ? 1.05 : 0.6, ok ? 0.85 : 0.55, 0.72);
      }
      if (def.weapon?.range) {
        this.dashBatch.add(x, y + 0.6, z, def.weapon.range * 2, def.weapon.range * 2, rt * 0.1, 1, 0.85, 0.5, 0.7);
      }
    }
    if (ui.targetingPower && ui.pointerWorld) {
      const pw = ui.pointerWorld;
      const rad = ui.targetingPower.radius || 140;
      const y = this.getTerrainHeight(pw.x, pw.y);
      this.dashBatch.add(pw.x, y + 0.8, pw.y, rad * 2, rad * 2, rt * 0.6, 1, 0.35, 0.25, 0.9);
      this.groundGlow.add(pw.x, y + 0.6, pw.y, rad * 2, rad * 2, 0, 0.8, 0.2, 0.1, 0.35);
    }
  }

  // ═════════════════════════════════════════════════════════════════════════
  // 2D OVERLAY (HP bars, names, floating text, marquee)
  // ═════════════════════════════════════════════════════════════════════════
  _render2DOverlay(game, ui) {
    const ctx = this.ctx;
    ctx.save();
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, this.width, this.height);
    const mobile = this.width <= 768;
    const z = this._ppu;
    const off = (sc) => sc.x < -80 || sc.x > this.width + 80 || sc.y < -60 || sc.y > this.height + 60;

    for (const b of game.buildings) {
      if (b.hp <= 0) continue;
      if (b.owner === 2 && !game.fog.isVisibleWorld(b.x, b.y)) continue;
      const info = this._screenInfo.get(b.id);
      if (!info) continue;
      const sel = game.selectedBuildingId === b.id;
      const showBar = b.hp < b.maxHp || (b.buildProgress < 1 && !b.isWall) || sel || b.type === 'oil_derrick';
      const p = game.players[b.owner];
      const low = b.owner === 1 && p?.lowPower && BUILDINGS[b.type]?.needsPower;
      if (!showBar && !low) continue;
      const base = this.worldToScreen(b.x, b.y, game.camera, info.y);
      const sc = { x: base.x, y: base.y - info.topH * z - 8 };
      if (off(sc)) continue;
      const barW = Math.max(30, Math.min(64, info.halfW * z * 0.7));
      const bx = sc.x - barW / 2, by = sc.y;
      if (sel) {
        ctx.font = `700 ${mobile ? 10 : 11}px "Noto Sans Thai", sans-serif`;
        ctx.textAlign = 'center';
        const label = `${b.name}${b.level > 1 ? ' ' + '★'.repeat(b.level) : ''}`;
        const tw = ctx.measureText(label).width + 14;
        ctx.fillStyle = 'rgba(14,12,10,0.78)';
        ctx.strokeStyle = b.owner === 1 ? 'rgba(214,173,88,0.7)' : 'rgba(217,68,54,0.7)';
        ctx.lineWidth = 1;
        ctx.beginPath(); ctx.roundRect(sc.x - tw / 2, by - 19, tw, 15, 7); ctx.fill(); ctx.stroke();
        ctx.fillStyle = '#f4e6c8';
        ctx.fillText(label, sc.x, by - 8);
      }
      if (showBar) {
        ctx.fillStyle = 'rgba(8,8,10,0.75)';
        ctx.beginPath(); ctx.roundRect(bx - 1.5, by - 1.5, barW + 3, 7, 3); ctx.fill();
        const pct = Math.max(0, b.hp / b.maxHp);
        ctx.fillStyle = b.owner === 1 ? (pct > 0.4 ? '#58e08f' : '#ff6b4a') : (b.owner === 0 ? '#d6ad58' : '#eb4d42');
        ctx.beginPath(); ctx.roundRect(bx, by, Math.max(2, barW * pct), 4, 2); ctx.fill();
        if (b.buildProgress < 1) {
          ctx.fillStyle = '#ffd166';
          ctx.fillRect(bx, by + 5.5, barW * b.buildProgress, 2);
        }
      }
      if (low) {
        ctx.font = 'bold 12px sans-serif';
        ctx.fillStyle = '#ff6242';
        ctx.textAlign = 'center';
        ctx.fillText('⚡', sc.x, by - (sel ? 22 : 4));
      }
    }

    for (const u of game.units) {
      if (u.hp <= 0) continue;
      if (u.owner === 2 && (!game.fog.isVisibleWorld(u.x, u.y) || u.stealthed)) continue;
      const sel = game.selectedUnitIds.has(u.id);
      if (!sel && u.hp >= u.maxHp && !(u.isHero && !mobile) && (u.vetRank || 0) === 0) continue;
      const info = this._screenInfo.get(u.id);
      const base = this.worldToScreen(u.x, u.y, game.camera, this.getTerrainHeight(u.x, u.y));
      const sc = { x: base.x, y: base.y - (info ? info.topH : 24) * z - 6 };
      if (off(sc)) continue;
      const bw = u.isHero ? (mobile ? 38 : 46) : (mobile ? 24 : 30);
      const bx = sc.x - bw / 2, by = sc.y;
      if (u.isHero && (sel || !mobile)) {
        const p = game.players[u.owner];
        const name = FACTIONS[p.faction]?.hero?.name || 'แม่ทัพ';
        ctx.font = `700 ${mobile ? 9.5 : 10.5}px "Noto Sans Thai", sans-serif`;
        ctx.textAlign = 'center';
        const tw = ctx.measureText('👑 ' + name).width + 12;
        ctx.fillStyle = 'rgba(20,14,10,0.8)';
        ctx.strokeStyle = 'rgba(244,215,141,0.85)';
        ctx.lineWidth = 1;
        ctx.beginPath(); ctx.roundRect(sc.x - tw / 2, by - 19, tw, 15, 7); ctx.fill(); ctx.stroke();
        ctx.fillStyle = '#f9e3a8';
        ctx.fillText('👑 ' + name, sc.x, by - 8);
      }
      if (sel || u.hp < u.maxHp || u.isHero) {
        ctx.fillStyle = 'rgba(8,8,10,0.75)';
        ctx.beginPath(); ctx.roundRect(bx - 1.5, by - 1.5, bw + 3, 6, 3); ctx.fill();
        const pct = Math.max(0, u.hp / u.maxHp);
        ctx.fillStyle = u.owner === 1 ? (pct > 0.35 ? '#58e08f' : '#ff6b4a') : '#ef4c42';
        ctx.beginPath(); ctx.roundRect(bx, by, Math.max(2, bw * pct), 3, 1.5); ctx.fill();
      }
      if (u.morale < 60) {
        ctx.fillStyle = '#f4c44e';
        ctx.fillRect(bx, by + 4.5, bw * Math.max(0, u.morale / 100), 1.8);
      }
      if ((u.vetRank || 0) > 0) {
        ctx.fillStyle = '#ffd166';
        ctx.font = 'bold 10px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('★'.repeat(u.vetRank), sc.x, by - 3);
      }
    }

    ctx.textAlign = 'center';
    for (const ft of game.floatingTexts) {
      const sc = this.worldToScreen(ft.x, ft.y, game.camera, this.getTerrainHeight(ft.x, ft.y) + 34 + (1 - ft.life / ft.maxLife) * 18);
      ctx.globalAlpha = Math.max(0, Math.min(1, ft.life / ft.maxLife * 1.4));
      ctx.font = '700 13px "Noto Sans Thai", sans-serif';
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(10,8,6,0.85)';
      ctx.strokeText(ft.text, sc.x, sc.y);
      ctx.fillStyle = ft.color || '#f4d78d';
      ctx.fillText(ft.text, sc.x, sc.y);
    }
    ctx.globalAlpha = 1;

    if (ui.boxSelect) {
      const b = ui.boxSelect;
      const x = Math.min(b.x1, b.x2), y = Math.min(b.y1, b.y2);
      const w = Math.abs(b.x2 - b.x1), h = Math.abs(b.y2 - b.y1);
      ctx.fillStyle = 'rgba(214,173,88,0.14)';
      ctx.strokeStyle = '#f4d78d';
      ctx.lineWidth = 1.5;
      ctx.fillRect(x, y, w, h);
      ctx.strokeRect(x, y, w, h);
    }
    ctx.restore();
  }

  // ═════════════════════════════════════════════════════════════════════════
  // MINIMAP (diamond projection, same orientation as the battlefield)
  // ═════════════════════════════════════════════════════════════════════════
  _renderMinimap(game) {
    const mc = this.miniCanvas, m = this.miniCtx, w = this.world;
    if (!w) return;
    const L = this._miniLayout(game.terrain.width, game.terrain.height);
    const P = (x, z) => this._miniProject(L, x, z);
    const tile = (ctx, tx, ty) => {
      const a = P(tx * T, ty * T), b = P((tx + 1) * T, ty * T), c = P((tx + 1) * T, (ty + 1) * T), d = P(tx * T, (ty + 1) * T);
      ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.lineTo(c[0], c[1]); ctx.lineTo(d[0], d[1]); ctx.closePath();
    };
    if (!this._miniBase || this._miniBase.width !== mc.width) {
      const off = document.createElement('canvas');
      off.width = mc.width; off.height = mc.height;
      const o = off.getContext('2d');
      const cols = w.theme.mini;
      for (let ty = 0; ty < w.rows; ty++) for (let tx = 0; tx < w.cols; tx++) {
        let t = game.mapData.grid[ty][tx];
        if (t === 4 && w.bridgeWater[ty * w.cols + tx]) t = 4; else if (t === 4) t = 6;
        o.fillStyle = cols[t] || cols[0];
        tile(o, tx, ty);
        o.fill();
        o.strokeStyle = o.fillStyle; o.lineWidth = 0.6; o.stroke();
      }
      this._miniBase = off;
    }
    m.clearRect(0, 0, mc.width, mc.height);
    m.drawImage(this._miniBase, 0, 0);
    for (const o of game.ore) {
      if (o.amount <= 0) continue;
      const p = P((o.tx + 0.5) * T, (o.ty + 0.5) * T);
      m.fillStyle = o.type === 'gem' ? '#5ef2ff' : '#f4c95d';
      m.fillRect(p[0] - 1, p[1] - 1, 2, 2);
    }
    for (const b of game.buildings) {
      if (b.hp <= 0) continue;
      if (b.owner === 2 && !game.fog.isVisibleWorld(b.x, b.y)) continue;
      const p = P(b.x, b.y);
      m.fillStyle = b.owner === 1 ? '#49e083' : (b.owner === 0 ? '#f4d78d' : '#ff4d42');
      const r = Math.max(2, b.w * 1.6);
      m.fillRect(p[0] - r, p[1] - r * 0.6, r * 2, r * 1.2);
    }
    for (const u of game.units) {
      if (u.hp <= 0) continue;
      if (u.owner === 2 && (!game.fog.isVisibleWorld(u.x, u.y) || u.stealthed)) continue;
      const p = P(u.x, u.y);
      m.fillStyle = u.isHero ? '#ffe382' : (u.owner === 1 ? '#70ffaa' : '#ff5544');
      const s = u.isHero ? 3.5 : 2;
      m.fillRect(p[0] - s / 2, p[1] - s / 2, s, s);
    }
    if (game.fog.enabled) {
      for (let ty = 0; ty < game.fog.rows; ty++) for (let tx = 0; tx < game.fog.cols; tx++) {
        const s = game.fog.state[ty * game.fog.cols + tx];
        if (s === 2) continue;
        m.fillStyle = s === 0 ? 'rgba(8,10,13,0.82)' : 'rgba(8,10,13,0.4)';
        tile(m, tx, ty);
        m.fill();
      }
    }
    const corners = [[0, 0], [this.width, 0], [this.width, this.height], [0, this.height]].map(([x, y]) => this.screenToWorld(x, y, game.camera));
    m.strokeStyle = '#f4d78d';
    m.lineWidth = 1.4;
    m.beginPath();
    corners.forEach((c, i) => { const p = P(c.x, c.y); if (i === 0) m.moveTo(p[0], p[1]); else m.lineTo(p[0], p[1]); });
    m.closePath();
    m.stroke();
  }
}
