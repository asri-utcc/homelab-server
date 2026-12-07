import React from 'react';
import {
  AbsoluteFill,
  Img,
  Sequence,
  interpolate,
  spring,
  staticFile,
  useCurrentFrame,
  useVideoConfig,
} from 'remotion';
import {
  CameraRig,
  DawnSky,
  FilmGrainVignette,
  IslamicPattern,
  KaraokeSubtitle,
  KineticTitle,
  LightLeakFlash,
  LightRays,
  ParticleField,
  THAI_FONT_FAMILY,
} from '../../components/fx';
import { ThaiFontLoader } from '../../components/ThaiFontLoader';

export interface BonusScene {
  id: string;
  startSec: number;
  endSec: number;
  durationSec?: number;
  speechStartSec?: number;
  subtitles?: Array<{ text: string; highlight?: string; startSec?: number; endSec?: number }>;
  wordBoundaries?: Array<{ word: string; startSec: number; endSec: number }>;
}

export interface BonusClipProps {
  totalFrames?: number;
  fps?: number;
  scenes?: BonusScene[];
}

/* ============================================================================
 * Watermark มุมบนขวา (Safe Zone สำหรับ 9:16: top >= 130px, right >= 48px)
 * ============================================================================ */
const CornerWatermark: React.FC<{ label: string; isYaolok?: boolean }> = ({
  label,
  isYaolok = true,
}) => (
  <div
    style={{
      position: 'absolute',
      top: 130,
      right: 48,
      display: 'flex',
      alignItems: 'center',
      gap: 14,
      padding: '10px 22px 10px 14px',
      borderRadius: 999,
      background: 'rgba(10, 20, 38, 0.52)',
      border: '1.5px solid rgba(255, 255, 255, 0.22)',
      backdropFilter: 'blur(8px)',
      opacity: 0.85,
      zIndex: 50,
    }}
  >
    {isYaolok ? (
      <Img
        src={staticFile('logos/yaolokmayam.png')}
        style={{ width: 64, height: 64, objectFit: 'contain' }}
      />
    ) : (
      <div
        style={{
          width: 48,
          height: 48,
          borderRadius: '50%',
          background: 'radial-gradient(circle, #FFD166 0%, #D4A373 100%)',
          boxShadow: '0 0 14px rgba(255, 209, 102, 0.7)',
        }}
      />
    )}
    <span
      style={{
        color: '#FFFFFF',
        fontSize: 24,
        fontWeight: 700,
        fontFamily: THAI_FONT_FAMILY,
        letterSpacing: 0.3,
      }}
    >
      {label}
    </span>
  </div>
);

/* ============================================================================
 * 1. ย่อโลกมายำ — ทำไมท้องฟ้าถึงเป็นสีฟ้า? (9:16)
 * ============================================================================ */
export const BonusYaolokSky: React.FC<BonusClipProps> = ({ scenes = [] }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const renderSceneVisual = (sceneId: string, localFrame: number) => {
    const pop = spring({ frame: localFrame, fps, config: { damping: 14, stiffness: 110 } });
    const floatY = Math.sin(localFrame * 0.08) * 12;

    if (sceneId === 'hook') {
      return (
        <AbsoluteFill style={{ justifyContent: 'center', alignItems: 'center', paddingBottom: 220 }}>
          <div style={{ transform: `scale(${pop}) translateY(${floatY}px)` }}>
            <svg width="460" height="460" viewBox="0 0 460 460" fill="none">
              <circle cx="230" cy="210" r="110" fill="#FACC15" opacity="0.95" />
              <circle cx="230" cy="210" r="150" stroke="#FDE047" strokeWidth="6" strokeDasharray="18 14" opacity="0.6" />
              <path d="M110 310 Q160 265 220 295 Q280 260 340 305 Q375 315 360 345 L100 345 Q80 320 110 310 Z" fill="#FFFFFF" opacity="0.92" />
            </svg>
          </div>
          <KineticTitle
            text="ทำไมท้องฟ้าถึงเป็นสีฟ้า?"
            highlight="สีฟ้า"
            startFrame={6}
            fontSize={64}
            accent="#38BDF8"
            accentSecondary="#FACC15"
            color="#FFFFFF"
          />
        </AbsoluteFill>
      );
    }

    if (sceneId === 'spectrum') {
      const colors = ['#EF4444', '#F97316', '#FACC15', '#22C55E', '#38BDF8', '#6366F1', '#A855F7'];
      return (
        <AbsoluteFill style={{ justifyContent: 'center', alignItems: 'center', paddingBottom: 200 }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 18, width: 680, transform: `scale(${pop})` }}>
            {colors.map((c, idx) => (
              <div
                key={c}
                style={{
                  height: 28,
                  borderRadius: 14,
                  background: c,
                  width: `${interpolate(localFrame, [idx * 3, idx * 3 + 20], [0, 100], {
                    extrapolateLeft: 'clamp',
                    extrapolateRight: 'clamp',
                  })}%`,
                  boxShadow: `0 4px 18px ${c}88`,
                }}
              />
            ))}
          </div>
          <div style={{ marginTop: 48 }}>
            <KineticTitle
              text="แสงสีขาว = สีรุ้ง 7 สี"
              highlight="สีรุ้ง 7 สี"
              startFrame={10}
              fontSize={58}
              accent="#FACC15"
              color="#FFFFFF"
            />
          </div>
        </AbsoluteFill>
      );
    }

    if (sceneId === 'scatter') {
      return (
        <AbsoluteFill style={{ justifyContent: 'center', alignItems: 'center', paddingBottom: 200 }}>
          <div style={{ transform: `scale(${pop})` }}>
            <svg width="520" height="420" viewBox="0 0 520 420" fill="none">
              {/* เส้นแสงสีแดงผ่านตรง */}
              <line x1="40" y1="120" x2="480" y2="120" stroke="#EF4444" strokeWidth="10" strokeLinecap="round" />
              {/* แสงสีน้ำเงินกระเจิง */}
              <path d="M40 240 L210 240 L290 150 M210 240 L330 250 M210 240 L270 340 M290 150 L420 110 M270 340 L410 360" stroke="#38BDF8" strokeWidth="10" strokeLinecap="round" />
              <circle cx="210" cy="240" r="22" fill="#E0F2FE" />
            </svg>
          </div>
          <KineticTitle
            text="สีน้ำเงินคลื่นสั้น กระเจิงทั่วฟ้า"
            highlight="กระเจิงทั่วฟ้า"
            startFrame={8}
            fontSize={56}
            accent="#38BDF8"
            color="#FFFFFF"
          />
        </AbsoluteFill>
      );
    }

    return (
      <AbsoluteFill style={{ justifyContent: 'center', alignItems: 'center', paddingBottom: 200 }}>
        <div
          style={{
            padding: '28px 44px',
            borderRadius: 32,
            background: 'rgba(56, 189, 248, 0.18)',
            border: '2px solid rgba(56, 189, 248, 0.5)',
            transform: `scale(${pop})`,
            marginBottom: 36,
          }}
        >
          <span style={{ color: '#FACC15', fontSize: 48, fontWeight: 800 }}>Rayleigh Scattering</span>
        </div>
        <KineticTitle
          text="การกระเจิงของเรย์ลี"
          highlight="เรย์ลี"
          startFrame={8}
          fontSize={62}
          accent="#38BDF8"
          color="#FFFFFF"
        />
      </AbsoluteFill>
    );
  };

  return (
    <AbsoluteFill
      style={{
        background: 'linear-gradient(180deg, #0B2545 0%, #134074 52%, #081C36 100%)',
        fontFamily: THAI_FONT_FAMILY,
      }}
    >
      <ThaiFontLoader />
      <ParticleField count={40} color="#BAE6FD" drift={22} size={4.5} bokehRatio={0.35} seed="sky-bg" />
      <CornerWatermark label="ย่อโลกมายำ" isYaolok />

      {scenes.map((sc) => {
        const from = Math.round(sc.startSec * fps);
        const dur = Math.max(30, Math.round(((sc.endSec || sc.startSec + 4) - sc.startSec) * fps));
        return (
          <Sequence key={sc.id} from={from} durationInFrames={dur}>
            <SceneWrapper scene={sc} renderVisual={(lf) => renderSceneVisual(sc.id, lf)} />
          </Sequence>
        );
      })}

      <FilmGrainVignette grain={0.04} vignette={0.45} />
    </AbsoluteFill>
  );
};

/* ============================================================================
 * 2. ใจที่สงบเมื่อรำลึก — 3 สิ่งที่ทำให้ใจสงบในวันที่เหนื่อยล้า (9:16)
 * ============================================================================ */
export const BonusJaisangobPeace: React.FC<BonusClipProps> = ({ scenes = [] }) => {
  const { fps } = useVideoConfig();

  const renderSceneVisual = (sceneId: string, localFrame: number) => {
    const pop = spring({ frame: localFrame, fps, config: { damping: 14, stiffness: 100 } });

    const badgeMap: Record<string, { num: string; title: string; sub: string }> = {
      hook: { num: '✦', title: '3 สิ่งที่ทำให้ใจสงบ', sub: 'ในวันที่หัวใจเหนื่อยล้า' },
      point1: { num: '1', title: 'การรำลึกถึงอัลลอฮ์', sub: 'ทำให้หัวใจสงบอย่างแท้จริง' },
      point2: { num: '2', title: 'ขอบคุณในเนียะมัตที่มี', sub: 'ช่วยให้ใจอิ่มเอมในทุกวัน' },
      point3: { num: '3', title: 'วางใจในบททดสอบ', sub: 'ทุกเรื่องราวมีฮิกมะฮ์ซ่อนอยู่' },
    };
    const info = badgeMap[sceneId] || badgeMap.hook;

    return (
      <AbsoluteFill style={{ justifyContent: 'center', alignItems: 'center', paddingBottom: 220, paddingLeft: 64, paddingRight: 64 }}>
        <div
          style={{
            width: 150,
            height: 150,
            borderRadius: '50%',
            background: 'radial-gradient(circle, rgba(255,209,102,0.28) 0%, rgba(255,209,102,0.06) 100%)',
            border: '3px solid #FFD166',
            display: 'flex',
            justifyContent: 'center',
            alignItems: 'center',
            marginBottom: 42,
            transform: `scale(${pop})`,
            boxShadow: '0 0 40px rgba(255, 209, 102, 0.35)',
          }}
        >
          <span style={{ color: '#FFD166', fontSize: 68, fontWeight: 800 }}>{info.num}</span>
        </div>
        <KineticTitle
          text={info.title}
          highlight={info.title}
          startFrame={6}
          fontSize={64}
          accent="#FFD166"
          accentSecondary="#FFF4DC"
          color="#FFFFFF"
        />
        <div
          style={{
            marginTop: 22,
            color: '#FDE68A',
            fontSize: 34,
            fontWeight: 500,
            textAlign: 'center',
            opacity: interpolate(localFrame, [16, 30], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' }),
          }}
        >
          {info.sub}
        </div>
      </AbsoluteFill>
    );
  };

  return (
    <AbsoluteFill style={{ fontFamily: THAI_FONT_FAMILY }}>
      <ThaiFontLoader />
      <DawnSky progress={0.42} sunYStart={0.78} sunYEnd={0.35} showStars showHorizonHaze />
      <IslamicPattern opacity={0.07} color="#FFD9A0" tileSize={180} rotationSpeed={0.7} />
      <LightRays count={10} color="#FFD9A0" intensity={0.35} originY={0.32} />
      <ParticleField count={50} color="#FFE8B6" drift={20} size={4} bokehRatio={0.4} seed="js-peace" />
      <CornerWatermark label="ใจที่สงบเมื่อรำลึก" isYaolok={false} />

      {scenes.map((sc) => {
        const from = Math.round(sc.startSec * fps);
        const dur = Math.max(30, Math.round(((sc.endSec || sc.startSec + 4) - sc.startSec) * fps));
        return (
          <Sequence key={sc.id} from={from} durationInFrames={dur}>
            <SceneWrapper scene={sc} renderVisual={(lf) => renderSceneVisual(sc.id, lf)} />
          </Sequence>
        );
      })}

      <LightLeakFlash at={[8]} durationFrames={18} color="#FFD9A0" secondaryColor="#F28C5B" intensity={0.4} />
      <FilmGrainVignette grain={0.05} vignette={0.55} />
    </AbsoluteFill>
  );
};

const SceneWrapper: React.FC<{
  scene: BonusScene;
  renderVisual: (localFrame: number) => React.ReactNode;
}> = ({ scene, renderVisual }) => {
  const localFrame = useCurrentFrame();
  return (
    <AbsoluteFill>
      <CameraRig zoomFrom={1} zoomTo={1.06} durationFrames={240}>
        {renderVisual(localFrame)}
      </CameraRig>
      {scene.subtitles && scene.subtitles.length > 0 && (
        <KaraokeSubtitle
          cues={scene.subtitles as any}
          wordBoundaries={scene.wordBoundaries as any}
          sceneSpeechStartSec={scene.speechStartSec || 0}
          accentColor="#FFD166"
          bottomOffset={280}
          theme="dark"
          fontSize={44}
        />
      )}
    </AbsoluteFill>
  );
};
