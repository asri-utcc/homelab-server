#!/usr/bin/env python3
"""
Generate rich metadata catalog for all Android APKs in lab-dashboard/public/downloads/.
Outputs: /home/dev/projects/lab-dashboard/public/android-releases.json

Parses each APK directly (pure Python stdlib — zero external dependencies):
- Exact file size & SHA-256 checksum
- APK Signature Scheme v2/v3 signing certificate SHA-256
- Binary AndroidManifest.xml (versionCode, versionName, package, minSdk, targetSdk)
- Internal ZIP byte anatomy: per-ABI native libs, DEX count/compressed/raw, resources, other
- Curated Thai release notes & compatibility metadata
"""

import glob
import hashlib
import json
import os
import re
import struct
import sys
import zipfile
from datetime import datetime, timezone

DOWNLOADS_DIR = "/home/dev/projects/lab-dashboard/public/downloads"
OUTPUT_PATH = "/home/dev/projects/lab-dashboard/public/android-releases.json"

# Unified release signing certificate prefix (v1.5.0+ and WattMeter)
CURRENT_CERT_PREFIX = "db9ace4bfa2a9aea"

APP_NAMES = {"wattmeter": "WattMeter", "gamezone": "Game Zone"}

# Curated accurate Thai release notes mapped by (appId, versionName)
RELEASE_NOTES = {
    ("homelab", "1.11.2"): {
        "title": "แก้ตัวรับเครื่องชั่ง Xiaomi S400 BLE บนมือถือไม่ทำงาน/หลับหลัง 30 นาที + โหมดเร่งสแกน 60 วิ",
        "channel": "latest",
        "highlights": [
            "เพิ่ม android:usesPermissionFlags=\"neverForLocation\" ให้ BLUETOOTH_SCAN ปลดล็อกไม่ให้ Android 12–16 บล็อกการสแกนเครื่องชั่งเมื่อปิด/จำกัดตำแหน่งเบื้องหลัง",
            "เพิ่ม Watchdog รีเฟรชการสแกนทุก 12 นาที + ปลุกสแกนตอนเปิดจอ (แก้ปัญหา Android 15/16 ลดระดับเป็น opportunistic หลัง 30 นาทีจนเงียบสนิท)",
            "ใช้ Dual Hardware ScanFilter (MAC + MiBeacon 0xFE95) และปรับเป็น SCAN_MODE_BALANCED (รับสัญญาณไวขึ้น 2.5 เท่า) + รองรับ onBatchScanResults / onScanFailed กู้คืนอัตโนมัติ",
            "แก้บัค ScaleBleScanner ไม่ยอมเริ่มสแกนใหม่หลังเพิ่งกดอนุญาตสิทธิ์หรือเปิดสวิตช์ในตั้งค่า และแก้ปุ่มขอสิทธิ์บลูทูธให้ขอทั้ง BLUETOOTH_CONNECT + BLUETOOTH_SCAN",
            "เพิ่มโหมด ⚡ เร่งสแกนเครื่องชั่ง S400 (LOW_LATENCY 60 วิ) ทั้งในตั้งค่าแอป, ปุ่มบนหน้า /weight & /health (JSBridge) และคำสั่งระยะไกล scale.boost + ส่งสถานะสแกนเนอร์สดเข้า Telemetry",
        ],
    },
    ("homelab", "1.11.1"): {
        "title": "แก้ด่วนหน้าจอดำ & กดแท็บไม่ติดใน v1.11.0 (ย้าย WebView cleanup ไป AndroidView.onRelease) + ปิดเสียงบี๊บซ้ำตอนเตือนด่าน",
        "channel": "stable",
        "highlights": [
            "แก้บัคจอดำ/กดแท็บล่างไม่ติดจาก Compose DisposableEffect(webViewRef) ทำลาย WebView หลังสร้าง 1 มิลลิวินาที — ย้ายการทำลาย WebView ไปไว้ใน AndroidView.onRelease เท่านั้น",
            "ซ่อน WebView container (View.INVISIBLE) ระหว่างเปิดหน้าตั้งค่า Overlay กันทัช/คีย์บอร์ดทะลุ แต่คงหน้าแชทและสถานะเดิม 100% (ปิดตั้งค่ากลับทันที 0ms)",
            "อัปเดตแถบแท็บด้านล่างตั้งแต่ onPageStarted ให้สลับแท็บหน้าหลัก/แชท AI/สุขภาพ/บริการ ตอบสนองทันที",
            "ปุ่มล้างแคช WebView ล้างเฉพาะแคชไฟล์ ไม่ล้าง localStorage/การตั้งค่าหน้าเว็บ",
            "ปิดเสียงบี๊บแจ้งเตือนซ้ำเมื่อเสียงพูดเตือนกล้อง/ด่านตรวจกำลังอ่านออกเสียง (Personal Map) + รักษาฟีเจอร์ประหยัดแบต/R8/arm64 ครบถ้วนจาก v1.11.0",
        ],
    },
    ("homelab", "1.11.0"): {
        "title": "⚠️ มีบัคหน้าจอดำ/กดแท็บไม่ติด (กรุณาอัปเดตเป็น v1.11.1 แทน) — ยกเครื่องระบบ & หดขนาด APK ด้วย R8",
        "channel": "stable",
        "highlights": [
            "⚠️ พบปัญหา Compose DisposableEffect(webViewRef) สั่งทำลาย WebView ทันทีหลังสร้าง 1ms — แก้ขาดแล้วใน v1.11.1",
            "แก้แชร์รูป/ข้อความเข้า Homelab บนท่อ Tailscale, ลดการปลุก CPU เบื้องหลัง (HUD/Notification), FGS specialUse Android 16, ปลดคอขวด tsbridge (MaxIdleConnsPerHost: 2 -> 32) และเปิด R8 Shrinking",
        ],
    },
    ("homelab", "1.10.1"): {
        "title": "แก้ซิงก์ก้าวเดิน Health Connect ตัดที่ 1,000 แถว & กันนับซ้ำ (รุ่น 4-ABI เต็มล่าสุดก่อน R8)",
        "channel": "fallback",
        "highlights": [
            "เพิ่ม pagination อ่าน Health Connect แบบเรียงจากใหม่สุด ไม่โดนตัดที่ 1,000 แถวเวลาซิงก์ย้อนหลัง 7 วัน",
            "ใช้ aggregateGroupByPeriod รวมยอดก้าว/แคลอรี/ระยะทางข้ามอุปกรณ์ (มือถือ + REDMI Watch 6) ไม่นับซ้ำ",
            "อัปโหลดข้อมูลสุขภาพเป็นก้อนละ 1,500 รายการ ซิงก์ทุก 30 นาที และรองรับคำสั่ง health.sync จากเซิร์ฟเวอร์",
            "รุ่นสุดท้ายก่อนเปิด R8 และตัด x86_64 (ขนาดเต็ม 58.86 MB · เหมาะเก็บเป็นจุดย้อนกลับสำรอง)",
        ],
    },
    ("homelab", "1.10.0"): {
        "title": "ประหยัดแบตชุดใหญ่ + ระบบตรวจวัดการชาร์จสด (Charging Diagnostics)",
        "channel": "stable",
        "highlights": [
            "ลดภาระ tsbridge โพลสถานะเหลือทุก 60 วิ (เดิม 1.2 วิ) และปิดอัปโหลด log ที่ไม่จำเป็น",
            "เพิ่ม WebViewPowerGate หยุดหน้าเว็บชั่วคราวหลังพับแอป 60 วิ (ยกเว้นขณะโทร/ฟังเสียง) + SSE heartbeat 90 วิ",
            "เพิ่มหน้าตรวจวัดการชาร์จสด (W / mA / mV, ขีดจำกัดหัวชาร์จ, รอบชาร์จ, ตรวจสายหลวม)",
            "รองรับคำสั่งตรวจแบตเตอรี่จากเซิร์ฟเวอร์ /api/personal/phone/battery-diag",
        ],
    },
    ("homelab", "1.9.1"): {
        "title": "แก้เสียงเตือน 'ถึงบ้าน/ที่ทำงาน' ดังหลอนตอนเปิดแอปใหม่",
        "channel": "stable",
        "highlights": [
            "แก้บัค Geofence ยิงเสียงเตือนเข้าพื้นที่ซ้ำตอนเปิดแอปขึ้นมาใหม่",
            "แก้เครื่องชั่ง S400 BLE ส่งค่าน้ำหนักเก่าซ้ำบน heartbeat ว่าง",
            "ล้างการลงทะเบียน Geofence อย่างสะอาดเมื่อปิด Background Service",
        ],
    },
    ("homelab", "1.9.0"): {
        "title": "Offline Queue, แชร์เข้าแอป, Quick Settings Tiles, เครื่องชั่ง S400 BLE & Driving HUD",
        "channel": "milestone",
        "highlights": [
            "เพิ่ม Offline Queue เก็บคำสั่ง/พิกัดไว้ส่งย้อนหลังเมื่อเน็ตหลุด",
            "เพิ่ม Share Target แชร์รูป/ลิงก์/ข้อความจากแอปอื่นเข้า Homelab",
            "เพิ่ม Quick Settings Tiles, App Shortcuts, หน้าต่างลอย Driving HUD และ Geofence",
            "เพิ่มตัวสแกนเครื่องชั่งน้ำหนัก Xiaomi S400 ผ่าน BLE และสะพานส่งการแจ้งเตือนมือถือเข้าเซิร์ฟเวอร์",
        ],
    },
    ("homelab", "1.7.4"): {
        "title": "แก้คีย์บอร์ดไทย Gboard พิมพ์กระโดด/สระเพี้ยนในหน้าแชท WebView",
        "channel": "stable",
        "highlights": [
            "ปรับการจัดการ IME composition ใน WebView ให้พิมพ์ภาษาไทยบน Gboard ลื่นและไม่ซ้ำตัวอักษร",
            "เพิ่มความเสถียรพอร์ต loopback proxy และการบันทึกค่าตั้งเสียง STT/TTS ฝั่งเซิร์ฟเวอร์",
        ],
    },
    ("homelab", "1.7.3"): {
        "title": "เปิดหน้าจอค้างอัตโนมัติระหว่างพูดสั่งงานด้วยไมค์ใน AI Chat",
        "channel": "stable",
        "highlights": [
            "เพิ่มสะพาน JSBridge setKeepScreenOn เพื่อไม่ให้จอดับกลางคันขณะกดไมค์พิมพ์ด้วยเสียง",
        ],
    },
    ("homelab", "1.7.2"): {
        "title": "ไอคอนแจ้งเตือนโล่ Homelab ขาว-ดำมาตรฐาน Android + รองรับเส้นทาง /tradebot/",
        "channel": "stable",
        "highlights": [
            "เพิ่มไอคอน monochrome shield สำหรับแถบสถานะ Android Notification",
            "แก้เส้นทางเปิด OnePercentBotTrade ผ่าน /tradebot/ ใน WebView",
        ],
    },
    ("homelab", "1.7.1"): {
        "title": "เปลี่ยนปุ่มบน Widget หน้าโฮมเป็นกล้องถ่ายรูปอาหารเข้า Weight Coach",
        "channel": "stable",
        "highlights": [
            "แตะปุ่มกล้องบน Widget หน้าจอหลักแล้วเปิดหน้า /weight พร้อมกล้องวิเคราะห์แคลอรีทันที",
        ],
    },
    ("homelab", "1.7.0"): {
        "title": "เปิดกล้องถ่ายรูปตรงจากหน้าเว็บใน WebView (สำหรับ Weight Coach)",
        "channel": "milestone",
        "highlights": [
            "รองรับ <input type='file' accept='image/*' capture> เปิดกล้องถ่ายภาพอาหารส่ง AI วิเคราะห์ได้ทันที",
            "จัดเก็บภาพชั่วคราวผ่าน FileProvider และล้างแคชอัตโนมัติหลังครบ 1 วัน",
        ],
    },
    ("homelab", "1.6.1"): {
        "title": "สั่งเปิดหน้าแอปต่างๆ ด้วยเสียงระหว่างโทร AI Call",
        "channel": "stable",
        "highlights": [
            "รองรับเครื่องมือเสียง open_app_page ให้ AI สั่งเปิดหน้าแผนที่/แชท/สุขภาพบนมือถือได้ระหว่างสาย",
        ],
    },
    ("homelab", "1.6.0"): {
        "title": "โหมดขับรถอัตโนมัติ + พูดเตือนกล้องจับความเร็ว/ด่านตรวจ (Personal Map OS)",
        "channel": "milestone",
        "highlights": [
            "เพิ่ม DrivingModeManager ตรวจจับการขับรถอัตโนมัติและส่งพิกัดทุก 2-4 วินาที",
            "เพิ่ม VoiceAlertSpeaker อ่านเสียงเตือนกล้องจับความเร็ว/ด่านตรวจผ่านลำโพงรถและบลูทูธ",
            "รองรับการติดตามพิกัดเบื้องหลัง (Foreground Service Location)",
        ],
    },
    ("homelab", "1.5.0"): {
        "title": "วัดพิกัด GPS สดตามคำสั่ง (location.now) + เริ่มใช้คีย์เซ็นกลางชุดปัจจุบัน",
        "channel": "milestone",
        "highlights": [
            "รองรับคำสั่งดึงพิกัด GPS สดจากเซิร์ฟเวอร์พร้อมระบบสำรองจากประวัติพิกัด",
            "เริ่มใช้ Release Keystore กลาง (db9ace4b...) — ทุกเวอร์ชันตั้งแต่ v1.5.0 ขึ้นไปใช้ลายเซ็นเดียวกัน",
        ],
    },
    ("homelab", "1.4.0"): {
        "title": "แชร์หน้าจอข้ามแอปให้ AI ดูสดระหว่างสายโทร (Screen Share)",
        "channel": "legacy-key",
        "highlights": [
            "เพิ่ม ScreenCaptureService (MediaProjection) แชร์หน้าจอระหว่างโทร AI Call ทั้งโหมด Lite และ Live",
            "ส่งเฟรมเฉพาะเมื่อหน้าจอเปลี่ยน ลดการใช้เน็ตและแบต (แอปธนาคารที่ติด FLAG_SECURE จะบังดำอัตโนมัติ)",
        ],
    },
    ("homelab", "1.3.0"): {
        "title": "Phone Bridge: ค้นหารูป/PDF/SMS/รายชื่อ/ปฏิทิน & OCR Index",
        "channel": "legacy-key",
        "highlights": [
            "เพิ่ม PhoneDataProvider ให้ AI ค้นหารูปภาพ เอกสาร PDF SMS ประวัติโทร รายชื่อ และปฏิทินบนเครื่องเมื่ออนุญาต",
            "รองรับดัชนีค้นหาข้อความในรูป (FTS5 OCR) และระบบสำรองข้อมูลแบบเข้ารหัส",
        ],
    },
    ("homelab", "1.2.3"): {
        "title": "สั่งวางสายโทร AI Call ด้วยเสียง (hangup_call)",
        "channel": "legacy-key",
        "highlights": [
            "เพิ่มคำสั่งวางสายด้วยเสียงทำงานร่วมกันทั้งฝั่งเซิร์ฟเวอร์ เว็บ และแอป Android",
        ],
    },
    ("homelab", "1.2.2"): {
        "title": "แก้ปัญหาสายหลุด + ระบบโทรปลุกตามเวลาและเครื่องมือสั่งงานด่วนในสาย",
        "channel": "legacy-key",
        "highlights": [
            "ปรับปรุงความเสถียรสายโทร AI Call ลดอาการสายตัดกลางคัน",
            "รองรับการโทรปลุกตามกำหนดเวลาและการสั่งรันงาน AI Chat โดยตรงจากในสาย",
        ],
    },
    ("homelab", "1.2.1"): {
        "title": "ระบบดาวน์โหลดและอัปเดต APK ในตัวแอป (In-App Self-Updater)",
        "channel": "legacy-key",
        "highlights": [
            "เพิ่ม InAppDownloadManager ดาวน์โหลดไฟล์และ APK ผ่านท่อ Tailscale ในตัวพร้อมเปิดหน้าติดตั้งอัตโนมัติ",
            "ตรวจหาเวอร์ชันใหม่จาก /api/mobile/app-update อัตโนมัติ",
        ],
    },
    ("homelab", "1.2.0"): {
        "title": "โทร AI Native, Widget โทรด่วน ~3 วิ, เชื่อม REDMI Watch 6 & สลับ Lite/Live",
        "channel": "legacy-key",
        "highlights": [
            "เพิ่มระบบโทร AI Call แบบ Native พร้อมหน้าจอสายเรียกเข้า/กำลังสนทนา",
            "เพิ่ม Home Screen Widget และระบบดักกดโทรออกจาก REDMI Watch 6",
            "รองรับสลับโหมด Lite/Live ระหว่างคุยได้ทันที",
        ],
    },
    ("homelab", "1.1.0"): {
        "title": "Native Push SSE, Bluetooth Trust (REDMI Watch 6) & Health Connect",
        "channel": "legacy-key",
        "highlights": [
            "เพิ่ม Native Push Notification ผ่าน SSE ไม่ต้องพึ่ง Firebase",
            "เพิ่มซิงก์ข้อมูลสุขภาพจาก Android Health Connect (ก้าวเดิน ชีพจร การนอน) เข้า Personal Vault",
            "เพิ่ม Bluetooth Trust ปลดล็อกสะดวกเมื่อเชื่อมต่อนาฬิกา REDMI Watch 6",
        ],
    },
    ("homelab", "1.0.2"): {
        "title": "แถบนำทางล่างอัจฉริยะ + ปรับขนาดหน้าต่าง Modal ใน WebView",
        "channel": "legacy-key",
        "highlights": [
            "ปรับพฤติกรรมแถบนำทางล่างของแอปให้เข้ากับหน้าต่าง Modal บนมือถือ",
        ],
    },
    ("homelab", "1.0.1"): {
        "title": "แก้บล็อก netlink ของ Tailscale tsnet บน Android 11+ & หน้าตรวจสอบการเชื่อมต่อ",
        "channel": "legacy-key",
        "highlights": [
            "แก้ปัญหา tsnet ชนสิทธิ์ netlink บน Android 11 ขึ้นไป และแก้ race condition ตอนเปิดแอป",
            "เพิ่มหน้าสถานะและวินิจฉัยการเชื่อมต่อท่อ Tailscale",
        ],
    },
    ("homelab", "1.0.0"): {
        "title": "รุ่นแรก: Homelab Android Portal พร้อม Tailscale tsnet ในตัวและสแกนนิ้วล็อกอิน",
        "channel": "legacy-key",
        "highlights": [
            "ฝัง Tailscale (tsnet) ผ่าน Go bridge (tsbridge.aar) ไม่ชนกับแอป VPN อื่น",
            "สแกนลายนิ้วมือ/ใบหน้า (BiometricPrompt) + ล็อกอินเข้า Dashboard อัตโนมัติ",
            "เปิดใช้งาน Dashboard, AI Chat, Chrome Lab และ Terminal เต็มจอ",
        ],
    },
    ("wattmeter", "1.0.0"): {
        "title": "WattMeter รุ่นแรก: แอปวัดกำลังไฟชาร์จมือถือแบบ Standalone (W/mA/mV + กราฟ)",
        "channel": "companion",
        "highlights": [
            "วัดกำลังไฟเข้าแบตเตอรี่แบบเรียลไทม์ (วัตต์, กระแส mA, แรงดัน mV) ไม่ต้องพึ่งเซิร์ฟเวอร์",
            "สรุปค่ากลาง (Median Verdict) วิเคราะห์คุณภาพหัวชาร์จ/สายชาร์จ พร้อมบันทึกประวัติและกราฟ",
            "แยกแพ็กเกจ (com.homelab.wattmeter) ติดตั้งคู่กับแอป Homelab ได้เลย ขนาดเบาแค่ ~630 KB",
        ],
    },
    ("gamezone", "1.0.0"): {
        "title": "Game Zone รุ่นแรก: แอปเกมโซนแยก เล่นออฟไลน์ได้ทั้ง 10 เกม ไม่ต้องล็อกอิน",
        "channel": "companion",
        "highlights": [
            "ยกหน้า /games ทั้งหมด (Pixel Logic, Unblock Jam, Sudoku, Reversi, Brick Breaker, Orbit Pulse, 2048, Block Candy, Memory Bloom, Snooker) มาไว้ในแอป เล่นได้แม้ไม่มีเน็ต/ไม่ต่อ Tailscale",
            "เต็มจอแบบ Immersive, จอไม่ดับระหว่างเล่น, สั่นตอบสนอง, ปุ่มย้อนกลับพากลับคลังเกม/ปิดโต๊ะสนุกเกอร์",
            "แต้ม/เซฟเก็บในเครื่อง • Iron Dominion กับ Valoria RPG เปิดผ่านเบราว์เซอร์ (เกมออนไลน์) • แพ็กเกจแยก com.homelab.gamezone",
        ],
    },
}


def parse_v2_cert_sha256(path: str):
    """Extract first X.509 signer certificate SHA-256 from APK Signing Block v2/v3."""
    try:
        with open(path, "rb") as f:
            f.seek(0, os.SEEK_END)
            fsize = f.tell()
            tail_sz = min(fsize, 65536 + 22)
            f.seek(fsize - tail_sz)
            tail = f.read(tail_sz)
            eocd = tail.rfind(b"PK\x05\x06")
            if eocd < 0:
                return None
            cd_offset = struct.unpack_from("<I", tail, eocd + 16)[0]
            if cd_offset < 24:
                return None
            f.seek(cd_offset - 24)
            size_of_block, magic = struct.unpack("<Q16s", f.read(24))
            if magic != b"APK Sig Block 42":
                return None
            block_start = cd_offset - size_of_block - 8
            f.seek(block_start + 8)
            pairs = f.read(size_of_block - 24)
            pos = 0
            while pos + 12 <= len(pairs):
                plen, pid = struct.unpack_from("<QI", pairs, pos)
                pval = pairs[pos + 12 : pos + 8 + plen]
                pos += 8 + plen
                if pid in (0x7109871A, 0xF05368C0):
                    signers_len = struct.unpack_from("<I", pval, 0)[0]
                    signers = pval[4 : 4 + signers_len]
                    s_len = struct.unpack_from("<I", signers, 0)[0]
                    signer = signers[4 : 4 + s_len]
                    sd_len = struct.unpack_from("<I", signer, 0)[0]
                    sd = signer[4 : 4 + sd_len]
                    dig_len = struct.unpack_from("<I", sd, 0)[0]
                    certs_off = 4 + dig_len
                    certs_len = struct.unpack_from("<I", sd, certs_off)[0]
                    certs = sd[certs_off + 4 : certs_off + 4 + certs_len]
                    c1_len = struct.unpack_from("<I", certs, 0)[0]
                    c1 = certs[4 : 4 + c1_len]
                    return hashlib.sha256(c1).hexdigest()
    except Exception:
        return None
    return None


def parse_axml_manifest(data: bytes) -> dict:
    """Minimal Android binary XML parser for <manifest> and <uses-sdk> attributes."""
    if data[:2] != b"\x03\x00":
        return {}
    pos = 8
    strings = []
    out = {}
    while pos + 8 <= len(data):
        ctype, hsz, csz = struct.unpack_from("<HHI", data, pos)
        if csz < 8:
            break
        if ctype == 0x0001:  # STRING_POOL
            scount, _stcount, flags, soff, _st_off = struct.unpack_from("<IIIII", data, pos + 8)
            is_utf8 = bool(flags & (1 << 8))
            offsets = struct.unpack_from(f"<{scount}I", data, pos + 28)
            base = pos + soff
            for o in offsets:
                p = base + o
                if is_utf8:
                    b0 = data[p]
                    p += 2 if (b0 & 0x80) else 1
                    b1 = data[p]
                    if b1 & 0x80:
                        slen = ((b1 & 0x7F) << 8) | data[p + 1]
                        p += 2
                    else:
                        slen = b1
                        p += 1
                    strings.append(data[p : p + slen].decode("utf-8", "replace"))
                else:
                    slen = struct.unpack_from("<H", data, p)[0]
                    p += 2
                    if slen & 0x8000:
                        slen = ((slen & 0x7FFF) << 16) | struct.unpack_from("<H", data, p)[0]
                        p += 2
                    strings.append(data[p : p + slen * 2].decode("utf-16le", "replace"))
        elif ctype == 0x0102:  # START_ELEMENT
            _ns, name_idx, attr_start, attr_size, attr_count = struct.unpack_from("<IIHHH", data, pos + 16)
            tag = strings[name_idx] if name_idx < len(strings) else ""
            if tag in ("manifest", "uses-sdk"):
                ap = pos + 16 + attr_start
                for _ in range(attr_count):
                    _ans, aname, _araw, _asz, _ares0, atype, adata = struct.unpack_from("<IIIHBBI", data, ap)
                    ap += attr_size
                    k = strings[aname] if aname < len(strings) else ""
                    if tag == "manifest" and k in ("versionCode", "versionName", "package"):
                        out[k] = strings[adata] if atype == 3 and adata < len(strings) else adata
                    elif tag == "uses-sdk" and k in ("minSdkVersion", "targetSdkVersion"):
                        out[k] = adata
                if "package" in out and "minSdkVersion" in out:
                    break
        pos += csz
    return out


def sha256_file(path: str) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest()


def parse_semver_tuple(ver: str):
    m = re.match(r"^(\d+)\.(\d+)\.(\d+)", ver or "")
    if not m:
        return (0, 0, 0)
    return (int(m.group(1)), int(m.group(2)), int(m.group(3)))


def inspect_apk(path: str) -> dict:
    file_name = os.path.basename(path)
    st = os.stat(path)
    m = re.match(r"^([A-Za-z0-9_-]+)-v(\d+\.\d+\.\d+)\.apk$", file_name)
    app_label = m.group(1) if m else os.path.splitext(file_name)[0]
    app_id = app_label.lower()
    version_from_name = m.group(2) if m else "0.0.0"

    cert_sha256 = parse_v2_cert_sha256(path)
    file_sha256 = sha256_file(path)

    abi_bytes = {}
    dex_count = 0
    dex_bytes = 0
    dex_raw_bytes = 0
    res_bytes = 0
    manifest = {}

    with zipfile.ZipFile(path, "r") as z:
        if "AndroidManifest.xml" in z.namelist():
            manifest = parse_axml_manifest(z.read("AndroidManifest.xml"))
        for info in z.infolist():
            fn = info.filename
            if fn.startswith("lib/"):
                parts = fn.split("/")
                if len(parts) >= 3:
                    abi = parts[1]
                    abi_bytes[abi] = abi_bytes.get(abi, 0) + info.compress_size
            elif re.match(r"^classes\d*\.dex$", fn):
                dex_count += 1
                dex_bytes += info.compress_size
                dex_raw_bytes += info.file_size
            elif fn.startswith("res/") or fn == "resources.arsc" or fn.startswith("assets/"):
                res_bytes += info.compress_size

    version = str(manifest.get("versionName") or version_from_name)
    lib_total = sum(abi_bytes.values())
    other_bytes = max(0, st.st_size - lib_total - dex_bytes - res_bytes)
    abis = sorted(abi_bytes.keys())
    arm64_bytes = abi_bytes.get("arm64-v8a", 0)
    emulator_lib_bytes = sum(v for k, v in abi_bytes.items() if k != "arm64-v8a")

    note = RELEASE_NOTES.get((app_id, version), {})
    same_signing_key = bool(cert_sha256 and cert_sha256.startswith(CURRENT_CERT_PREFIX))
    is_r8_slim = app_id == "homelab" and dex_count == 1 and dex_raw_bytes < 15 * 1024 * 1024

    return {
        "appId": app_id,
        "appName": "Homelab Portal" if app_id == "homelab" else APP_NAMES.get(app_id, app_label),
        "packageName": manifest.get("package") or "",
        "version": version,
        "versionCode": int(manifest.get("versionCode") or 0),
        "minSdk": int(manifest.get("minSdkVersion") or 26),
        "targetSdk": int(manifest.get("targetSdkVersion") or 35),
        "fileName": file_name,
        "downloadPath": f"/downloads/{file_name}",
        "sizeBytes": st.st_size,
        "updatedAt": datetime.fromtimestamp(st.st_mtime, tz=timezone.utc).isoformat(),
        "sha256": file_sha256,
        "certSha256": cert_sha256 or "",
        "sameSigningKey": same_signing_key,
        "signingKeyGroup": "unified" if same_signing_key else "legacy",
        "isR8Slim": is_r8_slim,
        "abis": abis,
        "anatomy": {
            "arm64Bytes": arm64_bytes,
            "otherAbiBytes": emulator_lib_bytes,
            "abiBytes": abi_bytes,
            "libBytes": lib_total,
            "dexCount": dex_count,
            "dexBytes": dex_bytes,
            "dexRawBytes": dex_raw_bytes,
            "resBytes": res_bytes,
            "otherBytes": other_bytes,
        },
        "channel": note.get("channel") or ("stable" if same_signing_key else "legacy-key"),
        "title": note.get("title") or f"{app_label} v{version}",
        "highlights": note.get("highlights") or [],
    }


def main():
    dl_dir = sys.argv[1] if len(sys.argv) > 1 else DOWNLOADS_DIR
    out_path = sys.argv[2] if len(sys.argv) > 2 else OUTPUT_PATH

    apk_paths = sorted(glob.glob(os.path.join(dl_dir, "*.apk")))
    releases = [inspect_apk(p) for p in apk_paths]

    # Sort: Homelab first (newest semver first), then other apps (newest semver first)
    releases.sort(
        key=lambda r: (
            0 if r["appId"] == "homelab" else 1,
            r["appId"],
            tuple(-x for x in parse_semver_tuple(r["version"])),
            -r["versionCode"],
        )
    )

    homelab_list = [r for r in releases if r["appId"] == "homelab"]
    latest_homelab = homelab_list[0]["version"] if homelab_list else None
    # Recommended full-ABI fallback = newest non-R8 full-4-ABI unified-key Homelab build
    fallback_homelab = next(
        (r["version"] for r in homelab_list if not r["isR8Slim"] and r["sameSigningKey"]),
        homelab_list[1]["version"] if len(homelab_list) > 1 else latest_homelab,
    )

    total_bytes = sum(r["sizeBytes"] for r in releases)
    catalog = {
        "schemaVersion": 1,
        "generatedAt": datetime.now(timezone.utc).isoformat(),
        "currentCertPrefix": CURRENT_CERT_PREFIX,
        "latestHomelabVersion": latest_homelab,
        "recommendedFallbackVersion": fallback_homelab,
        "totalCount": len(releases),
        "totalBytes": total_bytes,
        "apps": [
            {
                "id": "homelab",
                "name": "Homelab Portal",
                "packageName": "com.homelab.app",
                "count": len(homelab_list),
            },
            {
                "id": "wattmeter",
                "name": "WattMeter",
                "packageName": "com.homelab.wattmeter",
                "count": len([r for r in releases if r["appId"] == "wattmeter"]),
            },
            {
                "id": "gamezone",
                "name": "Game Zone",
                "packageName": "com.homelab.gamezone",
                "count": len([r for r in releases if r["appId"] == "gamezone"]),
            },
        ],
        "releases": releases,
    }

    tmp = out_path + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(catalog, f, ensure_ascii=False, indent=2)
    os.replace(tmp, out_path)
    print(f"Wrote {len(releases)} APK releases ({total_bytes / 1048576:.1f} MiB total) -> {out_path}")
    print(f"  latestHomelabVersion={latest_homelab} | recommendedFallbackVersion={fallback_homelab}")


if __name__ == "__main__":
    main()
