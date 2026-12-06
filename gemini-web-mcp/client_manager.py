"""Thread-safe, deadlock-proof Gemini Web client manager using lab-browser shared auth."""

from __future__ import annotations

import asyncio
import json
import os
import sys
import time
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

from curl_cffi.requests import Cookies
from gemini_webapi import ChatSession, GeminiClient
from gemini_webapi.utils.get_access_token import _get_cookie_cache_dir
from loguru import logger

DEFAULT_AUTH_FILE = Path(
    os.environ.get("GEMINI_WEB_AUTH_FILE", "/home/dev/.local/share/lab-browser/auth/shared.json")
)
DEFAULT_INIT_TIMEOUT = float(os.environ.get("GEMINI_WEB_INIT_TIMEOUT", "30"))
DEFAULT_REQUEST_TIMEOUT = float(os.environ.get("GEMINI_WEB_REQUEST_TIMEOUT", "120"))

# Ensure loguru never writes to stdout (reserved for MCP JSON-RPC transport)
logger.remove()
if os.environ.get("GEMINI_WEB_VERBOSE", "").lower() in ("1", "true", "yes"):
    logger.add(sys.stderr, level="DEBUG")
else:
    logger.add(sys.stderr, level="WARNING")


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


def _load_cookies_from_auth_file(auth_file: Path) -> tuple[Cookies, dict[str, Any]]:
    """Load all .google.com cookies from lab-browser shared-auth JSON (or env fallback)."""
    jar = Cookies()
    meta: dict[str, Any] = {
        "auth_file": str(auth_file),
        "source": None,
        "google_cookie_count": 0,
        "has_1psid": False,
        "has_1psidts": False,
        "auth_file_mtime": None,
    }

    if auth_file.is_file():
        meta["auth_file_mtime"] = auth_file.stat().st_mtime
        data = json.loads(auth_file.read_text(encoding="utf-8"))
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
            meta["source"] = "shared-auth"
            return jar, meta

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

    raise RuntimeError(
        f"No valid Google session cookies (__Secure-1PSID) found in {auth_file} or GEMINI_1PSID env. "
        "Please sign in to gemini.google.com using lab-browser with --shared-auth."
    )


@dataclass
class ManagedChat:
    """Tracks an in-memory multi-turn web chat session."""

    session: ChatSession
    created_at: float = field(default_factory=time.time)
    last_used_at: float = field(default_factory=time.time)
    turns: int = 0


class GeminiWebManager:
    """Manages GeminiClient lifecycle, cookie reloads, timeouts, and multi-turn chat sessions."""

    def __init__(
        self,
        auth_file: Path | str = DEFAULT_AUTH_FILE,
        init_timeout: float = DEFAULT_INIT_TIMEOUT,
        request_timeout: float = DEFAULT_REQUEST_TIMEOUT,
    ) -> None:
        self.auth_file = Path(auth_file)
        self.init_timeout = init_timeout
        self.request_timeout = request_timeout
        self._lock = asyncio.Lock()
        self._client: GeminiClient | None = None
        self._auth_meta: dict[str, Any] = {}
        self._loaded_auth_mtime: float | None = None
        self._chats: dict[str, ManagedChat] = {}

    async def _safe_close_client(self) -> None:
        if self._client is not None:
            try:
                await asyncio.wait_for(self._client.close(), timeout=5.0)
            except Exception:
                pass
            self._client = None

    async def _ensure_client(self, force_reload: bool = False) -> GeminiClient:
        """Initialize or reuse GeminiClient with strict timeout protection against library deadlocks."""
        auth_mtime = self.auth_file.stat().st_mtime if self.auth_file.is_file() else None
        needs_reload = (
            force_reload
            or self._client is None
            or not getattr(self._client, "_running", False)
            or (auth_mtime is not None and self._loaded_auth_mtime != auth_mtime)
        )
        if not needs_reload and self._client is not None:
            return self._client

        await self._safe_close_client()
        # Clear gemini_webapi cache so freshly updated shared.json cookies are never shadowed
        _clear_gemini_cookie_cache()

        jar, meta = _load_cookies_from_auth_file(self.auth_file)
        client = GeminiClient()
        client.cookies = jar

        try:
            # auto_refresh=False prevents background cookie rotation races with lab-browser;
            # asyncio.wait_for prevents gemini_webapi's non-reentrant _lock deadlock on HTTP 400.
            await asyncio.wait_for(
                client.init(
                    timeout=self.request_timeout,
                    auto_close=False,
                    auto_refresh=False,
                    verbose=os.environ.get("GEMINI_WEB_VERBOSE", "").lower() in ("1", "true", "yes"),
                ),
                timeout=self.init_timeout,
            )
        except Exception as exc:
            try:
                await asyncio.wait_for(client.close(), timeout=3.0)
            except Exception:
                pass
            _clear_gemini_cookie_cache()
            raise RuntimeError(
                f"Failed to initialize Gemini Web client ({type(exc).__name__}: {exc}). "
                "If cookies expired, re-authenticate gemini.google.com in lab-browser (--shared-auth)."
            ) from exc

        self._client = client
        self._auth_meta = meta
        self._loaded_auth_mtime = auth_mtime
        return client

    def _resolve_model(self, client: GeminiClient, model_name: str | None) -> Any:
        raw = (model_name or "").strip()
        if not raw or raw.lower() in ("auto", "default", "unspecified"):
            return None
        try:
            return client.resolve_model(raw)
        except ValueError:
            # Map common friendly aliases and substring matches against discovered models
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
                    return m
            return raw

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

    async def status(self, force_reload: bool = False) -> dict[str, Any]:
        """Verify Gemini Web connection and return account tier, quota, and available models."""
        async with self._lock:
            client = await self._ensure_client(force_reload=force_reload)
            return {
                "ok": True,
                "account_status": {
                    "code": int(client.account_status),
                    "name": client.account_status.name,
                    "description": client.account_status.description,
                },
                "auth": self._auth_meta,
                "usage_info": client.usage_info,
                "quotas": client.quotas,
                "abuse_status": client.abuse_status,
                "models": self._format_models(client),
                "active_chat_sessions": list(self._chats.keys()),
            }

    async def ask(
        self,
        prompt: str,
        model: str = "auto",
        session_id: str = "",
        temporary: bool = False,
        extended_thinking: bool = False,
    ) -> dict[str, Any]:
        """Send a prompt to Gemini Web, optionally preserving conversation state via session_id."""
        if not prompt or not prompt.strip():
            raise ValueError("prompt must not be empty")

        sid = session_id.strip()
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
                                temporary=temporary,
                                extended_thinking=extended_thinking,
                            ),
                            timeout=self.request_timeout,
                        )
                        managed.last_used_at = time.time()
                        managed.turns += 1
                    else:
                        resp = await asyncio.wait_for(
                            client.generate_content(
                                prompt,
                                model=resolved_model,
                                temporary=temporary,
                                extended_thinking=extended_thinking,
                            ),
                            timeout=self.request_timeout,
                        )

                    return {
                        "ok": True,
                        "text": resp.text or "",
                        "thoughts": getattr(resp, "thoughts", None),
                        "session_id": sid or None,
                        "cid": getattr(resp, "cid", None),
                        "rid": getattr(resp, "rid", None),
                        "rcid": getattr(resp, "rcid", None),
                        "usage_info": client.usage_info,
                    }
                except Exception as exc:
                    last_err = exc
                    if attempt == 0:
                        await self._safe_close_client()
                        continue
                    raise RuntimeError(
                        f"Gemini Web request failed after retry ({type(exc).__name__}: {exc})"
                    ) from exc

            raise RuntimeError(f"Gemini Web request failed: {last_err}")

    async def reset_chat(self, session_id: str = "", reload_auth: bool = False) -> dict[str, Any]:
        """Clear saved chat session(s) and optionally reload shared-auth cookies."""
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
                "cleared_sessions": cleared,
                "remaining_sessions": list(self._chats.keys()),
                "auth_reloaded": reload_auth,
            }

    async def close(self) -> None:
        async with self._lock:
            self._chats.clear()
            await self._safe_close_client()
