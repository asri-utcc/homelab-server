#!/usr/bin/env python3
"""Story Props: AI-drawn, topic-specific vector objects for the pure-world styles (look-47/48/49).

The pure-world styles keep their own world, palette and drawing grammar, but their built-in object
vocabularies are tiny (boxes, boats, sprouts, branches, a 13-object diorama set). Without new objects every
topic — Bluetooth, Dark Mode, touch screens — got squeezed into the same few metaphors. This stage asks the
AI to *draw new props for each scene* in the style's look (small vector specs in a 400x400 box) so the
world shots can show what the narration is actually about.

Usage: venv/bin/python scripts/scene_props.py --job <jobDir> [--only s1,s2] [--no-ai] [--force]
"""
from __future__ import annotations

import argparse
import hashlib
import json
import re
import sys
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from typing import Any

SCRIPTS_DIR = Path(__file__).resolve().parent
sys.path.insert(0, str(SCRIPTS_DIR))
import scene_vector as sv  # noqa: E402
import studio_job as sj  # noqa: E402

CACHE_DIR = Path("/home/dev/.gemini/outputs/video-studio/scene-props-cache")
SPEC_VERSION = 1
PROP_STYLES = frozenset({"look-47", "look-48", "look-49", "look-50", "look-51"})
GENERIC_PROP_STYLES = frozenset(f"look-{i}" for i in range(1, 47)) - {"look-32"}
ALL_PROP_STYLES = PROP_STYLES | GENERIC_PROP_STYLES
ROLES = ("hero", "held", "extra")
MAX_PROPS = 3
BOX = 400
_HEX_RE = re.compile(r"^#[0-9A-Fa-f]{3}(?:[0-9A-Fa-f]{3})?$")
_PRESETS_PATH = SCRIPTS_DIR.parent / "assets" / "studio_style_presets.json"

# Drawing grammar per style: keep the look, invent the objects.
STYLE_ART: dict[str, str] = {
    "look-47": (
        "Miniature paper-craft DIORAMA illustration seen in 3/4 isometric/elevated view (~25-35 degrees from above). "
        "CRITICAL: draw the ACTUAL recognizable silhouette and authentic anatomy/parts of the real-world object "
        "(arches, domes, curved vessels, cutaway cross-sections, gears, lenses, organs, terrain, tools, vehicles — "
        "NEVER collapse the object into plain stacked rectangular boxes or generic cubes!). Show warm-ink outlines "
        "(#3A2E24, strokeWidth 2-3), 2-3 flat tonal values per form (lit top, mid front, darker shade), slightly rounded "
        "corners, and a soft rgba(60,40,20,0.16) shadow under the base. Cream/kraft paper base tones (#F3E9D6, #E0CFAE, "
        "#B9A27E) plus 1-2 clear muted accents per prop (yellow #F2B630, red #C0392B, teal #2F8F8A, sky #6FA8DC, sage #7FA682)."
    ),
    "look-48": (
        "Golden-hour SILHOUETTE shadow-play. The object must read by its outline alone: body filled warm near-black "
        "(#2A1F1A / #3A2A22), a thin warm rim-light strip along ONE edge (#F2C86A or #FFD9A0, opacity 0.7-0.9), and at "
        "most 1-2 small muted accent colours for the key detail only (teal #2F7F7A, brick #B5552F, amber glow "
        "#FFC873). Bold simple shapes, no outlines, no gradients, no tiny details."
    ),
    "look-49": (
        "Flat muted VINTAGE POSTER vector (1960s picture-book). Desaturated warm palette only: cream #EFE6D4, "
        "paper #DCD0BA, kraft #C68A4C, slate blue #5C8EA0 / #3F7E99, dusty red #B2483A, olive #79B04A, "
        "mustard #E2B97E, ink #3A2E24. NO outlines. Give volume with one darker shade shape on the right side and "
        "one lighter highlight shape. Simple rounded geometric forms, generous negative space."
    ),
    "look-50": (
        "2D layered PAPERCUT COLLAGE object on a slate-indigo backdrop (#5B6185). Use ONLY this 5-colour papercut "
        "palette: torn parchment cream (#ECE9CF), soft honey gold (#ECC96D), deep plum ink (#443B69 / #352D54), "
        "muted lavender (#7E84A8 / #969CBE), and warm coral accent (#D98473, sparingly). Build each object from "
        "crisp stacked paper-cut silhouettes (2-3 overlapping tonal layers for handmade depth, clean edges, optional "
        "small masking-tape strip #EEEBD6 at opacity 0.6). No gradients, no text, no human faces, no neon colours."
    ),
    "look-51": (
        "Hand-drawn INK LINE ART on white paper with a light muted watercolour wash. Crisp black ink outlines "
        "(#1C1C1C, strokeWidth 3-4) on every main form; fill main areas with paper white (#FDFDFC) or light muted "
        "washes only: soft sky/water (#BCD6E6, #6F9CBD), warm sand (#EFE1C2), ochre (#D9A441), terracotta accent "
        "(#C8642A), sage green (#8FAE86), slate blue (#3F5873). Use clean recognisable silhouettes and simple "
        "detail strokes (#6B6862), no heavy dark solid blobs, no neon colours, no gradients."
    ),
}

ROLE_RULES = (
    '- role "hero": the main object that shows what this scene is about. It stands on the ground: centre x=200, '
    "bottom contact at y=380, fill most of the 400x400 box. Comparisons (A vs B) may draw both side by side.\n"
    '- role "held": a small hand-held item the character holds (phone, card, tool, scroll…), centred at (200,200), '
    "about 220px across. Only if the scene has someone using/holding something.\n"
    '- role "extra": a small supporting object/icon (pixel, battery, signal wave, rune stone, coin…) centred at '
    "(200,200), about 260px across; these pop in one by one beside the hero.\n"
)


def _load_style_presets() -> dict[str, Any]:
    try:
        import studio_styles  # local module in scripts/

        loaded = studio_styles.load_all_styles()
        if isinstance(loaded, dict) and loaded:
            return loaded
    except Exception:
        pass
    try:
        if _PRESETS_PATH.exists():
            data = json.loads(_PRESETS_PATH.read_text(encoding="utf-8"))
            presets = data.get("presets") if isinstance(data, dict) else None
            if isinstance(presets, dict):
                return presets
    except Exception:
        pass
    return {}


def _relative_luminance(hx: str) -> float:
    h = hx.strip().lstrip("#")
    if len(h) == 3:
        h = "".join(c * 2 for c in h)
    r, g, b = (int(h[i : i + 2], 16) / 255.0 for i in (0, 2, 4))

    def _lin(c: float) -> float:
        return c / 12.92 if c <= 0.03928 else ((c + 0.055) / 1.055) ** 2.4

    return 0.2126 * _lin(r) + 0.7152 * _lin(g) + 0.0722 * _lin(b)


def _contrast_ratio(hex1: str, hex2: str) -> float:
    """Return WCAG 2.1 contrast ratio between two hex colours (1.0 to 21.0)."""
    if not (_HEX_RE.fullmatch(hex1.strip()) and _HEX_RE.fullmatch(hex2.strip())):
        return 1.0
    l1 = _relative_luminance(hex1)
    l2 = _relative_luminance(hex2)
    hi, lo = (l1, l2) if l1 >= l2 else (l2, l1)
    return (hi + 0.05) / (lo + 0.05)


# True renderer backgrounds & curated high-contrast accents for look-1..46 (excluding look-32)
# where studio_style_presets.json differs from the actual TSX renderer or has low-contrast accents.
STYLE_VISUAL_PALETTE_OVERRIDES: dict[str, dict[str, Any]] = {
    "look-1": {"bg": "#090C22", "colours": ["#38BDF8", "#FF5FB2", "#3BE3C6", "#F4F7FF"]},
    "look-2": {"bg": "#E3EDF6", "colours": ["#2B2452", "#DF1690", "#0369A1"]},
    "look-3": {"bg": "#060D1E", "colours": ["#38E8FF", "#FF4D4F", "#F0F9FF"]},
    "look-4": {"bg": "#1A0C0E", "colours": ["#FF4D47", "#F59E0B", "#E2E8F0"]},
    "look-5": {"bg": "#FAF6EE", "colours": ["#1D1B1A", "#E1191F", "#0F766E"]},
    "look-6": {"bg": "#0B0E14", "colours": ["#EEB86F", "#60A5FA", "#FCFADA"]},
    "look-7": {"bg": "#121212", "colours": ["#FF4D6D", "#FDE68A", "#FFFFFF"]},
    "look-8": {"bg": "#131722", "colours": ["#D8C3A5", "#5EEAD4", "#F1F5F9"]},
    "look-9": {"bg": "#0F172A", "colours": ["#38BDF8", "#FB923C", "#F8FAFC"]},
    "look-10": {"bg": "#FAF6EE", "colours": ["#1E293B", "#64748B", "#B45309"]},
    "look-11": {"bg": "#F4F6F8", "colours": ["#059669", "#0F766E", "#0F172A"]},
    "look-12": {"bg": "#131722", "colours": ["#38BDF8", "#E5B95C", "#E2E8F0"]},
    "look-13": {"bg": "#0C1322", "colours": ["#38BDF8", "#22C55E", "#F8FAFC"]},
    "look-14": {"bg": "#074173", "colours": ["#7DD3FC", "#BAE6FD", "#F0F9FF"]},
    "look-15": {"bg": "#131722", "colours": ["#60A5FA", "#22C55E", "#E2E8F0"]},
    "look-16": {"bg": "#131722", "colours": ["#E2E8F0", "#94A3B8", "#38BDF8"]},
    "look-17": {"bg": "#0E1A17", "colours": ["#F59E0B", "#34D399", "#FDE68A"]},
    "look-18": {"bg": "#131722", "colours": ["#10B981", "#38BDF8", "#F59E0B", "#FFFFFF"]},
    "look-19": {"bg": "#070D1D", "colours": ["#FB923C", "#38BDF8", "#F8FAFC"]},
    "look-20": {"bg": "#0B1120", "colours": ["#60A5FA", "#E2E8F0", "#F5F5F7"]},
    "look-21": {"bg": "#131722", "colours": ["#34D399", "#FB7185", "#EEF2F7"]},
    "look-22": {"bg": "#0F172A", "colours": ["#34D399", "#38BDF8", "#F8FAFC"]},
    "look-23": {"bg": "#0F172A", "colours": ["#38BDF8", "#10B981", "#F8FAFC"]},
    "look-24": {"bg": "#FFFFFF", "colours": ["#111418", "#D94121", "#1D4ED8"]},
    "look-25": {"bg": "#0F172A", "colours": ["#38BDF8", "#F43F5E", "#FEF08A"]},
    "look-26": {"bg": "#0D1321", "colours": ["#EF4444", "#F59E0B", "#F8FAFC"]},
    "look-27": {"bg": "#0B0D12", "colours": ["#3D7BFF", "#FF7A30", "#FFFFFF"]},
    "look-28": {"bg": "#131722", "colours": ["#60A5FA", "#FF6B4A", "#F7F7F5"]},
    "look-29": {"bg": "#FAF6EE", "colours": ["#C84B31", "#1E1B18", "#8F5914"]},
    "look-30": {"bg": "#EEEAE0", "colours": ["#1B1A18", "#B8352A", "#334155"]},
    "look-31": {"bg": "#FAF6EE", "colours": ["#2D684C", "#B44622", "#1E1B18"]},
    "look-33": {"bg": "#0A0B0D", "colours": ["#FF5B1F", "#22C55E", "#F4F5F6"]},
    "look-34": {"bg": "#DFE6EE", "colours": ["#0E1116", "#047857", "#1D4ED8"]},
    "look-35": {"bg": "#E3EFE9", "colours": ["#1B1C20", "#0F766E", "#1D4ED8"]},
    "look-36": {"bg": "#0F172A", "colours": ["#38BDF8", "#7DD3FC", "#F8FAFC"]},
    "look-37": {"bg": "#070304", "colours": ["#F696DE", "#FBF6F8", "#F472B6"]},
    "look-38": {"bg": "#071622", "colours": ["#FF8A5C", "#9FD8FF", "#F8F9FB"]},
    "look-39": {"bg": "#EEEEEC", "colours": ["#111113", "#C82820", "#1D4ED8"]},
    "look-40": {"bg": "#07090F", "colours": ["#FF9A90", "#F05A4A", "#FCFBF8"]},
    "look-41": {"bg": "#030805", "colours": ["#46FF8C", "#D7FFF3", "#34D399"]},
    "look-42": {"bg": "#F4F5F7", "colours": ["#1B1E25", "#C42E26", "#242E46"]},
    "look-43": {"bg": "#2433F0", "colours": ["#F4F5FA", "#FDE047", "#E2E8F0"]},
    "look-44": {"bg": "#EDEFEE", "colours": ["#3255A4", "#B81D73", "#1F2937"]},
    "look-45": {"bg": "#F0F0E8", "colours": ["#101010", "#C82818", "#334155"]},
    "look-46": {"bg": "#ECECE6", "colours": ["#1C4C8F", "#25262B", "#475569"]},
}


def generic_grammar(style_id: str) -> str:
    """Build a palette-locked vector drawing grammar for any style without a bespoke STYLE_ART entry."""
    sid = str(style_id or "").strip().lower()
    presets = _load_style_presets()
    preset = presets.get(sid) or presets.get(style_id) or {}
    if not isinstance(preset, dict):
        preset = {}
    name = str(
        preset.get("enName")
        or preset.get("name")
        or preset.get("thName")
        or sid
        or "default"
    ).strip()
    tokens = preset.get("tokens") if isinstance(preset.get("tokens"), dict) else {}
    pal = tokens.get("palette") if isinstance(tokens.get("palette"), dict) else {}

    def _pick_hex(key: str) -> str | None:
        val = pal.get(key)
        if not isinstance(val, str):
            val = tokens.get(key)
        if isinstance(val, str) and _HEX_RE.fullmatch(val.strip()):
            return val.strip()
        return None

    override = STYLE_VISUAL_PALETTE_OVERRIDES.get(sid) or {}
    override_bg = override.get("bg")
    bg = override_bg.strip() if isinstance(override_bg, str) and _HEX_RE.fullmatch(override_bg.strip()) else (_pick_hex("bg") or "#0B0E1E")

    raw_colours: list[str] = []
    if isinstance(override.get("colours"), list):
        raw_colours.extend(str(c).strip() for c in override["colours"] if isinstance(c, str) and _HEX_RE.fullmatch(c.strip()))
    else:
        for key in ("accent", "primary", "accent2", "secondary", "fg", "muted"):
            hx = _pick_hex(key)
            if hx:
                raw_colours.append(hx)

    colours: list[str] = []
    seen: set[str] = {bg.lower()}
    for hx in raw_colours:
        low = hx.lower()
        if low in seen:
            continue
        if _contrast_ratio(bg, hx) >= 3.2:
            colours.append(hx)
            seen.add(low)

    if len(colours) < 2:
        fallbacks = (
            ("#F8F5EE", "#7DD3FC", "#FBBF24")
            if _relative_luminance(bg) < 0.35
            else ("#141923", "#1D4ED8", "#B43424")
        )
        for hx in fallbacks:
            if len(colours) >= 3:
                break
            low = hx.lower()
            if low not in seen and _contrast_ratio(bg, hx) >= 3.2:
                colours.append(hx)
                seen.add(low)

    return (
        f"Flat vector props matching style {name}: use ONLY these palette colours {', '.join(colours)}, "
        f"background is {bg} so keep strong contrast against it, clean silhouettes, 2-3 detail strokes, "
        "no gradients, no text."
    )


def grammar_for(style_id: str) -> str:
    sid = str(style_id or "").strip().lower()
    return STYLE_ART.get(sid) or generic_grammar(sid)


def _role_rules_for(roles: tuple[str, ...]) -> str:
    allowed = {r.strip().lower() for r in roles if r}
    lines = [
        ln
        for ln in ROLE_RULES.splitlines(keepends=True)
        if any(f'role "{r}"' in ln for r in allowed)
    ]
    return "".join(lines) if lines else ROLE_RULES


def _log(job_dir: Path | None, msg: str) -> None:
    if job_dir is not None:
        try:
            sj.append_log(job_dir, f"[scene-props] {msg}")
        except Exception:
            pass
    print(f"[scene-props] {msg}", file=sys.stderr)


def _clean_text(v: Any, n: int) -> str:
    return re.sub(r"[<>]", "", str(v or "")).strip()[:n]


def validate_props(
    raw: Any,
    palette: dict[str, str] | None = None,
    max_props: int = MAX_PROPS,
    allowed_roles: tuple[str, ...] = ROLES,
) -> list[dict[str, Any]]:
    """Sanitize an AI props doc into a list of prop specs (may be empty)."""
    items = raw.get("props") if isinstance(raw, dict) else raw
    if not isinstance(items, list):
        return []
    pal = palette or {}
    limit = max(1, int(max_props or MAX_PROPS))
    allowed = tuple(r.strip().lower() for r in allowed_roles if str(r).strip().lower() in ROLES) or ROLES
    out: list[dict[str, Any]] = []
    seen_roles: dict[str, int] = {}
    for i, item in enumerate(items[: max(limit, MAX_PROPS) + 2]):
        if not isinstance(item, dict):
            continue
        role = str(item.get("role") or "extra").strip().lower()
        if role not in ROLES:
            role = "extra"
        # one hero, one held; anything else becomes an extra
        if role in ("hero", "held") and seen_roles.get(role):
            role = "extra"
        if role not in allowed:
            if "hero" in allowed and not seen_roles.get("hero"):
                role = "hero"
            else:
                continue
        counter = [0]
        els: list[dict[str, Any]] = []
        for el in item.get("elements") or []:
            if counter[0] >= sv.MAX_ELEMENTS:
                break
            san = sv._sanitize_element(el, pal, counter, depth=0)
            if san is not None:
                els.append(san)
        if len(els) < 3:
            continue
        seen_roles[role] = seen_roles.get(role, 0) + 1
        out.append(
            {
                "id": f"p{i + 1}",
                "role": role,
                "name": _clean_text(item.get("name"), 60),
                "elements": els,
            }
        )
        if len(out) >= limit:
            break
    # Promote the first prop to hero if the AI forgot one
    if out and "hero" in allowed and not any(p["role"] == "hero" for p in out):
        out[0]["role"] = "hero"
    return out


def _scene_brief(sc: dict[str, Any]) -> dict[str, Any]:
    d = sc.get("direction") if isinstance(sc.get("direction"), dict) else {}
    return {
        "title": sc.get("title"),
        "subtitle": sc.get("subtitle"),
        "narration": _clean_text(sc.get("narration"), 320),
        "propBrief": d.get("propBrief"),
        "action": d.get("action"),
        "shot": d.get("shot"),
        "beats": d.get("beats"),
    }


def _cache_key(
    sc: dict[str, Any],
    style_id: str,
    title: str,
    max_props: int = MAX_PROPS,
    roles: tuple[str, ...] = ROLES,
) -> str:
    grammar_hash = hashlib.sha256(grammar_for(style_id).encode("utf-8")).hexdigest()[:8]
    payload: dict[str, Any] = {
        "v": SPEC_VERSION,
        "style": style_id,
        "grammarHash": grammar_hash,
        "title": title,
        **_scene_brief(sc),
    }
    norm_roles = tuple(r.strip().lower() for r in roles if str(r).strip().lower() in ROLES) or ROLES
    limit = max(1, int(max_props or MAX_PROPS))
    if limit != MAX_PROPS or norm_roles != ROLES:
        payload["maxProps"] = limit
        payload["roles"] = list(norm_roles)
    return hashlib.sha256(json.dumps(payload, ensure_ascii=False, sort_keys=True).encode()).hexdigest()[:24]


def _ai_props(
    job_dir: Path,
    sc: dict[str, Any],
    style_id: str,
    palette: dict[str, str],
    title: str,
    outline: list[str],
    max_props: int = MAX_PROPS,
    roles: tuple[str, ...] = ROLES,
) -> list[dict[str, Any]]:
    limit = max(1, int(max_props or MAX_PROPS))
    allowed = tuple(r.strip().lower() for r in roles if str(r).strip().lower() in ROLES) or ROLES
    role_union = "|".join(f'"{r}"' for r in allowed)
    count_rule = (
        '- Draw EXACTLY 1 prop with role "hero".\n'
        if limit == 1 and allowed == ("hero",)
        else f"- 1 to {limit} props; exactly one hero.\n"
    )
    prompt = (
        "You are an illustrator drawing NEW props for one scene of a Thai vertical explainer video. The video has a "
        "fixed visual style (world, character, colour grade); your job is to invent the OBJECTS that show what this "
        "scene is literally about — never generic metaphors (no boxes, boats, sprouts, rain, random buildings) "
        "unless the narration is literally about them.\n\n"
        f"STYLE GRAMMAR — follow exactly:\n{grammar_for(style_id)}\n\n"
        "Return ONLY one JSON object (no markdown):\n"
        f'{{"props": [ {{"role": {role_union}, "name": "short Thai name", "elements": [ ... ]}} ]}}\n'
        "Each prop is drawn in its own 0..400 x 0..400 box. Element schema (same as SVG):\n"
        '  {"kind": "rect"|"circle"|"ellipse"|"path"|"polygon"|"line"|"group", "x","y","w","h","r","rx","ry",\n'
        '   "d": "M ... Z", "points": [[x,y],...], "fill": "#rrggbb"|"rgba(r,g,b,a)"|"none", "stroke", "strokeWidth",\n'
        '   "opacity", "children": [...], "anim": {"enter": "fade"|"pop"|"slide-up"|"draw"|"none", "delay": 0-3,\n'
        '   "dur": 0.2-2, "loop": "none"|"float"|"pulse"|"spin"|"sway"|"orbit", "loopAmp": 0-60, "loopSpeed": 0.2-3}}\n'
        "RULES:\n"
        + count_rule
        + _role_rules_for(allowed)
        + "- 10 to 32 elements per prop, layered back-to-front. Draw recognisable, specific objects (e.g. a phone "
        "with an OLED screen whose pixels switch off, a Viking king with a blue tooth, a rune stone carved with "
        "ᚼ ᛒ drawn as strokes, an LCD backlight panel behind liquid-crystal layers).\n"
        "- Use anim to tell the scene: staggered enter delays 0-2.5s for parts that appear in order, loops only for "
        "things that really move (signal waves pulse, fan spins, light flickers). Most structural parts: enter fade/pop, loop none.\n"
        "- NEVER draw letters, digits or words (on-screen text is added by the engine). Logos/runes may be drawn as simple strokes.\n"
        "- Never draw human faces; people, if any, are faceless.\n"
        f"- Video title: {title}\n"
        f"- Whole video outline (for consistency of recurring objects): {json.dumps(outline, ensure_ascii=False)}\n"
        f"- THIS scene: {json.dumps(_scene_brief(sc), ensure_ascii=False)}\n"
    )
    text, model = sj.run_agy_with_fallback(job_dir, prompt, timeout=150, task="video.vector-spec")
    raw = sj.extract_json_object(text)
    props = validate_props(raw, palette, max_props=limit, allowed_roles=allowed)
    for p in props:
        p["model"] = _clean_text(model, 80)
    return props


def plan_prop_briefs(
    job_dir: Path,
    script: dict[str, Any],
    style_id: str,
    shots: dict[str, str],
    prop_shot: str,
    religious: bool,
) -> list[str]:
    """Fill direction.propBrief (and re-pick shots) for scenes that lack one — e.g. scripts written before
    Story Props existed, or when the script model forgot. One AI call for the whole clip. Mutates script."""
    scenes = [sc for sc in script.get("scenes") or [] if isinstance(sc, dict)]
    todo = [
        sc
        for sc in scenes
        if not (sc.get("arabic") or sc.get("source"))
        and not str(((sc.get("direction") or {}) if isinstance(sc.get("direction"), dict) else {}).get("propBrief") or "").strip()
    ]
    if not todo:
        return []
    brief = [
        {
            "id": sc.get("id"),
            "title": sc.get("title"),
            "narration": _clean_text(sc.get("narration"), 300),
            "currentShot": (sc.get("direction") or {}).get("shot") if isinstance(sc.get("direction"), dict) else None,
        }
        for sc in scenes
    ]
    shot_lines = "\n".join(f"  - {k}: {v}" for k, v in shots.items())
    if style_id == "look-51":
        shot_rule = (
            "- shot: pick the ink-* shot that best matches each scene's structure (ink-sketch-hero, ink-cause-effect, "
            "ink-zoom-lens, ink-comic-panels, ink-spotlight, ink-compare, ink-steps, ink-stat, ink-quote, ink-walk-in) — "
            "every ink-* shot draws the topic's Story Props, so vary shots across scenes, NEVER repeat the same shot back-to-back, "
            "and use ink-walk-in at most ONCE in the entire video.\n"
        )
    elif prop_shot:
        shot_rule = (
            f"- shot: use {prop_shot} for scenes about the topic itself"
            + (
                "; keep the scene's current shot only when it already fits a reflective/moral beat."
                if religious
                else "; this is NOT a religious clip, so use at most ONE of the other shots in the whole clip, never on the first scene, and never a mosque/maghrib shot."
            )
            + "\n"
        )
    else:
        shot_rule = (
            "- shot: keep the scene's currentShot or pick the best matching shot from Available shots; "
            "vary shots across scenes and never repeat the same shot back-to-back.\n"
        )
    brief_rule = (
        "- propBrief (Thai or English, <=220 chars): 1-3 specific, drawable objects taken from the narration, labelled "
        "'hero:' (main object), optional 'held:' (item the character holds) and 'extra:' (small items that pop in). "
        "Example: 'hero: OLED smartphone half-black with pixels turning off; held: green battery bar; extra: RGB pixels'.\n"
        if style_id in PROP_STYLES
        else "- propBrief (English, <=220 chars): 1 concrete, drawable main object taken from the narration, labelled "
        "'hero:' (and optional 'extra:'). "
        "Example: 'hero: glowing silicon microchip wafer with circuit traces; extra: heat arrows, stopwatch'.\n"
    )
    prompt = (
        "You are the art director of a Thai vertical explainer video. The visual style fixes the world, colours and "
        "drawing technique, but every scene must SHOW what its narration is literally about with concrete objects "
        "that an illustrator will draw from scratch.\n"
        f"Video title: {script.get('title') or ''}\n"
        f"Style: {style_id}. Visual grammar: {grammar_for(style_id)}\n"
        f"Available shots:\n{shot_lines}\n"
        f"Scenes: {json.dumps(brief, ensure_ascii=False)}\n\n"
        "Return ONLY JSON: {\"scenes\": [{\"id\": \"...\", \"shot\": \"...\", \"propBrief\": \"...\"}]} for these ids: "
        f"{json.dumps([sc.get('id') for sc in todo], ensure_ascii=False)}\n"
        "RULES:\n"
        + brief_rule
        + "- Never use generic metaphors (boxes, boats, rain, sprouts, random buildings, lanterns) unless the narration "
        "is literally about them.\n"
        + shot_rule
    )
    text, _model = sj.run_agy_with_fallback(job_dir, prompt, timeout=150, task="video.vector-spec")
    raw = sj.extract_json_object(text)
    items = raw.get("scenes") if isinstance(raw, dict) else None
    if not isinstance(items, list):
        return []
    by_id = {str(sc.get("id")): sc for sc in todo}
    notes: list[str] = []
    for it in items:
        if not isinstance(it, dict):
            continue
        sc = by_id.get(str(it.get("id")))
        if sc is None:
            continue
        pb = _clean_text(it.get("propBrief"), 220)
        if not pb:
            continue
        d = dict(sc.get("direction") or {}) if isinstance(sc.get("direction"), dict) else {}
        d["propBrief"] = pb
        shot = str(it.get("shot") or "").strip().lower()
        if shot in shots:
            d["shot"] = shot
        sc["direction"] = d
        notes.append(f"{sc.get('id')}: {d.get('shot')} ← {pb[:60]}")
    return notes


def run_scene_props_stage(
    job_dir: str | Path,
    script: dict[str, Any],
    request: dict[str, Any],
    only: list[str] | None = None,
    use_ai: bool = True,
    force: bool = False,
    max_props: int = MAX_PROPS,
    roles: tuple[str, ...] = ROLES,
) -> dict[str, Any]:
    job_dir = Path(job_dir)
    style_id = str(request.get("styleId") or "").strip().lower()
    if style_id not in ALL_PROP_STYLES:
        return {}
    try:
        limit = max(1, int(max_props or MAX_PROPS))
        allowed_roles = tuple(r.strip().lower() for r in roles if str(r).strip().lower() in ROLES) or ROLES
        palette = sv._style_palette(style_id)
        title = str(script.get("title") or request.get("topic") or "")
        scenes = [sc for sc in script.get("scenes") or [] if isinstance(sc, dict)]
        by_id = {sv._scene_id(sc, i): sc for i, sc in enumerate(scenes)}
        outline = [
            _clean_text(f"{sc.get('title') or ''} — {(sc.get('direction') or {}).get('propBrief') or ''}", 140)
            for sc in scenes
        ]
        targets = [sid for sid in (only or by_id.keys()) if sid in by_id]
        # Religious-evidence scenes stay text-on-sky for look-48/49 only; look-47/50/51 ALWAYS draw topic props when briefed (or non-arabic scenes).
        targets = [
            sid
            for sid in targets
            if (style_id == "look-47" and (not by_id[sid].get("arabic") or bool((by_id[sid].get("direction") or {}).get("propBrief"))))
            or (style_id in ("look-50", "look-51") and (not (by_id[sid].get("arabic") or by_id[sid].get("source")) or bool((by_id[sid].get("direction") or {}).get("propBrief"))))
            or not (by_id[sid].get("arabic") or by_id[sid].get("source"))
        ]

        existing = sj.read_json(job_dir / "scene_props.json", {}) or {}
        out: dict[str, Any] = dict(existing.get("scenes") or {}) if only else {}
        CACHE_DIR.mkdir(parents=True, exist_ok=True)
        t0 = time.time()
        stats = {"cached": 0, "generated": 0, "failed": 0}

        def work(sid: str) -> tuple[str, list[dict[str, Any]], str]:
            sc = by_id[sid]
            key = _cache_key(sc, style_id, title, max_props=limit, roles=allowed_roles)
            cpath = CACHE_DIR / f"{key}.json"
            if cpath.exists() and not force:
                props = validate_props(
                    sj.read_json(cpath, None),
                    palette,
                    max_props=limit,
                    allowed_roles=allowed_roles,
                )
                if props:
                    return sid, props, "cached"
            if not use_ai:
                return sid, [], "failed"
            for attempt in range(2):
                try:
                    props = _ai_props(
                        job_dir,
                        sc,
                        style_id,
                        palette,
                        title,
                        outline,
                        max_props=limit,
                        roles=allowed_roles,
                    )
                except Exception as exc:  # noqa: BLE001
                    _log(job_dir, f"{sid}: AI error ({exc}) attempt {attempt + 1}")
                    props = []
                if props:
                    sj.atomic_write_json(cpath, {"props": props})
                    return sid, props, "generated"
            return sid, [], "failed"

        with ThreadPoolExecutor(max_workers=3) as pool:
            for sid, props, how in pool.map(work, targets):
                stats[how] += 1
                if props:
                    out[sid] = props
                    names = ", ".join(f"{p['role']}:{p['name'] or p['id']}({len(p['elements'])})" for p in props)
                    _log(job_dir, f"{sid}: {how} → {names}")
                else:
                    _log(job_dir, f"{sid}: no props (scene will use the style's own shots)")

        sj.atomic_write_json(job_dir / "scene_props.json", {"version": SPEC_VERSION, "styleId": style_id, "scenes": out})
        summary = {**stats, "scenes": len(out), "totalSec": round(time.time() - t0, 1)}
        _log(job_dir, f"done {summary}")
        return summary
    except Exception as exc:  # noqa: BLE001
        _log(job_dir, f"stage failed, continuing without story props: {exc}")
        return {}


def scene_props_for(job_dir: Path, scene_id: str, palette: dict[str, str] | None = None) -> list[dict[str, Any]]:
    doc = sj.read_json(Path(job_dir) / "scene_props.json", None)
    entry = ((doc or {}).get("scenes") or {}).get(scene_id) if isinstance(doc, dict) else None
    return validate_props({"props": entry}, palette) if isinstance(entry, list) else []


def main() -> int:
    ap = argparse.ArgumentParser(description="Story Props generator (look-1..51; excludes look-32)")
    ap.add_argument("--job", required=True)
    ap.add_argument("--only", help="Comma-separated scene IDs")
    ap.add_argument("--no-ai", action="store_true")
    ap.add_argument("--force", action="store_true", help="Ignore cache and redraw")
    a = ap.parse_args()
    job_dir = Path(a.job)
    script = sj.read_json(job_dir / "script.json", {}) or {}
    request = sj.read_json(job_dir / "request.json", {}) or {}
    only = [x.strip() for x in a.only.split(",") if x.strip()] if a.only else None
    sid = str(request.get("styleId") or "").strip().lower()
    if sid in GENERIC_PROP_STYLES and sid not in PROP_STYLES:
        res = run_scene_props_stage(
            job_dir, script, request, only=only, use_ai=not a.no_ai, force=a.force, max_props=1, roles=("hero",)
        )
    else:
        res = run_scene_props_stage(job_dir, script, request, only=only, use_ai=not a.no_ai, force=a.force)
    print(json.dumps(res, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    sys.exit(main())
