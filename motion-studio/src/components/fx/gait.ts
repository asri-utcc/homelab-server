/**
 * Foot-locked walk cycle (adapted from the free `line-art-animation` skill idea, MIT-style technique:
 * "planted foot moves backwards at exactly the body's forward speed, hip height follows leg reach").
 * 100% deterministic — pure function of `frame`. No Math.random, no state.
 *
 * Coordinates: local character space, origin at ground level under the hip.
 *   +x = walking direction (multiply by facing outside), +y = DOWN (SVG), ground is y = 0.
 */

export interface GaitOptions {
  /** Current frame (local to scene) */
  frame: number;
  fps: number;
  /** Seconds for one full cycle (left+right step). Default 1.0 */
  cycleSec?: number;
  /** Horizontal distance covered by ONE foot during its stance phase, px. Default 96 */
  stride?: number;
  /** Full leg length (thigh + shin), px. Must be > stride / 2. Default 150 */
  legLen?: number;
  /** How high the swinging foot lifts, px. Default 26 */
  lift?: number;
  /** Fraction of the cycle a foot stays planted (0.5..0.75). Default 0.6 (gives double-support) */
  duty?: number;
}

export interface GaitPose {
  /** Hip position relative to ground origin (y negative = above ground) */
  hip: [number, number];
  footL: [number, number];
  footR: [number, number];
  kneeL: [number, number];
  kneeR: [number, number];
  /** True while that foot is planted (use for contact dots / dust) */
  groundedL: boolean;
  groundedR: boolean;
  /** How far the body travels per frame so planted feet do NOT slide (px/frame) */
  travelPerFrame: number;
  /** Total body travel since frame 0 (px) — add to the character's x */
  travelX: number;
  /** Downward dip of hip from full extension (px) — shift torso/head by this */
  dip: number;
}

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const easeInOut = (t: number) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);

function resolve(o: GaitOptions) {
  const cycleSec = o.cycleSec ?? 1.0;
  const legLen = o.legLen ?? 150;
  const duty = Math.min(0.75, Math.max(0.5, o.duty ?? 0.6));
  // keep stride physically reachable
  const stride = Math.min(o.stride ?? 96, legLen * 1.7);
  const cycleFrames = Math.max(2, cycleSec * o.fps);
  const travelPerFrame = stride / (duty * cycleFrames);
  return { cycleFrames, legLen, duty, stride, lift: o.lift ?? 26, travelPerFrame };
}

/** Total body travel at a given frame — use to move the character horizontally without foot sliding. */
export function gaitTravelX(o: GaitOptions): number {
  return resolve(o).travelPerFrame * o.frame;
}

function footRel(phase: number, stride: number, duty: number, lift: number): { x: number; y: number; grounded: boolean } {
  const p = ((phase % 1) + 1) % 1;
  if (p < duty) {
    // stance: foot is fixed in the WORLD, so relative to the hip it slides backwards linearly
    return { x: stride / 2 - stride * (p / duty), y: 0, grounded: true };
  }
  const s = (p - duty) / (1 - duty);
  return {
    x: -stride / 2 + stride * easeInOut(s),
    y: -lift * Math.sin(Math.PI * clamp01(s)),
    grounded: false,
  };
}

/** Two-bone IK: returns the knee so that thigh==shin==legLen/2 connect hip→foot, bending toward +x. */
function knee(hip: [number, number], foot: [number, number], legLen: number): [number, number] {
  const half = legLen / 2;
  const dx = foot[0] - hip[0];
  const dy = foot[1] - hip[1];
  const dist = Math.min(Math.hypot(dx, dy), legLen * 0.999);
  const a = dist / 2;
  const h = Math.sqrt(Math.max(0, half * half - a * a));
  const mx = (hip[0] + foot[0]) / 2;
  const my = (hip[1] + foot[1]) / 2;
  // unit perpendicular; choose the one pointing toward +x (knee bends forward)
  const len = Math.hypot(dx, dy) || 1;
  let px = -dy / len;
  let py = dx / len;
  if (px < 0) {
    px = -px;
    py = -py;
  }
  return [mx + px * h, my + py * h];
}

export function footLockedGait(o: GaitOptions): GaitPose {
  const { cycleFrames, legLen, duty, stride, lift, travelPerFrame } = resolve(o);
  const p = (o.frame / cycleFrames) % 1;

  // Hip height: highest at mid-stance (legs straight below), lowest when both feet are spread (double support).
  const hMax = legLen * 0.985;
  const hMin = Math.sqrt(Math.max(1, legLen * legLen - (stride / 2) * (stride / 2)));
  const midStance = duty / 2; // phase at which the left foot is under the hip
  const bob = 0.5 + 0.5 * Math.cos(4 * Math.PI * (p - midStance));
  const h = hMin + (hMax - hMin) * bob;

  const hip: [number, number] = [0, -h];
  const l = footRel(p, stride, duty, lift);
  const r = footRel(p + 0.5, stride, duty, lift);
  const footL: [number, number] = [l.x, l.y];
  const footR: [number, number] = [r.x, r.y];

  return {
    hip,
    footL,
    footR,
    kneeL: knee(hip, footL, legLen),
    kneeR: knee(hip, footR, legLen),
    groundedL: l.grounded,
    groundedR: r.grounded,
    travelPerFrame,
    travelX: travelPerFrame * o.frame,
    dip: legLen - h,
  };
}

type Pt = [number, number];

/**
 * "Pen-line limb": two parallel strokes along hip→knee→foot that are NOT closed at the ends
 * (looks like an ink-pen flick instead of a solid CG bar). Returns two SVG path strings.
 */
export function penLimbPaths(a: Pt, b: Pt, c: Pt, width: number): [string, string] {
  const n = (p: Pt, q: Pt): Pt => {
    const dx = q[0] - p[0];
    const dy = q[1] - p[1];
    const l = Math.hypot(dx, dy) || 1;
    return [-dy / l, dx / l];
  };
  const n1 = n(a, b);
  const n2 = n(b, c);
  const nm: Pt = [(n1[0] + n2[0]) / 2, (n1[1] + n2[1]) / 2];
  const hw = width / 2;
  const off = (p: Pt, nn: Pt, s: number): Pt => [p[0] + nn[0] * hw * s, p[1] + nn[1] * hw * s];
  const side = (s: number) => {
    const p0 = off(a, n1, s);
    const p1 = off(b, nm, s);
    const p2 = off(c, n2, s);
    return `M ${p0[0].toFixed(2)} ${p0[1].toFixed(2)} Q ${p1[0].toFixed(2)} ${p1[1].toFixed(2)} ${p2[0].toFixed(2)} ${p2[1].toFixed(2)}`;
  };
  return [side(1), side(-1)];
}
