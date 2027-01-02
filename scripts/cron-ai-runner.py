#!/usr/bin/env python3
"""Unified Cron AI runner supporting 'ai' and 'script_ai' modes with deep SRE investigation."""

import argparse
import base64
import html
import json
import os
import re
import subprocess
import sys
import time
import urllib.request
from datetime import datetime

AGY_BIN = os.environ.get("AGY_BIN", "/home/dev/.local/bin/agy")
CLAUDE_BIN = os.environ.get("CLAUDE_BIN", "/home/dev/.local/bin/claude")
ROUTER_URL = os.environ.get("AI_ROUTER_URL", "http://172.17.0.1:8090/api/ai-router/route")
GEMINI_ENV_FILE = "/home/dev/.gemini/.env"
AUTO_MODEL = "auto"
AUTO_MAX_ATTEMPTS = 8
# Go/Bun runtime crash before the CLI even starts = RAM bit flip in the page-cached binary on this host
CRASH_RE = re.compile(
    r"unexpected fault address|fatal error: (fault|unexpected signal)|SIGSEGV|SIGBUS|SIGILL|segmentation (fault|violation)|"
    r"oh no: Bun has crashed|panic\(main thread\)|Segmentation fault at address|bun\.report/\d+\.\d+|={20,}\r?\nBun v\d+\.\d+",
    re.I,
)
PROFILES_DIR = "/home/dev/.agy-profiles"
MAIN_TOKEN_REL = ".gemini/antigravity-cli/antigravity-oauth-token"
CLAUDE_CREDS_FILE = "/home/dev/.claude/.credentials.json"


def evict_page_cache(path: str) -> None:
    """Drop a file from page cache so the next exec re-reads the intact copy from disk."""
    try:
        real = os.path.realpath(path)
        fd = os.open(real, os.O_RDONLY)
        try:
            os.posix_fadvise(fd, 0, 0, os.POSIX_FADV_DONTNEED)
        finally:
            os.close(fd)
    except OSError as exc:
        print(f"[AUTO] page-cache evict failed: {exc}", file=sys.stderr)
_AUDIT: dict = {}
AUDIT_INGEST_URLS = [u for u in (os.environ.get("AUDIT_INGEST_URL"), "http://172.17.0.1:8090/api/audit/ingest", "http://127.0.0.1:8090/api/audit/ingest") if u]
NOTIFY_SCRIPT = "/home/dev/projects/notify-telegram.py"
DEFAULT_MODEL = "gemini-4-hydrogen-low"  # Gemini 3.8 Flash ถูกถอดจาก agy เมื่อ 2026-12-01
DEFAULT_TIMEOUT = 180
ALLOWED_TG_TAGS = ("b", "i", "code", "pre", "u", "s")


def decode_b64(val: str | None) -> str:
    if not val:
        return ""
    return base64.b64decode(val.encode("ascii")).decode("utf-8")


def run_shell(cmd: str, timeout: int = 90) -> tuple[int, str]:
    res = subprocess.run(
        ["bash", "-lc", cmd],
        capture_output=True,
        text=True,
        timeout=timeout,
    )
    out = "\n".join(p for p in (res.stdout.strip(), res.stderr.strip()) if p).strip()
    return res.returncode, out


RECORD_USAGE_JS = "/home/dev/projects/lab-dashboard/scripts/record-agy-usage.js"


def record_agy_usage(started_ms: int, model: str, home: str | None) -> None:
    """บันทึก token ของรอบ agy นี้ลง usage-ledger (ให้ cost model เห็นการใช้ของ cron) — ล้มก็ไม่กระทบงานหลัก"""
    try:
        args = ["node", RECORD_USAGE_JS, "--since", str(started_ms), "--model", model,
                "--source", "cron", "--task", AI_TASK or "cron.default"]
        if home:
            args += ["--home", home]
        subprocess.run(args, timeout=15, capture_output=True)
    except Exception:
        pass


def run_agy(prompt: str, model: str, timeout: int = DEFAULT_TIMEOUT, home: str | None = None) -> str:
    started_ms = int(time.time() * 1000)
    try:
        return _run_agy(prompt, model, timeout=timeout, home=home)
    finally:
        record_agy_usage(started_ms, model, home)


def _run_agy(prompt: str, model: str, timeout: int = DEFAULT_TIMEOUT, home: str | None = None) -> str:
    cmd = [
        AGY_BIN,
        "-p",
        prompt,
        "--model",
        model,
        "--disable-slash-commands",
        "--dangerously-skip-permissions",
        "--print-timeout",
        f"{timeout}s",
    ]
    env = {**os.environ, "HOME": home} if home else None
    res = subprocess.run(
        cmd,
        cwd="/home/dev/projects",
        capture_output=True,
        text=True,
        timeout=timeout + 20,
        env=env,
    )
    if res.returncode != 0:
        err = res.stderr.strip() or res.stdout.strip() or f"agy exited with {res.returncode}"
        raise RuntimeError(err)
    return res.stdout.strip()


CLAUDE_EFFORTS = ("low", "medium", "high", "xhigh", "max")


def parse_claude_model(model: str) -> tuple[str, str | None]:
    """claude-code-opus-high -> ("opus", "high"); claude-code-opus -> ("opus", None) (ค่าเริ่มต้นของ CLI)."""
    name = (model or "").replace("claude-code-", "").strip() or "sonnet"
    for eff in CLAUDE_EFFORTS:
        suffix = "-" + eff
        if name.endswith(suffix) and len(name) > len(suffix):
            return name[: -len(suffix)], eff
    return name, None


def run_claude(prompt: str, model: str, timeout: int = DEFAULT_TIMEOUT) -> str:
    """Claude Code CLI (Claude Pro subscription); model = claude-code-<opus|sonnet|haiku>."""
    cli_model, effort = parse_claude_model(model)
    cmd = [CLAUDE_BIN, "-p", prompt, "--model", cli_model, "--output-format", "text", "--dangerously-skip-permissions"]
    if effort:
        cmd += ["--effort", effort]
    res = subprocess.run(
        cmd,
        cwd="/home/dev/projects",
        capture_output=True,
        text=True,
        timeout=timeout + 20,
    )
    if res.returncode != 0 or not res.stdout.strip():
        err = res.stderr.strip() or res.stdout.strip() or f"claude exited with {res.returncode}"
        raise RuntimeError(err)
    return res.stdout.strip()


def read_env_value(key: str) -> str:
    val = os.environ.get(key, "")
    if val:
        return val
    try:
        with open(GEMINI_ENV_FILE, "r", encoding="utf-8") as f:
            for line in f:
                m = re.match(rf"^\s*{key}\s*=\s*(.*?)\s*$", line)
                if m:
                    return m.group(1).strip("'\"")
    except OSError:
        pass
    return ""


def run_deepseek(prompt: str, model: str, timeout: int = DEFAULT_TIMEOUT) -> str:
    """DeepSeek API (pay-per-use, last resort). No tools: answers from the given prompt only."""
    key = read_env_value("DEEPSEEK_API_KEY")
    if not key:
        raise RuntimeError("DEEPSEEK_API_KEY not set")
    body = json.dumps({
        "model": model,
        "messages": [
            {"role": "system", "content": "You are a homelab SRE assistant. Tools are unavailable; answer only from the provided data."},
            {"role": "user", "content": prompt},
        ],
        "stream": False,
    }).encode("utf-8")
    req = urllib.request.Request(
        "https://api.deepseek.com/chat/completions",
        data=body,
        headers={"Content-Type": "application/json", "Authorization": f"Bearer {key}"},
    )
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        data = json.loads(resp.read().decode("utf-8"))
    text = (data.get("choices") or [{}])[0].get("message", {}).get("content", "")
    if not text.strip():
        raise RuntimeError("DeepSeek returned empty answer")
    return text.strip()


def agy_pool(model: str) -> str:
    m = (model or "").lower()
    if "argon" in m:
        return "argon"
    if m.startswith(("claude", "gpt")):
        return "claude"
    return "gemini"


def _has_paid_claude_sub() -> bool:
    try:
        with open(CLAUDE_CREDS_FILE, "r", encoding="utf-8") as f:
            data = json.load(f)
        oauth = data.get("claudeAiOauth") or data
        if not oauth.get("accessToken"):
            return False
        sub = str(oauth.get("subscriptionType") or "").strip().lower()
        return sub.startswith(("pro", "max", "team", "enterprise"))
    except Exception:
        return False


def build_local_fallback_candidates(min_level: int = 1) -> list[dict]:
    """Local failover list if the dashboard AI Router API is unreachable.
    Uses Gemini 4 Neon as primary quality fallback (per user preference, replacing Hydrogen).
    """
    cands = []
    homes = []
    if os.path.exists(os.path.join("/home/dev", MAIN_TOKEN_REL)):
        homes.append(("g1", "Google#1", None))
    if os.path.isdir(PROFILES_DIR):
        for idx, name in enumerate(sorted(d for d in os.listdir(PROFILES_DIR) if not d.startswith(".")), start=2):
            p = os.path.join(PROFILES_DIR, name)
            if os.path.exists(os.path.join(p, MAIN_TOKEN_REL)):
                homes.append((f"g{idx}", f"Google#{idx}", p))
    if min_level >= 2:
        for acc_id, acc_label, home in homes:
            cands.append({"model": "gemini-4-neon-high", "engine": "agy", "account": acc_id, "home": home, "label": "Gemini 4 Neon (High)", "accountLabel": acc_label})
            cands.append({"model": "gemini-4-hydrogen-medium", "engine": "agy", "account": acc_id, "home": home, "label": "Gemini 4 Hydrogen (Medium)", "accountLabel": acc_label})
    else:
        for acc_id, acc_label, home in homes:
            cands.append({"model": DEFAULT_MODEL, "engine": "agy", "account": acc_id, "home": home, "label": DEFAULT_MODEL, "accountLabel": acc_label})
            cands.append({"model": "gemini-4-neon-medium", "engine": "agy", "account": acc_id, "home": home, "label": "Gemini 4 Neon (Medium)", "accountLabel": acc_label})
    if os.path.exists(CLAUDE_BIN) and _has_paid_claude_sub():
        cands.append({"model": "claude-code-sonnet", "engine": "claude-code", "account": "claude-pro", "label": "Claude Code · Sonnet", "accountLabel": "Claude Pro"})
    if read_env_value("DEEPSEEK_API_KEY"):
        ds_model = "deepseek-v4-pro" if min_level >= 2 else "deepseek-flash"
        ds_label = "DeepSeek V4 Pro" if min_level >= 2 else "DeepSeek V4.1 Flash"
        cands.append({"model": ds_model, "engine": "deepseek", "account": "deepseek", "label": ds_label, "accountLabel": "DeepSeek"})
    return cands or [{"model": "gemini-4-neon-medium", "engine": "agy", "account": "g1", "home": None, "label": "Gemini 4 Neon (Medium)", "accountLabel": "Google#1"}]


AI_TASK: str | None = None   # cron job "aiTask" (เช่น cron.health) → ขอผู้สมัครตามประเภทงาน ไม่ต้องเรียกตัวคัดงาน


def route_task(task: str, min_level: int = 1) -> tuple[list[dict], str]:
    """Task-profile routing (no classifier call). Hard alerts (min_level >= 2) raise the tier to high."""
    body = {"task": task, "engines": ["agy", "claude-code", "deepseek"], "allowPaid": True}
    if min_level >= 2:
        body["tier"] = "high"
    req = urllib.request.Request(ROUTER_URL.replace("/route", "/task-candidates"), data=json.dumps(body).encode("utf-8"), headers={"Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=30) as resp:
        data = json.loads(resp.read().decode("utf-8"))
    cands = data.get("candidates") or []
    if not cands:
        raise RuntimeError("no task candidates")
    return cands, f"router task {data.get('task')} ({data.get('type')}:{data.get('tier')})"


def route_auto(route_prompt: str, min_level: int = 1) -> tuple[list[dict], str]:
    """Ask the dashboard's AI Router for ordered candidates. Falls back locally if unavailable."""
    if AI_TASK:
        try:
            return route_task(AI_TASK, min_level)
        except Exception as exc:
            print(f"[AUTO] task routing failed ({exc}); using classifier route", file=sys.stderr)
    try:
        body = json.dumps({"prompt": route_prompt, "source": "cron", "minLevel": min_level}).encode("utf-8")
        req = urllib.request.Request(ROUTER_URL, data=body, headers={"Content-Type": "application/json"})
        with urllib.request.urlopen(req, timeout=90) as resp:
            data = json.loads(resp.read().decode("utf-8"))
        cands = data.get("candidates") or []
        if not cands:
            return build_local_fallback_candidates(min_level), "router: no candidates (local fallback)"
        cls = data.get("classification") or {}
        return cands, f"router: {data.get('routeKey')} ({cls.get('source', '?')}) {cls.get('reason', '')}"
    except Exception as exc:
        return build_local_fallback_candidates(min_level), f"router unavailable ({exc})"


def _run_candidate(prompt: str, c: dict, timeout: int) -> str:
    engine, cmodel = c.get("engine"), c.get("model")
    if engine == "claude-code":
        return run_claude(prompt, cmodel, timeout=timeout)
    if engine == "deepseek":
        return run_deepseek(prompt, cmodel, timeout=timeout)
    return run_agy(prompt, cmodel, timeout=timeout, home=c.get("home"))


def _run_auto_queue(prompt: str, cands: list[dict], timeout: int) -> tuple[str, str]:
    errors = []
    dead = set()      # engine@account(:pool) groups that already failed
    healed = False
    attempts = 0
    queue = list(cands)
    while queue and attempts < AUTO_MAX_ATTEMPTS:
        c = queue.pop(0)
        engine, cmodel = c.get("engine"), c.get("model")
        acc = c.get("account", "")
        crash_group = f"{engine}@{acc}"
        pool_group = f"{engine}@{acc}:{agy_pool(cmodel)}" if engine == "agy" else crash_group
        if crash_group in dead or pool_group in dead:
            continue
        attempts += 1
        label = f"{c.get('label', cmodel)} · {c.get('accountLabel', '')}".strip(" ·")
        try:
            return _run_candidate(prompt, c, timeout=timeout), label
        except Exception as exc:
            msg = str(exc)
            print(f"[AUTO] {label} failed: {msg[:200]}", file=sys.stderr)
            errors.append(f"{label}: {msg[:120]}")
            if engine in ("agy", "claude-code") and CRASH_RE.search(msg):
                if not healed:
                    healed = True
                    bin_path = CLAUDE_BIN if engine == "claude-code" else AGY_BIN
                    evict_page_cache(bin_path)
                    print(f"[AUTO] {engine} crashed at startup; evicted page cache ({bin_path}), retrying {label}", file=sys.stderr)
                    queue.insert(0, c)
                    continue
                dead.add(crash_group)
            else:
                dead.add(pool_group)
    raise RuntimeError("all auto candidates failed: " + " | ".join(errors))


def run_model(prompt: str, model: str, timeout: int, route_prompt: str = "", min_level: int = 1) -> tuple[str, str]:
    _AUDIT["aiInvoked"] = True
    _AUDIT["model"] = model
    """Run a prompt on a fixed model (with crash-heal + auto failover), or on 'auto' via the AI Router."""
    if model != AUTO_MODEL:
        try:
            if model.startswith("claude-code-"):
                try:
                    return run_claude(prompt, model, timeout=timeout), model
                except Exception as exc:
                    if CRASH_RE.search(str(exc)):
                        evict_page_cache(CLAUDE_BIN)
                        print(f"[FIXED] claude-code crashed at startup; evicted page cache, retrying {model}", file=sys.stderr)
                        return run_claude(prompt, model, timeout=timeout), model
                    raise
            if model.startswith("deepseek-"):
                return run_deepseek(prompt, model, timeout=timeout), model
            try:
                return run_agy(prompt, model, timeout=timeout), model
            except Exception as exc:
                if CRASH_RE.search(str(exc)):
                    evict_page_cache(AGY_BIN)
                    print(f"[FIXED] agy crashed at startup; evicted page cache, retrying {model}", file=sys.stderr)
                    return run_agy(prompt, model, timeout=timeout), model
                raise
        except Exception as fixed_exc:
            print(f"[FIXED-MODEL FALLBACK] {model} failed ({str(fixed_exc)[:160]}); switching to AI Router auto failover", file=sys.stderr)
            cands, why = route_auto(route_prompt or prompt, min_level)
            cands = [c for c in cands if c.get("model") != model or c.get("account") != "g1"] or cands
            print(f"[AUTO-FALLBACK] {why} -> " + ", ".join(f"{c.get('model')}@{c.get('account', 'g1')}" for c in cands[:5]))
            return _run_auto_queue(prompt, cands, timeout)

    cands, why = route_auto(route_prompt or prompt, min_level)
    print(f"[AUTO] {why} -> " + ", ".join(f"{c.get('model')}@{c.get('account', 'g1')}" for c in cands[:5]))
    return _run_auto_queue(prompt, cands, timeout)


def format_for_telegram(text: str) -> str:
    """Convert common markdown/HTML to Telegram-safe HTML while escaping stray brackets."""
    escaped = html.escape(text, quote=False)
    for tag in ALLOWED_TG_TAGS:
        escaped = re.sub(rf"&lt;{tag}&gt;(.*?)&lt;/{tag}&gt;", rf"<{tag}>\1</{tag}>", escaped, flags=re.DOTALL)
    # Fenced code blocks ```lang\n...\n``` -> <pre>...</pre>
    escaped = re.sub(r"```[a-zA-Z0-9_-]*\n(.*?)```", r"<pre>\1</pre>", escaped, flags=re.DOTALL)
    # Markdown headings ### Title -> <b>Title</b>
    escaped = re.sub(r"^#{1,4}\s+(.+)$", r"<b>\1</b>", escaped, flags=re.MULTILINE)
    # Bold **text** and inline `code`
    escaped = re.sub(r"\*\*(.+?)\*\*", r"<b>\1</b>", escaped)
    escaped = re.sub(r"`([^`\n]+)`", r"<code>\1</code>", escaped)
    return escaped.strip()


def send_telegram(message: str) -> bool:
    _AUDIT["telegramSent"] = True
    formatted = format_for_telegram(message)
    chunks = [formatted[i : i + 3800] for i in range(0, len(formatted), 3800)] or [formatted]
    all_ok = True
    for chunk in chunks:
        res = subprocess.run([sys.executable, NOTIFY_SCRIPT, chunk], capture_output=True, text=True)
        if res.returncode != 0:
            # Fallback to plain escaped text if HTML tag nesting failed
            plain = html.escape(message[:3800], quote=False)
            fb = subprocess.run([sys.executable, NOTIFY_SCRIPT, plain], capture_output=True, text=True)
            if fb.returncode != 0:
                print(f"[ERROR] Telegram send failed: {res.stderr} | {fb.stderr}", file=sys.stderr)
                all_ok = False
    return all_ok


def build_filter_prompt(user_prompt: str, cmd: str, exit_code: int, output: str, investigate: bool) -> str:
    trimmed = output[-8000:] if len(output) > 8000 else output
    is_alert = any(tag in output for tag in ("[ALERT]", "[ALERT-ESCALATED]", "[ALERT-ONGOING]"))
    is_recovered = "[RECOVERED]" in output

    instruction = user_prompt.strip() or (
        "วิเคราะห์ผลลัพธ์ด้านล่างว่ามีความผิดปกติที่ต้องแจ้งเตือนเจ้าของเครื่องหรือไม่"
    )

    if is_recovered:
        return (
            "คุณคือวิศวกรดูแลระบบ (SRE) ประจำ Homelab Server\n"
            f"เวลาปัจจุบัน: {datetime.now().strftime('%Y-%m-%d %H:%M:%S')}\n\n"
            f"--- รายงานจากระบบตรวจสุขภาพ ---\n{trimmed}\n--- จบรายงาน ---\n\n"
            "งานของคุณ: สถานการณ์ก่อนหน้านี้กลับสู่ปกติแล้ว ([RECOVERED]) ไม่ต้องรันคำสั่งเพิ่ม "
            "ให้สรุปข้อความแจ้งเตือนภาษาไทยที่สั้นกระชับ สวยงาม ไม่เกิน 4-5 บรรทัด เช่น:\n"
            "✅ <b>ระบบกลับสู่ปกติแล้ว</b>\n"
            "• อาการที่หาย: [ระบุสั้นๆ]\n"
            "• สาเหตุ & พีคสุด: [เช่น CPU พีค xx% / แก้ไขแล้ว]\n"
            "• สถานะปัจจุบัน: CPU xx% | RAM xx% | ปกติเรียบร้อยครับ\n"
            "เพื่อส่งเข้า Telegram ทันที (ห้ามตอบ SKIP และห้ามเขียนยาว)"
        )

    if is_alert or investigate or exit_code != 0:
        return (
            "คุณคือ AI Senior Linux SRE ประจำ Homelab Server ที่มีสิทธิ์ใช้เครื่องมืออ่านไฟล์และรันคำสั่งวินิจฉัยแบบ Read-Only บนเครื่องจริง\n\n"
            f"คำสั่งมอนิเตอร์ที่รัน: {cmd}\n"
            f"Exit Code: {exit_code}\n"
            f"เวลาปัจจุบัน: {datetime.now().strftime('%Y-%m-%d %H:%M:%S')}\n\n"
            f"--- ข้อมูลเบื้องต้นจากสคริปต์ตรวจสุขภาพ ---\n{trimmed or '(ไม่มี output)'}\n--- จบข้อมูลเบื้องต้น ---\n\n"
            f"คำสั่งเพิ่มเติมจากเจ้าของเครื่อง:\n{instruction}\n\n"
            "แนวทางการสืบสวนเชิงลึก (สำคัญมาก):\n"
            "1. หากสืบสวนแล้วพบความผิดปกติจริง (ระดับเฝ้าระวัง/วิกฤต, service ล่ม, crash loop, CPU/RAM/Disk สูงจริง หรือ Exit Code != 0) "
            "<b>ต้องแจ้งเตือนเสมอ ห้ามตอบ SKIP</b>\n"
            "   <b>ข้อยกเว้น (กันสแปม False Positive):</b> หากสืบสวนด้วยคำสั่งจริงแล้วพบหลักฐานชัดเจน 100% ว่าเป็น <b>False Positive / พฤติกรรมปกติที่ตั้งใจไว้</b> "
            "(เช่น เซอร์วิส Auto-Sleep ที่หยุดเองอย่างสะอาด, หรือ cron ชั่วคราวที่จบไปแล้วและโหลด/CPU/RAM ตอนนี้กลับมาปกติไม่มี error) "
            "ให้ตอบบรรทัดเดียวขึ้นต้นด้วย <code>SKIP_FALSE_POSITIVE: &lt;เหตุผลสั้นๆ&gt;</code> เพื่อไม่ส่งข้อความซ้ำซากรบกวนเข้า Telegram\n"
            "2. ให้ใช้เครื่องมือรันคำสั่ง Read-Only เจาะลึกหา <b>ต้นตอที่แท้จริง (Root Cause)</b> ก่อนตอบ เช่น:\n"
            "   - เช็กโปรเซส/cmd เต็ม: <code>ps -eo pid,ppid,pcpu,pmem,stat,etime,args --sort=-%cpu | head -n 20</code>\n"
            "   - เช็ก PM2: <code>/usr/local/bin/pm2 jlist</code> และดู log ล่าสุดใน <code>/home/dev/.pm2/logs/</code> หรือ <code>/home/dev/projects/OnePercentBotTrade/logs/</code>\n"
            "   - เช็ก Docker: <code>docker ps -a</code> และ <code>docker logs --tail 30 &lt;container&gt;</code>\n"
            "   - เช็ก Cron / AI CLI ล่าสุด (โดยเฉพาะถ้า Load สูงแต่ CPU ปัจจุบันลดลงแล้ว): "
            "<code>ls -lt /home/dev/.gemini/antigravity-cli/log/ | head -n 8</code> และ <code>/home/dev/projects/lab-dashboard/cron-logs/</code>\n"
            "   - เช็ก Memory/IO/Network หากสงสัยคอขวด: <code>vmstat 1 2</code>, <code>free -h</code>, <code>ss -s</code>\n"
            "3. กฎความแม่นยำเฉพาะ Homelab นี้ (ห้ามตีความผิดเด็ดขาด):\n"
            "   - ข้อความ <code>not logged into Antigravity</code> ในช่วงต้นไฟล์ log ของ <code>agy</code> เป็นข้อความปกติใน 0.1 วินาทีแรกก่อนโหลด OAuth token สำเร็จ "
            "<b>ห้ามแจ้งว่า login หลุด และห้ามแนะนำให้รัน agy login</b> เว้นแต่คำสั่ง <code>agy</code> ล้มเหลวจริงด้วย auth error ตอนจบงาน\n"
            "   - ห้ามรัน <code>grep -rn</code> กวาดทั้งโฟลเดอร์ใหญ่ (เช่นทั้ง <code>/home/dev</code> หรือ <code>.agy-profiles</code>) โดยไม่ระบุไฟล์เจาะจง เพราะจะสร้าง Disk I/O Wait พุ่งสูงเสียเอง\n"
            "4. กฎความปลอดภัย: รันเฉพาะคำสั่งตรวจสอบแบบ Read-Only เท่านั้น <b>ห้าม</b> kill โปรเซส, <b>ห้าม</b> restart service, และ <b>ห้าม</b> ลบ/แก้ไฟล์ใดๆ\n"
            "5. กฎการสรุปข้อความส่งเข้า Telegram (สำคัญที่สุด - นายท่านสั่งให้สรุปสั้นกระชับ จัดรูปแบบสวยงาม ไม่เกิน 4-5 บรรทัด ห้ามเขียนยาวยืดเป็นรายงานเด็ดขาด):\n"
            "   ให้ใช้ Format นี้เท่านั้น:\n"
            "   🚨 <b>ปัญหา:</b> [ระบุปัญหา & ระดับความรุนแรง เช่น ต่ำ/เฝ้าระวัง/วิกฤต]\n"
            "   🔍 <b>ต้นตอ:</b> [ระบุโปรเซสหรือสาเหตุสั้นๆ]\n"
            "   📊 <b>สถานะ:</b> CPU xx% | RAM xx% | Load x.x\n"
            "   💡 <b>วิธีแก้:</b> [คำสั่งหรือคำแนะนำ 1 บรรทัด]\n"
        )

    return (
        "คุณคือผู้ช่วยดูแล Homelab Server ที่ช่วยวิเคราะห์และสรุปผลลัพธ์จาก Cron Job ก่อนส่งเข้า Telegram\n\n"
        f"คำสั่งที่รัน: {cmd}\n"
        f"Exit Code: {exit_code}\n"
        f"เวลาปัจจุบัน: {datetime.now().strftime('%Y-%m-%d %H:%M:%S')}\n\n"
        f"--- ผลลัพธ์จากสคริปต์ ---\n{trimmed or '(ไม่มี output)'}\n--- จบผลลัพธ์ ---\n\n"
        f"คำสั่งจากผู้ใช้:\n{instruction}\n\n"
        "กติกาการตอบ:\n"
        "1. หากไม่มีความผิดปกติและไม่มีประเด็นต้องแจ้ง ให้ตอบกลับมาแค่คำว่า SKIP คำเดียวเท่านั้น\n"
        "2. หากมีประเด็นสำคัญ ให้สรุปเป็นภาษาไทยที่กระชับ ชัดเจน พร้อมหลักฐานและคำแนะนำ ส่งเข้า Telegram ได้ทันที"
    )


def _main() -> int:
    parser = argparse.ArgumentParser(description="AI-powered Cron Runner")
    parser.add_argument("--job-file", default="", help="Path to JSON job config file")
    parser.add_argument("--mode", choices=["ai", "script_ai"], default="script_ai")
    parser.add_argument("--model", default=DEFAULT_MODEL)
    parser.add_argument("--cmd", default="")
    parser.add_argument("--cmd-b64", default="")
    parser.add_argument("--prompt", default="")
    parser.add_argument("--prompt-b64", default="")
    parser.add_argument("--timeout", type=int, default=DEFAULT_TIMEOUT)
    parser.add_argument("--investigate", action="store_true", help="Enable deep SRE tool investigation")
    parser.add_argument("--no-telegram", action="store_true")
    parser.add_argument("--skip-ok", action="store_true", help="Skip AI call if script exits 0 and output starts with [OK] or [COOLDOWN]")
    args = parser.parse_args()

    mode = args.mode
    model = args.model
    cmd = decode_b64(args.cmd_b64) or args.cmd
    prompt = decode_b64(args.prompt_b64) or args.prompt
    timeout = args.timeout
    investigate = args.investigate
    no_telegram = args.no_telegram
    skip_ok = args.skip_ok

    if args.job_file:
        with open(args.job_file, "r", encoding="utf-8") as f:
            cfg = json.load(f)
        mode = cfg.get("mode", mode)
        model = cfg.get("aiModel") or model
        if cfg.get("aiTask"):
            global AI_TASK
            AI_TASK = str(cfg.get("aiTask"))[:60]
        cmd = cfg.get("rawCommand") or cmd
        prompt = cfg.get("aiPrompt") or prompt
        if cfg.get("timeoutSec"):
            timeout = int(cfg["timeoutSec"])
        if cfg.get("investigate"):
            investigate = True
        if cfg.get("notifyTelegram") is False:
            no_telegram = True
        if cfg.get("skipOk"):
            skip_ok = True

    now_str = datetime.now().strftime("%Y-%m-%d %H:%M:%S")

    if mode == "ai":
        if not prompt.strip():
            print(f"[ERROR] {now_str} Missing AI prompt", file=sys.stderr)
            return 1
        try:
            reply, used = run_model(prompt.strip(), model, timeout)
        except Exception as exc:
            print(f"[ERROR] {now_str} AI execution failed: {exc}", file=sys.stderr)
            return 1

        print(f"[AI] {now_str} ({used}):\n{reply}")
        if reply.strip().upper().startswith("SKIP") and len(reply.strip()) <= 12:
            print(f"[AI] {now_str} Skipped Telegram notification")
            return 0
        if not no_telegram and reply.strip():
            send_telegram(reply)
        return 0

    # script_ai mode
    if not cmd.strip():
        print(f"[ERROR] {now_str} Missing command for script_ai mode", file=sys.stderr)
        return 1

    try:
        exit_code, output = run_shell(cmd.strip())
    except subprocess.TimeoutExpired:
        exit_code, output = 124, "Command timed out after 90s"

    is_single_line = "\n" not in output
    if skip_ok and exit_code == 0 and is_single_line and (output.startswith("[OK]") or output.startswith("[COOLDOWN]")):
        print(f"[SKIP-AI] {now_str} {output}")
        return 0

    hard_alert = exit_code != 0 or any(
        tag in output for tag in ("[ALERT]", "[ALERT-ESCALATED]", "[ALERT-ONGOING]", "[RECOVERED]")
    )
    ai_timeout = max(timeout, 210) if (hard_alert or investigate) else timeout

    filter_prompt = build_filter_prompt(prompt, cmd.strip(), exit_code, output, investigate)
    try:
        # Routing is keyed on the job's own prompt (stable → classifier cache hit every run);
        # a real alert bumps the minimum difficulty so a stronger model investigates.
        reply, used = run_model(filter_prompt, model, ai_timeout, route_prompt=prompt or cmd.strip(), min_level=2 if hard_alert else 1)
    except Exception as exc:
        print(f"[ERROR] {now_str} AI filter failed ({exc}); raw output:\n{output}", file=sys.stderr)
        if not no_telegram and output:
            send_telegram(f"⚠️ <b>Cron Diagnostic Output (AI ขัดข้อง: {exc})</b>\n\n{output[:3300]}")
        return 1

    first_line = reply.strip().splitlines()[0].strip() if reply.strip() else ""
    first_upper = first_line.upper()
    is_recovered_out = "[RECOVERED]" in output
    if first_upper.startswith("SKIP_FALSE_POSITIVE") and exit_code == 0 and not is_recovered_out:
        print(f"[AI-FILTER:FALSE-POSITIVE-SKIP] {now_str} ({used}) {first_line}")
        return 0
    if first_upper in ("SKIP", "NO_ALERT", "OK_SKIP"):
        if hard_alert:
            print(f"[AI-OVERRIDE:NOTIFY] {now_str} AI returned SKIP on hard alert; sending raw report.")
            if not no_telegram and output:
                send_telegram(f"⚠️ <b>ส่งรายงานตรง (AI พยายามข้าม Alert)</b>\n\n{output[:3300]}")
            return 0
        print(f"[AI-FILTER:SKIP] {now_str} Filtered out (no Telegram sent). Raw output:\n{output}")
        return 0

    print(f"[AI-FILTER:NOTIFY] {now_str} ({used}):\n{reply}")
    if not no_telegram and reply.strip():
        send_telegram(reply)
    return 0


class _Tee:
    """Mirror stdout/stderr into a bounded buffer so the audit record has an output tail."""
    def __init__(self, stream, buf):
        self._s, self._b = stream, buf

    def write(self, data):
        self._b.append(data)
        return self._s.write(data)

    def flush(self):
        return self._s.flush()

    def __getattr__(self, name):
        return getattr(self._s, name)


def main() -> int:
    """Run the cron job, then post an audit record (the server filters routine [OK] runs)."""
    import time
    import urllib.request
    buf: list = []
    started = int(time.time() * 1000)
    sys.stdout, sys.stderr = _Tee(sys.stdout, buf), _Tee(sys.stderr, buf)
    code, err = 1, None
    try:
        code = _main()
    except SystemExit as e:
        code = e.code if isinstance(e.code, int) else 1
    except Exception as e:  # noqa: BLE001
        err = str(e)
        raise
    finally:
        try:
            if os.environ.get("AUDIT_MANUAL") != "1":  # manual runs are logged by cron-manager itself
                tail = "".join(buf)[-2000:]
                body = {
                    "source": "cron", "name": os.environ.get("CRON_JOB_ID") or " ".join(sys.argv[1:3]), "mode": "ai",
                    "model": _AUDIT.get("model"), "aiInvoked": bool(_AUDIT.get("aiInvoked")),
                    "telegramSent": bool(_AUDIT.get("telegramSent")), "exitCode": code, "error": err,
                    "startedAt": started, "outputTail": tail, "command": " ".join(sys.argv[1:])[:500],
                }
                for url in AUDIT_INGEST_URLS:
                    try:
                        req = urllib.request.Request(url, data=json.dumps(body).encode(), headers={"Content-Type": "application/json"}, method="POST")
                        urllib.request.urlopen(req, timeout=3).read()
                        break
                    except Exception:  # noqa: BLE001 — try next candidate
                        continue
        except Exception:  # noqa: BLE001 — audit must never break the cron job
            pass
    return code


if __name__ == "__main__":
    raise SystemExit(main())
