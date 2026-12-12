// Valoria Online v4 — HD Pixel-Art Icon Foundry
// Generates crisp 32x32 pixel-art icons for Top Menu, Action Medallions, Items, Cards, Skills & Buffs.

import { PixelCanvas, ramp, makeCanvas } from './pixel.js';

const iconCache = new Map();

function paintIcon(key, fn, size = 32) {
  const cKey = `${key}|${size}`;
  if (iconCache.has(cKey)) return iconCache.get(cKey);
  const pc = new PixelCanvas(size, size, 1);
  fn(pc);
  pc.outline({ amt: 0.28 });
  const c = pc.toCanvas();
  const out = makeCanvas(size * 2, size * 2);
  const ctx = out.getContext('2d');
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(c, 0, 0, size * 2, size * 2);
  const url = out.toDataURL();
  iconCache.set(cKey, url);
  return url;
}

const R_GOLD   = ramp('#ebb848', { step: 0.12 });
const R_STEEL  = ramp('#b6c4d8', { step: 0.13 });
const R_DARK   = ramp('#434d63', { step: 0.11 });
const R_RED    = ramp('#e03b43', { step: 0.12 });
const R_BLUE   = ramp('#338ef2', { step: 0.12 });
const R_CYAN   = ramp('#5be0ff', { step: 0.12 });
const R_GREEN  = ramp('#39b864', { step: 0.12 });
const R_PURPLE = ramp('#9855eb', { step: 0.12 });
const R_LEATH  = ramp('#995b2a', { step: 0.11 });
const R_WOOD   = ramp('#8c5a30', { step: 0.11 });
const R_PARCH  = ramp('#f2e2be', { step: 0.08 });
const R_SKIN   = ramp('#f5cba3', { step: 0.08 });
const R_WHITE  = ramp('#f4f1ea', { step: 0.07 });
const R_ORANGE = ramp('#f57e2a', { step: 0.12 });

const ELEM_RAMPS = {
  physical: R_STEEL,
  fire: R_ORANGE,
  ice: R_CYAN,
  lightning: R_GOLD,
  nature: R_GREEN,
  holy: R_PARCH,
  dark: R_PURPLE,
  poison: ramp('#7ad938', { step: 0.12 })
};

// ============================================================================
// HUD TOP-RIGHT MENU EMBLEMS (Matching Lumivara/RO Painted-Pixel Style)
// ============================================================================
const HUD_PAINTERS = {
  stats(pc) {
    // Chibi red-haired hero bust with golden collar
    pc.ball(16, 25, 10, 6, R_BLUE);
    pc.box(10, 22, 12, 3, R_GOLD, { round: 1 });
    pc.ball(16, 15, 8.5, 7.5, R_SKIN, { spec: false });
    pc.ball(16, 11, 9.5, 6.5, R_RED, { clipFn: (u, v) => v < 0.25 });
    for (let i = -2; i <= 2; i++) {
      pc.poly([[16 + i * 3 - 2, 8], [16 + i * 3 + 0.5, 3 + Math.abs(i)], [16 + i * 3 + 2, 8]], R_RED[i < 0 ? 3 : 2]);
    }
    pc.rect(11, 14, 3, 4, [38, 22, 32]); pc.px(11, 14, [255, 255, 255]); pc.px(12, 16, R_BLUE[3]);
    pc.rect(18, 14, 3, 4, [38, 22, 32]); pc.px(18, 14, [255, 255, 255]); pc.px(19, 16, R_BLUE[3]);
    pc.rect(15, 19, 2, 1, R_SKIN[0]);
  },
  skills(pc) {
    // Radiant golden spellbook + arcane star
    pc.box(5, 7, 22, 19, R_BLUE, { round: 2, grad: true });
    pc.box(7, 9, 18, 15, R_PARCH, { round: 1 });
    pc.rect(15, 9, 2, 15, R_LEATH[1]);
    pc.line(9, 13, 13, 13, R_LEATH[2], 1); pc.line(9, 17, 13, 17, R_LEATH[2], 1);
    pc.line(19, 13, 23, 13, R_LEATH[2], 1); pc.line(19, 17, 23, 17, R_LEATH[2], 1);
    // Floating starburst jewel above book
    pc.poly([[16, 2], [18.5, 9], [25, 11], [18.5, 13], [16, 20], [13.5, 13], [7, 11], [13.5, 9]], R_GOLD[3]);
    pc.ball(16, 11, 3.2, 3.2, R_CYAN, { bias: 0.2 });
    pc.px(15, 10, [255, 255, 255]);
  },
  class(pc) {
    // Royal winged knight crest + wizard hat emblem
    pc.poly([[16, 3], [27, 8], [26, 20], [16, 29], [6, 20], [5, 8]], (x, y) => R_BLUE[y < 14 ? 3 : 2]);
    pc.line(16, 4, 26, 8, R_GOLD[3], 2); pc.line(26, 8, 25, 20, R_GOLD[2], 2);
    pc.line(25, 20, 16, 28, R_GOLD[2], 2); pc.line(16, 28, 7, 20, R_GOLD[1], 2);
    pc.line(7, 20, 6, 8, R_GOLD[3], 2); pc.line(6, 8, 16, 4, R_GOLD[4], 2);
    // Crossed sword & gem inside shield
    pc.line(11, 21, 21, 10, R_STEEL[4], 2);
    pc.line(21, 21, 11, 10, R_STEEL[3], 2);
    pc.ball(16, 15, 3, 3, R_GOLD, { bias: 0.15 });
    pc.px(15, 14, [255, 255, 255]);
  },
  contracts(pc) {
    // Rolled parchment quest scroll with red wax seal
    pc.box(7, 4, 18, 24, R_PARCH, { round: 2, grad: true });
    pc.box(5, 4, 22, 4, R_WOOD, { round: 2 });
    pc.box(5, 24, 22, 4, R_WOOD, { round: 2 });
    pc.rect(10, 11, 12, 2, R_LEATH[1]);
    pc.rect(10, 15, 10, 2, R_LEATH[1]);
    pc.rect(10, 19, 7, 2, R_LEATH[1]);
    pc.ball(22, 21, 4.2, 4.2, R_RED);
    pc.px(21, 20, R_GOLD[4]);
  },
  bag(pc) {
    // Classic brown leather adventurer satchel with golden clasp
    pc.line(11, 10, 16, 4, R_LEATH[1], 2.5);
    pc.line(21, 10, 16, 4, R_LEATH[2], 2.5);
    pc.ball(16, 19, 11, 10, R_LEATH, { bias: 0.05 });
    pc.box(6, 11, 20, 7, R_LEATH, { round: 3, grad: true });
    pc.rect(6, 17, 20, 2, R_LEATH[0]);
    pc.box(13, 15, 6, 6, R_GOLD, { round: 1 });
    pc.rect(15, 17, 2, 2, R_LEATH[0]);
  },
  codex(pc) {
    // Crimson gilded monster bestiary tome
    pc.box(6, 4, 20, 24, R_RED, { round: 2, grad: true });
    pc.rect(8, 4, 3, 24, R_RED[0]);
    pc.rect(6, 4, 20, 2, R_GOLD[3]); pc.rect(6, 26, 20, 2, R_GOLD[2]);
    pc.rect(24, 4, 2, 24, R_PARCH[3]);
    // Golden dragon crest
    pc.ball(17, 16, 5.5, 5.5, R_GOLD);
    pc.ball(17, 16, 2.8, 2.8, R_RED);
    pc.px(16, 15, R_GOLD[4]);
  },
  bot(pc) {
    // Cute bronze/azure clockwork Auto-Bot automaton head (like Screenshot 1!)
    pc.line(16, 3, 16, 8, R_GOLD[3], 2);
    pc.ball(16, 3.5, 2.4, 2.4, R_CYAN, { bias: 0.25 });
    pc.box(6, 9, 20, 17, R_STEEL, { round: 4, grad: true });
    pc.box(4, 14, 3, 7, R_GOLD, { round: 1 });
    pc.box(25, 14, 3, 7, R_GOLD, { round: 1 });
    pc.box(9, 13, 14, 7, R_DARK, { round: 2 });
    pc.ball(13, 16.5, 2.3, 2.3, R_CYAN, { bias: 0.25 });
    pc.ball(19, 16.5, 2.3, 2.3, R_CYAN, { bias: 0.25 });
    pc.rect(11, 22, 10, 2, R_GOLD[3]);
  },
  forge(pc) {
    // Dwarven anvil + glowing golden forge hammer
    pc.poly([[4, 16], [28, 16], [24, 22], [8, 22]], R_STEEL[2]);
    pc.rect(4, 16, 24, 2, R_STEEL[4]);
    pc.box(10, 22, 12, 5, R_DARK, { round: 1 });
    pc.box(7, 26, 18, 3, R_DARK, { round: 1 });
    // Hammer striking spark
    pc.line(18, 15, 27, 6, R_WOOD[2], 2.5);
    pc.box(11, 6, 9, 6, R_GOLD, { round: 1, grad: true });
    pc.px(15, 14, R_ORANGE[4]); pc.px(12, 13, R_GOLD[4]); pc.px(19, 13, [255, 255, 255]);
  },
  shop(pc) {
    // Royal golden merchant crown & ruby jewel (like Premium/Shop icon in Screenshot 1!)
    pc.poly([[5, 23], [4, 10], [10, 15], [16, 6], [22, 15], [28, 10], [27, 23]], (x, y) => R_GOLD[y < 14 ? 3 : 2]);
    pc.box(5, 22, 22, 5, R_GOLD, { round: 1, grad: true });
    pc.ball(16, 18, 3, 3, R_RED, { bias: 0.15 });
    pc.px(15, 17, [255, 255, 255]);
    pc.ball(9, 19, 1.8, 1.8, R_CYAN);
    pc.ball(23, 19, 1.8, 1.8, R_CYAN);
    pc.ball(16, 6, 2, 2, R_GOLD);
  },
  saves(pc) {
    // 4-Gem Mosaic (exact Reference Screenshot 1/2/3 "More" icon!)
    const gems = [[6, 6, R_RED], [18, 6, R_BLUE], [6, 18, R_GREEN], [18, 18, R_GOLD]];
    for (const [gx, gy, R] of gems) {
      pc.box(gx, gy, 10, 10, R_GOLD, { round: 2 });
      pc.box(gx + 1.5, gy + 1.5, 7, 7, R, { round: 1, grad: true });
      pc.px(gx + 3, gy + 3, [255, 255, 255]);
    }
  }
};

export function hudIconUrl(key) {
  return paintIcon(`hud_${key}`, HUD_PAINTERS[key] || HUD_PAINTERS.saves, 32);
}

// ============================================================================
// ITEM & EQUIPMENT & CARD PIXEL ART ICONS
// ============================================================================
function paintItem(pc, item) {
  const id = item.id || '';
  const type = item.type || 'material';
  const slot = item.slot || '';
  const rColor = item.rarity === 'legendary' ? R_GOLD : item.rarity === 'epic' ? R_PURPLE
    : item.rarity === 'rare' ? R_BLUE : item.rarity === 'uncommon' ? R_GREEN : R_STEEL;

  if (type === 'card') {
    // Classic RO Monster Card with gilded border & portrait gem!
    pc.box(5, 3, 22, 26, R_GOLD, { round: 2, grad: true });
    pc.box(7, 5, 18, 22, R_PARCH, { round: 1 });
    pc.box(9, 7, 14, 12, ELEM_RAMPS[item.element] || R_PURPLE, { round: 1, grad: true });
    pc.ball(16, 13, 4.2, 4.2, rColor, { bias: 0.15 });
    pc.px(15, 11, [255, 255, 255]);
    pc.rect(9, 21, 14, 2, R_LEATH[2]);
    pc.rect(11, 24, 10, 1, R_LEATH[1]);
    return;
  }

  if (type === 'consumable') {
    if (id.includes('fly_wing')) {
      pc.poly([[6, 24], [9, 11], [17, 6], [26, 6], [23, 14], [17, 17], [22, 21], [13, 24]], (x, y) => R_WHITE[y < 14 ? 4 : 2]);
      pc.line(9, 17, 23, 9, R_CYAN[3], 1.5);
      return;
    }
    if (id.includes('return_scroll')) {
      pc.ball(10, 13, 6.5, 5.5, R_GOLD); pc.ball(22, 13, 6.5, 5.5, R_GOLD);
      pc.ball(11, 21, 4.5, 4.5, R_ORANGE); pc.ball(21, 21, 4.5, 4.5, R_ORANGE);
      pc.cyl(15, 9, 2.5, 14, R_LEATH);
      pc.px(9, 12, [255, 255, 255]); pc.px(21, 12, [255, 255, 255]);
      return;
    }
    if (id.includes('antidote')) {
      pc.ball(13, 18, 6, 8, R_GREEN); pc.ball(20, 15, 6, 8, R_GREEN);
      pc.line(16, 26, 16, 11, R_GREEN[4], 1.5);
      return;
    }
    if (id.includes('respec')) {
      pc.poly([[16, 3], [25, 14], [16, 28], [7, 14]], (x, y) => R_PURPLE[x < 16 ? 3 : 2]);
      pc.poly([[16, 6], [21, 14], [16, 24], [11, 14]], R_CYAN[3]);
      pc.px(14, 11, [255, 255, 255]);
      return;
    }
    // Potion Flask (Red / Orange / White / Yggdrasil / Blue / Tonic)
    const potR = id.includes('hp_pot_m') ? R_ORANGE
      : id.includes('hp_pot_l') ? R_WHITE
      : id.includes('hp_pot_max') ? R_GOLD
      : id.includes('mp_pot') ? R_BLUE
      : id.includes('tonic_atk') ? R_ORANGE
      : id.includes('tonic_def') ? R_STEEL
      : id.includes('tonic_spd') ? R_GREEN
      : R_RED;
    pc.box(13, 4, 6, 4, R_WOOD, { round: 1 });
    pc.box(12, 7, 8, 4, R_STEEL, { round: 1 });
    pc.ball(16, 19, 9, 9.5, potR, { bias: 0.1 });
    pc.fillEllipse(12.5, 15.5, 2.5, 3.5, [255, 255, 255], 190);
    return;
  }

  if (type === 'material') {
    if (id.includes('stone_enh') || id.includes('stone_bless')) {
      const stR = id.includes('bless') ? R_GOLD : R_CYAN;
      pc.poly([[16, 3], [26, 12], [22, 27], [10, 27], [6, 12]], (x, y) => stR[x < 15 ? 3 : 2]);
      pc.poly([[16, 5], [22, 12], [16, 24], [10, 12]], stR[4]);
      pc.px(14, 10, [255, 255, 255]);
      return;
    }
    const mR = id.includes('slime') ? R_GREEN : id.includes('crystal') ? R_CYAN
      : id.includes('sunruby') ? R_RED : id.includes('frost') ? R_BLUE
      : id.includes('obsidian') ? R_ORANGE : id.includes('abyss') ? R_PURPLE : R_LEATH;
    pc.ball(16, 17, 9.5, 9, mR, { bias: 0.14 });
    pc.fillEllipse(12, 13, 2.6, 2, [255, 255, 255], 200);
    return;
  }

  // EQUIPMENT
  if (slot === 'weapon') {
    if (id.includes('staff') || id.includes('scepter')) {
      pc.line(7, 26, 22, 10, R_WOOD[2], 3);
      pc.ball(23, 9, 5.2, 5.2, rColor, { bias: 0.22 });
      pc.px(21, 7, [255, 255, 255]);
    } else if (id.includes('bow')) {
      for (let i = 0; i <= 14; i++) {
        const t = -1 + (i / 14) * 2;
        pc.fillEllipse(18 - (1 - t * t) * 9, 16 + t * 11, 1.8, 1.8, rColor[i < 7 ? 3 : 2]);
      }
      pc.line(18, 5, 18, 27, R_WHITE[3], 1);
      pc.line(8, 16, 25, 16, R_GOLD[3], 1.5);
    } else if (id.includes('dagg')) {
      pc.line(7, 25, 12, 20, R_LEATH[2], 3);
      pc.line(10, 17, 15, 22, R_GOLD[3], 2);
      pc.line(13, 19, 25, 7, rColor[3], 3.2);
      pc.line(13, 18, 24, 7, [255, 255, 255], 1);
    } else if (id.includes('axe')) {
      pc.line(8, 26, 22, 10, R_WOOD[2], 2.5);
      pc.poly([[16, 6], [27, 7], [26, 18], [17, 16]], rColor[2]);
      pc.line(26, 7, 25, 18, rColor[4], 1.5);
    } else if (id.includes('mace')) {
      pc.line(8, 26, 19, 15, R_WOOD[2], 3);
      pc.ball(22, 11, 5.5, 5.5, R_GOLD);
      pc.ball(22, 11, 2.2, 2.2, R_CYAN);
    } else {
      // Sword / Greatsword / Runeblade
      pc.line(6, 26, 11, 21, R_LEATH[2], 3);
      pc.line(8, 17, 15, 24, R_GOLD[3], 2.5);
      pc.line(12, 20, 26, 6, rColor[3], 3.8);
      pc.line(12, 19, 25, 6, [255, 255, 255], 1.2);
    }
  } else if (slot === 'offhand') {
    if (id.includes('tome')) {
      pc.box(7, 5, 18, 22, rColor, { round: 2, grad: true });
      pc.rect(9, 5, 2, 22, R_GOLD[3]);
      pc.ball(17, 16, 3.5, 3.5, R_GOLD);
    } else if (id.includes('orb')) {
      pc.ball(16, 16, 9.5, 9.5, rColor, { bias: 0.2 });
      pc.fillEllipse(12, 12, 3, 2.2, [255, 255, 255], 210);
    } else {
      pc.poly([[16, 4], [26, 8], [25, 20], [16, 28], [7, 20], [6, 8]], (x, y) => rColor[x < 16 ? 3 : 2]);
      pc.line(16, 7, 16, 24, R_GOLD[3], 2);
      pc.line(10, 14, 22, 14, R_GOLD[3], 2);
    }
  } else if (slot === 'helmet') {
    if (id.includes('crown') || id.includes('diadem')) {
      pc.poly([[6, 23], [5, 11], [11, 16], [16, 7], [21, 16], [27, 11], [26, 23]], R_GOLD[3]);
      pc.ball(16, 19, 2.5, 2.5, rColor);
    } else if (id.includes('hat')) {
      pc.poly([[8, 22], [18, 4], [24, 22]], rColor[2]);
      pc.fillEllipse(16, 22, 12, 3.5, rColor[1]);
      pc.rect(9, 19, 14, 2, R_GOLD[3]);
    } else {
      pc.ball(16, 16, 10, 9.5, rColor);
      pc.rect(10, 16, 12, 3, R_DARK[0]);
      pc.rect(15, 7, 2, 13, R_GOLD[3]);
    }
  } else if (slot === 'armor') {
    pc.box(8, 7, 16, 19, rColor, { round: 3, grad: true });
    pc.ball(7, 10, 4.5, 4, rColor); pc.ball(25, 10, 4.5, 4, rColor);
    pc.rect(8, 19, 16, 3, R_LEATH[2]);
    pc.rect(14, 19, 4, 3, R_GOLD[3]);
  } else if (slot === 'boots') {
    pc.box(10, 7, 9, 14, rColor, { round: 2, grad: true });
    pc.box(10, 18, 15, 8, rColor, { round: 2, grad: true });
    pc.rect(10, 7, 9, 2, R_GOLD[3]);
  } else {
    // Accessory (Ring / Amulet)
    pc.ball(16, 18, 9, 8.5, R_GOLD);
    pc.fillEllipse(16, 18, 5, 4.5, [0, 0, 0], 0);
    pc.ball(16, 10, 4.5, 4.5, rColor, { bias: 0.25 });
    pc.px(14.5, 8.5, [255, 255, 255]);
  }
}

export function itemIconUrl(item) {
  if (!item) return hudIconUrl('bag');
  return paintIcon(`item_${item.id}`, (pc) => paintItem(pc, item), 32);
}

// ============================================================================
// SKILL ICON FOUNDRY (Crisp 32x32 Elemental & Combat Badges for Hotbar & Tree)
// ============================================================================
export function skillIconUrl(skill) {
  if (!skill) return hudIconUrl('skills');
  return paintIcon(`sk_${skill.id}`, (pc) => {
    const R = ELEM_RAMPS[skill.element] || R_GOLD;
    // Soft glowing elemental crest backdrop
    pc.ball(16, 16, 12.5, 12.5, R, { bias: -0.08, spec: false });
    pc.ball(16, 16, 9.5, 9.5, R_DARK, { bias: -0.25, spec: false });

    const id = skill.id || '';
    if (skill.target === 'self' && skill.healPct) {
      // Sacred Healing Cross + sparkles
      pc.box(13, 6, 6, 20, R_GREEN, { round: 1 });
      pc.box(6, 13, 20, 6, R_GREEN, { round: 1 });
      pc.px(15, 8, [255, 255, 255]);
    } else if (skill.target === 'self' && skill.shieldPct) {
      pc.poly([[16, 5], [25, 9], [24, 20], [16, 27], [8, 20], [7, 9]], R_CYAN[3]);
      pc.poly([[16, 9], [21, 11], [20, 19], [16, 23], [12, 19], [11, 11]], R_WHITE[3]);
    } else if (skill.target === 'self') {
      // Upward Aura Arrows / Buff Flame
      pc.poly([[16, 5], [24, 15], [19, 15], [19, 26], [13, 26], [13, 15], [8, 15]], R[3]);
      pc.px(16, 8, [255, 255, 255]);
    } else if (id.includes('fire') || id.includes('meteor') || id.includes('flame')) {
      pc.ball(16, 18, 8, 8.5, R_ORANGE, { bias: 0.15 });
      pc.poly([[10, 16], [16, 4], [22, 16]], R_GOLD[3]);
      pc.ball(16, 19, 4, 4.5, R_GOLD, { bias: 0.3 });
    } else if (id.includes('ice') || id.includes('bliz') || id.includes('frost')) {
      for (let i = 0; i < 4; i++) {
        const a = (i * Math.PI) / 4;
        pc.line(16 - Math.cos(a) * 10, 16 - Math.sin(a) * 10, 16 + Math.cos(a) * 10, 16 + Math.sin(a) * 10, R_CYAN[4], 2);
      }
      pc.ball(16, 16, 3.5, 3.5, R_WHITE);
    } else if (id.includes('bolt') || id.includes('arc') || skill.element === 'lightning') {
      pc.poly([[18, 4], [9, 17], [16, 17], [13, 28], [23, 14], [16, 14]], R_GOLD[4]);
      pc.line(18, 5, 11, 16, [255, 255, 255], 1);
    } else if (id.includes('rg_') || id.includes('arrow')) {
      pc.line(6, 25, 25, 6, R[3], 2.5);
      pc.poly([[26, 5], [18, 6], [25, 13]], R_WHITE[4]);
      pc.line(7, 20, 12, 25, R_GOLD[3], 2);
    } else if (id.includes('as_') || skill.blink) {
      // Twin shadow daggers / cross slash
      pc.line(7, 25, 25, 7, R_PURPLE[4], 3);
      pc.line(7, 7, 25, 25, R_RED[3], 2.5);
      pc.px(16, 16, [255, 255, 255]);
    } else if (skill.element === 'holy') {
      pc.poly([[16, 4], [19, 13], [28, 16], [19, 19], [16, 28], [13, 19], [4, 16], [13, 13]], R_GOLD[4]);
      pc.ball(16, 16, 3, 3, R_WHITE);
    } else {
      // Sweeping sword arc
      pc.line(7, 24, 24, 7, R_STEEL[4], 3.5);
      pc.line(10, 26, 26, 10, R[3], 2);
      pc.line(7, 19, 13, 25, R_GOLD[3], 2.5);
    }
  }, 32);
}

// ============================================================================
// ACTION WHEEL PIXEL ICONS (Potion / Wing / Dash / Swords / Ultimate)
// ============================================================================
export function actionIconUrl(kind) {
  const map = {
    hp: { id: 'hp_pot_s', type: 'consumable' },
    mp: { id: 'mp_pot_s', type: 'consumable' },
    fly: { id: 'fly_wing', type: 'consumable' },
    bfly: { id: 'return_scroll', type: 'consumable' }
  };
  if (map[kind]) return itemIconUrl(map[kind]);
  return paintIcon(`act_${kind}`, (pc) => {
    if (kind === 'atk' || kind === 'auto') {
      // Crossed Golden / Steel Broadswords
      pc.line(7, 25, 25, 7, R_STEEL[4], 3.2);
      pc.line(25, 25, 7, 7, R_STEEL[3], 3.2);
      pc.line(6, 19, 13, 26, R_GOLD[3], 2.5);
      pc.line(26, 19, 19, 26, R_GOLD[3], 2.5);
      if (kind === 'auto') pc.ball(16, 16, 3.5, 3.5, R_GOLD, { bias: 0.2 });
    } else if (kind === 'ult') {
      // Fiery Demon/Crown Skull Burst (like F1 Ultimate in Screenshot 1!)
      pc.poly([[16, 3], [20, 11], [29, 13], [22, 19], [24, 28], [16, 23], [8, 28], [10, 19], [3, 13], [12, 11]], R_GOLD[3]);
      pc.ball(16, 16, 6, 6, R_ORANGE, { bias: 0.15 });
      pc.ball(16, 16, 3, 3, R_WHITE);
    } else if (kind === 'dash') {
      pc.line(7, 9, 15, 16, R_CYAN[4], 3.5); pc.line(15, 16, 7, 23, R_CYAN[4], 3.5);
      pc.line(16, 9, 24, 16, R_WHITE[4], 3.5); pc.line(24, 16, 16, 23, R_WHITE[4], 3.5);
    }
  }, 32);
}
