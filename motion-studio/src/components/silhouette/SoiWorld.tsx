/**
 * look-48 world: one continuous Thai/Malay village lane (ซอย) at golden hour, flat-vector, drawn in
 * WORLD units and viewed through a 2D camera {cx, cy, z}. Layers have their own parallax.
 *
 *  x:  -400 ─ house (wooden shutters) ─ 640 ─ corner shop ─ 1420 ─ wall + big tree + hedge ─ 2280 ─ masjid ─ 3400
 *  y:  sky ↑ (down to −3600 for tilt-ups) · roofs ≈ 330 · wall base G = 1000 · lanes 1040 / 1110 / 1190
 */
import React from 'react';
import { random } from 'remotion';
import { THAI_FONT_FAMILY } from '../ThaiFontLoader';

export const G = 1000;
export const LANE = { back: 1040, mid: 1110, front: 1190 };
export const LANE_SCALE = { back: 0.93, mid: 1, front: 1.07 };

export interface Cam {
  cx: number;
  cy: number;
  z: number;
}

export interface CamKey extends Cam {
  f: number;
}

const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
export function camAt(keys: CamKey[], f: number): Cam {
  if (f <= keys[0].f) return keys[0];
  for (let i = 0; i < keys.length - 1; i++) {
    const a = keys[i];
    const b = keys[i + 1];
    if (f <= b.f) {
      const t = ease((f - a.f) / Math.max(1, b.f - a.f));
      return { cx: a.cx + (b.cx - a.cx) * t, cy: a.cy + (b.cy - a.cy) * t, z: a.z + (b.z - a.z) * t };
    }
  }
  return keys[keys.length - 1];
}

/** world → screen (1080×1920) */
export const toScreen = (cam: Cam, x: number, y: number): [number, number] => [
  (x - cam.cx) * cam.z + 540,
  (y - cam.cy) * cam.z + 960,
];

const ANCHOR = { x: 1600, y: 800 };
export const layerTransform = (cam: Cam, p: number, py = p) =>
  `translate(540 960) scale(${cam.z.toFixed(4)}) translate(${(-(ANCHOR.x + (cam.cx - ANCHOR.x) * p)).toFixed(2)} ${(-(ANCHOR.y + (cam.cy - ANCHOR.y) * py)).toFixed(2)})`;

// ---------------------------------------------------------------------------
// palette
// ---------------------------------------------------------------------------
export const W = {
  wallA: '#D9A679',
  wallB: '#E2B688',
  wallC: '#D29E72',
  wallShade: '#C08B60',
  coping: '#EAC596',
  roof: '#A4513A',
  roofDark: '#86402E',
  wood: '#85543A',
  woodDark: '#6A412D',
  frame: '#F0D2A6',
  teal: '#2F8A80',
  tealDark: '#266F68',
  interior: '#4A3224',
  shelf: '#7A5236',
  leafDark: '#557F42',
  leaf: '#6B9A52',
  leafLight: '#88B366',
  trunk: '#5B3A28',
  ground: '#93694B',
  groundDark: '#5E412F',
  curb: '#C49369',
  mosque: '#F1E5CD',
  mosqueShade: '#DCCBAA',
  dome: '#3F8A5E',
  domeLight: '#5AA676',
  gold: '#E2B553',
};

// ---------------------------------------------------------------------------
// building blocks
// ---------------------------------------------------------------------------
const Blob: React.FC<{ cx: number; cy: number; r: number; seed: string; n?: number; colors?: string[] }> = ({
  cx,
  cy,
  r,
  seed,
  n = 11,
  colors = [W.leafDark, W.leaf, W.leafLight],
}) => {
  const items: React.ReactNode[] = [];
  // three passes (dark base → mid → highlight), each a ring of overlapping circles
  colors.forEach((col, pass) => {
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + random(`${seed}a${pass}${i}`) * 0.5;
      const rr = r * (0.42 + random(`${seed}r${pass}${i}`) * 0.2) * (1 - pass * 0.18);
      const d = r * (0.48 - pass * 0.1) * (0.7 + random(`${seed}d${pass}${i}`) * 0.4);
      const ox = Math.cos(a) * d - pass * r * 0.08;
      const oy = Math.sin(a) * d * 0.72 - pass * r * 0.12;
      items.push(<circle key={`${pass}-${i}`} cx={cx + ox} cy={cy + oy} r={rr} fill={col} />);
    }
  });
  return <g>{items}</g>;
};

export const Tree: React.FC<{ x: number; base: number; h: number; r: number; seed: string; lean?: number }> = ({
  x,
  base,
  h,
  r,
  seed,
  lean = 0,
}) => (
  <g>
    <path
      d={`M ${x - 22} ${base} Q ${x - 10 + lean * 0.3} ${base - h * 0.5} ${x - 8 + lean} ${base - h} L ${x + 10 + lean} ${base - h} Q ${x + 14 + lean * 0.3} ${base - h * 0.5} ${x + 24} ${base} Z`}
      fill={W.trunk}
    />
    <path d={`M ${x + lean * 0.6} ${base - h * 0.62} Q ${x + 60 + lean} ${base - h * 0.8} ${x + 120 + lean} ${base - h * 0.95}`} stroke={W.trunk} strokeWidth={12} fill="none" strokeLinecap="round" />
    <path d={`M ${x + lean * 0.6} ${base - h * 0.7} Q ${x - 50 + lean} ${base - h * 0.85} ${x - 110 + lean} ${base - h * 0.98}`} stroke={W.trunk} strokeWidth={10} fill="none" strokeLinecap="round" />
    <Blob cx={x + lean} cy={base - h - r * 0.25} r={r} seed={seed} />
    <Blob cx={x + lean + r * 0.6} cy={base - h + r * 0.05} r={r * 0.62} seed={seed + 'b'} n={8} />
    <Blob cx={x + lean - r * 0.62} cy={base - h + r * 0.08} r={r * 0.58} seed={seed + 'c'} n={8} />
  </g>
);

const Vents: React.FC<{ x0: number; x1: number; y: number }> = ({ x0, x1, y }) => {
  const out: React.ReactNode[] = [];
  for (let x = x0; x < x1 - 20; x += 44) out.push(<rect key={x} x={x} y={y} width={24} height={36} rx={9} fill="#7A4B33" opacity={0.85} />);
  return <g>{out}</g>;
};

const Shutter: React.FC<{ x: number; y: number; w: number; h: number }> = ({ x, y, w, h }) => {
  const slats: React.ReactNode[] = [];
  for (let i = 1; i < 9; i++) slats.push(<line key={i} x1={x + (w / 9) * i} x2={x + (w / 9) * i} y1={y + 10} y2={y + h - 10} stroke={W.woodDark} strokeWidth={3} />);
  return (
    <g>
      <rect x={x - 14} y={y - 14} width={w + 28} height={h + 28} rx={6} fill={W.frame} />
      <rect x={x} y={y} width={w} height={h} fill={W.wood} />
      {slats}
      <line x1={x + w / 2} x2={x + w / 2} y1={y} y2={y + h} stroke={W.woodDark} strokeWidth={6} />
      <rect x={x - 22} y={y + h + 14} width={w + 44} height={14} rx={4} fill={W.coping} />
    </g>
  );
};

const TileBand: React.FC<{ x0: number; x1: number; y: number; h: number }> = ({ x0, x1, y, h }) => {
  const lines: React.ReactNode[] = [];
  for (let x = x0 + 34; x < x1; x += 34) lines.push(<line key={x} x1={x} x2={x} y1={y} y2={y + h} stroke={W.tealDark} strokeWidth={2} />);
  return (
    <g>
      <rect x={x0} y={y} width={x1 - x0} height={h} fill={W.teal} />
      <line x1={x0} x2={x1} y1={y + h / 2} y2={y + h / 2} stroke={W.tealDark} strokeWidth={2} />
      {lines}
    </g>
  );
};

const Pot: React.FC<{ x: number; y: number; s?: number; seed: string }> = ({ x, y, s = 1, seed }) => (
  <g transform={`translate(${x} ${y}) scale(${s})`}>
    <Blob cx={0} cy={-78} r={46} seed={seed} n={8} />
    <path d="M -34 -46 L 34 -46 L 26 0 L -26 0 Z" fill="#C46A45" />
    <rect x={-38} y={-52} width={76} height={12} rx={3} fill="#D98058" />
  </g>
);

const Shelves: React.FC<{ x: number; y: number; w: number; rows: number; seed: string }> = ({ x, y, w, rows, seed }) => {
  const cols = ['#D9A441', '#C0573C', '#4F8A6A', '#E9DCC0', '#3D6EA0', '#B8734A'];
  const out: React.ReactNode[] = [];
  for (let r = 0; r < rows; r++) {
    const yy = y + r * 96;
    out.push(<rect key={`b${r}`} x={x} y={yy} width={w} height={9} fill={W.shelf} />);
    let cx = x + 8;
    let k = 0;
    while (cx < x + w - 30) {
      const ww = 18 + Math.floor(random(`${seed}w${r}${k}`) * 22);
      const hh = 34 + Math.floor(random(`${seed}h${r}${k}`) * 34);
      out.push(<rect key={`i${r}-${k}`} x={cx} y={yy - hh} width={ww} height={hh} rx={3} fill={cols[Math.floor(random(`${seed}c${r}${k}`) * cols.length)]} opacity={0.88} />);
      cx += ww + 5;
      k++;
    }
  }
  return <g>{out}</g>;
};

// ---------------------------------------------------------------------------
// props
// ---------------------------------------------------------------------------
/** thorny fallen branch, drawn around its grip point (0,0), ≈ 170 units long */
export const ThornBranch: React.FC<{ x: number; y: number; rot?: number; s?: number }> = ({ x, y, rot = 0, s = 1 }) => {
  const thorns: React.ReactNode[] = [];
  const along = (t: number): [number, number] => [-85 + 170 * t, -4 * Math.sin(Math.PI * t) - 6 * t];
  for (let i = 0; i < 14; i++) {
    const t = 0.05 + (i / 14) * 0.9;
    const [px, py] = along(t);
    const up = i % 2 === 0 ? -1 : 1;
    thorns.push(<path key={i} d={`M ${px - 3} ${py} L ${px + 2} ${py + up * 11} L ${px + 5} ${py} Z`} fill="#3E2416" />);
  }
  return (
    <g transform={`translate(${x} ${y}) rotate(${rot}) scale(${s})`}>
      <path d="M -85 0 Q 0 -10 85 -6" stroke="#5E3520" strokeWidth={8} fill="none" strokeLinecap="round" />
      <path d="M -20 -5 Q -5 -32 18 -44" stroke="#5E3520" strokeWidth={5} fill="none" strokeLinecap="round" />
      <path d="M 30 -6 Q 48 18 70 22" stroke="#5E3520" strokeWidth={4.5} fill="none" strokeLinecap="round" />
      <path d="M -55 -2 Q -66 -24 -80 -30" stroke="#5E3520" strokeWidth={4} fill="none" strokeLinecap="round" />
      {thorns}
      <ellipse cx={20} cy={-46} rx={11} ry={5} fill="#7A8F45" transform="rotate(-30 20 -46)" />
      <ellipse cx={72} cy={22} rx={10} ry={4.5} fill="#B08A3A" transform="rotate(20 72 22)" />
      <ellipse cx={-82} cy={-32} rx={9} ry={4} fill="#7A8F45" transform="rotate(-40 -82 -32)" />
    </g>
  );
};

export const Hedge: React.FC<{ x0: number; x1: number; base: number; seed: string }> = ({ x0, x1, base, seed }) => {
  const out: React.ReactNode[] = [];
  let i = 0;
  for (let x = x0; x <= x1; x += 58) {
    out.push(<Blob key={i} cx={x} cy={base - 52 - random(`${seed}${i}`) * 14} r={62} seed={`${seed}${i}`} n={7} />);
    i++;
  }
  return (
    <g>
      {out}
      <rect x={x0 - 60} y={base - 12} width={x1 - x0 + 120} height={16} rx={6} fill="#A9744E" />
    </g>
  );
};

// ---------------------------------------------------------------------------
// the world
// ---------------------------------------------------------------------------
export interface SoiWorldProps {
  cam: Cam;
  frame: number;
  /** 0 = golden afternoon, 1 = maghrib dusk (lamps + windows glow) */
  dusk?: number;
  /** characters + props drawn on the ground plane (world units) */
  children?: React.ReactNode;
  /** drawn inside the shop, behind the counter */
  shopInterior?: React.ReactNode;
  /** non-religious topics: swap the masjid + minaret for a town hall + clock tower */
  secular?: boolean;
}

const Sky: React.FC<{ cam: Cam; frame: number; dusk: number }> = ({ cam, frame, dusk }) => {
  const clouds: React.ReactNode[] = [];
  for (let i = 0; i < 16; i++) {
    const y = -3300 + i * 205 + random(`cy${i}`) * 80;
    const x = -600 + random(`cx${i}`) * 4200 + frame * (0.25 + random(`cs${i}`) * 0.35);
    const w = 260 + random(`cw${i}`) * 380;
    const op = 0.38 + random(`co${i}`) * 0.35;
    clouds.push(
      <g key={i} opacity={op}>
        <rect x={x} y={y} width={w} height={46} rx={23} fill="#F7E6CC" />
        <rect x={x + w * 0.18} y={y - 26} width={w * 0.46} height={50} rx={25} fill="#FBEEDA" />
        <rect x={x + w * 0.5} y={y + 18} width={w * 0.62} height={36} rx={18} fill="#F2D9B8" />
      </g>,
    );
  }
  return (
    <g transform={layerTransform(cam, 0.55, 1)}>
      <defs>
        <linearGradient id="soiSky" x1="0" y1="-3600" x2="0" y2="1000" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#2C5687" />
          <stop offset="0.45" stopColor="#5F8DBC" />
          <stop offset="0.68" stopColor="#B9B5A2" />
          <stop offset="0.84" stopColor="#E9C394" />
          <stop offset="1" stopColor="#F3CF9C" />
        </linearGradient>
        <radialGradient id="soiSun" cx="0" cy="0" r="1" gradientUnits="userSpaceOnUse" gradientTransform="translate(260 120) scale(1250)">
          <stop offset="0" stopColor="#FFF2CF" stopOpacity={0.85} />
          <stop offset="0.35" stopColor="#FFDFA4" stopOpacity={0.35} />
          <stop offset="1" stopColor="#FFDFA4" stopOpacity={0} />
        </radialGradient>
      </defs>
      <rect x={-4000} y={-4200} width={10000} height={5400} fill="url(#soiSky)" />
      <rect x={-4000} y={-4200} width={10000} height={5400} fill="#4B2A55" opacity={0.28 * dusk} />
      <circle cx={260} cy={120} r={1250} fill="url(#soiSun)" opacity={1 - dusk * 0.4} />
      {clouds}
    </g>
  );
};

const Distant: React.FC<{ cam: Cam }> = ({ cam }) => {
  const out: React.ReactNode[] = [];
  for (let i = 0; i < 40; i++) {
    const x = -900 + i * 120;
    const h = 140 + random(`dh${i}`) * 220;
    const w = 110 + random(`dw${i}`) * 90;
    out.push(<rect key={`b${i}`} x={x} y={G - 120 - h} width={w} height={h + 120} fill="#C99671" />);
    out.push(<path key={`r${i}`} d={`M ${x - 10} ${G - 120 - h} L ${x + w / 2} ${G - 165 - h} L ${x + w + 10} ${G - 120 - h} Z`} fill="#B97F5E" />);
    if (random(`dt${i}`) > 0.55) out.push(<circle key={`t${i}`} cx={x + w * 0.7} cy={G - 150 - h} r={70 + random(`dr${i}`) * 50} fill="#9DA27A" />);
  }
  return (
    <g transform={layerTransform(cam, 0.72)} opacity={0.55}>
      {out}
    </g>
  );
};

/** Secular landmark occupying the masjid's lot (x 2650..3310): town hall + clock tower. */
const TownHall: React.FC<{ lamp: number }> = ({ lamp }) => (
  <>
    <rect x={2660} y={520} width={640} height={340} fill={W.mosque} />
    <path d="M 2640 524 L 2980 380 L 3320 524 Z" fill={W.mosqueShade} />
    {[0, 1, 2, 3].map((k) => (
      <g key={k}>
        <rect x={2708 + k * 150} y={600} width={70} height={150} rx={6} fill={W.teal} />
        <rect x={2718 + k * 150} y={610} width={50} height={130} rx={4} fill="#F6D48F" opacity={0.35 + lamp * 0.65} />
      </g>
    ))}
    <rect x={2650} y={505} width={660} height={22} rx={4} fill={W.mosqueShade} />
    {/* clock tower */}
    <rect x={3190} y={-60} width={110} height={1060} fill={W.mosque} />
    <rect x={3190} y={-60} width={30} height={1060} fill={W.mosqueShade} opacity={0.6} />
    <path d="M 3176 -60 L 3245 -190 L 3314 -60 Z" fill={W.dome} />
    <circle cx={3245} cy={40} r={40} fill="#F6EBD3" stroke={W.mosqueShade} strokeWidth={8} />
    <path d="M 3245 40 L 3245 14 M 3245 40 L 3264 50" stroke="#4A3A2C" strokeWidth={6} strokeLinecap="round" />
    <rect x={3176} y={120} width={138} height={24} rx={4} fill={W.mosqueShade} />
  </>
);

export const SoiWorld: React.FC<SoiWorldProps> = ({ cam, frame, dusk = 0, children, shopInterior, secular = false }) => {
  const lamp = Math.max(0, Math.min(1, (dusk - 0.3) / 0.5));
  return (
    <svg width={1080} height={1920} viewBox="0 0 1080 1920" style={{ position: 'absolute', inset: 0 }}>
      <defs>
        <linearGradient id="soiGround" x1="0" y1={G} x2="0" y2={G + 1700} gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#A47652" />
          <stop offset="0.25" stopColor={W.ground} />
          <stop offset="1" stopColor={W.groundDark} />
        </linearGradient>
        <radialGradient id="soiPool" cx="0.5" cy="0.5" r="0.5">
          <stop offset="0" stopColor="#FFDDA8" stopOpacity={0.42} />
          <stop offset="1" stopColor="#FFDDA8" stopOpacity={0} />
        </radialGradient>
        <radialGradient id="soiLampGlow" cx="0.5" cy="0.5" r="0.5">
          <stop offset="0" stopColor="#FFE3A6" stopOpacity={0.95} />
          <stop offset="0.4" stopColor="#FFC873" stopOpacity={0.35} />
          <stop offset="1" stopColor="#FFC873" stopOpacity={0} />
        </radialGradient>
        <linearGradient id="soiWallLight" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#FFE0AA" stopOpacity={0.28} />
          <stop offset="1" stopColor="#FFE0AA" stopOpacity={0} />
        </linearGradient>
      </defs>

      <Sky cam={cam} frame={frame} dusk={dusk} />
      <Distant cam={cam} />

      <g transform={layerTransform(cam, 1)}>
        {/* ---------- ground ---------- */}
        <rect x={-1200} y={G} width={6000} height={2200} fill="url(#soiGround)" />
        {Array.from({ length: 26 }).map((_, i) => (
          <rect
            key={i}
            x={-600 + random(`gx${i}`) * 4200}
            y={G + 60 + random(`gy${i}`) * 900}
            width={160 + random(`gw${i}`) * 420}
            height={5}
            rx={2.5}
            fill="#B88A63"
            opacity={0.22}
          />
        ))}
        <rect x={-1200} y={G - 4} width={6000} height={34} fill={W.curb} />
        <rect x={-1200} y={G - 4} width={6000} height={5} fill="#E3B587" />

        {/* ---------- house A ---------- */}
        <Tree x={-300} base={G} h={560} r={250} seed="tA" lean={40} />
        <rect x={-380} y={360} width={1020} height={640} fill={W.wallA} />
        <rect x={-380} y={360} width={1020} height={640} fill="url(#soiWallLight)" />
        <Vents x0={-350} x1={620} y={410} />
        <path d="M -420 372 L 680 372 L 650 320 L -390 320 Z" fill={W.roof} />
        {[0, 1, 2].map((k) => (
          <line key={k} x1={-400} x2={665} y1={335 + k * 13} y2={335 + k * 13} stroke={W.roofDark} strokeWidth={3} />
        ))}
        <rect x={-380} y={372} width={1020} height={20} fill="#000" opacity={0.1} />
        <Shutter x={-250} y={490} w={200} h={290} />
        <Shutter x={230} y={490} w={200} h={290} />
        <TileBand x0={-380} x1={640} y={930} h={70} />
        <Pot x={520} y={G} s={1.05} seed="potA" />
        <Pot x={-60} y={G} s={0.9} seed="potB" />

        {/* ---------- corner shop B ---------- */}
        <rect x={640} y={400} width={780} height={600} fill={W.wallB} />
        <rect x={640} y={400} width={780} height={600} fill="url(#soiWallLight)" />
        <rect x={640} y={400} width={780} height={74} fill="#C98D5E" />
        <rect x={860} y={414} width={340} height={48} rx={8} fill={W.teal} />
        <text x={1030} y={450} textAnchor="middle" fontFamily={THAI_FONT_FAMILY} fontWeight={700} fontSize={30} fill="#FFF4DC">
          ร้านค้าชุมชน
        </text>
        <rect x={700} y={560} width={660} height={440} fill={W.interior} />
        <Shelves x={720} y={640} w={620} rows={3} seed="shop" />
        {shopInterior}
        {/* counter in front of the shopkeeper */}
        <rect x={720} y={858} width={330} height={142} fill="#B07A52" />
        <rect x={712} y={846} width={346} height={18} rx={4} fill="#CD9A6C" />
        <rect x={760} y={812} width={28} height={36} rx={6} fill="#E9DCC0" opacity={0.9} />
        <rect x={800} y={800} width={34} height={48} rx={8} fill="#D9A441" opacity={0.9} />
        {/* awning */}
        {Array.from({ length: 12 }).map((_, i) => (
          <path
            key={i}
            d={`M ${680 + i * 58} 500 L ${738 + i * 58} 500 L ${738 + i * 58} 548 Q ${709 + i * 58} 570 ${680 + i * 58} 548 Z`}
            fill={i % 2 === 0 ? '#C0573C' : '#F3DFBD'}
          />
        ))}
        <rect x={672} y={490} width={716} height={14} rx={4} fill="#9C4430" />
        <TileBand x0={1360} x1={1420} y={930} h={70} />
        <Pot x={1395} y={G} s={0.8} seed="potC" />

        {/* ---------- wall C + big tree + hedge ---------- */}
        <Tree x={1850} base={G - 250} h={330} r={290} seed="tC" lean={-30} />
        <rect x={1420} y={720} width={860} height={280} fill={W.wallC} />
        <rect x={1420} y={720} width={860} height={280} fill="url(#soiWallLight)" />
        {[1420, 1635, 1850, 2065].map((x) => (
          <rect key={x} x={x} y={700} width={36} height={300} fill={W.wallShade} />
        ))}
        <rect x={1410} y={698} width={880} height={26} rx={5} fill={W.coping} />
        <TileBand x0={1420} x1={2280} y={940} h={60} />
        <Hedge x0={1990} x1={2200} base={G + 40} seed="hedge" />

        {/* lamp post */}
        <rect x={2238} y={540} width={14} height={460} fill="#3A2A22" />
        <path d="M 2245 548 Q 2245 520 2290 520" stroke="#3A2A22" strokeWidth={9} fill="none" />
        <path d="M 2272 522 L 2312 522 L 2304 552 L 2280 552 Z" fill="#3A2A22" />
        <circle cx={2292} cy={560} r={14} fill="#FFE9B8" opacity={0.25 + lamp * 0.75} />
        <circle cx={2292} cy={560} r={150} fill="url(#soiLampGlow)" opacity={lamp} />

        {secular ? (
          <TownHall lamp={lamp} />
        ) : (
          <>
        {/* ---------- masjid D ---------- */}
        <rect x={2660} y={560} width={640} height={300} fill={W.mosque} />
        {[0, 1, 2, 3].map((k) => (
          <g key={k}>
            <path
              d={`M ${2712 + k * 150} 760 L ${2712 + k * 150} 650 Q ${2747 + k * 150} 600 ${2782 + k * 150} 650 L ${2782 + k * 150} 760 Z`}
              fill={W.teal}
            />
            <path
              d={`M ${2722 + k * 150} 752 L ${2722 + k * 150} 655 Q ${2747 + k * 150} 618 ${2772 + k * 150} 655 L ${2772 + k * 150} 752 Z`}
              fill="#F6D48F"
              opacity={0.35 + lamp * 0.65}
            />
          </g>
        ))}
        <rect x={2650} y={545} width={660} height={22} rx={4} fill={W.mosqueShade} />
        {/* dome */}
        <path d="M 2790 548 Q 2780 360 2975 300 Q 3170 360 3160 548 Z" fill={W.dome} />
        <path d="M 2830 540 Q 2830 390 2975 318 Q 2890 400 2885 540 Z" fill={W.domeLight} opacity={0.7} />
        <rect x={2970} y={250} width={10} height={56} fill={W.gold} />
        <path d="M 2988 236 A 18 18 0 1 1 2988 206 A 13 13 0 1 0 2988 236 Z" fill={W.gold} />
        {/* minaret */}
        <rect x={3200} y={-120} width={74} height={1120} fill={W.mosque} />
        <rect x={3200} y={-120} width={22} height={1120} fill={W.mosqueShade} opacity={0.6} />
        {[300, 40].map((y) => (
          <g key={y}>
            <rect x={3180} y={y} width={114} height={26} rx={4} fill={W.mosqueShade} />
            <rect x={3184} y={y + 26} width={106} height={12} fill={W.teal} />
          </g>
        ))}
        <path d="M 3200 -120 Q 3196 -200 3237 -240 Q 3278 -200 3274 -120 Z" fill={W.dome} />
        <rect x={3233} y={-290} width={8} height={54} fill={W.gold} />
        <path d="M 3247 -300 A 15 15 0 1 1 3247 -326 A 11 11 0 1 0 3247 -300 Z" fill={W.gold} />
          </>
        )}
        {/* courtyard wall + gate */}
        <rect x={2280} y={760} width={1120} height={240} fill="#EFE2C8" />
        <rect x={2270} y={742} width={1140} height={24} rx={5} fill={W.mosqueShade} />
        <path d="M 2440 1000 L 2440 840 Q 2530 740 2620 840 L 2620 1000 Z" fill={W.teal} />
        <path d="M 2462 1000 L 2462 846 Q 2530 770 2598 846 L 2598 1000 Z" fill="#5A4636" />
        <path d="M 2462 1000 L 2462 846 Q 2530 770 2598 846 L 2598 1000 Z" fill="#FFD58C" opacity={lamp * 0.45} />
        <TileBand x0={2280} x1={2440} y={950} h={50} />
        <TileBand x0={2620} x1={3400} y={950} h={50} />
        <Tree x={3420} base={G} h={520} r={240} seed="tD" lean={-50} />

        {/* warm light pool on the lane */}
        <ellipse cx={1500} cy={G + 140} rx={1500} ry={190} fill="url(#soiPool)" />

        {children}
      </g>

      {/* maghrib tint */}
      <rect x={0} y={0} width={1080} height={1920} fill="#3B2147" opacity={0.2 * dusk} />
    </svg>
  );
};
