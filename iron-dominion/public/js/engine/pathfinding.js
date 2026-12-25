// Fast Binary-Heap Grid A* Pathfinding + Gate Awareness + Spatial Hash + Wall Line Generator
import { TILE_SIZE } from '../config/catalog.js';

export class SpatialHash {
  constructor(cellSize = 110) {
    this.cellSize = cellSize;
    this.buckets = new Map();
  }

  clear() {
    this.buckets.clear();
  }

  insert(entity) {
    const cx = Math.floor(entity.x / this.cellSize);
    const cy = Math.floor(entity.y / this.cellSize);
    const key = (cx + 1000) * 10000 + (cy + 1000);
    let list = this.buckets.get(key);
    if (!list) {
      list = [];
      this.buckets.set(key, list);
    }
    list.push(entity);
  }

  query(x, y, radius) {
    const out = [];
    const minX = Math.floor((x - radius) / this.cellSize);
    const maxX = Math.floor((x + radius) / this.cellSize);
    const minY = Math.floor((y - radius) / this.cellSize);
    const maxY = Math.floor((y + radius) / this.cellSize);
    for (let cy = minY; cy <= maxY; cy++) {
      for (let cx = minX; cx <= maxX; cx++) {
        const key = (cx + 1000) * 10000 + (cy + 1000);
        const list = this.buckets.get(key);
        if (list) {
          for (let i = 0; i < list.length; i++) out.push(list[i]);
        }
      }
    }
    return out;
  }
}

class MinHeap {
  constructor() { this.items = []; }
  get size() { return this.items.length; }
  push(node) {
    const a = this.items;
    a.push(node);
    let i = a.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (a[p].f <= a[i].f) break;
      const tmp = a[p]; a[p] = a[i]; a[i] = tmp;
      i = p;
    }
  }
  pop() {
    const a = this.items;
    const top = a[0];
    const last = a.pop();
    if (a.length > 0) {
      a[0] = last;
      let i = 0;
      const len = a.length;
      while (true) {
        let l = (i << 1) + 1, r = l + 1, s = i;
        if (l < len && a[l].f < a[s].f) s = l;
        if (r < len && a[r].f < a[s].f) s = r;
        if (s === i) break;
        const tmp = a[i]; a[i] = a[s]; a[s] = tmp;
        i = s;
      }
    }
    return top;
  }
}

export class Pathfinder {
  constructor(cols, rows, terrain) {
    this.cols = cols;
    this.rows = rows;
    this.terrain = terrain;
    // Per-tile building occupancy: null or building reference
    this.occ = new Array(cols * rows).fill(null);
  }

  rebuildOccupancy(buildings) {
    this.occ.fill(null);
    for (const b of buildings) {
      if (b.hp <= 0) continue;
      for (let dy = 0; dy < b.h; dy++) {
        for (let dx = 0; dx < b.w; dx++) {
          const tx = b.tx + dx, ty = b.ty + dy;
          if (tx >= 0 && tx < this.cols && ty >= 0 && ty < this.rows) {
            this.occ[ty * this.cols + tx] = b;
          }
        }
      }
    }
  }

  isTilePassable(tx, ty, owner) {
    if (tx < 0 || tx >= this.cols || ty < 0 || ty >= this.rows) return false;
    if (!this.terrain.isWalkable(tx, ty)) return false;
    const b = this.occ[ty * this.cols + tx];
    if (!b) return true;
    // Friendly gates open automatically for friendly units!
    if (b.isGate && b.owner === owner) return true;
    return false;
  }

  findNearestPassable(tx, ty, owner, maxR = 6) {
    if (this.isTilePassable(tx, ty, owner)) return { tx, ty };
    for (let r = 1; r <= maxR; r++) {
      for (let dy = -r; dy <= r; dy++) {
        for (let dx = -r; dx <= r; dx++) {
          if (Math.abs(dx) !== r && Math.abs(dy) !== r) continue;
          const nx = tx + dx, ny = ty + dy;
          if (this.isTilePassable(nx, ny, owner)) return { tx: nx, ty: ny };
        }
      }
    }
    return null;
  }

  findPath(startX, startY, goalX, goalY, owner = 1, maxExpansions = 950) {
    const stx = Math.max(0, Math.min(this.cols - 1, Math.floor(startX / TILE_SIZE)));
    const sty = Math.max(0, Math.min(this.rows - 1, Math.floor(startY / TILE_SIZE)));
    let gtx = Math.max(0, Math.min(this.cols - 1, Math.floor(goalX / TILE_SIZE)));
    let gty = Math.max(0, Math.min(this.rows - 1, Math.floor(goalY / TILE_SIZE)));

    if (!this.isTilePassable(gtx, gty, owner)) {
      const alt = this.findNearestPassable(gtx, gty, owner, 6);
      if (!alt) return [{ x: goalX, y: goalY }];
      gtx = alt.tx; gty = alt.ty;
    }

    if (stx === gtx && sty === gty) {
      return [{ x: (gtx + 0.5) * TILE_SIZE, y: (gty + 0.5) * TILE_SIZE }];
    }

    const total = this.cols * this.rows;
    const gScore = new Float32Array(total).fill(1e9);
    const closed = new Uint8Array(total);
    const parent = new Int32Array(total).fill(-1);

    const startIdx = sty * this.cols + stx;
    const goalIdx = gty * this.cols + gtx;
    gScore[startIdx] = 0;

    const open = new MinHeap();
    open.push({ idx: startIdx, f: Math.hypot(gtx - stx, gty - sty) });

    let bestIdx = startIdx;
    let bestH = Math.hypot(gtx - stx, gty - sty);
    let expanded = 0;

    const dirs = [
      [1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1],
      [1, 1, 1.414], [-1, 1, 1.414], [1, -1, 1.414], [-1, -1, 1.414]
    ];

    while (open.size > 0 && expanded < maxExpansions) {
      const cur = open.pop();
      const ci = cur.idx;
      if (closed[ci]) continue;
      closed[ci] = 1;
      expanded++;

      if (ci === goalIdx) {
        bestIdx = ci;
        break;
      }

      const cx = ci % this.cols;
      const cy = (ci / this.cols) | 0;

      for (let d = 0; d < 8; d++) {
        const nx = cx + dirs[d][0];
        const ny = cy + dirs[d][1];
        if (!this.isTilePassable(nx, ny, owner)) continue;
        // Prevent diagonal corner cutting through walls/cliffs
        if (d >= 4) {
          if (!this.isTilePassable(cx + dirs[d][0], cy, owner) || !this.isTilePassable(cx, cy + dirs[d][1], owner)) {
            continue;
          }
        }
        const ni = ny * this.cols + nx;
        if (closed[ni]) continue;
        // Slight preference for roads, slight cost for forest/burning tiles
        const tileType = this.terrain.getTile(nx, ny);
        let stepCost = dirs[d][2];
        if (tileType === 6) stepCost *= 0.88;
        else if (tileType === 2) stepCost *= 1.15;

        const ng = gScore[ci] + stepCost;
        if (ng < gScore[ni]) {
          gScore[ni] = ng;
          parent[ni] = ci;
          const h = Math.hypot(gtx - nx, gty - ny);
          if (h < bestH) {
            bestH = h;
            bestIdx = ni;
          }
          open.push({ idx: ni, f: ng + h * 1.15 });
        }
      }
    }

    // Reconstruct simplified path
    const raw = [];
    let cur = bestIdx;
    while (cur !== -1 && cur !== startIdx) {
      const x = cur % this.cols;
      const y = (cur / this.cols) | 0;
      raw.push({ x: (x + 0.5) * TILE_SIZE, y: (y + 0.5) * TILE_SIZE });
      cur = parent[cur];
    }
    raw.reverse();

    if (raw.length <= 2) return raw;
    // Remove redundant collinear intermediate points
    const smooth = [raw[0]];
    for (let i = 1; i < raw.length - 1; i++) {
      const a = smooth[smooth.length - 1];
      const b = raw[i];
      const c = raw[i + 1];
      const cross = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
      if (Math.abs(cross) > 1) smooth.push(b);
    }
    smooth.push(raw[raw.length - 1]);
    return smooth;
  }
}

// Bresenham orthogonal-friendly line for Wall-Drag Base Building!
export function getWallLineTiles(tx0, ty0, tx1, ty1) {
  const tiles = [];
  const dx = Math.abs(tx1 - tx0);
  const dy = Math.abs(ty1 - ty0);
  if (dx >= dy) {
    // Horizontal then optional corner
    const sx = tx1 >= tx0 ? 1 : -1;
    for (let x = tx0; x !== tx1 + sx; x += sx) tiles.push({ tx: x, ty: ty0 });
    if (ty1 !== ty0) {
      const sy = ty1 >= ty0 ? 1 : -1;
      for (let y = ty0 + sy; y !== ty1 + sy; y += sy) tiles.push({ tx: tx1, ty: y });
    }
  } else {
    const sy = ty1 >= ty0 ? 1 : -1;
    for (let y = ty0; y !== ty1 + sy; y += sy) tiles.push({ tx: tx0, ty: y });
    if (tx1 !== tx0) {
      const sx = tx1 >= tx0 ? 1 : -1;
      for (let x = tx0 + sx; x !== tx1 + sx; x += sx) tiles.push({ tx: x, ty: ty1 });
    }
  }
  return tiles;
}
