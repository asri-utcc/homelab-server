import React from 'react';
import { P } from './palette';

/**
 * look-49 "Everyman" — the single recurring flat character of the parable.
 * Rounded-geometric front/3-4 view: hair cap + full beard + ear, NO eyes / mouth / nose (faceless by
 * house rule — never draw a face). White thobe with a right-side shade, grey trousers, brown shoes.
 * Origin = point between the feet; height ≈ 590 px at s=1.
 *
 * Arms are 2-segment strokes: angles in degrees, 0 = straight down, + = swing outward (away from body),
 * elbow bend added on the forearm. Use `hold` to render something in front of both hands (boxes, a lamp…).
 */
export interface ArmPose {
  sh: number; // shoulder angle
  el: number; // extra forearm bend
}
export interface EverymanProps {
  x: number;
  y: number;
  s?: number;
  frame?: number;
  left?: ArmPose; // screen-left arm
  right?: ArmPose; // screen-right arm
  headTilt?: number; // deg, + = looks down/right
  headDrop?: number; // px, sink the head (burdened)
  lookUp?: number; // 0..1 chin up
  breathe?: boolean;
  outfit?: { thobe?: string; shade?: string; cap?: boolean };
  hold?: React.ReactNode;
  shadow?: boolean;
  flip?: boolean;
}

const UPPER = 118;
const FORE = 108;

function arm(sx: number, sy: number, pose: ArmPose, side: -1 | 1) {
  const a = ((pose.sh * side) * Math.PI) / 180;
  const ex = sx + Math.sin(a) * UPPER;
  const ey = sy + Math.cos(a) * UPPER;
  const b = (((pose.sh + pose.el) * side) * Math.PI) / 180;
  const hx = ex + Math.sin(b) * FORE;
  const hy = ey + Math.cos(b) * FORE;
  return { ex, ey, hx, hy };
}

export const Everyman: React.FC<EverymanProps> = ({
  x,
  y,
  s = 1,
  frame = 0,
  left = { sh: 8, el: 4 },
  right = { sh: 8, el: 4 },
  headTilt = 0,
  headDrop = 0,
  lookUp = 0,
  breathe = true,
  outfit,
  hold,
  shadow = true,
  flip = false,
}) => {
  const th = outfit?.thobe ?? P.thobe;
  const ts = outfit?.shade ?? P.thobeShade;
  const br = breathe ? Math.sin(frame / 22) * 2.2 : 0;
  const L = arm(-60, -452 + br, left, -1);
  const R = arm(60, -452 + br, right, 1);
  const sleeve = (A: ReturnType<typeof arm>, sx: number, key: string, back = false) => (
    <g key={key}>
      <path
        d={`M ${sx} ${-452 + br} L ${A.ex} ${A.ey} L ${A.hx} ${A.hy}`}
        stroke={back ? ts : th}
        strokeWidth={30}
        strokeLinecap="round"
        strokeLinejoin="round"
        fill="none"
      />
      <circle cx={A.hx} cy={A.hy + 4} r={14} fill={P.skin} />
    </g>
  );
  return (
    <g transform={`translate(${x} ${y}) scale(${flip ? -s : s} ${s})`}>
      {shadow ? <ellipse cx={0} cy={2} rx={95} ry={13} fill="#3a2a1c" opacity={0.22} /> : null}
      {/* shoes + legs */}
      <rect x={-46} y={-14} width={42} height={16} rx={8} fill={P.shoe} />
      <rect x={6} y={-14} width={42} height={16} rx={8} fill={P.shoe} />
      <rect x={-38} y={-232} width={30} height={222} fill={P.pants} />
      <rect x={8} y={-232} width={30} height={222} fill={P.pantsShade} />
      {/* thobe */}
      <g transform={`translate(0 ${br * 0.5})`}>
        <polygon points="-66,-470 66,-470 80,-205 -80,-205" fill={th} />
        <polygon points="26,-470 66,-470 80,-205 34,-205" fill={ts} />
        <rect x={-3} y={-466} width={6} height={86} fill={ts} />
        <circle cx={0} cy={-442} r={3.5} fill={P.thobeShade} />
        <circle cx={0} cy={-418} r={3.5} fill={P.thobeShade} />
        <rect x={-54} y={-360} width={30} height={34} rx={4} fill={ts} opacity={0.7} />
      </g>
      {sleeve(L, -60, 'L')}
      {sleeve(R, 60, 'R', true)}
      {hold}
      {/* neck + head */}
      <rect x={-15} y={-505 + br} width={30} height={42} fill={P.skinShade} />
      <g transform={`translate(0 ${headDrop + br}) rotate(${headTilt} 0 -500) translate(0 ${-lookUp * 8})`}>
        <ellipse cx={-40} cy={-548} rx={9} ry={14} fill={P.skinShade} />
        <ellipse cx={0} cy={-552} rx={42} ry={52} fill={P.skin} />
        <path d="M 16 -600 Q 40 -560 38 -520 L 42 -520 Q 46 -572 18 -602 Z" fill={P.skinShade} opacity={0.55} />
        {/* hair cap */}
        <path d="M -44 -548 Q -50 -612 0 -612 Q 46 -614 44 -566 Q 30 -590 -4 -588 Q -30 -586 -34 -548 Z" fill={P.hair} />
        {outfit?.cap ? <path d="M -43 -574 Q -40 -620 0 -620 Q 42 -620 44 -574 Z" fill={P.thobe} /> : null}
        {/* beard (lifts slightly when looking up) */}
        <path
          d={`M -40 -548 Q -40 ${-500 + lookUp * 6} -4 ${-492 + lookUp * 4} Q 36 ${-496 + lookUp * 6} 42 -548 Q 30 -532 0 -530 Q -28 -532 -40 -548 Z`}
          fill={P.hair}
        />
      </g>
    </g>
  );
};

/** Stack of flat cardboard boxes (burden prop). Origin = bottom-centre. */
export const BoxStack: React.FC<{ x: number; y: number; n: number; drop?: number[] }> = ({ x, y, n, drop = [] }) => (
  <g transform={`translate(${x} ${y})`}>
    {Array.from({ length: n }).map((_, i) => {
      const w = 140 - i * 8;
      const yy = -(i + 1) * 72 - (drop[i] ?? 0);
      const xo = (i % 2 ? 8 : -6) * (i > 0 ? 1 : 0);
      return (
        <g key={i} transform={`translate(${xo} ${yy})`}>
          <rect x={-w / 2} y={0} width={w} height={70} fill="#B9874F" />
          <rect x={w / 2 - w * 0.25} y={0} width={w * 0.25} height={70} fill="#9C6F3E" />
          <rect x={-w / 2} y={0} width={w} height={12} fill="#A87A45" />
          <rect x={-10} y={0} width={20} height={30} fill="#D8C29A" opacity={0.8} />
        </g>
      );
    })}
  </g>
);
