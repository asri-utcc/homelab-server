import React from 'react';
import { Easing, interpolate } from 'remotion';
import { renderVectorElements } from '../../studio/styleDirector/DynamicMotionStage';
import type { ResolvedStyleTokens, StudioScene, StudioStoryProp } from '../../studio/types';

/**
 * Story Props — AI-drawn topic objects (scripts/scene_props.py) for look-47/48/49.
 * Each prop is a list of vector elements in a 0..400 box; "hero" props stand on y=380, "held"/"extra"
 * are centred on (200,200). The style shots decide where to place them; this module only draws.
 */
export const PROP_BOX = 400;

export interface SceneProps {
  hero?: StudioStoryProp;
  held?: StudioStoryProp;
  extras: StudioStoryProp[];
}

export function scenePropsOf(scene: StudioScene): SceneProps {
  const list = Array.isArray(scene.storyProps) ? scene.storyProps.filter((p) => p && Array.isArray(p.elements) && p.elements.length) : [];
  const hero = list.find((p) => p.role === 'hero') || list[0];
  const held = list.find((p) => p.role === 'held' && p !== hero);
  const extras = list.filter((p) => p !== hero && p !== held);
  return { hero, held, extras };
}

export function hasStoryProps(scene: StudioScene): boolean {
  return Boolean(scenePropsOf(scene).hero);
}

/** Local frames where each of `n` beats lands: cue starts if present, else evenly through the scene. */
export function beatFrames(scene: StudioScene, n: number, durationFrames: number, from = 0.22, to = 0.7): number[] {
  const base = scene.startFrame || 0;
  const cues = Array.isArray(scene.cues) ? scene.cues : [];
  if (cues.length > 1 && n > 0) {
    const starts = cues.map((c) => Math.max(0, c.startFrame - base)).filter((f) => f > 6 && f < durationFrames - 20);
    if (starts.length >= n) {
      const step = starts.length / n;
      return Array.from({ length: n }, (_, i) => starts[Math.min(starts.length - 1, Math.floor(i * step + step / 2))]);
    }
  }
  return Array.from({ length: n }, (_, i) => Math.round(durationFrames * (from + ((to - from) * i) / Math.max(1, n - 1 || 1))));
}

const easeOutBack = (t: number) => {
  const c1 = 1.5;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
};

export interface StoryPropProps {
  prop: StudioStoryProp;
  /** anchor point in the parent svg: bottom-centre for 'ground', centre for 'center' */
  x: number;
  y: number;
  /** rendered width/height of the 400 box */
  size: number;
  anchor?: 'ground' | 'center';
  frame: number;
  fps: number;
  tokens: ResolvedStyleTokens;
  /** local frame at which the prop enters (pop); element anims start from here */
  at?: number;
  enter?: 'pop' | 'rise' | 'fade' | 'none';
  flip?: boolean;
  rotate?: number;
  opacity?: number;
}

/** Draws one prop as an <svg> <g>; place inside an existing svg with the stage's coordinate space. */
export const StoryProp: React.FC<StoryPropProps> = ({
  prop,
  x,
  y,
  size,
  anchor = 'ground',
  frame,
  fps,
  tokens,
  at = 0,
  enter = 'pop',
  flip = false,
  rotate = 0,
  opacity = 1,
}) => {
  const lf = frame - at;
  if (lf < 0 && enter !== 'none') return null;
  const p = enter === 'none' ? 1 : Math.max(0, Math.min(1, lf / 16));
  const s0 = size / PROP_BOX;
  let scale = 1;
  let dy = 0;
  let op = opacity;
  if (enter === 'pop') {
    scale = p <= 0 ? 0.001 : Math.max(0.001, easeOutBack(p));
    op *= Math.min(1, p * 2.5);
  } else if (enter === 'rise') {
    dy = interpolate(p, [0, 1], [60, 0], { easing: Easing.out(Easing.cubic) });
    op *= p;
  } else if (enter === 'fade') {
    op *= p;
  }
  const pivotY = anchor === 'ground' ? 380 : 200;
  const tx = x - 200 * s0;
  const ty = y - pivotY * s0 + dy;
  return (
    <g opacity={op} transform={`translate(${tx.toFixed(2)} ${ty.toFixed(2)}) scale(${s0.toFixed(4)})`}>
      <g
        transform={`translate(200 ${pivotY}) rotate(${rotate}) scale(${(flip ? -scale : scale).toFixed(4)} ${scale.toFixed(4)}) translate(-200 ${-pivotY})`}
      >
        {renderVectorElements(prop.elements, `sp-${prop.id}`, Math.max(0, lf), fps, tokens)}
      </g>
    </g>
  );
};

/** Soft contact shadow for ground props (draw before the prop). */
export const PropShadow: React.FC<{ x: number; y: number; w: number; color?: string; opacity?: number }> = ({
  x,
  y,
  w,
  color = 'rgba(40,26,14,0.28)',
  opacity = 1,
}) => <ellipse cx={x} cy={y + 4} rx={w * 0.42} ry={w * 0.06} fill={color} opacity={opacity} />;
