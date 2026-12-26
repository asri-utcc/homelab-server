#!/home/dev/projects/homelab-server/gemini-web-mcp/.venv/bin/python
"""OpenAI-compatible HTTP proxy (/v1/chat/completions, /v1/models) over GeminiWebManager."""

from __future__ import annotations

import argparse
import asyncio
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
# Stateless turns with the Honest External-Orchestrator prompt are faster and avoid
# gemini_webapi ChatSession.send_message_stream metadata hangs on turn 2+; opt-in via env.
STATEFUL_RUNS_ENABLED = os.environ.get("GEMINI_WEB_STATEFUL_RUNS", "0").lower() in ("1", "true", "yes")
RUN_SESSION_TTL_SEC = 900.0

KNOWN_MODELS: list[dict[str, str]] = [
    {"slug": "auto", "web_model": "auto", "label": "Auto"},
    {"slug": "hydrogen", "web_model": "56fdd199312815e2", "label": "Gemini 4 Helium/Hydrogen"},
    {"slug": "neon", "web_model": "e6fa609c3fa255c0", "label": "Gemini Neon"},
    {"slug": "carbon", "web_model": "gemini-carbon", "label": "Gemini Carbon"},
]
SLUG_TO_WEB_MODEL = {
    **{m["slug"]: m["web_model"] for m in KNOWN_MODELS},
    "helium": "56fdd199312815e2",
    "flash": "56fdd199312815e2",
    "fast": "56fdd199312815e2",
    "thinking": "e6fa609c3fa255c0",
}

_manager: GeminiWebManager | None = None
_run_sessions: dict[str, dict[str, Any]] = {}

_TOOL_CALL_RE = re.compile(
    r"<(?:tool_call|function_call|tool_use)\b[^>]*>\s*([\s\S]*?)\s*</(?:tool_call|function_call|tool_use)>",
    re.IGNORECASE,
)
_UNCLOSED_TOOL_CALL_RE = re.compile(
    r"<(?:tool_call|function_call|tool_use)\b[^>]*>\s*([\{\[][\s\S]*)\s*$",
    re.IGNORECASE,
)
_FENCED_JSON_RE = re.compile(r"```(?:json|tool_call)?\s*\n?(\{[\s\S]*?\})\s*```", re.IGNORECASE)

# Gemini Web automatically converts bare URLs into Markdown links like
# [https://example.com](https://example.com) even inside JSON tool arguments!
_AUTO_LINK_URL_RE = re.compile(
    r"\[((?:https?://|www\.)[^\]\s]+)\]\((https?://[^\)\s]+)\)",
    re.IGNORECASE,
)

_REFUSAL_RE = re.compile(
    r"(cannot access|don't have access|do not have access|unable to execute|no terminal|cannot run commands|"
    r"cannot use tools|unable to use tools|tool(?:s|\s*calls?)?\s*(?:quota|limit|cap|exhausted)|"
    r"ไม่สามารถเข้าถึง|ไม่สามารถรันคำสั่ง|ไม่สามารถเรียกใช้(?:เครื่องมือ|คำสั่ง|[\s]*tool)|"
    r"ไม่สามารถใช้เครื่องมือ|ถูกจำกัด|จำกัดสิทธิ์|ระบบจำกัด|เปิดสิทธิ์การใช้|ไม่มีสิทธิ์|ปิดกั้นการเรียกใช้|"
    r"โควต[า้](?:การเรียกใช้|การใช้|[\s]*(?:เครื่องมือ|คำสั่ง|tool))?[\s\S]{0,40}(?:หมด|เต็ม|ไม่พอ|ครบ)|"
    r"จำนวนการเรียกใช้(?:เครื่องมือ|คำสั่ง|[\s]*tool)[\s\S]{0,40}(?:ครบกำหนด|หมด|เต็ม|เกิน)|"
    r"(?:เครื่องมือ|tool\s*calls?)[\s\S]{0,40}(?:หมดลง|ครบกำหนด|ไม่ทำงาน|ใช้งานไม่ได้|เหลือ\s*0\s*รอบ))",
    re.IGNORECASE,
)

_PREMATURE_BAILOUT_RE = re.compile(
    r"(?:พิมพ์(?:คำว่า|บอก|ข้อความ)?[\s\S]{0,50}(?:อีกครั้ง|มาใหม่|ซ้ำ)[\s\S]{0,80}(?:เดี๋ยว|เทิร์นหน้า|รอบหน้า|จะรัน|จะยิงคำสั่ง|จะเปิด|จะแคป)|"
    r"เดี๋ยว(?:ใน)?(?:เทิร์นหน้า|รอบหน้า)[\s\S]{0,60}(?:จะรัน|จะยิงคำสั่ง|จะเปิด|จะแคป|จะส่งคำสั่ง|จะไม่เสียเวลา)|"
    r"ยังไม่ได้รันคำสั่ง[\s\S]{0,80}(?:พิมพ์|รอบหน้า|เทิร์นหน้า|อีกครั้ง)|"
    r"เมื่อระบบคืนโควต[า้])",
    re.IGNORECASE,
)

_CANNED_ERROR_RE = re.compile(
    r"^\s*(?:I(?:'m| am) having a hard time fulfilling your request|"
    r"I encountered an error doing what you asked|"
    r"Something went wrong|"
    r"There was a problem generating your response|"
    r"I(?:'m| am) (?:just )?a (?:language model|text-based AI)[\s\S]{0,80}(?:can't|cannot|outside of my capabilities)|"
    r"ฉันไม่สามารถช่วยในเรื่องนี้ได้เพราะเป็นเพียงโมเดลภาษา|"
    r"ฉันเป็น(?:แค่|เพียง)โมเดลภาษา|"
    r"ฉันเป็น\s*(?:แค่|เพียง)?\s*(?:AI|เอไอ)[\s\S]{0,90}(?:ช่วย(?:คุณ)?(?:ใน)?เรื่องนี้ไม่ได้|ให้ความช่วยเหลือ(?:ใน)?เรื่องนี้ไม่ได้|ไม่สามารถช่วย)|"
    r"ฉันได้รับการออกแบบมาเพื่อประมวลผลและเขียนข้อความเท่านั้น|"
    r"ขออภัย\s*(?:ฉัน|ระบบ)?พบข้อผิดพลาดในการดำเนินการ)",
    re.IGNORECASE,
)

_ROUTER_BANNER_RE = re.compile(r"^\s*>\s*🧠\s*Auto\s*→[^\n]*(?:\n|$)", re.MULTILINE)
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


def _prune_stale_run_sessions() -> None:
    now = time.time()
    stale = [k for k, v in _run_sessions.items() if (now - float(v.get("last_used") or 0)) > RUN_SESSION_TTL_SEC]
    for k in stale:
        _run_sessions.pop(k, None)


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


def _clean_history_assistant_text(txt: str) -> str:
    """Strip Auto-Router banners and skip historical refusal messages so they never poison new turns."""
    cleaned = _ROUTER_BANNER_RE.sub("", txt or "").strip()
    if not cleaned or cleaned == _BOILERPLATE_GREETING:
        return ""
    # Do not feed previous false tool-refusal or premature-bailout messages back as in-context examples
    if len(cleaned) < 1200 and (_REFUSAL_RE.search(cleaned) or _PREMATURE_BAILOUT_RE.search(cleaned)):
        return ""
    return cleaned


def _format_tools_instruction(tools: list[dict[str, Any]], tool_choice: Any) -> str:
    """Build a calm, honest, positive External-Orchestrator tool-calling protocol.

    Avoids negative/pink-elephant wording so Gemini Web treats <tool_call> as a clean
    structured-output format for the user's local orchestrator rather than roleplay.
    """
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
        specs.append(f"- {name}: {desc}\n  schema: {json.dumps(params, ensure_ascii=False)}")

    if not specs:
        return ""

    choice_rule = (
        "Emit <tool_call> whenever you need external data, file reads/edits, browser captures, or commands. "
        "Only after ALL requested work is completed and verified, write your final answer WITHOUT any <tool_call> tags."
    )
    if tool_choice == "required":
        choice_rule = "Emit at least one <tool_call> block in your very next response."
    elif isinstance(tool_choice, dict):
        fn_obj = tool_choice.get("function") or {}
        forced_name = str(fn_obj.get("name") or "").strip()
        if forced_name:
            choice_rule = f'Emit <tool_call> for "{forced_name}" in your very next response.'

    return (
        "=== HOST TOOL DISPATCHER ===\n"
        "Architecture: You are the reasoning engine connected to the user's local orchestrator (`lab-dashboard`).\n"
        "You only generate text — you do NOT run commands directly. Whenever an action is needed, emit a structured "
        "JSON request wrapped in <tool_call>...</tool_call>. The local orchestrator parses your text, executes the tool "
        "on the user's Homelab Linux machine, and returns <tool_result> in the next turn. This loop runs continuously "
        "across up to 60 steps until the entire task is done.\n\n"
        "Available bridge tools:\n"
        + "\n".join(specs)
        + "\n\n"
        "OUTPUT FORMAT RULES:\n"
        "1. To invoke a tool, output ONLY one or more XML blocks in this exact format:\n"
        '   <tool_call>{"name": "<tool_name>", "arguments": {<json_args>}}</tool_call>\n'
        "2. Inside <tool_call>...</tool_call>, put ONLY a valid JSON object with keys \"name\" and \"arguments\" "
        "(no markdown code fences, no comments, no trailing commas).\n"
        "3. Write plain raw URLs (e.g. https://example.com) inside JSON strings — NEVER wrap URLs as Markdown links [url](url).\n"
        f"4. Allowed tool names: {', '.join(tool_names)}.\n"
        "5. Batch independent read/search/command calls as multiple <tool_call> blocks in one turn to work faster.\n"
        "6. After outputting <tool_call>, stop immediately and wait for <tool_result>. Keep continuing across turns "
        "until every part of the user's request is finished and verified — never stop midway to ask the user to type another prompt.\n"
        f"7. {choice_rule}\n"
        "=== END HOST TOOL DISPATCHER ==="
    )


def _extract_active_tools(
    tools: list[dict[str, Any]] | None,
    tool_choice: Any,
) -> tuple[list[dict[str, Any]], set[str]]:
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
    return active_tools, allowed_names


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

    active_tools, allowed_names = _extract_active_tools(tools, tool_choice)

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
            cleaned_txt = _clean_history_assistant_text(txt) if not tcs else _ROUTER_BANNER_RE.sub("", txt or "").strip()
            blocks: list[str] = []
            if cleaned_txt:
                blocks.append(cleaned_txt)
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
            ' If more actions, file reads/edits, commands, or verification are needed, emit <tool_call>{"name": "...", "arguments": {...}}</tool_call> NOW. '
            "Otherwise write the final answer to the user without <tool_call> tags."
            if active_tools
            else ""
        )
        sections.append(
            "=== YOUR NEXT ACTION ===\n"
            "Respond as ASSISTANT to the latest USER message or TOOL_RESULT above. "
            f"Do not repeat conversation headers.{tool_cue}"
        )

    return "\n\n".join(sections).strip(), image_paths, allowed_names


def _build_delta_prompt_and_files(
    new_messages: list[dict[str, Any]],
    allowed_names: set[str],
    step_num: int,
    tmp_dir: Path,
) -> tuple[str, list[str]]:
    """Build a compact continuation message for an active stateful ChatSession."""
    parts: list[str] = []
    image_paths: list[str] = []

    for msg in new_messages:
        if not isinstance(msg, dict):
            continue
        role = str(msg.get("role") or "").strip().lower()
        if role == "assistant":
            # The ChatSession already contains the assistant's own previous turn
            continue
        txt = _extract_text_and_images(msg.get("content"), tmp_dir, image_paths)
        if role == "tool":
            fn_name = str(msg.get("name") or "tool").strip()
            parts.append(f'<tool_result name="{fn_name}">\n{txt}\n</tool_result>')
        elif role == "user":
            if txt:
                parts.append(txt)
            elif image_paths:
                parts.append("(Attached image from tool/user for visual inspection)")

    if not parts:
        return "", image_paths

    header = f"[Orchestrator Step {step_num}/60 Output]"
    if allowed_names:
        footer = (
            'Continue the task: if more actions, commands, captures, or verification are still needed, '
            'emit the next <tool_call>{"name": "...", "arguments": {...}}</tool_call> right now '
            "(use plain raw URLs, not Markdown links). "
            "Only if EVERY part of the user's request is completely finished and verified, write your final answer without <tool_call> tags."
        )
    else:
        footer = "Summarize the completed results clearly for the user."

    return f"{header}\n\n" + "\n\n".join(parts) + f"\n\n{footer}", image_paths


def _strip_code_fence(raw: str) -> str:
    s = raw.strip()
    if s.startswith("```"):
        s = re.sub(r"^```[a-zA-Z0-9_-]*\s*", "", s)
        s = re.sub(r"\s*```$", "", s)
    return s.strip()


def _unlinkify_markdown_urls(text: str) -> str:
    """Undo Gemini Web's auto-linkification `[https://foo](https://foo)` inside tool arguments.

    Preserves legitimate Markdown links whose label differs from the URL (e.g. `[docs](https://...)`).
    """
    if "](" not in text:
        return text

    def _repl(match: re.Match[str]) -> str:
        label = match.group(1).strip()
        href = match.group(2).strip()
        norm_label = label.lower().rstrip("/")
        norm_href = href.lower().rstrip("/")
        if norm_label == norm_href or norm_href == f"https://{norm_label}" or norm_href == f"http://{norm_label}":
            return href
        # Also handle truncated display URLs like [https://example.com/...](https://example.com/full)
        if norm_label.startswith(("http://", "https://", "www.")) and norm_label.rstrip(".") in norm_href:
            return href
        return match.group(0)

    return _AUTO_LINK_URL_RE.sub(_repl, text)


def _sanitize_tool_args(obj: Any) -> Any:
    if isinstance(obj, str):
        return _unlinkify_markdown_urls(obj)
    if isinstance(obj, list):
        return [_sanitize_tool_args(x) for x in obj]
    if isinstance(obj, dict):
        return {k: _sanitize_tool_args(v) for k, v in obj.items()}
    return obj


def _try_parse_json_objects(raw: str) -> tuple[list[dict[str, Any]], str | None]:
    """Parse one or more JSON objects (or an array of objects) from a <tool_call> body."""
    cleaned = _strip_code_fence(raw)
    # Repair trailing commas before } or ]
    repaired = re.sub(r",\s*([\}\]])", r"\1", cleaned)

    for candidate in (cleaned, repaired):
        try:
            parsed = json.loads(candidate)
            if isinstance(parsed, dict):
                return [parsed], None
            if isinstance(parsed, list):
                objs = [x for x in parsed if isinstance(x, dict)]
                if objs:
                    return objs, None
        except Exception:
            pass

    # Fallback: use raw_decode to extract one or more sequential JSON objects
    decoder = json.JSONDecoder()
    objs: list[dict[str, Any]] = []
    idx = 0
    src = repaired
    while idx < len(src):
        brace = src.find("{", idx)
        if brace == -1:
            break
        try:
            val, end_idx = decoder.raw_decode(src, brace)
            if isinstance(val, dict):
                objs.append(val)
            idx = end_idx
        except Exception:
            idx = brace + 1

    if objs:
        return objs, None
    return [], f"Invalid JSON inside <tool_call>: {cleaned[:120]}"


def _normalize_tool_object(obj: dict[str, Any], allowed_names: set[str]) -> tuple[dict[str, Any] | None, str | None]:
    name = str(obj.get("name") or obj.get("tool") or obj.get("function") or "").strip()
    if isinstance(obj.get("function"), dict):
        fn_d = obj["function"]
        name = str(fn_d.get("name") or name).strip()
        if "arguments" not in obj and "arguments" in fn_d:
            obj = {**obj, "arguments": fn_d["arguments"]}
    if not name:
        return None, "Missing 'name' field in tool call"
    if allowed_names and name not in allowed_names:
        return None, f"Unknown tool '{name}'. Allowed: {', '.join(sorted(allowed_names))}"

    args = obj.get("arguments")
    if args is None:
        args = obj.get("parameters")
    if args is None:
        args = obj.get("args")
    if args is None:
        args = obj.get("input")
    if args is None:
        args = {}
    if isinstance(args, str):
        try:
            args = json.loads(args)
        except Exception:
            args = {}
    if not isinstance(args, dict):
        return None, f"Tool '{name}' arguments must be a JSON object"

    args = _sanitize_tool_args(args)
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

    # Fallback: model emitted a fenced JSON block with {"name": "<allowed_tool>", "arguments": ...}
    if not raw_blocks:
        fenced_matches = list(_FENCED_JSON_RE.finditer(text))
        matched_spans: list[tuple[int, int]] = []
        for m in fenced_matches:
            objs, _ = _try_parse_json_objects(m.group(1))
            if objs and all(
                str(o.get("name") or o.get("tool") or "").strip() in allowed_names
                for o in objs
            ):
                raw_blocks.append(m.group(1))
                matched_spans.append(m.span())
        if matched_spans:
            parts: list[str] = []
            prev = 0
            for s, e in matched_spans:
                parts.append(text[prev:s])
                prev = e
            parts.append(text[prev:])
            cleaned_text = "".join(parts)

    # Fallback: raw JSON without XML wrapper (when forced OR when whole response is a valid tool JSON)
    if not raw_blocks:
        stripped = _strip_code_fence(text)
        if stripped.startswith("{") and stripped.endswith("}"):
            objs, _ = _try_parse_json_objects(stripped)
            if objs and (
                tool_choice == "required"
                or isinstance(tool_choice, dict)
                or all(str(o.get("name") or o.get("tool") or "").strip() in allowed_names for o in objs)
            ):
                raw_blocks = [stripped]
                cleaned_text = ""

    tool_calls: list[dict[str, Any]] = []
    errors: list[str] = []
    for block in raw_blocks:
        objs, parse_err = _try_parse_json_objects(block)
        if parse_err:
            errors.append(parse_err)
            continue
        for obj in objs:
            tc, err = _normalize_tool_object(obj, allowed_names)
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


async def cleanup_session_endpoint(request: Request) -> JSONResponse:
    err = _check_auth(request)
    if err:
        return err
    try:
        body = await request.json()
    except Exception:
        body = {}
    run_id = str(body.get("agent_run_id") or body.get("session_id") or "").strip()
    account = str(body.get("account") or "").strip()
    state = _run_sessions.pop(run_id, None) if run_id else None
    target_sid = (state or {}).get("session_id") or (f"run_{run_id}" if run_id else "")
    target_acc = account or (state or {}).get("account_id") or "acc1"
    if not target_sid:
        return JSONResponse({"ok": True, "removed": False})
    res = await _get_manager().cleanup_session(session_id=target_sid, account=target_acc, delete_remote=True)
    return JSONResponse(res)


def _needs_recovery(
    raw_text: str,
    allowed_names: set[str],
    tool_calls: list[dict[str, Any]],
    parse_errors: list[str],
    tool_choice: Any,
    has_prior_tools: bool,
) -> tuple[str | None, str]:
    """Return (reason_code, hint) if the Gemini Web response should be retried before returning."""
    if _CANNED_ERROR_RE.search(raw_text or ""):
        return "canned_error", "Google Gemini Web returned a transient canned error."
    if not allowed_names or tool_calls:
        return None, ""
    if parse_errors:
        return "parse_error", "; ".join(parse_errors)
    if tool_choice == "required" or isinstance(tool_choice, dict):
        return "required_tool", "A tool call is required for this step."
    if _REFUSAL_RE.search(raw_text or ""):
        return (
            "refusal",
            "You refused or claimed tool execution/quota is unavailable. Remember: you only output structured JSON "
            "<tool_call> text and the local orchestrator executes it for you across up to 60 steps.",
        )
    if has_prior_tools and _PREMATURE_BAILOUT_RE.search(raw_text or ""):
        return (
            "premature_bailout",
            "You stopped midway and asked the user to send another prompt to continue. Do NOT stop early — "
            "emit the next <tool_call> right now to finish the task automatically.",
        )
    return None, ""


async def _execute_completion_turn(
    *,
    mgr: GeminiWebManager,
    messages: list[dict[str, Any]],
    tools: list[dict[str, Any]],
    tool_choice: Any,
    account_id: str,
    web_model: str,
    temporary: bool,
    extended_thinking: bool,
    agent_run_id: str,
    on_thought_delta: Any = None,
) -> dict[str, Any]:
    """Run one OpenAI completion turn (stateful ChatSession when agent_run_id is active, with recovery)."""
    _prune_stale_run_sessions()
    active_tools, allowed_names = _extract_active_tools(tools, tool_choice)
    has_prior_tools = any(isinstance(m, dict) and m.get("role") == "tool" for m in messages)

    with tempfile.TemporaryDirectory(prefix="gwproxy_") as tmp_str:
        tmp_dir = Path(tmp_str)
        full_prompt, full_images, allowed_names = _build_prompt_and_files(
            messages=messages,
            tools=tools,
            tool_choice=tool_choice,
            tmp_dir=tmp_dir,
        )
        if not full_prompt and not full_images:
            raise ValueError("No usable prompt content")

        use_stateful = bool(STATEFUL_RUNS_ENABLED and agent_run_id)
        run_state = _run_sessions.get(agent_run_id) if use_stateful else None
        # If Turn 1 auto-fell back from a stalled pinned model (e.g. hydrogen -> auto), keep using the working model for subsequent steps in the same run
        effective_web_model = str((run_state or {}).get("effective_model") or web_model)
        can_delta = bool(
            run_state
            and run_state.get("account_id") == account_id
            and run_state.get("requested_model") == web_model
            and int(run_state.get("msg_count") or 0) > 0
            and len(messages) > int(run_state.get("msg_count") or 0)
        )

        prompt_to_send = full_prompt
        files_to_send = full_images
        session_id = ""
        ephemeral = False
        effective_temporary = temporary

        if use_stateful:
            session_id = f"run_{agent_run_id}"
            ephemeral = True
            # Stateful multi-turn ChatSession requires temporary=False; we auto-delete the chat on cleanup
            effective_temporary = False
            if can_delta and run_state is not None:
                prev_cnt = int(run_state["msg_count"])
                step_num = int(run_state.get("steps") or 1) + 1
                delta_prompt, delta_images = _build_delta_prompt_and_files(
                    new_messages=messages[prev_cnt:],
                    allowed_names=allowed_names,
                    step_num=step_num,
                    tmp_dir=tmp_dir,
                )
                if delta_prompt:
                    prompt_to_send = delta_prompt
                    files_to_send = delta_images

        async def _call_gemini(
            p_text: str,
            p_model: str,
            p_sid: str,
            p_temp: bool,
            p_ephemeral: bool,
            p_files: list[str],
            p_timeout: float | None = None,
        ) -> dict[str, Any]:
            return await mgr.ask(
                prompt=p_text,
                model=p_model,
                session_id=p_sid,
                temporary=p_temp,
                extended_thinking=extended_thinking,
                account=account_id,
                files=p_files or None,
                request_timeout=p_timeout,
                ephemeral=p_ephemeral,
                on_thought_delta=on_thought_delta,
            )

        res: dict[str, Any] | None = None
        stateful_broken = False
        try:
            res = await _call_gemini(
                prompt_to_send,
                effective_web_model,
                session_id,
                effective_temporary,
                ephemeral,
                files_to_send,
            )
        except Exception as exc:
            # If a stateful delta turn failed (non-auth), drop the session and retry stateless once
            if use_stateful and can_delta and not any(
                k in str(exc).lower() for k in ("unauthenticated", "1016", "expired", "__secure-1psid")
            ):
                stateful_broken = True
                _run_sessions.pop(agent_run_id, None)
                try:
                    await mgr.cleanup_session(session_id=session_id, account=account_id, delete_remote=True)
                except Exception:
                    pass
                res = await _call_gemini(
                    full_prompt,
                    web_model,
                    "",
                    True,
                    False,
                    full_images,
                    p_timeout=85.0,
                )
            else:
                raise

        raw_text = str((res or {}).get("text") or "")
        thoughts = str((res or {}).get("thoughts") or "")
        visible_text, tool_calls, parse_errors = parse_tool_calls(raw_text, allowed_names, tool_choice)

        # Up to 2 automatic recovery retries (canned Google errors, false refusals, premature bailouts, parse errors)
        for retry_idx in range(2):
            reason_code, err_hint = _needs_recovery(
                raw_text=raw_text,
                allowed_names=allowed_names,
                tool_calls=tool_calls,
                parse_errors=parse_errors,
                tool_choice=tool_choice,
                has_prior_tools=has_prior_tools,
            )
            if not reason_code:
                break

            logger.warning(
                f"[openai_proxy] Recovery retry #{retry_idx + 1} for {account_id}/{web_model}: reason={reason_code}"
            )
            # Invalidate stateful session if it produced a canned error or refusal
            if use_stateful and not stateful_broken:
                stateful_broken = True
                _run_sessions.pop(agent_run_id, None)
                try:
                    await mgr.cleanup_session(session_id=session_id, account=account_id, delete_remote=True)
                except Exception:
                    pass

            if reason_code == "canned_error":
                # On second canned-error retry, fall back to 'auto' model header which is Google's most stable endpoint
                retry_model = "auto" if (retry_idx >= 1 and web_model != "auto") else web_model
                retry_prompt = full_prompt
            else:
                retry_model = web_model
                retry_prompt = (
                    f"{full_prompt}\n\n"
                    f"=== ACTION REQUIRED ===\n"
                    f"{err_hint}\n"
                    f"Output ONLY a valid <tool_call>{{\"name\": \"...\", \"arguments\": {{...}}}}</tool_call> block now "
                    f"using one of [{', '.join(sorted(allowed_names))}] with plain raw URLs (no Markdown links)."
                )

            try:
                retry_res = await _call_gemini(
                    retry_prompt,
                    retry_model,
                    "",
                    True,
                    False,
                    full_images,
                    p_timeout=75.0,
                )
                r_text = str(retry_res.get("text") or "")
                v2, tc2, pe2 = parse_tool_calls(r_text, allowed_names, tool_choice)
                if tc2 or (not _CANNED_ERROR_RE.search(r_text) and not pe2):
                    raw_text = r_text
                    visible_text = v2
                    tool_calls = tc2
                    parse_errors = pe2
                    if retry_res.get("thoughts"):
                        thoughts = str(retry_res["thoughts"])
            except Exception as retry_exc:
                logger.warning(f"[openai_proxy] Recovery retry #{retry_idx + 1} failed: {retry_exc}")
                break

        # Update stateful run tracker only when stateful session succeeded cleanly
        if use_stateful and not stateful_broken:
            prev_steps = int((run_state or {}).get("steps") or 0) if can_delta else 0
            used_model = str((res or {}).get("effective_model") or effective_web_model)
            _run_sessions[agent_run_id] = {
                "session_id": session_id,
                "account_id": account_id,
                "requested_model": web_model,
                "effective_model": used_model,
                "msg_count": len(messages),
                "steps": prev_steps + 1,
                "last_used": time.time(),
            }

        prompt_tokens = _estimate_tokens(prompt_to_send)
        completion_tokens = _estimate_tokens(raw_text) + _estimate_tokens(thoughts)
        usage = {
            "prompt_tokens": prompt_tokens,
            "completion_tokens": completion_tokens,
            "total_tokens": prompt_tokens + completion_tokens,
        }
        return {
            "visible_text": visible_text,
            "thoughts": thoughts,
            "tool_calls": tool_calls,
            "finish_reason": "tool_calls" if tool_calls else "stop",
            "usage": usage,
        }


def _classify_http_error(exc: Exception) -> int:
    msg = str(exc).lower()
    if any(k in msg for k in ("unauthenticated", "1016", "expired", "__secure-1psid", "unauthorized")):
        return 401
    if isinstance(exc, (TimeoutError, asyncio.TimeoutError)) or "timed out" in msg:
        return 504
    if isinstance(exc, ValueError):
        return 400
    return 502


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
    agent_run_id = str(body.get("agent_run_id") or request.headers.get("x-agent-run-id") or "").strip()

    mgr = _get_manager()
    completion_id = f"chatcmpl-{uuid.uuid4().hex[:20]}"
    created_ts = int(time.time())

    if not stream:
        try:
            turn = await _execute_completion_turn(
                mgr=mgr,
                messages=messages,
                tools=tools,
                tool_choice=tool_choice,
                account_id=account_id,
                web_model=web_model,
                temporary=temporary,
                extended_thinking=extended_thinking,
                agent_run_id=agent_run_id,
            )
        except Exception as exc:
            return JSONResponse(
                {"error": {"message": str(exc), "type": "gemini_web_error", "account": account_id}},
                status_code=_classify_http_error(exc),
            )

        msg_obj: dict[str, Any] = {
            "role": "assistant",
            "content": turn["visible_text"] if turn["visible_text"] else (None if turn["tool_calls"] else ""),
        }
        if turn["thoughts"]:
            msg_obj["reasoning_content"] = turn["thoughts"]
        if turn["tool_calls"]:
            msg_obj["tool_calls"] = turn["tool_calls"]

        return JSONResponse(
            {
                "id": completion_id,
                "object": "chat.completion",
                "created": created_ts,
                "model": raw_model,
                "account": account_id,
                "choices": [{"index": 0, "message": msg_obj, "finish_reason": turn["finish_reason"]}],
                "usage": turn["usage"],
            }
        )

    # Real-time SSE streaming: emit live thinking deltas + keepalives while watching client disconnect
    async def event_stream():
        def chunk_line(delta: dict[str, Any], fin: str | None = None, with_usage: bool = False, usage: dict[str, Any] | None = None) -> bytes:
            payload: dict[str, Any] = {
                "id": completion_id,
                "object": "chat.completion.chunk",
                "created": created_ts,
                "model": raw_model,
                "choices": [{"index": 0, "delta": delta, "finish_reason": fin}],
            }
            if with_usage and usage:
                payload["usage"] = usage
            return f"data: {json.dumps(payload, ensure_ascii=False)}\n\n".encode("utf-8")

        thought_queue: asyncio.Queue[str] = asyncio.Queue()
        streamed_thoughts = False

        async def _on_thought(delta: str) -> None:
            if delta:
                await thought_queue.put(delta)

        task = asyncio.create_task(
            _execute_completion_turn(
                mgr=mgr,
                messages=messages,
                tools=tools,
                tool_choice=tool_choice,
                account_id=account_id,
                web_model=web_model,
                temporary=temporary,
                extended_thinking=extended_thinking,
                agent_run_id=agent_run_id,
                on_thought_delta=_on_thought,
            )
        )

        yield chunk_line({"role": "assistant"})
        last_keepalive = time.time()

        try:
            while not task.done():
                if await request.is_disconnected():
                    task.cancel()
                    try:
                        await task
                    except BaseException:
                        pass
                    return
                try:
                    td = await asyncio.wait_for(thought_queue.get(), timeout=0.6)
                    streamed_thoughts = True
                    yield chunk_line({"reasoning_content": td})
                    last_keepalive = time.time()
                except asyncio.TimeoutError:
                    now = time.time()
                    if now - last_keepalive >= 3.0:
                        yield b": keepalive\n\n"
                        last_keepalive = now

            # Drain any remaining queued thought deltas
            while not thought_queue.empty():
                td = thought_queue.get_nowait()
                streamed_thoughts = True
                yield chunk_line({"reasoning_content": td})

            turn = await task
        except asyncio.CancelledError:
            task.cancel()
            raise
        except Exception as exc:
            err_payload = {
                "error": {
                    "message": str(exc),
                    "type": "gemini_web_error",
                    "status": _classify_http_error(exc),
                    "account": account_id,
                }
            }
            yield f"data: {json.dumps(err_payload, ensure_ascii=False)}\n\n".encode("utf-8")
            yield b"data: [DONE]\n\n"
            return

        if turn["thoughts"] and not streamed_thoughts:
            yield chunk_line({"reasoning_content": turn["thoughts"]})

        visible_text = turn["visible_text"]
        if visible_text:
            step = 180
            for idx in range(0, len(visible_text), step):
                yield chunk_line({"content": visible_text[idx : idx + step]})

        tool_calls = turn["tool_calls"]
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

        yield chunk_line({}, fin=turn["finish_reason"], with_usage=include_usage, usage=turn["usage"])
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
        _run_sessions.clear()
        if _manager is not None:
            await _manager.close()
            _manager = None


app = Starlette(
    routes=[
        Route("/health", health, methods=["GET"]),
        Route("/v1/models", list_models, methods=["GET"]),
        Route("/v1/status", get_status, methods=["GET"]),
        Route("/v1/cookies/refresh", refresh_cookies_endpoint, methods=["POST"]),
        Route("/v1/sessions/cleanup", cleanup_session_endpoint, methods=["POST"]),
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
