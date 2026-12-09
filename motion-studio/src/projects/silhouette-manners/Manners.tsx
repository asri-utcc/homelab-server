/**
 * look-48 "Silhouette Story" — ย่อโลกมายำ bonus clip:
 *   "ซอยแคบ ใครให้ทางใคร — มารยาทเล็กๆ ที่ทำให้สังคมน่าอยู่"
 *
 * Secular neighborhood manners story:
 *   S1 (narrow lane) → S2 (elder with heavy bag + hurried commuters) → S3 (he stops & steps aside) →
 *   S4 (she smiles & thanks him) → S5 (signature look-48 sky tilt with 3 manners → tilt down to warm
 *   dusk community → lesson + blurred end card).
 *
 * Hero and elder run on global-time tracks so 12-frame crossfades stay 100% continuous without ghosting.
 */
import React from 'react';
import { AbsoluteFill, Sequence, interpolate, useCurrentFrame } from 'remotion';
import { ThaiFontLoader, THAI_FONT_FAMILY } from '../../components/ThaiFontLoader';
import { CornerWatermark } from '../../components/CornerWatermark';
import { FilmGrainVignette, LightRays, ParticleField } from '../../components/fx';
import {
  ADULT,
  CHILD,
  EndCard,
  Figure,
  FigureDefs,
  GOLD,
  LANE,
  LANE_SCALE,
  NamePill,
  STROLL,
  SoiWorld,
  StoryCaption,
  StoryTitle,
  WALK,
  toStoryScenes,
  useStoryFrame,
  camAt,
  poseAt,
  smooth,
  toScreen,
  type Cam,
  type GaitStyle,
  type Outfit,
  type StoryCue,
  type Track,
  type V2,
} from '../../components/silhouette';
import rawScript from './script.json';

interface TLScene {
  id: string;
  startFrame: number;
  endFrame: number;
  cues?: StoryCue[];
}
export interface MannersProps {
  fps: number;
  totalFrames: number;
  scenes: TLScene[];
}

function buildDefaultProps(): MannersProps {
  const fps = 30;
  let cursor = 0;
  const scenes: TLScene[] = [];
  for (const sc of rawScript.scenes as Array<{
    id: string;
    narration: string;
    subtitles: Array<{ text: string; highlight?: string }>;
  }>) {
    const dur = Math.round((sc.narration.length / 12) * fps) + 20;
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
  return { fps, totalFrames: cursor, scenes };
}
export const DEFAULT_MANNERS_PROPS: MannersProps = buildDefaultProps();

const XFADE = 12;
const BRAND = 'ย่อโลกมายำ';
const HERO_PACK = '#3C64A8';

/** brisk, hurried commuter walk */
const HURRY: GaitStyle = {
  ...WALK,
  stepFrames: 11,
  strideK: 0.72,
  lean: 8,
  armSwing: 24,
  elbowFwd: 22,
};

interface Actor {
  track: Track;
  outfit: Outfit;
  pack?: string;
  seed: number;
  scaleMul?: number;
  /** evaluate track at global frame instead of scene-local frame */
  useGlobal?: boolean;
  lane: (x: number) => { y: number; s: number };
  opacity?: (f: number, x: number) => number;
  holding?: (f: number) => ((hand: V2) => React.ReactNode) | undefined;
}

const fixedLane = (k: keyof typeof LANE) => () => ({ y: LANE[k], s: LANE_SCALE[k] });
const between = (x: number, a: number, b: number) => smooth((x - a) / (b - a));

/** Heavy market shopping bag hanging cleanly from the hand */
const MarketBag: React.FC<{ hand: V2 }> = ({ hand }) => (
  <g transform={`translate(${hand[0]} ${hand[1] + 6})`}>
    <path d="M -15 0 Q 0 -30 15 0" stroke="#3a2a20" strokeWidth={4} fill="none" />
    <path d="M -32 0 L 32 0 L 27 74 L -27 74 Z" fill="#C8553D" stroke="#6E281B" strokeWidth={3} />
    <path d="M -32 0 L 32 0 L 31 13 L -31 13 Z" fill="#E3905E" />
    {/* subtle peek of groceries inside */}
    <ellipse cx={-10} cy={-3} rx={11} ry={7} fill="#6B9A52" />
    <circle cx={10} cy={-4} r={7} fill="#E2B553" />
  </g>
);

const drawActors = (actors: Actor[], localF: number, globalF: number) =>
  actors
    .map((a) => {
      const evalF = a.useGlobal ? globalF : localF;
      const pose = poseAt(a.track, evalF, a.seed);
      const { y, s } = a.lane(pose.x);
      return { a, pose, y, s, evalF };
    })
    .sort((p, q) => p.y - q.y)
    .map(({ a, pose, y, s, evalF }, i) => {
      const op = a.opacity ? a.opacity(evalF, pose.x) : 1;
      if (op <= 0.001) return null;
      const hold = a.holding?.(evalF);
      const baseMul = a.scaleMul ?? (a.track.spec === CHILD ? 1.04 : 0.98);
      return (
        <Figure
          key={i}
          pose={pose}
          spec={a.track.spec}
          groundY={y}
          scale={s * baseMul}
          outfit={a.outfit}
          backpack={a.pack}
          opacity={op}
          holding={hold ? (h) => hold(h) : undefined}
        />
      );
    });

const Stage: React.FC<{
  cam: Cam;
  frame: number;
  dusk?: number;
  blur?: number;
  shopkeeper?: boolean;
  children?: React.ReactNode;
}> = ({ cam, frame, dusk = 0, blur = 0, shopkeeper = true, children }) => {
  const keeper = shopkeeper ? (
    <Figure
      pose={poseAt({ spec: ADULT, x0: 905, facing0: 1, acts: [] }, frame, 40)}
      spec={ADULT}
      groundY={990}
      scale={0.8}
      outfit="plain"
      shadow={false}
      rimOpacity={0.55}
    />
  ) : null;
  return (
    <AbsoluteFill style={{ filter: blur > 0 ? `blur(${blur}px) brightness(${1 - blur * 0.025})` : undefined }}>
      <SoiWorld cam={cam} frame={frame} dusk={dusk} shopInterior={keeper}>
        <FigureDefs />
        {children}
      </SoiWorld>
    </AbsoluteFill>
  );
};

const sceneFade = (f: number, first: boolean) =>
  first ? 1 : interpolate(f, [0, XFADE], [0, 1], { extrapolateRight: 'clamp' });

const localCues = (sc: TLScene): StoryCue[] =>
  (sc.cues ?? []).map((c) => ({
    ...c,
    startFrame: c.startFrame - sc.startFrame,
    endFrame: c.endFrame - sc.startFrame,
  }));

// ---------------------------------------------------------------------------
// Global-time Hero & Elder tracks (seamless across S1 → S2 → S3 → S4)
// ---------------------------------------------------------------------------
interface StoryTiming {
  s2: number;
  s3: number;
  s4: number;
}

const HERO_STOP = 1460;
const HERO_SIDE = 1525;
const ELDER_WAIT = 1785;
const ELDER_THANK = 1520;

const heroLane = (x: number) => {
  if (x <= HERO_SIDE + 5) {
    const t = between(x, HERO_STOP, HERO_SIDE);
    return {
      y: LANE.mid + (LANE.back - LANE.mid) * t,
      s: LANE_SCALE.mid + (LANE_SCALE.back - LANE_SCALE.mid) * t,
    };
  }
  const tOut = between(x, HERO_SIDE + 20, HERO_SIDE + 180);
  return {
    y: LANE.back + (LANE.mid - LANE.back) * tOut,
    s: LANE_SCALE.back + (LANE_SCALE.mid - LANE_SCALE.back) * tOut,
  };
};

function makeHeroTrack(tm: StoryTiming): Track {
  return {
    spec: ADULT,
    x0: 40,
    facing0: 1,
    acts: [
      // Walks calmly through S1 into S2, arriving cleanly at HERO_STOP before S3
      { type: 'walk', start: 4, to: HERO_STOP, style: STROLL },
      // S3: stops, then steps aside into back lane & nods warmly to yield
      { type: 'walk', start: tm.s3 + 46, to: HERO_SIDE, style: STROLL },
      { type: 'face', start: tm.s3 + 96, facing: 1 },
      { type: 'nod', start: tm.s3 + 142, dur: 52, amount: 18 },
      // S4: turns gently as she passes & nods back, then continues down the lane
      { type: 'face', start: tm.s4 + 34, facing: -1 },
      { type: 'nod', start: tm.s4 + 42, dur: 46, amount: 14 },
      { type: 'face', start: tm.s4 + 148, facing: 1 },
      { type: 'walk', start: tm.s4 + 154, to: 1940, style: STROLL },
    ],
  };
}

function makeElderTrack(tm: StoryTiming): Track {
  return {
    spec: ADULT,
    x0: 2150,
    facing0: -1,
    acts: [
      { type: 'carry', start: 0, on: true },
      // S2: walks in carrying heavy bag, pauses as hurried commuters brush past
      { type: 'walk', start: tm.s2 - 4, to: ELDER_WAIT, style: STROLL, carry: true },
      // S3: walks forward once he opens the path
      { type: 'walk', start: tm.s3 + 168, to: ELDER_THANK, style: STROLL, carry: true },
      // S4: nods gratefully & says thank you, then continues strolling home
      { type: 'nod', start: tm.s4 + 6, dur: 58, amount: 18 },
      { type: 'walk', start: tm.s4 + 88, to: 740, style: STROLL, carry: true },
    ],
  };
}

const makeHeroActor = (track: Track): Actor => ({
  track,
  outfit: 'plain',
  pack: HERO_PACK,
  seed: 1,
  useGlobal: true,
  lane: heroLane,
});

const makeElderActor = (track: Track): Actor => ({
  track,
  outfit: 'hijab',
  seed: 8,
  scaleMul: 0.93,
  useGlobal: true,
  lane: fixedLane('mid'),
  holding: () => (h: V2) => <MarketBag hand={h} />,
});

// ---------------------------------------------------------------------------
// S1 — morning in a narrow neighborhood lane
// ---------------------------------------------------------------------------
const S1: React.FC<{ sc: TLScene; heroTrack: Track }> = ({ sc, heroTrack }) => {
  const f = useStoryFrame();
  const g = sc.startFrame + f;
  const dur = sc.endFrame - sc.startFrame;
  const cam = camAt(
    [
      { f: 0, cx: 420, cy: 830, z: 0.76 },
      { f: dur, cx: 920, cy: 845, z: 0.82 },
    ],
    f,
  );
  const actors: Actor[] = [
    makeHeroActor(heroTrack),
    {
      track: { spec: ADULT, x0: 1520, facing0: -1, acts: [{ type: 'walk', start: 18, to: 420, style: STROLL }] },
      outfit: 'hijab',
      seed: 2,
      lane: fixedLane('back'),
    },
    {
      track: { spec: CHILD, x0: 1620, facing0: -1, acts: [{ type: 'walk', start: 96, to: 260, style: WALK }] },
      outfit: 'plain',
      pack: '#B8443A',
      seed: 3,
      lane: fixedLane('front'),
    },
  ];
  const hp = poseAt(heroTrack, g, 1);
  const [px, py] = toScreen(cam, hp.x, LANE.mid - 465);
  return (
    <AbsoluteFill>
      <Stage cam={cam} frame={g}>
        {drawActors(actors, f, g)}
      </Stage>
      <StoryTitle
        series={`${BRAND} · เรื่องเล็กๆ ในซอย`}
        line1="ซอยแคบ ใครให้ทางใคร"
        line2="มารยาทเล็กๆ ในสังคม"
        quote={false}
        frame={f}
        out={Math.min(148, dur - 35)}
      />
      <NamePill
        x={px}
        y={py}
        text="ชายคนนี้"
        opacity={interpolate(f, [42, 54, dur - 24, dur - 10], [0, 1, 1, 0], {
          extrapolateLeft: 'clamp',
          extrapolateRight: 'clamp',
        })}
      />
      <StoryCaption cues={localCues(sc)} frame={f} brand={BRAND} />
    </AbsoluteFill>
  );
};

// ---------------------------------------------------------------------------
// S2 — elder with heavy bag; hurried commuters brush past without yielding
// ---------------------------------------------------------------------------
const S2: React.FC<{ sc: TLScene; heroTrack: Track; elderTrack: Track }> = ({ sc, heroTrack, elderTrack }) => {
  const f = useStoryFrame();
  const g = sc.startFrame + f;
  const dur = sc.endFrame - sc.startFrame;
  const cam = camAt(
    [
      { f: 0, cx: 1620, cy: 945, z: 1.05 },
      { f: dur, cx: 1610, cy: 955, z: 1.14 },
    ],
    f,
  );
  const actors: Actor[] = [
    makeHeroActor(heroTrack),
    makeElderActor(elderTrack),
    // Hurried commuter 1 (right → left in front lane, brushing past right during cue 2–3)
    {
      track: { spec: ADULT, x0: 2320, facing0: -1, acts: [{ type: 'walk', start: 72, to: 620, style: HURRY }] },
      outfit: 'plain',
      pack: '#B8443A',
      seed: 5,
      lane: fixedLane('front'),
    },
    // Hurried commuter 2 (left → right in front lane during cue 3–4)
    {
      track: { spec: ADULT, x0: 900, facing0: 1, acts: [{ type: 'walk', start: 108, to: 2520, style: HURRY }] },
      outfit: 'plain',
      seed: 6,
      lane: fixedLane('front'),
    },
    // Hurried commuter 3 (right → left in back lane during cue 4 "ไม่มีใครหยุดให้ทาง")
    {
      track: { spec: ADULT, x0: 2300, facing0: -1, acts: [{ type: 'walk', start: 136, to: 760, style: HURRY }] },
      outfit: 'plain',
      seed: 7,
      lane: fixedLane('back'),
    },
  ];
  const ep = poseAt(elderTrack, g, 8);
  const [ex, ey] = toScreen(cam, ep.x, LANE.mid - 445);
  return (
    <AbsoluteFill style={{ opacity: sceneFade(f, false) }}>
      <Stage cam={cam} frame={g}>
        {drawActors(actors, f, g)}
      </Stage>
      <NamePill
        x={ex}
        y={ey}
        text="คุณป้า"
        opacity={interpolate(f, [14, 26, 78, 92], [0, 1, 1, 0], {
          extrapolateLeft: 'clamp',
          extrapolateRight: 'clamp',
        })}
      />
      <StoryCaption cues={localCues(sc)} frame={f} brand={BRAND} />
    </AbsoluteFill>
  );
};

// ---------------------------------------------------------------------------
// S3 — he stops, steps aside into the back lane, invites her through
// ---------------------------------------------------------------------------
const S3: React.FC<{ sc: TLScene; heroTrack: Track; elderTrack: Track }> = ({ sc, heroTrack, elderTrack }) => {
  const f = useStoryFrame();
  const g = sc.startFrame + f;
  const dur = sc.endFrame - sc.startFrame;
  const cam = camAt(
    [
      { f: 0, cx: 1610, cy: 960, z: 1.18 },
      { f: dur, cx: 1580, cy: 970, z: 1.32 },
    ],
    f,
  );
  const hp = poseAt(heroTrack, g, 1);
  const [hx, hy] = toScreen(cam, hp.x, LANE.back - 445);
  return (
    <AbsoluteFill style={{ opacity: sceneFade(f, false) }}>
      <Stage cam={cam} frame={g}>
        {drawActors([makeHeroActor(heroTrack), makeElderActor(elderTrack)], f, g)}
      </Stage>
      <NamePill
        x={hx}
        y={hy}
        text="เชิญครับ"
        opacity={interpolate(f, [148, 160, 214, 228], [0, 1, 1, 0], {
          extrapolateLeft: 'clamp',
          extrapolateRight: 'clamp',
        })}
      />
      <StoryCaption cues={localCues(sc)} frame={f} brand={BRAND} />
    </AbsoluteFill>
  );
};

// ---------------------------------------------------------------------------
// S4 — she smiles, nods, says thank you; the narrow lane feels warm
// ---------------------------------------------------------------------------
const S4: React.FC<{ sc: TLScene; heroTrack: Track; elderTrack: Track }> = ({ sc, heroTrack, elderTrack }) => {
  const f = useStoryFrame();
  const g = sc.startFrame + f;
  const dur = sc.endFrame - sc.startFrame;
  const cam = camAt(
    [
      { f: 0, cx: 1580, cy: 970, z: 1.32 },
      { f: 140, cx: 1500, cy: 960, z: 1.24 },
      { f: dur, cx: 1540, cy: 950, z: 1.12 },
    ],
    f,
  );
  const ep = poseAt(elderTrack, g, 8);
  const [ex, ey] = toScreen(cam, ep.x, LANE.mid - 445);
  return (
    <AbsoluteFill style={{ opacity: sceneFade(f, false) }}>
      <Stage cam={cam} frame={g}>
        {drawActors([makeHeroActor(heroTrack), makeElderActor(elderTrack)], f, g)}
      </Stage>
      <NamePill
        x={ex}
        y={ey}
        text="ขอบคุณนะลูก"
        opacity={interpolate(f, [18, 30, 108, 122], [0, 1, 1, 0], {
          extrapolateLeft: 'clamp',
          extrapolateRight: 'clamp',
        })}
      />
      <StoryCaption cues={localCues(sc)} frame={f} brand={BRAND} />
    </AbsoluteFill>
  );
};

// ---------------------------------------------------------------------------
// S5 — signature look-48 sky tilt (3 manners) → back down to warm dusk lane → EndCard
// ---------------------------------------------------------------------------
const Birds: React.FC<{ f: number }> = ({ f }) => {
  const out: React.ReactNode[] = [];
  for (let i = 0; i < 5; i++) {
    const t = f - 52 - i * 6;
    if (t < 0) continue;
    const x = 1160 - t * 3.1 + (i % 2) * 38 + i * 24;
    const y = 1120 - t * 0.45 + (i % 3) * 32 - i * 8;
    if (x < -60) continue;
    const flap = Math.sin((t + i * 7) / 3.2);
    const w = 22 - i;
    out.push(
      <path
        key={i}
        d={`M ${x - w} ${y - flap * 8} Q ${x - w / 2} ${y - 6 - flap * 4} ${x} ${y} Q ${x + w / 2} ${y - 6 - flap * 4} ${x + w} ${y - flap * 8}`}
        stroke="#2F2621"
        strokeWidth={3.4}
        fill="none"
        strokeLinecap="round"
        opacity={0.72}
      />,
    );
  }
  return (
    <svg width={1080} height={1920} style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }}>
      {out}
    </svg>
  );
};

const SkyMannersPanel: React.FC<{ f: number }> = ({ f }) => {
  const panelOp = Math.min(
    interpolate(f, [26, 48], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' }),
    interpolate(f, [202, 226], [1, 0], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' }),
  );
  if (panelOp <= 0.005) return null;

  const subOp = interpolate(f, [72, 90], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });
  const pills = [
    { label: 'ให้ทาง', sub: 'เปิดพื้นที่ให้กัน', at: 120 },
    { label: 'ขอบคุณ', sub: 'เมื่อได้รับน้ำใจ', at: 142 },
    { label: 'ขอโทษ', sub: 'เมื่อทำผิดพลาด', at: 162 },
  ];

  return (
    <AbsoluteFill style={{ opacity: panelOp, pointerEvents: 'none' }}>
      {/* Soft dark scrim for crisp legibility on blue sky */}
      <AbsoluteFill
        style={{
          background:
            'radial-gradient(ellipse 68% 36% at 50% 42%, rgba(16,26,48,0.42), rgba(16,26,48,0) 100%)',
        }}
      />
      <div
        style={{
          position: 'absolute',
          top: 430,
          left: 72,
          right: 72,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          fontFamily: THAI_FONT_FAMILY,
          textAlign: 'center',
        }}
      >
        <div
          style={{
            fontSize: 30,
            fontWeight: 600,
            letterSpacing: 3,
            color: 'rgba(255,244,220,0.86)',
            marginBottom: 14,
            textShadow: '0 2px 12px rgba(0,0,0,0.45)',
          }}
        >
          มารยาท 3 อย่างในชีวิตประจำวัน
        </div>
        <div
          style={{
            fontSize: 60,
            fontWeight: 700,
            color: '#FFFFFF',
            lineHeight: 1.4,
            paddingTop: 6,
            textShadow: '0 3px 20px rgba(10,18,36,0.6)',
          }}
        >
          มารยาทไม่ต้องใช้เงิน
        </div>
        <div
          style={{
            fontSize: 68,
            fontWeight: 700,
            color: GOLD,
            lineHeight: 1.4,
            paddingTop: 4,
            opacity: subOp,
            transform: `translateY(${(1 - subOp) * 16}px)`,
            textShadow: '0 3px 20px rgba(10,18,36,0.6)',
          }}
        >
          ใช้แค่ใจ
        </div>

        {/* 3 Manners Pills */}
        <div
          style={{
            marginTop: 44,
            display: 'flex',
            flexDirection: 'row',
            gap: 22,
            justifyContent: 'center',
          }}
        >
          {pills.map((p, idx) => {
            const t = interpolate(f, [p.at, p.at + 16], [0, 1], {
              extrapolateLeft: 'clamp',
              extrapolateRight: 'clamp',
            });
            return (
              <div
                key={idx}
                style={{
                  opacity: t,
                  transform: `translateY(${(1 - t) * 24}px) scale(${0.92 + 0.08 * t})`,
                  width: 280,
                  padding: '24px 18px 22px',
                  borderRadius: 24,
                  background: 'rgba(20, 30, 52, 0.62)',
                  border: '2px solid rgba(245, 199, 107, 0.68)',
                  boxShadow: '0 10px 30px rgba(0,0,0,0.28)',
                }}
              >
                <div
                  style={{
                    fontSize: 44,
                    fontWeight: 700,
                    color: GOLD,
                    lineHeight: 1.4,
                    paddingTop: 4,
                  }}
                >
                  {p.label}
                </div>
                <div
                  style={{
                    fontSize: 25,
                    fontWeight: 500,
                    color: 'rgba(255,244,220,0.92)',
                    lineHeight: 1.45,
                    marginTop: 4,
                  }}
                >
                  {p.sub}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </AbsoluteFill>
  );
};

const S5: React.FC<{ sc: TLScene }> = ({ sc }) => {
  const f = useStoryFrame();
  const g = sc.startFrame + f;
  const dur = sc.endFrame - sc.startFrame;
  const cues = localCues(sc);

  // Tilt up into warm blue sky for the 3 manners → tilt smoothly back down to warm dusk community
  const cam = camAt(
    [
      { f: 0, cx: 1540, cy: 950, z: 1.12 },
      { f: 58, cx: 1560, cy: -680, z: 0.85 },
      { f: 205, cx: 1590, cy: -720, z: 0.85 },
      { f: 278, cx: 1560, cy: 865, z: 0.88 },
      { f: dur, cx: 1590, cy: 875, z: 0.94 },
    ],
    f,
  );
  const dusk = interpolate(f, [215, 360], [0, 0.85], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });
  const lastCue = cues[cues.length - 1];
  const endStart = Math.max(440, Math.min(dur - 50, (lastCue?.endFrame ?? dur - 56) + 4));
  const blur = interpolate(f, [endStart, endStart + 22], [0, 14], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

  // Warm, polite community walking peacefully at dusk (clearly visible when camera tilts back down at f=278)
  const duskActors: Actor[] = [
    // Mother & child strolling together left → right in mid lane
    {
      track: { spec: ADULT, x0: 1080, facing0: 1, acts: [{ type: 'walk', start: 230, to: 2150, style: STROLL }] },
      outfit: 'hijab',
      seed: 12,
      lane: fixedLane('mid'),
    },
    {
      track: { spec: CHILD, x0: 990, facing0: 1, acts: [{ type: 'walk', start: 234, to: 2060, style: STROLL }] },
      outfit: 'plain',
      pack: '#B8443A',
      seed: 13,
      lane: fixedLane('mid'),
    },
    // Polite neighbor strolling right → left in back lane, nodding warmly as they pass
    {
      track: {
        spec: ADULT,
        x0: 2040,
        facing0: -1,
        acts: [
          { type: 'walk', start: 235, to: 1120, style: STROLL },
          { type: 'nod', start: 335, dur: 46, amount: 15 },
        ],
      },
      outfit: 'plain',
      pack: HERO_PACK,
      seed: 14,
      lane: fixedLane('back'),
    },
    // Another neighbor strolling calmly in front lane
    {
      track: { spec: ADULT, x0: 2180, facing0: -1, acts: [{ type: 'walk', start: 295, to: 1250, style: STROLL }] },
      outfit: 'plain',
      seed: 15,
      lane: fixedLane('front'),
    },
  ];

  return (
    <AbsoluteFill style={{ opacity: sceneFade(f, false) }}>
      <Stage cam={cam} frame={g} dusk={dusk} blur={blur}>
        {f >= 210 ? drawActors(duskActors, f, g) : null}
      </Stage>
      <Birds f={f} />
      <SkyMannersPanel f={f} />
      <StoryTitle
        line1="เรื่องเล็กๆ จากใจ"
        line2="ทำให้สังคมน่าอยู่"
        quote={false}
        frame={f}
        at={278}
        out={endStart - 16}
      />
      {f < endStart ? <StoryCaption cues={cues} frame={f} brand={BRAND} /> : null}
      <EndCard frame={f} start={endStart + 6} title={BRAND} sub="มารยาทเล็กๆ จากใจ" />
    </AbsoluteFill>
  );
};

// ---------------------------------------------------------------------------
// Composition
// ---------------------------------------------------------------------------
export const Manners: React.FC<Partial<MannersProps> & Record<string, unknown>> = (props) => {
  const frame = useCurrentFrame();
  const scenes = (props.scenes && props.scenes.length ? props.scenes : DEFAULT_MANNERS_PROPS.scenes) as TLScene[];
  const total = (props.totalFrames as number) || DEFAULT_MANNERS_PROPS.totalFrames;
  const rays = interpolate(frame, [0, total], [0.32, 0.22]);

  // Sequences run on the real (TTS) timeline; scene bodies run in story time (LOOK48_TEMPO)
  const story = React.useMemo(() => toStoryScenes(scenes), [scenes]);
  const byId = (id: string, fallback: number) => story.find((s) => s.id === id)?.startFrame ?? fallback;
  const timing: StoryTiming = {
    s2: byId('s2_hurry', 203),
    s3: byId('s3_yield', 443),
    s4: byId('s4_thanks', 696),
  };
  const heroTrack = React.useMemo(() => makeHeroTrack(timing), [timing.s2, timing.s3, timing.s4]);
  const elderTrack = React.useMemo(() => makeElderTrack(timing), [timing.s2, timing.s3, timing.s4]);

  return (
    <AbsoluteFill style={{ backgroundColor: '#2a1a12' }}>
      <ThaiFontLoader />
      {scenes.map((real, i) => {
        const sc = story[i];
        const len = real.endFrame - real.startFrame + (i < scenes.length - 1 ? XFADE : 0);
        let node: React.ReactNode;
        if (sc.id === 's1_path') node = <S1 sc={sc} heroTrack={heroTrack} />;
        else if (sc.id === 's2_hurry') node = <S2 sc={sc} heroTrack={heroTrack} elderTrack={elderTrack} />;
        else if (sc.id === 's3_yield') node = <S3 sc={sc} heroTrack={heroTrack} elderTrack={elderTrack} />;
        else if (sc.id === 's4_thanks') node = <S4 sc={sc} heroTrack={heroTrack} elderTrack={elderTrack} />;
        else node = <S5 sc={sc} />;
        return (
          <Sequence key={sc.id} from={real.startFrame} durationInFrames={Math.max(1, len)} name={sc.id}>
            {node}
          </Sequence>
        );
      })}
      <AbsoluteFill style={{ pointerEvents: 'none', mixBlendMode: 'screen' }}>
        <LightRays
          count={7}
          color="#FFD9A0"
          intensity={rays}
          originX={0.12}
          originY={0.08}
          rotationSpeed={1.4}
          blur={22}
          seed="sil-rays"
        />
      </AbsoluteFill>
      <ParticleField count={34} seed="sil-dust" color="#FFE3B0" drift={20} size={3.6} opacity={0.6} bokehRatio={0.22} />
      <FilmGrainVignette grain={0.04} vignette={0.42} vignetteColor="#1a0d06" />
      <CornerWatermark brand="yaolok" />
    </AbsoluteFill>
  );
};
