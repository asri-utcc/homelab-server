// Valoria Online — 60 FPS Real-Time Ragnarok Action World, Live Overworld Combat, Auto-Bot, Mercenaries, Pet & Farm Meter

import { MAPS, MAP_W, MAP_H, TILE_SIZE, ZONE_MAP, THEME_COLORS, isTileWalkable } from '../data/maps.js';
import { MONSTERS, ELITE_AFFIXES, getMonstersByZone } from '../data/monsters.js';
import { CLASSES, MERCENARIES, ELEMENTS, getElementMultiplier } from '../data/classes.js';
import { ITEMS, RARITIES } from '../data/items.js';
import { STORY_QUESTS, CONTRACT_TEMPLATES } from '../data/quests.js';
import { formatNum } from '../data/i18n.js';
import {
  computeDerivedStats, addItemToBag, removeStackItem,
  awardExpAndLevelUp, recordMonsterDefeat, addLog
} from './state.js';
import {
  drawWorldGround, drawStructure, drawTree, getBakedMap,
  drawProp, drawHero, drawNpc, drawMonster, drawPet,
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
    this.dir = 'down';
    this.walkPhase = 0;
    this.stepTimer = 0;
    this.cam = { x: 0, y: 0 };
    this.zoom = 1.0;

    // Hero real-time combat states
    this.sitting = false;
    this.attackAnim = 0;
    this.castAnim = 0;
    this.hurtFlash = 0;
    this.basicCd = 0;
    this.dashCd = 0;
    this.dashTimer = 0;
    this.dashVec = { x: 0, y: 0 };
    this.dashGhosts = [];
    this.skillCds = {}; // skillId -> seconds remaining
    this.buffs = {};    // statusId -> seconds remaining
    this.classStacks = 0;
    this.classStackTimer = 0;
    this.shieldHp = 0;
    this.regenTick = 0;
    this.dotTick = 0;
    this.levelUpVfx = 0;

    // World entities
    this.roamers = [];
    this.selectedTargetUid = null;
    this.projectiles = [];
    this.vfx = [];
    this.hazards = []; // ground poison/lava/frost pools from special monsters
    this.groundLoot = [];
    this.particles = [];
    this.floatingTexts = [];
    this.mercs = []; // active mercenary instances
    this.pet = { x: 0, y: 0, targetLootId: null };

    // Bot & Farm Meter
    this.botLeash = null; // { x, y }
    this.botThinkTimer = 0;
    this.botPotCd = 0;
    this.botPath = [];
    this.botPathTargetUid = null;
    this.botPathTimer = 0;
    this.botStuckPos = null;
    this.botStuckTime = 0;
    this.botBlacklist = new Map();
    this.botStatusText = '';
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
    this.hazards = [];
    this.groundLoot = [];
    this.floatingTexts = [];
    this.sitting = false;
    this.portalCooldown = 0.85;
    this.currentZoneId = map.id;
    this.botLeash = { x: sx, y: sy };
    this.botPath = [];
    this.botPathTargetUid = null;
    this.botBlacklist.clear();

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

    const makeRoamer = (uid, m, ax, ay, stationary = false) => {
      const affix = m.tier === 'elite'
        ? ELITE_AFFIXES[Math.floor(Math.random() * ELITE_AFFIXES.length)]
        : null;
      const maxHp = Math.round(m.stats.hp * (affix?.hpMult || 1.0));
      return {
        uid,
        monsterId: m.id,
        tier: m.tier,
        affix,
        anchorX: ax, anchorY: ay,
        x: ax, y: ay,
        vx: 0, vy: 0,
        knockVx: 0, knockVy: 0,
        facing: 1,
        hp: maxHp,
        maxHp,
        guard: m.guardMax || 0,
        guardMax: m.guardMax || 0,
        breakTimer: 0,
        aggroed: false,
        aggroFlash: 0,
        hurtFlash: 0,
        atkAnim: 0,
        enraged: false,
        atkTimer: 0.6 + Math.random() * 0.8,
        skillTimer: 3.2 + Math.random() * 2.4,
        telegraph: null, // { shape: 'circle'|'line', x, y, x2, y2, radius, width, timer, maxTimer, skill }
        statuses: {}, // { burn: { dur, dmg }, freeze: { dur }, ... }
        aiTimer: 1 + Math.random() * 2,
        respawnTimer: 0,
        alive: true,
        stationary
      };
    };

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
      const isElite = idx % 6 === 5;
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

  lockNearestTarget(preferQuest = false, avoidBosses = false, maxDist = 560, preferBoss = false) {
    const state = this.cb.getState();
    if (!state) return null;
    const now = Date.now();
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
      if ((this.botBlacklist.get(r.uid) || 0) > now) continue;
      if (avoidBosses && (r.tier === 'boss' || r.tier === 'miniboss')) continue;
      const dist = Math.hypot(r.x - state.world.x, r.y - state.world.y);
      if (dist > maxDist) continue;
      let score = dist;
      if (r.aggroed) score -= 115;
      if (preferQuest && wantedIds.has(r.monsterId)) score -= 280;
      if (preferBoss && (r.tier === 'boss' || r.tier === 'miniboss' || r.tier === 'elite')) score -= 320;
      if (score < bestScore) { bestScore = score; best = r; }
    }
    if (best) this.selectedTargetUid = best.uid;
    return best;
  }

  // Lightweight grid BFS pathfinder (routes cleanly around rivers, cliffs, walls & structures!)
  findTilePath(map, startPxX, startPxY, goalPxX, goalPxY, maxVisited = 460) {
    const sx = Math.floor(startPxX / TILE_SIZE);
    const sy = Math.floor(startPxY / TILE_SIZE);
    const gx = Math.floor(goalPxX / TILE_SIZE);
    const gy = Math.floor(goalPxY / TILE_SIZE);
    if (sx === gx && sy === gy) return [];
    if (gx < 0 || gy < 0 || gx >= MAP_W || gy >= MAP_H) return null;

    // Fast straight-line check first (avoids BFS when line of sight is completely clear!)
    const steps = Math.ceil(Math.hypot(goalPxX - startPxX, goalPxY - startPxY) / 22);
    let clear = true;
    for (let i = 1; i < steps; i++) {
      const t = i / steps;
      if (!this.canWalkAt(map, startPxX + (goalPxX - startPxX) * t, startPxY + (goalPxY - startPxY) * t)) {
        clear = false; break;
      }
    }
    if (clear) return [{ x: goalPxX, y: goalPxY }];

    const startKey = sy * MAP_W + sx;
    const goalKey = gy * MAP_W + gx;
    const queue = [startKey];
    const cameFrom = new Map([[startKey, -1]]);
    const dirs = [[1,0],[-1,0],[0,1],[0,-1]];
    let visited = 0;
    let found = false;
    let closestKey = startKey;
    let closestDist = Math.hypot(gx - sx, gy - sy);

    let head = 0;
    while (head < queue.length && visited < maxVisited) {
      const cur = queue[head++];
      visited++;
      if (cur === goalKey) { found = true; break; }
      const cx = cur % MAP_W;
      const cy = (cur - cx) / MAP_W;
      for (const [dx, dy] of dirs) {
        const nx = cx + dx, ny = cy + dy;
        if (nx < 1 || ny < 1 || nx >= MAP_W - 1 || ny >= MAP_H - 1) continue;
        const nk = ny * MAP_W + nx;
        if (cameFrom.has(nk)) continue;
        if (!isTileWalkable(map.grid[ny][nx])) continue;
        cameFrom.set(nk, cur);
        queue.push(nk);
        const d = Math.hypot(gx - nx, gy - ny);
        if (d < closestDist) { closestDist = d; closestKey = nk; }
      }
    }

    const endKey = found ? goalKey : (closestDist < Math.hypot(gx - sx, gy - sy) - 1.5 ? closestKey : -1);
    if (endKey < 0) return null;

    const raw = [];
    let k = endKey;
    while (k !== -1 && k !== startKey) {
      const rx = k % MAP_W;
      const ry = (k - rx) / MAP_W;
      raw.push({ x: rx * TILE_SIZE + TILE_SIZE / 2, y: ry * TILE_SIZE + TILE_SIZE / 2 });
      k = cameFrom.get(k);
    }
    raw.reverse();
    return raw;
  }

  applyBotPreset(presetId) {
    const state = this.cb.getState();
    if (!state) return;
    const b = state.bot;
    b.preset = presetId;
    if (presetId === 'quest') {
      b.mode = 'quest'; b.avoidBosses = false; b.autoDodge = true; b.autoKite = true; b.smartSkills = true;
      b.autoHpPct = 55; b.autoMpPct = 35; b.autoSitPct = 40; b.autoFlyWingPct = 16;
    } else if (presetId === 'safe') {
      b.mode = 'leash'; b.avoidBosses = true; b.autoDodge = true; b.autoKite = true; b.smartSkills = true;
      b.autoHpPct = 70; b.autoMpPct = 45; b.autoSitPct = 55; b.autoFlyWingPct = 26;
    } else if (presetId === 'boss') {
      b.mode = 'boss'; b.avoidBosses = false; b.autoDodge = true; b.autoKite = true; b.smartSkills = true;
      b.autoHpPct = 65; b.autoMpPct = 40; b.autoSitPct = 35; b.autoFlyWingPct = 12;
    } else {
      b.preset = 'balanced'; b.mode = 'nearest'; b.avoidBosses = true; b.autoDodge = true; b.autoKite = true; b.smartSkills = true;
      b.autoHpPct = 55; b.autoMpPct = 35; b.autoSitPct = 42; b.autoFlyWingPct = 18;
    }
    this.cb.onHudSync?.();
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
      const projCol = cls.id === 'mage' ? '#63d8ff' : cls.id === 'cleric' ? '#fff08a' : '#f2df9e';
      const projStyle = cls.id === 'ranger' ? 'arrow' : cls.id === 'cleric' ? 'holy' : 'bolt';
      this.projectiles.push({
        fromHero: true,
        style: projStyle,
        x: state.world.x, y: state.world.y - 10,
        targetUid: target.uid,
        speed: cls.id === 'ranger' ? 520 : 460,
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
    const page = state.hero.skillPage || 0;
    const sk = unlocked[page * 4 + slotIndex];
    if (!sk) {
      this.cb.onToast?.(`Skill Slot ${slotIndex + 1} (P${page + 1}) locked — unlock more skills in Skills (K)!`, 'info');
      return false;
    }
    return this.castSkill(sk);
  }

  toggleSkillPage() {
    const state = this.cb.getState();
    if (!state) return;
    state.hero.skillPage = (state.hero.skillPage || 0) === 0 ? 1 : 0;
    sfx.click();
    this.cb.onHudSync?.();
  }

  gainClassStack(state, target = null) {
    const cls = CLASSES[state.hero.classId];
    if (!cls?.trait) return;
    const maxS = cls.trait.maxStacks || 5;
    this.classStackTimer = 10.0;
    this.classStacks = Math.min(maxS, this.classStacks + 1);
    if (this.classStacks >= maxS && target && target.alive) {
      this.classStacks = 1;
      const tid = cls.trait.id;
      const elemCol = tid === 'valor' ? '#ff6438' : tid === 'resonance' ? '#66d9ff' : tid === 'focus' ? '#b6f066'
        : tid === 'venom' ? '#c866ff' : tid === 'radiance' ? '#ffe875' : '#63e8ff';
      this.addFloatingText(state.world.x, state.world.y - 54, `✦ ${cls.trait.name.toUpperCase()}!`, elemCol, 13, true);
      if (tid === 'radiance') {
        const d = computeDerivedStats(state);
        const h = Math.round(d.maxHp * 0.14);
        state.hero.hp = Math.min(d.maxHp, state.hero.hp + h);
        this.vfx.push({ kind: 'sanctum', x: state.world.x, y: state.world.y, radius: 75, color: '#ffe875', life: 0.55, maxLife: 0.55 });
        this.addFloatingText(state.world.x, state.world.y - 28, `+${formatNum(h)} HP`, '#63f09b', 14);
      } else {
        const vfxKind = tid === 'overload' ? 'lightning' : tid === 'valor' ? 'fireBurst' : tid === 'venom' ? 'venomNova' : 'magicCircle';
        this.vfx.push({ kind: vfxKind, x: target.x, y: target.y, radius: 110, color: elemCol, life: 0.5, maxLife: 0.5 });
        for (const r of this.roamers) {
          if (r.alive && Math.hypot(r.x - target.x, r.y - target.y) <= 115) {
            this.applyHeroDamageToRoamer(r, { element: tid === 'venom' ? 'poison' : tid === 'overload' ? 'lightning' : 'physical', stat: tid === 'resonance' ? 'matk' : 'atk', power: 0.85, hits: 1, noStack: true }, false);
          }
        }
      }
    }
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
    const vfxKind = sk.vfx || (sk.target === 'all' ? 'magicCircle' : 'impact');

    // Self Buff / Heal Skills
    if (sk.target === 'self') {
      this.sitting = false;
      this.castAnim = 0.45;
      state.hero.mp -= sk.mp;
      this.skillCds[sk.id] = Math.max(1.2, sk.cd * (1 - derived.cdReduction));
      sfx.heal();
      this.vfx.push({ kind: 'sanctum', x: state.world.x, y: state.world.y, radius: 74, color: elemCol, life: 0.65, maxLife: 0.65 });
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
      this.gainClassStack(state, null);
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
    const resCdBonus = (state.hero.classId === 'mage' ? this.classStacks * 0.03 : 0);
    this.skillCds[sk.id] = Math.max(0.85, sk.cd * (1 - Math.min(0.55, derived.cdReduction + resCdBonus)));
    this.facing = target.x >= state.world.x ? 1 : -1;
    this.dir = 'side';
    this.attackAnim = 1.0;
    this.castAnim = 0.35;

    // Shadow Blink teleport directly beside target!
    if (sk.blink) {
      const map = MAPS[state.world.zoneId];
      const bx = target.x - this.facing * 26;
      const by = target.y;
      if (this.canWalkAt(map, bx, by)) {
        this.dashGhosts.push({ x: state.world.x, y: state.world.y, facing: this.facing, dir: this.dir, life: 0.32 });
        state.world.x = bx;
        state.world.y = by;
      }
    }

    if (sk.element === 'physical') sfx.slash();
    else sfx.magic();

    const cx = sk.target === 'all' && (sk.range || 0) <= 135 ? state.world.x : target.x;
    const cy = sk.target === 'all' && (sk.range || 0) <= 135 ? state.world.y : target.y;
    const rad = sk.radius || 80;

    if (sk.target === 'all') {
      this.vfx.push({ kind: vfxKind, x: cx, y: cy, radius: rad, color: elemCol, life: 0.72, maxLife: 0.72, seed: Math.random() * 999 });
      if (vfxKind === 'meteor' || vfxKind === 'blizzard' || vfxKind === 'holyBeam') this.screenShake = Math.max(this.screenShake, 0.16);
      const hits = this.roamers.filter((r) => r.alive && Math.hypot(r.x - cx, r.y - cy) <= rad);
      if (!hits.includes(target) && target.alive) hits.push(target);
      for (const r of hits) {
        this.applyHeroDamageToRoamer(r, { ...sk, skillLv: skLv });
      }
    } else {
      this.vfx.push({ kind: vfxKind, x: target.x, y: target.y, radius: Math.max(54, rad), color: elemCol, life: 0.48, maxLife: 0.48, facing: this.facing, seed: Math.random() * 999 });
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

    const rawDef = (opts.stat === 'matk' ? m.stats.mdef : m.stats.def) * (roamer.affix?.defMult || 1.0);
    const defEff = rawDef * (roamer.statuses.defDown ? 0.70 : 1.0) * (1 - (opts.ignoreDef || 0));
    const elemMult = getElementMultiplier(opts.element || 'physical', m.weak, m.resist);
    const breakMult = roamer.breakTimer > 0 ? 1.35 : 1.0;
    const critChance = Math.min(95, derived.crit + (opts.bonusCrit || 0) + (this.buffs.haste > 0 ? 12 : 0));

    let totalDmg = 0;
    for (let i = 0; i < hits; i++) {
      let dmg = Math.max(1, (baseOff * (opts.power || 1.0) * lvScale) - defEff * 0.48);
      if (opts.executeBonus && roamer.hp / roamer.maxHp < 0.5) dmg *= (1 + opts.executeBonus);
      dmg *= elemMult * breakMult * (0.93 + Math.random() * 0.14);
      const isCrit = Math.random() * 100 < critChance;
      if (isCrit) dmg *= 1.72;
      dmg = Math.max(1, Math.round(dmg));
      totalDmg += dmg;

      // Cascading fiery RO/Lumivara stacking damage numbers!
      const color = isCrit ? '#ff4a2e' : elemMult > 1.1 ? '#ffd84d' : elemMult < 0.9 ? '#94a3b8' : isMerc ? '#9ad8ff' : '#ffffff';
      const suffix = elemMult > 1.1 && i === 0 ? '!' : '';
      const label = `${formatNum(dmg)}${suffix}`;
      this.addFloatingText(roamer.x, roamer.y - 26 - i * 18, label, color, isCrit ? 20 : 14, isCrit);
      if (isCrit && i === 0) sfx.crit();
      else if (i === 0) sfx.hit();
    }
    if (!isMerc && !opts.noStack) this.gainClassStack(state, roamer);

    // Guard / Stagger Break Gauge on Elites, Mini-Bosses & MVP Bosses!
    if (roamer.guardMax > 0 && roamer.breakTimer <= 0 && !isMerc) {
      const chip = elemMult > 1.1 ? 2.0 : (opts.power || 1) >= 1.3 ? 1.0 : 0.45;
      roamer.guard = Math.max(0, roamer.guard - chip);
      if (roamer.guard <= 0) {
        roamer.breakTimer = 3.6;
        roamer.telegraph = null; // Interrupts boss/elite cast!
        this.screenShake = Math.max(this.screenShake, 0.18);
        sfx.crit();
        this.vfx.push({ kind: 'ring', x: roamer.x, y: roamer.y, radius: 74, color: '#ffe566', life: 0.48, maxLife: 0.48 });
        this.addFloatingText(roamer.x, roamer.y - 54, '💥 GUARD BREAK! +35% DMG', '#ffe866', 14, true);
      }
    }

    roamer.hp = Math.max(0, roamer.hp - totalDmg);
    roamer.hurtFlash = 0.16;
    if (!roamer.aggroed) {
      roamer.aggroed = true;
      roamer.aggroFlash = 1.6;
      // Social Pack-Assist: alert 1 nearby pack buddy (never whole map) for dynamic fights!
      if (m.packLink && roamer.tier === 'normal') {
        let linked = 0;
        for (const other of this.roamers) {
          if (other === roamer || !other.alive || other.aggroed || other.tier !== 'normal') continue;
          if (Math.hypot(other.x - roamer.x, other.y - roamer.y) < 118) {
            other.aggroed = true;
            other.aggroFlash = 1.4;
            if (++linked >= 1) break;
          }
        }
      }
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
          isCard: !!d.isCard || base.type === 'card',
          rarity: base.rarity || 'common',
          x: roamer.x + (Math.random() - 0.5) * 38,
          y: roamer.y + (Math.random() - 0.5) * 28,
          life: d.isCard ? 60 : 32
        });
        if (d.isCard || base.type === 'card') {
          this.cb.onToast?.(`🃏 RARE CARD DROP: ${base.name}!`, 'ok');
          sfx.levelUp();
        }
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
    if (this.castAnim > 0) this.castAnim = Math.max(0, this.castAnim - dt);
    if (this.classStackTimer > 0) {
      this.classStackTimer -= dt;
      if (this.classStackTimer <= 0) this.classStacks = 0;
    }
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
      if (Math.abs(dx) > Math.abs(dy) * 0.85) {
        this.dir = 'side';
        this.facing = dx > 0 ? 1 : -1;
      } else {
        this.dir = dy < 0 ? 'up' : 'down';
      }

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
    const px = state.world.x;
    const py = state.world.y;

    // 1. Emergency Fly Wing escape if HP critical
    if (hpPct < (bot.autoFlyWingPct || 16) && map.id !== 'town' && (state.bag.stack.fly_wing || 0) > 0 && this.botPotCd <= 0) {
      this.botPotCd = 2.0;
      this.botStatusText = 'Escape!';
      this.useFlyWing();
      return null;
    }

    // 2. Smart Tiered Auto Potions (biggest pot in emergency <28%, smallest adequate pot otherwise!)
    if (this.botPotCd <= 0) {
      if (hpPct < (bot.autoHpPct || 55)) {
        const hpOrder = hpPct < 28
          ? ['hp_pot_max', 'hp_pot_l', 'hp_pot_m', 'hp_pot_s']
          : ['hp_pot_s', 'hp_pot_m', 'hp_pot_l', 'hp_pot_max'];
        const hpId = hpOrder.find((id) => (state.bag.stack[id] || 0) > 0);
        if (hpId) {
          this.botPotCd = 0.9;
          this.cb.onUseConsumable?.(hpId, true);
        }
      } else if (mpPct < (bot.autoMpPct || 35)) {
        const mpId = ['mp_pot_s', 'mp_pot_m', 'mp_pot_l'].find((id) => (state.bag.stack[id] || 0) > 0);
        if (mpId) {
          this.botPotCd = 0.9;
          this.cb.onUseConsumable?.(mpId, true);
        }
      }
    }

    if (map.id === 'town') {
      this.botStatusText = 'Standby (Town)';
      return null;
    }

    // 3. Smart Auto-Dodge: Dash or Sidestep OUT of red telegraphs & poison hazards!
    if (bot.autoDodge !== false) {
      let dangerX = null, dangerY = null, dangerR = 0;
      for (const r of this.roamers) {
        if (!r.alive || !r.telegraph) continue;
        const tg = r.telegraph;
        if (tg.shape === 'line') {
          const distLine = this.pointToSegDist(px, py, tg.x, tg.y, tg.x2, tg.y2);
          if (distLine <= (tg.width || 36) + 12) {
            // Perpendicular evade vector!
            const ldx = tg.x2 - tg.x, ldy = tg.y2 - tg.y;
            const len = Math.hypot(ldx, ldy) || 1;
            const perpX = -ldy / len, perpY = ldx / len;
            const candA = { x: px + perpX * 64, y: py + perpY * 64 };
            const sign = this.canWalkAt(map, candA.x, candA.y) ? 1 : -1;
            if (this.dashCd <= 0 && tg.timer < 0.72) {
              this.dashVec = { x: perpX * sign, y: perpY * sign };
              this.dashTimer = 0.22; this.dashCd = 2.0;
              sfx.dash();
              this.addFloatingText(px, py - 30, 'SMART DODGE!', '#7ae6ff', 12);
              return null;
            }
            this.botStatusText = 'Dodging!';
            return { dx: perpX * sign, dy: perpY * sign };
          }
        } else if (Math.hypot(px - tg.x, py - tg.y) <= tg.radius + 10) {
          dangerX = tg.x; dangerY = tg.y; dangerR = tg.radius;
          if (this.dashCd <= 0 && tg.timer < 0.68) {
            const ang = Math.atan2(py - tg.y, px - tg.x);
            const evX = Math.cos(ang), evY = Math.sin(ang);
            if (this.canWalkAt(map, px + evX * 48, py + evY * 48)) {
              this.dashVec = { x: evX, y: evY };
              this.dashTimer = 0.22; this.dashCd = 2.0;
              sfx.dash();
              this.addFloatingText(px, py - 30, 'SMART DODGE!', '#7ae6ff', 12);
              return null;
            }
          }
          break;
        }
      }
      if (dangerX === null) {
        for (const hz of this.hazards) {
          if (Math.hypot(px - hz.x, py - hz.y) <= hz.radius + 8) {
            dangerX = hz.x; dangerY = hz.y; dangerR = hz.radius; break;
          }
        }
      }
      if (dangerX !== null) {
        this.botStatusText = 'Dodging!';
        const baseAng = Math.atan2(py - dangerY, px - dangerX);
        for (const off of [0, 0.65, -0.65, 1.3, -1.3, Math.PI]) {
          const ex = Math.cos(baseAng + off), ey = Math.sin(baseAng + off);
          if (this.canWalkAt(map, px + ex * 28, py + ey * 28)) {
            return { dx: ex, dy: ey };
          }
        }
      }
    }

    // 4. Auto Sit to rest if no monster aggroed and HP/SP below sit threshold
    const anyAggro = this.roamers.some((r) => r.alive && r.aggroed);
    if (!anyAggro && (hpPct < (bot.autoSitPct || 42) || mpPct < 25)) {
      this.sitting = true;
      this.botStatusText = 'Resting';
      return null;
    }
    if (this.sitting && hpPct >= 88 && mpPct >= 75) {
      this.sitting = false;
    }
    if (this.sitting) { this.botStatusText = 'Resting'; return null; }

    // 5. Smart Target Selection (respects Quest / Boss / Leash / Blacklist)
    let target = this.getSelectedTarget();
    if (!target
      || (bot.avoidBosses && (target.tier === 'boss' || target.tier === 'miniboss'))
      || (this.botBlacklist.get(target.uid) || 0) > Date.now()) {
      const leashMax = bot.mode === 'leash' ? (bot.leashRadius || 360) : 1100;
      target = this.lockNearestTarget(bot.mode === 'quest', bot.avoidBosses, leashMax, bot.mode === 'boss');
    }
    if (!target) {
      this.botStatusText = 'Patrolling';
      if (this.botLeash) {
        const ld = Math.hypot(this.botLeash.x - px, this.botLeash.y - py);
        if (ld > 46) return this.steerAlongPath(dt, map, px, py, this.botLeash.x, this.botLeash.y, '_leash');
      }
      return null;
    }

    const cls = CLASSES[state.hero.classId] || CLASSES.swordsman;
    const dist = Math.hypot(target.x - px, target.y - py);
    const desiredRange = (cls.attackRange || 64) - 6;

    // Count nearby monsters clustered around target for smart AoE & Ultimate decisions
    const clusterCount = this.roamers.reduce((acc, r) => (
      r.alive && Math.hypot(r.x - target.x, r.y - target.y) <= 135 ? acc + 1 : acc
    ), 0);

    // 6. Smart Ultimate: fire on Elites/Mini-Bosses/Bosses, packs (2+), or healthy mobs (>40% HP)!
    if (bot.useUltimate && (state.hero.ult || 0) >= 100 && dist <= 220) {
      const worthUlt = !bot.smartSkills
        || target.tier !== 'normal'
        || clusterCount >= 2
        || (target.hp / Math.max(1, target.maxHp)) > 0.45;
      if (worthUlt) {
        this.botStatusText = 'Ultimate!';
        this.castUltimate();
        return null;
      }
    }

    // 7. Smart Skill Rotation (Self-Buffs/Heals -> AoE on Packs -> Single-Target Nukes)
    const unlocked = this.getUnlockedActiveSkills(state);
    const readySkills = [];
    for (let i = 0; i < Math.min(7, unlocked.length); i++) {
      if (bot.useSkills?.[i] === false) continue;
      const sk = unlocked[i];
      if ((this.skillCds[sk.id] || 0) > 0 || state.hero.mp < sk.mp) continue;
      readySkills.push(sk);
    }

    // Self heals / shields / buffs first
    for (const sk of readySkills) {
      if (sk.target !== 'self') continue;
      if (sk.healPct && hpPct < 68) { this.castSkill(sk); return null; }
      if (sk.shieldPct && this.shieldHp <= 0 && dist < 240) { this.castSkill(sk); return null; }
      if (sk.status && !this.buffs[sk.status.id] && dist < 260) { this.castSkill(sk); return null; }
    }

    // Offensive skills sorted by situational priority
    const offSkills = readySkills.filter((sk) => sk.target !== 'self' && dist <= (sk.range || 120) + 14);
    if (offSkills.length > 0) {
      if (bot.smartSkills !== false) {
        offSkills.sort((a, b) => {
          const score = (s) => {
            let sc = (s.power || 1) * (s.hits || 1);
            if (s.target === 'all' && clusterCount >= 2) sc += 2.5;
            if (s.target === 'single' && clusterCount === 1) sc += 0.8;
            if (s.executeBonus && target.hp / target.maxHp < 0.5) sc += 2.0;
            if (s.status?.id === 'defDown' && !target.statuses.defDown && target.tier !== 'normal') sc += 2.2;
            return sc;
          };
          return score(b) - score(a);
        });
      }
      this.botStatusText = `Casting ${offSkills[0].name}`;
      this.castSkill(offSkills[0]);
      return null;
    }

    // 8. Ranged Kiting: if Archer/Mage and melee enemy gets too close (< 96px), step back while shooting!
    if (bot.autoKite !== false && cls.isRanged && dist < 96 && target.aggroed && this.basicCd > 0.08) {
      const ang = Math.atan2(py - target.y, px - target.x);
      for (const off of [0, 0.55, -0.55, 1.1, -1.1]) {
        const kx = Math.cos(ang + off), ky = Math.sin(ang + off);
        if (this.canWalkAt(map, px + kx * 26, py + ky * 26)) {
          this.botStatusText = 'Kiting';
          return { dx: kx, dy: ky };
        }
      }
    }

    // 9. Basic attack if in range, else navigate cleanly via obstacle-aware BFS path!
    if (dist <= desiredRange + (target.tier === 'boss' ? 24 : 10)) {
      this.botStatusText = 'Fighting';
      this.botStuckTime = 0;
      this.performBasicAttack(target);
      return null;
    }

    this.botStatusText = 'Hunting';
    return this.steerAlongPath(dt, map, px, py, target.x, target.y, target.uid);
  }

  steerAlongPath(dt, map, px, py, tx, ty, targetUid) {
    // Stuck detector: if barely moved in 1.25s while chasing, blacklist target for 6s & pick another!
    if (!this.botStuckPos) {
      this.botStuckPos = { x: px, y: py };
      this.botStuckTime = 0;
    } else {
      this.botStuckTime += dt;
      if (this.botStuckTime >= 1.25) {
        const moved = Math.hypot(px - this.botStuckPos.x, py - this.botStuckPos.y);
        this.botStuckPos = { x: px, y: py };
        this.botStuckTime = 0;
        if (moved < 16 && targetUid !== '_leash') {
          this.botBlacklist.set(targetUid, Date.now() + 6500);
          this.selectedTargetUid = null;
          this.botPath = [];
          return null;
        }
      }
    }

    this.botPathTimer -= dt;
    if (this.botPathTargetUid !== targetUid || this.botPathTimer <= 0 || this.botPath.length === 0) {
      this.botPathTargetUid = targetUid;
      this.botPathTimer = 0.55;
      const found = this.findTilePath(map, px, py, tx, ty);
      if (!found) {
        if (targetUid !== '_leash') {
          this.botBlacklist.set(targetUid, Date.now() + 7000);
          this.selectedTargetUid = null;
        }
        this.botPath = [];
        return null;
      }
      this.botPath = found;
    }

    while (this.botPath.length > 0 && Math.hypot(this.botPath[0].x - px, this.botPath[0].y - py) < 18) {
      this.botPath.shift();
    }
    const wp = this.botPath[0] || { x: tx, y: ty };
    const dx = wp.x - px;
    const dy = wp.y - py;
    const d = Math.hypot(dx, dy) || 1;
    return { dx: dx / d, dy: dy / d };
  }

  pointToSegDist(px, py, x1, y1, x2, y2) {
    const vx = x2 - x1, vy = y2 - y1;
    const l2 = vx * vx + vy * vy;
    if (l2 < 1) return Math.hypot(px - x1, py - y1);
    const t = Math.max(0, Math.min(1, ((px - x1) * vx + (py - y1) * vy) / l2));
    return Math.hypot(px - (x1 + t * vx), py - (y1 + t * vy));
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
          r.affix = mNew.tier === 'elite'
            ? ELITE_AFFIXES[Math.floor(Math.random() * ELITE_AFFIXES.length)]
            : null;
          r.x = r.anchorX; r.y = r.anchorY;
          r.maxHp = Math.round(mNew.stats.hp * (r.affix?.hpMult || 1.0));
          r.hp = r.maxHp;
          r.guardMax = mNew.guardMax || 0;
          r.guard = r.guardMax;
          r.breakTimer = 0;
          r.enraged = false;
          r.alive = true; r.aggroed = false; r.statuses = {}; r.telegraph = null;
          this.vfx.push({ kind: 'ring', x: r.x, y: r.y, radius: 34, color: '#ffffff', life: 0.35, maxLife: 0.35 });
        }
        continue;
      }

      const m = MONSTERS[r.monsterId];
      if (!m) continue;
      if (r.hurtFlash > 0) r.hurtFlash = Math.max(0, r.hurtFlash - dt);
      if (r.atkAnim > 0) r.atkAnim = Math.max(0, r.atkAnim - dt);
      if (r.aggroFlash > 0) r.aggroFlash = Math.max(0, r.aggroFlash - dt);
      if (r.breakTimer > 0) {
        r.breakTimer = Math.max(0, r.breakTimer - dt);
        if (r.breakTimer <= 0 && r.guardMax > 0) r.guard = r.guardMax;
        continue; // Staggered!
      }

      // Enrage phase below threshold for Elites, Mini-Bosses & MVP Bosses!
      const enrageRatio = r.affix?.enrageAt || 0.42;
      if (!r.enraged && (r.tier === 'boss' || r.tier === 'miniboss' || r.tier === 'elite') && r.hp < r.maxHp * enrageRatio) {
        r.enraged = true;
        sfx.bossWarn();
        this.vfx.push({ kind: 'fireBurst', x: r.x, y: r.y, radius: 95, color: '#ff4444', life: 0.55, maxLife: 0.55 });
        this.addFloatingText(r.x, r.y - 48, `💢 ${m.name} ENRAGED!`, '#ff4757', 14, true);
      }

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

      // Boss/Elite Telegraphed AoE Slam OR Directional Line Charge!
      if (r.telegraph) {
        r.telegraph.timer -= dt;
        if (r.telegraph.timer <= 0) {
          const tg = r.telegraph;
          r.telegraph = null;
          const atkScale = (r.affix?.atkMult || 1.0) * (r.enraged ? 1.25 : 1.0);
          if (tg.shape === 'line') {
            this.vfx.push({ kind: 'fireBurst', x: tg.x2, y: tg.y2, radius: 56, color: '#ff5247', life: 0.45, maxLife: 0.45 });
            this.screenShake = 0.2;
            if (!r.stationary && this.canWalkAt(map, tg.x2, tg.y2)) { r.x = tg.x2; r.y = tg.y2; }
            if (this.pointToSegDist(px, py, tg.x, tg.y, tg.x2, tg.y2) <= (tg.width || 36)) {
              const dmgVal = Math.round(m.stats.atk * (tg.skill.power || 1.55) * atkScale);
              this.damageHero(dmgVal, tg.skill.element, tg.skill.status, m.name);
              if (r.affix?.lifesteal) {
                const vh = Math.round(dmgVal * r.affix.lifesteal);
                r.hp = Math.min(r.maxHp, r.hp + vh);
                this.addFloatingText(r.x, r.y - 36, `+${vh}`, '#ff5e88', 12);
              }
            }
          } else {
            this.vfx.push({ kind: 'magicCircle', x: tg.x, y: tg.y, radius: tg.radius, color: '#ff4747', life: 0.5, maxLife: 0.5 });
            this.screenShake = 0.22;
            if (Math.hypot(px - tg.x, py - tg.y) <= tg.radius) {
              const dmgVal = Math.round(m.stats.atk * (tg.skill.power || 1.6) * atkScale);
              this.damageHero(dmgVal, tg.skill.element, tg.skill.status, m.name);
              if (r.affix?.lifesteal) {
                const vh = Math.round(dmgVal * r.affix.lifesteal);
                r.hp = Math.min(r.maxHp, r.hp + vh);
                this.addFloatingText(r.x, r.y - 36, `+${vh}`, '#ff5e88', 12);
              }
            }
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
        r.atkTimer -= dt * (r.enraged ? 1.32 : 1.0);
        r.skillTimer -= dt * (r.enraged ? 1.4 : 1.0);

        // Boss/Mini-Boss/Elite telegraphed AoE, Line Charge & Arcane Orb Novas!
        if ((r.tier === 'boss' || r.tier === 'miniboss' || r.tier === 'elite') && r.skillTimer <= 0 && distToHero < 230) {
          r.skillTimer = (r.tier === 'boss' ? 4.4 : 5.4) + Math.random() * 2.0;
          const sk = m.skills[Math.floor(Math.random() * m.skills.length)] || { name: 'Slam', element: m.element, power: 1.55 };
          if (r.affix?.castNova && Math.random() < 0.5) {
            // Arcane Elite 6-way elemental orb burst!
            for (let k = 0; k < 6; k++) {
              const a = (k * Math.PI) / 3 + Math.random() * 0.2;
              this.projectiles.push({
                fromHero: false, style: 'orb', x: r.x, y: r.y - 6,
                targetX: r.x + Math.cos(a) * 240, targetY: r.y + Math.sin(a) * 240,
                speed: 205, color: '#c084fc',
                dmg: Math.round(m.stats.matk * 0.85 * (r.affix.matkMult || 1)), element: m.element, attackerName: m.name, life: 1.4
              });
            }
            this.addFloatingText(r.x, r.y - 46, '🔮 Arcane Nova!', '#d8a6ff', 13, true);
          } else if ((m.archetype === 'charger' || m.archetype === 'drakeBreath') && distToHero > 60 && Math.random() < 0.55) {
            // Directional Line Charge / Breath Telegraph!
            const ang = Math.atan2(py - r.y, px - r.x);
            const reach = Math.min(200, distToHero + 56);
            r.telegraph = {
              shape: 'line', x: r.x, y: r.y,
              x2: r.x + Math.cos(ang) * reach, y2: r.y + Math.sin(ang) * reach,
              width: r.tier === 'boss' ? 42 : 32,
              timer: 1.08, maxTimer: 1.08, skill: sk
            };
            sfx.bossWarn();
            this.addFloatingText(r.x, r.y - 46, `⚠ ${sk.name}!`, '#ff664d', 13, true);
            continue;
          } else {
            r.telegraph = {
              shape: 'circle', x: px, y: py,
              radius: r.tier === 'boss' ? 98 : r.tier === 'miniboss' ? 76 : 60,
              timer: 1.15, maxTimer: 1.15, skill: sk
            };
            sfx.bossWarn();
            this.addFloatingText(r.x, r.y - 46, `⚠ ${sk.name}!`, '#ff664d', 13, true);
            continue;
          }
        } else if (r.tier === 'normal' && r.skillTimer <= 0 && distToHero < 180) {
          r.skillTimer = 5.5 + Math.random() * 3.0;
          r.atkAnim = 0.35;
          if (m.archetype === 'charger' && distToHero > 45) {
            const ang = Math.atan2(py - r.y, px - r.x);
            const lx = r.x + Math.cos(ang) * Math.min(72, distToHero - 24);
            const ly = r.y + Math.sin(ang) * Math.min(72, distToHero - 24);
            if (this.canWalkAt(map, lx, ly)) { r.x = lx; r.y = ly; }
            this.vfx.push({ kind: 'slash', x: px, y: py, facing: r.facing, color: '#ff8a5c', life: 0.25, maxLife: 0.25 });
            this.addFloatingText(r.x, r.y - 34, 'Lunge!', '#ffad66', 11);
          } else if (m.archetype === 'webber') {
            this.hazards.push({ x: px, y: py, radius: 44, color: '#7ee038', element: 'poison', dmg: Math.max(4, Math.round(m.stats.matk * 0.45)), life: 4.0, maxLife: 4.0, tick: 0.6, name: m.name });
            this.addFloatingText(r.x, r.y - 34, 'Venom Pool!', '#8ee642', 11);
          } else if (m.archetype === 'caster') {
            const baseA = Math.atan2(py - r.y, px - r.x);
            for (const off of [-0.28, 0, 0.28]) {
              this.projectiles.push({
                fromHero: false, x: r.x, y: r.y - 6,
                targetX: r.x + Math.cos(baseA + off) * 260, targetY: r.y + Math.sin(baseA + off) * 260,
                speed: 230, color: ELEMENTS[m.element]?.color || '#b47aff',
                dmg: Math.round(m.stats.matk * 0.72), element: m.element, attackerName: m.name, life: 1.4
              });
            }
          } else if (m.archetype === 'juggernaut' || m.archetype === 'drakeBreath') {
            r.telegraph = { x: px, y: py, radius: 52, timer: 1.0, maxTimer: 1.0, skill: m.skills[0] || { name: 'Slam', element: m.element, power: 1.35 } };
          }
        }

        if (distToHero <= (m.atkRange || 54)) {
          if (r.atkTimer <= 0) {
            r.atkTimer = (m.atkCd || 1.6) * (r.affix?.cdMult || 1.0);
            r.atkAnim = 0.28;
            const atkMult = (r.affix?.atkMult || 1.0) * (r.enraged ? 1.22 : 1.0);
            if (m.isRangedMob) {
              this.projectiles.push({
                fromHero: false,
                style: 'orb',
                x: r.x, y: r.y - 6,
                targetX: px, targetY: py,
                speed: 255,
                color: ELEMENTS[m.element]?.color || '#ff7b54',
                dmg: Math.round(m.stats.matk * (r.affix?.matkMult || 1.0) * (r.enraged ? 1.2 : 1.0)),
                element: m.element,
                attackerName: m.name,
                life: 1.8
              });
            } else {
              const dmgVal = Math.round(m.stats.atk * atkMult);
              this.vfx.push({ kind: 'slash', x: px, y: py, facing: r.facing, color: '#ff7066', life: 0.2, maxLife: 0.2 });
              this.damageHero(dmgVal, m.element, m.skills[0]?.status, m.name);
              if (r.affix?.lifesteal) {
                const vh = Math.max(4, Math.round(dmgVal * r.affix.lifesteal));
                r.hp = Math.min(r.maxHp, r.hp + vh);
                this.addFloatingText(r.x, r.y - 34, `+${vh}`, '#ff5e88', 11);
              }
            }
          }
        } else if (!r.stationary) {
          // Chase Hero
          const spd = (m.moveSpeed || 82) * (r.affix?.spdMult || 1.0) * (r.enraged ? 1.15 : 1.0) * dt;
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
    const stance = state.mercenaries?.stance || 'assist';
    let heroTarget = null;
    if (stance === 'assist') {
      heroTarget = this.getSelectedTarget() || this.roamers.find((r) => r.alive && r.aggroed && Math.hypot(r.x - px, r.y - py) < 280);
    } else if (stance === 'aggressive') {
      heroTarget = this.getSelectedTarget()
        || this.roamers.find((r) => r.alive && Math.hypot(r.x - px, r.y - py) < 240);
    }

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
    // Ground Monster Hazards (Venom Web Pools, etc.)
    for (let i = this.hazards.length - 1; i >= 0; i--) {
      const hz = this.hazards[i];
      hz.life -= dt;
      hz.tick -= dt;
      if (hz.tick <= 0) {
        hz.tick = 1.0;
        if (Math.hypot(state.world.x - hz.x, state.world.y - hz.y) <= hz.radius) {
          this.damageHero(hz.dmg, hz.element, null, hz.name);
        }
      }
      if (hz.life <= 0) this.hazards.splice(i, 1);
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
  render(ctx, canvasW, canvasH, time, dpr = 1) {
    const state = this.cb.getState();
    if (!state) return;
    const map = MAPS[state.world.zoneId];
    if (!map) return;

    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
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

    // 1. Pre-baked seamless HD pixel-art organic terrain chunks (zero boxy squares!)
    drawWorldGround(ctx, map, this.cam.x, this.cam.y, viewW, viewH, time);

    // 2. Monster Ground Hazards (Venom Pools, etc.)
    for (const hz of this.hazards) {
      const a = Math.min(1, hz.life / 1.0) * 0.45;
      ctx.save();
      ctx.fillStyle = `rgba(125,225,58,${a})`;
      ctx.strokeStyle = `rgba(195,255,95,${a * 1.4})`;
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.ellipse(hz.x, hz.y, hz.radius, hz.radius * 0.52, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.restore();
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

    // Boss / Elite Telegraph Danger Rings & Directional Charge Lines (drawn underneath sprites)
    for (const r of this.roamers) {
      if (r.alive && r.telegraph) {
        const tg = r.telegraph;
        const pct = Math.max(0, Math.min(1, 1 - tg.timer / tg.maxTimer));
        ctx.save();
        if (tg.shape === 'line') {
          const ang = Math.atan2(tg.y2 - tg.y, tg.x2 - tg.x);
          const len = Math.hypot(tg.x2 - tg.x, tg.y2 - tg.y);
          const w = (tg.width || 34) * 2;
          ctx.translate(tg.x, tg.y);
          ctx.rotate(ang);
          ctx.fillStyle = `rgba(235,45,45,${0.18 + pct * 0.22})`;
          ctx.fillRect(0, -w / 2, len, w);
          ctx.fillStyle = 'rgba(255,90,60,0.34)';
          ctx.fillRect(0, -w / 2, len * pct, w);
          ctx.strokeStyle = '#ff5252';
          ctx.lineWidth = 2.2;
          ctx.strokeRect(0, -w / 2, len, w);
        } else {
          ctx.fillStyle = `rgba(235,45,45,${0.18 + pct * 0.25})`;
          ctx.beginPath(); ctx.arc(tg.x, tg.y, tg.radius, 0, Math.PI * 2); ctx.fill();
          ctx.strokeStyle = '#ff4d4d';
          ctx.lineWidth = 2.5;
          ctx.beginPath(); ctx.arc(tg.x, tg.y, tg.radius, 0, Math.PI * 2); ctx.stroke();
          ctx.fillStyle = 'rgba(255,80,60,0.32)';
          ctx.beginPath(); ctx.arc(tg.x, tg.y, tg.radius * pct, 0, Math.PI * 2); ctx.fill();
        }
        ctx.restore();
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

    // Collect Y-sorted drawable entities for crisp 2.5D depth (Structures, Towering Trees, Props, NPCs, Monsters, Hero!)
    const drawables = [];
    const pad = 260;
    const vx0 = this.cam.x - pad, vx1 = this.cam.x + viewW + pad;
    const vy0 = this.cam.y - pad, vy1 = this.cam.y + viewH + pad;

    // Multi-tile 2.5D Pixel-Art Structures
    for (const st of map.structures || []) {
      const sx = (st.x + st.w / 2) * TILE_SIZE;
      const sy = (st.y + st.h) * TILE_SIZE;
      if (sx < vx0 - 140 || sx > vx1 + 140 || sy < vy0 - 140 || sy > vy1 + 140) continue;
      drawables.push({
        y: st.walkable ? sy - 42 : sy,
        fn: () => {
          drawStructure(ctx, st, map.id, time);
          if (st.label && map.id === 'town') this.drawTag(ctx, sx, sy - st.h * TILE_SIZE + 8, st.label, '#fff1c2');
        }
      });
    }

    // Towering 2.5D Biome Trees (culled to viewport!)
    const baked = getBakedMap(map);
    for (const tr of baked.trees) {
      if (tr.x < vx0 || tr.x > vx1 || tr.y < vy0 || tr.y > vy1) continue;
      drawables.push({ y: tr.y, fn: () => drawTree(ctx, tr, map.id) });
    }

    for (const pr of map.props || []) {
      const x = pr.x * TILE_SIZE + TILE_SIZE / 2;
      const y = pr.y * TILE_SIZE + TILE_SIZE * 0.72;
      if (x < vx0 || x > vx1 || y < vy0 || y > vy1) continue;
      drawables.push({
        y,
        fn: () => {
          drawProp(ctx, pr, x, y, time, map.id);
          if (pr.label) this.drawTag(ctx, x, y - 58, pr.label, '#ffe899');
        }
      });
    }
    if (map.waystone) {
      const wx = map.waystone.x * TILE_SIZE + TILE_SIZE / 2;
      const wy = map.waystone.y * TILE_SIZE + TILE_SIZE / 2;
      drawables.push({ y: wy, fn: () => { drawWaystone(ctx, wx, wy, time); this.drawTag(ctx, wx, wy - 48, 'Warp Pillar', '#8fe8ff'); } });
    }
    if (map.shrine) {
      const sx = map.shrine.x * TILE_SIZE + TILE_SIZE / 2;
      const sy = map.shrine.y * TILE_SIZE + TILE_SIZE / 2;
      drawables.push({ y: sy, fn: () => { drawShrine(ctx, sx, sy, time, map.id); this.drawTag(ctx, sx, sy - 76, 'Holy Fountain', '#7ef5c8'); } });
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
      if (r.x < vx0 || r.x > vx1 || r.y < vy0 || r.y > vy1) continue;
      const m = MONSTERS[r.monsterId];
      if (!m) continue;
      drawables.push({
        y: r.y,
        fn: () => {
          drawMonster(ctx, r.x, r.y, 44, m, {
            time, facing: r.facing, hurtFlash: r.hurtFlash,
            attacking: r.atkAnim > 0, enraged: r.enraged, frozen: !!r.statuses.freeze
          });
          // Elite Affix Aura Ring (distinct color per affix!)
          if (r.affix) {
            ctx.save();
            ctx.strokeStyle = r.affix.color;
            ctx.globalAlpha = 0.72;
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.ellipse(r.x, r.y + 4, 24, 9.5, 0, 0, Math.PI * 2);
            ctx.stroke();
            ctx.restore();
          }
          // Clean overhead HP + Guard/Break bars (show only when targeted, damaged, aggroed, or Elite/Boss!)
          const isImportant = m.tier !== 'normal' || r.uid === this.selectedTargetUid || r.aggroed || r.hp < r.maxHp;
          if (isImportant) {
            const bw = m.tier === 'boss' ? 76 : m.tier === 'miniboss' ? 58 : m.tier === 'elite' ? 48 : 38;
            const by = r.y + (m.tier === 'boss' ? 16 : 11);
            ctx.fillStyle = 'rgba(10,16,30,0.88)';
            ctx.fillRect(Math.round(r.x - bw / 2 - 1), Math.round(by - 1), bw + 2, r.guardMax > 0 ? 10 : 6);
            const pct = Math.max(0, r.hp / Math.max(1, r.maxHp));
            ctx.fillStyle = r.breakTimer > 0 ? '#ffe066' : r.enraged ? '#ff2e4d' : m.tier === 'boss' ? '#ff9933' : '#e63c48';
            ctx.fillRect(Math.round(r.x - bw / 2), Math.round(by), Math.round(bw * pct), 4);
            // Slim golden Guard / Stagger bar beneath HP for Elites & Bosses
            if (r.guardMax > 0) {
              const gPct = r.breakTimer > 0 ? (r.breakTimer / 3.6) : (r.guard / r.guardMax);
              ctx.fillStyle = r.breakTimer > 0 ? '#78e6ff' : '#f5c542';
              ctx.fillRect(Math.round(r.x - bw / 2), Math.round(by + 5), Math.round(bw * Math.max(0, Math.min(1, gPct))), 3);
            }

            if (m.tier === 'boss' || m.tier === 'miniboss' || m.tier === 'elite' || r.uid === this.selectedTargetUid) {
              const affixTag = r.affix ? `${r.affix.icon}` : '';
              const label = m.tier === 'boss' ? `👑 ${m.name}` : m.tier === 'miniboss' ? `⭐ ${m.name}` : `${affixTag}${m.name} Lv.${m.lv}`;
              const col = m.tier === 'boss' ? '#ffd859' : m.tier === 'miniboss' ? '#ff9f54' : r.affix ? r.affix.color : '#ffffff';
              this.drawTag(ctx, r.x, by + (r.guardMax > 0 ? 20 : 16), label, col);
            }
          }
          // Casting progress bar above monster head when winding up a telegraph!
          if (r.telegraph) {
            const pct = Math.max(0, Math.min(1, 1 - r.telegraph.timer / r.telegraph.maxTimer));
            const cw = 48;
            const cy = r.y - 46;
            ctx.fillStyle = 'rgba(10,14,28,0.9)';
            ctx.fillRect(Math.round(r.x - cw / 2 - 1), Math.round(cy - 1), cw + 2, 6);
            ctx.fillStyle = '#ff6b47';
            ctx.fillRect(Math.round(r.x - cw / 2), Math.round(cy), Math.round(cw * pct), 4);
          }
          if (r.aggroed && r.aggroFlash > 0) {
            drawAggroBubble(ctx, r.x + 14, r.y - 46, time);
          }
        }
      });
    }

    // Mercenaries (F6-F9)
    for (const mc of this.mercs) {
      drawables.push({
        y: mc.y,
        fn: () => {
          drawHero(ctx, mc.x, mc.y, 40, mc.def.classId, {
            palette: mc.def.palette, facing: mc.facing, dir: 'side', scale: 1.22,
            walkPhase: mc.walkPhase, attackAnim: mc.attackAnim, time
          });
          this.drawTag(ctx, mc.x, mc.y + 18, `🛡 ${mc.def.name} (Ally)`, '#8fd8ff');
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
          drawHero(ctx, g.x, g.y, 44, state.hero.classId, { facing: g.facing, dir: g.dir || 'side', time });
          ctx.restore();
        }
      });
    }

    // Hero Sprite + Ragnarok Nameplate + Level Up Pillar!
    const heroDerived = computeDerivedStats(state);
    drawables.push({
      y: state.world.y,
      fn: () => {
        drawHero(ctx, state.world.x, state.world.y, 44, state.hero.classId, {
          facing: this.facing,
          dir: this.dir,
          tier: heroDerived.tierLevel || 0,
          equipment: state.equipment,
          walkPhase: this.walkPhase,
          attackAnim: this.attackAnim,
          castAnim: this.castAnim,
          sitting: this.sitting,
          hurtFlash: this.hurtFlash,
          hasShield: this.shieldHp > 0,
          hasAtkBuff: (this.buffs.atkUp || 0) > 0,
          time
        });
        // Iconic Ragnarok Hero HP/SP tiny overhead bar when in field
        if (map.id !== 'town') {
          const bx = Math.round(state.world.x - 24);
          const by = Math.round(state.world.y + 11);
          ctx.fillStyle = 'rgba(10,16,30,0.88)';
          ctx.fillRect(bx - 1, by - 1, 50, 9);
          ctx.fillStyle = '#4be368';
          ctx.fillRect(bx, by, Math.round(48 * Math.max(0, Math.min(1, state.hero.hp / Math.max(1, heroDerived.maxHp)))), 3);
          ctx.fillStyle = '#3da8ff';
          ctx.fillRect(bx, by + 4, Math.round(48 * Math.max(0, Math.min(1, state.hero.mp / Math.max(1, heroDerived.maxMp)))), 3);
        }
        const badge = state.bot?.enabled ? `⚔ ${state.hero.name} [AUTO]` : `${state.hero.name}`;
        this.drawTag(ctx, state.world.x, state.world.y + 30, badge, state.bot?.enabled ? '#ffe875' : '#ffffff');

        // Golden Angel-Wing Level-Up Pillar!
        if (this.levelUpVfx > 0) {
          const a = Math.min(1, this.levelUpVfx);
          const grad = ctx.createLinearGradient(state.world.x, state.world.y - 160, state.world.x, state.world.y + 24);
          grad.addColorStop(0, 'rgba(255,245,170,0)');
          grad.addColorStop(0.5, `rgba(255,228,110,${a * 0.55})`);
          grad.addColorStop(1, `rgba(255,245,200,${a * 0.85})`);
          ctx.fillStyle = grad;
          ctx.fillRect(state.world.x - 30, state.world.y - 160, 60, 184);
        }
      }
    });

    drawables.sort((a, b) => a.y - b.y);
    for (const d of drawables) d.fn();

    // Projectiles (Styled Directional Arrows, Arcane Bolts & Glowing Orbs!)
    for (const p of this.projectiles) {
      let tx = p.targetX ?? p.x + 10, ty = p.targetY ?? p.y;
      if (p.fromHero && p.targetUid) {
        const tgt = this.roamers.find((r) => r.uid === p.targetUid);
        if (tgt) { tx = tgt.x; ty = tgt.y; }
      }
      const ang = Math.atan2(ty - p.y, tx - p.x);
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(ang);
      if (p.style === 'arrow') {
        // Crisp glowing feathered arrow!
        ctx.strokeStyle = 'rgba(255,244,185,0.45)';
        ctx.lineWidth = 4;
        ctx.beginPath(); ctx.moveTo(-16, 0); ctx.lineTo(6, 0); ctx.stroke();
        ctx.strokeStyle = '#d9b56c';
        ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(-10, 0); ctx.lineTo(7, 0); ctx.stroke();
        ctx.fillStyle = '#ffffff';
        ctx.beginPath(); ctx.moveTo(10, 0); ctx.lineTo(4, -3.5); ctx.lineTo(4, 3.5); ctx.closePath(); ctx.fill();
      } else {
        // Glowing elemental comet bolt!
        const g = ctx.createLinearGradient(-16, 0, 7, 0);
        g.addColorStop(0, 'rgba(255,255,255,0)');
        g.addColorStop(1, p.color);
        ctx.strokeStyle = g;
        ctx.lineWidth = 5;
        ctx.beginPath(); ctx.moveTo(-16, 0); ctx.lineTo(4, 0); ctx.stroke();
        ctx.fillStyle = p.color;
        ctx.shadowColor = p.color;
        ctx.shadowBlur = 10;
        ctx.beginPath(); ctx.arc(2, 0, 5.2, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#ffffff';
        ctx.beginPath(); ctx.arc(2, 0, 2.4, 0, Math.PI * 2); ctx.fill();
      }
      ctx.restore();
    }

    // Dramatic Multi-Layered Fantasy Skill & Combat VFX!
    for (const v of this.vfx) {
      const p = 1 - v.life / v.maxLife;
      const rad = v.radius || 70;
      ctx.save();
      ctx.globalAlpha = Math.max(0, 1 - p * 0.92);
      if (v.kind === 'slash' || v.kind === 'slashHeavy') {
        ctx.translate(v.x, v.y);
        ctx.scale(v.facing || 1, 1);
        ctx.strokeStyle = v.color;
        ctx.lineWidth = (v.kind === 'slashHeavy' ? 9 : 6) * (1 - p);
        ctx.beginPath(); ctx.arc(0, 0, (v.kind === 'slashHeavy' ? 38 : 26) + p * 14, -1.25, 1.25); ctx.stroke();
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 2.5 * (1 - p);
        ctx.beginPath(); ctx.arc(0, 0, (v.kind === 'slashHeavy' ? 34 : 22) + p * 14, -1.0, 1.0); ctx.stroke();
      } else if (v.kind === 'shadowCross') {
        ctx.strokeStyle = '#ff3878';
        ctx.lineWidth = 6 * (1 - p);
        const s = 34 + p * 28;
        ctx.beginPath();
        ctx.moveTo(v.x - s, v.y - s * 0.8); ctx.lineTo(v.x + s, v.y + s * 0.8);
        ctx.moveTo(v.x + s, v.y - s * 0.8); ctx.lineTo(v.x - s, v.y + s * 0.8);
        ctx.stroke();
        ctx.strokeStyle = '#e5b8ff'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(v.x, v.y, s * 0.65, 0, Math.PI * 2); ctx.stroke();
      } else if (v.kind === 'whirlwind') {
        ctx.translate(v.x, v.y);
        ctx.rotate(p * 7.5);
        for (let i = 0; i < 3; i++) {
          ctx.rotate((Math.PI * 2) / 3);
          ctx.strokeStyle = i === 0 ? '#ffffff' : v.color;
          ctx.lineWidth = 5 * (1 - p);
          ctx.beginPath(); ctx.arc(0, 0, rad * (0.35 + p * 0.65), 0, 1.5); ctx.stroke();
        }
      } else if (v.kind === 'meteor' || v.kind === 'fireBurst') {
        const cnt = v.kind === 'meteor' ? 4 : 2;
        for (let i = 0; i < cnt; i++) {
          const ox = Math.cos(i * 1.9 + (v.seed || 0)) * rad * 0.45;
          const oy = Math.sin(i * 2.3 + (v.seed || 0)) * rad * 0.32;
          const fall = Math.max(0, 1 - p * 2.1);
          const mx = v.x + ox + fall * 60;
          const my = v.y + oy - fall * 130;
          if (fall > 0) {
            ctx.strokeStyle = '#ff9d3b'; ctx.lineWidth = 6;
            ctx.beginPath(); ctx.moveTo(mx, my); ctx.lineTo(mx + 22, my - 45); ctx.stroke();
            ctx.fillStyle = '#ffe566';
            ctx.beginPath(); ctx.arc(mx, my, 11, 0, Math.PI * 2); ctx.fill();
          } else {
            const ep = (p - 0.45) / 0.55;
            const g = ctx.createRadialGradient(v.x + ox, v.y + oy, 4, v.x + ox, v.y + oy, rad * 0.55 * (0.4 + ep));
            g.addColorStop(0, 'rgba(255,245,170,0.85)');
            g.addColorStop(0.5, 'rgba(255,105,35,0.55)');
            g.addColorStop(1, 'rgba(255,60,20,0)');
            ctx.fillStyle = g;
            ctx.beginPath(); ctx.arc(v.x + ox, v.y + oy, rad * 0.55 * (0.4 + ep), 0, Math.PI * 2); ctx.fill();
          }
        }
        ctx.strokeStyle = v.color; ctx.lineWidth = 3;
        ctx.beginPath(); ctx.ellipse(v.x, v.y, rad * (0.4 + p * 0.6), rad * 0.52 * (0.4 + p * 0.6), 0, 0, Math.PI * 2); ctx.stroke();
      } else if (v.kind === 'blizzard') {
        ctx.fillStyle = 'rgba(110,225,255,0.22)';
        ctx.beginPath(); ctx.ellipse(v.x, v.y, rad, rad * 0.56, 0, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = '#c4f5ff'; ctx.lineWidth = 2.5;
        ctx.beginPath(); ctx.ellipse(v.x, v.y, rad * (0.5 + p * 0.5), rad * 0.56 * (0.5 + p * 0.5), 0, 0, Math.PI * 2); ctx.stroke();
        for (let i = 0; i < 8; i++) {
          const a = (i * Math.PI) / 4 + p * 4;
          const sx = v.x + Math.cos(a) * rad * 0.62;
          const sy = v.y + Math.sin(a) * rad * 0.34;
          ctx.fillStyle = '#dcfaff';
          ctx.beginPath(); ctx.moveTo(sx - 5, sy + 4); ctx.lineTo(sx, sy - 22 * (1 - p * 0.4)); ctx.lineTo(sx + 5, sy + 4); ctx.fill();
        }
      } else if (v.kind === 'lightning') {
        for (let b = 0; b < 3; b++) {
          const ox = (b - 1) * 32;
          ctx.strokeStyle = b === 1 ? '#ffffff' : '#ffe859';
          ctx.lineWidth = b === 1 ? 4 : 2.5;
          ctx.beginPath();
          let lx = v.x + ox, ly = v.y - 140;
          ctx.moveTo(lx, ly);
          for (let s = 1; s <= 6; s++) {
            lx += (Math.sin(s * 5 + b + p * 20) * 18);
            ly = v.y - 140 + (s / 6) * 145;
            ctx.lineTo(lx, ly);
          }
          ctx.stroke();
        }
        ctx.strokeStyle = '#70e8ff'; ctx.lineWidth = 2.5;
        ctx.beginPath(); ctx.ellipse(v.x, v.y, rad * 0.7, rad * 0.38, 0, 0, Math.PI * 2); ctx.stroke();
      } else if (v.kind === 'holyBeam' || v.kind === 'sanctum') {
        const bw = v.kind === 'sanctum' ? 54 : Math.min(92, rad * 0.6);
        const grad = ctx.createLinearGradient(v.x, v.y - 180, v.x, v.y + 18);
        grad.addColorStop(0, 'rgba(255,248,180,0)');
        grad.addColorStop(0.5, 'rgba(255,235,140,0.48)');
        grad.addColorStop(1, 'rgba(255,252,210,0.85)');
        ctx.fillStyle = grad;
        ctx.fillRect(v.x - bw / 2, v.y - 180, bw, 198);
        ctx.strokeStyle = '#ffec8a'; ctx.lineWidth = 2.5;
        ctx.beginPath(); ctx.ellipse(v.x, v.y, rad * 0.72, rad * 0.38, 0, 0, Math.PI * 2); ctx.stroke();
      } else if (v.kind === 'arrowStorm') {
        for (let i = 0; i < 10; i++) {
          const ax = v.x + Math.cos(i * 2.1) * rad * 0.65;
          const ay = v.y + Math.sin(i * 1.7) * rad * 0.42;
          const off = (1 - p) * 90;
          ctx.strokeStyle = v.color; ctx.lineWidth = 2.5;
          ctx.beginPath(); ctx.moveTo(ax + off * 0.5, ay - off); ctx.lineTo(ax + off * 0.5 - 12, ay - off + 22); ctx.stroke();
        }
        ctx.strokeStyle = v.color; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.ellipse(v.x, v.y, rad * 0.8, rad * 0.44, 0, 0, Math.PI * 2); ctx.stroke();
      } else if (v.kind === 'venomNova') {
        ctx.fillStyle = 'rgba(130,235,60,0.28)';
        ctx.beginPath(); ctx.ellipse(v.x, v.y, rad * (0.4 + p * 0.6), rad * 0.52 * (0.4 + p * 0.6), 0, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = '#9eff4d'; ctx.lineWidth = 3; ctx.stroke();
      } else if (v.kind === 'ring' || v.kind === 'impact') {
        ctx.strokeStyle = v.color;
        ctx.lineWidth = 3.5;
        ctx.beginPath(); ctx.arc(v.x, v.y, 12 + p * (v.radius || 50), 0, Math.PI * 2); ctx.stroke();
      } else if (v.kind === 'magicCircle') {
        ctx.translate(v.x, v.y);
        ctx.rotate(p * 2.2);
        const r2 = rad * (0.65 + p * 0.35);
        ctx.fillStyle = `${v.color}28`;
        ctx.beginPath(); ctx.arc(0, 0, r2, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = v.color; ctx.lineWidth = 3;
        ctx.beginPath(); ctx.arc(0, 0, r2, 0, Math.PI * 2); ctx.stroke();
        ctx.beginPath(); ctx.arc(0, 0, r2 * 0.72, 0, Math.PI * 2); ctx.stroke();
        for (let i = 0; i < 6; i++) {
          const a1 = (i * Math.PI) / 3, a2 = ((i + 2) * Math.PI) / 3;
          ctx.beginPath(); ctx.moveTo(Math.cos(a1) * r2 * 0.9, Math.sin(a1) * r2 * 0.9);
          ctx.lineTo(Math.cos(a2) * r2 * 0.9, Math.sin(a2) * r2 * 0.9); ctx.stroke();
        }
      } else if (v.kind === 'burst') {
        for (let i = 0; i < 10; i++) {
          const ang = (i * Math.PI) / 5;
          ctx.fillStyle = i % 2 ? '#fff4b8' : v.color;
          ctx.fillRect(v.x + Math.cos(ang) * p * 38 - 3, v.y + Math.sin(ang) * p * 38 - 3, 6, 6);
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

    // Bold Fiery Stacking Ragnarok/Lumivara Crit Damage Numbers with Starbursts!
    for (const ft of this.floatingTexts) {
      const a = Math.min(1, ft.life / (ft.maxLife * 0.45));
      ctx.save();
      ctx.globalAlpha = a;
      if (ft.big && /^\d/.test(ft.text)) {
        ctx.fillStyle = 'rgba(255,224,72,0.85)';
        ctx.beginPath();
        for (let k = 0; k < 10; k++) {
          const ang = (k * Math.PI) / 5;
          const r = k % 2 === 0 ? 18 : 9;
          const sx = ft.x - 14 + Math.cos(ang) * r;
          const sy = ft.y - 6 + Math.sin(ang) * r * 0.72;
          if (k === 0) ctx.moveTo(sx, sy); else ctx.lineTo(sx, sy);
        }
        ctx.closePath(); ctx.fill();
      }
      ctx.font = `900 ${ft.size || 14}px "Plus Jakarta Sans", "Noto Sans Thai", sans-serif`;
      ctx.textAlign = 'center';
      ctx.lineJoin = 'round';
      ctx.strokeStyle = ft.big ? '#3d0a0a' : 'rgba(12,10,18,0.95)';
      ctx.lineWidth = ft.big ? 5.5 : 3.5;
      ctx.strokeText(ft.text, ft.x, ft.y);
      if (ft.big && /^\d/.test(ft.text)) {
        const g = ctx.createLinearGradient(ft.x, ft.y - 18, ft.x, ft.y + 4);
        g.addColorStop(0, '#fff5a0');
        g.addColorStop(0.5, '#ff8e2b');
        g.addColorStop(1, '#e8232e');
        ctx.fillStyle = g;
      } else {
        ctx.fillStyle = ft.color;
      }
      ctx.fillText(ft.text, ft.x, ft.y);
      ctx.restore();
    }

    ctx.restore();

    // Subtle biome atmosphere tint + cinematic soft edge vignette
    const amb = THEME_COLORS[map.id]?.ambient;
    if (amb) {
      ctx.fillStyle = amb;
      ctx.fillRect(0, 0, canvasW, canvasH);
    }
    const vig = ctx.createRadialGradient(
      canvasW * 0.5, canvasH * 0.5, Math.min(canvasW, canvasH) * 0.36,
      canvasW * 0.5, canvasH * 0.5, Math.max(canvasW, canvasH) * 0.72
    );
    vig.addColorStop(0, 'rgba(0,0,0,0)');
    vig.addColorStop(1, 'rgba(5,10,24,0.28)');
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, canvasW, canvasH);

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
    ctx.restore();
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
    const baked = getBakedMap(map);
    const tw = mw / MAP_W;
    const th = mh / MAP_H;

    miniCtx.clearRect(0, 0, mw, mh);
    miniCtx.imageSmoothingEnabled = true;
    miniCtx.drawImage(baked.minimap, 0, 0, mw, mh);

    for (const p of map.portals) {
      miniCtx.fillStyle = '#5ee8ff';
      miniCtx.strokeStyle = '#09152b';
      miniCtx.lineWidth = 1;
      miniCtx.beginPath();
      miniCtx.arc(p.x * tw, p.y * th, 3.2, 0, Math.PI * 2);
      miniCtx.fill(); miniCtx.stroke();
    }
    for (const npc of map.npcs) {
      miniCtx.fillStyle = '#ffe169';
      miniCtx.fillRect(npc.x * tw - 1.5, npc.y * th - 1.5, 3.5, 3.5);
    }
    for (const r of this.roamers) {
      if (!r.alive) continue;
      miniCtx.fillStyle = r.tier === 'boss' ? '#ff3333' : r.tier === 'miniboss' ? '#ff9436' : '#ff6b7a';
      const sz = r.tier === 'boss' ? 5 : r.tier === 'miniboss' ? 4 : 2.5;
      miniCtx.fillRect((r.x / TILE_SIZE) * tw - sz / 2, (r.y / TILE_SIZE) * th - sz / 2, sz, sz);
    }
    const hx = (state.world.x / TILE_SIZE) * tw;
    const hy = (state.world.y / TILE_SIZE) * th;
    miniCtx.fillStyle = '#47ff85';
    miniCtx.strokeStyle = '#091426';
    miniCtx.lineWidth = 1.6;
    miniCtx.beginPath(); miniCtx.arc(hx, hy, 3.8, 0, Math.PI * 2); miniCtx.fill(); miniCtx.stroke();
  }
}
