---
name: personal-map
description: Personal Map OS for the owner — speed cameras / checkpoints (ด่านตรวจ) / hazards pinned on a private map (own pins + OpenStreetMap import), live driving alerts that CALL the owner when speeding toward a camera ~2 km ahead, trip history with replay, route risk scan for outbound AND return legs along real roads (OSRM), departure-time planning ("ต้องออกกี่โมง") with optional reminder call, and saved places (home, relatives, favourite shops) with arrival notes. Use when the user asks e.g. "ทางไปนราธิวาสมีด่าน/กล้องตรงไหนบ้าง", "ขากลับมีกล้องไหม", "ต้องออกกี่โมงถึงจะถึงบ้านน้า 5 โมงเย็น", "จำจุดนี้ไว้ มีกล้อง/มีด่าน", "บันทึกบ้านญาติ", "ทริปเมื่อวานไปไหนบ้าง", "เปิดแผนที่ส่วนตัว", "ตั้งค่าเตือนกล้องจับความเร็ว", "แชร์ตำแหน่งให้ภรรยา/ครอบครัว 2 ชั่วโมง", "ส่งลิงก์ตำแหน่งชั่วคราว", "ยกเลิกแชร์ตำแหน่ง".
---

# Personal Map OS (แผนที่ส่วนตัว)

One system for everything location-related about นายท่าน: pins, cameras/checkpoints, trips, route scans,
departure planning and live in-car alerts.

## Components (single source of truth)
- Backend module: `/home/dev/projects/lab-dashboard/personal-map-manager.js` (tables `map_hazards`, `map_trips`,
  `map_alert_log`, `map_kv` inside `/home/dev/.gemini/personal-vault.db`; places reuse `saved_places`).
- Web UI: `https://homelab.tail285279.ts.net/map` (tabs: สด / หมุด / เส้นทาง / ทริป / 🔗 แชร์ / ตั้งค่า). Deep link to a
  route scan: `/map?to=<ปลายทาง>`.
- API (local, no auth needed from homelab): `http://172.17.0.1:8090/api/map/*`
  (`state`, `diagnostics`, `geofence`, `geofence/mute`, `pins`, `hazards`, `hazards/here`, `hazards/feedback`,
  `osm-import`, `trips`, `trips/analytics`, `trips/<id>` GET/PATCH/DELETE, `trips/rebuild`, `live`, `route-scan`,
  `plan-departure`, `search`, `settings`, `alerts`, `alerts/quick`, `export` JSON/GPX, `import`, `ai/ask`, `ai/history`,
  `ai/insights`, `ai/route-brief`, `ai/enrich-trip`, `simulate`, `test-alert`, `tool`, `share` GET/POST/DELETE).
- Phone ingest: `POST /api/mobile/telemetry` (every 15 min) and `POST /api/mobile/location` (Driving Mode batches
  every ~4 s from Homelab Android ≥ v1.6.0). Every fix runs the alert engine.
- AI Call tool: `personal_map` (actions below) in `voice-call-manager.js`.
- CLI: `/home/dev/.local/bin/personal-map` (wraps `lab-dashboard/scripts/personal-map-cli.js`).

## Chat workflow — run the CLI, then answer in natural Thai (บ่าว/นายท่าน/ครับ)
| User intent | Command |
|---|---|
| กล้อง/ด่านบนเส้นทาง (ไป+กลับ) | `timeout 60 personal-map route "นราธิวาส" --round` (add `--from "<ต้นทาง>"`, default = current GPS) |
| ต้องออกกี่โมง | `timeout 60 personal-map depart "บ้านน้า" --arrive 17:00 [--stop 15] [--buffer 10] [--remind]` |
| ข้างหน้ามีอะไร / ตอนนี้อยู่ไหน | `timeout 30 personal-map live` |
| จำจุดนี้ (กล้อง/ด่าน/อันตราย) | `timeout 30 personal-map add speed_camera --name "..." [--max 90]` (`checkpoint`, `police_check`, `red_light_camera`, `hazard`; `--severity 3` = ด่านเข้มงวด) |
| บันทึกตำแหน่งนี้เป็นสถานที่ | `timeout 30 personal-map place "บ้านน้า" --category family --notes "ซื้อของฝาก"` |
| จุดเสี่ยงรอบเมือง | `timeout 60 personal-map near "นราธิวาส" --radius 15` |
| ทริปย้อนหลัง | `timeout 30 personal-map trips --days 7` |
| เปิด/ปิด/พักเตือนด่านตรวจ | `timeout 30 personal-map checkpoint on\|off\|snooze 60` |
| ประวัติการเตือน | `timeout 30 personal-map alerts` |
| อัปเดตข้อมูล OSM | `timeout 150 personal-map osm-import` |
| แชร์ตำแหน่งสดให้ครอบครัว (ลิงก์หมดอายุเอง) | `timeout 60 personal-map share 2 --label "กำลังกลับบ้าน" [--trail 30] [--no-speed]` |
| ลิงก์แชร์ที่ใช้งานอยู่ / ยกเลิก | `timeout 30 personal-map shares` · `timeout 60 personal-map unshare all` (or a token) |

Add `--json` for raw data. Destinations accept saved-place names, Thai town/province names, `lat,lng`, or free
text (Nominatim fallback). Always mention the km-mark (`กม. X`) and name/area of each camera/checkpoint, and say
when a route had none. Pin settings or bulk edits → point นายท่าน to `/map`.

## How live alerts work (explain when asked)
1. Each new GPS fix → `findHazardsAhead`: active pins within 2 km (cameras) / up to 3 km (checkpoints; speed-adaptive `smartLookahead` caps to 1.2 km when riding `<45 km/h` in town and 2 km `<70 km/h`) inside ±40° of the travel direction, matching the camera's enforced direction (`heading_deg`).
2. Both cameras AND checkpoints are confirmed with OSRM (`useRoadCheck` + `checkpointRoadCheck`, route distance ≤ 1.5× straight line) so points on parallel/side roads are ignored.
3. Speed > limit (pin `maxspeed_kmh` or default 90) + tolerance → **phone call** (`triggerOutboundCall`, urgency critical, category `speedCamera`, bypasses quiet hours). Within the limit → short spoken warning (native notification with `extra.speak`, read aloud by the Android app). Checkpoints → spoken warning (can be toggled ON/OFF or snoozed 30m/1h/2h in 1 tap from `/map` HUD/Live tab, AI Copilot, CLI, or Voice Call `set_alerts`).
4. Cooldown 15 min per pin + global anti-spam `voiceMinGapSec` (default 90 s, max 1 soft voice alert per GPS fix) so earphones never get spammed 2–3 times in a row; soft camera warning can escalate once to a call if speeding up.
5. Entering a city (tier ≤ 2 within 7 km) → spoken summary of active (non-muted) checkpoints/cameras within 12 km. Arriving at a saved place with notes → spoken reminder of the notes.
6. Driving Mode: server hint `driving.active` in telemetry responses; the app switches to GPS every 2 s when speed ≥ 20 km/h, the car Bluetooth (names set in `/map` → ⚙️) connects, or the server says so; exits after 5 min idle.
7. Built-in 9:16 mobile video guide: embedded directly in `/map` (`🎬 คู่มือ` button → `/media/personal-map-guide-mobile.mp4` via `public/map-guide-modal.js`).

## Notes / limits
- OSM data for Thailand: ~340 points (mostly military/police checkpoints, few cameras) — auto-refresh weekly; pins
  that นายท่าน edits/deletes are never overwritten (tombstones). Encourage adding real cameras with `add`.
- Trips are cut every 10 min from `phone_telemetry` (pruned after 90 days) and stored permanently in `map_trips`.
  With only 15-min telemetry (no Driving Mode) trips are coarse.
- Departure planner = OSRM duration × personal pace factor (median of real trips vs OSRM, default 1.15) × traffic
  factor (weekday peaks 1.15, Friday evening 1.2) + checkpoint delay (2 min, strict ×2) + stops + buffer.
- Test without driving: `/map` → ⚙️ → ทดสอบเสียง/ทดสอบโทร, or right-click/long-press the map to simulate.

## Temporary location share links (ลิงก์แชร์ตำแหน่งชั่วคราว)
- Module `lab-dashboard/map-share-manager.js`, table `map_share_links`, viewer page `lab-dashboard/share-page.html`.
- URL `https://homelab.tail285279.ts.net:10000/share/<token>` — opens on ANY phone without Tailscale/login.
  Token = 144-bit random; 15 min – 72 h (default 2 h); extend/revoke from `/map` 🔗 or CLI. Expired/revoked → 410.
- Isolation: a separate HTTP server on `127.0.0.1:8191` that only knows `/share/<token>`, `/share/<token>/data`
  and `/share/_/leaflet.*` — never proxies into lab-dashboard (whose local API trusts 172.17.0.1/localhost).
- Tailscale Funnel on port 10000 (separate from dashboard :443 and AI Gateway :8443) is turned ON only while an
  active link exists and OFF automatically within ~1 min after the last link expires/is revoked.
- Viewer sees: latest fix (5-dec), speed/direction (optional), area name (cached geocode / nearest town — never
  saved-place names), and a trail limited to `trail_min` (≤ link creation − trail_min). No pins, trips or alerts.
- Owner gets a push "👀 มีคนเปิดลิงก์แชร์ตำแหน่ง" on the first view; `share_location` also pushes the URL.
- In AI Call never read the URL aloud — say it was sent to the phone + expiry time.
