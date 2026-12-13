import React from 'react';
import { AbsoluteFill, interpolate, spring, useVideoConfig } from 'remotion';
import { THAI_FONT_FAMILY } from '../ThaiFontLoader';
import { fitThaiText } from '../fx';
import type { SubtitleCue } from '../SubtitleBar';
import { C } from './palette';

/**
 * Deterministic torn-edge paper strip SVG background for look-50 captions.
 * Produces organic hand-torn vertical edges & slightly irregular top/bottom borders.
 */
function buildTornRectPath(w: number, h: number, seed: number): string {
  const jitter = (idx: number, amp: number) => {
    const v = Math.sin(idx * 12.9898 + seed * 78.233) * 43758.5453;
    return ((v - Math.floor(v)) * 2 - 1) * amp;
  };
  const pts: Array<[number, number]> = [];
  const topSteps = 18;
  const sideSteps = 7;

  // Top edge left -> right
  for (let i = 0; i <= topSteps; i++) {
    const x = (w * i) / topSteps;
    const y = 4 + jitter(i + 1, 2.2);
    pts.push([x, y]);
  }
  // Right torn edge top -> bottom
  for (let i = 1; i < sideSteps; i++) {
    const y = (h * i) / sideSteps;
    const x = w - 4 + jitter(i + 40, 4.2);
    pts.push([x, y]);
  }
  // Bottom edge right -> left
  for (let i = topSteps; i >= 0; i--) {
    const x = (w * i) / topSteps;
    const y = h - 4 + jitter(i + 80, 2.4);
    pts.push([x, y]);
  }
  // Left torn edge bottom -> top
  for (let i = sideSteps - 1; i >= 1; i--) {
    const y = (h * i) / sideSteps;
    const x = 4 + jitter(i + 120, 4.2);
    pts.push([x, y]);
  }

  return (
    pts
      .map(([x, y], idx) => `${idx === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`)
      .join(' ') + ' Z'
  );
}

/**
 * look-50 signature subtitle: torn cream parchment paper strip pinned in the lower safe zone
 * (above TikTok/Reels/Shorts bottom UI), deep plum bold Thai typography, subtle per-cue tilt.
 */
export const TornCaption: React.FC<{
  cues: SubtitleCue[];
  frame: number;
  bottom?: number;
}> = ({ cues, frame, bottom = 330 }) => {
  const { fps } = useVideoConfig();
  if (!cues || cues.length === 0) return null;

  const idx = cues.findIndex(
    (c, k) => frame >= c.startFrame && frame < (cues[k + 1]?.startFrame ?? c.endFrame + 24),
  );
  if (idx < 0) return null;

  const active = cues[idx];
  const localF = Math.max(0, frame - active.startFrame);
  const nextStart = cues[idx + 1]?.startFrame ?? active.endFrame + 24;
  const fadeOut = cues[idx + 1]
    ? 1
    : interpolate(frame, [nextStart - 8, nextStart], [1, 0], {
        extrapolateLeft: 'clamp',
        extrapolateRight: 'clamp',
      });

  const pop = spring({
    frame: localF,
    fps,
    config: { damping: 16, stiffness: 210, mass: 0.65 },
  });
  const scale = interpolate(pop, [0, 1], [0.95, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });
  const ty = interpolate(pop, [0, 1], [10, 0], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });
  const opacity =
    Math.min(
      interpolate(localF, [0, 5], [0, 1], {
        extrapolateLeft: 'clamp',
        extrapolateRight: 'clamp',
      }),
      fadeOut,
    );

  // Subtle organic angle alternating per cue (-0.7deg .. +0.7deg)
  const tilt = ((idx % 3) - 1) * 0.55;
  const cleanText = active.text.trim();
  const { fontSize, lines } = fitThaiText({
    text: cleanText,
    maxWidth: 780,
    maxLines: 2,
    fontFamily: THAI_FONT_FAMILY,
    minSize: 34,
    maxSize: 44,
    fontWeight: 700,
    lineHeight: 1.48,
  });

  const lineCount = Math.max(1, lines.length);
  const longestLen = Math.max(...lines.map((l) => l.length), 10);
  const boxW = Math.min(890, Math.max(540, Math.round(longestLen * fontSize * 0.64 + 124)));
  const boxH = lineCount === 1 ? 116 : 178;
  const tornPath = buildTornRectPath(boxW, boxH, idx + 3);

  const kw = active.highlight?.trim() || '';
  const renderLine = (line: string) => {
    if (!kw || !line.includes(kw)) return line;
    const parts = line.split(kw);
    return parts.map((p, k) => (
      <React.Fragment key={k}>
        {p}
        {k < parts.length - 1 ? (
          <span
            style={{
              backgroundColor: 'rgba(236, 201, 109, 0.58)',
              color: C.plumDark,
              borderRadius: 5,
              padding: '0 4px',
            }}
          >
            {kw}
          </span>
        ) : null}
      </React.Fragment>
    ));
  };

  return (
    <AbsoluteFill style={{ pointerEvents: 'none', zIndex: 60 }}>
      <div
        style={{
          position: 'absolute',
          left: 0,
          right: 0,
          bottom,
          display: 'flex',
          justifyContent: 'center',
          alignItems: 'center',
          opacity,
          transform: `translate3d(0, ${ty.toFixed(1)}px, 0) scale(${scale.toFixed(4)}) rotate(${tilt.toFixed(2)}deg)`,
        }}
      >
        <div
          style={{
            position: 'relative',
            width: boxW,
            height: boxH,
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'center',
            alignItems: 'center',
            filter: C.shadowFilter,
          }}
        >
          <svg
            width={boxW}
            height={boxH}
            viewBox={`0 0 ${boxW} ${boxH}`}
            style={{ position: 'absolute', inset: 0 }}
          >
            <path d={tornPath} fill={C.cream} />
            {/* Subtle paper fibre crease highlight */}
            <path
              d={`M 18 ${Math.round(boxH * 0.22)} L ${boxW - 22} ${Math.round(boxH * 0.24)}`}
              stroke="rgba(255,255,255,0.32)"
              strokeWidth={1.5}
              fill="none"
            />
          </svg>
          <div
            style={{
              position: 'relative',
              zIndex: 2,
              padding: '10px 44px',
              textAlign: 'center',
              fontFamily: THAI_FONT_FAMILY,
              fontWeight: 700,
              fontSize,
              lineHeight: 1.48,
              color: C.plumDark,
              wordBreak: 'keep-all',
            }}
          >
            {lines.map((line, li) => (
              <div key={li} style={{ paddingTop: 2, paddingBottom: 2 }}>
                {renderLine(line)}
              </div>
            ))}
          </div>
        </div>
      </div>
    </AbsoluteFill>
  );
};
