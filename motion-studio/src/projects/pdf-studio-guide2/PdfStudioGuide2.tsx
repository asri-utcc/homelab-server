import React from 'react';
import { AbsoluteFill, Easing, Img, Sequence, interpolate, spring, staticFile, useCurrentFrame, useVideoConfig } from 'remotion';
import { ThaiFontLoader, THAI_FONT_FAMILY } from '../../components/ThaiFontLoader';
import { FilmGrainVignette, KaraokeSubtitle, LightLeakFlash, ParticleField } from '../../components/fx';

export interface TimelineScene { id: string; title?: string; startSec: number; endSec: number; startFrame: number; endFrame?: number; durationFrames: number }
export interface PdfStudioGuide2Props {
  fps?: number; totalFrames?: number; scenes?: TimelineScene[];
  cues?: Array<{ text: string; highlight?: string; startFrame: number; endFrame: number }>;
}

const BG = '#0B1226';
const BRAND = '#E5484D';
const RING = '#FFC53D';
const clamp01 = { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' } as const;

type Rect = [number, number, number, number];
type Ring = { f: [number, number]; r: Rect };
type Tap = { f: number; x: number; y: number };
type Shot = { scene: string; img: string; f: [number, number]; rings?: Ring[]; taps?: Tap[]; zoom?: [number, number] };

const c = (r: Rect): [number, number] => [r[0] + r[2] / 2, r[1] + r[3] / 2];
const R = {
  homeBtn: [523, 236, 234, 57] as Rect, homeSearch: [562, 8, 420, 45] as Rect, homeSteps: [64, 150, 1152, 44] as Rect,
  homePop: [64, 485, 1152, 219] as Rect, searchDd: [642, 59, 340, 96] as Rect,
  sugFirst: [84, 314, 271, 92] as Rect, toolFiles: [64, 205, 607, 228] as Rect, toolOpts: [689, 205, 527, 202] as Rect,
  toolRun: [708, 334, 489, 56] as Rect, resCard: [689, 293, 527, 298] as Rect, resView: [981, 383, 82, 39] as Rect,
  resNext: [709, 444, 487, 89] as Rect, vaultList: [64, 355, 1152, 295] as Rect, wordPill: [1102, 16, 114, 30] as Rect,
  wordNotice: [64, 205, 607, 194] as Rect,
  docRibbon: [0, 54, 1280, 57] as Rect, docEditText: [290, 58, 86, 48] as Rect,
  docAddPage: [10, 166, 155, 38] as Rect, docSearch: [1210, 58, 58, 48] as Rect,
  docDoneDirty: [1105, 8, 160, 38] as Rect,
};

const SHOTS: Shot[] = [
  { scene: 's1_intro', img: 'd_home', f: [0, 1], rings: [{ f: [0.45, 0.8], r: R.homeBtn }, { f: [0.8, 1], r: R.homeSearch }], zoom: [1, 1.04] },
  { scene: 's2_pick', img: 'd_home', f: [0, 0.5], rings: [{ f: [0.08, 0.5], r: R.homeBtn }], taps: [{ f: 0.42, x: c(R.homeBtn)[0], y: c(R.homeBtn)[1] }] },
  { scene: 's2_pick', img: 'd_search', f: [0.5, 1], rings: [{ f: [0.6, 1], r: R.searchDd }], taps: [{ f: 0.95, x: 700, y: 100 }] },
  { scene: 's2b_tools', img: 'w_alltools', f: [0, 1], zoom: [1, 1.05] },
  { scene: 's3_work', img: 'd_suggest', f: [0, 0.38], rings: [{ f: [0.1, 0.38], r: R.sugFirst }], taps: [{ f: 0.34, x: c(R.sugFirst)[0], y: c(R.sugFirst)[1] }] },
  { scene: 's3_work', img: 'd_tool', f: [0.38, 1], rings: [{ f: [0.4, 0.62], r: R.toolFiles }, { f: [0.62, 0.78], r: R.toolOpts }, { f: [0.8, 1], r: R.toolRun }], taps: [{ f: 0.9, x: c(R.toolRun)[0], y: c(R.toolRun)[1] }] },
  { scene: 's4_result', img: 'd_result', f: [0, 0.28], rings: [{ f: [0.04, 0.28], r: R.resView }], taps: [{ f: 0.24, x: c(R.resView)[0], y: c(R.resView)[1] }] },
  { scene: 's4_result', img: 'd_doc_workspace', f: [0.28, 1], rings: [{ f: [0.56, 0.96], r: R.docAddPage }], zoom: [1, 1.03] },
  { scene: 's4b_editor', img: 'd_doc_edit_text', f: [0, 0.48], rings: [{ f: [0.04, 0.32], r: R.docEditText }], taps: [{ f: 0.14, x: c(R.docEditText)[0], y: c(R.docEditText)[1] }], zoom: [1, 1.03] },
  { scene: 's4b_editor', img: 'd_doc_annotated', f: [0.48, 1], rings: [{ f: [0.5, 0.68], r: R.docRibbon }, { f: [0.68, 0.82], r: R.docSearch }, { f: [0.82, 1], r: R.docDoneDirty }], taps: [{ f: 0.92, x: c(R.docDoneDirty)[0], y: c(R.docDoneDirty)[1] }] },
  { scene: 's5_vault', img: 'd_vault', f: [0, 1], rings: [{ f: [0.08, 0.62], r: R.vaultList }], zoom: [1, 1.03] },
  { scene: 's7_offload', img: 'w_word', f: [0, 0.45], rings: [{ f: [0.1, 0.45], r: R.wordPill }] },
];

const LABELS: Record<string, string> = {
  s1_intro: 'PDF STUDIO · อัปเดตใหม่', s2_pick: 'STEP 1 · เลือกไฟล์', s2b_tools: 'เครื่องมือทั้งหมด', s3_work: 'STEP 2 · เลือกงาน',
  s4_result: 'STEP 3 · เอกสารเต็มจอ', s4b_editor: 'แก้ไขครบในหน้าเดียว', s5_vault: 'ไฟล์ของฉัน', s6_mobile: 'ใช้บนมือถือ', s7_offload: 'แปลงไฟล์ผ่านลูกข่าย', s8_outro: 'พร้อมใช้งานแล้ว',
};

// Desktop frame: 1280x720 css screenshot scaled into the canvas
const FW = 1700, FH = 956, FX = (1920 - FW) / 2, FY = 14, S = FW / 1280;

const HighlightRing: React.FC<{ a: number; b: number; r: Rect }> = ({ a, b, r }) => {
  const frame = useCurrentFrame();
  if (frame < a - 2 || frame > b + 8) return null;
  const o = interpolate(frame, [a, a + 6, b - 4, b + 6], [0, 1, 1, 0], clamp01);
  const pulse = 1 + Math.sin((frame - a) / 5) * 0.01;
  return (
    <div style={{ position: 'absolute', left: r[0] - 5, top: r[1] - 5, width: r[2] + 10, height: r[3] + 10, borderRadius: 14, border: `4px solid ${RING}`,
      boxShadow: `0 0 0 2000px rgba(8,12,28,${0.12 * o}), 0 0 22px ${RING}`, opacity: o, transform: `scale(${pulse})` }} />
  );
};

const Pointer: React.FC<{ t: number; x: number; y: number }> = ({ t, x, y }) => {
  const frame = useCurrentFrame();
  if (frame < t - 30 || frame > t + 24) return null;
  const tr = interpolate(frame, [t - 28, t - 3], [0, 1], { ...clamp01, easing: Easing.out(Easing.cubic) });
  const px = x + (1 - tr) * 150, py = y + (1 - tr) * 200;
  const press = interpolate(frame, [t - 2, t + 2, t + 8], [1, 0.82, 1], clamp01);
  const op = interpolate(frame, [t - 28, t - 20, t + 14, t + 24], [0, 1, 1, 0], clamp01);
  const rp = interpolate(frame, [t, t + 22], [0, 1], clamp01);
  return (
    <>
      {frame >= t && <div style={{ position: 'absolute', left: x - 60 * rp - 10, top: y - 60 * rp - 10, width: 120 * rp + 20, height: 120 * rp + 20, borderRadius: '50%', border: `6px solid ${BRAND}`, opacity: (1 - rp) * 0.85 }} />}
      <svg width="52" height="62" viewBox="0 0 24 28" style={{ position: 'absolute', left: px - 3, top: py - 2, opacity: op, transform: `scale(${press})`, transformOrigin: '3px 2px', filter: 'drop-shadow(0 4px 6px rgba(0,0,0,0.35))' }}>
        <path d="M4 2 L4 22 L9 17.5 L12.5 25 L16 23.5 L12.6 16.2 L19.5 16 Z" fill="#fff" stroke="#0F172A" strokeWidth="1.5" strokeLinejoin="round" />
      </svg>
    </>
  );
};

const DesktopShot: React.FC<{ shot: Shot; sc: TimelineScene; fps: number }> = ({ shot, sc }) => {
  const frame = useCurrentFrame();
  const a = sc.startFrame + shot.f[0] * sc.durationFrames;
  const b = sc.startFrame + shot.f[1] * sc.durationFrames;
  if (frame < a || frame > b + 10) return null;
  const fadeIn = interpolate(frame, [a, a + 9], [0, 1], clamp01);
  const z = shot.zoom ? interpolate(frame, [a, b], shot.zoom, { ...clamp01, easing: Easing.inOut(Easing.cubic) }) : 1;
  const at = (f: number) => sc.startFrame + f * sc.durationFrames;
  return (
    <div style={{ position: 'absolute', left: FX, top: FY, width: FW, height: FH, borderRadius: 18, overflow: 'hidden', opacity: fadeIn, background: '#F5F6F8', boxShadow: '0 24px 70px rgba(0,0,0,0.55)', border: '2px solid rgba(255,255,255,0.18)' }}>
      <div style={{ position: 'absolute', left: 0, top: 0, width: 1280, height: 720, transform: `scale(${S * z})`, transformOrigin: '0 0' }}>
        <Img src={staticFile(`pdf-studio-guide2/${shot.img}.png`)} style={{ width: 1280, height: 720, display: 'block' }} />
        {(shot.rings || []).map((r, i) => <HighlightRing key={i} a={at(r.f[0])} b={at(r.f[1])} r={r.r} />)}
        {(shot.taps || []).map((t, i) => <Pointer key={i} t={at(t.f)} x={t.x} y={t.y} />)}
      </div>
    </div>
  );
};

const Offload: React.FC<{ sc: TimelineScene; fps: number }> = ({ sc, fps }) => {
  const frame = useCurrentFrame();
  const from = sc.startFrame + 0.45 * sc.durationFrames;
  const endFrame = sc.endFrame ?? (sc.startFrame + sc.durationFrames);
  const local = frame - from;
  if (local < -2 || frame > endFrame + 10) return null;
  const fade = interpolate(local, [0, 10], [0, 1], clamp01);
  const pop = (d: number) => spring({ fps, frame: Math.max(0, local - d), config: { damping: 15, stiffness: 140 } });
  const box = (p: number): React.CSSProperties => ({ opacity: p, transform: `translateY(${interpolate(p, [0, 1], [30, 0])}px) scale(${interpolate(p, [0, 1], [0.92, 1])})` });
  const lbl: React.CSSProperties = { fontFamily: THAI_FONT_FAMILY, fontWeight: 700, color: '#fff', lineHeight: 1.45, textAlign: 'center' };
  return (
    <div style={{ position: 'absolute', left: FX, top: FY, width: FW, height: FH, borderRadius: 18, opacity: fade, background: 'linear-gradient(135deg,#0F172A,#1E293B)', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 36, border: '2px solid rgba(255,255,255,0.18)' }}>
      <div style={{ ...box(pop(0)), background: 'rgba(255,255,255,0.08)', border: '2px solid rgba(255,255,255,0.22)', borderRadius: 30, padding: '36px 44px' }}>
        <div style={{ ...lbl, fontSize: 64 }}>📕</div><div style={{ ...lbl, fontSize: 40 }}>ไฟล์ของนายท่าน</div>
      </div>
      <div style={{ ...box(pop(10)), ...lbl, fontSize: 80, color: RING }}>➜</div>
      <div style={{ ...box(pop(18)), background: 'linear-gradient(135deg,rgba(229,72,77,0.34),rgba(229,72,77,0.12))', border: `2px solid ${BRAND}`, borderRadius: 30, padding: '36px 44px' }}>
        <div style={{ ...lbl, fontSize: 64 }}>🖥️</div><div style={{ ...lbl, fontSize: 40 }}>เครื่องลูกข่าย</div>
        <div style={{ ...lbl, fontSize: 28, fontWeight: 400, color: 'rgba(255,255,255,0.8)' }}>ช่วยแปลงเบื้องหลัง</div>
      </div>
      <div style={{ ...box(pop(28)), ...lbl, fontSize: 80, color: RING }}>➜</div>
      <div style={{ ...box(pop(36)), display: 'flex', flexDirection: 'column', gap: 16 }}>
        {['📘 Word', '📗 Excel', '📽️ PowerPoint', '📄 PDF/A'].map((t) => (
          <div key={t} style={{ ...lbl, fontSize: 34, background: 'rgba(74,222,128,0.16)', border: '2px solid #4ADE80', borderRadius: 22, padding: '10px 36px' }}>{t}</div>
        ))}
      </div>
    </div>
  );
};

const PHONES: Array<{ img: string; at: number; rings: Ring[]; tap: Tap }> = [
  { img: 'm_home', at: 0.03, rings: [{ f: [0.18, 0.4], r: [100, 289, 199, 50] }], tap: { f: 0.36, x: 200, y: 314 } },
  { img: 'm_tool', at: 0.3, rings: [{ f: [0.45, 0.7], r: [12, 352, 376, 248] }], tap: { f: 0.62, x: 200, y: 470 } },
  { img: 'm_result', at: 0.55, rings: [{ f: [0.7, 0.95], r: [12, 499, 376, 313] }], tap: { f: 0.9, x: 194, y: 615 } },
];
const PS = 1.05, PW = 400 * PS, PH = 860 * PS;

const MobileScene: React.FC<{ sc: TimelineScene; fps: number }> = ({ sc, fps }) => {
  const frame = useCurrentFrame();
  const endFrame = sc.endFrame ?? (sc.startFrame + sc.durationFrames);
  if (frame < sc.startFrame || frame > endFrame + 10) return null;
  const at = (f: number) => sc.startFrame + f * sc.durationFrames;
  return (
    <>
      {PHONES.map((p, i) => {
        const pr = spring({ fps, frame: Math.max(0, frame - at(p.at)), config: { damping: 14, stiffness: 110 } });
        const left = 960 + (i - 1) * 520 - (PW + 24) / 2;
        return (
          <div key={i} style={{ position: 'absolute', left, top: 22 + interpolate(pr, [0, 1], [120, 0]), width: PW + 24, height: PH + 24, borderRadius: 52, background: '#020617', border: '2px solid rgba(255,255,255,0.25)', boxShadow: '0 30px 80px rgba(0,0,0,0.55), 0 0 60px rgba(229,72,77,0.2)', opacity: pr }}>
            <div style={{ position: 'absolute', left: 12, top: 12, width: PW, height: PH, borderRadius: 40, overflow: 'hidden', background: '#F5F6F8' }}>
              <div style={{ position: 'absolute', left: 0, top: 0, width: 400, height: 860, transform: `scale(${PS})`, transformOrigin: '0 0' }}>
                <Img src={staticFile(`pdf-studio-guide2/${p.img}.png`)} style={{ width: 400, height: 860, display: 'block' }} />
                {p.rings.map((r, k) => <HighlightRing key={k} a={at(r.f[0])} b={at(r.f[1])} r={r.r} />)}
                <Pointer t={at(p.tap.f)} x={p.tap.x} y={p.tap.y} />
              </div>
            </div>
          </div>
        );
      })}
    </>
  );
};

const Outro: React.FC<{ sc: TimelineScene; fps: number }> = ({ sc, fps }) => {
  const frame = useCurrentFrame();
  const local = frame - sc.startFrame;
  if (local < -2) return null;
  const pop = (d: number) => spring({ fps, frame: Math.max(0, local - d), config: { damping: 14, stiffness: 120 } });
  const chip = (n: string, t: string, d: number) => (
    <div style={{ opacity: pop(d), transform: `translateY(${interpolate(pop(d), [0, 1], [40, 0])}px)`, background: 'rgba(255,255,255,0.1)', border: '2px solid rgba(255,255,255,0.3)', borderRadius: 28, padding: '22px 40px', display: 'flex', alignItems: 'center', gap: 20 }}>
      <div style={{ width: 62, height: 62, borderRadius: '50%', background: BRAND, color: '#fff', fontFamily: THAI_FONT_FAMILY, fontWeight: 700, fontSize: 38, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>{n}</div>
      <div style={{ fontFamily: THAI_FONT_FAMILY, fontWeight: 700, fontSize: 46, color: '#fff', lineHeight: 1.45 }}>{t}</div>
    </div>
  );
  return (
    <AbsoluteFill style={{ alignItems: 'center', justifyContent: 'center', gap: 40, paddingBottom: 90 }}>
      <div style={{ fontFamily: THAI_FONT_FAMILY, fontWeight: 700, fontSize: 96, color: RING, lineHeight: 1.45, opacity: pop(0) }}>📄 PDF Studio</div>
      <div style={{ display: 'flex', gap: 34 }}>{chip('1', 'เลือกไฟล์', 6)}{chip('2', 'เลือกงาน', 14)}{chip('3', 'แก้ไขเต็มจอ / โหลด', 22)}</div>
      <div style={{ opacity: pop(40), transform: `scale(${interpolate(pop(40), [0, 1], [0.7, 1])})`, background: 'linear-gradient(135deg,#fff,#FFE8B6)', color: '#0F172A', fontFamily: THAI_FONT_FAMILY, fontWeight: 700, fontSize: 56, lineHeight: 1.45, padding: '14px 56px', borderRadius: 999, boxShadow: '0 18px 44px rgba(255,197,61,0.45)' }}>เปิดใช้ได้เลยที่ /pdf</div>
    </AbsoluteFill>
  );
};

const LabelPill: React.FC<{ sc: TimelineScene; fps: number }> = ({ sc, fps }) => {
  const frame = useCurrentFrame();
  const p = spring({ fps, frame, config: { damping: 14, stiffness: 150 } });
  return (
    <div style={{ position: 'absolute', left: 40, bottom: 26, opacity: p, transform: `translateX(${interpolate(p, [0, 1], [-60, 0])}px)`, background: BRAND, color: '#fff', fontFamily: THAI_FONT_FAMILY, fontWeight: 700, fontSize: 30, lineHeight: 1.45, padding: '8px 26px', borderRadius: 999, border: '3px solid rgba(255,255,255,0.9)', boxShadow: '0 10px 26px rgba(229,72,77,0.4)', whiteSpace: 'nowrap' }}>
      {LABELS[sc.id] || ''}
    </div>
  );
};

export const PdfStudioGuide2: React.FC<PdfStudioGuide2Props> = ({ scenes = [], cues = [] }) => {
  const { fps } = useVideoConfig();
  const byId = (id: string) => scenes.find((s) => s.id === id);
  const mobile = byId('s6_mobile'); const off = byId('s7_offload'); const outro = byId('s8_outro');
  return (
    <AbsoluteFill style={{ backgroundColor: BG }}>
      <ThaiFontLoader />
      <AbsoluteFill style={{ background: 'radial-gradient(circle at 50% 60%, rgba(229,72,77,0.26) 0%, rgba(11,18,38,0) 58%), linear-gradient(180deg,#0B1226 0%,#14213F 100%)' }} />
      <ParticleField count={40} color="#FFB4B6" size={4} opacity={0.35} />
      {SHOTS.map((s, i) => { const sc = byId(s.scene); return sc ? <DesktopShot key={i} shot={s} sc={sc} fps={fps} /> : null; })}
      {off && <Offload sc={off} fps={fps} />}
      {mobile && <MobileScene sc={mobile} fps={fps} />}
      {outro && <Outro sc={outro} fps={fps} />}
      {scenes.map((sc) => (
        <Sequence key={sc.id} from={sc.startFrame} durationInFrames={Math.max(1, sc.durationFrames)}><LabelPill sc={sc} fps={fps} /></Sequence>
      ))}
      <LightLeakFlash at={scenes.slice(1).map((s) => s.startFrame)} color="#FFB4B6" secondaryColor={BRAND} intensity={0.45} />
      <KaraokeSubtitle cues={cues} accentColor={RING} bottomOffset={26} theme="dark" fontSize={40} />
      <FilmGrainVignette grain={0.03} vignette={0.3} />
    </AbsoluteFill>
  );
};
