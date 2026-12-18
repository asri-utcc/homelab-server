import React from 'react';
import { Img, interpolate, random, staticFile } from 'remotion';
import { THAI_FONT_FAMILY } from '../../components/ThaiFontLoader';
import { DIO, clamp01, easeInOutCubic, easeOutBack, easeOutCubic, prog } from '../../components/diorama/engine';

// ============================================================================
// PAPER LABEL & POINTER (signature style from reference reel)
// ============================================================================

export const PaperNote: React.FC<{
  x: number;
  y: number;
  text: string;
  sub?: string;
  tone?: 'cream' | 'gold' | 'red' | 'teal';
  appear: number;
  until?: number;
  frame: number;
  pointerTo?: [number, number];
  align?: 'left' | 'center' | 'right';
}> = ({ x, y, text, sub, tone = 'cream', appear, until, frame, pointerTo, align = 'center' }) => {
  const inP = clamp01((frame - appear) / 10);
  const outP = until !== undefined ? clamp01((until - frame) / 8) : 1;
  const alpha = Math.min(inP, outP);
  if (alpha <= 0.01) return null;

  const pop = easeOutBack(inP, 1.6);
  const bg =
    tone === 'gold'
      ? '#F6D57A'
      : tone === 'red'
        ? '#B83A2D'
        : tone === 'teal'
          ? '#D6ECEA'
          : '#F7EFE0';
  const fg = tone === 'red' ? '#FFFFFF' : DIO.ink;
  const tx = align === 'left' ? '0%' : align === 'right' ? '-100%' : '-50%';

  return (
    <>
      {pointerTo && (
        <svg
          width={1080}
          height={1920}
          viewBox="0 0 1080 1920"
          style={{ position: 'absolute', inset: 0, pointerEvents: 'none', opacity: alpha, zIndex: 25 }}
        >
          <path
            d={`M ${x} ${y + 22} Q ${(x + pointerTo[0]) / 2} ${pointerTo[1] - 10} ${pointerTo[0]} ${pointerTo[1]}`}
            fill="none"
            stroke={DIO.ink}
            strokeWidth={3}
            strokeDasharray="6 4"
            strokeLinecap="round"
          />
          <circle cx={pointerTo[0]} cy={pointerTo[1]} r={6.5} fill={DIO.highlight} stroke={DIO.ink} strokeWidth={2.5} />
        </svg>
      )}
      <div
        style={{
          position: 'absolute',
          left: x,
          top: y,
          transform: `translate(${tx}, -50%) scale(${(0.86 + 0.14 * pop).toFixed(3)})`,
          opacity: alpha,
          background: bg,
          color: fg,
          border: `2.5px solid ${DIO.ink}`,
          borderRadius: 12,
          padding: '8px 18px 10px',
          fontFamily: THAI_FONT_FAMILY,
          fontWeight: 800,
          fontSize: 30,
          lineHeight: 1.38,
          whiteSpace: 'nowrap',
          boxShadow: '0 6px 0 rgba(58, 48, 38, 0.18)',
          zIndex: 28,
          pointerEvents: 'none',
        }}
      >
        <div>{text}</div>
        {sub ? (
          <div style={{ fontSize: 23, fontWeight: 700, opacity: 0.82, lineHeight: 1.35, paddingTop: 2 }}>{sub}</div>
        ) : null}
      </div>
    </>
  );
};

// ============================================================================
// TOP YEAR / ERA RIBBON (for Timeline scenes 6 & 7)
// ============================================================================

export const ERA_STEPS = [
  { id: 'hajar', tag: 'ยุคแรก', label: 'ฮาญัร · อิสมาอีล' },
  { id: 'jurhum', tag: 'ถูกกลบ', label: 'เผ่าญุรฮุม' },
  { id: 'abdul', tag: 'ขุดพบใหม่', label: 'อับดุลมุฏฏอลิบ' },
  { id: 'house', tag: 'โบราณ', label: 'อาคาร & รอกตักน้ำ' },
  { id: '1964', tag: '1964', label: 'ย้ายลงใต้ดิน' },
  { id: '2010', tag: '2010', label: 'โครงการกุดัย' },
] as const;

export const EraTimelineRibbon: React.FC<{
  activeIndex: number; // continuous 0..5
  opacity: number;
}> = ({ activeIndex, opacity }) => {
  if (opacity <= 0.01) return null;
  const itemW = 290;
  const shift = 540 - (activeIndex * itemW + itemW / 2);

  return (
    <div
      style={{
        position: 'absolute',
        top: 222,
        left: 48,
        right: 48,
        height: 112,
        overflow: 'hidden',
        opacity,
        zIndex: 35,
        pointerEvents: 'none',
        borderRadius: 18,
        background: 'rgba(247, 239, 224, 0.94)',
        border: `2.5px solid ${DIO.ink}`,
        boxShadow: '0 7px 0 rgba(58, 48, 38, 0.16)',
      }}
    >
      {/* Center indicator needle */}
      <div
        style={{
          position: 'absolute',
          left: '50%',
          bottom: 0,
          transform: 'translateX(-50%)',
          width: 0,
          height: 0,
          borderLeft: '11px solid transparent',
          borderRight: '11px solid transparent',
          borderBottom: `12px solid ${DIO.red}`,
          zIndex: 3,
        }}
      />
      <div
        style={{
          position: 'absolute',
          top: 0,
          left: -48,
          height: '100%',
          display: 'flex',
          alignItems: 'center',
          transform: `translateX(${shift.toFixed(1)}px)`,
        }}
      >
        {ERA_STEPS.map((st, idx) => {
          const dist = Math.abs(idx - activeIndex);
          const isActive = dist < 0.5;
          const sc = interpolate(dist, [0, 1], [1.06, 0.88], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });
          const op = interpolate(dist, [0, 1.5], [1, 0.48], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });
          return (
            <div
              key={st.id}
              style={{
                width: itemW,
                flexShrink: 0,
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                transform: `scale(${sc.toFixed(3)})`,
                opacity: op,
                fontFamily: THAI_FONT_FAMILY,
              }}
            >
              <div
                style={{
                  fontSize: 32,
                  fontWeight: 900,
                  lineHeight: 1.25,
                  color: isActive ? '#9E2A2B' : DIO.ink,
                }}
              >
                {st.tag}
              </div>
              <div style={{ fontSize: 22, fontWeight: 700, color: DIO.inkSoft, lineHeight: 1.3 }}>
                {st.label}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};

// ============================================================================
// SUBTERRANEAN CROSS-SECTION STAGE (Scenes 3 & 4)
// ============================================================================

export const CrossSectionStage: React.FC<{
  mode: 'layers' | 'core';
  lf: number;
  fps: number;
  cueStarts: number[];
}> = ({ mode, lf, fps, cueStarts }) => {
  const cue = (i: number, fb: number) => cueStarts[Math.min(Math.max(0, i), Math.max(0, cueStarts.length - 1))] ?? fb;

  // Camera vertical pan down the 30m shaft (world Y in SVG units: 0 = surface, 1560 = -30m)
  const panY =
    mode === 'layers'
      ? interpolate(lf, [0, cue(3, 150), cue(5, 250)], [0, 120, 215], {
          extrapolateLeft: 'clamp',
          extrapolateRight: 'clamp',
        })
      : interpolate(lf, [0, 40], [215, 240], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });

  const zoom =
    mode === 'layers'
      ? interpolate(lf, [0, 24], [0.98, 1.0], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' })
      : 1.0;

  // Surface coordinates inside SVG (world origin y=520 is Mataf top)
  const ySurface = 520;
  const yBasementTop = 566;
  const yBasementBot = 706;
  const yAlluvBot = 1120; // ~13.5m
  const yBedrockBot = 1560; // ~30m

  const sandReveal = mode === 'core' ? 1 : easeOutCubic(prog(lf, cue(3, 140), 22));
  const rockReveal = mode === 'core' ? 1 : easeOutCubic(prog(lf, cue(5, 230), 22));
  const fissureFlow = mode === 'core' ? easeOutCubic(prog(lf, 8, 45)) : 0;
  const pumpFlow = mode === 'core' ? easeOutCubic(prog(lf, cue(5, 220), 28)) : 0;
  const waveShift = (lf * 3.5) % 44;

  // Deterministic sand & gravel speckles
  const pebbles = React.useMemo(() => {
    const arr: Array<{ cx: number; cy: number; r: number; c: string }> = [];
    for (let i = 0; i < 65; i++) {
      const cx = 135 + random(`px-${i}`) * 810;
      const cy = yBasementBot + 16 + random(`py-${i}`) * (yAlluvBot - yBasementBot - 32);
      const r = 3 + random(`pr-${i}`) * 5;
      arr.push({ cx, cy, r, c: i % 3 === 0 ? '#9E8561' : '#B59B76' });
    }
    return arr;
  }, []);

  return (
    <div style={{ position: 'absolute', inset: 0, overflow: 'hidden', background: DIO.paper }}>
      {/* Parchment vignette & grain */}
      <svg
        width={1080}
        height={1920}
        viewBox="0 0 1080 1920"
        style={{ position: 'absolute', inset: 0, pointerEvents: 'none', zIndex: 1 }}
      >
        <defs>
          <radialGradient id="xs-vig" cx="50%" cy="46%" r="75%">
            <stop offset="55%" stopColor={DIO.paperShade} stopOpacity={0} />
            <stop offset="100%" stopColor={DIO.paperShade} stopOpacity={0.85} />
          </radialGradient>
          <filter id="xs-grain" x="0" y="0" width="100%" height="100%">
            <feTurbulence type="fractalNoise" baseFrequency="0.85" numOctaves={2} seed={11} />
            <feColorMatrix values="0 0 0 0 0.23  0 0 0 0 0.19  0 0 0 0 0.15  0 0 0 0.08 0" />
          </filter>
        </defs>
        <rect width={1080} height={1920} fill="url(#xs-vig)" />
        <rect width={1080} height={1920} filter="url(#xs-grain)" />
      </svg>

      {/* Top parchment header fade so scrolling cutaway never collides with top badges */}
      <div
        style={{
          position: 'absolute',
          top: 0,
          left: 0,
          right: 0,
          height: 295,
          background: `linear-gradient(180deg, ${DIO.paper} 68%, rgba(239,230,211,0) 100%)`,
          zIndex: 8,
          pointerEvents: 'none',
        }}
      />

      {/* Camera-panned geological cutaway */}
      <div
        style={{
          position: 'absolute',
          inset: 0,
          transform: `translateY(${(-panY).toFixed(1)}px) scale(${zoom.toFixed(3)})`,
          transformOrigin: '540px 880px',
          zIndex: 4,
        }}
      >
        <svg width={1080} height={1700} viewBox="0 0 1080 1700" style={{ overflow: 'visible' }}>
          <defs>
            <clipPath id="shaft-clip">
              <rect x={470} y={yBasementTop + 26} width={140} height={yBedrockBot - yBasementTop - 46} rx={10} />
            </clipPath>
            <linearGradient id="water-grad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#4EA8DE" stopOpacity={0.88} />
              <stop offset="100%" stopColor="#1D6FA3" stopOpacity={0.96} />
            </linearGradient>
          </defs>

          {/* Sky / Upper Mataf backdrop */}
          <rect x={110} y={400} width={860} height={120} rx={12} fill="#F8F3E8" stroke={DIO.ink} strokeWidth={2.5} />
          {/* Tiny Kaaba silhouette on left of Mataf to show ~20m offset */}
          <rect x={155} y={415} width={88} height={105} fill={DIO.kiswa} stroke={DIO.ink} strokeWidth={2.5} />
          <rect x={155} y={442} width={88} height={13} fill={DIO.gold} />
          <rect x={212} y={472} width={15} height={26} fill={DIO.gold} />
          {/* Distance dimension ~20 m */}
          <line x1={250} y1={470} x2={525} y2={470} stroke={DIO.red} strokeWidth={3} strokeDasharray="8 6" />
          <circle cx={250} cy={470} r={4} fill={DIO.red} />
          <circle cx={525} cy={470} r={4} fill={DIO.red} />
          <rect x={335} y={445} width={104} height={38} rx={10} fill={DIO.white} stroke={DIO.ink} strokeWidth={2} />
          <text x={387} y={472} textAnchor="middle" fontFamily={THAI_FONT_FAMILY} fontWeight={800} fontSize={23} fill={DIO.ink}>
            ~20 ม.
          </text>

          {/* Faceless pilgrims on marble top */}
          {[320, 410, 665, 760, 845].map((px, i) => {
            const walkX = px + Math.sin(lf * 0.05 + i) * 14;
            return (
              <g key={`pil-${i}`} transform={`translate(${walkX}, ${ySurface - 4})`}>
                <rect x={-7} y={-28} width={14} height={24} rx={7} fill={DIO.white} stroke={DIO.ink} strokeWidth={2} />
                <circle cx={0} cy={-35} r={6} fill={DIO.sand} stroke={DIO.ink} strokeWidth={1.8} />
              </g>
            );
          })}

          {/* Layer 1: Marble Mataf slab (0 m) */}
          <rect x={110} y={ySurface} width={860} height={yBasementTop - ySurface} fill={DIO.marble} stroke={DIO.ink} strokeWidth={3} />
          {[190, 290, 390, 490, 590, 690, 790, 890].map((gx) => (
            <line key={gx} x1={gx} y1={ySurface} x2={gx} y2={yBasementTop} stroke={DIO.inkFaint} strokeWidth={2} />
          ))}

          {/* Layer 2: 1964 Basement room */}
          <rect x={110} y={yBasementTop} width={860} height={yBasementBot - yBasementTop} fill="#DFD5C3" stroke={DIO.ink} strokeWidth={3} />
          {/* Subterranean chamber cutout centered around shaft */}
          <rect x={370} y={yBasementTop + 14} width={340} height={yBasementBot - yBasementTop - 16} rx={8} fill="#F4EDE0" stroke={DIO.ink} strokeWidth={2.5} />
          {/* Glass barrier indicator */}
          <rect x={442} y={yBasementTop + 34} width={196} height={92} rx={6} fill="rgba(162, 210, 235, 0.35)" stroke="#4A7C9B" strokeWidth={2.5} />
          {/* Stone well rim inside basement */}
          <rect x={460} y={yBasementBot - 44} width={160} height={44} rx={4} fill={DIO.stone} stroke={DIO.ink} strokeWidth={2.5} />

          {/* Layer 3: Wadi Ibrahim Alluvium (~13.5 m) */}
          <g opacity={sandReveal}>
            <rect x={110} y={yBasementBot} width={860} height={yAlluvBot - yBasementBot} fill="#D9C39E" stroke={DIO.ink} strokeWidth={3} />
            {/* Sedimentary bands */}
            <path d={`M112 ${yBasementBot + 95} Q 340 ${yBasementBot + 115} 540 ${yBasementBot + 95} T 968 ${yBasementBot + 102}`} fill="none" stroke="rgba(110,85,52,0.28)" strokeWidth={3} />
            <path d={`M112 ${yBasementBot + 225} Q 360 ${yBasementBot + 205} 540 ${yBasementBot + 230} T 968 ${yBasementBot + 220}`} fill="none" stroke="rgba(110,85,52,0.28)" strokeWidth={3} />
            <path d={`M112 ${yBasementBot + 335} Q 380 ${yBasementBot + 355} 540 ${yBasementBot + 335} T 968 ${yBasementBot + 345}`} fill="none" stroke="rgba(110,85,52,0.28)" strokeWidth={3} />
            {pebbles.map((p, i) => (
              <circle key={i} cx={p.cx} cy={p.cy} r={p.r} fill={p.c} opacity={0.65} />
            ))}
          </g>

          {/* Layer 4: Hard Bedrock down to ~30m */}
          <g opacity={rockReveal}>
            <rect x={110} y={yAlluvBot} width={860} height={yBedrockBot - yAlluvBot} fill="#83796E" stroke={DIO.ink} strokeWidth={3} />
            {/* Weathered transition band (~0.5m) */}
            <rect x={110} y={yAlluvBot} width={860} height={24} fill="#A39583" stroke={DIO.ink} strokeWidth={2} />
            {/* Bedrock fracture lines */}
            <path d={`M130 ${yAlluvBot + 110} L 280 ${yAlluvBot + 150} L 470 ${yAlluvBot + 195}`} fill="none" stroke="#4D453D" strokeWidth={4} strokeLinecap="round" />
            <path d={`M950 ${yAlluvBot + 85} L 780 ${yAlluvBot + 145} L 610 ${yAlluvBot + 170}`} fill="none" stroke="#4D453D" strokeWidth={4} strokeLinecap="round" />
            <path d={`M140 ${yAlluvBot + 290} L 340 ${yAlluvBot + 270} L 470 ${yAlluvBot + 315}`} fill="none" stroke="#4D453D" strokeWidth={4} strokeLinecap="round" />
            <path d={`M940 ${yAlluvBot + 315} L 750 ${yAlluvBot + 335} L 610 ${yAlluvBot + 295}`} fill="none" stroke="#4D453D" strokeWidth={4} strokeLinecap="round" />
          </g>

          {/* Central Well Shaft (cuts through basement → alluvium → bedrock) */}
          <rect
            x={470}
            y={yBasementTop + 26}
            width={140}
            height={yBedrockBot - yBasementTop - 46}
            rx={10}
            fill="#4B4239"
            stroke={DIO.ink}
            strokeWidth={3.5}
          />
          {/* Stone masonry upper lining */}
          {Array.from({ length: 14 }).map((_, i) => (
            <line
              key={`sh-${i}`}
              x1={470}
              y1={yBasementBot + i * 28}
              x2={610}
              y2={yBasementBot + i * 28}
              stroke="rgba(255,253,247,0.16)"
              strokeWidth={2}
            />
          ))}

          {/* Water inside the shaft */}
          <g clipPath="url(#shaft-clip)">
            {(() => {
              const waterTop = mode === 'layers' ? yAlluvBot + 80 : interpolate(fissureFlow, [0, 1], [yAlluvBot + 90, yAlluvBot - 35]);
              return (
                <>
                  <rect x={468} y={waterTop} width={144} height={yBedrockBot - waterTop + 20} fill="url(#water-grad)" />
                  <path
                    d={`M ${460 - waveShift} ${waterTop} Q ${482 - waveShift} ${waterTop - 8} ${504 - waveShift} ${waterTop} T ${548 - waveShift} ${waterTop} T ${592 - waveShift} ${waterTop} T ${636 - waveShift} ${waterTop} T ${680 - waveShift} ${waterTop} L 680 ${waterTop + 24} L 460 ${waterTop + 24} Z`}
                    fill="#72C4F2"
                    opacity={0.75}
                  />
                </>
              );
            })()}
          </g>

          {/* Animated water seepage streams from 3 rock fissures (Core Reveal mode) */}
          {fissureFlow > 0.02 && (
            <g opacity={fissureFlow}>
              {/* Left fissure (Black Stone corner direction) */}
              <path
                d={`M 180 ${yAlluvBot + 125} L 280 ${yAlluvBot + 150} L 472 ${yAlluvBot + 195}`}
                fill="none"
                stroke="#5BC0EB"
                strokeWidth={9}
                strokeDasharray="18 12"
                strokeDashoffset={-lf * 2.8}
                strokeLinecap="round"
              />
              {/* Right upper fissure (Abu Qubais / Safa direction) */}
              <path
                d={`M 910 ${yAlluvBot + 100} L 780 ${yAlluvBot + 145} L 608 ${yAlluvBot + 170}`}
                fill="none"
                stroke="#5BC0EB"
                strokeWidth={9}
                strokeDasharray="18 12"
                strokeDashoffset={-lf * 2.8}
                strokeLinecap="round"
              />
              {/* Right lower fissure (Marwa direction) */}
              <path
                d={`M 900 ${yAlluvBot + 320} L 750 ${yAlluvBot + 335} L 608 ${yAlluvBot + 295}`}
                fill="none"
                stroke="#5BC0EB"
                strokeWidth={9}
                strokeDasharray="18 12"
                strokeDashoffset={-lf * 2.8}
                strokeLinecap="round"
              />
            </g>
          )}

          {/* Pumping pipe rising from shaft */}
          <rect x={528} y={yBasementTop + 60} width={24} height={yBedrockBot - yBasementTop - 160} rx={6} fill="#CBD5E1" stroke={DIO.ink} strokeWidth={2.5} />
          {pumpFlow > 0.02 && (
            <line
              x1={540}
              y1={yBedrockBot - 110}
              x2={540}
              y2={yBasementTop + 70}
              stroke="#38BDF8"
              strokeWidth={10}
              strokeDasharray="16 14"
              strokeDashoffset={lf * 4.5}
              opacity={pumpFlow}
              strokeLinecap="round"
            />
          )}

          {/* Left Vertical Depth Ruler */}
          <g>
            <line x1={112} y1={ySurface} x2={112} y2={yBedrockBot} stroke={DIO.red} strokeWidth={3.5} strokeDasharray="10 6" />
            {[
              { y: ySurface, txt: '0 ม.' },
              { y: yAlluvBot, txt: '13.5 ม.' },
              { y: yBedrockBot, txt: '~30 ม.' },
            ].map((tk) => (
              <g key={tk.txt}>
                <line x1={98} y1={tk.y} x2={126} y2={tk.y} stroke={DIO.red} strokeWidth={3.5} />
                <rect x={44} y={tk.y - 20} width={90} height={38} rx={9} fill={DIO.white} stroke={DIO.ink} strokeWidth={2} />
                <text x={89} y={tk.y + 7} textAnchor="middle" fontFamily={THAI_FONT_FAMILY} fontWeight={800} fontSize={22} fill={DIO.red}>
                  {tk.txt}
                </text>
              </g>
            ))}
          </g>
        </svg>

        {/* Paper labels inside the panned coordinate space */}
        {mode === 'layers' && (
          <>
            <PaperNote
              x={770}
              y={435}
              text="ลานหินอ่อนมะฏอฟ"
              appear={cue(0, 8)}
              until={cue(3, 145)}
              frame={lf}
              pointerTo={[720, ySurface + 10]}
            />
            <PaperNote
              x={765}
              y={620}
              text="ห้องใต้ดิน (ปี 1964)"
              sub="ย้ายปากบ่อลงใต้ลาน"
              tone="gold"
              appear={cue(1, 55)}
              until={cue(5, 240)}
              frame={lf}
              pointerTo={[625, 640]}
            />
            <PaperNote
              x={755}
              y={890}
              text="ชั้นทรายตะกอน ~13.5 ม."
              sub="หุบเขาวาดีอิบรอฮีม"
              appear={cue(3, 140)}
              frame={lf}
              pointerTo={[615, 915]}
            />
            <PaperNote
              x={755}
              y={1275}
              text="ชั้นหินแข็ง · ลึกรวม ~30 ม."
              tone="red"
              appear={cue(5, 230)}
              frame={lf}
              pointerTo={[612, 1330]}
            />
          </>
        )}

        {mode === 'core' && (
          <>
            <PaperNote
              x={275}
              y={1175}
              text="ฝั่งหินดำ"
              sub="ทิศกะอ์บะฮ์"
              tone="teal"
              appear={cue(2, 70)}
              frame={lf}
              pointerTo={[365, yAlluvBot + 170]}
            />
            <PaperNote
              x={815}
              y={1140}
              text="ฝั่งอบูกุบัยส์"
              sub="และเนินศอฟา"
              tone="teal"
              appear={cue(3, 115)}
              frame={lf}
              pointerTo={[740, yAlluvBot + 150]}
            />
            <PaperNote
              x={810}
              y={1360}
              text="ฝั่งมัรวะฮ์"
              tone="teal"
              appear={cue(4, 165)}
              frame={lf}
              pointerTo={[745, yAlluvBot + 330]}
            />
            <PaperNote
              x={540}
              y={1020}
              text="ปั๊มควบคุม 11–18.5 ลิตร/วินาที"
              sub="รักษาระดับน้ำยั่งยืน"
              tone="gold"
              appear={cue(5, 215)}
              frame={lf}
              pointerTo={[540, 1100]}
            />
          </>
        )}
      </div>
    </div>
  );
};

// ============================================================================
// TIMELINE EVOLUTION STAGE (Scenes 6 & 7)
// ============================================================================

export const TimelineStage: React.FC<{
  part: 'early' | 'modern';
  lf: number;
  dur: number;
  cueStarts: number[];
}> = ({ part, lf, dur, cueStarts }) => {
  const cue = (i: number, fb: number) => cueStarts[Math.min(Math.max(0, i), Math.max(0, cueStarts.length - 1))] ?? fb;

  // Continuous era index 0..5 across scenes 6 & 7
  const activeIndex =
    part === 'early'
      ? interpolate(lf, [0, cue(2, dur * 0.42), cue(3, dur * 0.68), dur], [0, 1, 2, 2.25], {
          extrapolateLeft: 'clamp',
          extrapolateRight: 'clamp',
        })
      : interpolate(lf, [0, cue(2, dur * 0.35), cue(4, dur * 0.7), dur], [3, 4, 5, 5], {
          extrapolateLeft: 'clamp',
          extrapolateRight: 'clamp',
        });

  // Sub-phases
  const buryProg = part === 'early' ? easeInOutCubic(prog(lf, cue(2, dur * 0.38), 32)) : 0;
  const digProg = part === 'early' ? easeOutCubic(prog(lf, cue(3, dur * 0.66), 34)) : 1;
  const houseHide = part === 'modern' ? easeInOutCubic(prog(lf, cue(2, dur * 0.34), 28)) : 0;
  const kudaiShow = part === 'modern' ? easeOutBack(prog(lf, cue(4, dur * 0.68), 26), 1.4) : 0;

  // Archival photo polaroids (show during modern part era 3)
  const photo0In = part === 'modern' ? easeOutBack(prog(lf, 8, 18), 1.4) : 0;
  const photo0Out = part === 'modern' ? clamp01((cue(2, dur * 0.36) - lf) / 10) : 0;
  const photoAlpha = Math.min(photo0In, photo0Out);

  const ripple = (lf * 0.12) % 1;

  return (
    <div style={{ position: 'absolute', inset: 0, overflow: 'hidden', background: DIO.paper }}>
      {/* Background vignette & grain */}
      <svg width={1080} height={1920} viewBox="0 0 1080 1920" style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }}>
        <defs>
          <radialGradient id="tl-vig" cx="50%" cy="50%" r="75%">
            <stop offset="52%" stopColor={DIO.paperShade} stopOpacity={0} />
            <stop offset="100%" stopColor={DIO.paperShade} stopOpacity={0.85} />
          </radialGradient>
        </defs>
        <rect width={1080} height={1920} fill="url(#tl-vig)" />
      </svg>

      {/* Top scrolling year/era ribbon */}
      <EraTimelineRibbon activeIndex={activeIndex} opacity={1} />

      {/* Center evolving well stage */}
      <svg width={1080} height={1920} viewBox="0 0 1080 1920" style={{ position: 'absolute', inset: 0 }}>
        {/* Ground desert or marble platform */}
        <ellipse
          cx={540}
          cy={1130}
          rx={410}
          ry={120}
          fill={part === 'early' ? '#DFCCA8' : houseHide > 0.5 ? DIO.marble : '#E4D8C1'}
          stroke={DIO.ink}
          strokeWidth={3.5}
        />

        {/* Desert dunes in early era */}
        {part === 'early' && (
          <path
            d="M 110 1080 Q 260 980 420 1070 T 760 1060 T 970 1085"
            fill="none"
            stroke="#B69B71"
            strokeWidth={4}
          />
        )}

        {/* Marble tile rings after 1964 */}
        {part === 'modern' && houseHide > 0.2 && (
          <g opacity={houseHide}>
            <ellipse cx={540} cy={1130} rx={320} ry={88} fill="none" stroke={DIO.inkFaint} strokeWidth={2.5} strokeDasharray="10 8" />
            <ellipse cx={540} cy={1130} rx={220} ry={58} fill="none" stroke={DIO.inkFaint} strokeWidth={2.5} />
          </g>
        )}

        {/* Stone Well Rim (present in early Hajar, buried under Jurhum, re-dug by Abdul-Muttalib, or visible before 1964) */}
        {(() => {
          const sandCover = part === 'early' ? buryProg * (1 - digProg) : 0;
          const rimOpacity = part === 'early' ? 1 - sandCover * 0.85 : 1 - houseHide * 0.7;
          return (
            <g opacity={rimOpacity} transform={`translate(540, 1085)`}>
              {/* Stone well cylinder */}
              <path d="M -95 0 L -95 58 A 95 28 0 0 0 95 58 L 95 0 Z" fill={DIO.stone} stroke={DIO.ink} strokeWidth={3.5} />
              <ellipse cx={0} cy={0} rx={95} ry={28} fill="#766A5C" stroke={DIO.ink} strokeWidth={3.5} />
              <ellipse cx={0} cy={4} rx={72} ry={20} fill="#3F7EA6" stroke={DIO.ink} strokeWidth={2.5} />
              {/* Spring water ripple */}
              <ellipse
                cx={0}
                cy={4}
                rx={18 + ripple * 48}
                ry={5 + ripple * 13}
                fill="none"
                stroke="#BCE7FD"
                strokeWidth={3}
                opacity={1 - ripple}
              />
            </g>
          );
        })()}

        {/* Jurhum Sand Mound covering the well */}
        {part === 'early' && buryProg * (1 - digProg) > 0.05 && (
          <g opacity={buryProg * (1 - digProg)}>
            <path
              d="M 380 1135 Q 540 995 700 1135 Z"
              fill="#CBB189"
              stroke={DIO.ink}
              strokeWidth={3.5}
            />
            <text x={540} y={1095} textAnchor="middle" fontFamily={THAI_FONT_FAMILY} fontWeight={800} fontSize={28} fill={DIO.ink}>
              ถูกกลบใต้ทราย
            </text>
          </g>
        )}

        {/* Historic Well-House + Pulley (before 1964) */}
        {part === 'modern' && houseHide < 0.98 && (
          <g
            opacity={1 - houseHide}
            transform={`translate(540, ${(1085 - houseHide * 180).toFixed(1)})`}
          >
            {/* Pillars */}
            <rect x={-110} y={-210} width={22} height={210} fill={DIO.brick} stroke={DIO.ink} strokeWidth={3} />
            <rect x={88} y={-210} width={22} height={210} fill={DIO.brick} stroke={DIO.ink} strokeWidth={3} />
            {/* Roof / Dome */}
            <rect x={-128} y={-236} width={256} height={32} rx={6} fill={DIO.stone} stroke={DIO.ink} strokeWidth={3} />
            <path d="M -86 -236 A 86 78 0 0 1 86 -236 Z" fill="#C9B38C" stroke={DIO.ink} strokeWidth={3} />
            {/* Pulley & Rope */}
            <line x1={0} y1={-204} x2={0} y2={-20} stroke={DIO.ink} strokeWidth={3} strokeDasharray="5 3" />
            <circle cx={0} cy={-165} r={16} fill={DIO.gold} stroke={DIO.ink} strokeWidth={2.5} />
            <rect x={-14} y={-44} width={28} height={26} rx={4} fill={DIO.goldDeep} stroke={DIO.ink} strokeWidth={2.5} />
          </g>
        )}

        {/* 1964 Underground Chamber Indicator */}
        {part === 'modern' && houseHide > 0.25 && (
          <g opacity={houseHide}>
            <rect x={445} y={1145} width={190} height={110} rx={12} fill="#E6DEC8" stroke={DIO.ink} strokeWidth={3} strokeDasharray="8 5" />
            <ellipse cx={540} cy={1200} rx={52} ry={16} fill="#3F7EA6" stroke={DIO.ink} strokeWidth={2.5} />
            <text x={540} y={1242} textAnchor="middle" fontFamily={THAI_FONT_FAMILY} fontWeight={800} fontSize={23} fill={DIO.ink}>
              ห้องใต้ดิน (1964)
            </text>
          </g>
        )}

        {/* 2010 Kudai Pipeline & Plant */}
        {part === 'modern' && kudaiShow > 0.05 && (
          <g opacity={clamp01(kudaiShow)} transform={`translate(0, ${((1 - clamp01(kudaiShow)) * 40).toFixed(1)})`}>
            {/* Underground pipeline from basement to right */}
            <path
              d="M 635 1200 L 760 1200 L 760 950 L 820 950"
              fill="none"
              stroke="#3B82F6"
              strokeWidth={10}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <path
              d="M 635 1200 L 760 1200 L 760 950 L 820 950"
              fill="none"
              stroke="#E0F2FE"
              strokeWidth={4}
              strokeDasharray="12 10"
              strokeDashoffset={-lf * 3}
            />
            {/* Kudai modern plant box */}
            <rect x={795} y={840} width={205} height={150} rx={16} fill="#F8FAFC" stroke={DIO.ink} strokeWidth={3} />
            <rect x={815} y={862} width={165} height={36} rx={8} fill="#38BDF8" stroke={DIO.ink} strokeWidth={2} />
            <text x={897} y={888} textAnchor="middle" fontFamily={THAI_FONT_FAMILY} fontWeight={800} fontSize={22} fill={DIO.ink}>
              โครงการกุดัย 2010
            </text>
            <text x={897} y={936} textAnchor="middle" fontFamily={THAI_FONT_FAMILY} fontWeight={700} fontSize={22} fill={DIO.ink}>
              กรอง UV · บรรจุขวด
            </text>
            <text x={897} y={968} textAnchor="middle" fontFamily={THAI_FONT_FAMILY} fontWeight={700} fontSize={20} fill={DIO.inkSoft}>
              ห่างมัสยิด ~5 กม.
            </text>
          </g>
        )}
      </svg>

      {/* Archival Real Photos (Public Domain / CC BY-SA 2.0) during early modern segment */}
      {photoAlpha > 0.02 && (
        <div
          style={{
            position: 'absolute',
            top: 422,
            left: 58,
            right: 58,
            display: 'flex',
            justifyContent: 'space-between',
            gap: 24,
            opacity: photoAlpha,
            transform: `scale(${(0.92 + 0.08 * photoAlpha).toFixed(3)})`,
            zIndex: 22,
          }}
        >
          <div
            style={{
              flex: 1,
              background: DIO.white,
              border: `3px solid ${DIO.ink}`,
              borderRadius: 16,
              padding: 10,
              transform: 'rotate(-2.2deg)',
              boxShadow: '0 8px 0 rgba(58,48,38,0.18)',
            }}
          >
            <Img src={staticFile('footage/zamzam/photo0.jpg')} style={{ width: '100%', height: 245, objectFit: 'cover', borderRadius: 10 }} />
            <div style={{ textAlign: 'center', fontFamily: THAI_FONT_FAMILY, fontWeight: 700, fontSize: 21, color: DIO.ink, paddingTop: 6 }}>
              บ่อซัมซัมยุคก่อนปรับปรุง (Public Domain)
            </div>
          </div>
          <div
            style={{
              flex: 1,
              background: DIO.white,
              border: `3px solid ${DIO.ink}`,
              borderRadius: 16,
              padding: 10,
              transform: 'rotate(2.2deg)',
              boxShadow: '0 8px 0 rgba(58,48,38,0.18)',
            }}
          >
            <Img src={staticFile('footage/zamzam/photo4.jpg')} style={{ width: '100%', height: 245, objectFit: 'cover', borderRadius: 10 }} />
            <div style={{ textAlign: 'center', fontFamily: THAI_FONT_FAMILY, fontWeight: 700, fontSize: 21, color: DIO.ink, paddingTop: 6 }}>
              ปากบ่อและรอกตักน้ำเดิม (พิพิธภัณฑ์มักกะฮ์)
            </div>
          </div>
        </div>
      )}

      {/* Paper Notes synced to cues */}
      {part === 'early' && (
        <>
          <PaperNote
            x={540}
            y={770}
            text="น้ำพุกลางหุบเขา"
            sub="สมัยท่านหญิงฮาญัร · อิสมาอีล"
            tone="teal"
            appear={cue(0, 6)}
            until={cue(2, dur * 0.4)}
            frame={lf}
            pointerTo={[540, 1045]}
          />
          <PaperNote
            x={540}
            y={770}
            text="ยุคเผ่าญุรฮุม · บ่อถูกกลบ"
            tone="red"
            appear={cue(2, dur * 0.4)}
            until={cue(3, dur * 0.68)}
            frame={lf}
            pointerTo={[540, 1045]}
          />
          <PaperNote
            x={540}
            y={770}
            text="ท่านอับดุลมุฏฏอลิบ ขุดพบใหม่"
            sub="ตามบันทึกซีเราะฮ์"
            tone="gold"
            appear={cue(3, dur * 0.68)}
            frame={lf}
            pointerTo={[540, 1045]}
          />
        </>
      )}

      {part === 'modern' && (
        <>
          <PaperNote
            x={290}
            y={815}
            text="อาคารเหนือบ่อ & รอกตักน้ำ"
            appear={cue(0, 6)}
            until={cue(2, dur * 0.35)}
            frame={lf}
            pointerTo={[450, 920]}
          />
          <PaperNote
            x={540}
            y={700}
            text="ปี 1964 รื้ออาคารบนลาน"
            sub="ขยายพื้นที่เฏาะวาฟ · ย้ายลงใต้ดิน"
            tone="gold"
            appear={cue(2, dur * 0.35)}
            until={cue(4, dur * 0.68)}
            frame={lf}
            pointerTo={[540, 1120]}
          />
        </>
      )}
    </div>
  );
};
