#!/usr/bin/env bash
# Render a Manim scene on a Homelab Agent Hub worker (NEVER on homelab) and download the MP4.
#   manim_offload.sh <scene.py> <SceneClass> [quality l|m|h|k] [out_dir] [total_sec] [node]
# Needs: /home/dev/.local/bin/agent-ctl. First run installs `manim` once into the worker cache (--cache-key manim-v1).
# Rules for scenes (see references/manim-offload.md): no LaTeX (avoid MathTex/Tex/axis numbers), use Text() with a Thai font.
set -euo pipefail
SCENE="${1:?scene.py}"; CLASS="${2:?SceneClass}"; Q="${3:-m}"; OUT="${4:-/home/dev/.gemini/outputs/offload/manim-$CLASS}"
TOTAL="${5:-0}"; NODE="${6:-auto}"
HERE="$(cd "$(dirname "$0")" && pwd)"
/home/dev/.local/bin/agent-ctl run --name "manim-$CLASS" --node "$NODE" --requires python \
  --input "$SCENE" --input "$HERE/run_manim.py" \
  --env "MANIM_SCENE=$CLASS" --env "MANIM_Q=$Q" --env "TOTAL_SEC=$TOTAL" \
  --cache-key manim-v1 \
  --setup "python -m venv venv && (if exist venv\\Scripts\\python.exe (venv\\Scripts\\python.exe -m pip install manim) else (venv/bin/python -m pip install manim))" \
  --cmd-win '"%LAB_CACHE_DIR%\venv\Scripts\python.exe" "%LAB_IN_DIR%\run_manim.py"' \
  --cmd-posix '"$LAB_CACHE_DIR/venv/bin/python" "$LAB_IN_DIR/run_manim.py"' \
  --timeout 3000 --out-dir "$OUT"
rc=$?
if [[ $rc -eq 3 ]]; then echo "NO_NODE: no worker online — do not render Manim on homelab; retry later." >&2; fi
exit $rc
