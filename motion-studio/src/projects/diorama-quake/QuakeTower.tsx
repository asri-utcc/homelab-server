/**
 * look-47 "Diorama Explainer" — general-topic clip for ย่อโลกมายำ:
 *   "ตึกระฟ้ารอดแผ่นดินไหวได้ยังไง? ลูกตุ้มยักษ์ 660 ตัน"
 *
 * One miniature world, one drifting camera. The tower really sways (each tier is offset by a
 * height-weighted sine), the 660 t tuned-mass-damper ball swings against it, the base-isolation
 * slab shakes while the building above barely moves, and Skytree's core swings apart from its shell.
 * Overlay beats are keyed to subtitle cue starts (same grammar as DioramaHijrIsmail).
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
  arcWall,
  box,
  cameraAt,
  clamp01,
  cylinder,
  easeInOutCubic,
  easeOutBack,
  easeOutCubic,
  prog,
  type CamKey,
  type DioCamera,
  type Debris,
  type GroundSpec,
  type Overlay,
  type Pawn,
  type Solid,
} from '../../components/diorama/engine';
import rawScript from './script.json';

// ---------------------------------------------------------------------------
// Props (timeline.json from motion-studio tts)
// ---------------------------------------------------------------------------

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
  durationFrames?: number;
  cues?: Cue[];
}

export interface QuakeTowerProps {
  fps: number;
  totalFrames: number;
  scenes: TLScene[];
  cues: Cue[];
}

function buildDefaultProps(): QuakeTowerProps {
  const fps = 30;
  let cursor = 0;
  const scenes: TLScene[] = [];
  const cues: Cue[] = [];
  for (const sc of rawScript.scenes as Array<{
    id: string;
    title?: string;
    source?: string;
    narration: string;
    subtitles: Array<{ text: string; highlight?: string }>;
  }>) {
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

export const DEFAULT_QUAKE_PROPS: QuakeTowerProps = buildDefaultProps();

// ---------------------------------------------------------------------------
// World constants
// ---------------------------------------------------------------------------

const POD_H = 36;
const TIER_N = 8;
const TIER_H = 70;
const SPIRE_H = 90;
const TOWER_H = POD_H + TIER_N * TIER_H + SPIRE_H; // 686
const TMD_TIER = 6; // tier that hosts the damper ball (floors 87–92)

const BASE_CAM: DioCamera = { yaw: 28, pitch: 14, zoom: 1, target: [0, 0, 330], cx: 540, cy: 900 };

const TOWER_GLASS = '#7FA79A';
const TOWER_TOP = '#A9C9BE';

const GROUND: GroundSpec = {
  tile: 46,
  extent: 2400,
  plazaColor: '#F1EADC',
  tileColor: 'rgba(58,48,38,0.13)',
  rings: [
    { cx: 0, cy: 0, r: 330, dash: '2 10', opacity: 0.5 },
    { cx: 0, cy: 0, r: 480, opacity: 0.3 },
  ],
};

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function cueStarts(scene: TLScene): number[] {
  return (scene.cues || []).map((c) => c.startFrame - scene.startFrame);
}

function cueF(starts: number[], i: number, fallback: number): number {
  if (starts.length === 0) return fallback;
  return starts[Math.max(0, Math.min(starts.length - 1, i))];
}

/** Sideways displacement of a tower point at height z (unscaled) — bending shape, top moves most. */
function swayOf(z: number, amp: number, phase: number): number {
  const k = Math.pow(Math.max(0, z) / TOWER_H, 1.7);
  return amp * k * (Math.sin(phase) + 0.18 * Math.sin(phase * 2.3 + 1.1));
}

interface TowerOpts {
  key: string;
  x: number;
  y?: number;
  s?: number;
  amp: number;
  phase: number;
  /** first tier index drawn as x-ray (ghost) */
  ghostFrom?: number;
  ghost?: number;
  build?: number;
}

function tower(o: TowerOpts): Solid[] {
  const s = o.s ?? 1;
  const y = o.y ?? 0;
  const out: Solid[] = [];
  const gAmt = o.ghost ?? 0.78;
  out.push(
    box(`${o.key}-pod`, o.x, y, 220 * s, 220 * s, POD_H * s, { color: '#E9DFCB', side: 'plain', topColor: '#F4EFE6' }, { build: o.build ?? 1 }),
  );
  for (let i = 0; i < TIER_N; i++) {
    const z0 = POD_H + i * TIER_H;
    const cx = o.x + swayOf(z0 + TIER_H / 2, o.amp, o.phase) * s;
    const ghost = o.ghostFrom !== undefined && i >= o.ghostFrom ? gAmt : undefined;
    out.push(
      box(`${o.key}-t${i}`, cx, y, 112 * s, 112 * s, (TIER_H - 10) * s, { color: TOWER_GLASS, topColor: TOWER_TOP, side: 'plain', ghost }, { z: z0 * s, build: o.build ?? 1 }),
      box(`${o.key}-f${i}`, cx, y, 134 * s, 134 * s, 10 * s, { color: DIO.gold, side: 'plain', ghost }, { z: (z0 + TIER_H - 10) * s, build: o.build ?? 1 }),
    );
  }
  const zS = POD_H + TIER_N * TIER_H;
  out.push(
    cylinder(`${o.key}-spire`, o.x + swayOf(zS + SPIRE_H / 2, o.amp, o.phase) * s, y, 7 * s, SPIRE_H * s, { color: DIO.goldDeep, side: 'plain' }, 10, {
      z: zS * s,
      build: o.build ?? 1,
    }),
  );
  return out;
}

/** world-space z of the damper ball centre */
const BALL_Z = POD_H + TMD_TIER * TIER_H + 14;

/** Golden damper ball hanging inside tier 6, swinging against the tower. */
function tmdBall(key: string, towerAmp: number, phase: number, engaged: number): Solid[] {
  const zb = BALL_Z + 15;
  const tx = swayOf(zb, towerAmp, phase);
  const bx = tx * (1 - 1.9 * engaged);
  const ceilZ = POD_H + TMD_TIER * TIER_H + TIER_H - 10;
  const cableLen = Math.max(4, ceilZ - (BALL_Z + 30));
  return [
    cylinder(`${key}-ball`, bx, 0, 30, 30, { color: DIO.gold, topColor: '#F4D27A', side: 'plain', emphasis: 0.6 }, 16, { z: BALL_Z }),
    ...[-18, 0, 18].map((dx, i) =>
      box(`${key}-cab${i}`, bx + dx * 0.6, 0, 3, 3, cableLen, { color: DIO.ink, side: 'plain' }, { z: BALL_Z + 30 }),
    ),
  ];
}

function pistons(key: string, towerAmp: number, phase: number, engaged: number, frame: number): Solid[] {
  const zb = BALL_Z + 15;
  const tx = swayOf(zb, towerAmp, phase);
  const bx = tx * (1 - 1.9 * engaged);
  const squeeze = Math.sin(phase + 1.9) * 7;
  return [-1, 1].map((sg) =>
    cylinder(`${key}-pis${sg}`, (bx + tx) / 2 + sg * 56, 0, 7, 26 + squeeze * sg * 0.5, { color: DIO.red, topColor: '#E57C6F', side: 'plain', emphasis: 0.5 }, 8, { z: BALL_Z + 2 }),
  );
}

function quake(frame: number, i: number): number {
  return Math.sin(frame * 1.9 + i) * 0.7 + Math.sin(frame * 0.83 + i * 2) * 0.5;
}

// ---------------------------------------------------------------------------
// Scene builders
// ---------------------------------------------------------------------------

interface World {
  solids: Solid[];
  pawns: Pawn[];
  ground: GroundSpec;
  debris?: Debris;
  overlays: Overlay[];
  camKeys: CamKey[];
}

type Builder = (lf: number, dur: number, starts: number[], frame: number, fps: number) => World;

const PH = (frame: number, w = 0.2) => frame * w;

const Q1: Builder = (lf, dur, cs, frame) => {
  const env = clamp01(lf / 24) * (1 - 0.35 * prog(lf, dur * 0.7, dur * 0.3));
  const sh = quake(frame, 0) * 5 * env;
  const ball = easeInOutCubic(prog(lf, cueF(cs, 3, dur * 0.6), 30));
  return {
    ground: GROUND,
    solids: [
      ...tower({ key: 't', x: 0, amp: 56 * env * (1 - 0.35 * ball), phase: PH(frame), ghostFrom: ball > 0.05 ? 6 : undefined, ghost: 0.7 * ball }),
      ...(ball > 0.05 ? tmdBall('b', 56 * env * (1 - 0.35 * ball), PH(frame), ball) : []),
    ],
    pawns: [{ key: 'scale', pos: [190, -120, 0], size: 40, color: DIO.pawnDark, opacity: clamp01((lf - 18) / 8) }],
    debris: { count: 26, seed: 'q1', radius: 700, zMin: 10, zMax: 260, size: 7, color: DIO.stone, opacity: 0.7 * env },
    overlays: [
      { kind: 'dim', from: [215, -120, 0], to: [215, -120, TOWER_H], text: '508 ม.', appear: cueF(cs, 0, 8) + 4, color: DIO.red },
      { kind: 'tag', at: [-150, 0, 120], text: 'แผ่นดินไหว 7.4', appear: cueF(cs, 1, dur * 0.25), tone: 'red', size: 40, until: cueF(cs, 3, dur * 0.6) },
      { kind: 'pin', at: [0, 0, BALL_Z + 20], text: 'ลูกตุ้ม 660 ตัน', appear: cueF(cs, 4, dur * 0.8), side: 'left', dx: -70, dy: -30 },
    ],
    camKeys: [
      { at: 0, yaw: 34, pitch: 9, zoom: 0.85, target: [sh, 0, 350] },
      { at: dur * 0.6, yaw: 28, pitch: 11, zoom: 0.98, target: [sh, 0, 345] },
      { at: dur, yaw: 24, pitch: 12, zoom: 1.02, target: [sh, 0, 350] },
    ],
  };
};

const Q2: Builder = (lf, dur, cs, frame) => {
  const env = 1 - 0.25 * prog(lf, dur * 0.6, dur * 0.4);
  const rigidJit = quake(frame, 3) * 4.5 * env;
  const flexIn = easeOutCubic(prog(lf, cueF(cs, 2, dur * 0.5), 20));
  const topZ = TOWER_H * 0.55;
  return {
    ground: GROUND,
    solids: [
      ...tower({ key: 'rig', x: -175 + rigidJit, s: 0.55, amp: 2, phase: PH(frame, 0.7) }),
      ...tower({ key: 'flx', x: 175, s: 0.55, amp: 40 * env, phase: PH(frame, 0.18) }),
    ],
    pawns: [],
    debris: { count: 22, seed: 'q2', radius: 420, zMin: 20, zMax: 240, size: 8, color: DIO.brick, opacity: 0.85 * env },
    overlays: [
      { kind: 'tag', at: [-175, 0, topZ + 80], text: 'แข็งทื่อ', appear: cueF(cs, 1, dur * 0.25), tone: 'red', size: 40, dy: -50 },
      { kind: 'mark', at: [-175, 0, topZ + 30], mark: 'x', appear: cueF(cs, 1, dur * 0.25) + 10, size: 90 },
      { kind: 'tag', at: [175, 0, topZ + 80], text: 'ยืดหยุ่น', appear: cueF(cs, 2, dur * 0.5), tone: 'gold', size: 40, dy: -50 },
      { kind: 'mark', at: [175, 0, topZ + 30], mark: 'check', appear: cueF(cs, 3, dur * 0.75), size: 90 },
    ],
    camKeys: [
      { at: 0, yaw: 24, pitch: 12, zoom: 1.02, target: [0, 0, 350] },
      { at: dur, yaw: 14, pitch: 14, zoom: 1.3, target: [0, 0, 200 + flexIn * 10] },
    ],
  };
};

const Q3: Builder = (lf, dur, cs, frame) => {
  const engaged = easeInOutCubic(prog(lf, cueF(cs, 3, dur * 0.6) - 4, 30));
  const amp = 50 * (1 - 0.4 * engaged);
  const ph = PH(frame);
  return {
    ground: GROUND,
    solids: [...tower({ key: 't', x: 0, amp, phase: ph, ghostFrom: 5, ghost: 0.8 }), ...tmdBall('b', amp, ph, engaged)],
    pawns: [],
    overlays: [
      { kind: 'tag', at: [0, 0, TOWER_H + 40], text: 'ชั้น 87–92', appear: cueF(cs, 1, dur * 0.3), tone: 'gold', size: 38 },
      { kind: 'pin', at: [0, 0, BALL_Z + 25], text: 'ลูกตุ้ม 660 ตัน', appear: cueF(cs, 1, dur * 0.3) + 6, side: 'right', dx: 60, dy: -10 },
      { kind: 'tag', at: [-120, 0, BALL_Z + 150], text: 'ตึกโยก ➜', appear: cueF(cs, 2, dur * 0.5), tone: 'red', size: 34, until: cueF(cs, 4, dur * 0.8) },
      { kind: 'tag', at: [120, 0, BALL_Z - 70], text: '⬅ ลูกตุ้มสวนทาง', appear: cueF(cs, 3, dur * 0.65), tone: 'gold', size: 34 },
    ],
    camKeys: [
      { at: 0, yaw: 14, pitch: 14, zoom: 1.3, target: [0, 0, 200] },
      { at: dur * 0.3, yaw: 20, pitch: 12, zoom: 1.0, target: [0, 0, 350] },
      { at: dur * 0.65, yaw: 20, pitch: 10, zoom: 1.8, target: [0, 0, 440] },
      { at: dur, yaw: 18, pitch: 9, zoom: 2.4, target: [0, 0, 475] },
    ],
  };
};

const Q4: Builder = (lf, dur, cs, frame) => {
  const amp = 50 * (0.6 - 0.12 * prog(lf, cueF(cs, 3, dur * 0.7), 30));
  const ph = PH(frame);
  return {
    ground: GROUND,
    solids: [
      ...tower({ key: 't', x: 0, amp, phase: ph, ghostFrom: 5, ghost: 0.8 }),
      ...tmdBall('b', amp, ph, 1),
      ...pistons('p', amp, ph, 1, frame),
    ],
    pawns: [],
    overlays: [
      { kind: 'pin', at: [60, 0, BALL_Z + 20], text: 'โช้คอัพน้ำมัน', appear: cueF(cs, 0, 8) + 6, side: 'right', dx: 70, dy: -20 },
      { kind: 'tag', at: [-70, 0, BALL_Z + 80], text: 'พลังงาน → ความร้อน 🔥', appear: cueF(cs, 1, dur * 0.3), tone: 'red', size: 32 },
      { kind: 'tag', at: [0, 0, TOWER_H + 40], text: 'โยกลด ≈ 40%', appear: cueF(cs, 3, dur * 0.72), tone: 'gold', size: 42 },
    ],
    camKeys: [
      { at: 0, yaw: 18, pitch: 9, zoom: 2.4, target: [0, 0, 475] },
      { at: dur, yaw: 22, pitch: 12, zoom: 1.9, target: [0, 0, 450] },
    ],
  };
};

// --- base isolation ---------------------------------------------------------

function isoBlock(key: string, cx: number, s: number, gShake: number, bShake: number, bearingGlow = 0.8): Solid[] {
  const out: Solid[] = [];
  out.push(box(`${key}-slab`, cx + gShake * s, 0, 360 * s, 300 * s, 12 * s, { color: DIO.stone, side: 'stone', topColor: '#D9CBB0' }));
  for (let i = 0; i < 9; i++) {
    const gx = ((i % 3) - 1) * 110;
    const gy = (Math.floor(i / 3) - 1) * 80;
    out.push(
      cylinder(
        `${key}-br${i}`,
        cx + (gx + (gShake + bShake) / 2) * s,
        gy * s,
        16 * s,
        16 * s,
        { color: DIO.goldDeep, topColor: DIO.gold, side: 'plain', emphasis: bearingGlow },
        10,
        { z: 12 * s },
      ),
    );
  }
  out.push(
    box(`${key}-bld`, cx + bShake * s, 0, 300 * s, 240 * s, 170 * s, { color: DIO.marble, topColor: '#FFFFFF', side: 'plain' }, { z: 28 * s }),
    box(`${key}-band`, cx + bShake * s, 0, 306 * s, 246 * s, 12 * s, { color: DIO.gold, side: 'plain' }, { z: 100 * s }),
  );
  return out;
}

const Q5: Builder = (lf, dur, cs, frame) => {
  const env = clamp01(lf / 20) * (1 - 0.2 * prog(lf, dur * 0.7, dur * 0.3));
  const g = Math.sin(frame * 0.42) * 34 * env + quake(frame, 5) * 4 * env;
  const b = Math.sin(frame * 0.42 - 1.15) * 7 * env;
  return {
    ground: GROUND,
    solids: isoBlock('iso', 0, 1, g, b),
    pawns: [],
    debris: { count: 18, seed: 'q5', radius: 520, zMin: 6, zMax: 120, size: 7, color: DIO.stone, opacity: 0.6 * env },
    overlays: [
      { kind: 'tag', at: [-200, 0, 70], text: 'พื้นสั่น ↔', appear: cueF(cs, 2, dur * 0.4), tone: 'red', size: 36, until: cueF(cs, 4, dur * 0.85) },
      { kind: 'pin', at: [110, 0, 20], text: 'แบริ่งยาง', appear: cueF(cs, 1, dur * 0.25), side: 'right', dx: 80, dy: 40 },
      { kind: 'tag', at: [0, 0, 250], text: 'ตึกนิ่งกว่ามาก ✓', appear: cueF(cs, 4, dur * 0.85), tone: 'gold', size: 38 },
    ],
    camKeys: [
      { at: 0, yaw: 26, pitch: 32, zoom: 1.4, target: [0, 0, 70] },
      { at: dur, yaw: 36, pitch: 26, zoom: 1.6, target: [0, 0, 55] },
    ],
  };
};

const Q6: Builder = (lf, dur, cs, frame) => {
  const env = clamp01(lf / 16) * (1 - 0.2 * prog(lf, dur * 0.75, dur * 0.25));
  const g = Math.sin(frame * 0.42) * 30 * env + quake(frame, 7) * 3 * env;
  const b = Math.sin(frame * 0.42 - 1.15) * 6 * env;
  const solids: Solid[] = [
    cylinder('slab', g, 0, 300, 12, { color: DIO.stone, topColor: '#D9CBB0', side: 'stone' }, 40),
  ];
  const nB = 24;
  for (let i = 0; i < nB; i++) {
    const a = (i / nB) * Math.PI * 2;
    solids.push(
      cylinder(`br${i}`, Math.cos(a) * 205 + (g + b) / 2, Math.sin(a) * 205, 8, 14, { color: DIO.goldDeep, topColor: DIO.gold, side: 'plain', emphasis: 0.7 }, 8, { z: 12 }),
    );
  }
  solids.push(
    ...arcWall('ring', b, 0, 250, 168, 0, 360, 62, { color: DIO.marble, side: 'plain' }, 28, { z: 26 }),
  );
  return {
    ground: GROUND,
    solids,
    pawns: [],
    overlays: [
      { kind: 'pin', at: [205 + (g + b) / 2, 0, 20], text: 'ลูกตุ้มเสียดทาน', appear: cueF(cs, 1, dur * 0.22), side: 'right', dx: 90, dy: 50 },
      { kind: 'tag', at: [0, -170, 110], text: '692 ตัว', appear: cueF(cs, 2, dur * 0.42), tone: 'gold', size: 56 },
      { kind: 'tag', at: [0, 120, 150], text: 'ลดแรงสั่น ≈ 80%', appear: cueF(cs, 3, dur * 0.62), tone: 'gold', size: 38 },
      { kind: 'dim', from: [250 + b, 0, 18], to: [300 + g, 0, 18], text: 'ร่อง', appear: cueF(cs, 4, dur * 0.82), color: DIO.red },
    ],
    camKeys: [
      { at: 0, yaw: 30, pitch: 44, zoom: 1.0, target: [0, 0, 30] },
      { at: dur, yaw: 60, pitch: 36, zoom: 1.1, target: [60, 0, 30] },
    ],
  };
};

// --- Skytree decoupled core -------------------------------------------------

const SKY_SHELL_H = 560;
const SKY_CORE_H = 331; // 375 m of 634 m

function skytree(key: string, x: number, s: number, amp: number, phase: number, build = 1): Solid[] {
  const out: Solid[] = [];
  const sec = 6;
  const secH = SKY_SHELL_H / sec;
  const shellX = (z: number) => x + Math.pow(z / SKY_SHELL_H, 1.6) * amp * Math.sin(phase) * s;
  const coreX = (z: number) => x + Math.pow(z / SKY_SHELL_H, 1.6) * amp * 0.38 * Math.sin(phase - 1.25) * s;
  out.push(box(`${key}-base`, x, 0, 150 * s, 150 * s, 22 * s, { color: '#E9DFCB', side: 'plain' }));
  out.push(cylinder(`${key}-core`, coreX(SKY_CORE_H * 0.5), 0, 20 * s, SKY_CORE_H * s, { color: DIO.gold, topColor: '#F4D27A', side: 'plain', emphasis: 0.5 }, 14, { z: 22 * s, build }));
  for (let i = 0; i < sec; i++) {
    const z0 = i * secH;
    const w = (92 - i * 7) * s;
    out.push(box(`${key}-sh${i}`, shellX(z0 + secH / 2), 0, w, w, secH * s, { color: '#B7C6C9', side: 'plain', ghost: 0.7 }, { z: (22 + z0) * s, build }));
  }
  const zTop = (22 + SKY_SHELL_H) * s;
  out.push(cylinder(`${key}-spire`, shellX(SKY_SHELL_H), 0, 6 * s, 140 * s, { color: DIO.goldDeep, side: 'plain' }, 8, { z: zTop, build }));
  for (const zz of [150, 230, 310]) {
    out.push(
      cylinder(`${key}-dmp${zz}`, (coreX(zz) + shellX(zz)) / 2 + 30 * s, 0, 5 * s, 14 * s, { color: DIO.red, topColor: '#E57C6F', side: 'plain', emphasis: 0.5 }, 8, { z: (22 + zz) * s }),
    );
  }
  return out;
}

function pagoda(key: string, x: number, y: number, build: number): Solid[] {
  const out: Solid[] = [];
  for (let i = 0; i < 5; i++) {
    const w = 84 - i * 12;
    out.push(
      box(`${key}-p${i}`, x, y, w, w, 22, { color: '#B58A5C', topColor: '#8C5E3A', side: 'planks', top: 'roof' }, { z: i * 26, build: clamp01(build * 5.2 - i) }),
    );
  }
  return out;
}

const Q7: Builder = (lf, dur, cs, frame) => {
  const env = clamp01(lf / 18);
  const ph = PH(frame, 0.2);
  const pag = prog(lf, cueF(cs, 2, dur * 0.4), 40);
  return {
    ground: GROUND,
    solids: [...skytree('sk', 40, 1, 40 * env, ph), ...pagoda('pg', -250, -40, pag)],
    pawns: [],
    overlays: [
      { kind: 'tag', at: [-250, -40, 150], text: 'เจดีย์ไม้ 5 ชั้น', appear: cueF(cs, 2, dur * 0.4), tone: 'gold', size: 34 },
      { kind: 'pin', at: [40, 0, 120], text: 'แกนคอนกรีต 375 ม.', appear: cueF(cs, 3, dur * 0.58), side: 'right', dx: 150, dy: 20 },
      { kind: 'tag', at: [40, 0, SKY_SHELL_H + 190], text: 'โครงเหล็กด้านนอก', appear: cueF(cs, 4, dur * 0.72), tone: 'light', size: 32 },
      { kind: 'tag', at: [40, 0, 80], text: 'แผ่นดินไหว 9.0 ✓', appear: cueF(cs, 5, dur * 0.86), tone: 'gold', size: 36 },
    ],
    camKeys: [
      { at: 0, yaw: 26, pitch: 12, zoom: 1.0, target: [-30, 0, 330] },
      { at: dur, yaw: 36, pitch: 10, zoom: 1.15, target: [-40, 0, 330] },
    ],
  };
};

// --- takeaway / closing -------------------------------------------------------

const Q8: Builder = (lf, dur, cs, frame) => {
  const env = 0.9 * (1 - prog(lf, dur * 0.7, dur * 0.3) * 0.7);
  const g = Math.sin(frame * 0.42) * 24 * env;
  const b = Math.sin(frame * 0.42 - 1.15) * 5 * env;
  const TS = 0.55; // mini tower scale
  const TX = -265;
  const mini = (sd: Solid): Solid => ({
    ...sd,
    footprint: sd.footprint.map(([px, py]) => [TX + px * TS, py * TS] as [number, number]),
    z: (sd.z ?? 0) * TS,
    h: sd.h * TS,
  });
  return {
    ground: GROUND,
    solids: [
      ...tower({ key: 'm1', x: TX, s: TS, amp: 22 * env, phase: PH(frame), ghostFrom: 6, ghost: 0.8 }),
      ...tmdBall('mb', 22 * env, PH(frame), 1).map(mini),
      ...isoBlock('mi', 0, 0.62, g, b, 0.7),
      ...skytree('ms', 265, 0.5, 40 * env, PH(frame)),
    ],
    pawns: [],
    overlays: [
      { kind: 'tag', at: [TX, 0, 470], text: 'ลูกตุ้ม', appear: cueF(cs, 1, dur * 0.22), tone: 'gold', size: 38 },
      { kind: 'mark', at: [TX, 0, 540], mark: 'check', appear: cueF(cs, 1, dur * 0.22) + 8, size: 70 },
      { kind: 'tag', at: [0, 0, 190], text: 'ฐานลอย', appear: cueF(cs, 2, dur * 0.42), tone: 'gold', size: 38 },
      { kind: 'mark', at: [0, 0, 260], mark: 'check', appear: cueF(cs, 2, dur * 0.42) + 8, size: 70 },
      { kind: 'tag', at: [265, 0, 440], text: 'แกนแยก', appear: cueF(cs, 3, dur * 0.58), tone: 'gold', size: 38 },
      { kind: 'mark', at: [265, 0, 510], mark: 'check', appear: cueF(cs, 3, dur * 0.58) + 8, size: 70 },
    ],
    camKeys: [
      { at: 0, yaw: 6, pitch: 14, zoom: 0.95, target: [0, 0, 200] },
      { at: dur, yaw: 14, pitch: 16, zoom: 0.92, target: [0, 0, 195] },
    ],
  };
};

const Q9: Builder = (lf, dur, cs, frame) => ({
  ground: GROUND,
  solids: tower({ key: 't', x: 0, amp: 9, phase: PH(frame, 0.14) }),
  pawns: [{ key: 'p1', pos: [150, -110, 0], size: 40, color: DIO.pawnDark }, { key: 'p2', pos: [190, -90, 0], size: 40, color: DIO.pawnLight }],
  overlays: [{ kind: 'tag', at: [0, 0, TOWER_H + 40], text: 'ยืดหยุ่น = รอด', appear: cueF(cs, 2, dur * 0.6), tone: 'gold', size: 44 }],
  camKeys: [
    { at: 0, yaw: 14, pitch: 16, zoom: 0.92, target: [0, 0, 195] },
    { at: dur, yaw: 28, pitch: 12, zoom: 1.0, target: [0, 0, 350] },
  ],
});

const BUILDERS: Record<string, Builder> = {
  q1_hook: Q1,
  q2_flex: Q2,
  q3_tmd: Q3,
  q4_damper: Q4,
  q5_iso: Q5,
  q6_apple: Q6,
  q7_skytree: Q7,
  q8_takeaway: Q8,
  q9_closing: Q9,
};

// Scenes where the whole world swaps → soft paper flash at the cut
const PAPER_FLASH_INTO = new Set(['q5_iso', 'q7_skytree', 'q8_takeaway']);

// ---------------------------------------------------------------------------
// Composition
// ---------------------------------------------------------------------------

export const QuakeTower: React.FC<Partial<QuakeTowerProps>> = (props) => {
  const frame = useCurrentFrame();
  const { fps, width, height } = useVideoConfig();
  const scenes = props.scenes && props.scenes.length > 0 ? props.scenes : DEFAULT_QUAKE_PROPS.scenes;
  const cues = props.cues && props.cues.length > 0 ? props.cues : DEFAULT_QUAKE_PROPS.cues;

  let idx = scenes.findIndex((s) => frame >= s.startFrame && frame < s.endFrame);
  if (idx < 0) idx = frame < scenes[0].startFrame ? 0 : scenes.length - 1;
  const scene = scenes[idx];
  const dur = Math.max(1, scene.endFrame - scene.startFrame);
  const lf = frame - scene.startFrame;
  const builder = BUILDERS[scene.id] || Q1;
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

      {/* Hook title card (scene 1 only) */}
      {idx === 0 && (
        <div
          style={{
            position: 'absolute',
            top: 330,
            left: 70,
            right: 70,
            display: 'flex',
            justifyContent: 'center',
            opacity: clamp01(lf / 8),
            transform: `scale(${(0.9 + 0.1 * easeOutBack(prog(lf, 0, 14))).toFixed(3)})`,
          }}
        >
          <div
            style={{
              background: DIO.white,
              border: `3px solid ${DIO.ink}`,
              borderRadius: 26,
              padding: '16px 34px 22px',
              fontWeight: 800,
              fontSize: 60,
              lineHeight: 1.4,
              textAlign: 'center',
              color: DIO.ink,
              boxShadow: '0 9px 0 rgba(58,48,38,0.18)',
            }}
          >
            ตึกสูง <span style={{ background: DIO.highlight, borderRadius: 12, padding: '0 10px' }}>508 เมตร</span> รอด
            <br />
            แผ่นดินไหว 7.4 ได้ยังไง?
          </div>
        </div>
      )}

      {/* Evidence / source label */}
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
          🏙️ {scene.source}
        </div>
      ) : null}

      {/* Closing card */}
      {isLast && frame >= tailStart - fps * 2 && (
        <div
          style={{
            position: 'absolute',
            top: 300,
            left: 0,
            right: 0,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            opacity: clamp01((frame - (tailStart - fps * 2)) / 14),
          }}
        >
          <div
            style={{
              background: DIO.white,
              border: `3px solid ${DIO.ink}`,
              borderRadius: 24,
              padding: '14px 40px 20px',
              boxShadow: '0 8px 0 rgba(58,48,38,0.16)',
              textAlign: 'center',
              fontSize: 46,
              fontWeight: 800,
              lineHeight: 1.4,
              color: DIO.ink,
            }}
          >
            ลูกตุ้ม · ฐานลอย · แกนแยก
            <div style={{ fontSize: 32, fontWeight: 700, color: DIO.inkSoft }}>ตึกรอด เพราะยอมขยับ</div>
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
