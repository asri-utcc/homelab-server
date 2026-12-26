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
  LightLeakFlash,
  ParticleField,
  type SubtitleCue,
  type WordBoundary,
} from '../../components/fx';

export interface GuideTimelineScene {
  id: string;
  badge?: string;
  title?: string;
  startSec: number;
  speechStartSec?: number;
  endSec: number;
  startFrame: number;
  durationFrames: number;
  endFrame: number;
  cues?: SubtitleCue[];
  wordBoundaries?: WordBoundary[];
}

export interface WahidAndroidGuideProps {
  fps?: number;
  totalFrames?: number;
  scenes?: GuideTimelineScene[];
}

export const DEFAULT_WAHID_ANDROID_PROPS: Required<WahidAndroidGuideProps> = {
  fps: 30,
  totalFrames: 4098,
  scenes: [
    { id: 's1_intro', badge: '01', title: '2 ทางเข้าด่วนบนมือถือ Android', startSec: 0, endSec: 14.32, startFrame: 0, durationFrames: 430, endFrame: 430 },
    { id: 's2_command', badge: '02', title: 'ศูนย์บัญชาการ AI & หิวดึก SOS', startSec: 14.32, endSec: 32.02, startFrame: 430, durationFrames: 531, endFrame: 961 },
    { id: 's3_food_cam', badge: '03', title: 'ถ่ายรูปอาหาร AI นับแคล & ดื่มน้ำ', startSec: 32.02, endSec: 48.48, startFrame: 961, durationFrames: 494, endFrame: 1455 },
    { id: 's4_scale_watch', badge: '04', title: 'เครื่องชั่ง S400 & REDMI Watch 6', startSec: 48.48, endSec: 65.14, startFrame: 1455, durationFrames: 499, endFrame: 1954 },
    { id: 's5_workout', badge: '05', title: 'สตูดิโอท่าเวทแอนิเมชัน 18 ท่า', startSec: 65.14, endSec: 81.69, startFrame: 1954, durationFrames: 497, endFrame: 2451 },
    { id: 's6_calls_watch', badge: '06', title: 'โทรเตือนแก้พฤติกรรม & โทรจากข้อมือ', startSec: 81.69, endSec: 101.16, startFrame: 2451, durationFrames: 584, endFrame: 3035 },
    { id: 's7_settings', badge: '07', title: 'ศูนย์ตั้งค่ายืดหยุ่น ปรับได้ทุกจุด', startSec: 101.16, endSec: 119.54, startFrame: 3035, durationFrames: 551, endFrame: 3586 },
    { id: 's8_outro', badge: '08', title: '3 จังหวะทองคำ สู่เป้าหมาย 80 กก.', startSec: 119.54, endSec: 136.59, startFrame: 3586, durationFrames: 512, endFrame: 4098 },
  ],
};

// Palette — Wahid Bio-OS Dark Bio-Telemetry Studio
const PAL = {
  bgDeep: '#050912',
  bgMid: '#0A1322',
  surface: '#0E1726',
  surfaceHi: '#152236',
  jade: '#14D498',
  cyan: '#22D3EE',
  amber: '#F5A623',
  coral: '#F2546B',
  indigo: '#818CF8',
  ink: '#F3F6FA',
  muted: '#94A3B8',
  border: 'rgba(148,163,184,0.2)',
};

const CLAMP = { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' } as const;

// Android phone logical geometry inside 1080x1920 Safe Zone
// Top Safe: 0..150 | Header: 150..248 | Phone: 264..1560 (H=1296, W=608) | Subtitles: 1580..1660 | Bottom Safe: 1660..1920
const SCREEN_LOGICAL_W = 390;
const STATUS_H = 28;
const WEB_H = 776;
const NAV_H = 62;
const FULL_LOGICAL_H = STATUS_H + WEB_H + NAV_H; // 866

const PHONE_SCALE = 1.46; // 390 * 1.46 = 569.4px wide, 866 * 1.46 = 1264.4px tall
const INNER_W = Math.round(SCREEN_LOGICAL_W * PHONE_SCALE); // 569
const INNER_H = Math.round(FULL_LOGICAL_H * PHONE_SCALE); // 1264
const BEZEL = 16;
const FRAME_W = INNER_W + BEZEL * 2; // 601
const FRAME_H = INNER_H + BEZEL * 2; // 1296
const PHONE_LEFT = Math.round((1080 - FRAME_W) / 2); // 240
const PHONE_TOP = 264;

type Rect = [number, number, number, number]; // [x, y, w, h] in 390x776 webview space (or full logical space)

const STEP_META: Record<string, { pill: string; title: string; accent: string }> = {
  s1_intro: { pill: 'STEP 01 · เริ่มต้นบน ANDROID', title: '2 ทางเข้าด่วนบนมือถือ', accent: PAL.jade },
  s2_command: { pill: 'STEP 02 · ศูนย์บัญชาการ AI', title: 'Bio-Twin · วิเคราะห์ · หิวดึก SOS', accent: PAL.cyan },
  s3_food_cam: { pill: 'STEP 03 · อาหาร & น้ำดื่ม', title: 'ถ่ายรูปอาหาร AI นับแคล + น้ำ', accent: PAL.jade },
  s4_scale_watch: { pill: 'STEP 04 · อุปกรณ์สวมใส่', title: 'ชั่ง S400 & ซิงก์ REDMI Watch 6', accent: PAL.cyan },
  s5_workout: { pill: 'STEP 05 · ออกกำลังกายที่บ้าน', title: 'ท่าเวทแอนิเมชัน 18 ท่า', accent: PAL.indigo },
  s6_calls_watch: { pill: 'STEP 06 · โทรเตือนเชิงรุก', title: 'โทรฟรี ฿0 & โทรจาก Watch 6', accent: PAL.coral },
  s7_settings: { pill: 'STEP 07 · ตั้งค่ายืดหยุ่น', title: '5 สูตรด่วน · กฎ 9 ข้อ · คำนวณสด', accent: PAL.amber },
  s8_outro: { pill: 'สรุป · WAHID BIO-OS', title: '3 จังหวะทองคำ สู่เป้า 80 กก.', accent: PAL.jade },
};

// ─────────────────────────────────────────────────────────────────────────────
// Reusable Animated Primitives (100% deterministic — no CSS animation)
// ─────────────────────────────────────────────────────────────────────────────

const HighlightRing: React.FC<{
  localFrame: number;
  start: number;
  end: number;
  rect: Rect;
  color?: string;
  label?: string;
  labelPos?: 'top' | 'bottom';
}> = ({ localFrame, start, end, rect, color = PAL.amber, label, labelPos = 'top' }) => {
  if (localFrame < start - 4 || localFrame > end + 10) return null;
  const op = interpolate(localFrame, [start, start + 8, end - 6, end + 6], [0, 1, 1, 0], CLAMP);
  const pulse = 1 + Math.sin(((localFrame - start) / 14) * Math.PI) * 0.025;
  const pad = 4;
  return (
    <div
      style={{
        position: 'absolute',
        left: rect[0] - pad,
        top: rect[1] - pad,
        width: rect[2] + pad * 2,
        height: rect[3] + pad * 2,
        borderRadius: 11,
        border: `3px solid ${color}`,
        boxShadow: `0 0 0 2px rgba(5,9,18,0.65), 0 0 18px ${color}`,
        opacity: op,
        transform: `scale(${pulse})`,
        transformOrigin: '50% 50%',
        pointerEvents: 'none',
        zIndex: 25,
      }}
    >
      {label && (
        <div
          style={{
            position: 'absolute',
            left: '50%',
            top: labelPos === 'top' ? -28 : undefined,
            bottom: labelPos === 'bottom' ? -28 : undefined,
            transform: 'translateX(-50%)',
            background: color,
            color: '#041016',
            fontFamily: THAI_FONT_FAMILY,
            fontSize: 11,
            fontWeight: 800,
            lineHeight: 1.35,
            padding: '2px 9px',
            borderRadius: 999,
            whiteSpace: 'nowrap',
            boxShadow: '0 4px 12px rgba(0,0,0,0.45)',
          }}
        >
          {label}
        </div>
      )}
    </div>
  );
};

const TouchPointer: React.FC<{
  localFrame: number;
  tapAt: number;
  x: number;
  y: number;
  color?: string;
}> = ({ localFrame, tapAt, x, y, color = PAL.jade }) => {
  const enter = tapAt - 22;
  const exit = tapAt + 24;
  if (localFrame < enter || localFrame > exit) return null;

  const travel = interpolate(localFrame, [enter, tapAt - 3], [0, 1], {
    ...CLAMP,
    easing: Easing.out(Easing.cubic),
  });
  // Gentle curved approach (look-35 spec: never straight line)
  const dx = (1 - travel) * 84;
  const dy = (1 - travel) * 110 + Math.sin(travel * Math.PI) * -22;
  const px = x + dx;
  const py = y + dy;

  const op = interpolate(localFrame, [enter, enter + 7, exit - 8, exit], [0, 1, 1, 0], CLAMP);
  const press = interpolate(localFrame, [tapAt - 2, tapAt + 2, tapAt + 8], [1, 0.78, 1], CLAMP);
  const ripple = interpolate(localFrame, [tapAt, tapAt + 20], [0, 1], CLAMP);

  return (
    <div style={{ position: 'absolute', inset: 0, pointerEvents: 'none', zIndex: 35 }}>
      {localFrame >= tapAt && (
        <div
          style={{
            position: 'absolute',
            left: x - (14 + 34 * ripple),
            top: y - (14 + 34 * ripple),
            width: (14 + 34 * ripple) * 2,
            height: (14 + 34 * ripple) * 2,
            borderRadius: '50%',
            border: `3px solid ${color}`,
            background: `${color}22`,
            opacity: (1 - ripple) * 0.95,
          }}
        />
      )}
      <div
        style={{
          position: 'absolute',
          left: px - 18,
          top: py - 18,
          width: 36,
          height: 36,
          borderRadius: '50%',
          background: `radial-gradient(circle, #FFFFFF 0%, ${color}CC 52%, ${color}22 100%)`,
          border: '2.5px solid #FFFFFF',
          boxShadow: `0 6px 18px rgba(0,0,0,0.55), 0 0 18px ${color}`,
          opacity: op,
          transform: `scale(${press})`,
        }}
      />
    </div>
  );
};

// Authentic Android Status Bar (390px logical width)
const AndroidStatusBar: React.FC = () => (
  <div
    style={{
      height: STATUS_H,
      width: SCREEN_LOGICAL_W,
      background: '#070B12',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'space-between',
      padding: '0 18px',
      color: '#E2E8F0',
      fontSize: 11.5,
      fontWeight: 700,
      fontFamily: THAI_FONT_FAMILY,
      borderBottom: '1px solid rgba(148,163,184,0.08)',
      flexShrink: 0,
    }}
  >
    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
      <span>10:22</span>
      <span
        style={{
          fontSize: 9,
          color: PAL.jade,
          background: 'rgba(20,212,152,0.16)',
          padding: '1px 5px',
          borderRadius: 4,
          fontWeight: 800,
        }}
      >
        VPN
      </span>
    </div>
    {/* Camera punch hole */}
    <div
      style={{
        width: 11,
        height: 11,
        borderRadius: '50%',
        background: '#020408',
        border: '1px solid rgba(148,163,184,0.22)',
      }}
    />
    <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 10.5 }}>
      <span>5G</span>
      <span style={{ color: PAL.jade }}>●</span>
      <span>87%</span>
    </div>
  </div>
);

// Authentic Homelab Android v1.7.4 Native 5-Tab Bottom Bar
const HomelabAndroidNavBar: React.FC<{ active: 'home' | 'chat' | 'health' | 'services' | 'menu' }> = ({ active }) => {
  const tabs: Array<{ id: 'home' | 'chat' | 'health' | 'services' | 'menu'; icon: string; label: string; color: string }> = [
    { id: 'home', icon: '⌂', label: 'หน้าหลัก', color: PAL.cyan },
    { id: 'chat', icon: '✦', label: 'แชท AI', color: PAL.cyan },
    { id: 'health', icon: '♥', label: 'สุขภาพ', color: PAL.coral },
    { id: 'services', icon: '⊞', label: 'บริการ', color: PAL.cyan },
    { id: 'menu', icon: '☰', label: 'เมนู', color: PAL.amber },
  ];
  return (
    <div
      style={{
        height: NAV_H,
        width: SCREEN_LOGICAL_W,
        background: '#0A101B',
        borderTop: '1px solid rgba(34,211,238,0.24)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-around',
        padding: '0 6px 4px',
        flexShrink: 0,
      }}
    >
      {tabs.map((t) => {
        const isOn = active === t.id;
        return (
          <div
            key={t.id}
            style={{
              flex: 1,
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 2,
              padding: '5px 2px',
              borderRadius: 12,
              background: isOn ? `${t.color}20` : 'transparent',
              border: isOn ? `1px solid ${t.color}55` : '1px solid transparent',
            }}
          >
            <div
              style={{
                fontSize: 16,
                lineHeight: 1.1,
                color: isOn ? t.color : '#64748B',
                fontWeight: 800,
              }}
            >
              {t.icon}
            </div>
            <div
              style={{
                fontFamily: THAI_FONT_FAMILY,
                fontSize: 10,
                lineHeight: 1.35,
                fontWeight: isOn ? 800 : 600,
                color: isOn ? t.color : '#94A3B8',
              }}
            >
              {t.label}
            </div>
          </div>
        );
      })}
    </div>
  );
};

// Realistic 3D-shaded Android Smartphone Shell with look-34/35 entrance + screen zoom
const AndroidPhoneShell: React.FC<{
  localFrame: number;
  fps: number;
  children: React.ReactNode;
  showNavBar?: boolean;
  activeNav?: 'home' | 'chat' | 'health' | 'services' | 'menu';
  zoom?: number;
  panX?: number; // in logical 390px coordinates
  panY?: number; // in logical 776px coordinates
  tiltDeg?: number;
  accentGlow?: string;
}> = ({
  localFrame,
  fps,
  children,
  showNavBar = true,
  activeNav = 'health',
  zoom = 1,
  panX = 0,
  panY = 0,
  tiltDeg = 0,
  accentGlow = PAL.jade,
}) => {
  const enter = spring({
    fps,
    frame: localFrame,
    config: { damping: 16, stiffness: 120, mass: 0.9 },
  });
  const yOff = interpolate(enter, [0, 1], [68, 0], CLAMP);
  const scaleIn = interpolate(enter, [0, 1], [0.94, 1], CLAMP);
  const floatY = Math.sin((localFrame / 42) * Math.PI) * 4;

  return (
    <div
      style={{
        position: 'absolute',
        left: PHONE_LEFT,
        top: PHONE_TOP + yOff + floatY,
        width: FRAME_W,
        height: FRAME_H,
        borderRadius: 56,
        background: 'linear-gradient(145deg, #2A3548 0%, #0D131F 38%, #1C2536 100%)',
        padding: BEZEL,
        boxShadow: `0 34px 90px rgba(0,0,0,0.72), 0 0 70px ${accentGlow}28, inset 0 0 0 2px rgba(255,255,255,0.16)`,
        transform: `scale(${scaleIn}) rotate(${tiltDeg}deg)`,
        transformOrigin: '50% 50%',
      }}
    >
      {/* Side hardware buttons (Volume & Power) */}
      <div
        style={{
          position: 'absolute',
          right: -4,
          top: 250,
          width: 5,
          height: 112,
          borderRadius: '0 4px 4px 0',
          background: '#334155',
        }}
      />
      <div
        style={{
          position: 'absolute',
          right: -4,
          top: 392,
          width: 5,
          height: 68,
          borderRadius: '0 4px 4px 0',
          background: accentGlow,
          opacity: 0.7,
        }}
      />

      {/* Inner clipped glass screen */}
      <div
        style={{
          width: INNER_W,
          height: INNER_H,
          borderRadius: 42,
          overflow: 'hidden',
          background: '#070B12',
          position: 'relative',
          boxShadow: 'inset 0 0 0 1px rgba(255,255,255,0.08)',
        }}
      >
        <div
          style={{
            width: SCREEN_LOGICAL_W,
            height: FULL_LOGICAL_H,
            transform: `scale(${PHONE_SCALE})`,
            transformOrigin: '0 0',
            display: 'flex',
            flexDirection: 'column',
            background: '#070B12',
          }}
        >
          <AndroidStatusBar />
          <div
            style={{
              position: 'relative',
              width: SCREEN_LOGICAL_W,
              height: showNavBar ? WEB_H : WEB_H + NAV_H,
              overflow: 'hidden',
              background: '#070B10',
            }}
          >
            <div
              style={{
                position: 'absolute',
                left: 0,
                top: 0,
                width: SCREEN_LOGICAL_W,
                height: showNavBar ? WEB_H : WEB_H + NAV_H,
                transform: `scale(${zoom}) translate(${panX}px, ${panY}px)`,
                transformOrigin: '50% 50%',
              }}
            >
              {children}
            </div>
          </div>
          {showNavBar && <HomelabAndroidNavBar active={activeNav} />}
        </div>

        {/* Subtle glass sheen */}
        <div
          style={{
            position: 'absolute',
            inset: 0,
            background:
              'linear-gradient(125deg, rgba(255,255,255,0.06) 0%, rgba(255,255,255,0.0) 35%, rgba(255,255,255,0.0) 100%)',
            pointerEvents: 'none',
          }}
        />
      </div>
    </div>
  );
};

// Floating Callout Pill (look-34 App Mockup style — pops beside phone bezel)
const SideBadge: React.FC<{
  localFrame: number;
  fps: number;
  delay: number;
  side: 'left' | 'right';
  top: number;
  icon: string;
  title: string;
  sub: string;
  accent?: string;
}> = ({ localFrame, fps, delay, side, top, icon, title, sub, accent = PAL.jade }) => {
  const p = spring({
    fps,
    frame: Math.max(0, localFrame - delay),
    config: { damping: 14, stiffness: 140 },
  });
  if (localFrame < delay) return null;
  const slideX = side === 'left' ? interpolate(p, [0, 1], [-48, 0], CLAMP) : interpolate(p, [0, 1], [48, 0], CLAMP);
  return (
    <div
      style={{
        position: 'absolute',
        top,
        left: side === 'left' ? 28 : undefined,
        right: side === 'right' ? 28 : undefined,
        maxWidth: 280,
        background: 'rgba(11, 20, 34, 0.94)',
        border: `2px solid ${accent}88`,
        borderRadius: 20,
        padding: '12px 16px',
        boxShadow: `0 18px 40px rgba(0,0,0,0.58), 0 0 28px ${accent}25`,
        display: 'flex',
        alignItems: 'center',
        gap: 11,
        opacity: p,
        transform: `translateX(${slideX}px) scale(${interpolate(p, [0, 1], [0.88, 1], CLAMP)})`,
        zIndex: 40,
      }}
    >
      <div
        style={{
          width: 44,
          height: 44,
          borderRadius: 14,
          background: `${accent}22`,
          border: `1.5px solid ${accent}66`,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          fontSize: 22,
          flexShrink: 0,
        }}
      >
        {icon}
      </div>
      <div style={{ minWidth: 0 }}>
        <div
          style={{
            fontFamily: THAI_FONT_FAMILY,
            fontSize: 21,
            fontWeight: 800,
            color: '#FFFFFF',
            lineHeight: 1.38,
            paddingTop: 2,
          }}
        >
          {title}
        </div>
        <div
          style={{
            fontFamily: THAI_FONT_FAMILY,
            fontSize: 16,
            fontWeight: 600,
            color: accent,
            lineHeight: 1.38,
            paddingBottom: 2,
          }}
        >
          {sub}
        </div>
      </div>
    </div>
  );
};

// ─────────────────────────────────────────────────────────────────────────────
// Authentic Android Native UI Screens (matching real Kotlin/XML code!)
// ─────────────────────────────────────────────────────────────────────────────

const AndroidHomeWidgetScreen: React.FC<{ localFrame: number; duration: number }> = ({ localFrame, duration }) => {
  const tapCam = Math.round(duration * 0.34);
  const pulse = 1 + Math.sin((localFrame / 16) * Math.PI) * 0.015;
  return (
    <div
      style={{
        width: SCREEN_LOGICAL_W,
        height: WEB_H + NAV_H,
        background:
          'radial-gradient(circle at 25% 18%, rgba(20,212,152,0.22), transparent 52%), radial-gradient(circle at 80% 72%, rgba(34,211,238,0.18), transparent 55%), linear-gradient(180deg, #07101E 0%, #0D1B2E 52%, #070C16 100%)',
        padding: '28px 18px',
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'space-between',
        fontFamily: THAI_FONT_FAMILY,
        position: 'relative',
      }}
    >
      {/* Android Clock & Date */}
      <div style={{ textAlign: 'center', marginTop: 18 }}>
        <div style={{ fontSize: 58, fontWeight: 900, color: '#F8FAFC', letterSpacing: -2, lineHeight: 1.05 }}>
          10:22
        </div>
        <div style={{ fontSize: 13.5, color: '#94A3B8', marginTop: 4, lineHeight: 1.4 }}>
          วันเสาร์ที่ 26 ธ.ค. · รือเสาะ 29°C ⛅
        </div>
      </div>

      {/* REAL Homelab Android Widget (exact widget_wahid_call.xml layout!) */}
      <div style={{ marginTop: 10 }}>
        <div
          style={{
            fontSize: 11,
            color: PAL.jade,
            fontWeight: 800,
            marginBottom: 8,
            letterSpacing: 0.4,
            display: 'flex',
            alignItems: 'center',
            gap: 6,
          }}
        >
          <span>⚡ วิดเจ็ต Homelab บนหน้าจอโฮม Android</span>
        </div>
        <div
          style={{
            background: 'rgba(13, 21, 34, 0.94)',
            borderRadius: 22,
            border: '1.5px solid rgba(20,212,152,0.42)',
            padding: '12px 12px',
            display: 'flex',
            gap: 9,
            boxShadow: '0 16px 36px rgba(0,0,0,0.55), 0 0 28px rgba(20,212,152,0.18)',
            transform: `scale(${pulse})`,
          }}
        >
          {/* Button 1: Lite Call */}
          <div
            style={{
              flex: 1.45,
              height: 62,
              borderRadius: 15,
              background: 'linear-gradient(135deg, #14D498, #0EA5A4)',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              padding: '0 8px',
            }}
          >
            <div style={{ fontSize: 14, fontWeight: 900, color: '#04130D', lineHeight: 1.35 }}>
              📞 โทรหาวาฮิด
            </div>
            <div style={{ fontSize: 10, fontWeight: 700, color: '#04130DCC', lineHeight: 1.35 }}>
              โหมดฟรี · รับสาย ~3 วิ
            </div>
          </div>

          {/* Button 2: Food Camera */}
          <div
            style={{
              flex: 1,
              height: 62,
              borderRadius: 15,
              background: 'linear-gradient(135deg, rgba(245,158,11,0.22), rgba(20,28,44,0.95))',
              border: '1.5px solid rgba(245,158,11,0.65)',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              padding: '0 6px',
            }}
          >
            <div style={{ fontSize: 13.5, fontWeight: 900, color: '#FBBF24', lineHeight: 1.35 }}>
              📷 ถ่ายอาหาร
            </div>
            <div style={{ fontSize: 10, fontWeight: 700, color: '#FDE68A', lineHeight: 1.35 }}>
              AI นับแคล
            </div>
          </div>
        </div>
      </div>

      {/* App Icon Grid */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 14, marginTop: 22 }}>
        {[
          { icon: '🧬', name: 'Homelab', hi: true },
          { icon: '⌚', name: 'Mi Fitness', hi: false },
          { icon: '🩺', name: 'Health', hi: false },
          { icon: '✈️', name: 'Telegram', hi: false },
        ].map((app) => (
          <div key={app.name} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6 }}>
            <div
              style={{
                width: 58,
                height: 58,
                borderRadius: 18,
                background: app.hi
                  ? 'linear-gradient(135deg, #14D498, #0284C7)'
                  : 'rgba(30,41,59,0.88)',
                border: app.hi ? '2px solid #6EE7B7' : '1px solid rgba(148,163,184,0.2)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontSize: 27,
                boxShadow: app.hi ? '0 10px 26px rgba(20,212,152,0.38)' : 'none',
              }}
            >
              {app.icon}
            </div>
            <div
              style={{
                fontSize: 11,
                fontWeight: app.hi ? 800 : 600,
                color: app.hi ? '#FFFFFF' : '#CBD5E1',
                lineHeight: 1.35,
              }}
            >
              {app.name}
            </div>
          </div>
        ))}
      </div>

      {/* Realistic Android Notification Preview Banner */}
      <div
        style={{
          marginTop: 26,
          background: 'rgba(13, 21, 34, 0.88)',
          border: '1px solid rgba(20,212,152,0.3)',
          borderRadius: 18,
          padding: '12px 14px',
          display: 'flex',
          alignItems: 'center',
          gap: 11,
          boxShadow: '0 10px 28px rgba(0,0,0,0.38)',
        }}
      >
        <div
          style={{
            width: 38,
            height: 38,
            borderRadius: 12,
            background: 'rgba(20,212,152,0.16)',
            border: '1px solid rgba(20,212,152,0.45)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            fontSize: 19,
            flexShrink: 0,
          }}
        >
          🎩
        </div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontSize: 11.5, fontWeight: 800, color: PAL.jade, lineHeight: 1.35 }}>วาฮิด · Wahid Bio-OS</span>
            <span style={{ fontSize: 10, color: PAL.muted }}>เมื่อสักครู่</span>
          </div>
          <div style={{ fontSize: 11.5, color: '#E2E8F0', lineHeight: 1.4, marginTop: 2 }}>
            งบวันนี้เหลือ 1,920 kcal · กดปุ่ม 📷 ถ่ายอาหารก่อนทานได้เลยครับ
          </div>
        </div>
      </div>

      {/* Android Dock */}
      <div
        style={{
          marginTop: 'auto',
          marginBottom: 14,
          background: 'rgba(15,23,42,0.72)',
          borderRadius: 24,
          padding: '10px 18px',
          display: 'flex',
          justifyContent: 'space-around',
          border: '1px solid rgba(148,163,184,0.16)',
        }}
      >
        {['📞', '💬', '🌐', '📷'].map((ic) => (
          <div
            key={ic}
            style={{
              width: 44,
              height: 44,
              borderRadius: 14,
              background: 'rgba(30,41,59,0.9)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontSize: 21,
            }}
          >
            {ic}
          </div>
        ))}
      </div>

      <HighlightRing
        localFrame={localFrame}
        start={12}
        end={Math.round(duration * 0.46)}
        rect={[224, 174, 136, 64]}
        color={PAL.amber}
        label="แตะถ่ายอาหารทันที!"
        labelPos="bottom"
      />
      <TouchPointer localFrame={localFrame} tapAt={tapCam} x={292} y={206} color={PAL.amber} />
    </div>
  );
};

// Authentic Android SettingsSheet.kt screen for REDMI Watch 6 + Health Connect Sync
const AndroidWatchSettingsScreen: React.FC<{ localFrame: number; tapAt: number }> = ({ localFrame, tapAt }) => (
  <div
    style={{
      width: SCREEN_LOGICAL_W,
      height: WEB_H,
      background: '#080D16',
      padding: '16px 14px',
      fontFamily: THAI_FONT_FAMILY,
      color: PAL.ink,
      display: 'flex',
      flexDirection: 'column',
      gap: 11,
      position: 'relative',
    }}
  >
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', paddingBottom: 4 }}>
      <div>
        <div style={{ fontSize: 16.5, fontWeight: 900, lineHeight: 1.38 }}>🛡️ ตั้งค่าแอป &amp; Watch</div>
        <div style={{ fontSize: 11, color: PAL.jade, lineHeight: 1.35 }}>Homelab Android v1.7.4 · Tailscale Online</div>
      </div>
      <div
        style={{
          fontSize: 11,
          fontWeight: 800,
          color: '#6EE7B7',
          background: 'rgba(20,212,152,0.16)',
          border: '1px solid rgba(20,212,152,0.45)',
          padding: '4px 10px',
          borderRadius: 999,
        }}
      >
        ● เชื่อมแล้ว
      </div>
    </div>

    {/* Health Connect Card */}
    <div
      style={{
        background: '#0F1827',
        borderRadius: 16,
        border: '1.5px solid rgba(34,211,238,0.42)',
        padding: 13,
      }}
    >
      <div style={{ fontSize: 13.5, fontWeight: 800, color: '#FFFFFF', lineHeight: 1.4 }}>
        🩺 ซิงก์ข้อมูลสุขภาพ (Mi Fitness → Health Connect)
      </div>
      <div style={{ fontSize: 11, color: PAL.muted, marginTop: 4, lineHeight: 1.45 }}>
        ดึงก้าวเดิน ชีพจร และการนอนจาก REDMI Watch 6 เข้าฐานข้อมูลอัตโนมัติเบื้องหลัง
      </div>
      <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
        <div
          style={{
            flex: 1,
            background: 'linear-gradient(135deg, #22D3EE, #0EA5E9)',
            color: '#04121E',
            fontWeight: 900,
            fontSize: 12,
            textAlign: 'center',
            padding: '10px 8px',
            borderRadius: 11,
            lineHeight: 1.35,
          }}
        >
          🩺 เชื่อม Health Connect
        </div>
        <div
          style={{
            flex: 1,
            background: 'rgba(20,212,152,0.16)',
            border: '1px solid rgba(20,212,152,0.48)',
            color: '#6EE7B7',
            fontWeight: 800,
            fontSize: 12,
            textAlign: 'center',
            padding: '10px 8px',
            borderRadius: 11,
            lineHeight: 1.35,
          }}
        >
          🔄 ซิงก์ข้อมูลตอนนี้
        </div>
      </div>
    </div>

    {/* REDMI Watch 6 Card */}
    <div
      style={{
        background: '#0F1827',
        borderRadius: 16,
        border: '1px solid rgba(148,163,184,0.2)',
        padding: 13,
      }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <div style={{ fontSize: 13.5, fontWeight: 800, lineHeight: 1.4 }}>⌚ REDMI Watch 6 · Bluetooth Trust</div>
        <span style={{ fontSize: 11, color: PAL.jade, fontWeight: 800 }}>ON</span>
      </div>
      <div style={{ fontSize: 11, color: PAL.muted, marginTop: 4, lineHeight: 1.45 }}>
        ปลดล็อกแอปอัตโนมัติเมื่อสวมนาฬิกา + สลับเสียงสายโทรเข้าไมค์นาฬิกา (HFP)
      </div>
      <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
        <div
          style={{
            flex: 1,
            background: '#162336',
            borderRadius: 10,
            padding: '8px 10px',
            fontSize: 11,
            lineHeight: 1.35,
          }}
        >
          <div style={{ color: PAL.muted }}>เบอร์โทรฟรี (Lite)</div>
          <div style={{ fontWeight: 900, color: PAL.jade, fontSize: 13.5 }}>9990001</div>
        </div>
        <div
          style={{
            flex: 1,
            background: '#162336',
            borderRadius: 10,
            padding: '8px 10px',
            fontSize: 11,
            lineHeight: 1.35,
          }}
        >
          <div style={{ color: PAL.muted }}>เบอร์โทร Live</div>
          <div style={{ fontWeight: 900, color: PAL.amber, fontSize: 13.5 }}>9990002</div>
        </div>
      </div>
    </div>

    {/* Pin Home Widget Card */}
    <div
      style={{
        background: '#0F1827',
        borderRadius: 16,
        border: '1px solid rgba(148,163,184,0.2)',
        padding: 13,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
      }}
    >
      <div>
        <div style={{ fontSize: 13, fontWeight: 800, lineHeight: 1.4 }}>📌 เพิ่ม Widget หน้าโฮม</div>
        <div style={{ fontSize: 11, color: PAL.muted, lineHeight: 1.35 }}>โทรหาวาฮิด + ถ่ายอาหาร 1 แตะ</div>
      </div>
      <div
        style={{
          background: 'rgba(245,166,35,0.18)',
          border: '1px solid rgba(245,166,35,0.55)',
          color: '#FCD34D',
          fontWeight: 800,
          fontSize: 11.5,
          padding: '6px 11px',
          borderRadius: 10,
        }}
      >
        ปักหมุดเลย
      </div>
    </div>

    {/* Driving Mode Card */}
    <div
      style={{
        background: '#0F1827',
        borderRadius: 16,
        border: '1px solid rgba(148,163,184,0.2)',
        padding: 13,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
      }}
    >
      <div>
        <div style={{ fontSize: 13, fontWeight: 800, lineHeight: 1.4 }}>🚗 Driving Guard · งดโทรตอนขับรถ</div>
        <div style={{ fontSize: 11, color: PAL.muted, lineHeight: 1.35 }}>ตรวจความเร็ว GPS อัตโนมัติ</div>
      </div>
      <div style={{ width: 40, height: 22, borderRadius: 999, background: PAL.jade, position: 'relative' }}>
        <div style={{ width: 18, height: 18, borderRadius: '50%', background: '#FFF', position: 'absolute', right: 2, top: 2 }} />
      </div>
    </div>

    <HighlightRing
      localFrame={localFrame}
      start={tapAt - 36}
      end={tapAt + 60}
      rect={[26, 148, 166, 38]}
      color={PAL.cyan}
      label="เชื่อมครั้งเดียว ซิงก์ตลอด"
      labelPos="bottom"
    />
    <TouchPointer localFrame={localFrame} tapAt={tapAt} x={109} y={167} color={PAL.cyan} />
  </div>
);

// Authentic Native Wahid Call & REDMI Watch 6 Screen (Scene 6 second half)
const NativeWahidCallScreen: React.FC<{ localFrame: number }> = ({ localFrame }) => {
  const waveBars = [0.45, 0.82, 1.0, 0.65, 0.92, 0.55, 0.78, 0.42, 0.88];
  const ringPulse = 1 + Math.sin((localFrame / 10) * Math.PI) * 0.08;
  return (
    <div
      style={{
        width: SCREEN_LOGICAL_W,
        height: WEB_H,
        background: 'radial-gradient(circle at 50% 28%, rgba(20,212,152,0.22), transparent 58%), #060B13',
        padding: '24px 18px',
        fontFamily: THAI_FONT_FAMILY,
        color: '#FFFFFF',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'space-between',
      }}
    >
      <div
        style={{
          fontSize: 11.5,
          fontWeight: 800,
          color: '#6EE7B7',
          background: 'rgba(20,212,152,0.16)',
          border: '1px solid rgba(20,212,152,0.45)',
          padding: '5px 14px',
          borderRadius: 999,
          lineHeight: 1.35,
        }}
      >
        📞 สายโทร Native · โหมด Lite ฿0/สาย
      </div>

      {/* Pulsing Wahid Avatar */}
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', marginTop: 6 }}>
        <div
          style={{
            width: 116,
            height: 116,
            borderRadius: '50%',
            background: 'radial-gradient(circle, rgba(20,212,152,0.34), rgba(14,23,38,0.95))',
            border: '2.5px solid #14D498',
            boxShadow: '0 0 42px rgba(20,212,152,0.45)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            transform: `scale(${ringPulse})`,
          }}
        >
          {/* Animated Voice Bars */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 4, height: 46 }}>
            {waveBars.map((base, idx) => {
              const h = 10 + Math.abs(Math.sin((localFrame + idx * 5) / 6)) * 34 * base;
              return (
                <div
                  key={idx}
                  style={{
                    width: 5,
                    height: h,
                    borderRadius: 4,
                    background: idx % 2 === 0 ? PAL.jade : PAL.cyan,
                  }}
                />
              );
            })}
          </div>
        </div>
        <div style={{ fontSize: 22, fontWeight: 900, marginTop: 14, lineHeight: 1.35 }}>วาฮิด (พ่อบ้าน AI)</div>
        <div style={{ fontSize: 12.5, color: PAL.jade, fontWeight: 700, marginTop: 2, lineHeight: 1.4 }}>
          “23:30 น. แล้วครับนายท่าน ได้เวลาเข้านอนครับ”
        </div>
      </div>

      {/* 3 Ways to Call / Safety Card */}
      <div style={{ width: '100%', display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div
          style={{
            background: 'rgba(15,24,39,0.92)',
            border: '1px solid rgba(34,211,238,0.4)',
            borderRadius: 15,
            padding: '12px 14px',
          }}
        >
          <div style={{ fontSize: 13, fontWeight: 800, color: PAL.cyan, lineHeight: 1.4 }}>
            ⌚ โทรจากข้อมือ REDMI Watch 6
          </div>
          <div style={{ fontSize: 11.5, color: '#CBD5E1', marginTop: 3, lineHeight: 1.45 }}>
            กดรายชื่อ “วาฮิด” เบอร์ <b style={{ color: '#FFF' }}>9990001</b> · ค่าโทร 0 บาท คุยผ่านไมค์นาฬิกาได้ทันที
          </div>
        </div>

        <div
          style={{
            background: 'rgba(15,24,39,0.92)',
            border: '1px solid rgba(245,166,35,0.42)',
            borderRadius: 15,
            padding: '12px 14px',
          }}
        >
          <div style={{ fontSize: 13, fontWeight: 800, color: PAL.amber, lineHeight: 1.4 }}>
            🚗 Driving Guard อัตโนมัติ
          </div>
          <div style={{ fontSize: 11.5, color: '#CBD5E1', marginTop: 3, lineHeight: 1.45 }}>
            ตรวจความเร็ว GPS งดโทรกวนตอนขับรถ · สั่ง “เปิดหิวดึก SOS” หรือ “บันทึกน้ำ” ด้วยเสียงได้
          </div>
        </div>
      </div>

      {/* Call Action Row */}
      <div style={{ display: 'flex', gap: 18, marginBottom: 8 }}>
        {[
          { ic: '🔊', lbl: 'Watch HFP', bg: '#162538' },
          { ic: '🖥️', lbl: 'แชร์จอ', bg: '#162538' },
          { ic: '📵', lbl: 'วางสาย', bg: '#DC2626' },
        ].map((b) => (
          <div key={b.lbl} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 5 }}>
            <div
              style={{
                width: 54,
                height: 54,
                borderRadius: '50%',
                background: b.bg,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontSize: 22,
                border: '1px solid rgba(255,255,255,0.16)',
              }}
            >
              {b.ic}
            </div>
            <div style={{ fontSize: 10.5, color: '#CBD5E1', lineHeight: 1.35 }}>{b.lbl}</div>
          </div>
        ))}
      </div>
    </div>
  );
};

// ─────────────────────────────────────────────────────────────────────────────
// Individual Scene Renderers (Scenes 1–8)
// ─────────────────────────────────────────────────────────────────────────────

const Scene1Intro: React.FC<{ dur: number; fps: number }> = ({ dur, fps }) => {
  const f = useCurrentFrame();
  const split = Math.round(dur * 0.52);
  const inSecond = f >= split;
  const f2 = Math.max(0, f - split);
  const tapHealth = Math.round((dur - split) * 0.45);
  const cross = interpolate(f, [split - 8, split + 6], [0, 1], CLAMP);

  return (
    <AbsoluteFill>
      <AndroidPhoneShell
        localFrame={f}
        fps={fps}
        showNavBar={inSecond}
        activeNav="health"
        accentGlow={inSecond ? PAL.coral : PAL.jade}
        tiltDeg={interpolate(f, [0, 25], [-4, 0], { ...CLAMP, easing: Easing.out(Easing.cubic) })}
      >
        {!inSecond ? (
          <AndroidHomeWidgetScreen localFrame={f} duration={dur} />
        ) : (
          <div style={{ position: 'relative', width: SCREEN_LOGICAL_W, height: WEB_H, opacity: cross }}>
            <Img
              src={staticFile('wahid-android-guide/h_command.png')}
              style={{ width: SCREEN_LOGICAL_W, height: WEB_H, display: 'block' }}
            />
            <HighlightRing
              localFrame={f2}
              start={8}
              end={dur - split - 8}
              rect={[229, 141, 97, 37]}
              color={PAL.jade}
              label="หรือสลับไปโหมดมือถือ"
            />
          </div>
        )}
      </AndroidPhoneShell>

      {/* Highlight bottom Health tab on second half */}
      {inSecond && (
        <div
          style={{
            position: 'absolute',
            left: PHONE_LEFT + BEZEL + Math.round(SCREEN_LOGICAL_W * 0.4 * PHONE_SCALE) - 4,
            top: PHONE_TOP + BEZEL + Math.round((STATUS_H + WEB_H) * PHONE_SCALE) - 4,
            width: Math.round(SCREEN_LOGICAL_W * 0.2 * PHONE_SCALE) + 8,
            height: Math.round(NAV_H * PHONE_SCALE) + 4,
            borderRadius: 16,
            border: `4px solid ${PAL.coral}`,
            boxShadow: `0 0 24px ${PAL.coral}`,
            opacity: interpolate(f2, [6, 16, tapHealth + 50, tapHealth + 66], [0, 1, 1, 0], CLAMP),
            pointerEvents: 'none',
          }}
        />
      )}

      <SideBadge
        localFrame={f}
        fps={fps}
        delay={18}
        side="left"
        top={420}
        icon="📷"
        title="วิดเจ็ต 1 แตะ"
        sub="ถ่ายอาหาร · โทรฟรี"
        accent={PAL.amber}
      />
      <SideBadge
        localFrame={f}
        fps={fps}
        delay={split + 14}
        side="right"
        top={1275}
        icon="❤️"
        title="แท็บ สุขภาพ"
        sub="รวมครบในแอปเดียว"
        accent={PAL.coral}
      />
    </AbsoluteFill>
  );
};

const Scene2Command: React.FC<{ dur: number; fps: number }> = ({ dur, fps }) => {
  const f = useCurrentFrame();
  const split = Math.round(dur * 0.56);
  const inSos = f >= split;
  const f2 = Math.max(0, f - split);

  // Smooth zoom toward AI Analyze button before switching to SOS modal
  const zoom1 = interpolate(f, [28, 86, split - 24, split - 4], [1, 1.16, 1.16, 1], {
    ...CLAMP,
    easing: Easing.inOut(Easing.cubic),
  });
  const panY1 = interpolate(f, [28, 86, split - 24, split - 4], [0, -76, -76, 0], {
    ...CLAMP,
    easing: Easing.inOut(Easing.cubic),
  });

  const zoom2 = interpolate(f2, [14, 72], [1, 1.12], { ...CLAMP, easing: Easing.out(Easing.cubic) });
  const panY2 = interpolate(f2, [14, 72], [0, 48], { ...CLAMP, easing: Easing.out(Easing.cubic) });

  return (
    <AbsoluteFill>
      <AndroidPhoneShell
        localFrame={f}
        fps={fps}
        activeNav="health"
        zoom={inSos ? zoom2 : zoom1}
        panY={inSos ? panY2 : panY1}
        accentGlow={inSos ? PAL.coral : PAL.cyan}
      >
        {!inSos ? (
          <div style={{ position: 'relative', width: SCREEN_LOGICAL_W, height: WEB_H }}>
            <Img
              src={staticFile('wahid-android-guide/h_command_bio.png')}
              style={{ width: SCREEN_LOGICAL_W, height: WEB_H, display: 'block' }}
            />
            <HighlightRing localFrame={f} start={12} end={110} rect={[31, 27, 328, 320]} color={PAL.cyan} label="หุ่นจำลอง Bio-Twin" />
            <HighlightRing localFrame={f} start={105} end={split - 12} rect={[216, 521, 143, 37]} color={PAL.jade} label="วิเคราะห์ลึกด้วย AI" />
            <TouchPointer localFrame={f} tapAt={142} x={288} y={540} color={PAL.jade} />
          </div>
        ) : (
          <div style={{ position: 'relative', width: SCREEN_LOGICAL_W, height: WEB_H }}>
            <Img
              src={staticFile('wahid-android-guide/h_sos.png')}
              style={{ width: SCREEN_LOGICAL_W, height: WEB_H, display: 'block' }}
            />
            <HighlightRing localFrame={f2} start={10} end={dur - split - 10} rect={[108, 128, 174, 140]} color={PAL.jade} label="หายใจ 4-7-8 เบรกหิว" />
          </div>
        )}
      </AndroidPhoneShell>

      <SideBadge
        localFrame={f}
        fps={fps}
        delay={22}
        side="right"
        top={340}
        icon="🧬"
        title="Bio-Twin 3D"
        sub="จำลองหุ่นสู่ 80 กก."
        accent={PAL.cyan}
      />
      <SideBadge
        localFrame={f}
        fps={fps}
        delay={split + 16}
        side="left"
        top={1060}
        icon="🆘"
        title="หิวดึก SOS"
        sub="หายใจ 4-7-8 + เมนูฮาลาล"
        accent={PAL.coral}
      />
    </AbsoluteFill>
  );
};

const Scene3FoodCam: React.FC<{ dur: number; fps: number }> = ({ dur, fps }) => {
  const f = useCurrentFrame();
  const split = Math.round(dur * 0.62);
  const inWater = f >= split;
  const f2 = Math.max(0, f - split);
  const tapCam = 92;
  const showScanCard = !inWater && f >= tapCam + 12;
  const scanPop = spring({ fps, frame: Math.max(0, f - (tapCam + 12)), config: { damping: 14, stiffness: 150 } });

  const zoom1 = interpolate(f, [26, 78, tapCam + 14, tapCam + 36], [1, 1.24, 1.24, 1.04], {
    ...CLAMP,
    easing: Easing.inOut(Easing.cubic),
  });
  const panX1 = interpolate(f, [26, 78, tapCam + 14, tapCam + 36], [0, 56, 56, 0], CLAMP);
  const panY1 = interpolate(f, [26, 78, tapCam + 14, tapCam + 36], [0, -104, -104, 0], CLAMP);

  const zoom2 = interpolate(f2, [12, 58], [1, 1.24], { ...CLAMP, easing: Easing.out(Easing.cubic) });
  const panX2 = interpolate(f2, [12, 58], [0, 62], CLAMP);
  const panY2 = interpolate(f2, [12, 58], [0, -76], CLAMP);
  const tapWater = Math.round((dur - split) * 0.52);

  return (
    <AbsoluteFill>
      <AndroidPhoneShell
        localFrame={f}
        fps={fps}
        activeNav="health"
        zoom={inWater ? zoom2 : zoom1}
        panX={inWater ? panX2 : panX1}
        panY={inWater ? panY2 : panY1}
        accentGlow={inWater ? PAL.cyan : PAL.jade}
      >
        {!inWater ? (
          <div style={{ position: 'relative', width: SCREEN_LOGICAL_W, height: WEB_H }}>
            <Img
              src={staticFile('wahid-android-guide/w_today.png')}
              style={{ width: SCREEN_LOGICAL_W, height: WEB_H, display: 'block' }}
            />
            <HighlightRing localFrame={f} start={16} end={tapCam + 14} rect={[12, 511, 144, 85]} color={PAL.jade} label="แตะถ่ายรูปจานข้าว" />
            <TouchPointer localFrame={f} tapAt={tapCam} x={84} y={554} color={PAL.jade} />

            {/* Crisp AI Vision Scan Result Overlay Sheet */}
            {showScanCard && (
              <div
                style={{
                  position: 'absolute',
                  left: 14,
                  right: 14,
                  bottom: 84,
                  background: 'rgba(11, 19, 32, 0.97)',
                  border: `2px solid ${PAL.jade}`,
                  borderRadius: 18,
                  padding: '14px 14px',
                  boxShadow: '0 20px 50px rgba(0,0,0,0.75), 0 0 30px rgba(20,212,152,0.32)',
                  fontFamily: THAI_FONT_FAMILY,
                  opacity: scanPop,
                  transform: `translateY(${interpolate(scanPop, [0, 1], [36, 0], CLAMP)}px) scale(${interpolate(scanPop, [0, 1], [0.92, 1], CLAMP)})`,
                  zIndex: 30,
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <div style={{ fontSize: 13.5, fontWeight: 900, color: '#6EE7B7', lineHeight: 1.38 }}>
                    📸 AI วิเคราะห์อาหารสำเร็จ
                  </div>
                  <span style={{ fontSize: 10.5, color: PAL.cyan, fontWeight: 700 }}>Gemini Vision</span>
                </div>
                <div style={{ fontSize: 15, fontWeight: 900, color: '#FFF', marginTop: 6, lineHeight: 1.38 }}>
                  ไก่ย่าง + ข้าวกล้อง + ผักสด
                </div>
                <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
                  <div style={{ flex: 1, background: '#152236', borderRadius: 10, padding: '6px 8px', textAlign: 'center' }}>
                    <div style={{ fontSize: 15, fontWeight: 900, color: PAL.amber }}>485 kcal</div>
                    <div style={{ fontSize: 10, color: PAL.muted }}>พลังงานรวม</div>
                  </div>
                  <div style={{ flex: 1, background: '#152236', borderRadius: 10, padding: '6px 8px', textAlign: 'center' }}>
                    <div style={{ fontSize: 15, fontWeight: 900, color: PAL.jade }}>42 ก.</div>
                    <div style={{ fontSize: 10, color: PAL.muted }}>โปรตีนสูง ✓</div>
                  </div>
                </div>
                <div
                  style={{
                    marginTop: 10,
                    background: 'linear-gradient(135deg, #14D498, #0EA5A4)',
                    color: '#04140E',
                    textAlign: 'center',
                    fontWeight: 900,
                    fontSize: 13,
                    padding: '8px',
                    borderRadius: 11,
                  }}
                >
                  💾 บันทึกมื้อนี้ (2 วินาที)
                </div>
              </div>
            )}
          </div>
        ) : (
          <div style={{ position: 'relative', width: SCREEN_LOGICAL_W, height: WEB_H }}>
            <Img
              src={staticFile('wahid-android-guide/w_today_water.png')}
              style={{ width: SCREEN_LOGICAL_W, height: WEB_H, display: 'block' }}
            />
            <HighlightRing localFrame={f2} start={8} end={dur - split - 8} rect={[21, 495, 56, 36]} color={PAL.cyan} label="กดเติมน้ำทีละแก้ว" />
            <TouchPointer localFrame={f2} tapAt={tapWater} x={48} y={513} color={PAL.cyan} />
          </div>
        )}
      </AndroidPhoneShell>

      <SideBadge
        localFrame={f}
        fps={fps}
        delay={24}
        side="right"
        top={360}
        icon="📸"
        title="AI นับแคลอรี่"
        sub="ถ่ายปุ๊บ รู้โปรตีนทันที"
        accent={PAL.jade}
      />
      <SideBadge
        localFrame={f}
        fps={fps}
        delay={split + 14}
        side="right"
        top={1060}
        icon="💧"
        title="เป้า 3,500 มล."
        sub="แตะ +250 ทุกแก้ว"
        accent={PAL.cyan}
      />
    </AbsoluteFill>
  );
};

const Scene4ScaleWatch: React.FC<{ dur: number; fps: number }> = ({ dur, fps }) => {
  const f = useCurrentFrame();
  const split = Math.round(dur * 0.5);
  const inSettings = f >= split;
  const f2 = Math.max(0, f - split);

  const zoom1 = interpolate(f, [20, 90], [1, 1.12], { ...CLAMP, easing: Easing.out(Easing.cubic) });
  const panY1 = interpolate(f, [20, 90], [0, 56], { ...CLAMP, easing: Easing.out(Easing.cubic) });

  return (
    <AbsoluteFill>
      <AndroidPhoneShell
        localFrame={f}
        fps={fps}
        activeNav={inSettings ? 'menu' : 'health'}
        zoom={inSettings ? 1.04 : zoom1}
        panY={inSettings ? 16 : panY1}
        accentGlow={PAL.cyan}
      >
        {!inSettings ? (
          <div style={{ position: 'relative', width: SCREEN_LOGICAL_W, height: WEB_H }}>
            <Img
              src={staticFile('wahid-android-guide/w_weight.png')}
              style={{ width: SCREEN_LOGICAL_W, height: WEB_H, display: 'block' }}
            />
            <HighlightRing localFrame={f} start={12} end={115} rect={[12, 62, 366, 114]} color={PAL.jade} label="Xiaomi S400 อัตโนมัติ" />
            <HighlightRing localFrame={f} start={110} end={split - 10} rect={[12, 186, 366, 225]} color={PAL.cyan} label="ไขมัน + กล้ามเนื้อ + BMR" />
          </div>
        ) : (
          <AndroidWatchSettingsScreen localFrame={f2} tapAt={Math.round((dur - split) * 0.48)} />
        )}
      </AndroidPhoneShell>

      <SideBadge
        localFrame={f}
        fps={fps}
        delay={20}
        side="left"
        top={420}
        icon="⚖️"
        title="ยืนนิ่ง 5 วิ"
        sub="S400 ส่งค่าเข้าแอปเอง"
        accent={PAL.jade}
      />
      <SideBadge
        localFrame={f}
        fps={fps}
        delay={split + 16}
        side="right"
        top={980}
        icon="⌚"
        title="Watch 6 ซิงก์"
        sub="ผ่าน Health Connect"
        accent={PAL.cyan}
      />
    </AbsoluteFill>
  );
};

const Scene5Workout: React.FC<{ dur: number; fps: number }> = ({ dur, fps }) => {
  const f = useCurrentFrame();
  const zoom = interpolate(f, [24, 96, dur - 110, dur - 40], [1, 1.18, 1.18, 1.02], {
    ...CLAMP,
    easing: Easing.inOut(Easing.cubic),
  });
  const panY = interpolate(f, [24, 96, dur - 110, dur - 40], [0, 58, 58, -16], {
    ...CLAMP,
    easing: Easing.inOut(Easing.cubic),
  });
  const tapEx = Math.round(dur * 0.44);
  const timerPop = spring({ fps, frame: Math.max(0, f - Math.round(dur * 0.56)), config: { damping: 14, stiffness: 140 } });
  const countdown = Math.max(0, 60 - Math.floor(Math.max(0, f - Math.round(dur * 0.56)) / 12));

  return (
    <AbsoluteFill>
      <AndroidPhoneShell localFrame={f} fps={fps} activeNav="health" zoom={zoom} panY={panY} accentGlow={PAL.indigo}>
        <div style={{ position: 'relative', width: SCREEN_LOGICAL_W, height: WEB_H }}>
          <Img
            src={staticFile('wahid-android-guide/w_move.png')}
            style={{ width: SCREEN_LOGICAL_W, height: WEB_H, display: 'block' }}
          />
          <HighlightRing localFrame={f} start={16} end={Math.round(dur * 0.62)} rect={[25, 147, 340, 218]} color={PAL.jade} label="แอนิเมชันสอนท่าถนอมเข่า" />
          <TouchPointer localFrame={f} tapAt={tapEx} x={275} y={442} color={PAL.cyan} />

          {/* Floating Rest Timer & Save Streak Card */}
          {f >= Math.round(dur * 0.56) && (
            <div
              style={{
                position: 'absolute',
                left: 18,
                right: 18,
                bottom: 84,
                background: 'rgba(13, 21, 36, 0.96)',
                border: `2px solid ${PAL.indigo}`,
                borderRadius: 16,
                padding: '11px 14px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                fontFamily: THAI_FONT_FAMILY,
                boxShadow: '0 16px 36px rgba(0,0,0,0.68)',
                opacity: timerPop,
                transform: `translateY(${interpolate(timerPop, [0, 1], [28, 0], CLAMP)}px)`,
                zIndex: 30,
              }}
            >
              <div>
                <div style={{ fontSize: 12.5, fontWeight: 900, color: '#C7D2FE', lineHeight: 1.38 }}>⏱️ จับเวลาพักระหว่างเซ็ต</div>
                <div style={{ fontSize: 11, color: PAL.jade, fontWeight: 700, lineHeight: 1.35 }}>ครบแล้วแตะ ✅ บันทึกสตรีค</div>
              </div>
              <div
                style={{
                  fontSize: 22,
                  fontWeight: 900,
                  color: PAL.amber,
                  background: 'rgba(245,166,35,0.16)',
                  border: '1px solid rgba(245,166,35,0.5)',
                  borderRadius: 12,
                  padding: '4px 12px',
                  fontVariantNumeric: 'tabular-nums',
                }}
              >
                0:{String(countdown).padStart(2, '0')}
              </div>
            </div>
          )}
        </div>
      </AndroidPhoneShell>

      <SideBadge
        localFrame={f}
        fps={fps}
        delay={24}
        side="left"
        top={420}
        icon="🏋️"
        title="18 ท่าถนอมเข่า"
        sub="ครบ Phase 1 – 3"
        accent={PAL.indigo}
      />
      <SideBadge
        localFrame={f}
        fps={fps}
        delay={Math.round(dur * 0.52)}
        side="right"
        top={1140}
        icon="✅"
        title="จับเวลาพัก + สตรีค"
        sub="เล่นที่บ้านได้ทันที"
        accent={PAL.jade}
      />
    </AbsoluteFill>
  );
};

const Scene6CallsWatch: React.FC<{ dur: number; fps: number }> = ({ dur, fps }) => {
  const f = useCurrentFrame();
  const split = Math.round(dur * 0.54);
  const inCall = f >= split;
  const f2 = Math.max(0, f - split);
  const tapCall = Math.round(split * 0.54);

  const zoom1 = interpolate(f, [26, 86], [1, 1.14], { ...CLAMP, easing: Easing.out(Easing.cubic) });
  const panY1 = interpolate(f, [26, 86], [0, -18], { ...CLAMP, easing: Easing.out(Easing.cubic) });

  return (
    <AbsoluteFill>
      <AndroidPhoneShell
        localFrame={f}
        fps={fps}
        activeNav="health"
        zoom={inCall ? 1.02 : zoom1}
        panY={inCall ? 0 : panY1}
        accentGlow={inCall ? PAL.jade : PAL.coral}
      >
        {!inCall ? (
          <div style={{ position: 'relative', width: SCREEN_LOGICAL_W, height: WEB_H }}>
            <Img
              src={staticFile('wahid-android-guide/h_calls.png')}
              style={{ width: SCREEN_LOGICAL_W, height: WEB_H, display: 'block' }}
            />
            <HighlightRing localFrame={f} start={14} end={tapCall + 44} rect={[31, 329, 152, 39]} color={PAL.coral} label="ให้วาฮิดโทรโค้ชทันที" />
            <HighlightRing localFrame={f} start={tapCall + 18} end={split - 8} rect={[31, 682, 328, 48]} color={PAL.amber} label="งดโทรตอนขับรถอัตโนมัติ" />
            <TouchPointer localFrame={f} tapAt={tapCall} x={106} y={348} color={PAL.coral} />
          </div>
        ) : (
          <NativeWahidCallScreen localFrame={f2} />
        )}
      </AndroidPhoneShell>

      <SideBadge
        localFrame={f}
        fps={fps}
        delay={22}
        side="right"
        top={370}
        icon="📞"
        title="โทรโหมดฟรี ฿0"
        sub="Push → TG → โทรตรง"
        accent={PAL.coral}
      />
      <SideBadge
        localFrame={f}
        fps={fps}
        delay={split + 14}
        side="left"
        top={1060}
        icon="⌚"
        title="เบอร์ 9990001"
        sub="กดโทรจาก Watch 6"
        accent={PAL.jade}
      />
    </AbsoluteFill>
  );
};

const Scene7Settings: React.FC<{ dur: number; fps: number }> = ({ dur, fps }) => {
  const f = useCurrentFrame();
  const split = Math.round(dur * 0.48);
  const inFull = f >= split;
  const f2 = Math.max(0, f - split);
  const tapPreset = Math.round(split * 0.56);
  const tapPause = Math.round((dur - split) * 0.58);

  const zoom1 = interpolate(f, [22, 80], [1, 1.14], { ...CLAMP, easing: Easing.out(Easing.cubic) });
  const panY1 = interpolate(f, [22, 80], [0, 32], { ...CLAMP, easing: Easing.out(Easing.cubic) });

  const zoom2 = interpolate(f2, [18, 72], [1, 1.12], { ...CLAMP, easing: Easing.out(Easing.cubic) });
  const panY2 = interpolate(f2, [18, 72], [0, 48], { ...CLAMP, easing: Easing.out(Easing.cubic) });

  return (
    <AbsoluteFill>
      <AndroidPhoneShell
        localFrame={f}
        fps={fps}
        activeNav="health"
        zoom={inFull ? zoom2 : zoom1}
        panY={inFull ? panY2 : panY1}
        accentGlow={PAL.amber}
      >
        {!inFull ? (
          <div style={{ position: 'relative', width: SCREEN_LOGICAL_W, height: WEB_H }}>
            <Img
              src={staticFile('wahid-android-guide/w_plan.png')}
              style={{ width: SCREEN_LOGICAL_W, height: WEB_H, display: 'block' }}
            />
            <HighlightRing localFrame={f} start={12} end={110} rect={[12, 62, 366, 227]} color={PAL.jade} label="คำนวณแคล/โปรตีนสด 0ms" />
            <HighlightRing localFrame={f} start={96} end={split - 8} rect={[12, 299, 366, 133]} color={PAL.amber} label="สูตรด่วน 1 คลิก + พักเตือน" />
            <TouchPointer localFrame={f} tapAt={tapPreset} x={106} y={356} color={PAL.amber} />
          </div>
        ) : (
          <div style={{ position: 'relative', width: SCREEN_LOGICAL_W, height: WEB_H }}>
            <Img
              src={staticFile('wahid-android-guide/h_settings.png')}
              style={{ width: SCREEN_LOGICAL_W, height: WEB_H, display: 'block' }}
            />
            <HighlightRing localFrame={f2} start={12} end={110} rect={[14, 76, 362, 42]} color={PAL.cyan} label="ค้นหาการตั้งค่าสด" />
            <HighlightRing localFrame={f2} start={102} end={dur - split - 8} rect={[14, 128, 114, 34]} color={PAL.amber} label="พักเตือน 24 ชม. / 3 วัน" />
            <TouchPointer localFrame={f2} tapAt={tapPause} x={72} y={144} color={PAL.amber} />
          </div>
        )}
      </AndroidPhoneShell>

      <SideBadge
        localFrame={f}
        fps={fps}
        delay={20}
        side="right"
        top={350}
        icon="⚡"
        title="5 สูตรด่วน 1 คลิก"
        sub="คุมเข้ม · นอนดึก · ถือศีลอด"
        accent={PAL.amber}
      />
      <SideBadge
        localFrame={f}
        fps={fps}
        delay={split + 14}
        side="left"
        top={1120}
        icon="⏸️"
        title="พักเตือนได้ทันที"
        sub="24 ชม. หรือ 3 วัน"
        accent={PAL.cyan}
      />
    </AbsoluteFill>
  );
};

const Scene8Outro: React.FC<{ dur: number; fps: number }> = ({ dur, fps }) => {
  const f = useCurrentFrame();
  const cards = [
    {
      delay: 14,
      step: '01 · ตอนเช้า',
      icon: '⚖️',
      title: 'ยืนชั่ง Xiaomi S400 นิ่งๆ 5 วิ',
      desc: 'ค่าน้ำหนัก + มวลไขมัน & REDMI Watch 6 ซิงก์เข้าแอปเอง',
      accent: PAL.cyan,
    },
    {
      delay: 88,
      step: '02 · ก่อนทานทุกมื้อ',
      icon: '📸',
      title: 'กดวิดเจ็ต 📷 ถ่ายอาหาร + เติมน้ำ',
      desc: 'AI นับแคลอรี่-โปรตีนใน 2 วิ พร้อมกด +250 มล. เก็บเป้าน้ำ',
      accent: PAL.jade,
    },
    {
      delay: 168,
      step: '03 · 23:30 น. ทุกคืน',
      icon: '🌙',
      title: 'ฟังสายวาฮิดเตือนเข้านอนตรงเวลา',
      desc: 'แก้หนี้การนอน ลดฮอร์โมนหิว Ghrelin ปิดสวิตช์ไขมันพุง',
      accent: PAL.amber,
    },
  ];

  const barProg = interpolate(f, [220, 340], [0, 1], { ...CLAMP, easing: Easing.out(Easing.cubic) });
  const shownKg = interpolate(barProg, [0, 1], [103.2, 80.0], CLAMP);

  return (
    <AbsoluteFill style={{ alignItems: 'center' }}>
      <div
        style={{
          position: 'absolute',
          top: 336,
          left: 64,
          right: 64,
          display: 'flex',
          flexDirection: 'column',
          gap: 24,
          fontFamily: THAI_FONT_FAMILY,
        }}
      >
        {cards.map((c) => {
          const p = spring({ fps, frame: Math.max(0, f - c.delay), config: { damping: 14, stiffness: 120 } });
          return (
            <div
              key={c.step}
              style={{
                background: 'linear-gradient(135deg, rgba(14,23,38,0.96), rgba(21,34,54,0.92))',
                border: `2.5px solid ${c.accent}77`,
                borderRadius: 28,
                padding: '24px 26px',
                display: 'flex',
                alignItems: 'center',
                gap: 22,
                boxShadow: `0 20px 50px rgba(0,0,0,0.55), 0 0 32px ${c.accent}1E`,
                opacity: p,
                transform: `translateY(${interpolate(p, [0, 1], [48, 0], CLAMP)}px) scale(${interpolate(p, [0, 1], [0.94, 1], CLAMP)})`,
              }}
            >
              <div
                style={{
                  width: 86,
                  height: 86,
                  borderRadius: 24,
                  background: `${c.accent}22`,
                  border: `2px solid ${c.accent}88`,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  fontSize: 42,
                  flexShrink: 0,
                }}
              >
                {c.icon}
              </div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 21, fontWeight: 800, color: c.accent, lineHeight: 1.38 }}>{c.step}</div>
                <div style={{ fontSize: 30, fontWeight: 900, color: '#FFFFFF', lineHeight: 1.38, paddingTop: 2 }}>
                  {c.title}
                </div>
                <div style={{ fontSize: 22, fontWeight: 500, color: '#CBD5E1', lineHeight: 1.45, marginTop: 4 }}>
                  {c.desc}
                </div>
              </div>
            </div>
          );
        })}

        {/* Goal Progress Card */}
        <div
          style={{
            marginTop: 8,
            background: 'linear-gradient(135deg, rgba(20,212,152,0.16), rgba(14,23,38,0.96))',
            border: `2.5px solid ${PAL.jade}`,
            borderRadius: 30,
            padding: '28px 30px',
            boxShadow: '0 24px 60px rgba(0,0,0,0.55), 0 0 42px rgba(20,212,152,0.28)',
            opacity: interpolate(f, [205, 228], [0, 1], CLAMP),
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
            <div style={{ fontSize: 26, fontWeight: 800, color: '#6EE7B7', lineHeight: 1.4 }}>
              🎯 เส้นทางสู่น้ำหนักเป้าหมาย
            </div>
            <div style={{ fontSize: 44, fontWeight: 900, color: '#FFFFFF', fontVariantNumeric: 'tabular-nums' }}>
              {shownKg.toFixed(1)} <span style={{ fontSize: 24, color: PAL.jade }}>กก.</span>
            </div>
          </div>
          <div
            style={{
              height: 22,
              borderRadius: 999,
              background: 'rgba(148,163,184,0.2)',
              overflow: 'hidden',
              marginTop: 18,
            }}
          >
            <div
              style={{
                width: `${15 + barProg * 85}%`,
                height: '100%',
                borderRadius: 999,
                background: 'linear-gradient(90deg, #22D3EE, #14D498, #F5A623)',
              }}
            />
          </div>
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              marginTop: 14,
              fontSize: 22,
              fontWeight: 700,
              color: '#CBD5E1',
            }}
          >
            <span>เริ่ม 103.2 กก.</span>
            <span style={{ color: PAL.jade }}>Wahid Bio-OS · Homelab Android v1.7.4</span>
            <span style={{ color: PAL.amber }}>เป้า 80.0 กก.</span>
          </div>
        </div>
      </div>
    </AbsoluteFill>
  );
};

// ─────────────────────────────────────────────────────────────────────────────
// Main Composition: WahidAndroidGuide (1080×1920, 30fps)
// ─────────────────────────────────────────────────────────────────────────────

export const WahidAndroidGuide: React.FC<WahidAndroidGuideProps> = (rawProps) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const scenes: GuideTimelineScene[] =
    rawProps.scenes && rawProps.scenes.length > 0 ? rawProps.scenes : DEFAULT_WAHID_ANDROID_PROPS.scenes;

  const activeIdx = Math.max(
    0,
    scenes.findIndex((s, i) => frame >= s.startFrame && (frame < s.endFrame || i === scenes.length - 1)),
  );
  const activeScene = scenes[activeIdx] || scenes[0];
  const meta = STEP_META[activeScene.id] || {
    pill: `STEP 0${activeIdx + 1}`,
    title: activeScene.title || 'Wahid Bio-OS',
    accent: PAL.jade,
  };

  // Cut frames for zero-black-frame LightLeakFlash
  const cutFrames = scenes.slice(1).map((s) => s.startFrame);

  // Merge cues across all scenes for KaraokeSubtitle
  const activeCues: SubtitleCue[] = activeScene.cues || [];
  const activeWords: WordBoundary[] = activeScene.wordBoundaries || [];

  const headerEnter = spring({
    fps,
    frame: Math.max(0, frame - activeScene.startFrame),
    config: { damping: 16, stiffness: 160 },
  });

  return (
    <AbsoluteFill
      style={{
        background: `radial-gradient(900px 680px at 18% 12%, ${meta.accent}20, transparent 62%), radial-gradient(860px 620px at 85% 78%, rgba(34,211,238,0.14), transparent 58%), linear-gradient(180deg, ${PAL.bgDeep} 0%, ${PAL.bgMid} 50%, ${PAL.bgDeep} 100%)`,
        overflow: 'hidden',
      }}
    >
      <ThaiFontLoader />

      {/* Subtle Telemetry Dot Grid */}
      <div
        style={{
          position: 'absolute',
          inset: 0,
          backgroundImage: 'radial-gradient(rgba(148,163,184,0.14) 1.5px, transparent 1.5px)',
          backgroundSize: '42px 42px',
          opacity: 0.45,
        }}
      />

      {/* Ambient Floating Particles */}
      <ParticleField count={42} seed="wahid-android-bio" color={meta.accent} drift={20} size={4} opacity={0.45} bokehRatio={0.25} />

      {/* 8-Step Top Progress Indicator (Strictly inside Top Safe Zone >= 150px!) */}
      <div
        style={{
          position: 'absolute',
          top: 148,
          left: 72,
          right: 72,
          display: 'flex',
          gap: 8,
          zIndex: 50,
        }}
      >
        {scenes.map((s, idx) => {
          const fill =
            idx < activeIdx
              ? 1
              : idx > activeIdx
                ? 0
                : interpolate(frame, [s.startFrame, s.endFrame], [0, 1], CLAMP);
          return (
            <div
              key={s.id}
              style={{
                flex: 1,
                height: 6,
                borderRadius: 999,
                background: 'rgba(148,163,184,0.22)',
                overflow: 'hidden',
              }}
            >
              <div
                style={{
                  width: `${fill * 100}%`,
                  height: '100%',
                  background: meta.accent,
                  borderRadius: 999,
                }}
              />
            </div>
          );
        })}
      </div>

      {/* Step Pill + Concise Scene Title (y: 164..248) */}
      <div
        style={{
          position: 'absolute',
          top: 164,
          left: 56,
          right: 56,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          zIndex: 50,
          opacity: headerEnter,
          transform: `translateY(${interpolate(headerEnter, [0, 1], [-14, 0], CLAMP)}px)`,
        }}
      >
        <div
          style={{
            fontFamily: THAI_FONT_FAMILY,
            fontSize: 21,
            fontWeight: 800,
            color: meta.accent,
            background: `${meta.accent}1C`,
            border: `1.5px solid ${meta.accent}66`,
            borderRadius: 999,
            padding: '4px 18px',
            lineHeight: 1.38,
            letterSpacing: 0.4,
          }}
        >
          {meta.pill}
        </div>
        <div
          style={{
            fontFamily: THAI_FONT_FAMILY,
            fontSize: 38,
            fontWeight: 900,
            color: '#FFFFFF',
            lineHeight: 1.38,
            paddingTop: 4,
            paddingBottom: 4,
            textAlign: 'center',
            textShadow: '0 4px 18px rgba(0,0,0,0.6)',
          }}
        >
          {meta.title}
        </div>
      </div>

      {/* Scenes with 1-frame safe overlaps */}
      {scenes.map((sc) => (
        <Sequence key={sc.id} from={sc.startFrame} durationInFrames={Math.max(30, sc.durationFrames)}>
          {sc.id === 's1_intro' && <Scene1Intro dur={sc.durationFrames} fps={fps} />}
          {sc.id === 's2_command' && <Scene2Command dur={sc.durationFrames} fps={fps} />}
          {sc.id === 's3_food_cam' && <Scene3FoodCam dur={sc.durationFrames} fps={fps} />}
          {sc.id === 's4_scale_watch' && <Scene4ScaleWatch dur={sc.durationFrames} fps={fps} />}
          {sc.id === 's5_workout' && <Scene5Workout dur={sc.durationFrames} fps={fps} />}
          {sc.id === 's6_calls_watch' && <Scene6CallsWatch dur={sc.durationFrames} fps={fps} />}
          {sc.id === 's7_settings' && <Scene7Settings dur={sc.durationFrames} fps={fps} />}
          {sc.id === 's8_outro' && <Scene8Outro dur={sc.durationFrames} fps={fps} />}
        </Sequence>
      ))}

      {/* Zero-black-frame LightLeak Transitions at every scene cut */}
      <LightLeakFlash at={cutFrames} durationFrames={16} color={PAL.jade} secondaryColor={PAL.cyan} intensity={0.78} />

      {/* Synced Karaoke Subtitles (strictly above 260px bottom safe zone!) */}
      {activeCues.length > 0 && (
        <KaraokeSubtitle
          cues={activeCues}
          wordBoundaries={activeWords}
          sceneSpeechStartSec={activeScene.speechStartSec ?? activeScene.startSec}
          accentColor={meta.accent}
          bottomOffset={258}
          theme="dark"
          fontSize={40}
        />
      )}

      {/* Subtle Cinema Vignette + Film Grain */}
      <FilmGrainVignette grain={0.035} vignette={0.42} vignetteColor="#03060C" />
    </AbsoluteFill>
  );
};
