# Design Spec: Google Flow Video Factory (`/flow-factory`)

**Date:** 2026-12-09  
**Owner:** Homelab (`lab-dashboard` / `homelab-server`)  
**Status:** Proposed — awaiting user approval

---

## 1. Intent & Why

Create a **dedicated, standalone Google Flow Video Factory** (`/flow-factory`) completely isolated from the existing Remotion Video Factory (`/video-studio`).  
Unlike Remotion motion-graphics clips, Google Flow ads ("คลิปปัดตะกร้า" for TikTok Shop / Shopee Video / Reels) require:
1. **Strict Character Consistency (Character Lock):** Selecting a reusable presenter/actor with multi-angle reference sheets so the face, hairstyle, body proportions, and outfit stay consistent across scenes and across multiple clips.
2. **Product Reference Lock:** Attaching clean white-background product photos alongside the character sheet via Google Flow Ingredients (`--ref`).
3. **Credit-Safe Production Workflow:** Monthly Google Flow video credits are limited (AI Pro = 1,000 cr/month). Every paid generation/extend must go through **Credits Check → Dry-Run Preflight → Explicit Confirmation with `--max-credits`**.
4. **Commerce Publishing Ports (Hybrid):** Ready-to-publish outputs for **TikTok Shop**, **Shopee Video**, **Facebook Reels**, **YouTube Shorts**, and **Telegram**, with Export Kit (captions, hashtags, affiliate/product link, copy buttons), Browser Vision Semi-Auto upload, and extensible Webhook/API ports.

---

## 2. Approaches Considered

| Approach | Description | Trade-offs |
|---|---|---|
| **A. Standalone App (`/flow-factory`) — Recommended** | Separate UI (`public/flow-factory.html`, `flow-factory.css`, `flow-factory-app.js`), separate backend (`flow-factory-manager.js`), registered in `apps.d/flow-factory.json`, with a quick-switch link from `/video-studio`. Reuses `social-publish-manager.js` (extended with Shopee Video + TikTok Shop product-link fields). | Clean separation of concerns; zero risk of breaking Remotion/News queues; dedicated credit guard & character/product vaults; easy to scale. |
| **B. New Tab inside `/video-studio`** | Add a "Flow" tab inside existing `video-studio.html` & `video-factory-manager.js`. | Bloats an already large file (`video-factory-app.js` is 128 KB); mixes Remotion job schemas with Flow credit-gated jobs. |
| **C. Separate Microservice / Port** | Run a new Node server on another PM2 port. | Unnecessary operational overhead, auth duplication, and extra RAM on `homelab`. |

**Chosen Approach:** **Approach A (Standalone App `/flow-factory` inside `lab-dashboard`)**.

---

## 3. System Architecture

### 3.1 Backend (`lab-dashboard/flow-factory-manager.js`)
Pure Node.js built-ins (no new npm dependencies), strict ID validation, argument-array `execFile`/`spawn` (no shell interpolation), sequential job lock (`maxConcurrent = 1`).

Data storage under `/home/dev/.gemini/outputs/flow-factory/`:
- `characters.json` + `characters/<char-id>/` — Character Vault metadata + generated turnaround sheets & close-ups
- `products.json` + `products/<prod-id>/` — Product Vault metadata + raw & Nano-Banana-cleaned white-bg refs
- `projects.json` + `projects/<proj-id>/` — Flow video production jobs (draft → dry-run → generating → extending → post-producing → qc → ready)
- `publish_ports.json` — Channel configs (TikTok Shop, Shopee Video, Facebook Reels, YouTube Shorts, Telegram, Custom Webhook/API)

### 3.2 Character Lock System (10 Built-in Urban Characters)
Each character has:
- **Identity DNA (`identityPrompt`)**: Fixed structured English description (age, ethnicity, facial features, hairstyle, clothing, proportions, lighting) injected automatically into every Flow prompt.
- **2 Master Reference Plates** generated with **Nano Banana 3 (0 credits — FREE)**:
  1. **Face & Head Turnaround Sheet (`face_sheet.png`)** — 3-view studio sheet on neutral light gray/white background: **Front face (หน้าตรง) · Side profile 90° (หน้าข้าง) · Back of head (ด้านหลังศีรษะ)** + subtle 3/4 expression, same lighting and hair.
  2. **Full-Body Turnaround Sheet (`body_sheet.png`)** — 3-view studio sheet: **Full-body Front (ลำตัวหน้าตรง) · Full-body Side (ลำตัวด้านข้าง) · Full-body Back (ลำตัวด้านหลัง)** in their signature modern urban outfit.
  *(Packing into 2 master plates fits Google Flow's `--ref` limit cleanly alongside 1 Product Photo = 3 refs total, while giving Flow complete 360° head + body geometry!)*
- Users can also **add custom characters**, regenerate/refine sheets (0 cr), or upload their own character photos.

#### Built-in 10 Modern Urban Characters (Diverse, Polished, Commercial-Ready)
1. **`char-kid-girl-mimi` — น้องมีมี่ (Mimi)** · เด็กหญิง 3D Stylized Urban Kid (~7–8 ปี, สไตล์ Pixar/3D พรีเมียมสดใส ชุดเอี๊ยมยีนส์/เสื้อยืดคลีน — ใช้สไตล์ 3D เพื่อให้เจนวิดีโอใน Flow ผ่านปลอดภัยไม่ติด child-safety filter)
2. **`char-kid-boy-leo` — น้องลีโอ (Leo)** · เด็กชาย 3D Stylized Urban Kid (~8–9 ปี, สไตล์ 3D พรีเมียมทันสมัย เสื้อฮู้ดดี้/สนีกเกอร์ สดใสขี้เล่น ปลอดภัยสำหรับ Flow video)
3. **`char-thai-woman-pleng` — พี่เพลง (Pleng)** · ผู้ใหญ่หญิงไทย (27 ปี) ลุคคนเมืองกรุงเทพฯ สมาร์ทคลีน ผมประบ่าธรรมชาติ เสื้อเชิ้ตผ้าลินินสีครีม/กางเกงเอวสูง สไตล์พรีเซนเตอร์ไลฟ์สไตล์-บิวตี้-ของใช้ในบ้าน
4. **`char-thai-man-tann` — พี่แทน (Tann)** · ผู้ใหญ่ชายไทย (30 ปี) ลุคคนเมืองสมาร์ทแคชชวล ผมทรงคอมม่า/อันเดอร์คัตเรียบร้อย เสื้อโปโล/โอเวอร์เชิ้ตโทนเอิร์ธโทน เหมาะรีวิวแกดเจ็ต/ของใช้/สุขภาพ
5. **`char-cn-woman-lin` — คุณหลิน (Lin)** · ผู้ใหญ่หญิงจีน/เอเชียตะวันออก (26 ปี) ลุคชิคมินิมอลสไตล์เซี่ยงไฮ้/โซล ผมยาวดำสลวย เสื้อเบลเซอร์ครอป/นิตติ้งสีงาช้าง เหมาะสกินแคร์ แฟชั่น ของแต่งบ้านพรีเมียม
6. **`char-intl-man-alex` — คุณอเล็กซ์ (Alex)** · ผู้ใหญ่ชายต่างชาติ/ยุโรป (32 ปี) ลุคโมเดิร์นเฟรนด์ลี่ ผมน้ำตาลสั้นเรียบร้อย เสื้อยืดพรีเมียมทับแจ็กเก็ตเดนิม/เชิ้ตสว่าง เหมาะสินค้าอินเตอร์ ฟิตเนส เทคโนโลยี
7. **`char-senior-woman-meilin` — คุณแม่เหมยหลิน (Mei-Lin)** · ผู้สูงอายุหญิงไทย-จีน (62 ปี) ลุคคนเมืองภูมิฐาน อบอุ่น สง่างาม ผมสั้นซอยสวยแต่งหน้าอ่อนๆ เสื้อผ้าไหม/คาร์ดิแกนโทนพาสเทล เหมาะสินค้าสุขภาพ อาหารเสริม ของใช้ในบ้าน
8. **`char-senior-man-richard` — คุณลุงริชาร์ด (Richard)** · ผู้สูงอายุชายต่างชาติ/ลูกครึ่ง (65 ปี) ลุคสุภาพบุรุษคนเมืองสุขุมน่าเชื่อถือ ผมสีดอกเลาเรียบร้อย แว่นกรอบบาง เสื้อเชิ้ตพับแขน/สเวตเตอร์คลีน เหมาะสินค้าพรีเมียม สุขภาพ การเงิน
9. **`char-mascot-mochi` — น้องโมจิ (Mochi)** · ตัวการ์ตูน 3D มาสคอตสไตล์ Pop Mart / Designer Toy (คาแรกเตอร์กลมป้อมน่ารักสีพาสเทล ใส่หูฟังจิ๋ว/ผ้ากันเปื้อน) ใช้ขายของได้ทุกหมวด ดึงดูดสายตาบน TikTok
10. **`char-pet-latte` — น้องลาเต้ (Latte)** · สัตว์เลี้ยงพรีเมียม แมวสก็อตติชโฟลด์สีครีม-ขาวขนฟูสะอาดตา ผูกผ้าพันคอผ้าฝ้ายสีเบจสไตล์มินิมอล เหมาะสินค้าสัตว์เลี้ยง ของแต่งบ้าน และคลิปไวรัลปัดตะกร้า

### 3.3 Product Vault & Flow Production Pipeline
1. **Product Vault:** Upload product photo (or fetch URL) → one-click **Clean Studio Ref** via Nano Banana 3 (0 cr, removes text/badges, pure white background) + save product name, key selling points, price, and affiliate/cart URL (TikTok Shop / Shopee).
2. **Flow Video Composer:**
   - Pick **Character** (optional, from 10+ locked characters) + **Product** (from Product Vault).
   - Pick **Duration & Structure**:
     - `15s` single shot (60 cr)
     - `20s` = `10s + 10s` Extend (60 cr — same price as 15s!)
     - `25s` = `10s + 10s + 5s` Extend (75 cr)
     - `30s` = `10s + 10s + 10s` Extend (90 cr)
   - **Auto Prompt Builder:** Combines Character Identity DNA + Product visual traits + Shot-by-shot Hook/Demo/Result/Hero script (English, no garbled AI text).
   - **Credit Guard (Mandatory):**
     - Live `google-flow credits` balance indicator in header.
     - Button 1: **Dry-Run Preflight (ฟรี 0 เครดิต)** — runs `google-flow video --dry-run`, shows exact live cost + preflight screenshot.
     - Button 2: **Confirm & Generate** — unlocked only after dry-run passes, enforces `--max-credits <liveCost>`.
     - Step-by-step **Extend (+5s / +10s)** with the same dry-run → confirm guard.
   - **Post-Production (Optional, Offloaded to Worker via `agent-ctl`):**
     - Add Thai Voiceover (`gemini:Zephyr` / `Charon` / Edge-TTS) + synced Thai ASS subtitles + CTA Banner (`กดปัดตะกร้าด้านล่างเลย!`).
     - Keeps both **Raw Flow MP4** and **Final Ad MP4**.

### 3.4 Hybrid Commerce Publish Ports
Extends `social-publish-manager.js` and exposes a dedicated **Publish & Export Ports** panel in `/flow-factory`:
- **TikTok Shop (`tiktok`):** Export Kit (MP4 + Thai viral caption + hashtags + Product Cart Link/SKU + 1-click Copy) + Browser Vision Semi-Auto (`https://www.tiktok.com/creator-center/upload` via `lab-browser` shared-auth) + Webhook/API slot.
- **Shopee Video (`shopee` — NEW adapter):** Export Kit (MP4 + Shopee caption/promo + Product URL + 1-click Copy) + Browser Vision Semi-Auto (`https://creator.shopee.co.th/` / Seller Centre Video via `lab-browser` shared-auth) + Webhook/API slot.
- **Facebook Reels / YouTube Shorts / Telegram:** Wired to existing `social-publish-manager.js` adapters.
- **Custom Webhook / API Port:** Configure external endpoint URL + secret header (e.g., n8n, Postiz, custom Shopee/TikTok Open API bridge) to push `{ videoUrl, rawUrl, caption, hashtags, productUrl, characterId, platform }` JSON payload automatically.

### 3.5 Frontend UI (`public/flow-factory.html`, `flow-factory.css`, `flow-factory-app.js`)
Distinct modern studio aesthetic (clean dark obsidian-glass with warm amber/coral commercial accents, clearly differentiated from `/video-studio`'s cyan/indigo Remotion theme):
- **Top Bar:** Brand badge (`Flow Ad Factory`), live Google Flow Credits pill (balance + reset date + refresh button), Quick Link back to `/video-studio`.
- **4 Focused Workspaces (Tabs):**
  1. **🎭 Character Vault (คลังตัวละครล็อกหน้า)** — Grid of 10+ characters with filter (ทั้งหมด / เด็ก / ผู้ใหญ่ / ผู้สูงอายุ / การ์ตูน & สัตว์), click to inspect full 6-angle turnaround sheets (Face Sheet + Body Sheet), copy Identity DNA, regenerate sheet (0 cr), or create new character.
  2. **📦 Product Vault (คลังสินค้า)** — Upload/manage products, 1-click Nano Banana clean ref (0 cr), store TikTok/Shopee cart links & selling points.
  3. **🎬 Flow Studio & Queue (สร้างคลิป & ต่อ Extend)** — Pick Character + Product → Duration preset (15/20/25/30s) → Auto-build prompt → Dry-Run Preflight (preview screenshot & cost) → Confirm Generate / Extend → Optional Thai Voiceover + CTA → Video Player & QA Filmstrip.
  4. **🚀 Publish Ports (พอร์ตส่งออก TikTok / Shopee / API)** — Channel status cards, AI Caption & Hashtag generator, Export Kit, Browser Vision Semi-Auto launcher, Telegram direct send, and Webhook/API configuration.

---

## 4. Non-Goals & Constraints
- **Zero wasted video credits during build:** Building the app and generating all 10 character turnaround sheets uses **0 video credits** (Nano Banana 3 image model is free). No paid video generation will be triggered automatically.
- **Self-protection:** Any FFmpeg/media post-processing is offloaded to worker nodes via `/home/dev/.local/bin/agent-ctl`.
- **No breaking changes to `/video-studio`:** Existing Remotion Video Factory, Daily News Broadcast, and social queues remain untouched (only adding the `shopee` platform adapter safely to `social-publish-manager.js` and an optional navigation button).

---

## 5. Implementation Order (After Approval)
1. **Phase 1 — Backend & APIs:** `flow-factory-manager.js`, `shopee` adapter in `social-publish-manager.js`, mount `/flow-factory` + `/api/flow-factory/*` in `server.js`, register `apps.d/flow-factory.json`.
2. **Phase 2 — Frontend UI:** `public/flow-factory.html`, `public/flow-factory.css`, `public/flow-factory-app.js` + navigation link from `/video-studio`.
3. **Phase 3 — Generate 10 Built-in Character Turnaround Sheets (0 credits):** Use Nano Banana 3 via `google-flow generate` to produce high-quality Face Turnaround + Full-Body Turnaround plates for all 10 urban characters, QA-inspect them, and wire them into `characters.json`.
4. **Phase 4 — Verification, Sync & Push:** Unit/API smoke tests, live UI check via Browser Vision, safe restart dashboard, sync to `homelab-server`, secret scan, commit, push, and Telegram notify.
