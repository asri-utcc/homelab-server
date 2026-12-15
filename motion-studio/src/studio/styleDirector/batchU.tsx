import React from 'react';
import { AbsoluteFill, Easing, interpolate, spring } from 'remotion';
import { THAI_FONT_FAMILY } from '../../components/ThaiFontLoader';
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
  Sky,
  Skyline,
  SourcePlate,
  Strata,
  SunGlow,
  Swell,
  Tree,
  W,
  makeSkyline,
  swellY,
} from '../../components/parable';
import { PropShadow, StoryProp, beatFrames, hasStoryProps, scenePropsOf } from '../../components/storyprops';
import type { StudioScene } from '../types';
import { sceneTexts } from './kit';
import type { StyleDirectorDef, StyleShotArgs } from './types';

// ============================================================================
// BATCH U — look-49: Paper Parable (นิทานอุปมากระดาษวินเทจ)
// Flat muted vintage poster vectors under a warm PaperGrade filter, featuring
// one faceless Everyman across six reusable visual-metaphor worlds: looming
// rainy city, rack-focus burden stack, storm-tossed boat, golden revelation
// sky, sprout cracking asphalt strata, and dawn sunrise pier.
// TopCaption renders at y=262..420, so all key visuals stay at y >= 480.
// ============================================================================

const clamp = { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' } as const;
const ease = Easing.bezier(0.45, 0, 0.25, 1);
const lerp = (f: number, a: number, b: number, v0: number, v1: number) =>
  interpolate(f, [a, Math.max(a + 1, b)], [v0, v1], { ...clamp, easing: ease });

const RELIGIOUS_RE =
  /(อิสลาม|หะดีษ|อัลกุรอาน|อัลลอฮ์|นบี|มัสยิด|ละหมาด|ดุอา|ซุนนะฮ์|ซูเราะฮ์|อายะฮ์|islam|hadith|quran|allah|sunnah)/i;

function isIslamicScene(scene: StudioScene): boolean {
  if (scene.arabic || scene.source) return true;
  const t = sceneTexts(scene);
  return RELIGIOUS_RE.test([t.title, t.subtitle, scene.narration || '', scene.quote?.text || ''].join(' '));
}

function splitArabicLines(raw?: string): string[] {
  const clean = (raw || '').trim();
  if (!clean) return [];
  if (clean.includes('|')) return clean.split('|').map((s) => s.trim()).filter(Boolean).slice(0, 3);
  const words = clean.split(/\s+/).filter(Boolean);
  if (words.length <= 5) return [clean];
  const nLines = words.length > 10 ? 3 : 2;
  const per = Math.ceil(words.length / nLines);
  const out: string[] = [];
  for (let i = 0; i < words.length; i += per) {
    out.push(words.slice(i, i + per).join(' '));
  }
  return out.slice(0, 3);
}

const FAR_CITY = makeSkyline('u-far', -220, W + 220, 380, 760, P.tower);
const NEAR_L = makeSkyline('u-nl', -260, 300, 900, 1250, P.tower);
const NEAR_R = makeSkyline('u-nr', 780, W + 260, 900, 1250, P.tower);
const S5_CITY = makeSkyline('u-s5', -200, W + 200, 300, 620, P.tower);
const S6_CITY = makeSkyline('u-s6', -200, 420, 360, 820, P.towerDusk);

const CityStreet: React.FC<{ f: number; press: number; blur?: number; man?: boolean; car?: boolean; cap?: boolean }> = ({
  f,
  press,
  blur = 0,
  man = true,
  car = true,
  cap = false,
}) => {
  const carX = interpolate(f, [0, 150], [-420, W + 220], clamp);
  return (
    <>
      <Layer blur={blur * 1.4}>
        <Sky g={['#9AA7AB', '#C9C9BF']} />
        <Skyline towers={FAR_CITY} base={1470} windowColor="#9FA9AA" />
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
        {man ? <Everyman x={556} y={1532} s={0.35} frame={f} headDrop={press * 6} headTilt={press * 6} outfit={{ cap }} /> : null}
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

// ---------------------------------------------------------------------------
// Shot 1: parable-city-rain — looming towers in diagonal rain, small Everyman
// ---------------------------------------------------------------------------
const Look49CityRain: React.FC<StyleShotArgs> = ({ scene, sceneIndex, localFrame, durationFrames }) => {
  const press = lerp(localFrame, 0, durationFrames, 0, 1);
  const islamic = isIslamicScene(scene);
  return (
    <AbsoluteFill>
      <Camera zoom={lerp(localFrame, 0, durationFrames, 1.0, 1.16)} focus={[560, 1380]}>
        <CityStreet f={localFrame} press={press} cap={islamic} />
      </Camera>
      <Layer>
        <Rain frame={localFrame} count={110} opacity={0.42} seed={`p1-${sceneIndex}`} />
      </Layer>
      <PaperGrade />
    </AbsoluteFill>
  );
};

// ---------------------------------------------------------------------------
// Shot 2: parable-burden-stack — rack-focus close-up, boxes drop per beat/bullet
// ---------------------------------------------------------------------------
const Look49BurdenStack: React.FC<StyleShotArgs> = ({ scene, sceneIndex, localFrame, durationFrames, fps }) => {
  const islamic = isIslamicScene(scene);
  const t = sceneTexts(scene);
  const beats = Math.max(2, Math.min(4, scene.cues?.length || t.bullets.length || 3));
  const beatFrames = Array.from({ length: beats }, (_, i) => Math.round(8 + (durationFrames * 0.65 * i) / beats));
  const n = Math.max(1, beatFrames.filter((bf) => localFrame >= bf).length);
  const drops = beatFrames.map((bf) => {
    const sp = spring({ frame: Math.max(0, localFrame - bf), fps, config: { damping: 11, stiffness: 140, mass: 0.7 } });
    return (1 - sp) * 520;
  });
  const load = Math.min(n, 3) / 3;
  const arms = { sh: 10, el: -55 };

  return (
    <AbsoluteFill>
      <AbsoluteFill
        style={{
          transform: `translate(${lerp(localFrame, 0, durationFrames, 30, -30)}px, 0) scale(1.9)`,
          transformOrigin: '540px 1420px',
        }}
      >
        <CityStreet f={localFrame + 200} press={1} blur={9} man={false} car={false} />
      </AbsoluteFill>
      <Camera zoom={lerp(localFrame, 0, durationFrames, 1.0, 1.07)} focus={[540, 1100]}>
        <Layer>
          <Everyman
            x={540}
            y={1700}
            s={1.48}
            frame={localFrame}
            left={arms}
            right={arms}
            headDrop={load * 14}
            headTilt={load * 7}
            outfit={{ cap: islamic }}
            hold={<BoxStack x={0} y={-230} n={n} drop={drops} />}
          />
        </Layer>
      </Camera>
      <Layer>
        <Rain frame={localFrame} count={70} opacity={0.34} seed={`p2-${sceneIndex}`} speed={44} />
      </Layer>
      <PaperGrade />
    </AbsoluteFill>
  );
};

// ---------------------------------------------------------------------------
// Shot 3: parable-storm-sea — small boat rocking on stormy ocean swells
// ---------------------------------------------------------------------------
const Look49StormSea: React.FC<StyleShotArgs> = ({ scene, sceneIndex, localFrame, durationFrames }) => {
  const islamic = isIslamicScene(scene);
  const amp = 70;
  const by = swellY(540, 1300, localFrame, amp, 0.07, 0.006, 0.4);
  const slope =
    (swellY(560, 1300, localFrame, amp, 0.07, 0.006, 0.4) - swellY(520, 1300, localFrame, amp, 0.07, 0.006, 0.4)) / 40;
  const flash =
    Math.max(0, 1 - Math.abs(localFrame - durationFrames * 0.42) / 3) * 0.5 +
    Math.max(0, 1 - Math.abs(localFrame - durationFrames * 0.47) / 2) * 0.3;

  return (
    <AbsoluteFill>
      <Camera zoom={lerp(localFrame, 0, durationFrames, 1.12, 1.0)} focus={[540, 1250]} roll={Math.sin(localFrame / 26) * 1.6}>
        <Layer>
          <Sky g={P.skyStorm} />
          <Cloud x={200} y={560} s={1.6} color="#7D878A" shade="#6B7477" />
          <Cloud x={860} y={490} s={1.85} color="#848D90" shade="#6B7477" />
          <Cloud x={560} y={760} s={1.3} color="#949C9E" shade="#7D8588" />
          <Swell y={1100} frame={localFrame} amp={26} color="#4C6E7E" speed={0.04} k={0.01} />
          <Swell y={1200} frame={localFrame} amp={44} color="#43677A" speed={0.055} k={0.008} phase={2} />
          <Boat x={540} y={by - 4} s={1.15} rot={Math.atan(slope) * 57 * 0.9}>
            <Everyman x={-40} y={-20} s={0.3} frame={localFrame} headTilt={-4} shadow={false} outfit={{ cap: islamic }} />
          </Boat>
          <Swell y={1360} frame={localFrame} amp={amp * 0.8} color={P.seaStorm} speed={0.07} k={0.006} phase={2.0} />
          <Swell y={1600} frame={localFrame} amp={60} color="#2F4D5C" speed={0.085} k={0.005} phase={3} />
        </Layer>
      </Camera>
      <Layer>
        <Rain frame={localFrame} count={145} opacity={0.48} seed={`p3-${sceneIndex}`} speed={52} slant={0.3} />
      </Layer>
      <AbsoluteFill style={{ background: '#F4F1E6', opacity: flash }} />
      <PaperGrade />
    </AbsoluteFill>
  );
};

// ---------------------------------------------------------------------------
// Shot 4: parable-golden-sky — golden sky + calm sea + Arabic ayah / quote / stat
// ---------------------------------------------------------------------------
const Look49GoldenSky: React.FC<StyleShotArgs> = ({ scene, localFrame, durationFrames }) => {
  const sunY = lerp(localFrame, 0, durationFrames, 1080, 930);
  const arabicLines = splitArabicLines(scene.arabic);
  const t = sceneTexts(scene);
  const statText = scene.stat
    ? `${scene.stat.prefix ?? ''}${scene.stat.value}${scene.stat.suffix ?? ''}${scene.stat.unit ? ` ${scene.stat.unit}` : ''}`.trim()
    : '';
  const sourceText = scene.source || scene.quote?.source || scene.quote?.author || (statText ? scene.stat?.label || '' : '');
  const centerpiece = scene.quote?.text || statText || t.subtitle || '';

  return (
    <AbsoluteFill>
      <Camera zoom={lerp(localFrame, 0, durationFrames, 1.0, 1.09)} focus={[540, 1000]}>
        <Layer>
          <Sky g={P.skyGold} />
          <SunGlow x={600} y={sunY} r={80} glow={lerp(localFrame, 0, durationFrames * 0.6, 0.5, 1)} disc={0.75} />
          <Cloud x={interpolate(localFrame, [0, Math.max(1, durationFrames)], [180, 260])} y={1060} s={1.5} opacity={0.92} />
          <Cloud x={interpolate(localFrame, [0, Math.max(1, durationFrames)], [880, 800])} y={1000} s={1.25} opacity={0.9} />
          <Cloud x={interpolate(localFrame, [0, Math.max(1, durationFrames)], [520, 590])} y={1180} s={1.7} opacity={0.95} />
          <Sea y={1330} frame={localFrame} color="#5C8EA0" deep="#3E7088" lines={7} />
          <rect x={560} y={1340} width={90} height={8} rx={4} fill={P.sun} opacity={0.6} />
          <rect x={530} y={1380} width={150} height={8} rx={4} fill={P.sun} opacity={0.4} />
        </Layer>
      </Camera>

      {arabicLines.length > 0 ? (
        arabicLines.map((line, i) => (
          <AbsoluteFill key={i} style={{ top: 530 + i * 140, height: 140, alignItems: 'center', justifyContent: 'center' }}>
            <ArabicText
              text={line}
              fontSize={64}
              color="#FFF9EC"
              glow="rgba(140,90,30,0.55)"
              startFrame={16 + i * 32}
              durationFrames={34}
              maxWidth={920}
              splitMode="word"
              wordStagger={5}
            />
          </AbsoluteFill>
        ))
      ) : centerpiece ? (
        <AbsoluteFill style={{ top: 520, height: 340, alignItems: 'center', justifyContent: 'center', padding: '0 84px' }}>
          <div
            style={{
              fontFamily: THAI_FONT_FAMILY,
              fontWeight: 800,
              fontSize: statText ? 96 : centerpiece.length > 42 ? 44 : 56,
              lineHeight: 1.4,
              textAlign: 'center',
              color: '#FFF9EC',
              textShadow: '0 4px 18px rgba(90,54,20,0.45)',
              opacity: interpolate(localFrame, [10, 24], [0, 1], clamp),
              transform: `translateY(${interpolate(localFrame, [10, 24], [18, 0], clamp)}px)`,
            }}
          >
            {statText ? statText : `“${centerpiece}”`}
          </div>
        </AbsoluteFill>
      ) : null}

      {sourceText ? <SourcePlate text={sourceText} frame={localFrame} at={28} y={arabicLines.length > 2 ? 980 : 870} /> : null}
      <PaperGrade />
    </AbsoluteFill>
  );
};

// ---------------------------------------------------------------------------
// Shot 5: parable-sprout-earth — underground strata cross-section, sprout cracks asphalt
// ---------------------------------------------------------------------------
const Look49SproutEarth: React.FC<StyleShotArgs> = ({ sceneIndex, localFrame, durationFrames }) => {
  const groundY = 1060;
  const grow = lerp(localFrame, 6, durationFrames * 0.65, 0, 1);
  const seedY = 1560;
  const tipY = seedY - grow * (seedY - groundY + 150);
  const open = lerp(localFrame, durationFrames * 0.58, durationFrames * 0.78, 0, 1);
  const bloom = lerp(localFrame, durationFrames * 0.68, durationFrames * 0.9, 0, 1);
  const crack = lerp(localFrame, durationFrames * 0.25, durationFrames * 0.5, 0, 1);
  const stem = `M 540 ${seedY} C 520 ${seedY - 120} 560 ${seedY - 260} 540 ${Math.max(tipY, seedY - 340)} S 548 ${tipY + 40} 540 ${tipY}`;

  return (
    <AbsoluteFill>
      <Camera zoom={lerp(localFrame, 0, durationFrames, 1.0, 1.1)} focus={[540, 1060]}>
        <Layer blur={5}>
          <Sky g={['#A7B4B6', '#CBCDC3']} />
          <Skyline towers={S5_CITY} base={groundY - 30} windowColor="#A3ACAD" />
        </Layer>
        <Layer>
          <Strata y={groundY + 70} seed={`s5-${sceneIndex}`} top={P.earth} />
          <rect x={-300} y={groundY - 30} width={W + 600} height={100} fill={P.asphalt} />
          <rect x={-300} y={groundY - 34} width={W + 600} height={14} fill={P.asphaltTop} />
          <polygon
            points={`${540 - 40 * crack},${groundY - 34} 520,${groundY} 548,${groundY + 30} 530,${groundY + 70} 552,${groundY + 70} 566,${groundY + 26} 548,${groundY} ${540 + 46 * crack},${groundY - 34}`}
            fill="#3E3A36"
            opacity={0.25 + crack * 0.75}
          />
          <ellipse cx={540} cy={seedY + 12} rx={30} ry={22} fill="#C68A4C" />
          <path
            d={`M 530 ${seedY + 30} q -20 50 -50 ${70 * grow + 10}`}
            stroke="#EDE0C6"
            strokeWidth={4}
            fill="none"
            opacity={grow > 0.05 ? 1 : 0}
          />
          <path
            d={`M 548 ${seedY + 30} q 10 40 34 ${60 * grow + 6}`}
            stroke="#EDE0C6"
            strokeWidth={4}
            fill="none"
            opacity={grow > 0.1 ? 1 : 0}
          />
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
                <ellipse key={a} cx={0} cy={-22} rx={14} ry={24} fill="#F2D48A" transform={`rotate(${a + localFrame * 0.3})`} />
              ))}
              <circle r={13} fill="#E39A4E" />
            </g>
          ) : null}
        </Layer>
      </Camera>
      <Layer>
        <Rain frame={localFrame} count={75} opacity={0.34} seed={`p5-${sceneIndex}`} speed={40} />
      </Layer>
      <PaperGrade />
    </AbsoluteFill>
  );
};

// ---------------------------------------------------------------------------
// Shot 6: parable-dawn-pier — dawn sunrise over calm sea, lit skyline & pier
// ---------------------------------------------------------------------------
const Look49DawnPier: React.FC<StyleShotArgs> = ({ scene, sceneIndex, localFrame, durationFrames, fps }) => {
  const islamic = isIslamicScene(scene);
  const sunY = lerp(localFrame, 0, durationFrames, 1250, 1030);
  const reach = spring({ frame: Math.max(0, localFrame - Math.round(durationFrames * 0.28)), fps, config: { damping: 18, stiffness: 60 } });
  const sourceText = scene.source || scene.quote?.source || '';

  return (
    <AbsoluteFill>
      <Camera zoom={lerp(localFrame, 0, durationFrames, 1.14, 1.0)} focus={[560, 1300]}>
        <Layer>
          <Sky g={P.skyDawn} />
          <SunGlow x={680} y={sunY} r={78} glow={lerp(localFrame, 0, durationFrames, 0.6, 1.15)} />
          <Cloud x={260} y={760} s={1.1} opacity={0.9} />
          <Cloud x={880} y={660} s={0.9} opacity={0.85} />
          <Mountains y={1250} color={P.mountainFar} seed={`p6m-${sceneIndex}`} h={95} />
        </Layer>
        <Layer>
          <Skyline towers={S6_CITY} base={1250} lit={lerp(localFrame, 0, durationFrames, 0.2, 0.72)} windowColor="#77737F" />
          <Tree x={140} y={1252} s={1.25} color={P.grassDark} />
          <Sea y={1248} frame={localFrame} color="#6E98A6" deep="#457C92" lines={8} />
          <rect x={620} y={1262} width={130} height={9} rx={4} fill={P.sun} opacity={0.75} />
          <rect x={590} y={1300} width={190} height={9} rx={4} fill={P.sun} opacity={0.5} />
          <Boat x={900} y={1290 + Math.sin(localFrame / 30) * 4} s={0.32} rot={Math.sin(localFrame / 40) * 2} />
          <polygon points="-100,1560 1180,1560 1180,2000 -100,2000" fill={P.wood} />
          <rect x={-100} y={1548} width={1280} height={20} fill={P.woodDark} />
          {[0, 1, 2, 3, 4, 5, 6].map((i) => (
            <rect key={i} x={-40 + i * 190} y={1568} width={8} height={400} fill={P.woodDark} opacity={0.5} />
          ))}
          <Everyman
            x={470}
            y={1640}
            s={1.05}
            frame={localFrame}
            lookUp={reach * 0.6}
            right={{ sh: 8 + reach * 92, el: 4 - reach * 10 }}
            left={{ sh: 8, el: 4 }}
            outfit={{ cap: islamic }}
          />
        </Layer>
      </Camera>
      <ParticleField count={26} seed={`p6-dust-${sceneIndex}`} color="#FFE6B8" drift={18} size={3.4} opacity={0.55} bokehRatio={0.25} />
      {sourceText ? <SourcePlate text={sourceText} frame={localFrame} at={24} y={1450} /> : null}
      <PaperGrade />
    </AbsoluteFill>
  );
};

// ---------------------------------------------------------------------------
// Shot 7: parable-prop-stage — Everyman beside the scene's own AI-drawn objects
// (scripts/scene_props.py). The world/grade stay look-49; the objects come from the topic.
// ---------------------------------------------------------------------------
const PROP_FAR = makeSkyline('u-pf', -220, W + 220, 300, 640, P.tower);

const PropBackdrop: React.FC<{ kind: number; f: number; dur: number; seed: string }> = ({ kind, f, dur, seed }) => {
  const ground = 1490;
  if (kind === 1) {
    return (
      <>
        <Layer blur={2}>
          <Sky g={P.skyGold} />
          <SunGlow x={820} y={lerp(f, 0, dur, 1180, 1100)} r={70} glow={0.8} disc={0.7} />
          <Cloud x={220} y={700} s={1.1} opacity={0.85} />
          <Mountains y={ground - 10} color={P.mountainFar} seed={`${seed}-m`} h={140} />
        </Layer>
        <Layer>
          <rect x={-100} y={ground - 20} width={W + 200} height={H} fill={P.grass} />
          <rect x={-100} y={ground + 70} width={W + 200} height={H} fill={P.grassDark} opacity={0.55} />
          <path d={`M 380 ${H} Q 520 ${ground + 120} 560 ${ground - 20} L 600 ${ground - 20} Q 640 ${ground + 120} 840 ${H} Z`} fill={P.path} opacity={0.8} />
        </Layer>
      </>
    );
  }
  if (kind === 2) {
    return (
      <>
        <Layer blur={2}>
          <Sky g={P.skyDawn} />
          <SunGlow x={260} y={1220} r={64} glow={0.7} />
          <Cloud x={820} y={640} s={1} opacity={0.85} />
          <Sea y={ground - 230} frame={f} color="#6E98A6" deep="#457C92" lines={6} />
        </Layer>
        <Layer>
          <polygon points={`-100,${ground - 20} ${W + 100},${ground - 20} ${W + 100},${H} -100,${H}`} fill={P.wood} />
          <rect x={-100} y={ground - 32} width={W + 200} height={16} fill={P.woodDark} />
          {[0, 1, 2, 3, 4, 5].map((i) => (
            <rect key={i} x={-20 + i * 210} y={ground - 16} width={7} height={500} fill={P.woodDark} opacity={0.45} />
          ))}
        </Layer>
      </>
    );
  }
  return (
    <>
      <Layer blur={4}>
        <Sky g={P.skyDay} />
        <Cloud x={200} y={640} s={1.2} opacity={0.9} />
        <Cloud x={900} y={560} s={0.9} opacity={0.85} />
        <Skyline towers={PROP_FAR} base={ground - 10} windowColor="#A3ACAD" />
      </Layer>
      <Layer>
        <rect x={-100} y={ground - 20} width={W + 200} height={H} fill="#D9CDB5" />
        <rect x={-100} y={ground - 24} width={W + 200} height={10} fill="#C4B596" />
        <rect x={-100} y={ground + 150} width={W + 200} height={H} fill="#CDBFA4" opacity={0.6} />
      </Layer>
    </>
  );
};

const Look49PropStage: React.FC<StyleShotArgs> = ({ scene, sceneIndex, localFrame, durationFrames, fps, tokens, variant = 0 }) => {
  const islamic = isIslamicScene(scene);
  const { hero, held, extras } = scenePropsOf(scene);
  const flip = sceneIndex % 2 === 1;
  const ground = 1490;
  const heroX = flip ? 420 : 660;
  const manX = flip ? 830 : 250;
  const heroAt = 8;
  const beats = beatFrames(scene, extras.length, durationFrames, 0.3, 0.68);
  const point = spring({ frame: Math.max(0, localFrame - 22), fps, config: { damping: 16, stiffness: 70 } });
  const towardHero = flip ? 'left' : 'right';
  const pointArm = { sh: 10 + point * 68, el: -6 - point * 10 };
  const rest = { sh: 8, el: 4 };
  const holdArms = { sh: 10, el: -55 };

  return (
    <AbsoluteFill>
      <Camera zoom={lerp(localFrame, 0, durationFrames, 1.0, 1.07)} focus={[540, 1250]}>
        <PropBackdrop kind={(sceneIndex + variant) % 3} f={localFrame} dur={durationFrames} seed={`pp-${sceneIndex}`} />
        <Layer>
          {hero ? (
            <>
              <PropShadow x={heroX} y={ground} w={560} opacity={Math.min(1, localFrame / 14)} />
              <StoryProp prop={hero} x={heroX} y={ground} size={600} frame={localFrame} fps={fps} tokens={tokens} at={heroAt} enter="rise" />
            </>
          ) : null}
          <Everyman
            x={manX}
            y={ground + 20}
            s={0.9}
            frame={localFrame}
            left={held ? holdArms : towardHero === 'left' ? pointArm : rest}
            right={held ? holdArms : towardHero === 'right' ? pointArm : rest}
            lookUp={held ? 0 : point * 0.25}
            headTilt={held ? 6 : 0}
            outfit={{ cap: islamic }}
            hold={held ? <StoryProp prop={held} x={0} y={-262} size={290} anchor="center" frame={localFrame} fps={fps} tokens={tokens} at={4} enter="fade" /> : undefined}
          />
          {extras.slice(0, 2).map((ex, i) => {
            const ex_x = i === 0 ? manX : heroX + (flip ? -150 : 150);
            const ex_y = (i === 0 ? 770 : 690) + Math.sin((localFrame + i * 40) / 22) * 10;
            return (
              <StoryProp key={ex.id} prop={ex} x={Math.max(150, Math.min(930, ex_x))} y={ex_y} size={300} anchor="center" frame={localFrame} fps={fps} tokens={tokens} at={beats[i]} enter="pop" />
            );
          })}
        </Layer>
      </Camera>
      <ParticleField count={18} seed={`pp-dust-${sceneIndex}`} color="#FFE6B8" drift={14} size={3} opacity={0.4} bokehRatio={0.25} />
      <PaperGrade />
    </AbsoluteFill>
  );
};

// ============================================================================
// REGISTRY — BATCH_U (look-49)
// ============================================================================

export const BATCH_U: StyleDirectorDef[] = [
  {
    styleId: 'look-49',
    caption: 'none',
    shots: {
      'parable-city-rain': Look49CityRain,
      'parable-burden-stack': Look49BurdenStack,
      'parable-storm-sea': Look49StormSea,
      'parable-golden-sky': Look49GoldenSky,
      'parable-sprout-earth': Look49SproutEarth,
      'parable-dawn-pier': Look49DawnPier,
      'parable-prop-stage': Look49PropStage,
    },
    repeatable: ['parable-prop-stage'],
    shotLabels: {
      'parable-city-rain':
        'เมืองตึกระฟ้าวินเทจเอียงบีบเข้ากลางสายฝน รถสีแดงวิ่งผ่าน ตัวละครยืนตัวเล็กบนทางเท้า (อุปมาความกดดัน/ติดอยู่)',
      'parable-burden-stack':
        'ภาพใกล้แบบ rack-focus ฉากหลังเบลอ ตัวละครรับกล่องภาระที่หล่นซ้อนลงในมือทีละใบตามจังหวะคำพูด',
      'parable-storm-sea':
        'เรือลำเล็กโคลงบนคลื่นพายุหลายชั้นท่ามกลางฝนเฉียงและแสงฟ้าแลบ (อุปมาความไม่แน่นอน/มรสุมชีวิต)',
      'parable-golden-sky':
        'ท้องฟ้าสีทองเหนือทะเลสงบพร้อมแสงตะวันลอยขึ้น แสดงโองการอาหรับหรือคำคม/ตัวเลขสำคัญพร้อมป้ายแหล่งอ้างอิง',
      'parable-sprout-earth':
        'ภาพตัดขวางใต้ดินและพื้นถนนคอนกรีต เมล็ดงอกรากดันรอยร้าวแตกออกจนผลิใบและบานดอกไม้ท่ามกลางฝน (สิ่งดีซ่อนอยู่)',
      'parable-dawn-pier':
        'ท่าเรือไม้ยามรุ่งอรุณ ตึกเปิดไฟอุ่น ทะเลสงบ เรือจอดปลอดภัย ตัวละครเงยหน้าเอื้อมมือรับแสงตะวัน (บทสรุป/ความหวัง)',
      'parable-prop-stage':
        'ตัวละครยืนคู่กับวัตถุที่ AI วาดใหม่ตามเนื้อหาซีน (เช่น จอ OLED, ชิป, กษัตริย์ไวกิ้ง) บนฉากกระดาษวินเทจ ของประกอบเด้งขึ้นตามจังหวะคำพูด',
    },
    infer: (scene) => {
      if (scene.arabic || scene.source) return 'parable-golden-sky';
      if (hasStoryProps(scene)) return 'parable-prop-stage';
      if (scene.stat) return 'parable-golden-sky';
      if (Array.isArray(scene.bullets) && scene.bullets.length >= 2) return 'parable-burden-stack';
      if (Array.isArray(scene.steps) && scene.steps.length >= 2) return 'parable-sprout-earth';
      if (scene.compare) return 'parable-storm-sea';
      if (scene.quote?.text) return 'parable-dawn-pier';
      return null;
    },
  },
];
