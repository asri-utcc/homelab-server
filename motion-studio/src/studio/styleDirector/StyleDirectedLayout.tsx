import React, { useMemo } from 'react';
import { Easing, interpolate, spring, useVideoConfig } from 'remotion';
import { PropShadow, StoryProp } from '../../components/storyprops';
import type { FamilySceneRendererProps } from '../families';
import { hexToRgba, type StudioScene } from '../types';
import { STAGE_H, STAGE_W } from './kit';
import { planStyleShots } from './plan';
import { PURE_WORLD_STYLE_IDS, getStyleDirector } from './registry';
import { SceneArtLayer, pickArtLayout } from './SceneArtLayer';
import { DynamicMotionStage } from './DynamicMotionStage';

export interface StyleDirectedLayoutProps extends FamilySceneRendererProps {
  allScenes?: StudioScene[];
}

const ODD_VARIANT_ORIGINS = ['32% 38%', '68% 42%', '36% 62%', '64% 36%'] as const;

/** Styles whose rendered stage surface is light (paper/white) even when preset tokens.bg is dark */
const LIGHT_SURFACE_STYLE_IDS = new Set([
  'look-2',
  'look-5',
  'look-10',
  'look-11',
  'look-24',
  'look-29',
  'look-30',
  'look-31',
  'look-34',
  'look-35',
  'look-39',
  'look-42',
  'look-44',
  'look-45',
  'look-46',
]);

export const StyleDirectedLayout: React.FC<StyleDirectedLayoutProps> = ({
  scene,
  sceneIndex,
  tokens,
  localFrame,
  durationFrames,
  styleId,
  allScenes,
}) => {
  const { fps } = useVideoConfig();
  const def = getStyleDirector(styleId);
  const scenes = allScenes && allScenes.length > sceneIndex ? allScenes : [scene];

  const shotPlan = useMemo(() => (def ? planStyleShots(def, scenes) : []), [def, scenes]);

  if (!def) return null;

  const shotKeys = Object.keys(def.shots);
  const fallbackShot = shotKeys[0] || '';
  const planned = shotPlan[Math.min(sceneIndex, Math.max(0, shotPlan.length - 1))];
  const plannedShot = planned?.shot || fallbackShot;
  const hasPlannedShot = Boolean(def.shots[plannedShot]);
  const activeShot = hasPlannedShot ? plannedShot : fallbackShot;
  const variant = hasPlannedShot ? (planned?.variant ?? 0) : 0;
  const ShotComponent = def.shots[activeShot];

  if (!ShotComponent) return null;

  const normStyleId = (styleId || def.styleId || '').trim().toLowerCase();
  const isPureWorld = PURE_WORLD_STYLE_IDS.has(normStyleId);
  const p = Math.min(1, Math.max(0, localFrame / Math.max(1, durationFrames)));
  const easedP = Easing.inOut(Easing.cubic)(p);
  const moveKind = (sceneIndex + variant) % 4;
  const punchIn = spring({
    frame: localFrame,
    fps,
    config: { damping: 18, stiffness: 170, mass: 0.7 },
  });
  const enterScale = interpolate(punchIn, [0, 1], [0.975, 1]);

  let stageTransform: string | undefined;
  let transformOrigin = '50% 50%';
  if (!isPureWorld) {
    let sc = 1;
    let tx = 0;
    let ty = 0;
    if (moveKind === 0) {
      sc = 1.0 + easedP * 0.075;
    } else if (moveKind === 1) {
      sc = 1.075 - easedP * 0.075;
      transformOrigin = ODD_VARIANT_ORIGINS[Math.floor((sceneIndex + variant) / 2) % ODD_VARIANT_ORIGINS.length];
    } else if (moveKind === 2) {
      sc = 1.02 + easedP * 0.055;
      tx = -16 + easedP * 32;
      ty = 10 - easedP * 20;
    } else {
      sc = 1.075 - easedP * 0.055;
      tx = 16 - easedP * 32;
      ty = -8 + easedP * 16;
    }
    stageTransform = `translate3d(${tx.toFixed(1)}px, ${ty.toFixed(1)}px, 0) scale(${(sc * enterScale).toFixed(4)})`;
  }

  const hasVector = !isPureWorld && Boolean(
    scene.vector &&
      Array.isArray(scene.vector.elements) &&
      scene.vector.elements.length > 0,
  );

  const heroProp =
    !isPureWorld && !hasVector && Array.isArray(scene.storyProps)
      ? scene.storyProps.find(
          (p) => p && p.role === 'hero' && Array.isArray(p.elements) && p.elements.length > 0,
        )
      : undefined;

  // Topic-specific AI-drawn StoryProp always wins over generic stock Blender scene_art icons.
  const art = isPureWorld || heroProp ? undefined : scene.art;
  const isDataShot = activeShot.startsWith('data-');
  const artLayout = art?.src
    ? pickArtLayout(sceneIndex, variant, isDataShot, hasVector)
    : null;
  const isFramed = Boolean(artLayout && artLayout.shotScale < 1);

  const artNode =
    art?.src && artLayout ? (
      <SceneArtLayer
        art={art}
        layout={artLayout}
        sceneIndex={sceneIndex}
        variant={variant}
        isDataShot={isDataShot}
        isVectorStage={hasVector}
        localFrame={localFrame}
        durationFrames={durationFrames}
        fps={fps}
      />
    ) : null;

  const stageContent = (
    <div
      style={{
        position: 'absolute',
        inset: 0,
        transform: stageTransform,
        transformOrigin,
      }}
    >
      {hasVector ? (
        <DynamicMotionStage
          scene={scene}
          sceneIndex={sceneIndex}
          localFrame={localFrame}
          durationFrames={durationFrames}
          fps={fps}
          tokens={tokens}
          styleId={styleId || def.styleId}
        />
      ) : (
        <ShotComponent
          scene={scene}
          sceneIndex={sceneIndex}
          localFrame={localFrame}
          durationFrames={durationFrames}
          fps={fps}
          tokens={tokens}
          styleId={styleId || def.styleId}
          shot={activeShot}
          variant={variant}
        />
      )}
    </div>
  );

  const storyPropOverlay = heroProp
    ? (() => {
        const cardSize = Math.round(STAGE_W * 0.31);
        const cardPadding = 16;
        const svgSize = cardSize - cardPadding * 2;
        const placeRight = Math.abs(sceneIndex) % 2 === 0;
        const useLightCard = tokens.isLight || LIGHT_SURFACE_STYLE_IDS.has(normStyleId);
        const enterSpring = spring({
          frame: localFrame,
          fps,
          config: { damping: 14, stiffness: 150, mass: 0.8 },
        });
        const propScale = interpolate(enterSpring, [0, 1], [0.65, 1]);
        const propOpacity = interpolate(localFrame, [0, 10], [0, 1], {
          extrapolateLeft: 'clamp',
          extrapolateRight: 'clamp',
        });
        const floatY = Math.sin((localFrame / Math.max(1, fps)) * 2.1) * 5;
        const cardBg = useLightCard ? 'rgba(255, 255, 255, 0.90)' : 'rgba(11, 16, 30, 0.78)';
        const cardBorder = useLightCard
          ? '1.5px solid rgba(15, 23, 42, 0.16)'
          : '1.5px solid rgba(255, 255, 255, 0.22)';
        const cardShadow = useLightCard
          ? '0 16px 40px rgba(15, 23, 42, 0.18), inset 0 1px 0 rgba(255, 255, 255, 0.85)'
          : '0 18px 44px rgba(0, 0, 0, 0.5), inset 0 1px 0 rgba(255, 255, 255, 0.14)';
        const shadowColor = useLightCard ? 'rgba(15, 23, 42, 0.18)' : 'rgba(0, 0, 0, 0.42)';
        return (
          <div
            style={{
              position: 'absolute',
              bottom: 396,
              ...(placeRight ? { right: 32 } : { left: 32 }),
              width: cardSize,
              height: cardSize,
              padding: cardPadding,
              boxSizing: 'border-box',
              borderRadius: 30,
              background: cardBg,
              border: cardBorder,
              boxShadow: cardShadow,
              backdropFilter: 'blur(12px)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              zIndex: 10,
              pointerEvents: 'none',
              opacity: propOpacity,
              transform: `translate3d(0, ${floatY.toFixed(2)}px, 0) scale(${propScale.toFixed(4)})`,
              transformOrigin: placeRight ? '85% 85%' : '15% 85%',
              willChange: 'transform, opacity',
            }}
          >
            <svg
              width={svgSize}
              height={svgSize}
              viewBox={`0 0 ${svgSize} ${svgSize}`}
              style={{ overflow: 'visible', display: 'block' }}
            >
              <PropShadow
                x={svgSize / 2}
                y={svgSize * 0.94}
                w={svgSize * 0.72}
                color={shadowColor}
                opacity={0.7}
              />
              <StoryProp
                prop={heroProp}
                x={svgSize / 2}
                y={svgSize * 0.94}
                size={svgSize}
                anchor="ground"
                frame={localFrame}
                fps={fps}
                tokens={tokens}
                enter="none"
              />
            </svg>
          </div>
        );
      })()
    : null;

  if (!isFramed || !artLayout) {
    return (
      <div style={{ position: 'absolute', inset: 0, width: STAGE_W, height: STAGE_H, overflow: 'hidden' }}>
        {stageContent}
        {artNode}
        {storyPropOverlay}
      </div>
    );
  }

  const { palette, isLight, bgTreatment } = tokens;
  const backdropBase =
    bgTreatment === 'flat'
      ? palette.bg
      : `linear-gradient(165deg, ${palette.bg} 0%, ${palette.bg2} 100%)`;
  const accentWash = [
    `radial-gradient(ellipse 72% 48% at 78% 82%, ${hexToRgba(palette.accent, isLight ? 0.16 : 0.24)} 0%, transparent 72%)`,
    `radial-gradient(ellipse 64% 44% at 18% 72%, ${hexToRgba(palette.accent2, isLight ? 0.14 : 0.2)} 0%, transparent 72%)`,
  ].join(', ');

  const cardShadow = isLight
    ? `0 26px 68px rgba(15, 23, 42, 0.16), 0 0 0 2px ${hexToRgba(palette.border, 0.55)}`
    : `0 30px 80px rgba(0, 0, 0, 0.52), 0 0 0 2px ${hexToRgba(palette.accent, 0.22)}`;

  return (
    <div style={{ position: 'absolute', inset: 0, width: STAGE_W, height: STAGE_H, overflow: 'hidden' }}>
      {/* Style-matched backdrop so space opened by the scaled shot card is never black */}
      <div
        style={{
          position: 'absolute',
          inset: 0,
          background: backdropBase,
        }}
      >
        {bgTreatment !== 'flat' && (
          <div
            style={{
              position: 'absolute',
              inset: 0,
              background: accentWash,
              pointerEvents: 'none',
            }}
          />
        )}
      </div>

      {/* Scaled shot card wrapper (Ken-burns scale multiplies cleanly inside) */}
      <div
        style={{
          position: 'absolute',
          inset: 0,
          transform: `translate3d(${artLayout.shotTranslate.x}px, ${artLayout.shotTranslate.y}px, 0) scale(${artLayout.shotScale.toFixed(4)})`,
          transformOrigin: artLayout.shotOrigin,
          borderRadius: 36,
          overflow: 'hidden',
          boxShadow: cardShadow,
          zIndex: 1,
        }}
      >
        {stageContent}
      </div>

      {artNode}
      {storyPropOverlay}
    </div>
  );
};
