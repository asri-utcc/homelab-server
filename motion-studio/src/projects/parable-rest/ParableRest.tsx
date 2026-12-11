/**
 * look-49 "Paper Parable" — ใจที่สงบเมื่อรำลึก:
 *   "ด้วยการรำลึกถึงอัลลอฮ์ จิตใจจะสงบ" (ซูเราะฮ์อัรเราะอฺด์ 13:28) — ~90 s bonus clip
 *
 * Adapts the reference's grammar to a NIGHT / SPACE + LAKE world:
 *   S1 2 a.m. rooftop, phone glow, city asleep → S2 endless staircase, coin/rank/praise float out of reach →
 *   S3 leaking bucket: coins fall in and straight out → S4 lone satellite drifting above the Earth →
 *   S5 crescent over a calm sea + ayah → S6 he lets the floating things go, looks up →
 *   S7 lake: rippled moon reflection settles into a full disc → S8 close-up tasbih, a star per dhikr →
 *   S9 lighthouse beam guides the small boat home → S10 the same rooftop: phone down, crescent, first dawn.
 * Scenes are timed in progress (0..1) of their TTS scene length, so re-voicing never breaks the layout.
 */
import React from 'react';
import { AbsoluteFill, Easing, Sequence, interpolate, random, spring, useCurrentFrame } from 'remotion';
import { ThaiFontLoader } from '../../components/ThaiFontLoader';
import { CornerWatermark } from '../../components/CornerWatermark';
import { ArabicText, ParticleField } from '../../components/fx';
import {
  Boat,
  Camera,
  Cloud,
  Everyman,
  H,
  Layer,
  Mountains,
  P,
  PaperGrade,
  Sea,
  Skyline,
  Sky,
  SourcePlate,
  SunGlow,
  Swell,
  TopCaption,
  Tree,
  W,
  makeSkyline,
  swellY,
  type ParableCue,
} from '../../components/parable';
import rawScript from './script.json';

interface TLScene {
  id: string;
  startFrame: number;
  endFrame: number;
  cues?: ParableCue[];
}
export interface ParableRestProps {
  fps: number;
  totalFrames: number;
  scenes: TLScene[];
}

const XFADE = 12;
const BRAND = 'jaisangob' as const;

function buildDefaultProps(): ParableRestProps {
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
export const DEFAULT_PARABLE_REST_PROPS = buildDefaultProps();

const clamp = { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' } as const;
const ease = Easing.bezier(0.45, 0, 0.25, 1);
const lerp = (f: number, a: number, b: number, v0: number, v1: number) => interpolate(f, [a, b], [v0, v1], { ...clamp, easing: ease });

interface SceneProps {
  f: number;
  len: number;
  cues: number[]; // local cue start frames
}

// muted night tones (kept desaturated so PaperGrade warms them into the vintage-poster look)
const N = {
  sky: ['#2B3254', '#4F5378'] as const,
  skyDeep: ['#1F2440', '#3A3E62'] as const,
  moon: '#F3E3BA',
  star: '#F4E8C8',
  roof: '#5F5B66',
  roofTop: '#726D78',
  lake: '#33496A',
  lakeDeep: '#283B58',
  hill: '#3E4A45',
  hillFar: '#4B5560',
  gold: '#E0B45E',
  goldShade: '#C1913F',
};

// ---------------------------------------------------------------------------
// shared props
// ---------------------------------------------------------------------------
const Stars: React.FC<{ f: number; n?: number; seed: string; yMax?: number; bright?: number }> = ({ f, n = 70, seed, yMax = 1250, bright = 1 }) => (
  <g>
    {Array.from({ length: n }).map((_, i) => {
      const x = random(`${seed}-x${i}`) * (W + 200) - 100;
      const y = 120 + random(`${seed}-y${i}`) * (yMax - 120);
      const r = 1.6 + random(`${seed}-r${i}`) * 3.2;
      const tw = 0.55 + 0.45 * Math.sin(f / (9 + random(`${seed}-t${i}`) * 14) + i);
      return <circle key={i} cx={x} cy={y} r={r} fill={N.star} opacity={Math.min(1, tw * 0.8 * bright)} />;
    })}
  </g>
);

/** Flat crescent via mask + soft halo. */
const Crescent: React.FC<{ x: number; y: number; r: number; glow?: number; sky?: string }> = ({ x, y, r, glow = 1 }) => {
  const id = `cres-${React.useId().replace(/:/g, '')}`;
  return (
    <g>
      <defs>
        <radialGradient id={`${id}-g`}>
          <stop offset="0" stopColor={N.moon} stopOpacity={0.45 * glow} />
          <stop offset="0.4" stopColor={N.moon} stopOpacity={0.14 * glow} />
          <stop offset="1" stopColor={N.moon} stopOpacity={0} />
        </radialGradient>
        <mask id={`${id}-m`}>
          <rect x={x - r * 2} y={y - r * 2} width={r * 4} height={r * 4} fill="black" />
          <circle cx={x} cy={y} r={r} fill="white" />
          <circle cx={x + r * 0.42} cy={y - r * 0.22} r={r * 0.86} fill="black" />
        </mask>
      </defs>
      <circle cx={x} cy={y} r={r * 5} fill={`url(#${id}-g)`} />
      <circle cx={x} cy={y} r={r} fill={N.moon} mask={`url(#${id}-m)`} />
    </g>
  );
};

const Coin: React.FC<{ x: number; y: number; s?: number; rot?: number }> = ({ x, y, s = 1, rot = 0 }) => (
  <g transform={`translate(${x} ${y}) rotate(${rot}) scale(${s})`}>
    <circle r={34} fill={N.goldShade} />
    <circle cx={-3} cy={-3} r={31} fill={N.gold} />
    <circle cx={-3} cy={-3} r={19} fill="none" stroke={N.goldShade} strokeWidth={5} />
  </g>
);

const StarBadge: React.FC<{ x: number; y: number; s?: number }> = ({ x, y, s = 1 }) => {
  const pts = Array.from({ length: 10 })
    .map((_, i) => {
      const a = (Math.PI / 5) * i - Math.PI / 2;
      const rr = i % 2 ? 17 : 40;
      return `${Math.cos(a) * rr},${Math.sin(a) * rr}`;
    })
    .join(' ');
  return (
    <g transform={`translate(${x} ${y}) scale(${s})`}>
      <polygon points={pts} fill="#D9A55A" />
      <rect x={-8} y={36} width={16} height={22} fill="#A9543E" />
    </g>
  );
};

const PraiseBubble: React.FC<{ x: number; y: number; s?: number }> = ({ x, y, s = 1 }) => (
  <g transform={`translate(${x} ${y}) scale(${s})`}>
    <rect x={-52} y={-38} width={104} height={76} rx={22} fill={P.cloud} />
    <polygon points="-18,36 -2,36 -26,60" fill={P.cloud} />
    <rect x={20} y={-38} width={32} height={76} rx={14} fill={P.cloudShade} opacity={0.7} />
    <path d="M 0 22 C -34 0 -26 -26 -9 -20 C -4 -18 -1 -14 0 -10 C 1 -14 4 -18 9 -20 C 26 -26 34 0 0 22 Z" fill="#B65A4A" />
  </g>
);

/** Phone in both hands (Everyman `hold` space) with a cold screen glow. */
const Phone: React.FC<{ on: number }> = ({ on }) => (
  <g>
    <SunGlow x={0} y={-300} r={20} glow={on * 0.9} color="#BFD9EA" disc={0} />
    <rect x={-22} y={-300} width={44} height={74} rx={8} fill="#3A3842" />
    <rect x={-17} y={-294} width={34} height={60} rx={4} fill="#CFE3EE" opacity={0.15 + on * 0.85} />
  </g>
);

// ---------------------------------------------------------------------------
// S1 / S10 — the 2 a.m. rooftop (S10 = same roof, phone down, crescent, dawn)
// ---------------------------------------------------------------------------
const ROOF_CITY = makeSkyline('rest-roof', -240, W + 240, 420, 900, P.towerDusk);
const ROOF_NEAR = makeSkyline('rest-roof-n', -200, W + 200, 260, 520, ['#5E5B6A', '#676374', '#56535F']);

const Rooftop: React.FC<{ f: number; phone: number; look: number; moon: number; dawn: number; lit: number; blur?: number; man?: boolean }> = ({
  f,
  phone,
  look,
  moon,
  dawn,
  lit,
  blur = 0,
  man = true,
}) => {
  const arms = { sh: 10, el: -55 };
  const down = { sh: 8, el: 4 };
  const armL = { sh: interpolate(phone, [0, 1], [down.sh, arms.sh]), el: interpolate(phone, [0, 1], [down.el, arms.el]) };
  return (
    <>
      <Layer blur={blur * 1.3}>
        <Sky g={N.sky} />
        <AbsoluteFillSvgOpacity opacity={dawn}>
          <Sky g={['#3D4A70', '#E6B07E']} />
        </AbsoluteFillSvgOpacity>
        <Stars f={f} seed="roof" bright={1 - dawn * 0.6} yMax={1150} />
        <Crescent x={800} y={640} r={62} glow={moon} />
        <Cloud x={interpolate(f, [0, 400], [760, 980])} y={700} s={1.3} color="#4C5275" shade="#444A6B" opacity={1 - moon} />
        <Cloud x={interpolate(f, [0, 400], [200, 120])} y={900} s={1.1} color="#4A5072" shade="#42486A" opacity={0.85} />
        <Skyline towers={ROOF_CITY} base={1500} lit={lit} windowColor="#5A5870" />
      </Layer>
      <Layer blur={blur}>
        <Skyline towers={ROOF_NEAR} base={1540} lit={lit * 0.6} windowColor="#4F4D5E" />
        <rect x={-300} y={1520} width={W + 600} height={600} fill={N.roof} />
        <rect x={-300} y={1510} width={W + 600} height={24} fill={N.roofTop} />
        {/* water tank + vent */}
        <rect x={790} y={1330} width={170} height={190} rx={10} fill="#77727D" />
        <rect x={900} y={1330} width={60} height={190} fill="#69646F" />
        <rect x={800} y={1510} width={12} height={20} fill="#57535D" />
        <rect x={938} y={1510} width={12} height={20} fill="#57535D" />
        <rect x={120} y={1450} width={70} height={70} fill="#6E6A75" />
        {man ? <Everyman
          x={440}
          y={1700}
          s={0.95}
          frame={f}
          left={armL}
          right={armL}
          headTilt={phone * 12 - look * 4}
          headDrop={phone * 6}
          lookUp={look}
          hold={phone > 0.02 ? <g opacity={phone}><Phone on={phone} /></g> : null}
        /> : null}
      </Layer>
    </>
  );
};

/** opacity wrapper usable inside an SVG layer */
const AbsoluteFillSvgOpacity: React.FC<{ opacity: number; children: React.ReactNode }> = ({ opacity, children }) =>
  opacity > 0.01 ? <g opacity={opacity}>{children}</g> : null;

const S1: React.FC<SceneProps> = ({ f, len }) => (
  <AbsoluteFill>
    <Camera zoom={lerp(f, 0, len, 1.02, 1.18)} focus={[440, 1350]}>
      <Rooftop f={f} phone={1} look={0} moon={0} dawn={0} lit={lerp(f, 0, len, 0.35, 0.08)} />
    </Camera>
  </AbsoluteFill>
);

// ---------------------------------------------------------------------------
// S2 — the endless staircase; coin / rank / praise appear and float just out of reach
// ---------------------------------------------------------------------------
const STEP_W = 120;
const STEP_H = 92;
const stepX = (i: number) => 40 + i * STEP_W;
const stepTop = (i: number) => 1760 - i * STEP_H;

const S2: React.FC<SceneProps & { fps: number }> = ({ f, len, cues, fps }) => {
  const t = lerp(f, 6, len * 0.95, 0, 5.2);
  const i = Math.floor(t);
  const fr = t - i;
  const hop = Math.sin(Math.min(1, fr * 1.4) * Math.PI) * 26;
  const mx = stepX(i) + STEP_W * 0.5 + fr * STEP_W;
  const my = stepTop(i) - (fr > 0.55 ? STEP_H : 0) - hop;
  const items = [
    { at: cues[2] ?? len * 0.4, x: 640, y: 860, el: (s: number) => <Coin x={0} y={0} s={1.3 * s} rot={f * 2} /> },
    { at: cues[3] ?? len * 0.6, x: 820, y: 740, el: (s: number) => <StarBadge x={0} y={0} s={1.25 * s} /> },
    { at: cues[4] ?? len * 0.8, x: 980, y: 620, el: (s: number) => <PraiseBubble x={0} y={0} s={1.2 * s} /> },
  ];
  return (
    <AbsoluteFill>
      <Camera zoom={lerp(f, 0, len, 1.0, 1.08)} focus={[600, 1200]} pan={[lerp(f, 0, len, 0, -60), lerp(f, 0, len, 0, 80)]}>
        <Layer>
          <Sky g={['#3C4468', '#8C7C88']} />
          <Stars f={f} seed="stairs" n={40} yMax={900} />
          <Skyline towers={ROOF_CITY} base={1800} lit={0.2} windowColor="#5A5870" />
        </Layer>
        <Layer>
          {Array.from({ length: 14 }).map((_, k) => (
            <g key={k} opacity={k > 8 ? Math.max(0, 1 - (k - 8) * 0.22) : 1}>
              <rect x={stepX(k)} y={stepTop(k)} width={STEP_W + 2} height={H - stepTop(k) + 200} fill={k % 2 ? '#B9B1A2' : '#C9BFAE'} />
              <rect x={stepX(k) + STEP_W * 0.72} y={stepTop(k)} width={STEP_W * 0.28 + 2} height={H - stepTop(k) + 200} fill="#A9A598" opacity={0.55} />
              <rect x={stepX(k)} y={stepTop(k)} width={STEP_W + 2} height={10} fill="#D8D0C0" />
            </g>
          ))}
          <Everyman
            x={mx}
            y={my}
            s={0.36}
            frame={f}
            right={{ sh: 130 + Math.sin(f / 5) * 8, el: -10 }}
            left={{ sh: 20 - Math.sin(f / 5) * 14, el: 10 }}
            lookUp={0.7}
            shadow={false}
          />
          {items.map((it, k) => {
            const sp = spring({ frame: f - it.at, fps, config: { damping: 14, stiffness: 120 } });
            if (sp <= 0.001) return null;
            const rise = Math.max(0, f - it.at) * 1.6;
            return (
              <g key={k} transform={`translate(${it.x + Math.sin((f + k * 20) / 18) * 10} ${it.y - rise + Math.sin((f + k * 30) / 14) * 8})`}>
                <SunGlow x={0} y={0} r={18} glow={0.7 * sp} disc={0} />
                {it.el(sp)}
              </g>
            );
          })}
        </Layer>
      </Camera>
    </AbsoluteFill>
  );
};

// ---------------------------------------------------------------------------
// S3 — the leaking bucket: coins pour in and drop straight out of the bottom (rack-focus rooftop)
// ---------------------------------------------------------------------------
const S3: React.FC<SceneProps> = ({ f, len, cues }) => {
  const leakOn = cues[2] ?? len * 0.5;
  const coins = Array.from({ length: 40 }).map((_, k) => {
    const age = f - k * 8;
    if (age < 0) return null;
    const yy = -1500 + age * 26; // pours in from above, drops through the bucket and out of the hole
    if (yy > 500) return null;
    const x = Math.sin(k * 2.3) * 22;
    return <Coin key={k} x={x} y={yy} s={0.7} rot={age * 7 + k * 40} />;
  });
  const level = 0.18 + Math.sin(f / 7) * 0.03;
  const holeGlow = lerp(f, leakOn, leakOn + 10, 0, 1);
  return (
    <AbsoluteFill>
      <AbsoluteFill style={{ transform: `translate(${lerp(f, 0, len, 30, -30)}px, 0) scale(1.9)`, transformOrigin: '440px 1250px' }}>
        <Rooftop f={f + 160} phone={0} look={0} moon={0} dawn={0} lit={0.12} blur={10} man={false} />
      </AbsoluteFill>
      <Camera zoom={lerp(f, 0, len, 1.0, 1.07)} focus={[600, 1500]}>
        <Layer>
          <Everyman
            x={360}
            y={1860}
            s={1.3}
            frame={f}
            left={{ sh: 8, el: 4 }}
            right={{ sh: 60, el: -20 }}
            headTilt={10}
            headDrop={lerp(f, 0, len, 2, 12)}
            hold={
              <g transform="translate(231 -60) scale(0.8)">
                {coins}
                {/* bucket hangs from his hand; coins vanish behind it and drop out of the hole below */}
                <path d="M -110 -250 Q 0 -380 110 -250" stroke="#5F6B72" strokeWidth={7} fill="none" />
                <polygon points="-118,-250 118,-250 92,0 -92,0" fill="#8E9AA0" />
                <polygon points="40,-250 118,-250 92,0 30,0" fill="#76838A" />
                <ellipse cx={0} cy={-250} rx={118} ry={22} fill="#5F6B72" />
                <ellipse cx={0} cy={-250 + (1 - level) * 230} rx={100 - level * 20} ry={16} fill={N.gold} opacity={0.0} />
                <rect x={-118} y={-256} width={236} height={10} rx={5} fill="#A3AEB3" />
                <ellipse cx={0} cy={-2} rx={26} ry={7} fill="#2D2A30" />
                <ellipse cx={0} cy={-2} rx={36} ry={11} fill="none" stroke="#F0D9A0" strokeWidth={5} opacity={holeGlow * 0.8} />
              </g>
            }
          />
        </Layer>
      </Camera>
    </AbsoluteFill>
  );
};

// ---------------------------------------------------------------------------
// S4 — a small satellite drifting in the dark above the Earth's rim (he floats beside it)
// ---------------------------------------------------------------------------
const Satellite: React.FC<{ x: number; y: number; s?: number; rot?: number }> = ({ x, y, s = 1, rot = 0 }) => (
  <g transform={`translate(${x} ${y}) rotate(${rot}) scale(${s})`}>
    {[-1, 1].map((d) => (
      <g key={d} transform={`translate(${d * 150} 0)`}>
        <rect x={-70} y={-44} width={140} height={88} fill="#4E6A86" />
        <rect x={-70} y={-44} width={140} height={88} fill="none" stroke="#7F97AE" strokeWidth={3} />
        <line x1={-23} y1={-44} x2={-23} y2={44} stroke="#7F97AE" strokeWidth={3} />
        <line x1={23} y1={-44} x2={23} y2={44} stroke="#7F97AE" strokeWidth={3} />
        <line x1={-70} y1={0} x2={70} y2={0} stroke="#7F97AE" strokeWidth={3} />
      </g>
    ))}
    <rect x={-150} y={-5} width={300} height={10} fill="#8C8A93" />
    <rect x={-52} y={-62} width={104} height={124} rx={10} fill="#D2B271" />
    <rect x={12} y={-62} width={40} height={124} rx={8} fill="#B8975A" />
    <rect x={-4} y={-110} width={8} height={50} fill="#8C8A93" />
    <circle cx={0} cy={-114} r={14} fill="#E7DCC4" />
  </g>
);

const S4: React.FC<SceneProps> = ({ f, len, cues }) => {
  const drift = lerp(f, 0, len, 0, 1);
  const away = lerp(f, cues[2] ?? len * 0.5, len, 0, 1);
  return (
    <AbsoluteFill>
      <Camera zoom={lerp(f, 0, len, 1.0, 0.9)} focus={[540, 1100]} roll={Math.sin(f / 40) * 1.2}>
        <Layer>
          <Sky g={N.skyDeep} />
          <Stars f={f} seed="space" n={130} yMax={1900} />
          {/* Earth rim */}
          <circle cx={540} cy={2780} r={1220} fill="#7AA0B4" opacity={0.25} />
          <circle cx={540} cy={2800} r={1200} fill="#3C6E8A" />
          <ellipse cx={300} cy={1720} rx={220} ry={60} fill="#5F7E55" />
          <ellipse cx={820} cy={1760} rx={160} ry={46} fill="#5F7E55" />
          <ellipse cx={520} cy={1650} rx={260} ry={26} fill={P.cloud} opacity={0.55} />
          <path d="M -700 1700 A 1200 1200 0 0 1 1780 1700" fill="none" stroke="#9FC2D0" strokeWidth={10} opacity={0.35} transform="translate(0 -60)" />
        </Layer>
        <Layer>
          <Satellite x={interpolate(drift, [0, 1], [470, 640])} y={interpolate(drift, [0, 1], [1080, 960]) - away * 80} s={0.9} rot={-18 + f * 0.25} />
          <g transform={`translate(${interpolate(drift, [0, 1], [300, 250]) - away * 40} ${interpolate(drift, [0, 1], [1360, 1320])}) rotate(${-16 + f * 0.18})`}>
            <Everyman x={0} y={0} s={0.3} frame={f} left={{ sh: 40, el: 10 }} right={{ sh: 50, el: -10 }} shadow={false} />
          </g>
        </Layer>
      </Camera>
    </AbsoluteFill>
  );
};

// ---------------------------------------------------------------------------
// S5 — crescent over a calm night sea + the ayah
// ---------------------------------------------------------------------------
const S5: React.FC<SceneProps & { arabic: string; source: string }> = ({ f, len, cues, arabic, source }) => {
  const moonY = lerp(f, 0, len, 1300, 1120);
  const arStart = cues[1] ?? 40;
  return (
    <AbsoluteFill>
      <Camera zoom={lerp(f, 0, len, 1.0, 1.08)} focus={[540, 1300]}>
        <Layer>
          <Sky g={['#2C3458', '#7C6E86']} />
          <Stars f={f} seed="ayah" n={60} yMax={1300} bright={lerp(f, 0, len * 0.5, 0.3, 1)} />
          <Crescent x={560} y={moonY} r={88} glow={lerp(f, 0, len * 0.6, 0.6, 1.4)} />
          <Cloud x={interpolate(f, [0, len], [170, 240])} y={1380} s={1.3} color="#6E6A86" shade="#625E7A" opacity={0.9} />
          <Cloud x={interpolate(f, [0, len], [900, 830])} y={1320} s={1.1} color="#6E6A86" shade="#625E7A" opacity={0.85} />
          <Sea y={1460} frame={f} color="#3E5878" deep="#2C4262" lines={7} />
          <rect x={520} y={1480} width={90} height={7} rx={4} fill={N.moon} opacity={0.55} />
          <rect x={495} y={1520} width={140} height={7} rx={4} fill={N.moon} opacity={0.38} />
          <rect x={530} y={1570} width={70} height={7} rx={4} fill={N.moon} opacity={0.28} />
        </Layer>
      </Camera>
      {arabic.split('|').map((line, i) => (
        <AbsoluteFill key={i} style={{ top: 520 + i * 150, height: 150, alignItems: 'center', justifyContent: 'center' }}>
          <ArabicText
            text={line.trim()}
            fontSize={74}
            color="#FFF9EC"
            glow="rgba(140,110,60,0.55)"
            startFrame={i ? cues[3] ?? arStart + 60 : cues[2] ?? arStart}
            durationFrames={36}
            maxWidth={940}
            splitMode="word"
            wordStagger={6}
          />
        </AbsoluteFill>
      ))}
      <SourcePlate text={source} frame={f} at={arStart + 20} y={860} />
    </AbsoluteFill>
  );
};

// ---------------------------------------------------------------------------
// S6 — he lets the floating things go and looks up at the crescent
// ---------------------------------------------------------------------------
const S6: React.FC<SceneProps> = ({ f, len, cues }) => {
  const show = lerp(f, cues[2] ?? len * 0.45, (cues[2] ?? len * 0.45) + 14, 0, 1);
  const rel = cues[3] ?? len * 0.7;
  const go = Math.max(0, f - rel);
  const look = lerp(f, rel, rel + 24, 0, 0.9);
  const reach = lerp(f, rel - 4, rel + 10, 1, 0);
  const things = [
    { x: 330, y: 1060, el: <Coin x={0} y={0} s={1.0} rot={f * 2} /> },
    { x: 540, y: 980, el: <StarBadge x={0} y={0} s={0.95} /> },
    { x: 750, y: 1060, el: <PraiseBubble x={0} y={0} s={0.9} /> },
  ];
  return (
    <AbsoluteFill>
      <Camera zoom={lerp(f, 0, len, 1.08, 1.0)} focus={[540, 1300]}>
        <Layer>
          <Sky g={N.sky} />
          <Stars f={f} seed="letgo" n={60} yMax={1200} />
          <Crescent x={790} y={620} r={60} glow={lerp(f, rel, rel + 30, 0.5, 1.4)} />
          <Mountains y={1420} color={N.hillFar} seed="lg" h={160} />
          <path d={`M -200 1520 Q 540 1380 ${W + 200} 1520 L ${W + 200} ${H + 100} L -200 ${H + 100} Z`} fill={N.hill} />
          <Tree x={140} y={1490} s={1.4} color="#36433D" />
          <Tree x={960} y={1500} s={1.2} color="#36433D" />
        </Layer>
        <Layer>
          {things.map((t, k) => {
            const up = go * (2.6 + k * 0.5);
            return (
              <g key={k} opacity={show * Math.max(0, 1 - go / 70)} transform={`translate(${t.x + Math.sin((f + k * 25) / 16) * 8 + go * (k - 1) * 0.8} ${t.y + Math.sin((f + k * 40) / 13) * 7 - up})`}>
                <SunGlow x={0} y={0} r={16} glow={0.6} disc={0} />
                {t.el}
              </g>
            );
          })}
          <Everyman
            x={540}
            y={1790}
            s={1.05}
            frame={f}
            left={{ sh: 8 + reach * 40, el: 4 - reach * 40 }}
            right={{ sh: 8 + reach * 40, el: 4 - reach * 40 }}
            lookUp={look}
            headDrop={(1 - look) * 6}
          />
        </Layer>
      </Camera>
    </AbsoluteFill>
  );
};

// ---------------------------------------------------------------------------
// S7 — the lake: a rippled reflection settles into the full moon
// ---------------------------------------------------------------------------
const LAKE_Y = 1180;
const MOON = { x: 560, y: 720, r: 78 };
const Lake: React.FC<{ f: number; ripple: number; blur?: number; man?: boolean }> = ({ f, ripple, blur = 0, man = true }) => {
  const reflY = LAKE_Y + (LAKE_Y - MOON.y) * 0.62;
  const stripes = 18;
  const sh = (MOON.r * 2) / stripes;
  return (
    <>
      <Layer blur={blur * 1.3}>
        <Sky g={N.sky} />
        <Stars f={f} seed="lake" n={60} yMax={1050} />
        <SunGlow x={MOON.x} y={MOON.y} r={MOON.r} glow={0.45} color={N.moon} disc={1} />
        <Mountains y={LAKE_Y + 4} color={N.hillFar} seed="lake-m" h={210} />
        <Mountains y={LAKE_Y + 6} color={N.hill} seed="lake-m2" h={110} count={9} />
      </Layer>
      <Layer blur={blur}>
        <rect x={-300} y={LAKE_Y} width={W + 600} height={H} fill={N.lake} />
        <rect x={-300} y={LAKE_Y + 420} width={W + 600} height={H} fill={N.lakeDeep} opacity={0.6} />
        {Array.from({ length: stripes }).map((_, i) => {
          const dy = -MOON.r + (i + 0.5) * sh;
          const hw = Math.sqrt(Math.max(0, MOON.r * MOON.r - dy * dy));
          const off = ripple * Math.sin(f / 6 + i * 1.7) * 60;
          const stretch = 1 + ripple * 0.6;
          return (
            <rect
              key={i}
              x={MOON.x - hw * stretch + off}
              y={reflY + dy - sh / 2}
              width={hw * 2 * stretch}
              height={sh * (1 - ripple * 0.55) + 0.6}
              fill={N.moon}
              opacity={0.85 - ripple * 0.35}
            />
          );
        })}
        {/* wave lines that fade as the lake goes still */}
        {Array.from({ length: 9 }).map((_, i) => {
          const y = LAKE_Y + 40 + i * 78;
          const x = ((i * 233 + f * (1.5 + (i % 3))) % (W + 300)) - 150;
          return <rect key={i} x={x} y={y} width={120 + (i % 3) * 50} height={6} rx={3} fill="#8FA6BF" opacity={0.15 + ripple * 0.5} />;
        })}
        {/* shore + him sitting-still silhouette standing on it */}
        <path d={`M -200 1800 Q 200 1700 520 1760 Q 760 1800 ${W + 200} 1740 L ${W + 200} ${H + 200} L -200 ${H + 200} Z`} fill={N.hill} />
        <Tree x={90} y={1760} s={1.6} color="#36433D" />
        {man ? <Everyman x={250} y={1800} s={0.5} frame={f} lookUp={0.4} /> : null}
      </Layer>
    </>
  );
};

const S7: React.FC<SceneProps> = ({ f, len, cues }) => {
  const calm = cues[2] ?? len * 0.55;
  const ripple = interpolate(f, [0, calm, calm + 36], [1, 0.95, 0], { ...clamp, easing: ease });
  return (
    <AbsoluteFill>
      <Camera zoom={lerp(f, 0, len, 1.0, 1.12)} focus={[560, 1300]}>
        <Lake f={f} ripple={ripple} />
      </Camera>
    </AbsoluteFill>
  );
};

// ---------------------------------------------------------------------------
// S8 — close-up tasbih; one star kindles per dhikr, then a warm glow at the chest
// ---------------------------------------------------------------------------
const S8: React.FC<SceneProps & { fps: number }> = ({ f, len, cues, fps }) => {
  const starPos: Array<[number, number]> = [
    [250, 620],
    [540, 540],
    [830, 620],
  ];
  const beadsN = 22;
  const done = cues.slice(0, 3).filter((c) => f >= c).length;
  const bead = Math.floor(lerp(f, 0, cues[3] ?? len * 0.6, 0, beadsN * 0.9));
  const warm = lerp(f, cues[4] ?? len * 0.8, (cues[4] ?? len * 0.8) + 24, 0, 1);
  return (
    <AbsoluteFill>
      <AbsoluteFill style={{ transform: `translate(${lerp(f, 0, len, -24, 24)}px, 0) scale(1.9)`, transformOrigin: '540px 1500px' }}>
        <Lake f={f + 300} ripple={0} blur={10} man={false} />
      </AbsoluteFill>
      {starPos.map(([x, y], k) => {
        const sp = spring({ frame: f - (cues[k] ?? 9999), fps, config: { damping: 12, stiffness: 120 } });
        return sp > 0.001 ? (
          <Layer key={k}>
            <g transform={`translate(${x} ${y}) scale(${sp})`}>
              <SunGlow x={0} y={0} r={14} glow={1} color={N.star} disc={1} />
              <polygon points="0,-46 6,-6 46,0 6,6 0,46 -6,6 -46,0 -6,-6" fill={N.star} />
            </g>
          </Layer>
        ) : null;
      })}
      <Camera zoom={lerp(f, 0, len, 1.0, 1.06)} focus={[540, 1250]}>
        <Layer>
          <SunGlow x={540} y={1200} r={70} glow={warm * 0.9} color="#FFD9A0" disc={0} />
          <Everyman
            x={540}
            y={1940}
            s={1.5}
            frame={f}
            left={{ sh: 14, el: -66 }}
            right={{ sh: 14, el: -66 }}
            headTilt={6 - warm * 6}
            lookUp={warm * 0.3}
            hold={
              <g transform="translate(0 -200)">
                {Array.from({ length: beadsN }).map((_, b) => {
                  const a = (b / beadsN) * Math.PI * 2 + Math.PI / 2;
                  const lit = b <= bead % beadsN;
                  return <circle key={b} cx={Math.cos(a) * 40} cy={Math.sin(a) * 62 + 30} r={8.5} fill={lit ? '#C9A36A' : '#7C5A3A'} />;
                })}
                <rect x={-5} y={92} width={10} height={34} fill="#7C5A3A" />
                <circle cx={0} cy={132} r={10} fill="#C9A36A" opacity={0.3 + done * 0.23} />
              </g>
            }
          />
        </Layer>
      </Camera>
    </AbsoluteFill>
  );
};

// ---------------------------------------------------------------------------
// S9 — lighthouse beam brings the small boat home through the night swell
// ---------------------------------------------------------------------------
const S9: React.FC<SceneProps> = ({ f, len, cues }) => {
  const beamOn = lerp(f, (cues[2] ?? len * 0.45) - 6, (cues[2] ?? len * 0.45) + 10, 0.25, 1);
  const sweep = interpolate(f, [0, cues[2] ?? len * 0.45, len], [30, 8, -4], { ...clamp, easing: ease });
  const calm = lerp(f, cues[3] ?? len * 0.7, len, 1, 0.45);
  const bx = lerp(f, 0, len, 240, 560);
  const amp = 44 * calm;
  const by = swellY(bx, 1330, f, amp, 0.06, 0.006, 0.4);
  const slope = (swellY(bx + 20, 1330, f, amp, 0.06, 0.006, 0.4) - swellY(bx - 20, 1330, f, amp, 0.06, 0.006, 0.4)) / 40;
  const lamp: [number, number] = [880, 900];
  const beam = (deg: number) => {
    const a = ((180 + deg) * Math.PI) / 180;
    const L = 1500;
    const w = 0.13;
    return `${lamp[0]},${lamp[1]} ${lamp[0] + Math.cos(a - w) * L},${lamp[1] + Math.sin(a - w) * L} ${lamp[0] + Math.cos(a + w) * L},${lamp[1] + Math.sin(a + w) * L}`;
  };
  return (
    <AbsoluteFill>
      <Camera zoom={lerp(f, 0, len, 1.1, 1.0)} focus={[600, 1250]} roll={Math.sin(f / 28) * 1.1 * calm}>
        <Layer>
          <Sky g={['#2A3150', '#56577A']} />
          <Stars f={f} seed="lh" n={40} yMax={1000} bright={lerp(f, 0, len, 0.3, 1)} />
          <Cloud x={interpolate(f, [0, len], [260, 80])} y={700} s={1.6} color="#454B6C" shade="#3F4565" />
          <Cloud x={interpolate(f, [0, len], [700, 900])} y={620} s={1.3} color="#4B5172" shade="#454B6C" />
          <Swell y={1150} frame={f} amp={18 * calm + 6} color="#36506A" speed={0.04} k={0.01} />
          {/* rock + lighthouse */}
          <path d="M 700 1260 Q 760 1120 880 1110 Q 1000 1120 1120 1260 Z" fill="#3A3D47" />
          <polygon points="840,1140 920,1140 905,930 855,930" fill="#E6DCC8" />
          <polygon points="880,1140 920,1140 905,930 880,930" fill="#CFC4AE" />
          <rect x={846} y={1050} width={68} height={26} fill="#A9584A" />
          <rect x={852} y={970} width={56} height={22} fill="#A9584A" />
          <rect x={850} y={880} width={60} height={50} fill="#3A3D47" />
          <polygon points="840,880 920,880 880,846" fill="#A9584A" />
        </Layer>
        <Layer opacity={beamOn}>
          <defs>
            <linearGradient id="lh-beam" x1="1" y1="0" x2="0" y2="0">
              <stop offset="0" stopColor="#FFE6B0" stopOpacity={0.7} />
              <stop offset="1" stopColor="#FFE6B0" stopOpacity={0} />
            </linearGradient>
          </defs>
          <polygon points={beam(sweep)} fill="url(#lh-beam)" />
          <SunGlow x={lamp[0]} y={lamp[1]} r={18} glow={1.2} color="#FFE6B0" disc={1} />
        </Layer>
        <Layer>
          <Boat x={bx} y={by - 4} s={0.85} rot={Math.atan(slope) * 57 * 0.9}>
            <Everyman x={-40} y={-20} s={0.28} frame={f} shadow={false} lookUp={0.3} flip />
          </Boat>
          <Swell y={1390} frame={f} amp={amp * 0.8} color="#2F4A63" speed={0.07} k={0.006} phase={2} />
          <Swell y={1620} frame={f} amp={40 * calm} color="#263E56" speed={0.08} k={0.005} phase={3} />
        </Layer>
      </Camera>
    </AbsoluteFill>
  );
};

// ---------------------------------------------------------------------------
// S10 — back on the same rooftop: phone down, crescent out, first light of dawn
// ---------------------------------------------------------------------------
const S10: React.FC<SceneProps> = ({ f, len, cues }) => {
  const down = cues[1] ?? len * 0.2;
  const phone = lerp(f, down, down + 20, 1, 0);
  const look = lerp(f, cues[2] ?? len * 0.4, (cues[2] ?? len * 0.4) + 30, 0, 0.85);
  const moon = lerp(f, (cues[2] ?? len * 0.4) - 10, (cues[2] ?? len * 0.4) + 40, 0, 1.3);
  const dawn = lerp(f, cues[3] ?? len * 0.6, len, 0, 0.75);
  return (
    <AbsoluteFill>
      <Camera zoom={lerp(f, 0, len, 1.18, 1.0)} focus={[500, 1300]}>
        <Rooftop f={f} phone={phone} look={look} moon={moon} dawn={dawn} lit={lerp(f, 0, len, 0.08, 0.3)} />
      </Camera>
      <ParticleField count={24} seed="rest-dust" color="#FFE6B8" drift={16} size={3.2} opacity={0.45 * dawn} bokehRatio={0.25} />
    </AbsoluteFill>
  );
};

// ---------------------------------------------------------------------------
const SceneShell: React.FC<{ children: (f: number) => React.ReactNode; first: boolean }> = ({ children, first }) => {
  const f = useCurrentFrame();
  const op = first ? 1 : interpolate(f, [0, XFADE], [0, 1], clamp);
  return <AbsoluteFill style={{ opacity: op }}>{children(f)}</AbsoluteFill>;
};

export const ParableRest: React.FC<Partial<ParableRestProps> & Record<string, unknown>> = (props) => {
  const frame = useCurrentFrame();
  const fps = (props.fps as number) || 30;
  const scenes = (props.scenes && props.scenes.length ? props.scenes : DEFAULT_PARABLE_REST_PROPS.scenes) as TLScene[];
  const total = (props.totalFrames as number) || DEFAULT_PARABLE_REST_PROPS.totalFrames;
  const allCues = scenes.flatMap((s) => s.cues ?? []);
  const ayah = (rawScript.scenes as Array<{ id: string; arabic?: string; source?: string }>).find((s) => s.id === 's5_ayah');
  const endFade = interpolate(frame, [total - 18, total], [1, 0], clamp);

  return (
    <AbsoluteFill style={{ backgroundColor: '#1d1a22' }}>
      <ThaiFontLoader />
      <AbsoluteFill style={{ opacity: endFade }}>
        {scenes.map((sc, i) => {
          const last = i === scenes.length - 1;
          const len = (last ? total : sc.endFrame) - sc.startFrame + (last ? 0 : XFADE);
          const cues = (sc.cues ?? []).map((c) => c.startFrame - sc.startFrame);
          const body = (f: number) => {
            const p = { f, len, cues };
            switch (sc.id) {
              case 's1_night':
                return <S1 {...p} />;
              case 's2_chase':
                return <S2 {...p} fps={fps} />;
              case 's3_bucket':
                return <S3 {...p} />;
              case 's4_drift':
                return <S4 {...p} />;
              case 's5_ayah':
                return <S5 {...p} arabic={ayah?.arabic ?? ''} source={ayah?.source ?? ''} />;
              case 's6_letgo':
                return <S6 {...p} />;
              case 's7_lake':
                return <S7 {...p} />;
              case 's8_dhikr':
                return <S8 {...p} fps={fps} />;
              case 's9_light':
                return <S9 {...p} />;
              default:
                return <S10 {...p} />;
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
