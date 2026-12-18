/**
 * Real-Footage × Blender 3D Cutaway Documentary (v2):
 *   "ใต้พื้นลานกะอ์บะฮ์ มีอะไรอยู่? — เส้นทางของน้ำซัมซัม"
 *
 * Upgraded Level-B Architecture:
 *   - True 1:1 Meter Blender 4.3 EEVEE Next 3D Master Set rendered on Homelab Worker Nodes
 *     (geographically exact Kaaba Door / Hajar al-Aswad / Hijr Ismail / Maqam Ibrahim / 20m Zamzam).
 *   - Calibrated Real-Footage Match-Cut Portal expanding directly out of the eastern Mataf target
 *     (765, 1390) into continuous 3D camera descent (zero flash cuts between s2 -> s3 -> s4!).
 *   - True Linear 1:1 Depth Gauge HUD + Torn-Parchment Documentary Callouts + 360° Horizontal
 *     Compass Fissure Labels (Hajar al-Aswad / Abu Qubays & Safa / Marwah).
 *   - Calibrated Scene 5 Payoff pointers (photo3 spigot vs photo6 wall tap sign).
 *   - Historically faithful Scene 6 (barren Wadi Ibrahim for Hajar & Ismail AS -> Jurhum burial ->
 *     Abdul Muttalib stone wellhead) & Scene 7 (Qubbat Zamzam -> 1964 basement -> 2010 Kudai).
 *   - Clean CC BY attribution bar shown only on scenes containing real Wikimedia Commons assets.
 */
import React from 'react';
import { AbsoluteFill, Img, OffthreadVideo, Sequence, interpolate, staticFile, useCurrentFrame, useVideoConfig } from 'remotion';
import { ThaiFontLoader, THAI_FONT_FAMILY } from '../../components/ThaiFontLoader';
import { ArabicText } from '../../components/fx';
import { CornerWatermark } from '../../components/CornerWatermark';
import {
  DIO,
  DioramaCaption,
  DioramaSeriesTag,
  clamp01,
  easeInOutCubic,
  easeOutBack,
  easeOutCubic,
  prog,
} from '../../components/diorama/engine';
import { ArchivalPolaroid, DepthGaugeHUD, EraTimelineRibbon, PaperNote } from './ZamzamStages';
import rawScript from './script.json';

// ============================================================================
// PROPS & TIMELINE TYPES
// ============================================================================

interface Cue {
  text: string;
  highlight?: string;
  startFrame: number;
  endFrame: number;
}

interface TLScene {
  id: string;
  title?: string;
  source?: string;
  startFrame: number;
  endFrame: number;
  cues?: Cue[];
}

export interface ZamzamBeneathProps {
  fps: number;
  totalFrames: number;
  scenes: TLScene[];
  cues: Cue[];
}

function buildDefaultProps(): ZamzamBeneathProps {
  const fps = 30;
  let cursor = 0;
  const scenes: TLScene[] = [];
  const cues: Cue[] = [];
  for (const sc of rawScript.scenes as Array<{
    id: string;
    title?: string;
    source?: string;
    narration: string;
    subtitles: Array<{ text: string; highlight?: string }>;
  }>) {
    const dur = Math.round((sc.narration.length / 13) * fps) + 20;
    const sceneCues: Cue[] = [];
    let c = cursor + 6;
    const per = Math.floor((dur - 10) / sc.subtitles.length);
    for (const s of sc.subtitles) {
      sceneCues.push({ text: s.text, highlight: s.highlight, startFrame: c, endFrame: c + per });
      c += per;
    }
    cues.push(...sceneCues);
    scenes.push({ id: sc.id, title: sc.title, source: sc.source, startFrame: cursor, endFrame: cursor + dur, cues: sceneCues });
    cursor += dur;
  }
  return { fps, totalFrames: cursor + 45, scenes, cues };
}

export const DEFAULT_ZAMZAM_PROPS: ZamzamBeneathProps = buildDefaultProps();

function getCueStarts(scene: TLScene): number[] {
  return (scene.cues || []).map((c) => c.startFrame - scene.startFrame);
}

// ============================================================================
// MAIN COMPOSITION v2 (BLENDER 3D MASTER + REAL FOOTAGE MATCH-CUT)
// ============================================================================

export const ZamzamBeneath: React.FC<Partial<ZamzamBeneathProps>> = (props) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const scenes = props.scenes && props.scenes.length > 0 ? props.scenes : DEFAULT_ZAMZAM_PROPS.scenes;
  const cues = props.cues && props.cues.length > 0 ? props.cues : DEFAULT_ZAMZAM_PROPS.cues;

  let idx = scenes.findIndex((s) => frame >= s.startFrame && frame < s.endFrame);
  if (idx === -1) idx = frame < scenes[0].startFrame ? 0 : scenes.length - 1;
  const scene = scenes[idx];
  const lf = Math.max(0, frame - scene.startFrame);
  const dur = Math.max(30, scene.endFrame - scene.startFrame);
  const starts = getCueStarts(scene);
  const cue = (i: number, fb: number) => starts[Math.min(Math.max(0, i), Math.max(0, starts.length - 1))] ?? fb;

  // Soft parchment cross-flash ONLY between distinct editorial chapters (NEVER between s2->s3->s4!)
  const flashAt = [scenes[4]?.startFrame, scenes[5]?.startFrame, scenes[7]?.startFrame].filter(
    (v): v is number => typeof v === 'number',
  );
  let paperFlash = 0;
  for (const t of flashAt) {
    const d = Math.abs(frame - t);
    if (d < 7) paperFlash = Math.max(paperFlash, 0.72 * (1 - d / 7));
  }

  // --------------------------------------------------------------------------
  // SCENE 1 & 2: CALIBRATED REAL FOOTAGE + TRUE PORTAL MATCH-CUT FROM (765, 1390)
  // --------------------------------------------------------------------------
  const inRealHookOrPortal = scene.id === 's1_hook' || scene.id === 's2_portal';
  const hookZoom =
    scene.id === 's1_hook'
      ? 1.0 + 0.06 * easeInOutCubic(prog(lf, 0, dur))
      : 1.06 + 1.55 * easeInOutCubic(prog(lf, 0, 68));

  // Calibrated pixel anchors on hook_tawaf.mp4 (startFrom=120 steady framing):
  //   Kaaba Gold Door base = (440, 1340), Eastern Mataf Zamzam position = (765, 1390)
  const DOOR_PT: [number, number] = [440, 1340];
  const ZAMZAM_PT: [number, number] = [765, 1390];

  const targetReveal =
    scene.id === 's1_hook'
      ? easeOutBack(prog(lf, cue(2, Math.round(dur * 0.35)), 18), 1.45)
      : scene.id === 's2_portal'
        ? 1 - easeInOutCubic(prog(lf, 18, 22))
        : 0;

  const portalExpand = scene.id === 's2_portal' ? easeInOutCubic(prog(lf, 14, 54)) : 0;
  const portalRadius = interpolate(portalExpand, [0, 1], [0, 1980], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });

  // --------------------------------------------------------------------------
  // SCENE 3 & 4: LIVE LINEAR DEPTH METER (SYNCED TO BLENDER 3D CAMERA DESCENT)
  // --------------------------------------------------------------------------
  const liveDepth =
    scene.id === 's3_layers'
      ? interpolate(
          lf,
          [0, 110, 220, 360, 520, 640, dur],
          [0.0, 2.7, 3.2, 13.5, 19.0, 27.5, 30.0],
          { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' },
        )
      : scene.id === 's4_core'
        ? interpolate(
            lf,
            [0, 480, 600, dur],
            [26.5, 25.5, 18.5, 15.0],
            { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' },
          )
        : 0;

  // --------------------------------------------------------------------------
  // SCENE 5: REAL PAYOFF (photo3 Zamzam cooler -> photo6 wall taps)
  // --------------------------------------------------------------------------
  const s5SwitchFrame = Math.round(dur * 0.48);
  const s5Cross = scene.id === 's5_payoff' ? easeInOutCubic(prog(lf, s5SwitchFrame, 20)) : 0;

  // --------------------------------------------------------------------------
  // SCENE 6 & 7: CONTINUOUS ERA TIMELINE INDEX (0..5)
  // --------------------------------------------------------------------------
  const isTimelineScene = scene.id === 's6_history_early' || scene.id === 's7_history_modern';
  let eraIndex = 0;
  if (scene.id === 's6_history_early') {
    const cJurhum = cue(2, 255);
    const cAbdul = cue(3, 345);
    if (lf < cJurhum) {
      eraIndex = interpolate(lf, [cJurhum - 24, cJurhum], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });
    } else if (lf < cAbdul) {
      eraIndex = 1 + interpolate(lf, [cAbdul - 24, cAbdul], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });
    } else {
      eraIndex = 2;
    }
  } else if (scene.id === 's7_history_modern') {
    const c1964 = cue(2, 165);
    const c2010 = cue(4, 414);
    if (lf < c1964) {
      eraIndex = 3 + interpolate(lf, [c1964 - 22, c1964], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });
    } else if (lf < c2010) {
      eraIndex = 4 + interpolate(lf, [c2010 - 24, c2010], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });
    } else {
      eraIndex = 5;
    }
  }

  // Source badge entrance (cleanly below timeline ribbon or below series tag)
  const srcIn = scene.source ? easeOutCubic(prog(lf, 10, 14)) : 0;

  // Show Wikimedia Commons credit bar ONLY on scenes containing real footage / archival photos
  const creditText =
    scene.id === 's1_hook' || scene.id === 's2_portal'
      ? 'ฟุตเทจจริง: Wikimedia Commons (CC BY) — World of Travel'
      : scene.id === 's5_payoff'
        ? 'ภาพจริง: Wikimedia Commons (CC BY-SA) — M. Bahareth · M sh'
        : scene.id === 's7_history_modern'
          ? 'ภาพจดหมายเหตุ: Wikimedia Commons (CC BY-SA) — زياد0 · Archives'
          : scene.id === 's8_closing'
            ? 'ฟุตเทจจริง: Wikimedia Commons (CC BY) — Hamza Khan'
            : '';

  // Subtle dark-glass caption theme on dark real-footage scenes (s1, s5, s8) vs warm card on 3D scenes
  const isRealDarkScene = scene.id === 's1_hook' || scene.id === 's5_payoff' || scene.id === 's8_closing';

  return (
    <AbsoluteFill style={{ background: DIO.paper, fontFamily: THAI_FONT_FAMILY, overflow: 'hidden' }}>
      <ThaiFontLoader />

      {/* ==================================================================== */}
      {/* SCENE 1 & 2: REAL MATAF FOOTAGE -> BLENDER 3D PORTAL MATCH-CUT       */}
      {/* ==================================================================== */}
      {inRealHookOrPortal && (
        <AbsoluteFill>
          <div
            style={{
              position: 'absolute',
              inset: 0,
              transform: `scale(${hookZoom.toFixed(3)})`,
              transformOrigin: `${ZAMZAM_PT[0]}px ${ZAMZAM_PT[1]}px`,
            }}
          >
            <OffthreadVideo
              src={staticFile('footage/zamzam/hook_tawaf.mp4')}
              startFrom={120}
              muted
              playbackRate={0.55}
              style={{ width: 1080, height: 1920, objectFit: 'cover' }}
            />
          </div>

          {/* Editorial scrim */}
          <div
            style={{
              position: 'absolute',
              inset: 0,
              background:
                'linear-gradient(180deg, rgba(14,18,28,0.54) 0%, rgba(14,18,28,0.06) 30%, rgba(14,18,28,0.10) 66%, rgba(14,18,28,0.66) 100%)',
              pointerEvents: 'none',
            }}
          />

          {/* Calibrated Target Ring + ~20m dashed line on real eastern Mataf */}
          {targetReveal > 0.02 && (
            <svg width={1080} height={1920} viewBox="0 0 1080 1920" style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }}>
              <line
                x1={DOOR_PT[0]}
                y1={DOOR_PT[1]}
                x2={ZAMZAM_PT[0]}
                y2={ZAMZAM_PT[1]}
                stroke="rgba(18,14,10,0.65)"
                strokeWidth={9}
                strokeLinecap="round"
                opacity={clamp01(targetReveal)}
              />
              <line
                x1={DOOR_PT[0]}
                y1={DOOR_PT[1]}
                x2={ZAMZAM_PT[0]}
                y2={ZAMZAM_PT[1]}
                stroke="#FACC15"
                strokeWidth={5}
                strokeDasharray="13 9"
                strokeLinecap="round"
                opacity={clamp01(targetReveal)}
              />
              <circle cx={DOOR_PT[0]} cy={DOOR_PT[1]} r={10} fill="#FACC15" stroke="#1E1812" strokeWidth={3} opacity={clamp01(targetReveal)} />

              {/* ~20m callout pill */}
              <g opacity={clamp01(targetReveal)} transform={`translate(${(DOOR_PT[0] + ZAMZAM_PT[0]) / 2}, ${(DOOR_PT[1] + ZAMZAM_PT[1]) / 2 - 44})`}>
                <rect x={-72} y={-26} width={144} height={48} rx={14} fill="rgba(255,253,247,0.96)" stroke={DIO.ink} strokeWidth={2.5} />
                <text x={0} y={7} textAnchor="middle" fontFamily={THAI_FONT_FAMILY} fontWeight={900} fontSize={27} fill={DIO.red}>
                  ≈ 20 ม.
                </text>
              </g>

              {/* Pulsing target ring directly on eastern Mataf floor */}
              <g
                opacity={clamp01(targetReveal)}
                transform={`translate(${ZAMZAM_PT[0]}, ${ZAMZAM_PT[1]}) scale(${(0.75 + 0.25 * targetReveal).toFixed(3)})`}
              >
                <circle cx={0} cy={0} r={54 + Math.sin(lf * 0.24) * 8} fill="rgba(250, 204, 21, 0.24)" stroke="#FACC15" strokeWidth={5} />
                <circle cx={0} cy={0} r={22} fill="rgba(56, 189, 248, 0.88)" stroke="#FFFFFF" strokeWidth={3.5} />
              </g>
            </svg>
          )}

          {/* Clean Hook Title Card (Scene 1 only) */}
          {scene.id === 's1_hook' && (
            <div
              style={{
                position: 'absolute',
                top: 242,
                left: 64,
                right: 64,
                display: 'flex',
                justifyContent: 'center',
                opacity: clamp01(lf / 10),
                transform: `scale(${(0.92 + 0.08 * easeOutBack(prog(lf, 0, 16))).toFixed(3)})`,
              }}
            >
              <div
                style={{
                  background: 'rgba(255, 253, 247, 0.96)',
                  border: `3px solid ${DIO.ink}`,
                  borderRadius: 24,
                  padding: '14px 34px 20px',
                  fontWeight: 800,
                  fontSize: 54,
                  lineHeight: 1.4,
                  textAlign: 'center',
                  color: DIO.ink,
                  boxShadow: '0 14px 32px rgba(14,12,10,0.34)',
                }}
              >
                ใต้พื้นลานกะอ์บะฮ์
                <br />
                <span style={{ background: DIO.highlight, borderRadius: 12, padding: '0 14px' }}>มีอะไรอยู่?</span>
              </div>
            </div>
          )}

          {/* True Circular Match-Cut Portal expanding DIRECTLY from (765, 1390) into Blender 3D s2_portal! */}
          {scene.id === 's2_portal' && portalRadius > 2 && (
            <div
              style={{
                position: 'absolute',
                inset: 0,
                clipPath: `circle(${portalRadius.toFixed(1)}px at ${ZAMZAM_PT[0]}px ${ZAMZAM_PT[1]}px)`,
              }}
            >
              <Sequence from={scene.startFrame} durationInFrames={dur} layout="none">
                <OffthreadVideo
                  src={staticFile('footage/zamzam/v2/s2_portal.mp4')}
                  muted
                  style={{ width: 1080, height: 1920, objectFit: 'cover' }}
                />
              </Sequence>
              {/* Architectural callouts over Blender 3D surface fly-in */}
              <PaperNote
                x={680}
                y={460}
                text="บ่อซัมซัม (ใต้พื้นลาน)"
                sub="ห่างหน้าประตูกะอ์บะฮ์ ~20 ม."
                tone="gold"
                appear={46}
                until={165}
                frame={lf}
                pointerTo={[650, 960]}
              />
            </div>
          )}
        </AbsoluteFill>
      )}

      {/* ==================================================================== */}
      {/* SCENE 3: BLENDER 3D SUBTERRANEAN DESCENT (TRUE 1:1 METER SCALE)      */}
      {/* ==================================================================== */}
      {scene.id === 's3_layers' && (
        <AbsoluteFill>
          <Sequence from={scene.startFrame} durationInFrames={dur} layout="none">
            <OffthreadVideo
              src={staticFile('footage/zamzam/v2/s3_layers.mp4')}
              muted
              style={{ width: 1080, height: 1920, objectFit: 'cover' }}
            />
          </Sequence>
          <DepthGaugeHUD depthMeters={liveDepth} opacity={easeOutCubic(prog(lf, 6, 18))} />

          {/* Sequential non-overlapping torn-parchment layer callouts synced to exact speech cues */}
          <PaperNote
            x={640}
            y={375}
            text="ลานหินอ่อนมะฏอฟ (0 ม.)"
            sub="พื้นหินอ่อนขาวสำหรับผู้เดินเฏาะวาฟ"
            tone="cream"
            appear={cue(0, 6)}
            until={cue(1, 97) - 6}
            frame={lf}
            pointerTo={[540, 660]}
          />
          <PaperNote
            x={625}
            y={380}
            text="ห้องใต้ดิน (ปี 1964 / ฮ.ศ. 1383)"
            sub="รื้ออาคารเดิมและย้ายปากบ่อลงใต้ลาน"
            tone="gold"
            appear={cue(1, 97)}
            until={cue(3, 300) - 8}
            frame={lf}
            pointerTo={[560, 820]}
          />
          <PaperNote
            x={635}
            y={420}
            text="ชั้นทรายตะกอน ~13.5 ม."
            sub="ตะกอนหุบเขาวาดีอิบรอฮีม · ปล่องบ่อก่อหิน ~2 ม."
            tone="cream"
            appear={cue(3, 300)}
            until={cue(5, 511) - 8}
            frame={lf}
            pointerTo={[520, 960]}
          />
          <PaperNote
            x={635}
            y={420}
            text="ชั้นหินแข็ง (Diorite Bedrock)"
            sub="เจาะลึกรวม ~30 เมตร ถึงแหล่งน้ำบาดาล"
            tone="teal"
            appear={cue(5, 511)}
            until={dur - 4}
            frame={lf}
            pointerTo={[540, 1080]}
          />
        </AbsoluteFill>
      )}

      {/* ==================================================================== */}
      {/* SCENE 4: BLENDER 3D 360° ORBIT — 3 COMPASS FISSURES & SUBMERSIBLE PUMP */}
      {/* ==================================================================== */}
      {scene.id === 's4_core' && (
        <AbsoluteFill>
          <Sequence from={scene.startFrame} durationInFrames={dur} layout="none">
            <OffthreadVideo
              src={staticFile('footage/zamzam/v2/s4_core.mp4')}
              muted
              style={{ width: 1080, height: 1920, objectFit: 'cover' }}
            />
          </Sequence>
          <DepthGaugeHUD depthMeters={liveDepth} opacity={0.95} />

          {/* Cue 0–1: Fissures overview */}
          <PaperNote
            x={630}
            y={400}
            text="น้ำซึมผ่านรอยแยกชั้นหิน"
            sub="ความลึก ~24–30 เมตรใต้ลานมะฏอฟ"
            tone="teal"
            appear={cue(0, 8)}
            until={cue(3, 301) - 10}
            frame={lf}
            pointerTo={[560, 1020]}
          />

          {/* Cue 3: EXACT SYNC with "ฝั่งหินดำและอบูกุบัยส์" (horizontal compass bearings!) */}
          <PaperNote
            x={205}
            y={650}
            align="left"
            text="← ฝั่งหินดำ"
            sub="ทิศตะวันตก (กะอ์บะฮ์)"
            tone="cream"
            appear={cue(3, 301)}
            until={cue(5, 554) - 10}
            frame={lf}
            pointerTo={[360, 1020]}
          />
          <PaperNote
            x={1040}
            y={650}
            align="right"
            text="ฝั่งอบูกุบัยส์ & ศอฟา →"
            sub="ทิศตะวันออก"
            tone="cream"
            appear={cue(3, 301) + 26}
            until={cue(5, 554) - 10}
            frame={lf}
            pointerTo={[780, 1000]}
          />

          {/* Cue 4: EXACT SYNC with "รวมถึงทางฝั่งมัรวะฮ์" (3D depth rear bearing!) */}
          <PaperNote
            x={620}
            y={420}
            text="↗ ฝั่งมัรวะฮ์ (ทิศเหนือ · ด้านหลังบ่อ)"
            sub="สายน้ำแนวราบ 3 ทิศทางบรรจบกันที่ก้นบ่อ"
            tone="teal"
            appear={cue(4, 406)}
            until={cue(5, 554) - 8}
            frame={lf}
            pointerTo={[540, 1080]}
          />

          {/* Cue 5–6: Stainless steel submersible pump & sustainable flow rate */}
          <PaperNote
            x={625}
            y={420}
            text="ปั๊มควบคุม 11 – 18.5 ลิตร/วินาที"
            sub="สูบขึ้นห้องใต้ดินอย่างสมดุลเพื่อรักษาระดับน้ำ"
            tone="gold"
            appear={cue(5, 554)}
            until={dur - 6}
            frame={lf}
            pointerTo={[540, 960]}
          />
        </AbsoluteFill>
      )}

      {/* ==================================================================== */}
      {/* SCENE 5: CALIBRATED REAL PAYOFF (photo3 cooler -> photo6 wall taps)  */}
      {/* ==================================================================== */}
      {scene.id === 's5_payoff' && (
        <AbsoluteFill style={{ background: '#161412' }}>
          {/* First half: iconic Zamzam cooler (photo3) */}
          <div
            style={{
              position: 'absolute',
              inset: 0,
              opacity: 1 - s5Cross,
              transform: `scale(${(1.03 + 0.07 * prog(lf, 0, s5SwitchFrame + 20)).toFixed(3)})`,
            }}
          >
            <Img src={staticFile('footage/zamzam/photo3.jpg')} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
          </div>

          {/* Second half: pilgrims drinking at chilled Zamzam wall taps (photo6) */}
          {s5Cross > 0.01 && (
            <div
              style={{
                position: 'absolute',
                inset: 0,
                opacity: s5Cross,
                transform: `scale(${(1.02 + 0.07 * prog(lf, s5SwitchFrame, dur - s5SwitchFrame)).toFixed(3)})`,
              }}
            >
              <Img src={staticFile('footage/zamzam/photo6.jpg')} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
            </div>
          )}

          {/* Scrim */}
          <div
            style={{
              position: 'absolute',
              inset: 0,
              background: 'linear-gradient(180deg, rgba(14,18,28,0.52) 0%, rgba(14,18,28,0.06) 35%, rgba(14,18,28,0.62) 100%)',
              pointerEvents: 'none',
            }}
          />

          {/* Calibrated Pointer #1: points straight at cooler spigot in photo3.jpg! */}
          <PaperNote
            x={540}
            y={315}
            text="💧 น้ำเย็นชื่นใจจากถังซัมซัมนี้"
            sub="เพิ่งเดินทางขึ้นมาจากรอยแยกหิน ~30 ม."
            tone="gold"
            appear={cue(1, 104)}
            until={s5SwitchFrame + 4}
            frame={lf}
            pointerTo={[345, 1020]}
          />

          {/* Calibrated Pointer #2: points straight at Drinking Water Zamzam wall sign in photo6.jpg! */}
          <PaperNote
            x={540}
            y={315}
            text="💧 ใต้ลานหินอ่อนที่คุณเพิ่งเดินผ่าน"
            sub="ส่งตรงจากบ่อซัมซัมสู่จุดดื่มทั่วมัสยิดฮะรอม"
            tone="gold"
            appear={s5SwitchFrame + 10}
            until={dur - 8}
            frame={lf}
            pointerTo={[540, 675]}
          />
        </AbsoluteFill>
      )}

      {/* ==================================================================== */}
      {/* SCENE 6: BLENDER 3D EARLY HISTORY (HISTORICALLY FAITHFUL WADI)       */}
      {/* ==================================================================== */}
      {scene.id === 's6_history_early' && (
        <AbsoluteFill>
          <Sequence from={scene.startFrame} durationInFrames={dur} layout="none">
            <OffthreadVideo
              src={staticFile('footage/zamzam/v2/s6_history_early.mp4')}
              muted
              style={{ width: 1080, height: 1920, objectFit: 'cover' }}
            />
          </Sequence>
          <EraTimelineRibbon activeIndex={eraIndex} opacity={easeOutCubic(prog(lf, 0, 14))} />

          <PaperNote
            x={540}
            y={500}
            text="ยุคแรก · ท่านหญิงฮาญัรและนบีอิสมาอีล (อ.ส.)"
            sub="ตาน้ำซัมซัมผุดขึ้นกลางหุบเขาวาดีอิบรอฮีม"
            tone="gold"
            appear={cue(0, 14)}
            until={cue(2, 255) - 10}
            frame={lf}
            pointerTo={[560, 1040]}
          />
          <PaperNote
            x={540}
            y={500}
            text="ยุคเผ่าญุรฮุม · บ่อถูกทรายกลบหายไป"
            sub="ตำแหน่งบ่อเลือนหายไปจากหุบเขาหลายชั่วอายุคน"
            tone="red"
            appear={cue(2, 255)}
            until={cue(3, 345) - 8}
            frame={lf}
            pointerTo={[540, 1020]}
          />
          <PaperNote
            x={540}
            y={500}
            text="ท่านอับดุลมุฏฏอลิบ ขุดค้นพบอีกครั้ง"
            sub="ปู่ของท่านนบี ﷺ ฟื้นฟูปากบ่อหินขึ้นใหม่"
            tone="cream"
            appear={cue(3, 345)}
            until={dur - 6}
            frame={lf}
            pointerTo={[540, 1000]}
          />
        </AbsoluteFill>
      )}

      {/* ==================================================================== */}
      {/* SCENE 7: BLENDER 3D MODERN EVOLUTION (QUBBA -> 1964 -> 2010 KUDAI)   */}
      {/* ==================================================================== */}
      {scene.id === 's7_history_modern' && (
        <AbsoluteFill>
          <Sequence from={scene.startFrame} durationInFrames={dur} layout="none">
            <OffthreadVideo
              src={staticFile('footage/zamzam/v2/s7_history_modern.mp4')}
              muted
              style={{ width: 1080, height: 1920, objectFit: 'cover' }}
            />
          </Sequence>
          <EraTimelineRibbon activeIndex={eraIndex} opacity={1} />

          {/* Archival Polaroids cleanly tucked in upper-right (zero overlap!) */}
          <ArchivalPolaroid
            src="footage/zamzam/photo0.jpg"
            caption="รอกตักน้ำปากบ่อเดิม"
            appear={cue(0, 12)}
            until={cue(2, 165) - 4}
            frame={lf}
          />
          <ArchivalPolaroid
            src="footage/zamzam/photo4.jpg"
            caption="ปากบ่อประวัติศาสตร์"
            appear={cue(2, 165) + 18}
            until={cue(4, 414) - 8}
            frame={lf}
          />

          <PaperNote
            x={420}
            y={515}
            text="อาคารกุบบะฮ์ & รอกตักน้ำ"
            sub="ตั้งอยู่บนลานมะฏอฟนานหลายศตวรรษ"
            tone="cream"
            appear={cue(0, 10)}
            until={cue(2, 165) - 8}
            frame={lf}
            pointerTo={[520, 960]}
          />
          <PaperNote
            x={420}
            y={515}
            text="ปี 1964 (ฮ.ศ. 1383) รื้ออาคารบนลาน"
            sub="ขยายพื้นที่เฏาะวาฟ · ย้ายปากบ่อลงห้องใต้ดิน"
            tone="gold"
            appear={cue(2, 165)}
            until={cue(4, 414) - 8}
            frame={lf}
            pointerTo={[540, 1000]}
          />
          <PaperNote
            x={540}
            y={490}
            text="ปี 2010 · โครงการกษัตริย์อับดุลลอฮ์ (กุดัย)"
            sub="ส่งท่อสแตนเลสใต้ดิน ~5 กม. กรองและบรรจุอัตโนมัติ"
            tone="teal"
            appear={cue(4, 414)}
            until={dur - 6}
            frame={lf}
            pointerTo={[620, 960]}
          />
        </AbsoluteFill>
      )}

      {/* ==================================================================== */}
      {/* SCENE 8: REAL NIGHT CLOSING + WALLAHU A'LAM                          */}
      {/* ==================================================================== */}
      {scene.id === 's8_closing' && (
        <AbsoluteFill style={{ background: '#0E1016' }}>
          <div
            style={{
              position: 'absolute',
              inset: 0,
              transform: `scale(${(1.0 + 0.08 * prog(lf, 0, dur)).toFixed(3)})`,
            }}
          >
            <Sequence from={scene.startFrame} durationInFrames={dur} layout="none">
              <OffthreadVideo
                src={staticFile('footage/zamzam/night_kiswa.mp4')}
                muted
                playbackRate={0.55}
                style={{ width: 1080, height: 1920, objectFit: 'cover' }}
              />
            </Sequence>
          </div>
          <div
            style={{
              position: 'absolute',
              inset: 0,
              background: 'linear-gradient(180deg, rgba(10,14,22,0.56) 0%, rgba(10,14,22,0.22) 48%, rgba(10,14,22,0.76) 100%)',
              pointerEvents: 'none',
            }}
          />

          {/* Elegant warm parchment-gold closing card */}
          <div
            style={{
              position: 'absolute',
              top: 320,
              left: 0,
              right: 0,
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              opacity: clamp01(lf / 16),
              transform: `scale(${(0.92 + 0.08 * easeOutBack(prog(lf, 0, 18))).toFixed(3)})`,
            }}
          >
            <div
              style={{
                background: 'rgba(255, 252, 244, 0.96)',
                border: `3px solid ${DIO.ink}`,
                borderRadius: 24,
                padding: '16px 46px 22px',
                boxShadow: '0 16px 38px rgba(0,0,0,0.42)',
                textAlign: 'center',
              }}
            >
              <ArabicText text="وَاللَّهُ أَعْلَمُ" fontSize={62} color={DIO.ink} glow={false} progress={clamp01(lf / 22)} />
              <div style={{ fontSize: 38, fontWeight: 800, color: DIO.ink, lineHeight: 1.4 }}>วัลลอฮุอะอฺลัม</div>
            </div>
          </div>
        </AbsoluteFill>
      )}

      {/* ==================================================================== */}
      {/* EVIDENCE / SOURCE BADGE (Cleanly positioned — zero collision!)       */}
      {/* ==================================================================== */}
      {scene.source ? (
        <div
          style={{
            position: 'absolute',
            top: isTimelineScene ? 342 : 226,
            left: 48,
            maxWidth: 960,
            background: 'rgba(255, 253, 247, 0.94)',
            border: `2px solid ${DIO.inkSoft}`,
            borderRadius: 14,
            padding: '6px 18px 9px',
            fontSize: 26,
            fontWeight: 700,
            lineHeight: 1.42,
            color: DIO.ink,
            opacity: srcIn,
            transform: `translateY(${((1 - srcIn) * -10).toFixed(1)}px)`,
            boxShadow: '0 6px 16px rgba(24,18,12,0.16)',
            zIndex: 38,
          }}
        >
          📖 {scene.source}
        </div>
      ) : null}

      {/* ==================================================================== */}
      {/* PERSISTENT CHROME: SERIES TAG · WATERMARK · CAPTION · CREDITS        */}
      {/* ==================================================================== */}
      <DioramaSeriesTag text="รู้หรือไม่ ?" top={145} side="left" inset={48} />
      <CornerWatermark brand="jaisangob" />
      <div style={{ opacity: isRealDarkScene ? 0.98 : 1 }}>
        <DioramaCaption cues={cues} frame={frame} fps={fps} bottom={318} fontSize={48} />
      </div>

      {/* Clean CC BY Attribution Bar — shown ONLY on scenes with real Wikimedia Commons media! */}
      {creditText ? (
        <div
          style={{
            position: 'absolute',
            left: 40,
            right: 40,
            bottom: 244,
            display: 'flex',
            justifyContent: 'center',
            pointerEvents: 'none',
            zIndex: 65,
          }}
        >
          <div
            style={{
              background: 'rgba(20, 17, 14, 0.74)',
              color: '#F5EFE4',
              borderRadius: 999,
              padding: '5px 20px 7px',
              fontSize: 19,
              fontWeight: 600,
              lineHeight: 1.35,
              whiteSpace: 'nowrap',
              backdropFilter: 'blur(4px)',
            }}
          >
            {creditText}
          </div>
        </div>
      ) : null}

      {/* Soft warm parchment transition between major chapters */}
      {paperFlash > 0.01 && <AbsoluteFill style={{ background: DIO.paper, opacity: paperFlash, pointerEvents: 'none', zIndex: 80 }} />}
    </AbsoluteFill>
  );
};
