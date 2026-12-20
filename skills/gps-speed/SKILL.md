---
name: gps-speed
description: Measure and report the owner's real-time travel speed (km/h, m/s), motion state, bearing, and GPS fix freshness from live phone GPS (location.now) with automatic fallback to Personal Vault telemetry (/home/dev/.gemini/personal-vault.db) using the Haversine formula. Use whenever the user asks "ตอนนี้ผมเร็วเท่าไหร่", "วัดความเร็ว", "เช็กความเร็ว GPS", "กำลังเดินทางเร็วแค่ไหน", or "gps speed".
---

# GPS Speed Skill

Measure real-time speed in km/h from sequential WGS84 GPS coordinates and timestamps using the Haversine formula — unified across Chat, CLI, and AI Calling.

## Canonical Components (Single Source of Truth)
- **Python CLI & Service Module:** `/home/dev/projects/gps_speed.py` (English output & API; supports `--live`, `--db`, `--stream`, `--serve`, and `GPSSpeedTracker`)
- **Live Phone Bridge & Telemetry Backend (`lab-dashboard`):**
  - `POST http://172.17.0.1:8090/api/personal/phone/search` (`{"source": "location"}`) — pings phone `location.now`, computes Haversine speed against prior fix, stores telemetry, and falls back to stored telemetry if offline.
  - `GET http://172.17.0.1:8090/api/personal/speed` — computes Haversine speed from `phone_telemetry` with accuracy (`<= 150m`), jitter, and outlier (`> 350 km/h`) guards.
  - SQLite Vault DB: `/home/dev/.gemini/personal-vault.db` (`phone_telemetry` table).
- **AI Calling (`voice-call-manager.js`):**
  - Calls `search_phone_data(source="location")` for live speed & GPS, or `get_health_summary` for telemetry overview.

## Chat Execution Workflow
1. When the user asks to check or measure their current speed (e.g. `"ตอนนี้ผมเร็วเท่าไหร่"`, `"เช็กความเร็วของผม"`, `"วัดความเร็ว GPS"`, `"check my speed"`):
   - Run:
     ```bash
     timeout 25 python3 /home/dev/projects/gps_speed.py --live --json
     ```
   - This single command automatically tries:
     1. Live phone GPS (`POST /api/personal/phone/search` with `source="location"`)
     2. Dashboard cached Haversine endpoint (`GET /api/personal/speed`)
     3. Direct read-only SQLite fallback (`/home/dev/.gemini/personal-vault.db` via `compute_speed_from_db`)
2. Report clearly to the user:
   - **Speed:** `speed_kmh` km/h (`speed_mps` m/s)
   - **Motion State & Bearing:** `motion_state` (e.g., `stationary`, `walking`, `cycling`, `driving`, `fast_transit`) and `bearing_deg` (if moving)
   - **Source & Freshness:** `source` (`live_phone_bridge` vs `stored_phone_bridge` / `dashboard_api` / `sqlite_db`) and `age_seconds` / `is_realtime` (always state clearly if the phone was offline and a stored fix was used!)
   - **Coordinates & Map Link:** `(latitude, longitude)` and `map_url`
3. For ad-hoc / external coordinate speed calculation or microservice usage:
   - Single update with persistent state: `python3 /home/dev/projects/gps_speed.py --lat <LAT> --lon <LON> --state-file /tmp/gps_state.json --json`
   - Stream CSV/JSON lines from stdin: `python3 /home/dev/projects/gps_speed.py --stream --json`
   - HTTP microservice mode: `python3 /home/dev/projects/gps_speed.py --serve --host 127.0.0.1 --port 8765`
