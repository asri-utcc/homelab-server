// Core Real-Time Strategy War Engine — Economy, Power, Stronghold Building, Combat, Formations, Morale, Hero Skills & Superweapons
import { BUILDINGS, UNITS, TILE_SIZE } from '../config/catalog.js';
import { FACTIONS, TECH_UPGRADES, TACTICAL_POWERS, FORMATIONS } from '../config/factions.js';
import { generateMapData, MAPS } from '../config/maps.js';
import { TerrainSystem } from './terrain.js';
import { FogOfWar } from './fog.js';
import { Pathfinder, SpatialHash } from './pathfinding.js';
import { StrategicAI } from './ai.js';

let NEXT_ID = 1;

export class RTSGame {
  constructor(sound, callbacks = {}) {
    this.sound = sound;
    this.callbacks = callbacks;

    this.running = false;
    this.paused = false;
    this.speedMult = 1;
    this.time = 0;
    this.winner = null; // 1 = player, 2 = enemy

    this.options = {
      mode: 'skirmish', // 'campaign' | 'skirmish' | 'defense'
      mapId: 'twin_bridges',
      playerFaction: 'siam',
      enemyFaction: 'shogun',
      difficulty: 'relaxed',
      pace: 'chill', // 'chill' (0.75x) | 'normal' (1.0x) | 'fast' (1.25x)
      peaceSeconds: 180, // Peaceful city-building window before enemy attacks!
      startCredits: 3200,
      enemyStartCredits: 2200,
      fogOfWar: true,
      superweapons: true,
      missionId: null,
      totalWaves: 8,
      prepSeconds: 60
    };
    this.peaceTimer = 0;
    this._peaceNotified = false;

    this.mapData = null;
    this.terrain = null;
    this.fog = null;
    this.pathfinder = null;
    this.spatialUnits = new SpatialHash(110);
    this.ai = null;

    this.players = {};
    this.buildings = [];
    this.units = [];
    this.ore = [];
    this.crates = [];
    this.projectiles = [];
    this.beams = [];
    this.particles = [];
    this.floatingTexts = [];
    this.pings = [];
    this.radZones = [];

    this.selectedUnitIds = new Set();
    this.selectedBuildingId = null;
    this.activeFormation = 'standard';

    // Defense Wave Mode state
    this.defenseState = {
      wave: 0,
      totalWaves: 8,
      prepTimer: 45,
      inWave: false,
      remainingToSpawn: 0
    };

    // Camera (world coords of top-left & zoom)
    this.camera = { x: 0, y: 0, zoom: 1.0, shake: 0 };
    this.stats = {
      unitsBuilt: 0,
      unitsLost: 0,
      enemiesDestroyed: 0,
      buildingsBuilt: 0,
      buildingsDestroyed: 0,
      superweaponsFired: 0,
      creditsEarned: 0
    };

    this._crateTimer = 35;
    this._fogTick = 0;
    this._lowPowerAlarmTimer = 0;
    this._hudSyncTimer = 0;
  }

  startMatch(opts = {}) {
    NEXT_ID = 1;
    this.options = { ...this.options, ...opts };
    this.time = 0;
    this.winner = null;
    this.paused = false;
    const paceSpeed = { chill: 0.75, normal: 1.0, fast: 1.25 };
    this.speedMult = paceSpeed[this.options.pace] || 1.0;
    this.peaceTimer = this.options.mode === 'defense' ? 0 : Math.max(0, Number(this.options.peaceSeconds ?? 180));
    this._peaceNotified = this.peaceTimer <= 0;
    this.running = true;

    this.buildings = [];
    this.units = [];
    this.crates = [];
    this.projectiles = [];
    this.beams = [];
    this.particles = [];
    this.floatingTexts = [];
    this.pings = [];
    this.radZones = [];
    this.selectedUnitIds.clear();
    this.selectedBuildingId = null;
    this.activeFormation = 'standard';

    this.stats = {
      unitsBuilt: 0, unitsLost: 0, enemiesDestroyed: 0,
      buildingsBuilt: 0, buildingsDestroyed: 0, superweaponsFired: 0, creditsEarned: 0
    };

    this.mapData = generateMapData(this.options.mapId);
    this.terrain = new TerrainSystem(this.mapData);
    this.fog = new FogOfWar(this.mapData.cols, this.mapData.rows, this.options.fogOfWar);
    this.pathfinder = new Pathfinder(this.mapData.cols, this.mapData.rows, this.terrain);
    this.ore = this.mapData.ore.map(o => ({ ...o }));

    this.players = {
      1: this._makePlayer(1, this.options.playerFaction, this.options.startCredits),
      2: this._makePlayer(2, this.options.enemyFaction, this.options.enemyStartCredits || this.options.startCredits)
    };

    // Spawn Player Base & Imperial Vanguard with Warlord Hero!
    const ps = this.mapData.def.playerStart;
    const pHQ = this._createBuilding(1, 'hq', ps.tx - 1, ps.ty - 1, true);
    this._createBuilding(1, 'power', ps.tx - 4, ps.ty - 1, true);
    this._createBuilding(1, 'refinery', ps.tx - 1, ps.ty + 3, true);
    this._createBuilding(1, 'barracks', ps.tx + 3, ps.ty - 2, true);
    this._spawnUnit(1, 'harvester', (ps.tx + 0.5) * TILE_SIZE, (ps.ty + 5.6) * TILE_SIZE);
    // Legendary Warlord Hero + Starting Escort Regiments (instant 3D Soldiers & Warhorses action!)
    const pHero = this._spawnUnit(1, 'hero', (ps.tx + 4.4) * TILE_SIZE, (ps.ty + 1.2) * TILE_SIZE);
    this._spawnUnit(1, 'cavalry', (ps.tx + 5.6) * TILE_SIZE, (ps.ty + 0.1) * TILE_SIZE);
    this._spawnUnit(1, 'scout', (ps.tx + 5.4) * TILE_SIZE, (ps.ty + 2.4) * TILE_SIZE);
    this._spawnUnit(1, 'rifle', (ps.tx + 3.6) * TILE_SIZE, (ps.ty + 2.6) * TILE_SIZE);
    this._spawnUnit(1, 'rifle', (ps.tx + 3.6) * TILE_SIZE, (ps.ty + 3.7) * TILE_SIZE);
    this._spawnUnit(1, 'tank', (ps.tx + 4.8) * TILE_SIZE, (ps.ty - 1.2) * TILE_SIZE);
    // Keep battlefield unobstructed at frame 0 on mobile; auto-select Hero only on spacious desktop
    if (pHero && typeof window !== 'undefined' && window.innerWidth > 768) {
      this.selectedUnitIds.add(pHero.id);
    }

    // Spawn Neutral Oil Derricks
    for (const d of this.mapData.oilDerricks) {
      this._createBuilding(0, 'oil_derrick', d.tx, d.ty, true);
    }

    if (this.options.mode === 'defense') {
      this.defenseState = {
        wave: 0,
        totalWaves: this.options.totalWaves || 8,
        prepTimer: this.options.prepSeconds || 45,
        inWave: false
      };
      this.ai = null;
      this.notify('🏰 โหมดป้อมปราการ: ออกแบบแนวกำแพงและป้อมปืนก่อนศัตรูบุก!', 'gold');
    } else {
      // Spawn Enemy Base & AI
      const es = this.mapData.def.enemyStart;
      this._createBuilding(2, 'hq', es.tx - 1, es.ty - 1, true);
      this._createBuilding(2, 'power', es.tx + 3, es.ty - 1, true);
      this._createBuilding(2, 'refinery', es.tx - 1, es.ty + 3, true);
      this._spawnUnit(2, 'harvester', (es.tx + 0.5) * TILE_SIZE, (es.ty + 5.6) * TILE_SIZE);
      this._spawnUnit(2, 'rifle', (es.tx - 3) * TILE_SIZE, (es.ty - 0.5) * TILE_SIZE);
      this._spawnUnit(2, 'tank', (es.tx - 3) * TILE_SIZE, (es.ty + 1.2) * TILE_SIZE);

      this.ai = new StrategicAI(this, 2, this.options.difficulty);
      if (this.peaceTimer > 0) {
        const mins = Math.round(this.peaceTimer / 60);
        this.notify(`🕊️ ช่วงสงบศึกสร้างเมือง ${mins > 0 ? mins + ' นาที' : this.peaceTimer + ' วินาที'} — สร้างฐานและวางป้อมได้ตามสบายครับ`, 'gold');
      }
    }

    this.pathfinder.rebuildOccupancy(this.buildings);
    this._recalcPower(1);
    this._recalcPower(2);
    this.fog.update(0, this.buildings.filter(b => b.owner === 1), this.units.filter(u => u.owner === 1));

    // Focus camera on Player HQ
    this.centerCameraOn(pHQ.x, pHQ.y);
    this.sound.startWarDrums();
  }

  _makePlayer(id, factionId, credits) {
    const f = FACTIONS[factionId] || FACTIONS.solar;
    return {
      id,
      faction: f.id,
      color: f.color,
      accent: f.accent,
      credits,
      powerProduced: 0,
      powerConsumed: 0,
      lowPower: false,
      techLevels: {},
      powerCooldowns: {},
      superweaponTimer: f.superweapon.cooldown,
      superweaponMax: f.superweapon.cooldown,
      superweaponReady: false,
      superweaponNotified: false,
      defeated: false
    };
  }

  centerCameraOn(wx, wy, viewW = window.innerWidth, viewH = window.innerHeight) {
    this.camera.x = wx - viewW / (2 * this.camera.zoom);
    this.camera.y = wy - viewH / (2 * this.camera.zoom);
    this.clampCamera(viewW, viewH);
  }

  clampCamera(viewW = window.innerWidth, viewH = window.innerHeight) {
    if (!this.terrain) return;
    // Keep the view centre on the battlefield (works for the rotated isometric view)
    const visW = viewW / this.camera.zoom;
    const visH = viewH / this.camera.zoom;
    const margin = TILE_SIZE * 1.5;
    const cx = Math.max(margin, Math.min(this.terrain.width - margin, this.camera.x + visW / 2));
    const cy = Math.max(margin, Math.min(this.terrain.height - margin, this.camera.y + visH / 2));
    this.camera.x = cx - visW / 2;
    this.camera.y = cy - visH / 2;
  }

  notify(text, tone = 'info', wx = null, wy = null) {
    if (this.callbacks.onNotify) this.callbacks.onNotify(text, tone, wx, wy);
  }

  panSound(wx) {
    if (!this.terrain) return 0;
    const viewCenter = this.camera.x + (window.innerWidth / (2 * this.camera.zoom));
    return Math.max(-0.8, Math.min(0.8, (wx - viewCenter) / 600));
  }

  // ── PREREQUISITES & TECH ─────────────────────────────────────────────────
  hasPrerequisites(owner, reqList = []) {
    if (!reqList || reqList.length === 0) return true;
    const builtTypes = new Set(
      this.buildings.filter(b => b.owner === owner && b.hp > 0 && b.buildProgress >= 1).map(b => b.type)
    );
    return reqList.every(r => builtTypes.has(r));
  }

  getTechTier(owner) {
    const types = new Set(this.buildings.filter(b => b.owner === owner && b.hp > 0 && b.buildProgress >= 1).map(b => b.type));
    if (types.has('tech_center')) return 3;
    if (types.has('radar')) return 2;
    return 1;
  }

  getUpgradeBonus(owner, id) {
    return (this.players[owner]?.techLevels[id] || 0);
  }

  buyTechUpgrade(owner, upgradeId) {
    const p = this.players[owner];
    const upg = TECH_UPGRADES.find(t => t.id === upgradeId);
    if (!p || !upg) return false;
    const curLvl = p.techLevels[upgradeId] || 0;
    if (curLvl >= upg.maxLevel) return false;
    if (this.getTechTier(owner) < upg.reqTier) {
      if (owner === 1) this.notify(`ต้องสร้างศูนย์เรดาร์/ศูนย์วิจัย (Tier ${upg.reqTier}) ก่อน!`, 'warn');
      return false;
    }
    const cost = Math.round(upg.cost * (1 + curLvl * 0.45));
    if (p.credits < cost) {
      if (owner === 1) this.notify('เงินทุนไม่เพียงพอสำหรับการวิจัย!', 'warn');
      return false;
    }
    p.credits -= cost;
    p.techLevels[upgradeId] = curLvl + 1;
    // Apply immediate HP boost to existing entities for armor/masonry upgrades
    if (upgradeId === 'composite_armor') {
      for (const u of this.units) if (u.owner === owner && u.hp > 0) {
        u.maxHp = Math.round(u.maxHp * 1.18);
        u.hp = Math.min(u.maxHp, Math.round(u.hp * 1.18));
      }
    }
    if (upgradeId === 'fortress_masonry') {
      for (const b of this.buildings) if (b.owner === owner && b.hp > 0 && (b.isWall || b.isGate || b.isTurret)) {
        b.maxHp = Math.round(b.maxHp * 1.35);
        b.hp = Math.min(b.maxHp, Math.round(b.hp * 1.35));
      }
    }
    if (owner === 1) {
      this.sound.play('skill');
      this.notify(`🔬 วิจัย "${upg.name}" ระดับ ${curLvl + 1} สำเร็จ!`, 'gold');
    }
    return true;
  }

  // ── BUILDING & BASE DESIGN ───────────────────────────────────────────────
  canPlaceBuilding(owner, bType, tx, ty, silent = false) {
    const def = BUILDINGS[bType];
    const p = this.players[owner];
    if (!def || !p) return false;
    if (def.factionOnly && def.factionOnly !== p.faction) return false;
    if (!this.hasPrerequisites(owner, def.req)) return false;

    const cost = this.getBuildingCost(owner, bType);
    if (p.credits < cost) {
      if (!silent && owner === 1) this.notify('เงินทุนไม่พอสำหรับก่อสร้าง!', 'warn');
      return false;
    }

    if (def.maxCount) {
      const existing = this.buildings.filter(b => b.owner === owner && b.type === bType && b.hp > 0).length;
      if (existing >= def.maxCount) {
        if (!silent && owner === 1) this.notify(`สร้าง ${def.name} ได้สูงสุด ${def.maxCount} แห่ง!`, 'warn');
        return false;
      }
    }

    // Check map bounds, terrain buildability, and occupancy
    if (tx < 1 || ty < 1 || tx + def.w >= this.mapData.cols - 1 || ty + def.h >= this.mapData.rows - 1) return false;
    for (let dy = 0; dy < def.h; dy++) {
      for (let dx = 0; dx < def.w; dx++) {
        const cx = tx + dx, cy = ty + dy;
        if (!this.terrain.isBuildable(cx, cy)) return false;
        if (this.pathfinder.occ[cy * this.mapData.cols + cx]) return false;
        // Avoid building directly on ore tiles (except walls/turrets ok)
        if (!def.isWall && !def.isTurret && this.ore.some(o => o.amount > 0 && o.tx === cx && o.ty === cy)) return false;
      }
    }

    // Must be within build radius of any completed friendly building
    const bCx = tx + def.w * 0.5;
    const bCy = ty + def.h * 0.5;
    let inRadius = false;
    for (const b of this.buildings) {
      if (b.owner !== owner || b.hp <= 0) continue;
      const dist = Math.hypot(bCx - (b.tx + b.w * 0.5), bCy - (b.ty + b.h * 0.5));
      const allowedR = (b.buildRadius || 5) + (b.type === 'hq' ? (b.level - 1) * 1.5 : 0);
      if (dist <= allowedR + Math.max(def.w, def.h) * 0.5) {
        inRadius = true;
        break;
      }
    }
    if (!inRadius) {
      if (!silent && owner === 1) this.notify('ต้องก่อสร้างภายในรัศมีฐานที่มั่นฝ่ายเรา!', 'warn');
      return false;
    }
    return true;
  }

  getBuildingCost(owner, bType) {
    const def = BUILDINGS[bType];
    if (!def) return 0;
    return def.cost;
  }

  placeBuilding(owner, bType, tx, ty) {
    if (!this.canPlaceBuilding(owner, bType, tx, ty)) return null;
    const p = this.players[owner];
    const cost = this.getBuildingCost(owner, bType);
    p.credits -= cost;

    const b = this._createBuilding(owner, bType, tx, ty, false);
    this.pathfinder.rebuildOccupancy(this.buildings);
    this._recalcPower(owner);

    if (owner === 1) {
      this.stats.buildingsBuilt++;
      this.sound.play('build', this.panSound(b.x));
      if (b.isSuperweapon) {
        this.notify(`☢ กำลังสร้าง ${b.name}! ศัตรูจะตรวจพบสัญญาณพลังงาน`, 'gold', b.x, b.y);
      }
    } else if (b.isSuperweapon) {
      this.notify('⚠ ตรวจพบศูนย์อาวุธมหาประลัยของศัตรู!', 'danger', b.x, b.y);
      this.sound.play('alarm');
    }
    return b;
  }

  placeWallLine(owner, tiles, bType = 'wall') {
    let placed = 0;
    for (const t of tiles) {
      if (this.canPlaceBuilding(owner, bType, t.tx, t.ty, true)) {
        this.placeBuilding(owner, bType, t.tx, t.ty);
        placed++;
      }
    }
    if (placed > 0 && owner === 1) {
      this.notify(`🧱 ก่อสร้างแนวกำแพงป้อมปราการ ${placed} ช่อง!`, 'info');
    }
    return placed;
  }

  // Quick Fortify Blueprint — places walls + gates around HQ automatically!
  deployQuickFortress(owner = 1) {
    const hq = this.buildings.find(b => b.owner === owner && b.type === 'hq' && b.hp > 0);
    if (!hq) return 0;
    const cx = hq.tx + 1, cy = hq.ty + 1;
    const r = 6;
    let built = 0;
    for (let dx = -r; dx <= r; dx++) {
      for (let dy = -r; dy <= r; dy++) {
        if (Math.abs(dx) !== r && Math.abs(dy) !== r) continue;
        // Leave openings for gates on East/West/North/South centers
        if (Math.abs(dx) <= 1 && Math.abs(dy) === r) {
          if (dx === -1 && this.canPlaceBuilding(owner, 'gate', cx + dx, cy + dy, true)) {
            this.placeBuilding(owner, 'gate', cx + dx, cy + dy);
            built++;
          }
          continue;
        }
        if (Math.abs(dy) <= 1 && Math.abs(dx) === r) continue; // side passage
        const tx = cx + dx, ty = cy + dy;
        if (this.canPlaceBuilding(owner, 'wall', tx, ty, true)) {
          this.placeBuilding(owner, 'wall', tx, ty);
          built++;
        }
      }
    }
    if (built > 0) this.notify(`🏰 วางแนวค่ายกลกำแพงรอบฐาน ${built} ชิ้นสำเร็จ!`, 'gold');
    else this.notify('พื้นที่รอบฐานเต็มหรือเงินทุนไม่เพียงพอ', 'warn');
    return built;
  }

  _createBuilding(owner, bType, tx, ty, instant = false) {
    const def = BUILDINGS[bType];
    const p = this.players[owner];
    const f = p ? FACTIONS[p.faction] : null;
    const armorMult = (f ? f.bonuses.armorMult : 1) * (1 + this.getUpgradeBonus(owner, 'fortress_masonry') * ((def.isWall || def.isGate || def.isTurret) ? 0.35 : 0));
    const maxHp = Math.round(def.hp * armorMult);

    const b = {
      id: NEXT_ID++,
      owner,
      type: bType,
      name: def.name,
      category: def.category,
      tx, ty,
      w: def.w, h: def.h,
      x: (tx + def.w * 0.5) * TILE_SIZE,
      y: (ty + def.h * 0.5) * TILE_SIZE,
      hp: instant ? maxHp : Math.max(40, Math.round(maxHp * 0.2)),
      maxHp,
      buildTime: def.buildTime || 1,
      buildProgress: instant ? 1 : 0.05,
      level: 1,
      power: def.power || 0,
      vision: def.vision || 5,
      buildRadius: def.buildRadius || 4,
      isWall: !!def.isWall,
      isGate: !!def.isGate,
      isTurret: !!def.isTurret,
      needsPower: !!def.needsPower,
      isSuperweapon: !!def.isSuperweapon,
      capturable: !!def.capturable,
      detectStealth: !!def.detectStealth,
      weapon: def.weapon ? { ...def.weapon } : null,
      turretAngle: owner === 1 ? 0 : Math.PI,
      fireCooldown: 0,
      recoil: 0,
      repairing: false,
      gateOpen: 0,
      queue: [],
      prodTimer: 0,
      rallyX: (tx + def.w * 0.5 + (owner === 1 ? 3.5 : -3.5)) * TILE_SIZE,
      rallyY: (ty + def.h + 1.5) * TILE_SIZE,
      spawnedBonusHarvester: instant,
      kills: 0
    };
    this.buildings.push(b);
    return b;
  }

  upgradeBuilding(b) {
    if (!b || b.hp <= 0 || b.buildProgress < 1) return false;
    const p = this.players[b.owner];
    if (!p || b.level >= 3) return false;
    const def = BUILDINGS[b.type];
    if (!def.isTurret && !def.canUpgradeTier) return false;

    const cost = Math.round((def.cost * 0.65) * b.level);
    if (p.credits < cost) {
      if (b.owner === 1) this.notify(`ต้องการเงิน $${cost} เพื่ออัปเกรดเป็น Lv.${b.level + 1}`, 'warn');
      return false;
    }
    p.credits -= cost;
    b.level++;
    b.maxHp = Math.round(b.maxHp * 1.32);
    b.hp = Math.min(b.maxHp, b.hp + Math.round(b.maxHp * 0.35));
    if (b.weapon) {
      b.weapon.damage = Math.round(b.weapon.damage * 1.28);
      b.weapon.range = Math.round(b.weapon.range * 1.08);
    }
    this._spawnFloatingText(b.x, b.y - 24, `★ Lv.${b.level}`, '#ffd166');
    if (b.owner === 1) {
      this.sound.play('skill', this.panSound(b.x));
      this.notify(`⬆ อัปเกรด ${b.name} เป็นระดับ ${b.level} สำเร็จ!`, 'gold');
    }
    return true;
  }

  sellBuilding(b) {
    if (!b || b.hp <= 0 || b.owner !== 1) return false;
    if (b.type === 'hq') {
      this.notify('ไม่สามารถรื้อถอนฐานบัญชาการหลักได้!', 'warn');
      return false;
    }
    const def = BUILDINGS[b.type];
    const refund = Math.round(def.cost * 0.6 * (b.hp / b.maxHp));
    this.players[1].credits += refund;
    this._spawnFloatingText(b.x, b.y, `+$${refund}`, '#ffd166');
    this.sound.play('coin', this.panSound(b.x));
    if (def.category === 'base') {
      this._spawnUnit(1, 'rifle', b.x, b.y);
    }
    b.hp = 0;
    this.buildings = this.buildings.filter(x => x.id !== b.id);
    if (this.selectedBuildingId === b.id) this.selectedBuildingId = null;
    this.pathfinder.rebuildOccupancy(this.buildings);
    this._recalcPower(1);
    return true;
  }

  _recalcPower(owner) {
    const p = this.players[owner];
    if (!p) return;
    const f = FACTIONS[p.faction];
    let prod = 0, cons = 0;
    for (const b of this.buildings) {
      if (b.owner !== owner || b.hp <= 0 || b.buildProgress < 1) continue;
      if (b.power > 0) prod += Math.round(b.power * f.bonuses.powerMult);
      else if (b.power < 0) cons += Math.abs(b.power);
    }
    const wasLow = p.lowPower;
    p.powerProduced = prod;
    p.powerConsumed = cons;
    p.lowPower = cons > prod;
    if (owner === 1 && p.lowPower && !wasLow) {
      this.notify('⚡ พลังงานไฟฟ้าไม่พอ! ป้อมปืนไฟฟ้าหยุดทำงานและโรงงานช้าลง 50%', 'danger');
      this.sound.play('alarm');
    }
  }

  // ── UNIT PRODUCTION ──────────────────────────────────────────────────────
  queueUnit(owner, building, uType) {
    const def = UNITS[uType];
    const p = this.players[owner];
    if (!def || !p || !building || building.owner !== owner || building.buildProgress < 1) return false;
    if (def.factionOnly && def.factionOnly !== p.faction) return false;
    if (!this.hasPrerequisites(owner, def.req)) return false;
    if (building.queue.length >= 6) return false;

    if (def.maxCount) {
      const alive = this.units.filter(u => u.owner === owner && u.type === uType && u.hp > 0).length;
      const queued = this.buildings.filter(b => b.owner === owner).reduce((s, b) => s + b.queue.filter(q => q === uType).length, 0);
      if (alive + queued >= def.maxCount) {
        if (owner === 1) this.notify(`มี ${def.name} ในสนามรบได้สูงสุด ${def.maxCount} ยูนิต!`, 'warn');
        return false;
      }
    }

    const cost = Math.round(def.cost * FACTIONS[p.faction].bonuses.costMult);
    if (p.credits < cost) {
      if (owner === 1) this.notify(`เงินทุนไม่พอ (ต้องการ $${cost})`, 'warn');
      return false;
    }
    p.credits -= cost;
    building.queue.push(uType);
    if (building.queue.length === 1) {
      building.prodTimer = def.buildTime;
    }
    if (owner === 1) this.sound.play('ui_click');
    return true;
  }

  queueUnitAuto(owner, uType) {
    const def = UNITS[uType];
    if (!def) return false;
    // Prefer selected building if it produces this unit, otherwise least-busy producer
    const producers = this.buildings
      .filter(b => b.owner === owner && b.type === def.producer && b.hp > 0 && b.buildProgress >= 1)
      .sort((a, b) => a.queue.length - b.queue.length);
    if (producers.length === 0) {
      if (owner === 1) this.notify(`ต้องสร้าง ${BUILDINGS[def.producer]?.name || def.producer} ก่อน!`, 'warn');
      return false;
    }
    return this.queueUnit(owner, producers[0], uType);
  }

  _spawnUnit(owner, uType, x, y) {
    const def = UNITS[uType];
    const p = this.players[owner];
    const f = FACTIONS[p.faction];
    const armorBonus = (1 + this.getUpgradeBonus(owner, 'composite_armor') * 0.18) * (def.class === 'armor' ? f.bonuses.armorMult : 1);
    const maxHp = Math.round(def.hp * armorBonus);

    const u = {
      id: NEXT_ID++,
      owner,
      type: uType,
      name: def.isHero ? f.hero.name : def.name,
      class: def.class,
      domain: def.domain,
      x, y,
      vx: 0, vy: 0,
      angle: owner === 1 ? 0 : Math.PI,
      turretAngle: owner === 1 ? 0 : Math.PI,
      hp: maxHp,
      maxHp,
      speed: def.speed,
      vision: def.vision,
      radius: def.radius,
      isHarvester: !!def.isHarvester,
      isEngineer: !!def.isEngineer,
      isHero: !!def.isHero,
      stealthInForest: !!def.stealthInForest,
      detectStealth: !!def.detectStealth,
      auraRadius: def.auraRadius || 0,
      selfHeal: def.selfHeal || 0,
      weapon: def.weapon ? { ...def.weapon } : null,
      fireCooldown: 0,
      recoil: 0,
      // Harvester state
      cargo: 0,
      carryCapacity: def.carryCapacity || 0,
      harvestState: 'idle', // 'to_ore' | 'mining' | 'to_refinery'
      targetOre: null,
      // Orders & Tactics
      path: [],
      attackMoveTarget: null,
      targetId: null,
      interactBuildingId: null,
      formation: 'standard',
      // Three Kingdoms RPG/Morale/Veterancy
      morale: 100,
      kills: 0,
      vetLevel: 0, // 0, 1, 2, 3
      shieldTimer: 0,
      invulnTimer: 0,
      stealthed: false,
      revealTimer: 0,
      trackTimer: 0,
      skillCooldowns: [0, 0]
    };
    this.units.push(u);
    if (owner === 1) this.stats.unitsBuilt++;
    return u;
  }

  // ── UNIT COMMANDS ────────────────────────────────────────────────────────
  commandSelectedMove(wx, wy, attackMove = false) {
    const units = this.getSelectedUnits();
    if (units.length === 0) return;

    const form = FORMATIONS.find(f => f.id === this.activeFormation) || FORMATIONS[0];
    const spacing = form.spacing;
    const cols = Math.ceil(Math.sqrt(units.length));

    // Sort tanks/heavy to front of formation!
    const sorted = [...units].sort((a, b) => (b.maxHp - a.maxHp));
    const avgX = sorted.reduce((s, u) => s + u.x, 0) / sorted.length;
    const avgY = sorted.reduce((s, u) => s + u.y, 0) / sorted.length;
    const dirAngle = Math.atan2(wy - avgY, wx - avgX);
    const cos = Math.cos(dirAngle), sin = Math.sin(dirAngle);

    sorted.forEach((u, idx) => {
      u.formation = this.activeFormation;
      const row = Math.floor(idx / cols);
      const col = idx % cols - (cols - 1) / 2;
      let localX = -row * spacing;
      let localY = col * spacing;
      if (this.activeFormation === 'wedge') {
        localX = -Math.abs(col) * spacing * 0.7 - row * spacing;
      }
      const tx = Math.max(30, Math.min(this.terrain.width - 30, wx + localX * cos - localY * sin));
      const ty = Math.max(30, Math.min(this.terrain.height - 30, wy + localX * sin + localY * cos));

      if (attackMove) this.commandUnitAttackMove(u, tx, ty);
      else this.commandUnitMove(u, tx, ty);
    });

    this.pings.push({ x: wx, y: wy, color: attackMove ? '#ff5c4d' : '#58e07c', life: 0.75, maxLife: 0.75 });
    this.sound.play('order', this.panSound(wx));
  }

  commandUnitMove(u, wx, wy) {
    u.targetId = null;
    u.interactBuildingId = null;
    u.attackMoveTarget = null;
    if (u.domain === 'air') {
      u.path = [{ x: wx, y: wy }];
    } else {
      u.path = this.pathfinder.findPath(u.x, u.y, wx, wy, u.owner);
    }
  }

  commandUnitAttackMove(u, wx, wy) {
    u.targetId = null;
    u.interactBuildingId = null;
    u.attackMoveTarget = { x: wx, y: wy };
    if (u.domain === 'air') {
      u.path = [{ x: wx, y: wy }];
    } else {
      u.path = this.pathfinder.findPath(u.x, u.y, wx, wy, u.owner);
    }
  }

  commandSelectedTarget(target) {
    const units = this.getSelectedUnits();
    if (units.length === 0 || !target) return;

    for (const u of units) {
      if (u.isEngineer && target.tx !== undefined) {
        this.commandUnitInteract(u, target);
      } else if (target.owner !== u.owner) {
        u.targetId = target.id;
        u.attackMoveTarget = null;
        u.interactBuildingId = null;
        if (u.domain === 'air') u.path = [{ x: target.x, y: target.y }];
        else u.path = this.pathfinder.findPath(u.x, u.y, target.x, target.y, u.owner);
      }
    }
    this.pings.push({ x: target.x, y: target.y, color: '#ff4b3e', life: 0.8, maxLife: 0.8 });
    this.sound.play('order', this.panSound(target.x));
  }

  commandUnitInteract(u, building) {
    u.interactBuildingId = building.id;
    u.targetId = null;
    u.attackMoveTarget = null;
    u.path = this.pathfinder.findPath(u.x, u.y, building.x, building.y, u.owner);
  }

  getSelectedUnits() {
    return this.units.filter(u => u.hp > 0 && u.owner === 1 && this.selectedUnitIds.has(u.id));
  }

  getSelectedBuilding() {
    if (!this.selectedBuildingId) return null;
    return this.buildings.find(b => b.id === this.selectedBuildingId && b.hp > 0) || null;
  }

  setFormation(formId) {
    this.activeFormation = formId;
    const sel = this.getSelectedUnits();
    for (const u of sel) u.formation = formId;
    const f = FORMATIONS.find(x => x.id === formId);
    if (f) this.notify(`⚔ กระบวนทัพ: ${f.name} — ${f.desc}`, 'info');
    this.sound.play('ui_click');
  }

  // ── HERO SKILLS, TACTICAL POWERS & SUPERWEAPONS ──────────────────────────
  triggerHeroSkill(hero, skillIdx, wx, wy) {
    if (!hero || hero.hp <= 0 || !hero.isHero) return false;
    const p = this.players[hero.owner];
    const skill = FACTIONS[p.faction].hero.skills[skillIdx];
    if (!skill || (hero.skillCooldowns[skillIdx] || 0) > 0) return false;

    hero.skillCooldowns[skillIdx] = skill.cooldown;
    this.sound.play('skill', this.panSound(wx));

    if (skill.id === 'aegis_shield') {
      for (const u of this.units) {
        if (u.owner === hero.owner && u.hp > 0 && Math.hypot(u.x - hero.x, u.y - hero.y) <= 240) {
          u.shieldTimer = 7;
        }
      }
      this._spawnRing(hero.x, hero.y, 240, '#5ecbff', 0.9);
      if (hero.owner === 1) this.notify('🛡 เปิดใช้งาน โล่โครโนเอจิส คุ้มกันทัพ 7 วินาที!', 'gold');
    } else if (skill.id === 'precision_salvo') {
      this._explode(wx, wy, 130, 320, hero.owner, '#7cd4ff', false);
      this.beams.push({ x1: wx, y1: wy - 450, x2: wx, y2: wy, color: '#7cd4ff', width: 14, life: 0.45, maxLife: 0.45 });
      if (hero.owner === 1) this.notify('⚡ ยิงลำแสงพิพากษาใส่เป้าหมาย!', 'gold');
    } else if (skill.id === 'iron_curtain') {
      for (const u of this.units) {
        if (u.owner === hero.owner && u.hp > 0 && Math.hypot(u.x - hero.x, u.y - hero.y) <= 210) {
          u.invulnTimer = 6;
        }
      }
      this._spawnRing(hero.x, hero.y, 210, '#ff4b3e', 0.9);
      if (hero.owner === 1) this.notify('⬛ ม่านเหล็กอมตะทำงาน! รถถังรอบแม่ทัพเป็นอมตะ 6 วินาที!', 'gold');
    } else if (skill.id === 'siege_barrage') {
      for (let i = 0; i < 6; i++) {
        const ox = (Math.random() - 0.5) * 180;
        const oy = (Math.random() - 0.5) * 180;
        this._explode(wx + ox, wy + oy, 85, 165, hero.owner, '#ff8a4c', false);
      }
      if (hero.owner === 1) this.notify('💥 ห่าปืนใหญ่ทะลวงค่ายถล่มเป้าหมาย!', 'gold');
    } else if (skill.id === 'red_cliffs_fire') {
      this.terrain.igniteArea(wx, wy, 155, hero.owner, 14);
      this._explode(wx, wy, 160, 220, hero.owner, '#ff9d2e', true);
      if (hero.owner === 1) this.notify('🔥 อัคคีผาแดง! ทะเลเพลิงลุกลามตามทิศลม!', 'gold');
    } else if (skill.id === 'eight_trigrams' || skill.id === 'golden_blessing' || skill.id === 'bushido_aura' || skill.id === 'desert_ambush') {
      const col = skill.id === 'golden_blessing' ? '#ffd659' : (skill.id === 'bushido_aura' ? '#ff6b9d' : (skill.id === 'desert_ambush' ? '#2de2e6' : '#ffd166'));
      for (const u of this.units) {
        if (u.owner === hero.owner && u.hp > 0 && Math.hypot(u.x - hero.x, u.y - hero.y) <= 260) {
          u.hp = Math.min(u.maxHp, u.hp + Math.round(u.maxHp * 0.35));
          u.morale = 100;
          u.shieldTimer = 7;
        }
      }
      this._spawnRing(hero.x, hero.y, 260, col, 1.0);
      if (hero.owner === 1) this.notify(`${skill.icon} ${skill.name}! ฟื้นพลัง ขวัญทัพเต็มเปี่ยม และกางโล่คุ้มกัน!`, 'gold');
    } else if (skill.id === 'elephant_charge' || skill.id === 'blade_storm' || skill.id === 'crescent_salvo') {
      const isFire = skill.id === 'crescent_salvo';
      const col = skill.id === 'elephant_charge' ? '#ffd659' : (skill.id === 'blade_storm' ? '#ff6b9d' : '#ff8a3d');
      for (let i = 0; i < 5; i++) {
        const ang = (i / 5) * Math.PI * 2;
        const ox = i === 0 ? 0 : Math.cos(ang) * 75;
        const oy = i === 0 ? 0 : Math.sin(ang) * 75;
        this._explode(wx + ox, wy + oy, 95, 195, hero.owner, col, isFire);
        if (isFire) this.terrain.igniteArea(wx + ox, wy + oy, 80, hero.owner, 12);
      }
      this._spawnRing(wx, wy, 175, col, 0.95);
      if (hero.owner === 1) this.notify(`${skill.icon} เปิดใช้งาน ${skill.name} ถล่มแนวข้าศึก!`, 'gold');
    }
    return true;
  }

  triggerTacticalPower(owner, powerId, wx, wy) {
    const p = this.players[owner];
    const pw = TACTICAL_POWERS.find(x => x.id === powerId);
    if (!p || !pw) return false;
    if (!this.hasPrerequisites(owner, [pw.reqBuilding])) {
      if (owner === 1) this.notify(`ต้องมี ${BUILDINGS[pw.reqBuilding]?.name} ก่อน!`, 'warn');
      return false;
    }
    if ((p.powerCooldowns[powerId] || 0) > 0) return false;
    if (p.credits < pw.cost) {
      if (owner === 1) this.notify(`ต้องการเงิน $${pw.cost}`, 'warn');
      return false;
    }

    p.credits -= pw.cost;
    p.powerCooldowns[powerId] = pw.cooldown;
    this.sound.play('skill', this.panSound(wx));

    if (powerId === 'recon_drone') {
      if (owner === 1) this.fog.addTempReveal(wx, wy, pw.radius, 18);
      this._spawnRing(wx, wy, pw.radius, '#7cd4ff', 1.2);
      if (owner === 1) this.notify('📡 โดรนลาดตระเวนเปิดพื้นที่เรียบร้อย!', 'info', wx, wy);
    } else if (powerId === 'paratroopers') {
      const types = ['rifle', 'rifle', 'rifle', 'rocket', 'rocket'];
      types.forEach((t, i) => {
        const ang = (i / types.length) * Math.PI * 2;
        const ux = Math.max(40, Math.min(this.terrain.width - 40, wx + Math.cos(ang) * 32));
        const uy = Math.max(40, Math.min(this.terrain.height - 40, wy + Math.sin(ang) * 32));
        this._spawnUnit(owner, t, ux, uy);
      });
      this._spawnRing(wx, wy, 90, '#58e07c', 0.8);
      if (owner === 1) this.notify('🪂 ส่งกองหนุนพลร่มลงสมรภูมิแล้ว!', 'gold', wx, wy);
    } else if (powerId === 'field_repair') {
      for (const u of this.units) {
        if (u.owner === owner && u.hp > 0 && Math.hypot(u.x - wx, u.y - wy) <= pw.radius) {
          u.hp = Math.min(u.maxHp, u.hp + Math.round(u.maxHp * 0.45));
        }
      }
      for (const b of this.buildings) {
        if (b.owner === owner && b.hp > 0 && Math.hypot(b.x - wx, b.y - wy) <= pw.radius) {
          b.hp = Math.min(b.maxHp, b.hp + Math.round(b.maxHp * 0.4));
        }
      }
      this._spawnRing(wx, wy, pw.radius, '#4de38f', 0.9);
      if (owner === 1) this.notify('🔧 นาโนซ่อมฉุกเฉินฟื้นฟูพลังชีวิตเรียบร้อย!', 'info', wx, wy);
    } else if (powerId === 'napalm_strike') {
      for (let i = -2; i <= 2; i++) {
        const ox = wx + Math.cos(this.terrain.windAngle) * i * 48;
        const oy = wy + Math.sin(this.terrain.windAngle) * i * 48;
        this.terrain.igniteArea(ox, oy, 72, owner, 14);
        this._explode(ox, oy, 85, 160, owner, '#ff7b29', true);
      }
      if (owner === 1) this.notify('🔥 ทิ้งระเบิดเพลิงปูพรมเผาผลาญเป้าหมาย!', 'gold', wx, wy);
    }
    return true;
  }

  triggerSuperweapon(owner, wx, wy) {
    const p = this.players[owner];
    if (!p || !p.superweaponReady) return false;
    const sw = FACTIONS[p.faction].superweapon;
    p.superweaponReady = false;
    p.superweaponNotified = false;
    p.superweaponTimer = p.superweaponMax;

    this.camera.shake = Math.max(this.camera.shake, 22);
    this.sound.play('nuke', this.panSound(wx));
    if (owner === 1) this.stats.superweaponsFired++;

    if (sw.id === 'ion_cannon' || sw.id === 'garuda_storm') {
      const col = sw.color || '#7cd4ff';
      this.beams.push({ x1: wx, y1: wy - 700, x2: wx, y2: wy, color: col, width: 42, life: 1.1, maxLife: 1.1 });
      if (sw.id === 'garuda_storm') {
        for (let i = 0; i < 4; i++) {
          const ang = (i / 4) * Math.PI * 2;
          this.beams.push({ x1: wx + Math.cos(ang) * 90, y1: wy - 650, x2: wx + Math.cos(ang) * 90, y2: wy + Math.sin(ang) * 90, color: '#ffe57f', kind: 'lightning', width: 16, life: 0.9, maxLife: 0.9 });
        }
      }
      this._explode(wx, wy, sw.radius, sw.damage, owner, col, false);
      this._spawnRing(wx, wy, sw.radius * 1.2, col, 1.3);
    } else if (sw.id === 'nuclear_missile') {
      this._explode(wx, wy, sw.radius, sw.damage, owner, '#ff5c33', true);
      this._spawnRing(wx, wy, sw.radius * 1.35, '#ff8a4c', 1.5);
      this.radZones.push({ x: wx, y: wy, radius: sw.radius * 0.85, life: 16, owner });
    } else {
      // Multi-strike storm (Dragon Firestorm / Divine Wind / Great Bombard)
      const col = sw.color || '#ff9d2e';
      const ignites = sw.id === 'dragon_firestorm' || sw.id === 'great_bombard';
      for (let i = 0; i < 6; i++) {
        const ang = (i / 6) * Math.PI * 2;
        const dist = i === 0 ? 0 : 95;
        const mx = wx + Math.cos(ang) * dist;
        const my = wy + Math.sin(ang) * dist;
        this._explode(mx, my, 125, sw.damage * 0.42, owner, col, ignites);
        if (ignites) this.terrain.igniteArea(mx, my, 110, owner, 16);
      }
      this._spawnRing(wx, wy, sw.radius * 1.25, col, 1.4);
    }

    this.terrain.addCrater(wx, wy, 75);
    this.notify(
      owner === 1 ? `☢ ยิง ${sw.name} ถล่มเป้าหมายสำเร็จ!` : `⚠ ศัตรูยิง ${sw.name} ถล่มฐานเรา!`,
      owner === 1 ? 'gold' : 'danger',
      wx, wy
    );
    return true;
  }

  // ── MAIN FIXED TIMESTEP UPDATE ───────────────────────────────────────────
  update(rawDt) {
    if (!this.running || this.paused || this.winner) return;
    const dt = Math.min(rawDt, 0.05) * this.speedMult;
    this.time += dt;
    if (this.peaceTimer > 0) {
      this.peaceTimer = Math.max(0, this.peaceTimer - dt);
      if (this.peaceTimer === 0 && !this._peaceNotified) {
        this._peaceNotified = true;
        this.notify('📯 ช่วงสงบศึกสิ้นสุดแล้ว — กองทัพทั้งสองฝ่ายพร้อมประลองยุทธ์!', 'gold');
      }
    }
    if (this.camera.shake > 0) this.camera.shake = Math.max(0, this.camera.shake - dt * 36);

    // Spatial hash rebuild
    this.spatialUnits.clear();
    for (const u of this.units) if (u.hp > 0) this.spatialUnits.insert(u);

    // Terrain fire & wind
    this.terrain.update(dt);
    this._updateFiresAndRadiation(dt);

    // Economy, Power, Cooldowns, Superweapons
    this._updatePlayers(dt);

    // Buildings (construction, production, turrets, gates, repair)
    this._updateBuildings(dt);

    // Units (movement, separation, harvesters, engineers, combat, morale)
    this._updateUnits(dt);

    // Projectiles, Beams, Particles, Crates
    this._updateProjectiles(dt);
    this._updateEffects(dt);
    this._updateCrates(dt);

    // AI or Defense Waves
    if (this.options.mode === 'defense') {
      this._updateDefenseMode(dt);
    } else if (this.ai) {
      this.ai.update(dt);
    }

    // Fog of War (throttled ~6 Hz for silky mobile 60 FPS)
    this._fogTick += dt;
    if (this._fogTick >= 0.16) {
      this._fogTick = 0;
      this.fog.update(0.16, this.buildings.filter(b => b.owner === 1), this.units.filter(u => u.owner === 1));
    }

    // Win/Loss check
    this._checkVictory();

    // Notify HUD sync ~5 Hz
    this._hudSyncTimer += rawDt;
    if (this._hudSyncTimer >= 0.2) {
      this._hudSyncTimer = 0;
      if (this.callbacks.onHudSync) this.callbacks.onHudSync();
    }
  }

  _updatePlayers(dt) {
    for (const owner of [1, 2]) {
      const p = this.players[owner];
      if (!p || p.defeated) continue;

      // Passive HQ & Oil Derrick income (+ cozy royal treasury bonus in Chill / Relaxed mode!)
      let passive = (owner === 1 && (this.options.pace === 'chill' || this.options.difficulty === 'relaxed')) ? 9 : 0;
      let hasSuper = false;
      for (const b of this.buildings) {
        if (b.owner !== owner || b.hp <= 0 || b.buildProgress < 1) continue;
        const def = BUILDINGS[b.type];
        if (def.incomePerSec) passive += def.incomePerSec * (b.type === 'hq' ? (1 + (b.level - 1) * 0.5) : 1);
        if (b.isSuperweapon) hasSuper = true;
      }
      p.credits += passive * dt;
      if (owner === 1) this.stats.creditsEarned += passive * dt;

      // Tactical Power cooldowns
      for (const k of Object.keys(p.powerCooldowns)) {
        if (p.powerCooldowns[k] > 0) p.powerCooldowns[k] = Math.max(0, p.powerCooldowns[k] - dt);
      }

      // Superweapon charge
      if (hasSuper && !p.lowPower && this.options.superweapons) {
        if (!p.superweaponReady) {
          p.superweaponTimer -= dt;
          if (p.superweaponTimer <= 0) {
            p.superweaponTimer = 0;
            p.superweaponReady = true;
            if (!p.superweaponNotified) {
              p.superweaponNotified = true;
              const sw = FACTIONS[p.faction].superweapon;
              this.notify(
                owner === 1 ? `☢ ${sw.name} พร้อมยิงแล้ว!` : `⚠ เตือนภัย! ${sw.name} ของศัตรูชาร์จเต็มแล้ว!`,
                owner === 1 ? 'gold' : 'danger'
              );
              this.sound.play('alarm');
            }
          }
        }
      }
    }
  }

  _updateBuildings(dt) {
    let anyDestroyed = false;

    for (const b of this.buildings) {
      if (b.hp <= 0) continue;
      const p = this.players[b.owner];
      const def = BUILDINGS[b.type];

      // Construction progress
      if (b.buildProgress < 1) {
        const rate = (p && p.lowPower ? 0.5 : 1) / Math.max(0.5, b.buildTime);
        const prev = b.buildProgress;
        b.buildProgress = Math.min(1, b.buildProgress + rate * dt);
        b.hp = Math.min(b.maxHp, b.hp + (b.maxHp * 0.8) * (b.buildProgress - prev));
        if (b.buildProgress >= 1) {
          if (b.hp > b.maxHp * 0.96) b.hp = b.maxHp;
          this._recalcPower(b.owner);
          if (def.spawnsHarvester && !b.spawnedBonusHarvester) {
            b.spawnedBonusHarvester = true;
            this._spawnUnit(b.owner, 'harvester', b.x, b.y + b.h * TILE_SIZE * 0.72);
          }
        }
        continue;
      }

      // Active repair or Masonry self-repair
      if (b.repairing && b.hp < b.maxHp && p && p.credits > 2) {
        const heal = 32 * dt;
        const cost = 9 * dt;
        b.hp = Math.min(b.maxHp, b.hp + heal);
        p.credits = Math.max(0, p.credits - cost);
        if (b.hp >= b.maxHp) b.repairing = false;
      } else if ((b.isWall || b.isGate || b.isTurret) && b.owner > 0) {
        const masonry = this.getUpgradeBonus(b.owner, 'fortress_masonry');
        if (masonry > 0 && b.hp < b.maxHp) {
          b.hp = Math.min(b.maxHp, b.hp + masonry * 6 * dt);
        }
      }

      // Auto-Gate open/close animation
      if (b.isGate) {
        const nearFriendly = this.spatialUnits.query(b.x, b.y, 70).some(u => u.owner === b.owner && u.hp > 0);
        const targetOpen = nearFriendly ? 1 : 0;
        b.gateOpen += (targetOpen - b.gateOpen) * Math.min(1, dt * 8);
      }

      // Neutral Oil Derrick proximity capture (if no enemies nearby and friendly units hold it)
      if (b.type === 'oil_derrick' && b.owner === 0) {
        const nearby = this.spatialUnits.query(b.x, b.y, 95).filter(u => u.hp > 0);
        const p1 = nearby.some(u => u.owner === 1);
        const p2 = nearby.some(u => u.owner === 2);
        if (p1 && !p2) {
          b.captureProgress = (b.captureProgress || 0) + dt * 28;
          if (b.captureProgress >= 100) {
            b.owner = 1;
            b.captureProgress = 0;
            this.notify('🛢 ยึดบ่อน้ำมันยุทธศาสตร์สำเร็จ! (+18 เงิน/วิ)', 'gold', b.x, b.y);
            this.sound.play('coin', this.panSound(b.x));
          }
        } else if (p2 && !p1) {
          b.captureProgress = (b.captureProgress || 0) - dt * 28;
          if (b.captureProgress <= -100) {
            b.owner = 2;
            b.captureProgress = 0;
            this.notify('⚠ ศัตรูยึดบ่อน้ำมันยุทธศาสตร์ไปแล้ว!', 'warn', b.x, b.y);
          }
        }
      }

      // Production queue
      if (b.queue.length > 0 && p) {
        const speedBonus = (p.lowPower ? 0.5 : 1) * (1 + this.getUpgradeBonus(b.owner, 'overclock_logistics') * 0.18);
        b.prodTimer -= dt * speedBonus;
        if (b.prodTimer <= 0) {
          const uType = b.queue.shift();
          const spawnX = b.x + (Math.random() - 0.5) * 18;
          const spawnY = b.y + b.h * TILE_SIZE * 0.65;
          const u = this._spawnUnit(b.owner, uType, spawnX, spawnY);
          if (!u.isHarvester) {
            this.commandUnitAttackMove(u, b.rallyX + (Math.random() - 0.5) * 40, b.rallyY + (Math.random() - 0.5) * 40);
          }
          if (b.queue.length > 0) {
            b.prodTimer = UNITS[b.queue[0]].buildTime;
          }
        }
      }

      // Turret combat
      if (b.isTurret && b.weapon && b.owner > 0) {
        if (b.recoil > 0) b.recoil = Math.max(0, b.recoil - dt * 22);
        if (b.needsPower && p && p.lowPower) continue;
        b.fireCooldown -= dt;
        if (b.fireCooldown <= 0) {
          const target = this._findBestTarget(b, true);
          if (target) {
            b.turretAngle = Math.atan2(target.y - b.y, target.x - b.x);
            this._fireWeapon(b, target, true);
          }
        }
      }
    }

    // Cleanup destroyed buildings
    for (let i = this.buildings.length - 1; i >= 0; i--) {
      const b = this.buildings[i];
      if (b.hp <= 0) {
        anyDestroyed = true;
        const def = BUILDINGS[b.type];
        this._spawnExplosionVisual(b.x, b.y, Math.max(b.w, b.h) * 28, '#ff7733');
        this.terrain.addCrater(b.x, b.y, Math.max(b.w, b.h) * 20);
        this.sound.play('explosion', this.panSound(b.x));
        if (def.explodeOnDeath) {
          this._explode(b.x, b.y, def.explodeOnDeath.radius, def.explodeOnDeath.damage, b.owner, '#7aff7a', false);
        }
        if (b.owner === 2) this.stats.buildingsDestroyed++;
        if (this.selectedBuildingId === b.id) this.selectedBuildingId = null;
        this.buildings.splice(i, 1);
      }
    }

    if (anyDestroyed) {
      this.pathfinder.rebuildOccupancy(this.buildings);
      this._recalcPower(1);
      this._recalcPower(2);
    }
  }

  _updateUnits(dt) {
    // Pre-collect heroes for Command Aura
    const heroes = this.units.filter(u => u.isHero && u.hp > 0);
    // Pre-collect stealth detectors
    const detectors = [
      ...this.buildings.filter(b => b.detectStealth && b.hp > 0 && b.buildProgress >= 1),
      ...this.units.filter(u => u.detectStealth && u.hp > 0)
    ];

    for (const u of this.units) {
      if (u.hp <= 0) continue;
      const p = this.players[u.owner];
      const f = FACTIONS[p.faction];

      if (u.recoil > 0) u.recoil = Math.max(0, u.recoil - dt * 20);
      if (u.shieldTimer > 0) u.shieldTimer = Math.max(0, u.shieldTimer - dt);
      if (u.invulnTimer > 0) u.invulnTimer = Math.max(0, u.invulnTimer - dt);
      if (u.revealTimer > 0) u.revealTimer = Math.max(0, u.revealTimer - dt);
      if (u.isHero) {
        for (let i = 0; i < 2; i++) {
          if (u.skillCooldowns[i] > 0) u.skillCooldowns[i] = Math.max(0, u.skillCooldowns[i] - dt);
        }
      }

      // Passive self-heal (Hero, Apocalypse, or 3-Star Elite!)
      const healRate = (u.selfHeal || 0) + (u.vetLevel >= 3 ? 6 : 0);
      if (healRate > 0 && u.hp < u.maxHp) {
        u.hp = Math.min(u.maxHp, u.hp + healRate * dt);
      }

      // Hero Aura & Morale recovery
      const nearHero = heroes.some(h => h.owner === u.owner && Math.hypot(h.x - u.x, h.y - u.y) <= h.auraRadius);
      u.hasAura = nearHero;
      const moraleRecov = (nearHero ? 9 : 3.5) * (p.faction === 'jade' ? 2 : 1) * (1 + this.getUpgradeBonus(u.owner, 'art_of_war') * 0.4);
      u.morale = Math.min(100, u.morale + moraleRecov * dt);

      // Forest Stealth check
      const tile = this.terrain.getTileAtWorld(u.x, u.y);
      u.inForest = (tile === 2);
      u.onHighGround = (tile === 1);
      if (u.stealthInForest && u.inForest && u.revealTimer <= 0) {
        const spotted = detectors.some(d => d.owner !== u.owner && Math.hypot(d.x - u.x, d.y - u.y) < 220);
        u.stealthed = !spotted;
      } else {
        u.stealthed = false;
      }

      // Special AI: Harvester
      if (u.isHarvester) {
        this._updateHarvester(u, dt);
        continue;
      }

      // Special AI: Engineer
      if (u.isEngineer && u.interactBuildingId) {
        const tb = this.buildings.find(b => b.id === u.interactBuildingId && b.hp > 0);
        if (!tb) {
          u.interactBuildingId = null;
        } else if (Math.hypot(tb.x - u.x, tb.y - u.y) <= Math.max(tb.w, tb.h) * TILE_SIZE * 0.72 + 16) {
          this._executeEngineer(u, tb);
          continue;
        }
      }

      // Combat targeting
      u.fireCooldown -= dt;
      let target = null;
      if (u.targetId) {
        target = this._findEntityById(u.targetId);
        if (!target || target.hp <= 0 || target.owner === u.owner) {
          u.targetId = null;
          target = null;
        }
      }

      if (!target && u.weapon && (u.path.length === 0 || u.attackMoveTarget)) {
        target = this._findBestTarget(u, false);
      }

      const range = u.weapon ? this._getEffectiveRange(u, target) : 0;
      const distToTarget = target ? Math.hypot(target.x - u.x, target.y - u.y) - (target.w ? target.w * TILE_SIZE * 0.42 : (target.radius || 10)) : 1e9;

      if (target && u.weapon && distToTarget <= range) {
        // Stop to fire (or kite if artillery inside minRange)
        u.turretAngle = Math.atan2(target.y - u.y, target.x - u.x);
        if (u.fireCooldown <= 0) {
          this._fireWeapon(u, target, false);
        }
        // Only stop moving if not explicitly moving past
        if (u.targetId || u.attackMoveTarget || u.path.length === 0) {
          continue;
        }
      } else if (target && u.targetId && u.path.length === 0) {
        // Chase target
        if (u.domain === 'air') u.path = [{ x: target.x, y: target.y }];
        else u.path = this.pathfinder.findPath(u.x, u.y, target.x, target.y, u.owner);
      }

      // Movement along path
      if (u.path.length > 0) {
        this._moveUnitAlongPath(u, dt);
      } else {
        // Gentle idle separation so units don't stack completely
        this._applySeparation(u, dt, 0.45);
      }
    }

    // Cleanup dead units
    for (let i = this.units.length - 1; i >= 0; i--) {
      const u = this.units[i];
      if (u.hp <= 0) {
        this._spawnExplosionVisual(u.x, u.y, u.class === 'infantry' ? 14 : 26, u.class === 'infantry' ? '#cc3322' : '#ff8833');
        if (u.class !== 'infantry') this.terrain.addScorch(u.x, u.y, 18, 0.45);
        this.sound.play(u.class === 'infantry' ? 'bullet' : 'explosion', this.panSound(u.x));
        if (u.owner === 1) {
          this.stats.unitsLost++;
          this.selectedUnitIds.delete(u.id);
        } else {
          this.stats.enemiesDestroyed++;
        }
        this.units.splice(i, 1);
      }
    }
  }

  _moveUnitAlongPath(u, dt) {
    const wp = u.path[0];
    const dx = wp.x - u.x;
    const dy = wp.y - u.y;
    const dist = Math.hypot(dx, dy);

    if (dist < 14) {
      u.path.shift();
      if (u.path.length === 0) u.attackMoveTarget = null;
      return;
    }

    const form = FORMATIONS.find(f => f.id === u.formation) || FORMATIONS[0];
    const fBonus = FACTIONS[this.players[u.owner].faction].bonuses.formationMult;
    const formSpeed = 1 + (form.speedMult - 1) * fBonus;
    const tile = this.terrain.getTileAtWorld(u.x, u.y);
    const terrainMult = tile === 6 ? 1.12 : (tile === 2 && u.class === 'armor' ? 0.85 : 1);
    const techMult = 1 + this.getUpgradeBonus(u.owner, 'art_of_war') * 0.14;
    const spd = u.speed * formSpeed * terrainMult * techMult;

    let vx = (dx / dist) * spd;
    let vy = (dy / dist) * spd;

    // Soft separation from neighbors
    const sep = this._computeSeparation(u);
    vx += sep.x * 48;
    vy += sep.y * 48;

    const nx = u.x + vx * dt;
    const ny = u.y + vy * dt;

    // Ground collision check against water/cliff/enemy buildings
    if (u.domain === 'air' || this.pathfinder.isTilePassable(Math.floor(nx / TILE_SIZE), Math.floor(ny / TILE_SIZE), u.owner)) {
      u.x = Math.max(16, Math.min(this.terrain.width - 16, nx));
      u.y = Math.max(16, Math.min(this.terrain.height - 16, ny));
    } else {
      // Slide along X or Y or repath
      if (this.pathfinder.isTilePassable(Math.floor(nx / TILE_SIZE), Math.floor(u.y / TILE_SIZE), u.owner)) {
        u.x = nx;
      } else if (this.pathfinder.isTilePassable(Math.floor(u.x / TILE_SIZE), Math.floor(ny / TILE_SIZE), u.owner)) {
        u.y = ny;
      } else {
        const goal = u.path[u.path.length - 1];
        u.path = this.pathfinder.findPath(u.x, u.y, goal.x, goal.y, u.owner);
      }
    }

    u.angle = Math.atan2(dy, dx);
    if (!u.targetId) u.turretAngle = u.angle;

    // Tank track scars!
    if (u.class === 'armor' && u.domain === 'ground') {
      u.trackTimer += dt;
      if (u.trackTimer > 0.32) {
        u.trackTimer = 0;
        this.terrain.addTrackMark(u.x, u.y, u.angle);
      }
    }
  }

  _computeSeparation(u) {
    const near = this.spatialUnits.query(u.x, u.y, u.radius * 2.8);
    let sx = 0, sy = 0;
    for (const o of near) {
      if (o.id === u.id || o.hp <= 0 || o.domain !== u.domain) continue;
      const dx = u.x - o.x, dy = u.y - o.y;
      const d = Math.hypot(dx, dy);
      const minD = u.radius + o.radius + 4;
      if (d > 0.01 && d < minD) {
        const push = (minD - d) / minD;
        sx += (dx / d) * push;
        sy += (dy / d) * push;
      }
    }
    return { x: sx, y: sy };
  }

  _applySeparation(u, dt, strength = 0.5) {
    const s = this._computeSeparation(u);
    if (Math.abs(s.x) < 0.01 && Math.abs(s.y) < 0.01) return;
    const nx = u.x + s.x * 42 * strength * dt;
    const ny = u.y + s.y * 42 * strength * dt;
    if (u.domain === 'air' || this.pathfinder.isTilePassable(Math.floor(nx / TILE_SIZE), Math.floor(ny / TILE_SIZE), u.owner)) {
      u.x = Math.max(16, Math.min(this.terrain.width - 16, nx));
      u.y = Math.max(16, Math.min(this.terrain.height - 16, ny));
    }
  }

  _updateHarvester(u, dt) {
    const p = this.players[u.owner];
    const cap = Math.round(u.carryCapacity * (1 + this.getUpgradeBonus(u.owner, 'overclock_logistics') * 0.25));

    // If manually ordered somewhere
    if (u.path.length > 0 && u.harvestState === 'manual') {
      this._moveUnitAlongPath(u, dt);
      if (u.path.length === 0) u.harvestState = 'idle';
      return;
    }

    if (u.cargo >= cap) {
      u.harvestState = 'to_refinery';
    }

    if (u.harvestState === 'idle' || u.harvestState === 'to_ore') {
      if (!u.targetOre || u.targetOre.amount <= 0) {
        u.targetOre = this.findNearestOre(u.x, u.y);
      }
      if (!u.targetOre) {
        if (u.cargo > 0) u.harvestState = 'to_refinery';
        return;
      }
      const ox = (u.targetOre.tx + 0.5) * TILE_SIZE;
      const oy = (u.targetOre.ty + 0.5) * TILE_SIZE;
      const d = Math.hypot(ox - u.x, oy - u.y);
      if (d <= 28) {
        u.harvestState = 'mining';
        u.path = [];
      } else {
        u.harvestState = 'to_ore';
        if (u.path.length === 0) u.path = this.pathfinder.findPath(u.x, u.y, ox, oy, u.owner);
        this._moveUnitAlongPath(u, dt);
      }
    } else if (u.harvestState === 'mining') {
      if (!u.targetOre || u.targetOre.amount <= 0) {
        u.harvestState = 'idle';
        return;
      }
      const isGem = u.targetOre.type === 'gem';
      const mined = Math.min(u.targetOre.amount, 56 * dt * (isGem ? 1.35 : 1));
      u.targetOre.amount -= mined;
      u.cargo += mined * (isGem ? 1.65 : 1.0);
      if (Math.random() < 0.15) {
        this.particles.push({
          x: u.x + (Math.random() - 0.5) * 14, y: u.y + (Math.random() - 0.5) * 14,
          vx: (Math.random() - 0.5) * 24, vy: -18 - Math.random() * 18,
          size: 3, color: isGem ? '#5ef2ff' : '#ffd15c', life: 0.45, maxLife: 0.45
        });
      }
      if (u.cargo >= cap) {
        u.cargo = cap;
        u.harvestState = 'to_refinery';
        u.path = [];
      }
    } else if (u.harvestState === 'to_refinery') {
      const ref = this._findNearestRefinery(u.owner, u.x, u.y);
      if (!ref) return;
      const d = Math.hypot(ref.x - u.x, ref.y - u.y);
      if (d <= 78) {
        const gain = Math.round(u.cargo);
        p.credits += gain;
        if (u.owner === 1) {
          this.stats.creditsEarned += gain;
          this._spawnFloatingText(ref.x, ref.y - 26, `+$${gain}`, '#ffd166');
          this.sound.play('coin', this.panSound(ref.x));
        }
        u.cargo = 0;
        u.harvestState = 'to_ore';
        u.path = [];
      } else {
        if (u.path.length === 0) u.path = this.pathfinder.findPath(u.x, u.y, ref.x, ref.y + 38, u.owner);
        this._moveUnitAlongPath(u, dt);
      }
    }
  }

  _executeEngineer(u, b) {
    if (b.owner === u.owner) {
      b.hp = Math.min(b.maxHp, b.hp + Math.round(b.maxHp * 0.65));
      this._spawnFloatingText(b.x, b.y - 24, '+ซ่อมด่วน!', '#4de38f');
      this.sound.play('build', this.panSound(b.x));
      u.hp = 0; // consumed
    } else if (b.owner === 0 || b.hp <= b.maxHp * 0.48) {
      const oldOwner = b.owner;
      b.owner = u.owner;
      b.hp = Math.max(b.hp, Math.round(b.maxHp * 0.5));
      this._recalcPower(1);
      this._recalcPower(2);
      this._spawnFloatingText(b.x, b.y - 24, '⚑ ยึดครองสำเร็จ!', '#ffd166');
      this.sound.play('skill', this.panSound(b.x));
      if (u.owner === 1) {
        this.notify(`🔧 วิศวกรยึด ${b.name} สำเร็จ!`, 'gold', b.x, b.y);
      } else if (oldOwner === 1) {
        this.notify(`⚠ วิศวกรศัตรูยึด ${b.name} ของเราไปแล้ว!`, 'danger', b.x, b.y);
      }
      u.hp = 0;
    } else {
      if (u.owner === 1) this.notify('สิ่งก่อสร้างศัตรูต้องมีเลือดต่ำกว่า 48% จึงจะยึดได้!', 'warn');
      u.interactBuildingId = null;
    }
  }

  findNearestOre(wx, wy) {
    let best = null, bestD = 1e9;
    for (const o of this.ore) {
      if (o.amount <= 0) continue;
      const d = Math.hypot((o.tx + 0.5) * TILE_SIZE - wx, (o.ty + 0.5) * TILE_SIZE - wy);
      // Slight preference for high-value gems when close
      const score = o.type === 'gem' ? d * 0.78 : d;
      if (score < bestD) { bestD = score; best = o; }
    }
    return best;
  }

  _findNearestRefinery(owner, wx, wy) {
    let best = null, bestD = 1e9;
    for (const b of this.buildings) {
      if (b.owner !== owner || b.type !== 'refinery' || b.hp <= 0 || b.buildProgress < 1) continue;
      const d = Math.hypot(b.x - wx, b.y - wy);
      if (d < bestD) { bestD = d; best = b; }
    }
    return best;
  }

  // ── COMBAT & WEAPONS ─────────────────────────────────────────────────────
  _getEffectiveRange(attacker, target = null) {
    const w = attacker.weapon;
    if (!w) return 0;
    const p = this.players[attacker.owner];
    const f = FACTIONS[p.faction];
    let r = w.range * f.bonuses.rangeMult;
    const attHigh = this.terrain.getTileAtWorld(attacker.x, attacker.y) === 1;
    const tgtHigh = target ? this.terrain.getTileAtWorld(target.x, target.y) === 1 : false;
    if (attHigh && !tgtHigh) r *= 1.2; // High Ground range advantage!
    return r;
  }

  _findBestTarget(attacker, isBuilding) {
    const w = attacker.weapon;
    if (!w) return null;
    const maxR = this._getEffectiveRange(attacker) + (isBuilding ? 0 : 75);
    const minR = w.minRange || 0;

    let best = null;
    let bestScore = -1e9;

    // Enemy units
    const candUnits = this.spatialUnits.query(attacker.x, attacker.y, maxR);
    for (const u of candUnits) {
      if (u.owner === attacker.owner || u.hp <= 0 || u.stealthed) continue;
      if (!w.targets.includes(u.domain)) continue;
      const d = Math.hypot(u.x - attacker.x, u.y - attacker.y);
      if (d > maxR || d < minR) continue;
      const score = 1000 - d + (u.isHero ? 180 : 0) + (w.bonusVs?.[u.class] || 1) * 120;
      if (score > bestScore) { bestScore = score; best = u; }
    }
    if (best) return best;

    // Enemy buildings
    if (w.targets.includes('ground')) {
      for (const b of this.buildings) {
        if (b.owner === attacker.owner || b.owner === 0 || b.hp <= 0) continue;
        const d = Math.hypot(b.x - attacker.x, b.y - attacker.y) - b.w * TILE_SIZE * 0.4;
        if (d > maxR || d < minR) continue;
        const score = 600 - d + (b.isTurret ? 220 : 0) + (b.isWall ? -180 : 0);
        if (score > bestScore) { bestScore = score; best = b; }
      }
    }
    return best;
  }

  _fireWeapon(attacker, target, isBuilding) {
    const w = attacker.weapon;
    const p = this.players[attacker.owner];
    const f = FACTIONS[p.faction];

    // Rate of fire modulated by Hero Aura, Veterancy, and Morale
    let rateMult = 1;
    if (!isBuilding) {
      if (attacker.hasAura) rateMult *= 1.22;
      if (attacker.vetLevel >= 2) rateMult *= 1.18;
      if (attacker.morale < 35) rateMult *= 0.8;
      else if (attacker.morale > 85) rateMult *= 1.12;
      attacker.revealTimer = 2.4; // Firing reveals forest stealth briefly
    }
    attacker.fireCooldown = w.rate / rateMult;
    attacker.recoil = 6;

    // Damage calculation
    let dmg = w.damage * (1 + this.getUpgradeBonus(attacker.owner, 'depleted_shells') * 0.18);
    if (!isBuilding) {
      const form = FORMATIONS.find(x => x.id === attacker.formation) || FORMATIONS[0];
      dmg *= (1 + (form.dmgMult - 1) * f.bonuses.formationMult);
      dmg *= (1 + attacker.vetLevel * 0.16);
    }
    if (w.ignites) dmg *= f.bonuses.fireMult;
    // High ground downhill bonus (+15%!)
    const attHigh = this.terrain.getTileAtWorld(attacker.x, attacker.y) === 1;
    const tgtHigh = this.terrain.getTileAtWorld(target.x, target.y) === 1;
    if (attHigh && !tgtHigh) dmg *= 1.15;

    // Prism Tower link boost (Red Alert 2 signature mechanic!)
    if (isBuilding && attacker.type === 'prism_tower') {
      const allies = this.buildings.filter(b =>
        b.owner === attacker.owner && b.id !== attacker.id && b.type === 'prism_tower' &&
        b.hp > 0 && b.buildProgress >= 1 && !p.lowPower && Math.hypot(b.x - attacker.x, b.y - attacker.y) <= 230
      );
      const boostCount = Math.min(3, allies.length);
      for (let i = 0; i < boostCount; i++) {
        dmg *= 1.42;
        this.beams.push({ x1: allies[i].x, y1: allies[i].y - 10, x2: attacker.x, y2: attacker.y - 10, color: '#9ee8ff', width: 3, life: 0.25, maxLife: 0.25 });
      }
    }

    const pan = this.panSound(attacker.x);

    // Instant hitscan beams (Prism & Tesla Lightning & Sniper)
    if (w.type === 'prism' || w.type === 'lightning' || w.type === 'sniper') {
      const color = w.type === 'lightning' ? '#70d6ff' : (w.type === 'prism' ? '#c2f0ff' : '#ffe680');
      this.beams.push({
        x1: attacker.x, y1: attacker.y - (isBuilding ? 10 : 4),
        x2: target.x, y2: target.y,
        color, width: w.type === 'sniper' ? 2 : 5,
        isLightning: w.type === 'lightning',
        life: 0.24, maxLife: 0.24
      });
      this._applyDamage(target, dmg, attacker, w);

      // Chain lightning / prism scatter!
      if (w.chainCount) {
        const extra = this.spatialUnits.query(target.x, target.y, 125)
          .filter(u => u.owner !== attacker.owner && u.id !== target.id && u.hp > 0)
          .slice(0, w.chainCount);
        for (const e of extra) {
          this.beams.push({
            x1: target.x, y1: target.y, x2: e.x, y2: e.y,
            color, width: 3, isLightning: w.type === 'lightning', life: 0.22, maxLife: 0.22
          });
          this._applyDamage(e, dmg * 0.55, attacker, w);
        }
      }
      this.sound.play(w.type === 'lightning' ? 'lightning' : (w.type === 'prism' ? 'prism' : 'bullet'), pan);
      return;
    }

    // Projectile weapons
    const speedMap = { bullet: 520, cannon: 390, missile: 340, artillery: 230, flame: 270, flame_rocket: 310 };
    const spd = speedMap[w.type] || 380;
    const dist = Math.hypot(target.x - attacker.x, target.y - attacker.y);
    this.projectiles.push({
      owner: attacker.owner,
      attackerId: attacker.id,
      type: w.type,
      x: attacker.x + Math.cos(attacker.turretAngle) * 14,
      y: attacker.y + Math.sin(attacker.turretAngle) * 14,
      startX: attacker.x,
      startY: attacker.y,
      tx: target.x,
      ty: target.y,
      targetId: w.type === 'missile' ? target.id : null,
      speed: spd,
      progress: 0,
      totalDist: Math.max(10, dist),
      arcHeight: (w.type === 'artillery' || w.type === 'flame_rocket') ? Math.min(115, dist * 0.28) : 0,
      damage: dmg,
      weapon: w
    });

    const sfx = w.type === 'bullet' ? 'bullet' : (w.type === 'flame' || w.type === 'flame_rocket' ? 'flame' : (w.type === 'missile' ? 'missile' : 'cannon'));
    this.sound.play(sfx, pan);
  }

  _updateProjectiles(dt) {
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const pr = this.projectiles[i];
      if (pr.targetId) {
        const tgt = this._findEntityById(pr.targetId);
        if (tgt && tgt.hp > 0) { pr.tx = tgt.x; pr.ty = tgt.y; }
      }
      pr.progress += (pr.speed * dt) / pr.totalDist;
      const t = Math.min(1, pr.progress);
      pr.x = pr.startX + (pr.tx - pr.startX) * t;
      pr.y = pr.startY + (pr.ty - pr.startY) * t;
      pr.z = pr.arcHeight > 0 ? Math.sin(t * Math.PI) * pr.arcHeight : 0;

      // Smoke/flame trail
      if (pr.type === 'missile' || pr.type === 'flame_rocket' || pr.type === 'flame') {
        this.particles.push({
          x: pr.x, y: pr.y - pr.z,
          vx: (Math.random() - 0.5) * 14, vy: (Math.random() - 0.5) * 14,
          size: pr.type === 'flame' ? 7 : 3.5,
          color: pr.type === 'missile' ? 'rgba(220,220,220,0.65)' : '#ff8822',
          life: 0.25, maxLife: 0.25
        });
      }

      if (pr.progress >= 1) {
        const attacker = this._findEntityById(pr.attackerId);
        if (pr.weapon.splash) {
          this._explode(pr.tx, pr.ty, pr.weapon.splash, pr.damage, pr.owner, pr.weapon.ignites ? '#ff7a22' : '#ffaa44', !!pr.weapon.ignites, attacker, pr.weapon);
        } else {
          const hit = this._findHitNear(pr.tx, pr.ty, pr.owner, 26);
          if (hit) this._applyDamage(hit, pr.damage, attacker, pr.weapon);
          this._spawnExplosionVisual(pr.tx, pr.ty, 10, '#ffd066');
        }
        this.projectiles.splice(i, 1);
      }
    }
  }

  _explode(wx, wy, radius, baseDmg, owner, color, ignites = false, attacker = null, weapon = null) {
    this._spawnExplosionVisual(wx, wy, Math.min(70, radius * 0.65), color);
    if (radius >= 55) {
      this.terrain.addCrater(wx, wy, Math.min(48, radius * 0.45));
      this.camera.shake = Math.max(this.camera.shake, Math.min(12, radius * 0.08));
    }
    if (ignites) {
      this.terrain.igniteArea(wx, wy, radius * 0.85, owner, 10);
    }

    const nearU = this.spatialUnits.query(wx, wy, radius + 20);
    for (const u of nearU) {
      if (u.owner === owner || u.hp <= 0) continue;
      if (weapon && weapon.targets && !weapon.targets.includes(u.domain)) continue;
      const d = Math.hypot(u.x - wx, u.y - wy);
      if (d > radius + u.radius) continue;
      const falloff = 1 - (d / (radius + u.radius + 10)) * 0.6;
      const form = FORMATIONS.find(x => x.id === u.formation) || FORMATIONS[0];
      this._applyDamage(u, baseDmg * falloff * form.splashResist, attacker, weapon);
    }

    for (const b of this.buildings) {
      if (b.owner === owner || b.owner === 0 || b.hp <= 0) continue;
      const d = Math.hypot(b.x - wx, b.y - wy) - b.w * TILE_SIZE * 0.4;
      if (d > radius) continue;
      const falloff = Math.max(0.35, 1 - Math.max(0, d) / (radius + 20));
      this._applyDamage(b, baseDmg * falloff, attacker, weapon);
    }
  }

  _applyDamage(target, rawDmg, attacker, weapon) {
    if (!target || target.hp <= 0) return;
    if (target.invulnTimer > 0) return; // Iron Curtain!

    let mult = 1;
    const isBldg = target.tx !== undefined;
    const tgtClass = isBldg ? 'building' : target.class;
    if (weapon && weapon.bonusVs && weapon.bonusVs[tgtClass]) {
      mult *= weapon.bonusVs[tgtClass];
    }

    if (!isBldg) {
      // Formation armor bonus
      const form = FORMATIONS.find(x => x.id === target.formation) || FORMATIONS[0];
      const fBonus = FACTIONS[this.players[target.owner].faction].bonuses.formationMult;
      const armorMult = 1 + (form.armorMult - 1) * fBonus;
      mult /= armorMult;

      // Forest cover (-25% ranged damage, except fire!)
      if (target.inForest && (!weapon || !weapon.ignites)) mult *= 0.75;
      if (target.shieldTimer > 0) mult *= 0.42;

      // Morale damage!
      if (weapon && weapon.moraleDamage) {
        target.morale = Math.max(10, target.morale - weapon.moraleDamage);
      }
    }

    const finalDmg = Math.max(2, rawDmg * mult);
    target.hp -= finalDmg;

    // Veterancy promotion on kill!
    if (target.hp <= 0 && attacker && attacker.kills !== undefined) {
      attacker.kills++;
      if (attacker.vetLevel !== undefined) {
        const nextVet = attacker.kills >= 9 ? 3 : (attacker.kills >= 5 ? 2 : (attacker.kills >= 2 ? 1 : 0));
        if (nextVet > attacker.vetLevel) {
          attacker.vetLevel = nextVet;
          attacker.maxHp = Math.round(attacker.maxHp * 1.15);
          attacker.hp = Math.min(attacker.maxHp, attacker.hp + Math.round(attacker.maxHp * 0.35));
          this._spawnFloatingText(attacker.x, attacker.y - 20, '★'.repeat(nextVet) + ' เลื่อนยศ!', '#ffd166');
        }
      }
    }
  }

  _updateFiresAndRadiation(dt) {
    // Burn units standing in fires (Three Kingdoms Red Cliffs fire warfare!)
    for (const f of this.terrain.fires.values()) {
      const near = this.spatialUnits.query(f.x, f.y, 34);
      for (const u of near) {
        if (u.hp <= 0 || u.domain === 'air' || u.invulnTimer > 0) continue;
        const dmg = (u.class === 'infantry' ? 28 : 14) * f.intensity * dt;
        u.hp -= dmg;
        u.morale = Math.max(5, u.morale - 18 * dt);
      }
    }

    // Nuclear radiation zones
    for (let i = this.radZones.length - 1; i >= 0; i--) {
      const rz = this.radZones[i];
      rz.life -= dt;
      const near = this.spatialUnits.query(rz.x, rz.y, rz.radius);
      for (const u of near) {
        if (u.hp <= 0 || u.invulnTimer > 0) continue;
        u.hp -= (u.class === 'infantry' ? 32 : 16) * dt;
      }
      if (rz.life <= 0) this.radZones.splice(i, 1);
    }
  }

  _updateCrates(dt) {
    this._crateTimer -= dt;
    if (this._crateTimer <= 0 && this.crates.length < 3) {
      this._crateTimer = 42 + Math.random() * 25;
      for (let attempt = 0; attempt < 20; attempt++) {
        const tx = 14 + Math.floor(Math.random() * (this.mapData.cols - 28));
        const ty = 4 + Math.floor(Math.random() * (this.mapData.rows - 8));
        if (this.pathfinder.isTilePassable(tx, ty, 1)) {
          const kinds = ['credits', 'heal', 'veteran'];
          this.crates.push({
            id: NEXT_ID++,
            x: (tx + 0.5) * TILE_SIZE,
            y: (ty + 0.5) * TILE_SIZE,
            kind: kinds[Math.floor(Math.random() * kinds.length)]
          });
          break;
        }
      }
    }

    for (let i = this.crates.length - 1; i >= 0; i--) {
      const c = this.crates[i];
      const u = this.spatialUnits.query(c.x, c.y, 26).find(x => x.hp > 0 && x.domain === 'ground');
      if (u) {
        const p = this.players[u.owner];
        if (c.kind === 'credits') {
          p.credits += 380;
          this._spawnFloatingText(c.x, c.y, '+$380 กล่องเสบียง!', '#ffd166');
        } else if (c.kind === 'heal') {
          for (const ally of this.units) if (ally.owner === u.owner && ally.hp > 0) ally.hp = ally.maxHp;
          this._spawnFloatingText(c.x, c.y, '+ฟื้นพลังทั้งทัพ!', '#4de38f');
        } else {
          u.vetLevel = Math.min(3, u.vetLevel + 1);
          u.maxHp = Math.round(u.maxHp * 1.2);
          u.hp = u.maxHp;
          this._spawnFloatingText(c.x, c.y, '★ เลื่อนยศพิเศษ!', '#7cd4ff');
        }
        if (u.owner === 1) this.sound.play('coin', this.panSound(c.x));
        this.crates.splice(i, 1);
      }
    }
  }

  // ── DEFENSE / FORTRESS WAVE MODE ─────────────────────────────────────────
  skipPrepPhase() {
    if (this.options.mode === 'defense' && !this.defenseState.inWave && this.defenseState.prepTimer > 2) {
      this.defenseState.prepTimer = 1;
      this.notify('⚔ เริ่มระลอกศัตรูทันที!', 'gold');
    }
  }

  _updateDefenseMode(dt) {
    const ds = this.defenseState;
    const enemiesAlive = this.units.filter(u => u.owner === 2 && u.hp > 0).length;

    if (!ds.inWave) {
      ds.prepTimer -= dt;
      if (ds.prepTimer <= 0) {
        ds.wave++;
        ds.inWave = true;
        this._spawnDefenseWave(ds.wave);
      }
    } else if (enemiesAlive === 0) {
      ds.inWave = false;
      if (ds.wave >= ds.totalWaves) {
        this.winner = 1;
        this.sound.play('victory');
        if (this.callbacks.onGameOver) this.callbacks.onGameOver(1, this.stats);
        return;
      }
      const reward = 450 + ds.wave * 140;
      this.players[1].credits += reward;
      ds.prepTimer = 24;
      this.notify(`🏆 ผ่านระลอกที่ ${ds.wave}/${ds.totalWaves}! รับรางวัล +$${reward} เตรียมซ่อมและเสริมป้อม!`, 'gold');
      this.sound.play('coin');
    }
  }

  _spawnDefenseWave(wave) {
    const hq = this.buildings.find(b => b.owner === 1 && b.type === 'hq');
    if (!hq) return;
    const es = this.mapData.def.enemyStart;
    const spawnPoints = [
      { x: es.tx * TILE_SIZE, y: Math.max(120, (es.ty - 9) * TILE_SIZE) },
      { x: es.tx * TILE_SIZE, y: es.ty * TILE_SIZE },
      { x: es.tx * TILE_SIZE, y: Math.min(this.terrain.height - 120, (es.ty + 9) * TILE_SIZE) }
    ];

    const list = [];
    for (let i = 0; i < 3 + wave * 2; i++) list.push(i % 2 === 0 ? 'rifle' : 'rocket');
    for (let i = 0; i < 1 + wave; i++) list.push(wave >= 4 && i % 2 === 0 ? 'heavy_tank' : 'tank');
    if (wave >= 3) for (let i = 0; i < Math.floor(wave / 2); i++) list.push('artillery');
    if (wave >= 4) for (let i = 0; i < Math.floor(wave / 2); i++) list.push('chopper');
    if (wave >= 6) {
      const f = FACTIONS[this.players[2].faction];
      list.push(f.uniqueUnit, f.uniqueUnit);
    }
    if (wave === this.defenseState.totalWaves) list.push('hero');

    list.forEach((uType, idx) => {
      const sp = spawnPoints[idx % spawnPoints.length];
      const u = this._spawnUnit(2, uType, sp.x + (Math.random() - 0.5) * 90, sp.y + (Math.random() - 0.5) * 90);
      this.commandUnitAttackMove(u, hq.x, hq.y);
    });

    this.notify(`🚨 ระลอกที่ ${wave}/${this.defenseState.totalWaves} บุกเข้ามาแล้ว! (${list.length} หน่วย)`, 'danger', es.tx * TILE_SIZE, es.ty * TILE_SIZE);
    this.sound.play('alarm');
  }

  _checkVictory() {
    const p1Alive = this.buildings.some(b => b.owner === 1 && b.hp > 0 && !b.isWall);
    if (!p1Alive) {
      this.winner = 2;
      this.sound.play('alarm');
      if (this.callbacks.onGameOver) this.callbacks.onGameOver(2, this.stats);
      return;
    }
    if (this.options.mode !== 'defense') {
      const p2Alive = this.buildings.some(b => b.owner === 2 && b.hp > 0 && !b.isWall) || this.units.some(u => u.owner === 2 && u.hp > 0);
      if (!p2Alive) {
        this.winner = 1;
        this.sound.play('victory');
        if (this.callbacks.onGameOver) this.callbacks.onGameOver(1, this.stats);
      }
    }
  }

  // ── HELPERS & VISUAL FX ──────────────────────────────────────────────────
  _findEntityById(id) {
    return this.units.find(u => u.id === id) || this.buildings.find(b => b.id === id) || null;
  }

  _findHitNear(wx, wy, attackerOwner, r) {
    const u = this.spatialUnits.query(wx, wy, r).find(x => x.owner !== attackerOwner && x.hp > 0);
    if (u) return u;
    return this.buildings.find(b => b.owner !== attackerOwner && b.owner !== 0 && b.hp > 0 && Math.hypot(b.x - wx, b.y - wy) <= b.w * TILE_SIZE * 0.55 + r) || null;
  }

  _spawnExplosionVisual(x, y, radius, color) {
    this.pings.push({ x, y, color, radius, life: 0.34, maxLife: 0.34, isBlast: true });
    const count = Math.min(20, Math.max(5, Math.floor(radius * 0.4)));
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = 25 + Math.random() * radius * 2.4;
      this.particles.push({
        x, y,
        vx: Math.cos(a) * spd, vy: Math.sin(a) * spd,
        size: 2.5 + Math.random() * 4.5,
        color: i % 3 === 0 ? '#fff5c0' : color,
        life: 0.3 + Math.random() * 0.38,
        maxLife: 0.68
      });
    }
  }

  _spawnRing(x, y, radius, color, dur = 0.8) {
    this.pings.push({ x, y, color, radius, life: dur, maxLife: dur, isBlast: true });
  }

  _spawnFloatingText(x, y, text, color = '#ffd166') {
    this.floatingTexts.push({ x, y, text, color, life: 1.35, maxLife: 1.35 });
  }

  _updateEffects(dt) {
    for (let i = this.beams.length - 1; i >= 0; i--) {
      this.beams[i].life -= dt;
      if (this.beams[i].life <= 0) this.beams.splice(i, 1);
    }
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const pt = this.particles[i];
      pt.x += pt.vx * dt;
      pt.y += pt.vy * dt;
      pt.vx *= 0.94;
      pt.vy *= 0.94;
      pt.life -= dt;
      if (pt.life <= 0) this.particles.splice(i, 1);
    }
    for (let i = this.pings.length - 1; i >= 0; i--) {
      this.pings[i].life -= dt;
      if (this.pings[i].life <= 0) this.pings.splice(i, 1);
    }
    for (let i = this.floatingTexts.length - 1; i >= 0; i--) {
      const ft = this.floatingTexts[i];
      ft.y -= 26 * dt;
      ft.life -= dt;
      if (ft.life <= 0) this.floatingTexts.splice(i, 1);
    }
  }

  // ── CLOUD SAVE & LOAD ────────────────────────────────────────────────────
  exportState() {
    return {
      v: 1,
      time: this.time,
      options: this.options,
      players: this.players,
      defenseState: this.defenseState,
      stats: this.stats,
      ore: this.ore,
      buildings: this.buildings.map(b => ({ ...b })),
      units: this.units.map(u => ({ ...u, targetOre: null, path: [] })),
      crates: this.crates
    };
  }

  importState(st) {
    if (!st || !st.options) return false;
    this.startMatch(st.options);
    this.time = st.time || 0;
    this.players = st.players;
    this.defenseState = st.defenseState || this.defenseState;
    this.stats = st.stats || this.stats;
    this.ore = st.ore || this.ore;
    this.buildings = st.buildings || [];
    this.units = st.units || [];
    this.crates = st.crates || [];
    NEXT_ID = Math.max(
      ...this.buildings.map(b => b.id),
      ...this.units.map(u => u.id),
      10
    ) + 1;
    this.pathfinder.rebuildOccupancy(this.buildings);
    this._recalcPower(1);
    this._recalcPower(2);
    const hq = this.buildings.find(b => b.owner === 1 && b.type === 'hq');
    if (hq) this.centerCameraOn(hq.x, hq.y);
    this.notify('💾 โหลดสมรภูมิที่บันทึกไว้สำเร็จ!', 'gold');
    return true;
  }
}
