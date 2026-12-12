// Valoria Online v4 — True HD Pixel-Art World Engine
// Pre-baked organic noise-blended terrain chunks (zero grid boxes!), 13 multi-tile 2.5D structures,
// towering biome trees with long diagonal cast shadows, rich fantasy props & genuine rendered minimap.

import {
  PixelCanvas, ramp, hexToRgb, darken, lighten, mix,
  hash2, vnoise, fbm, BAYER4, makeCanvas, makeLongShadow
} from './pixel.js';
import { MAP_W, MAP_H, TILE_SIZE, THEME_COLORS } from '../data/maps.js';

// Design pixels per 48px world tile (24px design * 2x crisp integer upscale = 48px tile!)
export const DP = 24;
export const PX_SCALE = TILE_SIZE / DP; // 2
const CHUNK_TILES = 16; // 16x16 tiles = 384x384 design px = 768x768 world px
const CHUNK_DP = CHUNK_TILES * DP;

const mapCache = new Map();
const treeCache = new Map();
const structCache = new Map();
const propCache = new Map();

const R_GOLD   = ramp('#e6b84c', { step: 0.12 });
const R_WOOD   = ramp('#8c5a32', { step: 0.11 });
const R_DWOOD  = ramp('#5c3a20', { step: 0.10 });
const R_STONE  = ramp('#99a2ad', { step: 0.11 });
const R_MARBLE = ramp('#ede7da', { step: 0.07 });
const R_SNOW   = ramp('#e4f1fc', { step: 0.07 });
const R_ROOF_R = ramp('#b84237', { step: 0.11 });
const R_ROOF_B = ramp('#365a9c', { step: 0.11 });
const R_SLATE  = ramp('#596275', { step: 0.11 });
const R_WARM   = ramp('#ffcf6e', { step: 0.12 });
const R_CYAN   = ramp('#5ee0ff', { step: 0.12 });
const R_PURPLE = ramp('#9b5ce6', { step: 0.12 });
const R_FIRE   = ramp('#ff6e2e', { step: 0.12 });

// ============================================================================
// 1. SEAMLESS ORGANIC PIXEL-ART TERRAIN CHUNK BAKER
// ============================================================================
function buildBiomeRamps(themeId) {
  const th = THEME_COLORS[themeId] || THEME_COLORS.meadow;
  return {
    ground: ramp(th.ground, { step: 0.075 }),
    ground2: ramp(th.ground2, { step: 0.075 }),
    dirt: ramp(th.dirt || '#8c7550', { step: 0.08 }),
    road: ramp(th.road, { step: 0.09 }),
    road2: ramp(th.road2, { step: 0.09 }),
    roadTrim: hexToRgb(th.roadTrim),
    water: ramp(th.water, { step: 0.11 }),
    waterHi: hexToRgb(th.waterHi),
    floor: ramp(th.floor, { step: 0.065 }),
    floor2: ramp(th.floor2, { step: 0.065 }),
    floorTrim: ramp(th.floorTrim, { step: 0.11 }),
    wall: ramp(th.wall, { step: 0.10 }),
    wallHi: hexToRgb(th.wallHi),
    bridge: ramp(th.bridge, { step: 0.10 }),
    flower: hexToRgb(th.flower),
    roof: ramp(th.roof, { step: 0.10 }),
    tree: ramp(th.tree, { step: 0.09 }),
    treeHi: ramp(th.treeHi, { step: 0.09 }),
    themeId
  };
}

function tileAt(grid, gx, gy) {
  if (gx < 0 || gy < 0 || gx >= MAP_W || gy >= MAP_H) return 5;
  return grid[gy][gx];
}

// Smooth bilinear-like field check for organic curved roads & water edges (eliminates tile staircasing!)
function softCoverage(grid, fx, fy, targetType, seed, wobble = 0.30) {
  const n1 = (vnoise(fx * 1.8, fy * 1.8, seed + 11) - 0.5) * wobble;
  const n2 = (vnoise(fx * 1.8 + 19, fy * 1.8 - 7, seed + 29) - 0.5) * wobble;
  const sx = fx + n1 - 0.5;
  const sy = fy + n2 - 0.5;
  const x0 = Math.floor(sx), y0 = Math.floor(sy);
  const tx = sx - x0, ty = sy - y0;
  const a = tileAt(grid, x0, y0) === targetType ? 1 : 0;
  const b = tileAt(grid, x0 + 1, y0) === targetType ? 1 : 0;
  const c = tileAt(grid, x0, y0 + 1) === targetType ? 1 : 0;
  const d = tileAt(grid, x0 + 1, y0 + 1) === targetType ? 1 : 0;
  return (a * (1 - tx) + b * tx) * (1 - ty) + (c * (1 - tx) + d * tx) * ty;
}

function isSoftType(grid, fx, fy, targetType, seed, wobble = 0.28) {
  return softCoverage(grid, fx, fy, targetType, seed, wobble) >= 0.48;
}

function bakeChunk(map, br, cx, cy) {
  const w = Math.min(CHUNK_TILES, MAP_W - cx * CHUNK_TILES) * DP;
  const h = Math.min(CHUNK_TILES, MAP_H - cy * CHUNK_TILES) * DP;
  const img = new ImageData(w, h);
  const d = img.data;
  const grid = map.grid;
  const theme = map.id;
  const seed = theme.split('').reduce((a, c) => a * 31 + c.charCodeAt(0), 7);
  const ox = cx * CHUNK_DP;
  const oy = cy * CHUNK_DP;

  for (let py = 0; py < h; py++) {
    const wy = oy + py;
    const fy = wy / DP;
    const gy = Math.floor(fy);
    const ly = wy - gy * DP;

    for (let px = 0; px < w; px++) {
      const wx = ox + px;
      const fx = wx / DP;
      const gx = Math.floor(fx);
      const lx = wx - gx * DP;
      const t = tileAt(grid, gx, gy);

      const nMacro = fbm(wx * 0.018, wy * 0.018, 3, seed);
      const nMid = vnoise(wx * 0.09, wy * 0.09, seed + 5);
      const hFine = hash2(wx, wy, seed + 13);
      const bayer = BAYER4[wy & 3][wx & 3] / 16;

      // Base organic biome ground
      let gVal = nMacro * 0.65 + nMid * 0.35 + (bayer - 0.5) * 0.14;
      let col = br.ground[gVal < 0.33 ? 1 : gVal < 0.66 ? 2 : 3];

      // Organic lush tufts / snowdrifts / desert ripples / lava cracks on ground
      if (t === 2 || gVal > 0.62) {
        if (theme === 'tundra') {
          if (nMid > 0.68 && (wy & 1) === 0) col = R_SNOW[4];
          else if (nMid < 0.28) col = br.ground2[1];
        } else if (theme === 'desert') {
          const rip = Math.sin(wx * 0.16 + wy * 0.06 + nMacro * 5);
          if (rip > 0.72) col = br.ground[3];
          else if (rip < -0.78) col = br.ground2[1];
        } else if (theme === 'volcano') {
          const crack = Math.abs(vnoise(wx * 0.075, wy * 0.075, seed + 41) - 0.5);
          if (crack < 0.025 && nMacro > 0.45) col = R_FIRE[3];
          else if (crack < 0.045 && nMacro > 0.45) col = R_FIRE[1];
        } else {
          // Tiny crisp pixel grass blades & clover spots
          const bx = wx % 7, by = wy % 7;
          const cellH = hash2(Math.floor(wx / 7), Math.floor(wy / 7), seed + 71);
          if (cellH > 0.68 && by === 4 && (bx === 2 || bx === 4)) col = br.ground[3];
          if (cellH > 0.68 && by === 5 && (bx === 2 || bx === 3 || bx === 4)) col = br.ground2[1];
          if (cellH > 0.91 && by === 3 && bx === 3) col = br.flower;
        }
      }

      // Soft organic road (1) — cobblestone / red brick with irregular natural edges!
      const inRoad = t !== 3 && t !== 6 && t !== 8 && t !== 5 && isSoftType(grid, fx, fy, 1, seed + 3, 0.28);
      if (inRoad) {
        // Check if near edge of road for organic stone curb / dirt border
        const edgeCheck = !isSoftType(grid, fx - 0.16, fy, 1, seed + 3, 0.28)
          || !isSoftType(grid, fx + 0.16, fy, 1, seed + 3, 0.28)
          || !isSoftType(grid, fx, fy - 0.16, 1, seed + 3, 0.28)
          || !isSoftType(grid, fx, fy + 0.16, 1, seed + 3, 0.28);
        if (edgeCheck) {
          col = hFine > 0.45 ? br.roadTrim : br.dirt[1];
        } else {
          // Packed rounded cobblestones / red bricks (exact Reference Screenshot 1 & 2 texture!)
          const rowH = 6;
          const row = Math.floor(wy / rowH);
          const off = (row & 1) * 5 + Math.floor(hash2(0, row, seed) * 3);
          const bx = (wx + off) % 9;
          const by = wy % rowH;
          const stoneId = hash2(Math.floor((wx + off) / 9), row, seed + 17);
          const isMortar = bx === 0 || by === 0 || (bx === 1 && (by === 1 || by === rowH - 1));
          if (isMortar) {
            col = br.roadTrim;
          } else {
            const sr = stoneId > 0.5 ? br.road : br.road2;
            let lvl = 2;
            if (by === 1 || bx === 1) lvl = 3;
            else if (by === rowH - 1 || bx === 8) lvl = 1;
            if (stoneId > 0.85 && by === 2 && bx === 3) lvl = 4;
            col = sr[lvl];
            // Tundra light snow dusting on road bricks!
            if (theme === 'tundra' && nMid > 0.72 && by === 1) col = R_SNOW[3];
          }
        }
      }

      // Grand Marble / Sanctum Plaza (8) with Aurelia-style Gold Greek-Key Border!
      if (t === 8) {
        const up = tileAt(grid, gx, gy - 1) !== 8;
        const dn = tileAt(grid, gx, gy + 1) !== 8;
        const lf = tileAt(grid, gx - 1, gy) !== 8;
        const rt = tileAt(grid, gx + 1, gy) !== 8;
        const isBorder = (up && ly < 4) || (dn && ly >= DP - 4) || (lf && lx < 4) || (rt && lx >= DP - 4);
        const isTrimLine = (up && ly === 4) || (dn && ly === DP - 5) || (lf && lx === 4) || (rt && lx === DP - 5);
        if (isBorder) {
          // Sculpted stone curb + gold Greek-key inlay!
          const keyPat = ((wx + wy) % 4 === 0) || ((wx % 4 === 1) && (wy % 2 === 0));
          col = ((up && ly === 0) || (dn && ly === DP - 1) || (lf && lx === 0) || (rt && lx === DP - 1))
            ? br.floor[0]
            : keyPat ? br.floorTrim[3] : br.floorTrim[1];
        } else if (isTrimLine) {
          col = br.floor[1];
        } else {
          // Crisp veined 12x12 marble flagstones
          const sx = wx % 12, sy = wy % 12;
          const alt = ((Math.floor(wx / 12) + Math.floor(wy / 12)) & 1) === 0;
          const rF = alt ? br.floor : br.floor2;
          if (sx === 0 || sy === 0) col = br.floor[0];
          else if (sx === 1 || sy === 1) col = rF[3];
          else if (sx === 11 || sy === 11) col = rF[1];
          else {
            col = rF[nMid > 0.65 ? 3 : 2];
            // Delicate marble diamond medallion every 2 tiles in Town
            if (theme === 'town' && ((gx + gy) & 1) === 0 && Math.abs(lx - 12) + Math.abs(ly - 12) <= 2) {
              col = (Math.abs(lx - 12) + Math.abs(ly - 12) === 0) ? br.floorTrim[4] : br.floorTrim[2];
            }
          }
        }
      }

      // Blooming Flowerbed (connected stone curb in Town; organic wildflower/rune cluster in Fields!)
      if (t === 9) {
        if (theme === 'town') {
          const up9 = tileAt(grid, gx, gy - 1) !== 9;
          const dn9 = tileAt(grid, gx, gy + 1) !== 9;
          const lf9 = tileAt(grid, gx - 1, gy) !== 9;
          const rt9 = tileAt(grid, gx + 1, gy) !== 9;
          const edge = (up9 && ly <= 1) || (dn9 && ly >= DP - 2) || (lf9 && lx <= 1) || (rt9 && lx >= DP - 2);
          if (edge) {
            col = ((up9 && ly === 0) || (lf9 && lx === 0)) ? br.floor[3] : br.floor[1];
          } else {
            col = br.ground2[nMid > 0.45 ? 2 : 1];
            const fx2 = (wx + 2) % 6, fy2 = (wy + 2) % 6;
            const fh = hash2(Math.floor(wx / 6), Math.floor(wy / 6), seed + 88);
            if (fh > 0.34) {
              const distC = Math.abs(fx2 - 2.5) + Math.abs(fy2 - 2.5);
              if (distC < 1.1) col = [255, 248, 210];
              else if (distC < 2.2) {
                col = fh > 0.78 ? [242, 86, 112] : fh > 0.56 ? br.flower : [255, 238, 245];
              }
            }
          }
        } else {
          // Natural wildflower / glowing rune / frost-blossom meadow patch (zero square border!)
          const cx2 = (lx - DP / 2) / (DP / 2);
          const cy2 = (ly - DP / 2) / (DP / 2);
          if (cx2 * cx2 + cy2 * cy2 < 0.85 + (nMid - 0.5) * 0.4) {
            const fx2 = wx % 6, fy2 = wy % 6;
            const fh = hash2(Math.floor(wx / 6), Math.floor(wy / 6), seed + 88);
            if (fh > 0.48) {
              const distC = Math.abs(fx2 - 2.5) + Math.abs(fy2 - 2.5);
              if (distC < 1.1) col = [255, 250, 215];
              else if (distC < 2.1) {
                col = fh > 0.78 ? br.flower : (theme === 'tundra' || theme === 'cavern') ? R_CYAN[3] : [255, 236, 150];
              }
            }
          }
        }
      }

      // Organic Water / Lava / Void (3) — smooth shoreline + foam + depth!
      const inWater = t === 3 || (t !== 6 && t !== 8 && t !== 5 && isSoftType(grid, fx, fy, 3, seed + 55, 0.22));
      if (inWater && t !== 6) {
        const nearLand = !isSoftType(grid, fx - 0.28, fy, 3, seed + 55, 0.22)
          || !isSoftType(grid, fx + 0.28, fy, 3, seed + 55, 0.22)
          || !isSoftType(grid, fx, fy - 0.28, 3, seed + 55, 0.22)
          || !isSoftType(grid, fx, fy + 0.28, 3, seed + 55, 0.22);
        const rimBank = !isSoftType(grid, fx - 0.12, fy, 3, seed + 55, 0.22)
          || !isSoftType(grid, fx + 0.12, fy, 3, seed + 55, 0.22)
          || !isSoftType(grid, fx, fy - 0.12, 3, seed + 55, 0.22)
          || !isSoftType(grid, fx, fy + 0.12, 3, seed + 55, 0.22);
        if (rimBank) {
          col = theme === 'volcano' ? R_SLATE[0] : theme === 'tundra' ? R_SNOW[2] : br.dirt[1];
        } else if (nearLand) {
          col = theme === 'volcano' ? R_FIRE[3] : br.water[3];
          if (hFine > 0.84) col = br.waterHi;
        } else {
          const wave = Math.sin(wx * 0.22 + nMacro * 6) * Math.cos(wy * 0.18 - nMid * 4);
          col = br.water[wave > 0.55 ? 3 : wave < -0.35 ? 1 : 2];
          if (theme === 'volcano' && wave > 0.65) col = br.waterHi;
          else if (wave > 0.78 && (wy & 1) === 0) col = br.waterHi;
        }
      }

      // Wooden / Stone Arched Bridge (6)
      if (t === 6) {
        const horiz = tileAt(grid, gx - 1, gy) === 1 || tileAt(grid, gx + 1, gy) === 1 || tileAt(grid, gx - 1, gy) === 6 || tileAt(grid, gx + 1, gy) === 6;
        const rail = horiz ? (ly < 3 || ly >= DP - 3) : (lx < 3 || lx >= DP - 3);
        if (rail) {
          const post = horiz ? (lx % 8 < 2) : (ly % 8 < 2);
          col = post ? R_GOLD[2] : br.bridge[0];
        } else {
          const plank = horiz ? (lx % 5) : (ly % 5);
          col = plank === 0 ? br.bridge[0] : plank === 1 ? br.bridge[3] : br.bridge[2];
        }
      }

      // Battlement / Cliff Wall (5) OR Rounded Natural Boulder in Field Interiors!
      if (t === 5) {
        const isInteriorField = theme !== 'town' && gx > 3 && gx < MAP_W - 4 && gy > 3 && gy < MAP_H - 4;
        const wallNeighbors = (tileAt(grid, gx - 1, gy) === 5 ? 1 : 0) + (tileAt(grid, gx + 1, gy) === 5 ? 1 : 0)
          + (tileAt(grid, gx, gy - 1) === 5 ? 1 : 0) + (tileAt(grid, gx, gy + 1) === 5 ? 1 : 0);
        if (isInteriorField && wallNeighbors <= 1) {
          // Organic rounded pixel-art boulder / mossy rock / snow rock!
          const u = (lx - DP * 0.5) / (DP * 0.44);
          const v = (ly - DP * 0.54) / (DP * 0.38);
          const d2 = u * u + v * v + (nMid - 0.5) * 0.25;
          if (d2 <= 1.0) {
            if (d2 > 0.82) col = br.wall[0];
            else if (v < -0.15 && u < 0.25) col = theme === 'tundra' ? R_SNOW[4] : br.wall[3];
            else if (v > 0.35) col = br.wall[1];
            else col = br.wall[2];
          } else if (v > 0.15 && u * u + (v - 0.25) * (v - 0.25) < 1.05) {
            col = darken(col, 0.72); // subtle boulder ground contact shadow
          }
        } else {
          const belowWall = tileAt(grid, gx, gy + 1) === 5;
          if (ly < 8 || belowWall) {
            const capVal = nMid + (bayer - 0.5) * 0.15;
            col = theme === 'tundra' ? R_SNOW[capVal > 0.5 ? 3 : 2]
              : (theme === 'town' ? br.wall[capVal > 0.55 ? 3 : 2] : br.wall[capVal > 0.5 ? 2 : 1]);
            if (ly === 0) col = br.wallHi;
            if (ly === 7 && !belowWall) col = br.wall[0];
          } else {
            const row = Math.floor((ly - 8) / 5);
            const bx = (wx + (row & 1) * 6) % 12;
            const by = (ly - 8) % 5;
            if (by === 0 || bx === 0) col = br.wall[0];
            else if (ly >= DP - 3) col = darken(br.wall[1], 0.58);
            else col = br.wall[by === 1 ? 2 : 1];
          }
        }
      }

      const idx = (py * w + px) * 4;
      d[idx] = col[0]; d[idx + 1] = col[1]; d[idx + 2] = col[2]; d[idx + 3] = 255;
    }
  }

  const c = makeCanvas(w, h);
  c.getContext('2d').putImageData(img, 0, 0);
  return c;
}

// ============================================================================
// 2. TOWERING 2.5D BIOME TREES WITH LONG CAST SHADOWS
// ============================================================================
export function getTreeSprite(theme, variant = 0) {
  const key = `${theme}_${variant % 3}`;
  if (treeCache.has(key)) return treeCache.get(key);

  const th = THEME_COLORS[theme] || THEME_COLORS.meadow;
  const v = variant % 3;
  let w = 48, h = 64, foot = 58;
  if (theme === 'tundra') { w = 50; h = 74; foot = 68; }
  else if (theme === 'town' && v === 1) { w = 32; h = 68; foot = 62; } // Tall Mediterranean Cypress!
  else if (theme === 'desert') { w = 52; h = 64; foot = 58; }

  const pc = new PixelCanvas(w, h, 1);
  const cx = Math.floor(w / 2);

  if (theme === 'tundra') {
    // Towering Snow-Laden Alpine Pine (exact Reference Screenshot 1 iconic pines!)
    const pineR = ramp('#285442', { step: 0.095 });
    pc.cyl(cx - 3, foot - 14, 6, 14, R_DWOOD);
    const tiers = [
      { y: foot - 16, rx: 19, ry: 9 },
      { y: foot - 27, rx: 16, ry: 8 },
      { y: foot - 38, rx: 13, ry: 7 },
      { y: foot - 48, rx: 9.5, ry: 6 },
      { y: foot - 56, rx: 6, ry: 5 }
    ];
    for (const tr of tiers) {
      // Jagged pine fronds
      for (let i = -3; i <= 3; i++) {
        const px = cx + (i / 3) * (tr.rx - 2);
        pc.ball(px, tr.y + Math.abs(i) * 0.9, tr.rx * 0.34, tr.ry * 0.62, pineR, { bias: i < 0 ? 0.08 : -0.06, spec: false });
      }
      // Thick blue-white snow pillow sitting on top of each tier!
      pc.ball(cx, tr.y - tr.ry * 0.36, tr.rx * 0.82, tr.ry * 0.48, R_SNOW, { bias: 0.14, clipFn: (u, vv) => vv < 0.45 });
    }
    pc.ball(cx, foot - 62, 3.2, 4, R_SNOW, { bias: 0.18 });
  } else if (theme === 'town' && v === 1) {
    // Tall Slender Dark Cypress Tree (exact Reference Screenshot 2 Aurelia Forum trees!)
    const cyR = ramp('#234f2c', { step: 0.09 });
    pc.cyl(cx - 2, foot - 10, 4, 10, R_DWOOD);
    for (let i = 0; i < 6; i++) {
      const t = i / 5;
      pc.ball(cx + ((i & 1) ? -1 : 1), foot - 14 - i * 8, 9 - t * 4.5, 7 - t * 1.5, cyR, { bias: 0.04, spec: false });
    }
    pc.ball(cx, foot - 56, 3.5, 5, cyR, { bias: 0.1 });
  } else if (theme === 'cavern' || theme === 'abyss') {
    // Giant Faceted Glowing Crystal Spire Cluster!
    const cr = theme === 'abyss' ? R_PURPLE : R_CYAN;
    const shards = [
      { ox: -9, top: foot - 30, bw: 6 },
      { ox: 9,  top: foot - 26, bw: 5.5 },
      { ox: 0,  top: foot - 48, bw: 8.5 }
    ];
    for (const sh of shards) {
      pc.poly([
        [cx + sh.ox - sh.bw, foot],
        [cx + sh.ox - sh.bw * 0.7, sh.top + 8],
        [cx + sh.ox, sh.top],
        [cx + sh.ox + sh.bw * 0.7, sh.top + 8],
        [cx + sh.ox + sh.bw, foot]
      ], (x, y) => cr[x < cx + sh.ox ? 3 : 1]);
      pc.line(cx + sh.ox, sh.top + 1, cx + sh.ox - sh.bw * 0.4, foot - 3, cr[4], 1.3);
    }
  } else if (theme === 'desert') {
    // Curved Oasis Date Palm with lush cascading fronds!
    const palmR = ramp('#4d8f3c', { step: 0.1 });
    for (let i = 0; i < 9; i++) {
      const bend = Math.sin(i * 0.35) * 4;
      pc.ball(cx - 3 + bend, foot - i * 4.5, 3.5 - i * 0.12, 3.2, i % 2 ? R_WOOD : R_DWOOD, { spec: false });
    }
    const tx = cx + 1, ty = foot - 40;
    const angles = [-2.5, -1.9, -1.2, -0.5, 0.2, 0.8];
    for (const a of angles) {
      for (let s = 0; s < 5; s++) {
        const fx = tx + Math.cos(a) * (4 + s * 4.2);
        const fy = ty + Math.sin(a) * (3 + s * 2.5) + s * s * 0.45;
        pc.ball(fx, fy, 4.4 - s * 0.45, 2.8 - s * 0.2, palmR, { bias: s < 2 ? 0.1 : -0.02, spec: false });
      }
    }
    pc.ball(tx, ty + 2, 2.5, 2.5, R_DWOOD); // coconuts!
  } else if (theme === 'volcano') {
    // Charred Gnarled Dead Volcanic Tree with glowing ember knots (Reference Screenshot 3!)
    const ashR = ramp('#3b2d2b', { step: 0.09 });
    pc.cyl(cx - 4, foot - 24, 8, 24, ashR);
    pc.line(cx - 2, foot - 20, cx - 16, foot - 42, ashR[2], 4);
    pc.line(cx - 10, foot - 32, cx - 18, foot - 26, ashR[1], 2.5);
    pc.line(cx + 2, foot - 22, cx + 15, foot - 46, ashR[2], 4);
    pc.line(cx + 9, foot - 34, cx + 18, foot - 32, ashR[1], 2.5);
    pc.line(cx, foot - 24, cx - 3, foot - 50, ashR[3], 3);
    // Glowing volcanic embers clinging to branches
    for (const [ex, ey] of [[cx - 14, foot - 40], [cx + 13, foot - 44], [cx - 2, foot - 46], [cx + 2, foot - 16]]) {
      pc.fillEllipse(ex, ey, 2.2, 2.2, R_FIRE[4]);
    }
  } else {
    // Rich Multi-Cluster Sunlit Deciduous Oak / Darkwood Ancient Tree!
    const leafR = ramp(v === 2 ? th.treeHi : th.tree, { step: 0.1 });
    pc.cyl(cx - 4, foot - 20, 8, 20, R_WOOD);
    pc.line(cx - 4, foot - 2, cx - 9, foot, R_DWOOD[1], 2.5);
    pc.line(cx + 4, foot - 2, cx + 9, foot, R_DWOOD[1], 2.5);
    // Deep shadow lower canopy + sunlit billowing upper leaf puffs
    const puffs = [
      [-11, -24, 10, 8, -0.14], [11, -24, 10, 8, -0.18], [0, -20, 12, 9, -0.10],
      [-12, -33, 10, 9, 0.02],  [10, -33, 10, 9, -0.04], [0, -31, 13, 10, 0.06],
      [-5, -42, 10, 8, 0.14],   [6, -40, 9, 8, 0.08]
    ];
    for (const [ox, oy, rx, ry, bias] of puffs) {
      pc.ball(cx + ox, foot + oy, rx, ry, leafR, { bias, spec: false, dither: 0.10 });
    }
    // Blossom / spore highlights
    if (theme === 'town' || theme === 'darkwood') {
      const dot = hexToRgb(th.flower);
      for (const [dx, dy] of [[-8, -36], [4, -42], [11, -29], [-2, -26]]) pc.px(cx + dx, foot + dy, dot);
    }
  }

  pc.outline({ amt: 0.28 });
  const canvas = pc.toCanvas();
  const shadow = makeLongShadow(canvas, foot, { sx: -0.58, sy: 0.34 });
  const out = { canvas, shadow, w: w * PX_SCALE, h: h * PX_SCALE, foot: foot * PX_SCALE, cx: cx * PX_SCALE };
  treeCache.set(key, out);
  return out;
}

// ============================================================================
// 3. MULTI-TILE 2.5D PIXEL-ART FANTASY STRUCTURES (13 LANDMARKS!)
// ============================================================================
function drawTiledRoof(pc, x, y, w, h, roofR, snowCap = false) {
  for (let yy = 0; yy < h; yy++) {
    const inset = Math.floor((1 - yy / Math.max(1, h)) * 10);
    const rx0 = x + inset, rx1 = x + w - inset;
    for (let xx = rx0; xx < rx1; xx++) {
      const shingle = ((xx + (Math.floor(yy / 4) & 1) * 3) % 6 === 0) || (yy % 4 === 0);
      const lit = (xx - x) / w < 0.42 ? 3 : 2;
      let col = roofR[shingle ? Math.max(0, lit - 1) : lit];
      if (snowCap && yy < h * 0.58 && (yy < h * 0.35 || vnoise(xx * 0.14, yy * 0.14, 91) > 0.42)) {
        col = R_SNOW[yy < h * 0.2 ? 4 : 3];
      }
      pc.set(xx, y + yy, col);
    }
  }
  // Gilded ridge beam
  pc.rect(x + 9, y, w - 18, 3, R_GOLD[3]);
  // Eaves trim shadow
  pc.rect(x - 1, y + h - 2, w + 2, 3, roofR[0]);
}

function drawGlowingWindow(pc, x, y, w = 10, h = 12, glowR = R_WARM) {
  pc.box(x - 1, y - 1, w + 2, h + 2, R_DWOOD, { round: 2 });
  pc.box(x, y, w, h, glowR, { round: 1, grad: true });
  pc.rect(x + Math.floor(w / 2), y, 1, h, R_DWOOD[0]);
  pc.rect(x, y + Math.floor(h / 2), w, 1, R_DWOOD[0]);
  pc.px(x + 2, y + 2, [255, 255, 240]);
}

export function getStructureSprite(kind, theme = 'town') {
  const key = `${kind}_${theme}`;
  if (structCache.has(key)) return structCache.get(key);

  let dw = 156, dh = 128, foot = 120;
  if (kind === 'job_sanctuary') { dw = 172; dh = 138; foot = 130; }
  else if (kind === 'kafra_gazebo') { dw = 112; dh = 116; foot = 108; }
  else if (kind === 'marble_arch') { dw = 84; dh = 104; foot = 98; }
  else if (kind === 'windmill') { dw = 112; dh = 148; foot = 140; }

  const pc = new PixelCanvas(dw, dh, 1);
  const cx = Math.floor(dw / 2);

  if (kind === 'guild_hall' || kind === 'royal_inn' || kind === 'blacksmith_forge') {
    const roofR = kind === 'guild_hall' ? R_ROOF_R : kind === 'royal_inn' ? ramp('#9e3848') : R_SLATE;
    const plaster = ramp('#eee4ce', { step: 0.08 });
    // Stone foundation + timber-framed walls
    pc.box(14, 56, dw - 28, foot - 56, plaster, { round: 1, grad: true });
    pc.box(12, foot - 14, dw - 24, 14, R_STONE, { round: 1 });
    // Timber pillars & beams
    for (const bx of [14, 46, dw - 50, dw - 18]) pc.box(bx, 56, 5, foot - 70, R_DWOOD, {});
    pc.rect(14, 56, dw - 28, 4, R_DWOOD[1]);
    pc.rect(14, 84, dw - 28, 3, R_DWOOD[1]);
    // Grand arched doorway
    pc.box(cx - 15, foot - 34, 30, 34, R_STONE, { round: 4 });
    pc.box(cx - 11, foot - 30, 22, 30, R_WOOD, { round: 3, grad: true });
    pc.rect(cx - 1, foot - 30, 2, 30, R_DWOOD[0]);
    pc.fillEllipse(cx - 5, foot - 14, 1.5, 1.5, R_GOLD[4]);
    pc.fillEllipse(cx + 5, foot - 14, 1.5, 1.5, R_GOLD[4]);
    // Warm glowing lattice windows
    drawGlowingWindow(pc, 25, 65, 13, 14);
    drawGlowingWindow(pc, dw - 38, 65, 13, 14);
    drawGlowingWindow(pc, 25, 92, 13, 13);
    drawGlowingWindow(pc, dw - 38, 92, 13, 13);
    // Steep pitched tiled roof
    drawTiledRoof(pc, 8, 16, dw - 16, 44, roofR, theme === 'tundra');
    // Dormer gable or forge chimney
    if (kind === 'blacksmith_forge') {
      pc.box(dw - 40, 4, 16, 36, R_STONE, { round: 1, grad: true });
      pc.rect(dw - 42, 4, 20, 4, R_SLATE[1]);
      // Molten forge bay hearth glow
      pc.box(cx - 13, foot - 24, 26, 24, R_FIRE, { round: 4, grad: true });
      pc.ball(cx, foot - 10, 8, 6, R_WARM, { bias: 0.25 });
    } else {
      // Center ornate guild crest dormer + royal heraldic banners
      pc.box(cx - 14, 22, 28, 22, plaster, { round: 2 });
      drawTiledRoof(pc, cx - 18, 10, 36, 15, roofR, theme === 'tundra');
      drawGlowingWindow(pc, cx - 6, 26, 12, 12, kind === 'guild_hall' ? R_CYAN : R_WARM);
      for (const sx of [cx - 24, cx + 18]) {
        pc.box(sx, 64, 7, 20, R_ROOF_B, {});
        pc.rect(sx, 64, 7, 2, R_GOLD[3]);
        pc.px(sx + 3, 72, R_GOLD[4]);
      }
    }
  } else if (kind === 'job_sanctuary') {
    // Classical Aurelia White Marble Temple with Greek-Key Gold Frieze & Arcane Crystal!
    pc.box(10, foot - 12, dw - 20, 12, R_MARBLE, { round: 1 });
    pc.box(16, foot - 18, dw - 32, 6, R_MARBLE, { round: 1 });
    pc.box(22, 52, dw - 44, foot - 70, ramp('#243866'), { round: 1, grad: true });
    // Fluted Marble Columns
    for (let i = 0; i < 6; i++) {
      const colX = 18 + i * 25;
      if (i === 2 || i === 3) continue; // open grand sanctuary archway
      pc.cyl(colX, 50, 10, foot - 68, R_MARBLE);
      pc.box(colX - 2, 48, 14, 4, R_GOLD, {});
      pc.box(colX - 2, foot - 20, 14, 4, R_MARBLE, {});
    }
    // Entablature & Gold Greek-key frieze + Domed Pediment
    pc.box(12, 38, dw - 24, 12, R_MARBLE, { round: 1 });
    for (let xx = 16; xx < dw - 16; xx += 4) pc.rect(xx, 43, 2, 3, R_GOLD[3]);
    pc.poly([[10, 38], [cx, 12], [dw - 10, 38]], (x, y) => R_MARBLE[x < cx ? 3 : 2]);
    pc.line(10, 38, cx, 12, R_GOLD[3], 2.5);
    pc.line(cx, 12, dw - 10, 38, R_GOLD[2], 2.5);
    // Floating Sapphire Job Crystal inside temple portal
    pc.poly([[cx, 62], [cx + 9, 76], [cx, 92], [cx - 9, 76]], (x, y) => R_CYAN[x < cx ? 4 : 2]);
    pc.px(cx - 2, 72, [255, 255, 255]);
  } else if (kind === 'kafra_gazebo') {
    // Octagonal Domed Kafra Pavilion (exact Reference Screenshot 2 bottom-left gazebo!)
    pc.box(14, foot - 10, dw - 28, 10, R_MARBLE, { round: 3 });
    for (const px of [20, 42, dw - 48, dw - 26]) pc.cyl(px, 52, 7, foot - 62, R_MARBLE);
    // Draped royal blue canopy curtain
    pc.box(16, 48, dw - 32, 10, R_ROOF_B, { round: 2 });
    pc.rect(16, 56, dw - 32, 2, R_GOLD[3]);
    // Domed red-tiled cupola roof with gold ribs & finial!
    pc.ball(cx, 44, 42, 28, R_ROOF_R, { clipFn: (u, v) => v < 0.18, bias: 0.08 });
    for (let i = -2; i <= 2; i++) pc.line(cx, 16, cx + i * 16, 48, R_GOLD[3], 1.5);
    pc.ball(cx, 13, 4.5, 4.5, R_GOLD, { bias: 0.2 });
    pc.line(cx, 4, cx, 12, R_GOLD[4], 2);
  } else if (kind === 'marble_arch') {
    // Aurelia Triumphal Archway with Gold Greek-Key Bands (Reference Screenshot 2!)
    pc.box(8, 22, 18, foot - 22, R_MARBLE, { round: 1, grad: true });
    pc.box(dw - 26, 22, 18, foot - 22, R_MARBLE, { round: 1, grad: true });
    pc.box(4, 10, dw - 8, 24, R_MARBLE, { round: 2, grad: true });
    // Gold Greek-key horizontal strips
    for (let xx = 8; xx < dw - 8; xx += 4) {
      pc.rect(xx, 16, 2, 3, R_GOLD[3]);
      pc.rect(xx, 28, 2, 2, R_GOLD[2]);
    }
    pc.box(6, foot - 8, 22, 8, R_STONE, { round: 1 });
    pc.box(dw - 28, foot - 8, 22, 8, R_STONE, { round: 1 });
  } else if (kind === 'snow_lodge') {
    // Snow-Covered Nordic Timber Barn & Stalls (exact Reference Screenshot 1 barn!)
    pc.box(16, 56, dw - 32, foot - 56, R_WOOD, { round: 1, grad: true });
    for (let i = 0; i < 4; i++) {
      const sx = 22 + i * 28;
      pc.box(sx, 66, 22, foot - 70, R_DWOOD, { round: 2 });
      drawGlowingWindow(pc, sx + 4, 70, 14, 16, R_WARM);
      // Hay bales along front
      pc.box(sx + 2, foot - 14, 16, 12, R_GOLD, { round: 2 });
    }
    drawTiledRoof(pc, 8, 16, dw - 16, 44, R_ROOF_R, true);
    // Hanging crystal icicles along eaves
    for (let ix = 14; ix < dw - 14; ix += 7) {
      pc.line(ix, 59, ix, 64 + (ix % 3), R_CYAN[4], 1.3);
    }
  } else if (kind === 'windmill') {
    // Sunlit Rustic Stone Windmill with big wooden canvas sails!
    pc.poly([[cx - 24, foot], [cx - 16, 46], [cx + 16, 46], [cx + 24, foot]], (x, y) => R_STONE[x < cx ? 3 : 2]);
    pc.ball(cx, 46, 20, 14, R_ROOF_R, { clipFn: (u, v) => v < 0.15 });
    pc.box(cx - 8, foot - 24, 16, 24, R_WOOD, { round: 3 });
    drawGlowingWindow(pc, cx - 5, 68, 10, 12, R_WARM);
    // Diagonal crossed windmill sails
    const sy = 52;
    for (const a of [0.65, 2.22, 3.79, 5.36]) {
      const ex = cx + Math.cos(a) * 44, ey = sy + Math.sin(a) * 44;
      pc.line(cx, sy, ex, ey, R_DWOOD[1], 3);
      const px = -Math.sin(a) * 9, py = Math.cos(a) * 9;
      pc.poly([
        [cx + Math.cos(a) * 10, sy + Math.sin(a) * 10],
        [ex, ey], [ex + px, ey + py],
        [cx + Math.cos(a) * 10 + px, sy + Math.sin(a) * 10 + py]
      ], R_MARBLE[3]);
    }
    pc.ball(cx, sy, 4.5, 4.5, R_GOLD);
  } else if (kind === 'desert_temple') {
    // Stepped Golden Sandstone Pyramid Pylon Gate with Lapis & Gold Trim
    const sandR = ramp('#d9aa62', { step: 0.09 });
    pc.poly([[10, foot], [24, 24], [dw - 24, 24], [dw - 10, foot]], (x, y) => sandR[x < cx ? 3 : 2]);
    pc.rect(22, 24, dw - 44, 6, R_GOLD[3]);
    pc.rect(18, 42, dw - 36, 4, R_CYAN[2]);
    pc.box(cx - 18, foot - 48, 36, 48, ramp('#1f182e'), { round: 4 });
    pc.line(cx - 18, foot - 48, cx + 18, foot - 48, R_GOLD[3], 3);
    // Flanking obelisks
    for (const ox of [24, dw - 36]) {
      pc.box(ox, 48, 12, foot - 48, sandR, { grad: true });
      pc.poly([[ox, 48], [ox + 6, 36], [ox + 12, 48]], R_GOLD[4]);
    }
  } else {
    // Dark Ruin / Crystal Hall / Volcano Fort / Abyssal Cathedral Spire
    const wallR = kind === 'volcano_fort' ? ramp('#3b2c2e') : kind === 'abyss_throne' ? ramp('#2c1e42')
      : kind === 'crystal_spire_hall' ? ramp('#344c75') : ramp('#4a435c');
    const glowR = kind === 'volcano_fort' ? R_FIRE : kind === 'abyss_throne' ? R_PURPLE
      : kind === 'crystal_spire_hall' ? R_CYAN : R_PURPLE;
    pc.box(16, 44, dw - 32, foot - 44, wallR, { round: 2, grad: true });
    // Twin Gothic / Fortress Towers
    for (const tx of [12, dw - 40]) {
      pc.box(tx, 20, 28, foot - 20, wallR, { round: 1, grad: true });
      pc.poly([[tx - 2, 20], [tx + 14, 4], [tx + 30, 20]], (x, y) => glowR[x < tx + 14 ? 3 : 1]);
      drawGlowingWindow(pc, tx + 9, 44, 10, 18, glowR);
    }
    // Central grand glowing gothic arch portal
    pc.box(cx - 18, foot - 48, 36, 48, glowR, { round: 10, grad: true });
    pc.box(cx - 12, foot - 42, 24, 42, ramp('#140d24'), { round: 8 });
    pc.ball(cx, 30, 9, 9, glowR, { bias: 0.25 });
  }

  pc.outline({ amt: 0.26 });
  const canvas = pc.toCanvas();
  const shadow = makeLongShadow(canvas, foot, { sx: -0.42, sy: 0.25 });
  const out = { canvas, shadow, w: dw * PX_SCALE, h: dh * PX_SCALE, foot: foot * PX_SCALE };
  structCache.set(key, out);
  return out;
}

// ============================================================================
// 4. FANTASY PROPS (Lamps, Statues, Snowmen, Gifts, Braziers, Fountain, Chest)
// ============================================================================
export function getPropSprite(kind, theme = 'town') {
  const key = `${kind}_${theme}`;
  if (propCache.has(key)) return propCache.get(key);

  let w = 32, h = 44, foot = 40;
  if (kind === 'statue' || kind === 'fountain') { w = 44; h = 54; foot = 49; }
  else if (kind === 'gift_pile' || kind === 'crates') { w = 36; h = 34; foot = 30; }

  const pc = new PixelCanvas(w, h, 1);
  const cx = Math.floor(w / 2);

  if (kind === 'lamp') {
    pc.box(cx - 4, foot - 5, 8, 5, R_SLATE, { round: 1 });
    pc.cyl(cx - 1.5, 14, 3, foot - 18, R_SLATE);
    pc.box(cx - 5, 8, 10, 9, R_GOLD, { round: 2 });
    pc.ball(cx, 12.5, 3.5, 3.5, R_WARM, { bias: 0.25 });
    pc.poly([[cx - 6, 8], [cx, 3], [cx + 6, 8]], R_SLATE[1]);
  } else if (kind === 'statue') {
    // Ornate Knight / Nutcracker Warrior Statue on Marble Plinth (Reference Screenshot 1!)
    pc.box(cx - 10, foot - 10, 20, 10, R_MARBLE, { round: 1, grad: true });
    pc.rect(cx - 11, foot - 10, 22, 2, R_GOLD[3]);
    const stR = theme === 'tundra' ? R_ROOF_R : R_MARBLE;
    pc.box(cx - 6, foot - 30, 12, 20, stR, { round: 2, grad: true });
    pc.ball(cx, foot - 35, 6, 6, theme === 'tundra' ? ramp('#f4cfa6') : R_MARBLE);
    pc.box(cx - 6, foot - 46, 12, 8, theme === 'tundra' ? R_SLATE : R_GOLD, { round: 1 });
    pc.line(cx + 8, foot - 12, cx + 8, foot - 44, R_GOLD[3], 2);
  } else if (kind === 'fountain') {
    // Tiered Aurelia Royal Marble Fountain!
    pc.ball(cx, foot - 8, 19, 9, R_MARBLE, { spec: false });
    pc.ball(cx, foot - 10, 15, 6, R_CYAN, { bias: 0.15 });
    pc.cyl(cx - 4, foot - 28, 8, 18, R_MARBLE);
    pc.ball(cx, foot - 28, 11, 4.5, R_MARBLE);
    pc.ball(cx, foot - 30, 8, 3, R_CYAN, { bias: 0.22 });
    pc.cyl(cx - 2, foot - 40, 4, 11, R_MARBLE);
    pc.ball(cx, foot - 42, 3.5, 3.5, R_GOLD);
  } else if (kind === 'banner') {
    pc.cyl(cx - 1, 6, 2.5, foot - 6, R_GOLD);
    pc.poly([[cx - 7, 10], [cx + 7, 10], [cx + 7, 29], [cx, 35], [cx - 7, 29]], theme === 'volcano' ? R_ROOF_R[2] : R_ROOF_B[2]);
    pc.rect(cx - 7, 10, 14, 2, R_GOLD[3]);
    pc.ball(cx, 20, 3, 3, R_GOLD);
  } else if (kind === 'snowman') {
    pc.ball(cx, foot - 7, 8, 7, R_SNOW);
    pc.ball(cx, foot - 17, 6, 5.5, R_SNOW);
    pc.rect(cx - 5, foot - 13, 10, 2, R_ROOF_R[2]);
    pc.box(cx - 5, foot - 27, 10, 6, R_SLATE, { round: 1 });
    pc.rect(cx - 7, foot - 22, 14, 2, R_SLATE[1]);
    pc.px(cx - 2, foot - 18, [25, 20, 30]); pc.px(cx + 2, foot - 18, [25, 20, 30]);
    pc.line(cx, foot - 16, cx + 4, foot - 16, R_FIRE[3], 1.5);
  } else if (kind === 'gift_pile') {
    pc.box(4, foot - 13, 13, 13, R_ROOF_R, { round: 1 }); pc.rect(9, foot - 13, 3, 13, R_GOLD[3]); pc.rect(4, foot - 8, 13, 2, R_GOLD[3]);
    pc.box(17, foot - 15, 14, 15, R_ROOF_B, { round: 1 }); pc.rect(23, foot - 15, 3, 15, R_GOLD[4]); pc.rect(17, foot - 9, 14, 2, R_GOLD[4]);
    pc.box(11, foot - 24, 12, 11, ramp('#2f9e52'), { round: 1 }); pc.rect(16, foot - 24, 2, 11, R_ROOF_R[3]);
  } else if (kind === 'crates') {
    pc.box(4, foot - 14, 14, 14, R_WOOD, { round: 1, grad: true });
    pc.line(5, foot - 13, 17, foot - 2, R_DWOOD[1], 1.5);
    pc.box(18, foot - 12, 13, 12, R_WOOD, { round: 1, grad: true });
    pc.box(10, foot - 23, 12, 11, R_WOOD, { round: 1, grad: true });
  } else if (kind === 'urn') {
    pc.box(cx - 5, foot - 8, 10, 8, R_MARBLE, { round: 2 });
    pc.ball(cx, foot - 12, 7, 5, ramp('#398c44'), { spec: false });
    pc.px(cx - 3, foot - 14, [255, 100, 120]); pc.px(cx + 2, foot - 13, [255, 230, 100]); pc.px(cx, foot - 16, [255, 255, 255]);
  } else if (kind === 'brazier') {
    pc.box(cx - 6, foot - 14, 12, 14, R_SLATE, { round: 1 });
    pc.ball(cx, foot - 16, 8, 4, R_SLATE);
    pc.ball(cx, foot - 20, 6, 7, R_FIRE, { bias: 0.2 });
    pc.ball(cx, foot - 21, 3, 4, R_WARM, { bias: 0.3 });
  } else if (kind === 'runestone') {
    pc.poly([[cx - 7, foot], [cx - 6, 12], [cx, 5], [cx + 6, 12], [cx + 7, foot]], (x, y) => R_SLATE[x < cx ? 3 : 1]);
    pc.line(cx, 13, cx, 31, R_CYAN[4], 1.5);
    pc.line(cx - 4, 20, cx + 4, 20, R_CYAN[3], 1.5);
  } else {
    // Signpost
    pc.cyl(cx - 1.5, 16, 3, foot - 16, R_DWOOD);
    pc.box(cx - 11, 10, 22, 11, R_WOOD, { round: 1, grad: true });
    pc.rect(cx - 8, 14, 16, 1.5, R_DWOOD[0]);
    pc.rect(cx - 6, 17, 12, 1.5, R_DWOOD[0]);
  }

  pc.outline({ amt: 0.28 });
  const canvas = pc.toCanvas();
  const shadow = makeLongShadow(canvas, foot, { sx: -0.5, sy: 0.3 });
  const out = { canvas, shadow, w: w * PX_SCALE, h: h * PX_SCALE, foot: foot * PX_SCALE };
  propCache.set(key, out);
  return out;
}

// ============================================================================
// 5. FULL MAP BAKER + GENUINE RENDERED MINIMAP GENERATOR
// ============================================================================
export function getBakedMap(map) {
  if (mapCache.has(map.id)) return mapCache.get(map.id);

  const br = buildBiomeRamps(map.id);
  const cols = Math.ceil(MAP_W / CHUNK_TILES);
  const rows = Math.ceil(MAP_H / CHUNK_TILES);
  const chunks = [];
  for (let cy = 0; cy < rows; cy++) {
    const row = [];
    for (let cx = 0; cx < cols; cx++) {
      row.push(bakeChunk(map, br, cx, cy));
    }
    chunks.push(row);
  }

  // Collect all static tree coordinates so world.js can Y-sort them smoothly with heroes & monsters!
  const trees = [];
  for (let r = 0; r < MAP_H; r++) {
    for (let c = 0; c < MAP_W; c++) {
      if (map.grid[r][c] === 4) {
        trees.push({
          gx: c, gy: r,
          x: c * TILE_SIZE + TILE_SIZE / 2,
          y: r * TILE_SIZE + TILE_SIZE * 0.72,
          variant: (c * 7 + r * 13) % 3
        });
      }
    }
  }

  // Bake Genuine Miniature Minimap (just like Aurelia Forum & Frostfire Pass!)
  const mw = 192, mh = 144;
  const mini = makeCanvas(mw, mh);
  const mctx = mini.getContext('2d');
  mctx.imageSmoothingEnabled = true;
  const scaleX = mw / (MAP_W * DP);
  const scaleY = mh / (MAP_H * DP);
  for (let cy = 0; cy < rows; cy++) {
    for (let cx = 0; cx < cols; cx++) {
      const ch = chunks[cy][cx];
      mctx.drawImage(ch, cx * CHUNK_DP * scaleX, cy * CHUNK_DP * scaleY, ch.width * scaleX, ch.height * scaleY);
    }
  }
  // Stamp tiny structure roofs & tree canopies onto minimap for authentic cartographic richness!
  for (const s of map.structures || []) {
    const sp = getStructureSprite(s.kind, map.id);
    const sx = ((s.x + s.w / 2) * TILE_SIZE) * (mw / (MAP_W * TILE_SIZE));
    const sy = ((s.y + s.h) * TILE_SIZE) * (mh / (MAP_H * TILE_SIZE));
    const sw = sp.w * (mw / (MAP_W * TILE_SIZE));
    const sh = sp.h * (mh / (MAP_H * TILE_SIZE));
    mctx.drawImage(sp.canvas, sx - sw / 2, sy - sh * 0.85, sw, sh);
  }
  for (const tr of trees) {
    const sp = getTreeSprite(map.id, tr.variant);
    const tx = tr.x * (mw / (MAP_W * TILE_SIZE));
    const ty = tr.y * (mh / (MAP_H * TILE_SIZE));
    const tw = sp.w * (mw / (MAP_W * TILE_SIZE)) * 1.1;
    const th = sp.h * (mh / (MAP_H * TILE_SIZE)) * 1.1;
    mctx.drawImage(sp.canvas, tx - tw / 2, ty - th * 0.88, tw, th);
  }

  const baked = { chunks, cols, rows, chunkWorldPx: CHUNK_TILES * TILE_SIZE, trees, minimap: mini };
  mapCache.set(map.id, baked);
  return baked;
}
