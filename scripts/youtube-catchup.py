#!/usr/bin/env python3
"""YouTube catch-up: retry daily clips whose YouTube upload failed.

New channels hit "The user has exceeded the number of videos they may upload"
(uploadLimitExceeded, rolling ~24h window). The daily scripts already resume a
finished job and only upload when re-run with --date, but nothing re-ran them,
so failed clips never reached YouTube. This cron job (hourly) picks the OLDEST
done job from the last few days that has a youtubeError and no youtubeUrl,
re-runs its script for that date (YouTube only), and uploads at most ONE clip
per run so we never burst the channel again.
"""
import json, re, subprocess, sys, time
from pathlib import Path

JOBS_DIR = Path("/home/dev/.gemini/outputs/video-studio/jobs")
PROJECTS = Path("/home/dev/projects")
NOTIFY = PROJECTS / "notify-telegram.py"
MAX_AGE_DAYS = 3
JOB_RE = re.compile(r"^daily-(news|tech|health|history|islamic)-(\d{8})$")


def read_json(p: Path):
    try:
        return json.loads(p.read_text(encoding="utf-8"))
    except Exception:
        return None


def pending_jobs():
    cutoff = time.time() - MAX_AGE_DAYS * 86400
    out = []
    for d in JOBS_DIR.iterdir():
        m = JOB_RE.match(d.name)
        if not m or not d.is_dir() or d.stat().st_mtime < cutoff:
            continue
        job = read_json(d / "job.json")
        if not isinstance(job, dict) or str(job.get("status") or "").lower() != "done":
            continue
        o = job.get("outputs") if isinstance(job.get("outputs"), dict) else {}
        # only jobs that tried YouTube and failed (never touch clips made before the channel existed)
        if o.get("youtubeUrl") or not o.get("youtubeError"):
            continue
        if not (d / "final.mp4").exists():
            continue
        slot, ymd = m.group(1), m.group(2)
        out.append((ymd, slot, d))
    return sorted(out)


def main() -> int:
    jobs = pending_jobs()
    if not jobs:
        print(f"[{time.strftime('%F %T')}] nothing to catch up")
        return 0
    ymd, slot, d = jobs[0]
    date = f"{ymd[:4]}-{ymd[4:6]}-{ymd[6:]}"
    if slot == "news":
        cmd = [sys.executable, str(PROJECTS / "daily-news-clip.py"), "--date", date]
    else:
        cmd = [sys.executable, str(PROJECTS / "daily-content-clip.py"), "--slot", slot, "--date", date]
    cmd += ["--no-telegram", "--no-facebook"]
    print(f"[{time.strftime('%F %T')}] retry {d.name} ({len(jobs)} pending): {' '.join(cmd[1:])}")
    try:
        subprocess.run(cmd, timeout=900, check=False)
    except subprocess.TimeoutExpired:
        print("  timeout")
        return 1
    o = (read_json(d / "job.json") or {}).get("outputs") or {}
    if o.get("youtubeUrl"):
        print(f"  OK {o['youtubeUrl']}")
        msg = (f"📺 <b>YouTube catch-up สำเร็จ</b>\n{d.name}\n{o['youtubeUrl']}\n"
               f"คงค้างอีก {len(jobs) - 1} คลิป (อัปโหลดชั่วโมงละ 1)")
        subprocess.run([sys.executable, str(NOTIFY), msg], check=False, timeout=60)
    else:
        print(f"  still failing: {str(o.get('youtubeError'))[:160]}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
