// Desalination explainer, 9:16, driven by a motion-studio timeline.json (window.__TL).
// One ink pen on warm paper; each scene draws itself on in step with the narration cues.
import { el, pen, shape, blot, paint, inkDefs, run, f, PEN, PAPER } from '../../lib/ink.ts';
import { spring, pendulum, seeded, wobble, ease, smooth, clamp, lerp } from '../../lib/motion.ts';
import { Figure, dropD } from './figure.ts';

interface Cue { text: string; highlight?: string; startSec: number; endSec: number }
interface TLScene { id: string; title: string; startSec: number; endSec: number; cues: Cue[] }
interface Timeline { totalSec: number; scenes: TLScene[] }
declare global { interface Window { __TL?: Timeline } }

const TL = window.__TL!;
const W = 540, H = 960, CX = 24, CY = 206, CW = 492, CH = 532;
const WATER = '#bcd6e6', WATER_D = '#6f9cbd', SAND = '#efe1c2', ACCENT = '#c8642a', FLAME = '#e58a3a', SALT = '#d9a441';
const TITLE_FONT = "'Purisa', 'NotoThai', sans-serif", SUB_FONT = "'NotoThai', sans-serif";

// ---------- small drawing helpers
const circD = (x: number, y: number, r: number) => `M${f(x - r)} ${f(y)} A${f(r)} ${f(r)} 0 1 0 ${f(x + r)} ${f(y)} A${f(r)} ${f(r)} 0 1 0 ${f(x - r)} ${f(y)}Z`;
const rectD = (x: number, y: number, w: number, h: number, r = 0) => r
  ? `M${f(x + r)} ${f(y)} L${f(x + w - r)} ${f(y)} Q${f(x + w)} ${f(y)} ${f(x + w)} ${f(y + r)} L${f(x + w)} ${f(y + h - r)} Q${f(x + w)} ${f(y + h)} ${f(x + w - r)} ${f(y + h)} L${f(x + r)} ${f(y + h)} Q${f(x)} ${f(y + h)} ${f(x)} ${f(y + h - r)} L${f(x)} ${f(y + r)} Q${f(x)} ${f(y)} ${f(x + r)} ${f(y)}Z`
  : `M${f(x)} ${f(y)} L${f(x + w)} ${f(y)} L${f(x + w)} ${f(y + h)} L${f(x)} ${f(y + h)}Z`;
const wavePts = (x0: number, x1: number, y: number, amp: number, len: number, ph: number) => {
  const P: string[] = [];
  for (let x = x0; x <= x1 + 0.01; x += 6) P.push(`${f(x)} ${f(y + amp * Math.sin((x / len) * Math.PI * 2 + ph))}`);
  return P;
};
const waveD = (x0: number, x1: number, y: number, amp: number, len: number, ph: number) => 'M' + wavePts(x0, x1, y, amp, len, ph).join(' L');
const seaD = (x0: number, x1: number, y: number, bottom: number, amp: number, len: number, ph: number) =>
  'M' + wavePts(x0, x1, y, amp, len, ph).join(' L') + ` L${f(x1)} ${f(bottom)} L${f(x0)} ${f(bottom)}Z`;
const dotsD = (pts: [number, number][], r = 1) => pts.map(([x, y]) => circD(x, y, r)).join(' ');
function txt(parent: Element, x: number, y: number, s: string, size = 15, anchor = 'middle', fam = TITLE_FONT, fill = 'currentColor'): SVGTextElement {
  const t = el('text', { x, y, 'font-size': size, 'text-anchor': anchor, 'font-family': fam, 'font-weight': 700, fill }, parent);
  t.textContent = s;
  return t;
}
function arrow(parent: Element, d: string, tip: [number, number], ang: number, w = PEN): SVGPathElement[] {
  const a = pen(parent, w); a.setAttribute('d', d);
  const r = (ang * Math.PI) / 180, k = 6;
  const h = pen(parent, w);
  h.setAttribute('d', `M${f(tip[0] - k * Math.cos(r - 0.5))} ${f(tip[1] - k * Math.sin(r - 0.5))} L${f(tip[0])} ${f(tip[1])} L${f(tip[0] - k * Math.cos(r + 0.5))} ${f(tip[1] - k * Math.sin(r + 0.5))}`);
  return [a, h];
}

// ---------- the page, the card, the header and the subtitle line
const svg = el('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': 'Line-art explainer: turning seawater into drinking water' });
document.querySelector('#stage')!.appendChild(svg);
const { filter, stripes, defs } = inkDefs(svg, 'd');
const shadowF = el('filter', { id: 'shadow', x: '-10%', y: '-10%', width: '120%', height: '120%' }, defs);
el('feGaussianBlur', { stdDeviation: 9 }, shadowF);
const clip = el('clipPath', { id: 'cardclip' }, defs);
el('rect', { x: 0, y: 0, width: CW, height: CH, rx: 18 }, clip);

el('rect', { x: 0, y: 0, width: W, height: H, fill: '#ebe8e2' }, svg);
el('rect', { x: CX + 2, y: CY + 12, width: CW - 4, height: CH, rx: 18, fill: 'rgba(40,34,26,.28)', filter: 'url(#shadow)' }, svg);
el('rect', { x: CX, y: CY, width: CW, height: CH, rx: 18, fill: PAPER, stroke: 'rgba(40,34,26,.14)', 'stroke-width': 1 }, svg);
const cardG = el('g', { transform: `translate(${CX} ${CY})`, 'clip-path': 'url(#cardclip)' }, svg);
const sceneRoot = el('g', { filter }, cardG);

// header: progress line with a dot per scene, a numbered badge and a hand-lettered title
const head = el('g', { filter }, svg);
const progBase = pen(head, 1.2); progBase.setAttribute('d', `M40 84 L500 84`); progBase.style.opacity = '0.22';
const prog = pen(head, 2.2);
const progDots = TL.scenes.map((s) => { const d = shape(head, 1.2); d.setAttribute('d', circD(40 + (460 * s.startSec) / TL.totalSec, 84, 4)); return d; });
const badge = shape(head, 1.6); badge.setAttribute('d', circD(60, 146, 25));
const badgeNum = txt(head, 60, 155, '01', 24);
const titleClipR = el('rect', { x: 92, y: 100, width: 0, height: 80 }, el('clipPath', { id: 'titleclip' }, defs));
const titleT = txt(el('g', { 'clip-path': 'url(#titleclip)' }, head), 98, 158, '', 33, 'start');
const titleLine = pen(head, 1.3);

const subG = el('g', {}, svg);
const subT = el('text', { x: W / 2, y: 836, 'text-anchor': 'middle', 'font-family': SUB_FONT, 'font-weight': 700, 'font-size': 31, fill: '#1c1c1c' }, subG);
const subA = el('tspan', {}, subT), subB = el('tspan', { fill: ACCENT }, subT), subC = el('tspan', {}, subT);
const subLine = el('path', { fill: 'none', stroke: ACCENT, 'stroke-width': 2.6, 'stroke-linecap': 'round', pathLength: 1, 'stroke-dasharray': '1 1' }, el('g', { filter }, svg));
let subKey = '';

// ---------- scenes: a group plus a list of things that draw themselves on
type Rev = { n: SVGElement; at: number; dur: number; stroke: boolean };
interface Scene { g: SVGGElement; revs: Rev[]; update: (lt: number, dt: number, t: number) => void }
const scenes: Scene[] = [];
function makeScene(build: (g: SVGGElement, rev: (n: SVGElement | SVGElement[], at: number, dur?: number) => void, c: number[], dur: number) => (lt: number, dt: number, t: number) => void, i: number) {
  const g = el('g', {}, sceneRoot);
  const revs: Rev[] = [];
  const rev = (n: SVGElement | SVGElement[], at: number, dur = 0.9) => {
    for (const m of Array.isArray(n) ? n : [n]) {
      const stroke = m.tagName === 'path' && !!m.getAttribute('stroke') && !m.getAttribute('stroke-dasharray');
      if (stroke) { m.setAttribute('pathLength', '1'); m.setAttribute('stroke-dasharray', '1 1'); m.setAttribute('stroke-dashoffset', '1'); }
      revs.push({ n: m, at, dur, stroke });
    }
  };
  const s = TL.scenes[i];
  const c = s.cues.map((q) => q.startSec - s.startSec);
  scenes.push({ g, revs, update: build(g, rev, c, s.endSec - s.startSec) });
}
function applyRevs(sc: Scene, lt: number) {
  for (const r of sc.revs) {
    const u = ease(clamp((lt - r.at) / r.dur, 0, 1));
    if (r.stroke) {
      r.n.setAttribute('stroke-dashoffset', f(1 - u));
      if (r.n.getAttribute('fill') !== 'none') r.n.setAttribute('fill-opacity', f(smooth(0.35, 1, u)));
    } else r.n.style.opacity = f(u);
  }
}

// ===== 1. Water everywhere, but not to drink
makeScene((g, rev, c) => {
  const R = seeded(3);
  const sun = paint(g, '#f3d27a', 1.1); sun.setAttribute('d', circD(414, 84, 24)); rev(sun, 0.1);
  const rays = pen(g, 1); rays.setAttribute('d', Array.from({ length: 10 }, (_, i) => { const a = (i / 10) * Math.PI * 2; return `M${f(Math.cos(a) * 32)} ${f(Math.sin(a) * 32)} L${f(Math.cos(a) * 41)} ${f(Math.sin(a) * 41)}`; }).join(' ')); rev(rays, 0.5);
  const clouds = el('g', {}, g);
  const cl = pen(clouds, 1.1); cl.setAttribute('d', 'M230 70 Q236 56 250 62 Q258 48 274 58 Q290 54 290 70 Z M300 140 Q306 130 318 134 Q326 122 340 132 Q352 130 350 142Z'); rev(cl, 0.3, 1.2);
  const horizon = pen(g, 1.1); horizon.setAttribute('d', 'M0 268 L492 268'); rev(horizon, 0, 0.8);
  const isle = pen(g, 1); isle.setAttribute('d', 'M330 268 Q352 246 376 250 Q394 240 420 268'); isle.style.color = '#8a8a8a'; rev(isle, 0.4);
  const sea = paint(g, WATER, 1.1); rev(sea, 0.2, 0.8);
  const waves = Array.from({ length: 9 }, () => pen(g, 0.9));
  const wavesG = el('g', {}, g); waves.forEach((w) => wavesG.appendChild(w)); rev(wavesG, 0.6);
  const wx = waves.map(() => R(0, 492)), wy = waves.map((_, i) => 284 + (i % 5) * 22 + R(-4, 4));
  const sand = blot(g); sand.setAttribute('d', dotsD(Array.from({ length: 70 }, () => [R(0, 492), R(410, 528)] as [number, number]), 0.7)); sand.style.color = '#9a8a6a'; rev(sand, 0.5);
  const gulls = [0, 1, 2].map(() => pen(g, 1.2));
  // the globe: 97 % salt, 3 % fresh
  const glb = el('g', {}, g);
  const ocean = paint(glb, WATER, 1.4); ocean.setAttribute('d', circD(112, 124, 60));
  const a0 = -Math.PI / 2, a1 = a0 + Math.PI * 2 * 0.03;
  const wedge = shape(glb, 1.2); wedge.setAttribute('d', `M112 124 L${f(112 + 60 * Math.cos(a0))} ${f(124 + 60 * Math.sin(a0))} A60 60 0 0 1 ${f(112 + 60 * Math.cos(a1))} ${f(124 + 60 * Math.sin(a1))}Z`);
  const mer = pen(glb, 0.6); mer.setAttribute('d', 'M112 64 Q80 124 112 184 M112 64 Q144 124 112 184 M54 112 Q112 128 170 112'); mer.style.opacity = '0.45';
  const pct = txt(glb, 112, 136, '97%', 30);
  const pctS = txt(glb, 112, 156, 'น้ำเค็ม', 13);
  const lead = pen(glb, 0.9); lead.setAttribute('d', 'M118 70 Q150 40 186 44');
  const fresh = txt(glb, 192, 49, '3% น้ำจืด', 15, 'start');
  rev([ocean, wedge, mer], c[0] + 0.2, 1.1); rev([pct, pctS], c[0] + 0.9, 0.5); rev(lead, c[0] + 1.3, 0.5); rev(fresh, c[0] + 1.6, 0.4);
  // a sign on the beach: don't drink the sea
  const sign = el('g', {}, g);
  const post = pen(sign, 1.3); post.setAttribute('d', 'M444 470 L446 404');
  const board = shape(sign, 1.2); board.setAttribute('d', rectD(418, 380, 56, 30, 4));
  const glassI = pen(sign, 1); glassI.setAttribute('d', 'M439 386 L441 404 L451 404 L453 386');
  const cross = pen(sign, 2); cross.setAttribute('d', 'M430 386 L462 405 M462 386 L430 405'); cross.style.color = ACCENT;
  rev([post, board, glassI], c[1] - 0.2, 0.6); rev(cross, c[1] + 0.4, 0.4);
  // a question over his head
  const bub = el('g', {}, g);
  const b1 = shape(bub, 1.2); b1.setAttribute('d', circD(372, 262, 30));
  const b2 = shape(bub, 1); b2.setAttribute('d', circD(344, 300, 5) + ' ' + circD(332, 314, 3));
  const dq = paint(bub, WATER, 1); dq.setAttribute('d', dropD(362, 268, 7));
  const q = txt(bub, 384, 276, '?', 24);
  rev([b1, b2, dq], c[2], 0.6); rev(q, c[2] + 0.4, 0.3);

  const man = new Figure(g, { x: -40, ground: 490, scale: 1.6, stripes });
  man.stopX = 290;
  return (lt, dt, t) => {
    rays.setAttribute('transform', `translate(414 84) rotate(${f(lt * 8)})`);
    clouds.setAttribute('transform', `translate(${f(lt * 3)} 0)`);
    sea.setAttribute('d', `M-6 268 L498 268 L498 ${f(396)} ` + wavePts(-6, 498, 396, 3, 90, lt * 1.6).reverse().map((p) => 'L' + p).join(' ') + 'Z');
    waves.forEach((w, i) => { const x = ((wx[i] + lt * (6 + i)) % 540) - 30; w.setAttribute('d', waveD(x, x + 28, wy[i], 1.6, 14, lt * 3 + i)); });
    gulls.forEach((gl, i) => {
      const x = 120 + i * 60 + lt * (10 + i * 3), y = 200 - i * 22 + Math.sin(lt * 0.7 + i) * 6, fl = Math.sin(lt * 7 + i * 2);
      gl.setAttribute('d', `M${f(x - 8)} ${f(y - 2 * fl)} Q${f(x - 4)} ${f(y - 5 * fl)} ${f(x)} ${f(y)} Q${f(x + 4)} ${f(y - 5 * fl)} ${f(x + 8)} ${f(y - 2 * fl)}`);
      gl.style.opacity = f(smooth(0.3, 1.2, lt));
    });
    bub.setAttribute('transform', `translate(0 ${f(Math.sin(t * 2) * 1.5)})`);
    man.update(t, dt);
  };
}, 0);

// ===== 2. Why seawater makes you thirstier
makeScene((g, rev, c) => {
  const R = seeded(8);
  const glassL = (y: number) => 70 + (16 * (y - 150)) / 290, glassR = (y: number) => 230 - (16 * (y - 150)) / 290;
  const water = paint(g, WATER, 0); rev(water, 0.3, 0.8);
  const glass = pen(g, 1.8); glass.setAttribute('d', 'M68 148 L86 442 L214 442 L232 148'); rev(glass, 0, 0.9);
  const ticks = pen(g, 0.8); ticks.setAttribute('d', [200, 260, 320, 380].map((y) => `M${f(glassR(y) - 14)} ${y} L${f(glassR(y) - 3)} ${y}`).join(' ')); rev(ticks, 0.6);
  const litre = txt(g, 150, 132, 'น้ำทะเล 1 ลิตร', 17); rev(litre, 0.5, 0.4);
  const ions = blot(g); ions.style.color = SALT;
  const ionPts = Array.from({ length: 120 }, () => { const y = R(205, 432); return [R(glassL(y) + 6, glassR(y) - 6), y] as [number, number]; });
  const crystals = Array.from({ length: 18 }, (_, i) => { const n = shape(g, 0.9); return { n, t0: 0.5 + i * 0.2, x: R(110, 190), r: R(0, 90), sink: R(240, 420) }; });
  // kitchen scale with 35 g of salt
  const scale = el('g', {}, g);
  const pile = shape(scale, 1.1); pile.setAttribute('d', 'M330 226 Q352 192 380 190 Q408 192 430 226Z');
  const grain = blot(scale); grain.setAttribute('d', dotsD(Array.from({ length: 26 }, () => [R(345, 415), R(200, 222)] as [number, number]), 0.8)); grain.style.color = SALT;
  const plat = shape(scale, 1.3); plat.setAttribute('d', rectD(310, 226, 140, 9, 3));
  const base = shape(scale, 1.3); base.setAttribute('d', 'M330 235 L430 235 L440 272 L320 272Z');
  const win = shape(scale, 1); win.setAttribute('d', rectD(350, 244, 60, 20, 3));
  const g35 = txt(scale, 380, 260, '35 g', 16);
  rev([plat, base, win], c[0] + 0.6, 0.7); rev([pile, grain], c[0] + 1.2, 0.6); rev(g35, c[0] + 1.7, 0.3);
  // thought: the kidneys have to spend water to flush the salt
  const bub = el('g', {}, g);
  const b1 = shape(bub, 1.2); b1.setAttribute('d', 'M380 300 Q380 278 410 278 L452 278 Q478 278 478 300 L478 338 Q478 360 452 360 L410 360 Q380 360 380 338Z');
  const b2 = shape(bub, 1); b2.setAttribute('d', circD(372, 372, 5) + ' ' + circD(364, 388, 3));
  const kid = paint(bub, '#d99a8f', 1.2); kid.setAttribute('d', 'M404 296 Q392 300 394 318 Q396 340 414 342 Q426 342 424 330 Q418 322 424 312 Q428 298 404 296Z');
  const ar = arrow(bub, 'M430 320 L452 320', [456, 320], 0, 1.2);
  const kd = [0, 1, 2].map(() => paint(bub, WATER, 0.8));
  rev([b1, b2, kid], c[1], 0.6); rev(ar, c[1] + 0.5, 0.4);
  const man = new Figure(g, { x: 320, ground: 524, scale: 1.5, stripes });
  man.stopX = 320; man.hold = 1; man.level = 0.85;
  const dT = c[1] - 1.7;
  return (lt, dt, t) => {
    water.setAttribute('d', `M${f(glassL(196))} 196 ` + wavePts(glassL(196) + 2, glassR(196) - 2, 196, 1.6, 50, lt * 2).map((p) => 'L' + p).join(' ') + ` L${f(glassR(196))} 196 L${f(glassR(440))} 440 L${f(glassL(440))} 440Z`);
    let done = 0;
    for (const k of crystals) {
      const u = lt - k.t0;
      if (u < 0) { k.n.setAttribute('d', ''); continue; }
      const y = u < 0.5 ? 40 + 156 * (u / 0.5) ** 2 : lerp(196, k.sink, ease(Math.min(1, (u - 0.5) / 1.6)));
      const s = u < 0.5 ? 4 : 4 * (1 - smooth(0.6, 2.1, u));
      if (u > 2.1) { done++; k.n.setAttribute('d', ''); continue; }
      const rr = ((k.r + u * 140) * Math.PI) / 180, co = Math.cos(rr) * s, si = Math.sin(rr) * s;
      k.n.setAttribute('d', `M${f(k.x + co)} ${f(y + si)} L${f(k.x - si)} ${f(y + co)} L${f(k.x - co)} ${f(y - si)} L${f(k.x + si)} ${f(y - co)}Z`);
    }
    ions.setAttribute('d', dotsD(ionPts.slice(0, done * 7).map(([x, y], i) => [x + wobble(t + i, 0.6) * 1.5, y + wobble(t * 1.1 + i * 2, 0.5) * 1.5] as [number, number]), 1.1));
    // the sip, the face, the sweat
    const u = lt - dT;
    man.drink = u < 0 ? 0 : u < 0.6 ? ease(u / 0.6) : u < 1.3 ? 1 : 1 - ease((u - 1.3) / 0.35);
    man.away = u < 1.3 ? 0 : u < 1.65 ? ease((u - 1.3) / 0.35) : 1 - 0.7 * ease(clamp((u - 2.6) / 0.8, 0, 1));
    if (u > 0.6 && u < 1.3) man.level = 0.85 - 0.25 * ((u - 0.6) / 0.7);
    man.sweat = smooth(c[2] - 0.4, c[2] + 0.2, lt);
    kd.forEach((d, i) => { const k = ((lt - c[1] - 0.6) * 0.8 + i / 3) % 1; d.setAttribute('d', lt > c[1] + 0.6 ? dropD(440 + k * 30, 306 + i * 13, 3.2) : ''); d.style.opacity = f(1 - k); });
    bub.setAttribute('transform', `translate(0 ${f(Math.sin(t * 2) * 1.5)})`);
    man.update(t, dt);
  };
}, 1);

// ===== 3. Distillation: boil, rise, cool, drip
makeScene((g, rev, c) => {
  const R = seeded(5);
  const plateY = (x: number) => 176 + ((x - 112) * 58) / 290;
  const ice = [150, 205, 262].map((x, i) => { const n = shape(g, 1); const y = plateY(x) - 9; n.setAttribute('d', `M${x - 9} ${f(y - 8 + i)} L${x + 8} ${f(y - 10 + i)} L${x + 10} ${f(y + 6)} L${x - 8} ${f(y + 7)}Z`); n.style.color = '#1c1c1c'; return n; });
  ice.forEach((n) => n.setAttribute('fill', '#e3f0f7'));
  const plate = shape(g, 1.4); plate.setAttribute('d', `M112 ${f(plateY(112))} L402 ${f(plateY(402))} L402 ${f(plateY(402) + 7)} L112 ${f(plateY(112) + 7)}Z`); plate.setAttribute('fill', '#eef5f9');
  const cold = txt(g, 112, 140, '❄ ผิวเย็น', 15, 'start'); cold.setAttribute('fill', WATER_D);
  const stand = pen(g, 1.2); stand.setAttribute('d', `M120 ${f(plateY(120) + 7)} L120 500 M396 ${f(plateY(396) + 7)} L398 292`);
  rev(stand, 0, 0.8); rev(plate, 0.2, 0.8); rev(ice, 0.6, 0.6); rev(cold, 0.9, 0.4);
  // stove, flame, pot
  const stove = shape(g, 1.4); stove.setAttribute('d', rectD(162, 452, 170, 48, 5)); rev(stove, 0, 0.7);
  const knob = pen(g, 1); knob.setAttribute('d', circD(184, 476, 6) + ' ' + circD(310, 476, 6)); rev(knob, 0.4);
  const flames = [0, 1, 2, 3, 4].map(() => paint(g, FLAME, 0.9));
  const pot = shape(g, 1.6); pot.setAttribute('d', 'M150 330 L344 330 L336 444 Q336 450 330 450 L164 450 Q158 450 158 444Z');
  const handles = pen(g, 1.4); handles.setAttribute('d', 'M150 340 Q134 340 136 352 M344 340 Q360 340 358 352');
  rev([pot, handles], 0.2, 0.9);
  const water = paint(g, WATER, 0);
  const salt = shape(g, 0.9); salt.setAttribute('fill', '#f4ead2');
  const saltDots = blot(g); saltDots.style.color = SALT;
  const bubbles = Array.from({ length: 12 }, () => ({ n: pen(g, 0.8), x: R(172, 322), o: R(0, 1), s: R(0.6, 1.1) }));
  const steams = Array.from({ length: 11 }, () => ({ n: pen(g, 1.1), x: R(170, 330), o: R(0, 1) }));
  const dropsOn = Array.from({ length: 8 }, () => ({ n: paint(g, WATER_D, 0.6), x: R(140, 380), o: R(0, 1) }));
  const fall = paint(g, WATER_D, 0.6);
  // the cup of fresh water
  const cupW = paint(g, WATER, 0);
  const cup = pen(g, 1.5); cup.setAttribute('d', 'M396 300 L404 392 L452 392 L460 300'); rev(cup, 0.5, 0.7);
  const lb = el('g', {}, g);
  const lSteam = txt(lb, 450, 272, 'ไอน้ำ', 15); const aS = arrow(lb, 'M436 266 Q380 262 340 286', [340, 286], 150, 1);
  rev([lSteam, ...aS], c[1] + 0.2, 0.5);
  const lSalt = txt(g, 90, 476, 'เกลือ', 15); const aSa = arrow(g, 'M108 470 Q140 470 170 446', [170, 446], -40, 1);
  rev([lSalt, ...aSa], c[2] + 0.1, 0.5);
  const lFresh = txt(g, 428, 420, 'น้ำจืด', 16); lFresh.setAttribute('fill', WATER_D);
  rev(lFresh, c[3] + 0.4, 0.4);
  return (lt, dt, t) => {
    const heat = smooth(0.3, 2, lt);
    flames.forEach((fl, i) => {
      const x = 196 + i * 26, h = (12 + 8 * wobble(t * 3 + i * 1.7, 1.3)) * heat;
      fl.setAttribute('d', h < 1 ? '' : `M${x - 7} 452 Q${x - 6} ${f(452 - h * 0.6)} ${f(x + wobble(t * 4 + i, 2) * 2)} ${f(452 - h)} Q${x + 6} ${f(452 - h * 0.6)} ${x + 7} 452Z`);
    });
    const lvl = 352 + 22 * smooth(1, 10, lt); // water boils away
    water.setAttribute('d', `M${f(156 + (lvl - 330) * 0.06)} ${f(lvl)} ` + wavePts(160, 334, lvl, 1.2 * heat, 30, t * 6).map((p) => 'L' + p).join(' ') + ` L${f(338 - (lvl - 330) * 0.06)} ${f(lvl)} L336 444 L160 444Z`);
    const sh = 2 + 10 * smooth(c[1], c[3], lt);
    salt.setAttribute('d', `M162 ${f(448 - sh)} Q247 ${f(446 - sh - 3)} 334 ${f(448 - sh)} L334 448 L162 448Z`);
    saltDots.setAttribute('d', dotsD(Array.from({ length: Math.round(sh * 3) }, (_, i) => [166 + ((i * 37) % 164), 447 - ((i * 13) % Math.max(1, Math.round(sh)))] as [number, number]), 0.8));
    bubbles.forEach((b) => { const k = (t * 0.7 * b.s + b.o) % 1; const y = 444 - k * (444 - lvl); b.n.setAttribute('d', heat > 0.4 && y > lvl + 2 ? circD(b.x + Math.sin(k * 9) * 2, y, 1.6 + k * 1.4) : ''); });
    steams.forEach((s) => {
      const k = (t * 0.35 + s.o) % 1, top = plateY(s.x + 10) + 10, y = lvl - 6 - k * (lvl - 6 - top);
      const sw = Math.sin(k * 10 + s.x) * 5;
      s.n.setAttribute('d', heat > 0.5 ? `M${f(s.x + sw)} ${f(y + 16)} Q${f(s.x + sw + 6)} ${f(y + 8)} ${f(s.x + sw)} ${f(y)} Q${f(s.x + sw - 6)} ${f(y - 8)} ${f(s.x + sw + 2)} ${f(y - 14)}` : '');
      s.n.style.opacity = f(heat * Math.sin(Math.PI * k) * 0.9);
    });
    const dripOn = smooth(c[2], c[3], lt);
    dropsOn.forEach((d) => {
      const k = (t * 0.22 + d.o) % 1, x = d.x + (402 - d.x) * k;
      d.n.setAttribute('d', dripOn > 0.05 ? dropD(x, plateY(x) + 12, 2.6 * (0.6 + 0.4 * k)) : '');
      d.n.style.opacity = f(dripOn);
    });
    const fk = (t * 0.9) % 1;
    fall.setAttribute('d', dripOn > 0.3 ? dropD(400 + fk * 24, plateY(402) + 14 + fk * fk * 70, 3) : '');
    const cl = 392 - 60 * smooth(c[2] + 0.5, c[3] + 4, lt);
    cupW.setAttribute('d', cl < 390 ? `M${f(404 - (392 - cl) * 0.087)} ${f(cl)} L${f(452 + (392 - cl) * 0.087)} ${f(cl)} L452 392 L404 392Z` : '');
    void dt;
  };
}, 2);

// ===== 4. Reverse osmosis: pressure pushes water through, salt stays behind
makeScene((g, rev, c) => {
  const R = seeded(21);
  const tube = shape(g, 1.8); tube.setAttribute('d', rectD(56, 160, 420, 210, 22)); rev(tube, 0, 0.9);
  const fresh = paint(g, '#e3eef5', 0); fresh.setAttribute('d', rectD(290, 162, 184, 206, 20)); rev(fresh, 0.6, 0.6);
  const salty = paint(g, '#d5e5ef', 0);
  const memb = el('path', { d: 'M280 162 L280 368 M288 162 L288 368', fill: 'none', stroke: 'currentColor', 'stroke-width': 1.6, 'stroke-dasharray': '7 4' }, g); rev(memb, 0.5, 0.6);
  const lMem = txt(g, 284, 402, 'เยื่อกรอง (รูเล็กมาก)', 16); const aM = arrow(g, 'M284 386 L284 374', [284, 372], -90, 1.1);
  rev([lMem, ...aM], c[2], 0.5);
  const lSea = txt(g, 170, 150, 'น้ำทะเล', 16), lFresh = txt(g, 382, 150, 'น้ำจืด', 16);
  lFresh.setAttribute('fill', WATER_D);
  rev(lSea, 0.6, 0.4); rev(lFresh, c[3], 0.4);
  // piston and gauge
  const piston = paint(g, '#a7aeb6', 1.5); const rod = pen(g, 2.2);
  const push = el('g', {}, g); const pushA = arrow(push, 'M8 265 L40 265', [44, 265], 0, 2.2); pushA.forEach((n) => (n.style.color = ACCENT));
  const pushL = txt(push, 30, 300, 'แรงดัน', 14);
  rev(push, c[1], 0.4);
  const gauge = el('g', {}, g);
  const gFace = shape(gauge, 1.6); gFace.setAttribute('d', circD(150, 92, 36));
  const gPipe = pen(gauge, 1.4); gPipe.setAttribute('d', 'M146 128 L146 160 M154 128 L154 160');
  const gTicks = pen(gauge, 1); gTicks.setAttribute('d', Array.from({ length: 9 }, (_, i) => { const a = Math.PI * (0.8 + (1.4 * i) / 8); return `M${f(150 + 26 * Math.cos(a))} ${f(92 + 26 * Math.sin(a))} L${f(150 + 31 * Math.cos(a))} ${f(92 + 31 * Math.sin(a))}`; }).join(' '));
  const needle = pen(gauge, 2); needle.style.color = ACCENT;
  const gLab = txt(gauge, 226, 90, '×60', 26, 'start'); const gLab2 = txt(gauge, 226, 112, 'ความดันอากาศ', 13, 'start');
  rev([gFace, gPipe, gTicks], c[1] - 0.2, 0.6); rev([gLab, gLab2], c[1] + 1.4, 0.4);
  // legend
  const leg = el('g', {}, g);
  const lgS = paint(leg, SALT, 1); lgS.setAttribute('d', circD(150, 450, 6)); txt(leg, 164, 456, 'เกลือ', 15, 'start');
  const lgW = paint(leg, WATER_D, 1); lgW.setAttribute('d', circD(280, 450, 4.4)); txt(leg, 294, 456, 'โมเลกุลน้ำ', 15, 'start');
  rev(leg, 0.8, 0.5);
  const waters = Array.from({ length: 44 }, (_, i) => ({ n: paint(g, WATER_D, 0.8), u: R(0, 1), v: R(0, 1), cross: i < 30 ? c[2] + 0.3 + (i / 30) * (c[3] + 3 - c[2]) : 1e9, ru: R(0.1, 0.95), pore: 172 + R(0, 186), ph: R(0, 9) }));
  const salts = Array.from({ length: 20 }, () => ({ n: paint(g, SALT, 0.9), u: R(0, 1), v: R(0, 1), ph: R(0, 9) }));
  return (lt, dt, t) => {
    const px = 66 + 50 * ease(smooth(c[1], c[2] + 1.5, lt));
    piston.setAttribute('d', rectD(px, 166, 14, 198, 3)); rod.setAttribute('d', `M0 265 L${f(px)} 265`);
    push.setAttribute('transform', `translate(${f(px - 70)} 0)`);
    salty.setAttribute('d', rectD(px + 14, 162, 280 - px - 14, 206, 0));
    const p = smooth(c[1], c[1] + 2.2, lt) * (0.75 + 0.02 * Math.sin(t * 9));
    const a = Math.PI * (0.8 + 1.4 * p);
    needle.setAttribute('d', `M150 92 L${f(150 + 24 * Math.cos(a))} ${f(92 + 24 * Math.sin(a))}`);
    const L0 = px + 24, L1 = 272;
    for (const w of waters) {
      const jx = wobble(t * 0.9 + w.ph, 1) * 5, jy = wobble(t * 0.8 + w.ph * 2, 1) * 5;
      const leftP: [number, number] = [lerp(L0, L1, w.u) + jx, lerp(174, 356, w.v) + jy];
      const rightP: [number, number] = [lerp(300, 462, w.ru) + jx, lerp(174, 356, w.v) + jy];
      const k = clamp((lt - w.cross) / 1.4, 0, 1);
      let P = leftP;
      if (k > 0) P = k < 0.5 ? [lerp(leftP[0], 284, ease(k * 2)), lerp(leftP[1], w.pore, ease(k * 2))] : [lerp(284, rightP[0], ease(k * 2 - 1)), lerp(w.pore, rightP[1], ease(k * 2 - 1))];
      w.n.setAttribute('d', circD(P[0], P[1], 4.2) + ' ' + circD(P[0] - 4, P[1] - 4, 1.8) + ' ' + circD(P[0] + 4, P[1] - 4, 1.8));
      w.n.style.opacity = f(smooth(0.2, 1, lt));
    }
    for (const s of salts) {
      const x = lerp(L0, L1 - 4, s.u) + wobble(t * 0.7 + s.ph, 1) * 4, y = lerp(176, 354, s.v) + wobble(t * 0.6 + s.ph * 3, 1) * 4;
      s.n.setAttribute('d', circD(Math.min(x, 270), y, 6));
      s.n.style.opacity = f(smooth(0.3, 1.1, lt));
    }
    void dt;
  };
}, 3);

// ===== 5. A real plant: intake → filter → pump → membranes → minerals → tank → tap
makeScene((g, rev, c) => {
  const R = seeded(13);
  const flows: { n: SVGPathElement; on: number; speed: number }[] = [];
  const pipe = (d: string, at: number, col = WATER_D, speed = 26) => {
    const outer = pen(g, 9); outer.setAttribute('d', d);
    const inner = el('path', { d, fill: 'none', stroke: PAPER, 'stroke-width': 6.2, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }, g); inner.classList.add('pp');
    const flow = el('path', { d, fill: 'none', stroke: col, 'stroke-width': 3.2, 'stroke-linecap': 'round', 'stroke-dasharray': '5 9' }, g);
    rev(outer, at, 0.7); rev(inner, at, 0.7); rev(flow, at + 0.6, 0.4);
    flows.push({ n: flow, on: at + 0.6, speed });
  };
  // sea
  const sea = paint(g, WATER, 1.2); rev(sea, 0, 0.6);
  const seaL = txt(g, 46, 228, 'ทะเล', 15); rev(seaL, 0.3, 0.3);
  pipe('M40 150 L170 150', 0.3);
  // pretreatment filter
  const tank = shape(g, 1.5); tank.setAttribute('d', rectD(170, 62, 78, 128, 10));
  const sand = paint(g, SAND, 0.9); sand.setAttribute('d', 'M172 150 L246 150 L246 180 Q246 188 238 188 L180 188 Q172 188 172 180Z');
  const grit = blot(g); grit.setAttribute('d', dotsD(Array.from({ length: 40 }, () => [R(176, 242), R(154, 184)] as [number, number]), 0.8)); grit.style.color = '#8f7b52';
  const fLab = txt(g, 209, 52, 'กรองตะกอน', 15);
  rev([tank, sand], 0.6, 0.8); rev(grit, 1.1, 0.4); rev(fLab, 1.2, 0.3);
  pipe('M248 92 L430 92 L430 246', 1.0);
  // high-pressure pump
  const pump = shape(g, 1.6); pump.setAttribute('d', circD(430, 270, 24));
  const imp = pen(g, 1.4);
  const pLab = txt(g, 430, 318, 'ปั๊มแรงดันสูง', 14);
  rev(pump, 1.3, 0.6); rev(imp, 1.6, 0.3); rev(pLab, 1.7, 0.3);
  // membrane vessels
  const c1 = c[1];
  pipe('M406 270 L366 270', c1 - 0.2);
  const vessels = [234, 270, 306].map((y) => { const v = shape(g, 1.5); v.setAttribute('d', rectD(150, y - 13, 212, 26, 12)); return v; });
  const hatch = pen(g, 0.6); hatch.setAttribute('d', [234, 270, 306].map((y) => Array.from({ length: 16 }, (_, i) => `M${166 + i * 12} ${y - 9} L${172 + i * 12} ${y + 9}`).join(' ')).join(' '));
  const man1 = pen(g, 3); man1.setAttribute('d', 'M362 234 L362 306 M150 234 L150 306');
  const vLab = txt(g, 256, 214, 'เยื่อกรอง RO หลายชุด', 15);
  rev(vessels, c1, 0.8); rev([hatch, man1], c1 + 0.5, 0.5); rev(vLab, c1 + 0.6, 0.3);
  pipe('M150 306 L42 306 L42 200', c1 + 0.8, SALT, 18);
  const bLab = txt(g, 96, 336, 'น้ำเกลือเข้มข้น', 13); bLab.setAttribute('fill', '#9a6d1c'); rev(bLab, c1 + 1.2, 0.3);
  // 100 L in, about 45 L out
  const cnt = el('g', {}, g);
  const cBox = shape(cnt, 1.3); cBox.setAttribute('d', rectD(262, 118, 150, 52, 10));
  const cIn = txt(cnt, 337, 140, '100 ลิตร →', 16);
  const cOut = txt(cnt, 337, 162, '', 18); cOut.setAttribute('fill', WATER_D);
  rev(cnt, c[2], 0.5);
  // minerals, disinfection, storage, tap
  const c3 = c[3];
  pipe('M256 319 L256 352 L110 352 L110 384', c3 - 0.6);
  const box = shape(g, 1.5); box.setAttribute('d', rectD(54, 384, 120, 62, 8));
  const bx1 = txt(g, 114, 410, 'แร่ธาตุ', 14), bx2 = txt(g, 114, 432, '+ ฆ่าเชื้อ', 14);
  rev(box, c3 - 0.1, 0.6); rev([bx1, bx2], c3 + 0.3, 0.3);
  pipe('M174 430 L292 430', c3 + 0.4);
  const twr = shape(g, 1.6); twr.setAttribute('d', 'M292 384 Q292 372 332 372 Q372 372 372 384 L372 488 L292 488Z');
  const twW = paint(g, WATER, 0);
  const twL = txt(g, 332, 510, 'ถังน้ำจืด', 14);
  rev(twr, c3 + 0.6, 0.6); rev(twL, c3 + 0.9, 0.3);
  pipe('M372 404 L444 404 L444 420', c3 + 1.1);
  const glass = pen(g, 1.4); glass.setAttribute('d', 'M430 452 L434 498 L456 498 L460 452'); rev(glass, c3 + 1.4, 0.5);
  const gW = paint(g, WATER, 0);
  const stream = paint(g, WATER_D, 0);
  return (lt, dt, t) => {
    sea.setAttribute('d', `M-6 ${f(70)} ` + wavePts(-6, 92, 70, 2.4, 40, t * 2).map((p) => 'L' + p).join(' ') + ' L92 210 L-6 210Z');
    imp.setAttribute('d', [0, 1, 2, 3].map((i) => { const a = t * 6 + (i * Math.PI) / 2; return `M430 270 Q${f(430 + 14 * Math.cos(a + 0.6))} ${f(270 + 14 * Math.sin(a + 0.6))} ${f(430 + 19 * Math.cos(a))} ${f(270 + 19 * Math.sin(a))}`; }).join(' '));
    for (const fl of flows) fl.n.setAttribute('stroke-dashoffset', f(-(Math.max(0, lt - fl.on)) * fl.speed));
    const out = Math.round(45 * smooth(c[2] + 0.4, c[2] + 2.2, lt));
    cOut.textContent = `น้ำจืด ~${out} ลิตร`;
    const lv = 486 - 70 * smooth(c3 + 1, c3 + 4, lt);
    twW.setAttribute('d', lv < 485 ? rectD(294, lv, 76, 487 - lv, 0) : '');
    const gl = 497 - 32 * smooth(c3 + 1.8, c3 + 4.5, lt);
    gW.setAttribute('d', gl < 496 ? `M${f(434 - (497 - gl) * 0.087)} ${f(gl)} L${f(456 + (497 - gl) * 0.087)} ${f(gl)} L456 497 L434 497Z` : '');
    const on = lt > c3 + 1.7;
    stream.setAttribute('d', on ? `M442 424 Q${f(443 + Math.sin(t * 20) * 0.6)} 440 443 ${f(gl)} L446 ${f(gl)} Q${f(446 + Math.sin(t * 20) * 0.6)} 440 446 424Z` : '');
    void dt;
  };
}, 4);

// ===== 6. The price: brine and energy
makeScene((g, rev, c) => {
  const R = seeded(31);
  const land = paint(g, SAND, 1.2); land.setAttribute('d', 'M-6 40 L60 40 Q86 44 104 70 L130 300 L-6 300Z'); rev(land, 0, 0.6);
  const sea = paint(g, WATER, 1.2); rev(sea, 0.1, 0.7);
  const bed = paint(g, SAND, 1.2); bed.setAttribute('d', 'M100 304 Q200 292 300 300 Q400 308 498 296 L498 336 L100 336Z'); rev(bed, 0.2, 0.6);
  const outf = pen(g, 7); outf.setAttribute('d', 'M20 250 L120 268 L300 290');
  const outfI = el('path', { d: 'M20 250 L120 268 L300 290', fill: 'none', stroke: PAPER, 'stroke-width': 4, 'stroke-linecap': 'round' }, g); outfI.classList.add('pp');
  const risers = pen(g, 2.4); risers.setAttribute('d', 'M230 281 L230 268 M262 285 L262 272 M294 289 L294 276');
  rev([outf, outfI], c[0] - 0.2, 0.8); rev(risers, c[0] + 0.4, 0.4);
  const plume = Array.from({ length: 34 }, () => ({ n: paint(g, SALT, 0.5), k0: R(0, 1), r: [230, 262, 294][Math.floor(R(0, 3))], dx: R(-1, 1) }));
  const pLab = txt(g, 360, 214, 'น้ำเกลือเข้มข้น', 15); pLab.setAttribute('fill', '#9a6d1c');
  const pLab2 = txt(g, 360, 236, 'กระจายให้เจือจาง', 14);
  rev(pLab, c[0] + 0.6, 0.3); rev(pLab2, c[1] + 0.2, 0.3);
  const fish = [0, 1].map((i) => ({ n: paint(g, i ? '#e0b26b' : '#9fb8c8', 1), tl: spring(40, 5), y: 120 + i * 60, o: i * 170 }));
  // energy: solar panels → plant
  const ground = pen(g, 1.3); ground.setAttribute('d', 'M0 500 L492 500'); rev(ground, c[2] - 0.3, 0.6);
  const plant = shape(g, 1.5); plant.setAttribute('d', 'M300 500 L300 420 L352 400 L352 420 L404 400 L404 500Z'); rev(plant, c[2] - 0.2, 0.8);
  const stack = pen(g, 1.2); stack.setAttribute('d', rectD(316, 436, 18, 18) + ' ' + rectD(360, 436, 18, 18)); rev(stack, c[2] + 0.3, 0.4);
  const bolt = paint(g, '#f3d27a', 1.3); bolt.setAttribute('d', 'M450 380 L430 420 L446 420 L436 452 L466 408 L450 408 L460 380Z'); rev(bolt, c[2] + 0.2, 0.5);
  const meter = el('g', {}, g);
  const mBox = shape(meter, 1.2); mBox.setAttribute('d', rectD(418, 462, 62, 14, 4));
  const mFill = paint(meter, ACCENT, 0);
  const mLab = txt(meter, 449, 494, 'ใช้ไฟมาก', 12);
  rev(meter, c[2] + 0.5, 0.4);
  const panels = [40, 108, 176].map((x) => { const p = paint(g, '#5b7ea0', 1.3); p.setAttribute('d', `M${x} 470 L${x + 18} 420 L${x + 66} 420 L${x + 50} 470Z`); return p; });
  const grid = pen(g, 0.6); grid.setAttribute('d', [40, 108, 176].map((x) => `M${x + 9} 445 L${x + 58} 445 M${x + 34} 420 L${x + 25} 470`).join(' ')); grid.style.color = '#e8eef3';
  const legs = pen(g, 1.2); legs.setAttribute('d', [40, 108, 176].map((x) => `M${x + 30} 470 L${x + 30} 500`).join(' '));
  const sun = paint(g, '#f3d27a', 1.1); sun.setAttribute('d', circD(150, 362, 18));
  const rays = pen(g, 1);
  const wire = el('path', { d: 'M226 470 Q262 478 300 466', fill: 'none', stroke: ACCENT, 'stroke-width': 2, 'stroke-dasharray': '3 6' }, g);
  rev([...panels, legs], c[3] - 0.2, 0.7); rev(grid, c[3] + 0.3, 0.4); rev([sun, rays], c[3] + 0.1, 0.6); rev(wire, c[3] + 0.6, 0.4);
  return (lt, dt, t) => {
    sea.setAttribute('d', `M96 ${f(60)} ` + wavePts(96, 498, 60, 2.2, 60, t * 1.8).map((p) => 'L' + p).join(' ') + ' L498 300 L120 300Z');
    plume.forEach((p) => {
      const on = smooth(c[0] + 0.4, c[0] + 1.4, lt);
      const k = (t * 0.18 + p.k0) % 1;
      const x = p.r + p.dx * 60 * k + 40 * k, y = 272 - 120 * Math.sqrt(k);
      p.n.setAttribute('d', on > 0.01 ? circD(x, y, 2 + 9 * k) : '');
      p.n.style.opacity = f(on * 0.75 * (1 - k) ** 1.4);
    });
    fish.forEach((fi, i) => {
      const x = ((fi.o + lt * 30) % 560) - 40, y = fi.y + Math.sin(lt * 1.2 + i) * 6;
      const sw = fi.tl.step(Math.sin(t * 7 + i) * 5, dt);
      fi.n.setAttribute('d', `M${f(x + 14)} ${f(y)} Q${f(x + 4)} ${f(y - 8)} ${f(x - 8)} ${f(y)} L${f(x - 16)} ${f(y - 6 + sw * 0.4)} L${f(x - 15)} ${f(y + 6 + sw * 0.4)} L${f(x - 8)} ${f(y)} Q${f(x + 4)} ${f(y + 8)} ${f(x + 14)} ${f(y)}Z`);
      fi.n.style.opacity = f(smooth(0.2, 1, lt));
    });
    const m = 0.9 + 0.08 * Math.sin(t * 5);
    mFill.setAttribute('d', rectD(420, 464, 58 * m * smooth(c[2] + 0.6, c[2] + 1.6, lt), 10, 3));
    rays.setAttribute('d', Array.from({ length: 10 }, (_, i) => { const a = (i / 10) * Math.PI * 2 + t * 0.3; return `M${f(150 + Math.cos(a) * 25)} ${f(362 + Math.sin(a) * 25)} L${f(150 + Math.cos(a) * 33)} ${f(362 + Math.sin(a) * 33)}`; }).join(' '));
    wire.setAttribute('stroke-dashoffset', f(-lt * 20));
  };
}, 5);

// ===== 7. From the sea to a glass in your hand
makeScene((g, rev, c, dur) => {
  const grad = el('linearGradient', { id: 'sunset', x1: 0, y1: 0, x2: 0, y2: 1 }, defs);
  const st1 = el('stop', { offset: 0, 'stop-color': '#f6f5f1' }, grad), st2 = el('stop', { offset: 1, 'stop-color': '#fcfbf7' }, grad);
  const sky = el('rect', { x: 0, y: 0, width: CW, height: 262, fill: 'url(#sunset)' }, g); rev(sky, 0, 0.6);
  const sun = paint(g, '#f3c46b', 1.2);
  const sea = paint(g, WATER, 1.2); rev(sea, 0, 0.6);
  const glint = pen(g, 1.4); glint.style.color = '#f0a35e';
  const isl = paint(g, SAND, 1.4); isl.setAttribute('d', 'M60 262 Q120 226 200 222 Q280 220 330 262Z'); rev(isl, 0.2, 0.8);
  const trunk = pen(g, 2.2); trunk.setAttribute('d', 'M120 238 Q116 200 132 166'); rev(trunk, 0.5, 0.6);
  const fronds = [0, 1, 2, 3, 4].map(() => pen(g, 1.6));
  const frG = el('g', {}, g); fronds.forEach((n) => frG.appendChild(n)); rev(frG, 0.9, 0.5);
  const frP = fronds.map(() => pendulum(9, 1.4));
  const bld = shape(g, 1.4); bld.setAttribute('d', 'M206 226 L206 196 L248 196 L248 224Z'); rev(bld, 0.6, 0.6);
  const bldD = pen(g, 0.9); bldD.setAttribute('d', 'M214 206 L240 206 M214 214 L240 214'); rev(bldD, 1, 0.3);
  const tw = shape(g, 1.4); tw.setAttribute('d', 'M262 182 Q262 172 278 172 Q294 172 294 182 L294 200 L262 200Z'); rev(tw, 0.8, 0.6);
  const twl = pen(g, 1.1); twl.setAttribute('d', 'M266 200 L262 226 M290 200 L294 226 M278 200 L278 226'); rev(twl, 1, 0.4);
  const drop = paint(g, WATER_D, 1); drop.setAttribute('d', dropD(278, 189, 5)); rev(drop, 1.3, 0.3);
  const boat = pen(g, 1.3);
  const pier = shape(g, 1.4); pier.setAttribute('d', 'M-6 440 L498 440 L498 540 L-6 540Z'); rev(pier, 0.1, 0.6);
  const planks = pen(g, 0.7); planks.setAttribute('d', Array.from({ length: 12 }, (_, i) => `M${i * 44} 440 L${i * 44 - 6} 532`).join(' ')); rev(planks, 0.4, 0.5);
  const posts = pen(g, 1.4); posts.setAttribute('d', 'M30 440 L30 410 M180 440 L180 410 M330 440 L330 410 M470 440 L470 410 M20 414 L480 414'); rev(posts, 0.3, 0.7);
  const spark = pen(g, 1.4); spark.style.color = ACCENT;
  const man = new Figure(g, { x: -40, ground: 500, scale: 1.7, stripes, glass: '#dcebf4' });
  man.stopX = 230; man.level = 0.9;
  const dT = c[2] - 0.3;
  return (lt, dt, t) => {
    const sv = smooth(0, dur, lt);
    st1.setAttribute('stop-color', mixHex('#f6f5f1', '#f3e0c4', sv)); st2.setAttribute('stop-color', mixHex('#fcfbf7', '#f2a77b', sv));
    const sy = lerp(120, 214, sv);
    sun.setAttribute('d', circD(400, sy, 22));
    sea.setAttribute('d', `M-6 262 L498 262 L498 440 L-6 440Z`);
    glint.setAttribute('d', [0, 1, 2, 3].map((i) => { const w = 26 - i * 5 + Math.sin(t * 2 + i) * 4; return `M${f(400 - w)} ${274 + i * 12} L${f(400 + w)} ${274 + i * 12}`; }).join(' '));
    glint.style.opacity = f(smooth(0.5, 2, lt) * (0.4 + 0.6 * sv));
    const wind = 0.4 + 0.3 * wobble(t * 0.4, 1);
    fronds.forEach((n, i) => {
      const a0 = -2.6 + i * 0.75, a = a0 + frP[i].step(wind * 0.25 + Math.sin(t * 1.3 + i) * 0.15, dt);
      const ex = 132 + 34 * Math.cos(a), ey = 166 + 24 * Math.sin(a) + 10;
      n.setAttribute('d', `M132 166 Q${f(132 + 22 * Math.cos(a - 0.25))} ${f(160 + 18 * Math.sin(a - 0.25))} ${f(ex)} ${f(ey)}`);
    });
    const bx = 380 + Math.sin(t * 0.3) * 10, by = 330 + Math.sin(t * 1.4) * 2;
    boat.setAttribute('d', `M${f(bx - 24)} ${f(by)} Q${f(bx)} ${f(by + 12)} ${f(bx + 24)} ${f(by)} Z M${f(bx)} ${f(by)} L${f(bx)} ${f(by - 30)} L${f(bx + 16)} ${f(by - 6)}Z`);
    boat.style.opacity = f(smooth(0.6, 1.4, lt));
    man.hold = smooth(c[1] - 0.6, c[1] + 0.2, lt);
    const u = lt - dT;
    man.drink = u < 0 ? 0 : u < 0.7 ? ease(u / 0.7) : u < 2.1 ? 1 : 1 - ease((u - 2.1) / 0.5);
    if (u > 0.7 && u < 2.1) man.level = 0.9 - 0.55 * ((u - 0.7) / 1.4);
    const sp = smooth(dT + 2.6, dT + 3.1, lt);
    const hx = man.x + 1.7 * 14, hy = 500 + 1.7 * (60 - 120);
    spark.setAttribute('d', sp > 0 ? [0, 1, 2, 3, 4].map((i) => { const a = -Math.PI / 2 + (i - 2) * 0.5, r0 = 18, r1 = 18 + 10 * sp; return `M${f(hx + r0 * Math.cos(a))} ${f(hy - 6 + r0 * Math.sin(a))} L${f(hx + r1 * Math.cos(a))} ${f(hy - 6 + r1 * Math.sin(a))}`; }).join(' ') : '');
    man.update(t, dt);
  };
}, 6);

function mixHex(a: string, b: string, k: number): string {
  const A = [1, 3, 5].map((i) => parseInt(a.slice(i, i + 2), 16)), B = [1, 3, 5].map((i) => parseInt(b.slice(i, i + 2), 16));
  return `rgb(${A.map((v, i) => Math.round(v + (B[i] - v) * k)).join(',')})`;
}

// ---------- the clock
let lastScene = -1;
const titleFor = (i: number) => TL.scenes[i].title || '';
function setSubtitle(t: number) {
  const cue = TL.scenes.flatMap((s) => s.cues).find((q) => t >= q.startSec - 0.05 && t < q.endSec + 0.35) ?? null;
  const key = cue ? cue.text : '';
  if (key !== subKey) {
    subKey = key;
    const txt = cue?.text ?? '', hl = cue?.highlight ?? '';
    const at = hl ? txt.indexOf(hl) : -1;
    subA.textContent = at >= 0 ? txt.slice(0, at) : txt;
    subB.textContent = at >= 0 ? hl : '';
    subC.textContent = at >= 0 ? txt.slice(at + hl.length) : '';
    subT.setAttribute('font-size', '31');
    const wpx = txt ? subT.getComputedTextLength() : 0;
    if (wpx > 488) subT.setAttribute('font-size', f((31 * 488) / wpx));
    if (at >= 0) {
      const total = subT.getComputedTextLength();
      const x0 = W / 2 - total / 2 + (at > 0 ? subT.getSubStringLength(0, at) : 0);
      const wl = subT.getSubStringLength(at, hl.length);
      subLine.setAttribute('d', `M${f(x0)} 852 Q${f(x0 + wl * 0.5)} 856 ${f(x0 + wl)} 850`);
    } else subLine.setAttribute('d', '');
  }
  if (!cue) { subG.style.opacity = '0'; subLine.style.opacity = '0'; return; }
  const k = smooth(cue.startSec - 0.05, cue.startSec + 0.2, t);
  subG.style.opacity = f(k);
  subG.setAttribute('transform', `translate(0 ${f((1 - k) * 8)})`);
  subLine.style.opacity = f(k);
  subLine.setAttribute('stroke-dashoffset', f(1 - ease(clamp((t - cue.startSec - 0.25) / 0.5, 0, 1))));
}

const fade = 0.3;
const start = () => run((t, dt) => {
  let cur = 0;
  TL.scenes.forEach((s, i) => { if (t >= s.startSec) cur = i; });
  scenes.forEach((sc, i) => {
    const s = TL.scenes[i];
    const fin = i === 0 ? 1 : smooth(s.startSec - fade, s.startSec + fade, t);
    const fout = i === TL.scenes.length - 1 ? 1 : 1 - smooth(s.endSec - fade, s.endSec + fade, t);
    const o = fin * fout;
    sc.g.style.display = o > 0.001 ? '' : 'none';
    sc.g.style.opacity = f(o);
    if (o > 0.001) { const lt = t - s.startSec; applyRevs(sc, lt); sc.update(lt, dt, t); }
  });
  if (cur !== lastScene) {
    lastScene = cur;
    badgeNum.textContent = String(cur + 1).padStart(2, '0');
    titleT.textContent = titleFor(cur);
  }
  const s = TL.scenes[cur], lt = t - s.startSec;
  const tw = titleT.getComputedTextLength();
  titleClipR.setAttribute('width', f((tw + 16) * ease(clamp(lt / 0.9, 0, 1))));
  titleLine.setAttribute('d', `M98 172 Q${f(98 + tw / 2)} ${f(176)} ${f(98 + tw * ease(clamp((lt - 0.5) / 0.6, 0, 1)))} 171`);
  prog.setAttribute('d', `M40 84 L${f(40 + (460 * Math.min(t, TL.totalSec)) / TL.totalSec)} 84`);
  progDots.forEach((d, i) => d.setAttribute('fill', t >= TL.scenes[i].startSec ? '#1c1c1c' : PAPER));
  setSubtitle(t);
});

Promise.all([document.fonts.load("700 33px 'Purisa'"), document.fonts.load("700 31px 'NotoThai'"), document.fonts.load("700 31px 'NotoThai'", 'ก')]).then(start, start);
