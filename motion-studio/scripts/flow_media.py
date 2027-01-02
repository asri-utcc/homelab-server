#!/usr/bin/env python3
"""Smart Google Flow AI Scene Illustration stage for Motion Studio & Daily Clips.

Selectively generates 0..5 vertical (9:16) scene illustrations via `/home/dev/.local/bin/google-flow`
only for scenes where AI imagery genuinely elevates storytelling:
  - news    : 0 images (uses real news footage/photos via news_media.py)
  - tech    : 0..2 images (only conceptual/real-world scenes; 0 when diagrams/UI are better)
  - health  : 2..4 images (lifestyle, nutrition, anatomy/posture mixed with motion graphics)
  - history : 3..5 images (cinematic historical documentary reconstructions)
  - islamic : 2..4 images (strictly aniconic sacred architecture, light, nature — NO people/faces)

Images are saved both as full-resolution originals in `/home/dev/.gemini/outputs/google-flow/`
and optimized 1080x1920 JPEGs in `public/flow-media/<job_id>/` so Remotion bundles them cleanly
to remote worker nodes (`asridaytrade`, `servergigi`). Any failure or auth gate falls back
gracefully to standard Motion Studio visuals without breaking unattended cron runs.
"""

from __future__ import annotations

import fcntl
import json
import os
import re
import shutil
import subprocess
from pathlib import Path
from typing import Any, Callable

BASE_DIR = Path("/home/dev/.local/share/motion-studio")
PUBLIC_DIR = BASE_DIR / "public"
FLOW_PUBLIC_ROOT = PUBLIC_DIR / "flow-media"
FLOW_OUTPUT_DIR = Path("/home/dev/.gemini/outputs/google-flow")
GOOGLE_FLOW_BIN = "/home/dev/.local/bin/google-flow"
DASHBOARD_ORIGIN = "https://homelab.tail285279.ts.net"

HARD_MAX_IMAGES = 5
KEEP_JOB_DIRS = 8
GEN_TIMEOUT_MS = 150_000
SUBPROC_TIMEOUT_SEC = 190

SLOT_POLICIES: dict[str, dict[str, int | bool]] = {
    "news": {"enabled": False, "minImages": 0, "maxImages": 0},
    "tech": {"enabled": True, "minImages": 0, "maxImages": 2},
    "health": {"enabled": True, "minImages": 0, "maxImages": 2},
    "history": {"enabled": True, "minImages": 1, "maxImages": 3},
    "islamic": {"enabled": True, "minImages": 1, "maxImages": 2},
}

# Self-contained animated visual worlds — never overwrite scenes with static Flow JPEGs
PURE_WORLD_STYLES = frozenset({"look-47", "look-48", "look-49", "look-50", "look-51"})

ANICONIC_FORBIDDEN_RE = re.compile(
    r"\b(person|people|human|humans|man|men|woman|women|boy|girl|child|children|face|faces|"
    r"portrait|portraits|prophet|prophets|messenger|crowd|crowds|figure|figures|silhouette|"
    r"silhouettes|hand|hands| praying man| praying woman|muslim man|muslim woman|animal|animals|bird|birds)\b",
    re.I,
)

TECH_VISUAL_WORTHY_RE = re.compile(
    r"(อวกาศ|ดาวเทียม|ดาวหาง|gps|โซลาร์|solar|แสงอาทิตย์|รถยนต์|รถไฟฟ้า|\bev\b|เบรก|แบตเตอรี่|ไฟเบอร์|fiber|"
    r"สมอง|ai\b|เอไอ|หุ่นยนต์|robot|ควอนตัม|quantum|แผ่นดินไหว|คลื่นเสียง|หูฟัง|คลื่น|พลังงาน|"
    r"เซิร์ฟเวอร์|สายเคเบิล|ใต้ทะเล|ชิป|แผ่นเวเฟอร์|กล้อง|เรดาร์|ธรรมชาติ|อนาคต|"
    r"แอโรเจล|aerogel|วัสดุ|นาโน|ห้องแล็บ|นักวิทยาศาสตร์|โรงงาน|เครื่องปฏิกรณ์|ฟิวชัน|เลเซอร์|"
    r"เรือ|เครื่องบิน|รถไฟ|สะพาน|เขื่อน|ภูเขา|มหาสมุทร|กล้องโทรทรรศน์|สถาปัตยกรรม|สถานที่)",
    re.I,
)

LogFn = Callable[[str], None]


def resolve_flow_policy(request: dict[str, Any], script: dict[str, Any]) -> dict[str, Any]:
    """Determine {enabled, minImages, maxImages, session, haltOnGate, slot} for this job."""
    slot = str(request.get("slot") or "").strip().lower()
    content_mode = str(request.get("contentMode") or "").strip().lower()
    sacred = content_mode == "sacred" or slot == "islamic"
    if sacred and not slot:
        slot = "islamic"

    style_id = str(request.get("styleId") or "").strip().lower()
    if style_id in PURE_WORLD_STYLES:
        return {
            "enabled": False,
            "minImages": 0,
            "maxImages": 0,
            "session": "",
            "haltOnGate": False,
            "slot": slot or "general",
            "sacred": False,
        }

    # Never attach synthetic AI images to real news broadcasts
    if request.get("newsMedia") or slot == "news" or content_mode == "news":
        return {
            "enabled": False,
            "minImages": 0,
            "maxImages": 0,
            "session": "",
            "haltOnGate": False,
            "slot": "news",
            "sacred": False,
        }

    raw_cfg = request.get("flowImages")
    env_mode = str(os.environ.get("MS_FLOW_IMAGES") or "").strip().lower()
    session = str(os.environ.get("FLOW_SESSION") or "").strip()
    halt_on_gate = str(os.environ.get("FLOW_HALT_ON_GATE") or "").strip().lower() in ("1", "true", "yes")

    base = dict(SLOT_POLICIES.get(slot, {"enabled": False, "minImages": 0, "maxImages": 3}))
    enabled = bool(base["enabled"])
    min_imgs = int(base["minImages"])
    max_imgs = int(base["maxImages"])

    if isinstance(raw_cfg, dict):
        if "enabled" in raw_cfg:
            enabled = bool(raw_cfg.get("enabled"))
        mode_str = str(raw_cfg.get("mode") or "").strip().lower()
        if mode_str in ("off", "0", "false", "none"):
            enabled = False
        elif mode_str == "auto":
            enabled = bool(SLOT_POLICIES.get(slot, {"enabled": True})["enabled"])
        elif mode_str.isdigit():
            n = max(0, min(HARD_MAX_IMAGES, int(mode_str)))
            enabled = n > 0
            min_imgs = min(min_imgs, n) if slot == "tech" else max(1, min(n, min_imgs))
            max_imgs = n
        if raw_cfg.get("minImages") is not None:
            try:
                min_imgs = max(0, min(HARD_MAX_IMAGES, int(raw_cfg["minImages"])))
            except (TypeError, ValueError):
                pass
        if raw_cfg.get("maxImages") is not None:
            try:
                max_imgs = max(0, min(HARD_MAX_IMAGES, int(raw_cfg["maxImages"])))
            except (TypeError, ValueError):
                pass
        if raw_cfg.get("session"):
            session = str(raw_cfg["session"]).strip()
        if raw_cfg.get("haltOnGate") is not None:
            halt_on_gate = bool(raw_cfg["haltOnGate"])
    elif isinstance(raw_cfg, bool):
        enabled = raw_cfg
        if enabled and max_imgs <= 0:
            min_imgs, max_imgs = 1, 3
    elif isinstance(raw_cfg, int):
        n = max(0, min(HARD_MAX_IMAGES, int(raw_cfg)))
        enabled = n > 0
        min_imgs = min(min_imgs, n)
        max_imgs = n
    elif isinstance(raw_cfg, str):
        val = raw_cfg.strip().lower()
        if val in ("off", "0", "false", "none"):
            enabled = False
        elif val in ("auto", "on", "true"):
            enabled = True
            if max_imgs <= 0:
                min_imgs, max_imgs = 1, 3
        elif val.isdigit():
            n = max(0, min(HARD_MAX_IMAGES, int(val)))
            enabled = n > 0
            min_imgs = min(min_imgs, n)
            max_imgs = n

    if env_mode in ("off", "0", "false", "none"):
        enabled = False
    elif env_mode.isdigit():
        n = max(0, min(HARD_MAX_IMAGES, int(env_mode)))
        enabled = n > 0
        min_imgs = min(min_imgs, n)
        max_imgs = n

    max_imgs = max(0, min(HARD_MAX_IMAGES, max_imgs))
    min_imgs = max(0, min(min_imgs, max_imgs))
    if max_imgs == 0:
        enabled = False

    return {
        "enabled": enabled,
        "minImages": min_imgs,
        "maxImages": max_imgs,
        "session": session,
        "haltOnGate": halt_on_gate,
        "slot": slot or "general",
        "sacred": sacred,
    }


def list_eligible_scenes(script: dict[str, Any], *, sacred: bool, slot: str) -> list[dict[str, Any]]:
    """Return scenes eligible for a Google Flow illustration."""
    scenes = [s for s in (script.get("scenes") or []) if isinstance(s, dict) and s.get("id")]
    eligible: list[dict[str, Any]] = []
    total = len(scenes)

    for idx, sc in enumerate(scenes):
        if sc.get("media"):
            continue
        if sacred:
            kind = str(sc.get("kind") or "").strip().lower()
            # Never replace Quran/Hadith Arabic evidence cards, numeric CountUp stats, or closing dua CTA
            if kind in ("evidence", "stat", "cta") or sc.get("arabic"):
                continue
            if idx == total - 1 and total >= 3:
                continue
            eligible.append({"index": idx, "scene": sc})
        else:
            vis = sc.get("visual")
            vtype = str(vis.get("type") if isinstance(vis, dict) else (vis or "")).strip().lower()
            # Keep structured numeric stats & side-by-side comparisons in pure Motion Graphics when possible
            if vtype in ("stat", "compare") and total >= 5:
                continue
            # Leave final CTA scene clean when there are plenty of scenes
            if idx == total - 1 and total >= 6:
                continue
            eligible.append({"index": idx, "scene": sc})

    # If filtering was too strict and left nothing while scenes exist (non-sacred), allow hook/middle scenes
    if not eligible and not sacred and scenes:
        for idx, sc in enumerate(scenes[:-1] or scenes):
            if not sc.get("media"):
                eligible.append({"index": idx, "scene": sc})

    return eligible


def sanitize_english_prompt(raw_prompt: str, *, sacred: bool, slot: str) -> str:
    """Clean and enforce safety/framing guardrails on every Google Flow prompt."""
    p = re.sub(r"\s+", " ", str(raw_prompt or "")).strip().strip('"').strip("'")
    if sacred:
        p = ANICONIC_FORBIDDEN_RE.sub("serene sacred light", p)
        p = re.sub(r"\s+", " ", p).strip()
        prefix = (
            "Serene aniconic Islamic architectural and natural fine-art photography, "
            "tranquil spiritual atmosphere, soft golden and indigo illumination, "
        )
        suffix = (
            ", strictly aniconic, empty peaceful space, NO people, NO human figures, "
            "NO faces, NO silhouettes, NO animals, vertical 9:16 portrait composition, "
            "clean framing, no text, no letters, no Arabic script, no watermark"
        )
        return f"{prefix}{p}{suffix}"[:900]

    style_hint = {
        "health": "Editorial health and wellness photography, natural warm daylight, clean realistic detail, ",
        "history": "Cinematic historical documentary photography, period-accurate details, rich dramatic lighting, National Geographic quality, ",
        "tech": "Sleek modern technology macro and conceptual photography, crisp studio lighting, ",
    }.get(slot, "Cinematic editorial illustration, rich lighting, high detail, ")

    suffix = (
        ", vertical 9:16 portrait composition, main subject clearly framed in the center area, "
        "high resolution, photorealistic, NO text, NO letters, NO numbers, NO labels, NO watermark"
    )
    if not p.lower().startswith(("editorial", "cinematic", "sleek", "photorealistic", "macro", "warm")):
        p = f"{style_hint}{p}"
    return f"{p}{suffix}"[:900]


def _build_planner_prompt(
    *,
    topic: str,
    slot: str,
    sacred: bool,
    min_images: int,
    max_images: int,
    eligible: list[dict[str, Any]],
) -> str:
    scene_lines: list[str] = []
    for item in eligible:
        idx = item["index"]
        sc = item["scene"]
        sid = sc.get("id")
        vis = sc.get("visual")
        vtype = sc.get("kind") if sacred else (vis.get("type") if isinstance(vis, dict) else vis)
        title = str(sc.get("title") or "").strip()
        nar = str(sc.get("narration") or "").strip()[:180]
        scene_lines.append(f'- sceneId="{sid}" (ซีนที่ {idx + 1}, type={vtype}): title="{title}" | narration="{nar}"')

    slot_guidance = {
        "tech": (
            "หมวดเทคโนโลยี: เลือกเฉพาะซีนที่ภาพถ่าย/ภาพแนวคิดสมจริงช่วยให้เข้าใจดีขึ้นจริงๆ (เช่น ดาวเทียม, ไฟเบอร์ออปติก, รถ EV, แบตเตอรี่, ฮาร์ดแวร์จริง) "
            "หากเนื้อหาเหมาะกับกราฟิกไดอะแกรม/โค้ด/UI อยู่แล้ว ให้ตอบ items เป็น [] (0 ภาพ) ได้เลย ไม่ต้องฝืนใส่"
        ),
        "health": (
            f"หมวดสุขภาพ: เลือก {min_images} ถึง {max_images} ซีนที่ภาพถ่ายสมจริงช่วยเล่าเรื่องได้ดีที่สุด "
            "(เช่น ซีนเปิดเรื่อง Hook, พฤติกรรมสุขภาพ, อาหารโภชนาการ, การนอน, สรีระ/อวัยวะแบบเข้าใจง่าย) เว้นซีนตัวเลข/เช็กลิสต์ไว้ให้เป็น Motion Graphics"
        ),
        "history": (
            f"หมวดประวัติศาสตร์: เลือก {min_images} ถึง {max_images} ซีนสำคัญ เพื่อสร้างภาพแนวสารคดีประวัติศาสตร์ย้อนยุคสมจริง "
            "(สถานที่โบราณ, สิ่งประดิษฐ์, บรรยากาศยุคสมัย, แผนที่/เหตุการณ์สำคัญ)"
        ),
        "islamic": (
            f"หมวดศาสนาอิสลาม (Sacred): เลือก {min_images} ถึง {max_images} ซีน เพื่อสร้างภาพบรรยากาศเชิงสัญลักษณ์อันสงบงาม "
            "กฎเหล็กเด็ดขาด: ห้ามมีภาพคน ห้ามมีใบหน้ามนุษย์ ห้ามมีเงาร่างคน ห้ามมีท่านนบี ห้ามมีสัตว์ และห้ามมีตัวอักษรใดๆ ในภาพ! "
            "ให้ใช้สถาปัตยกรรมมัสยิด ซุ้มมิหฺรอบ แสงแดดยามรุ่งอรุณ ท้องฟ้ายามค่ำคืน ดวงดาว ตะเกียงโบราณ ลวดลายเรขาคณิต หรือธรรมชาติอันสงบแทนเท่านั้น"
        ),
    }.get(slot, f"เลือก {min_images} ถึง {max_images} ซีนที่เหมาะกับการใช้ภาพประกอบ AI มากที่สุด")

    return (
        "คุณคือผู้กำกับศิลป์ (Art Director) ของรายการวิดีโอสั้น 9:16\n"
        f"หัวข้อคลิป: {topic}\n"
        f"นโยบายการเลือกภาพ: {slot_guidance}\n"
        f"เพดานจำนวนภาพ: อย่างน้อย {min_images} ภาพ และไม่เกิน {max_images} ภาพ (ห้ามเกิน {HARD_MAX_IMAGES} ภาพเด็ดขาด)\n\n"
        "รายการซีนที่สามารถใส่ภาพได้:\n"
        + "\n".join(scene_lines)
        + "\n\n"
        "ให้ตอบกลับเป็น JSON เท่านั้น (ห้ามมีคำอธิบายนอก JSON) ตามโครงสร้างนี้:\n"
        "{\n"
        '  "items": [\n'
        "    {\n"
        '      "sceneId": "<รหัส sceneId จากรายการด้านบน>",\n'
        '      "prompt": "<English image generation prompt 40-75 words, vivid cinematic detail, vertical 9:16, NO text/letters/numbers/watermarks in the image>",\n'
        '      "caption": "<คำบรรยายสั้นๆ ภาษาไทย 3-7 คำ สอดคล้องกับซีน>"\n'
        "    }\n"
        "  ]\n"
        "}\n"
    )


def _fallback_plan(
    *,
    topic: str,
    slot: str,
    sacred: bool,
    min_images: int,
    max_images: int,
    eligible: list[dict[str, Any]],
) -> list[dict[str, str]]:
    if not eligible or max_images <= 0:
        return []
    if slot == "tech":
        blob = f"{topic} " + " ".join(str(x["scene"].get("narration") or "") for x in eligible)
        if not TECH_VISUAL_WORTHY_RE.search(blob):
            return []
        target = min(1, len(eligible), max_images)
    else:
        target = max(min_images, min(max_images, max(1, len(eligible) // 2 + 1)))
        target = min(target, len(eligible), HARD_MAX_IMAGES)

    if target <= 0:
        return []

    # Evenly space chosen scenes across eligible list
    chosen: list[dict[str, Any]] = []
    if target >= len(eligible):
        chosen = list(eligible[:target])
    else:
        for i in range(target):
            pos = int(round(i * (len(eligible) - 1) / max(1, target - 1))) if target > 1 else 0
            cand = eligible[pos]
            if cand not in chosen:
                chosen.append(cand)

    out: list[dict[str, str]] = []
    for item in chosen[:HARD_MAX_IMAGES]:
        sc = item["scene"]
        sid = str(sc.get("id"))
        title = str(sc.get("title") or topic).strip()
        if sacred:
            raw_p = (
                "grand serene mosque courtyard and geometric mashrabiya archway bathed in soft golden dawn rays "
                "and tranquil mist, peaceful spiritual ambiance, intricate architectural craftsmanship"
            )
        elif slot == "history":
            raw_p = (
                f"dramatic historical documentary scene representing {topic}, authentic ancient architecture, "
                "warm torchlight and atmospheric dust motes, museum-grade realism"
            )
        elif slot == "health":
            raw_p = (
                f"healthy lifestyle and medical wellness scene illustrating {title}, warm morning sunlight, "
                "calm uplifting atmosphere, natural colors, shallow depth of field"
            )
        else:
            raw_p = (
                f"modern high-tech conceptual scene illustrating {title}, clean engineering detail, "
                "subtle volumetric lighting, shallow depth of field"
            )
        out.append(
            {
                "sceneId": sid,
                "prompt": sanitize_english_prompt(raw_p, sacred=sacred, slot=slot),
                "caption": title[:36],
            }
        )
    return out


def plan_flow_scenes(
    job_dir: Path,
    script: dict[str, Any],
    request: dict[str, Any],
    policy: dict[str, Any],
    log: LogFn,
) -> list[dict[str, str]]:
    """Use AI director (with deterministic fallback) to pick 0..5 scenes & English prompts."""
    import studio_job as sj

    sacred = bool(policy["sacred"])
    slot = str(policy["slot"])
    min_images = int(policy["minImages"])
    max_images = int(policy["maxImages"])

    eligible = list_eligible_scenes(script, sacred=sacred, slot=slot)
    if not eligible or max_images <= 0:
        return []

    # Cap max_images so non-history clips keep a healthy mix of motion-graphic scenes
    total_scenes = len(script.get("scenes") or [])
    if slot in ("health", "islamic") and total_scenes >= 3:
        max_images = min(max_images, max(2, total_scenes - 2))
    max_images = min(max_images, len(eligible), HARD_MAX_IMAGES)
    min_images = min(min_images, max_images)

    topic = str(request.get("topic") or script.get("title") or "").strip()
    valid_ids = {str(x["scene"].get("id")): x["scene"] for x in eligible}

    planner_prompt = _build_planner_prompt(
        topic=topic,
        slot=slot,
        sacred=sacred,
        min_images=min_images,
        max_images=max_images,
        eligible=eligible,
    )

    planned: list[dict[str, str]] = []
    try:
        agy_res = sj.run_agy_with_fallback(
            job_dir,
            planner_prompt,
            primary_model="gemini-4-hydrogen-low",
            fallback_model="gemini-4-carbon-low",
            timeout=90,
            task="video.research",
        )
        raw_out = agy_res[0] if isinstance(agy_res, tuple) else str(agy_res)
        parsed = sj.extract_json_object(raw_out)
        items = (parsed or {}).get("items") if isinstance(parsed, dict) else None
        if isinstance(items, list):
            seen: set[str] = set()
            for it in items:
                if not isinstance(it, dict):
                    continue
                sid = str(it.get("sceneId") or "").strip()
                raw_p = str(it.get("prompt") or "").strip()
                if not sid or sid not in valid_ids or sid in seen or len(raw_p) < 12:
                    continue
                seen.add(sid)
                caption = str(it.get("caption") or "").strip()[:42]
                planned.append(
                    {
                        "sceneId": sid,
                        "prompt": sanitize_english_prompt(raw_p, sacred=sacred, slot=slot),
                        "caption": caption,
                    }
                )
                if len(planned) >= max_images:
                    break
            # Respect AI returning [] for tech when no image is needed!
            if slot == "tech" and len(items) == 0:
                log("[flow-media] AI planner decided 0 images needed for this tech clip")
                return []
    except Exception as exc:
        log(f"[flow-media] AI planner fallback ({exc})")

    if len(planned) < min_images:
        fb = _fallback_plan(
            topic=topic,
            slot=slot,
            sacred=sacred,
            min_images=min_images,
            max_images=max_images,
            eligible=eligible,
        )
        existing_ids = {p["sceneId"] for p in planned}
        for item in fb:
            if len(planned) >= max_images:
                break
            if item["sceneId"] not in existing_ids:
                planned.append(item)
                existing_ids.add(item["sceneId"])

    return planned[:HARD_MAX_IMAGES]


def _optimize_for_public_bundle(src_img: Path, dst_jpg: Path) -> tuple[int, int]:
    """Convert/crop generated image to crisp 1080x1920 JPEG in public/flow-media/<job>/."""
    from PIL import Image, ImageOps

    dst_jpg.parent.mkdir(parents=True, exist_ok=True)
    with Image.open(src_img) as im:
        rgb = ImageOps.exif_transpose(im).convert("RGB")
        w, h = rgb.size
        target_w, target_h = 1080, 1920
        target_ratio = target_w / target_h
        cur_ratio = w / max(1, h)
        if abs(cur_ratio - target_ratio) > 0.02:
            if cur_ratio > target_ratio:
                new_w = int(round(h * target_ratio))
                left = max(0, (w - new_w) // 2)
                rgb = rgb.crop((left, 0, left + new_w, h))
            else:
                new_h = int(round(w / target_ratio))
                top = max(0, (h - new_h) // 2)
                rgb = rgb.crop((0, top, w, top + new_h))
        rgb = rgb.resize((target_w, target_h), Image.Resampling.LANCZOS)
        tmp = dst_jpg.with_suffix(".tmp.jpg")
        rgb.save(tmp, "JPEG", quality=90, optimize=True)
        tmp.replace(dst_jpg)
        return target_w, target_h


def _prune_old_public_dirs(keep: int = KEEP_JOB_DIRS) -> None:
    if not FLOW_PUBLIC_ROOT.is_dir():
        return
    dirs = [d for d in FLOW_PUBLIC_ROOT.iterdir() if d.is_dir()]
    if len(dirs) <= keep:
        return
    dirs.sort(key=lambda p: p.stat().st_mtime, reverse=True)
    for old_d in dirs[keep:]:
        shutil.rmtree(old_d, ignore_errors=True)


def _make_view_url(abs_path: Path) -> str:
    return f"{DASHBOARD_ORIGIN}/api/gemini/local-image?path={abs_path}"


def _make_download_url(abs_path: Path) -> str:
    return f"{DASHBOARD_ORIGIN}/api/gemini/local-file?path={abs_path}&download=1"


def attach_flow_media(
    job_dir: Path,
    script: dict[str, Any],
    request: dict[str, Any],
    log: LogFn,
) -> dict[str, Any]:
    """Plan, generate via Google Flow, cache in public/flow-media/<job>/, and attach scene['flowImage']."""
    import studio_job as sj

    policy = resolve_flow_policy(request, script)
    if not policy["enabled"]:
        return {"ok": True, "enabled": False, "count": 0, "images": []}

    if not Path(GOOGLE_FLOW_BIN).exists():
        log(f"[flow-media] skipped: {GOOGLE_FLOW_BIN} not found")
        return {"ok": False, "enabled": True, "count": 0, "error": "google-flow CLI missing", "images": []}

    job_slug = sj.safe_slug(str(request.get("id") or job_dir.name))
    public_job_dir = FLOW_PUBLIC_ROOT / job_slug
    FLOW_OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
    manifest_path = job_dir / "flow_images.json"

    lock_fp = open("/tmp/google-flow-media.lock", "w", encoding="utf-8")
    try:
        fcntl.flock(lock_fp.fileno(), fcntl.LOCK_EX)
        return _attach_flow_media_locked(job_dir, script, request, policy, job_slug, public_job_dir, manifest_path, log)
    finally:
        try:
            fcntl.flock(lock_fp.fileno(), fcntl.LOCK_UN)
        except Exception:
            pass
        lock_fp.close()


def _attach_flow_media_locked(
    job_dir: Path,
    script: dict[str, Any],
    request: dict[str, Any],
    policy: dict[str, Any],
    job_slug: str,
    public_job_dir: Path,
    manifest_path: Path,
    log: LogFn,
) -> dict[str, Any]:
    import studio_job as sj

    existing_manifest = sj.read_json(manifest_path, {})
    cached_by_scene: dict[str, dict[str, Any]] = {}
    project_url = ""
    if isinstance(existing_manifest, dict):
        project_url = str(existing_manifest.get("projectUrl") or "").strip()
        for entry in existing_manifest.get("images") or []:
            if isinstance(entry, dict) and entry.get("sceneId") and entry.get("fullPath"):
                fp = Path(str(entry["fullPath"]))
                if fp.is_file() and fp.stat().st_size > 10_000:
                    cached_by_scene[str(entry["sceneId"])] = entry

    planned = plan_flow_scenes(job_dir, script, request, policy, log)
    if not planned:
        summary = {
            "ok": True,
            "enabled": True,
            "slot": policy["slot"],
            "count": 0,
            "plannedCount": 0,
            "images": [],
        }
        sj.atomic_write_json(manifest_path, summary)
        return summary

    log(
        f"[flow-media] planned {len(planned)} image(s) for slot={policy['slot']} "
        f"(scenes: {', '.join(p['sceneId'] for p in planned)})"
    )

    scenes_by_id = {
        str(s.get("id")): s for s in (script.get("scenes") or []) if isinstance(s, dict) and s.get("id")
    }

    attached: list[dict[str, Any]] = []
    gate_stopped = False
    gate_reason = ""
    session = str(policy.get("session") or "").strip()

    for idx, item in enumerate(planned, 1):
        sid = item["sceneId"]
        prompt = item["prompt"]
        caption = item.get("caption") or ""
        sc = scenes_by_id.get(sid)
        if sc is None:
            continue

        rel_src = f"flow-media/{job_slug}/{sid}.jpg"
        pub_jpg = public_job_dir / f"{sid}.jpg"

        # Reuse cached image if already generated for this job+scene
        if sid in cached_by_scene:
            centry = cached_by_scene[sid]
            full_p = Path(str(centry["fullPath"]))
            if not pub_jpg.is_file():
                try:
                    _optimize_for_public_bundle(full_p, pub_jpg)
                except Exception as exc:
                    log(f"[flow-media] cache restore failed for {sid}: {exc}")
            if pub_jpg.is_file():
                layout_kind = "bleed" if (idx % 2 == 1) else "card"
                sc["flowImage"] = {
                    "src": rel_src,
                    "caption": caption or str(centry.get("caption") or ""),
                    "prompt": prompt,
                    "layout": layout_kind,
                }
                attached.append({**centry, "src": rel_src, "cached": True})
                log(f"[flow-media] [{idx}/{len(planned)}] reused cached image for {sid} -> {pub_jpg.name}")
                continue

        sj.write_status(
            job_dir,
            status="rendering",
            stage="flow-media",
            progress=34 + idx,
            message=f"กำลังสร้างภาพประกอบ Google Flow ({idx}/{len(planned)}) สำหรับซีน {sid}...",
        )

        out_file = FLOW_OUTPUT_DIR / f"{job_slug}_{sid}.png"
        cmd: list[str] = [
            GOOGLE_FLOW_BIN,
            "generate",
            prompt,
            "--aspect",
            "9:16",
            "--count",
            "1",
            "--timeout",
            str(GEN_TIMEOUT_MS),
            "--compact",
            "-o",
            str(out_file),
        ]
        if session:
            cmd.extend(["--session", session])
        if project_url and project_url.startswith("https://flow.google.com/project/"):
            cmd.extend(["--project-url", project_url])

        log(f"[flow-media] [{idx}/{len(planned)}] generating {sid} (mode={'session:' + session if session else 'headless'})...")
        try:
            res = subprocess.run(
                cmd,
                capture_output=True,
                text=True,
                timeout=SUBPROC_TIMEOUT_SEC,
                check=False,
            )
        except subprocess.TimeoutExpired:
            log(f"[flow-media] WARN: timeout generating {sid}, falling back to standard visual")
            continue
        except Exception as exc:
            log(f"[flow-media] WARN: error invoking google-flow for {sid}: {exc}")
            continue

        parsed = sj.extract_json_object((res.stdout or "").strip()) or {}
        if res.returncode == 2 or parsed.get("paused") or parsed.get("needsLogin") or parsed.get("blocked"):
            gate_stopped = True
            gate_reason = str(
                parsed.get("error")
                or parsed.get("gateKind")
                or ("paused" if parsed.get("paused") else "needsLogin/handoff")
            )
            log(f"[flow-media] WARN: Google Flow gate/pause (rc=2, reason={gate_reason}); stopping Flow batch")
            if policy.get("haltOnGate"):
                raise RuntimeError(f"Google Flow ต้องการการยืนยันตัวตนหรือถูกหยุดชั่วคราว ({gate_reason})")
            break

        if res.returncode != 0 or not parsed.get("ok"):
            err_txt = str(parsed.get("error") or (res.stderr or res.stdout or f"rc={res.returncode}")).strip()
            log(f"[flow-media] WARN: generation failed for {sid}: {err_txt[:220]}")
            continue

        if parsed.get("projectUrl") and str(parsed["projectUrl"]).startswith("https://flow.google.com/project/"):
            project_url = str(parsed["projectUrl"]).strip()

        imgs = parsed.get("images") if isinstance(parsed.get("images"), list) else []
        saved_path = Path(str(imgs[0].get("path"))) if imgs and isinstance(imgs[0], dict) and imgs[0].get("path") else out_file
        if not saved_path.is_file() or saved_path.stat().st_size < 10_000:
            log(f"[flow-media] WARN: output image missing or too small for {sid}: {saved_path}")
            continue

        try:
            w, h = _optimize_for_public_bundle(saved_path, pub_jpg)
        except Exception as exc:
            log(f"[flow-media] WARN: Pillow optimize failed for {sid}: {exc}")
            continue

        layout_kind = "bleed" if (idx % 2 == 1) else "card"
        sc["flowImage"] = {
            "src": rel_src,
            "caption": caption,
            "prompt": prompt,
            "layout": layout_kind,
        }
        rec = {
            "sceneId": sid,
            "src": rel_src,
            "fullPath": str(saved_path),
            "publicPath": str(pub_jpg),
            "width": w,
            "height": h,
            "caption": caption,
            "prompt": prompt,
            "layout": layout_kind,
            "viewUrl": _make_view_url(saved_path),
            "downloadUrl": _make_download_url(saved_path),
        }
        attached.append(rec)
        log(f"[flow-media] [{idx}/{len(planned)}] attached {sid} -> {rel_src} ({pub_jpg.stat().st_size // 1024} KB)")

    if attached:
        # Persist updated script.json so rebuilds/resumes keep flowImage references
        sj.atomic_write_json(job_dir / "script.json", script)
        _prune_old_public_dirs(KEEP_JOB_DIRS)

    summary = {
        "ok": True,
        "enabled": True,
        "slot": policy["slot"],
        "sacred": policy["sacred"],
        "plannedCount": len(planned),
        "count": len(attached),
        "projectUrl": project_url or None,
        "gateStopped": gate_stopped,
        "gateReason": gate_reason or None,
        "images": attached,
    }
    sj.atomic_write_json(manifest_path, summary)
    return summary
