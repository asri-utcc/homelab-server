import React from 'react';
import { AbsoluteFill, useCurrentFrame, useVideoConfig } from 'remotion';
import { ThaiFontLoader } from '../../components/ThaiFontLoader';
import {
  ArabicText,
  CameraRig,
  PAPERCUT_PALETTE,
  PapercutBackdrop,
  PapercutCard,
  PapercutSticker,
  footLockedGait,
  gaitTravelX,
} from '../../components/fx';
import { DOODLE_THEMES, DrawCtx, Person } from '../../studio/director/doodleKit';

/**
 * FxShowcase — living example / regression composition for the 2026-12-03 upgrade
 * (Papercut kit, foot-locked gait, Arabic word mode, perceptual camera, fitThaiText).
 * Render a still:  motion-studio render FxShowcase -o /tmp/fx.png --still 45
 */
export const FxShowcase: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps, width } = useVideoConfig();
  const theme = DOODLE_THEMES['look-5'];
  const ctx: DrawCtx = { theme, seed: Math.floor(frame / 3), t: frame, fps };

  const scale0 = 1.25;
  const gaitOpts = { frame, fps, cycleSec: 1.1, stride: 70, legLen: 144 };
  const travel = gaitTravelX(gaitOpts) * scale0; // body speed in SVG units = local speed × character scale
  const pose = footLockedGait(gaitOpts);
  const scale = scale0;
  const startX = 120;
  const groundY = 1320;

  return (
    <AbsoluteFill style={{ background: PAPERCUT_PALETTE.cream }}>
      <ThaiFontLoader />
      <CameraRig zoomFrom={1} zoomTo={1.07} perceptualScale>
        <PapercutBackdrop />
        <div style={{ position: 'absolute', top: 170, left: 0, right: 0, display: 'flex', justifyContent: 'center' }}>
          <PapercutCard text="อยากให้ Claude ทำ Animation เก่งขึ้น?" startFrame={4} width={900} />
        </div>

        <div style={{ position: 'absolute', left: 80, top: 560 }}>
          <PapercutSticker rotate={1.5} startFrame={14} border={12}>
            <svg width={width - 160} height={820} viewBox={`0 0 ${width - 160} 820`} style={{ background: '#FFFBEF', borderRadius: 18, display: 'block' }}>
              {/* ground line + planted-foot markers prove "no sliding" */}
              <line x1={20} y1={groundY - 560 + 8} x2={width - 180} y2={groundY - 560 + 8} stroke={theme.ink} strokeWidth={5} strokeLinecap="round" />
              {pose.groundedL && <circle cx={startX + travel + pose.footL[0] * scale} cy={groundY - 560 + 34} r={10} fill={PAPERCUT_PALETTE.terracotta} />}
              {pose.groundedR && <circle cx={startX + travel + pose.footR[0] * scale} cy={groundY - 560 + 34} r={10} fill={PAPERCUT_PALETTE.terracotta} />}
              <Person
                ctx={ctx}
                x={startX + travel}
                y={groundY - 560 - 292 * scale + 8}
                s={scale}
                role="hero"
                pose="stand"
                mood="happy"
                facing={1}
                legs
                walk={{ cycleSec: 1.1, stride: 70, frame }}
                k={11}
              />
            </svg>
          </PapercutSticker>
        </div>

        <div style={{ position: 'absolute', bottom: 190, left: 0, right: 0, display: 'flex', justifyContent: 'center' }}>
          <ArabicText text="بِسْمِ اللَّهِ الرَّحْمَٰنِ الرَّحِيمِ" splitMode="word" startFrame={20} color={PAPERCUT_PALETTE.paper} fontSize={64} glow={false} />
        </div>
      </CameraRig>
    </AbsoluteFill>
  );
};

export const FX_SHOWCASE_FRAMES = 150;
