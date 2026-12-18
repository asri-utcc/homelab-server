/**
 * Real-Footage Anchored Explainer: "ใต้พื้นลานกะอ์บะฮ์ มีอะไรอยู่? — เส้นทางของน้ำซัมซัม"
 *
 * Follows the 7-part Real → Match-cut Portal → Diorama Cross-section → Core → Real Payoff →
 * History Timeline → Real Closing pattern learned from the reference reel, with our own
 * "digging downward" subterranean cross-section twist.
 *
 * Islamic Content Guidelines:
 *   - No Prophet ﷺ or Sahabah depictions; only faceless pilgrim pawns on the Mataf.
 *   - Verified sources displayed on screen (Sahih al-Bukhari 3364, al-Azraqi, 1964/2010 history).
 *   - Persistent bottom credit bar for all Wikimedia Commons CC BY / CC BY-SA assets.
 *   - Ends with وَاللَّهُ أَعْلَمُ (วัลลอฮุอะอฺลัม).
 */
import React from 'react';
import { AbsoluteFill, Img, OffthreadVideo, interpolate, staticFile, useCurrentFrame, useVideoConfig } from 'remotion';
import { ThaiFontLoader, THAI_FONT_FAMILY } from '../../components/ThaiFontLoader';
import { ArabicText } from '../../components/fx';
import { CornerWatermark } from '../../components/CornerWatermark';
import {
  DIO,
  DioramaCaption,
  DioramaScene,
  DioramaSeriesTag,
  arcWall,
  box,
  cameraAt,
  clamp01,
  cylinder,
  easeInOutCubic,
  easeOutBack,
  easeOutCubic,
  prog,
  ringWalkers,
  type DioCamera,
  type Overlay,
  type Pawn,
  type Solid,
} from '../../components/diorama/engine';
import { CrossSectionStage, PaperNote, TimelineStage } from './ZamzamStages';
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

const BASE_CAM: DioCamera = { yaw: 34, pitch: 44, zoom: 1.05, target: [70, 0, 20], cx: 540, cy: 900 };

function getCueStarts(scene: TLScene): number[] {
  return (scene.cues || []).map((c) => c.startFrame - scene.startFrame);
}

// ============================================================================
// MAIN COMPOSITION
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

  // Warm parchment flash between animated stages (never black)
  const flashAt = [scenes[2]?.startFrame, scenes[4]?.startFrame, scenes[5]?.startFrame, scenes[7]?.startFrame].filter(
    (v): v is number => typeof v === 'number',
  );
  let paperFlash = 0;
  for (const t of flashAt) {
    const d = Math.abs(frame - t);
    if (d < 8) paperFlash = Math.max(paperFlash, 0.78 * (1 - d / 8));
  }

  // Real footage segment 1+2 scale & target ring
  const inRealHookOrPortal = scene.id === 's1_hook' || scene.id === 's2_portal';
  const hookZoom =
    scene.id === 's1_hook'
      ? 1.0 + 0.07 * easeInOutCubic(prog(lf, 0, dur))
      : 1.07 + 1.45 * easeInOutCubic(prog(lf, 0, 75));

  // Target marker on real Mataf (appears when mentioning "~20 m" in s1_hook)
  const targetReveal =
    scene.id === 's1_hook'
      ? easeOutBack(prog(lf, starts[2] ?? Math.round(dur * 0.36), 18), 1.5)
      : scene.id === 's2_portal'
        ? 1
        : 0;
  const portalExpand = scene.id === 's2_portal' ? easeInOutCubic(prog(lf, 24, 52)) : 0;
  const portalRadius = interpolate(portalExpand, [0, 1], [0, 1500], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });

  // Surface 3D Diorama (used inside the expanding portal in s2_portal)
  const dioCam = cameraAt(
    lf,
    [
      { at: 0, yaw: 34, pitch: 48, zoom: 0.92, target: [40, 0, 40] },
      { at: Math.round(dur * 0.52), yaw: 28, pitch: 40, zoom: 1.18, target: [120, -10, 10] },
      { at: dur, yaw: 24, pitch: 58, zoom: 1.75, target: [200, -15, -20] },
    ],
    BASE_CAM,
  );
  const dioSolids: Solid[] = [
    box('kaaba', -70, 0, 210, 230, 250, { color: DIO.kiswa, topColor: '#3A332D', side: 'kiswa', doorFace: 0 }),
    ...arcWall('hijr', -220, 0, 155, 142, 98, 262, 26, { color: DIO.marble }),
    // Zamzam well marker east of Kaaba door (~20 m)
    cylinder('zamzam_ring', 200, -15, 42, 18, { color: '#38BDF8', topColor: '#BAE6FD', emphasis: 1 }),
  ];
  const dioPawns: Pawn[] = ringWalkers(42, -70, 0, 285, 520, frame, 9, fps, 'zm-tw').map((p, i) => ({
    key: `zp-${i}`,
    pos: p,
  }));
  const dioOverlays: Overlay[] = [
    { kind: 'dim', from: [35, -45, 0], to: [175, -45, 0], text: '≈ 20 ม.', appear: 28, color: DIO.red },
    { kind: 'tag', at: [200, -15, 118], text: 'บ่อซัมซัม (ใต้ดิน)', tone: 'gold', appear: 52, dy: -18 },
  ];

  // Scene 5 (REAL Payoff: photo3 cooler → photo6 drinking fountains)
  const s5Cross = scene.id === 's5_payoff' ? easeInOutCubic(prog(lf, Math.round(dur * 0.48), 20)) : 0;

  // Source badge entrance
  const srcIn = scene.source ? easeOutCubic(prog(lf, 10, 14)) : 0;
  const isTimelineScene = scene.id === 's6_history_early' || scene.id === 's7_history_modern';

  return (
    <AbsoluteFill style={{ background: DIO.paper, fontFamily: THAI_FONT_FAMILY, overflow: 'hidden' }}>
      <ThaiFontLoader />

      {/* ==================================================================== */}
      {/* SCENE 1 & 2: REAL MATAF FOOTAGE + CIRCULAR PORTAL MATCH-CUT         */}
      {/* ==================================================================== */}
      {inRealHookOrPortal && (
        <AbsoluteFill>
          <div
            style={{
              position: 'absolute',
              inset: 0,
              transform: `scale(${hookZoom.toFixed(3)})`,
              transformOrigin: '700px 1040px',
            }}
          >
            <OffthreadVideo
              src={staticFile('footage/zamzam/hook_tawaf.mp4')}
              muted
              playbackRate={0.82}
              style={{ width: 1080, height: 1920, objectFit: 'cover' }}
            />
          </div>

          {/* Editorial top/bottom gradient scrim for legibility */}
          <div
            style={{
              position: 'absolute',
              inset: 0,
              background:
                'linear-gradient(180deg, rgba(14,18,28,0.52) 0%, rgba(14,18,28,0.08) 32%, rgba(14,18,28,0.12) 64%, rgba(14,18,28,0.62) 100%)',
              pointerEvents: 'none',
            }}
          />

          {/* Glowing target ring + ~20m dashed line on real marble Mataf */}
          {targetReveal > 0.02 && (
            <svg width={1080} height={1920} viewBox="0 0 1080 1920" style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }}>
              {/* Kaaba door anchor to Zamzam target on eastern Mataf */}
              <line
                x1={420}
                y1={1175}
                x2={700}
                y2={1040}
                stroke="#FACC15"
                strokeWidth={5}
                strokeDasharray="12 8"
                opacity={clamp01(targetReveal)}
              />
              <circle cx={420} cy={1175} r={9} fill="#FACC15" opacity={clamp01(targetReveal)} />
              {/* ~20m label */}
              <g opacity={clamp01(targetReveal)} transform="translate(548, 1088)">
                <rect x={-64} y={-25} width={128} height={44} rx={12} fill="rgba(255,253,247,0.95)" stroke={DIO.ink} strokeWidth={2.5} />
                <text x={0} y={6} textAnchor="middle" fontFamily={THAI_FONT_FAMILY} fontWeight={900} fontSize={26} fill={DIO.red}>
                  ~20 ม.
                </text>
              </g>
              {/* Pulsing target ring */}
              <g opacity={clamp01(targetReveal)} transform={`translate(700, 1040) scale(${(0.75 + 0.25 * targetReveal).toFixed(3)})`}>
                <circle cx={0} cy={0} r={46 + Math.sin(lf * 0.22) * 7} fill="rgba(250, 204, 21, 0.24)" stroke="#FACC15" strokeWidth={5} />
                <circle cx={0} cy={0} r={16} fill="#38BDF8" stroke="#FFFFFF" strokeWidth={3} />
              </g>
            </svg>
          )}

          {/* Hook Title Card (Scene 1 only) */}
          {scene.id === 's1_hook' && (
            <div
              style={{
                position: 'absolute',
                top: 250,
                left: 64,
                right: 64,
                display: 'flex',
                justifyContent: 'center',
                opacity: clamp01(lf / 10),
                transform: `scale(${(0.9 + 0.1 * easeOutBack(prog(lf, 0, 16))).toFixed(3)})`,
              }}
            >
              <div
                style={{
                  background: DIO.white,
                  border: `3px solid ${DIO.ink}`,
                  borderRadius: 24,
                  padding: '14px 32px 20px',
                  fontWeight: 800,
                  fontSize: 56,
                  lineHeight: 1.4,
                  textAlign: 'center',
                  color: DIO.ink,
                  boxShadow: '0 9px 0 rgba(58,48,38,0.24)',
                }}
              >
                ใต้พื้นลานกะอ์บะฮ์
                <br />
                <span style={{ background: DIO.highlight, borderRadius: 12, padding: '0 14px' }}>มีอะไรอยู่?</span>
              </div>
            </div>
          )}

          {/* Expanding Circular Match-Cut Portal into 3D Diorama (Scene 2) */}
          {scene.id === 's2_portal' && portalRadius > 2 && (
            <div
              style={{
                position: 'absolute',
                inset: 0,
                clipPath: `circle(${portalRadius.toFixed(1)}px at 540px 960px)`,
              }}
            >
              <DioramaScene
                width={1080}
                height={1920}
                frame={lf}
                fps={fps}
                camera={dioCam}
                solids={dioSolids}
                pawns={dioPawns}
                ground={{
                  tile: 46,
                  extent: 2200,
                  plazaColor: '#F1EADC',
                  rings: [
                    { cx: -70, cy: 0, r: 300 },
                    { cx: -70, cy: 0, r: 460 },
                  ],
                }}
                overlays={dioOverlays}
              />
            </div>
          )}
        </AbsoluteFill>
      )}

      {/* ==================================================================== */}
      {/* SCENE 3 & 4: SUBTERRANEAN CROSS-SECTION & CORE FISSURE REVEAL        */}
      {/* ==================================================================== */}
      {(scene.id === 's3_layers' || scene.id === 's4_core') && (
        <CrossSectionStage mode={scene.id === 's3_layers' ? 'layers' : 'core'} lf={lf} fps={fps} cueStarts={starts} />
      )}

      {/* ==================================================================== */}
      {/* SCENE 5: REAL PAYOFF — ZAMZAM COOLER & DRINKING TAPS                 */}
      {/* ==================================================================== */}
      {scene.id === 's5_payoff' && (
        <AbsoluteFill style={{ background: '#161412' }}>
          {/* First half: iconic Zamzam cooler (photo3) */}
          <div
            style={{
              position: 'absolute',
              inset: 0,
              opacity: 1 - s5Cross,
              transform: `scale(${(1.03 + 0.08 * prog(lf, 0, dur * 0.55)).toFixed(3)})`,
            }}
          >
            <Img src={staticFile('footage/zamzam/photo3.jpg')} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
          </div>

          {/* Second half: pilgrims drinking at chilled Zamzam taps (photo6) */}
          {s5Cross > 0.01 && (
            <div
              style={{
                position: 'absolute',
                inset: 0,
                opacity: s5Cross,
                transform: `scale(${(1.02 + 0.08 * prog(lf, dur * 0.45, dur * 0.55)).toFixed(3)})`,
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
              background: 'linear-gradient(180deg, rgba(14,18,28,0.48) 0%, rgba(14,18,28,0.06) 35%, rgba(14,18,28,0.58) 100%)',
              pointerEvents: 'none',
            }}
          />

          {/* Payoff overlay badge connecting tap back to 30m rock fissures */}
          <PaperNote
            x={540}
            y={310}
            text="↑ ขึ้นมาจากรอยแยกหิน ~30 ม."
            sub="ใต้ลานหินอ่อนที่คุณเพิ่งเดินผ่าน"
            tone="gold"
            appear={starts[2] ?? Math.round(dur * 0.35)}
            frame={lf}
            pointerTo={[360, 1180]}
          />
        </AbsoluteFill>
      )}

      {/* ==================================================================== */}
      {/* SCENE 6 & 7: HISTORY TIMELINE (ONE EVOLVING WELL + YEAR RIBBON)      */}
      {/* ==================================================================== */}
      {isTimelineScene && (
        <TimelineStage part={scene.id === 's6_history_early' ? 'early' : 'modern'} lf={lf} dur={dur} cueStarts={starts} />
      )}

      {/* ==================================================================== */}
      {/* SCENE 8: REAL CLOSING FOOTAGE + REFLECTION + WALLAHU A'LAM           */}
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
            <OffthreadVideo
              src={staticFile('footage/zamzam/night_kiswa.mp4')}
              muted
              playbackRate={0.55}
              style={{ width: 1080, height: 1920, objectFit: 'cover' }}
            />
          </div>
          <div
            style={{
              position: 'absolute',
              inset: 0,
              background: 'linear-gradient(180deg, rgba(10,14,22,0.55) 0%, rgba(10,14,22,0.22) 48%, rgba(10,14,22,0.72) 100%)',
              pointerEvents: 'none',
            }}
          />

          {/* Closing Card */}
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
                background: 'rgba(255, 253, 247, 0.96)',
                border: `3px solid ${DIO.ink}`,
                borderRadius: 24,
                padding: '14px 42px 20px',
                boxShadow: '0 10px 0 rgba(58,48,38,0.25)',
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
      {/* EVIDENCE / SOURCE BADGE                                              */}
      {/* ==================================================================== */}
      {scene.source ? (
        <div
          style={{
            position: 'absolute',
            top: isTimelineScene ? 348 : 228,
            left: 48,
            maxWidth: 960,
            background: 'rgba(255,253,247,0.94)',
            border: `2px solid ${DIO.inkSoft}`,
            borderRadius: 14,
            padding: '6px 18px 9px',
            fontSize: 27,
            fontWeight: 700,
            lineHeight: 1.42,
            color: DIO.ink,
            opacity: srcIn,
            transform: `translateY(${((1 - srcIn) * -12).toFixed(1)}px)`,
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
      <DioramaCaption cues={cues} frame={frame} fps={fps} bottom={322} fontSize={48} />

      {/* Persistent Wikimedia Commons Attribution Bar */}
      <div
        style={{
          position: 'absolute',
          left: 40,
          right: 40,
          bottom: 248,
          display: 'flex',
          justifyContent: 'center',
          pointerEvents: 'none',
          zIndex: 65,
        }}
      >
        <div
          style={{
            background: 'rgba(24, 20, 16, 0.72)',
            color: '#F5EFE4',
            borderRadius: 999,
            padding: '5px 18px 6px',
            fontSize: 18,
            fontWeight: 600,
            lineHeight: 1.35,
            whiteSpace: 'nowrap',
          }}
        >
          ฟุตเทจ: Wikimedia Commons (CC BY) — World of Travel · Hamza Khan · ภาพ: M. Bahareth, M sh, زياد0
        </div>
      </div>

      {/* Warm paper flash transition */}
      {paperFlash > 0.01 && <AbsoluteFill style={{ background: DIO.paper, opacity: paperFlash, pointerEvents: 'none', zIndex: 80 }} />}
    </AbsoluteFill>
  );
};
