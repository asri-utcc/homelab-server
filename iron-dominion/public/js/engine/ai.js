// Strategic AI Commander — Base Construction, Economy, Fortifications, Combined-Arms Attacks & Superweapons
import { BUILDINGS, UNITS, TILE_SIZE } from '../config/catalog.js';
import { FACTIONS } from '../config/factions.js';

const DIFF_CFG = {
  relaxed:   { thinkInterval: 4.5, incomeMult: 0.72, attackSize: 4,  maxUnits: 12, buildSuper: false, harass: false, waveGap: 68 },
  easy:      { thinkInterval: 3.6, incomeMult: 0.85, attackSize: 5,  maxUnits: 16, buildSuper: false, harass: false, waveGap: 52 },
  normal:    { thinkInterval: 2.4, incomeMult: 1.02, attackSize: 8,  maxUnits: 24, buildSuper: true,  harass: true,  waveGap: 42 },
  hard:      { thinkInterval: 1.5, incomeMult: 1.25, attackSize: 11, maxUnits: 34, buildSuper: true,  harass: true,  waveGap: 32 },
  commander: { thinkInterval: 1.0, incomeMult: 1.50, attackSize: 14, maxUnits: 44, buildSuper: true,  harass: true,  waveGap: 25 }
};

export class StrategicAI {
  constructor(game, owner = 2, difficulty = 'relaxed') {
    this.game = game;
    this.owner = owner;
    this.difficulty = difficulty;
    this.cfg = DIFF_CFG[difficulty] || DIFF_CFG.normal;
    this.thinkTimer = 2.5;
    this.attackCooldown = Math.max(32, (this.cfg.waveGap || 42));
    this.waveCount = 0;
  }

  update(dt) {
    const g = this.game;
    const p = g.players[this.owner];
    if (!p || p.defeated) return;

    // Slight AI income scaling
    if (this.cfg.incomeMult > 1) {
      p.credits += (this.cfg.incomeMult - 1) * 14 * dt;
    }

    this.thinkTimer -= dt;
    this.attackCooldown -= dt;
    if (this.thinkTimer > 0) return;
    this.thinkTimer = this.cfg.thinkInterval;

    const myBuildings = g.buildings.filter(b => b.owner === this.owner && b.hp > 0);
    if (myBuildings.length === 0) return;

    const hq = myBuildings.find(b => b.type === 'hq') || myBuildings[0];
    const myUnits = g.units.filter(u => u.owner === this.owner && u.hp > 0);
    const combatUnits = myUnits.filter(u => !u.isHarvester && !u.isEngineer);
    const faction = FACTIONS[p.faction];

    // 1. Repair damaged critical structures
    for (const b of myBuildings) {
      if (b.hp < b.maxHp * 0.72 && !b.repairing && p.credits > 250) {
        b.repairing = true;
      }
    }

    // 2. Defend base if enemy units are near HQ
    const threatNearBase = g.units.find(u =>
      u.owner !== this.owner && u.hp > 0 &&
      Math.hypot(u.x - hq.x, u.y - hq.y) < 420
    );
    if (threatNearBase && combatUnits.length > 0) {
      for (const u of combatUnits) {
        if (!u.targetId && Math.hypot(u.x - hq.x, u.y - hq.y) < 750) {
          g.commandUnitAttackMove(u, threatNearBase.x, threatNearBase.y);
        }
      }
    }

    // 3. Base Building Priority Order
    this._manageBaseBuilding(hq, myBuildings, p, faction);

    // 4. Unit Production
    this._manageProduction(myBuildings, myUnits, p, faction);

    // 5. Capture neutral Oil Derricks with Engineer
    const eng = myUnits.find(u => u.isEngineer && !u.targetId && u.path.length === 0);
    if (eng) {
      const neutralOil = g.buildings.find(b => b.type === 'oil_derrick' && b.owner === 0 && b.hp > 0);
      if (neutralOil) {
        g.commandUnitInteract(eng, neutralOil);
      }
    }

    // 6. Launch Coordinated Combined-Arms Attacks (strictly waits until Peace Period ends!)
    if ((g.peaceTimer || 0) <= 0 && this.attackCooldown <= 0 && combatUnits.length >= this.cfg.attackSize) {
      this._launchAttack(combatUnits, hq);
      const baseGap = this.cfg.waveGap || 42;
      this.attackCooldown = Math.max(24, baseGap - this.waveCount * 2);
      this.waveCount++;
    }

    // 7. Hero Skills & Superweapons (no offensive superweapons during peace!)
    if ((g.peaceTimer || 0) <= 0) {
      this._manageSuperAndHero(myUnits, p, faction);
    }
  }

  _countType(buildings, type) {
    return buildings.filter(b => b.type === type).length;
  }

  _manageBaseBuilding(hq, myBuildings, p, faction) {
    const g = this.game;
    const count = (t) => this._countType(myBuildings, t);
    const desired = [];

    // Power first if low or low headroom
    if (p.powerProduced - p.powerConsumed < 25) {
      desired.push(count('radar') > 0 && p.credits >= 520 ? 'reactor' : 'power');
    }
    if (count('refinery') < 1) desired.push('refinery');
    if (count('barracks') < 1) desired.push('barracks');
    if (count('pillbox') < 2) desired.push('pillbox');
    if (count('factory') < 1) desired.push('factory');
    if (count('refinery') < 2 && p.credits > 650) desired.push('refinery');
    if (count('radar') < 1) desired.push('radar');
    if (count('sam_turret') < 2) desired.push('sam_turret');
    if (count(faction.uniqueDefense) < 2) desired.push(faction.uniqueDefense);
    if (count('helipad') < 1 && this.cfg.harass) desired.push('helipad');
    if (count('tech_center') < 1) desired.push('tech_center');
    if (count('howitzer') < 1) desired.push('howitzer');
    if (this.cfg.buildSuper && g.options.superweapons && count('superweapon') < 1) {
      desired.push('superweapon');
    }
    if (count(faction.uniqueDefense) < 4 && p.credits > 900) desired.push(faction.uniqueDefense);

    for (const bType of desired) {
      const def = BUILDINGS[bType];
      if (!def) continue;
      if (p.credits < def.cost) break;
      if (!g.hasPrerequisites(this.owner, def.req)) continue;

      // Pick smart placement: turrets toward player HQ, economy near ore/HQ
      const spot = this._findBuildSpot(hq, bType);
      if (spot) {
        g.placeBuilding(this.owner, bType, spot.tx, spot.ty);
        break;
      }
    }
  }

  _findBuildSpot(hq, bType) {
    const g = this.game;
    const def = BUILDINGS[bType];
    const playerHQ = g.buildings.find(b => b.owner === 1 && b.type === 'hq');
    const dirX = playerHQ ? Math.sign(playerHQ.tx - hq.tx) : -1;
    const dirY = playerHQ ? Math.sign(playerHQ.ty - hq.ty) : 0;

    let best = null;
    let bestScore = -1e9;

    for (let attempt = 0; attempt < 42; attempt++) {
      const spread = def.isTurret ? 9 : 7;
      const ox = Math.round((Math.random() - 0.5) * spread * 2) + (def.isTurret ? dirX * 4 : 0);
      const oy = Math.round((Math.random() - 0.5) * spread * 2) + (def.isTurret ? dirY * 2 : 0);
      const tx = hq.tx + ox;
      const ty = hq.ty + oy;
      if (!g.canPlaceBuilding(this.owner, bType, tx, ty, true)) continue;

      let score = 0;
      const distHQ = Math.hypot(tx - hq.tx, ty - hq.ty);
      if (def.isTurret && playerHQ) {
        const distEnemy = Math.hypot(tx - playerHQ.tx, ty - playerHQ.ty);
        score = -distEnemy * 2 + distHQ * 0.6;
      } else if (bType === 'refinery') {
        // Prefer closer to ore
        const ore = g.findNearestOre((tx + 1) * TILE_SIZE, (ty + 1) * TILE_SIZE);
        score = ore ? -Math.hypot(ore.tx - tx, ore.ty - ty) * 2 : -distHQ;
      } else {
        score = -distHQ;
      }

      if (score > bestScore) {
        bestScore = score;
        best = { tx, ty };
      }
    }
    return best;
  }

  _manageProduction(myBuildings, myUnits, p, faction) {
    const g = this.game;
    if (myUnits.length >= this.cfg.maxUnits) return;

    const harvesters = myUnits.filter(u => u.isHarvester).length;
    const factories = myBuildings.filter(b => b.type === 'factory' && b.buildProgress >= 1);
    const barracks = myBuildings.filter(b => b.type === 'barracks' && b.buildProgress >= 1);
    const helipads = myBuildings.filter(b => b.type === 'helipad' && b.buildProgress >= 1);

    // Ensure 2 harvesters
    if (harvesters < 2 && factories.length > 0 && factories[0].queue.length < 2 && p.credits >= 360) {
      g.queueUnit(this.owner, factories[0], 'harvester');
      return;
    }

    // Engineer if neutral oil exists
    const neutralOil = g.buildings.some(b => b.type === 'oil_derrick' && b.owner === 0 && b.hp > 0);
    const hasEng = myUnits.some(u => u.isEngineer);
    if (neutralOil && !hasEng && barracks.length > 0 && barracks[0].queue.length === 0 && p.credits >= 200) {
      g.queueUnit(this.owner, barracks[0], 'engineer');
    }

    // Hero commander if available
    const hasHero = myUnits.some(u => u.isHero);
    if (!hasHero && factories.length > 0 && g.hasPrerequisites(this.owner, UNITS.hero.req) && p.credits >= 900) {
      g.queueUnit(this.owner, factories[0], 'hero');
      return;
    }

    // Infantry mix
    if (barracks.length > 0 && barracks[0].queue.length < 2 && p.credits >= 180) {
      const pick = Math.random() < 0.48 ? 'rocket' : (Math.random() < 0.25 && g.hasPrerequisites(this.owner, UNITS.commando.req) ? 'commando' : 'rifle');
      g.queueUnit(this.owner, barracks[0], pick);
    }

    // Armor mix
    if (factories.length > 0 && factories[0].queue.length < 2 && p.credits >= 340) {
      const pool = ['tank', 'tank'];
      if (g.hasPrerequisites(this.owner, UNITS.heavy_tank.req)) pool.push('heavy_tank', 'artillery');
      if (g.hasPrerequisites(this.owner, UNITS[faction.uniqueUnit].req)) pool.push(faction.uniqueUnit, faction.uniqueUnit);
      const pick = pool[Math.floor(Math.random() * pool.length)];
      g.queueUnit(this.owner, factories[0], pick);
    }

    // Air harass
    if (helipads.length > 0 && helipads[0].queue.length < 1 && p.credits >= 500) {
      const choppers = myUnits.filter(u => u.type === 'chopper').length;
      if (choppers < 4) g.queueUnit(this.owner, helipads[0], 'chopper');
    }
  }

  _launchAttack(combatUnits, myHQ) {
    const g = this.game;
    const playerBuildings = g.buildings.filter(b => b.owner === 1 && b.hp > 0);
    if (playerBuildings.length === 0) return;

    // Pick strategic target: sometimes refinery/power plant, usually closest front or HQ
    let target = playerBuildings.find(b => b.type === 'superweapon')
      || (Math.random() < 0.35 ? playerBuildings.find(b => b.type === 'refinery' || b.type === 'power') : null)
      || playerBuildings.find(b => b.type === 'hq')
      || playerBuildings[0];

    // Send 70% of combat force, keep 30% to guard base (gentler in relaxed mode)
    const ratio = this.difficulty === 'relaxed' ? 0.58 : 0.74;
    const squad = combatUnits.slice(0, Math.max(2, Math.ceil(combatUnits.length * ratio)));
    // Pick formation tactically
    const form = this.waveCount % 3 === 1 ? 'wedge' : (this.waveCount % 3 === 2 ? 'dispersed' : 'standard');
    for (const u of squad) {
      u.formation = form;
      g.commandUnitAttackMove(u, target.x + (Math.random() - 0.5) * 90, target.y + (Math.random() - 0.5) * 90);
    }
    if (squad[0]) {
      g.notify(`🔔 ทัพข้าศึก (${squad.length} กอง) กำลังเคลื่อนพลมาประลองยุทธ์!`, 'warn', squad[0].x, squad[0].y);
    }
  }

  _manageSuperAndHero(myUnits, p, faction) {
    const g = this.game;
    // Fire superweapon when ready!
    if (p.superweaponReady) {
      const targets = g.buildings.filter(b => b.owner === 1 && b.hp > 0 && !b.isWall);
      if (targets.length > 0) {
        const best = targets.find(b => b.type === 'superweapon') || targets.find(b => b.type === 'factory') || targets.find(b => b.type === 'hq') || targets[0];
        g.triggerSuperweapon(this.owner, best.x, best.y);
      }
    }

    // Use Hero skills when in combat
    const hero = myUnits.find(u => u.isHero);
    if (hero) {
      const enemyNear = g.units.find(u => u.owner === 1 && u.hp > 0 && Math.hypot(u.x - hero.x, u.y - hero.y) < 280);
      if (enemyNear) {
        if ((hero.skillCooldowns[0] || 0) <= 0) g.triggerHeroSkill(hero, 0, enemyNear.x, enemyNear.y);
        else if ((hero.skillCooldowns[1] || 0) <= 0) g.triggerHeroSkill(hero, 1, enemyNear.x, enemyNear.y);
      }
    }
  }
}
