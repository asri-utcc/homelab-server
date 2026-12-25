// Procedural High-Resolution 2.5D Terrain Renderer + Dynamic Fire/Wind & Battle Scars
import { TILE_SIZE } from '../config/catalog.js';

const THEMES = {
  temperate: {
    grassA: '#3d5234', grassB: '#35482d', grassHi: '#4a623f',
    highA: '#556845', highB: '#4a5c3c', cliffEdge: '#273022',
    road: '#5c5548', roadEdge: '#474137',
    waterA: '#1d4961', waterB: '#255a75', shore: '#6c634b',
    cliff: '#474b4e', cliffHi: '#63686c',
    treeDark: '#1c331c', treeMid: '#2a4d26', treeTop: '#3e6e34'
  },
  autumn: {
    grassA: '#534730', grassB: '#473c28', grassHi: '#625438',
    highA: '#6c573c', highB: '#5c4a32', cliffEdge: '#382a1c',
    road: '#695642', roadEdge: '#4d3e2f',
    waterA: '#234252', waterB: '#2d5366', shore: '#7d684a',
    cliff: '#5c4237', cliffHi: '#7a594a',
    treeDark: '#4a2117', treeMid: '#7a351d', treeTop: '#b55624'
  },
  desert: {
    grassA: '#7a6747', grassB: '#6d5b3e', grassHi: '#8a7653',
    highA: '#947d58', highB: '#826d4b', cliffEdge: '#4a3d2a',
    road: '#625748', roadEdge: '#4b4236',
    waterA: '#1e5869', waterB: '#266d80', shore: '#a69069',
    cliff: '#6b5b49', cliffHi: '#8a7760',
    treeDark: '#2c4223', treeMid: '#3d592e', treeTop: '#56733c'
  },
  tundra: {
    grassA: '#58646a', grassB: '#4d585e', grassHi: '#6b777e',
    highA: '#7a878e', highB: '#6b787f', cliffEdge: '#353e44',
    road: '#54585c', roadEdge: '#3d4145',
    waterA: '#1a3b52', waterB: '#224b66', shore: '#68767d',
    cliff: '#465057', cliffHi: '#64727c',
    treeDark: '#1a2f2e', treeMid: '#25423e', treeTop: '#355952'
  }
};

function hash2d(x, y) {
  let n = Math.imul(x, 374761393) + Math.imul(y, 668265263);
  n = (n ^ (n >> 13)) * 1274126177;
  return ((n ^ (n >> 16)) >>> 0) / 4294967295;
}

export class TerrainSystem {
  constructor(mapData) {
    this.cols = mapData.cols;
    this.rows = mapData.rows;
    this.width = this.cols * TILE_SIZE;
    this.height = this.rows * TILE_SIZE;
    this.grid = mapData.grid;
    this.themeName = mapData.def.theme || 'temperate';
    this.theme = THEMES[this.themeName] || THEMES.temperate;

    // Dynamic Wind (Three Kingdoms fire warfare!)
    this.windAngle = mapData.def.windAngle ?? 0.3;
    this.windTimer = 0;

    // Dynamic Fires: Map<"tx,ty", { tx, ty, intensity, life, owner }>
    this.fires = new Map();
    // Burnt tiles
    this.burnt = new Uint8Array(this.cols * this.rows);

    // Pre-rendered terrain canvas + persistent battle-scar layer
    this.canvas = document.createElement('canvas');
    this.canvas.width = this.width;
    this.canvas.height = this.height;
    this.ctx = this.canvas.getContext('2d');

    this.scarCanvas = document.createElement('canvas');
    this.scarCanvas.width = this.width;
    this.scarCanvas.height = this.height;
    this.scarCtx = this.scarCanvas.getContext('2d');

    this.trees = []; // cached forest tree details for crisp rendering & burning
    this._bakeTerrain();
  }

  _bakeTerrain() {
    const ctx = this.ctx;
    const T = TILE_SIZE;
    const th = this.theme;

    for (let y = 0; y < this.rows; y++) {
      for (let x = 0; x < this.cols; x++) {
        const t = this.grid[y][x];
        const px = x * T;
        const py = y * T;
        const r = hash2d(x, y);

        if (t === 3) {
          // Water base
          ctx.fillStyle = r > 0.5 ? th.waterA : th.waterB;
          ctx.fillRect(px, py, T, T);
          // Subtle shoreline bevel if adjacent to land
          ctx.fillStyle = th.shore;
          if (y > 0 && this.grid[y - 1][x] !== 3 && this.grid[y - 1][x] !== 4) ctx.fillRect(px, py, T, 4);
          if (y < this.rows - 1 && this.grid[y + 1][x] !== 3 && this.grid[y + 1][x] !== 4) ctx.fillRect(px, py + T - 4, T, 4);
          if (x > 0 && this.grid[y][x - 1] !== 3 && this.grid[y][x - 1] !== 4) ctx.fillRect(px, py, 4, T);
          if (x < this.cols - 1 && this.grid[y][x + 1] !== 3 && this.grid[y][x + 1] !== 4) ctx.fillRect(px + T - 4, py, 4, T);
        } else if (t === 1) {
          // High ground plateau
          ctx.fillStyle = r > 0.5 ? th.highA : th.highB;
          ctx.fillRect(px, py, T, T);
          // Micro texture speckles
          ctx.fillStyle = 'rgba(255,255,255,0.04)';
          ctx.fillRect(px + (r * 24) % 30, py + ((r * 71) % 30), 8, 6);
          // Elevation edge shadows & bright rim
          if (y < this.rows - 1 && this.grid[y + 1][x] !== 1) {
            ctx.fillStyle = th.cliffEdge;
            ctx.fillRect(px, py + T - 6, T, 6);
          }
          if (y > 0 && this.grid[y - 1][x] !== 1) {
            ctx.fillStyle = 'rgba(255,245,215,0.18)';
            ctx.fillRect(px, py, T, 3);
          }
          if (x < this.cols - 1 && this.grid[y][x + 1] !== 1) {
            ctx.fillStyle = th.cliffEdge;
            ctx.fillRect(px + T - 5, py, 5, T);
          }
          if (x > 0 && this.grid[y][x - 1] !== 1) {
            ctx.fillStyle = 'rgba(255,245,215,0.12)';
            ctx.fillRect(px, py, 3, T);
          }
        } else if (t === 6) {
          // Tactical Dirt / Cobble Road
          ctx.fillStyle = th.roadEdge;
          ctx.fillRect(px, py, T, T);
          ctx.fillStyle = th.road;
          ctx.fillRect(px + 3, py + 3, T - 6, T - 6);
          ctx.fillStyle = 'rgba(255,255,255,0.05)';
          ctx.fillRect(px + 8, py + T / 2 - 1, T - 16, 2);
        } else if (t === 4) {
          // Iron/Stone Strategic Bridge
          ctx.fillStyle = th.waterA;
          ctx.fillRect(px, py, T, T);
          ctx.fillStyle = '#484d52';
          ctx.fillRect(px, py + 2, T, T - 4);
          ctx.fillStyle = '#62686e';
          for (let i = 4; i < T; i += 10) {
            ctx.fillRect(px + i, py + 4, 6, T - 8);
          }
          // Steel girders top/bottom if facing water
          ctx.fillStyle = '#8b7959';
          if (y > 0 && this.grid[y - 1][x] === 3) ctx.fillRect(px, py + 1, T, 4);
          if (y < this.rows - 1 && this.grid[y + 1][x] === 3) ctx.fillRect(px, py + T - 5, T, 4);
        } else if (t === 5) {
          // Mountain / Rocky Cliff
          ctx.fillStyle = th.grassB;
          ctx.fillRect(px, py, T, T);
          ctx.fillStyle = '#1b1d1e';
          ctx.beginPath();
          ctx.arc(px + T / 2 + 3, py + T / 2 + 4, T * 0.48, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = th.cliff;
          ctx.beginPath();
          ctx.moveTo(px + 4, py + T - 6);
          ctx.lineTo(px + T * 0.3, py + 7);
          ctx.lineTo(px + T * 0.72, py + 5);
          ctx.lineTo(px + T - 3, py + T - 8);
          ctx.lineTo(px + T * 0.52, py + T - 2);
          ctx.closePath();
          ctx.fill();
          ctx.fillStyle = th.cliffHi;
          ctx.beginPath();
          ctx.moveTo(px + T * 0.3, py + 7);
          ctx.lineTo(px + T * 0.72, py + 5);
          ctx.lineTo(px + T * 0.56, py + T * 0.52);
          ctx.lineTo(px + T * 0.24, py + T * 0.45);
          ctx.closePath();
          ctx.fill();
        } else {
          // Grass / Plains (and under Forest)
          ctx.fillStyle = r > 0.65 ? th.grassHi : (r > 0.3 ? th.grassA : th.grassB);
          ctx.fillRect(px, py, T, T);
          // Organic tufts
          ctx.fillStyle = 'rgba(0,0,0,0.06)';
          ctx.fillRect(px + Math.floor(r * 28), py + Math.floor(hash2d(x + 9, y + 3) * 28), 7, 5);
          if (t === 2) {
            // Register forest cluster trees
            const count = 2 + Math.floor(r * 2);
            for (let i = 0; i < count; i++) {
              const ox = (hash2d(x * 7 + i, y * 13) - 0.5) * (T * 0.55);
              const oy = (hash2d(x * 11, y * 5 + i) - 0.5) * (T * 0.55);
              this.trees.push({
                tx: x, ty: y,
                x: px + T / 2 + ox,
                y: py + T / 2 + oy,
                r: 10 + hash2d(x + i, y - i) * 7
              });
            }
          }
        }

        // Subtle tactical grid line
        ctx.strokeStyle = 'rgba(255,255,255,0.032)';
        ctx.lineWidth = 1;
        ctx.strokeRect(px + 0.5, py + 0.5, T - 1, T - 1);
      }
    }
  }

  getTile(tx, ty) {
    if (tx < 0 || tx >= this.cols || ty < 0 || ty >= this.rows) return 5;
    return this.grid[ty][tx];
  }

  getTileAtWorld(wx, wy) {
    return this.getTile(Math.floor(wx / TILE_SIZE), Math.floor(wy / TILE_SIZE));
  }

  isWalkable(tx, ty) {
    const t = this.getTile(tx, ty);
    return t !== 3 && t !== 5;
  }

  isBuildable(tx, ty) {
    const t = this.getTile(tx, ty);
    return t === 0 || t === 1 || t === 6;
  }

  igniteTile(tx, ty, owner = 0, duration = 11) {
    if (tx < 0 || tx >= this.cols || ty < 0 || ty >= this.rows) return;
    const t = this.grid[ty][tx];
    if (t === 3 || t === 5) return;
    const key = `${tx},${ty}`;
    const isForest = t === 2 && !this.burnt[ty * this.cols + tx];
    const life = isForest ? duration * 1.45 : duration;
    const existing = this.fires.get(key);
    if (existing) {
      existing.life = Math.max(existing.life, life);
      existing.intensity = Math.min(1.5, existing.intensity + 0.3);
    } else {
      this.fires.set(key, {
        tx, ty,
        x: (tx + 0.5) * TILE_SIZE,
        y: (ty + 0.5) * TILE_SIZE,
        life,
        maxLife: life,
        intensity: isForest ? 1.25 : 0.85,
        owner,
        spreadTimer: 1.8 + Math.random() * 1.5
      });
    }
  }

  igniteArea(wx, wy, radius, owner = 0, duration = 10) {
    const minX = Math.floor((wx - radius) / TILE_SIZE);
    const maxX = Math.floor((wx + radius) / TILE_SIZE);
    const minY = Math.floor((wy - radius) / TILE_SIZE);
    const maxY = Math.floor((wy + radius) / TILE_SIZE);
    for (let ty = minY; ty <= maxY; ty++) {
      for (let tx = minX; tx <= maxX; tx++) {
        const cx = (tx + 0.5) * TILE_SIZE;
        const cy = (ty + 0.5) * TILE_SIZE;
        if (Math.hypot(cx - wx, cy - wy) <= radius) {
          this.igniteTile(tx, ty, owner, duration);
        }
      }
    }
  }

  update(dt) {
    // Gently shift wind direction every ~45 seconds (Three Kingdoms wind shifts!)
    this.windTimer += dt;
    if (this.windTimer > 45) {
      this.windTimer = 0;
      this.windAngle += (Math.random() - 0.5) * 0.9;
    }

    const windDx = Math.cos(this.windAngle);
    const windDy = Math.sin(this.windAngle);

    for (const [key, f] of this.fires) {
      f.life -= dt;
      f.spreadTimer -= dt;
      if (f.spreadTimer <= 0 && this.fires.size < 90) {
        f.spreadTimer = 2.6 + Math.random() * 2;
        // Spread primarily downwind, especially into forests!
        const ntx = f.tx + Math.round(windDx + (Math.random() - 0.5) * 0.8);
        const nty = f.ty + Math.round(windDy + (Math.random() - 0.5) * 0.8);
        const nt = this.getTile(ntx, nty);
        const idx = nty * this.cols + ntx;
        if (nt === 2 && !this.burnt[idx]) {
          this.igniteTile(ntx, nty, f.owner, 12);
        } else if ((nt === 0 || nt === 1) && f.intensity > 1.0 && Math.random() < 0.25) {
          this.igniteTile(ntx, nty, f.owner, 6);
        }
      }

      if (f.life <= 0) {
        const idx = f.ty * this.cols + f.tx;
        if (this.grid[f.ty][f.tx] === 2) {
          this.burnt[idx] = 1;
          this.grid[f.ty][f.tx] = 0; // burned forest turns into scorched clearing!
        }
        this.addScorch(f.x, f.y, 24, 0.45);
        this.fires.delete(key);
      }
    }
  }

  addScorch(wx, wy, radius = 22, alpha = 0.55) {
    const ctx = this.scarCtx;
    const grad = ctx.createRadialGradient(wx, wy, 2, wx, wy, radius);
    grad.addColorStop(0, `rgba(14,12,10,${alpha})`);
    grad.addColorStop(0.55, `rgba(34,26,18,${alpha * 0.65})`);
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(wx, wy, radius, 0, Math.PI * 2);
    ctx.fill();
  }

  addCrater(wx, wy, radius = 28) {
    this.addScorch(wx, wy, radius * 1.35, 0.72);
    const ctx = this.scarCtx;
    ctx.strokeStyle = 'rgba(95,82,66,0.45)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(wx, wy, radius * 0.55, 0, Math.PI * 2);
    ctx.stroke();
  }

  addTrackMark(wx, wy, angle) {
    const ctx = this.scarCtx;
    ctx.save();
    ctx.translate(wx, wy);
    ctx.rotate(angle);
    ctx.fillStyle = 'rgba(20,18,14,0.16)';
    ctx.fillRect(-3, -8, 6, 3);
    ctx.fillRect(-3, 5, 6, 3);
    ctx.restore();
  }

  renderWaterShimmer(ctx, time, view) {
    const T = TILE_SIZE;
    const minX = Math.max(0, Math.floor(view.x / T));
    const maxX = Math.min(this.cols - 1, Math.ceil((view.x + view.w) / T));
    const minY = Math.max(0, Math.floor(view.y / T));
    const maxY = Math.min(this.rows - 1, Math.ceil((view.y + view.h) / T));

    ctx.fillStyle = 'rgba(155, 220, 255, 0.14)';
    for (let y = minY; y <= maxY; y++) {
      for (let x = minX; x <= maxX; x++) {
        if (this.grid[y][x] === 3) {
          const wave = Math.sin(time * 2.2 + x * 0.8 + y * 0.5) * 6;
          ctx.fillRect(x * T + 10 + wave, y * T + 14, 14, 2);
          ctx.fillRect(x * T + 16 - wave, y * T + 30, 10, 2);
        }
      }
    }
  }

  renderTrees(ctx, time, view) {
    const th = this.theme;
    for (const tr of this.trees) {
      if (this.burnt[tr.ty * this.cols + tr.tx]) continue;
      if (tr.x < view.x - 30 || tr.x > view.x + view.w + 30 || tr.y < view.y - 30 || tr.y > view.y + view.h + 30) continue;
      const sway = Math.sin(time * 1.8 + tr.x * 0.04) * 1.4;
      // Drop shadow
      ctx.fillStyle = 'rgba(0,0,0,0.32)';
      ctx.beginPath();
      ctx.arc(tr.x + 4, tr.y + 5, tr.r, 0, Math.PI * 2);
      ctx.fill();
      // Outer foliage
      ctx.fillStyle = th.treeDark;
      ctx.beginPath();
      ctx.arc(tr.x + sway * 0.5, tr.y, tr.r, 0, Math.PI * 2);
      ctx.fill();
      // Mid foliage
      ctx.fillStyle = th.treeMid;
      ctx.beginPath();
      ctx.arc(tr.x - 1.5 + sway, tr.y - 1.5, tr.r * 0.78, 0, Math.PI * 2);
      ctx.fill();
      // Sunlit crown
      ctx.fillStyle = th.treeTop;
      ctx.beginPath();
      ctx.arc(tr.x - 3 + sway * 1.2, tr.y - 3, tr.r * 0.45, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  renderFires(ctx, time, view) {
    const windDx = Math.cos(this.windAngle) * 7;
    const windDy = Math.sin(this.windAngle) * 7;
    for (const f of this.fires.values()) {
      if (f.x < view.x - 50 || f.x > view.x + view.w + 50 || f.y < view.y - 50 || f.y > view.y + view.h + 50) continue;
      const flick = 0.8 + Math.sin(time * 15 + f.tx * 3 + f.ty) * 0.25;
      const r = 18 * f.intensity * flick;
      const grad = ctx.createRadialGradient(f.x, f.y, 2, f.x + windDx, f.y + windDy, r * 1.45);
      grad.addColorStop(0, 'rgba(255, 245, 160, 0.92)');
      grad.addColorStop(0.35, 'rgba(255, 128, 25, 0.75)');
      grad.addColorStop(0.75, 'rgba(210, 40, 15, 0.35)');
      grad.addColorStop(1, 'rgba(20, 10, 5, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(f.x + windDx * 0.4, f.y + windDy * 0.4, r * 1.45, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}
