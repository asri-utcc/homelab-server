import React from 'react';
import { AbsoluteFill, interpolate } from 'remotion';
import { THAI_FONT_FAMILY } from '../ThaiFontLoader';
import { fitThaiText } from '../fx';

export interface InkCue {
  text: string;
  highlight?: string;
  startFrame: number;
  endFrame: number;
}

const INK = '#1C1C1C';
const ACCENT = '#C8642A';

const clamp = (x: number, a: number, b: number) => Math.max(a, Math.min(b, x));
const drawProgress = (frame: number, at: number, dur: number): number => {
  const t = clamp((frame - at) / Math.max(1, dur), 0, 1);
  return t * t * (3 - 2 * t);
};

/** look-51 subtitle: dark ink on the grey page under the card, keyword in terracotta with a drawn underline. */
export const InkCaption: React.FC<{ cues: InkCue[]; frame: number; top?: number }> = ({ cues, frame, top = 1546 }) => {
  const i = cues.findIndex((c, k) => frame >= c.startFrame && frame < (cues[k + 1]?.startFrame ?? c.endFrame + 20));
  if (i < 0) return null;
  const c = cues[i];
  const end = cues[i + 1]?.startFrame ?? c.endFrame + 20;
  const fadeOut = cues[i + 1] ? 1 : interpolate(frame, [end - 8, end], [1, 0], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });
  const k = Math.min(clamp((frame - c.startFrame) / 7, 0, 1), fadeOut);
  const { fontSize } = fitThaiText({ text: c.text, maxWidth: 920, maxLines: 2, fontFamily: THAI_FONT_FAMILY, minSize: 40, maxSize: 54, fontWeight: 700, lineHeight: 1.4 });
  const parts = c.highlight && c.text.includes(c.highlight) ? c.text.split(c.highlight) : [c.text];
  const u = drawProgress(frame, c.startFrame + 5, 12);
  return (
    <AbsoluteFill style={{ pointerEvents: 'none' }}>
      <div
        style={{
          position: 'absolute',
          top,
          left: 70,
          right: 70,
          textAlign: 'center',
          fontFamily: THAI_FONT_FAMILY,
          fontWeight: 700,
          fontSize,
          lineHeight: 1.4,
          color: INK,
          opacity: k,
          transform: `translateY(${(1 - k) * 8}px)`,
        }}
      >
        {parts.length > 1
          ? parts.map((p, n) => (
              <React.Fragment key={n}>
                {p}
                {n < parts.length - 1 ? (
                  <span style={{ color: ACCENT, position: 'relative', display: 'inline-block' }}>
                    {c.highlight}
                    <svg style={{ position: 'absolute', left: 0, bottom: -6, width: '100%', height: 14, overflow: 'visible' }} viewBox="0 0 100 14" preserveAspectRatio="none">
                      <path d="M2 8 Q50 13 98 5" fill="none" stroke={ACCENT} strokeWidth={4} vectorEffect="non-scaling-stroke" pathLength={1} strokeDasharray={u >= 0.99 ? undefined : '1.05 1.05'} strokeDashoffset={u >= 0.99 ? undefined : (1 - u) * 1.05} strokeLinecap="round" />
                    </svg>
                  </span>
                ) : null}
              </React.Fragment>
            ))
          : c.text}
      </div>
    </AbsoluteFill>
  );
};
