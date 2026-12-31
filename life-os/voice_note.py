#!/usr/bin/env python3
"""Voice memo → Obsidian note + Keep checklist (#19).

Audio (Telegram voice, phone recording, meeting) → WhisperX on a worker via
`stt-offload` (never local Whisper; stt-offload itself falls back to the whisper-stt
daemon only when no worker is online) → Gemini flash-lite summary/tasks →
`00-Inbox/Voice Notes/<date> <title>.md` + optional Google Keep checklist.

  voice_note.py <audio> [--no-keep] [--context "ติว PhD"]
"""
from __future__ import annotations

import argparse
import json
import re
import subprocess
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import lifeos_common as L  # noqa: E402

VAULT_DIR = Path('/home/dev/storage/obsidian/Homelab-Vault/00-Inbox/Voice Notes')


def transcribe(audio: Path, out_dir: Path) -> str:
    p = subprocess.run(['/home/dev/.local/bin/stt-offload', str(audio), '--lang', 'th', '--diarize', 'off',
                        '--json', '--out-dir', str(out_dir), '--timeout', '1800'],
                       capture_output=True, text=True, timeout=2400)
    info = {}
    for ln in reversed(p.stdout.strip().splitlines()):
        if ln.startswith('{'):
            info = json.loads(ln)
            break
    files = info.get('files') or {}
    if files.get('txt') and Path(files['txt']).exists():
        return Path(files['txt']).read_text(encoding='utf-8').strip()
    if files.get('json') and Path(files['json']).exists():
        d = json.loads(Path(files['json']).read_text(encoding='utf-8'))
        return ' '.join(s.get('text', '') for s in d.get('segments', [])).strip()
    raise RuntimeError(f'transcription failed rc={p.returncode}: {(p.stderr or p.stdout)[-400:]}')


def digest(text: str, context: str = '') -> dict:
    prompt = ('สรุปบันทึกเสียงภาษาไทยนี้ ตอบ JSON เท่านั้น: {"title":"หัวข้อสั้น ≤60 ตัวอักษร",'
              '"summary":"สรุป 3-6 bullet แต่ละบรรทัดขึ้นต้น - ","tasks":["สิ่งที่ต้องทำที่ระบุชัด (ว่างได้)"],'
              '"tags":["แท็กภาษาอังกฤษตัวเล็ก 1-4 คำ"],"people":["ชื่อคนที่พูดถึง"]} ห้ามแต่งงานที่ไม่ได้พูดถึง'
              + (f'\nบริบท: {context}' if context else '') + f'\n\nบันทึก:\n{text[:30000]}')
    raw = L.gemini_text(prompt, json_mode=True)
    try:
        return json.loads(raw)
    except ValueError:
        return json.loads(re.search(r'\{.*\}', raw, re.S).group(0))


def write_note(d: dict, transcript: str, audio: Path) -> Path:
    VAULT_DIR.mkdir(parents=True, exist_ok=True)
    title = re.sub(r'[\\/:*?"<>|#^\[\]]', ' ', d.get('title') or 'บันทึกเสียง').strip()[:60]
    f = VAULT_DIR / f"{L.now():%Y-%m-%d %H%M} {title}.md"
    tasks = '\n'.join(f'- [ ] {t}' for t in d.get('tasks') or []) or '_ไม่มี_'
    tags = ' '.join(f'#{re.sub(r"\\s+", "-", t)}' for t in (d.get('tags') or []))
    f.write_text(f"""---
type: voice-note
created: {L.now().isoformat(timespec='seconds')}
source: {audio.name}
tags: [voice-note{''.join(', ' + t for t in d.get('tags') or [])}]
---
# {title}

{tags}

## สรุป
{d.get('summary', '')}

## สิ่งที่ต้องทำ
{tasks}

## ถอดเสียงเต็ม
{transcript}
""", encoding='utf-8')
    return f


def to_keep(d: dict) -> dict | None:
    tasks = [t for t in d.get('tasks') or [] if t.strip()]
    if not tasks:
        return None
    body = {'actions': [{'op': 'create', 'title': f"🎙️ {d.get('title', 'บันทึกเสียง')}",
                         'items': [{'text': t, 'checked': False} for t in tasks[:30]]}]}
    p = subprocess.run(['/home/dev/.local/bin/gkeep', 'apply'], input=json.dumps(body, ensure_ascii=False),
                       capture_output=True, text=True, timeout=120)
    try:
        return json.loads(p.stdout)
    except ValueError:
        return {'ok': False, 'error': (p.stderr or p.stdout)[-200:]}


def process(audio: Path, keep: bool = True, context: str = '') -> dict:
    out = L.OUT_DIR / 'voice-notes' / audio.stem
    transcript = transcribe(audio, out)
    if not transcript:
        raise RuntimeError('empty transcript')
    d = digest(transcript, context)
    note = write_note(d, transcript, audio)
    k = to_keep(d) if keep else None
    return {'note': str(note), 'title': d.get('title'), 'summary': d.get('summary'), 'tasks': d.get('tasks') or [],
            'keep_ok': bool(k and k.get('ok')), 'chars': len(transcript)}


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument('audio')
    ap.add_argument('--no-keep', action='store_true')
    ap.add_argument('--context', default='')
    a = ap.parse_args()
    print(json.dumps(process(Path(a.audio).resolve(), not a.no_keep, a.context), ensure_ascii=False, indent=1))
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
