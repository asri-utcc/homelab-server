#!/usr/bin/env python3
"""Thumbnail A/B rotation (#14) for YouTube clips — free variants, no Flow credits.

YouTube's API exposes no per-thumbnail CTR, so this measures the next best proxy:
views gained per hour while each variant is live, over several rotations
(A→B→C→A→B→C, 8 h each by default), then pins the winner and reports.
Variants are rendered locally with PIL from 3 frames of the final video + the title
(cheap: three ffmpeg single-frame grabs). thumbnails.set works with the existing
youtube.upload token (the channel must be verified for custom thumbnails).

  thumb_ab.py make <job_dir>                    render variants for a Video-Factory job
  thumb_ab.py start <job_dir> [--hours 8 --rounds 2]
  thumb_ab.py tick                              (cron hourly) rotate / measure / finish
  thumb_ab.py status
"""
from __future__ import annotations

import argparse
import json
import subprocess
import sys
import textwrap
import time
import urllib.request
from pathlib import Path

from PIL import Image, ImageDraw, ImageEnhance, ImageFilter, ImageFont

sys.path.insert(0, str(Path(__file__).resolve().parent))
import lifeos_common as L  # noqa: E402
import yt_comments  # noqa: E402  (token refresh + REST helper)

FONT_TH = '/usr/share/fonts/truetype/noto/NotoSansThai-Bold.ttf'
FONT_LATIN = '/usr/share/fonts/truetype/noto/NotoSans-Bold.ttf'  # NotoSansThai has no digits/Latin


def runs(text: str):
    """Split into (is_thai, chunk) so each run is drawn with a font that has its glyphs."""
    out = []
    for ch in text:
        th = '\u0e00' <= ch <= '\u0e7f' or (ch == ' ' and out and out[-1][0])
        if out and out[-1][0] == th:
            out[-1][1] += ch
        else:
            out.append([th, ch])
    return out


def fonts(size: int):
    return {True: ImageFont.truetype(FONT_TH, size), False: ImageFont.truetype(FONT_LATIN, size)}


def text_w(d, text: str, size: int) -> float:
    f = fonts(size)
    return sum(d.textlength(c, font=f[t]) for t, c in runs(text))


def draw_mixed(d, xy, text: str, size: int, **kw):
    f = fonts(size)
    x, y = xy
    for t, c in runs(text):
        d.text((x, y + (0 if t else size * 0.06)), c, font=f[t], **kw)
        x += d.textlength(c, font=f[t])
STATE = 'thumb_ab'


def job_info(job_dir: Path) -> dict:
    j = json.loads((job_dir / 'job.json').read_text())
    vid = next((p for p in (job_dir / 'final.mp4', job_dir / 'mixed.mp4', job_dir / 'render.mp4') if p.exists()), None)
    channel = 'islamic' if 'islamic' in job_dir.name or 'tazkiyah' in job_dir.name else 'main'
    return {'title': j.get('title') or j.get('topic') or '', 'youtube_id': j.get('youtubeId'), 'video': str(vid),
            'channel': channel}


def frame(video: str, t: float, out: Path):
    subprocess.run(['nice', '-n', '15', 'ffmpeg', '-v', 'error', '-y', '-ss', f'{t:.2f}', '-i', video, '-frames:v', '1',
                    '-q:v', '2', str(out)], check=True, timeout=60)


def fit_cover(im: Image.Image, size=(1280, 720)) -> Image.Image:
    w, h = im.size
    tw, th = size
    if w / h < tw / th:  # vertical 9:16 clip → blurred fill background + centred frame
        bg = im.resize((tw, int(tw * h / w))).crop((0, 0, tw, th)).filter(ImageFilter.GaussianBlur(24))
        bg = ImageEnhance.Brightness(bg).enhance(0.55)
        fg = im.resize((int(th * w / h), th))
        bg.paste(fg, ((tw - fg.width) // 2, 0))
        return bg
    return im.resize(size)


def draw_text(im: Image.Image, text: str, style: str) -> Image.Image:
    d = ImageDraw.Draw(im)
    if style == 'clean':
        return im
    size = 92 if style == 'bold' else 78
    lines = textwrap.wrap(text, 16)[:3]
    if style == 'bold':  # big yellow text with heavy outline, bottom-left
        y = 720 - 40 - len(lines) * (size + 12)
        for ln in lines:
            draw_mixed(d, (44, y), ln, size, fill='#FFE14D', stroke_width=9, stroke_fill='black')
            y += size + 12
    else:  # 'banner': red band at the top with white text
        h = 36 + len(lines) * (size + 10)
        d.rectangle((0, 0, 1280, h), fill=(220, 30, 40))
        y = 18
        for ln in lines:
            w = text_w(d, ln, size)
            draw_mixed(d, ((1280 - w) / 2, y), ln, size, fill='white')
            y += size + 10
    return im


def make(job_dir: Path) -> list[str]:
    info = job_info(job_dir)
    dur = float(subprocess.run(['ffprobe', '-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0',
                                info['video']], capture_output=True, text=True, timeout=30).stdout.strip() or 30)
    out = L.OUT_DIR / 'thumbs' / job_dir.name
    out.mkdir(parents=True, exist_ok=True)
    paths = []
    for name, t, style in (('A', dur * 0.12, 'bold'), ('B', dur * 0.4, 'banner'), ('C', dur * 0.7, 'clean')):
        raw = out / f'raw-{name}.jpg'
        frame(info['video'], t, raw)
        im = fit_cover(Image.open(raw).convert('RGB'))
        im = ImageEnhance.Contrast(im).enhance(1.15)
        im = draw_text(im, info['title'], style)
        p = out / f'thumb-{name}.jpg'
        im.save(p, quality=88)
        raw.unlink(missing_ok=True)
        paths.append(str(p))
    return paths


def views(channel: str, vid: str) -> int:
    fname = 'youtube_token.json' if channel == 'main' else f'youtube_token_{channel}.json'
    d = yt_comments.yt(fname, 'videos', {'part': 'statistics', 'id': vid})
    return int(d['items'][0]['statistics'].get('viewCount', 0))


def set_thumb(channel: str, vid: str, path: str):
    fname = 'youtube_token.json' if channel == 'main' else f'youtube_token_{channel}.json'
    req = urllib.request.Request(f'https://www.googleapis.com/upload/youtube/v3/thumbnails/set?videoId={vid}',
                                 data=Path(path).read_bytes(),
                                 headers={'Authorization': f'Bearer {yt_comments.access_token(fname)}',
                                          'Content-Type': 'image/jpeg'})
    with urllib.request.urlopen(req, timeout=60) as r:
        r.read()


def start(job_dir: Path, hours: float, rounds: int) -> dict:
    info = job_info(job_dir)
    if not info['youtube_id']:
        raise SystemExit('job has no youtubeId yet')
    variants = make(job_dir)
    tests = L.kv_get(STATE, {}) or {}
    t = {'video': info['youtube_id'], 'channel': info['channel'], 'title': info['title'], 'variants': variants,
         'hours': hours, 'schedule': list(range(len(variants))) * rounds, 'step': -1, 'since': 0, 'since_views': 0,
         'gain': [0.0] * len(variants), 'time_h': [0.0] * len(variants), 'done': False}
    tests[info['youtube_id']] = t
    L.kv_set(STATE, tests)
    tick()
    return t


def tick() -> list[str]:
    tests = L.kv_get(STATE, {}) or {}
    msgs = []
    for vid, t in tests.items():
        if t['done']:
            continue
        now = time.time()
        if t['step'] >= 0 and now - t['since'] < t['hours'] * 3600:
            continue
        v = views(t['channel'], vid)
        if t['step'] >= 0:
            k = t['schedule'][t['step']]
            t['gain'][k] += v - t['since_views']
            t['time_h'][k] += (now - t['since']) / 3600
        t['step'] += 1
        if t['step'] >= len(t['schedule']):
            rate = [g / h if h else 0 for g, h in zip(t['gain'], t['time_h'])]
            best = max(range(len(rate)), key=lambda i: rate[i])
            set_thumb(t['channel'], vid, t['variants'][best])
            t['done'] = True
            msgs.append(f"🏆 A/B ปก «{L.esc(t['title'][:50])}» ชนะ: {'ABC'[best]} — " +
                        ' · '.join(f"{'ABC'[i]} {r:.1f} วิว/ชม." for i, r in enumerate(rate)))
            L.Telegram().send_file(t['variants'][best], caption=msgs[-1], method='sendPhoto', field='photo')
        else:
            k = t['schedule'][t['step']]
            set_thumb(t['channel'], vid, t['variants'][k])
            t['since'], t['since_views'] = now, v
    L.kv_set(STATE, tests)
    return msgs


def main() -> int:
    ap = argparse.ArgumentParser()
    sub = ap.add_subparsers(dest='cmd', required=True)
    m = sub.add_parser('make')
    m.add_argument('job_dir')
    s = sub.add_parser('start')
    s.add_argument('job_dir')
    s.add_argument('--hours', type=float, default=8)
    s.add_argument('--rounds', type=int, default=2)
    sub.add_parser('tick')
    sub.add_parser('status')
    a = ap.parse_args()
    if a.cmd == 'make':
        print('\n'.join(make(Path(a.job_dir))))
    elif a.cmd == 'start':
        t = start(Path(a.job_dir), a.hours, a.rounds)
        print(f"started A/B on {t['video']} ({len(t['schedule'])} slots × {t['hours']} h)")
    elif a.cmd == 'tick':
        print('\n'.join(tick()) or 'nothing to rotate')
    else:
        print(json.dumps(L.kv_get(STATE, {}), ensure_ascii=False, indent=1))
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
