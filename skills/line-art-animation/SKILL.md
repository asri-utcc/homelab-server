---
name: line-art-animation
description: Animated ink line-art (ลายเส้นหมึกบนกระดาษ) SVG/TypeScript scenes and videos — walking/drinking characters, explainer diagrams that draw themselves on, day/night scenes — using the JDhruv14/line-art-animation kit, with Thai TTS from motion-studio and frame capture offloaded to Agent Hub workers. Use for "คลิปลายเส้น", "line art animation", "แอนิเมชันวาดเส้น", hand-drawn/ink/doodle explainer clips.
---

# Line-Art Animation (homelab)

Kit (MIT, upstream github.com/JDhruv14/line-art-animation): `/home/dev/projects/homelab-server/line-art-animation`
(also linked as `~/.claude/skills/line-art-animation`). Read its `skills/line-art-animation/SKILL.md` and
`references/{style,motion,scenes,video}.md` before drawing — rules: open double-stroke limbs, `gait()` for walking
(no sine bobbing), springs/pendulums for anything hanging, ink = currentColor on warm paper, 1–2 flat accents.

## Video workflow (audio-first)
1. Write `script.json` (motion-studio format) → `/home/dev/.local/bin/motion-studio tts script.json -o <work> --voice gemini:Charon --style documentary` → `timeline.json` (scenes + cues).
2. Make a project in `line-art-animation/projects/<slug>/` (`index.html` + `main.ts`; copy `projects/desalination/` as the
   reference: 9:16 page, header + card + highlighted subtitle, `window.__TL` timeline, `rev()` draw-on synced to cue times, `figure.ts` character).
3. `laa-render build <proj> --data <work>/timeline.json` → single-file `dist/index.html` (esbuild from motion-studio, fonts inlined; no npm install).
4. QA stills (light, homelab OK): `laa-render still <proj> <sec> -o x.png` — inspect several before rendering.
5. Video: `laa-render video <proj> --seconds <totalSec> -o <work>/render.mp4` — ALWAYS offloaded (`agent-ctl run`, default node
   `asridaytrade`: Chrome + ffmpeg + Node 24). Never capture full videos on homelab.
6. `motion-studio mix <work>/render.mp4 <work>/timeline.json -o /home/dev/.gemini/outputs/videos/<slug>.mp4 --bgm warm_tech` → `motion-studio preview` → `motion-studio send-telegram` + local-file links + cost (same delivery rules as motion-video-studio).
