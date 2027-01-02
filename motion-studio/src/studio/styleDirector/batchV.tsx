import React from 'react';
import { AbsoluteFill, interpolate, spring } from 'remotion';
import { ArabicText } from '../../components/fx';
import { THAI_FONT_FAMILY } from '../../components/ThaiFontLoader';
import {
  C,
  CutoutIcon,
  CutoutStage,
  FacelessFigure,
  Magnifier,
  OvalMirror,
  PaperHeart,
  STAGE_W,
  SpeechBubble,
  TapedLabel,
  TapedPolaroid,
  computeBeatFrames,
  easeSmooth,
  tornStripPath,
  usePop,
  type CutoutIconKind,
} from '../../components/cutout';
import {
  PropShadow,
  StoryProp,
  hasStoryProps,
  scenePropsOf,
} from '../../components/storyprops';
import type { StudioScene } from '../types';
import { sceneTexts } from './kit';
import type { StyleDirectorDef, StyleShotArgs } from './types';

// ============================================================================
// BATCH V — look-50: Muhasabah Cutout (กระดาษตัดส่องใจ)
// Tactile 5-color slate-indigo & torn-parchment papercut visual world built for
// gentle Islamic self-reflection (Tazkiyatun Nafs / Muhasabah). Every taped
// polaroid, torn label, speech bubble, shelf item, and mirror state pops in on
// the exact frame of its spoken cue for crisp word-synced storytelling.
// TornCaption sits at bottom=330 (y≈1400..1590), CornerWatermark at top=130.
// ============================================================================

const CLAMP = { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' } as const;

const lerp = (f: number, a: number, b: number, v0: number, v1: number) =>
  interpolate(f, [a, Math.max(a + 1, b)], [v0, v1], { ...CLAMP, easing: easeSmooth });

const ICON_RULES: Array<[RegExp, CutoutIconKind]> = [
  [/(กุรอาน|อัลกุรอาน|อายะฮ์|ซูเราะฮ์|อ่าน|quran)/i, 'quran'],
  [/(มัสยิด|ละหมาด|สุญูด|ฟัจญร์|อิบาดะฮ์|mosque|salah)/i, 'mosque'],
  [/(มือถือ|โซเชียล|สตอรี|โพสต์|จอ|เลื่อน|ไลก์|คอมเมนต์|ฟีด|phone)/i, 'phone'],
  [/(เวลา|รีบ|นาฬิกา|สาย|ผลัด|ดึก|เช้า|clock)/i, 'clock'],
  [/(หนังสือ|เรียน|ความรู้|ปัญญา|จด|book)/i, 'book'],
  [/(ภูเขา|ลุย|เดินทาง|เป้าหมาย|สูง|mountain)/i, 'mountain'],
  [/(กลางคืน|ดึก|จันทร์|ตะฮัจญุด|รอมฎอน|moon)/i, 'moon'],
  [/(แสง|ทางนำ|โคม|สว่าง|ฮิดายะฮ์|lamp)/i, 'lamp'],
  [/(ตาชั่ง|ยุติธรรม|เปรียบเทียบ|วัด|คุ้ม|scale)/i, 'scale'],
  [/(กุญแจ|เปิด|ทางออก|โอกาส|key)/i, 'key'],
  [/(เกราะ|ปกป้อง|ระวัง|ฟิตนะฮ์|shield)/i, 'shield'],
  [/(เติบโต|อ่อนโยน|เมตตา|ปลูก|งอก|leaf)/i, 'leaf'],
  [/(พูด|แชท|นินทา|คำพูด|สนทนา|ภาษา|chat)/i, 'chat'],
  [/(มอง|สายตา|อวด|ภาพลักษณ์|โชว์|eye)/i, 'eye'],
  [/(ทิศ|เหนียต|เจตนา|เป้าหมาย|เข็มทิศ|compass)/i, 'compass'],
  [/(ฟ้า|เมฆ|สงบ|ปล่อยวาง|cloud)/i, 'cloud'],
  [/(ดาว|ดีเด่น|ชม|เก่ง|คุณค่า|star)/i, 'star'],
  [/(ใจ|หัวใจ|รัก|โกรธ|อิจฉา|ริยาอ์|อิสติฆฟาร|เตาบะฮ์|heart)/i, 'heart'],
];

const FALLBACK_ICONS: CutoutIconKind[] = [
  'heart',
  'phone',
  'quran',
  'clock',
  'mosque',
  'compass',
  'book',
  'lamp',
  'scale',
  'leaf',
  'star',
  'moon',
];

function inferIcon(text: string, fallbackIdx: number): CutoutIconKind {
  for (const [re, kind] of ICON_RULES) {
    if (re.test(text)) return kind;
  }
  return FALLBACK_ICONS[fallbackIdx % FALLBACK_ICONS.length];
}

/** Extract concise beat labels (2..6 items) synced to the scene's spoken cues */
function extractBeats(scene: StudioScene, minCount: number, maxCount: number): string[] {
  const dirBeats = (scene.direction as { beats?: unknown } | undefined)?.beats;
  const out: string[] = [];

  if (Array.isArray(dirBeats)) {
    for (const b of dirBeats) {
      const s = String(b || '').trim();
      if (s) out.push(s.slice(0, 20));
    }
  }
  if (out.length < minCount && Array.isArray(scene.bullets)) {
    for (const b of scene.bullets) {
      const s = String(b || '').trim();
      if (s && !out.includes(s)) out.push(s.slice(0, 20));
    }
  }
  if (out.length < minCount && Array.isArray(scene.steps)) {
    for (const st of scene.steps) {
      const s = typeof st === 'string' ? st.trim() : String(st?.title || '').trim();
      if (s && !out.includes(s)) out.push(s.slice(0, 20));
    }
  }
  if (out.length < minCount && Array.isArray(scene.cues)) {
    for (const c of scene.cues) {
      const kw = String(c.highlight || '').trim();
      const candidate = kw || String(c.text || '').trim().slice(0, 16);
      if (candidate && !out.includes(candidate)) out.push(candidate.slice(0, 20));
    }
  }
  const t = sceneTexts(scene);
  if (out.length === 0 && t.title) out.push(t.title.slice(0, 18));

  const defaults = ['เจตนา', 'ความเคยชิน', 'หัวใจเรา', 'รู้ตัว'];
  let di = 0;
  while (out.length < minCount) {
    out.push(defaults[di % defaults.length]);
    di++;
  }
  return out.slice(0, maxCount);
}

function splitArabicLines(raw?: string): string[] {
  const clean = (raw || '').trim();
  if (!clean) return [];
  if (clean.includes('|')) return clean.split('|').map((s) => s.trim()).filter(Boolean).slice(0, 2);
  const words = clean.split(/\s+/).filter(Boolean);
  if (words.length <= 6) return [clean];
  const half = Math.ceil(words.length / 2);
  return [words.slice(0, half).join(' '), words.slice(half).join(' ')];
}

// ---------------------------------------------------------------------------
// Shot 1: cutout-polaroid-wall — taped polaroids pop in 1-by-1 synced to cues
// ---------------------------------------------------------------------------
const Look50PolaroidWall: React.FC<StyleShotArgs> = ({ scene, localFrame, durationFrames, fps }) => {
  const beats = extractBeats(scene, 3, 6);
  const beatFrames = computeBeatFrames(beats.length, durationFrames, scene.cues, scene.startFrame);
  const n = beats.length;

  const coords: Array<[number, number, number]> =
    n <= 3
      ? [
          [265, 480, -3.5],
          [540, 465, 1.5],
          [815, 485, 3.2],
        ]
      : n === 4
        ? [
            [350, 395, -3],
            [730, 400, 2.5],
            [365, 690, 2],
            [715, 695, -2.5],
          ]
        : [
            [235, 390, -3],
            [540, 385, 1],
            [845, 392, 3],
            [235, 680, 2.2],
            [540, 685, -1.5],
            [845, 678, -2.8],
          ];

  // Subtle spotlight beams fade in during final third to show "we're all presenting ourselves"
  const lastBeat = beatFrames[beatFrames.length - 1] ?? Math.round(durationFrames * 0.6);
  const beamOpacity = lerp(localFrame, lastBeat + 8, lastBeat + 28, 0, 0.22);

  return (
    <CutoutStage frame={localFrame} floorY={1295} showHorizonAccent>
      {/* Soft stage beams */}
      {beamOpacity > 0.01 && (
        <g opacity={beamOpacity}>
          {[240, 540, 840].map((bx, i) => (
            <polygon
              key={i}
              points={`${bx - 50},0 ${bx + 50},0 ${bx + 150},1295 ${bx - 150},1295`}
              fill={C.creamWarm}
            />
          ))}
        </g>
      )}

      {/* Polaroid wall — each card pops exactly on its cue */}
      {beats.map((label, i) => {
        const [px, py, rot] = coords[i] || [540, 500, 0];
        const icon = inferIcon(`${label} ${scene.narration || ''}`, i);
        return (
          <TapedPolaroid
            key={i}
            x={px}
            y={py}
            w={n >= 5 ? 230 : 254}
            h={n >= 5 ? 256 : 284}
            label={label}
            icon={icon}
            appearFrame={beatFrames[i]}
            localFrame={localFrame}
            fps={fps}
            rotate={rot}
          />
        );
      })}

      {/* Observing faceless figure standing on horizon */}
      <FacelessFigure
        x={540}
        y={1145}
        s={1.45}
        frame={localFrame}
        robeColor={C.plum}
        headAccent={C.gold}
        holdingPhone
      />

      {/* Tiny golden heart floating subtly above figure */}
      <g
        transform={`translate(595, ${(975 - Math.sin(localFrame * 0.09) * 8).toFixed(1)}) scale(0.42)`}
        opacity={lerp(localFrame, 12, 26, 0, 0.92)}
      >
        <CutoutIcon kind="heart" />
      </g>
    </CutoutStage>
  );
};

// ---------------------------------------------------------------------------
// Shot 2: cutout-story-frame — vertical story frame with live popping bubbles
// ---------------------------------------------------------------------------
const Look50StoryFrame: React.FC<StyleShotArgs> = ({ scene, localFrame, durationFrames, fps }) => {
  const beats = extractBeats(scene, 2, 4);
  const beatFrames = computeBeatFrames(beats.length, durationFrames, scene.cues, scene.startFrame);
  const progressFill = lerp(localFrame, 0, durationFrames, 0.08, 1);

  const bubbleCoords: Array<[number, number, 'left' | 'right']> = [
    [355, 610, 'left'],
    [720, 625, 'right'],
    [355, 755, 'left'],
    [720, 770, 'right'],
  ];

  const isOutdoor = /(ภูเขา|เดินทาง|ทะเล|ฟ้า|ธรรมชาติ|โลก)/i.test(scene.narration || scene.title || '');
  const isDesk = /(เรียน|ทำงาน|โต๊ะ|อ่าน|ดึก|กุรอาน|หนังสือ)/i.test(scene.narration || scene.title || '');

  return (
    <CutoutStage frame={localFrame} floorY={1315}>
      {/* Cream rounded vertical story frame */}
      <g style={{ filter: C.shadowDeep }}>
        <rect x={180} y={248} width={720} height={990} rx={36} fill={C.cream} />
        <rect x={202} y={270} width={676} height={946} rx={24} fill={C.lavender} />
        {/* Inner room floor */}
        <rect x={202} y={1088} width={676} height={128} rx={0} fill={C.skyDeep} opacity={0.42} />
      </g>

      {/* Story top progress bars + avatar */}
      {[0, 1, 2].map((seg) => {
        const bx = 228 + seg * 212;
        const bw = 198;
        const fillW = seg === 0 ? bw : seg === 1 ? bw * progressFill : 0;
        return (
          <g key={seg}>
            <rect x={bx} y={294} width={bw} height={8} rx={4} fill="rgba(236,233,207,0.35)" />
            {fillW > 1 && <rect x={bx} y={294} width={fillW} height={8} rx={4} fill={C.cream} />}
          </g>
        );
      })}
      <circle cx={256} cy={340} r={22} fill={C.gold} stroke={C.cream} strokeWidth={4} />

      {/* Inner scene backdrop: window + crescent moon OR mountains */}
      {isOutdoor ? (
        <g>
          <polygon points="202,1088 410,770 610,1088" fill={C.plumSoft} />
          <polygon points="365,838 410,770 455,838" fill={C.cream} />
          <polygon points="480,1088 710,720 878,1088" fill={C.plum} />
          <polygon points="665,792 710,720 752,792" fill={C.creamWarm} />
          <FacelessFigure x={540} y={965} s={1.2} frame={localFrame} armsUp />
        </g>
      ) : (
        <g>
          {/* Night window with crescent moon */}
          <g style={{ filter: C.shadowSoft }}>
            <rect x={248} y={396} width={156} height={156} rx={6} fill={C.cream} />
            <rect x={258} y={406} width={64} height={136} fill={C.plumDark} />
            <rect x={330} y={406} width={64} height={136} fill={C.plumDark} />
            <g transform="translate(362, 462) scale(0.55)">
              <CutoutIcon kind="moon" />
            </g>
          </g>
          {/* Wall clock */}
          <g transform="translate(765, 456) scale(1.25)" style={{ filter: C.shadowSoft }}>
            <CutoutIcon kind="clock" />
          </g>
          {/* Desk or standing figure */}
          {isDesk ? (
            <g>
              {/* Soft lamp glow */}
              <polygon points="315,785 235,1030 405,1030" fill={C.creamWarm} opacity={0.22} />
              <polygon points="295,770 335,770 326,790 304,790" fill={C.gold} />
              {/* Desk */}
              <rect x={285} y={1020} width={510} height={150} rx={8} fill={C.plum} style={{ filter: C.shadowFilter }} />
              <circle cx={405} cy={1095} r={8} fill={C.gold} />
              <circle cx={675} cy={1095} r={8} fill={C.gold} />
              {/* Open book / Quran on desk */}
              <g transform="translate(540, 965) scale(1.7)" style={{ filter: C.shadowSoft }}>
                <CutoutIcon kind="quran" />
              </g>
              {/* Book stack */}
              <rect x={650} y={992} width={108} height={24} rx={4} fill={C.gold} />
              <rect x={656} y={968} width={96} height={24} rx={4} fill={C.cream} />
              <rect x={646} y={944} width={114} height={24} rx={4} fill={C.plumDark} />
            </g>
          ) : (
            <FacelessFigure x={540} y={975} s={1.45} frame={localFrame} armsUp />
          )}
        </g>
      )}

      {/* Beat-synced popping speech bubbles */}
      {beats.map((b, i) => {
        const [bx, by, side] = bubbleCoords[i] || [540, 620, 'left'];
        return (
          <SpeechBubble
            key={i}
            text={b}
            x={bx}
            y={by}
            appearFrame={beatFrames[i]}
            localFrame={localFrame}
            fps={fps}
            tone={i % 2 === 1 ? 'gold' : 'cream'}
            tailSide={side}
          />
        );
      })}
    </CutoutStage>
  );
};

// ---------------------------------------------------------------------------
// Shot 3: cutout-label-storm — taped torn labels pop around self 1-by-1
// ---------------------------------------------------------------------------
const Look50LabelStorm: React.FC<StyleShotArgs> = ({ scene, localFrame, durationFrames, fps }) => {
  const beats = extractBeats(scene, 3, 5);
  const beatFrames = computeBeatFrames(beats.length, durationFrames, scene.cues, scene.startFrame);

  const slots: Array<[number, number, number, 'gold' | 'cream']> = [
    [285, 455, -5.5, 'cream'],
    [795, 485, 4.5, 'gold'],
    [265, 725, 3.2, 'gold'],
    [815, 755, -4.2, 'cream'],
    [540, 325, -1.8, 'gold'],
  ];

  const haloOpacity = lerp(localFrame, 10, durationFrames * 0.7, 0.15, 0.45);

  return (
    <CutoutStage frame={localFrame} floorY={1295}>
      {/* Soft luminous paper aura behind central figure */}
      <circle cx={540} cy={875} r={240} fill={C.creamWarm} opacity={haloOpacity * 0.35} style={{ filter: 'blur(38px)' }} />

      {/* Central faceless figure */}
      <FacelessFigure
        x={540}
        y={920}
        s={2.05}
        frame={localFrame}
        robeColor={C.plum}
        headAccent={C.gold}
      />

      {/* Golden heart emblem pinned to chest */}
      <g transform="translate(540, 960) scale(0.65)" opacity={0.95}>
        <CutoutIcon kind="heart" />
      </g>

      {/* Subtle golden sparkle stars popping as labels accumulate */}
      {[
        [400, 620, 0.55],
        [690, 630, 0.65],
        [435, 995, 0.45],
        [665, 980, 0.5],
      ].map(([sx, sy, sc], idx) => {
        const bf = beatFrames[Math.min(idx, beatFrames.length - 1)] ?? 12;
        const pop = usePop(localFrame, bf + 4, fps);
        if (!pop.visible) return null;
        return (
          <g
            key={idx}
            transform={`translate(${sx}, ${sy}) scale(${(sc * pop.scale).toFixed(3)})`}
            opacity={pop.opacity * 0.9}
          >
            <CutoutIcon kind="star" />
          </g>
        );
      })}

      {/* Taped torn-paper labels popping around figure on exact cue frames */}
      {beats.map((text, i) => {
        const [lx, ly, rot, tone] = slots[i] || [540, 420, 0, 'gold'];
        return (
          <TapedLabel
            key={i}
            text={text}
            x={lx}
            y={ly}
            appearFrame={beatFrames[i]}
            localFrame={localFrame}
            fps={fps}
            tone={tone}
            rotate={rot}
            seed={i + 11}
          />
        );
      })}
    </CutoutStage>
  );
};

// ---------------------------------------------------------------------------
// Shot 4: cutout-shelf-showcase — 3 shelves populating item-by-item + heart
// ---------------------------------------------------------------------------
const Look50ShelfShowcase: React.FC<StyleShotArgs> = ({ scene, localFrame, durationFrames, fps }) => {
  const beats = extractBeats(scene, 3, 6);
  const shelfFallbacks: CutoutIconKind[] = [
    'book',
    'star',
    'clock',
    'phone',
    'heart',
    'lamp',
    'quran',
    'leaf',
    'compass',
  ];
  const shelfIcons: CutoutIconKind[] = [
    ...beats.map((b, i) => inferIcon(b, i)),
    ...shelfFallbacks,
  ].slice(0, 9);

  const itemFrames = computeBeatFrames(shelfIcons.length, Math.round(durationFrames * 0.78), scene.cues, scene.startFrame);
  const stickyFrame = Math.round(durationFrames * 0.62);
  const stickyText = beats[beats.length - 1] || 'ไม่รู้ตัว';

  const shelfYs = [445, 665, 885];
  const colXs = [275, 540, 805];

  return (
    <CutoutStage frame={localFrame} floorY={1310}>
      {/* Three plum-indigo display shelves */}
      {shelfYs.map((sy, si) => (
        <rect
          key={si}
          x={140}
          y={sy}
          width={800}
          height={24}
          rx={6}
          fill={C.plum}
          style={{ filter: C.shadowFilter }}
        />
      ))}

      {/* Icons popping onto shelves one by one synced to speech */}
      {shelfIcons.map((kind, idx) => {
        const row = Math.floor(idx / 3);
        const col = idx % 3;
        const ix = colXs[col];
        const iy = shelfYs[row] - 62;
        const pop = usePop(localFrame, itemFrames[idx], fps);
        if (!pop.visible) return null;
        return (
          <g
            key={idx}
            transform={`translate(${ix}, ${(iy + pop.ty).toFixed(1)}) scale(${(1.45 * pop.scale).toFixed(4)})`}
            opacity={pop.opacity}
            style={{ filter: C.shadowFilter }}
          >
            {/* Mini cream backdrop card on every other item for rich papercut rhythm */}
            {idx % 2 === 0 && (
              <rect x={-44} y={-44} width={88} height={86} rx={6} fill={C.cream} />
            )}
            <CutoutIcon kind={kind} s={idx % 2 === 0 ? 0.88 : 1.08} />
          </g>
        );
      })}

      {/* Golden heart below shelves */}
      <PaperHeart x={480} y={1115} s={1.15} glow={0.35} frame={localFrame} />

      {/* Taped golden sticky note popping beside the heart ("ไม่รู้ตัว" etc.) */}
      <TapedLabel
        text={stickyText}
        x={745}
        y={1115}
        appearFrame={stickyFrame}
        localFrame={localFrame}
        fps={fps}
        tone="gold"
        rotate={-4}
        seed={27}
        fontSize={32}
      />
    </CutoutStage>
  );
};

// ---------------------------------------------------------------------------
// Shot 5: cutout-heart-unmask — CLIMAX: tape peels off heart & reveals hidden motives
// ---------------------------------------------------------------------------
const Look50HeartUnmask: React.FC<StyleShotArgs> = ({ scene, localFrame, durationFrames, fps }) => {
  const beats = extractBeats(scene, 3, 5);
  const excuseLabel = beats[0] || 'ไม่คิดอะไร';
  const hiddenLabels = beats.slice(1).length > 0 ? beats.slice(1) : ['อยากให้คนชม', 'ความเคยชิน', 'ลืมเหนียต'];

  // Unmask trigger around 38% of scene (or cue #2)
  const triggerF =
    scene.cues && scene.cues.length >= 2
      ? Math.max(18, Math.min(Math.round(durationFrames * 0.48), scene.cues[1].startFrame - scene.startFrame))
      : Math.round(durationFrames * 0.38);

  const peelProgress = lerp(localFrame, triggerF, triggerF + 22, 0, 1);
  const lidOpen = lerp(localFrame, triggerF + 4, triggerF + 26, 0, 1);
  const tapeX = interpolate(peelProgress, [0, 1], [540, 795], CLAMP);
  const tapeY = interpolate(peelProgress, [0, 1], [860, 415], CLAMP);
  const tapeRot = interpolate(peelProgress, [0, 1], [-3, -28], CLAMP);
  const tapeOpacity = interpolate(peelProgress, [0.75, 1], [1, 0.88], CLAMP);

  // Magnifier glides in before peel, then backs off cleanly
  const magX = lerp(localFrame, 0, triggerF, 760, 625);
  const magY = lerp(localFrame, 0, triggerF, 1020, 910);
  const magOpacity = interpolate(localFrame, [0, 12, triggerF + 8, triggerF + 22], [0, 1, 1, 0], CLAMP);

  const burstTargets: Array<[number, number, number]> = [
    [275, 625, -8],
    [540, 520, 2],
    [805, 635, 7],
    [350, 1110, -4],
  ];

  const stripW = Math.max(210, Math.min(340, excuseLabel.length * 19 + 64));
  const stripH = 74;

  return (
    <CutoutStage frame={localFrame} floorY={1310}>
      {/* Central golden heart opening its lid */}
      <PaperHeart
        x={540}
        y={880}
        s={1.85}
        glow={0.35 + lidOpen * 0.3}
        frame={localFrame}
        lidOpen={lidOpen}
      />

      {/* Hidden motives bursting out from inside the heart on sequential beats */}
      {hiddenLabels.map((lbl, i) => {
        const bf = triggerF + 12 + i * Math.max(10, Math.round((durationFrames - triggerF - 26) / Math.max(1, hiddenLabels.length)));
        const sp = spring({
          frame: Math.max(0, localFrame - bf),
          fps,
          config: { damping: 12, stiffness: 170, mass: 0.7 },
        });
        if (localFrame < bf) return null;
        const [tx, ty, rot] = burstTargets[i % burstTargets.length];
        const cx = interpolate(sp, [0, 1], [540, tx], CLAMP);
        const cy = interpolate(sp, [0, 1], [850, ty], CLAMP);
        const sc = interpolate(sp, [0, 1], [0.35, 1], CLAMP);
        return (
          <g key={i} transform={`translate(${cx.toFixed(1)}, ${cy.toFixed(1)}) scale(${sc.toFixed(4)})`}>
            <TapedLabel
              text={lbl}
              x={0}
              y={0}
              appearFrame={0}
              localFrame={999}
              fps={fps}
              tone={i % 2 === 0 ? 'cream' : 'gold'}
              rotate={rot}
              seed={i + 31}
              showTape={false}
              fontSize={29}
            />
          </g>
        );
      })}

      {/* Peeling excuse tape ("ไม่คิดอะไร") */}
      <g
        transform={`translate(${tapeX.toFixed(1)}, ${tapeY.toFixed(1)}) rotate(${tapeRot.toFixed(1)})`}
        opacity={tapeOpacity}
        style={{ filter: C.shadowFilter }}
      >
        <g transform={`translate(${(-stripW / 2).toFixed(1)}, ${(-stripH / 2).toFixed(1)})`}>
          <path d={tornStripPath(stripW, stripH, 55)} fill={C.cream} />
          <text
            x={stripW / 2}
            y={stripH / 2 + 10}
            textAnchor="middle"
            fontFamily={THAI_FONT_FAMILY}
            fontWeight={700}
            fontSize={31}
            fill={C.plumDark}
          >
            {excuseLabel}
          </text>
        </g>
      </g>

      {/* Magnifying glass inspecting the heart before the unmask */}
      {magOpacity > 0.01 && (
        <g opacity={magOpacity}>
          <Magnifier x={magX} y={magY} s={1.15} rotate={-8} />
        </g>
      )}
    </CutoutStage>
  );
};

// ---------------------------------------------------------------------------
// Shot 6: cutout-mirror-polish — Heart looks in golden oval mirror + Quran/Hadith
// ---------------------------------------------------------------------------
const Look50MirrorPolish: React.FC<StyleShotArgs> = ({ scene, localFrame, durationFrames, fps }) => {
  const beats = extractBeats(scene, 2, 3);
  const arabicLines = splitArabicLines(scene.arabic);
  const hasEvidence = arabicLines.length > 0 || Boolean(scene.source);

  // Arc: 0..25% inspect (?) -> 25..62% spots appear (honest self-critique) -> 62..100% spots dissolve & sparkles bloom (istighfar/renewal)
  const p = localFrame / Math.max(1, durationFrames);
  const showQuestion = p < 0.24 && !hasEvidence;
  const spotsOpacity =
    p < 0.2
      ? 0
      : p < 0.58
        ? lerp(localFrame, durationFrames * 0.2, durationFrames * 0.34, 0, 1)
        : lerp(localFrame, durationFrames * 0.58, durationFrames * 0.78, 1, 0);
  const sparklesOpacity = lerp(localFrame, durationFrames * 0.64, durationFrames * 0.84, 0, 1);

  const mirrorY = hasEvidence ? 935 : 835;
  const heartY = hasEvidence ? 1055 : 965;
  const topLabel = beats[0] || 'เพื่ออะไร?';

  return (
    <AbsoluteFill>
      <CutoutStage frame={localFrame} floorY={1310}>
        {/* Our golden heart standing before the mirror */}
        <PaperHeart
          x={275}
          y={heartY}
          s={1.25}
          glow={0.25 + sparklesOpacity * 0.45}
          sparklesOpacity={sparklesOpacity * 0.65}
          frame={localFrame}
        />

        {/* Standing golden oval mirror */}
        <OvalMirror
          x={685}
          y={mirrorY}
          s={hasEvidence ? 1.15 : 1.32}
          frame={localFrame}
          spotsOpacity={spotsOpacity}
          sparklesOpacity={sparklesOpacity}
          questionMark={showQuestion}
        />

        {/* Taped reflection question above mirror */}
        {!hasEvidence && (
          <TapedLabel
            text={topLabel}
            x={685}
            y={525}
            appearFrame={10}
            localFrame={localFrame}
            fps={fps}
            tone="gold"
            rotate={-3}
            seed={41}
            fontSize={34}
          />
        )}

        {/* Second beat sticky note (e.g. "รู้ตัว • ขออภัย • ปรับปรุง") */}
        {beats[1] && !hasEvidence && (
          <TapedLabel
            text={beats[1]}
            x={290}
            y={645}
            appearFrame={Math.round(durationFrames * 0.55)}
            localFrame={localFrame}
            fps={fps}
            tone="cream"
            rotate={3}
            seed={42}
            fontSize={30}
          />
        )}
      </CutoutStage>

      {/* Authentic Quran / Hadith parchment card at upper safe zone (y = 215..555) */}
      {hasEvidence && (
        <div
          style={{
            position: 'absolute',
            top: 225,
            left: 84,
            right: 84,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            pointerEvents: 'none',
            opacity: lerp(localFrame, 4, 18, 0, 1),
          }}
        >
          <div
            style={{
              backgroundColor: C.cream,
              borderRadius: 16,
              padding: '24px 36px 22px 36px',
              boxShadow: '0 14px 30px rgba(24, 20, 44, 0.34)',
              borderTop: `6px solid ${C.gold}`,
              maxWidth: 900,
              width: '100%',
              textAlign: 'center',
            }}
          >
            {arabicLines.map((line, li) => (
              <div key={li} style={{ marginBottom: li < arabicLines.length - 1 ? 6 : 0 }}>
                <ArabicText
                  text={line}
                  fontSize={arabicLines.length > 1 ? 42 : 48}
                  color={C.plumDark}
                  glow={false}
                  startFrame={6 + li * 10}
                  durationFrames={24}
                  splitMode="word"
                  wordStagger={4}
                />
              </div>
            ))}
            {scene.source && (
              <div
                style={{
                  marginTop: 12,
                  fontFamily: THAI_FONT_FAMILY,
                  fontWeight: 700,
                  fontSize: 28,
                  lineHeight: 1.45,
                  color: C.plumSoft,
                }}
              >
                {scene.source}
              </div>
            )}
          </div>
        </div>
      )}
    </AbsoluteFill>
  );
};

// ---------------------------------------------------------------------------
// Shot 7: cutout-two-hearts — Golden two-way rule: guard YOUR heart (✓) vs don't judge others (✕)
// ---------------------------------------------------------------------------
const Look50TwoHearts: React.FC<StyleShotArgs> = ({ scene, localFrame, durationFrames, fps }) => {
  const beats = extractBeats(scene, 2, 3);
  const leftLabel = scene.compare?.leftTitle || scene.compare?.leftLabel || beats[0] || 'ระวังหัวใจตัวเอง';
  const rightLabel = scene.compare?.rightTitle || scene.compare?.rightLabel || beats[1] || 'ระวังล้วงใจคนอื่น';
  const isDialogueEnding =
    !scene.compare && /(สนทนา|ตัวเราเอง|เริ่มใหม่|วัลลอฮุอะอฺลัม|กลับไปหา|ใกล้ชิด)/i.test(scene.narration || scene.title || '');

  const halfF = Math.round(durationFrames * 0.45);
  const returnF = Math.round(durationFrames * 0.76);

  if (isDialogueEnding) {
    // Gentle closing: our golden heart conversing with itself in the oval mirror
    return (
      <CutoutStage frame={localFrame} floorY={1310}>
        <PaperHeart x={285} y={965} s={1.35} glow={0.55} sparklesOpacity={0.6} frame={localFrame} />
        <OvalMirror x={695} y={845} s={1.32} frame={localFrame} sparklesOpacity={0.75} />
        <SpeechBubble
          text="..."
          x={290}
          y={745}
          appearFrame={8}
          localFrame={localFrame}
          fps={fps}
          tone="cream"
          tailSide="left"
        />
        <SpeechBubble
          text="?"
          x={695}
          y={525}
          appearFrame={Math.round(durationFrames * 0.28)}
          localFrame={localFrame}
          fps={fps}
          tone="gold"
          tailSide="right"
        />
        <SpeechBubble
          text={beats[0]?.slice(0, 14) || 'เริ่มจากใจเรา'}
          x={315}
          y={585}
          appearFrame={Math.round(durationFrames * 0.54)}
          localFrame={localFrame}
          fps={fps}
          tone="cream"
          tailSide="left"
        />
      </CutoutStage>
    );
  }

  // Magnifier glides from OUR golden heart -> OTHER lavender heart (blocked by ✕) -> returns to OUR heart
  const magX =
    localFrame < halfF
      ? lerp(localFrame, 6, halfF - 6, 360, 315)
      : localFrame < returnF
        ? lerp(localFrame, halfF, halfF + 18, 315, 725)
        : lerp(localFrame, returnF, returnF + 18, 725, 325);
  const magY =
    localFrame < halfF
      ? lerp(localFrame, 6, halfF - 6, 860, 895)
      : localFrame < returnF
        ? lerp(localFrame, halfF, halfF + 18, 895, 885)
        : lerp(localFrame, returnF, returnF + 18, 885, 895);

  const xPop = usePop(localFrame, halfF + 12, fps);
  const selfGlow = localFrame < halfF || localFrame >= returnF ? 0.65 : 0.25;

  return (
    <CutoutStage frame={localFrame} floorY={1310}>
      {/* Floating polaroid above */}
      <TapedPolaroid
        x={540}
        y={425}
        w={220}
        h={246}
        label={beats[2] || 'เจตนาเบื้องหลัง'}
        icon={inferIcon(scene.narration || scene.title || '', 0)}
        appearFrame={6}
        localFrame={localFrame}
        fps={fps}
        rotate={-2}
      />

      {/* Left: OUR golden heart */}
      <PaperHeart
        x={295}
        y={920}
        s={1.38}
        fill={C.gold}
        glow={selfGlow}
        sparklesOpacity={selfGlow * 0.6}
        frame={localFrame}
      />
      <TapedLabel
        text={leftLabel}
        x={295}
        y={1145}
        appearFrame={8}
        localFrame={localFrame}
        fps={fps}
        tone="gold"
        rotate={-2}
        seed={61}
        fontSize={27}
      />

      {/* Right: OTHER person's muted heart */}
      <PaperHeart
        x={785}
        y={920}
        s={1.25}
        fill={C.lavenderSoft}
        glow={0}
        frame={localFrame + 18}
      />
      <TapedLabel
        text={rightLabel}
        x={785}
        y={1145}
        appearFrame={halfF}
        localFrame={localFrame}
        fps={fps}
        tone="cream"
        rotate={2}
        seed={62}
        fontSize={27}
      />

      {/* Magnifier moving between hearts */}
      <Magnifier x={magX} y={magY} s={1.1} rotate={-10} />

      {/* Gentle coral X badge warning against judging others' hearts */}
      {xPop.visible && (
        <g
          transform={`translate(785, ${(745 + xPop.ty).toFixed(1)}) scale(${xPop.scale.toFixed(4)})`}
          opacity={xPop.opacity}
          style={{ filter: C.shadowFilter }}
        >
          <circle cx={0} cy={0} r={42} fill={C.cream} />
          <circle cx={0} cy={0} r={34} fill={C.coral} />
          <line x1={-14} y1={-14} x2={14} y2={14} stroke={C.creamWarm} strokeWidth={8} strokeLinecap="round" />
          <line x1={14} y1={-14} x2={-14} y2={14} stroke={C.creamWarm} strokeWidth={8} strokeLinecap="round" />
        </g>
      )}
    </CutoutStage>
  );
};

// ---------------------------------------------------------------------------
// Shot 8 (Primary): cutout-prop-stage — AI-drawn topic-specific papercut prop + beats
// ---------------------------------------------------------------------------
const Look50PropStage: React.FC<StyleShotArgs> = ({ scene, sceneIndex, localFrame, durationFrames, fps, tokens }) => {
  const { hero, held, extras } = scenePropsOf(scene);
  const beats = extractBeats(scene, 2, 4);
  const beatFrames = computeBeatFrames(beats.length, durationFrames, scene.cues, scene.startFrame);
  const fallbackIcon = inferIcon(`${scene.title || ''} ${scene.narration || ''}`, sceneIndex);

  const labelSlots: Array<[number, number, number, 'gold' | 'cream']> = [
    [275, 395, -4.5, 'gold'],
    [805, 425, 4.2, 'cream'],
    [270, 1140, 3.0, 'cream'],
    [810, 1145, -3.5, 'gold'],
  ];
  const extraSlots: Array<[number, number, number]> = [
    [215, 685, -7],
    [865, 675, 6],
  ];

  const haloScale = 1 + Math.sin(localFrame * 0.05) * 0.03;

  return (
    <CutoutStage frame={localFrame} floorY={1295} showHorizonAccent>
      {/* Layered papercut backdrop medallion behind the hero prop */}
      <g transform={`translate(540, 795) scale(${haloScale.toFixed(4)})`} style={{ filter: C.shadowSoft }}>
        <circle cx={0} cy={0} r={310} fill={C.lavender} opacity={0.42} />
        <circle cx={0} cy={0} r={245} fill={C.cream} opacity={0.22} />
        <circle cx={0} cy={0} r={190} fill={C.gold} opacity={0.14} />
      </g>

      {/* Subtle paper plinth on floor */}
      <g style={{ filter: C.shadowFilter }}>
        <rect x={235} y={1185} width={610} height={34} rx={12} fill={C.plum} />
        <rect x={255} y={1175} width={570} height={16} rx={8} fill={C.gold} opacity={0.85} />
      </g>

      {/* Topic-specific AI-drawn hero papercut object (falls back to cutout icon if absent) */}
      <PropShadow x={540} y={1176} w={360} color={C.plumDark} opacity={0.28} />
      <g style={{ filter: C.shadowDeep }}>
        {hero ? (
          <StoryProp
            prop={hero}
            x={540}
            y={1172}
            size={560}
            anchor="ground"
            frame={localFrame}
            fps={fps}
            tokens={tokens}
            at={4}
            enter="pop"
          />
        ) : (
          <g transform="translate(540, 845) scale(3.4)">
            <CutoutIcon kind={fallbackIcon} />
          </g>
        )}
      </g>

      {/* Optional held or extra AI-drawn props popping in beside hero */}
      {[...(held ? [held] : []), ...extras].slice(0, 2).map((prop, i) => {
        const [ex, ey, rot] = extraSlots[i];
        const bf = beatFrames[Math.min(i + 1, beatFrames.length - 1)] ?? 18 + i * 16;
        return (
          <g key={prop.id} style={{ filter: C.shadowFilter }}>
            <StoryProp
              prop={prop}
              x={ex}
              y={ey}
              size={225}
              anchor="center"
              frame={localFrame}
              fps={fps}
              tokens={tokens}
              at={bf}
              enter="pop"
              rotate={rot}
            />
          </g>
        );
      })}

      {/* Word-synced torn paper labels */}
      {beats.map((text, i) => {
        const [lx, ly, rot, tone] = labelSlots[i] || [540, 360, 0, 'gold'];
        return (
          <TapedLabel
            key={i}
            text={text}
            x={lx}
            y={ly}
            appearFrame={beatFrames[i]}
            localFrame={localFrame}
            fps={fps}
            tone={tone}
            rotate={rot}
            seed={70 + i}
            fontSize={31}
          />
        );
      })}
    </CutoutStage>
  );
};

// ---------------------------------------------------------------------------
// Shot 9 (Primary): cutout-scene-diorama — Multi-layer papercut frame with StoryProp
// ---------------------------------------------------------------------------
const Look50SceneDiorama: React.FC<StyleShotArgs> = ({ scene, sceneIndex, localFrame, durationFrames, fps, tokens }) => {
  const { hero, held, extras } = scenePropsOf(scene);
  const beats = extractBeats(scene, 2, 4);
  const beatFrames = computeBeatFrames(beats.length, durationFrames, scene.cues, scene.startFrame);
  const fallbackIcon = inferIcon(`${scene.title || ''} ${scene.narration || ''}`, sceneIndex + 2);
  const t = sceneTexts(scene);

  const bubbleSlots: Array<[number, number, 'left' | 'right']> = [
    [325, 425, 'left'],
    [755, 465, 'right'],
    [325, 1145, 'left'],
    [755, 1145, 'right'],
  ];

  const drift = Math.sin(localFrame * 0.045) * 8;

  return (
    <CutoutStage frame={localFrame} floorY={1310}>
      {/* Layered paper diorama frame with tape corners */}
      <g style={{ filter: C.shadowDeep }}>
        <rect x={115} y={290} width={850} height={835} rx={26} fill={C.cream} />
        <rect x={139} y={314} width={802} height={787} rx={16} fill={C.skyDeep} />
        {/* Layered paper hills / horizon inside diorama */}
        <path
          d="M139,960 Q360,865 560,930 T941,910 L941,1101 L139,1101 Z"
          fill={C.lavender}
          opacity={0.75}
        />
        <path
          d="M139,1015 Q420,965 670,1010 T941,995 L941,1101 L139,1101 Z"
          fill={C.plum}
        />
      </g>

      {/* Masking tape strips pinning top corners of diorama frame */}
      <rect x={140} y={266} width={118} height={36} rx={3} fill={C.tape} transform="rotate(-12 199 284)" />
      <rect x={822} y={266} width={118} height={36} rx={3} fill={C.tape} transform="rotate(11 881 284)" />

      {/* Drifting paper clouds inside frame */}
      <g transform={`translate(${drift.toFixed(1)}, 0)`} opacity={0.45}>
        <ellipse cx={300} cy={410} rx={86} ry={28} fill={C.creamWarm} />
        <ellipse cx={765} cy={385} rx={72} ry={24} fill={C.creamWarm} />
      </g>

      {/* Scene header badge pinned to top edge */}
      {t.title && (
        <TapedLabel
          text={t.title.slice(0, 22)}
          x={540}
          y={290}
          appearFrame={2}
          localFrame={localFrame}
          fps={fps}
          tone="gold"
          rotate={-1.2}
          seed={81}
          fontSize={30}
        />
      )}

      {/* Hero StoryProp inside the diorama */}
      <PropShadow x={540} y={1020} w={340} color={C.plumDark} opacity={0.34} />
      <g style={{ filter: C.shadowFilter }}>
        {hero ? (
          <StoryProp
            prop={hero}
            x={540}
            y={1016}
            size={500}
            anchor="ground"
            frame={localFrame}
            fps={fps}
            tokens={tokens}
            at={6}
            enter="rise"
          />
        ) : (
          <g transform="translate(540, 725) scale(3.1)">
            <CutoutIcon kind={fallbackIcon} />
          </g>
        )}
      </g>

      {/* Secondary prop tucked on left/right */}
      {(extras[0] || held) && (
        <g style={{ filter: C.shadowFilter }}>
          <StoryProp
            prop={(extras[0] || held)!}
            x={255}
            y={820}
            size={205}
            anchor="center"
            frame={localFrame}
            fps={fps}
            tokens={tokens}
            at={beatFrames[1] ?? 22}
            enter="pop"
            rotate={-6}
          />
        </g>
      )}
      {extras[1] && (
        <g style={{ filter: C.shadowFilter }}>
          <StoryProp
            prop={extras[1]}
            x={825}
            y={815}
            size={195}
            anchor="center"
            frame={localFrame}
            fps={fps}
            tokens={tokens}
            at={beatFrames[2] ?? 36}
            enter="pop"
            rotate={6}
          />
        </g>
      )}

      {/* Speech bubbles / beat callouts */}
      {beats.map((b, i) => {
        const [bx, by, side] = bubbleSlots[i] || [540, 1145, 'left'];
        return (
          <SpeechBubble
            key={i}
            text={b}
            x={bx}
            y={by}
            appearFrame={beatFrames[i]}
            localFrame={localFrame}
            fps={fps}
            tone={i % 2 === 0 ? 'cream' : 'gold'}
            tailSide={side}
          />
        );
      })}
    </CutoutStage>
  );
};

// ---------------------------------------------------------------------------
// Shot 10 (Primary): cutout-split-contrast — Two papercut panels comparing 2 paths/ideas
// ---------------------------------------------------------------------------
const Look50SplitContrast: React.FC<StyleShotArgs> = ({ scene, sceneIndex, localFrame, durationFrames, fps, tokens }) => {
  const { hero, extras } = scenePropsOf(scene);
  const beats = extractBeats(scene, 2, 4);
  const leftTitle = scene.compare?.leftTitle || scene.compare?.leftLabel || beats[0] || 'ทางเลือกแรก';
  const rightTitle = scene.compare?.rightTitle || scene.compare?.rightLabel || beats[1] || 'ทางเลือกใหม่';
  const leftSub = scene.compare?.leftItems?.[0] || beats[2] || '';
  const rightSub = scene.compare?.rightItems?.[0] || beats[3] || '';

  const halfF = Math.round(durationFrames * 0.36);
  const leftPop = usePop(localFrame, 6, fps);
  const rightPop = usePop(localFrame, halfF, fps);

  return (
    <CutoutStage frame={localFrame} floorY={1310}>
      {/* Left card — muted lavender tone */}
      {leftPop.visible && (
        <g
          transform={`translate(295, ${(745 + leftPop.ty).toFixed(1)}) rotate(-2) scale(${leftPop.scale.toFixed(4)})`}
          opacity={leftPop.opacity}
          style={{ filter: C.shadowDeep }}
        >
          <rect x={-205} y={-360} width={410} height={720} rx={24} fill={C.cream} />
          <rect x={-187} y={-342} width={374} height={684} rx={16} fill={C.lavender} />
          <rect x={-55} y={-382} width={110} height={36} rx={3} fill={C.tape} />
        </g>
      )}

      {/* Right card — warm gold highlight tone */}
      {rightPop.visible && (
        <g
          transform={`translate(785, ${(745 + rightPop.ty).toFixed(1)}) rotate(2) scale(${rightPop.scale.toFixed(4)})`}
          opacity={rightPop.opacity}
          style={{ filter: C.shadowDeep }}
        >
          <rect x={-205} y={-360} width={410} height={720} rx={24} fill={C.cream} />
          <rect x={-187} y={-342} width={374} height={684} rx={16} fill={C.plum} />
          <rect x={-55} y={-382} width={110} height={36} rx={3} fill={C.tape} />
        </g>
      )}

      {/* Visuals inside Left & Right cards */}
      <g style={{ filter: C.shadowFilter }}>
        {extras[0] ? (
          <StoryProp prop={extras[0]} x={295} y={770} size={270} anchor="center" frame={localFrame} fps={fps} tokens={tokens} at={10} enter="pop" />
        ) : (
          <g transform="translate(295, 760) scale(2.15)" opacity={leftPop.opacity}>
            <CutoutIcon kind={inferIcon(leftTitle, sceneIndex)} />
          </g>
        )}
      </g>

      <g style={{ filter: C.shadowFilter }}>
        {hero ? (
          <StoryProp prop={hero} x={785} y={910} size={310} anchor="ground" frame={localFrame} fps={fps} tokens={tokens} at={halfF + 4} enter="pop" />
        ) : (
          <g transform="translate(785, 760) scale(2.15)" opacity={rightPop.opacity}>
            <CutoutIcon kind={inferIcon(rightTitle, sceneIndex + 3)} />
          </g>
        )}
      </g>

      {/* Top & bottom torn labels for both sides */}
      <TapedLabel
        text={leftTitle.slice(0, 18)}
        x={295}
        y={475}
        appearFrame={8}
        localFrame={localFrame}
        fps={fps}
        tone="cream"
        rotate={-2.5}
        seed={91}
        fontSize={29}
      />
      <TapedLabel
        text={rightTitle.slice(0, 18)}
        x={785}
        y={475}
        appearFrame={halfF}
        localFrame={localFrame}
        fps={fps}
        tone="gold"
        rotate={2.5}
        seed={92}
        fontSize={29}
      />
      {leftSub && (
        <TapedLabel
          text={leftSub.slice(0, 18)}
          x={295}
          y={1045}
          appearFrame={18}
          localFrame={localFrame}
          fps={fps}
          tone="cream"
          rotate={1.5}
          seed={93}
          fontSize={25}
          showTape={false}
        />
      )}
      {rightSub && (
        <TapedLabel
          text={rightSub.slice(0, 18)}
          x={785}
          y={1045}
          appearFrame={halfF + 12}
          localFrame={localFrame}
          fps={fps}
          tone="gold"
          rotate={-1.5}
          seed={94}
          fontSize={25}
          showTape={false}
        />
      )}

      {/* Center VS / arrow badge */}
      <g
        transform={`translate(540, 745) scale(${rightPop.visible ? rightPop.scale.toFixed(4) : '0.001'})`}
        opacity={rightPop.opacity}
        style={{ filter: C.shadowFilter }}
      >
        <circle cx={0} cy={0} r={44} fill={C.gold} stroke={C.cream} strokeWidth={6} />
        <path d="M-14,0 L14,0 M4,-12 L16,0 L4,12" stroke={C.plumDark} strokeWidth={7} strokeLinecap="round" strokeLinejoin="round" fill="none" />
      </g>
    </CutoutStage>
  );
};

// ---------------------------------------------------------------------------
// Shot 11 (Primary): cutout-evidence-scroll — Quran/Hadith parchment scroll + topic StoryProp
// ---------------------------------------------------------------------------
const Look50EvidenceScroll: React.FC<StyleShotArgs> = ({ scene, sceneIndex, localFrame, durationFrames, fps, tokens }) => {
  const { hero, extras } = scenePropsOf(scene);
  const beats = extractBeats(scene, 1, 3);
  const beatFrames = computeBeatFrames(beats.length, durationFrames, scene.cues, scene.startFrame);
  const arabicLines = splitArabicLines(scene.arabic);
  const hasEvidence = arabicLines.length > 0 || Boolean(scene.source);
  const fallbackIcon = inferIcon(`${scene.title || ''} ${scene.narration || ''}`, sceneIndex + 5);
  const t = sceneTexts(scene);

  return (
    <AbsoluteFill>
      <CutoutStage frame={localFrame} floorY={1310} showHorizonAccent>
        {/* Warm golden paper halo behind bottom prop */}
        <circle cx={540} cy={980} r={215} fill={C.gold} opacity={0.18} style={{ filter: 'blur(28px)' }} />

        {/* Topic-specific StoryProp resting gracefully below the scripture scroll */}
        <PropShadow x={540} y={1215} w={300} color={C.plumDark} opacity={0.28} />
        <g style={{ filter: C.shadowDeep }}>
          {hero ? (
            <StoryProp
              prop={hero}
              x={540}
              y={1210}
              size={430}
              anchor="ground"
              frame={localFrame}
              fps={fps}
              tokens={tokens}
              at={10}
              enter="rise"
            />
          ) : (
            <g transform="translate(540, 995) scale(2.6)">
              <CutoutIcon kind={fallbackIcon} />
            </g>
          )}
        </g>

        {extras[0] && (
          <g style={{ filter: C.shadowFilter }}>
            <StoryProp
              prop={extras[0]}
              x={215}
              y={1010}
              size={180}
              anchor="center"
              frame={localFrame}
              fps={fps}
              tokens={tokens}
              at={24}
              enter="pop"
              rotate={-6}
            />
          </g>
        )}

        {/* Word-synced beat labels flanking the prop */}
        {beats.slice(0, 2).map((b, i) => (
          <TapedLabel
            key={i}
            text={b}
            x={i === 0 ? 250 : 830}
            y={795 + i * 70}
            appearFrame={beatFrames[i] ?? 14 + i * 16}
            localFrame={localFrame}
            fps={fps}
            tone={i === 0 ? 'gold' : 'cream'}
            rotate={i === 0 ? -3.5 : 3.5}
            seed={100 + i}
            fontSize={28}
          />
        ))}
      </CutoutStage>

      {/* Torn parchment evidence / quote card in upper safe zone */}
      <div
        style={{
          position: 'absolute',
          top: 225,
          left: 84,
          right: 84,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          pointerEvents: 'none',
          opacity: lerp(localFrame, 4, 18, 0, 1),
        }}
      >
        <div
          style={{
            backgroundColor: C.cream,
            borderRadius: 18,
            padding: '26px 36px 24px 36px',
            boxShadow: '0 16px 32px rgba(24, 20, 44, 0.34)',
            borderTop: `6px solid ${C.gold}`,
            borderBottom: `4px solid ${C.plumSoft}`,
            maxWidth: 900,
            width: '100%',
            textAlign: 'center',
          }}
        >
          {hasEvidence ? (
            <>
              {arabicLines.map((line, li) => (
                <div key={li} style={{ marginBottom: li < arabicLines.length - 1 ? 6 : 0 }}>
                  <ArabicText
                    text={line}
                    fontSize={arabicLines.length > 1 ? 42 : 48}
                    color={C.plumDark}
                    glow={false}
                    startFrame={6 + li * 10}
                    durationFrames={24}
                    splitMode="word"
                    wordStagger={4}
                  />
                </div>
              ))}
              {scene.source && (
                <div
                  style={{
                    marginTop: 12,
                    fontFamily: THAI_FONT_FAMILY,
                    fontWeight: 700,
                    fontSize: 28,
                    lineHeight: 1.45,
                    color: C.plumSoft,
                  }}
                >
                  {scene.source}
                </div>
              )}
            </>
          ) : (
            <div
              style={{
                fontFamily: THAI_FONT_FAMILY,
                fontWeight: 700,
                fontSize: 38,
                lineHeight: 1.45,
                color: C.plumDark,
              }}
            >
              {scene.quote?.text || t.title}
            </div>
          )}
        </div>
      </div>
    </AbsoluteFill>
  );
};

// ---------------------------------------------------------------------------
// Registry definition for look-50
// ---------------------------------------------------------------------------
export const BATCH_V: StyleDirectorDef[] = [
  {
    styleId: 'look-50',
    shots: {
      'cutout-prop-stage': Look50PropStage,
      'cutout-scene-diorama': Look50SceneDiorama,
      'cutout-split-contrast': Look50SplitContrast,
      'cutout-evidence-scroll': Look50EvidenceScroll,
      'cutout-polaroid-wall': Look50PolaroidWall,
      'cutout-story-frame': Look50StoryFrame,
      'cutout-label-storm': Look50LabelStorm,
      'cutout-shelf-showcase': Look50ShelfShowcase,
      'cutout-heart-unmask': Look50HeartUnmask,
      'cutout-mirror-polish': Look50MirrorPolish,
      'cutout-two-hearts': Look50TwoHearts,
    },
    shotLabels: {
      'cutout-prop-stage': 'เวทีกระดาษตัดโชว์วัตถุใหม่เฉพาะเรื่อง (StoryProp) + ป้ายกระดาษฉีกเด้งตามคำพูด',
      'cutout-scene-diorama': 'กรอบภาพกระดาษตัดหลายชั้นจัดวางวัตถุเฉพาะเรื่อง + ฟองคำพูดเด้งทีละคำ',
      'cutout-split-contrast': 'การ์ดกระดาษตัด 2 ฝั่งเปรียบเทียบ 2 มุมมอง / 2 ทางเลือก พร้อมวัตถุเฉพาะเรื่อง',
      'cutout-evidence-scroll': 'การ์ดม้วนสารอายะฮ์/หะดีษภาษาอาหรับ+แหล่งอ้างอิง คู่กับวัตถุเฉพาะเรื่องด้านล่าง',
      'cutout-polaroid-wall': '(เสริม) กำแพงโพลารอยด์แปะเทปเด้งทีละใบตามคำพูด',
      'cutout-story-frame': '(เสริม) กรอบมือถือ/สตอรีขอบครีมพร้อมฟองคำพูดเด้งทีละฟอง',
      'cutout-label-storm': '(เสริม) ตัวละครกลางจอพร้อมป้ายกระดาษฉีกแปะเทปเด้งล้อมรอบทีละคำ',
      'cutout-shelf-showcase': '(เสริม) ชั้นวาง 3 ชั้นแสดงสิ่งของเด้งทีละชิ้น',
      'cutout-heart-unmask': '(เสริม) ลอกเทปคำอ้างออกจากหัวใจทองเผยป้ายเจตนาที่ซ่อนอยู่',
      'cutout-mirror-polish': '(เสริม) หัวใจทองส่องกระจกวงรีกรอบทอง + การ์ดอายะฮ์/หะดีษ',
      'cutout-two-hearts': '(เสริม) หัวใจสองดวงกับแว่นขยาย ระวังใจตัวเอง vs อย่ารีบตัดสินใคร',
    },
    infer(scene: StudioScene) {
      if (scene.arabic || scene.source) {
        return 'cutout-evidence-scroll';
      }
      if (scene.compare) {
        return 'cutout-split-contrast';
      }
      if (hasStoryProps(scene)) {
        return 'cutout-prop-stage';
      }
      const text = `${scene.title || ''} ${scene.narration || ''}`;
      if (/(สตอรี|มือถือ|หน้าจอ|โพสต์|แชท)/i.test(text)) {
        return 'cutout-story-frame';
      }
      if (scene.visual === 'steps') {
        return 'cutout-shelf-showcase';
      }
      if (scene.visual === 'bullets') {
        return 'cutout-label-storm';
      }
      return 'cutout-scene-diorama';
    },
  },
];
