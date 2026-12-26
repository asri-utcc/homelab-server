#!/usr/bin/env python3
"""
Slice all 2x2 photorealistic sheets into individual assets, remove pure-white backgrounds
with razor-sharp edge refinement (local offline rembg + pure-white halo cleanup),
and export optimized transparent WebP sprites + seamless tileable PBR terrain textures.
"""
import os
import subprocess
import sys
import numpy as np
from PIL import Image

RAW_DIR = "/home/dev/projects/iron-dominion/public/assets/raw"
SLICE_DIR = "/home/dev/projects/iron-dominion/public/assets/sliced"
NOBG_DIR = "/home/dev/projects/iron-dominion/public/assets/nobg"
SPRITE_DIR = "/home/dev/projects/iron-dominion/public/assets/sprites"
TERRAIN_DIR = "/home/dev/projects/iron-dominion/public/assets/terrain"

for d in (SLICE_DIR, NOBG_DIR, SPRITE_DIR, TERRAIN_DIR):
    os.makedirs(d, exist_ok=True)

# 2x2 Sheet mapping: (sheet_filename, [TL, TR, BL, BR])
SHEET_MAP = [
    ("sheet_hqs_1.png",      ["bld_hq_jade", "bld_hq_solar", "bld_hq_crimson", "bld_hq_shogun"]),
    ("sheet_base_1.png",     ["bld_hq_sultan", "bld_reactor", "bld_refinery", "bld_barracks"]),
    ("sheet_base_2.png",     ["bld_factory", "bld_radar", "bld_helipad", "bld_tech_center"]),
    ("sheet_base_3.png",     ["bld_superweapon", "bld_oil_derrick", "bld_wall", "bld_howitzer"]),
    ("sheet_turrets_1.png",  ["bld_prism_tower", "bld_tesla_coil", "bld_flame_tower", "bld_naga_cannon"]),
    ("sheet_turrets_2.png",  ["bld_shogun_tower", "bld_siphon_tower", "env_tree_autumn", "env_rock"]),
    ("sheet_troops_1.png",   ["unit_engineer", "unit_commando", "unit_cavalry", "unit_scout"]),
    ("sheet_troops_2.png",   ["unit_samurai_cavalry", "unit_mamluk_cavalry", "unit_hero_horse", "env_ore_gold"]),
    ("sheet_vehicles_1.png", ["unit_tank", "unit_heavy_tank", "unit_artillery", "unit_chopper"]),
    ("sheet_vehicles_2.png", ["unit_prism_tank", "unit_apocalypse_tank", "unit_zhuge_rocket", "env_ore_crystal"]),
]

# Already-individual high-res files in RAW_DIR
INDIVIDUALS = [
    "bld_hq_siam", "bld_power", "bld_gate", "bld_pillbox", "bld_sam_turret",
    "env_tree_oak", "env_tree_pine", "env_tree_sakura",
    "unit_rifle", "unit_rocket", "unit_war_elephant", "unit_harvester",
]

LARGE_SPRITES = {
    "bld_hq_siam", "bld_hq_jade", "bld_hq_solar", "bld_hq_crimson", "bld_hq_shogun", "bld_hq_sultan",
    "bld_superweapon", "bld_factory", "bld_refinery", "bld_tech_center",
    "unit_war_elephant", "unit_hero_horse", "env_tree_oak", "env_tree_pine", "env_tree_sakura", "env_tree_autumn",
}

def find_white_gutter(arr_rgb, axis, lo_frac=0.38, hi_frac=0.62):
    """Find the whitest column (axis=1) or row (axis=0) near the middle to split 2x2 grids cleanly."""
    h, w, _ = arr_rgb.shape
    length = w if axis == 1 else h
    lo = int(length * lo_frac)
    hi = int(length * hi_frac)
    # Measure average darkness (255 - brightness) along each slice
    if axis == 1:
        band = arr_rgb[:, lo:hi, :]
        darkness = (255.0 - band.mean(axis=2)).mean(axis=0)
    else:
        band = arr_rgb[lo:hi, :, :]
        darkness = (255.0 - band.mean(axis=2)).mean(axis=1)
    # Prefer whitest line closest to center
    center = (hi - lo) / 2.0
    idx = np.arange(hi - lo)
    score = darkness + 0.015 * np.abs(idx - center) / max(1.0, center)
    return lo + int(np.argmin(score))

def slice_sheets():
    print("=== 1. Slicing 2x2 sprite sheets & copying individuals ===", flush=True)
    # Copy individual files as PNG into SLICE_DIR
    for name in INDIVIDUALS:
        src = None
        for ext in (".png", ".jpg", ".webp"):
            p = os.path.join(RAW_DIR, name + ext)
            if os.path.exists(p):
                src = p
                break
        if not src:
            print(f"[WARN] Missing individual: {name}", flush=True)
            continue
        im = Image.open(src).convert("RGB")
        im.save(os.path.join(SLICE_DIR, f"{name}.png"))
        print(f"  [IND] {name} ({im.size[0]}x{im.size[1]})", flush=True)

    # Slice each 2x2 sheet
    for sheet_fn, names in SHEET_MAP:
        sp = os.path.join(RAW_DIR, sheet_fn)
        if not os.path.exists(sp):
            print(f"[WARN] Missing sheet: {sheet_fn}", flush=True)
            continue
        im = Image.open(sp).convert("RGB")
        arr = np.array(im)
        h, w, _ = arr.shape
        mx = find_white_gutter(arr, axis=1)
        my = find_white_gutter(arr, axis=0)
        quads = [
            (0, 0, mx, my),
            (mx, 0, w, my),
            (0, my, mx, h),
            (mx, my, w, h),
        ]
        for name, box in zip(names, quads):
            crop = im.crop(box)
            crop.save(os.path.join(SLICE_DIR, f"{name}.png"))
        print(f"  [SLICE] {sheet_fn} ({w}x{h}) split at ({mx},{my}) -> {names}", flush=True)

def make_seamless_tile(img, size=512):
    """Make a top-down terrain patch seamlessly tileable via half-offset diamond crossfade."""
    im = img.resize((size, size), Image.Resampling.LANCZOS)
    a = np.array(im, dtype=np.float32)
    b = np.roll(np.roll(a, size // 2, axis=0), size // 2, axis=1)
    y = np.linspace(-1, 1, size)[:, None]
    x = np.linspace(-1, 1, size)[None, :]
    # Smooth radial/diamond weight favoring center of `a` and edges of `b`
    w = np.clip(1.0 - np.maximum(np.abs(x), np.abs(y)), 0.0, 1.0)
    w = w * w * (3.0 - 2.0 * w)
    w = w[:, :, None]
    out = np.clip(a * w + b * (1.0 - w), 0, 255).astype(np.uint8)
    return Image.fromarray(out, mode="RGB")

def slice_terrain():
    print("=== 2. Extracting seamless photorealistic PBR terrain textures ===", flush=True)
    sp = os.path.join(RAW_DIR, "sheet_terrain_1.png")
    if not os.path.exists(sp):
        print("[WARN] Missing sheet_terrain_1.png", flush=True)
        return
    im = Image.open(sp).convert("RGB")
    w, h = im.size
    mx, my = w // 2, h // 2
    names = ["tex_grass_albedo", "tex_dirt_albedo", "tex_rock_albedo", "tex_sand_albedo"]
    quads = [(0, 0, mx, my), (mx, 0, w, my), (0, my, mx, h), (mx, my, w, h)]
    for name, (x1, y1, x2, y2) in zip(names, quads):
        qw, qh = x2 - x1, y2 - y1
        # Inset 10% to exclude any white separator margin cleanly!
        pad_x, pad_y = int(qw * 0.10), int(qh * 0.10)
        patch = im.crop((x1 + pad_x, y1 + pad_y, x2 - pad_x, y2 - pad_y))
        # Also trim any remaining near-white border pixels
        pa = np.array(patch)
        non_white = (pa.min(axis=2) < 238)
        rows = np.where(non_white.any(axis=1))[0]
        cols = np.where(non_white.any(axis=0))[0]
        if len(rows) > 64 and len(cols) > 64:
            patch = patch.crop((int(cols[0]) + 4, int(rows[0]) + 4, int(cols[-1]) - 4, int(rows[-1]) - 4))
        tile = make_seamless_tile(patch, 512)
        out_p = os.path.join(TERRAIN_DIR, f"{name}.webp")
        tile.save(out_p, "WEBP", quality=90)
        print(f"  [TERRAIN] {out_p} ({os.path.getsize(out_p)//1024} KB)", flush=True)

def run_remove_bg():
    print("=== 3. Running offline local remove-bg (isnet-general-use) on all sliced sprites ===", flush=True)
    cmd = [
        "nice", "-n", "10",
        "/home/dev/.local/bin/remove-bg",
        SLICE_DIR,
        "-q", "balanced",
        "--crop", "--pad", "8", "--smooth",
        "-o", NOBG_DIR,
    ]
    p = subprocess.run(cmd, capture_output=True, text=True, timeout=600)
    print(p.stdout[-800:], flush=True)
    if p.returncode != 0:
        print("STDERR:", p.stderr[-800:], flush=True)
        sys.exit(1)

def optimize_to_webp():
    print("=== 4. Polishing alpha edges & exporting crisp WebP game sprites ===", flush=True)
    count = 0
    for fn in sorted(os.listdir(NOBG_DIR)):
        if not fn.endswith("_nobg.png"):
            continue
        name = fn[:-len("_nobg.png")]
        src = os.path.join(NOBG_DIR, fn)
        im = Image.open(src).convert("RGBA")

        # Gentle white-fringe suppression on semi-transparent outer edge pixels
        arr = np.array(im, dtype=np.float32)
        alpha = arr[:, :, 3]
        # Clean stray near-invisible dust specks
        alpha[alpha < 18] = 0
        # On thin edge fringe (alpha 18..220) where RGB is bright near-white, dampen brightness slightly
        fringe = (alpha >= 18) & (alpha < 210)
        bright = (arr[:, :, 0] > 215) & (arr[:, :, 1] > 215) & (arr[:, :, 2] > 215)
        mask = fringe & bright
        if mask.any():
            alpha[mask] *= 0.35
        arr[:, :, 3] = np.clip(alpha, 0, 255)
        im = Image.fromarray(arr.astype(np.uint8), mode="RGBA")

        # Tight bbox crop with small margin & bottom-aligned square-friendly aspect
        bbox = im.getbbox()
        if bbox:
            im = im.crop(bbox)

        max_dim = 512 if name in LARGE_SPRITES else 384
        w, h = im.size
        scale = min(1.0, max_dim / max(w, h))
        if scale < 1.0:
            im = im.resize((max(1, int(w * scale)), max(1, int(h * scale))), Image.Resampling.LANCZOS)

        # Pad to clean square canvas with subject anchored nicely at bottom center!
        side = max(im.size[0], im.size[1]) + 12
        canvas = Image.new("RGBA", (side, side), (0, 0, 0, 0))
        ox = (side - im.size[0]) // 2
        oy = side - im.size[1] - 4
        canvas.paste(im, (ox, oy), im)

        out_p = os.path.join(SPRITE_DIR, f"{name}.webp")
        canvas.save(out_p, "WEBP", quality=92, method=5)
        count += 1
    print(f"=== DONE: {count} photorealistic transparent WebP sprites ready in {SPRITE_DIR} ===", flush=True)

if __name__ == "__main__":
    slice_sheets()
    slice_terrain()
    run_remove_bg()
    optimize_to_webp()
