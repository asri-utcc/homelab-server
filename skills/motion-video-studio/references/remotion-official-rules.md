# Official Remotion Agent Skills → ที่เรานำมาใช้ (อัปเดต 2026-12-03)

> สรุปคัดกรองจาก repo ทางการ `remotion-dev/skills` (v4.0.548, `skills/remotion-best-practices/*`) ที่ Heyjune Motion แนะนำในคลิป
> **ไม่ได้ติดตั้งสกิลตัวเต็ม** (`npx skills add` จะลงไฟล์/แพ็กเกจเพิ่ม) แต่คัดเฉพาะกฎที่ใช้ได้กับ studio ของเรา แล้วปรับให้เข้ากับข้อจำกัดเดิม
> Studio ล็อกเวอร์ชัน **Remotion 4.0.545** (`node_modules/remotion`) และ **ห้าม `npm install` แพ็กเกจเพิ่ม** (ดู `SKILL.md` หมวด Safety)

## 1) กฎที่รับมาใช้ทันที (✅ ไม่ขัดกับระบบเก่า)

| กฎทางการ | วิธีใช้ใน studio ของเรา |
| :--- | :--- |
| ขับแอนิเมชันด้วย `useCurrentFrame()` + `interpolate()` เท่านั้น — **ห้าม CSS `transition`/`animation`/Tailwind animation class** (เรนเดอร์ไม่ตรงเฟรม) | ตรงกับกฎเดิม (deterministic, ไม่มี `Math.random`) เพิ่มเป็นข้อตรวจก่อนส่งงาน |
| ใช้ `extrapolateLeft/Right: 'clamp'` ทุกครั้ง | ตรวจทุก `interpolate` ใหม่ |
| ย้าย `useCurrentFrame()` ไปไว้ใน component เล็กที่สุดที่ต้องใช้ (อย่าให้ทั้งซีน re-render ทุกเฟรม) | ใช้กับซีนยาว/หนัก (เช่น ข่าว 14 ซีน) |
| เวลา → เฟรมให้คำนวณจาก `fps` ของ `useVideoConfig()` เสมอ (`0.3 * fps`) | ห้าม hard-code 30 ในโค้ดใหม่ |
| เลือก easing: `Easing.bezier(0.16, 1, 0.3, 1)` (เร็วแล้วผ่อน) / `Easing.spring({damping: 200})` (ไม่เด้ง) | `Easing.spring` มีใน 4.0.545 ✅ — ใช้แทน `spring()` เมื่ออยากคุมด้วย `interpolate` ช่วงเดียว |
| ซูม/สเกลยาวๆ ให้ใช้ **`output: 'perceptual-scale'`** (มองแล้วเร็วสม่ำเสมอ ไม่พุ่งตอนท้าย) | เพิ่ม prop `perceptualScale` ใน `CameraRig` (ค่าเริ่มต้น `false` = ของเดิม) — เปิดใช้กับ push-in ยาวเกิน ~3 วิ |
| ใช้ property แยก `scale` / `translate` / `rotate` แทนสตริง `transform` | ใช้ในคอมโพเนนต์ใหม่ทั้งหมด (`PapercutKit`, `ArabicText` โหมด word) |
| `staticFile()` สำหรับไฟล์ใน `public/`, `<Video>`/`<Audio>` จาก `@remotion/media` (ติดตั้งอยู่แล้ว), `CanvasImage`, `AnimatedImage` | โค้ดใหม่ใช้ตามนี้ |
| **ภาษาอาหรับ/RTL:** ใส่ `dir="rtl"` + `lang` ที่ container, **อนิเมตเป็น "คำ" ไม่ใช่ "ตัวอักษร"** (ตัวอักษรเปลี่ยนรูปตามตัวข้างเคียง ถ้าแยกจะขาดกัน) | เพิ่ม `ArabicText splitMode="word"` (ค่าเริ่มต้นยัง `line` = เหมือนเดิม) ดู `ArabicText.tsx` |
| วัดข้อความก่อนจัดกล่อง (`fitText`/`measureText`) กันซับ/หัวข้อไทยล้น | ทำเองแบบออฟไลน์ที่ `components/fx/fitText.ts` (`fitThaiText`) — ตัดคำไทยด้วย `Intl.Segmenter('th')` ไม่ตัดกลางคำ |
| ตรวจความเงียบแบบ adaptive: `loudnorm` JSON → ใช้ `input_thresh` เป็นค่า `silencedetect=noise=<thresh>dB:d=0.5` | **ใช้เฉพาะคลิปเสียงอัดจริง/ตัดต่อวิดีโอที่ผู้ใช้ส่งมา** (TTS pipeline เดิมใช้ `-55dB` ถนอมลมหายใจ ไม่แตะ) — รันด้วย ffmpeg บนลูกข่ายตามกฎ offload ถ้าไฟล์ใหญ่ |
| ตรวจภาพ "จากเฟรมที่เรนเดอร์จริง" ก่อนส่ง | ตรงกับ Storyboard QA เดิม; เพิ่มคอมโพสิชัน `FxShowcase` เป็นภาพทดสอบ (`motion-studio render FxShowcase -o x.png --still 45`) |

## 2) รับแนวคิดแต่ไม่เอาแพ็กเกจ (⚠️ ปรับให้เข้าระบบเดิม)

| ของทางการ | เหตุผล | ทางเลือกของเรา |
| :--- | :--- | :--- |
| `@remotion/layout-utils` (`fitText`) | ต้อง `npm install` | `fitThaiText` (canvas `measureText` + ตัดคำไทย) |
| `@remotion/rough-notation` (วงกลม/ขีดเส้นใต้ไฮไลต์) | ต้อง `npm install` | `KineticTitle highlight` + ปากกาวาดเส้นด้วย SVG `stroke-dashoffset` (ดู `web-motion-guide.md`) |
| `@remotion/transitions` | ถูกแบนไว้แล้ว (ชนเวอร์ชัน) | `transitionStyle` + `LightLeakFlash` เดิม |
| Remotion Maps (MapLibre/Mapbox/Cesium) | ต้องลงแพ็กเกจ + ดึง tile ออนไลน์ตอนเรนเดอร์ (ลูกข่ายไม่แน่ใจว่ามีเน็ต/คีย์) | คง `look-28` เดิม; ถ้าจำเป็นค่อยเปิดงานแยกเพื่อทดสอบ MapLibre บนลูกข่าย |

## 3) ไม่เอา (❌ ไม่คุ้ม / ขัดระบบ)

- **`Interactive.*` / Studio-editable markup / `remotion studio`** — เป็นฟีเจอร์แก้ในหน้า Studio; pipeline เราเรนเดอร์ headless แล้วตรวจด้วย Storyboard (เปิด Studio บน homelab = กินแรม)
- **Video matting (`@remotion/video-matting`)** — ต้องมี GPU ที่รองรับ; เรามี `remove-bg` ออฟไลน์อยู่แล้ว
- **Motion blur `@remotion/motion-blur`**, **Lottie**, **GIF**, **SaaS/Lambda/Player/Upgrade/License** — ยังไม่มีงานรองรับ / ไม่เกี่ยวกับ homelab
- **คำสั่ง "render เฉพาะเมื่อผู้ใช้สั่งชัดเจน"** — เป็นกฎของ agent ภายนอก; เรามี pipeline เรนเดอร์ผ่าน `motion-studio` อยู่แล้วและต้อง offload เสมอ

## 4) เช็กลิสต์สั้นก่อนเรนเดอร์คอมโพสิชันใหม่
1. ไม่มี CSS transition/animation, ไม่มี `Math.random()`
2. ทุก `interpolate` มี clamp, เวลาแปลงจาก `fps`
3. ข้อความไทยยาว → `fitThaiText`; อาหรับ → `ArabicText` (`splitMode="word"` ถ้าต้องอนิเมตทีละคำ)
4. push-in ยาว → `CameraRig perceptualScale`
5. type-check ไฟล์ที่แก้ (`tsc --noEmit` แบบจำกัดไฟล์ + `nice`) แล้ว offload เรนเดอร์ภาพนิ่งตรวจก่อน
