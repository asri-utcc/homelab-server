import React from 'react';
import { interpolate } from 'remotion';
import { THAI_HAND_FAMILY } from '../../components/ThaiFontLoader';
import {
  CARD,
  CheckMark,
  CrossMark,
  DrawPath,
  GROUND,
  InkLabel,
  LA,
  arrowD,
  drawProgress,
  scribbleLoop,
  seeded,
  walkState,
  wobblyLine,
} from '../../components/lineart';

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

// ---------------------------------------------------------------------------
// Foot-locked gait solver for custom look-51 characters (girl, boy, adult)
// ---------------------------------------------------------------------------
const G = { period: 1.0, duty: 0.62, stride: 24, lift: 3.4, heelOff: 15, thigh: 23, shin: 23, ankleY: 118.4, ground: 120, toe: 4.2 };
const REACH = (G.thigh + G.shin) * 0.983;
const REST_HIP = G.ankleY - REACH;

interface Foot { ankle: Vec; knee: Vec; pitch: number; stance: boolean }
interface Pose { hip: Vec; feet: [Foot, Foot]; front: 0 | 1; bob: number }

function solveKnee(hip: Vec, ankle: Vec): Vec {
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

function solvePose(phase: number, go = 1): Pose {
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
  const feet = raw.map((fo) => ({ ...fo, knee: solveKnee(hip, fo.ankle) })) as [Foot, Foot];
  const front: 0 | 1 = feet[0].ankle[0] >= feet[1].ankle[0] ? 0 : 1;
  return { hip, feet, front, bob: hipY - REST_HIP };
}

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

function solveElbow(a: Vec, b: Vec, l1: number, l2: number): Vec {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const d = Math.min(Math.hypot(dx, dy), l1 + l2 - 0.01);
  const th = Math.atan2(dy, dx);
  const al = Math.acos(clamp((l1 * l1 + d * d - l2 * l2) / (2 * l1 * d), -1, 1));
  const c1: Vec = [a[0] + l1 * Math.cos(th - al), a[1] + l1 * Math.sin(th - al)];
  const c2: Vec = [a[0] + l1 * Math.cos(th + al), a[1] + l1 * Math.sin(th + al)];
  const side = (c: Vec) => dx * (c[1] - a[1]) - dy * (c[0] - a[0]);
  return side(c1) > side(c2) ? c1 : c2;
}

export type GirlPose = 'rest' | 'point' | 'hold' | 'think' | 'wave' | 'surprise';

export interface InkGirlProps {
  x: number;
  ground: number;
  scale: number;
  dir: 1 | -1;
  phase: number;
  go: number;
  gesture?: number;
  pose?: GirlPose;
  shirt?: string;
  skirt?: string;
  t: number;
  hold?: React.ReactNode;
  variant?: 'girl' | 'boy' | 'adult';
}

/**
 * Custom look-51 character with open double-stroke limbs, foot-locked gait,
 * flowing skirt/ponytail (for the girl narrator) or casual shirt/trousers.
 */
export const InkCharacter: React.FC<InkGirlProps> = ({
  x,
  ground,
  scale,
  dir,
  phase,
  go,
  gesture = 0,
  pose = 'rest',
  shirt = '#C8642A',
  skirt = '#3F5873',
  t,
  hold,
  variant = 'girl',
}) => {
  const w = 1.15;
  const p = solvePose(phase, go);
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
  const targets: Record<GirlPose, Vec> = {
    rest: swingHand,
    point: [sh[0] + 29, sh[1] - 4],
    hold: [sh[0] + 14, sh[1] + 16],
    think: [hc[0] + 3.5, hc[1] + 6],
    wave: [sh[0] + 14 + Math.sin(t * 8.5) * 3.2, sh[1] - 24],
    surprise: [hc[0] + 10, hc[1] - 2],
  };
  const hand = L(swingHand, targets[pose], pose === 'rest' ? 0 : g);
  const headTilt = pose === 'think' ? 7 * g : pose === 'point' ? -4 * g : pose === 'surprise' ? -6 * g : 0;

  const kF = p.feet[p.front].knee, kB = p.feet[1 - p.front].knee;
  const ponytailSwing = Math.sin(t * 4.5) * (0.8 + go * 2.5);
  const skirtSway = (kF[0] - 40) * 0.25;

  return (
    <g transform={`translate(${f2(x)} ${f2(ground)}) scale(${f2(dir * scale)} ${f2(scale)}) translate(-40 -120)`}>
      <Limb joints={[shF, eF, handF]} width={3.3} w={w} fill={shirt} gap={[0.2, 0.5]} />
      {back.map(({ i, fo }) => (
        <g key={`b${i}`}>
          <Limb joints={[p.hip, fo.knee, fo.ankle]} width={variant === 'girl' ? 3.5 : 4.3} w={w} fill={variant === 'girl' ? LA.paper : skirt} gap={[0.3, 0.8]} />
          <path d={shoeD(fo.ankle, fo.pitch)} fill={LA.ink} />
        </g>
      ))}
      {frontL.map(({ i, fo }) => (
        <g key={`f${i}`}>
          <Limb joints={[p.hip, fo.knee, fo.ankle]} width={variant === 'girl' ? 3.5 : 4.3} w={w} fill={variant === 'girl' ? LA.paper : skirt} gap={[0.3, 0.8]} />
          <path d={shoeD(fo.ankle, fo.pitch)} fill={LA.ink} />
        </g>
      ))}
      {variant === 'girl' ? (
        /* Skirt that opens around the forward knee */
        <path
          d={`M33.2 ${f2(72 + b)} L47.2 ${f2(72 + b)} Q${f2(51 + skirtSway)} ${f2(84 + b)} ${f2(52 + skirtSway * 1.1)} ${f2(91 + b)} Q40 ${f2(94 + b)} ${f2(29 - skirtSway * 0.4)} ${f2(90 + b)} Q${f2(30)} ${f2(82 + b)} 33.2 ${f2(72 + b)}Z`}
          fill={skirt}
          stroke={LA.ink}
          strokeWidth={w}
          strokeLinejoin="round"
        />
      ) : (
        <path
          d={`M33.4 ${f2(72 + b)} L47 ${f2(72 + b)} L${f2(L(p.hip, kF, 0.35)[0] + 3)} ${f2(L(p.hip, kF, 0.35)[1])} L40.4 ${f2(80 + b)} L${f2(L(p.hip, kB, 0.35)[0] - 3)} ${f2(L(p.hip, kB, 0.35)[1])}Z`}
          fill={skirt}
          stroke={LA.ink}
          strokeWidth={w}
          strokeLinejoin="round"
        />
      )}
      {/* Shirt */}
      <path
        d={`M${f2(sh[0] - 5.8)} ${f2(sh[1] + 1)} Q${f2(sh[0] - 1)} ${f2(sh[1] - 2.4)} ${f2(sh[0] + 5.2)} ${f2(sh[1] + 1)} Q${f2(sh[0] + 7.2)} ${f2(58 + b)} ${f2(sh[0] + 6.8)} ${f2(72 + b)} Q${f2(sh[0] + 7)} ${f2(75 + b)} ${f2(sh[0] + 4.8)} ${f2(76 + b)} L${f2(sh[0] - 8.2)} ${f2(76 + b)} Q${f2(sh[0] - 9.4)} ${f2(73 + b)} ${f2(sh[0] - 8.6)} ${f2(69 + b)} Q${f2(sh[0] - 9)} ${f2(52 + b)} ${f2(sh[0] - 5.8)} ${f2(sh[1] + 1)}Z`}
        fill={shirt}
        stroke={LA.ink}
        strokeWidth={w}
        strokeLinejoin="round"
      />
      <path d={`M${f2(sh[0] - 3.6)} ${f2(sh[1] + 1)} Q${f2(sh[0])} ${f2(sh[1] + 4.6)} ${f2(sh[0] + 3.4)} ${f2(sh[1] + 1)}`} fill="none" stroke={LA.ink} strokeWidth={w * 0.8} strokeLinecap="round" />

      {/* Head + hair */}
      <g transform={`rotate(${f2(headTilt)} 42 ${f2(37 + b)})`}>
        <path d={`M${f2(hc[0] - 1.4)} ${f2(hc[1] + 4.2)} L${f2(hc[0] - 1.8)} ${f2(sh[1] + 0.6)} M${f2(hc[0] + 1.5)} ${f2(hc[1] + 4)} L${f2(hc[0] + 1.7)} ${f2(sh[1] + 0.9)}`} stroke={LA.ink} strokeWidth={w} strokeLinecap="round" />
        {variant === 'girl' ? (
          /* Swinging ponytail + terracotta ribbon */
          <g>
            <path
              d={`M${f2(hc[0] - 4.2)} ${f2(hc[1] - 2.4)} Q${f2(hc[0] - 11 - ponytailSwing)} ${f2(hc[1] - 1)} ${f2(hc[0] - 9.5 - ponytailSwing * 1.4)} ${f2(hc[1] + 7.5)} Q${f2(hc[0] - 6.5 - ponytailSwing * 0.8)} ${f2(hc[1] + 3)} ${f2(hc[0] - 4)} ${f2(hc[1] + 0.4)}Z`}
              fill={LA.ink}
            />
            <circle cx={hc[0] - 4.2} cy={hc[1] - 2.3} r={1.3} fill={LA.accent} stroke={LA.ink} strokeWidth={0.6} />
          </g>
        ) : null}
        <ellipse cx={hc[0]} cy={hc[1]} rx={3.9} ry={4.8} fill={LA.paper} stroke={LA.ink} strokeWidth={w} />
        <path
          d={`M${f2(hc[0] - 3.9)} ${f2(hc[1] - 0.6)} Q${f2(hc[0] - 4.6)} ${f2(hc[1] - 5.6)} ${f2(hc[0] + 0.4)} ${f2(hc[1] - 5.2)} Q${f2(hc[0] + 4.4)} ${f2(hc[1] - 5)} ${f2(hc[0] + 3.6)} ${f2(hc[1] - 2.2)} Q${f2(hc[0] + 0.6)} ${f2(hc[1] - 3.4)} ${f2(hc[0] - 1.2)} ${f2(hc[1] - 2.4)} Q${f2(hc[0] - 2.4)} ${f2(hc[1] + 1.6)} ${f2(hc[0] - 3.9)} ${f2(hc[1] - 0.6)}Z`}
          fill={LA.ink}
        />
        <circle cx={hc[0] + 2.2} cy={hc[1] - 0.2} r={0.55} fill={LA.ink} />
        <path d={`M${f2(hc[0] + 3.7)} ${f2(hc[1] + 0.4)} L${f2(hc[0] + 4.5)} ${f2(hc[1] + 1.8)} L${f2(hc[0] + 3.6)} ${f2(hc[1] + 2)}`} fill="none" stroke={LA.ink} strokeWidth={w * 0.7} strokeLinejoin="round" />
      </g>

      <Limb joints={[shN, solveElbow(shN, hand, 16, 15.5), hand]} width={3.2} w={w} fill={shirt} gap={[0.2, 0.4]} />
      {hold ? <g transform={`translate(${pt(hand)}) scale(${f2(dir)} 1)`}>{hold}</g> : null}
    </g>
  );
};

// Helper SVG path generators
const circD = (cx: number, cy: number, r: number) =>
  `M${f2(cx - r)} ${f2(cy)} A${f2(r)} ${f2(r)} 0 1 0 ${f2(cx + r)} ${f2(cy)} A${f2(r)} ${f2(r)} 0 1 0 ${f2(cx - r)} ${f2(cy)}Z`;

const rectD = (x: number, y: number, w: number, h: number, r = 0) =>
  r
    ? `M${f2(x + r)} ${f2(y)} L${f2(x + w - r)} ${f2(y)} Q${f2(x + w)} ${f2(y)} ${f2(x + w)} ${f2(y + r)} L${f2(x + w)} ${f2(y + h - r)} Q${f2(x + w)} ${f2(y + h)} ${f2(x + w - r)} ${f2(y + h)} L${f2(x + r)} ${f2(y + h)} Q${f2(x)} ${f2(y + h)} ${f2(x)} ${f2(y + h - r)} L${f2(x)} ${f2(y + r)} Q${f2(x)} ${f2(y)} ${f2(x + r)} ${f2(y)}Z`
    : `M${f2(x)} ${f2(y)} L${f2(x + w)} ${f2(y)} L${f2(x + w)} ${f2(y + h)} L${f2(x)} ${f2(y + h)}Z`;

const WifiArcs: React.FC<{ cx: number; cy: number; p: number; color?: string; crossed?: boolean; scale?: number }> = ({
  cx,
  cy,
  p,
  color = LA.waterDeep,
  crossed = false,
  scale = 1,
}) => (
  <g transform={`translate(${f2(cx)} ${f2(cy)}) scale(${scale})`}>
    <circle cx={0} cy={14} r={5} fill={color} opacity={p} />
    {[22, 42, 62].map((r, i) => (
      <DrawPath
        key={i}
        d={`M${f2(-r * 0.72)} ${f2(14 - r * 0.68)} Q0 ${f2(14 - r * 1.1)} ${f2(r * 0.72)} ${f2(14 - r * 0.68)}`}
        p={clamp(p * 1.6 - i * 0.25, 0, 1)}
        color={color}
        width={4.5}
      />
    ))}
    {crossed ? <CrossMark x={0} y={-10} s={1.15} p={clamp((p - 0.4) * 2, 0, 1)} /> : null}
  </g>
);

// ============================================================================
// OPENING TITLE & AUTHOR CREDIT (shown inside card during leadInSec)
// ============================================================================
export const OpeningCreditArt: React.FC<{ f: number; fps: number }> = ({ f, fps }) => {
  const p0 = drawProgress(f, 2, 22);
  const p1 = drawProgress(f, 12, 20);
  const p2 = drawProgress(f, 22, 20);
  const spin = (f / fps) * 18;
  return (
    <g>
      {/* Subtle sketchbook margin brackets */}
      <DrawPath d="M116 500 L116 474 L176 474 M964 500 L964 474 L904 474 M116 1440 L116 1466 L176 1466 M964 1440 L964 1466 L904 1466" p={p0} color={LA.accent} width={4.5} />

      {/* Hand-drawn globe emblem with dashed offline ring */}
      <g transform="translate(540 720)">
        <circle cx={0} cy={0} r={118} fill={LA.water} opacity={0.45 * p0} />
        <DrawPath d={circD(0, 0, 118)} p={p0} width={4.5} />
        <DrawPath d="M-118 0 L118 0 M-100 -56 Q0 -40 100 -56 M-100 56 Q0 40 100 56 M0 -118 Q-58 0 0 118 M0 -118 Q58 0 0 118" p={p1} color={LA.inkSoft} width={3} />
        <g transform={`rotate(${f2(spin)})`}>
          <DrawPath d={circD(0, 0, 154)} p={p1} color={LA.accent} width={3.5} dash="12 12" />
        </g>
        {/* Crossed-out Wi-Fi badge top-right of globe */}
        <circle cx={106} cy={-86} r={46} fill={LA.paper} opacity={p2} />
        <DrawPath d={circD(106, -86, 46)} p={p2} color={LA.ink} width={3.5} />
        <WifiArcs cx={106} cy={-78} p={p2} color={LA.inkSoft} crossed scale={0.55} />
      </g>

      {/* Main title */}
      <g opacity={p1}>
        <text x={540} y={975} textAnchor="middle" fontFamily={THAI_HAND_FAMILY} fontWeight={700} fontSize={58} fill={LA.ink}>
          โลกอนาคตที่ไม่มีอินเทอร์เน็ต
        </text>
        <DrawPath d={wobblyLine(210, 870, 1005, 'open-ul', 5)} p={drawProgress(f, 18, 18)} color={LA.accent} width={5} />
      </g>

      {/* Author credit plate */}
      <g opacity={p2}>
        <rect x={200} y={1085} width={680} height={155} rx={24} fill={LA.sand} opacity={0.72 * p2} />
        <DrawPath d={rectD(200, 1085, 680, 155, 24)} p={p2} color={LA.ink} width={3.5} />
        <text x={540} y={1145} textAnchor="middle" fontFamily={THAI_HAND_FAMILY} fontWeight={700} fontSize={32} fill={LA.inkSoft}>
          ผลงานนี้เป็นของ
        </text>
        <text x={540} y={1208} textAnchor="middle" fontFamily={THAI_HAND_FAMILY} fontWeight={700} fontSize={44} fill={LA.accent}>
          เด็กหญิง อาอิช มะกะทุง
        </text>
      </g>

      {/* Doodle sparkles */}
      <DrawPath d="M230 620 l12 -24 l12 24 l24 12 l-24 12 l-12 24 l-12 -24 l-24 -12 Z" p={drawProgress(f, 24, 14)} color={LA.ochre} width={3} fill={LA.ochre} opacity={0.7} />
      <DrawPath d="M840 1320 l10 -20 l10 20 l20 10 l-20 10 l-10 20 l-10 -20 l-20 -10 Z" p={drawProgress(f, 28, 14)} color={LA.sage} width={3} fill={LA.sage} opacity={0.7} />
    </g>
  );
};

// ============================================================================
// SCENE 1: Imagine a future world without the internet
// New objects: Large Spinning Sketch Globe + Thought Cloud w/ ? + Walking Girl
// ============================================================================
export const Scene1Imagine: React.FC<{ f: number; len: number; fps: number }> = ({ f, len, fps }) => {
  const sc = 4.6;
  const w = walkState(f, fps, -110, [{ to: 255, at: 4 }], sc);
  const arrived = w.go < 0.05 ? 1 : 0;
  const gP = clamp((f - 48) / 14, 0, 1);
  const t = f / fps;
  const pGlobe = drawProgress(f, 6, 36);
  const pCloud = drawProgress(f, Math.round(len * 0.28), 22);
  const floatY = Math.sin(t * 2.1) * 8;
  const rot = t * 14;

  return (
    <g>
      {/* Horizon & grass ticks */}
      <DrawPath d={wobblyLine(CARD.x - 10, CARD.x + CARD.w + 10, GROUND, 's1-g', 6)} p={drawProgress(f, 0, 14)} width={4.5} />
      {[120, 410, 560, 890].map((gx, i) => (
        <DrawPath key={i} d={`M${gx} ${GROUND + 24} l14 -4 M${gx + 26} ${GROUND + 34} l10 -3`} p={drawProgress(f, 8 + i * 3, 12)} color={LA.faint} width={3} />
      ))}

      {/* Giant Sketchbook Earth Globe on a wooden stand */}
      <g transform="translate(690 1070)">
        {/* Stand */}
        <DrawPath d="M-95 290 L95 290 M0 215 L0 290 M-115 -140 A195 195 0 0 1 -115 160" p={drawProgress(f, 10, 26)} color={LA.ink} width={4.5} />
        <path d="M-95 290 Q0 250 95 290 Z" fill={LA.sand} opacity={0.85 * pGlobe} />
        <DrawPath d="M-95 290 Q0 250 95 290 Z" p={pGlobe} width={4} />
        {/* Globe sphere */}
        <circle cx={0} cy={0} r={168} fill={LA.water} opacity={0.62 * pGlobe} />
        {/* Continents wash */}
        <path d="M-95 -65 Q-40 -95 10 -45 Q35 -10 -15 45 Q-60 75 -105 20 Z" fill={LA.sage} opacity={0.78 * pGlobe} />
        <path d="M40 -90 Q105 -75 125 -10 Q105 55 55 40 Q25 10 40 -90 Z" fill={LA.sage} opacity={0.78 * pGlobe} />
        <DrawPath d={circD(0, 0, 168)} p={pGlobe} width={5} />
        <DrawPath d="M-166 0 Q0 24 166 0 M-144 -82 Q0 -62 144 -82 M-144 82 Q0 100 144 82 M0 -168 Q-72 0 0 168 M0 -168 Q72 0 0 168" p={pGlobe} color={LA.inkSoft} width={3} />
        {/* Dashed offline ring */}
        <g transform={`rotate(${f2(rot)})`}>
          <DrawPath d={circD(0, 0, 212)} p={drawProgress(f, 24, 24)} color={LA.accent} width={3.5} dash="14 14" />
        </g>
      </g>

      {/* Thought Cloud with crossed Wi-Fi and giant '?' */}
      <g transform={`translate(450 ${f2(620 + floatY)})`}>
        <path
          d="M-150 45 Q-190 45 -190 5 Q-190 -40 -145 -45 Q-130 -100 -65 -95 Q-15 -135 55 -105 Q125 -115 155 -60 Q205 -50 195 5 Q195 50 145 50 Z"
          fill={LA.paper}
          opacity={pCloud}
        />
        <DrawPath
          d="M-150 45 Q-190 45 -190 5 Q-190 -40 -145 -45 Q-130 -100 -65 -95 Q-15 -135 55 -105 Q125 -115 155 -60 Q205 -50 195 5 Q195 50 145 50 Z"
          p={pCloud}
          width={4.2}
        />
        <circle cx={-125} cy={88} r={16} fill={LA.paper} opacity={pCloud} />
        <DrawPath d={circD(-125, 88, 16)} p={pCloud} width={3.5} />
        <circle cx={-155} cy={126} r={10} fill={LA.paper} opacity={pCloud} />
        <DrawPath d={circD(-155, 126, 10)} p={pCloud} width={3} />
        <WifiArcs cx={-52} cy={-16} p={drawProgress(f, Math.round(len * 0.34), 18)} color={LA.inkSoft} crossed scale={0.78} />
        <g opacity={drawProgress(f, Math.round(len * 0.42), 14)}>
          <text x={82} y={14} textAnchor="middle" fontFamily={THAI_HAND_FAMILY} fontWeight={700} fontSize={106} fill={LA.accent}>
            ?
          </text>
          <DrawPath d={scribbleLoop(82, -24, 58, 66, 's1-q')} p={drawProgress(f, Math.round(len * 0.48), 16)} color={LA.ochre} width={3.5} />
        </g>
      </g>

      <InkCharacter x={w.x} ground={GROUND} scale={sc} dir={w.dir} phase={w.phase} go={w.go} t={t} pose="point" gesture={arrived * gP} shirt="#C8642A" skirt="#3F5873" variant="girl" />
    </g>
  );
};

// ============================================================================
// SCENE 2: Modern life connected via phone & computer
// New objects: Desk + Laptop + Smartphone + 5 Radial Icon Satellites
// ============================================================================
export const Scene2Present: React.FC<{ f: number; len: number; fps: number }> = ({ f, len, fps }) => {
  const t = f / fps;
  const pDesk = drawProgress(f, 4, 24);
  const pWave = drawProgress(f, 20, 20);
  const pulse = 0.85 + 0.15 * Math.sin(t * 4);

  const nodes = [
    { label: 'การเรียน', x: 220, y: 615, tx: 420, ty: 880, col: LA.ochre },
    { label: 'การทำงาน', x: 540, y: 540, tx: 540, ty: 840, col: LA.waterDeep },
    { label: 'การสื่อสาร', x: 860, y: 615, tx: 660, ty: 880, col: LA.sage },
    { label: 'ซื้อสินค้า', x: 215, y: 920, tx: 400, ty: 1020, col: LA.accent },
    { label: 'ค้นหาข้อมูล', x: 865, y: 920, tx: 680, ty: 1020, col: '#B5655B' },
  ];

  return (
    <g>
      {/* Room window + ground */}
      <rect x={125} y={500} width={150} height={150} fill={LA.water} opacity={0.25 * pDesk} />
      <DrawPath d={wobblyLine(CARD.x, CARD.x + CARD.w, GROUND, 's2-g', 5)} p={drawProgress(f, 0, 14)} width={4.5} />

      {/* Central Desk */}
      <g transform="translate(540 1200)">
        <rect x={-230} y={-20} width={460} height={26} rx={8} fill={LA.sand} opacity={pDesk} />
        <DrawPath d={rectD(-230, -20, 460, 26, 8)} p={pDesk} width={4.2} />
        <DrawPath d="M-195 6 L-195 160 M195 6 L195 160" p={pDesk} width={4.5} />

        {/* Open Laptop */}
        <rect x={-130} y={-195} width={220} height={150} rx={12} fill={LA.paper} opacity={pDesk} />
        <rect x={-114} y={-179} width={188} height={118} rx={6} fill={LA.water} opacity={0.75 * pDesk} />
        <DrawPath d={rectD(-130, -195, 220, 150, 12)} p={pDesk} width={4.2} />
        <DrawPath d={rectD(-114, -179, 188, 118, 6)} p={pDesk} color={LA.inkSoft} width={2.8} />
        {/* Laptop base */}
        <path d="M-140 -45 L100 -45 L125 -20 L-165 -20 Z" fill={LA.faint} opacity={0.45 * pDesk} />
        <DrawPath d="M-140 -45 L100 -45 L125 -20 L-165 -20 Z" p={pDesk} width={4} />
        {/* Animated screen lines */}
        <DrawPath d="M-92 -148 L35 -148 M-92 -120 L50 -120 M-92 -92 L10 -92" p={drawProgress(f, 16, 18)} color={LA.ink} width={4} />
        {Math.floor(t * 2.5) % 2 === 0 && pDesk > 0.8 ? <line x1={22} y1={-98} x2={22} y2={-82} stroke={LA.accent} strokeWidth={4} /> : null}

        {/* Smartphone on stand next to laptop */}
        <rect x={125} y={-135} width={74} height={115} rx={12} fill={LA.paper} opacity={pDesk} />
        <rect x={134} y={-120} width={56} height={82} rx={5} fill={LA.sand} opacity={0.85 * pDesk} />
        <DrawPath d={rectD(125, -135, 74, 115, 12)} p={drawProgress(f, 10, 20)} width={4} />
        <DrawPath d="M145 -96 L178 -96 M145 -76 L170 -76 M145 -56 L176 -56" p={drawProgress(f, 20, 16)} color={LA.accent} width={3.5} />
        <circle cx={162} cy={-28} r={4} fill={LA.ink} opacity={pDesk} />
      </g>

      {/* Pulsing Wi-Fi waves above laptop */}
      <g transform={`translate(540 945) scale(${f2(pulse)})`}>
        <WifiArcs cx={0} cy={0} p={pWave} color={LA.waterDeep} scale={0.95} />
      </g>

      {/* 5 Satellite Icons radiating with curved arrows */}
      {nodes.map((n, i) => {
        const at = Math.round(len * (0.12 + i * 0.1));
        const p = drawProgress(f, at, 18);
        const arr = arrowD(n.tx, n.ty, n.x, n.y + 68, i % 2 === 0 ? 0.18 : -0.18);
        const bob = Math.sin(t * 2.2 + i) * 5;
        return (
          <g key={n.label}>
            <DrawPath d={arr.body} p={drawProgress(f, at - 6, 14)} color={LA.inkSoft} width={3} dash="8 8" />
            <g transform={`translate(${n.x} ${f2(n.y + bob)})`}>
              <circle cx={0} cy={0} r={66} fill={n.col} opacity={0.28 * p} />
              <DrawPath d={circD(0, 0, 66)} p={p} color={LA.ink} width={3.8} />
              {/* Unique icon per satellite */}
              {i === 0 ? (
                /* Graduation cap */
                <g>
                  <path d="M-38 -4 L0 -24 L38 -4 L0 16 Z" fill={LA.ochre} opacity={0.75 * p} />
                  <DrawPath d="M-38 -4 L0 -24 L38 -4 L0 16 Z M-22 6 L-22 24 Q0 34 22 24 L22 6 M34 -2 L34 22" p={p} width={3.6} />
                </g>
              ) : i === 1 ? (
                /* Briefcase */
                <g>
                  <rect x={-32} y={-16} width={64} height={42} rx={6} fill={LA.water} opacity={0.8 * p} />
                  <DrawPath d={`${rectD(-32, -16, 64, 42, 6)} M-14 -16 L-14 -28 L14 -28 L14 -16 M-32 2 L32 2`} p={p} width={3.6} />
                </g>
              ) : i === 2 ? (
                /* Speech bubbles */
                <g>
                  <path d="M-34 -24 L18 -24 L18 10 L-8 10 L-22 24 L-22 10 L-34 10 Z" fill={LA.sage} opacity={0.65 * p} />
                  <DrawPath d="M-34 -24 L18 -24 L18 10 L-8 10 L-22 24 L-22 10 L-34 10 Z M-4 2 L34 2 L34 26 L22 26 L22 36 L10 26 L-4 26 Z" p={p} width={3.4} />
                </g>
              ) : i === 3 ? (
                /* Shopping bag */
                <g>
                  <path d="M-26 -10 L26 -10 L32 32 L-32 32 Z" fill={LA.accent} opacity={0.55 * p} />
                  <DrawPath d="M-26 -10 L26 -10 L32 32 L-32 32 Z M-14 -10 Q-14 -32 0 -32 Q14 -32 14 -10" p={p} width={3.6} />
                </g>
              ) : (
                /* Magnifying glass */
                <g>
                  <circle cx={-8} cy={-8} r={24} fill={LA.paper} opacity={p} />
                  <DrawPath d={`${circD(-8, -8, 24)} M10 10 L32 32 M-18 -10 L2 -10`} p={p} width={4} />
                </g>
              )}
            </g>
            <InkLabel x={n.x} y={n.y + 104} text={n.label} frame={f} at={at + 4} size={30} underline={false} />
          </g>
        );
      })}

      {/* Small sitting/standing figure beside the desk */}
      <InkCharacter x={220} ground={GROUND} scale={3.6} dir={1} phase={0} go={0} t={t} pose="point" gesture={drawProgress(f, 12, 16)} shirt={LA.waterDeep} variant="boy" />
    </g>
  );
};

// ============================================================================
// SCENE 3: What if the global internet suddenly stops working?
// New objects: Broadcast Tower + Satellite + Unplugged Cable & Warning Triangle
// ============================================================================
export const Scene3Blackout: React.FC<{ f: number; len: number; fps: number }> = ({ f, len, fps }) => {
  const t = f / fps;
  const pTower = drawProgress(f, 4, 24);
  const pCut = drawProgress(f, Math.round(len * 0.36), 18);
  const sway = Math.sin(t * 3.4) * 18 * Math.exp(-Math.max(0, t - 1.2) * 0.45);
  const gap = interpolate(pCut, [0, 1], [0, 68]);

  return (
    <g>
      {/* Hill + ground */}
      <DrawPath d={`M${CARD.x} ${GROUND} Q280 1240 540 ${GROUND} L${CARD.x + CARD.w} ${GROUND}`} p={drawProgress(f, 0, 16)} width={4.5} />

      {/* Tall Radio / Cell Broadcast Tower on the left */}
      <g transform="translate(260 1320)">
        <DrawPath
          d="M-65 0 L0 -460 L65 0 M-45 -130 L45 -130 M-32 -250 L32 -250 M-18 -360 L18 -360 M-45 -130 L32 -250 M45 -130 L-32 -250 M-32 -250 L18 -360 M32 -250 L-18 -360"
          p={pTower}
          width={4}
        />
        <circle cx={0} cy={-472} r={14} fill={LA.accent} opacity={pTower} />
        <DrawPath d={circD(0, -472, 14)} p={pTower} width={3.5} />
        {/* Broken signal arcs */}
        <DrawPath d="M-55 -500 Q-80 -470 -55 -440 M55 -500 Q80 -470 55 -440" p={drawProgress(f, 18, 16)} color={LA.inkSoft} width={3.5} dash="8 10" />
        <CrossMark x={0} y={-472} s={0.95} p={pCut} />
      </g>

      {/* Orbiting Satellite top-right */}
      <g transform={`translate(815 ${f2(590 + Math.sin(t * 2) * 8)}) rotate(-18)`}>
        <rect x={-95} y={-22} width={58} height={44} rx={4} fill={LA.water} opacity={0.75 * pTower} />
        <rect x={37} y={-22} width={58} height={44} rx={4} fill={LA.water} opacity={0.75 * pTower} />
        <rect x={-26} y={-28} width={52} height={56} rx={8} fill={LA.sand} opacity={pTower} />
        <DrawPath d={`${rectD(-95, -22, 58, 44, 4)} ${rectD(37, -22, 58, 44, 4)} ${rectD(-26, -28, 52, 56, 8)} M-37 0 L-26 0 M26 0 L37 0 M0 28 L0 48 Q-20 62 20 62`} p={pTower} width={3.5} />
      </g>

      {/* Unplugged / Snapped Power & Network Plug in center-left (clear of girl) */}
      <g transform="translate(535 900)">
        {/* Left plug pulling away */}
        <g transform={`translate(${f2(-gap)} 0)`}>
          <DrawPath d="M-155 0 Q-110 -22 -75 0" p={pTower} width={5} />
          <rect x={-75} y={-28} width={56} height={56} rx={10} fill={LA.accent} opacity={0.75 * pTower} />
          <DrawPath d={`${rectD(-75, -28, 56, 56, 10)} M-19 -12 L8 -12 M-19 12 L8 12`} p={pTower} width={4.2} />
        </g>
        {/* Right socket pulling away + swaying dangling cord */}
        <g transform={`translate(${f2(gap)} ${f2(sway * 0.4)})`}>
          <rect x={16} y={-32} width={60} height={64} rx={12} fill={LA.sand} opacity={pTower} />
          <DrawPath d={`${rectD(16, -32, 60, 64, 12)} M76 0 Q120 ${f2(20 + sway)} 155 ${f2(sway * 1.4)}`} p={pTower} width={4.5} />
        </g>
        {/* Spark / Warning Triangle */}
        <g transform="translate(0 -115)" opacity={pCut}>
          <path d="M0 -55 L56 42 L-56 42 Z" fill="#F3D27A" opacity={0.85 * pCut} />
          <DrawPath d="M0 -55 L56 42 L-56 42 Z" p={pCut} color={LA.accent} width={4.5} />
          <text x={0} y={24} textAnchor="middle" fontFamily={THAI_HAND_FAMILY} fontWeight={700} fontSize={54} fill={LA.ink}>
            !
          </text>
        </g>
      </g>

      <InkLabel x={505} y={1070} text="สัญญาณทั่วโลกดับลง" frame={f} at={Math.round(len * 0.42)} size={34} />

      {/* Girl looking surprised */}
      <InkCharacter x={855} ground={GROUND} scale={3.9} dir={-1} phase={0} go={0} t={t} pose="surprise" gesture={drawProgress(f, Math.round(len * 0.35), 14)} shirt="#C8642A" variant="girl" />
    </g>
  );
};

// ============================================================================
// SCENE 4: Immediate impacts (communication, online study, business)
// New objects: 3-Panel Sketch Grid (Disconnected Phones, Frozen Class Monitor, Closed Shop)
// ============================================================================
export const Scene4Impact: React.FC<{ f: number; len: number; fps: number }> = ({ f, len, fps }) => {
  const t = f / fps;
  const p1 = drawProgress(f, 4, 20);
  const p2 = drawProgress(f, Math.round(len * 0.24), 20);
  const p3 = drawProgress(f, Math.round(len * 0.42), 20);
  const signSwing = Math.sin(t * 2.6) * 5;

  return (
    <g>
      {/* Panel dividers */}
      <DrawPath d="M540 465 L540 1005 M95 1020 L985 1020" p={drawProgress(f, 0, 18)} color={LA.faint} width={3.5} dash="12 12" />

      {/* Panel 1 (Top-Left): Two phones failing to send messages */}
      <g transform="translate(300 735)">
        <rect x={-165} y={-85} width={80} height={140} rx={12} fill={LA.paper} opacity={p1} />
        <rect x={85} y={-85} width={80} height={140} rx={12} fill={LA.paper} opacity={p1} />
        <DrawPath d={`${rectD(-165, -85, 80, 140, 12)} ${rectD(85, -85, 80, 140, 12)}`} p={p1} width={4} />
        <DrawPath d="M-72 -15 L72 -15" p={p1} color={LA.accent} width={3.5} dash="8 10" />
        <CrossMark x={0} y={-15} s={0.7} p={drawProgress(f, 20, 12)} />
        <InkLabel x={0} y={135} text="สื่อสารติดขัด" frame={f} at={16} size={32} />
      </g>

      {/* Panel 2 (Top-Right): Frozen online class desktop monitor */}
      <g transform="translate(775 735)">
        <rect x={-125} y={-95} width={250} height={145} rx={12} fill={LA.water} opacity={0.45 * p2} />
        <DrawPath d={`${rectD(-125, -95, 250, 145, 12)} M-20 50 L-32 82 L32 82 L20 50`} p={p2} width={4} />
        {/* Loading error spinner inside monitor */}
        <DrawPath d={circD(0, -22, 34)} p={p2} color={LA.accent} width={4} dash="14 10" />
        <text x={0} y={-8} textAnchor="middle" fontFamily={THAI_HAND_FAMILY} fontWeight={700} fontSize={40} fill={LA.accent} opacity={p2}>
          !
        </text>
        <InkLabel x={0} y={135} text="เรียนออนไลน์สะดุด" frame={f} at={Math.round(len * 0.42)} size={32} />
      </g>

      {/* Panel 3 (Bottom wide): Shopfront with CLOSED swinging sign + Falling bar chart */}
      <g transform="translate(540 1275)">
        <DrawPath d={wobblyLine(-410, 410, 145, 's4-g', 5)} p={p3} width={4} />
        {/* Shopfront */}
        <g transform="translate(-170 0)">
          <rect x={-145} y={-155} width={290} height={300} rx={6} fill={LA.sand} opacity={0.45 * p3} />
          <path d="M-160 -155 L160 -155 L140 -105 L-140 -105 Z" fill={LA.accent} opacity={0.7 * p3} />
          <DrawPath d={`${rectD(-145, -155, 290, 300, 6)} M-160 -155 L160 -155 L140 -105 L-140 -105 Z`} p={p3} width={4} />
          {/* Swinging CLOSED sign */}
          <g transform={`translate(0 -40) rotate(${f2(signSwing)})`}>
            <DrawPath d="M0 -30 L-35 0 M0 -30 L35 0" p={p3} width={3} />
            <rect x={-72} y={0} width={144} height={64} rx={8} fill={LA.paper} opacity={p3} />
            <DrawPath d={rectD(-72, 0, 144, 64, 8)} p={p3} color={LA.accent} width={3.8} />
            <text x={0} y={44} textAnchor="middle" fontFamily={THAI_HAND_FAMILY} fontWeight={700} fontSize={34} fill={LA.accent} opacity={p3}>
              ปิดชั่วคราว
            </text>
          </g>
        </g>

        {/* Falling chart on right */}
        <g transform="translate(215 0)">
          <DrawPath d="M-135 -140 L-135 120 L145 120" p={p3} width={4} />
          {[
            { x: -95, h: 190, c: LA.sage },
            { x: -20, h: 130, c: LA.ochre },
            { x: 55, h: 55, c: LA.accent },
          ].map((b, k) => (
            <g key={k}>
              <rect x={b.x} y={120 - b.h * p3} width={48} height={b.h * p3} rx={4} fill={b.c} opacity={0.7 * p3} />
              <DrawPath d={rectD(b.x, 120 - b.h * p3, 48, Math.max(8, b.h * p3), 4)} p={p3} width={3.4} />
            </g>
          ))}
          <DrawPath d="M-85 -80 L85 35 L70 15 M85 35 L62 40" p={drawProgress(f, Math.round(len * 0.72), 16)} color={LA.accent} width={4.5} />
        </g>
        <InkLabel x={215} y={195} text="ธุรกิจได้รับผลกระทบ" frame={f} at={Math.round(len * 0.7)} size={32} />
      </g>
    </g>
  );
};

// ============================================================================
// SCENE 5: Returning to classic human connection (talking, books, letters, library)
// New objects: Two Figures Talking + Library Bookshelf + Fountain Pen & Envelope + Postbox
// ============================================================================
export const Scene5Classic: React.FC<{ f: number; len: number; fps: number }> = ({ f, len, fps }) => {
  const t = f / fps;
  const sc = 3.7;
  const wL = walkState(f, fps, 140, [{ to: 255, at: 2 }], sc);
  const wR = walkState(f, fps, 560, [{ to: 430, at: 4 }], sc);
  const pShelf = drawProgress(f, 8, 28);
  const pLetter = drawProgress(f, Math.round(len * 0.45), 24);
  const pTalk = drawProgress(f, Math.round(len * 0.28), 16);

  return (
    <g>
      <DrawPath d={wobblyLine(CARD.x, CARD.x + CARD.w, GROUND, 's5-g', 5)} p={drawProgress(f, 0, 14)} width={4.5} />

      {/* Tall Wooden Library Bookshelf on the right */}
      <g transform="translate(805 1360)">
        <rect x={-140} y={-580} width={280} height={580} rx={8} fill={LA.sand} opacity={0.45 * pShelf} />
        <DrawPath d={`${rectD(-140, -580, 280, 580, 8)} M-140 -400 L140 -400 M-140 -210 L140 -210`} p={pShelf} width={4.5} />
        {/* Colourful ink books */}
        {[
          { x: -118, y: -535, w: 34, h: 135, c: LA.accent },
          { x: -80, y: -520, w: 30, h: 120, c: LA.waterDeep },
          { x: -46, y: -545, w: 36, h: 145, c: LA.sage },
          { x: 20, y: -525, w: 34, h: 125, c: LA.ochre },
          { x: 60, y: -540, w: 38, h: 140, c: '#B5655B' },
          { x: -112, y: -355, w: 38, h: 145, c: LA.sage },
          { x: -68, y: -340, w: 32, h: 130, c: LA.accent },
          { x: 10, y: -360, w: 42, h: 150, c: LA.waterDeep },
          { x: 62, y: -335, w: 34, h: 125, c: LA.ochre },
        ].map((b, i) => (
          <g key={i}>
            <rect x={b.x} y={b.y} width={b.w} height={b.h} rx={3} fill={b.c} opacity={0.72 * pShelf} />
            <DrawPath d={rectD(b.x, b.y, b.w, b.h, 3)} p={pShelf} width={2.8} />
          </g>
        ))}
        {/* Open book on bottom shelf */}
        <path d="M-95 -65 Q-48 -90 0 -65 Q48 -90 95 -65 L95 -20 Q48 -40 0 -20 Q-48 -40 -95 -20 Z" fill={LA.paper} opacity={pShelf} />
        <DrawPath d="M-95 -65 Q-48 -90 0 -65 Q48 -90 95 -65 L95 -20 Q48 -40 0 -20 Q-48 -40 -95 -20 Z M0 -65 L0 -20" p={pShelf} width={3.4} />
        <InkLabel x={0} y={-626} text="ห้องสมุด & หนังสือ" frame={f} at={24} size={32} />
      </g>

      {/* Handwritten Envelope + Fountain Pen floating top-left */}
      <g transform={`translate(345 ${f2(620 + Math.sin(t * 2) * 6)}) rotate(-4)`}>
        <rect x={-125} y={-75} width={250} height={150} rx={10} fill={LA.paper} opacity={pLetter} />
        <path d="M-125 -75 L0 15 L125 -75 Z" fill={LA.sand} opacity={0.85 * pLetter} />
        <DrawPath d={`${rectD(-125, -75, 250, 150, 10)} M-125 -75 L0 15 L125 -75 M-125 75 L-42 6 M125 75 L42 6`} p={pLetter} width={3.8} />
        {/* Wax seal */}
        <circle cx={0} cy={16} r={20} fill={LA.accent} opacity={pLetter} />
        <DrawPath d={circD(0, 16, 20)} p={pLetter} width={3} />
        {/* Fountain pen beside envelope */}
        <g transform="translate(155 15) rotate(28)">
          <path d="M-12 -65 L12 -65 L12 45 L0 72 L-12 45 Z" fill={LA.ochre} opacity={0.8 * pLetter} />
          <DrawPath d="M-12 -65 L12 -65 L12 45 L0 72 L-12 45 Z M0 45 L0 72" p={pLetter} width={3.2} />
        </g>
        <InkLabel x={0} y={120} text="จดหมายเขียนด้วยมือ" frame={f} at={Math.round(len * 0.55)} size={32} />
      </g>

      {/* Two characters talking face-to-face */}
      <InkCharacter x={wL.x} ground={GROUND} scale={sc} dir={1} phase={wL.phase} go={wL.go} t={t} pose="point" gesture={pTalk} shirt={LA.sage} variant="girl" />
      <InkCharacter x={wR.x} ground={GROUND} scale={sc} dir={-1} phase={wR.phase} go={wR.go} t={t} pose="hold" gesture={pTalk} shirt={LA.waterDeep} variant="boy" />

      {/* Warm speech & heart between them */}
      <g transform="translate(342 930)" opacity={pTalk}>
        <DrawPath d="M-45 -18 Q-65 0 -45 18 M45 -18 Q65 0 45 18" p={pTalk} color={LA.accent} width={4} />
        <path d="M0 14 C-18 -2 -32 -20 -16 -32 C-6 -38 0 -26 0 -22 C0 -26 6 -38 16 -32 C32 -20 18 -2 0 14 Z" fill={LA.accent} opacity={0.78 * pTalk} />
        <DrawPath d="M0 14 C-18 -2 -32 -20 -16 -32 C-6 -38 0 -26 0 -22 C0 -26 6 -38 16 -32 C32 -20 18 -2 0 14 Z" p={pTalk} width={3} />
      </g>
    </g>
  );
};

// ============================================================================
// SCENE 6: Family time, outdoor park, reading, real-world experience
// New objects: Leafy Shade Tree + Picnic Blanket + Kite + Bicycle + Family
// ============================================================================
export const Scene6Family: React.FC<{ f: number; len: number; fps: number }> = ({ f, len, fps }) => {
  const t = f / fps;
  const pTree = drawProgress(f, 4, 28);
  const pKite = drawProgress(f, Math.round(len * 0.24), 22);
  const pBike = drawProgress(f, Math.round(len * 0.34), 22);
  const kiteX = 760 + Math.sin(t * 1.8) * 26;
  const kiteY = 620 + Math.cos(t * 2.3) * 18;
  const scP = 3.9;
  const scC = 2.85;
  const wP = walkState(f, fps, 140, [{ to: 300, at: 4 }], scP);
  const wC = walkState(f, fps, 240, [{ to: 410, at: 6 }], scC);

  return (
    <g>
      {/* Rolling park hills & sun */}
      <circle cx={190} cy={575} r={54} fill="#F3D27A" opacity={0.7 * pTree} />
      <DrawPath d={circD(190, 575, 54)} p={pTree} color={LA.inkSoft} width={3.5} />
      <DrawPath d={`M${CARD.x} 1230 Q300 1130 560 1220 Q800 1120 ${CARD.x + CARD.w} 1200`} p={pTree} color={LA.sage} width={4} />
      <DrawPath d={wobblyLine(CARD.x, CARD.x + CARD.w, GROUND, 's6-g', 5)} p={drawProgress(f, 0, 14)} width={4.5} />

      {/* Big Leafy Shade Tree on left-back */}
      <g transform="translate(220 1360)">
        <path d="M-24 0 L-16 -260 L18 -260 L28 0 Z" fill={LA.sand} opacity={0.8 * pTree} />
        <DrawPath d="M-24 0 L-16 -260 M18 -260 L28 0 M-10 -220 L-65 -280 M12 -210 L65 -270" p={pTree} width={4.5} />
        <path d="M-130 -290 Q-175 -375 -95 -430 Q-55 -515 45 -485 Q145 -490 155 -390 Q195 -315 110 -265 Q0 -235 -130 -290 Z" fill={LA.sage} opacity={0.72 * pTree} />
        <DrawPath d="M-130 -290 Q-175 -375 -95 -430 Q-55 -515 45 -485 Q145 -490 155 -390 Q195 -315 110 -265 Q0 -235 -130 -290 Z" p={pTree} width={4} />
      </g>

      {/* Picnic Blanket + Basket + Open Storybook */}
      <g transform="translate(650 1375)">
        <path d="M-135 0 L-85 -68 L135 -68 L95 0 Z" fill={LA.sand} opacity={0.9 * pTree} />
        <DrawPath d="M-135 0 L-85 -68 L135 -68 L95 0 Z M-110 -34 L115 -34 M-25 -68 L-45 0 M55 -68 L35 0" p={pTree} color={LA.accent} width={3} />
        {/* Open storybook */}
        <path d="M-25 -42 Q0 -54 25 -42 Q50 -54 75 -42 L75 -16 Q50 -26 25 -16 Q0 -26 -25 -16 Z" fill={LA.paper} opacity={pTree} />
        <DrawPath d="M-25 -42 Q0 -54 25 -42 Q50 -54 75 -42 L75 -16 Q50 -26 25 -16 Q0 -26 -25 -16 Z" p={pTree} width={3} />
      </g>

      {/* Parked Bicycle on right */}
      <g transform="translate(865 1300)">
        <DrawPath d={circD(-62, 16, 44)} p={pBike} width={4} />
        <DrawPath d={circD(62, 16, 44)} p={pBike} width={4} />
        <DrawPath d="M-62 16 L-10 -38 L46 -38 L62 16 M-10 -38 L6 16 L-62 16 M46 -38 L38 -62 L58 -62 M-18 -46 L2 -46" p={pBike} color={LA.waterDeep} width={4} />
      </g>

      {/* Flying Kite + curved ink string to child's hand */}
      <g>
        <DrawPath d={`M${f2(wC.x + 28)} 1190 Q${f2((wC.x + kiteX) / 2 - 40)} 960 ${f2(kiteX)} ${f2(kiteY + 62)}`} p={pKite} color={LA.inkSoft} width={3} />
        <g transform={`translate(${f2(kiteX)} ${f2(kiteY)}) rotate(${f2(12 + Math.sin(t * 2) * 5)})`}>
          <path d="M0 -65 L50 0 L0 65 L-50 0 Z" fill={LA.ochre} opacity={0.85 * pKite} />
          <DrawPath d="M0 -65 L50 0 L0 65 L-50 0 Z M0 -65 L0 65 M-50 0 L50 0" p={pKite} width={3.8} />
          <DrawPath d="M0 65 Q-18 100 10 130 Q26 155 0 185" p={pKite} color={LA.accent} width={3.5} />
        </g>
        <InkLabel x={755} y={535} text="กิจกรรมกลางแจ้ง" frame={f} at={Math.round(len * 0.36)} size={32} />
      </g>

      {/* Parent & Child walking together */}
      <InkCharacter x={wP.x} ground={GROUND} scale={scP} dir={1} phase={wP.phase} go={wP.go} t={t} pose="point" gesture={1} shirt={LA.waterDeep} variant="adult" />
      <InkCharacter x={wC.x} ground={GROUND} scale={scC} dir={1} phase={wC.phase} go={wC.go} t={t} pose="hold" gesture={1} shirt={LA.accent} variant="girl" />
    </g>
  );
};

// ============================================================================
// SCENE 7: Balance between benefits and limits of technology
// New objects: Oscillating Ink Balance Scale (Tech Pan vs Real Life Pan) + Compass
// ============================================================================
export const Scene7Balance: React.FC<{ f: number; len: number; fps: number }> = ({ f, len, fps }) => {
  const t = f / fps;
  const pScale = drawProgress(f, 4, 28);
  const pItems = drawProgress(f, 22, 24);
  const tilt = Math.sin(t * 2.2) * Math.exp(-Math.max(0, t - 0.5) * 0.65) * 11;
  const rad = (tilt * Math.PI) / 180;
  const arm = 250;
  const lx = -arm * Math.cos(rad), ly = -arm * Math.sin(rad);
  const rx = arm * Math.cos(rad), ry = arm * Math.sin(rad);

  return (
    <g>
      <DrawPath d={wobblyLine(CARD.x, CARD.x + CARD.w, GROUND, 's7-g', 5)} p={drawProgress(f, 0, 14)} width={4.5} />

      {/* Pros / Cons tags at top */}
      <g opacity={drawProgress(f, 16, 16)}>
        <CheckMark x={255} y={555} s={0.75} p={drawProgress(f, 18, 14)} />
        <InkLabel x={345} y={565} text="ประโยชน์" frame={f} at={18} size={36} anchor="start" underline={false} color="#3C8A57" />
        <CrossMark x={645} y={555} s={0.65} p={drawProgress(f, 26, 14)} />
        <InkLabel x={715} y={565} text="ข้อจำกัด" frame={f} at={26} size={36} anchor="start" underline={false} color="#B5452F" />
      </g>

      {/* Balance Scale Center */}
      <g transform="translate(540 1355)">
        <path d="M-135 0 L135 0 L105 -42 L-105 -42 Z" fill={LA.sand} opacity={0.85 * pScale} />
        <DrawPath d="M-135 0 L135 0 L105 -42 L-105 -42 Z M0 -42 L0 -560" p={pScale} width={5} />
        <circle cx={0} cy={-560} r={18} fill={LA.ochre} opacity={pScale} />
        <DrawPath d={circD(0, -560, 18)} p={pScale} width={4} />

        {/* Tilting beam */}
        <g transform="translate(0 -560)">
          <DrawPath d={`M${f2(lx)} ${f2(ly)} L${f2(rx)} ${f2(ry)}`} p={pScale} width={6} />

          {/* Left Pan: Technology (Smartphone + Gear) */}
          <g transform={`translate(${f2(lx)} ${f2(ly)})`}>
            <DrawPath d="M0 0 L-75 180 M0 0 L75 180" p={pScale} color={LA.inkSoft} width={3} />
            <path d="M-95 180 Q0 235 95 180 Z" fill={LA.water} opacity={0.8 * pScale} />
            <DrawPath d="M-95 180 Q0 235 95 180 Z" p={pScale} width={4} />
            {/* Phone + Gear */}
            <rect x={-48} y={76} width={52} height={95} rx={8} fill={LA.paper} opacity={pItems} />
            <DrawPath d={`${rectD(-48, 76, 52, 95, 8)} M-34 98 L-10 98 M-34 118 L-16 118`} p={pItems} color={LA.waterDeep} width={3.4} />
            <circle cx={38} cy={135} r={26} fill={LA.faint} opacity={0.6 * pItems} />
            <DrawPath d={circD(38, 135, 26)} p={pItems} width={3.4} />
          </g>

          {/* Right Pan: Real Life (Sprouting Plant + Book + Heart) */}
          <g transform={`translate(${f2(rx)} ${f2(ry)})`}>
            <DrawPath d="M0 0 L-75 180 M0 0 L75 180" p={pScale} color={LA.inkSoft} width={3} />
            <path d="M-95 180 Q0 235 95 180 Z" fill={LA.sand} opacity={0.85 * pScale} />
            <DrawPath d="M-95 180 Q0 235 95 180 Z" p={pScale} width={4} />
            {/* Sprout + Book */}
            <DrawPath d="M-20 176 L-20 96" p={pItems} color="#3C8A57" width={4} />
            <path d="M-20 120 Q-62 96 -52 70 Q-22 78 -20 120 Z" fill={LA.sage} opacity={0.85 * pItems} />
            <path d="M-20 104 Q24 78 16 52 Q-14 62 -20 104 Z" fill={LA.sage} opacity={0.85 * pItems} />
            <DrawPath d="M-20 120 Q-62 96 -52 70 Q-22 78 -20 120 Z M-20 104 Q24 78 16 52 Q-14 62 -20 104 Z" p={pItems} width={3} />
            <path d="M20 132 C8 118 -2 104 10 94 C18 89 20 99 20 102 C20 99 22 89 30 94 C42 104 32 118 20 132 Z" fill={LA.accent} opacity={0.82 * pItems} />
            <DrawPath d="M20 132 C8 118 -2 104 10 94 C18 89 20 99 20 102 C20 99 22 89 30 94 C42 104 32 118 20 132 Z" p={pItems} width={3} />
          </g>
        </g>
      </g>

      <InkLabel x={290} y={1185} text="เทคโนโลยี" frame={f} at={Math.round(len * 0.26)} size={34} />
      <InkLabel x={790} y={1185} text="ชีวิตจริง" frame={f} at={Math.round(len * 0.34)} size={34} />
    </g>
  );
};

// ============================================================================
// SCENE 8: Tech is a tool; Knowledge, Thought & Relationships matter + Closing Credit
// New objects: Gear Tool + Glowing Lightbulb + Open Book + Heart Circle + Waving Girl + Closing Plate
// ============================================================================
export const Scene8Closing: React.FC<{ f: number; len: number; fps: number; speechEndLocalFrame: number }> = ({
  f,
  len,
  fps,
  speechEndLocalFrame,
}) => {
  const t = f / fps;
  const pCore = drawProgress(f, 4, 24);
  const pValues = drawProgress(f, Math.round(len * 0.18), 22);
  const creditStart = Math.max(speechEndLocalFrame - 10, Math.round(len * 0.72));
  const creditP = clamp((f - creditStart) / 18, 0, 1);
  const mainAlpha = 1 - creditP;

  return (
    <g>
      {/* Main Scene 8 illustration (fades gracefully into closing credit card) */}
      <g opacity={mainAlpha}>
        <DrawPath d={wobblyLine(CARD.x, CARD.x + CARD.w, GROUND, 's8-g', 5)} p={drawProgress(f, 0, 14)} width={4.5} />

        {/* Central Tool-to-Human-Values Constellation */}
        {/* Bottom: Wrench / Gear = "เครื่องมือ" */}
        <g transform="translate(540 1185)">
          <circle cx={0} cy={0} r={54} fill={LA.faint} opacity={0.45 * pCore} />
          <DrawPath d={`${circD(0, 0, 54)} ${circD(0, 0, 22)}`} p={pCore} width={4} />
          <InkLabel x={0} y={96} text="เทคโนโลยี = เครื่องมือ" frame={f} at={18} size={32} />
        </g>

        {/* Three glowing human pillars above */}
        {/* Left: Open Book (ความรู้) */}
        <g transform="translate(275 760)">
          <circle cx={0} cy={0} r={88} fill={LA.water} opacity={0.35 * pValues} />
          <DrawPath d={circD(0, 0, 88)} p={pValues} width={3.6} />
          <path d="M-46 -22 Q-23 -36 0 -22 Q23 -36 46 -22 L46 22 Q23 10 0 22 Q-23 10 -46 22 Z" fill={LA.paper} opacity={pValues} />
          <DrawPath d="M-46 -22 Q-23 -36 0 -22 Q23 -36 46 -22 L46 22 Q23 10 0 22 Q-23 10 -46 22 Z M0 -22 L0 22" p={pValues} width={3.4} />
          <InkLabel x={0} y={132} text="ความรู้" frame={f} at={Math.round(len * 0.22)} size={34} />
        </g>

        {/* Top-Center: Glowing Lightbulb (ความคิด) */}
        <g transform="translate(540 620)">
          <circle cx={0} cy={0} r={92} fill="#F3D27A" opacity={0.42 * pValues} />
          <DrawPath d={circD(0, 0, 92)} p={pValues} width={3.6} />
          <path d="M-26 -8 A32 32 0 1 1 26 -8 Q22 14 14 26 L-14 26 Q-22 14 -26 -8 Z" fill="#F3D27A" opacity={0.9 * pValues} />
          <DrawPath d="M-26 -8 A32 32 0 1 1 26 -8 Q22 14 14 26 L-14 26 Q-22 14 -26 -8 Z M-12 36 L12 36 M-8 46 L8 46" p={pValues} width={3.5} />
          <InkLabel x={0} y={136} text="ความคิด" frame={f} at={Math.round(len * 0.28)} size={34} />
        </g>

        {/* Right: Interlocked Hands / Heart (ความสัมพันธ์) */}
        <g transform="translate(805 760)">
          <circle cx={0} cy={0} r={88} fill={LA.sand} opacity={0.65 * pValues} />
          <DrawPath d={circD(0, 0, 88)} p={pValues} width={3.6} />
          <path d="M0 32 C-34 2 -52 -24 -26 -42 C-10 -52 0 -32 0 -24 C0 -32 10 -52 26 -42 C52 -24 34 2 0 32 Z" fill={LA.accent} opacity={0.78 * pValues} />
          <DrawPath d="M0 32 C-34 2 -52 -24 -26 -42 C-10 -52 0 -32 0 -24 C0 -32 10 -52 26 -42 C52 -24 34 2 0 32 Z" p={pValues} width={3.4} />
          <InkLabel x={0} y={132} text="ความสัมพันธ์" frame={f} at={Math.round(len * 0.34)} size={34} />
        </g>

        {/* Waving girl at bottom left */}
        <InkCharacter x={200} ground={GROUND} scale={4.0} dir={1} phase={0} go={0} t={t} pose="wave" gesture={1} shirt="#C8642A" variant="girl" />
      </g>

      {/* Closing Author Credit Card (during holdEndSec) */}
      {creditP > 0.01 ? (
        <g opacity={creditP}>
          <DrawPath d="M120 510 L120 480 L185 480 M960 510 L960 480 L895 480 M120 1430 L120 1460 L185 1460 M960 1430 L960 1460 L895 1460" p={creditP} color={LA.accent} width={4.5} />

          {/* Thank you header */}
          <text x={540} y={620} textAnchor="middle" fontFamily={THAI_HAND_FAMILY} fontWeight={700} fontSize={54} fill={LA.ink}>
            ขอบคุณทุกคนที่รับชมค่ะ
          </text>
          <DrawPath d={wobblyLine(250, 830, 648, 'close-ul', 5)} p={drawProgress(f, creditStart + 6, 16)} color={LA.accent} width={4.5} />

          {/* Author credit box */}
          <rect x={185} y={700} width={710} height={176} rx={26} fill={LA.sand} opacity={0.82 * creditP} />
          <DrawPath d={rectD(185, 700, 710, 176, 26)} p={drawProgress(f, creditStart + 4, 18)} width={4} />
          <text x={540} y={766} textAnchor="middle" fontFamily={THAI_HAND_FAMILY} fontWeight={700} fontSize={34} fill={LA.inkSoft}>
            ผลงานนี้เป็นของ
          </text>
          <text x={540} y={836} textAnchor="middle" fontFamily={THAI_HAND_FAMILY} fontWeight={700} fontSize={48} fill={LA.accent}>
            เด็กหญิง อาอิช มะกะทุง
          </text>

          {/* Girl waving goodbye on ground */}
          <DrawPath d={wobblyLine(CARD.x + 40, CARD.x + CARD.w - 40, GROUND, 'close-g', 4)} p={creditP} width={4} />
          <InkCharacter x={540} ground={GROUND} scale={3.5} dir={1} phase={0} go={0} t={t} pose="wave" gesture={1} shirt="#C8642A" variant="girl" />
          {/* Floating doodle stars */}
          <DrawPath d="M270 1120 l10 -20 l10 20 l20 10 l-20 10 l-10 20 l-10 -20 l-20 -10 Z" p={drawProgress(f, creditStart + 10, 14)} color={LA.ochre} width={3} fill={LA.ochre} opacity={0.8} />
          <DrawPath d="M800 1090 l10 -20 l10 20 l20 10 l-20 10 l-10 20 l-10 -20 l-20 -10 Z" p={drawProgress(f, creditStart + 14, 14)} color={LA.sage} width={3} fill={LA.sage} opacity={0.8} />
        </g>
      ) : null}
    </g>
  );
};
