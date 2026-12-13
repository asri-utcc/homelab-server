// Valoria Online — Game State v2 (Base/Job Lv, 6 RO Stats, Auto-Bot, Mercenaries, Pet, Cloud Save & Migration)

import { CLASSES, MERCENARIES, getGuildRank } from '../data/classes.js';
import {
  ITEMS, EQUIP_SLOTS, EQUIP_SETS, CRAFT_RECIPES,
  createItemInstance, getEquipEffectiveStats, getEnhanceCost, getEnhanceRate
} from '../data/items.js';
import { MONSTERS } from '../data/monsters.js';
import { MAPS, MAP_W, MAP_H, ZONE_MAP, TILE_SIZE, isTileWalkable } from '../data/maps.js';
import { STORY_QUESTS, CONTRACT_TEMPLATES, CODEX_MILESTONES } from '../data/quests.js';

const LOCAL_SAVE_PREFIX = 'valoria_rpg_slot_';

export function expForLevel(lv) {
  return Math.round(70 * Math.pow(lv, 1.52) + lv * 35);
}

export function expForJobLevel(jlv) {
  return Math.round(52 * Math.pow(jlv, 1.46) + jlv * 26);
}

export function defaultBotConfig() {
  return {
    enabled: false,
    preset: 'balanced', // 'quest' | 'balanced' | 'safe' | 'boss'
    mode: 'nearest',    // 'nearest' | 'quest' | 'leash' | 'boss'
    avoidBosses: false,
    leashRadius: 360,
    autoDodge: true,
    autoKite: true,
    smartSkills: true,
    useSkills: [true, true, true, true, true, true, true],
    useUltimate: true,
    autoHpPct: 55,
    autoMpPct: 35,
    autoSitPct: 42,
    autoFlyWingPct: 16,
    autoLootPet: true
  };
}

export function createNewGameState(playerName, classId) {
  const cls = CLASSES[classId] || CLASSES.swordsman;
  const starterWeaponMap = {
    swordsman: 'wp_iron_sword',
    mage: 'wp_oak_staff',
    ranger: 'wp_short_bow',
    assassin: 'wp_steel_dagger',
    cleric: 'wp_oak_staff',
    spellblade: 'wp_iron_sword'
  };

  const eq = {
    weapon:    createItemInstance(starterWeaponMap[cls.id] || 'wp_iron_sword', { bonusAffixRoll: false }),
    offhand:   cls.id === 'mage' || cls.id === 'cleric'
      ? createItemInstance('oh_spell_tome', { bonusAffixRoll: false })
      : createItemInstance('oh_wood_shield', { bonusAffixRoll: false }),
    helmet:    createItemInstance('hm_leather', { bonusAffixRoll: false }),
    armor:     createItemInstance('ar_cloth', { bonusAffixRoll: false }),
    boots:     createItemInstance('bt_leather', { bonusAffixRoll: false }),
    accessory: null
  };

  const skillLevels = {};
  for (const sk of cls.skills) {
    skillLevels[sk.id] = sk.unlockLv <= 1 ? 1 : 0;
  }

  const state = {
    version: 2,
    createdAt: Date.now(),
    playtimeSec: 0,
    hero: {
      name: (playerName || 'Arthur').trim().slice(0, 20),
      classId: cls.id,
      tier2Id: null,
      tier3Unlocked: false,
      lv: 1,
      exp: 0,
      jobLv: 1,
      jobExp: 0,
      gold: 350,
      guildRep: 0,
      statPoints: 5,
      skillPoints: 2,
      alloc: { str: 0, agi: 0, vit: 0, int: 0, dex: 0, luk: 0 },
      skillLevels,
      hp: 180,
      mp: 80,
      ult: 35,
      innBuffSec: 0,
      skillPage: 0
    },
    world: {
      zoneId: 'town',
      x: MAPS.town.spawn.x * TILE_SIZE + TILE_SIZE / 2,
      y: MAPS.town.spawn.y * TILE_SIZE + TILE_SIZE / 2,
      discoveredZones: ['town', 'meadow'],
      openedChests: {},
      nodeCooldowns: {}
    },
    bot: defaultBotConfig(),
    mercenaries: {
      hired: ['merc_knight'],
      active: [],
      stance: 'assist' // 'aggressive' | 'assist' | 'follow'
    },
    pet: {
      name: 'Poring Sprite',
      enabled: true
    },
    equipment: eq,
    bag: {
      stack: {
        hp_pot_s: 12,
        mp_pot_s: 8,
        fly_wing: 10,
        return_scroll: 5,
        antidote: 3,
        stone_enh: 2,
        card_slime: 1
      },
      equips: []
    },
    codex: {},
    story: {
      chapterIndex: 0,
      progress: [0, 0],
      completedIds: []
    },
    contracts: {
      active: [],
      completedCount: 0,
      boardIds: ['ct_f1', 'ct_f2', 'ct_f3', 'ct_f4', 'ct_codex']
    },
    statsLog: {
      totalKills: 0,
      bossKills: 0,
      battlesWon: 0,
      goldEarned: 350
    },
    logs: [
      { ts: Date.now(), text: 'Welcome to Valoria Online! Press M for World Map or walk East to Emerald Meadow.' },
      { ts: Date.now(), text: 'Controls: WASD / Click to Move · Space Attack · 1-4 Skills · Shift Dash · F Auto-Bot · R Sit.' }
    ]
  };

  const derived = computeDerivedStats(state);
  state.hero.hp = derived.maxHp;
  state.hero.mp = derived.maxMp;
  return state;
}

export function migrateState(raw) {
  if (!raw || typeof raw !== 'object' || !raw.hero) return null;
  const s = raw;
  s.version = 2;
  if (!s.hero.alloc) s.hero.alloc = { str: 0, agi: 0, vit: 0, int: 0, dex: 0, luk: 0 };
  if (typeof s.hero.alloc.dex !== 'number') s.hero.alloc.dex = 0;
  if (typeof s.hero.jobLv !== 'number') s.hero.jobLv = Math.max(1, Math.min(70, s.hero.lv || 1));
  if (typeof s.hero.jobExp !== 'number') s.hero.jobExp = 0;
  if (typeof s.hero.innBuffSec !== 'number') {
    s.hero.innBuffSec = (s.hero.innBuffBattles || 0) > 0 ? 300 : 0;
  }
  if (!s.bot) s.bot = defaultBotConfig();
  else s.bot = { ...defaultBotConfig(), ...s.bot };
  if (!s.mercenaries) s.mercenaries = { hired: ['merc_knight'], active: [], stance: 'assist' };
  if (!s.mercenaries.stance) s.mercenaries.stance = 'assist';
  if (!s.pet) s.pet = { name: 'Poring Sprite', enabled: true };
  if (!s.bag) s.bag = { stack: {}, equips: [] };
  if (!s.bag.stack) s.bag.stack = {};
  if (s.bag.stack.fly_wing === undefined) s.bag.stack.fly_wing = 8;
  if (!s.world || !MAPS[s.world.zoneId]) {
    s.world = {
      zoneId: 'town',
      x: MAPS.town.spawn.x * TILE_SIZE + TILE_SIZE / 2,
      y: MAPS.town.spawn.y * TILE_SIZE + TILE_SIZE / 2,
      discoveredZones: ['town', 'meadow'],
      openedChests: {},
      nodeCooldowns: {}
    };
  } else {
    const mp = MAPS[s.world.zoneId];
    const gx = Math.floor((s.world.x || 0) / TILE_SIZE);
    const gy = Math.floor((s.world.y || 0) / TILE_SIZE);
    if (gx < 2 || gy < 2 || gx >= MAP_W - 2 || gy >= MAP_H - 2 || !isTileWalkable(mp.grid[gy][gx]) || (s.version || 0) < 4) {
      s.world.x = mp.spawn.x * TILE_SIZE + TILE_SIZE / 2;
      s.world.y = mp.spawn.y * TILE_SIZE + TILE_SIZE / 2;
    }
  }
  s.version = 5;
  if (typeof s.hero.skillPage !== 'number') s.hero.skillPage = 0;
  // Never leave player stranded on empty P2 skill page if <= 4 active skills unlocked
  const clsMig = CLASSES[s.hero.classId] || CLASSES.swordsman;
  const activeUnlockedCount = clsMig.skills.filter((sk) => sk.type === 'active' && (s.hero.skillLevels?.[sk.id] || 0) > 0).length;
  if (s.hero.skillPage > 0 && activeUnlockedCount <= 4) s.hero.skillPage = 0;
  if (!Array.isArray(s.logs)) s.logs = [];
  return s;
}

export function getActiveSetBonuses(state) {
  const equippedIds = new Set();
  for (const slot of EQUIP_SLOTS) {
    const inst = state.equipment?.[slot.id];
    if (inst?.itemId) equippedIds.add(inst.itemId);
  }
  const active = [];
  for (const set of EQUIP_SETS) {
    let count = 0;
    for (const id of set.items) if (equippedIds.has(id)) count++;
    if (count >= 2) active.push({ ...set, count });
  }
  return active;
}

export function getCodexCount(state) {
  return Object.values(state.codex || {}).filter((e) => (e.killed || 0) > 0).length;
}

export function computeDerivedStats(state) {
  const h = state.hero;
  const cls = CLASSES[h.classId] || CLASSES.swordsman;
  const lv = h.lv;
  const jlv = h.jobLv || 1;
  const alloc = h.alloc || {};

  const str = (cls.baseStats.str || 8) + (alloc.str || 0) + Math.floor((lv - 1) * (cls.id === 'swordsman' ? 1.5 : 0.8)) + Math.floor((jlv - 1) * 0.25);
  const agi = (cls.baseStats.agi || 8) + (alloc.agi || 0) + Math.floor((lv - 1) * (cls.id === 'ranger' || cls.id === 'assassin' ? 1.6 : 0.8)) + Math.floor((jlv - 1) * 0.25);
  const vit = (cls.baseStats.vit || 8) + (alloc.vit || 0) + Math.floor((lv - 1) * (cls.id === 'swordsman' || cls.id === 'cleric' ? 1.4 : 0.9)) + Math.floor((jlv - 1) * 0.20);
  const int = (cls.baseStats.int || 8) + (alloc.int || 0) + Math.floor((lv - 1) * (cls.id === 'mage' || cls.id === 'cleric' ? 1.6 : 0.8)) + Math.floor((jlv - 1) * 0.25);
  const dex = (cls.baseStats.dex || 10) + (alloc.dex || 0) + Math.floor((lv - 1) * (cls.id === 'ranger' || cls.id === 'mage' ? 1.4 : 0.9)) + Math.floor((jlv - 1) * 0.25);
  const luk = (cls.baseStats.luk || 8) + (alloc.luk || 0) + Math.floor((lv - 1) * 0.7);

  let maxHp = Math.round(115 + (lv - 1) * cls.growth.hp + vit * 12 + str * 3);
  let maxMp = Math.round(55 + (lv - 1) * cls.growth.mp + int * 6);
  let atk   = Math.round(15 + (lv - 1) * cls.growth.atk + str * 2.15 + dex * 0.85 + agi * 0.45);
  let matk  = Math.round(15 + (lv - 1) * cls.growth.matk + int * 2.35 + dex * 0.65);
  let def   = Math.round(6  + (lv - 1) * cls.growth.def + vit * 1.35 + str * 0.3);
  let mdef  = Math.round(6  + (lv - 1) * cls.growth.mdef + int * 0.95 + vit * 0.7);
  let spd   = Math.round(12 + (lv - 1) * cls.growth.spd + agi * 1.15 + dex * 0.45);
  let crit  = Math.round(7  + luk * 0.48 + agi * 0.22 + dex * 0.12);
  let evade = Math.round(5  + agi * 0.38 + luk * 0.22);
  let hit   = Math.round(85 + dex * 1.2 + lv * 0.6);
  let lifesteal = 0;
  let counterChance = 0;
  let mpRegen = 0.045;
  let goldPct = 0;
  let expPct = 0;
  let ultGain = 0;

  for (const slot of EQUIP_SLOTS) {
    const inst = state.equipment[slot.id];
    if (!inst) continue;
    const st = getEquipEffectiveStats(inst);
    maxHp += st.hp || 0;
    maxMp += st.mp || 0;
    atk   += st.atk || 0;
    matk  += st.matk || 0;
    def   += st.def || 0;
    mdef  += st.mdef || 0;
    spd   += st.spd || 0;
    crit  += st.crit || 0;
    evade += st.evade || 0;
    lifesteal += (st.lifesteal || 0) / 100;
    goldPct   += (st.goldPct || 0) / 100;
    expPct    += (st.expPct || 0) / 100;
  }

  // Equipment Set Bonuses (2-pc & 3-pc)
  const activeSets = getActiveSetBonuses(state);
  const addFlat = (obj) => {
    if (!obj) return;
    maxHp += obj.hp || 0; maxMp += obj.mp || 0;
    atk += obj.atk || 0; matk += obj.matk || 0;
    def += obj.def || 0; mdef += obj.mdef || 0;
    spd += obj.spd || 0; crit += obj.crit || 0; evade += obj.evade || 0;
    lifesteal += (obj.lifesteal || 0) / 100;
    goldPct += (obj.goldPct || 0) / 100;
    expPct += (obj.expPct || 0) / 100;
  };
  for (const s of activeSets) {
    if (s.count >= 2) addFlat(s.bonus2);
    if (s.count >= 3) addFlat(s.bonus3);
  }

  const killedUnique = getCodexCount(state);
  for (const ms of CODEX_MILESTONES) {
    if (killedUnique >= ms.count) {
      maxHp += ms.stats.hp || 0;
      atk   += ms.stats.atk || 0;
      matk  += ms.stats.matk || 0;
      crit  += ms.stats.crit || 0;
      goldPct += (ms.stats.goldPct || 0) / 100;
    }
  }

  const pct = { hp: 0, mp: 0, atk: 0, matk: 0, def: 0, mdef: 0, spd: 0 };
  const applyBonusObj = (b, mult = 1) => {
    if (!b) return;
    if (b.allPct) for (const k of Object.keys(pct)) pct[k] += b.allPct * mult;
    if (b.hpPct)   pct.hp += b.hpPct * mult;
    if (b.mpPct)   pct.mp += b.mpPct * mult;
    if (b.atkPct)  pct.atk += b.atkPct * mult;
    if (b.matkPct) pct.matk += b.matkPct * mult;
    if (b.defPct)  pct.def += b.defPct * mult;
    if (b.mdefPct) pct.mdef += b.mdefPct * mult;
    if (b.spdPct)  pct.spd += b.spdPct * mult;
    if (b.critFlat)  crit += b.critFlat * mult;
    if (b.evadeFlat) evade += b.evadeFlat * mult;
    if (b.lifesteal) lifesteal += b.lifesteal * mult;
    if (b.counterChance) counterChance += b.counterChance * mult;
    if (b.mpRegen)   mpRegen += b.mpRegen * mult;
    if (b.goldPct)   goldPct += b.goldPct * mult;
    if (b.expPct)    expPct += b.expPct * mult;
    if (b.ultGain)   ultGain += b.ultGain * mult;
  };

  for (const sk of cls.skills) {
    if (sk.type === 'passive') {
      const skLv = h.skillLevels[sk.id] || 0;
      if (skLv > 0) applyBonusObj(sk.effect, skLv);
    }
  }
  if (h.tier2Id) {
    const t2 = cls.advancements.tier2.find((x) => x.id === h.tier2Id);
    if (t2) applyBonusObj(t2.bonuses, 1);
  }
  if (h.tier3Unlocked) {
    applyBonusObj(cls.advancements.tier3.bonuses, 1);
  }

  const gRank = getGuildRank(h.guildRep || 0);
  goldPct += gRank.bonusGold;
  expPct  += gRank.bonusExp;

  if ((h.innBuffSec || 0) > 0) {
    pct.hp += 0.12; pct.atk += 0.12; pct.matk += 0.12;
  }

  maxHp = Math.round(maxHp * (1 + pct.hp));
  maxMp = Math.round(maxMp * (1 + pct.mp));
  atk   = Math.round(atk * (1 + pct.atk));
  matk  = Math.round(matk * (1 + pct.matk));
  def   = Math.round(def * (1 + pct.def));
  mdef  = Math.round(mdef * (1 + pct.mdef));
  spd   = Math.round(spd * (1 + pct.spd));
  crit  = Math.min(88, Math.round(crit));
  evade = Math.min(64, Math.round(evade));

  // Classic Ragnarok ASPD (140 - 193) and Move Speed (px/sec)
  const aspd = Math.min(193, Math.round(146 + Math.min(47, spd * 0.36)));
  const moveSpeed = Math.min(285, Math.round(168 + Math.min(95, agi * 1.05 + spd * 0.42)));
  const cdReduction = Math.min(0.42, dex * 0.0045 + spd * 0.0012);

  return {
    str, agi, vit, int, dex, luk,
    maxHp, maxMp, atk, matk, def, mdef, spd, aspd, moveSpeed, cdReduction, hit, crit, evade,
    lifesteal, counterChance, mpRegen, goldPct, expPct, ultGain,
    activeSets,
    tierLevel: h.tier3Unlocked ? 2 : h.tier2Id ? 1 : 0,
    guildRank: gRank,
    jobTitle: h.tier3Unlocked
      ? cls.advancements.tier3.name
      : h.tier2Id
        ? (cls.advancements.tier2.find((x) => x.id === h.tier2Id)?.name || cls.name)
        : cls.name
  };
}

export function addLog(state, text) {
  state.logs.unshift({ ts: Date.now(), text });
  if (state.logs.length > 60) state.logs.length = 60;
}

export function addItemToBag(state, itemId, qty = 1, equipOpts = {}) {
  const base = ITEMS[itemId];
  if (!base) return null;
  if (base.type === 'equip') {
    const added = [];
    for (let i = 0; i < qty; i++) {
      const inst = createItemInstance(itemId, equipOpts);
      state.bag.equips.push(inst);
      added.push(inst);
    }
    return added;
  } else {
    state.bag.stack[itemId] = (state.bag.stack[itemId] || 0) + qty;
    return { itemId, qty };
  }
}

export function removeStackItem(state, itemId, qty = 1) {
  const cur = state.bag.stack[itemId] || 0;
  if (cur < qty) return false;
  state.bag.stack[itemId] = cur - qty;
  if (state.bag.stack[itemId] <= 0) delete state.bag.stack[itemId];
  return true;
}

export function awardExpAndLevelUp(state, rawExp, rawJobExp = null) {
  const derived = computeDerivedStats(state);
  const gained = Math.max(1, Math.round(rawExp * (1 + derived.expPct)));
  const gainedJob = Math.max(1, Math.round((rawJobExp !== null ? rawJobExp : rawExp * 0.78) * (1 + derived.expPct)));
  state.hero.exp += gained;
  state.hero.jobExp = (state.hero.jobExp || 0) + gainedJob;

  let leveled = 0;
  while (state.hero.lv < 100 && state.hero.exp >= expForLevel(state.hero.lv)) {
    state.hero.exp -= expForLevel(state.hero.lv);
    state.hero.lv += 1;
    state.hero.statPoints += 4;
    leveled += 1;
    const nextDer = computeDerivedStats(state);
    state.hero.hp = nextDer.maxHp;
    state.hero.mp = nextDer.maxMp;
  }

  let jobLeveled = 0;
  state.hero.jobLv = state.hero.jobLv || 1;
  while (state.hero.jobLv < 70 && state.hero.jobExp >= expForJobLevel(state.hero.jobLv)) {
    state.hero.jobExp -= expForJobLevel(state.hero.jobLv);
    state.hero.jobLv += 1;
    state.hero.skillPoints += 1;
    jobLeveled += 1;
  }

  if (leveled > 0) {
    addLog(state, `Base Level Up! Reached Lv.${state.hero.lv} (+${leveled * 4} Stat Points).`);
  }
  if (jobLeveled > 0) {
    addLog(state, `Job Level Up! Reached Job Lv.${state.hero.jobLv} (+${jobLeveled} Skill Point).`);
  }
  return { gained, gainedJob, leveled, jobLeveled };
}

export function toggleMercenary(state, mercId) {
  const m = MERCENARIES.find((x) => x.id === mercId);
  if (!m) return { ok: false, msg: 'Mercenary not found.' };
  if (!state.mercenaries) state.mercenaries = { hired: ['merc_knight'], active: [], stance: 'assist' };
  const hired = state.mercenaries.hired;
  const active = state.mercenaries.active;

  if (!hired.includes(mercId)) {
    if (state.hero.lv < m.unlockLv) {
      return { ok: false, msg: `Requires Base Lv.${m.unlockLv} to recruit ${m.name}.` };
    }
    if (state.hero.gold < m.hireCost) {
      return { ok: false, msg: `Need ${m.hireCost.toLocaleString()} Silver to recruit ${m.name}.` };
    }
    state.hero.gold -= m.hireCost;
    hired.push(mercId);
    if (!active.includes(mercId)) active.push(mercId);
    addLog(state, `Recruited mercenary ${m.name} (${m.role}) to your party!`);
    return { ok: true, hiredNow: true, msg: `Recruited ${m.name} (${m.role})!` };
  }

  const idx = active.indexOf(mercId);
  if (idx >= 0) {
    active.splice(idx, 1);
    return { ok: true, activeNow: false, msg: `${m.name} dismissed to Reserve.` };
  } else {
    active.push(mercId);
    return { ok: true, activeNow: true, msg: `Deployed ${m.name} (${m.role}) to fight beside you!` };
  }
}

export function autoAllocateRecommendedStats(state) {
  const h = state.hero;
  const pts = h.statPoints || 0;
  if (pts <= 0) return 0;
  const weights = {
    swordsman:  [['str', 4], ['vit', 3], ['dex', 2], ['agi', 1]],
    mage:       [['int', 5], ['dex', 3], ['vit', 1], ['luk', 1]],
    ranger:     [['dex', 4], ['agi', 3], ['luk', 2], ['vit', 1]],
    assassin:   [['agi', 4], ['str', 3], ['luk', 2], ['vit', 1]],
    cleric:     [['int', 4], ['vit', 3], ['dex', 2], ['luk', 1]],
    spellblade: [['str', 3], ['int', 3], ['agi', 2], ['vit', 2]]
  }[h.classId] || [['str', 4], ['vit', 3], ['dex', 2], ['agi', 1]];
  const totalW = weights.reduce((a, [, w]) => a + w, 0);
  let rem = pts;
  for (let i = 0; i < weights.length && rem > 0; i++) {
    const [stat, w] = weights[i];
    const add = i === weights.length - 1 ? rem : Math.min(rem, Math.floor((pts * w) / totalW));
    if (add > 0) {
      h.alloc[stat] = (h.alloc[stat] || 0) + add;
      rem -= add;
    }
  }
  if (rem > 0) {
    h.alloc[weights[0][0]] = (h.alloc[weights[0][0]] || 0) + rem;
  }
  h.statPoints = 0;
  const d = computeDerivedStats(state);
  h.hp = Math.min(d.maxHp, h.hp + Math.round(d.maxHp * 0.15));
  h.mp = Math.min(d.maxMp, h.mp + Math.round(d.maxMp * 0.15));
  return pts;
}

export function autoAllocateRecommendedSkills(state) {
  const h = state.hero;
  const cls = CLASSES[h.classId] || CLASSES.swordsman;
  let spent = 0;
  // Pass 1: Unlock every eligible active & passive skill to Lv.1 first
  for (const sk of cls.skills) {
    if (h.skillPoints <= 0) break;
    const cur = h.skillLevels[sk.id] || 0;
    if (cur === 0 && h.lv >= sk.unlockLv) {
      h.skillLevels[sk.id] = 1;
      h.skillPoints -= 1;
      spent += 1;
    }
  }
  // Pass 2: Level up unlocked skills evenly up to Lv.5
  let progressed = true;
  while (h.skillPoints > 0 && progressed) {
    progressed = false;
    for (const sk of cls.skills) {
      if (h.skillPoints <= 0) break;
      const cur = h.skillLevels[sk.id] || 0;
      if (cur > 0 && cur < 5 && h.lv >= sk.unlockLv) {
        h.skillLevels[sk.id] = cur + 1;
        h.skillPoints -= 1;
        spent += 1;
        progressed = true;
      }
    }
  }
  return spent;
}

export function equipItem(state, uid) {
  const idx = state.bag.equips.findIndex((e) => e.uid === uid);
  if (idx < 0) return { ok: false, msg: 'Item not found in bag.' };
  const inst = state.bag.equips[idx];
  const base = ITEMS[inst.itemId];
  if (!base) return { ok: false, msg: 'Invalid equipment data.' };
  if (state.hero.lv < (base.lv || 1)) {
    return { ok: false, msg: `Requires Base Lv.${base.lv} to equip ${base.name}.` };
  }
  const prev = state.equipment[base.slot];
  state.bag.equips.splice(idx, 1);
  if (prev) state.bag.equips.push(prev);
  state.equipment[base.slot] = inst;
  const d = computeDerivedStats(state);
  state.hero.hp = Math.min(state.hero.hp, d.maxHp);
  state.hero.mp = Math.min(state.hero.mp, d.maxMp);
  return { ok: true, msg: `Equipped ${base.name}${inst.enhance ? ` +${inst.enhance}` : ''}.` };
}

export function unequipSlot(state, slotId) {
  const prev = state.equipment[slotId];
  if (!prev) return false;
  state.bag.equips.push(prev);
  state.equipment[slotId] = null;
  const d = computeDerivedStats(state);
  state.hero.hp = Math.min(state.hero.hp, d.maxHp);
  state.hero.mp = Math.min(state.hero.mp, d.maxMp);
  return true;
}

export function scoreEquipForClass(inst, classId) {
  const st = getEquipEffectiveStats(inst);
  const isMage = classId === 'mage' || classId === 'cleric';
  const isHybrid = classId === 'spellblade';
  const atkW = isMage ? 0.25 : isHybrid ? 1.6 : 2.2;
  const matkW = isMage ? 2.4 : isHybrid ? 1.6 : 0.25;
  return (st.atk || 0) * atkW + (st.matk || 0) * matkW + (st.def || 0) * 1.2 + (st.mdef || 0) * 1.0 +
    (st.hp || 0) * 0.22 + (st.mp || 0) * 0.25 + (st.spd || 0) * 1.4 + (st.crit || 0) * 2.5 + (st.lifesteal || 0) * 3.0;
}

export function autoEquipBest(state) {
  let changes = 0;
  for (const slot of EQUIP_SLOTS) {
    const candidates = state.bag.equips.filter((inst) => {
      const b = ITEMS[inst.itemId];
      return b && b.slot === slot.id && state.hero.lv >= (b.lv || 1);
    });
    if (!candidates.length) continue;
    const cur = state.equipment[slot.id];
    let best = cur;
    let bestScore = cur ? scoreEquipForClass(cur, state.hero.classId) : -1;
    for (const c of candidates) {
      const sc = scoreEquipForClass(c, state.hero.classId);
      if (sc > bestScore) { bestScore = sc; best = c; }
    }
    if (best && best !== cur) {
      equipItem(state, best.uid);
      changes++;
    }
  }
  return changes;
}

export function enhanceEquipment(state, uid, useBlessed = false) {
  let target = null;
  for (const slot of EQUIP_SLOTS) {
    if (state.equipment[slot.id]?.uid === uid) target = state.equipment[slot.id];
  }
  if (!target) target = state.bag.equips.find((e) => e.uid === uid);
  if (!target) return { ok: false, msg: 'Equipment not found.' };
  if ((target.enhance || 0) >= 15) return { ok: false, msg: 'Already at max refine (+15)!' };

  const cost = getEnhanceCost(target);
  if (state.hero.gold < cost.gold) return { ok: false, msg: `Not enough Silver (need ${cost.gold.toLocaleString()}).` };
  const stoneId = useBlessed ? 'stone_bless' : 'stone_enh';
  if ((state.bag.stack[stoneId] || 0) < cost.stones) {
    return { ok: false, msg: `Requires ${ITEMS[stoneId].name} x${cost.stones}.` };
  }

  state.hero.gold -= cost.gold;
  removeStackItem(state, stoneId, cost.stones);

  const rate = getEnhanceRate(target.enhance || 0, useBlessed);
  const roll = Math.random() * 100;
  const base = ITEMS[target.itemId];
  if (roll <= rate) {
    target.enhance = (target.enhance || 0) + 1;
    addLog(state, `Refine Success! ${base.name} is now +${target.enhance}.`);
    return { ok: true, success: true, msg: `Refine Success! ${base.name} +${target.enhance}` };
  } else {
    let dropped = false;
    if (!useBlessed && (target.enhance || 0) >= 7) {
      target.enhance -= 1;
      dropped = true;
    }
    addLog(state, `Refine failed on ${base.name}.${dropped ? ` Downgraded to +${target.enhance}.` : ' Refine level safe.'}`);
    return { ok: true, success: false, msg: `Refine Failed!${dropped ? ` Downgraded to +${target.enhance}` : ' Level preserved.'}` };
  }
}

export function craftRecipe(state, recipeId) {
  const rec = CRAFT_RECIPES.find((r) => r.id === recipeId);
  if (!rec) return { ok: false, msg: 'Recipe not found.' };
  if (state.hero.gold < rec.gold) return { ok: false, msg: `Need ${rec.gold.toLocaleString()} Silver.` };
  for (const [mId, need] of Object.entries(rec.mats)) {
    if ((state.bag.stack[mId] || 0) < need) {
      return { ok: false, msg: `Missing material: ${ITEMS[mId]?.name || mId} x${need}.` };
    }
  }
  state.hero.gold -= rec.gold;
  for (const [mId, need] of Object.entries(rec.mats)) removeStackItem(state, mId, need);
  addItemToBag(state, rec.resultId, rec.qty, { bonusAffixRoll: true });
  const resItem = ITEMS[rec.resultId];
  addLog(state, `Forged ${resItem.name} x${rec.qty}!`);
  return { ok: true, msg: `Crafted ${resItem.name} x${rec.qty}!` };
}

export function socketCard(state, equipUid, cardId) {
  let target = null;
  for (const slot of EQUIP_SLOTS) {
    if (state.equipment[slot.id]?.uid === equipUid) target = state.equipment[slot.id];
  }
  if (!target) target = state.bag.equips.find((e) => e.uid === equipUid);
  if (!target) return { ok: false, msg: 'Equipment not found.' };
  const card = ITEMS[cardId];
  if (!card || card.type !== 'card') return { ok: false, msg: 'Invalid Monster Card.' };
  if ((state.bag.stack[cardId] || 0) <= 0) return { ok: false, msg: `You do not own ${card.name}.` };
  const prevCard = target.cardId;
  removeStackItem(state, cardId, 1);
  if (prevCard) addItemToBag(state, prevCard, 1);
  target.cardId = cardId;
  const base = ITEMS[target.itemId];
  addLog(state, `Socketed ${card.name} into ${base?.name || 'Equipment'}!`);
  return { ok: true, msg: `Socketed ${card.name} into ${base?.name || 'Equipment'}!` };
}

export function unsocketCard(state, equipUid) {
  let target = null;
  for (const slot of EQUIP_SLOTS) {
    if (state.equipment[slot.id]?.uid === equipUid) target = state.equipment[slot.id];
  }
  if (!target) target = state.bag.equips.find((e) => e.uid === equipUid);
  if (!target || !target.cardId) return { ok: false, msg: 'No card socketed.' };
  const old = ITEMS[target.cardId];
  addItemToBag(state, target.cardId, 1);
  target.cardId = null;
  return { ok: true, msg: `Removed ${old?.name || 'Card'} safely back to Bag.` };
}

export function switchClass(state, newClassId) {
  const cls = CLASSES[newClassId];
  if (!cls || state.hero.classId === newClassId) return { ok: false, msg: 'Already this class.' };
  const totalSkillPts = Math.max(2, (state.hero.jobLv || state.hero.lv) + 1);
  state.hero.classId = newClassId;
  state.hero.tier2Id = null;
  state.hero.tier3Unlocked = false;
  state.hero.skillLevels = {};
  let spent = 0;
  for (const sk of cls.skills) {
    if (sk.unlockLv <= 1) { state.hero.skillLevels[sk.id] = 1; spent += 1; }
    else state.hero.skillLevels[sk.id] = 0;
  }
  state.hero.skillPoints = Math.max(0, totalSkillPts - spent);
  const d = computeDerivedStats(state);
  state.hero.hp = d.maxHp;
  state.hero.mp = d.maxMp;
  addLog(state, `Changed Job to ${cls.name}! All Skill Points refunded.`);
  return { ok: true, msg: `Switched Job to ${cls.name}!` };
}

export function respecHero(state) {
  const cls = CLASSES[state.hero.classId];
  state.hero.alloc = { str: 0, agi: 0, vit: 0, int: 0, dex: 0, luk: 0 };
  state.hero.statPoints = 5 + (state.hero.lv - 1) * 4;
  state.hero.skillLevels = {};
  let spent = 0;
  for (const sk of cls.skills) {
    if (sk.unlockLv <= 1) { state.hero.skillLevels[sk.id] = 1; spent += 1; }
    else state.hero.skillLevels[sk.id] = 0;
  }
  state.hero.skillPoints = Math.max(0, (state.hero.jobLv || state.hero.lv) + 1 - spent);
  const d = computeDerivedStats(state);
  state.hero.hp = Math.min(state.hero.hp, d.maxHp);
  state.hero.mp = Math.min(state.hero.mp, d.maxMp);
  addLog(state, 'All Stat Points & Skill Points have been reset.');
}

export function recordMonsterDefeat(state, monster) {
  state.statsLog.totalKills += 1;
  state.statsLog.battlesWon += 1;
  if (monster.tier === 'boss') state.statsLog.bossKills += 1;
  if (!state.codex[monster.id]) state.codex[monster.id] = { seen: 0, killed: 0 };
  state.codex[monster.id].seen += 1;
  state.codex[monster.id].killed += 1;

  const storyQ = STORY_QUESTS[state.story.chapterIndex];
  if (storyQ && !state.story.completedIds.includes(storyQ.id)) {
    storyQ.objectives.forEach((obj, idx) => {
      const cur = state.story.progress[idx] || 0;
      if (cur >= obj.target) return;
      if (obj.type === 'kill_zone' && monster.zone === obj.zone) {
        state.story.progress[idx] = Math.min(obj.target, cur + 1);
      } else if (obj.type === 'kill_monster' && monster.id === obj.monsterId) {
        state.story.progress[idx] = Math.min(obj.target, cur + 1);
      }
    });
  }

  for (const ct of state.contracts.active) {
    const tpl = CONTRACT_TEMPLATES.find((t) => t.id === ct.templateId);
    if (!tpl || ct.claimed) continue;
    if (tpl.type === 'kill_zone' && monster.zone === tpl.zone) {
      ct.progress = Math.min(tpl.target, (ct.progress || 0) + 1);
    } else if (tpl.type === 'kill_monster' && monster.id === tpl.monsterId) {
      ct.progress = Math.min(tpl.target, (ct.progress || 0) + 1);
    }
  }
}

export function getContractProgress(state, ct) {
  const tpl = CONTRACT_TEMPLATES.find((t) => t.id === ct.templateId);
  if (!tpl) return { cur: 0, target: 1, done: false };
  let cur = ct.progress || 0;
  if (tpl.type === 'collect') cur = state.bag.stack[tpl.itemId] || 0;
  if (tpl.type === 'codex_count') cur = getCodexCount(state);
  return { cur: Math.min(cur, tpl.target), target: tpl.target, done: cur >= tpl.target };
}

export function acceptContract(state, templateId) {
  if (state.contracts.active.length >= 5) return { ok: false, msg: 'Maximum 5 active contracts allowed.' };
  if (state.contracts.active.some((c) => c.templateId === templateId)) return { ok: false, msg: 'Already accepted this contract.' };
  const tpl = CONTRACT_TEMPLATES.find((t) => t.id === templateId);
  if (!tpl) return { ok: false, msg: 'Contract not found.' };
  state.contracts.active.push({
    id: `act_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
    templateId,
    progress: 0,
    claimed: false
  });
  addLog(state, `Accepted contract: ${tpl.title}`);
  return { ok: true, msg: `Accepted "${tpl.title}"!` };
}

export function claimContract(state, activeId) {
  const idx = state.contracts.active.findIndex((c) => c.id === activeId);
  if (idx < 0) return { ok: false, msg: 'Contract not found.' };
  const ct = state.contracts.active[idx];
  const tpl = CONTRACT_TEMPLATES.find((t) => t.id === ct.templateId);
  const prog = getContractProgress(state, ct);
  if (!prog.done) return { ok: false, msg: 'Contract objectives not completed yet.' };

  if (tpl.type === 'collect') {
    removeStackItem(state, tpl.itemId, tpl.target);
  }
  state.contracts.active.splice(idx, 1);
  state.contracts.completedCount += 1;

  const rw = tpl.rewards;
  state.hero.gold += rw.gold;
  state.hero.guildRep += rw.rep;
  state.statsLog.goldEarned += rw.gold;
  const { gained } = awardExpAndLevelUp(state, rw.exp);
  if (rw.items) {
    for (const it of rw.items) addItemToBag(state, it.id, it.qty);
  }
  addLog(state, `Contract completed: ${tpl.title} (+${rw.gold} Silver, +${gained} EXP, +${rw.rep} Rep).`);
  return { ok: true, msg: `Claimed! +${rw.gold.toLocaleString()} Silver, +${gained} EXP, +${rw.rep} Rep` };
}

export function claimStoryQuest(state) {
  const storyQ = STORY_QUESTS[state.story.chapterIndex];
  if (!storyQ) return { ok: false, msg: 'All Story Chapters completed!' };
  const allDone = storyQ.objectives.every((obj, idx) => (state.story.progress[idx] || 0) >= obj.target);
  if (!allDone) return { ok: false, msg: 'Complete all objectives first.' };

  const rw = storyQ.rewards;
  state.hero.gold += rw.gold;
  state.hero.guildRep += rw.rep;
  state.statsLog.goldEarned += rw.gold;
  const { gained } = awardExpAndLevelUp(state, rw.exp);
  if (rw.items) {
    for (const it of rw.items) addItemToBag(state, it.id, it.qty);
  }
  state.story.completedIds.push(storyQ.id);
  state.story.chapterIndex += 1;
  const nextQ = STORY_QUESTS[state.story.chapterIndex];
  state.story.progress = nextQ ? nextQ.objectives.map(() => 0) : [];
  if (nextQ && !state.world.discoveredZones.includes(nextQ.zone)) {
    state.world.discoveredZones.push(nextQ.zone);
  }
  addLog(state, `Completed ${storyQ.title}! (+${rw.gold.toLocaleString()} Silver, +${gained} EXP)`);
  return { ok: true, msg: `Completed ${storyQ.title}!` };
}

export function refreshContractBoard(state) {
  const lv = state.hero.lv;
  const eligible = CONTRACT_TEMPLATES.filter((t) => {
    if (t.zone === 'all') return true;
    const z = ZONE_MAP[t.zone];
    return !z || lv + 12 >= z.minLv;
  });
  const pool = [...eligible];
  const picked = [];
  while (picked.length < 6 && pool.length > 0) {
    const i = Math.floor(Math.random() * pool.length);
    picked.push(pool.splice(i, 1)[0].id);
  }
  state.contracts.boardIds = picked;
}

// ============================================================================
// SAVE / LOAD MANAGER (LocalStorage + Cloud API ./api/saves)
// ============================================================================
export function makeSaveSummary(state) {
  const cls = CLASSES[state.hero.classId];
  const zone = ZONE_MAP[state.world.zoneId];
  return {
    name: state.hero.name,
    classId: state.hero.classId,
    className: cls?.name || state.hero.classId,
    lv: state.hero.lv,
    jobLv: state.hero.jobLv || 1,
    gold: state.hero.gold,
    zoneName: zone?.name || state.world.zoneId,
    codexCount: getCodexCount(state),
    playtimeSec: Math.floor(state.playtimeSec || 0),
    savedAt: new Date().toISOString()
  };
}

export async function saveToSlot(slot, state) {
  const summary = makeSaveSummary(state);
  const payload = { slot: String(slot), savedAt: summary.savedAt, summary, state };
  try {
    localStorage.setItem(`${LOCAL_SAVE_PREFIX}${slot}`, JSON.stringify(payload));
  } catch (e) {
    console.warn('localStorage save failed:', e);
  }
  let cloudOk = false;
  try {
    const resp = await fetch(`./api/saves/${encodeURIComponent(slot)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    cloudOk = resp.ok;
  } catch {
    cloudOk = false;
  }
  return { ok: true, cloudOk, summary };
}

export async function listAllSaves() {
  const out = {};
  for (const s of ['0', '1', '2', '3']) {
    try {
      const raw = localStorage.getItem(`${LOCAL_SAVE_PREFIX}${s}`);
      if (raw) {
        const parsed = JSON.parse(raw);
        out[s] = { slot: s, savedAt: parsed.savedAt, summary: parsed.summary, source: 'local' };
      } else {
        out[s] = null;
      }
    } catch {
      out[s] = null;
    }
  }
  try {
    const resp = await fetch('./api/saves', { cache: 'no-store' });
    if (resp.ok) {
      const data = await resp.json();
      if (data?.saves) {
        for (const s of ['0', '1', '2', '3']) {
          const remote = data.saves[s];
          if (remote && (!out[s] || (remote.savedAt || '') > (out[s].savedAt || ''))) {
            out[s] = { ...remote, source: 'cloud' };
          }
        }
      }
    }
  } catch {}
  return out;
}

export async function loadFromSlot(slot) {
  let localRec = null;
  try {
    const raw = localStorage.getItem(`${LOCAL_SAVE_PREFIX}${slot}`);
    if (raw) localRec = JSON.parse(raw);
  } catch {}

  let cloudRec = null;
  try {
    const resp = await fetch(`./api/saves/${encodeURIComponent(slot)}`, { cache: 'no-store' });
    if (resp.ok) cloudRec = await resp.json();
  } catch {}

  const chosen = (!localRec && cloudRec)
    ? cloudRec
    : (cloudRec && localRec && (cloudRec.savedAt || '') > (localRec.savedAt || ''))
      ? cloudRec
      : localRec;

  if (!chosen || !chosen.state) return null;
  return migrateState(chosen.state);
}

export async function deleteSlot(slot) {
  localStorage.removeItem(`${LOCAL_SAVE_PREFIX}${slot}`);
  try {
    await fetch(`./api/saves/${encodeURIComponent(slot)}`, { method: 'DELETE' });
  } catch {}
}
