#!/usr/bin/env python3
"""Inline vendored JS into a single self-contained HTML (works offline, one file to share).

Usage:
  inline_vendor.py in.html out.html            # replaces <!--VENDOR:gsap,DrawSVGPlugin--> markers
Marker syntax (in the HTML):  <!--VENDOR:gsap,DrawSVGPlugin,MorphSVGPlugin-->
Names map to assets/vendor/gsap/<name>.min.js (gsap, ScrollTrigger, DrawSVGPlugin, MorphSVGPlugin, SplitText, CustomEase, Flip).
Core gsap adds ~72 KB; each plugin is 4-21 KB. Use only when the diagram really needs it (rule of thumb: plain CSS/SVG stays < 50 KB).
"""
import re
import sys
from pathlib import Path

VENDOR = Path(__file__).resolve().parent.parent / "assets" / "vendor" / "gsap"


def main() -> int:
    if len(sys.argv) != 3:
        print(__doc__)
        return 2
    src = Path(sys.argv[1]).read_text(encoding="utf-8")

    def repl(m: re.Match) -> str:
        out = []
        for name in [n.strip() for n in m.group(1).split(",") if n.strip()]:
            f = VENDOR / f"{name}.min.js"
            if not f.exists():
                raise SystemExit(f"missing {f} — run scripts/fetch_gsap.sh")
            out.append(f"<script>/* {name} */\n{f.read_text(encoding='utf-8')}\n</script>")
        return "\n".join(out)

    html = re.sub(r"<!--VENDOR:([A-Za-z0-9_,\s]+)-->", repl, src)
    Path(sys.argv[2]).write_text(html, encoding="utf-8")
    print(f"wrote {sys.argv[2]} ({len(html)//1024} KB)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
