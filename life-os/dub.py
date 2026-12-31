#!/usr/bin/env python3
"""Cross-language dubbing (#16): Thai clip → Malay / English voice-over + subtitles.

1. STT on a worker (stt-offload, WhisperX) → timed Thai segments
2. Gemini translates per segment, length-aware (fits the original timing)
3. edge-tts (cloud, light) voices each segment — ms-MY / en-US neural voices
4. Mixing on a worker (agent-ctl run --requires ffmpeg,python): voice placed at each
   segment start, sped up ≤1.35× if long, original audio ducked to 18 %
Output: <name>.<lang>.mp4 + .srt in ~/.gemini/outputs/life-os/dub/ — FOR REVIEW ONLY.
Nothing is published; religious content must be checked by someone fluent first.

  dub.py <video.mp4> --lang ms|en [--voice ms-MY-OsmanNeural]
"""
from __future__ import annotations

import argparse
import json
import re
import shutil
import subprocess
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import lifeos_common as L  # noqa: E402

TTS_PY = '/home/dev/.local/share/motion-studio/venv/bin/python'
VOICES = {'ms': 'ms-MY-OsmanNeural', 'en': 'en-US-AndrewNeural'}
LANG_NAME = {'ms': 'Bahasa Melayu (Malaysia/ปัตตานี-friendly, standard spelling)', 'en': 'natural spoken English'}
OUT = L.OUT_DIR / 'dub'
MAX_SEG = 7.0

MIX_JOB = r'''
import json, os, subprocess, sys
root = os.environ["LAB_IN_DIR"]
plan_path = next(os.path.join(d, f) for d, _, fs in os.walk(root) for f in fs if f == "plan.json")
base = os.path.dirname(plan_path)
plan = json.load(open(plan_path, encoding="utf-8"))
out = os.environ["LAB_OUT_DIR"]
video = os.path.join(base, plan["video"])
inputs = ["-i", video]
filters, labels = [], []
for i, s in enumerate(plan["segments"], start=1):
    inputs += ["-i", os.path.join(base, s["file"])]
    tempo = max(1.0, min(1.35, s["tts_sec"] / max(0.3, s["slot_sec"])))
    filters.append(f"[{i}:a]atempo={tempo:.3f},adelay={int(s['start']*1000)}|{int(s['start']*1000)},volume=1.6[v{i}]")
    labels.append(f"[v{i}]")
filters.append(f"[0:a]volume=0.18[bg]")
filters.append(f"[bg]{''.join(labels)}amix=inputs={len(labels)+1}:normalize=0:dropout_transition=0[aout]")
print("LAB_PROGRESS 30 mixing", flush=True)
cmd = ["ffmpeg", "-y", "-loglevel", "error", *inputs, "-filter_complex", ";".join(filters),
       "-map", "0:v", "-map", "[aout]", "-c:v", "copy", "-c:a", "aac", "-b:a", "160k",
       os.path.join(out, plan["output"])]
r = subprocess.run(cmd)
print("LAB_PROGRESS 100 done", flush=True)
sys.exit(r.returncode)
'''


def stt(video: Path) -> list[dict]:
    out = OUT / video.stem / 'stt'
    p = subprocess.run(['/home/dev/.local/bin/stt-offload', str(video), '--lang', 'th', '--diarize', 'off', '--json',
                        '--out-dir', str(out)], capture_output=True, text=True, timeout=3600)
    info = next((json.loads(ln) for ln in reversed(p.stdout.splitlines()) if ln.startswith('{')), {})
    j = (info.get('files') or {}).get('json')
    if not j:
        raise RuntimeError(f'STT failed: {(p.stderr or p.stdout)[-300:]}')
    segs = json.loads(Path(j).read_text(encoding='utf-8')).get('segments', [])
    out = []
    for s in segs:  # long segments → ≤ MAX_SEG s chunks on word timestamps (pauses preferred)
        words = [w for w in s.get('words') or [] if w.get('start') is not None and w.get('end') is not None]
        if not words or s['end'] - s['start'] <= MAX_SEG:
            if s.get('text', '').strip():
                out.append({'start': float(s['start']), 'end': float(s['end']), 'th': s['text'].strip()})
            continue
        cur = [words[0]]
        for prev, w in zip(words, words[1:]):
            gap = w['start'] - prev['end']
            span = w['end'] - cur[0]['start']
            if span > MAX_SEG or (gap > 0.35 and span > MAX_SEG / 2):
                out.append({'start': cur[0]['start'], 'end': cur[-1]['end'], 'th': ''.join(x['word'] for x in cur)})
                cur = []
            cur.append(w)
        out.append({'start': cur[0]['start'], 'end': cur[-1]['end'], 'th': ''.join(x['word'] for x in cur)})
    return out


def translate(segs: list[dict], lang: str) -> list[dict]:
    items = [{'i': i, 'sec': round(s['end'] - s['start'], 1), 'th': s['th']} for i, s in enumerate(segs)]
    prompt = (f'แปลบทพากย์คลิปภาษาไทยเป็น {LANG_NAME[lang]} ทีละ segment ให้พูดจบในเวลา sec (ประมาณ 2.6 คำ/วินาที) '
              'ตัวเลขเบอร์โทรอ่านเป็นตัวเลขทีละหลัก (1669 → satu enam enam sembilan / one-six-six-nine) รักษาความหมาย ชื่อเฉพาะ และศัพท์ศาสนาอิสลามให้ถูกต้อง (อัลลอฮ์→Allah, ละหมาด→solat/prayer). '
              'ตอบ JSON array [{"i":0,"t":"..."}] เท่านั้น\n' + json.dumps(items, ensure_ascii=False))
    raw = L.gemini_text(prompt, json_mode=True, timeout=180)
    tr = {d['i']: d['t'] for d in json.loads(raw)}
    for i, s in enumerate(segs):
        s['t'] = tr.get(i, '').strip()
    return [s for s in segs if s['t']]


def srt(segs: list[dict]) -> str:
    def ts(x):
        h, r = divmod(x, 3600)
        m, s = divmod(r, 60)
        return f'{int(h):02d}:{int(m):02d}:{s:06.3f}'.replace('.', ',')
    return '\n'.join(f"{i}\n{ts(s['start'])} --> {ts(s['end'])}\n{s['t']}\n" for i, s in enumerate(segs, 1))


def tts(segs: list[dict], voice: str, d: Path):
    script = d / 'tts.py'
    script.write_text('''import asyncio, json, sys, edge_tts
segs, voice, outdir = json.load(open(sys.argv[1], encoding="utf-8")), sys.argv[2], sys.argv[3]
async def main():
    for i, s in enumerate(segs):
        await edge_tts.Communicate(s["t"], voice).save(f"{outdir}/seg{i:04d}.mp3")
asyncio.run(main())
''')
    (d / 'segs.json').write_text(json.dumps(segs, ensure_ascii=False))
    subprocess.run([TTS_PY, str(script), str(d / 'segs.json'), voice, str(d)], check=True, timeout=1800)
    for i, s in enumerate(segs):
        f = d / f'seg{i:04d}.mp3'
        dur = subprocess.run(['ffprobe', '-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', str(f)],
                             capture_output=True, text=True, timeout=30).stdout.strip()
        s['file'], s['tts_sec'] = f.name, float(dur or 0)
        nxt = segs[i + 1]['start'] if i + 1 < len(segs) else s['end'] + 2
        s['slot_sec'] = max(s['end'] - s['start'], nxt - s['start'] - 0.1)


def mix(video: Path, segs: list[dict], d: Path, out_name: str) -> Path:
    shutil.copy2(video, d / video.name)
    (d / 'plan.json').write_text(json.dumps({'video': video.name, 'output': out_name, 'segments': segs},
                                            ensure_ascii=False))
    (d / 'mix_job.py').write_text(MIX_JOB)
    out_dir = OUT / video.stem
    p = subprocess.run(['/home/dev/.local/bin/agent-ctl', 'run', '--name', f'dub-{video.stem[:30]}',
                        '--requires', 'python,ffmpeg', '--input', str(d), '--timeout', '1800', '--json',
                        '--cmd-win', 'for /r "%LAB_IN_DIR%" %f in (mix_job.py) do @if exist "%f" python "%f"',
                        '--cmd-posix', 'python3 "$(find "$LAB_IN_DIR" -name mix_job.py | head -1)"',
                        '--out-dir', str(out_dir)], capture_output=True, text=True, timeout=2400)
    if p.returncode == 3:  # no worker online → throttled local fallback (allowed by policy)
        env = {'LAB_IN_DIR': str(d), 'LAB_OUT_DIR': str(out_dir), 'PATH': '/usr/bin:/bin'}
        subprocess.run(['nice', '-n', '15', sys.executable, str(d / 'mix_job.py')], env=env, check=True, timeout=3600)
    elif p.returncode != 0:
        raise RuntimeError(f'mix job failed rc={p.returncode}: {p.stdout[-300:]} {p.stderr[-300:]}')
    f = next(out_dir.rglob(out_name), None)
    if not f:
        raise RuntimeError('mix produced no output')
    return f


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument('video')
    ap.add_argument('--lang', choices=list(VOICES), default='ms')
    ap.add_argument('--voice')
    a = ap.parse_args()
    video = Path(a.video).resolve()
    work = Path('/tmp') / f'dub-{re.sub(r"[^A-Za-z0-9_-]", "_", video.stem)[:40]}-{a.lang}'
    shutil.rmtree(work, ignore_errors=True)
    work.mkdir(parents=True)
    L.log('stt…')
    segs = stt(video)
    L.log(f'{len(segs)} segments → translate {a.lang}')
    segs = translate(segs, a.lang)
    OUT.mkdir(parents=True, exist_ok=True)
    (OUT / video.stem).mkdir(parents=True, exist_ok=True)
    srt_path = OUT / video.stem / f'{video.stem}.{a.lang}.srt'
    srt_path.write_text(srt(segs), encoding='utf-8')
    L.log('tts…')
    tts(segs, a.voice or VOICES[a.lang], work)
    L.log('mix on worker…')
    f = mix(video, segs, work, f'{video.stem}.{a.lang}.mp4')
    shutil.rmtree(work, ignore_errors=True)
    print(json.dumps({'video': str(f), 'srt': str(srt_path), 'segments': len(segs),
                      'review_url': L.local_file_url(f)}, ensure_ascii=False, indent=1))
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
