// Valoria Online — 8 Interconnected Ragnarok-Style Pixel-Art Regions (Valoria Forum + 7 Biomes)
// Tile codes:
// 0 = primary terrain (walkable), 1 = cobblestone road (walkable), 2 = lush grass/decor patch (walkable),
// 3 = water/lava/void (blocked), 4 = pine tree/pillar/crystal (blocked), 5 = wall/cliff/fence (blocked),
// 6 = wooden bridge (walkable), 7 = building facade/roof (blocked), 8 = marble/sanctum plaza (walkable),
// 9 = flower bed / rune accent (walkable)

export const MAP_W = 36;
export const MAP_H = 26;
export const TILE_SIZE = 44;

export const ZONES = [
  { id: 'town',     name: 'Valoria Forum',       en: 'Valoria Forum',       th: 'จัตุรัสเมืองหลวงวาโลเรีย', lvRange: 'Safe Zone',  minLv: 1,  theme: 'town',     accent: '#e8bd55', desc: 'Grand capital plaza inspired by Prontera — Guild Hall, Forge, Kafra Shop, Inn, Job Shrine, and Warp Pillar.' },
  { id: 'meadow',   name: 'Emerald Meadow',      en: 'Emerald Meadow',      th: 'ทุ่งหญ้ามรกต',             lvRange: 'Lv. 1–10',   minLv: 1,  theme: 'meadow',   accent: '#5cc46a', desc: 'Sunlit green fields outside the eastern gate. Ideal for Novice grinding, Slimes, and Goblin King Grok.' },
  { id: 'darkwood', name: 'Whispering Darkwood', en: 'Whispering Darkwood', th: 'ป่าต้องสาปซิลวาน',         lvRange: 'Lv. 11–22',  minLv: 10, theme: 'darkwood', accent: '#a274e6', desc: 'Misty enchanted forest teeming with Shadow Bats, Venom Spiders, and Broodqueen Arachna.' },
  { id: 'cavern',   name: 'Crystal Cavern',      en: 'Crystal Cavern',      th: 'ถ้ำผลึกคริสตัล',           lvRange: 'Lv. 22–35',  minLv: 20, theme: 'cavern',   accent: '#57c2ff', desc: 'Radiant subterranean tunnels filled with crystal golems and Crystallis the Wyrm.' },
  { id: 'desert',   name: 'Sunfire Wastes',      en: 'Sunfire Wastes',      th: 'ทะเลทรายสุริยัน',           lvRange: 'Lv. 34–48',  minLv: 32, theme: 'desert',   accent: '#f0a448', desc: 'Golden dunes, sandstone temples, and the cursed tomb of the Immortal Pharaoh.' },
  { id: 'tundra',   name: 'Frostpeak Tundra',    en: 'Frostpeak Tundra',    th: 'ยอดเขาเหมันต์',            lvRange: 'Lv. 47–62',  minLv: 45, theme: 'tundra',   accent: '#82ddff', desc: 'Snow-blanketed alpine fields with red-brick winding roads, pine groves, and Emperor Boreas.' },
  { id: 'volcano',  name: 'Obsidian Caldera',    en: 'Obsidian Caldera',    th: 'ปล่องภูเขาไฟออบซิเดียน',   lvRange: 'Lv. 61–78',  minLv: 60, theme: 'volcano',  accent: '#ff6438', desc: 'Scorching magma ridges inhabited by Hellhounds, Balrogs, and Ignis Flame Dragon.' },
  { id: 'abyss',    name: 'Abyssal Citadel',     en: 'Abyssal Citadel',     th: 'ปราสาทจอมมารอาบิส',        lvRange: 'Lv. 76–100', minLv: 75, theme: 'abyss',    accent: '#cf66ff', desc: 'Floating fortress of shadows — throne of Demon Lord Malakor and Secret MVP Chronos-Eterna.' }
];

export const ZONE_MAP = Object.fromEntries(ZONES.map((z) => [z.id, z]));

export const THEME_COLORS = {
  // Bright sunlit Prontera / Aurelia Forum palette (Screenshot 2 inspired)
  town: {
    ground: '#5d924b', ground2: '#528541',
    road: '#d6ccb8', road2: '#c7bba3', roadTrim: '#8c7e68',
    water: '#3a94c9', waterHi: '#7dd4ff',
    tree: '#2f6e39', treeHi: '#4fa156',
    wall: '#8c8376', wallHi: '#bdb4a4',
    bridge: '#a67647',
    floor: '#e6dfd0', floor2: '#dbd2bf', floorTrim: '#d4a644',
    flower: '#f7cf4d', roof: '#b5463b', roofHi: '#d66051',
    particle: 'pollen', ambient: 'rgba(255,248,220,0.03)'
  },
  meadow: {
    ground: '#619949', ground2: '#558c3e',
    road: '#c9ae7d', road2: '#ba9d6b', roadTrim: '#8a6f44',
    water: '#3693c4', waterHi: '#85dbff',
    tree: '#2d6b34', treeHi: '#509e4e',
    wall: '#787368', wallHi: '#a39d90',
    bridge: '#9c6c3e',
    floor: '#c4ba9b', floor2: '#b5aa8a', floorTrim: '#8c7f5e',
    flower: '#ffe45e', roof: '#9c523b', roofHi: '#bf6c50',
    particle: 'pollen', ambient: 'rgba(255,250,210,0.03)'
  },
  darkwood: {
    ground: '#334a3e', ground2: '#2a3f34',
    road: '#6b5e54', road2: '#5c5047', roadTrim: '#3d342e',
    water: '#2b5563', waterHi: '#62b3c4',
    tree: '#1e382b', treeHi: '#346348',
    wall: '#4b4459', wallHi: '#716782',
    bridge: '#6e5038',
    floor: '#524b63', floor2: '#463f54', floorTrim: '#9872d6',
    flower: '#b67cff', roof: '#4e2f69', roofHi: '#704496',
    particle: 'spores', ambient: 'rgba(90,45,140,0.08)'
  },
  cavern: {
    ground: '#343e54', ground2: '#2c3547',
    road: '#54637d', road2: '#48566e', roadTrim: '#2d374a',
    water: '#236e96', waterHi: '#6ce2ff',
    tree: '#49bdf2', treeHi: '#a8ecff',
    wall: '#242b3d', wallHi: '#424e6b',
    bridge: '#66758f',
    floor: '#465470', floor2: '#3c4861', floorTrim: '#63d8ff',
    flower: '#7ce8ff', roof: '#344769', roofHi: '#4c6794',
    particle: 'sparkle', ambient: 'rgba(40,120,210,0.06)'
  },
  desert: {
    ground: '#d9b573', ground2: '#cca662',
    road: '#e8cb92', road2: '#dbbc81', roadTrim: '#a88348',
    water: '#2c9cb8', waterHi: '#85ebff',
    tree: '#4e8a42', treeHi: '#76b85e',
    wall: '#9e7544', wallHi: '#c79c63',
    bridge: '#a87845',
    floor: '#d4ae6a', floor2: '#c49d5a', floorTrim: '#e8bd55',
    flower: '#f26a3d', roof: '#b5662c', roofHi: '#d98443',
    particle: 'sand', ambient: 'rgba(255,190,90,0.05)'
  },
  // Bright snowy winter town/field with red-brick cobblestone road (Screenshot 1 inspired!)
  tundra: {
    ground: '#c7d9ec', ground2: '#b8cde3',
    road: '#9c5a52', road2: '#8a4c45', roadTrim: '#573636',
    water: '#3d82b8', waterHi: '#9ee6ff',
    tree: '#2e5947', treeHi: '#eaf6ff',
    wall: '#6e849c', wallHi: '#a3bad1',
    bridge: '#8a684a',
    floor: '#b4c9de', floor2: '#a4bcd4', floorTrim: '#6792bd',
    flower: '#85e8ff', roof: '#8f3932', roofHi: '#e8f4ff',
    particle: 'snow', ambient: 'rgba(180,220,255,0.05)'
  },
  volcano: {
    ground: '#473636', ground2: '#3b2b2b',
    road: '#6b504a', road2: '#5c433e', roadTrim: '#362420',
    water: '#f2581f', waterHi: '#ffe066',
    tree: '#6b2c20', treeHi: '#ff7b38',
    wall: '#2b2020', wallHi: '#4f3a3a',
    bridge: '#594a48',
    floor: '#59423f', floor2: '#4d3835', floorTrim: '#ff7a33',
    flower: '#ff9d3b', roof: '#66241c', roofHi: '#96382b',
    particle: 'ember', ambient: 'rgba(255,80,25,0.07)'
  },
  abyss: {
    ground: '#2b213b', ground2: '#231a30',
    road: '#483863', road2: '#3d2e54', roadTrim: '#231933',
    water: '#5b1c85', waterHi: '#d87dff',
    tree: '#7a35bd', treeHi: '#d699ff',
    wall: '#1a1226', wallHi: '#3b2a54',
    bridge: '#594378',
    floor: '#3c2d54', floor2: '#322547', floorTrim: '#cf66ff',
    flower: '#e066ff', roof: '#4d2375', roofHi: '#793ab5',
    particle: 'void', ambient: 'rgba(130,40,210,0.09)'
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

function carvePath(grid, x1, y1, x2, y2, tile = 1, width = 2) {
  let x = x1, y = y1;
  while (x !== x2) {
    for (let w = 0; w < width; w++) {
      if (y + w >= 1 && y + w < MAP_H - 1 && x >= 1 && x < MAP_W - 1) {
        grid[y + w][x] = grid[y + w][x] === 3 ? 6 : tile;
      }
    }
    x += x < x2 ? 1 : -1;
  }
  while (y !== y2) {
    for (let w = 0; w < width; w++) {
      if (y >= 1 && y < MAP_H - 1 && x + w >= 1 && x + w < MAP_W - 1) {
        grid[y][x + w] = grid[y][x + w] === 3 ? 6 : tile;
      }
    }
    y += y < y2 ? 1 : -1;
  }
}

function buildTownMap() {
  const g = createEmptyGrid(0);
  paintRect(g, 0, 0, MAP_W, 1, 5);
  paintRect(g, 0, MAP_H - 1, MAP_W, 1, 5);
  paintRect(g, 0, 0, 1, MAP_H, 5);
  paintRect(g, MAP_W - 1, 0, 1, MAP_H, 5);

  // Grand White Marble Forum Plaza (like Aurelia Forum in Screenshot 2!)
  paintRect(g, 11, 7, 14, 11, 8);
  // Broad Marble Boulevards
  paintRect(g, 16, 2, 4, MAP_H - 4, 8);
  paintRect(g, 2, 11, MAP_W - 4, 3, 1);

  // Scenic Garden Pond in Bottom-Left Park
  paintRect(g, 3, 17, 6, 5, 3);
  paintRect(g, 5, 16, 3, 1, 9);
  paintRect(g, 9, 18, 1, 3, 9);

  // Buildings (7 = building roof & timber wall)
  paintRect(g, 3, 3, 7, 4, 7);   // Guild Hall (Top-Left)
  paintRect(g, 5, 7, 3, 4, 1);
  paintRect(g, 26, 3, 7, 4, 7);  // Blacksmith Forge (Top-Right)
  paintRect(g, 28, 7, 3, 4, 1);
  paintRect(g, 26, 16, 7, 4, 7); // Royal Inn (Bottom-Right)
  paintRect(g, 28, 14, 3, 2, 1);
  paintRect(g, 15, 2, 6, 2, 8);  // Job Sanctuary (Top-Center)
  g[2][14] = 4; g[2][21] = 4;

  // Ornamental Trees & Flower Beds
  const trees = [
    [2,2],[11,3],[12,3],[23,3],[24,3],[33,2],[33,9],[2,9],
    [11,20],[12,22],[23,20],[24,22],[33,22],[2,23],[13,6],[22,6]
  ];
  for (const [tx, ty] of trees) g[ty][tx] = 4;
  const flowers = [
    [11,7],[24,7],[11,17],[24,17],[14,10],[21,10],[14,14],[21,14],
    [4,15],[8,15],[25,10],[10,10]
  ];
  for (const [fx, fy] of flowers) g[fy][fx] = 9;

  // East Gate to Emerald Meadow
  g[11][MAP_W - 1] = 1;
  g[12][MAP_W - 1] = 1;
  g[13][MAP_W - 1] = 1;

  return {
    id: 'town',
    grid: g,
    spawn: { x: 17, y: 12 },
    portals: [
      { id: 'p_to_meadow', x: MAP_W - 2, y: 12, toZone: 'meadow', toX: 2, toY: 12, label: 'Emerald Meadow →' }
    ],
    waystone: { x: 18, y: 10, label: 'Kafra Warp Pillar' },
    shrine:   { x: 17, y: 15, label: 'Holy Fountain (Full Heal)' },
    props: [
      { kind: 'lamp', x: 15, y: 9 }, { kind: 'lamp', x: 20, y: 9 },
      { kind: 'lamp', x: 15, y: 15 }, { kind: 'lamp', x: 20, y: 15 },
      { kind: 'banner', x: 15, y: 4 }, { kind: 'banner', x: 20, y: 4 },
      { kind: 'crates', x: 10, y: 14 }, { kind: 'crates', x: 25, y: 15 },
      { kind: 'sign', x: 32, y: 10, label: 'Meadow Lv.1-10 →' }
    ],
    npcs: [
      { id: 'npc_guild', name: 'Guildmaster Elena', role: 'contracts', x: 6,  y: 8,  color: '#e5b84b', icon: '📜', greeting: 'Welcome to Valoria Guild! Accept Mercenary Bounties and advance your Main Story quests here.' },
      { id: 'npc_forge', name: 'Blacksmith Borin',  role: 'forge',     x: 29, y: 8,  color: '#e8683b', icon: '⚒️', greeting: 'Bring your Oridecon and Enriched Elunium! I refine gear up to +15 and forge Legendary weapons.' },
      { id: 'npc_shop',  name: 'Kafra Merchant Aria', role: 'shop',    x: 12, y: 12, color: '#5cc46a', icon: '🏪', greeting: 'Stock up on Red & Blue Potions, Fly Wings, Butterfly Wings, and beginner gear!' },
      { id: 'npc_inn',   name: 'Innkeeper Barnaby', role: 'inn',       x: 29, y: 15, color: '#5fa8e8', icon: '🛏️', greeting: 'Rest at Valoria Inn for full HP/SP recovery plus a hearty +12% Attack & HP Feast Buff!' },
      { id: 'npc_sage',  name: 'Job Master Orion',  role: 'class',     x: 18, y: 4,  color: '#b87dff', icon: '🔮', greeting: 'Ready to switch Jobs, promote to Tier 2 (Lv.15) or Tier 3 (Lv.35), or upgrade skills?' },
      { id: 'npc_guard', name: 'Captain Aldric',    role: 'talk',      x: 32, y: 11, color: '#a8b4c4', icon: '🛡️', greeting: 'East Gate leads to Emerald Meadow! Press F to toggle Auto-Bot, Space to attack, Shift to Dash, and R to Sit & Regen.' }
    ],
    chests: [
      { id: 'ch_town_1', x: 10, y: 20, gold: 200, items: [{ id: 'hp_pot_s', qty: 5 }, { id: 'mp_pot_s', qty: 4 }, { id: 'fly_wing', qty: 5 }, { id: 'stone_enh', qty: 1 }], label: 'Novice Supply Chest' },
      { id: 'ch_town_2', x: 24, y: 5,  gold: 150, items: [{ id: 'ac_copper_ring', qty: 1 }], label: 'Forgemaster Secret Stash' }
    ],
    nodes: [],
    roamAnchors: []
  };
}

function buildFieldMap(cfg) {
  const rand = seededRand(cfg.seed);
  const g = createEmptyGrid(0);

  paintRect(g, 0, 0, MAP_W, 1, 5);
  paintRect(g, 0, MAP_H - 1, MAP_W, 1, 5);
  paintRect(g, 0, 0, 1, MAP_H, 5);
  paintRect(g, MAP_W - 1, 0, 1, MAP_H, 5);

  for (let r = 1; r < MAP_H - 1; r++) {
    for (let c = 1; c < MAP_W - 1; c++) {
      const v = rand();
      if (v < 0.22) g[r][c] = 2;
      else if (v < 0.25) g[r][c] = 9;
    }
  }

  // River / Lava / Void channel cutting across mid-map with bridges
  const riverX = 15 + (cfg.seed % 4);
  for (let r = 1; r < MAP_H - 1; r++) {
    const wobble = Math.round(Math.sin(r * 0.42 + cfg.seed) * 1.4);
    const cx = Math.max(9, Math.min(MAP_W - 10, riverX + wobble));
    g[r][cx] = 3;
    g[r][cx + 1] = 3;
  }

  // Natural trees / rocks / crystal spires
  for (let i = 0; i < 68; i++) {
    const rx = 2 + Math.floor(rand() * (MAP_W - 4));
    const ry = 2 + Math.floor(rand() * (MAP_H - 4));
    if (g[ry][rx] !== 3) g[ry][rx] = rand() < 0.74 ? 4 : 5;
  }

  // Scenic lodge / outpost cottage in upper-left on field maps (like Screenshot 1's snow cottage!)
  if (cfg.id === 'tundra' || cfg.id === 'meadow' || cfg.id === 'darkwood') {
    paintRect(g, 11, 2, 4, 3, 7);
    paintRect(g, 11, 5, 4, 2, 1);
  }

  // Boss Sanctum Arena in Northeast
  paintRect(g, 25, 4, 9, 8, 8);
  for (let c = 25; c <= 33; c++) { g[4][c] = 5; g[11][c] = 5; }
  for (let r = 4; r <= 11; r++) { g[r][25] = 5; g[r][33] = 5; }
  g[7][25] = 8; g[8][25] = 8;
  g[11][28] = 8; g[11][29] = 8;

  // Mini-Boss Clearing
  paintRect(g, 19, 17, 7, 5, 8);

  // Entry & Exit Plazas
  paintRect(g, 1, 10, 4, 5, 1);
  if (cfg.nextZone) paintRect(g, MAP_W - 5, 18, 4, 5, 1);

  // Guaranteed walkable roads
  carvePath(g, 2, 12, 8, 12, 1, 2);
  carvePath(g, 8, 12, 8, 6, 1, 2);
  carvePath(g, 8, 12, 24, 8, 1, 2);
  carvePath(g, 24, 8, 29, 8, 8, 2);
  carvePath(g, 10, 12, 21, 19, 1, 2);
  carvePath(g, 22, 19, 29, 19, 1, 2);
  carvePath(g, 29, 19, 29, 11, 1, 2);
  if (cfg.nextZone) carvePath(g, 29, 19, MAP_W - 2, 19, 1, 2);

  for (const ch of cfg.chests) {
    paintRect(g, ch.x - 1, ch.y - 1, 3, 3, 2);
    carvePath(g, ch.x, ch.y, 10, 12, 1, 1);
  }
  for (const nd of cfg.nodes) {
    paintRect(g, nd.x - 1, nd.y - 1, 3, 3, 2);
  }
  paintRect(g, 5, 10, 4, 4, 8);

  g[12][0] = 1; g[13][0] = 1;
  if (cfg.nextZone) { g[19][MAP_W - 1] = 1; g[20][MAP_W - 1] = 1; }

  const portals = [
    { id: `p_${cfg.id}_back`, x: 1, y: 12, toZone: cfg.prevZone, toX: cfg.prevZone === 'town' ? MAP_W - 3 : MAP_W - 3, toY: cfg.prevZone === 'town' ? 12 : 19, label: `← ${ZONE_MAP[cfg.prevZone].name}` }
  ];
  if (cfg.nextZone) {
    portals.push({ id: `p_${cfg.id}_next`, x: MAP_W - 2, y: 19, toZone: cfg.nextZone, toX: 2, toY: 12, label: `${ZONE_MAP[cfg.nextZone].name} →` });
  }

  const props = [
    { kind: 'lamp', x: 5, y: 10 }, { kind: 'lamp', x: 8, y: 10 },
    { kind: 'sign', x: 4, y: 11, label: ZONE_MAP[cfg.id].lvRange },
    { kind: 'crates', x: 10, y: 6 }
  ];
  if (cfg.id === 'tundra') {
    props.push({ kind: 'snowman', x: 9, y: 9 }, { kind: 'snowman', x: 20, y: 13 }, { kind: 'crates', x: 15, y: 6 });
  }

  return {
    id: cfg.id,
    grid: g,
    spawn: { x: 3, y: 12 },
    portals,
    waystone: { x: 6, y: 11, label: `${ZONE_MAP[cfg.id].name} Waystone` },
    shrine:   { x: 7, y: 13, label: 'Healing Shrine (Full HP/SP)' },
    props,
    npcs: cfg.npcs || [],
    chests: cfg.chests,
    nodes: cfg.nodes,
    bossAnchor: { x: 29, y: 7, monsterId: cfg.bossId },
    secretBossAnchor: cfg.secretBossId ? { x: 31, y: 22, monsterId: cfg.secretBossId } : null,
    minibossAnchor: { x: 22, y: 19, monsterId: cfg.minibossId },
    // 14 dense lively RO-style mob anchors across the field!
    roamAnchors: [
      { x: 8,  y: 5 },  { x: 11, y: 8 },  { x: 13, y: 11 },
      { x: 7,  y: 18 }, { x: 12, y: 20 }, { x: 14, y: 16 },
      { x: 20, y: 5 },  { x: 22, y: 9 },  { x: 23, y: 13 },
      { x: 18, y: 14 }, { x: 25, y: 15 }, { x: 29, y: 14 },
      { x: 32, y: 15 }, { x: 17, y: 22 }
    ]
  };
}

const MAPS_LIST = [
  buildTownMap(),
  buildFieldMap({
    id: 'meadow', seed: 101, prevZone: 'town', nextZone: 'darkwood',
    minibossId: 'm015', bossId: 'm016',
    chests: [
      { id: 'ch_md_1', x: 8,  y: 3,  gold: 180, items: [{ id: 'wp_meadow_blade', qty: 1 }, { id: 'hp_pot_s', qty: 3 }], label: 'Meadow Traveler Chest' },
      { id: 'ch_md_2', x: 5,  y: 22, gold: 220, items: [{ id: 'stone_enh', qty: 2 }, { id: 'mp_pot_s', qty: 3 }], label: 'Old Oak Stash' },
      { id: 'ch_md_3', x: 31, y: 6,  gold: 360, items: [{ id: 'ar_chain', qty: 1 }, { id: 'stone_enh', qty: 2 }], label: 'Goblin King Treasury' }
    ],
    nodes: [
      { id: 'nd_md_1', x: 11, y: 17, itemId: 'mat_slime', qty: 2, label: 'Jellopy Spring' },
      { id: 'nd_md_2', x: 19, y: 5,  itemId: 'mat_fang',  qty: 2, label: 'Beast Den' }
    ]
  }),
  buildFieldMap({
    id: 'darkwood', seed: 202, prevZone: 'meadow', nextZone: 'cavern',
    minibossId: 'm031', bossId: 'm032',
    chests: [
      { id: 'ch_dw_1', x: 8,  y: 3,  gold: 480, items: [{ id: 'wp_sylvan_staff', qty: 1 }, { id: 'hp_pot_m', qty: 2 }], label: 'Sylvan Sage Chest' },
      { id: 'ch_dw_2', x: 4,  y: 22, gold: 520, items: [{ id: 'bt_wind', qty: 1 }, { id: 'stone_enh', qty: 3 }], label: 'Shadow Ranger Cache' },
      { id: 'ch_dw_3', x: 31, y: 6,  gold: 900, items: [{ id: 'ar_shadow_garb', qty: 1 }, { id: 'stone_bless', qty: 1 }], label: 'Broodqueen Hoard' }
    ],
    nodes: [
      { id: 'nd_dw_1', x: 11, y: 17, itemId: 'mat_wood', qty: 2, label: 'Ancient Heartwood' },
      { id: 'nd_dw_2', x: 20, y: 5,  itemId: 'mat_silk', qty: 2, label: 'Shadow Cocoon' }
    ]
  }),
  buildFieldMap({
    id: 'cavern', seed: 303, prevZone: 'darkwood', nextZone: 'desert',
    minibossId: 'm047', bossId: 'm048',
    chests: [
      { id: 'ch_cv_1', x: 9,  y: 3,  gold: 1100, items: [{ id: 'wp_crystal_saber', qty: 1 }, { id: 'hp_pot_l', qty: 2 }], label: 'Crystal Vein Coffer' },
      { id: 'ch_cv_2', x: 5,  y: 22, gold: 1250, items: [{ id: 'oh_crystal_orb', qty: 1 }, { id: 'stone_bless', qty: 1 }], label: 'Dwarven Relic Box' },
      { id: 'ch_cv_3', x: 31, y: 6,  gold: 2100, items: [{ id: 'ar_crystal_plate', qty: 1 }, { id: 'stone_bless', qty: 2 }], label: 'Crystallis Hoard' }
    ],
    nodes: [
      { id: 'nd_cv_1', x: 11, y: 17, itemId: 'mat_crystal', qty: 2, label: 'Pure Crystal Cluster' },
      { id: 'nd_cv_2', x: 19, y: 5,  itemId: 'stone_enh',   qty: 2, label: 'Oridecon Seam' }
    ]
  }),
  buildFieldMap({
    id: 'desert', seed: 404, prevZone: 'cavern', nextZone: 'tundra',
    minibossId: 'm062', bossId: 'm063',
    chests: [
      { id: 'ch_ds_1', x: 9,  y: 3,  gold: 2200, items: [{ id: 'wp_sun_greatsword', qty: 1 }, { id: 'hp_pot_l', qty: 3 }], label: 'Sunfire Sarcophagus' },
      { id: 'ch_ds_2', x: 5,  y: 22, gold: 2400, items: [{ id: 'hm_sun_crown', qty: 1 }, { id: 'stone_bless', qty: 2 }], label: 'Oasis Strongbox' },
      { id: 'ch_ds_3', x: 31, y: 6,  gold: 4200, items: [{ id: 'ar_desert_robe', qty: 1 }, { id: 'stone_bless', qty: 2 }], label: 'Pharaoh Vault' }
    ],
    nodes: [
      { id: 'nd_ds_1', x: 11, y: 17, itemId: 'mat_sunruby', qty: 2, label: 'Sunfire Ruby Deposit' },
      { id: 'nd_ds_2', x: 19, y: 5,  itemId: 'mat_sunruby', qty: 2, label: 'Desert Gem Outcrop' }
    ]
  }),
  buildFieldMap({
    id: 'tundra', seed: 505, prevZone: 'desert', nextZone: 'volcano',
    minibossId: 'm077', bossId: 'm078',
    chests: [
      { id: 'ch_td_1', x: 9,  y: 3,  gold: 4200, items: [{ id: 'wp_frost_bow', qty: 1 }, { id: 'hp_pot_max', qty: 2 }], label: 'Northern Raider Chest' },
      { id: 'ch_td_2', x: 5,  y: 22, gold: 4600, items: [{ id: 'bt_frost', qty: 1 }, { id: 'stone_bless', qty: 2 }], label: 'Glacier Vault' },
      { id: 'ch_td_3', x: 31, y: 6,  gold: 7500, items: [{ id: 'ar_frost_mail', qty: 1 }, { id: 'stone_bless', qty: 3 }], label: 'Emperor Boreas Hoard' }
    ],
    nodes: [
      { id: 'nd_td_1', x: 11, y: 17, itemId: 'mat_frost', qty: 2, label: 'Frost Essence Crystal' },
      { id: 'nd_td_2', x: 19, y: 5,  itemId: 'mat_frost', qty: 2, label: 'Permafrost Vein' }
    ]
  }),
  buildFieldMap({
    id: 'volcano', seed: 606, prevZone: 'tundra', nextZone: 'abyss',
    minibossId: 'm092', bossId: 'm093',
    chests: [
      { id: 'ch_vl_1', x: 9,  y: 3,  gold: 7800, items: [{ id: 'wp_obsidian_axe', qty: 1 }, { id: 'hp_pot_max', qty: 3 }], label: 'Caldera Forged Chest' },
      { id: 'ch_vl_2', x: 5,  y: 22, gold: 8200, items: [{ id: 'wp_phoenix_staff', qty: 1 }, { id: 'stone_bless', qty: 3 }], label: 'Phoenix Roost Stash' },
      { id: 'ch_vl_3', x: 31, y: 6,  gold: 13500,items: [{ id: 'ar_obsidian_plate', qty: 1 }, { id: 'stone_bless', qty: 4 }], label: 'Ignis Dragon Hoard' }
    ],
    nodes: [
      { id: 'nd_vl_1', x: 11, y: 17, itemId: 'mat_obsidian', qty: 2, label: 'Obsidian Magma Vein' },
      { id: 'nd_vl_2', x: 19, y: 5,  itemId: 'mat_obsidian', qty: 2, label: 'Volcanic Anvil Ore' }
    ]
  }),
  buildFieldMap({
    id: 'abyss', seed: 707, prevZone: 'volcano', nextZone: null,
    minibossId: 'm106', bossId: 'm107', secretBossId: 'm108',
    chests: [
      { id: 'ch_ab_1', x: 9,  y: 3,  gold: 15000, items: [{ id: 'hm_abyss_diadem', qty: 1 }, { id: 'hp_pot_max', qty: 4 }], label: 'Abyssal Diadem Coffer' },
      { id: 'ch_ab_2', x: 5,  y: 22, gold: 16500, items: [{ id: 'oh_abyss_aegis', qty: 1 }, { id: 'bt_abyss', qty: 1 }], label: 'Citadel Armory Vault' },
      { id: 'ch_ab_3', x: 31, y: 6,  gold: 30000, items: [{ id: 'stone_bless', qty: 6 }, { id: 'hp_pot_max', qty: 5 }], label: 'Demon Lord Treasury' }
    ],
    nodes: [
      { id: 'nd_ab_1', x: 11, y: 17, itemId: 'mat_abyss', qty: 2, label: 'Abyssal Crystal Rift' },
      { id: 'nd_ab_2', x: 19, y: 5,  itemId: 'mat_abyss', qty: 2, label: 'Void Core Fissure' }
    ]
  })
];

export const MAPS = Object.fromEntries(MAPS_LIST.map((m) => [m.id, m]));

export function isTileWalkable(tile) {
  return tile === 0 || tile === 1 || tile === 2 || tile === 6 || tile === 8 || tile === 9;
}
