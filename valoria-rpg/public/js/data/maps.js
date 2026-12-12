// Valoria Online v4 — 8 Huge Organic Ragnarok-Style Fantasy Regions (64x48 = 3072x2304 px each!)
// Tile codes:
// 0 = primary biome ground (walkable), 1 = organic curved cobblestone/brick road (walkable),
// 2 = lush meadow / drift / mossy accent patch (walkable), 3 = water / magma / void (blocked),
// 4 = tree / crystal / palm obstacle (blocked, drawn as tall 2.5D canopy sprite),
// 5 = stone wall / cliff ridge (blocked), 6 = arched bridge over water/lava (walkable),
// 7 = building footprint (blocked, drawn by multi-tile 2.5D structure sprite),
// 8 = inlaid marble / sanctum flagstone plaza (walkable), 9 = blooming flowerbed / rune garden (walkable)

export const MAP_W = 64;
export const MAP_H = 48;
export const TILE_SIZE = 48;

export const ZONES = [
  { id: 'town',     name: 'Valoria Forum',       en: 'Valoria Forum',       th: 'จัตุรัสเมืองหลวงวาโลเรีย', lvRange: 'Safe Capital', minLv: 1,  theme: 'town',     accent: '#e8bd55', desc: 'Grand sunlit marble capital inspired by Prontera & Aurelia Forum — Guild Hall, Forge, Kafra Pavilion, Royal Inn, Job Temple, Triumphal Arches & Fountain Park.' },
  { id: 'meadow',   name: 'Emerald Meadow',      en: 'Emerald Meadow',      th: 'ทุ่งหญ้ามรกต',             lvRange: 'Lv. 1–10',     minLv: 1,  theme: 'meadow',   accent: '#5cc46a', desc: 'Expansive sunlit valleys, windmill pastures, winding rivers, Slime Glade, Wolf Ridge, and Goblin King Grok’s hilltop bastion.' },
  { id: 'darkwood', name: 'Whispering Darkwood', en: 'Whispering Darkwood', th: 'ป่าต้องสาปซิลวาน',         lvRange: 'Lv. 11–22',    minLv: 10, theme: 'darkwood', accent: '#a274e6', desc: 'Ancient twilight woodland of gnarled oaks, luminous spore groves, haunted abbey ruins, Bloodmoon Hollow, and Broodqueen Arachna’s Lair.' },
  { id: 'cavern',   name: 'Crystal Cavern',      en: 'Crystal Cavern',      th: 'ถ้ำผลึกคริสตัล',           lvRange: 'Lv. 22–35',    minLv: 20, theme: 'cavern',   accent: '#57c2ff', desc: 'Vast subterranean crystal halls, glowing sapphire lakes, dwarven mineshafts, Runegolem Foundry, and Crystallis the Wyrm’s Vault.' },
  { id: 'desert',   name: 'Sunfire Wastes',      en: 'Sunfire Wastes',      th: 'ทะเลทรายสุริยัน',           lvRange: 'Lv. 34–48',    minLv: 32, theme: 'desert',   accent: '#f0a448', desc: 'Golden sandstone dunes, palm-ringed Emerald Oasis, sunken obelisk avenues, Sirocco Basin, and the Great Pyramid of the Immortal Pharaoh.' },
  { id: 'tundra',   name: 'Frostpeak Tundra',    en: 'Frostpeak Tundra',    th: 'ยอดเขาเหมันต์',            lvRange: 'Lv. 47–62',    minLv: 45, theme: 'tundra',   accent: '#82ddff', desc: 'Snow-draped alpine kingdom with winding red-brick roads, towering snow pines, Nordic timber lodges, frozen lakes, and Emperor Boreas’s Glacier.' },
  { id: 'volcano',  name: 'Obsidian Caldera',    en: 'Obsidian Caldera',    th: 'ปล่องภูเขาไฟออบซิเดียน',   lvRange: 'Lv. 61–78',    minLv: 60, theme: 'volcano',  accent: '#ff6438', desc: 'Scorched basalt badlands split by glowing magma rivers, charred deadwood, Iron Bastion bridges, and Ignis Flame Dragon’s Crater.' },
  { id: 'abyss',    name: 'Abyssal Citadel',     en: 'Abyssal Citadel',     th: 'ปราสาทจอมมารอาบิส',        lvRange: 'Lv. 76–100',   minLv: 75, theme: 'abyss',    accent: '#cf66ff', desc: 'Floating obsidian fortress above the astral void — gothic spires, Deathlord Courtyard, Demon Lord Malakor’s Throne, and Secret MVP Chronos-Eterna.' }
];

export const ZONE_MAP = Object.fromEntries(ZONES.map((z) => [z.id, z]));

export const THEME_COLORS = {
  town: {
    ground: '#5d9148', ground2: '#4e7d3c', dirt: '#9e845c',
    road: '#d4cab6', road2: '#c2b69e', roadTrim: '#8a7c66',
    water: '#338fc4', waterHi: '#7fe0ff',
    tree: '#2b6633', treeHi: '#56a652',
    wall: '#8c8376', wallHi: '#c4baaa',
    bridge: '#a67647',
    floor: '#ece6d8', floor2: '#ded5c3', floorTrim: '#dba93e',
    flower: '#f7cf4d', roof: '#b84237', roofHi: '#db6354',
    particle: 'pollen', ambient: 'rgba(255,248,220,0.025)'
  },
  meadow: {
    ground: '#639b4a', ground2: '#50843b', dirt: '#a38756',
    road: '#cca976', road2: '#ba9460', roadTrim: '#80633b',
    water: '#2e8bc2', waterHi: '#85e2ff',
    tree: '#286431', treeHi: '#54a64c',
    wall: '#787266', wallHi: '#aba394',
    bridge: '#9c6a3c',
    floor: '#d4c9ad', floor2: '#c2b595', floorTrim: '#9c8b64',
    flower: '#ffe45e', roof: '#a84f36', roofHi: '#cc6c4e',
    particle: 'pollen', ambient: 'rgba(255,250,210,0.025)'
  },
  darkwood: {
    ground: '#334c3f', ground2: '#273c31', dirt: '#4f463f',
    road: '#6b6058', road2: '#584e48', roadTrim: '#38302c',
    water: '#255061', waterHi: '#62c4d4',
    tree: '#1d3629', treeHi: '#376b4c',
    wall: '#484157', wallHi: '#74698a',
    bridge: '#6b4c35',
    floor: '#534b66', floor2: '#443d54', floorTrim: '#a67de8',
    flower: '#b67cff', roof: '#4c2c6b', roofHi: '#73459e',
    particle: 'spores', ambient: 'rgba(85,40,135,0.07)'
  },
  cavern: {
    ground: '#343f57', ground2: '#283145', dirt: '#47526b',
    road: '#586885', road2: '#495770', roadTrim: '#2a3447',
    water: '#1e6b96', waterHi: '#72ebff',
    tree: '#4ac4f7', treeHi: '#b8f2ff',
    wall: '#232b3e', wallHi: '#455475',
    bridge: '#667894',
    floor: '#485775', floor2: '#3b4863', floorTrim: '#6ae2ff',
    flower: '#7ce8ff', roof: '#34496e', roofHi: '#5272a8',
    particle: 'sparkle', ambient: 'rgba(40,120,210,0.055)'
  },
  desert: {
    ground: '#dbb774', ground2: '#c9a059', dirt: '#b88c48',
    road: '#ebd09a', road2: '#dbbc81', roadTrim: '#9e783d',
    water: '#269cb8', waterHi: '#8cf0ff',
    tree: '#4a8a3e', treeHi: '#7cc262',
    wall: '#a37743', wallHi: '#d4a66a',
    bridge: '#a87845',
    floor: '#dbb876', floor2: '#c9a35f', floorTrim: '#f0c451',
    flower: '#f26a3d', roof: '#bd682b', roofHi: '#e38a46',
    particle: 'sand', ambient: 'rgba(255,190,90,0.045)'
  },
  tundra: {
    ground: '#c3d5ea', ground2: '#aec4df', dirt: '#98adc9',
    road: '#99534c', road2: '#82423c', roadTrim: '#4f2f2f',
    water: '#367db5', waterHi: '#a6ecff',
    tree: '#285240', treeHi: '#edf7ff',
    wall: '#6b829c', wallHi: '#a8c1db',
    bridge: '#876346',
    floor: '#b9cee3', floor2: '#a4bdd6', floorTrim: '#6f9ac4',
    flower: '#85e8ff', roof: '#8f3730', roofHi: '#edf6ff',
    particle: 'snow', ambient: 'rgba(175,215,255,0.04)'
  },
  volcano: {
    ground: '#453536', ground2: '#362728', dirt: '#5c413a',
    road: '#6b514b', road2: '#57403b', roadTrim: '#30201d',
    water: '#f0501a', waterHi: '#ffe566',
    tree: '#4a2924', treeHi: '#ff7b38',
    wall: '#2b2022', wallHi: '#523c3d',
    bridge: '#5c4c4a',
    floor: '#5c4441', floor2: '#4a3533', floorTrim: '#ff7a33',
    flower: '#ff9d3b', roof: '#69231b', roofHi: '#9e392c',
    particle: 'ember', ambient: 'rgba(255,75,20,0.065)'
  },
  abyss: {
    ground: '#2b223d', ground2: '#201830', dirt: '#3e2f57',
    road: '#4b3b69', road2: '#3c2e57', roadTrim: '#201730',
    water: '#5b1c85', waterHi: '#e08aff',
    tree: '#7b34bf', treeHi: '#dca6ff',
    wall: '#191126', wallHi: '#3d2c59',
    bridge: '#5a437a',
    floor: '#3d2f59', floor2: '#31244a', floorTrim: '#d470ff',
    flower: '#e066ff', roof: '#4e2278', roofHi: '#803ec2',
    particle: 'void', ambient: 'rgba(130,40,210,0.08)'
  }
};

function seededRand(seed) {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

function createEmptyGrid(fill = 0) {
  return Array.from({ length: MAP_H }, () => Array(MAP_W).fill(fill));
}

function paintRect(grid, x, y, w, h, tile) {
  for (let r = y; r < y + h; r++) {
    for (let c = x; c < x + w; c++) {
      if (r >= 0 && r < MAP_H && c >= 0 && c < MAP_W) grid[r][c] = tile;
    }
  }
}

function paintEllipse(grid, cx, cy, rx, ry, tile, skipTiles = null) {
  for (let r = Math.floor(cy - ry); r <= Math.ceil(cy + ry); r++) {
    for (let c = Math.floor(cx - rx); c <= Math.ceil(cx + rx); c++) {
      if (r < 1 || r >= MAP_H - 1 || c < 1 || c >= MAP_W - 1) continue;
      const u = (c - cx) / rx, v = (r - cy) / ry;
      if (u * u + v * v <= 1.0) {
        if (skipTiles && skipTiles.has(grid[r][c])) continue;
        grid[r][c] = tile;
      }
    }
  }
}

// Smooth organic curved road carving (quadratic Bezier + gentle wobble, bridge over water!)
function carveCurvedRoad(grid, x0, y0, cx, cy, x1, y1, radius = 1.35, tile = 1) {
  const steps = Math.max(40, Math.ceil(Math.hypot(x1 - x0, y1 - y0) * 3.5));
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const mt = 1 - t;
    const px = mt * mt * x0 + 2 * mt * t * cx + t * t * x1;
    const py = mt * mt * y0 + 2 * mt * t * cy + t * t * y1;
    const rCeil = Math.ceil(radius);
    for (let dy = -rCeil; dy <= rCeil; dy++) {
      for (let dx = -rCeil; dx <= rCeil; dx++) {
        const gx = Math.round(px) + dx;
        const gy = Math.round(py) + dy;
        if (gx < 1 || gx >= MAP_W - 1 || gy < 1 || gy >= MAP_H - 1) continue;
        if (Math.hypot(gx - px, gy - py) <= radius) {
          const cur = grid[gy][gx];
          if (cur === 7) continue;
          grid[gy][gx] = cur === 3 ? 6 : tile;
        }
      }
    }
  }
}

function reserveStructure(grid, x, y, w, h) {
  paintRect(grid, x, y, w, h, 7);
}

// ============================================================================
// GRAND CAPITAL: VALORIA FORUM (64x48 — Aurelia Forum / Prontera Inspired!)
// ============================================================================
function buildTownMap() {
  const g = createEmptyGrid(0);
  const rand = seededRand(777);

  // Outer stone city ramparts
  paintRect(g, 0, 0, MAP_W, 2, 5);
  paintRect(g, 0, MAP_H - 2, MAP_W, 2, 5);
  paintRect(g, 0, 0, 2, MAP_H, 5);
  paintRect(g, MAP_W - 2, 0, 2, MAP_H, 5);

  // Lush grass variation patches
  for (let r = 2; r < MAP_H - 2; r++) {
    for (let c = 2; c < MAP_W - 2; c++) {
      if (rand() < 0.18) g[r][c] = 2;
    }
  }

  // Grand Central White Marble Forum Plaza (18x14!) + Marble North-South & East-West Boulevards
  paintRect(g, 23, 17, 18, 14, 8);
  paintRect(g, 29, 8, 6, 36, 8);
  paintRect(g, 6, 22, 54, 4, 8);

  // Scenic Curved Outer Cobblestone Promenade Ring
  carveCurvedRoad(g, 11, 14, 18, 9, 29, 10, 1.3, 1);
  carveCurvedRoad(g, 35, 10, 46, 9, 53, 14, 1.3, 1);
  carveCurvedRoad(g, 11, 34, 18, 39, 29, 38, 1.3, 1);
  carveCurvedRoad(g, 35, 38, 46, 39, 53, 34, 1.3, 1);
  carveCurvedRoad(g, 11, 14, 9, 24, 11, 34, 1.25, 1);
  carveCurvedRoad(g, 53, 14, 55, 24, 53, 34, 1.25, 1);

  // Tranquil Royal Pond in Southwest Botanical Park (organic elliptical lake!)
  paintEllipse(g, 12, 37, 6.2, 4.4, 3);
  paintEllipse(g, 16, 39, 3.6, 2.8, 3);
  paintRect(g, 17, 36, 3, 2, 6);

  // Scenic Reflection Pond in Northeast Garden
  paintEllipse(g, 52, 37, 5.2, 3.6, 3);

  // Multi-Tile Landmark Buildings framing the Grand Forum Plaza right in view!
  const structures = [
    { id: 'st_guild',  kind: 'guild_hall',       x: 15, y: 12, w: 8, h: 5, label: 'Valoria Guild Hall' },
    { id: 'st_temple', kind: 'job_sanctuary',    x: 28, y: 10, w: 8, h: 5, label: 'Grand Job Sanctuary' },
    { id: 'st_forge',  kind: 'blacksmith_forge', x: 41, y: 12, w: 8, h: 5, label: 'Master Blacksmith Forge' },
    { id: 'st_gazebo', kind: 'kafra_gazebo',     x: 17, y: 27, w: 5, h: 4, label: 'Kafra Royal Pavilion' },
    { id: 'st_inn',    kind: 'royal_inn',        x: 41, y: 27, w: 8, h: 5, label: 'Golden Griffin Inn' },
    { id: 'st_arch_e', kind: 'marble_arch',      x: 42, y: 21, w: 3, h: 2, walkable: true, label: 'East Forum Arch' },
    { id: 'st_arch_w', kind: 'marble_arch',      x: 19, y: 21, w: 3, h: 2, walkable: true, label: 'West Forum Arch' },
    { id: 'st_villa_w',kind: 'royal_inn',        x: 6,  y: 16, w: 6, h: 4, label: 'West Market Villa' },
    { id: 'st_villa_e',kind: 'royal_inn',        x: 52, y: 16, w: 6, h: 4, label: 'East Scholar Villa' }
  ];
  for (const s of structures) {
    if (!s.walkable) reserveStructure(g, s.x, s.y, s.w, s.h);
  }
  // Connect building entrances cleanly to plazas
  paintRect(g, 17, 17, 4, 3, 1);
  paintRect(g, 43, 17, 4, 3, 1);
  paintRect(g, 43, 25, 4, 2, 1);
  paintRect(g, 18, 25, 4, 2, 1);

  // Lush Blooming Flowerbeds bordering the Grand Forum
  const flowerRects = [
    [24, 18, 3, 2], [37, 18, 3, 2], [24, 28, 3, 2], [37, 28, 3, 2],
    [8, 33, 3, 2], [19, 36, 2, 3], [45, 35, 3, 2]
  ];
  for (const [fx, fy, fw, fh] of flowerRects) paintRect(g, fx, fy, fw, fh, 9);

  // Curated Cypress & Oak Trees framing parks and avenues
  const trees = [
    [4,4],[13,7],[23,7],[25,11],[38,11],[41,7],[51,7],[58,6],
    [4,13],[13,18],[23,13],[40,13],[50,13],[59,14],[60,19],
    [4,28],[14,28],[23,32],[40,32],[51,28],[59,30],[4,42],[22,42],
    [26,42],[37,42],[42,42],[58,42],[24,36],[39,36],[12,24],[52,25]
  ];
  for (const [tx, ty] of trees) {
    if (g[ty][tx] === 0 || g[ty][tx] === 2) g[ty][tx] = 4;
  }

  // Grand Eastern Gate to Emerald Meadow
  paintRect(g, MAP_W - 2, 22, 2, 4, 8);

  return {
    id: 'town',
    grid: g,
    structures,
    spawn: { x: 32, y: 24 },
    portals: [
      { id: 'p_to_meadow', x: MAP_W - 3, y: 24, toZone: 'meadow', toX: 3, toY: 24, label: 'Emerald Meadow (Lv.1-10) →' }
    ],
    waystone: { x: 32, y: 20, label: 'Kafra Grand Warp Pillar' },
    shrine:   { x: 32, y: 27, label: 'Royal Holy Fountain (Full Heal)' },
    props: [
      // Wrought-iron glowing street lamps lining the Forum
      { kind: 'lamp', x: 27, y: 19 }, { kind: 'lamp', x: 36, y: 19 },
      { kind: 'lamp', x: 27, y: 28 }, { kind: 'lamp', x: 36, y: 28 },
      { kind: 'lamp', x: 22, y: 21 }, { kind: 'lamp', x: 41, y: 21 },
      { kind: 'lamp', x: 50, y: 21 }, { kind: 'lamp', x: 58, y: 21 },
      // Marble statues & royal banners
      { kind: 'statue', x: 28, y: 16 }, { kind: 'statue', x: 35, y: 16 },
      { kind: 'statue', x: 56, y: 20 }, { kind: 'statue', x: 56, y: 27 },
      { kind: 'banner', x: 29, y: 17 }, { kind: 'banner', x: 34, y: 17 },
      { kind: 'banner', x: 16, y: 17 }, { kind: 'banner', x: 48, y: 17 },
      // Market crates, flower urns & signposts
      { kind: 'crates', x: 16, y: 27 }, { kind: 'crates', x: 49, y: 17 },
      { kind: 'crates', x: 49, y: 31 }, { kind: 'urn', x: 28, y: 22 },
      { kind: 'urn', x: 35, y: 22 }, { kind: 'urn', x: 28, y: 25 }, { kind: 'urn', x: 35, y: 25 },
      { kind: 'sign', x: 58, y: 26, label: 'Emerald Meadow →' }
    ],
    npcs: [
      { id: 'npc_guild', name: 'Guildmaster Elena',   role: 'contracts', x: 19, y: 18, color: '#e5b84b', greeting: 'Welcome to Valoria Guild! Accept Mercenary Contracts, rank up your Guild Crest, and advance Main Story Chapters here.' },
      { id: 'npc_forge', name: 'Blacksmith Borin',    role: 'forge',     x: 45, y: 18, color: '#e8683b', greeting: 'Bring Oridecon, Enriched Elunium & Monster Cards! I refine gear to +15, socket Cards, and forge Mythic relics.' },
      { id: 'npc_shop',  name: 'Kafra Merchant Aria', role: 'shop',      x: 21, y: 26, color: '#5cc46a', greeting: 'Kafra Services at your command! Stock up on Red/White/Blue Potions, Fly Wings, Butterfly Wings, and gear.' },
      { id: 'npc_inn',   name: 'Innkeeper Barnaby',   role: 'inn',       x: 45, y: 26, color: '#5fa8e8', greeting: 'Rest at the Golden Griffin Inn for full HP/SP recovery and a 10-minute Royal Feast (+12% HP, ATK & MATK)!' },
      { id: 'npc_sage',  name: 'Job Master Orion',    role: 'class',     x: 32, y: 16, color: '#b87dff', greeting: 'Ready to master new skills, switch Job Classes, or transcend to Tier 2 (Lv.15) & Tier 3 (Lv.35)?' },
      { id: 'npc_guard', name: 'Captain Aldric',      role: 'talk',      x: 56, y: 23, color: '#a8b4c4', greeting: 'Beyond the East Gate lies Emerald Meadow! Toggle Auto-Bot (F), Dash (Shift) out of red boss rings, or Warp anywhere (M).' }
    ],
    chests: [
      { id: 'ch_town_1', x: 19, y: 40, gold: 260, items: [{ id: 'hp_pot_s', qty: 6 }, { id: 'mp_pot_s', qty: 5 }, { id: 'fly_wing', qty: 6 }, { id: 'stone_enh', qty: 2 }], label: 'Botanical Garden Chest' },
      { id: 'ch_town_2', x: 54, y: 12, gold: 220, items: [{ id: 'ac_copper_ring', qty: 1 }, { id: 'card_slime', qty: 1 }], label: 'Forgemaster Secret Coffer' }
    ],
    nodes: [],
    roamAnchors: []
  };
}

// ============================================================================
// HUGE ORGANIC HUNTING FIELDS (64x48 — 7 Distinct Biomes with Landmarks & Sub-Zones)
// ============================================================================
function buildFieldMap(cfg) {
  const rand = seededRand(cfg.seed);
  const g = createEmptyGrid(0);

  // Organic thick border ridges / cliffs (2-3 tiles undulating naturally)
  for (let r = 0; r < MAP_H; r++) {
    for (let c = 0; c < MAP_W; c++) {
      const edgeDist = Math.min(c, r, MAP_W - 1 - c, MAP_H - 1 - r);
      const jitter = Math.sin(c * 0.4 + cfg.seed) * 0.8 + Math.cos(r * 0.35 + cfg.seed) * 0.8;
      if (edgeDist < 2 || (edgeDist < 3 && jitter > 0.6)) g[r][c] = 5;
    }
  }

  // Lush surface patches & wildflower / rune pockets
  for (let r = 3; r < MAP_H - 3; r++) {
    for (let c = 3; c < MAP_W - 3; c++) {
      if (g[r][c] !== 0) continue;
      const v = rand();
      if (v < 0.24) g[r][c] = 2;
      else if (v < 0.275) g[r][c] = 9;
    }
  }

  // Winding Organic River / Magma Channel / Frozen Lake cutting across the realm
  const riverBase = 26 + (cfg.seed % 6);
  for (let r = 2; r < MAP_H - 2; r++) {
    const cx = Math.round(riverBase + Math.sin(r * 0.22 + cfg.seed) * 4.5 + Math.cos(r * 0.11) * 2.2);
    const halfW = (r > 18 && r < 27) ? 2 : 1;
    for (let dx = -halfW; dx <= halfW; dx++) {
      const x = Math.max(14, Math.min(MAP_W - 15, cx + dx));
      g[r][x] = 3;
    }
  }
  // Scenic side pond / oasis / magma pool in southwest quadrant
  paintEllipse(g, 15, 36, 5.0, 3.6, 3);

  // Natural Forest Groves / Crystal Clusters / Volcanic Boulders (clustered organically, NOT uniform scatter!)
  for (let cl = 0; cl < 26; cl++) {
    const cx = 6 + Math.floor(rand() * (MAP_W - 12));
    const cy = 5 + Math.floor(rand() * (MAP_H - 10));
    const count = 3 + Math.floor(rand() * 5);
    for (let j = 0; j < count; j++) {
      const tx = cx + Math.round((rand() - 0.5) * 6);
      const ty = cy + Math.round((rand() - 0.5) * 5);
      if (tx >= 3 && tx < MAP_W - 3 && ty >= 3 && ty < MAP_H - 3 && g[ty][tx] !== 3 && g[ty][tx] !== 5) {
        g[ty][tx] = rand() < 0.78 ? 4 : 5;
      }
    }
  }

  // Biome-Specific Hero Landmarks (multi-tile 2.5D pixel-art buildings!)
  const landmarkKind = {
    meadow: 'windmill',
    darkwood: 'dark_ruin',
    cavern: 'crystal_spire_hall',
    desert: 'desert_temple',
    tundra: 'snow_lodge',
    volcano: 'volcano_fort',
    abyss: 'abyss_throne'
  }[cfg.id] || 'snow_lodge';

  const structures = [
    { id: `st_${cfg.id}_camp`, kind: landmarkKind, x: 14, y: 7, w: 7, h: 5, label: cfg.landmarkName || 'Field Outpost' },
    { id: `st_${cfg.id}_boss`, kind: cfg.bossStructure || landmarkKind, x: 47, y: 4, w: 7, h: 5, label: 'MVP Sanctum' }
  ];
  if (cfg.id === 'tundra') {
    structures.push({ id: 'st_tundra_arch', kind: 'marble_arch', x: 38, y: 24, w: 3, h: 2, walkable: true, label: 'Frost Archway' });
  }
  for (const s of structures) {
    if (!s.walkable) reserveStructure(g, s.x, s.y, s.w, s.h);
  }

  // Grand MVP Boss Sanctum Arena in Northeast (14x12 circular/octagonal flagstone courtyard!)
  paintEllipse(g, 50, 14, 7.5, 6.2, 8, new Set([7]));
  // Mini-Boss Arena Clearing in South-Center
  paintEllipse(g, 39, 36, 6.0, 4.8, 8, new Set([7]));
  // Safe Waystone & Shrine Camp near Western Entry
  paintEllipse(g, 9, 23, 4.6, 3.8, 8);
  // Secret Boss Altar in Southeast for Abyss
  if (cfg.secretBossId) {
    paintEllipse(g, 54, 39, 5.5, 4.5, 8);
  }

  // Winding Curved Cobblestone / Red-Brick Main Roads connecting ALL landmarks & arenas!
  // (This creates the iconic sweeping curved roads from Reference Screenshot 1!)
  carveCurvedRoad(g, 2, 24, 9, 24, 17, 22, 1.45, 1);
  carveCurvedRoad(g, 17, 22, 18, 15, 17, 13, 1.25, 1); // spur to outpost
  carveCurvedRoad(g, 17, 22, 29, 17, 42, 15, 1.45, 1); // northern road across river bridge to Boss Sanctum
  carveCurvedRoad(g, 42, 15, 46, 15, 50, 15, 1.4, 8);
  carveCurvedRoad(g, 17, 22, 26, 33, 39, 36, 1.45, 1); // southern scenic loop across 2nd bridge to Mini-Boss
  carveCurvedRoad(g, 39, 36, 51, 35, 51, 20, 1.35, 1); // eastern ridge connecting Mini-Boss to Boss Sanctum
  if (cfg.nextZone) {
    carveCurvedRoad(g, 39, 36, 52, 37, MAP_W - 2, 34, 1.45, 1);
    paintRect(g, MAP_W - 4, 32, 4, 5, 1);
  }
  if (cfg.secretBossId) {
    carveCurvedRoad(g, 39, 36, 47, 39, 54, 39, 1.3, 8);
  }

  // Ensure entry/exit gates punch cleanly through border wall
  paintRect(g, 0, 22, 5, 5, 1);

  // Clear chest & gather spots and link softly
  for (const ch of cfg.chests) {
    paintEllipse(g, ch.x, ch.y, 2.2, 2.2, 2);
  }
  for (const nd of cfg.nodes) {
    paintEllipse(g, nd.x, nd.y, 2.0, 2.0, 2);
  }

  const portals = [
    {
      id: `p_${cfg.id}_back`, x: 2, y: 24,
      toZone: cfg.prevZone,
      toX: cfg.prevZone === 'town' ? MAP_W - 4 : MAP_W - 4,
      toY: cfg.prevZone === 'town' ? 24 : 34,
      label: `← ${ZONE_MAP[cfg.prevZone].name}`
    }
  ];
  if (cfg.nextZone) {
    portals.push({
      id: `p_${cfg.id}_next`, x: MAP_W - 3, y: 34,
      toZone: cfg.nextZone, toX: 4, toY: 24,
      label: `${ZONE_MAP[cfg.nextZone].name} →`
    });
  }

  const props = [
    { kind: 'lamp', x: 7, y: 21 }, { kind: 'lamp', x: 11, y: 21 },
    { kind: 'sign', x: 13, y: 21, label: `${ZONE_MAP[cfg.id].name} (${ZONE_MAP[cfg.id].lvRange})` },
    { kind: 'crates', x: 13, y: 13 }, { kind: 'crates', x: 21, y: 13 },
    { kind: 'banner', x: 45, y: 12 }, { kind: 'banner', x: 45, y: 18 },
    { kind: 'statue', x: 43, y: 13 }, { kind: 'statue', x: 43, y: 17 }
  ];
  if (cfg.id === 'tundra') {
    props.push(
      { kind: 'snowman', x: 12, y: 18 }, { kind: 'snowman', x: 34, y: 21 }, { kind: 'snowman', x: 42, y: 31 },
      { kind: 'gift_pile', x: 19, y: 14 }, { kind: 'gift_pile', x: 35, y: 16 }, { kind: 'gift_pile', x: 46, y: 24 }
    );
  } else if (cfg.id === 'volcano' || cfg.id === 'abyss') {
    props.push(
      { kind: 'brazier', x: 8, y: 20 }, { kind: 'brazier', x: 45, y: 11 },
      { kind: 'brazier', x: 45, y: 19 }, { kind: 'brazier', x: 36, y: 33 }, { kind: 'brazier', x: 42, y: 33 }
    );
  } else if (cfg.id === 'cavern' || cfg.id === 'darkwood') {
    props.push(
      { kind: 'runestone', x: 19, y: 25 }, { kind: 'runestone', x: 36, y: 18 },
      { kind: 'runestone', x: 44, y: 30 }
    );
  }

  // 28 rich hunting grounds anchors distributed across sub-habitats!
  const roamAnchors = [
    { x: 12, y: 15 }, { x: 18, y: 17 }, { x: 22, y: 12 }, { x: 11, y: 30 },
    { x: 17, y: 28 }, { x: 21, y: 32 }, { x: 24, y: 40 }, { x: 10, y: 41 },
    { x: 31, y: 10 }, { x: 35, y: 14 }, { x: 38, y: 19 }, { x: 33, y: 24 },
    { x: 31, y: 29 }, { x: 34, y: 34 }, { x: 30, y: 41 }, { x: 43, y: 23 },
    { x: 47, y: 26 }, { x: 52, y: 25 }, { x: 56, y: 22 }, { x: 58, y: 28 },
    { x: 54, y: 31 }, { x: 48, y: 33 }, { x: 46, y: 41 }, { x: 39, y: 10 },
    { x: 23, y: 20 }, { x: 37, y: 28 }, { x: 57, y: 14 }, { x: 22, y: 6 }
  ];

  // Field Scout NPC near safe camp for tips & quick shop access
  const fieldNpcs = [
    {
      id: `npc_scout_${cfg.id}`,
      name: cfg.scoutName || 'Kafra Field Scout',
      role: 'shop',
      x: 11, y: 23,
      color: '#5cc46a',
      greeting: `Need Red Potions, Blue Potions, or Fly Wings while farming ${ZONE_MAP[cfg.id].name}? I have fresh supplies right here!`
    }
  ];

  return {
    id: cfg.id,
    grid: g,
    structures,
    spawn: { x: 6, y: 24 },
    portals,
    waystone: { x: 8, y: 22, label: `${ZONE_MAP[cfg.id].name} Waystone` },
    shrine:   { x: 10, y: 25, label: 'Healing Shrine (Full HP/SP)' },
    props,
    npcs: fieldNpcs,
    chests: cfg.chests,
    nodes: cfg.nodes,
    bossAnchor: { x: 50, y: 14, monsterId: cfg.bossId },
    secretBossAnchor: cfg.secretBossId ? { x: 54, y: 39, monsterId: cfg.secretBossId } : null,
    minibossAnchor: { x: 39, y: 36, monsterId: cfg.minibossId },
    roamAnchors
  };
}

const MAPS_LIST = [
  buildTownMap(),
  buildFieldMap({
    id: 'meadow', seed: 101, prevZone: 'town', nextZone: 'darkwood',
    landmarkName: 'Emerald Windmill', scoutName: 'Scout Robin',
    minibossId: 'm015', bossId: 'm016',
    chests: [
      { id: 'ch_md_1', x: 12, y: 8,  gold: 220, items: [{ id: 'wp_meadow_blade', qty: 1 }, { id: 'hp_pot_s', qty: 4 }], label: 'Windmill Traveler Chest' },
      { id: 'ch_md_2', x: 9,  y: 41, gold: 280, items: [{ id: 'stone_enh', qty: 2 }, { id: 'card_wolf', qty: 1 }], label: 'Old Oak Stash' },
      { id: 'ch_md_3', x: 55, y: 12, gold: 450, items: [{ id: 'ar_chain', qty: 1 }, { id: 'stone_enh', qty: 3 }], label: 'Goblin King Treasury' }
    ],
    nodes: [
      { id: 'nd_md_1', x: 21, y: 34, itemId: 'mat_slime', qty: 2, label: 'Jellopy Spring' },
      { id: 'nd_md_2', x: 36, y: 11, itemId: 'mat_fang',  qty: 2, label: 'Wolf Ridge Den' },
      { id: 'nd_md_3', x: 47, y: 29, itemId: 'mat_slime', qty: 2, label: 'Dewdrop Meadow' }
    ]
  }),
  buildFieldMap({
    id: 'darkwood', seed: 202, prevZone: 'meadow', nextZone: 'cavern',
    landmarkName: 'Sylvan Ruined Abbey', scoutName: 'Ranger Lyra',
    minibossId: 'm031', bossId: 'm032',
    chests: [
      { id: 'ch_dw_1', x: 12, y: 8,  gold: 540, items: [{ id: 'wp_sylvan_staff', qty: 1 }, { id: 'hp_pot_m', qty: 3 }], label: 'Sylvan Sage Chest' },
      { id: 'ch_dw_2', x: 9,  y: 41, gold: 620, items: [{ id: 'bt_wind', qty: 1 }, { id: 'stone_enh', qty: 3 }], label: 'Shadow Ranger Cache' },
      { id: 'ch_dw_3', x: 55, y: 12, gold: 1050, items: [{ id: 'ar_shadow_garb', qty: 1 }, { id: 'stone_bless', qty: 1 }], label: 'Broodqueen Hoard' }
    ],
    nodes: [
      { id: 'nd_dw_1', x: 21, y: 34, itemId: 'mat_wood', qty: 2, label: 'Ancient Heartwood' },
      { id: 'nd_dw_2', x: 36, y: 11, itemId: 'mat_silk', qty: 2, label: 'Shadow Cocoon' },
      { id: 'nd_dw_3', x: 47, y: 29, itemId: 'mat_wood', qty: 2, label: 'Moonlit Root' }
    ]
  }),
  buildFieldMap({
    id: 'cavern', seed: 303, prevZone: 'darkwood', nextZone: 'desert',
    landmarkName: 'Crystal Resonance Hall', scoutName: 'Miner Dain',
    minibossId: 'm047', bossId: 'm048',
    chests: [
      { id: 'ch_cv_1', x: 12, y: 8,  gold: 1250, items: [{ id: 'wp_crystal_saber', qty: 1 }, { id: 'hp_pot_l', qty: 3 }], label: 'Crystal Vein Coffer' },
      { id: 'ch_cv_2', x: 9,  y: 41, gold: 1400, items: [{ id: 'oh_crystal_orb', qty: 1 }, { id: 'stone_bless', qty: 1 }], label: 'Dwarven Relic Box' },
      { id: 'ch_cv_3', x: 55, y: 12, gold: 2400, items: [{ id: 'ar_crystal_plate', qty: 1 }, { id: 'stone_bless', qty: 2 }], label: 'Crystallis Hoard' }
    ],
    nodes: [
      { id: 'nd_cv_1', x: 21, y: 34, itemId: 'mat_crystal', qty: 2, label: 'Pure Crystal Cluster' },
      { id: 'nd_cv_2', x: 36, y: 11, itemId: 'stone_enh',   qty: 2, label: 'Oridecon Seam' },
      { id: 'nd_cv_3', x: 47, y: 29, itemId: 'mat_crystal', qty: 2, label: 'Sapphire Geode' }
    ]
  }),
  buildFieldMap({
    id: 'desert', seed: 404, prevZone: 'cavern', nextZone: 'tundra',
    landmarkName: 'Sunfire Sandstone Gate', scoutName: 'Nomad Tariq',
    minibossId: 'm062', bossId: 'm063',
    chests: [
      { id: 'ch_ds_1', x: 12, y: 8,  gold: 2500, items: [{ id: 'wp_sun_greatsword', qty: 1 }, { id: 'hp_pot_l', qty: 3 }], label: 'Sunfire Sarcophagus' },
      { id: 'ch_ds_2', x: 9,  y: 41, gold: 2800, items: [{ id: 'hm_sun_crown', qty: 1 }, { id: 'stone_bless', qty: 2 }], label: 'Oasis Strongbox' },
      { id: 'ch_ds_3', x: 55, y: 12, gold: 4600, items: [{ id: 'ar_desert_robe', qty: 1 }, { id: 'stone_bless', qty: 2 }], label: 'Pharaoh Vault' }
    ],
    nodes: [
      { id: 'nd_ds_1', x: 21, y: 34, itemId: 'mat_sunruby', qty: 2, label: 'Sunfire Ruby Deposit' },
      { id: 'nd_ds_2', x: 36, y: 11, itemId: 'mat_sunruby', qty: 2, label: 'Desert Gem Outcrop' },
      { id: 'nd_ds_3', x: 47, y: 29, itemId: 'stone_enh',   qty: 2, label: 'Sun-Baked Ore' }
    ]
  }),
  buildFieldMap({
    id: 'tundra', seed: 505, prevZone: 'desert', nextZone: 'volcano',
    landmarkName: 'Frostpeak Timber Lodge', scoutName: 'Ranger Freya',
    minibossId: 'm077', bossId: 'm078',
    chests: [
      { id: 'ch_td_1', x: 12, y: 8,  gold: 4600, items: [{ id: 'wp_frost_bow', qty: 1 }, { id: 'hp_pot_max', qty: 2 }], label: 'Northern Raider Chest' },
      { id: 'ch_td_2', x: 9,  y: 41, gold: 5200, items: [{ id: 'bt_frost', qty: 1 }, { id: 'stone_bless', qty: 2 }], label: 'Glacier Vault' },
      { id: 'ch_td_3', x: 55, y: 12, gold: 8200, items: [{ id: 'ar_frost_mail', qty: 1 }, { id: 'stone_bless', qty: 3 }], label: 'Emperor Boreas Hoard' }
    ],
    nodes: [
      { id: 'nd_td_1', x: 21, y: 34, itemId: 'mat_frost', qty: 2, label: 'Frost Essence Crystal' },
      { id: 'nd_td_2', x: 36, y: 11, itemId: 'mat_frost', qty: 2, label: 'Permafrost Vein' },
      { id: 'nd_td_3', x: 47, y: 29, itemId: 'stone_bless', qty: 1, label: 'Glacier Elunium' }
    ]
  }),
  buildFieldMap({
    id: 'volcano', seed: 606, prevZone: 'tundra', nextZone: 'abyss',
    landmarkName: 'Obsidian Iron Bastion', scoutName: 'Warden Kael',
    minibossId: 'm092', bossId: 'm093',
    chests: [
      { id: 'ch_vl_1', x: 12, y: 8,  gold: 8400, items: [{ id: 'wp_obsidian_axe', qty: 1 }, { id: 'hp_pot_max', qty: 3 }], label: 'Caldera Forged Chest' },
      { id: 'ch_vl_2', x: 9,  y: 41, gold: 9000, items: [{ id: 'wp_phoenix_staff', qty: 1 }, { id: 'stone_bless', qty: 3 }], label: 'Phoenix Roost Stash' },
      { id: 'ch_vl_3', x: 55, y: 12, gold: 14500, items: [{ id: 'ar_obsidian_plate', qty: 1 }, { id: 'stone_bless', qty: 4 }], label: 'Ignis Dragon Hoard' }
    ],
    nodes: [
      { id: 'nd_vl_1', x: 21, y: 34, itemId: 'mat_obsidian', qty: 2, label: 'Obsidian Magma Vein' },
      { id: 'nd_vl_2', x: 36, y: 11, itemId: 'mat_obsidian', qty: 2, label: 'Volcanic Anvil Ore' },
      { id: 'nd_vl_3', x: 47, y: 29, itemId: 'stone_bless',  qty: 1, label: 'Caldera Elunium' }
    ]
  }),
  buildFieldMap({
    id: 'abyss', seed: 707, prevZone: 'volcano', nextZone: null,
    landmarkName: 'Abyssal Gatehouse', scoutName: 'Oracle Vesper',
    minibossId: 'm106', bossId: 'm107', secretBossId: 'm108',
    chests: [
      { id: 'ch_ab_1', x: 12, y: 8,  gold: 16000, items: [{ id: 'hm_abyss_diadem', qty: 1 }, { id: 'hp_pot_max', qty: 4 }], label: 'Abyssal Diadem Coffer' },
      { id: 'ch_ab_2', x: 9,  y: 41, gold: 18000, items: [{ id: 'oh_abyss_aegis', qty: 1 }, { id: 'bt_abyss', qty: 1 }], label: 'Citadel Armory Vault' },
      { id: 'ch_ab_3', x: 55, y: 12, gold: 32000, items: [{ id: 'stone_bless', qty: 6 }, { id: 'hp_pot_max', qty: 5 }], label: 'Demon Lord Treasury' }
    ],
    nodes: [
      { id: 'nd_ab_1', x: 21, y: 34, itemId: 'mat_abyss', qty: 2, label: 'Abyssal Crystal Rift' },
      { id: 'nd_ab_2', x: 36, y: 11, itemId: 'mat_abyss', qty: 2, label: 'Void Core Fissure' },
      { id: 'nd_ab_3', x: 47, y: 29, itemId: 'stone_bless', qty: 2, label: 'Astral Elunium Seam' }
    ]
  })
];

export const MAPS = Object.fromEntries(MAPS_LIST.map((m) => [m.id, m]));

export function isTileWalkable(tile) {
  return tile === 0 || tile === 1 || tile === 2 || tile === 6 || tile === 8 || tile === 9;
}
