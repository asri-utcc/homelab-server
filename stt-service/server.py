#!/usr/bin/env python3
"""Lightweight local Speech-to-Text HTTP service powered by faster-whisper."""

import asyncio
import ctypes
import gc
import json
import os
import subprocess
import tempfile
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlparse

import numpy as np

_LIBC = None
try:
    _LIBC = ctypes.CDLL("libc.so.6")
except Exception:
    pass


def trim_memory() -> None:
    """Trigger Python GC and force glibc to return freed heap arenas to the kernel."""
    try:
        gc.collect()
        if _LIBC and hasattr(_LIBC, "malloc_trim"):
            _LIBC.malloc_trim(0)
    except Exception:
        pass

from tts_engine import get_available_voices, get_default_voice, synthesize_expressive_mp3

os.environ.setdefault("HF_HOME", "/home/dev/projects/stt-service/models")

from faster_whisper import WhisperModel  # noqa: E402

HOST = os.environ.get("STT_HOST", "127.0.0.1")
PORT = int(os.environ.get("STT_PORT", "8096"))
MODEL_NAME = os.environ.get("WHISPER_MODEL", "small")
COMPUTE_TYPE = os.environ.get("WHISPER_COMPUTE", "int8")
CPU_THREADS = int(os.environ.get("WHISPER_THREADS", "4"))
MAX_AUDIO_BYTES = 25 * 1024 * 1024  # 25 MB

DEFAULT_PROMPT = (
    "คำสั่งเสียงภาษาไทยปนภาษาอังกฤษ สำหรับจัดการ Homelab Server, "
    "Docker, PM2, Zigbee2MQTT, Home Assistant, Telegram, Cron, CPU, RAM, Disk, GitHub."
)

print(f"[whisper-stt] Loading model={MODEL_NAME} compute={COMPUTE_TYPE} threads={CPU_THREADS}...", flush=True)
t0 = time.time()
MODEL = WhisperModel(MODEL_NAME, device="cpu", compute_type=COMPUTE_TYPE, cpu_threads=CPU_THREADS)
print(f"[whisper-stt] Model ready in {time.time() - t0:.2f}s", flush=True)

TRANSCRIBE_LOCK = threading.Lock()


class SttHandler(BaseHTTPRequestHandler):
    def _send_json(self, code: int, payload: dict) -> None:
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self) -> None:
        if self.path.startswith("/health"):
            self._send_json(200, {
                "ok": True,
                "model": MODEL_NAME,
                "compute_type": COMPUTE_TYPE,
                "cpu_threads": CPU_THREADS,
                "tts": True,
            })
            return
        if self.path.startswith("/tts/voices"):
            self._send_json(200, {"ok": True, "voices": get_available_voices(), "defaultVoice": get_default_voice()})
            return
        self._send_json(404, {"ok": False, "error": "Not found"})

    def do_POST(self) -> None:
        parsed = urlparse(self.path)
        if parsed.path == "/tts":
            try:
                length = int(self.headers.get("Content-Length", "0"))
                raw = self.rfile.read(length) if length > 0 else b"{}"
                data = json.loads(raw.decode("utf-8"))
                text = str(data.get("text") or "").strip()
                context_text = str(data.get("contextText") or "").strip()
                if not text and not context_text:
                    self._send_json(400, {"ok": False, "error": "Missing text"})
                    return
                if not text:
                    text = context_text
                if len(text) > 4000:
                    text = text[:4000]
                if len(context_text) > 12000:
                    context_text = context_text[:12000]
                voice = str(data.get("voice") or get_default_voice()).strip()
                style = str(data.get("style") or "natural").strip().lower()
                mode = str(data.get("mode") or "full").strip().lower()
                if mode == "smart":
                    mode = "medium"
                if mode not in ("short", "medium", "long", "full"):
                    mode = "full"
                try:
                    raw_speed = data.get("speed") if data.get("speed") is not None else data.get("rate")
                    speed = float(raw_speed) if raw_speed is not None else 1.0
                except (TypeError, ValueError):
                    speed = 1.0
                speed = max(0.75, min(1.60, speed))
                mp3 = asyncio.run(synthesize_expressive_mp3(text, voice=voice, style=style, mode=mode, context_text=context_text, speed=speed))
                if not mp3:
                    self._send_json(422, {"ok": False, "error": "Empty audio output"})
                    return
                self.send_response(200)
                self.send_header("Content-Type", "audio/mpeg")
                self.send_header("Content-Length", str(len(mp3)))
                self.end_headers()
                self.wfile.write(mp3)
            except Exception as exc:
                self._send_json(500, {"ok": False, "error": str(exc)})
            finally:
                trim_memory()
            return
        if parsed.path != "/transcribe":
            self._send_json(404, {"ok": False, "error": "Not found"})
            return

        try:
            length = int(self.headers.get("Content-Length", "0"))
        except ValueError:
            self._send_json(400, {"ok": False, "error": "Invalid Content-Length"})
            return

        if length <= 0 or length > MAX_AUDIO_BYTES:
            self._send_json(400, {"ok": False, "error": "Invalid or oversized audio payload"})
            return

        audio_bytes = self.rfile.read(length)
        qs = parse_qs(parsed.query)
        lang_param = (qs.get("lang", ["th"])[0] or "th").strip().lower()
        language = None if lang_param in ("", "auto") else lang_param

        ctype = (self.headers.get("Content-Type") or "").lower()
        suffix = ".webm"
        if "ogg" in ctype:
            suffix = ".ogg"
        elif "mp4" in ctype or "m4a" in ctype:
            suffix = ".m4a"
        elif "wav" in ctype:
            suffix = ".wav"
        elif "mpeg" in ctype or "mp3" in ctype:
            suffix = ".mp3"

        tmp_path = None
        try:
            with tempfile.NamedTemporaryFile(delete=False, suffix=suffix) as tmp:
                tmp.write(audio_bytes)
                tmp_path = tmp.name

            # Decode with ffmpeg to 16kHz mono PCM s16le (avoids PyAV metadata_errors incompatibility)
            ff = subprocess.run(
                [
                    "/usr/bin/ffmpeg",
                    "-nostdin",
                    "-threads", "1",
                    "-i", tmp_path,
                    "-f", "s16le",
                    "-ac", "1",
                    "-acodec", "pcm_s16le",
                    "-ar", "16000",
                    "-loglevel", "error",
                    "pipe:1",
                ],
                capture_output=True,
                timeout=20,
            )
            if ff.returncode != 0:
                raise RuntimeError(ff.stderr.decode("utf-8", errors="replace").strip() or "ffmpeg decode failed")
            audio = np.frombuffer(ff.stdout, dtype=np.int16).astype(np.float32) / 32768.0
            if audio.size == 0:
                self._send_json(200, {"ok": True, "text": "", "language": language or "th", "duration": 0.0, "elapsed_ms": 0, "model": MODEL_NAME})
                return

            start = time.time()
            with TRANSCRIBE_LOCK:
                segments, info = MODEL.transcribe(
                    audio,
                    language=language,
                    beam_size=5,
                    vad_filter=True,
                    vad_parameters={"min_silence_duration_ms": 350},
                    initial_prompt=DEFAULT_PROMPT,
                )
                text = " ".join(seg.text.strip() for seg in segments if seg.text.strip()).strip()
            elapsed_ms = int((time.time() - start) * 1000)

            self._send_json(200, {
                "ok": True,
                "text": text,
                "language": getattr(info, "language", language or "unknown"),
                "duration": round(float(getattr(info, "duration", 0.0)), 2),
                "elapsed_ms": elapsed_ms,
                "model": MODEL_NAME,
            })
        except Exception as exc:
            self._send_json(500, {"ok": False, "error": str(exc)})
        finally:
            if tmp_path and os.path.exists(tmp_path):
                try:
                    os.remove(tmp_path)
                except OSError:
                    pass
            trim_memory()

    def log_message(self, fmt: str, *args) -> None:
        return


def main() -> None:
    server = ThreadingHTTPServer((HOST, PORT), SttHandler)
    print(f"[whisper-stt] Listening on http://{HOST}:{PORT}", flush=True)
    server.serve_forever()


if __name__ == "__main__":
    main()
