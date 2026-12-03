/**
 * Thai-aware text fitting (offline replacement for `@remotion/layout-utils` fitText/measureText,
 * which is NOT installed in this studio and must not be `npm install`ed).
 *
 * - Measures with a canvas 2D context (Remotion renders in Chromium, so it is always available at render time).
 * - Wraps on Thai word boundaries via Intl.Segmenter('th'), never mid-word.
 * - Falls back to a conservative width heuristic if no canvas (e.g. unit tests / SSR).
 *
 * IMPORTANT: web fonts must already be loaded when measuring (ThaiFontLoader blocks the first frame with delayRender).
 */

export interface FitTextOptions {
  text: string;
  /** Max line width in px */
  maxWidth: number;
  /** Max lines allowed (default 2) */
  maxLines?: number;
  fontFamily: string;
  fontWeight?: number | string;
  /** Smallest acceptable font size (default 28) */
  minSize?: number;
  /** Largest font size to try (default 96) */
  maxSize?: number;
  /** Optional box height cap: fontSize*lineHeight*lines must fit (default: no cap) */
  maxHeight?: number;
  /** Line height multiplier used for the height cap (default 1.4 — Thai needs >= 1.35) */
  lineHeight?: number;
}

export interface FitTextResult {
  fontSize: number;
  lines: string[];
  /** True if even `minSize` overflows maxLines/maxHeight (caller may shorten the text) */
  overflow: boolean;
}

type SegmenterLike = { segment(s: string): Iterable<{ segment: string }> };

let _ctx: CanvasRenderingContext2D | null | undefined;
function getCtx(): CanvasRenderingContext2D | null {
  if (_ctx !== undefined) return _ctx;
  try {
    if (typeof document !== 'undefined') {
      _ctx = document.createElement('canvas').getContext('2d');
    } else {
      _ctx = null;
    }
  } catch {
    _ctx = null;
  }
  return _ctx;
}

function words(text: string): string[] {
  const I = Intl as unknown as { Segmenter?: new (l: string, o?: { granularity: 'word' }) => SegmenterLike };
  if (typeof I.Segmenter === 'function') {
    const out: string[] = [];
    for (const part of new I.Segmenter('th', { granularity: 'word' }).segment(text)) out.push(part.segment);
    return out;
  }
  return text.split(/(\s+)/).filter(Boolean);
}

function widthOf(s: string, size: number, family: string, weight: number | string): number {
  const ctx = getCtx();
  if (ctx) {
    ctx.font = `${weight} ${size}px ${family}`;
    return ctx.measureText(s).width;
  }
  return s.length * size * 0.58; // conservative Thai/Latin average
}

/** Greedy wrap on word boundaries. */
export function wrapThai(text: string, size: number, maxWidth: number, family: string, weight: number | string = 700): string[] {
  const lines: string[] = [];
  let cur = '';
  for (const w of words(text)) {
    const test = cur + w;
    if (cur && widthOf(test.trimEnd(), size, family, weight) > maxWidth) {
      lines.push(cur.trimEnd());
      cur = w.trimStart();
    } else {
      cur = test;
    }
  }
  if (cur.trim()) lines.push(cur.trimEnd());
  return lines;
}

export function fitThaiText(o: FitTextOptions): FitTextResult {
  const maxLines = o.maxLines ?? 2;
  const weight = o.fontWeight ?? 700;
  const lh = o.lineHeight ?? 1.4;
  const minSize = o.minSize ?? 28;
  let lo = minSize;
  let hi = Math.max(minSize, o.maxSize ?? 96);
  let best: FitTextResult | null = null;

  const fits = (size: number) => {
    const lines = wrapThai(o.text, size, o.maxWidth, o.fontFamily, weight);
    // a single unbreakable word wider than the box also counts as overflow
    const widest = Math.max(0, ...lines.map((l) => widthOf(l, size, o.fontFamily, weight)));
    const okW = widest <= o.maxWidth * 1.001;
    const okLines = lines.length <= maxLines;
    const okH = o.maxHeight == null || lines.length * size * lh <= o.maxHeight;
    return { ok: okW && okLines && okH, lines };
  };

  while (lo <= hi) {
    const mid = Math.floor((lo + hi) / 2);
    const r = fits(mid);
    if (r.ok) {
      best = { fontSize: mid, lines: r.lines, overflow: false };
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  if (best) return best;
  const r = fits(minSize);
  return { fontSize: minSize, lines: r.lines, overflow: true };
}
