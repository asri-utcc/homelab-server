# สถาปัตยกรรมและแผนพัฒนาแอป Homelab สำหรับ Windows (`homelab-agent.exe`)

เอกสารนี้กำหนดสถาปัตยกรรมและการออกแบบแอปพลิเคชัน Homelab บนระบบปฏิบัติการ Windows โดยรวมความสามารถของโหนดประมวลผลเบื้องหลัง (Offload Worker) และแอปพลิเคชันหน้าเดสก์ท็อป (System Tray + App-Mode UI) ไว้ในไบนารีเดียว

---

## 1. หลักการออกแบบ: ไบนารีเดียวควบทั้ง Worker และ Desktop App

ระบบยึดหลัก **Single-Binary Architecture** โดยใช้ไฟล์ปฏิบัติการ `homelab-agent.exe` เพียงตัวเดียวทำหน้าที่ครบทั้ง 2 บทบาท ไม่แยกเป็นโปรแกรม Worker กับโปรแกรมหน้าบ้านคนละตัว เพื่อลดความซ้ำซ้อนในการติดตั้ง การดูแลสิทธิ์เข้าถึงเครือข่าย การรันอัตโนมัติเมื่อเปิดเครื่อง และการอัปเดตเวอร์ชัน

- **บทบาท Offload Worker (`main.go`)**:
  - รายงานสถานะและสเปกฮาร์ดแวร์แบบเรียลไทม์ (`sendHeartbeat`) และรอรับคำสั่งผ่านช่องทาง long-polling (`pollLoop`)
  - รองรับการรันคำสั่งระบบ (`exec`) และการจัดการไฟล์ระยะไกล (`fs.list`, `fs.read`, `fs.write`, `fs.edit`, `fs.delete`, `fs.mkdir`)
  - รับงานประมวลผลหนักจากเซิร์ฟเวอร์ `homelab` (`job.run`, `job.cancel`) และการเรนเดอร์สื่อเฉพาะทางทั้ง `render.ffmpeg`, `render.blender` และ `render.remotion` พร้อมระบบสตรีม log ความคืบหน้าและอัปโหลดไฟล์ผลลัพธ์กลับศูนย์กลางอัตโนมัติ
- **บทบาท Desktop Companion App (`tray_windows.go`, `local_ui.go`)**:
  - แสดงไอคอนสถานะใน Windows System Tray ตลอดเวลาที่ทำงานอยู่เบื้องหลัง
  - เปิดใช้งานหน้าเว็บแอปของ Homelab และหน้าตรวจสอบสถานะโหนดในรูปแบบหน้าต่างแอปไร้แถบที่อยู่ (Chromium `--app` mode) ให้ประสบการณ์เสมือนโปรแกรมเดสก์ท็อปเนทีฟโดยไม่ต้องฝังเอนจินเบราว์เซอร์ขนาดใหญ่ซ้ำซ้อนในไบนารี

---

## 2. ส่วนประกอบเดิมในโค้ดเบส

โครงสร้างปัจจุบันของ `homelab-agent` มีรากฐานสำคัญที่รองรับการทำงานบน Windows อยู่แล้ว ดังนี้:

- **`tray_windows.go`**:
  - เชื่อมต่อ Win32 API (`user32.dll` และ `shell32.dll` ผ่าน `syscall.NewLazyDLL` โดยไม่ใช้ CGO) เพื่อวาดไอคอนสถานะตามโหมด (`idle`, `running`, `paused`, `offline`) บน System Tray
  - `showContextMenu`: สร้างเมนูคลิกขวาด้วย `AppendMenuW` แสดงชื่อโหนด สถานะปัจจุบัน งานล่าสุด ทางลัดเปิดแอป และคำสั่งควบคุมโหนด
  - `handleMenuCommand`: รับรหัสคำสั่งจากเมนูคลิกขวาแล้วกระจายงานแบบ goroutine เพื่อไม่ให้ Win32 message loop ติดค้าง
  - `openLocalStatusApp` และ `openWebApp`: ค้นหาเบราว์เซอร์ตระกูล Chromium ในเครื่อง (`findAppModeBrowserWindows` ตรวจหา `msedge.exe` และ `chrome.exe`) เพื่อเปิด URL ด้วยแฟล็ก `--app=<url>` และหากไม่พบจะสลับไปเปิดเบราว์เซอร์เริ่มต้นของระบบผ่าน `rundll32.exe url.dll,FileProtocolHandler <url>`
- **`local_ui.go`**:
  - `startLocalUIServer` และ `buildLocalUIMux`: เปิดเว็บเซิร์ฟเวอร์ภายในเครื่องบนอินเทอร์เฟซ loopback (`127.0.0.1`) พร้อมตัวกรอง `isLoopbackOriginAllowed` ป้องกันการเรียกข้ามเครื่อง
  - เสิร์ฟหน้าจอ `tray_ui.html` (ฝังมากับไบนารี) และ Local REST API สำหรับอ่านสถานะสด ค้นหาประวัติงาน สั่งพักรับงาน หรือสั่งทดสอบการเชื่อมต่อกับเครื่องแม่
- **`runtime_state.go`**:
  - จัดการสถานะกลางแบบ thread-safe (`agentRuntimeState`) เก็บรายการงานที่กำลังทำ (`ActiveJobs`), ประวัติงานย้อนหลังที่บันทึกลงดิสก์และซิงก์กับ Hub (`RecentJobs`, `QueryHistory`, `SyncHistoryFromHub`), บันทึกเหตุการณ์ (`Events`), ผลตรวจสถานะย้อนกลับ (`VerifyWithHub`) และการประกอบข้อมูล `BuildLocalStatusSnapshot` ส่งให้หน้า UI

---

## 3. ฟีเจอร์ฝั่ง Desktop App

- **การเปิด Homelab Dashboard แบบหน้าต่างแอป (`--app`)**:
  - เปิดระบบหลักผ่าน `msedge.exe --app=https://homelab.tail285279.ts.net/` (สามารถปรับฐาน URL ได้ผ่านตัวแปรสภาพแวดล้อม `HOMELAB_DASHBOARD_URL`)
  - ใช้เซสชันและฐานข้อมูลชุดเดียวกับหน้าเว็บทั้งหมด ข้อมูลทุกส่วนจึงตรงกันแบบเรียลไทม์ เช่น **ข้อมูลสุขภาพ (`/health`)** ที่ซิงก์จากโทรศัพท์มือถือเข้าสู่ `/api/personal/health` บนเซิร์ฟเวอร์ `homelab` ส่วนเครื่องพีซีทำหน้าที่เป็นหน้าจอแสดงผลและวิเคราะห์กราฟขนาดใหญ่โดยไม่ต้องเก็บฐานข้อมูลแยก
- **ทางลัดเข้าใช้งานด่วน (Quick Shortcuts)**:
  - เมนูคลิกขวาบน System Tray มีรายการเปิด **Homelab Dashboard** (`/`), **สุขภาพ** (`/health`) และ **แผนที่** (`/map`) ได้ทันทีในคลิกเดียว และพร้อมขยายทางลัดไปยัง **AI Chat** รวมถึง **AI Call** (`/call`)
- **การแจ้งเตือนบน Windows (Toast / Notification)**:
  - แจ้งเตือนเหตุการณ์สำคัญบนเดสก์ท็อปผ่านระบบแจ้งเตือนของ Tray (`showBalloon` / Windows Toast) เช่น สถานะการเชื่อมต่อกับเครื่องแม่ การสลับโหมดพักรับงาน งานเรนเดอร์ขนาดใหญ่เสร็จสิ้น หรือการแจ้งเตือนสำคัญจากระบบบ้านอัจฉริยะ
- **การเริ่มทำงานอัตโนมัติเมื่อเข้าสู่ระบบ (Autostart)**:
  - `installPlatformAutoStart` ใน `sys_windows.go` สร้างสคริปต์ `start-hidden.vbs` เพื่อรัน `homelab-agent.exe --service` แบบซ่อนคอนโซล และลงทะเบียนไว้ในรีจิสทรี `HKCU\Software\Microsoft\Windows\CurrentVersion\Run` (ชื่อรายการ `HomelabAgent`) ควบคู่กับ Windows Scheduled Task (`ONLOGON`)
- **แผงควบคุมสถานะ Worker**:
  - แสดงสถานะโหนดบนหัวเมนู Tray, เปลี่ยนสีไอคอนตามสถานะจริง, สั่งพักรับงานชั่วคราว (`Pause` / `Resume`) และเปิดหน้าต่าง Status App (`500x790`) เพื่อดูโหลด CPU/RAM/GPU และประวัติงานทั้งหมดได้ตลอดเวลา

---

## 4. ฟีเจอร์เฉพาะเครื่อง PC (PC-Specific Capabilities)

เครื่องพีซี Windows มีทรัพยากรฮาร์ดแวร์และรูปแบบการใช้งานต่างจากมือถือ จึงออกแบบฟีเจอร์เฉพาะทางไว้ดังนี้:

- **GPU / CPU Heavy Offload Worker**:
  - รับงานคำนวณหนักจาก `homelab` (ซึ่งเป็นเซิร์ฟเวอร์ประหยัดพลังงาน RAM จำกัดและไม่มีการ์ดจอแยก) เช่น การถอดเสียงพูดด้วย Whisper/WhisperX บน GPU, การเรนเดอร์วิดีโอ Remotion / FFmpeg หลายเลเยอร์, การเรนเดอร์ฉาก 3D ด้วย Blender และการรันสคริปต์ Python/Node ชุดใหญ่ พร้อมแคชไลบรารีไว้ใน `LAB_CACHE_DIR` ของเครื่องลูกข่าย
- **Drop-Folder สำหรับส่งไฟล์เข้า Homelab**:
  - โฟลเดอร์พิเศษบนเครื่องพีซีสำหรับลากไฟล์ไปวาง (เช่น รูปภาพที่ต้องการลบพื้นหลัง เอกสาร PDF โมเดล 3D หรือไฟล์มีเดีย) แล้วให้ `homelab-agent.exe` อัปโหลดเข้าพื้นที่จัดเก็บของ `homelab` โดยอัตโนมัติพร้อมแจ้งลิงก์เมื่ออัปโหลดเสร็จ
- **การรับ-ส่ง Clipboard และไฟล์ระหว่าง PC กับ Homelab**:
  - สะพานเชื่อมข้อมูลด่วนสำหรับส่งข้อความ ลิงก์ หรือภาพแคปหน้าจอจากคลิปบอร์ดของพีซีขึ้นไปยัง `homelab` (หรือดึงไฟล์ผลลัพธ์ล่าสุดจาก `homelab` ลงมาเปิดบนพีซี) ได้โดยตรงจากเมนู Tray

---

## 5. Tailscale บน Windows และระบบเก็บกวาดเครื่องซ้ำ

- **ใช้ Official Tailscale Client ของ Windows โดยตรง**:
  - บนเครื่องพีซี ระบบพึ่งพาโปรแกรม Tailscale ทางการที่ติดตั้งระดับระบบปฏิบัติการ ไม่ได้ฝังไลบรารี `tsnet` ลงใน `homelab-agent.exe`
  - เนื่องจาก Tailscale client ของ Windows จัดเก็บอัตลักษณ์ของโหนด (Machine Key) แยกต่างหากในระดับระบบ การอัปเดต ลบ หรือติดตั้ง `homelab-agent.exe` ใหม่จึง **ไม่ทำให้เกิดปัญหาเครื่องซ้ำ** (`-1`, `-2`) เหมือนฝั่งแอป Android ที่ฝัง `tsnet` ไว้ในพื้นที่เก็บข้อมูลของแอปซึ่งถูกล้างเมื่อถอนการติดตั้ง
- **ระบบเก็บกวาดโหนดซ้ำบนเซิร์ฟเวอร์ (`/api/tailscale/cleanup`)**:
  - เพื่อจัดการโหนดซ้ำที่ค้างอยู่ในวง Tailnet เซิร์ฟเวอร์ `homelab` มีโมดูล `tailscale-cleanup.js` ให้บริการผ่าน `GET /api/tailscale/duplicates` และ `POST /api/tailscale/cleanup`
  - ระบบจัดกลุ่มอุปกรณ์ด้วยชื่อฐาน (`baseName` ที่ตัดส่วนต่อท้าย `-\d+` ออก) และบังคับกฎความปลอดภัย 5 ข้อ ได้แก่ (1) ห้ามแตะโหนด `Self` (`homelab`) เด็ดขาด (2) ห้ามลบเครื่องที่กำลัง `Online` (3) เก็บเครื่องที่ออนไลน์หรือมีเวลา `LastSeen` ล่าสุดของแต่ละกลุ่มไว้เสมอ ที่เหลือจึงนับเป็น candidate (4) การสั่งลบจริงต้องระบุเฉพาะรหัสโหนดที่อยู่ในชุด candidate ปัจจุบันเท่านั้น หากส่งรหัสอื่นมาจะถูกปฏิเสธทันที และ (5) ใช้โหมดทดสอบ (`dryRun`) เป็นค่าเริ่มต้น
  - การลบจริงเรียก `DELETE https://api.tailscale.com/api/v2/device/{nodeId}` โดยอ่านคีย์สิทธิ์แอดมินจากตัวแปร `TAILSCALE_API_KEY` ในไฟล์สภาพแวดล้อมของ `lab-dashboard` ฝั่งเซิร์ฟเวอร์โดยไม่เปิดเผยคีย์ออกทาง log หรือ API response ผู้ใช้สามารถตรวจสอบและกดล้างเครื่องซ้ำได้จากการ์ดบนหน้า Dashboard ที่เปิดผ่านแอป Windows

---

## 6. แผนการ Build, เวอร์ชัน และระบบอัปเดตตัวเอง

- **กฎเหล็กการ Offload Build (ห้ามคอมไพล์บน `homelab`)**:
  - ห้ามรัน `go build` สร้างไบนารีเต็มบนเซิร์ฟเวอร์ `homelab` เพื่อป้องกันหน่วยความจำพุ่งสูงกระทบงานบริการหลัก
  - บน `homelab` อนุญาตเฉพาะการตรวจสอบรูปแบบโค้ดเบาๆ ด้วย `gofmt` และ `nice -n 15 env GOOS=windows GOMAXPROCS=2 go vet ./...` เท่านั้น
  - การคอมไพล์ `homelab-agent.exe` ต้องส่งไปทำบนเครื่องลูกข่ายผ่าน `/home/dev/.local/bin/agent-ctl run` ด้วยแฟล็ก `GOOS=windows` และ `-ldflags "-s -w -H windowsgui"` (แฟล็ก `-H windowsgui` บังคับให้เป็นไบนารีโหมด GUI เพื่อไม่ให้เปิดหน้าต่างคอนโซลสีดำค้าง)
  - ตัวอย่างคำสั่งสั่ง build ผ่านเครื่องลูกข่าย:
    ```bash
    /home/dev/.local/bin/agent-ctl run \
      --name "build-homelab-agent-win" \
      --requires go \
      --input /home/dev/projects/homelab-server/homelab-agent \
      --cmd-win "set GOOS=windows&& set GOARCH=amd64&& set CGO_ENABLED=0&& go build -trimpath -ldflags \"-s -w -H windowsgui\" -o \"%LAB_OUT_DIR%\\homelab-agent.exe\" ." \
      --cmd-posix "GOOS=windows GOARCH=amd64 CGO_ENABLED=0 go build -trimpath -ldflags '-s -w -H windowsgui' -o \"$LAB_OUT_DIR/homelab-agent.exe\" ." \
      --out-dir /home/dev/projects/lab-dashboard/agent-downloads
    ```
- **การจัดการเลขเวอร์ชัน (`AgentVersion`)**:
  - กำหนดในตัวแปร `AgentVersion` ของ `main.go` (เช่น `1.3.0` หรือฉีดค่าผ่าน `-X main.AgentVersion=...` ตอนคอมไพล์) โดยตัว Agent จะแนบเลขเวอร์ชันไปกับทุก heartbeat เพื่อให้หน้า Agent Hub ตรวจสอบและสั่งอัปเดตโหนดที่ยังเป็นเวอร์ชันเก่าได้
- **กลไกการอัปเดตตัวเอง (`handleSelfUpdate`)**:
  - เมื่อได้รับคำสั่ง `self.update` จากเครื่องแม่ ตัว Agent จะดาวน์โหลดไบนารีใหม่จาก `/api/agent-hub/download/homelab-agent.exe` ตรวจสอบขนาดไฟล์และคำนวณค่า `SHA-256`
  - บันทึกไฟล์ใหม่เป็น `homelab-agent.exe.new` เปลี่ยนชื่อไบนารีที่กำลังทำงานอยู่เป็น `homelab-agent.exe.old` แล้วสลับไฟล์ `.new` ขึ้นเป็น `homelab-agent.exe` ตัวจริง จากนั้นปิดไอคอน Tray เดิม (`stopSystemTray`) เรียก `spawnBackgroundDaemon` เปิดโปรเซสเวอร์ชันใหม่ขึ้นมาทำงานต่อทันที แล้วจึงปิดโปรเซสเก่าอย่างปลอดภัย

---

## 7. Roadmap การพัฒนา (Phase 1–3) และประเด็นที่ต้องถามนายท่าน

### แผนงานแบ่งตามระยะ (Phased Roadmap)

- **Phase 1 — แกนหลัก Single-Binary และทางลัดเมนู Tray (ดำเนินการแล้วในรอบนี้)**:
  - ใช้ `homelab-agent.exe` ตัวเดียวทำงานทั้ง Offload Worker และ System Tray App
  - เพิ่มฟังก์ชัน `openWebApp` และรายการเมนูคลิกขวาสำหรับเปิด **Homelab Dashboard** (`/`), **สุขภาพ** (`/health`) และ **แผนที่** (`/map`) ในหน้าต่าง App-Mode พร้อมรองรับ `HOMELAB_DASHBOARD_URL` และ fallback สู่เบราว์เซอร์เริ่มต้น
- **Phase 2 — ยกระดับประสบการณ์ Desktop App และทางลัดสื่อสาร**:
  - เพิ่มทางลัดเปิด **AI Chat** และ **AI Call** (`/call`) ในเมนู Tray พร้อมคีย์ลัดระดับระบบ (Global Shortcut)
  - อัปเกรดการแจ้งเตือนเป็น Windows Interactive Toast Notification ที่กดเปิดหน้าเว็บเป้าหมายจากปุ่มบนแจ้งเตือนได้ทันที
  - เพิ่มตัวเลือกตั้งค่าในเมนู Tray ว่าจะให้เปิดหน้าต่าง Dashboard อัตโนมัติหลังล็อกอินเข้า Windows หรือรันเฉพาะไอคอนบน Tray
- **Phase 3 — ฟีเจอร์ผสานพีซีเชิงลึกและการจัดการโหลดอัจฉริยะ**:
  - เปิดใช้งานระบบ **Drop-Folder** อัปโหลดไฟล์เข้า `homelab` อัตโนมัติ
  - เพิ่มระบบซิงก์ **Clipboard & Quick File Share** ระหว่างพีซีกับ `homelab`
  - เพิ่มโหมดตรวจจับการใช้งานเครื่อง (เช่น เมื่อเปิดโปรแกรมเทรดเต็มกำลังหรือใช้งาน GPU หนัก) เพื่อพักรับงานเรนเดอร์ขนาดใหญ่อัตโนมัติชั่วคราว

### สิ่งที่ยังต้องถามนายท่านเพื่อกำหนดรายละเอียดขั้นถัดไป

1. **สิทธิ์เข้าถึง Tailscale API สำหรับลบเครื่องซ้ำจริง**: ขอให้นายท่านสร้าง Access Token จากหน้าตั้งค่าของ Tailscale (`https://login.tailscale.com/admin/settings/keys`) แล้วนำไปใส่ในตัวแปร `TAILSCALE_API_KEY` ในไฟล์ `/home/dev/projects/lab-dashboard/.env` บนเซิร์ฟเวอร์ด้วยตนเอง (ไม่ส่งคีย์ผ่านห้องแชท) เพื่อปลดล็อกปุ่มลบเครื่องซ้ำจริงบนหน้า Dashboard
2. **ทางลัดเพิ่มเติมในเมนูคลิกขวาบน Windows**: นอกจากหน้าหลัก Dashboard, สุขภาพ และแผนที่แล้ว นายท่านต้องการให้เพิ่มปุ่มลัดเปิดแอปใดไว้ในเมนูคลิกขวาของ Tray อีกบ้าง (เช่น AI Call, PDF Studio หรือ Google Keep)
3. **พฤติกรรมตอนเปิดเครื่องพีซี**: เมื่อเข้าสู่ระบบ Windows นายท่านต้องการให้ `homelab-agent.exe` รันเงียบๆ เฉพาะไอคอนมุมขวาล่างเหมือนปัจจุบัน หรือต้องการให้เปิดหน้าต่าง Homelab Dashboard ขึ้นมาอัตโนมัติด้วย
4. **เงื่อนไขพักงานอัตโนมัติของเครื่องลูกข่าย**: บนเครื่องพีซีที่นายท่านใช้งานประจำ (เช่น `asridaytrade`) ต้องการให้ตั้งเงื่อนไขพักรับงานเรนเดอร์หนักอัตโนมัติในช่วงเวลาเทรด หรือเมื่อใช้งานโปรแกรมใดเป็นพิเศษหรือไม่
5. **ตำแหน่งโฟลเดอร์ Drop-Folder**: สำหรับ Phase 3 นายท่านสะดวกให้กำหนดโฟลเดอร์ใดบนเครื่องพีซีเป็นจุดวางไฟล์ส่งด่วนเข้า `homelab`
