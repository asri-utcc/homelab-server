#!/home/dev/projects/homelab-server/gemini-web-mcp/.venv/bin/python
"""MCP stdio server bridging Antigravity / AI clients to Gemini Web (gemini.google.com)."""

from __future__ import annotations

import json
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from typing import Any

from mcp.server.mcpserver import MCPServer

from client_manager import GeminiWebManager

_manager: GeminiWebManager | None = None


def _get_manager() -> GeminiWebManager:
    if _manager is None:
        raise RuntimeError("GeminiWebManager is not initialized")
    return _manager


@asynccontextmanager
async def lifespan(_server: MCPServer) -> AsyncIterator[dict[str, Any]]:
    global _manager
    _manager = GeminiWebManager()
    try:
        yield {}
    finally:
        await _manager.close()
        _manager = None


mcp = MCPServer(
    name="gemini-web",
    instructions=(
        "Fallback bridge to Google Gemini Web (gemini.google.com) using the user's "
        "Google AI Pro web quota via lab-browser shared-auth cookies. Note: responses "
        "are plain text/markdown without local tool execution. Intended for casual chat "
        "or emergency fallback when official API/agent quotas are exhausted."
    ),
    lifespan=lifespan,
)


@mcp.tool()
async def gemini_web_ask(
    prompt: str,
    model: str = "auto",
    session_id: str = "",
    temporary: bool = False,
    extended_thinking: bool = False,
) -> str:
    """Send a prompt to Gemini Web (gemini.google.com) using Google AI Pro web quota.

    Args:
        prompt: The message or question to send to Gemini Web.
        model: Model selector ('auto', 'pro', 'flash', or exact model name/id).
        session_id: Optional logical ID to continue a multi-turn conversation in memory.
        temporary: If true, sends as a temporary chat without saving to web history.
        extended_thinking: If true, requests extended thinking mode when supported.
    """
    result = await _get_manager().ask(
        prompt=prompt,
        model=model,
        session_id=session_id,
        temporary=temporary,
        extended_thinking=extended_thinking,
    )
    output = result["text"]
    if result.get("thoughts"):
        output = f"<thoughts>\n{result['thoughts']}\n</thoughts>\n\n{output}"
    return output


@mcp.tool()
async def gemini_web_status(force_reload: bool = False) -> str:
    """Check Gemini Web connection status, account tier, 5h/weekly web quota, and models.

    Args:
        force_reload: If true, reloads cookies from lab-browser shared-auth and clears cache.
    """
    result = await _get_manager().status(force_reload=force_reload)
    return json.dumps(result, ensure_ascii=False, indent=2)


@mcp.tool()
async def gemini_web_reset_chat(session_id: str = "", reload_auth: bool = False) -> str:
    """Reset in-memory multi-turn chat session(s) or reload shared-auth cookies.

    Args:
        session_id: Specific session_id to clear; leave empty to clear all sessions.
        reload_auth: If true, immediately reloads cookies from lab-browser shared-auth.
    """
    result = await _get_manager().reset_chat(session_id=session_id, reload_auth=reload_auth)
    return json.dumps(result, ensure_ascii=False, indent=2)


@mcp.tool()
async def gemini_web_refresh_cookies(force: bool = False) -> str:
    """Refresh Google/Gemini session cookies in lab-browser shared-auth and reload client.

    Args:
        force: If true, bypasses RAM guard and forces a browser refresh immediately.
    """
    result = await _get_manager().refresh_cookies(force=force, reason="mcp")
    return json.dumps(result, ensure_ascii=False, indent=2)


if __name__ == "__main__":
    mcp.run(transport="stdio")
