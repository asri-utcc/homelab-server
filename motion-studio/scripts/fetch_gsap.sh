#!/usr/bin/env bash
# Fetch GSAP (free "no charge" license, ALL plugins incl. DrawSVG/MorphSVG/SplitText) into assets/vendor/gsap/
# WITHOUT touching the studio's package.json / node_modules (uses `npm pack` in a temp dir).
# NOTE: GSAP's standard license is not MIT — the vendored files are git-ignored on purpose; re-run this script on a fresh checkout.
set -euo pipefail
DEST="$(cd "$(dirname "$0")/.." && pwd)/assets/vendor/gsap"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
mkdir -p "$DEST"
( cd "$TMP" && npm pack gsap --silent >/dev/null && tar -xzf gsap-*.tgz )
for f in gsap ScrollTrigger DrawSVGPlugin MorphSVGPlugin SplitText CustomEase Flip; do
  cp "$TMP/package/dist/$f.min.js" "$DEST/$f.min.js"
done
grep -m1 '"version"' "$TMP/package/package.json" | sed 's/[^0-9.]//g' > "$DEST/VERSION"
echo "GSAP $(cat "$DEST/VERSION") -> $DEST"
