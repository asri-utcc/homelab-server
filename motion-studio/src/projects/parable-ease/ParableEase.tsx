/**
 * look-49 "Paper Parable" — ใจที่สงบเมื่อรำลึก:
 *   "พร้อมกับความยาก มีความง่าย" (ซูเราะฮ์อัชชัรห์ 94:5–6)
 *
 * Demonstrates adapting the reference's nature metaphors (seed, sea cliff, path) to a CITY + SEA world:
 *   S1 looming skyscrapers in rain → S2 close-up, burden boxes stack up (rack-focus city) →
 *   S3 small boat in a storm, no shore → S4 golden sky + Arabic ayah → S5 pavement cross-section: a
 *   sprout pushes through the crack WHILE it still rains ("with", not "after") → S6 dawn pier, skyline, calm sea.
 * Scenes are timed in progress (0..1) of their TTS scene length, so re-voicing never breaks the layout.
 */
import React from 'react';
import { AbsoluteFill, Easing, Sequence, interpolate, spring, useCurrentFrame } from 'remotion';
import { ThaiFontLoader } from '../../components/ThaiFontLoader';
import { CornerWatermark } from '../../components/CornerWatermark';
import { ArabicText, ParticleField } from '../../components/fx';
import {
  Boat,
  BoxStack,
  Camera,
  Cloud,
  Everyman,
  H,
  Layer,
  Mountains,
  P,
  PaperGrade,
  Rain,
  Sea,
  Skyline,
  Sky,
  SourcePlate,
  Strata,
  SunGlow,
  Swell,
  TopCaption,
  W,
  makeSkyline,
  swellY,
  type ParableCue,
} from '../../components/parable';
import rawScript from './script.json';

interface TLScene {
  id: string;
  startFrame: number;
  endFrame: number;
  cues?: ParableCue[];
}
export interface ParableEaseProps {
  fps: number;
  totalFrames: number;
  scenes: TLScene[];
}

const XFADE = 12;
const BRAND = 'jaisangob' as const;

function buildDefaultProps(): ParableEaseProps {
  const fps = 30;
  let cursor = 0;
  const scenes: TLScene[] = [];
  for (const sc of rawScript.scenes as Array<{ id: string; narration: string; subtitles: Array<{ text: string; highlight?: string }> }>) {
    const dur = Math.round((sc.narration.length / 13) * fps) + 20;
    const per = Math.floor((dur - 12) / sc.subtitles.length);
    const cues = sc.subtitles.map((s, i) => ({
      text: s.text,
      highlight: s.highlight,
      startFrame: cursor + 8 + i * per,
      endFrame: cursor + 8 + (i + 1) * per,
    }));
    scenes.push({ id: sc.id, startFrame: cursor, endFrame: cursor + dur, cues });
    cursor += dur;
  }
  return { fps, totalFrames: cursor + 48, scenes };
}
export const DEFAULT_PARABLE_EASE_PROPS = buildDefaultProps();

const clamp = { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' } as const;
const ease = Easing.bezier(0.45, 0, 0.25, 1);
const lerp = (f: number, a: number, b: number, v0: number, v1: number) => interpolate(f, [a, b], [v0, v1], { ...clamp, easing: ease });

interface SceneProps {
  f: number;
  len: number;
  cues: number[]; // local cue start frames
}

// ---------------------------------------------------------------------------
// S1 — the city presses down (wide, rain, looming towers)
// ---------------------------------------------------------------------------
const FAR = makeSkyline('s1-far', -220, W + 220, 380, 760, P.tower);
const NEAR_L = makeSkyline('s1-nl', -260, 300, 900, 1250, P.tower);
const NEAR_R = makeSkyline('s1-nr', 780, W + 260, 900, 1250, P.tower);

const CityStreet: React.FC<{ f: number; press: number; blur?: number; man?: boolean; car?: boolean }> = ({ f, press, blur = 0, man = true, car = true }) => {
  const carX = interpolate(f, [0, 150], [-420, W + 200], clamp);
  return (
    <>
      <Layer blur={blur * 1.4}>
        <Sky g={['#9AA7AB', '#C9C9BF']} />
        <Skyline towers={FAR} base={1470} windowColor="#9FA9AA" />
      </Layer>
      <Layer blur={blur} scale={1 + press * 0.08} origin={[W / 2, 1480]}>
        <g transform={`rotate(${press * 3} 300 1480)`}>
          <Skyline towers={NEAR_L} base={1480} />
        </g>
        <g transform={`rotate(${-press * 3} 780 1480)`}>
          <Skyline towers={NEAR_R} base={1480} />
        </g>
      </Layer>
      <Layer blur={blur * 0.6}>
        <rect x={-300} y={1470} width={W + 600} height={70} fill="#A9A59C" />
        <rect x={-300} y={1535} width={W + 600} height={600} fill="#86827C" />
        {[0, 1, 2, 3, 4, 5].map((i) => (
          <rect key={i} x={-60 + i * 220} y={1720} width={110} height={12} fill="#D8D2C2" opacity={0.7} />
        ))}
        <ellipse cx={260} cy={1640} rx={90} ry={14} fill="#9C9993" />
        <ellipse cx={820} cy={1800} rx={120} ry={16} fill="#9C9993" />
        {man ? <Everyman x={560} y={1532} s={0.34} frame={f} headDrop={press * 6} headTilt={press * 6} /> : null}
        {car ? (
          <g transform={`translate(${carX} 1660)`}>
            <rect x={0} y={-90} width={300} height={90} rx={16} fill="#B2483A" />
            <rect x={40} y={-140} width={190} height={60} rx={14} fill="#B2483A" />
            <rect x={60} y={-128} width={70} height={40} rx={6} fill="#D9E0DE" opacity={0.8} />
            <rect x={142} y={-128} width={70} height={40} rx={6} fill="#D9E0DE" opacity={0.8} />
            <rect x={0} y={-40} width={300} height={14} fill="#E9DCC0" />
            <circle cx={64} cy={2} r={26} fill="#2E2A27" />
            <circle cx={236} cy={2} r={26} fill="#2E2A27" />
          </g>
        ) : null}
      </Layer>
    </>
  );
};

const S1: React.FC<SceneProps> = ({ f, len }) => {
  const press = lerp(f, 0, len, 0, 1);
  return (
    <AbsoluteFill>
      <Camera zoom={lerp(f, 0, len, 1, 1.16)} focus={[560, 1380]}>
        <CityStreet f={f} press={press} />
      </Camera>
      <Layer>
        <Rain frame={f} count={110} opacity={0.42} seed="s1" />
      </Layer>
    </AbsoluteFill>
  );
};

// ---------------------------------------------------------------------------
// S2 — close-up rack focus; one box lands per phrase (work, debt, problems)
// ---------------------------------------------------------------------------
const S2: React.FC<SceneProps & { fps: number }> = ({ f, len, cues, fps }) => {
  const n = cues.filter((c) => f >= c).length;
  const drops = cues.map((c) => {
    const sp = spring({ frame: f - c, fps, config: { damping: 11, stiffness: 140, mass: 0.7 } });
    return (1 - sp) * 520;
  });
  const load = Math.min(n, 3) / 3;
  const arms = { sh: 10, el: -55 };
  return (
    <AbsoluteFill>
      <AbsoluteFill style={{ transform: `translate(${lerp(f, 0, len, 30, -30)}px, 0) scale(1.9)`, transformOrigin: '540px 1420px' }}>
        <CityStreet f={f + 200} press={1} blur={9} man={false} car={false} />
      </AbsoluteFill>
      <Camera zoom={lerp(f, 0, len, 1, 1.06)} focus={[540, 1100]}>
        <Layer>
          <Everyman
            x={540}
            y={1700}
            s={1.5}
            frame={f}
            left={arms}
            right={arms}
            headDrop={load * 14}
            headTilt={load * 7}
            hold={<BoxStack x={0} y={-230} n={Math.max(1, n)} drop={drops} />}
          />
        </Layer>
      </Camera>
      <Layer>
        <Rain frame={f} count={70} opacity={0.35} seed="s2" speed={44} />
      </Layer>
    </AbsoluteFill>
  );
};

// ---------------------------------------------------------------------------
// S3 — small boat in a storm, no shore in sight
// ---------------------------------------------------------------------------
const S3: React.FC<SceneProps> = ({ f, len }) => {
  const amp = 70;
  const by = swellY(540, 1300, f, amp, 0.07, 0.006, 0.4);
  const slope = (swellY(560, 1300, f, amp, 0.07, 0.006, 0.4) - swellY(520, 1300, f, amp, 0.07, 0.006, 0.4)) / 40;
  const flash = Math.max(0, 1 - Math.abs(f - len * 0.42) / 3) * 0.55 + Math.max(0, 1 - Math.abs(f - len * 0.47) / 2) * 0.35;
  return (
    <AbsoluteFill>
      <Camera zoom={lerp(f, 0, len, 1.12, 1.0)} focus={[540, 1250]} roll={Math.sin(f / 26) * 1.6}>
        <Layer>
          <Sky g={P.skyStorm} />
          <Cloud x={200} y={560} s={1.6} color="#7D878A" shade="#6B7477" />
          <Cloud x={860} y={480} s={1.9} color="#848D90" shade="#6B7477" />
          <Cloud x={560} y={760} s={1.3} color="#949C9E" shade="#7D8588" />
          <Swell y={1100} frame={f} amp={26} color="#4C6E7E" speed={0.04} k={0.01} />
          <Swell y={1200} frame={f} amp={44} color="#43677A" speed={0.055} k={0.008} phase={2} />
          <Boat x={540} y={by - 4} s={1.15} rot={Math.atan(slope) * 57 * 0.9}>
            <Everyman x={-40} y={-20} s={0.3} frame={f} headTilt={-4} shadow={false} />
          </Boat>
          <Swell y={1360} frame={f} amp={amp * 0.8} color={P.seaStorm} speed={0.07} k={0.006} phase={0.4 + 1.6} />
          <Swell y={1600} frame={f} amp={60} color="#2F4D5C" speed={0.085} k={0.005} phase={3} />
        </Layer>
      </Camera>
      <Layer>
        <Rain frame={f} count={150} opacity={0.5} seed="s3" speed={52} slant={0.3} />
      </Layer>
      <AbsoluteFill style={{ background: '#F4F1E6', opacity: flash }} />
    </AbsoluteFill>
  );
};

// ---------------------------------------------------------------------------
// S4 — golden sky over a calm sea + the ayah
// ---------------------------------------------------------------------------
const S4: React.FC<SceneProps & { arabic: string; source: string }> = ({ f, len, cues, arabic, source }) => {
  const sunY = lerp(f, 0, len, 1080, 930);
  const arStart = cues[1] ?? 40;
  return (
    <AbsoluteFill>
      <Camera zoom={lerp(f, 0, len, 1.0, 1.08)} focus={[540, 1000]}>
        <Layer>
          <Sky g={P.skyGold} />
          <SunGlow x={600} y={sunY} r={80} glow={lerp(f, 0, len * 0.6, 0.5, 1)} disc={0.75} />
          <Cloud x={interpolate(f, [0, len], [180, 260])} y={1060} s={1.5} opacity={0.92} />
          <Cloud x={interpolate(f, [0, len], [880, 800])} y={1000} s={1.25} opacity={0.9} />
          <Cloud x={interpolate(f, [0, len], [520, 590])} y={1180} s={1.7} opacity={0.95} />
          <Sea y={1330} frame={f} color="#5C8EA0" deep="#3E7088" lines={7} />
          <rect x={560} y={1340} width={90} height={8} rx={4} fill={P.sun} opacity={0.6} />
          <rect x={530} y={1380} width={150} height={8} rx={4} fill={P.sun} opacity={0.4} />
        </Layer>
      </Camera>
      {arabic.split('|').map((line, i) => (
        <AbsoluteFill key={i} style={{ top: 520 + i * 150, height: 150, alignItems: 'center', justifyContent: 'center' }}>
          <ArabicText text={line.trim()} fontSize={70} color="#FFF9EC" glow="rgba(140,90,30,0.55)" startFrame={(i ? cues[3] ?? arStart + 60 : arStart)} durationFrames={36} maxWidth={940} splitMode="word" wordStagger={6} />
        </AbsoluteFill>
      ))}
      <SourcePlate text={source} frame={f} at={arStart + 30} y={860} />
    </AbsoluteFill>
  );
};

// ---------------------------------------------------------------------------
// S5 — "WITH": a sprout breaks the pavement while the rain still falls
// ---------------------------------------------------------------------------
const S5_CITY = makeSkyline('s5', -200, W + 200, 300, 620, P.tower);
const S5: React.FC<SceneProps> = ({ f, len, cues }) => {
  const groundY = 1060;
  const grow = lerp(f, 6, (cues[2] ?? len * 0.6) + 10, 0, 1);
  const seedY = 1560;
  const tipY = seedY - grow * (seedY - groundY + 150);
  const open = lerp(f, cues[2] ?? len * 0.6, (cues[2] ?? len * 0.6) + 26, 0, 1);
  const bloom = lerp(f, (cues[2] ?? len * 0.6) + 14, (cues[2] ?? len * 0.6) + 40, 0, 1);
  const crack = lerp(f, len * 0.25, len * 0.5, 0, 1);
  const stem = `M 540 ${seedY} C 520 ${seedY - 120} 560 ${seedY - 260} 540 ${Math.max(tipY, seedY - 340)} S 548 ${tipY + 40} 540 ${tipY}`;
  return (
    <AbsoluteFill>
      <Camera zoom={lerp(f, 0, len, 1.0, 1.1)} focus={[540, 1060]}>
        <Layer blur={5}>
          <Sky g={['#A7B4B6', '#CBCDC3']} />
          <Skyline towers={S5_CITY} base={groundY - 30} windowColor="#A3ACAD" />
        </Layer>
        <Layer>
          <Strata y={groundY + 70} seed="s5" top={P.earth} />
          <rect x={-300} y={groundY - 30} width={W + 600} height={100} fill={P.asphalt} />
          <rect x={-300} y={groundY - 34} width={W + 600} height={14} fill={P.asphaltTop} />
          {/* crack opens around the stem */}
          <polygon
            points={`${540 - 40 * crack},${groundY - 34} ${520},${groundY} ${548},${groundY + 30} ${530},${groundY + 70} ${552},${groundY + 70} ${566},${groundY + 26} ${548},${groundY} ${540 + 46 * crack},${groundY - 34}`}
            fill="#3E3A36"
            opacity={0.25 + crack * 0.75}
          />
          {/* seed + roots */}
          <ellipse cx={540} cy={seedY + 12} rx={30} ry={22} fill="#C68A4C" />
          <path d={`M 530 ${seedY + 30} q -20 50 -50 ${70 * grow + 10}`} stroke="#EDE0C6" strokeWidth={4} fill="none" opacity={grow > 0.05 ? 1 : 0} />
          <path d={`M 548 ${seedY + 30} q 10 40 34 ${60 * grow + 6}`} stroke="#EDE0C6" strokeWidth={4} fill="none" opacity={grow > 0.1 ? 1 : 0} />
          {grow > 0.02 ? <path d={stem} stroke="#79B04A" strokeWidth={9} fill="none" strokeLinecap="round" /> : null}
          {open > 0 ? (
            <g transform={`translate(540 ${tipY + 30})`}>
              <path d="M 0 0 C -40 -40 -90 -30 -110 -10 C -70 6 -30 8 0 0 Z" fill="#86BE55" transform={`scale(${open})`} />
              <path d="M 0 0 C 40 -40 90 -30 110 -10 C 70 6 30 8 0 0 Z" fill="#6FA444" transform={`scale(${open})`} />
            </g>
          ) : null}
          {bloom > 0 ? (
            <g transform={`translate(540 ${tipY}) scale(${bloom})`}>
              {[0, 72, 144, 216, 288].map((a) => (
                <ellipse key={a} cx={0} cy={-22} rx={14} ry={24} fill="#F2D48A" transform={`rotate(${a + f * 0.3})`} />
              ))}
              <circle r={13} fill="#E39A4E" />
            </g>
          ) : null}
        </Layer>
      </Camera>
      <Layer>
        <Rain frame={f} count={80} opacity={0.36} seed="s5" speed={40} />
      </Layer>
    </AbsoluteFill>
  );
};

// ---------------------------------------------------------------------------
// S6 — dawn on the pier: calm sea, lit skyline, the boat safe; he reaches toward the light
// ---------------------------------------------------------------------------
const S6_CITY = makeSkyline('s6', -200, 420, 360, 820, P.towerDusk);
const S6: React.FC<SceneProps & { fps: number }> = ({ f, len, cues, fps }) => {
  const sunY = lerp(f, 0, len, 1250, 1040);
  const reach = spring({ frame: f - (cues[1] ?? 40), fps, config: { damping: 18, stiffness: 60 } });
  return (
    <AbsoluteFill>
      <Camera zoom={lerp(f, 0, len, 1.14, 1.0)} focus={[560, 1300]}>
        <Layer>
          <Sky g={P.skyDawn} />
          <SunGlow x={680} y={sunY} r={78} glow={lerp(f, 0, len, 0.6, 1.15)} />
          <Cloud x={260} y={760} s={1.1} opacity={0.9} />
          <Cloud x={880} y={660} s={0.9} opacity={0.85} />
          <Mountains y={1250} color={P.mountainFar} seed="s6m" h={90} />
        </Layer>
        <Layer>
          <Skyline towers={S6_CITY} base={1250} lit={lerp(f, 0, len, 0.2, 0.7)} windowColor="#77737F" />
          <Sea y={1248} frame={f} color="#6E98A6" deep="#457C92" lines={8} />
          <rect x={620} y={1262} width={130} height={9} rx={4} fill={P.sun} opacity={0.75} />
          <rect x={590} y={1300} width={190} height={9} rx={4} fill={P.sun} opacity={0.5} />
          <Boat x={900} y={1290 + Math.sin(f / 30) * 4} s={0.32} rot={Math.sin(f / 40) * 2} />
          {/* pier */}
          <polygon points="-100,1560 1180,1560 1180,2000 -100,2000" fill={P.wood} />
          <rect x={-100} y={1548} width={1280} height={20} fill={P.woodDark} />
          {[0, 1, 2, 3, 4, 5, 6].map((i) => (
            <rect key={i} x={-40 + i * 190} y={1568} width={8} height={400} fill={P.woodDark} opacity={0.5} />
          ))}
          <Everyman
            x={470}
            y={1640}
            s={1.05}
            frame={f}
            lookUp={reach * 0.6}
            right={{ sh: 8 + reach * 92, el: 4 - reach * 10 }}
            left={{ sh: 8, el: 4 }}
          />
        </Layer>
      </Camera>
      <ParticleField count={26} seed="s6-dust" color="#FFE6B8" drift={18} size={3.4} opacity={0.55} bokehRatio={0.25} />
    </AbsoluteFill>
  );
};

// ---------------------------------------------------------------------------
const SceneShell: React.FC<{ children: (f: number) => React.ReactNode; first: boolean }> = ({ children, first }) => {
  const f = useCurrentFrame();
  const op = first ? 1 : interpolate(f, [0, XFADE], [0, 1], clamp);
  return <AbsoluteFill style={{ opacity: op }}>{children(f)}</AbsoluteFill>;
};

export const ParableEase: React.FC<Partial<ParableEaseProps> & Record<string, unknown>> = (props) => {
  const frame = useCurrentFrame();
  const fps = (props.fps as number) || 30;
  const scenes = (props.scenes && props.scenes.length ? props.scenes : DEFAULT_PARABLE_EASE_PROPS.scenes) as TLScene[];
  const total = (props.totalFrames as number) || DEFAULT_PARABLE_EASE_PROPS.totalFrames;
  const allCues = scenes.flatMap((s) => s.cues ?? []);
  const s4raw = (rawScript.scenes as Array<{ id: string; arabic?: string; source?: string }>).find((s) => s.id === 's4_ayah');
  const endFade = interpolate(frame, [total - 18, total], [1, 0], clamp);

  return (
    <AbsoluteFill style={{ backgroundColor: '#2a1d14' }}>
      <ThaiFontLoader />
      <AbsoluteFill style={{ opacity: endFade }}>
        {scenes.map((sc, i) => {
          const last = i === scenes.length - 1;
          const len = (last ? total : sc.endFrame) - sc.startFrame + (last ? 0 : XFADE);
          const cues = (sc.cues ?? []).map((c) => c.startFrame - sc.startFrame);
          const body = (f: number) => {
            const p = { f, len, cues };
            switch (sc.id) {
              case 's1_city':
                return <S1 {...p} />;
              case 's2_burden':
                return <S2 {...p} fps={fps} />;
              case 's3_storm':
                return <S3 {...p} />;
              case 's4_ayah':
                return <S4 {...p} arabic={s4raw?.arabic ?? ''} source={s4raw?.source ?? ''} />;
              case 's5_with':
                return <S5 {...p} />;
              default:
                return <S6 {...p} fps={fps} />;
            }
          };
          return (
            <Sequence key={sc.id} from={sc.startFrame} durationInFrames={Math.max(1, len)} name={sc.id}>
              <SceneShell first={i === 0}>{body}</SceneShell>
            </Sequence>
          );
        })}
        <PaperGrade />
        <TopCaption cues={allCues} frame={frame} />
      </AbsoluteFill>
      <CornerWatermark brand={BRAND} />
    </AbsoluteFill>
  );
};
