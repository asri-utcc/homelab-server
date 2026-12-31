#!/usr/bin/env python3
"""Prayer-aware scheduling layer (#12).

Offline astronomical prayer times for home (saved_places 'home'), MWL angles
(Fajr 18°, Isha 17°), Shafi'i Asr — same defaults as the dashboard widget.

  prayer_guard.py today            times for today
  prayer_guard.py next             next prayer + minutes left
  prayer_guard.py check            exit 10 while inside a quiet window, 0 otherwise
  prayer_guard.py run -- CMD ...   wait until the quiet window ends, then exec CMD
                                    (use in cron for voice calls / noisy jobs)

Quiet window = 5 min before adhan → 25 min after (Maghrib 35), and Friday Jumu'ah
11:50–13:30 (or Dhuhr−20 → Dhuhr+70, whichever is wider).
"""
from __future__ import annotations

import datetime as dt
import json
import math
import os
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import lifeos_common as L  # noqa: E402

FAJR_ANGLE, ISHA_ANGLE = 18.0, 17.0
NAMES_TH = {'fajr': 'ซุบฮิ', 'sunrise': 'ตะวันขึ้น', 'dhuhr': 'ซุฮรี', 'asr': 'อัศรี', 'maghrib': 'มัฆริบ',
            'isha': 'อิชาอ์'}
AFTER = {'maghrib': 35}


def _sun(jd: float) -> tuple[float, float]:
    d = jd - 2451545.0
    g = math.radians((357.529 + 0.98560028 * d) % 360)
    q = (280.459 + 0.98564736 * d) % 360
    lam = math.radians((q + 1.915 * math.sin(g) + 0.020 * math.sin(2 * g)) % 360)
    e = math.radians(23.439 - 0.00000036 * d)
    ra = math.degrees(math.atan2(math.cos(e) * math.sin(lam), math.cos(lam))) / 15
    decl = math.asin(math.sin(e) * math.sin(lam))
    eqt = q / 15 - (ra % 24)
    eqt = (eqt + 12) % 24 - 12
    return decl, eqt


def times_for(day: dt.date, lat: float, lng: float, tz: float = 7.0) -> dict[str, dt.datetime]:
    jd = day.toordinal() + 1721424.5 - lng / 360
    decl, eqt = _sun(jd + 0.5)
    noon = 12 + tz - lng / 15 - eqt
    phi = math.radians(lat)

    def hour_angle(alt_deg: float) -> float:
        cos_h = (math.sin(math.radians(alt_deg)) - math.sin(phi) * math.sin(decl)) / (math.cos(phi) * math.cos(decl))
        return math.degrees(math.acos(max(-1, min(1, cos_h)))) / 15

    asr_alt = math.degrees(math.atan(1 / (1 + math.tan(abs(phi - decl)))))
    hrs = {'fajr': noon - hour_angle(-FAJR_ANGLE), 'sunrise': noon - hour_angle(-0.833),
           'dhuhr': noon + 2 / 60, 'asr': noon + hour_angle(asr_alt), 'maghrib': noon + hour_angle(-0.833) + 1 / 60,
           'isha': noon + hour_angle(-ISHA_ANGLE)}
    base = dt.datetime.combine(day, dt.time(), L.TZ)
    return {k: base + dt.timedelta(minutes=round(v * 60)) for k, v in hrs.items()}


def today_times(day: dt.date | None = None) -> dict[str, dt.datetime]:
    lat, lng = L.home_latlng()
    return times_for(day or L.now().date(), lat, lng)


def windows(day: dt.date) -> list[tuple[str, dt.datetime, dt.datetime]]:
    t = today_times(day)
    out = []
    for k in ('fajr', 'dhuhr', 'asr', 'maghrib', 'isha'):
        out.append((k, t[k] - dt.timedelta(minutes=5), t[k] + dt.timedelta(minutes=AFTER.get(k, 25))))
    if day.weekday() == 4:  # Friday — Jumu'ah
        base = dt.datetime.combine(day, dt.time(), L.TZ)
        s = min(base + dt.timedelta(hours=11, minutes=50), t['dhuhr'] - dt.timedelta(minutes=20))
        e = max(base + dt.timedelta(hours=13, minutes=30), t['dhuhr'] + dt.timedelta(minutes=70))
        out = [w for w in out if w[0] != 'dhuhr'] + [('jumuah', s, e)]
    return out


def quiet_now(at: dt.datetime | None = None) -> tuple[str, dt.datetime] | None:
    at = at or L.now()
    for name, s, e in windows(at.date()):
        if s <= at < e:
            return name, e
    return None


def next_prayer(at: dt.datetime | None = None) -> tuple[str, dt.datetime]:
    at = at or L.now()
    for d in (at.date(), at.date() + dt.timedelta(days=1)):
        for k, v in today_times(d).items():
            if k != 'sunrise' and v > at:
                return k, v
    raise RuntimeError('unreachable')


def summary_th(day: dt.date | None = None) -> str:
    t = today_times(day)
    return ' · '.join(f"{NAMES_TH[k]} {v:%H:%M}" for k, v in t.items())


def main() -> int:
    argv = sys.argv[1:]
    cmd = argv[0] if argv else 'today'
    if cmd == 'today':
        print(json.dumps({k: v.strftime('%H:%M') for k, v in today_times().items()}, ensure_ascii=False))
        print(summary_th())
    elif cmd == 'next':
        k, v = next_prayer()
        print(f"{NAMES_TH[k]} {v:%H:%M} (อีก {int((v - L.now()).total_seconds() // 60)} นาที)")
    elif cmd == 'check':
        q = quiet_now()
        print(f"quiet: {q[0]} until {q[1]:%H:%M}" if q else 'clear')
        return 10 if q else 0
    elif cmd == 'run':
        rest = argv[argv.index('--') + 1:] if '--' in argv else argv[1:]
        if not rest:
            print('usage: prayer_guard.py run -- CMD...', file=sys.stderr)
            return 2
        while (q := quiet_now()):
            wait = max(30, (q[1] - L.now()).total_seconds())
            L.log(f'prayer quiet window ({q[0]}) — waiting until {q[1]:%H:%M}')
            time.sleep(wait)
        os.execvp(rest[0], rest)
    else:
        print(__doc__)
        return 2
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
