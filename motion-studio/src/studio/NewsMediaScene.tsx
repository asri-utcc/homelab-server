import React, { useState } from 'react';
import { Img, OffthreadVideo, Sequence, interpolate, spring, staticFile, useVideoConfig } from 'remotion';
import { THAI_FONT_FAMILY } from '../components/ThaiFontLoader';
import type { ResolvedStyleTokens, StudioScene } from './types';

/**
 * TV News Broadcast layout for scenes carrying real news media (5s video clip + news photo).
 * - Video scenes play the 5s highlight clip from t=0 of the scene via <Sequence from={scene.startFrame}>,
 *   then smoothly crossfade into the poster/still photo with gentle Ken-Burns pan/zoom for the rest of the narration.
 * - Distinct crimson (#E11D48) vs royal-blue (#2563EB) broadcast chrome for domestic vs international news.
 * - Content ends comfortably above SubtitleBar (bottom: 320, y ~1460..1600) with Thai vowel-safe line-height.
 */

const MEDIA_TOP = 228;
const MEDIA_H = 700; // 1080 x 700 — taller panel so the photo fills more of the 9:16 frame

function resolveSrc(src: string): string {
  return src.startsWith('http://') || src.startsWith('https://') || src.startsWith('/') ? src : staticFile(src);
}

function renderHighlightedTitle(
  title: string,
  highlight?: string | string[],
  accentColor = '#FACC15',
): React.ReactNode {
  const raw = Array.isArray(highlight) ? highlight.find((h) => h && title.includes(h)) || highlight[0] : highlight;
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

export const NewsMediaScene: React.FC<{
  scene: StudioScene;
  sceneIndex: number;
  totalScenes: number;
  tokens: ResolvedStyleTokens;
  localFrame: number;
  durationFrames: number;
}> = ({ scene, sceneIndex, totalScenes, tokens, localFrame, durationFrames }) => {
  const { fps } = useVideoConfig();
  const [videoFailed, setVideoFailed] = useState(false);
  const [imgFailed, setImgFailed] = useState(false);

  const media = scene.media!;
  const palette = tokens.palette;
  const label = media.label || 'ข่าวเด่น';
  const isWorld = label.includes('ต่างประเทศ') || (scene.badge || '').includes('ต่างประเทศ');
  const regionColor = isWorld ? '#2563EB' : '#E11D48';
  const regionGlow = isWorld ? 'rgba(37, 99, 235, 0.22)' : 'rgba(225, 29, 72, 0.22)';

  const enter = spring({ frame: localFrame, fps, config: { damping: 18, stiffness: 130 } });
  const textEnter = spring({ frame: Math.max(0, localFrame - 5), fps, config: { damping: 20, stiffness: 115 } });

  const panDir = sceneIndex % 2 === 0 ? 1 : -1;
  const kenBurns = interpolate(localFrame, [0, Math.max(1, durationFrames)], [1.03, 1.13], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });
  const panX = interpolate(localFrame, [0, Math.max(1, durationFrames)], [-16 * panDir, 16 * panDir], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

  const clipSec = media.durationSec || 5;
  const clipFrames = Math.max(30, Math.round(clipSec * fps));
  const src = resolveSrc(media.src);
  const posterSrc = media.poster ? resolveSrc(media.poster) : '';

  const hasVideo = media.type === 'video' && !videoFailed;
  const canHoldPoster = Boolean(posterSrc) && !imgFailed;
  // Smooth 14-frame crossfade from 5s video clip to still poster frame if scene is longer than clipFrames
  const fadeStart = Math.max(15, clipFrames - 14);
  const videoOpacity =
    hasVideo && canHoldPoster && durationFrames > clipFrames + 6
      ? interpolate(localFrame, [fadeStart, clipFrames], [1, 0], {
          extrapolateLeft: 'clamp',
          extrapolateRight: 'clamp',
        })
      : 1;
  const showLiveVideoBadge = hasVideo && videoOpacity > 0.25;

  const facts = (scene.bullets || []).filter((b) => typeof b === 'string' && b.trim()).slice(0, 3);
  const titleLen = (scene.title || '').length;
  const titleSize = titleLen > 34 ? 54 : titleLen > 24 ? 60 : 66;
  const subBadge =
    scene.badge && scene.badge !== label ? scene.badge : `ซีนข่าว ${String(sceneIndex + 1).padStart(2, '0')}`;

  return (
    <div
      style={{
        position: 'absolute',
        inset: 0,
        background: `radial-gradient(circle at 50% 18%, ${regionGlow} 0%, transparent 58%), linear-gradient(180deg, #0B101B 0%, ${palette.bg || '#111622'} 55%, #090D16 100%)`,
        fontFamily: THAI_FONT_FAMILY,
        overflow: 'hidden',
      }}
    >
      {/* Top broadcast header bar (right clearance leaves room for CornerWatermark at top:130, right:48) */}
      <div
        style={{
          position: 'absolute',
          top: 118,
          left: 40,
          right: 320,
          maxWidth: 720,
          height: 86,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'flex-start',
          overflow: 'hidden',
          opacity: enter,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0, maxWidth: '100%' }}>
          <div
            style={{
              flexShrink: 0,
              whiteSpace: 'nowrap',
              background: regionColor,
              color: '#FFFFFF',
              fontWeight: 800,
              fontSize: 28,
              lineHeight: 1.35,
              padding: '6px 16px',
              borderRadius: 10,
              boxShadow: '0 8px 24px rgba(0,0,0,0.35)',
            }}
          >
            {label}
          </div>
          <div
            style={{
              minWidth: 0,
              flexShrink: 1,
              whiteSpace: 'nowrap',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              color: '#E2E8F0',
              fontWeight: 700,
              fontSize: 24,
              lineHeight: 1.35,
              background: 'rgba(15, 23, 42, 0.78)',
              border: '1px solid rgba(148, 163, 184, 0.25)',
              padding: '6px 14px',
              borderRadius: 10,
            }}
          >
            {subBadge}
          </div>
          {showLiveVideoBadge && (
            <div
              style={{
                flexShrink: 0,
                whiteSpace: 'nowrap',
                display: 'flex',
                alignItems: 'center',
                gap: 7,
                color: '#FFFFFF',
                fontWeight: 700,
                fontSize: 22,
                background: 'rgba(15, 23, 42, 0.78)',
                padding: '5px 12px',
                borderRadius: 8,
              }}
            >
              <span
                style={{
                  width: 10,
                  height: 10,
                  borderRadius: 5,
                  background: '#EF4444',
                  opacity: Math.floor(localFrame / 12) % 2 === 0 ? 1 : 0.3,
                }}
              />
              คลิปข่าว
            </div>
          )}
          <div
            style={{
              flexShrink: 0,
              whiteSpace: 'nowrap',
              color: '#94A3B8',
              fontSize: 22,
              fontWeight: 700,
              marginLeft: 2,
            }}
          >
            {String(sceneIndex + 1).padStart(2, '0')}/{String(totalScenes).padStart(2, '0')}
          </div>
        </div>
      </div>

      {/* 16:9 News Media Panel */}
      <div
        style={{
          position: 'absolute',
          top: MEDIA_TOP,
          left: 0,
          width: 1080,
          height: MEDIA_H,
          overflow: 'hidden',
          background: '#050811',
          opacity: interpolate(enter, [0, 1], [0, 1]),
          transform: `translateY(${interpolate(enter, [0, 1], [32, 0]).toFixed(2)}px)`,
          boxShadow: '0 24px 60px rgba(0,0,0,0.55)',
        }}
      >
        {/* Still image / poster layer (always mounted underneath when available for zero-flash crossfade) */}
        {(media.type === 'image' || canHoldPoster || videoFailed) && !imgFailed && (
          <Img
            src={media.type === 'video' && posterSrc ? posterSrc : src}
            onError={() => setImgFailed(true)}
            style={{
              position: 'absolute',
              inset: 0,
              width: '100%',
              height: '100%',
              objectFit: 'cover',
              transform: `scale(${kenBurns.toFixed(4)}) translateX(${panX.toFixed(2)}px)`,
            }}
          />
        )}

        {/* 5-second News Video Layer anchored to scene.startFrame */}
        {hasVideo && videoOpacity > 0.01 && (
          <div style={{ position: 'absolute', inset: 0, opacity: videoOpacity }}>
            <Sequence
              from={scene.startFrame}
              durationInFrames={canHoldPoster ? clipFrames + 2 : durationFrames}
              layout="none"
            >
              <OffthreadVideo
                src={src}
                muted
                onError={() => setVideoFailed(true)}
                style={{ width: '100%', height: '100%', objectFit: 'cover' }}
              />
            </Sequence>
          </div>
        )}

        {/* Bottom gradient vignette for source credit readability */}
        <div
          style={{
            position: 'absolute',
            left: 0,
            right: 0,
            bottom: 0,
            height: 120,
            background: 'linear-gradient(180deg, transparent 0%, rgba(5, 8, 17, 0.72) 100%)',
          }}
        />
        {media.credit && (
          <div
            style={{
              position: 'absolute',
              right: 20,
              bottom: 14,
              padding: '6px 14px',
              borderRadius: 8,
              background: 'rgba(15, 23, 42, 0.82)',
              border: '1px solid rgba(255,255,255,0.12)',
              color: '#F1F5F9',
              fontSize: 22,
              lineHeight: 1.35,
              maxWidth: 780,
              whiteSpace: 'nowrap',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
            }}
          >
            {media.credit}
          </div>
        )}
      </div>

      {/* Broadcast Accent Bar */}
      <div
        style={{
          position: 'absolute',
          top: MEDIA_TOP + MEDIA_H,
          left: 0,
          height: 8,
          width: `${(enter * 100).toFixed(1)}%`,
          background: `linear-gradient(90deg, ${regionColor} 0%, #FACC15 100%)`,
        }}
      />

      {/* News Lower-Third Headline + Key Facts (fills the space between the photo and the subtitle bar) */}
      <div
        style={{
          position: 'absolute',
          top: MEDIA_TOP + MEDIA_H + 28,
          left: 46,
          right: 46,
          bottom: 470,
          display: 'flex',
          flexDirection: 'column',
          gap: 14,
          opacity: textEnter,
          transform: `translateY(${interpolate(textEnter, [0, 1], [24, 0]).toFixed(2)}px)`,
        }}
      >
        <div
          style={{
            color: '#FFFFFF',
            fontSize: titleSize,
            fontWeight: 800,
            lineHeight: 1.36,
            paddingTop: 4,
            textShadow: '0 4px 16px rgba(0,0,0,0.45)',
          }}
        >
          {renderHighlightedTitle(scene.title, scene.highlight, '#FACC15')}
        </div>

        {scene.subtitle && (
          <div style={{ color: '#CBD5E1', fontSize: 34, fontWeight: 600, lineHeight: 1.4 }}>{scene.subtitle}</div>
        )}

        {facts.length > 0 && (
          <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 12, marginTop: 6, minHeight: 0 }}>
            {facts.map((f, i) => {
              const delayFrames = 12 + i * Math.max(10, Math.min(28, Math.round(durationFrames * 0.14)));
              const fe = spring({
                frame: Math.max(0, localFrame - delayFrames),
                fps,
                config: { damping: 20, stiffness: 130 },
              });
              // Narration is split evenly across the facts: the active card lights up and fills its progress bar.
              const seg = Math.max(1, durationFrames / facts.length);
              const active = Math.min(facts.length - 1, Math.floor(localFrame / seg));
              const isActive = i === active;
              const fill = isActive ? interpolate(localFrame - i * seg, [0, seg], [0, 100], { extrapolateRight: 'clamp' }) : i < active ? 100 : 0;
              return (
                <div
                  key={i}
                  style={{
                    flex: 1,
                    position: 'relative',
                    overflow: 'hidden',
                    display: 'flex',
                    alignItems: 'center',
                    gap: 18,
                    background: isActive ? 'rgba(30, 41, 59, 0.92)' : 'rgba(15, 23, 42, 0.7)',
                    border: `2px solid ${isActive ? regionColor : 'rgba(148, 163, 184, 0.18)'}`,
                    borderRadius: 16,
                    padding: '0 22px',
                    color: isActive ? '#FFFFFF' : '#CBD5E1',
                    fontSize: 33,
                    fontWeight: 700,
                    lineHeight: 1.38,
                    opacity: fe,
                    transform: `translateX(${interpolate(fe, [0, 1], [-30, 0]).toFixed(2)}px) scale(${isActive ? 1.015 : 1})`,
                    boxShadow: isActive ? `0 10px 30px ${regionGlow}` : 'none',
                  }}
                >
                  <div
                    style={{
                      flex: '0 0 auto',
                      width: 52,
                      height: 52,
                      borderRadius: 26,
                      background: isActive ? regionColor : 'rgba(100, 116, 139, 0.4)',
                      color: '#FFFFFF',
                      fontSize: 30,
                      fontWeight: 800,
                      lineHeight: '52px',
                      textAlign: 'center',
                    }}
                  >
                    {i + 1}
                  </div>
                  <span style={{ flex: 1 }}>{f}</span>
                  <div
                    style={{
                      position: 'absolute',
                      left: 0,
                      bottom: 0,
                      height: 5,
                      width: `${fill.toFixed(1)}%`,
                      background: `linear-gradient(90deg, ${regionColor}, #FACC15)`,
                    }}
                  />
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
