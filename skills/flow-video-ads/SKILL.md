---
name: flow-video-ads
description: Create 15-30 second continuous vertical product ad videos ("คลิปปัดตะกร้า" for TikTok Shop / Shopee Video / Reels) with Google Flow video models (Omni 1.2 Flash + Omni Extend / Veo 3.1 Lite) via /home/dev/.local/bin/google-flow video & extend, using a product reference image, with strict credit guards (dry-run + --max-credits). Use when the user asks to make an AI video / ad clip / product video / คลิปโฆษณา / คลิปขายของ / คลิปปัดตะกร้า / วิดีโอจาก Google Flow / Veo / Omni.
---

# Flow Video Ads — คลิปปัดตะกร้า 15–20 วินาทีด้วย Google Flow

Video credits are limited per month (AI Pro = 1,000 credits/month, no rollover). **Every paid click must be
deliberate.** The CLI enforces this; never bypass it with ad-hoc browser clicks.

## Facts (verified live 2026-12-09 — re-check with `--dry-run` if anything looks off)

| Model (Flow UI name) | Length | Res | Cost per output (AI Pro) | Notes |
|---|---|---|---|---|
| **Omni 1.2 Flash** (default) | 3–15 s (slider) | 360p / 720p | 720p: 3 cr/s up to 10 s, **6 cr/s for 11–15 s**; 360p = 1/3 | Ingredients (refs), Frames, Extend (+3–10 s), audio |
| Veo 3.1 - Lite | 4 / 6 / 8 s | 720p | 10 cr | Ingredients only at 8 s; no Extend |
| Nano Banana 3 (image) | — | 1k/2k | **0 cr** | Use freely for reference prep / first frames |

Common prices: **15 s 720p x1 = 60 cr** · 15 s 360p = 20 cr · 8 s 720p = 24 cr · 10 s 720p = 30 cr.
Extend (Omni, paid plans): 720p 3 cr per added second → 8 s (24) + extend 7 s (21) = 45 cr for 15 s.
Each extra output (x2/x3/x4) is charged in full. Failed / safety-blocked generations are refunded within ~1 h.
Veo 3.1 Fast/Quality and Omni 1.1 Flash were retired 8 Dec 2026. Flow's **Agent** (chat panel) is free to chat
but the CLI turns it **OFF** and uses the deterministic standard prompt box.

### Getting 15–30 s (continuous, same actor/room/product)
- **15 s:** one Omni 1.2 Flash generation (`--duration 15`, **60 cr**) — simplest, one paid click.
- **25–30 s (recommended for full TikTok/Shopee ads):** start with **10 s** (`--duration 10`, **30 cr** — avoids the 6 cr/s 11–15 s tier!), then chain `google-flow extend --duration 10` (**30 cr** each):
  - **25 s (`10 + 10 + 5`):** `30 + 30 + 15` = **75 credits**
  - **30 s (`10 + 10 + 10`):** `30 + 30 + 30` = **90 credits**
  - Always dry-run each extend step first (`--dry-run`), check `preflightScreenshot`, then run with `--max-credits <liveCost>`.
  - After downloading the 25–30 s raw clip, add Thai voiceover (`motion-studio tts --voice gemini:Zephyr` or Edge-TTS) + synced ASS Thai subtitles + CTA banner (`กดปัดตะกร้าด้านล่างเลย!`) offloaded to a worker via `agent-ctl run --requires ffmpeg`.
- Do **not** stitch unrelated generations — always chain via Flow's native **Extend** (`google-flow extend`) so actor, lighting, room, and product stay 100% consistent.

## Workflow (follow in order — no skipping the dry run)

1. **Product reference** (free)
   - Get the real product photo (Shopee/TikTok/Lazada listing image, or user-supplied). Save under
     `/home/dev/.gemini/outputs/google-flow/refs/<product>/`.
   - Listing images have text/badges → crop to the product, then clean it with Nano Banana (0 credits):
     ```bash
     /home/dev/.local/bin/google-flow generate "Professional e-commerce product photo of EXACTLY this <product> from the reference image: <list shape/colours/parts>. Keep the exact same shape, colors and proportions. Remove ALL text, logos, badges and graphics. Seamless pure white studio background, soft even lighting, whole product visible, photorealistic." \
       --ref <crop.jpg> --project-url <project> -o <refs dir>/ --all
     ```
     The image command aborts (exit 4) if the image cost isn't 0 — never pass `--max-credits` for images unless the
     user approved a paid image model.
   - **Inspect** the result (Read the file). It must match the real product (colour, parts, proportions).

2. **Write the prompt** (English, one paragraph, see template below). Save it to `<refs dir>/video_prompt.txt`.

3. **Check credits** (free): `/home/dev/.local/bin/google-flow credits` → balance, plan, reset date.
   If the clip would push the balance below what the user needs this month, ask first.

4. **Dry run** (free — configures everything, uploads refs, types prompt, reads live cost, screenshots, does NOT generate):
   ```bash
   /home/dev/.local/bin/google-flow video "$(cat <refs>/video_prompt.txt)" --ref <refs>/<clean_ref>.png \
     --duration 15 --resolution 720p --aspect 9:16 --count 1 --project-url <project> --dry-run
   ```
   Verify in the JSON: `settingsChip` = `วิดีโอ · 720p · 15 วินาที crop_9_16 x1`, `refsAttached` = number of refs,
   `liveCost` = expected (60). **Read `preflightScreenshot`** — the reference chip and full prompt must be visible.

5. **Generate once** with a hard cap equal to the dry-run cost:
   ```bash
   /home/dev/.local/bin/google-flow video "$(cat <refs>/video_prompt.txt)" --ref <refs>/<clean_ref>.png \
     --duration 15 --resolution 720p --aspect 9:16 --count 1 --project-url <project> --max-credits 60
   ```
   Run it in the background (takes ~2–6 min). Output: `/home/dev/.gemini/outputs/google-flow/videos/*.mp4` +
   `.json` audit sidecar (settings, live cost, credits before/after) + `-final.png`.
   - **Never re-run automatically** on failure. If it says "Generated but download failed" or timed out, fetch it
     for free: `google-flow video-download --project-url <project> [--index 0]`.
   - Exit 4 = guard tripped (nothing spent) → read `error`, fix, dry-run again.

6. **QA before delivering** — extract frames and look at them (light ffmpeg is fine locally with `nice -n 15 -threads 2`):
   ```bash
   nice -n 15 ffmpeg -v error -threads 2 -i <clip>.mp4 -vf "fps=1,scale=270:-1,tile=8x2" -frames:v 1 <clip>-sheet.jpg
   ```
   Check: product looks like the reference in every shot, no extra limbs/warped hands, no garbled text,
   duration ≈ requested (`probe.durationSec`), audio present (`probe.hasAudio`).

7. **Deliver**: the clip with watch/download links
   `https://homelab.tail285279.ts.net/api/gemini/local-file?path=<mp4>` (`&download=1`), cost spent and credits left.
   If Telegram delivery is wanted: `/home/dev/.local/bin/motion-studio send-telegram` (see motion-video-studio skill).

## Prompt template (ปัดตะกร้า 15 s, 9:16)

```
15-second vertical 9:16 TikTok product advertisement for the <product> shown in the reference image. The product
must look exactly like the reference in every shot: <3–6 concrete visual traits: colours, materials, parts>.
Setting: <bright realistic Thai home/condo/kitchen>, natural daylight, realistic high-end commercial look, smooth
stable camera moves.
Shot 1 (0-3s): HOOK — the problem, close-up (<mess / pain point>), <person> reacts.
Shot 2 (3-7s): the product in action — the most satisfying mechanism close-up (<spin / pour / click>).
Shot 3 (7-11s): the result — before→after in one continuous move (<clean / fixed / delicious>).
Shot 4 (11-15s): hero shot of the product + happy person, slow push-in, space at the bottom for a CTA overlay.
Audio: upbeat cheerful background music with <specific SFX>. No dialogue, no voiceover, no on-screen text,
no captions, no subtitles, no logos.
```

Rules that save credits:
- **Hook in the first 2–3 s** (problem/pain point) — TikTok retention depends on it.
- **No on-screen text from the model** (AI text is garbled; Thai especially). Add Thai captions/price/CTA
  ("กดตะกร้าเลย 🛒") locally afterwards — free and editable.
- **No AI dialogue** by default; Thai voice-over is better added locally (motion-studio `tts`, then `mix`).
- One clear action per shot; avoid fine finger manipulation, reflections with text, crowds, children, real
  celebrities or brand logos.
- 3–6 concrete product traits in the prompt + a clean white-background reference = best product fidelity.
- Default `--count 1`. Use 360p (20 cr) only for concept exploration; 360p→1080p upscale exists in the Flow UI
  (≈0–5 cr) but fidelity is unverified — prefer native 720p for the final.
- Never use `--count >1`, Veo Lite fallbacks, Extend, or re-generation without telling the user the cost first.

## Two accounts (`--account`)
Standalone runs (no `--session`) pick the Google account by lab-browser auth profile: `shared` (default,
asri.utcc) or `pro2` (j.hudajuma, also AI Pro, ~1,000 cr/month, own reset date). Each account needs its own
`--project-url` (a project belongs to one account). A fresh account shows a one-time onboarding dialog and an
upload-rights notice on its first upload; the CLI accepts the upload notice, the onboarding was done 2026-12-12.
Never run two google-flow commands at once (shared lock), even on different accounts.

## Commands reference

```bash
G=/home/dev/.local/bin/google-flow
$G credits                                   # plan, balance, reset date (free)
$G --account pro2 credits                    # 2nd AI Pro account (j.hudajuma); credits are per account
$G video "<prompt>" --ref a.png [--ref b.png] --duration 15 --resolution 720p --aspect 9:16 --count 1 --dry-run
$G video "<prompt>" --first-frame start.png [--last-frame end.png] --duration 8 --dry-run   # Frames mode
$G video "<prompt>" ... --max-credits <n>    # real generation (required flag)
$G extend "<next-act prompt>" --project-url <url> --duration 10 --dry-run    # preview extend (+3..10s, 3 cr/s)
$G extend "<next-act prompt>" --project-url <url> --duration 10 --max-credits 30 -o out.mp4
$G video-download --project-url <url> [--index 0] [--count 1|--all] [-o dir/]   # free re-download
$G inspect --project-url <url>               # DOM dump + screenshot when Flow UI changes
```
Exit codes: `0` ok · `1` error · `2` login/CAPTCHA/handoff (ask the user to sign in via `google-flow login --session <bv>`;
never solve CAPTCHAs) · `4` credit/verification guard tripped (nothing generated).

## Reference run (2026-12-09, spin mop test — what "good" looks like)
- Ref: Lazada listing → crop → Nano Banana clean white shot (0 cr) → `refs/mop/spinmop_clean_ref.png`;
  prompt: `refs/mop/video_prompt.txt` (the 4-shot template above).
- Result: `videos/spinmop-ad-15s.mp4` — 15.0 s, 720×1280 h264 + AAC music/SFX, 3 MB, **60 credits** (1,050 → 990).
  All 4 shots followed the timestamps; product colours/basket/pedal consistent. Weak spots: mop head drawn as a
  round disc (ref is triangular) in close-ups, and the mop stands upright unsupported in the hero shot → add
  "the mop leans against the bucket" style physical cues to hero shots.
- Flow DOM: finished clips are `<flow-video-tile>` with only `img.thumbnail`; the `<video src=".../asb/...">` appears
  on hover (CLI handles it). Generating tiles show "NN%".

## Bot vs skill — why it's built this way

Flow's UI changes often (Dec 2026: Agent panel, new settings popover, model retirements). The CLI therefore:
- verifies the settings chip + live cost **after** configuring and aborts on any mismatch (exit 4) — a UI change can
  make it fail, but not silently spend credits;
- keeps selectors (TH + EN) in `/home/dev/projects/homelab-server/google-flow/lib/flow-video.js` (`VS`, `LABELS`);
- writes an audit sidecar for every paid run; uses a lock so two runs can't overlap.
When it breaks: run `google-flow inspect`, update the selectors, `node --test test/` in the google-flow dir, dry-run.

## Paths
- CLI: `/home/dev/.local/bin/google-flow` → `/home/dev/projects/homelab-server/google-flow/google-flow.js`
- Video module: `google-flow/lib/flow-video.js` · tests: `google-flow/test/flow-video.test.js`
- Outputs: `/home/dev/.gemini/outputs/google-flow/videos/`, refs: `/home/dev/.gemini/outputs/google-flow/refs/`
