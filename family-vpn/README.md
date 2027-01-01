# Family VPN (`family-vpn`)

"Tailscale-lite" control plane ที่ครอบ wg-easy (`lab-wireguard`) ให้ญาติ login ด้วยอีเมลแล้วต่อ VPN ของบ้านได้เอง

| | |
|---|---|
| Public portal | `https://homelab.tail285279.ts.net:10000/vpn/` (Tailscale Funnel `--set-path=/vpn`) |
| ใน LAN/VPN | `https://homelab.tail285279.ts.net/vpn/` (Caddy `handle /vpn/*`) |
| Process | PM2 `family-vpn` (`ecosystem.config.js`), port 8112 |
| Config / state | `~/.config/family-vpn/config.json`, `state.json` (0600, ไม่เข้า git) |
| WireGuard endpoint | `asri-minipc.thaiddns.com:51820/udp` (router forward ใช้ได้แล้ว, ทดสอบจาก servergigi 2027-01-01) |

## Features
- Login: รหัส OTP ทางอีเมล (อีเมลอะไรก็ได้ ส่งผ่าน Gmail SMTP ใน `/home/dev/projects/.gmail.env`) + Google OIDC (ถ้ามี `google.clientId/clientSecret` ใน config)
- สมัครใหม่ต้องรออนุมัติ (แจ้งเข้า Telegram) หรือใช้ลิงก์เชิญ (`?invite=`) ที่หมดอายุ/จำกัดจำนวนคนได้
- เครื่องของตัวเอง: QR/.conf, หมดอายุ 180 วัน (IoT 10 ปี) + ต่ออายุเอง, สถิติออนไลน์/ข้อมูลที่ใช้
- ACL profile: `apps` (ค่าเริ่มต้น เว็บ 80/443 ของ homelab), `iot` (MQTT 1883/8883), `full` (แอดมิน)
- ออกเน็ตผ่านบ้าน (exit node) = ขออนุมัติรายเครื่อง 1/3/7/30 วัน/ถาวร → ได้ QR tunnel ที่สอง `บ้าน-ออกเน็ต`
- ขอสิทธิ์บริการเพิ่ม (`services` ใน config เช่น Home Assistant 8123)
- Split DNS: `homelab.tail285279.ts.net` / `*.fam` → VIP `10.10.10.1`, ที่เหลือ forward 1.1.1.1
- Audit log, Telegram แจ้งแอดมิน, อีเมลแจ้งผู้ใช้ (อนุมัติ / หมดอายุ)

## How enforcement works
- เครื่อง family ได้ IP ใน `10.10.10.128/25`; peer เดิมต่ำกว่า .128 ยังอยู่ใต้ `WG_CLIENT_POLICIES` ของ lab-dashboard
- chain ใน container: `FV_FWD` (FORWARD pos 1), `FV_IN` (INPUT pos 1), `FV_DNAT` (nat PREROUTING pos 1) สร้างใหม่แบบ atomic ด้วย `iptables-restore --noflush`
- VIP `10.10.10.1:{80,443,1883,8883,extra}` → DNAT ไป `192.168.1.123` ทำให้ไม่ชนกับวง LAN บ้านญาติ; DNS `:53` → `172.19.0.1:5454` (family-vpn)
- ฝั่ง server บังคับเอง แม้ client จะแก้ AllowedIPs ก็ออกเน็ต/แตะ LAN ไม่ได้ถ้าไม่ได้สิทธิ์
- Reconcile ทุก 30 วินาที และทันทีเมื่อ `docker events` เห็น lab-wireguard start (ฟื้นใน ~5 วินาที)
- ufw: `172.16.0.0/12 → 8112/tcp`, `→ 172.19.0.1:5454 udp/tcp`

## Testing from outside the LAN
ใช้ `agent-ctl run --node servergigi` (คอมร้าน, IP สาธารณะคนละวง) + `wireproxy` (userspace WireGuard → SOCKS5 ไม่ต้องเป็นแอดมิน, cache-key `wireproxy-v1`) แล้ว `curl.exe --socks5-hostname`
