// Photorealistic AAA 2.5D/3D Isometric Sprite & Asset Engine
// Mounts studio-rendered transparent WebP assets inside Three.js with realistic shadows,
// multi-soldier/cavalry squad formations, directional facing, stride/gallop animation & terrain-matched lighting!
import * as THREE from '../../vendor/three/three.module.min.js';
import { TILE_SIZE } from '../config/catalog.js';

const SPRITE_BASE = 'assets/sprites/';
const TERRAIN_BASE = 'assets/terrain/';

// Exact mapping from building type (+ optional faction for HQ) -> photorealistic sprite filename
export function getBuildingSpriteKey(type, factionId = 'siam') {
  if (type === 'hq') {
    const valid = ['siam', 'jade', 'solar', 'crimson', 'shogun', 'sultan'];
    const f = valid.includes(factionId) ? factionId : 'siam';
    return `bld_hq_${f}`;
  }
  const map = {
    power: 'bld_power',
    reactor: 'bld_reactor',
    refinery: 'bld_refinery',
    barracks: 'bld_barracks',
    factory: 'bld_factory',
    radar: 'bld_radar',
    helipad: 'bld_helipad',
    tech_center: 'bld_tech_center',
    superweapon: 'bld_superweapon',
    oil_derrick: 'bld_oil_derrick',
    wall: 'bld_wall',
    gate: 'bld_gate',
    pillbox: 'bld_pillbox',
    sam_turret: 'bld_sam_turret',
    howitzer: 'bld_howitzer',
    prism_tower: 'bld_prism_tower',
    tesla_coil: 'bld_tesla_coil',
    flame_tower: 'bld_flame_tower',
    naga_cannon: 'bld_naga_cannon',
    shogun_tower: 'bld_shogun_tower',
    siphon_tower: 'bld_siphon_tower'
  };
  return map[type] || 'bld_barracks';
}

export function getUnitSpriteKey(type, factionId = 'siam', isHero = false) {
  if (type === 'hero' || isHero) {
    if (factionId === 'siam') return 'unit_war_elephant';
    if (factionId === 'shogun') return 'unit_samurai_cavalry';
    if (factionId === 'sultan') return 'unit_mamluk_cavalry';
    return 'unit_hero_horse';
  }
  const map = {
    rifle: 'unit_rifle',
    rocket: 'unit_rocket',
    engineer: 'unit_engineer',
    commando: 'unit_commando',
    cavalry: 'unit_cavalry',
    scout: 'unit_scout',
    harvester: 'unit_harvester',
    tank: 'unit_tank',
    heavy_tank: 'unit_heavy_tank',
    artillery: 'unit_artillery',
    chopper: 'unit_chopper',
    war_elephant: 'unit_war_elephant',
    prism_tank: 'unit_prism_tank',
    apocalypse_tank: 'unit_apocalypse_tank',
    zhuge_rocket: 'unit_zhuge_rocket',
    samurai_cavalry: 'unit_samurai_cavalry',
    mamluk_cavalry: 'unit_mamluk_cavalry'
  };
  return map[type] || 'unit_rifle';
}

export function getBuildingIconUrl(type, factionId = 'siam') {
  return `${SPRITE_BASE}${getBuildingSpriteKey(type, factionId)}.webp`;
}

export function getUnitIconUrl(type, factionId = 'siam', isHero = false) {
  return `${SPRITE_BASE}${getUnitSpriteKey(type, factionId, isHero)}.webp`;
}

export function getTerrainTextureUrl(name) {
  return `${TERRAIN_BASE}${name}.webp`;
}

// Building display height & footprint tuning (world units, TILE_SIZE = 44)
const BUILDING_SCALE = {
  hq:            { w: 162, h: 162, yOff: -6, shadow: 1.15 },
  superweapon:   { w: 152, h: 152, yOff: -5, shadow: 1.12 },
  factory:       { w: 146, h: 122, yOff: -4, shadow: 1.12 },
  refinery:      { w: 144, h: 124, yOff: -4, shadow: 1.10 },
  tech_center:   { w: 142, h: 132, yOff: -4, shadow: 1.10 },
  barracks:      { w: 108, h: 104, yOff: -4, shadow: 1.08 },
  power:         { w: 104, h: 108, yOff: -4, shadow: 1.05 },
  reactor:       { w: 108, h: 112, yOff: -4, shadow: 1.08 },
  radar:         { w: 100, h: 118, yOff: -4, shadow: 1.02 },
  helipad:       { w: 108, h: 92,  yOff: -3, shadow: 1.06 },
  oil_derrick:   { w: 102, h: 132, yOff: -4, shadow: 1.02 },
  howitzer:      { w: 102, h: 96,  yOff: -3, shadow: 1.05 },
  gate:          { w: 98,  h: 74,  yOff: -3, shadow: 1.05 },
  wall:          { w: 54,  h: 48,  yOff: -2, shadow: 0.96 },
  pillbox:       { w: 56,  h: 52,  yOff: -2, shadow: 0.98 },
  sam_turret:    { w: 58,  h: 60,  yOff: -2, shadow: 0.98 },
  prism_tower:   { w: 62,  h: 92,  yOff: -2, shadow: 0.95 },
  tesla_coil:    { w: 64,  h: 92,  yOff: -2, shadow: 0.95 },
  flame_tower:   { w: 64,  h: 92,  yOff: -2, shadow: 0.95 },
  naga_cannon:   { w: 64,  h: 74,  yOff: -2, shadow: 0.98 },
  shogun_tower:  { w: 64,  h: 88,  yOff: -2, shadow: 0.95 },
  siphon_tower:  { w: 62,  h: 90,  yOff: -2, shadow: 0.95 }
};

// Unit squad configurations (real individual people, horses, elephants & war machines!)
const UNIT_CONFIG = {
  rifle: {
    mode: 'infantry',
    w: 24, h: 28,
    members: [
      { x: 0, z: -10, s: 1.0 },
      { x: -12, z: 2, s: 0.97 },
      { x: 12, z: 2, s: 0.98 },
      { x: 0, z: 11, s: 0.96 }
    ]
  },
  rocket: {
    mode: 'infantry',
    w: 26, h: 30,
    members: [
      { x: -10, z: -6, s: 1.0 },
      { x: 10, z: -4, s: 0.98 },
      { x: 0, z: 9, s: 1.0 }
    ]
  },
  commando: {
    mode: 'infantry',
    w: 28, h: 32,
    members: [
      { x: -9, z: -4, s: 1.02 },
      { x: 9, z: 5, s: 0.98 }
    ]
  },
  engineer: {
    mode: 'infantry',
    w: 27, h: 30,
    members: [
      { x: -7, z: -3, s: 1.0 },
      { x: 8, z: 5, s: 0.96 }
    ]
  },
  cavalry: {
    mode: 'cavalry',
    w: 42, h: 42,
    members: [
      { x: 0, z: -13, s: 1.04 },
      { x: -16, z: 9, s: 0.97 },
      { x: 16, z: 9, s: 0.98 }
    ]
  },
  scout: {
    mode: 'cavalry',
    w: 40, h: 40,
    members: [
      { x: 0, z: -12, s: 1.02 },
      { x: -15, z: 8, s: 0.96 },
      { x: 15, z: 8, s: 0.97 }
    ]
  },
  samurai_cavalry: {
    mode: 'cavalry',
    w: 44, h: 44,
    members: [
      { x: 0, z: -14, s: 1.05 },
      { x: -17, z: 10, s: 0.98 },
      { x: 17, z: 10, s: 0.98 }
    ]
  },
  mamluk_cavalry: {
    mode: 'cavalry',
    w: 43, h: 43,
    members: [
      { x: 0, z: -13, s: 1.05 },
      { x: -16, z: 9, s: 0.98 },
      { x: 16, z: 9, s: 0.98 }
    ]
  },
  war_elephant: {
    mode: 'elephant',
    w: 76, h: 76,
    members: [{ x: 0, z: 0, s: 1.0 }]
  },
  hero_elephant: {
    mode: 'elephant',
    w: 88, h: 88,
    members: [{ x: 0, z: 0, s: 1.0 }]
  },
  hero_horse: {
    mode: 'hero',
    w: 64, h: 64,
    members: [{ x: 0, z: 0, s: 1.0 }]
  },
  harvester: {
    mode: 'vehicle',
    w: 58, h: 52,
    members: [{ x: 0, z: 0, s: 1.0 }]
  },
  tank: {
    mode: 'vehicle',
    w: 54, h: 48,
    members: [{ x: 0, z: 0, s: 1.0 }]
  },
  heavy_tank: {
    mode: 'vehicle',
    w: 64, h: 56,
    members: [{ x: 0, z: 0, s: 1.0 }]
  },
  artillery: {
    mode: 'vehicle',
    w: 58, h: 54,
    members: [{ x: 0, z: 0, s: 1.0 }]
  },
  prism_tank: {
    mode: 'vehicle',
    w: 58, h: 54,
    members: [{ x: 0, z: 0, s: 1.0 }]
  },
  apocalypse_tank: {
    mode: 'vehicle',
    w: 72, h: 64,
    members: [{ x: 0, z: 0, s: 1.0 }]
  },
  zhuge_rocket: {
    mode: 'vehicle',
    w: 60, h: 56,
    members: [{ x: 0, z: 0, s: 1.0 }]
  },
  chopper: {
    mode: 'air',
    w: 68, h: 54,
    altitude: 56,
    members: [{ x: 0, z: 0, s: 1.0 }]
  }
};

function makeSoftShadowTexture() {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(64, 64, 4, 64, 64, 60);
  g.addColorStop(0.0, 'rgba(8, 12, 8, 0.54)');
  g.addColorStop(0.45, 'rgba(8, 12, 8, 0.34)');
  g.addColorStop(0.78, 'rgba(8, 12, 8, 0.12)');
  g.addColorStop(1.0, 'rgba(8, 12, 8, 0.0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeTeamBaseRingTexture(hexColor) {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, 128, 128);
  const g = ctx.createRadialGradient(64, 64, 34, 64, 64, 60);
  g.addColorStop(0.0, 'rgba(0,0,0,0)');
  g.addColorStop(0.68, hexColor + '22');
  g.addColorStop(0.86, hexColor + 'b0');
  g.addColorStop(1.0, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(64, 64, 60, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = hexColor;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(64, 64, 52, 0, Math.PI * 2);
  ctx.stroke();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeRotorBlurTexture() {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d');
  ctx.translate(64, 64);
  for (let i = 0; i < 4; i++) {
    ctx.rotate(Math.PI / 2);
    const g = ctx.createLinearGradient(0, 0, 56, 0);
    g.addColorStop(0, 'rgba(30,36,42,0.45)');
    g.addColorStop(0.7, 'rgba(200,215,225,0.22)');
    g.addColorStop(1, 'rgba(200,215,225,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.arc(0, 0, 58, -0.22, 0.22);
    ctx.closePath();
    ctx.fill();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export class SpriteVault {
  constructor() {
    this.loader = new THREE.TextureLoader();
    this.textures = new Map();
    this.materials = new Map();
    this.teamRings = new Map();
    this.shadowTex = makeSoftShadowTexture();
    this.shadowMat = new THREE.MeshBasicMaterial({
      map: this.shadowTex,
      transparent: true,
      depthWrite: false,
      opacity: 0.92
    });
    this.rotorTex = makeRotorBlurTexture();
    this.rotorMat = new THREE.MeshBasicMaterial({
      map: this.rotorTex,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide
    });
    this.planeGeo = new THREE.PlaneGeometry(1, 1);
    this.planeGeo.translate(0, 0.5, 0); // Anchor cleanly at bottom center (feet/foundation)!
    this.flatGeo = new THREE.PlaneGeometry(1, 1);
    this.flatGeo.rotateX(-Math.PI / 2);
  }

  getTexture(key) {
    if (this.textures.has(key)) return this.textures.get(key);
    const url = `${SPRITE_BASE}${key}.webp`;
    const tex = this.loader.load(url, (loaded) => {
      loaded.needsUpdate = true;
    });
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 8;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.magFilter = THREE.LinearFilter;
    this.textures.set(key, tex);
    return tex;
  }

  // Create a per-instance cloneable MeshBasicMaterial (pre-lit studio photography looks best without double-darkening!)
  createSpriteMaterial(key, tintHex = 0xffffff, alphaTest = 0.08) {
    const tex = this.getTexture(key);
    return new THREE.MeshBasicMaterial({
      map: tex,
      color: new THREE.Color(tintHex),
      transparent: true,
      alphaTest,
      side: THREE.DoubleSide,
      depthWrite: true
    });
  }

  getSharedMaterial(key, tintHex = 0xffffff) {
    const mk = `${key}_${tintHex}`;
    if (!this.materials.has(mk)) {
      this.materials.set(mk, this.createSpriteMaterial(key, tintHex, 0.14));
    }
    return this.materials.get(mk);
  }

  getTeamRingMat(hexColor) {
    if (!this.teamRings.has(hexColor)) {
      this.teamRings.set(hexColor, new THREE.MeshBasicMaterial({
        map: makeTeamBaseRingTexture(hexColor),
        transparent: true,
        opacity: 0.48,
        depthWrite: false
      }));
    }
    return this.teamRings.get(hexColor);
  }

  preloadAll() {
    const keys = [
      'bld_hq_siam', 'bld_hq_jade', 'bld_hq_solar', 'bld_hq_crimson', 'bld_hq_shogun', 'bld_hq_sultan',
      'bld_power', 'bld_reactor', 'bld_refinery', 'bld_barracks', 'bld_factory',
      'bld_radar', 'bld_helipad', 'bld_tech_center', 'bld_superweapon', 'bld_oil_derrick',
      'bld_wall', 'bld_gate', 'bld_pillbox', 'bld_sam_turret', 'bld_howitzer',
      'bld_prism_tower', 'bld_tesla_coil', 'bld_flame_tower', 'bld_naga_cannon', 'bld_shogun_tower', 'bld_siphon_tower',
      'unit_rifle', 'unit_rocket', 'unit_engineer', 'unit_commando', 'unit_cavalry', 'unit_scout',
      'unit_harvester', 'unit_tank', 'unit_heavy_tank', 'unit_artillery', 'unit_chopper',
      'unit_war_elephant', 'unit_prism_tank', 'unit_apocalypse_tank', 'unit_zhuge_rocket',
      'unit_samurai_cavalry', 'unit_mamluk_cavalry', 'unit_hero_horse',
      'env_tree_oak', 'env_tree_pine', 'env_tree_sakura', 'env_tree_autumn',
      'env_ore_gold', 'env_ore_crystal', 'env_rock'
    ];
    for (const k of keys) this.getTexture(k);
  }
}

// Orient a grounded 2.5D isometric billboard cleanly toward the active camera!
export function orientBillboard(mesh, yawAngle, pitchAngle, tiltFactor = 0.28) {
  mesh.rotation.order = 'YXZ';
  mesh.rotation.y = yawAngle;
  mesh.rotation.x = -pitchAngle * tiltFactor;
}

// ═══════════════════════════════════════════════════════════════════════════
// PHOTOREALISTIC BUILDING BUILDER
// ═══════════════════════════════════════════════════════════════════════════
export function buildRealisticBuilding(b, factionId, factionColor, spriteVault, matVault) {
  const root = new THREE.Group();
  const key = getBuildingSpriteKey(b.type, factionId);
  const spec = BUILDING_SCALE[b.type] || { w: 100, h: 100, yOff: -3, shadow: 1.05 };
  const footW = (b.w || 2) * TILE_SIZE;
  const footH = (b.h || 2) * TILE_SIZE;

  // 1. Soft Ambient-Occlusion Ground Contact Shadow (grounded flat on terrain)
  const sh = new THREE.Mesh(spriteVault.flatGeo, spriteVault.shadowMat);
  sh.scale.set(footW * spec.shadow * 1.15, 1, footH * spec.shadow * 1.15);
  sh.position.set(4, 0.9, 5);
  root.add(sh);

  // 2. Subtle Faction Ownership Ring for clear friend-or-foe readability (skip tiny walls)
  if (!b.isWall && b.owner > 0) {
    const teamRing = new THREE.Mesh(spriteVault.flatGeo, spriteVault.getTeamRingMat(factionColor));
    const diam = Math.max(footW, footH) * 1.08;
    teamRing.scale.set(diam, 1, diam);
    teamRing.position.set(0, 1.2, 0);
    root.add(teamRing);
  }

  // 3. High-Resolution Photorealistic 3D Isometric Building Render
  const mat = spriteVault.createSpriteMaterial(key, 0xffffff, 0.08);
  const card = new THREE.Mesh(spriteVault.planeGeo, mat);
  card.scale.set(spec.w, spec.h, 1);
  card.position.set(0, spec.yOff || 0, 0);
  root.add(card);

  // 4. Clean studio silhouette (no blocky geometric flags; photorealistic banners are baked into art + ground ring shows team!)
  const flags = [];

  root.userData = {
    isRealisticSprite: true,
    lastOwner: b.owner,
    card,
    cardMat: mat,
    baseScaleX: spec.w,
    baseScaleY: spec.h,
    flags,
    flames: [],
    spinners: [],
    recoil: 0
  };
  return root;
}

// ═══════════════════════════════════════════════════════════════════════════
// PHOTOREALISTIC UNIT & SQUAD BUILDER (INDIVIDUAL PEOPLE, HORSES, ELEPHANT!)
// ═══════════════════════════════════════════════════════════════════════════
export function buildRealisticUnit(u, factionId, factionColor, accentColor, spriteVault, matVault) {
  const root = new THREE.Group();
  const isHero = !!u.isHero || u.type === 'hero';
  const spriteKey = getUnitSpriteKey(u.type, factionId, isHero);

  let cfgKey = u.type;
  if (isHero) {
    cfgKey = factionId === 'siam' ? 'hero_elephant' : 'hero_horse';
  }
  const cfg = UNIT_CONFIG[cfgKey] || UNIT_CONFIG.rifle;

  // 1. Subtle Team Ground Ring (clear friend/enemy affiliation in combat)
  const ringDiam = cfg.mode === 'elephant' ? 68
    : (cfg.mode === 'hero' ? 54
      : (cfg.mode === 'cavalry' ? 56
        : (cfg.mode === 'infantry' ? 40 : 52)));
  const teamRing = new THREE.Mesh(spriteVault.flatGeo, spriteVault.getTeamRingMat(factionColor));
  teamRing.scale.set(ringDiam, 1, ringDiam);
  teamRing.position.set(0, 1.1, 0);
  root.add(teamRing);

  // 2. Hero Commander Golden Sunlit Aura Ring
  let aura = null;
  if (isHero) {
    aura = new THREE.Mesh(
      spriteVault.flatGeo,
      new THREE.MeshBasicMaterial({ map: matVault.selectRingTex, transparent: true, opacity: 0.78, depthWrite: false })
    );
    const ad = factionId === 'siam' ? 90 : 72;
    aura.scale.set(ad, 1, ad);
    aura.position.set(0, 1.5, 0);
    root.add(aura);
  }

  // 3. Individual Photorealistic Figures / Horses / War Machines!
  const members = [];
  const baseMat = spriteVault.createSpriteMaterial(spriteKey, 0xffffff, 0.08);
  const alt = cfg.altitude || 0;

  for (let i = 0; i < cfg.members.length; i++) {
    const m = cfg.members[i];
    const holder = new THREE.Group();
    holder.position.set(m.x, 0, m.z);

    // Individual grounded shadow under EACH soldier / EACH horse / EACH elephant!
    const sh = new THREE.Mesh(spriteVault.flatGeo, spriteVault.shadowMat);
    const shW = cfg.w * m.s * (cfg.mode === 'air' ? 0.72 : 0.85);
    const shD = cfg.w * m.s * (cfg.mode === 'infantry' ? 0.52 : 0.62);
    sh.scale.set(shW, 1, shD);
    sh.position.set(2, 0.95, 3);
    holder.add(sh);

    const card = new THREE.Mesh(spriteVault.planeGeo, baseMat);
    const cw = cfg.w * m.s;
    const ch = cfg.h * m.s;
    card.scale.set(cw, ch, 1);
    card.position.set(0, alt - 1.5, 0);
    holder.add(card);

    // Animated spinning rotor blur halo on top of helicopters!
    let rotor = null;
    if (cfg.mode === 'air') {
      rotor = new THREE.Mesh(spriteVault.flatGeo, spriteVault.rotorMat);
      rotor.scale.set(58, 1, 58);
      rotor.position.set(0, alt + ch * 0.78, 0);
      holder.add(rotor);
    }

    root.add(holder);
    members.push({
      holder,
      card,
      shadow: sh,
      rotor,
      baseW: cw,
      baseH: ch,
      alt,
      phase: i * 1.45 + (m.x * 0.07)
    });
  }

  // 4. Keep units pure photorealistic (no boxy geometric poles; subtle ground team ring + crisp HUD badges indicate affiliation)
  let flag = null;

  root.userData = {
    isRealisticSprite: true,
    mode: cfg.mode,
    members,
    cardMat: baseMat,
    aura,
    flag,
    facingSign: 1,
    lastFireCd: 0,
    recoil: 0
  };
  return root;
}

// ═══════════════════════════════════════════════════════════════════════════
// PHOTOREALISTIC ENVIRONMENT PROPS (TREES, GOLD ORE, CRYSTALS, ROCKS)
// ═══════════════════════════════════════════════════════════════════════════
export function buildRealisticProp(key, width, height, spriteVault, shadowScale = 0.85, tintHex = 0xffffff) {
  const g = new THREE.Group();
  const sh = new THREE.Mesh(spriteVault.flatGeo, spriteVault.shadowMat);
  sh.scale.set(width * shadowScale, 1, width * shadowScale * 0.68);
  sh.position.set(3, 0.9, 4);
  g.add(sh);

  const mat = spriteVault.getSharedMaterial(key, tintHex);
  const card = new THREE.Mesh(spriteVault.planeGeo, mat);
  card.scale.set(width, height, 1);
  card.position.set(0, -2, 0);
  g.add(card);

  g.userData = { isRealisticSprite: true, card, baseW: width, baseH: height };
  return g;
}
