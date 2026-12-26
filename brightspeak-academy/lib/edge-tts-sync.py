#!/usr/bin/env python3
"""
Synthesizes Edge-TTS MP3 + exact WordBoundary timestamps JSON in a single call.
Args (JSON via stdin): { text, voice, rate, pitch, outMp3, outTimings }
"""
import asyncio
import json
import sys
import edge_tts


async def main() -> None:
    payload = json.loads(sys.stdin.read())
    text = str(payload.get("text", "")).strip()
    voice = str(payload.get("voice", "en-US-AvaNeural"))
    rate = str(payload.get("rate", "-10%"))
    pitch = str(payload.get("pitch", "+0Hz"))
    out_mp3 = str(payload["outMp3"])
    out_timings = str(payload["outTimings"])

    if not text:
        raise ValueError("Empty text")

    comm = edge_tts.Communicate(
        text,
        voice,
        rate=rate,
        pitch=pitch,
        boundary="WordBoundary",
    )

    timings = []
    with open(out_mp3, "wb") as f:
        async for chunk in comm.stream():
            ctype = chunk.get("type")
            if ctype == "audio":
                f.write(chunk["data"])
            elif ctype == "WordBoundary":
                start_ms = round(chunk["offset"] / 10000)
                end_ms = round((chunk["offset"] + chunk["duration"]) / 10000)
                timings.append({
                    "w": str(chunk.get("text", "")),
                    "s": start_ms,
                    "e": max(start_ms + 40, end_ms),
                })

    with open(out_timings, "w", encoding="utf-8") as tf:
        json.dump(timings, tf, ensure_ascii=False)


if __name__ == "__main__":
    asyncio.run(main())
