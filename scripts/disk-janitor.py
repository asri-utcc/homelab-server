#!/usr/bin/env python3
"""disk-janitor.py — retention for the directories that keep filling /home.

Root cause of the recurring "disk almost full" alerts: nothing ever deleted
  ~/.gemini/agent-hub/jobs            (offload job tarballs / render outputs)
  ~/.gemini/outputs/video-studio/jobs (per-clip intermediates)
jobs.json only remembers the newest 100 jobs, so older job dirs are orphans.

Only regenerable data is removed. Final videos (final.mp4, branded_*.mp4) and
anything belonging to a queued/running hub job are never touched.

  disk-janitor.py              normal retention
  disk-janitor.py --aggressive shorter retention (used by Doctor at >=85%)
  disk-janitor.py --dry-run    report only
"""
import argparse
import json
import os
import shutil
import sys
import time

HUB = "/home/dev/.gemini/agent-hub"
HUB_JOBS = os.path.join(HUB, "jobs")
HUB_JOBS_JSON = os.path.join(HUB, "jobs.json")
VS_JOBS = "/home/dev/.gemini/outputs/video-studio/jobs"

DAY = 86400
TERMINAL = {"completed", "failed", "cancelled", "canceled", "error", "timeout", "timed_out"}

# bjob = Blender renders, possibly the only copy -> kept 14 days.
# (input.tar.gz max age, whole-dir max age) in days, by job-id prefix.
# gjob/bjob results are pulled by the caller right after completion; rjob/rmjob
# render.mp4 is already copied into video-studio/jobs by the pipeline.
HUB_POLICY = {"gjob": (1, 3), "bjob": (14, 14), "rmjob": (1, 7), "rjob": (1, 7)}
HUB_POLICY_AGGR = {"gjob": (0.5, 1), "bjob": (14, 14), "rmjob": (0.5, 2), "rjob": (0.5, 2)}

VS_INTERMEDIATES = ("render.mp4", "mixed.mp4", "work", "preview")
VS_AGE_DAYS, VS_AGE_DAYS_AGGR = 3, 1


def newest_mtime(path):
    """Newest mtime inside a dir (a job still writing keeps it young)."""
    best = os.lstat(path).st_mtime
    for root, dirs, files in os.walk(path):
        for n in dirs + files:
            try:
                best = max(best, os.lstat(os.path.join(root, n)).st_mtime)
            except OSError:
                pass
    return best


def size_of(path):
    if os.path.islink(path):
        return 0
    if os.path.isfile(path):
        return os.path.getsize(path)
    total = 0
    for root, _, files in os.walk(path):
        for n in files:
            try:
                total += os.lstat(os.path.join(root, n)).st_size
            except OSError:
                pass
    return total


def remove(path, base, dry):
    """rmtree/unlink only strictly inside `base`; never follows symlinks."""
    real = os.path.realpath(path)
    if not real.startswith(os.path.realpath(base) + os.sep):
        return 0
    freed = size_of(path)
    if not dry:
        try:
            if os.path.isdir(path) and not os.path.islink(path):
                shutil.rmtree(path)
            else:
                os.unlink(path)
        except OSError:
            return 0
    return freed


def active_hub_jobs():
    try:
        with open(HUB_JOBS_JSON) as f:
            data = json.load(f)
    except (OSError, ValueError):
        return None  # unknown -> be conservative
    return {j["jobId"] for j in data if isinstance(j, dict) and j.get("status") not in TERMINAL}


def clean_hub(aggr, dry, now):
    active = active_hub_jobs()
    if active is None or not os.path.isdir(HUB_JOBS):
        return 0, 0
    policy = HUB_POLICY_AGGR if aggr else HUB_POLICY
    freed = count = 0
    for name in os.listdir(HUB_JOBS):
        path = os.path.join(HUB_JOBS, name)
        prefix = name.split("_", 1)[0]
        if name in active or prefix not in policy or not os.path.isdir(path) or os.path.islink(path):
            continue
        in_age, dir_age = policy[prefix]
        age = (now - newest_mtime(path)) / DAY
        if age >= dir_age:
            f = remove(path, HUB_JOBS, dry)
        elif age >= in_age:
            f = remove(os.path.join(path, "input.tar.gz"), HUB_JOBS, dry) if os.path.exists(os.path.join(path, "input.tar.gz")) else 0
        else:
            continue
        if f:
            freed += f
            count += 1
    return freed, count


def clean_video_studio(aggr, dry, now):
    if not os.path.isdir(VS_JOBS):
        return 0, 0
    max_age = VS_AGE_DAYS_AGGR if aggr else VS_AGE_DAYS
    freed = count = 0
    for name in os.listdir(VS_JOBS):
        path = os.path.join(VS_JOBS, name)
        if not os.path.isdir(path) or os.path.islink(path):
            continue
        # Only clean a clip once its deliverable exists.
        if not os.path.exists(os.path.join(path, "final.mp4")):
            continue
        if (now - newest_mtime(path)) / DAY < max_age:
            continue
        got = 0
        for item in VS_INTERMEDIATES:
            p = os.path.join(path, item)
            if os.path.lexists(p):
                got += remove(p, VS_JOBS, dry)
        if got:
            freed += got
            count += 1
    return freed, count


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--aggressive", action="store_true")
    ap.add_argument("--dry-run", action="store_true")
    args = ap.parse_args()

    now = time.time()
    before = shutil.disk_usage("/home")
    hub_freed, hub_n = clean_hub(args.aggressive, args.dry_run, now)
    vs_freed, vs_n = clean_video_studio(args.aggressive, args.dry_run, now)
    after = shutil.disk_usage("/home")

    gb = 1024 ** 3
    tag = "[dry-run] " if args.dry_run else ""
    print(f"{tag}{time.strftime('%F %T')} hub-jobs: {hub_n} dirs, {hub_freed / gb:.1f} GB | "
          f"video-studio: {vs_n} clips, {vs_freed / gb:.1f} GB | "
          f"/home free {before.free / gb:.1f} -> {after.free / gb:.1f} GB")
    return 0


if __name__ == "__main__":
    sys.exit(main())
