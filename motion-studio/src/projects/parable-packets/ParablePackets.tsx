/**
 * look-49 "Paper Parable" — เทคโนโลยี (ย่อโลกมายำ): "ข้อความที่คุณส่ง ถูกฉีกเป็นชิ้นๆ ก่อนถึงเพื่อน" (packet switching)
 *
 * Grammar kept from the reference (1 phrase = 1 flat vector metaphor, one faceless everyman, top captions,
 * PaperGrade finish) but the world is a paper CITY + MAP instead of sea/sky:
 *   T1 man taps send → the message card rises out of the phone → T2 card tears into 6 numbered, addressed tiles →
 *   T3 paper map: each tile picks its own road through routers → T4 a storm zaps tile 4, the receiver asks again →
 *   T5 tiles sort by number into the original message on the friend's phone (✓✓) → T6 night city, packets streaming overhead.
 * Scenes are timed from the TTS cues (local frames) with progress fallbacks so re-voicing never breaks the layout.
 */
import React from 'react';
import { AbsoluteFill, Easing, Sequence, interpolate, random, spring, useCurrentFrame } from 'remotion';
import { ThaiFontLoader, THAI_FONT_FAMILY } from '../../components/ThaiFontLoader';
import { CornerWatermark } from '../../components/CornerWatermark';
import { ParticleField } from '../../components/fx';
import {
  Camera,
  Cloud,
  Everyman,
  Layer,
  P,
  PaperGrade,
  Sky,
  Skyline,
  TopCaption,
  W,
  makeSkyline,
  type ParableCue,
} from '../../components/parable';
import rawScript from './script.json';

interface TLScene {
  id: string;
  startFrame: number;
  endFrame: number;
  cues?: ParableCue[];
}
export interface ParablePacketsProps {
  fps: number;
  totalFrames: number;
  scenes: TLScene[];
}

const XFADE = 12;
const BRAND = 'yaolok' as const;

function buildDefaultProps(): ParablePacketsProps {
  const fps = 30;
  let cursor = 0;
  const scenes: TLScene[] = [];
  for (const sc of rawScript.scenes as Array<{ id: string; narration: string; subtitles: Array<{ text: string; highlight?: string }> }>) {
    const dur = Math.round((sc.narration.length / 13) * fps) + 20;
    const per = Math.floor((dur - 12) / sc.subtitles.length);
    const cues = sc.subtitles.map((s, i) => ({
      text: s.text,
      highlight: s.highlight,
      startFrame: cursor + 8 + i * per,
      endFrame: cursor + 8 + (i + 1) * per,
    }));
    scenes.push({ id: sc.id, startFrame: cursor, endFrame: cursor + dur, cues });
    cursor += dur;
  }
  return { fps, totalFrames: cursor + 48, scenes };
}
export const DEFAULT_PARABLE_PACKETS_PROPS = buildDefaultProps();

const clamp = { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' } as const;
const ease = Easing.bezier(0.45, 0, 0.25, 1);
const lerp = (f: number, a: number, b: number, v0: number, v1: number) => interpolate(f, [a, b], [v0, v1], { ...clamp, easing: ease });
const mix = (a: number, b: number, t: number) => a + (b - a) * t;

interface SceneProps {
  f: number;
  len: number;
  cues: number[]; // local cue start frames
  fps: number;
}

// ---------------------------------------------------------------------------
// shared props: phone, message tiles, polyline travel
// ---------------------------------------------------------------------------
const COLORS = ['#D9A441', '#C7684A', '#6FA444', '#4F8AA5', '#B07BAE', '#E2B97E'];
const INK = '#3A2E24';

const Phone: React.FC<{ x: number; y: number; s?: number; rot?: number; glow?: number; children?: React.ReactNode }> = ({ x, y, s = 1, rot = 0, glow = 0, children }) => (
  <g transform={`translate(${x} ${y}) rotate(${rot}) scale(${s})`}>
    <rect x={-120} y={-230} width={240} height={460} rx={34} fill="#3A3330" />
    <rect x={-106} y={-214} width={212} height={428} rx={24} fill={glow > 0 ? '#FFF3D0' : '#E7DEC8'} />
    {glow > 0 ? <rect x={-106} y={-214} width={212} height={428} rx={24} fill="#FFE2A6" opacity={glow * 0.6} /> : null}
    <rect x={-34} y={-222} width={68} height={9} rx={4} fill="#2A2420" />
    {children}
  </g>
);

const CARD_LINES: Array<{ x: number; y: number; w: number }> = [
  { x: -90, y: -66, w: 220 },
  { x: -90, y: -40, w: 150 },
  { x: -150, y: -2, w: 300 },
  { x: -150, y: 26, w: 260 },
  { x: -150, y: 54, w: 190 },
  { x: -150, y: 82, w: 110 },
];
const TILE_W = 120;
const TILE_H = 100;
const tileCenter = (i: number) => ({ x: ((i % 3) - 1) * TILE_W, y: (Math.floor(i / 3) - 0.5) * TILE_H });

/** One piece (1 of 6) of the 3×2 message card; drawn from the full card art clipped to its cell. */
const Tile: React.FC<{
  i: number;
  x: number;
  y: number;
  s?: number;
  rot?: number;
  edge?: number;
  badge?: number;
  tag?: number;
  opacity?: number;
  glow?: number;
}> = ({ i, x, y, s = 1, rot = 0, edge = 1, badge = 1, tag = 0, opacity = 1, glow = 0 }) => {
  const c = tileCenter(i);
  return (
    <g transform={`translate(${x} ${y}) rotate(${rot}) scale(${s})`} opacity={opacity}>
      <defs>
        <clipPath id={`tile-clip-${i}`}>
          <rect x={-60} y={-50} width={TILE_W} height={TILE_H} rx={6} />
        </clipPath>
      </defs>
      {glow > 0 ? <rect x={-72} y={-62} width={TILE_W + 24} height={TILE_H + 24} rx={14} fill="#FFE2A6" opacity={glow * 0.8} /> : null}
      <g clipPath={`url(#tile-clip-${i})`}>
        <rect x={-60} y={-50} width={TILE_W} height={TILE_H} fill="#FFFDF6" />
        <g transform={`translate(${-c.x} ${-c.y})`}>
          <circle cx={-122} cy={-56} r={26} fill={COLORS[0]} />
          <circle cx={-122} cy={-64} r={9} fill="#FFFDF6" opacity={0.85} />
          <path d="M -140 -42 Q -122 -66 -104 -42 Z" fill="#FFFDF6" opacity={0.85} />
          {CARD_LINES.map((l, k) => (
            <rect key={k} x={l.x} y={l.y} width={l.w} height={10} rx={5} fill="#CFC6B0" />
          ))}
          <circle cx={140} cy={-62} r={11} fill={COLORS[1]} opacity={0.9} />
        </g>
      </g>
      <rect x={-60} y={-50} width={TILE_W} height={TILE_H} rx={6} fill="none" stroke="#D8CDB4" strokeWidth={2} />
      <rect x={-60} y={-50} width={TILE_W} height={TILE_H} rx={6} fill="none" stroke={COLORS[i]} strokeWidth={7} opacity={edge} />
      {badge > 0.01 ? (
        <g opacity={badge} transform={`translate(44 30) scale(${0.6 + badge * 0.4})`}>
          <circle r={21} fill={COLORS[i]} stroke="#FFFDF6" strokeWidth={3} />
          <text y={9} textAnchor="middle" fontSize={26} fontWeight={800} fontFamily={THAI_FONT_FAMILY} fill="#FFFDF6">
            {i + 1}
          </text>
        </g>
      ) : null}
      {tag > 0.01 ? (
        <g opacity={tag} transform={`translate(-40 -36) scale(${0.5 + tag * 0.5})`}>
          <path d="M 0 22 C -16 2 -14 -16 0 -18 C 14 -16 16 2 0 22 Z" fill="#B2483A" stroke="#FFFDF6" strokeWidth={2.5} />
          <circle cx={0} cy={-5} r={5} fill="#FFFDF6" />
        </g>
      ) : null}
    </g>
  );
};

type Pt = [number, number];
function along(pts: Pt[], t: number): { x: number; y: number; a: number } {
  const lens: number[] = [];
  let total = 0;
  for (let i = 1; i < pts.length; i++) {
    const d = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
    lens.push(d);
    total += d;
  }
  let rest = Math.min(1, Math.max(0, t)) * total;
  for (let i = 0; i < lens.length; i++) {
    if (rest <= lens[i] || i === lens.length - 1) {
      const u = lens[i] ? Math.min(1, rest / lens[i]) : 0;
      const [x0, y0] = pts[i];
      const [x1, y1] = pts[i + 1];
      return { x: mix(x0, x1, u), y: mix(y0, y1, u), a: (Math.atan2(y1 - y0, x1 - x0) * 180) / Math.PI };
    }
    rest -= lens[i];
  }
  return { x: pts[0][0], y: pts[0][1], a: 0 };
}

const Ticks: React.FC<{ x: number; y: number; p: number; color?: string }> = ({ x, y, p, color = '#3F7E99' }) => (
  <g transform={`translate(${x} ${y})`} opacity={Math.min(1, p * 3)}>
    <polyline points="-30,0 -16,14 8,-14" fill="none" stroke={color} strokeWidth={8} strokeLinecap="round" strokeLinejoin="round" pathLength={1} strokeDasharray={1} strokeDashoffset={1 - Math.min(1, p * 1.6)} />
    <polyline points="-10,0 4,14 28,-14" fill="none" stroke={color} strokeWidth={8} strokeLinecap="round" strokeLinejoin="round" pathLength={1} strokeDasharray={1} strokeDashoffset={1 - Math.min(1, Math.max(0, p * 1.6 - 0.4))} />
  </g>
);

// ---------------------------------------------------------------------------
// T1 — the tap: card rises out of the phone and aims for a far pin
// ---------------------------------------------------------------------------
const T1_FAR = makeSkyline('t1-far', -220, W + 220, 420, 860, P.tower);
const T1_NEAR = makeSkyline('t1-near', -260, W + 260, 260, 520, P.towerDusk);

const Plaza: React.FC<{ top?: number }> = ({ top = 1500 }) => (
  <g>
    <rect x={-300} y={top} width={W + 600} height={900} fill="#BDB29B" />
    <rect x={-300} y={top} width={W + 600} height={16} fill="#D3C9B2" />
    {[0, 1, 2, 3, 4, 5].map((i) => (
      <rect key={i} x={-120 + i * 260} y={top + 90 + (i % 2) * 40} width={130} height={10} rx={5} fill="#A89E88" opacity={0.7} />
    ))}
  </g>
);

const MapPin: React.FC<{ x: number; y: number; s?: number; bob?: number }> = ({ x, y, s = 1, bob = 0 }) => (
  <g transform={`translate(${x} ${y + bob}) scale(${s})`}>
    <ellipse cx={0} cy={6} rx={34} ry={9} fill="#3a2a1c" opacity={0.2} />
    <path d="M 0 0 C -60 -70 -56 -130 0 -136 C 56 -130 60 -70 0 0 Z" fill="#B2483A" />
    <path d="M 0 0 C 30 -70 34 -118 0 -136 C 56 -130 60 -70 0 0 Z" fill="#000" opacity={0.1} />
    <circle cx={0} cy={-84} r={20} fill="#FFFDF6" />
  </g>
);

const T1: React.FC<SceneProps> = ({ f, len, cues, fps }) => {
  const c0 = cues[0] ?? 8;
  const c1 = cues[1] ?? len * 0.4;
  const c2 = cues[2] ?? len * 0.7;
  const tap = Math.max(0, 1 - Math.abs(f - (c0 + 18)) / 8);
  const rise = spring({ frame: f - c1, fps, config: { damping: 15, stiffness: 70, mass: 0.9 } });
  const cx = mix(400, 640, rise);
  const cy = mix(1395, 1010, rise) + Math.sin(f / 18) * 8 * rise;
  const cs = mix(0.12, 0.78, rise);
  const wob = Math.max(0, 1 - Math.abs(f - (c2 + 6)) / 22) * Math.sin((f - c2) * 0.9) * 7;
  const arc = lerp(f, c2 - 6, c2 + 34, 0, 1);
  const tilt = lerp(f, 0, 12, 0, 6);
  return (
    <AbsoluteFill>
      <Camera zoom={lerp(f, 0, len, 1.0, 1.1)} focus={[520, 1250]}>
        <Layer>
          <Sky g={P.skyDay} />
          <Skyline towers={T1_FAR} base={1500} windowColor="#9FA9AA" />
        </Layer>
        <Layer>
          <Skyline towers={T1_NEAR} base={1510} />
          <Plaza />
          <MapPin x={905} y={1180} s={0.5} bob={Math.sin(f / 14) * 6} />
        </Layer>
        <Layer>
          {/* dashed route the card will take toward the friend's pin */}
          <path d="M 640 1010 Q 800 820 900 1060" fill="none" stroke="#B2483A" strokeWidth={6} strokeLinecap="round" pathLength={1} strokeDasharray="0.04 0.035" strokeDashoffset={1 - arc} opacity={arc > 0 ? 0.85 : 0} />
          <Everyman
            x={400}
            y={1700}
            s={1.0}
            frame={f}
            headTilt={tilt}
            left={{ sh: -32, el: 44 }}
            right={{ sh: -32, el: 44 }}
            hold={
              <Phone x={0} y={-292} s={0.33} glow={tap}>
                <rect x={-70} y={-120} width={140} height={60} rx={14} fill="#FFFDF6" />
                <rect x={-52} y={-98} width={90} height={9} rx={4} fill="#CFC6B0" />
                <rect x={-52} y={-80} width={60} height={9} rx={4} fill="#CFC6B0" />
              </Phone>
            }
          />
          {/* the whole message card */}
          <g transform={`translate(${cx} ${cy}) rotate(${wob}) scale(${cs})`} opacity={rise > 0.02 ? 1 : 0}>
            {[0, 1, 2, 3, 4, 5].map((i) => {
              const c = tileCenter(i);
              return <Tile key={i} i={i} x={c.x} y={c.y} edge={0} badge={0} />;
            })}
          </g>
        </Layer>
      </Camera>
    </AbsoluteFill>
  );
};

// ---------------------------------------------------------------------------
// T2 — close-up: the card tears into six numbered, addressed packets
// ---------------------------------------------------------------------------
const FAN: Array<[number, number, number]> = [
  [-220, -170, -9],
  [0, -235, 4],
  [225, -170, 10],
  [-225, 170, 7],
  [0, 240, -5],
  [225, 170, -10],
];
const T2: React.FC<SceneProps> = ({ f, len, cues, fps }) => {
  const c0 = cues[0] ?? 10;
  const c1 = cues[1] ?? len * 0.4;
  const c2 = cues[2] ?? len * 0.7;
  const split = spring({ frame: f - c0 - 6, fps, config: { damping: 10, stiffness: 90, mass: 0.8 } });
  const shake = f > c0 - 4 && f < c0 + 6 ? Math.sin(f * 3.2) * 6 : 0;
  const badge = lerp(f, c1, c1 + 14, 0, 1);
  const tag = lerp(f, c2, c2 + 14, 0, 1);
  const cs = lerp(f, 0, len, 1.0, 1.1);
  return (
    <AbsoluteFill>
      <Layer blur={9}>
        <Sky g={P.skyDay} />
        <Skyline towers={T1_FAR} base={1500} windowColor="#9FA9AA" />
        <Plaza />
      </Layer>
      <Camera zoom={cs} focus={[540, 1110]}>
        <Layer>
          <g transform={`translate(${540 + shake} 1110)`}>
            {[0, 1, 2, 3, 4, 5].map((i) => {
              const c = tileCenter(i);
              const [dx, dy, r] = FAN[i];
              return <Tile key={i} i={i} x={c.x + dx * split} y={c.y + dy * split} rot={r * split} edge={split} badge={badge} tag={tag} />;
            })}
          </g>
        </Layer>
      </Camera>
    </AbsoluteFill>
  );
};

/** Dark paper-brown fade behind the top captions on the light map scenes (cream text needs contrast). */
const TopShade: React.FC = () => (
  <AbsoluteFill style={{ background: 'linear-gradient(to bottom, rgba(52,40,30,0.8) 0px, rgba(52,40,30,0.62) 300px, rgba(52,40,30,0) 600px)' }} />
);

// ---------------------------------------------------------------------------
// T3 — paper map: each packet picks its own road through routers
// ---------------------------------------------------------------------------
const SRC: Pt = [170, 1560];
const DST: Pt = [905, 690];
const ROUTES: Pt[][] = [
  [SRC, [150, 1240], [190, 940], [450, 790], DST],
  [SRC, [430, 1470], [520, 1160], [650, 960], [780, 800], DST],
  [SRC, [520, 1640], [800, 1570], [905, 1260], [930, 960], DST],
];
const PKT_ROUTE = [1, 0, 2, 1, 0, 2];
const PKT_SPEED = [1, 1.1, 0.92, 1, 0.96, 1.05];
const BLOCKS = Array.from({ length: 22 }).map((_, i) => ({
  x: 40 + random(`bk-x-${i}`) * 930,
  y: 520 + random(`bk-y-${i}`) * 1180,
  w: 90 + random(`bk-w-${i}`) * 150,
  h: 70 + random(`bk-h-${i}`) * 120,
  c: ['#C8C69E', '#BFC7A6', '#CFC4A5', '#C2BBA3'][Math.floor(random(`bk-c-${i}`) * 4)],
}));

const MapBase: React.FC<{ f: number; roads?: boolean }> = ({ f, roads = true }) => (
  <g>
    <rect x={-300} y={-300} width={W + 600} height={2600} fill="#E1D6BC" />
    {BLOCKS.map((b, i) => (
      <rect key={i} x={b.x} y={b.y} width={b.w} height={b.h} rx={14} fill={b.c} opacity={0.8} />
    ))}
    {roads
      ? ROUTES.map((r, k) => (
          <g key={k}>
            <polyline points={r.map((p) => p.join(',')).join(' ')} fill="none" stroke="#B9AE96" strokeWidth={40} strokeLinejoin="round" strokeLinecap="round" />
            <polyline points={r.map((p) => p.join(',')).join(' ')} fill="none" stroke="#EFE6D4" strokeWidth={5} strokeDasharray="20 16" strokeLinejoin="round" opacity={0.85} />
          </g>
        ))
      : null}
    {roads
      ? ROUTES.flatMap((r, k) => r.slice(1, -1).map((p, j) => (
          <g key={`${k}-${j}`} transform={`translate(${p[0]} ${p[1]})`}>
            <circle r={27} fill="#FFFDF6" stroke="#8C5D38" strokeWidth={5} />
            <circle r={10} fill="#3F7E99" opacity={0.55 + 0.45 * Math.sin(f / 7 + k * 2 + j)} />
            <rect x={-2} y={-46} width={4} height={20} fill="#8C5D38" />
            <circle cy={-48} r={5} fill="#B2483A" />
          </g>
        )))
      : null}
  </g>
);

const T3: React.FC<SceneProps> = ({ f, len, cues }) => {
  const c0 = cues[0] ?? 8;
  const launch = c0 + 6;
  const span = len * 0.5;
  return (
    <AbsoluteFill>
      <Camera zoom={lerp(f, 0, len, 1.0, 1.06)} focus={[540, 1140]}>
        <Layer>
          <MapBase f={f} />
          <Phone x={SRC[0] - 30} y={SRC[1] + 40} s={0.34} glow={Math.max(0, 1 - (f - launch) / 40)} />
          <Phone x={DST[0] + 10} y={DST[1] - 50} s={0.34} glow={lerp(f, len * 0.7, len * 0.9, 0, 1)} />
          {[0, 1, 2, 3, 4, 5].map((i) => {
            const t0 = launch + i * len * 0.06;
            const dur = len * 0.4 / PKT_SPEED[i];
            const p = (f - t0) / dur;
            if (p < 0 || p > 1.02) return null;
            const pos = along(ROUTES[PKT_ROUTE[i]], Math.pow(Math.min(1, p), 0.92));
            const fade = Math.min(1, (1.02 - p) * 18);
            return <Tile key={i} i={i} x={pos.x} y={pos.y} s={0.7} rot={Math.sin(f / 9 + i) * 5} opacity={fade} />;
          })}
        </Layer>
      </Camera>
      <TopShade />
    </AbsoluteFill>
  );
};

// ---------------------------------------------------------------------------
// T4 — a storm zaps packet 4 → the receiver asks again → it arrives on a clear road
// ---------------------------------------------------------------------------
const ROAD_Y = 880;
const ROAD2_Y = 1040;
const SLOT_Y = 1420;
const slotX = (i: number) => 135 + i * 162;
const LAUNCH_ORDER = [1, 0, 2, 3, 4, 5]; // packet indices, as launched (out of order on purpose)

const Bolt: React.FC<{ x: number; y: number; op: number }> = ({ x, y, op }) => (
  <g transform={`translate(${x} ${y})`} opacity={op}>
    <polygon points="-18,-150 20,-150 2,-70 34,-70 -26,40 -10,-40 -40,-40" fill="#FFE9A0" stroke="#F4C84C" strokeWidth={4} strokeLinejoin="round" />
  </g>
);

const T4: React.FC<SceneProps> = ({ f, len, cues, fps }) => {
  const c1 = cues[1] ?? len * 0.4;
  const c2 = cues[2] ?? len * 0.72;
  const flight = len * 0.2;
  const slotTop = SLOT_Y;
  const zapX = 520;
  // each packet: [t0, arrive-at-slot frame]
  const sched = LAUNCH_ORDER.map((pi, k) => {
    const t0 = 6 + k * len * 0.055;
    const x1 = slotX(pi);
    return { pi, t0, x1, dropAt: t0 + flight, arrive: t0 + flight + 14 };
  });
  const zap = sched.find((s) => s.pi === 3)!;
  const zapFrame = zap.t0 + flight * ((zapX - 90) / (zap.x1 - 90));
  const zapped = f >= zapFrame;
  const flash = Math.max(0, 1 - Math.abs(f - zapFrame - 2) / 5);
  const resendStart = c1 + (c2 - c1) * 0.35;
  const resendArrive = Math.min(len - 24, c2 + (len - c2) * 0.4);
  const pulse = (n: number) => lerp(f, c1 + n * 10, c1 + 30 + n * 10, 0, 1);
  const filled4 = f > resendArrive + 12;
  const slotGlow = filled4 ? Math.max(0, 1 - (f - resendArrive - 12) / 40) : 0;
  return (
    <AbsoluteFill>
      <Camera zoom={lerp(f, 0, len, 1.0, 1.05)} focus={[540, 1150]}>
        <Layer>
          <rect x={-300} y={-300} width={W + 600} height={2600} fill="#E1D6BC" />
          {BLOCKS.slice(0, 14).map((b, i) => (
            <rect key={i} x={b.x} y={b.y} width={b.w} height={b.h * 0.7} rx={14} fill={b.c} opacity={0.5} />
          ))}
          {[ROAD_Y, ROAD2_Y].map((y) => (
            <g key={y}>
              <rect x={-100} y={y - 34} width={W + 200} height={68} rx={10} fill="#B9AE96" />
              <line x1={-100} y1={y} x2={W + 100} y2={y} stroke="#EFE6D4" strokeWidth={5} strokeDasharray="22 18" opacity={0.85} />
            </g>
          ))}
          <Phone x={70} y={(ROAD_Y + ROAD2_Y) / 2 + 10} s={0.3} glow={Math.max(0, 1 - Math.abs(f - (c1 + 56)) / 24)} />
          {/* receiver tray: six numbered slots */}
          {Array.from({ length: 6 }).map((_, i) => (
            <g key={i} transform={`translate(${slotX(i)} ${slotTop})`}>
              <rect x={-64} y={-54} width={128} height={108} rx={12} fill="#D7CBB1" stroke={i === 3 && !filled4 && f > zapFrame + 40 ? '#B2483A' : '#A89E88'} strokeWidth={i === 3 ? 5 : 3} strokeDasharray="14 10" />
              <text y={14} textAnchor="middle" fontSize={44} fontWeight={800} fontFamily={THAI_FONT_FAMILY} fill="#A89E88" opacity={0.7}>
                {i + 1}
              </text>
            </g>
          ))}
          {/* missing-slot alarm + request rings */}
          {f > zapFrame + 40 && !filled4 ? (
            <g transform={`translate(${slotX(3)} ${slotTop - 96})`}>
              <circle r={26} fill="#B2483A" opacity={0.9 - 0.3 * Math.sin(f / 5)} />
              <text y={13} textAnchor="middle" fontSize={38} fontWeight={800} fontFamily={THAI_FONT_FAMILY} fill="#FFFDF6">
                ?
              </text>
            </g>
          ) : null}
          {[0, 1, 2].map((n) => {
            const p = pulse(n);
            return p > 0 && p < 1 ? <circle key={n} cx={slotX(3)} cy={slotTop} r={60 + p * 220} fill="none" stroke="#B2483A" strokeWidth={6 * (1 - p) + 1} opacity={1 - p} /> : null;
          })}
          {/* packets in flight / dropped */}
          {sched.map((s) => {
            const i = s.pi;
            if (i === 3 && zapped) return null;
            if (f < s.t0) return null;
            const p = Math.min(1, (f - s.t0) / flight);
            const x = mix(90, s.x1, p);
            const drop = lerp(f, s.dropAt, s.arrive, 0, 1);
            const y = mix(ROAD_Y - 6, slotTop, drop);
            return <Tile key={i} i={i} x={x} y={y} s={mix(0.55, 0.9, drop)} rot={Math.sin(f / 8 + i) * 4 * (1 - drop)} />;
          })}
          {/* resent packet 4 on the clear lane */}
          {f >= resendStart ? (() => {
            const p = Math.min(1, (f - resendStart) / Math.max(10, resendArrive - resendStart - 14));
            const x = mix(90, slotX(3), p);
            const drop = lerp(f, resendArrive - 14, resendArrive, 0, 1);
            const y = mix(ROAD2_Y - 6, slotTop, drop);
            return <Tile i={3} x={x} y={y} s={mix(0.55, 0.9, drop)} glow={0.9} />;
          })() : null}
          {slotGlow > 0 ? <circle cx={slotX(3)} cy={slotTop} r={90} fill="#FFE2A6" opacity={slotGlow * 0.5} /> : null}
          {filled4 ? <Ticks x={slotX(3)} y={slotTop - 90} p={lerp(f, resendArrive + 12, resendArrive + 30, 0, 1)} color="#6FA444" /> : null}
          {/* storm */}
          <g transform={`translate(${zapX} ${ROAD_Y - 190})`}>
            <Cloud x={0} y={0} s={1.5} color="#6F7A80" shade="#5A6469" />
            <Cloud x={-120} y={26} s={1.0} color="#7D878A" shade="#6B7477" opacity={0.95} />
          </g>
          <Bolt x={zapX} y={ROAD_Y - 70} op={flash} />
          {zapped && f < zapFrame + 26 ? (
            <g transform={`translate(${zapX} ${ROAD_Y - 6})`} opacity={1 - (f - zapFrame) / 26}>
              {[0, 1, 2, 3, 4].map((k) => (
                <circle key={k} cx={Math.cos(k * 1.3) * (10 + (f - zapFrame) * 3)} cy={Math.sin(k * 1.9) * (6 + (f - zapFrame) * 2.4)} r={14 - (f - zapFrame) * 0.3} fill="#8E8A93" />
              ))}
            </g>
          ) : null}
        </Layer>
      </Camera>
      <TopShade />
      <AbsoluteFill style={{ background: '#F4F1E6', opacity: flash * 0.35 }} />
    </AbsoluteFill>
  );
};

// ---------------------------------------------------------------------------
// T5 — loose tiles sort by number into the original message on the friend's phone
// ---------------------------------------------------------------------------
const HEAP: Array<[number, number, number]> = [
  [-70, 60, -14],
  [130, -30, 9],
  [-150, 150, 7],
  [60, 180, -6],
  [-60, -120, 13],
  [170, 120, -11],
];
const T5: React.FC<SceneProps> = ({ f, len, cues }) => {
  const c1 = cues[1] ?? len * 0.4;
  const c2 = cues[2] ?? len * 0.72;
  const sort = lerp(f, c1, c1 + 26, 0, 1);
  const tile = lerp(f, c1 + 8, c1 + 30, 1, 0);
  const intoPhone = lerp(f, c2 + 4, c2 + 34, 0, 1);
  const gx = mix(540, 540, intoPhone);
  const gy = mix(1130, 1180, intoPhone);
  const gs = mix(1.0, 0.7, intoPhone);
  const phoneIn = lerp(f, c2 - 10, c2 + 12, 0, 1);
  const tickP = lerp(f, c2 + 36, c2 + 62, 0, 1);
  const appear = lerp(f, 0, 14, 0, 1);
  return (
    <AbsoluteFill>
      <Camera zoom={lerp(f, 0, len, 1.0, 1.07)} focus={[540, 1250]}>
        <Layer>
          <rect x={-300} y={-300} width={W + 600} height={2600} fill="#E1D6BC" />
          {BLOCKS.slice(0, 12).map((b, i) => (
            <rect key={i} x={b.x} y={b.y} width={b.w} height={b.h * 0.7} rx={14} fill={b.c} opacity={0.35} />
          ))}
          <g opacity={phoneIn} transform={`translate(0 ${(1 - phoneIn) * 80})`}>
            <Phone x={540} y={1290} s={1.55} glow={tickP * 0.5} />
          </g>
          <g transform={`translate(${gx} ${gy}) scale(${gs})`} opacity={appear}>
            {[0, 1, 2, 3, 4, 5].map((i) => {
              const c = tileCenter(i);
              const [hx, hy, hr] = HEAP[i];
              return (
                <Tile
                  key={i}
                  i={i}
                  x={mix(c.x + hx, c.x, sort)}
                  y={mix(c.y + hy, c.y, sort)}
                  s={mix(0.95, 1, sort)}
                  rot={hr * (1 - sort)}
                  edge={tile}
                  badge={tile}
                />
              );
            })}
          </g>
          <Ticks x={612} y={1360} p={tickP} />
        </Layer>
      </Camera>
      <TopShade />
    </AbsoluteFill>
  );
};

// ---------------------------------------------------------------------------
// T6 — night city: packets stream over the skyline, the man reads the delivered message
// ---------------------------------------------------------------------------
const T6_FAR = makeSkyline('t6-far', -220, W + 220, 520, 1000, P.towerDusk);
const T6_NEAR = makeSkyline('t6-near', -260, W + 260, 320, 640, P.towerDusk);
const ARCS: Array<[Pt, Pt, Pt]> = [
  [[-60, 900], [300, 520], [620, 780]],
  [[200, 1000], [560, 560], [1140, 820]],
  [[-60, 1160], [480, 760], [1140, 1000]],
  [[420, 840], [800, 480], [1140, 700]],
];
const qb = (a: Pt, c: Pt, b: Pt, t: number): Pt => [(1 - t) * (1 - t) * a[0] + 2 * (1 - t) * t * c[0] + t * t * b[0], (1 - t) * (1 - t) * a[1] + 2 * (1 - t) * t * c[1] + t * t * b[1]];

const T6: React.FC<SceneProps> = ({ f, len, cues }) => {
  const c2 = cues[2] ?? len * 0.7;
  const lit = lerp(f, 0, len * 0.6, 0.35, 0.9);
  const tickP = lerp(f, 18, 44, 0, 1);
  const moon = lerp(f, 0, len, 0, 18);
  return (
    <AbsoluteFill>
      <Camera zoom={lerp(f, 0, len, 1.14, 1.0)} focus={[540, 1250]}>
        <Layer>
          <Sky g={P.skyNight} />
          <circle cx={880} cy={640 - moon} r={54} fill="#F6EAC8" opacity={0.95} />
          <circle cx={900} cy={628 - moon} r={48} fill={P.skyNight[0]} opacity={0.0} />
          <Skyline towers={T6_FAR} base={1520} lit={lit * 0.6} windowColor="#6B6A85" />
        </Layer>
        <Layer>
          {ARCS.map(([a, c, b], k) => (
            <path key={k} d={`M ${a[0]} ${a[1]} Q ${c[0]} ${c[1]} ${b[0]} ${b[1]}`} fill="none" stroke="#FFE2A6" strokeWidth={3} strokeDasharray="6 14" opacity={0.28} />
          ))}
          {ARCS.flatMap(([a, c, b], k) =>
            Array.from({ length: 5 }).map((_, j) => {
              const t = ((f * 0.011 + j / 5 + k * 0.17) % 1 + 1) % 1;
              const [x, y] = qb(a, c, b, t);
              const fade = Math.sin(t * Math.PI);
              return <circle key={`${k}-${j}`} cx={x} cy={y} r={11} fill={COLORS[(j + k) % 6]} opacity={0.25 + 0.75 * fade} />;
            }),
          )}
        </Layer>
        <Layer>
          <Skyline towers={T6_NEAR} base={1540} lit={lit} windowColor="#6B6A85" />
          <rect x={-300} y={1540} width={W + 600} height={900} fill="#4B4554" />
          <rect x={-300} y={1540} width={W + 600} height={14} fill="#6A6275" />
          <Everyman
            x={440}
            y={1790}
            s={1.0}
            frame={f}
            headTilt={6}
            outfit={{ thobe: '#D9D2C2', shade: '#B9B2A2' }}
            left={{ sh: -32, el: 44 }}
            right={{ sh: -32, el: 44 }}
            hold={
              <Phone x={0} y={-292} s={0.33} glow={0.9}>
                <rect x={-70} y={-120} width={140} height={60} rx={14} fill="#FFFDF6" />
                <rect x={-52} y={-98} width={90} height={9} rx={4} fill="#CFC6B0" />
                <rect x={-52} y={-80} width={60} height={9} rx={4} fill="#CFC6B0" />
              </Phone>
            }
          />
          <circle cx={612} cy={1384} r={52} fill="#FFFDF6" opacity={0.92 * Math.min(1, tickP * 3)} />
          <Ticks x={612} y={1384} p={tickP} />
        </Layer>
      </Camera>
      <ParticleField count={22} seed="t6-dust" color="#FFE6B8" drift={14} size={3.2} opacity={0.5} bokehRatio={0.2} />
    </AbsoluteFill>
  );
};

// ---------------------------------------------------------------------------
const SceneShell: React.FC<{ children: (f: number) => React.ReactNode; first: boolean }> = ({ children, first }) => {
  const f = useCurrentFrame();
  const op = first ? 1 : interpolate(f, [0, XFADE], [0, 1], clamp);
  return <AbsoluteFill style={{ opacity: op }}>{children(f)}</AbsoluteFill>;
};

export const ParablePackets: React.FC<Partial<ParablePacketsProps> & Record<string, unknown>> = (props) => {
  const frame = useCurrentFrame();
  const fps = (props.fps as number) || 30;
  const scenes = (props.scenes && props.scenes.length ? props.scenes : DEFAULT_PARABLE_PACKETS_PROPS.scenes) as TLScene[];
  const total = (props.totalFrames as number) || DEFAULT_PARABLE_PACKETS_PROPS.totalFrames;
  const allCues = scenes.flatMap((s) => s.cues ?? []);
  const endFade = interpolate(frame, [total - 18, total], [1, 0], clamp);

  return (
    <AbsoluteFill style={{ backgroundColor: '#2a1d14' }}>
      <ThaiFontLoader />
      <AbsoluteFill style={{ opacity: endFade }}>
        {scenes.map((sc, i) => {
          const last = i === scenes.length - 1;
          const len = (last ? total : sc.endFrame) - sc.startFrame + (last ? 0 : XFADE);
          const cues = (sc.cues ?? []).map((c) => c.startFrame - sc.startFrame);
          const body = (f: number) => {
            const p = { f, len, cues, fps };
            switch (sc.id) {
              case 't1_send':
                return <T1 {...p} />;
              case 't2_split':
                return <T2 {...p} />;
              case 't3_roads':
                return <T3 {...p} />;
              case 't4_lost':
                return <T4 {...p} />;
              case 't5_join':
                return <T5 {...p} />;
              default:
                return <T6 {...p} />;
            }
          };
          return (
            <Sequence key={sc.id} from={sc.startFrame} durationInFrames={Math.max(1, len)} name={sc.id}>
              <SceneShell first={i === 0}>{body}</SceneShell>
            </Sequence>
          );
        })}
        <PaperGrade />
        <TopCaption cues={allCues} frame={frame} />
      </AbsoluteFill>
      <CornerWatermark brand={BRAND} />
    </AbsoluteFill>
  );
};
