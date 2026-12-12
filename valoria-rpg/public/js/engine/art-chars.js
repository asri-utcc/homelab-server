// Valoria Online v4 — HD Pixel-Art Chibi Character Generator
// Heroes, mercenaries, NPCs and humanoid monsters are painted pixel-by-pixel with lit
// primitives, hue-shifted ramps and selective outlines, in 3 facings × 12 poses.

import { PixelCanvas, ramp, hexToRgb, lighten, flipCanvasX, makeCanvas } from './pixel.js';

export const FW = 48;
export const FH = 60;
export const FOOT = 54; // feet baseline inside frame
const CX = 24;

// Pose table (index → pose)
export const POSES = {
  idle0: 0, idle1: 1, walk0: 2, walk1: 3, walk2: 4, walk3: 5,
  atk1: 6, atk2: 7, atk3: 8, cast: 9, sit: 10, hurt: 11
};
const POSE_LIST = [
  { bob: 0 }, { bob: 1, breathe: 1 },
  { walk: 0 }, { walk: 1, bob: -1 }, { walk: 2 }, { walk: 3, bob: -1 },
  { atk: 1 }, { atk: 2 }, { atk: 3 },
  { cast: 1 }, { sit: 1 }, { hurt: 1 }
];
const DIRS = ['down', 'up', 'side'];

const SKIN = '#f6cfaa';

// ---------------------------------------------------------------------------
// Class & NPC looks
// ---------------------------------------------------------------------------
export const CLASS_LOOKS = {
  swordsman: { outfit: 'plate', hairStyle: 'spiky', headgear: 'none', weapon: 'sword', eyes: '#3d7fe0', capeOn: true, pants: '#3b3550', boots: '#6e4a2c' },
  mage:      { outfit: 'robe', hairStyle: 'long', headgear: 'wizard', weapon: 'staff', eyes: '#7d5cff', capeOn: false, pants: '#2a2645', boots: '#3d2a4a' },
  ranger:    { outfit: 'tunic', hairStyle: 'pony', headgear: 'feather', weapon: 'bow', eyes: '#3fae5a', capeOn: true, pants: '#5a4430', boots: '#5b3d22', quiver: true },
  assassin:  { outfit: 'rogue', hairStyle: 'messy', headgear: 'bandana', weapon: 'dagger', eyes: '#e0466e', capeOn: false, pants: '#26233a', boots: '#2b2533', scarf: true },
  cleric:    { outfit: 'priest', hairStyle: 'bob', headgear: 'biretta', weapon: 'mace', eyes: '#2fa3d8', capeOn: false, pants: '#e8e1cf', boots: '#8a6a3a' },
  spellblade:{ outfit: 'runecoat', hairStyle: 'swept', headgear: 'circlet', weapon: 'runeblade', eyes: '#2fd4e0', capeOn: false, pants: '#28333f', boots: '#3c3226' }
};

export const NPC_LOOKS = {
  contracts: { outfit: 'dress',    hairStyle: 'long',  headgear: 'circlet', weapon: 'none',   eyes: '#2b7de9', skin: '#f7d5b4', hair: '#b83c2e', cloth: '#1f4488', cloth2: '#2d5ab0', trim: '#f2c95c', gem: '#66e0ff', cape: '#163066' },
  forge:     { outfit: 'apron',    hairStyle: 'short', headgear: 'headband',weapon: 'hammer', eyes: '#c95a2b', skin: '#e8b88a', hair: '#523420', cloth: '#6b3a24', cloth2: '#5a5048', trim: '#e8a23b', beard: '#523420', mustache: '#523420' },
  shop:      { outfit: 'kafra',    hairStyle: 'long',  headgear: 'headband',weapon: 'none',   eyes: '#3898e0', skin: '#fae0c6', hair: '#3b6cd4', cloth: '#254a96', cloth2: '#f4efe6', trim: '#f4cf66' },
  inn:       { outfit: 'apron',    hairStyle: 'short', headgear: 'none',    weapon: 'none',   eyes: '#488a4f', skin: '#f4cba4', hair: '#9a6838', cloth: '#8c5a2e', cloth2: '#3f6e49', trim: '#e8bc55', mustache: '#8a5c30' },
  class:     { outfit: 'sage',     hairStyle: 'long',  headgear: 'wizard',  weapon: 'staff',  eyes: '#9a6bff', skin: '#f5d6bc', hair: '#e4e8f5', cloth: '#392673', cloth2: '#24184a', trim: '#f0c85a', gem: '#7ce8ff', beard: '#dde2f0' },
  talk:      { outfit: 'plate',    hairStyle: 'spiky', headgear: 'helm',    weapon: 'spear',  eyes: '#2f6ed4', skin: '#f0c8a0', hair: '#5e4026', cloth: '#244a96', cloth2: '#b0bccd', trim: '#ecc050', cape: '#244a96', pauldrons: true }
};

export function lookForNpc(npc) {
  return NPC_LOOKS[npc?.role] || NPC_LOOKS.talk;
}

export function lookForClass(classId, palette, tier = 0, equipment = null) {
  const base = CLASS_LOOKS[classId] || CLASS_LOOKS.swordsman;
  const pal = palette || {};
  const look = {
    ...base,
    skin: pal.skin || SKIN,
    hair: pal.hair || '#4a3220',
    cloth: pal.cloak || '#c43232',
    cloth2: pal.armor || '#96a2b4',
    trim: pal.trim || '#ebc055',
    cape: base.capeOn ? (pal.cloak || '#c43232') : null,
    gem: pal.trim || '#78dbff',
    tier
  };
  // Tier visual evolution (RO 2nd/3rd job elegance!)
  if (tier >= 1) {
    look.pauldrons = true;
    if (!look.cape) look.cape = pal.cloak || look.cloth;
  }
  if (tier >= 2) {
    look.halo = classId === 'cleric';
    if (look.headgear === 'none') look.headgear = 'circlet';
  }
  // Equipped gear visual reflection (Headgear & Weapon!)
  if (equipment) {
    const hm = equipment.helmet?.itemId;
    if (hm === 'hm_iron') look.headgear = 'helm';
    else if (hm === 'hm_sage_hat') look.headgear = 'wizard';
    else if (hm === 'hm_sun_crown' || hm === 'hm_abyss_diadem') look.headgear = 'crown';
    else if (hm === 'hm_frost_helm') look.headgear = 'helm';

    const wp = equipment.weapon?.itemId;
    if (wp === 'wp_sun_greatsword' || wp === 'wp_abyss_sovereign') look.weapon = 'greatsword';
    else if (wp === 'wp_obsidian_axe') look.weapon = 'axe';
    else if (wp === 'wp_frost_mace') look.weapon = 'mace';
    else if (wp === 'wp_crystal_saber') look.weapon = 'runeblade';
  }
  return look;
}

// ---------------------------------------------------------------------------
// Painter
// ---------------------------------------------------------------------------
function rmps(look) {
  return {
    skin: ramp(look.skin || SKIN, { step: 0.085 }),
    hair: ramp(look.hair || '#4a3220', { step: 0.1 }),
    cloth: ramp(look.cloth || '#c43232'),
    cloth2: ramp(look.cloth2 || '#96a2b4'),
    trim: ramp(look.trim || '#ebc055', { step: 0.12 }),
    pants: ramp(look.pants || '#3b3550'),
    boots: ramp(look.boots || '#6e4a2c'),
    cape: ramp(look.cape || look.cloth || '#c43232'),
    metal: ramp('#aeb9c8', { step: 0.13 }),
    dmetal: ramp('#5f6a7d', { step: 0.1 }),
    wood: ramp('#8a5a32'),
    leather: ramp('#7a4a26'),
    gem: ramp(look.gem || '#78dbff', { step: 0.14 }),
    eye: ramp(look.eyes || '#3d7fe0', { step: 0.14 }),
    white: ramp('#f2eee6', { step: 0.07 }),
    gold: ramp('#e8b84a', { step: 0.12 }),
    scarf: ramp(look.scarfColor || look.cloth || '#8a2a4a'),
    horn: ramp(look.horns || '#e8dcc0'),
    wing: ramp(look.wingColor || '#f4f1ea', { step: 0.08 })
  };
}

const dirVec = (a) => [Math.sin(a), -Math.cos(a)];

function drawWeapon(pc, type, hx, hy, ang, R, look, flip = false) {
  const [dx, dy] = dirVec(ang);
  const px = -dy, py = dx; // perpendicular
  const at = (t, o = 0) => [hx + dx * t + px * o, hy + dy * t + py * o];
  if (type === 'sword' || type === 'runeblade' || type === 'greatsword') {
    const len = type === 'greatsword' ? 22 : 17;
    const bladeR = type === 'runeblade' ? R.gem : R.metal;
    // grip + pommel
    pc.line(...at(-4), ...at(1), R.leather[2], 2);
    pc.fillEllipse(...at(-4.5), 1.3, 1.3, R.gold[3]);
    // blade body
    pc.line(...at(2), ...at(len), (t) => bladeR[t > 0.92 ? 3 : 2], 3);
    pc.line(...at(2, -0.8), ...at(len - 1, -0.8), bladeR[4], 1);
    pc.line(...at(2, 1), ...at(len - 1.5, 1), bladeR[1], 1);
    if (type === 'runeblade') {
      for (let t = 5; t < len - 2; t += 4) pc.px(...at(t).map(Math.round), R.white[4]);
    }
    // guard
    pc.line(...at(1.5, -4), ...at(1.5, 4), R.gold[2], 2);
    pc.px(...at(1.5, -4).map(Math.round), R.gold[4]);
    if (type === 'runeblade') pc.fillEllipse(...at(1.5), 1.2, 1.2, R.gem[4]);
  } else if (type === 'staff') {
    pc.line(...at(-9), ...at(19), (t) => R.wood[t < 0.5 ? 1 : 2], 2);
    pc.line(...at(-9, -0.6), ...at(18, -0.6), R.wood[3], 1);
    // ornate head: gold claw + glowing orb
    pc.line(...at(18, -3), ...at(23, -2), R.gold[3], 1);
    pc.line(...at(18, 3), ...at(23, 2), R.gold[2], 1);
    pc.ball(...at(22.5), 3.1, 3.1, R.gem, { bias: 0.15 });
    pc.px(...at(21.5, -1).map(Math.round), R.white[4]);
  } else if (type === 'bow') {
    const pts = [];
    for (let i = 0; i <= 16; i++) {
      const t = -1 + (i / 16) * 2;
      // bow axis follows the weapon angle, belly bulges forward (perpendicular)
      pts.push([hx + dx * t * 12 + px * (1 - t * t) * 4.5 * (flip ? -1 : 1), hy + dy * t * 12 + py * (1 - t * t) * 4.5 * (flip ? -1 : 1)]);
    }
    for (let i = 0; i < pts.length - 1; i++) pc.line(...pts[i], ...pts[i + 1], R.wood[i < 8 ? 3 : 2], 2);
    pc.line(...pts[0], ...pts[pts.length - 1], [232, 226, 210], 1);
    pc.fillEllipse(hx, hy, 1.6, 2, R.leather[2]);
    pc.px(Math.round(pts[0][0]), Math.round(pts[0][1]), R.gold[4]);
    pc.px(Math.round(pts[16][0]), Math.round(pts[16][1]), R.gold[3]);
  } else if (type === 'dagger') {
    pc.line(...at(-2), ...at(1), R.leather[2], 2);
    pc.line(...at(2), ...at(9), (t) => R.metal[t > 0.8 ? 4 : 2], 2);
    pc.line(...at(2, -0.6), ...at(8, -0.6), R.metal[4], 1);
    pc.line(...at(1.5, -2.5), ...at(1.5, 2.5), R.trim[2], 1);
  } else if (type === 'mace') {
    pc.line(...at(-3), ...at(9), R.wood[2], 2);
    pc.ball(...at(11), 3.4, 3.4, R.gold);
    for (const o of [-4.6, 4.6]) pc.px(...at(11, o).map(Math.round), R.gold[1]);
    pc.px(...at(15).map(Math.round), R.gold[3]);
    pc.px(...at(10, -1).map(Math.round), R.white[4]);
  } else if (type === 'spear') {
    pc.line(...at(-12), ...at(20), R.wood[2], 2);
    pc.poly([at(20, -2.5), at(27), at(20, 2.5)], R.metal[3]);
    pc.line(...at(19, -3), ...at(19, 3), R.gold[2], 1);
  } else if (type === 'hammer') {
    pc.line(...at(-3), ...at(10), R.wood[2], 2);
    pc.box(...at(10, -4).map((v) => v - 1), 6, 5, R.dmetal, {});
  } else if (type === 'axe') {
    pc.line(...at(-4), ...at(13), R.wood[2], 2);
    pc.poly([at(9, 0), at(8, 6), at(14, 7), at(15, 0)], R.metal[2]);
    pc.line(...at(8.5, 6), ...at(14.5, 7), R.metal[4], 1);
  } else if (type === 'scythe') {
    pc.line(...at(-10), ...at(20), R.wood[1], 2);
    pc.poly([at(20, 0), at(18, -12), at(22, -6), at(21, 0)], R.metal[3]);
  }
}

function eye(pc, x, y, R, closed = false, glow = null) {
  if (closed) {
    pc.rect(x, y + 2, 3, 1, R.hair[0]);
    return;
  }
  if (glow) {
    pc.rect(x, y + 1, 3, 2, glow[4]);
    pc.rect(x, y + 1, 3, 1, glow[3]);
    return;
  }
  pc.rect(x, y, 3, 1, [40, 26, 34]);           // lash
  pc.rect(x, y + 1, 3, 1, R.eye[0]);
  pc.rect(x, y + 2, 3, 1, R.eye[2]);
  pc.rect(x, y + 3, 3, 1, R.eye[3]);
  pc.px(x + 1, y + 2, R.eye[0]);
  pc.px(x, y + 1, [255, 255, 255]);             // highlight
  pc.px(x + 2, y + 3, R.eye[4]);
}

// Hair cap clip helpers
function paintHair(pc, look, R, dir, hy) {
  const st = look.hairStyle || 'short';
  if (st === 'none') return;
  const H = R.hair;
  if (dir === 'up') {
    pc.ball(CX, hy - 1.5, 11.8, 11.2, H, { bias: 0.14 });
    // rounded crown volume + anime pixel hair shine band
    pc.line(CX - 7, hy - 6, CX - 2, hy - 8, H[4], 1.4);
    pc.line(CX + 1, hy - 8, CX + 6, hy - 6, H[3], 1.2);
    pc.line(CX - 6, hy - 4, CX - 8, hy + 4, H[3], 1);
    pc.line(CX - 1, hy - 5, CX - 2, hy + 5, H[3], 1);
    pc.line(CX + 4, hy - 5, CX + 5, hy + 4, H[1], 1);
    pc.line(CX + 8, hy - 3, CX + 9, hy + 4, H[1], 1);
    // soft curved nape wisps
    for (let i = 0; i < 9; i++) {
      const drop = i === 0 || i === 8 ? 6 : i === 4 ? 10 : 8 + (i & 1);
      pc.px(CX - 8 + i * 2, hy + drop, H[1]);
    }
    if (st === 'long' || st === 'bob') {
      const hLen = st === 'long' ? 14 : 7;
      pc.poly([[CX - 10, hy + 3], [CX + 10, hy + 3], [CX + 11, hy + 3 + hLen], [CX - 11, hy + 3 + hLen]],
        (x, y) => H[(Math.floor(x / pc.k) + 2) % 5 === 0 ? 1 : (y / pc.k) < hy + 7 ? 3 : 2]);
      for (let i = -4; i <= 4; i += 2) pc.px(CX + i * 2, hy + 3 + hLen, H[1]);
    }
    if (st === 'pony') { pc.ball(CX, hy + 9, 3.4, 6.5, H); pc.fillEllipse(CX, hy + 3, 2.2, 1.4, R.cloth[3]); }
    if (st === 'spiky') for (let i = -2; i <= 2; i++) pc.poly([[CX + i * 4 - 3, hy - 8], [CX + i * 4 + 0.5, hy - 15 + Math.abs(i)], [CX + i * 4 + 3, hy - 8]], H[i < 0 ? 3 : 2]);
    return;
  }
  if (dir === 'side') {
    // back of skull + bangs toward face (right)
    pc.ball(CX - 1, hy - 1.5, 11, 10, H, {
      clipFn: (u, v) => !(u > 0.35 && v > -0.15)
    });
    pc.poly([[CX + 2, hy - 6], [CX + 10, hy - 4], [CX + 9, hy + 1], [CX + 6, hy - 1], [CX + 4, hy + 2], [CX + 1, hy - 1]], H[2]);
    pc.line(CX + 3, hy - 5, CX + 9, hy - 4, H[3], 1);
    if (st === 'long') pc.box(CX - 10, hy - 1, 7, 15, H, { round: 2, grad: true });
    if (st === 'bob') pc.box(CX - 10, hy - 1, 8, 9, H, { round: 2 });
    if (st === 'pony') { pc.ball(CX - 11, hy + 2, 3, 7, H); pc.px(CX - 9, hy - 3, R.cloth[3]); }
    if (st === 'spiky') {
      for (let i = 0; i < 4; i++) pc.poly([[CX - 8 + i * 4, hy - 8], [CX - 12 + i * 4, hy - 15 + i], [CX - 4 + i * 4, hy - 9]], H[2 + (i & 1)]);
      pc.poly([[CX - 10, hy - 2], [CX - 16, hy - 5], [CX - 10, hy + 3]], H[1]);
    }
    if (st === 'messy') { pc.poly([[CX - 10, hy - 4], [CX - 15, hy - 1], [CX - 10, hy + 2]], H[1]); pc.poly([[CX - 4, hy - 9], [CX - 7, hy - 14], [CX, hy - 10]], H[3]); }
    if (st === 'swept') pc.poly([[CX - 2, hy - 10], [CX + 9, hy - 12], [CX + 7, hy - 6]], H[3]);
    return;
  }
  // FRONT — skull cap clipped above the brow + jagged bangs
  const brow = hy - 1;
  pc.ball(CX, hy - 2, 12, 10.5, H, { clipFn: (u, v, xx, yy) => yy < brow * pc.k });
  // bangs (strand pattern)
  const pattern = st === 'bob' ? [3, 4, 4, 3, 4, 4, 3, 4, 4, 3, 4, 4, 3, 4, 4, 3, 4, 3, 2, 1]
    : st === 'messy' ? [5, 3, 1, 4, 2, 5, 2, 0, 3, 5, 1, 4, 2, 5, 3, 1, 4, 2, 5, 3]
      : [4, 2, 0, 3, 1, 4, 2, 0, 3, 5, 2, 0, 3, 1, 4, 2, 0, 3, 1, 4];
  for (let i = 0; i < 20; i++) {
    const x = CX - 10 + i;
    const len = pattern[i % pattern.length];
    for (let y = 0; y < len; y++) pc.px(x, brow + y, H[y === len - 1 ? 1 : 2]);
  }
  pc.line(CX - 7, hy - 7, CX - 2, hy - 9, H[4], 1);
  pc.line(CX - 9, hy - 4, CX - 6, hy - 7, H[3], 1);
  // side locks (pushed cleanly outside the cheeks so long hair frames the face instead of reading as a beard!)
  const lock = st === 'long' ? 12 : st === 'bob' ? 8 : st === 'spiky' ? 5 : 6;
  pc.box(CX - 12.5, hy - 3, 2.5, lock, H, { round: 1 });
  pc.box(CX + 10, hy - 3, 2.5, lock, H, { round: 1 });
  if (st === 'long') {
    pc.poly([[CX - 13, hy + 5], [CX - 10, hy + 5], [CX - 11.5, hy + 15], [CX - 14, hy + 14]], H[1]);
    pc.poly([[CX + 10, hy + 5], [CX + 13, hy + 5], [CX + 14, hy + 14], [CX + 11.5, hy + 15]], H[1]);
  }
  if (st === 'spiky') {
    for (let i = -2; i <= 2; i++) pc.poly([[CX + i * 4 - 3, hy - 8], [CX + i * 4 + 1, hy - 15 + Math.abs(i) * 1.2], [CX + i * 4 + 3, hy - 8]], H[i < 0 ? 3 : 2]);
    pc.poly([[CX - 12, hy - 3], [CX - 16, hy - 6], [CX - 11, hy - 7]], H[3]);
    pc.poly([[CX + 12, hy - 3], [CX + 16, hy - 6], [CX + 11, hy - 7]], H[1]);
  }
  if (st === 'messy') {
    pc.poly([[CX - 6, hy - 9], [CX - 9, hy - 14], [CX - 2, hy - 10]], H[3]);
    pc.poly([[CX + 3, hy - 10], [CX + 8, hy - 14], [CX + 7, hy - 8]], H[2]);
  }
  if (st === 'swept') pc.poly([[CX - 11, hy - 6], [CX + 4, hy - 13], [CX + 11, hy - 9], [CX + 2, hy - 7]], H[3]);
  if (st === 'pony') pc.fillEllipse(CX + 10, hy - 7, 2, 1.5, R.cloth[3]);
}

function paintHeadgear(pc, look, R, dir, hy) {
  const hg = look.headgear || 'none';
  const side = dir === 'side';
  const back = dir === 'up';
  const T = R.trim;
  if (hg === 'helm') {
    pc.ball(CX, hy - 3, 12, 9.5, R.metal, { clipFn: (u, v) => v < 0.25 });
    pc.rect(CX - 12, hy - 1, 24, 2, T[2]);
    if (!back && !side) { pc.rect(CX - 1, hy - 11, 2, 10, T[3]); }
    // plume
    pc.ball(CX + (side ? -4 : 0), hy - 13, 3, 4, R.cloth);
    pc.poly([[CX - 1 + (side ? -4 : 0), hy - 15], [CX - 7 + (side ? -6 : 0), hy - 10], [CX - 1 + (side ? -4 : 0), hy - 11]], R.cloth[3]);
  } else if (hg === 'wizard') {
    const tipX = side ? CX - 10 : CX + 8;
    pc.poly([[CX - 9, hy - 6], [tipX - 1, hy - 23], [tipX + 2, hy - 22], [CX + 9, hy - 6]], (x, y) => R.cloth[(x + y) % 7 === 0 ? 1 : x < CX * pc.k ? 3 : 2]);
    pc.fillEllipse(CX, hy - 5, 15, 3.5, R.cloth[1]);
    pc.fillEllipse(CX, hy - 5.6, 14, 2.4, R.cloth[2]);
    pc.rect(CX - 8, hy - 8, 16, 2, T[3]);
    pc.px(tipX, hy - 23, T[4]);
    if (!back) { pc.fillEllipse(CX + (side ? 2 : 0), hy - 9, 1.6, 1.6, R.gem[4]); }
  } else if (hg === 'feather') {
    pc.ball(CX, hy - 5, 11, 6, R.cloth, { clipFn: (u, v) => v < 0.3 });
    pc.fillEllipse(CX + (side ? 3 : 0), hy - 2, 13, 2, R.cloth[1]);
    pc.line(CX + 6, hy - 6, CX + 13, hy - 17, R.white[3], 2);
    pc.line(CX + 7, hy - 7, CX + 14, hy - 16, [214, 80, 60], 1);
  } else if (hg === 'bandana') {
    pc.ball(CX, hy - 4, 12, 7.5, R.scarf, { clipFn: (u, v) => v < 0.45 });
    pc.rect(CX - 12, hy - 1, 24, 2, R.scarf[1]);
    const kx = side ? CX - 12 : back ? CX + 2 : CX + 10;
    pc.poly([[kx, hy - 2], [kx + (side ? -7 : 6), hy + 5], [kx + (side ? -2 : 1), hy + 3]], R.scarf[2]);
  } else if (hg === 'biretta') {
    pc.box(CX - 9, hy - 13, 18, 8, R.white, { round: 2, grad: true });
    pc.rect(CX - 10, hy - 6, 20, 2, R.gold[2]);
    if (!back) { pc.rect(CX - 1, hy - 12, 2, 6, R.gold[3]); pc.rect(CX - 3, hy - 10, 6, 2, R.gold[3]); }
  } else if (hg === 'circlet') {
    pc.rect(CX - 11, hy - 4, 22, 2, R.gold[3]);
    pc.rect(CX - 11, hy - 3, 22, 1, R.gold[1]);
    if (!back) { pc.fillEllipse(CX + (side ? 5 : 0), hy - 3, 2, 2, R.gem[3]); pc.px(CX + (side ? 4 : -1), hy - 4, R.white[4]); }
  } else if (hg === 'crown') {
    pc.rect(CX - 8, hy - 9, 16, 4, R.gold[3]);
    for (let i = 0; i < 4; i++) pc.poly([[CX - 8 + i * 5, hy - 9], [CX - 6 + i * 5, hy - 14], [CX - 4 + i * 5, hy - 9]], R.gold[3]);
    pc.px(CX, hy - 8, [230, 60, 80]);
  } else if (hg === 'hood') {
    pc.ball(CX, hy - 1, 13, 12, R.cloth, { clipFn: (u, v) => back || side ? true : !(Math.abs(u) < 0.62 && v > -0.35) });
  } else if (hg === 'headband') {
    pc.rect(CX - 11, hy - 4, 22, 2, R.white[2]);
    pc.rect(CX - 11, hy - 4, 22, 1, R.white[4]);
    if (!back) pc.poly([[CX - 3, hy - 4], [CX, hy - 9], [CX + 3, hy - 4]], R.white[3]);
  } else if (hg === 'cowl') {
    pc.ball(CX, hy - 1, 12.5, 11.5, R.cloth, { clipFn: (u, v) => !(dir === 'down' && Math.abs(u) < 0.6 && v > -0.3) });
  } else if (hg === 'fullhelm') {
    pc.ball(CX, hy, 12, 11, R.metal);
    if (!back) {
      const vx = side ? CX + 4 : CX - 7;
      pc.rect(vx, hy + 1, side ? 7 : 14, 2, [24, 18, 30]);
      pc.rect(vx + 1, hy + 1, side ? 2 : 4, 1, look.visor ? hexToRgb(look.visor) : [255, 70, 70]);
      if (!side) pc.rect(CX + 3, hy + 1, 4, 1, look.visor ? hexToRgb(look.visor) : [255, 70, 70]);
      pc.rect(CX - 1, hy - 10, 2, 9, R.trim[3]);
    }
    pc.poly([[CX - 2, hy - 10], [CX, hy - 17], [CX + 2, hy - 10]], R.trim[3]);
  }
  if (look.horns) {
    const hr = R.horn;
    if (dir !== 'side') {
      pc.poly([[CX - 9, hy - 6], [CX - 15, hy - 16], [CX - 12, hy - 15], [CX - 6, hy - 8]], hr[3]);
      pc.poly([[CX + 9, hy - 6], [CX + 15, hy - 16], [CX + 12, hy - 15], [CX + 6, hy - 8]], hr[2]);
    } else {
      pc.poly([[CX - 2, hy - 8], [CX - 7, hy - 18], [CX - 4, hy - 17], [CX + 2, hy - 9]], hr[3]);
    }
  }
  if (look.halo) {
    pc.fillEllipse(CX, hy - 15, 8, 2.4, [255, 236, 140]);
    pc.fillEllipse(CX, hy - 15, 5.5, 1.1, [0, 0, 0, 0]);
    for (let x = -5; x <= 5; x++) pc.px(CX + x, hy - 15, [255, 250, 210], 0);
  }
}

function paintCapeBack(pc, R, dir, top, bob, flutter) {
  if (dir === 'down') {
    // subtle tapered shoulder-cape edges peeking behind the hips (never looks like a skirt)
    pc.poly([[CX - 8.5, top + 1], [CX - 6, top + 1], [CX - 7.5, FOOT - 9 + bob], [CX - 10 - flutter * 0.35, FOOT - 10 + bob]], R.cape[1]);
    pc.poly([[CX + 6, top + 1], [CX + 8.5, top + 1], [CX + 10 + flutter * 0.35, FOOT - 10 + bob], [CX + 7.5, FOOT - 9 + bob]], R.cape[0]);
  } else if (dir === 'side') {
    const f = flutter;
    pc.poly([[CX - 3, top], [CX + 1, top], [CX - 5, FOOT - 6], [CX - 11 - f, FOOT - 8 + f * 0.5], [CX - 9 - f, top + 6]], (x, y) => R.cape[(Math.floor(x / pc.k) + Math.floor(y / pc.k)) % 5 === 0 ? 1 : 2]);
  }
}

function paintCapeFront(pc, R, look, top, bob) {
  // back view: full cape with folds + trim hem
  const bottom = FOOT - 2 + bob;
  pc.poly([[CX - 9, top], [CX + 9, top], [CX + 12, bottom], [CX - 12, bottom]], (x, y) => {
    const X = x / pc.k;
    const fold = Math.abs(((X - CX + 12) % 6) - 3);
    return R.cape[fold < 0.8 ? 1 : fold > 2.4 ? 3 : 2];
  });
  pc.rect(CX - 12, bottom - 2, 24, 2, R.trim[2]);
  pc.rect(CX - 9, top, 18, 2, R.trim[3]);
  if ((look.tier || 0) >= 1) {
    pc.fillEllipse(CX, top + 8, 3.5, 3.5, R.trim[3]);
    pc.fillEllipse(CX, top + 8, 1.6, 1.6, R.gem[3]);
  }
}

// Torso + legs per outfit (front/back share most of it)
function paintBody(pc, look, R, dir, P) {
  const o = look.outfit;
  const bob = P.bob;
  const tTop = 34 + bob;
  const tBot = 46 + bob;
  const side = dir === 'side';
  const tw = side ? 10 : 14;
  const tx = CX - tw / 2;
  const legY = 45 + bob;
  const robe = o === 'robe' || o === 'priest' || o === 'dress' || o === 'kafra' || o === 'sage' || o === 'darkrobe';

  // ---- legs & boots ----
  if (!P.sit) {
    if (side) {
      const s = P.walk === 1 ? 3 : P.walk === 3 ? -3 : 0;
      const legs = [[CX - s, 1], [CX + s, 0]];
      for (const [lx, far] of legs) {
        const pr = far ? R.pants.map((c) => c.map((v) => v * 0.78)) : R.pants;
        const br = far ? R.boots.map((c) => c.map((v) => v * 0.78)) : R.boots;
        if (!robe) pc.cyl(lx - 2, legY, 4, 5, pr);
        pc.box(lx - 2, FOOT - 5, 6, 5, br, { round: 1 });
      }
    } else {
      const liftL = P.walk === 1 ? 1 : 0, liftR = P.walk === 3 ? 1 : 0;
      if (!robe) {
        pc.cyl(CX - 5, legY, 4, 5 - liftL, R.pants);
        pc.cyl(CX + 1, legY, 4, 5 - liftR, R.pants);
      }
      pc.box(CX - 6, FOOT - 5 - liftL, 5, 5, R.boots, { round: 1 });
      pc.box(CX + 1, FOOT - 5 - liftR, 5, 5, R.boots, { round: 1 });
      pc.rect(CX - 6, FOOT - 5 - liftL, 5, 1, R.boots[3]);
      pc.rect(CX + 1, FOOT - 5 - liftR, 5, 1, R.boots[3]);
    }
  } else {
    // seated: legs folded forward
    pc.box(CX - 7, FOOT - 6, 14, 5, robe ? R.cloth : R.pants, { round: 2 });
    pc.box(CX - 8, FOOT - 3, 5, 3, R.boots, { round: 1 });
    pc.box(CX + 3, FOOT - 3, 5, 3, R.boots, { round: 1 });
  }

  // ---- torso ----
  const C = R.cloth, C2 = R.cloth2, T = R.trim;
  if (o === 'plate') {
    pc.box(tx, tTop, tw, tBot - tTop, C2, { round: 2, grad: true });
    if (!side && dir === 'down') {
      pc.rect(CX - 1, tTop + 1, 2, 8, C2[4]);
      pc.rect(tx + 1, tTop + 7, tw - 2, 1, C2[1]);
      pc.rect(CX - 3, tTop + 2, 1, 4, C2[3]);
    }
    pc.box(tx - 1, tBot - 4, tw + 2, 2, R.leather, { bevel: true });
    pc.rect(CX - 1, tBot - 4, 2, 2, T[3]);
    pc.box(tx + 1, tBot - 2, tw - 2, 3, C, { round: 1 });
    pc.rect(tx, tTop, tw, 1, T[3]);
  } else if (o === 'robe' || o === 'sage' || o === 'darkrobe') {
    const hem = FOOT - 1 + (P.sit ? -4 : 0);
    pc.poly([[tx, tTop], [tx + tw, tTop], [tx + tw + 4, hem], [tx - 4, hem]], (x, y) => {
      const X = x / pc.k, Y = y / pc.k;
      const t = (Y - tTop) / (hem - tTop);
      if (X < tx + 1.5 - 4 * t) return C[3];
      if (X > tx + tw - 1.5 + 4 * t) return C[1];
      return C[Math.abs(X - CX) < 1.2 && !side ? 1 : 2];
    });
    if (!side) {
      pc.rect(CX - 1, tTop + 2, 2, hem - tTop - 2, T[dir === 'up' ? 1 : 3]);
      pc.rect(tx - 4, hem - 2, tw + 8, 2, T[2]);
    }
    pc.box(tx - 0.5, tTop + 8, tw + 1, 2, R.cloth2, { bevel: false });
    pc.rect(tx, tTop, tw, 2, T[3]);
  } else if (o === 'tunic') {
    pc.box(tx, tTop, tw, tBot - tTop + 1, C, { round: 2, grad: true });
    if (dir === 'down') {
      pc.line(tx + 1, tTop + 1, tx + tw - 2, tBot - 4, R.leather[2], 2);
      pc.rect(CX - 2, tTop, 4, 3, C2[3]);
    }
    pc.box(tx - 0.5, tBot - 4, tw + 1, 2, R.leather, {});
    pc.rect(CX - 1, tBot - 4, 2, 2, T[3]);
    pc.poly([[tx, tBot - 2], [tx + tw, tBot - 2], [tx + tw + 1, tBot + 2], [tx - 1, tBot + 2]], C[1]);
  } else if (o === 'rogue') {
    pc.box(tx + 0.5, tTop, tw - 1, tBot - tTop, C2, { round: 2, grad: true });
    if (dir === 'down') { pc.line(tx + 2, tTop + 2, CX, tTop + 8, C[2], 2); pc.line(tx + tw - 2, tTop + 2, CX, tTop + 8, C[1], 2); }
    pc.box(tx, tBot - 4, tw, 2, R.leather, {});
    pc.box(tx + tw - 4, tBot - 3, 3, 3, R.leather, {});
  } else if (o === 'priest' || o === 'dress' || o === 'kafra') {
    const hem = FOOT - 1 + (P.sit ? -4 : 0);
    const main = o === 'kafra' ? R.cloth : o === 'dress' ? R.cloth : R.white;
    pc.poly([[tx, tTop], [tx + tw, tTop], [tx + tw + 5, hem], [tx - 5, hem]], (x, y) => {
      const X = x / pc.k;
      const Y = y / pc.k;
      const t = (Y - tTop) / (hem - tTop);
      if (X < tx + 1.5 - 5 * t) return main[3];
      if (X > tx + tw - 1.5 + 5 * t) return main[1];
      const fold = Math.abs(((X - CX + 20) % 5) - 2.5);
      return main[fold < 0.6 && Y > tBot ? 1 : 2];
    });
    if (o === 'priest' && !side) {
      pc.rect(CX - 4, tTop, 2, hem - tTop - 1, C2[dir === 'up' ? 1 : 2]);
      pc.rect(CX + 2, tTop, 2, hem - tTop - 1, C2[dir === 'up' ? 1 : 2]);
      if (dir === 'down') { pc.rect(CX - 4, hem - 8, 2, 3, T[3]); pc.rect(CX + 2, hem - 8, 2, 3, T[3]); }
      pc.rect(tx - 5, hem - 2, tw + 10, 2, T[2]);
    }
    if (o === 'kafra' && dir === 'down') {
      pc.poly([[CX - 5, tTop + 6], [CX + 5, tTop + 6], [CX + 7, hem - 2], [CX - 7, hem - 2]], R.white[3]);
      pc.rect(CX - 5, tTop + 6, 10, 1, R.white[4]);
    }
    if (o === 'dress') pc.rect(tx - 5, hem - 2, tw + 10, 2, T[3]);
    pc.rect(tx, tTop, tw, 2, T[3]);
    pc.box(tx, tTop + 8, tw, 2, o === 'kafra' ? R.white : T, { bevel: false });
  } else if (o === 'runecoat') {
    pc.poly([[tx, tTop], [tx + tw, tTop], [tx + tw + 3, FOOT - 3], [tx - 3, FOOT - 3]], (x, y) => {
      const X = x / pc.k;
      if (!side && Math.abs(X - CX) < 2.5 && dir === 'down') return null;
      return C[X < CX ? 3 : 1];
    });
    pc.box(tx + 2, tTop, tw - 4, tBot - tTop, C2, { round: 1, grad: true });
    if (dir === 'down') { pc.fillEllipse(CX, tTop + 5, 2, 2, R.gem[4]); pc.px(CX - 1, tTop + 4, [255, 255, 255]); }
    pc.rect(tx, tTop, tw, 1, T[3]);
    pc.box(tx + 1, tBot - 4, tw - 2, 2, R.leather, {});
  } else if (o === 'apron') {
    pc.box(tx - 1, tTop, tw + 2, tBot - tTop, R.cloth2, { round: 2, grad: true });
    if (dir === 'down') pc.box(CX - 5, tTop + 3, 10, tBot - tTop, R.leather, { round: 1 });
    pc.box(tx - 1, tBot - 4, tw + 2, 2, R.leather, {});
  } else if (o === 'rags') {
    pc.box(tx, tTop, tw, tBot - tTop, C, { round: 2, grad: true });
    for (let x = tx; x < tx + tw; x += 3) pc.poly([[x, tBot], [x + 1.5, tBot + 3], [x + 3, tBot]], C[1]);
    pc.rect(tx, tBot - 4, tw, 1, R.leather[2]);
  } else if (o === 'bones') {
    // skeletal rib-cage
    pc.box(CX - 2, tTop, 4, tBot - tTop, R.white, { round: 1 });
    for (let y = tTop + 2; y < tBot - 3; y += 3) pc.rect(CX - 6, y, 12, 1, R.white[3]);
    pc.box(CX - 5, tBot - 3, 10, 3, R.white, { round: 1 });
  } else {
    pc.box(tx, tTop, tw, tBot - tTop, C, { round: 2, grad: true });
    pc.box(tx, tBot - 4, tw, 2, R.leather, {});
  }

  // Shoulder pauldrons (plate / tiered)
  if (o === 'plate' || (o === 'runecoat' && !side) || look.pauldrons) {
    const pr = o === 'runecoat' ? R.trim : R.cloth2;
    if (side) {
      pc.ball(CX + 1, tTop + 2, 4.5, 3.5, pr);
    } else {
      pc.ball(tx - 1, tTop + 2, 4.5, 3.6, pr);
      pc.ball(tx + tw + 1, tTop + 2, 4.5, 3.6, pr);
      pc.rect(tx - 5, tTop + 4, 9, 1, T[2]);
      pc.rect(tx + tw - 3, tTop + 4, 9, 1, T[2]);
    }
  }
  if (look.scarf) {
    if (dir === 'down') {
      pc.box(CX - 7, tTop - 2, 14, 4, R.scarf, { round: 2 });
      pc.poly([[CX + 3, tTop + 1], [CX + 8, tTop + 9 + P.bob], [CX + 5, tTop + 10], [CX + 1, tTop + 2]], R.scarf[1]);
    } else if (dir === 'side') {
      pc.box(CX - 5, tTop - 2, 11, 4, R.scarf, { round: 2 });
      const f = P.walk === 1 || P.walk === 3 ? 2 : 0;
      pc.poly([[CX - 4, tTop], [CX - 15 - f, tTop + 2 - f], [CX - 14 - f, tTop + 5], [CX - 3, tTop + 3]], R.scarf[2]);
    } else {
      pc.box(CX - 7, tTop - 2, 14, 4, R.scarf, { round: 2 });
      pc.poly([[CX - 2, tTop], [CX - 5, tTop + 12], [CX + 1, tTop + 11], [CX + 2, tTop]], R.scarf[1]);
    }
  }
}

function paintArm(pc, R, look, x, top, len, swing, far = false) {
  const sleeve = look.outfit === 'plate' ? R.cloth2 : look.outfit === 'apron' ? R.skin
    : look.outfit === 'priest' ? R.white : look.outfit === 'bones' ? R.white : R.cloth;
  const sl = far ? sleeve.map((c) => c.map((v) => v * 0.8)) : sleeve;
  pc.cyl(x, top + Math.min(0, swing * 0.3), 4, len, sl);
  const wide = look.outfit === 'robe' || look.outfit === 'priest' || look.outfit === 'sage';
  if (wide) pc.box(x - 1, top + len - 3, 6, 3, sl, { bevel: false });
  pc.ball(x + 2, top + len + 1 + swing * 0.15, 2.2, 2.1, far ? R.skin.map((c) => c.map((v) => v * 0.82)) : (look.outfit === 'bones' ? R.white : R.skin), { spec: false });
}

function paintFace(pc, look, R, dir, hy, P) {
  if (dir === 'up') return;
  const ft = look.face || 'normal';
  if (ft === 'skull') {
    pc.ball(dir === 'side' ? CX + 2 : CX, hy + 2, 9, 8.5, R.white);
    const gl = ramp(look.eyeGlow || '#59e6ff');
    if (dir === 'down') { pc.rect(CX - 6, hy + 1, 4, 4, [26, 18, 32]); pc.rect(CX + 2, hy + 1, 4, 4, [26, 18, 32]); pc.px(CX - 5, hy + 2, gl[4]); pc.px(CX + 3, hy + 2, gl[4]); }
    else { pc.rect(CX + 4, hy + 1, 4, 4, [26, 18, 32]); pc.px(CX + 5, hy + 2, gl[4]); }
    pc.rect(CX - 3 + (dir === 'side' ? 4 : 0), hy + 7, 6, 1, [70, 56, 60]);
    for (let i = 0; i < 3; i++) pc.px(CX - 2 + i * 2 + (dir === 'side' ? 4 : 0), hy + 8, R.white[4]);
    return;
  }
  if (ft === 'hidden') {
    const gl = ramp(look.eyeGlow || '#ff4d6a');
    pc.ball(dir === 'side' ? CX + 2 : CX, hy + 2, 8, 7.5, [[16, 10, 26], [22, 14, 34], [28, 18, 42], [34, 22, 50], [40, 26, 58]]);
    if (dir === 'down') { pc.rect(CX - 5, hy + 2, 3, 2, gl[4]); pc.rect(CX + 2, hy + 2, 3, 2, gl[4]); }
    else pc.rect(CX + 4, hy + 2, 3, 2, gl[4]);
    return;
  }
  // skin face
  if (dir === 'side') {
    pc.ball(CX + 2.5, hy + 2.5, 8, 8, R.skin, { spec: false });
    pc.ball(CX + 9, hy + 4.5, 1.6, 1.4, R.skin, { spec: false }); // nose/cheek
    const blink = P.blink;
    const ex = CX + 5;
    if (look.eyeGlow) pc.rect(ex, hy + 2, 3, 2, ramp(look.eyeGlow)[4]);
    else if (blink) pc.rect(ex, hy + 4, 3, 1, R.hair[0]);
    else {
      pc.rect(ex, hy + 1, 3, 1, [40, 26, 34]);
      pc.rect(ex, hy + 2, 2, 3, R.eye[2]);
      pc.rect(ex, hy + 2, 2, 1, R.eye[0]);
      pc.px(ex, hy + 2, [255, 255, 255]);
      pc.px(ex + 2, hy + 2, R.white[3]);
    }
    pc.rect(CX + 8, hy + 7, 2, 1, P.hurt ? [120, 30, 40] : R.skin[0]);
    pc.px(CX + 6, hy + 6, [255, 150, 160], 140);
    if (look.ears === 'elf' || look.ears === 'goblin') pc.poly([[CX - 2, hy + 1], [CX - 9, hy - 4], [CX - 2, hy + 4]], R.skin[2]);
    else pc.ball(CX - 1.5, hy + 3, 1.6, 2, R.skin, { spec: false });
    if (look.beard) pc.ball(CX + 4, hy + 8, 5, 4, ramp(look.beard));
    return;
  }
  pc.ball(CX, hy + 2.5, 9.6, 8.2, R.skin, { spec: false, bias: 0.05 });
  if (look.ears === 'elf' || look.ears === 'goblin') {
    pc.poly([[CX - 9, hy + 1], [CX - 16, hy - 4], [CX - 9, hy + 5]], R.skin[3]);
    pc.poly([[CX + 9, hy + 1], [CX + 16, hy - 4], [CX + 9, hy + 5]], R.skin[1]);
  }
  const ey = hy + 1;
  if (look.eyeGlow) {
    const gl = ramp(look.eyeGlow);
    pc.rect(CX - 6, ey + 1, 3, 2, gl[4]); pc.rect(CX + 3, ey + 1, 3, 2, gl[4]);
  } else {
    eye(pc, CX - 6, ey, R, P.blink || P.hurt);
    eye(pc, CX + 3, ey, R, P.blink || P.hurt);
  }
  // brows / mouth / blush
  if (P.hurt) {
    pc.line(CX - 6, ey - 1, CX - 3, ey, R.hair[0], 1);
    pc.line(CX + 6, ey - 1, CX + 3, ey, R.hair[0], 1);
    pc.rect(CX - 1, hy + 7, 3, 2, [110, 30, 40]);
  } else {
    pc.rect(CX - 1, hy + 7, 2, 1, P.atk === 2 ? [150, 50, 60] : R.skin[0]);
  }
  pc.px(CX - 7, hy + 6, [255, 140, 150], 150); pc.px(CX - 6, hy + 6, [255, 150, 160], 120);
  pc.px(CX + 6, hy + 6, [255, 140, 150], 150); pc.px(CX + 5, hy + 6, [255, 150, 160], 120);
  if (look.fangs) { pc.px(CX - 2, hy + 8, [255, 255, 255]); pc.px(CX + 1, hy + 8, [255, 255, 255]); }
  if (look.beard) {
    const B = ramp(look.beard);
    pc.ball(CX, hy + 8, 7.5, 5, B);
    pc.rect(CX - 2, hy + 6, 4, 1, B[1]);
  }
  if (look.mustache) { pc.rect(CX - 4, hy + 6, 3, 1, ramp(look.mustache)[1]); pc.rect(CX + 1, hy + 6, 3, 1, ramp(look.mustache)[1]); }
}

function paintWings(pc, look, R, dir, top, P) {
  if (!look.wings) return;
  const flap = P.walk === 1 || P.walk === 3 || P.bob ? 2 : 0;
  const W = look.wings === 'bat' ? ramp(look.wingColor || '#4a2a5e') : R.wing;
  const span = look.wingSpan || 16;
  const sides = dir === 'side' ? [-1] : [-1, 1];
  for (const s of sides) {
    const bx = CX + s * 3, by = top + 3;
    if (look.wings === 'bat') {
      pc.poly([[bx, by], [bx + s * span, by - 9 - flap], [bx + s * (span - 2), by + 3], [bx + s * (span - 7), by + 1], [bx + s * (span - 10), by + 7], [bx + s * 5, by + 4]], (x, y) => W[(x + y) % 9 === 0 ? 1 : s < 0 ? 3 : 2]);
    } else {
      for (let f = 0; f < 4; f++) {
        const fy = by - 6 + f * 4 - flap * (3 - f) * 0.5;
        pc.ball(bx + s * (6 + f * 2.2), fy, 3.2 + (3 - f) * 1.4, 2.6, W, { spec: false });
      }
      pc.ball(bx + s * 4, by - 1, 4, 5, W);
    }
  }
}

export function paintHumanoid(pc, look, dir, P) {
  const R = rmps(look);
  const bob = P.bob || 0;
  const hy = 23 + bob + (P.sit ? 5 : 0);
  const tTop = 34 + bob + (P.sit ? 5 : 0);
  const PP = { ...P, bob: bob + (P.sit ? 5 : 0) };
  const flutter = P.walk === 1 || P.walk === 3 ? 3 : 0;

  // Weapon pose
  const W = look.weapon;
  let wAng = 0.35, hx = CX + 9, hyy = tTop + 10;
  let armSwing = 0;
  if (P.walk === 1) armSwing = 2;
  if (P.walk === 3) armSwing = -2;
  if (W === 'staff' || W === 'spear' || W === 'scythe') wAng = 0.08;
  if (W === 'bow') wAng = 0.0;
  if (W === 'dagger') wAng = 2.2;
  if (W === 'mace' || W === 'hammer' || W === 'axe') wAng = 0.5;
  if (P.atk === 1) { wAng = -0.9; hyy -= 6; hx -= 1; }
  if (P.atk === 2) { wAng = 1.9; hyy -= 1; hx += 3; }
  if (P.atk === 3) { wAng = 1.2; hx += 1; }
  if (P.cast) { wAng = W === 'bow' ? -0.6 : -0.15; hyy -= 7; hx += 1; }
  if (P.sit) { wAng = 1.45; hyy += 2; }

  // ---------- BACK LAYER ----------
  if (dir === 'down') {
    paintWings(pc, look, R, dir, tTop, P);
    if (look.cape) paintCapeBack(pc, R, dir, tTop, PP.bob, flutter);
    if (look.hairStyle === 'long') {
      pc.box(CX - 13, hy + 2, 3.5, 13, R.hair, { round: 2, grad: true });
      pc.box(CX + 9.5, hy + 2, 3.5, 13, R.hair, { round: 2, grad: true });
    }
    if (look.quiver) { pc.box(CX + 5, tTop - 6, 4, 9, R.leather, { round: 1 }); pc.rect(CX + 5, tTop - 8, 1, 3, R.white[3]); pc.rect(CX + 7, tTop - 9, 1, 3, [214, 80, 60]); }
  }
  if (dir === 'side') {
    if (look.cape) paintCapeBack(pc, R, dir, tTop, PP.bob, flutter);
    if (look.quiver) { pc.box(CX - 7, tTop - 3, 4, 10, R.leather, { round: 1 }); pc.rect(CX - 7, tTop - 5, 1, 3, R.white[3]); }
    // far arm (behind body)
    paintArm(pc, R, look, CX - 3 - armSwing, tTop + 1, 7, 0, true);
  }
  if (dir === 'up') {
    // weapon behind for back view
    if (W && W !== 'none') drawWeapon(pc, W, CX - 10, tTop + 9, -wAng, R, look);
  }

  // ---------- BODY ----------
  paintBody(pc, look, R, dir, PP);

  if (dir === 'up') {
    paintArm(pc, R, look, CX - 11, tTop + 1, 8, armSwing);
    paintArm(pc, R, look, CX + 7, tTop + 1, 8, -armSwing);
    if (look.cape) paintCapeFront(pc, R, look, tTop, PP.bob);
    if (look.quiver) { pc.box(CX + 2, tTop - 4, 4, 12, R.leather, { round: 1 }); for (let i = 0; i < 3; i++) pc.rect(CX + 2 + i, tTop - 7 + i, 1, 3, i === 1 ? [214, 80, 60] : R.white[3]); }
    paintWings(pc, look, R, 'down', tTop, P);
  } else if (dir === 'down') {
    paintArm(pc, R, look, CX - 11, tTop + 1, 8, armSwing);
    if (!(P.atk || P.cast)) paintArm(pc, R, look, CX + 7, tTop + 1, 8, -armSwing);
  }

  // ---------- HEAD ----------
  // base skull (skin or helmet underneath hair)
  if (look.face !== 'skull' && look.face !== 'hidden') {
    if (dir === 'up') pc.ball(CX, hy, 10.5, 10, R.skin, { spec: false });
  }
  paintFace(pc, look, R, dir, hy, P);
  const hasFullHead = look.headgear === 'fullhelm' || look.headgear === 'hood' || look.headgear === 'cowl';
  if (!hasFullHead || look.headgear === 'cowl') paintHair(pc, look, R, dir, hy);
  paintHeadgear(pc, look, R, dir, hy);

  // ---------- FRONT LAYER (weapon + weapon arm) ----------
  if (dir === 'down') {
    if (W && W !== 'none') {
      if (W === 'dagger') drawWeapon(pc, W, CX - 9, tTop + 10, -2.2, R, look);
      drawWeapon(pc, W, hx, hyy, wAng, R, look);
    }
    if (P.atk || P.cast) paintArm(pc, R, look, CX + 7, tTop + 1 - (P.atk === 1 || P.cast ? 4 : 0), 8, 0);
  } else if (dir === 'side') {
    const ax = CX - 1 + armSwing;
    if (W && W !== 'none') drawWeapon(pc, W, ax + 4 + (P.atk === 2 ? 4 : 0), hyy, W === 'bow' ? (P.cast ? 0.8 : 0.2) : wAng, R, look, false);
    paintArm(pc, R, look, ax + (P.atk === 2 ? 3 : 0), tTop + 1 - (P.atk === 1 ? 3 : 0), 7, 0);
  }

  if ((look.tier || 0) >= 2 && dir !== 'up') {
    // ascended sparkle on the chest
    pc.px(CX, tTop + 3, [255, 250, 220]);
  }
}

// ---------------------------------------------------------------------------
// Sprite sheets (cached)
// ---------------------------------------------------------------------------
const sheetCache = new Map();

export function lookKey(look) {
  return JSON.stringify(look);
}

export function getCharacterSheet(look, scale = 1) {
  const key = `${lookKey(look)}|${scale}`;
  if (sheetCache.has(key)) return sheetCache.get(key);
  const frames = {};
  for (const dir of DIRS) {
    frames[dir] = POSE_LIST.map((pose, i) => {
      const pc = new PixelCanvas(FW, FH, scale);
      paintHumanoid(pc, look, dir, { ...pose, blink: false });
      pc.outline({ amt: 0.3 });
      return pc.toCanvas();
    });
  }
  frames.left = frames.side.map(flipCanvasX);
  // blink variants for idle (front only)
  const blink = new PixelCanvas(FW, FH, scale);
  paintHumanoid(blink, look, 'down', { bob: 0, blink: true });
  blink.outline({ amt: 0.3 });
  frames.blink = blink.toCanvas();
  const sheet = { frames, w: FW * scale, h: FH * scale, foot: FOOT * scale, scale };
  sheetCache.set(key, sheet);
  return sheet;
}

export function pickFrame(sheet, dir, poseName, flipLeft = false) {
  const idx = POSES[poseName] ?? 0;
  if (dir === 'side') return flipLeft ? sheet.frames.left[idx] : sheet.frames.side[idx];
  return (sheet.frames[dir] || sheet.frames.down)[idx];
}

// Portrait (head & shoulders crop, upscaled 2x) as data URL
const portraitCache = new Map();
export function portraitDataUrl(look, size = 64, bg = null) {
  const key = `${lookKey(look)}|${size}|${bg}`;
  if (portraitCache.has(key)) return portraitCache.get(key);
  const sheet = getCharacterSheet(look);
  const src = sheet.frames.down[0];
  const c = makeCanvas(size, size);
  const ctx = c.getContext('2d');
  ctx.imageSmoothingEnabled = false;
  if (bg) {
    const g = ctx.createRadialGradient(size / 2, size * 0.4, 2, size / 2, size / 2, size * 0.7);
    g.addColorStop(0, lightHex(bg));
    g.addColorStop(1, bg);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
  }
  // crop: head region roughly y 4..44 of frame
  const cropW = 36, cropH = 36;
  ctx.drawImage(src, CX - cropW / 2, 6, cropW, cropH, 0, 0, size, size);
  const url = c.toDataURL();
  portraitCache.set(key, url);
  return url;
}

function lightHex(hex) {
  const l = lighten(hexToRgb(hex), 0.18);
  return `rgb(${l[0] | 0},${l[1] | 0},${l[2] | 0})`;
}
