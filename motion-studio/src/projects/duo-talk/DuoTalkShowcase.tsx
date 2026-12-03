import React from 'react';
import {
  AbsoluteFill,
  Img,
  Sequence,
  interpolate,
  random,
  spring,
  staticFile,
  useCurrentFrame,
  useVideoConfig,
} from 'remotion';
import { ThaiFontLoader, THAI_FONT_FAMILY } from '../../components/ThaiFontLoader';
import {
  CameraRig,
  FilmGrainVignette,
  KaraokeSubtitle,
  LightLeakFlash,
  ParticleField,
  SubtitleCue,
  WordBoundary,
} from '../../components/fx';

export interface DuoTurnScene {
  id: string;
  title: string;
  speaker: 'male' | 'female';
  speakerLabel: string;
  speakerCode?: string;
  startSec: number;
  endSec: number;
  speechStartSec: number;
  speechEndSec: number;
  startFrame: number;
  endFrame: number;
  durationFrames: number;
  cues: SubtitleCue[];
  wordBoundaries?: WordBoundary[];
}

export interface DuoTalkProps {
  title?: string;
  fps?: number;
  totalSec?: number;
  totalFrames?: number;
  whisperxWordCount?: number;
  scenes?: DuoTurnScene[];
}

export const DEFAULT_DUO_TALK_PROPS: Required<DuoTalkProps> = {
  title: 'Google Flow × WhisperX 2-Speaker Test (20s)',
  fps: 30,
  totalSec: 20,
  totalFrames: 600,
  whisperxWordCount: 76,
  scenes: [
    {
      id: 'turn1',
      title: '1. บังยี: ถามเรื่องคลิปคุย 2 คน',
      speaker: 'male',
      speakerLabel: 'บังยี',
      speakerCode: 'SPEAKER_01',
      startSec: 0,
      endSec: 5.2,
      speechStartSec: 0.16,
      speechEndSec: 5.1,
      startFrame: 0,
      endFrame: 156,
      durationFrames: 156,
      cues: [
        { text: 'อัดสะรีดา ตอนนี้ระบบวิดีโอของเรา', startFrame: 4, endFrame: 78 },
        { text: 'ทำคลิปคุยโต้ตอบสองคนได้หรือยัง?', startFrame: 79, endFrame: 154 },
      ],
      wordBoundaries: [],
    },
    {
      id: 'turn2',
      title: '2. อัดสะรีดา: ตอบเรื่องภาพ Google Flow',
      speaker: 'female',
      speakerLabel: 'อัดสะรีดา',
      speakerCode: 'SPEAKER_02',
      startSec: 5.2,
      endSec: 10.47,
      speechStartSec: 5.27,
      speechEndSec: 10.38,
      startFrame: 156,
      endFrame: 314,
      durationFrames: 158,
      cues: [
        { text: 'พร้อมเต็มร้อยเลยค่ะบังยี!', startFrame: 158, endFrame: 224 },
        { text: 'ภาพฉากนี้เจนสดจาก Google Flow เลยค่ะ', startFrame: 225, endFrame: 312 },
      ],
      wordBoundaries: [],
    },
    {
      id: 'turn3',
      title: '3. บังยี: ถามเรื่องซับเด้งและแยกคนพูด',
      speaker: 'male',
      speakerLabel: 'บังยี',
      speakerCode: 'SPEAKER_01',
      startSec: 10.47,
      endSec: 14.97,
      speechStartSec: 10.55,
      speechEndSec: 14.89,
      startFrame: 314,
      endFrame: 449,
      durationFrames: 135,
      cues: [
        { text: 'สุดยอดเลย แล้วซับเด้งตรงปากทีละคำ', startFrame: 316, endFrame: 386 },
        { text: 'กับป้ายแยกคนพูดแบบนี้ล่ะ?', startFrame: 387, endFrame: 447 },
      ],
      wordBoundaries: [],
    },
    {
      id: 'turn4',
      title: '4. อัดสะรีดา: ตอบเรื่อง WhisperX',
      speaker: 'female',
      speakerLabel: 'อัดสะรีดา',
      speakerCode: 'SPEAKER_02',
      startSec: 14.97,
      endSec: 20.0,
      speechStartSec: 15.06,
      speechEndSec: 19.81,
      startFrame: 449,
      endFrame: 600,
      durationFrames: 151,
      cues: [
        { text: 'ส่งลูกข่ายรัน WhisperX จับเวลาคำ', startFrame: 451, endFrame: 525 },
        { text: 'และแยกเสียงพูดให้อัตโนมัติเลยค่ะ!', startFrame: 526, endFrame: 596 },
      ],
      wordBoundaries: [],
    },
  ],
};

const VoiceEqualizer: React.FC<{
  active: boolean;
  color: string;
  frame: number;
  seedPrefix: string;
}> = ({ active, color, frame, seedPrefix }) => {
  const bars = [0, 1, 2, 3, 4, 5, 6];
  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 4,
        height: 28,
      }}
    >
      {bars.map((idx) => {
        const phase = random(`${seedPrefix}-${idx}`) * Math.PI * 2;
        const wave =
          0.35 +
          0.65 *
            Math.abs(
              Math.sin(frame * (0.34 + idx * 0.05) + phase) *
                Math.cos(frame * 0.19 - idx * 0.4),
            );
        const h = active ? Math.round(7 + wave * 20) : 5;
        return (
          <div
            key={idx}
            style={{
              width: 4,
              height: h,
              borderRadius: 99,
              backgroundColor: active ? color : 'rgba(255,255,255,0.28)',
              boxShadow: active ? `0 0 8px ${color}` : 'none',
            }}
          />
        );
      })}
    </div>
  );
};

const SceneVisual: React.FC<{
  scene: DuoTurnScene;
  sceneIdx: number;
}> = ({ scene, sceneIdx }) => {
  const localFrame = useCurrentFrame();
  const dur = Math.max(20, scene.durationFrames);
  const fadeIn =
    sceneIdx === 0
      ? 1
      : interpolate(localFrame, [0, 10], [0, 1], {
          extrapolateLeft: 'clamp',
          extrapolateRight: 'clamp',
        });

  const isMale = scene.speaker === 'male';
  const imgSrc = staticFile(isMale ? 'duo-talk/scene_male.png' : 'duo-talk/scene_female.png');
  const zoomStart = sceneIdx >= 2 ? 1.03 : 1.01;
  const zoomEnd = sceneIdx >= 2 ? 1.1 : 1.07;
  const panRange: [number, number] = isMale ? [-14, 8] : [14, -8];

  return (
    <AbsoluteFill style={{ opacity: fadeIn }}>
      <CameraRig
        zoomFrom={zoomStart}
        zoomTo={zoomEnd}
        panX={panRange}
        panY={[6, -6]}
        durationFrames={dur + 12}
        perceptualScale
      >
        <Img
          src={imgSrc}
          style={{
            width: '100%',
            height: '100%',
            objectFit: 'cover',
          }}
        />
      </CameraRig>
    </AbsoluteFill>
  );
};

export const DuoTalkShowcase: React.FC<DuoTalkProps> = (rawProps) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const scenes =
    Array.isArray(rawProps.scenes) && rawProps.scenes.length > 0
      ? rawProps.scenes
      : DEFAULT_DUO_TALK_PROPS.scenes;

  const currentSec = frame / Math.max(1, fps);
  const activeIdx = Math.max(
    0,
    scenes.findIndex((s, i) =>
      i === scenes.length - 1
        ? frame >= s.startFrame
        : frame >= s.startFrame && frame < s.endFrame,
    ),
  );
  const activeScene = scenes[activeIdx] || scenes[0];
  const isVoiceActive =
    currentSec >= activeScene.speechStartSec - 0.05 &&
    currentSec <= activeScene.speechEndSec + 0.08;

  const maleActive = activeScene.speaker === 'male';
  const femaleActive = activeScene.speaker === 'female';
  const accentColor = maleActive ? '#FFD166' : '#5EEAD4';

  const headerEnter = spring({
    frame,
    fps,
    config: { damping: 16, stiffness: 150, mass: 0.8 },
  });

  const cutFrames = scenes.slice(1).map((s) => s.startFrame);
  const pulseDot = 0.55 + 0.45 * Math.sin(frame * 0.24);

  return (
    <AbsoluteFill style={{ backgroundColor: '#090D16' }}>
      <ThaiFontLoader />

      {/* Google Flow 9:16 Dual-Angle Studio Scenes */}
      {scenes.map((sc, idx) => {
        const overlap = idx < scenes.length - 1 ? 10 : 0;
        return (
          <Sequence
            key={sc.id}
            from={sc.startFrame}
            durationInFrames={sc.durationFrames + overlap}
          >
            <SceneVisual scene={sc} sceneIdx={idx} />
          </Sequence>
        );
      })}

      {/* Warm studio bokeh particles */}
      <ParticleField
        count={28}
        seed="duo-podcast-bokeh"
        color="#FFE4B5"
        drift={22}
        size={4}
        opacity={0.42}
        bokehRatio={0.35}
      />

      {/* Top & Bottom Contrast Gradients preserving clear center window for both faces */}
      <div
        style={{
          position: 'absolute',
          top: 0,
          left: 0,
          right: 0,
          height: 390,
          background:
            'linear-gradient(180deg, rgba(6, 10, 22, 0.84) 0%, rgba(6, 10, 22, 0.44) 58%, rgba(6, 10, 22, 0) 100%)',
          pointerEvents: 'none',
        }}
      />
      <div
        style={{
          position: 'absolute',
          bottom: 0,
          left: 0,
          right: 0,
          height: 760,
          background:
            'linear-gradient(0deg, rgba(6, 10, 22, 0.94) 0%, rgba(6, 10, 22, 0.78) 54%, rgba(6, 10, 22, 0) 100%)',
          pointerEvents: 'none',
        }}
      />

      {/* Top Safe-Zone Studio Header (top >= 150px) */}
      <div
        style={{
          position: 'absolute',
          top: 156,
          left: 52,
          right: 52,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          gap: 10,
          opacity: headerEnter,
          transform: `translateY(${interpolate(headerEnter, [0, 1], [-22, 0])}px)`,
          fontFamily: THAI_FONT_FAMILY,
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 14,
            padding: '10px 24px',
            borderRadius: 999,
            background: 'rgba(12, 18, 36, 0.78)',
            border: '1.5px solid rgba(255, 220, 160, 0.34)',
            boxShadow: '0 10px 28px rgba(0, 0, 0, 0.45)',
          }}
        >
          <div
            style={{
              width: 12,
              height: 12,
              borderRadius: '50%',
              backgroundColor: '#EF4444',
              opacity: pulseDot,
              boxShadow: '0 0 12px #EF4444',
            }}
          />
          <span
            style={{
              color: '#F8FAFC',
              fontSize: 23,
              fontWeight: 700,
              letterSpacing: 0.6,
              lineHeight: 1.4,
            }}
          >
            STUDIO LIVE · Google Flow × WhisperX
          </span>
          <span
            style={{
              color: '#FCD34D',
              fontSize: 21,
              fontWeight: 700,
              padding: '2px 12px',
              borderRadius: 999,
              background: 'rgba(251, 191, 36, 0.16)',
            }}
          >
            TURN 0{activeIdx + 1}/04
          </span>
        </div>
      </div>

      {/* Dual Speaker Diarization Indicator Pills (Left: บังยี, Right: อัดสะรีดา) */}
      <div
        style={{
          position: 'absolute',
          left: 52,
          right: 52,
          bottom: 432,
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: 20,
          fontFamily: THAI_FONT_FAMILY,
        }}
      >
        {/* Speaker 1: บังยี (Left) */}
        <div
          style={{
            flex: 1,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '14px 20px',
            borderRadius: 22,
            background: maleActive
              ? 'rgba(24, 32, 56, 0.90)'
              : 'rgba(12, 18, 34, 0.56)',
            border: maleActive
              ? '2px solid #FFD166'
              : '1.5px solid rgba(255, 255, 255, 0.16)',
            boxShadow: maleActive
              ? '0 0 26px rgba(255, 209, 102, 0.34), 0 8px 20px rgba(0,0,0,0.45)'
              : 'none',
            opacity: maleActive ? 1 : 0.54,
            transform: `scale(${maleActive ? 1.03 : 0.97})`,
          }}
        >
          <div style={{ display: 'flex', flexDirection: 'column', paddingTop: 4, paddingBottom: 4 }}>
            <span
              style={{
                color: maleActive ? '#FFD166' : '#CBD5E1',
                fontSize: 19,
                fontWeight: 700,
                letterSpacing: 0.5,
                lineHeight: 1.35,
              }}
            >
              🎙️ SPEAKER 01
            </span>
            <span
              style={{
                color: '#FFFFFF',
                fontSize: 28,
                fontWeight: 700,
                lineHeight: 1.38,
              }}
            >
              บังยี {maleActive ? '· กำลังพูด' : ''}
            </span>
          </div>
          <VoiceEqualizer
            active={maleActive && isVoiceActive}
            color="#FFD166"
            frame={frame}
            seedPrefix="spk-male"
          />
        </div>

        {/* Speaker 2: อัดสะรีดา (Right) */}
        <div
          style={{
            flex: 1,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '14px 20px',
            borderRadius: 22,
            background: femaleActive
              ? 'rgba(16, 38, 48, 0.90)'
              : 'rgba(12, 18, 34, 0.56)',
            border: femaleActive
              ? '2px solid #5EEAD4'
              : '1.5px solid rgba(255, 255, 255, 0.16)',
            boxShadow: femaleActive
              ? '0 0 26px rgba(94, 234, 212, 0.34), 0 8px 20px rgba(0,0,0,0.45)'
              : 'none',
            opacity: femaleActive ? 1 : 0.54,
            transform: `scale(${femaleActive ? 1.03 : 0.97})`,
          }}
        >
          <div style={{ display: 'flex', flexDirection: 'column', paddingTop: 4, paddingBottom: 4 }}>
            <span
              style={{
                color: femaleActive ? '#5EEAD4' : '#CBD5E1',
                fontSize: 19,
                fontWeight: 700,
                letterSpacing: 0.5,
                lineHeight: 1.35,
              }}
            >
              ✨ SPEAKER 02
            </span>
            <span
              style={{
                color: '#FFFFFF',
                fontSize: 28,
                fontWeight: 700,
                lineHeight: 1.38,
              }}
            >
              อัดสะรีดา {femaleActive ? '· กำลังพูด' : ''}
            </span>
          </div>
          <VoiceEqualizer
            active={femaleActive && isVoiceActive}
            color="#5EEAD4"
            frame={frame}
            seedPrefix="spk-female"
          />
        </div>
      </div>

      {/* WhisperX Word-by-Word Karaoke Subtitles (bottom >= 260px Safe Zone) */}
      <KaraokeSubtitle
        cues={activeScene.cues}
        wordBoundaries={activeScene.wordBoundaries}
        sceneSpeechStartSec={activeScene.speechStartSec}
        accentColor={accentColor}
        bottomOffset={275}
        theme="dark"
        fontSize={38}
      />

      {/* Subtle warm flash on speaker camera angle switches */}
      <LightLeakFlash
        at={cutFrames}
        durationFrames={14}
        color="#FFD9A0"
        secondaryColor="#5EEAD4"
        intensity={0.42}
      />

      <FilmGrainVignette grain={0.045} vignette={0.42} />
    </AbsoluteFill>
  );
};
