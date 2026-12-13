#!/usr/bin/env python3
"""
missed-job-recovery.py
Automatic post-reboot & periodic missed-job recovery daemon/runner for Homelab.

Recovers daily scheduled clips and nightly housekeeping jobs that were missed
because the server was powered off, crashing, or in Memtest86+, or that were
interrupted mid-run by an unexpected reboot.

Safety & Anti-Duplicate Guarantees:
1. Global flock (/tmp/missed-job-recovery.lock) + per-slot fcntl lock probing
   so recovery never collides with an active cron run or another recovery run.
2. Grace period after scheduled cron time (15 min on periodic cron sweep,
   2 min on @reboot) so normal scheduled runs always go first.
3. Strict per-slot staleness window (max_delay_hours) + late-night quiet hours
   (01:40–06:30 Asia/Bangkok) for all public social-posting video slots,
   preventing stale news or 3 AM public YouTube/Facebook uploads.
4. Midnight-crossover awareness: checks both yesterday and today so 21:40 /
   22:50 / 23:40 / 23:55 jobs missed just before midnight still recover cleanly
   after 00:00 within their allowed window.
5. Persistent retry cap (missed_job_recovery_state.json) keyed by job_key +
   Linux boot_id so broken jobs never loop infinitely or spam Telegram.
6. On --trigger reboot, waits for NTP clock sync, internet reachability,
   lab-dashboard (port 8090), and Homelab Agent Hub worker reconnection before
   starting heavy media jobs.

Uses Python 3 standard library only.
"""

from __future__ import annotations

import argparse
from dataclasses import dataclass
from datetime import date, datetime, time as dtime, timedelta, timezone
import fcntl
import html
import json
import os
from pathlib import Path
import socket
import subprocess
import sys
import time
from typing import Any

try:
    from zoneinfo import ZoneInfo

    BKK_TZ = ZoneInfo("Asia/Bangkok")
except Exception:
    BKK_TZ = timezone(timedelta(hours=7))

PROJECTS_DIR = Path("/home/dev/projects")
CRON_LOGS_DIR = PROJECTS_DIR / "lab-dashboard" / "cron-logs"
VIDEO_STUDIO_DIR = Path("/home/dev/.gemini/outputs/video-studio")
JOBS_DIR = VIDEO_STUDIO_DIR / "jobs"
STRATEGY_PATH = VIDEO_STUDIO_DIR / "youtube_strategy.json"
TOPICS_HISTORY_PATH = VIDEO_STUDIO_DIR / "daily_topics_history.json"
STATE_PATH = VIDEO_STUDIO_DIR / "missed_job_recovery_state.json"
OBSIDIAN_DAILY_DIR = Path("/home/dev/storage/obsidian/Homelab-Vault/04-Daily")

NOTIFY_TELEGRAM = PROJECTS_DIR / "notify-telegram.py"
AGENT_CTL_BIN = Path("/home/dev/.local/bin/agent-ctl")
GLOBAL_LOCK_PATH = "/tmp/missed-job-recovery.lock"

# Quiet hours (Asia/Bangkok) during which NO public video clip recovery may start
QUIET_START_HM = (1, 40)   # 01:40
QUIET_END_HM = (6, 30)     # 06:30

# Minimum minutes after scheduled time before declaring a job missed
GRACE_MINUTES_CRON = 15
GRACE_MINUTES_REBOOT = 2
GRACE_MINUTES_MANUAL = 1

# Minimum cooldown between retry attempts on the same job_key
RETRY_COOLDOWN_SEC = 1200  # 20 minutes
SUBPROCESS_TIMEOUT_SEC = 3900  # 65 minutes per job max
STATE_RETENTION_DAYS = 30


@dataclass(frozen=True)
class JobSpec:
    spec_id: str
    label_th: str
    cron_hour: int
    cron_minute: int
    max_delay_hours: float
    public_post: bool
    kind: str  # "news_clip" | "content_clip" | "yt_tuner" | "obsidian_daily"
    slot: str | None = None
    lock_path: str | None = None
    log_filename: str = ""


JOB_SPECS: tuple[JobSpec, ...] = (
    JobSpec(
        spec_id="daily_news_clip",
        label_th="คลิปข่าวเช้า (07:30)",
        cron_hour=7,
        cron_minute=30,
        max_delay_hours=6.0,  # recover up to 13:30 (news gets stale later)
        public_post=True,
        kind="news_clip",
        slot="news",
        lock_path="/tmp/daily-news-clip.lock",
        log_filename="daily_news_clip.log",
    ),
    JobSpec(
        spec_id="daily_tech_clip",
        label_th="คลิปเทคโนโลยีรอบเที่ยง (11:40)",
        cron_hour=11,
        cron_minute=40,
        max_delay_hours=9.0,  # recover up to 20:40
        public_post=True,
        kind="content_clip",
        slot="tech",
        lock_path="/tmp/daily-content-clip-tech.lock",
        log_filename="daily_tech_clip.log",
    ),
    JobSpec(
        spec_id="daily_tazkiyah_clip",
        label_th="คลิปขัดเกลาใจใกล้ชิดอัลลอฮ์รอบบ่าย 3 (14:40)",
        cron_hour=14,
        cron_minute=40,
        max_delay_hours=7.0,  # recover up to 21:40
        public_post=True,
        kind="content_clip",
        slot="tazkiyah",
        lock_path="/tmp/daily-content-clip-tazkiyah.lock",
        log_filename="daily_tazkiyah_clip.log",
    ),
    JobSpec(
        spec_id="daily_health_clip",
        label_th="คลิปสุขภาพรอบเย็น (16:40)",
        cron_hour=16,
        cron_minute=40,
        max_delay_hours=6.5,  # recover up to 23:10
        public_post=True,
        kind="content_clip",
        slot="health",
        lock_path="/tmp/daily-content-clip-health.lock",
        log_filename="daily_health_clip.log",
    ),
    JobSpec(
        spec_id="daily_history_clip",
        label_th="คลิปประวัติศาสตร์รอบ 4 ทุ่ม (21:40)",
        cron_hour=21,
        cron_minute=40,
        max_delay_hours=3.5,  # recover up to 01:10 next day
        public_post=True,
        kind="content_clip",
        slot="history",
        lock_path="/tmp/daily-content-clip-history.lock",
        log_filename="daily_history_clip.log",
    ),
    JobSpec(
        spec_id="youtube_analytics_tuner",
        label_th="วิเคราะห์สถิติ YouTube ประจำคืน (22:50)",
        cron_hour=22,
        cron_minute=50,
        max_delay_hours=11.0,  # recover up to 09:50 next morning
        public_post=False,
        kind="yt_tuner",
        lock_path="/tmp/youtube-analytics-tuner.lock",
        log_filename="youtube_analytics_tuner.log",
    ),
    JobSpec(
        spec_id="daily_islamic_clip",
        label_th="คลิปศาสนาอิสลามรอบเที่ยงคืน (23:40)",
        cron_hour=23,
        cron_minute=40,
        max_delay_hours=2.0,  # recover up to 01:40 next day
        public_post=True,
        kind="content_clip",
        slot="islamic",
        lock_path="/tmp/daily-content-clip-islamic.lock",
        log_filename="daily_islamic_clip.log",
    ),
    JobSpec(
        spec_id="obsidian_daily_note",
        label_th="สรุปบันทึกประจำวัน Obsidian (23:55)",
        cron_hour=23,
        cron_minute=55,
        max_delay_hours=12.0,  # recover up to 11:55 next morning
        public_post=False,
        kind="obsidian_daily",
        lock_path=None,
        log_filename="obsidian_daily_note.log",
    ),
)


def now_utc_iso() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z")


def read_json_safe(path: Path) -> Any:
    try:
        if not path.exists():
            return None
        return json.loads(path.read_text(encoding="utf-8"))
    except Exception:
        return None


def atomic_write_json(path: Path, data: dict[str, Any]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.parent / f".{path.name}.tmp.{os.getpid()}"
    payload = json.dumps(data, ensure_ascii=False, indent=2) + "\n"
    try:
        with tmp.open("w", encoding="utf-8") as f:
            f.write(payload)
            f.flush()
            os.fsync(f.fileno())
        os.replace(tmp, path)
    except Exception:
        try:
            tmp.unlink(missing_ok=True)
        except OSError:
            pass
        raise


def get_boot_info() -> tuple[str, float, datetime]:
    boot_id = "unknown"
    try:
        boot_id = Path("/proc/sys/kernel/random/boot_id").read_text(encoding="utf-8").strip()
    except Exception:
        pass
    uptime_sec = 0.0
    try:
        raw = Path("/proc/uptime").read_text(encoding="utf-8").split()[0]
        uptime_sec = float(raw)
    except Exception:
        pass
    boot_dt = datetime.now(BKK_TZ) - timedelta(seconds=uptime_sec)
    return boot_id, uptime_sec, boot_dt


def acquire_global_lock(path: str):
    f = open(path, "a+", encoding="utf-8")
    try:
        fcntl.flock(f.fileno(), fcntl.LOCK_EX | fcntl.LOCK_NB)
        f.seek(0)
        f.truncate()
        f.write(f"{os.getpid()} {now_utc_iso()}\n")
        f.flush()
        return f
    except BlockingIOError:
        f.close()
        return None


def is_lock_held(lock_path: str | None) -> bool:
    if not lock_path:
        return False
    p = Path(lock_path)
    if not p.exists():
        return False
    try:
        fd = os.open(lock_path, os.O_RDWR)
    except OSError:
        return False
    try:
        fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
        fcntl.flock(fd, fcntl.LOCK_UN)
        return False
    except BlockingIOError:
        return True
    finally:
        try:
            os.close(fd)
        except OSError:
            pass


def is_in_quiet_hours(dt_bkk: datetime) -> bool:
    cur = (dt_bkk.hour, dt_bkk.minute)
    return QUIET_START_HM <= cur < QUIET_END_HM


def parse_iso_dt(raw: str | None) -> datetime | None:
    if not raw:
        return None
    s = raw.strip()
    if s.endswith("Z"):
        s = s[:-1] + "+00:00"
    try:
        dt = datetime.fromisoformat(s)
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=BKK_TZ)
        return dt.astimezone(BKK_TZ)
    except Exception:
        return None


def load_state() -> dict[str, Any]:
    data = read_json_safe(STATE_PATH)
    if not isinstance(data, dict):
        return {"version": 1, "entries": {}}
    entries = data.get("entries")
    if not isinstance(entries, dict):
        data["entries"] = {}
    return data


def save_state(state: dict[str, Any], now_bkk: datetime) -> None:
    entries = state.get("entries")
    if isinstance(entries, dict):
        cutoff = (now_bkk - timedelta(days=STATE_RETENTION_DAYS)).timestamp()
        pruned = {}
        for k, v in entries.items():
            if not isinstance(v, dict):
                continue
            last_ts = float(v.get("lastAttemptTs") or 0)
            if last_ts >= cutoff:
                pruned[k] = v
        state["entries"] = pruned
    state["updatedAt"] = now_utc_iso()
    atomic_write_json(STATE_PATH, state)


def load_recorded_history_job_ids() -> set[str]:
    data = read_json_safe(TOPICS_HISTORY_PATH)
    out: set[str] = set()
    if not isinstance(data, dict):
        return out
    items = data.get("items")
    if isinstance(items, list):
        for it in items:
            if isinstance(it, dict) and it.get("jobId"):
                out.add(str(it["jobId"]).strip())
    return out


def build_child_env() -> dict[str, str]:
    env = dict(os.environ)
    env["HOME"] = "/home/dev"
    std_paths = [
        "/home/dev/.local/bin",
        "/usr/local/sbin",
        "/usr/local/bin",
        "/usr/sbin",
        "/usr/bin",
        "/sbin",
        "/bin",
    ]
    existing = [p for p in env.get("PATH", "").split(":") if p]
    merged: list[str] = []
    for p in std_paths + existing:
        if p not in merged:
            merged.append(p)
    env["PATH"] = ":".join(merged)
    return env


def send_telegram(html_msg: str, env: dict[str, str]) -> bool:
    if not NOTIFY_TELEGRAM.exists():
        return False
    try:
        res = subprocess.run(
            ["/usr/bin/python3", str(NOTIFY_TELEGRAM), html_msg],
            capture_output=True,
            text=True,
            timeout=30,
            env=env,
            check=False,
        )
        return res.returncode == 0
    except Exception:
        return False


def check_tcp(host: str, port: int, timeout: float = 4.0) -> bool:
    try:
        with socket.create_connection((host, port), timeout=timeout):
            return True
    except OSError:
        return False


def has_online_worker(env: dict[str, str]) -> bool:
    if not AGENT_CTL_BIN.exists():
        return False
    try:
        res = subprocess.run(
            [str(AGENT_CTL_BIN), "nodes"],
            capture_output=True,
            text=True,
            timeout=10,
            env=env,
            check=False,
        )
        return res.returncode == 0 and "ONLINE" in (res.stdout or "")
    except Exception:
        return False


def wait_for_system_ready(max_wait_sec: int, env: dict[str, str]) -> dict[str, Any]:
    """Wait after reboot for NTP clock, internet, lab-dashboard, and Agent Hub worker."""
    start = time.monotonic()
    deadline = start + max(5, max_wait_sec)

    # 1. Sanity check system clock (NTP) + external HTTPS
    net_ok = False
    while time.monotonic() < deadline:
        if datetime.now(BKK_TZ).year >= 2026 and (
            check_tcp("api.telegram.org", 443, 4.0) or check_tcp("www.googleapis.com", 443, 4.0)
        ):
            net_ok = True
            break
        time.sleep(5)

    # 2. Wait for local lab-dashboard (port 8090, hosts Homelab Agent Hub + AI Router)
    dash_ok = False
    dash_deadline = min(deadline, time.monotonic() + 60)
    while time.monotonic() < dash_deadline:
        if check_tcp("127.0.0.1", 8090, 2.0):
            dash_ok = True
            break
        time.sleep(3)

    # 3. Give Homelab Agent Hub workers up to 45s to reconnect WebSocket so Remotion offloads cleanly
    worker_ok = False
    if dash_ok:
        worker_deadline = min(deadline, time.monotonic() + 45)
        while time.monotonic() < worker_deadline:
            if has_online_worker(env):
                worker_ok = True
                break
            time.sleep(5)

    return {
        "waitedSec": round(time.monotonic() - start, 1),
        "netOk": net_ok,
        "dashboardOk": dash_ok,
        "workerOnline": worker_ok,
    }


def inspect_job_instance(
    spec: JobSpec,
    run_date: date,
    *,
    now_bkk: datetime,
    boot_dt: datetime,
    boot_id: str,
    trigger: str,
    state_entries: dict[str, Any],
    history_job_ids: set[str],
) -> dict[str, Any]:
    sched_dt = datetime.combine(
        run_date, dtime(spec.cron_hour, spec.cron_minute), tzinfo=BKK_TZ
    )
    elapsed_sec = (now_bkk - sched_dt).total_seconds()
    grace_min = (
        GRACE_MINUTES_REBOOT
        if trigger == "reboot"
        else GRACE_MINUTES_MANUAL
        if trigger == "manual"
        else GRACE_MINUTES_CRON
    )

    if spec.kind == "news_clip":
        target_date = run_date - timedelta(days=1)
        job_key = f"daily-news-{target_date:%Y%m%d}"
        cmd = ["/usr/bin/python3", str(PROJECTS_DIR / "daily-news-clip.py"), "--date", target_date.isoformat()]
    elif spec.kind == "content_clip":
        target_date = run_date
        job_key = f"daily-{spec.slot}-{target_date:%Y%m%d}"
        cmd = [
            "/usr/bin/python3",
            str(PROJECTS_DIR / "daily-content-clip.py"),
            "--slot",
            str(spec.slot),
            "--date",
            target_date.isoformat(),
        ]
    elif spec.kind == "yt_tuner":
        target_date = run_date
        job_key = f"youtube-tuner-{run_date:%Y%m%d}"
        cmd = ["/usr/bin/python3", str(PROJECTS_DIR / "youtube-analytics-tuner.py")]
    elif spec.kind == "obsidian_daily":
        target_date = run_date
        job_key = f"obsidian-daily-{run_date:%Y%m%d}"
        cmd = ["/usr/bin/python3", str(PROJECTS_DIR / "obsidian-daily-note.py"), "--date", run_date.isoformat()]
    else:
        raise ValueError(f"Unknown spec kind: {spec.kind}")

    base_info: dict[str, Any] = {
        "specId": spec.spec_id,
        "labelTh": spec.label_th,
        "runDate": run_date.isoformat(),
        "targetDate": target_date.isoformat(),
        "jobKey": job_key,
        "scheduledAt": sched_dt.isoformat(timespec="minutes"),
        "elapsedMin": round(elapsed_sec / 60.0, 1),
        "maxDelayMin": round(spec.max_delay_hours * 60.0, 1),
        "publicPost": spec.public_post,
        "command": cmd,
        "logFile": str(CRON_LOGS_DIR / spec.log_filename),
        "action": "skip",
        "reason": "",
    }

    # 1. Future or inside grace window
    if elapsed_sec < 0:
        base_info["reason"] = "future_schedule"
        return base_info
    if elapsed_sec < grace_min * 60:
        base_info["reason"] = f"within_grace_{grace_min}m"
        return base_info

    # 2. Live lock check (never collide with active process)
    if is_lock_held(spec.lock_path):
        base_info["reason"] = "currently_running_lock_held"
        return base_info

    # 3. Check completion status first (even if outside window, for accurate reporting)
    raw_defect: str | None = None
    max_attempts = 2

    if spec.kind in ("news_clip", "content_clip"):
        job_dir = JOBS_DIR / job_key
        job_data = read_json_safe(job_dir / "job.json") if job_dir.exists() else None
        if not job_dir.exists() or not isinstance(job_data, dict):
            raw_defect = "missing_job"
            max_attempts = 2
        else:
            status = str(job_data.get("status") or "").strip().lower()
            outputs = job_data.get("outputs") if isinstance(job_data.get("outputs"), dict) else {}
            yt_url = str(outputs.get("youtubeUrl") or "").strip()
            yt_err = str(outputs.get("youtubeError") or "").strip()
            fb_url = str(outputs.get("facebookUrl") or "").strip()
            fb_err = str(outputs.get("facebookError") or "").strip()

            if status == "done":
                if yt_url or fb_url or (job_key in history_job_ids):
                    base_info["reason"] = "already_done_published"
                    return base_info
                if yt_err or fb_err:
                    # Handled hourly by youtube-catchup.py; never re-trigger full clip script
                    base_info["reason"] = "already_done_pending_catchup"
                    return base_info
                # Crashed in the narrow gap between studio_job.py done and upload_to_youtube
                raw_defect = "done_but_unposted"
                max_attempts = 1
            elif status in ("error", "failed"):
                updated_dt = parse_iso_dt(str(job_data.get("updatedAt") or ""))
                crashed_pre_boot = bool(updated_dt and updated_dt < boot_dt)
                if crashed_pre_boot:
                    raw_defect = f"failed_before_reboot ({status})"
                else:
                    # Wait at least 20m after an error before single safety retry
                    if updated_dt and (now_bkk - updated_dt).total_seconds() < RETRY_COOLDOWN_SEC and trigger == "cron":
                        base_info["reason"] = "error_cooldown_wait"
                        return base_info
                    # Gemini daily quota resets at midnight Pacific (08:00 UTC = 15:00 BKK);
                    # retrying before then would just burn the single attempt on another 429
                    err_txt = str(job_data.get("error") or "").lower()
                    if updated_dt and "exceeded your current quota" in err_txt:
                        upd_utc = updated_dt.astimezone(timezone.utc)
                        reset_utc = upd_utc.replace(hour=8, minute=0, second=0, microsecond=0)
                        if reset_utc <= upd_utc:
                            reset_utc += timedelta(days=1)
                        if now_bkk.astimezone(timezone.utc) < reset_utc + timedelta(minutes=2):
                            base_info["reason"] = f"quota_reset_wait (until {reset_utc.astimezone(BKK_TZ):%H:%M})"
                            return base_info
                    raw_defect = f"failed_status ({status})"
                max_attempts = 1
            else:
                # Status is queued/running/scripting/tts/rendering/mixing while lock is NOT held -> dead/crashed mid-run!
                raw_defect = f"interrupted_mid_run ({status or 'unknown'})"
                max_attempts = 2

    elif spec.kind == "yt_tuner":
        strat = read_json_safe(STRATEGY_PATH)
        strat_date = str(strat.get("date") or "").strip() if isinstance(strat, dict) else ""
        if strat_date and strat_date >= run_date.isoformat():
            base_info["reason"] = f"already_done (strategy_date={strat_date})"
            return base_info
        raw_defect = "missing_strategy_for_date"
        max_attempts = 2

    elif spec.kind == "obsidian_daily":
        note_path = OBSIDIAN_DAILY_DIR / f"{run_date.isoformat()}.md"
        if note_path.exists():
            try:
                txt = note_path.read_text(encoding="utf-8")
                if "<!-- AUTO:END -->" in txt:
                    base_info["reason"] = "already_done"
                    return base_info
            except Exception:
                pass
        raw_defect = "missing_daily_note"
        max_attempts = 2

    if not raw_defect:
        base_info["reason"] = "already_done"
        return base_info

    # 4. Staleness / max_delay_hours guard
    if elapsed_sec > spec.max_delay_hours * 3600:
        base_info["reason"] = f"expired_window ({raw_defect}; elapsed>{spec.max_delay_hours}h)"
        return base_info

    # 5. Late-night quiet hours guard for public social posts
    if spec.public_post and is_in_quiet_hours(now_bkk):
        base_info["reason"] = (
            f"quiet_hours_blocked ({QUIET_START_HM[0]:02d}:{QUIET_START_HM[1]:02d}-"
            f"{QUIET_END_HM[0]:02d}:{QUIET_END_HM[1]:02d}; {raw_defect})"
        )
        return base_info

    # 6. Retry cap & cooldown check from persistent state
    st = state_entries.get(job_key) if isinstance(state_entries.get(job_key), dict) else {}
    attempts = int(st.get("attempts") or 0)
    last_ts = float(st.get("lastAttemptTs") or 0.0)
    last_boot = str(st.get("lastBootId") or "")

    if st.get("lastResult") == "ok":
        base_info["reason"] = "state_recorded_ok"
        return base_info

    if attempts >= max_attempts:
        base_info["reason"] = f"retry_cap_reached ({attempts}/{max_attempts} for {raw_defect})"
        return base_info

    # Cooldown applies within the same boot (fresh reboot gets immediate shot once ready)
    if last_ts > 0 and last_boot == boot_id and (now_bkk.timestamp() - last_ts) < RETRY_COOLDOWN_SEC:
        rem_min = int((RETRY_COOLDOWN_SEC - (now_bkk.timestamp() - last_ts)) // 60) + 1
        base_info["reason"] = f"retry_cooldown ({rem_min}m left)"
        return base_info

    base_info["action"] = "recover"
    base_info["reason"] = raw_defect
    base_info["attemptNumber"] = attempts + 1
    base_info["maxAttempts"] = max_attempts
    return base_info


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    p = argparse.ArgumentParser(
        description="ตรวจสอบและรันกู้งานประจำวันที่พลาดหลังเครื่องรีบูต/ดับ (พร้อมระบบกันโพสต์ซ้ำและกันโพสต์ดึก)"
    )
    p.add_argument(
        "--trigger",
        choices=["reboot", "cron", "manual"],
        default="manual",
        help="แหล่งที่สั่งรัน (reboot = @reboot หลังเปิดเครื่อง, cron = รอบตรวจซ้ำอัตโนมัติ, manual = รันเอง)",
    )
    p.add_argument(
        "--wait-ready-sec",
        type=int,
        default=150,
        help="เวลารอระบบ/เน็ต/ลูกข่ายสูงสุดเมื่อ --trigger reboot (วินาที, ค่าเริ่มต้น: 150)",
    )
    p.add_argument(
        "--now",
        default=None,
        help="จำลองเวลาปัจจุบันแบบ ISO-8601 สำหรับทดสอบ (เช่น 2026-12-03T22:05:00+07:00)",
    )
    p.add_argument("--dry-run", action="store_true", help="ตรวจสอบและแสดงแผนโดยไม่สั่งรันจริง")
    p.add_argument("--json", action="store_true", help="แสดงผลเป็น JSON")
    p.add_argument("--no-telegram", action="store_true", help="ไม่ส่งข้อความแจ้งเตือนการเริ่มกู้งานเข้า Telegram")
    return p.parse_args(argv)


def main(argv: list[str] | None = None) -> int:
    args = parse_args(argv)
    env = build_child_env()

    if args.now:
        parsed_now = parse_iso_dt(args.now)
        if not parsed_now:
            print(f"Error: รูปแบบ --now ไม่ถูกต้อง: {args.now}", file=sys.stderr)
            return 2
        now_bkk = parsed_now
    else:
        now_bkk = datetime.now(BKK_TZ)

    lock_file = None
    if not args.dry_run:
        lock_file = acquire_global_lock(GLOBAL_LOCK_PATH)
        if lock_file is None:
            msg = f"[{now_bkk.strftime('%F %T')}] [skip] missed-job-recovery กำลังทำงานอยู่แล้ว"
            if args.json:
                print(json.dumps({"ok": True, "skipped": "locked", "message": msg}, ensure_ascii=False))
            else:
                print(msg)
            return 0

    try:
        readiness: dict[str, Any] | None = None
        if args.trigger == "reboot" and not args.dry_run and not args.now:
            readiness = wait_for_system_ready(args.wait_ready_sec, env)
            now_bkk = datetime.now(BKK_TZ)

        boot_id, uptime_sec, boot_dt = get_boot_info()
        state = load_state()
        entries = state.setdefault("entries", {})
        history_job_ids = load_recorded_history_job_ids()

        # Evaluate yesterday + today in chronological order so older missed jobs recover first
        candidate_dates = [now_bkk.date() - timedelta(days=1), now_bkk.date()]
        evaluations: list[dict[str, Any]] = []
        for d in candidate_dates:
            for spec in JOB_SPECS:
                ev = inspect_job_instance(
                    spec,
                    d,
                    now_bkk=now_bkk,
                    boot_dt=boot_dt,
                    boot_id=boot_id,
                    trigger=args.trigger,
                    state_entries=entries,
                    history_job_ids=history_job_ids,
                )
                evaluations.append(ev)

        to_recover = [ev for ev in evaluations if ev["action"] == "recover"]

        if args.dry_run:
            payload = {
                "ok": True,
                "dryRun": True,
                "trigger": args.trigger,
                "now": now_bkk.isoformat(timespec="seconds"),
                "uptimeMin": round(uptime_sec / 60.0, 1),
                "bootId": boot_id,
                "inQuietHours": is_in_quiet_hours(now_bkk),
                "recoverCount": len(to_recover),
                "recoverQueue": to_recover,
                "allChecked": evaluations,
            }
            if args.json:
                print(json.dumps(payload, ensure_ascii=False, indent=2))
            else:
                print(
                    f"[{now_bkk.strftime('%F %T')}] [dry-run] trigger={args.trigger} "
                    f"uptime={uptime_sec / 60:.1f}m quietHours={is_in_quiet_hours(now_bkk)} "
                    f"recover={len(to_recover)}"
                )
                for ev in evaluations:
                    if ev["reason"] == "future_schedule":
                        continue
                    mark = "🔄 RECOVER" if ev["action"] == "recover" else "⏭️  SKIP   "
                    print(
                        f"  {mark} | {ev['scheduledAt']} | {ev['jobKey']:<26} | "
                        f"elapsed={ev['elapsedMin']:>6.1f}m | {ev['reason']}"
                    )
            return 0

        if not to_recover:
            # Keep output quiet/minimal for skipOk cron compatibility
            if args.json:
                print(
                    json.dumps(
                        {
                            "ok": True,
                            "trigger": args.trigger,
                            "now": now_bkk.isoformat(timespec="seconds"),
                            "recoverCount": 0,
                        },
                        ensure_ascii=False,
                    )
                )
            elif args.trigger != "cron":
                print(
                    f"[{now_bkk.strftime('%F %T')}] [ok] trigger={args.trigger} "
                    f"ไม่พบงานที่พลาดหรือค้างหลังรีบูต (uptime={uptime_sec / 60:.1f}m)"
                )
            return 0

        CRON_LOGS_DIR.mkdir(parents=True, exist_ok=True)
        trigger_label = {
            "reboot": "หลังเครื่องรีบูต (@reboot)",
            "cron": "รอบตรวจซ้ำอัตโนมัติ (Safety Sweep)",
            "manual": "สั่งรันด้วยตัวเอง",
        }.get(args.trigger, args.trigger)

        if not args.no_telegram:
            bullet_lines = [
                f"• <b>{html.escape(ev['labelTh'])}</b> (<code>{html.escape(ev['jobKey'])}</code> — {html.escape(ev['reason'])})"
                for ev in to_recover
            ]
            start_html = "\n".join(
                [
                    "🔄 <b>ระบบกู้งานอัตโนมัติ (Missed-Job Recovery)</b>",
                    f"<b>โหมด:</b> {html.escape(trigger_label)} · Uptime {uptime_sec / 60:.0f} นาที",
                    f"<b>พบงานที่พลาด/ค้าง {len(to_recover)} รายการ:</b>",
                    *bullet_lines,
                    "กำลังทยอยรันชดเชยทีละงานตามลำดับ...",
                ]
            )
            send_telegram(start_html, env)

        results: list[dict[str, Any]] = []
        failed_items: list[dict[str, Any]] = []

        for ev in to_recover:
            job_key = ev["jobKey"]
            cmd = ev["command"]
            log_path = Path(ev["logFile"])
            started_bkk = datetime.now(BKK_TZ)

            # Re-verify lock right before launching in case cron just started it
            spec_obj = next((s for s in JOB_SPECS if s.spec_id == ev["specId"]), None)
            if spec_obj and is_lock_held(spec_obj.lock_path):
                print(f"[{started_bkk.strftime('%F %T')}] [skip-live] {job_key} เริ่มรันไปแล้ว ข้ามการกู้ซ้ำ")
                continue

            prev_entry = entries.get(job_key) if isinstance(entries.get(job_key), dict) else {}
            attempt_no = int(prev_entry.get("attempts") or 0) + 1
            entries[job_key] = {
                "specId": ev["specId"],
                "runDate": ev["runDate"],
                "attempts": attempt_no,
                "lastAttemptTs": started_bkk.timestamp(),
                "lastAttemptIso": started_bkk.isoformat(timespec="seconds"),
                "lastBootId": boot_id,
                "lastTrigger": args.trigger,
                "lastReason": ev["reason"],
                "lastResult": "running",
            }
            save_state(state, started_bkk)

            banner = (
                f"\n=== [{started_bkk.strftime('%F %T')}] MISSED-JOB RECOVERY "
                f"(trigger={args.trigger}, attempt={attempt_no}, reason={ev['reason']}) ===\n"
            )
            print(
                f"[{started_bkk.strftime('%F %T')}] [recover] {job_key} "
                f"(attempt {attempt_no}/{ev['maxAttempts']}, reason={ev['reason']}): {' '.join(cmd)}",
                flush=True,
            )

            rc = 1
            err_note = ""
            try:
                with log_path.open("a", encoding="utf-8") as lf:
                    lf.write(banner)
                    lf.flush()
                    proc = subprocess.run(
                        cmd,
                        cwd=str(PROJECTS_DIR),
                        env=env,
                        stdout=lf,
                        stderr=subprocess.STDOUT,
                        timeout=SUBPROCESS_TIMEOUT_SEC,
                        check=False,
                    )
                    rc = proc.returncode
            except subprocess.TimeoutExpired:
                err_note = f"timeout>{SUBPROCESS_TIMEOUT_SEC}s"
                rc = 124
            except Exception as exc:
                err_note = str(exc)
                rc = 1

            ended_bkk = datetime.now(BKK_TZ)
            dur_sec = round((ended_bkk - started_bkk).total_seconds(), 1)
            ok = rc == 0
            entries[job_key].update(
                {
                    "lastResult": "ok" if ok else "failed",
                    "lastExitCode": rc,
                    "lastDurationSec": dur_sec,
                    "lastError": err_note or None,
                    "finishedIso": ended_bkk.isoformat(timespec="seconds"),
                }
            )
            save_state(state, ended_bkk)

            item_res = {
                "jobKey": job_key,
                "labelTh": ev["labelTh"],
                "ok": ok,
                "exitCode": rc,
                "durationSec": dur_sec,
                "error": err_note or None,
            }
            results.append(item_res)
            if not ok:
                failed_items.append(item_res)
            print(
                f"[{ended_bkk.strftime('%F %T')}] [{'done' if ok else 'fail'}] {job_key} "
                f"rc={rc} dur={dur_sec}s {err_note}",
                flush=True,
            )

        if failed_items and not args.no_telegram:
            fail_lines = [
                f"• <b>{html.escape(it['labelTh'])}</b> (<code>{html.escape(it['jobKey'])}</code>) — exit={it['exitCode']} {html.escape(it['error'] or '')}"
                for it in failed_items
            ]
            send_telegram(
                "\n".join(
                    [
                        "⚠️ <b>กู้งานที่พลาดไม่สำเร็จบางรายการ</b>",
                        *fail_lines,
                        "ระบบบันทึกสถานะไว้แล้วเพื่อป้องกันการรันวนซ้ำ",
                    ]
                ),
                env,
            )

        if args.json:
            print(
                json.dumps(
                    {
                        "ok": len(failed_items) == 0,
                        "trigger": args.trigger,
                        "readiness": readiness,
                        "results": results,
                    },
                    ensure_ascii=False,
                    indent=2,
                )
            )

        return 0 if not failed_items else 1
    finally:
        if lock_file is not None:
            try:
                fcntl.flock(lock_file.fileno(), fcntl.LOCK_UN)
                lock_file.close()
            except Exception:
                pass


if __name__ == "__main__":
    raise SystemExit(main())
