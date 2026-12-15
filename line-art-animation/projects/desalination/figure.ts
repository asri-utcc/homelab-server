// A man in a straw hat and a striped shirt who walks in, stops, holds a glass,
// drinks, and reacts. Drawn in figure space (feet on y 120, facing +x, x 40).
import { el, pen, shape, blot, paint, limb, shoe, place, f, pt, PEN, PAPER, type Vec } from '../../lib/ink.ts';
import { gait } from '../../lib/gait.ts';
import { spring, ease, clamp, lerp } from '../../lib/motion.ts';

const L = (a: Vec, b: Vec, t: number): Vec => [lerp(a[0], b[0], t), lerp(a[1], b[1], t)];

/** Elbow on the lower side of the shoulder→hand line, so arms bend down when holding and forward when drinking. */
function elbow(a: Vec, b: Vec, l1: number, l2: number): Vec {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const d = Math.min(Math.hypot(dx, dy), l1 + l2 - 0.01);
  const th = Math.atan2(dy, dx);
  const al = Math.acos(clamp((l1 * l1 + d * d - l2 * l2) / (2 * l1 * d), -1, 1));
  const c1: Vec = [a[0] + l1 * Math.cos(th - al), a[1] + l1 * Math.sin(th - al)];
  const c2: Vec = [a[0] + l1 * Math.cos(th + al), a[1] + l1 * Math.sin(th + al)];
  const side = (c: Vec) => dx * (c[1] - a[1]) - dy * (c[0] - a[0]);
  return side(c1) > side(c2) ? c1 : c2;
}

export interface FigureOpts { x: number; ground: number; scale: number; stripes: string; glass?: string }

export class Figure {
  g: SVGGElement;
  x: number; stopX = Infinity;
  /** 0..1 arm brings the glass up in front of the chest */ hold = 0;
  /** 0..1 glass at the mouth */ drink = 0;
  /** 0..1 recoil: glass pushed away, head jerks */ away = 0;
  /** 0..1 sweat drops */ sweat = 0;
  /** water level in the glass 0..1 */ level = 0.8;
  private phase = 0; private go = 0;
  private walk = gait({ kind: 'walk' });
  private farArm; private legs; private shoes; private shorts; private shirt; private neck;
  private headG; private head; private hair; private brim; private crown; private band;
  private nearArm; private glassG; private water; private glassLine; private drops;
  private swing = [spring(60, 9), spring(60, 9)];
  private tilt = spring(30, 7);

  constructor(parent: Element, private o: FigureOpts) {
    this.x = o.x;
    const g = this.g = el('g', {}, parent);
    this.farArm = limb(g, 3.4);
    this.legs = [limb(g, 4.0), limb(g, 4.0)];
    this.shoes = [blot(g), blot(g)];
    this.shorts = paint(g, '#3f5873');
    this.shirt = paint(g, o.stripes);
    this.neck = pen(g);
    this.headG = el('g', {}, g);
    this.hair = blot(this.headG);
    this.head = el('ellipse', { rx: 3.7, ry: 4.7, fill: PAPER, stroke: 'currentColor', 'stroke-width': PEN }, this.headG);
    this.brim = paint(this.headG, '#e2c27d');
    this.crown = paint(this.headG, '#e2c27d');
    this.band = pen(this.headG, PEN * 1.6);
    this.band.setAttribute('stroke', '#b3412d');
    this.nearArm = limb(g, 3.4);
    this.glassG = el('g', {}, g);
    this.water = paint(this.glassG, o.glass ?? '#bcd6e6', 0);
    this.glassLine = pen(this.glassG, PEN * 0.8);
    this.drops = el('g', {}, g);
    for (let i = 0; i < 3; i++) shape(this.drops, PEN * 0.7).setAttribute('d', dropD(52 + i * 3.4, 22 + i * 4.2 - (i === 1 ? 3 : 0), 1.3));
  }

  /** Walk toward stopX, then stand. */
  update(t: number, dt: number) {
    const sc = this.o.scale, w = this.walk;
    const left = this.stopX - this.x;
    const want = clamp(left / (w.speed * sc * 0.45), 0, 1);
    this.go = want < 0.03 ? 0 : want;
    this.phase += (dt / w.period) * this.go;
    this.x += w.speed * sc * dt * this.go;
    place(this.g, this.x, this.o.ground, 1, sc);

    const go = this.go, p = w.pose(this.phase, go), b = p.bob;
    p.feet.forEach((fo, i) => { this.legs[i].draw([p.hip, fo.knee, fo.ankle], [0.3, 0.8]); shoe(this.shoes[i], fo.ankle, fo.pitch); });
    this.g.insertBefore(this.legs[p.front].g, this.shorts); this.g.insertBefore(this.shoes[p.front], this.shorts);

    // shorts over the thighs, opening with the stride
    const kF = p.feet[p.front].knee, kB = p.feet[1 - p.front].knee;
    const tf = L(p.hip, kF, 0.6), tb = L(p.hip, kB, 0.6);
    this.shorts.setAttribute('d', `M33 ${f(74 + b)} L47.4 ${f(74 + b)} Q${f(tf[0] + 4.6)} ${f(tf[1] - 6)} ${f(tf[0] + 3)} ${f(tf[1])} L${f(tf[0] - 3)} ${f(tf[1] + 1.2)} L40.6 ${f(84 + b)} L${f(tb[0] + 3)} ${f(tb[1] + 1.2)} L${f(tb[0] - 3)} ${f(tb[1])} Q${f(tb[0] - 4)} ${f(tb[1] - 6)} 33 ${f(74 + b)}Z`);

    const sh: Vec = [41, 41 + b];
    this.shirt.setAttribute('d', `M${f(sh[0] - 6)} ${f(sh[1] + 1)} Q${f(sh[0] - 1)} ${f(sh[1] - 2.4)} ${f(sh[0] + 5.4)} ${f(sh[1] + 1)} Q${f(sh[0] + 7.6)} ${f(58 + b)} ${f(sh[0] + 7)} ${f(72 + b)} Q${f(sh[0] + 7.4)} ${f(77 + b)} ${f(sh[0] + 5)} ${f(78.5 + b)} L${f(sh[0] - 8.6)} ${f(78.5 + b)} Q${f(sh[0] - 10)} ${f(75 + b)} ${f(sh[0] - 9)} ${f(70 + b)} Q${f(sh[0] - 9.4)} ${f(52 + b)} ${f(sh[0] - 6)} ${f(sh[1] + 1)}Z`);

    // head tilts back to drink, jerks on the recoil
    const tiltTarget = -16 * this.drink + 9 * this.away;
    const tilt = this.tilt.step(tiltTarget, dt);
    const hc: Vec = [42.6, 31.4 + b];
    this.headG.setAttribute('transform', `rotate(${f(tilt)} ${f(42)} ${f(37 + b)})`);
    this.neck.setAttribute('d', `M${f(hc[0] - 1.4)} ${f(hc[1] + 4.2)} L${f(hc[0] - 1.8)} ${f(sh[1] + 0.6)} M${f(hc[0] + 1.5)} ${f(hc[1] + 4)} L${f(hc[0] + 1.7)} ${f(sh[1] + 0.9)}`);
    this.head.setAttribute('cx', f(hc[0])); this.head.setAttribute('cy', f(hc[1]));
    this.hair.setAttribute('d', `M${f(hc[0] - 3.7)} ${f(hc[1] - 1)} Q${f(hc[0] - 4.8)} ${f(hc[1] + 3)} ${f(hc[0] - 2.4)} ${f(hc[1] + 4.6)} L${f(hc[0] - 1.4)} ${f(hc[1] + 1)}Z`);
    this.brim.setAttribute('d', `M${f(hc[0] - 10.5)} ${f(hc[1] - 2.6)} Q${f(hc[0])} ${f(hc[1] - 6.8)} ${f(hc[0] + 11)} ${f(hc[1] - 2.4)} Q${f(hc[0] + 1)} ${f(hc[1] - 1.2)} ${f(hc[0] - 10.5)} ${f(hc[1] - 2.6)}Z`);
    this.crown.setAttribute('d', `M${f(hc[0] - 4.8)} ${f(hc[1] - 4.2)} Q${f(hc[0] - 4.6)} ${f(hc[1] - 10.6)} ${f(hc[0] + 0.4)} ${f(hc[1] - 10.8)} Q${f(hc[0] + 5.2)} ${f(hc[1] - 10.6)} ${f(hc[0] + 5)} ${f(hc[1] - 4.2)}Z`);
    this.band.setAttribute('d', `M${f(hc[0] - 4.7)} ${f(hc[1] - 5.6)} Q${f(hc[0] + 0.2)} ${f(hc[1] - 6.6)} ${f(hc[0] + 4.9)} ${f(hc[1] - 5.6)}`);

    // arms: swing while walking; the near hand blends to hold / mouth / pushed away
    const legSwing = (p.feet[0].ankle[0] - 40) / (w.stride / 2);
    const farA = this.swing[0].step(-legSwing * 16 * go, dt) * Math.PI / 180;
    const nearA = this.swing[1].step(legSwing * 14 * go, dt) * Math.PI / 180;
    const shF: Vec = [sh[0] - 1, sh[1] + 2.4], shN: Vec = [sh[0] + 1.6, sh[1] + 2.8];
    const eF: Vec = [shF[0] + 16 * Math.sin(farA), shF[1] + 16 * Math.cos(farA)];
    this.farArm.draw([shF, eF, [eF[0] + 15 * Math.sin(farA + 0.25), eF[1] + 15 * Math.cos(farA + 0.25)]], [0.2, 0.5]);
    const swingHand: Vec = [shN[0] + 31 * Math.sin(nearA + 0.05), shN[1] + 31 * Math.cos(nearA + 0.05)];
    const holdHand: Vec = [sh[0] + 13, sh[1] + 22];
    const mouth: Vec = [hc[0] + 6.4, hc[1] + 3.4];
    const pushed: Vec = [sh[0] + 25, sh[1] + 15];
    let hand = L(swingHand, holdHand, ease(this.hold));
    hand = L(hand, mouth, ease(this.drink));
    hand = L(hand, pushed, ease(this.away));
    this.nearArm.draw([shN, elbow(shN, hand, 16, 15.5), hand], [0.2, 0.4]);

    // the glass sits in the hand; it tips toward the face to drink
    const show = clamp(this.hold * 3, 0, 1);
    this.glassG.style.opacity = f(show);
    this.glassG.setAttribute('transform', `translate(${pt(hand)}) rotate(${f(-62 * ease(this.drink) + 14 * this.away)})`);
    const lv = clamp(this.level, 0, 1), top = 2 - 10 * lv;
    const wx = 2.6 + 0.7 * (2 - top) / 10.2;
    this.water.setAttribute('d', lv > 0.02 ? `M${f(-wx)} ${f(top)} L${f(wx)} ${f(top)} L2.6 2 L-2.6 2Z` : '');
    this.glassLine.setAttribute('d', 'M-3.3 -8.2 L-2.6 2 L2.6 2 L3.3 -8.2');

    this.drops.style.opacity = f(this.sweat);
    this.drops.setAttribute('transform', `translate(0 ${f(b + this.sweat * 2 + Math.sin(t * 5) * 0.4)})`);
  }
}

export const dropD = (x: number, y: number, r: number): string =>
  `M${f(x)} ${f(y - r * 2.2)} Q${f(x + r * 1.1)} ${f(y - r * 0.4)} ${f(x + r)} ${f(y + r * 0.3)} A${f(r)} ${f(r)} 0 0 1 ${f(x - r)} ${f(y + r * 0.3)} Q${f(x - r * 1.1)} ${f(y - r * 0.4)} ${f(x)} ${f(y - r * 2.2)}Z`;
