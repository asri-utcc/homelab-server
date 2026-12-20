#!/usr/bin/env python3
"""Unit tests for gps_speed.py."""

from __future__ import annotations

import io
import json
import math
import sqlite3
import sys
import tempfile
import threading
import unittest
import urllib.error
import urllib.request
from datetime import datetime, timezone
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from gps_speed import (
    EARTH_RADIUS_KM,
    GPSSpeedTracker,
    bearing_to_cardinal,
    build_route_summary,
    compute_speed_from_db,
    create_http_server,
    default_db_path,
    extract_geo_details,
    fetch_live_speed,
    find_heading_targets,
    find_road_targets,
    format_road_name,
    haversine_km,
    main,
    parse_timestamp,
    process_stream,
    reverse_geocode_coords,
)


class HaversineTests(unittest.TestCase):
    def test_zero_distance_for_identical_points(self) -> None:
        self.assertEqual(haversine_km(13.7563, 100.5018, 13.7563, 100.5018), 0.0)

    def test_one_degree_longitude_at_equator(self) -> None:
        dist = haversine_km(0.0, 0.0, 0.0, 1.0)
        expected = math.radians(1.0) * EARTH_RADIUS_KM
        self.assertAlmostEqual(dist, expected, places=6)

    def test_antipodal_points_do_not_overflow(self) -> None:
        dist = haversine_km(0.0, 0.0, 0.0, 180.0)
        self.assertAlmostEqual(dist, math.pi * EARTH_RADIUS_KM, places=5)

    def test_invalid_coordinates_raise_value_error(self) -> None:
        with self.assertRaises(ValueError):
            haversine_km(91.0, 0.0, 0.0, 0.0)
        with self.assertRaises(ValueError):
            haversine_km(0.0, -181.0, 0.0, 0.0)
        with self.assertRaises(ValueError):
            haversine_km(float("nan"), 0.0, 0.0, 0.0)


class TimestampParsingTests(unittest.TestCase):
    def test_numeric_and_iso8601_timestamps(self) -> None:
        self.assertEqual(parse_timestamp(1700000000), 1700000000.0)
        self.assertEqual(parse_timestamp("1700000000.5"), 1700000000.5)
        iso_z = parse_timestamp("2026-12-20T03:30:00Z")
        iso_offset = parse_timestamp("2026-12-20T10:30:00+07:00")
        dt = datetime(2026, 12, 20, 3, 30, 0, tzinfo=timezone.utc)
        self.assertEqual(iso_z, dt.timestamp())
        self.assertEqual(iso_offset, dt.timestamp())

    def test_invalid_timestamps(self) -> None:
        for bad in ("", "not-a-time", True, float("inf")):
            with self.assertRaises(ValueError):
                parse_timestamp(bad)  # type: ignore[arg-type]


class GPSSpeedTrackerTests(unittest.TestCase):
    def test_sequential_speed_calculation_in_kmh(self) -> None:
        tracker = GPSSpeedTracker()

        first = tracker.update(0.0, 0.0, 1000.0)
        self.assertFalse(first.has_previous)
        self.assertEqual(first.speed_kmh, 0.0)
        self.assertIsNotNone(tracker.previous_point)

        # Travel 1 degree along equator (~111.195 km) in exactly 3600 seconds -> ~111.195 km/h.
        second = tracker.update(0.0, 1.0, 4600.0)
        self.assertTrue(second.has_previous)
        self.assertEqual(second.elapsed_seconds, 3600.0)
        expected_km = math.radians(1.0) * EARTH_RADIUS_KM
        self.assertAlmostEqual(second.distance_km, expected_km, places=6)
        self.assertAlmostEqual(second.speed_kmh, expected_km, places=6)
        self.assertAlmostEqual(second.speed_mps, (expected_km * 1000.0) / 3600.0, places=6)

        # Stationary third update -> 0 km/h, elapsed 60s from second point.
        third = tracker.update(0.0, 1.0, 4660.0)
        self.assertTrue(third.has_previous)
        self.assertEqual(third.elapsed_seconds, 60.0)
        self.assertEqual(third.speed_kmh, 0.0)

    def test_out_of_order_or_duplicate_timestamp_rejected(self) -> None:
        tracker = GPSSpeedTracker()
        tracker.update(13.7563, 100.5018, 1000.0)
        with self.assertRaises(ValueError):
            tracker.update(13.7570, 100.5020, 1000.0)
        with self.assertRaises(ValueError):
            tracker.update(13.7570, 100.5020, 999.0)

    def test_persistent_state_file_and_reset(self) -> None:
        with tempfile.TemporaryDirectory() as tmp_dir:
            state_path = Path(tmp_dir) / "gps_state.json"

            t1 = GPSSpeedTracker(state_file=state_path)
            m1 = t1.update(13.7563, 100.5018, "2026-12-20T10:00:00+07:00")
            self.assertFalse(m1.has_previous)
            self.assertTrue(state_path.exists())

            # New tracker instance loads previous coordinate and timestamp from disk.
            t2 = GPSSpeedTracker(state_file=state_path)
            m2 = t2.update(13.7653, 100.5018, "2026-12-20T10:01:00+07:00")
            self.assertTrue(m2.has_previous)
            self.assertEqual(m2.elapsed_seconds, 60.0)
            # ~0.009 deg latitude is ~1.00075 km in 60s -> ~60.045 km/h.
            self.assertAlmostEqual(m2.speed_kmh, 60.045, places=1)

            t2.reset()
            self.assertIsNone(t2.previous_point)
            self.assertFalse(state_path.exists())

    def test_stream_mode_csv_and_json_lines(self) -> None:
        tracker = GPSSpeedTracker()
        stream = io.StringIO(
            "# comment line\n"
            "0.0,0.0,1000\n"
            '{"latitude": 0.0, "longitude": 0.5, "timestamp": 2800}\n'
        )
        out = io.StringIO()
        err = io.StringIO()
        exit_code = process_stream(tracker, stream=stream, out=out, err=err, as_json=True)
        self.assertEqual(exit_code, 0)
        self.assertEqual(err.getvalue(), "")
        lines = [json.loads(line) for line in out.getvalue().strip().splitlines()]
        self.assertEqual(len(lines), 2)
        self.assertFalse(lines[0]["has_previous"])
        self.assertTrue(lines[1]["has_previous"])
        expected_kmh = (math.radians(0.5) * EARTH_RADIUS_KM) / 0.5
        self.assertAlmostEqual(lines[1]["speed_kmh"], expected_kmh, places=3)

    def test_cli_single_point_with_state_file(self) -> None:
        with tempfile.TemporaryDirectory() as tmp_dir:
            state_path = Path(tmp_dir) / "cli_state.json"
            rc1 = main(["--lat", "13.7563", "--lon", "100.5018", "--timestamp", "1000", "--state-file", str(state_path)])
            rc2 = main(["--lat", "13.7653", "--lon", "100.5018", "--timestamp", "1060", "--state-file", str(state_path), "--json"])
            rc3 = main(["--reset", "--state-file", str(state_path)])
            self.assertEqual((rc1, rc2, rc3), (0, 0, 0))
            self.assertFalse(state_path.exists())

    def test_http_service_endpoints(self) -> None:
        tracker = GPSSpeedTracker()
        server = create_http_server(tracker, host="127.0.0.1", port=0)
        port = server.server_address[1]
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            with urllib.request.urlopen(f"http://127.0.0.1:{port}/health", timeout=5) as resp:
                health = json.loads(resp.read().decode("utf-8"))
                self.assertEqual(health["status"], "ok")
                self.assertFalse(health["has_previous"])

            def post_json(path: str, data: dict) -> dict:
                req = urllib.request.Request(
                    f"http://127.0.0.1:{port}{path}",
                    data=json.dumps(data).encode("utf-8"),
                    headers={"Content-Type": "application/json"},
                    method="POST",
                )
                with urllib.request.urlopen(req, timeout=5) as resp:
                    return json.loads(resp.read().decode("utf-8"))

            first = post_json("/speed", {"latitude": 0.0, "longitude": 0.0, "timestamp": 1000})
            self.assertFalse(first["has_previous"])

            second = post_json("/speed", {"lat": 0.0, "lon": 1.0, "timestamp": 4600})
            self.assertTrue(second["has_previous"])
            self.assertGreater(second["speed_kmh"], 110.0)

            reset_resp = post_json("/reset", {})
            self.assertEqual(reset_resp["status"], "reset")

            bad_req = urllib.request.Request(
                f"http://127.0.0.1:{port}/speed",
                data=json.dumps({"latitude": 999.0, "longitude": 0.0}).encode("utf-8"),
                headers={"Content-Type": "application/json"},
                method="POST",
            )
            with self.assertRaises(urllib.error.HTTPError) as ctx:
                urllib.request.urlopen(bad_req, timeout=5)
            self.assertEqual(ctx.exception.code, 400)
        finally:
            server.shutdown()
            server.server_close()
            thread.join(timeout=2)

    def test_sqlite_personal_vault_db_mode(self) -> None:
        with tempfile.TemporaryDirectory() as tmp_dir:
            db_path = Path(tmp_dir) / "personal-vault.db"
            conn = sqlite3.connect(db_path)
            conn.execute(
                "CREATE TABLE phone_telemetry (id INTEGER PRIMARY KEY, ts INTEGER, lat REAL, lng REAL)"
            )
            conn.execute("INSERT INTO phone_telemetry (ts, lat, lng) VALUES (?, ?, ?)", (1700000000000, 13.7563, 100.5018))
            conn.execute("INSERT INTO phone_telemetry (ts, lat, lng) VALUES (?, ?, ?)", (1700000060000, 13.7653, 100.5018))
            conn.commit()
            conn.close()

            m = compute_speed_from_db(db_path)
            self.assertTrue(m.has_previous)
            self.assertAlmostEqual(m.speed_kmh, 60.045, places=1)
            self.assertEqual(main(["--db", str(db_path), "--json"]), 0)

    def test_sqlite_db_jitter_filtering_and_live_fallback(self) -> None:
        with tempfile.TemporaryDirectory() as tmp_dir:
            db_path = Path(tmp_dir) / "personal-vault.db"
            conn = sqlite3.connect(db_path)
            conn.execute(
                "CREATE TABLE phone_telemetry (id INTEGER PRIMARY KEY, ts INTEGER, lat REAL, lng REAL, accuracy_m REAL)"
            )
            # Sub-meter jitter over 100s should be filtered to 0 km/h.
            conn.execute(
                "INSERT INTO phone_telemetry (ts, lat, lng, accuracy_m) VALUES (?, ?, ?, ?)",
                (1700000000000, 6.386140, 101.516110, 12.0),
            )
            conn.execute(
                "INSERT INTO phone_telemetry (ts, lat, lng, accuracy_m) VALUES (?, ?, ?, ?)",
                (1700000100000, 6.386141, 101.516111, 12.0),
            )
            conn.commit()
            conn.close()

            m = compute_speed_from_db(db_path)
            self.assertEqual(m.speed_kmh, 0.0)

            # Unreachable dashboard falls back seamlessly to local SQLite DB.
            res = fetch_live_speed(dashboard_url="http://127.0.0.1:1", db_path=db_path)
            self.assertTrue(res["ok"])
            self.assertEqual(res["source"], "sqlite_db")
            self.assertEqual(res["speed_kmh"], 0.0)
            self.assertEqual(res["motion_state"], "stationary")

            # Live dashboard HTTP mock takes priority over DB fallback.
            class MockDashHandler(BaseHTTPRequestHandler):
                def log_message(self, format: str, *args: object) -> None:
                    return

                def do_POST(self) -> None:
                    body = json.dumps({
                        "ok": True,
                        "live": True,
                        "lat": 6.39,
                        "lng": 101.52,
                        "accuracyM": 8.0,
                        "ageSec": 1.2,
                        "speedKmh": 54.32,
                        "speedMps": 15.089,
                        "motionState": "driving",
                        "bearingDeg": 12.5,
                        "distanceM": 150.9,
                        "elapsedSec": 10.0,
                        "mapUrl": "https://maps.google.com/?q=6.39,101.52",
                    }).encode("utf-8")
                    self.send_response(HTTPStatus.OK)
                    self.send_header("Content-Type", "application/json")
                    self.send_header("Content-Length", str(len(body)))
                    self.end_headers()
                    self.wfile.write(body)

            srv = ThreadingHTTPServer(("127.0.0.1", 0), MockDashHandler)
            port = srv.server_address[1]
            t = threading.Thread(target=srv.serve_forever, daemon=True)
            t.start()
            try:
                live_res = fetch_live_speed(dashboard_url=f"http://127.0.0.1:{port}", db_path=db_path)
                self.assertEqual(live_res["source"], "live_phone_bridge")
                self.assertTrue(live_res["live"])
                self.assertEqual(live_res["speed_kmh"], 54.32)
                self.assertEqual(live_res["motion_state"], "driving")
                self.assertEqual(main(["--live", "--dashboard-url", f"http://127.0.0.1:{port}", "--json"]), 0)
            finally:
                srv.shutdown()
                srv.server_close()
                t.join(timeout=2)

            self.assertTrue(isinstance(default_db_path(), Path))

    def test_direction_road_and_heading_towards_yala(self) -> None:
        # Heading WNW along highway 4066 (Kota Baru) towards Yala City
        tracker = GPSSpeedTracker()
        tracker.update(6.470755, 101.395156, 1000.0)
        m = tracker.update(6.480000, 101.370000, 1118.0)  # ~2.97 km in 118s -> ~90.6 km/h
        self.assertIsNotNone(m.bearing_deg)
        self.assertEqual(m.direction_en, "W")
        self.assertEqual(m.direction_th, "ตะวันตก")
        self.assertIsNotNone(m.heading_towards)
        self.assertEqual(m.heading_towards["primary"]["name_th"], "เมืองยะลา")
        self.assertEqual(m.heading_towards["primary"]["name_en"], "Yala")
        self.assertIsNotNone(m.heading_towards["primary"]["eta_minutes"])

        # Road formatting & geocode_cache reading
        self.assertEqual(format_road_name("418"), ("ทางหลวงหมายเลข 418", "Highway 418"))
        self.assertEqual(format_road_name("ถนนยะลา - โกตาบารู"), ("ถนนยะลา - โกตาบารู", "ถนนยะลา - โกตาบารู"))
        details = extract_geo_details({
            "road": "418",
            "town": "แม่ลาน",
            "county": "อำเภอแม่ลาน",
            "province": "จังหวัดปัตตานี",
        })
        self.assertEqual(details["road"], "ทางหลวงหมายเลข 418")
        self.assertEqual(details["road_en"], "Highway 418")
        self.assertEqual(details["district"], "อำเภอแม่ลาน")

        # Verify reverse_geocode_coords reads local geocode_cache without network
        with tempfile.TemporaryDirectory() as tmp_dir:
            db_path = Path(tmp_dir) / "personal-vault.db"
            conn = sqlite3.connect(db_path)
            conn.execute(
                "CREATE TABLE phone_telemetry (id INTEGER PRIMARY KEY, ts INTEGER, lat REAL, lng REAL, accuracy_m REAL)"
            )
            conn.execute(
                "CREATE TABLE geocode_cache (grid_key TEXT PRIMARY KEY, lat REAL, lng REAL, label TEXT, address_json TEXT, updated_at INTEGER)"
            )
            conn.execute(
                "INSERT INTO phone_telemetry (ts, lat, lng, accuracy_m) VALUES (?, ?, ?, ?)",
                (1700000000000, 6.470755, 101.395156, 10.0),
            )
            conn.execute(
                "INSERT INTO phone_telemetry (ts, lat, lng, accuracy_m) VALUES (?, ?, ?, ?)",
                (1700000118000, 6.480000, 101.370000, 10.0),
            )
            conn.execute(
                "INSERT INTO geocode_cache (grid_key, lat, lng, label, address_json, updated_at) VALUES (?, ?, ?, ?, ?, ?)",
                (
                    "6.480,101.370",
                    6.480000,
                    101.370000,
                    "4066, โกตาบารู, จังหวัดยะลา",
                    json.dumps({"road": "4066", "town": "โกตาบารู", "county": "อำเภอรามัน", "province": "จังหวัดยะลา"}),
                    1700000118000,
                ),
            )
            conn.commit()
            conn.close()

            geo = reverse_geocode_coords(6.480000, 101.370000, db_path=db_path, allow_network=False)
            self.assertTrue(geo["ok"])
            self.assertEqual(geo["road"], "ทางหลวงหมายเลข 4066")
            live = fetch_live_speed(dashboard_url="http://127.0.0.1:1", db_path=db_path, geocode=False)
            # Even with geocode=False, heading_towards is populated from the gazetteer
            self.assertEqual(live["direction_en"], "W")
            self.assertEqual(live["heading_towards"]["primary"]["name_th"], "เมืองยะลา")
            self.assertEqual(bearing_to_cardinal(45.0), ("NE", "ตะวันออกเฉียงเหนือ"))
            self.assertIsNotNone(find_heading_targets(6.48, 101.37, 290.0, speed_kmh=90.0))

    def test_road_network_routing_and_uturn_rejection(self) -> None:
        # Mock OSRM server:
        # - Winding Hwy 410 (6.03456, 101.20707, brg=95):
        #   * Betong (5.7745, 101.0723) goes forward on 410 without U-turn
        #   * Than To (6.1667, 101.1833) & Si Sakhon (6.23, 101.50) require a U-turn (behind us!)
        class MockOsrmHandler(BaseHTTPRequestHandler):
            def log_message(self, format: str, *args: object) -> None:
                return

            def do_GET(self) -> None:
                # Extract destination lon,lat from /route/v1/driving/orig;dest?...
                path_part = self.path.split("?", 1)[0]
                coords_str = path_part.rsplit("/", 1)[-1]
                _, dest_str = coords_str.split(";")
                dlon, dlat = (float(x) for x in dest_str.split(","))
                if abs(dlat - 5.7745) < 0.05 and abs(dlon - 101.0723) < 0.05:
                    # Betong: continuous forward route on Highway 410
                    payload = {
                        "code": "Ok",
                        "routes": [{
                            "distance": 44400.0,
                            "duration": 2490.0,
                            "legs": [{"steps": [
                                {
                                    "distance": 538.0,
                                    "duration": 30.0,
                                    "ref": "410",
                                    "name": "ถนนสุขยางค์",
                                    "maneuver": {"type": "depart", "bearing_before": 0, "bearing_after": 110},
                                },
                                {
                                    "distance": 43832.0,
                                    "duration": 2450.0,
                                    "ref": "410",
                                    "name": "ถนนสุขยางค์",
                                    "maneuver": {"type": "continue", "modifier": "right", "bearing_before": 95, "bearing_after": 150},
                                },
                                {
                                    "distance": 30.0,
                                    "duration": 10.0,
                                    "name": "ถนนวีระพันธ์",
                                    "maneuver": {"type": "turn", "modifier": "left", "bearing_before": 175, "bearing_after": 122},
                                },
                            ]}],
                        }],
                    }
                else:
                    # Any other candidate requires an immediate U-turn to go back
                    payload = {
                        "code": "Ok",
                        "routes": [{
                            "distance": 23400.0,
                            "duration": 1390.0,
                            "legs": [{"steps": [
                                {
                                    "distance": 280.0,
                                    "duration": 20.0,
                                    "ref": "410",
                                    "name": "ถนนสุขยางค์",
                                    "maneuver": {"type": "depart", "bearing_before": 0, "bearing_after": 100},
                                },
                                {
                                    "distance": 23120.0,
                                    "duration": 1370.0,
                                    "ref": "410",
                                    "name": "ถนนสุขยางค์",
                                    "maneuver": {"type": "continue", "modifier": "uturn", "bearing_before": 100, "bearing_after": 280},
                                },
                            ]}],
                        }],
                    }
                body = json.dumps(payload).encode("utf-8")
                self.send_response(HTTPStatus.OK)
                self.send_header("Content-Type", "application/json")
                self.send_header("Content-Length", str(len(body)))
                self.end_headers()
                self.wfile.write(body)

        srv = ThreadingHTTPServer(("127.0.0.1", 0), MockOsrmHandler)
        port = srv.server_address[1]
        t = threading.Thread(target=srv.serve_forever, daemon=True)
        t.start()
        try:
            # Line-of-sight bearing=95 points East to Si Sakhon, NOT South to Betong!
            los = find_heading_targets(6.03456, 101.20707, 95.0, speed_kmh=80.0)
            self.assertEqual(los["method"], "bearing_fallback")
            self.assertNotEqual(los["primary"]["name_th"], "เบตง")

            # Road routing follows Hwy 410 forward to Betong and rejects U-turn routes!
            road_res = find_road_targets(
                6.03456,
                101.20707,
                95.0,
                speed_kmh=80.0,
                allow_network=True,
                osrm_base_url=f"http://127.0.0.1:{port}",
            )
            self.assertIsNotNone(road_res)
            self.assertEqual(road_res["method"], "road_routing")
            self.assertEqual(road_res["primary"]["name_th"], "เบตง")
            self.assertEqual(road_res["primary"]["road_distance_km"], 44.4)
            self.assertEqual(road_res["primary"]["same_road_pct"], 100)
            self.assertEqual(len(road_res["candidates"]), 1)

            en, th = build_route_summary(
                80.0,
                "driving",
                95.0,
                "E",
                "ตะวันออก",
                {"road": "ทางหลวงหมายเลข 410", "road_en": "Highway 410"},
                road_res,
            )
            self.assertIn("วิ่งไปโผล่ที่เบตง", th)
            self.assertIn("road leads to Betong", en)
        finally:
            srv.shutdown()
            srv.server_close()
            t.join(timeout=2)

        # Unreachable OSRM cleanly falls back to bearing_fallback
        fb = find_road_targets(
            6.470755,
            101.395156,
            290.0,
            speed_kmh=90.0,
            allow_network=True,
            osrm_base_url="http://127.0.0.1:1",
            timeout_sec=0.5,
        )
        self.assertIsNotNone(fb)
        self.assertEqual(fb["method"], "bearing_fallback")
        self.assertEqual(fb["primary"]["name_th"], "เมืองยะลา")


if __name__ == "__main__":
    unittest.main()
