#!/usr/bin/env python3
"""hook-lint — advisory checks for a clip's opening line and title (Thai + English).

Ideas adapted from the youtube-agent-skill hook rules; the regexes are rewritten for Thai.
These are heuristics, not a quality score: the upstream author notes they barely separate
a creator's good hooks from bad ones. Treat output as a checklist. Always exits 0.

  hook-lint.py --hook "ข่าวใหญ่ ..." --title "..." [--slot news]
  hook-lint.py --titles-json youtube_analytics_history.json   # audit published titles
"""
import argparse
import json
import re
import sys
from collections import Counter

GREETINGS = ("สวัสดี", "หวัดดี", "ยินดีต้อนรับ", "วันนี้เรามา", "วันนี้ผม", "วันนี้เราจะ", "ในคลิปนี้", "ก่อนอื่น", "hello", "hi everyone", "welcome")
SECOND_PERSON = ("คุณ", "เรา", "ของคุณ", "ใคร", "ทุกคน", "you")
CURIOSITY = ("ทำไม", "ไหม", "หรือเปล่า", "ความลับ", "ที่ไม่มีใครบอก", "แต่", "กลับ", "จริงหรือ", "?", "why", "how")
# Islamic-slot openings legitimately start with a salam; never flag it there.
SKIP_GREETING_SLOTS = {"islamic", "tazkiyah"}
TITLE_MAX = 60  # matches titleGuidance written by youtube-analytics-tuner


def first_sentence(text: str) -> str:
    parts = re.split(r"[.!?。\n]|\s{2,}", text.strip(), maxsplit=1)
    return parts[0].strip()


def lint_hook(hook: str, slot: str = "") -> list[str]:
    out = []
    s = first_sentence(hook)
    low = s.lower()
    if slot not in SKIP_GREETING_SLOTS and any(g in low for g in GREETINGS):
        out.append("เปิดด้วยทักทาย/แนะนำ — เปลี่ยนเป็นประเด็นหรือผลลัพธ์ในประโยคแรก")
    if len(s) > 70:
        out.append(f"ประโยคแรกยาว {len(s)} ตัวอักษร (เกิน ~70 ≈ 3 วินาทีแรกของเสียง TTS)")
    if not any(w in low for w in SECOND_PERSON + CURIOSITY):
        out.append("ไม่มีคำพูดถึงผู้ชม/ช่องว่างความอยากรู้")
    return out


def lint_title(title: str) -> list[str]:
    out = []
    t = re.sub(r"#\S+", "", title).strip()
    if len(t) > TITLE_MAX:
        out.append(f"ชื่อยาวเกิน {TITLE_MAX} ตัวอักษร (ตอนนี้ {len(t)})")
    if not re.search(r"\d", t):
        out.append("ชื่อไม่มีตัวเลข")
    if "#shorts" not in title.lower():
        out.append("ไม่มี #Shorts")
    return out


def audit(path: str) -> None:
    data = json.load(open(path, encoding="utf-8"))
    vids = {}
    for snap in data.get("snapshots", []):
        for v in snap.get("videos", []):
            vids[v["id"]] = v
    counts, total = Counter(), len(vids)
    for v in vids.values():
        counts.update({re.sub(r" \(ตอนนี้ \d+\)", "", m) for m in lint_title(v["title"])})
    print(f"ตรวจชื่อคลิปที่เผยแพร่แล้ว {total} คลิป")
    for msg, n in counts.most_common():
        print(f"  {n:4d} ({100 * n // max(total, 1)}%)  {msg}")


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--hook")
    ap.add_argument("--title")
    ap.add_argument("--slot", default="")
    ap.add_argument("--titles-json")
    a = ap.parse_args()
    if a.titles_json:
        audit(a.titles_json)
        return 0
    if not (a.hook or a.title):
        ap.print_help()
        return 0
    issues = (lint_hook(a.hook, a.slot) if a.hook else []) + (lint_title(a.title) if a.title else [])
    print("\n".join(f"- {i}" for i in issues) if issues else "ไม่พบจุดที่ต้องแก้ตามกฎเบื้องต้น")
    return 0


if __name__ == "__main__":
    sys.exit(main())
