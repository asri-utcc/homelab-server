import React from 'react';
import { AbsoluteFill, interpolate } from 'remotion';
import { THAI_FONT_FAMILY } from '../ThaiFontLoader';
import { fitThaiText } from '../fx';
import { P } from './palette';

export interface ParableCue {
  text: string;
  highlight?: string;
  startFrame: number;
  endFrame: number;
}

/**
 * look-49 caption: ONE short phrase at a time, centred near the TOP (y≈270) — never bottom karaoke.
 * Cream-white bold, soft dark drop shadow, max 2 lines; phrase fades/rises in 7f and holds until the
 * next cue (so text is never blank mid-sentence). `highlight` tints a keyword pale gold.
 */
export const TopCaption: React.FC<{ cues: ParableCue[]; frame: number; top?: number; hideAfter?: number }> = ({
  cues,
  frame,
  top = 262,
  hideAfter,
}) => {
  const i = cues.findIndex((c, k) => frame >= c.startFrame && frame < (cues[k + 1]?.startFrame ?? c.endFrame + 24));
  if (i < 0) return null;
  const c = cues[i];
  const end = cues[i + 1]?.startFrame ?? c.endFrame + 24;
  const fadeOut = cues[i + 1] ? 1 : interpolate(frame, [end - 8, end], [1, 0], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });
  const op = Math.min(interpolate(frame - c.startFrame, [0, 7], [0, 1], { extrapolateRight: 'clamp' }), fadeOut) * (hideAfter !== undefined && frame > hideAfter ? 0 : 1);
  const rise = interpolate(frame - c.startFrame, [0, 9], [14, 0], { extrapolateRight: 'clamp' });
  const { fontSize } = fitThaiText({ text: c.text, maxWidth: 900, maxLines: 2, fontFamily: THAI_FONT_FAMILY, minSize: 44, maxSize: 58, fontWeight: 700, lineHeight: 1.45 });
  const parts = c.highlight && c.text.includes(c.highlight) ? c.text.split(c.highlight) : [c.text];
  return (
    <AbsoluteFill style={{ pointerEvents: 'none' }}>
      <div
        style={{
          position: 'absolute',
          top,
          left: 80,
          right: 80,
          textAlign: 'center',
          fontFamily: THAI_FONT_FAMILY,
          fontWeight: 700,
          fontSize,
          lineHeight: 1.45,
          paddingTop: 10,
          paddingBottom: 10,
          color: P.caption,
          opacity: op,
          transform: `translateY(${rise}px)`,
          textShadow: '0 3px 10px rgba(40,26,14,0.45), 0 1px 2px rgba(40,26,14,0.5)',
        }}
      >
        {parts.length > 1
          ? parts.map((p, k) => (
              <React.Fragment key={k}>
                {p}
                {k < parts.length - 1 ? <span style={{ color: P.accent }}>{c.highlight}</span> : null}
              </React.Fragment>
            ))
          : c.text}
      </div>
    </AbsoluteFill>
  );
};

/** Small source plate (e.g. surah/ayah or hadith ref) — cream pill, sits in the lower third. */
export const SourcePlate: React.FC<{ text: string; frame: number; at: number; y?: number }> = ({ text, frame, at, y = 1440 }) => {
  const op = interpolate(frame - at, [0, 12], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });
  return (
    <AbsoluteFill style={{ pointerEvents: 'none' }}>
      <div style={{ position: 'absolute', top: y, width: '100%', display: 'flex', justifyContent: 'center', opacity: op }}>
        <div
          style={{
            fontFamily: THAI_FONT_FAMILY,
            fontWeight: 700,
            fontSize: 34,
            lineHeight: 1.45,
            padding: '10px 30px',
            borderRadius: 999,
            color: '#4A3420',
            background: 'rgba(245,234,212,0.88)',
            boxShadow: '0 4px 14px rgba(60,40,20,0.18)',
          }}
        >
          {text}
        </div>
      </div>
    </AbsoluteFill>
  );
};
