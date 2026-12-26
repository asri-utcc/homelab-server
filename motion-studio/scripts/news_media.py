#!/usr/bin/env python3
"""Fetch real news media (short 5s news clip + article/report photos) for news-mode Studio scenes.

For each story (scenes sharing the same mediaQuery/sourceUrl):
  - 1st scene -> 5s muted highlight clip from a reputable YouTube news report + poster photo for smooth hold after clip ends
  - 2nd scene -> article og:image (falls back to a distinct frame/thumbnail from the news report)
Files go to public/news-media/<job>/ so the Remotion bundle ships them to the render node.
Everything is best-effort: a scene without media simply keeps the normal style visual.
"""

from __future__ import annotations

import html
import io
import json
import math
import re
import shutil
import subprocess
import urllib.request
from datetime import date, timedelta
from pathlib import Path
from typing import Any, Callable
from urllib.parse import urljoin, urlparse

BASE_DIR = Path("/home/dev/.local/share/motion-studio")
PUBLIC_DIR = BASE_DIR / "public"
MEDIA_ROOT = PUBLIC_DIR / "news-media"
YT_DLP_BIN = str(BASE_DIR / "venv" / "bin" / "yt-dlp")
UVX = "/home/dev/.local/bin/uvx"
UA = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36"
)
CLIP_SEC = 5
WINDOW_SEC = 14
KEEP_JOB_DIRS = 3  # older job media dirs are pruned so the render bundle stays small
MAX_HTML_BYTES = 3_000_000
MAX_IMG_BYTES = 12_000_000
CLIP_FORMAT_ATTEMPTS = (
    "bv*[height<=720][vcodec^=avc1]/bv*[height<=720]/b[height<=720]",
    "bestvideo[height<=720][ext=mp4]/best[height<=720]/best",
)

QUERY_STOPWORDS = frozenset({
    # Thai generic / news / filler / month names
    "ข่าว", "ข่าวด่วน", "ข่าวเด่น", "ข่าวเช้า", "ข่าวค่ำ", "ข่าววันนี้", "วันนี้", "ล่าสุด",
    "ไทย", "ประเทศไทย", "ประเทศ", "สรุป", "สรุปข่าว", "คลิป", "วิดีโอ", "สด", "รายงาน",
    "อัปเดต", "ด่วน", "ประจำวัน", "เมื่อวาน", "เดือน", "ปี", "วันที่", "วัน", "ราย", "แห่ง",
    "และ", "กับ", "ของ", "ที่", "ใน", "จาก", "ถึง", "โดย", "ตาม", "ต่อ", "หลัง", "ก่อน",
    "เป็น", "มี", "ให้", "ได้", "ไม่", "ว่า", "คือ", "จะ", "แล้ว", "นี้", "นั้น", "กัน",
    "การ", "ความ", "ผู้", "นาย", "นาง", "ดร", "พศ", "คศ",
    "มกราคม", "กุมภาพันธ์", "มีนาคม", "เมษายน", "พฤษภาคม", "มิถุนายน",
    "กรกฎาคม", "สิงหาคม", "กันยายน", "ตุลาคม", "พฤศจิกายน", "ธันวาคม",
    "มค", "กพ", "มีค", "เมย", "พค", "มิย", "กค", "สค", "กย", "ตค", "พย", "ธค",
    # English generic / news / filler / month names
    "news", "latest", "breaking", "today", "yesterday", "update", "updates",
    "report", "reports", "live", "video", "clip", "full", "watch", "highlight",
    "highlights", "morning", "evening", "daily", "thailand", "thai",
    "the", "and", "for", "with", "from", "over", "into", "after", "before",
    "about", "amid", "says", "said", "will", "has", "have", "are", "was", "were",
    "its", "his", "her", "this", "that", "new", "day", "days", "month", "months",
    "year", "years",
    "jan", "january", "feb", "february", "mar", "march", "apr", "april", "may",
    "jun", "june", "jul", "july", "aug", "august", "sep", "sept", "september",
    "oct", "october", "nov", "november", "dec", "december",
})

THAI_ACTION_PREFIXES = (
    "ลงพื้นที่", "แต่งตั้ง", "ประเด็น", "เรื่อง",
    "เปิด", "ปิด", "ร่าง", "คดี", "จับ", "ตั้ง", "ยื่น", "เหตุ", "ข่าว",
)

OG_RE = re.compile(
    r'<meta[^>]+(?:property|name)=["\'](?:og:image(?::secure_url)?|twitter:image(?::src)?)["\'][^>]*>',
    re.I,
)
CONTENT_RE = re.compile(r'content=["\']([^"\']+)["\']', re.I)
SKIP_IMG_RE = re.compile(r"logo|default|placeholder|favicon|share-image|og-default|avatar|icon", re.I)

TRUSTED_NEWS_CHANNELS = (
    "thaipbs", "thai pbs", "ไทยพีบีเอส",
    "thairath", "ไทยรัฐ",
    "เรื่องเล่าเช้านี้", "ch3", "ช่อง3", "3hd",
    "ch7hd", "ช่อง 7", "สนามข่าว", "เช้านี้ที่หมอชิต",
    "amarintv", "อมรินทร์",
    "pptv", "พีพีทีวี",
    "nation", "เนชั่น",
    "mcot", "สำนักข่าวไทย", "tnamcot",
    "tnn", "ช่อง8", "thai ch8",
    "workpoint", "เวิร์คพอยท์", "ข่าวเวิร์คพอยท์",
    "one31", "ช่องวัน", "ข่าวช่องวัน",
    "the standard", "matichon", "มติชน", "khaosod", "ข่าวสด",
    "prd", "กรมประชาสัมพันธ์", "กรุงเทพธุรกิจ", "ฐานเศรษฐกิจ",
    "reuters", "associated press", "ap archive", "bbc", "al jazeera",
    "cnn", "dw news", "abc news", "cbs news", "nbc news", "cna",
    "bloomberg", "sky news", "france 24", "euronews", "nhk", "wion", "dawnnews",
)

Log = Callable[[str], None]


def _http_get(url: str, limit: int, timeout: int = 15) -> bytes:
    req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept-Language": "th,en;q=0.8"})
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return resp.read(limit + 1)[:limit]


def find_og_image(page_url: str) -> str | None:
    raw = _http_get(page_url, MAX_HTML_BYTES).decode("utf-8", "replace")
    for tag in OG_RE.findall(raw):
        m = CONTENT_RE.search(tag)
        if not m:
            continue
        img = urljoin(page_url, html.unescape(m.group(1).strip()))
        if img.startswith("http") and not SKIP_IMG_RE.search(urlparse(img).path):
            return img
    return None


def save_image(img_bytes: bytes, out_path: Path, min_w: int = 480, trim_letterbox: bool = False) -> bool:
    from PIL import Image

    with Image.open(io.BytesIO(img_bytes)) as im:
        im = im.convert("RGB")
        w, h = im.size
        if w < min_w or h < 240:
            return False
        if trim_letterbox and abs((w / max(1, h)) - (4 / 3)) < 0.08:
            # Standard 4:3 YouTube hqdefault (480x360) has 45px top/bottom black bars -> crop to 16:9
            bar = int(round(h * 0.125))
            im = im.crop((0, bar, w, h - bar))
            w, h = im.size
        if w > 1600:
            im = im.resize((1600, int(h * 1600 / w)))
        tmp = out_path.with_suffix(".tmp.jpg")
        im.save(tmp, "JPEG", quality=88)
        tmp.replace(out_path)
    return True


def fetch_article_image_with_url(
    page_url: str,
    out_path: Path,
    log: Log,
    skip_img_url: str | None = None,
) -> str | None:
    try:
        img_url = find_og_image(page_url)
        if not img_url:
            log(f"[news-media] no og:image on {page_url}")
            return None
        if skip_img_url and img_url == skip_img_url:
            log(f"[news-media] skip duplicate og:image on {page_url}")
            return None
        ok = save_image(_http_get(img_url, MAX_IMG_BYTES, timeout=20), out_path)
        if ok:
            log(f"[news-media] image <- {img_url}")
            return img_url
        return None
    except Exception as exc:
        log(f"[news-media] image failed ({page_url}): {exc}")
        return None


def fetch_article_image(page_url: str, out_path: Path, log: Log) -> bool:
    return bool(fetch_article_image_with_url(page_url, out_path, log))


def fetch_youtube_thumbnail(video_id: str, out_path: Path, log: Log) -> bool:
    for variant, trim_lb in (("maxresdefault.jpg", False), ("sddefault.jpg", True), ("hqdefault.jpg", True)):
        url = f"https://i.ytimg.com/vi/{video_id}/{variant}"
        try:
            data = _http_get(url, MAX_IMG_BYTES, timeout=12)
            if save_image(data, out_path, min_w=460, trim_letterbox=trim_lb):
                log(f"[news-media] yt-thumb <- {url}")
                return True
        except Exception:
            continue
    return False


def _yt_dlp(args: list[str], timeout: int) -> subprocess.CompletedProcess[str]:
    cmd = (
        ["nice", "-n", "15", YT_DLP_BIN, "--no-warnings", "--no-progress", *args]
        if Path(YT_DLP_BIN).exists()
        else ["nice", "-n", "15", UVX, "yt-dlp", "--no-warnings", "--no-progress", *args]
    )
    return subprocess.run(
        cmd,
        capture_output=True,
        text=True,
        timeout=timeout,
    )


def _extract_query_keywords(query: str) -> list[tuple[str, ...]]:
    """Extract meaningful Thai/English keyword groups from a news query, stripping generic/date noise."""
    raw_tokens = re.findall(r"[a-zA-Z0-9\u0E00-\u0E7F]+", (query or "").lower())
    groups: list[tuple[str, ...]] = []
    seen: set[str] = set()
    for tok in raw_tokens:
        if len(tok) < 2 or tok in QUERY_STOPWORDS or tok in seen:
            continue
        if re.fullmatch(r"\d{1,2}", tok) and int(tok) <= 31:
            continue
        if re.fullmatch(r"(?:19|20|25|26)\d{2}", tok):
            continue
        seen.add(tok)
        variants = [tok]
        if any("\u0E00" <= ch <= "\u0E7F" for ch in tok):
            for pref in THAI_ACTION_PREFIXES:
                if tok.startswith(pref):
                    stem = tok[len(pref):]
                    if len(stem) >= 4 and stem not in QUERY_STOPWORDS and stem not in variants:
                        variants.append(stem)
                    break
        groups.append(tuple(variants))
    return groups


def _match_query_keywords(title: str, keywords: list[tuple[str, ...]]) -> list[str]:
    """Return primary keywords whose token/stem matches the YouTube video title."""
    title_low = (title or "").lower()
    # Collapse acronyms like "U.S." / "U.K." / "U.N." so word-boundary ASCII checks match cleanly.
    title_norm = re.sub(r"(?<![a-z0-9])([a-z])\.([a-z])\.(?![a-z0-9])", r"\1\2", title_low)
    matched: list[str] = []
    for variants in keywords:
        hit = False
        for variant in variants:
            if re.fullmatch(r"[a-z0-9]+", variant):
                esc = re.escape(variant)
                if re.search(rf"(?<![a-z0-9]){esc}(?![a-z0-9])", title_norm):
                    hit = True
                elif len(variant) >= 4 and variant.isalpha() and re.search(
                    rf"(?<![a-z0-9]){esc}(?:s|es|ed|ing)(?![a-z0-9])", title_norm
                ):
                    hit = True
                elif (
                    len(variant) >= 5
                    and variant.isalpha()
                    and variant.endswith("s")
                    and not variant.endswith(("ss", "us", "is"))
                    and re.search(rf"(?<![a-z0-9]){re.escape(variant[:-1])}(?![a-z0-9])", title_norm)
                ):
                    hit = True
            elif variant in title_low:
                hit = True
            if hit:
                matched.append(variants[0])
                break
    return matched


def _score_video_candidate(cand: dict[str, Any], keywords: list[tuple[str, ...]] | None = None) -> float:
    ch = cand["channel"].lower()
    title = cand["title"].lower()
    score = 0.0
    if any(t in ch for t in TRUSTED_NEWS_CHANNELS):
        score += 50.0
    if any(k in title for k in ("ข่าว", "ด่วน", "news", "report", "breaking")):
        score += 8.0
    if any(bad in title for bad in ("full", "live", "สด", "ย้อนหลังทั้งรายการ", "podcast", "วิเคราะห์ยาว")):
        score -= 12.0
    dur = float(cand.get("duration") or 0.0)
    if 45 <= dur <= 900:
        score += 10.0
    views = max(0, int(cand.get("views") or 0))
    score += min(20.0, math.log10(views + 1) * 3.5)
    if keywords:
        matched = _match_query_keywords(cand["title"], keywords)
        match_count = len(matched)
        cand["matched_keywords"] = matched
        cand["keyword_matches"] = match_count
        score += match_count * 18.0 + (match_count / len(keywords)) * 30.0
    return score


def rank_video_candidates(
    query: str,
    raw_candidates: list[dict[str, Any]],
    exclude_video_ids: set[str] | None = None,
    limit: int = 3,
) -> list[dict[str, Any]]:
    """Filter irrelevant/duplicate video candidates by query keyword match and return top `limit`."""
    excluded = exclude_video_ids or set()
    keywords = _extract_query_keywords(query)
    seen_ids: set[str] = set()
    ranked: list[dict[str, Any]] = []
    for raw in raw_candidates:
        vid = str(raw.get("id") or "")
        if not vid or vid in excluded or vid in seen_ids:
            continue
        seen_ids.add(vid)
        cand = dict(raw)
        cand["score"] = _score_video_candidate(cand, keywords)
        if keywords and int(cand.get("keyword_matches") or 0) <= 0:
            continue
        ranked.append(cand)
    ranked.sort(key=lambda c: c["score"], reverse=True)
    return ranked[: max(1, limit)]


def search_news_videos(
    query: str,
    after: date,
    log: Log,
    exclude_video_ids: set[str] | None = None,
    limit: int = 3,
) -> list[dict[str, Any]]:
    try:
        res = _yt_dlp(
            [
                "--dateafter", after.strftime("%Y%m%d"),
                "--match-filter", "duration>25 & duration<2400 & !is_live",
                "--print", "%(id)s\t%(duration)s\t%(view_count)s\t%(channel)s\t%(title)s",
                f"ytsearch8:{query}",
            ],
            timeout=150,
        )
    except subprocess.TimeoutExpired:
        log(f"[news-media] video search timeout: {query}")
        return []
    raw_candidates: list[dict[str, Any]] = []
    for line in res.stdout.splitlines():
        parts = line.split("\t")
        if len(parts) >= 5 and re.fullmatch(r"[\w-]{11}", parts[0]):
            try:
                dur = float(parts[1])
            except ValueError:
                continue
            try:
                views = int(parts[2])
            except ValueError:
                views = 0
            raw_candidates.append(
                {
                    "id": parts[0],
                    "duration": dur,
                    "views": views,
                    "channel": parts[3].strip(),
                    "title": parts[4].strip(),
                }
            )
    candidates = rank_video_candidates(query, raw_candidates, exclude_video_ids=exclude_video_ids, limit=limit)
    if candidates:
        return candidates
    if raw_candidates:
        log(f"[news-media] rejected {len(raw_candidates)} irrelevant/duplicate video(s) for '{query}'")
    else:
        log(f"[news-media] no recent video for '{query}' (rc={res.returncode} {res.stderr.strip()[-160:]})")
    return []


def search_news_video(
    query: str,
    after: date,
    log: Log,
    exclude_video_ids: set[str] | None = None,
) -> dict[str, Any] | None:
    cands = search_news_videos(query, after, log, exclude_video_ids=exclude_video_ids, limit=1)
    return cands[0] if cands else None


def _frame_visual_richness(img_path: Path) -> float:
    """Score a frame so we prefer real camera footage over blank/solid/text-slide cards."""
    try:
        from PIL import Image, ImageStat

        with Image.open(img_path) as im:
            small = im.convert("RGB").resize((160, 90))
            stat = ImageStat.Stat(small)
            stddev = sum(stat.stddev) / 3.0
            mean_luma = sum(stat.mean) / 3.0
            # Penalize nearly solid white (>232) or pitch black (<20) graphic slides
            penalty = 0.35 if (mean_luma > 228 or mean_luma < 20) else 1.0
            return stddev * penalty
    except Exception:
        return 0.0


def grab_frame(clip: Path, out_path: Path, at_sec: float) -> bool:
    res = subprocess.run(
        [
            "nice", "-n", "15", "ffmpeg", "-v", "error", "-y", "-threads", "2",
            "-ss", f"{max(0.0, at_sec):.2f}", "-i", str(clip),
            "-frames:v", "1", "-q:v", "3", str(out_path),
        ],
        capture_output=True,
        timeout=60,
    )
    return res.returncode == 0 and out_path.exists() and out_path.stat().st_size > 5_000


def download_clip(video: dict[str, Any], out_path: Path, poster_path: Path, extra_frame_path: Path, log: Log) -> bool:
    dur = float(video["duration"])
    # Skip anchor intro desk: start ~28% in (at least 18s), download a 14s window and pick the richest 5s sub-clip
    win_dur = min(WINDOW_SEC, max(CLIP_SEC + 1, int(dur - 4)))
    start = max(18.0, dur * 0.28)
    start = min(start, max(0.0, dur - win_dur - 2))
    raw_dir = out_path.parent / f".dl_{out_path.stem}"
    raw_dir.mkdir(exist_ok=True)
    try:
        raw_clip: Path | None = None
        last_err = ""
        for idx, fmt in enumerate(CLIP_FORMAT_ATTEMPTS):
            for old_raw in raw_dir.glob("raw.*"):
                old_raw.unlink(missing_ok=True)
            res = _yt_dlp(
                [
                    "-q",
                    "-f", fmt,
                    "--download-sections", f"*{int(start)}-{int(start) + win_dur}",
                    "-P", str(raw_dir),
                    "-o", "raw.%(ext)s",
                    f"https://www.youtube.com/watch?v={video['id']}",
                ],
                timeout=180,
            )
            raws = [p for p in sorted(raw_dir.glob("raw.*")) if p.is_file() and p.stat().st_size > 10_000]
            if res.returncode == 0 and raws:
                raw_clip = raws[0]
                break
            last_err = res.stderr.strip()[-200:]
            if idx + 1 < len(CLIP_FORMAT_ATTEMPTS):
                log(
                    f"[news-media] clip format failed {video['id']} (rc={res.returncode}): "
                    f"{last_err}; trying fallback format"
                )
        if raw_clip is None:
            log(f"[news-media] clip download failed {video['id']}: {last_err}")
            return False

        # Probe 3 candidate offsets inside the downloaded window to pick the visually richest 5s cut
        best_off = 0.0
        best_score = -1.0
        probe_offsets = [0.5, max(0.5, (win_dur - CLIP_SEC) * 0.5), max(0.5, win_dur - CLIP_SEC - 0.5)]
        scored_frames: list[tuple[float, float, Path]] = []
        for idx, off in enumerate(probe_offsets):
            cand_jpg = raw_dir / f"probe_{idx}.jpg"
            if grab_frame(raw_clip, cand_jpg, min(win_dur - 0.5, off + 1.5)):
                sc = _frame_visual_richness(cand_jpg)
                scored_frames.append((sc, off, cand_jpg))
                if sc > best_score:
                    best_score = sc
                    best_off = off

        # Encode crisp 5-second muted 720p H.264 sub-clip
        tmp = out_path.with_suffix(".tmp.mp4")
        enc = subprocess.run(
            [
                "nice", "-n", "15", "ffmpeg", "-v", "error", "-y", "-threads", "2",
                "-ss", f"{best_off:.2f}", "-i", str(raw_clip), "-t", str(CLIP_SEC), "-an",
                "-vf", "scale=1280:-2,fps=30", "-c:v", "libx264", "-preset", "veryfast",
                "-crf", "24", "-pix_fmt", "yuv420p", "-movflags", "+faststart", str(tmp),
            ],
            capture_output=True,
            text=True,
            timeout=180,
        )
        if enc.returncode != 0 or not tmp.exists() or tmp.stat().st_size < 15_000:
            log(f"[news-media] clip encode failed: {enc.stderr.strip()[-200:]}")
            tmp.unlink(missing_ok=True)
            return False
        tmp.replace(out_path)

        # Save poster frame (near end of the 5s clip so video->photo crossfade feels continuous)
        if not grab_frame(out_path, poster_path, max(0.5, CLIP_SEC - 0.25)):
            grab_frame(out_path, poster_path, 1.0)

        # Save a distinct second frame from another part of the raw window for Scene 2 fallback
        alt_off = max(0.5, win_dur - 1.2) if best_off < win_dur * 0.4 else 0.8
        if not grab_frame(raw_clip, extra_frame_path, alt_off):
            if poster_path.exists():
                shutil.copyfile(poster_path, extra_frame_path)
        return True
    except subprocess.TimeoutExpired:
        log(f"[news-media] clip timeout {video['id']}")
        return False
    finally:
        shutil.rmtree(raw_dir, ignore_errors=True)


def _prune_old(keep_name: str) -> None:
    if not MEDIA_ROOT.is_dir():
        return
    dirs = sorted((d for d in MEDIA_ROOT.iterdir() if d.is_dir()), key=lambda d: d.stat().st_mtime, reverse=True)
    for d in dirs[KEEP_JOB_DIRS:]:
        if d.name != keep_name:
            shutil.rmtree(d, ignore_errors=True)


def _rel(p: Path) -> str:
    return str(p.relative_to(PUBLIC_DIR)).replace("\\", "/")


def _load_meta(meta_path: Path) -> dict[str, Any] | None:
    try:
        if not meta_path.is_file():
            return None
        data = json.loads(meta_path.read_text(encoding="utf-8"))
        return data if isinstance(data, dict) else None
    except Exception:
        return None


def _save_meta(meta_path: Path, payload: dict[str, Any]) -> None:
    tmp = meta_path.with_suffix(".json.tmp")
    tmp.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
    tmp.replace(meta_path)


def _cached_video_for_group(
    query: str,
    clip_path: Path,
    poster_path: Path,
    meta: dict[str, Any] | None,
) -> dict[str, Any] | None:
    if not query or not meta or meta.get("query") != query:
        return None
    if not (clip_path.exists() and clip_path.stat().st_size > 15_000 and poster_path.exists()):
        return None
    video = meta.get("video")
    if isinstance(video, dict) and video.get("id"):
        return video
    return None


def attach_news_media(job_dir: Path, script: dict[str, Any], story_date: date | None, log: Log) -> int:
    """Mutates script scenes in place (adds 'media'); returns how many scenes got media."""
    scenes = [s for s in script.get("scenes") or [] if isinstance(s, dict)]
    slug = re.sub(r"[^a-z0-9-]", "-", job_dir.name.lower())[:60] or "job"
    out_dir = MEDIA_ROOT / slug
    out_dir.mkdir(parents=True, exist_ok=True)
    _prune_old(slug)
    after = (story_date or date.today()) - timedelta(days=1)

    groups: dict[str, list[dict[str, Any]]] = {}
    for sc in scenes:
        key = str(sc.get("mediaQuery") or sc.get("sourceUrl") or "").strip()
        if key:
            groups.setdefault(key, []).append(sc)

    # Pre-seed used_video_ids from valid cached clips so uncached stories never steal a cached story's clip.
    used_video_ids: set[str] = set()
    for group in groups.values():
        query = str(group[0].get("mediaQuery") or "").strip()
        sid0 = re.sub(r"[^a-zA-Z0-9_-]", "_", str(group[0].get("id")))
        cached_video = _cached_video_for_group(
            query,
            out_dir / f"{sid0}.mp4",
            out_dir / f"{sid0}_poster.jpg",
            _load_meta(out_dir / f"{sid0}_meta.json"),
        )
        if cached_video:
            used_video_ids.add(str(cached_video["id"]))

    attached = 0
    for key, group in groups.items():
        query = str(group[0].get("mediaQuery") or "").strip()
        urls = [
            str(s.get("sourceUrl")).strip()
            for s in group
            if str(s.get("sourceUrl") or "").strip().startswith("http")
        ]
        unique_urls = list(dict.fromkeys(urls))
        source_url = unique_urls[0] if unique_urls else ""
        label = str(group[0].get("mediaLabel") or "").strip()[:24]
        source_host = urlparse(source_url).netloc.removeprefix("www.") if source_url else ""
        sid0 = re.sub(r"[^a-zA-Z0-9_-]", "_", str(group[0].get("id")))

        clip_path = out_dir / f"{sid0}.mp4"
        poster_path = out_dir / f"{sid0}_poster.jpg"
        extra_frame_path = out_dir / f"{sid0}_frame2.jpg"
        meta_path = out_dir / f"{sid0}_meta.json"
        cached_meta = _load_meta(meta_path)
        meta_dirty = False

        video = _cached_video_for_group(query, clip_path, poster_path, cached_meta)
        if video:
            used_video_ids.add(str(video["id"]))
            log(f"[news-media] cache hit <- {video['id']} ({video.get('channel', '')})")
        elif query:
            candidates = search_news_videos(query, after, log, exclude_video_ids=used_video_ids, limit=3)
            for idx, cand in enumerate(candidates):
                if download_clip(cand, clip_path, poster_path, extra_frame_path, log):
                    video = cand
                    used_video_ids.add(str(video["id"]))
                    meta_dirty = True
                    break
                if idx + 1 < len(candidates):
                    log(f"[news-media] trying fallback candidate {idx + 2}/{len(candidates)} for '{query[:45]}'")
            if candidates and not video:
                log(f"[news-media] all {len(candidates)} video candidate(s) failed for '{query[:45]}'")

        img_path = out_dir / f"{sid0}_img.jpg"
        img1_page_url = str((cached_meta or {}).get("img1_page_url") or "")
        img1_url = str((cached_meta or {}).get("img1_url") or "")
        img1_host = str((cached_meta or {}).get("img1_host") or source_host)
        has_img = img_path.exists() and img_path.stat().st_size > 0
        if not has_img:
            for u in unique_urls:
                fetched_url = fetch_article_image_with_url(u, img_path, log)
                if fetched_url:
                    has_img = True
                    img1_page_url = u
                    img1_url = fetched_url
                    img1_host = urlparse(u).netloc.removeprefix("www.")
                    meta_dirty = True
                    break
        source_host = img1_host or source_host

        img2_path = out_dir / f"{sid0}_img2.jpg"
        img2_host = str((cached_meta or {}).get("img2_host") or "")
        has_img2 = img2_path.exists() and img2_path.stat().st_size > 0
        if not video and has_img and len(group) >= 2 and not has_img2:
            alt_urls: list[str] = []
            if len(urls) >= 2 and urls[1] != img1_page_url:
                alt_urls.append(urls[1])
            for u in unique_urls:
                if u != img1_page_url and u not in alt_urls:
                    alt_urls.append(u)
            for u2 in alt_urls:
                fetched2 = fetch_article_image_with_url(u2, img2_path, log, skip_img_url=img1_url or None)
                if fetched2:
                    has_img2 = True
                    img2_host = urlparse(u2).netloc.removeprefix("www.")
                    meta_dirty = True
                    log(f"[news-media] scene2 distinct image <- {u2}")
                    break

        if meta_dirty or (video and not meta_path.exists()):
            _save_meta(
                meta_path,
                {
                    "query": query,
                    "video": video,
                    "img1_page_url": img1_page_url,
                    "img1_url": img1_url,
                    "img1_host": img1_host,
                    "img2_host": img2_host,
                },
            )

        media_slots: list[dict[str, Any]] = []
        if video and clip_path.exists():
            credit = f"วิดีโอข่าว: {video['channel']}"
            slot1: dict[str, Any] = {
                "type": "video",
                "src": _rel(clip_path),
                "credit": credit,
                "durationSec": CLIP_SEC,
            }
            if poster_path.exists():
                slot1["poster"] = _rel(poster_path)
            elif has_img:
                slot1["poster"] = _rel(img_path)
            media_slots.append(slot1)
            log(f"[news-media] clip <- {video['id']} ({video['channel']}: {video['title'][:60]})")

        if has_img:
            media_slots.append(
                {
                    "type": "image",
                    "src": _rel(img_path),
                    "credit": f"ภาพข่าว: {source_host}" if source_host else "ภาพประกอบข่าว",
                }
            )
            if not video and has_img2 and img2_path.exists():
                media_slots.append(
                    {
                        "type": "image",
                        "src": _rel(img2_path),
                        "credit": f"ภาพข่าว: {img2_host}" if img2_host else "ภาพประกอบข่าว",
                    }
                )
        elif video:
            thumb_path = out_dir / f"{sid0}_thumb.jpg"
            if extra_frame_path.exists():
                media_slots.append(
                    {
                        "type": "image",
                        "src": _rel(extra_frame_path),
                        "credit": f"ภาพข่าว: {video['channel']}",
                    }
                )
            elif fetch_youtube_thumbnail(video["id"], thumb_path, log):
                media_slots.append(
                    {
                        "type": "image",
                        "src": _rel(thumb_path),
                        "credit": f"ภาพข่าว: {video['channel']}",
                    }
                )

        # If only 1 image was found (no video) and story has 2 scenes, share it across both scenes with different pan
        if len(media_slots) == 1 and len(group) >= 2 and media_slots[0]["type"] == "image":
            media_slots.append({**media_slots[0]})

        for sc, slot in zip(group, media_slots):
            if label:
                slot = {**slot, "label": label}
            sc["media"] = slot
            attached += 1
        log(f"[news-media] story '{key[:50]}': {len(media_slots)} media for {len(group)} scene(s)")

    script_path = job_dir / "script.json"
    tmp = script_path.with_suffix(".json.tmp")
    tmp.write_text(json.dumps(script, ensure_ascii=False, indent=2), encoding="utf-8")
    tmp.replace(script_path)
    return attached


# ---------------------------------------------------------------------------
# Research freshness guard: AI research sometimes returns last year's stories for the same date.
# ---------------------------------------------------------------------------
PUB_PATTERNS = (
    re.compile(r'(?:article:published_time|og:published_time|datePublished|pubdate|publish-date|date)["\'][^>]*?content=["\'](\d{4}-\d{2}-\d{2})', re.I),
    re.compile(r'content=["\'](\d{4}-\d{2}-\d{2})[^"\']*["\'][^>]*(?:article:published_time|datePublished)', re.I),
    re.compile(r'"datePublished"\s*:\s*"(\d{4}-\d{2}-\d{2})', re.I),
    re.compile(r'<time[^>]+datetime=["\'](\d{4}-\d{2}-\d{2})', re.I),
)
URL_RE = re.compile(r"https?://[^\s)\]>\"'`]+")
URL_YEAR_RE = re.compile(r"/(20\d{2})[/-](\d{1,2})(?:[/-](\d{1,2}))?(?:[/-]|$)")


def page_published_date(url: str) -> date | None:
    m = URL_YEAR_RE.search(urlparse(url).path)
    if m:
        try:
            return date(int(m.group(1)), int(m.group(2)), int(m.group(3) or 1))
        except ValueError:
            pass
    try:
        raw = _http_get(url, 600_000, timeout=12).decode("utf-8", "replace")
    except Exception:
        return None
    for pat in PUB_PATTERNS:
        mm = pat.search(raw)
        if mm:
            try:
                return date.fromisoformat(mm.group(1))
            except ValueError:
                continue
    return None


def split_stories(research_md: str) -> list[tuple[str, str]]:
    parts = re.split(r"(?m)^(#{2,4} .+)$", research_md)
    out: list[tuple[str, str]] = []
    for i in range(1, len(parts) - 1, 2):
        out.append((parts[i].lstrip("# ").strip(), parts[i + 1]))
    return out


def check_research_freshness(research_md: str, story_date: date, log: Log, max_age_days: int = 3) -> tuple[list[str], int]:
    """Return (stale story headings, fresh-or-unverified story count) for stories that cite URLs."""
    stale: list[str] = []
    ok = 0
    for heading, body in split_stories(research_md):
        urls = list(dict.fromkeys(URL_RE.findall(body)))[:3]
        if not urls:
            continue
        dates = [d for d in (page_published_date(u.rstrip(".,")) for u in urls) if d]
        old = [d for d in dates if (story_date - d).days > max_age_days]
        if dates and len(old) == len(dates):
            stale.append(f"{heading[:90]} (แหล่งข่าวลงวันที่ {', '.join(sorted({d.isoformat() for d in old}))})")
            log(f"[news-fresh] STALE: {heading[:70]} -> {[d.isoformat() for d in dates]}")
        else:
            ok += 1
            log(f"[news-fresh] ok: {heading[:70]} -> {[d.isoformat() for d in dates] or 'unverified'}")
    return stale, ok
