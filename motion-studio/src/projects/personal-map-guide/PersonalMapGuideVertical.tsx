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

export interface PersonalMapGuideScene {
  id: string;
  title: string;
  startSec?: number;
  endSec?: number;
  startFrame: number;
  durationFrames: number;
  speechStartSec?: number;
  cues?: Array<{
    text: string;
    highlight?: string;
    startFrame: number;
    endFrame: number;
    startSec?: number;
    endSec?: number;
  }>;
  subtitles?: Array<{
    text: string;
    highlight?: string;
    startFrame?: number;
    endFrame?: number;
    startSec?: number;
    endSec?: number;
  }>;
  wordBoundaries?: Array<{
    type?: string;
    offsetSec?: number;
    durationSec?: number;
    text: string;
  }>;
}

export interface PersonalMapGuideProps extends Record<string, unknown> {
  fps?: number;
  totalFrames: number;
  scenes: PersonalMapGuideScene[];
}

export const DEFAULT_PERSONAL_MAP_GUIDE_PROPS: PersonalMapGuideProps = {
  fps: 30,
  totalFrames: 3000,
  scenes: [
    { id: 's1_overview', title: 'ภาพรวม Personal Map OS', startFrame: 0, durationFrames: 420 },
    { id: 's2_checkpoint_toggle', title: 'ปุ่มเปิด-ปิด & พักเตือนด่าน', startFrame: 420, durationFrames: 450 },
    { id: 's3_live_diagnostics', title: 'หน้าจอสด & ตรวจสุขภาพระบบ', startFrame: 870, durationFrames: 420 },
    { id: 's4_ai_copilot', title: 'AI Map Copilot สั่งงานได้', startFrame: 1290, durationFrames: 420 },
    { id: 's5_pins_geofence', title: 'ปักหมุด ลากแก้ & ปิดเสียงจุด', startFrame: 1710, durationFrames: 420 },
    { id: 's6_route_depart', title: 'สแกนเส้นทาง & เวลาออกรถ', startFrame: 2130, durationFrames: 450 },
    { id: 's7_trips_share', title: 'ทริปย้อนหลัง & แชร์ตำแหน่งสด', startFrame: 2580, durationFrames: 420 },
  ],
};

const BG_DARK = '#060B13';
const PANEL_BG = 'rgba(13, 21, 34, 0.94)';
const TEAL = '#00D4B8';
const CYAN = '#38BDF8';
const AMBER = '#F5A524';
const CORAL = '#F43F5E';
const INDIGO = '#818CF8';
const INK = '#F8FAFC';
const INK_SOFT = '#D6E2F0';
const MUTED = '#8FA3BC';

interface MapSceneSpec {
  badge: string;
  accent: string;
  heading: string;
  sub: string;
  layout: 'scroll' | 'dual';
  images: string[];
  panStart?: number;
  panEnd?: number;
  screenTag: string;
  bullets: Array<{ icon: string; title: string; desc: string }>;
  isNew?: boolean;
}

const SCENE_SPECS: Record<string, MapSceneSpec> = {
  s1_overview: {
    badge: 'บทที่ 1 / 7 · ภาพรวม',
    accent: TEAL,
    heading: 'Personal Map OS',
    sub: 'แผนที่ส่วนตัว & ตัวช่วยขับขี่บนมือถือ',
    layout: 'scroll',
    images: ['personal-map-guide/mob_01_live.png'],
    panStart: 0.0,
    panEnd: 0.28,
    screenTag: '🗺️ หน้าหลักแผนที่ส่วนตัว (/map)',
    bullets: [
      { icon: '🛰️', title: 'ครบจบในหน้าเดียวบนมือถือ', desc: 'ความเร็วสด · กล้อง · ด่าน · ทริป · AI ผู้ช่วย' },
      { icon: '🧭', title: 'แถบปุ่มด่วนซ้ายมือแตะง่าย', desc: 'ติดตาม · ค้นหา · ปักกล้อง/ด่าน · สลับแผนที่' },
      { icon: '🌙', title: 'โหมดมืดถนอมสายตากลางคืน', desc: 'สลับแผนที่มืด / ถนนสว่าง / ดาวเทียมใน 1 แตะ' },
      { icon: '🎬', title: 'ปุ่ม “คู่มือ” อยู่ด้านบนตลอด', desc: 'เปิดดูวิธีใช้งานแนวตั้งซ้ำได้ทุกเมื่อ' },
    ],
  },
  s2_checkpoint_toggle: {
    badge: 'บทที่ 2 / 7 · เตือนด่านตรวจ ⭐',
    accent: AMBER,
    isNew: true,
    heading: 'เปิด-ปิด & พักเตือนด่านใน 1 แตะ',
    sub: 'ขี่มอเตอร์ไซค์ใส่หูฟังสบายหู ไม่เตือนรัว!',
    layout: 'scroll',
    images: ['personal-map-guide/mob_02_checkpoint_ctrl.png'],
    panStart: 0.24,
    panEnd: 0.36,
    screenTag: '🛂 สวิตช์เปิด-ปิด & พักเตือนด่านตรวจ',
    bullets: [
      { icon: '🛂', title: 'ปุ่มมุมบนแผนที่ & สวิตช์แท็บสด', desc: 'แตะทีเดียวปิด/เปิดเสียงเตือนด่านตรวจทันที' },
      { icon: '⏱️', title: 'ปุ่มพักชั่วคราว 30 น. / 1–2 ชม.', desc: 'ครบเวลาระบบเปิดเตือนคืนให้อัตโนมัติ' },
      { icon: '🔇', title: 'กันเตือนรัว (เว้นช่วง 90 วิ)', desc: 'หมดปัญหาเสียงดัง 2–3 รอบติดกันในหูฟัง' },
      { icon: '🛣️', title: 'เช็กถนนจริง & ระยะตามความเร็ว', desc: 'ขี่ในเมือง <45 กม./ชม. เตือนเฉพาะด่านใกล้ 1.2 กม.' },
    ],
  },
  s3_live_diagnostics: {
    badge: 'บทที่ 3 / 7 · สุขภาพระบบ',
    accent: CYAN,
    heading: 'หน้าจอสด & ตรวจสุขภาพระบบ',
    sub: 'เช็ก GPS · แอป · กันเสียงพูดซ้ำอัตโนมัติ',
    layout: 'scroll',
    images: ['personal-map-guide/mob_03_diagnostics.png'],
    panStart: 0.08,
    panEnd: 0.36,
    screenTag: '🩺 ตรวจสุขภาพจับตำแหน่ง & Geofence',
    bullets: [
      { icon: '🚗', title: 'โหมดขับรถอัตโนมัติความถี่สูง', desc: 'ส่งพิกัดทุก 2–4 วิ เมื่อเริ่มวิ่งหรือต่อ BT รถ' },
      { icon: '🛡️', title: 'ปิดตายบั๊ก Geofence พูดซ้ำ', desc: 'จำสถานะเข้า-ออก & กันหมุดซ้อนทับพูด 2 รอบ' },
      { icon: '🩺', title: 'แจ้งเตือนเมื่อหมุดปักทับกัน', desc: 'กดปิดเสียงหรือย้ายพิกัดแก้ได้จากหน้านี้ทันที' },
      { icon: '🔔', title: 'ดูประวัติเตือนถนน & เข้า-ออกพื้นที่', desc: 'สลับดูย้อนหลังได้ครบทุกเหตุการณ์' },
    ],
  },
  s4_ai_copilot: {
    badge: 'บทที่ 4 / 7 · AI Co-Pilot ⭐',
    accent: INDIGO,
    isNew: true,
    heading: 'AI Map Copilot สั่งงานได้จริง',
    sub: 'วิเคราะห์ 30 วัน · สั่งปิดด่าน · วางแผนเส้นทาง',
    layout: 'scroll',
    images: ['personal-map-guide/mob_04_ai.png'],
    panStart: 0.08,
    panEnd: 0.42,
    screenTag: '🤖 แท็บ AI Map Copilot',
    bullets: [
      { icon: '✨', title: 'สรุปการเดินทาง 30 วันอัตโนมัติ', desc: 'ระยะทาง ค่าน้ำมัน คะแนนขับขี่ และจุดที่ควรระวัง' },
      { icon: '🔇', title: 'สั่ง “ปิดเตือนด่าน 1 ชม.” ได้จริง', desc: 'AI ปรับสวิตช์ให้ทันทีและอัปเดตปุ่มบนจอสดๆ' },
      { icon: '🧭', title: 'ถามเส้นทางหรือเวลาออกเดินทาง', desc: 'เช่น “ไปนราธิวาสมีด่านไหม” → วาดเส้นลงแผนที่' },
      { icon: '⚡', title: 'ชิปคำสั่งด่วนแตะถามได้เลย', desc: 'ไม่ต้องพิมพ์ยาวบนมือถือ ตอบตรงตามบุคลิก AI' },
    ],
  },
  s5_pins_geofence: {
    badge: 'บทที่ 5 / 7 · จัดการหมุด',
    accent: CORAL,
    heading: 'ปักหมุด ลากแก้ & ปิดเสียงรายจุด',
    sub: 'จัดการกล้อง ด่าน และสถานที่ประจำง่ายนิดเดียว',
    layout: 'scroll',
    images: ['personal-map-guide/mob_05_pins.png'],
    panStart: 0.08,
    panEnd: 0.42,
    screenTag: '📍 แท็บหมุด & สถานที่ส่วนตัว',
    bullets: [
      { icon: '📸', title: 'ปักกล้อง/ด่านด่วนใน 1 แตะ', desc: 'กด 📸 หรือ 🛂 บนแถบแผนที่ปักจุดปัจจุบันทันที' },
      { icon: '🎯', title: 'ลากหมุดสีเหลืองบนแผนที่ได้', desc: 'กดแก้ไขแล้วลากปรับพิกัดให้ตรงจุดเป๊ะๆ' },
      { icon: '🔇', title: 'ปิดเสียง Geofence รายสถานที่', desc: 'แตะไอคอนลำโพงปิดเสียงเข้า-ออกเฉพาะจุดได้' },
      { icon: '💾', title: 'สำรอง & นำเข้าข้อมูล JSON', desc: 'ย้ายหรือเก็บหมุดส่วนตัวทั้งหมดไว้อย่างปลอดภัย' },
    ],
  },
  s6_route_depart: {
    badge: 'บทที่ 6 / 7 · เส้นทาง & เวลาออก',
    accent: TEAL,
    heading: 'สแกนเส้นทาง & คำนวณเวลาออกรถ',
    sub: 'เช็กด่านขาไป-ขากลับ + AI สรุป + โทรเตือนก่อนออก',
    layout: 'scroll',
    images: ['personal-map-guide/mob_06_route.png'],
    panStart: 0.0,
    panEnd: 0.36,
    screenTag: '🧭 แท็บสแกนเส้นทาง & เวลาออกเดินทาง',
    bullets: [
      { icon: '🧭', title: 'สแกนถนนจริง OSRM ไป-กลับ', desc: 'บอกกิโลเมตรและเวลาถึงกล้อง/ด่านทุกจุด' },
      { icon: '🔊', title: 'AI สรุปจุดเสี่ยง + กดฟังเสียง', desc: 'ประเมินค่าน้ำมัน ความเร็วแนะนำ และจุดเข้มงวด' },
      { icon: '⏰', title: 'คำนวณ “ต้องออกกี่โมง?” แม่นยำ', desc: 'คูณจังหวะขับจริงของคุณ + เวลาเผื่อด่านตรวจ' },
      { icon: '📞', title: 'ติ๊กตั้งโทรเตือนก่อนออกรถ', desc: 'ระบบโทรปลุกเตือนก่อนถึงเวลาออกเดินทางอัตโนมัติ' },
    ],
  },
  s7_trips_share: {
    badge: 'บทที่ 7 / 7 · ทริป & แชร์สด',
    accent: CYAN,
    heading: 'ทริปย้อนหลัง & แชร์ตำแหน่งสด',
    sub: 'เล่นย้อนหลังเส้นสีความเร็ว + ลิงก์ชั่วคราวให้ครอบครัว',
    layout: 'dual',
    images: ['personal-map-guide/mob_07_trips.png', 'personal-map-guide/mob_08_share.png'],
    screenTag: '🕓 แท็บทริปย้อนหลัง · 🔗 แชร์ตำแหน่งสด',
    bullets: [
      { icon: '📊', title: 'สถิติทริป กราฟรายวัน & ค่าน้ำมัน', desc: 'กรองตามหมวด ค้นหา และให้ AI ตั้งชื่อสรุปทริป' },
      { icon: '▶️', title: 'เล่นย้อนหลังเส้นสีความเร็ว + GPX', desc: 'ปรับสปีด ×30 ถึง ×600 และโหลดไฟล์ GPX ได้' },
      { icon: '🔗', title: 'แชร์ลิงก์สดให้ครอบครัวเปิดได้ทันที', desc: 'ไม่ต้องล็อกอิน หมดอายุและปิดช่องทางเองอัตโนมัติ' },
      { icon: '🎬', title: 'แตะปุ่ม “คู่มือ” เพื่อดูซ้ำได้ตลอด', desc: 'พร้อมสารบัญ 7 บทแตะข้ามช่วงที่ต้องการทันที' },
    ],
  },
};

const BulletCard: React.FC<{
  item: { icon: string; title: string; desc: string };
  slotIndex: number;
  accent: string;
  phaseFrame: number;
  fps: number;
}> = ({ item, slotIndex, accent, phaseFrame, fps }) => {
  const start = slotIndex * 10;
  const p = spring({
    fps,
    frame: Math.max(0, phaseFrame - start),
    config: { damping: 16, stiffness: 135 },
  });
  const op = interpolate(phaseFrame, [start, start + 8], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 24,
        padding: '20px 26px',
        height: 218,
        borderRadius: 28,
        background: PANEL_BG,
        border: `2px solid ${accent}55`,
        boxShadow: '0 14px 36px rgba(0, 0, 0, 0.48), inset 0 1px 0 rgba(255,255,255,0.06)',
        opacity: op,
        translate: `0px ${(1 - p) * 26}px`,
        scale: `${0.96 + p * 0.04}`,
      }}
    >
      <div
        style={{
          width: 86,
          height: 86,
          borderRadius: 22,
          background: `${accent}22`,
          border: `2px solid ${accent}66`,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          fontSize: 42,
          flexShrink: 0,
        }}
      >
        {item.icon}
      </div>
      <div style={{ minWidth: 0, flex: 1 }}>
        <div
          style={{
            fontFamily: THAI_FONT_FAMILY,
            fontSize: 40,
            fontWeight: 700,
            color: INK,
            lineHeight: 1.36,
            paddingTop: 6,
            paddingBottom: 4,
          }}
        >
          {item.title}
        </div>
        <div
          style={{
            fontFamily: THAI_FONT_FAMILY,
            fontSize: 30,
            fontWeight: 400,
            color: INK_SOFT,
            lineHeight: 1.38,
            marginTop: 2,
          }}
        >
          {item.desc}
        </div>
      </div>
    </div>
  );
};

const SceneView: React.FC<{
  scene: PersonalMapGuideScene;
  index: number;
  totalScenes: number;
}> = ({ scene, index, totalScenes }) => {
  const localFrame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const spec = SCENE_SPECS[scene.id] || SCENE_SPECS.s1_overview;
  const dur = Math.max(60, scene.durationFrames);

  const headSpring = spring({ fps, frame: localFrame, config: { damping: 18, stiffness: 120 } });
  const stageSpring = spring({ fps, frame: Math.max(0, localFrame - 4), config: { damping: 16, stiffness: 110 } });
  const tr = transitionStyle(localFrame, dur, 'fade', fps);
  const overallPct = ((index + Math.min(1, localFrame / dur)) / Math.max(1, totalScenes)) * 100;

  const splitFrame = Math.round(dur * 0.48);
  const isPhase2 = localFrame >= splitFrame;
  const activeBullets = isPhase2 ? spec.bullets.slice(2, 4) : spec.bullets.slice(0, 2);
  const phaseFrame = isPhase2 ? localFrame - splitFrame : Math.max(0, localFrame - 6);

  // Map global cues from timeline.json into local Sequence frames for KaraokeSubtitle
  const rawCues = (scene.cues && scene.cues.length ? scene.cues : scene.subtitles) || [];
  const localCues = rawCues.map((c, ci) => {
    const fallbackStart = Math.round((ci / Math.max(1, rawCues.length)) * dur);
    const fallbackEnd = Math.round(((ci + 1) / Math.max(1, rawCues.length)) * dur);
    const sf = typeof c.startFrame === 'number' ? Math.max(0, c.startFrame - scene.startFrame) : fallbackStart;
    const ef = typeof c.endFrame === 'number' ? Math.max(sf + 1, c.endFrame - scene.startFrame) : fallbackEnd;
    return { ...c, startFrame: sf, endFrame: ef };
  });
  const localSpeechStartSec = Math.max(0, (scene.speechStartSec ?? scene.startSec ?? 0) - (scene.startSec ?? 0));

  // Screenshot is 780x1688 -> rendered at width 984 => height 2129 inside 704px showcase -> max travel ~1400px
  const panStart = spec.panStart ?? 0;
  const panEnd = spec.panEnd ?? 0.2;
  const scrollFrac = interpolate(localFrame, [10, Math.max(20, dur - 12)], [panStart, panEnd], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });
  const scrollPx = Math.round(scrollFrac * 1380);

  return (
    <AbsoluteFill style={{ ...tr }}>
      {/* Ambient tactical map glow */}
      <div
        style={{
          position: 'absolute',
          inset: 0,
          background: `radial-gradient(ellipse 85% 42% at 50% 24%, ${spec.accent}26 0%, transparent 68%), radial-gradient(ellipse 75% 40% at 50% 84%, rgba(56,189,248,0.14) 0%, transparent 65%), ${BG_DARK}`,
        }}
      />

      {/* Top Bar: Chapter Badge + Progress */}
      <div
        style={{
          position: 'absolute',
          top: 52,
          left: 48,
          right: 48,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 16,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <div
            style={{
              padding: '10px 22px',
              borderRadius: 999,
              background: `${spec.accent}24`,
              border: `2px solid ${spec.accent}77`,
              fontFamily: THAI_FONT_FAMILY,
              fontSize: 28,
              fontWeight: 700,
              color: spec.accent,
              lineHeight: 1.36,
            }}
          >
            {spec.badge}
          </div>
          {spec.isNew && (
            <div
              style={{
                padding: '10px 18px',
                borderRadius: 999,
                background: 'rgba(245,165,36,0.22)',
                border: `2px solid ${AMBER}`,
                fontFamily: THAI_FONT_FAMILY,
                fontSize: 24,
                fontWeight: 700,
                color: '#FDE68A',
                lineHeight: 1.36,
              }}
            >
              NEW
            </div>
          )}
        </div>
        <div
          style={{
            width: 170,
            height: 11,
            borderRadius: 999,
            background: 'rgba(148,163,184,0.22)',
            overflow: 'hidden',
          }}
        >
          <div
            style={{
              width: `${overallPct}%`,
              height: '100%',
              borderRadius: 999,
              background: `linear-gradient(90deg, ${TEAL}, ${CYAN})`,
            }}
          />
        </div>
      </div>

      {/* Big Readable Heading + Subheading */}
      <div
        style={{
          position: 'absolute',
          top: 132,
          left: 48,
          right: 48,
          opacity: interpolate(localFrame, [0, 12], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' }),
          translate: `0px ${(1 - headSpring) * 20}px`,
        }}
      >
        <div
          style={{
            fontFamily: THAI_FONT_FAMILY,
            fontSize: 54,
            fontWeight: 700,
            color: INK,
            lineHeight: 1.38,
            paddingTop: 8,
            paddingBottom: 4,
          }}
        >
          {spec.heading}
        </div>
        <div
          style={{
            fontFamily: THAI_FONT_FAMILY,
            fontSize: 32,
            fontWeight: 700,
            color: spec.accent,
            lineHeight: 1.4,
            paddingTop: 2,
          }}
        >
          {spec.sub}
        </div>
      </div>

      {/* Full-Width Zoomed Mobile UI Showcase */}
      <div
        style={{
          position: 'absolute',
          top: 314,
          left: 48,
          right: 48,
          height: 704,
          opacity: interpolate(localFrame, [0, 10], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' }),
          translate: `0px ${(1 - stageSpring) * 24}px`,
          scale: `${0.96 + stageSpring * 0.04}`,
        }}
      >
        {spec.layout === 'scroll' ? (
          <div
            style={{
              position: 'relative',
              width: '100%',
              height: '100%',
              borderRadius: 34,
              background: '#070E1A',
              border: `2.5px solid ${spec.accent}66`,
              boxShadow: `0 28px 64px rgba(0, 0, 0, 0.65), 0 0 48px ${spec.accent}22`,
              overflow: 'hidden',
            }}
          >
            <Img
              src={staticFile(spec.images[0])}
              style={{
                width: '100%',
                height: 'auto',
                display: 'block',
                translate: `0px -${scrollPx}px`,
              }}
            />
            <div
              style={{
                position: 'absolute',
                left: 0,
                right: 0,
                bottom: 0,
                height: 112,
                background: 'linear-gradient(to top, rgba(6,11,19,0.94), transparent)',
                pointerEvents: 'none',
              }}
            />
            <div
              style={{
                position: 'absolute',
                left: 22,
                bottom: 18,
                padding: '9px 20px',
                borderRadius: 999,
                background: 'rgba(6, 12, 22, 0.92)',
                border: `1.5px solid ${spec.accent}77`,
                fontFamily: THAI_FONT_FAMILY,
                fontSize: 27,
                fontWeight: 700,
                color: INK,
                lineHeight: 1.36,
              }}
            >
              {spec.screenTag}
            </div>
          </div>
        ) : (
          <div
            style={{
              width: '100%',
              height: '100%',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 24,
            }}
          >
            {spec.images.map((img, i) => {
              const phSpring = spring({
                fps,
                frame: Math.max(0, localFrame - i * 8),
                config: { damping: 14, stiffness: 120 },
              });
              return (
                <div
                  key={img}
                  style={{
                    flex: 1,
                    height: 696,
                    borderRadius: 36,
                    padding: 10,
                    background: 'linear-gradient(160deg, #1E293B, #090F1A)',
                    border: `2.5px solid ${i === 0 ? TEAL : CYAN}`,
                    boxShadow: `0 24px 56px rgba(0,0,0,0.6), 0 0 36px ${spec.accent}20`,
                    translate: `0px ${(1 - phSpring) * 30}px`,
                    overflow: 'hidden',
                  }}
                >
                  <Img
                    src={staticFile(img)}
                    style={{
                      width: '100%',
                      height: '100%',
                      borderRadius: 27,
                      objectFit: 'cover',
                      objectPosition: 'top center',
                    }}
                  />
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Giant Two-Phase Feature Cards */}
      <div
        style={{
          position: 'absolute',
          top: 1044,
          left: 48,
          right: 48,
          display: 'flex',
          flexDirection: 'column',
          gap: 18,
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '0 4px',
          }}
        >
          <div
            style={{
              fontFamily: THAI_FONT_FAMILY,
              fontSize: 28,
              fontWeight: 700,
              color: MUTED,
              lineHeight: 1.36,
            }}
          >
            {isPhase2 ? '✨ ไฮไลต์ (3–4 / 4)' : '✨ ไฮไลต์ (1–2 / 4)'}
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <span
              style={{
                width: isPhase2 ? 14 : 42,
                height: 12,
                borderRadius: 999,
                background: isPhase2 ? 'rgba(148,163,184,0.35)' : spec.accent,
              }}
            />
            <span
              style={{
                width: isPhase2 ? 42 : 14,
                height: 12,
                borderRadius: 999,
                background: isPhase2 ? spec.accent : 'rgba(148,163,184,0.35)',
              }}
            />
          </div>
        </div>

        {activeBullets.map((b, slotIdx) => (
          <BulletCard
            key={`${isPhase2 ? 'p2' : 'p1'}-${b.title}`}
            item={b}
            slotIndex={slotIdx}
            accent={spec.accent}
            phaseFrame={phaseFrame}
            fps={fps}
          />
        ))}
      </div>

      {/* Large Synced Karaoke Subtitles (clear of bottom video scrubber bar) */}
      <KaraokeSubtitle
        cues={localCues as never}
        wordBoundaries={(scene.wordBoundaries || []) as never}
        sceneSpeechStartSec={localSpeechStartSec}
        accentColor={spec.accent}
        bottomOffset={116}
        theme="dark"
        fontSize={44}
      />
    </AbsoluteFill>
  );
};

export const PersonalMapGuideVertical: React.FC<PersonalMapGuideProps> = ({ scenes = [] }) => {
  const safeScenes = scenes.length ? scenes : DEFAULT_PERSONAL_MAP_GUIDE_PROPS.scenes;
  const cuts = safeScenes.slice(1).map((s) => s.startFrame);

  return (
    <AbsoluteFill style={{ backgroundColor: BG_DARK }}>
      <ThaiFontLoader />
      <ParticleField
        count={34}
        color={TEAL}
        drift={18}
        size={3.5}
        opacity={0.3}
        bokehRatio={0.24}
        seed="pmap-vert-bg"
      />

      {safeScenes.map((scene, idx) => (
        <Sequence
          key={scene.id}
          from={scene.startFrame}
          durationInFrames={Math.max(60, scene.durationFrames)}
        >
          <SceneView scene={scene} index={idx} totalScenes={safeScenes.length} />
        </Sequence>
      ))}

      <LightLeakFlash at={cuts} durationFrames={14} color={TEAL} secondaryColor={CYAN} intensity={0.46} />
      <FilmGrainVignette grain={0.025} vignette={0.36} vignetteColor="#030710" />
    </AbsoluteFill>
  );
};
