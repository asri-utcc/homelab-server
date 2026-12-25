// Offscreen Canvas Fog of War (0 = Unexplored, 1 = Explored Shroud, 2 = Active Vision)
import { TILE_SIZE } from '../config/catalog.js';

export class FogOfWar {
  constructor(cols, rows, enabled = true) {
    this.cols = cols;
    this.rows = rows;
    this.enabled = enabled;
    this.state = new Uint8Array(cols * rows); // 0 unexplored, 1 explored, 2 visible
    this.tempReveals = []; // { x, y, radiusTiles, timeLeft }

    this.canvas = document.createElement('canvas');
    this.canvas.width = cols;
    this.canvas.height = rows;
    this.ctx = this.canvas.getContext('2d');
    this.imgData = this.ctx.createImageData(cols, rows);
    this.dirty = true;
  }

  addTempReveal(wx, wy, radiusWorld, duration = 16) {
    this.tempReveals.push({
      tx: wx / TILE_SIZE,
      ty: wy / TILE_SIZE,
      r: radiusWorld / TILE_SIZE,
      timeLeft: duration
    });
  }

  update(dt, playerBuildings, playerUnits) {
    if (!this.enabled) return;

    // Step 1: Demote currently visible tiles to explored (1)
    for (let i = 0; i < this.state.length; i++) {
      if (this.state[i] === 2) this.state[i] = 1;
    }

    // Step 2: Reveal around buildings
    for (const b of playerBuildings) {
      if (b.hp <= 0) continue;
      const cx = b.tx + b.w * 0.5;
      const cy = b.ty + b.h * 0.5;
      this._revealCircle(cx, cy, b.vision || 5);
    }

    // Step 3: Reveal around units
    for (const u of playerUnits) {
      if (u.hp <= 0) continue;
      this._revealCircle(u.x / TILE_SIZE, u.y / TILE_SIZE, u.vision || 6);
    }

    // Step 4: Temporary recon drone / flare reveals
    for (let i = this.tempReveals.length - 1; i >= 0; i--) {
      const tr = this.tempReveals[i];
      tr.timeLeft -= dt;
      this._revealCircle(tr.tx, tr.ty, tr.r);
      if (tr.timeLeft <= 0) this.tempReveals.splice(i, 1);
    }

    this._refreshImage();
  }

  _revealCircle(cx, cy, r) {
    const r2 = r * r;
    const minX = Math.max(0, Math.floor(cx - r));
    const maxX = Math.min(this.cols - 1, Math.ceil(cx + r));
    const minY = Math.max(0, Math.floor(cy - r));
    const maxY = Math.min(this.rows - 1, Math.ceil(cy + r));
    for (let y = minY; y <= maxY; y++) {
      const dy = y + 0.5 - cy;
      for (let x = minX; x <= maxX; x++) {
        const dx = x + 0.5 - cx;
        if (dx * dx + dy * dy <= r2) {
          this.state[y * this.cols + x] = 2;
        }
      }
    }
  }

  _refreshImage() {
    const data = this.imgData.data;
    for (let i = 0; i < this.state.length; i++) {
      const s = this.state[i];
      const idx = i * 4;
      data[idx] = 8;
      data[idx + 1] = 11;
      data[idx + 2] = 15;
      data[idx + 3] = s === 2 ? 0 : (s === 1 ? 115 : 232);
    }
    this.ctx.putImageData(this.imgData, 0, 0);
  }

  isVisibleWorld(wx, wy) {
    if (!this.enabled) return true;
    const tx = Math.floor(wx / TILE_SIZE);
    const ty = Math.floor(wy / TILE_SIZE);
    if (tx < 0 || tx >= this.cols || ty < 0 || ty >= this.rows) return false;
    return this.state[ty * this.cols + tx] === 2;
  }

  isExploredTile(tx, ty) {
    if (!this.enabled) return true;
    if (tx < 0 || tx >= this.cols || ty < 0 || ty >= this.rows) return false;
    return this.state[ty * this.cols + tx] > 0;
  }

  render(mainCtx, worldW, worldH) {
    if (!this.enabled) return;
    mainCtx.save();
    mainCtx.imageSmoothingEnabled = true;
    mainCtx.drawImage(this.canvas, 0, 0, worldW, worldH);
    mainCtx.restore();
  }
}
