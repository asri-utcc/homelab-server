import React from 'react';
import { AbsoluteFill } from 'remotion';
import { THAI_HAND_FAMILY } from '../ThaiFontLoader';
import { fitThaiText } from '../fx';
import { renderVectorElements } from '../../studio/styleDirector/DynamicMotionStage';
import type { ResolvedStyleTokens, StudioStoryProp, StudioVectorElement } from '../../studio/types';

/**
 * look-51 "Ink Line Art" kit — ported from the JDhruv14 line-art-animation skill
 * (homelab-server/line-art-animation: lib/gait.ts, lib/ink.ts, projects/desalination).
 * Thin ink lines on paper, open double-stroke limbs, a walker whose planted foot never slides,
 * and AI-drawn topic props that draw themselves on stroke by stroke before a light wash fills in.
 * Everything is a pure function of the frame (no rAF, no DOM mutation) so Remotion can render it.
 */

export const LA = {
  page: '#EBE8E2',
  paper: '#FDFDFC',
  ink: '#1C1C1C',
  inkSoft: '#6B6862',
  faint: '#B9B4AA',
  accent: '#C8642A',
  water: '#BCD6E6',
  waterDeep: '#6F9CBD',
  sand: '#EFE1C2',
  ochre: '#D9A441',
  sage: '#8FAE86',
  trousers: '#3F5873',
} as const;

/** Wash colours the figure's shirt cycles through per scene. */
export const SHIRTS = ['#C8642A', '#6F9CBD', '#8FAE86', '#D9A441', '#B5655B'] as const;

export const CARD = { x: 56, y: 430, w: 968, h: 1090 } as const;
export const GROUND = 1360;

type Vec = [number, number];
const f2 = (n: number) => n.toFixed(2);
const pt = (p: Vec) => `${f2(p[0])} ${f2(p[1])}`;
const clamp = (x: number, a: number, b: number) => Math.max(a, Math.min(b, x));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const smooth = (e0: number, e1: number, x: number) => {
  const t = clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
};
const ease = (t: number) => smooth(0, 1, t);
const minJerk = (s: number) => s * s * s * (10 - 15 * s + 6 * s * s);
const L = (a: Vec, b: Vec, t: number): Vec => [lerp(a[0], b[0], t), lerp(a[1], b[1], t)];

/** Deterministic hash → [0,1) for seeded wobble. */
export function seeded(seed: string): () => number {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619);
  return () => {
    h = Math.imul(h ^ (h >>> 15), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    return ((h ^= h >>> 16) >>> 0) / 4294967296;
  };
}

// ---------------------------------------------------------------------------
// Gait solver (lib/gait.ts, walk preset) — feet on y=120, hip above x=40
// ---------------------------------------------------------------------------
const G = { period: 1.0, duty: 0.62, stride: 24, lift: 3.4, heelOff: 15, thigh: 23, shin: 23, ankleY: 118.4, ground: 120, toe: 4.2 };
const REACH = (G.thigh + G.shin) * 0.983;
const REST_HIP = G.ankleY - REACH;
export const WALK_SPEED = G.stride / (G.duty * G.period); // figure units / s

interface Foot { ankle: Vec; knee: Vec; pitch: number; stance: boolean }
interface Pose { hip: Vec; feet: [Foot, Foot]; front: 0 | 1; bob: number }

function knee(hip: Vec, ankle: Vec): Vec {
  const l1 = G.thigh, l2 = G.shin;
  const dx = ankle[0] - hip[0], dy = ankle[1] - hip[1];
  const d = Math.min(Math.hypot(dx, dy), l1 + l2 - 0.01);
  const th = Math.atan2(dy, dx);
  const al = Math.acos(clamp((l1 * l1 + d * d - l2 * l2) / (2 * l1 * d), -1, 1));
  const c1: Vec = [hip[0] + l1 * Math.cos(th - al), hip[1] + l1 * Math.sin(th - al)];
  const c2: Vec = [hip[0] + l1 * Math.cos(th + al), hip[1] + l1 * Math.sin(th + al)];
  return c1[0] > c2[0] ? c1 : c2;
}

function footAt(u: number): Omit<Foot, 'knee'> {
  const { duty, stride: S, lift, heelOff, ankleY, ground, toe } = G;
  u = ((u % 1) + 1) % 1;
  if (u < duty) {
    const x = 40 + S / 2 - (S * u) / duty;
    const peel = smooth(duty - 0.14, duty, u);
    const th = (heelOff * peel * Math.PI) / 180;
    const px = x + toe, py = ground, ox = -toe, oy = ankleY - ground;
    return { ankle: [px + ox * Math.cos(th) - oy * Math.sin(th), py + ox * Math.sin(th) + oy * Math.cos(th)], pitch: heelOff * peel, stance: true };
  }
  const s = (u - duty) / (1 - duty);
  const x = 40 - S / 2 + S * minJerk(s);
  const y = ankleY - lift * Math.pow(Math.sin(Math.PI * s), 1.2);
  return { ankle: [x, y], pitch: heelOff * Math.pow(1 - smooth(0, 0.55, s), 1.4), stance: false };
}

function gaitPose(phase: number, go = 1): Pose {
  const raw = [footAt(phase), footAt(phase + 0.5)];
  if (go < 1) {
    raw.forEach((fo, i) => {
      const rest = 40 + (i ? -2 : 2);
      fo.ankle = [rest + (fo.ankle[0] - rest) * go, G.ankleY + (fo.ankle[1] - G.ankleY) * go];
      fo.pitch *= go;
      fo.stance = true;
    });
  }
  let hipY = REST_HIP;
  for (const fo of raw) {
    if (!fo.stance) continue;
    const dx = fo.ankle[0] - 40;
    hipY = Math.max(hipY, fo.ankle[1] - Math.sqrt(Math.max(1, REACH * REACH - dx * dx)));
  }
  const hip: Vec = [40, hipY];
  const feet = raw.map((fo) => ({ ...fo, knee: knee(hip, fo.ankle) })) as [Foot, Foot];
  const front: 0 | 1 = feet[0].ankle[0] >= feet[1].ankle[0] ? 0 : 1;
  return { hip, feet, front, bob: hipY - REST_HIP };
}

export interface WalkState { x: number; phase: number; go: number; dir: 1 | -1 }

/**
 * Walk along `legs` (scene x stops, in order) starting at `fromX`, leaving each stop at the given frame.
 * Simulated step by step like the kit's update(): phase advances with distance, so the planted foot
 * never slides, and `go` eases the stride to a standstill at each stop.
 */
export function walkState(frame: number, fps: number, fromX: number, legs: Array<{ to: number; at: number }>, scale: number): WalkState {
  const dt = 1 / fps;
  const spd = WALK_SPEED * scale;
  let x = fromX, phase = 0, go = 0;
  let dir: 1 | -1 = legs.length && legs[0].to < fromX ? -1 : 1;
  const n = Math.max(0, Math.floor(frame));
  for (let i = 0; i < n; i++) {
    let leg = -1;
    for (let k = 0; k < legs.length; k++) if (i >= legs[k].at) leg = k;
    if (leg < 0) { go = 0; continue; }
    const to = legs[leg].to;
    const left = Math.abs(to - x);
    const want = clamp(left / (spd * 0.45), 0, 1);
    go = want < 0.03 ? 0 : want;
    if (go > 0) dir = to >= x ? 1 : -1;
    phase += (dt / G.period) * go;
    x += dir * spd * dt * go;
  }
  return { x, phase, go, dir };
}

// ---------------------------------------------------------------------------
// Ink primitives (lib/ink.ts) as path strings
// ---------------------------------------------------------------------------

/** Open double-stroke limb: paper (or colour) fill between two pen lines that stop short at the far end. */
function limbPaths(joints: Vec[], width: number, w: number, endGap: [number, number] = [0.4, 0.9]) {
  const s = joints[0], e = joints[joints.length - 1];
  let c: Vec = [(s[0] + e[0]) / 2, (s[1] + e[1]) / 2];
  if (joints.length === 3) {
    const m = joints[1];
    c = [m[0] + 0.55 * (m[0] - c[0]), m[1] + 0.55 * (m[1] - c[1])];
  }
  const P: Vec[] = [];
  for (let i = 0; i <= 16; i++) {
    const t = i / 16, u = 1 - t;
    P.push([u * u * s[0] + 2 * u * t * c[0] + t * t * e[0], u * u * s[1] + 2 * u * t * c[1] + t * t * e[1]]);
  }
  const half = (width - w) / 2;
  const side = (sgn: number): Vec[] =>
    P.map((p, i) => {
      const q = P[Math.min(P.length - 1, i + 1)], o = P[Math.max(0, i - 1)];
      const dx = q[0] - o[0], dy = q[1] - o[1], l = Math.hypot(dx, dy) || 1;
      return [p[0] - (dy / l) * half * sgn, p[1] + (dx / l) * half * sgn] as Vec;
    });
  const Ls = side(1), R = side(-1);
  const cut = (arr: Vec[], gap: number) => arr.slice(0, arr.length - Math.round(gap * 2));
  return {
    fill: 'M' + Ls.map(pt).join('L') + 'L' + R.slice().reverse().map(pt).join('L') + 'Z',
    a: 'M' + cut(Ls, endGap[0]).map(pt).join('L'),
    b: 'M' + cut(R, endGap[1]).map(pt).join('L'),
  };
}

const Limb: React.FC<{ joints: Vec[]; width: number; w: number; fill?: string; gap?: [number, number] }> = ({ joints, width, w, fill = LA.paper, gap }) => {
  const p = limbPaths(joints, width, w, gap);
  return (
    <g>
      <path d={p.fill} fill={fill} />
      <path d={p.a} fill="none" stroke={LA.ink} strokeWidth={w} strokeLinecap="round" strokeLinejoin="round" />
      <path d={p.b} fill="none" stroke={LA.ink} strokeWidth={w} strokeLinecap="round" strokeLinejoin="round" />
    </g>
  );
};

function shoeD(ankle: Vec, toe = 0): string {
  const r = (toe * Math.PI) / 180, c = Math.cos(r), s = Math.sin(r);
  const S = (x: number, y: number): Vec => [ankle[0] + x * c - y * s, ankle[1] + x * s + y * c];
  return `M${pt(S(-1.6, -0.6))} L${pt(S(4.6, -0.2))} Q${pt(S(6.6, 0.4))} ${pt(S(5.6, 1.6))} L${pt(S(-1.4, 1.5))} Q${pt(S(-2.2, 0.5))} ${pt(S(-1.6, -0.6))}Z`;
}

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

/** Ink wobble filter so vector lines read as pen on paper. Put once per shot inside <defs>. */
export const InkDefs: React.FC<{ id: string; scale?: number }> = ({ id, scale = 2.2 }) => (
  <defs>
    <filter id={`${id}-edge`} x="-2%" y="-2%" width="104%" height="104%">
      <feTurbulence type="fractalNoise" baseFrequency="0.045" numOctaves={1} seed={7} result="n" />
      <feDisplacementMap in="SourceGraphic" in2="n" scale={scale} xChannelSelector="R" yChannelSelector="G" />
    </filter>
    <pattern id={`${id}-hatch`} width={9} height={9} patternUnits="userSpaceOnUse" patternTransform="rotate(-35)">
      <line x1={0} y1={0} x2={0} y2={9} stroke={LA.inkSoft} strokeWidth={1.6} opacity={0.55} />
    </pattern>
  </defs>
);

// ---------------------------------------------------------------------------
// The walker
// ---------------------------------------------------------------------------
export type InkPose = 'rest' | 'point' | 'hold' | 'think' | 'wave';

export interface InkFigureProps {
  /** scene x of the feet, ground y */
  x: number;
  ground: number;
  scale: number;
  dir: 1 | -1;
  phase: number;
  go: number;
  /** 0..1 blend into the gesture once standing */
  gesture?: number;
  pose?: InkPose;
  shirt?: string;
  /** seconds, for breathing / wave */
  t: number;
  /** item drawn in the near hand (figure-local units, centred on the hand) */
  hold?: React.ReactNode;
  cap?: boolean;
}

export const InkFigure: React.FC<InkFigureProps> = ({ x, ground, scale, dir, phase, go, gesture = 0, pose = 'rest', shirt = SHIRTS[0], t, hold, cap = false }) => {
  const w = 1.15; // pen width in figure units (~5px at scale 4.4)
  const p = gaitPose(phase, go);
  const b = p.bob + (go < 0.05 ? Math.sin(t * 2.2) * 0.25 : 0);
  const legs = p.feet.map((fo, i) => ({ i, fo }));
  const back = legs.filter((l) => l.i !== p.front);
  const frontL = legs.filter((l) => l.i === p.front);
  const sh: Vec = [41, 41 + b];
  const hc: Vec = [42.6, 31.4 + b];

  const legSwing = (p.feet[0].ankle[0] - 40) / (G.stride / 2);
  const farA = (-legSwing * 16 * go * Math.PI) / 180;
  const nearA = (legSwing * 14 * go * Math.PI) / 180;
  const shF: Vec = [sh[0] - 1, sh[1] + 2.4];
  const shN: Vec = [sh[0] + 1.6, sh[1] + 2.8];
  const eF: Vec = [shF[0] + 16 * Math.sin(farA), shF[1] + 16 * Math.cos(farA)];
  const handF: Vec = [eF[0] + 15 * Math.sin(farA + 0.25), eF[1] + 15 * Math.cos(farA + 0.25)];
  const swingHand: Vec = [shN[0] + 31 * Math.sin(nearA + 0.05), shN[1] + 31 * Math.cos(nearA + 0.05)];
  const g = ease(clamp(gesture, 0, 1));
  const targets: Record<InkPose, Vec> = {
    rest: swingHand,
    point: [sh[0] + 29, sh[1] - 4],
    hold: [sh[0] + 13, sh[1] + 20],
    think: [hc[0] + 3.5, hc[1] + 6],
    wave: [sh[0] + 14 + Math.sin(t * 9) * 3, sh[1] - 24],
  };
  const hand = L(swingHand, targets[pose], pose === 'rest' ? 0 : g);
  const headTilt = pose === 'think' ? 8 * g : pose === 'point' ? -4 * g : 0;

  const kF = p.feet[p.front].knee, kB = p.feet[1 - p.front].knee;
  return (
    <g transform={`translate(${f2(x)} ${f2(ground)}) scale(${f2(dir * scale)} ${f2(scale)}) translate(-40 -120)`}>
      <Limb joints={[shF, eF, handF]} width={3.4} w={w} fill={shirt} gap={[0.2, 0.5]} />
      {back.map(({ i, fo }) => (
        <g key={`b${i}`}>
          <Limb joints={[p.hip, fo.knee, fo.ankle]} width={4.3} w={w} fill={LA.trousers} gap={[0.3, 0.8]} />
          <path d={shoeD(fo.ankle, fo.pitch)} fill={LA.ink} />
        </g>
      ))}
      {frontL.map(({ i, fo }) => (
        <g key={`f${i}`}>
          <Limb joints={[p.hip, fo.knee, fo.ankle]} width={4.3} w={w} fill={LA.trousers} gap={[0.3, 0.8]} />
          <path d={shoeD(fo.ankle, fo.pitch)} fill={LA.ink} />
        </g>
      ))}
      {/* trousers top, spread with the stride */}
      <path
        d={`M33.4 ${f2(72 + b)} L47 ${f2(72 + b)} L${f2(L(p.hip, kF, 0.35)[0] + 3)} ${f2(L(p.hip, kF, 0.35)[1])} L40.4 ${f2(80 + b)} L${f2(L(p.hip, kB, 0.35)[0] - 3)} ${f2(L(p.hip, kB, 0.35)[1])}Z`}
        fill={LA.trousers}
        stroke={LA.ink}
        strokeWidth={w}
        strokeLinejoin="round"
      />
      {/* shirt */}
      <path
        d={`M${f2(sh[0] - 6)} ${f2(sh[1] + 1)} Q${f2(sh[0] - 1)} ${f2(sh[1] - 2.4)} ${f2(sh[0] + 5.4)} ${f2(sh[1] + 1)} Q${f2(sh[0] + 7.6)} ${f2(58 + b)} ${f2(sh[0] + 7)} ${f2(72 + b)} Q${f2(sh[0] + 7.4)} ${f2(76 + b)} ${f2(sh[0] + 5)} ${f2(77 + b)} L${f2(sh[0] - 8.6)} ${f2(77 + b)} Q${f2(sh[0] - 10)} ${f2(74 + b)} ${f2(sh[0] - 9)} ${f2(70 + b)} Q${f2(sh[0] - 9.4)} ${f2(52 + b)} ${f2(sh[0] - 6)} ${f2(sh[1] + 1)}Z`}
        fill={shirt}
        stroke={LA.ink}
        strokeWidth={w}
        strokeLinejoin="round"
      />
      <path d={`M${f2(sh[0] - 4)} ${f2(sh[1] + 1)} Q${f2(sh[0])} ${f2(sh[1] + 5)} ${f2(sh[0] + 3.6)} ${f2(sh[1] + 1)}`} fill="none" stroke={LA.ink} strokeWidth={w * 0.8} strokeLinecap="round" />
      {/* head */}
      <g transform={`rotate(${f2(headTilt)} 42 ${f2(37 + b)})`}>
        <path d={`M${f2(hc[0] - 1.4)} ${f2(hc[1] + 4.2)} L${f2(hc[0] - 1.8)} ${f2(sh[1] + 0.6)} M${f2(hc[0] + 1.5)} ${f2(hc[1] + 4)} L${f2(hc[0] + 1.7)} ${f2(sh[1] + 0.9)}`} stroke={LA.ink} strokeWidth={w} strokeLinecap="round" />
        <ellipse cx={hc[0]} cy={hc[1]} rx={3.9} ry={4.8} fill={LA.paper} stroke={LA.ink} strokeWidth={w} />
        <path
          d={`M${f2(hc[0] - 3.9)} ${f2(hc[1] - 0.6)} Q${f2(hc[0] - 4.6)} ${f2(hc[1] - 5.6)} ${f2(hc[0] + 0.4)} ${f2(hc[1] - 5.2)} Q${f2(hc[0] + 4.4)} ${f2(hc[1] - 5)} ${f2(hc[0] + 3.6)} ${f2(hc[1] - 2.2)} Q${f2(hc[0] + 0.6)} ${f2(hc[1] - 3.4)} ${f2(hc[0] - 1.2)} ${f2(hc[1] - 2.4)} Q${f2(hc[0] - 2.4)} ${f2(hc[1] + 1.6)} ${f2(hc[0] - 3.9)} ${f2(hc[1] - 0.6)}Z`}
          fill={LA.ink}
        />
        {cap ? (
          <path d={`M${f2(hc[0] - 4)} ${f2(hc[1] - 2.6)} Q${f2(hc[0])} ${f2(hc[1] - 8.4)} ${f2(hc[0] + 4)} ${f2(hc[1] - 2.6)}Z`} fill={LA.paper} stroke={LA.ink} strokeWidth={w * 0.9} />
        ) : null}
        <circle cx={hc[0] + 2.2} cy={hc[1] - 0.2} r={0.55} fill={LA.ink} />
        <path d={`M${f2(hc[0] + 3.7)} ${f2(hc[1] + 0.4)} L${f2(hc[0] + 4.6)} ${f2(hc[1] + 1.8)} L${f2(hc[0] + 3.7)} ${f2(hc[1] + 2)}`} fill="none" stroke={LA.ink} strokeWidth={w * 0.7} strokeLinejoin="round" />
      </g>
      {/* near arm (+ held item) */}
      <Limb joints={[shN, elbow(shN, hand, 16, 15.5), hand]} width={3.4} w={w} fill={shirt} gap={[0.2, 0.4]} />
      {hold ? <g transform={`translate(${pt(hand)}) scale(${f2(dir)} 1)`}>{hold}</g> : null}
    </g>
  );
};

// ---------------------------------------------------------------------------
// Story props drawn on like a pen: ink outline pass (stroke-dash draw) + delayed wash fill pass
// ---------------------------------------------------------------------------
const DARK_RE = /^#(?:[0-3][0-9a-f]){3}$/i;

function isDark(c?: string): boolean {
  return Boolean(c && DARK_RE.test(c.trim()));
}

function countLeaves(els: StudioVectorElement[]): number {
  let n = 0;
  for (const el of els) n += el.kind === 'group' && Array.isArray(el.children) ? countLeaves(el.children) : 1;
  return n;
}

/** Split an AI prop into a wash layer and an ink layer whose strokes draw on one after another. */
export function inkPasses(els: StudioVectorElement[], drawSec: number, inkWidth: number): { wash: StudioVectorElement[]; ink: StudioVectorElement[] } {
  const total = Math.max(1, countLeaves(els));
  const per = drawSec / total;
  const dur = clamp(per * 2.6, 0.25, 1.4);
  let i = 0;
  const walk = (list: StudioVectorElement[]): { wash: StudioVectorElement[]; ink: StudioVectorElement[] } => {
    const wash: StudioVectorElement[] = [];
    const ink: StudioVectorElement[] = [];
    for (const el of list) {
      if (el.kind === 'group') {
        const sub = walk(Array.isArray(el.children) ? el.children : []);
        const base = { ...el, anim: undefined };
        wash.push({ ...base, children: sub.wash });
        ink.push({ ...base, children: sub.ink });
        continue;
      }
      const delay = Math.min(3, i * per);
      i += 1;
      const fill = el.fill && el.fill !== 'none' && el.fill !== 'transparent' ? el.fill : undefined;
      const blot = isDark(fill) && !el.stroke;
      const glaze = Boolean(fill && /^rgba|^hsla/i.test(fill) && !el.stroke);
      if (fill && el.kind !== 'line') {
        wash.push({ ...el, stroke: 'none', strokeWidth: 0, anim: { enter: 'fade', delay: Math.min(3, delay + dur * (blot ? 0.4 : 0.8)), dur: blot ? 0.3 : 0.55 } });
      }
      if (blot || glaze) continue;
      const strokeCol = el.stroke && el.stroke !== 'none' && isDark(el.stroke) ? el.stroke : LA.ink;
      const sw = el.kind === 'line' ? clamp(Number(el.strokeWidth) || inkWidth, inkWidth * 0.7, inkWidth * 1.6) : inkWidth;
      ink.push({ ...el, fill: 'none', stroke: el.kind === 'line' && el.stroke && el.stroke !== 'none' ? el.stroke : strokeCol, strokeWidth: sw, anim: { enter: 'draw', delay, dur } });
    }
    return { wash, ink };
  };
  return walk(els);
}

export interface InkPropProps {
  prop: StudioStoryProp;
  x: number;
  y: number;
  size: number;
  anchor?: 'ground' | 'center';
  frame: number;
  fps: number;
  tokens: ResolvedStyleTokens;
  at?: number;
  drawSec?: number;
  flip?: boolean;
  bob?: number;
}

/** A story prop sketched on in ink (outline first, then the wash), placed in the 1080×1920 stage. */
export const InkProp: React.FC<InkPropProps> = ({ prop, x, y, size, anchor = 'ground', frame, fps, tokens, at = 0, drawSec = 1.6, flip = false, bob = 0 }) => {
  const s0 = size / 400;
  const inkW = clamp(5.2 / s0, 2.2, 7);
  const { wash, ink } = React.useMemo(() => inkPasses(prop.elements, drawSec, inkW), [prop.elements, drawSec, inkW]);
  const lf = frame - at;
  if (lf < 0) return null;
  const pivotY = anchor === 'ground' ? 380 : 200;
  const tx = x - 200 * s0;
  const ty = y - pivotY * s0 + bob;
  return (
    <g transform={`translate(${f2(tx)} ${f2(ty)}) scale(${(flip ? -s0 : s0).toFixed(4)} ${s0.toFixed(4)})${flip ? ' translate(-400 0)' : ''}`}>
      <g opacity={0.92}>{renderVectorElements(wash, `lw-${prop.id}`, lf, fps, tokens)}</g>
      <g strokeLinecap="round" strokeLinejoin="round">
        {renderVectorElements(ink, `li-${prop.id}`, lf, fps, tokens)}
      </g>
    </g>
  );
};

// ---------------------------------------------------------------------------
// Hand-drawn bits: draw-on path, labels, ground line, check / cross, arrow
// ---------------------------------------------------------------------------
export function drawProgress(frame: number, at: number, dur: number): number {
  return ease(clamp((frame - at) / Math.max(1, dur), 0, 1));
}

export const DrawPath: React.FC<{ d: string; p: number; color?: string; width?: number; dash?: string; opacity?: number; fill?: string }> = ({
  d,
  p,
  color = LA.ink,
  width = 4,
  dash,
  opacity = 1,
  fill = 'none',
}) =>
  p <= 0 ? null : dash ? (
    <g opacity={opacity}>
      <defs>
        <mask id={`m-${Math.abs(hashStr(d))}`}>
          <path d={d} fill="none" stroke="#fff" strokeWidth={width + 6} pathLength={1} strokeDasharray="1 1" strokeDashoffset={1 - p} strokeLinecap="round" />
        </mask>
      </defs>
      <path d={d} fill="none" stroke={color} strokeWidth={width} strokeDasharray={dash} strokeLinecap="round" mask={`url(#m-${Math.abs(hashStr(d))})`} />
    </g>
  ) : (
    <path d={d} fill={fill} stroke={color} strokeWidth={width} strokeLinecap="round" strokeLinejoin="round" pathLength={1} strokeDasharray="1.05 1.05" strokeDashoffset={(1 - p) * 1.05} opacity={opacity} />
  );

function hashStr(s: string): number {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (Math.imul(31, h) + s.charCodeAt(i)) | 0;
  return h;
}

/** Wobbly hand-drawn line from (x0,y) to (x1,y). */
export function wobblyLine(x0: number, x1: number, y: number, seed: string, amp = 5): string {
  const r = seeded(seed);
  const n = 7;
  let d = `M${f2(x0)} ${f2(y + (r() - 0.5) * amp)}`;
  for (let i = 1; i <= n; i++) {
    const x = lerp(x0, x1, i / n);
    const cx = lerp(x0, x1, (i - 0.5) / n);
    d += ` Q${f2(cx)} ${f2(y + (r() - 0.5) * amp * 1.6)} ${f2(x)} ${f2(y + (r() - 0.5) * amp)}`;
  }
  return d;
}

/** A rough hand-drawn loop around a box (for circling numbers / labels). */
export function scribbleLoop(cx: number, cy: number, rx: number, ry: number, seed: string): string {
  const r = seeded(seed);
  const pts: Vec[] = [];
  const n = 14;
  for (let i = 0; i <= n + 2; i++) {
    const a = -Math.PI * 0.6 + (i / n) * Math.PI * 2;
    const k = 1 + (r() - 0.5) * 0.08 + (i > n ? 0.06 : 0);
    pts.push([cx + Math.cos(a) * rx * k, cy + Math.sin(a) * ry * k]);
  }
  let d = `M${pt(pts[0])}`;
  for (let i = 1; i < pts.length - 1; i++) {
    const m: Vec = [(pts[i][0] + pts[i + 1][0]) / 2, (pts[i][1] + pts[i + 1][1]) / 2];
    d += ` Q${pt(pts[i])} ${pt(m)}`;
  }
  return d;
}

export const CheckMark: React.FC<{ x: number; y: number; s?: number; p: number }> = ({ x, y, s = 1, p }) => (
  <DrawPath d={`M${x - 34 * s} ${y} L${x - 8 * s} ${y + 26 * s} L${x + 40 * s} ${y - 34 * s}`} p={p} color="#3C8A57" width={9 * s} />
);

export const CrossMark: React.FC<{ x: number; y: number; s?: number; p: number }> = ({ x, y, s = 1, p }) => (
  <>
    <DrawPath d={`M${x - 30 * s} ${y - 30 * s} L${x + 30 * s} ${y + 30 * s}`} p={clamp(p * 2, 0, 1)} color="#B5452F" width={9 * s} />
    <DrawPath d={`M${x + 30 * s} ${y - 30 * s} L${x - 30 * s} ${y + 30 * s}`} p={clamp(p * 2 - 1, 0, 1)} color="#B5452F" width={9 * s} />
  </>
);

export function arrowD(x0: number, y0: number, x1: number, y1: number, bend = 0.25): { body: string; head: string } {
  const mx = (x0 + x1) / 2 - (y1 - y0) * bend;
  const my = (y0 + y1) / 2 + (x1 - x0) * bend;
  const a = Math.atan2(y1 - my, x1 - mx);
  const h = 22;
  const l: Vec = [x1 - h * Math.cos(a - 0.45), y1 - h * Math.sin(a - 0.45)];
  const r: Vec = [x1 - h * Math.cos(a + 0.45), y1 - h * Math.sin(a + 0.45)];
  return { body: `M${f2(x0)} ${f2(y0)} Q${f2(mx)} ${f2(my)} ${f2(x1)} ${f2(y1)}`, head: `M${pt(l)} L${f2(x1)} ${f2(y1)} L${pt(r)}` };
}

/** Handwritten label (SVG text) that fades/rises in and gets a drawn underline. */
export const InkLabel: React.FC<{ x: number; y: number; text: string; frame: number; at: number; size?: number; color?: string; underline?: boolean; anchor?: 'start' | 'middle' | 'end'; maxWidth?: number }> = ({
  x,
  y,
  text,
  frame,
  at,
  size = 40,
  color = LA.ink,
  underline = true,
  anchor = 'middle',
  maxWidth = 380,
}) => {
  const p = clamp((frame - at) / 10, 0, 1);
  if (p <= 0 || !text) return null;
  const approxW = Math.min(maxWidth, text.length * size * 0.52);
  const fs = text.length * size * 0.52 > maxWidth ? (size * maxWidth) / (text.length * size * 0.52) : size;
  const w = Math.min(maxWidth, text.length * fs * 0.52);
  const x0 = anchor === 'middle' ? x - w / 2 : anchor === 'end' ? x - w : x;
  void approxW;
  return (
    <g opacity={p} transform={`translate(0 ${f2((1 - p) * 10)})`}>
      <text x={x} y={y} textAnchor={anchor} fontFamily={THAI_HAND_FAMILY} fontWeight={700} fontSize={fs} fill={color}>
        {text}
      </text>
      {underline ? <DrawPath d={wobblyLine(x0, x0 + w, y + fs * 0.32, `ul-${text}`, 4)} p={drawProgress(frame, at + 6, 14)} color={LA.accent} width={4} /> : null}
    </g>
  );
};

// ---------------------------------------------------------------------------
// The page: grey page, white card, handwritten header — the desalination layout at 1080×1920
// ---------------------------------------------------------------------------
export const InkPage: React.FC<{ title: string; frame: number; children: React.ReactNode; id: string; tone?: string; overlay?: React.ReactNode }> = ({
  title,
  frame,
  children,
  id,
  tone,
  overlay,
}) => {
  const p = clamp(frame / 8, 0, 1);
  const { fontSize } = fitThaiText({ text: title || ' ', maxWidth: 900, maxLines: 2, fontFamily: THAI_HAND_FAMILY, minSize: 46, maxSize: 66, fontWeight: 700, lineHeight: 1.3 });
  return (
    <AbsoluteFill style={{ background: LA.page }}>
      {title ? (
        <div
          style={{
            position: 'absolute',
            top: 232,
            left: 80,
            right: 80,
            height: 180,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            textAlign: 'center',
            fontFamily: THAI_HAND_FAMILY,
            fontWeight: 700,
            fontSize,
            lineHeight: 1.3,
            color: LA.ink,
            opacity: p,
            transform: `translateY(${(1 - p) * 12}px)`,
          }}
        >
          {title}
        </div>
      ) : null}
      <svg width={1080} height={1920} viewBox="0 0 1080 1920" style={{ position: 'absolute', inset: 0 }}>
        <InkDefs id={id} />
        <rect x={CARD.x + 6} y={CARD.y + 10} width={CARD.w} height={CARD.h} rx={30} fill="rgba(60,50,40,0.10)" />
        <rect x={CARD.x} y={CARD.y} width={CARD.w} height={CARD.h} rx={30} fill={tone || LA.paper} stroke={LA.ink} strokeWidth={3} />
        <clipPath id={`${id}-card`}>
          <rect x={CARD.x + 2} y={CARD.y + 2} width={CARD.w - 4} height={CARD.h - 4} rx={28} />
        </clipPath>
        <g clipPath={`url(#${id}-card)`}>
          <g filter={`url(#${id}-edge)`}>{children}</g>
        </g>
      </svg>
      {overlay}
    </AbsoluteFill>
  );
};

export { InkCaption } from './InkCaption';
export type { InkCue } from './InkCaption';
