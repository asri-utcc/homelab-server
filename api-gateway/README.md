# 🔑 Homelab AI Gateway v2 (Dynamic & Resilient)

แจก API key ให้อุปกรณ์/โปรแกรมภายนอก (รวมถึงคนอื่น) ใช้โมเดลของ homelab ได้แบบ **Dynamic 100%** — รองรับทั้ง Google Antigravity, Claude Pro, DeepSeek และ **Dynamic OpenAI-Compatible Upstreams** (Gemini Web Proxy, Ollama, OpenRouter, Groq, OpenAI, vLLM ฯลฯ) โดยไม่ต้องแก้โค้ดเมื่อมีผู้ให้บริการหรือโมเดลใหม่ในอนาคต

- API มาตรฐานครบทั้ง **OpenAI** (`/v1/chat/completions`, `/v1/models`, `/v1/models/:id`, `reasoning_content`, `tools`, `stream`) และ **Anthropic** (`/v1/messages` รองรับ stream + tool calling)
- หน้าจัดการอยู่ที่ `https://homelab.tail285279.ts.net/gateway/` (ต้อง login dashboard) พร้อมแท็บ **ภาพรวม & Keys**, **โมเดล & Upstreams**, **Playground & สุขภาพ**, **ประวัติ & สถิติ**, **ตั้งค่า**, และ **คู่มือ**
- CLI: `gateway-key` (จัดการ key, upstreams, aliases, config, health), `gateway-expose off|tailnet|public|status`
- PM2 ชื่อ `ai-gateway` · API อยู่ที่ `127.0.0.1` และ `172.17.0.1` พอร์ต `8097` · หน้า admin พอร์ต `8098`

## ฟีเจอร์ Dynamic & ความเสถียร (v2)
1. **Dynamic OpenAI-Compatible Upstreams (`lib/upstreams.js`):** เชื่อมต่อ Provider ใหม่ผ่านหน้า Admin UI หรือ CLI พร้อม Auto-Discovery (`GET /models`), อ่านความสามารถ Vision/Tools/Pricing อัตโนมัติ, และ 1-Click Presets (Gemini Web Proxy, Ollama, OpenRouter, Groq, OpenAI, Google AI Studio)
2. **Dynamic Model Aliases & Smart Normalization:** แมปชื่อรุ่นที่ลูกค้า/แอปส่งมา (เช่น `gpt-4o → auto`, `gemini-flash → gemini-hydrogen`, `claude-3-5-sonnet-* → claude-sonnet`, หรือชื่อเต็ม `gemini-4-neon-high → gemini-neon:high`) อัตโนมัติไม่ติด 404
3. **Smart Circuit Breaker & Health Tracking (`lib/health.js`):** ข้ามบัญชี/upstream ที่ล่มหรือติด 429 ทันทีใน 0ms พร้อม exponential backoff cooldown และ half-open auto-recovery + latency p50/p95
4. **Resilient Stale-While-Revalidate Quota Cache:** แคชโควตาลงดิสก์ (`quota-cache.json`) และไม่เขียนทับข้อมูลดีเมื่อ `lab-dashboard` รีสตาร์ทชั่วคราว
5. **Unlocked Dynamic Pricing:** เพิ่ม/แก้/ลบราคาโมเดลจ่ายเงินตัวไหนก็ได้ในหน้า Admin UI และดึงราคาอัตโนมัติจาก Model Registry / Upstream
6. **Hardened Security & Graceful Shutdown:** ปิดทุก tool ใน `agy` รวม wildcard `*(*)` + kill ทันทีตั้งแต่เริ่มเรียก tool, scrub secrets ของทุก upstream, จำกัดขนาด memory map กัน OOM, และ Graceful Shutdown เมื่อ PM2 restart

## ตัวอย่าง CLI
```bash
gateway-key create "n8n" --models auto --rpm 30
gateway-key upstream add gemini-web http://127.0.0.1:8091/v1 --name "Gemini Web Proxy"
gateway-key alias set gpt-4o auto
gateway-key health
```

## ทดสอบ
`node --disable-warning=ExperimentalWarning --test test/gateway.test.js`
