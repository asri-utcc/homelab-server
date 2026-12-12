// Valoria Online — 60 FPS Real-Time Ragnarok Action World, Live Overworld Combat, Auto-Bot, Mercenaries, Pet & Farm Meter

import { MAPS, MAP_W, MAP_H, TILE_SIZE, ZONE_MAP, THEME_COLORS, isTileWalkable } from '../data/maps.js';
import { MONSTERS, getMonstersByZone } from '../data/monsters.js';
import { CLASSES, MERCENARIES, ELEMENTS, getElementMultiplier } from '../data/classes.js';
import { ITEMS, RARITIES } from '../data/items.js';
import { STORY_QUESTS, CONTRACT_TEMPLATES } from '../data/quests.js';
import { formatNum } from '../data/i18n.js';
import {
  computeDerivedStats, addItemToBag, removeStackItem,
  awardExpAndLevelUp, recordMonsterDefeat, addLog
} from './state.js';
import {
  drawTile, drawProp, drawHero, drawNpc, drawMonster, drawPet,
  drawAggroBubble, drawGroundLoot, drawChest, drawWaystone, drawShrine, drawPortal, drawGatherNode
} from './sprites.js';
import { sfx } from './audio.js';

export class WorldEngine {
  constructor(callbacks) {
    this.cb = callbacks; // { getState, onOpenNpc, onOpenMap, onUseShrine, onOpenChest, onGatherNode, onToast, onZoneChange, onHudSync, onQuickSave }
    this.keys = new Set();
    this.joy = { x: 0, y: 0 };
    this.clickTarget = null;
    this.clickRipple = null;
    this.facing = 1;
    this.walkPhase = 0;
    this.stepTimer = 0;
    this.cam = { x: 0, y: 0 };
    this.zoom = 1.0;

    // Hero real-time combat states
    this.sitting = false;
    this.attackAnim = 0;
    this.hurtFlash = 0;
    this.basicCd = 0;
    this.dashCd = 0;
    this.dashTimer = 0;
    this.dashVec = { x: 0, y: 0 };
    this.dashGhosts = [];
    this.skillCds = {}; // skillId -> seconds remaining
    this.buffs = {};    // statusId -> seconds remaining
    this.shieldHp = 0;
    this.regenTick = 0;
    this.dotTick = 0;
    this.levelUpVfx = 0;

    // World entities
    this.roamers = [];
    this.selectedTargetUid = null;
    this.projectiles = [];
    this.vfx = [];
    this.groundLoot = [];
    this.particles = [];
    this.floatingTexts = [];
    this.mercs = []; // active mercenary instances
    this.pet = { x: 0, y: 0, targetLootId: null };

    // Bot & Farm Meter
    this.botLeash = null; // { x, y }
    this.botThinkTimer = 0;
    this.botPotCd = 0;
    this.farm = this.newFarmStats();

    this.interactHint = null;
    this.portalCooldown = 0;
    this.currentZoneId = null;
    this.screenShake = 0;
    this.fps = 60;
    this._fpsFrames = 0;
    this._fpsAccum = 0;
  }

  newFarmStats() {
    return {
      startedAt: Date.now(),
      silver: 0,
      exp: 0,
      jobExp: 0,
      damage: 0,
      kills: 0
    };
  }

  resetFarmStats() {
    this.farm = this.newFarmStats();
    this.cb.onHudSync?.();
  }

  getFarmSummary() {
    const elapsedSec = Math.max(1, (Date.now() - this.farm.startedAt) / 1000);
    const mins = elapsedSec / 60;
    return {
      elapsedSec: Math.floor(elapsedSec),
      silver: this.farm.silver,
      silverPerMin: Math.round(this.farm.silver / mins),
      exp: this.farm.exp,
      expPerMin: Math.round(this.farm.exp / mins),
      jobExp: this.farm.jobExp,
      jobExpPerMin: Math.round(this.farm.jobExp / mins),
      damage: this.farm.damage,
      dps: Math.round(this.farm.damage / elapsedSec),
      kills: this.farm.kills,
      killsPerMin: +(this.farm.kills / mins).toFixed(1)
    };
  }

  enterZone(zoneId, tileX = null, tileY = null, silent = false) {
    const state = this.cb.getState();
    const map = MAPS[zoneId] || MAPS.town;
    state.world.zoneId = map.id;
    if (!state.world.discoveredZones.includes(map.id)) {
      state.world.discoveredZones.push(map.id);
    }
    const sx = (tileX !== null ? tileX : map.spawn.x) * TILE_SIZE + TILE_SIZE / 2;
    const sy = (tileY !== null ? tileY : map.spawn.y) * TILE_SIZE + TILE_SIZE / 2;
    state.world.x = sx;
    state.world.y = sy;
    this.clickTarget = null;
    this.selectedTargetUid = null;
    this.projectiles = [];
    this.vfx = [];
    this.groundLoot = [];
    this.sitting = false;
    this.portalCooldown = 0.85;
    this.currentZoneId = map.id;
    this.botLeash = { x: sx, y: sy };

    this.pet.x = sx - 28;
    this.pet.y = sy + 14;
    this.syncMercenaries(true);
    this.spawnZoneMonsters(map);
    this.initParticles(map.id);

    if (!silent) {
      sfx.portal();
      const z = ZONE_MAP[map.id];
      addLog(state, `Entered ${z.name} (${z.lvRange}) — Press M to view World Map.`);
      this.cb.onToast?.(`Entered ${z.name} (${z.lvRange})`, 'info');
    }
    this.cb.onZoneChange?.(map.id);
  }

  ensureLoaded() {
    const state = this.cb.getState();
    if (!state) return;
    if (this.currentZoneId !== state.world.zoneId) {
      this.currentZoneId = state.world.zoneId;
      const map = MAPS[this.currentZoneId] || MAPS.town;
      this.pet.x = state.world.x - 28;
      this.pet.y = state.world.y + 14;
      this.botLeash = { x: state.world.x, y: state.world.y };
      this.syncMercenaries(true);
      this.spawnZoneMonsters(map);
      this.initParticles(map.id);
    }
  }

  syncMercenaries(reposition = false) {
    const state = this.cb.getState();
    if (!state) return;
    const activeIds = state.mercenaries?.active || [];
    const existing = new Map(this.mercs.map((m) => [m.id, m]));
    const next = [];
    activeIds.forEach((id, idx) => {
      const def = MERCENARIES.find((x) => x.id === id);
      if (!def) return;
      const prev = existing.get(id);
      const angle = (idx * 1.45) + 2.2;
      const hx = state.world.x + Math.cos(angle) * 44;
      const hy = state.world.y + Math.sin(angle) * 44;
      next.push(prev && !reposition ? prev : {
        id: def.id,
        def,
        x: hx,
        y: hy,
        facing: 1,
        walkPhase: 0,
        attackAnim: 0,
        cd: 0.4 + idx * 0.25
      });
    });
    this.mercs = next;
  }

  spawnZoneMonsters(map) {
    this.roamers = [];
    if (map.id === 'town') return;

    const pool = getMonstersByZone(map.id);
    const normals = pool.filter((m) => m.tier === 'normal');
    const elites  = pool.filter((m) => m.tier === 'elite');

    const makeRoamer = (uid, m, ax, ay, stationary = false) => ({
      uid,
      monsterId: m.id,
      tier: m.tier,
      anchorX: ax, anchorY: ay,
      x: ax, y: ay,
      vx: 0, vy: 0,
      knockVx: 0, knockVy: 0,
      facing: 1,
      hp: m.stats.hp,
      maxHp: m.stats.hp,
      aggroed: false,
      aggroFlash: 0,
      hurtFlash: 0,
      atkTimer: 0.6 + Math.random() * 0.8,
      skillTimer: 3.5 + Math.random() * 2.5,
      telegraph: null, // { x, y, radius, timer, maxTimer, skill }
      statuses: {}, // { burn: { dur, dmg }, freeze: { dur }, ... }
      aiTimer: 1 + Math.random() * 2,
      respawnTimer: 0,
      alive: true,
      stationary
    });

    const findWalkableNear = (tx, ty) => {
      if (tx >= 1 && ty >= 1 && tx < MAP_W - 1 && ty < MAP_H - 1 && isTileWalkable(map.grid[ty][tx])) {
        return { x: tx, y: ty };
      }
      for (let rad = 1; rad <= 5; rad++) {
        for (let dy = -rad; dy <= rad; dy++) {
          for (let dx = -rad; dx <= rad; dx++) {
            const nx = tx + dx, ny = ty + dy;
            if (nx >= 1 && ny >= 1 && nx < MAP_W - 1 && ny < MAP_H - 1 && isTileWalkable(map.grid[ny][nx])) {
              return { x: nx, y: ny };
            }
          }
        }
      }
      return { x: map.spawn.x, y: map.spawn.y };
    };

    (map.roamAnchors || []).forEach((anc, idx) => {
      const isElite = idx === 5 || idx === 11;
      const list = isElite && elites.length ? elites : normals;
      const picked = list[idx % list.length] || pool[0];
      const safe = findWalkableNear(anc.x, anc.y);
      const ax = safe.x * TILE_SIZE + TILE_SIZE / 2;
      const ay = safe.y * TILE_SIZE + TILE_SIZE / 2;
      this.roamers.push(makeRoamer(`rm_${map.id}_${idx}`, picked, ax, ay, false));
    });

    if (map.minibossAnchor && MONSTERS[map.minibossAnchor.monsterId]) {
      const m = MONSTERS[map.minibossAnchor.monsterId];
      this.roamers.push(makeRoamer(`mb_${map.id}`, m, map.minibossAnchor.x * TILE_SIZE + TILE_SIZE / 2, map.minibossAnchor.y * TILE_SIZE + TILE_SIZE / 2, true));
    }
    if (map.bossAnchor && MONSTERS[map.bossAnchor.monsterId]) {
      const m = MONSTERS[map.bossAnchor.monsterId];
      this.roamers.push(makeRoamer(`boss_${map.id}`, m, map.bossAnchor.x * TILE_SIZE + TILE_SIZE / 2, map.bossAnchor.y * TILE_SIZE + TILE_SIZE / 2, true));
    }
    if (map.secretBossAnchor && MONSTERS[map.secretBossAnchor.monsterId]) {
      const m = MONSTERS[map.secretBossAnchor.monsterId];
      this.roamers.push(makeRoamer(`sboss_${map.id}`, m, map.secretBossAnchor.x * TILE_SIZE + TILE_SIZE / 2, map.secretBossAnchor.y * TILE_SIZE + TILE_SIZE / 2, true));
    }
  }

  initParticles(zoneId) {
    this.particles = [];
    const count = zoneId === 'tundra' ? 42 : 28;
    for (let i = 0; i < count; i++) {
      this.particles.push({
        x: Math.random() * MAP_W * TILE_SIZE,
        y: Math.random() * MAP_H * TILE_SIZE,
        vx: zoneId === 'tundra' ? -14 + Math.random() * 10 : (Math.random() - 0.5) * 18,
        vy: zoneId === 'volcano' ? -24 - Math.random() * 18 : zoneId === 'tundra' ? 28 + Math.random() * 24 : (Math.random() - 0.5) * 12,
        size: 1.8 + Math.random() * 2.5,
        alpha: 0.35 + Math.random() * 0.5
      });
    }
  }

  addFloatingText(x, y, text, color = '#ffe588', size = 14, big = false) {
    this.floatingTexts.push({
      x: x + (Math.random() - 0.5) * 18,
      y,
      vx: (Math.random() - 0.5) * 20,
      vy: big ? -58 : -36,
      text,
      color,
      size,
      big,
      life: big ? 1.15 : 1.0,
      maxLife: big ? 1.15 : 1.0
    });
    if (this.floatingTexts.length > 65) this.floatingTexts.shift();
  }

  getSelectedTarget() {
    if (!this.selectedTargetUid) return null;
    const r = this.roamers.find((x) => x.uid === this.selectedTargetUid && x.alive);
    if (!r) { this.selectedTargetUid = null; return null; }
    return r;
  }

  cycleTarget() {
    const state = this.cb.getState();
    if (!state) return;
    const alive = this.roamers
      .filter((r) => r.alive)
      .map((r) => ({ r, d: Math.hypot(r.x - state.world.x, r.y - state.world.y) }))
      .filter((x) => x.d < 520)
      .sort((a, b) => a.d - b.d);
    if (!alive.length) { this.selectedTargetUid = null; return; }
    const curIdx = alive.findIndex((x) => x.r.uid === this.selectedTargetUid);
    const next = alive[(curIdx + 1) % alive.length].r;
    this.selectedTargetUid = next.uid;
    sfx.click();
    this.cb.onHudSync?.();
  }

  lockNearestTarget(preferQuest = false, avoidBosses = false, maxDist = 560) {
    const state = this.cb.getState();
    if (!state) return null;
    const storyQ = STORY_QUESTS[state.story.chapterIndex];
    const wantedIds = new Set();
    if (preferQuest) {
      if (storyQ && !state.story.completedIds.includes(storyQ.id)) {
        for (const o of storyQ.objectives) if (o.monsterId) wantedIds.add(o.monsterId);
      }
      for (const ct of state.contracts.active) {
        const tpl = CONTRACT_TEMPLATES.find((t) => t.id === ct.templateId);
        if (tpl?.monsterId) wantedIds.add(tpl.monsterId);
      }
    }

    let best = null;
    let bestScore = Infinity;
    for (const r of this.roamers) {
      if (!r.alive) continue;
      if (avoidBosses && (r.tier === 'boss' || r.tier === 'miniboss')) continue;
      const dist = Math.hypot(r.x - state.world.x, r.y - state.world.y);
      if (dist > maxDist) continue;
      let score = dist;
      if (r.aggroed) score -= 95;
      if (preferQuest && wantedIds.has(r.monsterId)) score -= 240;
      if (score < bestScore) { bestScore = score; best = r; }
    }
    if (best) this.selectedTargetUid = best.uid;
    return best;
  }

  toggleSit() {
    const state = this.cb.getState();
    if (!state) return;
    this.sitting = !this.sitting;
    if (this.sitting) {
      this.clickTarget = null;
      sfx.sit();
      this.addFloatingText(state.world.x, state.world.y - 30, 'Resting (HP/SP Regen 5x)', '#7ef0a8', 12);
    }
    this.cb.onHudSync?.();
  }

  toggleAutoBot(forceVal = null) {
    const state = this.cb.getState();
    if (!state) return;
    const next = forceVal !== null ? !!forceVal : !state.bot.enabled;
    state.bot.enabled = next;
    this.botLeash = { x: state.world.x, y: state.world.y };
    if (next) {
      this.sitting = false;
      this.clickTarget = null;
      sfx.click();
      if (state.world.zoneId === 'town') {
        this.cb.onToast?.('Auto-Bot armed! Enter Emerald Meadow or warp to a hunting field to farm.', 'info');
      } else {
        addLog(state, `Auto-Bot ENABLED (${state.bot.mode.toUpperCase()} mode).`);
        this.cb.onToast?.('AUTO-BOT ON — Hunting nearby monsters!', 'ok');
      }
    } else {
      addLog(state, 'Auto-Bot DISABLED.');
      this.cb.onToast?.('AUTO-BOT OFF', 'info');
    }
    this.cb.onHudSync?.();
  }

  performDash() {
    const state = this.cb.getState();
    if (!state || this.dashCd > 0) return false;
    this.sitting = false;
    let dx = this.joy.x;
    let dy = this.joy.y;
    if (this.keys.has('ArrowLeft') || this.keys.has('KeyA')) dx -= 1;
    if (this.keys.has('ArrowRight') || this.keys.has('KeyD')) dx += 1;
    if (this.keys.has('ArrowUp') || this.keys.has('KeyW')) dy -= 1;
    if (this.keys.has('ArrowDown') || this.keys.has('KeyS')) dy += 1;
    if (dx === 0 && dy === 0) dx = this.facing;
    const len = Math.hypot(dx, dy) || 1;
    this.dashVec = { x: dx / len, y: dy / len };
    this.dashTimer = 0.22;
    this.dashCd = 2.0;
    sfx.dash();
    this.addFloatingText(state.world.x, state.world.y - 26, 'DASH!', '#7ae6ff', 13);
    return true;
  }

  useFlyWing() {
    const state = this.cb.getState();
    if (!state) return false;
    const map = MAPS[state.world.zoneId];
    if (!map) return false;
    if ((state.bag.stack.fly_wing || 0) <= 0) {
      sfx.fail();
      this.cb.onToast?.('Out of Fly Wings! Buy more at Kafra Merchant Aria.', 'err');
      return false;
    }
    removeStackItem(state, 'fly_wing', 1);
    // Find random walkable tile away from walls
    for (let tries = 0; tries < 40; tries++) {
      const gx = 2 + Math.floor(Math.random() * (MAP_W - 4));
      const gy = 2 + Math.floor(Math.random() * (MAP_H - 4));
      if (isTileWalkable(map.grid[gy][gx])) {
        state.world.x = gx * TILE_SIZE + TILE_SIZE / 2;
        state.world.y = gy * TILE_SIZE + TILE_SIZE / 2;
        this.pet.x = state.world.x - 24;
        this.pet.y = state.world.y + 12;
        this.syncMercenaries(true);
        this.clickTarget = null;
        this.selectedTargetUid = null;
        this.vfx.push({ kind: 'ring', x: state.world.x, y: state.world.y, radius: 58, color: '#9cf0ff', life: 0.45, maxLife: 0.45 });
        sfx.flyWing();
        addLog(state, `Used Fly Wing — teleported to (${gx}, ${gy}).`);
        this.cb.onHudSync?.();
        return true;
      }
    }
    return false;
  }

  getUnlockedActiveSkills(state) {
    const cls = CLASSES[state.hero.classId] || CLASSES.swordsman;
    return cls.skills.filter((sk) => sk.type === 'active' && (state.hero.skillLevels[sk.id] || 0) > 0);
  }

  performBasicAttack(explicitTarget = null) {
    const state = this.cb.getState();
    if (!state || this.basicCd > 0) return false;
    const map = MAPS[state.world.zoneId];
    if (!map || map.id === 'town') {
      return this.triggerNearestInteract();
    }

    this.sitting = false;
    const cls = CLASSES[state.hero.classId] || CLASSES.swordsman;
    const derived = computeDerivedStats(state);
    let target = explicitTarget || this.getSelectedTarget() || this.lockNearestTarget(false, false, 320);
    if (!target) {
      // Swing in facing direction visually
      this.attackAnim = 1.0;
      this.basicCd = 0.45;
      sfx.slash();
      this.vfx.push({ kind: 'slash', x: state.world.x + this.facing * 26, y: state.world.y, facing: this.facing, color: '#ffe599', life: 0.22, maxLife: 0.22 });
      return true;
    }

    const dist = Math.hypot(target.x - state.world.x, target.y - state.world.y);
    const maxRange = (cls.attackRange || 68) + (target.tier === 'boss' ? 24 : 10);
    if (dist > maxRange) {
      // Walk into attack range seamlessly!
      this.clickTarget = { x: target.x, y: target.y, interactRef: { kind: 'monster', obj: target } };
      return false;
    }

    this.facing = target.x >= state.world.x ? 1 : -1;
    this.attackAnim = 1.0;
    const hasteMult = this.buffs.haste > 0 ? 1.32 : 1.0;
    const aspdMult = 1 + (derived.aspd - 146) * 0.015;
    this.basicCd = Math.max(0.24, (cls.basicCd || 0.56) / (aspdMult * hasteMult));

    if (cls.isRanged) {
      sfx.arrow();
      const projCol = cls.id === 'mage' ? '#63d8ff' : cls.id === 'cleric' ? '#fff08a' : '#e6d7a8';
      this.projectiles.push({
        fromHero: true,
        x: state.world.x, y: state.world.y - 8,
        targetUid: target.uid,
        speed: 440,
        color: projCol,
        element: cls.id === 'cleric' ? 'holy' : cls.id === 'mage' ? 'lightning' : 'physical',
        stat: cls.id === 'mage' || cls.id === 'cleric' ? 'matk' : 'atk',
        power: 1.0,
        hits: 1,
        life: 1.4
      });
    } else {
      sfx.slash();
      this.vfx.push({ kind: 'slash', x: target.x, y: target.y - 4, facing: this.facing, color: cls.id === 'spellblade' ? '#70e8ff' : '#ffe599', life: 0.22, maxLife: 0.22 });
      this.applyHeroDamageToRoamer(target, {
        element: 'physical',
        stat: cls.id === 'spellblade' ? 'hybrid' : 'atk',
        power: 1.05,
        hits: 1,
        skillLv: 1
      });
    }
    return true;
  }

  castSkillSlot(slotIndex) {
    const state = this.cb.getState();
    if (!state) return false;
    const unlocked = this.getUnlockedActiveSkills(state);
    const sk = unlocked[slotIndex];
    if (!sk) {
      this.cb.onToast?.(`Skill Slot ${slotIndex + 1} locked — invest Skill Points in Skills (K)!`, 'info');
      return false;
    }
    return this.castSkill(sk);
  }

  castUltimate() {
    const state = this.cb.getState();
    if (!state) return false;
    if ((state.hero.ult || 0) < 100) {
      sfx.fail();
      this.cb.onToast?.(`Ultimate charging (${Math.floor(state.hero.ult || 0)}/100%)`, 'info');
      return false;
    }
    const cls = CLASSES[state.hero.classId] || CLASSES.swordsman;
    const ult = cls.ultimate;
    const target = this.getSelectedTarget() || this.lockNearestTarget(false, false, 360);
    const cx = target ? target.x : state.world.x;
    const cy = target ? target.y : state.world.y;

    this.sitting = false;
    state.hero.ult = 0;
    this.attackAnim = 1.0;
    this.screenShake = 0.35;
    sfx.ultimate();

    const elemCol = ELEMENTS[ult.element]?.color || '#ffe470';
    this.vfx.push({ kind: 'magicCircle', x: cx, y: cy, radius: ult.radius || 200, color: elemCol, life: 0.85, maxLife: 0.85 });
    this.addFloatingText(state.world.x, state.world.y - 44, `★ ${ult.name.toUpperCase()} ★`, '#ffe470', 16, true);
    addLog(state, `Unleashed Ultimate: ${ult.name}!`);

    if (ult.healPct) {
      const d = computeDerivedStats(state);
      const healAmt = Math.round(d.maxHp * ult.healPct);
      state.hero.hp = Math.min(d.maxHp, state.hero.hp + healAmt);
      this.addFloatingText(state.world.x, state.world.y - 24, `+${formatNum(healAmt)} HP`, '#63f09b', 16, true);
    }

    const rad = ult.radius || 210;
    for (const r of this.roamers) {
      if (!r.alive) continue;
      if (Math.hypot(r.x - cx, r.y - cy) <= rad) {
        this.applyHeroDamageToRoamer(r, {
          element: ult.element,
          stat: ult.stat,
          power: ult.power,
          hits: 2,
          bonusCrit: ult.bonusCrit || 15,
          lifesteal: ult.lifesteal || 0,
          status: ult.status,
          skillLv: 5
        });
      }
    }
    this.cb.onHudSync?.();
    return true;
  }

  castSkill(sk) {
    const state = this.cb.getState();
    if (!state || !sk) return false;
    const rem = this.skillCds[sk.id] || 0;
    if (rem > 0) return false;

    const derived = computeDerivedStats(state);
    if (state.hero.mp < sk.mp) {
      if (!state.bot.enabled) {
        sfx.fail();
        this.cb.onToast?.(`Not enough SP (${sk.mp} SP required)`, 'err');
      }
      return false;
    }

    const skLv = Math.max(1, state.hero.skillLevels[sk.id] || 1);
    const elemCol = ELEMENTS[sk.element]?.color || '#ffe470';

    // Self Buff / Heal Skills
    if (sk.target === 'self') {
      this.sitting = false;
      state.hero.mp -= sk.mp;
      this.skillCds[sk.id] = Math.max(1.2, sk.cd * (1 - derived.cdReduction));
      sfx.heal();
      this.vfx.push({ kind: 'ring', x: state.world.x, y: state.world.y, radius: 64, color: elemCol, life: 0.55, maxLife: 0.55 });
      if (sk.healPct) {
        const healAmt = Math.round(derived.maxHp * sk.healPct * (1 + (skLv - 1) * 0.12));
        state.hero.hp = Math.min(derived.maxHp, state.hero.hp + healAmt);
        this.addFloatingText(state.world.x, state.world.y - 26, `+${formatNum(healAmt)} HP`, '#63f09b', 16, true);
      }
      if (sk.shieldPct) {
        this.shieldHp = Math.round(derived.maxHp * sk.shieldPct * (1 + (skLv - 1) * 0.10));
        this.buffs.shield = 14;
      }
      if (sk.status) this.buffs[sk.status.id] = sk.status.duration || 10;
      if (sk.extraStatus) this.buffs[sk.extraStatus.id] = sk.extraStatus.duration || 10;
      this.addFloatingText(state.world.x, state.world.y - 42, sk.name, elemCol, 13);
      addLog(state, `Cast ${sk.name} (-${sk.mp} SP).`);
      this.cb.onHudSync?.();
      return true;
    }

    // Offensive Skills
    if (state.world.zoneId === 'town') return false;
    let target = this.getSelectedTarget() || this.lockNearestTarget(false, false, Math.max(240, sk.range + 60));
    if (!target) return false;

    const dist = Math.hypot(target.x - state.world.x, target.y - state.world.y);
    if (dist > (sk.range || 120) + 28) {
      // Auto move into range
      this.clickTarget = { x: target.x, y: target.y, interactRef: { kind: 'monster', obj: target } };
      return false;
    }

    this.sitting = false;
    state.hero.mp -= sk.mp;
    this.skillCds[sk.id] = Math.max(0.9, sk.cd * (1 - derived.cdReduction));
    this.facing = target.x >= state.world.x ? 1 : -1;
    this.attackAnim = 1.0;

    // Shadow Blink teleport directly beside target!
    if (sk.blink) {
      const map = MAPS[state.world.zoneId];
      const bx = target.x - this.facing * 26;
      const by = target.y;
      if (this.canWalkAt(map, bx, by)) {
        this.dashGhosts.push({ x: state.world.x, y: state.world.y, facing: this.facing, life: 0.32 });
        state.world.x = bx;
        state.world.y = by;
      }
    }

    if (sk.element === 'physical') sfx.slash();
    else sfx.magic();

    const cx = sk.target === 'all' && (sk.range || 0) <= 125 ? state.world.x : target.x;
    const cy = sk.target === 'all' && (sk.range || 0) <= 125 ? state.world.y : target.y;
    const rad = sk.radius || 80;

    if (sk.target === 'all') {
      this.vfx.push({ kind: 'magicCircle', x: cx, y: cy, radius: rad, color: elemCol, life: 0.62, maxLife: 0.62 });
      const hits = this.roamers.filter((r) => r.alive && Math.hypot(r.x - cx, r.y - cy) <= rad);
      if (!hits.includes(target) && target.alive) hits.push(target);
      for (const r of hits) {
        this.applyHeroDamageToRoamer(r, { ...sk, skillLv: skLv });
      }
    } else {
      this.vfx.push({ kind: 'impact', x: target.x, y: target.y, radius: rad * 0.7, color: elemCol, life: 0.36, maxLife: 0.36 });
      this.applyHeroDamageToRoamer(target, { ...sk, skillLv: skLv });
    }

    if (sk.healPct) {
      const healAmt = Math.round(derived.maxHp * sk.healPct);
      state.hero.hp = Math.min(derived.maxHp, state.hero.hp + healAmt);
      this.addFloatingText(state.world.x, state.world.y - 26, `+${formatNum(healAmt)}`, '#63f09b', 14);
    }
    this.addFloatingText(state.world.x, state.world.y - 42, `${sk.name}!`, elemCol, 12);
    this.cb.onHudSync?.();
    return true;
  }

  applyHeroDamageToRoamer(roamer, opts = {}, isMerc = false) {
    if (!roamer || !roamer.alive) return;
    const state = this.cb.getState();
    const m = MONSTERS[roamer.monsterId];
    if (!m) return;
    const derived = computeDerivedStats(state);
    const skLv = opts.skillLv || 1;
    const lvScale = 1 + (skLv - 1) * 0.14;
    const hits = opts.hits || 1;

    let baseOff = opts.stat === 'matk' ? derived.matk
      : opts.stat === 'hybrid' ? Math.round((derived.atk + derived.matk) * 0.62)
        : derived.atk;
    if (this.buffs.atkUp > 0) baseOff *= 1.28;
    if (isMerc) baseOff *= (opts.mercMult || 0.55);

    const rawDef = opts.stat === 'matk' ? m.stats.mdef : m.stats.def;
    const defEff = rawDef * (roamer.statuses.defDown ? 0.70 : 1.0) * (1 - (opts.ignoreDef || 0));
    const elemMult = getElementMultiplier(opts.element || 'physical', m.weak, m.resist);
    const critChance = Math.min(95, derived.crit + (opts.bonusCrit || 0) + (this.buffs.haste > 0 ? 12 : 0));

    let totalDmg = 0;
    for (let i = 0; i < hits; i++) {
      let dmg = Math.max(1, (baseOff * (opts.power || 1.0) * lvScale) - defEff * 0.42);
      if (opts.executeBonus && roamer.hp / roamer.maxHp < 0.5) dmg *= (1 + opts.executeBonus);
      dmg *= elemMult * (0.93 + Math.random() * 0.14);
      const isCrit = Math.random() * 100 < critChance;
      if (isCrit) dmg *= 1.72;
      dmg = Math.max(1, Math.round(dmg));
      totalDmg += dmg;

      // Cascading RO-style damage numbers!
      const color = isCrit ? '#ff3b30' : elemMult > 1.1 ? '#ffd84d' : isMerc ? '#9ad8ff' : '#ffffff';
      const label = isCrit ? `${formatNum(dmg)}!` : formatNum(dmg);
      this.addFloatingText(roamer.x, roamer.y - 24 - i * 16, label, color, isCrit ? 19 : 14, isCrit);
      if (isCrit && i === 0) sfx.crit();
      else if (i === 0) sfx.hit();
    }

    roamer.hp = Math.max(0, roamer.hp - totalDmg);
    roamer.hurtFlash = 0.16;
    if (!roamer.aggroed) {
      roamer.aggroed = true;
      roamer.aggroFlash = 1.6;
    }

    // Small knockback away from hero
    if (!roamer.stationary) {
      const ang = Math.atan2(roamer.y - state.world.y, roamer.x - state.world.x);
      roamer.knockVx = Math.cos(ang) * 90;
      roamer.knockVy = Math.sin(ang) * 90;
    }

    // Apply status effect
    if (opts.status && Math.random() < (opts.status.chance ?? 1.0)) {
      roamer.statuses[opts.status.id] = {
        dur: opts.status.duration || 5,
        dmg: Math.max(4, Math.round(roamer.maxHp * 0.04))
      };
    }

    // Farm Meter DPS + Ultimate Charge + Lifesteal
    this.farm.damage += totalDmg;
    if (!isMerc) {
      const ls = derived.lifesteal + (opts.lifesteal || 0);
      if (ls > 0) {
        const heal = Math.max(1, Math.round(totalDmg * ls));
        state.hero.hp = Math.min(derived.maxHp, state.hero.hp + heal);
      }
      const ultAdd = (6 + (hits > 1 ? 3 : 0)) * (1 + derived.ultGain);
      state.hero.ult = Math.min(100, (state.hero.ult || 0) + ultAdd);
    }

    if (roamer.hp <= 0) {
      this.handleMonsterDeath(roamer, m);
    }
  }

  handleMonsterDeath(roamer, m) {
    const state = this.cb.getState();
    const derived = computeDerivedStats(state);
    roamer.alive = false;
    roamer.aggroed = false;
    roamer.telegraph = null;
    roamer.statuses = {};
    roamer.respawnTimer = roamer.tier === 'boss' ? 45 : roamer.tier === 'miniboss' ? 28 : 9;
    if (this.selectedTargetUid === roamer.uid) this.selectedTargetUid = null;

    this.vfx.push({ kind: 'burst', x: roamer.x, y: roamer.y, color: m.colors?.[0] || '#ffd566', life: 0.42, maxLife: 0.42 });

    // Record Bestiary, Story Quest, Contracts
    recordMonsterDefeat(state, m);
    this.farm.kills += 1;

    // Award Base EXP & Job EXP immediately with iconic floating text!
    const { gained, gainedJob, leveled, jobLeveled } = awardExpAndLevelUp(state, m.exp, m.jobExp);
    this.farm.exp += gained;
    this.farm.jobExp += gainedJob;
    this.addFloatingText(state.world.x, state.world.y - 36, `EXP +${formatNum(gained)}  Job +${formatNum(gainedJob)}`, '#9eff8a', 12);

    if (leveled > 0) {
      this.levelUpVfx = 1.6;
      sfx.levelUp();
      this.addFloatingText(state.world.x, state.world.y - 60, `★ BASE LEVEL UP! Lv.${state.hero.lv} ★`, '#ffe566', 18, true);
      this.cb.onToast?.(`Base Level Up! Reached Lv.${state.hero.lv} (+${leveled * 4} Stat Points)`, 'ok');
    }
    if (jobLeveled > 0) {
      this.levelUpVfx = Math.max(this.levelUpVfx, 1.2);
      sfx.jobUp();
      this.addFloatingText(state.world.x, state.world.y - 78, `✦ JOB LEVEL UP! Job Lv.${state.hero.jobLv} ✦`, '#78e6ff', 15, true);
    }

    // Spawn Silver & Item Loot Drops on the ground (Pet / Hero collects!)
    const silverAmt = Math.max(1, Math.round(m.gold * (1 + derived.goldPct)));
    this.groundLoot.push({
      id: `lt_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      kind: 'silver',
      amount: silverAmt,
      rarity: 'common',
      x: roamer.x + (Math.random() - 0.5) * 26,
      y: roamer.y + (Math.random() - 0.5) * 20,
      life: 26
    });

    for (const d of m.drops || []) {
      if (Math.random() <= d.chance) {
        const base = ITEMS[d.itemId];
        if (!base) continue;
        this.groundLoot.push({
          id: `lt_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          kind: 'item',
          itemId: d.itemId,
          qty: d.qty || 1,
          rarity: base.rarity || 'common',
          x: roamer.x + (Math.random() - 0.5) * 38,
          y: roamer.y + (Math.random() - 0.5) * 28,
          life: 32
        });
      }
    }

    if (m.tier === 'boss') {
      addLog(state, `MVP Defeated! Vanquished ${m.name} (Lv.${m.lv})!`);
      this.cb.onToast?.(`MVP Defeated: ${m.name}!`, 'ok');
      this.cb.onQuickSave?.(true);
    }
    this.cb.onHudSync?.();
  }

  collectLoot(drop, byPet = false) {
    const state = this.cb.getState();
    if (drop.kind === 'silver') {
      state.hero.gold += drop.amount;
      state.statsLog.goldEarned += drop.amount;
      this.farm.silver += drop.amount;
      sfx.coin();
      this.addFloatingText(drop.x, drop.y - 16, `+${formatNum(drop.amount)} Silver`, '#ffd859', 12);
    } else if (drop.kind === 'item') {
      const base = ITEMS[drop.itemId];
      if (base) {
        addItemToBag(state, drop.itemId, drop.qty, { bonusAffixRoll: true });
        byPet ? sfx.petLoot() : sfx.coin();
        const col = RARITIES[base.rarity]?.color || '#ffffff';
        this.addFloatingText(drop.x, drop.y - 18, `${base.name} x${drop.qty}`, col, 12);
        addLog(state, `${byPet ? 'Pet looted' : 'Looted'} ${base.name} x${drop.qty}.`);
      }
    }
    this.cb.onHudSync?.();
  }

  damageHero(rawDmg, element = 'physical', status = null, attackerName = 'Monster') {
    const state = this.cb.getState();
    if (!state || this.dashTimer > 0) {
      this.addFloatingText(state.world.x, state.world.y - 26, 'DODGE!', '#78e6ff', 13);
      return;
    }
    this.sitting = false;
    const d = computeDerivedStats(state);
    const flee = Math.min(78, d.evade + (this.buffs.evade > 0 ? 45 : 0));
    if (Math.random() * 100 < flee) {
      this.addFloatingText(state.world.x, state.world.y - 26, 'MISS', '#d0e8ff', 13);
      return;
    }

    const defStat = element === 'physical' ? d.def : d.mdef;
    const defMult = this.buffs.defUp > 0 ? 1.35 : 1.0;
    let dmg = Math.max(1, Math.round((rawDmg - defStat * defMult * 0.45) * (0.92 + Math.random() * 0.16)));

    if (this.shieldHp > 0) {
      const abs = Math.min(this.shieldHp, dmg);
      this.shieldHp -= abs;
      dmg -= abs;
      if (this.shieldHp <= 0) delete this.buffs.shield;
    }

    if (dmg > 0) {
      state.hero.hp = Math.max(0, state.hero.hp - dmg);
      this.hurtFlash = 0.2;
      this.addFloatingText(state.world.x, state.world.y - 26, `-${formatNum(dmg)}`, '#ff5c5c', 15);
      sfx.hit();
    }

    if (status && Math.random() < (status.chance ?? 0.5)) {
      this.buffs[status.id] = status.duration || 4;
    }

    // Hero Defeat / Angel Grace Revive
    if (state.hero.hp <= 0) {
      if (this.buffs.revive > 0) {
        delete this.buffs.revive;
        state.hero.hp = Math.round(d.maxHp * 0.5);
        sfx.heal();
        this.addFloatingText(state.world.x, state.world.y - 40, 'ANGEL GRACE REVIVE!', '#ffef8a', 16, true);
        addLog(state, 'Angel Grace revived you with 50% HP!');
      } else {
        state.hero.hp = d.maxHp;
        state.hero.mp = d.maxMp;
        state.bot.enabled = false;
        this.buffs = {};
        this.shieldHp = 0;
        addLog(state, `Defeated by ${attackerName} — Resurrected in Valoria Forum.`);
        this.cb.onToast?.(`Defeated by ${attackerName}! Resurrected in Valoria Forum.`, 'err');
        this.enterZone('town', null, null, true);
      }
    }
    this.cb.onHudSync?.();
  }

  handleCanvasClick(canvasX, canvasY) {
    const state = this.cb.getState();
    if (!state) return;
    const worldX = canvasX / this.zoom + this.cam.x;
    const worldY = canvasY / this.zoom + this.cam.y;
    const map = MAPS[state.world.zoneId];
    if (!map) return;

    this.clickRipple = { x: worldX, y: worldY, life: 0.45 };
    this.sitting = false;
    sfx.unlock();

    // 1. Check NPC click
    for (const npc of map.npcs) {
      const nx = npc.x * TILE_SIZE + TILE_SIZE / 2;
      const ny = npc.y * TILE_SIZE + TILE_SIZE / 2;
      if (Math.hypot(worldX - nx, worldY - ny) < 34) {
        this.clickTarget = { x: nx, y: ny, interactRef: { kind: 'npc', obj: npc } };
        return;
      }
    }
    // 2. Check Monster click -> Lock target & Attack!
    for (const r of this.roamers) {
      if (!r.alive) continue;
      if (Math.hypot(worldX - r.x, worldY - r.y) < 38) {
        this.selectedTargetUid = r.uid;
        this.cb.onHudSync?.();
        this.performBasicAttack(r);
        return;
      }
    }
    // 3. Check Chest click
    for (const ch of map.chests) {
      if (state.world.openedChests[ch.id]) continue;
      const cx = ch.x * TILE_SIZE + TILE_SIZE / 2;
      const cy = ch.y * TILE_SIZE + TILE_SIZE / 2;
      if (Math.hypot(worldX - cx, worldY - cy) < 30) {
        this.clickTarget = { x: cx, y: cy, interactRef: { kind: 'chest', obj: ch } };
        return;
      }
    }
    // 4. Ground click -> Walk smoothly
    this.clickTarget = {
      x: Math.max(TILE_SIZE, Math.min((MAP_W - 1) * TILE_SIZE, worldX)),
      y: Math.max(TILE_SIZE, Math.min((MAP_H - 1) * TILE_SIZE, worldY)),
      interactRef: null
    };
  }

  canWalkAt(map, px, py) {
    const r = 11;
    const pts = [
      [px - r, py - r], [px + r, py - r],
      [px - r, py + r], [px + r, py + r]
    ];
    for (const [cx, cy] of pts) {
      const gx = Math.floor(cx / TILE_SIZE);
      const gy = Math.floor(cy / TILE_SIZE);
      if (gx < 0 || gy < 0 || gx >= MAP_W || gy >= MAP_H) return false;
      if (!isTileWalkable(map.grid[gy][gx])) return false;
    }
    return true;
  }

  triggerNearestInteract() {
    const state = this.cb.getState();
    if (!state) return false;
    const map = MAPS[state.world.zoneId];
    if (!map) return false;
    const px = state.world.x;
    const py = state.world.y;

    for (const npc of map.npcs) {
      if (Math.hypot(px - (npc.x * TILE_SIZE + TILE_SIZE / 2), py - (npc.y * TILE_SIZE + TILE_SIZE / 2)) < 68) {
        sfx.click();
        this.cb.onOpenNpc(npc);
        return true;
      }
    }
    if (map.waystone && Math.hypot(px - (map.waystone.x * TILE_SIZE + TILE_SIZE / 2), py - (map.waystone.y * TILE_SIZE + TILE_SIZE / 2)) < 64) {
      sfx.portal();
      this.cb.onOpenMap();
      return true;
    }
    if (map.shrine && Math.hypot(px - (map.shrine.x * TILE_SIZE + TILE_SIZE / 2), py - (map.shrine.y * TILE_SIZE + TILE_SIZE / 2)) < 64) {
      this.cb.onUseShrine();
      this.addFloatingText(px, py - 26, 'Full HP & SP Restored!', '#63f09b', 14);
      return true;
    }
    for (const ch of map.chests) {
      if (state.world.openedChests[ch.id]) continue;
      if (Math.hypot(px - (ch.x * TILE_SIZE + TILE_SIZE / 2), py - (ch.y * TILE_SIZE + TILE_SIZE / 2)) < 60) {
        this.cb.onOpenChest(ch);
        return true;
      }
    }
    const now = Date.now();
    for (const nd of map.nodes) {
      if ((state.world.nodeCooldowns[nd.id] || 0) > now) continue;
      if (Math.hypot(px - (nd.x * TILE_SIZE + TILE_SIZE / 2), py - (nd.y * TILE_SIZE + TILE_SIZE / 2)) < 60) {
        this.cb.onGatherNode(nd);
        return true;
      }
    }
    return false;
  }

  update(dt, canvasW, canvasH, modalOpen) {
    const state = this.cb.getState();
    if (!state) return;
    this.ensureLoaded();
    const map = MAPS[state.world.zoneId];
    if (!map) return;

    // Track FPS
    this._fpsFrames++;
    this._fpsAccum += dt;
    if (this._fpsAccum >= 0.5) {
      this.fps = Math.round(this._fpsFrames / this._fpsAccum);
      this._fpsFrames = 0;
      this._fpsAccum = 0;
    }

    const derived = computeDerivedStats(state);
    state.playtimeSec = (state.playtimeSec || 0) + dt;
    if ((state.hero.innBuffSec || 0) > 0) state.hero.innBuffSec = Math.max(0, state.hero.innBuffSec - dt);

    // Decay cooldowns & animations
    if (this.portalCooldown > 0) this.portalCooldown = Math.max(0, this.portalCooldown - dt);
    if (this.basicCd > 0) this.basicCd = Math.max(0, this.basicCd - dt);
    if (this.dashCd > 0) this.dashCd = Math.max(0, this.dashCd - dt);
    if (this.attackAnim > 0) this.attackAnim = Math.max(0, this.attackAnim - dt * 4.5);
    if (this.hurtFlash > 0) this.hurtFlash = Math.max(0, this.hurtFlash - dt);
    if (this.levelUpVfx > 0) this.levelUpVfx = Math.max(0, this.levelUpVfx - dt);
    if (this.screenShake > 0) this.screenShake = Math.max(0, this.screenShake - dt);
    if (this.botPotCd > 0) this.botPotCd = Math.max(0, this.botPotCd - dt);
    for (const k of Object.keys(this.skillCds)) {
      this.skillCds[k] = Math.max(0, this.skillCds[k] - dt);
      if (this.skillCds[k] <= 0) delete this.skillCds[k];
    }
    for (const k of Object.keys(this.buffs)) {
      this.buffs[k] -= dt;
      if (this.buffs[k] <= 0) {
        delete this.buffs[k];
        if (k === 'shield') this.shieldHp = 0;
      }
    }

    // Natural & Sit HP/SP Regen
    this.regenTick += dt;
    if (this.regenTick >= 1.0) {
      this.regenTick = 0;
      const mult = this.sitting ? 5.0 : (map.id === 'town' ? 3.5 : 1.0);
      const hpAdd = Math.max(1, Math.round(derived.maxHp * (0.018 * mult + (this.buffs.regen ? 0.06 : 0))));
      const mpAdd = Math.max(1, Math.round(derived.maxMp * (derived.mpRegen * mult)));
      if (state.hero.hp < derived.maxHp) state.hero.hp = Math.min(derived.maxHp, state.hero.hp + hpAdd);
      if (state.hero.mp < derived.maxMp) state.hero.mp = Math.min(derived.maxMp, state.hero.mp + mpAdd);
      if (this.sitting && (state.hero.hp < derived.maxHp || state.hero.mp < derived.maxMp)) {
        this.addFloatingText(state.world.x, state.world.y - 24, `+${hpAdd} HP  +${mpAdd} SP`, '#74f0b0', 11);
      }
    }

    // Movement input (manual overrides bot movement when held)
    let dx = 0, dy = 0;
    if (!modalOpen) {
      if (this.keys.has('ArrowLeft') || this.keys.has('KeyA')) dx -= 1;
      if (this.keys.has('ArrowRight') || this.keys.has('KeyD')) dx += 1;
      if (this.keys.has('ArrowUp') || this.keys.has('KeyW')) dy -= 1;
      if (this.keys.has('ArrowDown') || this.keys.has('KeyS')) dy += 1;
      if (Math.abs(this.joy.x) > 0.08 || Math.abs(this.joy.y) > 0.08) {
        dx += this.joy.x; dy += this.joy.y;
      }
    }
    if (dx !== 0 || dy !== 0) {
      this.clickTarget = null;
      this.sitting = false;
    }

    // Auto-Bot Brain (runs seamlessly even while browsing menus!)
    if (state.bot?.enabled && dx === 0 && dy === 0) {
      const botVec = this.updateAutoBot(dt, state, map, derived);
      if (botVec) { dx = botVec.dx; dy = botVec.dy; }
    } else if (dx === 0 && dy === 0 && this.clickTarget) {
      const cdx = this.clickTarget.x - state.world.x;
      const cdy = this.clickTarget.y - state.world.y;
      const dist = Math.hypot(cdx, cdy);
      const ref = this.clickTarget.interactRef;
      const cls = CLASSES[state.hero.classId] || CLASSES.swordsman;
      const stopDist = ref?.kind === 'monster' ? (cls.attackRange || 64) : ref ? 48 : 8;
      if (dist <= stopDist) {
        this.clickTarget = null;
        if (ref?.kind === 'npc') this.cb.onOpenNpc(ref.obj);
        else if (ref?.kind === 'chest' && !state.world.openedChests[ref.obj.id]) this.cb.onOpenChest(ref.obj);
        else if (ref?.kind === 'monster' && ref.obj.alive) this.performBasicAttack(ref.obj);
      } else {
        dx = cdx / dist;
        dy = cdy / dist;
      }
    }

    // Apply Dash or Normal Movement with smooth corner sliding
    let speed = derived.moveSpeed * (this.buffs.haste > 0 ? 1.26 : 1.0) * (this.buffs.evade > 0 ? 1.18 : 1.0);
    if (this.dashTimer > 0) {
      this.dashTimer = Math.max(0, this.dashTimer - dt);
      dx = this.dashVec.x; dy = this.dashVec.y;
      speed = derived.moveSpeed * 2.75;
      if (Math.random() < 0.55) {
        this.dashGhosts.push({ x: state.world.x, y: state.world.y, facing: this.facing, life: 0.24 });
      }
    }

    if (dx !== 0 || dy !== 0) {
      const len = Math.hypot(dx, dy);
      dx /= len; dy /= len;
      const stepX = dx * speed * dt;
      const stepY = dy * speed * dt;
      if (Math.abs(dx) > 0.05) this.facing = dx > 0 ? 1 : -1;

      if (this.canWalkAt(map, state.world.x + stepX, state.world.y)) {
        state.world.x += stepX;
      }
      if (this.canWalkAt(map, state.world.x, state.world.y + stepY)) {
        state.world.y += stepY;
      }
      this.walkPhase += dt * 11.5;
      this.stepTimer += dt;
      if (this.stepTimer >= 0.30) { this.stepTimer = 0; sfx.step(); }
    } else {
      this.walkPhase = 0;
    }

    // Check Portal Transitions
    if (this.portalCooldown <= 0) {
      for (const p of map.portals) {
        const px = p.x * TILE_SIZE + TILE_SIZE / 2;
        const py = p.y * TILE_SIZE + TILE_SIZE / 2;
        if (Math.hypot(state.world.x - px, state.world.y - py) < 28) {
          this.enterZone(p.toZone, p.toX, p.toY);
          return;
        }
      }
    }

    // Update Roaming Monsters, Aggro, Attacks & Boss Telegraphs
    this.updateMonsters(dt, state, map);

    // Update AI Mercenaries (F6-F9)
    this.updateMercenaries(dt, state, map, derived);

    // Update Auto-Loot Pet & Ground Loot Pickup
    this.updatePetAndLoot(dt, state);

    // Update Projectiles, VFX, Dash Ghosts, Particles & Floating Texts
    this.updateProjectilesAndVfx(dt, state);

    // Update nearest interact hint
    this.computeInteractHint(state, map);

    // Smooth camera
    const viewW = canvasW / this.zoom;
    const viewH = canvasH / this.zoom;
    const worldPxW = MAP_W * TILE_SIZE;
    const worldPxH = MAP_H * TILE_SIZE;
    let targetCamX = state.world.x - viewW / 2;
    let targetCamY = state.world.y - viewH / 2;
    targetCamX = Math.max(0, Math.min(Math.max(0, worldPxW - viewW), targetCamX));
    targetCamY = Math.max(0, Math.min(Math.max(0, worldPxH - viewH), targetCamY));
    this.cam.x += (targetCamX - this.cam.x) * Math.min(1, dt * 10);
    this.cam.y += (targetCamY - this.cam.y) * Math.min(1, dt * 10);
  }

  updateAutoBot(dt, state, map, derived) {
    const bot = state.bot;
    const hpPct = (state.hero.hp / Math.max(1, derived.maxHp)) * 100;
    const mpPct = (state.hero.mp / Math.max(1, derived.maxMp)) * 100;

    // 1. Emergency Fly Wing escape if HP critical
    if (hpPct < (bot.autoFlyWingPct || 16) && map.id !== 'town' && (state.bag.stack.fly_wing || 0) > 0 && this.botPotCd <= 0) {
      this.botPotCd = 2.0;
      this.useFlyWing();
      return null;
    }

    // 2. Auto Potions
    if (this.botPotCd <= 0) {
      if (hpPct < (bot.autoHpPct || 55)) {
        const hpId = ['hp_pot_s', 'hp_pot_m', 'hp_pot_l', 'hp_pot_max'].find((id) => (state.bag.stack[id] || 0) > 0);
        if (hpId) {
          this.botPotCd = 1.0;
          this.cb.onUseConsumable?.(hpId, true);
        }
      } else if (mpPct < (bot.autoMpPct || 35)) {
        const mpId = ['mp_pot_s', 'mp_pot_m', 'mp_pot_l'].find((id) => (state.bag.stack[id] || 0) > 0);
        if (mpId) {
          this.botPotCd = 1.0;
          this.cb.onUseConsumable?.(mpId, true);
        }
      }
    }

    if (map.id === 'town') return null;

    // 3. Auto Sit to rest if no monster aggroed and HP/SP below sit threshold
    const anyAggro = this.roamers.some((r) => r.alive && r.aggroed);
    if (!anyAggro && (hpPct < (bot.autoSitPct || 42) || mpPct < 25)) {
      this.sitting = true;
      return null;
    }
    if (this.sitting && hpPct >= 88 && mpPct >= 75) {
      this.sitting = false;
    }
    if (this.sitting) return null;

    // 4. Target Selection
    let target = this.getSelectedTarget();
    if (!target || (bot.avoidBosses && (target.tier === 'boss' || target.tier === 'miniboss'))) {
      const leashMax = bot.mode === 'leash' ? (bot.leashRadius || 360) : 900;
      target = this.lockNearestTarget(bot.mode === 'quest', bot.avoidBosses, leashMax);
    }
    if (!target) {
      // Return softly toward leash anchor while waiting for respawns
      if (this.botLeash) {
        const lx = this.botLeash.x - state.world.x;
        const ly = this.botLeash.y - state.world.y;
        const ld = Math.hypot(lx, ly);
        if (ld > 40) return { dx: lx / ld, dy: ly / ld };
      }
      return null;
    }

    const cls = CLASSES[state.hero.classId] || CLASSES.swordsman;
    const dist = Math.hypot(target.x - state.world.x, target.y - state.world.y);
    const desiredRange = (cls.attackRange || 64) - 6;

    // 5. Try Ultimate & Active Skills when within range
    if (bot.useUltimate && (state.hero.ult || 0) >= 100 && dist <= 200) {
      this.castUltimate();
      return null;
    }

    const unlocked = this.getUnlockedActiveSkills(state);
    for (let i = 0; i < Math.min(4, unlocked.length); i++) {
      if (!bot.useSkills?.[i]) continue;
      const sk = unlocked[i];
      if ((this.skillCds[sk.id] || 0) > 0 || state.hero.mp < sk.mp) continue;
      if (sk.target === 'self') {
        if (sk.healPct && hpPct < 72) { this.castSkill(sk); return null; }
        if (sk.shieldPct && this.shieldHp <= 0) { this.castSkill(sk); return null; }
        if (sk.status && !this.buffs[sk.status.id]) { this.castSkill(sk); return null; }
      } else if (dist <= (sk.range || 120) + 12) {
        this.castSkill(sk);
        return null;
      }
    }

    // 6. Basic attack if in range, else move toward target!
    if (dist <= desiredRange + (target.tier === 'boss' ? 24 : 10)) {
      this.performBasicAttack(target);
      return null;
    }
    return { dx: (target.x - state.world.x) / dist, dy: (target.y - state.world.y) / dist };
  }

  updateMonsters(dt, state, map) {
    const px = state.world.x;
    const py = state.world.y;
    const zonePool = getMonstersByZone(map.id);
    const normals = zonePool.filter((m) => m.tier === 'normal');
    const elites  = zonePool.filter((m) => m.tier === 'elite');

    this.dotTick += dt;
    const doDot = this.dotTick >= 1.0;
    if (doDot) this.dotTick = 0;

    for (const r of this.roamers) {
      if (!r.alive) {
        r.respawnTimer -= dt;
        if (r.respawnTimer <= 0) {
          if (r.tier === 'normal' && normals.length) {
            r.monsterId = normals[Math.floor(Math.random() * normals.length)].id;
          } else if (r.tier === 'elite' && elites.length) {
            r.monsterId = elites[Math.floor(Math.random() * elites.length)].id;
          }
          const mNew = MONSTERS[r.monsterId];
          r.x = r.anchorX; r.y = r.anchorY;
          r.hp = mNew.stats.hp; r.maxHp = mNew.stats.hp;
          r.alive = true; r.aggroed = false; r.statuses = {}; r.telegraph = null;
          this.vfx.push({ kind: 'ring', x: r.x, y: r.y, radius: 34, color: '#ffffff', life: 0.35, maxLife: 0.35 });
        }
        continue;
      }

      const m = MONSTERS[r.monsterId];
      if (!m) continue;
      if (r.hurtFlash > 0) r.hurtFlash = Math.max(0, r.hurtFlash - dt);
      if (r.aggroFlash > 0) r.aggroFlash = Math.max(0, r.aggroFlash - dt);

      // Status ticks (Burn / Poison / Bleed / Freeze / Stun)
      for (const sid of Object.keys(r.statuses)) {
        r.statuses[sid].dur -= dt;
        if (doDot && (sid === 'burn' || sid === 'poison' || sid === 'bleed')) {
          const d = r.statuses[sid].dmg || 5;
          r.hp = Math.max(0, r.hp - d);
          this.addFloatingText(r.x, r.y - 22, `${d}`, sid === 'poison' ? '#8ee642' : '#ff7b3b', 11);
          if (r.hp <= 0) { this.handleMonsterDeath(r, m); break; }
        }
        if (r.statuses[sid].dur <= 0) delete r.statuses[sid];
      }
      if (!r.alive) continue;

      // Knockback decay
      if (Math.hypot(r.knockVx, r.knockVy) > 5) {
        const nx = r.x + r.knockVx * dt;
        const ny = r.y + r.knockVy * dt;
        if (this.canWalkAt(map, nx, ny)) { r.x = nx; r.y = ny; }
        r.knockVx *= Math.pow(0.05, dt);
        r.knockVy *= Math.pow(0.05, dt);
      }

      // Skip AI while frozen/stunned
      if (r.statuses.freeze || r.statuses.stun) continue;

      // Boss Telegraphed AoE Slam!
      if (r.telegraph) {
        r.telegraph.timer -= dt;
        if (r.telegraph.timer <= 0) {
          const tg = r.telegraph;
          r.telegraph = null;
          this.vfx.push({ kind: 'magicCircle', x: tg.x, y: tg.y, radius: tg.radius, color: '#ff4747', life: 0.5, maxLife: 0.5 });
          this.screenShake = 0.22;
          if (Math.hypot(px - tg.x, py - tg.y) <= tg.radius) {
            this.damageHero(Math.round(m.stats.atk * (tg.skill.power || 1.6)), tg.skill.element, tg.skill.status, m.name);
          }
        }
        continue;
      }

      const distToHero = Math.hypot(px - r.x, py - r.y);
      const distFromAnchor = Math.hypot(r.x - r.anchorX, r.y - r.anchorY);

      // Aggro detection
      if (!r.aggroed && m.aggro && distToHero < (r.tier === 'boss' ? 195 : 135)) {
        r.aggroed = true;
        r.aggroFlash = 1.6;
      }
      // Leash reset if too far from anchor
      if (r.aggroed && (distToHero > 360 || distFromAnchor > 340)) {
        r.aggroed = false;
        r.hp = Math.min(r.maxHp, r.hp + Math.round(r.maxHp * 0.25));
      }

      if (r.aggroed) {
        r.facing = px >= r.x ? 1 : -1;
        r.atkTimer -= dt;
        r.skillTimer -= dt;

        // Boss/Mini-Boss telegraphed AoE
        if ((r.tier === 'boss' || r.tier === 'miniboss') && r.skillTimer <= 0 && distToHero < 190) {
          r.skillTimer = 5.5 + Math.random() * 2.5;
          const sk = m.skills[Math.floor(Math.random() * m.skills.length)] || { name: 'Slam', element: m.element, power: 1.55 };
          r.telegraph = { x: px, y: py, radius: r.tier === 'boss' ? 92 : 70, timer: 1.15, maxTimer: 1.15, skill: sk };
          sfx.bossWarn();
          this.addFloatingText(r.x, r.y - 44, `⚠ ${sk.name}!`, '#ff664d', 13, true);
          continue;
        }

        if (distToHero <= (m.atkRange || 54)) {
          if (r.atkTimer <= 0) {
            r.atkTimer = m.atkCd || 1.6;
            if (m.isRangedMob) {
              this.projectiles.push({
                fromHero: false,
                x: r.x, y: r.y - 6,
                targetX: px, targetY: py,
                speed: 240,
                color: ELEMENTS[m.element]?.color || '#ff7b54',
                dmg: m.stats.matk,
                element: m.element,
                attackerName: m.name,
                life: 1.8
              });
            } else {
              this.vfx.push({ kind: 'slash', x: px, y: py, facing: r.facing, color: '#ff7066', life: 0.2, maxLife: 0.2 });
              this.damageHero(m.stats.atk, m.element, m.skills[0]?.status, m.name);
            }
          }
        } else if (!r.stationary) {
          // Chase Hero
          const spd = (m.moveSpeed || 82) * dt;
          const mx = ((px - r.x) / distToHero) * spd;
          const my = ((py - r.y) / distToHero) * spd;
          if (this.canWalkAt(map, r.x + mx, r.y)) r.x += mx;
          if (this.canWalkAt(map, r.x, r.y + my)) r.y += my;
        }
      } else if (!r.stationary) {
        // Peaceful patrol near anchor
        r.aiTimer -= dt;
        if (r.aiTimer <= 0) {
          r.aiTimer = 1.6 + Math.random() * 2.4;
          if (distFromAnchor > 72) {
            const ang = Math.atan2(r.anchorY - r.y, r.anchorX - r.x);
            r.vx = Math.cos(ang) * 34; r.vy = Math.sin(ang) * 34;
          } else if (Math.random() < 0.6) {
            const ang = Math.random() * Math.PI * 2;
            r.vx = Math.cos(ang) * 28; r.vy = Math.sin(ang) * 28;
          } else { r.vx = 0; r.vy = 0; }
        }
        if (r.vx !== 0 || r.vy !== 0) {
          const nx = r.x + r.vx * dt;
          const ny = r.y + r.vy * dt;
          if (this.canWalkAt(map, nx, ny)) {
            r.x = nx; r.y = ny;
            if (Math.abs(r.vx) > 2) r.facing = r.vx > 0 ? 1 : -1;
          } else { r.vx = 0; r.vy = 0; }
        }
      }
    }
  }

  updateMercenaries(dt, state, map, derived) {
    const px = state.world.x;
    const py = state.world.y;
    const heroTarget = this.getSelectedTarget() || this.roamers.find((r) => r.alive && r.aggroed && Math.hypot(r.x - px, r.y - py) < 280);

    this.mercs.forEach((mc, idx) => {
      if (mc.cd > 0) mc.cd -= dt;
      if (mc.attackAnim > 0) mc.attackAnim = Math.max(0, mc.attackAnim - dt * 4.5);

      // Healer mercenary heals hero when HP < 72%!
      if (mc.def.healer && mc.cd <= 0 && state.hero.hp < derived.maxHp * 0.72) {
        mc.cd = 3.2;
        const heal = Math.round(derived.maxHp * 0.16);
        state.hero.hp = Math.min(derived.maxHp, state.hero.hp + heal);
        sfx.heal();
        this.vfx.push({ kind: 'ring', x: px, y: py, radius: 42, color: '#80f5b5', life: 0.4, maxLife: 0.4 });
        this.addFloatingText(px, py - 30, `+${formatNum(heal)} (Lyra)`, '#7cf5a8', 13);
        this.cb.onHudSync?.();
        return;
      }

      if (heroTarget && heroTarget.alive && map.id !== 'town') {
        const d = Math.hypot(heroTarget.x - mc.x, heroTarget.y - mc.y);
        mc.facing = heroTarget.x >= mc.x ? 1 : -1;
        if (d > mc.def.range) {
          const spd = 165 * dt;
          mc.x += ((heroTarget.x - mc.x) / d) * spd;
          mc.y += ((heroTarget.y - mc.y) / d) * spd;
          mc.walkPhase += dt * 10;
        } else if (mc.cd <= 0) {
          mc.cd = mc.def.cooldown;
          mc.attackAnim = 1.0;
          if (mc.def.range > 100) {
            this.projectiles.push({
              fromHero: true, isMerc: true, mercMult: mc.def.atkMult,
              x: mc.x, y: mc.y - 6, targetUid: heroTarget.uid,
              speed: 380, color: mc.def.healer ? '#fff28a' : '#70e2ff',
              element: mc.def.healer ? 'holy' : 'ice', stat: 'matk', power: 0.95, hits: 1, life: 1.2
            });
          } else {
            this.vfx.push({ kind: 'slash', x: heroTarget.x, y: heroTarget.y, facing: mc.facing, color: '#9cd8ff', life: 0.18, maxLife: 0.18 });
            this.applyHeroDamageToRoamer(heroTarget, { element: 'physical', stat: 'atk', power: 1.0, mercMult: mc.def.atkMult }, true);
          }
        }
      } else {
        // Follow hero in neat flank formation
        const ang = (idx * 1.45) + 2.55;
        const fx = px + Math.cos(ang) * 62;
        const fy = py + Math.sin(ang) * 56;
        const d = Math.hypot(fx - mc.x, fy - mc.y);
        if (d > 10) {
          const spd = Math.min(d, 195 * dt);
          mc.x += ((fx - mc.x) / d) * spd;
          mc.y += ((fy - mc.y) / d) * spd;
          mc.facing = fx >= mc.x ? 1 : -1;
          mc.walkPhase += dt * 9;
        } else {
          mc.walkPhase = 0;
        }
      }
    });
  }

  updatePetAndLoot(dt, state) {
    const px = state.world.x;
    const py = state.world.y;

    // Expire old loot & Hero direct pickup
    for (let i = this.groundLoot.length - 1; i >= 0; i--) {
      const drop = this.groundLoot[i];
      drop.life -= dt;
      if (drop.life <= 0) { this.groundLoot.splice(i, 1); continue; }
      if (Math.hypot(drop.x - px, drop.y - py) < 34) {
        this.collectLoot(drop, false);
        this.groundLoot.splice(i, 1);
      }
    }

    // Auto-Loot Poring Pet
    if (state.pet?.enabled !== false && state.bot?.autoLootPet !== false && this.groundLoot.length > 0) {
      let nearest = this.groundLoot[0];
      let nd = Math.hypot(nearest.x - this.pet.x, nearest.y - this.pet.y);
      for (const l of this.groundLoot) {
        const d = Math.hypot(l.x - this.pet.x, l.y - this.pet.y);
        if (d < nd) { nd = d; nearest = l; }
      }
      if (nd < 22) {
        const idx = this.groundLoot.indexOf(nearest);
        if (idx >= 0) {
          this.collectLoot(nearest, true);
          this.groundLoot.splice(idx, 1);
        }
      } else {
        const spd = 240 * dt;
        this.pet.x += ((nearest.x - this.pet.x) / nd) * spd;
        this.pet.y += ((nearest.y - this.pet.y) / nd) * spd;
      }
    } else {
      const tx = px - this.facing * 32;
      const ty = py + 16;
      const d = Math.hypot(tx - this.pet.x, ty - this.pet.y);
      if (d > 6) {
        const spd = Math.min(d, 175 * dt);
        this.pet.x += ((tx - this.pet.x) / d) * spd;
        this.pet.y += ((ty - this.pet.y) / d) * spd;
      }
    }
  }

  updateProjectilesAndVfx(dt, state) {
    // Projectiles
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      p.life -= dt;
      if (p.life <= 0) { this.projectiles.splice(i, 1); continue; }

      if (p.fromHero) {
        const target = this.roamers.find((r) => r.uid === p.targetUid && r.alive);
        if (!target) { this.projectiles.splice(i, 1); continue; }
        const dx = target.x - p.x;
        const dy = target.y - p.y;
        const d = Math.hypot(dx, dy);
        if (d < 20) {
          this.vfx.push({ kind: 'impact', x: target.x, y: target.y, radius: 26, color: p.color, life: 0.22, maxLife: 0.22 });
          this.applyHeroDamageToRoamer(target, p, !!p.isMerc);
          this.projectiles.splice(i, 1);
        } else {
          p.x += (dx / d) * p.speed * dt;
          p.y += (dy / d) * p.speed * dt;
        }
      } else {
        const dx = p.targetX - p.x;
        const dy = p.targetY - p.y;
        const d = Math.hypot(dx, dy);
        if (Math.hypot(state.world.x - p.x, state.world.y - p.y) < 22) {
          this.damageHero(p.dmg, p.element, null, p.attackerName);
          this.projectiles.splice(i, 1);
        } else if (d < 10) {
          this.projectiles.splice(i, 1);
        } else {
          p.x += (dx / d) * p.speed * dt;
          p.y += (dy / d) * p.speed * dt;
        }
      }
    }

    for (let i = this.vfx.length - 1; i >= 0; i--) {
      this.vfx[i].life -= dt;
      if (this.vfx[i].life <= 0) this.vfx.splice(i, 1);
    }
    for (let i = this.dashGhosts.length - 1; i >= 0; i--) {
      this.dashGhosts[i].life -= dt;
      if (this.dashGhosts[i].life <= 0) this.dashGhosts.splice(i, 1);
    }
    if (this.clickRipple) {
      this.clickRipple.life -= dt;
      if (this.clickRipple.life <= 0) this.clickRipple = null;
    }
    for (const pt of this.particles) {
      pt.x += pt.vx * dt; pt.y += pt.vy * dt;
      if (pt.x < 0) pt.x = MAP_W * TILE_SIZE;
      if (pt.x > MAP_W * TILE_SIZE) pt.x = 0;
      if (pt.y < 0) pt.y = MAP_H * TILE_SIZE;
      if (pt.y > MAP_H * TILE_SIZE) pt.y = 0;
    }
    for (let i = this.floatingTexts.length - 1; i >= 0; i--) {
      const ft = this.floatingTexts[i];
      ft.x += ft.vx * dt;
      ft.y += ft.vy * dt;
      ft.vy *= Math.pow(0.25, dt);
      ft.life -= dt;
      if (ft.life <= 0) this.floatingTexts.splice(i, 1);
    }
  }

  computeInteractHint(state, map) {
    const px = state.world.x, py = state.world.y;
    let hint = null;
    for (const npc of map.npcs) {
      if (Math.hypot(px - (npc.x * TILE_SIZE + TILE_SIZE / 2), py - (npc.y * TILE_SIZE + TILE_SIZE / 2)) < 68) {
        hint = `[E] Talk to ${npc.name}`; break;
      }
    }
    if (!hint && map.waystone && Math.hypot(px - (map.waystone.x * TILE_SIZE + TILE_SIZE / 2), py - (map.waystone.y * TILE_SIZE + TILE_SIZE / 2)) < 64) {
      hint = `[E] Open World Warp (${map.waystone.label})`;
    }
    if (!hint && map.shrine && Math.hypot(px - (map.shrine.x * TILE_SIZE + TILE_SIZE / 2), py - (map.shrine.y * TILE_SIZE + TILE_SIZE / 2)) < 64) {
      hint = `[E] Use ${map.shrine.label}`;
    }
    if (!hint) {
      for (const ch of map.chests) {
        if (state.world.openedChests[ch.id]) continue;
        if (Math.hypot(px - (ch.x * TILE_SIZE + TILE_SIZE / 2), py - (ch.y * TILE_SIZE + TILE_SIZE / 2)) < 60) {
          hint = `[E] Open ${ch.label}`; break;
        }
      }
    }
    if (!hint) {
      const now = Date.now();
      for (const nd of map.nodes) {
        if ((state.world.nodeCooldowns[nd.id] || 0) > now) continue;
        if (Math.hypot(px - (nd.x * TILE_SIZE + TILE_SIZE / 2), py - (nd.y * TILE_SIZE + TILE_SIZE / 2)) < 60) {
          hint = `[E] Gather ${nd.label}`; break;
        }
      }
    }
    this.interactHint = hint;
  }

  // ============================================================================
  // RENDER 60 FPS PIXEL-ART WORLD + COMBAT VFX + DAMAGE NUMBERS
  // ============================================================================
  render(ctx, canvasW, canvasH, time) {
    const state = this.cb.getState();
    if (!state) return;
    const map = MAPS[state.world.zoneId];
    if (!map) return;

    ctx.imageSmoothingEnabled = false;
    ctx.fillStyle = '#0e1629';
    ctx.fillRect(0, 0, canvasW, canvasH);

    const shakeX = this.screenShake > 0 ? (Math.random() - 0.5) * 8 : 0;
    const shakeY = this.screenShake > 0 ? (Math.random() - 0.5) * 8 : 0;

    ctx.save();
    ctx.scale(this.zoom, this.zoom);
    ctx.translate(-Math.round(this.cam.x) + shakeX, -Math.round(this.cam.y) + shakeY);

    const viewW = canvasW / this.zoom;
    const viewH = canvasH / this.zoom;
    const startCol = Math.max(0, Math.floor(this.cam.x / TILE_SIZE) - 1);
    const endCol   = Math.min(MAP_W - 1, Math.ceil((this.cam.x + viewW) / TILE_SIZE) + 1);
    const startRow = Math.max(0, Math.floor(this.cam.y / TILE_SIZE) - 1);
    const endRow   = Math.min(MAP_H - 1, Math.ceil((this.cam.y + viewH) / TILE_SIZE) + 1);

    for (let r = startRow; r <= endRow; r++) {
      for (let c = startCol; c <= endCol; c++) {
        drawTile(ctx, map.grid[r][c], c, r, c * TILE_SIZE, r * TILE_SIZE, map.id, time, map.grid);
      }
    }

    // Click ripple & Auto-Bot Leash Circle (subtle)
    if (this.clickRipple) {
      const p = 1 - this.clickRipple.life / 0.45;
      ctx.strokeStyle = `rgba(255,228,112,${1 - p})`;
      ctx.lineWidth = 2.2;
      ctx.beginPath(); ctx.arc(this.clickRipple.x, this.clickRipple.y, 8 + p * 22, 0, Math.PI * 2); ctx.stroke();
    }

    // Portals
    for (const p of map.portals) {
      const px = p.x * TILE_SIZE + TILE_SIZE / 2;
      const py = p.y * TILE_SIZE + TILE_SIZE / 2;
      drawPortal(ctx, px, py, time);
      this.drawTag(ctx, px, py - 30, p.label, '#ffe899');
    }

    // Boss Telegraph Danger Rings (drawn underneath sprites)
    for (const r of this.roamers) {
      if (r.alive && r.telegraph) {
        const tg = r.telegraph;
        const pct = 1 - tg.timer / tg.maxTimer;
        ctx.fillStyle = `rgba(235,45,45,${0.18 + pct * 0.25})`;
        ctx.beginPath(); ctx.arc(tg.x, tg.y, tg.radius, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = '#ff4d4d';
        ctx.lineWidth = 2.5;
        ctx.beginPath(); ctx.arc(tg.x, tg.y, tg.radius, 0, Math.PI * 2); ctx.stroke();
        ctx.fillStyle = 'rgba(255,80,60,0.32)';
        ctx.beginPath(); ctx.arc(tg.x, tg.y, tg.radius * pct, 0, Math.PI * 2); ctx.fill();
      }
    }

    // Ground Loot Pouches & Silver Coins
    for (const drop of this.groundLoot) {
      drawGroundLoot(ctx, drop, time);
    }

    // Selected Target Ground Reticle
    const sel = this.getSelectedTarget();
    if (sel) {
      ctx.strokeStyle = '#ffd84d';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.ellipse(sel.x, sel.y + 16, 22 + Math.sin(time * 0.01) * 2, 9, 0, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Collect Y-sorted drawable entities for crisp 2.5D depth!
    const drawables = [];
    for (const pr of map.props || []) {
      const x = pr.x * TILE_SIZE + TILE_SIZE / 2;
      const y = pr.y * TILE_SIZE + TILE_SIZE / 2;
      drawables.push({ y, fn: () => drawProp(ctx, pr, x, y, time) });
    }
    if (map.waystone) {
      const wx = map.waystone.x * TILE_SIZE + TILE_SIZE / 2;
      const wy = map.waystone.y * TILE_SIZE + TILE_SIZE / 2;
      drawables.push({ y: wy, fn: () => { drawWaystone(ctx, wx, wy, time); this.drawTag(ctx, wx, wy - 36, 'Warp Pillar', '#8fe8ff'); } });
    }
    if (map.shrine) {
      const sx = map.shrine.x * TILE_SIZE + TILE_SIZE / 2;
      const sy = map.shrine.y * TILE_SIZE + TILE_SIZE / 2;
      drawables.push({ y: sy, fn: () => { drawShrine(ctx, sx, sy, time); this.drawTag(ctx, sx, sy - 26, 'Holy Fountain', '#7ef5c8'); } });
    }
    for (const ch of map.chests) {
      const cx = ch.x * TILE_SIZE + TILE_SIZE / 2;
      const cy = ch.y * TILE_SIZE + TILE_SIZE / 2;
      const opened = !!state.world.openedChests[ch.id];
      drawables.push({ y: cy, fn: () => { drawChest(ctx, cx, cy, opened); if (!opened) this.drawTag(ctx, cx, cy - 22, ch.label, '#ffe47d'); } });
    }
    const now = Date.now();
    for (const nd of map.nodes) {
      if ((state.world.nodeCooldowns[nd.id] || 0) > now) continue;
      const nx = nd.x * TILE_SIZE + TILE_SIZE / 2;
      const ny = nd.y * TILE_SIZE + TILE_SIZE / 2;
      drawables.push({ y: ny, fn: () => { drawGatherNode(ctx, nx, ny, time); this.drawTag(ctx, nx, ny - 20, nd.label, '#84f5c6'); } });
    }
    for (const npc of map.npcs) {
      const nx = npc.x * TILE_SIZE + TILE_SIZE / 2;
      const ny = npc.y * TILE_SIZE + TILE_SIZE / 2;
      drawables.push({ y: ny, fn: () => { drawNpc(ctx, nx, ny, 38, npc, time); this.drawTag(ctx, nx, ny + 26, npc.name, '#ffefb0'); } });
    }

    // Roaming Monsters
    for (const r of this.roamers) {
      if (!r.alive) continue;
      const m = MONSTERS[r.monsterId];
      if (!m) continue;
      drawables.push({
        y: r.y,
        fn: () => {
          drawMonster(ctx, r.x, r.y, 40, m, { time, facing: r.facing, hurtFlash: r.hurtFlash, frozen: !!r.statuses.freeze });
          // Live HP bar directly under/over monster (just like Screenshot 1!)
          const bw = m.tier === 'boss' ? 64 : m.tier === 'miniboss' ? 52 : 38;
          const by = r.y + (m.tier === 'boss' ? 28 : 20);
          ctx.fillStyle = 'rgba(10,16,30,0.85)';
          ctx.fillRect(Math.round(r.x - bw / 2 - 1), Math.round(by - 1), bw + 2, 6);
          const pct = Math.max(0, r.hp / Math.max(1, r.maxHp));
          ctx.fillStyle = m.tier === 'boss' ? '#ff9933' : '#e63c48';
          ctx.fillRect(Math.round(r.x - bw / 2), Math.round(by), Math.round(bw * pct), 4);

          if (m.tier === 'boss' || m.tier === 'miniboss' || r.uid === this.selectedTargetUid || r.aggroed) {
            const label = m.tier === 'boss' ? `👑 MVP ${m.name}` : m.tier === 'miniboss' ? `⭐ ${m.name}` : `${m.name} Lv.${m.lv}`;
            const col = m.tier === 'boss' ? '#ffd859' : m.tier === 'miniboss' ? '#ff9f54' : '#ffffff';
            this.drawTag(ctx, r.x, by + 16, label, col);
          }
          if (r.aggroed && r.aggroFlash > 0) {
            drawAggroBubble(ctx, r.x + 14, r.y - 34, time);
          }
        }
      });
    }

    // Mercenaries (F6-F9)
    for (const mc of this.mercs) {
      drawables.push({
        y: mc.y,
        fn: () => {
          drawHero(ctx, mc.x, mc.y, 38, mc.def.classId, {
            palette: mc.def.palette, facing: mc.facing, walkPhase: mc.walkPhase, attackAnim: mc.attackAnim, time
          });
          this.drawTag(ctx, mc.x, mc.y + 24, mc.def.name, '#9ed8ff');
        }
      });
    }

    // Pet Sprite
    drawables.push({
      y: this.pet.y,
      fn: () => drawPet(ctx, this.pet.x, this.pet.y, time, this.groundLoot.length > 0)
    });

    // Dash Afterimages
    for (const g of this.dashGhosts) {
      drawables.push({
        y: g.y - 1,
        fn: () => {
          ctx.save();
          ctx.globalAlpha = g.life * 2.2;
          drawHero(ctx, g.x, g.y, 44, state.hero.classId, { facing: g.facing, time });
          ctx.restore();
        }
      });
    }

    // Hero Sprite + Ragnarok Nameplate + Level Up Pillar!
    drawables.push({
      y: state.world.y,
      fn: () => {
        drawHero(ctx, state.world.x, state.world.y, 44, state.hero.classId, {
          facing: this.facing,
          walkPhase: this.walkPhase,
          attackAnim: this.attackAnim,
          sitting: this.sitting,
          hurtFlash: this.hurtFlash,
          hasShield: this.shieldHp > 0,
          hasAtkBuff: (this.buffs.atkUp || 0) > 0,
          time
        });
        // Iconic Ragnarok Hero HP/SP tiny overhead bar when in field
        if (map.id !== 'town') {
          const d = computeDerivedStats(state);
          const bx = Math.round(state.world.x - 22);
          const by = Math.round(state.world.y + 21);
          ctx.fillStyle = 'rgba(10,16,30,0.85)';
          ctx.fillRect(bx - 1, by - 1, 46, 9);
          ctx.fillStyle = '#4be368';
          ctx.fillRect(bx, by, Math.round(44 * (state.hero.hp / Math.max(1, d.maxHp))), 3);
          ctx.fillStyle = '#3da8ff';
          ctx.fillRect(bx, by + 4, Math.round(44 * (state.hero.mp / Math.max(1, d.maxMp))), 3);
        }
        const badge = state.bot?.enabled ? `⚔ ${state.hero.name} [AUTO]` : `${state.hero.name}`;
        this.drawTag(ctx, state.world.x, state.world.y + 39, badge, state.bot?.enabled ? '#ffe875' : '#ffffff');

        // Golden Angel-Wing Level-Up Pillar!
        if (this.levelUpVfx > 0) {
          const a = Math.min(1, this.levelUpVfx);
          const grad = ctx.createLinearGradient(state.world.x, state.world.y - 160, state.world.x, state.world.y + 24);
          grad.addColorStop(0, 'rgba(255,245,170,0)');
          grad.addColorStop(0.5, `rgba(255,228,110,${a * 0.55})`);
          grad.addColorStop(1, `rgba(255,245,200,${a * 0.85})`);
          ctx.fillStyle = grad;
          ctx.fillRect(state.world.x - 28, state.world.y - 160, 56, 184);
        }
      }
    });

    drawables.sort((a, b) => a.y - b.y);
    for (const d of drawables) d.fn();

    // Projectiles
    for (const p of this.projectiles) {
      ctx.save();
      ctx.fillStyle = p.color;
      ctx.shadowColor = p.color;
      ctx.shadowBlur = 10;
      ctx.beginPath(); ctx.arc(p.x, p.y, 5.5, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath(); ctx.arc(p.x, p.y, 2.5, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    }

    // Skill & Impact VFX
    for (const v of this.vfx) {
      const p = 1 - v.life / v.maxLife;
      ctx.save();
      ctx.globalAlpha = Math.max(0, 1 - p);
      if (v.kind === 'slash') {
        ctx.translate(v.x, v.y);
        ctx.scale(v.facing || 1, 1);
        ctx.strokeStyle = v.color;
        ctx.lineWidth = 6 * (1 - p);
        ctx.beginPath(); ctx.arc(0, 0, 26 + p * 12, -1.1, 1.1); ctx.stroke();
      } else if (v.kind === 'ring' || v.kind === 'impact') {
        ctx.strokeStyle = v.color;
        ctx.lineWidth = 3.5;
        ctx.beginPath(); ctx.arc(v.x, v.y, 12 + p * (v.radius || 50), 0, Math.PI * 2); ctx.stroke();
      } else if (v.kind === 'magicCircle') {
        ctx.translate(v.x, v.y);
        ctx.rotate(p * 2.2);
        const rad = v.radius * (0.65 + p * 0.35);
        ctx.fillStyle = `${v.color}28`;
        ctx.beginPath(); ctx.arc(0, 0, rad, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = v.color;
        ctx.lineWidth = 3;
        ctx.beginPath(); ctx.arc(0, 0, rad, 0, Math.PI * 2); ctx.stroke();
        ctx.beginPath(); ctx.arc(0, 0, rad * 0.72, 0, Math.PI * 2); ctx.stroke();
        // Hexagram rune inside magic circle
        for (let i = 0; i < 6; i++) {
          const a1 = (i * Math.PI) / 3;
          const a2 = ((i + 2) * Math.PI) / 3;
          ctx.beginPath();
          ctx.moveTo(Math.cos(a1) * rad * 0.9, Math.sin(a1) * rad * 0.9);
          ctx.lineTo(Math.cos(a2) * rad * 0.9, Math.sin(a2) * rad * 0.9);
          ctx.stroke();
        }
      } else if (v.kind === 'burst') {
        for (let i = 0; i < 8; i++) {
          const ang = (i * Math.PI) / 4;
          ctx.fillStyle = v.color;
          ctx.fillRect(v.x + Math.cos(ang) * p * 34 - 3, v.y + Math.sin(ang) * p * 34 - 3, 6, 6);
        }
      }
      ctx.restore();
    }

    // Weather / Biome Particles
    const pKind = THEME_COLORS[map.id]?.particle;
    for (const pt of this.particles) {
      ctx.fillStyle = pKind === 'snow' ? `rgba(255,255,255,${pt.alpha})`
        : pKind === 'ember' ? `rgba(255,140,50,${pt.alpha})`
        : pKind === 'void' ? `rgba(205,115,255,${pt.alpha})`
        : pKind === 'sparkle' ? `rgba(120,235,255,${pt.alpha})`
        : pKind === 'sand' ? `rgba(255,220,145,${pt.alpha})`
        : `rgba(255,248,185,${pt.alpha * 0.8})`;
      ctx.beginPath(); ctx.arc(pt.x, pt.y, pt.size, 0, Math.PI * 2); ctx.fill();
    }

    // Bold Outlined Ragnarok Damage Numbers & Loot Popups!
    for (const ft of this.floatingTexts) {
      const a = Math.min(1, ft.life / (ft.maxLife * 0.45));
      ctx.save();
      ctx.globalAlpha = a;
      ctx.font = `900 ${ft.size || 14}px "Plus Jakarta Sans", "Noto Sans Thai", sans-serif`;
      ctx.textAlign = 'center';
      ctx.lineJoin = 'round';
      ctx.strokeStyle = 'rgba(12,10,18,0.94)';
      ctx.lineWidth = ft.big ? 5 : 3.5;
      ctx.strokeText(ft.text, ft.x, ft.y);
      ctx.fillStyle = ft.color;
      ctx.fillText(ft.text, ft.x, ft.y);
      ctx.restore();
    }

    ctx.restore();

    // Subtle biome atmosphere tint
    const amb = THEME_COLORS[map.id]?.ambient;
    if (amb) {
      ctx.fillStyle = amb;
      ctx.fillRect(0, 0, canvasW, canvasH);
    }

    // Bottom-center Interact Prompt Pill
    if (this.interactHint) {
      ctx.save();
      ctx.font = '700 13px "Plus Jakarta Sans", sans-serif';
      const tw = ctx.measureText(this.interactHint).width;
      const bw = tw + 30;
      const bx = (canvasW - bw) / 2;
      const by = canvasH - 86;
      ctx.fillStyle = 'rgba(18,32,68,0.92)';
      ctx.strokeStyle = '#dfb14d';
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.roundRect(bx, by, bw, 32, 8); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#fff3c9';
      ctx.textAlign = 'center';
      ctx.fillText(this.interactHint, canvasW / 2, by + 20);
      ctx.restore();
    }
  }

  drawTag(ctx, x, y, text, color = '#ffffff') {
    ctx.save();
    ctx.font = '700 11px "Plus Jakarta Sans", "Noto Sans Thai", sans-serif';
    ctx.textAlign = 'center';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = 'rgba(10,14,26,0.92)';
    ctx.lineWidth = 3.2;
    ctx.strokeText(text, Math.round(x), Math.round(y));
    ctx.fillStyle = color;
    ctx.fillText(text, Math.round(x), Math.round(y));
    ctx.restore();
  }

  renderMinimap(miniCtx, mw, mh) {
    const state = this.cb.getState();
    if (!state) return;
    const map = MAPS[state.world.zoneId];
    if (!map) return;
    const pal = THEME_COLORS[map.id] || THEME_COLORS.meadow;
    const tw = mw / MAP_W;
    const th = mh / MAP_H;

    miniCtx.clearRect(0, 0, mw, mh);
    for (let r = 0; r < MAP_H; r++) {
      for (let c = 0; c < MAP_W; c++) {
        const t = map.grid[r][c];
        miniCtx.fillStyle = t === 3 ? pal.water : t === 4 ? pal.tree : t === 5 ? pal.wall : t === 7 ? pal.roof : t === 1 ? pal.road : t === 8 ? pal.floor : pal.ground;
        miniCtx.fillRect(c * tw, r * th, Math.ceil(tw), Math.ceil(th));
      }
    }
    for (const p of map.portals) {
      miniCtx.fillStyle = '#5ee8ff';
      miniCtx.fillRect(p.x * tw - 2, p.y * th - 2, 5, 5);
    }
    for (const npc of map.npcs) {
      miniCtx.fillStyle = '#ffe169';
      miniCtx.fillRect(npc.x * tw - 1.5, npc.y * th - 1.5, 4, 4);
    }
    for (const r of this.roamers) {
      if (!r.alive) continue;
      miniCtx.fillStyle = r.tier === 'boss' ? '#ff3b3b' : r.tier === 'miniboss' ? '#ff9436' : '#ff6b7a';
      const sz = r.tier === 'boss' ? 5 : 3;
      miniCtx.fillRect((r.x / TILE_SIZE) * tw - sz / 2, (r.y / TILE_SIZE) * th - sz / 2, sz, sz);
    }
    const hx = (state.world.x / TILE_SIZE) * tw;
    const hy = (state.world.y / TILE_SIZE) * th;
    miniCtx.fillStyle = '#47ff85';
    miniCtx.strokeStyle = '#0e172a';
    miniCtx.lineWidth = 1.5;
    miniCtx.beginPath(); miniCtx.arc(hx, hy, 3.8, 0, Math.PI * 2); miniCtx.fill(); miniCtx.stroke();
  }
}
