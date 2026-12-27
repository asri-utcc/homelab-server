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
import { ThaiFontLoader, THAI_FONT_FAMILY } from '../../components/ThaiFontLoader';
import {
  FilmGrainVignette,
  KaraokeSubtitle,
  LightLeakFlash,
  ParticleField,
  transitionStyle,
} from '../../components/fx';

// คู่มือ Homelab Agent บน PC + Hand Control (16:9). Real screenshots from the agent's
// Status App / hand page / Agent Hub, plus drawn desktop demos for each gesture.

interface Cue {
  text: string;
  highlight?: string;
  startFrame?: number;
  endFrame?: number;
  startSec?: number;
  endSec?: number;
}

export interface HandGuideScene {
  id: string;
  title: string;
  startSec?: number;
  endSec?: number;
  startFrame: number;
  durationFrames: number;
  speechStartSec?: number;
  cues?: Cue[];
  subtitles?: Cue[];
  wordBoundaries?: Array<{ type?: string; offsetSec?: number; durationSec?: number; text: string }>;
}

export interface HandControlGuideProps extends Record<string, unknown> {
  fps?: number;
  totalFrames: number;
  scenes: HandGuideScene[];
}

export const DEFAULT_HAND_GUIDE_PROPS: HandControlGuideProps = {
  fps: 30,
  totalFrames: 9 * 420,
  scenes: [
    's1_intro', 's2_install', 's3_status_app', 's4_turn_on', 's5_pointer',
    's6_scroll_clutch', 's7_left_hand', 's8_settings', 's9_tips',
  ].map((id, i) => ({ id, title: id, startFrame: i * 420, durationFrames: 420 })),
};

const BG = '#060B13';
const PANEL = 'rgba(13, 21, 34, 0.94)';
const TEAL = '#00D4B8';
const CYAN = '#38BDF8';
const AMBER = '#F5A524';
const CORAL = '#F43F5E';
const INDIGO = '#818CF8';
const LIME = '#A3E635';
const INK = '#F8FAFC';
const INK_SOFT = '#D6E2F0';
const MUTED = '#8FA3BC';

const STAGE_W = 1120;
const STAGE_H = 630;
const TASKBAR_H = 46;

const IMG = {
  hub: { src: 'hand-control-guide/hub.png', w: 1440, h: 900 },
  status: { src: 'hand-control-guide/status.png', w: 500, h: 1646 },
  settings: { src: 'hand-control-guide/settings.png', w: 720, h: 1300 },
} as const;
type ImgKey = keyof typeof IMG;

type Demo =
  | 'trayIcon' | 'trayMenu' | 'hotkey' | 'camWindow'
  | 'move' | 'click' | 'drag' | 'rclick'
  | 'scrollV' | 'scrollH' | 'clutch' | 'reposition'
  | 'swipe' | 'thumbPeace' | 'knob' | 'twoHands'
  | 'oskVoice' | 'privacy' | 'lighting' | 'finale';

type View =
  | { kind: 'shot'; img: ImgKey; focus: [number, number, number, number]; tag: string }
  | { kind: 'status'; scrollY: number; tag: string }
  | { kind: 'desk'; demo: Demo; tag: string };

interface Bullet { icon: string; title: string; desc: string }
interface SceneSpec {
  badge: string;
  accent: string;
  heading: string;
  sub: string;
  isNew?: boolean;
  views: View[]; // one per subtitle cue
  bullets: Bullet[]; // one per subtitle cue
}

const SPECS: Record<string, SceneSpec> = {
  s1_intro: {
    badge: 'บทที่ 1 / 9 · ภาพรวม', accent: TEAL,
    heading: 'Homelab Agent บน PC', sub: 'โปรแกรมเดียว: รับงานหนัก · ทางลัดแอป · คุมคอมด้วยมือ',
    views: [
      { kind: 'shot', img: 'hub', focus: [0, 0, 1440, 900], tag: '🛰️ หน้า Agent Hub บนแดชบอร์ด' },
      { kind: 'shot', img: 'hub', focus: [0, 70, 1440, 140], tag: '⚡ เครื่องลูกช่วยเรนเดอร์ / ถอดเสียง / งานหนัก' },
      { kind: 'status', scrollY: 250, tag: '🖥️ Status App · ทางลัดแอป Homelab' },
      { kind: 'desk', demo: 'move', tag: '🖐 Hand Control · ใช้มือแทนเมาส์' },
    ],
    bullets: [
      { icon: '🧩', title: 'โปรแกรมเดียวจบ', desc: 'homelab-agent.exe ขนาดเล็ก กินแรมน้อย' },
      { icon: '⚙️', title: 'รับงานหนักแทนเซิร์ฟเวอร์', desc: 'เรนเดอร์วิดีโอ · ถอดเสียง · Blender' },
      { icon: '🚀', title: 'ทางลัดเปิดแอปโฮมแล็บ', desc: 'Dashboard · AI Chat · สุขภาพ · แผนที่' },
      { icon: '🖐', title: 'Hand Control (ใหม่!)', desc: 'ขยับมือหน้ากล้อง คุมคอมทั้งเครื่อง' },
    ],
  },
  s2_install: {
    badge: 'บทที่ 2 / 9 · ติดตั้ง', accent: CYAN,
    heading: 'ติดตั้ง Agent ครั้งเดียวจบ', sub: 'ดาวน์โหลดจากหน้า Agent Hub แล้วดับเบิลคลิก',
    views: [
      { kind: 'shot', img: 'hub', focus: [0, 0, 760, 220], tag: '🛰️ เมนู Agent Hub บนแดชบอร์ด' },
      { kind: 'shot', img: 'hub', focus: [22, 225, 720, 250], tag: '⬇️ ปุ่มดาวน์โหลด homelab-agent.exe' },
      { kind: 'shot', img: 'hub', focus: [770, 295, 640, 115], tag: '⚡ คำสั่งบรรทัดเดียวใน PowerShell' },
      { kind: 'desk', demo: 'trayIcon', tag: '✅ ไอคอนขึ้นมุมขวาล่างข้างนาฬิกา' },
    ],
    bullets: [
      { icon: '🌐', title: 'เข้าหน้า Agent Hub', desc: 'จากแดชบอร์ด หรือ /agent-hub' },
      { icon: '⬇️', title: 'ดาวน์โหลด .exe แล้วดับเบิลคลิก', desc: 'ติดตั้งเองอัตโนมัติ ไม่ต้องตั้งค่า' },
      { icon: '⌨️', title: 'หรือวางคำสั่งใน PowerShell', desc: 'irm …/install.ps1 | iex' },
      { icon: '🔁', title: 'เปิดเองทุกครั้งที่เปิดเครื่อง', desc: 'ไอคอนเปลี่ยนสีตามสถานะ ว่าง/ทำงาน/พัก' },
    ],
  },
  s3_status_app: {
    badge: 'บทที่ 3 / 9 · เมนู & Status App', accent: INDIGO,
    heading: 'เมนูไอคอน & Status App', sub: 'ทุกอย่างของเครื่องนี้ อยู่ในหน้าต่างเดียว',
    views: [
      { kind: 'desk', demo: 'trayMenu', tag: '🖱️ คลิกขวาไอคอน = เมนูลัด' },
      { kind: 'status', scrollY: 250, tag: '🚀 แอป Homelab & เครื่องมือ PC' },
      { kind: 'status', scrollY: 400, tag: '📥 Homelab Drop · Clipboard' },
      { kind: 'status', scrollY: 1080, tag: '📊 โหลดเครื่อง · งาน · ประวัติ' },
    ],
    bullets: [
      { icon: '🖱️', title: 'คลิกขวา = เมนู · คลิกซ้าย = Status App', desc: 'หน้าต่างเล็กลอยข้างนาฬิกา' },
      { icon: '🚀', title: 'ปุ่มเปิดแอป 8 ตัว', desc: 'Dashboard · AI Chat · สุขภาพ · แผนที่ · PDF' },
      { icon: '📥', title: 'Homelab Drop บนเดสก์ท็อป', desc: 'ลากไฟล์วาง = อัปโหลดขึ้นเซิร์ฟเวอร์ให้เอง' },
      { icon: '⏸️', title: 'Clipboard · โหลดเครื่อง · พักรับงาน', desc: 'กดพักไว้ตอนเล่นเกม ไม่โดนแย่งเครื่อง' },
    ],
  },
  s4_turn_on: {
    badge: 'บทที่ 4 / 9 · เปิด-ปิด Hand Control', accent: AMBER, isNew: true,
    heading: 'เปิด Hand Control ได้ 5 ทาง', sub: 'และมีเบรกฉุกเฉินเสมอ: Ctrl+Alt+H',
    views: [
      { kind: 'desk', demo: 'hotkey', tag: '⌨️ ปุ่มลัด Ctrl+Alt+H' },
      { kind: 'status', scrollY: 600, tag: '🖐 การ์ด Hand Control ใน Status App' },
      { kind: 'shot', img: 'hub', focus: [440, 500, 1000, 110], tag: '📱 ปุ่ม 🖐 Hand Control ใน Agent Hub' },
      { kind: 'desk', demo: 'camWindow', tag: '📷 หน้าต่างกล้องลอยมุมขวาล่าง' },
    ],
    bullets: [
      { icon: '⌨️', title: 'Ctrl+Alt+H ที่ไหนก็ได้', desc: 'กดครั้งแรก = เปิดกล้องและเริ่มคุม' },
      { icon: '🖱️', title: 'เมนูไอคอน / การ์ด Status App', desc: '“🖐 เปิด Hand Control”' },
      { icon: '📱', title: 'ปุ่ม 🖐 ใน Agent Hub / agent-ctl', desc: 'สั่งจากมือถือหรือจาก AI ก็ได้' },
      { icon: '🛑', title: 'กด Ctrl+Alt+H ซ้ำ = หยุดทันที', desc: 'เคอร์เซอร์วิ่งมั่วเมื่อไหร่ กดเลย' },
    ],
  },
  s5_pointer: {
    badge: 'บทที่ 5 / 9 · มือขวา: เมาส์', accent: TEAL,
    heading: 'มือขวา = เมาส์', sub: 'ยืนห่างกล้อง ~ครึ่งเมตร ขยับในกรอบสีฟ้า',
    views: [
      { kind: 'desk', demo: 'move', tag: '🖐 แบมือ = เลื่อนเมาส์' },
      { kind: 'desk', demo: 'click', tag: '👌 จีบ 1 ที = คลิก · 2 ที = ดับเบิลคลิก' },
      { kind: 'desk', demo: 'drag', tag: '👌 จีบค้าง + ขยับ = ลากวาง' },
      { kind: 'desk', demo: 'rclick', tag: '🤏 จีบโป้ง+นิ้วกลาง = คลิกขวา' },
    ],
    bullets: [
      { icon: '🖐', title: 'แบมือขยับ = เลื่อนเมาส์', desc: 'เคอร์เซอร์ตามกลางฝ่ามือ ไม่สั่น' },
      { icon: '👌', title: 'จีบโป้ง+ชี้ = คลิก', desc: 'จีบเร็วๆ 2 ที = ดับเบิลคลิก' },
      { icon: '✊', title: 'จีบค้างแล้วขยับ = ลากวาง', desc: 'ลากไฟล์ ย้ายหน้าต่าง เลือกข้อความ' },
      { icon: '🤏', title: 'จีบโป้ง+นิ้วกลาง = คลิกขวา', desc: 'เปิดเมนูคลิกขวาได้ทุกที่' },
    ],
  },
  s6_scroll_clutch: {
    badge: 'บทที่ 6 / 9 · มือขวา: เลื่อน & ล็อก', accent: CYAN,
    heading: 'เลื่อนหน้า & ล็อกเคอร์เซอร์', sub: 'สองนิ้ว = ล้อเมาส์ · กำมือ = ยกเมาส์',
    views: [
      { kind: 'desk', demo: 'scrollV', tag: '✌ ชูสองนิ้ว ขึ้น-ลง = เลื่อนหน้า' },
      { kind: 'desk', demo: 'scrollH', tag: '✌ ซ้าย-ขวา = เลื่อนแนวนอน' },
      { kind: 'desk', demo: 'clutch', tag: '✊ กำมือ = ล็อกเคอร์เซอร์' },
      { kind: 'desk', demo: 'reposition', tag: '🖐 แบมือใหม่ = ขยับต่อ' },
    ],
    bullets: [
      { icon: '✌', title: 'สองนิ้ว ขึ้น-ลง = เลื่อนหน้า', desc: 'เหมือนหมุนล้อเมาส์' },
      { icon: '↔️', title: 'สองนิ้ว ซ้าย-ขวา', desc: 'เลื่อนแนวนอน ตาราง/ไทม์ไลน์' },
      { icon: '✊', title: 'กำมือ = ล็อกเคอร์เซอร์', desc: 'กำมือแล้วไม่คลิกมั่ว' },
      { icon: '🔄', title: 'ยกมือกลับกลางกรอบ', desc: 'แบมืออีกครั้ง เคอร์เซอร์ขยับต่อ' },
    ],
  },
  s7_left_hand: {
    badge: 'บทที่ 7 / 9 · มือซ้าย: คำสั่งลัด', accent: CORAL,
    heading: 'มือซ้าย = คีย์ลัด', sub: 'ปัด · ค้างท่า · ปุ่มหมุน (เปลี่ยนคำสั่งได้)',
    views: [
      { kind: 'desk', demo: 'swipe', tag: '👋 ปัด ← → ↑ ↓' },
      { kind: 'desk', demo: 'thumbPeace', tag: '👍 ค้าง = เพลง · ✌ ค้าง = คีย์บอร์ดบนจอ' },
      { kind: 'desk', demo: 'knob', tag: '🤏 จีบแล้วยก = ปุ่มหมุนเสียง' },
      { kind: 'desk', demo: 'twoHands', tag: '🙌 แบสองมือนิ่ง 1.5 วิ' },
    ],
    bullets: [
      { icon: '👋', title: 'ปัด ← Back · → Forward', desc: '↑ Task View · ↓ Show Desktop' },
      { icon: '👍', title: '👍 ค้าง = เล่น/หยุดเพลง', desc: '✌ ค้าง = เปิดคีย์บอร์ดบนจอ' },
      { icon: '🎚️', title: 'จีบแล้วยกขึ้น-ลง', desc: 'ปรับเสียง (หรือซูม / เลื่อนหน้า)' },
      { icon: '🙌', title: 'แบสองมือนิ่ง 1.5 วิ', desc: 'เปิด/หยุดการควบคุม ไม่ต้องแตะคีย์บอร์ด' },
    ],
  },
  s8_settings: {
    badge: 'บทที่ 8 / 9 · ตั้งค่า & พิมพ์', accent: LIME,
    heading: 'ปรับให้เข้ามือ & พิมพ์ข้อความ', sub: 'กด ⚙ บนหน้าต่างกล้อง',
    views: [
      { kind: 'shot', img: 'settings', focus: [0, 420, 720, 260], tag: '⚙ เคอร์เซอร์: มือ · ความไว · กรอบ' },
      { kind: 'shot', img: 'settings', focus: [0, 640, 720, 200], tag: '📐 กำหนดกรอบเอง · คลิกค้างนิ่ง' },
      { kind: 'shot', img: 'settings', focus: [0, 960, 720, 330], tag: '🔁 เปลี่ยนคำสั่งของแต่ละท่าได้' },
      { kind: 'desk', demo: 'oskVoice', tag: '⌨️ คีย์บอร์ดบนจอ · 🎙️ Win+H' },
    ],
    bullets: [
      { icon: '⚙️', title: 'สลับมือ · ความไว · ความนิ่ง', desc: 'โหมด Adaptive แม่น+เร็ว (ค่าเริ่มต้น)' },
      { icon: '📐', title: 'กำหนดกรอบเอง 4 วิ', desc: 'กวาดมือทั่วๆ ไม่ต้องเอื้อมสุดแขน' },
      { icon: '🔁', title: 'เปลี่ยนคำสั่ง 30+ แบบ', desc: 'คลิกค้างนิ่ง (Dwell) สำหรับคนจีบไม่ถนัด' },
      { icon: '🎙️', title: 'พิมพ์ด้วย OSK หรือ Win+H', desc: 'คีย์บอร์ดบนจอ / พิมพ์ด้วยเสียง' },
    ],
  },
  s9_tips: {
    badge: 'บทที่ 9 / 9 · ปลอดภัย & เคล็ดลับ', accent: TEAL,
    heading: 'ปลอดภัย & เคล็ดลับ', sub: 'ภาพไม่ออกนอกเครื่อง · แสงดี = คุมแม่น',
    views: [
      { kind: 'desk', demo: 'privacy', tag: '🔒 ประมวลผลในเครื่อง 100%' },
      { kind: 'desk', demo: 'privacy', tag: '🛡️ ข้อจำกัดของ Windows' },
      { kind: 'desk', demo: 'lighting', tag: '💡 แสงหน้ามือ · กล้องระดับอก' },
      { kind: 'desk', demo: 'finale', tag: '🖐 พร้อมใช้งาน!' },
    ],
    bullets: [
      { icon: '🔒', title: 'ภาพกล้องไม่ถูกส่งออก', desc: 'MediaPipe รันบนเครื่องคุณเอง' },
      { icon: '🛡️', title: 'Admin · UAC · หน้าล็อกจอ', desc: 'ไม่รับคำสั่งจากมือ (กันโดนแฮ็ก)' },
      { icon: '💡', title: 'แสงส่องหน้ามือ ไม่ย้อนแสง', desc: 'กล้องระดับอก ห่าง ~50 ซม.' },
      { icon: '🎉', title: 'ลองเล่นเลย!', desc: 'Ctrl+Alt+H แล้วยกมือขึ้นหน้ากล้อง' },
    ],
  },
};

const clamp = { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' } as const;
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const T = (fontSize: number, color = INK, weight = 700): React.CSSProperties => ({
  fontFamily: THAI_FONT_FAMILY,
  fontSize,
  fontWeight: weight,
  color,
  lineHeight: 1.4,
});

// ---------- Desktop mock pieces ----------

const Cursor: React.FC<{ x: number; y: number; pressed?: boolean; locked?: boolean }> = ({ x, y, pressed, locked }) => (
  <div style={{ position: 'absolute', left: x, top: y, width: 0, height: 0, zIndex: 40 }}>
    <svg width={34} height={44} viewBox="0 0 17 22" style={{ position: 'absolute', left: -2, top: -2, scale: pressed ? '0.88' : '1' }}>
      <path d="M1 1 L1 17 L5 13 L8 20 L11 19 L8 12 L14 12 Z" fill="#fff" stroke="#111" strokeWidth={1.2} strokeLinejoin="round" />
    </svg>
    {locked && (
      <div style={{ position: 'absolute', left: 26, top: 22, ...T(30), filter: 'drop-shadow(0 2px 6px #000)' }}>🔒</div>
    )}
  </div>
);

const Ripple: React.FC<{ x: number; y: number; t: number; color?: string }> = ({ x, y, t, color = TEAL }) => {
  if (t < 0 || t > 16) return null;
  const r = interpolate(t, [0, 16], [6, 46]);
  return (
    <div
      style={{
        position: 'absolute', left: x - r, top: y - r, width: r * 2, height: r * 2, borderRadius: '50%',
        border: `4px solid ${color}`, opacity: interpolate(t, [0, 16], [1, 0]), zIndex: 39,
      }}
    />
  );
};

const Win: React.FC<{
  x: number; y: number; w: number; h: number; title: string; children?: React.ReactNode; style?: React.CSSProperties;
}> = ({ x, y, w, h, title, children, style }) => (
  <div
    style={{
      position: 'absolute', left: x, top: y, width: w, height: h, borderRadius: 12, overflow: 'hidden',
      background: '#111827', border: '1.5px solid rgba(148,163,184,0.35)', boxShadow: '0 18px 40px rgba(0,0,0,0.55)', ...style,
    }}
  >
    <div style={{ height: 38, background: '#1F2937', display: 'flex', alignItems: 'center', padding: '0 14px', gap: 8 }}>
      <span style={{ ...T(20, INK_SOFT, 700) }}>{title}</span>
      <span style={{ flex: 1 }} />
      <span style={{ ...T(18, MUTED, 400) }}>—  ☐  ✕</span>
    </div>
    <div style={{ position: 'relative', width: '100%', height: h - 38, overflow: 'hidden' }}>{children}</div>
  </div>
);

const ArticleLines: React.FC<{ offsetY?: number; offsetX?: number }> = ({ offsetY = 0, offsetX = 0 }) => (
  <div style={{ position: 'absolute', left: 24 + offsetX, top: 18 - offsetY, width: 1400 }}>
    {Array.from({ length: 40 }).map((_, i) => (
      <div key={i} style={{ display: 'flex', gap: 14, marginBottom: 18, alignItems: 'center' }}>
        {i % 6 === 0 ? (
          <div style={{ width: 160, height: 90, borderRadius: 10, background: `hsl(${(i * 37) % 360} 55% 40%)` }} />
        ) : null}
        <div style={{ height: 14, width: 420 + ((i * 97) % 260), borderRadius: 7, background: i % 6 === 0 ? '#64748B' : '#334155' }} />
        <div style={{ height: 14, width: 180 + ((i * 53) % 200), borderRadius: 7, background: '#334155' }} />
        <div style={{ height: 14, width: 300, borderRadius: 7, background: '#273449' }} />
      </div>
    ))}
  </div>
);

const Taskbar: React.FC<{ trayGlow?: number; accent: string }> = ({ trayGlow = 0, accent }) => (
  <div
    style={{
      position: 'absolute', left: 0, right: 0, bottom: 0, height: TASKBAR_H, background: 'rgba(17,24,39,0.96)',
      borderTop: '1px solid rgba(148,163,184,0.25)', display: 'flex', alignItems: 'center', padding: '0 16px', gap: 14, zIndex: 30,
    }}
  >
    <span style={{ ...T(24, CYAN) }}>⊞</span>
    <div style={{ width: 220, height: 26, borderRadius: 13, background: '#1F2937', ...T(16, MUTED, 400), paddingLeft: 12, lineHeight: '26px' }}>
      🔍 ค้นหา
    </div>
    <span style={{ ...T(22) }}>📁</span>
    <span style={{ ...T(22) }}>🌐</span>
    <span style={{ flex: 1 }} />
    <div
      style={{
        width: 36, height: 36, borderRadius: 10, display: 'flex', alignItems: 'center', justifyContent: 'center',
        background: trayGlow > 0 ? `${accent}33` : 'transparent', boxShadow: trayGlow > 0 ? `0 0 ${18 * trayGlow}px ${accent}` : 'none',
        border: trayGlow > 0 ? `2px solid ${accent}` : '2px solid transparent',
      }}
    >
      <div style={{ width: 16, height: 16, borderRadius: '50%', background: TEAL, boxShadow: `0 0 8px ${TEAL}` }} />
    </div>
    <span style={{ ...T(16, INK_SOFT, 400), fontFamily: 'monospace' }}>14:05</span>
  </div>
);

const Toast: React.FC<{ text: string; t: number; x?: number; y?: number; color?: string; size?: number }> = ({
  text, t, x = STAGE_W / 2, y = 120, color = TEAL, size = 40,
}) => {
  const { fps } = useVideoConfig();
  const p = spring({ fps, frame: Math.max(0, t), config: { damping: 14, stiffness: 160 } });
  if (t < 0) return null;
  return (
    <div
      style={{
        position: 'absolute', left: x, top: y, translate: '-50% -50%', scale: `${0.7 + 0.3 * p}`, opacity: p,
        padding: '14px 30px', borderRadius: 18, background: 'rgba(6,12,22,0.94)', border: `3px solid ${color}`,
        boxShadow: `0 0 30px ${color}55`, ...T(size), whiteSpace: 'nowrap', zIndex: 35,
      }}
    >
      {text}
    </div>
  );
};

// Camera inset: the floating hand window with the current pose emoji.
const CamInset: React.FC<{ emoji: string; label: string; hx: number; hy: number; accent: string; status?: string }> = ({
  emoji, label, hx, hy, accent, status = '● ควบคุมอยู่',
}) => (
  <div
    style={{
      position: 'absolute', right: 18, bottom: TASKBAR_H + 14, width: 300, height: 214, borderRadius: 14, overflow: 'hidden',
      background: 'radial-gradient(ellipse at 50% 60%, #1c2a3d, #070c14)', border: `2.5px solid ${accent}`,
      boxShadow: `0 14px 36px rgba(0,0,0,0.6), 0 0 22px ${accent}44`, zIndex: 32,
    }}
  >
    <div style={{ position: 'absolute', left: 10, top: 8, padding: '2px 10px', borderRadius: 999, background: '#065F46', ...T(15, '#D1FAE5') }}>
      {status}
    </div>
    <div style={{ position: 'absolute', right: 10, top: 8, ...T(15, MUTED, 400) }}>30 FPS</div>
    <div style={{ position: 'absolute', left: 50, top: 46, width: 200, height: 130, border: `2px dashed ${CYAN}88`, borderRadius: 8 }} />
    <div style={{ position: 'absolute', left: 50 + hx * 200, top: 46 + hy * 130, translate: '-50% -50%', fontSize: 62, filter: `drop-shadow(0 0 12px ${accent})` }}>
      {emoji}
    </div>
    <div style={{ position: 'absolute', left: 0, right: 0, bottom: 4, textAlign: 'center', ...T(17, INK_SOFT) }}>{label}</div>
  </div>
);

const DESK_ICONS = [
  { x: 40, y: 30, icon: '📁', name: 'เอกสาร' },
  { x: 40, y: 140, icon: '🖼️', name: 'รูปภาพ' },
  { x: 40, y: 250, icon: '📥', name: 'Homelab Drop' },
];

const DeskDemo: React.FC<{ demo: Demo; t: number; dur: number; accent: string }> = ({ demo, t, dur, accent }) => {
  const W = STAGE_W;
  const H = STAGE_H;
  const u = Math.min(1, Math.max(0, t / Math.max(1, dur)));
  let cx = 640;
  let cy = 300;
  let pressed = false;
  let locked = false;
  let emoji = '🖐';
  let handLabel = 'มือขวา · เมาส์';
  let hx = 0.5;
  let hy = 0.5;
  let camStatus: string | undefined;
  let showCam = true;
  let trayGlow = 0;
  const layers: React.ReactNode[] = [];

  const browser = (offsetY = 0, offsetX = 0, title = '🌐 เว็บเบราว์เซอร์') => (
    <Win key="browser" x={180} y={24} w={700} h={480} title={title}>
      <ArticleLines offsetY={offsetY} offsetX={offsetX} />
    </Win>
  );

  switch (demo) {
    case 'trayIcon': {
      showCam = false;
      trayGlow = 0.6 + 0.4 * Math.sin(t / 5);
      layers.push(browser(0));
      layers.push(
        <div key="balloon" style={{
          position: 'absolute', right: 20, bottom: TASKBAR_H + 16, width: 430, padding: '16px 20px', borderRadius: 14,
          background: '#1F2937', border: `2px solid ${accent}`, opacity: interpolate(t, [10, 22], [0, 1], clamp), zIndex: 31,
        }}>
          <div style={T(24)}>🛰️ Homelab Agent</div>
          <div style={T(20, INK_SOFT, 400)}>เชื่อมต่อเครื่องแม่แล้ว · พร้อมรับงาน</div>
        </div>,
      );
      layers.push(<Toast key="arrow" text="ไอคอนอยู่ตรงนี้ ↘" t={t - 26} x={W - 230} y={H - 190} color={accent} size={30} />);
      cx = interpolate(t, [0, 40], [500, W - 120], clamp);
      cy = interpolate(t, [0, 40], [300, H - 26], clamp);
      break;
    }
    case 'trayMenu': {
      showCam = false;
      trayGlow = 1;
      cx = interpolate(t, [0, 20], [600, W - 120], clamp);
      cy = interpolate(t, [0, 20], [260, H - 26], clamp);
      layers.push(browser(0));
      const items = [
        '📊 เปิดแอปดูสถานะ (Status App)', '📡 เช็กสถานะกับเครื่องแม่', '⏸️ พักรับงานชั่วคราว', '—',
        '🏠 เปิด Homelab Dashboard', '💬 AI Chat · 📞 AI Call', '❤️ สุขภาพ · 🗺️ แผนที่ · 📄 PDF', '—',
        '🖐 เปิด Hand Control (Ctrl+Alt+H)', '📥 เปิดโฟลเดอร์ Homelab Drop', '📋 ส่ง / 📲 ดึง Clipboard', '—', '🚪 ออกจาก Homelab Agent',
      ];
      const op = interpolate(t, [22, 30], [0, 1], clamp);
      layers.push(
        <div key="menu" style={{
          position: 'absolute', right: 60, bottom: TASKBAR_H + 6, width: 470, padding: '8px 0', borderRadius: 10, background: '#1F2937',
          border: '1.5px solid rgba(148,163,184,0.4)', boxShadow: '0 18px 40px rgba(0,0,0,0.6)', opacity: op, zIndex: 31,
          translate: `0px ${(1 - op) * 20}px`,
        }}>
          {items.map((it, i) => (it === '—' ? (
            <div key={i} style={{ height: 1, background: 'rgba(148,163,184,0.25)', margin: '5px 12px' }} />
          ) : (
            <div key={i} style={{
              padding: '3px 18px', ...T(20, it.startsWith('🖐') ? '#FDE68A' : INK_SOFT, it.startsWith('🖐') ? 700 : 400),
              background: it.startsWith('🖐') && t > 50 ? `${AMBER}26` : 'transparent',
            }}>{it}</div>
          )))}
        </div>,
      );
      if (t > 30) { cx = W - 380; cy = H - 250; }
      layers.push(<Ripple key="rp" x={W - 120} y={H - 26} t={t - 20} color={accent} />);
      break;
    }
    case 'hotkey': {
      showCam = t > 50;
      layers.push(browser(0));
      const keys = ['Ctrl', 'Alt', 'H'];
      layers.push(
        <div key="keys" style={{ position: 'absolute', left: 0, right: 0, top: 170, display: 'flex', justifyContent: 'center', gap: 26, zIndex: 34 }}>
          {keys.map((k, i) => {
            const down = t > 10 + i * 6 && t < 44;
            return (
              <React.Fragment key={k}>
                {i > 0 && <div style={{ ...T(64, MUTED), alignSelf: 'center' }}>+</div>}
                <div style={{
                  minWidth: 150, height: 130, padding: '0 26px', borderRadius: 20, display: 'flex', alignItems: 'center', justifyContent: 'center',
                  background: down ? accent : '#1F2937', color: down ? '#111' : INK, border: `3px solid ${accent}`,
                  boxShadow: down ? `0 2px 0 #7c5310, 0 0 36px ${accent}` : '0 10px 0 #0b1220', translate: down ? '0px 8px' : '0px 0px',
                  fontFamily: 'monospace', fontSize: 64, fontWeight: 800,
                }}>{k}</div>
              </React.Fragment>
            );
          })}
        </div>,
      );
      layers.push(<Toast key="tt" text="🖐 กำลังเปิดกล้อง… ยกมือขึ้นได้เลย" t={t - 46} y={400} color={accent} size={34} />);
      hx = 0.5 + 0.2 * Math.sin(t / 9);
      break;
    }
    case 'camWindow': {
      layers.push(browser(0));
      cx = 520 + 220 * Math.sin(t / 22);
      cy = 280 + 110 * Math.sin(t / 15);
      hx = 0.5 + 0.35 * Math.sin(t / 22);
      hy = 0.5 + 0.35 * Math.sin(t / 15);
      layers.push(<Toast key="tt" text="หน้าต่างกล้องอยู่บนสุดเสมอ ↘" t={t - 8} x={W - 330} y={H - 300} color={accent} size={28} />);
      layers.push(<Toast key="tt2" text="🛑 Ctrl+Alt+H อีกที = หยุดทันที" t={t - Math.round(dur * 0.55)} y={110} color={CORAL} size={34} />);
      if (t > dur * 0.55) camStatus = '❚❚ หยุดชั่วคราว';
      break;
    }
    case 'move': {
      layers.push(browser(0));
      cx = 560 + 300 * Math.sin(t / 26);
      cy = 290 + 150 * Math.sin(t / 17);
      hx = 0.5 + 0.38 * Math.sin(t / 26);
      hy = 0.5 + 0.38 * Math.sin(t / 17);
      break;
    }
    case 'click': {
      const icon = DESK_ICONS[0];
      const ix = icon.x + 50;
      const iy = icon.y + 40;
      cx = interpolate(t, [0, 18], [600, ix], clamp);
      cy = interpolate(t, [0, 18], [300, iy], clamp);
      hx = interpolate(t, [0, 18], [0.7, 0.25], clamp);
      hy = 0.35;
      const clicks = [26, 58, 66];
      pressed = clicks.some((c) => t >= c && t < c + 5);
      emoji = pressed ? '👌' : '🖐';
      clicks.forEach((c, i) => layers.push(<Ripple key={`r${i}`} x={ix} y={iy} t={t - c} color={accent} />));
      layers.push(<Toast key="t1" text="คลิก ✓" t={t - 28} x={560} y={120} color={accent} size={30} />);
      const open = spring({ fps: 30, frame: Math.max(0, t - 72), config: { damping: 15, stiffness: 140 } });
      if (t > 72) {
        layers.push(
          <Win key="folder" x={260} y={80} w={620} h={360} title="📁 เอกสาร" style={{ scale: `${0.6 + 0.4 * open}`, opacity: open, transformOrigin: '0 0' }}>
            <div style={{ display: 'flex', gap: 30, padding: 30, flexWrap: 'wrap' }}>
              {['📄', '📄', '📊', '🖼️', '📄', '🎬'].map((e, i) => <div key={i} style={{ fontSize: 60 }}>{e}</div>)}
            </div>
          </Win>,
        );
        layers.push(<Toast key="t2" text="ดับเบิลคลิก = เปิด ✓" t={t - 74} x={760} y={480} color={accent} size={30} />);
      }
      break;
    }
    case 'drag': {
      const sx = 330;
      const sy = 380;
      const ex = 880;
      const ey = 200;
      const k = interpolate(t, [24, 24 + dur * 0.45], [0, 1], clamp);
      const held = t >= 20 && t < 30 + dur * 0.45;
      cx = t < 20 ? interpolate(t, [0, 18], [600, sx], clamp) : lerp(sx, ex, k);
      cy = t < 20 ? interpolate(t, [0, 18], [300, sy], clamp) : lerp(sy, ey, k);
      pressed = held;
      emoji = held ? '👌' : '🖐';
      hx = lerp(0.2, 0.8, k);
      hy = lerp(0.7, 0.3, k);
      layers.push(
        <div key="file" style={{ position: 'absolute', left: (t < 20 ? sx : cx) - 50, top: (t < 20 ? sy : cy) - 50, textAlign: 'center', width: 110, zIndex: 20, opacity: held ? 0.85 : 1 }}>
          <div style={{ fontSize: 64 }}>📄</div>
          <div style={T(18, INK)}>รายงาน.pdf</div>
        </div>,
      );
      layers.push(
        <div key="bin" style={{ position: 'absolute', left: ex - 70, top: ey - 70, width: 140, height: 140, borderRadius: 18, border: `3px dashed ${accent}`, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 50 }}>
          📥
        </div>,
      );
      if (k >= 1) layers.push(<Toast key="ok" text="ลากวางสำเร็จ ✓" t={t - (32 + dur * 0.45)} y={460} color={accent} size={32} />);
      break;
    }
    case 'rclick': {
      layers.push(browser(0));
      cx = interpolate(t, [0, 16], [400, 600], clamp);
      cy = interpolate(t, [0, 16], [220, 300], clamp);
      emoji = t >= 20 && t < 28 ? '🤏' : '🖐';
      pressed = t >= 20 && t < 26;
      layers.push(<Ripple key="r" x={600} y={300} t={t - 20} color={AMBER} />);
      if (t > 24) {
        const op = interpolate(t, [24, 30], [0, 1], clamp);
        layers.push(
          <div key="ctx" style={{ position: 'absolute', left: 610, top: 305, width: 300, padding: '8px 0', borderRadius: 10, background: '#1F2937', border: '1.5px solid rgba(148,163,184,0.4)', opacity: op, zIndex: 33, boxShadow: '0 14px 30px rgba(0,0,0,0.55)' }}>
            {['↩️ ย้อนกลับ', '🔄 โหลดใหม่', '📋 คัดลอก', '💾 บันทึกเป็น…', '🔍 ตรวจสอบ'].map((s) => (
              <div key={s} style={{ padding: '4px 18px', ...T(22, INK_SOFT, 400) }}>{s}</div>
            ))}
          </div>,
        );
      }
      break;
    }
    case 'scrollV':
    case 'scrollH': {
      emoji = '✌';
      const v = demo === 'scrollV';
      const sw = Math.sin(t / 14);
      const amt = Math.max(0, t * 5 * (0.6 + 0.4 * Math.abs(sw)));
      layers.push(browser(v ? Math.min(900, amt) : 0, v ? 0 : -Math.min(500, amt), v ? '🌐 บทความยาวๆ' : '📊 ตารางกว้างๆ'));
      cx = 520;
      cy = 280;
      hx = v ? 0.5 : 0.5 + 0.3 * sw;
      hy = v ? 0.5 + 0.3 * sw : 0.5;
      layers.push(<Toast key="arr" text={v ? '↕ เลื่อนหน้า' : '↔ เลื่อนแนวนอน'} t={t - 6} x={1000} y={110} color={accent} size={30} />);
      break;
    }
    case 'clutch':
    case 'reposition': {
      layers.push(browser(0));
      const edgeX = 1030;
      const edgeY = 280;
      if (demo === 'clutch') {
        const k = interpolate(t, [0, 26], [0, 1], clamp);
        cx = lerp(560, edgeX, k);
        cy = edgeY;
        hx = lerp(0.5, 0.95, k);
        hy = 0.5;
        if (t > 30) {
          emoji = '✊';
          locked = true;
          hx = interpolate(t, [40, 80], [0.95, 0.45], clamp);
        }
        layers.push(<Toast key="tt" text="มือสุดกรอบ → กำมือ 🔒" t={t - 30} y={120} color={accent} size={32} />);
      } else {
        const k = interpolate(t, [8, 50], [0, 1], clamp);
        cx = lerp(edgeX, 1080, k);
        cy = lerp(edgeY, 120, k);
        hx = lerp(0.45, 0.8, k);
        hy = lerp(0.5, 0.2, k);
        emoji = t < 8 ? '✊' : '🖐';
        layers.push(<Toast key="tt" text="แบมือ = ขยับต่อจากเดิม ✓" t={t - 10} y={120} color={accent} size={32} />);
      }
      break;
    }
    case 'swipe': {
      handLabel = 'มือซ้าย · คำสั่ง';
      layers.push(browser(0));
      const seg = Math.max(1, dur / 4);
      const i = Math.min(3, Math.floor(t / seg));
      const lt = t - i * seg;
      const dirs = [
        { a: '←', name: 'ย้อนกลับ (Back)', dx: -1, dy: 0 },
        { a: '→', name: 'ไปหน้า (Forward)', dx: 1, dy: 0 },
        { a: '↑', name: 'Task View', dx: 0, dy: -1 },
        { a: '↓', name: 'Show Desktop', dx: 0, dy: 1 },
      ];
      const d = dirs[i];
      const sp = interpolate(lt, [0, 14], [0, 1], clamp);
      hx = 0.5 + d.dx * (sp - 0.5) * 0.7;
      hy = 0.5 + d.dy * (sp - 0.5) * 0.7;
      emoji = '👋';
      layers.push(<Toast key={`sw${i}`} text={`ปัด ${d.a}  ${d.name}`} t={lt - 10} y={290} x={530} color={accent} size={46} />);
      cx = 900;
      cy = 520;
      break;
    }
    case 'thumbPeace': {
      handLabel = 'มือซ้าย · คำสั่ง';
      layers.push(browser(0, 0, '🎵 เพลง'));
      const half = dur / 2;
      cx = 900;
      cy = 120;
      if (t < half) {
        emoji = '👍';
        const fill = interpolate(t, [6, 30], [0, 1], clamp);
        layers.push(<Toast key="hold" text={`👍 ค้างไว้… ${Math.round(fill * 100)}%`} t={t - 4} y={200} x={530} color={accent} size={34} />);
        if (fill >= 1) layers.push(<Toast key="pp" text="⏯ เล่น / หยุดเพลง" t={t - 30} y={320} x={530} color={accent} size={44} />);
      } else {
        emoji = '✌';
        const lt = t - half;
        const up = spring({ fps: 30, frame: Math.max(0, lt - 18), config: { damping: 16 } });
        layers.push(<Toast key="hold2" text="✌ ค้างไว้…" t={lt - 2} y={120} x={530} color={accent} size={34} />);
        layers.push(
          <div key="osk" style={{
            position: 'absolute', left: 120, right: 120, bottom: TASKBAR_H + 8, height: 230, borderRadius: 14, background: '#1E293B',
            border: `2px solid ${accent}`, translate: `0px ${(1 - up) * 260}px`, padding: 14, display: 'grid',
            gridTemplateColumns: 'repeat(12, 1fr)', gap: 8, zIndex: 31,
          }}>
            {'ๅ/-ภถุึคตจขชๆไำพะัีรนยบลฟหกดเ้่าสวง'.split('').slice(0, 36).map((ch, k) => (
              <div key={k} style={{ borderRadius: 8, background: '#334155', display: 'flex', alignItems: 'center', justifyContent: 'center', ...T(24) }}>{ch}</div>
            ))}
          </div>,
        );
      }
      break;
    }
    case 'knob': {
      handLabel = 'มือซ้าย · ปุ่มหมุน';
      layers.push(browser(0, 0, '🎵 เพลง'));
      emoji = '🤏';
      const lvl = 0.5 + 0.4 * Math.sin(t / 18);
      hy = 0.85 - lvl * 0.7;
      cx = 900;
      cy = 120;
      layers.push(
        <div key="vol" style={{ position: 'absolute', left: 330, top: 210, width: 420, padding: '22px 28px', borderRadius: 18, background: 'rgba(6,12,22,0.94)', border: `3px solid ${accent}`, zIndex: 34 }}>
          <div style={T(34)}>🔊 เสียง {Math.round(lvl * 100)}%</div>
          <div style={{ marginTop: 14, height: 16, borderRadius: 8, background: '#334155', overflow: 'hidden' }}>
            <div style={{ width: `${lvl * 100}%`, height: '100%', background: accent }} />
          </div>
        </div>,
      );
      break;
    }
    case 'twoHands': {
      handLabel = 'สองมือ · เปิด/หยุด';
      layers.push(browser(0));
      emoji = '🙌';
      const fill = interpolate(t, [10, 55], [0, 1], clamp);
      const on = fill >= 1;
      cx = 900;
      cy = 120;
      camStatus = on ? '❚❚ หยุดชั่วคราว' : '● ควบคุมอยู่';
      layers.push(
        <div key="ring" style={{ position: 'absolute', left: 530 - 110, top: 260 - 110, width: 220, height: 220, zIndex: 34 }}>
          <svg width={220} height={220}>
            <circle cx={110} cy={110} r={92} stroke="#334155" strokeWidth={16} fill="rgba(6,12,22,0.9)" />
            <circle cx={110} cy={110} r={92} stroke={accent} strokeWidth={16} fill="none" strokeDasharray={`${fill * 578} 578`} transform="rotate(-90 110 110)" strokeLinecap="round" />
          </svg>
          <div style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 80 }}>🙌</div>
        </div>,
      );
      layers.push(<Toast key="tt" text={on ? '❚❚ หยุดควบคุมแล้ว (ทำซ้ำ = เปิด)' : 'แบสองมือนิ่งไว้ 1.5 วิ…'} t={on ? t - 55 : t - 4} y={450} x={530} color={accent} size={32} />);
      break;
    }
    case 'oskVoice': {
      showCam = true;
      layers.push(browser(0, 0, '📝 Notepad'));
      const up = spring({ fps: 30, frame: Math.max(0, t - 6), config: { damping: 16 } });
      cx = 600;
      cy = 400;
      layers.push(<Toast key="k" text="⊞ Win + H  =  🎙️ พิมพ์ด้วยเสียง" t={t - Math.round(dur * 0.45)} y={110} x={530} color={accent} size={36} />);
      layers.push(
        <div key="osk" style={{
          position: 'absolute', left: 100, width: 640, bottom: TASKBAR_H + 8, height: 200, borderRadius: 14, background: '#1E293B',
          border: `2px solid ${accent}`, translate: `0px ${(1 - up) * 240}px`, padding: 12, display: 'grid', gridTemplateColumns: 'repeat(10, 1fr)', gap: 7, zIndex: 31,
        }}>
          {'QWERTYUIOPASDFGHJKL;ZXCVBNM,./'.split('').map((ch, k) => (
            <div key={k} style={{ borderRadius: 7, background: '#334155', display: 'flex', alignItems: 'center', justifyContent: 'center', fontFamily: 'monospace', fontSize: 24, color: INK }}>{ch}</div>
          ))}
        </div>,
      );
      break;
    }
    case 'privacy': {
      showCam = true;
      layers.push(browser(0));
      cx = 900;
      cy = 500;
      layers.push(
        <div key="shield" style={{ position: 'absolute', left: 280, top: 120, width: 520, padding: '26px 30px', borderRadius: 20, background: 'rgba(6,12,22,0.95)', border: `3px solid ${accent}`, zIndex: 34, opacity: interpolate(t, [0, 10], [0, 1], clamp) }}>
          <div style={T(36)}>📷 → 🧠 MediaPipe → 🖱️</div>
          <div style={{ ...T(26, INK_SOFT, 400), marginTop: 8 }}>ทุกขั้นอยู่บน PC เครื่องนี้</div>
          <div style={{ ...T(26, CORAL), marginTop: 8 }}>✕ ไม่ส่งภาพขึ้นอินเทอร์เน็ต</div>
          <div style={{ ...T(26, CORAL) }}>✕ หน้าต่าง Admin / UAC / ล็อกจอ</div>
        </div>,
      );
      break;
    }
    case 'lighting': {
      showCam = true;
      layers.push(browser(0));
      const good = t > dur * 0.4;
      emoji = '🖐';
      cx = 560 + 200 * Math.sin(t / 20);
      cy = 300;
      hx = 0.5 + 0.3 * Math.sin(t / 20);
      layers.push(<Toast key="bad" text="✕ ย้อนแสง = มือหลุด" t={good ? -1 : t - 4} y={150} x={530} color={CORAL} size={36} />);
      layers.push(<Toast key="good" text="✓ แสงหน้ามือ · กล้องระดับอก · ห่าง ~50 ซม." t={good ? t - dur * 0.4 : -1} y={150} x={530} color={accent} size={32} />);
      break;
    }
    case 'finale': {
      showCam = true;
      layers.push(browser(0));
      cx = 560 + 260 * Math.sin(t / 20);
      cy = 300 + 120 * Math.sin(t / 13);
      hx = 0.5 + 0.35 * Math.sin(t / 20);
      hy = 0.5 + 0.35 * Math.sin(t / 13);
      layers.push(<Toast key="f" text="🖐 Ctrl+Alt+H แล้วยกมือ — ลองเลย!" t={t - 6} y={290} x={530} color={accent} size={44} />);
      break;
    }
  }

  return (
    <div style={{ position: 'absolute', inset: 0, background: 'linear-gradient(135deg, #0f2747 0%, #1b1f4b 55%, #0b1a2c 100%)', overflow: 'hidden' }}>
      <div style={{ position: 'absolute', inset: 0, background: 'radial-gradient(ellipse at 70% 30%, rgba(56,189,248,0.18), transparent 60%)' }} />
      {DESK_ICONS.map((d) => (
        <div key={d.name} style={{ position: 'absolute', left: d.x, top: d.y, width: 100, textAlign: 'center' }}>
          <div style={{ fontSize: 50 }}>{d.icon}</div>
          <div style={T(16, INK, 400)}>{d.name}</div>
        </div>
      ))}
      {layers}
      {showCam && <CamInset emoji={emoji} label={handLabel} hx={hx} hy={hy} accent={accent} status={camStatus} />}
      <Taskbar trayGlow={trayGlow} accent={accent} />
      <Cursor x={cx} y={cy} pressed={pressed} locked={locked} />
      {/* progress hint so every demo shows motion even when static */}
      <div style={{ position: 'absolute', left: 0, bottom: TASKBAR_H, height: 3, width: `${u * 100}%`, background: `${accent}66`, zIndex: 31 }} />
    </div>
  );
};

// ---------- Stage (one view per cue, crossfading / zooming between them) ----------

const shotTransform = (img: ImgKey, focus: [number, number, number, number]) => {
  const { w, h } = IMG[img];
  const [fx, fy, fw, fh] = focus;
  const scale = Math.min(STAGE_W / fw, STAGE_H / fh);
  let left = STAGE_W / 2 - (fx + fw / 2) * scale;
  let top = STAGE_H / 2 - (fy + fh / 2) * scale;
  // keep the image covering the stage where possible
  left = Math.min(0, Math.max(STAGE_W - w * scale, left));
  top = Math.min(0, Math.max(STAGE_H - h * scale, top));
  if (w * scale < STAGE_W) left = (STAGE_W - w * scale) / 2;
  if (h * scale < STAGE_H) top = (STAGE_H - h * scale) / 2;
  return { scale, left, top };
};

const STATUS_W = 470;
const STATUS_SCALE = STATUS_W / IMG.status.w;

const ViewLayer: React.FC<{
  view: View; prev?: View; t: number; dur: number; accent: string;
}> = ({ view, prev, t, dur, accent }) => {
  const { fps } = useVideoConfig();
  const k = spring({ fps, frame: Math.max(0, t), config: { damping: 20, stiffness: 90 } });

  if (view.kind === 'shot') {
    const to = shotTransform(view.img, view.focus);
    const from = prev && prev.kind === 'shot' && prev.img === view.img ? shotTransform(prev.img, prev.focus) : to;
    const s = lerp(from.scale, to.scale, k) * (1 + 0.02 * Math.min(1, t / Math.max(1, dur)));
    const l = lerp(from.left, to.left, k);
    const tp = lerp(from.top, to.top, k);
    return (
      <div style={{ position: 'absolute', inset: 0, background: '#070E1A', overflow: 'hidden' }}>
        <Img
          src={staticFile(IMG[view.img].src)}
          style={{ position: 'absolute', left: l, top: tp, width: IMG[view.img].w * s, height: IMG[view.img].h * s, maxWidth: 'none' }}
        />
      </div>
    );
  }
  if (view.kind === 'status') {
    const fromY = prev && prev.kind === 'status' ? prev.scrollY : view.scrollY;
    const y = lerp(fromY, view.scrollY, k);
    const winH = STAGE_H - TASKBAR_H - 24;
    return (
      <div style={{ position: 'absolute', inset: 0, background: 'linear-gradient(135deg, #0f2747 0%, #1b1f4b 55%, #0b1a2c 100%)', overflow: 'hidden' }}>
        {DESK_ICONS.map((d) => (
          <div key={d.name} style={{ position: 'absolute', left: d.x, top: d.y, width: 100, textAlign: 'center' }}>
            <div style={{ fontSize: 50 }}>{d.icon}</div>
            <div style={T(16, INK, 400)}>{d.name}</div>
          </div>
        ))}
        <div style={{ position: 'absolute', left: 170, top: 150, width: 390, ...T(34, INK) }}>
          🛰️ Status App
          <div style={T(24, INK_SOFT, 400)}>คลิกซ้ายที่ไอคอนมุมขวาล่าง เพื่อเปิดหน้าต่างนี้</div>
        </div>
        <div style={{
          position: 'absolute', right: 40, top: 12, width: STATUS_W, height: winH, borderRadius: 14, overflow: 'hidden',
          border: `2.5px solid ${accent}`, boxShadow: `0 20px 50px rgba(0,0,0,0.6), 0 0 30px ${accent}33`, background: '#070E1A',
        }}>
          <Img src={staticFile(IMG.status.src)} style={{ width: STATUS_W, height: IMG.status.h * STATUS_SCALE, maxWidth: 'none', translate: `0px ${-y * STATUS_SCALE}px` }} />
        </div>
        <Taskbar trayGlow={1} accent={accent} />
      </div>
    );
  }
  return <DeskDemo demo={view.demo} t={t} dur={dur} accent={accent} />;
};

const BulletCard: React.FC<{ item: Bullet; active: boolean; done: boolean; accent: string; appear: number }> = ({
  item, active, done, accent, appear,
}) => (
  <div
    style={{
      display: 'flex', alignItems: 'center', gap: 18, padding: '12px 20px', height: 140, borderRadius: 22,
      background: active ? `linear-gradient(120deg, ${accent}2e, ${PANEL})` : PANEL,
      border: `2px solid ${active ? accent : `${accent}33`}`,
      boxShadow: active ? `0 0 30px ${accent}44` : '0 10px 26px rgba(0,0,0,0.4)',
      opacity: appear * (active || done ? 1 : 0.55), translate: `${(1 - appear) * 40}px 0px`, scale: active ? '1.02' : '1',
    }}
  >
    <div style={{
      width: 74, height: 74, borderRadius: 18, background: `${accent}22`, border: `2px solid ${accent}66`,
      display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 38, flexShrink: 0,
    }}>{item.icon}</div>
    <div style={{ minWidth: 0, flex: 1 }}>
      <div style={{ ...T(31), paddingTop: 4 }}>{item.title}</div>
      <div style={{ ...T(23, INK_SOFT, 400) }}>{item.desc}</div>
    </div>
  </div>
);

const SceneView: React.FC<{ scene: HandGuideScene; index: number; total: number }> = ({ scene, index, total }) => {
  const f = useCurrentFrame();
  const { fps } = useVideoConfig();
  const spec = SPECS[scene.id] || SPECS.s1_intro;
  const dur = Math.max(60, scene.durationFrames);
  const tr = transitionStyle(f, dur, 'fade', fps);
  const head = spring({ fps, frame: f, config: { damping: 18, stiffness: 120 } });
  const overallPct = ((index + Math.min(1, f / dur)) / Math.max(1, total)) * 100;

  const raw = (scene.cues && scene.cues.length ? scene.cues : scene.subtitles) || [];
  const cues = raw.map((c, ci) => {
    const fs = Math.round((ci / Math.max(1, raw.length)) * dur);
    const fe = Math.round(((ci + 1) / Math.max(1, raw.length)) * dur);
    const sf = typeof c.startFrame === 'number' ? Math.max(0, c.startFrame - scene.startFrame) : fs;
    const ef = typeof c.endFrame === 'number' ? Math.max(sf + 1, c.endFrame - scene.startFrame) : fe;
    return { ...c, startFrame: sf, endFrame: ef };
  });
  const speechStart = Math.max(0, (scene.speechStartSec ?? scene.startSec ?? 0) - (scene.startSec ?? 0));

  // View i starts with cue i (first view from frame 0); the last one runs to the scene end.
  const n = spec.views.length;
  const starts = spec.views.map((_, i) => (i === 0 ? 0 : cues[i]?.startFrame ?? Math.round((i / n) * dur)));
  let vi = 0;
  for (let i = 0; i < n; i++) if (f >= starts[i]) vi = i;
  const vStart = starts[vi];
  const vEnd = vi + 1 < n ? starts[vi + 1] : dur;
  const view = spec.views[vi];
  const prev = vi > 0 ? spec.views[vi - 1] : undefined;
  const swapFade = prev && (prev.kind !== view.kind || (view.kind === 'desk' && prev.kind === 'desk' && prev.demo !== view.demo))
    ? interpolate(f - vStart, [0, 9], [0, 1], clamp)
    : 1;
  const stageIn = spring({ fps, frame: Math.max(0, f - 4), config: { damping: 16, stiffness: 110 } });

  return (
    <AbsoluteFill style={{ ...tr }}>
      <div style={{ position: 'absolute', inset: 0, background: `radial-gradient(ellipse 60% 50% at 30% 40%, ${spec.accent}1f 0%, transparent 70%), radial-gradient(ellipse 50% 50% at 85% 70%, rgba(56,189,248,0.10) 0%, transparent 70%), ${BG}` }} />

      {/* top bar */}
      <div style={{ position: 'absolute', top: 30, left: 60, right: 60, display: 'flex', alignItems: 'center', gap: 14 }}>
        <div style={{ padding: '6px 20px', borderRadius: 999, background: `${spec.accent}24`, border: `2px solid ${spec.accent}77`, ...T(24, spec.accent) }}>
          {spec.badge}
        </div>
        {spec.isNew && (
          <div style={{ padding: '6px 16px', borderRadius: 999, background: 'rgba(245,165,36,0.22)', border: `2px solid ${AMBER}`, ...T(20, '#FDE68A') }}>NEW</div>
        )}
        <div style={{ flex: 1 }} />
        <div style={{ ...T(22, MUTED, 400) }}>Homelab Agent v1.5.0 · Hand Control</div>
        <div style={{ width: 200, height: 10, borderRadius: 999, background: 'rgba(148,163,184,0.22)', overflow: 'hidden' }}>
          <div style={{ width: `${overallPct}%`, height: '100%', background: `linear-gradient(90deg, ${TEAL}, ${CYAN})` }} />
        </div>
      </div>

      {/* heading */}
      <div style={{ position: 'absolute', top: 84, left: 60, right: 60, display: 'flex', alignItems: 'baseline', gap: 26, opacity: head, translate: `0px ${(1 - head) * 16}px` }}>
        <div style={{ ...T(54), paddingTop: 6 }}>{spec.heading}</div>
        <div style={{ ...T(28, spec.accent) }}>{spec.sub}</div>
      </div>

      {/* stage */}
      <div style={{
        position: 'absolute', left: 60, top: 196, width: STAGE_W, height: STAGE_H, borderRadius: 26, overflow: 'hidden',
        border: `2.5px solid ${spec.accent}66`, boxShadow: `0 26px 60px rgba(0,0,0,0.6), 0 0 44px ${spec.accent}22`, background: '#070E1A',
        opacity: stageIn, scale: `${0.96 + 0.04 * stageIn}`,
      }}>
        <div style={{ position: 'absolute', inset: 0, opacity: swapFade }}>
          <ViewLayer view={view} prev={prev} t={f - vStart} dur={vEnd - vStart} accent={spec.accent} />
        </div>
        <div style={{
          position: 'absolute', left: 18, top: 16, padding: '6px 18px', borderRadius: 999, background: 'rgba(6,12,22,0.9)',
          border: `1.5px solid ${spec.accent}88`, ...T(24), zIndex: 50,
        }}>{view.tag}</div>
      </div>

      {/* bullets */}
      <div style={{ position: 'absolute', left: 1210, top: 196, width: 650, display: 'flex', flexDirection: 'column', gap: 23 }}>
        {spec.bullets.map((b, i) => (
          <BulletCard
            key={b.title}
            item={b}
            active={i === vi}
            done={i < vi}
            accent={spec.accent}
            appear={spring({ fps, frame: Math.max(0, f - 6 - i * 6), config: { damping: 16, stiffness: 130 } })}
          />
        ))}
      </div>

      <KaraokeSubtitle
        cues={cues as never}
        wordBoundaries={(scene.wordBoundaries || []) as never}
        sceneSpeechStartSec={speechStart}
        accentColor={spec.accent}
        bottomOffset={44}
        theme="dark"
        fontSize={42}
      />
    </AbsoluteFill>
  );
};

export const HandControlGuide: React.FC<HandControlGuideProps> = ({ scenes = [] }) => {
  const safe = scenes.length ? scenes : DEFAULT_HAND_GUIDE_PROPS.scenes;
  const cuts = safe.slice(1).map((s) => s.startFrame);
  return (
    <AbsoluteFill style={{ backgroundColor: BG }}>
      <ThaiFontLoader />
      <ParticleField count={30} color={TEAL} drift={16} size={3.2} opacity={0.25} bokehRatio={0.2} seed="hand-guide-bg" />
      {safe.map((scene, idx) => (
        <Sequence key={scene.id} from={scene.startFrame} durationInFrames={Math.max(60, scene.durationFrames)}>
          <SceneView scene={scene} index={idx} total={safe.length} />
        </Sequence>
      ))}
      <LightLeakFlash at={cuts} durationFrames={14} color={TEAL} secondaryColor={CYAN} intensity={0.42} />
      <FilmGrainVignette grain={0.02} vignette={0.3} vignetteColor="#030710" />
    </AbsoluteFill>
  );
};
