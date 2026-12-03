import React, { useEffect, useState } from 'react';
import { continueRender, delayRender, Easing, interpolate, spring, useCurrentFrame, useVideoConfig } from 'remotion';
import { THAI_FONT_FAMILY } from '../ThaiFontLoader';
import { fitThaiText } from './fitText';

/**
 * Papercut Craft kit — "cut-out paper sticker" look (white die-cut border, hard drop shadow,
 * dashed stitch line, warm paper grain). Inspired by the papercut style shown in the Heyjune Motion reel.
 * Original palette & shapes only (no characters/logos from the reference).
 * Everything is deterministic (frame-driven; no Math.random, no CSS transitions).
 */

export const PAPERCUT_PALETTE = {
  navy: '#262F66',
  navyDeep: '#1B2250',
  cream: '#F6E9CC',
  paper: '#FFFBEF',
  terracotta: '#C65A32',
  terracottaDeep: '#9E4122',
  olive: '#7C8A4B',
  oliveDeep: '#5C6A33',
  mustard: '#E0A93B',
  wood: '#9A6A42',
  ink: '#33201C',
  shadow: 'rgba(58, 32, 18, 0.38)',
} as const;

/**
 * Blocks the render until the local web font is really loaded, then re-renders once, so
 * canvas-based text fitting never measures with a fallback font (ThaiFontLoader loads fonts in an effect).
 */
function useFontReady(family = 'Noto Sans Thai'): boolean {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const handle = delayRender(`papercut: waiting for font ${family}`);
    let finished = false;
    let tries = 0;
    const finish = () => {
      if (finished) return;
      finished = true;
      setReady(true);
      continueRender(handle);
    };
    const tick = () => {
      if (finished) return;
      const ok = Array.from(document.fonts.values()).some(
        (f) => f.family.replace(/['"]/g, '') === family && f.status === 'loaded',
      );
      if (ok || tries++ > 100) finish();
      else setTimeout(tick, 30);
    };
    tick();
    return () => {
      finished = true;
    };
  }, [family]);
  return ready;
}

/* ------------------------------------------------------------------ */
/* PapercutSticker — wraps ANY child (img / svg / text) in a die-cut border */
/* ------------------------------------------------------------------ */
export interface PapercutStickerProps {
  children: React.ReactNode;
  /** White die-cut border thickness in px (default 10) */
  border?: number;
  borderColor?: string;
  /** Hard shadow offset [x, y] px (default [6, 10]) */
  shadow?: [number, number];
  shadowColor?: string;
  /** Static tilt in degrees (default 0) */
  rotate?: number;
  /** Pop-in start frame; omit for always visible */
  startFrame?: number;
  style?: React.CSSProperties;
}

export const PapercutSticker: React.FC<PapercutStickerProps> = ({
  children,
  border = 10,
  borderColor = PAPERCUT_PALETTE.paper,
  shadow = [6, 10],
  shadowColor = PAPERCUT_PALETTE.shadow,
  rotate = 0,
  startFrame,
  style,
}) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const b = border;
  // 8-direction zero-blur drop-shadows grow a solid outline around any alpha shape
  const ring = [
    [b, 0], [-b, 0], [0, b], [0, -b],
    [b * 0.72, b * 0.72], [-b * 0.72, b * 0.72], [b * 0.72, -b * 0.72], [-b * 0.72, -b * 0.72],
  ]
    .map(([x, y]) => `drop-shadow(${x.toFixed(1)}px ${y.toFixed(1)}px 0 ${borderColor})`)
    .join(' ');
  const hard = `drop-shadow(${shadow[0]}px ${shadow[1]}px 0 ${shadowColor})`;

  const pop =
    startFrame == null
      ? 1
      : spring({ frame: frame - startFrame, fps, config: { damping: 13, stiffness: 150, mass: 0.7 } });
  const scale = interpolate(pop, [0, 1], [0.6, 1], { extrapolateLeft: 'clamp' });
  const op = startFrame == null ? 1 : interpolate(frame - startFrame, [0, 4], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });

  return (
    <div
      style={{
        display: 'inline-block',
        filter: `${ring} ${hard}`,
        rotate: `${rotate + (1 - pop) * -6}deg`,
        scale,
        opacity: op,
        ...style,
      }}
    >
      {children}
    </div>
  );
};

/* ------------------------------------------------------------------ */
/* PapercutCard — navy/terracotta card with stitched border + grain      */
/* ------------------------------------------------------------------ */
export interface PapercutCardProps {
  /** Thai/EN text. Auto-fitted to the card when `autoFit` is true */
  text?: string;
  children?: React.ReactNode;
  width?: number;
  /** Min height; card grows with its text */
  minHeight?: number;
  fill?: string;
  textColor?: string;
  stitchColor?: string;
  rotate?: number;
  startFrame?: number;
  /** Fit font size to the card (uses Thai word wrapping). Default true */
  autoFit?: boolean;
  maxLines?: number;
  maxFontSize?: number;
  minFontSize?: number;
  fontFamily?: string;
  style?: React.CSSProperties;
}

export const PapercutCard: React.FC<PapercutCardProps> = ({
  text,
  children,
  width = 860,
  minHeight = 200,
  fill = PAPERCUT_PALETTE.navy,
  textColor = PAPERCUT_PALETTE.paper,
  stitchColor = 'rgba(255,251,239,0.8)',
  rotate = -1.2,
  startFrame,
  autoFit = true,
  maxLines = 2,
  maxFontSize = 84,
  minFontSize = 40,
  fontFamily = THAI_FONT_FAMILY,
  style,
}) => {
  const padX = 44;
  useFontReady();
  const fit =
    text && autoFit
      ? fitThaiText({ text, maxWidth: width - padX * 2, maxLines, fontFamily, fontWeight: 700, minSize: minFontSize, maxSize: maxFontSize })
      : null;

  return (
    <PapercutSticker rotate={rotate} startFrame={startFrame} border={11} style={style}>
      <div
        style={{
          position: 'relative',
          width,
          minHeight,
          boxSizing: 'border-box',
          background: fill,
          borderRadius: 22,
          padding: `30px ${padX}px`,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          textAlign: 'center',
        }}
      >
        {/* dashed stitch line */}
        <div
          style={{
            position: 'absolute',
            inset: 12,
            borderRadius: 14,
            border: `3.5px dashed ${stitchColor}`,
            pointerEvents: 'none',
          }}
        />
        {/* soft paper grain (static fractal noise, same every frame) */}
        <svg
          width="100%"
          height="100%"
          style={{ position: 'absolute', inset: 0, borderRadius: 22, mixBlendMode: 'multiply', opacity: 0.16, pointerEvents: 'none' }}
        >
          <filter id="pc-grain">
            <feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" seed="7" />
            <feColorMatrix type="saturate" values="0" />
          </filter>
          <rect width="100%" height="100%" filter="url(#pc-grain)" />
        </svg>
        <div
          style={{
            position: 'relative',
            fontFamily,
            fontWeight: 700,
            color: textColor,
            fontSize: fit?.fontSize,
            lineHeight: 1.42,
            paddingTop: 8,
            paddingBottom: 8,
          }}
        >
          {fit ? fit.lines.map((l, i) => <div key={i}>{l}</div>) : children ?? text}
        </div>
      </div>
    </PapercutSticker>
  );
};

/* ------------------------------------------------------------------ */
/* PapercutBackdrop — layered paper hills with hard offset shadows       */
/* ------------------------------------------------------------------ */
export interface PapercutBackdropProps {
  /** Wall colour (default cream) */
  wall?: string;
  /** Layer colours back→front */
  layers?: string[];
  /** Slow parallax drift in px over the composition (default 40) */
  drift?: number;
}

export const PapercutBackdrop: React.FC<PapercutBackdropProps> = ({
  wall = PAPERCUT_PALETTE.cream,
  layers = [PAPERCUT_PALETTE.olive, PAPERCUT_PALETTE.terracotta, PAPERCUT_PALETTE.terracottaDeep],
  drift = 40,
}) => {
  const frame = useCurrentFrame();
  const { width, height, durationInFrames } = useVideoConfig();
  const t = Easing.inOut(Easing.sin)(interpolate(frame, [0, durationInFrames], [0, 1], { extrapolateRight: 'clamp' }));
  const baseY = height * 0.62;

  return (
    <div style={{ position: 'absolute', inset: 0, background: wall, overflow: 'hidden' }}>
      <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} style={{ position: 'absolute', inset: 0 }}>
        <defs>
          <filter id="pc-hard" x="-5%" y="-5%" width="110%" height="120%">
            <feDropShadow dx="0" dy="-10" stdDeviation="0" floodColor={PAPERCUT_PALETTE.shadow} />
          </filter>
        </defs>
        {layers.map((c, i) => {
          const depth = (i + 1) / layers.length; // front layers move more
          const dx = (t - 0.5) * drift * depth;
          const y = baseY + i * (height * 0.09);
          const amp = 46 - i * 10;
          const d = `M ${-80 + dx} ${height + 40} L ${-80 + dx} ${y} Q ${width * 0.25 + dx} ${y - amp} ${width * 0.5 + dx} ${y} T ${width + 80 + dx} ${y} L ${width + 80 + dx} ${height + 40} Z`;
          return <path key={i} d={d} fill={c} filter="url(#pc-hard)" />;
        })}
      </svg>
    </div>
  );
};
