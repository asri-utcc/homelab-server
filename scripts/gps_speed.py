#!/usr/bin/env python3
"""Real-time GPS speed calculation module and CLI/HTTP service.

Computes ground speed in km/h from sequential GPS coordinates (latitude,
longitude) and timestamps using the Haversine formula. Supports:
  1. Direct import as a thread-safe Python service module (`GPSSpeedTracker`).
  2. One-shot CLI updates backed by an optional JSON state file.
  3. Real-time line-delimited streaming via stdin (`--stream`).
  4. Lightweight standalone HTTP service mode (`--serve`).
"""

from __future__ import annotations

import argparse
import json
import math
import os
import sqlite3
import sys
import threading
import time
import urllib.error
import urllib.request
from dataclasses import dataclass
from datetime import datetime, timezone
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any, Dict, List, Optional, TextIO, Tuple, Union

# Mean Earth radius in kilometers (IUGG standard).
EARTH_RADIUS_KM: float = 6371.0088
DEFAULT_DASHBOARD_URL: str = "http://172.17.0.1:8090"


def default_db_path() -> Path:
    """Resolve the Homelab Personal Vault SQLite path across user and profile homes."""
    env_path = os.environ.get("HOMELAB_PERSONAL_DB", "").strip()
    if env_path:
        return Path(env_path).expanduser()
    home_candidate = Path.home() / ".gemini" / "personal-vault.db"
    if home_candidate.exists():
        return home_candidate
    fallback = Path("/home/dev/.gemini/personal-vault.db")
    return fallback if fallback.exists() else home_candidate


def validate_coordinates(latitude: float, longitude: float) -> Tuple[float, float]:
    """Validate and normalize WGS84 latitude and longitude values."""
    try:
        lat = float(latitude)
        lon = float(longitude)
    except (TypeError, ValueError) as exc:
        raise ValueError(f"Coordinates must be numeric: {exc}") from exc

    if not (math.isfinite(lat) and math.isfinite(lon)):
        raise ValueError("Latitude and longitude must be finite numbers.")
    if not (-90.0 <= lat <= 90.0):
        raise ValueError(f"Latitude must be between -90 and 90 degrees, got {lat}.")
    if not (-180.0 <= lon <= 180.0):
        raise ValueError(f"Longitude must be between -180 and 180 degrees, got {lon}.")
    return lat, lon


def parse_timestamp(value: Optional[Union[float, int, str, datetime]]) -> float:
    """Convert a numeric Unix timestamp, ISO-8601 string, or datetime to epoch seconds."""
    if value is None:
        return time.time()
    if isinstance(value, bool):
        raise ValueError("Timestamp cannot be a boolean.")
    if isinstance(value, (int, float)):
        ts = float(value)
        if not math.isfinite(ts):
            raise ValueError("Timestamp must be a finite number.")
        return ts
    if isinstance(value, datetime):
        dt = value if value.tzinfo is not None else value.replace(tzinfo=timezone.utc)
        return dt.timestamp()
    if isinstance(value, str):
        text = value.strip()
        if not text:
            raise ValueError("Timestamp string cannot be empty.")
        try:
            ts = float(text)
            if not math.isfinite(ts):
                raise ValueError("Timestamp must be a finite number.")
            return ts
        except ValueError:
            pass
        normalized = text[:-1] + "+00:00" if text.endswith("Z") else text
        try:
            dt = datetime.fromisoformat(normalized)
        except ValueError as exc:
            raise ValueError(f"Invalid ISO-8601 or numeric timestamp: {value!r}") from exc
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return dt.timestamp()
    raise ValueError(f"Unsupported timestamp type: {type(value).__name__}")


def haversine_km(
    lat1: float,
    lon1: float,
    lat2: float,
    lon2: float,
    radius_km: float = EARTH_RADIUS_KM,
) -> float:
    """Compute great-circle distance in kilometers between two GPS points."""
    lat1, lon1 = validate_coordinates(lat1, lon1)
    lat2, lon2 = validate_coordinates(lat2, lon2)
    if radius_km <= 0 or not math.isfinite(radius_km):
        raise ValueError("Earth radius must be a positive finite number.")

    phi1 = math.radians(lat1)
    phi2 = math.radians(lat2)
    d_phi = math.radians(lat2 - lat1)
    d_lambda = math.radians(lon2 - lon1)

    sin_d_phi = math.sin(d_phi / 2.0)
    sin_d_lambda = math.sin(d_lambda / 2.0)
    a = sin_d_phi * sin_d_phi + math.cos(phi1) * math.cos(phi2) * sin_d_lambda * sin_d_lambda
    # Clamp against minor floating-point overshoot near antipodal points.
    a = min(1.0, max(0.0, a))
    c = 2.0 * math.atan2(math.sqrt(a), math.sqrt(1.0 - a))
    return radius_km * c


@dataclass(frozen=True)
class GPSPoint:
    """Immutable GPS coordinate with an associated Unix epoch timestamp."""

    latitude: float
    longitude: float
    timestamp: float

    def __post_init__(self) -> None:
        lat, lon = validate_coordinates(self.latitude, self.longitude)
        ts = parse_timestamp(self.timestamp)
        object.__setattr__(self, "latitude", lat)
        object.__setattr__(self, "longitude", lon)
        object.__setattr__(self, "timestamp", ts)

    def to_dict(self) -> Dict[str, float]:
        """Serialize the GPS point to a JSON-friendly dictionary."""
        return {
            "latitude": self.latitude,
            "longitude": self.longitude,
            "timestamp": self.timestamp,
        }


@dataclass(frozen=True)
class SpeedMeasurement:
    """Result of a real-time GPS speed calculation."""

    speed_kmh: float
    speed_mps: float
    distance_km: float
    distance_meters: float
    elapsed_seconds: float
    current: GPSPoint
    previous: Optional[GPSPoint]
    has_previous: bool

    def to_dict(self) -> Dict[str, Any]:
        """Serialize the measurement to a JSON-friendly dictionary."""
        return {
            "speed_kmh": round(self.speed_kmh, 4),
            "speed_mps": round(self.speed_mps, 4),
            "distance_km": round(self.distance_km, 6),
            "distance_meters": round(self.distance_meters, 3),
            "elapsed_seconds": round(self.elapsed_seconds, 4),
            "has_previous": self.has_previous,
            "previous": self.previous.to_dict() if self.previous is not None else None,
            "current": self.current.to_dict(),
        }


class GPSSpeedTracker:
    """Stateful, thread-safe service for calculating real-time GPS speed in km/h."""

    def __init__(
        self,
        state_file: Optional[Union[str, Path]] = None,
        min_time_delta_s: float = 1e-6,
    ) -> None:
        """Initialize the tracker with optional persistent JSON state."""
        if min_time_delta_s <= 0 or not math.isfinite(min_time_delta_s):
            raise ValueError("min_time_delta_s must be a positive finite number.")
        self._lock = threading.Lock()
        self._min_time_delta_s = float(min_time_delta_s)
        self._state_file = Path(state_file) if state_file is not None else None
        self._previous: Optional[GPSPoint] = None
        if self._state_file is not None:
            self._load_state()

    @property
    def previous_point(self) -> Optional[GPSPoint]:
        """Return the last stored GPS coordinate and timestamp, if any."""
        with self._lock:
            return self._previous

    def _load_state(self) -> None:
        if self._state_file is None or not self._state_file.exists():
            return
        raw = self._state_file.read_text(encoding="utf-8").strip()
        if not raw:
            return
        data = json.loads(raw)
        self._previous = GPSPoint(
            latitude=data["latitude"],
            longitude=data["longitude"],
            timestamp=data["timestamp"],
        )

    def _save_state(self, point: GPSPoint) -> None:
        if self._state_file is None:
            return
        self._state_file.parent.mkdir(parents=True, exist_ok=True)
        tmp_path = self._state_file.with_suffix(self._state_file.suffix + ".tmp")
        tmp_path.write_text(json.dumps(point.to_dict(), indent=2) + "\n", encoding="utf-8")
        tmp_path.replace(self._state_file)

    def reset(self) -> None:
        """Clear the stored previous coordinate and remove any persisted state file."""
        with self._lock:
            self._previous = None
            if self._state_file is not None and self._state_file.exists():
                self._state_file.unlink()

    def update(
        self,
        latitude: float,
        longitude: float,
        timestamp: Optional[Union[float, int, str, datetime]] = None,
    ) -> SpeedMeasurement:
        """Store a new GPS coordinate and compute real-time speed in km/h.

        On the very first coordinate, stores the point and returns a measurement
        with ``has_previous=False`` and ``speed_kmh=0.0``. Subsequent updates
        compute the Haversine distance and elapsed time against the previously
        stored point, update the stored point, and return the speed in km/h.
        """
        current = GPSPoint(
            latitude=latitude,
            longitude=longitude,
            timestamp=parse_timestamp(timestamp),
        )

        with self._lock:
            prev = self._previous
            if prev is None:
                self._previous = current
                self._save_state(current)
                return SpeedMeasurement(
                    speed_kmh=0.0,
                    speed_mps=0.0,
                    distance_km=0.0,
                    distance_meters=0.0,
                    elapsed_seconds=0.0,
                    current=current,
                    previous=None,
                    has_previous=False,
                )

            dt_seconds = current.timestamp - prev.timestamp
            if dt_seconds < 0:
                raise ValueError(
                    f"Out-of-order timestamp: {current.timestamp} is earlier than previous {prev.timestamp}."
                )
            if dt_seconds < self._min_time_delta_s:
                raise ValueError(
                    f"Time difference ({dt_seconds:.6f}s) must be at least {self._min_time_delta_s}s."
                )

            dist_km = haversine_km(
                prev.latitude,
                prev.longitude,
                current.latitude,
                current.longitude,
            )
            speed_kmh = dist_km / (dt_seconds / 3600.0)
            speed_mps = (dist_km * 1000.0) / dt_seconds

            self._previous = current
            self._save_state(current)

            return SpeedMeasurement(
                speed_kmh=speed_kmh,
                speed_mps=speed_mps,
                distance_km=dist_km,
                distance_meters=dist_km * 1000.0,
                elapsed_seconds=dt_seconds,
                current=current,
                previous=prev,
                has_previous=True,
            )


def _parse_input_line(line: str) -> Tuple[float, float, Optional[Union[float, str]]]:
    """Parse either a JSON object line or CSV `lat,lon[,timestamp]` line."""
    text = line.strip()
    if not text:
        raise ValueError("Empty input line.")
    if text.startswith("{"):
        payload = json.loads(text)
        if not isinstance(payload, dict):
            raise ValueError("JSON input must be an object.")
        lat = payload.get("latitude", payload.get("lat"))
        lon = payload.get("longitude", payload.get("lon", payload.get("lng")))
        ts = payload.get("timestamp", payload.get("ts"))
        if lat is None or lon is None:
            raise ValueError("JSON object must include latitude/lat and longitude/lon.")
        return float(lat), float(lon), ts

    parts = [part.strip() for part in text.split(",")]
    if len(parts) not in (2, 3):
        raise ValueError("CSV input must have 2 or 3 fields: lat,lon[,timestamp].")
    lat = float(parts[0])
    lon = float(parts[1])
    ts = parts[2] if len(parts) == 3 and parts[2] != "" else None
    return lat, lon, ts


def _format_human(measurement: SpeedMeasurement) -> str:
    if not measurement.has_previous:
        return (
            f"Initial coordinate stored ({measurement.current.latitude:.6f}, "
            f"{measurement.current.longitude:.6f}) at {measurement.current.timestamp:.3f} | "
            f"Speed: 0.00 km/h"
        )
    return (
        f"Speed: {measurement.speed_kmh:.2f} km/h "
        f"({measurement.speed_mps:.2f} m/s) | "
        f"Distance: {measurement.distance_meters:.2f} m | "
        f"Elapsed: {measurement.elapsed_seconds:.2f} s"
    )


def process_stream(
    tracker: GPSSpeedTracker,
    stream: TextIO = sys.stdin,
    out: TextIO = sys.stdout,
    err: TextIO = sys.stderr,
    as_json: bool = False,
) -> int:
    """Read GPS coordinates line-by-line from a text stream and output speed."""
    had_error = False
    for line_no, raw_line in enumerate(stream, start=1):
        stripped = raw_line.strip()
        if not stripped or stripped.startswith("#"):
            continue
        try:
            lat, lon, ts = _parse_input_line(stripped)
            measurement = tracker.update(lat, lon, ts)
            if as_json:
                out.write(json.dumps(measurement.to_dict()) + "\n")
            else:
                out.write(_format_human(measurement) + "\n")
            out.flush()
        except Exception as exc:  # noqa: BLE001
            had_error = True
            err.write(f"Line {line_no} error: {exc}\n")
            err.flush()
    return 1 if had_error else 0


def create_http_server(
    tracker: GPSSpeedTracker,
    host: str = "127.0.0.1",
    port: int = 8765,
) -> ThreadingHTTPServer:
    """Create a lightweight HTTP server exposing real-time GPS speed tracking."""

    class GPSSpeedHandler(BaseHTTPRequestHandler):
        def _send_json(self, status: int, payload: Dict[str, Any]) -> None:
            body = json.dumps(payload).encode("utf-8")
            self.send_response(status)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def log_message(self, format: str, *args: Any) -> None:  # noqa: A002
            # Suppress default stderr request logs; caller controls logging.
            return

        def do_GET(self) -> None:  # noqa: N802
            if self.path == "/health":
                prev = tracker.previous_point
                self._send_json(
                    HTTPStatus.OK,
                    {
                        "status": "ok",
                        "has_previous": prev is not None,
                        "previous": prev.to_dict() if prev is not None else None,
                    },
                )
                return
            self._send_json(HTTPStatus.NOT_FOUND, {"error": "Not found"})

        def do_POST(self) -> None:  # noqa: N802
            if self.path == "/reset":
                tracker.reset()
                self._send_json(HTTPStatus.OK, {"status": "reset"})
                return
            if self.path != "/speed":
                self._send_json(HTTPStatus.NOT_FOUND, {"error": "Not found"})
                return

            try:
                length = int(self.headers.get("Content-Length", "0"))
            except ValueError:
                self._send_json(HTTPStatus.BAD_REQUEST, {"error": "Invalid Content-Length header"})
                return
            if length <= 0 or length > 65536:
                self._send_json(HTTPStatus.BAD_REQUEST, {"error": "Request body size out of bounds"})
                return

            try:
                raw_body = self.rfile.read(length).decode("utf-8")
                payload = json.loads(raw_body)
                if not isinstance(payload, dict):
                    raise ValueError("JSON body must be an object.")
                lat = payload.get("latitude", payload.get("lat"))
                lon = payload.get("longitude", payload.get("lon", payload.get("lng")))
                ts = payload.get("timestamp", payload.get("ts"))
                if lat is None or lon is None:
                    raise ValueError("Missing required fields: latitude and longitude.")
                measurement = tracker.update(lat, lon, ts)
                self._send_json(HTTPStatus.OK, measurement.to_dict())
            except ValueError as exc:
                self._send_json(HTTPStatus.BAD_REQUEST, {"error": str(exc)})
            except json.JSONDecodeError as exc:
                self._send_json(HTTPStatus.BAD_REQUEST, {"error": f"Invalid JSON: {exc}"})

    return ThreadingHTTPServer((host, port), GPSSpeedHandler)


def build_arg_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        description="Calculate real-time speed (km/h) from GPS coordinates using the Haversine formula."
    )
    parser.add_argument("--lat", type=float, help="Latitude in decimal degrees (-90 to 90).")
    parser.add_argument("--lon", type=float, help="Longitude in decimal degrees (-180 to 180).")
    parser.add_argument(
        "--timestamp",
        type=str,
        default=None,
        help="Timestamp (Unix seconds or ISO-8601 string). Defaults to current UTC time.",
    )
    parser.add_argument(
        "--state-file",
        type=Path,
        default=None,
        help="Optional JSON file path to persist the previous coordinate and timestamp.",
    )
    parser.add_argument(
        "--reset",
        action="store_true",
        help="Clear the persisted state file and exit.",
    )
    parser.add_argument(
        "--stream",
        action="store_true",
        help="Read GPS coordinates continuously from stdin (CSV 'lat,lon[,ts]' or JSON lines).",
    )
    parser.add_argument(
        "--serve",
        action="store_true",
        help="Run as a lightweight HTTP JSON microservice (POST /speed, GET /health, POST /reset).",
    )
    parser.add_argument(
        "--db",
        nargs="?",
        const="__AUTO__",
        default=None,
        help="Read the latest GPS fixes from Homelab personal-vault.db and compute current speed.",
    )
    parser.add_argument(
        "--live",
        action="store_true",
        help="Query live phone GPS + Haversine speed via lab-dashboard, with DB fallback.",
    )
    parser.add_argument(
        "--dashboard-url",
        default=os.environ.get("LAB_DASHBOARD_URL", DEFAULT_DASHBOARD_URL),
        help=f"Base URL for lab-dashboard (default: {DEFAULT_DASHBOARD_URL}).",
    )
    parser.add_argument("--host", default="127.0.0.1", help="HTTP bind host (default: 127.0.0.1).")
    parser.add_argument("--port", type=int, default=8765, help="HTTP bind port (default: 8765).")
    parser.add_argument("--json", action="store_true", help="Output measurements as JSON.")
    return parser


def _classify_motion(speed_kmh: float) -> str:
    if speed_kmh < 1.0:
        return "stationary"
    if speed_kmh < 7.0:
        return "walking"
    if speed_kmh < 25.0:
        return "cycling"
    if speed_kmh < 120.0:
        return "driving"
    return "fast_transit"


def _bearing_deg(lat1: float, lon1: float, lat2: float, lon2: float) -> Optional[float]:
    if abs(lat1 - lat2) < 1e-12 and abs(lon1 - lon2) < 1e-12:
        return None
    phi1 = math.radians(lat1)
    phi2 = math.radians(lat2)
    d_lambda = math.radians(lon2 - lon1)
    y = math.sin(d_lambda) * math.cos(phi2)
    x = math.cos(phi1) * math.sin(phi2) - math.sin(phi1) * math.cos(phi2) * math.cos(d_lambda)
    return round((math.degrees(math.atan2(y, x)) + 360.0) % 360.0, 1)


def compute_speed_from_db(
    db_path: Optional[Union[str, Path]] = None,
    limit: int = 25,
    max_accuracy_m: float = 150.0,
    min_dt_sec: float = 0.5,
    max_speed_kmh: float = 350.0,
    filter_jitter: bool = True,
) -> SpeedMeasurement:
    """Read recent GPS fixes from Homelab SQLite phone_telemetry and compute speed.

    Applies the same accuracy, GPS-jitter, and outlier rules as
    `lab-dashboard/personal-db-manager.js` so CLI and dashboard results align.
    """
    raw_path = default_db_path() if db_path in (None, "__AUTO__") else Path(db_path)
    path = raw_path.expanduser().resolve()
    if not path.exists():
        raise FileNotFoundError(f"SQLite DB not found: {path}")
    conn = sqlite3.connect(f"file:{path}?mode=ro", uri=True, timeout=5.0)
    try:
        cols = {row[1] for row in conn.execute("PRAGMA table_info(phone_telemetry)").fetchall()}
        select_cols = "ts, lat, lng, accuracy_m" if "accuracy_m" in cols else "ts, lat, lng, NULL AS accuracy_m"
        rows = conn.execute(
            f"""
            SELECT {select_cols}
            FROM phone_telemetry
            WHERE lat IS NOT NULL AND lng IS NOT NULL
            ORDER BY ts DESC
            LIMIT ?
            """,
            (max(2, int(limit)),),
        ).fetchall()
    finally:
        conn.close()

    if not rows:
        raise ValueError("No GPS coordinates found in phone_telemetry.")

    chronological: List[Tuple[float, float, float, Optional[float]]] = []
    for ts_raw, lat, lng, acc in reversed(rows):
        ts_sec = float(ts_raw) / 1000.0 if abs(float(ts_raw)) > 1e12 else float(ts_raw)
        acc_val = float(acc) if acc is not None else None
        chronological.append((ts_sec, float(lat), float(lng), acc_val))

    if len(chronological) == 1:
        ts_sec, lat, lng, _ = chronological[0]
        pt = GPSPoint(latitude=lat, longitude=lng, timestamp=ts_sec)
        return SpeedMeasurement(
            speed_kmh=0.0,
            speed_mps=0.0,
            distance_km=0.0,
            distance_meters=0.0,
            elapsed_seconds=0.0,
            current=pt,
            previous=None,
            has_previous=False,
        )

    accurate = [r for r in chronological if r[3] is None or r[3] <= max_accuracy_m]
    pool = accurate if len(accurate) >= 2 else chronological
    curr_ts, curr_lat, curr_lng, curr_acc = pool[-1]
    curr_pt = GPSPoint(latitude=curr_lat, longitude=curr_lng, timestamp=curr_ts)

    for prev_ts, prev_lat, prev_lng, prev_acc in reversed(pool[:-1]):
        dt_sec = curr_ts - prev_ts
        if dt_sec < min_dt_sec:
            continue
        dist_km = haversine_km(prev_lat, prev_lng, curr_lat, curr_lng)
        dist_m = dist_km * 1000.0
        raw_mps = dist_m / dt_sec
        raw_kmh = raw_mps * 3.6
        if raw_kmh > max_speed_kmh and dist_m < 50000.0:
            continue

        effective_mps = raw_mps
        if filter_jitter:
            accs = [a for a in (prev_acc, curr_acc) if a is not None and a > 0]
            min_acc = min(accs) if accs else 20.0
            jitter_threshold_m = max(4.0, min(35.0, min_acc * 0.35))
            if dist_m < 1.5 or (dist_m < jitter_threshold_m and raw_kmh < 3.5):
                effective_mps = 0.0

        prev_pt = GPSPoint(latitude=prev_lat, longitude=prev_lng, timestamp=prev_ts)
        return SpeedMeasurement(
            speed_kmh=effective_mps * 3.6,
            speed_mps=effective_mps,
            distance_km=dist_km,
            distance_meters=dist_m,
            elapsed_seconds=dt_sec,
            current=curr_pt,
            previous=prev_pt,
            has_previous=True,
        )

    raise ValueError("Insufficient valid GPS points to compute speed.")


def _http_json(url: str, payload: Optional[Dict[str, Any]] = None, timeout: float = 18.0) -> Dict[str, Any]:
    data = json.dumps(payload).encode("utf-8") if payload is not None else None
    headers = {"Content-Type": "application/json"} if payload is not None else {}
    req = urllib.request.Request(url, data=data, headers=headers, method="POST" if payload is not None else "GET")
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return json.loads(resp.read().decode("utf-8"))


def fetch_live_speed(
    dashboard_url: str = DEFAULT_DASHBOARD_URL,
    db_path: Optional[Union[str, Path]] = None,
    stale_sec: float = 300.0,
) -> Dict[str, Any]:
    """Fetch live phone GPS speed from lab-dashboard, falling back to /api/personal/speed and SQLite."""
    base = dashboard_url.rstrip("/")

    # 1. Try live phone bridge (location.now) via lab-dashboard.
    try:
        res = _http_json(
            f"{base}/api/personal/phone/search",
            payload={"source": "location", "caller": "gps-speed-cli"},
            timeout=18.0,
        )
        if res.get("ok") and res.get("lat") is not None and res.get("lng") is not None:
            speed_kmh = float(res.get("speedKmh") or 0.0)
            speed_mps = float(res.get("speedMps") if res.get("speedMps") is not None else speed_kmh / 3.6)
            return {
                "ok": True,
                "source": "live_phone_bridge" if res.get("live") else "stored_phone_bridge",
                "live": bool(res.get("live")),
                "speed_kmh": round(speed_kmh, 2),
                "speed_mps": round(speed_mps, 3),
                "distance_meters": round(float(res.get("distanceM") or 0.0), 2),
                "elapsed_seconds": round(float(res.get("elapsedSec") or 0.0), 2),
                "motion_state": res.get("motionState") or _classify_motion(speed_kmh),
                "bearing_deg": res.get("bearingDeg"),
                "latitude": float(res["lat"]),
                "longitude": float(res["lng"]),
                "accuracy_m": res.get("accuracyM"),
                "age_seconds": res.get("ageSec"),
                "is_realtime": bool(res.get("live") or res.get("isRealtime")),
                "saved_place": res.get("savedPlace"),
                "map_url": res.get("mapUrl"),
                "note": res.get("note", ""),
            }
    except Exception:  # noqa: BLE001
        pass

    # 2. Try dashboard cached Haversine speed endpoint.
    try:
        res = _http_json(f"{base}/api/personal/speed", payload=None, timeout=5.0)
        if res.get("ok") and res.get("toPoint"):
            tp = res["toPoint"]
            speed_kmh = float(res.get("speedKmh") or 0.0)
            return {
                "ok": True,
                "source": "dashboard_api",
                "live": False,
                "speed_kmh": round(speed_kmh, 2),
                "speed_mps": round(float(res.get("speedMps") or 0.0), 3),
                "distance_meters": round(float(res.get("distanceM") or 0.0), 2),
                "elapsed_seconds": round(float(res.get("elapsedSec") or 0.0), 2),
                "motion_state": res.get("motionState") or _classify_motion(speed_kmh),
                "bearing_deg": res.get("bearingDeg"),
                "latitude": float(tp["lat"]),
                "longitude": float(tp["lng"]),
                "accuracy_m": tp.get("accuracyM"),
                "age_seconds": res.get("ageSec"),
                "is_realtime": bool(res.get("isRealtime")),
                "map_url": f"https://maps.google.com/?q={tp['lat']},{tp['lng']}",
                "note": "Computed from dashboard telemetry history.",
            }
    except Exception:  # noqa: BLE001
        pass

    # 3. Direct local SQLite DB fallback.
    measurement = compute_speed_from_db(db_path)
    age_sec = max(0.0, time.time() - measurement.current.timestamp)
    bearing = (
        _bearing_deg(
            measurement.previous.latitude,
            measurement.previous.longitude,
            measurement.current.latitude,
            measurement.current.longitude,
        )
        if measurement.previous is not None and measurement.speed_mps > 0
        else None
    )
    return {
        "ok": True,
        "source": "sqlite_db",
        "live": False,
        "speed_kmh": round(measurement.speed_kmh, 2),
        "speed_mps": round(measurement.speed_mps, 3),
        "distance_meters": round(measurement.distance_meters, 2),
        "elapsed_seconds": round(measurement.elapsed_seconds, 2),
        "motion_state": _classify_motion(measurement.speed_kmh),
        "bearing_deg": bearing,
        "latitude": measurement.current.latitude,
        "longitude": measurement.current.longitude,
        "accuracy_m": None,
        "age_seconds": round(age_sec, 1),
        "is_realtime": age_sec <= stale_sec,
        "map_url": f"https://maps.google.com/?q={measurement.current.latitude},{measurement.current.longitude}",
        "note": "Computed directly from local personal-vault.db telemetry.",
    }


def main(argv: Optional[list[str]] = None) -> int:
    parser = build_arg_parser()
    args = parser.parse_args(argv)

    tracker = GPSSpeedTracker(state_file=args.state_file)

    if args.reset:
        tracker.reset()
        print("GPS tracker state cleared.")
        return 0

    if args.live:
        try:
            result = fetch_live_speed(dashboard_url=args.dashboard_url, db_path=args.db)
        except Exception as exc:  # noqa: BLE001
            print(f"Error: {exc}", file=sys.stderr)
            return 2
        if args.json:
            print(json.dumps(result))
        else:
            age_txt = f"{result['age_seconds']:.1f} s ago" if result.get("age_seconds") is not None else "unknown age"
            print(
                f"Speed: {result['speed_kmh']:.2f} km/h ({result['speed_mps']:.2f} m/s) | "
                f"State: {result['motion_state']} | Source: {result['source']} ({age_txt}) | "
                f"Coords: ({result['latitude']:.6f}, {result['longitude']:.6f})"
            )
        return 0

    if args.db is not None:
        try:
            measurement = compute_speed_from_db(args.db)
        except Exception as exc:  # noqa: BLE001
            print(f"Error: {exc}", file=sys.stderr)
            return 2
        if args.json:
            print(json.dumps(measurement.to_dict()))
        else:
            print(_format_human(measurement))
        return 0

    if args.serve:
        server = create_http_server(tracker, host=args.host, port=args.port)
        print(f"GPS speed service listening on http://{args.host}:{args.port}", flush=True)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass
        finally:
            server.server_close()
        return 0

    if args.stream:
        return process_stream(tracker, as_json=args.json)

    if args.lat is not None and args.lon is not None:
        try:
            measurement = tracker.update(args.lat, args.lon, args.timestamp)
        except ValueError as exc:
            print(f"Error: {exc}", file=sys.stderr)
            return 2
        if args.json:
            print(json.dumps(measurement.to_dict()))
        else:
            print(_format_human(measurement))
        return 0

    parser.print_help()
    return 1


if __name__ == "__main__":
    raise SystemExit(main())
