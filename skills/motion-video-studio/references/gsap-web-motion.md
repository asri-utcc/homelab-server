# GSAP สำหรับ Interactive Web Diagram (HTML เดี่ยว) — อัปเดต 2026-12-03

> GSAP + ปลั๊กอินทั้งหมด (DrawSVG, MorphSVG, SplitText, ScrollTrigger, Flip, CustomEase) **ฟรีตั้งแต่ เม.ย. 2025** (ใบอนุญาต "no charge" — ไม่ใช่ MIT)
> ใช้ **เฉพาะโหมด Interactive HTML (`web-motion-guide.md`)** — **ห้ามใช้ใน Remotion/MP4** (GSAP ใช้เวลาจริงของเบราว์เซอร์ ไม่ผูกกับ `useCurrentFrame()` → เฟรมไม่ตรง) ใน Remotion ให้ใช้ `interpolate`/`Easing`/`spring` ตามเดิม

## เมื่อไหร่ควรใช้ GSAP (และเมื่อไหร่ไม่ควร)
| งาน | ใช้ |
| :--- | :--- |
| ไดอะแกรม 1–3 ขั้นตอน สั้นๆ | CSS/SVG ล้วนตาม `web-motion-guide.md` (ไฟล์ < 50 KB) |
| ไทม์ไลน์หลายจังหวะ + stagger + ease โค้งซับซ้อน, วาดเส้น SVG, แปลงร่างไอคอน, แยกข้อความทีละคำ | **GSAP** (core ≈ 72 KB + ปลั๊กอิน 4–21 KB ต่อตัว) |
| อนิเมะ MP4 ที่ต้องตรงกับเสียงพากย์ | Remotion (ไม่ใช้ GSAP) |

## ขั้นตอน (ไฟล์เดี่ยว ออฟไลน์ 100%)
1. ไฟล์ GSAP เก็บไว้ที่ `/home/dev/.local/share/motion-studio/assets/vendor/gsap/` (v3.15.1) — ถ้าหายหรือขึ้นเครื่องใหม่ให้รัน `scripts/fetch_gsap.sh` (ใช้ `npm pack` ใน temp **ไม่แตะ `package.json`/`node_modules` ของ studio**) *(ไฟล์เหล่านี้ถูก git-ignore โดยตั้งใจ เพราะใบอนุญาตไม่ใช่ MIT)*
2. เขียน HTML โดยใส่ marker ตรงตำแหน่งที่ต้องการแทน `<script src>`:
   ```html
   <!--VENDOR:gsap,DrawSVGPlugin-->
   <script>
     gsap.registerPlugin(DrawSVGPlugin);
     const tl = gsap.timeline({ defaults: { ease: 'power3.out' } });
     tl.from('#line', { drawSVG: '0%', duration: 1.4, ease: 'power2.inOut' })
       .to('.card', { opacity: 1, y: 0, startAt: { y: 24 }, duration: .6, stagger: .08 }, '-=.6');
     if (location.hash === '#end') tl.progress(1);                       // QA: ข้ามไปเฟรมสุดท้าย
     if (location.hash.startsWith('#t=')) tl.time(parseFloat(location.hash.slice(3)));
   </script>
   ```
3. รวมเป็นไฟล์เดียว: `python3 scripts/inline_vendor.py in.html /home/dev/.gemini/outputs/videos/<slug>.html`
4. ตรวจภาพ: เปิด `…/<slug>.html#end` แล้วแคปด้วย headless (ดูหมายเหตุด้านล่าง) ก่อนส่งลิงก์ให้ผู้ใช้

> หมายเหตุเครื่องมือ: ตอนทดสอบ (2026-12-03) `lab-browser` ล้มด้วย segfault ตอนเปิด Chromium เต็ม (ทั้งหน้าเว็บภายนอกและ local) — ใช้ `chrome-headless-shell` ที่ Remotion ใช้อยู่ตรวจแทนได้:
> `nice -n 15 /home/dev/.cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell --no-sandbox --disable-gpu --window-size=800,420 --virtual-time-budget=3000 --screenshot=out.png "http://127.0.0.1:PORT/file.html#end"`
> (เสิร์ฟด้วย `python3 -m http.server --bind 127.0.0.1` ชั่วคราว) — ใช้ `#end`/`#t=` เพราะ virtual-time ไม่เดิน `requestAnimationFrame` ตามเวลาจริง

## สูตร ease/จังหวะที่แนะนำ (ให้ดู "แพง")
| ต้องการ | ease |
| :--- | :--- |
| เข้าฉากทั่วไป (เร็วแล้วผ่อน) | `power3.out` |
| เคลื่อนที่ระหว่างจุด (ผ่อนทั้งสองด้าน) | `power3.inOut` |
| ป้าย/ไอคอนเด้ง | `elastic.out(1, 0.5)` หรือ `back.out(1.7)` |
| วาดเส้น (DrawSVG) | `power2.inOut`, `duration` ≥ 1.2 วิ |
| ห้าม | `none` (linear) กับของที่ขยับตัวเดียว — ดูแข็ง |

stagger มาตรฐานของเรา = `0.08–0.18` วินาที (ตรงกับ Stagger Choreography `120–300ms` ใน `web-motion-guide.md`)

## ปลั๊กอินที่คุ้ม
- **DrawSVGPlugin** — วาดเส้นเส้นทาง/ไปป์ไลน์ (`drawSVG: '0% → 100%'`)
- **MorphSVGPlugin** — แปลงรูปไอคอน (เช่น แผงโซล่าร์ → หลอดไฟ)
- **SplitText** — ตัดข้อความเป็นคำ/บรรทัด (ภาษาไทยให้ตัดแบบ `type: 'words'` โดยใช้ `wordDelimiter` เองหรือใช้ `Intl.Segmenter` ตัดล่วงหน้า ห้ามตัดเป็นตัวอักษรเพราะสระไทยจะแหว่ง)
- **ScrollTrigger** — หน้าเลื่อนอ่านที่ต้องการ reveal ตามตำแหน่ง
- **Flip** — สลับเลย์เอาต์แบบลื่น (เรียงลำดับ Ranking Bars `look-24`)

กฎ Homelab เดิมยังบังคับ: ห้าม `admin` เป็นค่าเริ่มต้นในช่อง input, รองรับ Desktop + Mobile, ตรวจข้อความไทยไม่ซ้อนทับ
