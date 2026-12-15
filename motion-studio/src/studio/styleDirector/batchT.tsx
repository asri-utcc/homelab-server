import React from 'react';
import { AbsoluteFill, interpolate } from 'remotion';
import { THAI_FONT_FAMILY } from '../../components/ThaiFontLoader';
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
  LOOK48_TEMPO,
  NamePill,
  RUN,
  STROLL,
  SoiWorld,
  StoryTitle,
  ThornBranch,
  WALK,
  camAt,
  poseAt,
  smooth,
  toScreen,
  toWorld,
  type Cam,
  type Outfit,
  type StoryCue,
  type Track,
  type V2,
} from '../../components/silhouette';
import { PropShadow, StoryProp, beatFrames, hasStoryProps, scenePropsOf } from '../../components/storyprops';
import type { StudioScene } from '../types';
import { STAGE_H, STAGE_W, sceneTexts } from './kit';
import type { StyleDirectorDef, StyleShotArgs } from './types';

// ============================================================================
// BATCH T — look-48: Silhouette Story (เรื่องเล่าตัวละครเงา)
// Faceless round-headed silhouette characters walking with foot-locked footstep
// planning through the continuous golden-hour SoiWorld lane, tilting up to a
// blue sky for hadith/key quotes, and tilting down at maghrib dusk for the moral.
// ============================================================================

type SilPropKind = 'branch' | 'parcel' | 'lantern' | 'book' | 'bag';

const RELIGIOUS_RE =
  /(อิสลาม|หะดีษ|อัลกุรอาน|อัลลอฮ์|นบี|มัสยิด|ละหมาด|ดุอา|ซุนนะฮ์|เศาะดะเกาะฮ์|รอมฎอน|อุมเราะฮ์|ฮัจญ์|islam|hadith|quran|masjid|allah|sunnah)/i;

function sceneHaystack(scene: StudioScene): string {
  const t = sceneTexts(scene);
  return [
    t.badge,
    t.title,
    t.subtitle,
    scene.narration || '',
    scene.source || '',
    scene.arabic || '',
    scene.quote?.text || '',
    scene.quote?.author || '',
    ...t.bullets,
  ].join(' ');
}

function isIslamicScene(scene: StudioScene): boolean {
  if (scene.arabic || scene.source) return true;
  return RELIGIOUS_RE.test(sceneHaystack(scene));
}

/** build_props marks non-religious clips so the soi shows a town hall instead of the masjid */
function isSecular(scene: StudioScene): boolean {
  return scene.worldTheme === 'secular';
}

function inferPropKind(scene: StudioScene): SilPropKind {
  const dir = scene.direction as { prop?: string; props?: string[]; action?: string } | undefined;
  const raw = [dir?.prop || '', ...(dir?.props || []), dir?.action || '', sceneHaystack(scene)].join(' ').toLowerCase();
  if (/(lantern|แสง|ตะเกียง|ไฟ|กลางคืน|ความมืด|สว่าง|รุ่งอรุณ|หัวใจ)/.test(raw)) return 'lantern';
  if (/(parcel|gift|box|ของขวัญ|กล่อง|อาหาร|แบ่งปัน|ช่วยเหลือ|ทาน|บริจาค|ซะกาต|เศาะดะเกาะฮ์)/.test(raw)) return 'parcel';
  if (/(book|หนังสือ|อ่าน|ความรู้|เรียน|คัมภีร์|กุรอาน|บันทึก|ประวัติ)/.test(raw)) return 'book';
  if (/(bag|กระเป๋า|เงิน|ทรัพย์|ตลาด|ซื้อ|ของ|เดินทาง|ภาระ)/.test(raw)) return 'bag';
  return 'branch';
}

const SilProp: React.FC<{ kind: SilPropKind; x: number; y: number; rot?: number; s?: number }> = ({
  kind,
  x,
  y,
  rot = 0,
  s = 1,
}) => {
  if (kind === 'branch') return <ThornBranch x={x} y={y} rot={rot} s={s} />;
  if (kind === 'parcel') {
    return (
      <g transform={`translate(${x} ${y}) rotate(${rot}) scale(${s})`}>
        <rect x={-32} y={-44} width={64} height={46} rx={6} fill="#9C5B35" stroke="#3A2014" strokeWidth={2.5} />
        <rect x={-32} y={-44} width={64} height={12} rx={4} fill="#B67042" />
        <rect x={-5} y={-44} width={10} height={46} fill="#F2C86A" />
        <path d="M 0 -44 C -14 -58 -22 -44 -2 -42 M 0 -44 C 14 -58 22 -44 2 -42" stroke="#F2C86A" strokeWidth={3.5} fill="none" />
      </g>
    );
  }
  if (kind === 'lantern') {
    return (
      <g transform={`translate(${x} ${y}) rotate(${rot}) scale(${s})`}>
        <circle cx={0} cy={-26} r={44} fill="#FFE08A" opacity={0.28} />
        <path d="M -14 -48 L 14 -48 L 18 -10 L -18 -10 Z" fill="#F8D878" stroke="#3A2014" strokeWidth={2.5} />
        <rect x={-18} y={-54} width={36} height={8} rx={3} fill="#4D2E1D" />
        <rect x={-20} y={-10} width={40} height={8} rx={3} fill="#4D2E1D" />
        <path d="M -8 -54 Q 0 -68 8 -54" stroke="#4D2E1D" strokeWidth={3} fill="none" />
      </g>
    );
  }
  if (kind === 'book') {
    return (
      <g transform={`translate(${x} ${y}) rotate(${rot}) scale(${s})`}>
        <rect x={-30} y={-34} width={60} height={38} rx={4} fill="#2F6E5E" stroke="#1E3F37" strokeWidth={2.5} />
        <rect x={-24} y={-30} width={48} height={30} rx={2} fill="none" stroke="#E8C76A" strokeWidth={1.8} />
        <rect x={-30} y={-6} width={60} height={8} rx={2} fill="#F3E6CE" />
      </g>
    );
  }
  return (
    <g transform={`translate(${x} ${y}) rotate(${rot}) scale(${s})`}>
      <path d="M -22 -36 Q -28 -6 -16 0 L 16 0 Q 28 -6 22 -36 Z" fill="#A97448" stroke="#3A2014" strokeWidth={2.5} />
      <rect x={-12} y={-40} width={24} height={8} rx={3} fill="#F2C86A" />
      <path d="M -14 -40 Q -6 -52 0 -42 Q 6 -52 14 -40" fill="#A97448" stroke="#3A2014" strokeWidth={2} />
    </g>
  );
};

interface Actor {
  track: Track;
  outfit: Outfit;
  cap?: boolean;
  pack?: string;
  seed: number;
  lane: (x: number) => { y: number; s: number };
  opacity?: (f: number, x: number) => number;
  holding?: (f: number) => ((hand: V2) => React.ReactNode) | undefined;
}

const fixedLane = (k: keyof typeof LANE) => () => ({ y: LANE[k], s: LANE_SCALE[k] });
const between = (x: number, a: number, b: number) => smooth((x - a) / Math.max(1, b - a));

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

const Stage: React.FC<{
  cam: Cam;
  frame: number;
  dusk?: number;
  blur?: number;
  shopkeeper?: boolean;
  secular?: boolean;
  children?: React.ReactNode;
}> = ({ cam, frame, dusk = 0, blur = 0, shopkeeper = true, secular = false, children }) => {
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
      <SoiWorld cam={cam} frame={frame} dusk={dusk} shopInterior={keeper} secular={secular}>
        <FigureDefs />
        {children}
      </SoiWorld>
    </AbsoluteFill>
  );
};

const Atmosphere: React.FC<{ frame: number; dusk?: number; seed: string }> = ({ frame, dusk = 0, seed }) => (
  <>
    <AbsoluteFill style={{ pointerEvents: 'none', mixBlendMode: 'screen' }}>
      <LightRays
        count={7}
        color="#FFD9A0"
        intensity={0.3 - dusk * 0.14}
        originX={0.12}
        originY={0.08}
        rotationSpeed={1.3}
        blur={22}
        seed={`sil-rays-${seed}`}
      />
    </AbsoluteFill>
    <ParticleField count={28} seed={`sil-dust-${seed}`} color="#FFE3B0" drift={18} size={3.4} opacity={0.56} bokehRatio={0.22} />
    <FilmGrainVignette grain={0.04} vignette={0.42} vignetteColor="#1a0d06" />
  </>
);

const Birds: React.FC<{ f: number }> = ({ f }) => {
  const out: React.ReactNode[] = [];
  for (let i = 0; i < 5; i++) {
    const t = f - 45 - i * 6;
    if (t < 0) continue;
    const x = 1180 - t * 2.8 + (i % 2) * 40 + i * 26;
    const y = 1460 - t * 0.55 + (i % 3) * 34 - i * 10;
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
        opacity={0.75}
      />,
    );
  }
  return (
    <svg width={STAGE_W} height={STAGE_H} style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }}>
      {out}
    </svg>
  );
};

function splitTwoLines(title: string, subtitle?: string): [string, string] {
  const cleanTitle = (title || '').trim();
  const cleanSub = (subtitle || '').trim();
  if (cleanSub && cleanTitle.length <= 26) {
    return [cleanTitle, cleanSub.length > 26 ? `${cleanSub.slice(0, 25)}…` : cleanSub];
  }
  if (cleanTitle.length <= 18) return [cleanTitle, cleanSub];
  const mid = Math.floor(cleanTitle.length / 2);
  const spaceAfter = cleanTitle.indexOf(' ', mid);
  const spaceBefore = cleanTitle.lastIndexOf(' ', mid);
  const cut =
    spaceAfter > 0 && spaceAfter - mid <= 8
      ? spaceAfter
      : spaceBefore > 4
        ? spaceBefore
        : mid;
  return [cleanTitle.slice(0, cut).trim(), cleanTitle.slice(cut).trim()];
}

function splitArabicLines(raw?: string): string[] {
  const clean = (raw || '').trim();
  if (!clean) return [];
  if (clean.includes('|')) return clean.split('|').map((s) => s.trim()).filter(Boolean).slice(0, 3);
  const words = clean.split(/\s+/).filter(Boolean);
  if (words.length <= 5) return [clean];
  const nLines = words.length > 10 ? 3 : 2;
  const per = Math.ceil(words.length / nLines);
  const out: string[] = [];
  for (let i = 0; i < words.length; i += per) {
    out.push(words.slice(i, i + per).join(' '));
  }
  return out.slice(0, 3);
}

function sceneLocalCues(scene: StudioScene, dur: number): StoryCue[] {
  const baseStart = scene.startFrame || 0;
  if (Array.isArray(scene.cues) && scene.cues.length > 0) {
    return scene.cues.map((c) => ({
      text: c.text,
      highlight: c.highlight,
      startFrame: Math.max(0, c.startFrame - baseStart),
      endFrame: Math.max(10, c.endFrame - baseStart),
    }));
  }
  const t = sceneTexts(scene);
  const lines = [
    ...(scene.quote?.text ? [scene.quote.text] : []),
    ...t.bullets,
    ...(t.subtitle ? [t.subtitle] : []),
  ]
    .filter(Boolean)
    .slice(0, 3);
  const items = lines.length ? lines : [t.title || ''];
  const span = Math.max(24, Math.floor((dur - 40) / Math.max(1, items.length)));
  return items.map((text, idx) => ({
    text,
    startFrame: 42 + idx * span,
    endFrame: 42 + (idx + 1) * span,
  }));
}

// ---------------------------------------------------------------------------
// Shot 1: sil-lane-walk — golden-hour wide tracking walk down the soi + StoryTitle
// ---------------------------------------------------------------------------
const Look48LaneWalk: React.FC<StyleShotArgs> = ({ scene, sceneIndex, localFrame, durationFrames, variant = 0 }) => {
  const f = localFrame * LOOK48_TEMPO;
  const dur = Math.max(60, durationFrames * LOOK48_TEMPO);
  const islamic = isIslamicScene(scene);
  const heroOutfit: Outfit = islamic ? 'jubah' : 'plain';
  const dir = variant % 2 === 0 ? 1 : -1;
  const startX = dir === 1 ? 180 : 1480;
  const endX = dir === 1 ? 1360 : 320;
  const cam = camAt(
    [
      { f: 0, cx: dir === 1 ? 520 : 1220, cy: 830, z: 0.76 },
      { f: dur, cx: dir === 1 ? 1040 : 680, cy: 842, z: 0.84 },
    ],
    f,
  );
  const hero: Actor = {
    track: { spec: ADULT, x0: startX, facing0: dir, acts: [{ type: 'walk', start: 4, to: endX, style: WALK }] },
    outfit: heroOutfit,
    cap: islamic,
    seed: 1 + sceneIndex,
    lane: fixedLane('mid'),
  };
  const actors: Actor[] = [
    hero,
    {
      track: { spec: ADULT, x0: dir === 1 ? 1680 : 120, facing0: -dir as 1 | -1, acts: [{ type: 'walk', start: 18, to: dir === 1 ? 480 : 1380, style: STROLL }] },
      outfit: islamic ? 'hijab' : 'plain',
      seed: 2 + sceneIndex,
      lane: fixedLane('back'),
    },
    {
      track: { spec: CHILD, x0: dir === 1 ? 1820 : -60, facing0: -dir as 1 | -1, acts: [{ type: 'walk', start: Math.round(dur * 0.42), to: dir === 1 ? 260 : 1580, style: RUN }] },
      outfit: 'plain',
      pack: '#B8443A',
      seed: 3 + sceneIndex,
      lane: fixedLane('front'),
    },
  ];
  const hp = poseAt(hero.track, f, hero.seed);
  const [px, py] = toScreen(cam, hp.x, LANE.mid - 470);
  const t = sceneTexts(scene);
  const [line1, line2] = splitTwoLines(t.title, t.subtitle);
  const series = t.badge && t.badge !== 'HOOK' ? t.badge : islamic ? 'ใจที่สงบเมื่อรำลึก · เรื่องเล่าในซอย' : 'เรื่องเล่าชีวิตจริง';

  return (
    <AbsoluteFill>
      <Stage secular={isSecular(scene)} cam={cam} frame={f + sceneIndex * 240}>
        {drawActors(actors, f)}
      </Stage>
      <StoryTitle series={series} line1={line1} line2={line2 || t.badge || ''} frame={localFrame} out={Math.max(45, durationFrames - 22)} quote={Boolean(line2)} />
      {t.badge ? (
        <NamePill
          x={Math.max(170, Math.min(910, px))}
          y={Math.max(520, py)}
          text={islamic ? 'ชายคนนี้' : t.badge.slice(0, 14)}
          opacity={interpolate(localFrame, [24, 34, Math.max(50, durationFrames - 24), Math.max(60, durationFrames - 12)], [0, 1, 1, 0], {
            extrapolateLeft: 'clamp',
            extrapolateRight: 'clamp',
          })}
        />
      ) : null}
      <Atmosphere frame={localFrame} seed={`walk-${sceneIndex}`} />
    </AbsoluteFill>
  );
};

// ---------------------------------------------------------------------------
// Shot 2: sil-pause-act — hero walks up, crouches, picks up prop & moves it aside
// ---------------------------------------------------------------------------
const Look48PauseAct: React.FC<StyleShotArgs> = ({ scene, sceneIndex, localFrame, durationFrames }) => {
  const f = localFrame * LOOK48_TEMPO;
  const dur = Math.max(90, durationFrames * LOOK48_TEMPO);
  const islamic = isIslamicScene(scene);
  const propKind = inferPropKind(scene);

  const crouchStart = Math.round(dur * 0.28);
  const pickAt = crouchStart + 24;
  const walk2Start = crouchStart + 58;
  const releaseAt = Math.min(dur - 14, walk2Start + 44);

  const heroTrack: Track = {
    spec: ADULT,
    x0: 1320,
    facing0: 1,
    acts: [
      { type: 'walk', start: 0, to: 1620, style: WALK },
      { type: 'nod', start: Math.max(10, crouchStart - 12), dur: 34, amount: 18 },
      { type: 'crouch', start: crouchStart, down: 24, hold: 16, up: 22, reach: 86 },
      { type: 'carry', start: pickAt, on: true },
      { type: 'walk', start: walk2Start, to: 1860, style: WALK, carry: true },
      { type: 'carry', start: releaseAt, on: false },
    ],
  };

  const heroLane = (x: number) => {
    const t = between(x, 1640, 1860);
    return { y: LANE.mid + (1054 - LANE.mid) * t, s: 1 - 0.05 * t };
  };

  const groundProp: V2 = [1704, LANE.mid + 8];
  const placedProp: V2 = (() => {
    const p = poseAt(heroTrack, releaseAt);
    const { y, s } = heroLane(p.x);
    const w = toWorld(p, p.arms[0].end, y, s * 0.98);
    return [w[0], w[1] + 10 * s];
  })();

  const cam = camAt(
    [
      { f: 0, cx: 1560, cy: 965, z: 1.44 },
      { f: crouchStart, cx: 1660, cy: 980, z: 1.56 },
      { f: dur, cx: 1810, cy: 955, z: 1.48 },
    ],
    f,
  );

  const hero: Actor = {
    track: heroTrack,
    outfit: islamic ? 'jubah' : 'plain',
    cap: islamic,
    seed: 10 + sceneIndex,
    lane: heroLane,
    holding: (fr) =>
      fr >= pickAt && fr < releaseAt
        ? (h) => <SilProp kind={propKind} x={h[0]} y={h[1] + 10} rot={-6} s={0.95} />
        : undefined,
  };
  const passer: Actor = {
    track: { spec: ADULT, x0: 2150, facing0: -1, acts: [{ type: 'walk', start: 10, to: 1120, style: STROLL }] },
    outfit: islamic ? 'hijab' : 'plain',
    seed: 11 + sceneIndex,
    lane: fixedLane('back'),
  };

  const t = sceneTexts(scene);
  const [line1, line2] = splitTwoLines(t.title, t.subtitle);

  return (
    <AbsoluteFill>
      <Stage secular={isSecular(scene)} cam={cam} frame={f + 420 + sceneIndex * 180}>
        {f < pickAt ? <SilProp kind={propKind} x={groundProp[0]} y={groundProp[1]} rot={4} /> : null}
        {f >= releaseAt ? <SilProp kind={propKind} x={placedProp[0]} y={placedProp[1]} rot={2} /> : null}
        {drawActors([hero, passer], f)}
      </Stage>
      <StoryTitle line1={line1} line2={line2} quote={false} frame={localFrame} out={Math.max(38, durationFrames - 18)} />
      <Atmosphere frame={localFrame} seed={`act-${sceneIndex}`} />
    </AbsoluteFill>
  );
};

// ---------------------------------------------------------------------------
// Shot 3: sil-encounter — two silhouettes meet near the corner shop & share/compare
// ---------------------------------------------------------------------------
const Look48Encounter: React.FC<StyleShotArgs> = ({ scene, sceneIndex, localFrame, durationFrames }) => {
  const f = localFrame * LOOK48_TEMPO;
  const dur = Math.max(70, durationFrames * LOOK48_TEMPO);
  const islamic = isIslamicScene(scene);
  const propKind = inferPropKind(scene);
  const cam = camAt(
    [
      { f: 0, cx: 1000, cy: 905, z: 1.04 },
      { f: dur, cx: 1060, cy: 920, z: 1.16 },
    ],
    f,
  );
  const hero: Actor = {
    track: {
      spec: ADULT,
      x0: 640,
      facing0: 1,
      acts: [
        { type: 'walk', start: 0, to: 960, style: WALK, carry: true },
        { type: 'nod', start: Math.round(dur * 0.48), dur: 40, amount: 14 },
      ],
    },
    outfit: islamic ? 'jubah' : 'plain',
    cap: islamic,
    seed: 20 + sceneIndex,
    lane: fixedLane('mid'),
    holding: () => (h) => <SilProp kind={propKind} x={h[0]} y={h[1] + 8} s={0.85} />,
  };
  const friend: Actor = {
    track: {
      spec: ADULT,
      x0: 1460,
      facing0: -1,
      acts: [
        { type: 'walk', start: 8, to: 1140, style: STROLL },
        { type: 'nod', start: Math.round(dur * 0.56), dur: 38, amount: 12 },
      ],
    },
    outfit: islamic ? 'kopiah' : 'plain',
    cap: islamic,
    seed: 21 + sceneIndex,
    lane: fixedLane('mid'),
  };

  const t = sceneTexts(scene);
  const leftTag = scene.compare?.leftTitle || t.bullets[0] || '';
  const rightTag = scene.compare?.rightTitle || t.bullets[1] || '';
  const hp = poseAt(hero.track, f, hero.seed);
  const fp = poseAt(friend.track, f, friend.seed);
  const [hx, hy] = toScreen(cam, hp.x, LANE.mid - 470);
  const [fx, fy] = toScreen(cam, fp.x, LANE.mid - 470);
  const [line1, line2] = splitTwoLines(t.title, t.subtitle);

  return (
    <AbsoluteFill>
      <Stage secular={isSecular(scene)} cam={cam} frame={f + 780 + sceneIndex * 150}>
        {drawActors([hero, friend], f)}
      </Stage>
      <StoryTitle line1={line1} line2={line2} quote={false} frame={localFrame} out={Math.max(40, durationFrames - 16)} />
      {leftTag ? (
        <NamePill
          x={Math.max(180, Math.min(460, hx))}
          y={Math.max(580, hy)}
          text={leftTag.slice(0, 18)}
          opacity={interpolate(localFrame, [16, 26], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' })}
        />
      ) : null}
      {rightTag ? (
        <NamePill
          x={Math.max(620, Math.min(900, fx))}
          y={Math.max(580, fy)}
          text={rightTag.slice(0, 18)}
          opacity={interpolate(localFrame, [28, 38], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' })}
        />
      ) : null}
      <Atmosphere frame={localFrame} seed={`enc-${sceneIndex}`} />
    </AbsoluteFill>
  );
};

// ---------------------------------------------------------------------------
// Shot 4: sil-journey-steps — walk past milestones / stat / step cards in the sky
// ---------------------------------------------------------------------------
const Look48JourneySteps: React.FC<StyleShotArgs> = ({ scene, sceneIndex, localFrame, durationFrames }) => {
  const f = localFrame * LOOK48_TEMPO;
  const dur = Math.max(70, durationFrames * LOOK48_TEMPO);
  const islamic = isIslamicScene(scene);
  const cam = camAt(
    [
      { f: 0, cx: 1420, cy: 860, z: 0.88 },
      { f: dur, cx: 2140, cy: 870, z: 0.94 },
    ],
    f,
  );
  const hero: Actor = {
    track: { spec: ADULT, x0: 1180, facing0: 1, acts: [{ type: 'walk', start: 0, to: 2380, style: WALK }] },
    outfit: islamic ? 'jubah' : 'plain',
    cap: islamic,
    seed: 30 + sceneIndex,
    lane: fixedLane('mid'),
  };
  const child1: Actor = {
    track: { spec: CHILD, x0: 960, facing0: 1, acts: [{ type: 'walk', start: Math.round(dur * 0.25), to: 2680, style: RUN }] },
    outfit: 'plain',
    pack: '#3C64A8',
    seed: 31 + sceneIndex,
    lane: fixedLane('front'),
  };

  const t = sceneTexts(scene);
  const items = t.bullets.slice(0, 3);
  const statVal = scene.stat
    ? `${scene.stat.prefix ?? ''}${scene.stat.value}${scene.stat.suffix ?? ''}${scene.stat.unit ? ` ${scene.stat.unit}` : ''}`.trim()
    : '';

  return (
    <AbsoluteFill>
      <Stage secular={isSecular(scene)} cam={cam} frame={f + 1020 + sceneIndex * 140}>
        {drawActors([hero, child1], f)}
      </Stage>
      <div
        style={{
          position: 'absolute',
          top: 230,
          left: 64,
          right: 64,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          gap: 14,
          fontFamily: THAI_FONT_FAMILY,
          pointerEvents: 'none',
        }}
      >
        {statVal ? (
          <div
            style={{
              fontSize: 92,
              fontWeight: 800,
              color: '#F5C76B',
              lineHeight: 1.25,
              textShadow: '0 4px 20px rgba(30,14,6,0.65)',
              opacity: interpolate(localFrame, [4, 16], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' }),
            }}
          >
            {statVal}
          </div>
        ) : null}
        <div
          style={{
            fontSize: 56,
            fontWeight: 700,
            color: '#FFFFFF',
            textAlign: 'center',
            lineHeight: 1.38,
            paddingTop: 6,
            textShadow: '0 3px 16px rgba(30,14,6,0.6)',
            opacity: interpolate(localFrame, [2, 14], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' }),
          }}
        >
          {t.title}
        </div>
        {items.length > 0 ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginTop: 6, width: '100%', maxWidth: 860 }}>
            {items.map((item, idx) => {
              const appear = 14 + idx * Math.max(12, Math.floor((durationFrames * 0.5) / items.length));
              const op = interpolate(localFrame - appear, [0, 10], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });
              const ty = (1 - op) * 18;
              return (
                <div
                  key={idx}
                  style={{
                    opacity: op,
                    transform: `translateY(${ty.toFixed(1)}px)`,
                    background: 'rgba(30,18,12,0.72)',
                    border: '1.5px solid rgba(245,199,107,0.6)',
                    borderRadius: 18,
                    padding: '10px 22px',
                    color: '#FFF4DC',
                    fontSize: 34,
                    fontWeight: 700,
                    lineHeight: 1.42,
                    display: 'flex',
                    alignItems: 'center',
                    gap: 14,
                  }}
                >
                  <span style={{ color: '#F5C76B', fontWeight: 800 }}>0{idx + 1}</span>
                  <span>{item.length > 36 ? `${item.slice(0, 35)}…` : item}</span>
                </div>
              );
            })}
          </div>
        ) : null}
      </div>
      <Atmosphere frame={localFrame} seed={`steps-${sceneIndex}`} />
    </AbsoluteFill>
  );
};

// ---------------------------------------------------------------------------
// Shot 5: sil-sky-hadith — camera tilts UP into blue sky for hadith / key quote
// ---------------------------------------------------------------------------
const Look48SkyHadith: React.FC<StyleShotArgs> = ({ scene, sceneIndex, localFrame, durationFrames }) => {
  const dur = Math.max(60, durationFrames);
  const tiltDur = Math.min(62, Math.round(dur * 0.35));
  const cam = camAt(
    [
      { f: 0, cx: 2380, cy: 860, z: 0.9 },
      { f: tiltDur, cx: 2880, cy: -700, z: 0.85 },
      { f: dur, cx: 2900, cy: -760, z: 0.85 },
    ],
    localFrame,
  );
  const islamic = isIslamicScene(scene);
  const arabic = splitArabicLines(scene.arabic);
  const localCues = sceneLocalCues(scene, dur);
  const t = sceneTexts(scene);
  const header =
    scene.quote?.author && !islamic
      ? scene.quote.author
      : islamic
        ? localCues[0]?.text && localCues.length > 1
          ? localCues[0].text
          : 'หลักฐานและข้อคิด'
        : t.badge || t.title;
  const panelLines = localCues.length > 1 ? localCues.slice(1) : localCues;
  const source = scene.source || scene.quote?.source || (islamic ? '' : scene.quote?.author || '');
  const narrator = scene.sourceNarrator || scene.arabicMeaning || '';

  return (
    <AbsoluteFill>
      <Stage secular={isSecular(scene)} cam={cam} frame={localFrame + 1200 + sceneIndex * 100} />
      <AbsoluteFill
        style={{
          background: 'radial-gradient(ellipse 68% 42% at 50% 40%, rgba(18,28,52,0.38), rgba(18,28,52,0) 100%)',
          opacity: interpolate(localFrame, [16, 42, Math.max(46, dur - 14), dur], [0, 1, 1, 0], {
            extrapolateLeft: 'clamp',
            extrapolateRight: 'clamp',
          }),
        }}
      />
      <Birds f={localFrame} />
      <HadithPanel
        frame={localFrame}
        header={header}
        arabic={arabic}
        lines={panelLines}
        source={source}
        narrator={narrator}
        out={Math.max(40, dur - 14)}
      />
      <Atmosphere frame={localFrame} seed={`sky-${sceneIndex}`} />
    </AbsoluteFill>
  );
};

// ---------------------------------------------------------------------------
// Shot 6: sil-maghrib-moral — tilt down into maghrib dusk, masjid walk + EndCard
// ---------------------------------------------------------------------------
const Look48MaghribMoral: React.FC<StyleShotArgs> = ({ scene, sceneIndex, localFrame, durationFrames }) => {
  const f = localFrame * LOOK48_TEMPO;
  const dur = Math.max(60, durationFrames);
  const tiltDown = Math.min(54, Math.round(dur * 0.3));
  const cam = camAt(
    [
      { f: 0, cx: 2900, cy: -540, z: 0.85 },
      { f: tiltDown, cx: 2640, cy: 840, z: 0.9 },
      { f: dur, cx: 2620, cy: 850, z: 0.99 },
    ],
    localFrame,
  );
  const dusk = interpolate(localFrame, [18, Math.max(45, Math.round(dur * 0.7))], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });
  const endStart = Math.max(Math.round(dur * 0.72), dur - 44);
  const blur = interpolate(localFrame, [endStart, Math.min(dur, endStart + 18)], [0, 14], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });
  const islamic = isIslamicScene(scene);
  const gateLane = (x: number) => {
    const t = between(x, 2440, 2530);
    return { y: 1046 - 34 * t, s: 0.93 - 0.06 * t };
  };
  const enterGate = (start: number) => (fr: number) => 1 - smooth((fr - start) / 24);
  const actors: Actor[] = [
    {
      track: { spec: ADULT, x0: 2280, facing0: 1, acts: [{ type: 'walk', start: 22, to: 2530, style: WALK }] },
      outfit: islamic ? 'jubah' : 'plain',
      cap: islamic,
      seed: 40 + sceneIndex,
      lane: gateLane,
      opacity: enterGate(68),
    },
    {
      track: { spec: ADULT, x0: 3120, facing0: -1, acts: [{ type: 'walk', start: 10, to: 2530, style: STROLL }] },
      outfit: islamic ? 'jubah' : 'plain',
      cap: islamic,
      seed: 41 + sceneIndex,
      lane: gateLane,
      opacity: enterGate(96),
    },
    {
      track: { spec: CHILD, x0: 1960, facing0: 1, acts: [{ type: 'walk', start: 34, to: 2530, style: WALK }] },
      outfit: 'plain',
      cap: islamic,
      pack: '#B8443A',
      seed: 42 + sceneIndex,
      lane: gateLane,
      opacity: enterGate(126),
    },
  ];
  const t = sceneTexts(scene);
  const [line1, line2] = splitTwoLines(scene.quote?.text || t.title, t.subtitle || scene.source);

  return (
    <AbsoluteFill>
      <Stage secular={isSecular(scene)} cam={cam} frame={f + 1600} dusk={dusk} blur={blur}>
        {drawActors(actors, f)}
      </Stage>
      <StoryTitle line1={line1} line2={line2} quote={false} frame={localFrame} at={Math.max(8, tiltDown - 10)} out={Math.max(30, endStart - 10)} />
      <EndCard
        frame={localFrame}
        start={endStart + 4}
        title={islamic ? 'ใจที่สงบเมื่อรำลึก' : 'ย่อโลกมายำ'}
        sub={line1.slice(0, 26)}
      />
      <Atmosphere frame={localFrame} dusk={dusk} seed={`dusk-${sceneIndex}`} />
    </AbsoluteFill>
  );
};

// ---------------------------------------------------------------------------
// Shot 7: sil-prop-scene — the hero walks up to the scene's own AI-drawn object
// (scripts/scene_props.py), holding a topic item; extras pop in on the cue beats.
// ---------------------------------------------------------------------------
const Look48PropScene: React.FC<StyleShotArgs> = ({ scene, sceneIndex, localFrame, durationFrames, fps, tokens, variant = 0 }) => {
  const f = localFrame * LOOK48_TEMPO;
  const dur = Math.max(60, durationFrames * LOOK48_TEMPO);
  const islamic = isIslamicScene(scene);
  const { hero, held, extras } = scenePropsOf(scene);
  const flip = sceneIndex % 2 === 1;
  // Spread repeats across the soi (shop, wall, landmark, garden) so the backdrop changes scene to scene.
  // Lane lands at screen y≈1190 so the bottom captions (y≈1300) never cover feet or prop bases.
  const baseCx = [760, 1650, 2550, 1200][(sceneIndex + variant) % 4];
  const cam = camAt(
    [
      { f: 0, cx: baseCx, cy: 933, z: 1.26 },
      { f: dur, cx: baseCx + 40, cy: 936, z: 1.32 },
    ],
    f,
  );
  const walkFrom = flip ? baseCx + 560 : baseCx - 560;
  const walkTo = flip ? baseCx + 220 : baseCx - 220;
  const arrive = Math.min(dur * 0.5, 70);
  const heroTrack: Track = {
    spec: ADULT,
    x0: walkFrom,
    facing0: flip ? -1 : 1,
    acts: [
      ...(held ? [{ type: 'carry' as const, start: 0, on: true }] : []),
      { type: 'walk', start: 2, to: walkTo, style: WALK, carry: Boolean(held) },
      { type: 'nod', start: arrive + 6, dur: 30, amount: 14 },
    ],
  };
  const actor: Actor = {
    track: heroTrack,
    outfit: islamic ? 'jubah' : 'plain',
    cap: islamic,
    seed: 30 + sceneIndex,
    lane: fixedLane('mid'),
    holding: held
      ? () => (h) => (
          <StoryProp prop={held} x={h[0]} y={h[1] - 30} size={130} anchor="center" frame={localFrame} fps={fps} tokens={tokens} enter="none" />
        )
      : undefined,
  };
  const groundY = toScreen(cam, 0, LANE.mid)[1] + 6;
  const heroX = flip ? 360 : 720;
  const beats = beatFrames(scene, extras.length, durationFrames, 0.32, 0.7);
  const t = sceneTexts(scene);
  const [line1, line2] = splitTwoLines(t.title, t.subtitle);

  return (
    <AbsoluteFill>
      <Stage secular={isSecular(scene)} cam={cam} frame={f + 300 + sceneIndex * 160}>
        {drawActors([actor], f)}
      </Stage>
      <svg width={STAGE_W} height={STAGE_H} style={{ position: 'absolute', inset: 0 }}>
        {hero ? (
          <>
            <PropShadow x={heroX} y={groundY} w={500} color="rgba(26,14,8,0.42)" opacity={Math.min(1, localFrame / 12)} />
            <StoryProp prop={hero} x={heroX} y={groundY} size={530} frame={localFrame} fps={fps} tokens={tokens} at={10} enter="rise" />
          </>
        ) : null}
        {extras.slice(0, 2).map((ex, i) => (
          <StoryProp
            key={ex.id}
            prop={ex}
            x={Math.max(140, Math.min(940, heroX + (i === 0 ? -1 : 1) * (flip ? -1 : 1) * 230))}
            y={(i === 0 ? 720 : 660) + Math.sin((localFrame + i * 30) / 20) * 9}
            size={260}
            anchor="center"
            frame={localFrame}
            fps={fps}
            tokens={tokens}
            at={beats[i]}
          />
        ))}
      </svg>
      {/* warm scrim so the title never fights the shop sign / rooftops behind it */}
      <AbsoluteFill style={{ background: 'linear-gradient(180deg, rgba(40,22,12,0.5) 0%, rgba(40,22,12,0.32) 22%, rgba(40,22,12,0) 34%)' }} />
      <StoryTitle line1={line1} line2={line2} quote={false} frame={localFrame} out={Math.max(38, durationFrames - 18)} />
      <Atmosphere frame={localFrame} seed={`prop-${sceneIndex}`} />
    </AbsoluteFill>
  );
};

// ============================================================================
// REGISTRY — BATCH_T (look-48)
// ============================================================================

export const BATCH_T: StyleDirectorDef[] = [
  {
    styleId: 'look-48',
    caption: 'none',
    shots: {
      'sil-lane-walk': Look48LaneWalk,
      'sil-pause-act': Look48PauseAct,
      'sil-encounter': Look48Encounter,
      'sil-journey-steps': Look48JourneySteps,
      'sil-sky-hadith': Look48SkyHadith,
      'sil-maghrib-moral': Look48MaghribMoral,
      'sil-prop-scene': Look48PropScene,
    },
    repeatable: ['sil-prop-scene'],
    shotLabels: {
      'sil-lane-walk':
        'ภาพกว้างในซอยเวกเตอร์โทนทองยามเย็น ตัวละครเงาเดินจริงตามรอยเท้าผ่านผู้คนและเด็กวิ่ง พร้อมหัวข้อเปิดบนท้องฟ้า',
      'sil-pause-act':
        'ภาพกลาง-ใกล้ ตัวเอกเดินหยุด ก้มตัวเก็บ/หยิบของบนพื้น (กิ่งไม้/กล่อง/ตะเกียง/หนังสือ/ถุงของ) แล้วย้ายวางอย่างเรียบร้อย',
      'sil-encounter':
        'ซีนพบปะหน้าร้านชำ ตัวละครสองคนเดินเข้าหากันพร้อมถือของและป้ายชื่อ/ประเด็นเปรียบเทียบเหนือศีรษะ',
      'sil-journey-steps':
        'ตัวเอกเดินผ่านซอยต่อเนื่องพร้อมป้ายลำดับขั้นตอนหรือตัวเลขสถิติเด้งขึ้นบนท้องฟ้าทีละข้อ',
      'sil-sky-hadith':
        'กล้องเงยขึ้นสู่ท้องฟ้าน้ำเงินพร้อมฝูงนกบินผ่าน แสดงตัวบทอาหรับ คำแปล/คำคมสำคัญทีละบรรทัด และแหล่งอ้างอิง',
      'sil-maghrib-moral':
        'กล้องก้มลงสู่ซอยยามมัฆริบที่แสงค่อยๆ เปลี่ยนเป็นพลบค่ำ ทุกคนเดินเข้าสู่มัสยิด พร้อมสรุปบทเรียนและการ์ดปิดเบลอ',
      'sil-prop-scene':
        'ตัวละครเงาเดินมาหยุดหน้าวัตถุที่ AI วาดใหม่ตามเนื้อหาซีน ถือของที่เกี่ยวข้อง ของประกอบเด้งขึ้นตามจังหวะคำพูด',
    },
    infer: (scene) => {
      if (scene.arabic || scene.source) return 'sil-sky-hadith';
      if (hasStoryProps(scene)) return 'sil-prop-scene';
      if (scene.compare) return 'sil-encounter';
      if (scene.stat || (Array.isArray(scene.steps) && scene.steps.length >= 2)) return 'sil-journey-steps';
      if (scene.quote?.text) return 'sil-maghrib-moral';
      return null;
    },
  },
];
