import React, { useState } from 'react';
import { Easing, Img, interpolate, random, spring, staticFile, useVideoConfig } from 'remotion';
import { THAI_FONT_FAMILY } from '../components/ThaiFontLoader';
import { hexToRgba, type ResolvedStyleTokens, type StudioScene } from './types';

/**
 * Editorial 9:16 Scene Renderer for Google Flow AI Illustrations (`scene.flowImage`).
 * Alternates between:
 *  - 'bleed': Full-bleed vertical Ken-Burns cinema frame with top/bottom gradient scrims
 *  - 'card' : Framed portrait showcase card over an atmospheric blurred echo backdrop
 *
 * Strictly obeys 9:16 safe zones (top >= 152px, content ends above y=1448 so SubtitleBar
 * at bottom=320 / y~1460..1600 is 100% unobstructed) and Thai vowel-safe line-height (>= 1.42).
 * Automatically falls back to the standard Motion Studio layout if the image fails to load.
 */

function resolveFlowSrc(src: string): string {
  return src.startsWith('http://') || src.startsWith('https://') || src.startsWith('/')
    ? src
    : staticFile(src);
}

function renderHighlightedHeadline(
  title: string,
  highlight?: string | string[],
  accentColor = '#FACC15',
): React.ReactNode {
  const raw = Array.isArray(highlight)
    ? highlight.find((h) => h && title.includes(h)) || highlight[0]
    : highlight;
  const hl = (raw || '').trim();
  if (!hl || !title.includes(hl)) return title;
  const idx = title.indexOf(hl);
  return (
    <>
      {title.slice(0, idx)}
      <span style={{ color: accentColor }}>{hl}</span>
      {title.slice(idx + hl.length)}
    </>
  );
}

export const FlowImageScene: React.FC<{
  scene: StudioScene;
  sceneIndex: number;
  totalScenes: number;
  tokens: ResolvedStyleTokens;
  localFrame: number;
  durationFrames: number;
  fallback: React.ReactNode;
}> = ({ scene, sceneIndex, totalScenes, tokens, localFrame, durationFrames, fallback }) => {
  const { fps } = useVideoConfig();
  const [imgFailed, setImgFailed] = useState(false);

  const flow = scene.flowImage;
  if (!flow?.src || imgFailed) {
    return <>{fallback}</>;
  }

  const src = resolveFlowSrc(flow.src);
  const { palette } = tokens;
  const accent = palette.accent || '#38BDF8';
  const hiColor = tokens.isLight ? '#FACC15' : palette.accent || '#FACC15';

  const enter = spring({
    frame: localFrame,
    fps,
    config: { damping: 18, stiffness: 125 },
  });
  const textEnter = spring({
    frame: Math.max(0, localFrame - 4),
    fps,
    config: { damping: 20, stiffness: 115 },
  });
  const cardEnter = spring({
    frame: Math.max(0, localFrame - 8),
    fps,
    config: { damping: 19, stiffness: 118 },
  });

  const dur = Math.max(1, durationFrames);
  const progress = Math.min(1, Math.max(0, localFrame / dur));
  const eased = Easing.inOut(Easing.cubic)(progress);
  const camKind = sceneIndex % 6;
  let kenBurns = 1.05;
  let panX = 0;
  let panY = 0;
  let tiltDeg = 0;
  if (camKind === 0) {
    // Dynamic perceptual push-in
    kenBurns = 1.04 * Math.pow(1.19 / 1.04, eased);
    panY = interpolate(eased, [0, 1], [14, -18]);
  } else if (camKind === 1) {
    // Dramatic pull-out reveal
    kenBurns = 1.2 * Math.pow(1.04 / 1.2, eased);
    panX = interpolate(eased, [0, 1], [-18, 18]);
  } else if (camKind === 2) {
    // Sweeping pan left + gentle zoom
    kenBurns = interpolate(eased, [0, 1], [1.1, 1.17]);
    panX = interpolate(eased, [0, 1], [42, -42]);
    panY = interpolate(eased, [0, 1], [10, -10]);
  } else if (camKind === 3) {
    // Sweeping pan right + subtle roll
    kenBurns = interpolate(eased, [0, 1], [1.14, 1.08]);
    panX = interpolate(eased, [0, 1], [-42, 42]);
    tiltDeg = interpolate(eased, [0, 1], [-0.9, 0.9]);
  } else if (camKind === 4) {
    // Diagonal rise-in
    kenBurns = interpolate(eased, [0, 1], [1.06, 1.18]);
    panX = interpolate(eased, [0, 1], [-26, 26]);
    panY = interpolate(eased, [0, 1], [28, -28]);
  } else {
    // Micro-tilt drift-out
    kenBurns = interpolate(eased, [0, 1], [1.18, 1.07]);
    panX = interpolate(eased, [0, 1], [24, -24]);
    panY = interpolate(eased, [0, 1], [-16, 20]);
    tiltDeg = interpolate(eased, [0, 1], [0.85, -0.85]);
  }
  const imgTransform = `scale(${kenBurns.toFixed(4)}) translate3d(${panX.toFixed(2)}px, ${panY.toFixed(2)}px, 0) rotate(${tiltDeg.toFixed(2)}deg)`;
  const sheenX = interpolate(progress, [0, 1], [-40, 140]);
  const statChip = scene.stat
    ? `${scene.stat.prefix ?? ''}${scene.stat.value}${scene.stat.suffix ?? ''}${scene.stat.unit ? ` ${scene.stat.unit}` : ''}`.trim()
    : '';
  const motes = Array.from({ length: 14 }, (_, i) => {
    const mx = random(`fl-x-${sceneIndex}-${i}`) * 1080;
    const baseY = 360 + random(`fl-y-${sceneIndex}-${i}`) * 1080;
    const my = baseY - progress * (60 + random(`fl-s-${sceneIndex}-${i}`) * 90);
    const r = 2.5 + random(`fl-r-${sceneIndex}-${i}`) * 5.5;
    const op = (0.18 + random(`fl-o-${sceneIndex}-${i}`) * 0.34) * Math.sin(progress * Math.PI);
    return { x: mx, y: my, r, op };
  });

  const layoutMode: 'bleed' | 'card' =
    flow.layout === 'bleed' || flow.layout === 'card'
      ? flow.layout
      : sceneIndex % 2 === 0
        ? 'bleed'
        : 'card';

  const badgeText = (scene.badge || '').trim() || `SCENE ${String(sceneIndex + 1).padStart(2, '0')}`;
  const titleText = (scene.title || '').trim();
  const titleLen = titleText.length;
  const titleSize = titleLen > 38 ? 44 : titleLen > 26 ? 50 : 56;

  const bullets = (scene.bullets || []).filter((b) => typeof b === 'string' && b.trim()).slice(0, 2);
  const summaryLine = (scene.subtitle || bullets[0] || flow.caption || '').trim();

  if (layoutMode === 'bleed') {
    return (
      <div
        style={{
          position: 'absolute',
          inset: 0,
          backgroundColor: '#070B16',
          fontFamily: THAI_FONT_FAMILY,
          overflow: 'hidden',
        }}
      >
        {/* Full-bleed 9:16 Google Flow artwork with dynamic camera choreography */}
        <Img
          src={src}
          onError={() => setImgFailed(true)}
          style={{
            position: 'absolute',
            inset: 0,
            width: '100%',
            height: '100%',
            objectFit: 'cover',
            transform: imgTransform,
          }}
        />

        {/* Subtle drifting ambient light motes */}
        <svg
          width={1080}
          height={1920}
          style={{ position: 'absolute', inset: 0, pointerEvents: 'none', mixBlendMode: 'screen' }}
        >
          {motes.map((m, i) => (
            <circle key={i} cx={m.x} cy={m.y} r={m.r} fill={hiColor} opacity={Math.max(0, m.op)} />
          ))}
        </svg>

        {/* Top & Bottom Cinematic Contrast Scrims (center y=480..1240 left clear) */}
        <div
          style={{
            position: 'absolute',
            inset: 0,
            pointerEvents: 'none',
            background:
              'linear-gradient(180deg, rgba(6, 10, 22, 0.86) 0%, rgba(6, 10, 22, 0.56) 22%, rgba(6, 10, 22, 0.06) 38%, rgba(6, 10, 22, 0.08) 62%, rgba(6, 10, 22, 0.72) 78%, rgba(6, 10, 22, 0.92) 100%)',
          }}
        />

        {/* Top Safe Zone Header (top: 154px >= 150px) */}
        <div
          style={{
            position: 'absolute',
            top: 154,
            left: 52,
            right: 52,
            display: 'flex',
            flexDirection: 'column',
            gap: 16,
            opacity: textEnter,
            transform: `translate3d(0, ${interpolate(textEnter, [0, 1], [22, 0]).toFixed(1)}px, 0)`,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <div
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 10,
                padding: '7px 20px',
                borderRadius: 999,
                backgroundColor: 'rgba(10, 15, 30, 0.76)',
                border: `1.5px solid ${hexToRgba(accent, 0.65)}`,
                boxShadow: '0 8px 24px rgba(0, 0, 0, 0.35)',
              }}
            >
              <span
                style={{
                  width: 10,
                  height: 10,
                  borderRadius: '50%',
                  backgroundColor: hiColor,
                  boxShadow: `0 0 12px ${hiColor}`,
                }}
              />
              <span
                style={{
                  color: '#F8FAFC',
                  fontSize: 24,
                  fontWeight: 700,
                  lineHeight: 1.38,
                  letterSpacing: '0.03em',
                }}
              >
                {badgeText}
              </span>
            </div>

            <div
              style={{
                padding: '6px 16px',
                borderRadius: 999,
                backgroundColor: 'rgba(10, 15, 30, 0.66)',
                color: '#CBD5E1',
                fontSize: 23,
                fontWeight: 700,
                lineHeight: 1.35,
              }}
            >
              {String(sceneIndex + 1).padStart(2, '0')} / {String(totalScenes).padStart(2, '0')}
            </div>
          </div>

          {titleText && (
            <div
              style={{
                color: '#FFFFFF',
                fontSize: titleSize,
                fontWeight: 800,
                lineHeight: 1.42,
                paddingTop: 6,
                paddingBottom: 6,
                textShadow: '0 6px 24px rgba(0, 0, 0, 0.78), 0 2px 6px rgba(0, 0, 0, 0.85)',
                wordBreak: 'keep-all',
              }}
            >
              {renderHighlightedHeadline(titleText, scene.highlight, hiColor)}
            </div>
          )}

          {/* Animated scene beat progress bar */}
          <div style={{ width: '100%', height: 4, borderRadius: 99, backgroundColor: 'rgba(255,255,255,0.16)', overflow: 'hidden' }}>
            <div
              style={{
                width: `${(progress * 100).toFixed(1)}%`,
                height: '100%',
                borderRadius: 99,
                background: `linear-gradient(90deg, ${accent}, ${hiColor})`,
              }}
            />
          </div>

          {statChip && (
            <div
              style={{
                alignSelf: 'flex-start',
                padding: '8px 22px',
                borderRadius: 16,
                backgroundColor: 'rgba(10, 15, 30, 0.82)',
                border: `2px solid ${hiColor}`,
                color: hiColor,
                fontSize: 40,
                fontWeight: 800,
                lineHeight: 1.3,
                boxShadow: '0 10px 26px rgba(0,0,0,0.45)',
              }}
            >
              {statChip}
            </div>
          )}
        </div>

        {/* Lower Key-Fact Glass Card (strictly above SubtitleBar bottom=320 -> bottom=472) */}
        {summaryLine && (
          <div
            style={{
              position: 'absolute',
              left: 52,
              right: 52,
              bottom: 472,
              padding: '16px 24px',
              borderRadius: 22,
              backgroundColor: 'rgba(10, 15, 30, 0.80)',
              backdropFilter: 'blur(14px)',
              WebkitBackdropFilter: 'blur(14px)',
              border: `1.5px solid ${hexToRgba(accent, 0.45)}`,
              borderLeft: `7px solid ${hiColor}`,
              boxShadow: '0 16px 40px rgba(0, 0, 0, 0.48)',
              opacity: cardEnter,
              transform: `translate3d(0, ${interpolate(cardEnter, [0, 1], [24, 0]).toFixed(1)}px, 0)`,
            }}
          >
            <div
              style={{
                color: '#F1F5F9',
                fontSize: summaryLine.length > 52 ? 27 : 31,
                fontWeight: 700,
                lineHeight: 1.44,
                paddingTop: 4,
                paddingBottom: 4,
                display: '-webkit-box',
                WebkitLineClamp: 2,
                WebkitBoxOrient: 'vertical',
                overflow: 'hidden',
              }}
            >
              {summaryLine}
            </div>
          </div>
        )}
      </div>
    );
  }

  // Layout 'card': Blurred atmospheric echo backdrop + crisp editorial portrait card
  return (
    <div
      style={{
        position: 'absolute',
        inset: 0,
        backgroundColor: '#080D1A',
        fontFamily: THAI_FONT_FAMILY,
        overflow: 'hidden',
      }}
    >
      {/* Blurred atmospheric backdrop */}
      <Img
        src={src}
        onError={() => setImgFailed(true)}
        style={{
          position: 'absolute',
          inset: -40,
          width: 'calc(100% + 80px)',
          height: 'calc(100% + 80px)',
          objectFit: 'cover',
          filter: 'blur(30px) brightness(0.38) saturate(1.25)',
          transform: 'scale(1.08)',
        }}
      />
      <div
        style={{
          position: 'absolute',
          inset: 0,
          background: `radial-gradient(circle at 50% 35%, ${hexToRgba(accent, 0.18)} 0%, rgba(7, 11, 22, 0.72) 78%)`,
          pointerEvents: 'none',
        }}
      />

      {/* Top Safe Zone Editorial Header (top: 152px..396px) */}
      <div
        style={{
          position: 'absolute',
          top: 152,
          left: 54,
          right: 54,
          display: 'flex',
          flexDirection: 'column',
          gap: 12,
          opacity: textEnter,
          transform: `translate3d(0, ${interpolate(textEnter, [0, 1], [18, 0]).toFixed(1)}px, 0)`,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 10,
              padding: '6px 18px',
              borderRadius: 999,
              backgroundColor: 'rgba(15, 23, 42, 0.82)',
              border: `1.5px solid ${hexToRgba(accent, 0.6)}`,
            }}
          >
            <span
              style={{
                width: 9,
                height: 9,
                borderRadius: '50%',
                backgroundColor: hiColor,
              }}
            />
            <span style={{ color: '#F8FAFC', fontSize: 23, fontWeight: 700, lineHeight: 1.35 }}>
              {badgeText}
            </span>
          </div>
          <span style={{ color: '#94A3B8', fontSize: 23, fontWeight: 700 }}>
            {String(sceneIndex + 1).padStart(2, '0')} / {String(totalScenes).padStart(2, '0')}
          </span>
        </div>

        {titleText && (
          <div
            style={{
              color: '#FFFFFF',
              fontSize: titleLen > 36 ? 42 : 48,
              fontWeight: 800,
              lineHeight: 1.42,
              paddingTop: 4,
              paddingBottom: 4,
              display: '-webkit-box',
              WebkitLineClamp: 2,
              WebkitBoxOrient: 'vertical',
              overflow: 'hidden',
              textShadow: '0 4px 18px rgba(0, 0, 0, 0.65)',
            }}
          >
            {renderHighlightedHeadline(titleText, scene.highlight, hiColor)}
          </div>
        )}
      </div>

      {/* Framed Portrait Hero Window (y = 412..1444, strictly above SubtitleBar bottom=320) */}
      <div
        style={{
          position: 'absolute',
          top: 412,
          left: 56,
          right: 56,
          bottom: 476,
          borderRadius: 32,
          overflow: 'hidden',
          border: `2px solid ${hexToRgba(accent, 0.58)}`,
          boxShadow: '0 26px 68px rgba(0, 0, 0, 0.62)',
          backgroundColor: '#0B1120',
          opacity: enter,
          transform: `scale(${interpolate(enter, [0, 1], [0.94, 1]).toFixed(4)})`,
        }}
      >
        <Img
          src={src}
          onError={() => setImgFailed(true)}
          style={{
            position: 'absolute',
            inset: 0,
            width: '100%',
            height: '100%',
            objectFit: 'cover',
            transform: imgTransform,
          }}
        />
        {/* Subtle animated light sheen sweeping across portrait frame */}
        <div
          style={{
            position: 'absolute',
            inset: 0,
            pointerEvents: 'none',
            background: `linear-gradient(115deg, transparent ${sheenX - 18}%, rgba(255,255,255,0.14) ${sheenX}%, transparent ${sheenX + 18}%)`,
          }}
        />

        {summaryLine && (
          <>
            <div
              style={{
                position: 'absolute',
                left: 0,
                right: 0,
                bottom: 0,
                height: 210,
                background:
                  'linear-gradient(180deg, transparent 0%, rgba(6, 10, 22, 0.82) 55%, rgba(6, 10, 22, 0.94) 100%)',
                pointerEvents: 'none',
              }}
            />
            <div
              style={{
                position: 'absolute',
                left: 24,
                right: 24,
                bottom: 22,
                display: 'flex',
                alignItems: 'center',
                gap: 14,
                opacity: cardEnter,
                transform: `translate3d(0, ${interpolate(cardEnter, [0, 1], [16, 0]).toFixed(1)}px, 0)`,
              }}
            >
              <div
                style={{
                  width: 6,
                  alignSelf: 'stretch',
                  borderRadius: 99,
                  backgroundColor: hiColor,
                  flexShrink: 0,
                }}
              />
              <div
                style={{
                  color: '#F8FAFC',
                  fontSize: summaryLine.length > 50 ? 26 : 29,
                  fontWeight: 700,
                  lineHeight: 1.42,
                  paddingTop: 3,
                  paddingBottom: 3,
                  display: '-webkit-box',
                  WebkitLineClamp: 2,
                  WebkitBoxOrient: 'vertical',
                  overflow: 'hidden',
                }}
              >
                {summaryLine}
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
};
