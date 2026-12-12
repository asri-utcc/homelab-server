// Valoria Online — Ragnarok-Style Equipment, Potions, Fly/Butterfly Wings, Materials, Affixes & Forge Recipes

export const RARITIES = {
  common:    { id: 'common',    name: 'Common',    th: 'ธรรมดา', color: '#8a8275', darkColor: '#665f54', mult: 1.00, affixes: 0 },
  uncommon:  { id: 'uncommon',  name: 'Uncommon',  th: 'หายาก',  color: '#2e9e4b', darkColor: '#257d3b', mult: 1.18, affixes: 1 },
  rare:      { id: 'rare',      name: 'Rare',      th: 'แรร์',   color: '#2a75d9', darkColor: '#1f5fb5', mult: 1.40, affixes: 1 },
  epic:      { id: 'epic',      name: 'Epic',      th: 'อีปิก',  color: '#8e44d9', darkColor: '#7230b5', mult: 1.72, affixes: 2 },
  legendary: { id: 'legendary', name: 'Legendary', th: 'ตำนาน',  color: '#c98812', darkColor: '#a36b08', mult: 2.15, affixes: 3 }
};

export const EQUIP_SLOTS = [
  { id: 'weapon',    name: 'Weapon',    th: 'อาวุธ',        icon: '⚔️' },
  { id: 'offhand',   name: 'Off-Hand',  th: 'โล่/อาวุธรอง', icon: '🛡️' },
  { id: 'helmet',    name: 'Headgear',  th: 'หมวก',        icon: '🪖' },
  { id: 'armor',     name: 'Armor',     th: 'เกราะลำตัว',   icon: '🥋' },
  { id: 'boots',     name: 'Footgear',  th: 'รองเท้า',      icon: '👢' },
  { id: 'accessory', name: 'Accessory', th: 'เครื่องประดับ', icon: '💍' }
];

export const BONUS_AFFIXES = [
  { id: 'crit',      label: 'CRIT',       stat: 'crit',      min: 3,  max: 9,  suffix: '%' },
  { id: 'lifesteal', label: 'Lifesteal',  stat: 'lifesteal', min: 2,  max: 6,  suffix: '%' },
  { id: 'goldPct',   label: 'Silver Drop',stat: 'goldPct',   min: 6,  max: 16, suffix: '%' },
  { id: 'expPct',    label: 'Bonus EXP',  stat: 'expPct',    min: 5,  max: 14, suffix: '%' },
  { id: 'evade',     label: 'FLEE',       stat: 'evade',     min: 3,  max: 8,  suffix: '%' },
  { id: 'hpBonus',   label: 'Max HP',     stat: 'hp',        min: 25, max: 95, suffix: '' },
  { id: 'mpBonus',   label: 'Max SP',     stat: 'mp',        min: 15, max: 55, suffix: '' },
  { id: 'spdBonus',  label: 'ASPD',       stat: 'spd',       min: 2,  max: 8,  suffix: '' }
];

const RAW_ITEMS = [
  // === CONSUMABLES (Classic Ragnarok Potions & Wings) ===
  { id: 'hp_pot_s',     name: 'Red Potion',         en: 'Red Potion',         th: 'ยาแดงฟื้นเลือด',    type: 'consumable', rarity: 'common',   icon: '🧪', price: 25,   effect: { healHp: 110 },  desc: 'Restores 110 HP immediately.' },
  { id: 'hp_pot_m',     name: 'Orange Potion',      en: 'Orange Potion',      th: 'ยาส้มฟื้นเลือด',    type: 'consumable', rarity: 'uncommon', icon: '🧪', price: 85,   effect: { healHp: 320 },  desc: 'Restores 320 HP immediately.' },
  { id: 'hp_pot_l',     name: 'White Potion',       en: 'White Potion',       th: 'ยาขาวฟื้นเลือด',    type: 'consumable', rarity: 'rare',     icon: '⚗️', price: 240,  effect: { healHp: 850 },  desc: 'Restores 850 HP immediately.' },
  { id: 'hp_pot_max',   name: 'Yggdrasil Berry',    en: 'Yggdrasil Berry',    th: 'ผลอิกดราซิล',      type: 'consumable', rarity: 'epic',     icon: '🏺', price: 650,  effect: { healHpPct: 0.75, healMpPct: 0.50 }, desc: 'Restores 75% HP & 50% SP instantly.' },
  { id: 'mp_pot_s',     name: 'Blue Potion',        en: 'Blue Potion',        th: 'ยาน้ำเงินฟื้น SP',  type: 'consumable', rarity: 'common',   icon: '💧', price: 30,   effect: { healMp: 65 },   desc: 'Restores 65 SP immediately.' },
  { id: 'mp_pot_m',     name: 'Royal Blue Potion',  en: 'Royal Blue Potion',  th: 'ยาน้ำเงินกลาง',    type: 'consumable', rarity: 'uncommon', icon: '💧', price: 95,   effect: { healMp: 185 },  desc: 'Restores 185 SP immediately.' },
  { id: 'mp_pot_l',     name: 'Ether Flask',        en: 'Ether Flask',        th: 'ขวดอีเธอร์ใหญ่',   type: 'consumable', rarity: 'rare',     icon: '🫧', price: 260,  effect: { healMp: 460 },  desc: 'Restores 460 SP immediately.' },
  { id: 'fly_wing',     name: 'Fly Wing',           en: 'Fly Wing',           th: 'ปีกแมลงวัน (วาร์ปสุ่ม)', type: 'consumable', rarity: 'common', icon: '🪽', price: 20,   effect: { flyWing: true }, desc: 'Teleports to a random spot on the current map.' },
  { id: 'return_scroll',name: 'Butterfly Wing',     en: 'Butterfly Wing',     th: 'ปีกผีเสื้อ (กลับเมือง)', type: 'consumable', rarity: 'uncommon', icon: '🦋', price: 55, effect: { teleportTown: true }, desc: 'Instantly warps back to Valoria Forum.' },
  { id: 'antidote',     name: 'Green Herb',         en: 'Green Herb',         th: 'สมุนไพรแก้พิษ',     type: 'consumable', rarity: 'common',   icon: '🌿', price: 35,   effect: { cleanse: true, healHp: 60 }, desc: 'Cleanses all status ailments and heals 60 HP.' },
  { id: 'tonic_atk',    name: 'Box of Resentment',  en: 'Box of Resentment',  th: 'ยาปลุกพลังโจมตี',   type: 'consumable', rarity: 'uncommon', icon: '🔥', price: 110,  effect: { status: 'atkUp', duration: 30 }, desc: 'Boosts ATK & MATK +28% for 30s.' },
  { id: 'tonic_def',    name: 'Steel Elixir',       en: 'Steel Elixir',       th: 'ยาเกราะศิลา',       type: 'consumable', rarity: 'uncommon', icon: '🛡️', price: 110,  effect: { status: 'defUp', duration: 30 }, desc: 'Boosts DEF & MDEF +35% for 30s.' },
  { id: 'tonic_spd',    name: 'Awakening Potion',   en: 'Awakening Potion',   th: 'ยาเร่งความเร็ว',    type: 'consumable', rarity: 'uncommon', icon: '💨', price: 120,  effect: { status: 'haste', duration: 35 }, desc: 'Boosts Move SPD, ASPD +32% & CRIT +12% for 35s.' },
  { id: 'respec_stone', name: 'Neuralizer Crystal', en: 'Neuralizer Crystal', th: 'ผลึกรีเซ็ตสเตตัส',  type: 'consumable', rarity: 'rare',     icon: '🔮', price: 500,  effect: { respec: true }, desc: 'Resets all allocated Stat & Skill Points.' },

  // === MATERIALS & UPGRADE STONES ===
  { id: 'stone_enh',    name: 'Oridecon',           en: 'Oridecon',           th: 'หินตีบวกโอริเดคอน', type: 'material', rarity: 'uncommon', icon: '💎', price: 120,  desc: 'Refines equipment from +1 up to +15 at the Forge.' },
  { id: 'stone_bless',  name: 'Enriched Elunium',   en: 'Enriched Elunium',   th: 'หินตีบวกศักดิ์สิทธิ์', type: 'material', rarity: 'rare', icon: '✨', price: 380,  desc: 'Adds +20% Refine rate & prevents downgrade on failure.' },
  { id: 'mat_slime',    name: 'Jellopy',            en: 'Jellopy',            th: 'เจลโลปีมรกต',      type: 'material', rarity: 'common',   icon: '🟢', price: 14,   desc: 'Translucent gel dropped by Emerald Meadow slimes.' },
  { id: 'mat_fang',     name: 'Beast Fang',         en: 'Beast Fang',         th: 'เขี้ยวอสูรป่า',     type: 'material', rarity: 'common',   icon: '🦷', price: 22,   desc: 'Sharp fang sought by blacksmiths and guild bounties.' },
  { id: 'mat_wood',     name: 'Darkwood Core',      en: 'Darkwood Core',      th: 'แก่นไม้ต้องสาป',    type: 'material', rarity: 'uncommon', icon: '🪵', price: 42,   desc: 'Cursed heartwood harvested in Whispering Darkwood.' },
  { id: 'mat_silk',     name: 'Shadow Silk',        en: 'Shadow Silk',        th: 'ใยแมงมุมเงา',      type: 'material', rarity: 'uncommon', icon: '🕸️', price: 48,   desc: 'Supple spider thread ideal for light assassin garb.' },
  { id: 'mat_crystal',  name: 'Crystal Shard',      en: 'Crystal Shard',      th: 'เศษผลึกคริสตัล',    type: 'material', rarity: 'rare',     icon: '🔷', price: 85,   desc: 'Luminous mineral prism from Crystal Cavern.' },
  { id: 'mat_sunruby',  name: 'Sunfire Ruby',       en: 'Sunfire Ruby',       th: 'ทับทิมสุริยัน',     type: 'material', rarity: 'rare',     icon: '♦️', price: 135,  desc: 'Radiant gemstone unearthed in Sunfire Wastes.' },
  { id: 'mat_frost',    name: 'Frost Essence',      en: 'Frost Essence',      th: 'แก่นเหมันต์',       type: 'material', rarity: 'epic',     icon: '❄️', price: 210,  desc: 'Crystallized winter core from Frostpeak Tundra.' },
  { id: 'mat_obsidian', name: 'Obsidian Ingot',     en: 'Obsidian Ingot',     th: 'แท่งออบซิเดียน',   type: 'material', rarity: 'epic',     icon: '🌋', price: 320,  desc: 'Volcanic alloy forged in Obsidian Caldera.' },
  { id: 'mat_abyss',    name: 'Abyssal Heart',      en: 'Abyssal Heart',      th: 'หัวใจอาบิส',       type: 'material', rarity: 'legendary',icon: '🖤', price: 580,  desc: 'Dark core from Abyssal Citadel for Legendary forging.' },

  // === WEAPONS (Lv.1 -> Lv.80) ===
  { id: 'wp_iron_sword',    name: 'Adventurer Sword',   en: 'Adventurer Sword',   th: 'ดาบเหล็กนักผจญภัย',   type: 'equip', slot: 'weapon', lv: 1,  rarity: 'common',    icon: '🗡️', price: 70,   stats: { atk: 14, crit: 2 }, desc: 'Balanced steel blade for novice swordsmen.' },
  { id: 'wp_oak_staff',     name: 'Oak Mage Staff',     en: 'Oak Mage Staff',     th: 'คทาไม้โอ๊คเวทย์',     type: 'equip', slot: 'weapon', lv: 1,  rarity: 'common',    icon: '🪄', price: 70,   stats: { matk: 16, mp: 20 }, desc: 'Rune-carved staff channeling elemental spells.' },
  { id: 'wp_short_bow',     name: 'Hunter Shortbow',    en: 'Hunter Shortbow',    th: 'ธนูสั้นพรานป่า',      type: 'equip', slot: 'weapon', lv: 1,  rarity: 'common',    icon: '🏹', price: 70,   stats: { atk: 13, spd: 4, crit: 5 }, desc: 'Light recurve bow built for swift volleys.' },
  { id: 'wp_steel_dagger',  name: 'Main Gauche',        en: 'Main Gauche',        th: 'มีดสั้นเหล็กกล้า',    type: 'equip', slot: 'weapon', lv: 1,  rarity: 'common',    icon: '🔪', price: 70,   stats: { atk: 13, spd: 5, crit: 7 }, desc: 'Razor-sharp dagger favored by shadow thieves.' },
  { id: 'wp_meadow_blade',  name: 'Emerald Claymore',   en: 'Emerald Claymore',   th: 'ดาบมรกตวาโลเรีย',     type: 'equip', slot: 'weapon', lv: 6,  rarity: 'uncommon',  icon: '⚔️', price: 240,  stats: { atk: 26, hp: 35, crit: 4 }, desc: 'Tempered steel broadsword set with emerald.' },
  { id: 'wp_sylvan_staff',  name: 'Sylvan Elder Staff', en: 'Sylvan Elder Staff', th: 'คทาพฤกษาซิลวาน',      type: 'equip', slot: 'weapon', lv: 12, rarity: 'rare',      icon: '🌿', price: 580,  stats: { matk: 46, mp: 55, mdef: 10 }, desc: 'Ancient heartwood rod amplifying elemental magic.' },
  { id: 'wp_wolf_bow',      name: 'Direwolf Recurve',   en: 'Direwolf Recurve',   th: 'ธนูเขี้ยวหมาป่า',     type: 'equip', slot: 'weapon', lv: 14, rarity: 'rare',      icon: '🏹', price: 650,  stats: { atk: 44, spd: 11, crit: 11 }, desc: 'High-draw bow crafted from Silverfang sinew.' },
  { id: 'wp_crystal_saber', name: 'Crystal Runeblade',  en: 'Crystal Runeblade',  th: 'ดาบผลึกคริสตัล',      type: 'equip', slot: 'weapon', lv: 22, rarity: 'rare',      icon: '🔷', price: 1250, stats: { atk: 64, matk: 50, crit: 8 }, desc: 'Hybrid crystal saber resonating with mana.' },
  { id: 'wp_crystal_dagg',  name: 'Jur Twin Katar',     en: 'Jur Twin Katar',     th: 'กาตาร์ผลึกคริสตัล',   type: 'equip', slot: 'weapon', lv: 24, rarity: 'epic',      icon: '🗡️', price: 1650, stats: { atk: 76, spd: 18, crit: 18 }, desc: 'Prismatic katar built for lethal critical combos.' },
  { id: 'wp_sun_greatsword',name: 'Sunfire Greatsword', en: 'Sunfire Greatsword', th: 'ดาบใหญ่สุริยัน',      type: 'equip', slot: 'weapon', lv: 34, rarity: 'epic',      icon: '🔥', price: 2900, stats: { atk: 120, hp: 145, crit: 10 }, desc: 'Blazing greatsword forged in desert heat.' },
  { id: 'wp_sun_scepter',   name: 'Solar Pharaoh Rod',  en: 'Solar Pharaoh Rod',  th: 'คทาฟาโรห์สุริยะ',     type: 'equip', slot: 'weapon', lv: 36, rarity: 'epic',      icon: '☀️', price: 3100, stats: { matk: 132, mp: 135, crit: 12 }, desc: 'Golden scepter housing solar fire.' },
  { id: 'wp_frost_bow',     name: 'Frostbite Longbow',  en: 'Frostbite Longbow',  th: 'ธนูน้ำแข็งเหมันต์',    type: 'equip', slot: 'weapon', lv: 48, rarity: 'epic',      icon: '❄️', price: 4800, stats: { atk: 162, spd: 26, crit: 19 }, desc: 'Glacial longbow loosing frost-tipped shafts.' },
  { id: 'wp_frost_mace',    name: 'Glacial Sanctifier', en: 'Glacial Sanctifier', th: 'ค้อนแสงธารน้ำแข็ง',   type: 'equip', slot: 'weapon', lv: 50, rarity: 'epic',      icon: '✝️', price: 5100, stats: { matk: 160, atk: 90, hp: 220, mdef: 32 }, desc: 'Consecrated mace of High Priests.' },
  { id: 'wp_obsidian_axe',  name: 'Obsidian Ravager',   en: 'Obsidian Ravager',   th: 'ขวานออบซิเดียนเพลิง', type: 'equip', slot: 'weapon', lv: 62, rarity: 'legendary', icon: '🪓', price: 8800, stats: { atk: 248, hp: 320, crit: 18, lifesteal: 8 }, desc: 'Legendary battle-axe quenched in caldera magma.' },
  { id: 'wp_phoenix_staff', name: 'Phoenix Astral Staff',en:'Phoenix Astral Staff',th:'คทาเพลิงฟีนิกซ์',     type: 'equip', slot: 'weapon', lv: 65, rarity: 'legendary', icon: '🔥', price: 9400, stats: { matk: 272, mp: 260, spd: 20, crit: 16 }, desc: 'Undying flame staff of arch-warlocks.' },
  { id: 'wp_abyss_sovereign',name:'Sovereign of Valoria',en:'Sovereign of Valoria',th:'ดาบราชันย์วาโลเรีย',  type: 'equip', slot: 'weapon', lv: 78, rarity: 'legendary', icon: '👑', price: 18500,stats: { atk: 365, matk: 315, hp: 480, spd: 32, crit: 24, lifesteal: 10 }, desc: 'Mythic god-blade capable of slaying Chronos-Eterna.' },

  // === OFFHAND ===
  { id: 'oh_wood_shield',   name: 'Oak Buckler',        en: 'Oak Buckler',        th: 'โล่ไม้โอ๊ค',          type: 'equip', slot: 'offhand', lv: 1,  rarity: 'common',    icon: '🛡️', price: 55,   stats: { def: 8, hp: 25 }, desc: 'Sturdy wooden buckler for new adventurers.' },
  { id: 'oh_spell_tome',    name: 'Apprentice Grimoire',en: 'Apprentice Grimoire',th: 'ตำราเวทย์พื้นฐาน',    type: 'equip', slot: 'offhand', lv: 4,  rarity: 'uncommon',  icon: '📘', price: 180,  stats: { matk: 15, mp: 35, mdef: 8 }, desc: 'Spellbook accelerating elemental casting.' },
  { id: 'oh_iron_kite',     name: 'Valkyrja Buckler',   en: 'Valkyrja Buckler',   th: 'โล่เหล็กอัศวิน',      type: 'equip', slot: 'offhand', lv: 14, rarity: 'rare',      icon: '🛡️', price: 620,  stats: { def: 26, mdef: 14, hp: 110 }, desc: 'Royal steel shield forged for Valoria knights.' },
  { id: 'oh_crystal_orb',   name: 'Crystal Focus Orb',  en: 'Crystal Focus Orb',  th: 'ลูกแก้วคริสตัลรูน',   type: 'equip', slot: 'offhand', lv: 25, rarity: 'epic',      icon: '🔮', price: 1550, stats: { matk: 48, mp: 90, crit: 9 }, desc: 'Focusing sphere amplifying spell criticals.' },
  { id: 'oh_sun_aegis',     name: 'Golden Sun Aegis',   en: 'Golden Sun Aegis',   th: 'โล่สุริยะทองคำ',      type: 'equip', slot: 'offhand', lv: 38, rarity: 'epic',      icon: '☀️', price: 2950, stats: { def: 62, mdef: 48, hp: 280 }, desc: 'Sun-blessed golden shield deflecting fire.' },
  { id: 'oh_shadow_quiver', name: 'Nightshade Quiver',  en: 'Nightshade Quiver',  th: 'แล่งศรเงารัตติกาล',   type: 'equip', slot: 'offhand', lv: 48, rarity: 'epic',      icon: '🏹', price: 4200, stats: { atk: 75, spd: 22, crit: 15 }, desc: 'Enchanted quiver boosting ASPD and critical strikes.' },
  { id: 'oh_abyss_aegis',   name: 'Aegis of Eternity',  en: 'Aegis of Eternity',  th: 'โล่เทพพิทักษ์',       type: 'equip', slot: 'offhand', lv: 72, rarity: 'legendary', icon: '⚜️', price: 12500,stats: { def: 135, mdef: 120, hp: 620, matk: 85, atk: 85 }, desc: 'Legendary sovereign aegis guarding body and soul.' },

  // === HEADGEAR ===
  { id: 'hm_leather',       name: 'Novice Cap',         en: 'Novice Cap',         th: 'หมวกหนังพราน',        type: 'equip', slot: 'helmet', lv: 1,  rarity: 'common',    icon: '🪖', price: 50,   stats: { def: 6, hp: 20 }, desc: 'Lightweight leather adventurer cap.' },
  { id: 'hm_iron',          name: 'Knight Helm',        en: 'Knight Helm',        th: 'หมวกเหล็กกล้า',       type: 'equip', slot: 'helmet', lv: 10, rarity: 'uncommon',  icon: '⛑️', price: 320,  stats: { def: 16, hp: 65 }, desc: 'Steel visored helm absorbing heavy blows.' },
  { id: 'hm_sage_hat',      name: 'Wizard Hat',         en: 'Wizard Hat',         th: 'หมวกปราชญ์ซิลวาน',    type: 'equip', slot: 'helmet', lv: 18, rarity: 'rare',      icon: '🎩', price: 820,  stats: { matk: 26, mdef: 22, mp: 60 }, desc: 'Pointed arcane hat woven from shadow silk.' },
  { id: 'hm_sun_crown',     name: 'Sunfire Crown',      en: 'Sunfire Crown',      th: 'มงกุฎสุริยัน',        type: 'equip', slot: 'helmet', lv: 36, rarity: 'epic',      icon: '👑', price: 2450, stats: { def: 42, mdef: 42, atk: 28, matk: 28, hp: 180 }, desc: 'Gilded circlet of desert warlords.' },
  { id: 'hm_frost_helm',    name: 'Valkyrie Helm',      en: 'Valkyrie Helm',      th: 'หมวกวาลคิรีเหมันต์',  type: 'equip', slot: 'helmet', lv: 52, rarity: 'epic',      icon: '❄️', price: 4500, stats: { def: 72, mdef: 55, hp: 360, crit: 8 }, desc: 'Winged frost-steel helm of northern champions.' },
  { id: 'hm_abyss_diadem',  name: 'Sovereign Diadem',   en: 'Sovereign Diadem',   th: 'ศิราภรณ์จักรพรรดิ',   type: 'equip', slot: 'helmet', lv: 74, rarity: 'legendary', icon: '👑', price: 11800,stats: { def: 108, mdef: 108, atk: 65, matk: 65, hp: 520, crit: 14 }, desc: 'Imperial diadem forged from Abyssal crystals.' },

  // === ARMOR ===
  { id: 'ar_cloth',         name: 'Cotton Shirt',       en: 'Cotton Shirt',       th: 'เสื้อคลุมนักเดินทาง',  type: 'equip', slot: 'armor', lv: 1,  rarity: 'common',    icon: '👕', price: 65,   stats: { def: 8, mdef: 6, hp: 35 }, desc: 'Classic breathable tunic for novice travelers.' },
  { id: 'ar_chain',         name: 'Chain Mail',         en: 'Chain Mail',         th: 'เกราะโซ่เหล็ก',       type: 'equip', slot: 'armor', lv: 8,  rarity: 'uncommon',  icon: '🥋', price: 340,  stats: { def: 22, hp: 95 }, desc: 'Interlocking steel mail shrugging off claws.' },
  { id: 'ar_shadow_garb',   name: 'Thief Clothes',      en: 'Thief Clothes',      th: 'ชุดนักฆ่าใยเงา',      type: 'equip', slot: 'armor', lv: 16, rarity: 'rare',      icon: '🧥', price: 920,  stats: { def: 30, spd: 12, evade: 8, crit: 6, hp: 130 }, desc: 'Silken dark garb increasing FLEE and CRIT.' },
  { id: 'ar_crystal_plate', name: 'Crystal Plate',      en: 'Crystal Plate',      th: 'เกราะผลึกคริสตัล',    type: 'equip', slot: 'armor', lv: 26, rarity: 'epic',      icon: '🔷', price: 1950, stats: { def: 58, mdef: 46, hp: 280 }, desc: 'Runed prism armor reflecting hostile magic.' },
  { id: 'ar_desert_robe',   name: 'Solar Archmage Robe',en: 'Solar Archmage Robe',th: 'ผ้าคลุมมหาเวทย์',     type: 'equip', slot: 'armor', lv: 38, rarity: 'epic',      icon: '👘', price: 3250, stats: { mdef: 72, def: 44, matk: 55, mp: 140, hp: 260 }, desc: 'Gilded vestments woven with sun threads.' },
  { id: 'ar_frost_mail',    name: 'Valkyrian Armor',    en: 'Valkyrian Armor',    th: 'เกราะวาลคิรีเหมันต์',  type: 'equip', slot: 'armor', lv: 54, rarity: 'epic',      icon: '❄️', price: 5400, stats: { def: 96, mdef: 84, hp: 520, atk: 35 }, desc: 'Blessed northern battle-armor of Frostpeak.' },
  { id: 'ar_obsidian_plate',name: 'Obsidian Dragonplate',en:'Obsidian Dragonplate',th:'เกราะมังกรออบซิเดียน',type: 'equip', slot: 'armor', lv: 66, rarity: 'legendary', icon: '🌋', price: 10500,stats: { def: 148, mdef: 120, hp: 820, atk: 55, matk: 55 }, desc: 'Impenetrable dragon-scale armor from the Caldera.' },
  { id: 'ar_sovereign_mail',name: 'Eternal Sovereign Armor',en:'Eternal Sovereign Armor',th:'เกราะราชันย์นิรันดร์',type:'equip',slot:'armor', lv: 80, rarity: 'legendary', icon: '⚜️', price: 17500,stats: { def: 195, mdef: 180, hp: 1250, atk: 85, matk: 85, crit: 10 }, desc: 'Ultimate relic armor of the realm.' },

  // === FOOTGEAR ===
  { id: 'bt_leather',       name: 'Sandals / Boots',    en: 'Traveler Boots',     th: 'รองเท้าหนังเดินทาง',  type: 'equip', slot: 'boots', lv: 1,  rarity: 'common',    icon: '👢', price: 45,   stats: { def: 4, spd: 4 }, desc: 'Comfortable leather boots for long journeys.' },
  { id: 'bt_wind',          name: 'Windrunner Boots',   en: 'Windrunner Boots',   th: 'รองเท้าสายลมซิลวาน',  type: 'equip', slot: 'boots', lv: 14, rarity: 'rare',      icon: '🥾', price: 640,  stats: { def: 16, spd: 14, evade: 6 }, desc: 'Enchanted boots granting brisk movement & ASPD.' },
  { id: 'bt_dune',          name: 'Dune Striders',      en: 'Dune Striders',      th: 'รองเท้าเหยียบทราย',   type: 'equip', slot: 'boots', lv: 34, rarity: 'epic',      icon: '👢', price: 2150, stats: { def: 36, spd: 24, hp: 140, evade: 9 }, desc: 'Gilded greaves gliding effortlessly over sand.' },
  { id: 'bt_frost',         name: 'Glacier Greaves',    en: 'Glacier Greaves',    th: 'รองเท้าเหยียบเหมันต์', type: 'equip', slot: 'boots', lv: 52, rarity: 'epic',      icon: '❄️', price: 4300, stats: { def: 62, mdef: 45, spd: 32, hp: 260 }, desc: 'Frost-tempered greaves of glacial champions.' },
  { id: 'bt_abyss',         name: 'Sleipnir Greaves',   en: 'Sleipnir Greaves',   th: 'รองเท้าก้าวข้ามมิติ',  type: 'equip', slot: 'boots', lv: 74, rarity: 'legendary', icon: '⚡', price: 10800,stats: { def: 94, mdef: 85, spd: 52, evade: 15, crit: 10 }, desc: 'Mythic boots striding faster than lightning.' },

  // === ACCESSORIES ===
  { id: 'ac_copper_ring',   name: 'Novice Clip',        en: 'Novice Clip',        th: 'แหวนทองแดงนำโชค',     type: 'equip', slot: 'accessory', lv: 1,  rarity: 'common',    icon: '💍', price: 60,   stats: { crit: 4, goldPct: 8 }, desc: 'Lucky clip increasing CRIT and Silver drops.' },
  { id: 'ac_emerald_pend',  name: 'Emerald Rosary',     en: 'Emerald Rosary',     th: 'จี้มรกตแห่งชีวิต',    type: 'equip', slot: 'accessory', lv: 8,  rarity: 'uncommon',  icon: '📿', price: 320,  stats: { hp: 110, mp: 45 }, desc: 'Emerald charm boosting Max HP and SP.' },
  { id: 'ac_fang_neck',     name: 'Direwolf Brooch',    en: 'Direwolf Brooch',    th: 'สร้อยเขี้ยวหมาป่า',   type: 'equip', slot: 'accessory', lv: 16, rarity: 'rare',      icon: '🐺', price: 880,  stats: { atk: 24, crit: 10, lifesteal: 4 }, desc: 'Hunter brooch granting CRIT and Lifesteal.' },
  { id: 'ac_crystal_signet',name: 'Crystal Signet',     en: 'Crystal Signet',     th: 'แหวนผนึกคริสตัล',     type: 'equip', slot: 'accessory', lv: 28, rarity: 'epic',      icon: '💎', price: 1900, stats: { matk: 42, atk: 28, mp: 90, expPct: 12 }, desc: 'Runic ring granting +12% Bonus EXP.' },
  { id: 'ac_sun_scarab',    name: 'Solar Scarab',       en: 'Solar Scarab',       th: 'แมลงสคารับสุริยะ',    type: 'equip', slot: 'accessory', lv: 42, rarity: 'epic',      icon: '🪲', price: 3600, stats: { hp: 320, def: 40, mdef: 40, goldPct: 20 }, desc: 'Pharaoh relic granting +20% Silver drops.' },
  { id: 'ac_phoenix_feather',name:'Phoenix Plume',      en: 'Phoenix Plume',      th: 'ขนนกฟีนิกซ์อมตะ',     type: 'equip', slot: 'accessory', lv: 62, rarity: 'legendary', icon: '🪶', price: 9200, stats: { atk: 68, matk: 68, hp: 480, spd: 26, crit: 14, lifesteal: 6 }, desc: 'Radiant plume pulsing with undying flame.' },
  { id: 'ac_valoria_heart', name: 'Megingjard Heart',   en: 'Megingjard Heart',   th: 'ดวงใจแห่งวาโลเรีย',   type: 'equip', slot: 'accessory', lv: 78, rarity: 'legendary', icon: '🌟', price: 19000,stats: { atk: 110, matk: 110, def: 75, mdef: 75, hp: 750, mp: 260, crit: 18, goldPct: 25, expPct: 25 }, desc: 'Supreme mythic treasure of Valoria.' },

  // === RAGNAROK MONSTER CARDS (Socket into Equipment at Forge/Bag!) ===
  { id: 'card_slime',     name: 'Emerald Slime Card',    en: 'Emerald Slime Card',    th: 'การ์ดสไลม์มรกต',       type: 'card', element: 'nature',    rarity: 'uncommon',  price: 450,  stats: { hp: 85, goldPct: 8 }, desc: 'Socket into any gear: +85 Max HP & +8% Silver Drop.' },
  { id: 'card_wolf',      name: 'Alpha Silverfang Card', en: 'Alpha Silverfang Card', th: 'การ์ดหมาป่าเขี้ยวเงิน', type: 'card', element: 'physical',  rarity: 'rare',      price: 950,  stats: { atk: 24, crit: 8, spd: 8 }, desc: 'Socket into gear: +24 ATK, +8% CRIT & +8 ASPD.' },
  { id: 'card_goblin',    name: 'Goblin King Card',      en: 'Goblin King Card',      th: 'การ์ดราชาก๊อบลิน',     type: 'card', element: 'physical',  rarity: 'rare',      price: 1200, stats: { atk: 32, hp: 140, goldPct: 14 }, desc: 'MVP Card: +32 ATK, +140 HP & +14% Silver Drop.' },
  { id: 'card_arachna',   name: 'Broodqueen Arachna Card',en:'Broodqueen Arachna Card',th:'การ์ดราชินีอารัคน่า',  type: 'card', element: 'poison',    rarity: 'epic',      price: 2200, stats: { atk: 44, crit: 12, lifesteal: 5 }, desc: 'MVP Card: +44 ATK, +12% CRIT & +5% Lifesteal.' },
  { id: 'card_golem',     name: 'Runegolem Card',        en: 'Runegolem Card',        th: 'การ์ดโกเล็มรูน',       type: 'card', element: 'lightning', rarity: 'rare',      price: 1850, stats: { def: 38, mdef: 32, hp: 260 }, desc: 'Mini-Boss Card: +38 DEF, +32 MDEF & +260 Max HP.' },
  { id: 'card_crystallis',name: 'Crystallis Wyrm Card',  en: 'Crystallis Wyrm Card',  th: 'การ์ดมังกรคริสตัลลิส', type: 'card', element: 'ice',       rarity: 'epic',      price: 3400, stats: { matk: 68, mp: 140, crit: 10 }, desc: 'MVP Card: +68 MATK, +140 Max SP & +10% CRIT.' },
  { id: 'card_anubis',    name: 'Anubis Guard Card',     en: 'Anubis Guard Card',     th: 'การ์ดองครักษ์อานูบิส', type: 'card', element: 'dark',      rarity: 'epic',      price: 3100, stats: { atk: 54, matk: 54, expPct: 16 }, desc: 'Rare Card: +54 ATK/MATK & +16% Bonus EXP.' },
  { id: 'card_pharaoh',   name: 'Immortal Pharaoh Card', en: 'Immortal Pharaoh Card', th: 'การ์ดฟาโรห์อมตะ',      type: 'card', element: 'dark',      rarity: 'legendary', price: 6200, stats: { matk: 95, mp: 240, expPct: 20, goldPct: 20 }, desc: 'MVP Card: +95 MATK, +240 SP, +20% EXP & Silver!' },
  { id: 'card_valkyrie',  name: 'Glacial Valkyrie Card', en: 'Glacial Valkyrie Card', th: 'การ์ดวาลคิรีเหมันต์',  type: 'card', element: 'holy',      rarity: 'epic',      price: 5400, stats: { def: 58, mdef: 58, hp: 420, evade: 10 }, desc: 'Mini-Boss Card: +58 DEF/MDEF, +420 HP & +10% FLEE.' },
  { id: 'card_boreas',    name: 'Emperor Boreas Card',   en: 'Emperor Boreas Card',   th: 'การ์ดจักรพรรดิบอเรียส',type: 'card', element: 'ice',       rarity: 'legendary', price: 8500, stats: { atk: 98, matk: 98, spd: 26, crit: 15 }, desc: 'MVP Card: +98 ATK/MATK, +26 ASPD & +15% CRIT!' },
  { id: 'card_ignis',     name: 'Ignis Dragon Card',     en: 'Ignis Dragon Card',     th: 'การ์ดเทพมังกรอิกนิส',  type: 'card', element: 'fire',      rarity: 'legendary', price: 11500,stats: { atk: 145, hp: 620, crit: 18, lifesteal: 8 }, desc: 'MVP Card: +145 ATK, +620 HP, +18% CRIT & +8% LS!' },
  { id: 'card_chronos',   name: 'Chronos-Eterna Card',   en: 'Chronos-Eterna Card',   th: 'การ์ดเทพมังกรโครนอส',  type: 'card', element: 'holy',      rarity: 'legendary', price: 25000,stats: { atk: 210, matk: 210, hp: 950, mp: 350, crit: 24, spd: 32, expPct: 30, goldPct: 30 }, desc: 'Mythic Lv.100 Secret MVP Card — Ultimate Sovereign Power!' }
];

export const EQUIP_SETS = [
  { id: 'set_emerald',   name: 'Emerald Vanguard Set',    items: ['wp_meadow_blade', 'ar_chain', 'ac_emerald_pend'], bonus2: { hp: 140, atk: 18 }, bonus3: { crit: 8, goldPct: 12 } },
  { id: 'set_sylvan',    name: 'Sylvan Shadow Set',       items: ['wp_sylvan_staff', 'wp_wolf_bow', 'ar_shadow_garb', 'hm_sage_hat', 'bt_wind', 'ac_fang_neck'], bonus2: { spd: 14, evade: 8 }, bonus3: { atk: 34, matk: 34, crit: 10 } },
  { id: 'set_crystal',   name: 'Crystal Runic Set',       items: ['wp_crystal_saber', 'wp_crystal_dagg', 'oh_crystal_orb', 'ar_crystal_plate', 'ac_crystal_signet'], bonus2: { hp: 260, matk: 42 }, bonus3: { atk: 52, matk: 52, expPct: 15 } },
  { id: 'set_sunfire',   name: 'Sunfire Relic Set',       items: ['wp_sun_greatsword', 'wp_sun_scepter', 'oh_sun_aegis', 'hm_sun_crown', 'ar_desert_robe', 'bt_dune', 'ac_sun_scarab'], bonus2: { hp: 420, def: 48 }, bonus3: { atk: 82, matk: 82, goldPct: 22 } },
  { id: 'set_valkyrie',  name: 'Valkyrian Frost Set',     items: ['wp_frost_bow', 'wp_frost_mace', 'hm_frost_helm', 'ar_frost_mail', 'bt_frost'], bonus2: { hp: 620, mdef: 65 }, bonus3: { atk: 110, matk: 110, crit: 14 } },
  { id: 'set_sovereign', name: 'Eternal Sovereign Set',   items: ['wp_abyss_sovereign', 'oh_abyss_aegis', 'hm_abyss_diadem', 'ar_sovereign_mail', 'bt_abyss', 'ac_valoria_heart'], bonus2: { hp: 1100, atk: 140, matk: 140 }, bonus3: { crit: 22, lifesteal: 10, expPct: 25 } }
];

export const ITEMS = Object.fromEntries(RAW_ITEMS.map((item) => [item.id, item]));
export const ITEM_LIST = RAW_ITEMS;

export const SHOP_STOCK = [
  'hp_pot_s', 'hp_pot_m', 'hp_pot_l', 'hp_pot_max',
  'mp_pot_s', 'mp_pot_m', 'mp_pot_l',
  'fly_wing', 'return_scroll', 'antidote',
  'tonic_atk', 'tonic_def', 'tonic_spd', 'respec_stone',
  'stone_enh', 'stone_bless',
  'wp_iron_sword', 'wp_oak_staff', 'wp_short_bow', 'wp_steel_dagger',
  'wp_meadow_blade', 'wp_sylvan_staff', 'wp_wolf_bow', 'wp_crystal_saber', 'wp_sun_greatsword',
  'oh_wood_shield', 'oh_spell_tome', 'oh_iron_kite', 'oh_crystal_orb',
  'hm_leather', 'hm_iron', 'hm_sage_hat',
  'ar_cloth', 'ar_chain', 'ar_shadow_garb', 'ar_crystal_plate',
  'bt_leather', 'bt_wind', 'bt_dune',
  'ac_copper_ring', 'ac_emerald_pend', 'ac_fang_neck'
];

export const CRAFT_RECIPES = [
  { id: 'cr_hp_l',      resultId: 'hp_pot_l',          qty: 2, gold: 120,  mats: { mat_slime: 3, mat_wood: 2 }, desc: 'Brew 2 White Potions.' },
  { id: 'cr_stone_bl',  resultId: 'stone_bless',       qty: 1, gold: 260,  mats: { stone_enh: 2, mat_crystal: 2 }, desc: 'Synthesize Enriched Elunium.' },
  { id: 'cr_meadow_wp', resultId: 'wp_meadow_blade',   qty: 1, gold: 150,  mats: { mat_slime: 4, mat_fang: 3 }, desc: 'Forge Emerald Claymore with bonus affixes.' },
  { id: 'cr_sylvan_st', resultId: 'wp_sylvan_staff',   qty: 1, gold: 420,  mats: { mat_wood: 5, mat_silk: 3 }, desc: 'Carve Sylvan Elder Staff.' },
  { id: 'cr_shadow_ar', resultId: 'ar_shadow_garb',    qty: 1, gold: 650,  mats: { mat_silk: 6, mat_fang: 4 }, desc: 'Tailor Thief Clothes with high FLEE.' },
  { id: 'cr_prism_dg',  resultId: 'wp_crystal_dagg',   qty: 1, gold: 1200, mats: { mat_crystal: 6, mat_silk: 4 }, desc: 'Forge Epic Jur Twin Katar.' },
  { id: 'cr_cryst_pl',  resultId: 'ar_crystal_plate',  qty: 1, gold: 1450, mats: { mat_crystal: 7, stone_enh: 3 }, desc: 'Forge Epic Crystal Plate.' },
  { id: 'cr_sun_rod',   resultId: 'wp_sun_scepter',    qty: 1, gold: 2400, mats: { mat_sunruby: 6, mat_crystal: 4 }, desc: 'Smelt Epic Solar Pharaoh Rod.' },
  { id: 'cr_sun_aegis', resultId: 'oh_sun_aegis',      qty: 1, gold: 2200, mats: { mat_sunruby: 5, stone_enh: 4 }, desc: 'Forge Epic Golden Sun Aegis.' },
  { id: 'cr_frost_bow', resultId: 'wp_frost_bow',      qty: 1, gold: 3800, mats: { mat_frost: 6, mat_wood: 6 }, desc: 'Craft Epic Frostbite Longbow.' },
  { id: 'cr_frost_mc',  resultId: 'wp_frost_mace',     qty: 1, gold: 3900, mats: { mat_frost: 6, mat_crystal: 5 }, desc: 'Craft Epic Glacial Sanctifier.' },
  { id: 'cr_frost_ml',  resultId: 'ar_frost_mail',     qty: 1, gold: 4100, mats: { mat_frost: 7, mat_sunruby: 4 }, desc: 'Forge Epic Valkyrian Armor.' },
  { id: 'cr_obs_axe',   resultId: 'wp_obsidian_axe',   qty: 1, gold: 7200, mats: { mat_obsidian: 7, mat_sunruby: 5, stone_bless: 2 }, desc: 'Forge Legendary Obsidian Ravager!' },
  { id: 'cr_phx_staff', resultId: 'wp_phoenix_staff',  qty: 1, gold: 7600, mats: { mat_obsidian: 7, mat_frost: 5, stone_bless: 2 }, desc: 'Craft Legendary Phoenix Astral Staff!' },
  { id: 'cr_obs_plate', resultId: 'ar_obsidian_plate', qty: 1, gold: 8200, mats: { mat_obsidian: 8, mat_crystal: 6, stone_bless: 2 }, desc: 'Forge Legendary Obsidian Dragonplate!' },
  { id: 'cr_sov_sword', resultId: 'wp_abyss_sovereign',qty: 1, gold: 14000,mats: { mat_abyss: 6, mat_obsidian: 6, mat_frost: 5, stone_bless: 3 }, desc: 'Forge God-Blade: Sovereign of Valoria!' },
  { id: 'cr_sov_armor', resultId: 'ar_sovereign_mail', qty: 1, gold: 13500,mats: { mat_abyss: 6, mat_obsidian: 5, mat_sunruby: 5, stone_bless: 3 }, desc: 'Forge Eternal Sovereign Armor!' },
  { id: 'cr_val_heart', resultId: 'ac_valoria_heart',  qty: 1, gold: 15000,mats: { mat_abyss: 7, mat_frost: 5, mat_sunruby: 5, stone_bless: 3 }, desc: 'Awaken Mythic Megingjard Heart!' }
];

let uidCounter = 1;
export function createItemInstance(itemId, { forcedRarity = null, bonusAffixRoll = true, enhance = 0 } = {}) {
  const base = ITEMS[itemId];
  if (!base) return null;
  if (base.type !== 'equip') {
    return { itemId: base.id, qty: 1 };
  }
  const rarity = forcedRarity || base.rarity;
  const rMeta = RARITIES[rarity] || RARITIES.common;
  const affixes = [];
  if (bonusAffixRoll && rMeta.affixes > 0) {
    const pool = [...BONUS_AFFIXES];
    for (let i = 0; i < rMeta.affixes; i++) {
      if (!pool.length) break;
      const idx = Math.floor(Math.random() * pool.length);
      const picked = pool.splice(idx, 1)[0];
      const val = Math.floor(picked.min + Math.random() * (picked.max - picked.min + 1) * (1 + (base.lv || 1) / 60));
      affixes.push({ id: picked.id, label: picked.label, stat: picked.stat, value: val, suffix: picked.suffix });
    }
  }
  return {
    uid: `eq_${Date.now().toString(36)}_${(uidCounter++).toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
    itemId: base.id,
    rarity,
    enhance,
    affixes
  };
}

export function getEquipEffectiveStats(inst) {
  if (!inst || !inst.itemId) return {};
  const base = ITEMS[inst.itemId];
  if (!base || !base.stats) return {};
  const enhanceMult = 1 + (inst.enhance || 0) * 0.12;
  const out = {};
  for (const [k, v] of Object.entries(base.stats)) {
    const isPct = k === 'crit' || k === 'lifesteal' || k === 'evade' || k === 'goldPct' || k === 'expPct';
    out[k] = isPct ? Math.round(v + (inst.enhance || 0) * 0.6) : Math.round(v * enhanceMult);
  }
  if (Array.isArray(inst.affixes)) {
    for (const af of inst.affixes) {
      out[af.stat] = (out[af.stat] || 0) + af.value;
    }
  }
  if (inst.cardId && ITEMS[inst.cardId]?.stats) {
    for (const [ck, cv] of Object.entries(ITEMS[inst.cardId].stats)) {
      out[ck] = (out[ck] || 0) + cv;
    }
  }
  return out;
}

export function getEnhanceRate(currentLevel, useBlessed = false) {
  const baseRates = [100, 95, 90, 85, 78, 70, 62, 54, 46, 38, 32, 26, 20, 16, 12];
  const base = baseRates[Math.min(currentLevel, baseRates.length - 1)] || 10;
  return Math.min(100, base + (useBlessed ? 20 : 0));
}

export function getEnhanceCost(inst) {
  const base = ITEMS[inst.itemId];
  const lv = inst.enhance || 0;
  return {
    gold: Math.round((80 + (base?.lv || 1) * 18) * (1 + lv * 0.55)),
    stones: 1 + Math.floor(lv / 4)
  };
}
