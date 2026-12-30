# Game Zone (`gamezone-android`)
Standalone Android app for the lab-dashboard Game Zone (`/games`). The hub and every game page are bundled into `assets/www`, so it plays offline with no login or Tailscale. Package: `com.homelab.gamezone`. It installs alongside the Homelab app.

- `MainActivity` serves `assets/www` on `https://appassets.androidplatform.net`. This host never reaches the network. The pages' absolute `/games/...` URLs work unchanged, and `localStorage` (stats, saves, haptics toggle) persists.
  - `/`, `/games` and `/games/` all map to `games.html`.
  - A `<style>` injected before `</head>` hides the hub's ⌂ "back to dashboard" button.
- `/war/` (Iron Dominion) and `/rpg/` (Valoria) are server-hosted, so they open in the browser at `https://homelab.tail285279.ts.net`. Other external links also open in the browser.
- UA gets `HomelabAndroid/GameZone-<ver>`, so `android-game-shell.js` applies its in-app tweaks. The JS bridge `HomelabAndroid` only provides `setKeepScreenOn` and `getAppVersion`.
- Back button:
  - Snooker open → closes it (`#btn-back-hub`).
  - Game page → returns to the hub (history is cleared on each hub load).
  - Hub → exits the app.
- Immersive full screen (swipe for bars). Content is padded for the notch/IME.

## Update / build
Game files are **not** committed here; `assets/` is generated. To ship new or changed games:
1. Bump `versionCode`/`versionName` in `android/app/build.gradle.kts`. Add notes to `RELEASE_NOTES` in `homelab-android/scripts/generate_releases_catalog.py`.
2. `scripts/build.sh` runs three steps:
   - `sync_games.sh` copies the live `lab-dashboard/public/games.html`, `lab-ux.js` and the top-level files of `games/` (not `negotiation/`). It fails if any `/games/...` reference isn't bundled.
   - Builds on a Windows worker via `agent-ctl` (`GZ_NODE`, default `servergigi`; never on homelab).
   - Copies the APK to `lab-dashboard/public/downloads/` and regenerates `android-releases.json` (shown on `/android-apps.html` → Game Zone tab).

A new game that needs a subfolder or another root file means extending `sync_games.sh`. A new server-only game needs its prefix added to `ONLINE_PREFIXES`.
