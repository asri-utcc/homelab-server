# hand-gesture-real pipeline

Photoreal gesture tutorial where the right-hand panel is the real Hand Control engine's output.

1. Pose photos: Google Flow Nano Banana (0 cr) with `r_open.jpg` / `l_open.jpg` as refs → `~/.gemini/outputs/google-flow/refs/hand-gestures/`.
2. Motion clips: Flow Omni Frames mode, first→last pose photo (`videos.txt`, `videos2.txt`), 3 cr/s at 720p.
3. `make_spec.py` → `spec.json`: forward / reverse / hold segments per scene, sized to the TTS timeline.
4. Worker job (`run_all.py` = `assemble.py` with ffmpeg, then `analyze.py` with MediaPipe HandLandmarker on the assembled
   30 fps scene clips; frames are flipped back to raw camera view, as the live page sees them).
5. `node replay.js <landmarks dir> engineData.json replay_spec.json` feeds the landmarks through
   `homelab-agent/hand_engine.js` — the events in the video are exactly what the agent would send.
