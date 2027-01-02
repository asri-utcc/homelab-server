#!/usr/bin/env python3
"""Known-people profiles + face recognition for Life OS camwatch.

Flow:
  scan     camwatch events with people>0 → face job on an Agent Hub worker (face/face_job.py:
           SCRFD + ArcFace, never on homelab) → faces + 512-d embeddings in life-os.db
  match    good-quality faces are matched to named people (centroid cosine); the rest are
           grouped into numbered clusters "#N" waiting for a name
  name     the owner names a cluster (/who 3 อามีนะห์ ครอบครัว เมีย) → profile + all its faces
  enroll   a clear photo sent with /enroll <name> seeds a profile directly

Only faces that pass the quality gate (size, detector score, frontal, sharpness) are matched or
clustered; the rest are kept for history only. Unnamed faces are purged after UNNAMED_KEEP_DAYS.
Pure stdlib on homelab (no numpy): vectors are 512 floats, people/clusters are few.
"""
from __future__ import annotations

import argparse
import json
import math
import re
import shutil
import subprocess
import sys
import time
from array import array
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import lifeos_common as L  # noqa: E402

HERE = Path(__file__).resolve().parent
THUMBS = L.OUT_DIR / 'faces' / 'thumbs'
JOB_DIR = Path('/tmp/lifeos-face-job')
AGENT_CTL = '/home/dev/.local/bin/agent-ctl'
CACHE_KEY = 'face-ort-v1'
SETUP = ('python -m venv venv && (if exist venv\\Scripts\\python.exe (venv\\Scripts\\python -m pip install numpy '
         'opencv-python-headless onnxruntime) else (venv/bin/python -m pip install numpy opencv-python-headless onnxruntime))')
MAX_BATCH = 200
UNNAMED_KEEP_DAYS = 30

# quality gate (face_px is in original-frame pixels)
MIN_FACE_PX, MIN_SCORE, MIN_FRONTAL, MIN_BLUR = 24, 0.5, 0.35, 20.0
MATCH_THR = 0.45     # face ↔ named person centroid
CLUSTER_THR = 0.42   # face ↔ unnamed cluster centroid

GROUPS = {'family': 'ครอบครัว', 'relative': 'ญาติ', 'employee': 'ลูกจ้าง', 'friend': 'เพื่อน', 'other': 'อื่นๆ'}
GROUP_ALIASES = {v: k for k, v in GROUPS.items()} | {k: k for k in GROUPS} | {'ลูกน้อง': 'employee', 'พนักงาน': 'employee',
                                                                                'บ้าน': 'family', 'พี่น้อง': 'relative'}
ALERTS = {'never': 'ไม่แจ้งเลย', 'unusual': 'แจ้งเมื่อผิดที่ผิดเวลา', 'always': 'แจ้งทุกครั้ง'}
ALERT_ALIASES = {'ไม่แจ้ง': 'never', 'ผิดปกติ': 'unusual', 'ทุกครั้ง': 'always'} | {k: k for k in ALERTS}


# ── DB ──────────────────────────────────────────────────────────────────────
def db():
    c = L.life_db()
    c.executescript('''
    CREATE TABLE IF NOT EXISTS people (
        id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE NOT NULL, grp TEXT DEFAULT 'other',
        relation TEXT DEFAULT '', note TEXT DEFAULT '', places TEXT DEFAULT '[]', hours TEXT DEFAULT '',
        alert TEXT DEFAULT 'unusual', consent INTEGER DEFAULT 0, created_at INTEGER);
    CREATE TABLE IF NOT EXISTS faces (
        id INTEGER PRIMARY KEY AUTOINCREMENT, img TEXT NOT NULL, idx INTEGER NOT NULL, event_id INTEGER,
        ts INTEGER, camera TEXT, box TEXT, face_px INTEGER, score REAL, blur REAL, frontal REAL,
        good INTEGER DEFAULT 0, emb BLOB, thumb TEXT, person_id INTEGER, cluster INTEGER, match REAL,
        source TEXT DEFAULT 'cam', UNIQUE(img, idx));
    CREATE INDEX IF NOT EXISTS faces_person ON faces(person_id);
    CREATE INDEX IF NOT EXISTS faces_cluster ON faces(cluster);
    CREATE TABLE IF NOT EXISTS face_scanned (img TEXT PRIMARY KEY, ts INTEGER);
    ''')
    return c


def _vec(blob: bytes) -> list[float]:
    a = array('f')
    a.frombytes(blob)
    return a.tolist()


def _norm(v: list[float]) -> list[float]:
    n = math.sqrt(sum(x * x for x in v)) or 1.0
    return [x / n for x in v]


def _dot(a: list[float], b: list[float]) -> float:
    return sum(x * y for x, y in zip(a, b))


def _centroid(vs: list[list[float]]) -> list[float]:
    return _norm([sum(col) for col in zip(*vs)])


def _good(f: dict) -> bool:
    return (f['face_px'] >= MIN_FACE_PX and f['score'] >= MIN_SCORE and f['frontal'] >= MIN_FRONTAL
            and f['blur'] >= MIN_BLUR)


def person_centroids(c) -> dict[int, list[float]]:
    by: dict[int, list] = {}
    for r in c.execute('SELECT person_id, emb FROM faces WHERE person_id > 0 AND good = 1'):
        by.setdefault(r['person_id'], []).append(_vec(r['emb']))
    return {pid: _centroid(vs) for pid, vs in by.items()}


def identify(emb: list[float], c=None) -> tuple[dict | None, float]:
    """Best named person for one embedding → (person row | None, cosine). For camwatch alert rules."""
    c = c or db()
    best, score = None, 0.0
    for pid, cen in person_centroids(c).items():
        s = _dot(_norm(emb), cen)
        if s > score:
            best, score = pid, s
    if best is None or score < MATCH_THR:
        return None, score
    return dict(c.execute('SELECT * FROM people WHERE id=?', (best,)).fetchone()), score


# ── worker job ──────────────────────────────────────────────────────────────
def run_face_job(images: dict[str, Path], name: str = 'lifeos-faces') -> list[dict]:
    """images: {key → jpeg path}. Returns face rows; thumbs are copied to THUMBS as <key>_<i>.jpg."""
    import fcntl
    with open('/tmp/lifeos-face-job.lock', 'w') as lk:  # bot (/faces, /enroll) and cron share JOB_DIR
        fcntl.flock(lk, fcntl.LOCK_EX)
        return _run_face_job(images, name)


def _run_face_job(images: dict[str, Path], name: str) -> list[dict]:
    shutil.rmtree(JOB_DIR, ignore_errors=True)
    (JOB_DIR / 'imgs').mkdir(parents=True)
    for key, p in images.items():
        shutil.copy2(p, JOB_DIR / 'imgs' / f'{key}.jpg')
    shutil.copy2(HERE / 'face' / 'face_job.py', JOB_DIR / 'face_job.py')
    out = L.OUT_DIR / 'faces' / 'job'
    shutil.rmtree(out, ignore_errors=True)
    p = subprocess.run([AGENT_CTL, 'run', '--name', name, '--requires', 'python', '--input', str(JOB_DIR),
                        '--cache-key', CACHE_KEY, '--setup', SETUP, '--timeout', '1800', '--json',
                        '--cmd-win', 'for /r "%LAB_IN_DIR%" %f in (face_job.py) do @if exist "%f" '
                                     '"%LAB_CACHE_DIR%\\venv\\Scripts\\python.exe" "%f"',
                        '--cmd-posix', '"$LAB_CACHE_DIR/venv/bin/python" "$(find "$LAB_IN_DIR" -name face_job.py | head -1)"',
                        '--out-dir', str(out)], capture_output=True, text=True, timeout=2400)
    if p.returncode == 3:
        # face models need ~1 GB RAM — never run them on homelab; try again when a worker is back
        raise RuntimeError('ไม่มี worker ออนไลน์ (agent-ctl exit 3) — ยังไม่สแกน ลองใหม่ทีหลัง')
    if p.returncode != 0:
        raise RuntimeError(f'face job failed rc={p.returncode}: {(p.stdout + p.stderr)[-400:]}')
    fj = next(out.rglob('faces.json'), None)
    if not fj:
        raise RuntimeError('face job produced no faces.json')
    THUMBS.mkdir(parents=True, exist_ok=True)
    for t in out.rglob('thumbs/*.jpg'):
        shutil.copy2(t, THUMBS / t.name)
    rows = json.loads(fj.read_text(encoding='utf-8'))['faces']
    shutil.rmtree(JOB_DIR, ignore_errors=True)
    shutil.rmtree(out, ignore_errors=True)
    return rows


def _insert(c, f: dict, meta: dict, source: str = 'cam') -> int:
    thumb = THUMBS / f"{f['img']}_{f['i']}.jpg"
    cur = c.execute('''INSERT OR IGNORE INTO faces(img, idx, event_id, ts, camera, box, face_px, score, blur, frontal,
                       good, emb, thumb, source) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)''',
                    (f['img'], f['i'], meta.get('event_id'), meta.get('ts'), meta.get('camera'), json.dumps(f['box']),
                     f['face_px'], f['score'], f['blur'], f['frontal'], int(_good(f)),
                     array('f', _norm(f['emb'])).tobytes(), str(thumb) if thumb.exists() else '', source))
    return cur.lastrowid if cur.rowcount else 0


def assign(c) -> dict:
    """Match unassigned good faces to people, else to (new) clusters. Stable cluster numbers."""
    people = person_centroids(c)
    sums: dict[int, list[float]] = {}  # running (unnormalised) sums → centroid = _norm(sum)
    for r in c.execute('SELECT cluster, emb FROM faces WHERE cluster IS NOT NULL AND person_id IS NULL AND good = 1'):
        v = _vec(r['emb'])
        sums[r['cluster']] = [a + b for a, b in zip(sums[r['cluster']], v)] if r['cluster'] in sums else v
    clusters = {cl: _norm(sv) for cl, sv in sums.items()}
    stats = {'matched': 0, 'clustered': 0, 'new_clusters': 0}
    for cl, cen in list(clusters.items()):  # a new/enrolled profile may claim a whole waiting cluster
        pid, ps = max(((pid, _dot(cen, pc)) for pid, pc in people.items()), key=lambda t: t[1], default=(None, 0))
        if pid and ps >= MATCH_THR:
            stats['matched'] += c.execute('UPDATE faces SET person_id=?, match=?, cluster=NULL WHERE cluster=? AND person_id IS NULL',
                                          (pid, round(ps, 3), cl)).rowcount
            del clusters[cl], sums[cl]
    seq = int((c.execute("SELECT v FROM kv WHERE k='face_cluster_seq'").fetchone() or {'v': 0})['v'] or 0)
    seq = max([seq] + list(clusters))
    rows = c.execute('''SELECT id, emb FROM faces WHERE good = 1 AND person_id IS NULL AND cluster IS NULL
                        ORDER BY face_px * frontal DESC''').fetchall()
    for r in rows:
        v = _vec(r['emb'])
        pid, ps = max(((pid, _dot(v, cen)) for pid, cen in people.items()), key=lambda t: t[1], default=(None, 0))
        if pid and ps >= MATCH_THR:
            c.execute('UPDATE faces SET person_id=?, match=? WHERE id=?', (pid, round(ps, 3), r['id']))
            stats['matched'] += 1
            continue
        cl, cs = max(((cl, _dot(v, cen)) for cl, cen in clusters.items()), key=lambda t: t[1], default=(None, 0))
        if cl is None or cs < CLUSTER_THR:
            seq += 1
            cl, cs = seq, 1.0
            stats['new_clusters'] += 1
            sums[cl] = v
        else:
            sums[cl] = [a + b for a, b in zip(sums[cl], v)]
        clusters[cl] = _norm(sums[cl])
        c.execute('UPDATE faces SET cluster=?, match=? WHERE id=?', (cl, round(cs, 3), r['id']))
        stats['clustered'] += 1
    c.execute("INSERT OR REPLACE INTO kv(k, v, updated_at) VALUES('face_cluster_seq', ?, ?)", (str(seq), int(time.time())))
    return stats


def purge(c) -> int:
    cut = int(time.time()) - UNNAMED_KEEP_DAYS * 86400
    old = c.execute('SELECT id, thumb FROM faces WHERE (person_id IS NULL OR person_id < 0) AND ts < ?', (cut,)).fetchall()
    for r in old:
        if r['thumb']:
            Path(r['thumb']).unlink(missing_ok=True)
    c.execute('DELETE FROM faces WHERE (person_id IS NULL OR person_id < 0) AND ts < ?', (cut,))
    return len(old)


def scan(hours: float | None = None, limit: int = MAX_BATCH) -> dict:
    c = db()
    q = '''SELECT e.id, e.ts, e.label, e.image FROM cam_events e LEFT JOIN face_scanned s ON s.img = 'ev' || e.id
           WHERE e.people > 0 AND e.image != '' AND s.img IS NULL'''
    args: list = []
    if hours:
        q += ' AND e.ts >= ?'
        args.append(int(time.time() - hours * 3600))
    evs = [r for r in c.execute(q + ' ORDER BY e.ts DESC LIMIT ?', (*args, limit)).fetchall() if Path(r['image']).exists()]
    res = {'events': len(evs), 'faces': 0, 'good': 0}
    if evs:
        rows = run_face_job({f"ev{r['id']}": Path(r['image']) for r in evs})
        meta = {f"ev{r['id']}": {'event_id': r['id'], 'ts': r['ts'], 'camera': r['label']} for r in evs}
        with c:
            for f in rows:
                if _insert(c, f, meta.get(f['img'], {})):
                    res['faces'] += 1
                    res['good'] += int(_good(f))
            c.executemany('INSERT OR IGNORE INTO face_scanned(img, ts) VALUES(?, ?)',
                          [(f"ev{r['id']}", int(time.time())) for r in evs])
    with c:
        res |= assign(c)
        res['purged'] = purge(c)
    return res


# ── profiles ────────────────────────────────────────────────────────────────
def get_person(c, name: str):
    return c.execute('SELECT * FROM people WHERE name=?', (name.strip(),)).fetchone()


def upsert_person(c, name: str, grp: str | None = None, relation: str | None = None) -> int:
    name = name.strip()
    if not name or name.isdigit():
        raise ValueError('ชื่อต้องไม่ว่างและไม่ใช่ตัวเลขล้วน')
    r = get_person(c, name)
    if not r:
        c.execute('INSERT INTO people(name, grp, relation, created_at) VALUES(?,?,?,?)',
                  (name, GROUP_ALIASES.get(grp or '', 'other'), relation or '', int(time.time())))
        r = get_person(c, name)
    else:
        if grp:
            c.execute('UPDATE people SET grp=? WHERE id=?', (GROUP_ALIASES.get(grp, r['grp']), r['id']))
        if relation:
            c.execute('UPDATE people SET relation=? WHERE id=?', (relation, r['id']))
    return r['id']


def name_cluster(cluster: int, name: str, grp: str | None = None, relation: str | None = None) -> str:
    c = db()
    with c:
        n = c.execute('SELECT COUNT(*) n FROM faces WHERE cluster=? AND person_id IS NULL', (cluster,)).fetchone()['n']
        if not n:
            return f'❌ ไม่มีกลุ่ม #{cluster} (หรือถูกตั้งชื่อไปแล้ว)'
        pid = upsert_person(c, name, grp, relation)
        c.execute('UPDATE faces SET person_id=?, cluster=NULL WHERE cluster=? AND person_id IS NULL', (pid, cluster))
        st = assign(c)  # other unnamed faces may now match the new profile
    extra = f" · จับคู่หน้าอื่นเพิ่มได้ {st['matched']}" if st['matched'] else ''
    return f'✅ #{cluster} → <b>{L.esc(name)}</b> ({n} หน้า){extra}'


def merge(a: int, b: int) -> str:
    c = db()
    with c:
        n = c.execute('UPDATE faces SET cluster=? WHERE cluster=? AND person_id IS NULL', (a, b)).rowcount
    return f'🔗 รวม #{b} เข้า #{a} ({n} หน้า)' if n else f'❌ ไม่มีกลุ่ม #{b}'


def junk(cluster: int) -> str:
    c = db()
    with c:
        n = c.execute('UPDATE faces SET person_id=-1, cluster=NULL WHERE cluster=? AND person_id IS NULL', (cluster,)).rowcount
    return f'🗑️ #{cluster} ไม่ใช่หน้าคน/ใช้ไม่ได้ ({n})' if n else f'❌ ไม่มีกลุ่ม #{cluster}'


def move_face(fid: int, to: str) -> str:
    """Fix one face: to = person name | 'junk' (not a face/unusable) | 'split' (wrong person → own new cluster)."""
    c = db()
    with c:
        f = c.execute('SELECT id, person_id, cluster FROM faces WHERE id=?', (fid,)).fetchone()
        if not f:
            return f'❌ ไม่มีหน้า {fid}'
        if to == 'junk':
            c.execute('UPDATE faces SET person_id=-1, cluster=NULL WHERE id=?', (fid,))
            return '🗑️ ทิ้งหน้านี้แล้ว'
        if to == 'split':
            seq = int((c.execute("SELECT v FROM kv WHERE k='face_cluster_seq'").fetchone() or {'v': 0})['v'] or 0) + 1
            c.execute('UPDATE faces SET person_id=NULL, cluster=?, good=1 WHERE id=?', (seq, fid))
            c.execute("INSERT OR REPLACE INTO kv(k, v, updated_at) VALUES('face_cluster_seq', ?, ?)", (str(seq), int(time.time())))
            return f'✂️ แยกหน้านี้ออกเป็นกลุ่มใหม่ #{seq}'
        r = get_person(c, to)
        if not r:
            return f'❌ ไม่รู้จัก {L.esc(to)}'
        c.execute('UPDATE faces SET person_id=?, cluster=NULL WHERE id=?', (r['id'], fid))
    return f'✅ ย้ายหน้านี้ไปที่ <b>{L.esc(to)}</b>'


def rename(old: str, new: str) -> str:
    c = db()
    with c:
        r = get_person(c, old)
        new = new.strip()
        if not r:
            return f'❌ ไม่รู้จัก {L.esc(old)}'
        if not new or new.isdigit():
            return '❌ ชื่อต้องไม่ว่างและไม่ใช่ตัวเลขล้วน'
        if new != r['name'] and get_person(c, new):
            return f'❌ มีชื่อ {L.esc(new)} อยู่แล้ว'
        c.execute('UPDATE people SET name=? WHERE id=?', (new, r['id']))
    return f'✏️ เปลี่ยนชื่อเป็น <b>{L.esc(new)}</b>'


def forget(name: str) -> str:
    c = db()
    with c:
        r = get_person(c, name)
        if not r:
            return f'❌ ไม่รู้จัก {L.esc(name)}'
        for t in c.execute('SELECT thumb FROM faces WHERE person_id=?', (r['id'],)):
            if t['thumb']:
                Path(t['thumb']).unlink(missing_ok=True)
        n = c.execute('DELETE FROM faces WHERE person_id=?', (r['id'],)).rowcount
        c.execute('DELETE FROM people WHERE id=?', (r['id'],))
    return f'🧹 ลบโปรไฟล์ {L.esc(name)} + ข้อมูลใบหน้า {n} รายการแล้ว'


def set_fields(name: str, kv: dict[str, str]) -> str:
    """kv keys (th/en): กลุ่ม|group, เป็น|relation, ที่|places (comma cams), เวลา|hours (8-18), แจ้ง|alert, ยินยอม|consent, โน้ต|note"""
    c = db()
    with c:
        r = get_person(c, name)
        if not r:
            return f'❌ ไม่รู้จัก {L.esc(name)} — ตั้งชื่อจากกลุ่มหน้าก่อน (/who) หรือ /enroll'
        for k, v in kv.items():
            k = {'กลุ่ม': 'group', 'เป็น': 'relation', 'ที่': 'places', 'กล้อง': 'places', 'เวลา': 'hours',
                 'แจ้ง': 'alert', 'ยินยอม': 'consent', 'โน้ต': 'note'}.get(k, k)
            if k == 'group' and v in GROUP_ALIASES:
                c.execute('UPDATE people SET grp=? WHERE id=?', (GROUP_ALIASES[v], r['id']))
            elif k == 'relation':
                c.execute('UPDATE people SET relation=? WHERE id=?', (v, r['id']))
            elif k == 'places':
                c.execute('UPDATE people SET places=? WHERE id=?',
                          (json.dumps([p for p in re.split(r'[,،]', v) if p], ensure_ascii=False), r['id']))
            elif k == 'hours':
                m = re.fullmatch(r'(\d{1,2})\s*-\s*(\d{1,2})', v)
                if not m:
                    return '❌ เวลาต้องเป็นแบบ 8-18'
                c.execute('UPDATE people SET hours=? WHERE id=?', (f'{int(m[1])}-{int(m[2])}', r['id']))
            elif k == 'alert' and v in ALERT_ALIASES:
                c.execute('UPDATE people SET alert=? WHERE id=?', (ALERT_ALIASES[v], r['id']))
            elif k == 'consent':
                c.execute('UPDATE people SET consent=? WHERE id=?', (int(v in ('1', 'yes', 'ใช่', 'แล้ว')), r['id']))
            elif k == 'note':
                c.execute('UPDATE people SET note=? WHERE id=?', (v, r['id']))
            else:
                return f'❌ ไม่รู้จักช่อง {L.esc(k)}={L.esc(v)}'
    return show(name)


def show(name: str) -> str:
    c = db()
    r = get_person(c, name)
    if not r:
        return f'❌ ไม่รู้จัก {L.esc(name)}'
    st = c.execute('''SELECT COUNT(*) n, MAX(ts) last, GROUP_CONCAT(DISTINCT camera) cams FROM faces
                      WHERE person_id=?''', (r['id'],)).fetchone()
    last = L.dt.datetime.fromtimestamp(st['last'], L.TZ).strftime('%d/%m %H:%M') if st['last'] else '–'
    places = ', '.join(json.loads(r['places'] or '[]')) or 'ทุกที่'
    return (f"👤 <b>{L.esc(r['name'])}</b> · {GROUPS.get(r['grp'], r['grp'])}"
            f"{' · ' + L.esc(r['relation']) if r['relation'] else ''}\n"
            f"ใบหน้า {st['n']} · เห็นล่าสุด {last} · กล้อง {L.esc(st['cams'] or '–')}\n"
            f"ที่ปกติ: {L.esc(places)} · เวลาปกติ: {r['hours'] or 'ทั้งวัน'}\n"
            f"การแจ้ง: {ALERTS.get(r['alert'], r['alert'])} · PDPA ยินยอม: {'✅' if r['consent'] else '—'}"
            f"{chr(10) + '📝 ' + L.esc(r['note']) if r['note'] else ''}")


def list_people() -> str:
    c = db()
    rows = c.execute('''SELECT p.*, COUNT(f.id) n, MAX(f.ts) last FROM people p LEFT JOIN faces f ON f.person_id = p.id
                        GROUP BY p.id ORDER BY p.grp, p.name''').fetchall()
    unnamed = c.execute('SELECT COUNT(DISTINCT cluster) k, COUNT(*) n FROM faces WHERE cluster IS NOT NULL AND person_id IS NULL').fetchone()
    out = ['👥 <b>คนที่รู้จัก</b>']
    if not rows:
        out.append('(ยังไม่มี — ส่ง /faces แล้วตั้งชื่อด้วย /who)')
    for grp, label in GROUPS.items():
        g = [r for r in rows if r['grp'] == grp]
        if g:
            out.append(f'\n<b>{label}</b>')
            for r in g:
                last = L.dt.datetime.fromtimestamp(r['last'], L.TZ).strftime('%d/%m %H:%M') if r['last'] else '–'
                out.append(f"• {L.esc(r['name'])}{' (' + L.esc(r['relation']) + ')' if r['relation'] else ''}"
                           f" — {r['n']} หน้า · ล่าสุด {last}")
    out.append(f"\n❓ รอตั้งชื่อ {unnamed['k']} กลุ่ม ({unnamed['n']} หน้า) → /faces")
    return '\n'.join(out)


def clusters(min_size: int = 1, limit: int = 12) -> list[dict]:
    c = db()
    rows = c.execute('''SELECT cluster, COUNT(*) n, GROUP_CONCAT(DISTINCT camera) cams, MAX(ts) last FROM faces
                        WHERE cluster IS NOT NULL AND person_id IS NULL GROUP BY cluster HAVING n >= ?
                        ORDER BY n DESC, last DESC LIMIT ?''', (min_size, limit)).fetchall()
    out = []
    for r in rows:
        thumbs = [t['thumb'] for t in c.execute('''SELECT thumb FROM faces WHERE cluster=? AND person_id IS NULL
                  AND thumb != '' ORDER BY face_px * frontal DESC LIMIT 8''', (r['cluster'],))]
        out.append(dict(r) | {'thumbs': thumbs})
    return out


def sheet(cls: list[dict]) -> Path | None:
    """Contact sheet: one row per cluster, '#N ×count' label + up to 8 thumbs (PIL, small)."""
    if not cls:
        return None
    from PIL import Image, ImageDraw, ImageFont
    cell, lab, rows = 120, 110, len(cls)
    im = Image.new('RGB', (lab + cell * 8, cell * rows), (24, 24, 28))
    dr = ImageDraw.Draw(im)
    try:
        font = ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf', 26)
        small = ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf', 16)
    except OSError:
        font = small = ImageFont.load_default()
    for y, cl in enumerate(cls):
        dr.text((10, y * cell + 30), f"#{cl['cluster']}", fill=(255, 210, 80), font=font)
        dr.text((10, y * cell + 66), f"x{cl['n']}", fill=(200, 200, 200), font=small)
        for x, t in enumerate(cl['thumbs'][:8]):
            try:
                th = Image.open(t).convert('RGB')
                th.thumbnail((cell - 6, cell - 6))
                im.paste(th, (lab + x * cell + 3, y * cell + 3))
            except OSError:
                pass
        dr.line([(0, (y + 1) * cell - 1), (im.width, (y + 1) * cell - 1)], fill=(60, 60, 70))
    out = L.OUT_DIR / 'faces' / 'clusters.jpg'
    im.save(out, 'JPEG', quality=85)
    return out


def cluster_text(cls: list[dict]) -> str:
    if not cls:
        return '✅ ไม่มีหน้าที่รอตั้งชื่อ'
    lines = ['❓ <b>หน้าที่ยังไม่รู้ว่าใคร</b> (เรียงตามจำนวนครั้งที่เห็น)']
    for cl in cls:
        last = L.dt.datetime.fromtimestamp(cl['last'], L.TZ).strftime('%d/%m %H:%M') if cl['last'] else '–'
        lines.append(f"#{cl['cluster']} × {cl['n']} · {L.esc(cl['cams'] or '')} · ล่าสุด {last}")
    lines.append('\nตั้งชื่อ: <code>/who 3 ชื่อ [ครอบครัว|ญาติ|ลูกจ้าง|เพื่อน] [เป็นอะไร]</code>\n'
                 'คนเดียวกัน: <code>/merge 3 7</code> · ไม่ใช่หน้าคน/เบลอ: <code>/junk 5</code>')
    return '\n'.join(lines)


def enroll(name: str, photo: Path, grp: str | None = None, relation: str | None = None) -> str:
    key = f'enroll{int(time.time())}'
    rows = run_face_job({key: photo}, name='lifeos-face-enroll')
    if not rows:
        return '❌ ไม่เจอหน้าในรูป — ขอรูปหน้าตรง ชัดๆ'
    f = max(rows, key=lambda r: r['face_px'])
    c = db()
    with c:
        pid = upsert_person(c, name, grp, relation)
        fid = _insert(c, f, {'ts': int(time.time()), 'camera': 'enroll'}, source='enroll')
        c.execute('UPDATE faces SET person_id=?, good=1 WHERE id=?', (pid, fid))
        st = assign(c)
    more = f" (เจอ {len(rows)} หน้า ใช้หน้าที่ใหญ่สุด)" if len(rows) > 1 else ''
    return f"✅ ลงทะเบียนหน้า <b>{L.esc(name)}</b> แล้ว{more}" + (f" · จับคู่หน้าเก่าได้ {st['matched']}" if st['matched'] else '')


def seen(name: str | None = None, hours: float = 48) -> str:
    c = db()
    q = '''SELECT f.ts, f.camera, p.name FROM faces f JOIN people p ON p.id = f.person_id
           WHERE f.ts >= ? AND f.source = 'cam' '''
    args: list = [int(time.time() - hours * 3600)]
    if name:
        q += ' AND p.name = ?'
        args.append(name)
    rows = c.execute(q + ' ORDER BY f.ts DESC LIMIT 40', args).fetchall()
    if not rows:
        return f'ไม่เห็น{" " + L.esc(name) if name else "ใครที่รู้จัก"} ใน {hours:g} ชม.'
    return '\n'.join([f'👀 เห็นใครบ้าง ({hours:g} ชม.)'] + [
        f"{L.dt.datetime.fromtimestamp(r['ts'], L.TZ):%d/%m %H:%M} · {L.esc(r['name'])} · {L.esc(r['camera'] or '')}"
        for r in rows])


def main() -> int:
    ap = argparse.ArgumentParser(description='Life OS known-people profiles + face recognition')
    sub = ap.add_subparsers(dest='cmd', required=True)
    s = sub.add_parser('scan'); s.add_argument('--hours', type=float); s.add_argument('--limit', type=int, default=MAX_BATCH)
    sub.add_parser('list')
    s = sub.add_parser('clusters'); s.add_argument('--sheet', action='store_true')
    s = sub.add_parser('name'); s.add_argument('cluster', type=int); s.add_argument('name'); s.add_argument('group', nargs='?'); s.add_argument('relation', nargs='?')
    s = sub.add_parser('merge'); s.add_argument('a', type=int); s.add_argument('b', type=int)
    s = sub.add_parser('junk'); s.add_argument('cluster', type=int)
    s = sub.add_parser('show'); s.add_argument('name')
    s = sub.add_parser('set'); s.add_argument('name'); s.add_argument('kv', nargs='+', help='key=value (กลุ่ม เป็น ที่ เวลา แจ้ง ยินยอม โน้ต)')
    s = sub.add_parser('forget'); s.add_argument('name')
    s = sub.add_parser('enroll'); s.add_argument('name'); s.add_argument('photo'); s.add_argument('group', nargs='?'); s.add_argument('relation', nargs='?')
    s = sub.add_parser('seen'); s.add_argument('--name'); s.add_argument('--hours', type=float, default=48)
    a = ap.parse_args()
    plain = lambda t: print(re.sub(r'</?(b|code)>', '', t))  # noqa: E731
    if a.cmd == 'scan':
        print(json.dumps(scan(a.hours, a.limit), ensure_ascii=False))
    elif a.cmd == 'list':
        plain(list_people())
    elif a.cmd == 'clusters':
        cls = clusters()
        plain(cluster_text(cls))
        if a.sheet and (p := sheet(cls)):
            print(L.local_file_url(p))
    elif a.cmd == 'name':
        plain(name_cluster(a.cluster, a.name, a.group, a.relation))
    elif a.cmd == 'merge':
        plain(merge(a.a, a.b))
    elif a.cmd == 'junk':
        plain(junk(a.cluster))
    elif a.cmd == 'show':
        plain(show(a.name))
    elif a.cmd == 'set':
        plain(set_fields(a.name, dict(kv.split('=', 1) for kv in a.kv if '=' in kv)))
    elif a.cmd == 'forget':
        plain(forget(a.name))
    elif a.cmd == 'enroll':
        plain(enroll(a.name, Path(a.photo), a.group, a.relation))
    elif a.cmd == 'seen':
        plain(seen(a.name, a.hours))
    return 0


if __name__ == '__main__':
    sys.exit(main())
