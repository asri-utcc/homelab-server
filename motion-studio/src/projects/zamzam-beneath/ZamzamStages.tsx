import React from 'react';
import { Img, interpolate, staticFile } from 'remotion';
import { THAI_FONT_FAMILY } from '../../components/ThaiFontLoader';
import { DIO, clamp01, easeOutBack, easeOutCubic } from '../../components/diorama/engine';

// ============================================================================
// PAPER NOTE v2 (Torn-Parchment Documentary Callout + Clean Curved Leader)
// ============================================================================

export const PaperNote: React.FC<{
  x: number;
  y: number;
  text: string;
  sub?: string;
  tone?: 'cream' | 'gold' | 'red' | 'teal' | 'dark';
  appear: number;
  until?: number;
  frame: number;
  pointerTo?: [number, number];
  align?: 'left' | 'center' | 'right';
  maxWidth?: number;
}> = ({ x, y, text, sub, tone = 'cream', appear, until, frame, pointerTo, align = 'center', maxWidth = 860 }) => {
  const inP = clamp01((frame - appear) / 10);
  const outP = until !== undefined ? clamp01((until - frame) / 9) : 1;
  const alpha = Math.min(inP, outP);
  if (alpha <= 0.01) return null;

  const pop = easeOutBack(inP, 1.45);
  const stylesByTone = {
    cream: { bg: 'rgba(250, 244, 232, 0.96)', fg: '#2C241B', border: '#5A4A38', pin: '#D97706' },
    gold:  { bg: 'rgba(250, 224, 146, 0.97)', fg: '#2A2116', border: '#7A5410', pin: '#B45309' },
    red:   { bg: 'rgba(176, 48, 38, 0.96)',   fg: '#FFFFFF', border: '#6B1A13', pin: '#FDE68A' },
    teal:  { bg: 'rgba(218, 244, 246, 0.96)', fg: '#0E3A44', border: '#0F6674', pin: '#0284C7' },
    dark:  { bg: 'rgba(20, 26, 36, 0.90)',    fg: '#F8F4EC', border: 'rgba(250, 204, 21, 0.72)', pin: '#FACC15' },
  }[tone];

  const tx = align === 'left' ? '0%' : align === 'right' ? '-100%' : '-50%';

  // Leader anchor starts smoothly from the card edge toward pointerTo
  const startY = pointerTo ? (pointerTo[1] > y ? y + 36 : y - 36) : y;
  const startX =
    align === 'left' ? x + 64 : align === 'right' ? x - 64 : x;

  return (
    <>
      {pointerTo && (
        <svg
          width={1080}
          height={1920}
          viewBox="0 0 1080 1920"
          style={{ position: 'absolute', inset: 0, pointerEvents: 'none', opacity: alpha, zIndex: 26 }}
        >
          {/* Soft white outer stroke so leader stays legible on dark bedrock & real footage */}
          <path
            d={`M ${startX} ${startY} Q ${(startX + pointerTo[0]) / 2} ${(startY + pointerTo[1]) / 2} ${pointerTo[0]} ${pointerTo[1]}`}
            fill="none"
            stroke="rgba(255,253,247,0.82)"
            strokeWidth={7}
            strokeLinecap="round"
          />
          <path
            d={`M ${startX} ${startY} Q ${(startX + pointerTo[0]) / 2} ${(startY + pointerTo[1]) / 2} ${pointerTo[0]} ${pointerTo[1]}`}
            fill="none"
            stroke={stylesByTone.border}
            strokeWidth={3.2}
            strokeDasharray="8 6"
            strokeLinecap="round"
          />
          {/* Target ripple + glowing dot */}
          <circle cx={pointerTo[0]} cy={pointerTo[1]} r={15} fill="rgba(250, 204, 21, 0.28)" />
          <circle cx={pointerTo[0]} cy={pointerTo[1]} r={7.5} fill="#FACC15" stroke="#1E1812" strokeWidth={2.5} />
        </svg>
      )}

      <div
        style={{
          position: 'absolute',
          ...(align === 'right' ? { right: 1080 - x } : { left: x }),
          top: y,
          maxWidth,
          transform: `translate(${align === 'center' ? '-50%' : '0%'}, -50%) scale(${(0.88 + 0.12 * pop).toFixed(3)})`,
          opacity: alpha,
          background: stylesByTone.bg,
          color: stylesByTone.fg,
          border: `2.5px solid ${stylesByTone.border}`,
          borderRadius: 14,
          padding: '10px 22px 12px',
          fontFamily: THAI_FONT_FAMILY,
          fontWeight: 800,
          fontSize: 31,
          lineHeight: 1.4,
          whiteSpace: 'nowrap',
          boxShadow: '0 12px 30px rgba(20, 16, 12, 0.26), inset 0 1px 0 rgba(255,255,255,0.65)',
          backdropFilter: 'blur(6px)',
          zIndex: 29,
          pointerEvents: 'none',
          textAlign: align,
        }}
      >
        {/* Subtle parchment pin accent */}
        <div
          style={{
            position: 'absolute',
            top: -6,
            left: align === 'left' ? 22 : align === 'right' ? 'calc(100% - 34px)' : 'calc(50% - 6px)',
            width: 12,
            height: 12,
            borderRadius: 999,
            background: stylesByTone.pin,
            border: '2px solid #FFFDF7',
            boxShadow: '0 2px 4px rgba(0,0,0,0.28)',
          }}
        />
        <div>{text}</div>
        {sub ? (
          <div style={{ fontSize: 23, fontWeight: 700, opacity: 0.86, lineHeight: 1.38, paddingTop: 2 }}>{sub}</div>
        ) : null}
      </div>
    </>
  );
};

// ============================================================================
// DEPTH GAUGE HUD v2 (True Linear 1:1 Meter Elevation Ruler for Scenes 3 & 4)
// ============================================================================

export const DepthGaugeHUD: React.FC<{
  depthMeters: number; // 0.0 .. 30.5
  opacity: number;
}> = ({ depthMeters, opacity }) => {
  if (opacity <= 0.01) return null;
  const clamped = Math.max(0, Math.min(30.5, depthMeters));
  const railTop = 370;
  const railH = 920;
  const yFor = (m: number) => railTop + (m / 30.5) * railH;
  const markerY = yFor(clamped);

  const ticks = [
    { m: 0,    label: '0 ม.',    sub: 'ลานหินอ่อน' },
    { m: 2.7,  label: '-2.7 ม.', sub: 'ห้องใต้ดิน' },
    { m: 13.5, label: '-13.5 ม.', sub: 'ชั้นทราย' },
    { m: 30.0, label: '-30 ม.',  sub: 'ชั้นหินแข็ง' },
  ];

  return (
    <div
      style={{
        position: 'absolute',
        left: 26,
        top: 0,
        bottom: 0,
        width: 170,
        opacity,
        pointerEvents: 'none',
        zIndex: 32,
        fontFamily: THAI_FONT_FAMILY,
      }}
    >
      {/* Vertical frosted glass track */}
      <div
        style={{
          position: 'absolute',
          left: 14,
          top: railTop - 16,
          width: 10,
          height: railH + 32,
          borderRadius: 999,
          background: 'rgba(26, 22, 18, 0.42)',
          border: '1.5px solid rgba(255, 250, 240, 0.55)',
        }}
      />
      {/* Active water-blue fill bar down to current depth */}
      <div
        style={{
          position: 'absolute',
          left: 16,
          top: railTop,
          width: 6,
          height: Math.max(8, markerY - railTop),
          borderRadius: 999,
          background: 'linear-gradient(180deg, #FACC15 0%, #38BDF8 55%, #0284C7 100%)',
        }}
      />

      {/* True linear 1:1 scale ticks (fade out gracefully when gliding readout pill passes over) */}
      {ticks.map((tk) => {
        const ty = yFor(tk.m);
        const passed = clamped >= tk.m - 0.6;
        const nearActive = Math.abs(clamped - tk.m) < 2.2;
        return (
          <div
            key={tk.label}
            style={{
              position: 'absolute',
              left: 28,
              top: ty - 16,
              display: 'flex',
              alignItems: 'center',
              gap: 8,
              opacity: nearActive ? 0 : 1,
            }}
          >
            <div
              style={{
                width: 14,
                height: 3,
                background: passed ? '#FACC15' : 'rgba(255,253,247,0.65)',
                borderRadius: 2,
              }}
            />
            <div
              style={{
                background: passed ? 'rgba(24, 20, 16, 0.80)' : 'rgba(24, 20, 16, 0.50)',
                color: passed ? '#FFFDF7' : 'rgba(255,253,247,0.78)',
                borderRadius: 8,
                padding: '2px 10px 4px',
                fontSize: 20,
                fontWeight: 800,
                lineHeight: 1.3,
                whiteSpace: 'nowrap',
                border: passed ? '1.5px solid rgba(250, 204, 21, 0.65)' : '1px solid rgba(255,255,255,0.2)',
              }}
            >
              {tk.label}
            </div>
          </div>
        );
      })}

      {/* Live gliding depth readout pill */}
      <div
        style={{
          position: 'absolute',
          left: 2,
          top: markerY - 19,
          background: '#FACC15',
          color: '#1F1912',
          border: '2.5px solid #1F1912',
          borderRadius: 999,
          padding: '3px 13px 4px',
          fontSize: 22,
          fontWeight: 900,
          lineHeight: 1.28,
          whiteSpace: 'nowrap',
          boxShadow: '0 4px 12px rgba(0,0,0,0.32)',
        }}
      >
        {clamped < 0.3 ? '0.0 ม.' : `-${clamped.toFixed(1)} ม.`}
      </div>
    </div>
  );
};

// ============================================================================
// TOP YEAR / ERA RIBBON v2 (Smooth Edge-Fade Mask — Zero Character Clipping!)
// ============================================================================

export const ERA_STEPS = [
  { id: 'hajar',  tag: 'ยุคแรก',     label: 'ฮาญัร · อิสมาอีล' },
  { id: 'jurhum', tag: 'ถูกกลบ',     label: 'ยุคเผ่าญุรฮุม' },
  { id: 'abdul',  tag: 'ขุดพบใหม่',  label: 'อับดุลมุฏฏอลิบ' },
  { id: 'house',  tag: 'โบราณ',      label: 'กุบบะฮ์ & รอกตักน้ำ' },
  { id: '1964',   tag: '1964',       label: 'ย้ายลงใต้ดิน' },
  { id: '2010',   tag: '2010',       label: 'โครงการกุดัย 5 กม.' },
] as const;

export const EraTimelineRibbon: React.FC<{
  activeIndex: number; // continuous 0..5
  opacity: number;
}> = ({ activeIndex, opacity }) => {
  if (opacity <= 0.01) return null;
  const boxW = 984; // 1080 - 48*2
  const itemW = 310;
  const shift = boxW / 2 - (activeIndex * itemW + itemW / 2);

  return (
    <div
      style={{
        position: 'absolute',
        top: 214,
        left: 48,
        width: boxW,
        height: 112,
        overflow: 'hidden',
        opacity,
        zIndex: 35,
        pointerEvents: 'none',
        borderRadius: 18,
        background: 'rgba(250, 244, 232, 0.94)',
        border: `2.5px solid ${DIO.ink}`,
        boxShadow: '0 10px 24px rgba(24, 18, 12, 0.20)',
        backdropFilter: 'blur(6px)',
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
          zIndex: 5,
        }}
      />

      {/* Edge-faded inner track so neighboring eras fade gracefully without clipping */}
      <div
        style={{
          position: 'absolute',
          inset: 0,
          WebkitMaskImage: 'linear-gradient(90deg, transparent 0%, black 13%, black 87%, transparent 100%)',
          maskImage: 'linear-gradient(90deg, transparent 0%, black 13%, black 87%, transparent 100%)',
        }}
      >
        <div
          style={{
            position: 'absolute',
            top: 0,
            left: 0,
            height: '100%',
            display: 'flex',
            alignItems: 'center',
            transform: `translateX(${shift.toFixed(1)}px)`,
          }}
        >
          {ERA_STEPS.map((st, idx) => {
            const dist = Math.abs(idx - activeIndex);
            const isActive = dist < 0.45;
            const sc = interpolate(dist, [0, 1], [1.05, 0.86], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });
            const op = interpolate(dist, [0, 1.5], [1, 0.42], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });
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
                <div style={{ fontSize: 22, fontWeight: 700, color: DIO.inkSoft, lineHeight: 1.32 }}>
                  {st.label}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};

// ============================================================================
// ARCHIVAL POLAROID INSERT (Clean Non-Overlapping Corner Photo for Scene 7)
// ============================================================================

export const ArchivalPolaroid: React.FC<{
  src: string;
  caption: string;
  appear: number;
  until: number;
  frame: number;
}> = ({ src, caption, appear, until, frame }) => {
  const inP = clamp01((frame - appear) / 14);
  const outP = clamp01((until - frame) / 12);
  const alpha = Math.min(inP, outP);
  if (alpha <= 0.01) return null;

  const sc = 0.9 + 0.1 * easeOutCubic(inP);
  return (
    <div
      style={{
        position: 'absolute',
        top: 416,
        right: 42,
        width: 288,
        background: '#FFFDF7',
        border: `2.5px solid ${DIO.ink}`,
        borderRadius: 12,
        padding: '10px 10px 14px',
        boxShadow: '0 14px 28px rgba(20, 16, 12, 0.30)',
        transform: `rotate(2.2deg) scale(${sc.toFixed(3)})`,
        opacity: alpha,
        zIndex: 31,
        pointerEvents: 'none',
      }}
    >
      <div style={{ width: '100%', height: 228, overflow: 'hidden', borderRadius: 6, background: '#1A1612' }}>
        <Img src={staticFile(src)} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
      </div>
      <div
        style={{
          fontFamily: THAI_FONT_FAMILY,
          fontSize: 21,
          fontWeight: 800,
          color: DIO.ink,
          textAlign: 'center',
          paddingTop: 8,
          lineHeight: 1.35,
        }}
      >
        {caption}
      </div>
    </div>
  );
};
