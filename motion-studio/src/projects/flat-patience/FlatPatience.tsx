import React from 'react';
import {
  AbsoluteFill,
  Sequence,
  interpolate,
  spring,
  useCurrentFrame,
  useVideoConfig,
} from 'remotion';
import { ThaiFontLoader, THAI_FONT_FAMILY } from '../../components/ThaiFontLoader';
import {
  ArabicText,
  CameraRig,
  FilmGrainVignette,
  KaraokeSubtitle,
  KineticTitle,
  LightLeakFlash,
  LightRays,
  ParticleField,
  transitionStyle,
  type SubtitleCue,
  type WordBoundary,
} from '../../components/fx';

export interface FlatPatienceScene {
  id: string;
  title: string;
  startFrame: number;
  durationFrames: number;
  speechStartSec?: number;
  arabic?: string;
  source?: string;
  cues?: SubtitleCue[];
  wordBoundaries?: WordBoundary[];
}

export interface FlatPatienceProps extends Record<string, unknown> {
  totalFrames: number;
  fps?: number;
  scenes: FlatPatienceScene[];
}

export const DEFAULT_FLAT_PATIENCE_PROPS: FlatPatienceProps = {
  totalFrames: 1500,
  fps: 30,
  scenes: [
    {
      id: 'hook',
      title: 'เมื่อโลกไม่เข้าใจเรา',
      startFrame: 0,
      durationFrames: 300,
    },
    {
      id: 'struggle',
      title: 'ความเหนื่อยล้าที่เงียบงัน',
      startFrame: 300,
      durationFrames: 300,
    },
    {
      id: 'ayah',
      title: 'คำสัญญาจากอัลลอฮ์',
      startFrame: 600,
      durationFrames: 360,
      arabic: 'وَاصْبِرْ فَإِنَّ اللَّهَ لَا يُضِيعُ أَجْرَ الْمُحْسِنِينَ',
      source: 'ซูเราะฮ์ ฮูด 11:115',
    },
    {
      id: 'walk',
      title: 'ก้าวเดินด้วยความมั่นใจ',
      startFrame: 960,
      durationFrames: 270,
    },
    {
      id: 'closing',
      title: 'อย่าท้อแท้ในการทำความดี',
      startFrame: 1230,
      durationFrames: 270,
    },
  ],
};

type CharacterMood = 'sad' | 'neutral' | 'hopeful' | 'smile';

interface LegPose {
  footX: number;
  footY: number;
  footAngle: number;
}

/**
 * Computes a foot-locked forward walking gait (walking toward +X).
 * Stance phase moves the planted foot linearly backward so it stays locked
 * to the ground; swing phase lifts the foot in an arc and brings it forward.
 */
function computeLegPose(
  cycleProgress: number,
  phaseOffset: number,
  stride: number,
  lift: number
): LegPose {
  const u = (cycleProgress + phaseOffset) % 1;
  const duty = 0.56; // 56% stance on ground, 44% swing in air

  if (u < duty) {
    const p = u / duty;
    const footX = stride - p * (2 * stride);
    // Slight heel lift at toe-off (last 18% of stance)
    const toeOff = p > 0.82 ? ((p - 0.82) / 0.18) * 6 : 0;
    return {
      footX,
      footY: -toeOff * 0.25,
      footAngle: toeOff,
    };
  }

  const p = (u - duty) / (1 - duty);
  const smooth = 0.5 - 0.5 * Math.cos(Math.PI * p);
  const footX = -stride + smooth * (2 * stride);
  const footY = -Math.sin(Math.PI * p) * lift;
  const footAngle = Math.sin(Math.PI * p) * -10;
  return { footX, footY, footAngle };
}

const FlatCharacter: React.FC<{
  x: number;
  y: number;
  scale?: number;
  walking?: boolean;
  mood?: CharacterMood;
}> = ({ x, y, scale = 1, walking = false, mood = 'neutral' }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const cycleSec = 0.85;
  const cycleProgress = walking ? ((frame / fps) / cycleSec) % 1 : 0;
  const stride = 24;
  const lift = 18;

  const leftLeg = walking
    ? computeLegPose(cycleProgress, 0, stride, lift)
    : { footX: -16, footY: 0, footAngle: 0 };
  const rightLeg = walking
    ? computeLegPose(cycleProgress, 0.5, stride, lift)
    : { footX: 16, footY: 0, footAngle: 0 };

  // Double-frequency hip bob: lowest at contact (u=0, 0.5), highest at mid-stance (u=0.25, 0.75)
  const bobSin = Math.sin(cycleProgress * Math.PI * 2);
  const bobY = walking
    ? -(bobSin * bobSin) * 7
    : Math.sin((frame / fps) * 2) * -2;

  const bodyLean = walking ? 2.2 : 0;
  // Arm swings opposite to the front leg
  const handSwing = walking ? -Math.cos(cycleProgress * Math.PI * 2) * 20 : 0;
  const handY = 52 - Math.abs(handSwing) * 0.15;

  return (
    <g transform={`translate(${x}, ${y}) scale(${scale})`}>
      {/* Ground shadow */}
      <ellipse cx={0} cy={176} rx={72} ry={14} fill="rgba(25, 32, 42, 0.32)" />

      {/* Back leg / ankle & shoe */}
      <g>
        <line
          x1={leftLeg.footX * 0.35}
          y1={146}
          x2={leftLeg.footX}
          y2={164 + leftLeg.footY}
          stroke="#1E4A53"
          strokeWidth={14}
          strokeLinecap="round"
        />
        <g transform={`translate(${leftLeg.footX}, ${166 + leftLeg.footY}) rotate(${leftLeg.footAngle})`}>
          <ellipse cx={2} cy={0} rx={23} ry={10.5} fill="#E4E9F0" />
        </g>
      </g>

      {/* Front leg / ankle & shoe */}
      <g>
        <line
          x1={rightLeg.footX * 0.35}
          y1={146}
          x2={rightLeg.footX}
          y2={164 + rightLeg.footY}
          stroke="#265E69"
          strokeWidth={14}
          strokeLinecap="round"
        />
        <g transform={`translate(${rightLeg.footX}, ${166 + rightLeg.footY}) rotate(${rightLeg.footAngle})`}>
          <ellipse cx={2} cy={0} rx={23} ry={10.5} fill="#FFFFFF" />
        </g>
      </g>

      <g transform={`translate(0, ${bobY}) rotate(${bodyLean})`}>
        {/* Robe / Thobe */}
        <path
          d="M -36 -58 L 36 -58 L 50 156 L -50 156 Z"
          fill="#2C6E7A"
        />
        {/* Robe subtle fold */}
        <path
          d="M 4 -58 L 36 -58 L 50 156 L 10 156 Z"
          fill="#235A64"
        />
        {/* Collar */}
        <path d="M -18 -58 Q 0 -46 18 -58" fill="#1C4850" />

        {/* Subtle sleeve + Hand */}
        <path
          d={`M -4 -30 Q ${6 + handSwing * 0.45} 12 ${14 + handSwing} ${handY}`}
          fill="none"
          stroke="#25606B"
          strokeWidth={20}
          strokeLinecap="round"
        />
        <circle cx={14 + handSwing} cy={handY} r={13.5} fill="#E6A87C" />

        {/* Neck */}
        <rect x={-12} y={-76} width={24} height={22} rx={8} fill="#D9986C" />

        {/* Head */}
        <circle cx={0} cy={-112} r={44} fill="#E6A87C" />

        {/* Hair cap */}
        <path
          d="M -44 -116 C -44 -146, -22 -158, 4 -156 C 28 -154, 42 -140, 44 -120 C 30 -132, 10 -134, -12 -130 C -26 -128, -36 -122, -44 -116 Z"
          fill="#1C1F24"
        />

        {/* Eyes */}
        <circle cx={14} cy={-112} r={4.2} fill="#1C1F24" />
        <circle cx={30} cy={-112} r={4.2} fill="#1C1F24" />

        {/* Eyebrows */}
        {mood === 'sad' ? (
          <>
            <line x1={7} y1={-124} x2={20} y2={-120} stroke="#1C1F24" strokeWidth={3.5} strokeLinecap="round" />
            <line x1={25} y1={-120} x2={37} y2={-124} stroke="#1C1F24" strokeWidth={3.5} strokeLinecap="round" />
          </>
        ) : (
          <>
            <line x1={8} y1={-122} x2={20} y2={-122} stroke="#1C1F24" strokeWidth={3.2} strokeLinecap="round" />
            <line x1={25} y1={-122} x2={37} y2={-122} stroke="#1C1F24" strokeWidth={3.2} strokeLinecap="round" />
          </>
        )}

        {/* Mouth */}
        {mood === 'sad' && (
          <path d="M 14 -92 Q 22 -99 30 -92" fill="none" stroke="#1C1F24" strokeWidth={3.2} strokeLinecap="round" />
        )}
        {mood === 'neutral' && (
          <line x1={15} y1={-94} x2={29} y2={-94} stroke="#1C1F24" strokeWidth={3.2} strokeLinecap="round" />
        )}
        {(mood === 'hopeful' || mood === 'smile') && (
          <path d="M 13 -96 Q 22 -86 32 -96" fill="none" stroke="#1C1F24" strokeWidth={3.2} strokeLinecap="round" />
        )}
      </g>
    </g>
  );
};

const CrowdFigure: React.FC<{
  x: number;
  y: number;
  scale?: number;
  opacity?: number;
  showQuestion?: boolean;
}> = ({ x, y, scale = 0.72, opacity = 0.55, showQuestion = false }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const floatY = Math.sin((frame / fps) * 2.5 + x) * 5;

  return (
    <g transform={`translate(${x}, ${y}) scale(${scale})`} opacity={opacity}>
      <ellipse cx={0} cy={170} rx={48} ry={10} fill="rgba(25, 32, 42, 0.25)" />
      <path d="M -30 -50 L 30 -50 L 42 162 L -42 162 Z" fill="#6D7684" />
      <circle cx={0} cy={-95} r={32} fill="#7B8492" />
      {showQuestion && (
        <g transform={`translate(0, ${-165 + floatY})`}>
          <rect x={-22} y={-24} width={44} height={42} rx={10} fill="#FFFFFF" opacity={0.92} />
          <polygon points="-6,18 6,18 0,28" fill="#FFFFFF" opacity={0.92} />
          <text
            x={0}
            y={5}
            textAnchor="middle"
            fontSize={28}
            fontWeight="bold"
            fill="#4A5568"
            fontFamily="sans-serif"
          >
            ?
          </text>
        </g>
      )}
    </g>
  );
};

const SceneCityStreetBackdrop: React.FC<{ scrollX: number }> = ({ scrollX }) => {
  const farBuildings = [
    { x: 40, w: 160, h: 520, shade: '#B0BAC7' },
    { x: 240, w: 200, h: 610, shade: '#A8B3C1' },
    { x: 480, w: 170, h: 470, shade: '#B4BECB' },
    { x: 690, w: 210, h: 580, shade: '#A6B1BF' },
    { x: 930, w: 150, h: 490, shade: '#B0BAC7' },
  ];

  const buildings = [
    { x: 60, w: 190, h: 440, cols: 3, rows: 7, shade: '#9AA5B4' },
    { x: 280, w: 150, h: 350, cols: 2, rows: 5, shade: '#A7B2C0' },
    { x: 460, w: 220, h: 520, cols: 3, rows: 8, shade: '#8E99A8' },
    { x: 710, w: 170, h: 400, cols: 2, rows: 6, shade: '#A1ACB9' },
    { x: 910, w: 210, h: 470, cols: 3, rows: 7, shade: '#95A0AF' },
  ];

  const farOffset = -(scrollX * 0.35) % 1080;
  const midOffset = -(scrollX * 0.7) % 1080;
  const groundOffset = -scrollX % 180;

  return (
    <svg width={1080} height={1920} viewBox="0 0 1080 1920" style={{ position: 'absolute', inset: 0 }}>
      <defs>
        <linearGradient id="citySky" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#C5CDD8" />
          <stop offset="100%" stopColor="#E2E7EE" />
        </linearGradient>
        <linearGradient id="cityGround" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#6D7785" />
          <stop offset="100%" stopColor="#525B68" />
        </linearGradient>
      </defs>

      <rect width={1080} height={1260} fill="url(#citySky)" />

      {/* Far parallax skyline */}
      <g transform={`translate(${farOffset}, 0)`} opacity={0.55}>
        {[0, 1080].map((offset) => (
          <g key={offset} transform={`translate(${offset}, 0)`}>
            {farBuildings.map((b, i) => (
              <rect key={i} x={b.x} y={1260 - b.h} width={b.w} height={b.h} fill={b.shade} />
            ))}
          </g>
        ))}
      </g>

      {/* Midground buildings */}
      <g transform={`translate(${midOffset}, 0)`}>
        {[0, 1080].map((offset) => (
          <g key={offset} transform={`translate(${offset}, 0)`}>
            {buildings.map((b, idx) => {
              const topY = 1260 - b.h;
              const winW = 24;
              const winH = 30;
              const gapX = (b.w - b.cols * winW) / (b.cols + 1);
              const gapY = (b.h - 40 - b.rows * winH) / (b.rows + 1);
              return (
                <g key={idx}>
                  <rect x={b.x} y={topY} width={b.w} height={b.h} fill={b.shade} opacity={0.82} />
                  {Array.from({ length: b.rows }).map((_, r) =>
                    Array.from({ length: b.cols }).map((__, c) => (
                      <rect
                        key={`${r}-${c}`}
                        x={b.x + gapX + c * (winW + gapX)}
                        y={topY + 24 + gapY + r * (winH + gapY)}
                        width={winW}
                        height={winH}
                        rx={3}
                        fill="#D4DCE6"
                        opacity={0.72}
                      />
                    ))
                  )}
                </g>
              );
            })}
          </g>
        ))}
      </g>

      {/* Ground + scrolling sidewalk seams (1.0x speed to match foot-locked stance) */}
      <rect x={0} y={1260} width={1080} height={660} fill="url(#cityGround)" />
      <rect x={0} y={1252} width={1080} height={14} fill="#8892A0" />
      <g transform={`translate(${groundOffset}, 0)`}>
        {Array.from({ length: 8 }).map((_, i) => (
          <line
            key={i}
            x1={i * 180}
            y1={1266}
            x2={i * 180 - 45}
            y2={1420}
            stroke="#5D6674"
            strokeWidth={3}
            opacity={0.55}
          />
        ))}
      </g>
    </svg>
  );
};

const SceneDuskOverlookBackdrop: React.FC<{ frame: number }> = ({ frame }) => {
  const cloudDrift = (frame * 0.35) % 1080;
  return (
    <svg width={1080} height={1920} viewBox="0 0 1080 1920" style={{ position: 'absolute', inset: 0 }}>
      <defs>
        <linearGradient id="duskSky" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#94A1B4" />
          <stop offset="60%" stopColor="#BCC6D4" />
          <stop offset="100%" stopColor="#D7DEE8" />
        </linearGradient>
        <linearGradient id="duskWater" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#7C8A9D" />
          <stop offset="100%" stopColor="#657386" />
        </linearGradient>
        <linearGradient id="duskGround" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#5D6775" />
          <stop offset="100%" stopColor="#464F5C" />
        </linearGradient>
      </defs>

      <rect width={1080} height={1120} fill="url(#duskSky)" />

      {/* Drifting evening clouds */}
      <g transform={`translate(${-cloudDrift * 0.4}, 0)`} opacity={0.45}>
        <ellipse cx={260} cy={420} rx={180} ry={34} fill="#E5EBF2" />
        <ellipse cx={780} cy={520} rx={210} ry={38} fill="#E5EBF2" />
        <ellipse cx={1340} cy={420} rx={180} ry={34} fill="#E5EBF2" />
      </g>

      {/* Distant skyline across water */}
      <g opacity={0.5} fill="#7B8798">
        <rect x={40} y={880} width={110} height={240} />
        <rect x={170} y={810} width={130} height={310} />
        <rect x={330} y={920} width={95} height={200} />
        <rect x={680} y={840} width={140} height={280} />
        <rect x={850} y={780} width={120} height={340} />
        <rect x={990} y={900} width={90} height={220} />
      </g>

      {/* Calm river / water strip */}
      <rect x={0} y={1120} width={1080} height={160} fill="url(#duskWater)" />
      <line x1={120} y1={1165} x2={340} y2={1165} stroke="#A8B5C6" strokeWidth={3} opacity={0.45} />
      <line x1={640} y1={1205} x2={890} y2={1205} stroke="#A8B5C6" strokeWidth={3} opacity={0.4} />

      {/* Overlook stone railing */}
      <rect x={0} y={1220} width={1080} height={22} fill="#8791A0" />
      {Array.from({ length: 10 }).map((_, i) => (
        <rect key={i} x={i * 116 + 20} y={1242} width={22} height={46} fill="#737D8C" />
      ))}

      {/* Park walkway */}
      <rect x={0} y={1288} width={1080} height={632} fill="url(#duskGround)" />

      {/* Park bench on the left */}
      <g transform="translate(170, 1185)">
        <rect x={0} y={35} width={170} height={14} rx={4} fill="#4B5563" />
        <rect x={0} y={56} width={170} height={14} rx={4} fill="#4B5563" />
        <rect x={-6} y={78} width={182} height={16} rx={4} fill="#3E4754" />
        <rect x={16} y={94} width={14} height={44} fill="#353D49" />
        <rect x={140} y={94} width={14} height={44} fill="#353D49" />
      </g>

      {/* Warm glowing streetlamp on the right */}
      <g transform="translate(860, 820)">
        <rect x={-7} y={40} width={14} height={460} fill="#3B4350" />
        <path d="M -36 40 Q 0 10 36 40 Z" fill="#3B4350" />
        <circle cx={0} cy={48} r={22} fill="#FFE3A8" opacity={0.9} />
        <circle cx={0} cy={48} r={65} fill="#FFE3A8" opacity={0.18} />
      </g>
    </svg>
  );
};

const SceneDawnHorizonBackdrop: React.FC = () => (
  <svg width={1080} height={1920} viewBox="0 0 1080 1920" style={{ position: 'absolute', inset: 0 }}>
    <defs>
      <linearGradient id="dawnSky" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stopColor="#8CA5C0" />
        <stop offset="48%" stopColor="#DEC7AE" />
        <stop offset="100%" stopColor="#FFE7BC" />
      </linearGradient>
      <radialGradient id="dawnSun" cx="50%" cy="62%" r="48%">
        <stop offset="0%" stopColor="#FFF5D6" stopOpacity="0.95" />
        <stop offset="45%" stopColor="#FFD89B" stopOpacity="0.45" />
        <stop offset="100%" stopColor="#FFD89B" stopOpacity="0" />
      </radialGradient>
      <linearGradient id="courtyardGround" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stopColor="#6E7887" />
        <stop offset="100%" stopColor="#4F5866" />
      </linearGradient>
    </defs>

    <rect width={1080} height={1320} fill="url(#dawnSky)" />
    <rect width={1080} height={1320} fill="url(#dawnSun)" />

    {/* Distant rolling hills */}
    <path d="M 0 1230 Q 260 1130 560 1210 T 1080 1190 L 1080 1320 L 0 1320 Z" fill="#A9B3BF" opacity={0.6} />

    {/* Distant Mosque Dome & Minaret silhouette */}
    <g transform="translate(760, 1080)" fill="#8B96A6" opacity={0.68}>
      <rect x={-120} y={130} width={220} height={110} />
      <path d="M -85 130 C -85 50, 55 50, 55 130 Z" />
      <rect x={-19} y={32} width={8} height={24} />
      <rect x={115} y={10} width={28} height={230} />
      <path d="M 112 12 L 129 -24 L 146 12 Z" />
    </g>

    {/* Open courtyard floor with subtle perspective */}
    <rect x={0} y={1320} width={1080} height={600} fill="url(#courtyardGround)" />
    <line x1={0} y1={1320} x2={1080} y2={1320} stroke="#A8B2C0" strokeWidth={4} />
    <line x1={540} y1={1320} x2={180} y2={1920} stroke="#5B6473" strokeWidth={2.5} opacity={0.45} />
    <line x1={540} y1={1320} x2={900} y2={1920} stroke="#5B6473" strokeWidth={2.5} opacity={0.45} />
  </svg>
);

const SceneMorningBoulevardBackdrop: React.FC<{ scrollX: number }> = ({ scrollX }) => {
  const farOffset = -(scrollX * 0.25) % 1080;
  const midOffset = -scrollX % 540;
  const fgOffset = -(scrollX * 1.55) % 900;

  return (
    <svg width={1080} height={1920} viewBox="0 0 1080 1920" style={{ position: 'absolute', inset: 0 }}>
      <defs>
        <linearGradient id="boulevardSky" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#B8CCE0" />
          <stop offset="65%" stopColor="#E9DEC9" />
          <stop offset="100%" stopColor="#FBE6C2" />
        </linearGradient>
        <linearGradient id="boulevardGround" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#75808E" />
          <stop offset="100%" stopColor="#58616E" />
        </linearGradient>
      </defs>

      <rect width={1080} height={1280} fill="url(#boulevardSky)" />

      {/* Far sunlit hills & buildings */}
      <g transform={`translate(${farOffset}, 0)`} opacity={0.55}>
        {[0, 1080].map((offset) => (
          <g key={offset} transform={`translate(${offset}, 0)`}>
            <path d="M 0 1280 Q 270 1120 540 1220 T 1080 1190 L 1080 1280 Z" fill="#B5C2D0" />
            <rect x={140} y={1020} width={140} height={260} fill="#BCC7D4" />
            <rect x={640} y={980} width={160} height={300} fill="#B3BFCF" />
          </g>
        ))}
      </g>

      {/* Midground trees & lamps (1.0x speed) */}
      <g transform={`translate(${midOffset}, 0)`}>
        {[0, 540, 1080, 1620].map((xPos, i) => (
          <g key={i} transform={`translate(${xPos}, 0)`}>
            {/* Stylized flat tree */}
            <rect x={140} y={1060} width={20} height={220} fill="#5C6B73" />
            <circle cx={150} cy={1010} r={78} fill="#4D7E7A" opacity={0.85} />
            <circle cx={125} cy={1035} r={54} fill="#5B8F8A" opacity={0.85} />
            {/* Warm streetlamp */}
            <rect x={410} y={960} width={10} height={320} fill="#525C69" />
            <circle cx={415} cy={954} r={16} fill="#FFE6B0" />
          </g>
        ))}
      </g>

      {/* Ground + stone seams (1.0x speed) */}
      <rect x={0} y={1280} width={1080} height={640} fill="url(#boulevardGround)" />
      <rect x={0} y={1272} width={1080} height={12} fill="#9AA5B4" />
      <g transform={`translate(${midOffset}, 0)`}>
        {[0, 540, 1080, 1620].map((xPos, i) => (
          <g key={i} transform={`translate(${xPos}, 0)`}>
            <line x1={0} y1={1284} x2={-40} y2={1430} stroke="#636D7B" strokeWidth={3} opacity={0.55} />
            <line x1={270} y1={1284} x2={230} y2={1430} stroke="#636D7B" strokeWidth={3} opacity={0.55} />
          </g>
        ))}
      </g>

      {/* Foreground fast-parallax silhouettes for depth */}
      <g transform={`translate(${fgOffset}, 0)`} opacity={0.22}>
        {[0, 900, 1800].map((xPos, i) => (
          <g key={i} transform={`translate(${xPos}, 0)`}>
            <rect x={80} y={560} width={44} height={1360} fill="#1E293B" />
          </g>
        ))}
      </g>
    </svg>
  );
};

const SceneGoldenHeroBackdrop: React.FC = () => (
  <svg width={1080} height={1920} viewBox="0 0 1080 1920" style={{ position: 'absolute', inset: 0 }}>
    <defs>
      <linearGradient id="heroSky" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stopColor="#B8CCE0" />
        <stop offset="55%" stopColor="#F4D9B2" />
        <stop offset="100%" stopColor="#FFE8BE" />
      </linearGradient>
      <radialGradient id="heroSun" cx="50%" cy="46%" r="45%">
        <stop offset="0%" stopColor="#FFF9E6" stopOpacity="0.95" />
        <stop offset="40%" stopColor="#FFD79A" stopOpacity="0.55" />
        <stop offset="100%" stopColor="#FFD79A" stopOpacity="0" />
      </radialGradient>
    </defs>

    <rect width={1080} height={1920} fill="url(#heroSky)" />
    <rect width={1080} height={1920} fill="url(#heroSun)" />
    <circle cx={540} cy={880} r={190} fill="#FFF3D1" opacity={0.55} />
    <rect x={0} y={1540} width={1080} height={380} fill="#5C6674" opacity={0.85} />
  </svg>
);

export const FlatPatience: React.FC<FlatPatienceProps> = ({
  scenes,
}) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const activeScene = scenes.find(
    (s) => frame >= s.startFrame && frame < s.startFrame + s.durationFrames
  );

  return (
    <AbsoluteFill style={{ backgroundColor: '#C5CDD8', fontFamily: THAI_FONT_FAMILY }}>
      <ThaiFontLoader />

      {scenes.map((scene) => {
        const isWalking = scene.id === 'hook' || scene.id === 'walk';
        const mood: CharacterMood =
          scene.id === 'hook'
            ? 'neutral'
            : scene.id === 'struggle'
            ? 'sad'
            : scene.id === 'ayah' || scene.id === 'walk'
            ? 'hopeful'
            : 'smile';

        return (
          <Sequence
            key={scene.id}
            from={scene.startFrame}
            durationInFrames={scene.durationFrames}
          >
            <SceneContent
              scene={scene}
              isWalking={isWalking}
              mood={mood}
              fps={fps}
            />
          </Sequence>
        );
      })}

      {/* Subtle golden flash on Ayah reveal */}
      {scenes[2] && (
        <LightLeakFlash at={scenes[2].startFrame} durationFrames={22} color="#FFD9A0" intensity={0.65} />
      )}

      {/* Karaoke Subtitles at top-level timeline (Safe Zone bottom >= 260px) */}
      {activeScene?.cues && activeScene.cues.length > 0 && (
        <KaraokeSubtitle
          cues={activeScene.cues}
          wordBoundaries={activeScene.wordBoundaries}
          sceneSpeechStartSec={activeScene.speechStartSec ?? 0}
          bottomOffset={280}
          theme="dark"
          accentColor="#FFD166"
          fontSize={44}
        />
      )}

      <FilmGrainVignette grain={0.035} vignette={0.35} vignetteColor="#1C2430" />
    </AbsoluteFill>
  );
};

const SceneContent: React.FC<{
  scene: FlatPatienceScene;
  isWalking: boolean;
  mood: CharacterMood;
  fps: number;
}> = ({ scene, isWalking, mood, fps }) => {
  const localFrame = useCurrentFrame();
  const trans = transitionStyle(localFrame, scene.durationFrames, 'fade', fps);

  // Calibrated to match FlatCharacter's foot-locked stance speed (stride=24, scale=1.15, cycle=0.85s)
  const scrollX = isWalking ? localFrame * 3.2 : 0;
  const charEnter = spring({
    fps,
    frame: localFrame,
    config: { damping: 18, stiffness: 120 },
  });

  // Per-scene camera framing & character placement
  const charX = isWalking
    ? interpolate(localFrame, [0, scene.durationFrames], [410, 590], {
        extrapolateLeft: 'clamp',
        extrapolateRight: 'clamp',
      })
    : scene.id === 'struggle'
    ? 470
    : 540;

  const charY =
    scene.id === 'struggle'
      ? 1120
      : scene.id === 'ayah'
      ? 1140
      : scene.id === 'closing'
      ? 1265
      : 1095;

  const charScale =
    scene.id === 'ayah'
      ? 1.04
      : scene.id === 'closing'
      ? 1.65
      : scene.id === 'struggle'
      ? 1.18
      : 1.15;

  const zoomFrom = scene.id === 'ayah' ? 1.02 : 1.0;
  const zoomTo = scene.id === 'struggle' || scene.id === 'ayah' ? 1.08 : 1.05;
  const panY = scene.id === 'struggle' ? 18 : scene.id === 'ayah' ? -15 : 0;

  return (
    <AbsoluteFill style={trans}>
      <CameraRig
        zoomFrom={zoomFrom}
        zoomTo={zoomTo}
        panY={panY}
        durationFrames={scene.durationFrames}
        perceptualScale
      >
        {scene.id === 'hook' && <SceneCityStreetBackdrop scrollX={scrollX} />}
        {scene.id === 'struggle' && <SceneDuskOverlookBackdrop frame={localFrame} />}
        {scene.id === 'ayah' && <SceneDawnHorizonBackdrop />}
        {scene.id === 'walk' && <SceneMorningBoulevardBackdrop scrollX={scrollX} />}
        {scene.id === 'closing' && <SceneGoldenHeroBackdrop />}

        {/* Golden light rays for Ayah & Closing */}
        {(scene.id === 'ayah' || scene.id === 'closing') && (
          <>
            <LightRays
              count={10}
              color="#FFE2A8"
              intensity={scene.id === 'ayah' ? 0.55 : 0.42}
              originX={0.5}
              originY={scene.id === 'closing' ? 0.42 : 0.22}
              rotationSpeed={2.2}
            />
            <ParticleField count={45} color="#FFF0C8" opacity={0.75} size={4} />
          </>
        )}

        {/* Characters SVG Layer */}
        <svg
          width={1080}
          height={1920}
          viewBox="0 0 1080 1920"
          style={{ position: 'absolute', inset: 0 }}
        >
          {/* Crowd in Hook & Struggle */}
          {scene.id === 'hook' && (
            <>
              <CrowdFigure x={200 - localFrame * 0.4} y={1100} scale={0.68} opacity={0.5} showQuestion />
              <CrowdFigure x={860 - localFrame * 0.5} y={1110} scale={0.65} opacity={0.45} showQuestion={false} />
            </>
          )}
          {scene.id === 'struggle' && (
            <CrowdFigure x={840 + localFrame * 0.35} y={1125} scale={0.62} opacity={0.4} showQuestion />
          )}

          {/* Main Character */}
          <g opacity={charEnter}>
            <FlatCharacter
              x={charX}
              y={charY}
              scale={charScale}
              walking={isWalking}
              mood={mood}
            />
          </g>
        </svg>
      </CameraRig>

      {/* Top Title (Safe Zone >= 150px) */}
      <div
        style={{
          position: 'absolute',
          top: 170,
          left: 60,
          right: 60,
          display: 'flex',
          justifyContent: 'center',
          paddingTop: 8,
          paddingBottom: 8,
        }}
      >
        <KineticTitle
          text={scene.title}
          fontSize={52}
          color="#1E293B"
          accent="#2C6E7A"
          accentSecondary="#1E293B"
          startFrame={4}
        />
      </div>

      {/* Arabic Ayah in Scene 3 */}
      {scene.arabic && (
        <div
          style={{
            position: 'absolute',
            top: 340,
            left: 64,
            right: 64,
            background: 'rgba(28, 36, 48, 0.78)',
            borderRadius: 24,
            padding: '28px 32px',
            border: '2px solid rgba(255, 217, 160, 0.45)',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: 14,
          }}
        >
          <ArabicText
            text={scene.arabic}
            fontSize={46}
            color="#FFF4DC"
            splitMode="word"
            wordStagger={4}
            glow
          />
          {scene.source && (
            <div
              style={{
                fontSize: 28,
                color: '#FFD9A0',
                fontWeight: 600,
                lineHeight: 1.4,
                paddingTop: 4,
                paddingBottom: 4,
              }}
            >
              {scene.source}
            </div>
          )}
        </div>
      )}

    </AbsoluteFill>
  );
};
