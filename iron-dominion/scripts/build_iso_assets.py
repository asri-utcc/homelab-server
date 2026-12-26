#!/usr/bin/env python3
"""Build grounded isometric assets for the Iron Dominion iso renderer.

1. Crops every sprite in public/assets/sprites to its opaque bounds and finds its
   ground anchor (footprint centre for buildings/ore, hooves/feet for units,
   trunk base for trees) plus the pixel width of its base, so the renderer can
   scale each sprite to its real footprint and plant it on the terrain.
2. Bakes a soft blurred silhouette per sprite for the cast shadow.
3. Downloads CC0 Poly Haven ground textures and stores PC (1024) + mobile (512) WebP.

Usage: python3 scripts/build_iso_assets.py [--skip-ground]
"""
import json
import os
import sys
import urllib.request
from pathlib import Path

import numpy as np
from PIL import Image, ImageFilter

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / 'public' / 'assets' / 'sprites'
OUT = ROOT / 'public' / 'assets' / 'iso'
GROUND = ROOT / 'public' / 'assets' / 'ground'
CACHE = Path('/tmp/iron_rebuild/ph')

GROUND_TEXTURES = [
    'rocky_terrain_02', 'grass_ground', 'aerial_ground_rock', 'aerial_rocks_02',
    'river_small_rocks', 'brown_mud_leaves_01', 'leafy_grass', 'sparse_grass',
    'forrest_sand_01', 'leaves_forest_ground', 'sand_01', 'withered_grass',
    'gravelly_sand', 'coast_sand_01', 'snow_03', 'snow_field_aerial',
    'dry_mud_field_001', 'grass_path_3'
]

ALPHA_T = 28


def kind_of(key):
    if key.startswith('bld_'):
        return 'building'
    if key.startswith('unit_'):
        return 'unit'
    if key.startswith('env_tree'):
        return 'tree'
    return 'prop'


def bottom_region_anchor(alpha, frac=0.4):
    """Footprint centre from the left/right extremes of the lower part of the sprite."""
    ys, xs = np.nonzero(alpha > ALPHA_T)
    y0, y1 = ys.min(), ys.max()
    h = y1 - y0 + 1
    cut = y1 - int(h * frac)
    sel = ys >= cut
    bx, by = xs[sel], ys[sel]
    xl, xr = bx.min(), bx.max()
    yl = by[bx <= xl + 2].mean()
    yr = by[bx >= xr - 2].mean()
    base_w = float(xr - xl)
    ax = (xl + xr) / 2.0
    ay = (yl + yr) / 2.0
    # A 35deg iso diamond has half-height ~0.29 * width; keep the estimate sane.
    half = y1 - ay
    lo, hi = base_w * 0.18, base_w * 0.36
    if half < lo:
        ay = y1 - lo
    elif half > hi:
        ay = y1 - hi
    return ax, ay, base_w


def feet_anchor(alpha, frac=0.1):
    ys, xs = np.nonzero(alpha > ALPHA_T)
    y1 = ys.max()
    h = ys.max() - ys.min() + 1
    sel = ys >= y1 - max(3, int(h * frac))
    ax = float(xs[sel].mean())
    ay = float(y1 - h * 0.02)
    return ax, ay, float(xs.max() - xs.min())


def box_blur(a, r):
    """Separable box blur (3 passes ~ gaussian) on a float array of shape (h, w[, c])."""
    for _ in range(3):
        for axis in (0, 1):
            pad = [(0, 0)] * a.ndim
            pad[axis] = (r + 1, r)
            c = np.cumsum(np.pad(a, pad, mode='edge'), axis=axis)
            hi = np.take(c, np.arange(2 * r + 1, c.shape[axis]), axis=axis)
            lo = np.take(c, np.arange(0, c.shape[axis] - 2 * r - 1), axis=axis)
            a = (hi - lo) / (2 * r + 1)
    return a


def bleed_alpha(img):
    """Fill fully transparent pixels with nearby opaque colours so mipmaps never fringe dark."""
    arr = np.array(img).astype(np.float32)
    rgb, a = arr[:, :, :3], arr[:, :, 3:4] / 255.0
    filled = rgb * (a > 0)
    have = (a[:, :, 0] > 0)
    for radius in (2, 5, 10, 20, 40):
        num = box_blur(rgb * a, radius)
        den = box_blur(a[:, :, 0], radius)
        est = num / np.maximum(den[:, :, None], 1e-4)
        take = (~have) & (den > 1e-3)
        filled[take] = est[take]
        have = have | take
    out = np.concatenate([np.clip(filled, 0, 255), arr[:, :, 3:4]], -1).astype(np.uint8)
    return Image.fromarray(out, 'RGBA')


def process_sprites():
    OUT.mkdir(parents=True, exist_ok=True)
    meta = {}
    for f in sorted(SRC.glob('*.webp')):
        key = f.stem
        im = Image.open(f).convert('RGBA')
        a = np.array(im)[:, :, 3]
        ys, xs = np.nonzero(a > ALPHA_T)
        pad = 3
        x0, x1 = max(0, xs.min() - pad), min(im.width, xs.max() + pad + 1)
        y0, y1 = max(0, ys.min() - pad), min(im.height, ys.max() + pad + 1)
        crop = im.crop((x0, y0, x1, y1))
        ca = np.array(crop)[:, :, 3]
        kind = kind_of(key)
        if kind in ('building',) or key in ('env_ore_gold', 'env_ore_crystal', 'env_rock'):
            ax, ay, base_w = bottom_region_anchor(ca, 0.42 if kind == 'building' else 0.5)
        elif kind == 'tree':
            ax, ay, base_w = feet_anchor(ca, 0.06)
        else:
            ax, ay, base_w = feet_anchor(ca, 0.12)

        bleed_alpha(crop).save(OUT / f'{key}.webp', 'WEBP', quality=90, method=6, exact=True)

        # Soft silhouette for the cast shadow (half res, blurred, padded so the blur never clips)
        sh_scale = 0.5
        sw, shh = max(8, int(crop.width * sh_scale)), max(8, int(crop.height * sh_scale))
        sil = Image.fromarray(ca).resize((sw, shh), Image.LANCZOS)
        spad = 10
        canvas = Image.new('L', (sw + spad * 2, shh + spad * 2), 0)
        canvas.paste(sil, (spad, spad))
        canvas = canvas.filter(ImageFilter.GaussianBlur(3.2))
        rgba = Image.new('RGBA', canvas.size, (0, 0, 0, 0))
        rgba.putalpha(canvas)
        rgba.save(OUT / f'{key}_sh.webp', 'WEBP', quality=80, method=6)

        meta[key] = {
            'kind': kind,
            'w': crop.width,
            'h': crop.height,
            'ax': round(float(ax), 1),
            'ay': round(float(ay), 1),
            'baseW': round(float(base_w), 1),
            'shPad': round(spad / sh_scale, 1),
        }
        print(f'{key:26s} {crop.width:4d}x{crop.height:<4d} anchor=({ax:6.1f},{ay:6.1f}) baseW={base_w:6.1f}')

    (OUT / 'meta.json').write_text(json.dumps(meta, indent=1))
    print(f'wrote {len(meta)} sprites -> {OUT}')


def fetch_ground():
    GROUND.mkdir(parents=True, exist_ok=True)
    CACHE.mkdir(parents=True, exist_ok=True)
    for key in GROUND_TEXTURES:
        src = CACHE / f'{key}.jpg'
        if not src.exists() or src.stat().st_size < 2000:
            info = json.load(urllib.request.urlopen(f'https://api.polyhaven.com/files/{key}', timeout=30))
            url = info['Diffuse']['1k']['jpg']['url']
            urllib.request.urlretrieve(url, src)
        im = Image.open(src).convert('RGB')
        im.resize((1024, 1024), Image.LANCZOS).save(GROUND / f'{key}.webp', 'WEBP', quality=82, method=6)
        im.resize((512, 512), Image.LANCZOS).save(GROUND / f'{key}_m.webp', 'WEBP', quality=80, method=6)
        print('ground', key)


if __name__ == '__main__':
    process_sprites()
    if '--skip-ground' not in sys.argv:
        fetch_ground()
