// Sculpted Multi-Part 3D Models for Imperial Three Kingdoms × Tactical War Citadels, Regiments & War Machines
import * as THREE from '../../vendor/three/three.module.min.js';
import { TILE_SIZE } from '../config/catalog.js';

// Shared primitive geometries (cached once for blazing 60 FPS even with 120+ units & buildings)
const GEO = {
  box: new THREE.BoxGeometry(1, 1, 1),
  cyl: new THREE.CylinderGeometry(0.5, 0.5, 1, 10),
  cyl6: new THREE.CylinderGeometry(0.5, 0.5, 1, 6),
  cone4: new THREE.ConeGeometry(0.75, 1, 4),
  cone8: new THREE.ConeGeometry(0.55, 1, 8),
  sphere: new THREE.SphereGeometry(0.5, 12, 10),
  octa: new THREE.OctahedronGeometry(0.5, 0),
  torus: new THREE.TorusGeometry(0.5, 0.1, 8, 18),
  plane: new THREE.PlaneGeometry(1, 1)
};
GEO.cone4.rotateY(Math.PI / 4); // align pyramid faces with cardinal axes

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

// Helper: Imperial Pagoda Curved-Eave Roof Tier
function addPagodaRoof(parent, roofMat, goldMat, w, d, h, yBase) {
  const g = new THREE.Group();
  g.position.y = yBase;
  // Lower sweeping eave skirt
  addMesh(g, GEO.cone4, roofMat, w * 1.16, h * 0.52, d * 1.16, 0, h * 0.24, 0);
  // Upper steeper tiled crown
  addMesh(g, GEO.cone4, roofMat, w * 0.86, h * 0.72, d * 0.86, 0, h * 0.64, 0);
  // Golden ridge beam + upturned corner finials
  addMesh(g, GEO.box, goldMat, w * 0.42, h * 0.14, d * 0.1, 0, h * 0.94, 0);
  const corners = [[-1, -1], [1, -1], [-1, 1], [1, 1]];
  for (const [cx, cz] of corners) {
    addMesh(g, GEO.cone8, goldMat, w * 0.08, h * 0.26, d * 0.08, cx * w * 0.48, h * 0.16, cz * d * 0.48, 0, 0, -cx * 0.35, false);
  }
  parent.add(g);
  return g;
}

// Helper: Fluttering 3D Imperial Banner
function addBanner(parent, vaults, factionColor, x, y, z, height = 34, width = 10) {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  addMesh(g, GEO.cyl, vaults.gold, 1.3, height, 1.3, 0, height * 0.5, 0, 0, 0, 0, true);
  addMesh(g, GEO.sphere, vaults.gold, 2.8, 2.8, 2.8, 0, height + 1, 0, 0, 0, 0, false);
  const flag = addMesh(g, GEO.plane, vaults.getBannerMat(factionColor), width, height * 0.52, 1, width * 0.5 + 0.5, height * 0.72, 0, 0, 0, 0, true);
  // Gold trim strip on flag
  addMesh(g, GEO.plane, vaults.gold, width * 0.18, height * 0.52, 1, width * 0.15 + 0.5, height * 0.72, 0.15, 0, 0, 0, false);
  g.userData.flag = flag;
  parent.add(g);
  return g;
}

// Helper: Warm Brazier Torch
function addBrazier(parent, vaults, x, y, z, scale = 1) {
  addMesh(parent, GEO.cyl6, vaults.bronze, 4 * scale, 5 * scale, 4 * scale, x, y + 2.5 * scale, z, 0, 0, 0, false);
  const flame = addMesh(parent, GEO.octa, vaults.glowGold, 3.8 * scale, 5.5 * scale, 3.8 * scale, x, y + 6.5 * scale, z, 0, 0, 0, false);
  return flame;
}

// ═════════════════════════════════════════════════════════════════════════════
// 1. ALL 16 IMPERIAL 3D BUILDINGS
// ═════════════════════════════════════════════════════════════════════════════
export function buildBuildingMesh(b, factionId, factionColor, vaults) {
  const root = new THREE.Group();
  const bw = b.w * TILE_SIZE;
  const bh = b.h * TILE_SIZE;
  const fMat = vaults.getFactionMat(factionColor, 0.35, 0.42);
  const roofMat = vaults.roofs[factionId] || vaults.roofs.neutral;
  const flags = [];
  const flames = [];
  const spinners = [];
  const glowParts = [];
  let turret = null;
  let gateDoor = null;

  // Ground stone foundation terrace for almost all buildings
  if (b.type !== 'wall' && b.type !== 'gate') {
    addMesh(root, GEO.box, vaults.stoneDark, bw * 0.94, 5, bh * 0.94, 0, 2.5, 0);
    addMesh(root, GEO.box, vaults.stone, bw * 0.88, 3, bh * 0.88, 0, 6.2, 0);
  }

  switch (b.type) {
    case 'hq': {
      // Grand Three Kingdoms Imperial Citadel Palace!
      // Outer fortified rampart courtyard walls + 4 corner watch-bastions
      const cw = bw * 0.86, cd = bh * 0.86;
      addMesh(root, GEO.box, vaults.stone, cw, 12, 8, 0, 12, -cd * 0.46);
      addMesh(root, GEO.box, vaults.stone, cw * 0.34, 12, 8, -cw * 0.33, 12, cd * 0.46);
      addMesh(root, GEO.box, vaults.stone, cw * 0.34, 12, 8, cw * 0.33, 12, cd * 0.46);
      addMesh(root, GEO.box, vaults.stone, 8, 12, cd, -cw * 0.46, 12, 0);
      addMesh(root, GEO.box, vaults.stone, 8, 12, cd, cw * 0.46, 12, 0);
      // 4 Corner Guard Towers
      for (const [cx, cz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
        addMesh(root, GEO.box, vaults.stoneDark, 15, 22, 15, cx * cw * 0.44, 16, cz * cd * 0.44);
        addPagodaRoof(root, roofMat, vaults.gold, 19, 19, 10, 27);
        const rLast = root.children[root.children.length - 1];
        rLast.position.set(cx * cw * 0.44, 27, cz * cd * 0.44);
      }
      // Central Raised Grand Palace Hall (Tier 1)
      addMesh(root, GEO.box, vaults.lacquerRed, bw * 0.56, 18, bh * 0.46, 0, 17, -4);
      // Crimson front pillars
      for (let i = -2; i <= 2; i++) {
        addMesh(root, GEO.cyl, vaults.gold, 2.2, 18, 2.2, i * 12, 17, bh * 0.21);
      }
      addPagodaRoof(root, roofMat, vaults.gold, bw * 0.68, bh * 0.58, 16, 26);

      // Upper Imperial Throne Pavilion (Tier 2)
      addMesh(root, GEO.box, fMat, bw * 0.34, 14, bh * 0.28, 0, 44, -4);
      addPagodaRoof(root, roofMat, vaults.gold, bw * 0.44, bh * 0.38, 16, 51);

      // Golden Imperial Spire Crown
      addMesh(root, GEO.cyl, vaults.gold, 3, 12, 3, 0, 71, -4);
      const orb = addMesh(root, GEO.octa, vaults.glowGold, 7, 9, 7, 0, 79, -4, 0, 0, 0, false);
      spinners.push(orb);
      glowParts.push(orb);

      // Royal War Banners & Entrance Braziers
      flags.push(addBanner(root, vaults, factionColor, -cw * 0.22, 16, cd * 0.46, 36, 13));
      flags.push(addBanner(root, vaults, factionColor, cw * 0.22, 16, cd * 0.46, 36, 13));
      flames.push(addBrazier(root, vaults, -14, 7, cd * 0.48, 1.1));
      flames.push(addBrazier(root, vaults, 14, 7, cd * 0.48, 1.1));
      break;
    }

    case 'power': {
      // Imperial Hydro-Wind / Arc Power Pavilion
      addMesh(root, GEO.box, vaults.stone, bw * 0.72, 16, bh * 0.72, 0, 15, 0);
      addMesh(root, GEO.box, fMat, bw * 0.64, 4, bh * 0.64, 0, 24, 0);
      addPagodaRoof(root, roofMat, vaults.gold, bw * 0.76, bh * 0.76, 12, 26);
      // Twin glowing energy chimneys/turbines
      for (const sx of [-16, 16]) {
        addMesh(root, GEO.cyl, vaults.steel, 11, 28, 11, sx, 22, -10);
        const core = addMesh(root, GEO.cyl, vaults.glowCyan, 7, 7, 7, sx, 38, -10, 0, 0, 0, false);
        glowParts.push(core);
      }
      const rotor = new THREE.Group();
      rotor.position.set(0, 42, 6);
      addMesh(rotor, GEO.torus, vaults.gold, 14, 14, 14, 0, 0, 0, Math.PI / 2, 0, 0, false);
      addMesh(rotor, GEO.octa, vaults.glowCyan, 7, 7, 7, 0, 0, 0, 0, 0, 0, false);
      root.add(rotor);
      spinners.push(rotor);
      break;
    }

    case 'reactor': {
      // Celestial Fusion Core Sanctum
      addMesh(root, GEO.cyl6, vaults.stoneDark, bw * 0.76, 16, bh * 0.76, 0, 15, 0);
      addMesh(root, GEO.cyl6, fMat, bw * 0.56, 10, bh * 0.56, 0, 26, 0);
      // 4 Buttress bronze arches
      for (let i = 0; i < 4; i++) {
        const ang = (i * Math.PI) / 2;
        addMesh(root, GEO.box, vaults.bronze, 6, 30, 10, Math.cos(ang) * 24, 26, Math.sin(ang) * 24, 0, -ang, 0);
      }
      const ringA = addMesh(root, GEO.torus, vaults.gold, 22, 22, 22, 0, 40, 0, 0.5, 0, 0, false);
      const ringB = addMesh(root, GEO.torus, vaults.gold, 17, 17, 17, 0, 40, 0, -0.5, 1.2, 0, false);
      const sunCore = addMesh(root, GEO.sphere, vaults.glowCyan, 12, 12, 12, 0, 40, 0, 0, 0, 0, false);
      spinners.push(ringA, ringB);
      glowParts.push(sunCore);
      break;
    }

    case 'refinery': {
      // Imperial Ore Smelter & Treasury Foundry
      addMesh(root, GEO.box, vaults.stone, bw * 0.45, 22, bh * 0.72, -bw * 0.22, 18, 0);
      addPagodaRoof(root, roofMat, vaults.gold, bw * 0.52, bh * 0.78, 12, 29);
      // Glowing molten furnace hearth
      const furnace = addMesh(root, GEO.box, vaults.glowGold, 16, 10, 10, -bw * 0.22, 13, bh * 0.35, 0, 0, 0, false);
      glowParts.push(furnace);
      // Tall twin smelter chimneys
      addMesh(root, GEO.cyl, vaults.steelDark, 9, 40, 9, -bw * 0.34, 28, -bh * 0.22);
      addMesh(root, GEO.cyl, vaults.steelDark, 8, 34, 8, -bw * 0.14, 25, -bh * 0.24);
      // Unloading dock pad on the right
      addMesh(root, GEO.box, vaults.steel, bw * 0.38, 4, bh * 0.64, bw * 0.22, 9, 0);
      addMesh(root, GEO.box, vaults.gold, bw * 0.34, 2, 4, bw * 0.22, 12, -bh * 0.26);
      addMesh(root, GEO.box, vaults.gold, bw * 0.34, 2, 4, bw * 0.22, 12, bh * 0.26);
      // Ore pile
      addMesh(root, GEO.cone8, vaults.gold, 16, 11, 16, bw * 0.22, 15, -4);
      flags.push(addBanner(root, vaults, factionColor, bw * 0.38, 8, -bh * 0.34, 30, 10));
      break;
    }

    case 'barracks': {
      // Three Kingdoms Military Drill Compound
      addMesh(root, GEO.box, vaults.lacquerRed, bw * 0.72, 16, bh * 0.62, 0, 15, -6);
      addPagodaRoof(root, roofMat, vaults.gold, bw * 0.84, bh * 0.74, 14, 23);
      // Arched garrison doorway
      addMesh(root, GEO.box, vaults.steelDark, 18, 13, 6, 0, 13, bh * 0.26);
      addMesh(root, GEO.box, vaults.gold, 22, 3, 7, 0, 20, bh * 0.26);
      // Watch drum + banners
      addMesh(root, GEO.cyl, vaults.lacquerRed, 9, 6, 9, -22, 11, bh * 0.34, Math.PI / 2, 0, 0);
      flags.push(addBanner(root, vaults, factionColor, 26, 8, bh * 0.32, 34, 12));
      flames.push(addBrazier(root, vaults, -14, 7, bh * 0.36, 0.9));
      flames.push(addBrazier(root, vaults, 14, 7, bh * 0.36, 0.9));
      break;
    }

    case 'factory': {
      // Grand Imperial War-Foundry & Siege Workshop
      addMesh(root, GEO.box, vaults.stone, bw * 0.82, 22, bh * 0.74, 0, 18, -2);
      addMesh(root, GEO.box, fMat, bw * 0.84, 5, bh * 0.76, 0, 29, -2);
      addPagodaRoof(root, roofMat, vaults.gold, bw * 0.9, bh * 0.8, 14, 32);
      // Giant armored rollout ramp & bay doors
      addMesh(root, GEO.box, vaults.steelDark, bw * 0.42, 16, 8, 0, 15, bh * 0.36);
      addMesh(root, GEO.box, vaults.bronze, bw * 0.48, 3, 14, 0, 8, bh * 0.42);
      // Overhead crane gantry
      addMesh(root, GEO.box, vaults.steel, bw * 0.14, 28, 10, -bw * 0.36, 22, bh * 0.24);
      addMesh(root, GEO.box, vaults.steel, bw * 0.14, 28, 10, bw * 0.36, 22, bh * 0.24);
      addMesh(root, GEO.box, vaults.gold, bw * 0.84, 4, 6, 0, 36, bh * 0.24);
      flags.push(addBanner(root, vaults, factionColor, -bw * 0.4, 8, bh * 0.34, 34, 11));
      flags.push(addBanner(root, vaults, factionColor, bw * 0.4, 8, bh * 0.34, 34, 11));
      break;
    }

    case 'radar': {
      // Imperial Astronomical Observatory & Radar Pagoda
      addMesh(root, GEO.cyl6, vaults.stone, bw * 0.68, 22, bh * 0.68, 0, 18, 0);
      addPagodaRoof(root, roofMat, vaults.gold, bw * 0.74, bh * 0.74, 10, 29);
      // Spinning golden celestial armillary / radar array
      const dish = new THREE.Group();
      dish.position.set(0, 46, 0);
      addMesh(dish, GEO.torus, vaults.gold, 22, 22, 22, 0, 0, 0, 0.6, 0, 0);
      addMesh(dish, GEO.torus, vaults.bronze, 16, 16, 16, 0, 0, 0, -0.6, Math.PI / 3, 0);
      const lens = addMesh(dish, GEO.octa, vaults.glowCyan, 7, 7, 7, 0, 0, 0, 0, 0, 0, false);
      root.add(dish);
      spinners.push(dish);
      glowParts.push(lens);
      break;
    }

    case 'helipad': {
      // Elevated Sky-Citadel Landing Platform
      addMesh(root, GEO.cyl6, vaults.stoneDark, bw * 0.88, 12, bh * 0.88, 0, 12, 0);
      addMesh(root, GEO.cyl, vaults.steel, bw * 0.76, 3, bh * 0.76, 0, 19, 0);
      addMesh(root, GEO.torus, vaults.gold, bw * 0.62, bw * 0.62, bw * 0.62, 0, 21, 0, Math.PI / 2, 0, 0, false);
      // 4 beacon lanterns
      for (const [cx, cz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
        const bcn = addMesh(root, GEO.sphere, vaults.glowGold, 4, 4, 4, cx * 28, 23, cz * 28, 0, 0, 0, false);
        glowParts.push(bcn);
      }
      break;
    }

    case 'tech_center': {
      // Grand War Academy & Imperial Library (Tier 3)
      addMesh(root, GEO.box, vaults.stone, bw * 0.84, 18, bh * 0.76, 0, 16, 0);
      addMesh(root, GEO.box, vaults.lacquerRed, bw * 0.66, 16, bh * 0.56, 0, 32, 0);
      addPagodaRoof(root, roofMat, vaults.gold, bw * 0.9, bh * 0.82, 12, 25);
      addPagodaRoof(root, roofMat, vaults.gold, bw * 0.72, bh * 0.62, 16, 40);
      const holo = addMesh(root, GEO.octa, vaults.glowCyan, 12, 16, 12, 0, 66, 0, 0, 0, 0, false);
      spinners.push(holo);
      glowParts.push(holo);
      flags.push(addBanner(root, vaults, factionColor, -bw * 0.4, 8, bh * 0.35, 36, 12));
      flags.push(addBanner(root, vaults, factionColor, bw * 0.4, 8, bh * 0.35, 36, 12));
      break;
    }

    case 'superweapon': {
      // Monumental Imperial Doomsday Citadel / Dragon Altar
      addMesh(root, GEO.cyl6, vaults.stoneDark, bw * 0.92, 16, bh * 0.92, 0, 14, 0);
      addMesh(root, GEO.cyl6, vaults.stone, bw * 0.72, 14, bh * 0.72, 0, 26, 0);
      // 4 colossal bronze obelisk pylons
      for (let i = 0; i < 4; i++) {
        const ang = (i * Math.PI) / 2 + Math.PI / 4;
        addMesh(root, GEO.box, vaults.bronze, 10, 48, 10, Math.cos(ang) * 36, 36, Math.sin(ang) * 36);
        addMesh(root, GEO.cone4, vaults.gold, 12, 12, 12, Math.cos(ang) * 36, 65, Math.sin(ang) * 36);
      }
      const swMat = factionId === 'solar' ? vaults.glowCyan : (factionId === 'crimson' ? vaults.glowCrimson : vaults.glowGold);
      const coreRing = addMesh(root, GEO.torus, vaults.gold, 34, 34, 34, 0, 44, 0, Math.PI / 2, 0, 0);
      const coreOrb = addMesh(root, GEO.octa, swMat, 18, 24, 18, 0, 52, 0, 0, 0, 0, false);
      spinners.push(coreRing, coreOrb);
      glowParts.push(coreOrb);
      break;
    }

    case 'wall': {
      // Heavy Crenellated 3D Fortress Stone Rampart Wall
      addMesh(root, GEO.box, vaults.stone, bw * 0.98, 22, bh * 0.98, 0, 11, 0);
      addMesh(root, GEO.box, vaults.stoneDark, bw * 1.04, 4, bh * 1.04, 0, 22, 0);
      // Crenellations / battlements on top
      for (const [cx, cz] of [[-0.32, -0.32], [0.32, -0.32], [-0.32, 0.32], [0.32, 0.32]]) {
        addMesh(root, GEO.box, vaults.stone, bw * 0.28, 6, bh * 0.28, cx * bw, 27, cz * bh);
      }
      // Subtle faction iron shield strip
      addMesh(root, GEO.box, fMat, bw * 0.45, 5, bh * 1.02, 0, 14, 0, 0, 0, 0, false);
      break;
    }

    case 'gate': {
      // Towering Imperial Gatehouse with Sliding Portcullis
      addMesh(root, GEO.box, vaults.stone, 18, 30, bh * 0.96, -bw * 0.38, 15, 0);
      addMesh(root, GEO.box, vaults.stone, 18, 30, bh * 0.96, bw * 0.38, 15, 0);
      // Overhead bridge & pagoda gate roof
      addMesh(root, GEO.box, vaults.lacquerRed, bw * 0.96, 10, bh * 0.84, 0, 32, 0);
      addPagodaRoof(root, roofMat, vaults.gold, bw * 1.06, bh * 0.96, 13, 37);
      // Sliding iron/bronze gate slab
      gateDoor = addMesh(root, GEO.box, vaults.bronze, bw * 0.56, 22, 8, 0, 12, 0);
      flames.push(addBrazier(root, vaults, -bw * 0.38, 28, bh * 0.45, 0.8));
      flames.push(addBrazier(root, vaults, bw * 0.38, 28, bh * 0.45, 0.8));
      break;
    }

    case 'pillbox': {
      // Armored Guard Watchtower / Bastion
      addMesh(root, GEO.cyl6, vaults.stone, 30, 18, 30, 0, 15, 0);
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
      // Anti-Air / Armor Rocket Bastion
      addMesh(root, GEO.cyl6, vaults.stone, 32, 16, 32, 0, 14, 0);
      turret = new THREE.Group();
      turret.position.set(0, 25, 0);
      addMesh(turret, GEO.box, fMat, 18, 12, 18, 0, 4, 0);
      addMesh(turret, GEO.box, vaults.bronze, 22, 10, 16, 6, 10, 0, 0, 0, 0.35);
      addMesh(turret, GEO.cyl, vaults.glowGold, 4, 6, 4, 16, 14, -4, 0, 0, Math.PI / 2 - 0.35, false);
      addMesh(turret, GEO.cyl, vaults.glowGold, 4, 6, 4, 16, 14, 4, 0, 0, Math.PI / 2 - 0.35, false);
      root.add(turret);
      break;
    }

    case 'prism_tower': {
      // Solar Vanguard Crystal Prism Obelisk
      addMesh(root, GEO.cyl6, vaults.stone, 30, 16, 30, 0, 14, 0);
      addMesh(root, GEO.cyl, vaults.steel, 14, 34, 14, 0, 34, 0);
      addMesh(root, GEO.torus, vaults.gold, 16, 16, 16, 0, 42, 0, Math.PI / 2, 0, 0);
      const crystal = addMesh(root, GEO.octa, vaults.glowCyan, 14, 22, 14, 0, 58, 0, 0, 0, 0, false);
      spinners.push(crystal);
      glowParts.push(crystal);
      break;
    }

    case 'tesla_coil': {
      // Crimson Syndicate Lightning Spire
      addMesh(root, GEO.cyl6, vaults.stoneDark, 32, 16, 32, 0, 14, 0);
      addMesh(root, GEO.cyl, vaults.steelDark, 12, 36, 12, 0, 34, 0);
      addMesh(root, GEO.torus, vaults.bronze, 22, 22, 22, 0, 32, 0, Math.PI / 2, 0, 0);
      addMesh(root, GEO.torus, vaults.gold, 16, 16, 16, 0, 44, 0, Math.PI / 2, 0, 0);
      const coilOrb = addMesh(root, GEO.sphere, vaults.glowCyan, 11, 11, 11, 0, 56, 0, 0, 0, 0, false);
      glowParts.push(coilOrb);
      break;
    }

    case 'flame_tower': {
      // Jade Dynasty Dragon Flame Pagoda Tower
      addMesh(root, GEO.cyl6, vaults.stone, 30, 22, 30, 0, 17, 0);
      addPagodaRoof(root, roofMat, vaults.gold, 34, 34, 11, 28);
      turret = new THREE.Group();
      turret.position.set(0, 40, 0);
      addMesh(turret, GEO.cyl, vaults.bronze, 12, 12, 12, 0, 3, 0);
      addMesh(turret, GEO.cone8, vaults.gold, 10, 18, 10, 12, 5, 0, 0, 0, -Math.PI / 2);
      const jet = addMesh(turret, GEO.octa, vaults.glowGold, 6, 6, 6, 21, 5, 0, 0, 0, 0, false);
      glowParts.push(jet);
      root.add(turret);
      break;
    }

    case 'howitzer': {
      // Fortress Siege Cannon Bastion
      addMesh(root, GEO.box, vaults.stone, bw * 0.82, 18, bh * 0.82, 0, 15, 0);
      addMesh(root, GEO.cyl, vaults.stoneDark, bw * 0.62, 6, bh * 0.62, 0, 26, 0);
      turret = new THREE.Group();
      turret.position.set(0, 31, 0);
      addMesh(turret, GEO.box, fMat, 30, 14, 24, -2, 6, 0);
      addMesh(turret, GEO.cyl, vaults.steelDark, 9, 44, 9, 20, 14, 0, 0, 0, -Math.PI / 2 + 0.42);
      addMesh(turret, GEO.cyl, vaults.gold, 11, 6, 11, 36, 21, 0, 0, 0, -Math.PI / 2 + 0.42);
      root.add(turret);
      break;
    }

    case 'oil_derrick': {
      // Strategic Resource Pump / Imperial Mine Derrick
      addMesh(root, GEO.box, vaults.stoneDark, bw * 0.78, 8, bh * 0.78, 0, 10, 0);
      // 4 angled lattice steel legs
      for (const [cx, cz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
        addMesh(root, GEO.box, vaults.steel, 4, 44, 4, cx * 16, 30, cz * 16, cz * 0.16, 0, -cx * 0.16);
      }
      addMesh(root, GEO.box, fMat, 22, 8, 22, 0, 50, 0);
      const pump = addMesh(root, GEO.box, vaults.gold, 34, 5, 6, 0, 32, 0);
      spinners.push(pump);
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
    levelMark: null,
    lastLevel: 1,
    lastOwner: b.owner
  };
  return root;
}

// ═════════════════════════════════════════════════════════════════════════════
// 2. ALL 14 3D REGIMENTS, WAR MACHINES & WARLORD HEROES
// ═════════════════════════════════════════════════════════════════════════════
function addSoldier(parent, vaults, armorMat, cloakMat, x, z, weaponType = 'spear') {
  const s = new THREE.Group();
  s.position.set(x, 0, z);
  // Armored torso + helmet
  addMesh(s, GEO.cyl, armorMat, 5.2, 9.5, 5.2, 0, 5.5, 0);
  addMesh(s, GEO.sphere, vaults.steel, 4.4, 4.2, 4.4, 0, 11.8, 0);
  addMesh(s, GEO.cone8, vaults.gold, 3.2, 3.5, 3.2, 0, 14.5, 0, 0, 0, 0, false);
  // Flowing cape
  addMesh(s, GEO.box, cloakMat, 5, 7.5, 1.5, -2.5, 6.2, 0, 0, 0, 0.25, false);
  if (weaponType === 'spear') {
    addMesh(s, GEO.cyl, vaults.wood, 1, 18, 1, 3.2, 10, 2.2, 0.35, 0, -0.35, false);
    addMesh(s, GEO.cone4, vaults.gold, 2.2, 5, 2.2, 5.8, 17, 4.8, 0.35, 0, -0.35, false);
    addMesh(s, GEO.box, vaults.bronze, 2, 7.5, 5.5, 3.6, 6.5, -2.2, 0, 0, 0, false); // shield
  } else if (weaponType === 'rocket') {
    addMesh(s, GEO.cyl, vaults.steelDark, 2.8, 13, 2.8, 2.5, 10.5, 2.2, 0, 0, -Math.PI / 2, false);
    addMesh(s, GEO.sphere, vaults.glowGold, 2.4, 2.4, 2.4, 9, 10.5, 2.2, 0, 0, 0, false);
  } else if (weaponType === 'sniper') {
    addMesh(s, GEO.box, vaults.steelDark, 15, 1.8, 1.8, 6, 9, 1.5, 0, 0, 0, false);
  } else {
    addMesh(s, GEO.box, vaults.gold, 5, 4, 4, 3.2, 7, 1.5, 0, 0, 0, false); // engineer toolkit
  }
  parent.add(s);
  return s;
}

export function buildUnitMesh(u, factionColor, factionAccent, vaults) {
  const root = new THREE.Group();
  const fMat = vaults.getFactionMat(factionColor, 0.38, 0.42);
  const aMat = vaults.getFactionMat(factionAccent, 0.45, 0.35);
  const cloakMat = vaults.getBannerMat(factionColor);
  let turret = null;
  let rotor = null;
  let flag = null;
  const soldiers = [];

  if (u.isHero) {
    // ══ LEGENDARY 3D THREE KINGDOMS WARLORD ON ARMORED WARHORSE / CHARIOT ══
    // Golden command aura ring on the ground
    const aura = new THREE.Mesh(
      new THREE.PlaneGeometry(54, 54),
      new THREE.MeshBasicMaterial({ map: vaults.selectRingTex, transparent: true, opacity: 0.72, depthWrite: false })
    );
    aura.rotation.x = -Math.PI / 2;
    aura.position.y = 1.2;
    root.add(aura);

    // Armored Warhorse / Imperial War-Beast body
    addMesh(root, GEO.box, vaults.steelDark, 24, 11, 11, 0, 11, 0);
    addMesh(root, GEO.box, vaults.gold, 26, 4.5, 12.2, 0, 14, 0); // golden barding
    addMesh(root, GEO.box, fMat, 10, 9, 8.5, 13, 18, 0, 0, 0, -0.35); // horse neck/head
    addMesh(root, GEO.cone4, vaults.gold, 4, 7, 4, 17, 23, 0, 0, 0, -0.5); // armored horn crest
    // 4 Horse legs
    for (const [lx, lz] of [[-8, -4], [8, -4], [-8, 4], [8, 4]]) {
      addMesh(root, GEO.cyl, vaults.steelDark, 3.2, 10, 3.2, lx, 5, lz);
    }

    // Hero General Rider (turret rotates toward enemy!)
    turret = new THREE.Group();
    turret.position.set(0, 19, 0);
    addMesh(turret, GEO.cyl, vaults.gold, 9, 13, 9, 0, 6, 0);
    addMesh(turret, GEO.box, fMat, 11, 6, 12, 0, 9, 0); // pauldrons
    addMesh(turret, GEO.sphere, vaults.gold, 6.8, 6.8, 6.8, 0, 15, 0);
    // Twin Warlord Plumes (Lu Bu / Guan Yu style!)
    addMesh(turret, GEO.box, cloakMat, 14, 1.5, 1.5, -6, 20, -2.5, 0, 0.3, 0.5, false);
    addMesh(turret, GEO.box, cloakMat, 14, 1.5, 1.5, -6, 20, 2.5, 0, -0.3, 0.5, false);
    // Flowing Hero Cape
    addMesh(turret, GEO.box, cloakMat, 11, 15, 2, -7, 7, 0, 0, 0, 0.42, false);
    // Gleaming Dragon Halberd / Imperial Weapon
    addMesh(turret, GEO.cyl, vaults.gold, 1.8, 34, 1.8, 9, 12, 6.5, 0.2, 0, -0.45);
    addMesh(turret, GEO.cone4, vaults.glowGold, 6, 12, 3, 16, 25, 9, 0.2, 0, -0.45, false);
    root.add(turret);

    // Towering Imperial Hero Standard Banner
    flag = addBanner(root, vaults, factionColor, -12, 12, -5, 42, 15);
    root.userData = { turret, flag, aura, isHero: true };
    return root;
  }

  switch (u.type) {
    case 'rifle':
    case 'rocket':
    case 'engineer':
    case 'commando': {
      // Multi-soldier 3D Regiment Squad + Tall Fluttering War Banner!
      const wType = u.type === 'rocket' ? 'rocket' : (u.type === 'commando' ? 'sniper' : (u.type === 'engineer' ? 'eng' : 'spear'));
      const offsets = u.type === 'commando' || u.type === 'engineer'
        ? [[4, 0], [-4, -5], [-4, 5]]
        : [[6, -4], [6, 4], [-3, -7], [-3, 0], [-3, 7]];
      for (const [ox, oz] of offsets) {
        soldiers.push(addSoldier(root, vaults, fMat, cloakMat, ox, oz, wType));
      }
      flag = addBanner(root, vaults, factionColor, -8, 0, 0, 28, 9.5);
      break;
    }

    case 'scout': {
      // Fast Imperial Light Cavalry / Armored Recon Chariot
      addMesh(root, GEO.box, vaults.steelDark, 22, 6, 14, 0, 6, 0);
      addMesh(root, GEO.box, fMat, 18, 6, 12, -1, 11, 0);
      addMesh(root, GEO.box, vaults.gold, 6, 4, 13, 8, 9, 0); // ram prow
      turret = new THREE.Group();
      turret.position.set(-1, 15, 0);
      addMesh(turret, GEO.cyl, vaults.bronze, 8, 5, 8, 0, 2, 0);
      addMesh(turret, GEO.cyl, vaults.steelDark, 2.2, 14, 2.2, 8, 3, 0, 0, 0, -Math.PI / 2);
      root.add(turret);
      flag = addBanner(root, vaults, factionColor, -11, 10, -5, 22, 7.5);
      break;
    }

    case 'harvester': {
      // Heavy Armored Resource Supply Wagon / Harvester
      addMesh(root, GEO.box, vaults.steelDark, 30, 8, 22, 0, 5, 0);
      addMesh(root, GEO.box, fMat, 22, 11, 18, -3, 13, 0);
      addMesh(root, GEO.box, vaults.gold, 10, 9, 20, 12, 9, 0, 0, 0, 0.25); // ore scoop
      // Gold cargo bed (scales visibly with load!)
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
      addMesh(turret, GEO.cyl, vaults.steelDark, 3.2 * sc, 22 * sc, 3.2 * sc, 13 * sc, 4 * sc, 0, 0, 0, -Math.PI / 2);
      addMesh(turret, GEO.cyl, vaults.gold, 4.4 * sc, 4 * sc, 4.4 * sc, 22 * sc, 4 * sc, 0, 0, 0, -Math.PI / 2);
      root.add(turret);
      if (u.type === 'heavy_tank') flag = addBanner(root, vaults, factionColor, -14, 12, -8, 26, 9);
      break;
    }

    case 'apocalypse_tank': {
      // Colossal Dual-Cannon Juggernaut Tank
      addMesh(root, GEO.box, vaults.steelDark, 36, 9, 28, 0, 5.5, 0);
      addMesh(root, GEO.box, fMat, 30, 10, 22, 0, 13.5, 0);
      addMesh(root, GEO.box, vaults.gold, 32, 3, 24, 0, 17.5, 0);
      turret = new THREE.Group();
      turret.position.set(-1, 20, 0);
      addMesh(turret, GEO.box, fMat, 20, 10, 19, -1, 5, 0);
      // Twin massive cannons
      addMesh(turret, GEO.cyl, vaults.steelDark, 3.8, 28, 3.8, 16, 6, -4.5, 0, 0, -Math.PI / 2);
      addMesh(turret, GEO.cyl, vaults.steelDark, 3.8, 28, 3.8, 16, 6, 4.5, 0, 0, -Math.PI / 2);
      // AA rocket pods on turret sides
      addMesh(turret, GEO.box, vaults.bronze, 10, 6, 5, -4, 9, -11);
      addMesh(turret, GEO.box, vaults.bronze, 10, 6, 5, -4, 9, 11);
      root.add(turret);
      flag = addBanner(root, vaults, factionColor, -16, 16, -9, 30, 11);
      break;
    }

    case 'artillery': {
      // Imperial Long-Range Siege Bombard / Trebuchet-Howitzer
      addMesh(root, GEO.box, vaults.steelDark, 28, 7, 20, 0, 4.5, 0);
      addMesh(root, GEO.box, vaults.wood, 24, 7, 16, 0, 10.5, 0);
      turret = new THREE.Group();
      turret.position.set(-2, 15, 0);
      addMesh(turret, GEO.box, fMat, 14, 9, 14, -2, 4, 0);
      addMesh(turret, GEO.cyl, vaults.bronze, 5.5, 28, 5.5, 11, 11, 0, 0, 0, -Math.PI / 2 + 0.55);
      addMesh(turret, GEO.cyl, vaults.gold, 7, 4, 7, 21, 18, 0, 0, 0, -Math.PI / 2 + 0.55);
      root.add(turret);
      break;
    }

    case 'prism_tank': {
      // Solar Vanguard Crystal Prism Chariot
      addMesh(root, GEO.box, vaults.steelDark, 28, 7, 20, 0, 4.5, 0);
      addMesh(root, GEO.box, fMat, 24, 7, 16, 0, 10.5, 0);
      turret = new THREE.Group();
      turret.position.set(0, 16, 0);
      addMesh(turret, GEO.cyl6, vaults.gold, 13, 6, 13, 0, 3, 0);
      addMesh(turret, GEO.octa, vaults.glowCyan, 10, 14, 10, 2, 12, 0, 0, 0, 0, false);
      root.add(turret);
      break;
    }

    case 'zhuge_rocket': {
      // Jade Dynasty Zhuge Fire-Arrow Rocket Battery Chariot!
      addMesh(root, GEO.box, vaults.wood, 28, 7, 20, 0, 5, 0);
      addMesh(root, GEO.box, fMat, 24, 7, 16, 0, 11, 0);
      turret = new THREE.Group();
      turret.position.set(0, 16, 0);
      addMesh(turret, GEO.box, vaults.lacquerRed, 18, 11, 16, 0, 7, 0, 0, 0, 0.38);
      addMesh(turret, GEO.box, vaults.gold, 19, 12, 2, 0, 7, 8, 0, 0, 0.38);
      addMesh(turret, GEO.box, vaults.gold, 19, 12, 2, 0, 7, -8, 0, 0, 0.38);
      // Glowing fire rocket tips
      for (const rz of [-4, 0, 4]) {
        addMesh(turret, GEO.sphere, vaults.glowGold, 3.2, 3.2, 3.2, 9.5, 11, rz, 0, 0, 0, false);
      }
      root.add(turret);
      flag = addBanner(root, vaults, factionColor, -13, 12, 0, 28, 10);
      break;
    }

    case 'chopper': {
      // Aerial Assault Sky-Dragon Gunship (hovers at y=46!)
      const body = new THREE.Group();
      body.position.y = 46;
      addMesh(body, GEO.box, fMat, 26, 9, 11, 0, 0, 0);
      addMesh(body, GEO.cone8, vaults.glowCyan, 9, 12, 9, 16, -1, 0, 0, 0, -Math.PI / 2, false);
      addMesh(body, GEO.box, vaults.steel, 22, 4, 4, -18, 1, 0); // tail boom
      addMesh(body, GEO.box, vaults.gold, 8, 2.2, 26, 2, -2, 0); // weapon wings
      addMesh(body, GEO.cyl, vaults.steelDark, 3, 12, 3, 5, -3.5, -11, 0, 0, -Math.PI / 2);
      addMesh(body, GEO.cyl, vaults.steelDark, 3, 12, 3, 5, -3.5, 11, 0, 0, -Math.PI / 2);

      rotor = new THREE.Group();
      rotor.position.set(0, 7, 0);
      addMesh(rotor, GEO.box, vaults.steelDark, 44, 1.2, 3.2, 0, 0, 0, 0, 0, 0, false);
      addMesh(rotor, GEO.box, vaults.steelDark, 3.2, 1.2, 44, 0, 0, 0, 0, 0, 0, false);
      body.add(rotor);
      root.add(body);

      // Soft ground shadow marker directly below chopper
      const shadowDisc = new THREE.Mesh(
        new THREE.CircleGeometry(15, 16),
        new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.34, depthWrite: false })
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

  Object.assign(root.userData, { turret, rotor, flag, soldiers, isHero: false });
  return root;
}
