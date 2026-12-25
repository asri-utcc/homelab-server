import * as THREE from 'three';

/**
 * Color palettes for cel-shaded Sketch Drive vehicles.
 */
export const PALETTES = {
  yellow: { name: 'เหลืองสายฟ้า', body: '#FFC81E', accent: '#FF6B1A', window: '#67E8F9', rim: '#FDE047', decal: 'bolt' },
  red: { name: 'แดงเทอร์โบ', body: '#FF3B30', accent: '#FFD60A', window: '#BAE6FD', rim: '#F8FAFC', decal: 'flame' },
  cyan: { name: 'ฟ้าไซเบอร์', body: '#22D3EE', accent: '#6366F1', window: '#E0F2FE', rim: '#A5F3FC', decal: 'stripe' },
  lime: { name: 'เขียวมอนสเตอร์', body: '#84CC16', accent: '#14B8A6', window: '#FEF08A', rim: '#BEF264', decal: 'claw' },
  pink: { name: 'ชมพูป๊อป', body: '#FB7185', accent: '#FACC15', window: '#E0F2FE', rim: '#FDE68A', decal: 'star' },
  ink: { name: 'ขาวหมึกการ์ตูน', body: '#FFFDF5', accent: '#141414', window: '#7DD3FC', rim: '#E2E8F0', decal: 'bolt' },
};

const INK_COLOR = 0x141414;
const INK_HEX = '#141414';

// Fallback Monster Truck Pickup silhouette in canvas-like Y-down coords (facing +X / right).
const FALLBACK_BODY = [
  { x: 40, y: 185 },
  { x: 45, y: 122 },
  { x: 162, y: 120 },
  { x: 188, y: 66 },
  { x: 315, y: 64 },
  { x: 368, y: 118 },
  { x: 462, y: 126 },
  { x: 472, y: 182 },
  { x: 438, y: 196 },
  { x: 70, y: 196 },
];

const FALLBACK_WHEELS = [
  { cx: 142, cy: 214, r: 62 },
  { cx: 378, cy: 214, r: 62 },
];

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function easeOutBack(t) {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
}

function distSq(a, b) {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  return dx * dx + dy * dy;
}

function dist(a, b) {
  return Math.sqrt(distSq(a, b));
}

function signedArea(pts) {
  let sum = 0;
  const n = pts.length;
  for (let i = 0; i < n; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % n];
    sum += a.x * b.y - b.x * a.y;
  }
  return sum * 0.5;
}

function getBounds(pts) {
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
  }
  return {
    minX,
    maxX,
    minY,
    maxY,
    width: Math.max(1e-5, maxX - minX),
    height: Math.max(1e-5, maxY - minY),
  };
}

function dedupePoints(pts, minGap) {
  if (!pts.length) return [];
  const gapSq = minGap * minGap;
  const out = [pts[0]];
  for (let i = 1; i < pts.length; i++) {
    if (distSq(pts[i], out[out.length - 1]) >= gapSq) {
      out.push(pts[i]);
    }
  }
  if (out.length > 2 && distSq(out[0], out[out.length - 1]) < gapSq) {
    out.pop();
  }
  return out;
}

function perpDist(p, a, b) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-10) return dist(p, a);
  let t = ((p.x - a.x) * dx + (p.y - a.y) * dy) / lenSq;
  t = clamp(t, 0, 1);
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

function douglasPeucker(pts, epsilon) {
  if (pts.length <= 3) return pts.slice();
  let maxD = 0;
  let idx = 0;
  const first = pts[0];
  const last = pts[pts.length - 1];
  for (let i = 1; i < pts.length - 1; i++) {
    const d = perpDist(pts[i], first, last);
    if (d > maxD) {
      maxD = d;
      idx = i;
    }
  }
  if (maxD > epsilon) {
    const left = douglasPeucker(pts.slice(0, idx + 1), epsilon);
    const right = douglasPeucker(pts.slice(idx), epsilon);
    return left.slice(0, -1).concat(right);
  }
  return [first, last];
}

function simplifyClosedPolygon(pts, epsilon) {
  if (pts.length <= 5) return pts.slice();
  // Split at the two farthest points from pts[0] so DP treats the loop symmetrically.
  let splitIdx = Math.floor(pts.length / 2);
  let bestD = -1;
  for (let i = 1; i < pts.length; i++) {
    const d = distSq(pts[0], pts[i]);
    if (d > bestD) {
      bestD = d;
      splitIdx = i;
    }
  }
  const partA = douglasPeucker(pts.slice(0, splitIdx + 1), epsilon);
  const partB = douglasPeucker(pts.slice(splitIdx).concat([pts[0]]), epsilon);
  return dedupePoints(partA.slice(0, -1).concat(partB.slice(0, -1)), epsilon * 0.65);
}

function removeSharpSpikes(pts, minLen) {
  let out = pts.slice();
  let changed = true;
  let iter = 0;
  while (changed && out.length > 4 && iter < 4) {
    changed = false;
    iter++;
    const next = [];
    const n = out.length;
    for (let i = 0; i < n; i++) {
      const prev = out[(i - 1 + n) % n];
      const curr = out[i];
      const after = out[(i + 1) % n];
      const d1 = dist(prev, curr);
      const d2 = dist(curr, after);
      if (d1 < minLen || d2 < minLen) {
        changed = true;
        continue;
      }
      const ux = (curr.x - prev.x) / d1;
      const uy = (curr.y - prev.y) / d1;
      const vx = (after.x - curr.x) / d2;
      const vy = (after.y - curr.y) / d2;
      const dot = ux * vx + uy * vy;
      // Drop near-180-degree backtracking hairpins that break ExtrudeGeometry bevels.
      if (dot < -0.92) {
        changed = true;
        continue;
      }
      next.push(curr);
    }
    if (next.length >= 4) out = next;
    else break;
  }
  return out;
}

function orient(a, b, c) {
  return (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
}

function onSegment(a, b, p) {
  const eps = 1e-7;
  return (
    p.x >= Math.min(a.x, b.x) - eps &&
    p.x <= Math.max(a.x, b.x) + eps &&
    p.y >= Math.min(a.y, b.y) - eps &&
    p.y <= Math.max(a.y, b.y) + eps
  );
}

function segmentsIntersect(a, b, c, d) {
  const o1 = orient(a, b, c);
  const o2 = orient(a, b, d);
  const o3 = orient(c, d, a);
  const o4 = orient(c, d, b);
  const eps = 1e-8;
  if ((o1 > eps && o2 < -eps || o1 < -eps && o2 > eps) &&
      (o3 > eps && o4 < -eps || o3 < -eps && o4 > eps)) {
    return true;
  }
  if (Math.abs(o1) <= eps && onSegment(a, b, c)) return true;
  if (Math.abs(o2) <= eps && onSegment(a, b, d)) return true;
  if (Math.abs(o3) <= eps && onSegment(c, d, a)) return true;
  if (Math.abs(o4) <= eps && onSegment(c, d, b)) return true;
  return false;
}

function hasSelfIntersection(pts) {
  const n = pts.length;
  if (n < 4) return false;
  for (let i = 0; i < n; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % n];
    for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue;
      const c = pts[j];
      const d = pts[(j + 1) % n];
      if (segmentsIntersect(a, b, c, d)) return true;
    }
  }
  return false;
}

function convexHull(rawPts) {
  const pts = rawPts
    .slice()
    .sort((a, b) => (a.x !== b.x ? a.x - b.x : a.y - b.y));
  if (pts.length <= 2) return pts;
  const lower = [];
  for (let i = 0; i < pts.length; i++) {
    while (lower.length >= 2 && orient(lower[lower.length - 2], lower[lower.length - 1], pts[i]) <= 0) {
      lower.pop();
    }
    lower.push(pts[i]);
  }
  const upper = [];
  for (let i = pts.length - 1; i >= 0; i--) {
    while (upper.length >= 2 && orient(upper[upper.length - 2], upper[upper.length - 1], pts[i]) <= 0) {
      upper.pop();
    }
    upper.push(pts[i]);
  }
  lower.pop();
  upper.pop();
  return lower.concat(upper);
}

function chainStrokes(strokes, gapLimit) {
  if (!strokes.length) return [];
  // Start with the longest stroke so stray tiny marks don't dictate the contour.
  let bestIdx = 0;
  let bestLen = -1;
  for (let i = 0; i < strokes.length; i++) {
    let len = 0;
    const s = strokes[i];
    for (let j = 1; j < s.length; j++) len += dist(s[j - 1], s[j]);
    if (len > bestLen) {
      bestLen = len;
      bestIdx = i;
    }
  }

  const remaining = strokes.slice();
  const chain = remaining.splice(bestIdx, 1)[0].slice();

  while (remaining.length > 0) {
    const tail = chain[chain.length - 1];
    const head = chain[0];
    let pickIdx = -1;
    let pickMode = '';
    let bestD = Infinity;

    for (let i = 0; i < remaining.length; i++) {
      const s = remaining[i];
      const dTailStart = dist(tail, s[0]);
      const dTailEnd = dist(tail, s[s.length - 1]);
      const dHeadEnd = dist(head, s[s.length - 1]);
      const dHeadStart = dist(head, s[0]);

      if (dTailStart < bestD) { bestD = dTailStart; pickIdx = i; pickMode = 'append'; }
      if (dTailEnd < bestD) { bestD = dTailEnd; pickIdx = i; pickMode = 'append-rev'; }
      if (dHeadEnd < bestD) { bestD = dHeadEnd; pickIdx = i; pickMode = 'prepend'; }
      if (dHeadStart < bestD) { bestD = dHeadStart; pickIdx = i; pickMode = 'prepend-rev'; }
    }

    if (pickIdx < 0 || bestD > gapLimit) break;
    const picked = remaining.splice(pickIdx, 1)[0];
    if (pickMode === 'append') {
      for (let k = 0; k < picked.length; k++) chain.push(picked[k]);
    } else if (pickMode === 'append-rev') {
      for (let k = picked.length - 1; k >= 0; k--) chain.push(picked[k]);
    } else if (pickMode === 'prepend') {
      const front = picked.slice();
      chain.unshift(...front);
    } else if (pickMode === 'prepend-rev') {
      const front = picked.slice().reverse();
      chain.unshift(...front);
    }
  }

  return chain;
}

function buildValidContourFromStrokes(rawStrokes) {
  const validStrokes = [];
  const allPts = [];

  if (Array.isArray(rawStrokes)) {
    for (const stroke of rawStrokes) {
      if (!Array.isArray(stroke)) continue;
      const pts = [];
      for (const p of stroke) {
        if (p && Number.isFinite(p.x) && Number.isFinite(p.y)) {
          // Convert screen Y-down to Three.js world Y-up.
          const pt = { x: p.x, y: -p.y };
          pts.push(pt);
          allPts.push(pt);
        }
      }
      if (pts.length >= 2) {
        validStrokes.push(pts);
      }
    }
  }

  if (allPts.length < 4 || validStrokes.length === 0) {
    return {
      points: FALLBACK_BODY.map((p) => ({ x: p.x, y: -p.y })),
      usedFallback: true,
    };
  }

  const allBounds = getBounds(allPts);
  const diag = Math.hypot(allBounds.width, allBounds.height);
  if (diag < 1e-3 || allBounds.width < 1e-3) {
    return {
      points: FALLBACK_BODY.map((p) => ({ x: p.x, y: -p.y })),
      usedFallback: true,
    };
  }

  // Filter degenerate single-point strokes after deduplication.
  const cleanedStrokes = validStrokes
    .map((s) => dedupePoints(s, diag * 0.008))
    .filter((s) => s.length >= 2);

  if (!cleanedStrokes.length) {
    return {
      points: FALLBACK_BODY.map((p) => ({ x: p.x, y: -p.y })),
      usedFallback: true,
    };
  }

  const hull = dedupePoints(convexHull(allPts), diag * 0.01);
  const hullArea = Math.abs(signedArea(hull));

  // If the whole sketch is almost a flat line, use the pickup fallback.
  if (hull.length < 3 || hullArea < allBounds.width * allBounds.width * 0.03) {
    return {
      points: FALLBACK_BODY.map((p) => ({ x: p.x, y: -p.y })),
      usedFallback: true,
    };
  }

  // Prefer single outer body silhouette (longest stroke or biggest closed stroke) BEFORE chaining,
  // so inner strokes like drawn windows or rollbars don't cause self-intersections and force a convex hull!
  let candidate = null;
  let longestStroke = cleanedStrokes[0];
  let longestLen = -1;
  let biggestClosed = null;
  let biggestClosedArea = 0;
  for (const s of cleanedStrokes) {
    let len = 0;
    for (let j = 1; j < s.length; j++) len += dist(s[j - 1], s[j]);
    if (len > longestLen) {
      longestLen = len;
      longestStroke = s;
    }
    if (s.length >= 5 && dist(s[0], s[s.length - 1]) < diag * 0.34) {
      const a = Math.abs(signedArea(s));
      if (a > biggestClosedArea) {
        biggestClosedArea = a;
        biggestClosed = s;
      }
    }
  }

  const gapLimit = diag * 0.35;
  const chained = dedupePoints(chainStrokes(cleanedStrokes, gapLimit), diag * 0.01);

  const candidates = [];
  if (biggestClosed && biggestClosedArea >= hullArea * 0.45) candidates.push(biggestClosed);
  if (longestStroke && longestStroke.length >= 4) candidates.push(longestStroke);
  if (chained.length >= 4) candidates.push(chained);

  for (const rawPoly of candidates) {
    let eps = diag * 0.018;
    for (let attempt = 0; attempt < 4; attempt++) {
      let poly = simplifyClosedPolygon(rawPoly, eps);
      poly = removeSharpSpikes(poly, diag * 0.018);
      if (poly.length > 64) {
        eps *= 1.45;
        continue;
      }
      const area = Math.abs(signedArea(poly));
      if (poly.length >= 4 && area >= hullArea * 0.26 && !hasSelfIntersection(poly)) {
        candidate = poly;
        break;
      }
      eps *= 1.5;
    }
    if (candidate) break;
  }

  if (!candidate) {
    let poly = simplifyClosedPolygon(hull, diag * 0.012);
    poly = removeSharpSpikes(poly, diag * 0.015);
    candidate = poly.length >= 3 && !hasSelfIntersection(poly) ? poly : hull;
  }

  if (signedArea(candidate) < 0) {
    candidate = candidate.slice().reverse();
  }

  // Gently guard against absurd aspect ratios so the car remains cute and driveable.
  const b = getBounds(candidate);
  const ratio = b.height / b.width;
  const squash = { cy: (b.minY + b.maxY) * 0.5, k: 1 };
  if (ratio < 0.2) {
    squash.k = (b.width * 0.34) / b.height;
  } else if (ratio > 1.05) {
    squash.k = (b.width * 0.92) / b.height;
  }
  if (squash.k !== 1) {
    candidate = candidate.map((p) => ({ x: p.x, y: squash.cy + (p.y - squash.cy) * squash.k }));
  }

  return { points: candidate, usedFallback: false, squash };
}

/**
 * Create a crisp 3-step toon gradient DataTexture (RGBA for WebGL1/2 compatibility).
 */
function createToonGradientTexture() {
  const data = new Uint8Array([
    102, 102, 102, 255, // Shadow tone
    190, 190, 190, 255, // Mid tone
    255, 255, 255, 255, // Highlight tone
  ]);
  const tex = new THREE.DataTexture(data, 3, 1, THREE.RGBAFormat);
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Build an inverted-hull outline geometry by pushing vertices along position-averaged
 * normals so hard edges and bevels stay gap-free.
 */
function createOutlineGeometry(srcGeo, thickness) {
  const geo = srcGeo.clone();
  const posAttr = geo.attributes.position;
  const count = posAttr.count;

  if (!geo.attributes.normal) {
    geo.computeVertexNormals();
  }
  const normAttr = geo.attributes.normal;

  const map = new Map();
  const keyOf = (i) => {
    const x = Math.round(posAttr.getX(i) * 1000);
    const y = Math.round(posAttr.getY(i) * 1000);
    const z = Math.round(posAttr.getZ(i) * 1000);
    return `${x},${y},${z}`;
  };

  for (let i = 0; i < count; i++) {
    const k = keyOf(i);
    let acc = map.get(k);
    if (!acc) {
      acc = { x: 0, y: 0, z: 0 };
      map.set(k, acc);
    }
    acc.x += normAttr.getX(i);
    acc.y += normAttr.getY(i);
    acc.z += normAttr.getZ(i);
  }

  for (let i = 0; i < count; i++) {
    const acc = map.get(keyOf(i));
    const len = Math.hypot(acc.x, acc.y, acc.z) || 1;
    const nx = acc.x / len;
    const ny = acc.y / len;
    const nz = acc.z / len;
    posAttr.setXYZ(
      i,
      posAttr.getX(i) + nx * thickness,
      posAttr.getY(i) + ny * thickness,
      posAttr.getZ(i) + nz * thickness
    );
  }

  posAttr.needsUpdate = true;
  geo.computeVertexNormals();
  return geo;
}

/**
 * Sample the frontmost (+X) or rearmost (-X) contour X at a given Y fraction [0..1].
 */
function findContourEdgeX(contour, targetY, side) {
  let bestX = side === 'front' ? -Infinity : Infinity;
  let found = false;
  const n = contour.length;
  for (let i = 0; i < n; i++) {
    const a = contour[i];
    const b = contour[(i + 1) % n];
    const minY = Math.min(a.y, b.y);
    const maxY = Math.max(a.y, b.y);
    if (targetY >= minY - 1e-4 && targetY <= maxY + 1e-4) {
      const dy = b.y - a.y;
      const t = Math.abs(dy) < 1e-5 ? 0.5 : clamp((targetY - a.y) / dy, 0, 1);
      const x = a.x + (b.x - a.x) * t;
      if (side === 'front' ? x > bestX : x < bestX) {
        bestX = x;
        found = true;
      }
    }
  }
  if (!found) {
    const bounds = getBounds(contour);
    return side === 'front' ? bounds.maxX : bounds.minX;
  }
  return bestX;
}

/**
 * Find the highest (max Y) and lowest (min Y) contour points within X band [x0, x1].
 */
function sampleContourBandY(contour, x0, x1) {
  let top = -Infinity;
  let bottom = Infinity;
  const steps = 10;
  const n = contour.length;
  for (let s = 0; s <= steps; s++) {
    const x = x0 + ((x1 - x0) * s) / steps;
    for (let i = 0; i < n; i++) {
      const a = contour[i];
      const b = contour[(i + 1) % n];
      const minX = Math.min(a.x, b.x);
      const maxX = Math.max(a.x, b.x);
      if (x >= minX - 1e-4 && x <= maxX + 1e-4) {
        const dx = b.x - a.x;
        const t = Math.abs(dx) < 1e-5 ? 0.5 : clamp((x - a.x) / dx, 0, 1);
        const y = a.y + (b.y - a.y) * t;
        if (y > top) top = y;
        if (y < bottom) bottom = y;
      }
    }
  }
  if (!Number.isFinite(top) || !Number.isFinite(bottom)) {
    const b = getBounds(contour);
    return { top: b.maxY, bottom: b.minY };
  }
  return { top, bottom };
}

function drawRoundedRectPath(ctx, x, y, w, h, r) {
  const rr = Math.min(r, w * 0.5, h * 0.5);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.lineTo(x + w - rr, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rr);
  ctx.lineTo(x + w, y + h - rr);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rr, y + h);
  ctx.lineTo(x + rr, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rr);
  ctx.lineTo(x, y + rr);
  ctx.quadraticCurveTo(x, y, x + rr, y);
  ctx.closePath();
}

function traceContourCanvas(ctx, normContour, size) {
  if (!normContour.length) return;
  ctx.beginPath();
  for (let i = 0; i < normContour.length; i++) {
    const px = normContour[i].u * size;
    const py = (1 - normContour[i].v) * size;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
}

function drawDecal(ctx, decalKey, pal, cx, cy, scale) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(scale, scale);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  const inkStroke = (w = 8) => {
    ctx.strokeStyle = INK_HEX;
    ctx.lineWidth = w;
    ctx.stroke();
  };

  if (decalKey === 'flame') {
    // Sweeping hot-rod flames shooting backward (-X) from front fender.
    ctx.beginPath();
    ctx.moveTo(108, -22);
    ctx.quadraticCurveTo(42, -50, -34, -36);
    ctx.quadraticCurveTo(10, -20, -22, -14);
    ctx.quadraticCurveTo(-78, -20, -126, 2);
    ctx.quadraticCurveTo(-60, 14, -22, 16);
    ctx.quadraticCurveTo(-68, 30, -96, 44);
    ctx.quadraticCurveTo(-18, 42, 48, 28);
    ctx.quadraticCurveTo(96, 18, 114, -4);
    ctx.closePath();
    ctx.fillStyle = pal.accent;
    ctx.fill();
    inkStroke(8);

    ctx.beginPath();
    ctx.moveTo(92, -6);
    ctx.quadraticCurveTo(40, -24, -14, -10);
    ctx.quadraticCurveTo(12, 2, -32, 12);
    ctx.quadraticCurveTo(28, 20, 88, 6);
    ctx.closePath();
    ctx.fillStyle = '#FFF7B2';
    ctx.fill();
  } else if (decalKey === 'stripe') {
    // Bold diagonal racing stripes + speed chevrons.
    for (let i = 0; i < 3; i++) {
      const ox = -70 + i * 56;
      ctx.beginPath();
      ctx.moveTo(ox, 42);
      ctx.lineTo(ox + 34, -44);
      ctx.lineTo(ox + 60, -44);
      ctx.lineTo(ox + 26, 42);
      ctx.closePath();
      ctx.fillStyle = i === 1 ? '#FFFFFF' : pal.accent;
      ctx.fill();
      inkStroke(7);
    }
  } else if (decalKey === 'claw') {
    // Three ferocious monster-truck claw slashes.
    for (let i = 0; i < 3; i++) {
      const ox = -55 + i * 48;
      ctx.beginPath();
      ctx.moveTo(ox - 16, -46);
      ctx.quadraticCurveTo(ox + 16, -6, ox + 28, 46);
      ctx.quadraticCurveTo(ox - 2, 10, ox - 32, -30);
      ctx.closePath();
      ctx.fillStyle = pal.accent;
      ctx.fill();
      inkStroke(7);
    }
    ctx.beginPath();
    ctx.moveTo(-78, -22);
    ctx.lineTo(-42, 32);
    ctx.strokeStyle = 'rgba(255,255,255,0.65)';
    ctx.lineWidth = 5;
    ctx.stroke();
  } else if (decalKey === 'star') {
    const drawStar = (sx, sy, outerR, innerR, rot, fill) => {
      ctx.save();
      ctx.translate(sx, sy);
      ctx.rotate(rot);
      ctx.beginPath();
      for (let i = 0; i < 10; i++) {
        const a = (i * Math.PI) / 5 - Math.PI / 2;
        const r = i % 2 === 0 ? outerR : innerR;
        const px = Math.cos(a) * r;
        const py = Math.sin(a) * r;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fillStyle = fill;
      ctx.fill();
      inkStroke(7);
      ctx.restore();
    };
    drawStar(0, 0, 48, 22, -0.18, pal.accent);
    drawStar(-64, 18, 20, 9, 0.25, '#FFFFFF');
    drawStar(64, -20, 17, 8, -0.35, '#FFFFFF');
  } else {
    // Classic comic lightning 'bolt' (default).
    ctx.beginPath();
    ctx.moveTo(96, -34);
    ctx.lineTo(-10, -24);
    ctx.lineTo(14, -4);
    ctx.lineTo(-104, 14);
    ctx.lineTo(-8, 30);
    ctx.lineTo(-26, 8);
    ctx.lineTo(74, -8);
    ctx.closePath();
    ctx.fillStyle = pal.accent === '#141414' ? '#FACC15' : pal.accent;
    ctx.fill();
    inkStroke(8);

    // Bright comic highlight slash inside bolt.
    ctx.beginPath();
    ctx.moveTo(64, -24);
    ctx.lineTo(0, -16);
    ctx.lineTo(-56, 8);
    ctx.strokeStyle = 'rgba(255,255,255,0.75)';
    ctx.lineWidth = 6;
    ctx.stroke();
  }

  ctx.restore();
}

/**
 * Paint the 512x512 cel-shaded comic side-art texture mapped to the chassis XY bounds.
 */
/**
 * Map the user's raw sketch strokes into side-art UV space, and pick out
 * small closed loops (drawn windows / portholes) that should be glazed.
 */
function buildHandInk(bodyStrokes, squash, toWorld, bb) {
  if (!Array.isArray(bodyStrokes) || !bodyStrokes.length) return null;
  const spanX = Math.max(1e-4, bb.max.x - bb.min.x);
  const spanY = Math.max(1e-4, bb.max.y - bb.min.y);
  const strokes = [];
  const loops = [];
  for (const raw of bodyStrokes) {
    if (!Array.isArray(raw) || raw.length < 2) continue;
    const uv = [];
    for (const p of raw) {
      if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.y)) continue;
      const fy = -p.y;
      const sy = squash ? squash.cy + (fy - squash.cy) * squash.k : fy;
      const w = toWorld(p.x, sy);
      uv.push({ u: (w.x - bb.min.x) / spanX, v: (w.y - bb.min.y) / spanY });
    }
    if (uv.length < 2) continue;
    strokes.push(uv);
    if (uv.length >= 6) {
      const sb = getBounds(uv.map((q) => ({ x: q.u, y: q.v })));
      const diag = Math.hypot(sb.width, sb.height);
      const gap = Math.hypot(uv[0].u - uv[uv.length - 1].u, uv[0].v - uv[uv.length - 1].v);
      const boxArea = sb.width * sb.height;
      if (diag > 0.06 && gap < diag * 0.22 && boxArea < 0.4 && sb.minY > 0.15) {
        loops.push(uv);
      }
    }
  }
  return strokes.length ? { strokes, loops } : null;
}

function paintHandInk(ctx, size, pal, handInk) {
  const toPx = (q) => [q.u * size, (1 - q.v) * size];
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // Glaze user-drawn windows with comic glass + gloss slashes.
  for (const loop of handInk.loops) {
    ctx.beginPath();
    loop.forEach((q, i) => {
      const [x, y] = toPx(q);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.closePath();
    let minY = Infinity;
    let maxY = -Infinity;
    let minX = Infinity;
    for (const q of loop) {
      const [x, y] = toPx(q);
      minY = Math.min(minY, y);
      maxY = Math.max(maxY, y);
      minX = Math.min(minX, x);
    }
    const g = ctx.createLinearGradient(0, minY, 0, maxY);
    g.addColorStop(0, '#FFFFFF');
    g.addColorStop(0.22, pal.window);
    g.addColorStop(1, '#38BDF8');
    ctx.fillStyle = g;
    ctx.fill();
    ctx.save();
    ctx.clip();
    ctx.fillStyle = 'rgba(255,255,255,0.65)';
    const h = maxY - minY;
    for (const off of [10, 40]) {
      ctx.beginPath();
      ctx.moveTo(minX + off + 14, minY - 4);
      ctx.lineTo(minX + off + 30, minY - 4);
      ctx.lineTo(minX + off + 30 - h * 0.6, maxY + 4);
      ctx.lineTo(minX + off + 14 - h * 0.6, maxY + 4);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  }

  // Marker-ink pass: a soft paper halo then the bold black stroke on top.
  for (const pass of [{ w: 15, c: 'rgba(255,253,245,0.55)' }, { w: 9, c: INK_HEX }]) {
    ctx.strokeStyle = pass.c;
    ctx.lineWidth = pass.w;
    for (const st of handInk.strokes) {
      ctx.beginPath();
      st.forEach((q, i) => {
        const [x, y] = toPx(q);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.stroke();
    }
  }
  ctx.restore();
}

function paintSideArtCanvas(ctx, size, pal, decalKey, normContour, handInk = null) {
  const userWindows = Boolean(handInk && handInk.loops.length);
  ctx.save();
  ctx.clearRect(0, 0, size, size);

  // Fill entire background with solid body color so bevel seams never show dark edges.
  ctx.fillStyle = pal.body;
  ctx.fillRect(0, 0, size, size);

  // Clip interior styling layers to the actual user silhouette.
  ctx.save();
  traceContourCanvas(ctx, normContour, size);
  ctx.clip();

  // Subtle vertical cel band shading (bright top crown, shaded rocker).
  const topHighlight = ctx.createLinearGradient(0, 0, 0, size);
  topHighlight.addColorStop(0, 'rgba(255,255,255,0.28)');
  topHighlight.addColorStop(0.28, 'rgba(255,255,255,0.0)');
  topHighlight.addColorStop(0.75, 'rgba(0,0,0,0.0)');
  topHighlight.addColorStop(1, 'rgba(0,0,0,0.16)');
  ctx.fillStyle = topHighlight;
  ctx.fillRect(0, 0, size, size);

  // Bold lower racing band & rocker stripe.
  const stripeFill = pal.accent === pal.body ? '#141414' : pal.accent;
  ctx.fillStyle = stripeFill;
  ctx.fillRect(0, size * 0.72, size, size * 0.3);

  ctx.fillStyle = INK_HEX;
  ctx.fillRect(0, size * 0.715, size, size * 0.018);

  // Comic halftone dots along the lower skirt.
  ctx.fillStyle = 'rgba(20,20,20,0.18)';
  for (let y = size * 0.76; y < size * 0.98; y += 22) {
    const offset = Math.floor(y / 22) % 2 === 0 ? 0 : 11;
    for (let x = offset; x < size; x += 22) {
      ctx.beginPath();
      ctx.arc(x, y, 4.2, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Headlight & taillight wrap hints on +X (right) and -X (left).
  ctx.fillStyle = '#FFF7B2';
  ctx.strokeStyle = INK_HEX;
  ctx.lineWidth = 7;
  drawRoundedRectPath(ctx, size * 0.91, size * 0.56, size * 0.11, size * 0.14, 14);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#EF4444';
  drawRoundedRectPath(ctx, -size * 0.02, size * 0.54, size * 0.095, size * 0.15, 12);
  ctx.fill();
  ctx.stroke();

  // Compute cabin window band inside the actual upper region of the contour.
  // (Skipped when the user drew their own windows — their ink becomes the glass.)
  if (!userWindows) {
  let minV = 1;
  let maxV = 0;
  for (const p of normContour) {
    if (p.v < minV) minV = p.v;
    if (p.v > maxV) maxV = p.v;
  }
  const winBandU0 = 0.28;
  const winBandU1 = 0.72;
  let cabTopV = 0;
  for (const p of normContour) {
    if (p.u >= winBandU0 && p.u <= winBandU1 && p.v > cabTopV) cabTopV = p.v;
  }
  if (cabTopV < 0.55) cabTopV = Math.max(0.75, maxV * 0.95);

  const winTopY = (1 - Math.min(0.95, cabTopV - 0.06)) * size;
  const winBotY = (1 - clamp(cabTopV - 0.32, 0.38, 0.58)) * size;
  const winH = Math.max(66, winBotY - winTopY);
  const winLeftX = size * 0.34;
  const winRightX = size * 0.68;

  // Front & rear side windows (slanted comic shape).
  const drawWindow = (pts) => {
    ctx.beginPath();
    ctx.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
    ctx.closePath();

    const wg = ctx.createLinearGradient(0, winTopY, 0, winTopY + winH);
    wg.addColorStop(0, '#FFFFFF');
    wg.addColorStop(0.2, pal.window);
    wg.addColorStop(1, '#38BDF8');
    ctx.fillStyle = wg;
    ctx.fill();

    // Glossy diagonal comic window slashes.
    ctx.save();
    ctx.clip();
    ctx.fillStyle = 'rgba(255,255,255,0.68)';
    ctx.beginPath();
    ctx.moveTo(pts[0][0] + 18, winTopY - 6);
    ctx.lineTo(pts[0][0] + 38, winTopY - 6);
    ctx.lineTo(pts[0][0] + 4, winTopY + winH + 10);
    ctx.lineTo(pts[0][0] - 16, winTopY + winH + 10);
    ctx.closePath();
    ctx.fill();

    ctx.beginPath();
    ctx.moveTo(pts[0][0] + 52, winTopY - 6);
    ctx.lineTo(pts[0][0] + 62, winTopY - 6);
    ctx.lineTo(pts[0][0] + 28, winTopY + winH + 10);
    ctx.lineTo(pts[0][0] + 18, winTopY + winH + 10);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    ctx.strokeStyle = INK_HEX;
    ctx.lineWidth = 10;
    ctx.lineJoin = 'round';
    ctx.stroke();
  };

  const midX = (winLeftX + winRightX) * 0.5;
  drawWindow([
    [midX + 10, winTopY + 6],
    [winRightX - 18, winTopY + 8],
    [winRightX + 24, winTopY + winH - 2],
    [midX + 8, winTopY + winH - 2],
  ]);
  drawWindow([
    [winLeftX + 12, winTopY + 8],
    [midX - 10, winTopY + 6],
    [midX - 10, winTopY + winH - 2],
    [winLeftX - 4, winTopY + winH - 2],
  ]);

  // Door seam line & chunky handle.
  ctx.strokeStyle = INK_HEX;
  ctx.lineWidth = 6;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(midX - 2, winTopY + winH + 2);
  ctx.lineTo(midX - 2, size * 0.72);
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(winRightX + 24, winTopY + winH + 4);
  ctx.lineTo(winRightX + 14, size * 0.72);
  ctx.stroke();

  // Door handle
  ctx.fillStyle = INK_HEX;
  drawRoundedRectPath(ctx, midX + 14, winTopY + winH + 24, 34, 14, 7);
  ctx.fill();
  }

  // Front fender vent louvers
  ctx.strokeStyle = INK_HEX;
  ctx.lineWidth = 7;
  for (let i = 0; i < 3; i++) {
    const vx = size * 0.77 + i * 20;
    ctx.beginPath();
    ctx.moveTo(vx, size * 0.57);
    ctx.lineTo(vx - 12, size * 0.65);
    ctx.stroke();
  }

  // Main side decal centered neatly along mid-lower body.
  drawDecal(ctx, decalKey, pal, size * 0.49, size * 0.62, 1.05);

  // The user's own hand-drawn lines, inked straight onto the car body.
  if (handInk) paintHandInk(ctx, size, pal, handInk);

  // Inner comic frame stroke tracing the user's silhouette.
  traceContourCanvas(ctx, normContour, size);
  ctx.strokeStyle = INK_HEX;
  ctx.lineWidth = 18;
  ctx.lineJoin = 'round';
  ctx.stroke();

  ctx.restore(); // End contour clip

  ctx.restore();
}

/**
 * Create a single chunky cel-shaded 3D monster-truck wheel with tread blocks,
 * comic spokes, lug nuts, and black ink outlines.
 */
function buildWheelUnit({
  radius,
  width,
  baseX,
  baseY,
  baseZ,
  side,
  isFront,
  rimMat,
  accentMat,
  tireMat,
  treadMat,
  inkMat,
  hubMat,
  disposables,
}) {
  const pivot = new THREE.Group();
  pivot.name = `wheel-pivot-${isFront ? 'f' : 'r'}-${side > 0 ? 'R' : 'L'}`;
  pivot.position.set(baseX, baseY, baseZ);

  const spinMesh = new THREE.Group();
  spinMesh.name = 'wheel-spin';
  pivot.add(spinMesh);

  // Main tire rubber cylinder aligned along Z axis.
  const tireGeo = new THREE.CylinderGeometry(radius * 0.94, radius * 0.94, width, 24);
  tireGeo.rotateX(Math.PI / 2);
  disposables.geometries.push(tireGeo);

  const tireMesh = new THREE.Mesh(tireGeo, tireMat);
  tireMesh.castShadow = true;
  tireMesh.receiveShadow = true;
  spinMesh.add(tireMesh);

  // Inverted-hull ink outline around tire.
  const tireOutlineGeo = createOutlineGeometry(tireGeo, Math.max(0.018, radius * 0.068));
  disposables.geometries.push(tireOutlineGeo);
  const tireOutline = new THREE.Mesh(tireOutlineGeo, inkMat);
  spinMesh.add(tireOutline);

  // Raised sidewall rings (outer & inner).
  const sidewallGeo = new THREE.CylinderGeometry(radius * 0.78, radius * 0.78, width + 0.032, 20);
  sidewallGeo.rotateX(Math.PI / 2);
  disposables.geometries.push(sidewallGeo);
  const sidewallMesh = new THREE.Mesh(sidewallGeo, tireMat);
  spinMesh.add(sidewallMesh);

  // 14 chunky 3D tread blocks around the circumference.
  const treadCount = 14;
  const treadH = radius * 0.14;
  const treadArc = (Math.PI * 2 * radius) / treadCount;
  const treadGeo = new THREE.BoxGeometry(treadArc * 0.56, treadH, width * 0.96);
  const treadOutlineGeo = createOutlineGeometry(treadGeo, 0.012);
  disposables.geometries.push(treadGeo, treadOutlineGeo);

  for (let i = 0; i < treadCount; i++) {
    const a = (i / treadCount) * Math.PI * 2;
    const block = new THREE.Group();
    block.position.set(
      Math.cos(a) * (radius - treadH * 0.44),
      Math.sin(a) * (radius - treadH * 0.44),
      0
    );
    block.rotation.z = a - Math.PI / 2;

    const bm = new THREE.Mesh(treadGeo, treadMat);
    bm.castShadow = true;
    block.add(bm);

    const bo = new THREE.Mesh(treadOutlineGeo, inkMat);
    block.add(bo);

    spinMesh.add(block);
  }

  // Rim barrel (deep dish look on outer side).
  const rimR = radius * 0.56;
  const rimBarrelGeo = new THREE.CylinderGeometry(rimR, rimR, width + 0.042, 18);
  rimBarrelGeo.rotateX(Math.PI / 2);
  disposables.geometries.push(rimBarrelGeo);
  const rimBarrel = new THREE.Mesh(rimBarrelGeo, rimMat);
  rimBarrel.castShadow = true;
  spinMesh.add(rimBarrel);

  // Ink ring separating tire and rim on outer face.
  const inkRingGeo = new THREE.TorusGeometry(rimR * 1.01, Math.max(0.014, radius * 0.042), 6, 20);
  disposables.geometries.push(inkRingGeo);
  const outerRing = new THREE.Mesh(inkRingGeo, inkMat);
  outerRing.position.z = side * (width * 0.5 + 0.019);
  spinMesh.add(outerRing);

  // Dark recessed inner dish on outer face for comic depth.
  const dishGeo = new THREE.CylinderGeometry(rimR * 0.84, rimR * 0.84, 0.02, 16);
  dishGeo.rotateX(Math.PI / 2);
  disposables.geometries.push(dishGeo);
  const dishMat = new THREE.MeshBasicMaterial({ color: INK_COLOR });
  disposables.materials.push(dishMat);
  const dish = new THREE.Mesh(dishGeo, dishMat);
  dish.position.z = side * (width * 0.5 + 0.018);
  spinMesh.add(dish);

  // 5 comic chunky spokes.
  const spokeGeo = new THREE.BoxGeometry(rimR * 0.28, rimR * 0.9, 0.048);
  const spokeOutlineGeo = createOutlineGeometry(spokeGeo, 0.012);
  disposables.geometries.push(spokeGeo, spokeOutlineGeo);
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    const sp = new THREE.Group();
    sp.rotation.z = a;
    const m = new THREE.Mesh(spokeGeo, rimMat);
    m.position.set(0, rimR * 0.42, side * (width * 0.5 + 0.032));
    sp.add(m);
    const o = new THREE.Mesh(spokeOutlineGeo, inkMat);
    o.position.copy(m.position);
    sp.add(o);
    spinMesh.add(sp);
  }

  // Center hub cap + 5 lug nuts.
  const hubGeo = new THREE.CylinderGeometry(rimR * 0.34, rimR * 0.38, 0.075, 14);
  hubGeo.rotateX(Math.PI / 2);
  const hubOutlineGeo = createOutlineGeometry(hubGeo, 0.012);
  disposables.geometries.push(hubGeo, hubOutlineGeo);

  const hub = new THREE.Mesh(hubGeo, accentMat);
  hub.position.z = side * (width * 0.5 + 0.036);
  spinMesh.add(hub);
  const hubOut = new THREE.Mesh(hubOutlineGeo, inkMat);
  hubOut.position.copy(hub.position);
  spinMesh.add(hubOut);

  const nutGeo = new THREE.CylinderGeometry(radius * 0.045, radius * 0.045, 0.04, 6);
  nutGeo.rotateX(Math.PI / 2);
  disposables.geometries.push(nutGeo);
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2 + Math.PI / 5;
    const nut = new THREE.Mesh(nutGeo, hubMat);
    nut.position.set(
      Math.cos(a) * rimR * 0.54,
      Math.sin(a) * rimR * 0.54,
      side * (width * 0.5 + 0.056)
    );
    spinMesh.add(nut);
  }

  // Outer-side hub accent stripe on inner face so underside camera looks tidy too.
  const innerHub = new THREE.Mesh(hubGeo, hubMat);
  innerHub.position.z = -side * (width * 0.5 + 0.012);
  innerHub.scale.set(0.85, 0.85, 0.5);
  spinMesh.add(innerHub);

  return {
    pivot,
    spinMesh,
    shockMesh: null,
    isFront,
    side,
    baseX,
    baseY,
    baseZ,
    radius,
    width,
    shockBaseHeight: 0,
  };
}

/**
 * Convert a 2D finger sketch into a cel-shaded 3D monster-truck / custom vehicle rig.
 *
 * Orientation convention:
 * - Forward: +X
 * - Up: +Y
 * - Sides: +/-Z
 * - Bottom of wheels sits exactly at y = 0.
 */
export function buildVehicleFromSketch(sketchData, options = {}) {
  const safeSketch = sketchData || {};
  let activePaletteKey = options.palette && PALETTES[options.palette] ? options.palette : 'yellow';
  let activeDecalKey = options.decal || PALETTES[activePaletteKey].decal || 'bolt';
  const bodyDepth = clamp(Number.isFinite(options.depth) ? options.depth : 0.72, 0.35, 1.3);

  const disposables = {
    geometries: [],
    materials: [],
    textures: [],
  };

  // Shared per-rig materials (disposed cleanly by rig.dispose()).
  const toonGrad = createToonGradientTexture();
  disposables.textures.push(toonGrad);

  const pal = PALETTES[activePaletteKey];
  const inkMat = new THREE.MeshBasicMaterial({ color: INK_COLOR, side: THREE.BackSide });
  const inkLineMat = new THREE.LineBasicMaterial({ color: INK_COLOR });
  const bodyToonMat = new THREE.MeshToonMaterial({ color: pal.body, gradientMap: toonGrad });
  const accentToonMat = new THREE.MeshToonMaterial({ color: pal.accent, gradientMap: toonGrad });
  const rimToonMat = new THREE.MeshToonMaterial({ color: pal.rim, gradientMap: toonGrad });
  const tireToonMat = new THREE.MeshToonMaterial({ color: '#24262e', gradientMap: toonGrad });
  const treadToonMat = new THREE.MeshToonMaterial({ color: '#14161c', gradientMap: toonGrad });
  const chassisDarkMat = new THREE.MeshToonMaterial({ color: '#2d313c', gradientMap: toonGrad });
  const chromeMat = new THREE.MeshToonMaterial({ color: '#cbd5e1', gradientMap: toonGrad });
  const darkHoleMat = new THREE.MeshBasicMaterial({ color: 0x090a0d });
  const hubMat = new THREE.MeshToonMaterial({ color: '#e2e8f0', gradientMap: toonGrad });

  disposables.materials.push(
    inkMat,
    inkLineMat,
    bodyToonMat,
    accentToonMat,
    rimToonMat,
    tireToonMat,
    treadToonMat,
    chassisDarkMat,
    chromeMat,
    darkHoleMat,
    hubMat
  );

  // 1) Process 2D body contour from sketchData.
  const { points: rawContour, usedFallback, squash } = buildValidContourFromStrokes(safeSketch.bodyStrokes);
  const rawBounds = getBounds(rawContour);

  // Target length strictly within ~1.65 - 1.88 units for consistent gameplay physics.
  const targetLength = 1.78;
  const scaleFactor = targetLength / rawBounds.width;
  const rawCenterX = (rawBounds.minX + rawBounds.maxX) * 0.5;
  const rawMinY = rawBounds.minY;

  const contour = rawContour.map((p) => ({
    x: (p.x - rawCenterX) * scaleFactor,
    y: (p.y - rawMinY) * scaleFactor,
  }));
  const cBounds = getBounds(contour);

  // 2) Resolve wheel positions and radii from sketchData (or balanced auto-placement).
  const rawWheels = Array.isArray(safeSketch.wheels)
    ? safeSketch.wheels
        .filter((w) => w && Number.isFinite(w.cx) && Number.isFinite(w.cy) && Number.isFinite(w.r) && w.r > 2)
        .map((w) => ({
          x: (w.cx - rawCenterX) * scaleFactor,
          y: (-w.cy - rawMinY) * scaleFactor,
          r: Math.abs(w.r) * scaleFactor,
        }))
    : [];

  let rearW;
  let frontW;

  if (usedFallback && rawWheels.length < 2) {
    const fw = FALLBACK_WHEELS.map((w) => ({
      x: (w.cx - rawCenterX) * scaleFactor,
      y: (-w.cy - rawMinY) * scaleFactor,
      r: w.r * scaleFactor,
    }));
    rearW = fw[0];
    frontW = fw[1];
  } else if (rawWheels.length >= 2) {
    // Pick the two horizontally farthest wheels (sorted so frontX > rearX).
    let bestPair = [rawWheels[0], rawWheels[1]];
    let bestSep = -1;
    for (let i = 0; i < rawWheels.length; i++) {
      for (let j = i + 1; j < rawWheels.length; j++) {
        const sep = Math.abs(rawWheels[i].x - rawWheels[j].x);
        if (sep > bestSep) {
          bestSep = sep;
          bestPair = [rawWheels[i], rawWheels[j]];
        }
      }
    }
    bestPair.sort((a, b) => a.x - b.x);
    rearW = { ...bestPair[0] };
    frontW = { ...bestPair[1] };
  } else if (rawWheels.length === 1) {
    const r = clamp(rawWheels[0].r, 0.24, 0.42);
    rearW = { x: -cBounds.width * 0.29, y: -r * 0.25, r };
    frontW = { x: cBounds.width * 0.29, y: -r * 0.25, r };
  } else {
    const r = clamp(cBounds.width * 0.175, 0.26, 0.36);
    rearW = { x: -cBounds.width * 0.29, y: -r * 0.25, r };
    frontW = { x: cBounds.width * 0.29, y: -r * 0.25, r };
  }

  // Clamp wheel radii and horizontal span into balanced monster-truck proportions.
  const wheelRadius = clamp((rearW.r + frontW.r) * 0.5, 0.24, 0.40);
  const wheelWidth = clamp(wheelRadius * 0.90, 0.24, 0.38);

  const maxWheelX = cBounds.width * 0.44;
  rearW.x = clamp(rearW.x, -maxWheelX, -cBounds.width * 0.16);
  frontW.x = clamp(frontW.x, cBounds.width * 0.16, maxWheelX);
  if (frontW.x - rearW.x < cBounds.width * 0.42) {
    const mid = (rearW.x + frontW.x) * 0.5;
    rearW.x = clamp(mid - cBounds.width * 0.26, -maxWheelX, -0.2);
    frontW.x = clamp(mid + cBounds.width * 0.26, 0.2, maxWheelX);
  }
  const wheelBase = frontW.x - rearW.x;

  // Vertical stance: wheel bottom touches y = 0, so axleY = wheelRadius.
  // Keep underside of chassis slightly above axle center so shocks & axles shine!
  const avgWheelSketchOffset = (rearW.y + frontW.y) * 0.5; // negative if wheels drawn below body
  const desiredClearance = clamp(-avgWheelSketchOffset * 0.72, wheelRadius * 0.14, wheelRadius * 0.52);
  const chassisBaseY = wheelRadius + desiredClearance;

  // 3) Root & chassis hierarchy.
  const root = new THREE.Group();
  root.name = 'sketch-vehicle-root';

  const chassisGroup = new THREE.Group();
  chassisGroup.name = 'sketch-vehicle-chassis';
  chassisGroup.position.set(0, chassisBaseY, 0);
  root.add(chassisGroup);

  const bevelThickness = 0.05;
  const bevelSize = 0.04;
  const extrudeDepth = Math.max(0.18, bodyDepth - bevelThickness * 2);

  // Build THREE.Shape & ExtrudeGeometry wrapped in try/catch with safe fallback polygon.
  let activeContour = contour;
  let chassisGeo;

  const makeExtrude = (pts) => {
    const shape = new THREE.Shape();
    shape.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length; i++) {
      shape.lineTo(pts[i].x, pts[i].y);
    }
    shape.closePath();
    return new THREE.ExtrudeGeometry(shape, {
      depth: extrudeDepth,
      bevelEnabled: true,
      bevelThickness,
      bevelSize,
      bevelSegments: 3,
      curveSegments: 6,
    });
  };

  try {
    chassisGeo = makeExtrude(activeContour);
    if (!chassisGeo.attributes.position || chassisGeo.attributes.position.count < 12) {
      throw new Error('Degenerate extruded geometry');
    }
  } catch (_err) {
    // Ultimate safe pickup fallback.
    const fb = FALLBACK_BODY.map((p) => ({ x: p.x, y: -p.y }));
    const fbB = getBounds(fb);
    const fbScale = targetLength / fbB.width;
    const fbCx = (fbB.minX + fbB.maxX) * 0.5;
    activeContour = fb.map((p) => ({
      x: (p.x - fbCx) * fbScale,
      y: (p.y - fbB.minY) * fbScale,
    }));
    chassisGeo = makeExtrude(activeContour);
  }

  // Center chassis extrusion symmetrically around Z = 0 while preserving Y bottom = 0.
  chassisGeo.computeBoundingBox();
  const extBB = chassisGeo.boundingBox;
  const centerZ = (extBB.min.z + extBB.max.z) * 0.5;
  chassisGeo.translate(0, 0, -centerZ);
  chassisGeo.computeBoundingBox();
  chassisGeo.computeVertexNormals();

  // Remap UVs from XY bounding box so the 512x512 Comic Side-Art aligns seamlessly!
  const finalBB = chassisGeo.boundingBox;
  const spanX = Math.max(1e-4, finalBB.max.x - finalBB.min.x);
  const spanY = Math.max(1e-4, finalBB.max.y - finalBB.min.y);
  const posAttr = chassisGeo.attributes.position;
  const uvAttr = chassisGeo.attributes.uv;
  if (uvAttr) {
    for (let i = 0; i < posAttr.count; i++) {
      const u = clamp((posAttr.getX(i) - finalBB.min.x) / spanX, 0, 1);
      const v = clamp((posAttr.getY(i) - finalBB.min.y) / spanY, 0, 1);
      uvAttr.setXY(i, u, v);
    }
    uvAttr.needsUpdate = true;
  }

  const normContour = activeContour.map((p) => ({
    u: clamp((p.x - finalBB.min.x) / spanX, 0, 1),
    v: clamp((p.y - finalBB.min.y) / spanY, 0, 1),
  }));

  // Hand-drawn ink overlay (only when the contour really came from the user's strokes).
  const handInk = usedFallback || activeContour !== contour || options.handInk === false
    ? null
    : buildHandInk(
        safeSketch.bodyStrokes,
        squash,
        (x, y) => ({ x: (x - rawCenterX) * scaleFactor, y: (y - rawMinY) * scaleFactor }),
        finalBB
      );

  // 4) Comic Side-Art CanvasTexture (512x512).
  const artCanvas = document.createElement('canvas');
  artCanvas.width = 512;
  artCanvas.height = 512;
  const artCtx = artCanvas.getContext('2d');
  paintSideArtCanvas(artCtx, 512, pal, activeDecalKey, normContour, handInk);

  const sideArtTex = new THREE.CanvasTexture(artCanvas);
  sideArtTex.colorSpace = THREE.SRGBColorSpace;
  sideArtTex.wrapS = THREE.ClampToEdgeWrapping;
  sideArtTex.wrapT = THREE.ClampToEdgeWrapping;
  sideArtTex.anisotropy = 4;
  disposables.textures.push(sideArtTex);

  const sideArtMat = new THREE.MeshToonMaterial({
    map: sideArtTex,
    gradientMap: toonGrad,
  });
  disposables.materials.push(sideArtMat);
  disposables.geometries.push(chassisGeo);

  // Material group 0 = front/back caps (comic side art), group 1 = side walls/bevels (solid body toon).
  const chassisMesh = new THREE.Mesh(chassisGeo, [sideArtMat, bodyToonMat]);
  chassisMesh.name = 'chassis-body';
  chassisMesh.castShadow = true;
  chassisMesh.receiveShadow = true;
  chassisGroup.add(chassisMesh);

  // Inverted-hull black ink outline around chassis.
  const chassisOutlineGeo = createOutlineGeometry(chassisGeo, 0.032);
  disposables.geometries.push(chassisOutlineGeo);
  const chassisOutline = new THREE.Mesh(chassisOutlineGeo, inkMat);
  chassisOutline.name = 'chassis-outline';
  chassisGroup.add(chassisOutline);

  // Crisp EdgesGeometry comic crease lines.
  const chassisEdgesGeo = new THREE.EdgesGeometry(chassisGeo, 30);
  disposables.geometries.push(chassisEdgesGeo);
  const chassisEdges = new THREE.LineSegments(chassisEdgesGeo, inkLineMat);
  chassisEdges.name = 'chassis-ink-edges';
  chassisGroup.add(chassisEdges);

  // 5) Under-chassis skid frame rail connecting front & rear suspension towers.
  const frameLen = Math.max(0.9, wheelBase * 1.18);
  const frameGeo = new THREE.BoxGeometry(frameLen, 0.085, bodyDepth * 0.62);
  const frameOutGeo = createOutlineGeometry(frameGeo, 0.018);
  disposables.geometries.push(frameGeo, frameOutGeo);
  const frameMesh = new THREE.Mesh(frameGeo, chassisDarkMat);
  frameMesh.position.set((rearW.x + frontW.x) * 0.5, -0.02, 0);
  frameMesh.castShadow = true;
  chassisGroup.add(frameMesh);
  const frameOut = new THREE.Mesh(frameOutGeo, inkMat);
  frameOut.position.copy(frameMesh.position);
  chassisGroup.add(frameOut);

  // 6) Headlights (+X), Taillights (-X), Bumpers, and Exhaust Pipes.
  const activeBounds = getBounds(activeContour);
  const frontLightY = activeBounds.minY + activeBounds.height * 0.34;
  const rearLightY = activeBounds.minY + activeBounds.height * 0.38;
  const frontEdgeX = findContourEdgeX(activeContour, frontLightY, 'front');
  const rearEdgeX = findContourEdgeX(activeContour, rearLightY, 'rear');

  const bumperFrontY = activeBounds.minY + activeBounds.height * 0.14;
  const bumperRearY = activeBounds.minY + activeBounds.height * 0.16;
  const bumperFrontX = findContourEdgeX(activeContour, bumperFrontY, 'front');
  const bumperRearX = findContourEdgeX(activeContour, bumperRearY, 'rear');

  const bumperGeo = new THREE.BoxGeometry(0.11, 0.095, bodyDepth * 0.92);
  const bumperOutGeo = createOutlineGeometry(bumperGeo, 0.016);
  const skidGeo = new THREE.BoxGeometry(0.125, 0.045, bodyDepth * 0.52);
  disposables.geometries.push(bumperGeo, bumperOutGeo, skidGeo);

  const frontBumper = new THREE.Mesh(bumperGeo, chassisDarkMat);
  frontBumper.position.set(bumperFrontX + bevelSize + 0.02, bumperFrontY, 0);
  frontBumper.castShadow = true;
  chassisGroup.add(frontBumper);
  const fbOut = new THREE.Mesh(bumperOutGeo, inkMat);
  fbOut.position.copy(frontBumper.position);
  chassisGroup.add(fbOut);
  const frontSkid = new THREE.Mesh(skidGeo, accentToonMat);
  frontSkid.position.set(frontBumper.position.x + 0.015, bumperFrontY - 0.02, 0);
  chassisGroup.add(frontSkid);

  const rearBumper = new THREE.Mesh(bumperGeo, chassisDarkMat);
  rearBumper.position.set(bumperRearX - bevelSize - 0.02, bumperRearY, 0);
  rearBumper.castShadow = true;
  chassisGroup.add(rearBumper);
  const rbOut = new THREE.Mesh(bumperOutGeo, inkMat);
  rbOut.position.copy(rearBumper.position);
  chassisGroup.add(rbOut);

  // Headlights (+X).
  const headLights = [];
  const headHousingGeo = new THREE.CylinderGeometry(0.088, 0.096, 0.075, 14);
  headHousingGeo.rotateZ(Math.PI / 2);
  const headLensGeo = new THREE.CylinderGeometry(0.068, 0.068, 0.036, 14);
  headLensGeo.rotateZ(Math.PI / 2);
  const headOutGeo = createOutlineGeometry(headHousingGeo, 0.014);
  disposables.geometries.push(headHousingGeo, headLensGeo, headOutGeo);

  for (const side of [-1, 1]) {
    const lz = side * bodyDepth * 0.28;
    const housing = new THREE.Mesh(headHousingGeo, chassisDarkMat);
    housing.position.set(frontEdgeX + bevelSize + 0.015, frontLightY, lz);
    housing.castShadow = true;
    chassisGroup.add(housing);

    const hOut = new THREE.Mesh(headOutGeo, inkMat);
    hOut.position.copy(housing.position);
    chassisGroup.add(hOut);

    const lensMat = new THREE.MeshStandardMaterial({
      color: 0xfff8dc,
      emissive: 0xfff2b2,
      emissiveIntensity: 1.0,
      roughness: 0.2,
      metalness: 0.05,
    });
    disposables.materials.push(lensMat);
    const lens = new THREE.Mesh(headLensGeo, lensMat);
    lens.position.set(housing.position.x + 0.036, frontLightY, lz);
    lens.name = `headlight-${side > 0 ? 'R' : 'L'}`;
    chassisGroup.add(lens);
    headLights.push(lens);
  }

  // Taillights (-X) — brighten strongly when braking/reversing.
  const brakeLights = [];
  const tailHousingGeo = new THREE.BoxGeometry(0.06, 0.11, 0.15);
  const tailLensGeo = new THREE.BoxGeometry(0.035, 0.078, 0.118);
  const tailOutGeo = createOutlineGeometry(tailHousingGeo, 0.014);
  disposables.geometries.push(tailHousingGeo, tailLensGeo, tailOutGeo);

  for (const side of [-1, 1]) {
    const lz = side * bodyDepth * 0.28;
    const housing = new THREE.Mesh(tailHousingGeo, chassisDarkMat);
    housing.position.set(rearEdgeX - bevelSize - 0.01, rearLightY, lz);
    housing.castShadow = true;
    chassisGroup.add(housing);

    const tOut = new THREE.Mesh(tailOutGeo, inkMat);
    tOut.position.copy(housing.position);
    chassisGroup.add(tOut);

    const lensMat = new THREE.MeshStandardMaterial({
      color: 0xef4444,
      emissive: 0xff1e2d,
      emissiveIntensity: 0.45,
      roughness: 0.25,
      metalness: 0.05,
    });
    disposables.materials.push(lensMat);
    const lens = new THREE.Mesh(tailLensGeo, lensMat);
    lens.position.set(housing.position.x - 0.028, rearLightY, lz);
    lens.name = `taillight-${side > 0 ? 'R' : 'L'}`;
    chassisGroup.add(lens);
    brakeLights.push(lens);
  }

  // Twin rear exhaust pipes with Object3D outlet markers.
  const exhaustPoints = [];
  const pipeGeo = new THREE.CylinderGeometry(0.044, 0.038, 0.24, 12);
  pipeGeo.rotateZ(Math.PI / 2 - 0.14);
  const pipeOutGeo = createOutlineGeometry(pipeGeo, 0.011);
  const boreGeo = new THREE.CylinderGeometry(0.032, 0.032, 0.03, 10);
  boreGeo.rotateZ(Math.PI / 2 - 0.14);
  disposables.geometries.push(pipeGeo, pipeOutGeo, boreGeo);

  for (const side of [-1, 1]) {
    const ez = side * bodyDepth * 0.22;
    const ey = Math.max(-0.04, bumperRearY - 0.05);
    const ex = bumperRearX - bevelSize - 0.08;

    const pipe = new THREE.Mesh(pipeGeo, chromeMat);
    pipe.position.set(ex, ey, ez);
    pipe.castShadow = true;
    chassisGroup.add(pipe);

    const pOut = new THREE.Mesh(pipeOutGeo, inkMat);
    pOut.position.copy(pipe.position);
    chassisGroup.add(pOut);

    const bore = new THREE.Mesh(boreGeo, darkHoleMat);
    bore.position.set(ex - 0.116, ey + 0.017, ez);
    chassisGroup.add(bore);

    const outlet = new THREE.Object3D();
    outlet.name = `exhaust-tip-${side > 0 ? 'R' : 'L'}`;
    outlet.position.set(ex - 0.165, ey + 0.024, ez);
    chassisGroup.add(outlet);
    exhaustPoints.push(outlet);
  }

  // Subtle roof visor / light-bar accent if cabin band is well defined.
  const cabBand = sampleContourBandY(activeContour, -activeBounds.width * 0.12, activeBounds.width * 0.14);
  if (cabBand.top > activeBounds.minY + activeBounds.height * 0.52) {
    const barGeo = new THREE.BoxGeometry(0.09, 0.055, bodyDepth * 0.54);
    const barOutGeo = createOutlineGeometry(barGeo, 0.012);
    const roofLampGeo = new THREE.BoxGeometry(0.04, 0.032, 0.075);
    disposables.geometries.push(barGeo, barOutGeo, roofLampGeo);

    const bar = new THREE.Mesh(barGeo, chassisDarkMat);
    bar.position.set(activeBounds.width * 0.09, cabBand.top + bevelSize + 0.035, 0);
    bar.castShadow = true;
    chassisGroup.add(bar);
    const bOut = new THREE.Mesh(barOutGeo, inkMat);
    bOut.position.copy(bar.position);
    chassisGroup.add(bOut);

    const roofGlowMat = new THREE.MeshStandardMaterial({
      color: 0xfef08a,
      emissive: 0xfde047,
      emissiveIntensity: 0.7,
      roughness: 0.2,
    });
    disposables.materials.push(roofGlowMat);
    for (let i = -1; i <= 1; i++) {
      const lamp = new THREE.Mesh(roofLampGeo, roofGlowMat);
      lamp.position.set(bar.position.x + 0.038, bar.position.y, i * bodyDepth * 0.16);
      chassisGroup.add(lamp);
      headLights.push(lamp);
    }
  }

  // 7) Wheels (4x), Solid Axles, and Coilover Suspension Shocks.
  const wheelSideOffset = bodyDepth * 0.5 + wheelWidth * 0.42;
  const wheels = [];
  const axlesGroup = new THREE.Group();
  axlesGroup.name = 'axles-group';
  root.add(axlesGroup);

  const axleLen = wheelSideOffset * 2;
  const axleGeo = new THREE.CylinderGeometry(0.046, 0.046, axleLen, 10);
  axleGeo.rotateX(Math.PI / 2);
  const axleOutGeo = createOutlineGeometry(axleGeo, 0.013);
  const diffGeo = new THREE.SphereGeometry(0.092, 12, 10);
  const diffOutGeo = createOutlineGeometry(diffGeo, 0.014);
  disposables.geometries.push(axleGeo, axleOutGeo, diffGeo, diffOutGeo);

  const shockRodGeo = new THREE.CylinderGeometry(0.022, 0.022, 1, 8);
  const shockCoilGeo = new THREE.TorusGeometry(0.048, 0.016, 6, 12);
  shockCoilGeo.rotateX(Math.PI / 2);
  const shockTopGeo = new THREE.CylinderGeometry(0.056, 0.056, 0.18, 10);
  const shockTopOutGeo = createOutlineGeometry(shockTopGeo, 0.011);
  disposables.geometries.push(shockRodGeo, shockCoilGeo, shockTopGeo, shockTopOutGeo);

  const positions = [
    { x: rearW.x, isFront: false },
    { x: frontW.x, isFront: true },
  ];

  for (const pos of positions) {
    // Solid axle beam spanning left-to-right wheels.
    const axleBeam = new THREE.Group();
    axleBeam.position.set(pos.x, wheelRadius, 0);
    const aMesh = new THREE.Mesh(axleGeo, chassisDarkMat);
    aMesh.castShadow = true;
    axleBeam.add(aMesh);
    const aOut = new THREE.Mesh(axleOutGeo, inkMat);
    axleBeam.add(aOut);
    const diff = new THREE.Mesh(diffGeo, chassisDarkMat);
    diff.castShadow = true;
    axleBeam.add(diff);
    const dOut = new THREE.Mesh(diffOutGeo, inkMat);
    axleBeam.add(dOut);
    axlesGroup.add(axleBeam);

    for (const side of [-1, 1]) {
      const wz = side * wheelSideOffset;
      const wUnit = buildWheelUnit({
        radius: wheelRadius,
        width: wheelWidth,
        baseX: pos.x,
        baseY: wheelRadius,
        baseZ: wz,
        side,
        isFront: pos.isFront,
        rimMat: rimToonMat,
        accentMat: accentToonMat,
        tireMat: tireToonMat,
        treadMat: treadToonMat,
        inkMat,
        hubMat,
        disposables,
      });

      // Coilover shock strut connecting axle side to underside of chassis.
      const shockBaseZ = side * (bodyDepth * 0.34);
      const shockHeight = Math.max(0.24, chassisBaseY - wheelRadius + 0.12);
      const shockGroup = new THREE.Group();
      shockGroup.position.set(pos.x, wheelRadius, shockBaseZ);
      // Slight inward lean for authentic monster truck stance.
      shockGroup.rotation.x = -side * 0.14;

      const rod = new THREE.Mesh(shockRodGeo, chromeMat);
      rod.scale.y = shockHeight;
      rod.position.y = shockHeight * 0.5;
      shockGroup.add(rod);

      const upperBody = new THREE.Mesh(shockTopGeo, accentToonMat);
      upperBody.position.y = shockHeight * 0.78;
      upperBody.castShadow = true;
      shockGroup.add(upperBody);

      const upperOut = new THREE.Mesh(shockTopOutGeo, inkMat);
      upperOut.position.copy(upperBody.position);
      shockGroup.add(upperOut);

      const coilCount = 4;
      for (let c = 0; c < coilCount; c++) {
        const coil = new THREE.Mesh(shockCoilGeo, accentToonMat);
        coil.position.y = shockHeight * (0.28 + (c * 0.42) / (coilCount - 1));
        shockGroup.add(coil);
      }

      axlesGroup.add(shockGroup);
      wUnit.shockMesh = shockGroup;
      wUnit.shockBaseHeight = shockHeight;

      root.add(wUnit.pivot);
      wheels.push(wUnit);
    }
  }

  // Overall dimensions metadata for physics & camera framing.
  const totalWidth = wheelSideOffset * 2 + wheelWidth;
  const totalHeight = chassisBaseY + finalBB.max.y + 0.08;
  const dimensions = {
    length: spanX,
    height: totalHeight,
    width: totalWidth,
    wheelRadius,
    wheelBase,
    chassisBaseY,
  };

  root.userData.inflateZ = 1;
  root.userData.inflateY = 1;
  root.userData.inflateBounce = 0;

  /**
   * Smoothly inflate vehicle from flat 2D sketch (t=0, Z scale 0.04) to chunky 3D (t=1).
   * Handles both linear t in [0..1] (with easeOutBack pop) and pre-eased overshoot t > 1.
   */
  function setInflation(rawT) {
    const val = Number.isFinite(rawT) ? rawT : 1;
    let zScale;
    let yBounce = 0;
    if (val === 1) {
      zScale = 1;
    } else if (val <= 0) {
      zScale = 0.04;
    } else if (val > 1) {
      // Respect externally computed elastic overshoot curves.
      zScale = clamp(val, 0.04, 1.28);
      yBounce = (zScale - 1) * 0.14;
    } else {
      zScale = Math.max(0.04, 0.04 + 0.96 * easeOutBack(val));
      yBounce = Math.sin(val * Math.PI) * 0.09 * (1 - val * 0.45);
    }

    const yScale = 1 + (zScale - 1) * 0.08;
    root.userData.inflateZ = zScale;
    root.userData.inflateY = yScale;
    root.userData.inflateBounce = yBounce;

    chassisGroup.scale.set(1, yScale, zScale);
    chassisGroup.position.y = chassisBaseY + yBounce;

    axlesGroup.scale.set(1, 1, zScale);

    for (let i = 0; i < wheels.length; i++) {
      const w = wheels[i];
      w.pivot.scale.set(1, 1, zScale);
      w.pivot.position.z = w.side * wheelSideOffset * zScale;
    }
  }

  /**
   * Swap color palette and/or comic decal live without rebuilding geometry.
   */
  function setPalette(paletteKey, decalKey) {
    if (paletteKey && PALETTES[paletteKey]) {
      activePaletteKey = paletteKey;
      if (!decalKey) {
        activeDecalKey = PALETTES[paletteKey].decal || activeDecalKey;
      }
    }
    if (decalKey) {
      activeDecalKey = decalKey;
    }
    const nextPal = PALETTES[activePaletteKey];
    bodyToonMat.color.set(nextPal.body);
    accentToonMat.color.set(nextPal.accent);
    rimToonMat.color.set(nextPal.rim);
    paintSideArtCanvas(artCtx, 512, nextPal, activeDecalKey, normContour, handInk);
    sideArtTex.needsUpdate = true;
  }

  /**
   * Cleanly free all Three.js geometries, materials, and textures owned by this rig.
   */
  function dispose() {
    for (const g of disposables.geometries) g.dispose();
    for (const m of disposables.materials) m.dispose();
    for (const t of disposables.textures) t.dispose();
    disposables.geometries.length = 0;
    disposables.materials.length = 0;
    disposables.textures.length = 0;
  }

  return {
    root,
    chassisGroup,
    sideArtCanvas: artCanvas,
    handDrawn: Boolean(handInk),
    wheels,
    brakeLights,
    headLights,
    exhaustPoints,
    dimensions,
    setInflation,
    setPalette,
    dispose,
  };
}
