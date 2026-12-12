// Valoria Chronicles — Tactical Turn-Based Battle Engine with Weakness Break, Limit Break, VFX & Auto-Battle

import { CLASSES, ELEMENTS, STATUS_INFO, getElementMultiplier } from '../data/classes.js';
import { ITEMS } from '../data/items.js';
import { THEME_COLORS, ZONE_MAP } from '../data/maps.js';
import {
  computeDerivedStats, addItemToBag, removeStackItem,
  awardExpAndLevelUp, recordMonsterDefeat, addLog
} from './state.js';
import { drawHero, drawMonster } from './sprites.js';
import { sfx } from './audio.js';

export class CombatEngine {
  constructor(callbacks) {
    this.cb = callbacks; // { getState, onUiSync, onBattleEnd }
    this.active = false;
    this.roamerUid = null;
    this.enemies = [];
    this.selectedIdx = 0;
    this.heroStatuses = {};
    this.heroShield = 0;
    this.heroGuarding = false;
    this.skillCooldowns = {};
    this.turn = 'player'; // 'player' | 'busy' | 'ended'
    this.autoBattle = false;
    this.speedMult = 1;
    this.battleLog = [];
    this.vfx = [];
    this.floats = [];
    this.shake = 0;
    this.heroAnim = { lunge: 0, hitFlash: 0 };
    this.result = null;
  }

  start(monsterTemplates, roamerUid) {
    const state = this.cb.getState();
    this.active = true;
    this.roamerUid = roamerUid;
    this.selectedIdx = 0;
    this.heroStatuses = {};
    this.heroShield = 0;
    this.heroGuarding = false;
    this.skillCooldowns = {};
    this.turn = 'player';
    this.result = null;
    this.vfx = [];
    this.floats = [];
    this.battleLog = [];
    this.heroAnim = { lunge: 0, hitFlash: 0 };

    this.enemies = monsterTemplates.map((m, idx) => {
      // Mark monster as seen in Bestiary immediately!
      if (!state.codex[m.id]) state.codex[m.id] = { seen: 0, killed: 0 };
      state.codex[m.id].seen += 1;

      const maxBreak = m.tier === 'boss' ? 5 : m.tier === 'miniboss' ? 4 : m.tier === 'elite' ? 3 : 2;
      return {
        idx,
        tpl: m,
        name: m.name,
        hp: m.stats.hp,
        maxHp: m.stats.hp,
        breakShield: maxBreak,
        maxBreak,
        brokenTurns: 0,
        statuses: {},
        lunge: 0,
        hitFlash: 0,
        alive: true
      };
    });

    const names = this.enemies.map((e) => `${e.name} (Lv.${e.tpl.lv})`).join(', ');
    this.pushLog(`⚔️ เผชิญหน้ากับ ${names}!`);
    sfx.slash();
    this.cb.onUiSync();

    if (this.autoBattle) {
      this.schedule(() => this.runAutoTurn(), 450);
    }
  }

  pushLog(msg) {
    this.battleLog.unshift(msg);
    if (this.battleLog.length > 18) this.battleLog.length = 18;
  }

  schedule(fn, ms) {
    setTimeout(() => {
      if (this.active) fn();
    }, Math.max(80, Math.round(ms / this.speedMult)));
  }

  selectEnemy(idx) {
    if (this.enemies[idx]?.alive) {
      this.selectedIdx = idx;
      sfx.click();
      this.cb.onUiSync();
    }
  }

  getFirstAliveEnemy() {
    if (this.enemies[this.selectedIdx]?.alive) return this.enemies[this.selectedIdx];
    const found = this.enemies.find((e) => e.alive);
    if (found) this.selectedIdx = found.idx;
    return found || null;
  }

  getHeroCombatStats() {
    const state = this.cb.getState();
    const d = computeDerivedStats(state);
    let atk = d.atk, matk = d.matk, def = d.def, mdef = d.mdef, spd = d.spd, crit = d.crit, evade = d.evade;
    if (this.heroStatuses.atkUp)   { atk = Math.round(atk * 1.30); matk = Math.round(matk * 1.30); }
    if (this.heroStatuses.defUp)   { def = Math.round(def * 1.35); mdef = Math.round(mdef * 1.35); }
    if (this.heroStatuses.defDown) { def = Math.round(def * 0.70); mdef = Math.round(mdef * 0.70); }
    if (this.heroStatuses.haste)   { spd = Math.round(spd * 1.35); crit += 12; }
    if (this.heroStatuses.evade)   { evade += 45; }
    return { ...d, atk, matk, def, mdef, spd, crit: Math.min(95, crit), evade: Math.min(82, evade) };
  }

  spawnVfx(x, y, color, count = 12) {
    for (let i = 0; i < count; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = 60 + Math.random() * 140;
      this.vfx.push({ x, y, vx: Math.cos(ang) * spd, vy: Math.sin(ang) * spd, color, life: 0.45, maxLife: 0.45, size: 3 + Math.random() * 4 });
    }
  }

  spawnFloat(x, y, text, color = '#ffffff', big = false) {
    this.floats.push({ x: x + (Math.random() - 0.5) * 26, y, text, color, big, life: 1.05, maxLife: 1.05 });
  }

  // Player Actions
  playerBasicAttack() {
    if (!this.active || this.turn !== 'player') return;
    const state = this.cb.getState();
    const cls = CLASSES[state.hero.classId];
    const target = this.getFirstAliveEnemy();
    if (!target) return;

    this.turn = 'busy';
    this.heroGuarding = false;
    this.heroAnim.lunge = 32;
    sfx.slash();

    const isMagicBasic = cls.id === 'mage' || cls.id === 'cleric';
    const elem = cls.id === 'cleric' ? 'holy' : cls.id === 'mage' ? 'fire' : 'physical';
    this.applyHeroHitToEnemy(target, {
      name: 'โจมตีปกติ',
      stat: isMagicBasic ? 'matk' : 'atk',
      power: 1.0,
      element: elem,
      hits: 1
    });

    // Basic attack restores 8% MP and +14% Ultimate gauge!
    const d = this.getHeroCombatStats();
    state.hero.mp = Math.min(d.maxMp, state.hero.mp + Math.round(d.maxMp * 0.08));
    state.hero.ult = Math.min(100, state.hero.ult + Math.round(14 * (1 + d.ultGain)));

    this.cb.onUiSync();
    this.schedule(() => this.afterPlayerAction(), 420);
  }

  playerGuard() {
    if (!this.active || this.turn !== 'player') return;
    const state = this.cb.getState();
    const d = this.getHeroCombatStats();
    this.turn = 'busy';
    this.heroGuarding = true;
    const mpGain = Math.round(d.maxMp * 0.18);
    state.hero.mp = Math.min(d.maxMp, state.hero.mp + mpGain);
    state.hero.ult = Math.min(100, state.hero.ult + 16);
    this.heroShield = Math.max(this.heroShield, Math.round(d.maxHp * 0.14));
    sfx.heal();
    this.pushLog(`🛡️ ตั้งรับ! ลดดาเมจครึ่งหนึ่ง, ได้โล่ +${Math.round(d.maxHp * 0.14)} และฟื้น MP +${mpGain}`);
    this.spawnFloat(210, 170, `GUARD +${mpGain} MP`, '#7cd8ff');
    this.cb.onUiSync();
    this.schedule(() => this.afterPlayerAction(), 380);
  }

  playerUseSkill(skillId) {
    if (!this.active || this.turn !== 'player') return;
    const state = this.cb.getState();
    const cls = CLASSES[state.hero.classId];
    const sk = cls.skills.find((s) => s.id === skillId && s.type === 'active');
    if (!sk) return;
    const skLv = state.hero.skillLevels[sk.id] || 0;
    if (skLv <= 0) return;
    if ((this.skillCooldowns[sk.id] || 0) > 0) return;

    const mpCost = state.hero.tier3Unlocked && cls.id === 'mage' ? Math.round(sk.mp * 0.8) : sk.mp;
    if (state.hero.mp < mpCost) {
      sfx.fail();
      return;
    }

    this.turn = 'busy';
    this.heroGuarding = false;
    state.hero.mp -= mpCost;
    if (sk.cd > 0) this.skillCooldowns[sk.id] = sk.cd + 1;
    const d = this.getHeroCombatStats();
    state.hero.ult = Math.min(100, state.hero.ult + Math.round(18 * (1 + d.ultGain)));

    const lvMult = 1 + (skLv - 1) * 0.16;
    const scaledSkill = { ...sk, power: (sk.power || 0) * lvMult };

    if (sk.target === 'self') {
      sfx.heal();
      this.applyHeroSelfSkill(scaledSkill, lvMult);
    } else {
      this.heroAnim.lunge = 38;
      if (sk.element === 'physical' || sk.element === 'poison') sfx.slash();
      else sfx.magic();
      const targets = sk.target === 'all' ? this.enemies.filter((e) => e.alive) : [this.getFirstAliveEnemy()].filter(Boolean);
      for (const t of targets) {
        this.applyHeroHitToEnemy(t, scaledSkill);
      }
      if (sk.healPct) {
        const healAmt = Math.round(d.maxHp * sk.healPct);
        state.hero.hp = Math.min(d.maxHp, state.hero.hp + healAmt);
        this.spawnFloat(200, 160, `+${healAmt} HP`, '#63e69e');
      }
    }

    this.cb.onUiSync();
    this.schedule(() => this.afterPlayerAction(), 480);
  }

  playerUseUltimate() {
    if (!this.active || this.turn !== 'player') return;
    const state = this.cb.getState();
    if (state.hero.ult < 100) return;
    const cls = CLASSES[state.hero.classId];
    const ult = cls.ultimate;

    this.turn = 'busy';
    this.heroGuarding = false;
    state.hero.ult = 0;
    this.heroAnim.lunge = 52;
    this.shake = 14;
    sfx.ultimate();

    this.pushLog(`🌟 ปลดปล่อยท่าไม้ตาย: ${ult.name}!`);
    this.spawnFloat(340, 90, `★ ${ult.name} ★`, '#ffe46b', true);

    const targets = ult.target === 'all' ? this.enemies.filter((e) => e.alive) : [this.getFirstAliveEnemy()].filter(Boolean);
    for (const t of targets) {
      this.applyHeroHitToEnemy(t, ult);
    }
    if (ult.healPct) {
      const d = this.getHeroCombatStats();
      const healAmt = Math.round(d.maxHp * ult.healPct);
      state.hero.hp = Math.min(d.maxHp, state.hero.hp + healAmt);
      this.spawnFloat(200, 150, `+${healAmt} HP`, '#63e69e', true);
    }
    if (ult.cleanse) {
      delete this.heroStatuses.burn; delete this.heroStatuses.poison; delete this.heroStatuses.bleed; delete this.heroStatuses.defDown;
    }

    this.cb.onUiSync();
    this.schedule(() => this.afterPlayerAction(), 640);
  }

  playerUseItem(itemId) {
    if (!this.active || this.turn !== 'player') return;
    const state = this.cb.getState();
    const item = ITEMS[itemId];
    if (!item || item.type !== 'consumable' || item.fieldOnly) return;
    if (!removeStackItem(state, itemId, 1)) return;

    this.turn = 'busy';
    this.heroGuarding = false;
    const d = this.getHeroCombatStats();
    const eff = item.effect || {};
    sfx.heal();

    if (eff.healHp) {
      state.hero.hp = Math.min(d.maxHp, state.hero.hp + eff.healHp);
      this.spawnFloat(200, 165, `+${eff.healHp} HP`, '#63e69e');
    }
    if (eff.healHpPct) {
      const amt = Math.round(d.maxHp * eff.healHpPct);
      state.hero.hp = Math.min(d.maxHp, state.hero.hp + amt);
      this.spawnFloat(200, 165, `+${amt} HP`, '#63e69e');
    }
    if (eff.healMp) {
      state.hero.mp = Math.min(d.maxMp, state.hero.mp + eff.healMp);
      this.spawnFloat(200, 190, `+${eff.healMp} MP`, '#6bb8ff');
    }
    if (eff.healMpPct) {
      const amt = Math.round(d.maxMp * eff.healMpPct);
      state.hero.mp = Math.min(d.maxMp, state.hero.mp + amt);
      this.spawnFloat(200, 190, `+${amt} MP`, '#6bb8ff');
    }
    if (eff.cleanse) {
      delete this.heroStatuses.burn; delete this.heroStatuses.poison; delete this.heroStatuses.bleed; delete this.heroStatuses.defDown;
    }
    if (eff.status) {
      this.heroStatuses[eff.status] = eff.turns || 3;
    }
    this.pushLog(`🧪 ใช้ ${item.name}!`);
    this.cb.onUiSync();
    this.schedule(() => this.afterPlayerAction(), 400);
  }

  playerFlee() {
    if (!this.active || this.turn !== 'player') return;
    const hasBoss = this.enemies.some((e) => e.alive && e.tpl.tier === 'boss');
    if (hasBoss) {
      sfx.fail();
      this.pushLog('⚠️ ไม่สามารถหนีจากบอสประจำพื้นที่ได้!');
      this.cb.onUiSync();
      return;
    }
    const chance = 0.78;
    if (Math.random() < chance) {
      sfx.portal();
      this.active = false;
      this.cb.onBattleEnd({ outcome: 'fled' });
    } else {
      sfx.fail();
      this.turn = 'busy';
      this.pushLog('💨 หนีไม่พ้น! ศัตรูเข้าสกัดไว้ได้');
      this.cb.onUiSync();
      this.schedule(() => this.runEnemyTurns(), 420);
    }
  }

  applyHeroSelfSkill(sk, lvMult) {
    const state = this.cb.getState();
    const d = this.getHeroCombatStats();
    if (sk.healPct) {
      const amt = Math.round(d.maxHp * sk.healPct * (0.9 + lvMult * 0.12));
      state.hero.hp = Math.min(d.maxHp, state.hero.hp + amt);
      this.spawnFloat(200, 160, `+${amt} HP`, '#63e69e', true);
    }
    if (sk.shieldPct) {
      const sh = Math.round(d.maxHp * sk.shieldPct * (0.9 + lvMult * 0.10));
      this.heroShield += sh;
      this.spawnFloat(200, 185, `โล่ +${sh}`, '#64d2ff');
    }
    if (sk.cleanse) {
      delete this.heroStatuses.burn; delete this.heroStatuses.poison; delete this.heroStatuses.bleed; delete this.heroStatuses.defDown;
    }
    if (sk.status) this.heroStatuses[sk.status.id] = sk.status.turns;
    if (sk.extraStatus) this.heroStatuses[sk.extraStatus.id] = sk.extraStatus.turns;
    this.spawnVfx(200, 200, '#78e6ff', 14);
    this.pushLog(`✨ ใช้สกิล ${sk.name}!`);
  }

  applyHeroHitToEnemy(enemy, sk) {
    const state = this.cb.getState();
    const d = this.getHeroCombatStats();
    const hits = sk.hits || 1;
    const elem = sk.element || 'physical';
    const elemMult = getElementMultiplier(elem, enemy.tpl.weak, enemy.tpl.resist);
    const exPos = this.getEnemyPos(enemy.idx, this.enemies.length);

    let totalDmg = 0;
    let anyCrit = false;

    for (let h = 0; h < hits; h++) {
      let off = sk.stat === 'matk' ? d.matk : sk.stat === 'hybrid' ? Math.round((d.atk + d.matk) * 0.62) : d.atk;
      let defStat = sk.stat === 'matk' ? enemy.tpl.stats.mdef : enemy.tpl.stats.def;
      if (enemy.statuses.defUp) defStat *= 1.30;
      if (enemy.statuses.defDown) defStat *= 0.70;
      if (sk.ignoreDef) defStat *= (1 - sk.ignoreDef);

      let dmg = Math.max(4, off * (sk.power || 1.0) - defStat * 0.45);
      dmg *= elemMult;
      if (enemy.brokenTurns > 0) dmg *= 1.25;
      if (enemy.statuses.bleed) dmg *= 1.10;
      if (sk.executeBonus && enemy.hp < enemy.maxHp * 0.5) dmg *= (1 + sk.executeBonus);

      const critRate = d.crit + (sk.bonusCrit || 0);
      const isCrit = Math.random() * 100 < critRate;
      if (isCrit) { dmg *= 1.62; anyCrit = true; }

      dmg = Math.max(1, Math.round(dmg * (0.93 + Math.random() * 0.14)));
      totalDmg += dmg;
    }

    enemy.hp = Math.max(0, enemy.hp - totalDmg);
    enemy.hitFlash = 0.22;
    if (anyCrit) { this.shake = Math.max(this.shake, 8); sfx.crit(); }
    else sfx.hit();

    // Weakness Break Shield Mechanic
    if (elemMult > 1.1 && enemy.alive && enemy.brokenTurns <= 0) {
      enemy.breakShield -= 1;
      if (enemy.breakShield <= 0) {
        enemy.brokenTurns = 2;
        enemy.statuses.stun = 1;
        this.shake = Math.max(this.shake, 10);
        this.spawnFloat(exPos.x, exPos.y - 68, '💥 BREAK!', '#ffea59', true);
        this.pushLog(`💥 เกราะจุดอ่อนของ ${enemy.name} แตก! ติดมึนงงและรับดาเมจแรงขึ้น +25%`);
      }
    }

    // Lifesteal
    const totalLs = (d.lifesteal || 0) + (sk.lifesteal || 0);
    if (totalLs > 0 && totalDmg > 0) {
      const heal = Math.max(1, Math.round(totalDmg * totalLs));
      state.hero.hp = Math.min(d.maxHp, state.hero.hp + heal);
      this.spawnFloat(200, 155, `+${heal}`, '#63e69e');
    }

    // Apply Status
    if (sk.status && enemy.hp > 0 && Math.random() < (sk.status.chance ?? 0.75)) {
      enemy.statuses[sk.status.id] = sk.status.turns;
    }

    const elemColor = ELEMENTS[elem]?.color || '#ffffff';
    this.spawnVfx(exPos.x, exPos.y, elemColor, anyCrit ? 18 : 11);
    const label = `${totalDmg}${anyCrit ? '!' : ''}${elemMult > 1.1 ? ' WEAK' : elemMult < 0.9 ? ' RES' : ''}`;
    this.spawnFloat(exPos.x, exPos.y - 38, label, anyCrit ? '#ffdd47' : elemMult > 1.1 ? '#ff8a47' : '#ffffff', anyCrit);
    this.pushLog(`⚔️ ${sk.name} ใส่ ${enemy.name} ทำดาเมจ ${totalDmg}${anyCrit ? ' (คริติคอล!)' : ''}${elemMult > 1.1 ? ' [แพ้ธาตุ!]' : ''}`);

    if (enemy.hp <= 0) {
      enemy.alive = false;
      this.pushLog(`💀 ปราบ ${enemy.name} สำเร็จ!`);
    }
  }

  afterPlayerAction() {
    // Check Victory
    if (this.enemies.every((e) => !e.alive)) {
      this.handleVictory();
      return;
    }
    this.getFirstAliveEnemy();
    this.runEnemyTurns();
  }

  runEnemyTurns() {
    const state = this.cb.getState();
    const alive = this.enemies.filter((e) => e.alive);
    let idx = 0;

    const stepNext = () => {
      if (!this.active) return;
      if (state.hero.hp <= 0) {
        this.handleDefeat();
        return;
      }
      if (idx >= alive.length) {
        this.startNextPlayerTurn();
        return;
      }

      const enemy = alive[idx++];
      if (!enemy.alive) { stepNext(); return; }

      // Tick Enemy DoT Statuses
      this.tickStatusesOnEnemy(enemy);
      if (!enemy.alive) {
        if (this.enemies.every((e) => !e.alive)) { this.handleVictory(); return; }
        this.schedule(stepNext, 260);
        return;
      }

      // Check Stun / Freeze
      if (enemy.statuses.stun || enemy.statuses.freeze) {
        const msg = enemy.statuses.freeze ? '❄️ ถูกแช่แข็ง ข้ามเทิร์น!' : '💫 ติดมึนงง ข้ามเทิร์น!';
        delete enemy.statuses.stun;
        delete enemy.statuses.freeze;
        this.pushLog(`${enemy.name} ${msg}`);
        this.cb.onUiSync();
        this.schedule(stepNext, 340);
        return;
      }

      // Recover Break Shield after brokenTurns expires
      if (enemy.brokenTurns > 0) {
        enemy.brokenTurns -= 1;
        if (enemy.brokenTurns <= 0) enemy.breakShield = enemy.maxBreak;
      }

      // Choose Monster Action (Skill or Basic)
      const useSkill = enemy.tpl.skills.length > 0 && Math.random() < 0.45;
      const sk = useSkill ? enemy.tpl.skills[Math.floor(Math.random() * enemy.tpl.skills.length)] : null;
      this.executeEnemyAttack(enemy, sk);
      this.cb.onUiSync();
      this.schedule(stepNext, 440);
    };

    stepNext();
  }

  tickStatusesOnEnemy(enemy) {
    const pos = this.getEnemyPos(enemy.idx, this.enemies.length);
    for (const stId of ['burn', 'poison', 'bleed']) {
      if (enemy.statuses[stId] > 0) {
        const pct = stId === 'poison' ? 0.07 : stId === 'burn' ? 0.06 : 0.05;
        const dmg = Math.max(3, Math.round(enemy.maxHp * pct));
        enemy.hp = Math.max(0, enemy.hp - dmg);
        this.spawnFloat(pos.x, pos.y - 30, `-${dmg} ${STATUS_INFO[stId].icon}`, STATUS_INFO[stId].color);
        enemy.statuses[stId] -= 1;
        if (enemy.statuses[stId] <= 0) delete enemy.statuses[stId];
      }
    }
    for (const k of ['atkUp', 'defUp', 'defDown']) {
      if (enemy.statuses[k] > 0) {
        enemy.statuses[k] -= 1;
        if (enemy.statuses[k] <= 0) delete enemy.statuses[k];
      }
    }
    if (enemy.hp <= 0) {
      enemy.alive = false;
      this.pushLog(`💀 ${enemy.name} สิ้นฤทธิ์จากสถานะต่อเนื่อง!`);
    }
  }

  executeEnemyAttack(enemy, sk) {
    const state = this.cb.getState();
    const d = this.getHeroCombatStats();
    const pos = this.getEnemyPos(enemy.idx, this.enemies.length);

    if (sk && sk.power === 0) {
      if (sk.selfStatus) enemy.statuses[sk.selfStatus.id] = sk.selfStatus.turns;
      if (sk.healPct) {
        const h = Math.round(enemy.maxHp * sk.healPct);
        enemy.hp = Math.min(enemy.maxHp, enemy.hp + h);
        this.spawnFloat(pos.x, pos.y - 36, `+${h} HP`, '#63e69e');
      }
      sfx.magic();
      this.pushLog(`👾 ${enemy.name} ใช้ ${sk.name}!`);
      return;
    }

    enemy.lunge = -30;
    // Check Hero Evasion
    if (Math.random() * 100 < d.evade) {
      this.spawnFloat(200, 155, 'MISS!', '#c9a8ff');
      this.pushLog(`💨 ${enemy.name} โจมตีพลาด! คุณหลบหลีกได้สวยงาม`);
      return;
    }

    const isMag = sk && ['fire', 'ice', 'lightning', 'dark', 'holy'].includes(sk.element);
    let rawOff = isMag ? enemy.tpl.stats.matk : enemy.tpl.stats.atk;
    if (enemy.statuses.atkUp) rawOff *= 1.30;
    const defVal = isMag ? d.mdef : d.def;
    let dmg = Math.max(3, rawOff * (sk?.power || 1.0) - defVal * 0.52);
    if (this.heroGuarding) dmg *= 0.48;
    const isCrit = Math.random() * 100 < enemy.tpl.stats.crit;
    if (isCrit) dmg *= 1.45;
    dmg = Math.max(1, Math.round(dmg * (0.92 + Math.random() * 0.16)));

    // Shield absorbs damage first
    let hpDmg = dmg;
    if (this.heroShield > 0) {
      const absorbed = Math.min(this.heroShield, hpDmg);
      this.heroShield -= absorbed;
      hpDmg -= absorbed;
    }

    state.hero.hp = Math.max(0, state.hero.hp - hpDmg);
    state.hero.ult = Math.min(100, state.hero.ult + Math.round(12 * (1 + d.ultGain)));
    this.heroAnim.hitFlash = 0.22;
    this.shake = Math.max(this.shake, isCrit ? 9 : 5);
    sfx.hit();

    if (sk?.lifesteal && hpDmg > 0) {
      const heal = Math.round(hpDmg * sk.lifesteal);
      enemy.hp = Math.min(enemy.maxHp, enemy.hp + heal);
      this.spawnFloat(pos.x, pos.y - 36, `+${heal}`, '#8ce03f');
    }
    if (sk?.status && Math.random() < (sk.status.chance || 0.4)) {
      this.heroStatuses[sk.status.id] = sk.status.turns;
    }

    this.spawnVfx(200, 200, '#ff5252', 10);
    this.spawnFloat(200, 155, `-${dmg}${isCrit ? '!' : ''}`, '#ff5c69', isCrit);
    this.pushLog(`💢 ${enemy.name} ใช้ ${sk ? sk.name : 'โจมตี'} ทำดาเมจ ${dmg}!`);

    // Auto-Revive Blessing Check
    if (state.hero.hp <= 0 && this.heroStatuses.revive) {
      delete this.heroStatuses.revive;
      state.hero.hp = Math.round(d.maxHp * 0.5);
      sfx.heal();
      this.spawnFloat(200, 135, '👼 คืนชีพ!', '#ffea75', true);
      this.pushLog('👼 พรอมตะคืนชีพทำงาน! ฟื้นคืนพลังชีวิต 50%!');
    }

    // Counterattack Passive Check
    if (state.hero.hp > 0 && enemy.alive && d.counterChance > 0 && Math.random() < d.counterChance) {
      const cDmg = Math.max(4, Math.round((d.atk * 0.75) - enemy.tpl.stats.def * 0.35));
      enemy.hp = Math.max(0, enemy.hp - cDmg);
      enemy.hitFlash = 0.2;
      this.spawnFloat(pos.x, pos.y - 30, `COUNTER ${cDmg}`, '#ffdf6b');
      this.pushLog(`⚡ สวนกลับใส่ ${enemy.name} ทำดาเมจ ${cDmg}!`);
      if (enemy.hp <= 0) enemy.alive = false;
    }
  }

  startNextPlayerTurn() {
    const state = this.cb.getState();
    const d = this.getHeroCombatStats();
    this.heroGuarding = false;

    // Tick Cooldowns
    for (const k of Object.keys(this.skillCooldowns)) {
      this.skillCooldowns[k] = Math.max(0, this.skillCooldowns[k] - 1);
      if (this.skillCooldowns[k] === 0) delete this.skillCooldowns[k];
    }

    // Passive MP Regen & Regen Buff
    const mpRegenAmt = Math.max(2, Math.round(d.maxMp * d.mpRegen));
    state.hero.mp = Math.min(d.maxMp, state.hero.mp + mpRegenAmt);

    if (this.heroStatuses.regen) {
      const h = Math.round(d.maxHp * 0.10);
      state.hero.hp = Math.min(d.maxHp, state.hero.hp + h);
      this.spawnFloat(200, 155, `+${h} HP`, '#63e69e');
    }

    // Tick Hero DoTs
    for (const stId of ['burn', 'poison', 'bleed']) {
      if (this.heroStatuses[stId] > 0) {
        const dmg = Math.max(2, Math.round(d.maxHp * 0.05));
        state.hero.hp = Math.max(1, state.hero.hp - dmg);
        this.spawnFloat(200, 175, `-${dmg} ${STATUS_INFO[stId].icon}`, STATUS_INFO[stId].color);
      }
    }

    // Decrement Hero Status Durations
    for (const k of Object.keys(this.heroStatuses)) {
      if (k === 'stun' || k === 'freeze') continue;
      this.heroStatuses[k] -= 1;
      if (this.heroStatuses[k] <= 0) delete this.heroStatuses[k];
    }

    // Check if Hero is Frozen/Stunned
    if (this.heroStatuses.stun || this.heroStatuses.freeze) {
      const lbl = this.heroStatuses.freeze ? '❄️ คุณถูกแช่แข็ง เสียเทิร์น!' : '💫 คุณติดมึนงง เสียเทิร์น!';
      delete this.heroStatuses.stun;
      delete this.heroStatuses.freeze;
      this.pushLog(lbl);
      this.cb.onUiSync();
      this.schedule(() => this.runEnemyTurns(), 480);
      return;
    }

    if (this.enemies.every((e) => !e.alive)) {
      this.handleVictory();
      return;
    }

    this.turn = 'player';
    this.cb.onUiSync();

    if (this.autoBattle) {
      this.schedule(() => this.runAutoTurn(), 340);
    }
  }

  runAutoTurn() {
    if (!this.active || this.turn !== 'player' || !this.autoBattle) return;
    const state = this.cb.getState();
    const d = this.getHeroCombatStats();
    const cls = CLASSES[state.hero.classId];

    // Auto heal if HP < 38%
    if (state.hero.hp < d.maxHp * 0.38) {
      const healSkill = cls.skills.find((s) => s.type === 'active' && s.healPct && s.target === 'self' && (state.hero.skillLevels[s.id] || 0) > 0 && !(this.skillCooldowns[s.id] > 0) && state.hero.mp >= s.mp);
      if (healSkill) { this.playerUseSkill(healSkill.id); return; }
      const pot = ['hp_pot_max', 'hp_pot_l', 'hp_pot_m', 'hp_pot_s'].find((id) => (state.bag.stack[id] || 0) > 0);
      if (pot) { this.playerUseItem(pot); return; }
    }

    // Auto Ultimate when ready
    if (state.hero.ult >= 100) {
      this.playerUseUltimate();
      return;
    }

    // Pick best unlocked offensive skill off cooldown (prefer hitting weakness or AoE when >1 enemy)
    const aliveCount = this.enemies.filter((e) => e.alive).length;
    const target = this.getFirstAliveEnemy();
    const readySkills = cls.skills.filter((s) =>
      s.type === 'active' && s.target !== 'self' &&
      (state.hero.skillLevels[s.id] || 0) > 0 &&
      !(this.skillCooldowns[s.id] > 0) &&
      state.hero.mp >= s.mp
    );

    if (readySkills.length > 0 && target) {
      readySkills.sort((a, b) => {
        const aWeak = getElementMultiplier(a.element, target.tpl.weak, target.tpl.resist);
        const bWeak = getElementMultiplier(b.element, target.tpl.weak, target.tpl.resist);
        const aScore = (a.power || 1) * (a.hits || 1) * aWeak * (a.target === 'all' && aliveCount > 1 ? aliveCount * 0.8 : 1);
        const bScore = (b.power || 1) * (b.hits || 1) * bWeak * (b.target === 'all' && aliveCount > 1 ? aliveCount * 0.8 : 1);
        return bScore - aScore;
      });
      this.playerUseSkill(readySkills[0].id);
      return;
    }

    this.playerBasicAttack();
  }

  handleVictory() {
    const state = this.cb.getState();
    const d = computeDerivedStats(state);
    this.turn = 'ended';
    state.statsLog.battlesWon += 1;
    if (state.hero.innBuffBattles > 0) state.hero.innBuffBattles -= 1;

    let totalExp = 0;
    let totalGold = 0;
    const drops = [];
    const newCodex = [];

    for (const e of this.enemies) {
      const wasNew = !(state.codex[e.tpl.id]?.killed > 0);
      recordMonsterDefeat(state, e.tpl);
      if (wasNew) newCodex.push(e.tpl.name);

      totalExp += e.tpl.exp;
      totalGold += e.tpl.gold;
      for (const dr of e.tpl.drops) {
        if (Math.random() <= dr.chance) {
          addItemToBag(state, dr.itemId, dr.qty, { bonusAffixRoll: true });
          const item = ITEMS[dr.itemId];
          if (item) drops.push({ id: dr.itemId, name: item.name, icon: item.icon, qty: dr.qty, rarity: item.rarity });
        }
      }
    }

    const goldGained = Math.round(totalGold * (1 + d.goldPct));
    state.hero.gold += goldGained;
    state.statsLog.goldEarned += goldGained;
    const { gained: expGained, leveled } = awardExpAndLevelUp(state, totalExp);

    if (leveled > 0) sfx.levelUp();
    else sfx.victory();

    addLog(state, `🏆 ชนะการต่อสู้! +${expGained} EXP, +${goldGained.toLocaleString()} G${drops.length ? `, ดรอป ${drops.length} ชิ้น` : ''}`);
    this.result = {
      outcome: 'victory',
      roamerUid: this.roamerUid,
      expGained,
      goldGained,
      leveled,
      newLv: state.hero.lv,
      drops,
      newCodex
    };
    this.cb.onUiSync();
  }

  handleDefeat() {
    const state = this.cb.getState();
    this.turn = 'ended';
    sfx.defeat();
    const rescueFee = Math.min(state.hero.gold, Math.round(state.hero.gold * 0.05));
    state.hero.gold -= rescueFee;
    const d = computeDerivedStats(state);
    state.hero.hp = d.maxHp;
    state.hero.mp = d.maxMp;
    addLog(state, `💫 พ่ายแพ้การต่อสู้ กองลาดตระเวนนำตัวส่งกลับเมืองวาโลเรีย (-${rescueFee}G ค่ารักษา)`);
    this.result = { outcome: 'defeat', rescueFee };
    this.cb.onUiSync();
  }

  finishBattleOverlay() {
    const res = this.result;
    this.active = false;
    this.result = null;
    this.cb.onBattleEnd(res || { outcome: 'fled' });
  }

  getEnemyPos(idx, total, canvasW = 860, canvasH = 380) {
    const baseX = canvasW * 0.68;
    const baseY = canvasH * 0.56;
    if (total === 1) return { x: baseX, y: baseY };
    if (total === 2) return idx === 0 ? { x: baseX - 58, y: baseY - 42 } : { x: baseX + 58, y: baseY + 34 };
    const offsets = [
      { x: -72, y: -54 },
      { x: 42,  y: 2 },
      { x: -38, y: 58 }
    ];
    const o = offsets[idx % 3];
    return { x: baseX + o.x, y: baseY + o.y };
  }

  handleStageClick(cx, cy, canvasW, canvasH) {
    if (!this.active) return;
    for (const e of this.enemies) {
      if (!e.alive) continue;
      const p = this.getEnemyPos(e.idx, this.enemies.length, canvasW, canvasH);
      if (Math.hypot(cx - p.x, cy - p.y) < 58) {
        this.selectEnemy(e.idx);
        return;
      }
    }
  }

  update(dt) {
    if (!this.active) return;
    if (this.shake > 0) this.shake = Math.max(0, this.shake - dt * 32);
    if (this.heroAnim.lunge > 0) this.heroAnim.lunge = Math.max(0, this.heroAnim.lunge - dt * 150);
    if (this.heroAnim.hitFlash > 0) this.heroAnim.hitFlash = Math.max(0, this.heroAnim.hitFlash - dt);

    for (const e of this.enemies) {
      if (e.lunge < 0) e.lunge = Math.min(0, e.lunge + dt * 150);
      if (e.hitFlash > 0) e.hitFlash = Math.max(0, e.hitFlash - dt);
    }
    for (let i = this.vfx.length - 1; i >= 0; i--) {
      const p = this.vfx[i];
      p.x += p.vx * dt; p.y += p.vy * dt;
      p.life -= dt;
      if (p.life <= 0) this.vfx.splice(i, 1);
    }
    for (let i = this.floats.length - 1; i >= 0; i--) {
      const f = this.floats[i];
      f.y -= 36 * dt;
      f.life -= dt;
      if (f.life <= 0) this.floats.splice(i, 1);
    }
  }

  render(ctx, w, h, time) {
    const state = this.cb.getState();
    if (!state) return;
    const zoneId = state.world.zoneId || 'meadow';
    const pal = THEME_COLORS[zoneId] || THEME_COLORS.meadow;

    ctx.save();
    if (this.shake > 0) {
      ctx.translate((Math.random() - 0.5) * this.shake, (Math.random() - 0.5) * this.shake);
    }

    // Scenic Biome Sky + Celestial Orb + Layered Mountains + Silhouette Scenery + Arena Ground
    const skyPalettes = {
      meadow:   ['#1f3a52', '#4c7568'],
      darkwood: ['#131024', '#2e2242'],
      cavern:   ['#0e1629', '#1e3554'],
      desert:   ['#45211a', '#b56e35'],
      tundra:   ['#192d45', '#5a83a8'],
      volcano:  ['#240d0b', '#7d2614'],
      abyss:    ['#0c0617', '#381459']
    };
    const [skyTop, skyBot] = skyPalettes[zoneId] || skyPalettes.meadow;
    const sky = ctx.createLinearGradient(0, 0, 0, h * 0.56);
    sky.addColorStop(0, skyTop);
    sky.addColorStop(1, skyBot);
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, w, h * 0.56);

    // Stars / Embers in Sky
    ctx.fillStyle = 'rgba(255,244,210,0.45)';
    for (let i = 0; i < 24; i++) {
      const sx = ((i * 197 + 41) % 100) / 100 * w;
      const sy = ((i * 89 + 17) % 45) / 100 * h;
      const tw = 1 + Math.sin(time * 0.003 + i) * 0.6;
      ctx.beginPath(); ctx.arc(sx, sy, tw, 0, Math.PI * 2); ctx.fill();
    }

    // Glowing Moon / Sun / Void Eclipse
    const orbX = w * 0.78, orbY = h * 0.20;
    const orbColor = zoneId === 'desert' ? '#ffd26b' : zoneId === 'volcano' ? '#ff6a33' : zoneId === 'abyss' ? '#c864ff' : '#fff0c4';
    const orbGrad = ctx.createRadialGradient(orbX, orbY, 8, orbX, orbY, 68);
    orbGrad.addColorStop(0, orbColor);
    orbGrad.addColorStop(0.4, `${orbColor}55`);
    orbGrad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = orbGrad;
    ctx.beginPath(); ctx.arc(orbX, orbY, 68, 0, Math.PI * 2); ctx.fill();

    // Far & Mid Mountain Silhouettes
    ctx.fillStyle = 'rgba(12,10,16,0.38)';
    ctx.beginPath();
    ctx.moveTo(0, h * 0.54);
    for (let x = 0; x <= w; x += w / 10) {
      const peak = h * (0.28 + Math.sin(x * 0.011 + zoneId.length) * 0.09);
      ctx.lineTo(x, peak);
    }
    ctx.lineTo(w, h * 0.54);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = 'rgba(10,8,12,0.52)';
    ctx.beginPath();
    ctx.moveTo(0, h * 0.54);
    for (let x = 0; x <= w; x += w / 14) {
      const hill = h * (0.38 + Math.cos(x * 0.018 + 2) * 0.06);
      ctx.lineTo(x, hill);
    }
    ctx.lineTo(w, h * 0.54);
    ctx.closePath();
    ctx.fill();

    // Arena Floor Gradient + Perspective Grass/Stone Horizon
    const grd = ctx.createLinearGradient(0, h * 0.48, 0, h);
    grd.addColorStop(0, pal.ground);
    grd.addColorStop(0.55, pal.ground2);
    grd.addColorStop(1, '#14100d');
    ctx.fillStyle = grd;
    ctx.fillRect(0, h * 0.48, w, h * 0.52);

    // Subtle Battle Ring Floor Glow
    const ringGrad = ctx.createRadialGradient(w * 0.5, h * 0.67, 20, w * 0.5, h * 0.67, w * 0.42);
    ringGrad.addColorStop(0, 'rgba(255, 226, 150, 0.10)');
    ringGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = ringGrad;
    ctx.beginPath();
    ctx.ellipse(w * 0.5, h * 0.67, w * 0.44, h * 0.22, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = 'rgba(212, 166, 82, 0.32)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(w * 0.5, h * 0.67, w * 0.40, h * 0.19, 0, 0, Math.PI * 2);
    ctx.stroke();

    // Floating Biome Dust Motes
    ctx.fillStyle = pal.flower;
    for (let i = 0; i < 14; i++) {
      const px = ((i * 113 + time * 0.025) % w);
      const py = h * 0.45 + Math.sin(time * 0.002 + i * 1.7) * (h * 0.22);
      ctx.globalAlpha = 0.35;
      ctx.beginPath(); ctx.arc(px, py, 2.2, 0, Math.PI * 2); ctx.fill();
    }
    ctx.globalAlpha = 1;

    // Draw Hero on Left
    const heroX = w * 0.24;
    const heroY = h * 0.60;
    drawHero(ctx, heroX, heroY, 84, state.hero.classId, {
      facing: 1,
      walkPhase: time * 0.0005,
      attackOffset: this.heroAnim.lunge,
      hitFlash: this.heroAnim.hitFlash,
      aura: state.hero.ult >= 100
    });

    // Hero Shield Bubble
    if (this.heroShield > 0) {
      ctx.strokeStyle = 'rgba(100, 210, 255, 0.72)';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(heroX, heroY, 50, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Draw Enemies on Right
    for (const e of this.enemies) {
      if (!e.alive) continue;
      const p = this.getEnemyPos(e.idx, this.enemies.length, w, h);
      const isSelected = e.idx === this.selectedIdx;
      const sz = e.tpl.tier === 'boss' ? 116 : e.tpl.tier === 'miniboss' ? 98 : e.tpl.tier === 'elite' ? 88 : 78;

      // Target Reticle under selected enemy
      if (isSelected) {
        const pulse = 1 + Math.sin(time * 0.008) * 0.07;
        ctx.strokeStyle = '#f5c542';
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.ellipse(p.x, p.y + sz * 0.36, sz * 0.45 * pulse, sz * 0.16 * pulse, 0, 0, Math.PI * 2);
        ctx.stroke();
      }

      drawMonster(ctx, p.x, p.y, sz, e.tpl, {
        time,
        hitFlash: e.hitFlash,
        attackOffset: e.lunge
      });

      // Enemy Name, HP Bar, Weakness Badges & Break Pips
      const barW = 130;
      const bx = p.x - barW / 2;
      const by = p.y - sz * 0.68;

      ctx.fillStyle = 'rgba(14,11,9,0.86)';
      ctx.beginPath(); ctx.roundRect(bx - 6, by - 22, barW + 12, 42, 6); ctx.fill();
      ctx.strokeStyle = isSelected ? '#f5c542' : 'rgba(212,166,82,0.35)';
      ctx.lineWidth = 1.2; ctx.stroke();

      ctx.font = '700 11px "Noto Sans Thai", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = e.tpl.tier === 'boss' ? '#ff8a95' : '#f5ead6';
      ctx.fillText(`Lv.${e.tpl.lv} ${e.name}`, p.x, by - 8);

      // HP Bar
      ctx.fillStyle = '#2e2220';
      ctx.fillRect(bx, by, barW, 8);
      const hpRatio = Math.max(0, e.hp / e.maxHp);
      ctx.fillStyle = e.brokenTurns > 0 ? '#f5b83d' : '#d64545';
      ctx.fillRect(bx, by, barW * hpRatio, 8);

      // Break Pips + Weak icons
      const weakIcons = e.tpl.weak.map((el) => ELEMENTS[el]?.icon || '').join('');
      const stIcons = Object.keys(e.statuses).map((k) => STATUS_INFO[k]?.icon || '').join('');
      const shieldTxt = e.brokenTurns > 0 ? '💥BREAK' : `🛡️${e.breakShield}`;
      ctx.font = '600 10px "Noto Sans Thai", sans-serif';
      ctx.fillStyle = '#d4c3a3';
      ctx.fillText(`${e.hp}/${e.maxHp}  ${shieldTxt}  แพ้:${weakIcons} ${stIcons}`, p.x, by + 16);
    }

    // VFX Particles
    for (const p of this.vfx) {
      ctx.globalAlpha = Math.max(0, p.life / p.maxLife);
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    // Floating Damage / Status Numbers
    for (const f of this.floats) {
      ctx.globalAlpha = Math.max(0, f.life / f.maxLife);
      ctx.font = `${f.big ? '900 22px' : '700 16px'} "Cinzel", "Noto Sans Thai", sans-serif`;
      ctx.textAlign = 'center';
      ctx.fillStyle = '#000';
      ctx.fillText(f.text, f.x + 2, f.y + 2);
      ctx.fillStyle = f.color;
      ctx.fillText(f.text, f.x, f.y);
    }
    ctx.globalAlpha = 1;

    // Zone Banner Top-Center
    const z = ZONE_MAP[zoneId];
    ctx.fillStyle = 'rgba(18, 14, 11, 0.78)';
    ctx.beginPath(); ctx.roundRect(w / 2 - 120, 10, 240, 26, 6); ctx.fill();
    ctx.font = '600 12px "Noto Sans Thai", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = '#e8cf99';
    ctx.fillText(`⚔️ การต่อสู้ — ${z?.name || zoneId}`, w / 2, 27);

    ctx.restore();
  }
}
