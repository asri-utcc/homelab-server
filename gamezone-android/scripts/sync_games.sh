#!/usr/bin/env bash
# Copy the Game Zone hub + games into the APK assets (android/app/src/main/assets/www),
# then check every local /games/... and /lab-ux.js reference resolves to a bundled file.
# Source defaults to the live lab-dashboard (override with GZ_SRC=<dir>/public).
set -euo pipefail
here="$(cd "$(dirname "$0")/.." && pwd)"
src="${GZ_SRC:-/home/dev/projects/lab-dashboard/public}"
dst="$here/android/app/src/main/assets/www"

rm -rf "$dst"
mkdir -p "$dst/games"
cp "$src/games.html" "$src/lab-ux.js" "$dst/"
# Top-level game files only — games/negotiation/ (course + audio) is not part of the hub
find "$src/games" -maxdepth 1 -type f -exec cp {} "$dst/games/" \;

missing=0
while read -r ref; do
  f="${ref%%\?*}"
  case "$f" in /games|/games/|/|/war/|/rpg/) continue ;; esac
  [ -f "$dst$f" ] || { echo "MISSING $f" >&2; missing=1; }
done < <(grep -ohE "[\"'\`](/games/[^\"'\` ]+|/lab-ux\.js[^\"'\` ]*|/games|/war/|/rpg/|/)[\"'\`]" "$dst"/*.html "$dst"/games/*.html "$dst"/games/*.js | tr -d "\"'\`" | sort -u)
[ "$missing" = 0 ] || { echo "sync_games: unresolved references (bundle them or extend the app)" >&2; exit 1; }

echo "sync_games: $(find "$dst" -type f | wc -l) files, $(du -sh "$dst" | cut -f1) -> $dst"
