"""Shared helpers for Life OS tools: paths, Telegram, Home Assistant, vault DBs, Gemini.

Stdlib only. Everything here must stay light — homelab runs production services,
heavy work is offloaded to Agent Hub workers by the callers.
"""
from __future__ import annotations

import datetime as dt
import json
import math
import os
import re
import sqlite3
import subprocess
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
import uuid
from pathlib import Path

TZ = dt.timezone(dt.timedelta(hours=7))
HOME = Path('/home/dev')
GEMINI_DIR = HOME / '.gemini'
STATE_DIR = GEMINI_DIR / 'life-os'
LIFE_DB = STATE_DIR / 'life-os.db'
VAULT_DB = GEMINI_DIR / 'personal-vault.db'
HA_DB = HOME / 'projects/lab-stack/homeassistant/config/home-assistant_v2.db'
HA_URL = os.environ.get('HA_URL', 'http://127.0.0.1:8123')
HA_TOKEN_FILE = HOME / 'projects/ha_token.txt'
TG_ENV = HOME / 'projects/.telegram.env'
ENERGY_CONFIG = HOME / 'projects/lab-dashboard/energy-config.json'
OUT_DIR = GEMINI_DIR / 'outputs' / 'life-os'
PUBLIC_BASE = 'https://homelab.tail285279.ts.net'
# Home (saved_places 'home'); fallback if the vault is unreadable.
HOME_LATLNG = (6.386, 101.516)

STATE_DIR.mkdir(parents=True, exist_ok=True)
OUT_DIR.mkdir(parents=True, exist_ok=True)


def now() -> dt.datetime:
    return dt.datetime.now(TZ)


def log(*a) -> None:
    print(f"[{now():%F %T}]", *a, flush=True)


def read_env(path: Path) -> dict[str, str]:
    env: dict[str, str] = {}
    try:
        for line in path.read_text(encoding='utf-8').splitlines():
            line = line.strip()
            if line and not line.startswith('#') and '=' in line:
                k, v = line.split('=', 1)
                env[k.strip()] = v.strip().strip('"').strip("'")
    except OSError:
        pass
    return env


def local_file_url(path: str | Path, download: bool = False) -> str:
    q = urllib.parse.quote(str(path))
    return f"{PUBLIC_BASE}/api/gemini/local-file?path={q}" + ('&download=1' if download else '')


def esc(s) -> str:
    return str(s).replace('&', '&amp;').replace('<', '&lt;').replace('>', '&gt;')


# ── Telegram ────────────────────────────────────────────────────────────────
class Telegram:
    def __init__(self):
        env = read_env(TG_ENV)
        self.token = env.get('TELEGRAM_BOT_TOKEN', '')
        self.chat_id = env.get('TELEGRAM_CHAT_ID', '')

    def call(self, method: str, data: dict | None = None, timeout: int = 20) -> dict:
        url = f"https://api.telegram.org/bot{self.token}/{method}"
        body = None
        if data is not None:
            body = urllib.parse.urlencode({k: (json.dumps(v) if isinstance(v, (dict, list)) else v)
                                           for k, v in data.items() if v is not None}).encode()
        req = urllib.request.Request(url, data=body, method='POST' if body else 'GET')
        with urllib.request.urlopen(req, timeout=timeout) as r:
            return json.loads(r.read().decode())

    def _audit(self, kind: str, preview: str, ok: bool) -> None:
        try:
            audit_path = GEMINI_DIR / 'telegram-audit.jsonl'
            clean = re.sub(r'<[^>]+>', '', preview or '').replace('\n', ' ').strip()[:100]
            rec = json.dumps({
                'ts': int(time.time()),
                'iso': now().isoformat(timespec='seconds'),
                'via': f'lifeos:{kind}',
                'caller': ' '.join(sys.argv)[:140],
                'ok': bool(ok),
                'preview': clean,
            }, ensure_ascii=False)
            lines = audit_path.read_text(encoding='utf-8', errors='ignore').splitlines() if audit_path.exists() else []
            lines = [ln for ln in lines if ln.strip()]
            lines.append(rec)
            if len(lines) > 500:
                lines = lines[-500:]
            audit_path.write_text('\n'.join(lines) + '\n', encoding='utf-8')
        except Exception:
            pass

    def send(self, text: str, chat_id: str | None = None, buttons: list | None = None,
             preview: bool = False) -> dict:
        """HTML message; buttons = [[(label, callback_data), ...], ...]."""
        data = {'chat_id': chat_id or self.chat_id, 'text': text[:4000], 'parse_mode': 'HTML',
                'disable_web_page_preview': 'false' if preview else 'true'}
        if buttons:
            data['reply_markup'] = {'inline_keyboard': [[{'text': t, 'callback_data': c} for t, c in row]
                                                        for row in buttons]}
        try:
            res = self.call('sendMessage', data)
            self._audit('sendMessage', text, bool(res.get('ok')))
            return res
        except Exception as e:  # never let a notification crash a job
            log('telegram send failed:', e)
            self._audit('sendMessage', text, False)
            return {'ok': False, 'error': str(e)}

    def send_file(self, path: str | Path, caption: str = '', method: str = 'sendDocument',
                  field: str = 'document', chat_id: str | None = None) -> dict:
        boundary = uuid.uuid4().hex
        path = Path(path)
        parts = []
        for k, v in (('chat_id', chat_id or self.chat_id), ('caption', caption[:1000]), ('parse_mode', 'HTML')):
            parts.append(f'--{boundary}\r\nContent-Disposition: form-data; name="{k}"\r\n\r\n{v}\r\n'.encode())
        parts.append((f'--{boundary}\r\nContent-Disposition: form-data; name="{field}"; '
                      f'filename="{path.name}"\r\nContent-Type: application/octet-stream\r\n\r\n').encode())
        body = b''.join(parts) + path.read_bytes() + f'\r\n--{boundary}--\r\n'.encode()
        req = urllib.request.Request(f"https://api.telegram.org/bot{self.token}/{method}", data=body,
                                     headers={'Content-Type': f'multipart/form-data; boundary={boundary}'})
        try:
            with urllib.request.urlopen(req, timeout=120) as r:
                res = json.loads(r.read().decode())
                self._audit(method, caption or path.name, bool(res.get('ok')))
                return res
        except Exception as e:
            log('telegram file send failed:', e)
            self._audit(method, caption or path.name, False)
            return {'ok': False, 'error': str(e)}


def notify(text: str, buttons: list | None = None) -> dict:
    return Telegram().send(text, buttons=buttons)


# ── Databases ───────────────────────────────────────────────────────────────
def ro(path: Path) -> sqlite3.Connection:
    c = sqlite3.connect(f'file:{path}?mode=ro', uri=True, timeout=10)
    c.row_factory = sqlite3.Row
    return c


def life_db() -> sqlite3.Connection:
    c = sqlite3.connect(LIFE_DB, timeout=15)
    c.row_factory = sqlite3.Row
    c.execute('PRAGMA journal_mode=WAL')
    c.executescript('''
    CREATE TABLE IF NOT EXISTS kv (k TEXT PRIMARY KEY, v TEXT, updated_at INTEGER);
    CREATE TABLE IF NOT EXISTS ledger (
        id INTEGER PRIMARY KEY AUTOINCREMENT, ts INTEGER NOT NULL, date TEXT NOT NULL,
        amount REAL NOT NULL, direction TEXT NOT NULL DEFAULT 'out', category TEXT, note TEXT,
        source TEXT, ref TEXT UNIQUE, created_at INTEGER);
    CREATE TABLE IF NOT EXISTS car_log (
        id INTEGER PRIMARY KEY AUTOINCREMENT, ts INTEGER NOT NULL, kind TEXT NOT NULL,
        odometer_km REAL, liters REAL, cost_thb REAL, note TEXT);
    CREATE TABLE IF NOT EXISTS car_items (
        item TEXT PRIMARY KEY, every_km REAL, every_days INTEGER, last_km REAL, last_date TEXT, note TEXT);
    CREATE TABLE IF NOT EXISTS pending (
        id TEXT PRIMARY KEY, kind TEXT, payload TEXT, status TEXT DEFAULT 'open', created_at INTEGER);
    ''')
    return c


def kv_get(key: str, default=None):
    with life_db() as c:
        r = c.execute('SELECT v FROM kv WHERE k=?', (key,)).fetchone()
    return json.loads(r['v']) if r else default


def kv_set(key: str, value) -> None:
    with life_db() as c:
        c.execute('INSERT INTO kv(k,v,updated_at) VALUES(?,?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v, '
                  'updated_at=excluded.updated_at', (key, json.dumps(value, ensure_ascii=False), int(time.time())))


def home_latlng() -> tuple[float, float]:
    try:
        with ro(VAULT_DB) as c:
            r = c.execute("SELECT lat,lng FROM saved_places WHERE category='home' LIMIT 1").fetchone()
        if r:
            return float(r['lat']), float(r['lng'])
    except Exception:
        pass
    return HOME_LATLNG


def haversine_m(a: tuple, b: tuple) -> float:
    R = 6371000
    la1, lo1, la2, lo2 = map(math.radians, (a[0], a[1], b[0], b[1]))
    h = math.sin((la2 - la1) / 2) ** 2 + math.cos(la1) * math.cos(la2) * math.sin((lo2 - lo1) / 2) ** 2
    return 2 * R * math.asin(math.sqrt(h))


# ── Home Assistant ──────────────────────────────────────────────────────────
def ha_token() -> str:
    return HA_TOKEN_FILE.read_text().strip()


def ha_api(path: str, data: dict | None = None, timeout: int = 15):
    req = urllib.request.Request(f"{HA_URL}{path}", data=json.dumps(data).encode() if data is not None else None,
                                 headers={'Authorization': f'Bearer {ha_token()}',
                                          'Content-Type': 'application/json'},
                                 method='POST' if data is not None else 'GET')
    with urllib.request.urlopen(req, timeout=timeout) as r:
        raw = r.read()
    return json.loads(raw) if raw else None


def ha_states() -> list[dict]:
    return ha_api('/api/states')


# ── AI calls: text/vision via AI Gateway (subscription); embeddings via Gemini API ─────
def gemini_key() -> str:
    for f, pat in ((HOME / 'projects/.tts.env', r'^(?:GEMINI_TTS_API_KEY|GEMINI_API_KEY)=["\']?([^"\'\s#]+)'),
                   (GEMINI_DIR / '.env', r'^GEMINI_API_KEY=["\']?([^"\'\s#]+)')):
        try:
            m = re.search(pat, f.read_text(), re.M)
            if m and len(m.group(1)) > 10:
                return m.group(1)
        except OSError:
            pass
    return os.environ.get('GEMINI_API_KEY', '')


GEMINI_API = 'https://generativelanguage.googleapis.com/v1beta'
TEXT_MODELS = ['gemini-2.5-flash-lite', 'gemini-3.1-flash-lite', 'gemini-2.5-flash']


# Text/vision goes through the homelab AI Gateway (subscription quota: Gemini Web / Antigravity / Claude Pro)
# so it costs nothing extra. The pay-per-use Gemini API key is only a fallback when LIFEOS_ALLOW_PAID=1.
GATEWAY_URL = os.environ.get('LIFEOS_GATEWAY_URL', 'http://127.0.0.1:8097/v1/chat/completions')
GATEWAY_ENV = STATE_DIR / '.gateway.env'
VISION_MODELS = ['gemini-web-hydrogen', 'gemini-web-acc2-hydrogen', 'claude-haiku']
GATEWAY_TEXT_MODELS = ['gemini-hydrogen', 'gemini-web-hydrogen', 'claude-haiku']


def gateway_key() -> str:
    try:
        m = re.search(r'^LIFEOS_GATEWAY_KEY=(\S+)', GATEWAY_ENV.read_text(), re.M)
        if m:
            return m.group(1)
    except OSError:
        pass
    return os.environ.get('LIFEOS_GATEWAY_KEY', '')


def _json_only(raw: str) -> str:
    """Gateway models have no JSON mode — strip fences/prose so callers can json.loads()."""
    t = raw.strip()
    t = re.sub(r'^```(?:json)?\s*|\s*```$', '', t).strip()
    if t[:1] in '{[':
        return t
    m = re.search(r'(\{.*\}|\[.*\])', t, re.S)
    return m.group(1) if m else t


def _gateway_text(prompt: str, parts: list, json_mode: bool, timeout: int) -> str:
    key = gateway_key()
    if not key:
        raise RuntimeError('no LIFEOS_GATEWAY_KEY')
    content: list = []
    for p in parts:
        if 'inline_data' in p:
            d = p['inline_data']
            content.append({'type': 'image_url', 'image_url': {'url': f"data:{d['mime_type']};base64,{d['data']}"}})
        elif 'text' in p:
            content.append({'type': 'text', 'text': p['text']})
    images = any(c['type'] == 'image_url' for c in content)
    text = prompt + ('\n\nตอบเป็น JSON ล้วนเท่านั้น ไม่มีคำอธิบาย ไม่มี ``` ' if json_mode else '')
    content.insert(0, {'type': 'text', 'text': text})
    last = None
    for model in (VISION_MODELS if images else GATEWAY_TEXT_MODELS):
        body = {'model': model, 'messages': [{'role': 'user', 'content': content if images else text}]}
        try:
            req = urllib.request.Request(GATEWAY_URL, data=json.dumps(body).encode(),
                                         headers={'Content-Type': 'application/json', 'Authorization': f'Bearer {key}'})
            with urllib.request.urlopen(req, timeout=timeout) as r:
                d = json.loads(r.read())
            out = d['choices'][0]['message']['content'] or ''
            if isinstance(out, list):
                out = ''.join(c.get('text', '') for c in out if isinstance(c, dict))
            if not out.strip():
                raise RuntimeError('empty reply')
            if json_mode:
                out = _json_only(out)
                json.loads(out)  # unparseable → try the next model
            return out
        except urllib.error.HTTPError as e:
            last = f'{model} HTTP {e.code} {e.read()[:200]!r}'
        except Exception as e:
            last = f'{model} {e}'
    raise RuntimeError(f'gateway failed: {last}')


def gemini_text(prompt: str, parts: list | None = None, json_mode: bool = False, timeout: int = 90) -> str:
    try:
        return _gateway_text(prompt, parts or [], json_mode, timeout)
    except Exception as e:
        if os.environ.get('LIFEOS_ALLOW_PAID') != '1':
            raise
        log('gateway failed, paid Gemini API fallback:', e)
    key = gemini_key()
    if not key:
        raise RuntimeError('no GEMINI_API_KEY')
    body = {'contents': [{'parts': (parts or []) + [{'text': prompt}]}]}
    if json_mode:
        body['generationConfig'] = {'responseMimeType': 'application/json'}
    last = None
    for model in TEXT_MODELS:
        try:
            req = urllib.request.Request(f"{GEMINI_API}/models/{model}:generateContent",
                                         data=json.dumps(body).encode(),
                                         headers={'Content-Type': 'application/json', 'x-goog-api-key': key})
            with urllib.request.urlopen(req, timeout=timeout) as r:
                d = json.loads(r.read())
            return ''.join(p.get('text', '') for p in d['candidates'][0]['content']['parts'])
        except Exception as e:
            last = e
    raise RuntimeError(f'gemini failed: {last}')


EMBED_MODEL = 'gemini-embedding-001'


def gemini_embed(texts: list[str], task: str = 'RETRIEVAL_DOCUMENT', dim: int = 768) -> list[list[float]]:
    key = gemini_key()
    out: list[list[float]] = []
    for i in range(0, len(texts), 100):
        chunk = texts[i:i + 100]
        body = {'requests': [{'model': f'models/{EMBED_MODEL}', 'content': {'parts': [{'text': t[:6000]}]},
                              'taskType': task, 'outputDimensionality': dim} for t in chunk]}
        for attempt in range(5):
            try:
                req = urllib.request.Request(f"{GEMINI_API}/models/{EMBED_MODEL}:batchEmbedContents",
                                             data=json.dumps(body).encode(),
                                             headers={'Content-Type': 'application/json', 'x-goog-api-key': key})
                with urllib.request.urlopen(req, timeout=120) as r:
                    d = json.loads(r.read())
                out.extend(e['values'] for e in d['embeddings'])
                break
            except urllib.error.HTTPError as e:
                if e.code == 429 and attempt < 4:
                    time.sleep(20 * (attempt + 1))
                    continue
                raise
    return out


def run(cmd: list[str], timeout: int = 60) -> tuple[int, str]:
    try:
        p = subprocess.run(cmd, capture_output=True, text=True, timeout=timeout)
        return p.returncode, (p.stdout + p.stderr).strip()
    except subprocess.TimeoutExpired:
        return 124, 'timeout'
    except OSError as e:
        return 127, str(e)


def baht(x) -> str:
    return f"{x:,.2f}" if x is not None else '–'


def html_to_pdf(page: Path, pdf: Path | None = None, timeout: int = 150) -> Path:
    """Render a local HTML file to PDF with lab-browser (it only accepts http/https, so serve the
    directory on a throwaway loopback port for the duration of the export)."""
    import functools
    import http.server
    import threading
    page = Path(page)
    pdf = Path(pdf or page.with_suffix('.pdf'))
    class Quiet(http.server.SimpleHTTPRequestHandler):
        def log_message(self, *a):
            pass
    handler = functools.partial(Quiet, directory=str(page.parent))
    srv = http.server.ThreadingHTTPServer(('127.0.0.1', 0), handler)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    try:
        url = f"http://127.0.0.1:{srv.server_address[1]}/{urllib.parse.quote(page.name)}"
        rc, out = run(['/home/dev/.local/bin/lab-browser', 'pdf', url, '-o', str(pdf)], timeout=timeout)
    finally:
        srv.shutdown()
    if rc or not pdf.exists():
        raise RuntimeError(f'pdf export failed: {out[-300:]}')
    return pdf
