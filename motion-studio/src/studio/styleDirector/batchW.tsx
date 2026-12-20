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
// BATCH W — look-51: Ink Line Art (ลายเส้นหมึกบนกระดาษ)
// From the JDhruv14 line-art-animation skill (first used for the desalination clip, 2026-12-15).
// Grey page, white card, handwritten header; inside the card everything is thin ink on paper:
// a walker whose planted foot never slides, and the scene's own AI-drawn story props
// (scripts/scene_props.py) sketched on stroke by stroke before a light wash fills them.
// The style fixes only the look — every object comes from the topic, so all shots are repeatable.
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
    // shore: far sea lines, sun
    return (
      <g>
        <circle cx={830} cy={640} r={64} fill="#F3D27A" opacity={0.55 * p} />
        <DrawPath d="M766 640 A64 64 0 1 1 894 640 A64 64 0 1 1 766 640" p={p} color={LA.inkSoft} width={3.5} />
        {[0, 1, 2].map((i) => (
          <DrawPath key={i} d={wobblyLine(CARD.x + 40 + i * 30, CARD.x + CARD.w - 60 - i * 50, 1040 + i * 46, `${seed}-s${i}`, 7)} p={drawProgress(f, 4 + i * 3, 16)} color={LA.waterDeep} width={3} opacity={0.7} />
        ))}
        {ground}
        {ticks.slice(0, 5)}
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

const holdNode = (held: StudioStoryProp | undefined, f: number, fps: number, tokens: any, at: number) =>
  held ? (
    <g transform="translate(8 -4) scale(0.065) translate(-200 -200)">
      <InkProp prop={held} x={200} y={200} size={400} anchor="center" frame={f} fps={fps} tokens={tokens} at={at} drawSec={0.9} />
    </g>
  ) : undefined;

const labelOf = (p?: StudioStoryProp) => String(p?.name || '').trim();

// ---------------------------------------------------------------------------
// Shot 1: ink-walk-in — the figure walks in and stops beside the hero prop as it is drawn
// ---------------------------------------------------------------------------
const InkWalkIn: React.FC<StyleShotArgs> = ({ scene, sceneIndex, localFrame: f, durationFrames, fps, tokens, variant = 0 }) => {
  const { hero, held, extras } = scenePropsOf(scene);
  const t = sceneTexts(scene);
  const fromLeft = (sceneIndex + variant) % 2 === 0;
  const sc = 4.6;
  const stop = fromLeft ? 250 : 830;
  const heroX = fromLeft ? 680 : 400;
  const w = walkState(f, fps, fromLeft ? -120 : 1200, [{ to: stop, at: 0 }], sc);
  const arrived = w.go < 0.05 ? 1 : 0;
  const settle = walkState(f - 1, fps, fromLeft ? -120 : 1200, [{ to: stop, at: 0 }], sc);
  const gestureAt = settle.go < 0.05 && w.go < 0.05 ? 1 : 0;
  const beats = beatFrames(scene, Math.min(2, extras.length), durationFrames, 0.35, 0.7);
  const words = beatsOf(scene);
  return (
    <InkPage title={t.title} frame={f} id={sceneId('a', sceneIndex)}>
      <Backdrop kind={(sceneIndex + variant) % 4} f={f} seed={`wa-${sceneIndex}`} />
      {hero ? <InkProp prop={hero} x={heroX} y={GROUND} size={560} frame={f} fps={fps} tokens={tokens} at={6} drawSec={2.2} /> : null}
      {extras.slice(0, 2).map((ex, i) => {
        const x = heroX + (i === 0 ? -170 : 170) * (fromLeft ? 1 : -1);
        const y = 640 + i * 40;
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
        gesture={arrived * gestureAt * Math.min(1, (f - firstStill(f, fps, fromLeft ? -120 : 1200, stop, sc)) / 12)}
        shirt={shirtOf(sceneIndex)}
        hold={holdNode(held, f, fps, tokens, 0)}
        cap={isIslamicScene(scene)}
      />
    </InkPage>
  );
};

/** First frame the walker is standing (go≈0) — for easing gestures in after arrival. */
function firstStill(f: number, fps: number, from: number, to: number, sc: number): number {
  const est = Math.ceil((Math.abs(to - from) / (4.6 * 38.7)) * fps * (sc / 4.6));
  for (let k = Math.max(1, est - 30); k <= f; k++) if (walkState(k, fps, from, [{ to, at: 0 }], sc).go < 0.05) return k;
  return f + 1;
}

// ---------------------------------------------------------------------------
// Shot 2: ink-sketch-hero — a big drawing of the topic object, extras with arrows and labels
// ---------------------------------------------------------------------------
const InkSketchHero: React.FC<StyleShotArgs> = ({ scene, sceneIndex, localFrame: f, durationFrames, fps, tokens, variant = 0 }) => {
  const { hero, held, extras } = scenePropsOf(scene);
  const t = sceneTexts(scene);
  const pool = [...extras, ...(held ? [held] : [])].slice(0, 3);
  const words = beatsOf(scene);
  const labels = pool.map((p, i) => words[i] || t.bullets[i] || labelOf(p));
  const beats = beatFrames(scene, pool.length, durationFrames, 0.3, 0.72);
  const right = (sceneIndex + variant) % 2 === 0;
  const slots = [
    { x: 230, y: 610 },
    { x: 850, y: 640 },
    { x: right ? 230 : 850, y: 900 },
  ];
  return (
    <InkPage title={t.title} frame={f} id={sceneId('b', sceneIndex)}>
      <Backdrop kind={1 + ((sceneIndex + variant) % 2) * 2} f={f} seed={`wb-${sceneIndex}`} />
      {hero ? <InkProp prop={hero} x={540} y={GROUND - 10} size={640} frame={f} fps={fps} tokens={tokens} at={4} drawSec={2.8} /> : null}
      {pool.map((p, i) => {
        const s = slots[i];
        const a = arrowD(s.x + (s.x < 540 ? 90 : -90), s.y + 60, s.x < 540 ? 430 : 650, 980, s.x < 540 ? -0.2 : 0.2);
        const pa = drawProgress(f, beats[i] + 14, 12);
        return (
          <g key={p.id}>
            <InkProp prop={p} x={s.x} y={s.y} size={210} anchor="center" frame={f} fps={fps} tokens={tokens} at={beats[i]} drawSec={0.8} />
            <InkLabel x={s.x} y={s.y + 140} text={labels[i]} frame={f} at={beats[i] + 10} size={32} maxWidth={300} />
            <DrawPath d={a.body} p={pa} color={LA.accent} width={4} />
            <DrawPath d={a.head} p={drawProgress(f, beats[i] + 24, 6)} color={LA.accent} width={4} />
          </g>
        );
      })}
      <InkFigure x={right ? 930 : 150} ground={GROUND} scale={3.1} dir={right ? -1 : 1} phase={0} go={0} t={f / fps} pose="think" gesture={drawProgress(f, 10, 16)} shirt={shirtOf(sceneIndex)} cap={isIslamicScene(scene)} />
    </InkPage>
  );
};

// ---------------------------------------------------------------------------
// Shot 3: ink-compare — two sides split by a dashed ink line, ✓ / ✕ drawn on the winner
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
// Shot 4: ink-steps — numbered ink circles tick in on the beats; the figure points at each one
// ---------------------------------------------------------------------------
const InkSteps: React.FC<StyleShotArgs> = ({ scene, sceneIndex, localFrame: f, durationFrames, fps, tokens }) => {
  const { hero } = scenePropsOf(scene);
  const t = sceneTexts(scene);
  const words = beatsOf(scene);
  const items = (t.bullets.length ? t.bullets : words).slice(0, 4);
  const n = Math.max(1, items.length);
  const beats = beatFrames(scene, n, durationFrames, 0.18, 0.72);
  const top = 560;
  const gap = Math.min(190, 640 / n);
  return (
    <InkPage title={t.title} frame={f} id={sceneId('d', sceneIndex)}>
      <DrawPath d={wobblyLine(CARD.x, CARD.x + CARD.w, GROUND, `wd-g${sceneIndex}`, 5)} p={drawProgress(f, 0, 14)} width={4} />
      {hero ? <InkProp prop={hero} x={250} y={760} size={330} anchor="center" frame={f} fps={fps} tokens={tokens} at={4} drawSec={1.6} /> : null}
      <DrawPath d={`M500 ${top - 30} Q470 ${top + gap * n * 0.5} 505 ${top + gap * (n - 1) + 40}`} p={drawProgress(f, 6, 24)} color={LA.faint} width={3.5} dash="10 12" />
      {items.map((s, i) => {
        const y = top + i * gap;
        const at = beats[i];
        const done = drawProgress(f, at, 12);
        return (
          <g key={i}>
            <circle cx={510} cy={y} r={38} fill={LA.sand} opacity={done} />
            <DrawPath d={scribbleLoop(510, y, 40, 40, `wd-${sceneIndex}-${i}`)} p={done} width={4} />
            {done > 0 ? (
              <text x={510} y={y + 16} textAnchor="middle" fontFamily={THAI_HAND_FAMILY} fontWeight={700} fontSize={44} fill={LA.ink} opacity={done}>
                {i + 1}
              </text>
            ) : null}
            <InkLabel x={575} y={y + 14} text={s} frame={f} at={at + 6} size={36} maxWidth={420} anchor="start" />
          </g>
        );
      })}
      <InkFigure x={230} ground={GROUND} scale={3.6} dir={1} phase={0} go={0} t={f / fps} pose="point" gesture={drawProgress(f, beats[0] - 6, 14)} shirt={shirtOf(sceneIndex)} cap={isIslamicScene(scene)} />
    </InkPage>
  );
};

// ---------------------------------------------------------------------------
// Shot 5: ink-stat — a hand-lettered number counts up inside a scribbled loop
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
  return (
    <InkPage
      title={t.title}
      frame={f}
      id={sceneId('e', sceneIndex)}
      overlay={
        <div style={{ position: 'absolute', top: 560, left: 120, right: 120, textAlign: 'center', fontFamily: THAI_HAND_FAMILY, fontWeight: 700, fontSize, lineHeight: 1.1, whiteSpace: 'nowrap', color: LA.accent, opacity: Math.min(1, f / 8) }}>
          {text}
        </div>
      }
    >
      <DrawPath d={scribbleLoop(540, 560 + statLineH * 0.5, 435, Math.max(60, statLineH * 0.8), `we-${sceneIndex}`)} p={drawProgress(f, Math.round(fps * 1.1), 16)} width={5} />
      <InkLabel x={540} y={560 + statLineH + 74} text={label} frame={f} at={Math.round(fps * 0.9)} size={38} maxWidth={820} underline={false} color={LA.inkSoft} />
      <DrawPath d={wobblyLine(CARD.x, CARD.x + CARD.w, GROUND, `we-g${sceneIndex}`, 5)} p={drawProgress(f, 0, 14)} width={4} />
      {hero || held ? <InkProp prop={(hero || held) as StudioStoryProp} x={720} y={GROUND} size={400} frame={f} fps={fps} tokens={tokens} at={Math.round(durationFrames * 0.25)} drawSec={1.6} /> : null}
      <InkFigure x={260} ground={GROUND} scale={3.7} dir={1} phase={0} go={0} t={f / fps} pose="point" gesture={drawProgress(f, 14, 14)} shirt={shirtOf(sceneIndex)} cap={isIslamicScene(scene)} />
    </InkPage>
  );
};

// ---------------------------------------------------------------------------
// Shot 6: ink-quote — quote / ayah inside a drawn frame, the figure walks to the middle and stops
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
  const { held } = scenePropsOf(scene);
  const t = sceneTexts(scene);
  const arabic = splitArabicLines(scene.arabic);
  const body = scene.arabicMeaning || scene.quote?.text || t.subtitle || t.title;
  const source = scene.source || scene.quote?.source || scene.quote?.author || '';
  const frameP = drawProgress(f, 2, 26);
  const sc = 3.6;
  const w = walkState(f, fps, -100, [{ to: 540, at: 8 }], sc);
  const { fontSize } = fitThaiText({ text: body, maxWidth: 760, maxLines: 4, fontFamily: THAI_FONT_FAMILY, minSize: 36, maxSize: 50, fontWeight: 700, lineHeight: 1.45 });
  const textTop = arabic.length ? 720 : 600;
  return (
    <InkPage
      title={t.title}
      frame={f}
      id={sceneId('f', sceneIndex)}
      overlay={
        <>
          {arabic.length ? (
            <div style={{ position: 'absolute', top: 540, left: 150, right: 150, textAlign: 'center' }}>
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
      <DrawPath d="M130 500 L950 500 L950 1150 L130 1150 Z" p={frameP} width={4} />
      <DrawPath d="M112 482 l60 0 M112 482 l0 60 M968 482 l-60 0 M968 482 l0 60 M112 1168 l60 0 M112 1168 l0 -60 M968 1168 l-60 0 M968 1168 l0 -60" p={drawProgress(f, 20, 12)} color={LA.accent} width={5} />
      <DrawPath d={wobblyLine(CARD.x, CARD.x + CARD.w, GROUND, `wf-g${sceneIndex}`, 5)} p={drawProgress(f, 0, 14)} width={4} />
      <InkFigure x={w.x} ground={GROUND} scale={sc} dir={w.dir} phase={w.phase} go={w.go} t={f / fps} pose={held ? 'hold' : 'wave'} gesture={w.go < 0.05 ? drawProgress(f, Math.round(fps * 2.4), 14) : 0} shirt={shirtOf(sceneIndex)} hold={holdNode(held, f, fps, tokens, 0)} cap={isIslamicScene(scene)} />
    </InkPage>
  );
};

// Fallback when a scene has no props yet (AI failed): still a drawn page with the headline and a walker.
const InkPlain: React.FC<StyleShotArgs> = (args) => {
  if (hasStoryProps(args.scene)) return <InkWalkIn {...args} />;
  return <InkQuote {...args} />;
};

// ============================================================================
// REGISTRY — BATCH_W (look-51)
// ============================================================================
export const BATCH_W: StyleDirectorDef[] = [
  {
    styleId: 'look-51',
    caption: 'none',
    shots: {
      'ink-walk-in': InkWalkIn,
      'ink-sketch-hero': InkSketchHero,
      'ink-compare': InkCompare,
      'ink-steps': InkSteps,
      'ink-stat': InkStat,
      'ink-quote': InkQuote,
      'ink-plain': InkPlain,
    },
    repeatable: ['ink-walk-in', 'ink-sketch-hero', 'ink-compare', 'ink-steps', 'ink-stat', 'ink-quote', 'ink-plain'],
    shotLabels: {
      'ink-walk-in': 'ตัวละครลายเส้นเดินเข้ามาหยุดข้างวัตถุหลักที่ถูกวาดด้วยหมึกทีละเส้น ของประกอบวาดขึ้นตามจังหวะคำพูดพร้อมป้ายลายมือ',
      'ink-sketch-hero': 'ภาพสเก็ตช์ใหญ่ของวัตถุหลัก วาดหมึกทีละเส้นแล้วลงสีน้ำอ่อน ของประกอบรอบตัวพร้อมลูกศรและป้ายลายมือ',
      'ink-compare': 'การ์ดแบ่งครึ่งด้วยเส้นประหมึก วัตถุฝั่งซ้าย-ขวาวาดทีละฝั่ง พร้อม ✓/✕ ลายมือ',
      'ink-steps': 'วงกลมเลขลายมือขึ้นทีละข้อตามคำพูด ตัวละครชี้ ข้างวัตถุหลักที่วาดเส้น',
      'ink-stat': 'ตัวเลขลายมือนับขึ้นในวงหมึกขีดวน พร้อมวัตถุหลักและตัวละครชี้',
      'ink-quote': 'กรอบหมึกวาดรอบคำคม/โองการ/หะดีษ พร้อมแหล่งอ้างอิง ตัวละครเดินมาหยุดกลางภาพ',
      'ink-plain': 'หน้ากระดาษลายเส้นพื้นฐาน (สำรองเมื่อไม่มีวัตถุ)',
    },
    infer: (scene) => {
      if (scene.arabic || scene.source || scene.quote?.text) return 'ink-quote';
      if (scene.stat) return 'ink-stat';
      if (scene.compare) return 'ink-compare';
      if ((Array.isArray(scene.steps) && scene.steps.length >= 2) || (Array.isArray(scene.bullets) && scene.bullets.length >= 2)) return 'ink-steps';
      if (hasStoryProps(scene)) return 'ink-walk-in';
      return 'ink-plain';
    },
  },
];
