/**
 * look-48 "Silhouette Story" rig — faceless stick-silhouette characters (big round head, long legs,
 * rim light) in the style of the Thai storytelling reels ("ชายผู้ถ่อมตน"). Rebuilt from scratch.
 *
 * Every pose is a pure function of `frame` (no state, no Math.random).
 *
 * Walk model = FOOTSTEP PLANNING, not a looping cycle:
 *   - each walk is split into K equal steps plus one short "closing" step, so the character starts
 *     from rest, accelerates, walks, and stops with both feet together, exactly on `to`;
 *   - every foot is placed at a fixed WORLD position while it is on the ground → zero foot sliding,
 *     even while the body speeds up / slows down;
 *   - feet roll heel → flat → toe (heel strike, foot flat, heel rise around the ball, toe-off);
 *   - pelvis height comes from leg reach (soft-min of the planted legs) plus a small "down" dip after
 *     each contact, so the bob is physical rather than a sine wave;
 *   - knees are 2-bone IK; arms counter-swing with more elbow bend on the forward swing;
 *   - the head lags the pelvis by a couple of frames (overlap), the torso leans with speed.
 *
 * Coordinates: character-local, +x = facing direction, +y = DOWN, ground at y = 0,
 * origin under the pelvis. `Figure` mirrors it with `facing`.
 */

export type V2 = [number, number];

export interface BodySpec {
  legLen: number; // hip joint → ankle (thigh = shin = legLen / 2)
  torsoLen: number; // hip → shoulder line
  headR: number;
  neck: number;
  upperArm: number;
  foreArm: number;
  footLen: number; // heel contact → toe contact
  ankleH: number; // ankle height above the sole
  ankleFwd: number; // ankle offset forward of the heel
  torsoW: number;
  legW: number;
  armW: number;
  /** standing foot offsets (near, far) along +x so both legs read in side view */
  stance: [number, number];
}

/** Adult ≈ 430 units tall at scale 1 (head ≈ 22 %, torso ≈ 35 %, legs ≈ 43 % — measured from the reference) */
export const ADULT: BodySpec = {
  legLen: 178,
  torsoLen: 148,
  headR: 47,
  neck: 9,
  upperArm: 74,
  foreArm: 70,
  footLen: 36,
  ankleH: 10,
  ankleFwd: 8,
  torsoW: 40,
  legW: 25,
  armW: 19,
  stance: [-6, 7],
};

/** Child: big head, short body (≈ 270 units) */
export const CHILD: BodySpec = {
  legLen: 104,
  torsoLen: 86,
  headR: 38,
  neck: 6,
  upperArm: 45,
  foreArm: 42,
  footLen: 25,
  ankleH: 7,
  ankleFwd: 5,
  torsoW: 29,
  legW: 18,
  armW: 14,
  stance: [-4, 5],
};

export interface GaitStyle {
  /** frames per single step (half a cycle) */
  stepFrames: number;
  /** step length as a fraction of legLen */
  strideK: number;
  /** fraction of each step with both feet down (walk > 0); negative = flight phase (run) */
  ds: number;
  /** swing-foot lift as a fraction of legLen */
  liftK: number;
  toeOff: number; // deg, foot pitch at toe-off (toe down = +)
  heelStrike: number; // deg, foot pitch at heel strike (toe up = −)
  lean: number; // deg forward lean at full speed
  armSwing: number; // deg shoulder swing amplitude
  elbowBase: number; // deg
  elbowFwd: number; // deg extra bend on the forward swing
  hipNom: number; // nominal leg extension (fraction of legLen) when unconstrained
  downDip: number; // px dip after each contact (fraction of legLen)
}

export const WALK: GaitStyle = {
  stepFrames: 16,
  strideK: 0.6,
  ds: 0.16,
  liftK: 0.13,
  toeOff: 32,
  heelStrike: -14,
  lean: 4,
  armSwing: 15,
  elbowBase: 8,
  elbowFwd: 15,
  hipNom: 0.975,
  downDip: 0.035,
};

/** slower, calmer walk (elderly / thoughtful) */
export const STROLL: GaitStyle = {
  ...WALK,
  stepFrames: 20,
  strideK: 0.5,
  ds: 0.2,
  liftK: 0.1,
  toeOff: 24,
  heelStrike: -10,
  lean: 3,
  armSwing: 11,
  elbowFwd: 11,
};

export const RUN: GaitStyle = {
  stepFrames: 9,
  strideK: 1.05,
  ds: -0.14,
  liftK: 0.3,
  toeOff: 40,
  heelStrike: -8,
  lean: 11,
  armSwing: 34,
  elbowBase: 72,
  elbowFwd: 18,
  hipNom: 0.95,
  downDip: 0.07,
};

// ---------------------------------------------------------------------------
// small math helpers
// ---------------------------------------------------------------------------
export const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const smooth = (t: number) => {
  const x = clamp01(t);
  return x * x * (3 - 2 * x);
};
export const smoother = (t: number) => {
  const x = clamp01(t);
  return x * x * x * (x * (x * 6 - 15) + 10);
};
export const easeInOutSine = (t: number) => 0.5 - 0.5 * Math.cos(Math.PI * clamp01(t));
const DEG = Math.PI / 180;
const rot = (v: V2, deg: number): V2 => {
  const a = deg * DEG;
  const c = Math.cos(a);
  const s = Math.sin(a);
  return [v[0] * c - v[1] * s, v[0] * s + v[1] * c];
};
const add = (a: V2, b: V2): V2 => [a[0] + b[0], a[1] + b[1]];
const softMin = (vals: number[], k = 5) => {
  const m = Math.min(...vals);
  let s = 0;
  for (const v of vals) s += Math.exp(-(v - m) / k);
  return m - k * Math.log(s);
};

/** monotone cubic (Fritsch–Carlson) through knots at integer u = 0..n, zero slope at both ends */
function monoCubic(knots: number[], u: number): number {
  const n = knots.length - 1;
  if (u <= 0) return knots[0];
  if (u >= n) return knots[n];
  const d: number[] = [];
  for (let i = 0; i < n; i++) d.push(knots[i + 1] - knots[i]);
  const m: number[] = new Array(n + 1).fill(0);
  for (let i = 1; i < n; i++) {
    if (d[i - 1] * d[i] <= 0) m[i] = 0;
    else m[i] = (d[i - 1] + d[i]) / 2;
    m[i] = Math.min(m[i], 3 * d[i - 1], 3 * d[i]);
  }
  const i = Math.floor(u);
  const t = u - i;
  const t2 = t * t;
  const t3 = t2 * t;
  return (
    (2 * t3 - 3 * t2 + 1) * knots[i] +
    (t3 - 2 * t2 + t) * m[i] +
    (-2 * t3 + 3 * t2) * knots[i + 1] +
    (t3 - t2) * m[i + 1]
  );
}

/** 2-bone IK. bend = +1 → joint pushed toward +x (knee), −1 → toward −x (elbow) */
export function ik2(a: V2, target: V2, l1: number, l2: number, bend: 1 | -1): V2 {
  const dx = target[0] - a[0];
  const dy = target[1] - a[1];
  const distRaw = Math.hypot(dx, dy) || 0.0001;
  const dist = Math.min(distRaw, (l1 + l2) * 0.9995);
  const cosA = (l1 * l1 + dist * dist - l2 * l2) / (2 * l1 * dist);
  const ang = Math.acos(Math.max(-1, Math.min(1, cosA)));
  const base = Math.atan2(dy, dx);
  // two candidates; pick the one on the requested side
  const c1: V2 = [a[0] + l1 * Math.cos(base + ang), a[1] + l1 * Math.sin(base + ang)];
  const c2: V2 = [a[0] + l1 * Math.cos(base - ang), a[1] + l1 * Math.sin(base - ang)];
  return bend * (c1[0] - c2[0]) >= 0 ? c1 : c2;
}

// ---------------------------------------------------------------------------
// Footstep plan
// ---------------------------------------------------------------------------
interface Swing {
  a: number; // u at lift-off
  b: number; // u at heel strike
  from: number; // heel x (distance domain) before
  to: number; // heel x after
}

export interface WalkPlan {
  N: number; // total steps (K + closing)
  stepLen: number;
  frames: number;
  D: number;
  style: GaitStyle;
  swings: [Swing[], Swing[]]; // [near, far]
  pelvisKnots: number[];
  c: number;
}

export function planWalk(D: number, spec: BodySpec, style: GaitStyle): WalkPlan {
  const stride = style.strideK * spec.legLen;
  const K = Math.max(1, Math.round(Math.abs(D) / stride));
  const s = D / K;
  const N = K + 1;
  const [oA, oB] = spec.stance;
  const c = (oA + oB) / 2;
  const swings: [Swing[], Swing[]] = [[], []];
  const last: [number, number] = [oA, oB];
  for (let j = 1; j <= N; j++) {
    const foot = j % 2 === 1 ? 0 : 1;
    const o = foot === 0 ? oA : oB;
    const target = (j <= K ? j * s : K * s) + o;
    let a = j - 1 + style.ds;
    if (j === 1) a = Math.max(a, 0.06);
    swings[foot].push({ a, b: j, from: last[foot], to: target });
    last[foot] = target;
  }
  const pelvisKnots = [c];
  for (let j = 1; j <= K; j++) pelvisKnots.push((j - 0.5) * s + c);
  pelvisKnots.push(K * s + c);
  return { N, stepLen: s, frames: N * style.stepFrames, D, style, swings, pelvisKnots, c };
}

interface FootState {
  heel: V2;
  angle: number;
  ankle: V2;
  toe: V2;
  active: number; // 0..1 weight for reach constraint (1 = bearing weight)
  grounded: boolean;
}

function footFromHeel(heel: V2, angle: number, spec: BodySpec): FootState {
  const toe = add(heel, rot([spec.footLen, 0], angle));
  const ankle = add(heel, rot([spec.ankleFwd, -spec.ankleH], angle));
  return { heel, angle, toe, ankle, active: 1, grounded: true };
}

function footState(sw: Swing[], u: number, initial: number, spec: BodySpec, st: GaitStyle): FootState {
  const FL = spec.footLen;
  const lift = st.liftK * spec.legLen;
  // find swing in progress
  for (const s of sw) {
    if (u >= s.a && u <= s.b) {
      const psi = (u - s.a) / (s.b - s.a);
      const tA = st.toeOff;
      const heel0: V2 = [s.from + FL - FL * Math.cos(tA * DEG), -FL * Math.sin(tA * DEG)];
      const strike = s.to === s.from ? 0 : st.heelStrike;
      const ex = easeInOutSine(psi);
      const hx = lerp(heel0[0], s.to, ex);
      const peak = Math.sin(Math.PI * Math.pow(psi, 0.85));
      const hy = lerp(heel0[1], 0, smooth(psi)) - lift * peak * (Math.abs(s.to - s.from) < 1 ? 0.3 : 1);
      // pitch: toe-off → slight dorsiflex mid-swing → heel strike
      const ang = lerp(tA, strike, smooth(psi * 1.15));
      const f = footFromHeel([hx, hy], ang, spec);
      f.active = 1 - smooth(psi / 0.3) + smooth((psi - 0.72) / 0.28);
      f.grounded = false;
      return f;
    }
  }
  // planted: find last landing and next lift-off
  let hold = initial;
  let lastB = -1e9;
  let lastStrike = 0;
  let next: Swing | undefined;
  for (const s of sw) {
    if (s.b <= u) {
      hold = s.to;
      lastB = s.b;
      lastStrike = s.to === s.from ? 0 : st.heelStrike;
    } else if (s.a > u && !next) next = s;
  }
  const flatDur = 0.16;
  if (u - lastB < flatDur) {
    // heel strike → foot flat, pivot on heel
    const ang = lastStrike * (1 - smooth((u - lastB) / flatDur));
    return footFromHeel([hold, 0], ang, spec);
  }
  if (next) {
    const rollDur = 0.42;
    const start = Math.max(next.a - rollDur, lastB + flatDur, 0);
    if (u > start && next.a > start) {
      const t = clamp01((u - start) / (next.a - start));
      const ang = st.toeOff * t * t; // ease-in heel rise, pivot on the ball of the foot
      const toe: V2 = [hold + FL, 0];
      const heel: V2 = [toe[0] - FL * Math.cos(ang * DEG), -FL * Math.sin(ang * DEG)];
      return footFromHeel(heel, ang, spec);
    }
  }
  return footFromHeel([hold, 0], 0, spec);
}

// ---------------------------------------------------------------------------
// Pose
// ---------------------------------------------------------------------------
export interface Limb {
  root: V2;
  mid: V2;
  end: V2;
}
export interface LegPose extends Limb {
  heel: V2;
  toe: V2;
  angle: number;
  grounded: boolean;
}
export interface Pose {
  /** world x of the pelvis */
  x: number;
  facing: 1 | -1;
  hip: V2;
  shoulder: V2;
  head: V2;
  lean: number;
  legs: [LegPose, LegPose]; // [near, far]
  arms: [Limb, Limb]; // [near, far]
  /** 0..1 how much the body is moving (for shadows / dust) */
  speed: number;
  /** pelvis world-y offset (for jumps, not used by walk) */
  lift: number;
}

export type Act =
  | { type: 'walk'; start: number; to: number; style?: GaitStyle; carry?: boolean }
  | { type: 'crouch'; start: number; down: number; hold: number; up: number; reach: number; depth?: number }
  | { type: 'nod'; start: number; dur: number; amount: number }
  | { type: 'face'; start: number; facing: 1 | -1 }
  | { type: 'carry'; start: number; on: boolean };

export interface Track {
  spec: BodySpec;
  x0: number;
  facing0: 1 | -1;
  acts: Act[];
}

interface Resolved {
  x: number;
  facing: 1 | -1;
  carry: boolean;
}

/** frame at which a walk act ends */
export function walkEnd(track: Track, actIndex: number): number {
  const st = resolveBefore(track, actIndex);
  const a = track.acts[actIndex];
  if (a.type !== 'walk') return a.start;
  const plan = planWalk(Math.abs(a.to - st.x), track.spec, a.style ?? WALK);
  return a.start + plan.frames;
}

function resolveBefore(track: Track, idx: number): Resolved {
  let r: Resolved = { x: track.x0, facing: track.facing0, carry: false };
  for (let i = 0; i < idx; i++) {
    const a = track.acts[i];
    if (a.type === 'walk') {
      r = { ...r, facing: a.to >= r.x ? 1 : -1, x: a.to, carry: a.carry ?? r.carry };
    } else if (a.type === 'face') r = { ...r, facing: a.facing };
    else if (a.type === 'carry') r = { ...r, carry: a.on };
  }
  return r;
}

function idleArms(spec: BodySpec, sj: V2, frame: number, phase: number): [Limb, Limb] {
  const sway = Math.sin((frame + phase) / 30 * 2 * Math.PI / 3.8);
  const mk = (alpha: number, beta: number): Limb => {
    const el = add(sj, rot([0, spec.upperArm], -alpha));
    const hand = add(el, rot([0, spec.foreArm], -(alpha + beta)));
    return { root: sj, mid: el, end: hand };
  };
  return [mk(3 + sway * 0.8, 9), mk(-2 - sway * 0.6, 7)];
}

/**
 * Evaluate a character track at a (scene-local) frame.
 * Returns pose in local coords + world pelvis x + facing.
 */
export function poseAt(track: Track, frame: number, phaseSeed = 0, _lag = false): Pose {
  const spec = track.spec;
  // which act governs this frame?
  let state = resolveBefore(track, 0);
  let walkCtx: { plan: WalkPlan; u: number; from: number; dir: 1 | -1; carry: boolean } | null = null;
  let crouch = 0;
  let crouchReach = 0;
  let crouchDepth = 0;
  let nod = 0;
  for (let i = 0; i < track.acts.length; i++) {
    const a = track.acts[i];
    if (a.start > frame) break;
    const before = resolveBefore(track, i);
    if (a.type === 'walk') {
      const st = a.style ?? WALK;
      const D = Math.abs(a.to - before.x);
      const plan = planWalk(D, spec, st);
      const end = a.start + plan.frames;
      if (frame < end && D > 0.5) {
        const u = ((frame - a.start) / plan.frames) * plan.N;
        walkCtx = { plan, u, from: before.x, dir: a.to >= before.x ? 1 : -1, carry: a.carry ?? before.carry };
      } else walkCtx = null;
      state = resolveBefore(track, i + 1);
    } else if (a.type === 'crouch') {
      const t = frame - a.start;
      const total = a.down + a.hold + a.up;
      if (t <= total) {
        if (t < a.down) crouch = smoother(t / a.down);
        else if (t < a.down + a.hold) crouch = 1;
        else crouch = 1 - smoother((t - a.down - a.hold) / a.up);
        crouchReach = a.reach;
        crouchDepth = a.depth ?? 1;
      }
      state = resolveBefore(track, i + 1);
    } else if (a.type === 'nod') {
      const t = (frame - a.start) / a.dur;
      if (t >= 0 && t <= 1) nod = a.amount * Math.sin(Math.PI * smooth(t));
      state = resolveBefore(track, i + 1);
    } else {
      state = resolveBefore(track, i + 1);
    }
  }

  const L = spec.legLen;
  const [oA, oB] = spec.stance;
  let pelvisD = 0; // local offset of pelvis relative to feet frame
  let feet: [FootState, FootState];
  let H: number;
  let speed = 0;
  let u = 0;
  let st: GaitStyle = WALK;
  let x = state.x;
  let facing = state.facing;
  let carry = state.carry;

  if (walkCtx) {
    const { plan } = walkCtx;
    st = plan.style;
    u = walkCtx.u;
    const pd = monoCubic(plan.pelvisKnots, u);
    facing = walkCtx.dir;
    carry = walkCtx.carry;
    x = walkCtx.from + facing * (pd - plan.c);
    pelvisD = pd;
    feet = [
      footState(plan.swings[0], u, oA, spec, st),
      footState(plan.swings[1], u, oB, spec, st),
    ];
    // feet are in distance-domain → make them pelvis-relative
    for (const f of feet) {
      f.heel = [f.heel[0] - pelvisD, f.heel[1]];
      f.toe = [f.toe[0] - pelvisD, f.toe[1]];
      f.ankle = [f.ankle[0] - pelvisD, f.ankle[1]];
    }
    speed = smooth(u / 0.9) * smooth((plan.N - u) / 0.9);
    const reach = feet.map((f) => {
      const dx = f.ankle[0];
      const r = Math.sqrt(Math.max(0, (L * 0.995) ** 2 - dx * dx)) - f.ankle[1];
      return r + (1 - f.active) * 400;
    });
    const nominal = L * st.hipNom + spec.ankleH;
    H = softMin([nominal, ...reach], 4);
    // "down" dip right after each contact
    let dip = 0;
    for (let j = 1; j <= plan.N; j++) {
      const d = u - j;
      dip += Math.exp(-(((d - 0.14) / 0.13) ** 2));
    }
    H -= dip * st.downDip * L * speed;
  } else {
    const c = (oA + oB) / 2;
    feet = [
      footFromHeel([oA - c, 0], 0, spec),
      footFromHeel([oB - c, 0], 0, spec),
    ];
    // breathing
    H = L * 0.985 + spec.ankleH - 0.6 * (0.5 + 0.5 * Math.sin(((frame + phaseSeed) / 30) * 2 * Math.PI / 3.6));
  }

  // crouch / pick-up blend (feet stay planted)
  let pelvisShift = 0;
  if (crouch > 0) {
    H -= crouch * 0.4 * L * crouchDepth;
    pelvisShift = -crouch * 0.18 * L * crouchDepth;
  }
  const hip: V2 = [pelvisShift, -H];
  const lean = st.lean * speed + crouch * 76 * crouchDepth + (carry ? 2 * speed : 0);
  const sj0 = add(hip, rot([0, -spec.torsoLen], lean));
  const shoulderJoint = add(hip, rot([0, -(spec.torsoLen - 9)], lean));

  // head lag (overlap): compare with pelvis height a few frames ago
  let headLagY = 0;
  if (!_lag && walkCtx) {
    const prev = poseAt(track, frame - 2.5, phaseSeed, true);
    headLagY = (H - -prev.hip[1]) * 0.55;
  }
  const headDir = lean * 0.75 + nod;
  const head = add(sj0, rot([0, -(spec.neck + spec.headR)], headDir));
  head[1] += headLagY;

  // legs IK
  const legs = feet.map((f) => {
    const knee = ik2(hip, f.ankle, L / 2, L / 2, 1);
    return { root: hip, mid: knee, end: f.ankle, heel: f.heel, toe: f.toe, angle: f.angle, grounded: f.grounded } as LegPose;
  }) as [LegPose, LegPose];

  // arms
  let arms: [Limb, Limb];
  if (walkCtx) {
    const amp = st.armSwing * speed;
    const mk = (alpha: number, sideSign: number): Limb => {
      const fwd = Math.max(0, (alpha * sideSign) / (st.armSwing || 1));
      const beta = st.elbowBase + st.elbowFwd * fwd;
      const el = add(shoulderJoint, rot([0, spec.upperArm], -alpha));
      const hand = add(el, rot([0, spec.foreArm], -(alpha + beta)));
      return { root: shoulderJoint, mid: el, end: hand };
    };
    const aNear = amp * Math.cos(Math.PI * u) + 3 * speed;
    const aFar = -amp * Math.cos(Math.PI * u) + 3 * speed;
    arms = [mk(aNear, 1), mk(aFar, 1)];
  } else {
    arms = idleArms(spec, shoulderJoint, frame, phaseSeed);
  }
  if (carry) {
    // hold an object in front of the belly with the near arm
    const bob = walkCtx ? Math.sin(Math.PI * u * 2) * 1.5 : 0;
    const alpha = 18;
    const beta = 50;
    const el = add(shoulderJoint, rot([0, spec.upperArm], -alpha));
    const hand = add(el, rot([0, spec.foreArm], -(alpha + beta)));
    hand[1] += bob;
    arms[0] = { root: shoulderJoint, mid: el, end: hand };
  }
  if (crouch > 0) {
    // near hand reaches the ground target ahead of the feet
    const target: V2 = [crouchReach, -6];
    const reachW = smooth(crouch * 1.2);
    const el = ik2(shoulderJoint, target, spec.upperArm, spec.foreArm, -1);
    const handT = target;
    const a0 = arms[0];
    arms[0] = {
      root: shoulderJoint,
      mid: [lerp(a0.mid[0], el[0], reachW), lerp(a0.mid[1], el[1], reachW)],
      end: [lerp(a0.end[0], handT[0], reachW), lerp(a0.end[1], handT[1], reachW)],
    };
    if (carry) {
      // placing: carried arm is the reaching arm — keep the IK target
    }
    // far hand rests on the far knee (natural "hand on knee" stoop, never a 4-legged crawl)
    const a1 = arms[1];
    const kneeF = legs[1].mid;
    const kTarget: V2 = [kneeF[0] + 6, kneeF[1] - 6];
    const elF = ik2(shoulderJoint, kTarget, spec.upperArm, spec.foreArm, -1);
    const dK = Math.hypot(kTarget[0] - shoulderJoint[0], kTarget[1] - shoulderJoint[1]);
    const handF: V2 =
      dK <= spec.upperArm + spec.foreArm
        ? kTarget
        : add(elF, [((kTarget[0] - elF[0]) / Math.hypot(kTarget[0] - elF[0], kTarget[1] - elF[1])) * spec.foreArm, ((kTarget[1] - elF[1]) / Math.hypot(kTarget[0] - elF[0], kTarget[1] - elF[1])) * spec.foreArm]);
    const wK = smooth(crouch * 1.4);
    arms[1] = {
      root: shoulderJoint,
      mid: [lerp(a1.mid[0], elF[0], wK), lerp(a1.mid[1], elF[1], wK)],
      end: [lerp(a1.end[0], handF[0], wK), lerp(a1.end[1], handF[1], wK)],
    };
  }

  return {
    x,
    facing,
    hip,
    shoulder: sj0,
    head,
    lean,
    legs,
    arms,
    speed,
    lift: 0,
  };
}

/** world position of a local point for a figure drawn at (x, groundY) with scale s */
export function toWorld(p: Pose, local: V2, groundY: number, s: number): V2 {
  return [p.x + p.facing * local[0] * s, groundY + local[1] * s];
}
