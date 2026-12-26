# Homelab Android App (`homelab-android`)

Native Android portal for the Homelab ecosystem with **embedded Tailscale (`tsnet`)**, **Biometric Unlock + Auto-Login**, and full **WebView** access to `lab-dashboard`, **Chrome Lab (`lab-browser`)**, **AI Chat**, and **Terminal** — without running a separate Tailscale or WireGuard app.

## Architecture (Phase 1)

1. **`tsbridge/` (Go + `tailscale.com/tsnet` → `tsbridge.aar`)**
   - Compiled via `gomobile bind` for `arm64-v8a` and `x86_64` (Android API 26+).
   - Runs a userspace Tailscale node inside the app (no Android `VpnService` conflict with other VPNs).
   - Starts a loopback reverse proxy (`http://127.0.0.1:<port>`) over the encrypted Tailscale tunnel to `https://homelab.tail285279.ts.net` with WebSocket upgrade, SSE immediate flush, Cookie/Origin rewriting, and Android DNS injection.
2. **`android/` (Kotlin + Jetpack Compose)**
   - **Biometric Unlock (`BiometricPrompt`)** + **Android Keystore (`EncryptedSharedPreferences`)** vault.
   - **1-Step Auto-Login:** After biometric unlock and tunnel connect, automatically checks `/api/session` or POSTs `/api/login` (`remember=1`) and injects `lab_session` into WebView's `CookieManager`.
   - **Full-Screen Portal WebView:** Supports Dashboard, Chrome Lab (`/lab-browser`), AI Chat (`/gemini`), Terminal (`/terminal`), Voice Call mic/camera permissions, file upload chooser, and file downloads to `Downloads/`.
   - **Collapsible Floating Tactical Dock** for 1-tap switching between Dashboard, Chrome Lab, AI Chat, Terminal, Reload, and Settings.

## Offloaded Build (on Agent Hub Windows Worker)

Never compile Go NDK / Gradle builds directly on `homelab`. Offload to any online Windows worker (`--node auto`, e.g. `servergigi` or `asridaytrade`), passing the shared signing keystore from `/home/dev/.gemini/android-signing/` so APKs built on different workers stay upgrade-compatible:

```bash
# 1. Build tsbridge.aar (caches Go, NDK r27c, gomobile under android-tsnet-v1)
/home/dev/.local/bin/agent-ctl run \
  --name "build-tsbridge-aar" --node auto --os windows --cache-key android-tsnet-v1 \
  --input /home/dev/projects/homelab-server/homelab-android/tsbridge \
  --input /home/dev/projects/homelab-server/homelab-android/scripts/build_tsbridge.ps1 \
  --cmd-win 'powershell -NoProfile -ExecutionPolicy Bypass -File "%LAB_IN_DIR%\build_tsbridge.ps1"' \
  --out-dir /home/dev/.gemini/outputs/offload/tsbridge-aar --json

# 2. Build Homelab APK (signed with shared Homelab keystore)
/home/dev/.local/bin/agent-ctl run \
  --name "build-homelab-apk" --node auto --os windows --cache-key android-gradle-v1 \
  --input /home/dev/projects/homelab-server/homelab-android/android \
  --input /home/dev/.gemini/outputs/offload/tsbridge-aar/tsbridge.aar \
  --input /home/dev/projects/homelab-server/homelab-android/scripts/build_apk.ps1 \
  --input /home/dev/.gemini/android-signing/homelab-release.jks \
  --input /home/dev/.gemini/android-signing/signing.properties \
  --cmd-win 'powershell -NoProfile -ExecutionPolicy Bypass -File "%LAB_IN_DIR%\build_apk.ps1"' \
  --out-dir /home/dev/.gemini/outputs/offload/homelab-apk --json
```

## Health Connect Step Sync Fix (v1.10.1)

- **Pagination + newest-first:** `HealthConnectManager` now paginates all `ReadRecordsRequest` calls (`pageToken` loop, `ascendingOrder = false`) so 7-day syncs never truncate today's steps/calories/distance/HR at Android Health Connect's 1,000-record page limit.
- **Official cross-source daily aggregates:** Calls `aggregateGroupByPeriod` (`StepsRecord.COUNT_TOTAL`, `DistanceRecord.DISTANCE_TOTAL`, `ActiveCaloriesBurnedRecord.ACTIVE_CALORIES_TOTAL`, `TotalCaloriesBurnedRecord.ENERGY_TOTAL`) and sends `steps_daily_agg` / `active_calories_daily_agg` / `distance_daily_agg` first so phone + REDMI Watch 6 never double-count.
- **Chunked upload + 30-min sync + on-demand `health.sync`:** `MobileSyncClient.syncHealth` uploads in 1,500-sample chunks; background service syncs every 30 min (2 days back, 7 days every 6 h starting after cycle 0); server can trigger live `phone_cmd` `health.sync` before step-rescue calls or from the `/health` & `/weight` buttons.

## Battery Saver + Charging Diagnostics (v1.10.0)

- **Battery:** tsbridge polls `lc.Status` every 60 s once connected (was 1.2 s forever) and no longer uploads tsnet logs; native SSE asks for `?hb=90` pings (server default stays 20 s for old builds) with a 300 s read timeout; the portal WebView is paused 60 s after the app leaves the screen (`WebViewPowerGate`, skipped during calls/audio); driving probe backs off to 5 min when parked and 10 min on Wi-Fi; scale BLE scan uses `SCAN_MODE_LOW_POWER`; Health Connect sync is hourly (2 days back, 7 days every 6 h); photo auto-index is hourly only while charging (6 h otherwise).
- **Charging diagnostics (`core/ChargeDiagnostics.kt`):** real watts into the battery (`CURRENT_NOW` × voltage), the charger-negotiated limit (hidden `max_charging_current/voltage` extras), charging policy/cycle count (API 34), plug flapping (disconnect→reconnect < 10 s), HyperOS build, best-effort `/sys/class/power_supply` reads.
  - Every plug-in: 20 s warm-up, then 60 s sampling → uploaded as telemetry `extra.chargeSession` (every telemetry row also carries `extra.charge`, `extra.plug`, `extra.os`).
  - Settings → **🔌 ตรวจการชาร์จสด** shows live W / mA / mV and a 60 s "measure & send" button.
  - Server on demand: `POST /api/personal/phone/battery-diag {"seconds":20}` → phone command `battery.diag` (allowed even with Phone Bridge off; no personal data).

## Screen Share in Wahid Calls (v1.4.0)
- In-call **"แชร์จอ"** button, the **"แชร์จอให้วาฮิดดู"** notification action, or the voice tool `request_screen_share` ("ดูจอผมหน่อย") opens Android's MediaProjection consent.
- `ScreenCaptureService` (FGS `mediaProjection`) grabs ≤1 fps, ≤768 px JPEG q55, **memory only**. It publishes a frame only when the screen changes.
- **Free (Lite, default):** the latest screen frame is attached to `/api/voice/brain` each turn (`image` + `screenShare: true`).
- **Live:** changed frames stream as `realtimeInput.video`. Video tokens count toward call cost.
- The share stops automatically on hangup. `FLAG_SECURE` apps (banking) show black.

## Widget Food-Camera Button (v1.7.1)

- The home-screen widget's second button (was ⚡ Live) is now **📷 ถ่ายอาหาร**: it opens `/weight?snap=1`, which starts the in-page camera so a meal photo goes straight to AI calorie analysis.

## Camera Capture for Web Pages (v1.7.0)

- `<input type="file" accept="image/*" capture>` in the WebView now opens the camera directly (`ActivityResultContracts.TakePicture` → FileProvider `cache/camera/`, cleaned after 1 day); without CAMERA permission it asks once, then falls back to the normal picker.
- Used by the Weight Coach page (`/weight`): 📸 photo of a meal → Gemini Vision estimates kcal/protein.

## Driving Mode & Spoken Map Alerts (v1.6.0)

- `core/DrivingModeManager.kt`: cheap detection (passive location, fused probe every ~2.5 min, car-Bluetooth ACL events, server `driving` hint) → GPS every 2 s, batched to `POST /api/mobile/location` every ~4 s; exits after 5 min idle. Failed batches are kept and re-sent.
- `core/VoiceAlertSpeaker.kt`: native notifications with `extra.speak` (Personal Map checkpoint / camera warnings) are read aloud on the navigation-guidance stream (ducks music, plays over car BT).
- Manifest adds `FOREGROUND_SERVICE_LOCATION` + `ACCESS_BACKGROUND_LOCATION`; the background service starts as `dataSync|location` when location permission is granted.
- Settings → "🚗 โหมดขับรถ" / "🔊 พูดเตือนกล้อง/ด่านตรวจ" toggles; set location to "Allow all the time" for screen-off use.
- Server side: `lab-dashboard/personal-map-manager.js` (`/map`).

## Roadmap
- **Phase 1 (Current):** Embedded Tailscale `tsnet` + Biometric Auto-Login + Full WebView Portal (Dashboard / Chrome Lab / AI / Terminal)
- **Phase 2:** Background GPS & Device Telemetry sync (`FusedLocationProviderClient` + `WorkManager` → `/api/mobile/telemetry`)
- **Phase 3:** Smartwatch Health Connect sync (`androidx.health.connect` → `/api/mobile/health`)
