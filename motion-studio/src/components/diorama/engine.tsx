/**
 * Diorama Engine — look-47 "Diorama Explainer" (ไดโอรามาเล่าเรื่อง)
 *
 * A tiny deterministic 3D → SVG renderer for miniature isometric dioramas on parchment:
 *   - true 3D orthographic projection with animatable yaw / pitch / zoom / target (camera keyframes)
 *   - convex solids (box, prism from footprint, cylinder, arc-wall segments) with lambert shading,
 *     ink outlines, back-face culling and painter's sort
 *   - face textures: brick courses, kiswa cloth (black + gold band + door), tiles, planks, stone
 *   - build animations: grow from ground (brick-course quantized), drop-in from sky, ghost (x-ray)
 *   - ground decals (tile grid, concentric rings, footprint outlines), floating debris cubes,
 *     faceless capsule "pawns" that can walk around a circle (e.g. tawaf)
 *   - screen-space overlays anchored to 3D points: pill tags, dimension lines, ✕ / ✓ marks, arrows
 *
 * 100% deterministic (no Math.random / Date). Coordinates: x → right, y → away from viewer, z → up.
 * Units are arbitrary "world units" (1 unit ≈ 1 cm of the miniature); the camera zoom maps units → px.
 */
import React from 'react';
import { random } from 'remotion';
import { THAI_FONT_FAMILY } from '../ThaiFontLoader';

// ============================================================================
// PALETTE
// ============================================================================

export const DIO = {
  paper: '#EFE6D3',
  paperDeep: '#E3D6BC',
  paperShade: '#D6C6A6',
  ink: '#3A3026',
  inkSoft: 'rgba(58, 48, 38, 0.55)',
  inkFaint: 'rgba(58, 48, 38, 0.18)',
  sand: '#CDB896',
  stone: '#BFAE92',
  brick: '#B59F80',
  mortar: 'rgba(70, 56, 40, 0.38)',
  marble: '#F4EFE6',
  kiswa: '#2B2622',
  gold: '#D6A63C',
  goldDeep: '#A87C24',
  highlight: '#F2B630',
  red: '#C0392B',
  green: '#3E8E5A',
  white: '#FFFDF7',
  pawnDark: '#4A4038',
  pawnLight: '#F7F3EA',
} as const;

// ============================================================================
// MATH
// ============================================================================

export type V3 = [number, number, number];
export type V2 = [number, number];

export interface DioCamera {
  /** rotation around the vertical axis, degrees (0 = front view, 45 = classic isometric) */
  yaw: number;
  /** elevation, degrees (90 = top-down, ~35 = classic 3/4 view) */
  pitch: number;
  /** px per world unit */
  zoom: number;
  /** world point that lands on (cx, cy) */
  target: V3;
  cx: number;
  cy: number;
}

export interface CamKey {
  /** frame where this key is fully reached */
  at: number;
  yaw?: number;
  pitch?: number;
  zoom?: number;
  target?: V3;
}

const DEG = Math.PI / 180;

export function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

export function easeInOutCubic(t: number): number {
  const x = clamp01(t);
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
}

export function easeOutCubic(t: number): number {
  return 1 - Math.pow(1 - clamp01(t), 3);
}

export function easeOutBack(t: number, s = 1.5): number {
  const x = clamp01(t) - 1;
  return x * x * ((s + 1) * x + s) + 1;
}

export function prog(frame: number, start: number, dur: number): number {
  if (dur <= 0) return frame >= start ? 1 : 0;
  return clamp01((frame - start) / dur);
}

/**
 * Interpolate camera keyframes with cubic in-out easing between keys.
 * Missing fields carry over from the previous key. Zoom is interpolated geometrically
 * (perceptually even push-in, matches remotion-official-rules "perceptual scale").
 */
export function cameraAt(frame: number, keys: CamKey[], base: DioCamera): DioCamera {
  if (keys.length === 0) return base;
  const filled: Array<Required<CamKey>> = [];
  let prev: Required<CamKey> = {
    at: 0,
    yaw: base.yaw,
    pitch: base.pitch,
    zoom: base.zoom,
    target: base.target,
  };
  for (const k of [...keys].sort((a, b) => a.at - b.at)) {
    const f: Required<CamKey> = {
      at: k.at,
      yaw: k.yaw ?? prev.yaw,
      pitch: k.pitch ?? prev.pitch,
      zoom: k.zoom ?? prev.zoom,
      target: k.target ?? prev.target,
    };
    filled.push(f);
    prev = f;
  }
  if (frame <= filled[0].at) return { ...base, ...pick(filled[0]) };
  for (let i = 0; i < filled.length - 1; i++) {
    const a = filled[i];
    const b = filled[i + 1];
    if (frame <= b.at) {
      const t = easeInOutCubic((frame - a.at) / Math.max(1, b.at - a.at));
      return {
        ...base,
        yaw: a.yaw + (b.yaw - a.yaw) * t,
        pitch: a.pitch + (b.pitch - a.pitch) * t,
        zoom: a.zoom * Math.pow(b.zoom / a.zoom, t),
        target: [
          a.target[0] + (b.target[0] - a.target[0]) * t,
          a.target[1] + (b.target[1] - a.target[1]) * t,
          a.target[2] + (b.target[2] - a.target[2]) * t,
        ],
      };
    }
  }
  return { ...base, ...pick(filled[filled.length - 1]) };
}

function pick(k: Required<CamKey>) {
  return { yaw: k.yaw, pitch: k.pitch, zoom: k.zoom, target: k.target };
}

export interface Projector {
  cam: DioCamera;
  /** world → screen px */
  p: (v: V3) => V2;
  /** larger = farther from camera */
  depth: (v: V3) => number;
  /** true if a world-space normal faces the camera */
  facing: (n: V3) => boolean;
  /** light intensity 0..1 for a world-space normal */
  light: (n: V3) => number;
}

export function makeProjector(cam: DioCamera): Projector {
  const cy = Math.cos(cam.yaw * DEG);
  const sy = Math.sin(cam.yaw * DEG);
  const cp = Math.cos(cam.pitch * DEG);
  const sp = Math.sin(cam.pitch * DEG);
  const [tx, ty, tz] = cam.target;
  const rot = (x: number, y: number): V2 => [x * cy - y * sy, x * sy + y * cy];
  // Key light from upper-left-front in world space (fixed to the world so shading turns with the camera).
  const L: V3 = normalize([-0.55, -0.35, 0.78]);
  return {
    cam,
    p: ([x, y, z]) => {
      const [rx, ry] = rot(x - tx, y - ty);
      const up = (z - tz) * cp + ry * sp;
      return [cam.cx + rx * cam.zoom, cam.cy - up * cam.zoom];
    },
    depth: ([x, y, z]) => {
      const [, ry] = rot(x - tx, y - ty);
      return ry * cp - (z - tz) * sp;
    },
    facing: ([nx, ny, nz]) => {
      const [, ry] = rot(nx, ny);
      // camera sits toward -y' and +z
      return -ry * cp + nz * sp > 1e-4;
    },
    light: (n) => {
      const d = n[0] * L[0] + n[1] * L[1] + n[2] * L[2];
      return clamp01(0.5 + 0.5 * d);
    },
  };
}

function normalize(v: V3): V3 {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
}

function cross(a: V3, b: V3): V3 {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}

function sub(a: V3, b: V3): V3 {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}

function lerp3(a: V3, b: V3, t: number): V3 {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

// ============================================================================
// COLOR
// ============================================================================

function hexToRgb(hex: string): [number, number, number] {
  const h = hex.replace('#', '');
  const full = h.length === 3 ? h.split('').map((c) => c + c).join('') : h.slice(0, 6);
  const n = parseInt(full, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** Multiply a hex color by k (k<1 darker, k>1 lighter toward white) */
export function shade(hex: string, k: number): string {
  const [r, g, b] = hexToRgb(hex);
  const f = (c: number) =>
    Math.round(k <= 1 ? c * k : c + (255 - c) * Math.min(1, k - 1));
  return `rgb(${f(r)}, ${f(g)}, ${f(b)})`;
}

export function rgba(hex: string, a: number): string {
  const [r, g, b] = hexToRgb(hex);
  return `rgba(${r}, ${g}, ${b}, ${a})`;
}

// ============================================================================
// SOLIDS
// ============================================================================

export type SideTexture = 'plain' | 'brick' | 'kiswa' | 'stone' | 'planks' | 'marble';
export type TopTexture = 'plain' | 'tiles' | 'planks' | 'roof' | 'open';

export interface SolidStyle {
  color: string;
  topColor?: string;
  side?: SideTexture;
  top?: TopTexture;
  /** 0..1 — ghost / x-ray look (translucent fill + dashed edges) */
  ghost?: number;
  opacity?: number;
  /** stroke color override */
  stroke?: string;
  /** brick course height in world units (default 14) */
  course?: number;
  /** kiswa: index of the side face (0..n-1) that gets the golden door */
  doorFace?: number;
  /** highlight outline glow (0..1) for "look here" emphasis */
  emphasis?: number;
}

export interface Solid {
  key: string;
  /** convex footprint (CCW seen from above) */
  footprint: V2[];
  z: number;
  h: number;
  style: SolidStyle;
  /** 0..1 grow from ground */
  build?: number;
  /** quantize growth to brick courses */
  courses?: boolean;
  /** extra vertical offset (drop-in) */
  lift?: number;
  /** yaw spin of this solid around its own centroid (deg) */
  spin?: number;
  /** only draw the outline footprint on the ground (planned / demolished) */
  outlineOnly?: boolean;
}

/** Axis-aligned box centered at (x, y) standing on z */
export function box(
  key: string,
  x: number,
  y: number,
  w: number,
  d: number,
  h: number,
  style: SolidStyle,
  extra: Partial<Solid> = {},
): Solid {
  const hw = w / 2;
  const hd = d / 2;
  return {
    key,
    footprint: [
      [x - hw, y - hd],
      [x + hw, y - hd],
      [x + hw, y + hd],
      [x - hw, y + hd],
    ],
    z: 0,
    h,
    style,
    ...extra,
  };
}

/** Regular n-gon prism (cylinder approximation) */
export function cylinder(
  key: string,
  x: number,
  y: number,
  r: number,
  h: number,
  style: SolidStyle,
  segs = 20,
  extra: Partial<Solid> = {},
): Solid {
  const fp: V2[] = [];
  for (let i = 0; i < segs; i++) {
    const a = (i / segs) * Math.PI * 2;
    fp.push([x + Math.cos(a) * r, y + Math.sin(a) * r]);
  }
  return { key, footprint: fp, z: 0, h, style, ...extra };
}

/**
 * Curved wall between angles a0..a1 (degrees, 0 = +x, 90 = +y "behind"), split into convex segments.
 * Returns one Solid per segment so painter's sort stays correct for non-convex arcs.
 */
export function arcWall(
  key: string,
  cx: number,
  cy: number,
  rOuter: number,
  rInner: number,
  a0: number,
  a1: number,
  h: number,
  style: SolidStyle,
  segs = 14,
  extra: Partial<Solid> = {},
): Solid[] {
  const out: Solid[] = [];
  for (let i = 0; i < segs; i++) {
    const t0 = (a0 + ((a1 - a0) * i) / segs) * DEG;
    const t1 = (a0 + ((a1 - a0) * (i + 1)) / segs) * DEG;
    const fp: V2[] = [
      [cx + Math.cos(t0) * rInner, cy + Math.sin(t0) * rInner],
      [cx + Math.cos(t0) * rOuter, cy + Math.sin(t0) * rOuter],
      [cx + Math.cos(t1) * rOuter, cy + Math.sin(t1) * rOuter],
      [cx + Math.cos(t1) * rInner, cy + Math.sin(t1) * rInner],
    ];
    // ensure CCW
    out.push({ key: `${key}-${i}`, footprint: ccw(fp), z: 0, h, style, ...extra });
  }
  return out;
}

function ccw(fp: V2[]): V2[] {
  let area = 0;
  for (let i = 0; i < fp.length; i++) {
    const [x1, y1] = fp[i];
    const [x2, y2] = fp[(i + 1) % fp.length];
    area += x1 * y2 - x2 * y1;
  }
  return area < 0 ? [...fp].reverse() : fp;
}

// ============================================================================
// SPRITES (pawns) & DECALS
// ============================================================================

export interface Pawn {
  key: string;
  pos: V3;
  /** body height in world units (default 26) */
  size?: number;
  color?: string;
  opacity?: number;
}

/** Positions of pawns walking counter-clockwise (seen from above) around a center — e.g. tawaf */
export function ringWalkers(
  count: number,
  cx: number,
  cy: number,
  rMin: number,
  rMax: number,
  frame: number,
  speedDegPerSec: number,
  fps: number,
  seed: string,
): V3[] {
  const out: V3[] = [];
  for (let i = 0; i < count; i++) {
    const r = rMin + (rMax - rMin) * random(`${seed}-r-${i}`);
    const a0 = random(`${seed}-a-${i}`) * 360;
    const sp = speedDegPerSec * (0.75 + 0.5 * random(`${seed}-s-${i}`));
    // CCW from above in our coordinate system (y away) = increasing angle
    const a = (a0 + (frame / fps) * sp) * DEG;
    out.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r, 0]);
  }
  return out;
}

export interface GroundRing {
  cx: number;
  cy: number;
  r: number;
  color?: string;
  width?: number;
  dash?: string;
  opacity?: number;
}

export interface GroundSpec {
  /** tile grid spacing in world units (0 = none) */
  tile?: number;
  /** tile grid extent radius in world units */
  extent?: number;
  tileColor?: string;
  /** fill color for the tiled plaza area (marble floor) */
  plazaColor?: string;
  plazaOpacity?: number;
  rings?: GroundRing[];
}

export interface Debris {
  count: number;
  seed: string;
  /** spread radius around target */
  radius: number;
  zMin?: number;
  zMax?: number;
  size?: number;
  color?: string;
  opacity?: number;
}

// ============================================================================
// OVERLAYS (screen space, anchored to 3D)
// ============================================================================

export type Overlay = (
  | { kind: 'tag'; at: V3; text: string; appear: number; tone?: 'light' | 'gold' | 'red'; size?: number; dy?: number }
  | {
      kind: 'dim';
      from: V3;
      to: V3;
      text?: string;
      appear: number;
      color?: string;
      offset?: number;
    }
  | { kind: 'mark'; at: V3; mark: 'x' | 'check'; appear: number; size?: number }
  | {
      kind: 'arrow';
      cx: number;
      cy: number;
      r: number;
      z?: number;
      a0: number;
      a1: number;
      appear: number;
      color?: string;
    }
  | { kind: 'pin'; at: V3; text: string; appear: number; side?: 'left' | 'right'; dx?: number; dy?: number }
) & {
  /** frame after which the overlay fades out (optional) */
  until?: number;
};

function overlayAlpha(o: Overlay, frame: number, inFrames: number): number {
  const a = clamp01((frame - o.appear) / inFrames);
  if (o.until === undefined) return a;
  return a * (1 - clamp01((frame - o.until) / 10));
}

// ============================================================================
// RENDER
// ============================================================================

interface DrawItem {
  depth: number;
  node: React.ReactNode;
}

function fmt(n: number): string {
  return n.toFixed(1);
}

function polyStr(pts: V2[]): string {
  return pts.map(([x, y]) => `${fmt(x)},${fmt(y)}`).join(' ');
}

function centroid2(fp: V2[]): V2 {
  let x = 0;
  let y = 0;
  for (const p of fp) {
    x += p[0];
    y += p[1];
  }
  return [x / fp.length, y / fp.length];
}

function spinFootprint(fp: V2[], deg: number): V2[] {
  if (!deg) return fp;
  const [cx, cy] = centroid2(fp);
  const c = Math.cos(deg * DEG);
  const s = Math.sin(deg * DEG);
  return fp.map(([x, y]) => [cx + (x - cx) * c - (y - cy) * s, cy + (x - cx) * s + (y - cy) * c]);
}

function renderSolid(P: Projector, sol: Solid, sw: number): DrawItem[] {
  const st = sol.style;
  const build = sol.build ?? 1;
  if (build <= 0.001 && !sol.outlineOnly) return [];
  const course = st.course ?? 14;
  let h = sol.h * build;
  if (sol.courses && build < 1) {
    h = Math.floor((sol.h * build) / course) * course + course * easeOutCubic(((sol.h * build) % course) / course);
  }
  const z0 = sol.z + (sol.lift ?? 0);
  const fp = spinFootprint(sol.footprint, sol.spin ?? 0);
  const n = fp.length;
  const ghost = clamp01(st.ghost ?? 0);
  const baseOpacity = (st.opacity ?? 1) * (1 - ghost * 0.78);
  const stroke = st.stroke ?? DIO.ink;
  const dash = ghost > 0.05 ? `${sw * 5} ${sw * 4}` : undefined;
  const items: DrawItem[] = [];
  const [ccx, ccy] = centroid2(fp);
  const cdepth = P.depth([ccx, ccy, z0 + h / 2]);

  if (sol.outlineOnly) {
    const pts = fp.map(([x, y]) => P.p([x, y, z0]));
    items.push({
      depth: cdepth + 1e5, // ground decal → behind solids
      node: (
        <polygon
          key={`${sol.key}-ol`}
          points={polyStr(pts)}
          fill={rgba(st.color, 0.12 * (st.opacity ?? 1))}
          stroke={stroke}
          strokeOpacity={0.6 * (st.opacity ?? 1)}
          strokeWidth={sw}
          strokeDasharray={`${sw * 5} ${sw * 4}`}
        />
      ),
    });
    return items;
  }
  if (h < 0.05) return items;

  const faces: React.ReactNode[] = [];
  // Ground contact shadow
  const shadowPts = fp.map(([x, y]) => P.p([x + h * 0.18, y - h * 0.1, sol.z]));
  if (!ghost && (sol.lift ?? 0) < 1) {
    items.push({
      depth: cdepth + 5e4,
      node: (
        <polygon
          key={`${sol.key}-sh`}
          points={polyStr(shadowPts)}
          fill={DIO.ink}
          opacity={0.1 * baseOpacity}
        />
      ),
    });
  }

  // Side faces
  for (let i = 0; i < n; i++) {
    const a = fp[i];
    const b = fp[(i + 1) % n];
    const A: V3 = [a[0], a[1], z0];
    const B: V3 = [b[0], b[1], z0];
    const C: V3 = [b[0], b[1], z0 + h];
    const D: V3 = [a[0], a[1], z0 + h];
    const nrm = normalize(cross(sub(B, A), sub(D, A)));
    // footprint is CCW from above → (B-A)×(up) points outward... verify sign
    const outward: V3 = [nrm[0], nrm[1], nrm[2]];
    if (!P.facing(outward)) continue;
    const lit = P.light(outward);
    const k = 0.66 + lit * 0.42;
    const pts = [A, B, C, D].map(P.p);
    const fill = shade(st.color, k);
    faces.push(
      <polygon
        key={`${sol.key}-s${i}`}
        points={polyStr(pts)}
        fill={fill}
        stroke={stroke}
        strokeWidth={sw}
        strokeLinejoin="round"
        strokeDasharray={dash}
      />,
    );
    faces.push(...sideTexture(P, sol, i, A, B, h, z0, sw, st, k));
  }

  // Top face
  const top = fp.map(([x, y]) => [x, y, z0 + h] as V3);
  if (P.facing([0, 0, 1]) && st.top !== 'open') {
    const topColor = st.topColor ?? st.color;
    const topK = sol.build !== undefined && build < 1 ? 0.92 : 1.06;
    faces.push(
      <polygon
        key={`${sol.key}-top`}
        points={polyStr(top.map(P.p))}
        fill={shade(topColor, topK)}
        stroke={stroke}
        strokeWidth={sw}
        strokeLinejoin="round"
        strokeDasharray={dash}
      />,
    );
    faces.push(...topTexture(P, sol, fp, z0 + h, sw, st));
  } else if (st.top === 'open') {
    // open box: show inner back walls as darker
    faces.push(
      <polygon
        key={`${sol.key}-topopen`}
        points={polyStr(top.map(P.p))}
        fill={shade(st.color, 0.42)}
        stroke={stroke}
        strokeWidth={sw}
      />,
    );
  }

  if ((st.emphasis ?? 0) > 0.01) {
    const hull = fp.flatMap(([x, y]) => [P.p([x, y, z0]), P.p([x, y, z0 + h])]);
    const xs = hull.map((p) => p[0]);
    const ys = hull.map((p) => p[1]);
    faces.unshift(
      <rect
        key={`${sol.key}-emph`}
        x={Math.min(...xs) - 18}
        y={Math.min(...ys) - 18}
        width={Math.max(...xs) - Math.min(...xs) + 36}
        height={Math.max(...ys) - Math.min(...ys) + 36}
        rx={22}
        fill="none"
        stroke={DIO.highlight}
        strokeWidth={6}
        strokeDasharray="18 12"
        opacity={st.emphasis}
      />,
    );
  }

  items.push({
    depth: cdepth,
    node: (
      <g key={sol.key} opacity={baseOpacity}>
        {faces}
      </g>
    ),
  });
  return items;
}

function sideTexture(
  P: Projector,
  sol: Solid,
  faceIdx: number,
  A: V3,
  B: V3,
  h: number,
  z0: number,
  sw: number,
  st: SolidStyle,
  k: number,
): React.ReactNode[] {
  const tex = st.side ?? 'plain';
  const out: React.ReactNode[] = [];
  const len = Math.hypot(B[0] - A[0], B[1] - A[1]);
  const at = (u: number, v: number): V2 => P.p([A[0] + (B[0] - A[0]) * u, A[1] + (B[1] - A[1]) * u, z0 + v]);
  if (tex === 'brick' || tex === 'stone') {
    const course = st.course ?? 14;
    const brickLen = tex === 'brick' ? course * 2.2 : course * 3.2;
    const rows = Math.floor(h / course);
    let d = '';
    for (let r = 1; r <= rows; r++) {
      const v = r * course;
      if (v >= h - 0.5) break;
      const p0 = at(0, v);
      const p1 = at(1, v);
      d += `M${fmt(p0[0])},${fmt(p0[1])}L${fmt(p1[0])},${fmt(p1[1])}`;
    }
    for (let r = 0; r < Math.ceil(h / course); r++) {
      const v0 = r * course;
      const v1 = Math.min(h, v0 + course);
      const off = (r % 2) * 0.5 * brickLen;
      for (let s = off; s < len - 1; s += brickLen) {
        if (s < 1) continue;
        const u = s / len;
        const p0 = at(u, v0);
        const p1 = at(u, v1);
        d += `M${fmt(p0[0])},${fmt(p0[1])}L${fmt(p1[0])},${fmt(p1[1])}`;
      }
    }
    if (d) {
      out.push(
        <path key={`${sol.key}-bt${faceIdx}`} d={d} stroke={DIO.mortar} strokeWidth={Math.max(0.6, sw * 0.55)} fill="none" />,
      );
    }
  } else if (tex === 'planks') {
    const step = 16;
    let d = '';
    for (let s = step; s < len - 1; s += step) {
      const p0 = at(s / len, 0);
      const p1 = at(s / len, h);
      d += `M${fmt(p0[0])},${fmt(p0[1])}L${fmt(p1[0])},${fmt(p1[1])}`;
    }
    out.push(<path key={`${sol.key}-pl${faceIdx}`} d={d} stroke={DIO.mortar} strokeWidth={sw * 0.6} fill="none" />);
  } else if (tex === 'kiswa') {
    // golden band at ~62..69% of the full (unbuilt) height
    const full = sol.h;
    const b0 = full * 0.62;
    const b1 = full * 0.69;
    if (h > b0) {
      const v1 = Math.min(h, b1);
      const band = [at(0, b0), at(1, b0), at(1, v1), at(0, v1)];
      out.push(
        <polygon
          key={`${sol.key}-band${faceIdx}`}
          points={polyStr(band)}
          fill={shade(DIO.gold, 0.7 + k * 0.32)}
          stroke={DIO.goldDeep}
          strokeWidth={sw * 0.5}
        />,
      );
      // calligraphy hint: tiny repeating strokes inside the band
      let d = '';
      for (let u = 0.04; u < 0.96; u += 0.045) {
        const p0 = at(u, b0 + (b1 - b0) * 0.3);
        const p1 = at(u + 0.02, b0 + (b1 - b0) * 0.72);
        d += `M${fmt(p0[0])},${fmt(p0[1])}L${fmt(p1[0])},${fmt(p1[1])}`;
      }
      out.push(<path key={`${sol.key}-cal${faceIdx}`} d={d} stroke={DIO.goldDeep} strokeWidth={sw * 0.5} fill="none" />);
    }
    if (st.doorFace === faceIdx && h > full * 0.45) {
      const door = [at(0.7, full * 0.16), at(0.86, full * 0.16), at(0.86, Math.min(h, full * 0.5)), at(0.7, Math.min(h, full * 0.5))];
      out.push(
        <polygon
          key={`${sol.key}-door`}
          points={polyStr(door)}
          fill={shade(DIO.gold, 0.85 + k * 0.2)}
          stroke={DIO.goldDeep}
          strokeWidth={sw * 0.7}
        />,
      );
    }
  } else if (tex === 'marble') {
    const p0 = at(0, h * 0.5);
    const p1 = at(1, h * 0.5);
    out.push(
      <line key={`${sol.key}-mb${faceIdx}`} x1={p0[0]} y1={p0[1]} x2={p1[0]} y2={p1[1]} stroke={DIO.inkFaint} strokeWidth={sw * 0.6} />,
    );
  }
  return out;
}

function topTexture(P: Projector, sol: Solid, fp: V2[], z: number, sw: number, st: SolidStyle): React.ReactNode[] {
  const tex = st.top ?? 'plain';
  if (tex !== 'tiles' && tex !== 'planks' && tex !== 'roof') return [];
  const xs = fp.map((p) => p[0]);
  const ys = fp.map((p) => p[1]);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);
  const step = tex === 'tiles' ? 18 : tex === 'planks' ? 10 : 22;
  let d = '';
  for (let x = minX + step; x < maxX - 0.5; x += step) {
    const a = P.p([x, minY, z]);
    const b = P.p([x, maxY, z]);
    d += `M${fmt(a[0])},${fmt(a[1])}L${fmt(b[0])},${fmt(b[1])}`;
  }
  if (tex === 'tiles') {
    for (let y = minY + step; y < maxY - 0.5; y += step) {
      const a = P.p([minX, y, z]);
      const b = P.p([maxX, y, z]);
      d += `M${fmt(a[0])},${fmt(a[1])}L${fmt(b[0])},${fmt(b[1])}`;
    }
  }
  // only exact for rectangular footprints — good enough for tops that are boxes
  return [
    <path key={`${sol.key}-tt`} d={d} stroke={tex === 'planks' ? DIO.goldDeep : DIO.mortar} strokeWidth={sw * 0.6} fill="none" />,
  ];
}

function renderPawn(P: Projector, pw: Pawn): DrawItem {
  const size = pw.size ?? 26;
  const base = P.p(pw.pos);
  const topP = P.p([pw.pos[0], pw.pos[1], pw.pos[2] + size]);
  const hPx = Math.max(4, base[1] - topP[1]);
  const wPx = Math.max(3, size * 0.42 * P.cam.zoom);
  const color = pw.color ?? DIO.pawnDark;
  const headR = wPx * 0.48;
  return {
    depth: P.depth([pw.pos[0], pw.pos[1], pw.pos[2] + size / 2]),
    node: (
      <g key={pw.key} opacity={pw.opacity ?? 1}>
        <ellipse cx={base[0] + wPx * 0.25} cy={base[1]} rx={wPx * 0.75} ry={wPx * 0.28} fill={DIO.ink} opacity={0.14} />
        <rect
          x={base[0] - wPx / 2}
          y={base[1] - hPx * 0.78}
          width={wPx}
          height={hPx * 0.78}
          rx={wPx / 2}
          fill={color}
          stroke={DIO.ink}
          strokeWidth={Math.max(0.6, wPx * 0.08)}
        />
        <circle
          cx={base[0]}
          cy={base[1] - hPx * 0.78 - headR * 0.75}
          r={headR}
          fill={color}
          stroke={DIO.ink}
          strokeWidth={Math.max(0.6, wPx * 0.08)}
        />
      </g>
    ),
  };
}

function renderGround(P: Projector, g: GroundSpec, sw: number, frameW: number, frameH: number): React.ReactNode[] {
  const out: React.ReactNode[] = [];
  const [tx, ty] = P.cam.target;
  const ext = g.extent ?? 900;
  if (g.plazaColor) {
    const pts: V2[] = [];
    for (let i = 0; i < 64; i++) {
      const a = (i / 64) * Math.PI * 2;
      pts.push(P.p([tx + Math.cos(a) * ext, ty + Math.sin(a) * ext, 0]));
    }
    out.push(<polygon key="plaza" points={polyStr(pts)} fill={g.plazaColor} opacity={g.plazaOpacity ?? 1} />);
  }
  if (g.tile && g.tile > 0) {
    const step = g.tile;
    const x0 = Math.floor((tx - ext) / step) * step;
    const y0 = Math.floor((ty - ext) / step) * step;
    let d = '';
    for (let x = x0; x <= tx + ext; x += step) {
      const a = P.p([x, ty - ext, 0]);
      const b = P.p([x, ty + ext, 0]);
      d += `M${fmt(a[0])},${fmt(a[1])}L${fmt(b[0])},${fmt(b[1])}`;
    }
    for (let y = y0; y <= ty + ext; y += step) {
      const a = P.p([tx - ext, y, 0]);
      const b = P.p([tx + ext, y, 0]);
      d += `M${fmt(a[0])},${fmt(a[1])}L${fmt(b[0])},${fmt(b[1])}`;
    }
    out.push(
      <path key="tiles" d={d} stroke={g.tileColor ?? 'rgba(58,48,38,0.16)'} strokeWidth={Math.max(0.6, sw * 0.6)} fill="none" />,
    );
  }
  for (const [i, r] of (g.rings ?? []).entries()) {
    const pts: V2[] = [];
    for (let k = 0; k <= 96; k++) {
      const a = (k / 96) * Math.PI * 2;
      pts.push(P.p([r.cx + Math.cos(a) * r.r, r.cy + Math.sin(a) * r.r, 0]));
    }
    out.push(
      <polyline
        key={`ring${i}`}
        points={polyStr(pts)}
        fill="none"
        stroke={r.color ?? DIO.inkSoft}
        strokeWidth={(r.width ?? 1.4) * sw}
        strokeDasharray={r.dash}
        opacity={r.opacity ?? 0.7}
      />,
    );
  }
  void frameW;
  void frameH;
  return out;
}

export interface DioramaSceneProps {
  width: number;
  height: number;
  frame: number;
  fps: number;
  camera: DioCamera;
  solids: Solid[];
  pawns?: Pawn[];
  ground?: GroundSpec;
  debris?: Debris;
  overlays?: Overlay[];
  /** paper background color */
  paper?: string;
  /** stroke width in px at zoom 1 (scaled softly with zoom) */
  strokeBase?: number;
  children?: React.ReactNode;
}

/**
 * Full-frame diorama renderer: parchment + vignette + ground decals + painter-sorted solids/pawns/debris
 * + screen-space overlays.
 */
export const DioramaScene: React.FC<DioramaSceneProps> = ({
  width,
  height,
  frame,
  fps,
  camera,
  solids,
  pawns = [],
  ground,
  debris,
  overlays = [],
  paper = DIO.paper,
  strokeBase = 2.1,
  children,
}) => {
  const P = makeProjector(camera);
  const sw = Math.max(1.1, Math.min(4.2, strokeBase * Math.pow(camera.zoom, 0.35)));

  const all: Solid[] = [...solids];
  if (debris && debris.count > 0) {
    for (let i = 0; i < debris.count; i++) {
      const s = `${debris.seed}-${i}`;
      const a = random(`${s}-a`) * Math.PI * 2;
      const r = debris.radius * (0.35 + 0.65 * Math.sqrt(random(`${s}-r`)));
      const zMin = debris.zMin ?? 40;
      const zMax = debris.zMax ?? 420;
      const z = zMin + (zMax - zMin) * random(`${s}-z`) + Math.sin(frame / fps * (0.6 + random(`${s}-f`)) + i) * 6;
      const size = (debris.size ?? 10) * (0.5 + random(`${s}-k`) * (random(`${s}-big`) > 0.9 ? 4 : 1.1));
      const x = camera.target[0] + Math.cos(a) * r;
      const y = camera.target[1] + Math.sin(a) * r;
      all.push(
        box(`deb-${s}`, x, y, size, size, size, { color: debris.color ?? DIO.stone, opacity: debris.opacity ?? 0.9 }, {
          lift: z,
          spin: random(`${s}-sp`) * 90 + (frame / fps) * (random(`${s}-spd`) * 18 - 9),
        }),
      );
    }
  }

  const items: DrawItem[] = [];
  for (const sol of all) items.push(...renderSolid(P, sol, sw));
  for (const pw of pawns) items.push(renderPawn(P, pw));
  items.sort((a, b) => b.depth - a.depth);

  return (
    <div style={{ position: 'absolute', inset: 0, width, height, overflow: 'hidden', background: paper }}>
      <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} style={{ position: 'absolute', inset: 0 }}>
        <defs>
          <radialGradient id="dio-vig" cx="50%" cy="46%" r="75%">
            <stop offset="55%" stopColor={DIO.paperShade} stopOpacity={0} />
            <stop offset="100%" stopColor={DIO.paperShade} stopOpacity={0.85} />
          </radialGradient>
          <filter id="dio-grain" x="0" y="0" width="100%" height="100%">
            <feTurbulence type="fractalNoise" baseFrequency="0.85" numOctaves={2} seed={7} />
            <feColorMatrix values="0 0 0 0 0.23  0 0 0 0 0.19  0 0 0 0 0.15  0 0 0 0.09 0" />
          </filter>
        </defs>
        {ground ? renderGround(P, ground, sw, width, height) : null}
        {items.map((it) => it.node)}
        {renderOverlaysSvg(P, overlays, frame, sw)}
        <rect width={width} height={height} fill="url(#dio-vig)" pointerEvents="none" />
        <rect width={width} height={height} filter="url(#dio-grain)" pointerEvents="none" />
      </svg>
      {renderOverlaysHtml(P, overlays, frame)}
      {children}
    </div>
  );
};

// ---------------------------------------------------------------------------
// Overlays
// ---------------------------------------------------------------------------

function renderOverlaysSvg(P: Projector, overlays: Overlay[], frame: number, sw: number): React.ReactNode[] {
  const out: React.ReactNode[] = [];
  overlays.forEach((o, i) => {
    const t = overlayAlpha(o, frame, 14);
    if (t <= 0) return;
    if (o.kind === 'dim') {
      const color = o.color ?? DIO.red;
      const off = o.offset ?? 0;
      const a = P.p([o.from[0], o.from[1], o.from[2] + off]);
      const bFull = P.p([o.to[0], o.to[1], o.to[2] + off]);
      const draw = easeOutCubic(clamp01((frame - o.appear) / 18));
      const b: V2 = [a[0] + (bFull[0] - a[0]) * draw, a[1] + (bFull[1] - a[1]) * draw];
      const ang = Math.atan2(bFull[1] - a[1], bFull[0] - a[0]) + Math.PI / 2;
      const tick = 14;
      const tx = Math.cos(ang) * tick;
      const ty = Math.sin(ang) * tick;
      out.push(
        <g key={`ov-dim-${i}`} opacity={t}>
          <line x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} stroke={color} strokeWidth={Math.max(2.4, sw * 1.1)} strokeDasharray="10 7" />
          <line x1={a[0] - tx} y1={a[1] - ty} x2={a[0] + tx} y2={a[1] + ty} stroke={color} strokeWidth={3} />
          {draw > 0.98 && (
            <line x1={bFull[0] - tx} y1={bFull[1] - ty} x2={bFull[0] + tx} y2={bFull[1] + ty} stroke={color} strokeWidth={3} />
          )}
        </g>,
      );
    } else if (o.kind === 'mark') {
      const c = P.p(o.at);
      const s = (o.size ?? 64) * easeOutBack(t);
      const color = o.mark === 'x' ? DIO.red : DIO.green;
      out.push(
        <g key={`ov-mark-${i}`} transform={`translate(${fmt(c[0])},${fmt(c[1])})`}>
          {o.mark === 'x' ? (
            <path
              d={`M${-s / 2},${-s / 2}L${s / 2},${s / 2}M${s / 2},${-s / 2}L${-s / 2},${s / 2}`}
              stroke={color}
              strokeWidth={s * 0.2}
              strokeLinecap="round"
            />
          ) : (
            <path
              d={`M${-s / 2},${0}L${-s / 8},${s / 2.6}L${s / 2},${-s / 2.6}`}
              stroke={color}
              strokeWidth={s * 0.2}
              strokeLinecap="round"
              strokeLinejoin="round"
              fill="none"
            />
          )}
        </g>,
      );
    } else if (o.kind === 'arrow') {
      const draw = easeOutCubic(clamp01((frame - o.appear) / 24));
      const a1 = o.a0 + (o.a1 - o.a0) * draw;
      const pts: V2[] = [];
      for (let k = 0; k <= 40; k++) {
        const a = (o.a0 + ((a1 - o.a0) * k) / 40) * DEG;
        pts.push(P.p([o.cx + Math.cos(a) * o.r, o.cy + Math.sin(a) * o.r, o.z ?? 2]));
      }
      const end = pts[pts.length - 1];
      const prev = pts[pts.length - 3] ?? pts[0];
      const ang = Math.atan2(end[1] - prev[1], end[0] - prev[0]);
      const hl = 22;
      const color = o.color ?? DIO.green;
      out.push(
        <g key={`ov-arrow-${i}`} opacity={t}>
          <polyline points={polyStr(pts)} fill="none" stroke={color} strokeWidth={6} strokeLinecap="round" />
          <path
            d={`M${end[0] - Math.cos(ang - 0.5) * hl},${end[1] - Math.sin(ang - 0.5) * hl}L${end[0]},${end[1]}L${end[0] - Math.cos(ang + 0.5) * hl},${end[1] - Math.sin(ang + 0.5) * hl}`}
            fill="none"
            stroke={color}
            strokeWidth={6}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </g>,
      );
    } else if (o.kind === 'pin') {
      const c = P.p(o.at);
      const dx = o.dx ?? (o.side === 'left' ? -150 : 150);
      const dy = o.dy ?? -90;
      out.push(
        <g key={`ov-pin-${i}`} opacity={t}>
          <circle cx={c[0]} cy={c[1]} r={7} fill={DIO.ink} />
          <polyline
            points={`${fmt(c[0])},${fmt(c[1])} ${fmt(c[0] + dx * 0.4)},${fmt(c[1] + dy)} ${fmt(c[0] + dx)},${fmt(c[1] + dy)}`}
            fill="none"
            stroke={DIO.ink}
            strokeWidth={2.6}
          />
        </g>,
      );
    }
  });
  return out;
}

function renderOverlaysHtml(P: Projector, overlays: Overlay[], frame: number): React.ReactNode[] {
  const out: React.ReactNode[] = [];
  overlays.forEach((o, i) => {
    const t = overlayAlpha(o, frame, 12);
    if (t <= 0) return;
    let anchor: V2 | null = null;
    let text = '';
    let tone: 'light' | 'gold' | 'red' = 'light';
    let size = 40;
    let dx = 0;
    let dy = 0;
    if (o.kind === 'tag') {
      anchor = P.p(o.at);
      text = o.text;
      tone = o.tone ?? 'light';
      size = o.size ?? 40;
      dy = o.dy ?? 0;
    } else if (o.kind === 'dim' && o.text) {
      const off = o.offset ?? 0;
      const a = P.p([o.from[0], o.from[1], o.from[2] + off]);
      const b = P.p([o.to[0], o.to[1], o.to[2] + off]);
      anchor = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      text = o.text;
      tone = 'light';
      size = 38;
      if (frame - o.appear < 14) return;
    } else if (o.kind === 'pin') {
      anchor = P.p(o.at);
      dx = o.dx ?? (o.side === 'left' ? -150 : 150);
      dy = (o.dy ?? -90) - 4;
      text = o.text;
      size = 34;
    }
    if (!anchor || !text) return;
    const pop = easeOutBack(t, 1.8);
    const bg = tone === 'gold' ? DIO.highlight : tone === 'red' ? DIO.red : DIO.white;
    const fg = tone === 'red' ? '#FFFFFF' : DIO.ink;
    out.push(
      <div
        key={`ovh-${i}`}
        style={{
          position: 'absolute',
          left: anchor[0] + dx,
          top: anchor[1] + dy,
          transform: `translate(-50%, -50%) scale(${pop.toFixed(3)})`,
          background: bg,
          color: fg,
          border: `2.5px solid ${DIO.ink}`,
          borderRadius: 14,
          padding: '8px 20px 10px',
          fontFamily: THAI_FONT_FAMILY,
          fontWeight: 800,
          fontSize: size,
          lineHeight: 1.38,
          whiteSpace: 'nowrap',
          boxShadow: '0 6px 0 rgba(58,48,38,0.18)',
          opacity: t,
        }}
      >
        {text}
      </div>,
    );
  });
  return out;
}

// ============================================================================
// CAPTION CARD (signature look-47 subtitle: white card + yellow marker keyword)
// ============================================================================

export interface DioCaptionCue {
  text: string;
  highlight?: string;
  startFrame: number;
  endFrame: number;
}

export const DioramaCaption: React.FC<{
  cues: DioCaptionCue[];
  frame: number;
  fps: number;
  /** distance from bottom of 1920 frame to the card bottom (keep >= 300 for 9:16 safe zone) */
  bottom?: number;
  fontSize?: number;
}> = ({ cues, frame, fps, bottom = 330, fontSize = 52 }) => {
  const active = cues.find((c) => frame >= c.startFrame && frame < c.endFrame);
  if (!active) return null;
  const lf = frame - active.startFrame;
  const pop = easeOutBack(clamp01(lf / (fps * 0.28)), 1.6);
  const mark = easeOutCubic(clamp01((lf - 4) / (fps * 0.3)));
  const kw = (active.highlight || '').trim();
  const idx = kw ? active.text.indexOf(kw) : -1;
  const parts =
    idx >= 0
      ? [active.text.slice(0, idx), kw, active.text.slice(idx + kw.length)]
      : [active.text, '', ''];
  return (
    <div
      style={{
        position: 'absolute',
        left: 60,
        right: 60,
        bottom,
        display: 'flex',
        justifyContent: 'center',
        pointerEvents: 'none',
        zIndex: 60,
      }}
    >
      <div
        style={{
          transform: `translateY(${((1 - pop) * 26).toFixed(1)}px) scale(${(0.9 + 0.1 * pop).toFixed(3)})`,
          opacity: clamp01(lf / 5),
          background: 'rgba(255, 253, 247, 0.96)',
          borderRadius: 26,
          padding: '14px 34px 18px',
          boxShadow: '0 10px 0 rgba(58,48,38,0.10), 0 18px 40px rgba(58,48,38,0.16)',
          fontFamily: THAI_FONT_FAMILY,
          fontWeight: 800,
          fontSize,
          lineHeight: 1.45,
          color: DIO.ink,
          textAlign: 'center',
          maxWidth: 960,
          wordBreak: 'keep-all',
        }}
      >
        {parts[0]}
        {parts[1] ? (
          <span style={{ position: 'relative', display: 'inline-block', padding: '0 6px' }}>
            <span
              style={{
                position: 'absolute',
                left: 0,
                right: 0,
                top: '14%',
                bottom: '6%',
                background: DIO.highlight,
                borderRadius: 10,
                transform: `scaleX(${mark.toFixed(3)})`,
                transformOrigin: 'left center',
              }}
            />
            <span style={{ position: 'relative' }}>{parts[1]}</span>
          </span>
        ) : null}
        {parts[2]}
      </div>
    </div>
  );
};

/** Small top-right series tag (like the reference "إزاي ده؟" sticker) */
export const DioramaSeriesTag: React.FC<{ text: string; top?: number; side?: 'left' | 'right'; inset?: number }> = ({
  text,
  top = 170,
  side = 'right',
  inset = 54,
}) => (
  <div
    style={{
      position: 'absolute',
      top,
      [side]: inset,
      background: DIO.white,
      border: `2.5px solid ${DIO.ink}`,
      borderRadius: 14,
      padding: '6px 18px 8px',
      fontFamily: THAI_FONT_FAMILY,
      fontWeight: 800,
      fontSize: 32,
      lineHeight: 1.4,
      color: DIO.ink,
      boxShadow: '0 5px 0 rgba(58,48,38,0.16)',
      zIndex: 40,
    }}
  >
    {text}
  </div>
);

export { lerp3 };
