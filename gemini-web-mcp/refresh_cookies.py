#!/home/dev/projects/homelab-server/gemini-web-mcp/.venv/bin/python
"""Auto-refresh Google/Gemini cookies in lab-browser auth profiles safely."""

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

from accounts import (
    STATE_FILE,
    AccountConfig,
    list_accounts,
    read_auth_info,
    resolve_account,
)

LOCK_FILE = Path("/tmp/gemini_web_cookie_refresh_py.lock")
LAB_BROWSER_BIN = "/home/dev/.local/bin/lab-browser"
NOTIFY_SCRIPT = "/home/dev/projects/notify-telegram.py"
REFRESH_SESSION_PREFIX = "gemini-cookie-keepalive"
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


def read_cookie_state(account_id: str | None = None) -> dict[str, Any]:
    try:
        if STATE_FILE.is_file():
            data = json.loads(STATE_FILE.read_text(encoding="utf-8"))
            if isinstance(data, dict):
                if account_id:
                    accounts_map = data.get("accounts")
                    if isinstance(accounts_map, dict) and isinstance(accounts_map.get(account_id), dict):
                        return accounts_map[account_id]
                    # Legacy single-account fallback for acc1
                    if account_id == "acc1" and "last_refresh_at" in data:
                        return data
                    return {}
                return data
    except Exception:
        pass
    return {}


def write_cookie_state(patch: dict[str, Any], account_id: str | None = None) -> dict[str, Any]:
    STATE_FILE.parent.mkdir(parents=True, exist_ok=True)
    state = read_cookie_state()
    if account_id:
        accounts_map = state.get("accounts")
        if not isinstance(accounts_map, dict):
            accounts_map = {}
            state["accounts"] = accounts_map
        acc_entry = accounts_map.get(account_id)
        if not isinstance(acc_entry, dict):
            acc_entry = {}
            accounts_map[account_id] = acc_entry
        acc_entry.update(patch)
        # Keep top-level summary synced from acc1 (or aggregate health) for legacy readers
        if account_id == "acc1":
            for key, val in patch.items():
                if key != "accounts":
                    state[key] = val
    else:
        state.update(patch)

    tmp = STATE_FILE.with_suffix(".tmp")
    tmp.write_text(json.dumps(state, ensure_ascii=False, indent=2), encoding="utf-8")
    tmp.replace(STATE_FILE)
    try:
        os.chmod(STATE_FILE, 0o600)
    except OSError:
        pass
    return state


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
            idx = stdout.find("{")
            if idx != -1:
                try:
                    parsed = json.loads(stdout[idx:])
                except Exception:
                    parsed = None
    err_msg = (proc.stderr or "").strip() or (parsed.get("error") if isinstance(parsed, dict) else "") or stdout[:240]
    return proc.returncode, parsed, err_msg


def _maybe_notify_login_expired(acc: AccountConfig, reason: str) -> None:
    prev = read_cookie_state(acc.account_id)
    last_alert = float(prev.get("last_login_alert_at") or 0)
    now = time.time()
    if (now - last_alert) < LOGIN_ALERT_COOLDOWN_SEC:
        return
    if not Path(NOTIFY_SCRIPT).is_file():
        return
    auth_flag = "--shared-auth" if acc.auth_profile == "shared" else f"--auth-profile {acc.auth_profile}"
    msg = (
        f"🔐 <b>Gemini Web Cookies หมดอายุ ({acc.label} / {acc.auth_profile})</b>\n"
        f"• สาเหตุ: <code>{reason[:180]}</code>\n"
        f"• วิธีแก้: เปิด <code>https://gemini.google.com</code> ผ่าน Browser Vision / <code>lab-browser {auth_flag}</code> แล้วล็อกอิน Google ใหม่\n"
        "• ระบบ Auto-Load จะโหลดคุกกี้ใหม่เข้า Antigravity Dashboard อัตโนมัติทันที"
    )
    try:
        res = subprocess.run([sys.executable, NOTIFY_SCRIPT, msg], capture_output=True, text=True, timeout=15)
        if res.returncode == 0:
            write_cookie_state({"last_login_alert_at": now}, account_id=acc.account_id)
    except Exception:
        pass


def _refresh_single_account(
    acc: AccountConfig,
    *,
    force: bool = False,
    verify: bool = True,
    reason: str = "manual",
) -> dict[str, Any]:
    now_iso = datetime.now(timezone.utc).astimezone().isoformat(timespec="seconds")
    now_ts = time.time()
    sess_name = f"{REFRESH_SESSION_PREFIX}-{acc.account_id}"

    write_cookie_state(
        {
            "account_id": acc.account_id,
            "auth_profile": acc.auth_profile,
            "last_attempt_ts": now_ts,
            "last_attempt_reason": reason,
        },
        account_id=acc.account_id,
    )

    try:
        rc, open_res, err = _run_lab_browser(
            [
                "session",
                "open",
                GEMINI_APP_URL,
                "--session",
                sess_name,
                "--auth-profile",
                acc.auth_profile,
                "--wait",
                "2500",
            ],
            timeout=50,
        )
        if rc != 0 or not isinstance(open_res, dict) or not open_res.get("ok"):
            msg = err or f"lab-browser open failed (rc={rc})"
            write_cookie_state(
                {
                    "last_refresh_at": now_iso,
                    "last_refresh_ts": now_ts,
                    "last_refresh_ok": False,
                    "last_error": msg,
                },
                account_id=acc.account_id,
            )
            return {
                "ok": False,
                "account": acc.account_id,
                "label": acc.label,
                "auth_profile": acc.auth_profile,
                "error": msg,
                "needs_login": False,
                "refreshed_at": now_iso,
            }

        final_url = str(open_res.get("url") or "")
        paused = bool(open_res.get("paused"))
        low_url = final_url.lower()
        if paused or "accounts.google.com" in low_url or "servicelogin" in low_url:
            msg = f"Redirected to Google login ({final_url[:140]})"
            write_cookie_state(
                {
                    "last_refresh_at": now_iso,
                    "last_refresh_ts": now_ts,
                    "last_refresh_ok": False,
                    "needs_login": True,
                    "last_error": msg,
                },
                account_id=acc.account_id,
            )
            _maybe_notify_login_expired(acc, msg)
            return {
                "ok": False,
                "account": acc.account_id,
                "label": acc.label,
                "auth_profile": acc.auth_profile,
                "needs_login": True,
                "url": final_url,
                "error": msg,
                "refreshed_at": now_iso,
            }

        # Flush cookies explicitly into <auth_profile>.json
        _run_lab_browser(
            ["session", "auth-sync", "--session", sess_name, "--auth-profile", acc.auth_profile],
            timeout=20,
        )
    finally:
        try:
            _run_lab_browser(["session", "close", "--session", sess_name], timeout=15)
        except Exception:
            pass

    from client_manager import GeminiWebManager, _clear_gemini_cookie_cache

    _clear_gemini_cookie_cache()
    auth_info = read_auth_info(acc.auth_file)

    verify_status = None
    if verify:
        async def _probe() -> dict[str, Any]:
            mgr = GeminiWebManager()
            try:
                return await mgr.status(
                    force_reload=True,
                    allow_browser_refresh=False,
                    account=acc.account_id,
                )
            finally:
                await mgr.close()

        try:
            verify_status = asyncio.run(_probe())
        except Exception as exc:
            msg = f"Cookies synced but status verification failed: {exc}"
            needs_login = "UNAUTHENTICATED" in str(exc).upper() or "1016" in str(exc)
            write_cookie_state(
                {
                    "last_refresh_at": now_iso,
                    "last_refresh_ts": now_ts,
                    "last_refresh_ok": False,
                    "needs_login": needs_login,
                    "auth_version": auth_info.get("version"),
                    "auth_mtime": auth_info.get("mtime"),
                    "google_cookie_count": auth_info.get("google_cookie_count"),
                    "last_error": msg,
                },
                account_id=acc.account_id,
            )
            if needs_login:
                _maybe_notify_login_expired(acc, msg)
            return {
                "ok": False,
                "account": acc.account_id,
                "label": acc.label,
                "auth_profile": acc.auth_profile,
                "needs_login": needs_login,
                "auth": auth_info,
                "error": msg,
                "refreshed_at": now_iso,
            }

    patch: dict[str, Any] = {
        "account_id": acc.account_id,
        "auth_profile": acc.auth_profile,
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
    write_cookie_state(patch, account_id=acc.account_id)

    return {
        "ok": True,
        "account": acc.account_id,
        "label": acc.label,
        "auth_profile": acc.auth_profile,
        "needs_login": False,
        "refreshed_at": now_iso,
        "reason": reason,
        "auth": auth_info,
        "status": verify_status,
    }


def refresh_cookies_sync(
    *,
    force: bool = False,
    verify: bool = True,
    reason: str = "manual",
    account: str = "all",
) -> dict[str, Any]:
    """Refresh Google/Gemini cookies for one or all configured lab-browser profiles."""
    now_iso = datetime.now(timezone.utc).astimezone().isoformat(timespec="seconds")
    now_ts = time.time()

    if not Path(LAB_BROWSER_BIN).is_file():
        res = {"ok": False, "error": "lab-browser binary not found", "needs_login": False, "refreshed_at": now_iso}
        write_cookie_state({"last_refresh_at": now_iso, "last_refresh_ts": now_ts, "last_refresh_ok": False, "last_error": res["error"]})
        return res

    free_mb = _read_mem_available_mb()
    if free_mb < MIN_FREE_MEM_MB and not force:
        return {
            "ok": False,
            "skipped": True,
            "error": f"Low available RAM ({free_mb} MB < {MIN_FREE_MEM_MB} MB)",
            "needs_login": False,
            "refreshed_at": now_iso,
        }

    req = (account or "all").strip().lower()
    if req in ("", "all"):
        targets = list_accounts(include_unconfigured=False)
    else:
        targets = [resolve_account(req, include_unconfigured=True)]

    LOCK_FILE.parent.mkdir(parents=True, exist_ok=True)
    with open(LOCK_FILE, "w", encoding="utf-8") as lf:
        acquired = False
        deadline = time.monotonic() + 90.0
        while True:
            try:
                fcntl.flock(lf.fileno(), fcntl.LOCK_EX | fcntl.LOCK_NB)
                acquired = True
                break
            except BlockingIOError:
                if time.monotonic() >= deadline:
                    break
                time.sleep(0.5)
        if not acquired:
            st = read_cookie_state(None if req in ("", "all") else targets[0].account_id)
            return {
                "ok": bool(st.get("last_refresh_ok", False)),
                "deduplicated": True,
                "needs_login": bool(st.get("needs_login", False)),
                "refreshed_at": st.get("last_refresh_at") or now_iso,
                "state": st,
            }

        results: dict[str, dict[str, Any]] = {}
        for acc in targets:
            results[acc.account_id] = _refresh_single_account(
                acc,
                force=force,
                verify=verify,
                reason=reason,
            )

        all_ok = all(r.get("ok") for r in results.values())
        any_ok = any(r.get("ok") for r in results.values())
        any_needs_login = any(r.get("needs_login") for r in results.values())
        errors = [f"{aid}: {r.get('error')}" for aid, r in results.items() if not r.get("ok") and r.get("error")]

        if len(targets) == 1:
            single = next(iter(results.values()))
            return {**single, "accounts": results}

        return {
            "ok": all_ok,
            "partial_ok": any_ok and not all_ok,
            "needs_login": any_needs_login,
            "refreshed_at": now_iso,
            "reason": reason,
            "error": "; ".join(errors) if errors else None,
            "accounts": results,
        }


def main() -> int:
    parser = argparse.ArgumentParser(description="Refresh Gemini Web cookies in lab-browser auth profiles")
    parser.add_argument("-a", "--account", default="all", help="Account selector (all, acc1, acc2, shared, pro2)")
    parser.add_argument("--force", action="store_true", help="Run even if RAM is tight")
    parser.add_argument("--no-verify", action="store_true", help="Skip gemini-web status verification")
    parser.add_argument("--reason", default="cron", help="Refresh trigger reason")
    parser.add_argument("--quiet-ok", action="store_true", help="Suppress verbose JSON on success")
    parser.add_argument("--json", action="store_true", help="Always output JSON")
    args = parser.parse_args()

    res = refresh_cookies_sync(
        force=args.force,
        verify=not args.no_verify,
        reason=args.reason,
        account=args.account,
    )
    if args.json or not args.quiet_ok or not res.get("ok"):
        print(json.dumps(res, ensure_ascii=False, indent=2))
    else:
        accounts = res.get("accounts") or {}
        if accounts:
            summary = ", ".join(
                f"{aid}(v={((r.get('auth') or {}).get('version'))},c={((r.get('auth') or {}).get('google_cookie_count'))})"
                for aid, r in accounts.items()
            )
        else:
            auth = res.get("auth") or {}
            summary = f"v={auth.get('version')},c={auth.get('google_cookie_count')}"
        print(f"[OK] {res.get('refreshed_at')} Gemini Web cookies refreshed [{summary}]")
    return 0 if res.get("ok") else 1


if __name__ == "__main__":
    raise SystemExit(main())
