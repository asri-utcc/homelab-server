#!/usr/bin/env bash
# Sync games → build the APK on a Windows worker (never on homelab) → publish to lab-dashboard downloads.
# Bump versionCode/versionName in android/app/build.gradle.kts before rebuilding.
set -euo pipefail
here="$(cd "$(dirname "$0")/.." && pwd)"
sign=/home/dev/.gemini/android-signing
out=/home/dev/.gemini/outputs/offload/gamezone-apk
dl=/home/dev/projects/lab-dashboard/public/downloads

"$here/scripts/sync_games.sh"
rm -rf "$out"
/home/dev/.local/bin/agent-ctl run \
  --name "build-gamezone-apk" --node "${GZ_NODE:-servergigi}" --os windows --cache-key android-gradle-v1 \
  --input "$here/android" \
  --input "$here/scripts/build_apk.ps1" \
  --input "$sign/homelab-release.jks" \
  --input "$sign/signing.properties" \
  --cmd-win 'powershell -NoProfile -ExecutionPolicy Bypass -File "%LAB_IN_DIR%\build_apk.ps1"' \
  --out-dir "$out" --json

apk="$(ls -t "$out"/GameZone-v*.apk | head -1)"
cp "$apk" "$dl/"
python3 "$here/../homelab-android/scripts/generate_releases_catalog.py"
echo "Published $dl/$(basename "$apk")"
