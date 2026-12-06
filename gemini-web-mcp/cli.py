#!/home/dev/projects/homelab-server/gemini-web-mcp/.venv/bin/python
"""Standalone CLI for Gemini Web MCP (status check, quick ask, or stdio MCP server)."""

from __future__ import annotations

import argparse
import asyncio
import json
import sys

from client_manager import GeminiWebManager


async def _run_cli(args: argparse.Namespace) -> int:
    manager = GeminiWebManager()
    try:
        if args.command == "status":
            res = await manager.status(
                force_reload=args.reload,
                allow_browser_refresh=not args.no_auto_refresh,
                account=args.account,
            )
            print(json.dumps(res, ensure_ascii=False, indent=2))
            return 0 if res.get("ok") else 1
        if args.command == "refresh-cookies":
            res = await manager.refresh_cookies(
                force=args.force,
                reason="cli",
                account=args.account,
            )
            print(json.dumps(res, ensure_ascii=False, indent=2))
            return 0 if res.get("ok") else 1
        if args.command == "ask":
            prompt = " ".join(args.prompt).strip()
            if not prompt:
                prompt = sys.stdin.read().strip()
            res = await manager.ask(
                prompt=prompt,
                model=args.model,
                session_id=args.session,
                temporary=args.temporary,
                extended_thinking=args.thinking,
                account=args.account,
            )
            if args.json:
                print(json.dumps(res, ensure_ascii=False, indent=2))
            else:
                print(res["text"])
            return 0
    finally:
        await manager.close()
    return 1


def main() -> int:
    parser = argparse.ArgumentParser(prog="gemini-web", description="Gemini Web CLI & MCP bridge")
    sub = parser.add_subparsers(dest="command", required=True)

    p_status = sub.add_parser("status", help="Check Gemini Web auth, quota, and available models")
    p_status.add_argument("-a", "--account", default="all", help="Account selector (all, acc1, acc2, shared, pro2)")
    p_status.add_argument("--reload", action="store_true", help="Force reload cookies from auth file(s)")
    p_status.add_argument("--no-auto-refresh", action="store_true", help="Skip automatic browser cookie refresh on error")

    p_refresh = sub.add_parser("refresh-cookies", help="Refresh Google/Gemini cookies via lab-browser")
    p_refresh.add_argument("-a", "--account", default="all", help="Account selector (all, acc1, acc2, shared, pro2)")
    p_refresh.add_argument("--force", action="store_true", help="Run even when RAM is tight")

    p_ask = sub.add_parser("ask", help="Send a prompt to Gemini Web")
    p_ask.add_argument("prompt", nargs="*", help="Prompt text (reads stdin if omitted)")
    p_ask.add_argument("-a", "--account", default="acc1", help="Account selector (acc1, acc2, shared, pro2)")
    p_ask.add_argument("-m", "--model", default="auto", help="Model name/alias (default: auto)")
    p_ask.add_argument("-s", "--session", default="", help="Logical session ID")
    p_ask.add_argument("-t", "--temporary", action="store_true", help="Use temporary chat")
    p_ask.add_argument("--thinking", action="store_true", help="Enable extended thinking")
    p_ask.add_argument("--json", action="store_true", help="Output full JSON response")

    sub.add_parser("mcp", help="Run as MCP stdio server")

    p_proxy = sub.add_parser("proxy", help="Run OpenAI-compatible HTTP proxy (/v1/chat/completions)")
    p_proxy.add_argument("--host", default="127.0.0.1", help="Bind host (default: 127.0.0.1)")
    p_proxy.add_argument("--port", type=int, default=8091, help="Bind port (default: 8091)")

    args = parser.parse_args()
    if args.command == "mcp":
        from server import mcp
        mcp.run(transport="stdio")
        return 0
    if args.command == "proxy":
        from openai_proxy import run_proxy_server
        run_proxy_server(host=args.host, port=args.port)
        return 0

    return asyncio.run(_run_cli(args))


if __name__ == "__main__":
    raise SystemExit(main())
