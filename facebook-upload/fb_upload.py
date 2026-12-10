#!/usr/bin/env python3
"""Facebook Page Reels, Video & Story uploader (Meta Graph API v21.0).

  fb-upload save-token --token TOK [--app-id ID --app-secret SEC] [--page-id PID] [--page NAME]
  fb-upload whoami [--page NAME]
  fb-upload upload VIDEO [--title T] [--description D] [--privacy draft|public] [--mode auto|reel|video|story] [--page NAME]

Secrets live outside the repo: /home/dev/.config/lab-social/facebook_token.json (chmod 600)
Additional pages use: /home/dev/.config/lab-social/facebook_token_<page>.json (e.g. --page islamic)
Uses Python 3 standard library + ffprobe only.
"""
from __future__ import annotations

import argparse
from datetime import datetime, timezone
import json
import os
from pathlib import Path
import subprocess
import sys
import urllib.error
import urllib.parse
import time
import urllib.request
import uuid

_home_cfg = Path.home() / ".config" / "lab-social"
_dev_cfg = Path("/home/dev/.config/lab-social")
CFG = Path(os.environ["LAB_SOCIAL_CFG"]) if os.environ.get("LAB_SOCIAL_CFG") else (_home_cfg if _home_cfg.exists() else _dev_cfg)
TOKEN_FILE = CFG / "facebook_token.json"
GRAPH_VER = "v21.0"
GRAPH_BASE = f"https://graph.facebook.com/{GRAPH_VER}"
GRAPH_VIDEO_BASE = f"https://graph-video.facebook.com/{GRAPH_VER}"


def _resolve_token_file(page: str | None = None, token_file: str | None = None) -> Path:
    if token_file:
        return Path(token_file)
    alias = (page or os.environ.get("LAB_FB_PAGE") or "").strip().lower()
    if not alias or alias in ("default", "main", "yaolokmayam"):
        return TOKEN_FILE
    safe = "".join(c for c in alias if c.isalnum() or c in ("-", "_"))
    return CFG / f"facebook_token_{safe}.json"


RETRY_DELAYS = (15, 60)  # seconds between attempts on transient Graph/rupload failures


def _http_json(url: str, *, method: str = "GET", data: bytes | None = None, headers: dict[str, str] | None = None, timeout: int = 120) -> dict:
    """Graph API call with retry on transient failures (5xx/429, HTML error pages, network errors).

    Every call in this module is safe to repeat: start makes a new session, transfer resends the same
    offset, finish targets the same video_id, so a retry never creates a duplicate post.
    """
    last_err = ""
    for attempt in range(len(RETRY_DELAYS) + 1):
        if attempt:
            print(f"retry {attempt}/{len(RETRY_DELAYS)} in {RETRY_DELAYS[attempt - 1]}s: {last_err[:200]}", file=sys.stderr)
            time.sleep(RETRY_DELAYS[attempt - 1])
        req = urllib.request.Request(url, data=data, headers=headers or {}, method=method)
        try:
            with urllib.request.urlopen(req, timeout=timeout) as resp:
                raw = resp.read().decode("utf-8", errors="replace")
            try:
                return json.loads(raw) if raw.strip() else {}
            except json.JSONDecodeError:
                last_err = f"non-JSON response: {raw.strip()[-200:]}"  # e.g. FB edge returns an HTML error page
                continue
        except urllib.error.HTTPError as exc:
            body = exc.read().decode("utf-8", errors="replace")
            last_err = f"Graph API HTTP {exc.code}: {body}"
            if exc.code >= 500 or exc.code == 429:
                continue
            raise SystemExit(last_err) from exc
        except (urllib.error.URLError, TimeoutError, ConnectionError, OSError) as exc:
            last_err = f"network error: {exc}"
            continue
    raise SystemExit(f"{last_err} (after {len(RETRY_DELAYS) + 1} attempts)")


def _post_form(url: str, params: dict[str, str], timeout: int = 120) -> dict:
    encoded = urllib.parse.urlencode(params).encode("utf-8")
    return _http_json(url, method="POST", data=encoded, headers={"Content-Type": "application/x-www-form-urlencoded"}, timeout=timeout)


def _load_cfg(page: str | None = None, token_file: str | None = None) -> dict:
    tf = _resolve_token_file(page, token_file)
    if not tf.exists():
        raise SystemExit(f"not authorised yet: missing {tf} (run `fb-upload save-token ...`)")
    data = json.loads(tf.read_text(encoding="utf-8"))
    if not data.get("page_id") or not data.get("page_access_token"):
        raise SystemExit(f"invalid token file {tf}: missing page_id or page_access_token")
    return data


def _probe_duration(video_path: str) -> float:
    try:
        res = subprocess.run(
            ["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "json", video_path],
            capture_output=True, text=True, timeout=20, check=False,
        )
        obj = json.loads(res.stdout or "{}")
        return float((obj.get("format") or {}).get("duration") or 0.0)
    except Exception:
        return 0.0


def cmd_save_token(a: argparse.Namespace) -> None:
    token = a.token.strip()
    if a.app_id and a.app_secret:
        # Exchange short-lived user token -> long-lived user token (60 days), which yields a never-expiring Page token!
        q = urllib.parse.urlencode({
            "grant_type": "fb_exchange_token",
            "client_id": a.app_id.strip(),
            "client_secret": a.app_secret.strip(),
            "fb_exchange_token": token,
        })
        ex = _http_json(f"{GRAPH_BASE}/oauth/access_token?{q}")
        if ex.get("access_token"):
            token = ex["access_token"]
            print("exchanged for long-lived user token", file=sys.stderr)

    # Check if token is a User token (has /me/accounts) or already a Page token
    me = _http_json(f"{GRAPH_BASE}/me?fields=id,name&access_token={urllib.parse.quote(token)}")
    pages_resp = {}
    try:
        pages_resp = _http_json(f"{GRAPH_BASE}/me/accounts?fields=id,name,access_token,category&limit=50&access_token={urllib.parse.quote(token)}")
    except SystemExit:
        pages_resp = {}

    pages = pages_resp.get("data") or []
    chosen = None
    if pages:
        if a.page_id:
            chosen = next((p for p in pages if p.get("id") == a.page_id), None)
        if not chosen and a.page_name:
            chosen = next((p for p in pages if a.page_name.lower() in (p.get("name") or "").lower()), None)
        if not chosen:
            chosen = next((p for p in pages if "ย่อโลกมายำ" in (p.get("name") or "")), None) or pages[0]
    elif a.page_id:
        # Query page directly using the provided token
        pinfo = _http_json(f"{GRAPH_BASE}/{a.page_id}?fields=id,name,access_token&access_token={urllib.parse.quote(token)}")
        chosen = {
            "id": pinfo["id"],
            "name": pinfo.get("name", ""),
            "access_token": pinfo.get("access_token") or token,
        }
    else:
        # Token itself might already be a Page Access Token
        chosen = {"id": me["id"], "name": me.get("name", ""), "access_token": token}

    CFG.mkdir(parents=True, exist_ok=True)
    CFG.chmod(0o700)
    payload = {
        "page_id": chosen["id"],
        "page_name": chosen.get("name", ""),
        "page_access_token": chosen["access_token"],
        "app_id": (a.app_id or "").strip() or None,
        "saved_at": datetime.now(timezone.utc).isoformat(),
    }
    tf = _resolve_token_file(getattr(a, "page", None), getattr(a, "token_file", None))
    tf.write_text(json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    tf.chmod(0o600)
    print(json.dumps({"ok": True, "page_id": payload["page_id"], "page_name": payload["page_name"], "token_file": str(tf)}, ensure_ascii=False))


def cmd_whoami(a: argparse.Namespace) -> None:
    cfg = _load_cfg(getattr(a, "page", None), getattr(a, "token_file", None))
    pid = cfg["page_id"]
    tok = cfg["page_access_token"]
    q = urllib.parse.urlencode({"fields": "id,name,link,followers_count,fan_count", "access_token": tok})
    info = _http_json(f"{GRAPH_BASE}/{pid}?{q}")
    print(json.dumps({
        "id": info.get("id"),
        "name": info.get("name"),
        "link": info.get("link"),
        "followers": info.get("followers_count"),
        "fans": info.get("fan_count"),
    }, ensure_ascii=False))


def _rupload_start_and_transfer(video_path: Path, page_id: str, tok: str, endpoint: str, label: str) -> str:
    """Initialize a Graph API rupload session and transfer video bytes."""
    size = video_path.stat().st_size
    init = _post_form(f"{GRAPH_BASE}/{page_id}/{endpoint}", {
        "upload_phase": "start",
        "access_token": tok,
    })
    video_id = init.get("video_id")
    upload_url = init.get("upload_url") or f"https://rupload.facebook.com/video-upload/{GRAPH_VER}/{video_id}"
    if not video_id:
        raise SystemExit(f"{label} start failed: {init}")

    print(f"uploading {label} ({size / 1e6:.1f} MB) -> video_id={video_id}", file=sys.stderr)
    video_bytes = video_path.read_bytes()
    up_res = _http_json(
        upload_url,
        method="POST",
        data=video_bytes,
        headers={
            "Authorization": f"OAuth {tok}",
            "offset": "0",
            "file_size": str(size),
            "Content-Type": "application/octet-stream",
        },
        timeout=600,
    )
    if not up_res.get("success", True):
        raise SystemExit(f"{label} binary transfer failed: {up_res}")
    return str(video_id)


def _upload_reel(video_path: Path, page_id: str, tok: str, title: str, description: str, privacy: str) -> dict:
    video_id = _rupload_start_and_transfer(video_path, page_id, tok, "video_reels", "reel")

    # Phase 3: Finish & publish (or save as unpublished draft)
    caption = f"{title}\n\n{description}".strip() if description else title
    finish_params = {
        "upload_phase": "finish",
        "video_id": video_id,
        "video_state": "PUBLISHED" if privacy == "public" else "DRAFT",
        "description": caption[:2200],
        "title": title[:100],
        "access_token": tok,
    }
    fin = _post_form(f"{GRAPH_BASE}/{page_id}/video_reels", finish_params, timeout=180)
    post_id = fin.get("post_id") or video_id
    return {
        "ok": True,
        "mode": "reel",
        "id": video_id,
        "post_id": str(post_id),
        "url": f"https://www.facebook.com/reel/{video_id}",
        "privacy": privacy,
    }


def _upload_story(video_path: Path, page_id: str, tok: str) -> dict:
    """Upload and publish a video to a Facebook Page Story."""
    video_id = _rupload_start_and_transfer(video_path, page_id, tok, "video_stories", "story")
    fin = _post_form(
        f"{GRAPH_BASE}/{page_id}/video_stories",
        {
            "upload_phase": "finish",
            "video_id": video_id,
            "access_token": tok,
        },
        timeout=180,
    )
    post_id = fin.get("post_id") or video_id
    return {
        "ok": bool(fin.get("success", True)),
        "mode": "story",
        "id": video_id,
        "post_id": str(post_id),
        "url": f"https://www.facebook.com/stories/{page_id}",
        "privacy": "public",
    }


def _multipart_chunk(fields: dict[str, str], file_field: str, filename: str, chunk: bytes) -> tuple[bytes, str]:
    boundary = f"----LabSocialBoundary{uuid.uuid4().hex}"
    parts: list[bytes] = []
    for k, v in fields.items():
        parts.append(f"--{boundary}\r\nContent-Disposition: form-data; name=\"{k}\"\r\n\r\n{v}\r\n".encode("utf-8"))
    parts.append(
        f"--{boundary}\r\nContent-Disposition: form-data; name=\"{file_field}\"; filename=\"{filename}\"\r\n"
        f"Content-Type: application/octet-stream\r\n\r\n".encode("utf-8")
        + chunk
        + b"\r\n"
    )
    parts.append(f"--{boundary}--\r\n".encode("utf-8"))
    return b"".join(parts), f"multipart/form-data; boundary={boundary}"


def _upload_video(video_path: Path, page_id: str, tok: str, title: str, description: str, privacy: str) -> dict:
    size = video_path.stat().st_size
    init = _post_form(f"{GRAPH_VIDEO_BASE}/{page_id}/videos", {
        "upload_phase": "start",
        "file_size": str(size),
        "access_token": tok,
    })
    session_id = init["upload_session_id"]
    video_id = init["video_id"]
    start = int(init["start_offset"])
    end = int(init["end_offset"])

    with video_path.open("rb") as f:
        while start < end:
            f.seek(start)
            chunk = f.read(end - start)
            body, ctype = _multipart_chunk(
                {
                    "upload_phase": "transfer",
                    "upload_session_id": str(session_id),
                    "start_offset": str(start),
                    "access_token": tok,
                },
                "video_file_chunk",
                video_path.name,
                chunk,
            )
            tr = _http_json(
                f"{GRAPH_VIDEO_BASE}/{page_id}/videos",
                method="POST",
                data=body,
                headers={"Content-Type": ctype},
                timeout=600,
            )
            start = int(tr["start_offset"])
            end = int(tr["end_offset"])
            print(f"uploaded {int(start * 100 / max(1, size))}%", file=sys.stderr)

    fin = _post_form(f"{GRAPH_VIDEO_BASE}/{page_id}/videos", {
        "upload_phase": "finish",
        "upload_session_id": str(session_id),
        "title": title[:100],
        "description": (f"{title}\n\n{description}".strip() if description else title)[:5000],
        "published": "true" if privacy == "public" else "false",
        "access_token": tok,
    }, timeout=180)
    return {
        "ok": bool(fin.get("success", True)),
        "mode": "video",
        "id": str(video_id),
        "url": f"https://www.facebook.com/{page_id}/videos/{video_id}",
        "privacy": privacy,
    }


def cmd_upload(a: argparse.Namespace) -> None:
    cfg = _load_cfg(getattr(a, "page", None), getattr(a, "token_file", None))
    video_path = Path(a.video)
    if not video_path.exists():
        raise SystemExit(f"video not found: {video_path}")

    mode = a.mode
    if mode == "auto":
        dur = _probe_duration(str(video_path))
        mode = "reel" if (dur <= 0 or dur <= 90.0) else "video"

    if mode == "story":
        out = _upload_story(video_path, cfg["page_id"], cfg["page_access_token"])
    else:
        if not a.title:
            raise SystemExit("--title is required for reel and video modes")
        if mode == "reel":
            out = _upload_reel(video_path, cfg["page_id"], cfg["page_access_token"], a.title, a.description, a.privacy)
        else:
            out = _upload_video(video_path, cfg["page_id"], cfg["page_access_token"], a.title, a.description, a.privacy)
    print(json.dumps(out, ensure_ascii=False))


def main() -> None:
    p = argparse.ArgumentParser(prog="fb-upload")
    sp = p.add_subparsers(dest="cmd", required=True)

    st = sp.add_parser("save-token")
    st.set_defaults(f=cmd_save_token)
    st.add_argument("--token", required=True, help="User or Page access token")
    st.add_argument("--app-id", default="")
    st.add_argument("--app-secret", default="")
    st.add_argument("--page-id", default="")
    st.add_argument("--page-name", default="ย่อโลกมายำ")
    st.add_argument("--page", default="", help="Page alias (e.g. islamic -> facebook_token_islamic.json)")
    st.add_argument("--token-file", default="")

    w = sp.add_parser("whoami")
    w.set_defaults(f=cmd_whoami)
    w.add_argument("--page", default="", help="Page alias (e.g. islamic)")
    w.add_argument("--token-file", default="")

    u = sp.add_parser("upload")
    u.set_defaults(f=cmd_upload)
    u.add_argument("video")
    u.add_argument("--title", default="")
    u.add_argument("--description", default="")
    u.add_argument("--privacy", choices=["draft", "public"], default="draft")
    u.add_argument("--mode", choices=["auto", "reel", "video", "story"], default="auto")
    u.add_argument("--page", default="", help="Page alias (e.g. islamic)")
    u.add_argument("--token-file", default="")

    a = p.parse_args()
    a.f(a)


if __name__ == "__main__":
    main()
