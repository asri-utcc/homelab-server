/**
 * look-48 "Silhouette Story" — ใจที่สงบเมื่อรำลึก bonus clip:
 *   "ต้นกล้าริมทาง — ปลูกวันนี้ ผลบุญไม่หยุด"  (บุคอรี 2320 · มุสลิม 1553, อะนัส บิน มาลิก ร.ฎ.)
 *
 * Same grammar as SilhouetteThornPath (lane story → sky tilt for the hadith → tilt back down for the lesson →
 * blurred end card), new story: a man plants a sapling by the lane and walks on; a time-lapse grows it into a
 * shade tree; a child eats its fruit, birds perch, a passer-by rests. The hero runs on one global story-time track.
 */
import React from 'react';
import { AbsoluteFill, Sequence, interpolate, useCurrentFrame } from 'remotion';
import { ThaiFontLoader } from '../../components/ThaiFontLoader';
import { CornerWatermark } from '../../components/CornerWatermark';
import { FilmGrainVignette, LightRays, ParticleField } from '../../components/fx';
import {
  ADULT,
  CHILD,
  EndCard,
  Figure,
  FigureDefs,
  HadithPanel,
  LANE,
  LANE_SCALE,
  NamePill,
  STROLL,
  SoiWorld,
  StoryCaption,
  StoryTitle,
  Tree,
  WALK,
  camAt,
  poseAt,
  smooth,
  toScreen,
  toStoryScenes,
  useStoryFrame,
  walkEnd,
  type Cam,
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
export interface SilhouettePlantProps {
  fps: number;
  totalFrames: number;
  scenes: TLScene[];
}

function buildDefaultProps(): SilhouettePlantProps {
  const fps = 30;
  let cursor = 0;
  const scenes: TLScene[] = [];
  for (const sc of rawScript.scenes as Array<{ id: string; narration: string; subtitles: Array<{ text: string; highlight?: string }> }>) {
    const dur = Math.round((sc.narration.length / 12) * fps) + 20;
    const per = Math.floor((dur - 12) / sc.subtitles.length);
    const cues = sc.subtitles.map((s, i) => ({ text: s.text, highlight: s.highlight, startFrame: cursor + 8 + i * per, endFrame: cursor + 8 + (i + 1) * per }));
    scenes.push({ id: sc.id, startFrame: cursor, endFrame: cursor + dur, cues });
    cursor += dur;
  }
  return { fps, totalFrames: cursor, scenes };
}
export const DEFAULT_PLANT_PROPS: SilhouettePlantProps = buildDefaultProps();

const XFADE = 12;
const BRAND = 'ใจที่สงบเมื่อรำลึก';
const clampO = { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' } as const;
const between = (x: number, a: number, b: number) => smooth((x - a) / (b - a));

// ---------------------------------------------------------------------------
// props: sapling, growing tree, fruit, birds
// ---------------------------------------------------------------------------
const PLANT_X = 1700;
const TREE_BASE = LANE.mid + 4;
const TREE_H = 430;
const TREE_R = 200;

/** sapling with a small root ball; origin = where the roots meet the ground / the hand */
const Sapling: React.FC<{ x: number; y: number; s?: number; sway?: number }> = ({ x, y, s = 1, sway = 0 }) => (
  <g transform={`translate(${x} ${y}) scale(${s})`}>
    <ellipse cx={0} cy={4} rx={20} ry={10} fill="#6B4A32" />
    <path d={`M 0 0 Q ${4 + sway} -34 ${sway * 1.5} -70`} stroke="#6E5A30" strokeWidth={5} fill="none" strokeLinecap="round" />
    <ellipse cx={-14 + sway} cy={-44} rx={15} ry={7} fill="#7FA24D" transform={`rotate(-28 ${-14 + sway} -44)`} />
    <ellipse cx={14 + sway} cy={-56} rx={15} ry={7} fill="#93B35A" transform={`rotate(24 ${14 + sway} -56)`} />
    <ellipse cx={sway * 1.5} cy={-76} rx={10} ry={5.5} fill="#A4C265" transform={`rotate(-8 ${sway * 1.5} -76)`} />
  </g>
);

const FRUIT: Array<[number, number]> = [
  [-0.55, -0.15],
  [0.3, -0.6],
  [0.62, 0.05],
  [-0.2, 0.32],
  [0.05, -0.2],
  [-0.62, 0.3],
  [0.38, 0.35],
];

/** g: 0 = just planted … 1 = full shade tree. fruit: 0..1 */
const GrowTree: React.FC<{ g: number; fruit?: number; frame: number }> = ({ g, fruit = 0, frame }) => {
  const sway = Math.sin(frame / 22) * 2;
  if (g < 0.1) return <Sapling x={PLANT_X} y={TREE_BASE} s={1 + g * 5} sway={sway} />;
  const e = smooth((g - 0.1) / 0.9);
  const h = 70 + (TREE_H - 70) * e;
  const r = 46 + (TREE_R - 46) * e;
  const cy = TREE_BASE - h - r * 0.25;
  return (
    <g>
      <Tree x={PLANT_X} base={TREE_BASE} h={h} r={r} seed="plant" />
      {FRUIT.map(([dx, dy], i) => {
        const k = Math.max(0, Math.min(1, fruit * 1.6 - i * 0.08));
        if (k <= 0) return null;
        return (
          <g key={i} transform={`translate(${PLANT_X + dx * r} ${cy + dy * r}) scale(${k})`}>
            <circle r={15} fill="#E0883A" />
            <circle cx={-4} cy={-5} r={5} fill="#F3B56A" opacity={0.8} />
            <path d="M 0 -15 q 3 -8 9 -9" stroke="#5E7A35" strokeWidth={3} fill="none" />
          </g>
        );
      })}
    </g>
  );
};

const PerchBird: React.FC<{ x: number; y: number; flip?: boolean; peck?: number }> = ({ x, y, flip = false, peck = 0 }) => (
  <g transform={`translate(${x} ${y}) scale(${flip ? -1 : 1} 1)`}>
    <ellipse cx={0} cy={-12} rx={17} ry={12} fill="#2F2621" />
    <path d="M -14 -12 L -34 -4 L -14 -4 Z" fill="#2F2621" />
    <g transform={`rotate(${peck * 22} 12 -20)`}>
      <circle cx={14} cy={-22} r={8} fill="#2F2621" />
      <path d="M 21 -23 L 31 -20 L 21 -18 Z" fill="#C98A3A" />
    </g>
  </g>
);

const FlyingBirds: React.FC<{ f: number; cx: number; cy: number }> = ({ f, cx, cy }) => (
  <g>
    {[0, 1, 2].map((i) => {
      const t = f / 40 + i * 2.1;
      const x = cx + Math.cos(t) * (230 + i * 40);
      const y = cy + Math.sin(t * 1.3) * (90 + i * 20) - i * 40;
      const flap = Math.sin(f / 2.6 + i * 2);
      return (
        <path
          key={i}
          d={`M ${x - 22} ${y - flap * 9} Q ${x - 11} ${y - 7 - flap * 4} ${x} ${y} Q ${x + 11} ${y - 7 - flap * 4} ${x + 22} ${y - flap * 9}`}
          stroke="#2F2621"
          strokeWidth={3.6}
          fill="none"
          strokeLinecap="round"
          opacity={0.8}
        />
      );
    })}
  </g>
);

// ---------------------------------------------------------------------------
// actors
// ---------------------------------------------------------------------------
interface Actor {
  track: Track;
  outfit: Outfit;
  cap?: boolean;
  pack?: string;
  seed: number;
  global?: boolean;
  lane: (x: number) => { y: number; s: number };
  opacity?: (f: number, x: number) => number;
  holding?: (f: number) => ((hand: V2) => React.ReactNode) | undefined;
}
const fixedLane = (k: keyof typeof LANE) => () => ({ y: LANE[k], s: LANE_SCALE[k] });

const drawActors = (actors: Actor[], f: number, g: number) =>
  actors
    .map((a) => {
      const ef = a.global ? g : f;
      const pose = poseAt(a.track, ef, a.seed);
      const { y, s } = a.lane(pose.x);
      return { a, pose, y, s, ef };
    })
    .sort((p, q) => p.y - q.y)
    .map(({ a, pose, y, s, ef }, i) => {
      const op = a.opacity ? a.opacity(ef, pose.x) : 1;
      if (op <= 0.001) return null;
      const hold = a.holding?.(ef);
      return (
        <Figure
          key={i}
          pose={pose}
          spec={a.track.spec}
          groundY={y}
          scale={s * (a.track.spec === CHILD ? 1.05 : 0.98)}
          outfit={a.outfit}
          cap={a.cap}
          backpack={a.pack}
          opacity={op}
          holding={hold ? (h) => hold(h) : undefined}
        />
      );
    });

const enterGate = (start: number) => (f: number) => 1 - smooth((f - start) / 26);

// ---------------------------------------------------------------------------
// hero track (global story time, seamless P1 → P3)
// ---------------------------------------------------------------------------
interface Timing {
  t2: number; // p2 start
  c2: number; // p2 cue "ก้มลงขุดดิน"
  c3p: number; // p2 cue "วางต้นกล้า"
  c4: number; // p2 cue "กลบดิน"
  t3: number; // p3 start
  c3: number; // p3 cue "แค่ปลูก แล้วเดินจากไป"
}
interface HeroTimes {
  track: Track;
  crouchAt: number;
  plantedAt: number;
}
function makeHero(tm: Timing): HeroTimes {
  const walk1 = { type: 'walk' as const, start: 4, to: 1612, style: STROLL, carry: true };
  const arrive = walkEnd({ spec: ADULT, x0: 640, facing0: 1, acts: [{ type: 'carry', start: 0, on: true }, walk1] }, 1);
  const crouchAt = Math.max(arrive + 10, tm.c2 - 6);
  const placeAt = Math.max(crouchAt + 26 + 16, tm.c3p + 14);
  const hold = Math.max(54, tm.c4 + 48 - (crouchAt + 26));
  const upDone = crouchAt + 26 + hold + 30;
  const leaveAt = Math.max(upDone + 36, tm.c3 - 24);
  return {
    crouchAt,
    plantedAt: placeAt,
    track: {
      spec: ADULT,
      x0: 640,
      facing0: 1,
      acts: [
        { type: 'carry', start: 0, on: true },
        walk1,
        { type: 'crouch', start: crouchAt, down: 26, hold, up: 30, reach: PLANT_X - 1612 },
        { type: 'carry', start: placeAt, on: false },
        { type: 'nod', start: upDone + 2, dur: 30, amount: 12 },
        { type: 'walk', start: leaveAt, to: 2440, style: STROLL },
      ],
    },
  };
}

const Stage: React.FC<{ cam: Cam; frame: number; dusk?: number; blur?: number; children?: React.ReactNode }> = ({ cam, frame, dusk = 0, blur = 0, children }) => {
  const keeper = (
    <Figure
      pose={poseAt({ spec: ADULT, x0: 905, facing0: 1, acts: [] }, frame, 40)}
      spec={ADULT}
      groundY={990}
      scale={0.8}
      outfit="plain"
      cap
      shadow={false}
      rimOpacity={0.55}
    />
  );
  return (
    <AbsoluteFill style={{ filter: blur > 0 ? `blur(${blur}px) brightness(${1 - blur * 0.025})` : undefined }}>
      <SoiWorld cam={cam} frame={frame} dusk={dusk} shopInterior={keeper}>
        <FigureDefs />
        {children}
      </SoiWorld>
    </AbsoluteFill>
  );
};

const sceneFade = (f: number) => interpolate(f, [0, XFADE], [0, 1], { extrapolateRight: 'clamp' });
const localCues = (sc: TLScene): StoryCue[] =>
  (sc.cues ?? []).map((c) => ({ ...c, startFrame: c.startFrame - sc.startFrame, endFrame: c.endFrame - sc.startFrame }));

const heroActor = (h: HeroTimes): Actor => ({
  track: h.track,
  outfit: 'jubah',
  cap: true,
  seed: 1,
  global: true,
  lane: fixedLane('mid'),
  opacity: (_f, x) => 1 - between(x, 2330, 2430),
  holding: (fr) => (fr < h.plantedAt ? (hand) => <Sapling x={hand[0]} y={hand[1] + 6} s={0.8} /> : undefined),
});

// ---------------------------------------------------------------------------
// P1 — walking with a sapling
// ---------------------------------------------------------------------------
const P1: React.FC<{ sc: TLScene; hero: HeroTimes }> = ({ sc, hero }) => {
  const f = useStoryFrame();
  const g = sc.startFrame + f;
  const dur = sc.endFrame - sc.startFrame;
  const cam = camAt([{ f: 0, cx: 560, cy: 830, z: 0.78 }, { f: dur, cx: 1000, cy: 850, z: 0.84 }], f);
  const actors: Actor[] = [
    heroActor(hero),
    { track: { spec: ADULT, x0: 1650, facing0: -1, acts: [{ type: 'walk', start: 20, to: 380, style: STROLL }] }, outfit: 'hijab', seed: 2, lane: fixedLane('back') },
    { track: { spec: CHILD, x0: 1720, facing0: -1, acts: [{ type: 'walk', start: 110, to: 300, style: WALK }] }, outfit: 'plain', pack: '#B8443A', seed: 3, lane: fixedLane('front') },
  ];
  const hp = poseAt(hero.track, g, 1);
  const [px, py] = toScreen(cam, hp.x, LANE.mid - 470);
  return (
    <AbsoluteFill>
      <Stage cam={cam} frame={g}>
        <Sapling x={PLANT_X} y={TREE_BASE} s={0} />
        {drawActors(actors, f, g)}
      </Stage>
      <StoryTitle series={`${BRAND} · เรื่องเล็กๆ ในซอย`} line1="ต้นกล้าริมทาง" line2="ปลูกวันนี้ ผลบุญไม่หยุด" frame={f} out={Math.min(150, dur - 30)} />
      <NamePill x={px} y={py} text="ชายคนนี้" opacity={interpolate(f, [40, 52, dur - 26, dur - 12], [0, 1, 1, 0], clampO)} />
      <StoryCaption cues={localCues(sc)} frame={f} />
    </AbsoluteFill>
  );
};

// ---------------------------------------------------------------------------
// P2 — he stops, digs, sets the sapling down
// ---------------------------------------------------------------------------
const P2: React.FC<{ sc: TLScene; hero: HeroTimes }> = ({ sc, hero }) => {
  const f = useStoryFrame();
  const g = sc.startFrame + f;
  const dur = sc.endFrame - sc.startFrame;
  const cam = camAt([{ f: 0, cx: 1500, cy: 975, z: 1.42 }, { f: dur * 0.5, cx: 1640, cy: 985, z: 1.58 }, { f: dur, cx: 1680, cy: 985, z: 1.6 }], f);
  const planted = g >= hero.plantedAt;
  const dig = between(g, hero.crouchAt + 20, hero.plantedAt - 4);
  return (
    <AbsoluteFill style={{ opacity: sceneFade(f) }}>
      <Stage cam={cam} frame={g}>
        {dig > 0 ? <ellipse cx={PLANT_X} cy={TREE_BASE + 6} rx={14 + dig * 22} ry={5 + dig * 5} fill="#5A3E2A" /> : null}
        {planted ? <Sapling x={PLANT_X} y={TREE_BASE + 2} /> : null}
        {planted ? <ellipse cx={PLANT_X} cy={TREE_BASE + 6} rx={26} ry={8} fill="#7A5638" opacity={0.9} /> : null}
        {drawActors([heroActor(hero)], f, g)}
      </Stage>
      <StoryCaption cues={localCues(sc)} frame={f} />
    </AbsoluteFill>
  );
};

// ---------------------------------------------------------------------------
// P3 — he walks on; time-lapse: sapling → shade tree with fruit
// ---------------------------------------------------------------------------
const P3: React.FC<{ sc: TLScene; hero: HeroTimes }> = ({ sc, hero }) => {
  const f = useStoryFrame();
  const g = sc.startFrame + f;
  const dur = sc.endFrame - sc.startFrame;
  const cues = localCues(sc);
  const g0 = cues[2]?.startFrame ?? dur * 0.55;
  const g1 = Math.min(dur - 10, (cues[3]?.startFrame ?? dur * 0.8) + 40);
  const grow = between(f, g0, g1);
  const prog = Math.min(1, Math.max(0, (f - g0) / Math.max(1, g1 - g0)));
  const dusk = 0.55 * (0.5 - 0.5 * Math.cos(Math.PI * 2 * 3 * prog));
  const cam = camAt([{ f: 0, cx: 1760, cy: 900, z: 1.0 }, { f: g0, cx: 1720, cy: 830, z: 0.92 }, { f: dur, cx: 1700, cy: 800, z: 0.9 }], f);
  return (
    <AbsoluteFill style={{ opacity: sceneFade(f) }}>
      <Stage cam={cam} frame={g + prog * 260} dusk={dusk}>
        <GrowTree g={grow} fruit={between(f, g1 - 30, g1 + 6)} frame={g} />
        {drawActors([heroActor(hero)], f, g)}
      </Stage>
      <StoryCaption cues={cues} frame={f} />
    </AbsoluteFill>
  );
};

// ---------------------------------------------------------------------------
// P4 — a child eats the fruit in the shade; birds; a passer-by rests
// ---------------------------------------------------------------------------
const P4: React.FC<{ sc: TLScene }> = ({ sc }) => {
  const f = useStoryFrame();
  const dur = sc.endFrame - sc.startFrame;
  const cues = localCues(sc);
  const cam = camAt([{ f: 0, cx: 1560, cy: 900, z: 1.0 }, { f: dur, cx: 1700, cy: 880, z: 1.12 }], f);
  const arriveChild = 6 + 95;
  const actors: Actor[] = [
    {
      track: {
        spec: CHILD,
        x0: 1040,
        facing0: 1,
        acts: [
          { type: 'walk', start: 6, to: 1600, style: WALK },
          { type: 'carry', start: arriveChild + 6, on: true },
          { type: 'nod', start: arriveChild + 14, dur: 70, amount: 16 },
        ],
      },
      outfit: 'plain',
      pack: '#B8443A',
      seed: 3,
      lane: fixedLane('front'),
      holding: (fr) => (fr > arriveChild + 6 ? (h) => <circle cx={h[0]} cy={h[1] - 6} r={14} fill="#E0883A" /> : undefined),
    },
    {
      track: { spec: ADULT, x0: 2380, facing0: -1, acts: [{ type: 'walk', start: 60, to: 1820, style: STROLL }, { type: 'nod', start: 60 + 140, dur: 60, amount: 12 }] },
      outfit: 'hijab',
      seed: 6,
      lane: fixedLane('back'),
    },
  ];
  const peck = Math.max(0, Math.sin(f / 5)) * (f > 60 ? 1 : 0);
  return (
    <AbsoluteFill style={{ opacity: sceneFade(f) }}>
      <Stage cam={cam} frame={f + 900}>
        <GrowTree g={1} fruit={1} frame={f} />
        <PerchBird x={PLANT_X - 70} y={TREE_BASE - TREE_H - TREE_R * 0.92} peck={peck} />
        <PerchBird x={PLANT_X + 60} y={TREE_BASE - TREE_H - TREE_R * 0.95} flip />
        {f > (cues[2]?.startFrame ?? 120) ? <FlyingBirds f={f} cx={PLANT_X} cy={TREE_BASE - TREE_H - TREE_R * 0.9} /> : null}
        {drawActors(actors, f, f)}
      </Stage>
      <StoryCaption cues={cues} frame={f} />
    </AbsoluteFill>
  );
};

// ---------------------------------------------------------------------------
// P5 — tilt up into the sky: the hadith
// ---------------------------------------------------------------------------
const SkyBirds: React.FC<{ f: number }> = ({ f }) => {
  const out: React.ReactNode[] = [];
  for (let i = 0; i < 5; i++) {
    const t = f - 110 - i * 6;
    if (t < 0) continue;
    const x = 1180 - t * 2.6 + (i % 2) * 40 + i * 26;
    const y = 1480 - t * 0.55 + (i % 3) * 34 - i * 10;
    if (x < -60) continue;
    const flap = Math.sin((t + i * 7) / 3.2);
    const w = 22 - i;
    out.push(<path key={i} d={`M ${x - w} ${y - flap * 8} Q ${x - w / 2} ${y - 6 - flap * 4} ${x} ${y} Q ${x + w / 2} ${y - 6 - flap * 4} ${x + w} ${y - flap * 8}`} stroke="#2F2621" strokeWidth={3.4} fill="none" strokeLinecap="round" opacity={0.75} />);
  }
  return (
    <svg width={1080} height={1920} style={{ position: 'absolute', inset: 0 }}>
      {out}
    </svg>
  );
};

const P5: React.FC<{ sc: TLScene; arabic: string[]; source: string; narrator: string }> = ({ sc, arabic, source, narrator }) => {
  const f = useStoryFrame();
  const dur = sc.endFrame - sc.startFrame;
  const cam = camAt([{ f: 0, cx: 1700, cy: 880, z: 1.0 }, { f: 78, cx: 2200, cy: -700, z: 0.85 }, { f: dur + XFADE * 2, cx: 2220, cy: -760, z: 0.85 }], f);
  const cues = localCues(sc);
  return (
    <AbsoluteFill style={{ opacity: sceneFade(f) }}>
      <Stage cam={cam} frame={f + 1200}>
        <GrowTree g={1} fruit={1} frame={f} />
      </Stage>
      <AbsoluteFill
        style={{
          background: 'radial-gradient(ellipse 62% 34% at 50% 36%, rgba(18,28,52,0.30), rgba(18,28,52,0) 100%)',
          opacity: interpolate(f, [30, 60, dur - 18, dur], [0, 1, 1, 0], clampO),
        }}
      />
      <SkyBirds f={f} />
      <HadithPanel frame={f} header={cues[0]?.text ?? 'ท่านนบี ﷺ กล่าวว่า'} arabic={arabic} lines={cues.slice(1)} source={source} narrator={narrator} out={dur - 18} />
    </AbsoluteFill>
  );
};

// ---------------------------------------------------------------------------
// P6 — back down at maghrib: everyone under the tree, then into the masjid; lesson; end card
// ---------------------------------------------------------------------------
const P6: React.FC<{ sc: TLScene }> = ({ sc }) => {
  const f = useStoryFrame();
  const dur = sc.endFrame - sc.startFrame;
  const cues = localCues(sc);
  const cam = camAt([{ f: 0, cx: 2220, cy: -760, z: 0.85 }, { f: 92, cx: 1900, cy: 850, z: 0.92 }, { f: dur, cx: 1960, cy: 850, z: 1.0 }], f);
  const dusk = interpolate(f, [60, 260], [0, 1], clampO);
  const lastCue = cues[cues.length - 1];
  const endStart = Math.max(330, Math.min(dur - 50, (lastCue?.endFrame ?? dur - 60) + 6));
  const blur = interpolate(f, [endStart, endStart + 22], [0, 14], clampO);
  const gateLane = (x: number) => {
    const t = between(x, 2440, 2530);
    return { y: LANE.mid - 64 * t, s: 1 - 0.07 * t };
  };
  const actors: Actor[] = [
    { track: { spec: ADULT, x0: 2900, facing0: -1, acts: [{ type: 'walk', start: 30, to: 2530, style: STROLL }] }, outfit: 'jubah', cap: true, seed: 7, lane: gateLane, opacity: enterGate(180) },
    { track: { spec: ADULT, x0: 1450, facing0: 1, acts: [{ type: 'walk', start: 100, to: 2530, style: WALK }] }, outfit: 'jubah', cap: true, seed: 1, lane: gateLane, opacity: enterGate(250) },
    { track: { spec: CHILD, x0: 1500, facing0: 1, acts: [{ type: 'walk', start: 124, to: 2530, style: WALK }] }, outfit: 'plain', cap: true, pack: '#B8443A', seed: 3, lane: gateLane, opacity: enterGate(290) },
  ];
  const moralAt = cues[3]?.startFrame ?? 110;
  return (
    <AbsoluteFill style={{ opacity: sceneFade(f) }}>
      <Stage cam={cam} frame={f + 1700} dusk={dusk} blur={blur}>
        <GrowTree g={1} fruit={1} frame={f} />
        <PerchBird x={PLANT_X - 70} y={TREE_BASE - TREE_H - TREE_R * 0.92} />
        <PerchBird x={PLANT_X + 60} y={TREE_BASE - TREE_H - TREE_R * 0.95} flip />
        {drawActors(actors, f, f)}
      </Stage>
      <StoryTitle line1="ต้นไม้ต้นเดียว" line2="ผลบุญที่ต่อเนื่อง" quote={false} frame={f} at={moralAt - 4} out={endStart - 16} />
      {f < endStart ? <StoryCaption cues={cues} frame={f} /> : null}
      <EndCard frame={f} start={endStart + 6} title={BRAND} sub="ปลูกวันนี้ ผลบุญไม่หยุด" />
    </AbsoluteFill>
  );
};

// ---------------------------------------------------------------------------
// composition
// ---------------------------------------------------------------------------
export const SilhouettePlant: React.FC<Partial<SilhouettePlantProps> & Record<string, unknown>> = (props) => {
  const frame = useCurrentFrame();
  const scenes = (props.scenes && props.scenes.length ? props.scenes : DEFAULT_PLANT_PROPS.scenes) as TLScene[];
  const total = (props.totalFrames as number) || DEFAULT_PLANT_PROPS.totalFrames;
  const story = React.useMemo(() => toStoryScenes(scenes), [scenes]);
  const find = (id: string) => story.find((s) => s.id === id);
  const p2 = find('p2_plant');
  const p3 = find('p3_years');
  const timing: Timing = {
    t2: p2?.startFrame ?? 200,
    c2: p2?.cues?.[1]?.startFrame ?? 250,
    c3p: p2?.cues?.[2]?.startFrame ?? 320,
    c4: p2?.cues?.[3]?.startFrame ?? 390,
    t3: p3?.startFrame ?? 400,
    c3: p3?.cues?.[1]?.startFrame ?? 470,
  };
  const hero = React.useMemo(() => makeHero(timing), [timing.t2, timing.c2, timing.c3p, timing.c4, timing.t3, timing.c3]);

  const h = rawScript.scenes.find((s) => s.id === 'p5_hadith') as { arabic?: string; source?: string; sourceNarrator?: string } | undefined;
  const arabicFull = h?.arabic ?? '';
  const cuts = ['فَيَأْكُلُ', 'إِلَّا'].map((w) => arabicFull.indexOf(w));
  const arabic = cuts.every((c) => c > 0) ? [arabicFull.slice(0, cuts[0]).trim(), arabicFull.slice(cuts[0], cuts[1]).trim(), arabicFull.slice(cuts[1]).trim()] : [arabicFull];
  const rays = interpolate(frame, [0, total], [0.32, 0.22]);

  return (
    <AbsoluteFill style={{ backgroundColor: '#2a1a12' }}>
      <ThaiFontLoader />
      {scenes.map((real, i) => {
        const sc = story[i];
        const len = real.endFrame - real.startFrame + (i < scenes.length - 1 ? XFADE : 0);
        let node: React.ReactNode;
        switch (sc.id) {
          case 'p1_walk':
            node = <P1 sc={sc} hero={hero} />;
            break;
          case 'p2_plant':
            node = <P2 sc={sc} hero={hero} />;
            break;
          case 'p3_years':
            node = <P3 sc={sc} hero={hero} />;
            break;
          case 'p4_eat':
            node = <P4 sc={sc} />;
            break;
          case 'p5_hadith':
            node = <P5 sc={sc} arabic={arabic} source={h?.source ?? ''} narrator={h?.sourceNarrator ?? ''} />;
            break;
          default:
            node = <P6 sc={sc} />;
        }
        return (
          <Sequence key={sc.id} from={real.startFrame} durationInFrames={Math.max(1, len)} name={sc.id}>
            {node}
          </Sequence>
        );
      })}
      <AbsoluteFill style={{ pointerEvents: 'none', mixBlendMode: 'screen' }}>
        <LightRays count={7} color="#FFD9A0" intensity={rays} originX={0.12} originY={0.08} rotationSpeed={1.4} blur={22} seed="sil-rays" />
      </AbsoluteFill>
      <ParticleField count={34} seed="sil-dust" color="#FFE3B0" drift={20} size={3.6} opacity={0.6} bokehRatio={0.22} />
      <FilmGrainVignette grain={0.04} vignette={0.42} vignetteColor="#1a0d06" />
      <CornerWatermark brand="jaisangob" />
    </AbsoluteFill>
  );
};
