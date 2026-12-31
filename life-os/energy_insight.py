#!/usr/bin/env python3
"""Energy forecast + anomaly + load-signature breakdown (#11) from PZEM-01 data in HA's DB.

* forecast: kWh/THB of the running PEA billing cycle (cut-off day from energy-config.json),
  projected with the last-7-day average.
* baseload: overnight (01–05) minimum power per night → "always-on" watts. A jump vs the
  14-night median = fridge seal / leak / something left on.
* daily anomaly: yesterday vs median of previous 14 days.
* load signatures: step changes in the 1-minute power series clustered by size → rough
  "which appliance class ate what" (estimate, labelled as such).

`--alert` (daily cron) only sends Telegram when something is abnormal.
"""
from __future__ import annotations

import argparse
import datetime as dt
import json
import statistics as st
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import lifeos_common as L  # noqa: E402

BANDS = [  # (min_w, max_w, label)
    (60, 250, 'ตู้เย็น/พัดลม/ทีวี (60–250W)'),
    (250, 700, 'คอม/ปั๊มน้ำ/หม้อหุงข้าวอุ่น (250–700W)'),
    (700, 1600, 'แอร์/ไมโครเวฟ/เตารีด (0.7–1.6kW)'),
    (1600, 6000, 'เครื่องทำน้ำอุ่น/กาต้มน้ำ/เตาไฟฟ้า (>1.6kW)'),
]


def config() -> dict:
    try:
        return json.loads(L.ENERGY_CONFIG.read_text())
    except (OSError, ValueError):
        return {}


def hourly_kwh(c, days: int = 40) -> list[tuple[dt.datetime, float]]:
    mid = c.execute("SELECT id FROM statistics_meta WHERE statistic_id='sensor.pezem01_energy'").fetchone()[0]
    rows = c.execute('SELECT start_ts, sum FROM statistics WHERE metadata_id=? AND start_ts>? ORDER BY start_ts',
                     (mid, time.time() - days * 86400)).fetchall()
    out = []
    for (t0, s0), (t1, s1) in zip(rows, rows[1:]):
        d = (s1 or 0) - (s0 or 0)
        if 0 <= d < 15:  # ignore meter resets / gaps
            out.append((dt.datetime.fromtimestamp(t1, L.TZ), d))
    return out


def power_hourly(c, days: int = 40):
    mid = c.execute("SELECT id FROM statistics_meta WHERE statistic_id='sensor.pezem01_power'").fetchone()[0]
    return [(dt.datetime.fromtimestamp(t, L.TZ), mean, mn) for t, mean, mn in c.execute(
        'SELECT start_ts, mean, min FROM statistics WHERE metadata_id=? AND start_ts>? ORDER BY start_ts',
        (mid, time.time() - days * 86400))]


def power_minutes(c, days: int = 7):
    mid = c.execute("SELECT metadata_id FROM states_meta WHERE entity_id='sensor.pezem01_power'").fetchone()[0]
    out = []
    for s, t in c.execute('SELECT state, last_updated_ts FROM states WHERE metadata_id=? AND last_updated_ts>? '
                          'ORDER BY last_updated_ts', (mid, time.time() - days * 86400)):
        try:
            out.append((t, float(s)))
        except (TypeError, ValueError):
            pass
    return out


def cycle_bounds(today: dt.date, day: int) -> tuple[dt.date, dt.date]:
    start = today.replace(day=day) if today.day >= day else (today.replace(day=1) - dt.timedelta(days=1)).replace(day=day)
    nxt = (start.replace(day=1) + dt.timedelta(days=32)).replace(day=day)
    return start, nxt


def signatures(samples) -> list[dict]:
    """Rising steps between consecutive minutes, matched to the next falling step of similar size."""
    events = []
    open_steps: list[tuple[float, float]] = []
    for (t0, p0), (t1, p1) in zip(samples, samples[1:]):
        if t1 - t0 > 300:
            open_steps.clear()
            continue
        d = p1 - p0
        if d >= 60:
            open_steps.append((t1, d))
        elif d <= -60 and open_steps:
            best = min(open_steps, key=lambda s: abs(s[1] + d))
            if abs(best[1] + d) < max(80, 0.35 * best[1]):
                open_steps.remove(best)
                events.append({'w': (best[1] - d) / 2, 'min': (t1 - best[0]) / 60})
        open_steps = [s for s in open_steps if t1 - s[0] < 6 * 3600]
    days = max(1, (samples[-1][0] - samples[0][0]) / 86400) if samples else 1
    out = []
    for lo, hi, label in BANDS:
        ev = [e for e in events if lo <= e['w'] < hi]
        if not ev:
            continue
        kwh = sum(e['w'] * e['min'] / 60 / 1000 for e in ev)
        out.append({'label': label, 'cycles_per_day': round(len(ev) / days, 1),
                    'avg_w': round(st.median(e['w'] for e in ev)), 'kwh_per_day': round(kwh / days, 2),
                    'avg_on_min': round(st.median(e['min'] for e in ev), 1)})
    return out


def analyse() -> dict:
    cfg = config()
    rate = float(cfg.get('tariff_thb_per_kwh') or 4.42)
    bday = int(cfg.get('billing_cycle_day') or 17)
    c = L.ro(L.HA_DB)
    hk = hourly_kwh(c)
    ph = power_hourly(c)
    mins = power_minutes(c)
    today = L.now().date()

    daily: dict[dt.date, float] = {}
    for t, k in hk:
        daily[(t - dt.timedelta(hours=1)).date()] = daily.get((t - dt.timedelta(hours=1)).date(), 0) + k
    full_days = sorted(d for d in daily if d < today)
    last7 = [daily[d] for d in full_days[-7:]]
    avg7 = st.mean(last7) if last7 else 0

    start, nxt = cycle_bounds(today, bday)
    used = sum(k for d, k in daily.items() if start <= d <= today)
    remaining_days = (nxt - today).days - (L.now().hour / 24)
    forecast = used + avg7 * max(0, remaining_days)
    prev_start, _ = cycle_bounds(start - dt.timedelta(days=1), bday)
    prev_used = sum(k for d, k in daily.items() if prev_start <= d < start)
    prev_complete = min(daily) <= prev_start if daily else False

    nights: dict[dt.date, float] = {}
    for t, mean, mn in ph:
        if 1 <= t.hour <= 5 and mn is not None:
            nights[t.date()] = min(nights.get(t.date(), 1e9), mn)
    night_days = sorted(nights)
    base_last = nights[night_days[-1]] if night_days else None
    base_med = st.median(nights[d] for d in night_days[-15:-1]) if len(night_days) > 3 else None

    yday = today - dt.timedelta(days=1)
    y_kwh = daily.get(yday)
    hist = [daily[d] for d in full_days if d < yday][-14:]
    y_med = st.median(hist) if len(hist) >= 5 else None

    profile = [0.0] * 24
    cnt = [0] * 24
    for t, k in hk:
        if t.date() >= today - dt.timedelta(days=14):
            h = (t - dt.timedelta(hours=1)).hour
            profile[h] += k
            cnt[h] += 1
    profile = [round(p / n, 3) if n else 0 for p, n in zip(profile, cnt)]

    alerts = []
    if base_last and base_med and base_last > base_med * 1.3 and base_last - base_med > 80:
        alerts.append(f'โหลดกลางคืนขั้นต่ำ {base_last:.0f}W สูงกว่าปกติ ({base_med:.0f}W) +{base_last - base_med:.0f}W — '
                      'มีอะไรเปิดค้าง / ตู้เย็นซีลรั่ว / ไฟรั่ว?')
    if y_kwh and y_med and y_kwh > y_med * 1.35 and y_kwh - y_med > 2:
        alerts.append(f'เมื่อวานใช้ {y_kwh:.1f} kWh สูงกว่าค่ากลาง 14 วัน ({y_med:.1f}) {(y_kwh / y_med - 1) * 100:.0f}%')
    return {
        'rate': rate, 'billing_day': bday, 'cycle_start': start.isoformat(), 'cycle_end': nxt.isoformat(),
        'used_kwh': round(used, 2), 'used_thb': round(used * rate, 2), 'avg7_kwh': round(avg7, 2),
        'forecast_kwh': round(forecast, 1), 'forecast_thb': round(forecast * rate),
        'prev_cycle_kwh': round(prev_used, 1) if prev_complete else None,
        'baseload_w': round(base_last) if base_last else None, 'baseload_median_w': round(base_med) if base_med else None,
        'yesterday_kwh': round(y_kwh, 2) if y_kwh else None, 'yesterday_median_kwh': round(y_med, 2) if y_med else None,
        'daily': {d.isoformat(): round(daily[d], 2) for d in full_days[-30:]},
        'hour_profile_kwh': profile, 'signatures': scale_signatures(signatures(mins), avg7, base_last),
        'alerts': alerts,
    }


def scale_signatures(sigs: list[dict], avg7: float, base_w) -> list[dict]:
    """Paired steps overlap on a noisy 1-min series, so absolute kWh overshoots; keep each band's
    share and scale it to the real switching energy (daily total minus the always-on baseload)."""
    raw = sum(s['kwh_per_day'] for s in sigs)
    switching = max(0.0, avg7 - (base_w or 0) * 24 / 1000)
    for s in sigs:
        s['share'] = round(s['kwh_per_day'] / raw, 3) if raw else 0
        s['kwh_per_day'] = round(s['share'] * switching, 2)
    return sigs


def render(a: dict) -> str:
    lines = [f"⚡ <b>พลังงานรอบบิล {a['cycle_start'][5:]} → {a['cycle_end'][5:]}</b>",
             f"ใช้ไปแล้ว <b>{a['used_kwh']:.1f} kWh</b> ≈ {L.baht(a['used_thb'])} ฿",
             f"เฉลี่ย 7 วัน {a['avg7_kwh']:.1f} kWh/วัน",
             f"🔮 ถ้าใช้แบบนี้ ถึงวันตัดรอบจะได้ <b>{a['forecast_kwh']:.0f} kWh ≈ {a['forecast_thb']:,} ฿</b>"
             f" <i>(อัตราเฉลี่ย {a['rate']} ฿/หน่วย ไม่รวม Ft/VAT)</i>"]
    if a['prev_cycle_kwh']:
        lines.append(f"รอบก่อน {a['prev_cycle_kwh']:.0f} kWh")
    if a['baseload_w']:
        lines.append(f"🌙 โหลดตลอด 24 ชม. (กลางคืน) {a['baseload_w']}W (ปกติ {a['baseload_median_w']}W) "
                     f"≈ {a['baseload_w'] * 24 * 30 / 1000 * a['rate']:,.0f} ฿/เดือน")
    peak = max(range(24), key=lambda h: a['hour_profile_kwh'][h])
    lines.append(f"⏰ ชั่วโมงที่กินไฟสุด {peak:02d}:00 ({a['hour_profile_kwh'][peak]:.2f} kWh/ชม.)")
    if a['signatures']:
        lines.append(f"🔌 <b>ลายเซ็นโหลด 7 วัน (ประมาณ)</b> — โหลดตลอดเวลา ≈ "
                     f"{(a['baseload_w'] or 0) * 24 / 1000:.1f} kWh/วัน, ที่เหลือแยกตามขนาดโหลด:")
        for s in sorted(a['signatures'], key=lambda s: -s['kwh_per_day']):
            lines.append(f"• {s['label']}: ~{s['avg_w']}W × {s['cycles_per_day']} ครั้ง/วัน "
                         f"(ครั้งละ ~{s['avg_on_min']:.0f} นาที) ≈ {s['kwh_per_day']} kWh/วัน ({s['share'] * 100:.0f}%)")
    for al in a['alerts']:
        lines.append(f'🚨 {al}')
    return '\n'.join(lines)


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument('--json', action='store_true')
    ap.add_argument('--alert', action='store_true', help='Telegram only if abnormal (cron)')
    ap.add_argument('--notify', action='store_true')
    args = ap.parse_args()
    a = analyse()
    (L.STATE_DIR / 'energy-insight.json').write_text(json.dumps(a, ensure_ascii=False, indent=1))
    if args.json:
        print(json.dumps(a, ensure_ascii=False, indent=1))
    else:
        print(render(a))
    if args.notify or (args.alert and a['alerts']):
        L.notify(render(a))
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
