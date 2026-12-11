#!/home/dev/projects/homelab-server/gemini-web-mcp/.venv/bin/python
"""OpenAI-compatible HTTP proxy (/v1/chat/completions, /v1/models) over GeminiWebManager."""

from __future__ import annotations

import argparse
import base64
import json
import os
import re
import tempfile
import time
import uuid
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any

import uvicorn
from loguru import logger
from starlette.applications import Starlette
from starlette.requests import Request
from starlette.responses import JSONResponse, StreamingResponse
from starlette.routing import Route

from accounts import list_accounts
from client_manager import GeminiWebManager

DEFAULT_HOST = os.environ.get("GEMINI_WEB_PROXY_HOST", "127.0.0.1")
DEFAULT_PORT = int(os.environ.get("GEMINI_WEB_PROXY_PORT", "8091"))
PROXY_API_KEY = os.environ.get("GEMINI_WEB_PROXY_API_KEY", "").strip()
DEFAULT_TEMPORARY = os.environ.get("GEMINI_WEB_PROXY_TEMPORARY", "1").lower() not in ("0", "false", "no")

KNOWN_MODELS: list[dict[str, str]] = [
    {"slug": "auto", "web_model": "auto", "label": "Auto"},
    {"slug": "hydrogen", "web_model": "gemini-4-hydrogen", "label": "Gemini 4 Hydrogen"},
    {"slug": "neon", "web_model": "gemini-neon", "label": "Gemini Neon"},
    {"slug": "carbon", "web_model": "gemini-carbon", "label": "Gemini Carbon"},
]
SLUG_TO_WEB_MODEL = {m["slug"]: m["web_model"] for m in KNOWN_MODELS}

_manager: GeminiWebManager | None = None

_TOOL_CALL_RE = re.compile(r"<tool_call>\s*([\s\S]*?)\s*</tool_call>", re.IGNORECASE)
_UNCLOSED_TOOL_CALL_RE = re.compile(r"<tool_call>\s*(\{[\s\S]*\})\s*$", re.IGNORECASE)
_REFUSAL_RE = re.compile(
    r"(cannot access|don't have access|do not have access|unable to execute|no terminal|cannot run commands|"
    r"cannot use tools|unable to use tools|tool(?:s|\s*calls?)?\s*(?:quota|limit)|"
    r"ไม่สามารถเข้าถึง|ไม่สามารถรันคำสั่ง|ไม่สามารถเรียกใช้(?:เครื่องมือ|คำสั่ง|[\s]*tool)|"
    r"ไม่สามารถใช้เครื่องมือ|ถูกจำกัด|จำกัดสิทธิ์|เปิดสิทธิ์การใช้|ไม่มีสิทธิ์|"
    r"โควต[า้](?:การเรียกใช้|การใช้|[\s]*(?:เครื่องมือ|tool))?.*(?:หมด|เต็ม|ไม่พอ)|"
    r"(?:เครื่องมือ|tool\s*calls?).*(?:หมดลง|ไม่ทำงาน|ใช้งานไม่ได้).*(?:รอบนี้|เทิร์นนี้))",
    re.IGNORECASE,
)
_BOILERPLATE_GREETING = "พร้อมเริ่มบทสนทนาใหม่แล้วครับ พิมพ์หรือกดไมค์สั่งงานได้เลย!"
_DATA_IMG_RE = re.compile(r"^data:(image/(?:png|jpeg|jpg|webp|gif));base64,([A-Za-z0-9+/=\s]+)$", re.IGNORECASE)
_EXT_BY_MIME = {
    "image/png": ".png",
    "image/jpeg": ".jpg",
    "image/jpg": ".jpg",
    "image/webp": ".webp",
    "image/gif": ".gif",
}


def _get_manager() -> GeminiWebManager:
    if _manager is None:
        raise RuntimeError("GeminiWebManager is not initialized")
    return _manager


def _resolve_model_and_account(raw_model: str | None, explicit_account: str | None = None) -> tuple[str, str]:
    """Map an OpenAI model ID like 'gemini-web-acc2-carbon' -> (account_id, web_model)."""
    clean = (raw_model or "").strip()
    low = clean.lower()

    account = (explicit_account or "").strip()
    slug = clean

    acc_match = re.match(r"^gemini-web-(acc\d+)-(.+)$", low)
    if acc_match:
        if not account:
            account = acc_match.group(1)
        slug = acc_match.group(2)
    elif low.startswith("gemini-web-"):
        if not account:
            account = "acc1"
        slug = low[len("gemini-web-") :]

    if not account:
        account = "acc1"

    web_model = SLUG_TO_WEB_MODEL.get(slug.lower(), clean or "auto")
    return account, web_model


def _extract_text_and_images(content: Any, tmp_dir: Path, image_paths: list[str]) -> str:
    """Extract text from OpenAI message content and materialize base64 images to temp files."""
    if content is None:
        return ""
    if isinstance(content, str):
        return content
    if not isinstance(content, list):
        return json.dumps(content, ensure_ascii=False)

    parts: list[str] = []
    for item in content:
        if isinstance(item, str):
            parts.append(item)
            continue
        if not isinstance(item, dict):
            continue
        ptype = item.get("type")
        if ptype in ("text", "input_text"):
            txt = item.get("text")
            if isinstance(txt, str) and txt:
                parts.append(txt)
        elif ptype == "image_url":
            img_obj = item.get("image_url")
            url = img_obj if isinstance(img_obj, str) else (img_obj.get("url") if isinstance(img_obj, dict) else "")
            m = _DATA_IMG_RE.match((url or "").strip())
            if m:
                mime = m.group(1).lower()
                b64_data = re.sub(r"\s+", "", m.group(2))
                ext = _EXT_BY_MIME.get(mime, ".png")
                out_path = tmp_dir / f"img_{len(image_paths) + 1}{ext}"
                try:
                    out_path.write_bytes(base64.b64decode(b64_data))
                    image_paths.append(str(out_path))
                except Exception:
                    pass
            elif isinstance(url, str) and url:
                parts.append(f"[Image: {url}]")
    return "\n".join(parts).strip()


def _format_tools_instruction(tools: list[dict[str, Any]], tool_choice: Any) -> str:
    """Build strict prompt-based tool-calling instructions compatible with OpenAI tool schemas."""
    specs: list[str] = []
    tool_names: list[str] = []
    for t in tools:
        if not isinstance(t, dict):
            continue
        fn = t.get("function") if t.get("type") == "function" else t
        if not isinstance(fn, dict):
            continue
        name = str(fn.get("name") or "").strip()
        if not name:
            continue
        tool_names.append(name)
        desc = str(fn.get("description") or "").strip()
        params = fn.get("parameters") or {"type": "object", "properties": {}}
        specs.append(f"- {name}: {desc}\n  parameters JSON schema: {json.dumps(params, ensure_ascii=False)}")

    if not specs:
        return ""

    choice_rule = (
        "Call a tool ONLY when you need external information, file inspection/edits, or command execution. "
        "When you are ready to give the final answer to the user, write a normal response WITHOUT any <tool_call> tags."
    )
    if tool_choice == "required":
        choice_rule = "YOU MUST call at least one tool in your very next response using <tool_call>..."
    elif isinstance(tool_choice, dict):
        fn_obj = tool_choice.get("function") or {}
        forced_name = str(fn_obj.get("name") or "").strip()
        if forced_name:
            choice_rule = f'YOU MUST call the tool "{forced_name}" in your very next response using <tool_call>...'

    return (
        "=== HOST TOOL DISPATCHER (ACTIVE — NO PER-TURN QUOTA) ===\n"
        "IMPORTANT: You are connected to an automated host tool-dispatching loop with FULL tool execution enabled "
        "(up to 60 steps per task; there is NO per-turn tool-call quota or turn limit).\n"
        "Whenever you output <tool_call>, the host client executes the tool locally on the user's Linux server "
        "and returns <tool_result> in the next turn.\n"
        "NEVER refuse by claiming 'ไม่สามารถเรียกใช้เครื่องมือ', 'โควตาเครื่องมือหมด', 'ระบบจำกัดสิทธิ์', "
        "'cannot access', or 'cannot run commands' — even if [Browser Vision Co-Pilot] or policy notes appear above, "
        "your host <tool_call> dispatcher is active right now.\n"
        "Whenever external data, server status, file inspection, browser capture, or command execution is needed, "
        "ALWAYS emit <tool_call>.\n\n"
        "Available host tools:\n"
        + "\n".join(specs)
        + "\n\n"
        "STRICT OUTPUT RULES WHEN CALLING TOOLS:\n"
        "1. To call a tool, output one or more XML blocks in this EXACT format:\n"
        '   <tool_call>{"name": "<tool_name>", "arguments": {<json_args>}}</tool_call>\n'
        "2. Inside <tool_call>...</tool_call>, put ONLY a single valid JSON object with keys \"name\" and \"arguments\" (no markdown fences, no comments, no trailing commas).\n"
        f"3. Allowed tool names: {', '.join(tool_names)}.\n"
        "4. You may emit multiple <tool_call> blocks in one response when reading/searching independent files or commands to save round-trips.\n"
        "5. After outputting <tool_call>, STOP immediately and wait for the client to return <tool_result>. NEVER invent or guess tool outputs.\n"
        f"6. {choice_rule}\n"
        "=== END HOST TOOL DISPATCHER ==="
    )


def _build_prompt_and_files(
    messages: list[dict[str, Any]],
    tools: list[dict[str, Any]] | None,
    tool_choice: Any,
    tmp_dir: Path,
) -> tuple[str, list[str], set[str]]:
    """Convert OpenAI messages + tools into a structured Gemini Web prompt + attached files."""
    system_parts: list[str] = []
    convo_parts: list[str] = []
    image_paths: list[str] = []

    active_tools: list[dict[str, Any]] = []
    allowed_names: set[str] = set()
    if tools and tool_choice != "none":
        for t in tools:
            if not isinstance(t, dict):
                continue
            fn = t.get("function") if t.get("type") == "function" else t
            if isinstance(fn, dict) and fn.get("name"):
                active_tools.append(t)
                allowed_names.add(str(fn["name"]).strip())

    # Map tool_call_id -> name for clearer tool_result labels
    call_id_to_name: dict[str, str] = {}

    for msg in messages:
        if not isinstance(msg, dict):
            continue
        role = str(msg.get("role") or "user").strip().lower()
        txt = _extract_text_and_images(msg.get("content"), tmp_dir, image_paths)

        if role in ("system", "developer"):
            if txt:
                system_parts.append(txt)
            continue

        if role == "assistant":
            tcs = msg.get("tool_calls") or []
            if txt.strip() == _BOILERPLATE_GREETING and not tcs:
                continue
            blocks: list[str] = []
            if txt:
                blocks.append(txt)
            if isinstance(tcs, list):
                for tc in tcs:
                    if not isinstance(tc, dict):
                        continue
                    tc_id = str(tc.get("id") or "").strip()
                    fn = tc.get("function") or {}
                    fn_name = str(fn.get("name") or "").strip()
                    raw_args = fn.get("arguments")
                    if tc_id and fn_name:
                        call_id_to_name[tc_id] = fn_name
                    try:
                        parsed_args = json.loads(raw_args) if isinstance(raw_args, str) else (raw_args or {})
                    except Exception:
                        parsed_args = {"_raw": raw_args}
                    payload = {"name": fn_name, "arguments": parsed_args}
                    blocks.append(f"<tool_call>{json.dumps(payload, ensure_ascii=False)}</tool_call>")
            if blocks:
                convo_parts.append("### ASSISTANT\n" + "\n".join(blocks))
            continue

        if role == "tool":
            tc_id = str(msg.get("tool_call_id") or "").strip()
            fn_name = str(msg.get("name") or call_id_to_name.get(tc_id) or "tool").strip()
            convo_parts.append(f'### TOOL_RESULT (name="{fn_name}")\n<tool_result name="{fn_name}">\n{txt}\n</tool_result>')
            continue

        # user (or fallback)
        if txt or image_paths:
            convo_parts.append(f"### USER\n{txt or '(attached image)'}")

    tool_inst = _format_tools_instruction(active_tools, tool_choice) if active_tools else ""

    sections: list[str] = []
    if system_parts:
        sections.append("=== SYSTEM CONTEXT ===\n" + "\n\n".join(system_parts))
    if convo_parts:
        if len(convo_parts) == 1 and not system_parts and not tool_inst and convo_parts[0].startswith("### USER\n"):
            sections.append(convo_parts[0][len("### USER\n") :])
        else:
            sections.append("=== CONVERSATION ===\n" + "\n\n".join(convo_parts))
    if tool_inst:
        sections.append(tool_inst)
    if convo_parts and (system_parts or tool_inst or len(convo_parts) > 1):
        tool_cue = (
            ' If you still need data, file inspection, or commands, output <tool_call>{"name": "...", "arguments": {...}}</tool_call> NOW. '
            "Otherwise give the final answer without <tool_call> tags."
            if active_tools
            else ""
        )
        sections.append(
            "=== YOUR NEXT ACTION ===\n"
            "Respond as ASSISTANT to the latest USER message or TOOL_RESULT above. "
            f"Do not repeat conversation headers.{tool_cue}"
        )

    return "\n\n".join(sections).strip(), image_paths, allowed_names


def _strip_code_fence(raw: str) -> str:
    s = raw.strip()
    if s.startswith("```"):
        s = re.sub(r"^```[a-zA-Z0-9_-]*\s*", "", s)
        s = re.sub(r"\s*```$", "", s)
    return s.strip()


def _parse_single_tool_json(raw_json: str, allowed_names: set[str]) -> tuple[dict[str, Any] | None, str | None]:
    cleaned = _strip_code_fence(raw_json)
    try:
        obj = json.loads(cleaned)
    except Exception as exc:
        # Try extracting first {...} object
        start = cleaned.find("{")
        end = cleaned.rfind("}")
        if start != -1 and end > start:
            try:
                obj = json.loads(cleaned[start : end + 1])
            except Exception:
                return None, f"Invalid JSON inside <tool_call>: {exc}"
        else:
            return None, f"Invalid JSON inside <tool_call>: {exc}"

    if not isinstance(obj, dict):
        return None, "Tool call JSON must be an object"

    name = str(obj.get("name") or "").strip()
    if not name:
        return None, "Missing 'name' field in tool call"
    if allowed_names and name not in allowed_names:
        return None, f"Unknown tool '{name}'. Allowed: {', '.join(sorted(allowed_names))}"

    args = obj.get("arguments")
    if args is None:
        args = obj.get("parameters") or {}
    if isinstance(args, str):
        try:
            args = json.loads(args)
        except Exception:
            args = {}
    if not isinstance(args, dict):
        return None, f"Tool '{name}' arguments must be a JSON object"

    return {
        "id": f"call_{uuid.uuid4().hex[:16]}",
        "type": "function",
        "function": {
            "name": name,
            "arguments": json.dumps(args, ensure_ascii=False),
        },
    }, None


def parse_tool_calls(
    text: str,
    allowed_names: set[str],
    tool_choice: Any = None,
) -> tuple[str, list[dict[str, Any]], list[str]]:
    """Extract OpenAI tool_calls and clean visible text from model output."""
    if not allowed_names:
        return text, [], []

    raw_blocks = _TOOL_CALL_RE.findall(text)
    cleaned_text = _TOOL_CALL_RE.sub("", text)

    if not raw_blocks:
        unclosed = _UNCLOSED_TOOL_CALL_RE.search(text)
        if unclosed:
            raw_blocks = [unclosed.group(1)]
            cleaned_text = text[: unclosed.start()]

    # Fallback: if tool_choice forced a call and model returned raw JSON without XML wrapper
    if not raw_blocks and (tool_choice == "required" or isinstance(tool_choice, dict)):
        stripped = _strip_code_fence(text)
        if stripped.startswith("{") and stripped.endswith("}"):
            raw_blocks = [stripped]
            cleaned_text = ""

    tool_calls: list[dict[str, Any]] = []
    errors: list[str] = []
    for block in raw_blocks:
        tc, err = _parse_single_tool_json(block, allowed_names)
        if tc is not None:
            tool_calls.append(tc)
        elif err:
            errors.append(err)

    return re.sub(r"```[a-zA-Z0-9_-]*\s*```", "", cleaned_text).strip(), tool_calls, errors


def _estimate_tokens(text: str) -> int:
    if not text:
        return 0
    return max(1, len(text) // 4)


def _check_auth(request: Request) -> JSONResponse | None:
    if not PROXY_API_KEY:
        return None
    auth = request.headers.get("authorization", "")
    token = auth[7:].strip() if auth.lower().startswith("bearer ") else ""
    if token != PROXY_API_KEY:
        return JSONResponse(
            {"error": {"message": "Unauthorized", "type": "authentication_error", "code": "invalid_api_key"}},
            status_code=401,
        )
    return None


async def health(request: Request) -> JSONResponse:
    accounts = [a.account_id for a in list_accounts(include_unconfigured=False)]
    return JSONResponse({"ok": True, "service": "gemini-web-proxy", "accounts": accounts})


async def list_models(request: Request) -> JSONResponse:
    err = _check_auth(request)
    if err:
        return err
    accounts = list_accounts(include_unconfigured=False)
    now = int(time.time())
    data: list[dict[str, Any]] = []
    for acc in accounts:
        prefix = "gemini-web-" if acc.account_id == "acc1" else f"gemini-web-{acc.account_id}-"
        for m in KNOWN_MODELS:
            data.append(
                {
                    "id": f"{prefix}{m['slug']}",
                    "object": "model",
                    "created": now,
                    "owned_by": f"google-gemini-web-{acc.account_id}",
                    "account": acc.account_id,
                    "account_label": acc.label,
                    "web_model": m["web_model"],
                    "supports_tools": True,
                    "supports_vision": True,
                }
            )
    return JSONResponse({"object": "list", "data": data})


async def get_status(request: Request) -> JSONResponse:
    err = _check_auth(request)
    if err:
        return err
    qp = request.query_params
    reload_flag = qp.get("reload", "").lower() in ("1", "true", "yes")
    allow_refresh = qp.get("auto_refresh", "0").lower() in ("1", "true", "yes")
    account = qp.get("account", "all")
    res = await _get_manager().status(
        force_reload=reload_flag,
        allow_browser_refresh=allow_refresh,
        account=account,
    )
    return JSONResponse(res, status_code=200 if res.get("ok") else 503)


async def refresh_cookies_endpoint(request: Request) -> JSONResponse:
    err = _check_auth(request)
    if err:
        return err
    try:
        body = await request.json()
    except Exception:
        body = {}
    force = bool(body.get("force", True))
    account = str(body.get("account") or "all")
    reason = str(body.get("reason") or "proxy")
    res = await _get_manager().refresh_cookies(force=force, reason=reason, account=account)
    return JSONResponse(res, status_code=200 if res.get("ok") else 500)


async def chat_completions(request: Request) -> Any:
    err = _check_auth(request)
    if err:
        return err

    try:
        body = await request.json()
    except Exception:
        return JSONResponse(
            {"error": {"message": "Invalid JSON body", "type": "invalid_request_error"}},
            status_code=400,
        )

    messages = body.get("messages")
    if not isinstance(messages, list) or not messages:
        return JSONResponse(
            {"error": {"message": "messages must be a non-empty array", "type": "invalid_request_error"}},
            status_code=400,
        )

    raw_model = str(body.get("model") or "gemini-web-auto")
    explicit_account = body.get("account") or request.headers.get("x-gemini-account")
    account_id, web_model = _resolve_model_and_account(raw_model, explicit_account)

    tools = body.get("tools") if isinstance(body.get("tools"), list) else []
    tool_choice = body.get("tool_choice", "auto")
    stream = bool(body.get("stream", False))
    stream_options = body.get("stream_options") if isinstance(body.get("stream_options"), dict) else {}
    include_usage = bool(stream_options.get("include_usage", False))
    temporary = bool(body.get("temporary", DEFAULT_TEMPORARY))
    extended_thinking = bool(body.get("extended_thinking", False))

    mgr = _get_manager()
    completion_id = f"chatcmpl-{uuid.uuid4().hex[:20]}"
    created_ts = int(time.time())

    with tempfile.TemporaryDirectory(prefix="gwproxy_") as tmp_str:
        prompt, image_paths, allowed_names = _build_prompt_and_files(
            messages=messages,
            tools=tools,
            tool_choice=tool_choice,
            tmp_dir=Path(tmp_str),
        )
        if not prompt and not image_paths:
            return JSONResponse(
                {"error": {"message": "No usable prompt content", "type": "invalid_request_error"}},
                status_code=400,
            )

        try:
            res = await mgr.ask(
                prompt=prompt,
                model=web_model,
                session_id="",
                temporary=temporary,
                extended_thinking=extended_thinking,
                account=account_id,
                files=image_paths or None,
            )
        except Exception as exc:
            msg = str(exc)
            low_msg = msg.lower()
            if any(k in low_msg for k in ("unauthenticated", "1016", "expired", "__secure-1psid")):
                status_code = 401
            elif isinstance(exc, TimeoutError) or "timed out" in low_msg:
                status_code = 504
            else:
                status_code = 502
            return JSONResponse(
                {"error": {"message": msg, "type": "gemini_web_error", "account": account_id}},
                status_code=status_code,
            )

        raw_text = str(res.get("text") or "")
        thoughts = str(res.get("thoughts") or "")
        visible_text, tool_calls, parse_errors = parse_tool_calls(raw_text, allowed_names, tool_choice)

        # Auto-nudge once if Gemini attempted a tool call badly OR wrongly claimed it lacks tool access / quota
        needs_nudge = bool(
            allowed_names
            and not tool_calls
            and (parse_errors or tool_choice == "required" or _REFUSAL_RE.search(raw_text))
        )
        if needs_nudge and not await request.is_disconnected():
            err_hint = (
                "; ".join(parse_errors)
                if parse_errors
                else "You falsely claimed tool access/quota is unavailable or refused to run commands. Remember: the host client executes <tool_call> locally for you with NO per-turn quota!"
            )
            nudge_prompt = (
                f"{prompt}\n\n"
                f"### PREVIOUS INVALID RESPONSE (DO NOT REPEAT THIS)\n{raw_text[:1200]}\n\n"
                f"=== CORRECTION REQUIRED ===\n"
                f"Reason: {err_hint}\n"
                f"Emit valid <tool_call>{{\"name\": \"...\", \"arguments\": {{...}}}}</tool_call> right now "
                f"using one of [{', '.join(sorted(allowed_names))}] to complete the user's request."
            )
            try:
                retry_res = await mgr.ask(
                    prompt=nudge_prompt,
                    model=web_model,
                    session_id="",
                    temporary=True,
                    extended_thinking=extended_thinking,
                    account=account_id,
                    request_timeout=70.0,
                )
                retry_text = str(retry_res.get("text") or "")
                v2, tc2, _ = parse_tool_calls(retry_text, allowed_names, tool_choice)
                if tc2 or not parse_errors:
                    raw_text = retry_text
                    visible_text = v2
                    tool_calls = tc2
                    if retry_res.get("thoughts"):
                        thoughts = str(retry_res["thoughts"])
            except Exception:
                pass

    prompt_tokens = _estimate_tokens(prompt)
    completion_tokens = _estimate_tokens(raw_text) + _estimate_tokens(thoughts)
    usage = {
        "prompt_tokens": prompt_tokens,
        "completion_tokens": completion_tokens,
        "total_tokens": prompt_tokens + completion_tokens,
    }
    finish_reason = "tool_calls" if tool_calls else "stop"

    if not stream:
        msg_obj: dict[str, Any] = {
            "role": "assistant",
            "content": visible_text if visible_text else (None if tool_calls else ""),
        }
        if thoughts:
            msg_obj["reasoning_content"] = thoughts
        if tool_calls:
            msg_obj["tool_calls"] = tool_calls

        return JSONResponse(
            {
                "id": completion_id,
                "object": "chat.completion",
                "created": created_ts,
                "model": raw_model,
                "account": account_id,
                "choices": [{"index": 0, "message": msg_obj, "finish_reason": finish_reason}],
                "usage": usage,
            }
        )

    async def event_stream():
        def chunk_line(delta: dict[str, Any], fin: str | None = None, with_usage: bool = False) -> bytes:
            payload: dict[str, Any] = {
                "id": completion_id,
                "object": "chat.completion.chunk",
                "created": created_ts,
                "model": raw_model,
                "choices": [{"index": 0, "delta": delta, "finish_reason": fin}],
            }
            if with_usage:
                payload["usage"] = usage
            return f"data: {json.dumps(payload, ensure_ascii=False)}\n\n".encode("utf-8")

        yield chunk_line({"role": "assistant"})

        if thoughts:
            yield chunk_line({"reasoning_content": thoughts})

        if visible_text:
            step = 180
            for idx in range(0, len(visible_text), step):
                yield chunk_line({"content": visible_text[idx : idx + step]})

        if tool_calls:
            delta_tcs = [
                {
                    "index": idx,
                    "id": tc["id"],
                    "type": "function",
                    "function": {
                        "name": tc["function"]["name"],
                        "arguments": tc["function"]["arguments"],
                    },
                }
                for idx, tc in enumerate(tool_calls)
            ]
            yield chunk_line({"tool_calls": delta_tcs})

        yield chunk_line({}, fin=finish_reason, with_usage=include_usage)
        yield b"data: [DONE]\n\n"

    return StreamingResponse(
        event_stream(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )


@asynccontextmanager
async def lifespan(_app: Starlette):
    global _manager
    _manager = GeminiWebManager()
    try:
        yield
    finally:
        if _manager is not None:
            await _manager.close()
            _manager = None


app = Starlette(
    routes=[
        Route("/health", health, methods=["GET"]),
        Route("/v1/models", list_models, methods=["GET"]),
        Route("/v1/status", get_status, methods=["GET"]),
        Route("/v1/cookies/refresh", refresh_cookies_endpoint, methods=["POST"]),
        Route("/v1/chat/completions", chat_completions, methods=["POST"]),
    ],
    lifespan=lifespan,
)


def run_proxy_server(host: str = DEFAULT_HOST, port: int = DEFAULT_PORT) -> None:
    logger.info(f"Starting Gemini Web OpenAI Proxy on http://{host}:{port}")
    uvicorn.run(app, host=host, port=port, log_level="warning")


def main() -> int:
    parser = argparse.ArgumentParser(description="OpenAI-compatible proxy for Gemini Web")
    parser.add_argument("--host", default=DEFAULT_HOST)
    parser.add_argument("--port", type=int, default=DEFAULT_PORT)
    args = parser.parse_args()
    run_proxy_server(host=args.host, port=args.port)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
