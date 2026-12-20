---
name: gps-speed
description: Measure and report the owner's real-time travel speed (km/h, m/s), motion state, compass direction/bearing, current road/area (via reverse-geocoding), and the actual road-network destination city/town that the current road leads to (via OSRM road routing, with bearing fallback when offline) from live phone GPS (location.now) or Personal Vault telemetry (/home/dev/.gemini/personal-vault.db) using the Haversine formula. Use whenever the user asks "ตอนนี้ผมเร็วเท่าไหร่", "วัดความเร็ว", "เช็กความเร็ว GPS", "กำลังเดินทางเร็วแค่ไหน", "กำลังไปทางไหน", "อยู่บนถนนเส้นไหน", "ถนนเส้นนี้ไปโผล่เมืองไหน", or "gps speed".
---

# GPS Speed, Direction & Road-Network Route Skill

Measure real-time speed in km/h, compass direction, current road/locality, and **where the current road actually leads** along the real road network (OSRM `route` with `bearings` constraint, U-turn/backtracking rejection, and road-continuity scoring — falling back to Thai gazetteer compass bearing only when OSRM is unreachable), unified across Chat, CLI, and AI Calling.

## Canonical Components (Single Source of Truth)
- **Python CLI & Service Module:** `/home/dev/projects/gps_speed.py` + `/home/dev/projects/thai_places.json` (English API & CLI; supports `--live`, `--db`, `--geocode`, `--stream`, `--serve`, `GPSSpeedTracker`, `find_road_targets`, `find_heading_targets`, `reverse_geocode_coords`)
- **Live Phone Bridge & Telemetry Backend (`lab-dashboard`):**
  - `POST http://172.17.0.1:8090/api/personal/phone/search` (`{"source": "location"}`) — pings phone `location.now`, computes Haversine speed & bearing against prior fix, reverse-geocodes road/area (`geocode_cache` + OSM Nominatim), traces the road network ahead (`findRoadTargets` via OSRM -> `headingTowards` with `method: "road_routing"`, `roadCorridor`, `roadDistanceKm`, `viaRoad`), and falls back to stored telemetry if offline.
  - `GET http://172.17.0.1:8090/api/personal/speed?geocode=1` — computes Haversine speed from `phone_telemetry` with accuracy (`<= 150m`), jitter, and outlier (`> 350 km/h`) guards plus road-network destination context.
  - SQLite Vault DB: `/home/dev/.gemini/personal-vault.db` (`phone_telemetry`, `saved_places`, `geocode_cache`).
- **AI Calling (`voice-call-manager.js`):**
  - Calls `search_phone_data(source="location")` for live speed, compass direction, road, and real road-network destination city/town, or `get_health_summary` for telemetry overview.

## Chat Execution Workflow
1. When the user asks to check their speed, heading, road, or destination (e.g. `"ตอนนี้ผมเร็วเท่าไหร่"`, `"เช็กความเร็วของผม"`, `"กำลังไปทางไหน"`, `"อยู่ถนนเส้นไหน"`, `"ถนนเส้นนี้จะวิ่งไปโผล่เมืองไหน"`, `"check my speed"`):
   - Run:
     ```bash
     timeout 25 python3 /home/dev/projects/gps_speed.py --live --json
     ```
   - This single command automatically tries:
     1. Live phone GPS (`POST /api/personal/phone/search` with `source="location"`)
     2. Dashboard cached Haversine endpoint (`GET /api/personal/speed?geocode=1`)
     3. Direct read-only SQLite fallback (`/home/dev/.gemini/personal-vault.db` + `thai_places.json` + OSRM `find_road_targets` + `geocode_cache` / Nominatim)
2. Report clearly and naturally to the user (include `route_summary_th` phrasing when moving):
   - **Summary Sentence (when moving):** e.g. *"ตอนนี้ความเร็ว 90.0 กม./ชม. ทิศตะวันตกเฉียงใต้ (241.0°) บนทางหลวงหมายเลข 4066 เส้นทางถนนเส้นนี้วิ่งผ่านโกตาบารู (6.3 กม.) ไปโผล่ที่เมืองยะลา (20.3 กม. ~14 นาที)"*
   - **Speed & Motion State:** `speed_kmh` km/h (`speed_mps` m/s), `motion_state` (`stationary`, `walking`, `cycling`, `driving`, `fast_transit`)
   - **Road-Network Destination (`heading_towards`):** `method` (`road_routing` vs `bearing_fallback`), `road_corridor`, `primary` (plus `major_city` / `nearest_town` if distinct, `road_distance_km`, `via_road`, and `eta_minutes` if moving)
   - **Current Road & Area:** `road` (or `road_en`), `locality`, `district`, `province`, `location_label`, and `saved_place` if matched
   - **Source & Freshness:** `source` (`live_phone_bridge` vs `stored_phone_bridge` / `dashboard_api` / `sqlite_db`) and `age_seconds` / `is_realtime` (always state clearly if the phone was offline and a stored fix was used!)
   - **Coordinates & Map Link:** `(latitude, longitude)` and clickable `map_url`
3. For ad-hoc / external coordinate speed & road-destination calculation or microservice usage:
   - Single update with persistent state: `python3 /home/dev/projects/gps_speed.py --lat <LAT> --lon <LON> --state-file /tmp/gps_state.json --json`
   - Offline/DB with road lookup: `python3 /home/dev/projects/gps_speed.py --db --geocode --json`
   - Stream CSV/JSON lines from stdin: `python3 /home/dev/projects/gps_speed.py --stream --json`
   - HTTP microservice mode: `python3 /home/dev/projects/gps_speed.py --serve --host 127.0.0.1 --port 8765`
