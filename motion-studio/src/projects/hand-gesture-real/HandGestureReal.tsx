import React from 'react';
import {
  AbsoluteFill,
  Img,
  OffthreadVideo,
  Sequence,
  interpolate,
  spring,
  staticFile,
  useCurrentFrame,
  useVideoConfig,
} from 'remotion';
import { ThaiFontLoader, THAI_FONT_FAMILY } from '../../components/ThaiFontLoader';
import { FilmGrainVignette, KaraokeSubtitle, LightLeakFlash, transitionStyle } from '../../components/fx';
import engineData from './engineData.json';

// ท่ามือ Hand Control แบบมือจริง (16:9). Left: photoreal hand clips (Google Flow) with the landmarks
// MediaPipe found in them. Right: what the real hand_engine.js did with those landmarks, replayed
// frame by frame (cursor, clicks, wheel, actions, arm) — nothing on the right is hand-animated.

interface Cue { text: string; highlight?: string; startFrame?: number; endFrame?: number }
export interface GestureScene {
  id: string;
  title: string;
  startSec?: number;
  startFrame: number;
  durationFrames: number;
  speechStartSec?: number;
  cues?: Cue[];
  subtitles?: Cue[];
  wordBoundaries?: Array<{ type?: string; offsetSec?: number; durationSec?: number; text: string }>;
}
export interface HandGestureRealProps extends Record<string, unknown> {
  fps?: number;
  totalFrames: number;
  scenes: GestureScene[];
}

const IDS = ['g0_intro', 'g1_arm', 'g2_move', 'g3_click', 'g4_drag', 'g5_rclick', 'g6_scroll', 'g7_clutch', 'g8_swipe', 'g9_hold', 'g10_knob', 'g11_settings', 'g12_outro'];
export const DEFAULT_HAND_REAL_PROPS: HandGestureRealProps = {
  fps: 30,
  totalFrames: IDS.length * 360,
  scenes: IDS.map((id, i) => ({ id, title: id, startFrame: i * 360, durationFrames: 360 })),
};

type EFrame = [number, number, number, number, number, Array<[string, string, number[]]>];
type EEvent = [number, string, (string | number)?, number?];
interface EScene { n: number; frames: EFrame[]; events: EEvent[] }
const DATA = engineData as unknown as { modes: string[]; scenes: Record<string, EScene> };

const BG = '#070B12';
const TEAL = '#00D4B8';
const CYAN = '#38BDF8';
const AMBER = '#F5A524';
const CORAL = '#FB7185';
const LIME = '#A3E635';
const VIOLET = '#A78BFA';
const INK = '#F8FAFC';
const SOFT = '#CBD5E1';
const MUTED = '#8FA3BC';
const clamp = { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' } as const;
const T = (size: number, color = INK, weight = 700): React.CSSProperties => ({
  fontFamily: THAI_FONT_FAMILY, fontSize: size, color, fontWeight: weight, lineHeight: 1.25, whiteSpace: 'nowrap',
});

type Kind = 'intro' | 'arm' | 'desk' | 'browser' | 'swipe' | 'media' | 'volume' | 'settings' | 'outro';
interface Spec {
  n?: number;
  accent: string;
  kind: Kind;
  how: string[]; // ทำมือ steps
  result: string; // ผลบนจอ
  setting: string; // ⚙ where to change it
  hand: 'ขวา' | 'ซ้าย' | 'สองมือ';
}
const SPECS: Record<string, Spec> = {
  g0_intro: { accent: TEAL, kind: 'intro', how: [], result: '', setting: '', hand: 'สองมือ' },
  g1_arm: { n: 1, accent: LIME, kind: 'arm', hand: 'สองมือ', how: ['ยกสองมือ แบฝ่ามือเข้ากล้อง', 'ค้างนิ่ง 1.5 วินาที'], result: 'สลับ เปิด ⇄ หยุด การควบคุม', setting: '⚙ แบสองมือค้าง = เปิด/หยุด (ปิดท่านี้ได้) · Ctrl+Alt+H' },
  g2_move: { n: 2, accent: TEAL, kind: 'desk', hand: 'ขวา', how: ['แบมือขวา ฝ่ามือเข้ากล้อง', 'ขยับมือ = เคอร์เซอร์ขยับตาม'], result: 'เลื่อนเมาส์ (ตามกลางฝ่ามือ)', setting: '⚙ โหมดชี้ · กรองสั่น · ความไว · ขนาดกรอบ' },
  g3_click: { n: 3, accent: CYAN, kind: 'desk', hand: 'ขวา', how: ['แตะปลายโป้ง + ปลายนิ้วชี้', 'ปล่อยทันที · จีบ 2 ครั้ง = ดับเบิลคลิก'], result: 'คลิกซ้าย / ดับเบิลคลิก', setting: '⚙ ความไวการจีบ · คลิกแบบค้างนิ่ง (Dwell)' },
  g4_drag: { n: 4, accent: CYAN, kind: 'desk', hand: 'ขวา', how: ['จีบโป้ง + นิ้วชี้ค้างไว้', 'เลื่อนมือ แล้วกางนิ้ว = วาง'], result: 'ลากวางไฟล์ / หน้าต่าง', setting: '⚙ ความไวการจีบ' },
  g5_rclick: { n: 5, accent: VIOLET, kind: 'desk', hand: 'ขวา', how: ['แตะปลายโป้ง + ปลายนิ้วกลาง', 'นิ้วชี้ชูตรงไว้'], result: 'คลิกขวา (เมนูเด้ง)', setting: '⚙ จีบนิ้วกลาง = คลิกขวา (เปิด/ปิด)' },
  g6_scroll: { n: 6, accent: AMBER, kind: 'browser', hand: 'ขวา', how: ['ชูนิ้วชี้ + นิ้วกลางชิดกัน', 'ยกขึ้น / ลดลง'], result: 'เลื่อนหน้าขึ้น-ลง', setting: '⚙ ความเร็วเลื่อน · กลับทิศ · ปิดท่านี้' },
  g7_clutch: { n: 7, accent: CORAL, kind: 'desk', hand: 'ขวา', how: ['กำมือ = ล็อกเคอร์เซอร์', 'ย้ายมือ แล้วแบมือ = คุมต่อ'], result: 'ล็อกเคอร์เซอร์ (เหมือนยกเมาส์)', setting: 'ฉากนี้ใช้ ⚙ โหมดชี้ = Relative (แบบทัชแพด) ที่กำมือย้ายมือได้เต็มที่ · โหมด Adaptive เคอร์เซอร์จะค่อยๆ กลับมาตามตำแหน่งมือ' },
  g8_swipe: { n: 8, accent: AMBER, kind: 'swipe', hand: 'ซ้าย', how: ['มือซ้ายแบ แล้วปัดเร็วๆ', 'ปัดแล้วค่อยๆ ดึงมือกลับ'], result: '👈 Back · 👉 Forward · 👆 Task View · 👇 Desktop', setting: '⚙ คำสั่งจากอีกมือ → ปัด 4 ทิศ (เลือกได้ 30+ คำสั่ง)' },
  g9_hold: { n: 9, accent: LIME, kind: 'media', hand: 'ซ้าย', how: ['👍 โป้งชี้ฟ้า ค้างไว้', '✌ ชูสองนิ้วตัววี ค้างไว้'], result: '👍 เล่น/หยุดเพลง · ✌ คีย์บอร์ดบนจอ', setting: '⚙ คำสั่งจากอีกมือ → 👍 ค้าง / ✌ ค้าง' },
  g10_knob: { n: 10, accent: VIOLET, kind: 'volume', hand: 'ซ้าย', how: ['มือซ้ายจีบค้างไว้', 'ยกขึ้น = ดังขึ้น · ลดลง = เบาลง'], result: 'ปรับเสียง (เหมือนหมุนวอลุ่ม)', setting: '⚙ จีบแล้วยกขึ้นลง = เสียง / ซูม / เลื่อนหน้า' },
  g11_settings: { accent: TEAL, kind: 'settings', how: [], result: '', setting: '', hand: 'ซ้าย' },
  g12_outro: { accent: TEAL, kind: 'outro', how: [], result: '', setting: '', hand: 'สองมือ' },
};

const POSE_TH: Record<string, string> = { open: 'แบมือ', two: 'สองนิ้ว', fist: 'กำมือ', thumbsUp: 'โป้งขึ้น', point: 'ชี้', other: 'กำลังเปลี่ยนท่า' };
const MODE_TH: Record<string, [string, string]> = {
  idle: ['รอมือ', MUTED], enter: ['เจอมือแล้ว…', MUTED], move: ['เลื่อนเมาส์', TEAL], click: ['กดคลิกซ้าย', CYAN],
  rightclick: ['กดคลิกขวา', VIOLET], drag: ['กำลังลาก', CYAN], clutch: ['ล็อกเคอร์เซอร์', CORAL], scroll: ['เลื่อนหน้า', AMBER],
  paused: ['หยุดควบคุมอยู่', MUTED], 'arm-hold': ['ค้างสองมือ…', LIME],
};
const ACTION_TH: Record<string, string> = {
  back: '⬅ Back', forward: '➡ Forward', taskview: '🗂 Task View', desktop: '🖥 Show Desktop', playpause: '⏯ เล่น/หยุดเพลง',
  osk: '⌨ คีย์บอร์ดบนจอ', vol_up: '🔊 เสียง +', vol_down: '🔉 เสียง −', zoom_in: '🔍 ซูมเข้า', zoom_out: '🔎 ซูมออก',
};

const BONES = [[0, 1], [1, 2], [2, 3], [3, 4], [0, 5], [5, 6], [6, 7], [7, 8], [5, 9], [9, 10], [10, 11], [11, 12], [9, 13], [13, 14], [14, 15], [15, 16], [13, 17], [17, 18], [18, 19], [19, 20], [0, 17]];

const CAM = { x: 56, y: 178, w: 1120, h: 630 };
const DESK = { x: 1206, y: 178, w: 658, h: 404 };
const LOG = { x: 1206, y: 596, w: 658, h: 212 };

const frameOf = (sc: EScene | undefined, f: number): EFrame | null => (sc && sc.frames.length ? sc.frames[Math.min(sc.frames.length - 1, Math.max(0, f))] : null);
const eventsUpTo = (sc: EScene | undefined, f: number) => (sc ? sc.events.filter((e) => e[0] <= f) : []);

// ---------- camera panel ----------
const CamPanel: React.FC<{ id: string; f: number; sc?: EScene; accent: string; hand: string }> = ({ id, f, sc, accent, hand }) => {
  const fr = frameOf(sc, f);
  const mode = fr ? DATA.modes[fr[2]] || 'idle' : 'idle';
  const hands = fr ? fr[5] : [];
  const [modeTxt, modeCol] = mode === 'idle' && hands.some((h) => h[0] === 'o') ? ['มือคำสั่งพร้อม', AMBER] : MODE_TH[mode] || [mode, MUTED];
  const armProg = fr ? fr[3] / 100 : 0;
  const armed = fr ? fr[4] === 1 : true;
  return (
    <div style={{ position: 'absolute', left: CAM.x, top: CAM.y, width: CAM.w, height: CAM.h, borderRadius: 24, overflow: 'hidden', border: `2.5px solid ${accent}77`, boxShadow: `0 24px 60px rgba(0,0,0,0.6), 0 0 40px ${accent}22`, background: '#000' }}>
      <OffthreadVideo src={staticFile(`hand-gesture-real/${id}.mp4`)} muted style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
      <svg width={CAM.w} height={CAM.h} style={{ position: 'absolute', inset: 0 }}>
        {hands.map(([role, , p], hi) => {
          const col = role === 'c' ? TEAL : AMBER;
          const P = (i: number) => [p[i * 2] * CAM.w, p[i * 2 + 1] * CAM.h];
          const pinchPair = role === 'c' && (mode === 'click' || mode === 'drag') ? [4, 8] : role === 'c' && mode === 'rightclick' ? [4, 12] : null;
          return (
            <g key={hi}>
              {BONES.map(([a, b], k) => { const [x1, y1] = P(a); const [x2, y2] = P(b); return <line key={k} x1={x1} y1={y1} x2={x2} y2={y2} stroke={col} strokeWidth={4} strokeOpacity={0.85} strokeLinecap="round" />; })}
              {Array.from({ length: 21 }, (_, i) => { const [x, y] = P(i); return <circle key={i} cx={x} cy={y} r={[4, 8, 12].includes(i) ? 7 : 5} fill={[4, 8, 12].includes(i) ? '#fff' : col} stroke={col} strokeWidth={2} />; })}
              {pinchPair && (() => { const [x1, y1] = P(pinchPair[0]); const [x2, y2] = P(pinchPair[1]); return <circle cx={(x1 + x2) / 2} cy={(y1 + y2) / 2} r={26} fill="none" stroke={mode === 'rightclick' ? VIOLET : CYAN} strokeWidth={5} />; })()}
            </g>
          );
        })}
      </svg>
      {/* chips */}
      <div style={{ position: 'absolute', left: 18, top: 16, display: 'flex', gap: 10 }}>
        <div style={{ padding: '6px 16px', borderRadius: 999, background: 'rgba(0,0,0,0.72)', border: '1.5px solid rgba(255,255,255,0.25)', ...T(22) }}>📷 ภาพจากกล้อง (มุมกระจก) · มือ{hand}</div>
        {hands.map(([role, pose], i) => (
          <div key={i} style={{ padding: '6px 14px', borderRadius: 999, background: 'rgba(0,0,0,0.72)', border: `1.5px solid ${role === 'c' ? TEAL : AMBER}`, ...T(22, role === 'c' ? TEAL : AMBER) }}>
            {role === 'c' ? 'มือเมาส์' : 'มือคำสั่ง'}: {POSE_TH[pose] || pose}
          </div>
        ))}
      </div>
      <div style={{ position: 'absolute', right: 18, top: 16, padding: '6px 18px', borderRadius: 999, background: `${modeCol}2b`, border: `2px solid ${modeCol}`, ...T(24, modeCol === MUTED ? SOFT : modeCol) }}>
        {armed ? '●' : '⏸'} {modeTxt}
      </div>
      {armProg > 0 && (
        <div style={{ position: 'absolute', left: '50%', bottom: 26, translate: '-50% 0', width: 420, height: 16, borderRadius: 999, background: 'rgba(0,0,0,0.6)', border: `1.5px solid ${LIME}` }}>
          <div style={{ width: `${armProg * 100}%`, height: '100%', borderRadius: 999, background: LIME }} />
        </div>
      )}
      <div style={{ position: 'absolute', right: 16, bottom: 12, ...T(16, 'rgba(255,255,255,0.55)', 400) }}>ภาพมือสร้างด้วย AI · จุดบนมือ = MediaPipe ของจริง</div>
    </div>
  );
};

// ---------- desktop result ----------
const Cursor: React.FC<{ x: number; y: number; locked?: boolean; pressed?: string | null }> = ({ x, y, locked, pressed }) => (
  <div style={{ position: 'absolute', left: x, top: y, zIndex: 40 }}>
    <svg width={30} height={40} viewBox="0 0 24 32" style={{ filter: 'drop-shadow(0 2px 3px rgba(0,0,0,0.6))' }}>
      <path d="M2 2 L2 25 L8 19.5 L12 29 L16 27.5 L12 18 L20 18 Z" fill={pressed ? (pressed === 'right' ? VIOLET : CYAN) : '#fff'} stroke="#111" strokeWidth={1.6} />
    </svg>
    {locked && <div style={{ position: 'absolute', left: 22, top: -8, padding: '2px 8px', borderRadius: 8, background: CORAL, ...T(16) }}>🔒 ล็อก</div>}
  </div>
);

const ICONS = [['📁', 'งาน'], ['📄', 'รายงาน.pdf'], ['🖼️', 'รูปทริป'], ['🎵', 'เพลง'], ['📊', 'ยอดขาย.xlsx'], ['🗑️', 'ถังขยะ']];

const DeskResult: React.FC<{ id: string; f: number; sc?: EScene; accent: string }> = ({ id, f, sc, accent }) => {
  const fr = frameOf(sc, f);
  const W = DESK.w, H = DESK.h - 34;
  const cx = fr ? fr[0] * (W - 20) : W / 2, cy = fr ? fr[1] * (H - 20) : H / 2;
  const mode = fr ? DATA.modes[fr[2]] : 'idle';
  const ev = eventsUpTo(sc, f);
  const downs = ev.filter((e) => e[1] === 'down');
  const ups = ev.filter((e) => e[1] === 'up');
  const lastDown = downs[downs.length - 1];
  const pressed = lastDown && !ups.some((u) => u[0] >= lastDown[0] && u[2] === lastDown[2]) ? String(lastDown[2]) : null;
  const posAt = (fi: number) => { const q = frameOf(sc, fi); return q ? [q[0] * (W - 20), q[1] * (H - 20)] : [cx, cy]; };
  // double click = two left ups within 18 frames
  const leftUps = ups.filter((u) => u[2] === 'left');
  let dbl: number | null = null;
  for (let i = 1; i < leftUps.length; i++) if (leftUps[i][0] - leftUps[i - 1][0] <= 15) dbl = leftUps[i][0];
  const rUps = ups.filter((u) => u[2] === 'right');
  const lastR = rUps[rUps.length - 1];
  const dragging = pressed === 'left' && mode === 'drag';
  const firstDown = sc?.events.find((e) => e[1] === 'down');
  const hero = firstDown ? posAt(firstDown[0]) : null;
  const dragEnd = id === 'g4_drag' && !dragging && lastDown && ups.length ? posAt(ups[ups.length - 1][0]) : null;
  return (
    <div style={{ position: 'absolute', inset: 0, background: 'linear-gradient(135deg, #0F3B5C 0%, #1B2B52 55%, #3B1E54 100%)' }}>
      {/* icons */}
      {ICONS.map(([ic, name], i) => {
        const x = 18 + (i % 2) * 92, y = 14 + Math.floor(i / 2) * 104;
        return (
          <div key={name} style={{ position: 'absolute', left: x, top: y, width: 84, textAlign: 'center' }}>
            <div style={{ fontSize: 44 }}>{ic}</div>
            <div style={{ ...T(15, INK, 500), whiteSpace: 'normal' }}>{name}</div>
          </div>
        );
      })}
      {/* hero file: the one the real click/drag lands on */}
      {hero && (id === 'g3_click' || id === 'g4_drag') && (() => {
        const p = dragging ? [cx, cy] : dragEnd || hero;
        const sel = ev.some((e) => e[1] === 'down');
        return (
          <div style={{ position: 'absolute', left: p[0] - 36, top: p[1] - 30, width: 84, textAlign: 'center', borderRadius: 10, background: sel ? 'rgba(56,189,248,0.28)' : 'transparent', border: sel ? `1.5px solid ${CYAN}` : 'none', opacity: dragging ? 0.85 : 1, zIndex: 20 }}>
            <div style={{ fontSize: 44 }}>📝</div>
            <div style={{ ...T(15, INK, 600) }}>โน้ต.txt</div>
          </div>
        );
      })()}
      {/* ripples for every real click */}
      {downs.map((d, i) => {
        const age = f - d[0];
        if (age > 20) return null;
        const [x, y] = posAt(d[0]);
        return <div key={i} style={{ position: 'absolute', left: x - 6 - age * 2.2, top: y - 6 - age * 2.2, width: 12 + age * 4.4, height: 12 + age * 4.4, borderRadius: '50%', border: `4px solid ${d[2] === 'right' ? VIOLET : CYAN}`, opacity: 1 - age / 20, zIndex: 30 }} />;
      })}
      {/* double click opens the file */}
      {dbl !== null && f >= dbl && (
        <div style={{ position: 'absolute', left: 230, top: 60, width: 390, height: 230, borderRadius: 12, background: '#F8FAFC', boxShadow: '0 20px 40px rgba(0,0,0,0.5)', scale: `${interpolate(f - dbl, [0, 8], [0.7, 1], clamp)}`, opacity: interpolate(f - dbl, [0, 6], [0, 1], clamp), zIndex: 25 }}>
          <div style={{ height: 34, background: '#E2E8F0', borderRadius: '12px 12px 0 0', padding: '4px 12px', ...T(17, '#0F172A') }}>📝 โน้ต.txt — Notepad</div>
          <div style={{ padding: 14, ...T(18, '#334155', 500) }}>ดับเบิลคลิกด้วยมือ เปิดไฟล์แล้ว ✓</div>
        </div>
      )}
      {/* right-click menu */}
      {lastR && f - lastR[0] < 75 && (() => {
        const [x, y] = posAt(lastR[0]);
        const mx = Math.min(x + 8, W - 220), my = Math.min(y + 8, H - 196);
        return (
          <div style={{ position: 'absolute', left: mx, top: my, width: 210, borderRadius: 10, background: '#1F2937', border: '1px solid #475569', boxShadow: '0 14px 30px rgba(0,0,0,0.5)', padding: 6, zIndex: 35, opacity: interpolate(f - lastR[0], [0, 4, 68, 75], [0, 1, 1, 0], clamp) }}>
            {['เปิด', 'คัดลอก', 'เปลี่ยนชื่อ', 'ลบ', 'Properties'].map((m) => <div key={m} style={{ padding: '5px 10px', ...T(17, INK, 500) }}>{m}</div>)}
          </div>
        );
      })()}
      {mode === 'clutch' && <div style={{ position: 'absolute', inset: 0, border: `4px solid ${CORAL}88`, zIndex: 10 }} />}
      {(fr ? fr[4] === 1 : true) && <Cursor x={cx} y={cy} pressed={pressed} locked={mode === 'clutch'} />}
      {/* taskbar */}
      <div style={{ position: 'absolute', left: 0, right: 0, bottom: -34, height: 34, background: 'rgba(15,23,42,0.92)', display: 'flex', alignItems: 'center', gap: 14, padding: '0 14px' }}>
        <span style={{ fontSize: 20 }}>⊞</span><span style={{ fontSize: 18 }}>📁</span><span style={{ fontSize: 18 }}>🌐</span>
        <div style={{ flex: 1 }} />
        <span style={{ ...T(15, SOFT, 500) }}>🖐 Hand Control</span>
      </div>
      <div style={{ position: 'absolute', right: 10, top: 8, ...T(15, `${accent}`, 600) }}>{id === 'g7_clutch' ? 'กำมือ → เคอร์เซอร์หยุด' : ''}</div>
    </div>
  );
};

const ARTICLE = Array.from({ length: 40 }, (_, i) => i);
const BrowserResult: React.FC<{ f: number; sc?: EScene; accent: string }> = ({ f, sc, accent }) => {
  const ev = eventsUpTo(sc, f).filter((e) => e[1] === 'wheel');
  const total = ev.reduce((s, e) => s + Number(e[2] || 0), 0);
  const off = Math.max(0, Math.min(1500, 700 - total * 0.9));
  const last = ev[ev.length - 1];
  const recent = last && f - last[0] < 10 ? Number(last[2]) : 0;
  return (
    <div style={{ position: 'absolute', inset: 0, background: '#F1F5F9', overflow: 'hidden' }}>
      <div style={{ height: 40, background: '#E2E8F0', display: 'flex', alignItems: 'center', padding: '0 14px', gap: 10, ...T(16, '#334155', 500), position: 'relative', zIndex: 2 }}>🌐 <div style={{ flex: 1, height: 24, borderRadius: 12, background: '#fff', padding: '2px 12px' }}>homelab.ts.net/news</div></div>
      <div style={{ position: 'absolute', top: 40 - off, left: 24, right: 40 }}>
        {ARTICLE.map((i) => (
          <div key={i} style={{ marginTop: 14 }}>
            {i % 6 === 0 ? <div style={{ ...T(22, '#0F172A') }}>หัวข้อที่ {i / 6 + 1} · ข่าวเทคโนโลยี</div> : null}
            {i % 6 === 3 ? <div style={{ height: 80, borderRadius: 10, background: `linear-gradient(90deg, ${accent}55, #94A3B855)` }} /> : <div style={{ height: 12, borderRadius: 6, background: '#CBD5E1', width: `${70 + ((i * 37) % 28)}%` }} />}
          </div>
        ))}
      </div>
      <div style={{ position: 'absolute', right: 8, top: 48, bottom: 8, width: 10, borderRadius: 6, background: '#E2E8F0' }}>
        <div style={{ position: 'absolute', top: `${(off / 1500) * 78}%`, width: 10, height: '22%', borderRadius: 6, background: '#64748B' }} />
      </div>
      {recent !== 0 && <div style={{ position: 'absolute', right: 30, top: '45%', padding: '8px 16px', borderRadius: 12, background: 'rgba(15,23,42,0.85)', ...T(26, AMBER) }}>{recent > 0 ? '▲ เลื่อนขึ้น' : '▼ เลื่อนลง'}</div>}
    </div>
  );
};

const lastAction = (sc: EScene | undefined, f: number) => {
  const a = eventsUpTo(sc, f).filter((e) => e[1] === 'action');
  return a[a.length - 1];
};

const SwipeResult: React.FC<{ f: number; sc?: EScene }> = ({ f, sc }) => {
  const acts = eventsUpTo(sc, f).filter((e) => e[1] === 'action');
  let page = 3;
  for (const a of acts) { if (a[2] === 'back') page = Math.max(1, page - 1); if (a[2] === 'forward') page = Math.min(5, page + 1); }
  const la = acts[acts.length - 1];
  const age = la ? f - la[0] : 999;
  const overlay = la && age < 40 && (la[2] === 'taskview' || la[2] === 'desktop') ? String(la[2]) : null;
  const slide = la && age < 10 && (la[2] === 'back' || la[2] === 'forward') ? (la[2] === 'back' ? 1 : -1) * (1 - age / 10) * 200 : 0;
  return (
    <div style={{ position: 'absolute', inset: 0, background: 'linear-gradient(135deg, #0F3B5C, #3B1E54)' }}>
      <div style={{ position: 'absolute', left: 30, top: 24, right: 30, bottom: 30, borderRadius: 12, background: '#F8FAFC', overflow: 'hidden', opacity: overlay === 'desktop' ? 0.08 : 1, scale: overlay === 'taskview' ? '0.62' : '1', translate: overlay === 'taskview' ? '-120px -30px' : '0 0' }}>
        <div style={{ height: 38, background: '#E2E8F0', display: 'flex', alignItems: 'center', gap: 10, padding: '0 12px', ...T(17, '#334155', 500) }}>⬅ ➡ 🌐 homelab.ts.net/page/{page}</div>
        <div style={{ padding: 22, translate: `${slide}px 0` }}>
          <div style={{ ...T(40, '#0F172A') }}>หน้า {page} / 5</div>
          <div style={{ display: 'flex', gap: 8, marginTop: 16 }}>{[1, 2, 3, 4, 5].map((p) => <div key={p} style={{ width: 50, height: 10, borderRadius: 5, background: p === page ? AMBER : '#CBD5E1' }} />)}</div>
          {[0, 1, 2, 3].map((i) => <div key={i} style={{ height: 12, borderRadius: 6, background: '#CBD5E1', marginTop: 16, width: `${90 - i * 12}%` }} />)}
        </div>
      </div>
      {overlay === 'taskview' && [0, 1].map((i) => <div key={i} style={{ position: 'absolute', left: 380, top: 40 + i * 160, width: 230, height: 140, borderRadius: 10, background: i ? '#334155' : '#1E293B', border: '2px solid #64748B', ...T(18, SOFT, 500), padding: 10 }}>{i ? '📁 Explorer' : '🎵 Music'}</div>)}
      {overlay === 'desktop' && <div style={{ position: 'absolute', left: 30, top: 30, ...T(26) }}>🖥 เดสก์ท็อป (หน้าต่างถูกย่อหมด)</div>}
    </div>
  );
};

const MediaResult: React.FC<{ f: number; sc?: EScene }> = ({ f, sc }) => {
  const acts = eventsUpTo(sc, f).filter((e) => e[1] === 'action');
  const plays = acts.filter((a) => a[2] === 'playpause').length;
  const playing = plays % 2 === 1;
  const osk = acts.find((a) => a[2] === 'osk');
  const oskIn = osk ? interpolate(f - osk[0], [0, 10], [0, 1], clamp) : 0;
  return (
    <div style={{ position: 'absolute', inset: 0, background: 'linear-gradient(135deg, #12263F, #2A1A45)' }}>
      <div style={{ position: 'absolute', left: 40, top: 30, width: 560, height: 130, borderRadius: 16, background: 'rgba(15,23,42,0.9)', border: `2px solid ${playing ? LIME : '#475569'}`, display: 'flex', alignItems: 'center', gap: 20, padding: 18 }}>
        <div style={{ width: 90, height: 90, borderRadius: 12, background: `linear-gradient(135deg, ${LIME}, ${CYAN})`, fontSize: 48, textAlign: 'center', lineHeight: '90px' }}>🎵</div>
        <div>
          <div style={{ ...T(24) }}>เพลงโปรด · Playlist</div>
          <div style={{ ...T(22, playing ? LIME : MUTED) }}>{playing ? '▶ กำลังเล่น' : '⏸ หยุดอยู่'}</div>
          <div style={{ width: 360, height: 8, borderRadius: 4, background: '#334155', marginTop: 8 }}><div style={{ width: `${playing ? 30 + (f % 300) / 10 : 30}%`, height: 8, borderRadius: 4, background: LIME }} /></div>
        </div>
      </div>
      <div style={{ position: 'absolute', left: 20, right: 20, bottom: 10, height: 190, borderRadius: 12, background: '#1E293B', border: '1px solid #475569', padding: 10, opacity: oskIn, translate: `0 ${(1 - oskIn) * 200}px` }}>
        <div style={{ ...T(16, SOFT, 500), marginBottom: 6 }}>⌨ On-Screen Keyboard</div>
        {['ๅ/-ภถุึคตจขช', 'ๆไำพะัีรนยบล', 'ฟหกดเ้่าสวง', 'ผปแอิืทมใฝ'].map((row, r) => (
          <div key={r} style={{ display: 'flex', gap: 5, marginLeft: r * 14, marginBottom: 5 }}>
            {Array.from(row).map((k, i) => <div key={i} style={{ width: 40, height: 30, borderRadius: 6, background: '#334155', textAlign: 'center', ...T(18, INK, 500) }}>{k}</div>)}
          </div>
        ))}
      </div>
    </div>
  );
};

const VolumeResult: React.FC<{ f: number; sc?: EScene }> = ({ f, sc }) => {
  const acts = eventsUpTo(sc, f).filter((e) => e[1] === 'action');
  let vol = 40;
  for (const a of acts) { if (a[2] === 'vol_up') vol = Math.min(100, vol + 2); if (a[2] === 'vol_down') vol = Math.max(0, vol - 2); }
  const la = acts[acts.length - 1];
  const live = la && f - la[0] < 45;
  return (
    <div style={{ position: 'absolute', inset: 0, background: 'linear-gradient(135deg, #12263F, #2A1A45)' }}>
      <div style={{ position: 'absolute', left: 110, top: 120, width: 440, height: 130, borderRadius: 18, background: 'rgba(15,23,42,0.92)', border: `2px solid ${live ? VIOLET : '#475569'}`, padding: 22 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
          <div style={{ fontSize: 44 }}>{vol > 50 ? '🔊' : vol > 0 ? '🔉' : '🔇'}</div>
          <div style={{ flex: 1, height: 14, borderRadius: 7, background: '#334155' }}><div style={{ width: `${vol}%`, height: 14, borderRadius: 7, background: VIOLET }} /></div>
          <div style={{ ...T(36), width: 70, textAlign: 'right' }}>{vol}</div>
        </div>
        <div style={{ ...T(20, MUTED, 500), marginTop: 12 }}>ระดับเสียง Windows · เริ่มที่ 40</div>
      </div>
    </div>
  );
};

const ArmResult: React.FC<{ f: number; sc?: EScene }> = ({ f, sc }) => {
  const fr = frameOf(sc, f);
  const armed = fr ? fr[4] === 1 : false;
  const prog = fr ? fr[3] / 100 : 0;
  return (
    <div style={{ position: 'absolute', inset: 0, background: 'linear-gradient(135deg, #0F3B5C, #1B2B52)' }}>
      <div style={{ position: 'absolute', left: '50%', top: 80, translate: '-50% 0', width: 190, height: 190, borderRadius: '50%', background: `conic-gradient(${LIME} ${(armed ? 1 : prog) * 360}deg, rgba(148,163,184,0.25) 0deg)`, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <div style={{ width: 160, height: 160, borderRadius: '50%', background: '#0B1220', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 74 }}>{armed ? '🖐' : '⏸'}</div>
      </div>
      <div style={{ position: 'absolute', left: 0, right: 0, top: 290, textAlign: 'center', ...T(34, armed ? LIME : SOFT) }}>{armed ? '▶ กำลังควบคุมเมาส์' : prog > 0 ? `ค้างไว้… ${Math.round(prog * 15) / 10} / 1.5 วิ` : '⏸ หยุดควบคุมอยู่'}</div>
    </div>
  );
};

const EventLog: React.FC<{ f: number; sc?: EScene; accent: string }> = ({ f, sc, accent }) => {
  const ev = eventsUpTo(sc, f).slice(-4);
  const fmt = (e: EEvent) => {
    if (e[1] === 'down') return [`▼ กดปุ่ม${e[2] === 'right' ? 'ขวา' : 'ซ้าย'}`, e[2] === 'right' ? VIOLET : CYAN];
    if (e[1] === 'up') return [`▲ ปล่อยปุ่ม${e[2] === 'right' ? 'ขวา' : 'ซ้าย'}`, e[2] === 'right' ? VIOLET : CYAN];
    if (e[1] === 'wheel') return [`🖱 ล้อเมาส์ ${Number(e[2]) > 0 ? '+' : ''}${e[2]}`, AMBER];
    if (e[1] === 'action') return [`⚡ ${ACTION_TH[String(e[2])] || e[2]}`, LIME];
    if (e[1] === 'arm') return [e[2] ? '🙌 เริ่มควบคุม' : '🙌 หยุดควบคุม', LIME];
    return [String(e[1]), SOFT];
  };
  return (
    <div style={{ position: 'absolute', left: LOG.x, top: LOG.y, width: LOG.w, height: LOG.h, borderRadius: 18, background: 'rgba(10,16,28,0.92)', border: `1.5px solid ${accent}55`, padding: '12px 18px' }}>
      <div style={{ ...T(20, MUTED, 600) }}>คำสั่งที่เอนจินส่งให้ Windows (ผลจริงจากมือในคลิป)</div>
      {ev.length === 0 && <div style={{ ...T(22, '#64748B', 500), marginTop: 10 }}>{sc && sc.events.length === 0 ? 'ท่านี้ไม่ต้องกดอะไร: ส่งแค่ตำแหน่งเมาส์' : 'รอท่ามือ…'}</div>}
      {ev.map((e, i) => {
        const [txt, col] = fmt(e);
        const fresh = f - e[0] < 12;
        return (
          <div key={`${e[0]}-${i}`} style={{ display: 'flex', gap: 14, marginTop: 7, alignItems: 'baseline', opacity: fresh ? 1 : 0.75 }}>
            <div style={{ ...T(18, '#64748B', 500), width: 62, fontVariantNumeric: 'tabular-nums' }}>{(e[0] / 30).toFixed(1)}s</div>
            <div style={{ ...T(fresh ? 26 : 23, col as string) }}>{txt}</div>
          </div>
        );
      })}
    </div>
  );
};

// ---------- special scenes ----------
const POSES: Array<[string, string, string]> = [
  ['both_open', '🙌 แบสองมือค้าง 1.5 วิ', 'เปิด / หยุดควบคุม'],
  ['r_open', '🖐 แบมือขวา', 'เลื่อนเมาส์'],
  ['r_pinch_idx', '👌 โป้ง + ชี้ แตะแล้วปล่อย', 'คลิก (2 ครั้ง = ดับเบิล)'],
  ['r_pinch_idx', '👌 จีบค้าง + เลื่อน', 'ลากวาง'],
  ['r_pinch_mid', '🤏 โป้ง + นิ้วกลาง', 'คลิกขวา'],
  ['r_two', '☝☝ สองนิ้วชิด ยกขึ้นลง', 'เลื่อนหน้า'],
  ['r_fist', '✊ กำมือ', 'ล็อกเคอร์เซอร์'],
  ['l_open', '🖐 มือซ้ายปัด 4 ทิศ', 'Back / Forward / Task View / Desktop'],
  ['l_thumbs', '👍 มือซ้ายโป้งค้าง', 'เล่น / หยุดเพลง'],
  ['l_peace', '✌ มือซ้ายตัววีค้าง', 'คีย์บอร์ดบนจอ'],
  ['l_pinch', '🤌 มือซ้ายจีบ ยกขึ้นลง', 'ปรับเสียง'],
  ['hotkey', '⌨ Ctrl + Alt + H', 'เปิด / ปิด · เบรกฉุกเฉิน'],
];

const PoseCard: React.FC<{ p: [string, string, string]; w: number; appear: number }> = ({ p, w, appear }) => (
  <div style={{ width: w, borderRadius: 16, overflow: 'hidden', background: 'rgba(13,21,34,0.95)', border: '1.5px solid rgba(148,163,184,0.3)', opacity: appear, translate: `0 ${(1 - appear) * 20}px` }}>
    {p[0] === 'hotkey'
      ? <div style={{ height: w * 0.62, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, background: '#0B1220' }}>{['Ctrl', 'Alt', 'H'].map((k) => <div key={k} style={{ padding: '10px 16px', borderRadius: 10, border: `2px solid ${TEAL}`, ...T(28, TEAL) }}>{k}</div>)}</div>
      : <Img src={staticFile(`hand-gesture-real/pose_${p[0]}.jpg`)} style={{ width: w, height: w * 0.62, objectFit: 'cover', display: 'block' }} />}
    <div style={{ padding: '8px 12px' }}>
      <div style={{ ...T(20), whiteSpace: 'normal' }}>{p[1]}</div>
      <div style={{ ...T(18, TEAL, 600), whiteSpace: 'normal' }}>→ {p[2]}</div>
    </div>
  </div>
);

const IntroScene: React.FC<{ f: number }> = ({ f }) => {
  const { fps } = useVideoConfig();
  const a = spring({ fps, frame: f, config: { damping: 18 } });
  return (
    <AbsoluteFill>
      <Img src={staticFile('hand-gesture-real/both_open.jpg')} style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover', scale: `${1.04 + f * 0.0004}` }} />
      <div style={{ position: 'absolute', inset: 0, background: 'linear-gradient(90deg, rgba(5,9,16,0.92) 0%, rgba(5,9,16,0.55) 55%, rgba(5,9,16,0.25) 100%)' }} />
      <div style={{ position: 'absolute', left: 90, top: 170, opacity: a, translate: `${(1 - a) * -30}px 0` }}>
        <div style={{ display: 'inline-block', padding: '6px 20px', borderRadius: 999, background: `${TEAL}26`, border: `2px solid ${TEAL}`, ...T(26, TEAL) }}>Homelab Agent · Hand Control</div>
        <div style={{ ...T(92), marginTop: 24 }}>ทำมือยังไง</div>
        <div style={{ ...T(92, TEAL) }}>คอมทำอะไร</div>
        <div style={{ ...T(36, SOFT, 500), marginTop: 18 }}>คู่มือแบบเห็นมือจริง · 10 ท่า + วิธีเปลี่ยนคำสั่ง</div>
      </div>
      <div style={{ position: 'absolute', left: 90, top: 640, display: 'flex', gap: 16 }}>
        {POSES.slice(1, 7).map((p, i) => (
          <Img key={i} src={staticFile(`hand-gesture-real/pose_${p[0]}.jpg`)} style={{ width: 170, height: 106, objectFit: 'cover', borderRadius: 12, border: '2px solid rgba(255,255,255,0.3)', opacity: spring({ fps, frame: f - 20 - i * 5, config: { damping: 16 } }) }} />
        ))}
      </div>
    </AbsoluteFill>
  );
};

const SETTING_ROWS: Array<[string, string, string]> = [
  ['👈 ปัดซ้าย', '⬅ ย้อนกลับ (Back)', 'l_open'],
  ['👉 ปัดขวา', '➡ ไปข้างหน้า', 'l_open'],
  ['👆 ปัดขึ้น', '🗂 Task View (Win+Tab)', 'l_open'],
  ['👇 ปัดลง', '🖥 แสดงเดสก์ท็อป (Win+D)', 'l_open'],
  ['👍 ยกนิ้วโป้งค้าง', '⏯ เล่น/หยุดเพลง', 'l_thumbs'],
  ['✌ ชูสองนิ้วค้าง', '⌨ คีย์บอร์ดบนจอ', 'l_peace'],
  ['🎚 จีบแล้วยกขึ้นลง', 'ปรับเสียง', 'l_pinch'],
];
const MENU = ['— ไม่ใช้ —', '⬅ ย้อนกลับ (Back)', '➡ ไปข้างหน้า', '🗂 Task View (Win+Tab)', '🔀 สลับหน้าต่าง (Alt+Tab)', '⏯ เล่น/หยุดเพลง', '✂ แคปหน้าจอ', '📋 Copy', '📥 Paste', '✖ ปิดแท็บ', '🎙 พิมพ์ด้วยเสียง (Win+H)'];

const SettingsScene: React.FC<{ f: number; dur: number }> = ({ f, dur }) => {
  // choreography: open the swipe-left dropdown, move down to "แคปหน้าจอ", pick it.
  const open0 = Math.round(dur * 0.3), pick = Math.round(dur * 0.55);
  const menuOpen = f >= open0 && f < pick;
  const hover = Math.min(6, Math.floor(interpolate(f, [open0 + 8, pick - 8], [1, 6], clamp)));
  const picked = f >= pick;
  const rows = SETTING_ROWS.map((r, i) => (i === 0 && picked ? [r[0], '✂ แคปหน้าจอ', r[2]] as [string, string, string] : r));
  const pc = spring({ fps: 30, frame: f - pick, config: { damping: 12 } });
  return (
    <AbsoluteFill>
      <div style={{ position: 'absolute', left: 56, top: 178, width: 1120, height: 630, borderRadius: 24, background: '#0F1722', border: `2.5px solid ${TEAL}77`, padding: '22px 30px', overflow: 'hidden' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
          <div style={{ ...T(30) }}>⚙ ตั้งค่า Hand Control</div>
          <div style={{ ...T(22, MUTED, 500) }}>หน้าต่างกล้อง → ปุ่ม ⚙ → หัวข้อ</div>
          <div style={{ ...T(24, AMBER) }}>⚡ คำสั่งจากอีกมือ</div>
        </div>
        {rows.map(([label, val, pose], i) => (
          <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 18, marginTop: 14, padding: '6px 12px', borderRadius: 12, background: i === 0 && (menuOpen || (picked && f - pick < 45)) ? `${AMBER}1f` : 'transparent' }}>
            <Img src={staticFile(`hand-gesture-real/pose_${pose}.jpg`)} style={{ width: 92, height: 57, objectFit: 'cover', borderRadius: 8 }} />
            <div style={{ ...T(26), width: 330 }}>{label}</div>
            <div style={{ width: 420, padding: '8px 16px', borderRadius: 10, background: '#1E293B', border: `1.5px solid ${i === 0 && picked ? LIME : '#475569'}`, ...T(23, i === 0 && picked ? LIME : INK, 500), scale: i === 0 && picked ? `${0.94 + 0.06 * pc}` : '1' }}>{val} ▾</div>
          </div>
        ))}
        {menuOpen && (
          <div style={{ position: 'absolute', left: 502, top: 132, width: 420, borderRadius: 12, background: '#111827', border: '1.5px solid #64748B', boxShadow: '0 20px 40px rgba(0,0,0,0.6)', padding: 6, opacity: interpolate(f - open0, [0, 5], [0, 1], clamp) }}>
            {MENU.map((m, i) => <div key={m} style={{ padding: '5px 14px', borderRadius: 8, background: i === hover ? `${CYAN}33` : 'transparent', ...T(22, i === hover ? CYAN : INK, 500) }}>{m}</div>)}
            <div style={{ padding: '2px 14px', ...T(18, MUTED, 500) }}>…รวม 32 คำสั่ง</div>
          </div>
        )}
      </div>
      <div style={{ position: 'absolute', left: 1206, top: 178, width: 658, display: 'flex', flexDirection: 'column', gap: 16 }}>
        {[
          ['⚡ มือซ้าย (เปลี่ยนคำสั่งได้)', 'ปัด 4 ทิศ · 👍 ค้าง · ✌ ค้าง → เลือกได้ 32 คำสั่ง · จีบยกขึ้นลง → เสียง / ซูม / เลื่อนหน้า / ไม่ใช้', AMBER],
          ['🖱 มือขวา (ท่าคงที่)', 'จีบโป้ง+ชี้ = คลิกซ้ายเสมอ · เปิด/ปิด คลิกขวา · เปิด/ปิด เลื่อนหน้า · เปิดคลิกแบบค้างนิ่ง (Dwell) เพิ่มได้', CYAN],
          ['🔁 สลับมือ', 'มือที่คุมเมาส์: ขวา / ซ้าย / มือไหนก็ได้', TEAL],
          ['💾 บันทึกทันที', 'เปลี่ยนแล้วใช้ได้เลย ไม่ต้องรีสตาร์ต', LIME],
        ].map(([h, d, c], i) => (
          <div key={i} style={{ borderRadius: 16, background: 'rgba(13,21,34,0.95)', border: `1.5px solid ${c}66`, padding: '14px 18px', opacity: spring({ fps: 30, frame: f - 10 - i * 8, config: { damping: 16 } }) }}>
            <div style={{ ...T(26, c) }}>{h}</div>
            <div style={{ ...T(21, SOFT, 500), whiteSpace: 'normal', marginTop: 4 }}>{d}</div>
          </div>
        ))}
      </div>
    </AbsoluteFill>
  );
};

const OutroScene: React.FC<{ f: number }> = ({ f }) => {
  const { fps } = useVideoConfig();
  return (
    <AbsoluteFill>
      <div style={{ position: 'absolute', left: 56, top: 36, ...T(50) }}>สรุปท่ามือทั้งหมด <span style={{ ...T(30, TEAL) }}>· แคปเก็บไว้ได้เลย</span></div>
      <div style={{ position: 'absolute', left: 56, top: 130, width: 1808, display: 'flex', flexWrap: 'wrap', gap: 16, alignItems: 'stretch' }}>
        {POSES.map((p, i) => <PoseCard key={i} p={p} w={288} appear={spring({ fps, frame: f - i * 3, config: { damping: 16 } })} />)}
      </div>
      <div style={{ position: 'absolute', left: 56, top: 690, width: 1808, display: 'flex', gap: 16 }}>
        {[['📏', 'นั่งห่างกล้อง ~50 ซม.'], ['💡', 'เปิดไฟให้สว่าง มือไม่ย้อนแสง'], ['⚡', 'ปัดให้เร็ว · ท่าค้างให้นิ่ง'], ['🛑', 'Ctrl+Alt+H หยุดทันที'], ['🔒', 'ภาพกล้องไม่ออกจากเครื่อง']].map(([ic, t], i) => (
          <div key={i} style={{ flex: 1, padding: '14px 18px', borderRadius: 16, background: `${TEAL}14`, border: `1.5px solid ${TEAL}55`, ...T(24, INK, 600), opacity: spring({ fps, frame: f - 40 - i * 5, config: { damping: 16 } }) }}>{ic} {t}</div>
        ))}
      </div>
    </AbsoluteFill>
  );
};

// ---------- scene shell ----------
const SceneView: React.FC<{ scene: GestureScene }> = ({ scene }) => {
  const f = useCurrentFrame();
  const { fps } = useVideoConfig();
  const spec = SPECS[scene.id] || SPECS.g2_move;
  const dur = Math.max(60, scene.durationFrames);
  const tr = transitionStyle(f, dur, 'fade', fps);
  const sc = DATA.scenes[scene.id];
  const raw = (scene.cues && scene.cues.length ? scene.cues : scene.subtitles) || [];
  const cues = raw.map((c, ci) => {
    const fs = Math.round((ci / Math.max(1, raw.length)) * dur);
    const fe = Math.round(((ci + 1) / Math.max(1, raw.length)) * dur);
    const sf = typeof c.startFrame === 'number' ? Math.max(0, c.startFrame - scene.startFrame) : fs;
    const ef = typeof c.endFrame === 'number' ? Math.max(sf + 1, c.endFrame - scene.startFrame) : fe;
    return { ...c, startFrame: sf, endFrame: ef };
  });
  const speechStart = Math.max(0, (scene.speechStartSec ?? scene.startSec ?? 0) - (scene.startSec ?? 0));
  const head = spring({ fps, frame: f, config: { damping: 18 } });
  const isGesture = !['intro', 'settings', 'outro'].includes(spec.kind);
  const lastA = lastAction(sc, f);

  return (
    <AbsoluteFill style={{ ...tr }}>
      <div style={{ position: 'absolute', inset: 0, background: `radial-gradient(ellipse 60% 50% at 30% 40%, ${spec.accent}1a 0%, transparent 70%), ${BG}` }} />
      {spec.kind === 'intro' && <IntroScene f={f} />}
      {spec.kind === 'outro' && <OutroScene f={f} />}
      {spec.kind !== 'intro' && spec.kind !== 'outro' && (
        <>
          <div style={{ position: 'absolute', top: 40, left: 56, right: 56, display: 'flex', alignItems: 'center', gap: 20, opacity: head }}>
            {spec.kind === 'settings' && <div style={{ padding: '6px 18px', borderRadius: 999, background: `${TEAL}26`, border: `2px solid ${TEAL}`, ...T(26, TEAL) }}>⚙ ปรับแต่ง</div>}
            {spec.n && <div style={{ padding: '6px 18px', borderRadius: 999, background: `${spec.accent}26`, border: `2px solid ${spec.accent}`, ...T(26, spec.accent) }}>ท่าที่ {spec.n} / 10</div>}
            <div style={{ ...T(52) }}>{scene.title}</div>
            <div style={{ flex: 1 }} />
            {isGesture && <div style={{ padding: '6px 16px', borderRadius: 999, background: 'rgba(148,163,184,0.15)', ...T(24, SOFT, 600) }}>ใช้มือ{spec.hand}</div>}
          </div>
          {spec.kind === 'settings' && <SettingsScene f={f} dur={dur} />}
          {isGesture && (
            <>
              <CamPanel id={scene.id} f={f} sc={sc} accent={spec.accent} hand={spec.hand} />
              <div style={{ position: 'absolute', left: DESK.x, top: DESK.y, width: DESK.w, height: DESK.h, borderRadius: 18, overflow: 'hidden', border: `2px solid ${spec.accent}66`, background: '#0B1220' }}>
                <div style={{ position: 'absolute', left: 0, top: 0, right: 0, bottom: 34 }}>
                  {spec.kind === 'desk' && <DeskResult id={scene.id} f={f} sc={sc} accent={spec.accent} />}
                  {spec.kind === 'browser' && <BrowserResult f={f} sc={sc} accent={spec.accent} />}
                  {spec.kind === 'swipe' && <SwipeResult f={f} sc={sc} />}
                  {spec.kind === 'media' && <MediaResult f={f} sc={sc} />}
                  {spec.kind === 'volume' && <VolumeResult f={f} sc={sc} />}
                  {spec.kind === 'arm' && <ArmResult f={f} sc={sc} />}
                </div>
                {spec.kind !== 'desk' && <div style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: 34, background: 'rgba(15,23,42,0.95)', padding: '4px 14px', ...T(17, SOFT, 500) }}>🖥 ผลบนจอคอม</div>}
                {lastA && f - lastA[0] < 36 && (
                  <div style={{ position: 'absolute', left: '50%', top: '42%', translate: '-50% -50%', padding: '12px 28px', borderRadius: 18, background: 'rgba(8,12,20,0.88)', border: `2.5px solid ${LIME}`, ...T(40, LIME), scale: `${interpolate(f - lastA[0], [0, 6], [0.6, 1], clamp)}`, opacity: interpolate(f - lastA[0], [0, 4, 28, 36], [0, 1, 1, 0], clamp), zIndex: 60 }}>
                    {ACTION_TH[String(lastA[2])] || String(lastA[2])}
                  </div>
                )}
              </div>
              <EventLog f={f} sc={sc} accent={spec.accent} />
              {/* how-to strip */}
              <div style={{ position: 'absolute', left: 56, top: 826, width: 1808, display: 'flex', gap: 14, alignItems: 'center' }}>
                <div style={{ ...T(26, spec.accent) }}>ทำมือ</div>
                {spec.how.map((h, i) => (
                  <div key={i} style={{ padding: '8px 18px', borderRadius: 14, background: 'rgba(13,21,34,0.95)', border: `1.5px solid ${spec.accent}66`, ...T(26) }}>{i + 1}. {h}</div>
                ))}
                <div style={{ ...T(30, MUTED) }}>→</div>
                <div style={{ padding: '8px 18px', borderRadius: 14, background: `${spec.accent}22`, border: `2px solid ${spec.accent}`, ...T(26, spec.accent), whiteSpace: 'normal', flex: 1 }}>{spec.result}</div>
              </div>
              <div style={{ position: 'absolute', left: 56, top: 892, ...T(21, MUTED, 500) }}>{spec.setting}</div>
            </>
          )}
        </>
      )}
      <KaraokeSubtitle
        cues={cues as never}
        wordBoundaries={(scene.wordBoundaries || []) as never}
        sceneSpeechStartSec={speechStart}
        accentColor={spec.accent}
        bottomOffset={spec.kind === 'outro' ? 24 : 34}
        theme="dark"
        fontSize={38}
      />
    </AbsoluteFill>
  );
};

export const HandGestureReal: React.FC<HandGestureRealProps> = ({ scenes = [] }) => {
  const safe = scenes.length ? scenes : DEFAULT_HAND_REAL_PROPS.scenes;
  const cuts = safe.slice(1).map((s) => s.startFrame);
  return (
    <AbsoluteFill style={{ backgroundColor: BG }}>
      <ThaiFontLoader />
      {safe.map((scene) => (
        <Sequence key={scene.id} from={scene.startFrame} durationInFrames={Math.max(60, scene.durationFrames)}>
          <SceneView scene={scene} />
        </Sequence>
      ))}
      <LightLeakFlash at={cuts} durationFrames={12} color={TEAL} secondaryColor={CYAN} intensity={0.3} />
      <FilmGrainVignette grain={0.015} vignette={0.25} vignetteColor="#030710" />
    </AbsoluteFill>
  );
};
