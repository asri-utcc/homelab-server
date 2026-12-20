---
name: gps-speed
description: Measure and report the owner's real-time travel speed (km/h, m/s), motion state, compass direction/bearing, current road/area (via reverse-geocoding), and destination city/town being headed towards from live phone GPS (location.now) with automatic fallback to Personal Vault telemetry (/home/dev/.gemini/personal-vault.db) using the Haversine formula. Use whenever the user asks "ตอนนี้ผมเร็วเท่าไหร่", "วัดความเร็ว", "เช็กความเร็ว GPS", "กำลังเดินทางเร็วแค่ไหน", "กำลังไปทางไหน", "อยู่บนถนนเส้นไหน", or "gps speed".
---

# GPS Speed, Direction & Route Context Skill

Measure real-time speed in km/h, compass direction, current road/locality, and destination city/town ahead from sequential WGS84 GPS coordinates and timestamps using the Haversine formula + forward azimuth + Thai gazetteer + OSM Nominatim reverse-geocoding — unified across Chat, CLI, and AI Calling.

## Canonical Components (Single Source of Truth)
- **Python CLI & Service Module:** `/home/dev/projects/gps_speed.py` + `/home/dev/projects/thai_places.json` (English API & CLI; supports `--live`, `--db`, `--geocode`, `--stream`, `--serve`, `GPSSpeedTracker`, `find_heading_targets`, `reverse_geocode_coords`)
- **Live Phone Bridge & Telemetry Backend (`lab-dashboard`):**
  - `POST http://172.17.0.1:8090/api/personal/phone/search` (`{"source": "location"}`) — pings phone `location.now`, computes Haversine speed & bearing against prior fix, reverse-geocodes road/area (`geocode_cache` + OSM Nominatim), resolves aligned towns/cities ahead (`headingTowards` from `thai_places.json` + `saved_places`), and falls back to stored telemetry if offline.
  - `GET http://172.17.0.1:8090/api/personal/speed?geocode=1` — computes Haversine speed from `phone_telemetry` with accuracy (`<= 150m`), jitter, and outlier (`> 350 km/h`) guards plus road & destination context.
  - SQLite Vault DB: `/home/dev/.gemini/personal-vault.db` (`phone_telemetry`, `saved_places`, `geocode_cache`).
- **AI Calling (`voice-call-manager.js`):**
  - Calls `search_phone_data(source="location")` for live speed, compass direction, road, and destination city/town, or `get_health_summary` for telemetry overview.

## Chat Execution Workflow
1. When the user asks to check their speed, heading, road, or destination (e.g. `"ตอนนี้ผมเร็วเท่าไหร่"`, `"เช็กความเร็วของผม"`, `"กำลังไปทางไหน"`, `"อยู่ถนนเส้นไหน"`, `"check my speed"`):
   - Run:
     ```bash
     timeout 25 python3 /home/dev/projects/gps_speed.py --live --json
     ```
   - This single command automatically tries:
     1. Live phone GPS (`POST /api/personal/phone/search` with `source="location"`)
     2. Dashboard cached Haversine endpoint (`GET /api/personal/speed?geocode=1`)
     3. Direct read-only SQLite fallback (`/home/dev/.gemini/personal-vault.db` + `thai_places.json` + `geocode_cache` / Nominatim)
2. Report clearly and naturally to the user (include `route_summary_th` style phrasing when moving):
   - **Summary Sentence (when moving):** e.g. *"ตอนนี้ความเร็ว 90.0 กม./ชม. มุ่งหน้าทิศตะวันออกเฉียงเหนือ (45.0°) บนทางหลวงหมายเลข 418 บริเวณ อ.แม่ลาน จ.ปัตตานี กำลังมุ่งไปทางเมืองยะลา (ประมาณ 14.9 กม. / ~10 นาที)"*
   - **Speed & Motion State:** `speed_kmh` km/h (`speed_mps` m/s), `motion_state` (`stationary`, `walking`, `cycling`, `driving`, `fast_transit`)
   - **Direction & Heading Target:** `direction_th` / `direction_en` (`bearing_deg`°), `heading_towards.primary` (plus `major_city` / `nearest_town` if distinct, distance in km, and ETA if moving)
   - **Current Road & Area:** `road` (or `road_en`), `locality`, `district`, `province`, `location_label`, and `saved_place` if matched
   - **Source & Freshness:** `source` (`live_phone_bridge` vs `stored_phone_bridge` / `dashboard_api` / `sqlite_db`) and `age_seconds` / `is_realtime` (always state clearly if the phone was offline and a stored fix was used!)
   - **Coordinates & Map Link:** `(latitude, longitude)` and clickable `map_url`
3. For ad-hoc / external coordinate speed & heading calculation or microservice usage:
   - Single update with persistent state: `python3 /home/dev/projects/gps_speed.py --lat <LAT> --lon <LON> --state-file /tmp/gps_state.json --json`
   - Offline DB with road lookup: `python3 /home/dev/projects/gps_speed.py --db --geocode --json`
   - Stream CSV/JSON lines from stdin: `python3 /home/dev/projects/gps_speed.py --stream --json`
   - HTTP microservice mode: `python3 /home/dev/projects/gps_speed.py --serve --host 127.0.0.1 --port 8765`
