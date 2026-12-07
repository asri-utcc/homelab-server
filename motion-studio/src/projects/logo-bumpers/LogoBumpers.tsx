import React from 'react';
import {
  AbsoluteFill,
  Img,
  interpolate,
  spring,
  staticFile,
  useCurrentFrame,
  useVideoConfig,
} from 'remotion';
import {
  DawnSky,
  FilmGrainVignette,
  IslamicPattern,
  KineticTitle,
  LightLeakFlash,
  LightRays,
  ParticleField,
  THAI_FONT_FAMILY,
} from '../../components/fx';
import { ThaiFontLoader } from '../../components/ThaiFontLoader';

/* ============================================================================
 * 1. ย่อโลกมายำ — Pop & Magnify Bumper (9:16, 3 วินาที / 90 เฟรม)
 * สไตล์สดใส สนุกสนาน เหมาะกับ Reels / YouTube Shorts
 * ============================================================================ */
export const YaolokPopBumper: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const logoScale = spring({
    frame: Math.max(0, frame - 4),
    fps,
    config: { damping: 11, stiffness: 140, mass: 0.9 },
  });

  const logoRotate = interpolate(
    spring({ frame: Math.max(0, frame - 4), fps, config: { damping: 14, stiffness: 120 } }),
    [0, 1],
    [-12, 0]
  );

  const ringProgress = spring({
    frame: Math.max(0, frame - 8),
    fps,
    config: { damping: 18, stiffness: 90 },
  });

  const subOpacity = interpolate(frame, [32, 46], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });
  const subY = interpolate(frame, [32, 46], [18, 0], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

  const exitOpacity = interpolate(frame, [76, 89], [1, 0], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

  return (
    <AbsoluteFill
      style={{
        background: 'radial-gradient(circle at 50% 42%, #0F2942 0%, #071322 72%, #040A14 100%)',
        fontFamily: THAI_FONT_FAMILY,
        opacity: exitOpacity,
      }}
    >
      <ThaiFontLoader />
      <ParticleField count={45} color="#7DD3FC" drift={24} size={5} bokehRatio={0.35} seed="yl-pop" />

      {/* วงแหวนขยายรอบโลโก้ */}
      <AbsoluteFill style={{ justifyContent: 'center', alignItems: 'center', marginTop: -120 }}>
        <div
          style={{
            width: 440,
            height: 440,
            borderRadius: '50%',
            border: '6px solid rgba(56, 189, 248, 0.35)',
            transform: `scale(${0.6 + ringProgress * 0.55})`,
            opacity: Math.max(0, 1 - ringProgress * 0.65),
            position: 'absolute',
          }}
        />
        <div
          style={{
            width: 360,
            height: 360,
            borderRadius: '50%',
            background: 'radial-gradient(circle, rgba(255,255,255,0.98) 0%, rgba(224,242,254,0.95) 100%)',
            boxShadow: '0 24px 70px rgba(14, 165, 233, 0.45), 0 0 0 10px rgba(250, 204, 21, 0.85)',
            display: 'flex',
            justifyContent: 'center',
            alignItems: 'center',
            transform: `scale(${logoScale}) rotate(${logoRotate}deg)`,
          }}
        >
          <Img
            src={staticFile('logos/yaolokmayam.png')}
            style={{ width: 290, height: 290, objectFit: 'contain' }}
          />
        </div>
      </AbsoluteFill>

      {/* ชื่อช่อง + สโลแกน */}
      <AbsoluteFill
        style={{
          justifyContent: 'center',
          alignItems: 'center',
          paddingTop: 430,
          paddingLeft: 64,
          paddingRight: 64,
        }}
      >
        <KineticTitle
          text="ย่อโลกมายำ"
          highlight="ย่อโลก"
          startFrame={18}
          fontSize={84}
          accent="#FACC15"
          accentSecondary="#38BDF8"
          color="#FFFFFF"
          staggerFrames={4}
        />
        <div
          style={{
            marginTop: 22,
            padding: '12px 32px',
            borderRadius: 999,
            background: 'rgba(56, 189, 248, 0.16)',
            border: '2px solid rgba(56, 189, 248, 0.45)',
            color: '#E0F2FE',
            fontSize: 34,
            fontWeight: 700,
            lineHeight: 1.4,
            opacity: subOpacity,
            transform: `translateY(${subY}px)`,
          }}
        >
          เข้าใจง่ายใน 60 วินาที
        </div>
      </AbsoluteFill>

      <LightLeakFlash at={[6]} durationFrames={16} color="#38BDF8" secondaryColor="#FACC15" intensity={0.45} />
      <FilmGrainVignette grain={0.04} vignette={0.45} />
    </AbsoluteFill>
  );
};

/* ============================================================================
 * 2. ย่อโลกมายำ — Clean Tech / News Ident (16:9, 3.5 วินาที / 105 เฟรม)
 * สไตล์สะอาดตา มืออาชีพ เหมาะกับ YouTube 16:9 / คลิปข่าว-ความรู้
 * ============================================================================ */
export const YaolokNewsIdent: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps, width, height } = useVideoConfig();
  const isVertical = height > width;

  const slideIn = spring({
    frame: Math.max(0, frame - 6),
    fps,
    config: { damping: 15, stiffness: 120 },
  });

  const barWidth = interpolate(
    spring({ frame: Math.max(0, frame - 18), fps, config: { damping: 18, stiffness: 100 } }),
    [0, 1],
    [0, isVertical ? 480 : 560]
  );

  const badgeOpacity = interpolate(frame, [38, 52], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

  const exitOpacity = interpolate(frame, [90, 104], [1, 0], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

  return (
    <AbsoluteFill
      style={{
        background: 'linear-gradient(135deg, #081226 0%, #0E2447 55%, #071429 100%)',
        fontFamily: THAI_FONT_FAMILY,
        opacity: exitOpacity,
      }}
    >
      <ThaiFontLoader />
      {/* เส้นกริดบางๆ ด้านหลัง */}
      <AbsoluteFill
        style={{
          backgroundImage:
            'linear-gradient(rgba(56,189,248,0.06) 1px, transparent 1px), linear-gradient(90deg, rgba(56,189,248,0.06) 1px, transparent 1px)',
          backgroundSize: '64px 64px',
        }}
      />

      <AbsoluteFill
        style={{
          flexDirection: isVertical ? 'column' : 'row',
          alignItems: 'center',
          justifyContent: 'center',
          gap: isVertical ? 44 : 56,
          padding: isVertical ? '0 64px' : '0 120px',
        }}
      >
        {/* โลโก้ */}
        <div
          style={{
            width: isVertical ? 280 : 300,
            height: isVertical ? 280 : 300,
            borderRadius: 48,
            background: '#FFFFFF',
            boxShadow: '0 24px 60px rgba(0,0,0,0.45), 0 0 0 6px #FACC15',
            display: 'flex',
            justifyContent: 'center',
            alignItems: 'center',
            transform: isVertical
              ? `translateY(${(1 - slideIn) * -80}px) scale(${0.85 + slideIn * 0.15})`
              : `translateX(${(1 - slideIn) * -120}px) scale(${0.85 + slideIn * 0.15})`,
            opacity: slideIn,
          }}
        >
          <Img
            src={staticFile('logos/yaolokmayam.png')}
            style={{ width: isVertical ? 230 : 250, height: isVertical ? 230 : 250, objectFit: 'contain' }}
          />
        </div>

        {/* ข้อความ */}
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            alignItems: isVertical ? 'center' : 'flex-start',
          }}
        >
          <KineticTitle
            text="ย่อโลกมายำ"
            highlight="มายำ"
            startFrame={14}
            fontSize={isVertical ? 84 : 96}
            align={isVertical ? 'center' : 'left'}
            accent="#FACC15"
            accentSecondary="#38BDF8"
            color="#FFFFFF"
            staggerFrames={4}
          />
          <div
            style={{
              height: 6,
              width: barWidth,
              borderRadius: 3,
              background: 'linear-gradient(90deg, #FACC15 0%, #38BDF8 100%)',
              marginTop: 14,
              marginBottom: 20,
            }}
          />
          <div
            style={{
              color: '#CBD5E1',
              fontSize: isVertical ? 30 : 34,
              fontWeight: 600,
              lineHeight: 1.4,
              textAlign: isVertical ? 'center' : 'left',
              opacity: badgeOpacity,
            }}
          >
            ข่าวสาร · เทคโนโลยี · ประวัติศาสตร์ · สุขภาพ
          </div>
        </div>
      </AbsoluteFill>

      <FilmGrainVignette grain={0.04} vignette={0.5} />
    </AbsoluteFill>
  );
};

/* ============================================================================
 * SVG โคมไฟอิสลามสำหรับเพจ "ใจที่สงบเมื่อรำลึก"
 * ============================================================================ */
const IslamicLanternIcon: React.FC<{ glowIntensity?: number; scale?: number }> = ({
  glowIntensity = 1,
  scale = 1,
}) => (
  <svg
    width={220 * scale}
    height={280 * scale}
    viewBox="0 0 220 280"
    fill="none"
    style={{ filter: `drop-shadow(0 0 ${24 * glowIntensity}px rgba(255, 209, 102, 0.75))` }}
  >
    {/* ห่วงแขวน */}
    <circle cx="110" cy="24" r="10" stroke="#FFD166" strokeWidth="4" />
    <line x1="110" y1="34" x2="110" y2="52" stroke="#FFD166" strokeWidth="4" />
    {/* ยอดโดม */}
    <path d="M72 86 C72 60, 110 48, 110 48 C110 48, 148 60, 148 86 Z" fill="#D4A373" stroke="#FFD166" strokeWidth="3" />
    {/* ตัวโคม */}
    <path d="M68 86 L152 86 L142 204 L78 204 Z" fill="rgba(255, 217, 160, 0.16)" stroke="#FFD166" strokeWidth="4" />
    {/* แสงเทียนด้านใน */}
    <ellipse cx="110" cy="150" rx="28" ry="42" fill="rgba(255, 209, 102, 0.35)" />
    <path d="M110 118 C122 138, 122 162, 110 170 C98 162, 98 138, 110 118 Z" fill="#FFF4DC" />
    {/* ซุ้มโค้งด้านใน */}
    <path d="M88 204 L88 132 C88 116, 110 106, 110 106 C110 106, 132 116, 132 132 L132 204" stroke="#FFD166" strokeWidth="2.5" />
    {/* ฐานโคม */}
    <path d="M64 204 L156 204 L144 226 L76 226 Z" fill="#D4A373" stroke="#FFD166" strokeWidth="3" />
    {/* เงาสะท้อนผิวน้ำ */}
    <ellipse cx="110" cy="248" rx="54" ry="8" fill="rgba(255, 209, 102, 0.25)" />
  </svg>
);

/* ============================================================================
 * 3. ใจที่สงบเมื่อรำลึก — Dawn Serenity Reveal (9:16, 4 วินาที / 120 เฟรม)
 * สไตล์ Cinematic อบอุ่น สงบ ลุ่มลึก เหมาะกับ Reels / Shorts
 * ============================================================================ */
export const JaisangobDawnReveal: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const skyProgress = interpolate(frame, [0, 90], [0.15, 0.65], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

  const lanternScale = spring({
    frame: Math.max(0, frame - 8),
    fps,
    config: { damping: 16, stiffness: 80 },
  });

  const glowPulse = 0.85 + Math.sin(frame * 0.12) * 0.15;

  const subOpacity = interpolate(frame, [48, 66], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

  const exitOpacity = interpolate(frame, [104, 119], [1, 0], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

  return (
    <AbsoluteFill style={{ fontFamily: THAI_FONT_FAMILY, opacity: exitOpacity }}>
      <ThaiFontLoader />
      <DawnSky progress={skyProgress} sunYStart={0.78} sunYEnd={0.34} showStars showHorizonHaze />
      <IslamicPattern opacity={0.07} color="#FFD9A0" tileSize={180} rotationSpeed={0.8} />
      <LightRays count={10} color="#FFD9A0" intensity={0.35} originY={0.36} />
      <ParticleField count={55} color="#FFE8B6" drift={20} size={4} bokehRatio={0.4} seed="js-dawn" />

      <AbsoluteFill style={{ justifyContent: 'center', alignItems: 'center', marginTop: -140 }}>
        <div style={{ transform: `scale(${lanternScale})`, opacity: lanternScale }}>
          <IslamicLanternIcon glowIntensity={glowPulse} scale={1.1} />
        </div>
      </AbsoluteFill>

      <AbsoluteFill
        style={{
          justifyContent: 'center',
          alignItems: 'center',
          paddingTop: 380,
          paddingLeft: 64,
          paddingRight: 64,
        }}
      >
        <KineticTitle
          text="ใจที่สงบเมื่อรำลึก"
          highlight="ใจที่สงบ"
          startFrame={26}
          fontSize={72}
          accent="#FFD166"
          accentSecondary="#FFF4DC"
          color="#FFFFFF"
          staggerFrames={5}
        />
        <div
          style={{
            marginTop: 22,
            color: '#FDE68A',
            fontSize: 32,
            fontWeight: 500,
            lineHeight: 1.5,
            textAlign: 'center',
            opacity: subOpacity,
          }}
        >
          พื้นที่ใคร่ครวญความหมายของชีวิต
        </div>
      </AbsoluteFill>

      <LightLeakFlash at={[10]} durationFrames={20} color="#FFD9A0" secondaryColor="#F28C5B" intensity={0.5} />
      <FilmGrainVignette grain={0.05} vignette={0.55} />
    </AbsoluteFill>
  );
};

/* ============================================================================
 * 4. ใจที่สงบเมื่อรำลึก — Minimalist Gold Calligraphic Bumper (16:9, 3 วิ / 90 เฟรม)
 * สไตล์มินิมอล หรูหรา สงบ สำหรับปิดท้ายหรือเปิดคลิป 16:9
 * ============================================================================ */
export const JaisangobMinimalGold: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps, width, height } = useVideoConfig();
  const isVertical = height > width;

  const ringScale = spring({
    frame: Math.max(0, frame - 4),
    fps,
    config: { damping: 18, stiffness: 85 },
  });

  const subOpacity = interpolate(frame, [34, 48], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

  const exitOpacity = interpolate(frame, [76, 89], [1, 0], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

  const ringSize = isVertical ? 640 : 580;

  return (
    <AbsoluteFill
      style={{
        background: 'radial-gradient(circle at 50% 50%, #0D1F2D 0%, #061018 75%, #03070B 100%)',
        fontFamily: THAI_FONT_FAMILY,
        opacity: exitOpacity,
      }}
    >
      <ThaiFontLoader />
      <IslamicPattern opacity={0.06} color="#FFD166" tileSize={200} rotationSpeed={0.6} />
      <ParticleField count={35} color="#FFD9A0" drift={16} size={3.5} bokehRatio={0.3} seed="js-min" />

      <AbsoluteFill style={{ justifyContent: 'center', alignItems: 'center', padding: '0 64px' }}>
        {/* วงแหวนทองคำ */}
        <div
          style={{
            width: ringSize,
            height: ringSize,
            borderRadius: '50%',
            border: '2px solid rgba(255, 209, 102, 0.35)',
            boxShadow: '0 0 60px rgba(255, 209, 102, 0.12) inset',
            transform: `scale(${ringScale})`,
            position: 'absolute',
          }}
        />
        <div style={{ marginBottom: 18, transform: `scale(${ringScale})` }}>
          <IslamicLanternIcon glowIntensity={0.9} scale={isVertical ? 0.72 : 0.62} />
        </div>
        <KineticTitle
          text="ใจที่สงบเมื่อรำลึก"
          highlight="เมื่อรำลึก"
          startFrame={16}
          fontSize={isVertical ? 70 : 82}
          accent="#FFD166"
          accentSecondary="#FFF4DC"
          color="#FFFFFF"
          staggerFrames={4}
        />
        <div
          style={{
            marginTop: 18,
            color: '#CBD5E1',
            fontSize: isVertical ? 28 : 30,
            fontWeight: 500,
            lineHeight: 1.4,
            textAlign: 'center',
            opacity: subOpacity,
            letterSpacing: 1,
          }}
        >
          ความสงบที่แท้จริงเริ่มต้นจากการรำลึกถึงพระองค์
        </div>
      </AbsoluteFill>

      <FilmGrainVignette grain={0.05} vignette={0.6} />
    </AbsoluteFill>
  );
};
