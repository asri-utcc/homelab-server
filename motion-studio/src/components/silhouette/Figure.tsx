import React from 'react';
import type { BodySpec, Limb, Pose, V2 } from './rig';

export type Outfit = 'plain' | 'kopiah' | 'jubah' | 'hijab';

export const SIL_PALETTE = {
  body: '#1d130f',
  far: '#3d2b23',
  rim: '#F7DFBA',
  kopiah: '#EFE6D4',
  kopiahShade: '#CDBFA6',
};

export interface FigureProps {
  pose: Pose;
  spec: BodySpec;
  /** world ground y where the feet stand */
  groundY: number;
  scale?: number;
  outfit?: Outfit;
  /** kopiah on top of the jubah etc. */
  cap?: boolean;
  backpack?: string;
  opacity?: number;
  /** rendered in LOCAL coords next to the near hand (object being carried) */
  holding?: (hand: V2, pose: Pose) => React.ReactNode;
  /** light direction in world space (rim is offset toward the light) */
  light?: V2;
  rimOpacity?: number;
  shadow?: boolean;
}

const f2 = (n: number) => n.toFixed(2);
const limbPath = (l: Limb) =>
  `M ${f2(l.root[0])} ${f2(l.root[1])} L ${f2(l.mid[0])} ${f2(l.mid[1])} L ${f2(l.end[0])} ${f2(l.end[1])}`;

/** A stroked limb with a rim-light pass underneath (rim is a wider stroke nudged toward the light) */
const RimStroke: React.FC<{
  d: string;
  w: number;
  color: string;
  rim: string;
  rimW: number;
  off: V2;
  rimOpacity: number;
}> = ({ d, w, color, rim, rimW, off, rimOpacity }) => (
  <>
    <path
      d={d}
      transform={`translate(${f2(off[0])} ${f2(off[1])})`}
      fill="none"
      stroke={rim}
      strokeOpacity={rimOpacity}
      strokeWidth={w + rimW * 2}
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <path d={d} fill="none" stroke={color} strokeWidth={w} strokeLinecap="round" strokeLinejoin="round" />
  </>
);

/** sample a polyline root→mid→end */
function sampleLimb(l: Limb, n = 8): V2[] {
  const out: V2[] = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const seg = t < 0.5 ? [l.root, l.mid, t * 2] : [l.mid, l.end, (t - 0.5) * 2];
    const a = seg[0] as V2;
    const b = seg[1] as V2;
    const k = seg[2] as number;
    out.push([a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k]);
  }
  return out;
}

function robePath(pose: Pose, spec: BodySpec, hemY: number, flare: number): string {
  const lean = (pose.lean * Math.PI) / 180;
  const ux = Math.sin(lean);
  const uy = -Math.cos(lean);
  // perpendicular (toward +x when upright)
  const px = -uy;
  const py = ux;
  const hw = spec.torsoW / 2 + 4;
  const sh = pose.shoulder;
  const hip = pose.hip;
  const sB: V2 = [sh[0] - px * hw + ux * -6, sh[1] - py * hw + uy * -6];
  const sF: V2 = [sh[0] + px * hw + ux * -6, sh[1] + py * hw + uy * -6];
  const hB: V2 = [hip[0] - px * (hw + 3), hip[1] - py * (hw + 3)];
  const hF: V2 = [hip[0] + px * (hw + 3), hip[1] + py * (hw + 3)];
  // hem never sinks below mid-shin, so it lifts naturally when the body bends
  const shinY = Math.max(
    ...pose.legs.map((l) => l.mid[1] + (l.end[1] - l.mid[1]) * 0.55),
  );
  const y = Math.min(hemY, Math.max(shinY, hemY - 400), -4);
  let minX = Math.min(hB[0], hF[0]);
  let maxX = Math.max(hB[0], hF[0]);
  for (const leg of pose.legs) {
    for (const p of sampleLimb(leg, 10)) {
      if (p[1] <= y + 1) {
        minX = Math.min(minX, p[0]);
        maxX = Math.max(maxX, p[0]);
      }
    }
  }
  const back = minX - flare;
  const front = maxX + flare;
  const midY = (hip[1] + y) / 2;
  return [
    `M ${f2(sB[0])} ${f2(sB[1])}`,
    `L ${f2(sF[0])} ${f2(sF[1])}`,
    `Q ${f2(hF[0] + 2)} ${f2(midY - 30)} ${f2(front)} ${f2(y)}`,
    `Q ${f2((front + back) / 2)} ${f2(y + 5)} ${f2(back)} ${f2(y)}`,
    `Q ${f2(hB[0] - 2)} ${f2(midY - 30)} ${f2(sB[0])} ${f2(sB[1])}`,
    'Z',
  ].join(' ');
}

export const Figure: React.FC<FigureProps> = ({
  pose,
  spec,
  groundY,
  scale = 1,
  outfit = 'plain',
  cap,
  backpack,
  opacity = 1,
  holding,
  light = [-1, -0.75],
  rimOpacity = 0.92,
  shadow = true,
}) => {
  const P = SIL_PALETTE;
  const rimW = 2.4;
  // rim offset in LOCAL space: the group is mirrored by `facing`, so flip x to keep the world direction
  const ln = Math.hypot(light[0], light[1]) || 1;
  const off: V2 = [((light[0] / ln) * 1.9) * pose.facing, (light[1] / ln) * 1.9];
  const [legN, legF] = pose.legs;
  const [armN, armF] = pose.arms;
  const footD = (l: (typeof pose.legs)[0]) => {
    const a = (l.angle * Math.PI) / 180;
    const c = Math.cos(a);
    const s = Math.sin(a);
    const fl = spec.footLen;
    // capsule along the sole, lifted by half its thickness along the foot's "up" vector (sin a, −cos a)
    const up = spec.legW * 0.31;
    const p0: V2 = [l.heel[0] + 4 * c + up * s, l.heel[1] + 4 * s - up * c];
    const p1: V2 = [l.heel[0] + (fl - 3) * c + up * s, l.heel[1] + (fl - 3) * s - up * c];
    return `M ${f2(p0[0])} ${f2(p0[1])} L ${f2(p1[0])} ${f2(p1[1])}`;
  };
  const footW = spec.legW * 0.62;
  const legPath = (l: (typeof pose.legs)[0]) => limbPath(l);
  const torsoD = `M ${f2(pose.hip[0])} ${f2(pose.hip[1])} L ${f2(pose.shoulder[0])} ${f2(pose.shoulder[1] + spec.torsoW * 0.22)}`;
  const isRobe = outfit === 'jubah' || outfit === 'hijab';
  const robeD = isRobe
    ? robePath(
        pose,
        spec,
        outfit === 'hijab' ? -spec.ankleH - 6 : pose.hip[1] + spec.legLen * 0.8,
        outfit === 'hijab' ? 9 : 7,
      )
    : '';
  const hipY = -pose.hip[1];
  const shadowK = Math.max(0.55, Math.min(1, hipY / (spec.legLen * 0.98 + spec.ankleH)));
  const rr = spec.headR;
  const hx = pose.head[0];
  const hy = pose.head[1];

  return (
    <g
      transform={`translate(${f2(pose.x)} ${f2(groundY)}) scale(${f2(pose.facing * scale)} ${f2(scale)})`}
      opacity={opacity}
    >
      {shadow ? (
        <ellipse
          cx={0}
          cy={1}
          rx={spec.legLen * 0.36 * shadowK + Math.abs(legN.heel[0] - legF.heel[0]) * 0.35}
          ry={spec.legLen * 0.05}
          fill="url(#silShadow)"
          opacity={0.9 * shadowK}
        />
      ) : null}

      {/* far arm + far leg (darker = depth) */}
      <RimStroke d={limbPath(armF)} w={spec.armW} color={P.far} rim={P.rim} rimW={rimW} off={off} rimOpacity={rimOpacity * 0.55} />
      <RimStroke d={legPath(legF)} w={spec.legW} color={P.far} rim={P.rim} rimW={rimW} off={off} rimOpacity={rimOpacity * 0.55} />
      <RimStroke d={footD(legF)} w={footW} color={P.far} rim={P.rim} rimW={rimW} off={off} rimOpacity={rimOpacity * 0.55} />

      {backpack ? (
        <g transform={`rotate(${f2(pose.lean)} ${f2(pose.shoulder[0])} ${f2(pose.shoulder[1])})`}>
          <rect
            x={pose.shoulder[0] - spec.torsoW / 2 - spec.torsoW * 0.62}
            y={pose.shoulder[1] + 4}
            width={spec.torsoW * 0.9}
            height={spec.torsoLen * 0.62}
            rx={spec.torsoW * 0.28}
            fill={backpack}
            stroke={P.rim}
            strokeOpacity={0.5}
            strokeWidth={1.6}
          />
          <rect
            x={pose.shoulder[0] - spec.torsoW / 2 - spec.torsoW * 0.5}
            y={pose.shoulder[1] + spec.torsoLen * 0.34}
            width={spec.torsoW * 0.66}
            height={spec.torsoLen * 0.18}
            rx={4}
            fill="rgba(0,0,0,0.22)"
          />
        </g>
      ) : null}

      {/* near leg */}
      <RimStroke d={legPath(legN)} w={spec.legW} color={P.body} rim={P.rim} rimW={rimW} off={off} rimOpacity={rimOpacity} />
      <RimStroke d={footD(legN)} w={footW} color={P.body} rim={P.rim} rimW={rimW} off={off} rimOpacity={rimOpacity} />

      {/* torso / robe */}
      {isRobe ? (
        <>
          <path d={robeD} transform={`translate(${f2(off[0])} ${f2(off[1])})`} fill="none" stroke={P.rim} strokeOpacity={rimOpacity} strokeWidth={rimW * 2} strokeLinejoin="round" />
          <path d={robeD} fill={P.body} />
        </>
      ) : (
        <RimStroke d={torsoD} w={spec.torsoW} color={P.body} rim={P.rim} rimW={rimW} off={off} rimOpacity={rimOpacity} />
      )}

      {/* head */}
      {outfit === 'hijab' ? (
        <>
          <path
            d={`M ${f2(hx - rr * 0.78)} ${f2(hy + rr * 0.35)} Q ${f2(hx - rr * 1.25)} ${f2(hy + rr * 1.6)} ${f2(pose.shoulder[0] - spec.torsoW / 2 - 12)} ${f2(pose.shoulder[1] + 46)} L ${f2(pose.shoulder[0] + spec.torsoW / 2 + 14)} ${f2(pose.shoulder[1] + 40)} Q ${f2(hx + rr * 1.2)} ${f2(hy + rr * 1.4)} ${f2(hx + rr * 0.8)} ${f2(hy + rr * 0.35)} Z`}
            transform={`translate(${f2(off[0])} ${f2(off[1])})`}
            fill="none"
            stroke={P.rim}
            strokeOpacity={rimOpacity}
            strokeWidth={rimW * 2}
          />
          <circle cx={hx + off[0]} cy={hy + off[1]} r={rr + 5 + rimW} fill={P.rim} opacity={rimOpacity} />
          <path
            d={`M ${f2(hx - rr * 0.78)} ${f2(hy + rr * 0.35)} Q ${f2(hx - rr * 1.25)} ${f2(hy + rr * 1.6)} ${f2(pose.shoulder[0] - spec.torsoW / 2 - 12)} ${f2(pose.shoulder[1] + 46)} L ${f2(pose.shoulder[0] + spec.torsoW / 2 + 14)} ${f2(pose.shoulder[1] + 40)} Q ${f2(hx + rr * 1.2)} ${f2(hy + rr * 1.4)} ${f2(hx + rr * 0.8)} ${f2(hy + rr * 0.35)} Z`}
            fill={P.body}
          />
          <circle cx={hx} cy={hy} r={rr + 5} fill={P.body} />
        </>
      ) : (
        <>
          <circle cx={hx + off[0]} cy={hy + off[1]} r={rr + rimW} fill={P.rim} opacity={rimOpacity} />
          <circle cx={hx} cy={hy} r={rr} fill={P.body} />
        </>
      )}
      {outfit === 'kopiah' || cap ? (
        <g transform={`rotate(${f2(pose.lean * 0.75)} ${f2(hx)} ${f2(hy)})`}>
          <path
            d={`M ${f2(hx - rr * 0.93)} ${f2(hy - rr * 0.36)} A ${rr} ${rr} 0 0 1 ${f2(hx + rr * 0.93)} ${f2(hy - rr * 0.36)} Q ${f2(hx)} ${f2(hy - rr * 0.24)} ${f2(hx - rr * 0.93)} ${f2(hy - rr * 0.36)} Z`}
            fill={P.kopiah}
          />
          <path
            d={`M ${f2(hx - rr * 0.93)} ${f2(hy - rr * 0.36)} Q ${f2(hx)} ${f2(hy - rr * 0.24)} ${f2(hx + rr * 0.93)} ${f2(hy - rr * 0.36)}`}
            fill="none"
            stroke={P.kopiahShade}
            strokeWidth={3}
          />
        </g>
      ) : null}

      {holding ? holding(armN.end, pose) : null}

      {/* near arm last (in front of the body) */}
      <RimStroke d={limbPath(armN)} w={spec.armW} color={P.body} rim={P.rim} rimW={rimW} off={off} rimOpacity={rimOpacity} />
    </g>
  );
};

/** <defs> shared by every figure (soft contact shadow) — render once inside the scene <svg> */
export const FigureDefs: React.FC = () => (
  <defs>
    <radialGradient id="silShadow">
      <stop offset="0%" stopColor="#2a160c" stopOpacity={0.42} />
      <stop offset="70%" stopColor="#2a160c" stopOpacity={0.16} />
      <stop offset="100%" stopColor="#2a160c" stopOpacity={0} />
    </radialGradient>
  </defs>
);
