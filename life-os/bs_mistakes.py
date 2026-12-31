#!/usr/bin/env python3
"""BrightSpeak mistake notebook (#17): weakest skills → printable worksheet PDF + parent summary.

BrightSpeak keeps per-skill counters (attempts / correct / mastery / next_review_at with
fixed 1-2-4-7-14-30 day spacing) but not per-question wrong answers, so the "mistake
notebook" ranks skills by mastery + accuracy + overdue review, then builds fresh practice
items with BrightSpeak's OWN generators (js/bs-gen.js), plus an answer key page.

  bs_mistakes.py [--student ID] [--notify] [--per-skill 6] [--skills 4]
"""
from __future__ import annotations

import argparse
import datetime as dt
import html
import json
import math
import subprocess
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import lifeos_common as L  # noqa: E402

BS_ROOT = Path('/home/dev/projects/brightspeak-academy')
BS_DB = BS_ROOT / 'data/brightspeak.db'
GEN = Path(__file__).resolve().parent / 'js/bs-gen.js'
OUT = L.OUT_DIR / 'brightspeak'
RENDERABLE = {None, 'clock', 'pattern', 'objects', 'emoji', 'dots', 'tenframe', 'compare', 'add', 'sub', 'coins',
              'price', 'blocks', 'numberline', 'fractions', 'fraction', 'shape'}
E = html.escape


def weak_skills(c, sid: str, k: int) -> list[dict]:
    now = L.now().astimezone(dt.timezone.utc).isoformat()
    rows = c.execute('SELECT skill_id, attempts, correct, mastery, next_review_at, last_seen_at '
                     "FROM student_skill_mastery WHERE student_id=? AND subject_id='math'", (sid,)).fetchall()
    scored = []
    for r in rows:
        acc = r['correct'] / r['attempts'] if r['attempts'] else 0
        overdue = 1 if (r['next_review_at'] or '9') <= now else 0
        score = (1 - (r['mastery'] or 0)) * 2 + (1 - acc) + 0.4 * overdue
        scored.append({**dict(r), 'acc': round(acc, 2), 'overdue': bool(overdue), 'score': score})
    return sorted(scored, key=lambda x: -x['score'])[:k * 2]


def svg_clock(h, m):
    pts = []
    for i in range(12):
        a = math.radians(i * 30 - 60)
        pts.append(f'<text x="{50 + 38 * math.cos(a):.1f}" y="{54 + 38 * math.sin(a):.1f}" font-size="9" '
                   f'text-anchor="middle">{i + 1}</text>')
    ah = math.radians((h % 12 + m / 60) * 30 - 90)
    am = math.radians(m * 6 - 90)
    return (f'<svg viewBox="0 0 100 100" width="110"><circle cx="50" cy="50" r="46" fill="#fff" stroke="#222" '
            f'stroke-width="2"/>{"".join(pts)}<line x1="50" y1="50" x2="{50 + 24 * math.cos(ah):.1f}" '
            f'y2="{50 + 24 * math.sin(ah):.1f}" stroke="#222" stroke-width="4" stroke-linecap="round"/>'
            f'<line x1="50" y1="50" x2="{50 + 36 * math.cos(am):.1f}" y2="{50 + 36 * math.sin(am):.1f}" '
            f'stroke="#d33" stroke-width="2.5" stroke-linecap="round"/><circle cx="50" cy="50" r="3"/></svg>')


def visual(v) -> str:
    if not v:
        return ''
    k = v.get('kind')
    em = E(str(v.get('em', '●')))
    if k == 'clock':
        return svg_clock(v['h'], v['m'])
    if k == 'pattern':
        return '<div class="seq">' + ''.join(f'<span>{E(str(x)) if x != "?" else "&nbsp;"}</span>' for x in v['seq']) + '</div>'
    if k in ('objects', 'tenframe'):
        return f'<div class="em">{em * int(v.get("n", v.get("filled", 0)))}</div>'
    if k == 'dots':
        return f'<div class="em">{"●" * int(v["n"])}</div>'
    if k == 'emoji':
        return f'<div class="em big">{em}</div>'
    if k == 'compare':
        return (f'<div class="cmp"><div>{E(v["left"]["em"]) * v["left"]["n"]}</div><b>กับ</b>'
                f'<div>{E(v["right"]["em"]) * v["right"]["n"]}</div></div>')
    if k in ('add', 'sub'):
        return f'<div class="em">{em * v["a"]} {"＋" if k == "add" else "－"} {em * v["b"]}</div>'
    if k == 'coins':
        return '<div class="coins">' + ''.join(f'<span>{c}฿</span>' for c in v['items']) + '</div>'
    if k == 'price':
        return f'<div class="em">{em} ราคา {v["price"]} บาท ลด {v["discountPct"]}%</div>'
    if k == 'blocks':
        return (f'<div class="em">{"🟦" * v["hundreds"]} {"▮" * v["tens"]} {"▪" * v["ones"]}</div>'
                f'<small>🟦=ร้อย ▮=สิบ ▪=หน่วย</small>')
    if k == 'numberline':
        nums = range(v['from'], v['to'] + 1)
        return '<div class="seq">' + ''.join(f'<span>{"&nbsp;" if n == v.get("hide") else n}</span>' for n in nums) + '</div>'
    if k in ('fractions', 'fraction'):
        items = v.get('items') or [v]
        return '<div class="fr">' + ''.join(
            '<span>' + ''.join('■' if i < it.get('shaded', 0) else '□' for i in range(it.get('parts', 0))) + '</span>'
            for it in items) + '</div>'
    if k == 'shape':
        return f'<div class="em">รูป: {E(str(v.get("shape")))}</div>'
    return ''


def build(student: dict, skills: dict, ranking: list[dict]) -> Path:
    OUT.mkdir(parents=True, exist_ok=True)
    stamp = L.now().strftime('%Y%m%d')
    qhtml, keys, n = [], [], 0
    for sid, s in skills.items():
        items = [it for it in s['items'] if (it['visual'] or {}).get('kind') in RENDERABLE]
        if not items:
            continue
        info = next((r for r in ranking if r['skill_id'] == sid), {})
        qhtml.append(f'<h2>{E(s["title"])} <small>{E(s["std"])} · แม่นยำ {int(info.get("acc", 0) * 100)}% · '
                     f'ความชำนาญ {int((info.get("mastery") or 0) * 100)}%</small></h2>')
        for it in items:
            n += 1
            ch = ''.join(f'<span class="ch">○ {E(str(c))}</span>' for c in it['choices'])
            qhtml.append(f'<div class="q"><div class="num">{n}</div><div><p>{E(it["th"] or "")}</p>'
                         f'{"<p class=expr>" + E(it["expr"]) + "</p>" if it["expr"] else ""}{visual(it["visual"])}'
                         f'<div class="chs">{ch if ch else "<span class=line>ตอบ: ________</span>"}</div></div></div>')
            keys.append(f'<li>{n}. <b>{E(str(it["answer"]))}</b> — {E(it["explain"] or "")}</li>')
    name = student['nickname'] or student['name']
    doc = f'''<!doctype html><html lang="th"><meta charset="utf-8"><title>สมุดฝึกจุดอ่อน {E(name)}</title>
<style>@page{{size:A4;margin:14mm}}body{{font-family:"Noto Sans Thai","Sarabun",sans-serif;color:#222}}
h1{{margin:0;font-size:24px}}h2{{font-size:17px;border-bottom:2px solid #f59e0b;margin-top:18px}}h2 small{{font-weight:400;color:#666;font-size:11px}}
.q{{display:flex;gap:10px;break-inside:avoid;margin:10px 0;padding:8px;border:1px dashed #ccc;border-radius:10px}}
.num{{background:#f59e0b;color:#fff;border-radius:50%;width:26px;height:26px;display:flex;align-items:center;justify-content:center;font-weight:700;flex:none}}
.q p{{margin:2px 0;font-size:15px}}.expr{{font-size:20px!important;font-weight:700}}.em{{font-size:22px;letter-spacing:2px}}.big{{font-size:44px}}
.seq span,.coins span{{display:inline-block;min-width:34px;padding:4px 6px;margin:2px;border:2px solid #333;border-radius:6px;text-align:center;font-size:17px}}
.chs{{margin-top:6px}}.ch{{margin-right:22px;font-size:16px}}.cmp{{display:flex;gap:14px;align-items:center;font-size:22px}}.fr span{{font-size:22px;margin-right:16px}}
.key{{page-break-before:always}}.key li{{list-style:none;margin:3px 0;font-size:13px}}.head{{display:flex;justify-content:space-between;align-items:end}}</style>
<div class="head"><div><h1>📒 สมุดฝึกจุดอ่อน — {E(name)}</h1><div>BrightSpeak · {L.now():%d/%m/%Y} · {n} ข้อ</div></div>
<div>ชื่อ ________ คะแนน ____/{n}</div></div>{"".join(qhtml)}
<div class="key"><h2>เฉลย (สำหรับผู้ปกครอง)</h2><ul>{"".join(keys)}</ul></div></html>'''
    page = OUT / f'worksheet-{student["id"]}-{stamp}.html'
    page.write_text(doc, encoding='utf-8')
    return L.html_to_pdf(page)


def parent_summary(c, student: dict, ranking: list[dict]) -> str:
    week = (L.now() - dt.timedelta(days=7)).astimezone(dt.timezone.utc).isoformat()
    active = c.execute("SELECT count(*) n, sum(attempts) a FROM student_skill_mastery WHERE student_id=? AND last_seen_at>?",
                       (student['id'], week)).fetchone()
    mastered = c.execute("SELECT count(*) FROM student_skill_mastery WHERE student_id=? AND mastery>=0.9",
                         (student['id'],)).fetchone()[0]
    name = student['nickname'] or student['name']
    lines = [f"🧒 <b>{L.esc(name)}</b> · ⭐ {student['total_stars'] or 0} · 🔥 streak {student['streak_days'] or 0} วัน",
             f"สัปดาห์นี้ฝึก {active['n'] or 0} ทักษะ · ชำนาญแล้ว {mastered} ทักษะ",
             'จุดที่ต้องช่วย: ' + ', '.join(f"{L.esc(r['title'])} ({int(r['acc'] * 100)}%)" for r in ranking[:3])]
    return '\n'.join(lines)


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument('--student')
    ap.add_argument('--skills', type=int, default=4)
    ap.add_argument('--per-skill', type=int, default=6)
    ap.add_argument('--notify', action='store_true')
    args = ap.parse_args()
    c = L.ro(BS_DB)
    students = c.execute('SELECT * FROM students' + (' WHERE id=?' if args.student else ''),
                         (args.student,) if args.student else ()).fetchall()
    for st in students:
        rank = weak_skills(c, st['id'], args.skills)
        if not rank:
            print(f"{st['name']}: no math history yet")
            continue
        want = {r['skill_id']: args.per_skill for r in rank}
        p = subprocess.run(['node', str(GEN), str(BS_ROOT), json.dumps(want), L.now().strftime('%Y%m%d')],
                           capture_output=True, text=True, timeout=60)
        skills = json.loads(p.stdout)
        # keep the k weakest skills whose items we can actually draw on paper
        usable = {}
        for r in rank:
            s = skills.get(r['skill_id'])
            if s and any((it['visual'] or {}).get('kind') in RENDERABLE for it in s['items']):
                usable[r['skill_id']] = s
                r['title'] = s['title']
            if len(usable) >= args.skills:
                break
        rank = [r for r in rank if r['skill_id'] in usable]
        pdf = build(dict(st), usable, rank)
        summary = parent_summary(c, dict(st), rank)
        print(summary.replace('<b>', '').replace('</b>', ''), '\n→', pdf)
        if args.notify:
            L.Telegram().send_file(pdf, caption=f'📒 สมุดฝึกจุดอ่อนประจำสัปดาห์\n{summary}')
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
