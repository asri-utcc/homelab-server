"""Worker job script for WhisperX transcription, alignment, Thai word splitting, and diarization."""

import gc
import json
import math
import os
import re
import sys
import time


def _is_finite_num(val) -> bool:
    return isinstance(val, (int, float)) and not isinstance(val, bool) and math.isfinite(val)


def fmt_ts(sec, sep: str = ",") -> str:
    """Format seconds as HH:MM:SS<sep>mmm; negative or None becomes 0."""
    if not _is_finite_num(sec) or sec < 0:
        sec = 0.0
    total_ms = int(round(float(sec) * 1000))
    ms = total_ms % 1000
    total_s = total_ms // 1000
    s = total_s % 60
    total_m = total_s // 60
    m = total_m % 60
    h = total_m // 60
    return f"{h:02d}:{m:02d}:{s:02d}{sep}{ms:03d}"


def clean_json(obj):
    """Recursively convert NaN/inf to None and numpy scalars to Python types."""
    if hasattr(obj, "item") and callable(obj.item):
        try:
            obj = obj.item()
        except Exception:
            pass
    if isinstance(obj, float):
        return obj if math.isfinite(obj) else None
    if isinstance(obj, dict):
        return {k: clean_json(v) for k, v in obj.items()}
    if isinstance(obj, (list, tuple)):
        return [clean_json(v) for v in obj]
    return obj


def thai_words_from_chars(chars: list[dict], tokenize) -> list[dict]:
    """Map character-level alignments to Thai words using the provided tokenizer."""
    if not chars:
        return []
    ctext = "".join(c.get("char", "") for c in chars)
    tokens = tokenize(ctext)
    words: list[dict] = []
    off = 0
    for tok in tokens:
        if not tok or not tok.strip():
            continue
        idx = ctext.find(tok, off)
        if idx == -1:
            continue
        off = idx + len(tok)
        span = chars[idx:off]
        timed = [
            c for c in span
            if _is_finite_num(c.get("start")) and _is_finite_num(c.get("end"))
        ]
        if timed:
            start = min(float(c["start"]) for c in timed)
            end = max(float(c["end"]) for c in timed)
            scores = [float(c["score"]) for c in timed if _is_finite_num(c.get("score"))]
            score = (sum(scores) / len(scores)) if scores else None
            words.append({"word": tok, "start": start, "end": end, "score": score})
        else:
            words.append({"word": tok, "start": None, "end": None})
    return words


def fill_missing_times(words: list[dict], seg_start: float, seg_end: float) -> list[dict]:
    """Linearly interpolate missing start/end times between timed neighbours or segment edges."""
    if not words:
        return words
    s_edge = float(seg_start) if _is_finite_num(seg_start) else 0.0
    e_edge = float(seg_end) if _is_finite_num(seg_end) else s_edge
    if e_edge < s_edge:
        e_edge = s_edge

    n = len(words)
    i = 0
    while i < n:
        w = words[i]
        if _is_finite_num(w.get("start")) and _is_finite_num(w.get("end")):
            i += 1
            continue
        j = i
        while j < n and not (_is_finite_num(words[j].get("start")) and _is_finite_num(words[j].get("end"))):
            j += 1
        left = float(words[i - 1]["end"]) if i > 0 else s_edge
        right = float(words[j]["start"]) if j < n else e_edge
        if right < left:
            right = left
        count = j - i
        step = (right - left) / count
        for k in range(count):
            ws = left + k * step
            we = left + (k + 1) * step
            words[i + k]["start"] = ws
            words[i + k]["end"] = max(ws, we)
        i = j
    return words


def make_windows(spans: list[tuple[float, float]], win: float = 1.5, hop: float = 0.75, min_len: float = 0.4) -> list[tuple[float, float]]:
    """Generate sliding windows over speech spans."""
    windows: list[tuple[float, float]] = []
    for start, end in spans:
        dur = end - start
        if dur < min_len:
            continue
        if dur <= win:
            windows.append((start, end))
            continue
        t = start
        while t + win <= end + 1e-6:
            windows.append((t, min(t + win, end)))
            t += hop
        if windows and windows[-1][1] < end - 1e-6:
            tail_start = max(start, end - win)
            if end - tail_start >= min_len:
                windows.append((tail_start, end))
    return windows


def smooth_labels(labels: list, min_run: int = 2) -> list:
    """Smooth short runs whose left and right neighbours share the same label."""
    if min_run <= 1 or len(labels) < 3:
        return list(labels)
    out = list(labels)
    changed = True
    while changed:
        changed = False
        i = 0
        while i < len(out):
            j = i + 1
            while j < len(out) and out[j] == out[i]:
                j += 1
            run_len = j - i
            if run_len < min_run and i > 0 and j < len(out) and out[i - 1] == out[j]:
                for k in range(i, j):
                    out[k] = out[i - 1]
                changed = True
            i = j
    return out


def relabel_in_order(labels: list) -> list[str]:
    """Rename labels to SPEAKER_00, SPEAKER_01, ... in order of first appearance."""
    mapping: dict = {}
    out: list[str] = []
    for lbl in labels:
        if lbl not in mapping:
            mapping[lbl] = f"SPEAKER_{len(mapping):02d}"
        out.append(mapping[lbl])
    return out


def merge_turns(windows: list[tuple[float, float]], labels: list[str]) -> list[dict]:
    """Merge adjacent windows with the same label and split overlaps at midpoint."""
    if not windows or not labels:
        return []
    turns: list[dict] = []
    for (s, e), lbl in zip(windows, labels):
        if not turns:
            turns.append({"start": float(s), "end": float(e), "speaker": lbl})
            continue
        prev = turns[-1]
        if prev["speaker"] == lbl and s <= prev["end"] + 1e-6:
            prev["end"] = max(prev["end"], float(e))
        else:
            if s < prev["end"]:
                mid = (s + prev["end"]) / 2.0
                prev["end"] = mid
                s = mid
            turns.append({"start": float(s), "end": float(e), "speaker": lbl})
    return turns


def choose_diarize_engine(mode: str, has_token: bool) -> str:
    """Select diarization engine based on mode and HF token availability."""
    m = (mode or "auto").strip().lower()
    if m == "off":
        return "off"
    if m == "pyannote":
        if not has_token:
            raise ValueError("pyannote diarization requested but no HF token is available")
        return "pyannote"
    if m == "ecapa":
        return "ecapa"
    if m == "auto":
        return "pyannote" if has_token else "ecapa"
    raise ValueError(f"Unknown diarization mode: {mode}")


def split_cues(segments: list[dict], max_chars: int = 42, max_dur: float = 6.0, joiner: str = "") -> list[dict]:
    """Group consecutive timed words into subtitle cues respecting max_chars and max_dur."""
    cues: list[dict] = []
    for seg in segments:
        speaker = seg.get("speaker")
        words = [w for w in (seg.get("words") or []) if _is_finite_num(w.get("start")) and _is_finite_num(w.get("end"))]
        if not words:
            text = (seg.get("text") or "").strip()
            if text and _is_finite_num(seg.get("start")) and _is_finite_num(seg.get("end")):
                cues.append({
                    "start": float(seg["start"]),
                    "end": float(seg["end"]),
                    "text": text,
                    "speaker": speaker,
                })
            continue

        cur_words: list[str] = []
        cur_start: float | None = None
        cur_end: float | None = None
        for w in words:
            w_text = (w.get("word") or "").strip()
            if not w_text:
                continue
            w_start = float(w["start"])
            w_end = float(w["end"])
            if cur_start is None:
                cur_words = [w_text]
                cur_start = w_start
                cur_end = w_end
                continue
            candidate_text = joiner.join([*cur_words, w_text])
            candidate_dur = w_end - cur_start
            if len(candidate_text) > max_chars or candidate_dur > max_dur:
                cues.append({
                    "start": cur_start,
                    "end": cur_end,
                    "text": joiner.join(cur_words),
                    "speaker": speaker,
                })
                cur_words = [w_text]
                cur_start = w_start
                cur_end = w_end
            else:
                cur_words.append(w_text)
                cur_end = w_end
        if cur_words and cur_start is not None and cur_end is not None:
            cues.append({
                "start": cur_start,
                "end": cur_end,
                "text": joiner.join(cur_words),
                "speaker": speaker,
            })
    return cues


def build_srt(cues: list[dict]) -> str:
    """Format cues as SRT."""
    lines: list[str] = []
    for idx, cue in enumerate(cues, 1):
        prefix = f"[{cue['speaker']}] " if cue.get("speaker") else ""
        lines.append(str(idx))
        lines.append(f"{fmt_ts(cue['start'], ',')} --> {fmt_ts(cue['end'], ',')}")
        lines.append(f"{prefix}{cue['text']}")
        lines.append("")
    return "\n".join(lines)


def build_vtt(cues: list[dict]) -> str:
    """Format cues as WebVTT."""
    lines: list[str] = ["WEBVTT", ""]
    for cue in cues:
        prefix = f"[{cue['speaker']}] " if cue.get("speaker") else ""
        lines.append(f"{fmt_ts(cue['start'], '.')} --> {fmt_ts(cue['end'], '.')}")
        lines.append(f"{prefix}{cue['text']}")
        lines.append("")
    return "\n".join(lines)


def build_txt(segments: list[dict]) -> str:
    """Merge consecutive segments from the same speaker into readable transcript lines."""
    merged: list[dict] = []
    for seg in segments:
        text = (seg.get("text") or "").strip()
        if not text:
            continue
        spk = seg.get("speaker") or "SPEAKER_00"
        start = float(seg.get("start") or 0.0)
        if merged and merged[-1]["speaker"] == spk:
            merged[-1]["texts"].append(text)
        else:
            merged.append({"start": start, "speaker": spk, "texts": [text]})
    lines = []
    for item in merged:
        ts = fmt_ts(item["start"], ".").split(".")[0]
        lines.append(f"[{ts}] {item['speaker']}: {' '.join(item['texts'])}")
    return "\n".join(lines) + ("\n" if lines else "")


def decode_audio_pyav(path: str):
    """Decode audio file to mono 16kHz float32 numpy array using PyAV directly."""
    import av
    import numpy as np

    resampler = av.audio.resampler.AudioResampler(format="fltp", layout="mono", rate=16000)
    chunks = []
    with av.open(path) as container:
        for frame in container.decode(audio=0):
            for out_frame in resampler.resample(frame):
                chunks.append(out_frame.to_ndarray().reshape(-1))
        for out_frame in resampler.resample(None):
            chunks.append(out_frame.to_ndarray().reshape(-1))
    if not chunks:
        return np.zeros(0, dtype=np.float32)
    return np.concatenate(chunks).astype(np.float32)


def ecapa_diarize(audio, segments: list[dict], cache_dir: str, num: int | None, min_s: int | None, max_s: int | None, threshold: float):
    """Diarize using SpeechBrain ECAPA-TDNN embeddings and AgglomerativeClustering."""
    import numpy as np
    import pandas as pd
    import torch
    from sklearn.cluster import AgglomerativeClustering
    from speechbrain.inference.speaker import EncoderClassifier

    try:
        from speechbrain.utils.fetching import LocalStrategy
        local_strategy = LocalStrategy.COPY
    except ImportError:
        local_strategy = None

    spans = [
        (float(s["start"]), float(s["end"]))
        for s in segments
        if _is_finite_num(s.get("start")) and _is_finite_num(s.get("end"))
    ]
    windows = make_windows(spans)
    if len(windows) < 2:
        turns = [{"start": s, "end": e, "speaker": "SPEAKER_00"} for s, e in spans]
        return pd.DataFrame(turns, columns=["start", "end", "speaker"])

    savedir = os.path.join(cache_dir, "spkrec-ecapa")
    kwargs = {"source": "speechbrain/spkrec-ecapa-voxceleb", "savedir": savedir, "run_opts": {"device": "cpu"}}
    if local_strategy is not None:
        kwargs["local_strategy"] = local_strategy
    classifier = EncoderClassifier.from_hparams(**kwargs)

    embs = []
    with torch.inference_mode():
        for ws, we in windows:
            i0 = max(0, int(ws * 16000))
            i1 = min(len(audio), int(we * 16000))
            wav = torch.from_numpy(audio[i0:i1]).unsqueeze(0)
            emb = classifier.encode_batch(wav).squeeze().cpu().numpy()
            norm = np.linalg.norm(emb)
            if norm > 0:
                emb = emb / norm
            embs.append(emb)
    X = np.vstack(embs)

    if num is not None:
        n_cl = max(1, min(num, len(windows)))
        raw_labels = AgglomerativeClustering(n_clusters=n_cl, metric="cosine", linkage="average").fit_predict(X)
    else:
        raw_labels = AgglomerativeClustering(
            n_clusters=None,
            distance_threshold=threshold,
            metric="cosine",
            linkage="average",
        ).fit_predict(X)
        n_found = len(set(raw_labels))
        clamped = n_found
        if min_s is not None and clamped < min_s:
            clamped = min_s
        if max_s is not None and clamped > max_s:
            clamped = max_s
        clamped = max(1, min(clamped, len(windows)))
        if clamped != n_found:
            raw_labels = AgglomerativeClustering(n_clusters=clamped, metric="cosine", linkage="average").fit_predict(X)

    labels = relabel_in_order(smooth_labels(raw_labels.tolist()))
    turns = merge_turns(windows, labels)
    return pd.DataFrame(turns, columns=["start", "end", "speaker"])


def _progress(pct: int, msg: str) -> None:
    print(f"LAB_PROGRESS {pct} {msg}", flush=True)


def _int_env(name: str) -> int | None:
    val = os.environ.get(name, "").strip()
    return int(val) if val else None


def main() -> None:
    t0 = time.monotonic()
    in_dir = os.environ["LAB_IN_DIR"]
    out_dir = os.environ["LAB_OUT_DIR"]
    cache_dir = os.environ.get("LAB_CACHE_DIR") or os.getcwd()
    os.makedirs(out_dir, exist_ok=True)

    threads = int(os.environ.get("WX_THREADS") or max(2, (os.cpu_count() or 4) // 2))
    os.environ["HF_HOME"] = os.path.join(cache_dir, "hf")
    os.environ["TORCH_HOME"] = os.path.join(cache_dir, "torch")
    os.environ["HF_HUB_DISABLE_SYMLINKS_WARNING"] = "1"
    os.environ["OMP_NUM_THREADS"] = str(threads)

    media_name = os.environ["WX_MEDIA"]
    media_path = os.path.join(in_dir, media_name)
    lang_req = os.environ.get("WX_LANG", "th").strip() or "th"
    model_name = os.environ.get("WX_MODEL", "large-v3-turbo").strip() or "large-v3-turbo"
    diarize_mode = os.environ.get("WX_DIARIZE", "auto").strip() or "auto"
    num_spk = _int_env("WX_SPEAKERS")
    min_spk = _int_env("WX_MIN_SPEAKERS")
    max_spk = _int_env("WX_MAX_SPEAKERS")
    do_align = os.environ.get("WX_ALIGN", "1").strip() != "0"
    do_thai_words = os.environ.get("WX_THAI_WORDS", "1").strip() != "0"
    batch_size = int(os.environ.get("WX_BATCH") or 8)
    align_model_env = os.environ.get("WX_ALIGN_MODEL", "").strip() or None
    srt_max_chars = int(os.environ.get("WX_SRT_MAX_CHARS") or 42)
    ecapa_threshold = float(os.environ.get("WX_ECAPA_THRESHOLD") or 0.6)

    token_path = os.path.join(in_dir, "hf_token.txt")
    hf_token = None
    if os.path.exists(token_path):
        with open(token_path, "r", encoding="utf-8") as fh:
            hf_token = fh.read().strip() or None
        os.remove(token_path)

    timings: dict[str, float] = {}

    _progress(10, "Decoding audio with PyAV")
    ts = time.monotonic()
    audio = decode_audio_pyav(media_path)
    duration_sec = round(len(audio) / 16000.0, 3)
    timings["decode_sec"] = round(time.monotonic() - ts, 3)

    import torch
    import whisperx

    _progress(20, f"Transcribing with {model_name}")
    ts = time.monotonic()
    model = whisperx.load_model(
        model_name,
        "cpu",
        compute_type="int8",
        download_root=os.path.join(cache_dir, "models"),
        language=(None if lang_req == "auto" else lang_req),
        threads=threads,
    )
    result = model.transcribe(audio, batch_size=batch_size)
    lang = result.get("language") or (lang_req if lang_req != "auto" else "th")
    del model
    gc.collect()
    timings["transcribe_sec"] = round(time.monotonic() - ts, 3)
    _progress(45, "Transcription complete")

    align_model_used = align_model_env or ("airesearch/wav2vec2-large-xlsr-53-th" if lang == "th" else None)
    align_status = "skipped"
    if do_align:
        ts = time.monotonic()
        try:
            model_a, align_meta = whisperx.load_align_model(
                language_code=lang,
                device="cpu",
                model_name=align_model_used,
                model_dir=os.path.join(cache_dir, "hf"),
            )
            result = whisperx.align(
                result["segments"],
                model_a,
                align_meta,
                audio,
                "cpu",
                return_char_alignments=(lang == "th" and do_thai_words),
            )
            del model_a
            gc.collect()
            align_status = "ok"
        except Exception as exc:
            align_status = f"failed: {exc}"
        timings["align_sec"] = round(time.monotonic() - ts, 3)
    _progress(65, f"Alignment {align_status}")

    if lang == "th" and do_thai_words:
        import pythainlp

        tokenize = lambda t: pythainlp.tokenize.word_tokenize(t, engine="newmm", keep_whitespace=False)
        for seg in result.get("segments", []):
            if "chars" in seg:
                words = thai_words_from_chars(seg["chars"], tokenize)
                seg["words"] = fill_missing_times(words, seg.get("start", 0.0), seg.get("end", 0.0))
                del seg["chars"]

    engine = choose_diarize_engine(diarize_mode, bool(hf_token))
    diarize_status = "skipped"
    if engine != "off":
        ts = time.monotonic()
        df = None
        if engine == "pyannote":
            try:
                from whisperx.diarize import DiarizationPipeline

                pipe = DiarizationPipeline(use_auth_token=hf_token, device="cpu")
                df = pipe(audio, num_speakers=num_spk, min_speakers=min_spk, max_speakers=max_spk)
                diarize_status = "ok"
            except Exception as exc:
                if diarize_mode == "auto":
                    engine = "ecapa"
                    diarize_status = f"fallback_ecapa: {exc}"
                else:
                    raise
        if engine == "ecapa":
            df = ecapa_diarize(audio, result.get("segments", []), cache_dir, num_spk, min_spk, max_spk, ecapa_threshold)
            if diarize_status == "skipped":
                diarize_status = "ok"

        if df is not None and not df.empty:
            assign = getattr(whisperx, "assign_word_speakers", None)
            if assign is None:
                from whisperx.diarize import assign_word_speakers as assign
            try:
                result = assign(df, result, fill_nearest=True)
            except TypeError:
                result = assign(df, result)
        timings["diarize_sec"] = round(time.monotonic() - ts, 3)
    _progress(85, f"Diarization {engine} ({diarize_status})")

    segments = result.get("segments", [])
    speakers = sorted({s["speaker"] for s in segments if s.get("speaker")})
    full_text = " ".join((s.get("text") or "").strip() for s in segments if (s.get("text") or "").strip())
    total_words = sum(len(s.get("words") or []) for s in segments)
    timings["total_sec"] = round(time.monotonic() - t0, 3)

    payload = clean_json({
        "meta": {
            "model": model_name,
            "language": lang,
            "duration_sec": duration_sec,
            "device": "cpu",
            "threads": threads,
            "batch_size": batch_size,
            "align": {"enabled": do_align, "model": align_model_used, "status": align_status},
            "thai_words": do_thai_words,
            "diarization": {
                "mode": diarize_mode,
                "engine": engine,
                "status": diarize_status,
                "num_speakers": len(speakers),
            },
            "node": os.environ.get("LAB_NODE_ID", "unknown"),
            "timings": timings,
            "versions": {
                "torch": getattr(torch, "__version__", None),
                "whisperx": getattr(whisperx, "__version__", None),
            },
        },
        "segments": segments,
        "speakers": speakers,
        "full_text": full_text,
    })

    with open(os.path.join(out_dir, "transcript.json"), "w", encoding="utf-8") as fh:
        json.dump(payload, fh, ensure_ascii=False, indent=2)

    cues = split_cues(segments, max_chars=srt_max_chars, joiner=("" if lang == "th" else " "))
    with open(os.path.join(out_dir, "transcript.srt"), "w", encoding="utf-8") as fh:
        fh.write(build_srt(cues))
    with open(os.path.join(out_dir, "transcript.vtt"), "w", encoding="utf-8") as fh:
        fh.write(build_vtt(cues))
    with open(os.path.join(out_dir, "transcript.txt"), "w", encoding="utf-8") as fh:
        fh.write(build_txt(segments))

    summary = {
        "language": lang,
        "duration_sec": duration_sec,
        "segments": len(segments),
        "words": total_words,
        "speakers": speakers,
        "diarization_engine": engine,
    }
    _progress(100, "Done")
    print("WX_SUMMARY " + json.dumps(summary, ensure_ascii=False), flush=True)


if __name__ == "__main__":
    main()
