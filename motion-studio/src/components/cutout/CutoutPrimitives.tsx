import React from 'react';
import { AbsoluteFill, Easing, interpolate, spring } from 'remotion';
import { THAI_FONT_FAMILY } from '../ThaiFontLoader';
import { FilmGrainVignette } from '../fx';
import { C, STAGE_H, STAGE_W } from './palette';

const CLAMP = { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' } as const;

export type CutoutIconKind =
  | 'heart'
  | 'quran'
  | 'mosque'
  | 'phone'
  | 'clock'
  | 'star'
  | 'book'
  | 'cloud'
  | 'mountain'
  | 'moon'
  | 'lamp'
  | 'scale'
  | 'key'
  | 'shield'
  | 'leaf'
  | 'chat'
  | 'eye'
  | 'compass';

/** Deterministic torn rectangle path for sticky notes and cutout labels */
export function tornStripPath(w: number, h: number, seed = 1): string {
  const j = (n: number, amp: number) => {
    const v = Math.sin(n * 17.13 + seed * 91.7) * 43758.5453;
    return ((v - Math.floor(v)) * 2 - 1) * amp;
  };
  const pts: Array<[number, number]> = [];
  for (let i = 0; i <= 10; i++) pts.push([(w * i) / 10, 2 + j(i, 1.8)]);
  for (let i = 1; i < 5; i++) pts.push([w - 2 + j(i + 20, 3.2), (h * i) / 5]);
  for (let i = 10; i >= 0; i--) pts.push([(w * i) / 10, h - 2 + j(i + 40, 1.8)]);
  for (let i = 4; i >= 1; i--) pts.push([2 + j(i + 60, 3.2), (h * i) / 5]);
  return pts.map(([x, y], i) => `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`).join(' ') + ' Z';
}

/** Layered papercut cloud */
const PaperCloud: React.FC<{ x: number; y: number; s?: number; fill?: string }> = ({
  x,
  y,
  s = 1,
  fill = C.cloudFront,
}) => (
  <g transform={`translate(${x.toFixed(1)}, ${y.toFixed(1)}) scale(${s})`} style={{ filter: C.shadowSoft }}>
    <path
      d="M 24 88 L 236 88 C 254 88 266 74 264 56 C 262 40 248 28 232 30 C 224 10 202 -2 178 4 C 166 -12 138 -16 118 -4 C 100 -14 74 -6 66 14 C 46 12 28 24 24 42 C 8 46 0 62 6 76 C 10 84 16 88 24 88 Z"
      fill={fill}
    />
  </g>
);

/**
 * Unified tactile slate-indigo papercut stage:
 * soft twilight sky, drifting cutout paper clouds, matte floor plane, subtle paper grain.
 */
export const CutoutStage: React.FC<{
  frame: number;
  floorY?: number;
  showHorizonAccent?: boolean;
  children: React.ReactNode;
}> = ({ frame, floorY = 1355, showHorizonAccent = false, children }) => {
  const drift1 = interpolate(frame, [0, 360], [-18, 28], CLAMP);
  const drift2 = interpolate(frame, [0, 360], [24, -22], CLAMP);
  const drift3 = interpolate(frame, [0, 360], [-12, 18], CLAMP);

  return (
    <AbsoluteFill style={{ backgroundColor: C.sky, overflow: 'hidden' }}>
      <svg
        width={STAGE_W}
        height={STAGE_H}
        viewBox={`0 0 ${STAGE_W} ${STAGE_H}`}
        style={{ position: 'absolute', inset: 0 }}
      >
        <defs>
          <linearGradient id="cutout-sky-grad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={C.skyTop} />
            <stop offset="68%" stopColor={C.sky} />
            <stop offset="100%" stopColor={C.skyDeep} />
          </linearGradient>
          <linearGradient id="cutout-floor-grad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={C.floor} />
            <stop offset="100%" stopColor="#464C6F" />
          </linearGradient>
        </defs>

        {/* Sky base */}
        <rect x={0} y={0} width={STAGE_W} height={STAGE_H} fill="url(#cutout-sky-grad)" />

        {/* Layered drifting papercut clouds */}
        <PaperCloud x={-45 + drift1} y={145} s={1.15} fill={C.cloudBack} />
        <PaperCloud x={720 + drift2} y={190} s={1.08} fill={C.cloudBack} />
        <PaperCloud x={140 + drift3} y={285} s={0.82} fill={C.cloudFront} />
        <PaperCloud x={640 + drift1 * 0.7} y={420} s={0.92} fill={C.cloudFront} />
        <PaperCloud x={-70 + drift2 * 0.6} y={530} s={0.78} fill={C.cloudBack} />

        {/* Matte paper floor plane */}
        <rect x={0} y={floorY} width={STAGE_W} height={STAGE_H - floorY} fill="url(#cutout-floor-grad)" />
        <rect
          x={0}
          y={floorY}
          width={STAGE_W}
          height={showHorizonAccent ? 10 : 3}
          fill={showHorizonAccent ? C.gold : 'rgba(255,255,255,0.06)'}
        />

        {/* Scene vector layer */}
        {children}
      </svg>

      {/* Subtle matte construction-paper texture + soft edge vignette */}
      <FilmGrainVignette grain={0.055} vignette={0.28} vignetteColor="#25203C" grainFrequency={0.88} updateEveryFrames={3} />
    </AbsoluteFill>
  );
};

/** Snappy papercut spring pop helper */
export function usePop(localFrame: number, appearFrame: number, fps: number) {
  const rel = localFrame - appearFrame;
  if (rel < 0) return { visible: false, scale: 0, opacity: 0, ty: 24 };
  const sp = spring({
    frame: rel,
    fps,
    config: { damping: 13, stiffness: 210, mass: 0.65 },
  });
  return {
    visible: true,
    scale: interpolate(sp, [0, 1], [0.55, 1], CLAMP),
    opacity: interpolate(rel, [0, 4], [0, 1], CLAMP),
    ty: interpolate(sp, [0, 1], [22, 0], CLAMP),
  };
}

/** Taped torn-paper label (cream or honey gold) that pops onto the stage on beat */
export const TapedLabel: React.FC<{
  text: string;
  x: number;
  y: number;
  appearFrame: number;
  localFrame: number;
  fps: number;
  tone?: 'gold' | 'cream';
  rotate?: number;
  seed?: number;
  showTape?: boolean;
  fontSize?: number;
}> = ({
  text,
  x,
  y,
  appearFrame,
  localFrame,
  fps,
  tone = 'gold',
  rotate = -3,
  seed = 1,
  showTape = true,
  fontSize = 30,
}) => {
  const pop = usePop(localFrame, appearFrame, fps);
  if (!pop.visible) return null;
  const clean = text.trim().slice(0, 22);
  const w = Math.max(150, Math.min(340, Math.round(clean.length * fontSize * 0.62 + 54)));
  const h = 68;
  const path = tornStripPath(w, h, seed);
  const fill = tone === 'gold' ? C.gold : C.cream;

  return (
    <g
      transform={`translate(${x.toFixed(1)}, ${(y + pop.ty).toFixed(1)}) rotate(${rotate}) scale(${pop.scale.toFixed(4)})`}
      opacity={pop.opacity}
      style={{ filter: C.shadowFilter }}
    >
      <g transform={`translate(${(-w / 2).toFixed(1)}, ${(-h / 2).toFixed(1)})`}>
        <path d={path} fill={fill} />
        {showTape && (
          <rect
            x={w / 2 - 34}
            y={-12}
            width={68}
            height={22}
            rx={2}
            fill={C.tape}
            transform={`rotate(${(seed % 2 === 0 ? -4 : 4)} ${w / 2} -1)`}
          />
        )}
        <text
          x={w / 2}
          y={h / 2 + 10}
          textAnchor="middle"
          fontFamily={THAI_FONT_FAMILY}
          fontWeight={700}
          fontSize={fontSize}
          fill={C.plumDark}
        >
          {clean}
        </text>
      </g>
    </g>
  );
};

/** 18 original papercut icons in the 5-color palette */
export const CutoutIcon: React.FC<{ kind: CutoutIconKind; x?: number; y?: number; s?: number }> = ({
  kind,
  x = 0,
  y = 0,
  s = 1,
}) => (
  <g transform={`translate(${x}, ${y}) scale(${s})`}>
    {kind === 'heart' && (
      <path
        d="M 0 28 C -4 20 -34 4 -34 -14 C -34 -28 -22 -36 -11 -34 C -4 -33 0 -26 0 -22 C 0 -26 4 -33 11 -34 C 22 -36 34 -28 34 -14 C 34 4 4 20 0 28 Z"
        fill={C.gold}
      />
    )}
    {kind === 'quran' && (
      <g>
        <path d="M -38 22 L -4 14 L -4 -26 L -38 -18 Z" fill={C.cream} />
        <path d="M 38 22 L 4 14 L 4 -26 L 38 -18 Z" fill={C.creamWarm} />
        <rect x={-4} y={-26} width={8} height={42} fill={C.gold} />
        <line x1={-30} y1={-8} x2={-11} y2={-12} stroke={C.plum} strokeWidth={3} strokeLinecap="round" />
        <line x1={-30} y1={2} x2={-11} y2={-2} stroke={C.plum} strokeWidth={3} strokeLinecap="round" />
        <line x1={11} y1={-12} x2={30} y2={-8} stroke={C.plum} strokeWidth={3} strokeLinecap="round" />
        <line x1={11} y1={-2} x2={30} y2={2} stroke={C.plum} strokeWidth={3} strokeLinecap="round" />
      </g>
    )}
    {kind === 'mosque' && (
      <g>
        <rect x={-32} y={4} width={64} height={24} rx={3} fill={C.plum} />
        <path d="M -24 4 C -24 -18 -8 -26 0 -34 C 8 -26 24 -18 24 4 Z" fill={C.gold} />
        <rect x={-36} y={-22} width={8} height={50} rx={2} fill={C.cream} />
        <rect x={28} y={-22} width={8} height={50} rx={2} fill={C.cream} />
        <path d="M -8 28 L -8 14 C -8 9 8 9 8 14 L 8 28 Z" fill={C.cream} />
      </g>
    )}
    {kind === 'phone' && (
      <g>
        <rect x={-22} y={-34} width={44} height={68} rx={8} fill={C.plum} />
        <rect x={-16} y={-24} width={32} height={46} rx={3} fill={C.lavender} />
        <rect x={-10} y={-14} width={20} height={6} rx={3} fill={C.cream} />
        <rect x={-10} y={-3} width={14} height={6} rx={3} fill={C.gold} />
        <circle cx={0} cy={27} r={3} fill={C.cream} />
      </g>
    )}
    {kind === 'clock' && (
      <g>
        <circle cx={0} cy={0} r={32} fill={C.cream} />
        <circle cx={0} cy={0} r={25} fill={C.plum} />
        <line x1={0} y1={0} x2={0} y2={-15} stroke={C.gold} strokeWidth={4} strokeLinecap="round" />
        <line x1={0} y1={0} x2={12} y2={6} stroke={C.cream} strokeWidth={3.5} strokeLinecap="round" />
        <circle cx={0} cy={0} r={3.5} fill={C.gold} />
      </g>
    )}
    {kind === 'star' && (
      <path
        d="M 0 -34 L 9 -10 L 34 -10 L 14 6 L 21 31 L 0 16 L -21 31 L -14 6 L -34 -10 L -9 -10 Z"
        fill={C.gold}
      />
    )}
    {kind === 'book' && (
      <g>
        <rect x={-26} y={-30} width={52} height={60} rx={5} fill={C.plum} />
        <rect x={-18} y={-30} width={6} height={60} fill={C.gold} />
        <rect x={-6} y={-14} width={24} height={14} rx={2} fill={C.cream} />
      </g>
    )}
    {kind === 'cloud' && (
      <g>
        <circle cx={14} cy={-12} r={14} fill={C.gold} />
        <path
          d="M -28 20 L 24 20 C 32 20 36 14 34 6 C 32 0 26 -2 20 0 C 16 -10 2 -14 -8 -6 C -16 -8 -24 -2 -26 6 C -32 8 -34 20 -28 20 Z"
          fill={C.cream}
        />
      </g>
    )}
    {kind === 'mountain' && (
      <g>
        <polygon points="-38,26 -8,-28 22,26" fill={C.plum} />
        <polygon points="-14,-16 -8,-28 -1,-16" fill={C.cream} />
        <polygon points="-4,26 18,-14 38,26" fill={C.lavender} />
        <circle cx={22} cy={-22} r={8} fill={C.gold} />
      </g>
    )}
    {kind === 'moon' && (
      <g>
        <path
          d="M 8 -28 C -12 -26 -26 -10 -24 10 C -22 28 -4 36 16 28 C 2 28 -8 16 -8 0 C -8 -14 0 -24 8 -28 Z"
          fill={C.gold}
        />
        <circle cx={18} cy={-10} r={4} fill={C.cream} />
        <circle cx={24} cy={8} r={2.5} fill={C.cream} />
      </g>
    )}
    {kind === 'lamp' && (
      <g>
        <polygon points="-14,-24 14,-24 22,8 -22,8" fill={C.gold} />
        <rect x={-16} y={8} width={32} height={8} rx={3} fill={C.plum} />
        <rect x={-8} y={-32} width={16} height={8} rx={3} fill={C.plum} />
        <circle cx={0} cy={-6} r={7} fill={C.creamWarm} />
      </g>
    )}
    {kind === 'scale' && (
      <g>
        <rect x={-3} y={-28} width={6} height={54} fill={C.plum} />
        <rect x={-20} y={22} width={40} height={8} rx={3} fill={C.plum} />
        <line x1={-30} y1={-16} x2={30} y2={-22} stroke={C.gold} strokeWidth={5} strokeLinecap="round" />
        <path d="M -38 4 C -38 14 -22 14 -22 4 Z" fill={C.cream} />
        <path d="M 22 -2 C 22 8 38 8 38 -2 Z" fill={C.gold} />
      </g>
    )}
    {kind === 'key' && (
      <g>
        <circle cx={-16} cy={0} r={16} fill="none" stroke={C.gold} strokeWidth={8} />
        <rect x={-2} y={-4} width={38} height={8} rx={3} fill={C.gold} />
        <rect x={18} y={4} width={6} height={12} rx={2} fill={C.gold} />
        <rect x={28} y={4} width={6} height={9} rx={2} fill={C.gold} />
      </g>
    )}
    {kind === 'shield' && (
      <g>
        <path d="M 0 -32 L 28 -20 L 24 8 C 20 22 8 30 0 34 C -8 30 -20 22 -24 8 L -28 -20 Z" fill={C.plum} />
        <path d="M 0 -22 L 18 -14 L 15 6 C 12 16 4 21 0 24 C -4 21 -12 16 -15 6 L -18 -14 Z" fill={C.gold} />
      </g>
    )}
    {kind === 'leaf' && (
      <g>
        <path d="M -24 24 C -26 -8 0 -30 28 -28 C 28 4 6 26 -24 24 Z" fill={C.gold} />
        <line x1={-24} y1={24} x2={16} y2={-16} stroke={C.plum} strokeWidth={4} strokeLinecap="round" />
      </g>
    )}
    {kind === 'chat' && (
      <g>
        <rect x={-32} y={-24} width={64} height={42} rx={12} fill={C.cream} />
        <polygon points="-14,16 -22,30 -2,16" fill={C.cream} />
        <circle cx={-12} cy={-3} r={4.5} fill={C.plum} />
        <circle cx={0} cy={-3} r={4.5} fill={C.plum} />
        <circle cx={12} cy={-3} r={4.5} fill={C.plum} />
      </g>
    )}
    {kind === 'eye' && (
      <g>
        <path d="M -36 0 C -22 -22 22 -22 36 0 C 22 22 -22 22 -36 0 Z" fill={C.cream} />
        <circle cx={0} cy={0} r={14} fill={C.plum} />
        <circle cx={4} cy={-4} r={4} fill={C.gold} />
      </g>
    )}
    {kind === 'compass' && (
      <g>
        <circle cx={0} cy={0} r={32} fill={C.cream} />
        <circle cx={0} cy={0} r={24} fill={C.plum} />
        <polygon points="0,-20 7,0 0,20 -7,0" fill={C.gold} />
        <circle cx={0} cy={0} r={4} fill={C.cream} />
      </g>
    )}
  </g>
);

/** Taped polaroid card with miniature cutout icon and short Thai caption */
export const TapedPolaroid: React.FC<{
  x: number;
  y: number;
  w?: number;
  h?: number;
  label: string;
  icon: CutoutIconKind;
  appearFrame: number;
  localFrame: number;
  fps: number;
  rotate?: number;
}> = ({ x, y, w = 216, h = 252, label, icon, appearFrame, localFrame, fps, rotate = 0 }) => {
  const pop = usePop(localFrame, appearFrame, fps);
  if (!pop.visible) return null;
  const clean = label.trim().slice(0, 15);

  return (
    <g
      transform={`translate(${x.toFixed(1)}, ${(y + pop.ty).toFixed(1)}) rotate(${rotate}) scale(${pop.scale.toFixed(4)})`}
      opacity={pop.opacity}
      style={{ filter: C.shadowFilter }}
    >
      <g transform={`translate(${(-w / 2).toFixed(1)}, ${(-h / 2).toFixed(1)})`}>
        {/* Masking tape at top */}
        <rect x={w / 2 - 34} y={-14} width={68} height={24} rx={2} fill={C.tape} />
        {/* Cream polaroid card */}
        <rect x={0} y={0} width={w} height={h} rx={8} fill={C.cream} />
        {/* Inner slate frame */}
        <rect x={14} y={14} width={w - 28} height={h - 68} rx={4} fill={C.lavender} />
        <rect x={14} y={h - 92} width={w - 28} height={38} fill={C.skyDeep} opacity={0.45} />
        {/* Center icon */}
        <CutoutIcon kind={icon} x={w / 2} y={(h - 54) / 2 + 4} s={1.2} />
        {/* Small gold heart corner */}
        <g transform={`translate(28, ${h - 27}) scale(0.32)`}>
          <CutoutIcon kind="heart" />
        </g>
        {/* Label */}
        <text
          x={w / 2 + 12}
          y={h - 20}
          textAnchor="middle"
          fontFamily={THAI_FONT_FAMILY}
          fontWeight={700}
          fontSize={clean.length > 11 ? 20 : 23}
          fill={C.plumDark}
        >
          {clean}
        </text>
      </g>
    </g>
  );
};

/**
 * Faceless geometric paper figure (100% compliant with Islamic no-face rule).
 * Simple cream circle head + tapered robe + gentle breathing sway.
 */
export const FacelessFigure: React.FC<{
  x: number;
  y: number;
  s?: number;
  frame: number;
  robeColor?: string;
  headAccent?: string;
  armsUp?: boolean;
  holdingPhone?: boolean;
}> = ({
  x,
  y,
  s = 1,
  frame,
  robeColor = C.plum,
  headAccent = C.gold,
  armsUp = false,
  holdingPhone = false,
}) => {
  const breathe = Math.sin(frame * 0.08) * 2.5;
  const armWave = Math.sin(frame * 0.1) * 5;
  return (
    <g transform={`translate(${x.toFixed(1)}, ${(y + breathe).toFixed(1)}) scale(${s})`} style={{ filter: C.shadowFilter }}>
      {/* Feet / legs */}
      <rect x={-16} y={70} width={11} height={34} rx={5} fill={C.cream} />
      <rect x={5} y={70} width={11} height={34} rx={5} fill={C.cream} />

      {/* Arms */}
      <g transform={`rotate(${armsUp ? -125 + armWave : holdingPhone ? -42 : 16} -24 -10)`}>
        <rect x={-32} y={-10} width={14} height={58} rx={7} fill={robeColor} />
        <circle cx={-25} cy={52} r={8} fill={C.cream} />
        {holdingPhone && <rect x={-38} y={32} width={16} height={26} rx={3} fill={C.plumDark} />}
      </g>
      <g transform={`rotate(${armsUp ? 125 - armWave : -16} 24 -10)`}>
        <rect x={18} y={-10} width={14} height={58} rx={7} fill={robeColor} />
        <circle cx={25} cy={52} r={8} fill={C.cream} />
      </g>

      {/* Tapered geometric robe */}
      <path d="M -24 -18 L 24 -18 L 40 76 L -40 76 Z" fill={robeColor} />

      {/* Head wrap / cap accent + faceless cream circle */}
      <path d="M -28 -38 C -28 -68 -14 -82 0 -82 C 14 -82 28 -68 28 -38 L 32 -12 L -32 -12 Z" fill={headAccent} />
      <circle cx={0} cy={-48} r={20} fill={C.cream} />
    </g>
  );
};

/**
 * Signature papercut Heart (symbol of Qalb / our inner self).
 * Supports: golden aura glow, dark imperfection spots that fade as heart is polished,
 * sparkle stars, and lid-opening reveal!
 */
export const PaperHeart: React.FC<{
  x: number;
  y: number;
  s?: number;
  fill?: string;
  glow?: number;
  spotsOpacity?: number;
  sparklesOpacity?: number;
  frame?: number;
  lidOpen?: number; // 0..1
}> = ({
  x,
  y,
  s = 1,
  fill = C.gold,
  glow = 0,
  spotsOpacity = 0,
  sparklesOpacity = 0,
  frame = 0,
  lidOpen = 0,
}) => {
  const pulse = 1 + Math.sin(frame * 0.08) * 0.018;
  const lidY = -lidOpen * 54;
  const lidRot = -lidOpen * 26;

  return (
    <g transform={`translate(${x.toFixed(1)}, ${y.toFixed(1)}) scale(${(s * pulse).toFixed(4)})`}>
      {/* Warm golden aura */}
      {glow > 0.01 && (
        <circle cx={0} cy={-4} r={108} fill={C.goldBright} opacity={glow * 0.28} style={{ filter: 'blur(26px)' }} />
      )}

      {/* Main heart body */}
      <g style={{ filter: C.shadowDeep }}>
        {lidOpen > 0.02 ? (
          <>
            {/* Lower bowl of heart */}
            <path
              d="M -72 -18 C -72 24 -10 66 0 82 C 10 66 72 24 72 -18 Z"
              fill={fill}
            />
            <ellipse cx={0} cy={-18} rx={72} ry={14} fill={C.plumDark} opacity={0.85} />
            {/* Lifting top lobes lid */}
            <g transform={`translate(0, ${lidY.toFixed(1)}) rotate(${lidRot.toFixed(1)})`}>
              <path
                d="M -72 -18 C -72 -58 -42 -78 -16 -72 C -4 -69 0 -54 0 -46 C 0 -54 4 -69 16 -72 C 42 -78 72 -58 72 -18 Z"
                fill={fill}
              />
            </g>
          </>
        ) : (
          <path
            d="M 0 82 C -10 66 -82 20 -82 -26 C -82 -62 -52 -82 -22 -76 C -6 -73 0 -56 0 -46 C 0 -56 6 -73 22 -76 C 52 -82 82 -62 82 -26 C 82 20 10 66 0 82 Z"
            fill={fill}
          />
        )}
      </g>

      {/* Imperfection spots (blemishes of nafs visible in the mirror before istighfar) */}
      {spotsOpacity > 0.01 && (
        <g opacity={spotsOpacity}>
          <circle cx={-24} cy={-18} r={14} fill={C.plumDark} opacity={0.82} />
          <circle cx={18} cy={-8} r={18} fill={C.plumDark} opacity={0.78} />
          <circle cx={-4} cy={22} r={12} fill={C.plumDark} opacity={0.75} />
          <circle cx={26} cy={14} r={8} fill={C.plum} opacity={0.7} />
        </g>
      )}

      {/* Polishing sparkles (when purified / istighfar) */}
      {sparklesOpacity > 0.01 && (
        <g opacity={sparklesOpacity}>
          {[
            [-36, -34, 1],
            [38, -28, 0.85],
            [6, 18, 0.9],
            [-26, 20, 0.65],
          ].map(([sx, sy, sc], idx) => {
            const tw = 0.7 + 0.3 * Math.sin(frame * 0.16 + idx * 1.7);
            return (
              <path
                key={idx}
                d="M 0 -14 L 3.5 -3.5 L 14 0 L 3.5 3.5 L 0 14 L -3.5 3.5 L -14 0 L -3.5 -3.5 Z"
                fill={C.creamWarm}
                transform={`translate(${sx}, ${sy}) scale(${(sc * tw).toFixed(3)})`}
              />
            );
          })}
        </g>
      )}
    </g>
  );
};

/** Standing golden-framed oval mirror for Muhasabah (self-reflection) */
export const OvalMirror: React.FC<{
  x: number;
  y: number;
  s?: number;
  frame: number;
  spotsOpacity?: number;
  sparklesOpacity?: number;
  questionMark?: boolean;
}> = ({ x, y, s = 1, frame, spotsOpacity = 0, sparklesOpacity = 0, questionMark = false }) => (
  <g transform={`translate(${x}, ${y}) scale(${s})`} style={{ filter: C.shadowDeep }}>
    {/* Stand */}
    <rect x={-12} y={190} width={24} height={64} rx={6} fill={C.plumDark} />
    <ellipse cx={0} cy={254} rx={72} ry={12} fill={C.plumDark} />
    {/* Outer gold oval frame */}
    <ellipse cx={0} cy={0} rx={142} ry={208} fill={C.gold} />
    {/* Inner mirror glass */}
    <ellipse cx={0} cy={0} rx={120} ry={184} fill={C.lavender} />
    {/* Diagonal glass sheen */}
    <path d="M -86 -110 L 42 -176 L 86 -138 L -112 20 Z" fill="#FFFFFF" opacity={0.14} />
    <path d="M -98 52 L 96 -108 L 112 -84 L -84 82 Z" fill="#FFFFFF" opacity={0.09} />
    {/* Reflected heart inside mirror */}
    <PaperHeart
      x={0}
      y={28}
      s={0.72}
      fill={C.gold}
      spotsOpacity={spotsOpacity}
      sparklesOpacity={sparklesOpacity}
      frame={frame}
    />
    {questionMark && (
      <text
        x={0}
        y={42}
        textAnchor="middle"
        fontFamily={THAI_FONT_FAMILY}
        fontWeight={800}
        fontSize={62}
        fill={C.plumDark}
      >
        ?
      </text>
    )}
  </g>
);

/** Papercut speech bubble popping in on beat */
export const SpeechBubble: React.FC<{
  text: string;
  x: number;
  y: number;
  appearFrame: number;
  localFrame: number;
  fps: number;
  tone?: 'cream' | 'gold';
  tailSide?: 'left' | 'right';
}> = ({ text, x, y, appearFrame, localFrame, fps, tone = 'cream', tailSide = 'left' }) => {
  const pop = usePop(localFrame, appearFrame, fps);
  if (!pop.visible) return null;
  const clean = text.trim().slice(0, 18);
  const w = Math.max(120, Math.min(280, clean.length * 18 + 56));
  const h = 64;
  const fill = tone === 'gold' ? C.gold : C.cream;
  const tx = tailSide === 'left' ? -w / 2 + 24 : w / 2 - 24;

  return (
    <g
      transform={`translate(${x.toFixed(1)}, ${(y + pop.ty).toFixed(1)}) scale(${pop.scale.toFixed(4)})`}
      opacity={pop.opacity}
      style={{ filter: C.shadowFilter }}
    >
      <rect x={-w / 2} y={-h / 2} width={w} height={h} rx={22} fill={fill} />
      <polygon
        points={`${tx - 10},${h / 2 - 4} ${tx + (tailSide === 'left' ? -14 : 14)},${h / 2 + 16} ${tx + 12},${h / 2 - 4}`}
        fill={fill}
      />
      <text
        x={0}
        y={9}
        textAnchor="middle"
        fontFamily={THAI_FONT_FAMILY}
        fontWeight={700}
        fontSize={clean.length > 12 ? 23 : 27}
        fill={C.plumDark}
      >
        {clean}
      </text>
    </g>
  );
};

/** Papercut magnifying glass */
export const Magnifier: React.FC<{ x: number; y: number; s?: number; rotate?: number }> = ({
  x,
  y,
  s = 1,
  rotate = 0,
}) => (
  <g transform={`translate(${x.toFixed(1)}, ${y.toFixed(1)}) rotate(${rotate.toFixed(1)}) scale(${s})`} style={{ filter: C.shadowFilter }}>
    <line x1={32} y1={32} x2={88} y2={88} stroke={C.plumDark} strokeWidth={18} strokeLinecap="round" />
    <circle cx={0} cy={0} r={46} fill={C.lavenderPale} fillOpacity={0.35} stroke={C.plum} strokeWidth={14} />
    <path d="M -22 -14 C -16 -24 -4 -28 8 -26" stroke="#FFFFFF" strokeWidth={5} strokeLinecap="round" fill="none" opacity={0.55} />
  </g>
);

/** Compute beat appear frames synced tightly to scene.cues (or evenly distributed if fewer cues) */
export function computeBeatFrames(
  beatCount: number,
  durationFrames: number,
  cues?: Array<{ startFrame: number; endFrame: number }>,
  sceneStartFrame = 0,
): number[] {
  const n = Math.max(1, beatCount);
  if (cues && cues.length >= n) {
    // Pick cues spread across the scene so each beat lands right on a spoken cue!
    return Array.from({ length: n }, (_, i) => {
      const ci = Math.min(cues.length - 1, Math.floor((i * cues.length) / n));
      const rel = cues[ci].startFrame - sceneStartFrame;
      return Math.max(4, Math.min(durationFrames - 18, rel));
    });
  }
  if (cues && cues.length >= 2) {
    // Subdivide cue spans proportionally
    const first = Math.max(4, cues[0].startFrame - sceneStartFrame);
    const last = Math.max(first + 20, Math.min(durationFrames - 24, cues[cues.length - 1].startFrame - sceneStartFrame));
    return Array.from({ length: n }, (_, i) =>
      Math.round(first + ((last - first) * i) / Math.max(1, n - 1)),
    );
  }
  const span = Math.max(24, Math.round(durationFrames * 0.72));
  return Array.from({ length: n }, (_, i) => Math.round(6 + (span * i) / Math.max(1, n)));
}

export const easeSmooth = Easing.bezier(0.35, 0, 0.25, 1);
