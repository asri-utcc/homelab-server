#!/usr/bin/env python3
"""AI camera watch (#5) — "who came to the front of the house yesterday?"

Loop (PM2 `lifeos-camwatch`): every INTERVAL s grab a small frame per camera, compare with the
previous one (tiny grayscale diff, timestamp watermark masked) → only frames that changed go to
AI Gateway vision (Gemini Web Hydrogen → Claude Haiku, subscription quota, no local model), using a full-res frame. Each event is stored
(description, people/vehicles/packages/animals) in life-os.db + the JPEG.

Camera sources (cameras.json → "cameras"):
  "camera.xxx": "label"                         HA camera_proxy (old style; Mi cameras there only
                                                expose the last motion clip, not live view)
  "xiaomi:<did>[:<ch>]": {"label", "did", "model", "channel", "hd"}
                                                live P2P frame via local go2rtc (PM2 `go2rtc`,
                                                127.0.0.1:1984); keys from xiaomi_cam.MiCam.miss_url

Telegram alerts must make sense for a house where the family is home all day, so "owner is
away" alone never alerts. Per-camera rules (camera_rules.<label>):
  people_hours [22,5]   person outside in this window      packages [7,21]  parcel delivered
  suspicious true       Gemini flags clear intrusion-like behaviour (any time)
  alerts false          log only (indoor camera)          away true        old away-mode (opt-in)
and nothing alerts within arrival_grace_min of the owner arriving home (that person is him).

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
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

from PIL import Image, ImageChops, ImageStat

sys.path.insert(0, str(Path(__file__).resolve().parent))
import lifeos_common as L  # noqa: E402

CONFIG = L.STATE_DIR / 'cameras.json'
SNAP_DIR = L.OUT_DIR / 'camera'
# บ้านของ Asri: กล้องนอกบ้าน2 (CW500 Dual, 2 เลนส์) + กล้องในบ้าน (PTZ ipc019).
# กล้อง chuangmi 046a01 / C301 / CW500 ตัวที่ 2 อยู่บ้านอาเยาะ (บ้านพ่อ) — ไม่ได้เฝ้า
DEFAULT_CAMS = {
    'xiaomi:1153316080:1': {'label': 'ประตูรั้ว', 'did': '1153316080', 'model': 'isa.camera.500dh', 'hd': '3'},
    'xiaomi:1153316080:2': {'label': 'โรงรถ', 'did': '1153316080', 'model': 'isa.camera.500dh', 'channel': 2,
                            'hd': '3'},
    'xiaomi:447952377': {'label': 'ในบ้าน', 'did': '447952377', 'model': 'chuangmi.camera.ipc019', 'hd': 'hd'},
}
GO2RTC = 'http://127.0.0.1:1984'
KEY_MAX_AGE = 6 * 3600  # re-fetch P2P keys at least this often (also on any failure)
INTERVAL = 20
DIFF_THRESHOLD = 9.0
COOLDOWN = 90
ALERT_COOLDOWN = 600  # Minimum seconds between Telegram photo alerts per camera (DB still logs every COOLDOWN)
MAX_ALERTS_PER_HOUR = 3  # Cap Telegram alerts per camera per rolling hour to prevent floods
MAX_CALLS_HOUR = 90
KEEP_DAYS = 14
# ครอบครัว (ภรรยา/ลูก) อยู่บ้านทั้งวัน → คนเดินไปมากลางวันคือเรื่องปกติ ไม่แจ้ง
DEFAULT_CAMERA_RULES = {
    'ประตูรั้ว': {'people_hours': [22, 5], 'packages': [7, 21], 'suspicious': True, 'alert_cooldown': 900},
    'โรงรถ': {'people_hours': [22, 5], 'suspicious': True, 'alert_cooldown': 900},
    'ในบ้าน': {'alerts': False},
}
CAMERA_CONTEXT = {
    'ประตูรั้ว': 'กล้องนอกบ้านมองลานหน้าบ้านถึงประตูรั้วและถนน',
    'โรงรถ': 'กล้องนอกบ้านมองโรงจอดรถและระเบียงข้างบ้าน มีรถ SUV สีดำจอดชาร์จไฟประจำ',
    'ในบ้าน': 'กล้องในห้องนั่งเล่น ภรรยาและลูกเล็กๆ อยู่ประจำ',
}
ARRIVAL_GRACE_MIN = 15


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
            'arrival_grace_min': ARRIVAL_GRACE_MIN,
        }, ensure_ascii=False, indent=1))
    return json.loads(CONFIG.read_text())


def cams(conf: dict) -> list[tuple[str, str, dict]]:
    """[(key, label, spec)] — spec {} for HA entities, xiaomi dict otherwise."""
    out = []
    for key, v in conf['cameras'].items():
        if isinstance(v, dict):
            out.append((key, v.get('label', key), v))
        else:
            out.append((key, v, {}))
    return out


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


_mi = None
_keys_at: dict[str, float] = {}


def _stream_name(key: str, hd: bool) -> str:
    return re.sub(r'[^a-z0-9]+', '_', key.lower()) + ('_hd' if hd else '')


def _register(key: str, spec: dict) -> None:
    """Fetch fresh P2P keys and (re)define both the sd and hd go2rtc streams for this camera."""
    global _mi
    import xiaomi_cam
    if _mi is None:
        _mi = xiaomi_cam.MiCam()
    ip = spec.get('ip') or xiaomi_cam.device_ip(spec['did'])
    for hd in (False, True):
        url = _mi.miss_url(spec['did'], spec['model'], ip, spec.get('channel'),
                           spec.get('hd', 'hd') if hd else spec.get('sd', 'sd'))
        req = urllib.request.Request(f'{GO2RTC}/api/streams?' + urllib.parse.urlencode(
            {'name': _stream_name(key, hd), 'src': url}), method='PUT')
        try:
            urllib.request.urlopen(req, timeout=10).read()
        except urllib.error.HTTPError as e:  # stream is added first; only the config-file persist fails (wanted)
            if b'config file disabled' not in e.read():
                raise
    _keys_at[key] = time.time()


def _frame(key: str, hd: bool) -> bytes | None:
    try:
        with urllib.request.urlopen(f'{GO2RTC}/api/frame.jpeg?src={_stream_name(key, hd)}', timeout=30) as r:
            b = r.read()
        return b if b[:3] == b'\xff\xd8\xff' else None
    except Exception:
        return None


def snap_cam(key: str, spec: dict, hd: bool = False) -> bytes | None:
    if not spec:
        return snap(key)
    for attempt in range(2):
        try:
            if attempt or time.time() - _keys_at.get(key, 0) > KEY_MAX_AGE:
                _register(key, spec)
        except Exception as e:
            L.log('xiaomi register failed', spec.get('label'), e)
            return None
        b = _frame(key, hd)
        if b:
            return b
    return None


def small(jpeg: bytes) -> Image.Image:
    im = Image.open(io.BytesIO(jpeg)).convert('L').resize((160, 90))
    im.paste(0, (0, 0, 160, 9))  # mask the burnt-in clock watermark (top strip)
    return im


def vision(jpeg: bytes, label: str) -> dict:
    ctx = CAMERA_CONTEXT.get(label, '')
    prompt = (f'ภาพจากกล้องวงจรปิด "{label}" ที่บ้าน ({ctx}). ครอบครัวอยู่บ้านตลอด คนในบ้านเดินไปมาเป็นเรื่องปกติ. '
              'ตอบ JSON: {"people":<จำนวนคน>,"vehicles":<จำนวนรถที่มีคนขับหรือกำลังเคลื่อนที่ ไม่นับรถ/มอไซค์ที่จอดนิ่ง>,'
              '"packages":<พัสดุ/กล่องที่เพิ่งวางไว้หรือคนส่งของถือมา ไม่นับของที่วางประจำ>,"animals":<สัตว์>,'
              '"suspicious":<true เฉพาะพฤติกรรมน่าสงสัยชัดเจน เช่น ปีนรั้ว งัดประตู/รถ ส่องเข้าบ้าน ขนของออกไป '
              'ปิดหน้าเดินวนตอนกลางคืน — คนในบ้าน เด็กเล่น คนส่งของ แขกยืนคุย = false>,'
              '"description":"บรรยายสั้นภาษาไทย ≤120 ตัวอักษร เน้นคนทำอะไร ใส่เสื้อสีอะไร"}. '
              'ถ้าไม่มีอะไรเคลื่อนไหวสำคัญ (แค่แสง/เงา/ฝน) ให้ทุกค่า 0/false และ description "ไม่มีความเคลื่อนไหวสำคัญ"')
    raw = L.gemini_text(prompt, parts=[{'inline_data': {'mime_type': 'image/jpeg',
                                                         'data': base64.b64encode(jpeg).decode()}}], json_mode=True)
    try:
        d = json.loads(raw)
    except ValueError:
        d = json.loads(re.search(r'\{.*\}', raw, re.S).group(0))
    return d if isinstance(d, dict) else (d[0] if d else {})


def vision_jpeg(jpeg: bytes, max_w: int = 1280) -> bytes:
    """Downscale 2.5K frames before upload/storage — enough detail for Gemini, ~5× fewer bytes."""
    im = Image.open(io.BytesIO(jpeg))
    if im.width <= max_w:
        return jpeg
    im = im.convert('RGB').resize((max_w, round(im.height * max_w / im.width)))
    buf = io.BytesIO()
    im.save(buf, 'JPEG', quality=85)
    return buf.getvalue()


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
    base = DEFAULT_CAMERA_RULES.get(label, {'people_hours': [22, 5], 'suspicious': True,
                                            'alert_cooldown': conf.get('alert_cooldown', ALERT_COOLDOWN)})
    custom = rules.get(label) if isinstance(rules, dict) else None
    if isinstance(custom, dict):
        return {**base, **custom}
    return base


def _yes(v) -> bool:
    return v is True or str(v).lower() in ('true', '1')


def alert_reason(d: dict, label: str, conf: dict | None = None) -> str:
    """'' = log only. Otherwise a short Thai reason shown in the Telegram caption."""
    conf = conf or cfg()
    rule = camera_rule(conf, label)
    if rule.get('alerts', True) is False or rule.get('enabled', True) is False:
        return ''
    pres = L.kv_get('presence', {})
    grace = float(conf.get('arrival_grace_min', ARRIVAL_GRACE_MIN)) * 60
    if pres.get('state') == 'home' and time.time() - float(pres.get('since') or 0) < grace:
        return ''  # เจ้าของบ้านเพิ่งกลับถึงบ้าน — คนที่เห็นก็คือตัวเขาเอง
    hour = L.now().hour
    people, packages = int(d.get('people') or 0), int(d.get('packages') or 0)
    if rule.get('suspicious') and _yes(d.get('suspicious')):
        return '⚠️ พฤติกรรมน่าสงสัย'
    if people and conf.get('night_alert', True) and _in_hour_window(hour, rule.get('people_hours')):
        return '🌙 มีคนนอกบ้านตอนกลางคืน'
    if packages and _in_hour_window(hour, rule.get('packages')):
        return '📦 มีพัสดุมาส่ง'
    if rule.get('away') and pres.get('state') == 'away' and (people or packages):
        return '🏃 มีคนตอนไม่อยู่บ้าน'  # opt-in only (camera_rules.<label>.away = true)
    return ''


def should_alert(d: dict, label: str, conf: dict | None = None) -> bool:
    return bool(alert_reason(d, label, conf))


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
        for entity, label, spec in cams(conf):
            jpeg = snap_cam(entity, spec)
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
            if spec:  # the sd frame was only for diffing; vision + Telegram get the full-res lens
                jpeg = vision_jpeg(snap_cam(entity, spec, hd=True) or jpeg)
            try:
                d = vision(jpeg, label)
            except Exception as e:
                L.log('vision failed', label, e)
                continue
            interesting = any(int(d.get(k) or 0) for k in ('people', 'vehicles', 'packages', 'animals')) or \
                _yes(d.get('suspicious'))
            img = ''
            if interesting:
                img = str(SNAP_DIR / f"{L.now():%Y%m%d-%H%M%S}-{label}.jpg")
                Path(img).write_bytes(jpeg)
            rule = camera_rule(conf, label)
            cam_cd = int(rule.get('alert_cooldown', conf.get('alert_cooldown', ALERT_COOLDOWN)))
            max_hr = int(rule.get('max_alerts_per_hour', conf.get('max_alerts_per_hour', MAX_ALERTS_PER_HOUR)))
            recent_alerts = [ts for ts in alert_times.get(entity, []) if t0 - ts < 3600]
            alert_times[entity] = recent_alerts
            reason = alert_reason(d, label, conf) if interesting else ''
            wants_alert = bool(reason)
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
            L.log(f'{label} diff={diff:.1f}{tag} → {d.get("description")}'
                  + (' [suspicious]' if _yes(d.get('suspicious')) else ''))
            if alert and img:
                last_alert[entity] = t0
                recent_alerts.append(t0)
                tg.send_file(img, caption=f"📷 <b>{L.esc(label)}</b> {L.now():%H:%M} · {reason}\n"
                                     f"{L.esc(d.get('description', ''))}",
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
        for e, label, spec in cams(cfg()):
            b = snap_cam(e, spec, hd=True)
            if b:
                f = SNAP_DIR / f'now-{label}.jpg'
                SNAP_DIR.mkdir(parents=True, exist_ok=True)
                f.write_bytes(b)
                print(f)
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
