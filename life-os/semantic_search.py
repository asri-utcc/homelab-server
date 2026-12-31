#!/usr/bin/env python3
"""One brain search (#3): semantic index over Obsidian, memories, call logs, phone OCR, PhD text.

Embeddings come from the Gemini embedding API (cloud, ~zero local RAM) — no model is
loaded on homelab. Vectors are L2-normalised float32 blobs in ~/.gemini/life-os/brain.db,
re-embedded only when a chunk's text hash changes.

  semantic_search.py index            (cron: hourly, incremental)
  semantic_search.py ask "คำถาม"       answer with cited sources
  semantic_search.py find "query" -k 8 raw hits
"""
from __future__ import annotations

import argparse
import array
import glob
import hashlib
import html
import json
import math
import re
import sqlite3
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import lifeos_common as L  # noqa: E402

DB = L.STATE_DIR / 'brain.db'
VAULT = Path('/home/dev/storage/obsidian/Homelab-Vault')
CHUNK, OVERLAP = 1200, 150


def db() -> sqlite3.Connection:
    c = sqlite3.connect(DB, timeout=20)
    c.row_factory = sqlite3.Row
    c.executescript('''CREATE TABLE IF NOT EXISTS chunks (
        id TEXT PRIMARY KEY, source TEXT, title TEXT, ref TEXT, text TEXT, hash TEXT, vec BLOB, updated_at INTEGER);
        CREATE INDEX IF NOT EXISTS chunks_source ON chunks(source);''')
    return c


def chunks_of(text: str) -> list[str]:
    text = re.sub(r'\n{3,}', '\n\n', text).strip()
    if len(text) <= CHUNK:
        return [text] if text else []
    out, i = [], 0
    while i < len(text):
        j = min(len(text), i + CHUNK)
        cut = text.rfind('\n', i + CHUNK // 2, j)
        j = cut if cut > 0 and j < len(text) else j
        out.append(text[i:j].strip())
        if j >= len(text):
            break
        i = max(j - OVERLAP, i + 1)
    return [c for c in out if len(c) > 40]


def docs():
    """Yield (source, title, ref, text)."""
    for f in sorted(VAULT.rglob('*.md')):
        if '_mirror' in f.parts or '.trash' in f.parts:
            continue
        yield 'obsidian', f.stem, str(f), f.read_text(errors='ignore')
    for f in [L.GEMINI_DIR / 'MEMORY.md', *sorted(Path('/home/dev/.claude/projects/-home-dev-projects/memory').glob('*.md')),
              Path('/home/dev/projects/homelab-audit.md')]:
        if f.exists():
            yield 'memory', f.stem, str(f), f.read_text(errors='ignore')
    cm = L.GEMINI_DIR / 'voice-call/call-memory.json'
    if cm.exists():
        for sid, s in json.loads(cm.read_text()).get('sessions', {}).items():
            body = '\n'.join(filter(None, [s.get('title'), s.get('summary'),
                                           'หัวข้อ: ' + ', '.join(map(str, s.get('topics') or [])),
                                           'สิ่งที่ต้องทำ: ' + '; '.join(map(str, s.get('actions') or [])),
                                           'ติดตาม: ' + '; '.join(map(str, s.get('followUps') or []))]))
            yield 'call', f"สายโทร {str(s.get('startedAt', ''))[:16]} {s.get('title') or ''}", f'call:{sid}', body
    for f in sorted(glob.glob(str(L.GEMINI_DIR / 'voice-call/transcripts/*.jsonl'))):
        lines = []
        for ln in Path(f).read_text(errors='ignore').splitlines():
            try:
                m = json.loads(ln)
                lines.append(f"{'ผู้ใช้' if m.get('role') == 'user' else 'AI'}: {m.get('text', '')}")
            except ValueError:
                pass
        yield 'call-transcript', f'บทสนทนาโทร {Path(f).stem}', f, '\n'.join(lines)
    try:
        with L.ro(L.VAULT_DB) as v:
            for r in v.execute("SELECT media_id, display_name, date_ymd, place_label, ocr_text, summary_text "
                               "FROM phone_photo_index WHERE ocr_status='indexed'"):
                t = '\n'.join(filter(None, [r['summary_text'], r['ocr_text'], r['place_label']]))
                if len(t) > 30:
                    yield 'photo', f"รูป {r['date_ymd']} {r['display_name']}", f"photo:{r['media_id']}", t
    except Exception as e:
        L.log('photo index skipped:', e)
    phd = Path('/home/dev/projects/vbhc-phd-report/chapter2_vbhc.html')
    if phd.exists():
        raw = re.sub(r'<(script|style)[^>]*>.*?</\1>', ' ', phd.read_text(errors='ignore'), flags=re.S | re.I)
        raw = re.sub(r'<(br|/p|/h\d|/li|/tr)[^>]*>', '\n', raw, flags=re.I)
        yield 'phd', 'PhD Chapter 2 VBHC Dentistry', str(phd), html.unescape(re.sub(r'<[^>]+>', ' ', raw))


def pack(v: list[float]) -> bytes:
    n = math.sqrt(sum(x * x for x in v)) or 1
    return array.array('f', (x / n for x in v)).tobytes()


def index(verbose=True) -> dict:
    c = db()
    want: dict[str, tuple] = {}
    for source, title, ref, text in docs():
        for i, ch in enumerate(chunks_of(text)):
            cid = hashlib.sha1(f'{ref}#{i}'.encode()).hexdigest()
            want[cid] = (source, title, ref, ch, hashlib.sha1(ch.encode()).hexdigest())
    have = {r['id']: r['hash'] for r in c.execute('SELECT id, hash FROM chunks')}
    todo = [cid for cid, w in want.items() if have.get(cid) != w[4]]
    gone = [cid for cid in have if cid not in want]
    for i in range(0, len(todo), 100):
        batch = todo[i:i + 100]
        vecs = L.gemini_embed([f"{want[b][1]}\n{want[b][3]}" for b in batch])
        with c:
            for cid, v in zip(batch, vecs):
                s, t, r, ch, h = want[cid]
                c.execute('INSERT OR REPLACE INTO chunks VALUES(?,?,?,?,?,?,?,?)',
                          (cid, s, t, r, ch, h, pack(v), int(time.time())))
        if verbose:
            L.log(f'embedded {min(i + 100, len(todo))}/{len(todo)}')
    with c:
        c.executemany('DELETE FROM chunks WHERE id=?', [(g,) for g in gone])
    total = c.execute('SELECT count(*) FROM chunks').fetchone()[0]
    return {'embedded': len(todo), 'removed': len(gone), 'total': total}


def find(query: str, k: int = 8, sources: list[str] | None = None) -> list[dict]:
    q = array.array('f')
    q.frombytes(pack(L.gemini_embed([query], task='RETRIEVAL_QUERY')[0]))
    ql = q.tolist()
    c = db()
    hits = []
    sql = 'SELECT id, source, title, ref, text, vec FROM chunks'
    rows = c.execute(sql + (f" WHERE source IN ({','.join('?' * len(sources))})" if sources else ''),
                     sources or []).fetchall()
    for r in rows:
        v = array.array('f')
        v.frombytes(r['vec'])
        score = sum(a * b for a, b in zip(ql, v))
        hits.append((score, r))
    hits.sort(key=lambda h: -h[0])
    out, seen = [], set()
    for s, r in hits:
        if (r['ref'], r['text'][:60]) in seen:
            continue
        seen.add((r['ref'], r['text'][:60]))
        out.append({'score': round(s, 3), 'source': r['source'], 'title': r['title'], 'ref': r['ref'],
                    'text': r['text']})
        if len(out) >= k:
            break
    return out


def ask(question: str, k: int = 8) -> dict:
    hits = find(question, k)
    ctx = '\n\n'.join(f"[{i + 1}] ({h['source']}) {h['title']}\n{h['text'][:1500]}" for i, h in enumerate(hits))
    prompt = ('ตอบคำถามจากบันทึกส่วนตัวของผู้ใช้ด้านล่างเท่านั้น เป็นภาษาไทย กระชับ ถ้าไม่มีข้อมูลพอให้บอกตรงๆ '
              'ห้ามเดา ใส่เลขอ้างอิง [n] ท้ายประโยคที่อิงแหล่งนั้น\n\n'
              f'คำถาม: {question}\n\nบันทึก:\n{ctx}')
    answer = L.gemini_text(prompt)
    return {'answer': answer.strip(), 'sources': [{k2: h[k2] for k2 in ('score', 'source', 'title', 'ref')}
                                                   for h in hits]}


def render_answer(res: dict) -> str:
    lines = [f"🧠 {L.esc(res['answer'])}", '', '<b>ที่มา</b>']
    for i, s in enumerate(res['sources'][:6], 1):
        lines.append(f"[{i}] {L.esc(s['source'])} · {L.esc(s['title'][:70])} <i>({s['score']})</i>")
    return '\n'.join(lines)


def main() -> int:
    ap = argparse.ArgumentParser()
    sub = ap.add_subparsers(dest='cmd', required=True)
    sub.add_parser('index')
    a = sub.add_parser('ask')
    a.add_argument('q', nargs='+')
    f = sub.add_parser('find')
    f.add_argument('q', nargs='+')
    f.add_argument('-k', type=int, default=8)
    args = ap.parse_args()
    if args.cmd == 'index':
        print(json.dumps(index(), ensure_ascii=False))
    elif args.cmd == 'ask':
        print(render_answer(ask(' '.join(args.q))))
    else:
        for h in find(' '.join(args.q), args.k):
            print(f"{h['score']:.3f} [{h['source']}] {h['title'][:60]} — {h['text'][:120]!r}")
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
