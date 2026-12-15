import React from 'react';
import { THAI_FONT_FAMILY } from '../../components/ThaiFontLoader';
import {
  DIO,
  DioramaScene,
  box,
  cameraAt,
  clamp01,
  easeOutBack,
  easeOutCubic,
  makeProjector,
  prog,
  type CamKey,
  type DioCamera,
  type Overlay,
  type Pawn,
  type Solid,
  type V3,
} from '../../components/diorama/engine';
import {
  heroHeight,
  heroObject,
  inferDioramaObject,
  normalizeDioramaObject,
  type DioramaObject,
} from '../../components/diorama/objects';
import { PropShadow, StoryProp, beatFrames, hasStoryProps, scenePropsOf } from '../../components/storyprops';
import { splitThaiWords } from '../families';
import type { StudioScene } from '../types';
import { STAGE_H, STAGE_W, sceneTexts } from './kit';
import type { StyleDirectorDef, StyleShotArgs } from './types';

// ============================================================================
// BATCH S — look-47: Diorama Explainer (ไดโอรามาเล่าเรื่อง)
// Miniature 3D world on parchment; one hero object assembles from flying blocks,
// camera orbits/pushes in, pill tags & dimension lines explain, white caption card
// with yellow marker keyword (subtitle mode 'card').
// Safe stage: title card y ∈ [210, 520], world centered y≈900, nothing below y=1420.
// ============================================================================

const BASE_CAM: DioCamera = { yaw: 30, pitch: 38, zoom: 1, target: [0, 0, 80], cx: STAGE_W / 2, cy: 940 };
/** world → px scale for the 9:16 stage (hero ≈ 200 units ≈ 500 px wide) */
const Z = 2.15;

function hayOf(scene: StudioScene): string {
  const t = sceneTexts(scene);
  const hl = Array.isArray(scene.highlight) ? scene.highlight.join(' ') : String(scene.highlight || '');
  return [t.badge, t.title, t.subtitle, hl, ...t.bullets, scene.stat?.label || '', scene.quote?.text || ''].join(' ');
}

function objectFor(scene: StudioScene, sceneIndex: number): DioramaObject {
  const dir = (scene as StudioScene & { direction?: { object?: unknown } }).direction;
  const directed = normalizeDioramaObject(dir?.object);
  if (directed) return directed;
  const fallbacks: DioramaObject[] = ['tower', 'building', 'books', 'pyramid'];
  return inferDioramaObject(hayOf(scene), fallbacks[sceneIndex % fallbacks.length]);
}

function firstHighlight(scene: StudioScene): string {
  const hl = scene.highlight;
  return (Array.isArray(hl) ? hl[0] : hl || '').toString().trim();
}

function zw(text: string): string {
  const words = splitThaiWords(text);
  return words.length > 1 ? words.join('​') : text;
}

/** White title card with a yellow marker behind the keyword */
const TitleCard: React.FC<{ text: string; highlight?: string; sub?: string; localFrame: number; top?: number }> = ({
  text,
  highlight,
  sub,
  localFrame,
  top = 220,
}) => {
  if (!text) return null;
  const pop = easeOutBack(prog(localFrame, 2, 14), 1.6);
  const mark = easeOutCubic(prog(localFrame, 10, 12));
  const len = text.length;
  const size = len > 34 ? 48 : len > 22 ? 56 : 66;
  const kw = highlight && text.includes(highlight) ? highlight : '';
  const i = kw ? text.indexOf(kw) : -1;
  const parts = i >= 0 ? [text.slice(0, i), kw, text.slice(i + kw.length)] : [text, '', ''];
  return (
    <div style={{ position: 'absolute', top, left: 64, right: 64, display: 'flex', justifyContent: 'center' }}>
      <div
        style={{
          transform: `scale(${(0.86 + 0.14 * pop).toFixed(3)})`,
          opacity: clamp01(localFrame / 6),
          background: DIO.white,
          border: `3px solid ${DIO.ink}`,
          borderRadius: 26,
          padding: '14px 32px 20px',
          boxShadow: '0 9px 0 rgba(58,48,38,0.18)',
          textAlign: 'center',
          maxWidth: 952,
          fontFamily: THAI_FONT_FAMILY,
          color: DIO.ink,
        }}
      >
        <div style={{ fontSize: size, fontWeight: 800, lineHeight: 1.4, wordBreak: 'keep-all', paddingTop: 4 }}>
          {zw(parts[0])}
          {parts[1] ? (
            <span style={{ position: 'relative', display: 'inline-block', padding: '0 8px' }}>
              <span
                style={{
                  position: 'absolute',
                  inset: '12% 0 6% 0',
                  background: DIO.highlight,
                  borderRadius: 12,
                  transform: `scaleX(${mark.toFixed(3)})`,
                  transformOrigin: 'left center',
                }}
              />
              <span style={{ position: 'relative' }}>{parts[1]}</span>
            </span>
          ) : null}
          {zw(parts[2])}
        </div>
        {sub ? (
          <div style={{ fontSize: 34, fontWeight: 600, lineHeight: 1.45, color: DIO.inkSoft, paddingTop: 6, wordBreak: 'keep-all' }}>
            {zw(sub.length > 70 ? `${sub.slice(0, 68)}…` : sub)}
          </div>
        ) : null}
      </div>
    </div>
  );
};

const Badge: React.FC<{ text: string; localFrame: number }> = ({ text, localFrame }) =>
  text ? (
    <div
      style={{
        position: 'absolute',
        top: 140,
        left: 54,
        background: DIO.white,
        border: `2.5px solid ${DIO.ink}`,
        borderRadius: 14,
        padding: '5px 18px 8px',
        fontFamily: THAI_FONT_FAMILY,
        fontWeight: 800,
        fontSize: 30,
        lineHeight: 1.4,
        color: DIO.ink,
        boxShadow: '0 5px 0 rgba(58,48,38,0.16)',
        opacity: clamp01(localFrame / 8),
      }}
    >
      {text.length > 26 ? `${text.slice(0, 25)}…` : text}
    </div>
  ) : null;

function plaza() {
  return { tile: 46, extent: 2200, plazaColor: '#F1EADC', tileColor: 'rgba(58,48,38,0.12)' };
}

function shortLabel(s: string, max = 22): string {
  const t = String(s || '').trim();
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
}

function orbitKeys(dur: number, variant: number, zoomFrom: number, zoomTo: number, target: V3): CamKey[] {
  const dir = variant % 2 === 0 ? 1 : -1;
  return [
    { at: 0, yaw: 30 - 22 * dir, pitch: 46, zoom: zoomFrom * Z, target },
    { at: dur, yaw: 30 + 16 * dir, pitch: 36, zoom: zoomTo * Z, target },
  ];
}

// ---------------------------------------------------------------------------
// Shot 1: hero object assembles from flying blocks
// ---------------------------------------------------------------------------
const Look47BuildTitle: React.FC<StyleShotArgs> = ({ scene, sceneIndex, localFrame, durationFrames, fps, variant = 0 }) => {
  const t = sceneTexts(scene);
  const obj = objectFor(scene, sceneIndex);
  const build = easeOutCubic(prog(localFrame, 6, durationFrames * 0.5));
  const hh = heroHeight(obj);
  const cam = cameraAt(localFrame, orbitKeys(durationFrames, variant, 0.82, 1.12, [0, 0, hh * 0.42]), BASE_CAM);
  const overlays: Overlay[] = [];
  if (t.numbers[0]) {
    overlays.push({ kind: 'tag', at: [0, 0, hh + 30], text: shortLabel(t.numbers[0], 14), appear: Math.round(durationFrames * 0.55), tone: 'gold', size: 46 });
  }
  return (
    <>
      <DioramaScene
        width={STAGE_W}
        height={STAGE_H}
        frame={localFrame}
        fps={fps}
        camera={cam}
        solids={heroObject(obj, { build })}
        ground={plaza()}
        debris={{ count: 26, seed: `s47-${sceneIndex}`, radius: 300, zMin: 120, zMax: 380, size: 9, color: DIO.stone, opacity: 0.85 * (1 - build * 0.4) }}
        overlays={overlays}
      />
      <Badge text={t.badge} localFrame={localFrame} />
      <TitleCard text={t.title} highlight={firstHighlight(scene)} sub={t.subtitle} localFrame={localFrame} />
    </>
  );
};

// ---------------------------------------------------------------------------
// Shot 2: staircase of slabs = steps, a pawn hops up
// ---------------------------------------------------------------------------
const Look47StepsStack: React.FC<StyleShotArgs> = ({ scene, sceneIndex, localFrame, durationFrames, fps, variant = 0 }) => {
  const t = sceneTexts(scene);
  const items = t.bullets.slice(0, 4);
  const n = Math.max(2, items.length);
  const colors = [DIO.stone, DIO.sand, DIO.highlight, '#9DB5A0'];
  const solids: Solid[] = [];
  const overlays: Overlay[] = [];
  const stepAt = (i: number) => Math.round(8 + (durationFrames * 0.62 * i) / n);
  const dir = variant % 2 === 0 ? 1 : -1;
  for (let i = 0; i < n; i++) {
    const x = (i - (n - 1) / 2) * 120 * dir;
    const h = 40 + i * 48;
    const b = easeOutBack(prog(localFrame, stepAt(i), 14), 1.4);
    solids.push(box(`st-${i}`, x, 0, 116, 150, h, { color: colors[i % colors.length], side: 'stone', top: 'tiles', course: 12 }, { build: clamp01(b) }));
    if (items[i]) {
      overlays.push({ kind: 'pin', at: [x, -40, h], text: shortLabel(`${i + 1}. ${items[i]}`, 20), appear: stepAt(i) + 8, side: 'left', dx: -150 + i * 40, dy: -150 - i * 34 });
    }
  }
  // pawn hops to the current step
  const cur = Math.max(0, Math.min(n - 1, Math.floor(((localFrame - 8) / Math.max(1, durationFrames * 0.62)) * n)));
  const hopT = clamp01(((localFrame - stepAt(cur)) % 30) / 12);
  const px = (cur - (n - 1) / 2) * 120 * dir;
  const pz = 40 + cur * 48 + Math.sin(hopT * Math.PI) * 18;
  const pawns: Pawn[] = [{ key: 'climber', pos: [px, 10, pz], size: 34, color: DIO.red, opacity: clamp01((localFrame - 10) / 8) }];
  const cam = cameraAt(
    localFrame,
    [
      { at: 0, yaw: 24 * dir, pitch: 34, zoom: 0.78 * Z, target: [-(n - 1) * 30 * dir, 0, 60] },
      { at: durationFrames, yaw: 34 * dir, pitch: 40, zoom: 0.86 * Z, target: [(n - 1) * 20 * dir, 0, 110] },
    ],
    BASE_CAM,
  );
  return (
    <>
      <DioramaScene width={STAGE_W} height={STAGE_H} frame={localFrame} fps={fps} camera={cam} solids={solids} pawns={pawns} ground={plaza()} overlays={overlays}
        debris={{ count: 12, seed: `s47s-${sceneIndex}`, radius: 320, zMin: 260, zMax: 420, size: 8 }} />
      <Badge text={t.badge} localFrame={localFrame} />
      <TitleCard text={t.title} highlight={firstHighlight(scene)} localFrame={localFrame} />
    </>
  );
};

// ---------------------------------------------------------------------------
// Shot 3: hero object + growing 3D bar with dimension line & count-up stat
// ---------------------------------------------------------------------------
function parseNum(v: unknown): number | null {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  const m = String(v ?? '').replace(/,/g, '').match(/-?\d+(?:\.\d+)?/);
  return m ? parseFloat(m[0]) : null;
}

const Look47MeasureStat: React.FC<StyleShotArgs> = ({ scene, sceneIndex, localFrame, durationFrames, fps, variant = 0 }) => {
  const t = sceneTexts(scene);
  const obj = objectFor(scene, sceneIndex);
  const stat = scene.stat;
  const target = parseNum(stat?.numericValue ?? stat?.value ?? t.numbers[0]);
  const pct = typeof stat?.progress === 'number' ? clamp01(stat.progress / 100) : 0.75;
  const grow = easeOutCubic(prog(localFrame, 14, durationFrames * 0.4));
  const barH = 60 + 260 * pct;
  const shown = target === null ? String(stat?.value ?? t.numbers[0] ?? '') : formatNum(target * grow, target);
  const valueText = `${stat?.prefix ?? ''}${shown}${stat?.suffix ?? ''}${stat?.unit ? ` ${stat.unit}` : ''}`.trim();
  const dir = variant % 2 === 0 ? 1 : -1;
  const barX = 170 * dir;
  const solids: Solid[] = [
    ...heroObject(obj, { x: -90 * dir, size: 170, build: easeOutCubic(prog(localFrame, 0, 20)) }),
    box('bar', barX, 0, 80, 80, barH, { color: DIO.highlight, side: 'plain', emphasis: grow > 0.98 ? 0.6 : 0 }, { build: grow }),
  ];
  const overlays: Overlay[] = [
    { kind: 'dim', from: [barX + 50 * dir, -40, 0], to: [barX + 50 * dir, -40, barH * grow], appear: 14, color: DIO.red },
  ];
  if (valueText) overlays.push({ kind: 'tag', at: [barX, 0, barH * grow + 20], text: valueText, appear: 16, tone: 'light', size: 54, dy: -40 });
  const cam = cameraAt(localFrame, orbitKeys(durationFrames, variant, 0.9, 1.05, [40 * dir, 0, 110]), BASE_CAM);
  return (
    <>
      <DioramaScene width={STAGE_W} height={STAGE_H} frame={localFrame} fps={fps} camera={cam} solids={solids} ground={plaza()} overlays={overlays} />
      <Badge text={t.badge} localFrame={localFrame} />
      <TitleCard text={stat?.label || t.title} highlight={firstHighlight(scene)} sub={stat?.label ? t.title : stat?.delta} localFrame={localFrame} />
    </>
  );
};

function formatNum(v: number, target: number): string {
  const decimals = Number.isInteger(target) ? 0 : Math.min(2, (String(target).split('.')[1] || '').length);
  return v.toLocaleString('en-US', { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
}

// ---------------------------------------------------------------------------
// Shot 4: two dioramas side by side (compare), ✓ / ✕
// ---------------------------------------------------------------------------
const Look47CompareTwin: React.FC<StyleShotArgs> = ({ scene, sceneIndex, localFrame, durationFrames, fps }) => {
  const t = sceneTexts(scene);
  const cmp = scene.compare;
  const obj = objectFor(scene, sceneIndex);
  const leftTitle = cmp?.leftTitle || (scene.quote?.text ? '' : t.bullets[0] || '');
  const rightTitle = cmp?.rightTitle || t.bullets[1] || '';
  const winner = cmp?.winner || 'right';
  const lb = easeOutCubic(prog(localFrame, 4, 22));
  const rb = easeOutCubic(prog(localFrame, Math.round(durationFrames * 0.3), 22));
  const solids: Solid[] = [
    ...heroObject(obj, { x: -170, size: 150, build: lb, ghost: winner === 'left' ? undefined : 0.55, keyPrefix: 'L' }),
    ...heroObject(obj, { x: 170, size: 150, build: rb, ghost: winner === 'right' ? undefined : 0.55, keyPrefix: 'R' }),
  ];
  const hh = heroHeight(obj, 150);
  const overlays: Overlay[] = [];
  if (leftTitle) overlays.push({ kind: 'tag', at: [-170, -90, 0], text: shortLabel(leftTitle, 16), appear: 10, size: 36, dy: 46 });
  if (rightTitle) overlays.push({ kind: 'tag', at: [170, -90, 0], text: shortLabel(rightTitle, 16), appear: Math.round(durationFrames * 0.3) + 8, size: 36, dy: 46 });
  const markAt = Math.round(durationFrames * 0.55);
  overlays.push({ kind: 'mark', at: [-170, 0, hh + 50], mark: winner === 'left' ? 'check' : 'x', appear: markAt, size: 80 });
  overlays.push({ kind: 'mark', at: [170, 0, hh + 50], mark: winner === 'right' ? 'check' : 'x', appear: markAt + 6, size: 80 });
  const cam = cameraAt(
    localFrame,
    [
      { at: 0, yaw: 8, pitch: 40, zoom: 0.92 * Z * 0.62, target: [-30, 0, hh * 0.45] },
      { at: durationFrames, yaw: 16, pitch: 36, zoom: 1.0 * Z * 0.62, target: [20, 0, hh * 0.45] },
    ],
    BASE_CAM,
  );
  return (
    <>
      <DioramaScene
        width={STAGE_W}
        height={STAGE_H}
        frame={localFrame}
        fps={fps}
        camera={cam}
        solids={[...solids, box('divider', 0, 0, 6, 520, 1, { color: DIO.ink, opacity: 0.6 }, { outlineOnly: true })]}
        ground={plaza()}
        overlays={overlays}
      />
      <Badge text={t.badge} localFrame={localFrame} />
      <TitleCard text={t.title || scene.quote?.text || ''} highlight={firstHighlight(scene)} localFrame={localFrame} />
    </>
  );
};

// ---------------------------------------------------------------------------
// Shot 5: x-ray reveal — the object turns translucent and shows a golden "core"
// ---------------------------------------------------------------------------
const Look47XrayReveal: React.FC<StyleShotArgs> = ({ scene, sceneIndex, localFrame, durationFrames, fps, variant = 0 }) => {
  const t = sceneTexts(scene);
  const obj = objectFor(scene, sceneIndex);
  const xr = easeOutCubic(prog(localFrame, Math.round(durationFrames * 0.25), 20));
  const hh = heroHeight(obj);
  const core = easeOutBack(prog(localFrame, Math.round(durationFrames * 0.35), 16), 1.4);
  const solids: Solid[] = [
    ...heroObject(obj, { ghost: 0.75 * xr }),
    box('core', 0, 0, 70, 70, 70, { color: DIO.highlight, emphasis: core }, { build: clamp01(core), lift: hh * 0.3 }),
  ];
  const items = (scene.quote?.text ? [] : t.bullets).slice(0, 3);
  const overlays: Overlay[] = items.map((txt, i) => ({
    kind: 'pin' as const,
    at: [0, 0, hh * (0.3 + i * 0.25)] as V3,
    text: shortLabel(txt, 18),
    appear: Math.round(durationFrames * (0.45 + i * 0.12)),
    side: i % 2 ? ('right' as const) : ('left' as const),
    dx: (i % 2 ? 1 : -1) * 300,
    dy: -40,
  }));
  const cam = cameraAt(localFrame, orbitKeys(durationFrames, variant + 1, 0.9, 1.15, [0, 0, hh * 0.45]), BASE_CAM);
  const quote = scene.quote?.text;
  return (
    <>
      <DioramaScene width={STAGE_W} height={STAGE_H} frame={localFrame} fps={fps} camera={cam} solids={solids} ground={plaza()} overlays={overlays} />
      <Badge text={t.badge} localFrame={localFrame} />
      <TitleCard text={quote ? `“${quote}”` : t.title} highlight={firstHighlight(scene)} sub={quote ? scene.quote?.author : undefined} localFrame={localFrame} />
    </>
  );
};

// ---------------------------------------------------------------------------
// Shot 6: AI-drawn topic object on a paper plinth (scripts/scene_props.py);
// extras pop in beside it on the cue beats with diorama pin labels.
// ---------------------------------------------------------------------------
const PropPin: React.FC<{ x: number; y: number; text: string; opacity: number }> = ({ x, y, text, opacity }) =>
  text ? (
    <div
      style={{
        position: 'absolute',
        left: x,
        top: y,
        transform: 'translate(-50%, 0)',
        opacity,
        background: DIO.white,
        border: `2.5px solid ${DIO.ink}`,
        borderRadius: 14,
        padding: '4px 16px 7px',
        fontFamily: THAI_FONT_FAMILY,
        fontWeight: 700,
        fontSize: 30,
        lineHeight: 1.4,
        color: DIO.ink,
        whiteSpace: 'nowrap',
        boxShadow: '0 5px 0 rgba(58,48,38,0.16)',
      }}
    >
      {shortLabel(text, 22)}
    </div>
  ) : null;

const Look47PropHero: React.FC<StyleShotArgs> = ({ scene, sceneIndex, localFrame, durationFrames, fps, tokens, variant = 0 }) => {
  const t = sceneTexts(scene);
  const { hero, held, extras } = scenePropsOf(scene);
  const side = [...extras, ...(held ? [held] : [])].slice(0, 2);
  const plinthH = 34;
  const cam = cameraAt(localFrame, orbitKeys(durationFrames, variant, 0.92, 1.04, [0, 0, 190]), BASE_CAM);
  const rise = easeOutBack(prog(localFrame, 2, 16), 1.3);
  const solids: Solid[] = [box('plinth', 0, 0, 150, 150, plinthH, { color: DIO.stone, topColor: DIO.paperDeep }, { build: clamp01(rise) })];
  const anchor = makeProjector(cam).p([0, 0, plinthH]);
  const beats = beatFrames(scene, side.length, durationFrames, 0.32, 0.66);
  const labels = (scene.direction?.beats || []).filter(Boolean);
  const heroSize = 600;
  const spots = side.map((_, i) => [i === 0 ? 200 : 880, anchor[1] - heroSize * 0.82 + i * 60] as [number, number]);

  return (
    <>
      <DioramaScene width={STAGE_W} height={STAGE_H} frame={localFrame} fps={fps} camera={cam} solids={solids} ground={plaza()}>
        <svg width={STAGE_W} height={STAGE_H} style={{ position: 'absolute', inset: 0 }}>
          {hero ? (
            <>
              <PropShadow x={anchor[0]} y={anchor[1]} w={300} color="rgba(58,48,38,0.22)" opacity={clamp01(localFrame / 12)} />
              <StoryProp prop={hero} x={anchor[0]} y={anchor[1] + 6} size={heroSize} frame={localFrame} fps={fps} tokens={tokens} at={8} enter="pop" />
            </>
          ) : null}
          {side.map((p, i) => {
            const [sx, sy] = spots[i];
            const on = clamp01((localFrame - beats[i]) / 10);
            return (
              <g key={p.id}>
                <polyline
                  points={`${sx},${sy + 110} ${sx + (anchor[0] - sx) * 0.45},${sy + 160} ${anchor[0] + (sx < anchor[0] ? -120 : 120)},${anchor[1] - heroSize * 0.45}`}
                  fill="none"
                  stroke={DIO.ink}
                  strokeWidth={2.6}
                  strokeDasharray="8 7"
                  opacity={on * 0.7}
                />
                <StoryProp prop={p} x={sx} y={sy} size={250} anchor="center" frame={localFrame} fps={fps} tokens={tokens} at={beats[i]} />
              </g>
            );
          })}
        </svg>
        {side.map((p, i) => (
          <PropPin key={p.id} x={spots[i][0]} y={spots[i][1] + 104} text={labels[i] || p.name || ''} opacity={clamp01((localFrame - beats[i] - 6) / 8)} />
        ))}
      </DioramaScene>
      <Badge text={t.badge} localFrame={localFrame} />
      <TitleCard text={t.title} highlight={firstHighlight(scene)} sub={t.subtitle} localFrame={localFrame} />
    </>
  );
};

// ============================================================================
// REGISTRY — BATCH_S (look-47)
// ============================================================================

export const BATCH_S: StyleDirectorDef[] = [
  {
    styleId: 'look-47',
    caption: 'none',
    shots: {
      'diorama-build-title': Look47BuildTitle,
      'diorama-steps-stack': Look47StepsStack,
      'diorama-measure-stat': Look47MeasureStat,
      'diorama-compare-twin': Look47CompareTwin,
      'diorama-xray-reveal': Look47XrayReveal,
      'diorama-prop-hero': Look47PropHero,
    },
    repeatable: ['diorama-prop-hero'],
    shotLabels: {
      'diorama-build-title':
        'วัตถุ 3D จิ๋วชิ้นเดียวกลางลานกระดาษครีม ประกอบตัวจากบล็อกที่ลอยมา กล้องหมุนรอบช้าๆ พร้อมการ์ดหัวข้อขาวไฮไลต์คำสำคัญสีเหลือง',
      'diorama-steps-stack':
        'แท่นบล็อกขั้นบันไดสูงขึ้นทีละขั้น (สูงสุด 4 ขั้น) พร้อมหมุดป้ายชื่อขั้นตอน และตัวหมากสีแดงกระโดดขึ้นทีละขั้น',
      'diorama-measure-stat':
        'วัตถุหลักคู่กับแท่งสีเหลืองที่โตขึ้นตามตัวเลข มีเส้นวัดระยะสีแดงและป้ายตัวเลขนับขึ้น',
      'diorama-compare-twin':
        'ไดโอรามาสองชุดซ้าย-ขวา ฝั่งที่แพ้เป็นภาพโปร่ง (x-ray) พร้อมเครื่องหมาย ✓ / ✕ และป้ายชื่อแต่ละฝั่ง',
      'diorama-xray-reveal':
        'วัตถุกลายเป็นโปร่งใสแบบเอกซเรย์เผยแกนสีทองข้างใน พร้อมหมุดป้ายประเด็นรอบตัว หรือคำคมบนการ์ด',
      'diorama-prop-hero':
        'วัตถุที่ AI วาดใหม่ตามเนื้อหาซีนตั้งบนแท่นกระดาษ ของประกอบเด้งขึ้นข้างๆ พร้อมหมุดป้ายตามจังหวะคำพูด',
    },
    infer: (scene) => {
      if (hasStoryProps(scene) && !scene.stat && !scene.compare && !(Array.isArray(scene.steps) && scene.steps.length >= 2)) {
        return 'diorama-prop-hero';
      }
      if (scene.stat) return 'diorama-measure-stat';
      if (scene.compare) return 'diorama-compare-twin';
      if (Array.isArray(scene.steps) && scene.steps.length >= 2) return 'diorama-steps-stack';
      if (scene.quote?.text) return 'diorama-xray-reveal';
      return null;
    },
  },
];
