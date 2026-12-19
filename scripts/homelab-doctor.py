#!/usr/bin/env python3
"""Homelab System Doctor — ตรวจสอบ วิเคราะห์ และซ่อมแซมบริการเบื้องต้นอัตโนมัติ + ส่งต่อ AI เมื่อซ่อมไม่ได้

Features:
1. ตรวจและซ่อมอัตโนมัติ (Rule-based Self-Healing, ไม่เปลืองโควตา AI):
   - Docker containers ทุกตัวที่ตั้ง restart policy ไว้ (เรียงตามลำดับ dependency, รองรับแก้ Exit 139 SIGSEGV page-cache)
   - PM2 services ทุกตัว (เคารพ lab-dashboard.hold และห้าม restart lab-dashboard ตรงๆ กลางคัน)
   - HTTP / TCP Service Endpoints ทั้ง 20 จุด (รอ warmup หลังสตาร์ท และรีสตาร์ทบริการต้นทางซ้ำเมื่อพอร์ตค้าง)
   - Systemd failed units, Swap Virtual RAM 3 ชั้น (zram0 + sda3 + /home/swapfile), พื้นที่ดิสก์ (/tmp & journal cleanup), RAM memmap, DNS
2. วิเคราะห์เชิงลึกด้วย AI (AI Escalation):
   - ทำงานอัตโนมัติเมื่อมีปัญหาที่ซ่อมเองไม่ได้ (unresolved) หรือเมื่อผู้ใช้กดขอวิเคราะห์ด้วย AI (--ai-always)
   - รองรับ DeepSeek API (เร็ว ~3 วิ ไม่กินโควตา Gemini) และ fallback ไปสมองกลาง AI Router (agy CLI)
3. แจ้งเตือน Telegram อัจฉริยะ + บันทึกประวัติสำหรับหน้า Lab Dashboard
"""

from __future__ import annotations

import argparse
import fcntl
import html
import json
import os
import re
import socket
import ssl
import subprocess
import sys
import time
import urllib.error
import urllib.request
from datetime import datetime

DOCTOR_DIR = "/home/dev/.gemini/doctor"
STATE_FILE = os.path.join(DOCTOR_DIR, "state.json")
HISTORY_FILE = os.path.join(DOCTOR_DIR, "history.jsonl")
IGNORE_FILE = os.path.join(DOCTOR_DIR, "ignore.json")
LOCK_FILE = "/tmp/homelab_doctor.lock"
HISTORY_MAX = 40

NOTIFY_SCRIPT = "/home/dev/projects/notify-telegram.py"
EVICT_SCRIPT = "/home/dev/projects/docker-evict-pagecache.py"
CLEANUP_TMP_SCRIPT = "/home/dev/projects/cleanup-tmp.sh"
DISK_JANITOR_SCRIPT = "/home/dev/projects/disk-janitor.py"
SAFE_RESTART_DASH = "/home/dev/.local/bin/safe-restart-dashboard"
DASHBOARD_HOLD_FILE = "/home/dev/.pm2/lab-dashboard.hold"
GEMINI_ENV_FILE = "/home/dev/.gemini/.env"
AGY_BIN = "/home/dev/.local/bin/agy"

PM2_CANDIDATES = [
    "/home/dev/.local/pm2/node_modules/.bin/pm2",
    "/usr/local/bin/pm2",
]

INFRA_PRIORITY_FIRST = {
    "lab-dockerproxy": 0,
    "lab-mongodb": 1,
    "omsin-db": 2,
    "lab-emqx": 3,
    "lab-wireguard": 4,
    "lab-homeassistant": 10,
    "lab-zigbee2mqtt": 11,
    "omsin-app": 12,
    "lab-mongo-express": 13,
    "lab-obsidian": 14,
    "lab-filebrowser": 15,
    "lab-uptime-kuma": 16,
    "lab-portainer": 17,
    "lab-caddy": 20,
}

EXPECTED_PM2 = [
    "lab-dashboard",
    "pm2-ui",
    "iot-dashboard",
    "onepercentbot",
    "whisper-stt",
    "ai-gateway",
    "pm2-logrotate",
]

SERVICE_PROBES = [
    {"id": "caddy", "label": "Caddy Proxy", "kind": "http", "url": "http://127.0.0.1:8080/", "ok": {200, 301, 302, 307, 308, 401}, "owner": ("docker", "lab-caddy")},
    {"id": "cockpit", "label": "Cockpit OS", "kind": "https", "url": "https://127.0.0.1:9090/os/", "ok": {200, 302}, "owner": ("systemd", "cockpit.socket")},
    {"id": "wireguard", "label": "WireGuard UI", "kind": "http", "url": "http://127.0.0.1:51821/", "ok": {200, 302}, "owner": ("docker", "lab-wireguard")},
    {"id": "emqx", "label": "EMQX Dashboard", "kind": "http", "url": "http://127.0.0.1:18083/", "ok": {200, 302}, "owner": ("docker", "lab-emqx")},
    {"id": "emqx-mqtt", "label": "EMQX MQTT (:1883)", "kind": "tcp", "host": "127.0.0.1", "port": 1883, "owner": ("docker", "lab-emqx")},
    {"id": "portainer", "label": "Portainer", "kind": "http", "url": "http://127.0.0.1:9000/api/system/status", "ok": {200}, "owner": ("docker", "lab-portainer")},
    {"id": "mongo-express", "label": "Mongo Express", "kind": "http", "url": "http://127.0.0.1:8081/mongo/", "ok": {200, 302, 401}, "owner": ("docker", "lab-mongo-express")},
    {"id": "mongodb", "label": "MongoDB (:27017)", "kind": "tcp", "host": "127.0.0.1", "port": 27017, "owner": ("docker", "lab-mongodb")},
    {"id": "uptime-kuma", "label": "Uptime Kuma", "kind": "http", "url": "http://127.0.0.1:3001/", "ok": {200, 302}, "owner": ("docker", "lab-uptime-kuma")},
    {"id": "pm2-ui", "label": "PM2 Web UI", "kind": "http", "url": "http://172.17.0.1:8082/", "ok": {200, 302}, "owner": ("pm2", "pm2-ui")},
    {"id": "filebrowser", "label": "File Browser", "kind": "http", "url": "http://127.0.0.1:8088/files/", "ok": {200, 301, 302}, "owner": ("docker", "lab-filebrowser")},
    {"id": "obsidian", "label": "Obsidian Vault", "kind": "http", "url": "http://127.0.0.1:3010/obsidian/", "ok": {200, 301, 302}, "owner": ("docker", "lab-obsidian")},
    {"id": "samba", "label": "Samba (:445)", "kind": "tcp", "host": "127.0.0.1", "port": 445, "owner": ("systemd", "smbd.service")},
    {"id": "homeassistant", "label": "Home Assistant", "kind": "http", "url": "http://127.0.0.1:8123/", "ok": {200, 301, 302, 405}, "owner": ("docker", "lab-homeassistant")},
    {"id": "zigbee2mqtt", "label": "Zigbee2MQTT", "kind": "http", "url": "http://127.0.0.1:8099/", "ok": {200, 301, 302}, "owner": ("docker", "lab-zigbee2mqtt")},
    {"id": "onepercentbot", "label": "OnePercentBotTrade", "kind": "http", "url": "http://127.0.0.1:6015/", "ok": {200, 301, 302}, "owner": ("pm2", "onepercentbot")},
    {"id": "iot-dashboard", "label": "IoT Dashboard", "kind": "http", "url": "http://127.0.0.1:8095/", "ok": {200, 301, 302, 401}, "owner": ("pm2", "iot-dashboard")},
    {"id": "whisper-stt", "label": "Whisper STT", "kind": "http", "url": "http://127.0.0.1:8096/health", "ok": {200}, "owner": ("pm2", "whisper-stt")},
    {"id": "ai-gateway", "label": "Homelab AI Gateway", "kind": "http", "url": "http://127.0.0.1:8097/health", "ok": {200, 401, 404}, "owner": ("pm2", "ai-gateway")},
    {"id": "omsin-app", "label": "Omsin App", "kind": "http", "url": "http://127.0.0.1:8086/", "ok": {200, 301, 302, 401}, "owner": ("docker", "omsin-app")},
]

DISK_MOUNTS = ["/", "/var", "/home", "/boot"]
EXPECTED_MEMMAP_START = 0x200000000
EXPECTED_MEMMAP_END = 0x2FFFFFFFF
LEGACY_MEMMAP_RANGES = ["206000000-206ffffff", "286000000-286ffffff"]


def find_pm2() -> str:
    for p in PM2_CANDIDATES:
        if os.path.exists(p):
            return p
    return "pm2"


def run_cmd(cmd: list[str], timeout: int = 30) -> tuple[int, str, str]:
    try:
        res = subprocess.run(cmd, capture_output=True, text=True, timeout=timeout)
        return res.returncode, (res.stdout or "").strip(), (res.stderr or "").strip()
    except subprocess.TimeoutExpired:
        return 124, "", f"timeout after {timeout}s"
    except Exception as exc:  # noqa: BLE001
        return 1, "", str(exc)


def load_ignore() -> dict[str, set[str]]:
    out: dict[str, set[str]] = {"containers": set(), "pm2": set(), "services": set()}
    if not os.path.exists(IGNORE_FILE):
        return out
    try:
        raw = json.loads(open(IGNORE_FILE, encoding="utf-8").read())
        for k in out:
            if isinstance(raw.get(k), list):
                out[k] = {str(x) for x in raw[k]}
    except Exception:  # noqa: BLE001
        pass
    return out


def probe_once(target: dict) -> tuple[bool, str]:
    kind = target["kind"]
    if kind == "tcp":
        try:
            with socket.create_connection((target["host"], int(target["port"])), timeout=3.0):
                return True, f"TCP :{target['port']} OK"
        except Exception as exc:  # noqa: BLE001
            return False, str(exc)
    ctx = None
    if kind == "https":
        ctx = ssl.create_default_context()
        ctx.check_hostname = False
        ctx.verify_mode = ssl.CERT_NONE
    req = urllib.request.Request(target["url"], method="GET", headers={"User-Agent": "HomelabDoctor/1.0"})
    try:
        with urllib.request.urlopen(req, timeout=4.0, context=ctx) as resp:
            code = resp.getcode()
            return (code in target["ok"]), f"HTTP {code}"
    except urllib.error.HTTPError as err:
        return (err.code in target["ok"]), f"HTTP {err.code}"
    except Exception as exc:  # noqa: BLE001
        return False, str(exc)


def probe_with_retry(target: dict, retries: int = 1, delay: float = 2.0) -> tuple[bool, str]:
    ok, detail = probe_once(target)
    for _ in range(max(0, retries - 1)):
        if ok:
            return True, detail
        time.sleep(delay)
        ok, detail = probe_once(target)
    return ok, detail


def inspect_containers() -> list[dict]:
    rc, out, _ = run_cmd(["docker", "ps", "-aq"], timeout=10)
    if rc != 0 or not out:
        return []
    ids = [x.strip() for x in out.splitlines() if x.strip()]
    if not ids:
        return []
    rc2, out2, _ = run_cmd(["docker", "inspect", *ids], timeout=15)
    if rc2 != 0 or not out2:
        return []
    try:
        return json.loads(out2)
    except Exception:  # noqa: BLE001
        return []


def container_tail_logs(name: str, lines: int = 20) -> str:
    _, out, err = run_cmd(["docker", "logs", "--tail", str(lines), name], timeout=10)
    combined = "\n".join(x for x in (out, err) if x).strip()
    return combined[-1500:]


def check_and_heal_docker(ignore: set[str], dry_run: bool, actions: list[dict], findings: list[dict]) -> tuple[set[str], int]:
    """Returns (recently_started_containers, total_checked)."""
    raw_list = inspect_containers()
    items = []
    for c in raw_list:
        name = str(c.get("Name") or "").lstrip("/")
        if not name or name in ignore:
            continue
        rp = ((c.get("HostConfig") or {}).get("RestartPolicy") or {}).get("Name") or ""
        is_managed = name.startswith("lab-") or name.startswith("omsin-") or rp in ("always", "unless-stopped", "on-failure")
        if not is_managed:
            continue
        items.append((INFRA_PRIORITY_FIRST.get(name, 50), name, c))

    items.sort(key=lambda x: (x[0], x[1]))
    recently_touched: set[str] = set()

    for _, name, c in items:
        st = c.get("State") or {}
        status = str(st.get("Status") or "unknown")
        exit_code = int(st.get("ExitCode") or 0)
        health = ((st.get("Health") or {}).get("Status")) or ""

        healthy_running = (status == "running" and health != "unhealthy")
        if healthy_running:
            continue

        logs_snip = container_tail_logs(name, 18)
        symptom = f"สถานะ {status}" + (f" (Exit {exit_code})" if status != "running" else "") + (f" · health={health}" if health else "")

        if dry_run:
            findings.append({
                "category": "docker",
                "target": name,
                "status": "unresolved",
                "symptom": symptom,
                "fix": "โหมดตรวจอย่างเดียว (ไม่ได้สั่งซ่อม)",
                "logs": logs_snip,
            })
            continue

        t0 = time.time()
        used_evict = False
        if exit_code == 139 or re.search(r"SIGSEGV|Segmentation fault|signal 11", logs_snip, re.I):
            used_evict = True
            rc_fix, out_fix, err_fix = run_cmd(["python3", EVICT_SCRIPT, name, "--restart"], timeout=90)
            fix_desc = "ล้าง RAM page-cache ที่เพี้ยนและสตาร์ทคอนเทนเนอร์ใหม่"
        elif status in ("exited", "stopped", "created", "dead"):
            rc_fix, out_fix, err_fix = run_cmd(["docker", "start", name], timeout=35)
            fix_desc = f"สั่ง docker start {name}"
        else:
            rc_fix, out_fix, err_fix = run_cmd(["docker", "restart", name], timeout=45)
            fix_desc = f"สั่ง docker restart {name}"

        recently_touched.add(name)
        time.sleep(3.0)

        # Verify state
        rc_v, out_v, _ = run_cmd(["docker", "inspect", "--format", "{{.State.Status}}|{{if .State.Health}}{{.State.Health.Status}}{{end}}", name], timeout=10)
        after_parts = out_v.split("|") if rc_v == 0 else ["unknown", ""]
        after_status = after_parts[0].strip()
        after_health = after_parts[1].strip() if len(after_parts) > 1 else ""
        # Note: right after start, health may be 'starting', which is good
        fixed = (rc_fix == 0 and after_status == "running" and after_health != "unhealthy")
        dur_ms = int((time.time() - t0) * 1000)

        actions.append({
            "target": f"docker:{name}",
            "action": fix_desc,
            "ok": fixed,
            "durationMs": dur_ms,
            "detail": f"{symptom} → {after_status}" + (f" ({after_health})" if after_health else ""),
        })
        findings.append({
            "category": "docker",
            "target": name,
            "status": "healed" if fixed else "unresolved",
            "symptom": symptom,
            "fix": fix_desc + (" (สำเร็จ)" if fixed else f" (ยังไม่สำเร็จ: {err_fix or after_status})"),
            "logs": "" if fixed else container_tail_logs(name, 20),
            "usedPageCacheEvict": used_evict,
        })

    return recently_touched, len(items)


def get_pm2_list() -> list[dict]:
    pm2_bin = find_pm2()
    rc, out, _ = run_cmd([pm2_bin, "jlist"], timeout=15)
    if rc != 0 or not out:
        return []
    try:
        idx = out.find("[")
        return json.loads(out[idx:] if idx >= 0 else out)
    except Exception:  # noqa: BLE001
        return []


def check_and_heal_pm2(ignore: set[str], source: str, dry_run: bool, actions: list[dict], findings: list[dict]) -> tuple[set[str], int]:
    pm2_bin = find_pm2()
    procs = get_pm2_list()
    by_name = {str(p.get("name") or ""): p for p in procs}
    touched: set[str] = set()

    checked = 0
    for name in EXPECTED_PM2:
        if name in ignore:
            continue
        p = by_name.get(name)
        if p is None and name == "pm2-logrotate":
            continue
        checked += 1
        env = (p or {}).get("pm2_env") or {}
        status = str(env.get("status") or "missing")
        if status == "online":
            continue

        if name == "lab-dashboard":
            if os.path.exists(DASHBOARD_HOLD_FILE) or source == "dashboard":
                continue
            if not dry_run and os.path.exists(SAFE_RESTART_DASH):
                subprocess.Popen(
                    ["setsid", "nohup", SAFE_RESTART_DASH],
                    stdout=subprocess.DEVNULL,
                    stderr=subprocess.DEVNULL,
                )
                actions.append({
                    "target": "pm2:lab-dashboard",
                    "action": "เรียก safe-restart-dashboard กู้คืนเบื้องหลัง",
                    "ok": True,
                    "durationMs": 50,
                    "detail": f"สถานะเดิม {status} → สั่งกู้คืนแบบปลอดภัยแล้ว",
                })
                findings.append({
                    "category": "pm2",
                    "target": name,
                    "status": "healed",
                    "symptom": f"โปรเซส PM2 สถานะ {status}",
                    "fix": "เรียก safe-restart-dashboard กู้คืนเรียบร้อย",
                    "logs": "",
                })
            continue

        symptom = f"โปรเซส PM2 สถานะ {status}"
        if dry_run:
            findings.append({
                "category": "pm2",
                "target": name,
                "status": "unresolved",
                "symptom": symptom,
                "fix": "โหมดตรวจอย่างเดียว",
                "logs": "",
            })
            continue

        t0 = time.time()
        rc_fix, _, err_fix = run_cmd([pm2_bin, "restart", name], timeout=25)
        touched.add(name)
        time.sleep(3.5)
        after_procs = {str(x.get("name") or ""): x for x in get_pm2_list()}
        after_status = str(((after_procs.get(name) or {}).get("pm2_env") or {}).get("status") or "missing")
        fixed = (rc_fix == 0 and after_status == "online")
        dur_ms = int((time.time() - t0) * 1000)

        err_log_path = str(env.get("pm_err_log_path") or "")
        logs_snip = ""
        if not fixed and err_log_path and os.path.exists(err_log_path):
            _, logs_snip, _ = run_cmd(["tail", "-n", "20", err_log_path], timeout=5)

        actions.append({
            "target": f"pm2:{name}",
            "action": f"สั่ง pm2 restart {name}",
            "ok": fixed,
            "durationMs": dur_ms,
            "detail": f"{status} → {after_status}",
        })
        findings.append({
            "category": "pm2",
            "target": name,
            "status": "healed" if fixed else "unresolved",
            "symptom": symptom,
            "fix": f"สั่ง pm2 restart {name}" + (" (สำเร็จ)" if fixed else f" (สถานะยังเป็น {after_status}: {err_fix})"),
            "logs": logs_snip[-1200:],
        })

    return touched, checked


def check_and_heal_services(
    ignore: set[str],
    touched_docker: set[str],
    touched_pm2: set[str],
    dry_run: bool,
    actions: list[dict],
    findings: list[dict],
) -> int:
    pm2_bin = find_pm2()
    restarted_owners: set[tuple[str, str]] = set()
    checked = 0

    for svc in SERVICE_PROBES:
        sid = svc["id"]
        if sid in ignore:
            continue
        checked += 1
        owner_kind, owner_name = svc["owner"]

        # Give newly started containers/apps extra warmup retries (e.g. Home Assistant takes ~10-18s)
        was_just_started = (owner_kind == "docker" and owner_name in touched_docker) or (
            owner_kind == "pm2" and owner_name in touched_pm2
        )
        retries = 9 if was_just_started else 2
        ok, detail = probe_with_retry(svc, retries=retries, delay=2.0)
        if ok:
            continue

        symptom = f"{svc['label']} ตอบสนองผิดปกติ ({detail})"
        owner_key = (owner_kind, owner_name)

        # If we already healed its container/pm2 in this run or already restarted this owner, don't loop-restart
        if dry_run or was_just_started or owner_key in restarted_owners:
            # If it was just started (like Home Assistant booting up), wait one extra 8s grace check before failing
            if was_just_started and not dry_run:
                ok2, detail2 = probe_with_retry(svc, retries=5, delay=2.0)
                if ok2:
                    continue
                detail = detail2
                symptom = f"{svc['label']} ยังไม่ตอบสนองหลังสตาร์ท ({detail})"
            findings.append({
                "category": "service",
                "target": svc["label"],
                "status": "unresolved",
                "symptom": symptom,
                "fix": "โหมดตรวจอย่างเดียว" if dry_run else f"สตาร์ท {owner_name} แล้วแต่พอร์ตยังไม่พร้อม ต้องตรวจสอบ log เพิ่มเติม",
                "logs": container_tail_logs(owner_name, 20) if owner_kind == "docker" else "",
            })
            continue

        # Attempt targeted owner restart once
        restarted_owners.add(owner_key)
        t0 = time.time()
        if owner_kind == "docker":
            rc_fix, _, err_fix = run_cmd(["docker", "restart", owner_name], timeout=45)
            fix_desc = f"รีสตาร์ทคอนเทนเนอร์ {owner_name}"
        elif owner_kind == "pm2" and owner_name != "lab-dashboard":
            rc_fix, _, err_fix = run_cmd([pm2_bin, "restart", owner_name], timeout=25)
            fix_desc = f"รีสตาร์ทโปรเซส PM2 {owner_name}"
        elif owner_kind == "systemd":
            rc_fix, _, err_fix = run_cmd(["sudo", "systemctl", "restart", owner_name], timeout=25)
            fix_desc = f"รีสตาร์ทบริการ systemd {owner_name}"
        else:
            rc_fix, err_fix, fix_desc = 1, "ข้ามการรีสตาร์ทอัตโนมัติ", "ข้าม"

        ok_after, detail_after = probe_with_retry(svc, retries=8, delay=2.0)
        dur_ms = int((time.time() - t0) * 1000)
        fixed = (rc_fix == 0 and ok_after)

        actions.append({
            "target": f"service:{sid}",
            "action": fix_desc,
            "ok": fixed,
            "durationMs": dur_ms,
            "detail": f"{detail} → {detail_after}",
        })
        findings.append({
            "category": "service",
            "target": svc["label"],
            "status": "healed" if fixed else "unresolved",
            "symptom": symptom,
            "fix": fix_desc + (f" (กลับมาออนไลน์ {detail_after})" if fixed else f" (ยังล้มเหลว: {err_fix or detail_after})"),
            "logs": "" if fixed else (container_tail_logs(owner_name, 20) if owner_kind == "docker" else ""),
        })

    return checked


def check_and_heal_host(dry_run: bool, actions: list[dict], findings: list[dict]) -> dict:
    vitals: dict[str, object] = {}

    # 1. Systemd failed units
    rc_s, out_s, _ = run_cmd(["systemctl", "--failed", "--no-legend", "--plain"], timeout=10)
    failed_units = []
    if rc_s == 0 and out_s:
        for line in out_s.splitlines():
            parts = line.split()
            if parts:
                failed_units.append(parts[0])
    vitals["failedUnits"] = failed_units

    safe_systemd_units = {"smbd.service", "nmbd.service", "cockpit.service", "cockpit.socket", "dev-zram0.swap", "home-swapfile.swap"}
    for unit in failed_units:
        if not dry_run and unit in safe_systemd_units:
            t0 = time.time()
            rc_u, _, err_u = run_cmd(["sudo", "systemctl", "restart", unit], timeout=20)
            rc_chk, out_chk, _ = run_cmd(["systemctl", "is-active", unit], timeout=5)
            fixed = (rc_u == 0 and out_chk.strip() in ("active", "activating"))
            actions.append({
                "target": f"systemd:{unit}",
                "action": f"รีสตาร์ท systemd unit {unit}",
                "ok": fixed,
                "durationMs": int((time.time() - t0) * 1000),
                "detail": out_chk.strip() or err_u,
            })
            findings.append({
                "category": "systemd",
                "target": unit,
                "status": "healed" if fixed else "unresolved",
                "symptom": f"Systemd unit ล้มเหลว ({unit})",
                "fix": f"รีสตาร์ท {unit}" + (" (สำเร็จ)" if fixed else f" (ยังไม่สำเร็จ: {err_u})"),
                "logs": "",
            })
        else:
            _, jlog, _ = run_cmd(["journalctl", "-u", unit, "-n", "15", "--no-pager"], timeout=8)
            findings.append({
                "category": "systemd",
                "target": unit,
                "status": "unresolved",
                "symptom": f"Systemd unit ล้มเหลว ({unit})",
                "fix": "ต้องตรวจสอบสาเหตุเพิ่มเติม (ไม่รีสตาร์ทสุ่มเสี่ยงอัตโนมัติ)",
                "logs": jlog[-1000:],
            })

    # 2. Swap 3-tier verification (zram0 + /dev/sda3 + /home/swapfile)
    swaps_raw = ""
    try:
        swaps_raw = open("/proc/swaps", encoding="utf-8").read()
    except OSError:
        pass
    active_swaps = []
    total_swap_gb = 0.0
    for line in swaps_raw.splitlines()[1:]:
        parts = line.split()
        if len(parts) >= 3:
            active_swaps.append(parts[0])
            total_swap_gb += int(parts[2]) / (1024 * 1024)
    vitals["swapTotalGb"] = round(total_swap_gb, 2)
    vitals["activeSwaps"] = active_swaps

    missing_zram = "/dev/zram0" not in active_swaps
    missing_swapfile = os.path.exists("/home/swapfile") and "/home/swapfile" not in active_swaps
    if missing_zram or missing_swapfile:
        symptom = f"Virtual RAM เปิดไม่ครบ ({', '.join(active_swaps) or 'ไม่มี'})"
        if not dry_run:
            t0 = time.time()
            if missing_zram:
                run_cmd(["sudo", "systemctl", "start", "dev-zram0.swap"], timeout=15)
            if missing_swapfile:
                run_cmd(["sudo", "/sbin/swapon", "-a"], timeout=15)
            swaps_after = open("/proc/swaps", encoding="utf-8").read() if os.path.exists("/proc/swaps") else ""
            fixed = ("/dev/zram0" in swaps_after) and (not os.path.exists("/home/swapfile") or "/home/swapfile" in swaps_after)
            actions.append({
                "target": "host:swap",
                "action": "เปิดใช้งาน zram0 และ swap ตาม /etc/fstab ซ้ำ",
                "ok": fixed,
                "durationMs": int((time.time() - t0) * 1000),
                "detail": "ครบ 3 ชั้นแล้ว" if fixed else "ยังเปิดไม่ครบ",
            })
            findings.append({
                "category": "host",
                "target": "Virtual RAM (Swap)",
                "status": "healed" if fixed else "unresolved",
                "symptom": symptom,
                "fix": "เปิด zram0 / swapon -a อัตโนมัติ" + (" (สำเร็จ)" if fixed else " (ยังไม่ครบ)"),
                "logs": "",
            })
        else:
            findings.append({
                "category": "host",
                "target": "Virtual RAM (Swap)",
                "status": "unresolved",
                "symptom": symptom,
                "fix": "โหมดตรวจอย่างเดียว",
                "logs": "",
            })

    # 3. RAM & memmap protection check
    meminfo = {}
    try:
        for line in open("/proc/meminfo", encoding="utf-8"):
            if ":" in line:
                k, v = line.split(":", 1)
                meminfo[k.strip()] = int(v.strip().split()[0])
    except OSError:
        pass
    mem_total_mb = round(meminfo.get("MemTotal", 0) / 1024, 1)
    mem_avail_mb = round(meminfo.get("MemAvailable", 0) / 1024, 1)
    hw_corrupt_kb = meminfo.get("HardwareCorrupted", 0)
    vitals["memTotalMb"] = mem_total_mb
    vitals["memAvailableMb"] = mem_avail_mb
    vitals["hardwareCorruptedKb"] = hw_corrupt_kb

    _, iomem_out, _ = run_cmd(["sudo", "cat", "/proc/iomem"], timeout=5)
    memmap_4g = False
    for line in iomem_out.splitlines():
        if line.startswith(" ") or " : " not in line:
            continue
        rng_part, kind_part = line.strip().split(" : ", 1)
        if kind_part == "Reserved" and "-" in rng_part:
            try:
                rs, re_ = (int(x, 16) for x in rng_part.split("-", 1))
                if rs <= EXPECTED_MEMMAP_START and re_ >= EXPECTED_MEMMAP_END:
                    memmap_4g = True
                    break
            except ValueError:
                pass
    memmap_legacy = all(rng in iomem_out and "Reserved" in iomem_out for rng in LEGACY_MEMMAP_RANGES)
    memmap_ok = memmap_4g or memmap_legacy
    vitals["memmapProtected"] = memmap_ok
    vitals["memmapMode"] = "4G" if memmap_4g else ("64M-pending-reboot" if memmap_legacy else "none")
    if not memmap_ok:
        findings.append({
            "category": "host",
            "target": "RAM Bad-Sector Shield (memmap)",
            "status": "unresolved",
            "symptom": "ไม่พบช่วง Reserved ของ memmap 4 GB (0x200000000-0x2ffffffff) ใน /proc/iomem",
            "fix": "กรุณาตรวจสอบ /etc/default/grub (memmap=4G\\$0x200000000) และรีบูตเครื่อง",
            "logs": "\n".join(l for l in iomem_out.splitlines() if "200000000" in l or "Reserved" in l)[:500],
        })

    if mem_total_mb > 0 and mem_avail_mb < 450:
        findings.append({
            "category": "host",
            "target": "หน่วยความจำ RAM",
            "status": "unresolved",
            "symptom": f"RAM ว่างเหลือน้อยมาก ({mem_avail_mb} MB จาก {mem_total_mb} MB)",
            "fix": "ตรวจสอบโปรเซสที่ใช้หน่วยความจำสูงผิดปกติ",
            "logs": "",
        })

    # 4. Disk space check + safe cleanup if >= 85%
    disks = {}
    for mnt in DISK_MOUNTS:
        if not os.path.exists(mnt):
            continue
        try:
            st = os.statvfs(mnt)
            total = st.f_blocks * st.f_frsize
            avail = st.f_bavail * st.f_frsize
            used = total - (st.f_bfree * st.f_frsize)
            # Same formula as `df` / server-health-check.py (used / (used + avail)),
            # so reserved ext4 blocks don't make Doctor read ~5% lower than the alert.
            denom = used + avail
            pct = round((used / denom) * 100.0, 1) if denom > 0 else 0.0
            disks[mnt] = {"usedPct": pct, "availGb": round(avail / (1024**3), 1)}
            if pct >= 85.0:
                symptom = f"พาร์ทิชัน {mnt} ใช้พื้นที่ไป {pct}% (เหลือว่าง {disks[mnt]['availGb']} GB)"
                if not dry_run:
                    t0 = time.time()
                    if os.path.exists(CLEANUP_TMP_SCRIPT):
                        run_cmd([CLEANUP_TMP_SCRIPT], timeout=20)
                    if mnt == "/home" and os.path.exists(DISK_JANITOR_SCRIPT):
                        run_cmd(["/usr/bin/python3", "-I", DISK_JANITOR_SCRIPT, "--aggressive"], timeout=280)
                    run_cmd(["sudo", "journalctl", "--vacuum-size=200M"], timeout=20)
                    run_cmd(["sudo", "apt-get", "clean"], timeout=20)
                    st2 = os.statvfs(mnt)
                    used2 = (st2.f_blocks - st2.f_bfree) * st2.f_frsize
                    denom2 = used2 + st2.f_bavail * st2.f_frsize
                    pct2 = round((used2 / denom2) * 100.0, 1) if denom2 > 0 else pct
                    fixed = pct2 < 85.0
                    actions.append({
                        "target": f"disk:{mnt}",
                        "action": "ล้างไฟล์ชั่วคราว (/tmp, journal, apt cache, งาน offload/วิดีโอเก่า)",
                        "ok": fixed,
                        "durationMs": int((time.time() - t0) * 1000),
                        "detail": f"{pct}% → {pct2}%",
                    })
                    findings.append({
                        "category": "disk",
                        "target": f"ดิสก์ {mnt}",
                        "status": "healed" if fixed else "unresolved",
                        "symptom": symptom,
                        "fix": f"ล้าง cache ระบบแล้ว เหลือ {pct2}%" + ("" if fixed else " (ยังสูงอยู่ ควรลบไฟล์ใหญ่เพิ่มเติม)"),
                        "logs": "",
                    })
                else:
                    findings.append({
                        "category": "disk",
                        "target": f"ดิสก์ {mnt}",
                        "status": "unresolved",
                        "symptom": symptom,
                        "fix": "โหมดตรวจอย่างเดียว",
                        "logs": "",
                    })
        except OSError:
            pass
    vitals["disks"] = disks

    # 5. Outbound DNS / Internet check
    net_ok = False
    for dns_ip in ("1.1.1.1", "8.8.8.8"):
        try:
            with socket.create_connection((dns_ip, 53), timeout=3.0):
                net_ok = True
                break
        except OSError:
            continue
    vitals["internetOk"] = net_ok
    if not net_ok:
        findings.append({
            "category": "network",
            "target": "การเชื่อมต่ออินเทอร์เน็ตภายนอก",
            "status": "unresolved",
            "symptom": "ติดต่อ DNS ภายนอก (1.1.1.1 / 8.8.8.8) ไม่ได้",
            "fix": "ตรวจสอบเราเตอร์อินเทอร์เน็ตหรือสาย LAN ของ homelab",
            "logs": "",
        })

    return vitals


def load_env_value(filepath: str, key: str) -> str:
    if not os.path.exists(filepath):
        return ""
    try:
        for line in open(filepath, encoding="utf-8"):
            line = line.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            k, v = line.split("=", 1)
            if k.strip() == key:
                return v.strip().strip('"').strip("'")
    except OSError:
        pass
    return ""


def run_ai_diagnosis(findings: list[dict], vitals: dict) -> dict | None:
    """Use fast DeepSeek HTTPS API (0 MB local RAM, 0 Gemini quota) with fallback to AI Router + agy CLI."""
    summary_payload = {
        "findings": [
            {
                "category": f["category"],
                "target": f["target"],
                "status": f["status"],
                "symptom": f["symptom"],
                "fix": f["fix"],
                "logs": (f.get("logs") or "")[-700:],
            }
            for f in findings
        ],
        "vitals": vitals,
    }
    prompt = (
        "คุณคือ System Doctor ประจำเครื่อง Linux Homelab ของนายท่าน (รายงานในนามพ่อบ้านชายวาฮิด สุขุม กระชับ ลงท้ายครับ/ขอรับ ห้ามใช้ค่ะ)\n"
        "วิเคราะห์ผลการตรวจสุขภาพและรายการที่ซ่อมอัตโนมัติไม่สำเร็จ (หรือสถานะปัจจุบัน) ด้านล่างนี้ "
        "ตอบเป็นภาษาไทยสั้นกระชับ ตรงประเด็น ไม่เกิน 5 บรรทัด (ห้ามใช้ Markdown ซับซ้อน ใช้หัวข้อ • ได้):\n"
        "1) สาเหตุหลักที่เป็นไปได้มากที่สุด\n"
        "2) วิธีแก้ไขขั้นต่อไปที่แนะนำให้ทำ\n\n"
        f"ข้อมูลระบบ:\n{json.dumps(summary_payload, ensure_ascii=False)}"
    )

    # 1) Fast DeepSeek API (3-5s, no local memory spike, preserves Gemini quota)
    ds_key = os.environ.get("DEEPSEEK_API_KEY") or load_env_value(GEMINI_ENV_FILE, "DEEPSEEK_API_KEY")
    if ds_key:
        try:
            body = json.dumps({
                "model": "deepseek-chat",
                "messages": [
                    {"role": "system", "content": "ตอบภาษาไทย กระชับ ชัดเจน แบบ Senior Linux SRE"},
                    {"role": "user", "content": prompt},
                ],
                "temperature": 0.2,
                "max_tokens": 450,
            }).encode("utf-8")
            req = urllib.request.Request(
                "https://api.deepseek.com/chat/completions",
                data=body,
                headers={
                    "Content-Type": "application/json",
                    "Authorization": f"Bearer {ds_key}",
                },
            )
            with urllib.request.urlopen(req, timeout=25) as resp:
                data = json.loads(resp.read().decode("utf-8"))
                text = (((data.get("choices") or [{}])[0].get("message") or {}).get("content") or "").strip()
                if text:
                    return {"engine": "deepseek-chat", "analysis": text}
        except Exception:  # noqa: BLE001
            pass

    # 2) Fallback: AI Router + agy CLI
    if os.path.exists(AGY_BIN):
        try:
            sys.path.insert(0, "/home/dev/projects")
            from ai_router_client import agy_attempts  # type: ignore

            attempts, _ = agy_attempts("cron.health", fallback=[("gemini-4-hydrogen-low", None)], max_router=3)
            for model, home in attempts[:2]:
                env = {**os.environ, "HOME": home} if home else None
                res = subprocess.run(
                    [
                        AGY_BIN,
                        "-p",
                        prompt,
                        "--model",
                        model,
                        "--disable-slash-commands",
                        "--dangerously-skip-permissions",
                        "--print-timeout",
                        "55s",
                    ],
                    cwd="/home/dev/projects",
                    capture_output=True,
                    text=True,
                    timeout=65,
                    env=env,
                )
                if res.returncode == 0 and res.stdout.strip():
                    return {"engine": model, "analysis": res.stdout.strip()[:1500]}
        except Exception:  # noqa: BLE001
            pass

    return None


def send_telegram_report(report: dict) -> bool:
    if not os.path.exists(NOTIFY_SCRIPT):
        return False
    status = report["overallStatus"]
    healed = [f for f in report["findings"] if f["status"] == "healed"]
    unresolved = [f for f in report["findings"] if f["status"] == "unresolved"]

    if status == "healthy":
        header = "🩺 <b>Homelab Doctor — ระบบปกติสมบูรณ์ 100%</b>"
    elif status == "healed":
        header = f"🩺✅ <b>Homelab Doctor — ตรวจพบและซ่อมแซมอัตโนมัติสำเร็จ ({len(healed)} รายการ)</b>"
    else:
        header = f"🩺🚨 <b>Homelab Doctor — พบปัญหาที่ต้องดูแลต่อ ({len(unresolved)} รายการ)</b>"

    lines = [header]
    for f in healed[:8]:
        lines.append(f"• ✅ <b>{html.escape(f['target'])}</b>: {html.escape(f['symptom'])} → {html.escape(f['fix'])}")
    for f in unresolved[:8]:
        lines.append(f"• ⚠️ <b>{html.escape(f['target'])}</b>: {html.escape(f['symptom'])} ({html.escape(f['fix'])})")

    ai_info = report.get("aiDiagnosis")
    if ai_info and ai_info.get("analysis"):
        clean_ai = html.escape(str(ai_info["analysis"]).strip())
        if len(clean_ai) > 1200:
            clean_ai = clean_ai[:1197] + "..."
        lines.append(f"\n🤖 <b>วิเคราะห์โดย AI ({html.escape(str(ai_info.get('engine') or 'AI'))}):</b>\n{clean_ai}")

    msg = "\n".join(lines)[:3800]
    rc, _, _ = run_cmd(["python3", NOTIFY_SCRIPT, msg], timeout=20)
    return rc == 0


def persist_report(report: dict) -> None:
    os.makedirs(DOCTOR_DIR, exist_ok=True)
    tmp_state = STATE_FILE + ".tmp"
    with open(tmp_state, "w", encoding="utf-8") as f:
        json.dump(report, f, ensure_ascii=False, indent=2)
    os.replace(tmp_state, STATE_FILE)

    existing: list[str] = []
    if os.path.exists(HISTORY_FILE):
        try:
            existing = [ln for ln in open(HISTORY_FILE, encoding="utf-8").read().splitlines() if ln.strip()]
        except OSError:
            existing = []
    compact = {
        "id": report["id"],
        "startedAt": report["startedAt"],
        "finishedAt": report["finishedAt"],
        "durationMs": report["durationMs"],
        "source": report["source"],
        "overallStatus": report["overallStatus"],
        "summaryText": report["summaryText"],
        "counts": report["counts"],
        "findings": [
            {"category": x["category"], "target": x["target"], "status": x["status"], "symptom": x["symptom"], "fix": x["fix"]}
            for x in report["findings"]
        ],
        "aiDiagnosis": report.get("aiDiagnosis"),
    }
    existing.append(json.dumps(compact, ensure_ascii=False))
    existing = existing[-HISTORY_MAX:]
    tmp_hist = HISTORY_FILE + ".tmp"
    with open(tmp_hist, "w", encoding="utf-8") as f:
        f.write("\n".join(existing) + "\n")
    os.replace(tmp_hist, HISTORY_FILE)


def main() -> int:
    parser = argparse.ArgumentParser(description="Homelab System Doctor — Self-healing + AI Escalation")
    parser.add_argument("--source", default="cli", choices=["cli", "cron", "dashboard"], help="Trigger source")
    parser.add_argument("--dry-run", action="store_true", help="Check only without performing auto-fixes")
    parser.add_argument("--ai-always", action="store_true", help="Run AI summary even when healthy/healed")
    parser.add_argument("--no-ai", action="store_true", help="Disable AI escalation")
    parser.add_argument("--notify", action="store_true", help="Send Telegram notification when healed/escalated")
    parser.add_argument("--notify-always", action="store_true", help="Send Telegram notification even when healthy")
    parser.add_argument("--json", action="store_true", help="Print JSON report to stdout")
    args = parser.parse_args()

    os.makedirs(DOCTOR_DIR, exist_ok=True)
    lock_fd = open(LOCK_FILE, "w", encoding="utf-8")
    try:
        fcntl.flock(lock_fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
    except BlockingIOError:
        # Wait up to 25s if another check is finishing
        waited = False
        for _ in range(25):
            time.sleep(1.0)
            try:
                fcntl.flock(lock_fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
                waited = True
                break
            except BlockingIOError:
                continue
        if not waited:
            err_obj = {"ok": False, "error": "Doctor กำลังตรวจสอบอยู่ในอีกโปรเซสหนึ่ง กรุณารอสักครู่"}
            print(json.dumps(err_obj, ensure_ascii=False) if args.json else err_obj["error"])
            return 2

    t_start = time.time()
    started_iso = datetime.now().astimezone().isoformat(timespec="seconds")
    ignore = load_ignore()
    actions: list[dict] = []
    findings: list[dict] = []

    touched_docker, docker_checked = check_and_heal_docker(ignore["containers"], args.dry_run, actions, findings)
    touched_pm2, pm2_checked = check_and_heal_pm2(ignore["pm2"], args.source, args.dry_run, actions, findings)
    services_checked = check_and_heal_services(ignore["services"], touched_docker, touched_pm2, args.dry_run, actions, findings)
    vitals = check_and_heal_host(args.dry_run, actions, findings)

    healed_count = sum(1 for x in findings if x["status"] == "healed")
    unresolved_count = sum(1 for x in findings if x["status"] == "unresolved")

    if unresolved_count > 0:
        overall = "escalated"
    elif healed_count > 0:
        overall = "healed"
    else:
        overall = "healthy"

    ai_diag = None
    if not args.no_ai and (unresolved_count > 0 or args.ai_always):
        ai_diag = run_ai_diagnosis(findings, vitals)

    if overall == "healthy":
        summary_text = f"ระบบปกติสมบูรณ์ 100% (ตรวจ Docker {docker_checked} · PM2 {pm2_checked} · บริการ {services_checked} จุด · Swap {vitals.get('swapTotalGb', 0)} GB)"
    elif overall == "healed":
        summary_text = f"ตรวจพบและซ่อมแซมอัตโนมัติสำเร็จ {healed_count} รายการ — ทุกบริการกลับมาทำงานปกติแล้ว"
    else:
        summary_text = f"พบปัญหาค้าง {unresolved_count} รายการ" + (f" (ซ่อมสำเร็จไป {healed_count} รายการ)" if healed_count else "") + " — ต้องตรวจสอบเพิ่มเติม"

    finished_iso = datetime.now().astimezone().isoformat(timespec="seconds")
    duration_ms = int((time.time() - t_start) * 1000)

    report = {
        "ok": True,
        "id": f"doc_{int(t_start * 1000)}",
        "startedAt": started_iso,
        "finishedAt": finished_iso,
        "durationMs": duration_ms,
        "source": args.source,
        "dryRun": args.dry_run,
        "overallStatus": overall,
        "summaryText": summary_text,
        "counts": {
            "dockerChecked": docker_checked,
            "pm2Checked": pm2_checked,
            "servicesChecked": services_checked,
            "issuesFound": len(findings),
            "healed": healed_count,
            "unresolved": unresolved_count,
        },
        "actions": actions,
        "findings": findings,
        "vitals": vitals,
        "aiDiagnosis": ai_diag,
        "telegramSent": False,
    }

    should_notify = args.notify_always or (args.notify and overall in ("healed", "escalated"))
    if should_notify:
        report["telegramSent"] = send_telegram_report(report)

    persist_report(report)

    if args.json:
        print(json.dumps(report, ensure_ascii=False))
    else:
        print(f"[{finished_iso}] [{overall.upper()}] ({duration_ms} ms) {summary_text}")
        for f in findings:
            icon = "FIXED" if f["status"] == "healed" else "ISSUE"
            print(f"  - [{icon}] {f['category']}/{f['target']}: {f['symptom']} -> {f['fix']}")
        if ai_diag and ai_diag.get("analysis"):
            print(f"  [AI:{ai_diag.get('engine')}] {ai_diag['analysis']}")

    return 0 if overall != "escalated" else 1


if __name__ == "__main__":
    sys.exit(main())
