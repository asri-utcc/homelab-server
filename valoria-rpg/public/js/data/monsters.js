// Valoria Chronicles — Complete Bestiary of 108 Distinct Monsters across 7 Biomes

const ZONE_META = {
  meadow:   { mat: 'mat_slime',   mat2: 'mat_fang',    pot: 'hp_pot_s',  card: 'card_slime',   bossCard: 'card_goblin',    mbCard: 'card_wolf',     eqPool: ['wp_meadow_blade', 'oh_spell_tome', 'ar_chain', 'ac_emerald_pend'] },
  darkwood: { mat: 'mat_wood',    mat2: 'mat_silk',    pot: 'hp_pot_m',  card: 'card_wolf',    bossCard: 'card_arachna',   mbCard: 'card_arachna',  eqPool: ['wp_sylvan_staff', 'wp_wolf_bow', 'ar_shadow_garb', 'bt_wind', 'hm_sage_hat', 'ac_fang_neck'] },
  cavern:   { mat: 'mat_crystal', mat2: 'stone_enh',   pot: 'hp_pot_m',  card: 'card_golem',   bossCard: 'card_crystallis',mbCard: 'card_golem',    eqPool: ['wp_crystal_saber', 'wp_crystal_dagg', 'oh_crystal_orb', 'ar_crystal_plate', 'ac_crystal_signet'] },
  desert:   { mat: 'mat_sunruby', mat2: 'stone_enh',   pot: 'hp_pot_l',  card: 'card_anubis',  bossCard: 'card_pharaoh',   mbCard: 'card_anubis',   eqPool: ['wp_sun_greatsword', 'wp_sun_scepter', 'oh_sun_aegis', 'hm_sun_crown', 'ar_desert_robe', 'bt_dune', 'ac_sun_scarab'] },
  tundra:   { mat: 'mat_frost',   mat2: 'stone_bless', pot: 'hp_pot_l',  card: 'card_valkyrie',bossCard: 'card_boreas',    mbCard: 'card_valkyrie', eqPool: ['wp_frost_bow', 'wp_frost_mace', 'oh_shadow_quiver', 'hm_frost_helm', 'ar_frost_mail', 'bt_frost'] },
  volcano:  { mat: 'mat_obsidian',mat2: 'stone_bless', pot: 'hp_pot_max',card: 'card_ignis',   bossCard: 'card_ignis',     mbCard: 'card_ignis',    eqPool: ['wp_obsidian_axe', 'wp_phoenix_staff', 'ar_obsidian_plate', 'ac_phoenix_feather'] },
  abyss:    { mat: 'mat_abyss',   mat2: 'stone_bless', pot: 'hp_pot_max',card: 'card_chronos', bossCard: 'card_chronos',   mbCard: 'card_ignis',    eqPool: ['wp_abyss_sovereign', 'oh_abyss_aegis', 'hm_abyss_diadem', 'ar_sovereign_mail', 'bt_abyss', 'ac_valoria_heart'] }
};

const SKILL_BANK = {
  tackle:     { name: 'Charge Tackle',    element: 'physical', power: 1.25 },
  bite:       { name: 'Savage Bite',      element: 'physical', power: 1.35, status: { id: 'bleed', duration: 5, chance: 0.35 } },
  venom:      { name: 'Venom Spit',       element: 'poison',   power: 1.25, status: { id: 'poison', duration: 6, chance: 0.65 } },
  firebreath: { name: 'Flame Breath',     element: 'fire',     power: 1.45, status: { id: 'burn', duration: 6, chance: 0.55 } },
  frostnova:  { name: 'Frost Nova',       element: 'ice',      power: 1.40, status: { id: 'freeze', duration: 2.0, chance: 0.30 } },
  shock:      { name: 'Thunder Jolt',     element: 'lightning',power: 1.45, status: { id: 'stun', duration: 1.5, chance: 0.25 } },
  thorn:      { name: 'Briar Lash',       element: 'nature',   power: 1.35, status: { id: 'bleed', duration: 5, chance: 0.45 } },
  shadowbolt: { name: 'Soul Strike',      element: 'dark',     power: 1.50, status: { id: 'defDown', duration: 6, chance: 0.45 } },
  holysmite:  { name: 'Holy Cross',       element: 'holy',     power: 1.50 },
  quake:      { name: 'Earthquake Slam',  element: 'physical', power: 1.55, aoe: true, status: { id: 'stun', duration: 1.5, chance: 0.28 } },
  drain:      { name: 'Soul Drain',       element: 'dark',     power: 1.35, lifesteal: 0.35 },
  enrage:     { name: 'Power Up',         element: 'fire',     power: 0,    selfStatus: { id: 'atkUp', duration: 8 } },
  fortify:    { name: 'Stone Skin',       element: 'physical', power: 0,    selfStatus: { id: 'defUp', duration: 8 } },
  regen:      { name: 'Heal Pulse',       element: 'nature',   power: 0,    healPct: 0.14 },
  meteor:     { name: 'Meteor Crash',     element: 'fire',     power: 1.85, aoe: true, status: { id: 'burn', duration: 6, chance: 0.7 } },
  cataclysm:  { name: 'Abyssal Judgment', element: 'dark',     power: 2.00, aoe: true, status: { id: 'defDown', duration: 6, chance: 0.75 } }
};

export const ELITE_AFFIXES = [
  { id: 'swift',    name: 'Swift',     th: 'สายลมคลั่ง',  color: '#63e8ff', icon: '⚡', desc: '+32% Speed & Attack Rate',          spdMult: 1.32, cdMult: 0.76 },
  { id: 'armored',  name: 'Armored',   th: 'เกราะศิลา',   color: '#cfd8e8', icon: '🛡️', desc: '+45% DEF/MDEF & +20% HP',           hpMult: 1.20, defMult: 1.45 },
  { id: 'vampiric', name: 'Vampiric',  th: 'ดูดเลือด',    color: '#ff5277', icon: '🩸', desc: 'Heals 30% of damage dealt',         lifesteal: 0.30, atkMult: 1.10 },
  { id: 'arcane',   name: 'Arcane',    th: 'มนตราทมิฬ',   color: '#c084fc', icon: '🔮', desc: 'Casts elemental orb novas',         matkMult: 1.22, castNova: true },
  { id: 'berserk',  name: 'Berserker', th: 'คลุ้มคลั่ง',  color: '#ff7043', icon: '💢', desc: '+30% ATK & Enrages at 60% HP',      atkMult: 1.30, enrageAt: 0.60 }
];

function makeMonster(num, zone, tier, lv, thName, enName, element, weak, resist, shape, colors, feature, skillIds, loreTh) {
  const id = `m${String(num).padStart(3, '0')}`;
  const tierMult   = tier === 'boss' ? 6.2 : tier === 'miniboss' ? 3.8 : tier === 'elite' ? 2.4 : 1.0;
  const atkMult    = tier === 'boss' ? 1.65 : tier === 'miniboss' ? 1.40 : tier === 'elite' ? 1.25 : 1.0;
  const defMult    = tier === 'boss' ? 1.38 : tier === 'miniboss' ? 1.22 : tier === 'elite' ? 1.16 : 1.0;
  const rewardMult = tier === 'boss' ? 8.5 : tier === 'miniboss' ? 4.5 : tier === 'elite' ? 2.6 : 1.0;

  const hp   = Math.round((125 + lv * 64 + Math.pow(lv, 1.66) * 9.8) * tierMult);
  const atk  = Math.round((14  + lv * 4.8 + Math.pow(lv, 1.24) * 0.85) * atkMult);
  const matk = Math.round((13  + lv * 4.6 + Math.pow(lv, 1.22) * 0.82) * atkMult);
  const def  = Math.round((7   + lv * 3.0 + Math.pow(lv, 1.18) * 0.52) * defMult);
  const mdef = Math.round((7   + lv * 2.9 + Math.pow(lv, 1.17) * 0.50) * defMult);
  const spd  = Math.round(10 + lv * 0.82 + (tier === 'boss' ? 10 : tier === 'miniboss' ? 6 : tier === 'elite' ? 5 : 0));
  const crit = Math.min(38, 6 + Math.floor(lv / 7) + (tier === 'boss' ? 10 : tier === 'elite' ? 5 : 0));
  const guardMax = tier === 'boss' ? 12 : tier === 'miniboss' ? 8 : tier === 'elite' ? 5 : 0;

  const exp    = Math.round((30 + lv * 18 + Math.pow(lv, 1.48) * 2.7) * rewardMult);
  const jobExp = Math.round(exp * 0.82);
  const gold   = Math.round((20 + lv * 11 + Math.pow(lv, 1.35) * 1.6) * rewardMult);

  const zMeta = ZONE_META[zone];
  const eqPick = zMeta.eqPool[(num - 1) % zMeta.eqPool.length];
  const drops = [
    { itemId: zMeta.mat,  chance: tier === 'normal' ? 0.62 : 0.94, qty: tier === 'boss' ? 4 : tier === 'miniboss' ? 2 : 1 },
    { itemId: zMeta.mat2, chance: tier === 'normal' ? 0.32 : 0.78, qty: tier === 'boss' ? 3 : 1 },
    { itemId: zMeta.pot,  chance: tier === 'normal' ? 0.28 : 0.65, qty: tier === 'boss' ? 2 : 1 },
    { itemId: eqPick,     chance: tier === 'boss' ? 0.96 : tier === 'miniboss' ? 0.64 : tier === 'elite' ? 0.36 : 0.11, qty: 1 }
  ];
  if (tier === 'boss' || tier === 'miniboss') {
    drops.push({ itemId: lv >= 30 ? 'stone_bless' : 'stone_enh', chance: 0.90, qty: tier === 'boss' ? 3 : 1 });
  }
  // Iconic Ragnarok Monster Card drop!
  const cardId = num === 108 ? 'card_chronos' : tier === 'boss' ? zMeta.bossCard : tier === 'miniboss' ? zMeta.mbCard : zMeta.card;
  if (cardId) {
    drops.push({ itemId: cardId, chance: tier === 'boss' ? 0.60 : tier === 'miniboss' ? 0.28 : tier === 'elite' ? 0.10 : 0.032, qty: 1, isCard: true });
  }

  const isRangedMob = shape === 'mage' || shape === 'wisp' || shape === 'angel' || shape === 'dragon';
  const archetype = shape === 'wolf' || shape === 'beast' ? 'charger'
    : shape === 'spider' || shape === 'insect' ? 'webber'
    : shape === 'mage' || shape === 'wisp' || shape === 'angel' ? 'caster'
    : shape === 'golem' || shape === 'plant' || shape === 'crab' ? 'juggernaut'
    : shape === 'dragon' || shape === 'drake' ? 'drakeBreath'
    : shape === 'slime' ? 'leaper'
    : 'skirmisher';
  const moveSpeed = tier === 'boss' ? 88 : tier === 'miniboss' ? 96 : shape === 'wolf' || shape === 'bat' ? 116 : shape === 'golem' || shape === 'plant' ? 76 : 94;
  const atkRange = isRangedMob ? 170 : tier === 'boss' ? 96 : 58;
  const atkCd = tier === 'boss' ? 1.35 : tier === 'miniboss' ? 1.45 : shape === 'wolf' || shape === 'insect' ? 1.22 : 1.55;
  const aggro = tier !== 'normal' || lv >= 11 || shape === 'wolf' || shape === 'demon' || shape === 'undead';
  const packLink = shape === 'wolf' || shape === 'goblin' || shape === 'spider' || shape === 'insect';

  const tierTitle = tier === 'boss' ? 'MVP Boss' : tier === 'miniboss' ? 'Mini-Boss' : tier === 'elite' ? 'Elite Monster' : 'Field Monster';
  const loreEn = `${tierTitle} (${element.toUpperCase()} · ${archetype}) inhabiting ${zone.toUpperCase()}. Weak to ${weak.join(', ') || 'none'}.`;

  return {
    id, num, zone, tier, lv,
    name: enName, en: enName, th: thName,
    element, weak, resist, shape, colors, feature, archetype,
    stats: { hp, atk, def, matk, mdef, spd, crit },
    guardMax,
    exp, jobExp, gold,
    moveSpeed, atkRange, atkCd, aggro, isRangedMob, packLink,
    skills: skillIds.map((sid) => ({ id: sid, ...(SKILL_BANK[sid] || SKILL_BANK.tackle) })),
    drops,
    lore: loreEn,
    loreEn,
    loreTh
  };
}

// ============================================================================
// 108 UNIQUE MONSTERS ACROSS 7 REGIONS
// ============================================================================
const LIST = [
  // ── ZONE 1: EMERALD MEADOW (Lv.1–10) — #001 to #016 (16 monsters) ─────────
  makeMonster(1,  'meadow','normal', 1, 'สไลม์มรกต',         'Emerald Slime',      'nature',   ['fire'],            ['nature'],     'slime',   ['#4ec968','#2c8f42','#a6f5b4','#142419'],'none',   ['tackle'],                 'สไลม์ใสสีเขียวมรกต มักกระโดดเล่นตามทุ่งหญ้า'),
  makeMonster(2,  'meadow','normal', 1, 'สไลม์น้ำค้างฟ้า',    'Dewdrop Slime',      'ice',      ['lightning','fire'],['ice'],        'slime',   ['#52b6e8','#2b78a8','#c2eeff','#112433'],'none',   ['tackle'],                 'สไลม์เย็นฉ่ำที่ก่อตัวจากน้ำค้างยามเช้า'),
  makeMonster(3,  'meadow','normal', 2, 'หนูนาเขี้ยวแหลม',    'Field Gnawer',       'physical', ['fire','ice'],      [],             'beast',   ['#9e7b56','#694d32','#d4b592','#24140c'],'none',   ['bite'],                   'หนูทุ่งตัวใหญ่ชอบขโมยข้าวสาลีชาวบ้าน'),
  makeMonster(4,  'meadow','normal', 2, 'ผึ้งเหล็กทุ่งกว้าง',  'Meadow Hornet',      'poison',   ['fire','ice'],      ['nature'],     'insect',  ['#e3b432','#3b3019','#fff099','#d92929'],'wings',  ['venom'],                  'ผึ้งยักษ์ที่มีเหล็กไนอาบพิษอ่อนๆ'),
  makeMonster(5,  'meadow','normal', 3, 'ก็อบลินลาดตระเวน',   'Goblin Scout',       'physical', ['fire','holy'],     [],             'goblin',  ['#6a9e46','#456b2b','#b88c52','#f2e249'],'blade',  ['tackle'],                 'ก็อบลินตัวจ้อยถือมีดขึ้นสนิมออกสอดแนม'),
  makeMonster(6,  'meadow','normal', 3, 'เห็ดเดินได้สปอร์',   'Sporeling Cap',      'poison',   ['fire'],            ['poison'],     'plant',   ['#c95748','#e8d9bd','#ffe8a3','#261515'],'none',   ['venom'],                  'เห็ดประหลาดที่พ่นสปอร์พิษใส่ผู้บุกรุก'),
  makeMonster(7,  'meadow','normal', 4, 'สุนัขป่าขนเทา',      'Timber Wolf',        'physical', ['fire'],            [],             'wolf',    ['#7f8791','#4c5259','#d4dce6','#f2c84b'],'none',   ['bite'],                   'หมาป่าว่องไวที่ออกล่าเหยื่อเป็นฝูง'),
  makeMonster(8,  'meadow','normal', 4, 'ก็อบลินมือธนู',      'Goblin Archer',      'physical', ['fire','lightning'],[],             'goblin',  ['#5b8c3b','#3d5c28','#8c5d36','#ff9d3b'],'none',   ['tackle','venom'],         'ก็อบลินซุ่มยิงลูกธนูจากพุ่มไม้'),
  makeMonster(9,  'meadow','normal', 5, 'หมูป่าเขี้ยวเหล็ก',   'Ironback Boar',      'physical', ['ice','lightning'], ['physical'],   'beast',   ['#6e503d','#422e22','#e6dbc8','#ff6640'],'horns',  ['tackle','fortify'],       'หมูป่าหนังหนาที่พุ่งชนไม่ยั้ง'),
  makeMonster(10, 'meadow','normal', 6, 'ภูตดอกไม้สายลม',    'Breeze Pixie',       'nature',   ['fire','poison'],   ['nature'],     'wisp',    ['#77db95','#3fa364','#fff59d','#ffffff'],'wings',  ['thorn','regen'],          'ภูตน้อยขี้แกล้งที่ใช้เถาวัลย์รัดขาคน'),
  makeMonster(11, 'meadow','normal', 6, 'โจรป่าผ้าคลุมแดง',   'Meadow Bandit',      'physical', ['lightning','holy'],[],             'human',   ['#a63838','#4f3a2e','#d4b483','#241812'],'blade',  ['bite'],                   'โจรดักปล้นพ่อค้าบนถนนสายหลัก'),
  makeMonster(12, 'meadow','normal', 7, 'สไลม์ทองคำจอมโลภ',  'Gilded Slime',       'holy',     ['dark'],            ['physical'],   'slime',   ['#f0be42','#b8841d','#fff5b8','#402a05'],'crown',  ['tackle','fortify'],       'สไลม์หายากที่กลืนเหรียญทองไว้เต็มตัว'),
  makeMonster(13, 'meadow','elite',  8, 'ก็อบลินนักเวทย์เพลิง','Goblin Pyromancer',  'fire',     ['ice'],             ['fire'],       'goblin',  ['#5a8a3d','#9e2f24','#ff943d','#ffea47'],'staff',  ['firebreath','enrage'],    'ก็อบลินระดับสูงที่ขโมยคทาไฟจากเมืองหลวง'),
  makeMonster(14, 'meadow','elite',  9, 'หุ่นไล่กาต้องสาป',   'Cursed Scarecrow',   'dark',     ['fire','holy'],     ['dark'],       'undead',  ['#8c6b3f','#4a3620','#d4a84a','#ff4d4d'],'aura',   ['shadowbolt','thorn'],     'หุ่นไล่กาที่ถูกปลุกชีวิตด้วยคำสาปโบราณ'),
  makeMonster(15, 'meadow','miniboss',9,'หมาป่าจ่าฝูงเขี้ยวเงิน','Alpha Silverfang', 'physical', ['fire','lightning'],[],             'wolf',    ['#b8c7d9','#6b7b8f','#ffffff','#47d1ff'],'aura',   ['bite','enrage','quake'],  'มินิบอสแห่งทุ่งมรกต จ่าฝูงผู้ดุร้ายและรวดเร็ว'),
  makeMonster(16, 'meadow','boss',  10, 'ราชาก๊อบลินกรอค',    'Goblin King Grok',   'physical', ['fire','holy'],     ['poison'],     'goblin',  ['#4f8031','#8a2e2e','#f5c542','#ff3b3b'],'crown',  ['quake','enrage','bite'],  'ราชาผู้สถาปนาค่ายก็อบลินกลางทุ่งหญ้ามรกต!'),

  // ── ZONE 2: WHISPERING DARKWOOD (Lv.11–22) — #017 to #032 (16 monsters) ──
  makeMonster(17, 'darkwood','normal',11,'ค้างคาวเงาซิลวาน',  'Shadowwood Bat',     'dark',     ['holy','fire'],     ['dark'],       'bat',     ['#4c3a63','#271d36','#a67ee8','#ff4769'],'wings',  ['drain'],                  'ค้างคาวดูดเลือดที่ซ่อนตัวตามกิ่งไม้สูง'),
  makeMonster(18, 'darkwood','normal',12,'แมงมุมพิษหลังม่วง', 'Venomback Spider',   'poison',   ['fire'],            ['poison'],     'spider',  ['#4e2a66','#21132b','#8ce03f','#ff3b5c'],'none',   ['venom'],                  'แมงมุมยักษ์ที่ขึงใยพิษขวางทางเดินป่า'),
  makeMonster(19, 'darkwood','normal',12,'ต้นไม้ปีศาจเอนท์',   'Blighted Treant',    'nature',   ['fire'],            ['nature'],     'plant',   ['#5e4630','#332417','#58a846','#ffae33'],'spikes', ['thorn','fortify'],        'ต้นไม้โบราณที่ถูกความมืดครอบงำ'),
  makeMonster(20, 'darkwood','normal',13,'ดวงวิญญาณหลงป่า',   'Will-o-Wisp',        'dark',     ['holy'],            ['physical'],   'wisp',    ['#7b64d9','#3b2a7d','#d4c4ff','#70f5ff'],'aura',   ['shadowbolt'],             'ดวงไฟลึกลับที่หลอกล่อนักเดินทางให้หลงทาง'),
  makeMonster(21, 'darkwood','normal',14,'นักรบโครงกระดูก',   'Risen Skeleton',     'dark',     ['holy','fire'],     ['poison'],     'undead',  ['#d6cfbe','#8a816e','#5c4b3b','#59e6ff'],'blade',  ['tackle','bite'],          'โครงกระดูกทหารโบราณที่ลุกขึ้นจับดาบอีกครั้ง'),
  makeMonster(22, 'darkwood','normal',15,'หมาป่าทมิฬ',        'Dusk Stalker',       'dark',     ['holy','fire'],     ['dark'],       'wolf',    ['#363042','#1a1721','#946be8','#ff3d5a'],'none',   ['bite','shadowbolt'],      'หมาป่าขนดำสนิทที่กลมกลืนไปกับเงามืด'),
  makeMonster(23, 'darkwood','normal',15,'กบยักษ์หนองพิษ',    'Mire Toad',          'poison',   ['lightning','ice'], ['poison'],     'beast',   ['#5a8244','#344f25','#b2e64c','#ff8c2b'],'none',   ['venom','tackle'],         'กบยักษ์ลิ้นเหนียวอาศัยอยู่ตามบึงพิษ'),
  makeMonster(24, 'darkwood','normal',16,'เอลฟ์มืดมือธนู',    'Dark Elf Ranger',    'dark',     ['holy','fire'],     ['nature'],     'human',   ['#473569','#241a38','#9e73ff','#5ef2ff'],'none',   ['venom','shadowbolt'],     'นักธนูเอลฟ์ผู้ทรยศต่อแสงแห่งป่าซิลวาน'),
  makeMonster(25, 'darkwood','normal',17,'ผีดิบป่าช้า',       'Forest Ghoul',       'poison',   ['holy','fire'],     ['dark'],       'undead',  ['#6e8268','#3d4a39','#a14d4d','#d9ff4d'],'none',   ['bite','drain'],           'ซากศพกระหายเลือดที่เร่ร่อนในหมอกหนา'),
  makeMonster(26, 'darkwood','normal',17,'ตั๊กแตนดาบยักษ์',   'Scythe Mantis',      'nature',   ['fire','ice'],      ['nature'],     'insect',  ['#409e54','#20592d','#d4ff73','#ff4242'],'blade',  ['bite','thorn'],           'แมลงยักษ์ที่มีแขนคมกริบดุจดาบซามูไร'),
  makeMonster(27, 'darkwood','normal',18,'แม่มดแห่งพงไพร',    'Briar Witch',        'dark',     ['holy','fire'],     ['dark'],       'mage',    ['#54296e','#251233','#d65ef2','#8aff47'],'staff',  ['shadowbolt','venom'],     'แม่มดผู้ปรุงยาพิษและสาปแช่งผู้บุกรุก'),
  makeMonster(28, 'darkwood','normal',19,'ภูตเถาวัลย์รัดคอ',  'Strangler Vine',     'nature',   ['fire'],            ['nature'],     'plant',   ['#2f7a3c','#184720','#a13d63','#ffe45e'],'spikes', ['thorn','regen'],          'พืชกินเนื้อที่พุ่งเถาวัลย์ขึ้นมาจากใต้ดิน'),
  makeMonster(29, 'darkwood','elite', 20,'อัศวินโครงกระดูกทมิฬ','Death Squire',      'dark',     ['holy'],            ['dark','poison'],'knight',['#383545','#1c1a24','#b084f5','#ff334b'],'shield', ['shadowbolt','fortify'],   'อัศวินผีดิบสวมเกราะเต็มยศเฝ้าทางเข้าป่าลึก'),
  makeMonster(30, 'darkwood','elite', 20,'เอนท์โบราณพันปี',   'Ancient Elderent',   'nature',   ['fire'],            ['nature','physical'],'plant',['#4d3824','#291d12','#62db62','#ffdd55'],'aura', ['quake','thorn','regen'],  'ผู้พิทักษ์ป่าซิลวานที่สูญเสียสติจากคำสาป'),
  makeMonster(31, 'darkwood','miniboss',21,'มนุษย์หมาป่าจันทราสีเลือด','Bloodmoon Lycan','dark',['holy','fire'],    ['dark'],       'wolf',    ['#6e2433','#331018','#e3526c','#ffdd47'],'aura',   ['bite','enrage','drain'],  'มินิบอสมนุษย์หมาป่าที่คลุ้มคลั่งใต้แสงจันทร์'),
  makeMonster(32, 'darkwood','boss',  22,'ราชินีแมงมุมอารัคน่า','Broodqueen Arachna','poison', ['fire','holy'],     ['poison','dark'],'spider',['#47195c','#1e0929','#a8ff47','#ff264e'],'crown',  ['venom','drain','quake'],  'บอสใหญ่แห่งป่าซิลวาน ผู้ชักใยคำสาปทั่วพงไพร!'),

  // ── ZONE 3: CRYSTAL CAVERN (Lv.22–35) — #033 to #048 (16 monsters) ───────
  makeMonster(33, 'cavern','normal',  22,'สไลม์คริสตัล',      'Crystal Slime',      'ice',      ['lightning','fire'],['physical'],   'slime',   ['#66c9ff','#2d7bb8','#e0f7ff','#ffffff'],'spikes', ['frostnova'],              'สไลม์ที่ดูดซับผลึกแร่จนแข็งดุจแก้ว'),
  makeMonster(34, 'cavern','normal',  23,'ค้างคาวอเมทิสต์',   'Amethyst Bat',       'lightning',['nature'],          ['lightning'],  'bat',     ['#a15ce6','#572a8a','#f0c4ff','#ffeb47'],'wings',  ['shock'],                  'ค้างคาวถ้ำที่ปล่อยคลื่นเสียงไฟฟ้า'),
  makeMonster(35, 'cavern','normal',  24,'แมงป่องศิลา',       'Stone Scorpion',     'poison',   ['ice','lightning'], ['physical'],   'insect',  ['#75716b','#45423d','#9ce043','#ff5436'],'spikes', ['venom','fortify'],        'แมงป่องกระดองหินที่ซ่อนตัวตามซอกถ้ำ'),
  makeMonster(36, 'cavern','normal',  25,'หีบสมบัติกินคนมิมิก','Cavern Mimic',      'dark',     ['holy','fire'],     ['physical'],   'mimic',   ['#9c642c','#543314','#f5ca47','#ff2b4b'],'none',   ['bite','drain'],           'หีบสมบัติปลอมที่งับนักผจญภัยผู้โลภมาก'),
  makeMonster(37, 'cavern','normal',  25,'โกเล็มเศษหิน',      'Rubble Golem',       'physical', ['lightning','ice'], ['physical'],   'golem',   ['#857e76','#4d4843','#57d4ff','#ffae33'],'none',   ['quake','fortify'],        'หุ่นศิลาโบราณที่ทำงานด้วยแกนผลึก'),
  makeMonster(38, 'cavern','normal',  26,'วิญญาณนักขุดแร่',   'Lost Miner Spirit',  'dark',     ['holy'],            ['physical'],   'wisp',    ['#68a3ba','#2f5869','#d6f6ff','#ffe45e'],'aura',   ['shadowbolt'],             'วิญญาณคนเหมืองที่ยังเฝ้าสายแร่คริสตัล'),
  makeMonster(39, 'cavern','normal',  27,'กิ้งก่าผลึกแสง',    'Prism Gecko',        'lightning',['nature'],          ['lightning'],  'drake',   ['#48d4bd','#1f7a6c','#c7fffa','#ffea47'],'none',   ['shock','bite'],           'สัตว์เลื้อยคลานเกล็ดสะท้อนแสงเวทย์'),
  makeMonster(40, 'cavern','normal',  28,'คนแคระจักรกลคลั่ง', 'Rogue Automaton',    'lightning',['lightning'],       ['poison'],     'golem',   ['#b88940','#6e4d1d','#59e6ff','#ff4733'],'shield', ['shock','fortify'],        'จักรกลเฝ้าคลังคนแคระที่ระบบรวน'),
  makeMonster(41, 'cavern','normal',  29,'แมงมุมอัญมณี',      'Gemstone Weaver',    'ice',      ['fire'],            ['ice'],        'spider',  ['#4e89e8','#21488a','#b5f2ff','#ff4df2'],'spikes', ['frostnova','venom'],      'แมงมุมที่ถักใยด้วยเส้นผลึกคมกริบ'),
  makeMonster(42, 'cavern','normal',  29,'จอมเวทย์ถ้ำรูน',    'Cavern Runemage',    'lightning',['dark','nature'],   ['lightning'],  'mage',    ['#36569e','#1b2d59','#70e6ff','#ffe854'],'staff',  ['shock','frostnova'],      'ผู้คลั่งไคล้อักขระคริสตัลโบราณ'),
  makeMonster(43, 'cavern','normal',  30,'ปูยักษ์ผลึกเหล็ก',  'Crystal Shellcrab',  'ice',      ['lightning'],       ['physical'],   'crab',    ['#5478b5','#2b4269','#a8e8ff','#ff6e42'],'shield', ['fortify','quake'],        'ปูถ้ำกระดองแข็งทนทานการโจมตีกายภาพ'),
  makeMonster(44, 'cavern','normal',  31,'หนอนยักษ์เจาะศิลา', 'Tunnel Borer',       'physical', ['ice','nature'],    ['fire'],       'worm',    ['#876a52','#4d3a2c','#d4b48c','#ff4733'],'spikes', ['quake','bite'],           'หนอนยักษ์ที่ขุดอุโมงค์ทะลุภูเขาได้ทั้งลูก'),
  makeMonster(45, 'cavern','elite',   32,'การ์กอยล์ผลึกดำ',   'Obsidian Gargoyle',  'dark',     ['holy','lightning'],['physical'],   'demon',   ['#4c485e','#24212e','#a87dff','#ff3d5c'],'wings',  ['shadowbolt','fortify'],   'รูปปั้นหินมีชีวิตที่โฉบลงมาจากเพดานถ้ำ'),
  makeMonster(46, 'cavern','elite',   33,'มังกรน้อยแซฟไฟร์',  'Sapphire Wyrmling',  'ice',      ['lightning','fire'],['ice'],        'drake',   ['#3b7be3','#1c438a','#a3e2ff','#ffea54'],'wings',  ['frostnova','bite'],       'ลูกมังกรผลึกที่ปกป้องรังของแม่มังกร'),
  makeMonster(47, 'cavern','miniboss',34,'โกเล็มรูนยักษ์',    'Colossal Runegolem', 'lightning',['nature'],          ['physical','lightning'],'golem',['#596e8c','#2c394d','#66f2ff','#ffea47'],'aura',['quake','shock','fortify'],'มินิบอสผู้พิทักษ์ประตูผลึกยักษ์แห่งถ้ำคริสตัล'),
  makeMonster(48, 'cavern','boss',    35,'มังกรผลึกคริสตัลลิส','Crystallis the Wyrm','ice',      ['fire','lightning'],['ice','physical'],'dragon',['#49a3f2','#1e539c','#dcf7ff','#ffe659'],'crown',['frostnova','quake','enrage'],'บอสใหญ่แห่งถ้ำคริสตัล มังกรอัญมณีพันปี!'),

  // ── ZONE 4: SUNFIRE WASTES (Lv.34–48) — #049 to #063 (15 monsters) ───────
  makeMonster(49, 'desert','normal',  34,'แมงป่องเพลิงทราย',  'Ember Scorpion',     'fire',     ['ice'],             ['fire'],       'insect',  ['#d9622b','#7a2f12','#ffd059','#ff2626'],'spikes', ['firebreath','venom'],     'แมงป่องสีเพลิงที่ซุ่มใต้ผืนทรายร้อน'),
  makeMonster(50, 'desert','normal',  35,'มัมมี่สุสานโบราณ',  'Tomb Mummy',         'dark',     ['fire','holy'],     ['dark'],       'undead',  ['#cfc19b','#85795b','#473a25','#59ff7a'],'none',   ['drain','venom'],          'ศพพันผ้าลินินที่เฝ้าสมบัติฟาโรห์'),
  makeMonster(51, 'desert','normal',  36,'แร้งทะเลทรายยักษ์', 'Dune Vulture',       'physical', ['lightning','ice'], [],             'bat',     ['#8f5b3a','#4d2e1b','#e8c589','#ff9d2b'],'wings',  ['bite','tackle'],          'นกยักษ์ที่บินวนเหนือคาราวานกลางแดด'),
  makeMonster(52, 'desert','normal',  37,'ด้วงสคารับทองคำ',   'Golden Scarab',      'holy',     ['dark','ice'],      ['fire'],       'insect',  ['#e3b53b','#8c6918','#fff6a3','#26d9ff'],'shield', ['holysmite','fortify'],    'แมลงศักดิ์สิทธิ์ที่อาศัยอยู่ในพีระมิด'),
  makeMonster(53, 'desert','normal',  38,'โจรทะเลทรายดาบโค้ง','Sandblade Raider',   'physical', ['ice'],             ['fire'],       'human',   ['#c7944a','#6e4b1e','#b83028','#1f150c'],'blade',  ['bite','enrage'],          'นักรบเร่ร่อนผู้เชี่ยวชาญดาบโค้งซิมิทาร์'),
  makeMonster(54, 'desert','normal',  39,'งูเห่ายักษ์โอเอซิส','Oasis King Cobra',   'poison',   ['ice'],             ['poison'],     'worm',    ['#b5983a','#5e4c19','#94eb36','#ff3030'],'none',   ['venom','bite'],           'อสรพิษยักษ์ที่เฝ้าบ่อน้ำกลางทะเลทราย'),
  makeMonster(55, 'desert','normal',  40,'ภูตพายุทราย',       'Sandstorm Spirit',   'fire',     ['ice'],             ['physical'],   'wisp',    ['#e0b469','#967135','#fff0bd','#ff6624'],'aura',   ['firebreath'],             'จิตวิญญาณพายุทรายที่หมุนวนไม่หยุดยั้ง'),
  makeMonster(56, 'desert','normal',  41,'นักรบหัวหมาป่าอานูบิส','Anubis Guard',    'dark',     ['holy'],            ['dark'],       'knight',  ['#332f3d','#1a1721','#e6b847','#47e6ff'],'blade',  ['shadowbolt','bite'],      'ทหารผู้ภักดีแห่งสุสานฟาโรห์'),
  makeMonster(57, 'desert','normal',  42,'หนอนทรายยักษ์',     'Dune Sandworm',      'physical', ['ice','nature'],    ['fire'],       'worm',    ['#c99c63','#7a5830','#ffdb99','#ff3824'],'spikes', ['quake','bite'],           'สัตว์ประหลาดยักษ์ใต้ผืนทรายที่กลืนได้ทั้งเกวียน'),
  makeMonster(58, 'desert','normal',  43,'นักบวชสุริยะคลั่ง', 'Solar Cultist',      'fire',     ['ice','dark'],      ['fire'],       'mage',    ['#d94f2b','#732210','#ffe26e','#ffffff'],'staff',  ['firebreath','holysmite'], 'ผู้บูชาเปลวสุริยันที่ร่ายเวทย์เผาผลาญ'),
  makeMonster(59, 'desert','normal',  44,'สฟิงซ์ศิลาทราย',    'Sandstone Sphinx',   'holy',     ['dark'],            ['fire','physical'],'beast',['#cfa86b','#806236','#57d1ff','#ffdd47'],'wings',  ['holysmite','fortify'],    'อสูรผู้ตั้งปริศนาหน้าวิหารทะเลทราย'),
  makeMonster(60, 'desert','elite',   45,'มังกรทรายสุริยัน',  'Sunscale Drake',     'fire',     ['ice'],             ['fire'],       'drake',   ['#e07b2b','#8a3d10','#ffea73','#ff2929'],'wings',  ['firebreath','quake'],     'มังกรเกล็ดทองที่บินโฉบเหนือเนินทราย'),
  makeMonster(61, 'desert','elite',   46,'มหาปุโรหิตมัมมี่',   'High Mummy Priest',  'dark',     ['holy','fire'],     ['dark'],       'mage',    ['#b8a577','#5e5235','#9e59f2','#70ff5e'],'staff',  ['drain','shadowbolt','regen'],'มัมมี่ชั้นสูงผู้ใช้คำสาปดูดวิญญาณ'),
  makeMonster(62, 'desert','miniboss',47,'จินนี่พายุทราย',    'Djinn of the Sirocco','fire',    ['ice'],             ['fire','lightning'],'demon',['#e88b2e','#7d3310','#fff07d','#47f5ff'],'aura', ['firebreath','shock','enrage'],'มินิบอสจินนี่ผู้ควบคุมพายุเพลิงกลางทะเลทราย'),
  makeMonster(63, 'desert','boss',    48,'ฟาโรห์อมตะราเมเซส', 'Immortal Pharaoh',   'dark',     ['holy','ice'],      ['dark','fire'],'knight',  ['#e3b53b','#241c38','#66e8ff','#ff3859'],'crown',  ['cataclysm','drain','fortify'],'บอสใหญ่แห่งทะเลทรายสุริยัน ราชาอมตะในโลงทองคำ!'),

  // ── ZONE 5: FROSTPEAK TUNDRA (Lv.47–62) — #064 to #078 (15 monsters) ─────
  makeMonster(64, 'tundra','normal',  47,'หมาป่าหิมะขาว',     'Arctic Direwolf',    'ice',      ['fire'],            ['ice'],        'wolf',    ['#dcebf7','#8eaac4','#ffffff','#47c4ff'],'none',   ['bite','frostnova'],       'หมาป่าขนขาวที่เคลื่อนไหวเงียบกริบกลางหิมะ'),
  makeMonster(65, 'tundra','normal',  48,'สไลม์ธารน้ำแข็ง',   'Glacier Slime',      'ice',      ['fire','lightning'],['ice'],        'slime',   ['#7dd9ff','#3988b8','#e8fbff','#1a3a52'],'frost',  ['frostnova'],              'สไลม์เย็นยะเยือกที่แช่แข็งพื้นรอบตัว'),
  makeMonster(66, 'tundra','normal',  49,'นกฮูกหิมะยักษ์',    'Frostfang Owl',      'ice',      ['fire','lightning'],['ice'],        'bat',     ['#e6eef5','#98aec2','#70d4ff','#ffdb47'],'wings',  ['frostnova','tackle'],     'นักล่าแห่งนภาเหมันต์ที่มีกรงเล็บน้ำแข็ง'),
  makeMonster(67, 'tundra','normal',  50,'เยติภูเขาหิมะ',     'Snowpeak Yeti',      'ice',      ['fire'],            ['ice','physical'],'golem',['#d4e4f0','#7f9ab0','#a6d8ff','#ff4f4f'],'horns',  ['quake','enrage'],         'อสูรขนปุยร่างยักษ์ทรงพลังมหาศาล'),
  makeMonster(68, 'tundra','normal',  51,'ภูตน้ำแข็งนิรันดร์', 'Cryo Elemental',     'ice',      ['fire'],            ['ice'],        'wisp',    ['#59c4f5','#23699c','#e0faff','#ffffff'],'frost',  ['frostnova'],              'ธาตุน้ำแข็งบริสุทธิ์ที่ล่องลอยในพายุหิมะ'),
  makeMonster(69, 'tundra','normal',  52,'โจรสลัดน้ำแข็ง',    'Frostborn Raider',   'ice',      ['fire','lightning'],['ice'],        'human',   ['#58799c','#2b3f57','#c9e8ff','#ff7047'],'blade',  ['bite','frostnova'],       'นักรบแดนเหนือที่ถือขวานน้ำแข็ง'),
  makeMonster(70, 'tundra','normal',  53,'แมงมุมเหมันต์',     'Rimefang Spider',    'ice',      ['fire'],            ['ice','poison'],'spider', ['#8ac2e8','#3d6685','#e8f9ff','#ff3b6b'],'frost',  ['frostnova','venom'],      'แมงมุมที่พ่นใยเยือกแข็ง'),
  makeMonster(71, 'tundra','normal',  54,'หมีขั้วโลกเกราะเหล็ก','Armored Polar Bear','physical',['fire','lightning'],['ice'],        'beast',   ['#e8eff5','#8a9eb0','#6485a6','#ff5436'],'shield', ['quake','fortify'],        'หมีขาวยักษ์สวมเกราะนักรบแดนเหนือ'),
  makeMonster(72, 'tundra','normal',  55,'แม่มดพายุหิมะ',     'Blizzard Sorceress', 'ice',      ['fire'],            ['ice'],        'mage',    ['#4f8ec9','#234873','#ccf2ff','#73ffff'],'staff',  ['frostnova','shock'],      'แม่มดน้ำแข็งผู้เรียกหิมะถล่ม'),
  makeMonster(73, 'tundra','normal',  56,'อัศวินเหมันต์',     'Frostguard Knight',  'ice',      ['fire','lightning'],['ice'],        'knight',  ['#6a9bc4','#2e4f6e','#d9f4ff','#59e6ff'],'shield', ['frostnova','fortify'],    'อัศวินองครักษ์แห่งปราการหิมะ'),
  makeMonster(74, 'tundra','normal',  57,'ปูธารน้ำแข็งยักษ์', 'Permafrost Crab',    'ice',      ['fire','lightning'],['ice','physical'],'crab', ['#61a3cf','#2c5775','#d1f5ff','#ffe44d'],'spikes', ['fortify','frostnova'],    'ปูยักษ์อาศัยอยู่ใต้ทะเลสาบน้ำแข็ง'),
  makeMonster(75, 'tundra','elite',   58,'ยักษ์น้ำแข็งโจทุน', 'Jotun Frost Giant',  'ice',      ['fire'],            ['ice'],        'golem',   ['#5a99c9','#27527a','#c7efff','#ffdd54'],'horns',  ['quake','frostnova','enrage'],'ยักษ์ดึกดำบรรพ์ผู้ถือค้อนธารน้ำแข็ง'),
  makeMonster(76, 'tundra','elite',   59,'ไวเวิร์นหิมะ',      'Cryo Wyvern',        'ice',      ['fire','lightning'],['ice'],        'drake',   ['#75c4eb','#2c6f99','#ffffff','#ff4d6d'],'wings',  ['frostnova','bite'],       'มังกรมีปีกแห่งยอดเขาที่พ่นลมหายใจแช่แข็ง'),
  makeMonster(77, 'tundra','miniboss',60,'วาลคิรีเหมันต์',    'Glacial Valkyrie',   'holy',     ['fire','dark'],     ['ice','holy'], 'angel',   ['#b3dcff','#467ab0','#fff099','#59f2ff'],'wings',  ['holysmite','frostnova','regen'],'มินิบอสนักรบหญิงมีปีกผู้พิทักษ์ยอดเขา'),
  makeMonster(78, 'tundra','boss',    62,'จักรพรรดิเหมันต์บอเรียส','Emperor Boreas',  'ice',      ['fire'],            ['ice','holy'], 'dragon',  ['#5cc8ff','#1b4f82','#e8fcff','#ffe859'],'crown',  ['frostnova','quake','enrage'],'บอสใหญ่แห่งยอดเขาเหมันต์ ราชันย์พายุน้ำแข็ง!'),

  // ── ZONE 6: OBSIDIAN CALDERA (Lv.61–78) — #079 to #093 (15 monsters) ─────
  makeMonster(79, 'volcano','normal', 61,'สไลม์แมกม่าเดือด',  'Magma Slime',        'fire',     ['ice'],             ['fire'],       'slime',   ['#f05c26','#8c240c','#ffe066','#ffffff'],'flame',  ['firebreath'],             'สไลม์หินหนืดร้อนระอุที่ละลายรองเท้าได้'),
  makeMonster(80, 'volcano','normal', 62,'ซาลาแมนเดอร์ไฟ',    'Flame Salamander',   'fire',     ['ice'],             ['fire'],       'drake',   ['#e64c22','#7d1d0c','#ffbd42','#fff259'],'flame',  ['firebreath','bite'],      'กิ้งก่าเพลิงที่ว่ายน้ำในธารลาวาได้สบาย'),
  makeMonster(81, 'volcano','normal', 63,'อิมพ์ปล่องภูเขาไฟ', 'Caldera Imp',        'fire',     ['ice','holy'],      ['fire'],       'demon',   ['#c93628','#631712','#ff8a3d','#ffe847'],'horns',  ['firebreath','shadowbolt'],'ปีศาจน้อยจอมซนที่ขว้างลูกไฟใส่ผู้เดินทาง'),
  makeMonster(82, 'volcano','normal', 64,'สุนัขนรกสามหัว',    'Hellhound',          'fire',     ['ice','holy'],      ['fire','dark'],'wolf',    ['#542121','#260d0d','#ff5c24','#ffea3b'],'flame',  ['bite','firebreath'],      'หมาล่านรกขนเพลิงผู้เฝ้าสะพานออบซิเดียน'),
  makeMonster(83, 'volcano','normal', 65,'โกเล็มหินลาวา',     'Lava Golem',         'fire',     ['ice'],             ['fire','physical'],'golem',['#4a3735','#211716','#ff6624','#ffdf47'],'flame', ['quake','fortify'],        'ยักษ์ศิลาภูเขาไฟที่มีลาวาไหลเวียนในตัว'),
  makeMonster(84, 'volcano','normal', 66,'แมงป่องออบซิเดียน', 'Obsidian Stinger',   'poison',   ['ice'],             ['fire','poison'],'insect',['#332d36','#17141a','#ff4f2e','#a8ff3b'],'spikes', ['venom','firebreath'],     'แมงป่องเกราะกระจกภูเขาไฟ'),
  makeMonster(85, 'volcano','normal', 67,'วิญญาณขี้เถ้า',     'Ash Wraith',         'dark',     ['holy','ice'],      ['fire'],       'wisp',    ['#5e5352','#292323','#ff7c3b','#ff2e2e'],'aura',   ['shadowbolt','drain'],     'ดวงวิญญาณผู้ถูกไฟภูเขาไฟกลืนกิน'),
  makeMonster(86, 'volcano','normal', 68,'อัศวินเพลิงทมิฬ',   'Cinder Knight',      'fire',     ['ice'],             ['fire'],       'knight',  ['#592522','#240e0d','#ff7b29','#ffe64d'],'blade',  ['firebreath','enrage'],    'อัศวินเกราะดำผู้ถือดาบหลอมเหลว'),
  makeMonster(87, 'volcano','normal', 69,'จอมเวทย์เพลิงโลกันตร์','Inferno Warlock', 'fire',     ['ice','holy'],      ['fire'],       'mage',    ['#8a201b','#3b0c0a','#ffaa33','#fff254'],'staff',  ['meteor','firebreath'],    'พ่อมดผู้บูชาเปลวเพลิงแห่งหายนะ'),
  makeMonster(88, 'volcano','normal', 70,'หนอนลาวายักษ์',     'Molten Leviathan',   'fire',     ['ice'],             ['fire'],       'worm',    ['#d9421e','#6b1b0a','#ffcf4d','#ffffff'],'flame',  ['quake','firebreath'],     'หนอนยักษ์ที่โผล่ขึ้นมาจากบ่อลาวา'),
  makeMonster(89, 'volcano','normal', 71,'ปีศาจกระทิงเพลิง',  'Infernal Minotaur',  'fire',     ['ice','holy'],      ['fire'],       'demon',   ['#7a271c','#38100b','#ff9138','#ffea47'],'horns',  ['quake','enrage'],         'นักรบหัวกระทิงขวานเพลิงทรงพลัง'),
  makeMonster(90, 'volcano','elite',  73,'ไททันออบซิเดียน',   'Obsidian Titan',     'fire',     ['ice'],             ['fire','physical'],'golem',['#2b252e','#120f14','#ff5724','#ffe042'],'aura', ['quake','meteor','fortify'],'ยักษ์ออบซิเดียนผู้เฝ้าปากปล่องภูเขาไฟ'),
  makeMonster(91, 'volcano','elite',  74,'ปีศาจบาลร็อก',      'Flame Balrog',       'fire',     ['ice','holy'],      ['fire','dark'],'demon',   ['#6e1b18','#2e0a09','#ff8324','#ffea47'],'wings',  ['meteor','enrage'],        'จอมปีศาจเพลิงปีกยักษ์ถือแส้ไฟ'),
  makeMonster(92, 'volcano','miniboss',76,'ฟีนิกซ์เพลิงนิรันดร์','Eternal Phoenix',  'fire',     ['ice'],             ['fire','holy'],'angel',   ['#ff6224','#a82012','#fff066','#ffffff'],'wings',  ['meteor','regen','firebreath'],'มินิบอสวิหคเพลิงอมตะที่เกิดใหม่จากเถ้าถ่าน'),
  makeMonster(93, 'volcano','boss',   78,'เทพมังกรเพลิงอิกนิส','Ignis Flame Dragon', 'fire',     ['ice'],             ['fire','physical'],'dragon',['#d4321c','#5e1008','#ffcf47','#ffffff'],'crown',['meteor','quake','enrage'],'บอสใหญ่แห่งปล่องภูเขาไฟ มังกรบรรพกาลแห่งอัคคี!'),

  // ── ZONE 7: ABYSSAL CITADEL (Lv.76–100) — #094 to #108 (15 monsters) ─────
  makeMonster(94, 'abyss','normal',   76,'เงามรณะอาบิส',      'Void Shade',         'dark',     ['holy'],            ['dark'],       'wisp',    ['#542882','#200d36','#d47dff','#ff3864'],'aura',   ['shadowbolt','drain'],     'เศษเสี้ยวความว่างเปล่าที่กัดกินแสงสว่าง'),
  makeMonster(95, 'abyss','normal',   78,'การ์กอยล์อาบิส',    'Abyssal Gargoyle',   'dark',     ['holy'],            ['dark','physical'],'demon',['#3b2b4d','#191124','#b05eff','#ff3b5c'],'wings', ['shadowbolt','fortify'],   'อสูรหินเฝ้าหอคอยปราสาทจอมมาร'),
  makeMonster(96, 'abyss','normal',   79,'ทหารโครงกระดูกหลวง','Citadel Boneguard',  'dark',     ['holy','fire'],     ['dark','poison'],'knight',['#b5a8c4','#4e425e','#a85eff','#ff3352'],'shield',['quake','shadowbolt'],     'ทหารองครักษ์อมตะแห่งโถงปราสาท'),
  makeMonster(97, 'abyss','normal',   80,'ซัคคิวบัสจันทรา',   'Abyssal Succubus',   'dark',     ['holy'],            ['dark'],       'demon',   ['#8a265c','#3b0d28','#ff70c8','#ffe84d'],'wings',  ['drain','shadowbolt'],     'ปีศาจสาวผู้ดูดพลังเวทย์และวิญญาณ'),
  makeMonster(98, 'abyss','normal',   81,'แมงมุมมิติมืด',     'Void Weaver',        'dark',     ['holy','fire'],     ['dark','poison'],'spider',['#361952','#150821','#c45eff','#ff2957'],'aura',  ['venom','shadowbolt'],     'แมงมุมที่ชักใยข้ามรอยแยกมิติ'),
  makeMonster(99, 'abyss','normal',   83,'นักเวทย์เนโครแมนเซอร์','Arch Necromancer', 'dark',     ['holy'],            ['dark'],       'mage',    ['#3d1c5e','#170826','#7dff8c','#ff3359'],'staff',  ['drain','cataclysm'],      'จอมเวทย์ศาสตร์มืดผู้ปลุกกองทัพคนตาย'),
  makeMonster(100,'abyss','normal',   84,'อัศวินรัตติกาล',    'Nightmare Lancer',   'dark',     ['holy','lightning'],['dark'],       'knight',  ['#2c2440','#120e1c','#c454ff','#ff3b3b'],'blade',  ['shadowbolt','enrage'],    'ขุนพลหอกดำแห่งกองทัพจอมมาร'),
  makeMonster(101,'abyss','normal',   86,'อสูรตาเดียวอาบิส',  'Beholder of Void',   'lightning',['holy','physical'], ['dark'],       'wisp',    ['#6e2c99','#2b0e40','#ff69b4','#ffea3b'],'aura',   ['shock','shadowbolt','frostnova'],'อสูรลอยฟ้าที่ยิงลำแสงหลายธาตุจากดวงตา'),
  makeMonster(102,'abyss','normal',   87,'เทวทูตตกสวรรค์',    'Fallen Seraph',      'dark',     ['holy'],            ['dark','holy'],'angel',   ['#3b2a4f','#160e21','#e6a8ff','#ff3b5c'],'wings',  ['cataclysm','holysmite'],  'ทูตสวรรค์ที่ถูกความมืดครอบงำปีก'),
  makeMonster(103,'abyss','normal',   89,'มังกรโครงกระดูก',   'Bone Dracolich',     'dark',     ['holy','fire'],     ['dark','ice'], 'dragon',  ['#c9c2d6','#5b546b','#8f47ff','#59ff88'],'wings',  ['frostnova','cataclysm'],  'ซากมังกรโบราณที่ถูกชุบชีวิตด้วยอาคมมืด'),
  makeMonster(104,'abyss','elite',    91,'จอมเวทย์ลิชอมตะ',   'Eternal Archlich',   'dark',     ['holy'],            ['dark','ice'], 'mage',    ['#4a1f73','#1a092b','#59ffe6','#ff2b59'],'crown',  ['cataclysm','drain','frostnova'],'ราชาแห่งความตายผู้ทรงพลังเวทย์ไร้ขีดจำกัด'),
  makeMonster(105,'abyss','elite',    93,'มังกรความมืดนิรันดร์','Abyssal Dreadwyrm', 'dark',     ['holy'],            ['dark','fire'],'dragon',  ['#2b1640','#10071a','#d94cff','#ff3b3b'],'wings',  ['cataclysm','meteor'],     'มังกรแห่งห้วงอเวจีผู้เฝ้าบัลลังก์จอมมาร'),
  makeMonster(106,'abyss','miniboss', 95,'อัศวินมรณะดราโกนิส','Deathlord Draconis', 'dark',     ['holy'],            ['dark'],       'knight',  ['#38162d','#170812','#ff4769','#ffea47'],'aura',   ['cataclysm','enrage','drain'],'มินิบอสแม่ทัพสูงสุดของปราสาทจอมมารอาบิส'),
  makeMonster(107,'abyss','boss',     98,'จอมมารมาลาคอร์',    'Demon Lord Malakor', 'dark',     ['holy'],            ['dark','fire'],'demon',   ['#471238','#170514','#ff426b','#ffea47'],'crown',  ['cataclysm','meteor','enrage','drain'],'บอสใหญ่แห่งเนื้อเรื่อง จอมมารผู้หมายกลืนกินวาโลเรีย!'),
  makeMonster(108,'abyss','boss',    100,'เทพมังกรนิรันดร์ โครนอส','Chronos-Eterna', 'holy',     ['dark','lightning'],['fire','ice'], 'dragon',  ['#e3c059','#3a246b','#70f5ff','#ffffff'],'halo',   ['cataclysm','meteor','frostnova','regen'],'บอสลับสูงสุด Lv.100 เทพมังกรผู้ควบคุมกาลเวลาและทุกสรรพสิ่ง!')
];

export const MONSTERS = Object.fromEntries(LIST.map((m) => [m.id, m]));
export const MONSTER_LIST = LIST;
export const TOTAL_MONSTERS = LIST.length; // 108

export function getMonstersByZone(zoneId) {
  return LIST.filter((m) => m.zone === zoneId);
}
