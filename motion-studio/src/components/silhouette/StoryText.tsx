import React from 'react';
import { interpolate } from 'remotion';
import { THAI_FONT_FAMILY } from '../ThaiFontLoader';
import { ArabicText } from '../fx';

export const GOLD = '#F5C76B';
const SHADOW = '0 2px 0 rgba(40,20,10,0.35), 0 4px 18px rgba(30,14,6,0.55)';

export interface StoryCue {
  text: string;
  highlight?: string;
  startFrame: number;
  endFrame: number;
}

/** split text on the highlight phrase → spans */
export const Hl: React.FC<{ text: string; hl?: string; color?: string }> = ({ text, hl, color = GOLD }) => {
  if (!hl || !text.includes(hl)) return <>{text}</>;
  const i = text.indexOf(hl);
  return (
    <>
      {text.slice(0, i)}
      <span style={{ color }}>{hl}</span>
      {text.slice(i + hl.length)}
    </>
  );
};

/** One cue at a time, centred low (≈ 67 % height) like the reference; rises in, fades out. Frames are scene-local. */
export const StoryCaption: React.FC<{ cues: StoryCue[]; frame: number; y?: number; brand?: string }> = ({
  cues,
  frame,
  y = 1300,
  brand = 'ใจที่สงบเมื่อรำลึก',
}) => {
  const cue = cues.find((c, i) => frame >= c.startFrame && frame < (cues[i + 1]?.startFrame ?? c.endFrame + 20));
  return (
    <>
      {cue ? (() => {
        const i = cues.indexOf(cue);
        const end = cues[i + 1]?.startFrame ?? cue.endFrame + 20;
        const tin = interpolate(frame - cue.startFrame, [0, 7], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });
        const tout = interpolate(end - frame, [0, 5], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });
        const o = Math.min(tin, tout);
        return (
          <div
            style={{
              position: 'absolute',
              left: 80,
              right: 80,
              top: y,
              textAlign: 'center',
              fontFamily: THAI_FONT_FAMILY,
              fontWeight: 700,
              fontSize: 60,
              lineHeight: 1.45,
              paddingTop: 10,
              paddingBottom: 10,
              color: '#FFFFFF',
              textShadow: SHADOW,
              opacity: o,
              transform: `translateY(${(1 - tin) * 16}px)`,
            }}
          >
            <Hl text={cue.text} hl={cue.highlight} />
          </div>
        );
      })() : null}
      <div
        style={{
          position: 'absolute',
          left: 0,
          right: 0,
          top: y + 210,
          textAlign: 'center',
          fontFamily: THAI_FONT_FAMILY,
          fontSize: 26,
          letterSpacing: 6,
          color: 'rgba(255,240,215,0.28)',
          lineHeight: 1.5,
        }}
      >
        {brand}
      </div>
    </>
  );
};

/** opening title in the sky: small series label + 2-line headline (2nd line gold, in quotes) */
export const StoryTitle: React.FC<{ series?: string; line1: string; line2: string; frame: number; out: number; at?: number; quote?: boolean }> = ({
  series,
  line1,
  line2,
  frame,
  out,
  at = 0,
  quote = true,
}) => {
  const o = Math.min(
    interpolate(frame, [at + 4, at + 18], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' }),
    interpolate(frame, [out, out + 14], [1, 0], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' }),
  );
  const rise = interpolate(frame, [at + 4, at + 22], [24, 0], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });
  return (
    <div style={{ position: 'absolute', left: 60, right: 60, top: 250, textAlign: 'center', fontFamily: THAI_FONT_FAMILY, opacity: o, transform: `translateY(${rise}px)` }}>
      {series ? <div style={{ fontSize: 28, color: 'rgba(255,246,230,0.85)', letterSpacing: 2, lineHeight: 1.5, textShadow: SHADOW }}>{series}</div> : null}
      <div style={{ fontSize: 78, fontWeight: 700, color: '#FFFFFF', lineHeight: 1.38, paddingTop: 8, textShadow: SHADOW }}>{line1}</div>
      <div style={{ fontSize: 78, fontWeight: 700, color: GOLD, lineHeight: 1.38, paddingBottom: 8, textShadow: SHADOW }}>{quote ? `“${line2}”` : line2}</div>
    </div>
  );
};

/** small dark pill floating above a character (screen coords) */
export const NamePill: React.FC<{ x: number; y: number; text: string; opacity: number }> = ({ x, y, text, opacity }) => (
  <div
    style={{
      position: 'absolute',
      left: x,
      top: y,
      transform: 'translate(-50%, -100%)',
      padding: '6px 18px 8px',
      borderRadius: 999,
      background: 'rgba(30,18,12,0.72)',
      border: '1.5px solid rgba(247,223,186,0.6)',
      color: '#FFF1DA',
      fontFamily: THAI_FONT_FAMILY,
      fontWeight: 700,
      fontSize: 28,
      lineHeight: 1.45,
      whiteSpace: 'nowrap',
      opacity,
    }}
  >
    {text}
  </div>
);

/**
 * Hadith panel in the sky: header → Arabic (RTL wipe) → Thai translation that builds line by line as
 * each cue is spoken → source. Frames are scene-local.
 */
export const HadithPanel: React.FC<{
  frame: number;
  header: string;
  arabic: string[];
  lines: StoryCue[];
  source: string;
  narrator: string;
  out: number;
}> = ({ frame, header, arabic, lines, source, narrator, out }) => {
  const fade = interpolate(frame, [out, out + 16], [1, 0], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });
  const hin = interpolate(frame, [36, 50], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });
  const srcIn = interpolate(frame, [lines[0]?.startFrame ?? 90, (lines[0]?.startFrame ?? 90) + 14], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });
  return (
    <div style={{ position: 'absolute', left: 70, right: 70, top: 250, textAlign: 'center', fontFamily: THAI_FONT_FAMILY, opacity: fade }}>
      <div style={{ fontSize: 34, fontWeight: 700, color: '#FFF1DA', lineHeight: 1.5, opacity: hin, textShadow: SHADOW }}>{header}</div>
      <div style={{ marginTop: 14 }}>
        {arabic.map((a, i) => (
          <div key={i} style={{ marginTop: i ? 2 : 0 }}>
            <ArabicText text={a} fontSize={50} startFrame={52 + i * 26} durationFrames={34} color="#FFF4DC" glow="rgba(255,214,150,0.55)" />
          </div>
        ))}
      </div>
      <div style={{ marginTop: 26 }}>
        {lines.map((l, i) => {
          const t = interpolate(frame - l.startFrame, [0, 10], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });
          const first = i === 0;
          const last = i === lines.length - 1;
          return (
            <div
              key={i}
              style={{
                fontSize: 50,
                fontWeight: 700,
                lineHeight: 1.42,
                paddingTop: 2,
                paddingBottom: 2,
                color: '#FFFFFF',
                opacity: t,
                transform: `translateY(${(1 - t) * 12}px)`,
                textShadow: SHADOW,
              }}
            >
              {first ? '“' : ''}
              <Hl text={l.text} hl={l.highlight} />
              {last ? '”' : ''}
            </div>
          );
        })}
      </div>
      <div style={{ marginTop: 26, opacity: srcIn }}>
        <div style={{ fontSize: 34, fontWeight: 700, letterSpacing: 3, color: GOLD, lineHeight: 1.5, textShadow: SHADOW }}>{source}</div>
        <div style={{ fontSize: 28, color: 'rgba(255,241,218,0.92)', lineHeight: 1.5, textShadow: SHADOW }}>{narrator}</div>
      </div>
    </div>
  );
};

export const EndCard: React.FC<{ frame: number; start: number; title: string; sub: string }> = ({ frame, start, title, sub }) => {
  const t = interpolate(frame - start, [0, 20], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });
  if (t <= 0) return null;
  return (
    <div style={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', fontFamily: THAI_FONT_FAMILY, opacity: t }}>
      <div style={{ fontSize: 84, fontWeight: 700, color: GOLD, lineHeight: 1.4, paddingTop: 10, textShadow: SHADOW, transform: `scale(${0.94 + 0.06 * t})` }}>{title}</div>
      <div style={{ fontSize: 30, letterSpacing: 8, color: 'rgba(255,241,218,0.88)', lineHeight: 1.5, textShadow: SHADOW }}>{sub}</div>
    </div>
  );
};
