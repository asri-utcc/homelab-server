import React from 'react';
import {
  AbsoluteFill,
  Sequence,
  interpolate,
  spring,
  useCurrentFrame,
  useVideoConfig,
} from 'remotion';
import { ThaiFontLoader, THAI_FONT_FAMILY } from '../../components/ThaiFontLoader';
import {
  CameraRig,
  FilmGrainVignette,
  KaraokeSubtitle,
  KineticTitle,
  LightLeakFlash,
  ParticleField,
  transitionStyle,
} from '../../components/fx';

export interface TimelineScene {
  id: string;
  title?: string;
  narration?: string;
  startSec: number;
  endSec: number;
  durationSec: number;
  startFrame: number;
  durationFrames: number;
  speechStartSec?: number;
  subtitles?: Array<{
    text: string;
    highlight?: string;
    startFrame?: number;
    endFrame?: number;
    startSec?: number;
    endSec?: number;
  }>;
  wordBoundaries?: Array<{
    text?: string;
    word?: string;
    type?: string;
    offsetSec?: number;
    durationSec?: number;
    offset?: number;
    duration?: number;
    startSec?: number;
    endSec?: number;
  }>;
}

export interface ObsidianGuideProps {
  fps?: number;
  totalFrames?: number;
  scenes?: TimelineScene[];
}

const OBSIDIAN_BG = '#0B0A12';
const OBSIDIAN_PURPLE = '#8B5CF6';
const OBSIDIAN_GLOW = '#C084FC';
const GOLD_ACCENT = '#FFD166';

const ObsidianCrystal: React.FC<{ scale?: number; glow?: boolean }> = ({
  scale = 1,
  glow = true,
}) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const floatY = Math.sin((frame / fps) * 2.2) * 10;
  const pop = spring({ fps, frame, config: { damping: 14, stiffness: 120 } });

  return (
    <div
      style={{
        transform: `translateY(${floatY}px) scale(${pop * scale})`,
        filter: glow ? 'drop-shadow(0 0 36px rgba(168, 85, 247, 0.55))' : undefined,
        display: 'flex',
        justifyContent: 'center',
        alignItems: 'center',
      }}
    >
      <svg width="220" height="240" viewBox="0 0 220 240" fill="none">
        <defs>
          <linearGradient id="obsGrad1" x1="20" y1="10" x2="200" y2="230" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#C084FC" />
            <stop offset="50%" stopColor="#7C3AED" />
            <stop offset="100%" stopColor="#4C1D95" />
          </linearGradient>
          <linearGradient id="obsGrad2" x1="110" y1="10" x2="190" y2="210" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#E9D5FF" stopOpacity="0.9" />
            <stop offset="100%" stopColor="#6D28D9" stopOpacity="0.85" />
          </linearGradient>
        </defs>
        <polygon points="110,12 188,68 164,205 92,228 32,148 54,52" fill="url(#obsGrad1)" />
        <polygon points="110,12 188,68 122,126 54,52" fill="url(#obsGrad2)" opacity="0.85" />
        <polygon points="122,126 188,68 164,205 92,228" fill="#5B21B6" opacity="0.65" />
        <polygon points="32,148 54,52 122,126 92,228" fill="#4C1D95" opacity="0.55" />
      </svg>
    </div>
  );
};

const FolderPill: React.FC<{
  icon: string;
  label: string;
  sub: string;
  delayFrames: number;
  highlight?: boolean;
}> = ({ icon, label, sub, delayFrames, highlight }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const enter = spring({
    fps,
    frame: Math.max(0, frame - delayFrames),
    config: { damping: 16, stiffness: 140 },
  });

  return (
    <div
      style={{
        opacity: enter,
        transform: `translateY(${interpolate(enter, [0, 1], [28, 0])}px) scale(${interpolate(enter, [0, 1], [0.94, 1])})`,
        background: highlight
          ? 'linear-gradient(135deg, rgba(139, 92, 246, 0.28), rgba(168, 85, 247, 0.14))'
          : 'rgba(255, 255, 255, 0.06)',
        border: `1.5px solid ${highlight ? OBSIDIAN_GLOW : 'rgba(255,255,255,0.14)'}`,
        borderRadius: 20,
        padding: '18px 24px',
        display: 'flex',
        alignItems: 'center',
        gap: 18,
        width: '100%',
        boxShadow: highlight ? '0 10px 30px rgba(139, 92, 246, 0.25)' : 'none',
      }}
    >
      <div style={{ fontSize: 38, lineHeight: 1 }}>{icon}</div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
        <div
          style={{
            fontFamily: THAI_FONT_FAMILY,
            fontSize: 32,
            fontWeight: 700,
            color: '#FFFFFF',
            lineHeight: 1.4,
          }}
        >
          {label}
        </div>
        <div
          style={{
            fontFamily: THAI_FONT_FAMILY,
            fontSize: 22,
            color: 'rgba(255,255,255,0.72)',
            lineHeight: 1.4,
          }}
        >
          {sub}
        </div>
      </div>
    </div>
  );
};

const SceneVisual: React.FC<{ sceneId: string }> = ({ sceneId }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const pop = spring({ fps, frame, config: { damping: 15, stiffness: 120 } });

  if (sceneId === 'hook') {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 32 }}>
        <ObsidianCrystal scale={1.1} />
        <div
          style={{
            transform: `scale(${pop})`,
            background: 'rgba(139, 92, 246, 0.2)',
            border: `2px solid ${OBSIDIAN_GLOW}`,
            borderRadius: 999,
            padding: '14px 36px',
            fontFamily: THAI_FONT_FAMILY,
            fontSize: 34,
            fontWeight: 700,
            color: '#F3E8FF',
            lineHeight: 1.4,
          }}
        >
          62 โน้ตพร้อมใช้งานทันที
        </div>
      </div>
    );
  }

  if (sceneId === 'home') {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 24, width: 820 }}>
        <div
          style={{
            transform: `scale(${pop})`,
            background: 'rgba(34, 197, 94, 0.16)',
            border: '2px solid #4ADE80',
            borderRadius: 18,
            padding: '16px 32px',
            fontFamily: THAI_FONT_FAMILY,
            fontSize: 32,
            fontWeight: 700,
            color: '#BBF7D0',
            lineHeight: 1.4,
          }}
        >
          1. กด Trust เปิดใช้งานปลั๊กอิน
        </div>
        <FolderPill
          icon="🏠"
          label="Home.md"
          sub="หน้าแรก ศูนย์รวมโน้ตทั้งหมดใน Vault"
          delayFrames={12}
          highlight
        />
      </div>
    );
  }

  if (sceneId === 'folders') {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 16, width: 840 }}>
        <FolderPill icon="🖥️" label="02-Homelab" sub="ประวัติระบบ & Runbook" delayFrames={0} />
        <FolderPill icon="🚀" label="03-Projects" sub="โปรเจกต์ทั้งหมด" delayFrames={8} />
        <FolderPill icon="📅" label="04-Daily" sub="บันทึกรายวัน" delayFrames={16} />
        <FolderPill
          icon="🔍"
          label="Ctrl + Shift + F"
          sub="ค้นหาข้อความทั้ง Vault ทันที"
          delayFrames={24}
          highlight
        />
      </div>
    );
  }

  // cta
  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 22, width: 840 }}>
      <div
        style={{
          transform: `scale(${pop})`,
          background: 'rgba(239, 68, 68, 0.15)',
          border: '2px solid #F87171',
          borderRadius: 20,
          padding: '18px 28px',
          width: '100%',
          fontFamily: THAI_FONT_FAMILY,
          fontSize: 30,
          fontWeight: 700,
          color: '#FECACA',
          textAlign: 'center',
          lineHeight: 1.45,
        }}
      >
        ⚠️ อย่าแก้ 01-AI-Memory เอง (ซิงก์ทางเดียว)
      </div>
      <FolderPill
        icon="🤖"
        label="สั่ง AI ช่วยบันทึกได้เลย"
        sub="เช่น “บันทึกเหตุการณ์นี้ลง Obsidian”"
        delayFrames={14}
        highlight
      />
    </div>
  );
};

const SceneContent: React.FC<{
  scene: TimelineScene;
  idx: number;
  totalScenes: number;
  dur: number;
}> = ({ scene, idx, totalScenes, dur }) => {
  const localFrame = useCurrentFrame();
  const { fps } = useVideoConfig();

  return (
    <CameraRig zoomFrom={1} zoomTo={1.05} durationFrames={dur}>
      <AbsoluteFill style={transitionStyle(localFrame, dur, 'lightLeak', fps)}>
        {/* Top Safe Zone Header (>= 160px from top) */}
        <div
          style={{
            position: 'absolute',
            top: 170,
            left: 64,
            right: 64,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: 12,
          }}
        >
          <div
            style={{
              fontFamily: THAI_FONT_FAMILY,
              fontSize: 24,
              fontWeight: 700,
              letterSpacing: 2,
              color: OBSIDIAN_GLOW,
              textTransform: 'uppercase',
              lineHeight: 1.4,
            }}
          >
            HOMELAB OBSIDIAN VAULT · {idx + 1}/{totalScenes}
          </div>
          <KineticTitle
            text={scene.title || ''}
            fontSize={62}
            accent={GOLD_ACCENT}
            accentSecondary="#F3E8FF"
          />
        </div>

        {/* Center Visual Stage */}
        <AbsoluteFill
          style={{
            justifyContent: 'center',
            alignItems: 'center',
            paddingTop: 140,
            paddingBottom: 220,
          }}
        >
          <SceneVisual sceneId={scene.id} />
        </AbsoluteFill>
      </AbsoluteFill>
    </CameraRig>
  );
};

export const ObsidianGuide: React.FC<ObsidianGuideProps> = ({ fps: fpsProp, scenes = [] }) => {
  const { fps: videoFps } = useVideoConfig();
  const fps = fpsProp ?? videoFps ?? 30;
  return (
    <AbsoluteFill style={{ backgroundColor: OBSIDIAN_BG }}>
      <ThaiFontLoader />

      {/* Ambient purple radial glow */}
      <AbsoluteFill
        style={{
          background:
            'radial-gradient(circle at 50% 35%, rgba(139, 92, 246, 0.24) 0%, rgba(11, 10, 18, 0.96) 65%)',
        }}
      />

      <ParticleField count={50} color={OBSIDIAN_GLOW} size={4} opacity={0.55} />

      {scenes.map((scene, idx) => {
        const dur = Math.max(1, scene.durationFrames);
        const speechStart = scene.speechStartSec ?? 0;

        return (
          <Sequence key={scene.id} from={scene.startFrame} durationInFrames={dur}>
            <SceneContent scene={scene} idx={idx} totalScenes={scenes.length} dur={dur} />

            {/* Bottom Safe Zone Subtitles (>= 280px from bottom) */}
            {scene.subtitles && scene.wordBoundaries && (
              <KaraokeSubtitle
                cues={scene.subtitles.map((cue, cIdx, arr) => {
                  const segLen = Math.max(1, Math.floor(dur / Math.max(1, arr.length)));
                  const startFrame =
                    cue.startFrame ??
                    (cue.startSec != null ? Math.round(cue.startSec * fps) : cIdx * segLen);
                  const endFrame =
                    cue.endFrame ??
                    (cue.endSec != null
                      ? Math.round(cue.endSec * fps)
                      : Math.min(dur, (cIdx + 1) * segLen));
                  return {
                    text: cue.text,
                    highlight: cue.highlight,
                    startFrame,
                    endFrame,
                  };
                })}
                wordBoundaries={scene.wordBoundaries.map((wb) => ({
                  type: wb.type,
                  offsetSec: wb.offsetSec ?? wb.startSec,
                  durationSec:
                    wb.durationSec ??
                    (wb.endSec != null && wb.startSec != null
                      ? Math.max(0.06, wb.endSec - wb.startSec)
                      : undefined),
                  offset: wb.offset,
                  duration: wb.duration,
                  text: wb.text ?? wb.word ?? '',
                }))}
                sceneSpeechStartSec={speechStart}
                accentColor={GOLD_ACCENT}
                bottomOffset={280}
                theme="dark"
                fontSize={44}
              />
            )}

            {idx > 0 && <LightLeakFlash at={0} color={OBSIDIAN_GLOW} secondaryColor={OBSIDIAN_PURPLE} />}
          </Sequence>
        );
      })}

      <FilmGrainVignette grain={0.04} vignette={0.45} />
    </AbsoluteFill>
  );
};
