// Valoria Online v4 — HD Pixel-Art Monster Foundry
// 21 anatomy families painted with lit primitives; tiers scale the raster (bosses get
// more pixels, not bigger pixels). 4 animation frames + flipped + hurt-flash variants.

import { PixelCanvas, ramp, hexToRgb, flipCanvasX, makeCanvas, darken } from './pixel.js';
import { paintHumanoid, FW as HFW, FH as HFH, FOOT as HFOOT } from './art-chars.js';

const TIER_K = { normal: 1, elite: 1.18, miniboss: 1.55, boss: 2.15 };

function pal(m) {
  const [c0, c1, c2, c3] = m.colors || ['#88aa66', '#445533', '#ccddaa', '#ff5544'];
  return {
    main: ramp(c0),
    dark: ramp(c1),
    light: ramp(c2, { step: 0.08 }),
    acc: ramp(c3, { step: 0.12 }),
    white: ramp('#f4f0e6', { step: 0.07 }),
    bone: ramp('#e8dcc4', { step: 0.08 }),
    gold: ramp('#eab84a', { step: 0.12 }),
    wood: ramp('#8a5a32'),
    metal: ramp('#aab6c6', { step: 0.12 }),
    eyeDark: [28, 18, 30],
    hex: { c0, c1, c2, c3 }
  };
}

const has = (m, ...words) => words.some((w) => (m.name || '').toLowerCase().includes(w));

function cuteEyes(pc, x, y, C, f, opts = {}) {
  const sp = opts.spacing ?? 6;
  const h = opts.h ?? 4;
  const angry = opts.angry || f === 3;
  for (const ex of [x, x + sp]) {
    pc.rect(ex, y, 2, h, C.eyeDark);
    pc.px(ex, y, [255, 255, 255]);
    if (opts.glow) pc.rect(ex, y + 1, 2, h - 2, opts.glow);
  }
  if (angry) {
    pc.line(x - 1, y - 2, x + 2, y - 1, C.eyeDark, 1);
    pc.line(x + sp + 3, y - 2, x + sp, y - 1, C.eyeDark, 1);
  }
}

// ---------------------------------------------------------------------------
// Anatomy painters (design space, facing right). Return anchors.
// ---------------------------------------------------------------------------
const SHAPES = {
  slime: {
    w: 42, h: 38, foot: 35,
    paint(pc, C, f, m) {
      const sq = [[14, 11, 0], [15.5, 9.8, 0], [13, 12.2, -2], [16.5, 9.5, 0]][f];
      const [rx, ry, lift] = sq;
      const cx = 21 + (f === 3 ? 2 : 0), cy = 35 - ry + lift;
      pc.ball(cx, cy, rx, ry, C.main, { bias: 0.08, clipFn: (u, v) => v < 0.92 });
      // inner jelly bubbles
      pc.fillEllipse(cx - 4, cy + 3, 2, 2, C.light[3], 120);
      pc.fillEllipse(cx + 5, cy + 5, 1.3, 1.3, C.light[3], 110);
      // glossy highlight
      pc.fillEllipse(cx - rx * 0.45, cy - ry * 0.5, rx * 0.28, ry * 0.18, [255, 255, 255], 210);
      pc.px(cx - rx * 0.2, cy - ry * 0.68, [255, 255, 255]);
      if (has(m, 'gilded')) for (let i = 0; i < 4; i++) pc.fillEllipse(cx - 6 + i * 4, cy + 2 + (i & 1) * 3, 1.6, 1.6, C.gold[3]);
      cuteEyes(pc, cx + 1, cy - 2, C, f, { spacing: 6, h: 4 });
      if (f === 3) { pc.fillEllipse(cx + 4.5, cy + 4, 2.4, 1.8, [120, 20, 40]); pc.rect(cx + 3, cy + 3, 3, 1, [255, 255, 255]); }
      else { pc.rect(cx + 3, cy + 4, 3, 1, C.main[0]); pc.px(cx + 2, cy + 3, C.main[0]); pc.px(cx + 6, cy + 3, C.main[0]); }
      pc.px(cx - 1, cy + 2, [255, 140, 160], 140); pc.px(cx + 9, cy + 2, [255, 140, 160], 140);
      if (m.feature === 'spikes') for (let i = -2; i <= 2; i++) pc.poly([[cx + i * 4 - 2, cy - ry + 2], [cx + i * 4, cy - ry - 5 + Math.abs(i)], [cx + i * 4 + 2, cy - ry + 2]], C.light[3 - (i & 1)]);
      return { head: [cx, cy - ry], back: [cx - rx * 0.7, cy - ry * 0.5] };
    }
  },

  beast: {
    w: 52, h: 42, foot: 38,
    paint(pc, C, f, m) {
      const toad = has(m, 'toad');
      const bob = f === 1 || f === 2 ? -1 : 0;
      const lunge = f === 3 ? 3 : 0;
      const legSw = f === 1 ? 2 : f === 2 ? -2 : 0;
      if (toad) {
        pc.ball(24, 27 + bob, 16, 10, C.main, { bias: 0.05 });
        pc.ball(25, 31 + bob, 12, 5, C.light, { spec: false });
        pc.ball(17, 34, 6, 4, C.dark); pc.ball(33, 34, 6, 4, C.dark);
        for (const ex of [20, 30]) { pc.ball(ex, 17 + bob, 4.5, 4.5, C.main); pc.rect(ex - 1, 16 + bob, 3, 3, C.eyeDark); pc.px(ex - 1, 16 + bob, [255, 255, 255]); }
        pc.rect(16, 28 + bob, 18, 1, C.dark[0]);
        if (f === 3) pc.line(34, 28, 46, 26, [230, 90, 120], 2);
        for (let i = 0; i < 5; i++) pc.fillEllipse(14 + i * 5, 22 + (i & 1) * 3 + bob, 1.4, 1.2, C.acc[2]);
        return { head: [25, 13], back: [16, 20] };
      }
      // legs (back pair darker)
      for (const [lx, d] of [[15, 1], [31, 1], [19, 0], [35, 0]]) {
        const sw = d ? -legSw : legSw;
        pc.cyl(lx + sw * 0.5, 29, 4, 8, d ? C.dark : C.main);
        pc.box(lx - 0.5 + sw * 0.5, 35, 5, 3, C.dark, { round: 1 });
      }
      // tail
      pc.line(10, 24 + bob, 4, 18 + bob - (f & 1) * 2, C.dark[2], 3);
      // body
      pc.ball(24 + lunge * 0.3, 25 + bob, 15, 10, C.main, { bias: 0.04 });
      pc.ball(25 + lunge * 0.3, 30 + bob, 11, 4.5, C.light, { spec: false });
      // bristles / mane
      for (let i = 0; i < 6; i++) pc.poly([[14 + i * 4, 17 + bob], [16 + i * 4, 12 + bob + (i & 1)], [18 + i * 4, 17 + bob]], C.dark[2 + (i & 1)]);
      // head
      const hx = 39 + lunge, hy = 21 + bob;
      pc.ball(hx, hy, 8.5, 8, C.main);
      pc.ball(hx + 6, hy + 3, 4.5, 3.5, C.light, { spec: false });
      pc.fillEllipse(hx + 9.5, hy + 2, 1.2, 1, C.eyeDark);
      pc.poly([[hx - 5, hy - 5], [hx - 3, hy - 12], [hx, hy - 6]], C.dark[2]);
      pc.rect(hx + 1, hy - 3, 3, 3, C.eyeDark); pc.px(hx + 1, hy - 3, [255, 255, 255]);
      if (m.feature === 'horns' || has(m, 'boar')) {
        pc.line(hx + 6, hy + 4, hx + 10, hy - 1, C.white[3], 2);
      }
      if (has(m, 'gnawer')) { pc.rect(hx + 8, hy + 5, 2, 3, C.white[4]); pc.ball(hx - 3, hy - 8, 3.2, 3.2, C.light); }
      if (f === 3) { pc.rect(hx + 5, hy + 5, 6, 2, [110, 25, 35]); pc.px(hx + 6, hy + 5, [255, 255, 255]); pc.px(hx + 9, hy + 5, [255, 255, 255]); }
      return { head: [hx, hy - 8], back: [22, 16] };
    }
  },

  wolf: {
    w: 56, h: 42, foot: 38,
    paint(pc, C, f, m) {
      const bob = f === 1 ? -1 : 0;
      const lunge = f === 3 ? 4 : 0;
      const s = f === 1 ? 3 : f === 2 ? -3 : 0;
      for (const [lx, d, ph] of [[14, 1, 1], [32, 1, -1], [18, 0, -1], [36, 0, 1]]) {
        const sw = s * ph;
        pc.line(lx, 27, lx + sw * 0.6, 34, d ? C.dark[1] : C.main[2], 3);
        pc.box(lx - 1.5 + sw * 0.6, 34, 4, 3, C.dark, { round: 1 });
      }
      // bushy tail
      pc.ball(8, 20 + bob - (f & 1), 7, 3.5, C.main, { bias: 0.1 });
      pc.ball(4, 17 + bob - (f & 1), 3.5, 2.5, C.light, { spec: false });
      // body + chest
      pc.ball(23 + lunge * 0.3, 24 + bob, 14, 7.5, C.main, { bias: 0.06 });
      pc.ball(33 + lunge * 0.5, 23 + bob, 7.5, 8, C.main);
      pc.ball(34 + lunge * 0.5, 27 + bob, 5, 4.5, C.light, { spec: false });
      // fur ridge
      for (let i = 0; i < 7; i++) pc.poly([[12 + i * 4, 18 + bob], [15 + i * 4, 13 + bob + (i % 2)], [17 + i * 4, 18 + bob]], C.dark[2 + (i % 2)]);
      // head
      const hx = 42 + lunge, hy = 16 + bob + (f === 3 ? 2 : 0);
      pc.ball(hx, hy, 7, 6, C.main);
      pc.ball(hx + 6, hy + 2, 4.5, 2.6, C.light, { spec: false });
      pc.fillEllipse(hx + 10, hy + 1.5, 1.1, 1, C.eyeDark);
      pc.poly([[hx - 5, hy - 3], [hx - 4, hy - 11], [hx - 1, hy - 4]], C.dark[2]);
      pc.poly([[hx - 1, hy - 4], [hx + 1, hy - 11], [hx + 3, hy - 4]], C.main[3]);
      pc.rect(hx + 1, hy - 2, 3, 2, C.acc[4]); pc.px(hx + 3, hy - 2, [255, 255, 255]);
      if (f === 3) {
        pc.rect(hx + 3, hy + 4, 8, 3, [110, 22, 32]);
        for (let i = 0; i < 4; i++) pc.px(hx + 4 + i * 2, hy + 4, [255, 255, 255]);
      }
      return { head: [hx, hy - 9], back: [22, 15] };
    }
  },

  insect: {
    w: 50, h: 44, foot: 40,
    paint(pc, C, f, m) {
      const fly = !has(m, 'scorpion', 'scarab', 'mantis');
      const lift = fly ? -8 + (f === 1 ? -2 : f === 2 ? 1 : 0) : 0;
      const lunge = f === 3 ? 3 : 0;
      const sc = has(m, 'scorpion');
      const scarab = has(m, 'scarab');
      const mantis = has(m, 'mantis');
      const y0 = 26 + lift;
      // legs
      for (let i = 0; i < 3; i++) {
        const lx = 20 + i * 5;
        const sw = (f & 1) ? (i & 1 ? 2 : -2) : 0;
        pc.line(lx, y0 + 2, lx - 3 + sw, y0 + 9 - lift * 0.4, C.dark[1], 1.5);
        pc.line(lx + 2, y0 + 2, lx + 4 - sw, y0 + 10 - lift * 0.4, C.dark[2], 1.5);
      }
      if (sc) {
        // curled tail with stinger
        const pts = [[12, 26], [6, 20], [6, 12], [11, 7], [18, 8]];
        for (let i = 0; i < pts.length; i++) pc.ball(pts[i][0], pts[i][1] - (f === 3 ? 2 : 0), 4 - i * 0.4, 3.6 - i * 0.4, C.main);
        pc.poly([[18, 5], [24, 9 + (f === 3 ? 4 : 0)], [18, 11]], C.acc[3]);
        pc.ball(20, 27, 10, 6, C.main);
        for (let i = 0; i < 3; i++) pc.rect(14 + i * 5, 23, 1, 7, C.dark[1]);
        pc.ball(34 + lunge, 26, 6, 5, C.main);
        // pincers
        pc.ball(42 + lunge, 22, 4.5, 3.5, C.light); pc.poly([[45 + lunge, 19], [50 + lunge, 18 + (f === 3 ? 2 : 0)], [46 + lunge, 22]], C.light[3]);
        pc.ball(43 + lunge, 30, 4.5, 3.5, C.main); pc.poly([[46 + lunge, 29], [51 + lunge, 31], [46 + lunge, 32]], C.main[3]);
        pc.rect(36 + lunge, 24, 2, 2, C.acc[4]);
        return { head: [34, 19], back: [18, 19] };
      }
      if (scarab) {
        pc.ball(22, 27, 13, 9, C.main, { bias: 0.1 });
        pc.line(22, 18, 22, 35, C.dark[1], 1);
        pc.fillEllipse(17, 23, 4, 2, C.light[4], 160);
        pc.ball(36 + lunge, 28, 6, 5, C.dark);
        pc.line(40 + lunge, 25, 46 + lunge, 18, C.dark[2], 2);
        pc.rect(37 + lunge, 26, 2, 2, C.acc[4]);
        if (m.feature === 'shield') pc.fillEllipse(22, 27, 4, 4, C.acc[3]);
        return { head: [36, 22], back: [20, 18] };
      }
      // wings (behind)
      if (fly || m.feature === 'wings') {
        const wf = f % 2 === 0 ? -4 : 2;
        pc.fillEllipse(20, y0 - 9 + wf, 9, 4.5, [220, 240, 255], 150);
        pc.fillEllipse(26, y0 - 10 - wf * 0.5, 8, 4, [235, 248, 255], 170);
        pc.line(14, y0 - 9 + wf, 28, y0 - 9 + wf, [255, 255, 255], 1, 120);
      }
      // abdomen with stripes
      pc.ball(13, y0 + 1, 9, 6.5, C.main, { bias: 0.06 });
      if (!mantis) for (let i = 0; i < 3; i++) pc.rect(8 + i * 4, y0 - 4 + Math.abs(1 - i), 2, 9 - Math.abs(1 - i) * 2, C.dark[1]);
      pc.poly([[4, y0 + 1], [-1, y0 + 4], [5, y0 + 3]], C.dark[1]);
      pc.ball(25, y0 - 1, 6, 5.5, C.dark);
      const hx = 33 + lunge;
      pc.ball(hx, y0 - 3, 5.5, 5, C.main);
      pc.ball(hx + 2, y0 - 4, 3, 3.2, C.acc, { bias: 0.2 });
      pc.px(hx + 1, y0 - 6, [255, 255, 255]);
      pc.line(hx + 1, y0 - 8, hx + 4, y0 - 14, C.dark[1], 1);
      pc.line(hx - 1, y0 - 8, hx, y0 - 15, C.dark[1], 1);
      if (mantis || m.feature === 'blade') {
        pc.line(hx - 2, y0 + 1, hx + 6 + lunge, y0 - 6, C.light[3], 2);
        pc.line(hx + 6 + lunge, y0 - 6, hx + 10 + lunge * 1.5, y0 + 4, C.light[4], 2);
      }
      return { head: [hx, y0 - 9], back: [18, y0 - 6] };
    }
  },

  spider: {
    w: 56, h: 44, foot: 40,
    paint(pc, C, f, m) {
      const bob = f === 1 ? -1 : 0;
      const lunge = f === 3 ? 3 : 0;
      for (let i = 0; i < 4; i++) {
        const bx = 24 + i * 3;
        const sw = ((f + i) & 1) ? 2 : -1;
        pc.line(bx, 26 + bob, bx - 12 + i * 2, 18 + sw, C.dark[1], 2);
        pc.line(bx - 12 + i * 2, 18 + sw, bx - 16 + i * 3, 38, C.dark[1], 1.5);
        pc.line(bx + 2, 27 + bob, bx + 12 + i * 3, 20 - sw, C.dark[2], 2);
        pc.line(bx + 12 + i * 3, 20 - sw, bx + 14 + i * 3.5, 38, C.dark[2], 1.5);
      }
      pc.ball(17, 23 + bob, 12, 10, C.main, { bias: 0.08 });
      // markings
      pc.poly([[14, 17 + bob], [19, 20 + bob], [14, 23 + bob], [9, 20 + bob]], C.acc[3]);
      pc.fillEllipse(21, 26 + bob, 2, 1.5, C.acc[2]);
      if (m.feature === 'spikes') for (let i = 0; i < 4; i++) pc.poly([[8 + i * 5, 15 + bob], [10 + i * 5, 7 + bob], [12 + i * 5, 15 + bob]], C.light[3]);
      pc.ball(33 + lunge, 27 + bob, 7.5, 6.5, C.dark);
      for (const [ex, ey] of [[36, 24], [39, 25], [37, 27], [40, 27.5]]) pc.rect(ex + lunge, ey + bob, 1.6, 1.6, C.acc[4]);
      pc.line(38 + lunge, 31 + bob, 41 + lunge, 35 + bob - (f === 3 ? 2 : 0), C.white[2], 1.5);
      pc.line(35 + lunge, 32 + bob, 36 + lunge, 36 + bob, C.white[2], 1.5);
      return { head: [33, 19], back: [14, 12] };
    }
  },

  bat: {
    w: 54, h: 46, foot: 42,
    paint(pc, C, f, m) {
      const y = 16 + (f === 1 ? -3 : f === 2 ? 2 : 0);
      const flap = f === 0 ? 0 : f === 1 ? -7 : f === 2 ? 6 : -2;
      const W = C.dark;
      for (const s of [-1, 1]) {
        const bx = 27 + s * 4;
        pc.poly([[bx, y - 2], [bx + s * 22, y - 8 + flap], [bx + s * 20, y + 4 + flap * 0.5], [bx + s * 15, y + 2 + flap * 0.3], [bx + s * 11, y + 8], [bx + s * 5, y + 4]],
          (x, yy) => W[(Math.floor(x / pc.k) + Math.floor(yy / pc.k)) % 6 === 0 ? 1 : s < 0 ? 3 : 2]);
        pc.line(bx, y - 2, bx + s * 22, y - 8 + flap, W[0], 1);
      }
      pc.ball(27, y + 2, 7, 7.5, C.main, { bias: 0.08 });
      pc.poly([[22, y - 3], [21, y - 11], [25, y - 5]], C.main[3]);
      pc.poly([[32, y - 3], [33, y - 11], [29, y - 5]], C.main[2]);
      pc.rect(24, y + 1, 2, 2, C.acc[4]); pc.rect(29, y + 1, 2, 2, C.acc[4]);
      pc.px(25, y + 6, [255, 255, 255]); pc.px(29, y + 6, [255, 255, 255]);
      if (f === 3) pc.rect(25, y + 5, 5, 2, [120, 20, 40]);
      return { head: [27, y - 8], back: [27, y - 4], floats: true };
    }
  },

  wisp: {
    w: 44, h: 50, foot: 46,
    paint(pc, C, f, m) {
      const y = 22 + [0, -2, 1, -1][f];
      if (has(m, 'beholder')) {
        for (let i = 0; i < 5; i++) {
          const a = -2.4 + i * 0.45;
          const ex = 22 + Math.cos(a) * 16, ey = y + Math.sin(a) * 15;
          pc.line(22 + Math.cos(a) * 9, y + Math.sin(a) * 9, ex, ey, C.dark[2], 2);
          pc.ball(ex, ey, 2.6, 2.6, C.white); pc.px(ex, ey, C.acc[3]);
        }
        pc.ball(22, y + 2, 12, 11.5, C.main, { bias: 0.06 });
        pc.ball(23, y + 1, 6.5, 6.5, C.white, { spec: false });
        pc.ball(24, y + 1, 3.6, 3.6, C.acc, { bias: 0.15 });
        pc.rect(24, y, 2, 2, C.eyeDark);
        pc.rect(16, y + 8, 12, 2, [80, 10, 30]);
        for (let i = 0; i < 5; i++) pc.px(17 + i * 2, y + 8, [255, 255, 255]);
        return { head: [22, y - 12], back: [14, y - 6], floats: true };
      }
      if (has(m, 'pixie')) {
        const wf = f & 1 ? -2 : 1;
        pc.fillEllipse(15, y - 3 + wf, 7, 5, C.light[3], 150);
        pc.fillEllipse(29, y - 3 + wf, 7, 5, C.light[3], 150);
        pc.fillEllipse(16, y + 5 - wf, 5, 3, C.light[2], 140);
        pc.fillEllipse(28, y + 5 - wf, 5, 3, C.light[2], 140);
        pc.ball(22, y + 7, 4, 6, C.main);
        pc.ball(22, y - 2, 5.5, 5.5, ramp('#f6d2b0'), { spec: false });
        pc.ball(22, y - 5, 6, 4, C.main, { clipFn: (u, v) => v < 0.2 });
        pc.rect(19, y - 2, 2, 2, C.eyeDark); pc.rect(24, y - 2, 2, 2, C.eyeDark);
        return { head: [22, y - 9], back: [22, y], floats: true };
      }
      // flame-tailed wisp / spirit
      const t = f;
      pc.poly([[22 - 9, y + 2], [22 - 4 + (t & 1) * 2, y + 22], [22 + 1, y + 13], [22 + 5 - (t & 1) * 2, y + 20], [22 + 9, y + 2]], (x, yy) => C.main[(yy / pc.k) > y + 12 ? 1 : 2], 210);
      pc.ball(22, y, 10, 10, C.main, { bias: 0.22 });
      pc.ball(21, y - 1, 6, 6, C.light, { bias: 0.25, spec: true });
      if (has(m, 'spirit', 'miner')) {
        pc.ball(22, y - 3, 10.5, 9, C.dark, { clipFn: (u, v) => !(Math.abs(u) < 0.55 && v > -0.35) });
      }
      pc.rect(18, y - 1, 2, 3, C.eyeDark); pc.rect(24, y - 1, 2, 3, C.eyeDark);
      pc.px(18, y - 1, [255, 255, 255]); pc.px(24, y - 1, [255, 255, 255]);
      if (f === 3) pc.fillEllipse(22, y + 5, 2, 1.6, C.eyeDark);
      return { head: [22, y - 11], back: [14, y - 4], floats: true };
    }
  },

  plant: {
    w: 46, h: 50, foot: 46,
    paint(pc, C, f, m) {
      const bob = f === 1 ? 1 : 0;
      if (has(m, 'treant', 'elderent', 'ent')) {
        // roots / legs
        pc.line(16, 40, 10, 46, C.dark[1], 3); pc.line(30, 40, 36, 46, C.dark[1], 3);
        pc.cyl(14, 22 + bob, 18, 22, C.main);
        for (let i = 0; i < 4; i++) pc.line(16 + i * 4, 24 + bob, 17 + i * 4, 42, C.main[1], 1);
        // canopy
        const L = C.light;
        pc.ball(14, 16 + bob, 9, 7, ramp(m.colors[2]), { bias: 0.05 });
        pc.ball(33, 15 + bob, 9, 7, ramp(m.colors[2]));
        pc.ball(23, 9 + bob, 11, 8, ramp(m.colors[2]), { bias: 0.1 });
        // arms (branches)
        const aw = f === 3 ? -6 : 0;
        pc.line(14, 28 + bob, 5, 22 + bob + aw, C.main[2], 3);
        pc.line(32, 28 + bob, 42, 24 + bob + aw, C.main[2], 3);
        // face hollows
        pc.rect(17, 27 + bob, 4, 3, C.eyeDark); pc.rect(25, 27 + bob, 4, 3, C.eyeDark);
        pc.rect(18, 28 + bob, 2, 1, C.acc[4]); pc.rect(26, 28 + bob, 2, 1, C.acc[4]);
        pc.rect(19, 34 + bob, 8, 2, C.eyeDark);
        void L;
        return { head: [23, 2], back: [12, 10] };
      }
      if (has(m, 'vine', 'strangler')) {
        for (let i = 0; i < 3; i++) {
          const ph = f + i;
          pc.line(14 + i * 9, 45, 10 + i * 11 + (ph & 1) * 3, 28 - i * 3, C.dark[2 + (i & 1)], 3);
        }
        pc.ball(22, 40, 11, 6, C.dark);
        const hy = 18 + (f === 3 ? -3 : 0);
        pc.line(22, 38, 24, hy + 6, C.main[2], 3);
        for (let p = 0; p < 6; p++) {
          const a = p * (Math.PI / 3);
          pc.ball(25 + Math.cos(a) * 7, hy + Math.sin(a) * 6, 4, 3.5, C.acc);
        }
        pc.ball(25, hy, 6, 5.5, C.main);
        pc.rect(21, hy + 1, 9, 3, [90, 10, 30]);
        for (let i = 0; i < 4; i++) pc.px(22 + i * 2, hy + 1, [255, 255, 255]);
        return { head: [25, hy - 8], back: [16, 26] };
      }
      // mushroom
      pc.cyl(15, 26 + bob, 14, 16 - bob, C.light);
      pc.ball(22, 33 + bob, 7.5, 9, C.light, { spec: false });
      pc.ball(22, 22 + bob, 17, 11, C.main, { clipFn: (u, v) => v < 0.42, bias: 0.06 });
      for (const [sx, sy, r] of [[14, 17, 2.6], [24, 14, 3], [31, 20, 2.2], [19, 22, 1.8]]) pc.fillEllipse(sx, sy + bob, r, r * 0.8, C.light[4]);
      cuteEyes(pc, 18, 30 + bob, C, f, { spacing: 6, h: 3 });
      if (f === 3) pc.rect(20, 35 + bob, 4, 2, [110, 20, 35]);
      pc.box(15, 41, 5, 4, C.dark, { round: 1 }); pc.box(25, 41, 5, 4, C.dark, { round: 1 });
      return { head: [22, 10], back: [10, 18] };
    }
  },

  mimic: {
    w: 46, h: 44, foot: 40,
    paint(pc, C, f, m) {
      const open = f === 3 ? 10 : f === 1 ? 3 : 1;
      pc.box(8, 22, 30, 18, C.main, { grad: true, round: 1 });
      for (const bx of [10, 34]) pc.rect(bx, 22, 3, 18, C.gold[2]);
      pc.rect(8, 30, 30, 2, C.gold[1]);
      pc.rect(21, 28, 5, 6, C.gold[3]); pc.rect(22, 30, 3, 2, C.eyeDark);
      // mouth interior + teeth
      if (open > 1) {
        pc.rect(9, 22 - open, 28, open, [80, 10, 24]);
        for (let i = 0; i < 7; i++) {
          pc.poly([[10 + i * 4, 22 - open], [12 + i * 4, 22 - open + 3], [14 + i * 4, 22 - open]], C.white[4]);
          pc.poly([[10 + i * 4, 22], [12 + i * 4, 19], [14 + i * 4, 22]], C.white[3]);
        }
        if (f === 3) pc.line(20, 18, 40, 30, [230, 80, 120], 3);
      }
      // lid
      pc.box(8, 12 - open, 30, 10, C.main, { grad: true, round: 3 });
      pc.rect(8, 20 - open, 30, 2, C.gold[2]);
      pc.rect(10, 12 - open, 3, 10, C.gold[3]); pc.rect(34, 12 - open, 3, 10, C.gold[3]);
      pc.rect(16, 23, 3, 2, C.acc[4]); pc.rect(27, 23, 3, 2, C.acc[4]);
      return { head: [23, 6], back: [12, 14] };
    }
  },

  golem: {
    w: 50, h: 54, foot: 50,
    paint(pc, C, f, m) {
      const bob = f === 1 ? 1 : 0;
      const metal = has(m, 'automaton');
      const R = metal ? C.main : C.main;
      const aw = f === 3 ? -8 : 0;
      // legs
      pc.box(14, 39, 8, 11, C.dark, { round: 2 }); pc.box(28, 39, 8, 11, C.dark, { round: 2 });
      // torso
      pc.box(10, 18 + bob, 30, 23, R, { round: 4, grad: true });
      // cracks / plates
      if (metal) { for (let i = 0; i < 3; i++) pc.fillEllipse(14 + i * 11, 22 + bob, 1.2, 1.2, C.gold[3]); }
      else { pc.line(14, 24 + bob, 19, 30 + bob, R[0], 1); pc.line(33, 22 + bob, 30, 34 + bob, R[0], 1); }
      // glowing core
      pc.ball(25, 29 + bob, 4.5, 4.5, C.acc, { bias: 0.3 });
      pc.px(24, 27 + bob, [255, 255, 255]);
      // head
      pc.box(18, 8 + bob, 14, 11, R, { round: 3, grad: true });
      pc.rect(20, 12 + bob, 3, 2, C.acc[4]); pc.rect(27, 12 + bob, 3, 2, C.acc[4]);
      // boulder arms
      pc.ball(8, 27 + bob + aw * 0.4, 6.5, 8, C.dark);
      pc.ball(42, 27 + bob + aw, 6.5, 8, C.dark);
      pc.ball(42, 37 + bob + aw, 5.5, 5, R);
      pc.ball(8, 37 + bob, 5.5, 5, R);
      if (m.feature === 'aura' || has(m, 'rune')) for (let i = 0; i < 4; i++) pc.rect(13 + i * 7, 36 + bob, 2, 2, C.acc[4]);
      return { head: [25, 4], back: [14, 16] };
    }
  },

  drake: {
    w: 60, h: 46, foot: 42,
    paint(pc, C, f, m) {
      const bob = f === 1 ? -1 : 0;
      const lunge = f === 3 ? 3 : 0;
      const s = f === 1 ? 2 : f === 2 ? -2 : 0;
      // tail
      for (let i = 0; i < 6; i++) pc.ball(16 - i * 2.6, 30 - i * 1.2 + Math.sin(i + f) * 1, 4 - i * 0.5, 3.4 - i * 0.45, C.main);
      // wings
      if (m.feature === 'wings' || has(m, 'wyrm', 'drake')) {
        const wf = f % 2 ? -3 : 1;
        pc.poly([[24, 20 + bob], [14, 5 + wf], [20, 9 + wf], [24, 4 + wf], [30, 18 + bob]], (x, y) => C.dark[(Math.floor(x / pc.k) % 4 === 0) ? 1 : 2]);
      }
      for (const [lx, d, ph] of [[18, 1, 1], [30, 1, -1], [22, 0, -1], [33, 0, 1]]) {
        pc.cyl(lx + s * ph * 0.5, 31, 4, 7, d ? C.dark : C.main);
        pc.box(lx - 1 + s * ph * 0.5, 37, 6, 3, C.dark, { round: 1 });
      }
      pc.ball(25, 28 + bob, 12, 8, C.main, { bias: 0.05 });
      pc.ball(26, 32 + bob, 9, 3.5, C.light, { spec: false });
      for (let i = 0; i < 5; i++) pc.poly([[17 + i * 4, 21 + bob], [19 + i * 4, 16 + bob], [21 + i * 4, 21 + bob]], C.acc[2 + (i & 1)]);
      // neck + head
      pc.line(33, 26 + bob, 39 + lunge, 18 + bob, C.main[2], 6);
      const hx = 42 + lunge, hy = 15 + bob;
      pc.ball(hx, hy, 6.5, 5.5, C.main);
      pc.ball(hx + 6, hy + 2, 4.5, 3, C.main, { spec: false });
      pc.poly([[hx - 4, hy - 3], [hx - 9, hy - 9], [hx - 2, hy - 5]], C.light[3]);
      pc.rect(hx + 1, hy - 2, 2, 2, C.acc[4]); pc.px(hx + 1, hy - 2, [255, 255, 255]);
      if (f === 3) { pc.rect(hx + 4, hy + 4, 7, 2, [120, 25, 30]); pc.fillEllipse(hx + 13, hy + 4, 3, 2, C.acc[4], 200); }
      return { head: [hx, hy - 8], back: [24, 18] };
    }
  },

  crab: {
    w: 56, h: 40, foot: 36,
    paint(pc, C, f, m) {
      const bob = f === 1 ? -1 : 0;
      const snap = f === 3 ? 3 : 0;
      for (let i = 0; i < 3; i++) {
        const sw = ((f + i) & 1) ? 1.5 : -1;
        pc.line(18 - i * 3, 26, 8 - i * 3 + sw, 35, C.dark[1], 2);
        pc.line(38 + i * 3, 26, 48 + i * 3 - sw, 35, C.dark[2], 2);
      }
      pc.ball(28, 24 + bob, 16, 9.5, C.main, { bias: 0.08 });
      for (const [sx, sy] of [[21, 19], [30, 17], [36, 22]]) pc.fillEllipse(sx, sy + bob, 2, 1.4, C.light[3]);
      if (m.feature === 'shield') pc.ball(28, 21 + bob, 7, 4.5, C.light, { bias: 0.15 });
      // eye stalks
      for (const ex of [24, 32]) { pc.line(ex, 16 + bob, ex, 10 + bob, C.dark[2], 1.5); pc.ball(ex, 9 + bob, 2.2, 2.2, C.white); pc.px(ex, 9 + bob, C.eyeDark); }
      // claws
      pc.ball(9, 20 + bob - snap, 6, 5, C.main); pc.poly([[4, 16 - snap], [2, 11 - snap * 1.5], [8, 15 - snap]], C.main[3]);
      pc.ball(47, 20 + bob - snap, 6, 5, C.main); pc.poly([[52, 16 - snap], [54, 11 - snap * 1.5], [48, 15 - snap]], C.main[2]);
      return { head: [28, 6], back: [28, 14] };
    }
  },

  worm: {
    w: 50, h: 54, foot: 50,
    paint(pc, C, f, m) {
      const cobra = has(m, 'cobra');
      const segs = 8;
      const rise = f === 3 ? -4 : 0;
      pc.fillEllipse(16, 48, 12, 3, C.dark[0], 200);
      let hx = 0, hy = 0;
      for (let i = 0; i < segs; i++) {
        const t = i / (segs - 1);
        const x = 10 + t * 22 + Math.sin(t * 3 + f * 0.9) * 3;
        const y = 46 - t * 30 + rise * t;
        const r = 7.5 - t * 2 + (cobra ? -1 : 0);
        pc.ball(x, y, r, r * 0.92, i % 2 ? C.main : C.dark, { bias: 0.04 });
        pc.ball(x + 1, y + r * 0.4, r * 0.55, r * 0.35, C.light, { spec: false });
        hx = x; hy = y;
      }
      if (cobra) {
        pc.ball(hx - 1, hy - 1, 9, 8, C.main, { bias: 0.1 });
        pc.fillEllipse(hx - 1, hy, 4, 4.5, C.light[3]);
      }
      pc.ball(hx + 4, hy - 2, 6, 5.5, C.main);
      if (m.feature === 'spikes') for (let i = 0; i < 4; i++) pc.poly([[hx - 6 + i * 3, hy - 6], [hx - 5 + i * 3, hy - 11], [hx - 3 + i * 3, hy - 6]], C.light[3]);
      if (f === 3 || has(m, 'borer', 'sandworm')) {
        pc.fillEllipse(hx + 8, hy - 1, 3.5, 3.5, [90, 12, 28]);
        for (let a = 0; a < 6; a++) pc.px(hx + 8 + Math.cos(a) * 3, hy - 1 + Math.sin(a) * 3, [255, 255, 255]);
      }
      pc.rect(hx + 4, hy - 5, 2, 2, C.acc[4]);
      if (f === 3 && cobra) pc.line(hx + 9, hy + 1, hx + 14, hy + 3, [230, 60, 90], 1);
      return { head: [hx, hy - 10], back: [hx - 8, hy] };
    }
  },

  dragon: {
    w: 88, h: 82, foot: 76,
    paint(pc, C, f, m) {
      const yOff = 10;
      const bob = (f === 1 ? -2 : f === 2 ? 1 : 0) + yOff;
      const lunge = f === 3 ? 4 : 0;
      const bones = has(m, 'dracolich', 'bone');
      // tail
      for (let i = 0; i < 9; i++) pc.ball(24 - i * 2.8, 50 + yOff - i * 1.6 + Math.sin(i * 0.8 + f) * 1.5, 6 - i * 0.55, 5 - i * 0.48, bones ? C.white : C.main);
      pc.poly([[2, 32 + yOff + f], [-2, 26 + yOff + f], [4, 29 + yOff + f]], C.acc[3]);
      // far wing
      const wf = (f === 1 ? -6 : f === 2 ? 4 : 0) + yOff;
      const wing = (ox, dark) => {
        const W = dark ? C.dark : C.main;
        pc.poly([[34 + ox, 34 + bob], [16 + ox, 6 + wf], [26 + ox, 14 + wf], [32 + ox, 2 + wf], [40 + ox, 16 + wf * 0.6], [48 + ox, 8 + wf], [50 + ox, 30 + bob]],
          (x, y) => (bones && (Math.floor(x / pc.k) % 5 !== 0) ? null : W[(Math.floor(x / pc.k + y / pc.k) % 7 === 0) ? 1 : dark ? 1 : 2]), 255);
        pc.line(34 + ox, 34 + bob, 16 + ox, 6 + wf, C.dark[0], 1.5);
        pc.line(34 + ox, 34 + bob, 32 + ox, 2 + wf, C.dark[0], 1.5);
        pc.line(34 + ox, 34 + bob, 48 + ox, 8 + wf, C.dark[0], 1.5);
      };
      wing(6, true);
      // hind legs
      pc.cyl(26, 46 + bob, 7, 14 - (bob - yOff), C.dark);
      pc.box(24, 58 + yOff, 10, 5, C.dark, { round: 2 });
      // body
      pc.ball(38, 42 + bob, 19, 13, bones ? C.white : C.main, { bias: 0.05 });
      if (bones) for (let i = 0; i < 5; i++) pc.rect(28 + i * 5, 36 + bob, 2, 12, C.dark[1]);
      pc.ball(42, 48 + bob, 13, 5, C.light, { spec: false });
      for (let i = 0; i < 6; i++) pc.poly([[24 + i * 5, 31 + bob], [27 + i * 5, 23 + bob - (i % 2) * 2], [30 + i * 5, 31 + bob]], C.acc[2 + (i % 2)]);
      // front legs
      pc.cyl(46 + lunge * 0.3, 48 + bob, 7, 12 - (bob - yOff), C.main);
      pc.box(45 + lunge * 0.3, 58 + yOff, 11, 5, C.dark, { round: 2 });
      for (let i = 0; i < 3; i++) pc.px(46 + i * 3 + lunge * 0.3, 63 + yOff, C.white[4]);
      // near wing
      wing(0, false);
      // neck
      for (let i = 0; i < 5; i++) pc.ball(52 + i * 3 + lunge * (i / 5), 36 - i * 4.5 + bob, 6 - i * 0.3, 5.5 - i * 0.3, bones ? C.white : C.main);
      const hx = 68 + lunge, hy = 14 + bob + (f === 3 ? 4 : 0);
      pc.ball(hx, hy, 8, 7, bones ? C.white : C.main, { bias: 0.08 });
      pc.ball(hx + 8, hy + 3, 6, 4, bones ? C.white : C.main);
      // jaw
      pc.box(hx + 2, hy + 5 + (f === 3 ? 2 : 0), 12, 3, C.dark, { round: 1 });
      if (f === 3) { pc.rect(hx + 4, hy + 5, 10, 2, [120, 20, 24]); for (let i = 0; i < 4; i++) pc.px(hx + 5 + i * 2, hy + 5, [255, 255, 255]); pc.fillEllipse(hx + 18, hy + 6, 4, 3, C.acc[4], 220); }
      // horns
      pc.poly([[hx - 5, hy - 4], [hx - 14, hy - 12], [hx - 3, hy - 7]], C.light[3]);
      pc.poly([[hx - 1, hy - 6], [hx - 6, hy - 16], [hx + 2, hy - 7]], C.light[4]);
      pc.rect(hx + 2, hy - 2, 3, 2, C.acc[4]); pc.px(hx + 4, hy - 2, [255, 255, 255]);
      pc.px(hx + 12, hy + 1, C.eyeDark);
      return { head: [hx - 1, hy - 11], back: [34, 24 + yOff] };
    }
  }
};

// Humanoid monster looks
function humanoidLook(m) {
  const [c0, c1, c2, c3] = m.colors;
  const base = {
    skin: '#f2cba2', hair: c1, hairStyle: 'messy', eyes: c3, outfit: 'tunic', cloth: c0, cloth2: c1, trim: c3,
    pants: c1, boots: '#4a3424', weapon: 'sword', headgear: 'none', cape: null, gem: c3
  };
  const sh = m.shape;
  const feat = m.feature;
  if (sh === 'goblin') {
    Object.assign(base, { skin: c0, hair: c1, hairStyle: 'none', ears: 'goblin', fangs: true, outfit: 'rags', cloth: c2, cloth2: c1, pants: c1, weapon: feat === 'staff' ? 'staff' : feat === 'blade' ? 'dagger' : has(m, 'archer') ? 'bow' : 'axe', eyes: '#ff3b3b' });
    if (feat === 'crown') Object.assign(base, { headgear: 'crown', cape: c1, weapon: 'axe', pauldrons: true });
  } else if (sh === 'human') {
    Object.assign(base, { outfit: has(m, 'elf') ? 'rogue' : 'tunic', headgear: has(m, 'bandit', 'raider') ? 'bandana' : 'hood', scarfColor: c0, hair: c1, cloth: c0, cloth2: c1, weapon: has(m, 'ranger', 'elf') ? 'bow' : 'sword', ears: has(m, 'elf') ? 'elf' : null, eyes: c3 });
    if (has(m, 'elf')) Object.assign(base, { skin: '#9a8ab8', hair: '#e8e4f0', hairStyle: 'long', headgear: 'none' });
  } else if (sh === 'knight') {
    Object.assign(base, { outfit: 'plate', headgear: 'fullhelm', visor: c3, cloth: c0, cloth2: c0, trim: c2, cape: c1, weapon: has(m, 'lancer') ? 'spear' : 'greatsword', pauldrons: true });
    if (has(m, 'anubis')) Object.assign(base, { headgear: 'fullhelm', horns: '#1a1721', cloth2: '#2a2633', trim: '#e6b847', weapon: 'spear' });
    if (has(m, 'pharaoh')) Object.assign(base, { headgear: 'crown', hairStyle: 'none', face: 'skull', eyeGlow: c2, cloth2: c0, cloth: c1, trim: '#f5ce5b', cape: c1, weapon: 'scythe' });
  } else if (sh === 'mage') {
    Object.assign(base, { outfit: 'darkrobe', headgear: has(m, 'witch') ? 'wizard' : 'cowl', face: has(m, 'witch') ? 'normal' : 'hidden', eyeGlow: c3, cloth: c0, cloth2: c1, trim: c2, weapon: has(m, 'necro', 'lich', 'priest') ? 'scythe' : 'staff', gem: c3, hair: c1 });
    if (has(m, 'witch')) Object.assign(base, { skin: '#b8d6a0', hairStyle: 'long', hair: c2 });
    if (feat === 'crown') base.headgear = 'crown';
  } else if (sh === 'undead') {
    if (has(m, 'skeleton')) Object.assign(base, { face: 'skull', outfit: 'bones', hairStyle: 'none', eyeGlow: c3, weapon: 'sword', boots: '#d6cfbe', pants: '#d6cfbe' });
    else if (has(m, 'scarecrow')) Object.assign(base, { face: 'hidden', eyeGlow: '#ff8a3d', outfit: 'rags', headgear: 'wizard', cloth: c0, hairStyle: 'none', weapon: 'scythe' });
    else if (has(m, 'mummy')) Object.assign(base, { skin: '#d8ccaa', face: 'normal', eyeGlow: c3, outfit: 'rags', cloth: '#cfc19b', hairStyle: 'none', headgear: 'headband', weapon: 'none' });
    else Object.assign(base, { skin: '#8fa088', face: 'normal', eyeGlow: c3, outfit: 'rags', cloth: c1, hairStyle: 'messy', hair: '#3a4038', weapon: 'none', fangs: true });
  } else if (sh === 'demon') {
    Object.assign(base, { skin: c0, hair: c1, hairStyle: 'spiky', horns: '#e8dcc0', wings: 'bat', wingColor: c1, wingSpan: 18, fangs: true, eyeGlow: c3, outfit: 'plate', cloth: c1, cloth2: c1, trim: c2, cape: c1, weapon: has(m, 'lord', 'balrog') ? 'greatsword' : 'axe', pauldrons: true });
    if (has(m, 'gargoyle')) Object.assign(base, { skin: c0, hairStyle: 'none', outfit: 'plate', cloth: c1, cloth2: c0, face: 'normal', weapon: 'none', cape: null, horns: c2, pauldrons: true });
    if (has(m, 'djinn')) Object.assign(base, { wings: null, outfit: 'robe', hairStyle: 'none', weapon: 'none', headgear: 'headband' });
    if (feat === 'crown') base.headgear = 'crown';
  } else if (sh === 'angel') {
    Object.assign(base, { skin: '#f6dcc4', hair: c2, hairStyle: 'long', wings: 'feather', wingColor: has(m, 'fallen') ? '#4a3a5c' : '#f6f2ea', halo: !has(m, 'fallen'), outfit: 'priest', cloth: c0, cloth2: c3, trim: '#f0cf6a', weapon: 'spear', eyes: c3 });
  }
  return base;
}

const HUMANOID = new Set(['goblin', 'human', 'knight', 'mage', 'undead', 'demon', 'angel']);

// ---------------------------------------------------------------------------
// Feature overlays
// ---------------------------------------------------------------------------
function paintFeatures(pc, C, m, anchors, f) {
  const [hx, hy] = anchors.head;
  const [bx, by] = anchors.back;
  const feat = m.feature;
  if (feat === 'crown' && !HUMANOID.has(m.shape)) {
    pc.rect(hx - 6, hy - 2, 12, 3, C.gold[3]);
    for (let i = 0; i < 3; i++) pc.poly([[hx - 6 + i * 4.5, hy - 2], [hx - 4 + i * 4.5, hy - 8], [hx - 2 + i * 4.5, hy - 2]], C.gold[3 + (i === 1 ? 1 : 0)]);
    pc.px(hx, hy - 1, [230, 50, 80]);
  }
  if (feat === 'horns' && !['beast', 'drake', 'dragon'].includes(m.shape) && !HUMANOID.has(m.shape)) {
    pc.poly([[hx - 5, hy + 2], [hx - 9, hy - 6], [hx - 3, hy]], C.bone[3]);
    pc.poly([[hx + 5, hy + 2], [hx + 9, hy - 6], [hx + 3, hy]], C.bone[2]);
  }
  if (feat === 'halo' && !HUMANOID.has(m.shape)) {
    pc.fillEllipse(hx, hy - 6, 9, 2.6, [255, 232, 130]);
    pc.fillEllipse(hx, hy - 6, 6, 1.2, [255, 250, 220]);
  }
  if (feat === 'frost') {
    for (let i = 0; i < 3; i++) pc.poly([[bx - 4 + i * 4, by + 2], [bx - 2 + i * 4, by - 6 - (i & 1) * 2], [bx + i * 4, by + 2]], ramp('#bfefff')[3 + (i & 1)]);
  }
  if (feat === 'flame') {
    for (let i = 0; i < 3; i++) pc.poly([[bx - 4 + i * 4, by + 2], [bx - 2 + i * 4 + ((f + i) & 1), by - 7 - (i & 1) * 2], [bx + i * 4, by + 2]], ramp('#ff8a33')[3 + ((f + i) & 1)]);
  }
  if (feat === 'wings' && !['bat', 'insect', 'drake', 'dragon', 'wisp'].includes(m.shape) && !HUMANOID.has(m.shape)) {
    const wf = f % 2 ? -2 : 1;
    pc.poly([[bx, by], [bx - 12, by - 9 + wf], [bx - 9, by + 1], [bx - 4, by + 3]], C.light[2]);
  }
}

// ---------------------------------------------------------------------------
// Sprite cache
// ---------------------------------------------------------------------------
const cache = new Map();

function tintWhite(src) {
  const c = makeCanvas(src.width, src.height);
  const ctx = c.getContext('2d');
  ctx.drawImage(src, 0, 0);
  ctx.globalCompositeOperation = 'source-atop';
  ctx.fillStyle = 'rgba(255,255,255,0.78)';
  ctx.fillRect(0, 0, c.width, c.height);
  return c;
}

export function getMonsterSprite(m) {
  if (cache.has(m.id)) return cache.get(m.id);
  const k = TIER_K[m.tier] || 1;
  const C = pal(m);
  let frames = [];
  let w, h, foot, floats = false;
  if (HUMANOID.has(m.shape)) {
    const look = humanoidLook(m);
    const kk = k * (m.shape === 'goblin' ? 0.92 : m.shape === 'demon' ? 1.12 : 1);
    const poses = [{ bob: 0 }, { walk: 1, bob: -1 }, { walk: 3, bob: -1 }, { atk: 2 }];
    frames = poses.map((pose, fi) => {
      const pc = new PixelCanvas(HFW, HFH, kk);
      paintHumanoid(pc, look, 'down', pose);
      paintFeatures(pc, C, m, { head: [24, 6], back: [16, 32] }, fi);
      pc.outline({ amt: 0.28 });
      return pc.toCanvas();
    });
    w = HFW * kk; h = HFH * kk; foot = HFOOT * kk;
    floats = m.shape === 'angel' || has(m, 'djinn', 'gargoyle');
  } else {
    const S = SHAPES[m.shape] || SHAPES.slime;
    for (let fi = 0; fi < 4; fi++) {
      const pc = new PixelCanvas(S.w, S.h, k);
      const anchors = S.paint(pc, C, fi, m) || { head: [S.w / 2, 4], back: [S.w / 3, S.h / 3] };
      paintFeatures(pc, C, m, anchors, fi);
      if (anchors.floats) floats = true;
      pc.outline({ amt: 0.28 });
      frames.push(pc.toCanvas());
    }
    w = S.w * k; h = S.h * k; foot = S.foot * k;
  }
  const sprite = {
    frames,
    left: frames.map(flipCanvasX),
    hurt: tintWhite(frames[0]),
    hurtLeft: null,
    w, h, foot, floats, k
  };
  sprite.hurtLeft = flipCanvasX(sprite.hurt);
  cache.set(m.id, sprite);
  return sprite;
}

const thumbCache = new Map();
export function monsterThumbUrl(m, size = 72) {
  const key = `${m.id}|${size}`;
  if (thumbCache.has(key)) return thumbCache.get(key);
  const sp = getMonsterSprite(m);
  const c = makeCanvas(size, size);
  const ctx = c.getContext('2d');
  ctx.imageSmoothingEnabled = false;
  const src = sp.frames[0];
  // trim transparent margins for a tight fit
  const t = trimBox(src);
  const sc = Math.min((size - 6) / t.w, (size - 6) / t.h);
  const iw = t.w * sc, ih = t.h * sc;
  ctx.fillStyle = 'rgba(0,0,0,0.18)';
  ctx.beginPath();
  ctx.ellipse(size / 2, size / 2 + ih / 2 - 2, iw * 0.38, 4, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.drawImage(src, t.x, t.y, t.w, t.h, (size - iw) / 2, (size - ih) / 2, iw, ih);
  const url = c.toDataURL();
  thumbCache.set(key, url);
  return url;
}

function trimBox(c) {
  const ctx = c.getContext('2d');
  const { data, width, height } = ctx.getImageData(0, 0, c.width, c.height);
  let x0 = width, y0 = height, x1 = 0, y1 = 0;
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    if (data[(y * width + x) * 4 + 3] > 20) { if (x < x0) x0 = x; if (y < y0) y0 = y; if (x > x1) x1 = x; if (y > y1) y1 = y; }
  }
  if (x1 < x0) return { x: 0, y: 0, w: width, h: height };
  return { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}

export { darken, hexToRgb };
