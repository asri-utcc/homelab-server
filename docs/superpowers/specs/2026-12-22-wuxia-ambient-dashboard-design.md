# Design Spec: Wuxia City Ambient Always-On Dashboard (`wuxia.html`)

**Date:** 2026-12-22  
**Target File:** `/home/dev/projects/lab-dashboard/public/wuxia.html` (synced to `/home/dev/projects/homelab-server`)  
**Status:** Draft — awaiting owner approval

---

## 1. Intent & Usage Context

The owner keeps **ยุทธภพโฮมแล็บ (`wuxia.html`)** open continuously on a PC monitor:
- **90% of the time (Ambient / Glance):** glanced at from across the desk to read system pulse, active AI/video jobs, AI quota levels, electricity usage, service health, weather, and next prayer time in 1–2 seconds—without clicking or hunting.
- **10% of the time (Focused Inspection):** the owner sits down to focus closely on a specific alert, active chat/video job, AI quota reset schedule, or 3D scene detail, expecting **1-click shallow scroll drawers** (never deep nested menus) and smooth camera exploration.

## 2. Goals, Non-Goals & Anti-Goals

### Goals
1. **Glanceable completeness:** Surface all 8 key Homelab Dashboard data groups directly on `wuxia.html`:
   - 📥 **ศูนย์งาน (Work Center):** active AI chats, unread AI chats, active video renders, unseen finished clips, active Agent Hub jobs, service issues.
   - 🧠 **โควตา AI (AI Quota):** Gemini (5h + weekly), Claude/GPT, DeepSeek/Gemini Web across active accounts (`g1`, `g2`, ...).
   - ⚙️ **ทรัพยากรเครื่อง & ลูกข่าย:** CPU, RAM, Disk, Network + Agent Hub online/working nodes.
   - 🐳 **บริการ PM2 / Docker & 🩺 System Doctor / Uptime Kuma:** calm healthy seal (`● 15/15`) vs unmistakable cinnabar alert seal (`🔴 N มีเหตุ`).
   - 💡 **ค่าไฟบ้าน (PZEM-01):** live Watts, today THB, monthly THB.
   - 🕌 **เวลาละหมาด (นราธิวาส):** next prayer name + exact time + live countdown, plus all 5 prayers plotted on the 12-shichen timeline.
   - 🌤️ **สภาพอากาศจริง (รือเสาะ/นราธิวาส):** temperature, weather condition, rain synced with the 3D sky/atmosphere.
   - 🏭 **โรงงานวิดีโอ (Video Factory):** active lines/renders and completion progress.
2. **Quiet-by-Default Wuxia Aesthetic ("สงบเมื่อปกติ · สว่างเมื่อมีเรื่อง"):** Keep ≥ 80% of the viewport open for the 3D Song-dynasty city. Use rice-paper, ink-brush typography, celadon jade, warm amber, and cinnabar wax seals—never loud neon dashboard cards.
3. **3D Diegetic Reinforcement:** Mirror key statuses physically inside the 3D city (GPU/lightweight updates only) so even looking purely at the architecture tells the story.
4. **24/7 Low-CPU Friendly:** Keep all new polling lightweight, pause background fetches when `document.hidden`, preserve existing idle FPS throttling (12 fps after idle), and use zero extra draw-call bloat.

### Non-Goals
- Replacing the full administrative tables/editors of `/index.html`, `/quota`, `/video-studio`, or `/energy`. Shallow popovers link directly to those pages for deep actions.
- Adding heavy 3D post-processing shaders or extra animated NPC meshes.

### Anti-Goals (Failure Conditions)
- Cluttering the center 3D view with opaque panels or overlapping floating labels.
- Requiring multiple clicks to discover whether an AI chat finished, a render is running, or Claude/Gemini quota is nearly empty.
- Glaring bright HUD chrome during always-on ambient display at night.

---

## 3. Approaches Considered

1. **Approach 1 — Diegetic-First Only (Ultra-Minimal HUD):** Push almost everything into 3D monuments and keep only 3 tiny corner seals. *Rejected as standalone* because reading exact numbers (quota %, unread chat titles, prayer countdown) requires hovering/clicking—violating the "glance without clicking" requirement.
2. **Approach 2 — Calm Glanceable Ink-HUD + 3D Diegetic Sync (Selected Base):** Replace the 7 bulky top KPI boxes with a sleek translucent rice-paper pulse ribbon, a quiet-by-default Work Center seal strip, and 1-click shallow ink-scroll drawers, synced with 3D monuments.
3. **Approach 3 — Dual-Mode Zen ↔ Full Command Overlay:** Pure 3D at rest, full overlay on toggle. *Partially blended* into Approach 2 via **Ambient Dimming (45s idle fade to ~65%)** and **`Z` (ฌานสงบ / Zen Focus)** toggle so always-on display stays serene while remaining readable at a glance.

**Selected Architecture:** **Hybrid (Approach 2 + Ambient Dimming & Zen Focus from Approach 3).**

---

## 4. HUD Architecture & Screen Layout

```text
┌──────────────────────────────────────────────────────────────────────────────┐
│ [江湖 10:30 · ยามซื่อ]    [ปราณระบบ · ไฟฟ้า · โควตา AI · สำนัก/ลูกข่าย]   [กล้อง] │
│  🕌 ซุฮ์รี 12:24 (อีก 42 น.)                                                  │
│  🌤️ นราธิวาส 31°C มีเมฆบาง                                                    │
├──────────────────────                                      ──────────────────┤
│ ┌─ เทียบศูนย์งาน ────┐                                                        │
│ │ 🤖 AI คิดอยู่ 2    │            ( เมืองยุทธภพ 3D โล่ง >80% )                 │
│ │ ✉️ ไม่อ่าน 1       │                                                        │
│ │ 🎬 เรนเดอร์ 65%    │        *คลิกที่แถบใดก็ได้ → คลี่ม้วนรายละเอียด 1 ชั้น*   │
│ │ 🆕 คลิปใหม่ 1      │        *ว่างหมด → ยุบเหลือตราเดียว "☯ ยุทธภพสงบ"*      │
│ └────────────────────┘                                                        │
├──────────────────────────────────────────────────────────────────────────────┤
│ [十二时辰 · 12 ยาม + ☪ 5 เวลาละหมาด + กราฟไฟวันนี้ (พับเก็บได้ด้วย B)]         │
└──────────────────────────────────────────────────────────────────────────────┘
```

### 4.1 Top-Left: ม้วนเวลา-ฟ้าดิน (Celestial Scroll — upgrades `#title`)
- Row 1: `江湖` seal + **ยุทธภพโฮมแล็บ** + live clock (`10:30`) · Chinese shichen (`ยามซื่อ 巳`).
- Row 2 (clickable → opens **ม้วนละหมาดและอากาศ** `P`):
  - **Next Prayer:** `🕌 ซุฮ์รี 12:24 (อีก 42 น.)` — switches to warm golden tint during the 10-minute prayer arrival window.
  - **Real Weather:** `🌤️ 31°C · เมฆบาง` from `/api/weather` (Rueso/Narathiwat; graceful fallback to city atmosphere text if offline).
- Row 3 (subtle muted line): live crowd summary (`ชาวบ้าน 64 · จอมยุทธ 14`), hidden automatically on narrow viewports `< 1100px`.

### 4.2 Top-Center: ม้วนชีพจรยุทธภพ (Calm Pulse Ribbon — replaces 7 `#kpis` boxes)
A single compact, semi-translucent rice-paper ribbon divided by subtle ink hairlines into **4 clickable glance-groups** (total height ~54px vs previous scattered boxes):
1. **ปราณระบบ (System):** Compact horizontal ink micro-bars for `CPU %`, `RAM %`, `Disk %` (celadon jade `<70%`, warm amber `70–85%`, cinnabar `>85%`). Click focuses `หอเทียนจี` or toggles System drawer.
2. **雷火 ไฟฟ้า (PZEM-01):** Live `640W` + muted subline `วันนี้ ฿42 · เดือนนี้ ฿1,280`. Click flies to `โรงหลอมกังหันน้ำ`.
3. **灵石 โควตา AI (AI Quota Jade Bars):** Compact pill showing live micro-bars & % for the main active pools:
   - `Gem` (Gemini 5h lowest/active pool %), `Cld` (Claude/GPT %), `DS` (DeepSeek/Web balance or %).
   - Color-coded quietly: jade (`≥40%`), amber (`15–39%`), cinnabar (`<15%` or cooldown).
   - **1-click (`O`)** opens the shallow **ม้วนโควตา AI** popover: all Google accounts (`G#1`, `G#2`, ...) with 5h + weekly bars, reset countdowns, DeepSeek credit, and a direct button to `/quota`.
4. **สำนัก & ลูกข่าย (Services & Nodes):**
   - When all healthy: quiet jade seal `● 15/15 ปกติ` + `弟子 2/2` (gold pulse if any worker is actively running a job).
   - When any PM2/Docker/Kuma issue exists: transforms into an unmistakable cinnabar wax seal `🔴 1 มีเหตุ`.
   - **1-click (`S`)** opens the shallow **ม้วนสำนักและบริการ** popover: problems first, PM2 & Docker summary with 1-click container restart, Agent Hub worker nodes (CPU/GPU/current job), and links to `/agent-hub` & `/index.html`.

### 4.3 Left-Upper (under Celestial Scroll): กระดานเทียบศูนย์งาน (Quiet-by-Default Work Center)
- **When idle (all counts = 0):** Collapses into a single whisper-quiet jade tag: `☯ ยุทธภพสงบ` (click still opens recent history).
- **When active:** Expands vertically into sleek translucent ink seals (only for non-zero categories):
  - `🤖 AI กำลังคิด · N` (soft gold pulse)
  - `✉️ แชทยังไม่อ่าน · N` (cinnabar wax dot)
  - `🎬 เรนเดอร์คลิป · N (XX%)` (tiny inline progress bar from Video Studio / Video Factory)
  - `🆕 คลิปใหม่รอชม · N` (jade dot)
  - `🏇 งานลูกข่าย · N` (gold dot with worker name)
  - `🔴 บริการมีเหตุ · N` (cinnabar alert seal)
- **1-click (`I`):** Unrolls the shallow **ม้วนเทียบศูนย์งาน** right beside/under the strip:
  - Lists running & unread AI sessions (click opens `/gemini?session=...` directly in new tab).
  - Lists active video renders / Video Factory jobs + unseen finished clips (click opens `/video-studio`).
  - Lists active Agent Hub jobs & service alerts.
  - Only **one** shallow popover (`I`, `O`, `P`, `S`) can be open at a time (opening another closes the previous; `Esc` or clicking the 3D canvas closes it).
- **ทำเนียบสำนัก (`#dir`) ปิดเป็นค่าเริ่มต้น:** Since the Calm Pulse Ribbon (`S`) and Work Center (`I`) already surface status at a glance, `#dir` starts closed so the left side of the 3D city is completely open; pressing `D` / clicking `📜` still opens it anytime and automatically closes any conflicting left popover.

### 4.4 Bottom: ไทม์ไลน์ 12 ยาม (`#timeline`) — Enhanced with Prayer Markers
- Keep the collapsible design (`B` / `▾ พับเก็บ`) intact.
- Plot **5 subtle golden crescent markers (`☪`)** along `#track` at the exact minute-of-day of **Fajr (ซุบฮี), Dhuhr (ซุฮ์รี), Asr (อัศริ), Maghrib (มัฆริบ), Isha (อิชาอ์)** with hover tooltip showing prayer name & time.
- Collapsed mini-bar (`#tl-mini`) also shows next prayer badge neatly beside the shichen so even when collapsed, prayer time stays glanceable.

### 4.5 Always-On Ambient Ergonomics
- **Ambient Dimming (พักสายตาอัตโนมัติ):** After **45 seconds** without mouse/keyboard activity, passive HUD panels gently transition (`transition: opacity 1.2s ease`) to `opacity: 0.62` (soft, glare-free, still readable from across the desk). Moving the cursor or pressing a key restores `1.0` smoothly.
  - *Exception:* Cinnabar service alerts (`servicesDown > 0`) and unread/running work seals stay at `opacity: 0.96` so critical states never fade out.
- **Zen Focus Mode (`Z`):** Toggles pure 3D city immersion (hides ribbon/toolbars/timeline except critical red alerts if any; distinct from Kiosk `F` which starts auto-tour).
- **Keyboard Shortcuts (no collisions with existing keys):**
  - `I` — Toggle ม้วนเทียบศูนย์งาน (Work Center)
  - `O` — Toggle ม้วนโควตา AI (AI Quota)
  - `P` — Toggle ม้วนเวลาละหมาด & สภาพอากาศ (Prayer & Weather)
  - `S` — Toggle ม้วนสำนัก & บริการ (Services & Agents)
  - `Z` — Toggle โหมดฌานสงบ (Zen Focus)
  - `Esc` — Close active popover, building card, help, or exit Kiosk/Zen.

---

## 5. 3D Diegetic World Sync (Zero Heavy CPU Cost)

All 3D additions reuse simple low-poly primitives / emissive materials updated only when polled data changes (or cheap trig in existing animation loop):

1. **เสาปราณโควตา AI ที่หอดูดาว `观星台` (Observatory Spirit Pillars):**
   - Place **3 luminous hexagonal jade-crystal pillars (`灵石柱`)** symmetrically around the existing circular terrace of `observ` (`y = 2.62`, radius `3.8`), representing **Gemini**, **Claude/GPT**, and **DeepSeek**.
   - Each pillar's **vertical scale (`0.25 → 1.0`)**, **gentle levitation bob**, and **emissive color** dynamically mirror its live quota %:
     - `≥ 40%`: calm celadon jade (`#38c99a`)
     - `15–39%`: warm amber gold (`#f0a838`)
     - `< 15%` / error: dim cinnabar pulse (`#d9463e`)
   - Subtle orbital rune ring around the terrace spins gently proportional to remaining overall AI capacity.
2. **หอเทียนจี `天机阁` (AI Work Center Beacon):**
   - Existing sky-lanterns when `aiRunning > 0`.
   - Add a **warm golden-cinnabar message halo / orbiting talisman lanterns** around the pagoda eaves whenever `aiUnread > 0` so unread replies are visible in the 3D skyline without even reading text.
3. **โรงงิ้ว `戏台` (Video Factory Live Stage):**
   - When `rendersActive > 0` or Video Factory has an active line, illuminate warm stage spotlights, beat drums, and raise a **crimson-gold stage pennant (`戏旗`)** to height proportional to render progress (`0–100%`).
   - When `videosUnseen > 0`, hang a bright golden festive lantern at the theater entrance.
4. **สภาพอากาศจริงนราธิวาส (Real Weather Atmosphere Sync):**
   - Map Open-Meteo `weather_code` + `rain` from `/api/weather` directly into the valley's rain intensity and mist/cloud mood (keeping a graceful blend so severe RAM spikes only add mild mountain mist rather than overriding clear real skies unless desired).
5. **ยามสงบละหมาด (Serene Prayer-Time Atmosphere):**
   - Within `[-2 min, +10 min]` of any of the 5 daily Narathiwat prayer times, add a subtle, warm golden-amber lantern harmony across the valley and a gentle whisper toast once per prayer window (`🕌 เข้าสู่เวลาละหมาด<ชื่อ>แล้วขอรับ`) without interrupting camera control.

---

## 6. Data Integration, Polling & Resilience

| Data Source | Endpoint / Method | Interval | Fallback on Failure / Offline |
| :--- | :--- | :--- | :--- |
| Overview (Work Center, Host, PM2, Docker, Kuma, Agents, Videos) | `GET /api/overview` (existing) | 15s | Keep last valid snapshot + muted stale dot |
| Live Energy & Curve | `GET /api/energy/live`, `/api/energy/history` (existing) | 8s / 5m | Display `—` gracefully |
| AI Quota (All Accounts + DeepSeek + Gemini Web) | `GET /api/gemini/quota` + `GET /api/ai-router/accounts` + per-account `GET /api/gemini/quota?account=<id>` | 60s | Show `—` on bars; Observatory pillars default to calm neutral jade |
| Weather (Rueso / Narathiwat) | `GET /api/weather` | 15m | Keep existing local time-of-day atmosphere text |
| Video Factory State | `GET /api/video-studio/factory/state?compact=1` | 25s | Fall back to `/api/overview` `videos` counts only |
| Prayer Times (Narathiwat `6.4255, 101.8253`, MWL/Shafi or saved dashboard city/method from `localStorage`) | Offline astronomical engine (ported cleanly from `overview-v2.js`) + cached Aladhan daily sync | Local 1m tick (0 network cost!) | 100% offline-capable via astronomical formula |

- **Visibility Guard:** All network polling timers pause automatically while `document.hidden === true` and perform a staggered refresh when the tab becomes visible again.
- **No backend changes required:** Every endpoint already exists in `server.js`! Only `public/wuxia.html` is updated, so **no `lab-dashboard` PM2 restart is needed** (preserving live AI sessions).

---

## 7. Implementation & Verification Plan (Post-Approval)

1. Refactor `public/wuxia.html` HUD HTML/CSS (Celestial Scroll, Calm Pulse Ribbon, Quiet Work-Center Seals, 4 shallow ink-scroll popovers, Ambient Dimming, Zen mode, Prayer timeline markers).
2. Add clean JS modules inside `wuxia.html` for AI Quota aggregation, Video Factory polling, Narathiwat Weather sync, and offline Prayer Times engine (respecting saved city/method from `localStorage` if set on main dashboard).
3. Add 3D Diegetic elements: Observatory Spirit Pillars, Tianji unread talisman lanterns, Theater progress pennant, real weather rain sync, and prayer-window warm glow.
4. Verify in headless Chromium via `/home/dev/.local/bin/lab-browser`:
   - Zero console/JS errors.
   - Screenshot verification across 1600×900 (day + night + open shallow popovers + collapsed timeline + Zen mode) and check no overlapping UI panels.
   - Verify idle dimming, 1-click popover toggle, and building-card zoom still work smoothly.
5. Sync `public/wuxia.html` → `/home/dev/projects/homelab-server`, secret scan, commit, push, and notify Telegram per Homelab protocol.
