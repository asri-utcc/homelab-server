// AAA 2.5D Tactical Canvas Renderer + Procedural Multi-Part Buildings/Units + Minimap
import { BUILDINGS, TILE_SIZE } from '../config/catalog.js';
import { FACTIONS } from '../config/factions.js';

export class BattlefieldRenderer {
  constructor(canvas, minimapCanvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.miniCanvas = minimapCanvas;
    this.miniCtx = minimapCanvas ? minimapCanvas.getContext('2d') : null;
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.width = window.innerWidth;
    this.height = window.innerHeight;
    this._miniTerrainCache = null;
    this._miniMapId = null;
    this.resize();
  }

  resize() {
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.width = window.innerWidth;
    this.height = window.innerHeight;
    this.canvas.width = Math.floor(this.width * this.dpr);
    this.canvas.height = Math.floor(this.height * this.dpr);
    this.canvas.style.width = `${this.width}px`;
    this.canvas.style.height = `${this.height}px`;
  }

  screenToWorld(sx, sy, camera) {
    return {
      x: camera.x + sx / camera.zoom,
      y: camera.y + sy / camera.zoom
    };
  }

  worldToScreen(wx, wy, camera) {
    return {
      x: (wx - camera.x) * camera.zoom,
      y: (wy - camera.y) * camera.zoom
    };
  }

  render(game, uiState) {
    if (!game.terrain) return;
    const ctx = this.ctx;
    const cam = game.camera;
    const shakeX = cam.shake > 0 ? (Math.random() - 0.5) * cam.shake : 0;
    const shakeY = cam.shake > 0 ? (Math.random() - 0.5) * cam.shake : 0;

    ctx.save();
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.fillStyle = '#0d1014';
    ctx.fillRect(0, 0, this.width, this.height);

    ctx.scale(cam.zoom, cam.zoom);
    ctx.translate(-cam.x + shakeX, -cam.y + shakeY);

    const view = {
      x: cam.x - 60,
      y: cam.y - 60,
      w: this.width / cam.zoom + 120,
      h: this.height / cam.zoom + 120
    };

    // 1. Pre-baked Terrain + Water Shimmer + Battle Scars
    ctx.drawImage(game.terrain.canvas, 0, 0);
    game.terrain.renderWaterShimmer(ctx, game.time, view);
    ctx.drawImage(game.terrain.scarCanvas, 0, 0);

    // 2. Radiation Zones
    for (const rz of game.radZones) {
      const a = Math.min(0.45, rz.life * 0.04);
      const grad = ctx.createRadialGradient(rz.x, rz.y, 10, rz.x, rz.y, rz.radius);
      grad.addColorStop(0, `rgba(110, 255, 80, ${a})`);
      grad.addColorStop(0.7, `rgba(70, 200, 40, ${a * 0.45})`);
      grad.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(rz.x, rz.y, rz.radius, 0, Math.PI * 2);
      ctx.fill();
    }

    // 3. Ore & Crystal Gem Deposits
    this._renderOre(ctx, game, view);

    // 4. Build Radius Overlay when placing a structure
    if (uiState.placingBuilding) {
      this._renderBuildRadius(ctx, game);
    }

    // 5. Supply Crates
    this._renderCrates(ctx, game, view);

    // 6. Buildings
    this._renderBuildings(ctx, game, view);

    // 7. Ground Units
    this._renderUnits(ctx, game, view, 'ground');

    // 8. Forest Canopy (renders over ground units so units feel tucked inside woods!)
    game.terrain.renderTrees(ctx, game.time, view);

    // 9. Active Fires
    game.terrain.renderFires(ctx, game.time, view);

    // 10. Air Units (Choppers fly above forests & walls!)
    this._renderUnits(ctx, game, view, 'air');

    // 11. Projectiles, Beams, Explosions, Particles, Pings
    this._renderProjectiles(ctx, game);
    this._renderBeams(ctx, game);
    this._renderPingsAndParticles(ctx, game);

    // 12. Fog of War
    game.fog.render(ctx, game.terrain.width, game.terrain.height);

    // 13. Rally Point Line for selected production building
    this._renderRallyPoint(ctx, game);

    // 14. Floating Combat/Economy Texts
    this._renderFloatingTexts(ctx, game);

    // 15. Building Placement Ghost / Wall Line / Targeting Reticle
    this._renderPlacementAndTargeting(ctx, game, uiState);

    ctx.restore();

    // 16. Screen-space Selection Box
    if (uiState.boxSelect) {
      const b = uiState.boxSelect;
      const x = Math.min(b.x1, b.x2);
      const y = Math.min(b.y1, b.y2);
      const w = Math.abs(b.x2 - b.x1);
      const h = Math.abs(b.y2 - b.y1);
      ctx.save();
      ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      ctx.fillStyle = 'rgba(212, 162, 76, 0.16)';
      ctx.strokeStyle = '#ffd166';
      ctx.lineWidth = 2;
      ctx.fillRect(x, y, w, h);
      ctx.strokeRect(x, y, w, h);
      ctx.restore();
    }

    // 17. Minimap
    if (this.miniCtx) this._renderMinimap(game);
  }

  _renderOre(ctx, game, view) {
    const T = TILE_SIZE;
    for (const o of game.ore) {
      if (o.amount <= 0) continue;
      const px = o.tx * T, py = o.ty * T;
      if (px + T < view.x || px > view.x + view.w || py + T < view.y || py > view.y + view.h) continue;
      const ratio = Math.max(0.25, o.amount / o.maxAmount);
      const cx = px + T * 0.5, cy = py + T * 0.5;
      const isGem = o.type === 'gem';
      const pulse = 0.85 + Math.sin(game.time * 3 + o.tx + o.ty) * 0.15;

      // Ground sparkle aura
      ctx.fillStyle = isGem ? `rgba(94, 242, 255, ${0.18 * ratio})` : `rgba(240, 190, 55, ${0.18 * ratio})`;
      ctx.beginPath();
      ctx.arc(cx, cy, 17 * ratio, 0, Math.PI * 2);
      ctx.fill();

      // Drawn shards/nuggets
      const count = isGem ? 4 : 5;
      for (let i = 0; i < count; i++) {
        const ang = (i / count) * Math.PI * 2 + (o.tx * 0.7);
        const d = 6 + (i % 2) * 5 * ratio;
        const sx = cx + Math.cos(ang) * d;
        const sy = cy + Math.sin(ang) * d;
        const r = (isGem ? 6 : 5) * ratio;
        ctx.fillStyle = isGem ? (i % 2 === 0 ? '#3ee6ff' : '#d86bff') : (i % 2 === 0 ? '#e6ad2e' : '#ffe078');
        ctx.beginPath();
        if (isGem) {
          ctx.moveTo(sx, sy - r * 1.2);
          ctx.lineTo(sx + r * 0.85, sy);
          ctx.lineTo(sx, sy + r * 1.1);
          ctx.lineTo(sx - r * 0.85, sy);
        } else {
          ctx.arc(sx, sy, r, 0, Math.PI * 2);
        }
        ctx.closePath();
        ctx.fill();
        if (i === 0 && pulse > 0.94) {
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(sx - 1, sy - 1, 2, 2);
        }
      }
    }
  }

  _renderCrates(ctx, game, view) {
    for (const c of game.crates) {
      if (!game.fog.isVisibleWorld(c.x, c.y)) continue;
      if (c.x < view.x || c.x > view.x + view.w || c.y < view.y || c.y > view.y + view.h) continue;
      const bob = Math.sin(game.time * 4 + c.id) * 2;
      ctx.save();
      ctx.translate(c.x, c.y + bob);
      ctx.fillStyle = 'rgba(0,0,0,0.4)';
      ctx.fillRect(-9, -6, 20, 18);
      ctx.fillStyle = '#73532d';
      ctx.strokeStyle = '#ffd166';
      ctx.lineWidth = 2;
      ctx.fillRect(-10, -10, 20, 20);
      ctx.strokeRect(-10, -10, 20, 20);
      ctx.fillStyle = '#ffd166';
      ctx.font = 'bold 12px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(c.kind === 'credits' ? '$' : (c.kind === 'heal' ? '+' : '★'), 0, 1);
      ctx.restore();
    }
  }

  _renderBuildRadius(ctx, game) {
    ctx.save();
    for (const b of game.buildings) {
      if (b.owner !== 1 || b.hp <= 0) continue;
      const r = ((b.buildRadius || 5) + (b.type === 'hq' ? (b.level - 1) * 1.5 : 0)) * TILE_SIZE;
      ctx.fillStyle = 'rgba(88, 224, 124, 0.05)';
      ctx.strokeStyle = 'rgba(88, 224, 124, 0.25)';
      ctx.lineWidth = 1.5;
      ctx.setLineDash([6, 6]);
      ctx.beginPath();
      ctx.arc(b.x, b.y, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
    ctx.restore();
  }

  _renderBuildings(ctx, game, view) {
    const T = TILE_SIZE;
    for (const b of game.buildings) {
      if (b.hp <= 0) continue;
      const bw = b.w * T, bh = b.h * T;
      const px = b.tx * T, py = b.ty * T;
      if (px + bw < view.x || px > view.x + view.w || py + bh < view.y || py > view.y + view.h) continue;
      if (b.owner === 2 && !game.fog.isVisibleWorld(b.x, b.y)) continue;

      const p = game.players[b.owner];
      const fColor = p ? p.color : '#8d969e';
      const fAccent = p ? p.accent : '#d4d9de';
      const selected = (game.selectedBuildingId === b.id);

      ctx.save();
      // Drop shadow
      ctx.fillStyle = 'rgba(0,0,0,0.42)';
      ctx.fillRect(px + 5, py + 6, bw - 2, bh - 2);

      // Concrete pad (skip for walls)
      if (!b.isWall && !b.isGate) {
        ctx.fillStyle = '#252a30';
        ctx.fillRect(px + 2, py + 2, bw - 4, bh - 4);
        ctx.strokeStyle = '#3f4750';
        ctx.lineWidth = 1.5;
        ctx.strokeRect(px + 2, py + 2, bw - 4, bh - 4);
      }

      // Draw specialized building architecture
      this._drawBuildingBody(ctx, b, px, py, bw, bh, fColor, fAccent, game);

      // Construction scaffolding overlay
      if (b.buildProgress < 1) {
        ctx.fillStyle = 'rgba(15, 18, 22, 0.45)';
        ctx.fillRect(px + 2, py + 2, bw - 4, bh - 4);
        ctx.strokeStyle = '#d4a24c';
        ctx.lineWidth = 2;
        ctx.setLineDash([4, 4]);
        ctx.strokeRect(px + 4, py + 4, bw - 8, bh - 8);
        ctx.setLineDash([]);
        // Build bar
        ctx.fillStyle = '#111';
        ctx.fillRect(px + 6, py + bh - 10, bw - 12, 6);
        ctx.fillStyle = '#ffd166';
        ctx.fillRect(px + 6, py + bh - 10, (bw - 12) * b.buildProgress, 6);
      }

      // Selection highlight + Turret Range
      if (selected) {
        ctx.strokeStyle = '#ffd166';
        ctx.lineWidth = 2.5;
        ctx.strokeRect(px - 2, py - 2, bw + 4, bh + 4);
        if (b.weapon) {
          ctx.strokeStyle = 'rgba(255, 209, 102, 0.35)';
          ctx.fillStyle = 'rgba(255, 209, 102, 0.05)';
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.arc(b.x, b.y, game._getEffectiveRange(b), 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        }
      }

      // Low Power Red Bolt warning on disabled turrets
      if (b.needsPower && p && p.lowPower && b.buildProgress >= 1 && Math.floor(game.time * 3) % 2 === 0) {
        ctx.fillStyle = '#ff3b30';
        ctx.font = 'bold 18px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('⚡', b.x, b.y + 6);
      }

      // Repair wrench badge
      if (b.repairing) {
        ctx.fillStyle = '#4de38f';
        ctx.font = 'bold 16px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('🔧', b.x, py + 12);
      }

      // Level stars for upgraded turrets / HQ
      if (b.level > 1) {
        ctx.fillStyle = '#ffd166';
        ctx.font = 'bold 11px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('★'.repeat(b.level), b.x, py - 8);
      }

      // Health bar (always show if damaged or selected)
      if (b.hp < b.maxHp - 1 || selected) {
        const ratio = Math.max(0, b.hp / b.maxHp);
        const barW = bw - 8;
        ctx.fillStyle = 'rgba(0,0,0,0.75)';
        ctx.fillRect(px + 4, py - 6, barW, 5);
        ctx.fillStyle = ratio > 0.55 ? '#4de38f' : (ratio > 0.25 ? '#f5b841' : '#ff473d');
        ctx.fillRect(px + 4, py - 6, barW * ratio, 5);
      }

      // Neutral capture progress bar
      if (b.type === 'oil_derrick' && b.owner === 0 && b.captureProgress) {
        const pct = Math.abs(b.captureProgress) / 100;
        ctx.fillStyle = 'rgba(0,0,0,0.7)';
        ctx.fillRect(px + 6, py + bh + 2, bw - 12, 5);
        ctx.fillStyle = b.captureProgress > 0 ? '#58e07c' : '#ff4b3e';
        ctx.fillRect(px + 6, py + bh + 2, (bw - 12) * pct, 5);
      }

      ctx.restore();
    }
  }

  _drawBuildingBody(ctx, b, px, py, bw, bh, fColor, fAccent, game) {
    const cx = b.x, cy = b.y;
    const t = game.time;

    switch (b.type) {
      case 'hq': {
        ctx.fillStyle = '#333a42';
        ctx.fillRect(px + 10, py + 10, bw - 20, bh - 20);
        ctx.fillStyle = fColor;
        ctx.fillRect(px + 18, py + 18, bw - 36, bh - 36);
        ctx.fillStyle = '#1b2026';
        ctx.beginPath();
        ctx.arc(cx, cy, 24, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#d4a24c';
        ctx.lineWidth = 3;
        ctx.stroke();
        // Faction emblem
        const emblem = game.players[b.owner] ? FACTIONS[game.players[b.owner].faction].emblem : '★';
        ctx.fillStyle = '#ffd166';
        ctx.font = 'bold 22px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(emblem, cx, cy + 1);
        // Rotating mini radar corner
        ctx.save();
        ctx.translate(px + bw - 22, py + 22);
        ctx.rotate(t * 1.8);
        ctx.strokeStyle = fAccent;
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(0, 0, 9, -0.8, 0.8);
        ctx.stroke();
        ctx.restore();
        break;
      }

      case 'power': {
        ctx.fillStyle = '#3a424c';
        ctx.fillRect(px + 8, py + 10, bw - 16, bh - 20);
        // Twin cooling towers with pulsing core
        const glow = 0.55 + Math.sin(t * 4) * 0.3;
        [px + bw * 0.3, px + bw * 0.7].forEach((tx) => {
          ctx.fillStyle = '#22272e';
          ctx.beginPath(); ctx.arc(tx, cy, 15, 0, Math.PI * 2); ctx.fill();
          ctx.fillStyle = `rgba(94, 215, 255, ${glow})`;
          ctx.beginPath(); ctx.arc(tx, cy, 8, 0, Math.PI * 2); ctx.fill();
        });
        ctx.fillStyle = fColor;
        ctx.fillRect(px + 10, py + 8, bw - 20, 6);
        break;
      }

      case 'reactor': {
        ctx.fillStyle = '#2e353d';
        ctx.fillRect(px + 6, py + 6, bw - 12, bh - 12);
        ctx.strokeStyle = fColor;
        ctx.lineWidth = 3;
        ctx.strokeRect(px + 8, py + 8, bw - 16, bh - 16);
        const pulse = 14 + Math.sin(t * 5) * 3;
        const grad = ctx.createRadialGradient(cx, cy, 2, cx, cy, pulse + 10);
        grad.addColorStop(0, '#d8fffa');
        grad.addColorStop(0.5, '#38e8ff');
        grad.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = grad;
        ctx.beginPath(); ctx.arc(cx, cy, pulse + 10, 0, Math.PI * 2); ctx.fill();
        break;
      }

      case 'refinery': {
        ctx.fillStyle = '#403b34';
        ctx.fillRect(px + 8, py + 8, bw - 16, bh - 24);
        ctx.fillStyle = fColor;
        ctx.fillRect(px + 10, py + 8, bw - 20, 9);
        // Unloading bay yellow hazard stripes
        ctx.fillStyle = '#d4a24c';
        ctx.fillRect(px + 18, py + bh - 20, bw - 36, 12);
        ctx.fillStyle = '#1a1a1a';
        for (let i = 0; i < bw - 40; i += 14) ctx.fillRect(px + 22 + i, py + bh - 20, 6, 12);
        // Furnace glow
        ctx.fillStyle = '#ff9d2e';
        ctx.fillRect(px + 16, py + 24, 22, 14);
        ctx.fillStyle = '#5c6670';
        ctx.fillRect(px + bw - 38, py + 22, 22, 20);
        break;
      }

      case 'barracks': {
        ctx.fillStyle = '#3d453d';
        ctx.fillRect(px + 8, py + 8, bw - 16, bh - 16);
        ctx.fillStyle = fColor;
        ctx.fillRect(px + 8, py + 8, bw - 16, 14);
        ctx.fillStyle = '#202620';
        ctx.fillRect(px + 22, py + bh - 24, bw - 44, 16);
        ctx.fillStyle = '#d4a24c';
        ctx.font = 'bold 14px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('⚔', cx, cy + 4);
        break;
      }

      case 'factory': {
        ctx.fillStyle = '#363c44';
        ctx.fillRect(px + 6, py + 6, bw - 12, bh - 12);
        ctx.fillStyle = fColor;
        ctx.fillRect(px + 6, py + 6, 16, bh - 12);
        // Hangar ramp
        ctx.fillStyle = '#1b1f24';
        ctx.fillRect(px + 28, py + 16, bw - 44, bh - 24);
        ctx.strokeStyle = '#d4a24c';
        ctx.lineWidth = 2;
        ctx.strokeRect(px + 28, py + 16, bw - 44, bh - 24);
        // Roof crane beams
        ctx.fillStyle = '#59636e';
        ctx.fillRect(px + 34, py + 10, bw - 56, 8);
        break;
      }

      case 'radar': {
        ctx.fillStyle = '#2c343d';
        ctx.fillRect(px + 10, py + 10, bw - 20, bh - 20);
        ctx.fillStyle = fColor;
        ctx.beginPath(); ctx.arc(cx, cy, 24, 0, Math.PI * 2); ctx.fill();
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(t * 2.1);
        ctx.fillStyle = '#dfe6ed';
        ctx.beginPath();
        ctx.arc(0, 0, 18, -0.9, 0.9);
        ctx.lineTo(0, 0);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = fAccent;
        ctx.lineWidth = 2.5;
        ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(16, 0); ctx.stroke();
        ctx.restore();
        break;
      }

      case 'helipad': {
        ctx.fillStyle = '#2b3036';
        ctx.fillRect(px + 6, py + 6, bw - 12, bh - 12);
        ctx.strokeStyle = '#d4a24c';
        ctx.lineWidth = 2.5;
        ctx.beginPath(); ctx.arc(cx, cy, 28, 0, Math.PI * 2); ctx.stroke();
        ctx.fillStyle = '#d4a24c';
        ctx.font = 'bold 26px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('H', cx, cy + 1);
        break;
      }

      case 'tech_center': {
        ctx.fillStyle = '#2b3440';
        ctx.fillRect(px + 8, py + 8, bw - 16, bh - 16);
        ctx.strokeStyle = fAccent;
        ctx.lineWidth = 2;
        ctx.strokeRect(px + 10, py + 10, bw - 20, bh - 20);
        // Twin research domes
        [px + bw * 0.32, px + bw * 0.68].forEach((dx, i) => {
          ctx.fillStyle = fColor;
          ctx.beginPath(); ctx.arc(dx, cy, 18, 0, Math.PI * 2); ctx.fill();
          ctx.fillStyle = '#e0f7ff';
          ctx.beginPath(); ctx.arc(dx - 4, cy - 4, 6 + Math.sin(t * 3 + i) * 1.5, 0, Math.PI * 2); ctx.fill();
        });
        break;
      }

      case 'superweapon': {
        ctx.fillStyle = '#24272c';
        ctx.fillRect(px + 6, py + 6, bw - 12, bh - 12);
        ctx.strokeStyle = '#d4a24c';
        ctx.lineWidth = 3;
        ctx.strokeRect(px + 8, py + 8, bw - 16, bh - 16);
        const p = game.players[b.owner];
        const sw = p ? FACTIONS[p.faction].superweapon : { color: '#ff5c33' };
        const pct = p ? (1 - p.superweaponTimer / Math.max(1, p.superweaponMax)) : 0;
        ctx.fillStyle = '#111418';
        ctx.beginPath(); ctx.arc(cx, cy, 34, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = sw.color;
        ctx.globalAlpha = p && p.superweaponReady ? (0.65 + Math.sin(t * 8) * 0.35) : 0.35;
        ctx.beginPath(); ctx.arc(cx, cy, 24 * Math.max(0.25, pct), 0, Math.PI * 2); ctx.fill();
        ctx.globalAlpha = 1;
        // Charge ring
        ctx.strokeStyle = sw.color;
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.arc(cx, cy, 34, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * pct);
        ctx.stroke();
        break;
      }

      case 'wall': {
        ctx.fillStyle = '#535a61';
        ctx.fillRect(px + 4, py + 4, bw - 8, bh - 8);
        ctx.fillStyle = '#737c85';
        ctx.fillRect(px + 7, py + 7, bw - 14, bh - 14);
        ctx.fillStyle = fColor;
        ctx.fillRect(cx - 5, cy - 5, 10, 10);
        // Connect smoothly to adjacent walls/gates
        const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
        ctx.fillStyle = '#626a73';
        for (const [dx, dy] of dirs) {
          const nb = game.pathfinder.occ[(b.ty + dy) * game.mapData.cols + (b.tx + dx)];
          if (nb && nb.owner === b.owner && (nb.isWall || nb.isGate)) {
            if (dx === 1) ctx.fillRect(px + bw - 6, cy - 7, 8, 14);
            if (dx === -1) ctx.fillRect(px - 2, cy - 7, 8, 14);
            if (dy === 1) ctx.fillRect(cx - 7, py + bh - 6, 14, 8);
            if (dy === -1) ctx.fillRect(cx - 7, py - 2, 14, 8);
          }
        }
        break;
      }

      case 'gate': {
        // Side pillars
        ctx.fillStyle = '#484f57';
        ctx.fillRect(px + 2, py + 4, 14, bh - 8);
        ctx.fillRect(px + bw - 16, py + 4, 14, bh - 8);
        // Sliding armored doors
        const slide = b.gateOpen * (bw * 0.28);
        ctx.fillStyle = fColor;
        ctx.fillRect(px + 14 - slide * 0.4, py + 9, (bw * 0.5 - 14) * (1 - b.gateOpen * 0.75), bh - 18);
        ctx.fillRect(cx + slide * 0.85, py + 9, (bw * 0.5 - 14) * (1 - b.gateOpen * 0.75), bh - 18);
        ctx.strokeStyle = '#d4a24c';
        ctx.lineWidth = 1.5;
        ctx.strokeRect(px + 2, py + 4, bw - 4, bh - 8);
        break;
      }

      case 'pillbox': {
        ctx.fillStyle = '#464d54';
        ctx.beginPath(); ctx.arc(cx, cy, 16, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = fColor; ctx.lineWidth = 3; ctx.stroke();
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(b.turretAngle);
        ctx.fillStyle = '#1f2326';
        ctx.fillRect(4 - b.recoil * 0.4, -3, 14, 6);
        ctx.restore();
        break;
      }

      case 'sam_turret': {
        ctx.fillStyle = '#3b424a';
        ctx.fillRect(px + 6, py + 6, bw - 12, bh - 12);
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(b.turretAngle);
        ctx.fillStyle = fColor;
        ctx.fillRect(-10, -10, 20, 20);
        ctx.fillStyle = '#d4a24c';
        ctx.fillRect(2 - b.recoil * 0.5, -8, 13, 5);
        ctx.fillRect(2 - b.recoil * 0.5, 3, 13, 5);
        ctx.restore();
        break;
      }

      case 'prism_tower': {
        ctx.fillStyle = '#2d3b4d';
        ctx.beginPath(); ctx.arc(cx, cy, 17, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = '#7cd4ff'; ctx.lineWidth = 2.5; ctx.stroke();
        // Glowing diamond prism crystal
        const glow = 8 + Math.sin(t * 6) * 2;
        ctx.fillStyle = '#c2f4ff';
        ctx.beginPath();
        ctx.moveTo(cx, cy - glow);
        ctx.lineTo(cx + glow, cy);
        ctx.lineTo(cx, cy + glow);
        ctx.lineTo(cx - glow, cy);
        ctx.closePath();
        ctx.fill();
        break;
      }

      case 'tesla_coil': {
        ctx.fillStyle = '#3d2828';
        ctx.beginPath(); ctx.arc(cx, cy, 17, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = '#ff6b5c'; ctx.lineWidth = 2.5; ctx.stroke();
        // Concentric copper coil + crackling electric orb
        ctx.strokeStyle = '#d4a24c'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(cx, cy, 11, 0, Math.PI * 2); ctx.stroke();
        ctx.fillStyle = '#7ce8ff';
        ctx.beginPath(); ctx.arc(cx, cy, 6 + Math.sin(t * 14) * 1.5, 0, Math.PI * 2); ctx.fill();
        break;
      }

      case 'flame_tower': {
        ctx.fillStyle = '#383024';
        ctx.beginPath(); ctx.arc(cx, cy, 17, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = '#2ca372'; ctx.lineWidth = 2.5; ctx.stroke();
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(b.turretAngle);
        ctx.fillStyle = '#d4a24c';
        ctx.fillRect(-8, -7, 18, 14);
        ctx.fillStyle = '#ff7b29';
        ctx.beginPath(); ctx.arc(11, 0, 5 + Math.sin(t * 12) * 1.5, 0, Math.PI * 2); ctx.fill();
        ctx.restore();
        break;
      }

      case 'howitzer': {
        ctx.fillStyle = '#3b4045';
        ctx.beginPath(); ctx.arc(cx, cy, 30, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = fColor; ctx.lineWidth = 4; ctx.stroke();
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(b.turretAngle);
        ctx.fillStyle = '#202428';
        ctx.fillRect(-14, -12, 26, 24);
        ctx.fillStyle = '#77818c';
        ctx.fillRect(6 - b.recoil, -5, 32, 10);
        ctx.fillStyle = '#d4a24c';
        ctx.fillRect(30 - b.recoil, -6, 6, 12);
        ctx.restore();
        break;
      }

      case 'oil_derrick': {
        ctx.fillStyle = '#2b2d30';
        ctx.fillRect(px + 10, py + 10, bw - 20, bh - 20);
        ctx.strokeStyle = b.owner === 0 ? '#d4a24c' : fColor;
        ctx.lineWidth = 3;
        ctx.strokeRect(px + 10, py + 10, bw - 20, bh - 20);
        // Pumping derrick arm
        const pump = Math.sin(t * 3.5) * 6;
        ctx.strokeStyle = '#ffd166';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(cx - 16, cy + 14);
        ctx.lineTo(cx, cy - 16);
        ctx.lineTo(cx + 16, cy + 14);
        ctx.stroke();
        ctx.fillStyle = b.owner === 0 ? '#ffd166' : fColor;
        ctx.fillRect(cx - 18, cy - 6 + pump, 36, 6);
        break;
      }
    }
  }

  _renderUnits(ctx, game, view, domainFilter) {
    const zoom = game.camera.zoom;
    const strategicMode = zoom < 0.62;

    for (const u of game.units) {
      if (u.hp <= 0 || u.domain !== domainFilter) continue;
      if (u.x < view.x || u.x > view.x + view.w || u.y < view.y || u.y > view.y + view.h) continue;
      if (u.owner === 2 && (!game.fog.isVisibleWorld(u.x, u.y) || u.stealthed)) continue;

      const p = game.players[u.owner];
      const fColor = p.color;
      const fAccent = p.accent;
      const selected = (u.owner === 1 && game.selectedUnitIds.has(u.id));

      ctx.save();
      ctx.translate(u.x, u.y);

      // Hero Command Aura Ring
      if (u.isHero) {
        ctx.strokeStyle = 'rgba(255, 209, 102, 0.28)';
        ctx.lineWidth = 2;
        ctx.setLineDash([8, 6]);
        ctx.beginPath();
        ctx.arc(0, 0, u.auraRadius, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
      }

      // Selection Ring
      if (selected) {
        ctx.strokeStyle = '#58e07c';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(0, 0, u.radius + 5, 0, Math.PI * 2);
        ctx.stroke();
      }

      if (u.stealthed) ctx.globalAlpha = 0.45;

      // Strategic Zoom Icon mode when zoomed far out!
      if (strategicMode) {
        ctx.fillStyle = fColor;
        ctx.strokeStyle = selected ? '#ffd166' : '#111';
        ctx.lineWidth = 2;
        ctx.beginPath();
        if (u.isHero) {
          ctx.arc(0, 0, 15, 0, Math.PI * 2);
        } else if (u.domain === 'air') {
          ctx.moveTo(0, -13); ctx.lineTo(12, 10); ctx.lineTo(-12, 10); ctx.closePath();
        } else if (u.class === 'infantry') {
          ctx.arc(0, 0, 8, 0, Math.PI * 2);
        } else {
          ctx.rect(-10, -8, 20, 16);
        }
        ctx.fill();
        ctx.stroke();
      } else {
        this._drawUnitBody(ctx, u, fColor, fAccent, game.time);
      }

      ctx.globalAlpha = 1;

      // Shield / Iron Curtain bubble
      if (u.invulnTimer > 0) {
        ctx.strokeStyle = '#ff4b3e';
        ctx.fillStyle = 'rgba(20, 10, 10, 0.35)';
        ctx.lineWidth = 2.5;
        ctx.beginPath(); ctx.arc(0, 0, u.radius + 6, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      } else if (u.shieldTimer > 0) {
        ctx.strokeStyle = '#7cd4ff';
        ctx.fillStyle = 'rgba(94, 203, 255, 0.2)';
        ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(0, 0, u.radius + 5, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      }

      // Veterancy chevrons
      if (u.vetLevel > 0) {
        ctx.fillStyle = '#ffd166';
        ctx.font = 'bold 10px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('★'.repeat(u.vetLevel), 0, -u.radius - 10);
      }

      // Low morale alert
      if (u.morale < 38) {
        ctx.fillStyle = '#ff9d2e';
        ctx.font = 'bold 11px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('!', u.radius + 6, -u.radius);
      }

      // Health bar
      if (u.hp < u.maxHp || selected || u.isHero) {
        const bw = Math.max(20, u.radius * 2.1);
        const ratio = Math.max(0, u.hp / u.maxHp);
        ctx.fillStyle = 'rgba(0,0,0,0.75)';
        ctx.fillRect(-bw / 2, -u.radius - 8, bw, 4);
        ctx.fillStyle = u.owner === 1 ? (ratio > 0.5 ? '#58e07c' : (ratio > 0.25 ? '#ffd166' : '#ff4b3e')) : '#ff5544';
        ctx.fillRect(-bw / 2, -u.radius - 8, bw * ratio, 4);
      }

      // Harvester cargo fill bar
      if (u.isHarvester && u.cargo > 0) {
        const bw = 24;
        const ratio = Math.min(1, u.cargo / Math.max(1, u.carryCapacity));
        ctx.fillStyle = 'rgba(0,0,0,0.7)';
        ctx.fillRect(-bw / 2, u.radius + 4, bw, 3.5);
        ctx.fillStyle = '#ffd166';
        ctx.fillRect(-bw / 2, u.radius + 4, bw * ratio, 3.5);
      }

      ctx.restore();
    }
  }

  _drawUnitBody(ctx, u, fColor, fAccent, time) {
    // Shadow
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    if (u.domain === 'air') {
      ctx.beginPath(); ctx.ellipse(12, 18, 13, 8, u.angle, 0, Math.PI * 2); ctx.fill();
    } else {
      ctx.beginPath(); ctx.ellipse(2, 3, u.radius, u.radius * 0.78, u.angle, 0, Math.PI * 2); ctx.fill();
    }

    if (u.class === 'infantry') {
      // Tactical 3-man squad cluster for rifle/rocket, solo specialist for engineer/commando
      const pts = (u.type === 'rifle' || u.type === 'rocket') ? [[-4, -3], [4, -2], [0, 4]] : [[0, 0]];
      for (const [ox, oy] of pts) {
        ctx.fillStyle = '#1f2328';
        ctx.beginPath(); ctx.arc(ox, oy, 4.5, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = fColor;
        ctx.beginPath(); ctx.arc(ox, oy, 3.4, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = u.isEngineer ? '#ffd166' : (u.type === 'commando' ? '#111' : '#e6d7be');
        ctx.beginPath(); ctx.arc(ox, oy - 1, 1.8, 0, Math.PI * 2); ctx.fill();
      }
      if (u.type === 'rocket') {
        ctx.strokeStyle = '#ffd166'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(Math.cos(u.turretAngle) * 10, Math.sin(u.turretAngle) * 10); ctx.stroke();
      }
      return;
    }

    if (u.domain === 'air') {
      // Attack Chopper
      ctx.save();
      ctx.rotate(u.angle);
      ctx.fillStyle = '#252b32';
      ctx.fillRect(-16, -2, 14, 4); // tail boom
      ctx.fillStyle = fColor;
      ctx.beginPath();
      ctx.ellipse(3, 0, 12, 6, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#8be4ff';
      ctx.beginPath(); ctx.ellipse(8, 0, 5, 3.5, 0, 0, Math.PI * 2); ctx.fill(); // cockpit
      // Spinning main rotor blades!
      ctx.rotate(time * 24);
      ctx.strokeStyle = 'rgba(235,245,255,0.75)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(-17, 0); ctx.lineTo(17, 0);
      ctx.moveTo(0, -17); ctx.lineTo(0, 17);
      ctx.stroke();
      ctx.restore();
      return;
    }

    // Armored Vehicles & Tanks
    ctx.save();
    ctx.rotate(u.angle);
    const w = u.radius * 2.05;
    const h = u.radius * 1.48;
    // Treads
    ctx.fillStyle = '#1b1e22';
    ctx.fillRect(-w * 0.5, -h * 0.56, w, h * 0.24);
    ctx.fillRect(-w * 0.5, h * 0.32, w, h * 0.24);
    // Hull
    ctx.fillStyle = fColor;
    ctx.fillRect(-w * 0.45, -h * 0.4, w * 0.9, h * 0.8);
    ctx.strokeStyle = '#1e2329';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(-w * 0.45, -h * 0.4, w * 0.9, h * 0.8);

    if (u.isHarvester) {
      // Ore hopper + front scoop
      ctx.fillStyle = '#323840';
      ctx.fillRect(-w * 0.38, -h * 0.32, w * 0.52, h * 0.64);
      if (u.cargo > 0) {
        ctx.fillStyle = '#ffd15c';
        ctx.fillRect(-w * 0.34, -h * 0.25, w * 0.44 * Math.min(1, u.cargo / Math.max(1, u.carryCapacity)), h * 0.5);
      }
      ctx.fillStyle = '#d4a24c';
      ctx.fillRect(w * 0.38, -h * 0.44, 5, h * 0.88);
      ctx.restore();
      return;
    }
    ctx.restore();

    // Independently Rotating Turret
    ctx.save();
    ctx.rotate(u.turretAngle);
    const rec = u.recoil * 0.6;
    if (u.type === 'apocalypse_tank') {
      ctx.fillStyle = '#2b2224';
      ctx.fillRect(-9, -9, 18, 18);
      ctx.fillStyle = '#b8c2cc';
      ctx.fillRect(6 - rec, -6, 17, 4);
      ctx.fillRect(6 - rec, 2, 17, 4);
    } else if (u.type === 'prism_tank') {
      ctx.fillStyle = '#2a3d52';
      ctx.beginPath(); ctx.arc(0, 0, 8, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#a8f0ff';
      ctx.fillRect(2 - rec * 0.4, -3, 14, 6);
    } else if (u.type === 'zhuge_rocket') {
      ctx.fillStyle = '#204535';
      ctx.fillRect(-9, -8, 17, 16);
      ctx.fillStyle = '#ffd166';
      ctx.fillRect(-4, -6, 12, 3);
      ctx.fillRect(-4, -1.5, 12, 3);
      ctx.fillRect(-4, 3, 12, 3);
    } else if (u.type === 'artillery') {
      ctx.fillStyle = '#2c3138';
      ctx.fillRect(-8, -6, 14, 12);
      ctx.fillStyle = '#c2ccd6';
      ctx.fillRect(2 - rec, -2.5, 22, 5);
    } else if (u.isHero) {
      ctx.fillStyle = '#22262c';
      ctx.strokeStyle = '#ffd166';
      ctx.lineWidth = 2;
      ctx.fillRect(-10, -9, 20, 18);
      ctx.strokeRect(-10, -9, 20, 18);
      ctx.fillStyle = '#ffd166';
      ctx.fillRect(7 - rec, -3.5, 18, 7);
    } else {
      ctx.fillStyle = '#272d34';
      ctx.beginPath(); ctx.arc(0, 0, u.radius * 0.52, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#cfd8e3';
      ctx.fillRect(2 - rec, -2.2, u.radius * 1.15, 4.4);
    }
    ctx.restore();
  }

  _renderProjectiles(ctx, game) {
    for (const pr of game.projectiles) {
      const drawY = pr.y - (pr.z || 0);
      if (pr.z > 4) {
        ctx.fillStyle = 'rgba(0,0,0,0.3)';
        ctx.beginPath(); ctx.arc(pr.x, pr.y, 4, 0, Math.PI * 2); ctx.fill();
      }
      ctx.fillStyle = pr.type === 'flame' || pr.type === 'flame_rocket' ? '#ff9d2e' : (pr.type === 'missile' ? '#fff' : '#ffe066');
      ctx.beginPath();
      ctx.arc(pr.x, drawY, pr.type === 'artillery' ? 4.5 : (pr.type === 'bullet' ? 2 : 3.2), 0, Math.PI * 2);
      ctx.fill();
    }
  }

  _renderBeams(ctx, game) {
    for (const bm of game.beams) {
      const a = Math.max(0, bm.life / bm.maxLife);
      ctx.save();
      ctx.globalAlpha = a;
      ctx.strokeStyle = bm.color;
      ctx.lineWidth = bm.width * (0.5 + a * 0.6);
      ctx.lineCap = 'round';
      ctx.beginPath();
      if (bm.isLightning) {
        const segs = 7;
        ctx.moveTo(bm.x1, bm.y1);
        for (let i = 1; i < segs; i++) {
          const t = i / segs;
          const x = bm.x1 + (bm.x2 - bm.x1) * t + (Math.random() - 0.5) * 18;
          const y = bm.y1 + (bm.y2 - bm.y1) * t + (Math.random() - 0.5) * 18;
          ctx.lineTo(x, y);
        }
        ctx.lineTo(bm.x2, bm.y2);
      } else {
        ctx.moveTo(bm.x1, bm.y1);
        ctx.lineTo(bm.x2, bm.y2);
      }
      ctx.stroke();

      // Bright white core
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = Math.max(1.5, bm.width * 0.35);
      ctx.stroke();
      ctx.restore();
    }
  }

  _renderPingsAndParticles(ctx, game) {
    for (const pg of game.pings) {
      const t = 1 - (pg.life / pg.maxLife);
      const r = pg.isBlast ? (pg.radius || 30) * (0.3 + t * 0.85) : 10 + t * 22;
      ctx.save();
      ctx.globalAlpha = Math.max(0, 1 - t);
      ctx.strokeStyle = pg.color;
      ctx.lineWidth = pg.isBlast ? 3.5 : 2.5;
      ctx.beginPath();
      ctx.arc(pg.x, pg.y, r, 0, Math.PI * 2);
      ctx.stroke();
      if (pg.isBlast) {
        ctx.fillStyle = pg.color;
        ctx.globalAlpha = (1 - t) * 0.35;
        ctx.fill();
      }
      ctx.restore();
    }

    for (const pt of game.particles) {
      ctx.save();
      ctx.globalAlpha = Math.max(0, pt.life / pt.maxLife);
      ctx.fillStyle = pt.color;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, pt.size, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  _renderRallyPoint(ctx, game) {
    const b = game.getSelectedBuilding();
    if (!b || b.owner !== 1 || !BUILDINGS[b.type]?.produces) return;
    ctx.save();
    ctx.strokeStyle = 'rgba(255, 209, 102, 0.7)';
    ctx.lineWidth = 2;
    ctx.setLineDash([6, 5]);
    ctx.beginPath();
    ctx.moveTo(b.x, b.y);
    ctx.lineTo(b.rallyX, b.rallyY);
    ctx.stroke();
    ctx.setLineDash([]);
    // Flag
    ctx.fillStyle = '#ffd166';
    ctx.beginPath();
    ctx.moveTo(b.rallyX, b.rallyY);
    ctx.lineTo(b.rallyX, b.rallyY - 22);
    ctx.lineTo(b.rallyX + 14, b.rallyY - 16);
    ctx.lineTo(b.rallyX, b.rallyY - 10);
    ctx.fill();
    ctx.restore();
  }

  _renderFloatingTexts(ctx, game) {
    ctx.save();
    ctx.font = 'bold 14px "Chakra Petch", sans-serif';
    ctx.textAlign = 'center';
    for (const ft of game.floatingTexts) {
      ctx.globalAlpha = Math.max(0, ft.life / ft.maxLife);
      ctx.fillStyle = '#000';
      ctx.fillText(ft.text, ft.x + 1, ft.y + 1);
      ctx.fillStyle = ft.color;
      ctx.fillText(ft.text, ft.x, ft.y);
    }
    ctx.restore();
  }

  _renderPlacementAndTargeting(ctx, game, uiState) {
    const T = TILE_SIZE;
    // Wall drag line preview
    if (uiState.placingBuilding && uiState.wallLineTiles && uiState.wallLineTiles.length > 0) {
      const def = BUILDINGS[uiState.placingBuilding];
      let validCount = 0;
      for (const tile of uiState.wallLineTiles) {
        const ok = game.canPlaceBuilding(1, uiState.placingBuilding, tile.tx, tile.ty, true);
        if (ok) validCount++;
        ctx.fillStyle = ok ? 'rgba(88, 224, 124, 0.42)' : 'rgba(255, 75, 62, 0.42)';
        ctx.strokeStyle = ok ? '#58e07c' : '#ff4b3e';
        ctx.lineWidth = 2;
        ctx.fillRect(tile.tx * T + 2, tile.ty * T + 2, T - 4, T - 4);
        ctx.strokeRect(tile.tx * T + 2, tile.ty * T + 2, T - 4, T - 4);
      }
      const last = uiState.wallLineTiles[uiState.wallLineTiles.length - 1];
      ctx.fillStyle = '#ffd166';
      ctx.font = 'bold 14px "Chakra Petch", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(`${validCount} ช่อง ($${validCount * def.cost})`, (last.tx + 0.5) * T, last.ty * T - 10);
      return;
    }

    // Single building ghost preview
    if (uiState.placingBuilding && uiState.ghostTile) {
      const def = BUILDINGS[uiState.placingBuilding];
      const { tx, ty } = uiState.ghostTile;
      const ok = game.canPlaceBuilding(1, uiState.placingBuilding, tx, ty, true);
      const px = tx * T, py = ty * T, bw = def.w * T, bh = def.h * T;
      ctx.fillStyle = ok ? 'rgba(88, 224, 124, 0.35)' : 'rgba(255, 75, 62, 0.38)';
      ctx.strokeStyle = ok ? '#58e07c' : '#ff4b3e';
      ctx.lineWidth = 2.5;
      ctx.fillRect(px, py, bw, bh);
      ctx.strokeRect(px, py, bw, bh);

      // Show turret range ring while placing!
      if (def.weapon) {
        const range = def.weapon.range * FACTIONS[game.players[1].faction].bonuses.rangeMult;
        ctx.strokeStyle = ok ? 'rgba(255, 209, 102, 0.65)' : 'rgba(255, 75, 62, 0.4)';
        ctx.fillStyle = ok ? 'rgba(255, 209, 102, 0.08)' : 'rgba(255, 75, 62, 0.06)';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(px + bw * 0.5, py + bh * 0.5, range, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
    }

    // Active Tactical Power / Hero Skill / Superweapon target reticle
    if (uiState.targetingPower && uiState.pointerWorld) {
      const { x, y } = uiState.pointerWorld;
      const r = uiState.targetingPower.radius || 160;
      ctx.save();
      ctx.strokeStyle = '#ff6b4a';
      ctx.fillStyle = 'rgba(255, 92, 51, 0.14)';
      ctx.lineWidth = 2.5;
      ctx.setLineDash([8, 6]);
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.beginPath();
      ctx.moveTo(x - 18, y); ctx.lineTo(x + 18, y);
      ctx.moveTo(x, y - 18); ctx.lineTo(x, y + 18);
      ctx.stroke();
      ctx.restore();
    }
  }

  _renderMinimap(game) {
    const mc = this.miniCanvas;
    const mctx = this.miniCtx;
    const cols = game.mapData.cols;
    const rows = game.mapData.rows;
    const mw = mc.width, mh = mc.height;
    const sx = mw / cols, sy = mh / rows;

    if (this._miniMapId !== game.options.mapId || !this._miniTerrainCache) {
      this._miniMapId = game.options.mapId;
      const cache = document.createElement('canvas');
      cache.width = mw; cache.height = mh;
      const cctx = cache.getContext('2d');
      const palette = ['#3d5034', '#5c6e4b', '#234022', '#1d4961', '#7a7f85', '#4e5256', '#615849'];
      for (let y = 0; y < rows; y++) {
        for (let x = 0; x < cols; x++) {
          cctx.fillStyle = palette[game.mapData.grid[y][x]] || '#3d5034';
          cctx.fillRect(x * sx, y * sy, Math.ceil(sx), Math.ceil(sy));
        }
      }
      this._miniTerrainCache = cache;
    }

    mctx.drawImage(this._miniTerrainCache, 0, 0);

    // Ore blips
    for (const o of game.ore) {
      if (o.amount <= 0) continue;
      mctx.fillStyle = o.type === 'gem' ? '#5ef2ff' : '#e6b83c';
      mctx.fillRect(o.tx * sx, o.ty * sy, Math.max(2, sx), Math.max(2, sy));
    }

    // Buildings
    for (const b of game.buildings) {
      if (b.hp <= 0) continue;
      if (b.owner === 2 && !game.fog.isVisibleWorld(b.x, b.y)) continue;
      mctx.fillStyle = b.owner === 0 ? '#ffd166' : game.players[b.owner].color;
      mctx.fillRect(b.tx * sx, b.ty * sy, Math.max(2.5, b.w * sx), Math.max(2.5, b.h * sy));
    }

    // Units
    for (const u of game.units) {
      if (u.hp <= 0) continue;
      if (u.owner === 2 && (!game.fog.isVisibleWorld(u.x, u.y) || u.stealthed)) continue;
      mctx.fillStyle = u.isHero ? '#ffd166' : game.players[u.owner].accent;
      mctx.fillRect((u.x / TILE_SIZE) * sx - 1.2, (u.y / TILE_SIZE) * sy - 1.2, 2.8, 2.8);
    }

    // Fog on minimap
    if (game.fog.enabled) {
      mctx.drawImage(game.fog.canvas, 0, 0, mw, mh);
    }

    // Camera viewport box
    const vx = (game.camera.x / game.terrain.width) * mw;
    const vy = (game.camera.y / game.terrain.height) * mh;
    const vw = ((this.width / game.camera.zoom) / game.terrain.width) * mw;
    const vh = ((this.height / game.camera.zoom) / game.terrain.height) * mh;
    mctx.strokeStyle = '#ffd166';
    mctx.lineWidth = 1.5;
    mctx.strokeRect(vx, vy, vw, vh);
  }
}
