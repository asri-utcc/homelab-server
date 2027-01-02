#!/usr/bin/env python3
"""AI camera watch (#5) — "who came to the front of the house yesterday?"

Loop (PM2 `lifeos-camwatch`): every INTERVAL s grab a 640×360 snapshot per camera via
HA camera_proxy, compare with the previous frame (tiny grayscale diff, timestamp
watermark masked) → only frames that changed go to Gemini flash-lite vision (cloud, no
local model). Each event is stored (description, people/vehicles/packages/animals) in
life-os.db + the JPEG, and Telegram gets a photo when it matters:
  person/package while Away Mode is on (presence_watch sets it) or at night 23:00–05:00.
Budget guard: ≤ MAX_CALLS_HOUR vision calls/hour, per-camera cooldown.

  camera_watch.py loop | once | history [--hours 24] [--q "พัสดุ"] | snap
"""
from __future__ import annotations

import argparse
import base64
import io
import json
import re
import sqlite3
import sys
import time
import urllib.request
from pathlib import Path

from PIL import Image, ImageChops, ImageStat

sys.path.insert(0, str(Path(__file__).resolve().parent))
import lifeos_common as L  # noqa: E402

CONFIG = L.STATE_DIR / 'cameras.json'
SNAP_DIR = L.OUT_DIR / 'camera'
DEFAULT_CAMS = {
    'camera.chuangmi_046a01_f193_camera_control': 'หน้าบ้าน',
    'camera.chuangmi_046a01_0197_camera_control': 'ร้าน',
    'camera.isa_500dh_7aa9_camera_control': 'นอกบ้าน2',
    'camera.mxiang_c301_fa98_camera_control': 'C301',
}
INTERVAL = 20
DIFF_THRESHOLD = 9.0
COOLDOWN = 90
ALERT_COOLDOWN = 600  # Minimum seconds between Telegram photo alerts per camera (DB still logs every COOLDOWN)
MAX_ALERTS_PER_HOUR = 3  # Cap Telegram alerts per camera per rolling hour to prevent floods
MAX_CALLS_HOUR = 90
KEEP_DAYS = 14
DEFAULT_CAMERA_RULES = {
    'หน้าบ้าน': {'away': True, 'night': [23, 5], 'alert_cooldown': 600},
    'นอกบ้าน2': {'away': True, 'night': [23, 5], 'alert_cooldown': 600},
    # ร้าน & C301 มีคนทำงานช่วงกลางวัน/หัวค่ำ — บันทึกประวัติลง DB ตลอด แต่แจ้ง Telegram เฉพาะกลางดึกจริงๆ
    'ร้าน': {'away': False, 'night': [23, 5], 'alert_cooldown': 900},
    'C301': {'away': False, 'night': [2, 5], 'alert_cooldown': 900},
}


def cfg() -> dict:
    if not CONFIG.exists():
        CONFIG.write_text(json.dumps({
            'cameras': DEFAULT_CAMS,
            'interval': INTERVAL,
            'diff': DIFF_THRESHOLD,
            'night_alert': True,
            'alert_cooldown': ALERT_COOLDOWN,
            'max_alerts_per_hour': MAX_ALERTS_PER_HOUR,
            'camera_rules': DEFAULT_CAMERA_RULES,
        }, ensure_ascii=False, indent=1))
    return json.loads(CONFIG.read_text())


def db() -> sqlite3.Connection:
    c = L.life_db()
    c.execute('''CREATE TABLE IF NOT EXISTS cam_events (id INTEGER PRIMARY KEY AUTOINCREMENT, ts INTEGER, camera TEXT,
        label TEXT, diff REAL, description TEXT, people INTEGER, vehicles INTEGER, packages INTEGER, animals INTEGER,
        alert INTEGER, image TEXT)''')
    return c


def snap(entity: str) -> bytes | None:
    try:
        req = urllib.request.Request(f'{L.HA_URL}/api/camera_proxy/{entity}',
                                     headers={'Authorization': f'Bearer {L.ha_token()}'})
        with urllib.request.urlopen(req, timeout=20) as r:
            return r.read()
    except Exception:
        return None


def small(jpeg: bytes) -> Image.Image:
    im = Image.open(io.BytesIO(jpeg)).convert('L').resize((160, 90))
    im.paste(0, (0, 0, 160, 9))  # mask the burnt-in clock watermark (top strip)
    return im


def vision(jpeg: bytes, label: str) -> dict:
    prompt = (f'ภาพจากกล้องวงจรปิด "{label}" ที่บ้าน ตอบ JSON: {{"people":<จำนวนคน>,"vehicles":<จำนวนรถที่มีคนขับหรือกำลังเคลื่อนที่ ไม่นับรถ/มอไซค์ที่จอดนิ่ง'
              'จอดใหม่ ไม่นับรถที่จอดประจำ>,"packages":<พัสดุ/กล่องที่วางหรือถือมา>,"animals":<สัตว์>,'
              '"description":"บรรยายสั้นภาษาไทย ≤120 ตัวอักษร เน้นคนทำอะไร ใส่เสื้อสีอะไร"}. '
              'ถ้าไม่มีอะไรเคลื่อนไหวสำคัญ (แค่แสง/เงา/ฝน) ให้ทุกค่า 0 และ description "ไม่มีความเคลื่อนไหวสำคัญ"')
    raw = L.gemini_text(prompt, parts=[{'inline_data': {'mime_type': 'image/jpeg',
                                                         'data': base64.b64encode(jpeg).decode()}}], json_mode=True)
    try:
        d = json.loads(raw)
    except ValueError:
        d = json.loads(re.search(r'\{.*\}', raw, re.S).group(0))
    return d if isinstance(d, dict) else (d[0] if d else {})


def _in_hour_window(hour: int, window) -> bool:
    if not window or not isinstance(window, (list, tuple)) or len(window) != 2:
        return False
    start_h, end_h = int(window[0]), int(window[1])
    if start_h == end_h:
        return False
    if start_h < end_h:
        return start_h <= hour < end_h
    return hour >= start_h or hour < end_h


def camera_rule(conf: dict, label: str) -> dict:
    rules = conf.get('camera_rules') or {}
    base = DEFAULT_CAMERA_RULES.get(label, {'away': True, 'night': [23, 5],
                                            'alert_cooldown': conf.get('alert_cooldown', ALERT_COOLDOWN)})
    custom = rules.get(label) if isinstance(rules, dict) else None
    if isinstance(custom, dict):
        return {**base, **custom}
    return base


def should_alert(d: dict, label: str, conf: dict | None = None) -> bool:
    if not (d.get('people') or d.get('packages')):
        return False
    conf = conf or cfg()
    rule = camera_rule(conf, label)
    if rule.get('enabled', True) is False:
        return False
    away = L.kv_get('presence', {}).get('state') == 'away'
    if away and rule.get('away', True):
        return True
    if conf.get('night_alert', True) and rule.get('night'):
        return _in_hour_window(L.now().hour, rule['night'])
    return False


def loop(once: bool = False):
    prev: dict[str, Image.Image] = {}
    last_call: dict[str, float] = {}
    last_alert: dict[str, float] = {}
    alert_times: dict[str, list[float]] = {}
    calls: list[float] = []
    SNAP_DIR.mkdir(parents=True, exist_ok=True)
    tg = L.Telegram()
    last_prune = 0.0
    while True:
        conf = cfg()
        t0 = time.time()
        for entity, label in conf['cameras'].items():
            jpeg = snap(entity)
            if not jpeg:
                continue
            im = small(jpeg)
            p = prev.get(entity)
            prev[entity] = im
            if p is None and not once:
                continue
            # once = on-demand check: no previous frame to diff against, so always ask vision
            diff = ImageStat.Stat(ImageChops.difference(im, p)).mean[0] if p is not None else -1.0
            calls[:] = [c for c in calls if t0 - c < 3600]
            if not once and (diff < conf.get('diff', DIFF_THRESHOLD) or t0 - last_call.get(entity, 0) < COOLDOWN
                             or len(calls) >= MAX_CALLS_HOUR):
                continue
            last_call[entity] = t0
            calls.append(t0)
            try:
                d = vision(jpeg, label)
            except Exception as e:
                L.log('vision failed', label, e)
                continue
            interesting = any(int(d.get(k) or 0) for k in ('people', 'vehicles', 'packages', 'animals'))
            img = ''
            if interesting:
                img = str(SNAP_DIR / f"{L.now():%Y%m%d-%H%M%S}-{label}.jpg")
                Path(img).write_bytes(jpeg)
            rule = camera_rule(conf, label)
            cam_cd = int(rule.get('alert_cooldown', conf.get('alert_cooldown', ALERT_COOLDOWN)))
            max_hr = int(rule.get('max_alerts_per_hour', conf.get('max_alerts_per_hour', MAX_ALERTS_PER_HOUR)))
            recent_alerts = [ts for ts in alert_times.get(entity, []) if t0 - ts < 3600]
            alert_times[entity] = recent_alerts
            wants_alert = interesting and should_alert(d, label, conf)
            throttled = wants_alert and (
                (t0 - last_alert.get(entity, 0) < cam_cd) or (len(recent_alerts) >= max_hr)
            )
            alert = wants_alert and not throttled
            with db() as c:
                c.execute('INSERT INTO cam_events(ts,camera,label,diff,description,people,vehicles,packages,animals,'
                          'alert,image) VALUES(?,?,?,?,?,?,?,?,?,?,?)',
                          (int(t0), entity, label, round(diff, 1), d.get('description', ''), int(d.get('people') or 0),
                           int(d.get('vehicles') or 0), int(d.get('packages') or 0), int(d.get('animals') or 0),
                           int(alert), img))
            tag = ' [alert]' if alert else (' [throttled]' if throttled else '')
            L.log(f'{label} diff={diff:.1f}{tag} → {d.get("description")}')
            if alert and img:
                last_alert[entity] = t0
                recent_alerts.append(t0)
                tg.send_file(img, caption=f"📷 <b>{L.esc(label)}</b> {L.now():%H:%M}\n{L.esc(d.get('description', ''))}",
                             method='sendPhoto', field='photo')
        if t0 - last_prune > 3600:
            prune()
            last_prune = t0
        if once:
            return
        time.sleep(max(3, conf.get('interval', INTERVAL) - (time.time() - t0)))


def prune():
    cutoff = time.time() - KEEP_DAYS * 86400
    for f in SNAP_DIR.glob('*.jpg'):
        if f.stat().st_mtime < cutoff:
            f.unlink(missing_ok=True)
    with db() as c:
        c.execute('DELETE FROM cam_events WHERE ts<?', (int(cutoff),))


def history(hours: float = 24, q: str = '') -> list[dict]:
    with db() as c:
        rows = c.execute('SELECT * FROM cam_events WHERE ts>? AND (people+vehicles+packages+animals)>0 '
                         'ORDER BY ts', (int(time.time() - hours * 3600),)).fetchall()
    out = [dict(r) for r in rows]
    if q:
        words = [w for w in re.split(r'\s+', q) if w]
        keys = {'คน': 'people', 'พัสดุ': 'packages', 'รถ': 'vehicles', 'สัตว์': 'animals', 'หมา': 'animals',
                'แมว': 'animals'}
        out = [r for r in out if any(w in (r['description'] or '') or w in r['label'] or
                                     (keys.get(w) and r[keys[w]]) for w in words)]
    return out


def render_history(rows: list[dict], hours: float) -> str:
    if not rows:
        return f'📷 {hours:g} ชม.ที่ผ่านมา ไม่มีคน/รถ/พัสดุ/สัตว์ในกล้อง'
    import datetime as dt
    lines = [f'📷 <b>เหตุการณ์กล้อง {hours:g} ชม.</b> ({len(rows)} ครั้ง)']
    for r in rows[-25:]:
        t = dt.datetime.fromtimestamp(r['ts'], L.TZ)
        icons = '🧍' * min(r['people'], 3) + '📦' * min(r['packages'], 2) + '🚗' * min(r['vehicles'], 2) + \
            '🐾' * min(r['animals'], 2)
        lines.append(f"{t:%d/%m %H:%M} {L.esc(r['label'])} {icons} {L.esc(r['description'][:90])}")
    return '\n'.join(lines)


def main() -> int:
    ap = argparse.ArgumentParser()
    sub = ap.add_subparsers(dest='cmd', required=True)
    sub.add_parser('loop')
    sub.add_parser('once')
    h = sub.add_parser('history')
    h.add_argument('--hours', type=float, default=24)
    h.add_argument('--q', default='')
    sub.add_parser('snap')
    a = ap.parse_args()
    if a.cmd == 'loop':
        loop()
    elif a.cmd == 'once':
        loop(once=True)
    elif a.cmd == 'history':
        print(render_history(history(a.hours, a.q), a.hours))
    elif a.cmd == 'snap':
        for e, label in cfg()['cameras'].items():
            b = snap(e)
            if b:
                f = SNAP_DIR / f'now-{label}.jpg'
                SNAP_DIR.mkdir(parents=True, exist_ok=True)
                f.write_bytes(b)
                print(f)
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
