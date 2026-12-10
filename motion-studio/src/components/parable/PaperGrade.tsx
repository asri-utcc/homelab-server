import React from 'react';
import { AbsoluteFill } from 'remotion';
import { FilmGrainVignette } from '../fx';

/**
 * The look-49 "finish": warm sepia wash + mottled paper fibres + soft top/bottom haze + grain + vignette.
 * Put it ABOVE all scene content and BELOW captions/watermark. It is what makes flat vector shapes
 * read as an aged printed poster — without it the style collapses into generic flat design.
 */
export const PaperGrade: React.FC<{ haze?: number; warmth?: number; vignette?: number }> = ({
  haze = 0.32,
  warmth = 0.16,
  vignette = 0.5,
}) => (
  <AbsoluteFill style={{ pointerEvents: 'none' }}>
    {/* warm sepia multiply */}
    <AbsoluteFill style={{ background: '#C9A06A', mixBlendMode: 'multiply', opacity: warmth }} />
    {/* mottled paper fibres (static) */}
    <svg width="100%" height="100%" style={{ position: 'absolute', inset: 0, mixBlendMode: 'multiply', opacity: 0.22 }}>
      <filter id="pp-paper">
        <feTurbulence type="fractalNoise" baseFrequency="0.0045 0.006" numOctaves={4} seed={7} />
        <feColorMatrix
          type="matrix"
          values="0 0 0 0 0.86  0 0 0 0 0.78  0 0 0 0 0.66  0 0 0 1.6 -0.35"
        />
      </filter>
      <rect width="100%" height="100%" filter="url(#pp-paper)" />
    </svg>
    {/* atmospheric haze: brighter at top (behind captions) and a dusty floor */}
    <AbsoluteFill
      style={{
        background: `linear-gradient(180deg, rgba(236,228,214,${haze}) 0%, rgba(236,228,214,${haze * 0.35}) 28%, rgba(236,228,214,0) 55%, rgba(214,196,168,${haze * 0.5}) 100%)`,
      }}
    />
    <FilmGrainVignette grain={0.075} vignette={vignette} vignetteColor="#3a2a1c" grainFrequency={0.9} />
  </AbsoluteFill>
);
