import React from 'react';
import { AbsoluteFill, interpolate, useCurrentFrame, useVideoConfig } from 'remotion';
import { THAI_HAND_FAMILY, ThaiFontLoader } from '../../components/ThaiFontLoader';
import { fitThaiText } from '../../components/fx';
import { CARD, InkCaption, InkDefs, LA, wobblyLine, type InkCue } from '../../components/lineart';
import {
  OpeningCreditArt,
  Scene1Imagine,
  Scene2Present,
  Scene3Blackout,
  Scene4Impact,
  Scene5Classic,
  Scene6Family,
  Scene7Balance,
  Scene8Closing,
} from './InkObjects';
import rawScript from './script.json';

export interface NoNetScene {
  id: string;
  badge?: string;
  title: string;
  startFrame: number;
  endFrame: number;
  speechStartSec?: number;
  speechDurSec?: number;
  cues?: InkCue[];
}

export interface NoInternetFutureProps {
  fps: number;
  totalFrames: number;
  scenes: NoNetScene[];
  cues: InkCue[];
}

function buildDefaultProps(): NoInternetFutureProps {
  const fps = 30;
  let cursor = Math.round(2.6 * fps);
  const scenes: NoNetScene[] = [];
  const allCues: InkCue[] = [];
  const rawScenes = rawScript.scenes as Array<{
    id: string;
    title: string;
    narration: string;
    subtitles: Array<{ text: string; highlight?: string }>;
  }>;

  rawScenes.forEach((sc, idx) => {
    const speechDur = Math.round((sc.narration.length / 13) * fps) + 16;
    const startFrame = idx === 0 ? 0 : cursor;
    const speechStart = idx === 0 ? cursor : cursor;
    const per = Math.floor(speechDur / Math.max(1, sc.subtitles.length));
    const cues: InkCue[] = sc.subtitles.map((s, k) => ({
      text: s.text,
      highlight: s.highlight,
      startFrame: speechStart + k * per,
      endFrame: speechStart + (k + 1) * per,
    }));
    allCues.push(...cues);
    const endFrame = speechStart + speechDur + (idx === rawScenes.length - 1 ? 96 : 14);
    scenes.push({
      id: sc.id,
      badge: String(idx + 1).padStart(2, '0'),
      title: sc.title,
      startFrame,
      endFrame,
      speechStartSec: speechStart / fps,
      speechDurSec: speechDur / fps,
      cues,
    });
    cursor = endFrame;
  });

  return { fps, totalFrames: cursor, scenes, cues: allCues };
}

export const DEFAULT_NO_INTERNET_PROPS: NoInternetFutureProps = buildDefaultProps();

const clamp = (x: number, a: number, b: number) => Math.max(a, Math.min(b, x));

export const NoInternetFuture: React.FC<NoInternetFutureProps> = ({ scenes, cues, totalFrames }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const activeIdx = Math.max(
    0,
    scenes.findIndex((s, i) => frame >= s.startFrame && (i === scenes.length - 1 || frame < scenes[i + 1].startFrame)),
  );
  const activeScene = scenes[activeIdx] ?? scenes[0];

  const firstSpeechFrame = Math.round((scenes[0]?.speechStartSec ?? 2.6) * fps);
  const isOpening = frame < firstSpeechFrame - 6;

  const lastScene = scenes[scenes.length - 1];
  const lastSpeechEnd = Math.round(((lastScene?.speechStartSec ?? 102.4) + (lastScene?.speechDurSec ?? 16.5)) * fps);
  const isClosing = frame >= lastSpeechEnd - 8;

  const headerTitle = isOpening
    ? 'เรื่องราวจากจินตนาการ'
    : isClosing
      ? 'บทสรุปและผู้จัดทำ'
      : activeScene.title;
  const headerBadge = isOpening ? '★' : isClosing ? '★' : activeScene.badge || String(activeIdx + 1).padStart(2, '0');

  const { fontSize: titleSize } = fitThaiText({
    text: headerTitle,
    maxWidth: 680,
    maxLines: 1,
    fontFamily: THAI_HAND_FAMILY,
    minSize: 34,
    maxSize: 48,
    fontWeight: 700,
    lineHeight: 1.3,
  });

  const progX0 = 84;
  const progX1 = 996;
  const progSpan = progX1 - progX0;
  const progCur = progX0 + progSpan * clamp(frame / Math.max(1, totalFrames - 1), 0, 1);

  return (
    <AbsoluteFill style={{ background: LA.page }}>
      <ThaiFontLoader />

      {/* Subtle floating 'RS' signature in top-right corner (no logo/box, per user request) */}
      <div
        style={{
          position: 'absolute',
          top: 148,
          right: 78,
          fontFamily: THAI_HAND_FAMILY,
          fontWeight: 700,
          fontSize: 30,
          letterSpacing: 3,
          color: LA.inkSoft,
          opacity: 0.72,
          pointerEvents: 'none',
          userSelect: 'none',
        }}
      >
        RS
      </div>

      {/* Top progress bar + scene dots + circular badge */}
      <svg width={1080} height={1920} viewBox="0 0 1080 1920" style={{ position: 'absolute', inset: 0 }}>
        <InkDefs id="nif-main" />

        {/* Progress track */}
        <line x1={progX0} y1={208} x2={progX1} y2={208} stroke={LA.faint} strokeWidth={4} strokeLinecap="round" />
        <line x1={progX0} y1={208} x2={progCur} y2={208} stroke={LA.accent} strokeWidth={5} strokeLinecap="round" />
        {scenes.map((s, idx) => {
          const dx = progX0 + progSpan * clamp(s.startFrame / Math.max(1, totalFrames - 1), 0, 1);
          const reached = frame >= s.startFrame;
          return (
            <circle
              key={s.id || idx}
              cx={dx}
              cy={208}
              r={reached ? 7 : 5}
              fill={reached ? LA.accent : LA.page}
              stroke={reached ? LA.accent : LA.inkSoft}
              strokeWidth={2.5}
            />
          );
        })}

        {/* Circular scene badge */}
        <g filter="url(#nif-main-edge)">
          <circle cx={136} cy={312} r={46} fill={LA.paper} stroke={LA.ink} strokeWidth={3.5} />
          <text x={136} y={329} textAnchor="middle" fontFamily={THAI_HAND_FAMILY} fontWeight={700} fontSize={40} fill={LA.accent}>
            {headerBadge}
          </text>
          <path d={wobblyLine(204, 960, 380, `hdr-ul-${activeIdx}`, 3.5)} fill="none" stroke={LA.faint} strokeWidth={3} strokeLinecap="round" />
        </g>

        {/* Paper Card */}
        <rect x={CARD.x + 8} y={CARD.y + 12} width={CARD.w} height={CARD.h} rx={30} fill="rgba(60,50,40,0.10)" />
        <rect x={CARD.x} y={CARD.y} width={CARD.w} height={CARD.h} rx={30} fill={LA.paper} stroke={LA.ink} strokeWidth={3} />
        <clipPath id="nif-card-clip">
          <rect x={CARD.x + 2} y={CARD.y + 2} width={CARD.w - 4} height={CARD.h - 4} rx={28} />
        </clipPath>

        {/* Card content rendered inside clip & subtle ink-wobble filter */}
        <g clipPath="url(#nif-card-clip)">
          <g filter="url(#nif-main-edge)">
            {/* Opening Credit Sequence (0 .. firstSpeechFrame) */}
            {frame < firstSpeechFrame + 14 ? (
              <g
                opacity={interpolate(frame, [firstSpeechFrame - 8, firstSpeechFrame + 10], [1, 0], {
                  extrapolateLeft: 'clamp',
                  extrapolateRight: 'clamp',
                })}
              >
                <OpeningCreditArt f={frame} fps={fps} />
              </g>
            ) : null}

            {/* 8 Unique Scene Sequences */}
            {scenes.map((sc, idx) => {
              const len = Math.max(30, sc.endFrame - sc.startFrame);
              const s0 = idx === 0 ? Math.max(0, firstSpeechFrame - 6) : sc.startFrame;
              const fadeIn =
                idx === 0
                  ? interpolate(frame, [s0, s0 + 14], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' })
                  : interpolate(frame, [s0, s0 + 10], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });
              const fadeOut =
                idx === scenes.length - 1
                  ? 1
                  : interpolate(frame, [sc.endFrame - 10, sc.endFrame + 2], [1, 0], {
                      extrapolateLeft: 'clamp',
                      extrapolateRight: 'clamp',
                    });
              const vis = fadeIn * fadeOut;
              if (frame < s0 - 2 || frame > sc.endFrame + 4 || vis <= 0.01) return null;

              const lf = Math.max(0, frame - s0);
              const effLen = Math.max(30, sc.endFrame - s0);
              const speechEndLocal = Math.max(30, lastSpeechEnd - s0);

              return (
                <g key={sc.id} opacity={vis}>
                  {idx === 0 ? <Scene1Imagine f={lf} len={effLen} fps={fps} /> : null}
                  {idx === 1 ? <Scene2Present f={lf} len={effLen} fps={fps} /> : null}
                  {idx === 2 ? <Scene3Blackout f={lf} len={effLen} fps={fps} /> : null}
                  {idx === 3 ? <Scene4Impact f={lf} len={effLen} fps={fps} /> : null}
                  {idx === 4 ? <Scene5Classic f={lf} len={effLen} fps={fps} /> : null}
                  {idx === 5 ? <Scene6Family f={lf} len={effLen} fps={fps} /> : null}
                  {idx === 6 ? <Scene7Balance f={lf} len={effLen} fps={fps} /> : null}
                  {idx === 7 ? (
                    <Scene8Closing f={lf} len={effLen} fps={fps} speechEndLocalFrame={speechEndLocal} />
                  ) : null}
                </g>
              );
            })}
          </g>
        </g>
      </svg>

      {/* Hand-lettered header title */}
      <div
        style={{
          position: 'absolute',
          top: 238,
          left: 204,
          right: 84,
          height: 140,
          display: 'flex',
          alignItems: 'center',
          fontFamily: THAI_HAND_FAMILY,
          fontWeight: 700,
          fontSize: titleSize,
          lineHeight: 1.3,
          color: LA.ink,
          paddingTop: 8,
          paddingBottom: 8,
        }}
      >
        {headerTitle}
      </div>

      {/* Bottom ink caption with terracotta highlight + hand-drawn underline */}
      <InkCaption cues={cues} frame={frame} top={1554} />
    </AbsoluteFill>
  );
};
