/**
 * look-48 "Silhouette Story" — ใจที่สงบเมื่อรำลึก bonus clip:
 *   "กิ่งไม้หนามกลางซอย — ความดีที่ไม่มีใครเห็น"  (บุคอรี 652 · มุสลิม 1914)
 *
 * Grammar adapted from the Thai silhouette-story reels: one small everyday moment told in a warm
 * flat-vector lane → camera tilts up into the sky for the hadith → tilts back down for the lesson →
 * blurred end card. Characters are faceless silhouettes driven by the footstep-planned rig.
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
  G,
  HadithPanel,
  LANE,
  LANE_SCALE,
  NamePill,
  RUN,
  STROLL,
  SoiWorld,
  StoryCaption,
  StoryTitle,
  ThornBranch,
  WALK,
  camAt,
  poseAt,
  smooth,
  toScreen,
  toWorld,
  type Cam,
  type CamKey,
  type Outfit,
  type StoryCue,
  type Track,
  type V2,
} from '../../components/silhouette';
import rawScript from './script.json';

// ---------------------------------------------------------------------------
// props (timeline.json from motion-studio tts)
// ---------------------------------------------------------------------------
interface TLScene {
  id: string;
  startFrame: number;
  endFrame: number;
  cues?: StoryCue[];
}
export interface ThornPathProps {
  fps: number;
  totalFrames: number;
  scenes: TLScene[];
}

function buildDefaultProps(): ThornPathProps {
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
export const DEFAULT_THORN_PROPS: ThornPathProps = buildDefaultProps();

const XFADE = 12;

// ---------------------------------------------------------------------------
// actors
// ---------------------------------------------------------------------------
interface Actor {
  track: Track;
  outfit: Outfit;
  cap?: boolean;
  pack?: string;
  seed: number;
  /** ground y + scale as a function of world x (lane changes) */
  lane: (x: number) => { y: number; s: number };
  opacity?: (f: number, x: number) => number;
  holding?: (f: number) => ((hand: V2) => React.ReactNode) | undefined;
}

const fixedLane = (k: keyof typeof LANE) => () => ({ y: LANE[k], s: LANE_SCALE[k] });
const between = (x: number, a: number, b: number) => smooth((x - a) / (b - a));

const drawActors = (actors: Actor[], f: number) =>
  actors
    .map((a) => {
      const pose = poseAt(a.track, f, a.seed);
      const { y, s } = a.lane(pose.x);
      return { a, pose, y, s };
    })
    .sort((p, q) => p.y - q.y)
    .map(({ a, pose, y, s }, i) => {
      const op = a.opacity ? a.opacity(f, pose.x) : 1;
      if (op <= 0.001) return null;
      const hold = a.holding?.(f);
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

/** fade + shrink into the masjid gate */
const enterGate = (start: number) => (f: number) => 1 - smooth((f - start) / 26);

// ---------------------------------------------------------------------------
// scene 3 hero track is shared with scene 4 (the branch must rest where it was put down)
// ---------------------------------------------------------------------------
const S3_PICK = 98;
const S3_RELEASE = 242;
const S3_HERO: Track = {
  spec: ADULT,
  x0: 1250,
  facing0: 1,
  acts: [
    { type: 'walk', start: 0, to: 1612, style: WALK },
    { type: 'nod', start: 58, dur: 42, amount: 18 },
    { type: 'crouch', start: 70, down: 28, hold: 24, up: 30, reach: 88 },
    { type: 'carry', start: S3_PICK, on: true },
    { type: 'walk', start: 154, to: 1880, style: WALK, carry: true },
    { type: 'crouch', start: 220, down: 22, hold: 12, up: 26, reach: 80 },
    { type: 'carry', start: S3_RELEASE, on: false },
  ],
};
const s3Lane = (x: number) => {
  const t = between(x, 1640, 1870);
  return { y: LANE.mid + (1052 - LANE.mid) * t, s: 1 - 0.05 * t };
};
const branchRot = (f: number) => (f < 200 ? 4 + (-10 - 4) * smooth((f - S3_PICK) / 30) : -10 + 13 * smooth((f - 214) / 26));
const GROUND_BRANCH: V2 = [1700, LANE.mid + 8];
const PLACED_BRANCH: V2 = (() => {
  const p = poseAt(S3_HERO, S3_RELEASE);
  const { y, s } = s3Lane(p.x);
  const w = toWorld(p, p.arms[0].end, y, s * 0.98);
  return [w[0], w[1] + 12 * s];
})();

// ---------------------------------------------------------------------------
// shared scene frame
// ---------------------------------------------------------------------------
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
      cap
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

const sceneFade = (f: number, first: boolean) => (first ? 1 : interpolate(f, [0, XFADE], [0, 1], { extrapolateRight: 'clamp' }));
const localCues = (sc: TLScene): StoryCue[] =>
  (sc.cues ?? []).map((c) => ({ ...c, startFrame: c.startFrame - sc.startFrame, endFrame: c.endFrame - sc.startFrame }));

// ---------------------------------------------------------------------------
// S1 — the lane, the man on his way to the masjid
// ---------------------------------------------------------------------------
const S1: React.FC<{ sc: TLScene }> = ({ sc }) => {
  const f = useCurrentFrame();
  const cam = camAt([{ f: 0, cx: 520, cy: 830, z: 0.74 }, { f: 290, cx: 1060, cy: 840, z: 0.8 }], f);
  const hero: Actor = {
    track: { spec: ADULT, x0: -150, facing0: 1, acts: [{ type: 'walk', start: 8, to: 1500, style: WALK }] },
    outfit: 'jubah',
    cap: true,
    seed: 1,
    lane: fixedLane('mid'),
  };
  const actors: Actor[] = [
    hero,
    { track: { spec: ADULT, x0: 1750, facing0: -1, acts: [{ type: 'walk', start: 30, to: 500, style: STROLL }] }, outfit: 'hijab', seed: 2, lane: fixedLane('back') },
    { track: { spec: CHILD, x0: 1900, facing0: -1, acts: [{ type: 'walk', start: 180, to: 300, style: RUN }] }, outfit: 'plain', pack: '#B8443A', seed: 3, lane: fixedLane('front') },
    { track: { spec: CHILD, x0: 2060, facing0: -1, acts: [{ type: 'walk', start: 192, to: 400, style: RUN }] }, outfit: 'plain', pack: '#3C64A8', seed: 4, lane: fixedLane('front') },
  ];
  const hp = poseAt(hero.track, f, 1);
  const [px, py] = toScreen(cam, hp.x, LANE.mid - 470);
  const cues = localCues(sc);
  return (
    <AbsoluteFill>
      <Stage cam={cam} frame={f}>{drawActors(actors, f)}</Stage>
      <StoryTitle series="ใจที่สงบเมื่อรำลึก · เรื่องเล็กๆ ในซอย" line1="ระหว่างทางไปมัสยิด" line2="กิ่งไม้หนามกลางซอย" frame={f} out={150} />
      <NamePill x={px} y={py} text="ชายคนนี้" opacity={interpolate(f, [40, 52, 220, 232], [0, 1, 1, 0], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' })} />
      <StoryCaption cues={cues} frame={f} />
    </AbsoluteFill>
  );
};

// ---------------------------------------------------------------------------
// S2 — a thorny branch falls; passers-by step around it
// ---------------------------------------------------------------------------
const S2: React.FC<{ sc: TLScene }> = ({ sc }) => {
  const f = useCurrentFrame();
  const cam = camAt([{ f: 0, cx: 1690, cy: 940, z: 1.28 }, { f: 280, cx: 1720, cy: 960, z: 1.4 }], f);
  // fall: 24 → 42, small bounce to 54
  const t = smooth((f - 24) / 18);
  const fallT = Math.min(1, Math.max(0, (f - 24) / 18));
  const by = f < 42 ? 470 + (GROUND_BRANCH[1] - 470) * fallT * fallT : GROUND_BRANCH[1] - 14 * Math.max(0, Math.sin(Math.PI * Math.min(1, (f - 42) / 12))) * Math.exp(-(f - 42) / 14);
  const bx = 1770 + (GROUND_BRANCH[0] - 1770) * t;
  const brot = f < 42 ? -60 + 64 * fallT : 4;
  const leaves = Array.from({ length: 6 }).map((_, i) => {
    const lf = f - 26 - i * 5;
    if (lf < 0) return null;
    const ly = 520 + lf * (3.2 + i * 0.3);
    if (ly > LANE.mid + 20) return null;
    const lx = 1700 + (i - 3) * 50 + Math.sin(lf / (8 + i)) * 40;
    return <ellipse key={i} cx={lx} cy={ly} rx={10} ry={4.5} fill={i % 2 ? '#7A8F45' : '#B08A3A'} transform={`rotate(${lf * (6 + i)} ${lx} ${ly})`} />;
  });
  const detour = (x: number) => {
    const b = Math.max(0, 1 - Math.abs(x - 1700) / 300);
    const k = smooth(b * 1.7);
    return { y: LANE.mid + 58 * k, s: 1 + 0.05 * k };
  };
  const actors: Actor[] = [
    { track: { spec: ADULT, x0: 2260, facing0: -1, acts: [{ type: 'walk', start: 140, to: 1050, style: WALK }] }, outfit: 'plain', seed: 5, lane: detour },
    {
      track: {
        spec: ADULT,
        x0: 1150,
        facing0: 1,
        acts: [
          { type: 'walk', start: 112, to: 2350, style: STROLL },
          { type: 'nod', start: 214, dur: 44, amount: 14 },
        ],
      },
      outfit: 'hijab',
      seed: 6,
      lane: fixedLane('back'),
    },
  ];
  return (
    <AbsoluteFill style={{ opacity: sceneFade(f, false) }}>
      <Stage cam={cam} frame={f + 300}>
        {leaves}
        {f >= 24 ? <ThornBranch x={bx} y={by} rot={brot} /> : null}
        {drawActors(actors, f)}
      </Stage>
      <StoryCaption cues={localCues(sc)} frame={f} />
    </AbsoluteFill>
  );
};

// ---------------------------------------------------------------------------
// S3 — he stops, picks it up carefully, puts it by the hedge
// ---------------------------------------------------------------------------
const S3: React.FC<{ sc: TLScene }> = ({ sc }) => {
  const f = useCurrentFrame();
  const cam = camAt(
    [
      { f: 0, cx: 1520, cy: 975, z: 1.55 },
      { f: 70, cx: 1640, cy: 985, z: 1.62 },
      { f: 150, cx: 1665, cy: 985, z: 1.62 },
      { f: 240, cx: 1820, cy: 960, z: 1.55 },
    ],
    f,
  );
  const hero: Actor = {
    track: S3_HERO,
    outfit: 'jubah',
    cap: true,
    seed: 1,
    lane: s3Lane,
    holding: (fr) =>
      fr >= S3_PICK && fr < S3_RELEASE
        ? (h) => <ThornBranch x={h[0]} y={h[1] + 12} rot={branchRot(fr)} />
        : undefined,
  };
  const hp = poseAt(S3_HERO, f, 1);
  const [px, py] = toScreen(cam, hp.x, LANE.mid - 470);
  return (
    <AbsoluteFill style={{ opacity: sceneFade(f, false) }}>
      <Stage cam={cam} frame={f + 570}>
        {f < S3_PICK ? <ThornBranch x={GROUND_BRANCH[0]} y={GROUND_BRANCH[1]} rot={4} /> : null}
        {f >= S3_RELEASE ? <ThornBranch x={PLACED_BRANCH[0]} y={PLACED_BRANCH[1]} rot={3} /> : null}
        {drawActors([hero], f)}
      </Stage>
      <NamePill x={px} y={py} text="ชายคนนี้" opacity={interpolate(f, [8, 18, 56, 66], [0, 1, 1, 0], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' })} />
      <StoryCaption cues={localCues(sc)} frame={f} />
    </AbsoluteFill>
  );
};

// ---------------------------------------------------------------------------
// S4 — nobody saw; children run past safely
// ---------------------------------------------------------------------------
const S4: React.FC<{ sc: TLScene; prevLen?: number }> = ({ sc, prevLen = 246 }) => {
  const f = useCurrentFrame();
  const heroTrack: Track = {
    ...S3_HERO,
    acts: [...S3_HERO.acts, { type: 'walk', start: Math.max(prevLen + 26, 284), to: 2420, style: WALK }],
  };
  const cam = camAt(
    [
      { f: 0, cx: 1880, cy: 920, z: 1.05 },
      { f: 110, cx: 2040, cy: 905, z: 1.0 },
      { f: 250, cx: 2380, cy: 880, z: 0.92 },
    ],
    f,
  );
  const actors: Actor[] = [
    {
      track: { ...heroTrack, acts: heroTrack.acts.map((a) => ({ ...a, start: a.start - prevLen })) },
      outfit: 'jubah',
      cap: true,
      seed: 1,
      lane: (x: number) => (x <= 1880 ? s3Lane(x) : { y: 1052, s: 0.95 }),
    },
    { track: { spec: CHILD, x0: 1120, facing0: 1, acts: [{ type: 'walk', start: 108, to: 3400, style: RUN }] }, outfit: 'plain', pack: '#B8443A', seed: 3, lane: fixedLane('mid') },
    { track: { spec: CHILD, x0: 980, facing0: 1, acts: [{ type: 'walk', start: 120, to: 3400, style: RUN }] }, outfit: 'plain', pack: '#3C64A8', seed: 4, lane: fixedLane('front') },
  ];
  return (
    <AbsoluteFill style={{ opacity: sceneFade(f, false) }}>
      <Stage cam={cam} frame={f + 830}>
        <ThornBranch x={PLACED_BRANCH[0]} y={PLACED_BRANCH[1]} rot={3} />
        {drawActors(actors, f)}
      </Stage>
      <StoryCaption cues={localCues(sc)} frame={f} />
    </AbsoluteFill>
  );
};

// ---------------------------------------------------------------------------
// S5 — tilt up into the sky: the hadith
// ---------------------------------------------------------------------------
const Birds: React.FC<{ f: number }> = ({ f }) => {
  const out: React.ReactNode[] = [];
  for (let i = 0; i < 5; i++) {
    const t = f - 110 - i * 6;
    if (t < 0) continue;
    const x = 1180 - t * 2.6 + (i % 2) * 40 + i * 26;
    const y = 1480 - t * 0.55 + (i % 3) * 34 - i * 10;
    if (x < -60) continue;
    const flap = Math.sin((t + i * 7) / 3.2);
    const w = 22 - i;
    out.push(
      <path key={i} d={`M ${x - w} ${y - flap * 8} Q ${x - w / 2} ${y - 6 - flap * 4} ${x} ${y} Q ${x + w / 2} ${y - 6 - flap * 4} ${x + w} ${y - flap * 8}`} stroke="#2F2621" strokeWidth={3.4} fill="none" strokeLinecap="round" opacity={0.75} />,
    );
  }
  return (
    <svg width={1080} height={1920} style={{ position: 'absolute', inset: 0 }}>
      {out}
    </svg>
  );
};

const S5: React.FC<{ sc: TLScene; arabic: string[]; source: string; narrator: string }> = ({ sc, arabic, source, narrator }) => {
  const f = useCurrentFrame();
  const dur = sc.endFrame - sc.startFrame;
  const cam = camAt([{ f: 0, cx: 2380, cy: 880, z: 0.92 }, { f: 78, cx: 2880, cy: -700, z: 0.85 }, { f: dur + XFADE, cx: 2900, cy: -760, z: 0.85 }], f);
  const cues = localCues(sc);
  return (
    <AbsoluteFill style={{ opacity: sceneFade(f, false) }}>
      <Stage cam={cam} frame={f + 1070} />
      <AbsoluteFill
        style={{
          background: 'radial-gradient(ellipse 62% 34% at 50% 36%, rgba(18,28,52,0.30), rgba(18,28,52,0) 100%)',
          opacity: interpolate(f, [30, 60, dur - 18, dur], [0, 1, 1, 0], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' }),
        }}
      />
      <Birds f={f} />
      <HadithPanel frame={f} header={cues[0]?.text ?? 'ท่านนบี ﷺ กล่าวว่า'} arabic={arabic} lines={cues.slice(1)} source={source} narrator={narrator} out={dur - 18} />
    </AbsoluteFill>
  );
};

// ---------------------------------------------------------------------------
// S6 — back down at maghrib: everyone walks into the masjid; the lesson; end card
// ---------------------------------------------------------------------------
const S6: React.FC<{ sc: TLScene }> = ({ sc }) => {
  const f = useCurrentFrame();
  const dur = sc.endFrame - sc.startFrame;
  const cues = localCues(sc);
  const cam = camAt([{ f: 0, cx: 2900, cy: -760, z: 0.85 }, { f: 92, cx: 2640, cy: 840, z: 0.9 }, { f: dur, cx: 2620, cy: 850, z: 0.99 }], f);
  const dusk = interpolate(f, [60, 260], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });
  const lastCue = cues[cues.length - 1];
  const endStart = Math.max(330, Math.min(dur - 50, (lastCue?.endFrame ?? dur - 60) + 6));
  const blur = interpolate(f, [endStart, endStart + 22], [0, 14], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });
  const gateLane = (x: number) => {
    const t = between(x, 2440, 2530);
    return { y: 1046 - 34 * t, s: 0.93 - 0.06 * t };
  };
  const actors: Actor[] = [
    { track: { spec: ADULT, x0: 2300, facing0: 1, acts: [{ type: 'walk', start: 84, to: 2530, style: WALK }] }, outfit: 'jubah', cap: true, seed: 1, lane: gateLane, opacity: enterGate(134) },
    { track: { spec: ADULT, x0: 3150, facing0: -1, acts: [{ type: 'walk', start: 40, to: 2530, style: STROLL }] }, outfit: 'jubah', cap: true, seed: 7, lane: gateLane, opacity: enterGate(202) },
    { track: { spec: CHILD, x0: 1950, facing0: 1, acts: [{ type: 'walk', start: 104, to: 2530, style: WALK }] }, outfit: 'plain', cap: true, pack: '#B8443A', seed: 3, lane: gateLane, opacity: enterGate(266) },
    { track: { spec: CHILD, x0: 1860, facing0: 1, acts: [{ type: 'walk', start: 116, to: 2530, style: WALK }] }, outfit: 'plain', cap: true, pack: '#3C64A8', seed: 4, lane: gateLane, opacity: enterGate(286) },
  ];
  const moralAt = cues[2]?.startFrame ?? 96;
  return (
    <AbsoluteFill style={{ opacity: sceneFade(f, false) }}>
      <Stage cam={cam} frame={f + 1610} dusk={dusk} blur={blur}>
        <ThornBranch x={PLACED_BRANCH[0]} y={PLACED_BRANCH[1]} rot={3} />
        {drawActors(actors, f)}
      </Stage>
      <StoryTitle line1="ความดีที่ไม่มีใครเห็น" line2="อัลลอฮ์ทรงเห็นเสมอ" quote={false} frame={f} at={moralAt - 4} out={endStart - 16} />
      {f < endStart ? <StoryCaption cues={cues} frame={f} /> : null}
      <EndCard frame={f} start={endStart + 6} title="ใจที่สงบเมื่อรำลึก" sub="ความดีที่ไม่มีใครเห็น" />
    </AbsoluteFill>
  );
};

// ---------------------------------------------------------------------------
// composition
// ---------------------------------------------------------------------------
export const ThornPath: React.FC<Partial<ThornPathProps> & Record<string, unknown>> = (props) => {
  const frame = useCurrentFrame();
  const scenes = (props.scenes && props.scenes.length ? props.scenes : DEFAULT_THORN_PROPS.scenes) as TLScene[];
  const total = (props.totalFrames as number) || DEFAULT_THORN_PROPS.totalFrames;
  const s5 = rawScript.scenes.find((s) => s.id === 's5_hadith') as { arabic?: string; source?: string; sourceNarrator?: string } | undefined;
  const arabicFull = s5?.arabic ?? '';
  const cuts = ['وَجَدَ', 'فَأَخَّرَهُ'].map((w) => arabicFull.indexOf(w));
  const arabic =
    cuts.every((c) => c > 0)
      ? [arabicFull.slice(0, cuts[0]).trim(), arabicFull.slice(cuts[0], cuts[1]).trim(), arabicFull.slice(cuts[1]).trim()]
      : [arabicFull];
  const comps: Array<React.FC<{ sc: TLScene }>> = [S1, S2, S3, S4];
  const rays = interpolate(frame, [0, total], [0.32, 0.22]);
  return (
    <AbsoluteFill style={{ backgroundColor: '#2a1a12' }}>
      <ThaiFontLoader />
      {scenes.map((sc, i) => {
        const from = sc.startFrame;
        const len = sc.endFrame - sc.startFrame + (i < scenes.length - 1 ? XFADE : 0);
        let node: React.ReactNode;
        if (sc.id === 's5_hadith') node = <S5 sc={sc} arabic={arabic} source={s5?.source ?? ''} narrator={s5?.sourceNarrator ?? ''} />;
        else if (sc.id === 's6_moral') node = <S6 sc={sc} />;
        else if (sc.id === 's4_unseen') {
          const prev = scenes[i - 1];
          node = <S4 sc={sc} prevLen={prev ? prev.endFrame - prev.startFrame : 246} />;
        } else {
          const C = comps[i] ?? S1;
          node = <C sc={sc} />;
        }
        return (
          <Sequence key={sc.id} from={from} durationInFrames={Math.max(1, len)} name={sc.id}>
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


