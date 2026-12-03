# Google Keep CLI (`gkeep`) & Homelab Web UI

เครื่องมือเชื่อมต่อ Google Keep สำหรับบัญชีส่วนตัว (`@gmail.com`) ผ่าน `gkeepapi` + `gpsoauth` ห่อเป็น CLI `gkeep` ที่รับ/ส่ง JSON และเชื่อมต่อกับ `lab-dashboard` ที่ `/keep`

## ข้อจำกัดและความเสี่ยง
- Google Keep API อย่างเป็นทางการเปิดให้เฉพาะบัญชี Google Workspace เท่านั้น บัญชีส่วนตัวต้องใช้ไลบรารี `gkeepapi` (ไม่เป็นทางการ) ซึ่งอาจหยุดทำงานได้เมื่อ Google เปลี่ยน API ภายใน
- `master token` มีสิทธิ์ระดับบัญชี Google ห้าม log, ห้าม print, ห้าม commit, ห้ามคัดลอกเข้า Obsidian vault และห้ามส่งให้ LLM
- หากต้องการเพิกถอนสิทธิ์ ให้ลบอุปกรณ์ Android ที่ไม่รู้จักใน `myaccount.google.com/device-activity` หรือเปลี่ยนรหัสผ่านบัญชี Google

## การติดตั้ง venv
```bash
uv venv /home/dev/.local/share/gkeep/venv
uv pip install --python /home/dev/.local/share/gkeep/venv/bin/python 'gkeepapi>=0.16'
```

## การตั้งค่าครั้งแรก (Setup)
1. เปิด `https://accounts.google.com/EmbeddedSetup` และล็อกอินบัญชี Google จากนั้นกด `I agree`
2. เปิด DevTools → Application → Cookies → `accounts.google.com` → คัดลอกค่า `oauth_token`
3. รันคำสั่ง setup หรือตั้งค่าผ่านหน้าเว็บ `/keep`:
```bash
echo '{"oauthToken":"<oauth_token>"}' | gkeep setup --email asri.utcc@gmail.com
```
ไฟล์ credentials จะถูกบันทึกไว้ที่ `/home/dev/projects/.gkeep.env` (สิทธิ์ `0600`) และ cache ที่ `~/.cache/gkeep/state.json`

## คำสั่ง CLI หลัก
- `gkeep status [--check]` — ตรวจสถานะการตั้งค่า
- `gkeep list [--view notes|archived|trashed|all] [--query Q] [--label NAME] [--limit 500]` — ดึงรายการโน้ต
- `gkeep get --id <ID>` — ดึงโน้ตตาม ID
- `gkeep labels` — ดึงรายชื่อป้ายกำกับ
- `gkeep apply [--dry-run]` — รับ JSON `{actions:[...]}` ทาง stdin (เฉพาะ op ใน whitelist ไม่มีคำสั่งลบถาวร)
- `gkeep logout` — ลบไฟล์ `.gkeep.env` และ `state.json`
