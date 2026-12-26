// AAA Sculpted 3D Models:
// 1. Articulated Individual 3D Human Soldiers (legs, arms, skin face, civ helmets, shields, weapons, capes)
// 2. Sculpted Realistic 3D Warhorses (anatomical barrel/neck/head/ears/mane/tail + 4 articulated galloping legs + riders)
// 3. Sculpted 3D Royal Siamese War Elephants (tusks, flapping ears, trunk, 4 stomping legs, golden howdah & royal rider)
// 4. 6 Completely Distinct World Civilization Architectural Styles (China, Siam/Ayutthaya, Rome, Gothic Europe, Japan, Arabia)
import * as THREE from '../../vendor/three/three.module.min.js';
import { TILE_SIZE } from '../config/catalog.js';
import { FACTIONS } from '../config/factions.js';

// ── Lathe Geometries for Authentic World Civilization Domes & Spires ─────────
function createOnionDomeGeo() {
  const pts = [
    new THREE.Vector2(0.01, 1.0),
    new THREE.Vector2(0.08, 0.86),
    new THREE.Vector2(0.32, 0.66),
    new THREE.Vector2(0.54, 0.44),
    new THREE.Vector2(0.58, 0.24),
    new THREE.Vector2(0.46, 0.04),
    new THREE.Vector2(0.44, 0.0)
  ];
  return new THREE.LatheGeometry(pts, 18);
}

function createRomanDomeGeo() {
  const pts = [];
  for (let i = 0; i <= 12; i++) {
    const a = (i / 12) * Math.PI * 0.5;
    pts.push(new THREE.Vector2(Math.sin(a) * 0.52, Math.cos(a) * 0.52));
  }
  return new THREE.LatheGeometry(pts, 20);
}

function createThaiPrangGeo() {
  // Authentic Ayutthaya corncob Prang & Chedi lotus spire silhouette!
  const pts = [
    new THREE.Vector2(0.005, 1.0),
    new THREE.Vector2(0.045, 0.82),
    new THREE.Vector2(0.11, 0.68),
    new THREE.Vector2(0.19, 0.58),
    new THREE.Vector2(0.17, 0.50),
    new THREE.Vector2(0.28, 0.42),
    new THREE.Vector2(0.26, 0.34),
    new THREE.Vector2(0.38, 0.24),
    new THREE.Vector2(0.36, 0.16),
    new THREE.Vector2(0.48, 0.08),
    new THREE.Vector2(0.52, 0.0)
  ];
  return new THREE.LatheGeometry(pts, 12);
}

function createHorseSaddleCaparisonGeo() {
  const geo = new THREE.CylinderGeometry(0.5, 0.58, 1, 12, 1, true, -Math.PI * 0.42, Math.PI * 0.84);
  return geo;
}

// Shared high-detail cached geometries (blazing 60 FPS with 150+ articulated units!)
const GEO = {
  box: new THREE.BoxGeometry(1, 1, 1),
  cyl: new THREE.CylinderGeometry(0.5, 0.5, 1, 12),
  cyl8: new THREE.CylinderGeometry(0.5, 0.5, 1, 8),
  cyl6: new THREE.CylinderGeometry(0.5, 0.5, 1, 6),
  taperCyl: new THREE.CylinderGeometry(0.36, 0.52, 1, 10),
  cone4: new THREE.ConeGeometry(0.75, 1, 4),
  cone8: new THREE.ConeGeometry(0.55, 1, 8),
  cone12: new THREE.ConeGeometry(0.55, 1, 12),
  sphere: new THREE.SphereGeometry(0.5, 12, 10),
  capsule: new THREE.CapsuleGeometry(0.36, 0.65, 5, 8),
  capsuleSlim: new THREE.CapsuleGeometry(0.24, 0.72, 4, 8),
  octa: new THREE.OctahedronGeometry(0.5, 0),
  torus: new THREE.TorusGeometry(0.5, 0.1, 8, 18),
  plane: new THREE.PlaneGeometry(1, 1),
  onionDome: createOnionDomeGeo(),
  romanDome: createRomanDomeGeo(),
  thaiPrang: createThaiPrangGeo(),
  caparison: createHorseSaddleCaparisonGeo()
};
GEO.cone4.rotateY(Math.PI / 4);

function addMesh(parent, geo, mat, sx, sy, sz, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, castShadow = true) {
  const m = new THREE.Mesh(geo, mat);
  m.scale.set(sx, sy, sz);
  m.position.set(x, y, z);
  if (rx || ry || rz) m.rotation.set(rx, ry, rz);
  m.castShadow = castShadow;
  m.receiveShadow = true;
  parent.add(m);
  return m;
}

function getCivStyle(factionId) {
  return FACTIONS[factionId]?.archStyle || 'chinese';
}

// ── Architectural Helpers for All 6 World Civilizations ──────────────────────
function addBanner(parent, vaults, factionColor, x, y, z, height = 34, width = 11) {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  addMesh(g, GEO.cyl8, vaults.gold, 1.3, height, 1.3, 0, height * 0.5, 0, 0, 0, 0, true);
  addMesh(g, GEO.sphere, vaults.goldLeaf, 3.0, 3.0, 3.0, 0, height + 1, 0, 0, 0, 0, false);
  const flag = addMesh(g, GEO.plane, vaults.getBannerMat(factionColor), width, height * 0.5, 1, width * 0.5 + 0.5, height * 0.72, 0, 0, 0, 0, true);
  addMesh(g, GEO.plane, vaults.goldLeaf, width * 0.2, height * 0.5, 1, width * 0.16 + 0.5, height * 0.72, 0.15, 0, 0, 0, false);
  g.userData.flag = flag;
  parent.add(g);
  return g;
}

function addBrazier(parent, vaults, x, y, z, scale = 1) {
  addMesh(parent, GEO.cyl6, vaults.bronze, 4 * scale, 5 * scale, 4 * scale, x, y + 2.5 * scale, z, 0, 0, 0, false);
  return addMesh(parent, GEO.octa, vaults.glowGold, 3.8 * scale, 5.5 * scale, 3.8 * scale, x, y + 6.5 * scale, z, 0, 0, 0, false);
}

// Signature Roof Builder adapting automatically to all 6 Civilizations!
function addCivRoof(parent, style, roofMat, vaults, w, d, h, yBase, x = 0, z = 0) {
  const g = new THREE.Group();
  g.position.set(x, yBase, z);

  if (style === 'siam') {
    // Authentic Ayutthaya multi-tiered Thai roof with golden Chofa gables!
    addMesh(g, GEO.cone4, roofMat, w * 1.15, h * 0.52, d * 1.15, 0, h * 0.24, 0);
    addMesh(g, GEO.cone4, roofMat, w * 0.86, h * 0.68, d * 0.86, 0, h * 0.62, 0);
    // Golden gable trim & Chofa spires at front/back peaks!
    addMesh(g, GEO.box, vaults.goldLeaf, w * 0.46, h * 0.14, d * 0.12, 0, h * 0.94, 0);
    addMesh(g, GEO.cone8, vaults.goldLeaf, w * 0.14, h * 0.55, w * 0.14, -w * 0.24, h * 1.08, 0, 0, 0, 0.28, false);
    addMesh(g, GEO.cone8, vaults.goldLeaf, w * 0.14, h * 0.55, w * 0.14, w * 0.24, h * 1.08, 0, 0, 0, -0.28, false);
    for (const [cx, cz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      addMesh(g, GEO.cone8, vaults.goldLeaf, w * 0.08, h * 0.34, d * 0.08, cx * w * 0.48, h * 0.22, cz * d * 0.48, 0, 0, -cx * 0.35, false);
    }
  } else if (style === 'roman') {
    // Classical Roman marble cornice + golden Pantheon dome or triangular pediment!
    addMesh(g, GEO.box, vaults.marble, w * 1.06, h * 0.24, d * 1.06, 0, h * 0.12, 0);
    addMesh(g, GEO.romanDome, vaults.gold, Math.min(w, d) * 0.82, h * 1.15, Math.min(w, d) * 0.82, 0, h * 0.22, 0);
    addMesh(g, GEO.sphere, vaults.goldLeaf, w * 0.12, w * 0.12, w * 0.12, 0, h * 0.86, 0, 0, 0, 0, false);
  } else if (style === 'gothic') {
    // Medieval European Gothic pitched roof with crenellated stone parapet & iron ridge
    addMesh(g, GEO.box, vaults.stoneGothic, w * 1.04, h * 0.24, d * 1.04, 0, h * 0.12, 0);
    addMesh(g, GEO.cone4, roofMat, w * 0.96, h * 1.05, d * 0.96, 0, h * 0.7, 0);
    addMesh(g, GEO.cyl8, vaults.steelBright, w * 0.06, h * 0.45, w * 0.06, 0, h * 1.32, 0, 0, 0, 0, false);
  } else if (style === 'japanese') {
    // Japanese Tenshukaku sweeping dark-slate gables with golden Shachihoko finials!
    addMesh(g, GEO.cone4, roofMat, w * 1.24, h * 0.42, d * 1.24, 0, h * 0.2, 0);
    addMesh(g, GEO.box, vaults.plasterJP, w * 0.72, h * 0.34, d * 0.72, 0, h * 0.5, 0);
    addMesh(g, GEO.cone4, roofMat, w * 0.92, h * 0.58, d * 0.92, 0, h * 0.84, 0);
    addMesh(g, GEO.box, vaults.gold, w * 0.45, h * 0.14, d * 0.1, 0, h * 1.12, 0);
    // Golden Shachihoko fish finials at ridge tips
    addMesh(g, GEO.cone8, vaults.goldLeaf, w * 0.09, h * 0.34, w * 0.09, -w * 0.24, h * 1.25, 0, 0, 0, 0.35, false);
    addMesh(g, GEO.cone8, vaults.goldLeaf, w * 0.09, h * 0.34, w * 0.09, w * 0.24, h * 1.25, 0, 0, 0, -0.35, false);
  } else if (style === 'arabian') {
    // Sandstone crenellated cornice + gleaming Turquoise-Gold Ribbed Onion Dome!
    addMesh(g, GEO.box, vaults.sandstone, w * 1.04, h * 0.24, d * 1.04, 0, h * 0.12, 0);
    addMesh(g, GEO.onionDome, vaults.turquoiseDome, Math.min(w, d) * 0.88, h * 1.35, Math.min(w, d) * 0.88, 0, h * 0.22, 0);
    addMesh(g, GEO.cyl8, vaults.goldLeaf, 1.8, h * 0.45, 1.8, 0, h * 1.65, 0, 0, 0, 0, false);
    addMesh(g, GEO.torus, vaults.goldLeaf, 4.5, 4.5, 4.5, 0, h * 1.85, 0, 0, 0, 0, false);
  } else {
    // Classic Chinese Imperial Pagoda Curved-Eave Roof
    addMesh(g, GEO.cone4, roofMat, w * 1.18, h * 0.52, d * 1.18, 0, h * 0.24, 0);
    addMesh(g, GEO.cone4, roofMat, w * 0.86, h * 0.72, d * 0.86, 0, h * 0.64, 0);
    addMesh(g, GEO.box, vaults.gold, w * 0.44, h * 0.14, d * 0.1, 0, h * 0.94, 0);
    for (const [cx, cz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      addMesh(g, GEO.cone8, vaults.gold, w * 0.08, h * 0.28, d * 0.08, cx * w * 0.49, h * 0.18, cz * d * 0.49, 0, 0, -cx * 0.35, false);
    }
  }
  parent.add(g);
  return g;
}

function getCivWallMat(style, vaults) {
  if (style === 'siam') return vaults.stuccoWhite;
  if (style === 'roman') return vaults.marble;
  if (style === 'gothic') return vaults.stoneGothic;
  if (style === 'japanese') return vaults.plasterJP;
  if (style === 'arabian') return vaults.sandstone;
  return vaults.stone;
}

function getCivAccentWallMat(style, vaults, fMat) {
  if (style === 'siam') return vaults.stuccoWhite;
  if (style === 'roman') return vaults.marble;
  if (style === 'gothic') return vaults.stoneGothic;
  if (style === 'japanese') return vaults.plasterJP;
  if (style === 'arabian') return vaults.sandstone;
  return vaults.lacquerRed;
}

// ═════════════════════════════════════════════════════════════════════════════
// 1. ALL 19 BUILDINGS ACROSS 6 DISTINCT WORLD CIVILIZATIONS
// ═════════════════════════════════════════════════════════════════════════════
export function buildBuildingMesh(b, factionId, factionColor, vaults) {
  const root = new THREE.Group();
  const style = getCivStyle(factionId);
  const bw = b.w * TILE_SIZE;
  const bh = b.h * TILE_SIZE;
  const fMat = vaults.getFactionMat(factionColor, 0.32, 0.42);
  const roofMat = vaults.roofs[factionId] || vaults.roofs.neutral;
  const wallMat = getCivWallMat(style, vaults);
  const hallMat = getCivAccentWallMat(style, vaults, fMat);

  const flags = [];
  const flames = [];
  const spinners = [];
  const glowParts = [];
  let turret = null;
  let gateDoor = null;

  // Sculpted stone terrace foundation
  if (b.type !== 'wall' && b.type !== 'gate') {
    const baseMat = style === 'arabian' ? vaults.sandstone : (style === 'roman' ? vaults.marble : vaults.stoneDark);
    addMesh(root, GEO.box, baseMat, bw * 0.96, 5, bh * 0.96, 0, 2.5, 0);
    addMesh(root, GEO.box, wallMat, bw * 0.89, 3.5, bh * 0.89, 0, 6.2, 0);
  }

  switch (b.type) {
    case 'hq': {
      // ══ GRAND CIVILIZATION IMPERIAL CAPITAL CITADEL (6 Unique Silhouettes!) ══
      const cw = bw * 0.88, cd = bh * 0.88;
      // Perimeter Courtyard Ramparts
      addMesh(root, GEO.box, wallMat, cw, 11, 7, 0, 11.5, -cd * 0.46);
      addMesh(root, GEO.box, wallMat, cw * 0.34, 11, 7, -cw * 0.33, 11.5, cd * 0.46);
      addMesh(root, GEO.box, wallMat, cw * 0.34, 11, 7, cw * 0.33, 11.5, cd * 0.46);
      addMesh(root, GEO.box, wallMat, 7, 11, cd, -cw * 0.46, 11.5, 0);
      addMesh(root, GEO.box, wallMat, 7, 11, cd, cw * 0.46, 11.5, 0);

      if (style === 'siam') {
        // 🇹🇭 AYUTTHAYA GOLDEN GRAND PALACE + ROYAL PRANG SPIRE!
        // 4 Corner Thai Stupa Bastions
        for (const [cx, cz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
          addMesh(root, GEO.box, vaults.stuccoWhite, 15, 20, 15, cx * cw * 0.44, 16, cz * cd * 0.44);
          addMesh(root, GEO.thaiPrang, vaults.goldLeaf, 16, 24, 16, cx * cw * 0.44, 26, cz * cd * 0.44);
        }
        // Central Royal Throne Hall (พระที่นั่ง)
        addMesh(root, GEO.box, vaults.stuccoWhite, bw * 0.56, 18, bh * 0.48, 0, 17, -4);
        for (let i = -2; i <= 2; i++) addMesh(root, GEO.cyl8, vaults.goldLeaf, 2.4, 19, 2.4, i * 12, 17, bh * 0.22);
        addCivRoof(root, 'siam', roofMat, vaults, bw * 0.68, bh * 0.58, 17, 26, 0, -4);
        // Towering Central Golden Ayutthaya Prang Spire!
        addMesh(root, GEO.box, vaults.gold, bw * 0.28, 12, bh * 0.28, 0, 44, -4);
        addMesh(root, GEO.thaiPrang, vaults.goldLeaf, 34, 48, 34, 0, 49, -4);
        const orb = addMesh(root, GEO.octa, vaults.glowGold, 6, 8, 6, 0, 99, -4, 0, 0, 0, false);
        spinners.push(orb); glowParts.push(orb);
      } else if (style === 'roman') {
        // 🏛 ROMAN MARBLE CAPITOLIUM & PANTHEON DOME!
        for (const [cx, cz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
          addMesh(root, GEO.cyl, vaults.marble, 15, 24, 15, cx * cw * 0.44, 18, cz * cd * 0.44);
          addMesh(root, GEO.romanDome, vaults.gold, 16, 12, 16, cx * cw * 0.44, 30, cz * cd * 0.44);
        }
        addMesh(root, GEO.box, vaults.marble, bw * 0.62, 22, bh * 0.52, 0, 19, -4);
        // Grand Corinthian Marble Colonnade Front
        for (let i = -3; i <= 3; i++) {
          addMesh(root, GEO.cyl, vaults.marble, 3.2, 22, 3.2, i * 11, 19, bh * 0.26);
          addMesh(root, GEO.box, vaults.gold, 4.4, 2.2, 4.4, i * 11, 30, bh * 0.26);
        }
        addMesh(root, GEO.box, vaults.marble, bw * 0.66, 5, bh * 0.58, 0, 32, -2);
        // Monumental Golden Pantheon Dome
        addMesh(root, GEO.cyl, vaults.marble, bw * 0.46, 12, bw * 0.46, 0, 40, -6);
        addMesh(root, GEO.romanDome, vaults.goldLeaf, bw * 0.48, 34, bw * 0.48, 0, 46, -6);
        const orb = addMesh(root, GEO.octa, vaults.glowCyan, 7, 10, 7, 0, 82, -6, 0, 0, 0, false);
        spinners.push(orb); glowParts.push(orb);
      } else if (style === 'gothic') {
        // 🏰 MEDIEVAL GOTHIC STONE CITADEL KEEP!
        for (const [cx, cz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
          addMesh(root, GEO.cyl, vaults.stoneGothic, 17, 34, 17, cx * cw * 0.44, 23, cz * cd * 0.44);
          addMesh(root, GEO.cone12, roofMat, 21, 20, 21, cx * cw * 0.44, 50, cz * cd * 0.44);
        }
        // Central Massive Gothic Keep
        addMesh(root, GEO.box, vaults.stoneGothic, bw * 0.52, 34, bh * 0.48, 0, 25, -4);
        addMesh(root, GEO.box, fMat, bw * 0.54, 4, bh * 0.5, 0, 41, -4);
        addMesh(root, GEO.box, vaults.stoneGothic, bw * 0.34, 22, bh * 0.32, 0, 52, -4);
        addMesh(root, GEO.cone4, roofMat, bw * 0.42, 24, bh * 0.4, 0, 74, -4);
        const orb = addMesh(root, GEO.octa, vaults.glowCrimson, 6, 9, 6, 0, 88, -4, 0, 0, 0, false);
        spinners.push(orb); glowParts.push(orb);
      } else if (style === 'japanese') {
        // 🏯 SENGOKU JAPANESE TENSHUKAKU CASTLE + TORII GATE + SAKURA TREES!
        // Sloped Ishigaki Stone Base
        addMesh(root, GEO.taperCyl, vaults.stoneDark, bw * 0.72, 16, bh * 0.72, 0, 15, -4);
        // 3 Stepped White Plaster & Charcoal-Slate Castle Stories
        addMesh(root, GEO.box, vaults.plasterJP, bw * 0.54, 15, bh * 0.48, 0, 29, -4);
        addCivRoof(root, 'japanese', roofMat, vaults, bw * 0.68, bh * 0.62, 12, 36, 0, -4);
        addMesh(root, GEO.box, vaults.plasterJP, bw * 0.38, 13, bh * 0.34, 0, 52, -4);
        addCivRoof(root, 'japanese', roofMat, vaults, bw * 0.48, bh * 0.44, 14, 58, 0, -4);
        // Vermilion Torii Entrance Gate in front!
        addMesh(root, GEO.cyl8, vaults.lacquerRed, 2.8, 22, 2.8, -14, 17, cd * 0.46);
        addMesh(root, GEO.cyl8, vaults.lacquerRed, 2.8, 22, 2.8, 14, 17, cd * 0.46);
        addMesh(root, GEO.box, vaults.lacquerRed, 38, 3.5, 4.5, 0, 28, cd * 0.46);
        addMesh(root, GEO.box, vaults.steelDark, 40, 2, 5, 0, 30.2, cd * 0.46);
        // Blooming Courtyard Pink Sakura Trees!
        for (const sx of [-cw * 0.38, cw * 0.38]) {
          addMesh(root, GEO.cyl8, vaults.wood, 2.4, 14, 2.4, sx, 13, cd * 0.22);
          addMesh(root, GEO.sphere, vaults.sakuraPink, 16, 12, 16, sx, 22, cd * 0.22, 0, 0, 0, true);
          addMesh(root, GEO.sphere, vaults.sakuraPink, 11, 9, 11, sx + 5, 25, cd * 0.16, 0, 0, 0, false);
        }
      } else if (style === 'arabian') {
        // 🕌 GOLDEN SANDSTONE SULTANATE PALACE + TURQUOISE ONION DOMES + TWIN MINARETS!
        // 4 Corner Minarets with Turquoise Caps & Golden Crescents
        for (const [cx, cz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
          addMesh(root, GEO.cyl, vaults.sandstone, 11, 44, 11, cx * cw * 0.44, 28, cz * cd * 0.44);
          addMesh(root, GEO.torus, vaults.goldLeaf, 12, 12, 12, cx * cw * 0.44, 42, cz * cd * 0.44, Math.PI / 2, 0, 0);
          addMesh(root, GEO.onionDome, vaults.turquoiseDome, 13, 18, 13, cx * cw * 0.44, 50, cz * cd * 0.44);
        }
        // Grand Sandstone Palace Hall
        addMesh(root, GEO.box, vaults.sandstone, bw * 0.62, 24, bh * 0.54, 0, 20, -4);
        addMesh(root, GEO.box, vaults.gold, bw * 0.64, 3, bh * 0.56, 0, 32, -4);
        // Central Monumental Ribbed Turquoise-Gold Onion Dome
        addMesh(root, GEO.cyl, vaults.sandstone, bw * 0.44, 10, bw * 0.44, 0, 38, -4);
        addMesh(root, GEO.onionDome, vaults.turquoiseDome, bw * 0.5, 42, bw * 0.5, 0, 42, -4);
        const orb = addMesh(root, GEO.torus, vaults.goldLeaf, 8, 8, 8, 0, 88, -4, 0, 0, 0, false);
        spinners.push(orb);
      } else {
        // 🐉 CHINESE THREE KINGDOMS IMPERIAL PALACE CITADEL!
        for (const [cx, cz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
          addMesh(root, GEO.box, vaults.stoneDark, 15, 22, 15, cx * cw * 0.44, 16, cz * cd * 0.44);
          addCivRoof(root, 'chinese', roofMat, vaults, 19, 19, 10, 27, cx * cw * 0.44, cz * cd * 0.44);
        }
        addMesh(root, GEO.box, vaults.lacquerRed, bw * 0.56, 18, bh * 0.46, 0, 17, -4);
        for (let i = -2; i <= 2; i++) addMesh(root, GEO.cyl8, vaults.gold, 2.2, 18, 2.2, i * 12, 17, bh * 0.21);
        addCivRoof(root, 'chinese', roofMat, vaults, bw * 0.68, bh * 0.58, 16, 26, 0, -4);
        addMesh(root, GEO.box, fMat, bw * 0.34, 14, bh * 0.28, 0, 44, -4);
        addCivRoof(root, 'chinese', roofMat, vaults, bw * 0.44, bh * 0.38, 16, 51, 0, -4);
        addMesh(root, GEO.cyl8, vaults.gold, 3, 12, 3, 0, 71, -4);
        const orb = addMesh(root, GEO.octa, vaults.glowGold, 7, 9, 7, 0, 79, -4, 0, 0, 0, false);
        spinners.push(orb); glowParts.push(orb);
      }

      flags.push(addBanner(root, vaults, factionColor, -cw * 0.22, 15, cd * 0.46, 38, 14));
      flags.push(addBanner(root, vaults, factionColor, cw * 0.22, 15, cd * 0.46, 38, 14));
      flames.push(addBrazier(root, vaults, -14, 7, cd * 0.49, 1.15));
      flames.push(addBrazier(root, vaults, 14, 7, cd * 0.49, 1.15));
      break;
    }

    case 'power': {
      addMesh(root, GEO.box, wallMat, bw * 0.72, 16, bh * 0.72, 0, 15, 0);
      addMesh(root, GEO.box, fMat, bw * 0.66, 4, bh * 0.66, 0, 24, 0);
      addCivRoof(root, style, roofMat, vaults, bw * 0.76, bh * 0.76, 12, 26);
      for (const sx of [-16, 16]) {
        addMesh(root, GEO.cyl8, vaults.steel, 10, 28, 10, sx, 22, -10);
        const core = addMesh(root, GEO.cyl8, vaults.glowCyan, 6.5, 7, 6.5, sx, 38, -10, 0, 0, 0, false);
        glowParts.push(core);
      }
      const rotor = new THREE.Group();
      rotor.position.set(0, 42, 6);
      addMesh(rotor, GEO.torus, vaults.goldLeaf, 14, 14, 14, 0, 0, 0, Math.PI / 2, 0, 0, false);
      addMesh(rotor, GEO.octa, vaults.glowCyan, 7, 7, 7, 0, 0, 0, 0, 0, 0, false);
      root.add(rotor);
      spinners.push(rotor);
      break;
    }

    case 'reactor': {
      addMesh(root, GEO.cyl6, wallMat, bw * 0.76, 16, bh * 0.76, 0, 15, 0);
      addMesh(root, GEO.cyl6, fMat, bw * 0.56, 10, bh * 0.56, 0, 26, 0);
      for (let i = 0; i < 4; i++) {
        const ang = (i * Math.PI) / 2;
        addMesh(root, GEO.box, vaults.bronze, 6, 30, 10, Math.cos(ang) * 24, 26, Math.sin(ang) * 24, 0, -ang, 0);
      }
      const ringA = addMesh(root, GEO.torus, vaults.goldLeaf, 22, 22, 22, 0, 40, 0, 0.5, 0, 0, false);
      const ringB = addMesh(root, GEO.torus, vaults.gold, 17, 17, 17, 0, 40, 0, -0.5, 1.2, 0, false);
      const sunCore = addMesh(root, GEO.sphere, vaults.glowCyan, 12, 12, 12, 0, 40, 0, 0, 0, 0, false);
      spinners.push(ringA, ringB);
      glowParts.push(sunCore);
      break;
    }

    case 'refinery': {
      addMesh(root, GEO.box, wallMat, bw * 0.45, 22, bh * 0.72, -bw * 0.22, 18, 0);
      addCivRoof(root, style, roofMat, vaults, bw * 0.52, bh * 0.78, 12, 29, -bw * 0.22, 0);
      const furnace = addMesh(root, GEO.box, vaults.glowGold, 16, 10, 10, -bw * 0.22, 13, bh * 0.35, 0, 0, 0, false);
      glowParts.push(furnace);
      addMesh(root, GEO.cyl8, vaults.steelDark, 9, 40, 9, -bw * 0.34, 28, -bh * 0.22);
      addMesh(root, GEO.cyl8, vaults.steelDark, 8, 34, 8, -bw * 0.14, 25, -bh * 0.24);
      addMesh(root, GEO.box, vaults.steel, bw * 0.38, 4, bh * 0.64, bw * 0.22, 9, 0);
      addMesh(root, GEO.cone8, vaults.goldLeaf, 16, 11, 16, bw * 0.22, 15, -4);
      flags.push(addBanner(root, vaults, factionColor, bw * 0.38, 8, -bh * 0.34, 30, 10));
      break;
    }

    case 'barracks': {
      addMesh(root, GEO.box, hallMat, bw * 0.72, 16, bh * 0.62, 0, 15, -6);
      addCivRoof(root, style, roofMat, vaults, bw * 0.84, bh * 0.74, 14, 23, 0, -6);
      addMesh(root, GEO.box, vaults.steelDark, 18, 13, 6, 0, 13, bh * 0.26);
      addMesh(root, GEO.box, vaults.goldLeaf, 22, 3, 7, 0, 20, bh * 0.26);
      // Training weapons rack & war drum in courtyard!
      addMesh(root, GEO.cyl8, vaults.lacquerRed, 9, 6, 9, -22, 11, bh * 0.34, Math.PI / 2, 0, 0);
      flags.push(addBanner(root, vaults, factionColor, 26, 8, bh * 0.32, 34, 12));
      flames.push(addBrazier(root, vaults, -14, 7, bh * 0.36, 0.9));
      flames.push(addBrazier(root, vaults, 14, 7, bh * 0.36, 0.9));
      break;
    }

    case 'factory': {
      addMesh(root, GEO.box, wallMat, bw * 0.82, 22, bh * 0.74, 0, 18, -2);
      addMesh(root, GEO.box, fMat, bw * 0.84, 5, bh * 0.76, 0, 29, -2);
      addCivRoof(root, style, roofMat, vaults, bw * 0.9, bh * 0.8, 14, 32, 0, -2);
      addMesh(root, GEO.box, vaults.steelDark, bw * 0.42, 16, 8, 0, 15, bh * 0.36);
      addMesh(root, GEO.box, vaults.bronze, bw * 0.48, 3, 14, 0, 8, bh * 0.42);
      addMesh(root, GEO.box, vaults.steel, bw * 0.14, 28, 10, -bw * 0.36, 22, bh * 0.24);
      addMesh(root, GEO.box, vaults.steel, bw * 0.14, 28, 10, bw * 0.36, 22, bh * 0.24);
      addMesh(root, GEO.box, vaults.gold, bw * 0.84, 4, 6, 0, 36, bh * 0.24);
      flags.push(addBanner(root, vaults, factionColor, -bw * 0.4, 8, bh * 0.34, 34, 11));
      flags.push(addBanner(root, vaults, factionColor, bw * 0.4, 8, bh * 0.34, 34, 11));
      break;
    }

    case 'radar': {
      addMesh(root, GEO.cyl6, wallMat, bw * 0.68, 22, bh * 0.68, 0, 18, 0);
      addCivRoof(root, style, roofMat, vaults, bw * 0.74, bh * 0.74, 10, 29);
      const dish = new THREE.Group();
      dish.position.set(0, 48, 0);
      addMesh(dish, GEO.torus, vaults.goldLeaf, 22, 22, 22, 0, 0, 0, 0.6, 0, 0);
      addMesh(dish, GEO.torus, vaults.bronze, 16, 16, 16, 0, 0, 0, -0.6, Math.PI / 3, 0);
      const lens = addMesh(dish, GEO.octa, vaults.glowCyan, 7, 7, 7, 0, 0, 0, 0, 0, 0, false);
      root.add(dish);
      spinners.push(dish);
      glowParts.push(lens);
      break;
    }

    case 'helipad': {
      addMesh(root, GEO.cyl6, wallMat, bw * 0.88, 12, bh * 0.88, 0, 12, 0);
      addMesh(root, GEO.cyl, vaults.steel, bw * 0.76, 3, bh * 0.76, 0, 19, 0);
      addMesh(root, GEO.torus, vaults.goldLeaf, bw * 0.62, bw * 0.62, bw * 0.62, 0, 21, 0, Math.PI / 2, 0, 0, false);
      for (const [cx, cz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
        glowParts.push(addMesh(root, GEO.sphere, vaults.glowGold, 4, 4, 4, cx * 28, 23, cz * 28, 0, 0, 0, false));
      }
      break;
    }

    case 'tech_center': {
      addMesh(root, GEO.box, wallMat, bw * 0.84, 18, bh * 0.76, 0, 16, 0);
      addMesh(root, GEO.box, hallMat, bw * 0.66, 16, bh * 0.56, 0, 32, 0);
      addCivRoof(root, style, roofMat, vaults, bw * 0.9, bh * 0.82, 12, 25);
      addCivRoof(root, style, roofMat, vaults, bw * 0.72, bh * 0.62, 16, 40);
      const holo = addMesh(root, GEO.octa, vaults.glowCyan, 12, 16, 12, 0, 68, 0, 0, 0, 0, false);
      spinners.push(holo);
      glowParts.push(holo);
      flags.push(addBanner(root, vaults, factionColor, -bw * 0.4, 8, bh * 0.35, 36, 12));
      flags.push(addBanner(root, vaults, factionColor, bw * 0.4, 8, bh * 0.35, 36, 12));
      break;
    }

    case 'superweapon': {
      addMesh(root, GEO.cyl6, wallMat, bw * 0.92, 16, bh * 0.92, 0, 14, 0);
      addMesh(root, GEO.cyl6, fMat, bw * 0.72, 14, bh * 0.72, 0, 26, 0);
      for (let i = 0; i < 4; i++) {
        const ang = (i * Math.PI) / 2 + Math.PI / 4;
        addMesh(root, GEO.box, vaults.bronze, 10, 48, 10, Math.cos(ang) * 36, 36, Math.sin(ang) * 36);
        addMesh(root, GEO.cone4, vaults.goldLeaf, 12, 14, 12, Math.cos(ang) * 36, 66, Math.sin(ang) * 36);
      }
      const swMat = factionId === 'solar' || factionId === 'sultan' ? vaults.glowCyan
        : (factionId === 'crimson' ? vaults.glowCrimson : (factionId === 'shogun' ? vaults.glowPink : vaults.glowGold));
      const coreRing = addMesh(root, GEO.torus, vaults.goldLeaf, 34, 34, 34, 0, 44, 0, Math.PI / 2, 0, 0);
      const coreOrb = addMesh(root, GEO.octa, swMat, 18, 24, 18, 0, 54, 0, 0, 0, 0, false);
      spinners.push(coreRing, coreOrb);
      glowParts.push(coreOrb);
      break;
    }

    case 'wall': {
      // Civilization-authentic Fortress Walls!
      addMesh(root, GEO.box, wallMat, bw * 0.98, 21, bh * 0.98, 0, 10.5, 0);
      addMesh(root, GEO.box, style === 'siam' ? vaults.gold : vaults.stoneDark, bw * 1.04, 3.5, bh * 1.04, 0, 21.5, 0);
      if (style === 'siam') {
        // Pointed white Ayutthaya Sema Battlements (ใบเสมาอยุธยา)!
        for (const [cx, cz] of [[-0.3, -0.3], [0.3, -0.3], [-0.3, 0.3], [0.3, 0.3]]) {
          addMesh(root, GEO.cone4, vaults.stuccoWhite, bw * 0.3, 9, bh * 0.3, cx * bw, 27, cz * bh);
        }
      } else {
        for (const [cx, cz] of [[-0.32, -0.32], [0.32, -0.32], [-0.32, 0.32], [0.32, 0.32]]) {
          addMesh(root, GEO.box, wallMat, bw * 0.28, 6, bh * 0.28, cx * bw, 26, cz * bh);
        }
      }
      addMesh(root, GEO.box, fMat, bw * 0.45, 4.5, bh * 1.02, 0, 14, 0, 0, 0, 0, false);
      break;
    }

    case 'gate': {
      addMesh(root, GEO.box, wallMat, 18, 30, bh * 0.96, -bw * 0.38, 15, 0);
      addMesh(root, GEO.box, wallMat, 18, 30, bh * 0.96, bw * 0.38, 15, 0);
      addMesh(root, GEO.box, hallMat, bw * 0.96, 10, bh * 0.84, 0, 32, 0);
      addCivRoof(root, style, roofMat, vaults, bw * 1.06, bh * 0.96, 13, 37);
      gateDoor = addMesh(root, GEO.box, vaults.bronze, bw * 0.56, 22, 8, 0, 12, 0);
      flames.push(addBrazier(root, vaults, -bw * 0.38, 28, bh * 0.45, 0.85));
      flames.push(addBrazier(root, vaults, bw * 0.38, 28, bh * 0.45, 0.85));
      break;
    }

    case 'pillbox': {
      addMesh(root, GEO.cyl6, wallMat, 30, 18, 30, 0, 15, 0);
      addMesh(root, GEO.cyl6, vaults.stoneDark, 34, 4, 34, 0, 25, 0);
      turret = new THREE.Group();
      turret.position.set(0, 28, 0);
      addMesh(turret, GEO.cyl, fMat, 18, 10, 18, 0, 4, 0);
      addMesh(turret, GEO.box, vaults.steelDark, 20, 3.5, 4, 12, 5, -3);
      addMesh(turret, GEO.box, vaults.steelDark, 20, 3.5, 4, 12, 5, 3);
      root.add(turret);
      break;
    }

    case 'sam_turret': {
      addMesh(root, GEO.cyl6, wallMat, 32, 16, 32, 0, 14, 0);
      turret = new THREE.Group();
      turret.position.set(0, 25, 0);
      addMesh(turret, GEO.box, fMat, 18, 12, 18, 0, 4, 0);
      addMesh(turret, GEO.box, vaults.bronze, 22, 10, 16, 6, 10, 0, 0, 0, 0.35);
      addMesh(turret, GEO.cyl8, vaults.glowGold, 4, 6, 4, 16, 14, -4, 0, 0, Math.PI / 2 - 0.35, false);
      addMesh(turret, GEO.cyl8, vaults.glowGold, 4, 6, 4, 16, 14, 4, 0, 0, Math.PI / 2 - 0.35, false);
      root.add(turret);
      break;
    }

    case 'prism_tower': {
      addMesh(root, GEO.cyl, vaults.marble, 30, 18, 30, 0, 15, 0);
      addMesh(root, GEO.cyl, vaults.marble, 14, 34, 14, 0, 36, 0);
      addMesh(root, GEO.torus, vaults.goldLeaf, 16, 16, 16, 0, 44, 0, Math.PI / 2, 0, 0);
      const crystal = addMesh(root, GEO.octa, vaults.glowCyan, 14, 22, 14, 0, 60, 0, 0, 0, 0, false);
      spinners.push(crystal); glowParts.push(crystal);
      break;
    }

    case 'tesla_coil': {
      addMesh(root, GEO.cyl6, vaults.stoneGothic, 32, 16, 32, 0, 14, 0);
      addMesh(root, GEO.cyl8, vaults.steelDark, 12, 36, 12, 0, 34, 0);
      addMesh(root, GEO.torus, vaults.bronze, 22, 22, 22, 0, 32, 0, Math.PI / 2, 0, 0);
      addMesh(root, GEO.torus, vaults.goldLeaf, 16, 16, 16, 0, 44, 0, Math.PI / 2, 0, 0);
      glowParts.push(addMesh(root, GEO.sphere, vaults.glowCyan, 11, 11, 11, 0, 56, 0, 0, 0, 0, false));
      break;
    }

    case 'flame_tower':
    case 'siphon_tower': {
      addMesh(root, GEO.cyl6, wallMat, 30, 22, 30, 0, 17, 0);
      addCivRoof(root, style, roofMat, vaults, 34, 34, 11, 28);
      turret = new THREE.Group();
      turret.position.set(0, 42, 0);
      addMesh(turret, GEO.cyl8, vaults.bronze, 12, 12, 12, 0, 3, 0);
      addMesh(turret, GEO.cone8, vaults.goldLeaf, 10, 18, 10, 12, 5, 0, 0, 0, -Math.PI / 2);
      glowParts.push(addMesh(turret, GEO.octa, vaults.glowGold, 6, 6, 6, 21, 5, 0, 0, 0, 0, false));
      root.add(turret);
      break;
    }

    case 'naga_cannon': {
      // Siam Golden Royal Bastion + Twin Gilded Bronze Narai Cannons!
      addMesh(root, GEO.box, vaults.stuccoWhite, 34, 22, 34, 0, 17, 0);
      addMesh(root, GEO.thaiPrang, vaults.goldLeaf, 12, 18, 12, 0, 46, 0);
      turret = new THREE.Group();
      turret.position.set(0, 30, 0);
      addMesh(turret, GEO.cyl8, vaults.gold, 22, 10, 22, 0, 4, 0);
      addMesh(turret, GEO.cyl8, vaults.goldLeaf, 5, 28, 5, 14, 6, -5, 0, 0, -Math.PI / 2 + 0.14);
      addMesh(turret, GEO.cyl8, vaults.goldLeaf, 5, 28, 5, 14, 6, 5, 0, 0, -Math.PI / 2 + 0.14);
      root.add(turret);
      break;
    }

    case 'shogun_tower': {
      // Japanese Sengoku Watchtower Yagura!
      addMesh(root, GEO.box, vaults.plasterJP, 30, 26, 30, 0, 19, 0);
      addCivRoof(root, 'japanese', roofMat, vaults, 36, 36, 13, 32);
      turret = new THREE.Group();
      turret.position.set(0, 46, 0);
      addMesh(turret, GEO.box, vaults.lacquerRed, 16, 10, 16, 0, 4, 0);
      addMesh(turret, GEO.cyl8, vaults.steelBright, 3.2, 26, 3.2, 14, 6, -3, 0, 0, -Math.PI / 2);
      addMesh(turret, GEO.cyl8, vaults.steelBright, 3.2, 26, 3.2, 14, 6, 3, 0, 0, -Math.PI / 2);
      root.add(turret);
      break;
    }

    case 'howitzer': {
      addMesh(root, GEO.box, wallMat, bw * 0.82, 18, bh * 0.82, 0, 15, 0);
      addMesh(root, GEO.cyl, vaults.stoneDark, bw * 0.62, 6, bh * 0.62, 0, 26, 0);
      turret = new THREE.Group();
      turret.position.set(0, 31, 0);
      addMesh(turret, GEO.box, fMat, 30, 14, 24, -2, 6, 0);
      addMesh(turret, GEO.cyl8, vaults.steelDark, 9, 44, 9, 20, 14, 0, 0, 0, -Math.PI / 2 + 0.42);
      addMesh(turret, GEO.cyl8, vaults.goldLeaf, 11, 6, 11, 36, 21, 0, 0, 0, -Math.PI / 2 + 0.42);
      root.add(turret);
      break;
    }

    case 'oil_derrick': {
      addMesh(root, GEO.box, vaults.stoneDark, bw * 0.78, 8, bh * 0.78, 0, 10, 0);
      for (const [cx, cz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
        addMesh(root, GEO.box, vaults.steel, 4, 44, 4, cx * 16, 30, cz * 16, cz * 0.16, 0, -cx * 0.16);
      }
      addMesh(root, GEO.box, fMat, 22, 8, 22, 0, 50, 0);
      spinners.push(addMesh(root, GEO.box, vaults.gold, 34, 5, 6, 0, 32, 0));
      flags.push(addBanner(root, vaults, factionColor, 26, 10, 26, 32, 11));
      break;
    }

    default: {
      addMesh(root, GEO.box, fMat, bw * 0.75, 22, bh * 0.75, 0, 16, 0);
      break;
    }
  }

  root.userData = {
    type: b.type,
    turret,
    gateDoor,
    flags,
    flames,
    spinners,
    glowParts,
    lastOwner: b.owner
  };
  return root;
}

// ═════════════════════════════════════════════════════════════════════════════
// 2. SCULPTED ARTICULATED INDIVIDUAL 3D HUMANS (VISIBLE PERSON BY PERSON!)
// ═════════════════════════════════════════════════════════════════════════════
function addCivHelmet(headGroup, style, vaults, fMat, cloakMat, isLeader = false) {
  const goldMat = isLeader ? vaults.goldLeaf : vaults.gold;
  if (style === 'roman') {
    // Gleaming Roman Galea + Dramatic Crimson Horsehair Crest!
    addMesh(headGroup, GEO.sphere, vaults.steelBright, 4.9, 3.6, 4.9, 0, 1.3, 0);
    addMesh(headGroup, GEO.box, goldMat, 5.2, 0.9, 5.2, 0, 0.2, 0, 0, 0, 0, false);
    addMesh(headGroup, GEO.box, vaults.clothCrimson, 5.4, 2.8, 1.1, -0.3, 3.8, 0, 0, 0, 0.12, false);
  } else if (style === 'siam') {
    // Traditional Golden Thai Pointed War Crown Helmet (มาลาศึกอยุธยา)!
    addMesh(headGroup, GEO.cyl8, goldMat, 4.9, 1.8, 4.9, 0, 1.1, 0);
    addMesh(headGroup, GEO.cone8, vaults.goldLeaf, 4.4, 5.8, 4.4, 0, 4.4, 0);
    addMesh(headGroup, GEO.sphere, vaults.glowGold, 1.4, 1.4, 1.4, 0, 7.2, 0, 0, 0, 0, false);
  } else if (style === 'gothic') {
    // Medieval Full-Face Steel Visored Greathelm!
    addMesh(headGroup, GEO.cyl8, vaults.steelBright, 4.8, 5.0, 4.8, 0, 0.8, 0);
    addMesh(headGroup, GEO.box, vaults.steelDark, 1.0, 0.9, 3.6, 2.2, 0.8, 0, 0, 0, 0, false); // visor slit
    if (isLeader) addMesh(headGroup, GEO.torus, vaults.goldLeaf, 4.8, 4.8, 4.8, 0, 2.6, 0, Math.PI / 2, 0, 0, false);
  } else if (style === 'japanese') {
    // Sengoku Samurai Kabuto Helmet with Golden Crescent Horns (Kuwagata)!
    addMesh(headGroup, GEO.sphere, vaults.steelDark, 5.2, 3.5, 5.2, 0, 1.4, 0);
    addMesh(headGroup, GEO.cone8, vaults.steelDark, 6.6, 2.0, 6.2, -0.6, 0.4, 0); // shikoro neck guard
    // Golden crescent V-horns
    addMesh(headGroup, GEO.box, vaults.goldLeaf, 0.9, 4.2, 0.9, 2.2, 4.2, -1.6, 0.55, 0, 0.25, false);
    addMesh(headGroup, GEO.box, vaults.goldLeaf, 0.9, 4.2, 0.9, 2.2, 4.2, 1.6, -0.55, 0, 0.25, false);
  } else if (style === 'arabian') {
    // Layered White-and-Gold Silk Turban around Pointed Steel Helmet!
    addMesh(headGroup, GEO.torus, vaults.clothWhite, 4.2, 4.2, 5.5, 0, 1.3, 0, Math.PI / 2, 0, 0);
    addMesh(headGroup, GEO.torus, goldMat, 3.4, 3.4, 3.4, 0, 2.2, 0, Math.PI / 2, 0, 0, false);
    addMesh(headGroup, GEO.cone8, vaults.steelBright, 3.0, 4.2, 3.0, 0, 4.0, 0);
  } else {
    // Three Kingdoms Chinese Imperial Lamellar Helm with Red Plume!
    addMesh(headGroup, GEO.cone8, vaults.steel, 5.6, 3.2, 5.6, 0, 2.0, 0);
    addMesh(headGroup, GEO.sphere, goldMat, 2.0, 2.0, 2.0, 0, 3.6, 0, 0, 0, 0, false);
    addMesh(headGroup, GEO.capsuleSlim, vaults.clothCrimson, 2.0, 4.0, 2.0, -1.2, 4.4, 0, 0, 0, 0.55, false);
    if (isLeader) {
      // Twin Lu-Bu/General Pheasant Plumes!
      addMesh(headGroup, GEO.box, cloakMat, 11, 1.1, 1.0, -4.5, 6.4, -1.8, 0, 0.28, 0.45, false);
      addMesh(headGroup, GEO.box, cloakMat, 11, 1.1, 1.0, -4.5, 6.4, 1.8, 0, -0.28, 0.45, false);
    }
  }
}

function createHumanSoldier(vaults, style, fMat, cloakMat, factionColor, weaponType = 'spear', scale = 1.0, isMounted = false, isLeader = false) {
  const s = new THREE.Group();
  s.scale.setScalar(scale);

  const skinMat = (style === 'siam' || style === 'arabian') ? vaults.skinTan : vaults.skinWarm;
  const armorMat = style === 'gothic' ? vaults.steelBright
    : (style === 'siam' ? vaults.bronze : (style === 'japanese' ? vaults.steelDark : vaults.steel));
  const tunicMat = style === 'siam' ? vaults.siamSilk : (style === 'arabian' ? vaults.clothWhite : fMat);
  const realCloak = style === 'siam' ? vaults.siamSilk : cloakMat;

  // ── 1. Articulated Left & Right Legs (Pivoted at Hip y = 9.2!) ──
  const leftLeg = new THREE.Group();
  leftLeg.position.set(0, 9.2, -1.75);
  addMesh(leftLeg, GEO.capsuleSlim, tunicMat, 3.4, 5.6, 3.4, 0, -2.8, 0);
  addMesh(leftLeg, GEO.capsuleSlim, vaults.leather, 3.0, 4.8, 3.2, 0.3, -6.8, 0);
  if (isMounted) leftLeg.rotation.set(0.38, 0, -0.25);

  const rightLeg = new THREE.Group();
  rightLeg.position.set(0, 9.2, 1.75);
  addMesh(rightLeg, GEO.capsuleSlim, tunicMat, 3.4, 5.6, 3.4, 0, -2.8, 0);
  addMesh(rightLeg, GEO.capsuleSlim, vaults.leather, 3.0, 4.8, 3.2, 0.3, -6.8, 0);
  if (isMounted) rightLeg.rotation.set(-0.38, 0, -0.25);

  s.add(leftLeg, rightLeg);

  // ── 2. Sculpted Armored Torso, Waist Belt & Pauldrons ──
  const torso = new THREE.Group();
  torso.position.set(0, 9.4, 0);
  addMesh(torso, GEO.box, armorMat, 4.6, 6.8, 6.4, 0, 3.8, 0);
  addMesh(torso, GEO.box, tunicMat, 4.9, 3.6, 6.6, 0, 1.2, 0);
  addMesh(torso, GEO.box, vaults.leather, 5.1, 1.3, 6.8, 0, 0.5, 0);
  addMesh(torso, GEO.box, vaults.goldLeaf, 1.2, 1.5, 1.8, 2.5, 0.5, 0, 0, 0, 0, false);
  addMesh(torso, GEO.sphere, isLeader ? vaults.goldLeaf : tunicMat, 3.8, 3.2, 3.8, 0, 6.8, -3.9);
  addMesh(torso, GEO.sphere, isLeader ? vaults.goldLeaf : tunicMat, 3.8, 3.2, 3.8, 0, 6.8, 3.9);

  const cape = new THREE.Group();
  cape.position.set(-2.5, 6.6, 0);
  if (style === 'japanese' && !isLeader) {
    addMesh(cape, GEO.cyl8, vaults.wood, 0.7, 15, 0.7, -0.5, 6.5, 0, 0, 0, 0.12, false);
    addMesh(cape, GEO.plane, cloakMat, 4.6, 10.5, 1, -3.0, 8.8, 0, 0, 0, 0.12, true);
    addMesh(cape, GEO.plane, vaults.goldLeaf, 1.4, 1.4, 1, -3.0, 9.4, 0.12, 0, 0, 0.12, false);
  } else {
    addMesh(cape, GEO.box, realCloak, 1.1, 9.5, 5.8, -1.2, -4.4, 0, 0, 0, 0.24, false);
  }
  torso.add(cape);

  // ── 3. Sculpted Human Head (Warm Skin Face + Civ Helmet!) ──
  const head = new THREE.Group();
  head.position.set(0.3, 9.2, 0);
  addMesh(head, GEO.sphere, skinMat, 4.1, 4.4, 4.0, 0, 0, 0);
  // Subtle facial eyes so close-up zoom looks genuinely alive!
  addMesh(head, GEO.sphere, vaults.eyeDark, 0.55, 0.55, 0.55, 1.85, 0.35, -0.85, 0, 0, 0, false);
  addMesh(head, GEO.sphere, vaults.eyeDark, 0.55, 0.55, 0.55, 1.85, 0.35, 0.85, 0, 0, 0, false);
  addCivHelmet(head, style, vaults, fMat, cloakMat, isLeader);
  torso.add(head);

  // ── 4. Left Arm + Civilization Shield ──
  const leftArm = new THREE.Group();
  leftArm.position.set(0.4, 6.4, -4.1);
  addMesh(leftArm, GEO.capsuleSlim, armorMat, 2.6, 5.0, 2.6, 1.4, -2.0, -0.4, 0, 0, 0.55);
  addMesh(leftArm, GEO.sphere, skinMat, 1.8, 1.8, 1.8, 3.0, -3.2, -0.5, 0, 0, 0, false);
  if (weaponType === 'spear' || weaponType === 'lance') {
    if (style === 'roman') {
      // Iconic Tall Roman Rectangular Scutum Shield!
      addMesh(leftArm, GEO.box, vaults.clothCrimson, 1.4, 9.6, 6.2, 4.0, -2.6, -1.2, 0, 0.3, 0);
      addMesh(leftArm, GEO.box, vaults.goldLeaf, 1.7, 2.2, 2.2, 4.2, -2.6, -1.2, 0, 0.3, 0, false);
    } else if (style === 'gothic') {
      // Medieval Pointed Heater Shield!
      addMesh(leftArm, GEO.box, fMat, 1.3, 7.6, 5.4, 3.8, -2.4, -1.0, 0, 0.35, 0);
      addMesh(leftArm, GEO.box, vaults.goldLeaf, 1.5, 6.6, 1.0, 3.9, -2.4, -1.0, 0, 0.35, 0, false);
    } else if (style === 'siam' || style === 'arabian') {
      // Round Embossed Golden/Bronze Shield (เขนทอง / Kalkan)!
      addMesh(leftArm, GEO.cyl, style === 'siam' ? vaults.goldLeaf : vaults.bronze, 6.8, 1.3, 6.8, 3.8, -2.4, -1.2, 0, 0.3, Math.PI / 2);
      addMesh(leftArm, GEO.sphere, vaults.steelBright, 2.2, 2.2, 2.2, 4.4, -2.4, -1.2, 0, 0, 0, false);
    } else if (style === 'japanese') {
      // Samurai holds scabbard / twin blade guard
      addMesh(leftArm, GEO.box, vaults.steelDark, 1.0, 1.2, 7.5, 1.4, -4.4, -0.6, 0, 0.4, 0, false);
    } else {
      addMesh(leftArm, GEO.cyl6, vaults.bronze, 6.8, 1.3, 6.8, 3.8, -2.4, -1.2, 0, 0.3, Math.PI / 2);
      addMesh(leftArm, GEO.sphere, vaults.goldLeaf, 2.2, 2.2, 2.2, 4.3, -2.4, -1.2, 0, 0, 0, false);
    }
  }
  torso.add(leftArm);

  // ── 5. Right Arm + Civilization Weapon (Swings / Thrusts on Attack!) ──
  const rightArm = new THREE.Group();
  rightArm.position.set(0.4, 6.4, 4.1);
  addMesh(rightArm, GEO.capsuleSlim, armorMat, 2.6, 5.0, 2.6, 1.8, -1.8, 0.4, 0, 0, 0.65);
  addMesh(rightArm, GEO.sphere, skinMat, 1.8, 1.8, 1.8, 3.6, -2.8, 0.6, 0, 0, 0, false);

  if (weaponType === 'lance') {
    // Cavalry War Lance / Dragon Halberd / Royal Ngao!
    addMesh(rightArm, GEO.cyl8, vaults.wood, 1.1, 28, 1.1, 7.5, 4.5, 1.0, 0, 0, -0.95);
    addMesh(rightArm, GEO.cone4, vaults.steelBright, 2.6, 7.0, 1.8, 18.8, 12.2, 1.0, 0, 0, -0.95, false);
    addMesh(rightArm, GEO.plane, cloakMat, 4.8, 2.6, 1, 14.5, 8.2, 1.2, 0, 0, -0.95, false); // lance pennant!
  } else if (weaponType === 'spear') {
    if (style === 'siam') {
      // Gleaming Curved Thai Sword (ดาบไทย)
      addMesh(rightArm, GEO.box, vaults.steelBright, 11.5, 1.4, 0.6, 8.0, -0.5, 0.6, 0, 0, 0.38, false);
      addMesh(rightArm, GEO.box, vaults.goldLeaf, 2.2, 2.2, 1.2, 3.5, -2.6, 0.6, 0, 0, 0.38, false);
    } else if (style === 'japanese') {
      // Gleaming Samurai Katana
      addMesh(rightArm, GEO.box, vaults.steelBright, 13.5, 1.0, 0.5, 8.8, 0.2, 0.6, 0, 0, 0.42, false);
      addMesh(rightArm, GEO.cyl8, vaults.goldLeaf, 2.2, 0.6, 2.2, 3.6, -2.5, 0.6, 0, 0, 1.9, false);
    } else if (style === 'arabian') {
      // Curved Arabian Shamshir Scimitar
      addMesh(rightArm, GEO.box, vaults.steelBright, 11.0, 1.8, 0.6, 8.0, -0.4, 0.6, 0, 0, 0.45, false);
      addMesh(rightArm, GEO.box, vaults.goldLeaf, 2.6, 1.4, 1.2, 3.8, -2.6, 0.6, 0, 0, 0.45, false);
    } else {
      // Gleaming Imperial Spear / Halberd / Roman Pilum
      addMesh(rightArm, GEO.cyl8, vaults.wood, 0.9, 21, 0.9, 5.2, 3.5, 0.8, 0, 0, -0.42);
      addMesh(rightArm, GEO.cone4, vaults.steelBright, 2.4, 5.8, 1.8, 9.2, 12.2, 0.8, 0, 0, -0.42, false);
    }
  } else if (weaponType === 'rocket') {
    addMesh(rightArm, GEO.cyl8, vaults.steelDark, 3.2, 15, 3.2, 4.2, 0.6, 1.0, 0, 0, -Math.PI / 2, false);
    addMesh(rightArm, GEO.sphere, vaults.glowGold, 2.6, 2.6, 2.6, 12.0, 0.6, 1.0, 0, 0, 0, false);
  } else if (weaponType === 'sniper') {
    addMesh(rightArm, GEO.box, vaults.wood, 9, 1.6, 1.6, 4.5, -1.6, 0.8, 0, 0, 0.1, false);
    addMesh(rightArm, GEO.cyl8, vaults.steelBright, 1.3, 15, 1.3, 10.5, -1.0, 0.8, 0, 0, -Math.PI / 2, false);
  } else {
    addMesh(rightArm, GEO.box, vaults.goldLeaf, 5.5, 4.0, 4.0, 4.8, -2.0, 0.8, 0, 0, 0, false);
  }
  torso.add(rightArm);
  s.add(torso);

  s.userData = { leftLeg, rightLeg, leftArm, rightArm, torso, cape, isMounted };
  return s;
}

// ═════════════════════════════════════════════════════════════════════════════
// 3. SCULPTED REALISTIC 3D WARHORSE + ARMORED RIDER (VISIBLE HORSE BY HORSE!)
// ═════════════════════════════════════════════════════════════════════════════
function createWarhorseWithRider(vaults, style, fMat, cloakMat, factionColor, coatName = 'bay', scale = 1.0, isHeavy = false, isHero = false) {
  const root = new THREE.Group();
  root.scale.setScalar(scale);

  const coat = vaults.horseCoats[coatName] || vaults.horseCoats.bay;
  const maneMat = (coatName === 'white' || coatName === 'palomino') ? vaults.horseManeLight : vaults.horseManeDark;

  const horseBody = new THREE.Group();
  horseBody.position.set(0, 0, 0);
  root.add(horseBody);

  // ── Anatomical Horse Barrel, Muscular Chest & Rounded Hindquarters ──
  addMesh(horseBody, GEO.capsule, coat, 12.0, 14.5, 9.8, 0, 14.8, 0, 0, 0, Math.PI / 2);
  addMesh(horseBody, GEO.sphere, coat, 10.6, 10.8, 9.6, 6.8, 15.4, 0); // muscular chest
  addMesh(horseBody, GEO.sphere, coat, 10.8, 11.0, 9.8, -6.8, 15.6, 0); // muscular croup

  // ── Draped Civilization Cloth Caparison & Armored Barding ──
  const capMat = style === 'siam' ? vaults.siamSilk : fMat;
  if (isHeavy || isHero) {
    addMesh(horseBody, GEO.box, capMat, 17.5, 7.2, 10.6, 0, 13.2, 0);
    addMesh(horseBody, GEO.box, vaults.goldLeaf, 18.0, 1.5, 11.0, 0, 9.8, 0, 0, 0, 0, false);
    addMesh(horseBody, GEO.sphere, isHero ? vaults.goldLeaf : vaults.steelBright, 8.6, 7.6, 10.2, 8.2, 14.2, 0);
  }
  // Sculpted Leather & Gold Saddle
  addMesh(horseBody, GEO.box, vaults.leather, 9.5, 2.8, 9.8, -0.5, 19.6, 0);
  addMesh(horseBody, GEO.box, vaults.gold, 2.2, 3.8, 8.2, -4.6, 21.0, 0); // cantle back
  addMesh(horseBody, GEO.box, vaults.gold, 2.2, 3.4, 8.0, 3.8, 20.8, 0);  // pommel front

  // ── Gracefully Arched Equine Neck & Sculpted Head ──
  const neckHead = new THREE.Group();
  neckHead.position.set(8.6, 17.8, 0);
  // Muscular arched neck
  addMesh(neckHead, GEO.capsule, coat, 6.6, 10.5, 5.6, 2.4, 4.4, 0, 0, 0, -0.44);
  // Sculpted flowing mane crest along back of neck
  for (let i = 0; i < 4; i++) {
    addMesh(neckHead, GEO.box, maneMat, 2.8, 3.4, 1.8, 0.2 + i * 1.15, 2.5 + i * 2.2, 0, 0, 0, -0.45, false);
  }
  // Equine Head: Cranium + Tapered Muzzle + Pointed Ears + Glossy Eyes + Bridle!
  addMesh(neckHead, GEO.sphere, coat, 5.4, 5.0, 4.4, 5.4, 9.4, 0);
  addMesh(neckHead, GEO.capsuleSlim, coat, 4.6, 6.2, 3.4, 8.8, 7.4, 0, 0, 0, 1.12); // tapered snout/muzzle
  // Two crisp pointed upright horse ears!
  addMesh(neckHead, GEO.cone8, coat, 1.4, 3.2, 1.2, 4.4, 12.6, -1.4, -0.18, 0, -0.15, false);
  addMesh(neckHead, GEO.cone8, coat, 1.4, 3.2, 1.2, 4.4, 12.6, 1.4, 0.18, 0, -0.15, false);
  // Dark expressive eyes
  addMesh(neckHead, GEO.sphere, vaults.eyeDark, 0.9, 0.9, 0.9, 6.4, 9.8, -1.9, 0, 0, 0, false);
  addMesh(neckHead, GEO.sphere, vaults.eyeDark, 0.9, 0.9, 0.9, 6.4, 9.8, 1.9, 0, 0, 0, false);
  // Leather bridle & steel/gold Chanfron face armor
  addMesh(neckHead, GEO.box, vaults.leather, 6.5, 0.7, 4.2, 7.2, 8.2, 0, 0, 0, -0.42, false);
  if (isHeavy || isHero) {
    addMesh(neckHead, GEO.box, isHero ? vaults.goldLeaf : vaults.steelBright, 5.8, 1.6, 3.4, 7.6, 9.6, 0, 0, 0, -0.52, false);
  }
  horseBody.add(neckHead);

  // ── Flowing Articulated Horse Tail ──
  const tail = new THREE.Group();
  tail.position.set(-11.8, 16.4, 0);
  addMesh(tail, GEO.capsuleSlim, maneMat, 3.0, 8.5, 3.0, -2.4, -3.6, 0, 0, 0, -0.48, false);
  addMesh(tail, GEO.cone8, maneMat, 3.0, 6.2, 3.0, -4.4, -8.5, 0, 0, 0, -0.32, false);
  horseBody.add(tail);

  // ── 4 Articulated 2-Segment Galloping Horse Legs + Hooves! ──
  const makeHorseLeg = (lx, lz, isFront) => {
    const leg = new THREE.Group();
    leg.position.set(lx, 12.8, lz);
    // Upper muscular shoulder / gaskin
    addMesh(leg, GEO.capsuleSlim, coat, isFront ? 3.8 : 4.4, 6.2, isFront ? 3.8 : 4.4, 0, -3.2, 0);
    // Lower slim cannon bone
    addMesh(leg, GEO.capsuleSlim, coat, 2.4, 6.2, 2.4, isFront ? 0.2 : -0.3, -8.4, 0);
    // Crisp dark hoof!
    addMesh(leg, GEO.cyl8, vaults.hoof, 2.6, 2.0, 2.8, isFront ? 0.5 : 0.0, -11.8, 0);
    horseBody.add(leg);
    return leg;
  };
  const legs = [
    makeHorseLeg(7.4, -3.4, true),   // front-left
    makeHorseLeg(7.4, 3.4, true),    // front-right
    makeHorseLeg(-7.6, -3.4, false), // back-left
    makeHorseLeg(-7.6, 3.4, false)   // back-right
  ];

  // ── Full Sculpted Articulated Human Rider Seated in Saddle! ──
  const rider = createHumanSoldier(
    vaults, style, fMat, cloakMat, factionColor,
    isHero || isHeavy ? 'lance' : 'spear',
    isHero ? 1.05 : 0.92,
    true,
    isHero
  );
  rider.position.set(-0.8, 13.8, 0);
  horseBody.add(rider);

  root.userData = { horseBody, neckHead, tail, legs, rider };
  return root;
}

// ═════════════════════════════════════════════════════════════════════════════
// 4. SCULPTED 3D ROYAL SIAMESE WAR ELEPHANT (ช้างศึกทรงเครื่องอยุธยา!)
// ═════════════════════════════════════════════════════════════════════════════
function createWarElephantWithRider(vaults, fMat, cloakMat, factionColor, scale = 1.0, isHero = false) {
  const root = new THREE.Group();
  root.scale.setScalar(scale);

  const body = new THREE.Group();
  root.add(body);

  // Massive Sculpted Grey-Brown Elephant Torso & Domed Back
  addMesh(body, GEO.capsule, vaults.elephantSkin, 22, 20, 19, 0, 20, 0, 0, 0, Math.PI / 2);
  addMesh(body, GEO.sphere, vaults.elephantSkin, 19, 19, 18, 9.5, 22, 0);
  addMesh(body, GEO.sphere, vaults.elephantSkin, 18, 17, 17, -9.5, 19.5, 0);

  // Sculpted Elephant Head + Flapping Ears + S-Curved Trunk + Gleaming Ivory Tusks!
  const head = new THREE.Group();
  head.position.set(16.5, 24.5, 0);
  addMesh(head, GEO.sphere, vaults.elephantSkin, 14, 15, 13, 0, 0, 0);
  // Golden Siamese Head Armor Cloth (ผ้าปกกระพองช้างทองคำ)
  addMesh(head, GEO.box, vaults.siamSilk, 4.5, 11, 9.5, 5.2, 2.0, 0, 0, 0, 0.25);
  addMesh(head, GEO.box, vaults.goldLeaf, 5.0, 1.8, 10.2, 5.6, 5.5, 0, 0, 0, 0.25, false);

  // Twin Wide Articulated Flapping Ears
  const earL = addMesh(head, GEO.box, vaults.elephantEar, 2.2, 11, 8.5, -2.5, 0.5, -8.2, 0, 0.4, 0);
  const earR = addMesh(head, GEO.box, vaults.elephantEar, 2.2, 11, 8.5, -2.5, 0.5, 8.2, 0, -0.4, 0);

  // Articulated S-Curved Trunk!
  const trunk = new THREE.Group();
  trunk.position.set(6.5, -2.5, 0);
  addMesh(trunk, GEO.capsuleSlim, vaults.elephantSkin, 5.2, 9.5, 5.2, 2.5, -4.5, 0, 0, 0, 0.35);
  addMesh(trunk, GEO.capsuleSlim, vaults.elephantSkin, 3.6, 8.5, 3.6, 5.8, -10.5, 0, 0, 0, -0.35);
  head.add(trunk);

  // Twin Gleaming Curved Ivory Tusks with Gold War-Rings!
  for (const tz of [-4.2, 4.2]) {
    addMesh(head, GEO.cone8, vaults.ivory, 3.0, 14.5, 3.0, 10.5, -3.5, tz, 0, 0, -1.22);
    addMesh(head, GEO.torus, vaults.goldLeaf, 2.4, 2.4, 2.4, 9.5, -3.2, tz, 0, Math.PI / 2, 0, false);
  }
  // Eyes
  addMesh(head, GEO.sphere, vaults.eyeDark, 1.4, 1.4, 1.4, 4.5, 1.5, -5.6, 0, 0, 0, false);
  addMesh(head, GEO.sphere, vaults.eyeDark, 1.4, 1.4, 1.4, 4.5, 1.5, 5.6, 0, 0, 0, false);
  body.add(head);

  // 4 Thick Stomping Pillar Legs!
  const makeEleLeg = (lx, lz) => {
    const leg = new THREE.Group();
    leg.position.set(lx, 14.5, lz);
    addMesh(leg, GEO.cyl8, vaults.elephantSkin, 6.8, 15, 6.8, 0, -7.2, 0);
    addMesh(leg, GEO.cyl8, vaults.gold, 7.2, 2.0, 7.2, 0, -11.5, 0, 0, 0, 0, false); // golden anklets!
    body.add(leg);
    return leg;
  };
  const legs = [
    makeEleLeg(9.0, -6.4),
    makeEleLeg(9.0, 6.4),
    makeEleLeg(-9.5, -6.4),
    makeEleLeg(-9.5, 6.4)
  ];

  // Royal Embroidered Crimson & Gold Saddle Blanket + Golden Thai Howdah (กูบช้างทองคำ)!
  addMesh(body, GEO.box, vaults.siamSilk, 19, 11, 20.5, -1, 20.5, 0);
  addMesh(body, GEO.box, vaults.goldLeaf, 19.6, 2.2, 21.0, -1, 15.2, 0, 0, 0, 0, false);
  // Gilded Howdah Pavilion Seat
  addMesh(body, GEO.box, vaults.goldLeaf, 15, 5.5, 14, -1.5, 30.5, 0);
  for (const [px, pz] of [[-6, -6], [6, -6], [-6, 6], [6, 6]]) {
    addMesh(body, GEO.cyl8, vaults.goldLeaf, 1.5, 11, 1.5, px - 1.5, 36, pz);
  }
  // Royal Multi-Tiered Golden Chatra Umbrella (ฉัตรทอง)!
  if (isHero) {
    addMesh(body, GEO.cyl8, vaults.goldLeaf, 1.3, 24, 1.3, -8.5, 42, 0);
    addMesh(body, GEO.cone8, vaults.goldLeaf, 11, 3.5, 11, -8.5, 48, 0);
    addMesh(body, GEO.cone8, vaults.goldLeaf, 8, 3.2, 8, -8.5, 51.5, 0);
    addMesh(body, GEO.cone8, vaults.goldLeaf, 5, 3.0, 5, -8.5, 54.5, 0);
  }

  // Royal Siamese General Rider inside Howdah + Mahout on Neck!
  const general = createHumanSoldier(vaults, 'siam', fMat, cloakMat, factionColor, 'lance', 1.0, true, isHero);
  general.position.set(-1.5, 27.5, 0);
  body.add(general);

  const mahout = createHumanSoldier(vaults, 'siam', fMat, cloakMat, factionColor, 'spear', 0.8, true, false);
  mahout.position.set(11.0, 24.5, 0);
  body.add(mahout);

  root.userData = { elephantBody: body, earL, earR, trunk, legs, rider: general, isElephant: true };
  return root;
}

// ═════════════════════════════════════════════════════════════════════════════
// 5. ALL 18 3D REGIMENTS, CAVALRY SQUADRONS, WAR ELEPHANTS & HERO WARLORDS
// ═════════════════════════════════════════════════════════════════════════════
const CIV_HERO_COATS = {
  jade: 'chestnut',   // Red Hare (เซ็กเธาว์!)
  solar: 'white',     // Snow-white Roman Praetorian stallion
  crimson: 'black',   // Jet-black Gothic Destrier
  shogun: 'darkBay',  // Takeda dark warhorse
  sultan: 'dapple',   // Arabian dapple-grey stallion
  siam: 'bay'         // (Uses Royal War Elephant!)
};

export function buildUnitMesh(u, factionId, factionColor, factionAccent, vaults) {
  const root = new THREE.Group();
  const style = getCivStyle(factionId);
  const fMat = vaults.getFactionMat(factionColor, 0.34, 0.42);
  const cloakMat = vaults.getBannerMat(factionColor);

  let turret = null;
  let rotor = null;
  let flag = null;
  const soldiers = [];
  const horses = [];
  const elephants = [];

  // ── 1. LEGENDARY HERO WARLORD (ON SCULPTED WARHORSE OR ROYAL WAR ELEPHANT!) ──
  if (u.isHero) {
    const aura = new THREE.Mesh(
      new THREE.PlaneGeometry(60, 60),
      new THREE.MeshBasicMaterial({ map: vaults.selectRingTex, transparent: true, opacity: 0.72, depthWrite: false })
    );
    aura.rotation.x = -Math.PI / 2;
    aura.position.y = 1.2;
    root.add(aura);

    if (style === 'siam') {
      const ele = createWarElephantWithRider(vaults, fMat, cloakMat, factionColor, 1.08, true);
      root.add(ele);
      elephants.push(ele);
      flag = addBanner(root, vaults, factionColor, -14, 24, -7, 44, 15);
    } else {
      const coat = CIV_HERO_COATS[factionId] || 'chestnut';
      const horse = createWarhorseWithRider(vaults, style, fMat, cloakMat, factionColor, coat, 1.32, true, true);
      root.add(horse);
      horses.push(horse);
      flag = addBanner(root, vaults, factionColor, -14, 16, -6, 46, 16);
    }

    root.userData = { turret: null, flag, aura, horses, elephants, soldiers, isHero: true };
    return root;
  }

  switch (u.type) {
    // ── 2. INDIVIDUAL ARTICULATED HUMAN INFANTRY PLATOONS (5 DISTINCT SOLDIERS!) ──
    case 'rifle':
    case 'rocket':
    case 'engineer':
    case 'commando': {
      const wType = u.type === 'rocket' ? 'rocket' : (u.type === 'commando' ? 'sniper' : (u.type === 'engineer' ? 'eng' : 'spear'));
      const offsets = (u.type === 'commando' || u.type === 'engineer')
        ? [[8, 0], [-6, -9], [-6, 9]]
        : [[10, -7], [10, 7], [-5, -13], [-5, 0], [-5, 13]];
      for (let i = 0; i < offsets.length; i++) {
        const [ox, oz] = offsets[i];
        const s = createHumanSoldier(vaults, style, fMat, cloakMat, factionColor, wType, 0.96, false, i === 0);
        s.position.set(ox, 0, oz);
        root.add(s);
        soldiers.push(s);
      }
      flag = addBanner(root, vaults, factionColor, -13, 0, 0, 32, 11);
      break;
    }

    // ── 3. SCULPTED 3-HORSEMAN CAVALRY SQUADRONS (VISIBLE HORSES & RIDERS!) ──
    case 'scout':
    case 'cavalry':
    case 'samurai_cavalry':
    case 'mamluk_cavalry': {
      const isHeavy = u.type !== 'scout';
      const coats = u.type === 'mamluk_cavalry'
        ? ['white', 'dapple', 'palomino']
        : (u.type === 'samurai_cavalry' ? ['black', 'darkBay', 'chestnut'] : ['bay', 'chestnut', 'dapple']);
      const vForm = [[11, 0], [-10, -13], [-10, 13]];
      const horseScale = isHeavy ? 0.96 : 0.86;
      for (let i = 0; i < 3; i++) {
        const [ox, oz] = vForm[i];
        const h = createWarhorseWithRider(vaults, style, fMat, cloakMat, factionColor, coats[i], horseScale, isHeavy, i === 0 && isHeavy);
        h.position.set(ox, 0, oz);
        h.userData.phaseOffset = i * 1.9;
        root.add(h);
        horses.push(h);
      }
      flag = addBanner(root, vaults, factionColor, -16, 12, 0, 34, 12);
      break;
    }

    // ── 4. SIAM UNIQUE ELITE: ROYAL ARMORED WAR ELEPHANT ──
    case 'war_elephant': {
      const ele = createWarElephantWithRider(vaults, fMat, cloakMat, factionColor, 1.0, false);
      root.add(ele);
      elephants.push(ele);
      flag = addBanner(root, vaults, factionColor, -14, 22, -6, 38, 13);
      break;
    }

    // ── 5. HARVESTER, ARMORED VEHICLES, SIEGE ARTILLERY & GUNSHIP ──
    case 'harvester': {
      addMesh(root, GEO.box, vaults.steelDark, 30, 8, 22, 0, 5, 0);
      addMesh(root, GEO.box, fMat, 22, 11, 18, -3, 13, 0);
      addMesh(root, GEO.box, vaults.goldLeaf, 10, 9, 20, 12, 9, 0, 0, 0, 0.25);
      const cargo = addMesh(root, GEO.box, vaults.glowGold, 14, 7, 13, -5, 19, 0, 0, 0, 0, false);
      root.userData.cargo = cargo;
      break;
    }

    case 'tank':
    case 'heavy_tank': {
      const sc = u.type === 'heavy_tank' ? 1.24 : 1.0;
      addMesh(root, GEO.box, vaults.steelDark, 28 * sc, 7 * sc, 21 * sc, 0, 4.5 * sc, 0);
      addMesh(root, GEO.box, fMat, 24 * sc, 7 * sc, 16 * sc, 0, 10.5 * sc, 0);
      addMesh(root, GEO.box, vaults.gold, 25 * sc, 2.2 * sc, 17 * sc, 0, 13 * sc, 0);
      turret = new THREE.Group();
      turret.position.set(0, 15 * sc, 0);
      addMesh(turret, GEO.box, fMat, 15 * sc, 7 * sc, 13 * sc, -1, 3.5 * sc, 0);
      addMesh(turret, GEO.cyl8, vaults.steelDark, 3.2 * sc, 22 * sc, 3.2 * sc, 13 * sc, 4 * sc, 0, 0, 0, -Math.PI / 2);
      addMesh(turret, GEO.cyl8, vaults.goldLeaf, 4.4 * sc, 4 * sc, 4.4 * sc, 22 * sc, 4 * sc, 0, 0, 0, -Math.PI / 2);
      root.add(turret);
      if (u.type === 'heavy_tank') flag = addBanner(root, vaults, factionColor, -14, 12, -8, 28, 10);
      break;
    }

    case 'apocalypse_tank': {
      addMesh(root, GEO.box, vaults.steelDark, 36, 9, 28, 0, 5.5, 0);
      addMesh(root, GEO.box, fMat, 30, 10, 22, 0, 13.5, 0);
      addMesh(root, GEO.box, vaults.goldLeaf, 32, 3, 24, 0, 17.5, 0);
      turret = new THREE.Group();
      turret.position.set(-1, 20, 0);
      addMesh(turret, GEO.box, fMat, 20, 10, 19, -1, 5, 0);
      addMesh(turret, GEO.cyl8, vaults.steelDark, 3.8, 28, 3.8, 16, 6, -4.5, 0, 0, -Math.PI / 2);
      addMesh(turret, GEO.cyl8, vaults.steelDark, 3.8, 28, 3.8, 16, 6, 4.5, 0, 0, -Math.PI / 2);
      addMesh(turret, GEO.box, vaults.bronze, 10, 6, 5, -4, 9, -11);
      addMesh(turret, GEO.box, vaults.bronze, 10, 6, 5, -4, 9, 11);
      root.add(turret);
      flag = addBanner(root, vaults, factionColor, -16, 16, -9, 32, 11);
      break;
    }

    case 'artillery': {
      addMesh(root, GEO.box, vaults.steelDark, 28, 7, 20, 0, 4.5, 0);
      addMesh(root, GEO.box, vaults.wood, 24, 7, 16, 0, 10.5, 0);
      turret = new THREE.Group();
      turret.position.set(-2, 15, 0);
      addMesh(turret, GEO.box, fMat, 14, 9, 14, -2, 4, 0);
      addMesh(turret, GEO.cyl8, vaults.bronze, 5.5, 28, 5.5, 11, 11, 0, 0, 0, -Math.PI / 2 + 0.55);
      addMesh(turret, GEO.cyl8, vaults.goldLeaf, 7, 4, 7, 21, 18, 0, 0, 0, -Math.PI / 2 + 0.55);
      root.add(turret);
      break;
    }

    case 'prism_tank': {
      addMesh(root, GEO.box, vaults.marble, 28, 7, 20, 0, 4.5, 0);
      addMesh(root, GEO.box, fMat, 24, 7, 16, 0, 10.5, 0);
      turret = new THREE.Group();
      turret.position.set(0, 16, 0);
      addMesh(turret, GEO.cyl6, vaults.goldLeaf, 13, 6, 13, 0, 3, 0);
      addMesh(turret, GEO.octa, vaults.glowCyan, 10, 14, 10, 2, 12, 0, 0, 0, 0, false);
      root.add(turret);
      break;
    }

    case 'zhuge_rocket': {
      addMesh(root, GEO.box, vaults.wood, 28, 7, 20, 0, 5, 0);
      addMesh(root, GEO.box, fMat, 24, 7, 16, 0, 11, 0);
      turret = new THREE.Group();
      turret.position.set(0, 16, 0);
      addMesh(turret, GEO.box, vaults.lacquerRed, 18, 11, 16, 0, 7, 0, 0, 0, 0.38);
      addMesh(turret, GEO.box, vaults.goldLeaf, 19, 12, 2, 0, 7, 8, 0, 0, 0.38);
      addMesh(turret, GEO.box, vaults.goldLeaf, 19, 12, 2, 0, 7, -8, 0, 0, 0.38);
      for (const rz of [-4, 0, 4]) {
        addMesh(turret, GEO.sphere, vaults.glowGold, 3.2, 3.2, 3.2, 9.5, 11, rz, 0, 0, 0, false);
      }
      root.add(turret);
      flag = addBanner(root, vaults, factionColor, -13, 12, 0, 28, 10);
      break;
    }

    case 'chopper': {
      const body = new THREE.Group();
      body.position.y = 46;
      addMesh(body, GEO.box, fMat, 26, 9, 11, 0, 0, 0);
      addMesh(body, GEO.cone8, vaults.glowCyan, 9, 12, 9, 16, -1, 0, 0, 0, -Math.PI / 2, false);
      addMesh(body, GEO.box, vaults.steel, 22, 4, 4, -18, 1, 0);
      addMesh(body, GEO.box, vaults.goldLeaf, 8, 2.2, 26, 2, -2, 0);
      addMesh(body, GEO.cyl8, vaults.steelDark, 3, 12, 3, 5, -3.5, -11, 0, 0, -Math.PI / 2);
      addMesh(body, GEO.cyl8, vaults.steelDark, 3, 12, 3, 5, -3.5, 11, 0, 0, -Math.PI / 2);
      rotor = new THREE.Group();
      rotor.position.set(0, 7, 0);
      addMesh(rotor, GEO.box, vaults.steelDark, 44, 1.2, 3.2, 0, 0, 0, 0, 0, 0, false);
      addMesh(rotor, GEO.box, vaults.steelDark, 3.2, 1.2, 44, 0, 0, 0, 0, 0, 0, false);
      body.add(rotor);
      root.add(body);
      const shadowDisc = new THREE.Mesh(
        new THREE.CircleGeometry(15, 16),
        new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.32, depthWrite: false })
      );
      shadowDisc.rotation.x = -Math.PI / 2;
      shadowDisc.position.y = 0.8;
      root.add(shadowDisc);
      break;
    }

    default: {
      addMesh(root, GEO.box, fMat, 18, 12, 14, 0, 6, 0);
      break;
    }
  }

  Object.assign(root.userData, { turret, rotor, flag, soldiers, horses, elephants, isHero: false });
  return root;
}
