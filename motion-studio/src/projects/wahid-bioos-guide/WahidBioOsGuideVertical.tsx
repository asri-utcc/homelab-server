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
import {
  DEFAULT_WAHID_BIOOS_PROPS,
  type BioOsScene,
  type WahidBioOsGuideProps,
} from './WahidBioOsGuide';

const BG_DARK = '#050A12';
const PANEL_BG = 'rgba(13, 23, 38, 0.94)';
const BORDER_SOFT = 'rgba(148, 163, 184, 0.24)';
const JADE = '#10D998';
const CYAN = '#38BDF8';
const AMBER = '#F5A623';
const CORAL = '#F2546B';
const INDIGO = '#818CF8';
const INK = '#F8FAFC';
const INK_SOFT = '#DCE6F2';
const MUTED = '#94A3B8';

interface MobileSceneSpec {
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

const MOBILE_SPECS: Record<string, MobileSceneSpec> = {
  s1_intro: {
    badge: 'บทที่ 1 / 9 · ภาพรวม',
    accent: JADE,
    heading: 'Wahid Bio-OS v4.0',
    sub: 'โค้ชลดน้ำหนัก AI ครบจบในมือถือ',
    layout: 'scroll',
    images: ['wahid-bioos-guide/mob_01_today.png'],
    panStart: 0.0,
    panEnd: 0.14,
    screenTag: '📱 หน้าหลักโหมดมือถือ (/weight)',
    bullets: [
      { icon: '📱', title: 'ใช้ง่ายมือเดียวบนมือถือ', desc: 'ออกแบบเฉพาะหน้าจอแนวตั้งในแอป Android' },
      { icon: '💻', title: 'ซิงก์คู่กับหน้าคอมฯ (/health)', desc: 'บันทึกอาหาร น้ำหนัก IF ถึงกันแบบเรียลไทม์' },
      { icon: '⚡', title: 'อวาตาร์ 3D + เกมตีบอสไขมัน', desc: 'ทำภารกิจรายวัน เก็บสตรีค อัปเลเวลทุกวัน' },
      { icon: '✨', title: 'อัปเกรดใหม่ v4.1 ครบทุกจุด', desc: 'IF Timer · WHtR · สรุป 7 วัน · Export CSV' },
    ],
  },
  s2_avatar_gamify: {
    badge: 'บทที่ 2 / 9 · อวาตาร์ 3D',
    accent: CYAN,
    heading: 'อวาตาร์ 3D & เกมลดไขมัน',
    sub: 'จำลองหุ่นตัวจริง 360° + ล่า XP ทุกวัน',
    layout: 'scroll',
    images: ['wahid-bioos-guide/mob_03_bio.png'],
    panStart: 0.30,
    panEnd: 0.50,
    screenTag: '🧬 3D Bio-Twin หมุนได้ 360°',
    bullets: [
      { icon: '📸', title: 'อัปโหลดรูปสร้างหุ่นตัวจริง', desc: 'AI วิเคราะห์สีผิว ทรงผม เครา และสัดส่วนจริง' },
      { icon: '🎭', title: 'นำเข้าไฟล์ .GLB หน้าเหมือน', desc: 'ใส่ท่าเวท 18 ท่าบนหุ่นของคุณได้ทันที' },
      { icon: '⚡', title: 'ภารกิจรายวัน & สตรีคต่อเนื่อง', desc: 'ดื่มน้ำ กินครบ เวทครบ รับ XP + เสียงฉลอง' },
      { icon: '🔥', title: 'ตีบอสไขมันช่องท้องทะลุด่าน', desc: 'ลดจาก 104 กก. ทะลุ 100 กก. สู่เป้า 80 กก.' },
    ],
  },
  s3_ai_command: {
    badge: 'บทที่ 3 / 9 · ศูนย์ AI',
    accent: INDIGO,
    heading: 'วิเคราะห์ลึก AI & หิวดึก SOS',
    sub: 'คะแนนความพร้อม 5 มิติ + เกราะกันเผลอ',
    layout: 'scroll',
    images: ['wahid-bioos-guide/mob_03_bio.png'],
    panStart: 0.86,
    panEnd: 1.0,
    screenTag: '📊 Metabolic Readiness 5 มิติ',
    bullets: [
      { icon: '📊', title: 'คะแนนความพร้อม 5 มิติสด', desc: 'การนอน · Circadian · อาหาร · ก้าวเดิน · น้ำ' },
      { icon: '🎩', title: 'AI จับจุดรั่ว + จัดเมนูฮาลาล', desc: 'เตือนตรงจุดเมื่อนอนดึกหรือขาดโปรตีน' },
      { icon: '🛡️', title: 'เกราะพฤติกรรม If-Then', desc: 'ตั้งกฎ “ถ้า… แล้วจะ…” ชนะสิ่งเร้าแล้วได้ XP' },
      { icon: '🆘', title: 'ปุ่มแดงหิวดึก SOS ทันที', desc: 'เปิดแอนิเมชันหายใจ 4-7-8 เบรกความอยาก' },
    ],
  },
  s4_food_water: {
    badge: 'บทที่ 4 / 9 · อาหาร & น้ำ',
    accent: AMBER,
    heading: 'บันทึกอาหาร AI & น้ำดื่ม',
    sub: 'ถ่ายรูปนับแคล 2 วิ + สูตรอิ่มไว GLP-1',
    layout: 'scroll',
    images: ['wahid-bioos-guide/mob_02_fasting.png'],
    panStart: 0.14,
    panEnd: 0.36,
    screenTag: '💧 แก้วน้ำฟิสิกส์ Davy 500 มล.',
    bullets: [
      { icon: '📷', title: 'ถ่ายรูปหรือพิมพ์เมนูให้ AI นับ', desc: 'แยกแคลอรี โปรตีน คาร์บ ไขมัน ให้อัตโนมัติ' },
      { icon: '⚡', title: 'ชิป “กินบ่อย” แตะ 1 ครั้งจบ', desc: 'บันทึกมื้อประจำซ้ำได้ทันทีไม่ต้องพิมพ์ใหม่' },
      { icon: '💧', title: 'ดื่มน้ำ 500 มล. ก่อนมื้อ 30 น.', desc: 'แตะ +250 / +500 มล. ลดแคลอรีอัตโนมัติ' },
      { icon: '🚶', title: 'เดินย่อย 15 นาทีหลังมื้อ', desc: 'กระตุ้น GLUT4 ดึงน้ำตาลเข้ากล้ามเนื้อทันที' },
    ],
  },
  s5_fasting_weekly: {
    badge: 'บทที่ 5 / 9 · ฟีเจอร์ใหม่ ⭐',
    accent: JADE,
    isNew: true,
    heading: 'จับเวลา IF & สรุป 7 วัน',
    sub: 'วงแหวนบอกระยะเผาไขมัน ซิงก์ทุกจอ',
    layout: 'scroll',
    images: ['wahid-bioos-guide/mob_02_fasting.png'],
    panStart: 0.72,
    panEnd: 0.96,
    screenTag: '⏳ Live IF Timer · โหมดเผาไขมัน',
    bullets: [
      { icon: '⏳', title: 'รองรับ IF 12–18 ชม. & ศีลอด', desc: 'กดเริ่มได้ทั้ง IF มาตรฐานและศีลอดซุนนะฮ์' },
      { icon: '🔥', title: 'บอกระยะเผาผลาญแบบเรียลไทม์', desc: 'ย่อยอาหาร → ไกลโคเจน → เผาไขมัน (Lipolysis)' },
      { icon: '🔄', title: 'ซิงก์ข้ามคอมพิวเตอร์ ↔ มือถือ', desc: 'กดเริ่มบนมือถือ ไปดูวงแหวนต่อบนคอมฯ ได้' },
      { icon: '📅', title: 'สรุป 7 วันล่าสุดครบทุกตัวเลข', desc: 'วันบันทึก · แคลเฉลี่ย · โปรตีนถึง · ก้าวเฉลี่ย' },
    ],
  },
  s6_workout_3d: {
    badge: 'บทที่ 6 / 9 · เวท 3D 18 ท่า',
    accent: CYAN,
    heading: 'ท่าเวท 3D ถนอมข้อเข่า',
    sub: 'ครบ 3 เฟส 18 ท่า · ฝึกตามอวาตาร์ได้เลย',
    layout: 'scroll',
    images: ['wahid-bioos-guide/mob_05_move.png'],
    panStart: 0.22,
    panEnd: 0.64,
    screenTag: '🏋️ Phase 1–3 · Chair Squat 3D',
    bullets: [
      { icon: '🦵', title: 'ออกแบบเฉพาะเพื่อถนอมข้อเข่า', desc: 'เลือก Phase 1 / 2 / 3 สลับดู 3D หรือ 2D ได้' },
      { icon: '🎮', title: 'โหมดฝึกนับเซ็ต & พักอัตโนมัติ', desc: 'แตะนับครั้งตามจังหวะ 3D พร้อมพลุฉลองจบเซ็ต' },
      { icon: '🚶', title: 'ซิงก์ก้าวเดิน REDMI Watch 6', desc: 'ติดตามก้าวเดิน Zone 2 และ NEAT ครบ 7 วัน' },
      { icon: '🗑️', title: 'บันทึกและแก้ไขรายการง่าย', desc: 'กด + เดินย่อย 15 น. หรือลบรายการผิดได้ทันที' },
    ],
  },
  s7_body_whtr: {
    badge: 'บทที่ 7 / 9 · S400 & WHtR ⭐',
    accent: CORAL,
    isNew: true,
    heading: 'S400 · WHtR · Hall Model',
    sub: 'วัดไขมันช่องท้อง & ตรวจจับจุดตัน',
    layout: 'scroll',
    images: ['wahid-bioos-guide/mob_04_whtr_weekly.png'],
    panStart: 0.18,
    panEnd: 0.82,
    screenTag: '📏 WHtR & พยากรณ์ Hall/MATADOR',
    bullets: [
      { icon: '⚖️', title: 'ชั่ง Xiaomi S400 เข้าอัตโนมัติ', desc: 'รับค่าน้ำหนัก BMI ไขมัน และกล้ามเนื้อครบ' },
      { icon: '📏', title: 'ใหม่! มาตรวัดรอบเอว WHtR', desc: 'รอบเอว ÷ ส่วนสูง เป้า < 0.50 ลดไขมันพุง' },
      { icon: '🔬', title: 'Hall / NIDDK & MATADOR', desc: 'ตัดความแกว่งน้ำ EWMA + แนะนำช่วงพักไดเอต' },
      { icon: '🦵', title: 'คำนวณแรงกดข้อเข่าที่ลดลง', desc: 'ลด 1 กก. ช่วยลดแรงกระแทกเข่า 4 กก./ก้าว' },
    ],
  },
  s8_mobile_android: {
    badge: 'บทที่ 8 / 9 · แอป Android',
    accent: JADE,
    heading: 'แถบชั้นเดียว สลับได้ 3 แบบ',
    sub: 'ไม่ซ้อนกับบาร์แอป Android · จอโล่งเต็มตา',
    layout: 'dual',
    images: ['wahid-bioos-guide/mob_01_today.png', 'wahid-bioos-guide/mob_05_move.png'],
    screenTag: '⇄ แถบบน · ปุ่มลอย · แถบล่าง',
    bullets: [
      { icon: '⬆️', title: 'ค่าเริ่มต้นแถบบนชั้นเดียว', desc: 'ไม่ชนกับแถบเมนูด้านล่างของแอป Android' },
      { icon: '🫧', title: 'ปุ่ม ⇄ พับเป็นปุ่มลอยได้ใน 1 แตะ', desc: 'ซ่อนแถบทั้งหมดให้พื้นที่ดูข้อมูลกว้างสุด' },
      { icon: '🏋️', title: 'อวาตาร์ 3D ลื่นเต็มจอแนวตั้ง', desc: 'หมุนดูท่า 360° และกดนับเซ็ตด้วยมือเดียว' },
      { icon: '🔄', title: 'ฟีเจอร์ครบเท่าคอมพิวเตอร์ 100%', desc: 'IF Timer · WHtR · AI Coach · สรุป 7 วัน' },
    ],
  },
  s9_export_settings: {
    badge: 'บทที่ 9 / 9 · Export & ตั้งค่า ⭐',
    accent: AMBER,
    isNew: true,
    heading: 'Export CSV & รายงานแพทย์',
    sub: 'เก็บประวัติระยะยาว + โทรเตือนอัตโนมัติ',
    layout: 'scroll',
    images: ['wahid-bioos-guide/mob_06_plan.png'],
    panStart: 0.34,
    panEnd: 0.74,
    screenTag: '📥 Export CSV · รายงานแพทย์ PDF',
    bullets: [
      { icon: '📊', title: 'โหลด CSV ภาษาไทยเปิด Excel', desc: 'แยกหมวดน้ำหนัก อาหาร ออกกำลัง และนิสัย' },
      { icon: '🖨️', title: 'พิมพ์รายงานสุขภาพพบแพทย์', desc: 'สรุป BMI · WHtR · TDEE · การนอน เป็น PDF' },
      { icon: '✈️', title: 'ส่งสรุปเข้า Telegram ใน 1 แตะ', desc: 'ตั้งเตือนชั่งน้ำหนัก น้ำดื่ม และเข้านอนได้ครบ' },
      { icon: '⚙️', title: 'ศูนย์ตั้งค่าขั้นสูง & สำรอง JSON', desc: 'ปรับกฎ AI 9 ข้อและบุคลิกผู้ช่วยได้ตลอด 24 ชม.' },
    ],
  },
};

const GiantBulletCard: React.FC<{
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
        padding: '22px 26px',
        height: 222,
        borderRadius: 28,
        background: PANEL_BG,
        border: `2px solid ${accent}55`,
        boxShadow: `0 14px 36px rgba(0, 0, 0, 0.45), inset 0 1px 0 rgba(255,255,255,0.06)`,
        opacity: op,
        transform: `translateY(${(1 - p) * 28}px) scale(${0.96 + p * 0.04})`,
      }}
    >
      <div
        style={{
          width: 88,
          height: 88,
          borderRadius: 22,
          background: `${accent}24`,
          border: `2px solid ${accent}66`,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          fontSize: 44,
          flexShrink: 0,
        }}
      >
        {item.icon}
      </div>
      <div style={{ minWidth: 0, flex: 1 }}>
        <div
          style={{
            fontFamily: THAI_FONT_FAMILY,
            fontSize: 41,
            fontWeight: 700,
            color: INK,
            lineHeight: 1.34,
            paddingTop: 4,
            paddingBottom: 2,
          }}
        >
          {item.title}
        </div>
        <div
          style={{
            fontFamily: THAI_FONT_FAMILY,
            fontSize: 31,
            fontWeight: 400,
            color: INK_SOFT,
            lineHeight: 1.38,
            marginTop: 4,
          }}
        >
          {item.desc}
        </div>
      </div>
    </div>
  );
};

const VerticalSceneView: React.FC<{
  scene: BioOsScene;
  index: number;
  totalScenes: number;
}> = ({ scene, index, totalScenes }) => {
  const localFrame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const spec = MOBILE_SPECS[scene.id] || MOBILE_SPECS.s1_intro;
  const dur = Math.max(60, scene.durationFrames);

  const headSpring = spring({ fps, frame: localFrame, config: { damping: 18, stiffness: 120 } });
  const stageSpring = spring({ fps, frame: Math.max(0, localFrame - 4), config: { damping: 16, stiffness: 110 } });
  const tr = transitionStyle(localFrame, dur, 'fade', fps);
  const overallPct = ((index + Math.min(1, localFrame / dur)) / Math.max(1, totalScenes)) * 100;

  // Split 4 bullets cleanly into 2 giant-font pages so every Thai word is huge on phones
  const splitFrame = Math.round(dur * 0.48);
  const isPhase2 = localFrame >= splitFrame;
  const activeBullets = isPhase2 ? spec.bullets.slice(2, 4) : spec.bullets.slice(0, 2);
  const phaseFrame = isPhase2 ? localFrame - splitFrame : Math.max(0, localFrame - 6);

  // Smooth vertical scroll inside 984x704 showcase frame (780x1688 -> rendered 984x2129 => 1425px travel)
  const panStart = spec.panStart ?? 0;
  const panEnd = spec.panEnd ?? 0.18;
  const scrollFrac = interpolate(localFrame, [10, Math.max(20, dur - 12)], [panStart, panEnd], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });
  const scrollPx = Math.round(scrollFrac * 1400);

  return (
    <AbsoluteFill style={{ ...tr }}>
      {/* Deep bio-telemetry radial glow */}
      <div
        style={{
          position: 'absolute',
          inset: 0,
          background: `radial-gradient(ellipse 85% 42% at 50% 24%, ${spec.accent}24 0%, transparent 68%), radial-gradient(ellipse 75% 40% at 50% 84%, rgba(56,189,248,0.14) 0%, transparent 65%), ${BG_DARK}`,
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
              lineHeight: 1.32,
            }}
          >
            {spec.badge}
          </div>
          {spec.isNew && (
            <div
              style={{
                padding: '10px 18px',
                borderRadius: 999,
                background: 'rgba(245,166,35,0.22)',
                border: `2px solid ${AMBER}`,
                fontFamily: THAI_FONT_FAMILY,
                fontSize: 24,
                fontWeight: 700,
                color: '#FDE68A',
                lineHeight: 1.32,
              }}
            >
              NEW
            </div>
          )}
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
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
                background: `linear-gradient(90deg, ${JADE}, ${CYAN})`,
              }}
            />
          </div>
        </div>
      </div>

      {/* Big Readable Heading + Subheading */}
      <div
        style={{
          position: 'absolute',
          top: 132,
          left: 48,
          right: 48,
          opacity: interpolate(localFrame, [0, 12], [0, 1], { extrapolateRight: 'clamp' }),
          transform: `translateY(${(1 - headSpring) * 20}px)`,
        }}
      >
        <div
          style={{
            fontFamily: THAI_FONT_FAMILY,
            fontSize: 56,
            fontWeight: 700,
            color: INK,
            lineHeight: 1.34,
            paddingTop: 6,
            paddingBottom: 4,
          }}
        >
          {spec.heading}
        </div>
        <div
          style={{
            fontFamily: THAI_FONT_FAMILY,
            fontSize: 33,
            fontWeight: 700,
            color: spec.accent,
            lineHeight: 1.38,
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
          opacity: interpolate(localFrame, [0, 10], [0, 1], { extrapolateRight: 'clamp' }),
          transform: `translateY(${(1 - stageSpring) * 26}px) scale(${0.96 + stageSpring * 0.04})`,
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
                transform: `translateY(-${scrollPx}px)`,
              }}
            />
            {/* Soft top & bottom fade + clear corner label */}
            <div
              style={{
                position: 'absolute',
                left: 0,
                right: 0,
                bottom: 0,
                height: 110,
                background: 'linear-gradient(to top, rgba(5,10,18,0.92), transparent)',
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
                background: 'rgba(6, 12, 22, 0.9)',
                border: `1.5px solid ${spec.accent}77`,
                fontFamily: THAI_FONT_FAMILY,
                fontSize: 27,
                fontWeight: 700,
                color: INK,
                lineHeight: 1.32,
              }}
            >
              {spec.screenTag}
            </div>
          </div>
        ) : (
          /* Dual Side-by-Side Phones for Chapter 8 (Android Single-Layer Bar) */
          <div
            style={{
              width: '100%',
              height: '100%',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 26,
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
                    border: `2.5px solid ${i === 0 ? spec.accent : 'rgba(56,189,248,0.55)'}`,
                    boxShadow: `0 24px 56px rgba(0,0,0,0.6), 0 0 36px ${spec.accent}20`,
                    transform: `translateY(${(1 - phSpring) * 32}px)`,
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
        {/* Phase indicator bar */}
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
              lineHeight: 1.3,
            }}
          >
            {isPhase2 ? '✨ จุดสำคัญ (3–4 / 4)' : '✨ จุดสำคัญ (1–2 / 4)'}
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
          <GiantBulletCard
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
        cues={(scene.subtitles || []) as never}
        wordBoundaries={(scene.wordBoundaries || []) as never}
        sceneSpeechStartSec={scene.speechStartSec || 0}
        accentColor={spec.accent}
        bottomOffset={116}
        theme="dark"
        fontSize={44}
      />
    </AbsoluteFill>
  );
};

export const WahidBioOsGuideVertical: React.FC<WahidBioOsGuideProps> = ({ scenes = [] }) => {
  const safeScenes = scenes.length ? scenes : DEFAULT_WAHID_BIOOS_PROPS.scenes || [];
  const cuts = safeScenes.slice(1).map((s) => s.startFrame);

  return (
    <AbsoluteFill style={{ backgroundColor: BG_DARK }}>
      <ThaiFontLoader />
      <ParticleField
        count={34}
        color={JADE}
        drift={18}
        size={3.5}
        opacity={0.3}
        bokehRatio={0.24}
        seed="bioos-vert-bg"
      />

      {safeScenes.map((scene, idx) => (
        <Sequence
          key={scene.id}
          from={scene.startFrame}
          durationInFrames={Math.max(60, scene.durationFrames)}
        >
          <VerticalSceneView scene={scene} index={idx} totalScenes={safeScenes.length} />
        </Sequence>
      ))}

      <LightLeakFlash at={cuts} durationFrames={14} color={JADE} secondaryColor={CYAN} intensity={0.46} />
      <FilmGrainVignette grain={0.025} vignette={0.36} vignetteColor="#030710" />
    </AbsoluteFill>
  );
};
