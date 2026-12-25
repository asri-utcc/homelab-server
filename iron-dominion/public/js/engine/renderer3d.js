// AAA Realistic Three.js WebGL 3D Tactical Renderer (Three Kingdoms: World Conquest x Red Alert)
// Full drop-in replacement for BattlefieldRenderer with exact 3D raycast picking, sculpted terrain,
// imperial 3D architecture, instanced forests, freeform dotted march paths, clash rings & live title showcase!
import * as THREE from '../../vendor/three/three.module.min.js';
import { BUILDINGS, TILE_SIZE } from '../config/catalog.js';
import { FACTIONS } from '../config/factions.js';
import { generateMapData } from '../config/maps.js';
import { MaterialVault, createTerrainAlbedoTexture, fbm } from './textures3d.js';
import { buildBuildingMesh, buildUnitMesh } from './models3d.js';

const THEME_ATMOSPHERE = {
  temperate: { sky: 0x8eb4c8, fog: 0x9ab8be, sun: 0xfff0cc, hemiSky: 0xbfe0ff, hemiGround: 0x4b573b, water: 0x1e6b78, treeA: 0x264d29, treeB: 0x3b6e35 },
  autumn:    { sky: 0xb98a64, fog: 0xbfa080, sun: 0xffd59e, hemiSky: 0xffdeb8, hemiGround: 0x5c3c28, water: 0x1f5968, treeA: 0x7d3018, treeB: 0xc26525 },
  desert:    { sky: 0xd9ba8a, fog: 0xd9c29c, sun: 0xffe4b3, hemiSky: 0xffe8c2, hemiGround: 0x7d6142, water: 0x1a7280, treeA: 0x38572b, treeB: 0x537338 },
  tundra:    { sky: 0x8aa2b5, fog: 0x9ab0c0, sun: 0xeaf4ff, hemiSky: 0xd0e4f5, hemiGround: 0x4c5861, water: 0x1c4a6b, treeA: 0x1e3d3a, treeB: 0x315954 }
};

function hash2(x, y) {
  let n = Math.imul(x, 374761393) + Math.imul(y, 668265263);
  n = (n ^ (n >> 13)) * 1274126177;
  return ((n ^ (n >> 16)) >>> 0) / 4294967295;
}

export class BattlefieldRenderer {
  constructor(canvas, minimapCanvas, overlayCanvas = null) {
    this.canvas = canvas;
    this.miniCanvas = minimapCanvas;
    this.miniCtx = minimapCanvas ? minimapCanvas.getContext('2d') : null;

    // Dedicated crisp 2D screen-space HUD overlay (unit banners, floating texts, box select)
    if (!overlayCanvas) {
      overlayCanvas = document.createElement('canvas');
      overlayCanvas.id = 'hud2dCanvas';
      overlayCanvas.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;pointer-events:none;z-index:2;';
      canvas.parentNode.insertBefore(overlayCanvas, canvas.nextSibling);
    }
    this.overlayCanvas = overlayCanvas;
    this.ctx = overlayCanvas.getContext('2d');

    this.dpr = Math.min(window.devicePixelRatio || 1, 1.75);
    this.width = window.innerWidth;
    this.height = window.innerHeight;

    // Three.js WebGL Renderer
    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      antialias: true,
      powerPreference: 'high-performance',
      alpha: false
    });
    this.renderer.setPixelRatio(this.dpr);
    this.renderer.setSize(this.width, this.height, false);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.14;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;

    // Scene, Camera & Lighting
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x1b242c);
    this.scene.fog = new THREE.FogExp2(0x9ab8be, 0.00032);

    this.camera3d = new THREE.PerspectiveCamera(42, this.width / Math.max(1, this.height), 20, 4800);
    this.pitchMode = 0; // 0 = epic 46 deg, 1 = cinematic 36 deg, 2 = tactical 62 deg
    this.pitchAngles = [0.80, 0.62, 1.08]; // radians from horizon
    this.yawAngle = 0; // radians around Y
    this.targetYaw = 0;
    this.targetPitch = this.pitchAngles[0];
    this.currentPitch = this.pitchAngles[0];

    this._raycaster = new THREE.Raycaster();
    this._groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -4);
    this._rayHit = new THREE.Vector3();
    this._projVec = new THREE.Vector3();

    this.vaults = new MaterialVault();

    // Lighting Rig (Golden Hour Imperial Sun + Hemisphere Sky + Rim Fill)
    this.hemiLight = new THREE.HemisphereLight(0xbfe0ff, 0x4b573b, 0.92);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(0xfff0cc, 2.25);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.width = 2048;
    this.sunLight.shadow.mapSize.height = 2048;
    this.sunLight.shadow.camera.near = 100;
    this.sunLight.shadow.camera.far = 2600;
    const sd = 820;
    this.sunLight.shadow.camera.left = -sd;
    this.sunLight.shadow.camera.right = sd;
    this.sunLight.shadow.camera.top = sd;
    this.sunLight.shadow.camera.bottom = -sd;
    this.sunLight.shadow.bias = -0.0006;
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);

    this.rimLight = new THREE.DirectionalLight(0x7cb6ff, 0.52);
    this.rimLight.position.set(-400, 320, -450);
    this.scene.add(this.rimLight);

    // Scene Layer Groups
    this.worldGroup = new THREE.Group();
    this.dynamicGroup = new THREE.Group();
    this.fxGroup = new THREE.Group();
    this.tacticalGroup = new THREE.Group();
    this.scene.add(this.worldGroup, this.dynamicGroup, this.fxGroup, this.tacticalGroup);

    // Entity 3D Mesh Caches
    this.buildingMeshes = new Map();
    this.unitMeshes = new Map();
    this.oreMeshes = new Map();
    this.crateMeshes = new Map();
    this.fireSprites = new Map();
    this.selectRings = new Map();
    this.clashRings = [];
    this.mistClouds = [];
    this.waterMesh = null;
    this.fogPlane = null;
    this.fogTex = null;
    this.fogCanvas = null;
    this.fogCtx = null;
    this.terrainGrid = null;
    this.terrainCols = 0;
    this.terrainRows = 0;
    this.treeInstances = null;
    this.treeData = [];

    // Placement Ghost & Range Ring Group
    this.ghostGroup = new THREE.Group();
    this.ghostGroup.visible = false;
    this.tacticalGroup.add(this.ghostGroup);
    this._lastGhostType = null;
    this._ghostMesh = null;
    this._ghostFootprint = null;
    this._ghostRangeRing = null;
    this._wallGhostPool = [];

    // Dynamic FX Pools & Cached Geometries/Materials (Zero GPU Leak at 60 FPS!)
    this._fxTempObjects = [];
    this._fxGeo = {
      dot: new THREE.SphereGeometry(2.6, 6, 6),
      projSmall: new THREE.SphereGeometry(3.0, 6, 6),
      projMed: new THREE.SphereGeometry(4.5, 6, 6),
      projBig: new THREE.SphereGeometry(6.0, 8, 8),
      unitPlane: new THREE.PlaneGeometry(1, 1),
      unitBox: new THREE.BoxGeometry(1, 1, 1),
      unitSphere: new THREE.SphereGeometry(1, 12, 10)
    };
    this._fxMat = {
      marchDot: new THREE.MeshBasicMaterial({ color: 0x4eff95 }),
      attackDot: new THREE.MeshBasicMaterial({ color: 0xff6242 }),
      projFlame: new THREE.MeshBasicMaterial({ color: 0xff7b24 }),
      projArty: new THREE.MeshBasicMaterial({ color: 0xffcb57 }),
      projMissile: new THREE.MeshBasicMaterial({ color: 0xff9b4a }),
      projBullet: new THREE.MeshBasicMaterial({ color: 0xfff0b0 }),
      ghostOk: new THREE.MeshBasicMaterial({ color: 0x49e083, transparent: true, opacity: 0.42 }),
      ghostBad: new THREE.MeshBasicMaterial({ color: 0xff4c3b, transparent: true, opacity: 0.42 }),
      shieldBlue: new THREE.MeshBasicMaterial({ color: 0x66ddff, transparent: true, opacity: 0.28, wireframe: true }),
      shieldRed: new THREE.MeshBasicMaterial({ color: 0xff4433, transparent: true, opacity: 0.34, wireframe: true }),
      buildZone: new THREE.MeshBasicMaterial({ color: 0x49e083, transparent: true, opacity: 0.26, side: THREE.DoubleSide, depthWrite: false }),
      rangeRing: new THREE.MeshBasicMaterial({ color: 0xf4d78d, transparent: true, opacity: 0.65, side: THREE.DoubleSide, depthWrite: false })
    };

    // Minimap Cache
    this._miniTerrainCache = null;
    this._miniMapId = null;
    this._builtMapKey = null;

    // Live Showcase State (for Title Screen!)
    this._showcaseBuilt = false;
    this._showcaseTime = 0;
    this._showcaseGroup = new THREE.Group();
    this.scene.add(this._showcaseGroup);

    this.resize();
  }

  resize() {
    this.dpr = Math.min(window.devicePixelRatio || 1, 1.75);
    this.width = window.innerWidth;
    this.height = window.innerHeight;
    this.renderer.setPixelRatio(this.dpr);
    this.renderer.setSize(this.width, this.height, false);
    this.camera3d.aspect = this.width / Math.max(1, this.height);
    this.camera3d.updateProjectionMatrix();

    this.overlayCanvas.width = Math.floor(this.width * this.dpr);
    this.overlayCanvas.height = Math.floor(this.height * this.dpr);
    this.overlayCanvas.style.width = `${this.width}px`;
    this.overlayCanvas.style.height = `${this.height}px`;
  }

  // Camera controls exposed to HUD buttons
  cyclePitch() {
    this.pitchMode = (this.pitchMode + 1) % this.pitchAngles.length;
    this.targetPitch = this.pitchAngles[this.pitchMode];
    return ['3D สมจริง', 'มุมต่ำอลังการ', 'มุมสูงยุทธวิธี'][this.pitchMode];
  }

  rotateCamera(deltaRad) {
    this.targetYaw += deltaRad;
  }

  resetCameraAngle() {
    this.targetYaw = 0;
    this.pitchMode = 0;
    this.targetPitch = this.pitchAngles[0];
  }

  getTerrainHeight(wx, wy) {
    if (!this.terrainGrid) return 0;
    const tx = Math.max(0, Math.min(this.terrainCols - 1, Math.floor(wx / TILE_SIZE)));
    const ty = Math.max(0, Math.min(this.terrainRows - 1, Math.floor(wy / TILE_SIZE)));
    const t = this.terrainGrid[ty][tx];
    if (t === 1) return 14;
    if (t === 4) return 6;
    if (t === 3) return -6;
    if (t === 5) return 38;
    return 0;
  }

  _syncCamera(cam) {
    // Smooth interpolation of yaw & pitch
    this.yawAngle += (this.targetYaw - this.yawAngle) * 0.14;
    this.currentPitch += (this.targetPitch - this.currentPitch) * 0.14;

    const shakeX = cam.shake > 0 ? (Math.random() - 0.5) * cam.shake * 2.2 : 0;
    const shakeZ = cam.shake > 0 ? (Math.random() - 0.5) * cam.shake * 2.2 : 0;

    // LookAt center derived from 2D camera state so all pan/zoom/minimap/clamp math works seamlessly!
    const lookX = cam.x + this.width / (2 * cam.zoom) + shakeX;
    const lookZ = cam.y + this.height / (2 * cam.zoom) + shakeZ;

    // Calculate distance from zoom (portrait mobile gets slightly further distance for wider battlefield visibility)
    const baseDist = this.width < 768 ? 820 : 760;
    const dist = Math.max(260, Math.min(1850, baseDist / Math.max(0.35, cam.zoom)));

    const horiz = Math.cos(this.currentPitch) * dist;
    const height = Math.sin(this.currentPitch) * dist;

    this.camera3d.position.set(
      lookX + Math.sin(this.yawAngle) * horiz,
      height,
      lookZ + Math.cos(this.yawAngle) * horiz
    );
    this.camera3d.lookAt(lookX, 4, lookZ);
    this.camera3d.updateMatrixWorld();

    // Keep shadow frustum centered around active camera view for razor-sharp shadows everywhere!
    this.sunLight.position.set(lookX + 380, 560, lookZ + 290);
    this.sunLight.target.position.set(lookX, 0, lookZ);
    this.sunLight.target.updateMatrixWorld();
  }

  screenToWorld(sx, sy, camera) {
    if (camera) this._syncCamera(camera);
    const ndcX = (sx / Math.max(1, this.width)) * 2 - 1;
    const ndcY = -(sy / Math.max(1, this.height)) * 2 + 1;
    this._raycaster.setFromCamera({ x: ndcX, y: ndcY }, this.camera3d);
    const hit = this._raycaster.ray.intersectPlane(this._groundPlane, this._rayHit);
    if (hit) {
      return { x: hit.x, y: hit.z };
    }
    return {
      x: camera.x + sx / camera.zoom,
      y: camera.y + sy / camera.zoom
    };
  }

  worldToScreen(wx, wy, camera, elev = 6) {
    this._projVec.set(wx, elev, wy);
    this._projVec.project(this.camera3d);
    return {
      x: (this._projVec.x * 0.5 + 0.5) * this.width,
      y: (-this._projVec.y * 0.5 + 0.5) * this.height,
      visible: this._projVec.z >= -1 && this._projVec.z <= 1
    };
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // LIVE ANIMATED 3D CITADEL SHOWCASE FOR TITLE SCREEN
  // ═══════════════════════════════════════════════════════════════════════════
  renderShowcase(dt) {
    this._showcaseTime += Math.min(0.05, dt);
    this.worldGroup.visible = false;
    this.dynamicGroup.visible = false;
    this.fxGroup.visible = false;
    this.tacticalGroup.visible = false;
    this._showcaseGroup.visible = true;

    if (!this._showcaseBuilt) {
      this._buildShowcaseDiorama();
      this._showcaseBuilt = true;
    }

    const t = this._showcaseTime;
    // Animate showcase flags, embers & drifting valley mist
    if (this._showcaseWater) {
      this._showcaseWater.material.normalMap.offset.set(t * 0.025, t * 0.015);
    }
    for (const m of this._showcaseMist || []) {
      m.position.x += dt * m.userData.spd;
      if (m.position.x > 650) m.position.x = -650;
    }
    for (const f of this._showcaseFlags || []) {
      f.rotation.y = Math.sin(t * 4.5 + f.position.x) * 0.35;
    }

    // Majestic slow orbital sweep overlooking the Imperial 3D Fortress & River Valley
    const ang = -0.35 + Math.sin(t * 0.14) * 0.38;
    const rad = 520 + Math.sin(t * 0.22) * 35;
    this.camera3d.position.set(Math.sin(ang) * rad + 40, 290 + Math.sin(t * 0.18) * 18, Math.cos(ang) * rad + 30);
    this.camera3d.lookAt(-20, 20, -10);
    this.sunLight.position.set(360, 420, 260);
    this.sunLight.target.position.set(0, 0, 0);

    this.scene.background.setHex(0x28231d);
    this.scene.fog.color.setHex(0x635542);
    this.scene.fog.density = 0.00055;
    this.sunLight.color.setHex(0xffd08a);
    this.sunLight.intensity = 2.5;

    this.renderer.render(this.scene, this.camera3d);
    this.ctx.clearRect(0, 0, this.overlayCanvas.width, this.overlayCanvas.height);
  }

  _buildShowcaseDiorama() {
    const g = this._showcaseGroup;
    const mapData = generateMapData('twin_bridges');
    const cols = 28, rows = 22;
    const W = cols * TILE_SIZE, H = rows * TILE_SIZE;

    // Ground valley plane
    const geo = new THREE.PlaneGeometry(W, H, 56, 44);
    geo.rotateX(-Math.PI / 2);
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), z = pos.getZ(i);
      const dist = Math.hypot(x, z);
      const river = Math.abs(x - 160 - Math.sin(z * 0.012) * 55) < 58;
      let y = river ? -10 : Math.max(0, (dist - 220) * 0.12) * fbm(x * 0.01, z * 0.01, 3);
      if (dist < 145) y = 10; // raised citadel plateau
      pos.setY(i, y);
    }
    geo.computeVertexNormals();
    const { texture } = createTerrainAlbedoTexture(mapData, 'autumn');
    const ground = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ map: texture, roughness: 0.9, metalness: 0.04 }));
    ground.receiveShadow = true;
    g.add(ground);

    // River water
    const wMat = new THREE.MeshStandardMaterial({
      color: 0x1d5e6b,
      normalMap: this.vaults.waterNormalTex,
      normalScale: new THREE.Vector2(0.7, 0.7),
      roughness: 0.16,
      metalness: 0.45,
      transparent: true,
      opacity: 0.88
    });
    this._showcaseWater = new THREE.Mesh(new THREE.PlaneGeometry(W, H), wMat);
    this._showcaseWater.rotation.x = -Math.PI / 2;
    this._showcaseWater.position.y = -2;
    g.add(this._showcaseWater);

    // Grand Imperial Fortress Citadel in the center!
    this._showcaseFlags = [];
    const hq = buildBuildingMesh({ type: 'hq', w: 3, h: 3, owner: 1 }, 'jade', '#2ca372', this.vaults);
    hq.position.set(-20, 10, -20);
    g.add(hq);
    this._showcaseFlags.push(...(hq.userData.flags || []));

    const bSpecs = [
      { type: 'barracks', w: 2, h: 2, x: -120, z: 50, f: 'jade', c: '#2ca372' },
      { type: 'factory', w: 3, h: 2, x: 70, z: -95, f: 'jade', c: '#2ca372' },
      { type: 'flame_tower', w: 1, h: 1, x: 78, z: 48, f: 'jade', c: '#2ca372' },
      { type: 'flame_tower', w: 1, h: 1, x: 78, z: -38, f: 'jade', c: '#2ca372' },
      { type: 'gate', w: 2, h: 1, x: 85, z: 6, f: 'jade', c: '#2ca372' },
      { type: 'radar', w: 2, h: 2, x: -125, z: -90, f: 'jade', c: '#2ca372' }
    ];
    for (const s of bSpecs) {
      const m = buildBuildingMesh({ type: s.type, w: s.w, h: s.h, owner: 1 }, s.f, s.c, this.vaults);
      m.position.set(s.x, 10, s.z);
      if (s.type === 'gate') m.rotation.y = Math.PI / 2;
      g.add(m);
      this._showcaseFlags.push(...(m.userData.flags || []));
    }

    // Perimeter fortress walls
    for (let i = -3; i <= 3; i++) {
      if (Math.abs(i) <= 1) continue;
      const wMesh = buildBuildingMesh({ type: 'wall', w: 1, h: 1, owner: 1 }, 'jade', '#2ca372', this.vaults);
      wMesh.position.set(92, 10, i * TILE_SIZE);
      g.add(wMesh);
    }

    // Marching hero & regiments approaching bridge!
    const hero = buildUnitMesh({ type: 'hero', isHero: true }, '#d94436', '#ff8a6b', this.vaults);
    hero.position.set(240, 2, 15);
    hero.rotation.y = Math.PI;
    g.add(hero);
    for (let i = 0; i < 4; i++) {
      const sq = buildUnitMesh({ type: i % 2 === 0 ? 'rifle' : 'heavy_tank', isHero: false }, '#d94436', '#ff8a6b', this.vaults);
      sq.position.set(285 + (i % 2) * 45, 2, -45 + i * 38);
      sq.rotation.y = Math.PI;
      g.add(sq);
    }

    // Mountain backdrop crags & mist
    const rockMat = new THREE.MeshStandardMaterial({ color: 0x5c5347, roughness: 0.92, flatShading: true });
    for (let i = 0; i < 24; i++) {
      const ang = (i / 24) * Math.PI * 2;
      const d = 420 + hash2(i, 3) * 160;
      const h = 70 + hash2(i, 7) * 110;
      const r = 45 + hash2(i, 11) * 45;
      const peak = new THREE.Mesh(new THREE.ConeGeometry(r, h, 6), rockMat);
      peak.position.set(Math.cos(ang) * d, h * 0.42, Math.sin(ang) * d);
      g.add(peak);
    }

    this._showcaseMist = [];
    for (let i = 0; i < 10; i++) {
      const sp = new THREE.Mesh(
        new THREE.PlaneGeometry(340, 220),
        new THREE.MeshBasicMaterial({ map: this.vaults.mistTex, transparent: true, opacity: 0.34, depthWrite: false })
      );
      sp.rotation.x = -Math.PI / 2;
      sp.position.set(-500 + i * 120, 68 + (i % 3) * 18, -260 + (i % 4) * 150);
      sp.userData.spd = 8 + (i % 3) * 5;
      g.add(sp);
      this._showcaseMist.push(sp);
    }
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // BUILD FULL 3D BATTLEFIELD MAP (TERRAIN, MOUNTAINS, RIVER, BRIDGES, FORESTS)
  // ═══════════════════════════════════════════════════════════════════════════
  _clearWorld() {
    while (this.worldGroup.children.length > 0) {
      const c = this.worldGroup.children[0];
      this.worldGroup.remove(c);
    }
    while (this.dynamicGroup.children.length > 0) {
      this.dynamicGroup.remove(this.dynamicGroup.children[0]);
    }
    this.buildingMeshes.clear();
    this.unitMeshes.clear();
    this.oreMeshes.clear();
    this.crateMeshes.clear();
    this.fireSprites.clear();
    this.selectRings.clear();
    this.mistClouds = [];
    this.treeData = [];
  }

  _buildBattlefieldWorld(game) {
    this._clearWorld();
    const mapData = game.mapData;
    const cols = mapData.cols;
    const rows = mapData.rows;
    const W = cols * TILE_SIZE;
    const H = rows * TILE_SIZE;
    this.terrainGrid = mapData.grid;
    this.terrainCols = cols;
    this.terrainRows = rows;

    const themeName = mapData.def.theme || 'temperate';
    const atm = THEME_ATMOSPHERE[themeName] || THEME_ATMOSPHERE.temperate;

    this.scene.background.setHex(atm.sky);
    this.scene.fog.color.setHex(atm.fog);
    this.scene.fog.density = 0.00024;
    this.sunLight.color.setHex(atm.sun);
    this.sunLight.intensity = 2.25;
    this.hemiLight.color.setHex(atm.hemiSky);
    this.hemiLight.groundColor.setHex(atm.hemiGround);

    // 1. Displaced Sculpted 3D Terrain Mesh
    const segX = cols * 2;
    const segY = rows * 2;
    const tGeo = new THREE.PlaneGeometry(W, H, segX, segY);
    tGeo.rotateX(-Math.PI / 2);
    tGeo.translate(W * 0.5, 0, H * 0.5);

    const pos = tGeo.attributes.position;
    const sampleElev = (wx, wy) => {
      const fx = wx / TILE_SIZE;
      const fy = wy / TILE_SIZE;
      const tx = Math.max(0, Math.min(cols - 1, Math.floor(fx)));
      const ty = Math.max(0, Math.min(rows - 1, Math.floor(fy)));
      const tileH = (x, y) => {
        const cx = Math.max(0, Math.min(cols - 1, x));
        const cy = Math.max(0, Math.min(rows - 1, y));
        const t = mapData.grid[cy][cx];
        if (t === 3 || t === 4) return -12;
        if (t === 1) return 14;
        if (t === 5) return 22;
        return 0;
      };
      // Smooth 3x3 average for sculpted slopes & riverbanks!
      let sum = 0, wSum = 0;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const wt = (dx === 0 && dy === 0) ? 4 : 1;
          sum += tileH(tx + dx, ty + dy) * wt;
          wSum += wt;
        }
      }
      const base = sum / wSum;
      const organic = (fbm(fx * 0.25, fy * 0.25, 3) - 0.5) * 4.5;
      return base + organic;
    };

    for (let i = 0; i < pos.count; i++) {
      const vx = pos.getX(i);
      const vz = pos.getZ(i);
      pos.setY(i, sampleElev(vx, vz));
    }
    tGeo.computeVertexNormals();

    const baked = createTerrainAlbedoTexture(mapData, themeName);
    this._terrainAlbedo = baked;
    const terrainMat = new THREE.MeshStandardMaterial({
      map: baked.texture,
      bumpMap: baked.texture,
      bumpScale: 2.2,
      roughness: 0.85,
      metalness: 0.05
    });
    const terrainMesh = new THREE.Mesh(tGeo, terrainMat);
    terrainMesh.receiveShadow = true;
    this.worldGroup.add(terrainMesh);

    // Scatter scenic 3D boulders along highland edges & riverbanks for natural realism!
    const boulderGeo = new THREE.DodecahedronGeometry(1, 0);
    const boulderMat = new THREE.MeshStandardMaterial({ color: 0x6d6a62, roughness: 0.92, flatShading: true });
    for (let y = 1; y < rows - 1; y++) {
      for (let x = 1; x < cols - 1; x++) {
        const t = mapData.grid[y][x];
        if (t === 1 || t === 0) {
          const edge = (t === 1 && (mapData.grid[y + 1][x] !== 1 || mapData.grid[y][x + 1] !== 1)) ||
                       (t === 0 && (mapData.grid[y][x + 1] === 3 || mapData.grid[y][x - 1] === 3));
          if (edge && hash2(x * 13, y * 17) > 0.68) {
            const bld = new THREE.Mesh(boulderGeo, boulderMat);
            const sx = 6 + hash2(x, y + 3) * 9;
            const sy = 4 + hash2(x + 5, y) * 6;
            const sz = 6 + hash2(x + 9, y + 2) * 8;
            bld.scale.set(sx, sy, sz);
            const wx = (x + 0.5) * TILE_SIZE + (hash2(x, y) - 0.5) * 24;
            const wz = (y + 0.5) * TILE_SIZE + (hash2(y, x) - 0.5) * 24;
            bld.position.set(wx, this.getTerrainHeight(wx, wz) + sy * 0.35, wz);
            bld.rotation.set(hash2(x, 1), hash2(y, 2), hash2(x, y));
            bld.castShadow = true;
            bld.receiveShadow = true;
            this.worldGroup.add(bld);
          }
        }
      }
    }

    // Outer scenic border skirt so edges never show empty void
    const skirt = new THREE.Mesh(
      new THREE.PlaneGeometry(W + 1800, H + 1800),
      new THREE.MeshStandardMaterial({ color: atm.hemiGround, roughness: 0.96 })
    );
    skirt.rotation.x = -Math.PI / 2;
    skirt.position.set(W * 0.5, -14, H * 0.5);
    this.worldGroup.add(skirt);

    // 2. Animated Realistic River Water Plane
    const waterMat = new THREE.MeshStandardMaterial({
      color: atm.water,
      normalMap: this.vaults.waterNormalTex,
      normalScale: new THREE.Vector2(0.65, 0.65),
      roughness: 0.14,
      metalness: 0.42,
      transparent: true,
      opacity: 0.86
    });
    this.waterMesh = new THREE.Mesh(new THREE.PlaneGeometry(W, H), waterMat);
    this.waterMesh.rotation.x = -Math.PI / 2;
    this.waterMesh.position.set(W * 0.5, -3.5, H * 0.5);
    this.waterMesh.receiveShadow = true;
    this.worldGroup.add(this.waterMesh);

    // 3. Sculpted 3D Mountains & Rocky Crags (t === 5) + Imperial Stone Bridges (t === 4)
    const rockMat = new THREE.MeshStandardMaterial({ color: themeName === 'autumn' ? 0x6b4f42 : 0x5d6163, roughness: 0.9, flatShading: true });
    const peakCapMat = new THREE.MeshStandardMaterial({ color: themeName === 'tundra' ? 0xdde8f0 : 0x7a7d72, roughness: 0.85, flatShading: true });
    const rockGeo = new THREE.ConeGeometry(1, 1, 6);
    const bridgeDeckGeo = new THREE.BoxGeometry(TILE_SIZE + 2, 5, TILE_SIZE + 2);
    const railGeo = new THREE.BoxGeometry(TILE_SIZE + 2, 7, 4);
    const postGeo = new THREE.BoxGeometry(5, 11, 5);

    const treesToPlace = [];

    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < cols; x++) {
        const t = mapData.grid[y][x];
        const wx = (x + 0.5) * TILE_SIZE;
        const wz = (y + 0.5) * TILE_SIZE;

        if (t === 5) {
          // Layered jagged 3D mountain peak cluster!
          const h1 = 56 + hash2(x, y) * 58;
          const r1 = 24 + hash2(x + 3, y) * 14;
          const peak = new THREE.Mesh(rockGeo, rockMat);
          peak.scale.set(r1, h1, r1);
          peak.position.set(wx, h1 * 0.42 + 6, wz);
          peak.rotation.y = hash2(x, y + 7) * Math.PI;
          peak.castShadow = true;
          peak.receiveShadow = true;
          this.worldGroup.add(peak);

          // Secondary shoulder spire
          const h2 = h1 * 0.62;
          const r2 = r1 * 0.72;
          const sub = new THREE.Mesh(rockGeo, peakCapMat);
          sub.scale.set(r2, h2, r2);
          sub.position.set(wx + (hash2(x, y + 19) - 0.5) * 20, h2 * 0.4 + 6, wz + (hash2(x + 11, y) - 0.5) * 20);
          sub.castShadow = true;
          this.worldGroup.add(sub);
        } else if (t === 4) {
          // Imperial 3D Arched Stone Bridge with Vermilion Railings & Golden Lantern Posts!
          const deck = new THREE.Mesh(bridgeDeckGeo, this.vaults.stone);
          deck.position.set(wx, 4.5, wz);
          deck.castShadow = true;
          deck.receiveShadow = true;
          this.worldGroup.add(deck);

          // Bridge support pier down into river
          if ((x + y) % 2 === 0) {
            const pier = new THREE.Mesh(new THREE.BoxGeometry(14, 18, 14), this.vaults.stoneDark);
            pier.position.set(wx, -6, wz);
            this.worldGroup.add(pier);
          }

          // Railings along sides bordering water
          if (y > 0 && mapData.grid[y - 1][x] === 3) {
            const rail = new THREE.Mesh(railGeo, this.vaults.lacquerRed);
            rail.position.set(wx, 9.5, wz - TILE_SIZE * 0.46);
            this.worldGroup.add(rail);
            if (x % 2 === 0) {
              const p = new THREE.Mesh(postGeo, this.vaults.gold);
              p.position.set(wx, 12, wz - TILE_SIZE * 0.46);
              this.worldGroup.add(p);
            }
          }
          if (y < rows - 1 && mapData.grid[y + 1][x] === 3) {
            const rail = new THREE.Mesh(railGeo, this.vaults.lacquerRed);
            rail.position.set(wx, 9.5, wz + TILE_SIZE * 0.46);
            this.worldGroup.add(rail);
            if (x % 2 === 0) {
              const p = new THREE.Mesh(postGeo, this.vaults.gold);
              p.position.set(wx, 12, wz + TILE_SIZE * 0.46);
              this.worldGroup.add(p);
            }
          }
        } else if (t === 2) {
          // Register 3D Pine/Cypress trees for instanced batch rendering
          const count = 2 + Math.floor(hash2(x, y) * 2);
          for (let i = 0; i < count; i++) {
            const ox = (hash2(x * 7 + i, y * 13) - 0.5) * (TILE_SIZE * 0.72);
            const oz = (hash2(x * 11, y * 5 + i) - 0.5) * (TILE_SIZE * 0.72);
            const scale = 0.8 + hash2(x + i, y - i) * 0.65;
            treesToPlace.push({ tx: x, ty: y, x: wx + ox, z: wz + oz, scale, phase: hash2(x, y + i) * 6.28 });
          }
        }
      }
    }

    // 4. Instanced 3D Multi-Tiered Pine & Cypress Forest (Ultra-fast single draw call per tier!)
    this.treeData = treesToPlace;
    const count = treesToPlace.length;
    if (count > 0) {
      const trunkMat = new THREE.MeshStandardMaterial({ color: 0x4d321d, roughness: 0.92 });
      const leafAMat = new THREE.MeshStandardMaterial({ color: atm.treeA, roughness: 0.84, flatShading: true });
      const leafBMat = new THREE.MeshStandardMaterial({ color: atm.treeB, roughness: 0.8, flatShading: true });

      const trunks = new THREE.InstancedMesh(new THREE.CylinderGeometry(1.8, 2.8, 12, 6), trunkMat, count);
      const tier1 = new THREE.InstancedMesh(new THREE.ConeGeometry(12, 20, 7), leafAMat, count);
      const tier2 = new THREE.InstancedMesh(new THREE.ConeGeometry(9, 17, 7), leafBMat, count);
      trunks.castShadow = false;
      tier1.castShadow = true;
      tier1.receiveShadow = true;
      tier2.castShadow = true;

      const dummy = new THREE.Object3D();
      for (let i = 0; i < count; i++) {
        const tr = treesToPlace[i];
        dummy.position.set(tr.x, 6 * tr.scale, tr.z);
        dummy.scale.setScalar(tr.scale);
        dummy.rotation.set(0, tr.phase, 0);
        dummy.updateMatrix();
        trunks.setMatrixAt(i, dummy.matrix);

        dummy.position.set(tr.x, 16 * tr.scale, tr.z);
        dummy.updateMatrix();
        tier1.setMatrixAt(i, dummy.matrix);

        dummy.position.set(tr.x, 26 * tr.scale, tr.z);
        dummy.updateMatrix();
        tier2.setMatrixAt(i, dummy.matrix);
      }
      trunks.instanceMatrix.needsUpdate = true;
      tier1.instanceMatrix.needsUpdate = true;
      tier2.instanceMatrix.needsUpdate = true;
      this.worldGroup.add(trunks, tier1, tier2);
      this.treeInstances = { trunks, tier1, tier2, dummy, burntFlags: new Uint8Array(count) };
    }

    // 5. Drifting 3D Atmospheric Valley Cloud Mist
    for (let i = 0; i < 12; i++) {
      const cloud = new THREE.Mesh(
        new THREE.PlaneGeometry(320 + (i % 3) * 110, 220 + (i % 2) * 80),
        new THREE.MeshBasicMaterial({ map: this.vaults.mistTex, transparent: true, opacity: 0.24, depthWrite: false })
      );
      cloud.rotation.x = -Math.PI / 2;
      cloud.position.set(hash2(i, 41) * W, 115 + (i % 4) * 20, hash2(i, 73) * H);
      cloud.userData = { speed: 12 + (i % 4) * 6 };
      this.worldGroup.add(cloud);
      this.mistClouds.push(cloud);
    }

    // 6. 3D Atmospheric Soft Ink-Cloud Fog of War Overlay Plane (close to ground for zero parallax!)
    this.fogCanvas = document.createElement('canvas');
    this.fogCanvas.width = cols * 4;
    this.fogCanvas.height = rows * 4;
    this.fogCtx = this.fogCanvas.getContext('2d');
    this.fogTex = new THREE.CanvasTexture(this.fogCanvas);
    this.fogTex.minFilter = THREE.LinearFilter;
    this.fogTex.magFilter = THREE.LinearFilter;
    this.fogPlane = new THREE.Mesh(
      new THREE.PlaneGeometry(W, H),
      new THREE.MeshBasicMaterial({ map: this.fogTex, transparent: true, depthWrite: false })
    );
    this.fogPlane.rotation.x = -Math.PI / 2;
    this.fogPlane.position.set(W * 0.5, 28, H * 0.5);
    this.worldGroup.add(this.fogPlane);

    // 7. Build Ore & Crystal 3D Clusters
    this._syncOreMeshes(game);
  }

  _syncOreMeshes(game) {
    const aliveKeys = new Set();
    for (const o of game.ore) {
      const key = `${o.tx}_${o.ty}`;
      if (o.amount <= 0) continue;
      aliveKeys.add(key);
      let mesh = this.oreMeshes.get(key);
      if (!mesh) {
        const g = new THREE.Group();
        const isGem = o.type === 'gem';
        const mat = isGem ? this.vaults.glowCyan : this.vaults.gold;
        const subMat = isGem ? new THREE.MeshStandardMaterial({ color: 0xc26bff, emissive: 0x7b2cff, emissiveIntensity: 0.9, roughness: 0.2 }) : this.vaults.bronze;
        for (let i = 0; i < 4; i++) {
          const ang = (i / 4) * Math.PI * 2 + o.tx;
          const spire = new THREE.Mesh(
            isGem ? new THREE.OctahedronGeometry(7, 0) : new THREE.DodecahedronGeometry(6.5, 0),
            i % 2 === 0 ? mat : subMat
          );
          spire.position.set(Math.cos(ang) * 9, isGem ? 8 : 5, Math.sin(ang) * 9);
          spire.scale.set(1, isGem ? 1.7 : 0.9, 1);
          spire.rotation.set(0.2 * i, ang, 0.15);
          spire.castShadow = true;
          g.add(spire);
        }
        const wx = (o.tx + 0.5) * TILE_SIZE;
        const wz = (o.ty + 0.5) * TILE_SIZE;
        g.position.set(wx, this.getTerrainHeight(wx, wz), wz);
        this.dynamicGroup.add(g);
        this.oreMeshes.set(key, g);
        mesh = g;
      }
      const ratio = Math.max(0.28, o.amount / o.maxAmount);
      mesh.scale.setScalar(ratio);
    }
    for (const [key, m] of this.oreMeshes.entries()) {
      if (!aliveKeys.has(key)) {
        this.dynamicGroup.remove(m);
        this.oreMeshes.delete(key);
      }
    }
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // MAIN FRAME RENDER LOOP
  // ═══════════════════════════════════════════════════════════════════════════
  render(game, uiState) {
    if (!game.terrain || !game.mapData) return;

    this._showcaseGroup.visible = false;
    this.worldGroup.visible = true;
    this.dynamicGroup.visible = true;
    this.fxGroup.visible = true;
    this.tacticalGroup.visible = true;

    const mapKey = `${game.options.mapId}_${game.mapData.cols}_${game.buildings[0]?.id || 0}`;
    if (this._builtMapKey !== mapKey) {
      this._buildBattlefieldWorld(game);
      this._builtMapKey = mapKey;
      this._miniMapId = null;
    }

    // 1. Update 3D Camera
    this._syncCamera(game.camera);

    // 2. Animate Water, Drifting Clouds, Burnt Trees & Fog of War
    if (this.waterMesh) {
      this.waterMesh.material.normalMap.offset.set(game.time * 0.028, game.time * 0.016);
    }
    const W = game.terrain.width;
    for (const c of this.mistClouds) {
      c.position.x += 0.016 * c.userData.speed;
      if (c.position.x > W + 240) c.position.x = -240;
    }
    this._syncBurntTrees(game);
    this._updateFogPlane(game);

    // 3. Sync Ore, Crates, Buildings, Units & Fires
    this._syncOreMeshes(game);
    this._syncCrates(game);
    this._syncBuildings(game);
    this._syncUnits(game);
    this._syncFires(game);

    // 4. Rebuild Per-Frame Dynamic Tactical 3D Visuals (Freeform Dotted March Lines, Clash Rings, Projectiles, Beams, Explosions)
    this._clearTempFX();
    this._renderFreeformMarchLines(game);
    this._renderClashRings(game);
    this._renderProjectiles3D(game);
    this._renderBeams3D(game);
    this._renderParticles3D(game);
    this._renderPlacementGhost3D(game, uiState);

    // 5. Render Three.js WebGL 3D Scene!
    this.renderer.render(this.scene, this.camera3d);

    // 6. Render Crisp Screen-Space 2D Tactical Overlay (Troop Badges, HP/Morale, Floating Texts, Box Select)
    this._render2DOverlay(game, uiState);

    // 7. Render Gold-Framed Tactical Minimap with Live Camera View Frustum
    if (this.miniCtx) this._renderMinimap(game);
  }

  _syncBurntTrees(game) {
    if (!this.treeInstances) return;
    const { trunks, tier1, tier2, dummy, burntFlags } = this.treeInstances;
    let dirty = false;
    for (let i = 0; i < this.treeData.length; i++) {
      if (burntFlags[i]) continue;
      const tr = this.treeData[i];
      if (game.terrain.burnt[tr.ty * this.terrainCols + tr.tx]) {
        burntFlags[i] = 1;
        dummy.position.set(tr.x, -50, tr.z);
        dummy.scale.setScalar(0.01);
        dummy.updateMatrix();
        tier1.setMatrixAt(i, dummy.matrix);
        tier2.setMatrixAt(i, dummy.matrix);
        dummy.position.set(tr.x, 3, tr.z);
        dummy.scale.set(tr.scale * 0.7, tr.scale * 0.45, tr.scale * 0.7);
        dummy.updateMatrix();
        trunks.setMatrixAt(i, dummy.matrix);
        dirty = true;
      }
    }
    if (dirty) {
      trunks.instanceMatrix.needsUpdate = true;
      tier1.instanceMatrix.needsUpdate = true;
      tier2.instanceMatrix.needsUpdate = true;
    }
  }

  _updateFogPlane(game) {
    if (!this.fogPlane) return;
    if (!game.fog.enabled) {
      this.fogPlane.visible = false;
      return;
    }
    this.fogPlane.visible = true;
    const cols = game.fog.cols;
    const rows = game.fog.rows;
    const ctx = this.fogCtx;
    ctx.clearRect(0, 0, cols * 4, rows * 4);
    ctx.filter = 'blur(5px)';
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < cols; x++) {
        const s = game.fog.state[y * cols + x];
        if (s === 2) continue;
        ctx.fillStyle = s === 0 ? 'rgba(15, 20, 22, 0.72)' : 'rgba(18, 22, 24, 0.34)';
        ctx.fillRect(x * 4 - 1, y * 4 - 1, 6, 6);
      }
    }
    ctx.filter = 'none';
    this.fogTex.needsUpdate = true;
  }

  _syncCrates(game) {
    const alive = new Set();
    for (const c of game.crates) {
      if (!game.fog.isVisibleWorld(c.x, c.y)) continue;
      alive.add(c.id);
      let m = this.crateMeshes.get(c.id);
      if (!m) {
        m = new THREE.Group();
        const box = new THREE.Mesh(new THREE.BoxGeometry(18, 16, 18), this.vaults.wood);
        box.position.y = 8;
        box.castShadow = true;
        const rim = new THREE.Mesh(new THREE.BoxGeometry(20, 4, 20), this.vaults.gold);
        rim.position.y = 14;
        const beacon = new THREE.Mesh(new THREE.OctahedronGeometry(5, 0), this.vaults.glowGold);
        beacon.position.y = 24;
        m.add(box, rim, beacon);
        m.userData.beacon = beacon;
        this.dynamicGroup.add(m);
        this.crateMeshes.set(c.id, m);
      }
      const elev = this.getTerrainHeight(c.x, c.y);
      m.position.set(c.x, elev + Math.sin(game.time * 4 + c.id) * 2.5, c.y);
      m.userData.beacon.rotation.y = game.time * 2.5;
    }
    for (const [id, m] of this.crateMeshes.entries()) {
      if (!alive.has(id)) { this.dynamicGroup.remove(m); this.crateMeshes.delete(id); }
    }
  }

  _syncBuildings(game) {
    const alive = new Set();
    for (const b of game.buildings) {
      if (b.hp <= 0) continue;
      if (b.owner === 2 && !game.fog.isVisibleWorld(b.x, b.y)) continue;
      alive.add(b.id);

      let m = this.buildingMeshes.get(b.id);
      const p = game.players[b.owner];
      const fId = p ? p.faction : 'neutral';
      const fColor = p ? p.color : '#8d969e';

      // Rebuild mesh if building changed ownership (e.g., captured Oil Derrick!)
      if (m && m.userData.lastOwner !== b.owner) {
        this.dynamicGroup.remove(m);
        this.buildingMeshes.delete(b.id);
        m = null;
      }

      if (!m) {
        m = buildBuildingMesh(b, fId, fColor, this.vaults);
        const elev = this.getTerrainHeight(b.x, b.y);
        m.position.set(b.x, elev, b.y);
        this.dynamicGroup.add(m);
        this.buildingMeshes.set(b.id, m);
      }

      // Construction rising animation!
      const prog = Math.max(0.18, b.buildProgress);
      m.scale.set(1, prog, 1);

      // Animate turret aiming, sliding gates, flags, flames, spinners
      const ud = m.userData;
      if (ud.turret && b.turretAngle !== undefined) {
        ud.turret.rotation.y = -b.turretAngle;
      }
      if (ud.gateDoor) {
        const targetY = b.gateOpen ? -14 : 12;
        ud.gateDoor.position.y += (targetY - ud.gateDoor.position.y) * 0.2;
      }
      for (const fl of ud.flags || []) {
        fl.rotation.y = Math.sin(game.time * 4.2 + b.id) * 0.28 + game.terrain.windAngle * 0.3;
      }
      for (const fm of ud.flames || []) {
        const s = 0.85 + Math.sin(game.time * 12 + b.id) * 0.22;
        fm.scale.set(3.8 * s, 5.5 * s, 3.8 * s);
      }
      for (const sp of ud.spinners || []) {
        sp.rotation.y += 0.025;
      }

      // Selection ring beneath selected building
      if (game.selectedBuildingId === b.id) {
        const ringRad = Math.max(b.w, b.h) * TILE_SIZE * 0.78;
        this._spawnTempRing(b.x, b.y, ringRad, this.vaults.selectRingTex, 0.88, game.time * 0.5);
      }
    }

    for (const [id, m] of this.buildingMeshes.entries()) {
      if (!alive.has(id)) {
        this.dynamicGroup.remove(m);
        this.buildingMeshes.delete(id);
      }
    }
  }

  _syncUnits(game) {
    const alive = new Set();
    for (const u of game.units) {
      if (u.hp <= 0) continue;
      if (u.owner === 2 && (!game.fog.isVisibleWorld(u.x, u.y) || u.stealthed)) continue;
      alive.add(u.id);

      let m = this.unitMeshes.get(u.id);
      if (!m) {
        const p = game.players[u.owner];
        m = buildUnitMesh(u, p.color, p.accent, this.vaults);
        this.dynamicGroup.add(m);
        this.unitMeshes.set(u.id, m);
      }

      const elev = this.getTerrainHeight(u.x, u.y);
      const isMoving = u.path && u.path.length > 0;
      const marchBob = (isMoving && u.domain === 'ground') ? Math.abs(Math.sin(game.time * 11 + u.id)) * 2.2 : 0;
      m.position.set(u.x, elev + marchBob, u.y);
      m.rotation.y = -u.angle;

      // Stealth translucency in forest
      m.visible = true;

      const ud = m.userData;
      if (ud.turret) {
        ud.turret.rotation.y = -(u.turretAngle - u.angle);
      }
      if (ud.rotor) {
        ud.rotor.rotation.y = game.time * 24;
      }
      if (ud.flag) {
        ud.flag.rotation.y = Math.sin(game.time * 6 + u.id) * 0.35;
      }
      if (ud.aura) {
        ud.aura.rotation.z = game.time * 0.8;
      }
      if (ud.cargo && u.carryCapacity) {
        const ratio = Math.max(0.05, (u.cargo || 0) / u.carryCapacity);
        ud.cargo.scale.y = 7 * ratio;
      }
      if (ud.soldiers && ud.soldiers.length) {
        for (let i = 0; i < ud.soldiers.length; i++) {
          ud.soldiers[i].position.y = isMoving ? Math.abs(Math.sin(game.time * 12 + i * 1.4 + u.id)) * 2.4 : 0;
        }
      }

      // Shield / Iron Curtain bubble
      if (u.shieldTimer > 0 || u.invulnTimer > 0) {
        const bubble = new THREE.Mesh(
          this._fxGeo.unitSphere,
          u.invulnTimer > 0 ? this._fxMat.shieldRed : this._fxMat.shieldBlue
        );
        bubble.scale.setScalar(u.radius * 1.75);
        bubble.position.set(u.x, elev + 14, u.y);
        this._addTempFX(bubble);
      }

      // Glowing golden selection ring beneath selected units
      if (game.selectedUnitIds.has(u.id)) {
        this._spawnTempRing(u.x, u.y, u.radius * 2.9, this.vaults.selectRingTex, 0.92, game.time * 1.2);
      }
    }

    for (const [id, m] of this.unitMeshes.entries()) {
      if (!alive.has(id)) {
        this.dynamicGroup.remove(m);
        this.unitMeshes.delete(id);
      }
    }
  }

  _syncFires(game) {
    const alive = new Set();
    for (const [key, f] of game.terrain.fires.entries()) {
      alive.add(key);
      let sp = this.fireSprites.get(key);
      if (!sp) {
        sp = new THREE.Sprite(new THREE.SpriteMaterial({
          map: this.vaults.fireGlowTex,
          transparent: true,
          blending: THREE.AdditiveBlending,
          depthWrite: false
        }));
        const elev = this.getTerrainHeight(f.x, f.y);
        sp.position.set(f.x, elev + 20, f.y);
        this.dynamicGroup.add(sp);
        this.fireSprites.set(key, sp);
      }
      const flick = 0.85 + Math.sin(game.time * 16 + f.tx * 5 + f.ty) * 0.25;
      const sz = 46 * f.intensity * flick;
      sp.scale.set(sz, sz * 1.3, 1);
    }
    for (const [key, sp] of this.fireSprites.entries()) {
      if (!alive.has(key)) { this.dynamicGroup.remove(sp); this.fireSprites.delete(key); }
    }
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // SIGNATURE FREEFORM DOTTED MARCH PATHS, CLASH RINGS & 3D COMBAT FX
  // ═══════════════════════════════════════════════════════════════════════════
  _clearTempFX() {
    for (const obj of this._fxTempObjects) {
      this.fxGroup.remove(obj);
      if (obj.geometry && obj.userData._disposeGeo) obj.geometry.dispose();
      if (obj.material && obj.userData._disposeMat) obj.material.dispose();
    }
    this._fxTempObjects.length = 0;
  }

  _addTempFX(obj, disposeGeo = false, disposeMat = false) {
    if (disposeGeo) obj.userData._disposeGeo = true;
    if (disposeMat) obj.userData._disposeMat = true;
    this.fxGroup.add(obj);
    this._fxTempObjects.push(obj);
    return obj;
  }

  _spawnTempRing(wx, wy, diameter, tex, opacity = 0.85, rotZ = 0) {
    const elev = this.getTerrainHeight(wx, wy) + 1.8;
    const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, opacity, depthWrite: false });
    const m = new THREE.Mesh(this._fxGeo.unitPlane, mat);
    m.scale.set(diameter, diameter, 1);
    m.rotation.set(-Math.PI / 2, 0, rotZ);
    m.position.set(wx, elev, wy);
    return this._addTempFX(m, false, true);
  }

  _renderFreeformMarchLines(game) {
    // Glowing emerald-green dotted trajectories (like Three Kingdoms: World Conquest!)
    const dotGeo = this._fxGeo.dot;
    const marchMat = this._fxMat.marchDot;
    const attackMat = this._fxMat.attackDot;

    const seenTargets = new Set();

    for (const u of game.units) {
      if (u.owner !== 1 || u.hp <= 0 || u.isHarvester) continue;
      const pts = [];
      let isAttack = false;

      if (u.path && u.path.length > 0) {
        pts.push({ x: u.x, y: u.y });
        for (const wp of u.path) pts.push(wp);
        isAttack = !!u.attackMoveTarget || !!u.targetId;
      } else if (u.targetId) {
        const tgt = game.units.find(x => x.id === u.targetId) || game.buildings.find(x => x.id === u.targetId);
        if (tgt && tgt.hp > 0 && tgt.owner !== 1) {
          pts.push({ x: u.x, y: u.y }, { x: tgt.x, y: tgt.y });
          isAttack = true;
        }
      }

      if (pts.length < 2) continue;
      // Show paths for selected units always, or subtle paths for marching squads
      const isSelected = game.selectedUnitIds.has(u.id);
      if (!isSelected && pts.length > 10) continue;

      const spacing = isSelected ? 22 : 34;
      const animOffset = (game.time * 48) % spacing;
      const mat = isAttack ? attackMat : marchMat;

      let accum = animOffset;
      for (let i = 0; i < pts.length - 1; i++) {
        const a = pts[i], b = pts[i + 1];
        const segLen = Math.hypot(b.x - a.x, b.y - a.y);
        if (segLen < 1) continue;
        while (accum < segLen) {
          const t = accum / segLen;
          const px = a.x + (b.x - a.x) * t;
          const py = a.y + (b.y - a.y) * t;
          const dot = new THREE.Mesh(dotGeo, mat);
          dot.position.set(px, this.getTerrainHeight(px, py) + 6, py);
          this._addTempFX(dot);
          accum += spacing;
        }
        accum -= segLen;
      }

      // Target destination marker ring
      const end = pts[pts.length - 1];
      const key = `${Math.round(end.x / 30)}_${Math.round(end.y / 30)}`;
      if (!seenTargets.has(key)) {
        seenTargets.add(key);
        const pulse = 1 + Math.sin(game.time * 6) * 0.1;
        this._spawnTempRing(end.x, end.y, 44 * pulse, isAttack ? this.vaults.clashRingTex : this.vaults.marchRingTex, isSelected ? 0.92 : 0.55, game.time * 1.4);
      }
    }
  }

  _renderClashRings(game) {
    // Glowing crimson/amber battlefield engagement halo around active skirmishes!
    const clusters = [];
    for (const u of game.units) {
      if (u.hp <= 0 || !u.targetId) continue;
      if (u.owner === 2 && !game.fog.isVisibleWorld(u.x, u.y)) continue;
      const near = clusters.find(c => Math.hypot(c.x - u.x, c.y - u.y) < 120);
      if (!near) clusters.push({ x: u.x, y: u.y });
    }
    for (const c of clusters) {
      const pulse = 1 + Math.sin(game.time * 7 + c.x) * 0.08;
      this._spawnTempRing(c.x, c.y, 92 * pulse, this.vaults.clashRingTex, 0.58, -game.time * 0.9);
    }
  }

  _renderProjectiles3D(game) {
    for (const pr of game.projectiles) {
      const baseElev = this.getTerrainHeight(pr.x, pr.y) + 14;
      const arc = (pr.type === 'artillery' || pr.type === 'flame_rocket')
        ? Math.sin(Math.min(1, pr.progress || 0.5) * Math.PI) * 95
        : (pr.type === 'missile' ? 24 : 10);
      const y = baseElev + arc;

      const mat = pr.type === 'flame' || pr.type === 'flame_rocket' ? this._fxMat.projFlame
        : (pr.type === 'artillery' ? this._fxMat.projArty : (pr.type === 'missile' ? this._fxMat.projMissile : this._fxMat.projBullet));
      const geo = pr.type === 'artillery' ? this._fxGeo.projBig : (pr.type === 'missile' ? this._fxGeo.projMed : this._fxGeo.projSmall);

      const orb = new THREE.Mesh(geo, mat);
      orb.position.set(pr.x, y, pr.y);
      this._addTempFX(orb);

      // Glowing arrow/tracer tail
      if (pr.vx !== undefined && pr.vy !== undefined) {
        const spd = Math.max(1, Math.hypot(pr.vx, pr.vy));
        const len = Math.max(12, spd * 0.065);
        const tailGeo = new THREE.BufferGeometry().setFromPoints([
          new THREE.Vector3(pr.x, y, pr.y),
          new THREE.Vector3(pr.x - (pr.vx / spd) * len, Math.max(4, y - 3), pr.y - (pr.vy / spd) * len)
        ]);
        const tail = new THREE.Line(tailGeo, new THREE.LineBasicMaterial({ color: mat.color, transparent: true, opacity: 0.85 }));
        this._addTempFX(tail, true, true);
      }
    }
  }

  _renderBeams3D(game) {
    for (const bm of game.beams) {
      const y1 = this.getTerrainHeight(bm.x1, bm.y1) + 38;
      const y2 = this.getTerrainHeight(bm.x2, bm.y2) + 16;
      const pts = [];
      if (bm.kind === 'lightning') {
        const segs = 7;
        for (let i = 0; i <= segs; i++) {
          const t = i / segs;
          const jitter = (i === 0 || i === segs) ? 0 : 12;
          pts.push(new THREE.Vector3(
            bm.x1 + (bm.x2 - bm.x1) * t + (Math.random() - 0.5) * jitter,
            y1 + (y2 - y1) * t + (Math.random() - 0.5) * jitter,
            bm.y1 + (bm.y2 - bm.y1) * t + (Math.random() - 0.5) * jitter
          ));
        }
      } else {
        pts.push(new THREE.Vector3(bm.x1, y1, bm.y1), new THREE.Vector3(bm.x2, y2, bm.y2));
      }
      const geo = new THREE.BufferGeometry().setFromPoints(pts);
      const line = new THREE.Line(geo, new THREE.LineBasicMaterial({ color: new THREE.Color(bm.color || '#7ae8ff') }));
      this._addTempFX(line, true, true);
    }
  }

  _renderParticles3D(game) {
    for (const pt of game.particles) {
      const ratio = Math.max(0.05, pt.life / pt.maxLife);
      const elev = this.getTerrainHeight(pt.x, pt.y) + 12 + (1 - ratio) * 28;
      if (pt.kind === 'ring') {
        const r = pt.maxRadius * (1 - ratio);
        const ring = new THREE.Mesh(
          new THREE.RingGeometry(Math.max(2, r - 8), r, 24),
          new THREE.MeshBasicMaterial({ color: new THREE.Color(pt.color || '#ff9f43'), transparent: true, opacity: ratio * 0.85, side: THREE.DoubleSide, depthWrite: false })
        );
        ring.rotation.x = -Math.PI / 2;
        ring.position.set(pt.x, this.getTerrainHeight(pt.x, pt.y) + 4, pt.y);
        this._addTempFX(ring, true, true);
      } else {
        const sp = new THREE.Sprite(new THREE.SpriteMaterial({
          map: this.vaults.fireGlowTex,
          color: new THREE.Color(pt.color || '#ff9d3b'),
          transparent: true,
          opacity: ratio,
          blending: THREE.AdditiveBlending,
          depthWrite: false
        }));
        const sz = (pt.size || 10) * (2.6 - ratio * 0.8);
        sp.position.set(pt.x, elev, pt.y);
        sp.scale.set(sz, sz, 1);
        this._addTempFX(sp, false, true);
      }
    }

    // Tactical Pings
    for (const pg of game.pings) {
      const r = (1 - pg.life / pg.maxLife) * 65 + 12;
      this._spawnTempRing(pg.x, pg.y, r, this.vaults.marchRingTex, pg.life / pg.maxLife, game.time * 2);
    }

    // Radiation Zones
    for (const rz of game.radZones) {
      this._spawnTempRing(rz.x, rz.y, rz.radius * 2, this.vaults.marchRingTex, Math.min(0.42, rz.life * 0.04), game.time * 0.4);
    }
  }

  _renderPlacementGhost3D(game, uiState) {
    // Wall drag line preview
    if (uiState.wallLineTiles && uiState.placingBuilding) {
      for (const wt of uiState.wallLineTiles) {
        const wx = (wt.tx + 0.5) * TILE_SIZE;
        const wz = (wt.ty + 0.5) * TILE_SIZE;
        const valid = game.canPlaceBuilding(1, uiState.placingBuilding, wt.tx, wt.ty).ok;
        const box = new THREE.Mesh(
          this._fxGeo.unitBox,
          valid ? this._fxMat.ghostOk : this._fxMat.ghostBad
        );
        box.scale.set(TILE_SIZE * 0.94, 24, TILE_SIZE * 0.94);
        box.position.set(wx, this.getTerrainHeight(wx, wz) + 12, wz);
        this._addTempFX(box);
      }
      return;
    }

    // Single building ghost + turret range + build radius aura!
    if (uiState.placingBuilding && uiState.ghostTile) {
      const def = BUILDINGS[uiState.placingBuilding];
      const gt = uiState.ghostTile;
      const valid = game.canPlaceBuilding(1, uiState.placingBuilding, gt.tx, gt.ty).ok;
      const wx = (gt.tx + def.w * 0.5) * TILE_SIZE;
      const wz = (gt.ty + def.h * 0.5) * TILE_SIZE;
      const elev = this.getTerrainHeight(wx, wz);

      // Show friendly build-radius zones subtly on terrain
      for (const b of game.buildings) {
        if (b.owner !== 1 || b.hp <= 0) continue;
        const r = ((b.buildRadius || 5) + (b.type === 'hq' ? (b.level - 1) * 1.5 : 0)) * TILE_SIZE;
        const zone = new THREE.Mesh(new THREE.RingGeometry(r - 4, r, 36), this._fxMat.buildZone);
        zone.rotation.x = -Math.PI / 2;
        zone.position.set(b.x, this.getTerrainHeight(b.x, b.y) + 2, b.y);
        this._addTempFX(zone, true);
      }

      // Footprint hologram pad
      const pad = new THREE.Mesh(
        this._fxGeo.unitBox,
        valid ? this._fxMat.ghostOk : this._fxMat.ghostBad
      );
      pad.scale.set(def.w * TILE_SIZE * 0.96, 26, def.h * TILE_SIZE * 0.96);
      pad.position.set(wx, elev + 13, wz);
      this._addTempFX(pad);

      if (def.weapon?.range) {
        const rng = new THREE.Mesh(new THREE.RingGeometry(def.weapon.range - 5, def.weapon.range, 48), this._fxMat.rangeRing);
        rng.rotation.x = -Math.PI / 2;
        rng.position.set(wx, elev + 3, wz);
        this._addTempFX(rng, true);
      }
    }

    // Superweapon / Hero Skill / Tactical Power Targeting Reticle
    if (uiState.targetingPower && uiState.pointerWorld) {
      const pw = uiState.pointerWorld;
      const rad = uiState.targetingPower.radius || 140;
      this._spawnTempRing(pw.x, pw.y, rad * 2, this.vaults.clashRingTex, 0.85, game.time * 1.5);
    }
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // CRISP 2D SCREEN-SPACE TACTICAL OVERLAY (HP/MORALE BARS, FLOATING TEXTS, MARQUEE)
  // ═══════════════════════════════════════════════════════════════════════════
  _render2DOverlay(game, uiState) {
    const ctx = this.ctx;
    ctx.save();
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, this.width, this.height);

    // 1. Building Health / Construction / Level Badges
    for (const b of game.buildings) {
      if (b.hp <= 0) continue;
      if (b.owner === 2 && !game.fog.isVisibleWorld(b.x, b.y)) continue;
      const showBar = (b.hp < b.maxHp) || (b.buildProgress < 1) || (game.selectedBuildingId === b.id) || b.type === 'hq' || b.type === 'oil_derrick';
      if (!showBar) continue;

      const elev = this.getTerrainHeight(b.x, b.y) + (b.type === 'hq' ? 86 : 48);
      const sc = this.worldToScreen(b.x, b.y, game.camera, elev);
      if (!sc.visible || sc.x < -60 || sc.x > this.width + 60 || sc.y < -40 || sc.y > this.height + 40) continue;

      const p = game.players[b.owner];
      const barW = b.type === 'hq' ? 66 : 44;
      const bx = sc.x - barW * 0.5;
      const by = sc.y;

      if (b.type === 'hq' || game.selectedBuildingId === b.id) {
        ctx.font = '700 11px "Noto Sans Thai", sans-serif';
        ctx.textAlign = 'center';
        const label = `${b.name}${b.level > 1 ? ' ' + '★'.repeat(b.level) : ''}`;
        const tw = ctx.measureText(label).width + 14;
        ctx.fillStyle = 'rgba(14, 12, 10, 0.78)';
        ctx.strokeStyle = b.owner === 1 ? 'rgba(214, 173, 88, 0.7)' : 'rgba(217, 68, 54, 0.7)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.roundRect(sc.x - tw * 0.5, by - 20, tw, 16, 4);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#f4e6c8';
        ctx.fillText(label, sc.x, by - 8);
      }

      // HP Bar
      ctx.fillStyle = 'rgba(10, 10, 12, 0.8)';
      ctx.fillRect(bx - 1, by - 1, barW + 2, 7);
      const pct = Math.max(0, b.hp / b.maxHp);
      ctx.fillStyle = b.owner === 1 ? (pct > 0.4 ? '#4ee088' : '#ff6b4a') : (b.owner === 0 ? '#d6ad58' : '#eb4d42');
      ctx.fillRect(bx, by, barW * pct, 5);

      // Build progress bar
      if (b.buildProgress < 1) {
        ctx.fillStyle = '#ffd166';
        ctx.fillRect(bx, by + 6, barW * b.buildProgress, 3);
      }
      if (b.owner === 1 && p?.lowPower && BUILDINGS[b.type]?.needsPower) {
        ctx.font = 'bold 13px sans-serif';
        ctx.fillStyle = '#ff6242';
        ctx.textAlign = 'center';
        ctx.fillText('⚡ ไฟตก!', sc.x, by - 4);
      }
    }

    // 2. Unit Squad Badges (Three Kingdoms style Hero Crowns + Crisp HP/Morale)
    for (const u of game.units) {
      if (u.hp <= 0) continue;
      if (u.owner === 2 && (!game.fog.isVisibleWorld(u.x, u.y) || u.stealthed)) continue;
      const isSel = game.selectedUnitIds.has(u.id);
      if (!isSel && u.hp >= u.maxHp && !u.isHero && (u.vetRank || 0) === 0) continue;

      const elev = this.getTerrainHeight(u.x, u.y) + (u.domain === 'air' ? 68 : (u.isHero ? 58 : 34));
      const sc = this.worldToScreen(u.x, u.y, game.camera, elev);
      if (!sc.visible || sc.x < -50 || sc.x > this.width + 50 || sc.y < -40 || sc.y > this.height + 40) continue;

      const bw = u.isHero ? 56 : 34;
      const bx = sc.x - bw * 0.5;
      const by = sc.y;

      if (u.isHero) {
        const p = game.players[u.owner];
        const heroName = FACTIONS[p.faction]?.hero?.name || 'แม่ทัพ';
        ctx.font = '700 11px "Noto Sans Thai", sans-serif';
        ctx.textAlign = 'center';
        const tw = ctx.measureText('👑 ' + heroName).width + 14;
        ctx.fillStyle = 'rgba(20, 14, 10, 0.85)';
        ctx.strokeStyle = '#f4d78d';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.roundRect(sc.x - tw * 0.5, by - 21, tw, 17, 4);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#f9e3a8';
        ctx.fillText('👑 ' + heroName, sc.x, by - 8);
      }

      ctx.fillStyle = 'rgba(10, 10, 12, 0.8)';
      ctx.fillRect(bx - 1, by - 1, bw + 2, 6);
      const pct = Math.max(0, u.hp / u.maxHp);
      ctx.fillStyle = u.owner === 1 ? (pct > 0.35 ? '#49e083' : '#ff6b4a') : '#ef4c42';
      ctx.fillRect(bx, by, bw * pct, 4);

      if (u.morale < 60) {
        ctx.fillStyle = '#f4c44e';
        ctx.fillRect(bx, by + 5, bw * Math.max(0, u.morale / 100), 2);
      }
      if ((u.vetRank || 0) > 0) {
        ctx.fillStyle = '#ffd166';
        ctx.font = 'bold 10px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('★'.repeat(u.vetRank), sc.x, by - 3);
      }
    }

    // 3. Floating Combat & Economy Texts
    ctx.textAlign = 'center';
    for (const ft of game.floatingTexts) {
      const sc = this.worldToScreen(ft.x, ft.y, game.camera, this.getTerrainHeight(ft.x, ft.y) + 38);
      if (!sc.visible) continue;
      ctx.globalAlpha = Math.max(0, Math.min(1, ft.life / ft.maxLife));
      ctx.font = '700 13px "Noto Sans Thai", sans-serif';
      ctx.fillStyle = '#090909';
      ctx.fillText(ft.text, sc.x + 1, sc.y + 1);
      ctx.fillStyle = ft.color || '#f4d78d';
      ctx.fillText(ft.text, sc.x, sc.y);
    }
    ctx.globalAlpha = 1;

    // 4. Screen-space Selection Box Marquee
    if (uiState.boxSelect) {
      const b = uiState.boxSelect;
      const x = Math.min(b.x1, b.x2);
      const y = Math.min(b.y1, b.y2);
      const w = Math.abs(b.x2 - b.x1);
      const h = Math.abs(b.y2 - b.y1);
      ctx.fillStyle = 'rgba(214, 173, 88, 0.16)';
      ctx.strokeStyle = '#f4d78d';
      ctx.lineWidth = 2;
      ctx.fillRect(x, y, w, h);
      ctx.strokeRect(x, y, w, h);
    }

    ctx.restore();
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // GOLD-FRAMED TACTICAL MINIMAP WITH LIVE 3D CAMERA FRUSTUM TRAPEZOID
  // ═══════════════════════════════════════════════════════════════════════════
  _renderMinimap(game) {
    const mc = this.miniCanvas;
    const mctx = this.miniCtx;
    const mw = mc.width, mh = mc.height;

    if (this._miniMapId !== game.options.mapId || !this._miniTerrainCache) {
      this._miniMapId = game.options.mapId;
      const off = document.createElement('canvas');
      off.width = mw;
      off.height = mh;
      const octx = off.getContext('2d');
      if (this._terrainAlbedo?.canvas) {
        octx.drawImage(this._terrainAlbedo.canvas, 0, 0, mw, mh);
      } else {
        octx.drawImage(game.terrain.canvas, 0, 0, mw, mh);
      }
      this._miniTerrainCache = off;
    }

    mctx.clearRect(0, 0, mw, mh);
    mctx.drawImage(this._miniTerrainCache, 0, 0);

    const sx = mw / game.terrain.width;
    const sy = mh / game.terrain.height;

    // Ore
    for (const o of game.ore) {
      if (o.amount <= 0) continue;
      mctx.fillStyle = o.type === 'gem' ? '#5ef2ff' : '#f4c95d';
      mctx.fillRect(o.tx * TILE_SIZE * sx, o.ty * TILE_SIZE * sy, 3, 3);
    }

    // Buildings
    for (const b of game.buildings) {
      if (b.hp <= 0) continue;
      if (b.owner === 2 && !game.fog.isVisibleWorld(b.x, b.y)) continue;
      mctx.fillStyle = b.owner === 1 ? '#49e083' : (b.owner === 0 ? '#f4d78d' : '#ff4d42');
      mctx.fillRect(b.tx * TILE_SIZE * sx, b.ty * TILE_SIZE * sy, Math.max(3, b.w * TILE_SIZE * sx), Math.max(3, b.h * TILE_SIZE * sy));
    }

    // Units
    for (const u of game.units) {
      if (u.hp <= 0) continue;
      if (u.owner === 2 && (!game.fog.isVisibleWorld(u.x, u.y) || u.stealthed)) continue;
      mctx.fillStyle = u.isHero ? '#ffe382' : (u.owner === 1 ? '#70ffaa' : '#ff5544');
      const sz = u.isHero ? 4.5 : 2.5;
      mctx.fillRect(u.x * sx - sz * 0.5, u.y * sy - sz * 0.5, sz, sz);
    }

    // Fog overlay on minimap
    if (game.fog.enabled) {
      const cw = mw / game.fog.cols;
      const ch = mh / game.fog.rows;
      for (let y = 0; y < game.fog.rows; y++) {
        for (let x = 0; x < game.fog.cols; x++) {
          const s = game.fog.state[y * game.fog.cols + x];
          if (s === 0) { mctx.fillStyle = 'rgba(10,12,15,0.82)'; mctx.fillRect(x * cw, y * ch, cw + 0.5, ch + 0.5); }
          else if (s === 1) { mctx.fillStyle = 'rgba(10,12,15,0.42)'; mctx.fillRect(x * cw, y * ch, cw + 0.5, ch + 0.5); }
        }
      }
    }

    // True 3D Camera Frustum Trapezoid projected onto Minimap!
    const corners = [
      this.screenToWorld(0, 0, game.camera),
      this.screenToWorld(this.width, 0, game.camera),
      this.screenToWorld(this.width, this.height, game.camera),
      this.screenToWorld(0, this.height, game.camera)
    ];
    mctx.strokeStyle = '#f4d78d';
    mctx.lineWidth = 1.6;
    mctx.beginPath();
    mctx.moveTo(corners[0].x * sx, corners[0].y * sy);
    for (let i = 1; i < 4; i++) mctx.lineTo(corners[i].x * sx, corners[i].y * sy);
    mctx.closePath();
    mctx.stroke();
  }
}
