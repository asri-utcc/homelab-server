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
import type { StudioScene, StudioStoryProp } from '../types';
import { STAGE_H, STAGE_W, sceneTexts } from './kit';
import type { StyleDirectorDef, StyleShotArgs } from './types';

// ============================================================================
// BATCH S — look-47: Diorama Explainer v2 (ไดโอรามาเล่าเรื่อง)
// World grammar: warm cream parchment (#EFE6D3), crisp warm-ink line (#3A3026),
// yellow marker highlight (#F2B630), white rounded cards.
// Visual rule v2:
//   - ALWAYS render AI-drawn topic-specific StoryProps (scene.storyProps) when present.
//   - Built-in box-kit `heroObject()` is ONLY a last-resort fallback when no StoryProps exist.
//   - Zero repetitive stacked-box plinths or noisy floating cube debris on StoryProp shots.
//   - Varied stage silhouettes (island / disc / arch-ring / blueprint-pad) & 4 layouts
//     plus 3 narrative-explainer shots: cutaway-lens, flow-path, stage-diorama.
// Safe stage: title card y ∈ [200, 500], world centered y≈920, nothing below y=1420.
// ============================================================================

const BASE_CAM: DioCamera = { yaw: 30, pitch: 38, zoom: 1, target: [0, 0, 80], cx: STAGE_W / 2, cy: 940 };
const Z = 2.15;

// Soft secondary accents that stay faithful to the parchment diorama palette
const TEAL = '#2F8F8A';
const SKY = '#6FA8DC';
const SAGE = '#7FA682';

function hayOf(scene: StudioScene): string {
  const t = sceneTexts(scene);
  const hl = Array.isArray(scene.highlight) ? scene.highlight.join(' ') : String(scene.highlight || '');
  return [t.badge, t.title, t.subtitle, hl, ...t.bullets, scene.stat?.label || '', scene.quote?.text || ''].join(' ');
}

function objectFor(scene: StudioScene, sceneIndex: number): DioramaObject {
  const dir = (scene as StudioScene & { direction?: { object?: unknown } }).direction;
  const directed = normalizeDioramaObject(dir?.object);
  if (directed) return directed;
  const fallbacks: DioramaObject[] = ['building', 'house', 'books', 'bridge', 'tree'];
  return inferDioramaObject(hayOf(scene), fallbacks[sceneIndex % fallbacks.length]);
}

function firstHighlight(scene: StudioScene): string {
  const hl = scene.highlight;
  return (Array.isArray(hl) ? hl[0] : hl || '').toString().trim();
}

function zw(text: string): string {
  const words = splitThaiWords(text);
  return words.length > 1 ? words.join('\u200b') : text;
}

function shortLabel(s: string, max = 26): string {
  const t = String(s || '').trim();
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
}

function plaza() {
  return { tile: 46, extent: 2200, plazaColor: '#F1EADC', tileColor: 'rgba(58,48,38,0.09)' };
}

function orbitKeys(dur: number, variant: number, zoomFrom: number, zoomTo: number, target: V3): CamKey[] {
  const dir = variant % 2 === 0 ? 1 : -1;
  return [
    { at: 0, yaw: 30 - 18 * dir, pitch: 44, zoom: zoomFrom * Z, target },
    { at: dur, yaw: 30 + 14 * dir, pitch: 36, zoom: zoomTo * Z, target },
  ];
}

function parseNum(v: unknown): number | null {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  const m = String(v ?? '').replace(/,/g, '').match(/-?\d+(?:\.\d+)?/);
  return m ? parseFloat(m[0]) : null;
}

function formatNum(v: number, target: number): string {
  const decimals = Number.isInteger(target) ? 0 : Math.min(2, (String(target).split('.')[1] || '').length);
  return v.toLocaleString('en-US', { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
}

function beatTexts(scene: StudioScene, extras: StudioStoryProp[], fallback: string[]): string[] {
  const beats = (scene.direction?.beats || []).map((b) => String(b || '').trim()).filter(Boolean);
  const out: string[] = [];
  const count = Math.max(beats.length, extras.length, fallback.length);
  for (let i = 0; i < count; i++) {
    out.push(beats[i] || extras[i]?.name || fallback[i] || '');
  }
  return out;
}

// ---------------------------------------------------------------------------
// Shared Paper-World UI Elements
// ---------------------------------------------------------------------------

/** Warm parchment canvas with subtle radial vignette and fine architectural grid (for StoryProp shots) */
const PaperWorldBg: React.FC<{ sceneIndex: number; variant?: number; localFrame: number }> = ({
  sceneIndex,
  variant = 0,
  localFrame,
}) => {
  const mode = (sceneIndex + variant) % 3;
  const drift = Math.sin(localFrame / 55) * 8;
  return (
    <div style={{ position: 'absolute', inset: 0, background: DIO.paper, overflow: 'hidden' }}>
      {/* Soft radial studio light */}
      <div
        style={{
          position: 'absolute',
          inset: 0,
          background:
            mode === 1
              ? 'radial-gradient(ellipse 85% 60% at 50% 54%, #FBF6EA 0%, #EFE6D3 58%, #DCCDB1 100%)'
              : mode === 2
              ? 'radial-gradient(circle at 46% 48%, #FAF4E6 0%, #EDE2CC 56%, #D6C6A6 100%)'
              : 'radial-gradient(ellipse 90% 62% at 50% 58%, #F8F2E4 0%, #EFE6D3 56%, #D8C9AB 100%)',
        }}
      />
      <svg width={STAGE_W} height={STAGE_H} style={{ position: 'absolute', inset: 0 }}>
        <defs>
          <pattern id={`dio-grid-${sceneIndex}`} width="64" height="64" patternUnits="userSpaceOnUse">
            <path d="M 64 0 L 0 0 0 64" fill="none" stroke="rgba(58,48,38,0.065)" strokeWidth="1.2" />
          </pattern>
          <pattern id={`dio-dots-${sceneIndex}`} width="42" height="42" patternUnits="userSpaceOnUse">
            <circle cx="21" cy="21" r="1.5" fill="rgba(58,48,38,0.10)" />
          </pattern>
        </defs>
        {mode === 0 && (
          <g transform={`translate(0 ${drift.toFixed(1)})`}>
            <rect width={STAGE_W} height={STAGE_H} fill={`url(#dio-dots-${sceneIndex})`} />
            <ellipse cx={STAGE_W / 2} cy={975} rx={470} ry={215} fill="none" stroke="rgba(58,48,38,0.09)" strokeWidth="2" strokeDasharray="10 12" />
          </g>
        )}
        {mode === 1 && (
          <g transform={`translate(${(drift * 0.5).toFixed(1)} 0)`}>
            <rect width={STAGE_W} height={STAGE_H} fill={`url(#dio-grid-${sceneIndex})`} opacity={0.85} />
          </g>
        )}
        {mode === 2 && (
          <g opacity={0.55}>
            <circle cx={STAGE_W / 2} cy={960} r={430} fill="none" stroke="rgba(58,48,38,0.075)" strokeWidth="1.8" />
            <circle cx={STAGE_W / 2} cy={960} r={340} fill="none" stroke="rgba(58,48,38,0.065)" strokeWidth="1.4" strokeDasharray="6 10" />
            <line x1={70} y1={960} x2={STAGE_W - 70} y2={960} stroke="rgba(58,48,38,0.055)" strokeWidth="1.4" />
            <line x1={STAGE_W / 2} y1={520} x2={STAGE_W / 2} y2={1380} stroke="rgba(58,48,38,0.055)" strokeWidth="1.4" />
          </g>
        )}
      </svg>
    </div>
  );
};

/** Varied paper-craft diorama stage platform (never a generic stacked square box) */
const StageBase: React.FC<{
  kind: 'disc' | 'island' | 'oval' | 'archpad';
  cx: number;
  cy: number;
  rx: number;
  ry: number;
  accent?: string;
  progress: number;
}> = ({ kind, cx, cy, rx, ry, accent = DIO.sand, progress }) => {
  const s = 0.72 + 0.28 * easeOutBack(clamp01(progress), 1.3);
  const op = clamp01(progress * 2);
  const thick = kind === 'island' ? 30 : 20;
  return (
    <g opacity={op} transform={`translate(${cx} ${cy}) scale(${s.toFixed(3)}) translate(${-cx} ${-cy})`}>
      {/* Drop shadow on parchment */}
      <ellipse cx={cx} cy={cy + thick + 16} rx={rx * 1.04} ry={ry * 1.04} fill="rgba(58,48,38,0.14)" />
      {kind === 'island' ? (
        <>
          {/* Thick cut-out paper slab with layered strata edge */}
          <path
            d={`M ${cx - rx} ${cy} A ${rx} ${ry} 0 0 0 ${cx + rx} ${cy} L ${cx + rx} ${cy + thick} A ${rx} ${ry} 0 0 1 ${cx - rx} ${cy + thick} Z`}
            fill="#C7B28E"
            stroke={DIO.ink}
            strokeWidth={2.8}
            strokeLinejoin="round"
          />
          <path
            d={`M ${cx - rx} ${cy + thick * 0.45} A ${rx} ${ry * 0.96} 0 0 0 ${cx + rx} ${cy + thick * 0.45}`}
            fill="none"
            stroke="rgba(58,48,38,0.28)"
            strokeWidth={2}
          />
          <ellipse cx={cx} cy={cy} rx={rx} ry={ry} fill="#F7F1E3" stroke={DIO.ink} strokeWidth={2.8} />
          <ellipse cx={cx} cy={cy} rx={rx * 0.84} ry={ry * 0.8} fill="none" stroke="rgba(58,48,38,0.16)" strokeWidth={1.8} strokeDasharray="8 8" />
        </>
      ) : kind === 'archpad' ? (
        <>
          {/* Drafting compass rings behind/below the hero */}
          <ellipse cx={cx} cy={cy + thick} rx={rx} ry={ry} fill={accent} stroke={DIO.ink} strokeWidth={2.6} />
          <ellipse cx={cx} cy={cy} rx={rx} ry={ry} fill="#FAF5E8" stroke={DIO.ink} strokeWidth={2.6} />
          <ellipse cx={cx} cy={cy} rx={rx * 0.68} ry={ry * 0.68} fill="none" stroke={DIO.highlight} strokeWidth={4} opacity={0.65} />
          <line x1={cx - rx * 1.12} y1={cy} x2={cx + rx * 1.12} y2={cy} stroke="rgba(58,48,38,0.22)" strokeWidth={1.6} strokeDasharray="6 6" />
        </>
      ) : kind === 'oval' ? (
        <>
          <ellipse cx={cx} cy={cy + 12} rx={rx} ry={ry} fill={accent} stroke={DIO.ink} strokeWidth={2.4} />
          <ellipse cx={cx} cy={cy} rx={rx} ry={ry} fill="#F6EFE0" stroke={DIO.ink} strokeWidth={2.4} />
        </>
      ) : (
        <>
          <path
            d={`M ${cx - rx} ${cy} A ${rx} ${ry} 0 0 0 ${cx + rx} ${cy} L ${cx + rx} ${cy + thick} A ${rx} ${ry} 0 0 1 ${cx - rx} ${cy + thick} Z`}
            fill={accent}
            stroke={DIO.ink}
            strokeWidth={2.6}
          />
          <ellipse cx={cx} cy={cy} rx={rx} ry={ry} fill="#F9F4E8" stroke={DIO.ink} strokeWidth={2.6} />
          <ellipse cx={cx} cy={cy} rx={rx * 0.88} ry={ry * 0.84} fill="none" stroke="rgba(58,48,38,0.14)" strokeWidth={1.6} />
        </>
      )}
    </g>
  );
};

/** White title card with a yellow marker behind the keyword */
const TitleCard: React.FC<{ text: string; highlight?: string; sub?: string; localFrame: number; top?: number }> = ({
  text,
  highlight,
  sub,
  localFrame,
  top = 212,
}) => {
  if (!text) return null;
  const pop = easeOutBack(prog(localFrame, 2, 14), 1.5);
  const mark = easeOutCubic(prog(localFrame, 10, 12));
  const len = text.length;
  const size = len > 42 ? 42 : len > 32 ? 46 : len > 22 ? 54 : 62;
  const kw = highlight && text.includes(highlight) ? highlight : '';
  const i = kw ? text.indexOf(kw) : -1;
  const parts = i >= 0 ? [text.slice(0, i), kw, text.slice(i + kw.length)] : [text, '', ''];
  return (
    <div style={{ position: 'absolute', top, left: 60, right: 60, display: 'flex', justifyContent: 'center' }}>
      <div
        style={{
          transform: `scale(${(0.88 + 0.12 * pop).toFixed(3)})`,
          opacity: clamp01(localFrame / 6),
          background: DIO.white,
          border: `3px solid ${DIO.ink}`,
          borderRadius: 24,
          padding: '13px 30px 18px',
          boxShadow: '0 8px 0 rgba(58,48,38,0.16)',
          textAlign: 'center',
          maxWidth: 960,
          fontFamily: THAI_FONT_FAMILY,
          color: DIO.ink,
        }}
      >
        <div style={{ fontSize: size, fontWeight: 800, lineHeight: 1.38, wordBreak: 'keep-all', paddingTop: 2 }}>
          {zw(parts[0])}
          {parts[1] ? (
            <span style={{ position: 'relative', display: 'inline-block', padding: '0 8px' }}>
              <span
                style={{
                  position: 'absolute',
                  inset: '12% 0 6% 0',
                  background: DIO.highlight,
                  borderRadius: 10,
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
          <div style={{ fontSize: 31, fontWeight: 600, lineHeight: 1.42, color: DIO.inkSoft, paddingTop: 5, wordBreak: 'keep-all' }}>
            {zw(sub.length > 76 ? `${sub.slice(0, 74)}…` : sub)}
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
        top: 136,
        left: 54,
        background: DIO.white,
        border: `2.5px solid ${DIO.ink}`,
        borderRadius: 14,
        padding: '4px 18px 7px',
        fontFamily: THAI_FONT_FAMILY,
        fontWeight: 800,
        fontSize: 29,
        lineHeight: 1.38,
        color: DIO.ink,
        boxShadow: '0 4px 0 rgba(58,48,38,0.14)',
        opacity: clamp01(localFrame / 8),
      }}
    >
      {text.length > 28 ? `${text.slice(0, 27)}…` : text}
    </div>
  ) : null;

const PropPin: React.FC<{
  x: number;
  y: number;
  text: string;
  opacity: number;
  tone?: 'light' | 'gold' | 'red' | 'teal' | 'green';
  maxWidth?: number;
  align?: 'center' | 'left' | 'right';
}> = ({ x, y, text, opacity, tone = 'light', maxWidth = 340, align = 'center' }) => {
  if (!text || opacity <= 0.01) return null;
  const bg =
    tone === 'gold'
      ? DIO.highlight
      : tone === 'red'
      ? DIO.red
      : tone === 'teal'
      ? TEAL
      : tone === 'green'
      ? DIO.green
      : DIO.white;
  const fg = tone === 'red' || tone === 'teal' || tone === 'green' ? '#FFFFFF' : DIO.ink;
  const tx = align === 'left' ? '0%' : align === 'right' ? '-100%' : '-50%';
  const pop = 0.86 + 0.14 * easeOutBack(clamp01(opacity), 1.5);
  return (
    <div
      style={{
        position: 'absolute',
        left: x,
        top: y,
        transform: `translate(${tx}, 0) scale(${pop.toFixed(3)})`,
        transformOrigin: align === 'left' ? 'left top' : align === 'right' ? 'right top' : 'center top',
        opacity: clamp01(opacity),
        background: bg,
        border: `2.5px solid ${DIO.ink}`,
        borderRadius: 14,
        padding: '6px 16px 8px',
        fontFamily: THAI_FONT_FAMILY,
        fontWeight: 800,
        fontSize: 27,
        lineHeight: 1.32,
        color: fg,
        maxWidth,
        width: 'max-content',
        textAlign: align === 'left' ? 'left' : align === 'right' ? 'right' : 'center',
        wordBreak: 'keep-all',
        boxShadow: '0 5px 0 rgba(58,48,38,0.16)',
      }}
    >
      {zw(shortLabel(text, 34))}
    </div>
  );
};

// ---------------------------------------------------------------------------
// Shot 1: diorama-build-title (Opening showcase on varied circular island)
// Uses StoryProp hero + supporting props when available; falls back to 3D kit only if missing.
// ---------------------------------------------------------------------------
const Look47BuildTitle: React.FC<StyleShotArgs> = ({ scene, sceneIndex, localFrame, durationFrames, fps, tokens, variant = 0 }) => {
  const t = sceneTexts(scene);
  if (hasStoryProps(scene)) {
    const { hero, held, extras } = scenePropsOf(scene);
    const side = [...extras, ...(held ? [held] : [])].slice(0, 2);
    const beats = beatFrames(scene, side.length, durationFrames, 0.36, 0.68);
    const labels = beatTexts(scene, side, []);
    const stageKind = (['island', 'archpad', 'disc'] as const)[(sceneIndex + variant) % 3];
    const floatY = Math.sin(localFrame / 28) * 6;
    const spots: Array<[number, number]> =
      side.length === 1 ? [[855, 815]] : [[195, 800], [885, 835]];
    const ringSpin = (localFrame * 0.18) % 360;
    const stageProg = prog(localFrame, 0, 16);

    return (
      <>
        <PaperWorldBg sceneIndex={sceneIndex} variant={variant} localFrame={localFrame} />
        <svg width={STAGE_W} height={STAGE_H} style={{ position: 'absolute', inset: 0 }}>
          {/* Decorative orbiting hairline arc behind hero */}
          <g opacity={clamp01(localFrame / 18) * 0.5}>
            <ellipse
              cx={540}
              cy={880}
              rx={380}
              ry={120}
              fill="none"
              stroke={DIO.ink}
              strokeWidth={1.8}
              strokeDasharray="10 12"
              transform={`rotate(${-10 + Math.sin(localFrame / 40) * 3} 540 880)`}
            />
            <circle
              cx={540 + Math.cos((ringSpin * Math.PI) / 180) * 380}
              cy={880 + Math.sin((ringSpin * Math.PI) / 180) * 120}
              r={8}
              fill={DIO.highlight}
              stroke={DIO.ink}
              strokeWidth={2}
            />
          </g>
          <StageBase kind={stageKind} cx={540} cy={1135} rx={325} ry={88} progress={stageProg} />
          {hero ? (
            <>
              <PropShadow x={540} y={1132} w={370} color="rgba(58,48,38,0.22)" opacity={clamp01(localFrame / 14)} />
              <StoryProp prop={hero} x={540} y={1126 + floatY} size={610} frame={localFrame} fps={fps} tokens={tokens} at={5} enter="rise" />
            </>
          ) : null}
          {side.map((p, i) => {
            const [sx, sy] = spots[i];
            const on = clamp01((localFrame - beats[i]) / 12);
            return (
              <g key={p.id}>
                <line
                  x1={sx}
                  y1={sy + 80}
                  x2={sx < 540 ? 410 : 670}
                  y2={940}
                  stroke={DIO.ink}
                  strokeWidth={2.4}
                  strokeDasharray="7 6"
                  opacity={on * 0.6}
                />
                <circle cx={sx} cy={sy} r={96 * easeOutBack(on, 1.4)} fill="rgba(255,253,247,0.9)" stroke={DIO.ink} strokeWidth={2.4} opacity={on} />
                <StoryProp prop={p} x={sx} y={sy} size={172} anchor="center" frame={localFrame} fps={fps} tokens={tokens} at={beats[i]} enter="pop" />
              </g>
            );
          })}
        </svg>
        {side.map((p, i) => (
          <PropPin key={`pin-${p.id}`} x={spots[i][0]} y={spots[i][1] + 104} text={labels[i]} opacity={clamp01((localFrame - beats[i] - 5) / 8)} maxWidth={230} />
        ))}
        <Badge text={t.badge} localFrame={localFrame} />
        <TitleCard text={t.title} highlight={firstHighlight(scene)} sub={t.subtitle} localFrame={localFrame} />
      </>
    );
  }

  // Fallback only when no AI StoryProps exist
  const obj = objectFor(scene, sceneIndex);
  const build = easeOutCubic(prog(localFrame, 6, durationFrames * 0.5));
  const hh = heroHeight(obj);
  const cam = cameraAt(localFrame, orbitKeys(durationFrames, variant, 0.84, 1.1, [0, 0, hh * 0.42]), BASE_CAM);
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
      />
      <Badge text={t.badge} localFrame={localFrame} />
      <TitleCard text={t.title} highlight={firstHighlight(scene)} sub={t.subtitle} localFrame={localFrame} />
    </>
  );
};

// ---------------------------------------------------------------------------
// Shot 2: diorama-steps-stack (Connected step nodes / rising path + hero prop)
// Replaces bare stacked boxes with visual step badges linked along a path!
// ---------------------------------------------------------------------------
const Look47StepsStack: React.FC<StyleShotArgs> = ({ scene, sceneIndex, localFrame, durationFrames, fps, tokens, variant = 0 }) => {
  const t = sceneTexts(scene);
  if (hasStoryProps(scene)) {
    const { hero, held, extras } = scenePropsOf(scene);
    const propsPool = [...extras, ...(held ? [held] : [])];
    const rawItems = (Array.isArray(scene.steps) && scene.steps.length
      ? scene.steps.map((st: any) => (typeof st === 'string' ? st : st?.title || st?.label || ''))
      : t.bullets
    ).filter(Boolean);
    const beatsList = (scene.direction?.beats || []).map((b) => String(b || '').trim()).filter(Boolean);
    const items = (rawItems.length ? rawItems : beatsList).slice(0, 4);
    const n = Math.max(2, items.length || 3);
    const stepAt = (i: number) => Math.round(10 + (durationFrames * 0.62 * i) / n);
    const flip = variant % 2 === 1;
    const nodeColors = [DIO.highlight, TEAL, SKY, SAGE];

    // Hero on one side, stepping cards curving cleanly on the opposite side (zero overlap!)
    const heroX = flip ? 830 : 250;
    const heroY = 995;
    const pathPts: Array<[number, number]> = Array.from({ length: n }, (_, i) => {
      const f = n === 1 ? 0.5 : i / (n - 1);
      const x = flip ? 285 + Math.sin(f * Math.PI) * 35 : 805 - Math.sin(f * Math.PI) * 35;
      const y = 635 + f * 490;
      return [x, y];
    });
    const dPath = pathPts
      .map((p, i) => (i === 0 ? `M ${p[0]} ${p[1]}` : `Q ${(pathPts[i - 1][0] + p[0]) / 2 + (flip ? -28 : 28)} ${(pathPts[i - 1][1] + p[1]) / 2} ${p[0]} ${p[1]}`))
      .join(' ');
    const draw = easeOutCubic(prog(localFrame, 6, durationFrames * 0.66));

    return (
      <>
        <PaperWorldBg sceneIndex={sceneIndex} variant={variant} localFrame={localFrame} />
        <svg width={STAGE_W} height={STAGE_H} style={{ position: 'absolute', inset: 0 }}>
          {/* Hero miniature on circular island */}
          <StageBase kind="disc" cx={heroX} cy={heroY + 125} rx={178} ry={48} progress={prog(localFrame, 0, 14)} />
          {hero ? (
            <>
              <PropShadow x={heroX} y={heroY + 120} w={225} color="rgba(58,48,38,0.2)" opacity={clamp01(localFrame / 10)} />
              <StoryProp prop={hero} x={heroX} y={heroY + 116} size={370} frame={localFrame} fps={fps} tokens={tokens} at={4} enter="rise" />
            </>
          ) : null}

          {/* Dashed connecting track */}
          <path d={dPath} fill="none" stroke="rgba(58,48,38,0.16)" strokeWidth={10} strokeLinecap="round" />
          <path
            d={dPath}
            fill="none"
            stroke={DIO.ink}
            strokeWidth={4}
            strokeDasharray="12 10"
            pathLength={100}
            strokeDashoffset={(1 - draw) * 100}
            strokeLinecap="round"
          />

          {/* Step medallions & optional supporting icons */}
          {pathPts.map(([px, py], i) => {
            const on = clamp01((localFrame - stepAt(i)) / 12);
            const pop = easeOutBack(on, 1.5);
            const sup = propsPool[i];
            const nodeX = flip ? Math.max(95, px - 125) : Math.min(STAGE_W - 95, px + 125);
            return (
              <g key={`stp-${i}`} opacity={on} transform={`translate(${px} ${py}) scale(${pop.toFixed(3)}) translate(${-px} ${-py})`}>
                <circle cx={px} cy={py} r={40} fill={nodeColors[i % nodeColors.length]} stroke={DIO.ink} strokeWidth={3} />
                <text
                  x={px}
                  y={py + 12}
                  textAnchor="middle"
                  fontFamily={THAI_FONT_FAMILY}
                  fontWeight={800}
                  fontSize={35}
                  fill={i % 4 === 0 ? DIO.ink : '#FFFFFF'}
                >
                  {i + 1}
                </text>
                {sup ? (
                  <StoryProp prop={sup} x={nodeX} y={py} size={104} anchor="center" frame={localFrame} fps={fps} tokens={tokens} at={stepAt(i) + 4} enter="pop" />
                ) : null}
              </g>
            );
          })}
        </svg>
        {pathPts.map(([px, py], i) => {
          const on = clamp01((localFrame - stepAt(i) - 4) / 10);
          return (
            <PropPin
              key={`stpl-${i}`}
              x={flip ? px + 54 : px - 54}
              y={py - 30}
              text={items[i] || `ขั้นที่ ${i + 1}`}
              opacity={on}
              align={flip ? 'left' : 'right'}
              maxWidth={310}
            />
          );
        })}
        <Badge text={t.badge} localFrame={localFrame} />
        <TitleCard text={t.title} highlight={firstHighlight(scene)} localFrame={localFrame} />
      </>
    );
  }

  // Fallback without StoryProps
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
      overlays.push({ kind: 'pin', at: [x, -40, h], text: shortLabel(`${i + 1}. ${items[i]}`, 24), appear: stepAt(i) + 8, side: 'left', dx: -150 + i * 40, dy: -150 - i * 34 });
    }
  }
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
      <DioramaScene width={STAGE_W} height={STAGE_H} frame={localFrame} fps={fps} camera={cam} solids={solids} pawns={pawns} ground={plaza()} overlays={overlays} />
      <Badge text={t.badge} localFrame={localFrame} />
      <TitleCard text={t.title} highlight={firstHighlight(scene)} localFrame={localFrame} />
    </>
  );
};

// ---------------------------------------------------------------------------
// Shot 3: diorama-measure-stat (Hero prop + varied scientific gauge / caliper)
// IMPORTANT FIX: NEVER scrape random numbers from subtitle/source (e.g. "2,743" from Muslim 2743!)
// ---------------------------------------------------------------------------
const Look47MeasureStat: React.FC<StyleShotArgs> = ({ scene, sceneIndex, localFrame, durationFrames, fps, tokens, variant = 0 }) => {
  const t = sceneTexts(scene);
  const stat = scene.stat;
  // Strict: ONLY trust explicit scene.stat fields (never regex-scrape arbitrary numbers from source/subtitle!)
  const target = stat ? parseNum(stat.numericValue ?? stat.value) : null;
  const pct = typeof stat?.progress === 'number' ? clamp01(stat.progress / 100) : 0.72;
  const grow = easeOutCubic(prog(localFrame, 12, durationFrames * 0.42));
  const shown = target === null ? String(stat?.value ?? '') : formatNum(target * grow, target);
  const valueText = stat ? `${stat.prefix ?? ''}${shown}${stat.suffix ?? ''}${stat.unit ? ` ${stat.unit}` : ''}`.trim() : '';

  if (hasStoryProps(scene)) {
    const { hero, held, extras } = scenePropsOf(scene);
    const side = [...extras, ...(held ? [held] : [])].slice(0, 1);
    const gaugeMode = (sceneIndex + variant) % 3; // 0 = red caliper beside hero, 1 = semicircular arc gauge, 2 = bottom horizontal meter
    const arcR = 135;
    const sweep = pct * grow;
    const angle = Math.PI + Math.PI * sweep;
    const nx = 785 + Math.cos(angle) * (arcR - 14);
    const ny = 910 + Math.sin(angle) * (arcR - 14);

    return (
      <>
        <PaperWorldBg sceneIndex={sceneIndex} variant={variant} localFrame={localFrame} />
        <svg width={STAGE_W} height={STAGE_H} style={{ position: 'absolute', inset: 0 }}>
          {gaugeMode === 1 && valueText ? (
            <>
              <StageBase kind="disc" cx={335} cy={1125} rx={220} ry={60} progress={prog(localFrame, 0, 14)} />
              {hero ? (
                <>
                  <PropShadow x={335} y={1120} w={270} color="rgba(58,48,38,0.22)" opacity={clamp01(localFrame / 10)} />
                  <StoryProp prop={hero} x={335} y={1114} size={490} frame={localFrame} fps={fps} tokens={tokens} at={4} enter="pop" />
                </>
              ) : null}
              {/* Semicircular dial gauge card */}
              <g opacity={clamp01((localFrame - 6) / 10)}>
                <rect x={605} y={705} width={360} height={310} rx={28} fill={DIO.white} stroke={DIO.ink} strokeWidth={3} />
                <path
                  d={`M ${785 - arcR} 910 A ${arcR} ${arcR} 0 0 1 ${785 + arcR} 910`}
                  fill="none"
                  stroke="rgba(58,48,38,0.14)"
                  strokeWidth={24}
                  strokeLinecap="round"
                />
                <path
                  d={`M ${785 - arcR} 910 A ${arcR} ${arcR} 0 0 1 ${785 + arcR} 910`}
                  fill="none"
                  stroke={DIO.highlight}
                  strokeWidth={24}
                  strokeLinecap="round"
                  pathLength={100}
                  strokeDashoffset={(1 - sweep) * 100}
                />
                <line x1={785} y1={910} x2={nx} y2={ny} stroke={DIO.red} strokeWidth={6} strokeLinecap="round" />
                <circle cx={785} cy={910} r={12} fill={DIO.ink} />
                <text x={785} y={975} textAnchor="middle" fontFamily={THAI_FONT_FAMILY} fontWeight={800} fontSize={48} fill={DIO.ink}>
                  {valueText}
                </text>
              </g>
            </>
          ) : gaugeMode === 2 && valueText ? (
            <>
              <StageBase kind="island" cx={540} cy={1045} rx={300} ry={78} progress={prog(localFrame, 0, 14)} />
              {hero ? (
                <>
                  <PropShadow x={540} y={1042} w={340} color="rgba(58,48,38,0.2)" opacity={clamp01(localFrame / 10)} />
                  <StoryProp prop={hero} x={540} y={1035} size={510} frame={localFrame} fps={fps} tokens={tokens} at={4} enter="rise" />
                </>
              ) : null}
              {/* Horizontal progress meter under hero */}
              <g opacity={clamp01((localFrame - 10) / 10)}>
                <rect x={140} y={1175} width={800} height={116} rx={22} fill={DIO.white} stroke={DIO.ink} strokeWidth={3} />
                <rect x={172} y={1232} width={736} height={30} rx={15} fill="rgba(58,48,38,0.12)" />
                <rect x={172} y={1232} width={Math.max(24, 736 * sweep)} height={30} rx={15} fill={DIO.highlight} stroke={DIO.ink} strokeWidth={2} />
                <text x={172} y={1216} fontFamily={THAI_FONT_FAMILY} fontWeight={800} fontSize={30} fill={DIO.ink}>
                  {shortLabel(stat?.label || t.title, 34)}
                </text>
                <text x={908} y={1218} textAnchor="end" fontFamily={THAI_FONT_FAMILY} fontWeight={800} fontSize={44} fill={DIO.red}>
                  {valueText}
                </text>
              </g>
            </>
          ) : (
            <>
              {/* Mode 0: Engineering caliper dimension line beside hero */}
              <StageBase kind="archpad" cx={455} cy={1135} rx={295} ry={78} progress={prog(localFrame, 0, 14)} />
              {hero ? (
                <>
                  <PropShadow x={455} y={1130} w={330} color="rgba(58,48,38,0.22)" opacity={clamp01(localFrame / 10)} />
                  <StoryProp prop={hero} x={455} y={1122} size={560} frame={localFrame} fps={fps} tokens={tokens} at={4} enter="rise" />
                </>
              ) : null}
              {valueText ? (
                <g opacity={clamp01((localFrame - 10) / 10)}>
                  <line x1={775} y1={1115} x2={775} y2={1115 - 420 * grow} stroke={DIO.red} strokeWidth={5} strokeDasharray="12 8" />
                  <line x1={752} y1={1115} x2={798} y2={1115} stroke={DIO.red} strokeWidth={5} />
                  <line x1={752} y1={1115 - 420 * grow} x2={798} y2={1115 - 420 * grow} stroke={DIO.red} strokeWidth={5} />
                  <rect x={810} y={850 - 38} width={220} height={96} rx={18} fill={DIO.highlight} stroke={DIO.ink} strokeWidth={3} />
                  <text x={920} y={874} textAnchor="middle" fontFamily={THAI_FONT_FAMILY} fontWeight={800} fontSize={44} fill={DIO.ink}>
                    {valueText}
                  </text>
                </g>
              ) : null}
              {side[0] && !valueText ? (
                <StoryProp prop={side[0]} x={840} y={870} size={230} anchor="center" frame={localFrame} fps={fps} tokens={tokens} at={14} enter="pop" />
              ) : null}
            </>
          )}
        </svg>
        {gaugeMode === 1 && side[0] ? (
          <PropPin x={785} y={1035} text={stat?.delta || side[0].name || ''} opacity={clamp01((localFrame - 16) / 8)} tone="teal" maxWidth={320} />
        ) : null}
        <Badge text={t.badge} localFrame={localFrame} />
        <TitleCard text={stat?.label || t.title} highlight={firstHighlight(scene)} sub={stat?.label ? t.title : t.subtitle || stat?.delta} localFrame={localFrame} />
      </>
    );
  }

  // Fallback without StoryProps
  const obj = objectFor(scene, sceneIndex);
  const barH = 60 + 260 * pct;
  const dir = variant % 2 === 0 ? 1 : -1;
  const barX = 170 * dir;
  const solids: Solid[] = [
    ...heroObject(obj, { x: -90 * dir, size: 170, build: easeOutCubic(prog(localFrame, 0, 20)) }),
    ...(valueText ? [box('bar', barX, 0, 80, 80, barH, { color: DIO.highlight, side: 'plain', emphasis: grow > 0.98 ? 0.6 : 0 }, { build: grow })] : []),
  ];
  const overlays: Overlay[] = valueText
    ? [
        { kind: 'dim', from: [barX + 50 * dir, -40, 0], to: [barX + 50 * dir, -40, barH * grow], appear: 14, color: DIO.red },
        { kind: 'tag', at: [barX, 0, barH * grow + 20], text: valueText, appear: 16, tone: 'light', size: 50, dy: -40 },
      ]
    : [];
  const cam = cameraAt(localFrame, orbitKeys(durationFrames, variant, 0.9, 1.05, [40 * dir, 0, 110]), BASE_CAM);
  return (
    <>
      <DioramaScene width={STAGE_W} height={STAGE_H} frame={localFrame} fps={fps} camera={cam} solids={solids} ground={plaza()} overlays={overlays} />
      <Badge text={t.badge} localFrame={localFrame} />
      <TitleCard text={stat?.label || t.title} highlight={firstHighlight(scene)} sub={stat?.label ? t.title : t.subtitle || stat?.delta} localFrame={localFrame} />
    </>
  );
};

// ---------------------------------------------------------------------------
// Shot 4: diorama-compare-twin (Distinct A vs B comparison, wrapped labels!)
// ---------------------------------------------------------------------------
const Look47CompareTwin: React.FC<StyleShotArgs> = ({ scene, sceneIndex, localFrame, durationFrames, fps, tokens, variant = 0 }) => {
  const t = sceneTexts(scene);
  const cmp = scene.compare;
  const leftTitle = cmp?.leftTitle || t.bullets[0] || (scene.direction?.beats?.[0] ?? '');
  const rightTitle = cmp?.rightTitle || t.bullets[1] || (scene.direction?.beats?.[1] ?? '');
  const winner = cmp?.winner || 'right';

  if (hasStoryProps(scene)) {
    const { hero, held, extras } = scenePropsOf(scene);
    const other = extras[0] || held;
    const leftProp = winner === 'left' ? hero : other || hero;
    const rightProp = winner === 'right' ? hero : other || hero;
    const markAt = Math.round(durationFrames * 0.48);
    const markOp = clamp01((localFrame - markAt) / 10);
    const leftOk = winner === 'left';
    const rightOk = winner === 'right';
    const sideBadge = (cx: number, ok: boolean) => (
      <g opacity={markOp} transform={`translate(${cx} 650) scale(${(0.5 + 0.5 * easeOutBack(markOp, 1.8)).toFixed(3)})`}>
        <circle r={42} fill={ok ? DIO.green : DIO.red} stroke={DIO.ink} strokeWidth={3.5} />
        {ok ? (
          <path d="M -18 2 L -4 16 L 20 -14" fill="none" stroke="#FFFFFF" strokeWidth={8} strokeLinecap="round" strokeLinejoin="round" />
        ) : (
          <path d="M -14 -14 L 14 14 M 14 -14 L -14 14" stroke="#FFFFFF" strokeWidth={8} strokeLinecap="round" />
        )}
      </g>
    );

    return (
      <>
        <PaperWorldBg sceneIndex={sceneIndex} variant={variant} localFrame={localFrame} />
        <svg width={STAGE_W} height={STAGE_H} style={{ position: 'absolute', inset: 0 }}>
          {/* Center dashed divider + VS pill */}
          <line x1={540} y1={590} x2={540} y2={1290} stroke={DIO.ink} strokeWidth={3} strokeDasharray="10 10" opacity={0.4} />
          <circle cx={540} cy={925} r={34} fill={DIO.highlight} stroke={DIO.ink} strokeWidth={3} />
          <text x={540} y={937} textAnchor="middle" fontFamily={THAI_FONT_FAMILY} fontWeight={800} fontSize={28} fill={DIO.ink}>
            VS
          </text>

          {/* Left stage */}
          <StageBase kind="oval" cx={280} cy={1120} rx={210} ry={58} accent={leftOk ? '#A5C2A7' : '#D9C8B2'} progress={prog(localFrame, 2, 14)} />
          {leftProp ? (
            <g opacity={leftOk ? 1 : 0.72}>
              <PropShadow x={280} y={1114} w={250} color="rgba(58,48,38,0.18)" />
              <StoryProp prop={leftProp} x={280} y={1106} size={390} frame={localFrame} fps={fps} tokens={tokens} at={4} enter="pop" flip={!other && !leftOk} />
            </g>
          ) : null}

          {/* Right stage */}
          <StageBase kind="oval" cx={800} cy={1120} rx={210} ry={58} accent={rightOk ? '#A5C2A7' : '#D9C8B2'} progress={prog(localFrame, 10, 14)} />
          {rightProp ? (
            <g opacity={rightOk ? 1 : 0.72}>
              <PropShadow x={800} y={1114} w={250} color="rgba(58,48,38,0.18)" />
              <StoryProp prop={rightProp} x={800} y={1106} size={390} frame={localFrame} fps={fps} tokens={tokens} at={14} enter="pop" flip={!other && !rightOk} />
            </g>
          ) : null}

          {sideBadge(280, leftOk)}
          {sideBadge(800, rightOk)}
        </svg>
        <PropPin x={280} y={1202} text={leftTitle} opacity={clamp01((localFrame - 10) / 8)} tone={leftOk ? 'green' : 'light'} maxWidth={380} />
        <PropPin x={800} y={1202} text={rightTitle} opacity={clamp01((localFrame - 18) / 8)} tone={rightOk ? 'green' : 'light'} maxWidth={380} />
        <Badge text={t.badge} localFrame={localFrame} />
        <TitleCard text={t.title || scene.quote?.text || ''} highlight={firstHighlight(scene)} localFrame={localFrame} />
      </>
    );
  }

  // Fallback without StoryProps
  const obj = objectFor(scene, sceneIndex);
  const lb = easeOutCubic(prog(localFrame, 4, 22));
  const rb = easeOutCubic(prog(localFrame, Math.round(durationFrames * 0.3), 22));
  const solids: Solid[] = [
    ...heroObject(obj, { x: -170, size: 150, build: lb, ghost: winner === 'left' ? undefined : 0.55, keyPrefix: 'L' }),
    ...heroObject(obj, { x: 170, size: 150, build: rb, ghost: winner === 'right' ? undefined : 0.55, keyPrefix: 'R' }),
  ];
  const hh = heroHeight(obj, 150);
  const overlays: Overlay[] = [];
  if (leftTitle) overlays.push({ kind: 'tag', at: [-170, -90, 0], text: shortLabel(leftTitle, 24), appear: 10, size: 32, dy: 46 });
  if (rightTitle) overlays.push({ kind: 'tag', at: [170, -90, 0], text: shortLabel(rightTitle, 24), appear: Math.round(durationFrames * 0.3) + 8, size: 32, dy: 46 });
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
// Shot 5: diorama-xray-reveal (Scan ring / inside core reveal — NO yellow box core!)
// ---------------------------------------------------------------------------
const Look47XrayReveal: React.FC<StyleShotArgs> = ({ scene, sceneIndex, localFrame, durationFrames, fps, tokens, variant = 0 }) => {
  const t = sceneTexts(scene);
  const quote = scene.quote?.text;
  if (hasStoryProps(scene)) {
    const { hero, held, extras } = scenePropsOf(scene);
    const inner = extras[0] || held;
    const notes = [...(scene.direction?.beats || []), ...(quote ? [] : t.bullets)].map((s) => String(s || '').trim()).filter(Boolean).slice(0, 3);
    const scanY = 640 + ((localFrame * 5) % 480);
    const revealAt = Math.round(durationFrames * 0.25);
    const reveal = easeOutBack(prog(localFrame, revealAt, 16), 1.4);
    const pinSpots: Array<[number, number, 'left' | 'right' | 'center']> = [
      [78, 668, 'left'],
      [1002, 790, 'right'],
      [540, 1235, 'center'],
    ];

    return (
      <>
        <PaperWorldBg sceneIndex={sceneIndex} variant={variant} localFrame={localFrame} />
        <svg width={STAGE_W} height={STAGE_H} style={{ position: 'absolute', inset: 0 }}>
          {/* Blueprint target crosshair + golden scan ring */}
          <circle cx={540} cy={925} r={300} fill="rgba(242,182,48,0.10)" stroke={DIO.highlight} strokeWidth={4} strokeDasharray="16 10" opacity={clamp01(localFrame / 14)} />
          <circle cx={540} cy={925} r={220 * reveal} fill="rgba(255,253,247,0.75)" stroke={DIO.ink} strokeWidth={2.5} opacity={reveal * 0.9} />
          <StageBase kind="disc" cx={540} cy={1145} rx={275} ry={70} progress={prog(localFrame, 0, 12)} />

          {hero ? (
            <g opacity={1 - reveal * 0.35}>
              <PropShadow x={540} y={1140} w={310} color="rgba(58,48,38,0.18)" />
              <StoryProp prop={hero} x={540} y={1132} size={530} frame={localFrame} fps={fps} tokens={tokens} at={4} enter="fade" />
            </g>
          ) : null}

          {/* Inner reveal prop inside a crisp magnifying ring */}
          {inner ? (
            <g opacity={reveal} transform={`translate(540 925) scale(${(0.75 + 0.25 * reveal).toFixed(3)}) translate(-540 -925)`}>
              <circle cx={540} cy={925} r={148} fill={DIO.white} stroke={DIO.highlight} strokeWidth={6} />
              <circle cx={540} cy={925} r={148} fill="none" stroke={DIO.ink} strokeWidth={2.6} />
              <StoryProp prop={inner} x={540} y={925} size={230} anchor="center" frame={localFrame} fps={fps} tokens={tokens} at={revealAt} enter="pop" />
            </g>
          ) : null}

          {/* Animated horizontal scanner bar */}
          <line x1={270} y1={scanY} x2={810} y2={scanY} stroke={DIO.highlight} strokeWidth={4} opacity={0.65 * (1 - reveal * 0.4)} />
        </svg>
        {notes.map((txt, i) => {
          const [px, py, align] = pinSpots[i];
          return (
            <PropPin
              key={`xr-${i}`}
              x={px}
              y={py}
              text={txt}
              opacity={clamp01((localFrame - Math.round(durationFrames * (0.34 + i * 0.14))) / 8)}
              tone={i === 0 ? 'gold' : 'light'}
              align={align}
              maxWidth={align === 'center' ? 560 : 300}
            />
          );
        })}
        <Badge text={t.badge} localFrame={localFrame} />
        <TitleCard text={quote ? `“${quote}”` : t.title} highlight={firstHighlight(scene)} sub={quote ? scene.quote?.author : t.subtitle} localFrame={localFrame} />
      </>
    );
  }

  // Fallback without StoryProps
  const obj = objectFor(scene, sceneIndex);
  const xr = easeOutCubic(prog(localFrame, Math.round(durationFrames * 0.25), 20));
  const hh = heroHeight(obj);
  const core = easeOutBack(prog(localFrame, Math.round(durationFrames * 0.35), 16), 1.4);
  const solids: Solid[] = [
    ...heroObject(obj, { ghost: 0.72 * xr }),
    box('core', 0, 0, 62, 62, 62, { color: DIO.highlight, emphasis: core }, { build: clamp01(core), lift: hh * 0.32 }),
  ];
  const items = (quote ? [] : t.bullets).slice(0, 3);
  const overlays: Overlay[] = items.map((txt, i) => ({
    kind: 'pin' as const,
    at: [0, 0, hh * (0.3 + i * 0.25)] as V3,
    text: shortLabel(txt, 22),
    appear: Math.round(durationFrames * (0.45 + i * 0.12)),
    side: i % 2 ? ('right' as const) : ('left' as const),
    dx: (i % 2 ? 1 : -1) * 300,
    dy: -40,
  }));
  const cam = cameraAt(localFrame, orbitKeys(durationFrames, variant + 1, 0.9, 1.15, [0, 0, hh * 0.45]), BASE_CAM);
  return (
    <>
      <DioramaScene width={STAGE_W} height={STAGE_H} frame={localFrame} fps={fps} camera={cam} solids={solids} ground={plaza()} overlays={overlays} />
      <Badge text={t.badge} localFrame={localFrame} />
      <TitleCard text={quote ? `“${quote}”` : t.title} highlight={firstHighlight(scene)} sub={quote ? scene.quote?.author : undefined} localFrame={localFrame} />
    </>
  );
};

// ---------------------------------------------------------------------------
// Shot 6: diorama-prop-hero — Upgraded with 4 DISTINCT visual layouts!
// (0: Center Island, 1: Editorial Left, 2: Editorial Right, 3: Spotlight Ring)
// ---------------------------------------------------------------------------
const Look47PropHero: React.FC<StyleShotArgs> = ({ scene, sceneIndex, localFrame, durationFrames, fps, tokens, variant = 0 }) => {
  const t = sceneTexts(scene);
  const { hero, held, extras } = scenePropsOf(scene);
  const side = [...extras, ...(held ? [held] : [])].slice(0, 2);
  const layout = (sceneIndex + variant) % 4;
  const beats = beatFrames(scene, Math.max(1, side.length), durationFrames, 0.28, 0.64);
  const labels = beatTexts(scene, side, t.bullets);
  const bob = Math.sin(localFrame / 26) * 5;

  const isEditorial = layout === 1 || layout === 2;
  const heroLeft = layout === 1;

  if (isEditorial) {
    const hx = heroLeft ? 345 : 735;
    const lx = heroLeft ? 630 : 450;
    const align: 'left' | 'right' = heroLeft ? 'left' : 'right';
    const cardSpots: Array<[number, number]> = [
      [lx, 700],
      [lx, 965],
    ];
    return (
      <>
        <PaperWorldBg sceneIndex={sceneIndex} variant={variant} localFrame={localFrame} />
        <svg width={STAGE_W} height={STAGE_H} style={{ position: 'absolute', inset: 0 }}>
          <StageBase kind="island" cx={hx} cy={1135} rx={245} ry={66} progress={prog(localFrame, 0, 14)} />
          {hero ? (
            <>
              <PropShadow x={hx} y={1130} w={290} color="rgba(58,48,38,0.2)" />
              <StoryProp prop={hero} x={hx} y={1122 + bob} size={500} frame={localFrame} fps={fps} tokens={tokens} at={4} enter="rise" />
            </>
          ) : null}
          {side.map((p, i) => {
            const [cx, cy] = cardSpots[i];
            const on = clamp01((localFrame - beats[i]) / 10);
            const iconX = heroLeft ? cx + 110 : cx - 110;
            return (
              <g key={p.id} opacity={on}>
                <line x1={heroLeft ? hx + 165 : hx - 165} y1={900 + i * 70} x2={iconX} y2={cy + 30} stroke={DIO.ink} strokeWidth={2.5} strokeDasharray="7 6" />
                <circle cx={iconX} cy={cy} r={80 * easeOutBack(on, 1.4)} fill={DIO.white} stroke={DIO.ink} strokeWidth={2.6} />
                <StoryProp prop={p} x={iconX} y={cy} size={135} anchor="center" frame={localFrame} fps={fps} tokens={tokens} at={beats[i]} enter="pop" />
              </g>
            );
          })}
        </svg>
        {side.map((p, i) => (
          <PropPin
            key={`ed-${p.id}`}
            x={heroLeft ? cardSpots[i][0] : cardSpots[i][0]}
            y={cardSpots[i][1] + 92}
            text={labels[i]}
            opacity={clamp01((localFrame - beats[i] - 4) / 8)}
            align={align}
            maxWidth={340}
          />
        ))}
        <Badge text={t.badge} localFrame={localFrame} />
        <TitleCard text={t.title} highlight={firstHighlight(scene)} sub={t.subtitle} localFrame={localFrame} />
      </>
    );
  }

  // Center Island (0) or Spotlight Ring (3)
  const isRing = layout === 3;
  const spots: Array<[number, number]> = isRing
    ? [[235, 760], [845, 760]]
    : [[205, 815], [875, 875]];
  return (
    <>
      <PaperWorldBg sceneIndex={sceneIndex} variant={variant} localFrame={localFrame} />
      <svg width={STAGE_W} height={STAGE_H} style={{ position: 'absolute', inset: 0 }}>
        {isRing ? (
          <g opacity={clamp01(localFrame / 14)}>
            <circle cx={540} cy={920} r={320} fill="rgba(255,253,247,0.72)" stroke={DIO.ink} strokeWidth={3} />
            <circle cx={540} cy={920} r={282} fill="none" stroke={DIO.highlight} strokeWidth={6} strokeDasharray="18 14" />
          </g>
        ) : (
          <StageBase kind="archpad" cx={540} cy={1135} rx={325} ry={86} progress={prog(localFrame, 0, 14)} />
        )}
        {hero ? (
          <>
            <PropShadow x={540} y={1130} w={330} color="rgba(58,48,38,0.22)" />
            <StoryProp prop={hero} x={540} y={1122 + bob} size={580} frame={localFrame} fps={fps} tokens={tokens} at={5} enter="pop" />
          </>
        ) : null}
        {side.map((p, i) => {
          const [sx, sy] = spots[i];
          const on = clamp01((localFrame - beats[i]) / 10);
          return (
            <g key={p.id}>
              <polyline
                points={`${sx},${sy + 95} ${sx + (540 - sx) * 0.45},${sy + 140} ${540 + (sx < 540 ? -125 : 125)},${920}`}
                fill="none"
                stroke={DIO.ink}
                strokeWidth={2.5}
                strokeDasharray="8 7"
                opacity={on * 0.65}
              />
              <circle cx={sx} cy={sy} r={92 * easeOutBack(on, 1.4)} fill="rgba(255,253,247,0.94)" stroke={DIO.ink} strokeWidth={2.5} opacity={on} />
              <StoryProp prop={p} x={sx} y={sy} size={160} anchor="center" frame={localFrame} fps={fps} tokens={tokens} at={beats[i]} enter="pop" />
            </g>
          );
        })}
      </svg>
      {side.map((p, i) => (
        <PropPin key={`ph-${p.id}`} x={spots[i][0]} y={spots[i][1] + 102} text={labels[i]} opacity={clamp01((localFrame - beats[i] - 5) / 8)} maxWidth={250} />
      ))}
      <Badge text={t.badge} localFrame={localFrame} />
      <TitleCard text={t.title} highlight={firstHighlight(scene)} sub={t.subtitle} localFrame={localFrame} />
    </>
  );
};

// ---------------------------------------------------------------------------
// Shot 7 (NEW): diorama-cutaway-lens — Magnifying zoom lens dissecting mechanism
// Ideal for physics, engineering, anatomy, sensors, materials!
// ---------------------------------------------------------------------------
const Look47CutawayLens: React.FC<StyleShotArgs> = ({ scene, sceneIndex, localFrame, durationFrames, fps, tokens, variant = 0 }) => {
  const t = sceneTexts(scene);
  const { hero, held, extras } = scenePropsOf(scene);
  const zoomProp = extras[0] || held || hero;
  const noteProp = extras[1] || held;
  const flip = variant % 2 === 1;
  const hx = flip ? 715 : 365;
  const lx = flip ? 310 : 770;
  const ly = 795;
  const lensAt = Math.round(durationFrames * 0.22);
  const lensP = easeOutBack(prog(localFrame, lensAt, 16), 1.4);
  const labels = beatTexts(scene, [...extras, ...(held ? [held] : [])], t.bullets);

  return (
    <>
      <PaperWorldBg sceneIndex={sceneIndex} variant={variant} localFrame={localFrame} />
      <svg width={STAGE_W} height={STAGE_H} style={{ position: 'absolute', inset: 0 }}>
        {/* Main object on parchment island */}
        <StageBase kind="disc" cx={hx} cy={1135} rx={245} ry={66} progress={prog(localFrame, 0, 12)} />
        {hero ? (
          <>
            <PropShadow x={hx} y={1130} w={280} color="rgba(58,48,38,0.2)" />
            <StoryProp prop={hero} x={hx} y={1122} size={500} frame={localFrame} fps={fps} tokens={tokens} at={4} enter="rise" />
          </>
        ) : null}

        {/* Target dot + callout cones connecting object → magnifying glass */}
        <g opacity={clamp01((localFrame - lensAt + 4) / 10)}>
          <circle cx={hx + (flip ? -60 : 60)} cy={880} r={34} fill="rgba(242,182,48,0.28)" stroke={DIO.red} strokeWidth={3.5} strokeDasharray="8 6" />
          <line x1={hx + (flip ? -75 : 75)} y1={850} x2={lx} y2={ly - 160} stroke={DIO.ink} strokeWidth={2.4} strokeDasharray="7 6" />
          <line x1={hx + (flip ? -45 : 45)} y1={912} x2={lx} y2={ly + 160} stroke={DIO.ink} strokeWidth={2.4} strokeDasharray="7 6" />
        </g>

        {/* Big magnifying lens showing cutaway/internal detail */}
        <g opacity={clamp01(lensP)} transform={`translate(${lx} ${ly}) scale(${Math.max(0.01, lensP).toFixed(3)}) translate(${-lx} ${-ly})`}>
          {/* Lens handle */}
          <line
            x1={lx + (flip ? -120 : 120)}
            y1={ly + 125}
            x2={lx + (flip ? -195 : 195)}
            y2={ly + 210}
            stroke={DIO.ink}
            strokeWidth={24}
            strokeLinecap="round"
          />
          <line
            x1={lx + (flip ? -120 : 120)}
            y1={ly + 125}
            x2={lx + (flip ? -195 : 195)}
            y2={ly + 210}
            stroke={TEAL}
            strokeWidth={14}
            strokeLinecap="round"
          />
          <circle cx={lx} cy={ly} r={176} fill="#FFFDF7" stroke={DIO.ink} strokeWidth={8} />
          <circle cx={lx} cy={ly} r={162} fill="none" stroke={DIO.highlight} strokeWidth={5} />
          {zoomProp ? (
            <StoryProp prop={zoomProp} x={lx} y={ly} size={255} anchor="center" frame={localFrame} fps={fps} tokens={tokens} at={lensAt} enter="pop" />
          ) : null}
          {/* Subtle glass reflection arc */}
          <path d={`M ${lx - 108} ${ly - 72} A 130 130 0 0 1 ${lx - 26} ${ly - 130}`} fill="none" stroke="rgba(111,168,220,0.55)" strokeWidth={10} strokeLinecap="round" />
        </g>

        {noteProp && noteProp !== zoomProp ? (
          <g opacity={clamp01((localFrame - Math.round(durationFrames * 0.56)) / 10)}>
            <StoryProp
              prop={noteProp}
              x={flip ? 270 : 810}
              y={1145}
              size={180}
              anchor="center"
              frame={localFrame}
              fps={fps}
              tokens={tokens}
              at={Math.round(durationFrames * 0.56)}
              enter="pop"
            />
          </g>
        ) : null}
      </svg>
      <PropPin x={lx} y={ly + 190} text={labels[0] || zoomProp?.name || ''} opacity={clamp01((localFrame - lensAt - 8) / 8)} tone="gold" maxWidth={320} />
      {labels[1] ? (
        <PropPin x={hx} y={1208} text={labels[1]} opacity={clamp01((localFrame - Math.round(durationFrames * 0.48)) / 8)} maxWidth={360} />
      ) : null}
      <Badge text={t.badge} localFrame={localFrame} />
      <TitleCard text={t.title} highlight={firstHighlight(scene)} sub={t.subtitle} localFrame={localFrame} />
    </>
  );
};

// ---------------------------------------------------------------------------
// Shot 8 (NEW): diorama-flow-path — S-curve process/cause-effect diagram
// Inspired by the Salt Factory explainer: see Start → Process → Result!
// ---------------------------------------------------------------------------
const Look47FlowPath: React.FC<StyleShotArgs> = ({ scene, sceneIndex, localFrame, durationFrames, fps, tokens, variant = 0 }) => {
  const t = sceneTexts(scene);
  const { hero, held, extras } = scenePropsOf(scene);
  const ordered = [hero, held, ...extras].filter((p): p is StudioStoryProp => Boolean(p)).slice(0, 3);
  const labels = beatTexts(scene, ordered, t.bullets);
  const count = Math.max(2, ordered.length || 2);
  const flip = variant % 2 === 1;

  // Diagonal S-curve nodes spanning the full safe vertical band
  const nodes: Array<[number, number]> =
    count === 2
      ? flip
        ? [[760, 740], [320, 1085]]
        : [[320, 740], [760, 1085]]
      : flip
      ? [[760, 690], [320, 935], [760, 1165]]
      : [[320, 690], [760, 935], [320, 1165]];

  const pathD =
    nodes.length === 2
      ? `M ${nodes[0][0]} ${nodes[0][1]} C ${nodes[0][0]} ${(nodes[0][1] + nodes[1][1]) / 2}, ${nodes[1][0]} ${(nodes[0][1] + nodes[1][1]) / 2}, ${nodes[1][0]} ${nodes[1][1]}`
      : `M ${nodes[0][0]} ${nodes[0][1]} Q ${(nodes[0][0] + nodes[1][0]) / 2 + (flip ? -60 : 60)} ${nodes[0][1] + 150}, ${nodes[1][0]} ${nodes[1][1]} T ${nodes[2][0]} ${nodes[2][1]}`;

  const flowDraw = easeOutCubic(prog(localFrame, 8, durationFrames * 0.65));
  const badgeColors = [SKY, DIO.highlight, SAGE];
  const nodeAt = (i: number) => Math.round(6 + (durationFrames * 0.56 * i) / count);

  return (
    <>
      <PaperWorldBg sceneIndex={sceneIndex} variant={variant} localFrame={localFrame} />
      <svg width={STAGE_W} height={STAGE_H} style={{ position: 'absolute', inset: 0 }}>
        {/* Curved river/flow connector */}
        <path d={pathD} fill="none" stroke="rgba(58,48,38,0.14)" strokeWidth={18} strokeLinecap="round" />
        <path
          d={pathD}
          fill="none"
          stroke={TEAL}
          strokeWidth={6}
          strokeDasharray="14 12"
          pathLength={100}
          strokeDashoffset={(1 - flowDraw) * 100}
          strokeLinecap="round"
        />

        {/* Flow nodes with real StoryProps inside */}
        {nodes.map(([nx, ny], i) => {
          const on = clamp01((localFrame - nodeAt(i)) / 12);
          const pop = easeOutBack(on, 1.4);
          const p = ordered[i];
          return (
            <g key={`fn-${i}`} opacity={on} transform={`translate(${nx} ${ny}) scale(${pop.toFixed(3)}) translate(${-nx} ${-ny})`}>
              <ellipse cx={nx} cy={ny + 102} rx={126} ry={34} fill="rgba(58,48,38,0.12)" />
              <circle cx={nx} cy={ny} r={116} fill={DIO.white} stroke={DIO.ink} strokeWidth={3.5} />
              <circle cx={nx} cy={ny} r={104} fill="none" stroke={badgeColors[i % badgeColors.length]} strokeWidth={6} />
              {p ? (
                <StoryProp prop={p} x={nx} y={ny} size={172} anchor="center" frame={localFrame} fps={fps} tokens={tokens} at={nodeAt(i)} enter="pop" />
              ) : null}
              <circle cx={nx - 90} cy={ny - 84} r={26} fill={badgeColors[i % badgeColors.length]} stroke={DIO.ink} strokeWidth={3} />
              <text x={nx - 90} y={ny - 75} textAnchor="middle" fontFamily={THAI_FONT_FAMILY} fontWeight={800} fontSize={28} fill={i === 1 ? DIO.ink : '#FFFFFF'}>
                {i + 1}
              </text>
            </g>
          );
        })}
      </svg>
      {nodes.map(([nx, ny], i) => {
        const alignLeft = nx < 540;
        return (
          <PropPin
            key={`fpl-${i}`}
            x={alignLeft ? nx + 135 : nx - 135}
            y={ny - 22}
            text={labels[i] || ordered[i]?.name || `ขั้นที่ ${i + 1}`}
            opacity={clamp01((localFrame - nodeAt(i) - 6) / 8)}
            align={alignLeft ? 'left' : 'right'}
            maxWidth={360}
          />
        );
      })}
      <Badge text={t.badge} localFrame={localFrame} />
      <TitleCard text={t.title} highlight={firstHighlight(scene)} localFrame={localFrame} />
    </>
  );
};

// ---------------------------------------------------------------------------
// Shot 9 (NEW): diorama-stage-diorama — Multi-object storytelling miniature stage
// Ideal for history, Islamic stories, everyday scenes with depth & parallax!
// ---------------------------------------------------------------------------
const Look47StageDiorama: React.FC<StyleShotArgs> = ({ scene, sceneIndex, localFrame, durationFrames, fps, tokens, variant = 0 }) => {
  const t = sceneTexts(scene);
  const { hero, held, extras } = scenePropsOf(scene);
  const sup = [...extras, ...(held ? [held] : [])].slice(0, 2);
  const beats = beatFrames(scene, Math.max(1, sup.length), durationFrames, 0.25, 0.6);
  const labels = beatTexts(scene, sup, t.bullets);
  const pan = (localFrame / Math.max(1, durationFrames) - 0.5) * 26 * (variant % 2 === 0 ? 1 : -1);

  return (
    <>
      <PaperWorldBg sceneIndex={sceneIndex} variant={variant} localFrame={localFrame} />
      <svg width={STAGE_W} height={STAGE_H} style={{ position: 'absolute', inset: 0 }}>
        {/* Back horizon hill silhouette for storytelling depth */}
        <g transform={`translate(${(pan * 0.4).toFixed(1)} 0)`} opacity={clamp01(localFrame / 14)}>
          <path d="M 110 1055 Q 320 790 560 910 Q 780 760 970 1055 Z" fill="#E3D4B7" stroke={DIO.ink} strokeWidth={2.5} />
          <circle cx={825} cy={705} r={54} fill={DIO.highlight} stroke={DIO.ink} strokeWidth={2.6} opacity={0.9} />
        </g>

        {/* Main thick layered island stage */}
        <g transform={`translate(${(pan * -0.5).toFixed(1)} 0)`}>
          <StageBase kind="island" cx={540} cy={1135} rx={410} ry={108} progress={prog(localFrame, 0, 14)} />

          {/* Hero positioned slightly back-center on the island */}
          {hero ? (
            <>
              <PropShadow x={540} y={1102} w={340} color="rgba(58,48,38,0.2)" />
              <StoryProp prop={hero} x={540} y={1095} size={520} frame={localFrame} fps={fps} tokens={tokens} at={4} enter="rise" />
            </>
          ) : null}

          {/* Foreground left & right story props for layered depth */}
          {sup[0] ? (
            <>
              <PropShadow x={255} y={1152} w={170} color="rgba(58,48,38,0.18)" opacity={clamp01((localFrame - beats[0]) / 10)} />
              <StoryProp prop={sup[0]} x={255} y={1145} size={235} frame={localFrame} fps={fps} tokens={tokens} at={beats[0]} enter="pop" />
            </>
          ) : null}
          {sup[1] ? (
            <>
              <PropShadow x={825} y={1152} w={170} color="rgba(58,48,38,0.18)" opacity={clamp01((localFrame - beats[1]) / 10)} />
              <StoryProp prop={sup[1]} x={825} y={1145} size={235} frame={localFrame} fps={fps} tokens={tokens} at={beats[1]} enter="pop" />
            </>
          ) : null}
        </g>
      </svg>
      {sup[0] ? (
        <PropPin x={255} y={1212} text={labels[0]} opacity={clamp01((localFrame - beats[0] - 4) / 8)} maxWidth={300} />
      ) : null}
      {sup[1] ? (
        <PropPin x={825} y={1212} text={labels[1]} opacity={clamp01((localFrame - beats[1] - 4) / 8)} maxWidth={300} />
      ) : null}
      <Badge text={t.badge} localFrame={localFrame} />
      <TitleCard text={t.title} highlight={firstHighlight(scene)} sub={t.subtitle} localFrame={localFrame} />
    </>
  );
};

// ============================================================================
// REGISTRY — BATCH_S (look-47 v2)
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
      'diorama-cutaway-lens': Look47CutawayLens,
      'diorama-flow-path': Look47FlowPath,
      'diorama-stage-diorama': Look47StageDiorama,
    },
    repeatable: ['diorama-prop-hero', 'diorama-cutaway-lens', 'diorama-flow-path', 'diorama-stage-diorama'],
    shotLabels: {
      'diorama-build-title':
        'ซีนเปิด: วัตถุจริงที่ AI วาดเฉพาะเรื่องตั้งบนเกาะกระดาษ/แท่นวงกลมพร้อมเส้นวงโคจรและของประกอบเด้งตามจังหวะคำพูด',
      'diorama-steps-stack':
        'ขั้นตอน/ลำดับ: วัตถุหลักคู่กับโหนดตัวเลขวงกลมเชื่อมเส้นประและไอคอนประกอบแต่ละขั้น (ไม่ใช้วางกล่องทื่อๆ)',
      'diorama-measure-stat':
        'ตัวเลขสถิติ: วัตถุจริงคู่มาตรวัดหลากหลาย (เส้นวัดระยะแดง / หน้าปัดครึ่งวงกลม / เกจแนวนอน) — ใช้เฉพาะซีนที่มี stat จริง',
      'diorama-compare-twin':
        'เปรียบเทียบ: แท่นวงรีคู่ซ้าย-ขวาเทียบวัตถุต่างกันจริง พร้อมป้าย VS และเครื่องหมาย ✓ / ✕',
      'diorama-xray-reveal':
        'เจาะลึก/คำคม: วัตถุจริงพร้อมวงสแกนทองเผยแกนภายใน/รายละเอียดสำคัญ และหมุดป้ายอธิบายรอบตัว',
      'diorama-prop-hero':
        'วัตถุเฉพาะเรื่อง (4 เลย์เอาต์สลับอัตโนมัติ): กลางเกาะ / ซ้าย-ข้อความขวา / ขวา-ข้อความซ้าย / วงไฮไลต์เรดาร์',
      'diorama-cutaway-lens':
        'แว่นขยายผ่าตัดขวาง: โชว์วัตถุจริงเต็มตาแล้วใช้เลนส์ขยายซูมจุดสำคัญพร้อมเส้นโยงประ (เหมาะกับกลไกวิทยาศาสตร์/ฟิสิกส์)',
      'diorama-flow-path':
        'เส้นทางกระบวนการ: วางวัตถุ 2–3 ชิ้นตามเส้นโค้ง S-curve เชื่อมด้วยลูกศรประสีเทอร์ควอยซ์ (เหมาะกับกระบวนการผลิต/เหตุ→ผล)',
      'diorama-stage-diorama':
        'เวทีเกาะไดโอรามาเล่าเหตุการณ์: ฉากหลังภูเขากระดาษ + เกาะชั้นเดียววางวัตถุหลักกับของประกอบมีมิติหน้า-หลัง',
    },
    infer: (scene) => {
      if (scene.stat && (scene.stat.value !== undefined && String(scene.stat.value).trim() !== '')) return 'diorama-measure-stat';
      if (scene.compare) return 'diorama-compare-twin';
      if (Array.isArray(scene.steps) && scene.steps.length >= 2) return 'diorama-steps-stack';
      if (scene.quote?.text) return 'diorama-xray-reveal';
      if (hasStoryProps(scene)) {
        const key = String(scene.id || scene.title || '');
        let h = 0;
        for (let i = 0; i < key.length; i++) h = (h * 31 + key.charCodeAt(i)) >>> 0;
        const pool = ['diorama-prop-hero', 'diorama-stage-diorama', 'diorama-cutaway-lens', 'diorama-flow-path'];
        return pool[h % pool.length];
      }
      return 'diorama-build-title';
    },
  },
];
