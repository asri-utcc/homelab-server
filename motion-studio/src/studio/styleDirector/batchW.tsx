import React from 'react';
import { THAI_FONT_FAMILY, THAI_HAND_FAMILY } from '../../components/ThaiFontLoader';
import { ArabicText, fitThaiText } from '../../components/fx';
import {
  CARD,
  CheckMark,
  CrossMark,
  DrawPath,
  GROUND,
  InkFigure,
  InkLabel,
  InkPage,
  InkProp,
  LA,
  SHIRTS,
  arrowD,
  drawProgress,
  scribbleLoop,
  seeded,
  walkState,
  wobblyLine,
} from '../../components/lineart';
import { beatFrames, hasStoryProps, scenePropsOf } from '../../components/storyprops';
import type { StudioScene, StudioStoryProp } from '../types';
import { sceneTexts } from './kit';
import type { StyleDirectorDef, StyleShotArgs } from './types';

// ============================================================================
// BATCH W — look-51: Ink Line Art v2 (ลายเส้นหมึกบนกระดาษ — Creative Visual Storytelling)
// Grey page, white card, handwritten header; inside the card everything is thin ink on paper
// with light watercolor washes and AI-drawn topic props (scripts/scene_props.py).
// Variety comes from 10 distinct visual-storytelling compositions:
//   ink-sketch-hero, ink-cause-effect, ink-zoom-lens, ink-comic-panels, ink-spotlight,
//   ink-compare, ink-steps, ink-stat, ink-quote, and ink-walk-in (character cameo, max 1-2/clip).
// Caption (InkCaption) sits under the card at y≈1546, so nothing in a shot goes below CARD bottom.
// ============================================================================

const RELIGIOUS_RE =
  /(อิสลาม|หะดีษ|อัลกุรอาน|อัลลอฮ์|นบี|มัสยิด|ละหมาด|ดุอา|ซุนนะฮ์|ซูเราะฮ์|อายะฮ์|islam|hadith|quran|allah|sunnah)/i;

function isIslamicScene(scene: StudioScene): boolean {
  if (scene.arabic || scene.source) return true;
  const t = sceneTexts(scene);
  return RELIGIOUS_RE.test([t.title, t.subtitle, scene.narration || '', scene.quote?.text || ''].join(' '));
}

const shirtOf = (i: number) => SHIRTS[i % SHIRTS.length];
const sceneId = (shot: string, i: number) => `w${shot}${i}`;
const beatsOf = (scene: StudioScene): string[] => {
  const b = (scene.direction as { beats?: unknown } | undefined)?.beats;
  return Array.isArray(b) ? b.map((x) => String(x || '').trim()).filter(Boolean) : [];
};

const WASH_POOL = [LA.sand, LA.water, '#E8DFD3', '#DCE8D8', '#F2DFC8'] as const;
const washOf = (i: number) => WASH_POOL[Math.abs(i) % WASH_POOL.length];

// ---------------------------------------------------------------------------
// Backdrops — faint ink, drawn on in the first half second, so the props stay the subject
// ---------------------------------------------------------------------------
const Backdrop: React.FC<{ kind: number; f: number; seed: string }> = ({ kind, f, seed }) => {
  const p = drawProgress(f, 0, 16);
  const r = seeded(seed);
  const ground = <DrawPath d={wobblyLine(CARD.x - 20, CARD.x + CARD.w + 20, GROUND, `${seed}-g`, 6)} p={p} width={4.5} />;
  const ticks = Array.from({ length: 9 }, (_, i) => {
    const x = CARD.x + 60 + i * 105 + r() * 40;
    const y = GROUND + 30 + r() * 90;
    return <DrawPath key={i} d={`M${x} ${y} l14 -3 M${x + 26} ${y + 2} l10 -2`} p={drawProgress(f, 6 + i, 10)} color={LA.faint} width={3} />;
  });
  if (kind === 1) {
    // room: wall line, window with a sky wash, hanging lamp
    return (
      <g>
        <rect x={150} y={560} width={230} height={250} fill={LA.water} opacity={0.35 * p} />
        <DrawPath d="M150 560 L380 560 L380 810 L150 810 Z M265 560 L265 810 M150 685 L380 685" p={p} color={LA.inkSoft} width={3.5} />
        <DrawPath d="M840 430 L840 560" p={p} color={LA.inkSoft} width={3} />
        <DrawPath d="M790 600 Q840 548 890 600 Z" p={p} color={LA.inkSoft} width={3.5} fill={p > 0.95 ? '#F3D27A' : 'none'} />
        <DrawPath d={wobblyLine(CARD.x - 20, CARD.x + CARD.w + 20, GROUND - 210, `${seed}-w`, 3)} p={p} color={LA.faint} width={3} />
        {ground}
        {ticks.slice(0, 3)}
      </g>
    );
  }
  if (kind === 2) {
    // street: house outlines behind
    const houses = [
      { x: 90, w: 200, h: 300 },
      { x: 760, w: 220, h: 360 },
    ];
    return (
      <g>
        {houses.map((h, i) => {
          const top = GROUND - h.h;
          return (
            <g key={i}>
              <DrawPath d={`M${h.x} ${GROUND} L${h.x} ${top} L${h.x + h.w / 2} ${top - 80} L${h.x + h.w} ${top} L${h.x + h.w} ${GROUND}`} p={drawProgress(f, i * 4, 18)} color={LA.faint} width={3.5} />
              <DrawPath d={`M${h.x + 40} ${top + 60} h46 v56 h-46 Z M${h.x + h.w - 86} ${top + 60} h46 v56 h-46 Z`} p={drawProgress(f, 8 + i * 4, 14)} color={LA.faint} width={3} />
            </g>
          );
        })}
        {ground}
        {ticks}
      </g>
    );
  }
  if (kind === 3) {
    // notebook grid: clean drafting/sketchbook paper with subtle margin & dots
    return (
      <g>
        {[0, 1, 2, 3, 4].map((row) => (
          <DrawPath
            key={`r${row}`}
            d={wobblyLine(CARD.x + 36, CARD.x + CARD.w - 36, 560 + row * 190, `${seed}-nb${row}`, 2)}
            p={drawProgress(f, row * 2, 14)}
            color={LA.faint}
            width={1.8}
            opacity={0.45}
          />
        ))}
        <DrawPath d={`M${CARD.x + 76} ${CARD.y + 30} L${CARD.x + 76} ${CARD.y + CARD.h - 30}`} p={p} color={LA.accent} width={2} opacity={0.28} />
      </g>
    );
  }
  // field: hills, sun, birds
  return (
    <g>
      <circle cx={820} cy={620} r={58} fill="#F3D27A" opacity={0.5 * p} />
      <DrawPath d="M762 620 A58 58 0 1 1 878 620 A58 58 0 1 1 762 620" p={p} color={LA.inkSoft} width={3.5} />
      <DrawPath d={`M${CARD.x} 1180 Q260 1080 430 1170 Q600 1060 780 1160 Q900 1100 ${CARD.x + CARD.w} 1150`} p={p} color={LA.faint} width={3.5} />
      <DrawPath d="M250 640 q14 -14 28 0 q14 -14 28 0 M330 700 q10 -10 20 0 q10 -10 20 0" p={drawProgress(f, 8, 14)} color={LA.inkSoft} width={3} />
      {ground}
      {ticks}
    </g>
  );
};

/** Subtle ink sparkle / burst marks drawn around focal objects. */
const InkSparkles: React.FC<{ cx: number; cy: number; r: number; f: number; at: number; seed: string }> = ({ cx, cy, r, f, at, seed }) => {
  const rand = seeded(seed);
  const rays = Array.from({ length: 10 }, (_, i) => {
    const a = (i / 10) * Math.PI * 2 + (rand() - 0.5) * 0.25;
    const r0 = r + 14 + rand() * 14;
    const r1 = r0 + 26 + rand() * 34;
    const x1 = cx + Math.cos(a) * r0;
    const y1 = cy + Math.sin(a) * r0;
    const x2 = cx + Math.cos(a) * r1;
    const y2 = cy + Math.sin(a) * r1;
    return (
      <DrawPath
        key={i}
        d={`M${x1.toFixed(1)} ${y1.toFixed(1)} L${x2.toFixed(1)} ${y2.toFixed(1)}`}
        p={drawProgress(f, at + i * 2, 10)}
        color={i % 3 === 0 ? LA.accent : LA.inkSoft}
        width={i % 3 === 0 ? 4.2 : 3}
      />
    );
  });
  return <g>{rays}</g>;
};

const holdNode = (held: StudioStoryProp | undefined, f: number, fps: number, tokens: any, at: number) =>
  held ? (
    <g transform="translate(8 -4) scale(0.065) translate(-200 -200)">
      <InkProp prop={held} x={200} y={200} size={400} anchor="center" frame={f} fps={fps} tokens={tokens} at={at} drawSec={0.9} />
    </g>
  ) : undefined;

const labelOf = (p?: StudioStoryProp) => String(p?.name || '').trim();

/** First frame the walker is standing (go≈0) — for easing gestures in after arrival. */
function firstStill(f: number, fps: number, from: number, to: number, sc: number): number {
  const est = Math.ceil((Math.abs(to - from) / (4.6 * 38.7)) * fps * (sc / 4.6));
  for (let k = Math.max(1, est - 30); k <= f; k++) if (walkState(k, fps, from, [{ to, at: 0 }], sc).go < 0.05) return k;
  return f + 1;
}

// ---------------------------------------------------------------------------
// Shot 1: ink-walk-in — character cameo (use max 1-2 scenes/clip); alternates left/right
// ---------------------------------------------------------------------------
const InkWalkIn: React.FC<StyleShotArgs> = ({ scene, sceneIndex, localFrame: f, durationFrames, fps, tokens }) => {
  const { hero, held, extras } = scenePropsOf(scene);
  const t = sceneTexts(scene);
  const fromLeft = sceneIndex % 2 === 0;
  const sc = 4.3;
  const stop = fromLeft ? 245 : 835;
  const heroX = fromLeft ? 685 : 395;
  const w = walkState(f, fps, fromLeft ? -110 : 1190, [{ to: stop, at: 0 }], sc);
  const arrived = w.go < 0.05 ? 1 : 0;
  const settle = walkState(f - 1, fps, fromLeft ? -110 : 1190, [{ to: stop, at: 0 }], sc);
  const gestureAt = settle.go < 0.05 && w.go < 0.05 ? 1 : 0;
  const beats = beatFrames(scene, Math.min(2, extras.length), durationFrames, 0.35, 0.7);
  const words = beatsOf(scene);
  return (
    <InkPage title={t.title} frame={f} id={sceneId('a', sceneIndex)}>
      <Backdrop kind={sceneIndex % 3} f={f} seed={`wa-${sceneIndex}`} />
      {hero ? <InkProp prop={hero} x={heroX} y={GROUND} size={560} frame={f} fps={fps} tokens={tokens} at={6} drawSec={2.1} /> : null}
      {extras.slice(0, 2).map((ex, i) => {
        const x = heroX + (i === 0 ? -160 : 170) * (fromLeft ? 1 : -1);
        const y = 640 + i * 44;
        return (
          <g key={ex.id}>
            <InkProp prop={ex} x={Math.max(170, Math.min(910, x))} y={y} size={230} anchor="center" frame={f} fps={fps} tokens={tokens} at={beats[i]} drawSec={0.9} />
            <InkLabel x={Math.max(200, Math.min(880, x))} y={y + 150} text={words[i] || labelOf(ex)} frame={f} at={beats[i] + 18} size={34} maxWidth={300} />
          </g>
        );
      })}
      <InkFigure
        x={w.x}
        ground={GROUND}
        scale={sc}
        dir={w.dir}
        phase={w.phase}
        go={w.go}
        t={f / fps}
        pose={held ? 'hold' : 'point'}
        gesture={arrived * gestureAt * Math.min(1, (f - firstStill(f, fps, fromLeft ? -110 : 1190, stop, sc)) / 12)}
        shirt={shirtOf(sceneIndex)}
        hold={holdNode(held, f, fps, tokens, 0)}
        cap={isIslamicScene(scene)}
      />
    </InkPage>
  );
};

// ---------------------------------------------------------------------------
// Shot 2: ink-sketch-hero — pure large diagram sketch, callout arrows & handwritten labels (NO walker)
// ---------------------------------------------------------------------------
const InkSketchHero: React.FC<StyleShotArgs> = ({ scene, sceneIndex, localFrame: f, durationFrames, fps, tokens, variant = 0 }) => {
  const { hero, held, extras } = scenePropsOf(scene);
  const t = sceneTexts(scene);
  const pool = [...extras, ...(held ? [held] : [])].slice(0, 3);
  const words = beatsOf(scene);
  const labels = pool.map((p, i) => words[i] || t.bullets[i] || labelOf(p));
  const beats = beatFrames(scene, Math.max(1, pool.length), durationFrames, 0.28, 0.72);
  const flip = (sceneIndex + variant) % 2 === 1;
  const slots = [
    { x: flip ? 840 : 240, y: 615 },
    { x: flip ? 240 : 840, y: 650 },
    { x: flip ? 830 : 250, y: 1250 },
  ];
  const washP = drawProgress(f, 2, 18);
  return (
    <InkPage title={t.title} frame={f} id={sceneId('b', sceneIndex)}>
      <Backdrop kind={3} f={f} seed={`wb-${sceneIndex}`} />
      {/* Soft watercolor splash behind hero sketch */}
      <ellipse cx={540} cy={985} rx={310} ry={250} fill={washOf(sceneIndex)} opacity={0.42 * washP} />
      <DrawPath d={scribbleLoop(540, 985, 320, 260, `wb-loop-${sceneIndex}`)} p={drawProgress(f, 4, 22)} color={LA.faint} width={3} />
      {hero ? <InkProp prop={hero} x={540} y={1020} size={620} anchor="center" frame={f} fps={fps} tokens={tokens} at={4} drawSec={2.4} /> : null}
      {pool.map((p, i) => {
        const s = slots[i];
        const dx = s.x < 540 ? 95 : -95;
        const dy = s.y < 980 ? 70 : -70;
        const tx = s.x < 540 ? 415 : 665;
        const ty = s.y < 980 ? 890 : 1120;
        const a = arrowD(s.x + dx, s.y + dy, tx, ty, s.x < 540 ? -0.22 : 0.22);
        const pa = drawProgress(f, beats[i] + 12, 12);
        return (
          <g key={p.id}>
            <InkProp prop={p} x={s.x} y={s.y} size={220} anchor="center" frame={f} fps={fps} tokens={tokens} at={beats[i]} drawSec={0.85} />
            <InkLabel x={s.x} y={s.y + (s.y > 1100 ? 145 : 138)} text={labels[i]} frame={f} at={beats[i] + 10} size={32} maxWidth={310} />
            <DrawPath d={a.body} p={pa} color={LA.accent} width={4} />
            <DrawPath d={a.head} p={drawProgress(f, beats[i] + 22, 6)} color={LA.accent} width={4} />
          </g>
        );
      })}
      {pool.length === 0 && words.length > 0
        ? words.slice(0, 3).map((w, i) => {
            const s = slots[i];
            return <InkLabel key={i} x={s.x} y={s.y} text={w} frame={f} at={beats[0] + i * 16} size={36} maxWidth={340} />;
          })
        : null}
    </InkPage>
  );
};

// ---------------------------------------------------------------------------
// Shot 3: ink-cause-effect — 2-stage cause → mechanism arrow → effect flow (NO walker)
// ---------------------------------------------------------------------------
const InkCauseEffect: React.FC<StyleShotArgs> = ({ scene, sceneIndex, localFrame: f, durationFrames, fps, tokens }) => {
  const { hero, held, extras } = scenePropsOf(scene);
  const t = sceneTexts(scene);
  const words = beatsOf(scene);
  const topProp = hero;
  const botProp = extras[0] || held;
  const sideProp = extras[1] || (extras[0] ? held : undefined);
  const midFrame = Math.round(durationFrames * 0.36);
  const botFrame = Math.round(durationFrames * 0.5);
  const topLabel = words[0] || t.bullets[0] || labelOf(topProp) || 'สาเหตุ';
  const midLabel = words[1] || t.bullets[1] || '';
  const botLabel = words[2] || (words.length === 2 ? words[1] : '') || t.bullets[2] || labelOf(botProp) || 'ผลลัพธ์';
  const arrow = arrowD(540, 885, 540, 1025, 0.16);
  const cardP1 = drawProgress(f, 2, 16);
  const cardP2 = drawProgress(f, botFrame - 6, 16);
  return (
    <InkPage title={t.title} frame={f} id={sceneId('ce', sceneIndex)}>
      {/* Top cause box */}
      <rect x={125} y={495} width={830} height={375} rx={24} fill={washOf(sceneIndex)} opacity={0.34 * cardP1} />
      <DrawPath d="M125 519 Q125 495 149 495 L931 495 Q955 495 955 519 L955 846 Q955 870 931 870 L149 870 Q125 870 125 846 Z" p={cardP1} color={LA.inkSoft} width={3.5} />
      {topProp ? <InkProp prop={topProp} x={355} y={690} size={340} anchor="center" frame={f} fps={fps} tokens={tokens} at={6} drawSec={1.5} /> : null}
      <InkLabel x={topProp ? 730 : 540} y={685} text={topLabel} frame={f} at={12} size={38} maxWidth={topProp ? 380 : 720} />

      {/* Curved ink connector arrow */}
      <DrawPath d={arrow.body} p={drawProgress(f, midFrame, 14)} color={LA.accent} width={5.5} />
      <DrawPath d={arrow.head} p={drawProgress(f, midFrame + 12, 6)} color={LA.accent} width={5.5} />
      {midLabel && midLabel !== botLabel ? (
        <InkLabel x={715} y={965} text={midLabel} frame={f} at={midFrame + 6} size={32} maxWidth={330} color={LA.accent} underline={false} />
      ) : null}

      {/* Bottom effect box */}
      <rect x={125} y={1045} width={830} height={410} rx={24} fill={washOf(sceneIndex + 2)} opacity={0.38 * cardP2} />
      <DrawPath d="M125 1069 Q125 1045 149 1045 L931 1045 Q955 1045 955 1069 L955 1431 Q955 1455 931 1455 L149 1455 Q125 1455 125 1431 Z" p={cardP2} color={LA.ink} width={4} dash="14 10" />
      {botProp ? <InkProp prop={botProp} x={720} y={1255} size={340} anchor="center" frame={f} fps={fps} tokens={tokens} at={botFrame} drawSec={1.5} /> : null}
      {sideProp ? <InkProp prop={sideProp} x={265} y={1175} size={180} anchor="center" frame={f} fps={fps} tokens={tokens} at={botFrame + 14} drawSec={0.9} /> : null}
      <InkLabel x={botProp ? 345 : 540} y={sideProp ? 1345 : 1255} text={botLabel} frame={f} at={botFrame + 10} size={38} maxWidth={botProp ? 390 : 720} />
    </InkPage>
  );
};

// ---------------------------------------------------------------------------
// Shot 4: ink-zoom-lens — magnifying glass X-ray reveal of hidden mechanism (NO walker)
// ---------------------------------------------------------------------------
const InkZoomLens: React.FC<StyleShotArgs> = ({ scene, sceneIndex, localFrame: f, durationFrames, fps, tokens }) => {
  const { hero, held, extras } = scenePropsOf(scene);
  const t = sceneTexts(scene);
  const words = beatsOf(scene);
  const detailProp = extras[0] || held;
  const secondaryProp = extras[1];
  const lensAt = Math.round(durationFrames * 0.24);
  const lensP = drawProgress(f, lensAt, 18);
  const cx = 635;
  const cy = 1090;
  const R = 250;
  return (
    <InkPage title={t.title} frame={f} id={sceneId('zl', sceneIndex)}>
      <Backdrop kind={3} f={f} seed={`wzl-${sceneIndex}`} />
      {/* Subject in upper-left */}
      {hero ? <InkProp prop={hero} x={295} y={700} size={370} anchor="center" frame={f} fps={fps} tokens={tokens} at={4} drawSec={1.5} /> : null}
      <InkLabel x={295} y={935} text={words[0] || labelOf(hero)} frame={f} at={14} size={34} maxWidth={340} />

      {/* Dashed zoom cone from subject into magnifying lens */}
      <DrawPath d={`M365 620 L${cx - 60} ${cy - R + 15}`} p={drawProgress(f, lensAt - 6, 14)} color={LA.accent} width={3.2} dash="10 10" />
      <DrawPath d={`M315 795 L${cx - R + 20} ${cy + 75}`} p={drawProgress(f, lensAt - 6, 14)} color={LA.accent} width={3.2} dash="10 10" />

      {/* Magnifying glass lens & handle */}
      <circle cx={cx} cy={cy} r={R} fill={LA.paper} opacity={0.96 * lensP} />
      <circle cx={cx} cy={cy} r={R - 14} fill={washOf(sceneIndex + 1)} opacity={0.32 * lensP} />
      <DrawPath d={`M${cx - R} ${cy} A${R} ${R} 0 1 1 ${cx + R} ${cy} A${R} ${R} 0 1 1 ${cx - R} ${cy}`} p={lensP} color={LA.ink} width={6} />
      <DrawPath d={`M${cx - R + 14} ${cy} A${R - 14} ${R - 14} 0 1 1 ${cx + R - 14} ${cy} A${R - 14} ${R - 14} 0 1 1 ${cx - R + 14} ${cy}`} p={lensP} color={LA.faint} width={2.5} />
      {/* Lens handle */}
      <DrawPath d={`M${cx + 178} ${cy + 178} L${cx + 285} ${cy + 285}`} p={drawProgress(f, lensAt + 10, 10)} color={LA.ink} width={16} />
      <DrawPath d={`M${cx + 178} ${cy + 178} L${cx + 285} ${cy + 285}`} p={drawProgress(f, lensAt + 12, 10)} color={LA.accent} width={7} />

      {/* Zoomed detail inside lens */}
      {detailProp ? (
        <InkProp prop={detailProp} x={cx} y={cy - 10} size={330} anchor="center" frame={f} fps={fps} tokens={tokens} at={lensAt + 8} drawSec={1.5} />
      ) : hero ? (
        <InkProp prop={hero} x={cx} y={cy - 10} size={340} anchor="center" frame={f} fps={fps} tokens={tokens} at={lensAt + 8} drawSec={1.5} />
      ) : null}
      {secondaryProp ? <InkProp prop={secondaryProp} x={820} y={620} size={200} anchor="center" frame={f} fps={fps} tokens={tokens} at={Math.round(durationFrames * 0.55)} drawSec={0.9} /> : null}
      <InkLabel x={cx} y={cy + R + 55} text={words[1] || labelOf(detailProp) || t.subtitle} frame={f} at={lensAt + 20} size={36} maxWidth={480} color={LA.accent} />
    </InkPage>
  );
};

// ---------------------------------------------------------------------------
// Shot 5: ink-comic-panels — 2 or 3 hand-drawn comic panels revealed on beats (NO walker)
// ---------------------------------------------------------------------------
const InkComicPanels: React.FC<StyleShotArgs> = ({ scene, sceneIndex, localFrame: f, durationFrames, fps, tokens }) => {
  const { hero, held, extras } = scenePropsOf(scene);
  const t = sceneTexts(scene);
  const words = beatsOf(scene);
  const propsPool: Array<StudioStoryProp | undefined> = [hero, extras[0] || held, extras[1] || (extras[0] ? held : undefined)].filter(Boolean);
  const count = propsPool.length >= 3 || words.length >= 3 ? 3 : 2;
  const beats = beatFrames(scene, count, durationFrames, 0.06, 0.62);

  if (count === 3) {
    const panels = [
      { x: 105, y: 495, w: 415, h: 435, prop: propsPool[0], label: words[0] || labelOf(propsPool[0]) || '1' },
      { x: 560, y: 495, w: 415, h: 435, prop: propsPool[1], label: words[1] || labelOf(propsPool[1]) || '2' },
      { x: 105, y: 970, w: 870, h: 475, prop: propsPool[2] || propsPool[0], label: words[2] || labelOf(propsPool[2]) || t.subtitle },
    ];
    return (
      <InkPage title={t.title} frame={f} id={sceneId('cp', sceneIndex)}>
        {panels.map((pn, i) => {
          const at = beats[i] ?? i * 24;
          const p = drawProgress(f, at, 14);
          const cx = pn.x + pn.w / 2;
          const cy = pn.y + pn.h * 0.44;
          const sz = i === 2 ? 330 : 265;
          return (
            <g key={i}>
              <rect x={pn.x} y={pn.y} width={pn.w} height={pn.h} fill={washOf(sceneIndex + i)} opacity={0.28 * p} />
              <DrawPath d={`M${pn.x} ${pn.y} L${pn.x + pn.w} ${pn.y} L${pn.x + pn.w} ${pn.y + pn.h} L${pn.x} ${pn.y + pn.h} Z`} p={p} color={LA.ink} width={4.2} />
              {/* Panel number badge */}
              <circle cx={pn.x + 34} cy={pn.y + 34} r={22} fill={LA.paper} opacity={p} />
              <DrawPath d={scribbleLoop(pn.x + 34, pn.y + 34, 22, 22, `wcp-${sceneIndex}-${i}`)} p={p} color={LA.accent} width={3} />
              {p > 0.2 ? (
                <text x={pn.x + 34} y={pn.y + 44} textAnchor="middle" fontFamily={THAI_HAND_FAMILY} fontWeight={700} fontSize={30} fill={LA.accent} opacity={p}>
                  {i + 1}
                </text>
              ) : null}
              {pn.prop ? <InkProp prop={pn.prop} x={cx} y={cy} size={sz} anchor="center" frame={f} fps={fps} tokens={tokens} at={at + 4} drawSec={1.2} /> : null}
              <InkLabel x={cx} y={pn.y + pn.h - 46} text={pn.label} frame={f} at={at + 12} size={32} maxWidth={pn.w - 40} />
            </g>
          );
        })}
      </InkPage>
    );
  }

  // 2 stacked widescreen comic panels
  const panels = [
    { x: 105, y: 500, w: 870, h: 440, prop: propsPool[0], label: words[0] || labelOf(propsPool[0]) || t.bullets[0] || '' },
    { x: 105, y: 985, w: 870, h: 460, prop: propsPool[1] || propsPool[0], label: words[1] || labelOf(propsPool[1]) || t.bullets[1] || t.subtitle },
  ];
  return (
    <InkPage title={t.title} frame={f} id={sceneId('cp', sceneIndex)}>
      {panels.map((pn, i) => {
        const at = beats[i] ?? i * 30;
        const p = drawProgress(f, at, 14);
        const propLeft = i % 2 === 0;
        return (
          <g key={i}>
            <rect x={pn.x} y={pn.y} width={pn.w} height={pn.h} fill={washOf(sceneIndex + i)} opacity={0.3 * p} />
            <DrawPath d={`M${pn.x} ${pn.y} L${pn.x + pn.w} ${pn.y} L${pn.x + pn.w} ${pn.y + pn.h} L${pn.x} ${pn.y + pn.h} Z`} p={p} color={LA.ink} width={4.2} />
            {pn.prop ? (
              <InkProp prop={pn.prop} x={propLeft ? 340 : 740} y={pn.y + pn.h / 2} size={340} anchor="center" frame={f} fps={fps} tokens={tokens} at={at + 4} drawSec={1.3} />
            ) : null}
            <InkLabel x={propLeft ? 720 : 350} y={pn.y + pn.h / 2} text={pn.label} frame={f} at={at + 14} size={38} maxWidth={380} />
          </g>
        );
      })}
    </InkPage>
  );
};

// ---------------------------------------------------------------------------
// Shot 6: ink-spotlight — bold center stage hero with action rays & floating keywords (NO walker)
// ---------------------------------------------------------------------------
const InkSpotlight: React.FC<StyleShotArgs> = ({ scene, sceneIndex, localFrame: f, durationFrames, fps, tokens }) => {
  const { hero, held, extras } = scenePropsOf(scene);
  const t = sceneTexts(scene);
  const words = beatsOf(scene);
  const sideProps = [...extras, ...(held ? [held] : [])].slice(0, 2);
  const beats = beatFrames(scene, Math.max(2, words.length || sideProps.length), durationFrames, 0.25, 0.72);
  const washP = drawProgress(f, 0, 16);
  const mainProp = hero || held || extras[0];
  return (
    <InkPage title={t.title} frame={f} id={sceneId('sp', sceneIndex)}>
      {/* Sweeping watercolor banner behind subject */}
      <path d="M110 880 Q540 790 970 865 L955 1135 Q540 1200 125 1110 Z" fill={washOf(sceneIndex)} opacity={0.48 * washP} />
      <InkSparkles cx={540} cy={975} r={275} f={f} at={14} seed={`wsp-${sceneIndex}`} />
      {mainProp ? <InkProp prop={mainProp} x={540} y={980} size={610} anchor="center" frame={f} fps={fps} tokens={tokens} at={4} drawSec={2.1} /> : null}
      {sideProps.map((sp, i) => (
        <InkProp key={sp.id} prop={sp} x={i === 0 ? 205 : 875} y={635 + i * 35} size={215} anchor="center" frame={f} fps={fps} tokens={tokens} at={beats[i] ?? 24} drawSec={0.85} />
      ))}
      {words.slice(0, 2).map((w, i) => (
        <InkLabel key={i} x={i === 0 ? 290 : 790} y={1360} text={w} frame={f} at={(beats[i] ?? 26) + 8} size={36} maxWidth={380} />
      ))}
      {words.length === 0 && t.subtitle ? <InkLabel x={540} y={1375} text={t.subtitle} frame={f} at={22} size={38} maxWidth={780} /> : null}
    </InkPage>
  );
};

// ---------------------------------------------------------------------------
// Shot 7: ink-compare — two sides split by a dashed ink line, ✓ / ✕ drawn on the winner
// ---------------------------------------------------------------------------
const InkCompare: React.FC<StyleShotArgs> = ({ scene, sceneIndex, localFrame: f, durationFrames, fps, tokens }) => {
  const { hero, held, extras } = scenePropsOf(scene);
  const t = sceneTexts(scene);
  const cmp = scene.compare;
  const left = hero;
  const rightP = extras[0] || held;
  const lt = cmp?.leftTitle || labelOf(left) || 'A';
  const rt = cmp?.rightTitle || labelOf(rightP) || 'B';
  const li = (cmp?.leftItems || []).slice(0, 2);
  const ri = (cmp?.rightItems || []).slice(0, 2);
  const markAt = Math.round(durationFrames * 0.62);
  const winner = cmp?.winner;
  return (
    <InkPage title={t.title} frame={f} id={sceneId('c', sceneIndex)}>
      <DrawPath d={wobblyLine(CARD.x, CARD.x + CARD.w, 1200, `wc-g${sceneIndex}`, 5)} p={drawProgress(f, 0, 14)} width={4} />
      <DrawPath d="M540 470 L540 1480" p={drawProgress(f, 0, 18)} color={LA.inkSoft} width={4} dash="14 14" />
      <InkLabel x={300} y={560} text={lt} frame={f} at={4} size={44} maxWidth={400} />
      <InkLabel x={780} y={560} text={rt} frame={f} at={Math.round(durationFrames * 0.3)} size={44} maxWidth={400} />
      {left ? <InkProp prop={left} x={300} y={1190} size={430} frame={f} fps={fps} tokens={tokens} at={8} drawSec={1.8} /> : null}
      {rightP ? <InkProp prop={rightP} x={780} y={rightP === held ? 920 : 1190} size={rightP === held ? 360 : 430} anchor={rightP === held ? 'center' : 'ground'} frame={f} fps={fps} tokens={tokens} at={Math.round(durationFrames * 0.3)} drawSec={1.8} /> : null}
      {li.map((s, i) => (
        <InkLabel key={`l${i}`} x={300} y={1290 + i * 70} text={s} frame={f} at={20 + i * 8} size={30} maxWidth={420} underline={false} color={LA.inkSoft} />
      ))}
      {ri.map((s, i) => (
        <InkLabel key={`r${i}`} x={780} y={1290 + i * 70} text={s} frame={f} at={Math.round(durationFrames * 0.3) + 12 + i * 8} size={30} maxWidth={420} underline={false} color={LA.inkSoft} />
      ))}
      {winner ? (
        <>
          {winner === 'left' ? <CheckMark x={440} y={640} p={drawProgress(f, markAt, 12)} /> : <CrossMark x={440} y={650} s={0.8} p={drawProgress(f, markAt, 12)} />}
          {winner === 'right' ? <CheckMark x={920} y={640} p={drawProgress(f, markAt + 6, 12)} /> : <CrossMark x={920} y={650} s={0.8} p={drawProgress(f, markAt + 6, 12)} />}
        </>
      ) : null}
    </InkPage>
  );
};

// ---------------------------------------------------------------------------
// Shot 8: ink-steps — numbered ink circles tick in on the beats alongside a big hero prop (NO walker)
// ---------------------------------------------------------------------------
const InkSteps: React.FC<StyleShotArgs> = ({ scene, sceneIndex, localFrame: f, durationFrames, fps, tokens }) => {
  const { hero, held } = scenePropsOf(scene);
  const t = sceneTexts(scene);
  const words = beatsOf(scene);
  const items = (t.bullets.length ? t.bullets : words).slice(0, 4);
  const n = Math.max(1, items.length);
  const beats = beatFrames(scene, n, durationFrames, 0.16, 0.72);
  const top = 580;
  const gap = Math.min(205, 720 / n);
  const sideProp = hero || held;
  return (
    <InkPage title={t.title} frame={f} id={sceneId('d', sceneIndex)}>
      <Backdrop kind={3} f={f} seed={`wd-${sceneIndex}`} />
      {sideProp ? (
        <>
          <ellipse cx={255} cy={980} rx={165} ry={210} fill={washOf(sceneIndex)} opacity={0.35 * drawProgress(f, 0, 14)} />
          <InkProp prop={sideProp} x={255} y={980} size={380} anchor="center" frame={f} fps={fps} tokens={tokens} at={4} drawSec={1.7} />
        </>
      ) : null}
      <DrawPath d={`M485 ${top - 30} Q460 ${top + gap * n * 0.5} 490 ${top + gap * (n - 1) + 40}`} p={drawProgress(f, 6, 24)} color={LA.faint} width={3.5} dash="10 12" />
      {items.map((s, i) => {
        const y = top + i * gap;
        const at = beats[i];
        const done = drawProgress(f, at, 12);
        return (
          <g key={i}>
            <circle cx={495} cy={y} r={38} fill={LA.sand} opacity={done} />
            <DrawPath d={scribbleLoop(495, y, 40, 40, `wd-${sceneIndex}-${i}`)} p={done} width={4} />
            {done > 0 ? (
              <text x={495} y={y + 16} textAnchor="middle" fontFamily={THAI_HAND_FAMILY} fontWeight={700} fontSize={44} fill={LA.ink} opacity={done}>
                {i + 1}
              </text>
            ) : null}
            <InkLabel x={560} y={y + 14} text={s} frame={f} at={at + 6} size={36} maxWidth={435} anchor="start" />
          </g>
        );
      })}
    </InkPage>
  );
};

// ---------------------------------------------------------------------------
// Shot 9: ink-stat — hand-lettered number inside a scribbled loop + centered hero prop (NO walker)
// ---------------------------------------------------------------------------
const InkStat: React.FC<StyleShotArgs> = ({ scene, sceneIndex, localFrame: f, durationFrames, fps, tokens }) => {
  const { hero, held } = scenePropsOf(scene);
  const t = sceneTexts(scene);
  const st = scene.stat;
  const raw = st ? String(st.value ?? '') : t.numbers[0] || '';
  const num = st?.numericValue ?? parseFloat(raw.replace(/[^\d.]/g, ''));
  const k = drawProgress(f, 8, Math.round(fps * 1.2));
  const shown = Number.isFinite(num) && /^\s*[\d.,]+\s*$/.test(raw) ? (Number.isInteger(num) ? Math.round(num * k).toLocaleString('en-US') : (num * k).toFixed(1)) : raw;
  const text = `${st?.prefix || ''}${shown}${st?.suffix || st?.unit || ''}`;
  const { fontSize } = fitThaiText({ text: text || ' ', maxWidth: 720, maxLines: 1, fontFamily: THAI_HAND_FAMILY, minSize: 44, maxSize: 190, fontWeight: 700, lineHeight: 1.1 });
  const statLineH = Math.round(fontSize * 1.1);
  const label = st?.label || t.subtitle;
  const statProp = hero || held;
  return (
    <InkPage
      title={t.title}
      frame={f}
      id={sceneId('e', sceneIndex)}
      overlay={
        <div style={{ position: 'absolute', top: 550, left: 120, right: 120, textAlign: 'center', fontFamily: THAI_HAND_FAMILY, fontWeight: 700, fontSize, lineHeight: 1.1, whiteSpace: 'nowrap', color: LA.accent, opacity: Math.min(1, f / 8) }}>
          {text}
        </div>
      }
    >
      <DrawPath d={scribbleLoop(540, 550 + statLineH * 0.5, 435, Math.max(60, statLineH * 0.8), `we-${sceneIndex}`)} p={drawProgress(f, Math.round(fps * 1.1), 16)} width={5} />
      <InkLabel x={540} y={550 + statLineH + 74} text={label} frame={f} at={Math.round(fps * 0.9)} size={38} maxWidth={820} underline={false} color={LA.inkSoft} />
      <DrawPath d={wobblyLine(CARD.x + 60, CARD.x + CARD.w - 60, GROUND + 25, `we-g${sceneIndex}`, 5)} p={drawProgress(f, 0, 14)} width={4} color={LA.faint} />
      {statProp ? (
        <>
          <ellipse cx={540} cy={1210} rx={250} ry={145} fill={washOf(sceneIndex)} opacity={0.36 * drawProgress(f, Math.round(durationFrames * 0.2), 14)} />
          <InkProp prop={statProp} x={540} y={GROUND + 20} size={450} frame={f} fps={fps} tokens={tokens} at={Math.round(durationFrames * 0.22)} drawSec={1.6} />
        </>
      ) : null}
    </InkPage>
  );
};

// ---------------------------------------------------------------------------
// Shot 10: ink-quote — quote / ayah / takeaway inside a drawn ink frame + story prop emblem (NO walker)
// ---------------------------------------------------------------------------
function splitArabicLines(raw?: string): string[] {
  const clean = (raw || '').trim();
  if (!clean) return [];
  if (clean.includes('|')) return clean.split('|').map((s) => s.trim()).filter(Boolean).slice(0, 3);
  const words = clean.split(/\s+/).filter(Boolean);
  if (words.length <= 5) return [clean];
  const per = Math.ceil(words.length / (words.length > 10 ? 3 : 2));
  const out: string[] = [];
  for (let i = 0; i < words.length; i += per) out.push(words.slice(i, i + per).join(' '));
  return out.slice(0, 3);
}

const InkQuote: React.FC<StyleShotArgs> = ({ scene, sceneIndex, localFrame: f, fps, tokens }) => {
  const { hero, held } = scenePropsOf(scene);
  const t = sceneTexts(scene);
  const arabic = splitArabicLines(scene.arabic);
  const body = scene.arabicMeaning || scene.quote?.text || t.subtitle || t.title;
  const source = scene.source || scene.quote?.source || scene.quote?.author || '';
  const frameP = drawProgress(f, 2, 24);
  const { fontSize } = fitThaiText({ text: body, maxWidth: 760, maxLines: 4, fontFamily: THAI_FONT_FAMILY, minSize: 36, maxSize: 50, fontWeight: 700, lineHeight: 1.45 });
  const textTop = arabic.length ? 700 : 590;
  const emblem = hero || held;
  return (
    <InkPage
      title={t.title}
      frame={f}
      id={sceneId('f', sceneIndex)}
      overlay={
        <>
          {arabic.length ? (
            <div style={{ position: 'absolute', top: 530, left: 150, right: 150, textAlign: 'center' }}>
              {arabic.map((line, i) => (
                <ArabicText key={i} text={line} fontSize={50} color={LA.ink} glow={false} startFrame={scene.startFrame + 8 + i * 10} durationFrames={22} />
              ))}
            </div>
          ) : null}
          <div
            style={{
              position: 'absolute',
              top: textTop,
              left: 160,
              right: 160,
              textAlign: 'center',
              fontFamily: THAI_FONT_FAMILY,
              fontWeight: 700,
              fontSize,
              lineHeight: 1.45,
              color: LA.ink,
              opacity: Math.min(1, Math.max(0, (f - 12) / 12)),
            }}
          >
            {body}
            {source ? <div style={{ marginTop: 18, fontFamily: THAI_HAND_FAMILY, fontSize: 32, color: LA.accent }}>— {source}</div> : null}
          </div>
        </>
      }
    >
      <rect x={130} y={500} width={820} height={580} fill={washOf(sceneIndex)} opacity={0.22 * frameP} />
      <DrawPath d="M130 500 L950 500 L950 1080 L130 1080 Z" p={frameP} width={4} />
      <DrawPath d="M112 482 l60 0 M112 482 l0 60 M968 482 l-60 0 M968 482 l0 60 M112 1098 l60 0 M112 1098 l0 -60 M968 1098 l-60 0 M968 1098 l0 -60" p={drawProgress(f, 18, 12)} color={LA.accent} width={5} />
      {emblem ? (
        <InkProp prop={emblem} x={540} y={1295} size={300} anchor="center" frame={f} fps={fps} tokens={tokens} at={16} drawSec={1.4} />
      ) : (
        <InkSparkles cx={540} cy={1275} r={55} f={f} at={18} seed={`wf-sp-${sceneIndex}`} />
      )}
    </InkPage>
  );
};

// Fallback when a scene has no props yet: rotate creative non-walker shots instead of repeating walk-in
const InkPlain: React.FC<StyleShotArgs> = (args) => {
  if (hasStoryProps(args.scene)) return <InkSketchHero {...args} />;
  return <InkQuote {...args} />;
};

const CREATIVE_FALLBACK_SHOTS = [
  'ink-sketch-hero',
  'ink-cause-effect',
  'ink-zoom-lens',
  'ink-comic-panels',
  'ink-spotlight',
] as const;

// ============================================================================
// REGISTRY — BATCH_W (look-51)
// ============================================================================
export const BATCH_W: StyleDirectorDef[] = [
  {
    styleId: 'look-51',
    caption: 'none',
    shots: {
      'ink-sketch-hero': InkSketchHero,
      'ink-cause-effect': InkCauseEffect,
      'ink-zoom-lens': InkZoomLens,
      'ink-comic-panels': InkComicPanels,
      'ink-spotlight': InkSpotlight,
      'ink-compare': InkCompare,
      'ink-steps': InkSteps,
      'ink-stat': InkStat,
      'ink-quote': InkQuote,
      'ink-walk-in': InkWalkIn,
      'ink-plain': InkPlain,
    },
    repeatable: [
      'ink-sketch-hero',
      'ink-cause-effect',
      'ink-zoom-lens',
      'ink-comic-panels',
      'ink-spotlight',
      'ink-compare',
      'ink-steps',
      'ink-stat',
      'ink-quote',
      'ink-walk-in',
      'ink-plain',
    ],
    shotLabels: {
      'ink-sketch-hero': 'ภาพสเก็ตช์ใหญ่เต็มการ์ดของวัตถุหลัก พร้อมของประกอบ ลูกศรสีส้มอิฐ และป้ายลายมือรอบตัว (ไม่มีตัวละคร)',
      'ink-cause-effect': 'แผนภาพเหตุ→ผล 2 ชั้น วาดวัตถุสาเหตุด้านบน ลูกศรหมึกโค้งชี้ลงสู่ผลลัพธ์ด้านล่าง (เหมาะกับกลไก/วิทยาศาสตร์)',
      'ink-zoom-lens': 'แว่นขยายเจาะลึก ซูมจากวัตถุหลักเข้าสู่วงแว่นขยายขนาดใหญ่เพื่อเผยกลไกหรือรายละเอียดข้างใน',
      'ink-comic-panels': 'ช่องการ์ตูนลายเส้น 2–3 ช่อง วาดกรอบทีละช่องตามจังหวะคำพูด เล่าลำดับเหตุการณ์',
      'ink-spotlight': 'เวทีไฮไลต์วัตถุหลักกลางจอ พร้อมแถบสีน้ำ เส้นรัศมีลายหมึก และคีย์เวิร์ดลอย',
      'ink-compare': 'การ์ดแบ่งครึ่งด้วยเส้นประหมึก วัตถุฝั่งซ้าย-ขวาวาดทีละฝั่ง พร้อม ✓/✕ ลายมือ',
      'ink-steps': 'วงกลมเลขลายมือขึ้นทีละข้อตามคำพูด ข้างวัตถุหลักขนาดใหญ่',
      'ink-stat': 'ตัวเลขลายมือนับขึ้นในวงหมึกขีดวน พร้อมวัตถุประกอบเด่นกลางล่าง',
      'ink-quote': 'กรอบหมึกวาดรอบคำคม/โองการ/สรุป พร้อมแหล่งอ้างอิงและภาพประกอบด้านล่าง',
      'ink-walk-in': 'ตัวละครลายเส้นเดินเข้ามาหยุดข้างวัตถุหลัก (ใช้เป็นซีนพิเศษแค่ 1–2 ครั้งต่อคลิป)',
      'ink-plain': 'หน้ากระดาษลายเส้นพื้นฐาน (สำรองเมื่อไม่มีวัตถุ)',
    },
    infer: (scene, index = 0) => {
      if (scene.arabic || scene.source || scene.quote?.text) return 'ink-quote';
      if (scene.stat) return 'ink-stat';
      if (scene.compare) return 'ink-compare';
      if ((Array.isArray(scene.steps) && scene.steps.length >= 2) || (Array.isArray(scene.bullets) && scene.bullets.length >= 2)) return 'ink-steps';
      if (hasStoryProps(scene)) return CREATIVE_FALLBACK_SHOTS[Math.abs(index) % CREATIVE_FALLBACK_SHOTS.length];
      return 'ink-quote';
    },
  },
];
