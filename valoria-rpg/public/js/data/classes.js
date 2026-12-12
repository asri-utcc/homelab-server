// Valoria Online — Ragnarok-Inspired Classes, 3-Tier Advancements, 54 Real-Time Skills, Mercenaries & Guild Ranks

export const ELEMENTS = {
  physical:  { id: 'physical',  name: 'Neutral',   en: 'Neutral',   th: 'กายภาพ',   color: '#e2d4b8', icon: '⚔️' },
  fire:      { id: 'fire',      name: 'Fire',      en: 'Fire',      th: 'ไฟ',       color: '#ff6d3f', icon: '🔥' },
  ice:       { id: 'ice',       name: 'Water/Ice', en: 'Water/Ice', th: 'น้ำแข็ง',   color: '#5ecbff', icon: '❄️' },
  lightning: { id: 'lightning', name: 'Wind',      en: 'Wind',      th: 'สายฟ้า',   color: '#ffd84d', icon: '⚡' },
  nature:    { id: 'nature',    name: 'Earth',     en: 'Earth',     th: 'พฤกษา',    color: '#63d673', icon: '🌿' },
  holy:      { id: 'holy',      name: 'Holy',      en: 'Holy',      th: 'แสง',      color: '#ffef9c', icon: '✨' },
  dark:      { id: 'dark',      name: 'Shadow',    en: 'Shadow',    th: 'ความมืด',   color: '#b47aff', icon: '🌑' },
  poison:    { id: 'poison',    name: 'Poison',    en: 'Poison',    th: 'พิษ',      color: '#8ee642', icon: '☠️' }
};

export const STATUS_INFO = {
  burn:    { name: 'Burn',      en: 'Burn',      th: 'เผาไหม้',     icon: '🔥', color: '#ff6d3f', desc: 'Deals Fire damage over time' },
  poison:  { name: 'Poison',    en: 'Poison',    th: 'ติดพิษ',      icon: '☠️', color: '#8ee642', desc: 'Deals Poison damage over time' },
  bleed:   { name: 'Bleed',     en: 'Bleed',     th: 'เลือดไหล',    icon: '🩸', color: '#e64553', desc: 'Deals Bleed damage & +10% damage taken' },
  freeze:  { name: 'Frozen',    en: 'Frozen',    th: 'แช่แข็ง',     icon: '❄️', color: '#5ecbff', desc: 'Immobilized in ice' },
  stun:    { name: 'Stunned',   en: 'Stunned',   th: 'มึนงง',       icon: '💫', color: '#ffd84d', desc: 'Unable to act briefly' },
  atkUp:   { name: 'Blessing',  en: 'Blessing',  th: 'เพิ่มพลังโจมตี', icon: '⚔️', color: '#ffa347', desc: 'ATK & MATK +28%' },
  defUp:   { name: 'Steel Guard', en: 'Steel Guard', th: 'เกราะแกร่ง', icon: '🛡️', color: '#63b3ed', desc: 'DEF & MDEF +35%' },
  defDown: { name: 'Armor Break', en: 'Armor Break', th: 'เกราะแตก',  icon: '💔', color: '#e86874', desc: 'DEF & MDEF -30%' },
  haste:   { name: 'AGI Up',    en: 'AGI Up',    th: 'เร่งความเร็ว', icon: '💨', color: '#78ebb8', desc: 'Move SPD, ASPD +32% & CRIT +12%' },
  regen:   { name: 'Regen',     en: 'Regen',     th: 'ฟื้นฟู',      icon: '💚', color: '#63d673', desc: 'Continuously restores HP' },
  shield:  { name: 'Kyrie Shield', en: 'Kyrie Shield', th: 'โล่มนตรา', icon: '🔷', color: '#66d9ff', desc: 'Absorbs incoming damage' },
  evade:   { name: 'Cloaking',  en: 'Cloaking',  th: 'เงาหลบหลีก',  icon: '👤', color: '#c49bff', desc: 'FLEE +45% & Move SPD +20%' },
  revive:  { name: 'Angel Grace', en: 'Angel Grace', th: 'พรคืนชีพ', icon: '👼', color: '#ffef9c', desc: 'Auto-revives once with 50% HP' }
};

export const GUILD_RANKS = [
  { rank: 'F',  title: 'Novice Adventurer',   th: 'นักผจญภัยฝึกหัด', minRep: 0,    shopDiscount: 0.00, bonusGold: 0.00, bonusExp: 0.00, color: '#b8946e' },
  { rank: 'E',  title: 'Iron Mercenary',      th: 'ทหารรับจ้างเหล็ก', minRep: 120,  shopDiscount: 0.04, bonusGold: 0.05, bonusExp: 0.03, color: '#9eb0c2' },
  { rank: 'D',  title: 'Silver Hunter',       th: 'นักล่าเงิน',      minRep: 320,  shopDiscount: 0.08, bonusGold: 0.10, bonusExp: 0.06, color: '#d7e2ed' },
  { rank: 'C',  title: 'Golden Vanguard',     th: 'ผู้พิทักษ์ทองคำ',  minRep: 700,  shopDiscount: 0.12, bonusGold: 0.16, bonusExp: 0.10, color: '#edc04c' },
  { rank: 'B',  title: 'Platinum Order',      th: 'ภาคีแพลตินัม',    minRep: 1400, shopDiscount: 0.16, bonusGold: 0.22, bonusExp: 0.15, color: '#6de0f0' },
  { rank: 'A',  title: 'Mythril Champion',    th: 'วีรชนมิธริล',     minRep: 2600, shopDiscount: 0.20, bonusGold: 0.30, bonusExp: 0.20, color: '#ba8fff' },
  { rank: 'S',  title: 'Rune Grandmaster',    th: 'ราชันย์กิลด์',    minRep: 4500, shopDiscount: 0.25, bonusGold: 0.40, bonusExp: 0.28, color: '#ff8a5c' },
  { rank: 'SS', title: 'Sovereign of Valoria',th: 'ตำนานแห่งวาโลเรีย',minRep: 7500, shopDiscount: 0.30, bonusGold: 0.55, bonusExp: 0.38, color: '#ffe36e' }
];

export function getGuildRank(rep) {
  let current = GUILD_RANKS[0];
  for (const r of GUILD_RANKS) {
    if (rep >= r.minRep) current = r;
  }
  return current;
}

// 4 AI Mercenary Companions mapped to F6 / F7 / F8 / F9 slots (matching Ragnarok/Lumivara left party bar)
export const MERCENARIES = [
  {
    id: 'merc_knight',
    hotkey: 'F6',
    name: 'Sir Roland',
    role: 'Knight Tank',
    classId: 'swordsman',
    unlockLv: 1,
    hireCost: 0,
    hpMult: 1.35,
    atkMult: 0.52,
    range: 56,
    cooldown: 0.95,
    palette: { cloak: '#2c4c96', armor: '#b9c4d4', trim: '#e8bc52', hair: '#523822', skin: '#f2cba2' },
    desc: 'Loyal Royal Knight who engages nearby monsters and draws aggro.'
  },
  {
    id: 'merc_priest',
    hotkey: 'F7',
    name: 'Sister Lyra',
    role: 'Acolyte Healer',
    classId: 'cleric',
    unlockLv: 1,
    hireCost: 150,
    hpMult: 0.95,
    atkMult: 0.42,
    range: 175,
    cooldown: 1.4,
    healer: true,
    palette: { cloak: '#e8e2d0', armor: '#4674b8', trim: '#f2c85b', hair: '#e8c474', skin: '#f6d8bd' },
    desc: 'Casts Divine Heal when your HP drops below 72% and smites undead.'
  },
  {
    id: 'merc_assassin',
    hotkey: 'F8',
    name: 'Kael Vex',
    role: 'Shadow Thief',
    classId: 'assassin',
    unlockLv: 5,
    hireCost: 450,
    hpMult: 0.9,
    atkMult: 0.68,
    range: 52,
    cooldown: 0.62,
    palette: { cloak: '#4d235e', armor: '#201e2b', trim: '#e04f7a', hair: '#1d1a26', skin: '#ecc7a8' },
    desc: 'High-ASPD critical striker who dashes between targets rapidly.'
  },
  {
    id: 'merc_mage',
    hotkey: 'F9',
    name: 'Aria Frost',
    role: 'Arcane Mage',
    classId: 'mage',
    unlockLv: 10,
    hireCost: 900,
    hpMult: 0.85,
    atkMult: 0.72,
    range: 205,
    cooldown: 1.25,
    aoe: true,
    palette: { cloak: '#2658a8', armor: '#2c2547', trim: '#70e0ff', hair: '#e3e8f5', skin: '#f5d6bc' },
    desc: 'Rains elemental Frost Bolts and Solar Orbs from long range.'
  }
];

export const CLASSES = {
  swordsman: {
    id: 'swordsman',
    name: 'Swordsman',
    en: 'Swordsman',
    th: 'อัศวินดาบ',
    icon: '⚔️',
    role: 'Vanguard Melee / High VIT & Cleave',
    thRole: 'แนวหน้า / อึดและกวาดฝูงมอนสเตอร์',
    desc: 'Master of broadswords and heavy plate. Cleaves packs of monsters with Bowling Bash and withstands MVP boss slams.',
    weaponType: 'sword',
    attackRange: 70,
    isRanged: false,
    basicCd: 0.60,
    trait: { id: 'valor', name: 'Valor Guard', icon: '🛡️', maxStacks: 5, desc: 'Each hit builds Valor (+3% ATK & +4% DEF per stack; at 5 stacks unleashes Crimson Shockwave).' },
    palette: { cloak: '#c43232', armor: '#96a2b4', trim: '#ebc055', hair: '#4a3220', skin: '#f2caa2' },
    baseStats: { str: 14, agi: 9, vit: 14, int: 6, dex: 10, luk: 7 },
    growth:    { hp: 30, mp: 8,  atk: 4.6, def: 3.5, matk: 1.5, mdef: 2.0, spd: 1.5 },
    advancements: {
      tier2: [
        { id: 'paladin',   name: 'Crusader / Paladin', th: 'อัศวินศักดิ์สิทธิ์', desc: 'Max HP +20%, DEF +25%, MDEF +20%', bonuses: { hpPct: 0.20, defPct: 0.25, mdefPct: 0.20 } },
        { id: 'berserker', name: 'Lord Knight',        th: 'ลอร์ดไนท์',         desc: 'ATK +30%, CRIT +12%, Lifesteal +8%', bonuses: { atkPct: 0.30, critFlat: 12, lifesteal: 0.08 } }
      ],
      tier3: { id: 'warlord', name: 'Rune Knight', th: 'รูนไนท์', desc: 'All Stats +18%, Ultimate Charge +30%', bonuses: { allPct: 0.18, ultGain: 0.30 } }
    },
    skills: [
      { id: 'sw_slash',  name: 'Bash Strike',      en: 'Bash Strike',      th: 'ฟันผ่าพสุธา',     type: 'active', mp: 10, cd: 2.0, range: 86,  radius: 54,  vfx: 'slashHeavy', target: 'single', element: 'physical', stat: 'atk', power: 1.58, hits: 1, unlockLv: 1,  desc: 'Heavy overhead cleave dealing 158% Physical damage.' },
      { id: 'sw_cleave', name: 'Bowling Bash',     en: 'Bowling Bash',     th: 'พายุดาบหมุน',     type: 'active', mp: 18, cd: 4.4, range: 110, radius: 128, vfx: 'whirlwind',  target: 'all',    element: 'physical', stat: 'atk', power: 1.48, hits: 2, unlockLv: 3,  desc: 'Spinning steel shockwave hitting all nearby foes twice (148% x2).' },
      { id: 'sw_guard',  name: 'Endure Bastion',   en: 'Endure Bastion',   th: 'ปราการเหล็กกล้า', type: 'active', mp: 14, cd: 9.0, range: 0,   radius: 0,   vfx: 'sanctum',    target: 'self',   element: 'physical', stat: 'def', power: 0,    status: { id: 'defUp', duration: 10 }, shieldPct: 0.32, unlockLv: 5, desc: 'Creates a 32% Max HP barrier and boosts DEF +35% for 10s.' },
      { id: 'sw_break',  name: 'Magnum Break',     en: 'Magnum Break',     th: 'ดาบทำลายเกราะ',   type: 'active', mp: 16, cd: 5.0, range: 100, radius: 125, vfx: 'fireBurst',  target: 'all',    element: 'fire',     stat: 'atk', power: 1.75, status: { id: 'defDown', duration: 8, chance: 0.85 }, unlockLv: 8, desc: 'Fiery radial blast dealing 175% Fire AoE & Armor Break.' },
      { id: 'sw_holy',   name: 'Holy Cross',       en: 'Holy Cross',       th: 'ดาบแสงพิพากษา',   type: 'active', mp: 24, cd: 5.8, range: 120, radius: 80,  vfx: 'holyBeam',   target: 'single', element: 'holy',     stat: 'atk', power: 2.25, healPct: 0.18, unlockLv: 12, desc: 'Cross of sacred light dealing 225% Holy damage & healing 18% HP.' },
      { id: 'sw_fury',   name: 'Aura Blade',       en: 'Aura Blade',       th: 'คำรามจอมทัพ',     type: 'active', mp: 22, cd: 12.0,range: 0,   radius: 0,   vfx: 'sanctum',    target: 'self',   element: 'fire',     stat: 'atk', power: 0,    status: { id: 'atkUp', duration: 15 }, extraStatus: { id: 'regen', duration: 12 }, unlockLv: 16, desc: 'Ignites weapon for +28% ATK and HP Regen for 15s.' },
      { id: 'sw_dragon', name: 'Dragon Breath',    en: 'Dragon Breath',    th: 'ลมหายใจมังกรรูน',  type: 'active', mp: 34, cd: 7.5, range: 195, radius: 165, vfx: 'meteor',     target: 'all',    element: 'fire',     stat: 'atk', power: 2.60, hits: 2, status: { id: 'burn', duration: 6, chance: 0.85 }, unlockLv: 22, desc: 'Iconic Rune Knight inferno wave dealing 260% x2 Fire AoE & Burn!' },
      { id: 'sw_p1',     name: 'Sword Mastery',    en: 'Sword Mastery',    th: 'จิตวิญญาณนักดาบ', type: 'passive', unlockLv: 2,  effect: { atkPct: 0.06 }, desc: 'Permanently increases ATK by +6% per skill level.' },
      { id: 'sw_p2',     name: 'HP Recovery',      en: 'HP Recovery',      th: 'กายาเหล็กไหล',    type: 'passive', unlockLv: 6,  effect: { hpPct: 0.08, defPct: 0.05 }, desc: 'Increases Max HP +8% and DEF +5% per skill level.' },
      { id: 'sw_p3',     name: 'Counter Instinct', en: 'Counter Instinct', th: 'โต้กลับสายฟ้าแลบ',type: 'passive', unlockLv: 14, effect: { counterChance: 0.08 }, desc: 'Chance to parry and counterattack incoming hits (+8%/Lv).' },
      { id: 'sw_p4',     name: 'Rune Vanguard',    en: 'Rune Vanguard',    th: 'ปราการรูนนิรันดร์',type: 'passive', unlockLv: 20, effect: { atkPct: 0.05, hpPct: 0.06, critFlat: 3 }, desc: 'Mastery granting +5% ATK, +6% Max HP & +3% CRIT per level.' }
    ],
    ultimate: { id: 'sw_ult', name: 'Grand Cross Excalibur', en: 'Grand Cross Excalibur', th: 'เอกซ์คาลิเบอร์ผ่าฟ้า', element: 'holy', stat: 'atk', target: 'all', radius: 195, power: 3.6, status: { id: 'stun', duration: 3, chance: 0.85 }, desc: 'Summons colossal blades of light in a grand cross dealing 360% Holy AoE & Stun!' }
  },

  mage: {
    id: 'mage',
    name: 'Mage',
    en: 'Mage',
    th: 'นักเวทย์ธาตุ',
    icon: '🔮',
    role: 'Elemental AoE Nuker / Long Range',
    thRole: 'เวทย์มนตร์ทำลายล้างหมู่ / ระยะไกล',
    desc: 'Wields Fire Bolt, Storm Gust, and Meteor Storm to obliterate entire monster clusters across the screen.',
    weaponType: 'staff',
    attackRange: 225,
    isRanged: true,
    basicCd: 0.68,
    trait: { id: 'resonance', name: 'Arcane Resonance', icon: '✨', maxStacks: 5, desc: 'Spells build Resonance (+5% MATK & -3% Cooldown per stack; at 5 stacks triggers Elemental Surge).' },
    palette: { cloak: '#2c5ec4', armor: '#25213d', trim: '#78dbff', hair: '#dce3f5', skin: '#f5d6bc' },
    baseStats: { str: 5, agi: 9, vit: 8, int: 17, dex: 13, luk: 10 },
    growth:    { hp: 18, mp: 22, atk: 1.5, def: 1.6, matk: 5.5, mdef: 3.8, spd: 1.8 },
    advancements: {
      tier2: [
        { id: 'archmage',    name: 'High Wizard', th: 'ไฮวิซาร์ด',   desc: 'MATK +32%, Max SP +30%', bonuses: { matkPct: 0.32, mpPct: 0.30 } },
        { id: 'stormcaller', name: 'Sage / Scholar', th: 'ปราชญ์ธาตุ', desc: 'ASPD +20%, CRIT +15%, MATK +18%', bonuses: { spdPct: 0.20, critFlat: 15, matkPct: 0.18 } }
      ],
      tier3: { id: 'astral', name: 'Warlock', th: 'วอร์ล็อค', desc: 'MATK +25%, SP Regen +8%, All Stats +10%', bonuses: { matkPct: 0.25, mpRegen: 0.08, allPct: 0.10 } }
    },
    skills: [
      { id: 'mg_fire',   name: 'Fire Bolt',       en: 'Fire Bolt',       th: 'บอลเพลิงสุริยัน',   type: 'active', mp: 12, cd: 1.8, range: 255, radius: 68,  vfx: 'fireBurst', target: 'single', element: 'fire',      stat: 'matk', power: 1.62, hits: 3, status: { id: 'burn', duration: 5, chance: 0.65 }, unlockLv: 1, desc: 'Rains 3 searing fire bolts (162% total) with Burn chance.' },
      { id: 'mg_ice',    name: 'Frost Diver',     en: 'Frost Diver',     th: 'หอกน้ำแข็งนิรันดร์', type: 'active', mp: 16, cd: 3.4, range: 245, radius: 105, vfx: 'blizzard',  target: 'all',    element: 'ice',       stat: 'matk', power: 1.68, status: { id: 'freeze', duration: 2.5, chance: 0.55 }, unlockLv: 3, desc: 'Glacial wave dealing 168% Ice AoE & Freezing targets.' },
      { id: 'mg_bolt',   name: 'Jupitel Thunder', en: 'Jupitel Thunder', th: 'โซ่สายฟ้าฟาด',      type: 'active', mp: 22, cd: 4.4, range: 265, radius: 145, vfx: 'lightning', target: 'all',    element: 'lightning', stat: 'matk', power: 1.60, hits: 2, unlockLv: 6, desc: 'Unleashes crackling chain lightning arcs hitting all enemies in range.' },
      { id: 'mg_shield', name: 'Energy Coat',     en: 'Energy Coat',     th: 'เกราะมานาสะท้อน',   type: 'active', mp: 18, cd: 10.0,range: 0,   radius: 0,   vfx: 'sanctum',   target: 'self',   element: 'holy',      stat: 'matk', power: 0,    shieldPct: 0.40, status: { id: 'atkUp', duration: 13 }, unlockLv: 9, desc: 'Surrounds caster with a 40% Mana Barrier & +28% MATK.' },
      { id: 'mg_bliz',   name: 'Storm Gust',      en: 'Storm Gust',      th: 'พายุหิมะเยือกแข็ง', type: 'active', mp: 30, cd: 6.8, range: 255, radius: 175, vfx: 'blizzard',  target: 'all',    element: 'ice',       stat: 'matk', power: 2.05, hits: 2, status: { id: 'freeze', duration: 3.0, chance: 0.50 }, unlockLv: 13, desc: 'Iconic RO blizzard vortex dealing 205% x2 Ice AoE & Freeze.' },
      { id: 'mg_meteor', name: 'Meteor Storm',    en: 'Meteor Storm',    th: 'ฝนดาวตกมรณะ',       type: 'active', mp: 36, cd: 8.0, range: 265, radius: 190, vfx: 'meteor',    target: 'all',    element: 'fire',      stat: 'matk', power: 2.55, hits: 2, status: { id: 'burn', duration: 6, chance: 0.80 }, unlockLv: 17, desc: 'Calls fiery meteors from the heavens dealing 255% x2 Fire AoE!' },
      { id: 'mg_comet',  name: 'Crimson Comet',   en: 'Crimson Comet',   th: 'ดาวหางเพลิงมหาเวทย์',type: 'active', mp: 42, cd: 9.5, range: 275, radius: 210, vfx: 'meteor',    target: 'all',    element: 'dark',      stat: 'matk', power: 3.10, status: { id: 'defDown', duration: 8, chance: 0.9 }, unlockLv: 22, desc: 'Warlock forbidden starfall obliterating a vast zone (310% Arcane/Dark AoE)!' },
      { id: 'mg_p1',     name: 'Arcane Mastery',  en: 'Arcane Mastery',  th: 'กระแสมานาไหลเวียน', type: 'passive', unlockLv: 2,  effect: { matkPct: 0.07 }, desc: 'Permanently increases MATK by +7% per skill level.' },
      { id: 'mg_p2',     name: 'SP Recovery',     en: 'SP Recovery',     th: 'บ่อพลังเวทย์',      type: 'passive', unlockLv: 6,  effect: { mpPct: 0.10, mpRegen: 0.04 }, desc: 'Increases Max SP +10% and natural SP Regen per level.' },
      { id: 'mg_p3',     name: 'Elemental Echo',  en: 'Elemental Echo',  th: 'เรโซแนนซ์ธาตุ',     type: 'passive', unlockLv: 14, effect: { critFlat: 4, matkPct: 0.04 }, desc: 'Increases Magic CRIT +4% and MATK +4% per level.' },
      { id: 'mg_p4',     name: 'Spell Weaver',    en: 'Spell Weaver',    th: 'จอมเวทย์นิรันดร์',  type: 'passive', unlockLv: 20, effect: { matkPct: 0.06, mpPct: 0.08, spdPct: 0.04 }, desc: 'Warlock mastery: +6% MATK, +8% Max SP & +4% Cast Speed per level.' }
    ],
    ultimate: { id: 'mg_ult', name: 'Astral Supernova', en: 'Astral Supernova', th: 'มหาเวทย์ซูเปอร์โนวา', element: 'lightning', stat: 'matk', target: 'all', radius: 225, power: 3.9, status: { id: 'defDown', duration: 8, chance: 1.0 }, desc: 'Detonates a celestial star across the battlefield for 390% Wind/Arcane AoE!' }
  },

  ranger: {
    id: 'ranger',
    name: 'Archer',
    en: 'Archer',
    th: 'นักธนูพรานป่า',
    icon: '🏹',
    role: 'High ASPD Ranged / Rapid Crit',
    thRole: 'ยิงไกลความเร็วสูง / คริติคอลต่อเนื่อง',
    desc: 'Agile marksman firing Double Strafe and Arrow Shower while kiting monsters effortlessly.',
    weaponType: 'bow',
    attackRange: 240,
    isRanged: true,
    basicCd: 0.48,
    trait: { id: 'focus', name: 'Hawk Focus', icon: '🎯', maxStacks: 5, desc: 'Rapid shots build Focus (+4% CRIT & +4% ASPD per stack; crits ignore 20% DEF).' },
    palette: { cloak: '#2c7a47', armor: '#61462c', trim: '#c7e06c', hair: '#754c29', skin: '#f0caa2' },
    baseStats: { str: 10, agi: 16, vit: 9, int: 8, dex: 16, luk: 11 },
    growth:    { hp: 22, mp: 12, atk: 4.4, def: 2.2, matk: 2.2, mdef: 2.2, spd: 3.2 },
    advancements: {
      tier2: [
        { id: 'sniper',      name: 'Sniper',       th: 'สไนเปอร์',    desc: 'CRIT +22%, ATK +22%', bonuses: { critFlat: 22, atkPct: 0.22 } },
        { id: 'beastmaster', name: 'Hunter',       th: 'ฮันเตอร์',    desc: 'Max HP +18%, ASPD +22%, ATK +16%', bonuses: { hpPct: 0.18, spdPct: 0.22, atkPct: 0.16 } }
      ],
      tier3: { id: 'windrunner', name: 'Ranger', th: 'เรนเจอร์', desc: 'ASPD +25%, CRIT +15%, FLEE +15%', bonuses: { spdPct: 0.25, critFlat: 15, evadeFlat: 15 } }
    },
    skills: [
      { id: 'rg_double',  name: 'Double Strafe',   en: 'Double Strafe',   th: 'ศรคู่ปลิดชีพ',     type: 'active', mp: 10, cd: 1.6, range: 265, radius: 50,  vfx: 'arrowStorm', target: 'single', element: 'physical', stat: 'atk', power: 0.96, hits: 2, unlockLv: 1, desc: 'Fires two swift arrows back-to-back (96% x2).' },
      { id: 'rg_poison',  name: 'Venom Arrow',     en: 'Venom Arrow',     th: 'ศรพิษอสรพิษ',      type: 'active', mp: 14, cd: 3.0, range: 265, radius: 70,  vfx: 'venomNova',  target: 'single', element: 'poison',   stat: 'atk', power: 1.50, status: { id: 'poison', duration: 6, chance: 0.90 }, unlockLv: 3, desc: 'Piercing toxic shaft dealing 150% Poison damage + DOT.' },
      { id: 'rg_rain',    name: 'Arrow Shower',    en: 'Arrow Shower',    th: 'ฝนธนูพฤกษา',       type: 'active', mp: 20, cd: 4.6, range: 260, radius: 155, vfx: 'arrowStorm', target: 'all',    element: 'nature',   stat: 'atk', power: 1.55, hits: 2, unlockLv: 6, desc: 'Volley of arrows raining across a wide area (155% x2).' },
      { id: 'rg_eagle',   name: 'True Sight',      en: 'True Sight',      th: 'เนตรเหยี่ยวสายลม',  type: 'active', mp: 15, cd: 11.0,range: 0,   radius: 0,   vfx: 'sanctum',    target: 'self',   element: 'nature',   stat: 'atk', power: 0,    status: { id: 'haste', duration: 15 }, extraStatus: { id: 'atkUp', duration: 13 }, unlockLv: 9, desc: 'Boosts ASPD, Move Speed, CRIT +12%, and ATK +28% for 15s.' },
      { id: 'rg_snipe',   name: 'Focused Strike',  en: 'Focused Strike',  th: 'ศรทะลุหัวใจ',      type: 'active', mp: 24, cd: 5.2, range: 280, radius: 60,  vfx: 'lightning',  target: 'single', element: 'physical', stat: 'atk', power: 2.45, ignoreDef: 0.45, unlockLv: 13, desc: 'Lethal sniper shot dealing 245% damage, ignoring 45% DEF.' },
      { id: 'rg_barrage', name: 'Arrow Storm',     en: 'Arrow Storm',     th: 'พายุศรห้าทิศ',     type: 'active', mp: 32, cd: 7.2, range: 275, radius: 185, vfx: 'arrowStorm', target: 'all',    element: 'lightning',stat: 'atk', power: 0.78, hits: 4, unlockLv: 17, desc: 'Storm of 4 lightning volleys shredding all targets in zone.' },
      { id: 'rg_warg',    name: 'Warg Strike',     en: 'Warg Strike',     th: 'เขี้ยวหมาป่าวายุ',  type: 'active', mp: 34, cd: 6.5, range: 270, radius: 150, vfx: 'whirlwind',  target: 'all',    element: 'nature',   stat: 'atk', power: 2.55, bonusCrit: 30, status: { id: 'bleed', duration: 6, chance: 0.85 }, unlockLv: 22, desc: 'Summons spectral wind-wolf fang charge (255% AoE, +30% CRIT & Bleed)!' },
      { id: 'rg_p1',      name: 'Owl Eye',         en: 'Owl Eye',         th: 'สายตาคมกริบ',      type: 'passive', unlockLv: 2,  effect: { critFlat: 5 }, desc: 'Permanently boosts CRIT Rate +5% per skill level.' },
      { id: 'rg_p2',      name: 'Wind Walk',       en: 'Wind Walk',       th: 'ฝีเท้าสายลม',      type: 'passive', unlockLv: 6,  effect: { spdPct: 0.07, evadeFlat: 4 }, desc: 'Increases ASPD/Move SPD +7% and FLEE +4% per level.' },
      { id: 'rg_p3',      name: 'Vulture Eye',     en: 'Vulture Eye',     th: 'นักล่าแม่นยำ',     type: 'passive', unlockLv: 14, effect: { atkPct: 0.06, goldPct: 0.06 }, desc: 'Increases ATK +6% and Silver Drop +6% per level.' },
      { id: 'rg_p4',      name: 'Ranger Instinct', en: 'Ranger Instinct', th: 'สัญชาตญาณเรนเจอร์',type: 'passive', unlockLv: 20, effect: { critFlat: 5, atkPct: 0.05, spdPct: 0.05 }, desc: 'Ranger mastery: +5% CRIT, +5% ATK & +5% ASPD per level.' }
    ],
    ultimate: { id: 'rg_ult', name: 'Tempest of 1000 Arrows', en: 'Tempest of 1000 Arrows', th: 'พันศรจักรพรรดิวายุ', element: 'nature', stat: 'atk', target: 'all', radius: 220, power: 3.55, status: { id: 'bleed', duration: 7, chance: 0.9 }, desc: 'Fills the sky with wind-charged arrows dealing 355% AoE & Bleed!' }
  },

  assassin: {
    id: 'assassin',
    name: 'Thief',
    en: 'Thief',
    th: 'นักฆ่าเงา',
    icon: '🗡️',
    role: 'Shadow Blink / Ultra Crit & Flee',
    thRole: 'พุ่งวาปเงา / คริติคอลและหลบหลีกสูงสุด',
    desc: 'Blazingly fast dagger master with Shadow Blink, Sonic Blow, and Venom Splasher — iconic RO farming machine!',
    weaponType: 'dagger',
    attackRange: 66,
    isRanged: false,
    basicCd: 0.42,
    trait: { id: 'venom', name: 'Shadow Venom', icon: '🗡️', maxStacks: 5, desc: 'Shadow attacks stack Venom (+5% CRIT DMG & +3% FLEE per stack; bursts poison at max stacks).' },
    palette: { cloak: '#452363', armor: '#1c1a29', trim: '#e65588', hair: '#1d1b29', skin: '#ecc8aa' },
    baseStats: { str: 12, agi: 18, vit: 8, int: 7, dex: 12, luk: 14 },
    growth:    { hp: 20, mp: 11, atk: 4.9, def: 1.9, matk: 1.8, mdef: 2.0, spd: 3.6 },
    advancements: {
      tier2: [
        { id: 'shadowblade', name: 'Assassin Cross', th: 'แอสซาซินครอส', desc: 'ATK +25%, CRIT +20%', bonuses: { atkPct: 0.25, critFlat: 20 } },
        { id: 'phantom',     name: 'Stalker',        th: 'สตอล์กเกอร์',   desc: 'FLEE +22%, ASPD +25%, Lifesteal +12%', bonuses: { evadeFlat: 22, spdPct: 0.25, lifesteal: 0.12 } }
      ],
      tier3: { id: 'nightstalker', name: 'Guillotine Cross', th: 'กิโยตินครอส', desc: 'CRIT +20%, ATK +22%, FLEE +15%', bonuses: { critFlat: 20, atkPct: 0.22, evadeFlat: 15 } }
    },
    skills: [
      { id: 'as_stab',  name: 'Shadow Blink',   en: 'Shadow Blink',   th: 'แทงจุดตาย',       type: 'active', mp: 10, cd: 1.7, range: 185, radius: 60,  vfx: 'shadowCross', blink: true, target: 'single', element: 'physical', stat: 'atk', power: 1.70, bonusCrit: 30, unlockLv: 1, desc: 'Blinks directly behind target for a 170% Backstab (+30% CRIT).' },
      { id: 'as_bleed', name: 'Sonic Blow',     en: 'Sonic Blow',     th: 'กรีดคมเงา',       type: 'active', mp: 14, cd: 3.2, range: 90,  radius: 70,  vfx: 'shadowCross', target: 'single', element: 'dark',     stat: 'atk', power: 0.65, hits: 4, status: { id: 'bleed', duration: 6, chance: 0.90 }, unlockLv: 3, desc: 'Unleashes 4 blinding slashes (65% x4) inflicting Bleed.' },
      { id: 'as_smoke', name: 'Cloaking Veil',  en: 'Cloaking Veil',  th: 'ระเบิดควันเงา',   type: 'active', mp: 15, cd: 10.0,range: 0,   radius: 0,   vfx: 'sanctum',     target: 'self',   element: 'dark',     stat: 'atk', power: 0,    status: { id: 'evade', duration: 11 }, extraStatus: { id: 'haste', duration: 11 }, unlockLv: 6, desc: 'Vanishes into shadow: FLEE +45% and Move/ASPD +32%.' },
      { id: 'as_fan',   name: 'Grimtooth Fan',  en: 'Grimtooth Fan',  th: 'มีดบินพิษรอบทิศ', type: 'active', mp: 20, cd: 4.4, range: 150, radius: 145, vfx: 'venomNova',   target: 'all',    element: 'poison',   stat: 'atk', power: 1.52, status: { id: 'poison', duration: 6, chance: 0.80 }, unlockLv: 9, desc: 'Hurls venomous blades in a ring dealing 152% Poison AoE.' },
      { id: 'as_clone', name: 'Rolling Cutter', en: 'Rolling Cutter', th: 'เงาแยกสังหาร',    type: 'active', mp: 26, cd: 5.2, range: 115, radius: 145, vfx: 'whirlwind',   target: 'all',    element: 'dark',     stat: 'atk', power: 0.90, hits: 3, bonusCrit: 24, unlockLv: 13, desc: '3 spinning shadow slashes around hero (90% x3, +24% CRIT).' },
      { id: 'as_exec',  name: 'Soul Breaker',   en: 'Soul Breaker',   th: 'ประหารปลิดวิญญาณ',type: 'active', mp: 30, cd: 6.8, range: 185, radius: 85,  vfx: 'shadowCross', blink: true, target: 'single', element: 'dark',     stat: 'atk', power: 2.65, executeBonus: 0.65, lifesteal: 0.25, unlockLv: 17, desc: 'Devastating shadow strike (+65% vs HP < 50%) & 25% Lifesteal.' },
      { id: 'as_ripper',name: 'Cross Ripper',   en: 'Cross Ripper',   th: 'คมมีดกิโยติน',     type: 'active', mp: 34, cd: 7.4, range: 185, radius: 165, vfx: 'shadowCross', target: 'all',    element: 'dark',     stat: 'atk', power: 1.45, hits: 2, bonusCrit: 35, lifesteal: 0.18, unlockLv: 22, desc: 'Guillotine Cross vortex blades slicing all foes twice (+35% CRIT & Lifesteal)!' },
      { id: 'as_p1',    name: 'Katar Mastery',  en: 'Katar Mastery',  th: 'สัญชาตญาณนักฆ่า', type: 'passive', unlockLv: 2,  effect: { critFlat: 6, atkPct: 0.04 }, desc: 'Increases CRIT +6% and ATK +4% per level.' },
      { id: 'as_p2',    name: 'Improve Dodge',  en: 'Improve Dodge',  th: 'ก้าวข้ามเงา',     type: 'passive', unlockLv: 6,  effect: { evadeFlat: 5, spdPct: 0.06 }, desc: 'Increases FLEE +5% and ASPD/Move SPD +6% per level.' },
      { id: 'as_p3',    name: 'Sanguine Edge',  en: 'Sanguine Edge',  th: 'คมมีดดูดโลหิต',   type: 'passive', unlockLv: 14, effect: { lifesteal: 0.04 }, desc: 'Grants +4% Lifesteal on all attacks per level.' },
      { id: 'as_p4',    name: 'Deadly Poison',  en: 'Deadly Poison',  th: 'พิษสังหารกิโยติน', type: 'passive', unlockLv: 20, effect: { atkPct: 0.07, critFlat: 4 }, desc: 'Mastery infusing blades with lethal venom (+7% ATK & +4% CRIT/Lv).' }
    ],
    ultimate: { id: 'as_ult', name: 'Cross Impact: Blood Moon', en: 'Cross Impact: Blood Moon', th: 'จันทราสีเลือดปลิดชีพ', element: 'dark', stat: 'atk', target: 'all', radius: 185, power: 4.2, bonusCrit: 50, lifesteal: 0.35, desc: 'Phantom clones shred all nearby enemies with 420% Shadow Crit & 35% Lifesteal!' }
  },

  cleric: {
    id: 'cleric',
    name: 'Acolyte',
    en: 'Acolyte',
    th: 'นักบวชแห่งแสง',
    icon: '✝️',
    role: 'Holy Smiter / Immortal Healer',
    thRole: 'ฟื้นฟูอมตะ / แสงศักดิ์สิทธิ์พิพากษา',
    desc: 'Divine champion wielding Holy Light, Magnus Exorcismus, Blessing, and Kyrie Eleison barriers.',
    weaponType: 'mace',
    attackRange: 195,
    isRanged: true,
    basicCd: 0.64,
    trait: { id: 'radiance', name: 'Sacred Radiance', icon: '✝️', maxStacks: 5, desc: 'Holy casts build Radiance (+6% Holy DMG & +4% Healing per stack; radiates auto-heal aura).' },
    palette: { cloak: '#ebe3cf', armor: '#d4ac54', trim: '#5ebeff', hair: '#edd082', skin: '#f7d9be' },
    baseStats: { str: 8, agi: 8, vit: 13, int: 15, dex: 11, luk: 10 },
    growth:    { hp: 25, mp: 19, atk: 2.2, def: 2.8, matk: 4.5, mdef: 4.2, spd: 1.7 },
    advancements: {
      tier2: [
        { id: 'highpriest', name: 'High Priest', th: 'ไฮพรีสต์',     desc: 'Max HP +25%, Max SP +25%, MDEF +25%', bonuses: { hpPct: 0.25, mpPct: 0.25, mdefPct: 0.25 } },
        { id: 'inquisitor', name: 'Monk / Champion', th: 'แชมเปี้ยน', desc: 'MATK +28%, CRIT +15%, ATK +15%', bonuses: { matkPct: 0.28, critFlat: 15, atkPct: 0.15 } }
      ],
      tier3: { id: 'seraphim', name: 'Arch Bishop', th: 'อาร์คบิชอป', desc: 'All Stats +18%, SP Regen +6%', bonuses: { allPct: 0.18, mpRegen: 0.06 } }
    },
    skills: [
      { id: 'cl_smite',  name: 'Holy Light',         en: 'Holy Light',         th: 'ทัณฑ์แสงสวรรค์',     type: 'active', mp: 11, cd: 1.8, range: 235, radius: 64,  vfx: 'holyBeam', target: 'single', element: 'holy',     stat: 'matk', power: 1.60, unlockLv: 1, desc: 'Calls down a pillar of sacred light for 160% Holy damage.' },
      { id: 'cl_heal',   name: 'Divine Heal',        en: 'Divine Heal',        th: 'พรฟื้นคืนชีวา',      type: 'active', mp: 15, cd: 3.8, range: 0,   radius: 0,   vfx: 'sanctum',  target: 'self',   element: 'holy',     stat: 'matk', power: 0,    healPct: 0.48, cleanse: true, unlockLv: 2, desc: 'Restores 48% Max HP and cleanses all negative statuses.' },
      { id: 'cl_aegis',  name: 'Kyrie Eleison',      en: 'Kyrie Eleison',      th: 'เกราะแห่งทวยเทพ',    type: 'active', mp: 18, cd: 10.0,range: 0,   radius: 0,   vfx: 'sanctum',  target: 'self',   element: 'holy',     stat: 'matk', power: 0,    shieldPct: 0.38, status: { id: 'regen', duration: 13 }, unlockLv: 5, desc: 'Grants a 38% Holy Shield and continuous HP Regen.' },
      { id: 'cl_nova',   name: 'Magnus Exorcismus',  en: 'Magnus Exorcismus',  th: 'แสงบริสุทธิ์แผ่ซ่าน', type: 'active', mp: 24, cd: 5.4, range: 220, radius: 165, vfx: 'holyBeam', target: 'all',    element: 'holy',     stat: 'matk', power: 1.75, healPct: 0.20, unlockLv: 9, desc: 'Sacred glyph deals 175% Holy AoE while healing you 20% HP.' },
      { id: 'cl_revive', name: 'Angelus Blessing',   en: 'Angelus Blessing',   th: 'พรอมตะคืนชีพ',       type: 'active', mp: 28, cd: 18.0,range: 0,   radius: 0,   vfx: 'sanctum',  target: 'self',   element: 'holy',     stat: 'matk', power: 0,    status: { id: 'revive', duration: 28 }, extraStatus: { id: 'defUp', duration: 16 }, unlockLv: 13, desc: 'Protects hero with Auto-Revive (50% HP) and +35% DEF.' },
      { id: 'cl_judge',  name: 'Adoramus Ray',       en: 'Adoramus Ray',       th: 'มหาพิพากษาสุริยะ',   type: 'active', mp: 34, cd: 7.2, range: 255, radius: 180, vfx: 'holyBeam', target: 'all',    element: 'holy',     stat: 'matk', power: 2.45, status: { id: 'defDown', duration: 8, chance: 0.85 }, unlockLv: 17, desc: 'Searing beam of judgment dealing 245% Holy AoE & DEF Break.' },
      { id: 'cl_sanct',  name: 'Sanctuary Dawn',     en: 'Sanctuary Dawn',     th: 'มหาวิหารแห่งแสง',    type: 'active', mp: 38, cd: 8.5, range: 240, radius: 195, vfx: 'holyBeam', target: 'all',    element: 'holy',     stat: 'matk', power: 2.75, healPct: 0.30, status: { id: 'stun', duration: 2.2, chance: 0.65 }, unlockLv: 22, desc: 'Arch Bishop consecrated field dealing 275% Holy AoE, Stun & 30% HP Heal!' },
      { id: 'cl_p1',     name: 'Divine Protection',  en: 'Divine Protection',  th: 'ศรัทธาแรงกล้า',      type: 'passive', unlockLv: 2,  effect: { matkPct: 0.06, mdefPct: 0.06 }, desc: 'Increases MATK and MDEF +6% per skill level.' },
      { id: 'cl_p2',     name: 'Meditatio',          en: 'Meditatio',          th: 'พรแห่งชีวิต',        type: 'passive', unlockLv: 6,  effect: { hpPct: 0.08, mpRegen: 0.04 }, desc: 'Increases Max HP +8% and SP Regen per level.' },
      { id: 'cl_p3',     name: 'Gloria Aura',        en: 'Gloria Aura',        th: 'แสงนำโชค',           type: 'passive', unlockLv: 14, effect: { defPct: 0.06, expPct: 0.08 }, desc: 'Increases DEF +6% and Bonus EXP +8% per level.' },
      { id: 'cl_p4',     name: 'Seraphic Grace',     en: 'Seraphic Grace',     th: 'เมตตาแห่งเทวทูต',    type: 'passive', unlockLv: 20, effect: { matkPct: 0.06, hpPct: 0.06, mpPct: 0.08 }, desc: 'Arch Bishop mastery: +6% MATK, +6% Max HP & +8% Max SP per level.' }
    ],
    ultimate: { id: 'cl_ult', name: 'Judex Seraphim', en: 'Judex Seraphim', th: 'ทูตสวรรค์จุติพิพากษา', element: 'holy', stat: 'matk', target: 'all', radius: 220, power: 3.5, healPct: 0.65, cleanse: true, desc: 'Heavenly wings erupt for 350% Holy AoE while restoring 65% HP!' }
  },

  spellblade: {
    id: 'spellblade',
    name: 'Spellblade',
    en: 'Spellblade',
    th: 'นักรบมนตรา',
    icon: '⚡',
    role: 'Hybrid Rune Knight / Elemental Blades',
    thRole: 'สายผสมกายภาพ+เวทย์ / ดาบรูนธาตุ',
    desc: 'Infuses steel with elemental runes — blending fast melee arcs with lightning surges and frosty waves.',
    weaponType: 'runeblade',
    attackRange: 84,
    isRanged: false,
    basicCd: 0.54,
    trait: { id: 'overload', name: 'Runic Overload', icon: '⚡', maxStacks: 5, desc: 'Hybrid skills charge Runes (+4% ATK/MATK & +3% Lifesteal per stack; discharges chain lightning at 5).' },
    palette: { cloak: '#1d7585', armor: '#3b4c5e', trim: '#f7c952', hair: '#2e4559', skin: '#f1cba6' },
    baseStats: { str: 12, agi: 11, vit: 11, int: 13, dex: 12, luk: 9 },
    growth:    { hp: 24, mp: 15, atk: 3.9, def: 2.7, matk: 3.9, mdef: 2.9, spd: 2.3 },
    advancements: {
      tier2: [
        { id: 'runeknight', name: 'Rune Templar', th: 'อัศวินอักขระรูน', desc: 'ATK +22%, MATK +22%, DEF +15%', bonuses: { atkPct: 0.22, matkPct: 0.22, defPct: 0.15 } },
        { id: 'artificer',  name: 'Aether Blade', th: 'ดาบอีเธอร์',     desc: 'CRIT +16%, ASPD +18%, MATK +20%', bonuses: { critFlat: 16, spdPct: 0.18, matkPct: 0.20 } }
      ],
      tier3: { id: 'forgemaster', name: 'Aether Sovereign', th: 'จอมเวทย์ศาสตรา', desc: 'ATK/MATK +22%, Max HP/SP +15%', bonuses: { atkPct: 0.22, matkPct: 0.22, hpPct: 0.15, mpPct: 0.15 } }
    },
    skills: [
      { id: 'sb_flame',   name: 'Flame Brand',      en: 'Flame Brand',      th: 'ดาบเพลิงอักขระ',    type: 'active', mp: 11, cd: 1.9, range: 120, radius: 74,  vfx: 'fireBurst', target: 'single', element: 'fire',      stat: 'hybrid', power: 1.64, status: { id: 'burn', duration: 5, chance: 0.65 }, unlockLv: 1, desc: 'Blazing hybrid rune slash (ATK+MATK) dealing 164% Fire.' },
      { id: 'sb_frost',   name: 'Frost Edge',       en: 'Frost Edge',       th: 'คมดาบเหมันต์',      type: 'active', mp: 15, cd: 3.4, range: 145, radius: 105, vfx: 'blizzard',  target: 'all',    element: 'ice',       stat: 'hybrid', power: 1.70, status: { id: 'freeze', duration: 2.2, chance: 0.50 }, unlockLv: 3, desc: 'Crescent frost wave dealing 170% Ice AoE with Freeze.' },
      { id: 'sb_arc',     name: 'Arcane Surge',     en: 'Arcane Surge',     th: 'คลื่นรูนสายฟ้า',    type: 'active', mp: 20, cd: 4.6, range: 170, radius: 155, vfx: 'lightning', target: 'all',    element: 'lightning', stat: 'hybrid', power: 1.62, unlockLv: 6, desc: 'Sends crackling lightning waves through all nearby foes.' },
      { id: 'sb_ward',    name: 'Aether Overcharge',en: 'Aether Overcharge',th: 'วงเวทย์โอเวอร์ชาร์จ',type: 'active', mp: 18, cd: 10.5,range: 0,   radius: 0,   vfx: 'sanctum',   target: 'self',   element: 'lightning', stat: 'hybrid', power: 0,    shieldPct: 0.34, status: { id: 'atkUp', duration: 13 }, unlockLv: 9, desc: 'Grants a 34% Rune Barrier and +28% ATK & MATK.' },
      { id: 'sb_shatter', name: 'Rune Shatter',     en: 'Rune Shatter',     th: 'รูนทลายปราการ',     type: 'active', mp: 24, cd: 5.4, range: 165, radius: 110, vfx: 'shadowCross', target: 'all',  element: 'dark',      stat: 'hybrid', power: 2.22, status: { id: 'defDown', duration: 8, chance: 0.9 }, unlockLv: 13, desc: 'Detonates dark runes for 222% hybrid damage & DEF Break.' },
      { id: 'sb_prism',   name: 'Prismatic Slash',  en: 'Prismatic Slash',  th: 'ดาบเบญจธาตุ',       type: 'active', mp: 32, cd: 7.0, range: 185, radius: 175, vfx: 'whirlwind', target: 'all',    element: 'holy',      stat: 'hybrid', power: 2.38, hits: 2, unlockLv: 17, desc: 'Twin five-element sword arcs cleaving the entire screen.' },
      { id: 'sb_rift',    name: 'Aether Tempest',   en: 'Aether Tempest',   th: 'พายุมิติอักขระ',     type: 'active', mp: 38, cd: 8.4, range: 195, radius: 195, vfx: 'lightning', target: 'all',    element: 'lightning', stat: 'hybrid', power: 2.85, hits: 2, lifesteal: 0.15, status: { id: 'stun', duration: 2.0, chance: 0.6 }, unlockLv: 22, desc: 'Dimensional rune storm shredding all foes twice (285% x2 & Lifesteal)!' },
      { id: 'sb_p1',      name: 'Spellweaving',     en: 'Spellweaving',     th: 'ผสานศาสตรามนตรา',   type: 'passive', unlockLv: 2,  effect: { atkPct: 0.05, matkPct: 0.05 }, desc: 'Increases ATK +5% and MATK +5% per level.' },
      { id: 'sb_p2',      name: 'Runic Core',       en: 'Runic Core',       th: 'แกนรูนนิรันดร์',    type: 'passive', unlockLv: 6,  effect: { hpPct: 0.06, mpPct: 0.08 }, desc: 'Increases Max HP +6% and Max SP +8% per level.' },
      { id: 'sb_p3',      name: 'Aether Mastery',   en: 'Aether Mastery',   th: 'โอเวอร์ไดรฟ์อักขระ',type: 'passive', unlockLv: 14, effect: { critFlat: 4, lifesteal: 0.03 }, desc: 'Increases CRIT +4% and Lifesteal +3% per level.' },
      { id: 'sb_p4',      name: 'Sovereign Sigil',  en: 'Sovereign Sigil',  th: 'ตรารูนราชันย์',     type: 'passive', unlockLv: 20, effect: { atkPct: 0.05, matkPct: 0.05, critFlat: 4 }, desc: 'Aether Sovereign mastery: +5% ATK/MATK & +4% CRIT per level.' }
    ],
    ultimate: { id: 'sb_ult', name: 'Aetherial Cataclysm', en: 'Aetherial Cataclysm', th: 'ดาบมิติอีเธอร์ทำลายล้าง', element: 'lightning', stat: 'hybrid', target: 'all', radius: 215, power: 3.75, status: { id: 'stun', duration: 3, chance: 0.7 }, desc: 'Tears open a dimensional rift dealing 375% Hybrid AoE & Stun!' }
  }
};

export function getElementMultiplier(atkElem, targetWeak = [], targetResist = []) {
  if (!atkElem) return 1.0;
  if (targetWeak.includes(atkElem)) return 1.5;
  if (targetResist.includes(atkElem)) return 0.65;
  return 1.0;
}
