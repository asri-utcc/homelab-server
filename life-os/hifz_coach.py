#!/usr/bin/env python3
"""Hifz (memorisation) coach (#18): recite → Arabic STT on a worker → word diff vs the mushaf.

Scope, honestly: this checks WORDS (skipped / swapped / extra), not tajweed (madd,
ghunnah, makharij) — STT cannot judge those reliably. It is a practice aid; a teacher
remains the judge. Quran text: api.alquran.cloud `quran-simple-clean` (cached locally).

  hifz_coach.py target 1:1-7
  hifz_coach.py check <audio>
"""
from __future__ import annotations

import difflib
import json
import re
import subprocess
import sys
import time
import urllib.request
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import lifeos_common as L  # noqa: E402

CACHE = L.STATE_DIR / 'quran-cache'
CACHE.mkdir(exist_ok=True)
DIAC = re.compile(r'[ؐ-ًؚ-ٰٟۖ-ۭـ]')


def norm(w: str) -> str:
    w = DIAC.sub('', w)
    w = re.sub('[إأآٱا]', 'ا', w)
    w = w.replace('ى', 'ي').replace('ة', 'ه').replace('ؤ', 'و').replace('ئ', 'ي')
    return re.sub(r'[^ء-ي]', '', w)


def surah(n: int) -> list[str]:
    f = CACHE / f'{n}.json'
    if not f.exists():
        with urllib.request.urlopen(f'https://api.alquran.cloud/v1/surah/{n}/quran-simple-clean', timeout=30) as r:
            d = json.loads(r.read())['data']
        f.write_text(json.dumps([a['text'] for a in d['ayahs']], ensure_ascii=False))
    return json.loads(f.read_text())


def parse_ref(ref: str) -> tuple[int, int, int]:
    m = re.fullmatch(r'(\d{1,3}):(\d{1,3})(?:-(\d{1,3}))?', ref.strip())
    if not m:
        raise ValueError('รูปแบบ ซูเราะฮ์:อายะฮ์ เช่น 1:1-7 หรือ 112:1')
    s, a, b = int(m.group(1)), int(m.group(2)), int(m.group(3) or m.group(2))
    return s, a, b


def target_text(ref: str) -> str:
    s, a, b = parse_ref(ref)
    ay = list(surah(s))
    basmala = 'بسم الله الرحمن الرحيم'
    if s not in (1, 9) and ay[0].startswith(basmala):  # the API prefixes ayah 1 with the basmala
        ay[0] = ay[0][len(basmala):].strip()
    return ' ۝ '.join(ay[a - 1:b])


def set_target(ref: str) -> str:
    txt = target_text(ref)
    L.kv_set('hifz_target', {'ref': ref, 'at': time.time()})
    return txt


def transcribe_ar(audio: Path) -> str:
    out = L.OUT_DIR / 'hifz' / audio.stem
    p = subprocess.run(['/home/dev/.local/bin/stt-offload', str(audio), '--lang', 'ar', '--diarize', 'off',
                        '--no-thai-words', '--json', '--out-dir', str(out)], capture_output=True, text=True, timeout=1800)
    info = next((json.loads(ln) for ln in reversed(p.stdout.splitlines()) if ln.startswith('{')), {})
    f = (info.get('files') or {}).get('txt')
    if f and Path(f).exists():
        return Path(f).read_text(encoding='utf-8')
    j = (info.get('files') or {}).get('json')
    if j and Path(j).exists():
        return ' '.join(s.get('text', '') for s in json.loads(Path(j).read_text()).get('segments', []))
    raise RuntimeError(f'STT failed: {(p.stderr or p.stdout)[-300:]}')


def compare(expected: str, heard: str) -> dict:
    exp = [w for w in expected.replace('۝', ' ').split() if norm(w)]
    got = [w for w in heard.split() if norm(w)]
    sm = difflib.SequenceMatcher(a=[norm(w) for w in exp], b=[norm(w) for w in got], autojunk=False)
    marks, issues = [], []
    for op, i1, i2, j1, j2 in sm.get_opcodes():
        if op == 'equal':
            marks += [('ok', w) for w in exp[i1:i2]]
        elif op == 'delete':
            marks += [('missed', w) for w in exp[i1:i2]]
            issues.append(f"ข้าม: {' '.join(exp[i1:i2])}")
        elif op == 'replace':
            marks += [('wrong', w) for w in exp[i1:i2]]
            issues.append(f"ควรเป็น «{' '.join(exp[i1:i2])}» ได้ยิน «{' '.join(got[j1:j2])}»")
        elif op == 'insert':
            issues.append(f"เกินมา: {' '.join(got[j1:j2])}")
    acc = sum(1 for m, _ in marks if m == 'ok') / max(1, len(exp))
    return {'accuracy': round(acc * 100), 'marks': marks, 'issues': issues, 'words': len(exp)}


def render(ref: str, r: dict) -> str:
    sym = {'ok': '', 'missed': '❌', 'wrong': '⚠️'}
    line = ' '.join(f"{sym[m]}<u>{L.esc(w)}</u>" if m != 'ok' else L.esc(w) for m, w in r['marks'])
    lines = [f"📖 <b>{L.esc(ref)}</b> · ตรงตามตัวบท {r['accuracy']}% ({r['words']} คำ)", f'<span dir="rtl">{line}</span>']
    if r['issues']:
        lines += ['', '<b>จุดที่ควรทวน</b>'] + [f'• {L.esc(i)}' for i in r['issues'][:10]]
    else:
        lines.append('ماشاء الله — ไม่พบคำตกหล่น ✨')
    lines.append('<i>ตรวจเฉพาะถ้อยคำ ไม่ได้ตัดสินตัจวีด — ให้ครูฟังยืนยันอีกที</i>')
    return '\n'.join(lines)


def check(audio: Path) -> str:
    t = L.kv_get('hifz_target')
    if not t:
        return 'ยังไม่ได้ตั้งเป้า — /hifz 1:1-7 ก่อน'
    heard = transcribe_ar(Path(audio))
    r = compare(target_text(t['ref']), heard)
    log = L.STATE_DIR / 'hifz-log.jsonl'
    with log.open('a') as f:
        f.write(json.dumps({'at': L.now().isoformat(), 'ref': t['ref'], 'accuracy': r['accuracy'],
                            'issues': r['issues']}, ensure_ascii=False) + '\n')
    return render(t['ref'], r)


if __name__ == '__main__':
    if len(sys.argv) >= 3 and sys.argv[1] == 'target':
        print(set_target(sys.argv[2]))
    elif len(sys.argv) >= 3 and sys.argv[1] == 'check':
        print(check(Path(sys.argv[2])))
    else:
        print(__doc__)
