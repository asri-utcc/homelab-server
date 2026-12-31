#!/usr/bin/env python3
"""Car logbook (#10): odometer from Personal Map trips, service + legal reminders, fuel cost/km.

  car_log.py odo 45230              set the real odometer now (anchor)
  car_log.py fuel 1200 [--liters 30] [--odo 45500]
  car_log.py service oil [--odo N]  mark an item done (oil, tires, brake, battery, coolant, aircon)
  car_log.py due พรบ 2027-03-15     legal/date-only items (พรบ, ภาษี, ประกัน)
  car_log.py status [--alert]       estimated odo + what's due (Telegram with --alert when due)
"""
from __future__ import annotations

import argparse
import datetime as dt
import re
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import lifeos_common as L  # noqa: E402

DEFAULT_ITEMS = {  # item: (every_km, every_days, label)
    'oil': (10000, 180, 'น้ำมันเครื่อง'),
    'tires': (10000, None, 'สลับยาง/เช็คลมยาง'),
    'brake': (40000, 730, 'น้ำมันเบรก/ผ้าเบรก'),
    'coolant': (40000, 730, 'น้ำยาหม้อน้ำ'),
    'aircon': (20000, 365, 'ล้างแอร์รถ/ไส้กรองแอร์'),
    'battery': (None, 730, 'แบตเตอรี่'),
}
LEGAL = {'พรบ': 'พ.ร.บ.', 'ภาษี': 'ภาษีรถ', 'ประกัน': 'ประกันภัย'}


def km_since(ts_ms: int) -> float:
    with L.ro(L.VAULT_DB) as c:
        r = c.execute('SELECT COALESCE(sum(distance_km),0) FROM map_trips WHERE start_ts>?', (ts_ms,)).fetchone()
    return float(r[0] or 0)


def anchor():
    with L.life_db() as c:
        return c.execute("SELECT * FROM car_log WHERE odometer_km IS NOT NULL ORDER BY ts DESC LIMIT 1").fetchone()


def est_odo() -> float | None:
    a = anchor()
    return round(a['odometer_km'] + km_since(a['ts']), 1) if a else None


def ensure_items():
    with L.life_db() as c:
        for k, (km, days, label) in DEFAULT_ITEMS.items():
            c.execute('INSERT OR IGNORE INTO car_items(item,every_km,every_days,note) VALUES(?,?,?,?)',
                      (k, km, days, label))


def log_event(kind: str, odo=None, liters=None, cost=None, note=''):
    with L.life_db() as c:
        c.execute('INSERT INTO car_log(ts,kind,odometer_km,liters,cost_thb,note) VALUES(?,?,?,?,?,?)',
                  (int(time.time() * 1000), kind, odo, liters, cost, note))


def mark_service(item: str, odo=None):
    ensure_items()
    odo = odo or est_odo()
    with L.life_db() as c:
        c.execute('UPDATE car_items SET last_km=?, last_date=? WHERE item=?', (odo, L.now().date().isoformat(), item))
    log_event('service', odo, note=item)


def parse_date(s: str) -> str:
    """YYYY-MM-DD or DD/MM/YYYY (พ.ศ. ≥ 2400 converted) → ISO; ValueError otherwise."""
    s = s.strip()
    m = re.fullmatch(r'(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})', s)
    if m:
        y = int(m.group(3))
        s = f'{y - 543 if y >= 2400 else y:04d}-{int(m.group(2)):02d}-{int(m.group(1)):02d}'
    return dt.date.fromisoformat(s).isoformat()


def set_due(item: str, date: str):
    date = parse_date(date)
    with L.life_db() as c:
        c.execute('INSERT INTO car_items(item,last_date,note) VALUES(?,?,?) ON CONFLICT(item) DO UPDATE SET '
                  'last_date=excluded.last_date', (item, date, 'due-date'))


def status() -> dict:
    ensure_items()
    odo = est_odo()
    today = L.now().date()
    due, ok = [], []
    with L.life_db() as c:
        items = c.execute('SELECT * FROM car_items').fetchall()
        fuel = c.execute("SELECT sum(cost_thb) s, sum(liters) l, min(ts) t FROM car_log WHERE kind='fuel' "
                         "AND ts>?", (int((time.time() - 90 * 86400) * 1000),)).fetchone()
    for it in items:
        name = it['item']
        if it['note'] == 'due-date':
            try:
                d = dt.date.fromisoformat(it['last_date'])
            except (TypeError, ValueError):
                due.append(f"{LEGAL.get(name, name)}: วันที่เสีย ({it['last_date']}) — ตั้งใหม่ /car due {name} YYYY-MM-DD")
                continue
            left = (d - today).days
            (due if left <= 30 else ok).append(f"{LEGAL.get(name, name)}: ครบ {d:%d/%m/%Y} (อีก {left} วัน)")
            continue
        label = DEFAULT_ITEMS.get(name, (None, None, name))[2]
        if not it['last_date']:
            ok.append(f"{label}: ยังไม่เคยบันทึก (สั่ง /car service {name})")
            continue
        parts, is_due = [], False
        if it['every_km'] and it['last_km'] is not None and odo is not None:
            left_km = it['last_km'] + it['every_km'] - odo
            parts.append(f"อีก {left_km:,.0f} กม.")
            is_due |= left_km <= 500
        if it['every_days']:
            try:
                dt.date.fromisoformat(it['last_date'])
            except (TypeError, ValueError):
                due.append(f"{label}: วันที่เสีย ({it['last_date']}) — บันทึกใหม่ /car service {name}")
                continue
            left_d = (dt.date.fromisoformat(it['last_date']) + dt.timedelta(days=it['every_days']) - today).days
            parts.append(f"อีก {left_d} วัน")
            is_due |= left_d <= 14
        (due if is_due else ok).append(f"{label}: {' / '.join(parts)}")
    cpk = None
    if fuel and fuel['s'] and fuel['t']:
        km = km_since(fuel['t'])
        cpk = round(fuel['s'] / km, 2) if km > 20 else None
    with L.ro(L.VAULT_DB) as c:
        week_km = c.execute('SELECT COALESCE(sum(distance_km),0) FROM map_trips WHERE start_ts>?',
                            (int((time.time() - 7 * 86400) * 1000),)).fetchone()[0]
    return {'odo': odo, 'due': due, 'ok': ok, 'cost_per_km': cpk, 'week_km': round(week_km, 1)}


def render(s: dict) -> str:
    lines = ['🚗 <b>สมุดรถ</b>',
             f"เลขไมล์ประมาณ: <b>{s['odo']:,.0f} กม.</b>" if s['odo'] else
             'ยังไม่มีเลขไมล์ตั้งต้น — ส่ง <code>/car odo 45230</code> (ตัวเลขจริงหน้าปัด)',
             f"ขับ 7 วันล่าสุด {s['week_km']} กม."]
    if s['cost_per_km']:
        lines.append(f"ค่าน้ำมันเฉลี่ย {s['cost_per_km']} ฿/กม. (90 วัน)")
    lines += [f'⚠️ {x}' for x in s['due']] + [f'• {x}' for x in s['ok']]
    return '\n'.join(lines)


def main() -> int:
    ap = argparse.ArgumentParser()
    sub = ap.add_subparsers(dest='cmd', required=True)
    o = sub.add_parser('odo')
    o.add_argument('km', type=float)
    f = sub.add_parser('fuel')
    f.add_argument('thb', type=float)
    f.add_argument('--liters', type=float)
    f.add_argument('--odo', type=float)
    sv = sub.add_parser('service')
    sv.add_argument('item', choices=list(DEFAULT_ITEMS))
    sv.add_argument('--odo', type=float)
    d = sub.add_parser('due')
    d.add_argument('item', choices=list(LEGAL))
    d.add_argument('date')
    st = sub.add_parser('status')
    st.add_argument('--alert', action='store_true')
    a = ap.parse_args()
    if a.cmd == 'odo':
        log_event('odo', a.km)
        print(f'odometer anchor {a.km}')
    elif a.cmd == 'fuel':
        log_event('fuel', a.odo, a.liters, a.thb)
        import ledger
        ledger.add(a.thb, 'เติมน้ำมันรถ', category='เดินทาง/น้ำมัน', source='car')
        print('fuel logged (+ledger)')
    elif a.cmd == 'service':
        mark_service(a.item, a.odo)
        print(f'{a.item} done')
    elif a.cmd == 'due':
        try:
            set_due(a.item, a.date)
        except ValueError:
            print(f'วันที่ไม่ถูกต้อง: {a.date} — ใช้ YYYY-MM-DD หรือ DD/MM/YYYY')
            return 2
        print(f'saved {parse_date(a.date)}')
    else:
        s = status()
        print(render(s))
        if a.alert and s['due']:
            L.notify(render(s))
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
