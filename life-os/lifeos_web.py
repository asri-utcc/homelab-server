#!/usr/bin/env python3
"""Life OS web app — people (face profiles) + cameras, instead of remembering Telegram commands.

Served behind Caddy at /people/ (dashboard login via forward_auth). Listens on the docker bridge only.
Pure stdlib; heavy face work still goes to Agent Hub workers through people.scan()/enroll().
"""
from __future__ import annotations

import base64
import json
import os
import re
import subprocess
import sys
import threading
import time
import traceback
import uuid
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, quote, urlparse

sys.path.insert(0, str(Path(__file__).resolve().parent))
import camera_watch as CW  # noqa: E402
import lifeos_common as L  # noqa: E402
import people as P  # noqa: E402

HERE = Path(__file__).resolve().parent
WEB = HERE / 'web'
HOST = os.environ.get('LIFEOS_WEB_HOST', '172.17.0.1')
PORT = int(os.environ.get('LIFEOS_WEB_PORT', '8114'))
OUT_ROOT = L.OUT_DIR.resolve()
UPLOADS = L.OUT_DIR / 'faces' / 'uploads'

_snap_lock = threading.Lock()   # camera_watch keeps module-level Mi session/key state
_jobs: dict[str, dict] = {}
_jobs_lock = threading.Lock()


def plain(s: str) -> str:
    return re.sub(r'</?(b|code|i)>', '', s or '')


def ts_text(ts) -> str:
    return L.dt.datetime.fromtimestamp(ts, L.TZ).strftime('%d/%m %H:%M') if ts else ''


def img_url(path) -> str:
    if not path:
        return ''
    try:
        mt = int(Path(path).stat().st_mtime)
    except OSError:
        return ''
    return f"img?p={quote(str(path), safe='')}&v={mt}"


# ── jobs (scan / enroll take minutes on a worker) ───────────────────────────
def start_job(kind: str, fn, *args) -> dict:
    with _jobs_lock:
        busy = [j for j in _jobs.values() if j['status'] == 'running']
        if busy:
            return {'error': f"มีงาน{busy[0]['label']}กำลังทำอยู่ รอให้เสร็จก่อน", 'job': busy[0]['id']}
        jid = uuid.uuid4().hex[:10]
        label = {'scan': 'สแกนหน้า', 'enroll': 'ลงทะเบียนหน้า'}.get(kind, kind)
        _jobs[jid] = {'id': jid, 'kind': kind, 'label': label, 'status': 'running', 'started': time.time(),
                      'result': None, 'error': ''}

    def run():
        try:
            res = fn(*args)
            _jobs[jid].update(status='done', result=res if isinstance(res, dict) else {'message': plain(res)})
        except Exception as e:
            L.log('web job failed', kind, traceback.format_exc()[-600:])
            _jobs[jid].update(status='error', error=str(e)[:400])
        _jobs[jid]['ended'] = time.time()
    threading.Thread(target=run, daemon=True).start()
    return {'job': jid}


# ── read views ──────────────────────────────────────────────────────────────
def camera_labels() -> dict:
    conf = CW.cfg()
    own = [label for _, label, _ in CW.cams(conf)]
    c = P.db()
    seen = [r['camera'] for r in c.execute("SELECT DISTINCT camera FROM faces WHERE camera IS NOT NULL AND camera != '' "
                                           "AND camera != 'enroll'")]
    father = [re.sub(r'\s*\(.*', '', v) for v in (conf.get('disabled_cameras') or {}).values()]
    other = sorted(set(seen + father) - set(own))
    return {'own': own, 'other': other}


def pm2_status(names: list[str]) -> dict:
    try:
        out = subprocess.run(['pm2', 'jlist'], capture_output=True, text=True, timeout=15).stdout
        procs = {p['name']: p for p in json.loads(out[out.find('['):])}
    except Exception:
        return {}
    res = {}
    for n in names:
        p = procs.get(n)
        res[n] = {'status': p['pm2_env']['status'], 'since': ts_text(p['pm2_env'].get('pm_uptime', 0) / 1000),
                  'mem_mb': round(p['monit']['memory'] / 1e6)} if p else {'status': 'missing'}
    return res


def overview() -> dict:
    c = P.db()
    day0 = int(L.now().replace(hour=0, minute=0, second=0, microsecond=0).timestamp())
    q1 = lambda sql, *a: c.execute(sql, a).fetchone()[0]  # noqa: E731
    last_ev = c.execute('SELECT ts, label, description FROM cam_events ORDER BY ts DESC LIMIT 1').fetchone()
    pres = L.kv_get('presence', {}) or {}
    return {
        'people': q1('SELECT COUNT(*) FROM people'),
        'clusters': q1('SELECT COUNT(DISTINCT cluster) FROM faces WHERE cluster IS NOT NULL AND person_id IS NULL'),
        'unnamed_faces': q1('SELECT COUNT(*) FROM faces WHERE cluster IS NOT NULL AND person_id IS NULL'),
        'faces': q1('SELECT COUNT(*) FROM faces'),
        'seen_today': q1("SELECT COUNT(DISTINCT person_id) FROM faces WHERE person_id > 0 AND ts >= ? AND source='cam'", day0),
        'events_24h': q1('SELECT COUNT(*) FROM cam_events WHERE ts > ? AND (people+vehicles+packages+animals) > 0',
                         int(time.time()) - 86400),
        'alerts_24h': q1('SELECT COUNT(*) FROM cam_events WHERE ts > ? AND alert > 0', int(time.time()) - 86400),
        'last_event': dict(last_ev) | {'when': ts_text(last_ev['ts'])} if last_ev else None,
        'presence': {'state': pres.get('state', '?'), 'since': ts_text(pres.get('since'))},
        'services': pm2_status(['lifeos-camwatch', 'go2rtc', 'lifeos-bot']),
        'no_consent': [r['name'] for r in c.execute("SELECT name FROM people WHERE grp='employee' AND consent=0")],
        'cameras': camera_labels(),
        'jobs': [j for j in _jobs.values() if j['status'] == 'running'],
    }


def cluster_list() -> list[dict]:
    c = P.db()
    rows = c.execute('''SELECT cluster, COUNT(*) n, GROUP_CONCAT(DISTINCT camera) cams, MIN(ts) first, MAX(ts) last
                        FROM faces WHERE cluster IS NOT NULL AND person_id IS NULL GROUP BY cluster
                        ORDER BY n DESC, last DESC''').fetchall()
    out = []
    for r in rows:
        faces = [{'id': f['id'], 'img': img_url(f['thumb']), 'when': ts_text(f['ts']), 'camera': f['camera'],
                  'event': f['event_id']}
                 for f in c.execute('''SELECT id, thumb, ts, camera, event_id FROM faces WHERE cluster=? AND person_id IS NULL
                                       AND thumb != '' ORDER BY face_px * frontal DESC LIMIT 12''', (r['cluster'],))]
        out.append({'cluster': r['cluster'], 'n': r['n'], 'cams': (r['cams'] or '').split(','),
                    'first': ts_text(r['first']), 'last': ts_text(r['last']), 'faces': faces})
    return out


def person_row(c, r) -> dict:
    st = c.execute("SELECT COUNT(*) n, MAX(CASE WHEN source='cam' THEN ts END) last, GROUP_CONCAT(DISTINCT camera) cams "
                   'FROM faces WHERE person_id=?', (r['id'],)).fetchone()
    cover = c.execute("SELECT thumb FROM faces WHERE person_id=? AND thumb != '' ORDER BY source='enroll' DESC, "
                      'face_px * frontal DESC LIMIT 1', (r['id'],)).fetchone()
    return {'id': r['id'], 'name': r['name'], 'grp': r['grp'], 'grp_th': P.GROUPS.get(r['grp'], r['grp']),
            'relation': r['relation'], 'note': r['note'], 'places': json.loads(r['places'] or '[]'),
            'hours': r['hours'], 'alert': r['alert'], 'consent': bool(r['consent']), 'faces': st['n'],
            'last': ts_text(st['last']), 'cams': [x for x in (st['cams'] or '').split(',') if x and x != 'enroll'],
            'cover': img_url(cover['thumb']) if cover else ''}


def people_list() -> list[dict]:
    c = P.db()
    return [person_row(c, r) for r in c.execute('SELECT * FROM people ORDER BY grp, name')]


def person_detail(name: str) -> dict:
    c = P.db()
    r = P.get_person(c, name)
    if not r:
        return {'error': f'ไม่รู้จัก {name}'}
    faces = [{'id': f['id'], 'img': img_url(f['thumb']), 'when': ts_text(f['ts']), 'camera': f['camera'],
              'source': f['source'], 'match': f['match']}
             for f in c.execute("SELECT * FROM faces WHERE person_id=? AND thumb != '' ORDER BY ts DESC LIMIT 60", (r['id'],))]
    return person_row(c, r) | {'face_list': faces}


def seen_list(name: str, hours: float) -> list[dict]:
    c = P.db()
    q = '''SELECT f.id, f.ts, f.camera, f.thumb, f.event_id, p.name, p.grp, e.image FROM faces f
           JOIN people p ON p.id = f.person_id LEFT JOIN cam_events e ON e.id = f.event_id
           WHERE f.ts >= ? AND f.source = 'cam' '''
    args: list = [int(time.time() - hours * 3600)]
    if name:
        q += ' AND p.name = ?'
        args.append(name)
    return [{'id': r['id'], 'when': ts_text(r['ts']), 'camera': r['camera'], 'name': r['name'],
             'grp_th': P.GROUPS.get(r['grp'], r['grp']), 'img': img_url(r['thumb']), 'frame': img_url(r['image'])}
            for r in c.execute(q + ' ORDER BY f.ts DESC LIMIT 200', args)]


def events(hours: float, q: str, only_alerts: bool) -> list[dict]:
    rows = CW.history(hours, q)
    if only_alerts:
        rows = [r for r in rows if r.get('alert')]
    return [{'id': r['id'], 'when': ts_text(r['ts']), 'label': r['label'], 'description': r['description'],
             'people': r['people'], 'vehicles': r['vehicles'], 'packages': r['packages'], 'animals': r['animals'],
             'alert': bool(r['alert']), 'img': img_url(r['image'])} for r in reversed(rows[-300:])]


def cameras() -> list[dict]:
    conf = CW.cfg()
    out = []
    for key, label, spec in CW.cams(conf):
        f = CW.SNAP_DIR / f'now-{label}.jpg'
        out.append({'key': key, 'label': label, 'model': spec.get('model', ''),
                    'img': img_url(f) if f.exists() else '',
                    'taken': ts_text(f.stat().st_mtime) if f.exists() else '', 'rule': CW.camera_rule(conf, label)})
    return out


def snap_one(label: str) -> dict:
    conf = CW.cfg()
    for key, lab, spec in CW.cams(conf):
        if lab == label:
            with _snap_lock:
                b = CW.snap_cam(key, spec, hd=True)
            if not b:
                return {'error': f'ดึงภาพ {label} ไม่ได้ (กล้องหลุด/ไม่มีเน็ต)'}
            CW.SNAP_DIR.mkdir(parents=True, exist_ok=True)
            f = CW.SNAP_DIR / f'now-{label}.jpg'
            f.write_bytes(b)
            return {'img': img_url(f), 'taken': ts_text(time.time())}
    return {'error': f'ไม่มีกล้อง {label}'}


# ── writes ──────────────────────────────────────────────────────────────────
def save_person(d: dict) -> dict:
    name = (d.get('name') or '').strip()
    c = P.db()
    r = P.get_person(c, name)
    if not r:
        return {'error': f'ไม่รู้จัก {name}'}
    new = (d.get('new_name') or name).strip()
    if new != name:
        msg = P.rename(name, new)
        if msg.startswith('❌'):
            return {'error': plain(msg)}
    hours = (d.get('hours') or '').strip()
    if hours:
        m = re.fullmatch(r'(\d{1,2})\s*-\s*(\d{1,2})', hours)
        if not m or int(m[1]) > 24 or int(m[2]) > 24:
            return {'error': 'เวลาปกติต้องเป็นแบบ 8-18 (ชั่วโมงเริ่ม-เลิก)'}
        hours = f'{int(m[1])}-{int(m[2])}'
    grp = d.get('grp') if d.get('grp') in P.GROUPS else r['grp']
    alert = d.get('alert') if d.get('alert') in P.ALERTS else r['alert']
    places = [str(p) for p in d.get('places') or [] if str(p).strip()]
    with c:
        c.execute('UPDATE people SET grp=?, relation=?, note=?, places=?, hours=?, alert=?, consent=? WHERE id=?',
                  (grp, (d.get('relation') or '').strip(), (d.get('note') or '').strip(),
                   json.dumps(places, ensure_ascii=False), hours, alert, int(bool(d.get('consent'))), r['id']))
    return {'message': f'บันทึกโปรไฟล์ {new} แล้ว', 'person': person_detail(new)}


def enroll_job(name: str, grp: str, relation: str, data_url: str) -> dict:
    m = re.match(r'data:image/(jpeg|jpg|png|webp);base64,(.+)', data_url or '', re.S)
    if not m:
        return {'error': 'ต้องเป็นรูป JPG/PNG'}
    raw = base64.b64decode(m[2])
    if len(raw) > 12 * 1024 * 1024:
        return {'error': 'รูปใหญ่เกิน 12 MB'}
    if not name.strip() or name.strip().isdigit():
        return {'error': 'ใส่ชื่อก่อน (ห้ามเป็นตัวเลขล้วน)'}
    UPLOADS.mkdir(parents=True, exist_ok=True)
    f = UPLOADS / f'enroll-{int(time.time())}.{"png" if m[1] == "png" else "jpg"}'
    f.write_bytes(raw)
    if m[1] != 'jpeg' and m[1] != 'jpg':  # worker job expects .jpg bytes it can decode; convert
        from PIL import Image
        j = f.with_suffix('.jpg')
        Image.open(f).convert('RGB').save(j, 'JPEG', quality=92)
        f.unlink(missing_ok=True)
        f = j
    def work():
        try:
            return {'message': plain(P.enroll(name.strip(), f, grp or None, relation or None))}
        finally:
            f.unlink(missing_ok=True)   # the face crop is kept as a thumb; the full photo is not needed
    return start_job('enroll', work)


def rules_get() -> dict:
    conf = CW.cfg()
    return {'rules': {label: CW.camera_rule(conf, label) for _, label, _ in CW.cams(conf)},
            'night_alert': conf.get('night_alert', True), 'max_alerts_per_hour': conf.get('max_alerts_per_hour', 3),
            'arrival_grace_min': conf.get('arrival_grace_min', 15)}


def _win(v):
    if not v or not isinstance(v, (list, tuple)) or len(v) != 2:
        return None
    a, b = int(v[0]), int(v[1])
    if not (0 <= a <= 23 and 0 <= b <= 23):
        raise ValueError('ชั่วโมงต้องอยู่ระหว่าง 0-23')
    return [a, b]


def rules_save(d: dict) -> dict:
    conf = CW.cfg()
    labels = [label for _, label, _ in CW.cams(conf)]
    try:
        rules = conf.get('camera_rules') or {}
        for label, r in (d.get('rules') or {}).items():
            if label not in labels:
                continue
            new = dict(rules.get(label) or {})
            new['alerts'] = bool(r.get('alerts', True))
            new['suspicious'] = bool(r.get('suspicious'))
            new['away'] = bool(r.get('away'))
            for k in ('people_hours', 'packages'):
                new[k] = _win(r.get(k)) or []   # [] = off (a missing key would fall back to the built-in default)
            if r.get('alert_cooldown'):
                new['alert_cooldown'] = max(60, min(86400, int(r['alert_cooldown'])))
            rules[label] = new
        conf['camera_rules'] = rules
        conf['night_alert'] = bool(d.get('night_alert', conf.get('night_alert', True)))
        conf['max_alerts_per_hour'] = max(1, min(30, int(d.get('max_alerts_per_hour', conf.get('max_alerts_per_hour', 3)))))
        conf['arrival_grace_min'] = max(0, min(120, int(d.get('arrival_grace_min', conf.get('arrival_grace_min', 15)))))
    except (TypeError, ValueError) as e:
        return {'error': f'ค่าไม่ถูกต้อง: {e}'}
    tmp = CW.CONFIG.with_suffix('.json.tmp')
    tmp.write_text(json.dumps(conf, ensure_ascii=False, indent=1))
    tmp.replace(CW.CONFIG)   # camwatch re-reads cameras.json every loop — no restart needed
    return {'message': 'บันทึกกฎแล้ว มีผลรอบถัดไปของ camwatch (ไม่เกิน ~20 วิ)'} | rules_get()


def msg(s: str) -> dict:
    s = plain(s)
    return {'error': s.lstrip('❌ ')} if s.startswith('❌') else {'message': s}


# ── HTTP ────────────────────────────────────────────────────────────────────
GET = {
    'api/overview': lambda q: overview(),
    'api/clusters': lambda q: cluster_list(),
    'api/people': lambda q: {'people': people_list(), 'groups': P.GROUPS, 'alerts': P.ALERTS,
                             'cameras': camera_labels()},
    'api/person': lambda q: person_detail(q.get('name', '')),
    'api/seen': lambda q: seen_list(q.get('name', ''), float(q.get('hours') or 48)),
    'api/events': lambda q: events(float(q.get('hours') or 24), q.get('q', ''), q.get('alerts') == '1'),
    'api/cameras': lambda q: cameras(),
    'api/rules': lambda q: rules_get(),
    'api/job': lambda q: _jobs.get(q.get('id', ''), {'error': 'ไม่พบงาน'}),
}
POST = {
    'api/snap': lambda d: snap_one(d.get('label', '')),
    'api/cluster/name': lambda d: msg(P.name_cluster(int(d['cluster']), d.get('name', ''), d.get('grp') or None,
                                                     d.get('relation') or None)),
    'api/cluster/merge': lambda d: msg(P.merge(int(d['a']), int(d['b']))),
    'api/cluster/junk': lambda d: msg(P.junk(int(d['cluster']))),
    'api/face/move': lambda d: msg(P.move_face(int(d['id']), str(d.get('to', '')))),
    'api/person/save': save_person,
    'api/person/forget': lambda d: msg(P.forget(d['name'])) if d.get('confirm') == d.get('name')
    else {'error': 'พิมพ์ชื่อให้ตรงเพื่อยืนยันการลบ'},
    'api/scan': lambda d: start_job('scan', P.scan, float(d['hours']) if d.get('hours') else None),
    'api/enroll': lambda d: enroll_job(d.get('name', ''), d.get('grp', ''), d.get('relation', ''), d.get('image', '')),
    'api/rules': rules_save,
}


class H(BaseHTTPRequestHandler):
    server_version = 'lifeos-web'

    def log_message(self, *a):
        pass

    def _send(self, code: int, body: bytes, ctype: str, cache: str = 'no-store'):
        self.send_response(code)
        self.send_header('Content-Type', ctype)
        self.send_header('Content-Length', str(len(body)))
        self.send_header('Cache-Control', cache)
        self.send_header('X-Content-Type-Options', 'nosniff')
        self.end_headers()
        self.wfile.write(body)

    def _json(self, obj, code: int = 200):
        self._send(code, json.dumps(obj, ensure_ascii=False).encode(), 'application/json; charset=utf-8')

    def _path(self):
        u = urlparse(self.path)
        return u.path.lstrip('/').removeprefix('people/'), {k: v[0] for k, v in parse_qs(u.query).items()}

    def do_GET(self):
        path, q = self._path()
        try:
            if path in ('', 'index.html'):
                return self._send(200, (WEB / 'people.html').read_bytes(), 'text/html; charset=utf-8')
            if path == 'img':
                p = Path(q.get('p', '')).resolve()
                if not p.is_relative_to(OUT_ROOT) or p.suffix.lower() not in ('.jpg', '.jpeg', '.png') or not p.is_file():
                    return self._send(404, b'not found', 'text/plain')
                return self._send(200, p.read_bytes(), 'image/png' if p.suffix == '.png' else 'image/jpeg',
                                  'private, max-age=86400')
            if path == 'healthz':
                return self._json({'ok': True})
            if path in GET:
                return self._json(GET[path](q))
            L.log('web 404', self.path)
            self._send(404, b'not found', 'text/plain')
        except Exception as e:
            L.log('web GET error', path, traceback.format_exc()[-800:])
            self._json({'error': str(e)[:300]}, 500)

    def do_POST(self):
        path, _ = self._path()
        if self.headers.get('X-Requested-With') != 'lifeos':   # custom header → browsers must preflight (no CSRF)
            return self._json({'error': 'forbidden'}, 403)
        if path not in POST:
            return self._json({'error': 'not found'}, 404)
        n = int(self.headers.get('Content-Length') or 0)
        if n > 20 * 1024 * 1024:
            return self._json({'error': 'ข้อมูลใหญ่เกินไป'}, 413)
        try:
            d = json.loads(self.rfile.read(n) or b'{}')
            res = POST[path](d)
            self._json(res, 400 if isinstance(res, dict) and res.get('error') and 'job' not in res else 200)
        except (KeyError, ValueError) as e:
            self._json({'error': f'ข้อมูลไม่ครบ/ไม่ถูกต้อง: {e}'}, 400)
        except Exception as e:
            L.log('web POST error', path, traceback.format_exc()[-800:])
            self._json({'error': str(e)[:300]}, 500)


def main():
    srv = ThreadingHTTPServer((HOST, PORT), H)
    srv.daemon_threads = True
    L.log(f'lifeos-web on http://{HOST}:{PORT}')
    srv.serve_forever()


if __name__ == '__main__':
    main()
