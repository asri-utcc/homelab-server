import React from 'react';
import {
  AbsoluteFill,
  Easing,
  Img,
  Sequence,
  interpolate,
  spring,
  staticFile,
  useCurrentFrame,
  useVideoConfig,
} from 'remotion';
import { ThaiFontLoader, THAI_FONT_FAMILY } from '../../components/ThaiFontLoader';
import {
  FilmGrainVignette,
  KaraokeSubtitle,
  KineticTitle,
  LightLeakFlash,
  ParticleField,
} from '../../components/fx';

export interface TimelineScene {
  id: string;
  title?: string;
  startSec: number;
  endSec: number;
  startFrame: number;
  durationFrames: number;
}

export interface PdfStudioGuideProps {
  fps?: number;
  totalFrames?: number;
  scenes?: TimelineScene[];
  cues?: Array<{ text: string; highlight?: string; startFrame: number; endFrame: number }>;
}

const BG = '#0B1226';
const BRAND = '#E5484D';
const RING = '#FFC53D';

// Screenshot space: 920 x 1800 CSS-pixel capture (460px mobile viewport @2x)
const IMG_W = 920;
const IMG_H = 1800;
const PHONE_W = 640;
const S = PHONE_W / IMG_W;
const VIEW_H = 1010;
const PHONE_TOP = 410;
const BEZEL = 14;

type Rect = [number, number, number, number];
type Hi = { from: number; to: number; rect: Rect };
type Tap = { at: number; x: number; y: number };
type Shot = {
  src: string;
  from: number;
  to: number;
  focus: [number, number];
  hi?: Hi[];
  tap?: Tap[];
};

// All times are absolute seconds on the narration timeline (see timeline.json cues).
const SHOTS: Shot[] = [
  {
    src: 'home.png',
    from: 0,
    to: 10.36,
    focus: [480, 480],
    hi: [
      { from: 2.26, to: 4.45, rect: [24, 20, 280, 62] },
      { from: 4.8, to: 7.8, rect: [30, 352, 862, 68] },
      { from: 8.3, to: 10.36, rect: [260, 518, 400, 100] },
    ],
    tap: [{ at: 9.7, x: 460, y: 568 }],
  },
  {
    src: 'search.png',
    from: 10.36,
    to: 14.52,
    focus: [420, 420],
    hi: [
      { from: 10.5, to: 12.5, rect: [24, 104, 872, 90] },
      { from: 12.6, to: 14.52, rect: [218, 207, 676, 190] },
    ],
  },
  {
    src: 'suggest.png',
    from: 14.52,
    to: 16.64,
    focus: [1000, 1000],
    hi: [{ from: 14.9, to: 16.64, rect: [64, 1146, 386, 196] }],
    tap: [{ at: 16.2, x: 257, y: 1243 }],
  },
  {
    src: 'tool.png',
    from: 16.64,
    to: 18.8,
    focus: [620, 900],
    hi: [{ from: 17.0, to: 18.8, rect: [62, 786, 796, 240] }],
  },
  {
    src: 'runbtn.png',
    from: 18.8,
    to: 25.26,
    focus: [1500, 1560],
    hi: [{ from: 19.2, to: 22.3, rect: [62, 1558, 796, 112] }],
    tap: [{ at: 21.5, x: 460, y: 1612 }],
  },
  {
    src: 'result.png',
    from: 25.26,
    to: 27.3,
    focus: [1300, 1330],
    hi: [{ from: 25.5, to: 26.9, rect: [24, 1110, 872, 590] }],
    tap: [{ at: 27.0, x: 507, y: 1325 }],
  },
  {
    src: 'viewer.png',
    from: 27.3,
    to: 29.51,
    focus: [700, 900],
    hi: [{ from: 27.6, to: 29.5, rect: [24, 54, 872, 270] }],
  },
  {
    src: 'result.png',
    from: 29.51,
    to: 31.0,
    focus: [1380, 1420],
    hi: [{ from: 29.7, to: 31.0, rect: [64, 1410, 792, 180] }],
    tap: [{ at: 30.7, x: 389, y: 1460 }],
  },
  {
    src: 'organize.png',
    from: 31.0,
    to: 32.91,
    focus: [800, 900],
    hi: [{ from: 31.3, to: 32.9, rect: [54, 1008, 640, 340] }],
  },
  {
    src: 'vault.png',
    from: 32.91,
    to: 43.09,
    focus: [800, 1100],
    hi: [
      { from: 33.3, to: 36.7, rect: [62, 808, 796, 244] },
      { from: 36.9, to: 38.8, rect: [88, 970, 500, 62] },
    ],
    tap: [{ at: 38.1, x: 155, y: 998 }],
  },
  {
    src: 'home.png',
    from: 43.09,
    to: 99,
    focus: [480, 480],
    hi: [{ from: 46.0, to: 99, rect: [260, 518, 400, 100] }],
    tap: [{ at: 48.0, x: 460, y: 568 }],
  },
];

type Callout = { from: number; to: number; icon: string; text: string };
const CALLOUTS: Callout[] = [
  { from: 4.8, to: 7.9, icon: '🧰', text: '53 เครื่องมือ · 3 ขั้นตอน' },
  { from: 14.6, to: 16.6, icon: '✨', text: 'ระบบแนะนำงานให้เอง' },
  { from: 22.4, to: 25.0, icon: '⚡', text: 'ทำในเบราว์เซอร์ ไม่กินแรงเซิร์ฟเวอร์' },
  { from: 33.3, to: 36.7, icon: '📁', text: 'ต้นฉบับ + ไฟล์ที่แก้แล้ว เก็บให้ครบ' },
  { from: 29.7, to: 31.0, icon: '➕', text: 'ทำต่อได้ทันที ไม่ต้องอัปโหลดซ้ำ' },
];

const SCENE_LABEL: Record<string, string> = {
  s1_intro: 'PDF STUDIO · 1 นาที',
  s2_pick: 'STEP 1 / 3',
  s3_work: 'STEP 2 / 3',
  s4_result: 'STEP 3 / 3',
  s5_vault_offload: 'BONUS',
  s6_outro: 'พร้อมใช้งานแล้ว',
};

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

const HighlightRing: React.FC<{ hi: Hi; fps: number }> = ({ hi, fps }) => {
  const frame = useCurrentFrame();
  const a = hi.from * fps;
  const b = hi.to * fps;
  if (frame < a - 2 || frame > b + 8) return null;
  const opacity = interpolate(frame, [a, a + 6, b - 4, b + 6], [0, 1, 1, 0], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });
  const pulse = 1 + Math.sin((frame - a) / 5) * 0.012;
  const [x, y, w, h] = hi.rect;
  return (
    <div
      style={{
        position: 'absolute',
        left: x - 8,
        top: y - 8,
        width: w + 16,
        height: h + 16,
        borderRadius: 30,
        border: `8px solid ${RING}`,
        boxShadow: `0 0 0 3000px rgba(8, 12, 28, ${0.26 * opacity}), 0 0 36px ${RING}`,
        opacity,
        transform: `scale(${pulse})`,
      }}
    />
  );
};

const Pointer: React.FC<{ tap: Tap; fps: number }> = ({ tap, fps }) => {
  const frame = useCurrentFrame();
  const t = tap.at * fps;
  if (frame < t - 30 || frame > t + 24) return null;
  const travel = interpolate(frame, [t - 28, t - 3], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
    easing: Easing.out(Easing.cubic),
  });
  const px = tap.x + (1 - travel) * 260;
  const py = tap.y + (1 - travel) * 360;
  const press = interpolate(frame, [t - 2, t + 2, t + 8], [1, 0.82, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });
  const opacity = interpolate(frame, [t - 28, t - 20, t + 14, t + 24], [0, 1, 1, 0], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });
  const rp = interpolate(frame, [t, t + 22], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });
  return (
    <>
      {frame >= t && (
        <div
          style={{
            position: 'absolute',
            left: tap.x - 120 * rp - 20,
            top: tap.y - 120 * rp - 20,
            width: 240 * rp + 40,
            height: 240 * rp + 40,
            borderRadius: '50%',
            border: `10px solid ${BRAND}`,
            opacity: (1 - rp) * 0.85,
          }}
        />
      )}
      <svg
        width="92"
        height="110"
        viewBox="0 0 24 28"
        style={{
          position: 'absolute',
          left: px - 6,
          top: py - 4,
          opacity,
          transform: `scale(${press})`,
          transformOrigin: '6px 4px',
          filter: 'drop-shadow(0 6px 8px rgba(0,0,0,0.35))',
        }}
      >
        <path
          d="M4 2 L4 22 L9 17.5 L12.5 25 L16 23.5 L12.6 16.2 L19.5 16 Z"
          fill="#FFFFFF"
          stroke="#0F172A"
          strokeWidth="1.5"
          strokeLinejoin="round"
        />
      </svg>
    </>
  );
};

const ShotLayer: React.FC<{ shot: Shot; fps: number }> = ({ shot, fps }) => {
  const frame = useCurrentFrame();
  const a = shot.from * fps;
  const b = shot.to * fps;
  if (frame < a || frame > b + 10) return null;
  const fadeIn = interpolate(frame, [a, a + 9], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });
  const prog = interpolate(frame, [a, Math.min(b, a + 150)], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
    easing: Easing.inOut(Easing.cubic),
  });
  const focus = shot.focus[0] + (shot.focus[1] - shot.focus[0]) * prog;
  const offset = clamp(focus * S - VIEW_H * 0.5, 0, IMG_H * S - VIEW_H);
  return (
    <div style={{ position: 'absolute', inset: 0, opacity: fadeIn }}>
      <div
        style={{
          position: 'absolute',
          left: 0,
          top: -offset,
          width: IMG_W,
          height: IMG_H,
          transform: `scale(${S})`,
          transformOrigin: '0 0',
        }}
      >
        <Img src={staticFile(`pdf-studio-guide/${shot.src}`)} style={{ width: IMG_W, height: IMG_H, display: 'block' }} />
        {(shot.hi || []).map((h, i) => (
          <HighlightRing key={i} hi={h} fps={fps} />
        ))}
        {(shot.tap || []).map((t, i) => (
          <Pointer key={i} tap={t} fps={fps} />
        ))}
      </div>
    </div>
  );
};

const OffloadDiagram: React.FC<{ from: number; fps: number }> = ({ from, fps }) => {
  const frame = useCurrentFrame();
  const local = frame - from * fps;
  if (local < -2) return null;
  const fade = interpolate(local, [0, 10], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });
  const pop = (d: number) =>
    spring({ fps, frame: Math.max(0, local - d), config: { damping: 15, stiffness: 140 } });
  const card = (p: number): React.CSSProperties => ({
    opacity: p,
    transform: `translateY(${interpolate(p, [0, 1], [30, 0])}px) scale(${interpolate(p, [0, 1], [0.92, 1])})`,
  });
  const label: React.CSSProperties = {
    fontFamily: THAI_FONT_FAMILY,
    fontWeight: 700,
    color: '#FFFFFF',
    lineHeight: 1.45,
    textAlign: 'center',
  };
  return (
    <div
      style={{
        position: 'absolute',
        inset: 0,
        opacity: fade,
        background: 'linear-gradient(180deg, #0F172A 0%, #1E293B 100%)',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 26,
        padding: 36,
      }}
    >
      <div style={{ ...card(pop(0)), background: 'rgba(255,255,255,0.08)', border: '2px solid rgba(255,255,255,0.2)', borderRadius: 28, padding: '22px 34px', width: 480 }}>
        <div style={{ ...label, fontSize: 40 }}>📕 ไฟล์ PDF ของคุณ</div>
      </div>
      <div style={{ ...card(pop(10)), ...label, fontSize: 52, color: RING }}>⬇</div>
      <div style={{ ...card(pop(18)), background: 'linear-gradient(135deg, rgba(229,72,77,0.32), rgba(229,72,77,0.12))', border: `2px solid ${BRAND}`, borderRadius: 28, padding: '22px 34px', width: 480 }}>
        <div style={{ ...label, fontSize: 40 }}>🖥️ เครื่องลูกข่าย</div>
        <div style={{ ...label, fontSize: 26, fontWeight: 400, color: 'rgba(255,255,255,0.8)' }}>ช่วยแปลงให้ในเบื้องหลัง</div>
      </div>
      <div style={{ ...card(pop(28)), ...label, fontSize: 52, color: RING }}>⬇</div>
      <div style={{ ...card(pop(36)), display: 'flex', gap: 14 }}>
        {['📘 Word', '📗 Excel', '📽️ PPT'].map((t) => (
          <div key={t} style={{ ...label, fontSize: 30, background: 'rgba(74,222,128,0.16)', border: '2px solid #4ADE80', borderRadius: 22, padding: '14px 20px' }}>
            {t}
          </div>
        ))}
      </div>
    </div>
  );
};

const CalloutPill: React.FC<{ c: Callout; fps: number }> = ({ c, fps }) => {
  const frame = useCurrentFrame();
  const a = c.from * fps;
  const b = c.to * fps;
  if (frame < a || frame > b + 8) return null;
  const p = spring({ fps, frame: frame - a, config: { damping: 14, stiffness: 170 } });
  const out = interpolate(frame, [b - 4, b + 6], [1, 0], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });
  return (
    <div
      style={{
        position: 'absolute',
        left: 0,
        right: 0,
        top: PHONE_TOP + VIEW_H - 30,
        display: 'flex',
        justifyContent: 'center',
        opacity: out,
        transform: `translateY(${interpolate(p, [0, 1], [40, 0])}px) scale(${interpolate(p, [0, 1], [0.9, 1])})`,
      }}
    >
      <div
        style={{
          background: BRAND,
          color: '#FFFFFF',
          fontFamily: THAI_FONT_FAMILY,
          fontWeight: 700,
          fontSize: 38,
          lineHeight: 1.45,
          padding: '12px 34px',
          borderRadius: 999,
          boxShadow: '0 14px 34px rgba(229,72,77,0.45)',
          border: '3px solid rgba(255,255,255,0.9)',
          whiteSpace: 'nowrap',
        }}
      >
        {c.icon} {c.text}
      </div>
    </div>
  );
};

const OutroBadge: React.FC<{ from: number; fps: number }> = ({ from, fps }) => {
  const frame = useCurrentFrame();
  const local = frame - from * fps;
  if (local < 0) return null;
  const p = spring({ fps, frame: local, config: { damping: 13, stiffness: 120 } });
  return (
    <div
      style={{
        position: 'absolute',
        left: 0,
        right: 0,
        top: PHONE_TOP + VIEW_H - 120,
        display: 'flex',
        justifyContent: 'center',
        transform: `scale(${interpolate(p, [0, 1], [0.6, 1])})`,
        opacity: p,
      }}
    >
      <div
        style={{
          background: 'linear-gradient(135deg, #FFFFFF, #FFE8B6)',
          color: '#0F172A',
          fontFamily: THAI_FONT_FAMILY,
          fontWeight: 700,
          fontSize: 44,
          lineHeight: 1.45,
          padding: '16px 44px',
          borderRadius: 999,
          boxShadow: '0 18px 44px rgba(255,197,61,0.5)',
        }}
      >
        📄 เปิดใช้ได้เลยที่ /pdf
      </div>
    </div>
  );
};

const SceneHeader: React.FC<{ scene: TimelineScene }> = ({ scene }) => (
  <div
    style={{
      position: 'absolute',
      top: 160,
      left: 60,
      right: 60,
      display: 'flex',
      flexDirection: 'column',
      alignItems: 'center',
      gap: 10,
    }}
  >
    <div
      style={{
        fontFamily: THAI_FONT_FAMILY,
        fontSize: 28,
        fontWeight: 700,
        letterSpacing: 3,
        color: RING,
        lineHeight: 1.45,
      }}
    >
      {SCENE_LABEL[scene.id] || ''}
    </div>
    <KineticTitle text={scene.title || ''} fontSize={58} accent={RING} accentSecondary="#FFFFFF" />
  </div>
);

export const PdfStudioGuide: React.FC<PdfStudioGuideProps> = ({ scenes = [], cues = [] }) => {
  const { fps } = useVideoConfig();
  const frame = useCurrentFrame();
  const bob = Math.sin(frame / 38) * 5;

  return (
    <AbsoluteFill style={{ backgroundColor: BG }}>
      <ThaiFontLoader />
      <AbsoluteFill
        style={{
          background:
            'radial-gradient(circle at 50% 70%, rgba(229,72,77,0.28) 0%, rgba(11,18,38,0.0) 55%), linear-gradient(180deg, #0B1226 0%, #14213F 100%)',
        }}
      />
      <ParticleField count={40} color="#FFB4B6" size={4} opacity={0.4} />

      {scenes.map((sc) => (
        <Sequence key={sc.id} from={sc.startFrame} durationInFrames={Math.max(1, sc.durationFrames)}>
          <SceneHeader scene={sc} />
        </Sequence>
      ))}

      {/* Phone */}
      <div
        style={{
          position: 'absolute',
          left: (1080 - PHONE_W - BEZEL * 2) / 2,
          top: PHONE_TOP - BEZEL + bob,
          width: PHONE_W + BEZEL * 2,
          height: VIEW_H + BEZEL * 2,
          background: '#020617',
          borderRadius: 60,
          border: '2px solid rgba(255,255,255,0.2)',
          boxShadow: '0 40px 90px rgba(0,0,0,0.55), 0 0 80px rgba(229,72,77,0.22)',
        }}
      >
        <div
          style={{
            position: 'absolute',
            left: BEZEL,
            top: BEZEL,
            width: PHONE_W,
            height: VIEW_H,
            borderRadius: 46,
            overflow: 'hidden',
            background: '#F5F6F8',
          }}
        >
          {SHOTS.map((s, i) => (
            <ShotLayer key={i} shot={s} fps={fps} />
          ))}
          <OffloadDiagram from={38.81} fps={fps} />
        </div>
      </div>

      {CALLOUTS.map((c, i) => (
        <CalloutPill key={i} c={c} fps={fps} />
      ))}
      <OutroBadge from={45.47} fps={fps} />

      <LightLeakFlash
        at={scenes.slice(1).map((s) => s.startFrame)}
        color="#FFB4B6"
        secondaryColor={BRAND}
        intensity={0.55}
      />

      <KaraokeSubtitle cues={cues} accentColor={RING} bottomOffset={300} theme="dark" fontSize={38} />
      <FilmGrainVignette grain={0.04} vignette={0.4} />
    </AbsoluteFill>
  );
};
