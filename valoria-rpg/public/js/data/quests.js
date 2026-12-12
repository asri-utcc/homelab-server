// Valoria Online — Main Story Chapters, Guild Mercenary Contracts & Bestiary Milestones (English Primary)

export const STORY_QUESTS = [
  {
    id: 'story_1', chapter: 1, title: 'Chapter 1: Awakening in Valoria',
    th: 'บทที่ 1: ปฐมบทผู้กล้าแห่งวาโลเรีย',
    giver: 'Guildmaster Elena', zone: 'meadow',
    desc: 'Venture east into Emerald Meadow, defeat 5 field monsters, and vanquish the MVP Boss Goblin King Grok.',
    objectives: [
      { type: 'kill_zone', zone: 'meadow', target: 5, label: 'Slay monsters in Emerald Meadow' },
      { type: 'kill_monster', monsterId: 'm016', target: 1, label: 'Defeat MVP: Goblin King Grok' }
    ],
    rewards: { gold: 450, exp: 320, rep: 100, items: [{ id: 'stone_enh', qty: 3 }, { id: 'hp_pot_m', qty: 4 }, { id: 'fly_wing', qty: 5 }] }
  },
  {
    id: 'story_2', chapter: 2, title: 'Chapter 2: Curse of the Darkwood',
    th: 'บทที่ 2: เงาต้องสาปแห่งป่าซิลวาน',
    giver: 'Guildmaster Elena', zone: 'darkwood',
    desc: 'Investigate the violet haze in Whispering Darkwood and slay Broodqueen Arachna.',
    objectives: [
      { type: 'kill_zone', zone: 'darkwood', target: 8, label: 'Slay monsters in Whispering Darkwood' },
      { type: 'kill_monster', monsterId: 'm032', target: 1, label: 'Defeat MVP: Broodqueen Arachna' }
    ],
    rewards: { gold: 1200, exp: 980, rep: 220, items: [{ id: 'stone_enh', qty: 5 }, { id: 'ac_fang_neck', qty: 1 }] }
  },
  {
    id: 'story_3', chapter: 3, title: 'Chapter 3: Echoes of the Crystal Cavern',
    th: 'บทที่ 3: เสียงสะท้อนในถ้ำคริสตัล',
    giver: 'Guildmaster Elena', zone: 'cavern',
    desc: 'Descend into the glittering Crystal Cavern and subdue Crystallis the Wyrm.',
    objectives: [
      { type: 'kill_zone', zone: 'cavern', target: 10, label: 'Slay monsters in Crystal Cavern' },
      { type: 'kill_monster', monsterId: 'm048', target: 1, label: 'Defeat MVP: Crystallis the Wyrm' }
    ],
    rewards: { gold: 2800, exp: 2600, rep: 380, items: [{ id: 'stone_bless', qty: 2 }, { id: 'hp_pot_l', qty: 4 }] }
  },
  {
    id: 'story_4', chapter: 4, title: 'Chapter 4: Tomb of the Sunfire Pharaoh',
    th: 'บทที่ 4: สุสานฟาโรห์ทะเลทรายสุริยัน',
    giver: 'Guildmaster Elena', zone: 'desert',
    desc: 'Cross Sunfire Wastes and end the undying curse of the Immortal Pharaoh.',
    objectives: [
      { type: 'kill_zone', zone: 'desert', target: 10, label: 'Slay monsters in Sunfire Wastes' },
      { type: 'kill_monster', monsterId: 'm063', target: 1, label: 'Defeat MVP: Immortal Pharaoh' }
    ],
    rewards: { gold: 5200, exp: 5800, rep: 560, items: [{ id: 'stone_bless', qty: 3 }, { id: 'ac_sun_scarab', qty: 1 }] }
  },
  {
    id: 'story_5', chapter: 5, title: 'Chapter 5: Crown of Frostpeak',
    th: 'บทที่ 5: มงกุฎเหมันต์แห่งยอดเขาน้ำแข็ง',
    giver: 'Guildmaster Elena', zone: 'tundra',
    desc: 'Brave the blizzards of Frostpeak Tundra and defeat Emperor Boreas.',
    objectives: [
      { type: 'kill_zone', zone: 'tundra', target: 10, label: 'Slay monsters in Frostpeak Tundra' },
      { type: 'kill_monster', monsterId: 'm078', target: 1, label: 'Defeat MVP: Emperor Boreas' }
    ],
    rewards: { gold: 9200, exp: 11500, rep: 820, items: [{ id: 'stone_bless', qty: 4 }, { id: 'hp_pot_max', qty: 3 }] }
  },
  {
    id: 'story_6', chapter: 6, title: 'Chapter 6: Crucible of Obsidian Caldera',
    th: 'บทที่ 6: เปลวเพลิงปล่องภูเขาไฟออบซิเดียน',
    giver: 'Guildmaster Elena', zone: 'volcano',
    desc: 'Climb the lava-scarred Obsidian Caldera and slay Ignis Flame Dragon.',
    objectives: [
      { type: 'kill_zone', zone: 'volcano', target: 12, label: 'Slay monsters in Obsidian Caldera' },
      { type: 'kill_monster', monsterId: 'm093', target: 1, label: 'Defeat MVP: Ignis Flame Dragon' }
    ],
    rewards: { gold: 15500, exp: 21000, rep: 1200, items: [{ id: 'ac_phoenix_feather', qty: 1 }, { id: 'stone_bless', qty: 5 }] }
  },
  {
    id: 'story_7', chapter: 7, title: 'Chapter 7: Siege of Abyssal Citadel',
    th: 'บทที่ 7: ศึกตัดสินปราสาทจอมมารอาบิส',
    giver: 'Guildmaster Elena', zone: 'abyss',
    desc: 'Storm Abyssal Citadel and defeat Demon Lord Malakor to save the realm!',
    objectives: [
      { type: 'kill_zone', zone: 'abyss', target: 12, label: 'Slay Abyssal Citadel legions' },
      { type: 'kill_monster', monsterId: 'm107', target: 1, label: 'Defeat MVP: Demon Lord Malakor' }
    ],
    rewards: { gold: 35000, exp: 50000, rep: 2500, items: [{ id: 'wp_abyss_sovereign', qty: 1 }, { id: 'ac_valoria_heart', qty: 1 }] }
  },
  {
    id: 'story_8', chapter: 8, title: 'Epilogue: Eternal Dragon of Time',
    th: 'บทพิเศษ: สยบเทพมังกรบรรพกาลแห่งความว่างเปล่า',
    giver: 'Guildmaster Elena', zone: 'abyss',
    desc: 'Ultimate Trial! Challenge and slay the Secret Lv.100 God-MVP "Chronos-Eterna".',
    objectives: [
      { type: 'kill_monster', monsterId: 'm108', target: 1, label: 'Defeat Secret MVP: Chronos-Eterna' }
    ],
    rewards: { gold: 80000, exp: 120000, rep: 5000, items: [{ id: 'ar_sovereign_mail', qty: 1 }, { id: 'stone_bless', qty: 10 }] }
  }
];

export const CONTRACT_TEMPLATES = [
  // Rank F — Emerald Meadow
  { id: 'ct_f1', rank: 'F', zone: 'meadow',   title: 'Bounty: Meadow Slime Sweep',    desc: 'Clear 4 roaming monsters threatening Emerald Meadow farms.', type: 'kill_zone', target: 4, rewards: { gold: 180, exp: 120, rep: 35, items: [{ id: 'hp_pot_s', qty: 4 }] } },
  { id: 'ct_f2', rank: 'F', zone: 'meadow',   title: 'Supply: Collect Jellopy',       desc: 'Bring 3 Jellopy to the Valoria Alchemist Guild.', type: 'collect', itemId: 'mat_slime', target: 3, rewards: { gold: 220, exp: 130, rep: 40, items: [{ id: 'mp_pot_s', qty: 4 }] } },
  { id: 'ct_f3', rank: 'F', zone: 'meadow',   title: 'Supply: Beast Fang Order',      desc: 'Blacksmith Borin requires 3 Beast Fangs for forging.', type: 'collect', itemId: 'mat_fang', target: 3, rewards: { gold: 260, exp: 160, rep: 45, items: [{ id: 'stone_enh', qty: 1 }] } },
  { id: 'ct_f4', rank: 'F', zone: 'meadow',   title: 'Mini-MVP: Alpha Silverfang',    desc: 'Hunt down Alpha Silverfang prowling southern Emerald Meadow.', type: 'kill_monster', monsterId: 'm015', target: 1, rewards: { gold: 420, exp: 280, rep: 75, items: [{ id: 'stone_enh', qty: 2 }] } },

  // Rank E — Darkwood
  { id: 'ct_e1', rank: 'E', zone: 'darkwood', title: 'Bounty: Darkwood Patrol',       desc: 'Eliminate 6 monsters in Whispering Darkwood to secure trade routes.', type: 'kill_zone', target: 6, rewards: { gold: 520, exp: 420, rep: 80, items: [{ id: 'hp_pot_m', qty: 3 }] } },
  { id: 'ct_e2', rank: 'E', zone: 'darkwood', title: 'Supply: Darkwood Core',         desc: 'Deliver 4 Darkwood Cores to the Arcane Tower.', type: 'collect', itemId: 'mat_wood', target: 4, rewards: { gold: 640, exp: 460, rep: 90, items: [{ id: 'stone_enh', qty: 2 }] } },
  { id: 'ct_e3', rank: 'E', zone: 'darkwood', title: 'Supply: Shadow Silk Weave',     desc: 'Gather 4 Shadow Silk strands for the guild tailor.', type: 'collect', itemId: 'mat_silk', target: 4, rewards: { gold: 680, exp: 480, rep: 95, items: [{ id: 'tonic_atk', qty: 2 }] } },
  { id: 'ct_e4', rank: 'E', zone: 'darkwood', title: 'Mini-MVP: Bloodmoon Lycan',     desc: 'Slay Bloodmoon Lycan lurking deep within Whispering Darkwood.', type: 'kill_monster', monsterId: 'm031', target: 1, rewards: { gold: 1100, exp: 880, rep: 145, items: [{ id: 'stone_enh', qty: 3 }] } },

  // Rank D — Crystal Cavern
  { id: 'ct_d1', rank: 'D', zone: 'cavern',   title: 'Bounty: Crystal Mine Escort',   desc: 'Defeat 7 hostile creatures inside Crystal Cavern.', type: 'kill_zone', target: 7, rewards: { gold: 1350, exp: 1200, rep: 150, items: [{ id: 'hp_pot_l', qty: 2 }] } },
  { id: 'ct_d2', rank: 'D', zone: 'cavern',   title: 'Supply: Crystal Shards',        desc: 'Deliver 5 Crystal Shards to the guild quartermaster.', type: 'collect', itemId: 'mat_crystal', target: 5, rewards: { gold: 1600, exp: 1350, rep: 170, items: [{ id: 'stone_bless', qty: 1 }] } },
  { id: 'ct_d3', rank: 'D', zone: 'cavern',   title: 'Mini-MVP: Colossal Runegolem',  desc: 'Shatter the Colossal Runegolem guarding the lower tunnels.', type: 'kill_monster', monsterId: 'm047', target: 1, rewards: { gold: 2400, exp: 2100, rep: 240, items: [{ id: 'stone_bless', qty: 1 }, { id: 'stone_enh', qty: 3 }] } },

  // Rank C — Sunfire Wastes
  { id: 'ct_c1', rank: 'C', zone: 'desert',   title: 'Bounty: Caravan Defense',       desc: 'Clear 8 monsters across Sunfire Wastes.', type: 'kill_zone', target: 8, rewards: { gold: 2800, exp: 2900, rep: 260, items: [{ id: 'hp_pot_l', qty: 3 }, { id: 'mp_pot_l', qty: 2 }] } },
  { id: 'ct_c2', rank: 'C', zone: 'desert',   title: 'Supply: Sunfire Rubies',        desc: 'Collect 5 Sunfire Rubies for the merchant syndicate.', type: 'collect', itemId: 'mat_sunruby', target: 5, rewards: { gold: 3400, exp: 3200, rep: 290, items: [{ id: 'stone_bless', qty: 2 }] } },
  { id: 'ct_c3', rank: 'C', zone: 'desert',   title: 'Mini-MVP: Djinn of Sirocco',    desc: 'Banish the Djinn of the Sirocco terrorizing the dunes.', type: 'kill_monster', monsterId: 'm062', target: 1, rewards: { gold: 4600, exp: 4800, rep: 380, items: [{ id: 'stone_bless', qty: 2 }, { id: 'hp_pot_max', qty: 1 }] } },

  // Rank B — Frostpeak Tundra
  { id: 'ct_b1', rank: 'B', zone: 'tundra',   title: 'Bounty: Frostpeak Expedition',  desc: 'Defeat 8 creatures in Frostpeak Tundra.', type: 'kill_zone', target: 8, rewards: { gold: 5200, exp: 6400, rep: 420, items: [{ id: 'hp_pot_max', qty: 2 }] } },
  { id: 'ct_b2', rank: 'B', zone: 'tundra',   title: 'Supply: Frost Essence',         desc: 'Deliver 5 Frost Essences from the snowy peaks.', type: 'collect', itemId: 'mat_frost', target: 5, rewards: { gold: 6400, exp: 7200, rep: 480, items: [{ id: 'stone_bless', qty: 3 }] } },
  { id: 'ct_b3', rank: 'B', zone: 'tundra',   title: 'Mini-MVP: Glacial Valkyrie',    desc: 'Challenge and defeat Glacial Valkyrie on Frostpeak.', type: 'kill_monster', monsterId: 'm077', target: 1, rewards: { gold: 8400, exp: 9600, rep: 620, items: [{ id: 'stone_bless', qty: 3 }, { id: 'hp_pot_max', qty: 2 }] } },

  // Rank A — Obsidian Caldera
  { id: 'ct_a1', rank: 'A', zone: 'volcano',  title: 'Bounty: Caldera Containment',   desc: 'Eliminate 9 fiery monsters inside Obsidian Caldera.', type: 'kill_zone', target: 9, rewards: { gold: 9800, exp: 13500, rep: 720, items: [{ id: 'stone_bless', qty: 3 }] } },
  { id: 'ct_a2', rank: 'A', zone: 'volcano',  title: 'Supply: Obsidian Ingots',       desc: 'Gather 5 Obsidian Ingots for royal armorers.', type: 'collect', itemId: 'mat_obsidian', target: 5, rewards: { gold: 12000, exp: 15000, rep: 820, items: [{ id: 'stone_bless', qty: 4 }] } },
  { id: 'ct_a3', rank: 'A', zone: 'volcano',  title: 'Mini-MVP: Eternal Phoenix',     desc: 'Vanquish the Eternal Phoenix soaring above the magma.', type: 'kill_monster', monsterId: 'm092', target: 1, rewards: { gold: 15800, exp: 20500, rep: 1050, items: [{ id: 'hp_pot_max', qty: 4 }, { id: 'stone_bless', qty: 4 }] } },

  // Rank S / SS — Abyssal Citadel & Bestiary Hunts
  { id: 'ct_s1', rank: 'S', zone: 'abyss',    title: 'Bounty: Citadel Vanguard',      desc: 'Defeat 10 demons across Abyssal Citadel.', type: 'kill_zone', target: 10, rewards: { gold: 18500, exp: 28000, rep: 1250, items: [{ id: 'stone_bless', qty: 5 }] } },
  { id: 'ct_s2', rank: 'S', zone: 'abyss',    title: 'Supply: Abyssal Hearts',        desc: 'Recover 4 Abyssal Hearts to weaken Malakor\'s barrier.', type: 'collect', itemId: 'mat_abyss', target: 4, rewards: { gold: 24000, exp: 34000, rep: 1500, items: [{ id: 'hp_pot_max', qty: 5 }, { id: 'stone_bless', qty: 5 }] } },
  { id: 'ct_ss1',rank: 'SS',zone: 'abyss',    title: 'Mythic Hunt: Deathlord Draconis',desc: 'Slay Deathlord Draconis, Supreme General of the Abyss.', type: 'kill_monster', monsterId: 'm106', target: 1, rewards: { gold: 32000, exp: 48000, rep: 2000, items: [{ id: 'stone_bless', qty: 6 }, { id: 'hp_pot_max', qty: 5 }] } },
  { id: 'ct_codex', rank: 'B', zone: 'all',   title: 'Scholar: Bestiary 20 Species',  desc: 'Discover and defeat at least 20 unique monster species.', type: 'codex_count', target: 20, rewards: { gold: 4000, exp: 3500, rep: 450, items: [{ id: 'stone_bless', qty: 3 }] } },
  { id: 'ct_codex50', rank: 'A', zone: 'all', title: 'Sage: Bestiary 50 Species',     desc: 'Defeat 50 of 108 unique monsters across Valoria.', type: 'codex_count', target: 50, rewards: { gold: 12000, exp: 14000, rep: 1100, items: [{ id: 'ac_phoenix_feather', qty: 1 }] } },
  { id: 'ct_codex100',rank: 'SS',zone: 'all', title: 'Grand Legend: 100 Monsters!',   desc: 'Conquer 100 unique monster species across all 7 regions!', type: 'codex_count', target: 100, rewards: { gold: 50000, exp: 80000, rep: 4000, items: [{ id: 'ac_valoria_heart', qty: 1 }, { id: 'stone_bless', qty: 10 }] } }
];

export const CODEX_MILESTONES = [
  { count: 10,  title: 'Field Explorer',     bonus: 'Max HP +80, ATK +6, MATK +6',  stats: { hp: 80, atk: 6, matk: 6 } },
  { count: 25,  title: 'Seasoned Hunter',    bonus: 'Max HP +180, ATK +14, MATK +14, CRIT +3%', stats: { hp: 180, atk: 14, matk: 14, crit: 3 } },
  { count: 50,  title: 'Realm Conqueror',    bonus: 'Max HP +360, ATK +30, MATK +30, CRIT +6%', stats: { hp: 360, atk: 30, matk: 30, crit: 6 } },
  { count: 75,  title: 'Grand Bestiarist',   bonus: 'Max HP +650, ATK +55, MATK +55, CRIT +10%', stats: { hp: 650, atk: 55, matk: 55, crit: 10 } },
  { count: 100, title: 'Sovereign of 100',   bonus: 'Max HP +1200, ATK +100, MATK +100, CRIT +15%, Silver +25%', stats: { hp: 1200, atk: 100, matk: 100, crit: 15, goldPct: 25 } }
];
