// Valoria Online v4 — Unified HD Pixel-Art Sprite & World Renderer Bridge
// Connects art-world.js, art-chars.js, art-monsters.js & art-icons.js to WorldEngine & UI.

import { CLASSES } from '../data/classes.js';
import { RARITIES } from '../data/items.js';
import { MAP_W, MAP_H, TILE_SIZE } from '../data/maps.js';
import { PixelCanvas, ramp } from './pixel.js';
import {
  getCharacterSheet, pickFrame, lookForClass, lookForNpc, portraitDataUrl
} from './art-chars.js';
import { getMonsterSprite, monsterThumbUrl } from './art-monsters.js';
import {
  getBakedMap, getTreeSprite, getStructureSprite, getPropSprite, PX_SCALE
} from './art-world.js';

export { getBakedMap };

// ============================================================================
// 1. PRE-BAKED ORGANIC TERRAIN CHUNKS + ANIMATED WATER/LAVA SHIMMERS
// ============================================================================
export function drawWorldGround(ctx, map, camX, camY, viewW, viewH, time) {
  const baked = getBakedMap(map);
  const cw = baked.chunkWorldPx;
  const c0 = Math.max(0, Math.floor(camX / cw));
  const c1 = Math.min(baked.cols - 1, Math.floor((camX + viewW) / cw));
  const r0 = Math.max(0, Math.floor(camY / cw));
  const r1 = Math.min(baked.rows - 1, Math.floor((camY + viewH) / cw));

  ctx.imageSmoothingEnabled = false;
  for (let cy = r0; cy <= r1; cy++) {
    for (let cx = c0; cx <= c1; cx++) {
      const ch = baked.chunks[cy][cx];
      ctx.drawImage(ch, cx * cw, cy * cw, ch.width * PX_SCALE, ch.height * PX_SCALE);
    }
  }

  // Animated crisp pixel water / magma glints inside visible viewport
  const sCol = Math.max(0, Math.floor(camX / TILE_SIZE));
  const eCol = Math.min(MAP_W - 1, Math.ceil((camX + viewW) / TILE_SIZE));
  const sRow = Math.max(0, Math.floor(camY / TILE_SIZE));
  const eRow = Math.min(MAP_H - 1, Math.ceil((camY + viewH) / TILE_SIZE));
  const phase = Math.floor(time / 280);
  const glintCol = map.id === 'volcano' ? 'rgba(255,240,120,0.68)'
    : map.id === 'abyss' ? 'rgba(232,160,255,0.55)'
    : 'rgba(220,250,255,0.55)';
  ctx.fillStyle = glintCol;
  for (let r = sRow; r <= eRow; r++) {
    for (let c = sCol; c <= eCol; c++) {
      if (map.grid[r][c] !== 3) continue;
      if (((c * 5 + r * 3 + phase) % 5) === 0) {
        const wx = c * TILE_SIZE + ((c * 13 + phase * 6) % 28) + 6;
        const wy = r * TILE_SIZE + ((r * 17 + c * 7) % 28) + 8;
        ctx.fillRect(wx, wy, 10, 2);
        ctx.fillRect(wx + 2, wy - 2, 4, 2);
      }
    }
  }
}

export function drawStructure(ctx, struct, theme, time) {
  const sp = getStructureSprite(struct.kind, theme);
  const cx = (struct.x + struct.w / 2) * TILE_SIZE;
  const footY = (struct.y + struct.h) * TILE_SIZE;
  ctx.imageSmoothingEnabled = false;
  // Long diagonal cast shadow on ground
  if (sp.shadow) {
    ctx.save();
    ctx.globalAlpha = 0.28;
    ctx.drawImage(
      sp.shadow.canvas,
      Math.round(cx + sp.shadow.ox * PX_SCALE),
      Math.round(footY + sp.shadow.oy * PX_SCALE),
      sp.shadow.canvas.width * PX_SCALE,
      sp.shadow.canvas.height * PX_SCALE
    );
    ctx.restore();
  }
  ctx.drawImage(sp.canvas, Math.round(cx - sp.w / 2), Math.round(footY - sp.foot), sp.w, sp.h);

  // Subtle animated forge chimney smoke or sanctuary crystal pulse
  if (struct.kind === 'blacksmith_forge') {
    const t = (time * 0.0012) % 1;
    ctx.save();
    ctx.fillStyle = `rgba(215,210,205,${(1 - t) * 0.45})`;
    ctx.beginPath();
    ctx.arc(cx + sp.w * 0.29 + Math.sin(time * 0.002) * 8, footY - sp.foot + 6 - t * 38, 6 + t * 10, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
}

export function drawTree(ctx, tr, theme) {
  const sp = getTreeSprite(theme, tr.variant);
  ctx.imageSmoothingEnabled = false;
  if (sp.shadow) {
    ctx.save();
    ctx.globalAlpha = 0.30;
    ctx.drawImage(
      sp.shadow.canvas,
      Math.round(tr.x + sp.shadow.ox * PX_SCALE),
      Math.round(tr.y + sp.shadow.oy * PX_SCALE),
      sp.shadow.canvas.width * PX_SCALE,
      sp.shadow.canvas.height * PX_SCALE
    );
    ctx.restore();
  }
  ctx.drawImage(sp.canvas, Math.round(tr.x - sp.cx), Math.round(tr.y - sp.foot), sp.w, sp.h);
}

export function drawProp(ctx, pr, x, y, time, theme = 'town') {
  const sp = getPropSprite(pr.kind, theme);
  ctx.imageSmoothingEnabled = false;
  if (sp.shadow) {
    ctx.save();
    ctx.globalAlpha = 0.28;
    ctx.drawImage(
      sp.shadow.canvas,
      Math.round(x + sp.shadow.ox * PX_SCALE),
      Math.round(y + sp.shadow.oy * PX_SCALE),
      sp.shadow.canvas.width * PX_SCALE,
      sp.shadow.canvas.height * PX_SCALE
    );
    ctx.restore();
  }
  ctx.drawImage(sp.canvas, Math.round(x - sp.w / 2), Math.round(y - sp.foot), sp.w, sp.h);

  // Warm radial lantern / brazier / runestone light bloom
  if (pr.kind === 'lamp' || pr.kind === 'brazier' || pr.kind === 'runestone') {
    const pulse = 0.88 + Math.sin(time * 0.006 + x) * 0.12;
    const rad = (pr.kind === 'brazier' ? 38 : 32) * pulse;
    const gy = y - sp.foot * 0.65;
    const g = ctx.createRadialGradient(x, gy, 2, x, gy, rad);
    if (pr.kind === 'runestone') {
      g.addColorStop(0, 'rgba(110,235,255,0.45)');
      g.addColorStop(1, 'rgba(110,235,255,0)');
    } else {
      g.addColorStop(0, 'rgba(255,212,115,0.48)');
      g.addColorStop(1, 'rgba(255,180,60,0)');
    }
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(x, gy, rad, 0, Math.PI * 2); ctx.fill();
  }
}

// ============================================================================
// 2. HERO, MERCENARIES & NPCS (True HD Pixel-Art from art-chars.js!)
// ============================================================================
export function drawHero(ctx, x, y, size, classId, opts = {}) {
  const cls = CLASSES[classId] || CLASSES.swordsman;
  const pal = opts.palette || cls.palette;
  const tier = opts.tier || 0;
  const look = lookForClass(classId, pal, tier, opts.equipment || null);
  const sheet = getCharacterSheet(look, 1);

  // Determine 4-way facing & 12-pose frame
  const dir = opts.dir || (Math.abs(opts.facing || 1) ? 'side' : 'down');
  const flipLeft = (opts.facing || 1) < 0;
  let pose = 'idle0';
  if (opts.sitting) pose = 'sit';
  else if ((opts.hurtFlash || 0) > 0) pose = 'hurt';
  else if ((opts.attackAnim || 0) > 0.65) pose = 'atk1';
  else if ((opts.attackAnim || 0) > 0.30) pose = 'atk2';
  else if ((opts.attackAnim || 0) > 0.02) pose = 'atk3';
  else if ((opts.castAnim || 0) > 0) pose = 'cast';
  else if ((opts.walkPhase || 0) > 0.01) {
    pose = `walk${Math.floor(opts.walkPhase * 1.1) % 4}`;
  } else {
    pose = Math.floor((opts.time || 0) / 520) % 2 === 0 ? 'idle0' : 'idle1';
  }

  const fr = (pose === 'idle0' && dir === 'down' && Math.floor((opts.time || 0) / 3600) % 7 === 6 && ((opts.time || 0) % 3600) < 160)
    ? sheet.frames.blink
    : pickFrame(sheet, dir, pose, flipLeft);

  const scale = opts.scale || 1.35;
  const dw = Math.round(sheet.w * scale);
  const dh = Math.round(sheet.h * scale);
  const foot = Math.round(sheet.foot * scale);

  // Soft ground contact shadow
  ctx.fillStyle = 'rgba(10,16,30,0.34)';
  ctx.beginPath();
  ctx.ellipse(Math.round(x), Math.round(y + 2), 18, 7, 0, 0, Math.PI * 2);
  ctx.fill();

  // Active Buff Aura Rings underneath feet (Blessing / Kyrie Shield / Tier 3 Ascension!)
  if (opts.hasAtkBuff || tier >= 2) {
    const t = (opts.time || 0) * 0.004;
    ctx.save();
    ctx.strokeStyle = opts.hasAtkBuff ? 'rgba(255,190,72,0.85)' : 'rgba(110,225,255,0.62)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(x, y + 2, 23 + Math.sin(t) * 2, 10, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(fr, Math.round(x - dw / 2), Math.round(y - foot + 4), dw, dh);

  // Kyrie Eleison translucent hexagonal crystal barrier dome
  if (opts.hasShield) {
    ctx.save();
    ctx.strokeStyle = 'rgba(112,232,255,0.88)';
    ctx.fillStyle = 'rgba(92,210,255,0.14)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(x, y - 24, 30, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }
}

export function drawNpc(ctx, x, y, size, npc, time) {
  const look = lookForNpc(npc);
  const sheet = getCharacterSheet(look, 1);
  const pose = Math.floor(time / 640) % 2 === 0 ? 'idle0' : 'idle1';
  const fr = pickFrame(sheet, 'down', pose, false);
  const scale = 1.32;
  const dw = Math.round(sheet.w * scale);
  const dh = Math.round(sheet.h * scale);
  const foot = Math.round(sheet.foot * scale);

  ctx.fillStyle = 'rgba(10,16,30,0.34)';
  ctx.beginPath();
  ctx.ellipse(Math.round(x), Math.round(y + 2), 17, 6.5, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(fr, Math.round(x - dw / 2), Math.round(y - foot + 4), dw, dh);

  // Floating RPG Quest/Shop Indicator Diamond above NPC
  const bob = Math.sin(time * 0.005 + x) * 3;
  const badgeY = y - foot - 10 + bob;
  const badgeCol = npc.role === 'contracts' ? '#ffcf47'
    : npc.role === 'forge' ? '#ff7a45'
    : npc.role === 'shop' ? '#5ae085'
    : npc.role === 'class' ? '#c28aff'
    : '#7cd4ff';
  ctx.save();
  ctx.fillStyle = '#0d1936';
  ctx.strokeStyle = badgeCol;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(x, badgeY, 10, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = badgeCol;
  ctx.font = '900 11px "Plus Jakarta Sans", sans-serif';
  ctx.textAlign = 'center';
  const sym = npc.role === 'contracts' ? '!' : npc.role === 'shop' ? '$' : npc.role === 'forge' ? '⚒' : npc.role === 'inn' ? '♥' : npc.role === 'class' ? '★' : '?';
  ctx.fillText(sym, x, badgeY + 4);
  ctx.restore();
}

// ============================================================================
// 3. 108 HD PIXEL-ART MONSTERS (21 Anatomy Families + Boss Scaling & Auras!)
// ============================================================================
export function drawMonster(ctx, x, y, size, m, opts = {}) {
  const sp = getMonsterSprite(m);
  const speedMs = m.tier === 'boss' ? 210 : 185;
  const fi = opts.attacking ? 3 : Math.floor(((opts.time || 0) + (m.num || 1) * 97) / speedMs) % 3;
  const flipLeft = (opts.facing || 1) < 0;
  let fr = flipLeft ? sp.left[fi] : sp.frames[fi];
  if ((opts.hurtFlash || 0) > 0) fr = flipLeft ? sp.hurtLeft : sp.hurt;

  // Base display magnification: crisp pixel art! Bosses already have higher internal k so scale stays uniform
  const drawScale = 1.28;
  const dw = Math.round(fr.width * drawScale);
  const dh = Math.round(fr.height * drawScale);
  const foot = Math.round(sp.foot * drawScale);
  const floatOff = sp.floats ? Math.sin((opts.time || 0) * 0.006 + m.num) * 5 : 0;

  // Ground shadow
  const shW = Math.max(16, Math.round(dw * 0.34));
  ctx.fillStyle = 'rgba(10,16,30,0.34)';
  ctx.beginPath();
  ctx.ellipse(Math.round(x), Math.round(y + 4), shW, Math.round(shW * 0.36), 0, 0, Math.PI * 2);
  ctx.fill();

  // MVP Boss Golden Rune Circle / Mini-Boss Ring / Enraged Crimson Aura!
  if (m.tier === 'boss' || m.tier === 'miniboss' || opts.enraged) {
    const t = (opts.time || 0) * 0.003;
    const rad = m.tier === 'boss' ? 44 : 30;
    ctx.save();
    ctx.strokeStyle = opts.enraged ? 'rgba(255,68,68,0.92)' : m.tier === 'boss' ? 'rgba(255,212,72,0.88)' : 'rgba(255,152,72,0.75)';
    ctx.lineWidth = opts.enraged ? 3 : 2.2;
    ctx.beginPath();
    ctx.ellipse(x, y + 4, rad + Math.sin(t * 2) * 2.5, rad * 0.42, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(fr, Math.round(x - dw / 2), Math.round(y - foot + 4 + floatOff), dw, dh);

  // Frozen Ice Crystal Block overlay
  if (opts.frozen) {
    ctx.save();
    ctx.fillStyle = 'rgba(130,228,255,0.42)';
    ctx.strokeStyle = 'rgba(220,250,255,0.9)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(Math.round(x - dw * 0.34), Math.round(y - foot * 0.85), Math.round(dw * 0.68), Math.round(foot * 0.88), 6);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }
}

// ============================================================================
// 4. PORING PET, CHEST, WAYSTONE, FOUNTAIN, PORTAL, LOOT & AGGRO BUBBLE
// ============================================================================
let poringFrames = null;
function getPoringFrames() {
  if (poringFrames) return poringFrames;
  const pRamp = ramp('#ff8fb8', { step: 0.09 });
  poringFrames = [0, 1].map((f) => {
    const pc = new PixelCanvas(24, 22, 1);
    const rx = f ? 9.5 : 8.5, ry = f ? 6.8 : 7.8;
    const cy = 19 - ry;
    pc.ball(12, cy, rx, ry, pRamp, { bias: 0.14 });
    pc.fillEllipse(8, cy - 3, 2.2, 1.5, [255, 255, 255], 220);
    pc.rect(9, cy - 1, 2, 3, [40, 20, 35]); pc.px(9, cy - 1, [255, 255, 255]);
    pc.rect(14, cy - 1, 2, 3, [40, 20, 35]); pc.px(14, cy - 1, [255, 255, 255]);
    pc.px(11, cy + 3, [140, 45, 75]); pc.px(12, cy + 3, [140, 45, 75]);
    pc.outline({ amt: 0.3 });
    return pc.toCanvas();
  });
  return poringFrames;
}

export function drawPet(ctx, x, y, time, fetching = false) {
  const frames = getPoringFrames();
  const hop = Math.abs(Math.sin(time * (fetching ? 0.015 : 0.008))) * (fetching ? 8 : 4);
  const fr = frames[hop > 2 ? 0 : 1];
  ctx.fillStyle = 'rgba(10,16,30,0.28)';
  ctx.beginPath(); ctx.ellipse(x, y + 3, 12, 4.5, 0, 0, Math.PI * 2); ctx.fill();
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(fr, Math.round(x - 16), Math.round(y - 24 - hop), 32, 30);
}

let chestSprites = null;
function getChestSprites() {
  if (chestSprites) return chestSprites;
  const woodR = ramp('#9c622b', { step: 0.1 });
  const goldR = ramp('#ebc050', { step: 0.12 });
  const make = (opened) => {
    const pc = new PixelCanvas(28, 26, 1);
    pc.box(3, 10, 22, 13, woodR, { round: 2, grad: true });
    pc.rect(5, 10, 3, 13, goldR[2]); pc.rect(20, 10, 3, 13, goldR[2]);
    if (opened) {
      pc.box(4, 3, 20, 7, woodR, { round: 2 });
      pc.rect(5, 9, 18, 3, [32, 20, 18]);
    } else {
      pc.box(3, 5, 22, 7, woodR, { round: 2, grad: true });
      pc.rect(3, 10, 22, 2, goldR[3]);
      pc.box(12, 9, 4, 5, goldR, { round: 1 });
    }
    pc.outline({ amt: 0.28 });
    return pc.toCanvas();
  };
  chestSprites = { closed: make(false), open: make(true) };
  return chestSprites;
}

export function drawChest(ctx, x, y, opened = false) {
  const sp = getChestSprites();
  ctx.fillStyle = 'rgba(10,16,30,0.32)';
  ctx.beginPath(); ctx.ellipse(x, y + 8, 17, 6, 0, 0, Math.PI * 2); ctx.fill();
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(opened ? sp.open : sp.closed, Math.round(x - 22), Math.round(y - 26), 44, 40);
}

export function drawWaystone(ctx, x, y, time) {
  const hover = Math.sin(time * 0.004) * 5;
  ctx.fillStyle = 'rgba(10,16,30,0.35)';
  ctx.beginPath(); ctx.ellipse(x, y + 10, 22, 8, 0, 0, Math.PI * 2); ctx.fill();
  // Rune plinth
  ctx.fillStyle = '#d8d0be';
  ctx.fillRect(Math.round(x - 16), Math.round(y + 2), 32, 10);
  ctx.strokeStyle = '#6b5e4a'; ctx.lineWidth = 2;
  ctx.strokeRect(Math.round(x - 16), Math.round(y + 2), 32, 10);
  // Glowing floating Kafra Warp Crystal
  const g = ctx.createRadialGradient(x, y - 22 + hover, 2, x, y - 22 + hover, 34);
  g.addColorStop(0, 'rgba(110,235,255,0.62)');
  g.addColorStop(1, 'rgba(110,235,255,0)');
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.arc(x, y - 22 + hover, 34, 0, Math.PI * 2); ctx.fill();

  ctx.beginPath();
  ctx.moveTo(x, y - 44 + hover);
  ctx.lineTo(x + 13, y - 22 + hover);
  ctx.lineTo(x, y - 2 + hover);
  ctx.lineTo(x - 13, y - 22 + hover);
  ctx.closePath();
  ctx.fillStyle = '#4ad2ff';
  ctx.fill();
  ctx.strokeStyle = '#e8fbff';
  ctx.lineWidth = 2;
  ctx.stroke();
}

export function drawShrine(ctx, x, y, time, theme = 'town') {
  const sp = getPropSprite('fountain', theme);
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(sp.canvas, Math.round(x - sp.w / 2), Math.round(y - sp.foot + 10), sp.w, sp.h);
  // Animated sparkling fountain water arcs!
  const t = (time * 0.006) % 1;
  ctx.fillStyle = 'rgba(180,248,255,0.85)';
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2 + time * 0.002;
    const fx = x + Math.cos(a) * (8 + t * 14);
    const fy = y - 62 + Math.sin(t * Math.PI) * -12 + t * 24;
    ctx.fillRect(Math.round(fx), Math.round(fy), 4, 4);
  }
}

export function drawPortal(ctx, x, y, time) {
  const t = time * 0.003;
  ctx.save();
  const g = ctx.createRadialGradient(x, y, 4, x, y, 42);
  g.addColorStop(0, 'rgba(190,248,255,0.92)');
  g.addColorStop(0.55, 'rgba(72,188,255,0.48)');
  g.addColorStop(1, 'rgba(72,150,255,0)');
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.ellipse(x, y, 42, 22, 0, 0, Math.PI * 2); ctx.fill();

  ctx.strokeStyle = '#ffec99';
  ctx.lineWidth = 2.5;
  ctx.beginPath(); ctx.ellipse(x, y, 28 + Math.sin(t * 2) * 3, 13, 0, 0, Math.PI * 2); ctx.stroke();

  // Rising warp light motes
  ctx.fillStyle = '#e6fbff';
  for (let i = 0; i < 6; i++) {
    const ph = ((time * 0.001 + i * 0.17) % 1);
    const mx = x + Math.cos(i * 1.1 + t) * 18;
    const my = y - ph * 46;
    ctx.globalAlpha = 1 - ph;
    ctx.fillRect(Math.round(mx - 2), Math.round(my - 2), 4, 4);
  }
  ctx.restore();
}

export function drawGatherNode(ctx, x, y, time) {
  const pulse = 0.8 + Math.sin(time * 0.005 + x) * 0.2;
  ctx.fillStyle = 'rgba(10,16,30,0.32)';
  ctx.beginPath(); ctx.ellipse(x, y + 6, 16, 6, 0, 0, Math.PI * 2); ctx.fill();
  ctx.save();
  const g = ctx.createRadialGradient(x, y - 6, 2, x, y - 6, 26 * pulse);
  g.addColorStop(0, 'rgba(120,255,196,0.55)');
  g.addColorStop(1, 'rgba(120,255,196,0)');
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.arc(x, y - 6, 26 * pulse, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#5ee8a8';
  ctx.strokeStyle = '#154732';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(x - 10, y + 4); ctx.lineTo(x - 6, y - 14); ctx.lineTo(x + 2, y - 4);
  ctx.lineTo(x + 8, y - 16); ctx.lineTo(x + 12, y + 4); ctx.closePath();
  ctx.fill(); ctx.stroke();
  ctx.restore();
}

export function drawGroundLoot(ctx, drop, time) {
  const bob = Math.sin(time * 0.008 + drop.x) * 3;
  const col = drop.kind === 'silver' ? '#ffd859' : (RARITIES[drop.rarity]?.color || '#ffffff');
  ctx.save();
  // Vertical rarity beam for Rare / Epic / Legendary / Card drops!
  if (drop.kind !== 'silver' && (drop.rarity === 'rare' || drop.rarity === 'epic' || drop.rarity === 'legendary' || drop.isCard)) {
    const grad = ctx.createLinearGradient(drop.x, drop.y - 54, drop.x, drop.y + 4);
    grad.addColorStop(0, 'rgba(255,255,255,0)');
    grad.addColorStop(1, col);
    ctx.globalAlpha = 0.55;
    ctx.fillStyle = grad;
    ctx.fillRect(Math.round(drop.x - 5), Math.round(drop.y - 54), 10, 58);
    ctx.globalAlpha = 1;
  }
  ctx.fillStyle = 'rgba(0,0,0,0.35)';
  ctx.beginPath(); ctx.ellipse(drop.x, drop.y + 5, 9, 4, 0, 0, Math.PI * 2); ctx.fill();
  if (drop.kind === 'silver') {
    ctx.fillStyle = '#f5c542';
    ctx.strokeStyle = '#5c3806';
    ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.arc(drop.x, drop.y - 2 + bob, 6, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#fff5bf';
    ctx.fillRect(Math.round(drop.x - 2), Math.round(drop.y - 4 + bob), 2, 2);
  } else {
    // Treasure pouch / Monster Card!
    ctx.fillStyle = drop.isCard ? '#ffe8a3' : '#965828';
    ctx.strokeStyle = col;
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.roundRect(Math.round(drop.x - 7), Math.round(drop.y - 9 + bob), 14, 13, 3); ctx.fill(); ctx.stroke();
    ctx.fillStyle = col;
    ctx.fillRect(Math.round(drop.x - 3), Math.round(drop.y - 5 + bob), 6, 4);
  }
  ctx.restore();
}

export function drawAggroBubble(ctx, x, y, time) {
  const bob = Math.sin(time * 0.02) * 2;
  ctx.save();
  ctx.fillStyle = '#fff8f0';
  ctx.strokeStyle = '#241418';
  ctx.lineWidth = 2;
  ctx.beginPath(); ctx.roundRect(x - 11, y - 11 + bob, 22, 18, 6); ctx.fill(); ctx.stroke();
  // Classic RO red comic anger mark!
  ctx.strokeStyle = '#e62e3d';
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.moveTo(x - 5, y - 6 + bob); ctx.quadraticCurveTo(x - 2, y - 3 + bob, x - 5, y + 1 + bob);
  ctx.moveTo(x + 5, y - 6 + bob); ctx.quadraticCurveTo(x + 2, y - 3 + bob, x + 5, y + 1 + bob);
  ctx.moveTo(x - 3, y - 7 + bob); ctx.quadraticCurveTo(x, y - 4 + bob, x + 3, y - 7 + bob);
  ctx.moveTo(x - 3, y + 3 + bob); ctx.quadraticCurveTo(x, y + bob, x + 3, y + 3 + bob);
  ctx.stroke();
  ctx.restore();
}

// ============================================================================
// 5. PORTRAIT & BESTIARY DATA URLS (Powered by HD Pixel-Art Engines!)
// ============================================================================
export function renderHeroPortraitUrl(classId, customPalette = null, size = 64, tier = 0, equipment = null) {
  const cls = CLASSES[classId] || CLASSES.swordsman;
  const look = lookForClass(classId, customPalette || cls.palette, tier, equipment);
  return portraitDataUrl(look, size, '#1c3366');
}

export function renderMonsterDataUrl(m, size = 72) {
  return monsterThumbUrl(m, size);
}
