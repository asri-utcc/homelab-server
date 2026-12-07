/**
 * Bonus religious clip in look-47 "Diorama Explainer":
 *   "ละหมาด ‘ข้างใน’ กะอ์บะฮ์ ได้โดยไม่ต้องเข้าไป" — the story of Hijr Ismail (al-Hatim).
 *
 * One continuous miniature world, one continuous camera; each scene mutates the world
 * (old walls → Quraysh rebuild → shortened building + half-circle wall → kiswa → Ibn al-Zubayr → today).
 * Visual beats are keyed to subtitle cue starts so objects pop exactly when the word is spoken.
 * No people/faces are drawn for the Prophet ﷺ or the Sahabah — only faceless pilgrims as tiny pawns.
 */
import React from 'react';
import { AbsoluteFill, useCurrentFrame, useVideoConfig } from 'remotion';
import { ThaiFontLoader, THAI_FONT_FAMILY } from '../../components/ThaiFontLoader';
import { ArabicText } from '../../components/fx';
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
  ringWalkers,
  type CamKey,
  type DioCamera,
  type Debris,
  type GroundSpec,
  type Overlay,
  type Pawn,
  type Solid,
  type V3,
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
  arabic?: string;
  startFrame: number;
  endFrame: number;
  durationFrames?: number;
  cues?: Cue[];
}

export interface HijrIsmailProps {
  fps: number;
  totalFrames: number;
  scenes: TLScene[];
  cues: Cue[];
}

// Fallback (studio preview without timeline): distribute scenes evenly with estimated cues.
function buildDefaultProps(): HijrIsmailProps {
  const fps = 30;
  let cursor = 0;
  const scenes: TLScene[] = [];
  const cues: Cue[] = [];
  for (const sc of rawScript.scenes as Array<{
    id: string;
    title?: string;
    source?: string;
    arabic?: string;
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
    scenes.push({ id: sc.id, title: sc.title, source: sc.source, arabic: sc.arabic, startFrame: cursor, endFrame: cursor + dur, cues: sceneCues });
    cursor += dur;
  }
  return { fps, totalFrames: cursor + 40, scenes, cues };
}

export const DEFAULT_HIJR_PROPS: HijrIsmailProps = buildDefaultProps();

// ---------------------------------------------------------------------------
// World constants (1 m ≈ 20 units)
// ---------------------------------------------------------------------------

const K_W = 220; // Kaaba x extent (Quraysh build)
const K_D = 240;
const K_H = 260;
const K_LEFT = -K_W / 2; // -110: wall facing the Hijr
const IBRAHIM_EXTRA = 60; // ≈ 3 m / 6 cubits of the Hijr that belong to the House
const HIJR_R_OUT = 178;
const HIJR_R_IN = 164;
const HIJR_A0 = 98;
const HIJR_A1 = 262;
const HIJR_H = 28;
const HIJR_CENTER: V3 = [K_LEFT - 70, 0, 0];

const BASE_CAM: DioCamera = { yaw: 35, pitch: 38, zoom: 1, target: [0, 0, 60], cx: 540, cy: 860 };

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function cueStarts(scene: TLScene): number[] {
  return (scene.cues || []).map((c) => c.startFrame - scene.startFrame);
}

/** local frame of cue i (clamped) */
function cueF(starts: number[], i: number, fallback: number): number {
  if (starts.length === 0) return fallback;
  return starts[Math.max(0, Math.min(starts.length - 1, i))];
}

function kaaba(
  key: string,
  opts: { leftX?: number; build?: number; side?: 'kiswa' | 'brick' | 'stone'; ghost?: number; emphasis?: number; courses?: boolean } = {},
): Solid {
  const leftX = opts.leftX ?? K_LEFT;
  const rightX = K_W / 2;
  const w = rightX - leftX;
  const side = opts.side ?? 'kiswa';
  const color = side === 'kiswa' ? DIO.kiswa : side === 'brick' ? DIO.brick : DIO.stone;
  return box(
    key,
    leftX + w / 2,
    0,
    w,
    K_D,
    K_H,
    {
      color,
      topColor: side === 'kiswa' ? '#3A332D' : undefined,
      side,
      course: 16,
      doorFace: 0,
      ghost: opts.ghost,
      emphasis: opts.emphasis,
    },
    { build: opts.build ?? 1, courses: opts.courses },
  );
}

function hijrWall(build: number, extra: Partial<Solid> = {}): Solid[] {
  return arcWall(
    'hijr',
    HIJR_CENTER[0] + 70,
    0,
    HIJR_R_OUT,
    HIJR_R_IN,
    HIJR_A0,
    HIJR_A1,
    HIJR_H,
    { color: DIO.marble, side: 'marble' },
    18,
    { build, ...extra },
  );
}

function maqamIbrahim(): Solid[] {
  // small golden cage on a white base, in front of the door (east)
  return [
    cylinder('maqam-base', 40, -250, 26, 10, { color: DIO.marble }, 8),
    cylinder('maqam', 40, -250, 18, 34, { color: DIO.gold }, 8, { lift: 10 }),
  ];
}

function plazaGround(rings = true): GroundSpec {
  return {
    tile: 46,
    extent: 2200,
    plazaColor: '#F1EADC',
    tileColor: 'rgba(58,48,38,0.13)',
    rings: rings
      ? [
          { cx: 0, cy: 0, r: 330, dash: '2 10', opacity: 0.55 },
          { cx: 0, cy: 0, r: 470, opacity: 0.35 },
          { cx: 0, cy: 0, r: 640, opacity: 0.25 },
        ]
      : [],
  };
}

const SAND_GROUND: GroundSpec = { tile: 0, extent: 4000, plazaColor: '#E6D7B8' };

function tawafPawns(frame: number, fps: number, count: number, seed: string, opacity = 1): Pawn[] {
  return ringWalkers(count, 0, 0, 300, 560, frame, 9, fps, seed).map((p, i) => ({
    key: `${seed}-${i}`,
    pos: p,
    size: 30,
    color: i % 5 === 0 ? DIO.pawnDark : DIO.pawnLight,
    opacity,
  }));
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

const S1: Builder = (lf, dur, cs, frame, fps) => ({
  ground: plazaGround(),
  solids: [kaaba('k'), ...hijrWall(1), ...maqamIbrahim()],
  pawns: tawafPawns(frame, fps, 46, 'tw1'),
  overlays: [
    { kind: 'tag', at: [HIJR_CENTER[0] - 40, 0, HIJR_H + 40], text: '?', appear: cueF(cs, 2, dur * 0.4), tone: 'gold', size: 64 },
    { kind: 'arrow', cx: 0, cy: 0, r: 600, a0: 200, a1: 300, appear: cueF(cs, 4, dur * 0.7), color: DIO.green },
  ],
  camKeys: [
    { at: 0, yaw: 8, pitch: 62, zoom: 0.62, target: [0, 0, 40] },
    { at: dur * 0.55, yaw: 26, pitch: 44, zoom: 0.9, target: [-60, 0, 60] },
    { at: dur, yaw: 35, pitch: 38, zoom: 1.12, target: [-120, 0, 60] },
  ],
});

const OLD_LEFT = K_LEFT - IBRAHIM_EXTRA; // Ibrahim foundation includes ~3 m of today's Hijr
const OLD_H = 46; // "about a man's height" (slightly above 2 m)

function oldWalls(build: number, courses = true): Solid[] {
  const t = 14;
  const w = K_W / 2 - OLD_LEFT;
  const cx = OLD_LEFT + w / 2;
  const st = { color: DIO.stone, side: 'stone' as const, course: 9 };
  return [
    box('ow-front', cx, -K_D / 2 + t / 2, w, t, OLD_H, st, { build, courses }),
    box('ow-back', cx, K_D / 2 - t / 2, w, t, OLD_H, st, { build, courses }),
    box('ow-left', OLD_LEFT + t / 2, 0, t, K_D - 2 * t, OLD_H, st, { build, courses }),
    box('ow-right', K_W / 2 - t / 2, 0, t, K_D - 2 * t, OLD_H, st, { build, courses }),
  ];
}

const S2: Builder = (lf, dur, cs, frame, fps) => {
  const b = easeOutCubic(prog(lf, cueF(cs, 2, dur * 0.3) - 6, dur * 0.3));
  return {
    ground: SAND_GROUND,
    solids: oldWalls(b),
    pawns: [{ key: 'scale-man', pos: [K_W / 2 + 40, -K_D / 2 - 30, 0], size: 36, color: DIO.pawnDark, opacity: clamp01((lf - cueF(cs, 4, dur * 0.6)) / 8) }],
    debris: { count: 22, seed: 'old', radius: 520, zMin: 120, zMax: 520, size: 12, color: DIO.stone, opacity: 0.85 },
    overlays: [
      { kind: 'dim', from: [K_W / 2 + 40, -K_D / 2 - 30, 0], to: [K_W / 2 + 40, -K_D / 2 - 30, OLD_H], text: 'สูงราวตัวคน', appear: cueF(cs, 4, dur * 0.6), color: DIO.red },
      { kind: 'tag', at: [(OLD_LEFT + K_W / 2) / 2, 0, OLD_H + 70], text: 'ไม่มีหลังคา', appear: cueF(cs, 5, dur * 0.8), tone: 'gold', size: 42 },
    ],
    camKeys: [
      { at: 0, yaw: 20, pitch: 48, zoom: 1.25, target: [-30, 0, 30] },
      { at: dur, yaw: 40, pitch: 40, zoom: 1.7, target: [-40, 0, 20] },
    ],
  };
};

const S3: Builder = (lf, dur, cs, frame, fps) => {
  const crackAt = cueF(cs, 0, 6);
  const demolishAt = cueF(cs, 1, dur * 0.18);
  const rebuildAt = cueF(cs, 2, dur * 0.4);
  const down = 1 - easeInOutCubic(prog(lf, demolishAt, 22));
  const up = prog(lf, rebuildAt, dur * 0.5);
  const solids: Solid[] = [];
  if (down > 0.01) solids.push(...oldWalls(down, false));
  // Ibrahim footprint ghost on the ground (they intend to rebuild on it)
  solids.push(
    box('ibr-outline', (OLD_LEFT + K_W / 2) / 2, 0, K_W / 2 - OLD_LEFT, K_D, 1, { color: DIO.gold, opacity: clamp01((lf - demolishAt) / 12) }, { outlineOnly: true }),
  );
  if (up > 0) {
    solids.push(kaaba('k-brick', { leftX: OLD_LEFT, side: 'brick', build: up * 0.55, courses: true }));
  }
  const shake = lf > crackAt && lf < demolishAt ? Math.sin(lf * 2.3) * 2.5 : 0;
  // flash flood: a thin water sheet surges in around the old walls, then drains away
  const flood = easeOutCubic(prog(lf, crackAt, 14)) * (1 - easeInOutCubic(prog(lf, demolishAt - 6, 26)));
  if (flood > 0.02) {
    solids.unshift(box('flood', -30, 0, 620, 520, 9 * flood, { color: '#86AEBF', opacity: 0.5 * flood, side: 'plain' }, {}));
  }
  return {
    ground: SAND_GROUND,
    solids,
    pawns: [],
    debris: { count: 30, seed: 'reb', radius: 480, zMin: 80, zMax: 460, size: 11, color: DIO.brick, opacity: 0.9 },
    overlays: [
      { kind: 'tag', at: [OLD_LEFT - 60, -K_D / 2 - 40, 30], text: 'น้ำหลาก 🌊 กำแพงร้าว', appear: crackAt + 2, tone: 'red', size: 36, dy: -40, until: demolishAt + 8 },
      { kind: 'pin', at: [K_W / 2, -K_D / 2, 150], text: 'ทรัพย์บริสุทธิ์ ✓', appear: cueF(cs, 4, dur * 0.45), side: 'right', dx: -40, dy: -170 },
      { kind: 'tag', at: [OLD_LEFT - 150, -K_D / 2, 260], text: '✕ ดอกเบี้ย', appear: cueF(cs, 5, dur * 0.65), tone: 'red', size: 36 },
      { kind: 'tag', at: [OLD_LEFT - 150, -K_D / 2, 170], text: '✕ การกดขี่', appear: cueF(cs, 7, dur * 0.82), tone: 'red', size: 36 },
    ],
    camKeys: [
      { at: 0, yaw: 40 + shake, pitch: 40, zoom: 1.55, target: [-40, 0, 20] },
      { at: dur * 0.45, yaw: 32, pitch: 36, zoom: 1.4, target: [-50, 0, 70] },
      { at: dur, yaw: 24, pitch: 30, zoom: 1.2, target: [0, -60, 110] },
    ],
  };
};

const S3B: Builder = (lf, dur, cs) => {
  const doorAt = cueF(cs, 0, 6);
  const stairAt = cueF(cs, 1, dur * 0.2);
  const roofAt = cueF(cs, 2, dur * 0.45);
  const chooseAt = cueF(cs, 4, dur * 0.7);
  const DOOR_Y = -K_D / 2;
  const DOOR_X = 40;
  const DOOR_LIFT = 70;
  const door = easeOutBack(prog(lf, doorAt, 16));
  const stairs = easeOutCubic(prog(lf, stairAt, 18));
  const roof = easeOutCubic(prog(lf, roofAt, 20));
  const solids: Solid[] = [kaaba('k-brick', { leftX: K_LEFT, side: 'brick', courses: true })];
  solids.push(
    box('door', DOOR_X, DOOR_Y - 2, 54, 4, 92 * door, { color: DIO.gold, stroke: DIO.goldDeep, emphasis: door > 0.5 ? 0.6 : 0 }, { lift: DOOR_LIFT, build: door > 0.02 ? 1 : 0 }),
  );
  // 4-step stair up to the raised door
  for (let i = 0; i < 4; i++) {
    const s = clamp01(stairs * 4 - (3 - i) * 0.6);
    if (s > 0.02) {
      solids.push(
        box(`stair-${i}`, DOOR_X, DOOR_Y - 12 - (3 - i) * 14, 60, 14, (DOOR_LIFT / 4) * (i + 1) * s, { color: DIO.marble, side: 'marble' }, {}),
      );
    }
  }
  if (roof > 0.01) {
    solids.push(box('roof', 0, 0, K_W + 8, K_D + 8, 8, { color: '#6B5B47', top: 'roof', topColor: '#7A6850' }, { lift: K_H + (1 - roof) * 120 }));
  }
  return {
    ground: SAND_GROUND,
    solids,
    pawns: [
      { key: 'in-ok', pos: [DOOR_X + 90, DOOR_Y - 90, 0], size: 32, color: DIO.pawnLight, opacity: clamp01((lf - chooseAt) / 8) },
      { key: 'out-no', pos: [DOOR_X - 110, DOOR_Y - 90, 0], size: 32, color: DIO.pawnDark, opacity: clamp01((lf - chooseAt) / 8) },
    ],
    debris: { count: 18, seed: 'door', radius: 480, zMin: 160, zMax: 520, size: 10, color: DIO.brick, opacity: 0.8 },
    overlays: [
      { kind: 'dim', from: [DOOR_X + 50, DOOR_Y - 8, 0], to: [DOOR_X + 50, DOOR_Y - 8, DOOR_LIFT], text: 'ประตูสูงจากพื้น', appear: doorAt + 14, color: DIO.red },
      { kind: 'tag', at: [DOOR_X, DOOR_Y - 40, 4], text: 'บันได', appear: stairAt + 8, size: 32, dy: 40 },
      { kind: 'tag', at: [0, 0, K_H + 60], text: 'หลังคา', appear: roofAt + 14, tone: 'gold', size: 38, dy: -30 },
      { kind: 'mark', at: [DOOR_X + 90, DOOR_Y - 90, 70], mark: 'check', appear: chooseAt + 14, size: 64 },
      { kind: 'mark', at: [DOOR_X - 110, DOOR_Y - 90, 70], mark: 'x', appear: chooseAt + 26, size: 64 },
    ],
    camKeys: [
      { at: 0, yaw: 24, pitch: 30, zoom: 1.2, target: [0, -60, 110] },
      { at: dur * 0.6, yaw: 18, pitch: 26, zoom: 1.3, target: [20, -80, 90] },
      { at: dur, yaw: 26, pitch: 34, zoom: 1.12, target: [-30, -20, 100] },
    ],
  };
};

const S4: Builder = (lf, dur, cs) => {
  const shortAt = cueF(cs, 2, dur * 0.25);
  const shrink = easeInOutCubic(prog(lf, shortAt, 26));
  const leftX = OLD_LEFT + (K_LEFT - OLD_LEFT) * shrink;
  const grow = 0.55 + 0.45 * easeOutCubic(prog(lf, shortAt + 10, dur * 0.35));
  const arcAt = cueF(cs, 4, dur * 0.62);
  const arc = easeOutCubic(prog(lf, arcAt, 26));
  return {
    ground: SAND_GROUND,
    solids: [
      box('ibr-outline', (OLD_LEFT + K_W / 2) / 2, 0, K_W / 2 - OLD_LEFT, K_D, 1, { color: DIO.gold }, { outlineOnly: true }),
      kaaba('k-brick', { leftX, side: 'brick', build: grow, courses: true }),
      ...hijrWall(arc),
    ],
    pawns: [],
    debris: { count: 16, seed: 'sh', radius: 520, zMin: 200, zMax: 520, size: 10, color: DIO.brick, opacity: 0.8 },
    overlays: [
      { kind: 'tag', at: [OLD_LEFT + IBRAHIM_EXTRA / 2, -K_D / 2 - 20, 0], text: 'ฐานเดิมของนบีอิบรอฮีม', appear: cueF(cs, 3, dur * 0.45), tone: 'gold', size: 32, dy: 40 },
      { kind: 'dim', from: [OLD_LEFT, -K_D / 2 - 10, 2], to: [K_LEFT, -K_D / 2 - 10, 2], appear: cueF(cs, 2, dur * 0.3), color: DIO.red },
      { kind: 'tag', at: [HIJR_CENTER[0] - 60, 0, HIJR_H + 30], text: 'กำแพงครึ่งวงกลม', appear: arcAt + 10, size: 34 },
    ],
    camKeys: [
      { at: 0, yaw: 26, pitch: 34, zoom: 1.12, target: [-30, 0, 90] },
      { at: dur * 0.5, yaw: 34, pitch: 44, zoom: 1.15, target: [-100, 0, 60] },
      { at: dur, yaw: 40, pitch: 52, zoom: 1.12, target: [-130, 0, 30] },
    ],
  };
};

const S5: Builder = (lf, dur, cs, frame, fps) => {
  const nameAt = cueF(cs, 1, dur * 0.2);
  const openAt = cueF(cs, 2, dur * 0.3);
  const sixAt = cueF(cs, 3, dur * 0.5);
  const partAt = cueF(cs, 5, dur * 0.8);
  const kiswa = easeOutCubic(prog(lf, 0, 18));
  const slab = easeOutCubic(prog(lf, partAt, 16));
  return {
    ground: plazaGround(false),
    solids: [
      kiswa < 1 ? kaaba('k-brick', { side: 'brick', ghost: 0 }) : kaaba('k'),
      ...hijrWall(1),
      box('house-part', K_LEFT - IBRAHIM_EXTRA / 2, 0, IBRAHIM_EXTRA, K_D - 40, 3, { color: DIO.highlight, opacity: 0.85 * slab, emphasis: slab }, { build: slab }),
    ],
    pawns: tawafPawns(frame, fps, 20, 'tw5', 0.9),
    overlays: [
      { kind: 'tag', at: [HIJR_CENTER[0] - 150, -70, HIJR_H], text: 'ฮิจรฺอิสมาอีล', appear: nameAt, tone: 'gold', size: 50, dy: -50, until: partAt - 4 },
      { kind: 'dim', from: [K_LEFT - IBRAHIM_EXTRA, K_D / 2 - 10, 6], to: [K_LEFT, K_D / 2 - 10, 6], text: '≈ 3 ม. (6 ศอก)', appear: sixAt, color: DIO.red },
      { kind: 'tag', at: [HIJR_CENTER[0] + 70 + Math.cos((HIJR_A0 * Math.PI) / 180) * 171, Math.sin((HIJR_A0 * Math.PI) / 180) * 171, HIJR_H], text: 'ทางเข้า', appear: openAt, size: 30, dy: -34, until: sixAt },
      { kind: 'tag', at: [HIJR_CENTER[0] + 70 + Math.cos((HIJR_A1 * Math.PI) / 180) * 171, Math.sin((HIJR_A1 * Math.PI) / 180) * 171, HIJR_H], text: 'ทางเข้า', appear: openAt + 6, size: 30, dy: -34, until: sixAt },
      { kind: 'tag', at: [K_LEFT - IBRAHIM_EXTRA / 2, -K_D / 2 + 40, 4], text: 'ส่วนหนึ่งของกะอ์บะฮ์', appear: partAt + 6, size: 36, dy: 130 },
    ],
    camKeys: [
      { at: 0, yaw: 40, pitch: 52, zoom: 1.08, target: [-130, 0, 30] },
      { at: dur * 0.5, yaw: 50, pitch: 60, zoom: 1.35, target: [-170, 0, 10] },
      { at: dur, yaw: 56, pitch: 64, zoom: 1.55, target: [-170, 0, 0] },
    ],
  };
};

const S6: Builder = (lf, dur, cs) => {
  const enterAt = cueF(cs, 3, dur * 0.4);
  const prayAt = cueF(cs, 4, dur * 0.6);
  const rug = easeOutBack(prog(lf, prayAt, 14));
  return {
    ground: plazaGround(false),
    solids: [
      kaaba('k'),
      ...hijrWall(1),
      box('house-part', K_LEFT - IBRAHIM_EXTRA / 2, 0, IBRAHIM_EXTRA, K_D - 40, 3, { color: DIO.highlight, opacity: 0.85 }),
      box('rug', K_LEFT - IBRAHIM_EXTRA / 2 - 4, 10, 30, 52 * rug, 3, { color: '#3E7A57', top: 'planks', topColor: '#4E8F68' }, { lift: 3, build: rug > 0.02 ? 1 : 0 }),
    ],
    pawns: [],
    overlays: [
      { kind: 'arrow', cx: K_LEFT - 70, cy: 0, r: 150, a0: 250, a1: 200, z: 4, appear: enterAt, color: DIO.green },
      { kind: 'pin', at: [K_LEFT - IBRAHIM_EXTRA / 2 - 4, 10, 6], text: 'ละหมาดที่นี่', appear: prayAt + 4, side: 'left', dx: -150, dy: -120 },
    ],
    camKeys: [
      { at: 0, yaw: 56, pitch: 64, zoom: 1.55, target: [-170, 0, 0] },
      { at: dur, yaw: 66, pitch: 72, zoom: 1.8, target: [-150, 10, 0] },
    ],
  };
};

const S7: Builder = (lf, dur, cs, frame, fps) => {
  const wantAt = cueF(cs, 0, 0);
  const noAt = cueF(cs, 1, dur * 0.15);
  const zubayrAt = cueF(cs, 4, dur * 0.55);
  const backAt = cueF(cs, 5, dur * 0.72);
  const ghostIn = prog(lf, wantAt + 4, 14) * (1 - prog(lf, noAt + 24, 14));
  const ext = easeInOutCubic(prog(lf, zubayrAt, 24)) * (1 - easeInOutCubic(prog(lf, backAt, 24)));
  const leftX = K_LEFT - IBRAHIM_EXTRA * ext;
  const arc = 1 - ext;
  const solids: Solid[] = [kaaba('k', { leftX }), ...hijrWall(Math.max(0.001, arc))];
  if (ghostIn > 0.01) {
    solids.push(
      box('ghost-ibr', K_LEFT - IBRAHIM_EXTRA / 2, 0, IBRAHIM_EXTRA, K_D, K_H, { color: DIO.highlight, ghost: 1 - 0.6 * ghostIn, emphasis: ghostIn }, {}),
    );
  }
  return {
    ground: plazaGround(),
    solids,
    pawns: tawafPawns(frame, fps, 30, 'tw7', 0.85),
    overlays: [
      { kind: 'mark', at: [K_LEFT - IBRAHIM_EXTRA / 2, 0, K_H + 40], mark: 'x', appear: noAt + 6, size: 70, until: noAt + 40 },
      { kind: 'tag', at: [K_LEFT - IBRAHIM_EXTRA / 2, 0, K_H + 40], text: 'ฮ.ศ. 64 · อิบนุซุบัยร์', appear: cueF(cs, 3, dur * 0.45), tone: 'gold', size: 38, dy: -80, until: backAt + 10 },
      { kind: 'tag', at: [0, -K_D / 2, K_H + 40], text: 'แบบของกุเรช · จนถึงวันนี้', appear: backAt + 16, size: 34, dy: -40 },
    ],
    camKeys: [
      { at: 0, yaw: 66, pitch: 72, zoom: 1.8, target: [-150, 10, 0] },
      { at: dur * 0.2, yaw: 30, pitch: 36, zoom: 0.92, target: [-60, 0, 110] },
      { at: dur * 0.7, yaw: 18, pitch: 34, zoom: 0.92, target: [-60, 0, 110] },
      { at: dur, yaw: 12, pitch: 40, zoom: 0.86, target: [-60, 0, 90] },
    ],
  };
};

const S8: Builder = (lf, dur, cs, frame, fps) => {
  const outsideAt = cueF(cs, 1, dur * 0.2);
  const cutAt = cueF(cs, 3, dur * 0.5);
  const noCountAt = cueF(cs, 5, dur * 0.82);
  // one red pawn trying to cut through the Hijr (from one opening to the other)
  const cutP = easeInOutCubic(prog(lf, cutAt, dur * 0.3));
  const p0: V3 = [K_LEFT - 20, K_D / 2 - 14, 0];
  const p1: V3 = [K_LEFT - 20, -K_D / 2 + 14, 0];
  const cutPawn: Pawn = {
    key: 'cutter',
    pos: [p0[0] - Math.sin(cutP * Math.PI) * 70, p0[1] + (p1[1] - p0[1]) * cutP, 0],
    size: 32,
    color: DIO.red,
    opacity: clamp01((lf - cutAt) / 8),
  };
  return {
    ground: plazaGround(),
    solids: [kaaba('k'), ...hijrWall(1), ...maqamIbrahim()],
    pawns: [...tawafPawns(frame, fps, 40, 'tw8'), cutPawn],
    overlays: [
      { kind: 'arrow', cx: 0, cy: 0, r: 330, a0: 60, a1: 250, appear: outsideAt, color: DIO.green },
      { kind: 'mark', at: [HIJR_CENTER[0] - 20, 0, 60], mark: 'x', appear: noCountAt, size: 96 },
      { kind: 'tag', at: [HIJR_CENTER[0] - 20, 0, 60], text: 'รอบนี้ไม่นับ', appear: noCountAt + 8, tone: 'red', size: 36, dy: 90 },
      { kind: 'tag', at: [0, -330, 0], text: 'เดินอ้อมนอกฮิจรฺ ✓', appear: outsideAt + 18, size: 34, dy: 50 },
    ],
    camKeys: [
      { at: 0, yaw: 12, pitch: 40, zoom: 0.86, target: [-60, 0, 90] },
      { at: dur * 0.4, yaw: 30, pitch: 66, zoom: 0.78, target: [-80, 0, 0] },
      { at: dur, yaw: 40, pitch: 70, zoom: 0.95, target: [-110, 0, 0] },
    ],
  };
};

const S9: Builder = (lf, dur, cs, frame, fps) => ({
  ground: plazaGround(),
  solids: [kaaba('k'), ...hijrWall(1), ...maqamIbrahim(), box('house-part', K_LEFT - IBRAHIM_EXTRA / 2, 0, IBRAHIM_EXTRA, K_D - 40, 3, { color: DIO.highlight, opacity: 0.7 })],
  pawns: tawafPawns(frame, fps, 70, 'tw9'),
  overlays: [{ kind: 'tag', at: [HIJR_CENTER[0] - 40, 0, HIJR_H + 30], text: 'ละหมาดในฮิจรฺ 🤍', appear: cueF(cs, 2, dur * 0.3), tone: 'gold', size: 40 }],
  camKeys: [
    { at: 0, yaw: 40, pitch: 70, zoom: 0.95, target: [-110, 0, 0] },
    { at: dur, yaw: 75, pitch: 46, zoom: 0.6, target: [-30, 0, 40] },
  ],
});

const BUILDERS: Record<string, Builder> = {
  s1_hook: S1,
  s2_old_kaaba: S2,
  s3_quraysh_rebuild: S3,
  s3b_raised_door: S3B,
  s4_short_money: S4,
  s5_hijr_name: S5,
  s6_aisha: S6,
  s7_history: S7,
  s8_tawaf_rule: S8,
  s9_closing: S9,
};

// Scenes where the whole world swaps (time travel) → soft paper flash at the cut
const PAPER_FLASH_INTO = new Set(['s2_old_kaaba', 's5_hijr_name']);

// ---------------------------------------------------------------------------
// Composition
// ---------------------------------------------------------------------------

export const HijrIsmail: React.FC<Partial<HijrIsmailProps>> = (props) => {
  const frame = useCurrentFrame();
  const { fps, width, height } = useVideoConfig();
  const scenes = props.scenes && props.scenes.length > 0 ? props.scenes : DEFAULT_HIJR_PROPS.scenes;
  const cues = props.cues && props.cues.length > 0 ? props.cues : DEFAULT_HIJR_PROPS.cues;

  let idx = scenes.findIndex((s) => frame >= s.startFrame && frame < s.endFrame);
  if (idx < 0) idx = frame < scenes[0].startFrame ? 0 : scenes.length - 1;
  const scene = scenes[idx];
  const dur = Math.max(1, scene.endFrame - scene.startFrame);
  const lf = frame - scene.startFrame;
  const builder = BUILDERS[scene.id] || S1;
  const world = builder(lf, dur, cueStarts(scene), frame, fps);
  const camera = cameraAt(lf, world.camKeys, BASE_CAM);

  const flash = PAPER_FLASH_INTO.has(scene.id) ? Math.max(0, 1 - lf / 12) * 0.85 : 0;
  const isLast = idx === scenes.length - 1;
  const tailStart = scene.endFrame - Math.round(fps * 1.2);

  // Source label pops with the scene
  const srcIn = easeOutCubic(prog(lf, 6, 12));
  const arabicIn = prog(lf, cueStarts(scene)[4] ?? dur * 0.55, 20);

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
            top: 250,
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
              fontSize: 62,
              lineHeight: 1.4,
              textAlign: 'center',
              color: DIO.ink,
              boxShadow: '0 9px 0 rgba(58,48,38,0.18)',
            }}
          >
            ละหมาด <span style={{ background: DIO.highlight, borderRadius: 12, padding: '0 10px' }}>‘ข้างใน’</span> กะอ์บะฮ์
            <br />
            ได้โดยไม่ต้องเข้าไป?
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
            maxWidth: 760,
            background: 'rgba(255,253,247,0.94)',
            border: `2px solid ${DIO.inkSoft}`,
            borderRadius: 14,
            padding: '6px 18px 9px',
            fontSize: 30,
            fontWeight: 700,
            lineHeight: 1.42,
            color: DIO.ink,
            opacity: srcIn,
            transform: `translateY(${((1 - srcIn) * -14).toFixed(1)}px)`,
          }}
        >
          📖 {scene.source}
        </div>
      ) : null}

      {/* Arabic hadith line (scene 6) */}
      {scene.arabic ? (
        <div
          style={{
            position: 'absolute',
            top: 380,
            left: 70,
            right: 70,
            background: 'rgba(255,253,247,0.95)',
            border: `2.5px solid ${DIO.ink}`,
            borderRadius: 22,
            padding: '14px 24px 18px',
            opacity: arabicIn,
            boxShadow: '0 8px 0 rgba(58,48,38,0.14)',
          }}
        >
          <ArabicText text={scene.arabic} fontSize={46} color={DIO.ink} glow={false} progress={arabicIn} />
          <div style={{ textAlign: 'center', fontSize: 30, fontWeight: 700, color: DIO.inkSoft, lineHeight: 1.45, paddingTop: 4 }}>
            “จงละหมาดในฮิจรฺ … เพราะมันคือส่วนหนึ่งของบัยตุลลอฮ์”
          </div>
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
              padding: '10px 40px 18px',
              boxShadow: '0 8px 0 rgba(58,48,38,0.16)',
            }}
          >
            <ArabicText text="وَاللَّهُ أَعْلَمُ" fontSize={60} color={DIO.ink} glow={false} progress={1} />
            <div style={{ textAlign: 'center', fontSize: 36, fontWeight: 800, color: DIO.ink, lineHeight: 1.4 }}>วัลลอฮุอะอฺลัม</div>
          </div>
        </div>
      )}

      <DioramaSeriesTag text="รู้หรือไม่ ?" top={150} side="left" />
      <DioramaCaption cues={cues} frame={frame} fps={fps} bottom={330} />
      <CornerWatermark brand="jaisangob" />

      {flash > 0.01 && <AbsoluteFill style={{ background: DIO.paper, opacity: flash }} />}
    </AbsoluteFill>
  );
};
