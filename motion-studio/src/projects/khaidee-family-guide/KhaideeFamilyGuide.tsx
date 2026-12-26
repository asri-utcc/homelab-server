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
  type SubtitleCue,
  type WordBoundary,
} from '../../components/fx';

export interface KhaideeSceneData {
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

export interface KhaideeFamilyGuideProps {
  fps?: number;
  totalFrames?: number;
  scenes?: KhaideeSceneData[];
}

export const DEFAULT_KHAIDEE_GUIDE_PROPS: Required<KhaideeFamilyGuideProps> = {
  fps: 30,
  totalFrames: 3000,
  scenes: [
    { id: 's1_login_theme', badge: '01', title: 'เข้าแอป & ปรับธีมตามชอบ', startSec: 0, endSec: 12, startFrame: 0, durationFrames: 360, endFrame: 360 },
    { id: 's2_home_dash', badge: '02', title: 'หน้าหลัก & 4 ปุ่มลัดทำงานไว', startSec: 12, endSec: 24, startFrame: 360, durationFrames: 360, endFrame: 720 },
    { id: 's3_stock_receive', badge: '03', title: 'สต็อก รับของเข้า & ซูมดูรูป', startSec: 24, endSec: 38, startFrame: 720, durationFrames: 420, endFrame: 1140 },
    { id: 's4_repack', badge: '04', title: 'แบ่งบรรจุ คิดต้นทุนออโต้', startSec: 38, endSec: 50, startFrame: 1140, durationFrames: 360, endFrame: 1500 },
    { id: 's5_outlets_place', badge: '05', title: 'แผนที่ร้านค้า ปักหมุด & วางของ', startSec: 50, endSec: 63, startFrame: 1500, durationFrames: 390, endFrame: 1890 },
    { id: 's6_visit', badge: '06', title: 'เยี่ยมร้าน นับเหลือ & เก็บเงิน', startSec: 63, endSec: 77, startFrame: 1890, durationFrames: 420, endFrame: 2310 },
    { id: 's7_ai_helper', badge: '07', title: 'สั่ง AI ช่วยงาน & อ่านรูปบิล', startSec: 77, endSec: 88, startFrame: 2310, durationFrames: 330, endFrame: 2640 },
    { id: 's8_reports_family', badge: '08', title: 'บัญชี กำไรสุทธิ & สิทธิ์ครอบครัว', startSec: 88, endSec: 100, startFrame: 2640, durationFrames: 360, endFrame: 3000 },
  ],
};

const CLAMP = { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' } as const;

// Warm Notebook Palette matching ฝากขายหน่อยนะ
const PAL = {
  cream: '#FAF4EA',
  creamDeep: '#F2E6D4',
  gridLine: 'rgba(186, 152, 114, 0.19)',
  hole: '#E5D3BC',
  cocoa: '#3E2719',
  cocoaMid: '#5C3B24',
  muted: '#7B5E49',
  peach: '#E87A3E',
  peachSoft: '#FFE3D1',
  matcha: '#2F8F5B',
  matchaSoft: '#DDF3E4',
  sky: '#2A7EC9',
  skySoft: '#DCEEFF',
  gold: '#D99116',
  goldSoft: '#FFF0C8',
  white: '#FFFDF9',
};

// Phone frame geometry inside 1080x1920 Safe Zone
// Top safe: 0..145 | Progress+Header: 110..260 | Phone: 274..1486 | Subtitles: 1515..1655 | Bottom safe: 1660..1920
const SCREEN_W = 540;
const SCREEN_H = 1168; // matches 780x1688 aspect ratio (0.462)
const BEZEL = 16;
const FRAME_W = SCREEN_W + BEZEL * 2; // 572
const FRAME_H = SCREEN_H + BEZEL * 2; // 1200
const PHONE_LEFT = Math.round((1080 - FRAME_W) / 2); // 254
const PHONE_TOP = 276;

interface ScreenShotSpec {
  file: string;
  startPct: number;
  endPct: number;
  zoomFrom?: number;
  zoomTo?: number;
  focusX?: number; // 0..100 %
  focusY?: number; // 0..100 %
  highlight?: {
    x: number; // % of screen width
    y: number; // % of screen height
    w: number; // %
    h: number; // %
    label: string;
    color: string;
    delayPct?: number; // within this shot
  };
}

interface FloatingChipSpec {
  icon: string;
  title: string;
  sub?: string;
  side: 'left' | 'right';
  top: number; // px in 1080x1920
  delaySec: number;
  accent: string;
}

interface SceneConfig {
  stepLabel: string;
  title: string;
  accent: string;
  accentSoft: string;
  screens: ScreenShotSpec[];
  chips: FloatingChipSpec[];
  visitCalcCard?: boolean;
}

const SCENE_CONFIGS: Record<string, SceneConfig> = {
  s1_login_theme: {
    stepLabel: '01 · เข้าสู่ระบบ & ธีม',
    title: 'เข้าแอปไว ปรับธีมตามวัย',
    accent: PAL.peach,
    accentSoft: PAL.peachSoft,
    screens: [
      {
        file: 'khaidee-guide/01_login.png',
        startPct: 0,
        endPct: 0.46,
        zoomFrom: 1.0,
        zoomTo: 1.14,
        focusX: 50,
        focusY: 54,
        highlight: { x: 11, y: 47, w: 78, h: 34, label: 'กรอกรหัส + กด PIN 4 หลัก', color: PAL.peach, delayPct: 0.18 },
      },
      {
        file: 'khaidee-guide/03_theme.png',
        startPct: 0.46,
        endPct: 1,
        zoomFrom: 1.02,
        zoomTo: 1.12,
        focusX: 50,
        focusY: 48,
        highlight: { x: 9, y: 27, w: 82, h: 35, label: 'สมุดขนม / คลาสสิก 3 โทนสี', color: PAL.matcha, delayPct: 0.14 },
      },
    ],
    chips: [
      { icon: '🔐', title: 'PIN 4 หลัก', sub: 'เข้าไวทั้งบ้าน', side: 'left', top: 430, delaySec: 1.2, accent: PAL.peach },
      { icon: '🎨', title: 'แยกธีมทุกเครื่อง', sub: 'ข้อมูลไม่หาย', side: 'right', top: 1160, delaySec: 5.5, accent: PAL.matcha },
    ],
  },
  s2_home_dash: {
    stepLabel: '02 · หน้าหลัก & ปุ่มลัด',
    title: 'ดูครบทั้งบ้าน กดนำทางทีเดียว',
    accent: PAL.peach,
    accentSoft: PAL.peachSoft,
    screens: [
      {
        file: 'khaidee-guide/02_home.png',
        startPct: 0,
        endPct: 0.52,
        zoomFrom: 1.0,
        zoomTo: 1.18,
        focusX: 50,
        focusY: 56,
        highlight: { x: 8, y: 42, w: 84, h: 32, label: 'ร้านเลยรอบ + ปุ่มนำทาง', color: PAL.peach, delayPct: 0.2 },
      },
      {
        file: 'khaidee-guide/02_home.png',
        startPct: 0.52,
        endPct: 1,
        zoomFrom: 1.15,
        zoomTo: 1.24,
        focusX: 50,
        focusY: 86,
        highlight: { x: 4, y: 77, w: 92, h: 13, label: '4 ปุ่มลัด: เยี่ยม วาง แบ่ง รับเข้า', color: PAL.sky, delayPct: 0.12 },
      },
    ],
    chips: [
      { icon: '🧭', title: 'นำทางครบทุกร้าน', sub: 'Google Maps เรียงให้', side: 'right', top: 520, delaySec: 2.2, accent: PAL.sky },
      { icon: '⚡', title: '4 ปุ่มลัดหลัก', sub: 'แตะทำงานทันที', side: 'left', top: 1120, delaySec: 5.2, accent: PAL.peach },
    ],
  },
  s3_stock_receive: {
    stepLabel: '03 · สต็อก & ซูมรูปขนม',
    title: 'รับของหลายอย่าง ซูมดูรูป 2×',
    accent: PAL.sky,
    accentSoft: PAL.skySoft,
    screens: [
      {
        file: 'khaidee-guide/04_stock.png',
        startPct: 0,
        endPct: 0.3,
        zoomFrom: 1.0,
        zoomTo: 1.12,
        focusX: 50,
        focusY: 36,
        highlight: { x: 54, y: 7, w: 43, h: 8, label: 'กด รับเข้า / + สินค้า', color: PAL.sky, delayPct: 0.15 },
      },
      {
        file: 'khaidee-guide/05_receive.png',
        startPct: 0.3,
        endPct: 0.68,
        zoomFrom: 1.0,
        zoomTo: 1.14,
        focusX: 50,
        focusY: 56,
        highlight: { x: 8, y: 71, w: 84, h: 10, label: 'จ่ายแล้ว / ติดไว้ก่อน (เจ้าหนี้)', color: PAL.gold, delayPct: 0.2 },
      },
      {
        file: 'khaidee-guide/06_lightbox.png',
        startPct: 0.68,
        endPct: 1,
        zoomFrom: 1.02,
        zoomTo: 1.14,
        focusX: 50,
        focusY: 58,
        highlight: { x: 4, y: 70, w: 92, h: 8, label: 'ซูมใกล้ 2× + สลับพื้นขาว-เข้ม', color: PAL.peach, delayPct: 0.14 },
      },
    ],
    chips: [
      { icon: '🧾', title: 'หลายรายการ/บิล', sub: 'ใส่ราคาคิดทุนเป๊ะ', side: 'left', top: 460, delaySec: 3.8, accent: PAL.gold },
      { icon: '🔍', title: 'แตะรูปซูม 2×', sub: 'แยกขนมไม่พลาด', side: 'right', top: 1180, delaySec: 8.5, accent: PAL.peach },
    ],
  },
  s4_repack: {
    stepLabel: '04 · แบ่งบรรจุปี๊บ → กระปุก',
    title: 'คำนวณต้นทุนต่อกระปุกออโต้',
    accent: PAL.matcha,
    accentSoft: PAL.matchaSoft,
    screens: [
      {
        file: 'khaidee-guide/07_repack.png',
        startPct: 0,
        endPct: 0.52,
        zoomFrom: 1.0,
        zoomTo: 1.16,
        focusX: 50,
        focusY: 46,
        highlight: { x: 5, y: 40, w: 90, h: 24, label: 'เลือกสูตร: 1 ปี๊บ = 50 กระปุก', color: PAL.matcha, delayPct: 0.15 },
      },
      {
        file: 'khaidee-guide/07_repack.png',
        startPct: 0.52,
        endPct: 1,
        zoomFrom: 1.14,
        zoomTo: 1.24,
        focusX: 50,
        focusY: 85,
        highlight: { x: 5, y: 84, w: 90, h: 9, label: 'ต้นทุนต่อกระปุกคำนวณสด ฿8.80', color: PAL.peach, delayPct: 0.12 },
      },
    ],
    chips: [
      { icon: '🧮', title: 'ทุนจริง ฿8.80', sub: 'รวมขนม+กระปุก+ฝา', side: 'right', top: 480, delaySec: 2.6, accent: PAL.matcha },
      { icon: '🔄', title: 'ตัดสต็อกออโต้', sub: 'ปี๊บออก → กระปุกเข้า', side: 'left', top: 1150, delaySec: 5.8, accent: PAL.peach },
    ],
  },
  s5_outlets_place: {
    stepLabel: '05 · แผนที่ร้าน & วางของ',
    title: 'ปักหมุดร้าน ดูสีสถานะ วางของ',
    accent: PAL.matcha,
    accentSoft: PAL.matchaSoft,
    screens: [
      {
        file: 'khaidee-guide/08_outlets_map.png',
        startPct: 0,
        endPct: 0.62,
        zoomFrom: 1.0,
        zoomTo: 1.18,
        focusX: 50,
        focusY: 48,
        highlight: { x: 10, y: 26, w: 78, h: 48, label: 'เลขบนหมุด = กระปุก · สีบอกรอบตรวจ', color: PAL.matcha, delayPct: 0.15 },
      },
      {
        file: 'khaidee-guide/09_place.png',
        startPct: 0.62,
        endPct: 1,
        zoomFrom: 1.02,
        zoomTo: 1.12,
        focusX: 50,
        focusY: 50,
        highlight: { x: 6, y: 29, w: 88, h: 42, label: 'เลือกร้านวางของ → นัดตรวจออโต้', color: PAL.peach, delayPct: 0.15 },
      },
    ],
    chips: [
      { icon: '📍', title: 'ปักหมุด GPS', sub: 'ยืนหน้าร้านกดปักเลย', side: 'left', top: 440, delaySec: 2.0, accent: PAL.matcha },
      { icon: '🔔', title: 'นัดตรวจอัตโนมัติ', sub: 'แดงเลย · เหลืองใกล้', side: 'right', top: 1170, delaySec: 6.2, accent: PAL.peach },
    ],
  },
  s6_visit: {
    stepLabel: '06 · เยี่ยมร้าน & เก็บเงิน',
    title: 'ใส่แค่ของเหลือ คิดเงินให้ทันที',
    accent: PAL.gold,
    accentSoft: PAL.goldSoft,
    visitCalcCard: true,
    screens: [
      {
        file: 'khaidee-guide/10_visit.png',
        startPct: 0,
        endPct: 1,
        zoomFrom: 1.0,
        zoomTo: 1.12,
        focusX: 50,
        focusY: 46,
        highlight: { x: 6, y: 29, w: 88, h: 41, label: 'เลือกร้าน → ใส่จำนวนนับเหลือ', color: PAL.gold, delayPct: 0.12 },
      },
    ],
    chips: [
      { icon: '♻️', title: 'จัดการขนมค้าง', sub: 'เก็บกลับ/เปลี่ยน/ตัดเสีย', side: 'left', top: 430, delaySec: 4.8, accent: PAL.peach },
      { icon: '📴', title: 'ออฟไลน์ก็ใช้ได้', sub: 'ต่อเน็ตซิงก์ให้อัตโนมัติ', side: 'right', top: 1210, delaySec: 8.0, accent: PAL.sky },
    ],
  },
  s7_ai_helper: {
    stepLabel: '07 · ผู้ช่วย AI ฝากขายหน่อยนะ',
    title: 'พิมพ์สั่งหรือส่งรูป ตรวจก่อนบันทึก',
    accent: PAL.peach,
    accentSoft: PAL.peachSoft,
    screens: [
      {
        file: 'khaidee-guide/11_ai.png',
        startPct: 0,
        endPct: 0.55,
        zoomFrom: 1.0,
        zoomTo: 1.18,
        focusX: 50,
        focusY: 36,
        highlight: { x: 6, y: 27, w: 88, h: 28, label: 'คำสั่งลัด: ตั้งสูตร / เพิ่มของ / อ่านบิล', color: PAL.peach, delayPct: 0.15 },
      },
      {
        file: 'khaidee-guide/11_ai.png',
        startPct: 0.55,
        endPct: 1,
        zoomFrom: 1.12,
        zoomTo: 1.24,
        focusX: 50,
        focusY: 92,
        highlight: { x: 3, y: 92, w: 94, h: 7, label: 'ถ่ายรูปบิล / แนบรูป / พิมพ์สั่งเลย', color: PAL.sky, delayPct: 0.14 },
      },
    ],
    chips: [
      { icon: '📸', title: 'อ่านรูปบิล/ชั้นวาง', sub: 'ช่วยกรอกไม่ต้องพิมพ์', side: 'right', top: 510, delaySec: 2.8, accent: PAL.sky },
      { icon: '✅', title: 'ตรวจก่อนยืนยัน', sub: 'ไม่แก้ข้อมูลมั่ว 100%', side: 'left', top: 1120, delaySec: 5.5, accent: PAL.matcha },
    ],
  },
  s8_reports_family: {
    stepLabel: '08 · บัญชี & สิทธิ์ครอบครัว',
    title: 'กำไรสุทธิชัดเจน แยกสิทธิ์ทุกคน',
    accent: PAL.matcha,
    accentSoft: PAL.matchaSoft,
    screens: [
      {
        file: 'khaidee-guide/12_reports.png',
        startPct: 0,
        endPct: 0.42,
        zoomFrom: 1.0,
        zoomTo: 1.15,
        focusX: 50,
        focusY: 56,
        highlight: { x: 6, y: 41, w: 88, h: 42, label: 'งบกำไรขาดทุนสุทธิจริง + แชร์ได้', color: PAL.matcha, delayPct: 0.14 },
      },
      {
        file: 'khaidee-guide/13_balances.png',
        startPct: 0.42,
        endPct: 0.72,
        zoomFrom: 1.0,
        zoomTo: 1.14,
        focusX: 50,
        focusY: 42,
        highlight: { x: 5, y: 22, w: 90, h: 27, label: 'เช็กลูกหนี้ เจ้าหนี้ & มูลค่าสต็อก', color: PAL.gold, delayPct: 0.14 },
      },
      {
        file: 'khaidee-guide/14_settings.png',
        startPct: 0.72,
        endPct: 1,
        zoomFrom: 1.0,
        zoomTo: 1.16,
        focusX: 50,
        focusY: 28,
        highlight: { x: 4, y: 22, w: 46, h: 7, label: 'ครอบครัว & PIN แยกสิทธิ์', color: PAL.peach, delayPct: 0.14 },
      },
    ],
    chips: [
      { icon: '📊', title: 'งบกำไร & CSV', sub: 'หักทุน/ของเสีย/น้ำมัน', side: 'left', top: 440, delaySec: 1.8, accent: PAL.matcha },
      { icon: '👨‍👩‍👧', title: 'แยก PIN & สิทธิ์', sub: 'ลูกช่วยงานไม่พลาดบัญชี', side: 'right', top: 1180, delaySec: 7.4, accent: PAL.peach },
    ],
  },
};

// Warm Notebook Paper Background with spiral binding holes & soft pastel glow
const NotebookBackdrop: React.FC<{ accentSoft: string; accent: string }> = ({ accentSoft, accent }) => {
  const holes = Array.from({ length: 18 }, (_, i) => i);
  return (
    <AbsoluteFill
      style={{
        background: `linear-gradient(170deg, ${PAL.cream} 0%, ${PAL.creamDeep} 100%)`,
      }}
    >
      {/* Subtle graph-paper grid */}
      <div
        style={{
          position: 'absolute',
          inset: 0,
          backgroundImage: `
            linear-gradient(to right, ${PAL.gridLine} 1.5px, transparent 1.5px),
            linear-gradient(to bottom, ${PAL.gridLine} 1.5px, transparent 1.5px)
          `,
          backgroundSize: '44px 44px',
        }}
      />
      {/* Top & bottom soft pastel glows */}
      <div
        style={{
          position: 'absolute',
          top: -120,
          right: -120,
          width: 680,
          height: 680,
          borderRadius: '50%',
          background: `radial-gradient(circle, ${accentSoft} 0%, rgba(250,244,234,0) 70%)`,
          opacity: 0.9,
        }}
      />
      <div
        style={{
          position: 'absolute',
          bottom: 140,
          left: -140,
          width: 620,
          height: 620,
          borderRadius: '50%',
          background: `radial-gradient(circle, ${accent}22 0%, rgba(250,244,234,0) 72%)`,
        }}
      />
      {/* Left notebook binding holes */}
      <div
        style={{
          position: 'absolute',
          left: 26,
          top: 90,
          bottom: 90,
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'space-between',
          pointerEvents: 'none',
        }}
      >
        {holes.map((h) => (
          <div
            key={h}
            style={{
              width: 22,
              height: 22,
              borderRadius: '50%',
              background: PAL.hole,
              boxShadow: 'inset 0 2px 4px rgba(62,39,25,0.22)',
            }}
          />
        ))}
      </div>
    </AbsoluteFill>
  );
};

// Floating Sticker Chip (Papercut die-cut border + crisp shadow)
const FloatingChip: React.FC<{ chip: FloatingChipSpec; localFrame: number; fps: number }> = ({
  chip,
  localFrame,
  fps,
}) => {
  const startF = Math.round(chip.delaySec * fps);
  const prog = spring({
    frame: Math.max(0, localFrame - startF),
    fps,
    config: { damping: 14, stiffness: 180, mass: 0.8 },
  });
  if (localFrame < startF - 2) return null;
  const tx = interpolate(prog, [0, 1], [chip.side === 'left' ? -80 : 80, 0], CLAMP);
  const floatY = Math.sin((localFrame - startF) / 22) * 4;
  return (
    <div
      style={{
        position: 'absolute',
        top: chip.top,
        left: chip.side === 'left' ? 36 : undefined,
        right: chip.side === 'right' ? 36 : undefined,
        translate: `${tx}px ${floatY}px`,
        scale: `${interpolate(prog, [0, 1], [0.82, 1], CLAMP)}`,
        opacity: interpolate(prog, [0, 0.35], [0, 1], CLAMP),
        background: PAL.white,
        border: `4px solid ${chip.accent}`,
        borderRadius: 24,
        padding: '12px 18px',
        boxShadow: '0 12px 26px rgba(62, 39, 25, 0.18), 0 0 0 4px #FFFDF9',
        display: 'flex',
        alignItems: 'center',
        gap: 12,
        maxWidth: 310,
        zIndex: 35,
      }}
    >
      <div
        style={{
          width: 48,
          height: 48,
          borderRadius: 15,
          background: `${chip.accent}20`,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          fontSize: 28,
          flexShrink: 0,
        }}
      >
        {chip.icon}
      </div>
      <div style={{ minWidth: 0 }}>
        <div
          style={{
            fontFamily: THAI_FONT_FAMILY,
            fontSize: 23,
            fontWeight: 700,
            color: PAL.cocoa,
            lineHeight: 1.35,
            paddingTop: 2,
          }}
        >
          {chip.title}
        </div>
        {chip.sub && (
          <div
            style={{
              fontFamily: THAI_FONT_FAMILY,
              fontSize: 17,
              fontWeight: 600,
              color: PAL.muted,
              lineHeight: 1.35,
              paddingBottom: 2,
            }}
          >
            {chip.sub}
          </div>
        )}
      </div>
    </div>
  );
};

// Live Visit Calculation Card (for Scene 6: makes counting & payout crystal clear)
const VisitCalcOverlay: React.FC<{ localFrame: number; fps: number }> = ({ localFrame, fps }) => {
  const startF = Math.round(1.6 * fps);
  if (localFrame < startF) return null;
  const sp = spring({
    frame: localFrame - startF,
    fps,
    config: { damping: 16, stiffness: 170 },
  });
  const ty = interpolate(sp, [0, 1], [60, 0], CLAMP);
  const op = interpolate(sp, [0, 0.4], [0, 1], CLAMP);

  return (
    <div
      style={{
        position: 'absolute',
        left: PHONE_LEFT + BEZEL + 20,
        top: PHONE_TOP + BEZEL + 770,
        width: SCREEN_W - 40,
        translate: `0px ${ty}px`,
        opacity: op,
        background: '#FFFDF9',
        border: `3.5px solid ${PAL.gold}`,
        borderRadius: 22,
        padding: '16px 20px',
        boxShadow: '0 16px 34px rgba(62, 39, 25, 0.28)',
        zIndex: 32,
        fontFamily: THAI_FONT_FAMILY,
      }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
        <span style={{ fontSize: 21, fontWeight: 700, color: PAL.cocoa, lineHeight: 1.35 }}>
          🧮 คิดยอดอัตโนมัติ (ร้านป้าศรี)
        </span>
        <span
          style={{
            fontSize: 16,
            fontWeight: 700,
            background: PAL.matchaSoft,
            color: PAL.matcha,
            padding: '3px 10px',
            borderRadius: 999,
            lineHeight: 1.35,
          }}
        >
          ขายได้ 14 กระปุก
        </span>
      </div>
      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 19, color: PAL.muted, lineHeight: 1.45 }}>
        <span>วางเดิม 20 − นับเหลือ 6</span>
        <span style={{ fontWeight: 700, color: PAL.cocoa }}>ยอดขาย ฿350</span>
      </div>
      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 19, color: PAL.muted, lineHeight: 1.45 }}>
        <span>หักส่วนแบ่งร้าน (20%)</span>
        <span style={{ fontWeight: 700, color: '#C64232' }}>−฿70</span>
      </div>
      <div
        style={{
          marginTop: 8,
          paddingTop: 8,
          borderTop: '2px dashed #E5D3BC',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
        }}
      >
        <span style={{ fontSize: 22, fontWeight: 700, color: PAL.cocoa, lineHeight: 1.35 }}>💵 เก็บเงินจากร้าน</span>
        <span style={{ fontSize: 30, fontWeight: 800, color: PAL.matcha, lineHeight: 1.25 }}>฿280.00</span>
      </div>
    </div>
  );
};

// Individual Scene Component
const GuideSceneView: React.FC<{
  scene: KhaideeSceneData;
  sceneIndex: number;
  totalScenes: number;
}> = ({ scene, sceneIndex, totalScenes }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const cfg = SCENE_CONFIGS[scene.id] ?? SCENE_CONFIGS.s1_login_theme;
  const dur = Math.max(30, scene.durationFrames);
  const progress = Math.min(1, Math.max(0, frame / dur));

  // Entrance & exit smooth fade/scale (zero black frames)
  const enterSp = spring({ frame, fps, config: { damping: 18, stiffness: 160 } });
  const phoneEnterY = interpolate(enterSp, [0, 1], [36, 0], CLAMP);
  const headerEnterY = interpolate(enterSp, [0, 1], [-22, 0], CLAMP);
  const headerOp = interpolate(frame, [0, Math.round(0.25 * fps)], [0, 1], CLAMP);
  const exitOp = interpolate(frame, [dur - Math.round(0.2 * fps), dur], [1, 0.92], CLAMP);

  // Determine active screenshot segment
  const activeIdx = Math.max(
    0,
    cfg.screens.findIndex((s, i) => progress >= s.startPct && (progress < s.endPct || i === cfg.screens.length - 1)),
  );
  const activeShot = cfg.screens[activeIdx];
  const shotStartF = Math.round(activeShot.startPct * dur);
  const shotEndF = Math.round(activeShot.endPct * dur);
  const shotDur = Math.max(12, shotEndF - shotStartF);
  const shotLocalF = Math.max(0, frame - shotStartF);
  const shotProg = Math.min(1, shotLocalF / shotDur);

  const zoom = interpolate(
    shotProg,
    [0, 1],
    [activeShot.zoomFrom ?? 1.0, activeShot.zoomTo ?? 1.12],
    { ...CLAMP, easing: Easing.bezier(0.16, 1, 0.3, 1) },
  );
  const shotSlideX = activeIdx > 0
    ? interpolate(
        spring({ frame: shotLocalF, fps, config: { damping: 18, stiffness: 190 } }),
        [0, 1],
        [SCREEN_W * 0.25, 0],
        CLAMP,
      )
    : 0;
  const shotOp = activeIdx > 0 ? interpolate(shotLocalF, [0, Math.round(0.18 * fps)], [0, 1], CLAMP) : 1;

  // Highlight ring animation
  const hl = activeShot.highlight;
  const hlStartF = hl ? Math.round((hl.delayPct ?? 0.15) * shotDur) : 99999;
  const hlOp = hl
    ? interpolate(shotLocalF, [hlStartF, hlStartF + 8, shotDur - 6, shotDur], [0, 1, 1, 0.25], CLAMP)
    : 0;
  const hlPulse = 1 + Math.sin(Math.max(0, shotLocalF - hlStartF) / 7) * 0.025;

  return (
    <AbsoluteFill style={{ opacity: exitOp }}>
      <NotebookBackdrop accentSoft={cfg.accentSoft} accent={cfg.accent} />

      {/* Top 8-segment Progress Bar (y=112) */}
      <div
        style={{
          position: 'absolute',
          top: 112,
          left: 84,
          right: 84,
          display: 'flex',
          gap: 10,
          zIndex: 20,
        }}
      >
        {Array.from({ length: totalScenes }, (_, i) => {
          const fill = i < sceneIndex ? 1 : i === sceneIndex ? progress : 0;
          return (
            <div
              key={i}
              style={{
                flex: 1,
                height: 8,
                borderRadius: 999,
                background: 'rgba(92, 59, 36, 0.16)',
                overflow: 'hidden',
              }}
            >
              <div
                style={{
                  width: `${Math.round(fill * 100)}%`,
                  height: '100%',
                  borderRadius: 999,
                  background: i <= sceneIndex ? cfg.accent : 'transparent',
                }}
              />
            </div>
          );
        })}
      </div>

      {/* Header Pill + Title (y=138..262) */}
      <div
        style={{
          position: 'absolute',
          top: 138,
          left: 72,
          right: 72,
          textAlign: 'center',
          translate: `0px ${headerEnterY}px`,
          opacity: headerOp,
          zIndex: 20,
        }}
      >
        <div
          style={{
            display: 'inline-block',
            background: cfg.accent,
            color: '#FFFDF9',
            fontFamily: THAI_FONT_FAMILY,
            fontSize: 22,
            fontWeight: 700,
            lineHeight: 1.38,
            padding: '5px 20px',
            borderRadius: 999,
            boxShadow: `0 6px 16px ${cfg.accent}44`,
            marginBottom: 8,
          }}
        >
          {cfg.stepLabel}
        </div>
        <div
          style={{
            fontFamily: THAI_FONT_FAMILY,
            fontSize: 44,
            fontWeight: 700,
            color: PAL.cocoa,
            lineHeight: 1.38,
            paddingTop: 4,
            paddingBottom: 6,
            textShadow: '0 2px 0 rgba(255,255,255,0.8)',
          }}
        >
          {cfg.title}
        </div>
      </div>

      {/* Realistic Phone Frame with Live App Screenshot */}
      <div
        style={{
          position: 'absolute',
          left: PHONE_LEFT,
          top: PHONE_TOP,
          width: FRAME_W,
          height: FRAME_H,
          translate: `0px ${phoneEnterY}px`,
          borderRadius: 56,
          background: 'linear-gradient(145deg, #4A3121 0%, #2B1B12 100%)',
          padding: BEZEL,
          boxShadow: '0 28px 65px rgba(62, 39, 25, 0.28), 0 0 0 4px rgba(255,253,249,0.75)',
          zIndex: 15,
        }}
      >
        {/* Subtle Speaker Slit on Top Bezel (never overlaps app content) */}
        <div
          style={{
            position: 'absolute',
            top: 6,
            left: '50%',
            translate: '-50% 0',
            width: 84,
            height: 5,
            borderRadius: 999,
            background: 'rgba(255,255,255,0.18)',
            zIndex: 30,
          }}
        />
        {/* Inner Screen Viewport */}
        <div
          style={{
            position: 'relative',
            width: SCREEN_W,
            height: SCREEN_H,
            borderRadius: 42,
            overflow: 'hidden',
            background: '#FAF5EC',
          }}
        >
          <div
            style={{
              position: 'absolute',
              inset: 0,
              translate: `${shotSlideX}px 0px`,
              scale: `${zoom}`,
              transformOrigin: `${activeShot.focusX ?? 50}% ${activeShot.focusY ?? 50}%`,
              opacity: shotOp,
            }}
          >
            <Img
              src={staticFile(activeShot.file)}
              style={{
                width: '100%',
                height: '100%',
                objectFit: 'cover',
                display: 'block',
              }}
            />

            {/* Highlight Ring & Callout Badge inside zoomed screen coordinates */}
            {hl && hlOp > 0.02 && (
              <div
                style={{
                  position: 'absolute',
                  left: `${hl.x}%`,
                  top: `${hl.y}%`,
                  width: `${hl.w}%`,
                  height: `${hl.h}%`,
                  borderRadius: 16,
                  border: `5px solid ${hl.color}`,
                  boxShadow: `0 0 0 4px rgba(255,253,249,0.9), 0 0 24px ${hl.color}99`,
                  opacity: hlOp,
                  scale: `${hlPulse}`,
                  transformOrigin: '50% 50%',
                  pointerEvents: 'none',
                  zIndex: 24,
                }}
              >
                <div
                  style={{
                    position: 'absolute',
                    left: '50%',
                    top: hl.y > 74 ? -44 : undefined,
                    bottom: hl.y > 74 ? undefined : -44,
                    translate: '-50% 0',
                    background: hl.color,
                    color: '#FFFDF9',
                    fontFamily: THAI_FONT_FAMILY,
                    fontSize: 19,
                    fontWeight: 700,
                    lineHeight: 1.38,
                    padding: '4px 14px',
                    borderRadius: 999,
                    whiteSpace: 'nowrap',
                    boxShadow: '0 6px 16px rgba(62,39,25,0.35)',
                  }}
                >
                  {hl.label}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Live Visit Calculation Overlay (Scene 6) */}
      {cfg.visitCalcCard && <VisitCalcOverlay localFrame={frame} fps={fps} />}

      {/* Floating Papercut Feature Chips */}
      {cfg.chips.map((chip, idx) => (
        <FloatingChip key={idx} chip={chip} localFrame={frame} fps={fps} />
      ))}

      {/* Karaoke Subtitles in Bottom Safe Zone */}
      {scene.cues && scene.cues.length > 0 && (
        <KaraokeSubtitle
          cues={scene.cues}
          wordBoundaries={scene.wordBoundaries}
          sceneSpeechStartSec={scene.speechStartSec ?? 0}
          accentColor="#FFD166"
          bottomOffset={268}
          theme="dark"
          fontSize={36}
        />
      )}

      {/* Subtle Brand Footer Pill inside Safe Zone */}
      <div
        style={{
          position: 'absolute',
          bottom: 196,
          left: 0,
          right: 0,
          textAlign: 'center',
          fontFamily: THAI_FONT_FAMILY,
          fontSize: 20,
          fontWeight: 700,
          color: PAL.muted,
          lineHeight: 1.38,
          opacity: 0.85,
          zIndex: 20,
        }}
      >
        🫙 คู่มือครอบครัว · ฝากขายหน่อยนะ ({sceneIndex + 1}/{totalScenes})
      </div>
    </AbsoluteFill>
  );
};

export const KhaideeFamilyGuide: React.FC<Partial<KhaideeFamilyGuideProps>> = (rawProps) => {
  const scenes = rawProps.scenes?.length ? rawProps.scenes : DEFAULT_KHAIDEE_GUIDE_PROPS.scenes;
  const cuts = scenes.slice(1).map((s) => s.startFrame);

  return (
    <AbsoluteFill style={{ backgroundColor: PAL.cream }}>
      <ThaiFontLoader />
      {scenes.map((scene, idx) => (
        <Sequence
          key={scene.id}
          from={scene.startFrame}
          durationInFrames={Math.max(1, scene.durationFrames)}
        >
          <GuideSceneView scene={scene} sceneIndex={idx} totalScenes={scenes.length} />
        </Sequence>
      ))}
      <LightLeakFlash at={cuts} durationFrames={14} color="#FFD9A0" secondaryColor="#F28C5B" intensity={0.65} />
      <FilmGrainVignette grain={0.03} vignette={0.18} vignetteColor="#3E2719" />
    </AbsoluteFill>
  );
};
