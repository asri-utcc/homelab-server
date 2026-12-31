#!/usr/bin/env python3
"""Podcast RSS from Novel Studio audiobooks (#15) — Spotify / Apple Podcasts / any podcast app.

Builds an iTunes-compatible RSS 2.0 feed per Novel Studio project from the chapter MP3s
it already renders. Only projects whose license is public-domain / own / licensed are
published ('unknown' and 'personal' are skipped — copyright).

Files are staged in ~/.gemini/outputs/life-os/podcast/<pid>/ (feed.xml, cover.jpg, NNNN.mp3
hard-links). Podcast platforms need a PUBLIC https base URL (e.g. a Tailscale Funnel route
to that folder); pass it with --base-url. Nothing is exposed by this script.

  podcast_feed.py list
  podcast_feed.py build <pid> --base-url https://<public>/podcast [--author "..."]
"""
from __future__ import annotations

import argparse
import email.utils
import json
import os
import shutil
import sys
import datetime as dt
from pathlib import Path
from xml.sax.saxutils import escape

sys.path.insert(0, str(Path(__file__).resolve().parent))
import lifeos_common as L  # noqa: E402

NS_DIR = Path(os.environ.get('NOVEL_STUDIO_DIR', L.GEMINI_DIR / 'novel-studio')) / 'projects'
OUT = L.OUT_DIR / 'podcast'
PUBLISHABLE = {'public-domain', 'own', 'licensed'}


def projects() -> list[dict]:
    out = []
    for f in sorted(NS_DIR.glob('*/project.json')):
        try:
            p = json.loads(f.read_text())
            p['_dir'] = f.parent
            out.append(p)
        except ValueError:
            pass
    return out


def voiced(p: dict) -> list[dict]:
    return [c for c in sorted(p.get('chapters', []), key=lambda c: c.get('idx', 0))
            if (c.get('audio') or {}).get('file') and Path(c['audio']['file']).exists()]


def build(pid: str, base_url: str, author: str = 'Homelab Novel Studio') -> Path:
    p = next((x for x in projects() if x['id'] == pid), None)
    if not p:
        raise SystemExit(f'project {pid} not found')
    if p.get('license') not in PUBLISHABLE:
        raise SystemExit(f"license '{p.get('license')}' is not publishable — set public-domain/own/licensed first")
    chs = voiced(p)
    if not chs:
        raise SystemExit('no voiced chapters yet')
    d = OUT / pid
    d.mkdir(parents=True, exist_ok=True)
    base = base_url.rstrip('/') + f'/{pid}'
    cover_url = ''
    if p.get('coverFile') and Path(p['coverFile']).exists():
        shutil.copyfile(p['coverFile'], d / 'cover.jpg')
        cover_url = f'{base}/cover.jpg'
    title = p.get('titleTh') or p['title']
    items = []
    for c in chs:
        src = Path(c['audio']['file'])
        name = f"{c.get('idx', 0):04d}.mp3"
        dst = d / name
        if not dst.exists():
            try:
                os.link(src, dst)
            except OSError:
                shutil.copyfile(src, dst)
        at = dt.datetime.fromisoformat(str(c['audio'].get('at') or p['createdAt']).replace('Z', '+00:00'))
        dur = int(c['audio'].get('durationSec') or 0)
        items.append(f"""  <item>
   <title>{escape(c.get('titleTh') or c.get('title') or f"ตอนที่ {c.get('idx')}")}</title>
   <guid isPermaLink="false">{escape(pid)}-{escape(str(c['id']))}</guid>
   <pubDate>{email.utils.format_datetime(at)}</pubDate>
   <enclosure url="{escape(base)}/{name}" length="{dst.stat().st_size}" type="audio/mpeg"/>
   <itunes:duration>{dur // 3600:02d}:{dur % 3600 // 60:02d}:{dur % 60:02d}</itunes:duration>
   <itunes:episode>{int(c.get('idx') or 0)}</itunes:episode>
   <itunes:explicit>false</itunes:explicit>
  </item>""")
    xml = f"""<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:itunes="http://www.itunes.com/dtds/podcast-1.0.dtd" xmlns:atom="http://www.w3.org/2005/Atom">
 <channel>
  <title>{escape(title)}</title>
  <link>{escape(base)}/feed.xml</link>
  <atom:link href="{escape(base)}/feed.xml" rel="self" type="application/rss+xml"/>
  <language>th</language>
  <description>{escape(p.get('synopsis') or f'นิยายเสียงภาษาไทย: {title}')}</description>
  <itunes:author>{escape(author)}</itunes:author>
  <itunes:summary>{escape(p.get('synopsis') or title)}</itunes:summary>
  <itunes:type>serial</itunes:type>
  <itunes:explicit>false</itunes:explicit>
  <itunes:category text="Arts"><itunes:category text="Books"/></itunes:category>
  {f'<itunes:image href="{escape(cover_url)}"/>' if cover_url else ''}
{chr(10).join(items)}
 </channel>
</rss>
"""
    (d / 'feed.xml').write_text(xml, encoding='utf-8')
    return d / 'feed.xml'


def main() -> int:
    ap = argparse.ArgumentParser()
    sub = ap.add_subparsers(dest='cmd', required=True)
    sub.add_parser('list')
    b = sub.add_parser('build')
    b.add_argument('pid')
    b.add_argument('--base-url', required=True)
    b.add_argument('--author', default='Homelab Novel Studio')
    a = ap.parse_args()
    if a.cmd == 'list':
        ps = projects()
        if not ps:
            print('ยังไม่มีโปรเจกต์ใน Novel Studio')
        for p in ps:
            print(f"{p['id']}  {p.get('license'):14} voiced {len(voiced(p))}/{len(p.get('chapters', []))}  {p['title']}")
    else:
        print(build(a.pid, a.base_url, a.author))
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
