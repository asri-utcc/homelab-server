#!/usr/bin/env python3
"""
youtube-analytics-tuner.py
Nightly closed-loop YouTube Analytics collector & strategy optimizer.
Collects stats via YouTube Data API v3 + YouTube Studio Analytics (lab-browser --shared-auth),
correlates each video with Video Studio metadata (styleId, durationSec, slot, Scene 1 hook),
logs 90-day history with 24h deltas, synthesizes bounded tuning rules in youtube_strategy.json
(via headless agy with deterministic fallback), and sends a nightly Telegram summary.
Uses Python 3 standard library only.
"""

from __future__ import annotations

import argparse
from datetime import datetime, timedelta, timezone
import fcntl
import html
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import urllib.error
import urllib.parse
import urllib.request
from typing import Any

try:
    from zoneinfo import ZoneInfo

    BKK_TZ = ZoneInfo("Asia/Bangkok")
except Exception:
    BKK_TZ = timezone(timedelta(hours=7))

CHANNEL_ID = "UC3pQqc12XoeWGXbL5cUOJng"
ISLAMIC_CHANNEL_ID = "UCS91gQ9KIRnLfpbp0ORMVNQ"
YT_ISLAMIC_TOKEN_PATH = Path("/home/dev/.config/lab-social/youtube_token_islamic.json")
LAB_SOCIAL_PY = "/home/dev/.local/share/lab-social/venv/bin/python"
YT_UPLOAD_DIR = "/home/dev/projects/homelab-server/youtube-upload"
LAB_BROWSER_BIN = "/home/dev/.local/bin/lab-browser"
AGY_BIN = os.environ.get("AGY_BIN", "/home/dev/.local/bin/agy")
PROFILES_DIR = Path("/home/dev/.agy-profiles")
NOTIFY_TELEGRAM = "/home/dev/projects/notify-telegram.py"

JOBS_DIR = Path("/home/dev/.gemini/outputs/video-studio/jobs")
HISTORY_PATH = Path("/home/dev/.gemini/outputs/video-studio/youtube_analytics_history.json")
STRATEGY_PATH = Path("/home/dev/.gemini/outputs/video-studio/youtube_strategy.json")
LOCK_PATH = "/tmp/youtube-analytics-tuner.lock"
FB_TOKEN_PATH = Path("/home/dev/.config/lab-social/facebook_token.json")
FB_ISLAMIC_TOKEN_PATH = Path("/home/dev/.config/lab-social/facebook_token_islamic.json")
FB_POSTED_PATH = Path("/home/dev/.gemini/outputs/video-studio/facebook_posted.json")
FB_GRAPH = "https://graph.facebook.com/v21.0"
STUDIO_SESSION = "yt-tuner"
AGY_TIMEOUT_SEC = 90
MAX_HISTORY_DAYS = 90
MAX_GUIDANCE_LEN = 220

RELIGIOUS_KEYWORDS = (
    "อิสลาม", "ศาสนา", "หะดีษ", "อัลกุรอาน", "ละหมาด", "ดุอา", "อัลลอฮ์", "นบี",
    "รอมฎอน", "ซุนนะฮ์", "ศาสดา", "พุทธ", "ธรรมะ", "คริสต์",
    "islam", "hadith", "quran", "dua", "prayer", "sunnah",
)

STYLE_POOLS: dict[str, list[str]] = {
    "tech": [
        "look-1", "look-2", "look-3", "look-5", "look-7", "look-8", "look-9",
        "look-10", "look-12", "look-15", "look-19", "look-20", "look-21", "look-22",
        "look-24", "look-27", "look-29", "look-33", "look-34", "look-35", "look-37",
        "look-38", "look-39", "look-40", "look-41", "look-42", "look-45", "look-46",
        "look-47", "look-49", "look-51",
    ],
    "health": [
        "look-1", "look-2", "look-5", "look-7", "look-8", "look-14", "look-16",
        "look-18", "look-21", "look-23", "look-24", "look-26", "look-27", "look-31",
        "look-33", "look-36", "look-37", "look-38", "look-39", "look-43", "look-44",
        "look-45", "look-47", "look-48", "look-49", "look-51",
    ],
    "history": [
        "look-1", "look-3", "look-4", "look-6", "look-14", "look-16", "look-17",
        "look-19", "look-23", "look-26", "look-28", "look-30", "look-31", "look-32",
        "look-36", "look-43", "look-44", "look-46", "look-47", "look-48", "look-49",
        "look-51",
    ],
    "islamic": [
        "look-48", "look-49", "look-47", "look-51",
        "sacred-night", "sacred-dawn", "sacred-sunset",
    ],
    "tazkiyah": [
        "look-50",
    ],
}

SEED_VIDEO_META: dict[str, dict[str, Any]] = {
    "4ZWhl9SrmvI": {"slot": "general", "styleId": "look-8", "durationSec": 30, "jobId": "mwt7hjnj-40a519"},
    "xc6pLfmP80U": {"slot": "health", "styleId": "look-5", "durationSec": 32, "jobId": "mwtn3ge4-0ab61a"},
    "lGklyrMHgJg": {"slot": "tech", "styleId": "look-1", "durationSec": 25, "jobId": "e2e-r2-test"},
    "6gXMVzM4Ozk": {"slot": "tech", "styleId": "look-3", "durationSec": 36, "jobId": "mwtphjfz-f7d35f"},
    "8v8diru7YsY": {"slot": "general", "styleId": "look-5", "durationSec": 35, "jobId": "mwt5mc6y-9def46"},
    "h18YDpXVjnk": {"slot": "health", "styleId": "custom-infographic", "durationSec": 96, "jobId": "root-canal"},
    "RSb4J0wFqQk": {"slot": "tech", "styleId": "look-21", "durationSec": 47, "jobId": "solar-panel"},
    "o_Mk5E0OxMU": {"slot": "news", "styleId": "look-32", "durationSec": 208, "jobId": "daily-news-20261127"},
}



def _router_attempts(task: str, fixed: list) -> list:
    """เลือกโมเดลผ่านสมองกลาง (AI Router) ตามประเภทงาน แล้วต่อท้ายด้วยรายการเดิม (ถ้าแดชบอร์ดไม่ตอบใช้รายการเดิม)"""
    try:
        from ai_router_client import agy_attempts  # /home/dev/projects/ai_router_client.py
        attempts, src = agy_attempts(task, fallback=fixed)
        print(f"[ai-router] {task}: {src}", flush=True)
        return attempts
    except Exception as exc:  # noqa: BLE001
        print(f"[ai-router] {task} unavailable ({exc}); using fixed models", flush=True)
        return fixed

def now_utc_iso() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")


def today_bkk_iso() -> str:
    return datetime.now(BKK_TZ).date().isoformat()


def read_json_safe(path: Path) -> Any:
    try:
        if not path.exists():
            return None
        return json.loads(path.read_text(encoding="utf-8"))
    except Exception:
        return None


def atomic_write_json(path: Path, data: Any) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp_path = path.parent / f".{path.name}.tmp.{os.getpid()}"
    payload = json.dumps(data, ensure_ascii=False, indent=2) + "\n"
    try:
        with tmp_path.open("w", encoding="utf-8") as f:
            f.write(payload)
            f.flush()
            os.fsync(f.fileno())
        os.replace(tmp_path, path)
    except Exception:
        try:
            tmp_path.unlink(missing_ok=True)
        except OSError:
            pass
        raise


def acquire_lock(lock_path: str) -> Any:
    lock_file = open(lock_path, "a+", encoding="utf-8")
    try:
        fcntl.flock(lock_file.fileno(), fcntl.LOCK_EX | fcntl.LOCK_NB)
    except BlockingIOError:
        lock_file.close()
        return None
    try:
        lock_file.seek(0)
        lock_file.truncate()
        lock_file.write(f"{os.getpid()}\n")
        lock_file.flush()
    except OSError:
        pass
    return lock_file


def release_lock(lock_file: Any) -> None:
    if lock_file is None:
        return
    try:
        fcntl.flock(lock_file.fileno(), fcntl.LOCK_UN)
    except OSError:
        pass
    try:
        lock_file.close()
    except OSError:
        pass


def parse_iso_duration(iso_str: str) -> int:
    m = re.fullmatch(r"PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?", (iso_str or "").strip())
    if not m:
        return 0
    hours = int(m.group(1) or 0)
    mins = int(m.group(2) or 0)
    secs = int(m.group(3) or 0)
    return hours * 3600 + mins * 60 + secs


def _sanitize_guidance(text: str, max_len: int = MAX_GUIDANCE_LEN, *, strip_religious: bool = True) -> str:
    cleaned = re.sub(r"\s+", " ", (text or "").strip())
    if not cleaned:
        return ""
    if strip_religious:
        for kw in RELIGIOUS_KEYWORDS:
            cleaned = re.sub(re.escape(kw), "", cleaned, flags=re.IGNORECASE)
        cleaned = re.sub(r"\s+", " ", cleaned).strip()
    return cleaned[:max_len]


def _extract_json_object(raw_text: str) -> dict[str, Any] | None:
    text = (raw_text or "").strip()
    if not text:
        return None
    text = re.sub(r"^```(?:json)?\s*", "", text, flags=re.IGNORECASE)
    text = re.sub(r"\s*```$", "", text)
    try:
        obj = json.loads(text)
        if isinstance(obj, dict):
            return obj
    except json.JSONDecodeError:
        pass
    start = text.find("{")
    end = text.rfind("}")
    if start != -1 and end > start:
        try:
            obj = json.loads(text[start : end + 1])
            if isinstance(obj, dict):
                return obj
        except json.JSONDecodeError:
            return None
    return None


def collect_youtube_api_stats() -> dict[str, Any]:
    """Query YouTube Data API v3 via lab-social venv (main + islamic channel if authorised)."""
    channels_to_query = [""]
    if YT_ISLAMIC_TOKEN_PATH.exists():
        channels_to_query.append("islamic")

    script = f"""
import json, sys
sys.path.insert(0, {json.dumps(YT_UPLOAD_DIR)})
import yt_upload

def fetch_channel(alias):
    yt = yt_upload.service(channel=alias or None)
    ch_resp = yt.channels().list(part="snippet,statistics,contentDetails", mine=True).execute()
    items = ch_resp.get("items") or []
    if not items:
        raise RuntimeError(f"No YouTube channel found on authorized account ({{alias or 'default'}})")
    ch = items[0]
    uploads_id = ch["contentDetails"]["relatedPlaylists"]["uploads"]
    vids = []
    page_token = None
    while len(vids) < 100:
        pl = yt.playlistItems().list(
            part="snippet", playlistId=uploads_id, maxResults=50, pageToken=page_token
        ).execute()
        for it in pl.get("items", []):
            vid = it.get("snippet", {{}}).get("resourceId", {{}}).get("videoId")
            if vid and vid not in vids:
                vids.append(vid)
        page_token = pl.get("nextPageToken")
        if not page_token:
            break

    videos = []
    for i in range(0, len(vids), 50):
        chunk = vids[i:i+50]
        vr = yt.videos().list(part="snippet,status,statistics,contentDetails", id=",".join(chunk)).execute()
        for v in vr.get("items", []):
            if v.get("status", {{}}).get("privacyStatus") != "public":
                continue
            st = v.get("statistics", {{}})
            videos.append({{
                "id": v["id"],
                "ytChannel": alias or "yaolok",
                "ytChannelId": ch["id"],
                "title": v["snippet"].get("title", ""),
                "publishedAt": v["snippet"].get("publishedAt", ""),
                "categoryId": v["snippet"].get("categoryId", ""),
                "durationIso": v["contentDetails"].get("duration", ""),
                "apiViews": int(st.get("viewCount") or 0),
                "likes": int(st.get("likeCount") or 0),
                "comments": int(st.get("commentCount") or 0),
            }})
    return {{
        "id": ch["id"],
        "title": ch["snippet"].get("title", ""),
        "subscribers": int(ch["statistics"].get("subscriberCount") or 0),
        "apiViews": int(ch["statistics"].get("viewCount") or 0),
        "videoCount": int(ch["statistics"].get("videoCount") or 0),
    }}, videos

all_videos = []
seen_ids = set()
main_ch = None
islamic_ch = None
errors = []
for alias in {json.dumps(channels_to_query)}:
    try:
        ch_info, ch_vids = fetch_channel(alias)
        if alias == "islamic":
            islamic_ch = ch_info
        else:
            main_ch = ch_info
        for v in ch_vids:
            if v["id"] not in seen_ids:
                seen_ids.add(v["id"])
                all_videos.append(v)
    except Exception as exc:
        if not alias:
            raise
        errors.append(f"{{alias}}: {{exc}}")

merged_ch = dict(main_ch)
if islamic_ch:
    merged_ch["subscribers"] += islamic_ch["subscribers"]
    merged_ch["apiViews"] += islamic_ch["apiViews"]
    merged_ch["videoCount"] += islamic_ch["videoCount"]
    merged_ch["islamicChannel"] = islamic_ch
if errors:
    merged_ch["warnings"] = errors

print(json.dumps({{
    "ok": True,
    "channel": merged_ch,
    "videos": all_videos,
}}, ensure_ascii=False))
"""
    env = {**os.environ, "HOME": "/home/dev"}
    res = subprocess.run(
        [LAB_SOCIAL_PY, "-c", script],
        capture_output=True,
        text=True,
        timeout=60,
        env=env,
        check=False,
    )
    if res.returncode != 0:
        err = (res.stderr or res.stdout or f"exited {res.returncode}").strip()
        raise RuntimeError(f"YouTube Data API failed: {err[-400:]}")
    data = _extract_json_object(res.stdout or "")
    if not data or not data.get("ok"):
        raise RuntimeError(f"Unexpected YouTube Data API output: {(res.stdout or '')[:300]}")
    for v in data.get("videos", []):
        v["durationSec"] = parse_iso_duration(str(v.get("durationIso") or ""))
    return data


def correlate_local_metadata(videos: list[dict[str, Any]]) -> None:
    """Attach styleId, slot, bgm, jobId, and Scene 1 hook from local jobs + seed map."""
    by_yt_id: dict[str, dict[str, Any]] = {}
    by_job_id: dict[str, dict[str, Any]] = {}

    if JOBS_DIR.exists():
        for jdir in JOBS_DIR.iterdir():
            if not jdir.is_dir():
                continue
            jdata = read_json_safe(jdir / "job.json")
            rdata = read_json_safe(jdir / "request.json")
            sdata = read_json_safe(jdir / "script.json")
            if not isinstance(jdata, dict):
                continue
            jid = str(jdata.get("id") or jdir.name).strip()
            outputs = jdata.get("outputs") if isinstance(jdata.get("outputs"), dict) else {}
            req = rdata if isinstance(rdata, dict) else {}

            slot = str(req.get("slot") or "").strip().lower()
            if not slot:
                if str(req.get("contentMode") or "").strip().lower() == "news" or jid.startswith("daily-news-"):
                    slot = "news"
                elif str(req.get("contentMode") or "").strip().lower() == "sacred" or jid.startswith("daily-islamic-"):
                    slot = "islamic"
                elif jid.startswith("daily-tech-"):
                    slot = "tech"
                elif jid.startswith("daily-health-"):
                    slot = "health"
                elif jid.startswith("daily-history-"):
                    slot = "history"

            hook_title = ""
            hook_narration = ""
            if isinstance(sdata, dict) and isinstance(sdata.get("scenes"), list) and sdata["scenes"]:
                sc0 = sdata["scenes"][0]
                if isinstance(sc0, dict):
                    hook_title = str(sc0.get("title") or sc0.get("heading") or "").strip()
                    hook_narration = str(sc0.get("narration") or "").strip()[:140]

            meta = {
                "jobId": jid,
                "styleId": str(jdata.get("styleId") or req.get("styleId") or "").strip(),
                "bgm": str(jdata.get("bgm") or req.get("bgm") or "").strip(),
                "durationSec": int(round(float(outputs.get("durationSec") or jdata.get("durationSec") or 0))) or None,
                "slot": slot or None,
                "hookTitle": hook_title,
                "hookNarration": hook_narration,
            }
            by_job_id[jid] = meta
            yt_id = str(outputs.get("youtubeId") or "").strip()
            if yt_id:
                by_yt_id[yt_id] = meta

    for v in videos:
        vid = v["id"]
        seed = SEED_VIDEO_META.get(vid, {})
        dyn = by_yt_id.get(vid) or (by_job_id.get(seed["jobId"]) if seed.get("jobId") else None) or {}
        v["jobId"] = dyn.get("jobId") or seed.get("jobId") or ""
        v["styleId"] = dyn.get("styleId") or seed.get("styleId") or ""
        v["bgm"] = dyn.get("bgm") or ""
        v["slot"] = dyn.get("slot") or seed.get("slot") or (
            "news" if v.get("categoryId") == "25" else ("tech" if v.get("categoryId") == "28" else "general")
        )
        if not v.get("durationSec") and (dyn.get("durationSec") or seed.get("durationSec")):
            v["durationSec"] = dyn.get("durationSec") or seed.get("durationSec")
        v["hookTitle"] = dyn.get("hookTitle") or ""
        v["hookNarration"] = dyn.get("hookNarration") or ""


def _run_lb(*args: str, timeout: int = 45) -> dict[str, Any]:
    env = {**os.environ, "HOME": "/home/dev"}
    res = subprocess.run(
        [LAB_BROWSER_BIN, *args, "--session", STUDIO_SESSION],
        capture_output=True,
        text=True,
        timeout=timeout,
        env=env,
        check=False,
    )
    obj = _extract_json_object(res.stdout or "")
    return obj if obj is not None else {"ok": False, "rc": res.returncode, "raw": (res.stdout or res.stderr or "")[:300]}


def _parse_int_after(text: str, pattern: str) -> int | None:
    m = re.search(pattern, text)
    if not m:
        return None
    try:
        return int(m.group(1).replace(",", ""))
    except ValueError:
        return None


def _parse_float_after(text: str, pattern: str) -> float | None:
    m = re.search(pattern, text)
    if not m:
        return None
    try:
        return float(m.group(1).replace(",", ""))
    except ValueError:
        return None


def _parse_traffic_sources(text: str) -> dict[str, float]:
    out: dict[str, float] = {}
    for label, key in (
        ("ฟีด Shorts", "shortsFeed"),
        ("Shorts feed", "shortsFeed"),
        ("การค้นหาใน YouTube", "youtubeSearch"),
        ("YouTube search", "youtubeSearch"),
        ("หน้าช่อง", "channelPages"),
        ("Channel pages", "channelPages"),
    ):
        m = re.search(rf"{re.escape(label)}\n(\d+(?:\.\d+)?)%?", text)
        if m:
            try:
                out[key] = float(m.group(1))
            except ValueError:
                pass
    return out


def collect_studio_analytics(videos: list[dict[str, Any]], max_videos: int) -> dict[str, Any]:
    """Enrich channel and video metrics from YouTube Studio Analytics via lab-browser."""
    studio_summary: dict[str, Any] = {
        "attempted": True,
        "studioAuthExpired": False,
        "shortsViews": None,
        "engagedViews": None,
        "channelStayedPct": None,
        "channelSwipedPct": None,
        "trafficPct": {},
        "inspectedVideos": 0,
    }
    try:
        reach_url = f"https://studio.youtube.com/channel/{CHANNEL_ID}/analytics/tab-reach_viewers/period-default"
        opened = _run_lb("session", "open", reach_url, "--shared-auth", "--viewport", "1280x900", "--wait", "4500", timeout=60)
        final_url = str(opened.get("finalUrl") or opened.get("url") or "")
        if "accounts.google.com" in final_url:
            studio_summary["studioAuthExpired"] = True
            return studio_summary

        txt_obj = _run_lb("session", "text")
        txt = str(txt_obj.get("text") or "")
        if "accounts.google.com" in str(txt_obj.get("url") or "") or "Sign in" in str(txt_obj.get("title") or ""):
            studio_summary["studioAuthExpired"] = True
            return studio_summary

        studio_summary["shortsViews"] = _parse_int_after(txt, r"(?:ยอดดู|Views)\n(\d[\d,]*)")
        studio_summary["engagedViews"] = _parse_int_after(txt, r"(?:ยอดดูอย่างมีส่วนร่วม|Engaged views)\n(\d[\d,]*)")
        studio_summary["channelStayedPct"] = _parse_float_after(txt, r"(\d+(?:\.\d+)?)%\n(?:อยู่ดูต่อไป|Stayed to watch)")
        studio_summary["channelSwipedPct"] = _parse_float_after(txt, r"(\d+(?:\.\d+)?)%\n(?:ผู้ที่ปัดผ่าน|Swiped away)")
        studio_summary["trafficPct"] = _parse_traffic_sources(txt)

        # Select top by views + most recently published, capped at max_videos
        by_views = sorted(videos, key=lambda x: (x.get("apiViews", 0), x.get("publishedAt", "")), reverse=True)
        by_recent = sorted(videos, key=lambda x: x.get("publishedAt", ""), reverse=True)
        targets: list[dict[str, Any]] = []
        seen_ids: set[str] = set()
        for src in (by_views[: max(1, max_videos // 2)], by_recent, by_views):
            for v in src:
                if v["id"] not in seen_ids and len(targets) < max_videos:
                    seen_ids.add(v["id"])
                    targets.append(v)

        for v in targets:
            vid = v["id"]
            vurl = f"https://studio.youtube.com/video/{vid}/analytics/tab-overview/period-default"
            _run_lb("session", "open", vurl, "--shared-auth", "--wait", "3200", timeout=50)
            vtxt_obj = _run_lb("session", "text")
            if "accounts.google.com" in str(vtxt_obj.get("url") or ""):
                studio_summary["studioAuthExpired"] = True
                break
            vtxt = str(vtxt_obj.get("text") or "")
            studio_views = _parse_int_after(vtxt, r"(?:ยอดดู|Views)\n(\d[\d,]*)")
            watch_hours = _parse_float_after(vtxt, r"(?:เวลาในการรับชม \(ชั่วโมง\)|Watch time \(hours\))\n(\d+(?:\.\d+)?)")
            views_60m = _parse_int_after(vtxt, r"(?:ยอดดูใน 60 นาที|Views · Last 60 minutes)\n(\d[\d,]*)")
            stayed = _parse_float_after(vtxt, r"(\d+(?:\.\d+)?)%\n(?:อยู่ดูต่อไป|Stayed to watch)")
            swiped = _parse_float_after(vtxt, r"(\d+(?:\.\d+)?)%\n(?:ผู้ที่ปัดผ่าน|Swiped away)")
            traffic = _parse_traffic_sources(vtxt)
            if studio_views is not None:
                v["studioViews"] = studio_views
            if watch_hours is not None:
                v["watchTimeHours"] = watch_hours
            if views_60m is not None:
                v["views60m"] = views_60m
            if stayed is not None:
                v["stayedPct"] = stayed
            if swiped is not None:
                v["swipedPct"] = swiped
            if traffic:
                v["traffic60m"] = traffic
            studio_summary["inspectedVideos"] += 1
    finally:
        # Always close Chromium session cleanly to free RAM on homelab
        try:
            _run_lb("session", "close", timeout=20)
        except Exception:
            pass

    return studio_summary


def _fb_get(path: str, token: str, **params: str) -> dict[str, Any]:
    q = urllib.parse.urlencode({**params, "access_token": token})
    try:
        with urllib.request.urlopen(f"{FB_GRAPH}/{path}?{q}", timeout=30) as resp:
            return json.loads(resp.read().decode("utf-8", errors="replace"))
    except urllib.error.HTTPError as exc:
        msg = ""
        try:
            msg = json.loads(exc.read().decode("utf-8", errors="replace")).get("error", {}).get("message", "")
        except Exception:
            pass
        raise RuntimeError(f"Graph HTTP {exc.code}: {msg[:160]}") from exc


def collect_facebook_stats(videos: list[dict[str, Any]]) -> dict[str, Any]:
    """Attach Facebook views/likes/comments to each YouTube video that was mirrored to the Page.

    Uses only pages_read_engagement (views/likes/comments counts). Retention/swipe metrics need the
    read_insights permission, which the current Page token does not have. Never raises.
    """
    summary: dict[str, Any] = {"attempted": False, "ok": False}
    try:
        cfg = read_json_safe(FB_TOKEN_PATH)
        cfg_islamic = read_json_safe(FB_ISLAMIC_TOKEN_PATH)
        token = str(cfg["page_access_token"]) if isinstance(cfg, dict) and cfg.get("page_access_token") else ""
        page_id = str(cfg.get("page_id") or "") if isinstance(cfg, dict) else ""
        islamic_token = str(cfg_islamic["page_access_token"]) if isinstance(cfg_islamic, dict) and cfg_islamic.get("page_access_token") else ""
        islamic_page_id = str(cfg_islamic.get("page_id") or "") if isinstance(cfg_islamic, dict) else ""
        if not token and not islamic_token:
            return summary
        summary["attempted"] = True

        fb_by_yt: dict[str, str] = {}
        posted = read_json_safe(FB_POSTED_PATH)
        if isinstance(posted, dict):
            for yt_id, rec in posted.items():
                if isinstance(rec, dict) and rec.get("id"):
                    fb_by_yt[str(yt_id)] = str(rec["id"])
        if JOBS_DIR.exists():
            for jdir in JOBS_DIR.iterdir():
                jdata = read_json_safe(jdir / "job.json") if jdir.is_dir() else None
                out = jdata.get("outputs") if isinstance(jdata, dict) else None
                if isinstance(out, dict) and out.get("youtubeId") and out.get("facebookId"):
                    fb_by_yt.setdefault(str(out["youtubeId"]), str(out["facebookId"]))

        totals = {"views": 0, "likes": 0, "comments": 0, "videos": 0, "failed": 0}
        for v in videos:
            fb_id = fb_by_yt.get(v["id"])
            if not fb_id:
                continue
            cand_tokens = [islamic_token, token] if v.get("slot") == "islamic" else [token, islamic_token]
            cand_tokens = [t for t in cand_tokens if t]
            r = None
            last_exc: Exception | None = None
            for tok in cand_tokens:
                try:
                    r = _fb_get(
                        fb_id, tok,
                        fields="views,likes.summary(true).limit(0),comments.summary(true).limit(0)",
                    )
                    break
                except Exception as exc:
                    last_exc = exc
            if r is None:
                totals["failed"] += 1
                summary["error"] = str(last_exc)
                continue
            v["fbId"] = fb_id
            v["fbViews"] = int(r.get("views") or 0)
            v["fbLikes"] = int(((r.get("likes") or {}).get("summary") or {}).get("total_count") or 0)
            v["fbComments"] = int(((r.get("comments") or {}).get("summary") or {}).get("total_count") or 0)
            totals["views"] += v["fbViews"]
            totals["likes"] += v["fbLikes"]
            totals["comments"] += v["fbComments"]
            totals["videos"] += 1
        summary.update(totals)
        if page_id and token:
            try:
                pg = _fb_get(page_id, token, fields="followers_count,fan_count")
                summary["followers"] = int(pg.get("followers_count") or pg.get("fan_count") or 0)
            except Exception as exc:
                summary.setdefault("error", str(exc))
        if islamic_page_id and islamic_token:
            try:
                pg_i = _fb_get(islamic_page_id, islamic_token, fields="followers_count,fan_count")
                summary["islamicFollowers"] = int(pg_i.get("followers_count") or pg_i.get("fan_count") or 0)
            except Exception as exc:
                summary.setdefault("error", str(exc))
        summary["ok"] = totals["videos"] > 0 or totals["failed"] == 0
    except Exception as exc:  # never break the YouTube flow
        summary["error"] = str(exc)
    return summary


def finalize_metrics_and_deltas(
    channel: dict[str, Any],
    videos: list[dict[str, Any]],
    studio_summary: dict[str, Any],
    history: dict[str, Any],
    today_iso: str,
) -> dict[str, Any]:
    for v in videos:
        v["views"] = max(int(v.get("apiViews") or 0), int(v.get("studioViews") or 0))
        stayed = v.get("stayedPct")
        stayed_val = float(stayed) if stayed is not None else 25.0
        v["score"] = round(
            v["views"] + int(v.get("likes") or 0) * 15 + stayed_val * 4
            + int(v.get("fbViews") or 0) + int(v.get("fbLikes") or 0) * 15 + int(v.get("fbComments") or 0) * 20,
            2,
        )

    videos.sort(key=lambda x: (x["score"], x["views"]), reverse=True)

    total_views = max(
        int(channel.get("apiViews") or 0),
        int(studio_summary.get("shortsViews") or 0),
        sum(v["views"] for v in videos),
    )
    total_likes = sum(int(v.get("likes") or 0) for v in videos)
    subs = int(channel.get("subscribers") or 0)

    # Compare against most recent prior day snapshot
    snaps = history.get("snapshots") if isinstance(history.get("snapshots"), list) else []
    prev_snap = None
    for s in reversed(snaps):
        if isinstance(s, dict) and s.get("date") != today_iso:
            prev_snap = s
            break

    prev_videos = {
        pv["id"]: pv
        for pv in (prev_snap.get("videos") or [])
        if isinstance(pv, dict) and pv.get("id")
    } if prev_snap else {}

    for v in videos:
        pv = prev_videos.get(v["id"])
        if pv:
            v["deltaViews"] = v["views"] - int(pv.get("views") or 0)
            v["deltaLikes"] = int(v.get("likes") or 0) - int(pv.get("likes") or 0)
        else:
            v["deltaViews"] = v["views"]
            v["deltaLikes"] = int(v.get("likes") or 0)

    prev_ch = prev_snap.get("channel") if isinstance(prev_snap, dict) and isinstance(prev_snap.get("channel"), dict) else {}
    out_totals = {
        "totalViews": total_views,
        "totalLikes": total_likes,
        "subscribers": subs,
        "deltaViews": total_views - int(prev_ch.get("totalViews") or 0) if prev_snap else total_views,
        "deltaLikes": total_likes - int(prev_ch.get("totalLikes") or 0) if prev_snap else total_likes,
        "deltaSubs": subs - int(prev_ch.get("subscribers") or 0) if prev_snap else subs,
        "hasPriorSnapshot": prev_snap is not None,
    }
    if isinstance(channel.get("islamicChannel"), dict):
        out_totals["islamicChannel"] = channel["islamicChannel"]
    return out_totals


def _compute_empirical_baseline(videos: list[dict[str, Any]]) -> dict[str, Any]:
    shorts = [v for v in videos if (v.get("durationSec") or 0) <= 100 and "#shorts" in (v.get("title") or "").lower()]
    if not shorts:
        shorts = [v for v in videos if (v.get("durationSec") or 0) <= 100]

    # Per-style aggregation
    style_scores: dict[str, list[float]] = {}
    for v in shorts:
        st = str(v.get("styleId") or "").strip()
        if st:
            style_scores.setdefault(st, []).append(float(v.get("score") or 0))
    style_avg = {st: sum(vals) / len(vals) for st, vals in style_scores.items() if vals}

    def _build_preferred_styles(slot: str) -> list[str]:
        pool = list(STYLE_POOLS[slot])
        tested_winners = sorted(
            [st for st in pool if st in style_avg],
            key=lambda st: style_avg[st],
            reverse=True,
        )
        untested = [st for st in pool if st not in style_avg]
        # 70% exploit (~4-5 top winners) + 30% explore (2 untested clean styles)
        chosen: list[str] = []
        for st in tested_winners[:5]:
            if st not in chosen:
                chosen.append(st)
        for st in untested[:2]:
            if st not in chosen:
                chosen.append(st)
        # Ensure at least 4 clean styles
        for st in pool:
            if len(chosen) >= 5:
                break
            if st not in chosen:
                chosen.append(st)
        return chosen

    def _compute_target_duration(slot: str) -> int:
        slot_shorts = [v for v in shorts if v.get("slot") == slot and (v.get("views") or 0) >= 50]
        top_ref = slot_shorts if slot_shorts else [v for v in shorts if (v.get("views") or 0) >= 50]
        if not top_ref:
            defaults = {"tech": 38, "health": 42, "history": 48, "islamic": 52}
            return defaults.get(slot, 42)
        weighted_sum = sum((v.get("durationSec") or 35) * max(1.0, float(v.get("score") or 1.0)) for v in top_ref[:4])
        weight_total = sum(max(1.0, float(v.get("score") or 1.0)) for v in top_ref[:4])
        avg_dur = int(round(weighted_sum / max(1.0, weight_total)))
        # Keep in sweet spot [28, 55] (slightly nudge up to allow full Thai explanations)
        return max(28, min(55, avg_dur + 5))

    top_performers = [
        {
            "id": v["id"],
            "title": v["title"],
            "views": v["views"],
            "likes": v["likes"],
            "stayedPct": v.get("stayedPct"),
            "durationSec": v.get("durationSec"),
            "styleId": v.get("styleId"),
            "slot": v.get("slot"),
        }
        for v in videos[:5]
    ]

    return {
        "topPerformers": top_performers,
        "tech": {
            "preferredStyles": _build_preferred_styles("tech"),
            "targetDurationSec": _compute_target_duration("tech"),
            "hookGuidance": "เปิด 3 วิแรกด้วยคำถามชวนสงสัยหรือปัญหาใกล้ตัว ภาพพื้นสว่างอ่านง่าย ตัวเลขชัดไม่ซับซ้อน",
            "topicGuidance": "เน้นความหลากหลายของเทคโนโลยีและวิศวกรรมทั่วโลกที่แปลกใหม่ ไม่วนเรื่องเดิมซ้ำ (อวกาศ หุ่นยนต์ พลังงาน วัสดุศาสตร์ ชิป การแพทย์ เครือข่าย)",
            "titleGuidance": "ตั้งชื่อสั้นกระชับ มีคำถามหรือคำว่า 'ยังไง/ทำไม' + เวลาสั้นๆ ลงท้าย #Shorts",
        },
        "health": {
            "preferredStyles": _build_preferred_styles("health"),
            "targetDurationSec": _compute_target_duration("health"),
            "hookGuidance": "เริ่มด้วยอาการหรือพฤติกรรมใกล้ตัวที่ทำผิดบ่อย ดึงคนหยุดนิ้วใน 3 วิแรกด้วยภาพการ์ตูน/แผนภาพสว่าง",
            "topicGuidance": "เน้นความรู้การแพทย์และชีววิทยาร่างกายที่หลากหลายทั่วทุกอวัยวะ (หัวใจ สมอง ลำไส้ ภูมิคุ้มกัน ฮอร์โมน กระดูก หู ไต ผิวหนัง) ไม่วนแต่เรื่องเดิม",
            "titleGuidance": "เน้นผลลัพธ์ + ข้อควรระวัง ชวนให้ดูต่อและกดเข้าดูคลิปอื่นในช่อง ลงท้าย #Shorts",
        },
        "history": {
            "preferredStyles": _build_preferred_styles("history"),
            "targetDurationSec": _compute_target_duration("history"),
            "hookGuidance": "เปิดด้วยความเชื่อผิดๆ หรือเหตุการณ์พลิกผันชวนทึ่งใน 3 วิแรก ให้คนอยากรู้ความจริง",
            "topicGuidance": "เน้นเกร็ดประวัติศาสตร์จากทุกทวีปและทุกยุคสมัยที่มีหลักฐานชัดเจน หลากหลายประเทศและเหตุการณ์ ไม่วนเรื่องเดิม",
            "titleGuidance": "ตั้งชื่อแนวเปิดความจริงหรือคำถามชวนสงสัย + ยุคสมัยสั้นๆ ลงท้าย #Shorts",
        },
        "islamic": {
            "preferredStyles": ["look-48", "look-49", "look-47", "look-51", "sacred-night", "sacred-dawn", "sacred-sunset"],
            "targetDurationSec": max(42, min(55, _compute_target_duration("islamic"))),
            "hookGuidance": "เปิดด้วยบรรยากาศสงบยามค่ำคืนที่ปลอบประโลมใจ เตือนสติอย่างอ่อนโยนตั้งแต่คำแรก",
            "topicGuidance": "เน้นคำสอนอิสลามที่หลากหลายจากอัลกุรอาน หะดีษเศาะฮีหฺ ซีเราะฮ์ เศาะหาบะฮ์ อัคลาก อัสมาอุลฮุสนา และเรื่องราวบรรดานบี ไม่วนเฉพาะเรื่องก่อนนอนหรือหลังละหมาด",
            "titleGuidance": "ตั้งชื่อสุภาพ ชวนบันทึกไว้เตือนใจ เห็นคุณค่าชัดใน 1 ประโยค ลงท้าย #Shorts",
        },
        "news": {
            "hookGuidance": "ซีนเปิด 5 วิแรกบอกข่าวพาดหัวที่กระทบชีวิตคนดูมากที่สุดก่อน เพื่อลดการกดออกช่วงต้น",
            "titleGuidance": "นำข่าวใหญ่ที่สุดขึ้นต้นชื่อคลิปตามด้วย (+6 ข่าวเด่น) เพื่อเพิ่มอัตราคลิกจากหน้าค้นหาและหน้าแรก",
            "pacingGuidance": "คุมจังหวะเล่ากระชับต่อเนื่อง ข่าวละ 2 ซีนชัดเจน ไม่ยืดเยื้อ",
        },
        "summaryTh": [
            "คัดสไตล์พื้นสว่างที่หยุดนิ้วผู้ชมได้สูง (30–33%) มาใช้เป็นหลัก พร้อมสลับทดสอบสไตล์สะอาดตัวใหม่ 30%",
            "ปรับเป้าระยะเวลาคลิป Shorts ทั้ง 4 รอบให้อยู่ช่วงกระชับ (~32–52 วินาที) ตามกลุ่มคลิปยอดวิวสูงสุด",
            "เน้นเปิด 3 วินาทีแรกด้วยคำถามใกล้ตัว + จัดโทนเรื่องประวัติศาสตร์และศาสนาให้ตรงเวลาคนดูช่วงดึก",
        ],
    }


def _list_agy_homes() -> list[str | None]:
    homes: list[str | None] = []
    if PROFILES_DIR.exists():
        for d in sorted(PROFILES_DIR.iterdir()):
            if d.is_dir() and (d / ".gemini" / "antigravity-cli").exists():
                homes.append(str(d))
    return homes or [None]


def synthesize_strategy(
    *,
    today_iso: str,
    channel_totals: dict[str, Any],
    studio_summary: dict[str, Any],
    videos: list[dict[str, Any]],
    fb_summary: dict[str, Any] | None = None,
) -> tuple[dict[str, Any], str]:
    baseline = _compute_empirical_baseline(videos)

    video_rows = [
        {
            "title": v["title"],
            "slot": v.get("slot"),
            "styleId": v.get("styleId"),
            "durationSec": v.get("durationSec"),
            "views": v["views"],
            "deltaViews": v.get("deltaViews", 0),
            "likes": v.get("likes", 0),
            "stayedPct": v.get("stayedPct"),
            "swipedPct": v.get("swipedPct"),
            "facebook": {"views": v.get("fbViews"), "likes": v.get("fbLikes"), "comments": v.get("fbComments")} if v.get("fbId") else None,
            "hookTitle": v.get("hookTitle") or "",
            "traffic60m": v.get("traffic60m") or {},
        }
        for v in videos[:15]
    ]

    prompt = (
        "วิเคราะห์ข้อมูลเชิงลึก YouTube ช่อง 'ย่อโลกมายำ' เพื่อปรับแต่งสูตรสร้างวิดีโอ 5 รอบต่อวัน "
        "(ข่าวเช้า, เทคโนโลยีเที่ยง #Shorts, สุขภาพเย็น #Shorts, ประวัติศาสตร์น่ารู้ 4 ทุ่ม #Shorts, ศาสนาอิสลามเที่ยงคืน #Shorts) ให้ดึงดูดผู้ชมและหยุดนิ้วได้ดียิ่งขึ้น\n\n"
        f"สรุปช่องวันนี้ ({today_iso}): {json.dumps(channel_totals, ensure_ascii=False)}\n"
        f"ภาพรวม Shorts Studio: {json.dumps(studio_summary, ensure_ascii=False)}\n"
        f"ภาพรวมเพจ Facebook (คลิปเดียวกันโพสต์เป็น Reels/วิดีโอ; คะแนนรวมนับยอดวิว/ไลก์/คอมเมนต์ Facebook ด้วย): {json.dumps(fb_summary or {}, ensure_ascii=False)}\n"
        f"สถิติรายคลิปเรียงตามประสิทธิภาพ:\n{json.dumps(video_rows, ensure_ascii=False, indent=2)}\n\n"
        f"สไตล์สะอาดที่อนุญาตให้เลือกสำหรับ tech: {json.dumps(STYLE_POOLS['tech'])}\n"
        f"สไตล์สะอาดที่อนุญาตให้เลือกสำหรับ health: {json.dumps(STYLE_POOLS['health'])}\n"
        f"สไตล์สะอาดที่อนุญาตให้เลือกสำหรับ history: {json.dumps(STYLE_POOLS['history'])}\n"
        f"สไตล์สะอาดที่อนุญาตให้เลือกสำหรับ islamic: {json.dumps(STYLE_POOLS['islamic'])}\n\n"
        "กติกาบังคับ:\n"
        "1. targetDurationSec ของ tech, health, history, islamic ต้องเป็นจำนวนเต็มระหว่าง 28 ถึง 55 วินาที\n"
        "2. preferredStyles ของ tech, health, history เลือกจากรายการสไตล์ที่อนุญาตอย่างน้อย 6-10 สไตล์ (รวม look-47/48/49/51 ได้); สำหรับ islamic เลือกจาก look-48, look-49, look-47, look-51, sacred-night, sacred-dawn, sacred-sunset\n"
        "3. ห้ามแต่งสถิติเอง สำหรับ tech/health/history/news ห้ามมีเนื้อหาศาสนา (เฉพาะ islamic เท่านั้นที่เป็นศาสนาอิสลามแบบอ้างอิงหะดีษเศาะฮีหฺ/อัลกุรอาน)\n"
        "4. สำคัญมาก: topicGuidance ต้องพูดถึง 'รูปแบบการเล่าเรื่องและมิติความหลากหลาย' เท่านั้น ห้ามเจาะจงชื่อหัวข้อเดิมซ้ำๆ (เช่น ห้ามสั่งให้วนแต่เรื่องกาแฟ การเดิน ก่อนนอน หรือหลังละหมาด)\n"
        "5. ตอบเป็น JSON object เดียวเท่านั้นตามโครงสร้างนี้:\n"
        "{\n"
        '  "slots": {\n'
        '    "tech": {"preferredStyles": [...], "targetDurationSec": 35, "hookGuidance": "...", "topicGuidance": "...", "titleGuidance": "..."},\n'
        '    "health": {"preferredStyles": [...], "targetDurationSec": 38, "hookGuidance": "...", "topicGuidance": "...", "titleGuidance": "..."},\n'
        '    "history": {"preferredStyles": [...], "targetDurationSec": 48, "hookGuidance": "...", "topicGuidance": "...", "titleGuidance": "..."},\n'
        '    "islamic": {"preferredStyles": ["sacred-night", "sacred-dawn", "sacred-sunset"], "targetDurationSec": 52, "hookGuidance": "...", "topicGuidance": "...", "titleGuidance": "..."},\n'
        '    "news": {"hookGuidance": "...", "titleGuidance": "...", "pacingGuidance": "..."}\n'
        "  },\n"
        '  "summaryTh": ["ข้อค้นพบ/การปรับ 1", "ข้อค้นพบ/การปรับ 2", "ข้อค้นพบ/การปรับ 3"]\n'
        "}"
    )

    ai_parsed = None
    source = "rule-based-fallback"
    homes = _list_agy_homes()
    fixed: list[tuple[str, str | None]] = [(m, h) for m in ("gemini-4-hydrogen-medium", "gemini-4-neon-high") for h in homes]
    attempts = _router_attempts("youtube.tuner", fixed)

    for model, home in attempts:
        cmd = [
            AGY_BIN,
            "-p",
            prompt,
            "--model",
            model,
            "--disable-slash-commands",
            "--dangerously-skip-permissions",
            "--print-timeout",
            f"{AGY_TIMEOUT_SEC}s",
        ]
        env = {**os.environ, "HOME": home} if home else dict(os.environ)
        try:
            res = subprocess.run(
                cmd,
                cwd="/home/dev/projects",
                env=env,
                capture_output=True,
                text=True,
                timeout=AGY_TIMEOUT_SEC + 20,
                check=False,
            )
            if res.returncode != 0:
                continue
            parsed = _extract_json_object(res.stdout or "")
            if parsed and isinstance(parsed.get("slots"), dict):
                ai_parsed = parsed
                source = f"agy:{model}"
                break
        except Exception:
            continue

    ai_slots = ai_parsed.get("slots", {}) if isinstance(ai_parsed, dict) else {}

    def _validate_short_slot(slot: str) -> dict[str, Any]:
        base = baseline[slot]
        raw = ai_slots.get(slot) if isinstance(ai_slots.get(slot), dict) else {}
        allowed = set(STYLE_POOLS[slot])
        raw_styles = raw.get("preferredStyles") if isinstance(raw.get("preferredStyles"), list) else []
        clean_styles: list[str] = []
        for st in raw_styles:
            s = str(st).strip()
            if s in allowed and s not in clean_styles:
                clean_styles.append(s)
        min_styles = 1 if slot == "islamic" else 4
        if len(clean_styles) < min_styles:
            for st in base["preferredStyles"]:
                if st not in clean_styles:
                    clean_styles.append(st)
        try:
            dur = int(round(float(raw.get("targetDurationSec") or base["targetDurationSec"])))
        except (TypeError, ValueError):
            dur = int(base["targetDurationSec"])
        dur = max(28, min(55, dur))
        strip_rel = slot != "islamic"
        return {
            "preferredStyles": clean_styles[:10],
            "targetDurationSec": dur,
            "hookGuidance": _sanitize_guidance(str(raw.get("hookGuidance") or ""), strip_religious=strip_rel) or base["hookGuidance"],
            "topicGuidance": _sanitize_guidance(str(raw.get("topicGuidance") or ""), strip_religious=strip_rel) or base["topicGuidance"],
            "titleGuidance": _sanitize_guidance(str(raw.get("titleGuidance") or ""), strip_religious=strip_rel) or base["titleGuidance"],
            "topPerformers": baseline["topPerformers"][:3],
        }

    raw_news = ai_slots.get("news") if isinstance(ai_slots.get("news"), dict) else {}
    news_base = baseline["news"]
    news_slot = {
        "hookGuidance": _sanitize_guidance(str(raw_news.get("hookGuidance") or "")) or news_base["hookGuidance"],
        "titleGuidance": _sanitize_guidance(str(raw_news.get("titleGuidance") or "")) or news_base["titleGuidance"],
        "pacingGuidance": _sanitize_guidance(str(raw_news.get("pacingGuidance") or "")) or news_base["pacingGuidance"],
    }

    raw_summary = ai_parsed.get("summaryTh") if isinstance(ai_parsed, dict) and isinstance(ai_parsed.get("summaryTh"), list) else []
    summary_th = [_sanitize_guidance(str(x), 240, strip_religious=False) for x in raw_summary if _sanitize_guidance(str(x), 240, strip_religious=False)][:4]
    if not summary_th:
        summary_th = list(baseline["summaryTh"])

    strategy = {
        "version": 1,
        "date": today_iso,
        "updatedAt": now_utc_iso(),
        "source": source,
        "channelSnapshot": {
            "totalViews": channel_totals["totalViews"],
            "totalLikes": channel_totals["totalLikes"],
            "subscribers": channel_totals["subscribers"],
            "channelStayedPct": studio_summary.get("channelStayedPct"),
            "engagedViews": studio_summary.get("engagedViews"),
        },
        "slots": {
            "tech": _validate_short_slot("tech"),
            "health": _validate_short_slot("health"),
            "history": _validate_short_slot("history"),
            "islamic": _validate_short_slot("islamic"),
            "news": news_slot,
        },
        "summaryTh": summary_th,
    }
    return strategy, source


def save_history(
    *,
    history: dict[str, Any],
    today_iso: str,
    channel_totals: dict[str, Any],
    studio_summary: dict[str, Any],
    videos: list[dict[str, Any]],
    fb_summary: dict[str, Any] | None = None,
) -> None:
    snaps = history.get("snapshots") if isinstance(history.get("snapshots"), list) else []
    compact_videos = [
        {
            "id": v["id"],
            "title": v["title"],
            "slot": v.get("slot"),
            "styleId": v.get("styleId"),
            "durationSec": v.get("durationSec"),
            "views": v["views"],
            "deltaViews": v.get("deltaViews", 0),
            "likes": v.get("likes", 0),
            "stayedPct": v.get("stayedPct"),
            "swipedPct": v.get("swipedPct"),
            "fbViews": v.get("fbViews"),
            "fbLikes": v.get("fbLikes"),
            "fbComments": v.get("fbComments"),
            "score": v.get("score"),
        }
        for v in videos
    ]
    entry = {
        "date": today_iso,
        "recordedAt": now_utc_iso(),
        "channel": channel_totals,
        "studio": {
            "studioAuthExpired": studio_summary.get("studioAuthExpired"),
            "shortsViews": studio_summary.get("shortsViews"),
            "engagedViews": studio_summary.get("engagedViews"),
            "channelStayedPct": studio_summary.get("channelStayedPct"),
            "channelSwipedPct": studio_summary.get("channelSwipedPct"),
            "trafficPct": studio_summary.get("trafficPct"),
            "inspectedVideos": studio_summary.get("inspectedVideos"),
        },
        "facebook": fb_summary or {},
        "videos": compact_videos,
    }
    replaced = False
    for idx, s in enumerate(snaps):
        if isinstance(s, dict) and s.get("date") == today_iso:
            snaps[idx] = entry
            replaced = True
            break
    if not replaced:
        snaps.append(entry)
    history["version"] = 1
    history["updatedAt"] = now_utc_iso()
    history["snapshots"] = snaps[-MAX_HISTORY_DAYS:]
    atomic_write_json(HISTORY_PATH, history)


def format_telegram_report(
    *,
    today_iso: str,
    channel_totals: dict[str, Any],
    studio_summary: dict[str, Any],
    videos: list[dict[str, Any]],
    strategy: dict[str, Any],
    fb_summary: dict[str, Any] | None = None,
) -> str:
    stayed_str = (
        f"{studio_summary['channelStayedPct']:.1f}%"
        if studio_summary.get("channelStayedPct") is not None
        else "—"
    )
    engaged_str = (
        str(studio_summary["engagedViews"])
        if studio_summary.get("engagedViews") is not None
        else "—"
    )
    dv = channel_totals["deltaViews"]
    ds = channel_totals["deltaSubs"]
    dv_sign = f"+{dv}" if dv >= 0 else str(dv)
    ds_sign = f"+{ds}" if ds >= 0 else str(ds)

    lines = [
        f"📊 <b>สรุปข้อมูลเชิงลึก YouTube ประจำวัน ({html.escape(today_iso)})</b>",
        f"👁 <b>ยอดดูรวม:</b> {channel_totals['totalViews']:,} ({dv_sign}) · "
        f"<b>ดูมีส่วนร่วม:</b> {html.escape(engaged_str)} · <b>หยุดดู:</b> {html.escape(stayed_str)}",
        f"👍 <b>ไลก์รวม:</b> {channel_totals['totalLikes']:,} · "
        f"<b>ผู้ติดตาม:</b> {channel_totals['subscribers']:,} ({ds_sign})",
    ]
    islamic_ch = channel_totals.get("islamicChannel")
    if isinstance(islamic_ch, dict):
        lines.append(
            f"🌙 <b>ใจที่สงบเมื่อรำลึก:</b> วิว {int(islamic_ch.get('apiViews') or 0):,} · "
            f"ผู้ติดตาม {int(islamic_ch.get('subscribers') or 0):,} · {int(islamic_ch.get('videoCount') or 0)} คลิป"
        )
    if fb_summary and fb_summary.get("attempted"):
        if fb_summary.get("videos"):
            lines.append(
                f"📘 <b>Facebook:</b> วิว {fb_summary.get('views', 0):,} · ไลก์ {fb_summary.get('likes', 0):,} · "
                f"คอมเมนต์ {fb_summary.get('comments', 0):,} · ผู้ติดตามเพจ {fb_summary.get('followers', 0):,} "
                f"({fb_summary['videos']} คลิป)"
            )
        else:
            lines.append(f"📘 <i>Facebook: ยังไม่มีสถิติ ({html.escape(str(fb_summary.get('error') or 'ยังไม่มีคลิปที่โพสต์'))[:120]})</i>")
    lines.extend(["", "<b>🏆 Top 3 คลิปที่ดึงคนดูดีที่สุด:</b>"])
    for i, v in enumerate(videos[:3], 1):
        st_pct = f" · หยุดดู {v['stayedPct']:.1f}%" if v.get("stayedPct") is not None else ""
        style_tag = f" [{v['styleId']}]" if v.get("styleId") else ""
        lines.append(
            f"{i}. {html.escape(v['title'][:58])}{html.escape(style_tag)} — "
            f"<b>{v['views']:,} วิว</b> (+{v.get('deltaViews', 0)}){html.escape(st_pct)}"
            + (f" · 📘 {v['fbViews']:,} วิว" if v.get("fbId") else "")
        )

    tech = strategy["slots"]["tech"]
    health = strategy["slots"]["health"]
    hist = strategy["slots"]["history"]
    islamic = strategy["slots"]["islamic"]
    lines.extend([
        "",
        "<b>🎯 ปรับสูตรสร้างคลิปพรุ่งนี้ทั้ง 5 รอบ:</b>",
        f"• 📰 <b>เช้า (08:00 News):</b> {html.escape(strategy['slots']['news']['titleGuidance'][:95])}",
        f"• 💻 <b>เที่ยง (12:00 Tech):</b> {tech['targetDurationSec']} วิ · สไตล์เด่น <code>{html.escape(', '.join(tech['preferredStyles'][:3]))}</code>",
        f"• 💚 <b>เย็น (17:00 Health):</b> {health['targetDurationSec']} วิ · สไตล์เด่น <code>{html.escape(', '.join(health['preferredStyles'][:3]))}</code>",
        f"• 🏛️ <b>4 ทุ่ม (22:00 History):</b> {hist['targetDurationSec']} วิ · สไตล์เด่น <code>{html.escape(', '.join(hist['preferredStyles'][:3]))}</code>",
        f"• 🌙 <b>เที่ยงคืน (00:00 Islamic):</b> {islamic['targetDurationSec']} วิ · สไตล์ <code>{html.escape(', '.join(islamic['preferredStyles'][:2]))}</code>",
    ])

    if strategy.get("summaryTh"):
        lines.append("")
        lines.append("<b>💡 สรุปการปรับแต่ง:</b>")
        for item in strategy["summaryTh"][:3]:
            lines.append(f"– {html.escape(item)}")

    if studio_summary.get("studioAuthExpired"):
        lines.append("")
        lines.append("⚠️ <i>คุกกี้ YouTube Studio หมดอายุ (ดึงข้อมูลเฉพาะ Data API) — แนะนำล็อกอิน Shared Auth ใหม่เพื่อเก็บ % หยุดดูค่ะ</i>")

    return "\n".join(lines)


def send_telegram_html(html_message: str) -> tuple[bool, str]:
    env = {**os.environ, "HOME": "/home/dev"}
    try:
        res = subprocess.run(
            ["/usr/bin/python3", NOTIFY_TELEGRAM, html_message],
            capture_output=True,
            text=True,
            timeout=30,
            env=env,
            check=False,
        )
        if res.returncode == 0:
            return True, (res.stdout or "").strip()
        return False, (res.stderr or res.stdout or f"exited {res.returncode}").strip()
    except Exception as exc:
        return False, str(exc)


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="วิเคราะห์ผลตอบรับ YouTube Studio + Data API รายวัน แล้วอัปเดตสูตรคลิป 3 รอบวันถัดไป"
    )
    parser.add_argument("--no-browser", action="store_true", help="ข้ามการเปิด YouTube Studio ผ่านเบราว์เซอร์ (ใช้ Data API อย่างเดียว)")
    parser.add_argument("--no-telegram", action="store_true", help="ไม่ส่งรายงานสรุปเข้า Telegram")
    parser.add_argument("--max-studio-videos", type=int, default=8, help="จำนวนคลิปสูงสุดที่เจาะลึกใน YouTube Studio (ค่าเริ่มต้น: 8)")
    parser.add_argument("--dry-run", action="store_true", help="รันวิเคราะห์และแสดงผลโดยไม่บันทึกไฟล์และไม่ส่ง Telegram")
    return parser.parse_args(argv)


def main(argv: list[str] | None = None) -> int:
    args = parse_args(argv)
    today_iso = today_bkk_iso()

    lock_file = None
    if not args.dry_run:
        lock_file = acquire_lock(LOCK_PATH)
        if lock_file is None:
            print(f"[skip] มีโปรเซส youtube-analytics-tuner กำลังทำงานอยู่แล้ว ({LOCK_PATH})")
            return 0

    try:
        api_data = collect_youtube_api_stats()
        channel = api_data["channel"]
        videos = api_data["videos"]
        correlate_local_metadata(videos)
        fb_summary = collect_facebook_stats(videos)

        if args.no_browser:
            studio_summary: dict[str, Any] = {
                "attempted": False,
                "studioAuthExpired": False,
                "shortsViews": None,
                "engagedViews": None,
                "channelStayedPct": None,
                "channelSwipedPct": None,
                "trafficPct": {},
                "inspectedVideos": 0,
            }
        else:
            studio_summary = collect_studio_analytics(videos, max(1, int(args.max_studio_videos)))

        history = read_json_safe(HISTORY_PATH)
        if not isinstance(history, dict):
            history = {"version": 1, "snapshots": []}

        channel_totals = finalize_metrics_and_deltas(channel, videos, studio_summary, history, today_iso)
        strategy, source = synthesize_strategy(
            today_iso=today_iso,
            channel_totals=channel_totals,
            studio_summary=studio_summary,
            videos=videos,
            fb_summary=fb_summary,
        )

        if args.dry_run:
            print("[dry-run] Facebook:", json.dumps(fb_summary, ensure_ascii=False))
            print("[dry-run] Channel totals:", json.dumps(channel_totals, ensure_ascii=False))
            print("[dry-run] Studio summary:", json.dumps(studio_summary, ensure_ascii=False))
            print("[dry-run] Strategy:", json.dumps(strategy, ensure_ascii=False, indent=2))
            return 0

        save_history(
            history=history,
            today_iso=today_iso,
            channel_totals=channel_totals,
            studio_summary=studio_summary,
            videos=videos,
            fb_summary=fb_summary,
        )
        atomic_write_json(STRATEGY_PATH, strategy)
        print(
            f"[done] บันทึกประวัติ + อัปเดต youtube_strategy.json ({source}) "
            f"| views={channel_totals['totalViews']} | studioVideos={studio_summary['inspectedVideos']}"
        )

        if not args.no_telegram:
            msg = format_telegram_report(
                today_iso=today_iso,
                channel_totals=channel_totals,
                studio_summary=studio_summary,
                videos=videos,
                strategy=strategy,
                fb_summary=fb_summary,
            )
            ok, out = send_telegram_html(msg)
            if not ok:
                print(f"[warn] ส่ง Telegram ไม่สำเร็จ: {out}", file=sys.stderr)
            else:
                print(f"[telegram] {out or 'ส่งสรุปเรียบร้อย'}")
        return 0
    finally:
        release_lock(lock_file)


if __name__ == "__main__":
    raise SystemExit(main())
