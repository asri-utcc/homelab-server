#!/usr/bin/env python3
"""Apply standard Corner Watermark and/or Outro Bumper to a rendered MP4.

Standards (2026-12-05):
  - Brands:
      yaolok    : เพจ "ย่อโลกมายำ" (watermark-yaolok.png + yaolok-9x16.mp4 / yaolok-16x9.mp4)
      jaisangob : เพจ "ใจที่สงบเมื่อรำลึก" (watermark-jaisangob.png + jaisangob-9x16.mp4 / jaisangob-16x9.mp4)
  - Safe Zone:
      9:16 (height >= width): top=130, right=48
      16:9 (width > height) : top=48,  right=48

Offloads FFmpeg processing to Homelab Agent Hub worker nodes via
/home/dev/.local/bin/agent-ctl run --requires ffmpeg.
Falls back to throttled local FFmpeg (nice -n 15, -threads 2) ONLY when
no worker node is online (rc=3) or offload is explicitly disabled.
"""

from __future__ import annotations

import argparse
import json
import os
import shutil
import subprocess
import sys
import tempfile
import time
from pathlib import Path
from typing import Any

BUMPERS_DIR = Path("/home/dev/.local/share/motion-studio/assets/bumpers")
AGENT_CTL_BIN = "/home/dev/.local/bin/agent-ctl"
OFFLOAD_STAGE_ROOT = "/home/dev/.gemini/outputs/offload"

VALID_BRANDS = ("yaolok", "jaisangob")


def _local_fallback_allowed() -> bool:
    val = os.environ.get("MOTION_ALLOW_LOCAL_FALLBACK", "1").strip().lower()
    return val not in ("0", "false", "no", "off")


def _stage_file(src: str | Path, dst: str | Path, seen_inodes: set[tuple[int, int]]) -> None:
    real_src = os.path.realpath(str(src))
    st = os.stat(real_src)
    key = (st.st_dev, st.st_ino)
    if key not in seen_inodes:
        try:
            os.link(real_src, str(dst))
            seen_inodes.add(key)
            return
        except OSError:
            pass
    shutil.copy2(real_src, str(dst))


def _parse_agent_json(stdout: str) -> dict[str, Any]:
    for line in reversed((stdout or "").strip().splitlines()):
        s = line.strip()
        if s.startswith("{") and s.endswith("}"):
            try:
                data = json.loads(s)
                if isinstance(data, dict):
                    return data
            except Exception:
                pass
    return {}


def probe_video(path: Path) -> dict[str, Any]:
    """Probe width, height, duration, audio presence, sample rate, and channels."""
    cmd = [
        "ffprobe",
        "-v",
        "error",
        "-show_entries",
        "stream=codec_type,width,height,r_frame_rate,sample_rate,channels",
        "-show_entries",
        "format=duration",
        "-of",
        "json",
        str(path),
    ]
    res = subprocess.run(cmd, capture_output=True, text=True, timeout=30, check=False)
    info: dict[str, Any] = {
        "width": 1080,
        "height": 1920,
        "duration": 0.0,
        "has_audio": False,
        "sample_rate": 48000,
        "channels": 2,
    }
    if res.returncode != 0:
        return info
    try:
        data = json.loads(res.stdout or "{}")
    except Exception:
        return info
    fmt = data.get("format") or {}
    try:
        info["duration"] = float(fmt.get("duration") or 0.0)
    except (TypeError, ValueError):
        pass
    for st in data.get("streams") or []:
        ctype = st.get("codec_type")
        if ctype == "video" and st.get("width") and st.get("height"):
            info["width"] = int(st["width"])
            info["height"] = int(st["height"])
        elif ctype == "audio":
            info["has_audio"] = True
            try:
                sr = int(st.get("sample_rate") or 48000)
                if sr > 0:
                    info["sample_rate"] = sr
            except (TypeError, ValueError):
                pass
            try:
                ch = int(st.get("channels") or 2)
                if ch > 0:
                    info["channels"] = ch
            except (TypeError, ValueError):
                pass
    return info


def resolve_assets(brand: str, width: int, height: int, aspect: str = "auto") -> tuple[Path, Path, int]:
    """Return (watermark_png, bumper_mp4, top_y)."""
    if brand not in VALID_BRANDS:
        raise ValueError(f"Unsupported brand '{brand}' (expected one of {VALID_BRANDS})")
    if aspect == "16x9":
        is_landscape = True
    elif aspect == "9x16":
        is_landscape = False
    else:
        is_landscape = width > height
    suffix = "16x9" if is_landscape else "9x16"
    top_y = 48 if is_landscape else 130
    wm_path = BUMPERS_DIR / f"watermark-{brand}.png"
    bumper_path = BUMPERS_DIR / f"{brand}-{suffix}.mp4"
    return wm_path, bumper_path, top_y


def build_filter_script(
    *,
    width: int,
    height: int,
    main_dur: float,
    has_audio: bool,
    sample_rate: int,
    add_watermark: bool,
    add_bumper: bool,
    bumper_dur: float,
    top_y: int,
) -> tuple[str, bool]:
    """Build FFmpeg filter_complex script and return (script_text, has_aout)."""
    w, h = width, height
    sr = sample_rate if sample_rate in (44100, 48000, 96000) else 48000
    parts: list[str] = []

    if add_bumper:
        # Normalize main video to exact WxH 30fps yuv420p
        parts.append(
            f"[0:v]fps=30,scale={w}:{h}:force_original_aspect_ratio=decrease,"
            f"pad={w}:{h}:(ow-iw)/2:(oh-ih)/2,setsar=1,format=yuv420p[mv]"
        )
        if add_watermark:
            parts.append(f"[mv][1:v]overlay=W-w-48:{top_y}:format=auto,format=yuv420p[mvw]")
            main_v_label = "[mvw]"
            bumper_idx = 2
        else:
            main_v_label = "[mv]"
            bumper_idx = 1

        parts.append(
            f"[{bumper_idx}:v]fps=30,scale={w}:{h}:force_original_aspect_ratio=decrease,"
            f"pad={w}:{h}:(ow-iw)/2:(oh-ih)/2,setsar=1,format=yuv420p[bv]"
        )
        if has_audio:
            parts.append(f"[0:a]aresample={sr},aformat=channel_layouts=stereo[ma]")
        else:
            dur_m = max(0.1, main_dur or 1.0)
            parts.append(f"anullsrc=r={sr}:cl=stereo:d={dur_m:.3f}[ma]")
        dur_b = max(0.5, bumper_dur or 3.0)
        parts.append(f"anullsrc=r={sr}:cl=stereo:d={dur_b:.3f}[ba]")
        parts.append(f"{main_v_label}[ma][bv][ba]concat=n=2:v=1:a=1[vout][aout]")
        return ";\n".join(parts) + "\n", True

    # Watermark only (no bumper)
    parts.append(f"[0:v][1:v]overlay=W-w-48:{top_y}:format=auto,format=yuv420p[vout]")
    return ";\n".join(parts) + "\n", False


def _try_offload_brand(
    *,
    input_mp4: Path,
    watermark_png: Path | None,
    bumper_mp4: Path | None,
    filter_script: str,
    has_aout: bool,
    has_audio: bool,
    output_mp4: Path,
) -> tuple[int, str | None, str]:
    if (
        os.environ.get("STUDIO_OFFLOAD", "").strip().lower() == "off"
        or os.environ.get("MOTION_REMOTE_BRAND", "").strip().lower() == "off"
    ):
        return -1, None, "disabled by env"
    if not os.path.exists(AGENT_CTL_BIN):
        return 3, None, f"{AGENT_CTL_BIN} not found"

    os.makedirs(OFFLOAD_STAGE_ROOT, exist_ok=True)
    stage_dir = tempfile.mkdtemp(prefix=".stage_brand_", dir=OFFLOAD_STAGE_ROOT)
    out_dir = tempfile.mkdtemp(prefix=".out_brand_", dir=OFFLOAD_STAGE_ROOT)

    try:
        staged_inputs: list[str] = []
        seen_inodes: set[tuple[int, int]] = set()
        ff_inputs: list[str] = []

        in_main = os.path.join(stage_dir, "in_main.mp4")
        _stage_file(input_mp4, in_main, seen_inodes)
        staged_inputs.append(in_main)
        ff_inputs.extend(["-i", "in_main.mp4"])

        if watermark_png is not None:
            in_wm = os.path.join(stage_dir, "in_wm.png")
            _stage_file(watermark_png, in_wm, seen_inodes)
            staged_inputs.append(in_wm)
            ff_inputs.extend(["-i", "in_wm.png"])

        if bumper_mp4 is not None:
            in_bmp = os.path.join(stage_dir, "in_bumper.mp4")
            _stage_file(bumper_mp4, in_bmp, seen_inodes)
            staged_inputs.append(in_bmp)
            ff_inputs.extend(["-i", "in_bumper.mp4"])

        filter_file = os.path.join(stage_dir, "filter.txt")
        Path(filter_file).write_text(filter_script, encoding="utf-8")
        staged_inputs.append(filter_file)

        map_args = ["-map", "[vout]"]
        if has_aout:
            map_args.extend(["-map", "[aout]", "-c:a", "aac", "-b:a", "192k"])
        elif has_audio:
            map_args.extend(["-map", "0:a", "-c:a", "copy"])
        else:
            map_args.append("-an")

        base_ff_args = [
            "ffmpeg",
            "-y",
            "-hide_banner",
            "-loglevel",
            "error",
            *ff_inputs,
            "-filter_complex_script",
            "filter.txt",
            *map_args,
            "-c:v",
            "libx264",
            "-preset",
            "veryfast",
            "-crf",
            "18",
            "-pix_fmt",
            "yuv420p",
            "-movflags",
            "+faststart",
        ]

        win_cmd = 'cd /d "%LAB_IN_DIR%" && ' + " ".join(base_ff_args + ['"%LAB_OUT_DIR%\\out.mp4"'])
        posix_cmd = 'cd "$LAB_IN_DIR" && ' + " ".join(base_ff_args + ['"$LAB_OUT_DIR/out.mp4"'])

        agent_cmd = [
            AGENT_CTL_BIN,
            "run",
            "--name",
            "motion-brand",
            "--requires",
            "ffmpeg",
            "--timeout",
            "600",
        ]
        for s_in in staged_inputs:
            agent_cmd.extend(["--input", s_in])
        agent_cmd.extend(
            [
                "--cmd-win",
                win_cmd,
                "--cmd-posix",
                posix_cmd,
                "--out-dir",
                out_dir,
            ]
        )

        proc = subprocess.run(
            agent_cmd,
            capture_output=True,
            text=True,
            timeout=660,
            check=False,
        )
        data = _parse_agent_json(proc.stdout)
        node_label = str(data.get("nodeName") or data.get("nodeId") or "").strip() or None
        if proc.returncode == 3:
            return 3, None, "no online ffmpeg worker node"
        if proc.returncode != 0:
            err = (data.get("error") or proc.stderr or proc.stdout or f"rc={proc.returncode}").strip()
            return proc.returncode, node_label, err[:300]

        out_file = Path(out_dir) / "out.mp4"
        if not out_file.exists() or out_file.stat().st_size == 0:
            # Check nested paths just in case
            found = list(Path(out_dir).rglob("*.mp4"))
            if found:
                out_file = found[0]
            else:
                return 1, node_label, "worker produced no output mp4"

        output_mp4.parent.mkdir(parents=True, exist_ok=True)
        tmp_dst = output_mp4.parent / f".{output_mp4.stem}.tmp.{os.getpid()}.mp4"
        shutil.copyfile(out_file, tmp_dst)
        os.replace(tmp_dst, output_mp4)
        return 0, node_label or "worker", ""
    except subprocess.TimeoutExpired:
        return 124, None, "offload timeout"
    except Exception as exc:
        return 1, None, str(exc)
    finally:
        shutil.rmtree(stage_dir, ignore_errors=True)
        shutil.rmtree(out_dir, ignore_errors=True)


def _run_local_brand(
    *,
    input_mp4: Path,
    watermark_png: Path | None,
    bumper_mp4: Path | None,
    filter_script: str,
    has_aout: bool,
    has_audio: bool,
    output_mp4: Path,
) -> tuple[int, str]:
    """Throttled local fallback (ONLY when no worker is online or offload disabled)."""
    with tempfile.TemporaryDirectory(prefix="brand_local_") as td:
        filter_file = Path(td) / "filter.txt"
        filter_file.write_text(filter_script, encoding="utf-8")

        cmd = ["nice", "-n", "15", "ffmpeg", "-y", "-hide_banner", "-loglevel", "error", "-i", str(input_mp4)]
        if watermark_png is not None:
            cmd.extend(["-i", str(watermark_png)])
        if bumper_mp4 is not None:
            cmd.extend(["-i", str(bumper_mp4)])

        cmd.extend(["-filter_complex_script", str(filter_file), "-map", "[vout]"])
        if has_aout:
            cmd.extend(["-map", "[aout]", "-c:a", "aac", "-b:a", "192k"])
        elif has_audio:
            cmd.extend(["-map", "0:a", "-c:a", "copy"])
        else:
            cmd.append("-an")

        output_mp4.parent.mkdir(parents=True, exist_ok=True)
        tmp_dst = output_mp4.parent / f".{output_mp4.stem}.tmp.{os.getpid()}.mp4"
        cmd.extend(
            [
                "-threads",
                "2",
                "-c:v",
                "libx264",
                "-preset",
                "veryfast",
                "-crf",
                "18",
                "-pix_fmt",
                "yuv420p",
                "-movflags",
                "+faststart",
                str(tmp_dst),
            ]
        )
        proc = subprocess.run(cmd, capture_output=True, text=True, timeout=600, check=False)
        if proc.returncode != 0 or not tmp_dst.exists() or tmp_dst.stat().st_size == 0:
            tmp_dst.unlink(missing_ok=True)
            return proc.returncode or 1, (proc.stderr or proc.stdout or "local ffmpeg failed").strip()[:300]
        os.replace(tmp_dst, output_mp4)
        return 0, ""


def apply_brand(
    input_mp4: Path,
    output_mp4: Path,
    *,
    brand: str = "yaolok",
    add_watermark: bool = False,
    add_bumper: bool = True,
    aspect: str = "auto",
) -> dict[str, Any]:
    if not input_mp4.exists():
        raise FileNotFoundError(f"Input video not found: {input_mp4}")
    if not add_watermark and not add_bumper:
        if input_mp4.resolve() != output_mp4.resolve():
            output_mp4.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(input_mp4, output_mp4)
        return {"ok": True, "node": "copy", "brand": brand, "watermark": False, "bumper": False, "output": str(output_mp4)}

    t0 = time.monotonic()
    info = probe_video(input_mp4)
    wm_path, bumper_path, top_y = resolve_assets(brand, info["width"], info["height"], aspect=aspect)

    if add_watermark and not wm_path.exists():
        raise FileNotFoundError(f"Watermark asset missing: {wm_path}")
    if add_bumper and not bumper_path.exists():
        raise FileNotFoundError(f"Bumper asset missing: {bumper_path}")

    bumper_dur = probe_video(bumper_path)["duration"] if add_bumper else 0.0
    filter_script, has_aout = build_filter_script(
        width=info["width"],
        height=info["height"],
        main_dur=info["duration"],
        has_audio=info["has_audio"],
        sample_rate=info["sample_rate"],
        add_watermark=add_watermark,
        add_bumper=add_bumper,
        bumper_dur=bumper_dur,
        top_y=top_y,
    )

    rc, node, err = _try_offload_brand(
        input_mp4=input_mp4,
        watermark_png=wm_path if add_watermark else None,
        bumper_mp4=bumper_path if add_bumper else None,
        filter_script=filter_script,
        has_aout=has_aout,
        has_audio=info["has_audio"],
        output_mp4=output_mp4,
    )

    if rc != 0:
        if not _local_fallback_allowed():
            raise RuntimeError(f"Remote branding failed (rc={rc}): {err}")
        print(f"[brand-fallback] offload rc={rc} ({err}); using throttled local ffmpeg", file=sys.stderr)
        lrc, lerr = _run_local_brand(
            input_mp4=input_mp4,
            watermark_png=wm_path if add_watermark else None,
            bumper_mp4=bumper_path if add_bumper else None,
            filter_script=filter_script,
            has_aout=has_aout,
            has_audio=info["has_audio"],
            output_mp4=output_mp4,
        )
        if lrc != 0:
            raise RuntimeError(f"Branding failed locally (rc={lrc}): {lerr}")
        node = "homelab (local fallback)"

    out_info = probe_video(output_mp4)
    elapsed = round(time.monotonic() - t0, 2)
    print(f"[brand-node] {node}", file=sys.stderr)
    return {
        "ok": True,
        "node": node,
        "brand": brand,
        "watermark": add_watermark,
        "bumper": add_bumper,
        "bumperFile": bumper_path.name if add_bumper else None,
        "output": str(output_mp4),
        "durationSec": round(out_info["duration"], 3),
        "elapsedSec": elapsed,
    }


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Apply Corner Watermark and/or Outro Bumper to an MP4")
    parser.add_argument("input", help="Input MP4 path")
    parser.add_argument("-o", "--output", required=True, help="Output MP4 path")
    parser.add_argument("--brand", choices=VALID_BRANDS, default="yaolok", help="Brand identity")
    parser.add_argument("--watermark", action="store_true", help="Overlay PNG corner watermark")
    parser.add_argument("--no-bumper", action="store_true", help="Skip appending outro bumper")
    parser.add_argument("--aspect", choices=("auto", "9x16", "16x9"), default="auto")
    args = parser.parse_args(argv)

    try:
        res = apply_brand(
            Path(args.input),
            Path(args.output),
            brand=args.brand,
            add_watermark=bool(args.watermark),
            add_bumper=not bool(args.no_bumper),
            aspect=args.aspect,
        )
        print(json.dumps(res, ensure_ascii=False))
        return 0
    except Exception as exc:
        print(json.dumps({"ok": False, "error": str(exc)}, ensure_ascii=False), file=sys.stderr)
        return 1


if __name__ == "__main__":
    sys.exit(main())
