// Valoria Online v4 — HD Pixel-Art Toolkit
// Raster buffers with lit primitives (sphere / cylinder / bevel), hue-shifted colour ramps,
// selective outlines, value-noise textures and long diagonal cast shadows.

export const LIGHT = (() => {
  const l = [-0.5, -0.68, 0.58];
  const n = Math.hypot(l[0], l[1], l[2]);
  return [l[0] / n, l[1] / n, l[2] / n];
})();

export const BAYER4 = [
  [0, 8, 2, 10],
  [12, 4, 14, 6],
  [3, 11, 1, 9],
  [15, 7, 13, 5]
];

const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);

export function hexToRgb(hex) {
  if (Array.isArray(hex)) return hex;
  const m = /^#?([\da-f]{2})([\da-f]{2})([\da-f]{2})/i.exec(hex || '');
  return m ? [parseInt(m[1], 16), parseInt(m[2], 16), parseInt(m[3], 16)] : [128, 128, 128];
}

export function rgbToHex([r, g, b]) {
  const h = (v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0');
  return `#${h(r)}${h(g)}${h(b)}`;
}

export function rgbToHsl([r, g, b]) {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  let h = 0, s = 0;
  const l = (max + min) / 2;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h *= 60;
  }
  return [h, s, l];
}

export function hslToRgb(h, s, l) {
  h = ((h % 360) + 360) % 360 / 360;
  if (s === 0) return [l * 255, l * 255, l * 255];
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  const f = (t) => {
    if (t < 0) t += 1;
    if (t > 1) t -= 1;
    if (t < 1 / 6) return p + (q - p) * 6 * t;
    if (t < 1 / 2) return q;
    if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
    return p;
  };
  return [Math.round(f(h + 1 / 3) * 255), Math.round(f(h) * 255), Math.round(f(h - 1 / 3) * 255)];
}

function shiftHue(h, target, amt) {
  const d = ((target - h + 540) % 360) - 180;
  const step = Math.sign(d) * Math.min(Math.abs(d), amt);
  return (h + step + 360) % 360;
}

// 5-step hue-shifted ramp: [deep shadow, shadow, base, light, highlight]
// Shadows drift toward blue-violet, highlights toward warm yellow (classic pixel-art palettes).
const rampCache = new Map();
export function ramp(hex, opts = {}) {
  const key = `${hex}|${opts.step || ''}|${opts.warm ?? ''}`;
  if (rampCache.has(key)) return rampCache.get(key);
  const [h, s, l] = rgbToHsl(hexToRgb(hex));
  const step = opts.step ?? 0.105;
  const warm = opts.warm ?? 1;
  const out = [];
  for (let i = 0; i < 5; i++) {
    const t = i - 2;
    let nh = h, ns = s, nl = l + t * step;
    if (t < 0) { nh = shiftHue(h, 250, -t * 11 * warm); ns = Math.min(1, s + -t * 0.06); nl = l + t * step * 1.08; }
    if (t > 0) { nh = shiftHue(h, 52, t * 9 * warm); ns = Math.max(0, s - t * 0.05); }
    out.push(hslToRgb(nh, ns, Math.max(0.03, Math.min(0.97, nl))));
  }
  rampCache.set(key, out);
  return out;
}

export function darken(rgb, amt = 0.35) {
  const [h, s, l] = rgbToHsl(rgb);
  return hslToRgb(shiftHue(h, 255, 18), Math.min(1, s + 0.12), Math.max(0.03, l * amt));
}

export function lighten(rgb, amt = 0.25) {
  const [h, s, l] = rgbToHsl(rgb);
  return hslToRgb(shiftHue(h, 52, 10), Math.max(0, s - 0.05), Math.min(0.97, l + amt));
}

export function mix(a, b, t) {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

// ----------------------------------------------------------------------------
// Deterministic hash + value noise
// ----------------------------------------------------------------------------
export function hash2(x, y, seed = 0) {
  let h = (x | 0) * 374761393 + (y | 0) * 668265263 + (seed | 0) * 2147483647;
  h = (h ^ (h >>> 13)) * 1274126177;
  h = h ^ (h >>> 16);
  return (h >>> 0) / 4294967296;
}

export function rng(seed) {
  let s = (seed >>> 0) || 1;
  return () => {
    s ^= s << 13; s >>>= 0;
    s ^= s >>> 17;
    s ^= s << 5; s >>>= 0;
    return s / 4294967296;
  };
}

const smooth = (t) => t * t * (3 - 2 * t);
export function vnoise(x, y, seed = 0, period = 0) {
  const ix = Math.floor(x), iy = Math.floor(y);
  const fx = x - ix, fy = y - iy;
  const wrap = (v) => (period ? ((v % period) + period) % period : v);
  const a = hash2(wrap(ix), wrap(iy), seed);
  const b = hash2(wrap(ix + 1), wrap(iy), seed);
  const c = hash2(wrap(ix), wrap(iy + 1), seed);
  const d = hash2(wrap(ix + 1), wrap(iy + 1), seed);
  const u = smooth(fx), v = smooth(fy);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

export function fbm(x, y, oct = 3, seed = 0, period = 0) {
  let sum = 0, amp = 0.5, norm = 0, f = 1;
  for (let i = 0; i < oct; i++) {
    sum += vnoise(x * f, y * f, seed + i * 31, period ? period * f : 0) * amp;
    norm += amp;
    amp *= 0.5;
    f *= 2;
  }
  return sum / norm;
}

export function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.ceil(w));
  c.height = Math.max(1, Math.ceil(h));
  return c;
}

// ----------------------------------------------------------------------------
// PixelCanvas — integer RGBA raster with design-space scaling (k)
// All primitive coordinates are multiplied by k so bosses can be rendered at
// higher fidelity while keeping crisp 1px outlines.
// ----------------------------------------------------------------------------
export class PixelCanvas {
  constructor(w, h, k = 1) {
    this.k = k;
    this.w = Math.ceil(w * k);
    this.h = Math.ceil(h * k);
    this.data = new Uint8ClampedArray(this.w * this.h * 4);
    this.clip = null;
  }

  idx(x, y) { return (y * this.w + x) * 4; }

  set(x, y, rgb, a = 255) {
    x |= 0; y |= 0;
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return;
    if (this.clip && !this.clip(x, y)) return;
    const i = (y * this.w + x) * 4;
    if (a >= 255) {
      this.data[i] = rgb[0]; this.data[i + 1] = rgb[1]; this.data[i + 2] = rgb[2]; this.data[i + 3] = 255;
    } else {
      const sa = a / 255;
      const da = this.data[i + 3] / 255;
      const oa = sa + da * (1 - sa);
      if (oa <= 0) return;
      this.data[i] = (rgb[0] * sa + this.data[i] * da * (1 - sa)) / oa;
      this.data[i + 1] = (rgb[1] * sa + this.data[i + 1] * da * (1 - sa)) / oa;
      this.data[i + 2] = (rgb[2] * sa + this.data[i + 2] * da * (1 - sa)) / oa;
      this.data[i + 3] = oa * 255;
    }
  }

  get(x, y) {
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return null;
    const i = (y * this.w + x) * 4;
    if (this.data[i + 3] === 0) return null;
    return [this.data[i], this.data[i + 1], this.data[i + 2], this.data[i + 3]];
  }

  alpha(x, y) {
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return 0;
    return this.data[(y * this.w + x) * 4 + 3];
  }

  // Design-space pixel (scaled block)
  px(x, y, rgb, a = 255) {
    const k = this.k;
    if (k === 1) { this.set(x, y, rgb, a); return; }
    const x0 = Math.round(x * k), y0 = Math.round(y * k);
    const x1 = Math.round((x + 1) * k), y1 = Math.round((y + 1) * k);
    for (let yy = y0; yy < y1; yy++) for (let xx = x0; xx < x1; xx++) this.set(xx, yy, rgb, a);
  }

  rect(x, y, w, h, rgb, a = 255) {
    const k = this.k;
    const x0 = Math.round(x * k), y0 = Math.round(y * k);
    const x1 = Math.round((x + w) * k), y1 = Math.round((y + h) * k);
    for (let yy = y0; yy < y1; yy++) for (let xx = x0; xx < x1; xx++) this.set(xx, yy, rgb, a);
  }

  // Shaded box: vertical gradient + bevel highlight (top/left) and shade (bottom/right)
  box(x, y, w, h, rmp, opts = {}) {
    const k = this.k;
    const x0 = Math.round(x * k), y0 = Math.round(y * k);
    const x1 = Math.round((x + w) * k), y1 = Math.round((y + h) * k);
    const r = Math.round((opts.round || 0) * k);
    const lo = opts.lo ?? 1, hi = opts.hi ?? 3, base = opts.base ?? 2;
    const H = Math.max(1, y1 - y0), W = Math.max(1, x1 - x0);
    for (let yy = y0; yy < y1; yy++) {
      for (let xx = x0; xx < x1; xx++) {
        if (r > 0) {
          const cx = xx < x0 + r ? x0 + r : xx >= x1 - r ? x1 - r - 1 : xx;
          const cy = yy < y0 + r ? y0 + r : yy >= y1 - r ? y1 - r - 1 : yy;
          if ((xx - cx) ** 2 + (yy - cy) ** 2 > r * r + 0.5) continue;
        }
        let lvl = base;
        const ty = (yy - y0) / H;
        if (opts.grad) lvl = ty < 0.33 ? Math.min(4, base + 1) : ty > 0.75 ? Math.max(0, base - 1) : base;
        if (opts.bevel !== false) {
          if (yy === y0 || (xx === x0 && W > 2)) lvl = hi;
          if (yy === y1 - 1 || (xx === x1 - 1 && W > 2)) lvl = lo;
          if (yy === y0 && xx === x0) lvl = Math.min(4, hi + 1);
        }
        if (opts.dither && (BAYER4[yy & 3][xx & 3] < 3)) lvl = Math.max(0, lvl - 1);
        this.set(xx, yy, rmp[lvl]);
      }
    }
  }

  fillEllipse(cx, cy, rx, ry, rgb, a = 255) {
    const k = this.k;
    const CX = cx * k, CY = cy * k, RX = rx * k, RY = ry * k;
    for (let yy = Math.floor(CY - RY); yy <= Math.ceil(CY + RY); yy++) {
      for (let xx = Math.floor(CX - RX); xx <= Math.ceil(CX + RX); xx++) {
        const u = (xx + 0.5 - CX) / RX, v = (yy + 0.5 - CY) / RY;
        if (u * u + v * v <= 1) this.set(xx, yy, rgb, a);
      }
    }
  }

  // Lit ellipsoid (sphere-normal shading against LIGHT) — the workhorse for organic shapes
  ball(cx, cy, rx, ry, rmp, opts = {}) {
    const k = this.k;
    const CX = cx * k, CY = cy * k, RX = Math.max(0.5, rx * k), RY = Math.max(0.5, ry * k);
    const bias = opts.bias || 0;
    const dith = opts.dither ?? 0.06;
    const spec = opts.spec !== false;
    const rim = opts.rim !== false;
    const t0 = opts.t0 ?? 0.02, t1 = opts.t1 ?? 0.33, t2 = opts.t2 ?? 0.62, t3 = opts.t3 ?? 0.86;
    for (let yy = Math.floor(CY - RY); yy <= Math.ceil(CY + RY); yy++) {
      for (let xx = Math.floor(CX - RX); xx <= Math.ceil(CX + RX); xx++) {
        const u = (xx + 0.5 - CX) / RX, v = (yy + 0.5 - CY) / RY;
        const d2 = u * u + v * v;
        if (d2 > 1) continue;
        if (opts.clipFn && !opts.clipFn(u, v, xx, yy)) continue;
        const z = Math.sqrt(1 - d2);
        let b = u * LIGHT[0] + v * LIGHT[1] + z * LIGHT[2] + bias;
        b += ((BAYER4[yy & 3][xx & 3] / 16) - 0.5) * dith;
        let lvl = b < t0 ? 0 : b < t1 ? 1 : b < t2 ? 2 : b < t3 ? 3 : 4;
        if (!spec && lvl === 4) lvl = 3;
        if (rim && lvl === 0 && v > 0.55) lvl = 1;
        this.set(xx, yy, rmp[lvl], opts.alpha ?? 255);
      }
    }
  }

  // Vertical cylinder (limbs, trunks, pillars): horizontal normal sweep
  cyl(x, y, w, h, rmp, opts = {}) {
    const k = this.k;
    const x0 = Math.round(x * k), y0 = Math.round(y * k);
    const x1 = Math.round((x + w) * k), y1 = Math.round((y + h) * k);
    const W = Math.max(1, x1 - x0);
    const bias = opts.bias || 0;
    for (let xx = x0; xx < x1; xx++) {
      const u = ((xx + 0.5 - x0) / W) * 2 - 1;
      const z = Math.sqrt(Math.max(0, 1 - u * u));
      let b = u * LIGHT[0] + z * LIGHT[2] + 0.12 + bias;
      for (let yy = y0; yy < y1; yy++) {
        const bb = b + ((BAYER4[yy & 3][xx & 3] / 16) - 0.5) * 0.05 - (opts.vfade ? ((yy - y0) / (y1 - y0)) * opts.vfade : 0);
        const lvl = bb < 0.08 ? 0 : bb < 0.36 ? 1 : bb < 0.64 ? 2 : bb < 0.86 ? 3 : 4;
        this.set(xx, yy, rmp[Math.min(opts.maxLvl ?? 4, lvl)]);
      }
    }
  }

  // Scanline polygon fill (design-space points)
  poly(pts, rgbOrFn, a = 255) {
    const k = this.k;
    const P = pts.map(([x, y]) => [x * k, y * k]);
    let minY = Infinity, maxY = -Infinity;
    for (const [, y] of P) { minY = Math.min(minY, y); maxY = Math.max(maxY, y); }
    for (let yy = Math.floor(minY); yy <= Math.ceil(maxY); yy++) {
      const sy = yy + 0.5;
      const xs = [];
      for (let i = 0; i < P.length; i++) {
        const [ax, ay] = P[i];
        const [bx, by] = P[(i + 1) % P.length];
        if ((ay <= sy && by > sy) || (by <= sy && ay > sy)) {
          xs.push(ax + ((sy - ay) / (by - ay)) * (bx - ax));
        }
      }
      xs.sort((p, q) => p - q);
      for (let i = 0; i + 1 < xs.length; i += 2) {
        for (let xx = Math.round(xs[i]); xx < Math.round(xs[i + 1]); xx++) {
          if (typeof rgbOrFn === 'function') {
            const c = rgbOrFn(xx, yy);
            if (c) this.set(xx, yy, c, a);
          } else this.set(xx, yy, rgbOrFn, a);
        }
      }
    }
  }

  // Thick line (design space); fn variant allows per-pixel colouring along the line (t in 0..1)
  line(x0, y0, x1, y1, rgbOrFn, th = 1, a = 255) {
    const k = this.k;
    const X0 = x0 * k, Y0 = y0 * k, X1 = x1 * k, Y1 = y1 * k;
    const len = Math.max(1, Math.ceil(Math.hypot(X1 - X0, Y1 - Y0) * 1.5));
    const T = Math.max(1, th * k);
    const r = (T - 1) / 2;
    for (let i = 0; i <= len; i++) {
      const t = i / len;
      const cx = X0 + (X1 - X0) * t, cy = Y0 + (Y1 - Y0) * t;
      const col = typeof rgbOrFn === 'function' ? rgbOrFn(t) : rgbOrFn;
      if (!col) continue;
      if (T <= 1.01) { this.set(Math.floor(cx), Math.floor(cy), col, a); continue; }
      for (let yy = Math.floor(cy - r); yy <= Math.floor(cy + r); yy++) {
        for (let xx = Math.floor(cx - r); xx <= Math.floor(cx + r); xx++) {
          if ((xx + 0.5 - cx) ** 2 + (yy + 0.5 - cy) ** 2 <= (r + 0.55) ** 2) this.set(xx, yy, col, a);
        }
      }
    }
  }

  // Selective outline: transparent pixels touching opaque ones become a dark,
  // saturated version of the neighbour colour (no flat black — premium look).
  outline(opts = {}) {
    const { w, h, data } = this;
    const out = new Uint8ClampedArray(data);
    const fixed = opts.color ? hexToRgb(opts.color) : null;
    const amt = opts.amt ?? 0.32;
    const cache = new Map();
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4;
        if (data[i + 3] > 40) continue;
        let ni = -1;
        if (y + 1 < h && data[i + w * 4 + 3] > 40) ni = i + w * 4;
        else if (x > 0 && data[i - 4 + 3] > 40) ni = i - 4;
        else if (x + 1 < w && data[i + 4 + 3] > 40) ni = i + 4;
        else if (y > 0 && data[i - w * 4 + 3] > 40) ni = i - w * 4;
        if (ni < 0) continue;
        let c = fixed;
        if (!c) {
          const key = (data[ni] >> 3) << 10 | (data[ni + 1] >> 3) << 5 | (data[ni + 2] >> 3);
          c = cache.get(key);
          if (!c) { c = darken([data[ni], data[ni + 1], data[ni + 2]], amt); cache.set(key, c); }
        }
        out[i] = c[0]; out[i + 1] = c[1]; out[i + 2] = c[2]; out[i + 3] = opts.alpha ?? 255;
      }
    }
    this.data = out;
    return this;
  }

  // Darken the outermost opaque pixels on the bottom/right edges (form shadow line)
  innerShade(amt = 0.78) {
    const { w, h, data } = this;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4;
        if (data[i + 3] < 200) continue;
        const below = y + 1 < h ? data[i + w * 4 + 3] : 0;
        const right = x + 1 < w ? data[i + 4 + 3] : 0;
        if (below < 40 || right < 40) {
          data[i] *= amt; data[i + 1] *= amt; data[i + 2] *= amt * 1.04;
        }
      }
    }
    return this;
  }

  toCanvas() {
    const c = makeCanvas(this.w, this.h);
    const ctx = c.getContext('2d');
    ctx.putImageData(new ImageData(this.data, this.w, this.h), 0, 0);
    return c;
  }
}

export function flipCanvasX(src) {
  const c = makeCanvas(src.width, src.height);
  const ctx = c.getContext('2d');
  ctx.translate(src.width, 0);
  ctx.scale(-1, 1);
  ctx.drawImage(src, 0, 0);
  return c;
}

// ----------------------------------------------------------------------------
// Long diagonal cast shadow (sun from upper-right → shadows fall lower-left)
// Returns { canvas, ox, oy } where (ox, oy) is the shadow canvas top-left
// relative to the sprite's bottom-centre anchor.
// ----------------------------------------------------------------------------
export const SHADOW_DIR = { x: -0.62, y: 0.36 };

export function makeLongShadow(src, baseY, opts = {}) {
  const w = src.width, h = src.height;
  const sctx = src.getContext('2d', { willReadFrequently: true });
  const data = sctx.getImageData(0, 0, w, h).data;
  const sx = opts.sx ?? SHADOW_DIR.x;
  const sy = opts.sy ?? SHADOW_DIR.y;
  const maxH = opts.maxH ?? baseY;
  const minX = Math.floor(Math.min(0, sx * maxH)) - 2;
  const maxX = Math.ceil(w + Math.max(0, -sx * 0)) + 2;
  const minY = Math.floor(Math.min(0, baseY - 4)) - 2;
  const maxY = Math.ceil(baseY + Math.max(4, sy * maxH)) + 4;
  const SW = maxX - minX, SH = maxY - minY;
  const out = new Uint8ClampedArray(SW * SH * 4);
  const plot = (x, y) => {
    const X = Math.round(x) - minX, Y = Math.round(y) - minY;
    if (X < 0 || Y < 0 || X >= SW || Y >= SH) return;
    const i = (Y * SW + X) * 4;
    out[i] = 0; out[i + 1] = 0; out[i + 2] = 0; out[i + 3] = 255;
  };
  const footDepth = opts.footDepth ?? 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (data[(y * w + x) * 4 + 3] < 60) continue;
      const hgt = Math.max(0, baseY - footDepth - y);
      const X = x + hgt * sx;
      const Y = baseY - footDepth + hgt * sy + (y > baseY - footDepth ? (y - (baseY - footDepth)) * 0.5 : 0);
      plot(X, Y);
      plot(X + 1, Y);
    }
  }
  const c = makeCanvas(SW, SH);
  c.getContext('2d').putImageData(new ImageData(out, SW, SH), 0, 0);
  return { canvas: c, ox: minX - w / 2, oy: minY - baseY };
}

// Simple glow sprite (radial gradient) cached by colour+radius
const glowCache = new Map();
export function glowSprite(color, radius) {
  const key = `${color}_${radius}`;
  if (glowCache.has(key)) return glowCache.get(key);
  const c = makeCanvas(radius * 2, radius * 2);
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(radius, radius, 0, radius, radius, radius);
  const [r, gg, b] = hexToRgb(color);
  g.addColorStop(0, `rgba(${r},${gg},${b},0.85)`);
  g.addColorStop(0.35, `rgba(${r},${gg},${b},0.38)`);
  g.addColorStop(1, `rgba(${r},${gg},${b},0)`);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, radius * 2, radius * 2);
  glowCache.set(key, c);
  return c;
}
