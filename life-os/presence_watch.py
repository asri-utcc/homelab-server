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


def leave_card() -> tuple[str, list]:
    p = live_power()
    sw = on_switches()
    lines = [f'🚪 <b>ออกจากบ้านแล้ว</b> {L.now():%H:%M}', '🛡️ โหมดเฝ้าบ้านเปิด — กล้องเจอคน/พัสดุจะส่งรูปมา']
    if p is not None:
        lines.append(f'⚡ บ้านกินไฟตอนนี้ {p:,.0f} W')
    if sw:
        lines.append('ยังเปิดอยู่: ' + ', '.join(L.esc(s['name']) for s in sw))
    buttons = [[(f"ปิด {s['name'][:22]}", f"haoff:{s['entity']}")] for s in sw[:6]]
    return '\n'.join(lines), buttons


def arrive_card(since_ts: float, kwh_start: float | None) -> str:
    lines = [f'🏠 <b>ถึงบ้านแล้ว</b> {L.now():%H:%M} · โหมดเฝ้าบ้านปิด']
    hours = (time.time() - since_ts) / 3600 if since_ts else 0
    if hours:
        lines.append(f'ไม่อยู่บ้าน {hours:.1f} ชม.')
    k = energy_kwh_now()
    if k is not None and kwh_start is not None and k >= kwh_start:
        lines.append(f'⚡ ระหว่างไม่อยู่ใช้ไฟ {k - kwh_start:.1f} kWh')
    try:
        import camera_watch
        ev = camera_watch.history(hours or 1)
        people = [e for e in ev if e['people'] or e['packages']]
        lines.append(f'📷 กล้องเห็นคน/พัสดุ {len(people)} ครั้ง' + ('' if not people else ':'))
        for e in people[-5:]:
            lines.append(f"• {dt.datetime.fromtimestamp(e['ts'], L.TZ):%H:%M} {L.esc(e['label'])}: "
                         f"{L.esc(e['description'][:80])}")
    except Exception as e:  # camera table may not exist yet
        L.log('arrive recap camera skipped:', e)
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
        if st['pending'] >= 2:
            st = {'state': 'away', 'since': time.time(), 'pending': 0, 'kwh_start': energy_kwh_now(),
                  'geo_ts': st.get('geo_ts', 0)}
            L.kv_set('presence', st)
            text, buttons = leave_card()
            tg.send(text, buttons=buttons)
            return 'away'
    elif st['state'] == 'away' and dist < c['home_m']:
        text = arrive_card(st.get('since', 0), st.get('kwh_start'))
        L.kv_set('presence', {'state': 'home', 'since': time.time(), 'pending': 0, 'geo_ts': st.get('geo_ts', 0)})
        tg.send(text)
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
