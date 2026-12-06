"""Shared account registry and auth-file inspection for Gemini Web MCP."""

from __future__ import annotations

import json
import os
from dataclasses import dataclass
from pathlib import Path
from typing import Any

AUTH_DIR = Path(
    os.environ.get("GEMINI_WEB_AUTH_DIR", "/home/dev/.local/share/lab-browser/auth")
)
STATE_FILE = Path(
    os.environ.get("GEMINI_WEB_COOKIE_STATE_FILE", "/home/dev/.gemini/gemini-web-cookie-state.json")
)


@dataclass(frozen=True)
class AccountConfig:
    """Configuration for one Gemini Web lab-browser auth profile."""

    account_id: str
    label: str
    auth_profile: str
    auth_file: Path


def _default_account_specs() -> list[dict[str, str]]:
    env_json = os.environ.get("GEMINI_WEB_ACCOUNTS_JSON", "").strip()
    if env_json:
        try:
            raw = json.loads(env_json)
            if isinstance(raw, list) and raw:
                return [x for x in raw if isinstance(x, dict)]
        except Exception:
            pass

    acc1_file = os.environ.get("GEMINI_WEB_AUTH_FILE", "").strip() or str(AUTH_DIR / "shared.json")
    acc1_profile = os.environ.get("GEMINI_WEB_AUTH_PROFILE", "").strip() or "shared"
    specs: list[dict[str, str]] = [
        {
            "id": "acc1",
            "label": "Web #1",
            "auth_profile": acc1_profile,
            "auth_file": acc1_file,
        },
        {
            "id": "acc2",
            "label": "Web #2",
            "auth_profile": "pro2",
            "auth_file": str(AUTH_DIR / "pro2.json"),
        },
    ]
    return specs


def list_accounts(include_unconfigured: bool = False) -> list[AccountConfig]:
    """Return configured Gemini Web accounts (acc1 always included; acc2+ when file exists)."""
    out: list[AccountConfig] = []
    seen_ids: set[str] = set()
    for idx, spec in enumerate(_default_account_specs()):
        acc_id = str(spec.get("id") or f"acc{idx + 1}").strip().lower()
        if not acc_id or acc_id in seen_ids:
            continue
        profile = str(spec.get("auth_profile") or ("shared" if idx == 0 else acc_id)).strip()
        auth_file = Path(str(spec.get("auth_file") or (AUTH_DIR / f"{profile}.json")))
        label = str(spec.get("label") or f"Web #{idx + 1}").strip()
        if idx > 0 and not include_unconfigured and not auth_file.is_file():
            continue
        seen_ids.add(acc_id)
        out.append(AccountConfig(account_id=acc_id, label=label, auth_profile=profile, auth_file=auth_file))
    return out


def resolve_account(selector: str | None, *, include_unconfigured: bool = False) -> AccountConfig:
    """Resolve an account selector ('acc1', 'acc2', 'shared', 'pro2', '1', '2') to AccountConfig."""
    accounts = list_accounts(include_unconfigured=include_unconfigured)
    if not accounts:
        raise RuntimeError("No Gemini Web accounts configured")

    raw = (selector or "").strip().lower()
    if not raw or raw in ("default", "primary"):
        return accounts[0]

    alias_map: dict[str, AccountConfig] = {}
    for idx, acc in enumerate(accounts, start=1):
        alias_map[acc.account_id.lower()] = acc
        alias_map[acc.auth_profile.lower()] = acc
        alias_map[acc.label.lower()] = acc
        alias_map[str(idx)] = acc
        alias_map[f"web{idx}"] = acc
        alias_map[f"web#{idx}"] = acc
        alias_map[f"gemini-web-{acc.account_id.lower()}"] = acc

    if raw in alias_map:
        return alias_map[raw]

    valid = ", ".join(f"{a.account_id} ({a.auth_profile})" for a in accounts)
    raise ValueError(f"Unknown Gemini Web account '{selector}'. Valid accounts: {valid}")


def read_auth_info(auth_file: Path) -> dict[str, Any]:
    """Inspect a lab-browser auth JSON file without throwing on missing/invalid JSON."""
    if not auth_file.is_file():
        return {"exists": False, "auth_file": str(auth_file)}
    try:
        stat = auth_file.stat()
        raw = json.loads(auth_file.read_text(encoding="utf-8"))
        cookies = raw.get("cookies", []) if isinstance(raw, dict) else []
        google_cookies = [
            c for c in cookies
            if str(c.get("domain", "")) == ".google.com" or str(c.get("domain", "")).endswith(".google.com")
        ]
        names = {str(c.get("name", "")) for c in google_cookies}
        return {
            "exists": True,
            "auth_file": str(auth_file),
            "mtime": stat.st_mtime,
            "size": stat.st_size,
            "version": raw.get("version") if isinstance(raw, dict) else None,
            "updatedAt": raw.get("updatedAt") if isinstance(raw, dict) else None,
            "google_cookie_count": len(google_cookies),
            "has_1psid": "__Secure-1PSID" in names,
            "has_1psidts": "__Secure-1PSIDTS" in names,
        }
    except Exception as exc:
        return {"exists": True, "auth_file": str(auth_file), "error": str(exc)}
