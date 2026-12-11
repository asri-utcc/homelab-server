/**
 * look-47 "Diorama Explainer" — ประวัติศาสตร์ (ย่อโลกมายำ):
 *   "ใครสร้างพีระมิดกีซา? หลักฐานชี้ว่าส่วนใหญ่ไม่ใช่ทาส"
 *
 * One miniature sand-coloured world, one drifting camera. The Great Pyramid (9 stone tiers) is built on screen;
 * the story then pans to the workers' town (ovens, vats, cattle), the workers' tombs, and the rotating crews
 * circling the monument. Overlay beats are keyed to subtitle cue starts (same grammar as DioramaQuakeTower).
 * Facts used: ~146 m tall, ~2.3 M blocks, ~4,500 yrs old; workers' town with bakeries/breweries/meat remains
 * (Lehner & Hawass, Giza); healed fractures + tombs beside the pyramid; est. 20–30 k rotating crews with
 * gang names such as "Friends of Khufu".
 */
import React from 'react';
import { AbsoluteFill, useCurrentFrame, useVideoConfig } from 'remotion';
import { ThaiFontLoader, THAI_FONT_FAMILY } from '../../components/ThaiFontLoader';
import { CornerWatermark } from '../../components/CornerWatermark';
import {
  DIO,
  DioramaCaption,
  DioramaScene,
  DioramaSeriesTag,
  box,
  cameraAt,
  clamp01,
  cylinder,
  easeOutBack,
  easeOutCubic,
  prog,
  ringWalkers,
  type CamKey,
  type DioCamera,
  type Debris,
  type GroundSpec,
  type Overlay,
  type Pawn,
  type Solid,
} from '../../components/diorama/engine';
import rawScript from './script.json';

interface Cue {
  text: string;
  highlight?: string;
  startFrame: number;
  endFrame: number;
}
interface TLScene {
  id: string;
  title?: string;
  source?: string;
  startFrame: number;
  endFrame: number;
  cues?: Cue[];
}
export interface GizaProps {
  fps: number;
  totalFrames: number;
  scenes: TLScene[];
  cues: Cue[];
}

function buildDefaultProps(): GizaProps {
  const fps = 30;
  let cursor = 0;
  const scenes: TLScene[] = [];
  const cues: Cue[] = [];
  for (const sc of rawScript.scenes as Array<{ id: string; title?: string; source?: string; narration: string; subtitles: Array<{ text: string; highlight?: string }> }>) {
    const dur = Math.round((sc.narration.length / 13) * fps) + 15;
    const sceneCues: Cue[] = [];
    let c = cursor + 8;
    const per = Math.floor((dur - 10) / sc.subtitles.length);
    for (const s of sc.subtitles) {
      sceneCues.push({ text: s.text, highlight: s.highlight, startFrame: c, endFrame: c + per });
      c += per;
    }
    cues.push(...sceneCues);
    scenes.push({ id: sc.id, title: sc.title, source: sc.source, startFrame: cursor, endFrame: cursor + dur, cues: sceneCues });
    cursor += dur;
  }
  return { fps, totalFrames: cursor + 40, scenes, cues };
}
export const DEFAULT_GIZA_PROPS: GizaProps = buildDefaultProps();

// ---------------------------------------------------------------------------
// World
// ---------------------------------------------------------------------------
const TIERS = 9;
const BASE_W = 460;
const TIER_H = 32.5;
const PYR_H = TIERS * TIER_H; // 292.5 ≈ 146 m at 1 unit = 0.5 m
const BASE_CAM: DioCamera = { yaw: 28, pitch: 20, zoom: 0.7, target: [0, 0, 150], cx: 540, cy: 920 };

const GROUND: GroundSpec = {
  tile: 46,
  extent: 2800,
  plazaColor: '#E9DBBA',
  tileColor: 'rgba(58,48,38,0.10)',
  rings: [{ cx: 0, cy: 0, r: 520, dash: '2 10', opacity: 0.35 }],
};

const STONE = { color: DIO.sand, topColor: '#E4D1A2', side: 'stone' as const, course: 11 };

function pyramid(key: string, x: number, y: number, s = 1, build = 1, ghost?: number): Solid[] {
  const out: Solid[] = [];
  for (let i = 0; i < TIERS; i++) {
    const tb = clamp01(build * TIERS - i);
    if (tb <= 0) continue;
    const w = BASE_W * s * (1 - i / TIERS);
    out.push(box(`${key}-t${i}`, x, y, w, w, TIER_H * s, { ...STONE, ghost }, { z: i * TIER_H * s, build: tb, courses: true }));
  }
  return out;
}

function cueStarts(scene: TLScene): number[] {
  return (scene.cues || []).map((c) => c.startFrame - scene.startFrame);
}
function cueF(starts: number[], i: number, fallback: number): number {
  if (starts.length === 0) return fallback;
  return starts[Math.max(0, Math.min(starts.length - 1, i))];
}

interface World {
  solids: Solid[];
  pawns: Pawn[];
  ground: GroundSpec;
  debris?: Debris;
  overlays: Overlay[];
  camKeys: CamKey[];
}
type Builder = (lf: number, dur: number, cs: number[], frame: number, fps: number) => World;

const MUD = { color: '#D2B48A', topColor: '#E2C9A3', side: 'brick' as const, course: 9 };

// G1 — hook: the pyramid rises; "slaves?" gets a red ✕
const G1: Builder = (lf, dur, cs) => {
  const build = easeOutCubic(prog(lf, 4, dur * 0.55));
  return {
    ground: GROUND,
    solids: pyramid('p', 0, 0, 1, build),
    pawns: [{ key: 'slave', pos: [270, -170, 0], size: 46, color: DIO.red, opacity: clamp01((lf - cueF(cs, 1, 30)) / 8) }],
    debris: { count: 18, seed: 'g1', radius: 520, zMin: 10, zMax: 200, size: 6, color: DIO.sand, opacity: 0.6 * (1 - build) },
    overlays: [
      { kind: 'tag', at: [270, -170, 70], text: 'ทาส?', appear: cueF(cs, 1, 34), tone: 'red', size: 40, dy: -20 },
      { kind: 'mark', at: [270, -170, 130], mark: 'x', appear: cueF(cs, 3, dur * 0.7), size: 100 },
    ],
    camKeys: [
      { at: 0, yaw: 34, pitch: 22, zoom: 0.95, target: [0, 0, 120] },
      { at: dur, yaw: 24, pitch: 20, zoom: 1.1, target: [40, 0, 140] },
    ],
  };
};

// G2 — scale: 146 m, 2.3 M blocks, 4,500 years
const G2: Builder = (lf, dur, cs) => ({
  ground: GROUND,
  solids: [
    ...pyramid('p', 0, 0),
    ...[0, 1, 2, 3, 4, 5].flatMap((i) =>
      [0, 1, 2].map((j) => box(`blk-${i}-${j}`, -340 + (i % 3) * 34, -230 + Math.floor(i / 3) * 34 + j * 0, 28, 28, 22 + (j % 2) * 0, { ...STONE }, { z: j * 22 })),
    ),
  ],
  pawns: [{ key: 'm', pos: [300, -250, 0], size: 46, color: DIO.pawnDark }],
  overlays: [
    { kind: 'dim', from: [330, -250, 0], to: [330, -250, PYR_H], text: '146 ม.', appear: cueF(cs, 0, 8) + 4, color: DIO.red },
    { kind: 'tag', at: [-300, -200, 90], text: '≈ 2.3 ล้านก้อน', appear: cueF(cs, 1, dur * 0.35), tone: 'gold', size: 38 },
    { kind: 'tag', at: [0, 0, PYR_H + 50], text: '≈ 4,500 ปีก่อน', appear: cueF(cs, 2, dur * 0.65), tone: 'light', size: 38 },
  ],
  camKeys: [
    { at: 0, yaw: 24, pitch: 20, zoom: 1.1, target: [40, 0, 140] },
    { at: dur, yaw: 18, pitch: 16, zoom: 1.25, target: [0, -20, 150] },
  ],
});

// G3 — workers' town: houses, bread ovens, beer vats, cattle
const G3: Builder = (lf, dur, cs, frame) => {
  const houses: Solid[] = [];
  [-1, 1].forEach((row) =>
    [0, 1, 2, 3].forEach((c) => {
      houses.push(box(`h-${row}-${c}`, -120 + c * 120, row * 120, 96, 78, 50, { ...MUD }));
    }),
  );
  const ovens = [0, 1, 2].map((i) => cylinder(`oven${i}`, -150 + i * 62, -290, 24, 46, { color: '#B5643C', topColor: '#D58A5C', side: 'plain', emphasis: 0.35 }, 14));
  const vats = [0, 1].map((i) => cylinder(`vat${i}`, 110 + i * 78, -290, 32, 40, { color: '#8C6A3A', topColor: '#B8914F', side: 'plain', emphasis: 0.25 }, 16));
  const walkers: Pawn[] = [0, 1, 2, 3].map((i) => {
    const t = (frame * 0.9 + i * 90) % 520;
    return { key: `w${i}`, pos: [-170 + t - (i % 2) * 40, 60 - (i % 2) * 120 + (i === 2 ? 60 : 0), 0] as [number, number, number], size: 40, color: i % 2 ? DIO.pawnLight : DIO.pawnDark };
  });
  return {
    ground: GROUND,
    solids: [...pyramid('pyr', -600, 90, 0.7), ...houses, ...ovens, ...vats],
    pawns: [...walkers, { key: 'cow0', pos: [270, -270, 0], size: 30, color: '#8B5E3C' }, { key: 'cow1', pos: [320, -240, 0], size: 30, color: '#6F4A2F' }],
    overlays: [
      { kind: 'tag', at: [0, 0, 100], text: 'เมืองของคนงาน', appear: cueF(cs, 1, dur * 0.3), tone: 'gold', size: 40, until: cueF(cs, 2, dur * 0.55) },
      { kind: 'pin', at: [-90, -290, 60], text: 'เตาอบขนมปัง', appear: cueF(cs, 2, dur * 0.55), side: 'left', dx: -60, dy: -30 },
      { kind: 'pin', at: [150, -290, 60], text: 'โรงเบียร์', appear: cueF(cs, 2, dur * 0.55) + 14, side: 'right', dx: 60, dy: -50 },
      { kind: 'pin', at: [295, -255, 40], text: 'เนื้อวัว', appear: cueF(cs, 3, dur * 0.8), side: 'right', dx: 50, dy: -10 },
    ],
    camKeys: [
      { at: 0, yaw: 30, pitch: 22, zoom: 0.9, target: [-330, 60, 90] },
      { at: dur * 0.4, yaw: 26, pitch: 30, zoom: 1.45, target: [0, -60, 40] },
      { at: dur, yaw: 22, pitch: 32, zoom: 1.7, target: [90, -200, 30] },
    ],
  };
};

// G4 — care: healed bone ✓, workers' tombs beside the pyramid
const G4: Builder = (lf, dur, cs) => {
  const tombs = [0, 1, 2].map((i) => box(`tomb${i}`, 330, -90 + i * 90, 74, 56, 34, { ...STONE, color: '#CDB48A' }));
  return {
    ground: GROUND,
    solids: [
      ...pyramid('p', 0, 0, 0.85),
      ...tombs,
      box('bed', -260, -210, 74, 38, 12, { color: '#B79368', side: 'planks' }),
    ],
    pawns: [{ key: 'inj', pos: [-260, -210, 12], size: 40, color: DIO.pawnLight }],
    overlays: [
      { kind: 'tag', at: [-260, -210, 70], text: 'กระดูกหัก', appear: cueF(cs, 0, 8) + 8, tone: 'red', size: 36, until: cueF(cs, 1, dur * 0.3) },
      { kind: 'tag', at: [-260, -210, 70], text: 'ต่อติดดี', appear: cueF(cs, 1, dur * 0.3), tone: 'gold', size: 38 },
      { kind: 'mark', at: [-260, -210, 140], mark: 'check', appear: cueF(cs, 1, dur * 0.3) + 12, size: 90 },
      { kind: 'tag', at: [330, 0, 80], text: 'สุสานคนงาน', appear: cueF(cs, 2, dur * 0.55), tone: 'gold', size: 38 },
      { kind: 'mark', at: [330, 0, 130], mark: 'check', appear: cueF(cs, 3, dur * 0.8), size: 90 },
    ],
    camKeys: [
      { at: 0, yaw: 36, pitch: 26, zoom: 1.15, target: [20, -40, 60] },
      { at: dur, yaw: 30, pitch: 24, zoom: 1.3, target: [60, -20, 70] },
    ],
  };
};

// G5 — rotating crews circle the monument
const G5: Builder = (lf, dur, cs, frame, fps) => {
  const ring = ringWalkers(36, 0, 0, 330, 520, frame, 9, fps, 'crew');
  const colours = [DIO.pawnDark, DIO.pawnLight, '#C97A3A'];
  return {
    ground: GROUND,
    solids: pyramid('p', 0, 0, 0.9),
    pawns: ring.map((p, i) => ({ key: `c${i}`, pos: p, size: 44, color: colours[i % 3] })),
    overlays: [
      { kind: 'tag', at: [0, 0, PYR_H * 0.9 + 60], text: '20,000–30,000 คน', appear: cueF(cs, 0, 8) + 4, tone: 'gold', size: 40, until: cueF(cs, 2, dur * 0.55) },
      { kind: 'tag', at: [0, 0, PYR_H * 0.9 + 60], text: 'เพื่อนของคูฟู', appear: cueF(cs, 3, dur * 0.78), tone: 'gold', size: 44 },
    ],
    camKeys: [
      { at: 0, yaw: 10, pitch: 26, zoom: 0.95, target: [0, 0, 120] },
      { at: dur, yaw: 55, pitch: 24, zoom: 0.7, target: [0, 0, 130] },
    ],
  };
};

// G6 — closing
const G6: Builder = (lf, dur, cs, frame, fps) => {
  const ring = ringWalkers(14, 0, 0, 340, 460, frame, 6, fps, 'crew2');
  return {
    ground: GROUND,
    solids: pyramid('p', 0, 0, 0.9),
    pawns: ring.map((p, i) => ({ key: `c${i}`, pos: p, size: 44, color: i % 2 ? DIO.pawnLight : DIO.pawnDark })),
    overlays: [
      { kind: 'tag', at: [0, 0, PYR_H * 0.9 + 60], text: 'ฝีมือคนธรรมดา', appear: cueF(cs, 2, dur * 0.5), tone: 'gold', size: 44 },
      { kind: 'mark', at: [0, 0, PYR_H * 0.9 + 150], mark: 'check', appear: cueF(cs, 3, dur * 0.72), size: 110 },
    ],
    camKeys: [
      { at: 0, yaw: 55, pitch: 24, zoom: 1.05, target: [0, 0, 130] },
      { at: dur, yaw: 32, pitch: 18, zoom: 0.95, target: [0, 0, 150] },
    ],
  };
};

const BUILDERS: Record<string, Builder> = { g1_hook: G1, g2_scale: G2, g3_town: G3, g4_care: G4, g5_crew: G5, g6_close: G6 };
const PAPER_FLASH_INTO = new Set(['g3_town', 'g4_care', 'g5_crew']);

// ---------------------------------------------------------------------------
// Composition
// ---------------------------------------------------------------------------
const card: React.CSSProperties = {
  background: DIO.white,
  border: `3px solid ${DIO.ink}`,
  borderRadius: 26,
  boxShadow: '0 9px 0 rgba(58,48,38,0.18)',
  textAlign: 'center',
  color: DIO.ink,
  fontWeight: 800,
};

export const DioramaGiza: React.FC<Partial<GizaProps>> = (props) => {
  const frame = useCurrentFrame();
  const { fps, width, height } = useVideoConfig();
  const scenes = props.scenes && props.scenes.length > 0 ? props.scenes : DEFAULT_GIZA_PROPS.scenes;
  const cues = props.cues && props.cues.length > 0 ? props.cues : DEFAULT_GIZA_PROPS.cues;

  let idx = scenes.findIndex((s) => frame >= s.startFrame && frame < s.endFrame);
  if (idx < 0) idx = frame < scenes[0].startFrame ? 0 : scenes.length - 1;
  const scene = scenes[idx];
  const dur = Math.max(1, scene.endFrame - scene.startFrame);
  const lf = frame - scene.startFrame;
  const builder = BUILDERS[scene.id] || G1;
  const world = builder(lf, dur, cueStarts(scene), frame, fps);
  const camera = cameraAt(lf, world.camKeys, BASE_CAM);

  const flash = PAPER_FLASH_INTO.has(scene.id) ? Math.max(0, 1 - lf / 12) * 0.85 : 0;
  const isLast = idx === scenes.length - 1;
  const tailStart = scene.endFrame - Math.round(fps * 1.2);
  const srcIn = easeOutCubic(prog(lf, 6, 12));

  return (
    <AbsoluteFill style={{ background: DIO.paper, fontFamily: THAI_FONT_FAMILY }}>
      <ThaiFontLoader />
      <DioramaScene
        width={width}
        height={height}
        frame={frame}
        fps={fps}
        camera={camera}
        solids={world.solids}
        pawns={world.pawns}
        ground={world.ground}
        debris={world.debris}
        overlays={world.overlays.map((o) => ({ ...o, appear: o.appear + scene.startFrame, until: o.until === undefined ? undefined : o.until + scene.startFrame }))}
      />

      {idx === 0 && (
        <div style={{ position: 'absolute', top: 330, left: 70, right: 70, display: 'flex', justifyContent: 'center', opacity: clamp01(lf / 8), transform: `scale(${(0.9 + 0.1 * easeOutBack(prog(lf, 0, 14))).toFixed(3)})` }}>
          <div style={{ ...card, padding: '16px 34px 22px', fontSize: 60, lineHeight: 1.4 }}>
            ใครสร้าง <span style={{ background: DIO.highlight, borderRadius: 12, padding: '0 10px' }}>พีระมิดกีซา</span>
            <br />
            ทาสจริงหรือ?
          </div>
        </div>
      )}

      {scene.source ? (
        <div
          style={{
            position: 'absolute',
            top: 240,
            left: 54,
            maxWidth: 800,
            background: 'rgba(255,253,247,0.94)',
            border: `2px solid ${DIO.inkSoft}`,
            borderRadius: 14,
            padding: '6px 18px 9px',
            fontSize: 28,
            fontWeight: 700,
            lineHeight: 1.42,
            color: DIO.ink,
            opacity: srcIn,
            transform: `translateY(${((1 - srcIn) * -14).toFixed(1)}px)`,
          }}
        >
          🏛️ {scene.source}
        </div>
      ) : null}

      {isLast && frame >= tailStart - fps * 2 && (
        <div style={{ position: 'absolute', top: 300, left: 0, right: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', opacity: clamp01((frame - (tailStart - fps * 2)) / 14) }}>
          <div style={{ ...card, padding: '14px 40px 20px', borderRadius: 24, fontSize: 46, lineHeight: 1.4 }}>
            ผลงานของคนธรรมดา
            <div style={{ fontSize: 32, fontWeight: 700, color: DIO.inkSoft }}>หลักฐานจากเมืองคนงานที่กีซา</div>
          </div>
        </div>
      )}

      <DioramaSeriesTag text="รู้หรือไม่ ?" top={150} side="left" />
      <DioramaCaption cues={cues} frame={frame} fps={fps} bottom={330} />
      <CornerWatermark brand="yaolok" />

      {flash > 0.01 && <AbsoluteFill style={{ background: DIO.paper, opacity: flash }} />}
    </AbsoluteFill>
  );
};
