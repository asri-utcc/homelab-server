# Design Spec: Flow Ad Factory — Story / Cartoon Drama Mode & Thai Voiceover Post-Production

**Date:** 2026-12-09  
**Owner:** Homelab (`lab-dashboard` / `homelab-server`)  
**Status:** Approved by user ("จัดการทางเลือกบีเลย" — Option B)

---

## 1. Intent & Why

Extend **Flow Ad Factory** (`/flow-factory`) from a product-review-only generator into a **dual-mode Google Flow studio** where the user can switch seamlessly between:
1. **🛒 โหมดรีวิวสินค้า (`mode: 'ad'`)** — Existing product ad & affiliate ("ปัดตะกร้า") pipeline.
2. **🎭 โหมดละคร / การ์ตูนเล่าเรื่อง (`mode: 'story'`)** — Narrative 15–30s continuous storytelling clips (e.g. *"น้องลีโอ คนอ้วน ลดน้ำหนักภายใน 30 วัน"*), complete with multi-act Flow prompts, flexible character locking (`face_only` vs `face_body`), optional co-star character in place of a product, and **worker-offloaded Thai Voiceover + Burned-in Thai Subtitles** (`final.mp4`).

---

## 2. Approaches Considered

| Approach | Description | Trade-offs |
|---|---|---|
| **Option A — Story Mode (Visual Flow + Captions only)** | Add `ad`/`story` mode switcher, `face_only` lock, co-star ref, 3-act story prompts, and story social captions; output raw Google Flow MP4 with BGM/SFX only. | Faster to ship, zero TTS/FFmpeg post-processing, but videos lack spoken Thai narration & burned-in subtitles. |
| **Option B — Full Story Mode + Thai Voiceover & Subtitles (Chosen)** | Everything in Option A **plus** an integrated Post-Production step: `motion-studio tts` (Gemini 2.5 TTS / Edge-TTS) generates Thai narration + synced `.srt`/`.ass` subtitles, then offloads FFmpeg audio ducking + subtitle burn (`NotoSansThai-Bold.ttf`) to a Hub worker via `agent-ctl run --requires ffmpeg` to produce `final.mp4`. | Complete end-to-end Thai storytelling clips ("บันทึกเล่าเรื่อง") ready for TikTok/Reels/Shorts; preserves raw Flow MP4 alongside final dubbed MP4; zero heavy CPU load on `homelab`. |

---

## 3. Architecture & Changes

### 3.1 Backend (`lab-dashboard/flow-factory-manager.js` & `server.js`)
1. **Project Schema Extensions (`mode: 'ad' | 'story'`)**:
   - `mode`: `'ad'` (default, full backward compatibility) or `'story'`
   - `storyGenre`: `'transformation' | 'drama' | 'cartoon' | 'motivation' | 'comedy'`
   - `lockScope`: `'face_body'` (default) or `'face_only'` (recommended for transformation stories so body proportions can evolve from chubby → fit while keeping the character's face consistent)
   - `coCharacterId`, `coCharacterName`: optional 2nd character for dialogue/interaction scenes (uses the free `--ref` slot when no product is attached)
   - `ttsStyle`, `bgmPreset` (`'auto_flow' | 'story_cinematic' | 'warm_tech' | 'dawn_ambient' | 'none'`), `burnSubtitles` (`boolean`), `ttsCost`, `srtPath`
2. **Prompt & Ref Builders**:
   - `collectProjectRefs(proj)` respects `lockScope === 'face_only'` (only `face_sheet.png`) and attaches `coCharacter`'s `face_sheet.png` in Story Mode when available (capped at 3 refs).
   - `buildStoryVideoPrompt(...)` generates coherent 1-act (15s), 2-act (20s = 10+10), or 3-act (25–30s = 10+10+5 / 10+10+10) narrative prompts tailored to `storyGenre` (with special support for 30-day transformation arcs like *"น้องลีโอลดน้ำหนัก 30 วัน"*) plus matching segmented Thai narration (`thaiScript`).
   - `STORY_PRESETS` exposed via `/api/flow-factory/status` (or `/api/flow-factory/presets`) including the 1-click **"น้องลีโอ ลดน้ำหนัก 30 วัน"** preset.
3. **Post-Production Pipeline (`POST /api/flow-factory/projects/:id/post-produce`)**:
   - Step 1: Split `thaiScript` into timed beats matching the video's duration (`ffprobe`), run `/home/dev/.local/bin/motion-studio tts` (`gemini:*` or `th-TH-*Neural`) to create `narration_full.wav` + `timeline.json`.
   - Step 2: Build vertical 9:16 `subtitles.ass` (`PlayResX: 720`, `PlayResY: 1280`, `Noto Sans Thai` bold, clean dark outline, positioned safely above TikTok/Reels bottom UI) + optional `ctaText` header/footer tag.
   - Step 3: Offload FFmpeg mix + subtitle burn to a Hub worker via `/home/dev/.local/bin/agent-ctl run --requires ffmpeg`, staging `raw.mp4`, `narration_full.wav`, optional `bgm_*.wav`, `subtitles.ass`, `NotoSansThai-Bold.ttf`, and `fc.txt` (`-filter_complex_script`). Falls back to throttled `nice -n 15 ffmpeg -threads 2` ONLY if `agent-ctl` exits with code `3` (`NO_NODE`).
   - Step 4: Save `final.mp4` (`finalVideoPath`) + `qa_final_sheet.jpg`, keeping `raw.mp4` (`rawVideoPath`) intact.
4. **Publish Ports (`generateCommerceCaption`)**:
   - Branches cleanly on `proj.mode === 'story'` to produce storytelling/drama captions & hashtags instead of affiliate/cart copy.

### 3.2 Frontend (`public/flow-factory.html`, `flow-factory.css`, `flow-factory-app.js`)
- Top mode switcher inside Flow Studio: **🛒 รีวิวสินค้า (Product Ad)** vs **🎭 ละคร / การ์ตูนเล่าเรื่อง (Story Mode)**.
- Dynamic Composer fields:
  - In `ad` mode: Character + Product + Scene + Hook.
  - In `story` mode: 1-click Story Presets (incl. *น้องลีโอลดน้ำหนัก 30 วัน*), Story Genre, Main Character + optional Co-Star Character, Face Lock Scope (`face_only` vs `face_body`), Story Premise/Plot, and 30s default duration (`10+10+10s`).
- Project Queue Cards:
  - Mode badge (`รีวิวสินค้า` / `ละครเล่าเรื่อง`), editable `basePrompt`, editable `extendPrompts`, and **Thai Narration & Subtitles** editor (`thaiScript`, voice selector, BGM selector, burn subtitles checkbox) with **"4) พากย์เสียงไทย + ฝังซับ (Worker)"** button, showing both Raw MP4 and Final Dubbed MP4 players & download links.

---

## 4. Non-Goals & Constraints
- **Zero paid Flow credits spent during tests/verification:** Only unit/API/UI checks; no live `google-flow video` / `extend` runs without user action.
- **Homelab self-protection:** Heavy FFmpeg rendering/mixing must offload via `agent-ctl run` (local fallback only on exit code `3`).
- **Backward compatibility:** Existing product-ad projects without `mode` continue working as `mode: 'ad'`.
