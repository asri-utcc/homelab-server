import React from 'react';
import { AbsoluteFill, random } from 'remotion';
import { P, type Gradient } from './palette';

/**
 * look-49 world kit. Every prop is a flat SVG <g> in 1080×1920 space, composed inside <Layer>s.
 * Rules that keep the look: flat fills + ONE darker side-shade per object (light from upper-left),
 * no outlines, no gradients except sky/sea/sun glow, rounded-geometric silhouettes, deterministic motion.
 */

export const W = 1080;
export const H = 1920;

/** Full-frame SVG layer — parallax via `shift`, depth-of-field via `blur` (px). */
export const Layer: React.FC<{
  children: React.ReactNode;
  blur?: number;
  shift?: [number, number];
  scale?: number;
  origin?: [number, number];
  opacity?: number;
}> = ({ children, blur = 0, shift = [0, 0], scale = 1, origin = [W / 2, H / 2], opacity = 1 }) => (
  <AbsoluteFill
    style={{
      filter: blur > 0.3 ? `blur(${blur}px)` : undefined,
      transform: `translate(${shift[0]}px, ${shift[1]}px) scale(${scale})`,
      transformOrigin: `${origin[0]}px ${origin[1]}px`,
      opacity,
    }}
  >
    <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} style={{ overflow: 'visible' }}>
      {children}
    </svg>
  </AbsoluteFill>
);

/** Camera: eased zoom + pan around a focus point (all scene layers inside move together). */
export const Camera: React.FC<{
  children: React.ReactNode;
  zoom: number;
  focus?: [number, number];
  pan?: [number, number];
  roll?: number;
}> = ({ children, zoom, focus = [W / 2, H / 2], pan = [0, 0], roll = 0 }) => (
  <AbsoluteFill
    style={{
      transform: `translate(${pan[0]}px, ${pan[1]}px) rotate(${roll}deg) scale(${zoom})`,
      transformOrigin: `${focus[0]}px ${focus[1]}px`,
    }}
  >
    {children}
  </AbsoluteFill>
);

let gid = 0;
const uid = (p: string) => `${p}-${gid++}`;

export const Sky: React.FC<{ g: Gradient; y0?: number; y1?: number }> = ({ g, y0 = -400, y1 = H + 400 }) => {
  const id = React.useMemo(() => uid('sky'), []);
  return (
    <>
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={g[0]} />
          <stop offset="1" stopColor={g[1]} />
        </linearGradient>
      </defs>
      <rect x={-600} y={y0} width={W + 1200} height={y1 - y0} fill={`url(#${id})`} />
    </>
  );
};

export const SunGlow: React.FC<{ x: number; y: number; r?: number; glow?: number; color?: string; disc?: number }> = ({
  x,
  y,
  r = 70,
  glow = 1,
  color = P.sun,
  disc = 0.9,
}) => {
  const id = React.useMemo(() => uid('sun'), []);
  return (
    <>
      <defs>
        <radialGradient id={id}>
          <stop offset="0" stopColor={color} stopOpacity={0.85 * glow} />
          <stop offset="0.35" stopColor={color} stopOpacity={0.35 * glow} />
          <stop offset="1" stopColor={color} stopOpacity={0} />
        </radialGradient>
      </defs>
      <circle cx={x} cy={y} r={r * 6} fill={`url(#${id})`} />
      <circle cx={x} cy={y} r={r} fill={color} opacity={disc} />
    </>
  );
};

/** Puffy flat cloud: 4 overlapping circles on a flat base + a cream underside shade. */
export const Cloud: React.FC<{ x: number; y: number; s?: number; color?: string; shade?: string; opacity?: number }> = ({
  x,
  y,
  s = 1,
  color = P.cloud,
  shade = P.cloudShade,
  opacity = 1,
}) => (
  <g transform={`translate(${x} ${y}) scale(${s})`} opacity={opacity}>
    <rect x={-150} y={-10} width={300} height={42} rx={21} fill={shade} />
    <circle cx={-80} cy={-14} r={52} fill={color} />
    <circle cx={-10} cy={-46} r={70} fill={color} />
    <circle cx={74} cy={-20} r={56} fill={color} />
    <rect x={-150} y={-24} width={300} height={44} rx={22} fill={color} />
  </g>
);

export const Mountains: React.FC<{ y: number; color?: string; seed?: string; h?: number; count?: number }> = ({
  y,
  color = P.mountain,
  seed = 'mt',
  h = 140,
  count = 7,
}) => {
  const pts: string[] = [`-200,${y}`];
  for (let i = 0; i <= count; i++) {
    const x = -200 + (i * (W + 400)) / count;
    const peak = h * (0.5 + random(`${seed}-${i}`) * 0.6);
    pts.push(`${x + (W + 400) / count / 2},${y - peak}`, `${x + (W + 400) / count},${y}`);
  }
  pts.push(`${W + 200},${y + 2}`, `-200,${y + 2}`);
  return <polygon points={pts.join(' ')} fill={color} />;
};

/** Sea body with drifting hand-drawn wave lines; `storm` 0..1 raises amplitude & darkens. */
export const Sea: React.FC<{ y: number; frame: number; storm?: number; color?: string; deep?: string; lines?: number }> = ({
  y,
  frame,
  storm = 0,
  color = P.sea,
  deep = P.seaDeep,
  lines = 9,
}) => {
  const id = React.useMemo(() => uid('sea'), []);
  const amp = 6 + storm * 26;
  const rows = [];
  for (let r = 0; r < lines; r++) {
    const yy = y + 30 + r * r * 9 + r * 30;
    const k = 0.018 - r * 0.0008;
    const ph = frame * (0.05 + storm * 0.07) * (r % 2 ? 1 : -1) + r * 1.7;
    let d = `M -100 ${yy}`;
    for (let x = -100; x <= W + 100; x += 24) d += ` L ${x} ${yy + Math.sin(x * k + ph) * amp * (0.6 + r * 0.08)}`;
    rows.push(<path key={r} d={d} stroke={P.waveLine} strokeWidth={3 + r * 0.4} fill="none" opacity={0.55 - r * 0.03} strokeLinecap="round" />);
  }
  return (
    <>
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={color} />
          <stop offset="1" stopColor={deep} />
        </linearGradient>
      </defs>
      <rect x={-300} y={y} width={W + 600} height={H - y + 800} fill={`url(#${id})`} />
      {rows}
    </>
  );
};

/** Big storm swell in front of the camera (filled wave band). */
export const Swell: React.FC<{ y: number; frame: number; amp: number; color: string; speed?: number; k?: number; phase?: number }> = ({
  y,
  frame,
  amp,
  color,
  speed = 0.06,
  k = 0.006,
  phase = 0,
}) => {
  let d = `M -200 ${H + 400} L -200 ${y}`;
  for (let x = -200; x <= W + 200; x += 20) {
    const s = Math.sin(x * k + frame * speed + phase);
    d += ` L ${x} ${y + s * amp - Math.max(0, s) ** 3 * amp * 0.5}`;
  }
  d += ` L ${W + 200} ${H + 400} Z`;
  return <path d={d} fill={color} />;
};
export const swellY = (x: number, y: number, frame: number, amp: number, speed = 0.06, k = 0.006, phase = 0) => {
  const s = Math.sin(x * k + frame * speed + phase);
  return y + s * amp - Math.max(0, s) ** 3 * amp * 0.5;
};

/** Diagonal rain streaks, deterministic and looping. */
export const Rain: React.FC<{ frame: number; count?: number; opacity?: number; seed?: string; speed?: number; slant?: number }> = ({
  frame,
  count = 90,
  opacity = 0.45,
  seed = 'rain',
  speed = 38,
  slant = 0.18,
}) => {
  const drops = [];
  for (let i = 0; i < count; i++) {
    const x0 = random(`${seed}-x-${i}`) * (W + 300) - 150;
    const len = 30 + random(`${seed}-l-${i}`) * 40;
    const y = ((random(`${seed}-y-${i}`) * (H + 200) + frame * speed * (0.8 + random(`${seed}-s-${i}`) * 0.4)) % (H + 200)) - 100;
    const x = x0 - y * slant;
    drops.push(<line key={i} x1={x} y1={y} x2={x - len * slant} y2={y + len} stroke="#E8EEF0" strokeWidth={2} strokeLinecap="round" />);
  }
  return <g opacity={opacity}>{drops}</g>;
};

export interface TowerSpec {
  x: number;
  w: number;
  h: number;
  color: string;
  top: 'flat' | 'step' | 'spire' | 'slant';
  seed: string;
}
/** Deterministic skyline generator — reuse for any city (adapt height range / palette per story). */
export function makeSkyline(seed: string, x0: number, x1: number, minH: number, maxH: number, colors: readonly string[]): TowerSpec[] {
  const out: TowerSpec[] = [];
  let x = x0;
  let i = 0;
  while (x < x1) {
    const w = 90 + random(`${seed}-w-${i}`) * 110;
    const tops: TowerSpec['top'][] = ['flat', 'step', 'spire', 'slant'];
    out.push({
      x,
      w,
      h: minH + random(`${seed}-h-${i}`) * (maxH - minH),
      color: colors[Math.floor(random(`${seed}-c-${i}`) * colors.length)],
      top: tops[Math.floor(random(`${seed}-t-${i}`) * tops.length)],
      seed: `${seed}-${i}`,
    });
    x += w - 8 + random(`${seed}-g-${i}`) * 30;
    i++;
  }
  return out;
}

/** One flat tower with a window grid and a right-side shade; `lit` 0..1 turns on warm windows. */
export const Tower: React.FC<{ t: TowerSpec; base: number; lit?: number; windowColor?: string }> = ({ t, base, lit = 0, windowColor = P.window }) => {
  const top = base - t.h;
  const wins = [];
  const cols = Math.max(2, Math.floor(t.w / 34));
  const rows = Math.floor((t.h - 40) / 46);
  const cw = (t.w - 24) / cols;
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < cols; c++) {
      const on = random(`${t.seed}-win-${r}-${c}`) < lit * 0.55;
      wins.push(
        <rect key={`${r}-${c}`} x={t.x + 12 + c * cw + 4} y={top + 30 + r * 46} width={cw - 8} height={26} fill={on ? P.windowLit : windowColor} opacity={on ? 0.95 : 0.55} />,
      );
    }
  return (
    <g>
      {t.top === 'step' ? <rect x={t.x + t.w * 0.2} y={top - 40} width={t.w * 0.6} height={42} fill={t.color} /> : null}
      {t.top === 'spire' ? (
        <>
          <rect x={t.x + t.w * 0.3} y={top - 26} width={t.w * 0.4} height={28} fill={t.color} />
          <rect x={t.x + t.w / 2 - 3} y={top - 110} width={6} height={86} fill={t.color} />
        </>
      ) : null}
      {t.top === 'slant' ? <polygon points={`${t.x},${top} ${t.x + t.w},${top - 50} ${t.x + t.w},${top}`} fill={t.color} /> : null}
      <rect x={t.x} y={top} width={t.w} height={t.h + 4} fill={t.color} />
      <rect x={t.x + t.w * 0.78} y={top} width={t.w * 0.22} height={t.h + 4} fill="#000" opacity={0.08} />
      {wins}
    </g>
  );
};

export const Skyline: React.FC<{ towers: TowerSpec[]; base: number; lit?: number; windowColor?: string }> = ({ towers, base, lit, windowColor }) => (
  <g>
    {towers.map((t) => (
      <Tower key={t.seed} t={t} base={base} lit={lit} windowColor={windowColor} />
    ))}
  </g>
);

/** Small flat boat (hull + mast + sail). Origin = waterline centre. */
export const Boat: React.FC<{ x: number; y: number; s?: number; rot?: number; children?: React.ReactNode }> = ({ x, y, s = 1, rot = 0, children }) => (
  <g transform={`translate(${x} ${y}) rotate(${rot}) scale(${s})`}>
    <rect x={-4} y={-250} width={8} height={240} fill={P.woodDark} />
    <polygon points="6,-240 6,-40 130,-40" fill={P.cloud} />
    <polygon points="-6,-210 -6,-50 -100,-50" fill={P.cloudShade} />
    {children}
    <polygon points="-150,-20 150,-20 110,30 -110,30" fill={P.wood} />
    <polygon points="60,-20 150,-20 110,30 40,30" fill={P.woodDark} />
    <rect x={-150} y={-26} width={300} height={10} rx={4} fill={P.woodDark} />
  </g>
);

/** Round flat tree (canopy circle + trunk) — the reference's default prop. */
export const Tree: React.FC<{ x: number; y: number; s?: number; color?: string }> = ({ x, y, s = 1, color = P.grassDark }) => (
  <g transform={`translate(${x} ${y}) scale(${s})`}>
    <rect x={-5} y={-60} width={10} height={60} fill={P.woodDark} />
    <circle cx={0} cy={-80} r={36} fill={color} />
    <path d="M 0 -116 A 36 36 0 0 1 0 -44 Z" fill="#000" opacity={0.08} />
  </g>
);

/** Ground cross-section (reference's seed shot) — strata + pebbles. */
export const Strata: React.FC<{ y: number; seed?: string; top?: string; layers?: string[] }> = ({
  y,
  seed = 'strata',
  top = P.grass,
  layers = [P.earth, P.earthDeep],
}) => {
  const peb = [];
  for (let i = 0; i < 46; i++) {
    const px = random(`${seed}-x${i}`) * W;
    const py = y + 50 + random(`${seed}-y${i}`) * (H - y);
    const r = 5 + random(`${seed}-r${i}`) * 12;
    peb.push(<ellipse key={i} cx={px} cy={py} rx={r * 1.4} ry={r} fill={P.pebble} opacity={0.55} />);
  }
  return (
    <g>
      {layers.map((c, i) => (
        <rect key={i} x={-300} y={y + i * ((H - y) / layers.length)} width={W + 600} height={H} fill={c} />
      ))}
      {peb}
      <rect x={-300} y={y - 14} width={W + 600} height={26} fill={top} />
    </g>
  );
};
