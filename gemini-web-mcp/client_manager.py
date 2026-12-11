"""Thread-safe, deadlock-proof multi-account Gemini Web client manager."""

from __future__ import annotations

import asyncio
import json
import os
import re
import sys
import time
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

from curl_cffi.requests import Cookies
from gemini_webapi import ChatSession, GeminiClient
from gemini_webapi.utils.get_access_token import _get_cookie_cache_dir
from loguru import logger

from accounts import AccountConfig, list_accounts, resolve_account

DEFAULT_INIT_TIMEOUT = float(os.environ.get("GEMINI_WEB_INIT_TIMEOUT", "30"))
DEFAULT_REQUEST_TIMEOUT = float(os.environ.get("GEMINI_WEB_REQUEST_TIMEOUT", "110"))
IDLE_CLIENT_RELOAD_SEC = float(os.environ.get("GEMINI_WEB_IDLE_RELOAD_SEC", "900"))
AUTO_REFRESH_COOLDOWN_SEC = float(os.environ.get("GEMINI_WEB_REFRESH_COOLDOWN", "180"))
AUTO_REFRESH_ENABLED = os.environ.get("GEMINI_WEB_AUTO_REFRESH_COOKIES", "1").lower() not in ("0", "false", "no")

# Ensure loguru never writes to stdout (reserved for MCP JSON-RPC transport)
logger.remove()
if os.environ.get("GEMINI_WEB_VERBOSE", "").lower() in ("1", "true", "yes"):
    logger.add(sys.stderr, level="DEBUG")
else:
    logger.add(sys.stderr, level="WARNING")

_INIT_CACHE_LOCK = asyncio.Lock()

# Workaround for gemini-webapi==2.1.1 parsing model_number=3 for gemini-neon (e6fa609c3fa255c0),
# which Google rejects with a canned error; model_number=1 works normally (including thinking).
_MODEL_NUMBER_OVERRIDES: dict[str, int] = {
    "e6fa609c3fa255c0": 1,
    "gemini-neon": 1,
}


def _apply_single_model_override(model_obj: Any) -> None:
    """Apply known model_number overrides to an AvailableModel instance."""
    if model_obj is None:
        return
    model_id = str(getattr(model_obj, "model_id", "") or "").lower()
    model_name = str(getattr(model_obj, "model_name", "") or "").lower()
    override = _MODEL_NUMBER_OVERRIDES.get(model_id)
    if override is None:
        override = _MODEL_NUMBER_OVERRIDES.get(model_name)
    if override is not None and getattr(model_obj, "model_number", None) != override:
        logger.debug(
            f"Overriding model_number for {model_name or model_id}: "
            f"{getattr(model_obj, 'model_number', None)} -> {override}"
        )
        model_obj.model_number = override


def _apply_model_overrides(client: GeminiClient) -> None:
    """Patch discovered AvailableModel entries for known gemini-webapi model_number bugs."""
    for m in client.list_models() or []:
        _apply_single_model_override(m)


_FENCE_BLOCK_RE = re.compile(r"```[^\n`]*\n[\s\S]*?```")
_ELICITATIONS_GROUP_RE = re.compile(r"<ElicitationsGroup\b[^>]*>[\s\S]*?</ElicitationsGroup>", re.IGNORECASE)
_ELICITATIONS_UNCLOSED_RE = re.compile(r"<ElicitationsGroup\b[^>]*>[\s\S]*$", re.IGNORECASE)
_ELICITATION_ITEM_RE = re.compile(r"<Elicitation\b[^>]*?(?:/>|>[\s\S]*?</Elicitation>)", re.IGNORECASE)


def _clean_web_response_text(text: str | None) -> str:
    """Strip Gemini Web internal UI markup (e.g. <ElicitationsGroup>) outside code blocks."""
    raw = text or ""
    if "<elicitation" not in raw.lower():
        return raw

    fences: list[str] = []

    def _stash_fence(match: re.Match[str]) -> str:
        idx = len(fences)
        fences.append(match.group(0))
        return f"\x00FENCE_{idx}\x00"

    cleaned = _FENCE_BLOCK_RE.sub(_stash_fence, raw)
    cleaned = _ELICITATIONS_GROUP_RE.sub("", cleaned)
    cleaned = _ELICITATIONS_UNCLOSED_RE.sub("", cleaned)
    cleaned = _ELICITATION_ITEM_RE.sub("", cleaned)
    cleaned = re.sub(r"\n{3,}", "\n\n", cleaned).strip()

    for idx, block in enumerate(fences):
        cleaned = cleaned.replace(f"\x00FENCE_{idx}\x00", block)
    return cleaned


def _clear_gemini_cookie_cache() -> int:
    """Remove cached gemini_webapi cookie files to prevent stale/login-page cache poisoning."""
    removed = 0
    try:
        cache_dir = _get_cookie_cache_dir()
        if cache_dir.is_dir():
            for p in cache_dir.glob(".cached_cookies_*.json"):
                try:
                    p.unlink()
                    removed += 1
                except OSError:
                    pass
    except Exception:
        pass
    return removed


def _read_auth_fingerprint(auth_file: Path) -> tuple[float | None, int | None, Any]:
    """Return (mtime, size, json_version) so rapid or in-place updates always trigger reload."""
    if not auth_file.is_file():
        return (None, None, None)
    try:
        st = auth_file.stat()
        version = None
        try:
            data = json.loads(auth_file.read_text(encoding="utf-8"))
            if isinstance(data, dict):
                version = data.get("version")
        except Exception:
            pass
        return (st.st_mtime, st.st_size, version)
    except OSError:
        return (None, None, None)


def _load_cookies_from_auth_file(auth_file: Path, auth_profile: str = "shared") -> tuple[Cookies, dict[str, Any]]:
    """Load all .google.com cookies from a lab-browser auth JSON file (or env fallback for shared)."""
    jar = Cookies()
    meta: dict[str, Any] = {
        "auth_file": str(auth_file),
        "auth_profile": auth_profile,
        "source": None,
        "google_cookie_count": 0,
        "has_1psid": False,
        "has_1psidts": False,
        "auth_file_mtime": None,
        "auth_version": None,
        "auth_updated_at": None,
    }

    if auth_file.is_file():
        meta["auth_file_mtime"] = auth_file.stat().st_mtime
        data = json.loads(auth_file.read_text(encoding="utf-8"))
        if isinstance(data, dict):
            meta["auth_version"] = data.get("version")
            meta["auth_updated_at"] = data.get("updatedAt")
        cookies = data.get("cookies", []) if isinstance(data, dict) else []
        for c in cookies:
            domain = str(c.get("domain", ""))
            name = str(c.get("name", ""))
            value = str(c.get("value", ""))
            if not name or not value:
                continue
            if domain == ".google.com" or domain.endswith(".google.com"):
                jar.set(
                    name,
                    value,
                    domain=domain,
                    path=c.get("path", "/") or "/",
                    secure=bool(c.get("secure", True)),
                )
                meta["google_cookie_count"] += 1
                if name == "__Secure-1PSID":
                    meta["has_1psid"] = True
                elif name == "__Secure-1PSIDTS":
                    meta["has_1psidts"] = True
        if meta["has_1psid"]:
            meta["source"] = "shared-auth" if auth_profile == "shared" else f"auth-profile:{auth_profile}"
            return jar, meta

    if auth_profile == "shared":
        env_psid = os.environ.get("GEMINI_1PSID", "").strip()
        env_psidts = os.environ.get("GEMINI_1PSIDTS", "").strip()
        if env_psid:
            jar.set("__Secure-1PSID", env_psid, domain=".google.com", secure=True)
            meta["has_1psid"] = True
            meta["google_cookie_count"] += 1
            if env_psidts:
                jar.set("__Secure-1PSIDTS", env_psidts, domain=".google.com", secure=True)
                meta["has_1psidts"] = True
                meta["google_cookie_count"] += 1
            meta["source"] = "env"
            return jar, meta

    flag = "--shared-auth" if auth_profile == "shared" else f"--auth-profile {auth_profile}"
    raise RuntimeError(
        f"No valid Google session cookies (__Secure-1PSID) found in {auth_file}. "
        f"Please sign in to gemini.google.com using lab-browser with {flag}."
    )


@dataclass
class ManagedChat:
    """Tracks an in-memory multi-turn web chat session."""

    session: ChatSession
    created_at: float = field(default_factory=time.time)
    last_used_at: float = field(default_factory=time.time)
    turns: int = 0


class _AccountSlot:
    """Manages one Gemini Web account's GeminiClient lifecycle, reload, and chats."""

    def __init__(
        self,
        config: AccountConfig,
        init_timeout: float = DEFAULT_INIT_TIMEOUT,
        request_timeout: float = DEFAULT_REQUEST_TIMEOUT,
    ) -> None:
        self.config = config
        self.account_id = config.account_id
        self.label = config.label
        self.auth_profile = config.auth_profile
        self.auth_file = config.auth_file
        self.init_timeout = init_timeout
        self.request_timeout = request_timeout
        self._lock = asyncio.Lock()
        self._client: GeminiClient | None = None
        self._auth_meta: dict[str, Any] = {}
        self._loaded_auth_fp: tuple[float | None, int | None, Any] | None = None
        self._chats: dict[str, ManagedChat] = {}
        self._last_auto_refresh_ts: float = 0.0
        self._last_used_ts: float = 0.0

    async def _safe_close_client(self) -> None:
        if self._client is not None:
            try:
                await asyncio.wait_for(self._client.close(), timeout=5.0)
            except Exception:
                pass
            self._client = None

    async def _maybe_auto_refresh_cookies(self, reason: str, force: bool = False) -> dict[str, Any] | None:
        if not AUTO_REFRESH_ENABLED and not force:
            return None
        from refresh_cookies import read_cookie_state, refresh_cookies_sync

        state = read_cookie_state(self.account_id)
        last_attempt = max(self._last_auto_refresh_ts, float(state.get("last_attempt_ts") or 0))
        if not force and (time.time() - last_attempt) < AUTO_REFRESH_COOLDOWN_SEC:
            return None

        self._last_auto_refresh_ts = time.time()
        logger.warning(f"Attempting automatic Gemini Web cookie refresh for {self.account_id} ({reason})...")
        return await asyncio.to_thread(
            refresh_cookies_sync,
            force=force,
            verify=False,
            reason=reason,
            account=self.account_id,
        )

    async def _init_client_once(self) -> tuple[GeminiClient, dict[str, Any], tuple[float | None, int | None, Any]]:
        await self._safe_close_client()
        auth_fp = _read_auth_fingerprint(self.auth_file)
        jar, meta = _load_cookies_from_auth_file(self.auth_file, self.auth_profile)
        client = GeminiClient()
        client.cookies = jar

        async with _INIT_CACHE_LOCK:
            _clear_gemini_cookie_cache()
            try:
                await asyncio.wait_for(
                    client.init(
                        timeout=self.request_timeout,
                        auto_close=False,
                        auto_refresh=False,
                        watchdog_timeout=45.0,
                        verbose=os.environ.get("GEMINI_WEB_VERBOSE", "").lower() in ("1", "true", "yes"),
                    ),
                    timeout=self.init_timeout,
                )
                if str(meta.get("source") or "").startswith(("shared-auth", "auth-profile:")) and int(client.account_status) != 1000:
                    raise RuntimeError(
                        f"Google session is not authenticated (status={int(client.account_status)} {client.account_status.name})"
                    )
                _apply_model_overrides(client)
            except Exception:
                try:
                    await asyncio.wait_for(client.close(), timeout=3.0)
                except Exception:
                    pass
                _clear_gemini_cookie_cache()
                raise

        return client, meta, auth_fp

    async def _ensure_client(self, force_reload: bool = False, allow_browser_refresh: bool = True) -> GeminiClient:
        auth_fp = _read_auth_fingerprint(self.auth_file)
        idle_expired = (
            self._client is not None
            and IDLE_CLIENT_RELOAD_SEC > 0
            and self._last_used_ts > 0
            and (time.time() - self._last_used_ts) > IDLE_CLIENT_RELOAD_SEC
        )
        needs_reload = (
            force_reload
            or idle_expired
            or self._client is None
            or not getattr(self._client, "_running", False)
            or (auth_fp[0] is not None and self._loaded_auth_fp != auth_fp)
        )
        if not needs_reload and self._client is not None:
            return self._client

        try:
            client, meta, loaded_fp = await self._init_client_once()
        except Exception as exc:
            if allow_browser_refresh:
                ref_res = await self._maybe_auto_refresh_cookies(reason=f"init-error:{type(exc).__name__}")
                if ref_res and ref_res.get("ok"):
                    try:
                        client, meta, loaded_fp = await self._init_client_once()
                        self._client = client
                        self._auth_meta = meta
                        self._loaded_auth_fp = loaded_fp
                        return client
                    except Exception as retry_exc:
                        exc = retry_exc
            flag = "--shared-auth" if self.auth_profile == "shared" else f"--auth-profile {self.auth_profile}"
            raise RuntimeError(
                f"Failed to initialize Gemini Web client [{self.account_id}] ({type(exc).__name__}: {exc}). "
                f"If cookies expired, re-authenticate gemini.google.com in lab-browser ({flag})."
            ) from exc

        self._client = client
        self._auth_meta = meta
        self._loaded_auth_fp = loaded_fp
        self._last_used_ts = time.time()
        return client

    def _resolve_model(self, client: GeminiClient, model_name: str | None) -> Any:
        raw = (model_name or "").strip()
        if not raw or raw.lower() in ("auto", "default", "unspecified"):
            return None
        resolved: Any = None
        try:
            resolved = client.resolve_model(raw)
        except ValueError:
            alias_map = {
                "flash": "hydrogen",
                "fast": "hydrogen",
                "thinking": "neon",
                "pro": "carbon",
                "coding": "carbon",
            }
            low = alias_map.get(raw.lower(), raw.lower())
            for m in client.list_models() or []:
                haystack = f"{m.model_name} {m.display_name} {' '.join(m.aliases)}".lower()
                if low in haystack:
                    resolved = m
                    break
            if resolved is None:
                resolved = raw
        if not isinstance(resolved, str):
            _apply_single_model_override(resolved)
        return resolved

    def _format_models(self, client: GeminiClient) -> list[dict[str, Any]]:
        models = client.list_models() or []
        return [
            {
                "id": m.model_id,
                "name": m.model_name,
                "display_name": m.display_name,
                "aliases": sorted(m.aliases) if m.aliases else [],
            }
            for m in models
        ]

    async def status(self, force_reload: bool = False, allow_browser_refresh: bool = True) -> dict[str, Any]:
        async with self._lock:
            from refresh_cookies import read_cookie_state

            client = await self._ensure_client(
                force_reload=force_reload,
                allow_browser_refresh=allow_browser_refresh,
            )
            return {
                "ok": True,
                "account": self.account_id,
                "account_label": self.label,
                "auth_profile": self.auth_profile,
                "account_status": {
                    "code": int(client.account_status),
                    "name": client.account_status.name,
                    "description": client.account_status.description,
                },
                "auth": self._auth_meta,
                "cookie_state": read_cookie_state(self.account_id),
                "usage_info": client.usage_info,
                "quotas": client.quotas,
                "abuse_status": client.abuse_status,
                "models": self._format_models(client),
                "active_chat_sessions": list(self._chats.keys()),
            }

    async def refresh_cookies(self, force: bool = False, reason: str = "manual") -> dict[str, Any]:
        async with self._lock:
            from refresh_cookies import refresh_cookies_sync

            await self._safe_close_client()
            res = await asyncio.to_thread(
                refresh_cookies_sync,
                force=force,
                verify=False,
                reason=reason,
                account=self.account_id,
            )
            if not res.get("ok"):
                return res
            client = await self._ensure_client(force_reload=True, allow_browser_refresh=False)
            return {
                "ok": True,
                "account": self.account_id,
                "account_label": self.label,
                "auth_profile": self.auth_profile,
                "refreshed_at": res.get("refreshed_at"),
                "auth": self._auth_meta,
                "account_status": {
                    "code": int(client.account_status),
                    "name": client.account_status.name,
                },
                "tier": ((client.usage_info or {}).get("tier") or {}).get("label"),
                "usage_info": client.usage_info,
                "models": self._format_models(client),
            }

    async def ask(
        self,
        prompt: str,
        model: str = "auto",
        session_id: str = "",
        temporary: bool = False,
        extended_thinking: bool = False,
        files: list[str] | None = None,
        request_timeout: float | None = None,
    ) -> dict[str, Any]:
        if not prompt or not prompt.strip():
            raise ValueError("prompt must not be empty")

        effective_timeout = float(request_timeout) if request_timeout and request_timeout > 0 else self.request_timeout
        sid = session_id.strip()
        file_args = [str(f) for f in (files or []) if f]
        async with self._lock:
            last_err: Exception | None = None
            for attempt in range(2):
                try:
                    client = await self._ensure_client(force_reload=(attempt > 0))
                    resolved_model = self._resolve_model(client, model)

                    if sid:
                        managed = self._chats.get(sid)
                        if managed is None:
                            chat_obj = client.start_chat(model=resolved_model)
                            managed = ManagedChat(session=chat_obj)
                            self._chats[sid] = managed
                        else:
                            managed.session.geminiclient = client
                            if model and model.strip().lower() not in ("auto", "default", ""):
                                managed.session.model = resolved_model

                        resp = await asyncio.wait_for(
                            managed.session.send_message(
                                prompt,
                                files=file_args or None,
                                temporary=temporary,
                                extended_thinking=extended_thinking,
                            ),
                            timeout=effective_timeout,
                        )
                        managed.last_used_at = time.time()
                        managed.turns += 1
                    else:
                        resp = await asyncio.wait_for(
                            client.generate_content(
                                prompt,
                                files=file_args or None,
                                model=resolved_model,
                                temporary=temporary,
                                extended_thinking=extended_thinking,
                            ),
                            timeout=effective_timeout,
                        )

                    self._last_used_ts = time.time()
                    return {
                        "ok": True,
                        "account": self.account_id,
                        "account_label": self.label,
                        "auth_profile": self.auth_profile,
                        "text": _clean_web_response_text(resp.text),
                        "thoughts": getattr(resp, "thoughts", None),
                        "session_id": sid or None,
                        "cid": getattr(resp, "cid", None),
                        "rid": getattr(resp, "rid", None),
                        "rcid": getattr(resp, "rcid", None),
                        "usage_info": client.usage_info,
                    }
                except Exception as exc:
                    last_err = exc
                    if isinstance(exc, (TimeoutError, asyncio.TimeoutError)):
                        await self._safe_close_client()
                        raise TimeoutError(
                            f"Gemini Web [{self.account_id}] timed out after {int(effective_timeout)}s waiting for response"
                        ) from exc
                    if attempt == 0:
                        await self._safe_close_client()
                        await self._maybe_auto_refresh_cookies(reason=f"ask-error:{type(exc).__name__}")
                        continue
                    raise RuntimeError(
                        f"Gemini Web [{self.account_id}] request failed after retry ({type(exc).__name__}: {exc})"
                    ) from exc

            raise RuntimeError(f"Gemini Web [{self.account_id}] request failed: {last_err}")

    async def reset_chat(self, session_id: str = "", reload_auth: bool = False) -> dict[str, Any]:
        async with self._lock:
            sid = session_id.strip()
            if sid:
                removed = self._chats.pop(sid, None) is not None
                cleared = [sid] if removed else []
            else:
                cleared = list(self._chats.keys())
                self._chats.clear()

            if reload_auth:
                await self._ensure_client(force_reload=True)

            return {
                "ok": True,
                "account": self.account_id,
                "account_label": self.label,
                "auth_profile": self.auth_profile,
                "cleared_sessions": cleared,
                "remaining_sessions": list(self._chats.keys()),
                "auth_reloaded": reload_auth,
            }

    async def close(self) -> None:
        async with self._lock:
            self._chats.clear()
            await self._safe_close_client()


class GeminiWebManager:
    """Routes Gemini Web operations to per-account _AccountSlot instances."""

    def __init__(
        self,
        auth_file: Path | str | None = None,
        init_timeout: float = DEFAULT_INIT_TIMEOUT,
        request_timeout: float = DEFAULT_REQUEST_TIMEOUT,
    ) -> None:
        self.init_timeout = init_timeout
        self.request_timeout = request_timeout
        self._explicit_auth_file = Path(auth_file) if auth_file else None
        self._slots: dict[str, _AccountSlot] = {}
        self._sync_slots()

    def _sync_slots(self) -> list[_AccountSlot]:
        if self._explicit_auth_file is not None:
            if "acc1" not in self._slots:
                cfg = AccountConfig(
                    account_id="acc1",
                    label="Web #1",
                    auth_profile="shared",
                    auth_file=self._explicit_auth_file,
                )
                self._slots["acc1"] = _AccountSlot(cfg, self.init_timeout, self.request_timeout)
            return [self._slots["acc1"]]

        configs = list_accounts(include_unconfigured=False)
        ordered: list[_AccountSlot] = []
        for cfg in configs:
            slot = self._slots.get(cfg.account_id)
            if slot is None or slot.auth_file != cfg.auth_file:
                slot = _AccountSlot(cfg, self.init_timeout, self.request_timeout)
                self._slots[cfg.account_id] = slot
            ordered.append(slot)
        return ordered

    def _resolve_slot(self, account: str | None) -> _AccountSlot:
        self._sync_slots()
        if self._explicit_auth_file is not None:
            return self._slots["acc1"]
        cfg = resolve_account(account, include_unconfigured=False)
        slot = self._slots.get(cfg.account_id)
        if slot is None:
            slot = _AccountSlot(cfg, self.init_timeout, self.request_timeout)
            self._slots[cfg.account_id] = slot
        return slot

    async def status(
        self,
        force_reload: bool = False,
        allow_browser_refresh: bool = True,
        account: str = "all",
    ) -> dict[str, Any]:
        req = (account or "all").strip().lower()
        if req not in ("", "all"):
            slot = self._resolve_slot(req)
            return await slot.status(
                force_reload=force_reload,
                allow_browser_refresh=allow_browser_refresh,
            )

        slots = self._sync_slots()
        if len(slots) == 1:
            single = await slots[0].status(
                force_reload=force_reload,
                allow_browser_refresh=allow_browser_refresh,
            )
            return {
                **single,
                "multi_account": False,
                "accounts": {slots[0].account_id: single},
            }

        raw_results = await asyncio.gather(
            *(
                s.status(
                    force_reload=force_reload,
                    allow_browser_refresh=allow_browser_refresh,
                )
                for s in slots
            ),
            return_exceptions=True,
        )
        accounts_map: dict[str, dict[str, Any]] = {}
        for slot, res in zip(slots, raw_results):
            if isinstance(res, Exception):
                accounts_map[slot.account_id] = {
                    "ok": False,
                    "account": slot.account_id,
                    "account_label": slot.label,
                    "auth_profile": slot.auth_profile,
                    "error": str(res),
                    "needs_login": any(
                        tok in str(res).lower()
                        for tok in ("unauthenticated", "1016", "expired", "__secure-1psid", "re-authenticate")
                    ),
                }
            else:
                accounts_map[slot.account_id] = res

        primary = next((r for r in accounts_map.values() if r.get("ok")), next(iter(accounts_map.values())))
        any_ok = any(bool(r.get("ok")) for r in accounts_map.values())
        return {
            "ok": any_ok,
            "multi_account": True,
            "account": primary.get("account"),
            "account_label": primary.get("account_label"),
            "auth_profile": primary.get("auth_profile"),
            "account_status": primary.get("account_status"),
            "auth": primary.get("auth"),
            "cookie_state": primary.get("cookie_state"),
            "usage_info": primary.get("usage_info"),
            "quotas": primary.get("quotas"),
            "abuse_status": primary.get("abuse_status"),
            "models": primary.get("models", []),
            "active_chat_sessions": [
                f"{aid}:{sid}"
                for aid, r in accounts_map.items()
                for sid in (r.get("active_chat_sessions") or [])
            ],
            "accounts": accounts_map,
        }

    async def refresh_cookies(
        self,
        force: bool = False,
        reason: str = "manual",
        account: str = "all",
    ) -> dict[str, Any]:
        req = (account or "all").strip().lower()
        if req not in ("", "all"):
            slot = self._resolve_slot(req)
            return await slot.refresh_cookies(force=force, reason=reason)

        slots = self._sync_slots()
        results: dict[str, dict[str, Any]] = {}
        for slot in slots:
            results[slot.account_id] = await slot.refresh_cookies(force=force, reason=reason)
        if len(slots) == 1:
            single = next(iter(results.values()))
            return {**single, "accounts": results}
        all_ok = all(bool(r.get("ok")) for r in results.values())
        return {
            "ok": all_ok,
            "multi_account": True,
            "accounts": results,
        }

    async def ask(
        self,
        prompt: str,
        model: str = "auto",
        session_id: str = "",
        temporary: bool = False,
        extended_thinking: bool = False,
        account: str = "acc1",
        files: list[str] | None = None,
        request_timeout: float | None = None,
    ) -> dict[str, Any]:
        slot = self._resolve_slot(account)
        return await slot.ask(
            prompt=prompt,
            model=model,
            session_id=session_id,
            temporary=temporary,
            extended_thinking=extended_thinking,
            files=files,
            request_timeout=request_timeout,
        )

    async def reset_chat(
        self,
        session_id: str = "",
        reload_auth: bool = False,
        account: str = "all",
    ) -> dict[str, Any]:
        req = (account or "all").strip().lower()
        if req not in ("", "all"):
            slot = self._resolve_slot(req)
            return await slot.reset_chat(session_id=session_id, reload_auth=reload_auth)

        slots = self._sync_slots()
        results = {
            slot.account_id: await slot.reset_chat(session_id=session_id, reload_auth=reload_auth)
            for slot in slots
        }
        if len(slots) == 1:
            return next(iter(results.values()))
        return {"ok": True, "multi_account": True, "accounts": results}

    async def close(self) -> None:
        for slot in list(self._slots.values()):
            await slot.close()
