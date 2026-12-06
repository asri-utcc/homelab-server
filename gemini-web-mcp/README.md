# Gemini Web MCP (`gemini-web-mcp`)

Multi-account emergency/casual-chat MCP stdio bridge and CLI connecting Antigravity to **Google Gemini Web (`gemini.google.com`)** using Google AI Pro web cookies from `lab-browser` auth profiles (`shared` and `pro2`).

> **Note / Disclaimer**
> - Uses reverse-engineered web endpoints via `gemini-webapi` — **not an official API** (keep for casual chat or emergency fallback when agent/API quotas are exhausted).
> - Does not execute local tools directly; returns text/markdown responses from Gemini Web.
> - Cookies are read per account from `/home/dev/.local/share/lab-browser/auth/shared.json` (`acc1`) and `pro2.json` (`acc2`). If cookies expire, re-login at `https://gemini.google.com` via `lab-browser --shared-auth` or `--auth-profile pro2`.

## Architecture & Deadlock Fix

- Loads **all** `.google.com` cookies per auth profile (passing only `__Secure-1PSID`/`__Secure-1PSIDTS` can redirect to `accounts.google.com`, poison `gemini_webapi`'s cookie cache, and trigger a non-reentrant `asyncio.Lock` deadlock inside `gemini_webapi==2.1.1` on HTTP 400).
- Wraps `init()` and `generate_content()` / `send_message()` in `asyncio.wait_for` timeouts and clears stale `/tmp/gemini_webapi/.cached_cookies_*.json` under `_INIT_CACHE_LOCK` so concurrent account initialization never races.

## MCP Tools

- `gemini_web_ask(prompt, model="auto", session_id="", temporary=False, extended_thinking=False, account="acc1")` — choose `'acc1'` (`shared`) or `'acc2'` (`pro2`) explicitly.
- `gemini_web_status(force_reload=False, account="all")` — shows account status, PRO tier, 5h/weekly credit windows, and available web models for one or all accounts.
- `gemini_web_reset_chat(session_id="", reload_auth=False, account="all")`
- `gemini_web_refresh_cookies(force=False, account="all")` — refreshes Google/Gemini cookies in one or all `lab-browser` auth profiles sequentially and reloads clients.

## Auto-Load & Auto-Refresh Cookies

- `client_manager.py` watches each auth JSON `(mtime, size, version)` for automatic reload, guards against unauthenticated guest fallback (`AccountStatus != AVAILABLE`), and auto-refreshes cookies via `refresh_cookies.py` (with cooldown) on auth errors.
- `refresh_cookies.py` refreshes each configured profile (`shared`, `pro2`) sequentially using `lab-browser session open https://gemini.google.com/app --auth-profile <profile>` + `auth-sync` (protected by `flock` + RAM check, scheduled every 3 hours via cron).

## CLI Usage

```bash
gemini-web status
gemini-web status -a acc2
gemini-web ask -a acc1 "สวัสดี ช่วยสรุปสั้นๆ"
gemini-web ask -a acc2 -t -m pro "ช่วยร่างแนวคิด..."
gemini-web refresh-cookies -a all
gemini-web mcp   # run MCP stdio server
gemini-web proxy --host 127.0.0.1 --port 8091   # run OpenAI-compatible HTTP proxy
```

## OpenAI-Compatible Proxy (`openai_proxy.py`)

- Runs on `http://127.0.0.1:8091` (PM2 service `gemini-web-proxy`), exposing `/v1/models`, `/v1/chat/completions` (streaming + non-streaming, OpenAI `tools` / `tool_calls` protocol + multimodal `image_url`), `/v1/status`, and `/health`.
- Routes `gemini-web-*` models to `acc1` (`shared`) and `gemini-web-acc2-*` models to `acc2` (`pro2`), keeping per-account locks and cookies completely isolated.

## Antigravity MCP Config (`mcp_config.json`)

```json
{
  "mcpServers": {
    "gemini-web": {
      "command": "/home/dev/projects/homelab-server/gemini-web-mcp/.venv/bin/python",
      "args": ["/home/dev/projects/homelab-server/gemini-web-mcp/server.py"]
    }
  }
}
```
