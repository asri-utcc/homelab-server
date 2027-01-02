#!/usr/bin/env python3
"""Presence automation (#4): leave/arrive home → Telegram card with one-tap actions.

Signal: phone telemetry GPS distance to the 'home' saved place (fresh ≤ 15 min), with
hysteresis (away > 400 m twice in a row, home < 200 m). HA person.* is NOT used — it
reports not_home while the phone sits at home.

Leaving: Away Mode on (camera_watch alerts people/packages), card shows live load and
which whitelisted switches are still on, with [ปิด …] buttons. Nothing is switched off
automatically — the swiftlet-house and well-pump switches are on this HA too.
Arriving: Away Mode off + recap of camera events while away + energy used.

Whitelist / overrides: ~/.gemini/life-os/presence.json
"""
from __future__ import annotations

import datetime as dt
import json
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import lifeos_common as L  # noqa: E402

CONF = L.STATE_DIR / 'presence.json'
DEFAULT = {
    'away_m': 400, 'home_m': 200, 'stale_min': 20,
    'away_debounce_ticks': 3,
    'leave_notify_min_watts': 1200,
    'arrive_notify_min_away_min': 30,
    'arrive_notify_min_kwh': 1.5,
    'arrive_cam_labels': ['หน้าบ้าน', 'นอกบ้าน2'],
    'offer_off': ['switch.sonoff_1001daeefa_1', 'switch.sonoff_1001daeefa_2', 'switch.sonoff_1001daeefa_3',
                  'light.child_room_esp1_yellow_lights', 'light.child_room_esp1_blue_lights',
                  'switch.sonoff_10023f442b'],
    'never_touch_prefix': ['switch.sonoff_1000f3', 'switch.sonoff_100226a79e', 'switch.sonoff_1000f42de9'],
}


def conf() -> dict:
    if not CONF.exists():
        CONF.write_text(json.dumps(DEFAULT, ensure_ascii=False, indent=1))
    return {**DEFAULT, **json.loads(CONF.read_text())}


def allowed(entity: str) -> bool:
    c = conf()
    return entity in c['offer_off'] and not any(entity.startswith(p) for p in c['never_touch_prefix'])


def phone_distance() -> tuple[float | None, float]:
    with L.ro(L.VAULT_DB) as c:
        r = c.execute('SELECT ts, lat, lng, accuracy_m FROM phone_telemetry WHERE lat IS NOT NULL '
                      'ORDER BY ts DESC LIMIT 1').fetchone()
    if not r:
        return None, 1e9
    age_min = (time.time() * 1000 - r['ts']) / 60000
    return L.haversine_m((r['lat'], r['lng']), L.home_latlng()), age_min


def live_power() -> float | None:
    try:
        return float(L.ha_api('/api/states/sensor.pezem01_power')['state'])
    except Exception:
        return None


def energy_kwh_now() -> float | None:
    try:
        return float(L.ha_api('/api/states/sensor.pezem01_energy')['state'])
    except Exception:
        return None


def on_switches() -> list[dict]:
    want = set(conf()['offer_off'])
    return [{'entity': s['entity_id'], 'name': s['attributes'].get('friendly_name', s['entity_id'])}
            for s in L.ha_states() if s['entity_id'] in want and s['state'] == 'on' and allowed(s['entity_id'])]


def turn_off(entity: str) -> bool:
    if not allowed(entity):
        return False
    domain = entity.split('.')[0]
    L.ha_api(f'/api/services/{domain}/turn_off', {'entity_id': entity})
    return True


def leave_card() -> tuple[str | None, list]:
    c = conf()
    p = live_power()
    sw = on_switches()
    # Only notify on departure when actionable (switches left ON to tap-off, or unusually high live load)
    high_load = p is not None and p >= float(c.get('leave_notify_min_watts', 1200))
    if not sw and not high_load:
        return None, []
    lines = [f'🚪 <b>ออกจากบ้านแล้ว</b> {L.now():%H:%M}', '🛡️ โหมดเฝ้าบ้านเปิด — กล้องนอกบ้านเจอคน/พัสดุจะส่งรูปมา']
    if p is not None:
        lines.append(f'⚡ บ้านกินไฟตอนนี้ {p:,.0f} W')
    if sw:
        lines.append('ยังเปิดอยู่: ' + ', '.join(L.esc(s['name']) for s in sw))
    buttons = [[(f"ปิด {s['name'][:22]}", f"haoff:{s['entity']}")] for s in sw[:6]]
    return '\n'.join(lines), buttons


def arrive_card(since_ts: float, kwh_start: float | None) -> str | None:
    c = conf()
    mins = (time.time() - since_ts) / 60 if since_ts else 0
    hours = mins / 60
    k = energy_kwh_now()
    used_kwh = (k - kwh_start) if (k is not None and kwh_start is not None and k >= kwh_start) else None
    watch_labels = set(c.get('arrive_cam_labels') or ['ประตูรั้ว', 'โรงรถ'])
    people = []
    try:
        import camera_watch
        ev = camera_watch.history(hours or 1)
        # ครอบครัวอยู่บ้านทั้งวัน — สรุปเฉพาะเหตุการณ์ที่เคยแจ้ง (กลางคืน/พัสดุ/น่าสงสัย) ไม่ใช่ทุกคนที่เดินผ่าน
        people = [e for e in ev if (e['alert'] or e['packages']) and e.get('label') in watch_labels]
    except Exception as e:  # camera table may not exist yet
        L.log('arrive recap camera skipped:', e)
    # Skip noisy "arrived home" message on short/uneventful trips
    min_away = float(c.get('arrive_notify_min_away_min', 30))
    min_kwh = float(c.get('arrive_notify_min_kwh', 1.5))
    if mins < min_away and not people:
        return None
    if not people and (used_kwh is None or used_kwh < min_kwh):
        return None
    lines = [f'🏠 <b>ถึงบ้านแล้ว</b> {L.now():%H:%M} · โหมดเฝ้าบ้านปิด']
    if hours:
        lines.append(f'ไม่อยู่บ้าน {hours:.1f} ชม.')
    if used_kwh is not None:
        lines.append(f'⚡ ระหว่างไม่อยู่ใช้ไฟ {used_kwh:.1f} kWh')
    if people:
        lines.append(f'📷 กล้องนอกบ้านเห็นคน/พัสดุ {len(people)} ครั้ง:')
        for e in people[-5:]:
            lines.append(f"• {dt.datetime.fromtimestamp(e['ts'], L.TZ):%H:%M} {L.esc(e['label'])}: "
                         f"{L.esc(e['description'][:80])}")
    return '\n'.join(lines)


GEOFENCE_EVENTS = Path('/home/dev/projects/lab-dashboard/data/mobile-context/geofence-events.jsonl')


def last_home_geofence() -> dict | None:
    """Newest non-suppressed enter/exit event for the home place (phone geofence, near real time)."""
    try:
        lines = GEOFENCE_EVENTS.read_text().splitlines()[-60:]
    except OSError:
        return None
    home = L.home_latlng()
    for ln in reversed(lines):
        try:
            e = json.loads(ln)
        except ValueError:
            continue
        if e.get('suppressed') or e.get('transition') not in ('enter', 'exit'):
            continue
        if e.get('lat') is not None and L.haversine_m((e['lat'], e['lng']), home) > 1500:
            continue  # another place
        if 'บ้าน' in str(e.get('placeName', '')) or e.get('placeId') == 'pl_mxwzgo9w_bv9m':
            return e
    return None


def tick(tg: L.Telegram | None = None) -> str | None:
    """Call every ~60 s. Returns the transition that happened ('away'/'home') or None."""
    c = conf()
    st = L.kv_get('presence', {'state': 'home', 'since': time.time(), 'pending': 0})
    if st.get('manual_until', 0) > time.time():
        return None
    tg = tg or L.Telegram()
    dist, age = phone_distance()
    fresh_gps = dist is not None and age <= c['stale_min']
    g = last_home_geofence()
    if g and g['ts'] > st.get('geo_ts', 0):
        age_s = time.time() - g['ts'] / 1000
        if g['transition'] == 'exit' and st['state'] == 'home' and age_s >= 120 and not (fresh_gps and dist < c['home_m']):
            st.update(state='home', geo_ts=g['ts'])
            dist, fresh_gps, st['pending'] = c['away_m'] + 1, True, 1   # debounced exit → confirm below
        elif g['transition'] == 'enter' and st['state'] == 'away' and \
                (g.get('lat') is None or L.haversine_m((g['lat'], g['lng']), L.home_latlng()) < 400):
            st['geo_ts'] = g['ts']
            dist, fresh_gps = 0, True
    if not fresh_gps:
        L.kv_set('presence', st)
        return None
    if st['state'] == 'home' and dist > c['away_m']:
        st['pending'] = st.get('pending', 0) + 1
        if st['pending'] >= int(c.get('away_debounce_ticks', 3)):
            st = {'state': 'away', 'since': time.time(), 'pending': 0, 'kwh_start': energy_kwh_now(),
                  'geo_ts': st.get('geo_ts', 0)}
            L.kv_set('presence', st)
            text, buttons = leave_card()
            if text:
                tg.send(text, buttons=buttons)
            else:
                L.log('presence -> away (silent: no open switches / normal load)')
            return 'away'
    elif st['state'] == 'away' and dist < c['home_m']:
        text = arrive_card(st.get('since', 0), st.get('kwh_start'))
        L.kv_set('presence', {'state': 'home', 'since': time.time(), 'pending': 0, 'geo_ts': st.get('geo_ts', 0)})
        if text:
            tg.send(text)
        else:
            L.log('presence -> home (silent: short/uneventful trip)')
        return 'home'
    else:
        st['pending'] = 0
    L.kv_set('presence', st)
    return None


def set_manual(state: str, hours: float = 3) -> str:
    prev = L.kv_get('presence', {}) or {}
    g = last_home_geofence()
    geo_ts = max(prev.get('geo_ts', 0), g['ts'] if g else 0)  # never replay geofence events already seen
    st = {'state': state, 'since': time.time(), 'pending': 0, 'manual_until': time.time() + hours * 3600,
          'kwh_start': energy_kwh_now(), 'geo_ts': geo_ts}
    L.kv_set('presence', st)
    return state


if __name__ == '__main__':
    d, age = phone_distance()
    print(json.dumps({'presence': L.kv_get('presence'), 'distance_m': round(d or -1), 'age_min': round(age, 1),
                      'on_switches': on_switches(), 'power_w': live_power()}, ensure_ascii=False, indent=1))
