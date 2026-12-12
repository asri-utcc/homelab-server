// Valoria Online — 16-Bit Pixel-Art Tile Atlas, Ragnarok Chibi Heroes, Mercenaries, Pet, 108 Outlined Monsters & VFX

import { THEME_COLORS, TILE_SIZE } from '../data/maps.js';
import { CLASSES } from '../data/classes.js';

const tileCache = new Map();
const portraitCache = new Map();

function makeOffscreen(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

function pxRect(ctx, x, y, w, h, color) {
  ctx.fillStyle = color;
  ctx.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h));
}

function shadeHex(hex, amt) {
  const m = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex || '#888888');
  if (!m) return hex;
  const clamp = (v) => Math.max(0, Math.min(255, v));
  const r = clamp(parseInt(m[1], 16) + amt);
  const g = clamp(parseInt(m[2], 16) + amt);
  const b = clamp(parseInt(m[3], 16) + amt);
  return `#${r.toString(16).padStart(2, '0')}${g.toString(16).padStart(2, '0')}${b.toString(16).padStart(2, '0')}`;
}

function getCachedTile(themeKey, tile, variant, neighborsMask = 0) {
  const key = `${themeKey}_${tile}_${variant}_${neighborsMask}`;
  if (tileCache.has(key)) return tileCache.get(key);

  const s = TILE_SIZE;
  const c = makeOffscreen(s, s);
  const ctx = c.getContext('2d');
  ctx.imageSmoothingEnabled = false;
  const pal = THEME_COLORS[themeKey] || THEME_COLORS.meadow;

  // Organic cohesive terrain fill (zero checkerboard!) with subtle 16-bit surface grain
  pxRect(ctx, 0, 0, s, s, pal.ground);
  const dotCol1 = shadeHex(pal.ground, 8);
  const dotCol2 = shadeHex(pal.ground, -8);
  const patchCol = shadeHex(pal.ground, -4);
  if (variant % 3 === 0) {
    ctx.fillStyle = patchCol;
    ctx.beginPath();
    ctx.ellipse(s * 0.5, s * 0.5, s * 0.34, s * 0.24, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  for (let i = 0; i < 12; i++) {
    const bx = ((variant * 13 + i * 19) % (s - 4)) & ~1;
    const by = ((variant * 7 + i * 23) % (s - 4)) & ~1;
    pxRect(ctx, bx, by, 2, 2, i % 2 === 0 ? dotCol1 : dotCol2);
  }

  if (tile === 2) {
    // Rich grass / snowdrift / desert ripple tuft
    const cHi = shadeHex(pal.ground, 18);
    const cLo = shadeHex(pal.ground2, -16);
    for (let t = 0; t < 3; t++) {
      const tx = 6 + ((variant * 11 + t * 13) % 26);
      const ty = 8 + ((variant * 9 + t * 11) % 24);
      pxRect(ctx, tx, ty + 4, 8, 2, cLo);
      pxRect(ctx, tx, ty, 2, 6, cHi);
      pxRect(ctx, tx + 4, ty - 2, 2, 8, cHi);
      pxRect(ctx, tx + 8, ty + 2, 2, 4, cHi);
    }
  } else if (tile === 1) {
    // Organic Rounded Cobblestone Road (individual rounded stones + earthy mortar!)
    ctx.fillStyle = shadeHex(pal.roadTrim, -8);
    ctx.beginPath();
    ctx.roundRect(1, 1, s - 2, s - 2, 7);
    ctx.fill();
    const stoneColors = [pal.road, pal.road2, shadeHex(pal.road, 14), shadeHex(pal.road2, -10)];
    const rows = 4;
    const rowH = Math.floor(s / rows);
    for (let r = 0; r < rows; r++) {
      const offset = (r % 2) * 7;
      const cols = 3;
      const colW = Math.floor(s / cols);
      for (let col = -1; col <= cols; col++) {
        const sx = col * colW + offset + 1;
        const sy = r * rowH + 1;
        const sw = colW - 2.5;
        const sh = rowH - 2.5;
        if (sx + sw < 2 || sx > s - 2) continue;
        const sc = stoneColors[(r * 3 + col + variant + 8) % stoneColors.length];
        ctx.fillStyle = sc;
        ctx.beginPath();
        ctx.roundRect(sx, sy, sw, sh, 3.5);
        ctx.fill();
        ctx.fillStyle = shadeHex(sc, 18);
        ctx.fillRect(sx + 2, sy + 1, Math.max(2, sw - 4), 2);
      }
    }
  } else if (tile === 8) {
    // Marble Forum Flagstone (like Aurelia Forum in Screenshot 2!)
    pxRect(ctx, 0, 0, s, s, pal.floor);
    const half = s / 2;
    ctx.fillStyle = pal.floor2;
    ctx.fillRect(0, 0, half, half);
    ctx.fillRect(half, half, half, half);
    // Crisp stone grout lines
    ctx.strokeStyle = shadeHex(pal.floor2, -26);
    ctx.lineWidth = 1;
    ctx.strokeRect(0.5, 0.5, s - 1, s - 1);
    ctx.beginPath();
    ctx.moveTo(half, 0); ctx.lineTo(half, s);
    ctx.moveTo(0, half); ctx.lineTo(s, half);
    ctx.stroke();
    // Subtle gold / biome trim highlight
    pxRect(ctx, 2, 2, half - 4, 2, 'rgba(255,255,255,0.35)');
    pxRect(ctx, half + 2, half + 2, half - 4, 2, 'rgba(255,255,255,0.35)');
    if (themeKey === 'town' && variant === 0) {
      // Decorative gold forum tile inlay
      pxRect(ctx, half - 3, half - 3, 6, 6, pal.floorTrim);
      pxRect(ctx, half - 1, half - 1, 2, 2, '#fff5cc');
    }
  } else if (tile === 6) {
    // Pixel Wooden Bridge with side railings
    pxRect(ctx, 0, 0, s, s, pal.water);
    pxRect(ctx, 0, 2, s, s - 4, pal.bridge);
    for (let y = 4; y < s - 4; y += 7) {
      pxRect(ctx, 0, y, s, 2, shadeHex(pal.bridge, -30));
      pxRect(ctx, 2, y + 2, s - 4, 2, shadeHex(pal.bridge, 14));
    }
    // Bridge rail posts
    pxRect(ctx, 0, 0, s, 4, shadeHex(pal.bridge, -40));
    pxRect(ctx, 0, s - 4, s, 4, shadeHex(pal.bridge, -40));
    pxRect(ctx, 6, 0, 4, 5, '#e8c474');
    pxRect(ctx, s - 10, 0, 4, 5, '#e8c474');
  } else if (tile === 5) {
    // Battlement Stone Wall / Rocky Cliff with 2.5D bevel
    pxRect(ctx, 0, 0, s, s, shadeHex(pal.wall, -22));
    pxRect(ctx, 0, 0, s, s - 10, pal.wall);
    pxRect(ctx, 2, 2, s - 4, 6, pal.wallHi);
    // Stone blocks
    ctx.fillStyle = shadeHex(pal.wall, -30);
    ctx.fillRect(0, 14, s, 2);
    ctx.fillRect(0, 28, s, 2);
    ctx.fillRect(s / 2, 0, 2, 14);
    ctx.fillRect(10, 14, 2, 14);
    ctx.fillRect(s - 12, 14, 2, 14);
    // Bottom cliff shadow
    pxRect(ctx, 0, s - 8, s, 8, shadeHex(pal.wall, -45));
    if (themeKey === 'tundra') {
      pxRect(ctx, 0, 0, s, 7, '#eef7ff');
      pxRect(ctx, 4, 7, 12, 3, '#d7eafc');
    }
  } else if (tile === 7) {
    // Detailed 2.5D Fantasy Cottage / Guild Hall Roof & Timber Facade!
    const isBottomWall = (neighborsMask & 1) === 1;
    if (isBottomWall) {
      // Lower facade with timber beams, plastered stone wall & glowing warm window!
      pxRect(ctx, 0, 0, s, 14, pal.roof);
      pxRect(ctx, 0, 12, s, 3, shadeHex(pal.roof, -42));
      pxRect(ctx, 0, 15, s, s - 15, '#e8dec5');
      // Timber posts
      pxRect(ctx, 0, 15, 5, s - 15, '#6b472b');
      pxRect(ctx, s - 5, 15, 5, s - 15, '#6b472b');
      pxRect(ctx, 0, s - 6, s, 6, '#7a7268');
      // Glowing pixel window
      pxRect(ctx, 13, 20, 18, 14, '#4d331d');
      pxRect(ctx, 15, 22, 14, 10, '#ffd46e');
      pxRect(ctx, 21, 22, 2, 10, '#4d331d');
      pxRect(ctx, 15, 26, 14, 2, '#4d331d');
      pxRect(ctx, 16, 23, 4, 3, '#fff6cc');
    } else {
      // Layered scalloped terracotta / snow-dusted roof tiles
      pxRect(ctx, 0, 0, s, s, pal.roof);
      for (let y = 0; y < s; y += 8) {
        pxRect(ctx, 0, y, s, 2, pal.roofHi);
        pxRect(ctx, 0, y + 6, s, 2, shadeHex(pal.roof, -32));
        for (let x = (y % 16 === 0 ? 0 : 6); x < s; x += 12) {
          pxRect(ctx, x, y + 2, 2, 4, shadeHex(pal.roof, -24));
        }
      }
      if (themeKey === 'tundra') {
        pxRect(ctx, 2, 2, s - 4, 10, '#eef7ff');
        pxRect(ctx, 6, 12, 14, 4, '#d9ecfc');
        pxRect(ctx, 26, 10, 12, 5, '#d9ecfc');
      }
    }
  } else if (tile === 4) {
    // Rich Layered Pixel Pine / Cypress / Crystal / Obsidian Landmark
    ctx.fillStyle = 'rgba(15,20,30,0.28)';
    ctx.beginPath();
    ctx.ellipse(s * 0.5, s * 0.86, s * 0.36, s * 0.13, 0, 0, Math.PI * 2);
    ctx.fill();

    if (themeKey === 'cavern' || themeKey === 'abyss') {
      // Faceted glowing crystal spire
      const col = pal.tree;
      const hi = pal.treeHi;
      ctx.fillStyle = '#181426';
      ctx.beginPath();
      ctx.moveTo(s * 0.5, 2); ctx.lineTo(s * 0.84, s * 0.54); ctx.lineTo(s * 0.68, s * 0.88);
      ctx.lineTo(s * 0.32, s * 0.88); ctx.lineTo(s * 0.16, s * 0.54); ctx.closePath(); ctx.fill();
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.moveTo(s * 0.5, 5); ctx.lineTo(s * 0.78, s * 0.54); ctx.lineTo(s * 0.64, s * 0.84);
      ctx.lineTo(s * 0.36, s * 0.84); ctx.lineTo(s * 0.22, s * 0.54); ctx.closePath(); ctx.fill();
      ctx.fillStyle = hi;
      ctx.beginPath();
      ctx.moveTo(s * 0.5, 6); ctx.lineTo(s * 0.60, s * 0.50); ctx.lineTo(s * 0.44, s * 0.74); ctx.closePath(); ctx.fill();
    } else if (themeKey === 'volcano') {
      ctx.fillStyle = '#1a1215';
      ctx.beginPath(); ctx.moveTo(s * 0.5, 3); ctx.lineTo(s * 0.84, s * 0.86); ctx.lineTo(s * 0.16, s * 0.86); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#362426';
      ctx.beginPath(); ctx.moveTo(s * 0.5, 6); ctx.lineTo(s * 0.76, s * 0.82); ctx.lineTo(s * 0.24, s * 0.82); ctx.closePath(); ctx.fill();
      pxRect(ctx, s * 0.46, 14, 3, 10, '#ff6d2e');
      pxRect(ctx, s * 0.44, 24, 5, 6, '#ffd24d');
    } else if (themeKey === 'desert') {
      // Pixel Palm Tree
      pxRect(ctx, s * 0.44, s * 0.42, 6, s * 0.44, '#7d5530');
      pxRect(ctx, s * 0.46, s * 0.42, 2, s * 0.44, '#a67647');
      ctx.fillStyle = pal.tree;
      ctx.beginPath(); ctx.ellipse(s * 0.3, s * 0.38, 12, 5, -0.35, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.ellipse(s * 0.7, s * 0.38, 12, 5, 0.35, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.ellipse(s * 0.5, s * 0.28, 10, 6, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = pal.treeHi;
      ctx.beginPath(); ctx.ellipse(s * 0.48, s * 0.25, 6, 3, 0, 0, Math.PI * 2); ctx.fill();
    } else {
      // HD 2.5D Organic Layered Foliage Tree / Snow Pine (Zero Boxy Rectangles!)
      // Angled ground cast shadow
      ctx.fillStyle = 'rgba(12, 18, 30, 0.30)';
      ctx.beginPath();
      ctx.ellipse(s * 0.56, s * 0.85, s * 0.38, s * 0.14, -0.15, 0, Math.PI * 2);
      ctx.fill();
      // Textured bark trunk with root flare
      ctx.fillStyle = '#2b180c';
      ctx.beginPath();
      ctx.moveTo(s * 0.40, s * 0.60); ctx.lineTo(s * 0.60, s * 0.60);
      ctx.lineTo(s * 0.64, s * 0.87); ctx.lineTo(s * 0.36, s * 0.87); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#6b4226';
      ctx.fillRect(s * 0.43, s * 0.61, s * 0.14, s * 0.24);
      ctx.fillStyle = '#8c5a36';
      ctx.fillRect(s * 0.44, s * 0.61, s * 0.05, s * 0.23);

      // Multi-cluster organic canopy (dark outline -> deep shadow -> mid foliage -> sunlit leaf crown)
      const blobs = [
        [0.50, 0.52, 0.34], [0.30, 0.48, 0.22], [0.70, 0.48, 0.22],
        [0.50, 0.34, 0.28], [0.34, 0.32, 0.19], [0.66, 0.32, 0.19],
        [0.50, 0.20, 0.20]
      ];
      ctx.fillStyle = '#122419';
      for (const [bx, by, br] of blobs) {
        ctx.beginPath(); ctx.arc(s * bx, s * by, s * br + 1.8, 0, Math.PI * 2); ctx.fill();
      }
      ctx.fillStyle = shadeHex(pal.tree, -18);
      for (const [bx, by, br] of blobs) {
        ctx.beginPath(); ctx.arc(s * bx, s * by + 1, s * br, 0, Math.PI * 2); ctx.fill();
      }
      ctx.fillStyle = pal.tree;
      for (const [bx, by, br] of blobs) {
        ctx.beginPath(); ctx.arc(s * bx - 1, s * by - 1, s * br * 0.86, 0, Math.PI * 2); ctx.fill();
      }
      ctx.fillStyle = pal.treeHi;
      for (const [bx, by, br] of [[0.46, 0.17, 0.13], [0.34, 0.28, 0.11], [0.58, 0.28, 0.10], [0.44, 0.42, 0.12]]) {
        ctx.beginPath(); ctx.arc(s * bx, s * by, s * br, 0, Math.PI * 2); ctx.fill();
      }
      if (themeKey === 'tundra') {
        ctx.fillStyle = '#eef7ff';
        for (const [bx, by, br] of [[0.50, 0.16, 0.14], [0.34, 0.28, 0.11], [0.64, 0.29, 0.10], [0.48, 0.40, 0.12]]) {
          ctx.beginPath(); ctx.ellipse(s * bx, s * by, s * br * 1.15, s * br * 0.65, 0, 0, Math.PI * 2); ctx.fill();
        }
      }
    }
  } else if (tile === 9) {
    // Blooming Flower Patch / Glowing Rune Blossom
    const pts = [[10, 12], [28, 10], [18, 28], [32, 26], [10, 32]];
    for (let i = 0; i < pts.length; i++) {
      const [fx, fy] = pts[i];
      pxRect(ctx, fx - 1, fy + 2, 4, 4, '#2a6b2e');
      pxRect(ctx, fx - 2, fy, 6, 4, i % 2 === 0 ? pal.flower : '#ff7b89');
      pxRect(ctx, fx, fy + 1, 2, 2, '#fff9d6');
    }
  }

  tileCache.set(key, c);
  return c;
}

export function drawTile(ctx, tile, gx, gy, px, py, themeKey, time, grid = null) {
  const s = TILE_SIZE;
  if (tile === 3) {
    // Animated Shimmering Water / Lava / Void
    const pal = THEME_COLORS[themeKey] || THEME_COLORS.meadow;
    ctx.fillStyle = pal.water;
    ctx.fillRect(px, py, s, s);
    const wave = Math.sin(time * 0.0032 + gx * 0.85 + gy * 0.55) * 4;
    ctx.fillStyle = pal.waterHi;
    ctx.globalAlpha = themeKey === 'volcano' ? 0.65 : 0.42;
    ctx.fillRect(Math.round(px + 6 + wave), py + 10, 14, 3);
    ctx.fillRect(Math.round(px + 18 - wave), py + 28, 12, 3);
    ctx.globalAlpha = 1;
    // Shoreline edge where water touches land
    if (grid && gy > 0 && grid[gy - 1][gx] !== 3) {
      ctx.fillStyle = 'rgba(0,0,0,0.22)';
      ctx.fillRect(px, py, s, 4);
    }
    return;
  }

  const variant = ((gx * 7 + gy * 13) & 3);
  let mask = 0;
  if (tile === 7 && grid && (gy + 1 >= grid.length || grid[gy + 1][gx] !== 7)) {
    mask = 1; // southern facade with warm glowing window!
  }
  const img = getCachedTile(themeKey, tile, variant, mask);
  ctx.drawImage(img, px, py);
}

export function drawProp(ctx, prop, x, y, time) {
  ctx.save();
  ctx.translate(Math.round(x), Math.round(y));

  if (prop.kind === 'lamp') {
    ctx.fillStyle = 'rgba(0,0,0,0.28)';
    ctx.beginPath(); ctx.ellipse(0, 12, 9, 4, 0, 0, Math.PI * 2); ctx.fill();
    pxRect(ctx, -3, -18, 6, 30, '#2a3347');
    pxRect(ctx, -2, -16, 2, 26, '#5c6d8c');
    pxRect(ctx, -6, 8, 12, 5, '#c79b3c');
    // Lantern glass & warm glow
    const glow = 0.24 + Math.sin(time * 0.004 + x) * 0.06;
    const grad = ctx.createRadialGradient(0, -22, 2, 0, -22, 28);
    grad.addColorStop(0, `rgba(255,224,120,${glow + 0.2})`);
    grad.addColorStop(1, 'rgba(255,224,120,0)');
    ctx.fillStyle = grad;
    ctx.beginPath(); ctx.arc(0, -22, 28, 0, Math.PI * 2); ctx.fill();
    pxRect(ctx, -6, -28, 12, 10, '#1e2538');
    pxRect(ctx, -4, -26, 8, 6, '#ffe585');
    pxRect(ctx, -7, -30, 14, 3, '#d9ab48');
  } else if (prop.kind === 'banner') {
    pxRect(ctx, -2, -26, 4, 38, '#5e4326');
    pxRect(ctx, -10, -24, 20, 4, '#d9ab48');
    const sway = Math.sin(time * 0.004 + x) * 2;
    ctx.fillStyle = '#18326e';
    ctx.beginPath();
    ctx.moveTo(-8, -20); ctx.lineTo(8, -20); ctx.lineTo(8 + sway, 2); ctx.lineTo(sway, 8); ctx.lineTo(-8 + sway, 2);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = '#e5bc53'; ctx.lineWidth = 1.5; ctx.stroke();
    pxRect(ctx, -2 + sway * 0.5, -13, 4, 8, '#ffe27a');
  } else if (prop.kind === 'crates') {
    ctx.fillStyle = 'rgba(0,0,0,0.28)';
    ctx.beginPath(); ctx.ellipse(0, 11, 16, 6, 0, 0, Math.PI * 2); ctx.fill();
    // Wooden crate + festive ribbon parcel
    pxRect(ctx, -14, -4, 16, 15, '#59371d');
    pxRect(ctx, -12, -2, 12, 11, '#a66e3d');
    pxRect(ctx, -12, 2, 12, 2, '#59371d');
    pxRect(ctx, 0, -1, 13, 12, '#3c1e1e');
    pxRect(ctx, 2, 1, 9, 8, '#c9433c');
    pxRect(ctx, 5, 1, 3, 8, '#f5d469');
    pxRect(ctx, 2, 4, 9, 2, '#f5d469');
  } else if (prop.kind === 'snowman') {
    ctx.fillStyle = 'rgba(0,0,0,0.22)';
    ctx.beginPath(); ctx.ellipse(0, 12, 12, 5, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#1f2b3d';
    ctx.beginPath(); ctx.arc(0, 3, 11, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(0, -10, 8, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#f2f8ff';
    ctx.beginPath(); ctx.arc(0, 3, 9.5, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(0, -10, 6.8, 0, Math.PI * 2); ctx.fill();
    pxRect(ctx, -7, -4, 14, 3, '#d93d3d'); // red scarf
    pxRect(ctx, 3, -4, 3, 7, '#d93d3d');
    pxRect(ctx, -3, -12, 2, 2, '#1a1a24');
    pxRect(ctx, 2, -12, 2, 2, '#1a1a24');
    pxRect(ctx, 0, -10, 5, 2, '#ff8024'); // carrot nose
  } else if (prop.kind === 'sign') {
    pxRect(ctx, -2, -8, 4, 20, '#5c3c22');
    pxRect(ctx, -14, -18, 28, 12, '#4a2e18');
    pxRect(ctx, -12, -16, 24, 8, '#a67647');
    if (prop.label) {
      ctx.font = 'bold 9px "Plus Jakarta Sans", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = '#fff3c4';
      ctx.strokeStyle = 'rgba(0,0,0,0.85)';
      ctx.lineWidth = 2.5;
      ctx.strokeText(prop.label, 0, -23);
      ctx.fillText(prop.label, 0, -23);
    }
  }
  ctx.restore();
}

// ============================================================================
// HD 32-BIT PIXEL-ART RAGNAROK CHIBI HERO, MERCENARY & AUTO-LOOT PET
// ============================================================================
export function drawHero(ctx, x, y, size, classId, opts = {}) {
  const cls = CLASSES[classId] || CLASSES.swordsman;
  const p = opts.palette || cls.palette;
  const facing = opts.facing ?? 1;
  const walk = opts.walkPhase || 0;
  const attackAnim = opts.attackAnim || 0; // 0..1
  const sitting = !!opts.sitting;
  const hurt = opts.hurtFlash || 0;
  const time = opts.time || 0;
  const s = size * 1.12; // Slightly larger heroic presence

  ctx.save();
  ctx.translate(Math.round(x), Math.round(y));

  // Soft 2.5D contact shadow
  ctx.fillStyle = 'rgba(10, 16, 30, 0.36)';
  ctx.beginPath();
  ctx.ellipse(0, s * 0.39, s * 0.34, s * 0.12, 0, 0, Math.PI * 2);
  ctx.fill();

  // Active Buff Aura Rings
  if (opts.hasShield) {
    ctx.strokeStyle = 'rgba(102,217,255,0.85)';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.arc(0, -s * 0.06, s * 0.54 + Math.sin(time * 0.008) * 2, 0, Math.PI * 2);
    ctx.stroke();
  }
  if (opts.hasAtkBuff) {
    ctx.strokeStyle = 'rgba(255,178,66,0.75)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(0, s * 0.36, s * 0.44, s * 0.16, 0, 0, Math.PI * 2);
    ctx.stroke();
  }
  if (sitting) {
    const pulse = (Math.sin(time * 0.006) + 1) * 0.5;
    ctx.strokeStyle = `rgba(110,235,160,${0.35 + pulse * 0.4})`;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(0, s * 0.37, s * 0.40, s * 0.14, 0, 0, Math.PI * 2);
    ctx.stroke();
  }

  ctx.scale(facing, 1);

  const bob = sitting ? s * 0.12 : Math.abs(Math.sin(walk)) * -s * 0.08;
  const legSwing = sitting ? 0 : Math.sin(walk) * s * 0.11;
  const capeSway = Math.sin(time * 0.005 + walk) * s * 0.04;
  const outline = '#1a1226';
  const cloakFill = hurt > 0 ? '#ffffff' : p.cloak;
  const armorFill = hurt > 0 ? '#ffffff' : p.armor;
  const skinFill = hurt > 0 ? '#ffffff' : p.skin;

  // 1. Flowing Layered Cape (behind body)
  ctx.fillStyle = outline;
  ctx.beginPath();
  ctx.moveTo(-s * 0.22, -s * 0.08 + bob);
  ctx.quadraticCurveTo(-s * 0.36 + capeSway, s * 0.14 + bob, -s * 0.38 + capeSway, s * 0.33 + bob);
  ctx.lineTo(s * 0.14 + capeSway * 0.4, s * 0.31 + bob);
  ctx.lineTo(s * 0.18, -s * 0.08 + bob);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = cloakFill;
  ctx.beginPath();
  ctx.moveTo(-s * 0.19, -s * 0.06 + bob);
  ctx.quadraticCurveTo(-s * 0.31 + capeSway, s * 0.13 + bob, -s * 0.33 + capeSway, s * 0.29 + bob);
  ctx.lineTo(s * 0.11 + capeSway * 0.4, s * 0.28 + bob);
  ctx.lineTo(s * 0.15, -s * 0.06 + bob);
  ctx.closePath();
  ctx.fill();

  // Cape inner shadow fold
  ctx.fillStyle = shadeHex(p.cloak, -28);
  ctx.beginPath();
  ctx.moveTo(-s * 0.18, s * 0.06 + bob);
  ctx.lineTo(-s * 0.28 + capeSway, s * 0.28 + bob);
  ctx.lineTo(-s * 0.08 + capeSway * 0.5, s * 0.28 + bob);
  ctx.closePath();
  ctx.fill();

  // 2. Articulated Boots with Cuffs
  if (sitting) {
    pxRect(ctx, -s * 0.16, s * 0.21 + bob, s * 0.28, s * 0.13, outline);
    pxRect(ctx, -s * 0.13, s * 0.23 + bob, s * 0.22, s * 0.09, '#5e412c');
    pxRect(ctx, s * 0.02, s * 0.24 + bob, s * 0.16, s * 0.08, '#7a563b');
  } else {
    const lFootX = -s * 0.16 - legSwing * 0.36;
    const rFootX = s * 0.03 + legSwing * 0.36;
    // Left boot
    pxRect(ctx, lFootX, s * 0.18, s * 0.14, s * 0.20, outline);
    pxRect(ctx, lFootX + 1.5, s * 0.20, s * 0.10, s * 0.15, '#593d28');
    pxRect(ctx, lFootX + 1.5, s * 0.19, s * 0.10, s * 0.04, p.trim);
    // Right boot
    pxRect(ctx, rFootX, s * 0.18, s * 0.14, s * 0.20, outline);
    pxRect(ctx, rFootX + 1.5, s * 0.20, s * 0.10, s * 0.15, '#735036');
    pxRect(ctx, rFootX + 1.5, s * 0.19, s * 0.10, s * 0.04, p.trim);
  }

  // 3. Sculpted Armored Torso / Tunic + Pauldrons
  ctx.fillStyle = outline;
  ctx.beginPath();
  ctx.roundRect(-s * 0.23, -s * 0.13 + bob, s * 0.46, s * 0.35, 5);
  ctx.fill();

  ctx.fillStyle = armorFill;
  ctx.beginPath();
  ctx.roundRect(-s * 0.195, -s * 0.10 + bob, s * 0.39, s * 0.29, 4);
  ctx.fill();

  // Torso highlight & shadow shading
  ctx.fillStyle = shadeHex(p.armor, 26);
  ctx.fillRect(-s * 0.16, -s * 0.08 + bob, s * 0.14, s * 0.14);
  ctx.fillStyle = shadeHex(p.armor, -26);
  ctx.fillRect(s * 0.06, -s * 0.08 + bob, s * 0.12, s * 0.25);

  // Ornate belt & gold buckle
  pxRect(ctx, -s * 0.20, s * 0.09 + bob, s * 0.40, s * 0.055, '#3b2416');
  pxRect(ctx, -s * 0.055, s * 0.08 + bob, s * 0.11, s * 0.075, p.trim);
  pxRect(ctx, -s * 0.025, s * 0.095 + bob, s * 0.05, s * 0.045, '#fff5cc');

  // Shoulder Pauldrons
  ctx.fillStyle = outline;
  ctx.beginPath(); ctx.ellipse(-s * 0.21, -s * 0.06 + bob, s * 0.10, s * 0.085, -0.2, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.ellipse(s * 0.21, -s * 0.06 + bob, s * 0.10, s * 0.085, 0.2, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = p.trim;
  ctx.beginPath(); ctx.ellipse(-s * 0.21, -s * 0.065 + bob, s * 0.075, s * 0.06, -0.2, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.ellipse(s * 0.21, -s * 0.065 + bob, s * 0.075, s * 0.06, 0.2, 0, Math.PI * 2); ctx.fill();

  // 4. HD Chibi Anime Head (rounded jaw, soft shading, expressive eyes!)
  const hy = -s * 0.31 + bob;
  ctx.fillStyle = outline;
  ctx.beginPath(); ctx.ellipse(0, hy, s * 0.275, s * 0.255, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = skinFill;
  ctx.beginPath(); ctx.ellipse(0, hy, s * 0.24, s * 0.22, 0, 0, Math.PI * 2); ctx.fill();
  // Soft chin/cheek shading
  ctx.fillStyle = shadeHex(p.skin, -16);
  ctx.beginPath(); ctx.arc(0, hy + s * 0.02, s * 0.22, Math.PI * 0.15, Math.PI * 0.85); ctx.fill();
  ctx.fillStyle = skinFill;
  ctx.beginPath(); ctx.ellipse(0, hy - s * 0.01, s * 0.22, s * 0.19, 0, 0, Math.PI * 2); ctx.fill();

  // Large Expressive Anime Eyes (iris + pupil + dual catchlights + lash)
  const eyeColor = classId === 'mage' ? '#38bdf8' : classId === 'ranger' ? '#22c55e' : classId === 'assassin' ? '#c084fc' : classId === 'cleric' ? '#f59e0b' : '#2563eb';
  for (const ex of [s * 0.015, s * 0.125]) {
    pxRect(ctx, ex - 1, hy - s * 0.055, s * 0.075, s * 0.022, '#1a1226'); // upper lash
    pxRect(ctx, ex, hy - s * 0.04, s * 0.065, s * 0.095, '#1a1226');
    pxRect(ctx, ex + 1, hy - s * 0.01, s * 0.048, s * 0.055, eyeColor);
    pxRect(ctx, ex + 1.5, hy - s * 0.032, s * 0.028, s * 0.032, '#ffffff'); // primary sparkle
    pxRect(ctx, ex + 3.5, hy + s * 0.02, s * 0.018, s * 0.018, '#ffffff'); // lower sparkle
  }
  // Rosy chibi blush
  ctx.fillStyle = 'rgba(244, 114, 130, 0.45)';
  ctx.beginPath(); ctx.ellipse(-s * 0.01, hy + s * 0.075, s * 0.035, s * 0.018, 0, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.ellipse(s * 0.19, hy + s * 0.075, s * 0.035, s * 0.018, 0, 0, Math.PI * 2); ctx.fill();

  // 5. Layered Shaded Anime Hair (back locks, crown, highlight sheen, bangs)
  ctx.fillStyle = outline;
  ctx.beginPath(); ctx.ellipse(-s * 0.02, hy - s * 0.06, s * 0.285, s * 0.24, 0, Math.PI * 0.88, Math.PI * 2.12); ctx.fill();
  ctx.fillStyle = p.hair;
  ctx.beginPath(); ctx.ellipse(-s * 0.02, hy - s * 0.06, s * 0.255, s * 0.21, 0, Math.PI * 0.90, Math.PI * 2.10); ctx.fill();
  // Hair specular sheen arc
  ctx.fillStyle = shadeHex(p.hair, 36);
  ctx.beginPath(); ctx.ellipse(-s * 0.02, hy - s * 0.15, s * 0.16, s * 0.055, -0.1, 0, Math.PI * 2); ctx.fill();
  // Side-locks & spiky bangs
  ctx.fillStyle = p.hair;
  ctx.beginPath();
  ctx.moveTo(-s * 0.26, hy - s * 0.08); ctx.lineTo(-s * 0.24, hy + s * 0.12); ctx.lineTo(-s * 0.14, hy + s * 0.04); ctx.closePath(); ctx.fill();
  ctx.beginPath();
  ctx.moveTo(-s * 0.14, hy - s * 0.16); ctx.lineTo(-s * 0.07, hy - s * 0.02); ctx.lineTo(0, hy - s * 0.14);
  ctx.lineTo(s * 0.07, hy - s * 0.01); ctx.lineTo(s * 0.14, hy - s * 0.14); ctx.lineTo(s * 0.21, hy - s * 0.03);
  ctx.lineTo(s * 0.24, hy - s * 0.15); ctx.closePath(); ctx.fill();

  // 6. Iconic Class Headgear (HD shaded)
  if (classId === 'swordsman') {
    // Winged Valkyrie / Knight Crest
    ctx.fillStyle = outline;
    ctx.beginPath(); ctx.moveTo(-s * 0.24, hy - s * 0.14); ctx.lineTo(0, hy - s * 0.39); ctx.lineTo(s * 0.24, hy - s * 0.14); ctx.closePath(); ctx.fill();
    ctx.fillStyle = p.trim;
    ctx.beginPath(); ctx.moveTo(-s * 0.20, hy - s * 0.15); ctx.lineTo(0, hy - s * 0.35); ctx.lineTo(s * 0.20, hy - s * 0.15); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#ef4444';
    ctx.beginPath(); ctx.ellipse(0, hy - s * 0.40, s * 0.055, s * 0.09, 0, 0, Math.PI * 2); ctx.fill();
  } else if (classId === 'mage') {
    ctx.fillStyle = outline;
    ctx.beginPath(); ctx.moveTo(-s * 0.38, hy - s * 0.12); ctx.lineTo(s * 0.38, hy - s * 0.12); ctx.lineTo(-s * 0.06, hy - s * 0.58); ctx.closePath(); ctx.fill();
    ctx.fillStyle = p.cloak;
    ctx.beginPath(); ctx.moveTo(-s * 0.33, hy - s * 0.13); ctx.lineTo(s * 0.33, hy - s * 0.13); ctx.lineTo(-s * 0.05, hy - s * 0.52); ctx.closePath(); ctx.fill();
    pxRect(ctx, -s * 0.25, hy - s * 0.19, s * 0.50, s * 0.06, p.trim);
  } else if (classId === 'ranger') {
    ctx.fillStyle = outline;
    ctx.beginPath(); ctx.arc(0, hy - s * 0.12, s * 0.26, Math.PI, 0); ctx.fill();
    ctx.fillStyle = p.cloak;
    ctx.beginPath(); ctx.arc(0, hy - s * 0.12, s * 0.23, Math.PI, 0); ctx.fill();
    pxRect(ctx, -s * 0.27, hy - s * 0.16, s * 0.54, s * 0.06, p.trim);
    ctx.fillStyle = '#fde047';
    ctx.beginPath(); ctx.moveTo(-s * 0.18, hy - s * 0.19); ctx.lineTo(-s * 0.36, hy - s * 0.44); ctx.lineTo(-s * 0.08, hy - s * 0.25); ctx.closePath(); ctx.fill();
  } else if (classId === 'assassin') {
    pxRect(ctx, -s * 0.25, hy - s * 0.17, s * 0.50, s * 0.075, p.trim);
    pxRect(ctx, -s * 0.04, hy + s * 0.06, s * 0.26, s * 0.11, '#261e38');
  } else if (classId === 'cleric') {
    ctx.strokeStyle = '#fef08a'; ctx.lineWidth = 2.6;
    ctx.beginPath(); ctx.ellipse(0, hy - s * 0.36, s * 0.21, s * 0.06, 0, 0, Math.PI * 2); ctx.stroke();
    pxRect(ctx, -s * 0.20, hy - s * 0.19, s * 0.40, s * 0.06, p.trim);
  } else if (classId === 'spellblade') {
    pxRect(ctx, -s * 0.24, hy - s * 0.17, s * 0.48, s * 0.065, p.trim);
    ctx.fillStyle = '#7dd3fc';
    ctx.beginPath(); ctx.moveTo(0, hy - s * 0.26); ctx.lineTo(s * 0.06, hy - s * 0.17); ctx.lineTo(0, hy - s * 0.09); ctx.lineTo(-s * 0.06, hy - s * 0.17); ctx.closePath(); ctx.fill();
  }

  // 7. Gleaming Weapon with Swing Arc
  const swingRad = attackAnim > 0 ? Math.sin(attackAnim * Math.PI) * 1.4 : 0;
  ctx.save();
  ctx.translate(s * 0.22, s * 0.03 + bob);
  ctx.rotate(-0.42 + swingRad);
  drawHeroWeapon(ctx, cls.weaponType, s, p.trim);
  ctx.restore();

  ctx.restore();
}

function drawHeroWeapon(ctx, weaponType, size, trim) {
  if (weaponType === 'sword' || weaponType === 'runeblade') {
    const bladeCol = weaponType === 'runeblade' ? '#7dd3fc' : '#e2e8f0';
    const bladeHi = weaponType === 'runeblade' ? '#e0f2fe' : '#ffffff';
    ctx.fillStyle = '#1a1226';
    ctx.beginPath();
    ctx.moveTo(-4, 0); ctx.lineTo(-4, -size * 0.44); ctx.lineTo(0, -size * 0.54); ctx.lineTo(4, -size * 0.44); ctx.lineTo(4, 0);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = bladeCol;
    ctx.beginPath();
    ctx.moveTo(-2.5, -1); ctx.lineTo(-2.5, -size * 0.43); ctx.lineTo(0, -size * 0.50); ctx.lineTo(2.5, -size * 0.43); ctx.lineTo(2.5, -1);
    ctx.closePath(); ctx.fill();
    pxRect(ctx, -1.5, -size * 0.44, 1.5, size * 0.40, bladeHi);
    pxRect(ctx, -7, -4, 14, 5, '#1a1226');
    pxRect(ctx, -6, -3, 12, 3, trim);
    pxRect(ctx, -2, 1, 4, 8, '#5c3a21');
    ctx.fillStyle = trim; ctx.beginPath(); ctx.arc(0, 10, 3, 0, Math.PI * 2); ctx.fill();
  } else if (weaponType === 'staff') {
    pxRect(ctx, -2.5, -size * 0.46, 5, size * 0.62, '#1a1226');
    pxRect(ctx, -1.5, -size * 0.45, 3, size * 0.60, '#7c5330');
    ctx.fillStyle = 'rgba(125,211,252,0.35)';
    ctx.beginPath(); ctx.arc(0, -size * 0.50, size * 0.16, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#1a1226';
    ctx.beginPath(); ctx.arc(0, -size * 0.50, size * 0.115, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#38bdf8';
    ctx.beginPath(); ctx.arc(0, -size * 0.50, size * 0.088, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath(); ctx.arc(-2, -size * 0.52, size * 0.03, 0, Math.PI * 2); ctx.fill();
  } else if (weaponType === 'bow') {
    ctx.strokeStyle = '#1a1226'; ctx.lineWidth = 5.5;
    ctx.beginPath(); ctx.arc(-4, -size * 0.08, size * 0.27, -Math.PI * 0.46, Math.PI * 0.46); ctx.stroke();
    ctx.strokeStyle = '#a1622a'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(-4, -size * 0.08, size * 0.27, -Math.PI * 0.46, Math.PI * 0.46); ctx.stroke();
    ctx.strokeStyle = '#f8fafc'; ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.moveTo(-2, -size * 0.34); ctx.lineTo(-2, size * 0.18); ctx.stroke();
  } else if (weaponType === 'dagger') {
    ctx.fillStyle = '#1a1226';
    ctx.beginPath(); ctx.moveTo(-3, 0); ctx.lineTo(-3, -size * 0.26); ctx.lineTo(0, -size * 0.34); ctx.lineTo(3, -size * 0.26); ctx.lineTo(3, 0); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#f3e8ff';
    ctx.beginPath(); ctx.moveTo(-1.5, -1); ctx.lineTo(-1.5, -size * 0.25); ctx.lineTo(0, -size * 0.31); ctx.lineTo(1.5, -size * 0.25); ctx.lineTo(1.5, -1); ctx.closePath(); ctx.fill();
    pxRect(ctx, -5, -2, 10, 4, trim);
  } else if (weaponType === 'mace') {
    pxRect(ctx, -2, -size * 0.38, 4, size * 0.46, '#7a5a38');
    ctx.fillStyle = '#1a1226'; ctx.beginPath(); ctx.arc(0, -size * 0.40, size * 0.125, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#fde047'; ctx.beginPath(); ctx.arc(0, -size * 0.40, size * 0.095, 0, Math.PI * 2); ctx.fill();
    pxRect(ctx, -6, -size * 0.42, 12, 3, '#fffbeb');
    pxRect(ctx, -1.5, -size * 0.47, 3, 13, '#fffbeb');
  }
}

export function renderHeroPortraitUrl(classId, paletteOverride = null, size = 64) {
  const key = `${classId}_${paletteOverride ? paletteOverride.cloak : 'def'}_${size}`;
  if (portraitCache.has(key)) return portraitCache.get(key);
  const c = makeOffscreen(size, size);
  const ctx = c.getContext('2d');
  // Royal navy medallion backdrop
  const g = ctx.createRadialGradient(size * 0.5, size * 0.35, 4, size * 0.5, size * 0.5, size * 0.55);
  g.addColorStop(0, '#2c4a82');
  g.addColorStop(1, '#101d3b');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  drawHero(ctx, size * 0.5, size * 0.72, size * 0.85, classId, { palette: paletteOverride, facing: 1 });
  const url = c.toDataURL();
  portraitCache.set(key, url);
  return url;
}

export function drawPet(ctx, x, y, time, carryingLoot = false) {
  const bounce = Math.abs(Math.sin(time * 0.008)) * 5;
  ctx.save();
  ctx.translate(Math.round(x), Math.round(y));
  ctx.fillStyle = 'rgba(0,0,0,0.28)';
  ctx.beginPath(); ctx.ellipse(0, 8, 10, 4, 0, 0, Math.PI * 2); ctx.fill();
  // Cute Pink Poring-inspired Loot Sprite!
  ctx.fillStyle = '#3d1529';
  ctx.beginPath(); ctx.ellipse(0, -bounce, 11, 9, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = carryingLoot ? '#ffd666' : '#ff8fb8';
  ctx.beginPath(); ctx.ellipse(0, -bounce, 9.5, 7.5, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.55)';
  ctx.beginPath(); ctx.ellipse(-3, -3 - bounce, 3, 2, -0.4, 0, Math.PI * 2); ctx.fill();
  pxRect(ctx, -4, -1 - bounce, 2, 2, '#1f1018');
  pxRect(ctx, 2, -1 - bounce, 2, 2, '#1f1018');
  ctx.restore();
}

export function drawNpc(ctx, x, y, size, npc, time) {
  const bob = Math.sin(time * 0.003 + x) * 1.5;
  ctx.save();
  ctx.translate(Math.round(x), Math.round(y));

  ctx.fillStyle = 'rgba(0,0,0,0.34)';
  ctx.beginPath(); ctx.ellipse(0, size * 0.36, size * 0.33, size * 0.13, 0, 0, Math.PI * 2); ctx.fill();

  // Outlined pixel body
  pxRect(ctx, -size * 0.24, -size * 0.10 + bob, size * 0.48, size * 0.44, '#181321');
  pxRect(ctx, -size * 0.20, -size * 0.07 + bob, size * 0.40, size * 0.38, npc.color || '#6a8cd4');
  pxRect(ctx, -size * 0.20, size * 0.12 + bob, size * 0.40, size * 0.06, '#e8bc52');

  // Chibi Head
  ctx.fillStyle = '#181321';
  ctx.beginPath(); ctx.arc(0, -size * 0.26 + bob, size * 0.23, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#f5d4b0';
  ctx.beginPath(); ctx.arc(0, -size * 0.26 + bob, size * 0.195, 0, Math.PI * 2); ctx.fill();
  pxRect(ctx, -size * 0.08, -size * 0.28 + bob, 3, 4, '#1b1424');
  pxRect(ctx, size * 0.05, -size * 0.28 + bob, 3, 4, '#1b1424');

  // Floating golden NPC badge icon
  const iconY = -size * 0.72 + Math.sin(time * 0.005 + x) * 3;
  ctx.fillStyle = '#15254d';
  ctx.strokeStyle = '#e8bd55';
  ctx.lineWidth = 2;
  ctx.beginPath(); ctx.arc(0, iconY, 12, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  ctx.font = '13px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(npc.icon || '💬', 0, iconY + 1);
  ctx.restore();
}

// ============================================================================
// 108 UNIQUE OUTLINED PIXEL MONSTERS
// ============================================================================
export function drawMonster(ctx, x, y, size, monster, opts = {}) {
  if (!monster) return;
  const time = opts.time || 0;
  const facing = opts.facing ?? 1;
  const hurt = opts.hurtFlash || 0;
  const isBoss = monster.tier === 'boss';
  const isMini = monster.tier === 'miniboss';
  const isElite = monster.tier === 'elite';
  const sc = isBoss ? 1.38 : isMini ? 1.22 : isElite ? 1.12 : 1.0;
  const s = size * sc;
  const bob = Math.sin(time * 0.005 + (monster.num || 1)) * (monster.shape === 'wisp' || monster.shape === 'bat' || monster.shape === 'angel' ? 4.5 : 2.2);
  const [c1, c2, c3, eye] = monster.colors || ['#6ec968', '#337a36', '#c2f7bd', '#1a1a1a'];

  ctx.save();
  ctx.translate(Math.round(x), Math.round(y));

  // Shadow
  ctx.fillStyle = 'rgba(10,14,24,0.40)';
  ctx.beginPath(); ctx.ellipse(0, s * 0.36, s * 0.36, s * 0.13, 0, 0, Math.PI * 2); ctx.fill();

  // Boss / Elite Aura Ring
  if (isBoss || isMini || monster.feature === 'aura' || monster.feature === 'halo') {
    ctx.strokeStyle = isBoss ? 'rgba(255,212,77,0.85)' : isMini ? 'rgba(255,130,66,0.75)' : `${c3}88`;
    ctx.lineWidth = isBoss ? 3 : 2;
    ctx.beginPath();
    ctx.ellipse(0, s * 0.35, s * 0.48 + Math.sin(time * 0.006) * 2, s * 0.17, 0, 0, Math.PI * 2);
    ctx.stroke();
  }

  ctx.scale(facing, 1);

  const primary = hurt > 0 ? '#ffffff' : c1;
  const secondary = hurt > 0 ? '#fff0d0' : c2;
  const accent = hurt > 0 ? '#ffffff' : c3;

  // Helper for crisp dark outline on monster shapes
  ctx.strokeStyle = '#181220';
  ctx.lineWidth = 2.5;

  const sh = monster.shape || 'slime';

  // Wings behind body
  if (monster.feature === 'wings' || sh === 'bat' || sh === 'dragon' || sh === 'drake' || sh === 'angel') {
    const flap = Math.sin(time * 0.012 + monster.num) * 0.25;
    ctx.fillStyle = sh === 'angel' ? accent : secondary;
    ctx.save(); ctx.rotate(-0.2 + flap);
    ctx.beginPath(); ctx.moveTo(-s * 0.1, -s * 0.1 + bob); ctx.lineTo(-s * 0.56, -s * 0.34 + bob); ctx.lineTo(-s * 0.42, s * 0.08 + bob); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.restore();
    ctx.save(); ctx.rotate(0.2 - flap);
    ctx.beginPath(); ctx.moveTo(s * 0.1, -s * 0.1 + bob); ctx.lineTo(s * 0.56, -s * 0.34 + bob); ctx.lineTo(s * 0.42, s * 0.08 + bob); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.restore();
  }

  if (sh === 'slime') {
    ctx.fillStyle = primary;
    ctx.beginPath();
    ctx.moveTo(-s * 0.36, s * 0.26 + bob);
    ctx.quadraticCurveTo(-s * 0.40, -s * 0.30 + bob, 0, -s * 0.32 + bob);
    ctx.quadraticCurveTo(s * 0.40, -s * 0.30 + bob, s * 0.36, s * 0.26 + bob);
    ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.fillStyle = accent;
    ctx.beginPath(); ctx.ellipse(-s * 0.12, -s * 0.12 + bob, s * 0.11, s * 0.06, -0.4, 0, Math.PI * 2); ctx.fill();
  } else if (sh === 'spider' || sh === 'crab' || sh === 'insect') {
    // Legs
    ctx.strokeStyle = '#181220'; ctx.lineWidth = 3.5;
    for (let i = -1; i <= 1; i++) {
      ctx.beginPath(); ctx.moveTo(-s * 0.16, i * 6 + bob); ctx.lineTo(-s * 0.44, i * 10 + 10 + bob); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(s * 0.16, i * 6 + bob); ctx.lineTo(s * 0.44, i * 10 + 10 + bob); ctx.stroke();
    }
    ctx.lineWidth = 2.2;
    ctx.fillStyle = primary;
    ctx.beginPath(); ctx.ellipse(0, bob, s * 0.30, s * 0.24, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.fillStyle = secondary;
    ctx.beginPath(); ctx.arc(0, -s * 0.16 + bob, s * 0.15, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  } else if (sh === 'wolf' || sh === 'beast') {
    ctx.fillStyle = primary;
    ctx.beginPath(); ctx.roundRect(-s * 0.32, -s * 0.10 + bob, s * 0.64, s * 0.34, 8); ctx.fill(); ctx.stroke();
    ctx.fillStyle = secondary;
    ctx.beginPath(); ctx.arc(s * 0.22, -s * 0.16 + bob, s * 0.19, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    // Pointed ears
    ctx.fillStyle = primary;
    ctx.beginPath(); ctx.moveTo(s * 0.12, -s * 0.30 + bob); ctx.lineTo(s * 0.18, -s * 0.46 + bob); ctx.lineTo(s * 0.26, -s * 0.30 + bob); ctx.closePath(); ctx.fill(); ctx.stroke();
  } else if (sh === 'golem') {
    ctx.fillStyle = primary;
    ctx.beginPath(); ctx.roundRect(-s * 0.34, -s * 0.26 + bob, s * 0.68, s * 0.56, 6); ctx.fill(); ctx.stroke();
    ctx.fillStyle = secondary;
    ctx.fillRect(-s * 0.24, -s * 0.14 + bob, s * 0.48, s * 0.20);
    ctx.fillStyle = accent;
    ctx.beginPath(); ctx.arc(0, 2 + bob, s * 0.10, 0, Math.PI * 2); ctx.fill();
  } else if (sh === 'dragon' || sh === 'drake' || sh === 'worm') {
    ctx.fillStyle = primary;
    ctx.beginPath(); ctx.ellipse(0, 4 + bob, s * 0.34, s * 0.26, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.fillStyle = secondary;
    ctx.beginPath(); ctx.ellipse(s * 0.18, -s * 0.20 + bob, s * 0.22, s * 0.17, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.fillStyle = accent;
    ctx.beginPath(); ctx.moveTo(s * 0.08, -s * 0.32 + bob); ctx.lineTo(s * 0.0, -s * 0.48 + bob); ctx.lineTo(s * 0.18, -s * 0.34 + bob); ctx.closePath(); ctx.fill(); ctx.stroke();
  } else if (sh === 'wisp') {
    const grad = ctx.createRadialGradient(0, -4 + bob, 2, 0, -4 + bob, s * 0.38);
    grad.addColorStop(0, '#ffffff');
    grad.addColorStop(0.45, primary);
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = grad;
    ctx.beginPath(); ctx.arc(0, -4 + bob, s * 0.38, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = primary;
    ctx.beginPath(); ctx.arc(0, -4 + bob, s * 0.22, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  } else if (sh === 'plant') {
    ctx.fillStyle = secondary;
    ctx.beginPath(); ctx.roundRect(-s * 0.18, -s * 0.04 + bob, s * 0.36, s * 0.34, 6); ctx.fill(); ctx.stroke();
    ctx.fillStyle = primary;
    ctx.beginPath(); ctx.ellipse(0, -s * 0.16 + bob, s * 0.36, s * 0.20, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.fillStyle = accent;
    ctx.beginPath(); ctx.arc(-s * 0.14, -s * 0.18 + bob, 4, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(s * 0.14, -s * 0.14 + bob, 4, 0, Math.PI * 2); ctx.fill();
  } else if (sh === 'mimic') {
    ctx.fillStyle = primary;
    ctx.beginPath(); ctx.roundRect(-s * 0.30, -s * 0.20 + bob, s * 0.60, s * 0.44, 5); ctx.fill(); ctx.stroke();
    pxRect(ctx, -s * 0.30, -s * 0.02 + bob, s * 0.60, 6, '#1a0a10');
    pxRect(ctx, -s * 0.07, -s * 0.06 + bob, s * 0.14, s * 0.12, accent);
  } else {
    // Humanoid: goblin, human, undead, mage, knight, demon, angel
    ctx.fillStyle = secondary;
    ctx.beginPath(); ctx.roundRect(-s * 0.23, -s * 0.06 + bob, s * 0.46, s * 0.36, 7); ctx.fill(); ctx.stroke();
    ctx.fillStyle = primary;
    ctx.beginPath(); ctx.arc(0, -s * 0.22 + bob, s * 0.21, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    if (monster.feature === 'horns' || sh === 'demon') {
      ctx.fillStyle = accent;
      ctx.beginPath(); ctx.moveTo(-s * 0.14, -s * 0.34 + bob); ctx.lineTo(-s * 0.26, -s * 0.52 + bob); ctx.lineTo(-s * 0.05, -s * 0.38 + bob); ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(s * 0.14, -s * 0.34 + bob); ctx.lineTo(s * 0.26, -s * 0.52 + bob); ctx.lineTo(s * 0.05, -s * 0.38 + bob); ctx.closePath(); ctx.fill(); ctx.stroke();
    }
    if (monster.feature === 'blade') {
      pxRect(ctx, s * 0.24, -s * 0.32 + bob, 4, s * 0.40, '#e6eef7');
      pxRect(ctx, s * 0.20, s * 0.04 + bob, 12, 4, accent);
    } else if (monster.feature === 'staff') {
      pxRect(ctx, s * 0.24, -s * 0.36 + bob, 4, s * 0.52, '#6b4728');
      ctx.fillStyle = accent;
      ctx.beginPath(); ctx.arc(s * 0.26, -s * 0.38 + bob, 5, 0, Math.PI * 2); ctx.fill();
    }
  }

  // Boss Crown
  if (isBoss || monster.feature === 'crown') {
    ctx.fillStyle = '#ffd54f';
    ctx.beginPath();
    ctx.moveTo(-s * 0.18, -s * 0.38 + bob);
    ctx.lineTo(-s * 0.22, -s * 0.56 + bob);
    ctx.lineTo(-s * 0.08, -s * 0.45 + bob);
    ctx.lineTo(0, -s * 0.60 + bob);
    ctx.lineTo(s * 0.08, -s * 0.45 + bob);
    ctx.lineTo(s * 0.22, -s * 0.56 + bob);
    ctx.lineTo(s * 0.18, -s * 0.38 + bob);
    ctx.closePath(); ctx.fill(); ctx.stroke();
  }

  // Glowing Eyes
  const eyeY = sh === 'slime' ? -s * 0.06 + bob : (sh === 'wolf' || sh === 'beast' || sh === 'dragon' || sh === 'drake') ? -s * 0.18 + bob : -s * 0.22 + bob;
  const eyeOffX = (sh === 'wolf' || sh === 'beast' || sh === 'dragon' || sh === 'drake') ? s * 0.18 : 0;
  ctx.fillStyle = eye;
  ctx.fillRect(eyeOffX - s * 0.09, eyeY, 4, 4);
  ctx.fillRect(eyeOffX + s * 0.05, eyeY, 4, 4);

  // Frozen crystal overlay
  if (opts.frozen) {
    ctx.fillStyle = 'rgba(110,220,255,0.45)';
    ctx.strokeStyle = '#d4f7ff';
    ctx.lineWidth = 2;
    ctx.fillRect(-s * 0.34, -s * 0.36, s * 0.68, s * 0.72);
    ctx.strokeRect(-s * 0.34, -s * 0.36, s * 0.68, s * 0.72);
  }

  ctx.restore();
}

export function drawAggroBubble(ctx, x, y, time) {
  const pulse = Math.sin(time * 0.014) * 2;
  ctx.save();
  ctx.translate(Math.round(x), Math.round(y + pulse));
  // Iconic white speech bubble with red anger mark (like Screenshot 1!)
  ctx.fillStyle = '#ffffff';
  ctx.strokeStyle = '#1f2942';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(-12, -12, 24, 20, 7);
  ctx.fill(); ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(-3, 8); ctx.lineTo(0, 13); ctx.lineTo(4, 8); ctx.closePath(); ctx.fill(); ctx.stroke();
  ctx.font = 'bold 13px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('💢', 0, -2);
  ctx.restore();
}

export function drawGroundLoot(ctx, drop, time) {
  const bob = Math.sin(time * 0.007 + drop.x) * 3;
  ctx.save();
  ctx.translate(Math.round(drop.x), Math.round(drop.y));
  ctx.fillStyle = 'rgba(0,0,0,0.32)';
  ctx.beginPath(); ctx.ellipse(0, 7, 9, 4, 0, 0, Math.PI * 2); ctx.fill();

  const glowCol = drop.rarity === 'legendary' ? '#ffd24d' : drop.rarity === 'epic' ? '#c875ff' : drop.rarity === 'rare' ? '#5cb8ff' : '#ffe88a';
  const grad = ctx.createRadialGradient(0, -2 + bob, 2, 0, -2 + bob, 16);
  grad.addColorStop(0, `${glowCol}88`);
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = grad;
  ctx.beginPath(); ctx.arc(0, -2 + bob, 16, 0, Math.PI * 2); ctx.fill();

  if (drop.kind === 'silver') {
    ctx.fillStyle = '#1a1410';
    ctx.beginPath(); ctx.arc(0, -2 + bob, 7, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#ffd54f';
    ctx.beginPath(); ctx.arc(0, -2 + bob, 5.5, 0, Math.PI * 2); ctx.fill();
    pxRect(ctx, -1, -4 + bob, 2, 4, '#fff9d6');
  } else {
    // Pixel Loot Pouch
    pxRect(ctx, -7, -6 + bob, 14, 12, '#1f1620');
    pxRect(ctx, -5, -4 + bob, 10, 8, glowCol);
    pxRect(ctx, -3, -8 + bob, 6, 3, '#f5d469');
  }
  ctx.restore();
}

export function drawChest(ctx, x, y, opened) {
  ctx.save();
  ctx.translate(Math.round(x), Math.round(y));
  ctx.fillStyle = 'rgba(0,0,0,0.34)';
  ctx.beginPath(); ctx.ellipse(0, 12, 16, 6, 0, 0, Math.PI * 2); ctx.fill();
  pxRect(ctx, -15, -10, 30, 22, '#21150e');
  pxRect(ctx, -13, -8, 26, 18, opened ? '#594230' : '#a8692c');
  pxRect(ctx, -13, -8, 26, 5, opened ? '#423022' : '#d69745');
  pxRect(ctx, -13, -1, 26, 3, '#e8bd55');
  pxRect(ctx, -4, -3, 8, 7, opened ? '#8a7a5c' : '#ffe478');
  ctx.restore();
}

export function drawWaystone(ctx, x, y, time) {
  const pulse = Math.sin(time * 0.005) * 4;
  ctx.save();
  ctx.translate(Math.round(x), Math.round(y));
  const grad = ctx.createRadialGradient(0, -6, 3, 0, -6, 32);
  grad.addColorStop(0, 'rgba(110,220,255,0.60)');
  grad.addColorStop(1, 'rgba(110,220,255,0)');
  ctx.fillStyle = grad;
  ctx.beginPath(); ctx.arc(0, -6, 32, 0, Math.PI * 2); ctx.fill();

  ctx.fillStyle = '#3b4a66';
  ctx.beginPath(); ctx.ellipse(0, 12, 18, 7, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#18243d';
  ctx.beginPath(); ctx.moveTo(0, -28 + pulse * 0.5); ctx.lineTo(13, -6 + pulse * 0.5); ctx.lineTo(0, 10 + pulse * 0.5); ctx.lineTo(-13, -6 + pulse * 0.5); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#62d9ff';
  ctx.beginPath(); ctx.moveTo(0, -24 + pulse * 0.5); ctx.lineTo(9, -6 + pulse * 0.5); ctx.lineTo(0, 7 + pulse * 0.5); ctx.lineTo(-9, -6 + pulse * 0.5); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#e6fbff';
  ctx.beginPath(); ctx.moveTo(0, -20 + pulse * 0.5); ctx.lineTo(4, -6 + pulse * 0.5); ctx.lineTo(0, 2 + pulse * 0.5); ctx.closePath(); ctx.fill();
  ctx.restore();
}

export function drawShrine(ctx, x, y, time) {
  const pulse = 0.4 + Math.sin(time * 0.004) * 0.25;
  ctx.save();
  ctx.translate(Math.round(x), Math.round(y));
  // Marble Healing Fountain
  ctx.fillStyle = '#d9d0be';
  ctx.strokeStyle = '#6e6454';
  ctx.lineWidth = 2;
  ctx.beginPath(); ctx.ellipse(0, 5, 22, 12, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  ctx.fillStyle = '#4ad4b4';
  ctx.beginPath(); ctx.ellipse(0, 4, 17, 8.5, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = `rgba(180,255,230,${pulse})`;
  ctx.beginPath(); ctx.arc(0, -4, 9 + pulse * 6, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#e8fff7';
  ctx.beginPath(); ctx.arc(0, -4, 5, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
}

export function drawPortal(ctx, x, y, time) {
  ctx.save();
  ctx.translate(Math.round(x), Math.round(y));
  const rot = time * 0.0035;
  const grad = ctx.createRadialGradient(0, 0, 4, 0, 0, 26);
  grad.addColorStop(0, 'rgba(255,240,160,0.95)');
  grad.addColorStop(0.5, 'rgba(85,180,255,0.65)');
  grad.addColorStop(1, 'rgba(85,180,255,0)');
  ctx.fillStyle = grad;
  ctx.beginPath(); ctx.arc(0, 0, 26, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = '#ffe480';
  ctx.lineWidth = 2.5;
  ctx.beginPath(); ctx.arc(0, 0, 15, rot, rot + Math.PI * 1.4); ctx.stroke();
  ctx.strokeStyle = '#75e2ff';
  ctx.beginPath(); ctx.arc(0, 0, 10, -rot * 1.3, -rot * 1.3 + Math.PI * 1.2); ctx.stroke();
  ctx.restore();
}

export function drawGatherNode(ctx, x, y, time) {
  const glow = 0.5 + Math.sin(time * 0.006 + x) * 0.3;
  ctx.save();
  ctx.translate(Math.round(x), Math.round(y));
  ctx.fillStyle = 'rgba(0,0,0,0.30)';
  ctx.beginPath(); ctx.ellipse(0, 10, 14, 5, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#3d4c63';
  ctx.beginPath(); ctx.moveTo(-12, 8); ctx.lineTo(-4, -10); ctx.lineTo(10, -6); ctx.lineTo(14, 8); ctx.closePath(); ctx.fill();
  ctx.fillStyle = `rgba(115,245,190,${glow})`;
  ctx.beginPath(); ctx.arc(-1, -4, 5, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.arc(7, 1, 3.5, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
}

export function renderMonsterDataUrl(monster, size = 76) {
  const c = makeOffscreen(size, size);
  const ctx = c.getContext('2d');
  drawMonster(ctx, size / 2, size * 0.58, size * 0.68, monster, { time: 0 });
  return c.toDataURL();
}
