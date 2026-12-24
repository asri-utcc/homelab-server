/**
 * look-47 "Diorama Explainer" — ย่อโลกมายำ: "โรงงานเปลี่ยนน้ำทะเลเป็นเกลือได้ยังไง?"
 *
 * One miniature production line laid out along +x (sea → pump/filters → solar ponds → purifier →
 * 3-effect vacuum evaporators → centrifuge + dryer → iodine mixer → bagging). Like the 4-stroke-engine
 * reel that inspired it, the line is assembled station by station: every scene builds the next station
 * while the earlier ones keep running (water dots flow through the pipes). Overlay beats are keyed to
 * subtitle cue starts (same grammar as DioramaHijrIsmail / QuakeTower).
 */
import React from 'react';
import { AbsoluteFill, random, useCurrentFrame, useVideoConfig } from 'remotion';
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
  easeInOutCubic,
  easeOutBack,
  easeOutCubic,
  prog,
  type CamKey,
  type DioCamera,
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
  startFrame: number;
  endFrame: number;
  durationFrames?: number;
  cues?: Cue[];
}

export interface SaltFactoryProps {
  fps: number;
  totalFrames: number;
  scenes: TLScene[];
  cues: Cue[];
}

function buildDefaultProps(): SaltFactoryProps {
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
    const dur = Math.round((sc.narration.length / 15) * fps) + 15;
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

export const DEFAULT_SALT_PROPS: SaltFactoryProps = buildDefaultProps();

// ---------------------------------------------------------------------------
// World constants (x → along the line, y → depth, z → up)
// ---------------------------------------------------------------------------

const BASE_CAM: DioCamera = { yaw: 24, pitch: 34, zoom: 1, target: [0, 0, 60], cx: 540, cy: 880 };

const C = {
  sea: '#7FB3C8',
  seaTop: '#93C4D6',
  foam: '#F4FAFB',
  steel: '#A9B3B5',
  steelTop: '#C8D0D1',
  steelDark: '#7E898C',
  brine: ['#93C4D6', '#A6CDCB', '#BCD8C9', '#D3E3CB'],
  clear: '#CFE8F0',
  sludge: '#9C8565',
  salt: '#FFFFFF',
  saltShade: '#EDEFF0',
  steam: '#FBFBF8',
  hot: '#D9643A',
  iodine: '#8A6A9A',
  bag: '#FFFDF7',
  belt: '#5E5548',
};

const PIPE_Z = 8;
const PIPE_W = 12;

// Station anchors
const X = {
  sea: -1330,
  screen: -1100,
  pump: -1030,
  filter: -900,
  pond: [-730, -575, -420],
  purify: -215,
  evap: [-20, 115, 250],
  fuge: 420,
  dryer: 600,
  iodine: 790,
  pack: 940,
  pallet: 1090,
};

const POND_W = 130;
const POND_D = 270;
const EVAP_R = 52;
const EVAP_H = 220;

const GROUND: GroundSpec = {
  tile: 46,
  extent: 2600,
  plazaColor: '#F1EADC',
  tileColor: 'rgba(58,48,38,0.11)',
  rings: [],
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

const frac = (v: number) => v - Math.floor(v);

/** Straight pipe between two x positions at depth y (axis-aligned along x). */
function pipeX(key: string, x0: number, x1: number, y: number, z = PIPE_Z, build = 1, color = C.steel): Solid {
  const len = Math.abs(x1 - x0) * clamp01(build);
  const xa = Math.min(x0, x1);
  return box(key, xa + len / 2, y, Math.max(0.1, len), PIPE_W, PIPE_W, { color, topColor: C.steelTop, side: 'plain' }, { z });
}

/** Pipe along y. */
function pipeY(key: string, x: number, y0: number, y1: number, z = PIPE_Z, build = 1, color = C.steel): Solid {
  const len = Math.abs(y1 - y0) * clamp01(build);
  const ya = Math.min(y0, y1);
  return box(key, x, ya + len / 2, PIPE_W, Math.max(0.1, len), PIPE_W, { color, topColor: C.steelTop, side: 'plain' }, { z });
}

/** Vertical riser pipe. */
function riser(key: string, x: number, y: number, z0: number, h: number, build = 1): Solid {
  return box(key, x, y, PIPE_W, PIPE_W, Math.max(0.1, h * clamp01(build)), { color: C.steel, topColor: C.steelTop, side: 'plain' }, { z: z0 });
}

/** Little cubes travelling along a polyline (water / brine / salt flow). */
function flow(key: string, path: V3[], frame: number, n: number, color: string, speed = 0.012, size = 9, opacity = 1): Solid[] {
  if (opacity <= 0.01) return [];
  const seg: number[] = [];
  let total = 0;
  for (let i = 0; i < path.length - 1; i++) {
    const [a, b] = [path[i], path[i + 1]];
    const l = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    seg.push(l);
    total += l;
  }
  const out: Solid[] = [];
  for (let k = 0; k < n; k++) {
    let d = frac(k / n + frame * speed) * total;
    let i = 0;
    while (i < seg.length - 1 && d > seg[i]) {
      d -= seg[i];
      i++;
    }
    const t = seg[i] > 0 ? Math.min(1, d / seg[i]) : 0;
    const a = path[i];
    const b = path[i + 1];
    const p: V3 = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
    out.push(box(`${key}-${k}`, p[0], p[1], size, size, size, { color, opacity }, { z: p[2] }));
  }
  return out;
}

/** Rising / falling particles inside a cylindrical volume. */
function column(
  key: string,
  x: number,
  y: number,
  r: number,
  z0: number,
  z1: number,
  frame: number,
  n: number,
  color: string,
  dir: 1 | -1,
  speed = 0.02,
  size = 6,
  opacity = 1,
): Solid[] {
  if (opacity <= 0.01) return [];
  const out: Solid[] = [];
  for (let k = 0; k < n; k++) {
    const s = `${key}-${k}`;
    const a = random(`${s}-a`) * Math.PI * 2;
    const rr = r * Math.sqrt(random(`${s}-r`));
    const ph = frac(random(`${s}-p`) + frame * speed * (0.7 + 0.6 * random(`${s}-v`)));
    const z = dir > 0 ? z0 + (z1 - z0) * ph : z1 - (z1 - z0) * ph;
    const fade = Math.min(1, Math.min(ph, 1 - ph) * 6);
    out.push(
      box(s, x + Math.cos(a) * rr, y + Math.sin(a) * rr, size, size, size, { color, opacity: opacity * fade }, { z, spin: random(`${s}-sp`) * 90 }),
    );
  }
  return out;
}

// ---------------------------------------------------------------------------
// Stations — each takes b (build 0..1) and the global frame (for motion)
// ---------------------------------------------------------------------------

function seaStation(frame: number): Solid[] {
  const out: Solid[] = [box('sea', X.sea, 0, 460, 1300, 6, { color: C.sea, topColor: C.seaTop, side: 'plain' })];
  for (let i = 0; i < 9; i++) {
    const yy = -560 + i * 140;
    const sx = Math.sin(frame * 0.05 + i * 1.7) * 40;
    out.push(box(`wave${i}`, X.sea - 40 + sx, yy, 120, 6, 2, { color: C.foam, opacity: 0.8 }, { z: 6 }));
  }
  // sea wall
  out.push(box('seawall', X.sea + 236, 0, 14, 1300, 18, { color: DIO.stone, side: 'stone', topColor: '#D9CBB0' }));
  return out;
}

function intakeStation(b: number, frame: number, run: number): Solid[] {
  const bs = (i: number) => clamp01(b * 4 - i);
  const out: Solid[] = [];
  // intake pipe from the sea
  out.push(pipeX('in-pipe', X.sea + 80, X.screen, 0, PIPE_Z, bs(0)));
  // screen (ตะแกรง) — frame + bars
  if (bs(1) > 0) {
    out.push(box('scr-base', X.screen + 10, 0, 34, 90, 8, { color: DIO.stone, side: 'stone' }, { build: bs(1) }));
    for (let i = 0; i < 6; i++) {
      out.push(box(`scr-bar${i}`, X.screen + 10, -36 + i * 14.4, 4, 4, 62, { color: C.steelDark, side: 'plain' }, { z: 8, build: bs(1) }));
    }
    out.push(box('scr-top', X.screen + 10, 0, 8, 90, 6, { color: C.steelDark, side: 'plain' }, { z: 70, build: bs(1) }));
  }
  out.push(pipeX('in-pipe2', X.screen + 28, X.pump - 30, 0, PIPE_Z, bs(1)));
  // pump: base + motor + housing
  if (bs(2) > 0) {
    out.push(box('pump-base', X.pump, 0, 80, 70, 10, { color: DIO.stone, side: 'stone' }, { build: bs(2) }));
    out.push(cylinder('pump-body', X.pump, 0, 26, 46, { color: DIO.red, topColor: '#E57C6F', side: 'plain' }, 16, { z: 10, build: bs(2) }));
    out.push(
      box('pump-motor', X.pump, -46, 34, 40, 30, { color: '#6E7F86', topColor: '#8C9BA1', side: 'plain' }, { z: 12, build: bs(2), spin: run > 0 ? Math.sin(frame * 1.7) * 1.5 : 0 }),
    );
  }
  out.push(pipeX('in-pipe3', X.pump + 26, X.filter - 40, 0, PIPE_Z, bs(2)));
  // twin sand filters
  if (bs(3) > 0) {
    out.push(pipeY('flt-manifold', X.filter - 40, -60, 60, PIPE_Z, bs(3)));
    for (const [i, yy] of [-60, 60].entries()) {
      out.push(cylinder(`flt${i}`, X.filter, yy, 36, 104, { color: C.steel, topColor: C.steelTop, side: 'plain' }, 18, { build: bs(3) }));
      out.push(cylinder(`flt${i}-cap`, X.filter, yy, 26, 12, { color: C.steelDark, side: 'plain' }, 14, { z: 104 * bs(3), build: bs(3) }));
      out.push(box(`flt${i}-sand`, X.filter - 37, yy, 2, 30, 34, { color: DIO.sand, side: 'plain' }, { z: 14, build: bs(3) }));
    }
    out.push(pipeX('flt-out', X.filter + 36, X.pond[0] - POND_W / 2 - 6, 0, PIPE_Z, bs(3)));
  }
  // water dots
  out.push(
    ...flow(
      'f-in',
      [
        [X.sea + 80, 0, PIPE_Z + PIPE_W],
        [X.pump, 0, PIPE_Z + PIPE_W],
        [X.filter - 40, 0, PIPE_Z + PIPE_W],
        [X.filter - 40, -60, PIPE_Z + PIPE_W],
      ],
      frame,
      10,
      C.seaTop,
      0.01,
      9,
      run,
    ),
  );
  return out;
}

/** salinity → pond colour index */
function pondStation(b: number, frame: number, evap: number): Solid[] {
  const out: Solid[] = [];
  X.pond.forEach((px, i) => {
    const bi = clamp01(b * 3 - i);
    if (bi <= 0) return;
    const wallC = { color: '#CDB896', topColor: '#DCCAA8', side: 'plain' as const };
    out.push(
      box(`pd${i}-wN`, px, -POND_D / 2, POND_W, 8, 14, wallC, { build: bi }),
      box(`pd${i}-wS`, px, POND_D / 2, POND_W, 8, 14, wallC, { build: bi }),
      box(`pd${i}-wW`, px - POND_W / 2, 0, 8, POND_D, 14, wallC, { build: bi }),
      box(`pd${i}-wE`, px + POND_W / 2, 0, 8, POND_D, 14, wallC, { build: bi }),
    );
    // water level drops a little as it evaporates; colour shifts toward pale brine
    const level = 10 - 3 * evap * (i / 2);
    const col = C.brine[Math.min(3, i + (evap > 0.5 ? 1 : 0))];
    out.push(box(`pd${i}-water`, px, 0, POND_W - 10, POND_D - 10, level * bi, { color: col, topColor: col, side: 'plain' }, { z: 1 }));
    // gate between ponds
    if (i < 2) out.push(pipeX(`pd${i}-gate`, px + POND_W / 2 + 4, X.pond[i + 1] - POND_W / 2 - 4, 90, 4, bi));
    // shimmer of evaporating vapour
    out.push(...column(`pd${i}-vap`, px, 0, 70, 16, 120, frame, 6, C.steam, 1, 0.012, 7, 0.55 * evap * bi));
  });
  return out;
}

function purifyStation(b: number, frame: number, settle: number): Solid[] {
  const bs = (i: number) => clamp01(b * 3 - i);
  const out: Solid[] = [];
  out.push(pipeX('pu-in', X.pond[2] + POND_W / 2 + 4, X.purify - 84, 0, PIPE_Z, bs(0)));
  if (bs(0) > 0) {
    // main settling tank (x-ray)
    out.push(cylinder('pu-tank', X.purify, 0, 82, 160, { color: C.steel, topColor: C.steelTop, side: 'plain', ghost: 0.82 }, 24, { build: bs(0) }));
    const mud = 6 + 22 * settle;
    out.push(cylinder('pu-mud', X.purify, 0, 76, mud * bs(0), { color: C.sludge, topColor: '#B09A78', side: 'plain' }, 22, { z: 1 }));
    const brineCol = settle > 0.6 ? C.clear : C.brine[3];
    out.push(
      cylinder('pu-brine', X.purify, 0, 76, (130 - mud) * bs(0), { color: brineCol, topColor: brineCol, side: 'plain', opacity: 0.85 }, 22, { z: mud + 1 }),
    );
    // impurities drifting down
    out.push(...column('pu-flake', X.purify, 0, 60, mud + 6, 128, frame, 16, C.sludge, -1, 0.014, 7, (1 - settle * 0.85) * bs(0)));
  }
  if (bs(1) > 0) {
    // dosing tank + line
    out.push(cylinder('pu-dose', X.purify - 40, 170, 24, 70, { color: DIO.green, topColor: '#6FB085', side: 'plain' }, 14, { build: bs(1) }));
    out.push(pipeY('pu-dose-l', X.purify - 40, 70, 146, 150, bs(1)));
    out.push(riser('pu-dose-r', X.purify - 40, 146, 70, 80, bs(1)));
  }
  out.push(pipeX('pu-out', X.purify + 82, X.evap[0] - EVAP_R, 0, PIPE_Z, bs(2)));
  return out;
}

function evapStation(b: number, frame: number, boil: number, crystals: number, steam: number, ghost = 0.8): Solid[] {
  const out: Solid[] = [];
  X.evap.forEach((ex, i) => {
    const bi = clamp01(b * 3 - i);
    if (bi <= 0) return;
    out.push(
      cylinder(`ev${i}`, ex, 0, EVAP_R, EVAP_H, { color: C.steel, topColor: C.steelTop, side: 'plain', ghost }, 22, { z: 20, build: bi }),
      cylinder(`ev${i}-dome`, ex, 0, 26, 30, { color: C.steelDark, topColor: C.steel, side: 'plain' }, 14, { z: 20 + EVAP_H * bi, build: bi }),
      cylinder(`ev${i}-leg`, ex, 0, 30, 20, { color: C.steelDark, side: 'plain' }, 12, { build: bi }),
    );
    // brine inside
    const level = 130 * bi;
    out.push(cylinder(`ev${i}-brine`, ex, 0, EVAP_R - 6, level, { color: C.clear, topColor: C.clear, side: 'plain', opacity: 0.8 }, 20, { z: 21 }));
    // crystal bed at the bottom
    const bed = 4 + 26 * crystals;
    if (crystals > 0.02) {
      out.push(cylinder(`ev${i}-bed`, ex, 0, EVAP_R - 8, bed, { color: C.salt, topColor: C.salt, side: 'plain' }, 20, { z: 21 }));
    }
    // boiling bubbles up, crystals down
    out.push(...column(`ev${i}-bub`, ex, 0, EVAP_R - 14, 30, 20 + level, frame + i * 7, 10, C.steam, 1, 0.03, 6, boil * bi));
    out.push(...column(`ev${i}-xtl`, ex, 0, EVAP_R - 16, 22 + bed, 20 + level - 10, frame + i * 11, 10, C.salt, -1, 0.016, 7, crystals > 0.02 ? Math.min(1, crystals * 3) * bi : 0));
    // vapour line to the next effect
    if (i < 2) {
      const zT = 20 + EVAP_H + 16;
      out.push(pipeX(`ev${i}-vap`, ex + 20, X.evap[i + 1] - EVAP_R + 4, 0, zT, bi * clamp01(steam * 3 + (b >= 1 ? 1 : 0)), C.steelDark));
      out.push(riser(`ev${i}-vapd`, X.evap[i + 1] - EVAP_R + 4, 0, 120, zT - 120, bi * clamp01(steam * 3 + (b >= 1 ? 1 : 0))));
      out.push(
        ...flow(
          `ev${i}-puff`,
          [
            [ex, 0, zT + PIPE_W],
            [X.evap[i + 1] - EVAP_R + 4, 0, zT + PIPE_W],
            [X.evap[i + 1] - EVAP_R + 4, 0, 130],
          ],
          frame,
          6,
          C.steam,
          0.02,
          10,
          steam,
        ),
      );
    }
    if (i < 2) out.push(pipeX(`ev${i}-link`, ex + EVAP_R, X.evap[i + 1] - EVAP_R, 40, PIPE_Z, bi));
  });
  // steam boiler for the first effect
  if (b > 0.2) {
    out.push(box('boiler', X.evap[0], -150, 70, 60, 60, { color: DIO.red, topColor: '#E57C6F', side: 'plain' }, { build: clamp01(b * 3) }));
    out.push(pipeY('boiler-l', X.evap[0], -120, -EVAP_R, 60, clamp01(b * 3)));
  }
  return out;
}

function dryStation(b: number, frame: number, run: number): Solid[] {
  const bs = (i: number) => clamp01(b * 3 - i);
  const out: Solid[] = [];
  out.push(pipeX('dr-slurry', X.evap[2] + EVAP_R, X.fuge - 50, 0, PIPE_Z, bs(0)));
  if (bs(0) > 0) {
    out.push(box('fg-base', X.fuge, 0, 120, 120, 16, { color: DIO.stone, side: 'stone' }, { build: bs(0) }));
    out.push(
      cylinder('fg-drum', X.fuge, 0, 50, 70, { color: C.steel, topColor: C.steelTop, side: 'plain', emphasis: run > 0.5 ? 0.4 : 0 }, 8, {
        z: 16,
        build: bs(0),
        spin: frame * 24 * run,
      }),
    );
    out.push(cylinder('fg-hub', X.fuge, 0, 14, 16, { color: C.steelDark, side: 'plain' }, 8, { z: 16 + 70 * bs(0), spin: frame * 24 * run }));
    // water spun out → drips to a drain
    out.push(...flow('fg-drip', [[X.fuge, 60, 40], [X.fuge, 150, 4]], frame, 5, C.seaTop, 0.04, 7, run));
  }
  // belt to the dryer
  out.push(box('dr-belt', (X.fuge + 50 + X.dryer - 90) / 2, 0, X.dryer - 90 - X.fuge - 50, 40, 6, { color: C.belt, side: 'plain' }, { z: 30, build: bs(1) }));
  if (bs(1) > 0) {
    out.push(box('dr-body', X.dryer, 0, 190, 80, 76, { color: '#C9A15B', topColor: '#DDB977', side: 'plain' }, { z: 6, build: bs(1) }));
    out.push(box('dr-burner', X.dryer - 60, -76, 46, 40, 44, { color: C.hot, topColor: '#E58A66', side: 'plain' }, { build: bs(1) }));
    out.push(pipeY('dr-air', X.dryer - 60, -56, -40, 30, bs(1), C.hot));
    out.push(...column('dr-heat', X.dryer, 0, 70, 84, 150, frame, 8, '#F2C9A8', 1, 0.02, 7, run * 0.7 * bs(1)));
  }
  out.push(
    ...flow('dr-salt', [[X.fuge + 50, 0, 36], [X.dryer + 100, 0, 36], [X.dryer + 100, 0, 36]], frame, 9, C.salt, 0.012, 9, run * bs(2)),
  );
  return out;
}

function packStation(b: number, frame: number, run: number, bags: number): Solid[] {
  const bs = (i: number) => clamp01(b * 3 - i);
  const out: Solid[] = [];
  out.push(box('ip-belt', (X.dryer + 95 + X.iodine - 45) / 2, 0, X.iodine - 45 - X.dryer - 95, 40, 6, { color: C.belt, side: 'plain' }, { z: 30, build: bs(0) }));
  if (bs(0) > 0) {
    out.push(box('io-mixer', X.iodine, 0, 90, 90, 70, { color: C.steel, topColor: C.steelTop, side: 'plain' }, { build: bs(0) }));
    out.push(cylinder('io-tank', X.iodine, -120, 28, 100, { color: C.iodine, topColor: '#A688B5', side: 'plain' }, 16, { build: bs(0) }));
    out.push(pipeY('io-line', X.iodine, -92, -45, 90, bs(0), C.iodine));
    out.push(...flow('io-drop', [[X.iodine, -40, 98], [X.iodine, 0, 74]], frame, 3, C.iodine, 0.03, 8, run * bs(0)));
  }
  // sieve (vibrating) + bagging belt
  if (bs(1) > 0) {
    const shake = Math.sin(frame * 2.1) * 3 * run;
    out.push(box('sv', X.pack - 20 + shake, 0, 80, 70, 14, { color: C.steelDark, topColor: C.steel, side: 'plain' }, { z: 70, build: bs(1) }));
    out.push(box('sv-leg', X.pack - 20, 0, 40, 40, 70, { color: C.steel, side: 'plain' }, { build: bs(1) }));
    out.push(box('pk-belt', (X.pack + 20 + X.pallet - 50) / 2, 0, X.pallet - 50 - X.pack - 20, 46, 6, { color: C.belt, side: 'plain' }, { z: 24, build: bs(1) }));
  }
  if (bs(2) > 0) {
    out.push(box('pallet', X.pallet, 0, 110, 110, 10, { color: '#B58A5C', topColor: '#C99E6E', side: 'planks' }, { build: bs(2) }));
    // bag pile grows
    const nBags = Math.floor(bags * 9);
    for (let k = 0; k < nBags; k++) {
      const lx = (k % 3) - 1;
      const ly = Math.floor(k / 3) % 3;
      out.push(
        box(`bag${k}`, X.pallet + lx * 34, -34 + ly * 34, 30, 30, 22, { color: C.bag, topColor: '#FFFFFF', side: 'plain' }, { z: 10 }),
        box(`bag${k}-b`, X.pallet + lx * 34, -34 + ly * 34, 31, 31, 5, { color: DIO.red, side: 'plain' }, { z: 18 }),
      );
    }
  }
  // moving bags
  if (run > 0.01) {
    for (let k = 0; k < 3; k++) {
      const t = frac(k / 3 + frame * 0.008);
      const x = X.pack + 30 + (X.pallet - 70 - X.pack - 30) * t;
      out.push(
        box(`mbag${k}`, x, 0, 28, 28, 22, { color: C.bag, topColor: '#FFFFFF', side: 'plain', opacity: run }, { z: 30 }),
        box(`mbag${k}-b`, x, 0, 29, 29, 5, { color: DIO.red, side: 'plain', opacity: run }, { z: 38 }),
      );
    }
    out.push(...flow('io-salt', [[X.dryer + 100, 0, 36], [X.iodine - 45, 0, 36]], frame, 4, C.salt, 0.014, 9, run));
  }
  return out;
}

interface Stage {
  intake: number;
  ponds: number;
  purify: number;
  evap: number;
  dry: number;
  pack: number;
}

/** Whole factory at a given build state; every completed station keeps running. */
function factory(st: Stage, frame: number, opts: { evapGhost?: number; settle?: number; crystals?: number; boil?: number; steam?: number; bags?: number } = {}): Solid[] {
  const on = (v: number) => (v >= 1 ? 1 : 0);
  return [
    ...seaStation(frame),
    ...(st.intake > 0 ? intakeStation(st.intake, frame, on(st.intake)) : []),
    ...(st.ponds > 0 ? pondStation(st.ponds, frame, on(st.ponds) ? 0.8 : 0) : []),
    ...(st.purify > 0 ? purifyStation(st.purify, frame, opts.settle ?? on(st.purify)) : []),
    ...(st.evap > 0 ? evapStation(st.evap, frame, opts.boil ?? on(st.evap), opts.crystals ?? on(st.evap), opts.steam ?? on(st.evap), opts.evapGhost ?? 0.8) : []),
    ...(st.dry > 0 ? dryStation(st.dry, frame, on(st.dry)) : []),
    ...(st.pack > 0 ? packStation(st.pack, frame, on(st.pack), opts.bags ?? 1) : []),
  ];
}

const FULL: Stage = { intake: 1, ponds: 1, purify: 1, evap: 1, dry: 1, pack: 1 };

function workers(frame: number): Pawn[] {
  const pts: Array<[number, number]> = [
    [-1000, 110],
    [-640, 190],
    [-260, -140],
    [60, -120],
    [520, 110],
    [880, -110],
    [1030, 120],
  ];
  return pts.map(([x, y], i) => ({
    key: `w${i}`,
    pos: [x + Math.sin(frame * 0.03 + i * 2) * 18, y, 0] as V3,
    size: 30,
    color: i % 2 ? DIO.pawnDark : DIO.pawnLight,
  }));
}

// ---------------------------------------------------------------------------
// Scene builders
// ---------------------------------------------------------------------------

interface World {
  solids: Solid[];
  pawns: Pawn[];
  ground: GroundSpec;
  overlays: Overlay[];
  camKeys: CamKey[];
  /** draw the screen-space sun */
  sun?: number;
}

type Builder = (lf: number, dur: number, cs: number[], frame: number, fps: number) => World;

const OVERVIEW: Omit<CamKey, 'at'> = { yaw: 72, pitch: 40, zoom: 0.74, target: [-120, 0, 40] };

const S1: Builder = (lf, dur, cs, frame) => ({
  ground: GROUND,
  solids: factory(FULL, frame),
  pawns: workers(frame),
  overlays: [
    { kind: 'tag', at: [X.sea, 0, 30], text: 'น้ำทะเล', tone: 'light', size: 40, appear: cueF(cs, 1, 40) },
    { kind: 'pin', at: [X.pallet, 0, 40], text: 'เกลือ', side: 'right', dx: 120, dy: 80, appear: cueF(cs, 3, 90) },
  ],
  camKeys: [
    { ...OVERVIEW, at: 0, yaw: 66, zoom: 0.5, target: [90, 0, 40] },
    { ...OVERVIEW, at: dur, yaw: 76, zoom: 0.56, target: [90, 0, 40] },
  ],
});

// --- the basic principle: a tray of seawater under the sun --------------------
const TRAY_X = -1330;
const TRAY_Y = 0;

const S2: Builder = (lf, dur, cs, frame) => {
  const evapT = easeInOutCubic(prog(lf, cueF(cs, 3, dur * 0.5), Math.max(30, cueF(cs, 4, dur * 0.7) - cueF(cs, 3, dur * 0.5) + 10)));
  const level = 40 * (1 - evapT) + 2;
  const xtal = easeOutCubic(prog(lf, cueF(cs, 3, dur * 0.5) + 20, 40));
  const solids: Solid[] = [
    box('tray-base', TRAY_X, TRAY_Y, 260, 170, 8, { color: '#2F2A26', topColor: '#4A433C', side: 'plain' }),
    box('tray-wN', TRAY_X, TRAY_Y - 85, 260, 8, 56, { color: '#6E6358', side: 'plain' }, { z: 8 }),
    box('tray-wS', TRAY_X, TRAY_Y + 85, 260, 8, 56, { color: '#6E6358', side: 'plain' }, { z: 8 }),
    box('tray-wW', TRAY_X - 130, TRAY_Y, 8, 170, 56, { color: '#6E6358', side: 'plain' }, { z: 8 }),
    box('tray-wE', TRAY_X + 130, TRAY_Y, 8, 170, 56, { color: '#6E6358', side: 'plain' }, { z: 8 }),
    box('tray-water', TRAY_X, TRAY_Y, 246, 156, level, { color: C.sea, topColor: C.seaTop, side: 'plain', opacity: 0.88 }, { z: 8 }),
    ...column('tray-vap', TRAY_X, TRAY_Y, 100, 30, 220, frame, 14, C.steam, 1, 0.018, 8, Math.sin(Math.PI * Math.min(1, evapT * 1.15)) * 0.9),
  ];
  // crystals left behind
  const nX = Math.floor(xtal * 26);
  for (let k = 0; k < nX; k++) {
    const s = `xt${k}`;
    const sz = 10 + random(`${s}-s`) * 10;
    solids.push(
      box(s, TRAY_X - 105 + random(`${s}-x`) * 210, TRAY_Y - 65 + random(`${s}-y`) * 130, sz, sz, sz * 0.8, { color: C.salt, topColor: C.salt, side: 'plain' }, {
        z: 8,
        spin: random(`${s}-r`) * 90,
        lift: (1 - clamp01((xtal * 26 - k) / 2)) * 30,
      }),
    );
  }
  // 1-litre beaker of seawater
  const beaker = easeOutBack(prog(lf, cueF(cs, 1, dur * 0.15), 16));
  if (beaker > 0.01 && evapT < 0.2) {
    solids.push(
      cylinder('beaker', TRAY_X + 230, TRAY_Y - 40, 38 * beaker, 110 * beaker, { color: '#E8F1F3', side: 'plain', ghost: 0.75 }, 18),
      cylinder('beaker-w', TRAY_X + 230, TRAY_Y - 40, 33 * beaker, 80 * beaker, { color: C.sea, topColor: C.seaTop, side: 'plain', opacity: 0.85 }, 18, { z: 1 }),
    );
  }
  return {
    ground: { ...GROUND, plazaColor: '#EEE6D6' },
    solids,
    pawns: [],
    sun: clamp01((lf - cueF(cs, 3, dur * 0.5) + 10) / 14),
    overlays: [
      { kind: 'tag', at: [TRAY_X + 230, TRAY_Y - 40, 150], text: '1 ลิตร', tone: 'light', size: 40, appear: cueF(cs, 1, dur * 0.15) + 6, until: cueF(cs, 3, dur * 0.5) },
      { kind: 'tag', at: [TRAY_X + 230, TRAY_Y - 40, 210], text: 'เกลือ ≈ 35 กรัม', tone: 'gold', size: 40, appear: cueF(cs, 2, dur * 0.3) + 4, until: cueF(cs, 3, dur * 0.5) },
      { kind: 'tag', at: [TRAY_X, TRAY_Y, 230], text: 'น้ำระเหย ↑', tone: 'light', size: 38, appear: cueF(cs, 3, dur * 0.5) + 8, until: cueF(cs, 4, dur * 0.7) },
      { kind: 'pin', at: [TRAY_X - 20, TRAY_Y, 24], text: 'ผลึกเกลือ', side: 'left', dx: -40, dy: -130, appear: cueF(cs, 4, dur * 0.7) + 4 },
    ],
    camKeys: [
      { at: 0, yaw: 20, pitch: 40, zoom: 1.7, target: [TRAY_X + 60, TRAY_Y, 40] },
      { at: cueF(cs, 3, dur * 0.5), yaw: 26, pitch: 44, zoom: 1.85, target: [TRAY_X + 40, TRAY_Y, 30] },
      { at: dur, yaw: 30, pitch: 50, zoom: 2.2, target: [TRAY_X, TRAY_Y, 10] },
    ],
  };
};

const S3: Builder = (lf, dur, cs, frame) => {
  const b = clamp01(prog(lf, 6, Math.max(40, cueF(cs, 3, dur * 0.75) - 6)));
  return {
    ground: GROUND,
    solids: factory({ intake: b, ponds: 0, purify: 0, evap: 0, dry: 0, pack: 0 }, frame),
    pawns: [{ key: 'w0', pos: [-1000, 110, 0], size: 30, color: DIO.pawnDark }],
    overlays: [
      { kind: 'pin', at: [X.pump, 0, 50], text: 'เครื่องสูบ', side: 'left', dx: -50, dy: 170, appear: cueF(cs, 0, 10) + 14 },
      { kind: 'pin', at: [X.screen + 10, 0, 70], text: 'ตะแกรงดักขยะ', side: 'left', dx: -90, dy: -230, appear: cueF(cs, 1, dur * 0.3) },
      { kind: 'pin', at: [X.filter, 60, 100], text: 'ถังกรองทราย', side: 'right', dx: 60, dy: -140, appear: cueF(cs, 2, dur * 0.55) },
    ],
    camKeys: [
      { at: 0, yaw: 22, pitch: 34, zoom: 1.5, target: [-1120, 0, 40] },
      { at: dur, yaw: 30, pitch: 32, zoom: 1.5, target: [-980, 0, 50] },
    ],
  };
};

const S4: Builder = (lf, dur, cs, frame) => {
  const b = clamp01(prog(lf, 4, Math.max(40, cueF(cs, 1, dur * 0.3))));
  const ev = easeInOutCubic(prog(lf, cueF(cs, 1, dur * 0.3), dur * 0.5));
  return {
    ground: GROUND,
    solids: [
      ...factory({ intake: 1, ponds: 0, purify: 0, evap: 0, dry: 0, pack: 0 }, frame),
      ...pondStation(b, frame, ev),
      ...flow('f-pond', [[X.pond[0] - 70, 90, 8], [X.pond[2], 90, 8]], frame, 5, C.brine[1], 0.01, 8, b >= 1 ? 1 : 0),
    ],
    pawns: [{ key: 'w1', pos: [-640, 190, 0], size: 30, color: DIO.pawnLight }],
    sun: clamp01((lf - cueF(cs, 1, dur * 0.3)) / 14),
    overlays: [
      { kind: 'tag', at: [X.pond[0], 0, 40], text: '3.5%', tone: 'light', size: 44, appear: cueF(cs, 2, dur * 0.5) },
      { kind: 'tag', at: [X.pond[1], 0, 40], text: '≈ 15%', tone: 'light', size: 44, appear: cueF(cs, 2, dur * 0.5) + 16 },
      { kind: 'tag', at: [X.pond[2], 0, 40], text: '≈ 26%', tone: 'gold', size: 44, appear: cueF(cs, 3, dur * 0.7) },
      { kind: 'pin', at: [X.pond[2] + 40, 60, 12], text: 'น้ำเกลือเข้มข้น', side: 'right', dx: 40, dy: 160, appear: cueF(cs, 4, dur * 0.85) },
    ],
    camKeys: [
      { at: 0, yaw: 30, pitch: 32, zoom: 1.5, target: [-980, 0, 50] },
      { at: dur * 0.35, yaw: 18, pitch: 50, zoom: 1.25, target: [-600, 30, 10] },
      { at: dur, yaw: 12, pitch: 56, zoom: 1.3, target: [-575, 30, 10] },
    ],
  };
};

const S5: Builder = (lf, dur, cs, frame) => {
  const b = clamp01(prog(lf, 4, Math.max(40, cueF(cs, 2, dur * 0.5) - 4)));
  const settle = easeInOutCubic(prog(lf, cueF(cs, 2, dur * 0.5) + 10, Math.max(30, cueF(cs, 3, dur * 0.8) - cueF(cs, 2, dur * 0.5))));
  return {
    ground: GROUND,
    solids: [...factory({ intake: 1, ponds: 1, purify: 0, evap: 0, dry: 0, pack: 0 }, frame), ...purifyStation(b, frame, settle)],
    pawns: [{ key: 'w2', pos: [-260, -140, 0], size: 30, color: DIO.pawnDark }],
    overlays: [
      { kind: 'tag', at: [X.purify, 0, 205], text: 'Ca · Mg', tone: 'red', size: 44, appear: cueF(cs, 0, 10) + 10, until: cueF(cs, 3, dur * 0.8) },
      { kind: 'pin', at: [X.purify - 40, 170, 70], text: 'สารตกตะกอน', side: 'left', dx: -50, dy: -110, appear: cueF(cs, 2, dur * 0.5) },
      { kind: 'pin', at: [X.purify + 60, 0, 20], text: 'ตะกอน', side: 'right', dx: 80, dy: 90, appear: cueF(cs, 2, dur * 0.5) + 40 },
      { kind: 'tag', at: [X.purify, 0, 205], text: 'น้ำเกลือใส ✓', tone: 'gold', size: 42, appear: cueF(cs, 3, dur * 0.8) + 6 },
    ],
    camKeys: [
      { at: 0, yaw: 12, pitch: 56, zoom: 1.3, target: [-575, 30, 10] },
      { at: dur * 0.3, yaw: 24, pitch: 30, zoom: 1.75, target: [-220, -20, 80] },
      { at: dur, yaw: 30, pitch: 26, zoom: 1.9, target: [-215, -20, 80] },
    ],
  };
};

const S6: Builder = (lf, dur, cs, frame) => {
  const b = clamp01(prog(lf, 4, Math.max(40, cueF(cs, 1, dur * 0.2))));
  const boil = clamp01((lf - cueF(cs, 2, dur * 0.3)) / 20);
  const steam = clamp01((lf - cueF(cs, 3, dur * 0.45)) / 20);
  const xtal = easeOutCubic(prog(lf, cueF(cs, 6, dur * 0.85), 40));
  return {
    ground: GROUND,
    solids: [
      ...factory({ intake: 1, ponds: 1, purify: 1, evap: 0, dry: 0, pack: 0 }, frame),
      ...evapStation(b, frame, boil, xtal, steam),
    ],
    pawns: [{ key: 'w3', pos: [60, -120, 0], size: 30, color: DIO.pawnLight }],
    overlays: [
      { kind: 'tag', at: [X.evap[1], 0, 400], text: 'ความดันต่ำ ↓', tone: 'light', size: 40, appear: cueF(cs, 1, dur * 0.2), until: cueF(cs, 3, dur * 0.45) },
      { kind: 'tag', at: [X.evap[1], 0, 300], text: 'เดือด < 100°C', tone: 'red', size: 42, appear: cueF(cs, 2, dur * 0.3) + 4, until: cueF(cs, 3, dur * 0.45) },
      { kind: 'tag', at: [X.evap[0], 0, 300], text: 'หม้อ 1', tone: 'light', size: 34, appear: cueF(cs, 3, dur * 0.45) },
      { kind: 'tag', at: [X.evap[1], 0, 300], text: 'หม้อ 2', tone: 'light', size: 34, appear: cueF(cs, 4, dur * 0.55) },
      { kind: 'tag', at: [X.evap[2], 0, 300], text: 'หม้อ 3', tone: 'light', size: 34, appear: cueF(cs, 4, dur * 0.55) + 8 },
      { kind: 'pin', at: [(X.evap[0] + X.evap[1]) / 2, 0, 270], text: 'ไอน้ำ ➜', side: 'right', dx: 30, dy: -150, appear: cueF(cs, 4, dur * 0.55) + 4, until: cueF(cs, 6, dur * 0.85) },
      { kind: 'pin', at: [X.evap[2], 0, 40], text: 'ผลึกเกลือ', side: 'right', dx: 90, dy: 120, appear: cueF(cs, 6, dur * 0.85) + 12 },
    ],
    camKeys: [
      { at: 0, yaw: 30, pitch: 26, zoom: 1.9, target: [-215, -20, 80] },
      { at: dur * 0.25, yaw: 18, pitch: 18, zoom: 1.55, target: [115, 0, 150] },
      { at: dur * 0.8, yaw: 10, pitch: 16, zoom: 1.7, target: [115, 0, 140] },
      { at: dur, yaw: 8, pitch: 18, zoom: 1.9, target: [150, 0, 100] },
    ],
  };
};

const S7: Builder = (lf, dur, cs, frame) => {
  const b = clamp01(prog(lf, 4, Math.max(40, cueF(cs, 2, dur * 0.45))));
  return {
    ground: GROUND,
    solids: [...factory({ intake: 1, ponds: 1, purify: 1, evap: 1, dry: 0, pack: 0 }, frame), ...dryStation(b, frame, clamp01((lf - cueF(cs, 1, dur * 0.2)) / 15))],
    pawns: [{ key: 'w4', pos: [520, 110, 0], size: 30, color: DIO.pawnDark }],
    overlays: [
      { kind: 'pin', at: [X.fuge, 0, 90], text: 'เครื่องเหวี่ยง', side: 'left', dx: -40, dy: -170, appear: cueF(cs, 1, dur * 0.2) },
      { kind: 'pin', at: [X.dryer - 60, -76, 44], text: 'ลมร้อน', side: 'left', dx: -60, dy: -90, appear: cueF(cs, 2, dur * 0.45) + 10 },
      { kind: 'tag', at: [X.dryer, 0, 190], text: 'ความชื้น < 0.1%', tone: 'gold', size: 42, appear: cueF(cs, 4, dur * 0.8) },
    ],
    camKeys: [
      { at: 0, yaw: 8, pitch: 18, zoom: 1.9, target: [150, 0, 100] },
      { at: dur * 0.3, yaw: 20, pitch: 34, zoom: 1.6, target: [470, 0, 60] },
      { at: dur, yaw: 28, pitch: 34, zoom: 1.6, target: [540, 0, 60] },
    ],
  };
};

const S8: Builder = (lf, dur, cs, frame) => {
  const b = clamp01(prog(lf, 4, Math.max(40, cueF(cs, 4, dur * 0.65))));
  const bags = clamp01((lf - cueF(cs, 4, dur * 0.65)) / Math.max(30, dur - cueF(cs, 4, dur * 0.65) - 10));
  return {
    ground: GROUND,
    solids: [...factory({ intake: 1, ponds: 1, purify: 1, evap: 1, dry: 1, pack: 0 }, frame), ...packStation(b, frame, b >= 1 ? 1 : clamp01(b * 2 - 0.2), bags)],
    pawns: [
      { key: 'w5', pos: [880, -110, 0], size: 30, color: DIO.pawnLight },
      { key: 'w6', pos: [1030, 120, 0], size: 30, color: DIO.pawnDark },
    ],
    overlays: [
      { kind: 'pin', at: [X.iodine, -120, 100], text: 'ไอโอดีน', side: 'left', dx: -50, dy: -110, appear: cueF(cs, 0, 10) + 10 },
      { kind: 'tag', at: [X.iodine, 0, 230], text: '20–40 มก./กก.', tone: 'gold', size: 42, appear: cueF(cs, 2, dur * 0.3), until: cueF(cs, 4, dur * 0.65) },
      { kind: 'pin', at: [X.pack - 20, 0, 84], text: 'ตะแกรงร่อน', side: 'right', dx: 40, dy: -160, appear: cueF(cs, 4, dur * 0.65) },
      { kind: 'pin', at: [X.pallet, 0, 40], text: 'บรรจุถุง', side: 'right', dx: 30, dy: 130, appear: cueF(cs, 4, dur * 0.65) + 14 },
    ],
    camKeys: [
      { at: 0, yaw: 28, pitch: 34, zoom: 1.6, target: [540, 0, 60] },
      { at: dur * 0.3, yaw: 22, pitch: 30, zoom: 1.6, target: [780, -20, 70] },
      { at: dur, yaw: 30, pitch: 34, zoom: 1.5, target: [930, 0, 50] },
    ],
  };
};

const S9: Builder = (lf, dur, cs, frame) => {
  const steps: Array<{ at: V3; text: string; cue: number }> = [
    { at: [X.filter, 0, 140], text: '1 สูบ·กรอง', cue: 1 },
    { at: [X.pond[1], 0, 60], text: '2 บ่อตาก', cue: 1 },
    { at: [X.purify, 0, 200], text: '3 ตกตะกอน', cue: 2 },
    { at: [X.evap[1], 0, 300], text: '4 ต้มสุญญากาศ', cue: 2 },
    { at: [X.dryer, 0, 120], text: '5 เหวี่ยง·อบ', cue: 3 },
    { at: [X.pack, 0, 120], text: '6 ไอโอดีน·บรรจุ', cue: 3 },
  ];
  return {
    ground: GROUND,
    solids: factory(FULL, frame),
    pawns: workers(frame),
    overlays: steps.map((s, i) => ({
      kind: 'tag' as const,
      at: s.at,
      text: s.text,
      tone: 'light' as const,
      size: 32,
      appear: cueF(cs, s.cue, dur * 0.2) + (i % 2) * 12,
      until: cueF(cs, 4, dur * 0.65),
    })),
    camKeys: [
      { at: 0, yaw: 30, pitch: 34, zoom: 1.5, target: [930, 0, 50] },
      { ...OVERVIEW, at: dur * 0.22 },
      { ...OVERVIEW, at: dur, yaw: 76, zoom: 0.72 },
    ],
  };
};

const BUILDERS: Record<string, Builder> = {
  s1_hook: S1,
  s2_basic: S2,
  s3_intake: S3,
  s4_ponds: S4,
  s5_purify: S5,
  s6_vacuum: S6,
  s7_dry: S7,
  s8_pack: S8,
  s9_recap: S9,
};

// Scenes where the whole world swaps → soft paper flash at the cut
const PAPER_FLASH_INTO = new Set(['s2_basic', 's3_intake']);

// ---------------------------------------------------------------------------
// Screen-space sun (solar evaporation beats)
// ---------------------------------------------------------------------------

const Sun: React.FC<{ a: number; frame: number }> = ({ a, frame }) => {
  if (a <= 0.01) return null;
  const s = 0.8 + 0.2 * easeOutBack(clamp01(a));
  return (
    <svg width={260} height={260} style={{ position: 'absolute', right: 40, top: 360, opacity: a, transform: `scale(${s.toFixed(3)})` }}>
      <g transform={`translate(130 130) rotate(${(frame * 0.6).toFixed(1)})`}>
        {Array.from({ length: 12 }).map((_, i) => (
          <rect key={i} x={-6} y={-118} width={12} height={34} rx={6} fill={DIO.highlight} stroke={DIO.ink} strokeWidth={3} transform={`rotate(${i * 30})`} />
        ))}
        <circle r={66} fill={DIO.highlight} stroke={DIO.ink} strokeWidth={4} />
      </g>
    </svg>
  );
};

// ---------------------------------------------------------------------------
// Composition
// ---------------------------------------------------------------------------

export const SaltFactory: React.FC<Partial<SaltFactoryProps>> = (props) => {
  const frame = useCurrentFrame();
  const { fps, width, height } = useVideoConfig();
  const scenes = props.scenes && props.scenes.length > 0 ? props.scenes : DEFAULT_SALT_PROPS.scenes;
  const cues = props.cues && props.cues.length > 0 ? props.cues : DEFAULT_SALT_PROPS.cues;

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
  const lastCues = cueStarts(scene);
  const recapCard = isLast ? cueF(lastCues, 4, dur * 0.65) : Infinity;
  const srcIn = easeOutCubic(prog(lf, 6, 12));
  const titleIn = easeOutBack(prog(lf, 0, 14));
  const stepTitle = scene.title && /^ขั้นที่/.test(scene.title) ? scene.title : '';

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
        overlays={world.overlays.map((o) => ({ ...o, appear: o.appear + scene.startFrame, until: o.until === undefined ? undefined : o.until + scene.startFrame }))}
      />

      <Sun a={world.sun ?? 0} frame={frame} />

      {/* Hook title card (scene 1 only) */}
      {idx === 0 && (
        <div
          style={{
            position: 'absolute',
            top: 300,
            left: 70,
            right: 70,
            display: 'flex',
            justifyContent: 'center',
            opacity: clamp01(lf / 8) * (1 - clamp01((lf - dur + 14) / 12)),
            transform: `scale(${(0.9 + 0.1 * titleIn).toFixed(3)})`,
          }}
        >
          <div
            style={{
              background: DIO.white,
              border: `3px solid ${DIO.ink}`,
              borderRadius: 26,
              padding: '16px 34px 22px',
              fontWeight: 800,
              fontSize: 58,
              lineHeight: 1.4,
              textAlign: 'center',
              color: DIO.ink,
              boxShadow: '0 9px 0 rgba(58,48,38,0.18)',
            }}
          >
            โรงงานเปลี่ยน <span style={{ background: '#BFE0EA', borderRadius: 12, padding: '0 10px' }}>น้ำทะเล</span>
            <br />
            เป็น <span style={{ background: DIO.highlight, borderRadius: 12, padding: '0 10px' }}>เกลือ</span> ได้ยังไง?
          </div>
        </div>
      )}

      {/* Step chip */}
      {stepTitle ? (
        <div
          style={{
            position: 'absolute',
            top: 236,
            left: 54,
            background: DIO.white,
            border: `3px solid ${DIO.ink}`,
            borderRadius: 999,
            padding: '6px 26px 10px',
            fontSize: 38,
            fontWeight: 800,
            lineHeight: 1.42,
            color: DIO.ink,
            boxShadow: '0 6px 0 rgba(58,48,38,0.16)',
            opacity: srcIn,
            transform: `translateX(${((1 - srcIn) * -30).toFixed(1)}px)`,
          }}
        >
          {stepTitle}
        </div>
      ) : null}

      {/* Evidence / source label */}
      {scene.source ? (
        <div
          style={{
            position: 'absolute',
            top: stepTitle ? 318 : 240,
            left: 54,
            maxWidth: 820,
            background: 'rgba(255,253,247,0.94)',
            border: `2px solid ${DIO.inkSoft}`,
            borderRadius: 14,
            padding: '6px 18px 9px',
            fontSize: 26,
            fontWeight: 700,
            lineHeight: 1.42,
            color: DIO.ink,
            opacity: srcIn,
          }}
        >
          📄 {scene.source}
        </div>
      ) : null}

      {/* Closing card */}
      {isLast && lf >= recapCard && (
        <div
          style={{
            position: 'absolute',
            top: 330,
            left: 0,
            right: 0,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            opacity: clamp01((lf - recapCard) / 12),
            transform: `scale(${(0.9 + 0.1 * easeOutBack(prog(lf, recapCard, 14))).toFixed(3)})`,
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
              fontSize: 50,
              fontWeight: 800,
              lineHeight: 1.4,
              color: DIO.ink,
            }}
          >
            น้ำทะเล 1 ตัน
            <div>
              ≈ เกลือ <span style={{ background: DIO.highlight, borderRadius: 12, padding: '0 10px' }}>27 กก.</span>
            </div>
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
