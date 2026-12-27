# Hand Control — ควบคุม PC ด้วยมือ (agent v1.5.0+)

ใช้เว็บแคมจับมือแล้วควบคุมเมาส์/คีย์บอร์ดของ Windows ทั้งเครื่อง ฝังอยู่ใน `homelab-agent.exe` เปิด/ปิดได้จาก Tray, Status App, ปุ่มลัด `Ctrl+Alt+H`, หรือสั่งจาก homelab ด้วย `agent-ctl hand <node> on|off|arm|disarm|status`

## สถาปัตยกรรม

```
Webcam → Edge/Chrome app window (http://127.0.0.1:<ui>/hand)
           MediaPipe HandLandmarker (GPU/WebGL) → hand_engine.js (gesture state machine)
           → POST /api/hand/input  {events:[move|down|up|wheel|action|release]}  (X-Hand-Token)
homelab-agent.exe → hand_control.go (validate, watchdog) → hand_input_windows.go (SendInput)
```

- ภาพจากกล้องไม่ออกจากเครื่อง ส่วน event วิ่งแค่บน loopback
- หน้าต่างกล้องใช้โปรไฟล์ Edge แยก (`%LOCALAPPDATA%\HomelabAgent\hand-profile`) พร้อม flag กันโดน throttle ตอนถูกบัง (`--disable-backgrounding-occluded-windows` ฯลฯ) และใช้ loop แบบ `setTimeout` แทน `requestAnimationFrame` จึงคุมได้ต่อแม้สลับไปแอปอื่น
- Agent ปักหน้าต่างไว้บนสุด (`SetWindowPos HWND_TOPMOST`) ที่มุมขวาล่าง และปิดด้วย `WM_CLOSE`

### ความปลอดภัย
- `/hand` และ `/api/hand/*` ตอบเฉพาะ Host `127.0.0.1`/`localhost` (กัน DNS rebinding) และ Origin loopback
- การฉีด input ต้องมี token สุ่มใหม่ทุกครั้งที่ agent เริ่ม (ฝังในหน้า `/hand` เท่านั้น)
- คีย์บอร์ดส่งได้เฉพาะ **action ที่ตั้งชื่อไว้** (`handActionKeys`) ส่งปุ่มอะไรก็ได้ตามใจไม่ได้
- Watchdog ปล่อยปุ่มเมาส์ที่ค้างถ้าหน้าเว็บเงียบเกิน 1.5 วิ และไม่ส่ง button-up ที่ไม่มี down คู่กัน
- สวิตช์ฉุกเฉิน `Ctrl+Alt+H` (RegisterHotKey) หยุดได้ทันทีแม้เคอร์เซอร์จะวิ่งมั่ว
- ข้อจำกัดของ Windows (UIPI): หน้าต่างโปรแกรมที่รันแบบ Admin, UAC และหน้าล็อกจอไม่รับ input ที่ฉีดเข้าไป

## ท่าทาง (ค่าเริ่มต้น: มือขวาคุมเมาส์ มือซ้ายสั่งงาน)

| ท่า | ผล |
|---|---|
| แบมือ/ชี้ ในกรอบ | เลื่อนเมาส์ (เคอร์เซอร์ตามกลางฝ่ามือ จีบแล้วไม่หลุดเป้า) |
| จีบโป้ง+ชี้ | คลิกซ้าย, จีบ 2 ครั้ง = ดับเบิลคลิก, จีบค้างแล้วลาก = ลากวาง |
| จีบโป้ง+กลาง | คลิกขวา |
| ชูสองนิ้ว แล้วขยับขึ้นลง/ซ้ายขวา | scroll แนวตั้ง/แนวนอน |
| กำมือ | clutch: ล็อกเคอร์เซอร์ ยกมือไปตั้งหลักใหม่ได้ |
| อีกมือ แบแล้วปัด ←→↑↓ | Back / Forward / Task View / Show Desktop (ตั้งได้ 30+ คำสั่ง) |
| อีกมือ 👍 ค้าง / ✌ ค้าง | เล่น/หยุดเพลง / คีย์บอร์ดบนจอ |
| อีกมือ จีบแล้วยกขึ้นลง | ปุ่มหมุน: เสียง / ซูม / scroll |
| แบสองมือนิ่ง 1.5 วิ | เปิด/หยุดการควบคุม |
| (ตัวเลือก) ค้างนิ่ง | Dwell click สำหรับคนที่จีบนิ้วไม่สะดวก |

พิมพ์ข้อความ: ใช้ action `osk` (คีย์บอร์ดบนจอ) หรือ `dictation` (Win+H พิมพ์ด้วยเสียง)

## เทคนิคที่เอามาจากงานวิจัย/โปรเจกต์อื่น
- **One Euro Filter** (Casiez et al., CHI 2012) กรองสั่นตอนมือช้า และแทบไม่หน่วงตอนมือเร็ว
- **ยึดเคอร์เซอร์ที่ฝ่ามือ** (ข้อมือ + ข้อนิ้ว MCP) แทนปลายนิ้ว ตอนจีบเคอร์เซอร์จึงไม่เลื่อน
- **Click freeze + lookback**: ตอนจีบ คลิกจะลงตำแหน่งเมื่อ ~90 ms ก่อนจีบ และต้องขยับเกินระยะที่กำหนดก่อนถึงจะนับเป็นการลาก
- **Pinch ratio + hysteresis**: ใช้ระยะโป้ง–นิ้ว ÷ ขนาดมือ และตั้งเกณฑ์เปิด/ปิดคนละค่า จึงไม่กะพริบ ใช้ได้ทุกระยะห่างจากกล้อง ถ้าปลายนิ้วงอเข้าหาฝ่ามือจะไม่นับเป็นการจีบ เพื่อไม่ให้กำมือแล้วกลายเป็นคลิก
- **Adaptive Pointing** (König et al., CHI 2009): ยังเป็นการชี้แบบ absolute แต่ลด gain ลงเองตอนมือช้าเพื่อเล็งให้แม่น แล้วไล่ตามทันตอนมือเร็ว มีโหมด Absolute และ Relative (ทัชแพด + acceleration) ให้เลือกด้วย
- **กันแตะโดยไม่ตั้งใจ (Midas touch)**: มีช่วง grace ตอนมือเพิ่งเข้าเฟรม, กำมือเป็น clutch, คำสั่งมาจากอีกมือ, เปิดใช้ต้องตั้งใจ (ปุ่ม, hotkey หรือท่าแบสองมือนิ่ง)
- **Active zone + calibration**: ใช้แค่กรอบกลางภาพแทนทั้งจอ ไม่ต้องเอื้อมสุดแขน กด "📐 กำหนดกรอบเอง" แล้วกวาดมือ 4 วิ

## การทดสอบ
- `node --test hand_engine.test.js`: มือจำลอง 12 เคส ครอบคลุมเลื่อน, คลิก, ลาก, คลิกขวา, clutch, scroll, ปัด, ยกนิ้วโป้ง, ปุ่มหมุน, เปิด/หยุด, ปล่อยปุ่มตอนมือหาย และโหมด relative
- `go test ./...` (รันบน worker Windows): ลำดับ event, ปุ่มค้าง, watchdog, การปฏิเสธ action, การป้องกันด้วย Host/Origin/token และขนาด struct `INPUT`
- QA ในเบราว์เซอร์: `window.__hand.hold(true)` แล้ว `window.__hand.feed(hands, t)` ป้อนมือจำลองผ่าน path เดียวกับกล้อง

## Android — ทำได้ไหม / ทำยังไง

**ทำได้** ใช้แนวทางเดียวกับ Google Project Gameface (เปิด source บน Android ตั้งแต่ 2024 แต่ใช้หน้าแทนมือ):

1. **AccessibilityService** (`canPerformGestures=true`)
   - วาดเคอร์เซอร์ด้วย `TYPE_ACCESSIBILITY_OVERLAY` ซึ่งลอยเหนือทุกแอปรวมถึงหน้า Settings
   - แตะ/กดค้าง/ปัด/scroll ด้วย `dispatchGesture(GestureDescription)`
   - ลากต่อเนื่องด้วย `StrokeDescription.continueStroke()` (API 26+) โดยนิ้วจะค้างอยู่ระหว่าง gesture แต่ละชุด
   - Back/Home/Recents/Notifications/Screenshot/Lock ใช้ `performGlobalAction`
2. **กล้องหน้า + MediaPipe Tasks Vision (Android)**: CameraX `ImageAnalysis` 640×480 → `HandLandmarker` แบบ LIVE_STREAM บน GPU ใน foreground service ชนิด `camera` แล้วพอร์ต `hand_engine.js` เป็น Kotlin (ตรรกะเดิมทั้งหมด)
3. **ข้อจำกัด**
   - ผู้ใช้ต้องเปิด Accessibility เองใน Settings และแอปที่ sideload บน Android 13+ ต้องกด "Allow restricted settings" ก่อน
   - กินแบตจากกล้อง+ML ต่อเนื่อง จึงควรมี Quick Settings tile ไว้เปิด/ปิด
   - วางมือถือบนขาตั้งแล้วใช้ได้ดี แต่ถ้าถือมือเดียวแล้วใช้อีกมือคุมจะไม่ค่อยสะดวก
4. **ทางเลือกเสริม**: มือถือเป็นจอยหรือกล้องให้ PC โดยเปิดหน้า Hand Control บนมือถือแล้วส่ง event ผ่าน Hub ไป agent แต่ latency ผ่าน long-poll สูงกว่าแบบ loopback มาก จึงไม่แนะนำสำหรับคุมเมาส์
