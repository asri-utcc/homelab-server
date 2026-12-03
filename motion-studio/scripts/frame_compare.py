#!/usr/bin/env python3
"""Pixel-compare two still frames (reference vs ours) — the verify step of the `reanimate` skill idea.

  frame_compare.py ref.png ours.png [--out diff.png] [--tol 12] [--max-pct 1.0]

Prints JSON: {"differingPct": 3.2, "meanAbsDiff": 4.1, "size": [W,H], "pass": true}
Exit code 0 when differingPct <= --max-pct (default 1.0), else 1.
Use it for (a) regression checks after editing fx components (render same still before/after),
(b) "clone this animation" loops: render frame N of both, fix the biggest diff area, repeat 2-5 times.
Pure Pillow (no numpy). Light enough to run on homelab for single stills.
"""
import argparse
import json
import sys

from PIL import Image, ImageChops, ImageStat


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("ref")
    ap.add_argument("ours")
    ap.add_argument("--out", help="write amplified diff image here")
    ap.add_argument("--tol", type=int, default=12, help="per-channel tolerance 0-255 (default 12)")
    ap.add_argument("--max-pct", type=float, default=1.0)
    a = ap.parse_args()

    ref = Image.open(a.ref).convert("RGB")
    ours = Image.open(a.ours).convert("RGB")
    if ours.size != ref.size:
        ours = ours.resize(ref.size, Image.LANCZOS)

    diff = ImageChops.difference(ref, ours)
    gray = diff.convert("L")
    mask = gray.point(lambda v: 255 if v > a.tol else 0)
    total = ref.size[0] * ref.size[1]
    differing = mask.histogram()[255]
    pct = round(100.0 * differing / total, 3)
    mad = round(sum(ImageStat.Stat(diff).mean) / 3.0, 3)

    if a.out:
        amp = diff.point(lambda v: min(255, v * 4))
        amp.save(a.out)

    res = {"differingPct": pct, "meanAbsDiff": mad, "size": list(ref.size), "pass": pct <= a.max_pct}
    print(json.dumps(res))
    return 0 if res["pass"] else 1


if __name__ == "__main__":
    sys.exit(main())
