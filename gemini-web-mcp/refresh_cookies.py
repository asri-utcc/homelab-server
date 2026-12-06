#!/home/dev/projects/homelab-server/gemini-web-mcp/.venv/bin/python
"""Auto-refresh Google/Gemini cookies in lab-browser shared-auth safely."""

from __future__ import annotations

import argparse
import asyncio
import fcntl
import json
import os
import subprocess
import sys
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

AUTH_FILE = Path(
    os.environ.get("GEMINI_WEB_AUTH_FILE", "/home/dev/.local/share/lab-browser/auth/shared.json")
)
STATE_FILE = Path(
    os.environ.get("GEMINI_WEB_COOKIE_STATE_FILE", "/home/dev/.gemini/gemini-web-cookie-state.json")
)
LOCK_FILE = Path("/tmp/gemini_web_cookie_refresh.lock")
LAB_BROWSER_BIN = "/home/dev/.local/bin/lab-browser"
NOTIFY_SCRIPT = "/home/dev/projects/notify-telegram.py"
REFRESH_SESSION = "gemini-cookie-keepalive"
GEMINI_APP_URL = "https://gemini.google.com/app"
MIN_FREE_MEM_MB = 1000
LOGIN_ALERT_COOLDOWN_SEC = 12 * 3600


def _read_mem_available_mb() -> int:
    try:
        for line in Path("/proc/meminfo").read_text(encoding="utf-8").splitlines():
            if line.startswith("MemAvailable:"):
                kb = int(line.split()[1])
                return kb // 1024
    except Exception:
        pass
    return 9999


def read_cookie_state() -> dict[str, Any]:
    try:
        if STATE_FILE.is_file():
            data = json.loads(STATE_FILE.read_text(encoding="utf-8"))
            if isinstance(data, dict):
                return data
    except Exception:
        pass
    return {}


def write_cookie_state(patch: dict[str, Any]) -> dict[str, Any]:
    STATE_FILE.parent.mkdir(parents=True, exist_ok=True)
    state = read_cookie_state()
    state.update(patch)
    tmp = STATE_FILE.with_suffix(".tmp")
    tmp.write_text(json.dumps(state, ensure_ascii=False, indent=2), encoding="utf-8")
    tmp.replace(STATE_FILE)
    try:
        os.chmod(STATE_FILE, 0o600)
    except OSError:
        pass
    return state


def _read_auth_info() -> dict[str, Any]:
    if not AUTH_FILE.is_file():
        return {"exists": False}
    try:
        stat = AUTH_FILE.stat()
        raw = json.loads(AUTH_FILE.read_text(encoding="utf-8"))
        cookies = raw.get("cookies", []) if isinstance(raw, dict) else []
        google_cookies = [
            c for c in cookies
            if str(c.get("domain", "")) == ".google.com" or str(c.get("domain", "")).endswith(".google.com")
        ]
        names = {str(c.get("name", "")) for c in google_cookies}
        return {
            "exists": True,
            "mtime": stat.st_mtime,
            "version": raw.get("version"),
            "updatedAt": raw.get("updatedAt"),
            "google_cookie_count": len(google_cookies),
            "has_1psid": "__Secure-1PSID" in names,
            "has_1psidts": "__Secure-1PSIDTS" in names,
        }
    except Exception as exc:
        return {"exists": True, "error": str(exc)}


def _run_lab_browser(args: list[str], timeout: int = 45) -> tuple[int, dict[str, Any] | None, str]:
    proc = subprocess.run(
        [LAB_BROWSER_BIN, *args],
        capture_output=True,
        text=True,
        timeout=timeout,
    )
    stdout = (proc.stdout or "").strip()
    parsed = None
    if stdout:
        try:
            parsed = json.loads(stdout)
        except Exception:
            # Try last JSON object if any warning lines preceded stdout
            idx = stdout.find("{")
            if idx != -1:
                try:
                    parsed = json.loads(stdout[idx:])
                except Exception:
                    parsed = None
    err_msg = (proc.stderr or "").strip() or (parsed.get("error") if isinstance(parsed, dict) else "") or stdout[:240]
    return proc.returncode, parsed, err_msg


def _maybe_notify_login_expired(reason: str) -> None:
    prev = read_cookie_state()
    last_alert = float(prev.get("last_login_alert_at") or 0)
    now = time.time()
    if (now - last_alert) < LOGIN_ALERT_COOLDOWN_SEC:
        return
    if not Path(NOTIFY_SCRIPT).is_file():
        return
    msg = (
        "🔐 <b>Gemini Web Cookies หมดอายุ (ต้องล็อกอินใหม่)</b>\n"
        f"• สาเหตุ: <code>{reason[:180]}</code>\n"
        "• วิธีแก้: เปิด <code>https://gemini.google.com</code> ผ่าน Browser Vision / <code>lab-browser --shared-auth</code> แล้วล็อกอิน Google ใหม่\n"
        "• ระบบ Auto-Load จะโหลดคุกกี้ใหม่เข้า Antigravity Dashboard อัตโนมัติทันที"
    )
    try:
        res = subprocess.run([sys.executable, NOTIFY_SCRIPT, msg], capture_output=True, text=True, timeout=15)
        if res.returncode == 0:
            write_cookie_state({"last_login_alert_at": now})
    except Exception:
        pass


def refresh_cookies_sync(
    *,
    force: bool = False,
    verify: bool = True,
    reason: str = "manual",
) -> dict[str, Any]:
    """Refresh Google/Gemini cookies using a short-lived headless lab-browser session."""
    now_iso = datetime.now(timezone.utc).astimezone().isoformat(timespec="seconds")
    now_ts = time.time()

    if not Path(LAB_BROWSER_BIN).is_file():
        res = {"ok": False, "error": "lab-browser binary not found", "needs_login": False, "refreshed_at": now_iso}
        write_cookie_state({"last_refresh_at": now_iso, "last_refresh_ts": now_ts, "last_refresh_ok": False, "last_error": res["error"]})
        return res

    free_mb = _read_mem_available_mb()
    if free_mb < MIN_FREE_MEM_MB and not force:
        res = {
            "ok": False,
            "skipped": True,
            "error": f"Low available RAM ({free_mb} MB < {MIN_FREE_MEM_MB} MB)",
            "needs_login": False,
            "refreshed_at": now_iso,
        }
        return res

    LOCK_FILE.parent.mkdir(parents=True, exist_ok=True)
    with open(LOCK_FILE, "w", encoding="utf-8") as lf:
        try:
            fcntl.flock(lf.fileno(), fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            # Another refresh is in progress; wait for it to finish and return latest state
            fcntl.flock(lf.fileno(), fcntl.LOCK_EX)
            st = read_cookie_state()
            return {
                "ok": bool(st.get("last_refresh_ok", False)),
                "deduplicated": True,
                "needs_login": bool(st.get("needs_login", False)),
                "refreshed_at": st.get("last_refresh_at") or now_iso,
                "state": st,
            }

        write_cookie_state({"last_attempt_ts": now_ts, "last_attempt_reason": reason})

        try:
            rc, open_res, err = _run_lab_browser(
                [
                    "session",
                    "open",
                    GEMINI_APP_URL,
                    "--session",
                    REFRESH_SESSION,
                    "--shared-auth",
                    "--wait",
                    "2500",
                ],
                timeout=50,
            )
            if rc != 0 or not isinstance(open_res, dict) or not open_res.get("ok"):
                msg = err or f"lab-browser open failed (rc={rc})"
                write_cookie_state({
                    "last_refresh_at": now_iso,
                    "last_refresh_ts": now_ts,
                    "last_refresh_ok": False,
                    "last_error": msg,
                })
                return {"ok": False, "error": msg, "needs_login": False, "refreshed_at": now_iso}

            final_url = str(open_res.get("url") or "")
            paused = bool(open_res.get("paused"))
            low_url = final_url.lower()
            if paused or "accounts.google.com" in low_url or "servicelogin" in low_url:
                msg = f"Redirected to Google login ({final_url[:140]})"
                write_cookie_state({
                    "last_refresh_at": now_iso,
                    "last_refresh_ts": now_ts,
                    "last_refresh_ok": False,
                    "needs_login": True,
                    "last_error": msg,
                })
                _maybe_notify_login_expired(msg)
                return {
                    "ok": False,
                    "needs_login": True,
                    "url": final_url,
                    "error": msg,
                    "refreshed_at": now_iso,
                }

            # Flush cookies explicitly into shared.json
            _run_lab_browser(["session", "auth-sync", "--session", REFRESH_SESSION], timeout=20)
        finally:
            try:
                _run_lab_browser(["session", "close", "--session", REFRESH_SESSION], timeout=15)
            except Exception:
                pass

        # Clear gemini_webapi cache so next status/ask loads fresh shared.json cookies
        from client_manager import GeminiWebManager, _clear_gemini_cookie_cache

        _clear_gemini_cookie_cache()
        auth_info = _read_auth_info()

        verify_status = None
        if verify:
            async def _probe() -> dict[str, Any]:
                mgr = GeminiWebManager()
                try:
                    return await mgr.status(force_reload=True, allow_browser_refresh=False)
                finally:
                    await mgr.close()

            try:
                verify_status = asyncio.run(_probe())
            except Exception as exc:
                msg = f"Cookies synced but status verification failed: {exc}"
                needs_login = "UNAUTHENTICATED" in str(exc).upper() or "1016" in str(exc)
                write_cookie_state({
                    "last_refresh_at": now_iso,
                    "last_refresh_ts": now_ts,
                    "last_refresh_ok": False,
                    "needs_login": needs_login,
                    "auth_version": auth_info.get("version"),
                    "auth_mtime": auth_info.get("mtime"),
                    "google_cookie_count": auth_info.get("google_cookie_count"),
                    "last_error": msg,
                })
                if needs_login:
                    _maybe_notify_login_expired(msg)
                return {
                    "ok": False,
                    "needs_login": needs_login,
                    "auth": auth_info,
                    "error": msg,
                    "refreshed_at": now_iso,
                }

        patch: dict[str, Any] = {
            "last_refresh_at": now_iso,
            "last_refresh_ts": now_ts,
            "last_refresh_ok": True,
            "needs_login": False,
            "last_error": None,
            "last_reason": reason,
            "auth_version": auth_info.get("version"),
            "auth_mtime": auth_info.get("mtime"),
            "google_cookie_count": auth_info.get("google_cookie_count"),
        }
        if verify_status:
            usage = verify_status.get("usage_info") or {}
            patch["tier"] = (usage.get("tier") or {}).get("label")
            patch["account_status"] = (verify_status.get("account_status") or {}).get("name")
        write_cookie_state(patch)

        return {
            "ok": True,
            "needs_login": False,
            "refreshed_at": now_iso,
            "reason": reason,
            "auth": auth_info,
            "status": verify_status,
        }


def main() -> int:
    parser = argparse.ArgumentParser(description="Refresh Gemini Web cookies in lab-browser shared-auth")
    parser.add_argument("--force", action="store_true", help="Run even if RAM is tight")
    parser.add_argument("--no-verify", action="store_true", help="Skip gemini-web status verification")
    parser.add_argument("--reason", default="cron", help="Refresh trigger reason")
    parser.add_argument("--quiet-ok", action="store_true", help="Suppress verbose JSON on success")
    parser.add_argument("--json", action="store_true", help="Always output JSON")
    args = parser.parse_args()

    res = refresh_cookies_sync(force=args.force, verify=not args.no_verify, reason=args.reason)
    if args.json or not args.quiet_ok or not res.get("ok"):
        print(json.dumps(res, ensure_ascii=False, indent=2))
    else:
        auth = res.get("auth") or {}
        print(
            f"[OK] {res.get('refreshed_at')} Gemini Web cookies refreshed "
            f"(version={auth.get('version')}, google_cookies={auth.get('google_cookie_count')})"
        )
    return 0 if res.get("ok") else 1


if __name__ == "__main__":
    raise SystemExit(main())
