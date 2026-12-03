---
name: offload-jobs
description: MANDATORY self-protection offload skill — dispatch ALL heavy CPU/RAM/GPU compute, Whisper/WhisperX speech-to-text transcription with word-level timestamps, Thai word splitting, speaker diarization (แยกคนพูด), subtitle files (via `/home/dev/.local/bin/stt-offload`), media/audio/video/image rendering, multi-step media assembly, OCR, ML models, or batch Python/Node scripts to connected Homelab Agent Hub worker nodes (e.g. asridaytrade, servergigi) via `/home/dev/.local/bin/agent-ctl` (`run`, `remotion`, `render`, `blender`), with cached `--setup` dependency installation on workers and automatic fallback ONLY when no worker is online (exit code 3).
---

# Mandatory Heavy Workload & Media Offload (`job.run` / Homelab Agent Hub)

> **MANDATORY SELF-PROTECTION POLICY:** Never run heavy CPU/RAM (>1 GB) media, transcription (`faster-whisper` / `whisper`), rendering, local neural audio synthesis, or multi-step media assembly directly on `homelab` when a worker node is online. Even if extra libraries, Python venvs, or model weights must be installed on the worker first, ALWAYS offload via `--setup` + `--cache-key` (cached permanently in `LAB_CACHE_DIR` after first install). Fall back to local `homelab` **ONLY** if `agent-ctl` exits with code `3` (`NO_NODE`).

Use this skill whenever you need to run a **heavy, CPU/GPU/RAM-intensive, media, transcription, rendering, or long-running workload** on Homelab Agent Hub worker nodes without writing a custom Go handler or recompiling `homelab-agent.exe`.

## CLI & Endpoints
- CLI (always call by full path — PM2 PATH lacks `~/.local/bin`): `/home/dev/.local/bin/agent-ctl`
  - Submit & run job: `/home/dev/.local/bin/agent-ctl run ...`
  - List jobs: `/home/dev/.local/bin/agent-ctl jobs [--kind generic] [--limit 20] [--json]`
  - Cancel job: `/home/dev/.local/bin/agent-ctl cancel <jobId> [--json]`
  - List online nodes & capabilities: `/home/dev/.local/bin/agent-ctl nodes`
- Hub REST API:
  - `POST /api/agent-hub/jobs` — create & dispatch (or queue if worker is at `maxJobs`)
  - `GET /api/agent-hub/jobs?kind=generic&limit=50` — list recent jobs
  - `GET /api/agent-hub/jobs/:jobId` — live status + `logTail`
  - `GET /api/agent-hub/jobs/:jobId/result` — download `result.tar.gz`
  - `POST /api/agent-hub/jobs/:jobId/cancel` — kill active process tree / remove from queue

## Environment Variables Available Inside Remote Jobs
Every `job.run` command runs via `cmd.exe /S /C` on Windows (use `%VAR%`, or invoke `powershell -NoProfile -Command "..."` for PowerShell) and `/bin/sh -c` on Linux/macOS (use `$VAR`):
- `LAB_JOB_ID`, `LAB_JOB_NAME`, `LAB_NODE_ID`
- `LAB_WORK_DIR` — isolated per-job working directory (cleaned up after upload)
- `LAB_IN_DIR` (`LAB_INPUT_DIR`) — extracted files/folders passed via `--input`
- `LAB_OUT_DIR` (`LAB_OUTPUT_DIR`) — **everything written here is automatically archived into `result.tar.gz`** (plus `_job.log` and any `--collect` globs)
- `LAB_CACHE_DIR` — persistent per-`--cache-key` directory for `--setup` dependencies (venv, models, node_modules); skipped automatically on future runs when setup SHA-1 marker already exists
- `PYTHONUNBUFFERED=1`, `PYTHONIOENCODING=utf-8` (and detected tool dirs for Python, Node, FFmpeg, Git, Blender are auto-added to `PATH`)
- Progress updates: print `LAB_PROGRESS <0..100> <message>` to stdout to update live progress bar on `/agent-hub`.

## Key CLI Flags (`agent-ctl run`)
| Flag | Description |
|---|---|
| `--name <label>` | Human-readable job label shown in `/agent-hub` and `agent-ctl jobs` |
| `--requires <caps>` | Comma-separated capabilities, e.g. `python,nvidia-gpu`, `ffmpeg-nvenc`, `nodejs`, `blender` (aliases supported: `gpu`, `nvenc`, `node`, `python3`, `blender`) |
| `--os <any\|windows\|linux\|darwin>` | Filter target worker OS (default `any`) |
| `--node <id\|alias\|auto>` | Pin to a specific worker by ID or Alias (e.g. `asridaytrade` or `"เครื่องเรนเดอร์"`), or `auto` (default) |
| `--input <path>` | Repeatable local file or directory on `homelab` (must be under `/home/dev/projects/`, `/home/dev/.gemini/`, or `/tmp/`; max 500 MB tar.gz) |
| `--cmd <str>` | Cross-platform shell command |
| `--cmd-win <str>` / `--cmd-posix <str>` | OS-specific commands (Windows `cmd.exe` vs Linux/macOS `/bin/sh`) |
| `--setup <str>` + `--cache-key <key>` | One-time setup command run inside `LAB_CACHE_DIR`, cached by key + setup SHA-1 |
| `--collect <glob>` | Repeatable relative path/glob inside `LAB_WORK_DIR` to include alongside `LAB_OUT_DIR` |
| `--env KEY=VAL` | Repeatable extra environment variable |
| `--timeout <sec>` | Hard timeout in seconds (default `1800`, max `86400`) |
| `--out-dir <dir>` | Local extraction directory (default `/home/dev/.gemini/outputs/offload/<jobId>`) |
| `--spec <file.json>` | Load full job JSON spec (CLI flags override) |
| `--no-wait` | Submit immediately and print `jobId` |
| `--json` | Emit single-line JSON summary (`ok`, `jobId`, `node`, `status`, `exitCode`, `outDir`, `files`, `error`) |

## Exit Codes & Automatic Fallback Pattern
- `0` — Completed successfully (`exitCode == 0`, outputs extracted to `--out-dir`)
- `2` — Remote command failed (`exitCode != 0`; `_job.log` and any partial outputs are still downloaded)
- `3` — **No matching worker online / hub unavailable (`409 NO_NODE` or `404`) → fall back to running locally on `homelab`**
- `4` — Timeout or worker node lost (`status=timeout|lost`)
- `130` — Cancelled (`Ctrl+C` or `agent-ctl cancel`)

## Examples

### 1. Audio/Video Speech-to-Text (`faster-whisper`) on Worker Node (Recommended Script Pattern — Avoids `cmd.exe` Quote Escaping)
Write a tiny `transcribe_job.py` into `/tmp/whisper_job/` alongside (or referencing) the audio/video file, then pass both via `--input`:
```python
# /tmp/whisper_job/transcribe_job.py
import glob, json, os
from faster_whisper import WhisperModel

in_dir, out_dir, cache_dir = os.environ["LAB_IN_DIR"], os.environ["LAB_OUT_DIR"], os.environ["LAB_CACHE_DIR"]
media = [p for p in glob.glob(os.path.join(in_dir, "*")) if not p.endswith(".py")][0]
print("LAB_PROGRESS 15 Loading faster-whisper model...", flush=True)
model = WhisperModel("medium", device="auto", compute_type="int8", download_root=os.path.join(cache_dir, "models"))
segments, info = model.transcribe(media, language="th", vad_filter=True)
rows = [{"start": round(s.start, 2), "end": round(s.end, 2), "text": s.text.strip()} for s in segments]
with open(os.path.join(out_dir, "transcript.json"), "w", encoding="utf-8") as f:
    json.dump({"language": info.language, "duration": info.duration, "segments": rows}, f, ensure_ascii=False, indent=2)
print("LAB_PROGRESS 100 Done", flush=True)
```
Dispatch to worker (auto-installs `faster-whisper` once in `%LAB_CACHE_DIR%\venv` and caches model weights in `%LAB_CACHE_DIR%\models`):
```bash
/home/dev/.local/bin/agent-ctl run \
  --name "whisper-transcribe" \
  --requires python \
  --input /tmp/whisper_job/transcribe_job.py \
  --input /tmp/whisper_job/audio.wav \
  --cache-key whisper-ct2-v1 \
  --setup "python -m venv venv && (if exist venv\\Scripts\\pip.exe (venv\\Scripts\\pip install -U pip faster-whisper) else (venv/bin/pip install -U pip faster-whisper))" \
  --cmd-win '"%LAB_CACHE_DIR%\venv\Scripts\python.exe" "%LAB_IN_DIR%\transcribe_job.py"' \
  --cmd-posix '"$LAB_CACHE_DIR/venv/bin/python" "$LAB_IN_DIR/transcribe_job.py"' \
  --out-dir /home/dev/.gemini/outputs/offload/whisper-transcribe
```

### 1b. WhisperX: transcription + word-level timings + speaker separation (`stt-offload`)
Use `/home/dev/.local/bin/stt-offload` (never call the WhisperX library directly on `homelab`):
```bash
/home/dev/.local/bin/stt-offload <media> --lang th [--speakers 2] [--json]
```
- **Flags:** `--lang <code|auto>` (default `th`), `--model <name>` (default `large-v3-turbo`), `--diarize {auto,pyannote,ecapa,off}` (default `auto`), `--speakers N`, `--min-speakers N`, `--max-speakers N`, `--no-align`, `--no-thai-words`, `--threads N`, `--batch-size N`, `--node <name>` (default `servergigi`), `--timeout <sec>` (default `7200`), `--out-dir <dir>`, `--hf-token-file <path>` (default `~/.config/homelab/hf_token`), `--dry-run`, `--json`.
- **Outputs:** `transcript.json`, `transcript.srt`, `transcript.vtt`, `transcript.txt` inside `--out-dir` (default `/home/dev/.gemini/outputs/offload/stt-offload/<stem>-<timestamp>`). JSON includes `segments[].words[].start/end/speaker` and `meta.diarization.engine`.
- **Diarization engines:** `auto` uses `pyannote` when an HF token exists, otherwise falls back to `ecapa` (no token required, though less accurate than `pyannote`).
- **Enable `pyannote`:** accept the terms on `https://hf.co/pyannote/speaker-diarization-3.1` and `https://hf.co/pyannote/segmentation-3.0`, then save your Hugging Face token to `~/.config/homelab/hf_token` (`chmod 600`).
- **Caching & setup:** the first run installs ~2–3 GB into cache key `wx-cpu-v1` on the worker (~10–20 minutes); subsequent runs hit the cache. When changing `wx_setup.py`, bump `SETUP_REV` in `stt-offload`.
- **Node & fallback:** defaults to `servergigi` (CPU, more free RAM), falls back to `auto` on exit `3`, and then to the local `http://127.0.0.1:8096` daemon (no diarization/alignment).

### 2. Dedicated Rendering & Media Subcommands (`remotion` / `blender` / `render`)
- **Remotion video render:** `/home/dev/.local/bin/agent-ctl remotion --comp <CompId> --props /tmp/work/timeline.json -o /tmp/work/video_silent.mp4` *(or call `/home/dev/.local/bin/motion-studio render ...`, which delegates automatically)*
- **Blender 3D render:** `/home/dev/.local/bin/agent-ctl blender --script /tmp/scene.py --wait`
- **Distributed FFmpeg encode/composite:** `/home/dev/.local/bin/agent-ctl render ...` or `agent-ctl run --requires ffmpeg ...`

### 3. Safe Fallback to Local `homelab` ONLY When Exit Code is `3` (`NO_NODE`)
```bash
/home/dev/.local/bin/agent-ctl run --name "heavy-task" --requires python --cmd-win "..." --cmd-posix "..." --out-dir "$OUT"
rc=$?
if [[ $rc -eq 3 ]]; then
  echo "No worker online — running throttled fallback on homelab..."
  # For STT fallback ONLY when workers are offline, reuse existing daemon instead of loading Whisper in RAM:
  # curl -sS -X POST "http://127.0.0.1:8096/transcribe?language=th" --data-binary @audio.wav
  nice -n 15 OMP_NUM_THREADS=2 python3 local_script.py
fi
```

## Security & Operational Notes
- Hub strictly restricts `--input` paths to `/home/dev/projects/`, `/home/dev/.gemini/`, and `/tmp/` (symlinks resolved via `realpathSync`), returning HTTP `400` otherwise.
- Hub enforces per-node `maxJobs` queueing (`status=pending` → auto-dispatched when a slot frees up) and runs a 10s watchdog that marks jobs `lost` if a worker stops heartbeating (>45s) or `timeout` if exceeded.
- Both `job.run` and `job.cancel` kill the full child process tree on Windows (`taskkill /T /F` / Job Object) and POSIX (negative process-group `SIGKILL`).
