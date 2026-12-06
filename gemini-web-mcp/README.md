# Gemini Web MCP (`gemini-web-mcp`)

Emergency/casual-chat MCP stdio bridge and CLI connecting Antigravity to **Google Gemini Web (`gemini.google.com`)** using existing Google AI Pro web cookies from `lab-browser` (`shared-auth`).

> **Note / Disclaimer**
> - Uses reverse-engineered web endpoints via `gemini-webapi` — **not an official API** (keep for casual chat or emergency fallback when agent/API quotas are exhausted).
> - Does not execute local tools directly; returns text/markdown responses from Gemini Web.
> - Cookies are read from `/home/dev/.local/share/lab-browser/auth/shared.json`. If cookies expire, re-login at `https://gemini.google.com` via `lab-browser --shared-auth`.

## Architecture & Deadlock Fix

- Loads **all** `.google.com` cookies from `shared.json` (passing only `__Secure-1PSID`/`__Secure-1PSIDTS` can redirect to `accounts.google.com`, poison `gemini_webapi`'s cookie cache, and trigger a non-reentrant `asyncio.Lock` deadlock inside `gemini_webapi==2.1.1` on HTTP 400).
- Wraps `init()` and `generate_content()` / `send_message()` in `asyncio.wait_for` timeouts and clears stale `/tmp/gemini_webapi/.cached_cookies_*.json` automatically on retry.

## MCP Tools

- `gemini_web_ask(prompt, model="auto", session_id="", temporary=False, extended_thinking=False)`
- `gemini_web_status(force_reload=False)` — shows account status, PRO tier, 5h/weekly credit windows, and available web models.
- `gemini_web_reset_chat(session_id="", reload_auth=False)`
- `gemini_web_refresh_cookies(force=False)` — refreshes Google/Gemini cookies in `shared.json` via `lab-browser` headless session and reloads client.

## Auto-Load & Auto-Refresh Cookies

- `client_manager.py` watches `shared.json` `(mtime, size, version)` for automatic reload, guards against unauthenticated guest fallback (`AccountStatus != AVAILABLE`), and auto-refreshes cookies via `refresh_cookies.py` (with cooldown) on auth errors.
- `refresh_cookies.py` uses `lab-browser session open https://gemini.google.com/app --shared-auth` + `auth-sync` (protected by `flock` + RAM check, and scheduled every 3 hours via cron).

## CLI Usage

```bash
gemini-web status
gemini-web ask "สวัสดี ช่วยสรุปสั้นๆ"
gemini-web ask -t -m pro "ช่วยร่างแนวคิด..."
gemini-web mcp   # run MCP stdio server
```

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
