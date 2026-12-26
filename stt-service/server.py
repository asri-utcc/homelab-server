#!/usr/bin/env python3
"""Lightweight local Speech-to-Text + TTS HTTP service.

Default STT engine: Typhoon ASR Real-Time (SCB 10X FastConformer-Transducer 115M,
int8 ONNX via sherpa-onnx) — high Thai accuracy, low latency, ~250 MB RAM on CPU.
Fallback/optional engine: faster-whisper (set STT_ENGINE=whisper).
"""

import asyncio
import ctypes
import gc
import json
import os
import re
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

HOST = os.environ.get("STT_HOST", "127.0.0.1")
PORT = int(os.environ.get("STT_PORT", "8096"))
STT_ENGINE = os.environ.get("STT_ENGINE", "typhoon").strip().lower()
CPU_THREADS = int(os.environ.get("STT_THREADS", os.environ.get("WHISPER_THREADS", "4")))
MAX_AUDIO_BYTES = 25 * 1024 * 1024  # 25 MB

# Typhoon ASR Real-Time (SCB 10X, int8 ONNX via sherpa-onnx)
TYPHOON_REPO = os.environ.get("TYPHOON_REPO", "juti-ai/typhoon-asr-realtime-onnx")
TYPHOON_DIR = os.environ.get(
    "TYPHOON_MODEL_DIR",
    "/home/dev/projects/stt-service/models/typhoon-asr-realtime-onnx",
)

# Optional Whisper fallback settings (only loaded when STT_ENGINE=whisper)
WHISPER_MODEL_NAME = os.environ.get("WHISPER_MODEL", "small")
COMPUTE_TYPE = os.environ.get("WHISPER_COMPUTE", "int8")
DEFAULT_PROMPT = (
    "คำสั่งเสียงภาษาไทยปนภาษาอังกฤษ สำหรับจัดการ Homelab Server, "
    "Docker, PM2, Zigbee2MQTT, Home Assistant, Telegram, Cron, CPU, RAM, Disk, GitHub."
)

MODEL = None
VAD_MODEL_PATH = None
ACTIVE_MODEL_NAME = ""


def _ensure_typhoon_files(model_dir: str) -> dict:
    required = [
        "encoder.int8.onnx",
        "decoder.int8.onnx",
        "joiner.int8.onnx",
        "tokens.txt",
    ]
    optional = ["silero_vad.onnx"]
    missing = [f for f in required if not os.path.isfile(os.path.join(model_dir, f))]
    if missing:
        from huggingface_hub import snapshot_download

        snapshot_download(
            repo_id=TYPHOON_REPO,
            local_dir=model_dir,
            allow_patterns=required + optional,
        )
    paths = {f: os.path.join(model_dir, f) for f in required}
    vad_path = os.path.join(model_dir, "silero_vad.onnx")
    paths["silero_vad.onnx"] = vad_path if os.path.isfile(vad_path) else None
    return paths


def _normalize_thai_text(text: str) -> str:
    if not text:
        return ""
    # Typhoon ASR sometimes emits Sara Am (ำ) decomposed as Nikhahit + Sara Aa (ํ + า)
    text = text.replace("\u0e4d\u0e32", "\u0e33")
    # Collapse excessive spaces while preserving single spaces
    text = re.sub(r"\s+", " ", text).strip()
    return text


def _load_stt_engine() -> None:
    global MODEL, VAD_MODEL_PATH, ACTIVE_MODEL_NAME
    t0 = time.time()
    if STT_ENGINE == "whisper":
        from faster_whisper import WhisperModel

        ACTIVE_MODEL_NAME = WHISPER_MODEL_NAME
        print(
            f"[stt-service] Loading faster-whisper model={ACTIVE_MODEL_NAME} compute={COMPUTE_TYPE} threads={CPU_THREADS}...",
            flush=True,
        )
        MODEL = WhisperModel(
            ACTIVE_MODEL_NAME,
            device="cpu",
            compute_type=COMPUTE_TYPE,
            cpu_threads=CPU_THREADS,
        )
        print(f"[stt-service] faster-whisper ready in {time.time() - t0:.2f}s", flush=True)
    else:
        import sherpa_onnx

        ACTIVE_MODEL_NAME = "typhoon-asr-realtime"
        print(
            f"[stt-service] Loading Typhoon ASR Real-Time ({TYPHOON_REPO}) threads={CPU_THREADS}...",
            flush=True,
        )
        files = _ensure_typhoon_files(TYPHOON_DIR)
        MODEL = sherpa_onnx.OfflineRecognizer.from_transducer(
            encoder=files["encoder.int8.onnx"],
            decoder=files["decoder.int8.onnx"],
            joiner=files["joiner.int8.onnx"],
            tokens=files["tokens.txt"],
            model_type="nemo_transducer",
            num_threads=CPU_THREADS,
            provider="cpu",
            decoding_method="greedy_search",
        )
        VAD_MODEL_PATH = files.get("silero_vad.onnx")
        print(
            f"[stt-service] Typhoon ASR Real-Time ready in {time.time() - t0:.2f}s (vad={'yes' if VAD_MODEL_PATH else 'no'})",
            flush=True,
        )


_load_stt_engine()

TRANSCRIBE_LOCK = threading.Lock()


def _transcribe_typhoon(audio: np.ndarray, sample_rate: int = 16000) -> str:
    """Decode 16kHz float32 mono PCM using Typhoon ASR Real-Time (sherpa-onnx)."""
    duration_sec = audio.size / float(sample_rate)

    # For long clips (> 25s) with Silero VAD available, segment on speech pauses
    if duration_sec > 25.0 and VAD_MODEL_PATH:
        try:
            import sherpa_onnx

            vad_cfg = sherpa_onnx.VadModelConfig()
            vad_cfg.silero_vad.model = VAD_MODEL_PATH
            vad_cfg.silero_vad.min_silence_duration = 0.35
            vad_cfg.silero_vad.min_speech_duration = 0.20
            vad_cfg.silero_vad.max_speech_duration = 25.0
            vad_cfg.sample_rate = sample_rate
            vad = sherpa_onnx.VoiceActivityDetector(vad_cfg, buffer_size_in_seconds=60)

            window = 512
            parts = []
            for i in range(0, audio.size, window):
                vad.accept_waveform(audio[i : i + window])
                while not vad.empty():
                    seg = vad.front.samples
                    vad.pop()
                    if len(seg) > 0:
                        s = MODEL.create_stream()
                        s.accept_waveform(sample_rate, seg)
                        MODEL.decode_stream(s)
                        piece = _normalize_thai_text(s.result.text)
                        if piece:
                            parts.append(piece)
            vad.flush()
            while not vad.empty():
                seg = vad.front.samples
                vad.pop()
                if len(seg) > 0:
                    s = MODEL.create_stream()
                    s.accept_waveform(sample_rate, seg)
                    MODEL.decode_stream(s)
                    piece = _normalize_thai_text(s.result.text)
                    if piece:
                        parts.append(piece)
            if parts:
                return _normalize_thai_text(" ".join(parts))
        except Exception as exc:
            print(f"[stt-service] VAD segmentation fallback to direct decode: {exc}", flush=True)

    # Direct single-pass decode (fast & avoids dropping short voice commands)
    s = MODEL.create_stream()
    s.accept_waveform(sample_rate, audio)
    MODEL.decode_stream(s)
    return _normalize_thai_text(s.result.text)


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
                "engine": STT_ENGINE,
                "model": ACTIVE_MODEL_NAME,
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
                persona = data.get("persona") if isinstance(data.get("persona"), dict) else None
                mp3 = asyncio.run(synthesize_expressive_mp3(text, voice=voice, style=style, mode=mode, context_text=context_text, speed=speed, persona=persona))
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

            # Decode with ffmpeg to 16kHz mono PCM s16le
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
            duration_sec = round(float(audio.size) / 16000.0, 2)
            if audio.size == 0:
                self._send_json(200, {
                    "ok": True,
                    "text": "",
                    "language": language or "th",
                    "duration": 0.0,
                    "elapsed_ms": 0,
                    "model": ACTIVE_MODEL_NAME,
                    "engine": STT_ENGINE,
                })
                return

            start = time.time()
            with TRANSCRIBE_LOCK:
                if STT_ENGINE == "whisper":
                    segments, info = MODEL.transcribe(
                        audio,
                        language=language,
                        beam_size=5,
                        vad_filter=True,
                        vad_parameters={"min_silence_duration_ms": 350},
                        initial_prompt=DEFAULT_PROMPT,
                    )
                    text = " ".join(seg.text.strip() for seg in segments if seg.text.strip()).strip()
                    detected_lang = getattr(info, "language", language or "th")
                    duration_sec = round(float(getattr(info, "duration", duration_sec)), 2)
                else:
                    text = _transcribe_typhoon(audio, sample_rate=16000)
                    detected_lang = language or "th"
            elapsed_ms = int((time.time() - start) * 1000)

            self._send_json(200, {
                "ok": True,
                "text": text,
                "language": detected_lang,
                "duration": duration_sec,
                "elapsed_ms": elapsed_ms,
                "model": ACTIVE_MODEL_NAME,
                "engine": STT_ENGINE,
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
    print(f"[stt-service] Listening on http://{HOST}:{PORT} (engine={STT_ENGINE}, model={ACTIVE_MODEL_NAME})", flush=True)
    server.serve_forever()


if __name__ == "__main__":
    main()
