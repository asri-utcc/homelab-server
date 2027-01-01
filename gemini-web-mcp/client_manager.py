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

DEFAULT_INIT_TIMEOUT = float(os.environ.get("GEMINI_WEB_INIT_TIMEOUT", "35"))
DEFAULT_REQUEST_TIMEOUT = float(os.environ.get("GEMINI_WEB_REQUEST_TIMEOUT", "95"))
DEFAULT_WATCHDOG_TIMEOUT = float(os.environ.get("GEMINI_WEB_WATCHDOG_TIMEOUT", "25"))
IDLE_CLIENT_RELOAD_SEC = float(os.environ.get("GEMINI_WEB_IDLE_RELOAD_SEC", "900"))
EPHEMERAL_CHAT_TTL_SEC = float(os.environ.get("GEMINI_WEB_EPHEMERAL_TTL_SEC", "900"))
AUTO_REFRESH_COOLDOWN_SEC = float(os.environ.get("GEMINI_WEB_REFRESH_COOLDOWN", "180"))
AUTO_REFRESH_ENABLED = os.environ.get("GEMINI_WEB_AUTO_REFRESH_COOKIES", "1").lower() not in ("0", "false", "no")

_AUTH_ERROR_RE = re.compile(
    r"(unauthenticated|1016|expired|__secure-1psid|re-authenticate|login|snlm0e|"
    r"permission denied|unauthorized|401|403|invalid cookies|access token|not authenticated)",
    re.IGNORECASE,
)


def _is_auth_error(exc: Exception) -> bool:
    return bool(_AUTH_ERROR_RE.search(f"{type(exc).__name__}: {exc}"))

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

# Stable model IDs & multilingual fallback keywords so Google renames (e.g. 4 Hydrogen -> Helium4p0/ฮีเลียม)
# or Thai/English UI localization changes never break model resolution with ValueError.
_AUTO_MODEL_NAMES = frozenset({"", "auto", "default", "unspecified", "gemini-auto"})
_MODEL_TIER_FALLBACKS: tuple[dict[str, Any], ...] = (
    {
        "triggers": frozenset(
            {
                "hydrogen",
                "4-hydrogen",
                "gemini-hydrogen",
                "gemini-4-hydrogen",
                "helium",
                "4-helium",
                "gemini-helium",
                "gemini-4-helium",
                "helium4p0",
                "ฮีเลียม",
                "gemini-ฮีเลียม",
                "ความช่วยเหลือในเรื่องทั่วๆ ไป",
                "flash",
                "fast",
                "general",
                "56fdd199312815e2",
            }
        ),
        "ids": ("56fdd199312815e2",),
        "keywords": ("56fdd199312815e2", "helium", "ฮีเลียม", "hydrogen", "ความช่วยเหลือ", "fast", "flash"),
    },
    {
        "triggers": frozenset(
            {
                "neon",
                "gemini-neon",
                "gemini-4-neon",
                "thinking",
                "reasoning",
                "การวิเคราะห์ที่เจาะลึกยิ่งขึ้น",
                "e6fa609c3fa255c0",
            }
        ),
        "ids": ("e6fa609c3fa255c0",),
        "keywords": ("e6fa609c3fa255c0", "neon", "การวิเคราะห์", "thinking", "deep"),
    },
    {
        "triggers": frozenset(
            {
                "carbon",
                "gemini-carbon",
                "gemini-4-carbon",
                "pro",
                "coding",
                "95a4c0abcba24364",
            }
        ),
        # If Google removes Carbon from the picker, fall back to Neon (thinking) rather than crashing.
        "ids": ("95a4c0abcba24364", "e6fa609c3fa255c0"),
        "keywords": ("95a4c0abcba24364", "carbon", "coding", "pro", "e6fa609c3fa255c0", "neon"),
    },
)


def _match_fallback_model(models: list[Any], raw_name: str) -> Any | None:
    """Resolve a requested model name/slug/id against discovered AvailableModel entries."""
    low = raw_name.strip().lower()
    if not low or not models:
        return None

    by_id = {str(getattr(m, "model_id", "") or "").lower(): m for m in models}
    haystacks = [
        (
            m,
            " ".join(
                [
                    str(getattr(m, "model_id", "") or ""),
                    str(getattr(m, "model_name", "") or ""),
                    str(getattr(m, "display_name", "") or ""),
                    str(getattr(m, "description", "") or ""),
                    " ".join(str(a) for a in (getattr(m, "aliases", None) or [])),
                ]
            ).lower(),
        )
        for m in models
    ]

    for spec in _MODEL_TIER_FALLBACKS:
        if low in spec["triggers"]:
            for mid in spec["ids"]:
                if mid in by_id:
                    return by_id[mid]
            for kw in spec["keywords"]:
                for m, hay in haystacks:
                    if kw in hay:
                        return m

    for m, hay in haystacks:
        if low in hay:
            return m
    return None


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


_AGENT_IMAGE_TAG_RE = re.compile(
    r"<Image\b(?=[^>]*\bsrc\s*=\s*[\"']image_agent_tag_)[^>]*?(?:/>|>(?:\s*</Image>)?)",
    re.IGNORECASE,
)
_AGENT_IMAGE_ALT_RE = re.compile(r"\balt\s*=\s*\"([^\"]*)\"|\balt\s*=\s*'([^']*)'", re.IGNORECASE)


def _agent_image_tag_to_caption(match: re.Match[str]) -> str:
    """Turn Gemini's internal <Image alt=... src="image_agent_tag_..."/> into a caption line."""
    alt_match = _AGENT_IMAGE_ALT_RE.search(match.group(0))
    alt = ((alt_match.group(1) or alt_match.group(2) or "") if alt_match else "").strip()
    return f"\n\n🖼️ {alt}\n\n" if alt else ""


def _clean_web_response_text(text: str | None) -> str:
    """Strip Gemini Web internal UI markup (<ElicitationsGroup>, <Image src="image_agent_tag_...">) outside code blocks."""
    raw = text or ""
    lowered = raw.lower()
    if "<elicitation" not in lowered and "image_agent_tag_" not in lowered:
        return raw

    fences: list[str] = []

    def _stash_fence(match: re.Match[str]) -> str:
        idx = len(fences)
        fences.append(match.group(0))
        return f"\x00FENCE_{idx}\x00"

    cleaned = _FENCE_BLOCK_RE.sub(_stash_fence, raw)
    cleaned = _AGENT_IMAGE_TAG_RE.sub(_agent_image_tag_to_caption, cleaned)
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
    cid: str = ""
    ephemeral: bool = False
    model_key: str = ""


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
        self._last_status_snapshot: dict[str, Any] | None = None
        self._last_status_ts: float = 0.0

    async def _safe_close_client(self) -> None:
        if self._client is not None:
            client = self._client
            self._client = None
            try:
                await asyncio.wait_for(client.close(), timeout=3.0)
            except Exception:
                pass

    async def _delete_remote_chat_best_effort(self, client: GeminiClient | None, cid: str | None) -> bool:
        if not client or not cid or not hasattr(client, "delete_chat"):
            return False
        try:
            await asyncio.wait_for(client.delete_chat(cid), timeout=8.0)
            return True
        except Exception as exc:
            logger.debug(f"Best-effort delete_chat({cid}) failed for {self.account_id}: {exc}")
            return False

    async def _prune_stale_ephemeral_chats(self, client: GeminiClient | None = None) -> None:
        now = time.time()
        stale_ids = [
            sid
            for sid, managed in self._chats.items()
            if managed.ephemeral and (now - managed.last_used_at) > EPHEMERAL_CHAT_TTL_SEC
        ]
        for sid in stale_ids:
            managed = self._chats.pop(sid, None)
            if managed and managed.cid:
                await self._delete_remote_chat_best_effort(client or self._client, managed.cid)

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
                        watchdog_timeout=DEFAULT_WATCHDOG_TIMEOUT,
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
            if allow_browser_refresh and _is_auth_error(exc):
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
        if raw.lower() in _AUTO_MODEL_NAMES:
            return None
        resolved: Any = None
        try:
            resolved = client.resolve_model(raw)
        except ValueError:
            models = client.list_models() or []
            resolved = _match_fallback_model(models, raw)
            if resolved is None:
                avail = [getattr(m, "model_name", str(m)) for m in models]
                logger.warning(
                    f"Gemini Web [{self.account_id}] model '{raw}' not found in {avail}; falling back to auto/default."
                )
                return None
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

    def _build_status_payload(self, client: GeminiClient, cookie_state: dict[str, Any]) -> dict[str, Any]:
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
            "cookie_state": cookie_state,
            "usage_info": client.usage_info,
            "quotas": client.quotas,
            "abuse_status": client.abuse_status,
            "models": self._format_models(client),
            "active_chat_sessions": list(self._chats.keys()),
        }

    async def status(self, force_reload: bool = False, allow_browser_refresh: bool = True) -> dict[str, Any]:
        from refresh_cookies import read_cookie_state

        # Fast non-blocking path: if an active generation holds the lock, serve recent cached status
        # instead of stalling /v1/status and Dashboard quota polls for 60-120s.
        if (
            not force_reload
            and self._lock.locked()
            and self._last_status_snapshot is not None
            and (time.time() - self._last_status_ts) < 600
        ):
            return {
                **self._last_status_snapshot,
                "cookie_state": read_cookie_state(self.account_id),
                "active_chat_sessions": list(self._chats.keys()),
                "cached_while_busy": True,
            }

        async with self._lock:
            client = await self._ensure_client(
                force_reload=force_reload,
                allow_browser_refresh=allow_browser_refresh,
            )
            payload = self._build_status_payload(client, read_cookie_state(self.account_id))
            self._last_status_snapshot = payload
            self._last_status_ts = time.time()
            return payload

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
        ephemeral: bool = False,
        on_thought_delta: Any = None,
    ) -> dict[str, Any]:
        if not prompt or not prompt.strip():
            raise ValueError("prompt must not be empty")

        effective_timeout = float(request_timeout) if request_timeout and request_timeout > 0 else self.request_timeout
        sid = session_id.strip()
        file_args = [str(f) for f in (files or []) if f]
        model_norm = (model or "auto").strip().lower()
        async with self._lock:
            last_err: Exception | None = None
            active_model = model
            for attempt in range(2):
                # Keep attempt 0 tight so stalled curl_cffi HTTP/2 streams reset fast and succeed in ~5s on attempt 1
                is_pinned_model = (active_model or "auto").strip().lower() not in ("", "auto", "default", "unspecified")
                if attempt == 0 and effective_timeout > 35.0:
                    attempt_timeout = 40.0 if is_pinned_model else 32.0
                else:
                    attempt_timeout = min(effective_timeout, 55.0) if not extended_thinking else effective_timeout
                try:
                    client = await self._ensure_client(force_reload=(attempt > 0))
                    await self._prune_stale_ephemeral_chats(client)
                    resolved_model = self._resolve_model(client, active_model)

                    async def _consume_stream(stream_gen: Any) -> Any:
                        last_out = None
                        last_thoughts_text = ""
                        async for chunk in stream_gen:
                            last_out = chunk
                            if on_thought_delta is not None:
                                td = getattr(chunk, "thoughts_delta", None) or ""
                                if not td:
                                    full_th = getattr(chunk, "thoughts", None) or ""
                                    if full_th and full_th.startswith(last_thoughts_text):
                                        td = full_th[len(last_thoughts_text):]
                                    elif full_th and full_th != last_thoughts_text:
                                        td = full_th
                                    last_thoughts_text = full_th or last_thoughts_text
                                else:
                                    last_thoughts_text += td
                                if td:
                                    try:
                                        maybe = on_thought_delta(td)
                                        if asyncio.iscoroutine(maybe):
                                            await maybe
                                    except Exception:
                                        pass
                        if last_out is None:
                            raise RuntimeError("Empty stream from Gemini Web")
                        return last_out

                    if sid:
                        active_model_norm = (active_model or "auto").strip().lower()
                        managed = self._chats.get(sid)
                        if managed is None or (managed.model_key and managed.model_key != active_model_norm):
                            if managed is not None and managed.ephemeral and managed.cid:
                                await self._delete_remote_chat_best_effort(client, managed.cid)
                            chat_obj = client.start_chat(model=resolved_model)
                            managed = ManagedChat(
                                session=chat_obj,
                                ephemeral=ephemeral,
                                model_key=active_model_norm,
                            )
                            self._chats[sid] = managed
                        else:
                            managed.session.geminiclient = client
                            if active_model and active_model_norm not in ("auto", "default", ""):
                                managed.session.model = resolved_model

                        if on_thought_delta is not None and hasattr(managed.session, "send_message_stream"):
                            resp = await asyncio.wait_for(
                                _consume_stream(
                                    managed.session.send_message_stream(
                                        prompt,
                                        files=file_args or None,
                                        temporary=temporary,
                                        extended_thinking=extended_thinking,
                                    )
                                ),
                                timeout=attempt_timeout,
                            )
                        else:
                            resp = await asyncio.wait_for(
                                managed.session.send_message(
                                    prompt,
                                    files=file_args or None,
                                    temporary=temporary,
                                    extended_thinking=extended_thinking,
                                ),
                                timeout=attempt_timeout,
                            )
                        managed.last_used_at = time.time()
                        managed.turns += 1
                        resp_cid = getattr(resp, "cid", None) or getattr(managed.session, "cid", None) or ""
                        if resp_cid:
                            managed.cid = str(resp_cid)
                    else:
                        if on_thought_delta is not None and hasattr(client, "generate_content_stream"):
                            resp = await asyncio.wait_for(
                                _consume_stream(
                                    client.generate_content_stream(
                                        prompt,
                                        files=file_args or None,
                                        model=resolved_model,
                                        temporary=temporary,
                                        extended_thinking=extended_thinking,
                                    )
                                ),
                                timeout=attempt_timeout,
                            )
                        else:
                            resp = await asyncio.wait_for(
                                client.generate_content(
                                    prompt,
                                    files=file_args or None,
                                    model=resolved_model,
                                    temporary=temporary,
                                    extended_thinking=extended_thinking,
                                ),
                                timeout=attempt_timeout,
                            )

                    self._last_used_ts = time.time()
                    try:
                        from refresh_cookies import read_cookie_state

                        self._last_status_snapshot = self._build_status_payload(
                            client, read_cookie_state(self.account_id)
                        )
                        self._last_status_ts = self._last_used_ts
                    except Exception:
                        pass
                    if "image_agent_tag_" in (resp.text or ""):
                        # Evidence for mapping agent-tag images to real files (see _clean_web_response_text).
                        # warning level: the default loguru sink is WARNING (stderr -> gemini-web-proxy-error.log).
                        try:
                            logger.warning(
                                f"Gemini Web [{self.account_id}] agent-tag <Image> in reply; "
                                f"web_images={len(getattr(resp, 'web_images', None) or [])} "
                                f"images={[getattr(i, 'url', '')[:80] for i in (getattr(resp, 'images', None) or [])][:5]}"
                            )
                        except Exception:
                            pass
                    return {
                        "ok": True,
                        "account": self.account_id,
                        "account_label": self.label,
                        "auth_profile": self.auth_profile,
                        "text": _clean_web_response_text(resp.text),
                        "thoughts": getattr(resp, "thoughts", None),
                        "effective_model": active_model,
                        "session_id": sid or None,
                        "cid": getattr(resp, "cid", None) or (self._chats[sid].cid if sid and sid in self._chats else None),
                        "rid": getattr(resp, "rid", None),
                        "rcid": getattr(resp, "rcid", None),
                        "usage_info": client.usage_info,
                    }
                except asyncio.CancelledError:
                    await self._safe_close_client()
                    raise
                except Exception as exc:
                    last_err = exc
                    if isinstance(exc, (TimeoutError, asyncio.TimeoutError)):
                        await self._safe_close_client()
                        if attempt == 0:
                            if is_pinned_model:
                                logger.warning(
                                    f"Gemini Web [{self.account_id}] model={active_model} timed out after {int(attempt_timeout)}s — falling back to auto on retry..."
                                )
                                active_model = "auto"
                            else:
                                logger.warning(
                                    f"Gemini Web [{self.account_id}] attempt 1 timed out after {int(attempt_timeout)}s — resetting HTTP client and retrying once..."
                                )
                            continue
                        raise TimeoutError(
                            f"Gemini Web [{self.account_id}] timed out after {int(attempt_timeout)}s waiting for response"
                        ) from exc
                    if attempt == 0:
                        await self._safe_close_client()
                        # Only launch headless browser cookie refresh when the error is actually auth-related
                        if _is_auth_error(exc):
                            await self._maybe_auto_refresh_cookies(reason=f"ask-error:{type(exc).__name__}")
                        continue
                    raise RuntimeError(
                        f"Gemini Web [{self.account_id}] request failed after retry ({type(exc).__name__}: {exc})"
                    ) from exc

            raise RuntimeError(f"Gemini Web [{self.account_id}] request failed: {last_err}")

    async def cleanup_session(self, session_id: str, delete_remote: bool = True) -> dict[str, Any]:
        sid = (session_id or "").strip()
        if not sid:
            return {"ok": True, "removed": False, "deleted_remote": False}
        async with self._lock:
            managed = self._chats.pop(sid, None)
            deleted = False
            if managed and delete_remote and managed.cid and self._client is not None:
                deleted = await self._delete_remote_chat_best_effort(self._client, managed.cid)
            return {
                "ok": True,
                "account": self.account_id,
                "session_id": sid,
                "removed": managed is not None,
                "deleted_remote": deleted,
            }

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
            ephemeral_cids = [m.cid for m in self._chats.values() if m.ephemeral and m.cid]
            self._chats.clear()
            for cid in ephemeral_cids:
                await self._delete_remote_chat_best_effort(self._client, cid)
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
        ephemeral: bool = False,
        on_thought_delta: Any = None,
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
            ephemeral=ephemeral,
            on_thought_delta=on_thought_delta,
        )

    async def cleanup_session(
        self,
        session_id: str,
        account: str = "acc1",
        delete_remote: bool = True,
    ) -> dict[str, Any]:
        slot = self._resolve_slot(account)
        return await slot.cleanup_session(session_id=session_id, delete_remote=delete_remote)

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
