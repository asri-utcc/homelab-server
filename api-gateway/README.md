# 🔑 Homelab AI Gateway

แจก API key ให้อุปกรณ์/โปรแกรมภายนอก (รวมถึงคนอื่น) ใช้โมเดลของ homelab ได้ ทั้ง subscription (Google Antigravity ทุกบัญชี, Claude Pro) และ DeepSeek โดยใช้ **AI Router** เดิมเลือกโมเดลแบบประหยัดสุดก่อน

- API ใช้ได้ทั้ง **รูปแบบ OpenAI** (`/v1/chat/completions`, `/v1/models`) และ **รูปแบบ Anthropic** (`/v1/messages`) รองรับ stream
- หน้าจัดการอยู่ที่ `https://homelab.tail285279.ts.net/gateway/` (ต้อง login dashboard)
- CLI: `gateway-key` (จัดการ key), `gateway-expose off|tailnet|public|status` (เปิด/ปิดการเข้าถึงจากภายนอก)
- คู่มือสาธารณะ (ไม่ต้อง login): `https://homelab.tail285279.ts.net:8443/` · รายชื่อโมเดล + สถานะ: `GET /v1/catalog`
- PM2 ชื่อ `ai-gateway` · API อยู่ที่ `127.0.0.1` และ `172.17.0.1` พอร์ต `8097` · หน้า admin พอร์ต `8098`

## การเข้าถึง
| โหมด | URL | ใครเรียกได้ |
|---|---|---|
| off | `http://172.17.0.1:8097/v1` | เครื่องนี้และคอนเทนเนอร์ docker |
| tailnet *(ค่าเริ่มต้น)* | `https://homelab.tail285279.ts.net:8443/v1` | อุปกรณ์ใน Tailscale |
| public | URL เดียวกับ tailnet (เปิดผ่าน Tailscale Funnel) | ทุกคนบนอินเทอร์เน็ต แต่ต้องมี key |

พอร์ต 8443 เปิดแยกจาก dashboard (443) ถึงจะเปิด public หน้า dashboard ก็ยังเข้าได้เฉพาะใน tailnet

## โมเดล (dynamic)
รายการโมเดลที่ปล่อยได้ **ไม่ได้ fix ตายตัว** — gateway ซิงก์จาก Model Registry ของ lab-dashboard (`/api/model-registry`, สแกน `agy models` ทุกบัญชีทุก 6 ชม.) ทุก ~60 วินาที แล้วคำนวณใหม่เองว่าตัวไหนปล่อยได้:

| สถานะใน registry | ผลที่ gateway |
|---|---|
| `active` + มี target ที่รันได้ | ปล่อย (โมเดลใหม่ที่ไม่เคยรู้จักใช้ชื่อ family เป็น public id เช่น `gemini-carbon`, effort ตามที่ agy มีจริง, บัญชีตามที่มีรุ่นนั้นจริง) |
| `missing` / `disabled` | ถอดออกจากเส้นทางจริง · แสดง “ใช้ไม่ได้” + เหตุผล · เรียกแล้วได้ `503 model_offline` พร้อมแนะนำรุ่นทดแทน |
| `pending` / `rejected` | ไม่ปล่อย (ดูได้ในหน้า admin) |
| ไม่ใช่แชท (orchestrator/image/embedding ฯลฯ) | ปิดไว้ตามค่าเริ่มต้น · เจ้าของ “บังคับเปิด” ได้ |

- `auto` / `auto-cheap` ปรับตามรายการจริง (auto-cheap ข้ามรุ่นที่หาย และเติมโมเดลใหม่ที่ราคา ≤ 1.0 ให้เอง · DeepSeek อยู่ท้ายสุดเสมอ)
- key `*` และ `auto` เห็นโมเดลใหม่ทันที · key ที่ติ๊กเฉพาะรุ่นไม่ถูกขยายสิทธิ์ (แม้รุ่นนั้นออฟไลน์ก็ไม่ขยายไปรุ่นอื่น)
- หน้า admin การ์ด “🧭 โมเดลในระบบ”: ดูทุกโมเดลใน registry, สถานะ/เหตุผล, effort, บัญชี, คะแนน · ปุ่ม ⛔ ปิด / บังคับเปิด / คืนค่าอัตโนมัติ (override เก็บใน config `modelOverrides`) · ปุ่ม 🔍 สแกนโมเดลใหม่ (สั่ง dashboard สแกนทันที)
- เมื่อรายการเปลี่ยน (มีรุ่นใหม่/รุ่นหาย) ส่ง Telegram อัตโนมัติ
- ถ้า dashboard ไม่ตอบ: ใช้ผลซิงก์ล่าสุด → cache บนดิสก์ (`~/.gemini/api-gateway/registry-cache.json`) → แม่แบบตั้งต้นใน `lib/catalog.js` (`BASE_MODELS` = ชื่อ/คำอธิบาย/ลำดับ fallback เท่านั้น)
- โมเดล DeepSeek ใหม่ที่ยังไม่มีราคาในตั้งค่า คิดงบตามราคาสูงสุดที่ตั้งไว้ (กันงบรั่ว)
- ดูรายการสดได้ที่ `GET /v1/catalog` (สาธารณะ) และ `GET /v1/models` (เฉพาะที่ key ใช้ได้)

รุ่นตั้งต้นที่รู้จัก (อาจเปลี่ยนตามจริง): `auto` · `auto-cheap` · `gemini-neon` · `gemini-hydrogen` · `gemini-flash` · `gemini-argon` · `claude-opus` · `claude-sonnet` · `claude-haiku` · `gpt-oss` · `deepseek-v4-pro` 💲 · `deepseek-flash` 💲

- ระบุ effort ได้ด้วยการต่อท้าย เช่น `gemini-neon:high` หรือส่ง `reasoning_effort` (OpenAI) / `output_config.effort` (Anthropic) ถ้าเป็น `auto` effort ที่ระบุจะเป็นเพดาน (ถูกจำกัดไม่ให้เกิน `maxEffort` ของ key)
- `claude-*` ลองใช้ pool Claude ใน agy ก่อน ถ้าไม่ได้จะไปที่ Claude Pro (Claude Code)
- รับรูปภาพได้: `claude-*` และ `deepseek-flash`
- Function calling ใช้ได้เฉพาะ DeepSeek

## ระบบสำรองโควตา (ค่าเริ่มต้น 30%)
ถ้า pool ที่จะใช้เหลือน้อยกว่าค่าสำรอง (Gemini ดูรอบ 5 ชม. · Claude ดูทั้ง 5 ชม. และรายสัปดาห์) ระบบจะข้าม pool นั้น ถ้าไม่เหลือ pool ไหนใช้ได้จะตอบ `429 quota_reserved` เพื่อเก็บโควตาที่เหลือไว้ให้แชทและ cron ของเจ้าของ ค่าสำรองตั้งแยกราย key ได้ (key ของเจ้าของตั้งเป็น 0 ได้) ส่วน DeepSeek จะหยุดใช้เมื่อยอดเงินต่ำกว่า `deepseekMinBalanceUsd` หรือเมื่อ key ใช้งบ ฿/เดือนครบแล้ว

## ความปลอดภัย
- เก็บ key เป็น SHA-256 hash เท่านั้น ตัว key แสดงครั้งเดียวตอนสร้าง
- มี rpm, req/วัน, tokens/วัน, งบ ฿/เดือน, จำนวนคำขอพร้อมกัน, IP allowlist, จำกัดให้ใช้ได้เฉพาะ tailnet และวันหมดอายุ
- ถ้าใส่ key ผิดเกิน 10 ครั้งต่อนาที ระบบแบน IP 15 นาทีและแจ้ง Telegram
- **agy / Claude Code รันใน bubblewrap sandbox:** เห็นแค่ `/usr` `/etc` กับ HOME แยก (ไม่มี CLAUDE.md, GEMINI.md, skills, MCP และมองไม่เห็น `/home/dev`) ปิด tool ทุกตัว (agy deny ทุก tool, claude ใช้ `--tools "" --safe-mode`) ถ้ามี tool ไหนทำงานสำเร็จจะ kill ทันที และลบ token/credential ออกจากคำตอบ
- งาน CLI รันพร้อมกันได้ไม่เกิน 2 งาน (ป้องกัน RAM ของ homelab) งานที่เหลือรอคิวได้ 60 วินาที ถ้าเกินจะตอบ 503
- หน้า admin ผ่าน Caddy `forward_auth` และยังเรียก `/api/session` ของ dashboard ตรวจซ้ำเอง คำสั่งที่เขียนข้อมูลต้องมี header `x-gateway-admin: 1` (กัน CSRF)

## ข้อมูล
`~/.gemini/api-gateway/gateway.db` (SQLite: keys, usage, config) · `homes/` = HOME ของ sandbox · `work/` = โฟลเดอร์งานชั่วคราว

## ตัวอย่าง
```bash
gateway-key create "n8n" --models auto --rpm 30
gateway-key create "เพื่อน-A" --shared --models deepseek-flash --paid --thb-month 50 --per-day 200
curl https://homelab.tail285279.ts.net:8443/v1/chat/completions \
  -H "Authorization: Bearer hlab_sk_..." -H "Content-Type: application/json" \
  -d '{"model":"auto","messages":[{"role":"user","content":"สวัสดี"}]}'
```

## ทดสอบ
`node --disable-warning=ExperimentalWarning --test test/gateway.test.js`
