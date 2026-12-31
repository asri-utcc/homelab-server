#!/usr/bin/env python3
"""Multi-tier Expressive Neural TTS engine:
0. Capy Nano TTS (vendored ~1 MB Node model, CPU, offline, Thai+English) — default voice `capy:male`
1. Google Gemini 2.5 Flash TTS (Studio human-like emotional Thai, if GEMINI_API_KEY is set)
2. VachanaTTS (Local Thai VITS ONNX on CPU, 100% free & offline, 0.6s latency)
3. Microsoft Edge Neural TTS (Multilingual fallback)
"""

import asyncio
import base64
import contextvars
import hashlib
import json
import os
import re
import subprocess
import tempfile
import threading
import wave
from collections import OrderedDict
from dataclasses import dataclass

import aiohttp
import edge_tts
from pythainlp.util import num_to_thaiword
from vachanatts.config import SpeechConfig
from vachanatts.main import download_voice
from vachanatts.voice import Voice

VOICES_DIR = "/home/dev/projects/stt-service/voices"
CAPY_DIR = "/home/dev/projects/stt-service/capy"
CAPY_NODE = "/usr/bin/node"
CAPY_ENGINE_SPEED = 1.15  # Capy speaks slower than Vachana at 1.0; native engine speed keeps it artifact-free
CAPY_GAIN_DB = 10.0       # raw Capy output is ~-25 dB mean; Vachana path lands ~-14 dB
TTS_ENV_PATH = "/home/dev/projects/.tts.env"
GEMINI_ENV_PATH = "/home/dev/.gemini/.env"
GEMINI_SETTINGS_PATH = "/home/dev/.gemini/settings.json"

FALLBACK_EDGE_VOICE = "en-US-AndrewMultilingualNeural"
MALE_FALLBACK_EDGE_VOICE = "en-US-AndrewMultilingualNeural"

GEMINI_VOICES = [
    {
        "id": "gemini:Aoede",
        "name": "✨ Aoede (Gemini Studio - หญิง อบอุ่น นุ่มนวล เหมือนคนจริง)",
        "lang": "th-TH",
        "gender": "Female",
        "tier": "gemini",
    },
    {
        "id": "gemini:Sulafat",
        "name": "✨ Sulafat (Gemini Studio - หญิง อ่อนโยน มีอารมณ์ความรู้สึก)",
        "lang": "th-TH",
        "gender": "Female",
        "tier": "gemini",
    },
    {
        "id": "gemini:Zephyr",
        "name": "✨ Zephyr (Gemini Studio - หญิง สดใส เป็นกันเอง)",
        "lang": "th-TH",
        "gender": "Female",
        "tier": "gemini",
    },
    {
        "id": "gemini:Leda",
        "name": "✨ Leda (Gemini Studio - หญิง อ่อนหวาน ผ่อนคลาย)",
        "lang": "th-TH",
        "gender": "Female",
        "tier": "gemini",
    },
    {
        "id": "gemini:Puck",
        "name": "✨ Puck (Gemini Studio - ชาย มีชีวิตชีวา เป็นกันเอง)",
        "lang": "th-TH",
        "gender": "Male",
        "tier": "gemini",
    },
    {
        "id": "gemini:Charon",
        "name": "✨ Charon (Gemini Studio - ชาย สุขุม นุ่มลึก)",
        "lang": "th-TH",
        "gender": "Male",
        "tier": "gemini",
    },
]

VACHANA_VOICES = [
    {
        "id": "vachana:th_f_1",
        "name": "🇹🇭 วชนา หญิง 1 (ไทยแท้ Local - นุ่มนวล เป็นธรรมชาติ แนะนำ)",
        "lang": "th-TH",
        "gender": "Female",
        "tier": "local",
    },
    {
        "id": "vachana:th_f_2",
        "name": "🇹🇭 วชนา หญิง 2 (ไทยแท้ Local - สดใส ชัดเจน)",
        "lang": "th-TH",
        "gender": "Female",
        "tier": "local",
    },
    {
        "id": "vachana:th_m_1",
        "name": "🇹🇭 วชนา ชาย 1 (ไทยแท้ Local - สุขุม อบอุ่น)",
        "lang": "th-TH",
        "gender": "Male",
        "tier": "local",
    },
    {
        "id": "vachana:th_m_2",
        "name": "🇹🇭 วชนา ชาย 2 (ไทยแท้ Local - เป็นกันเอง)",
        "lang": "th-TH",
        "gender": "Male",
        "tier": "local",
    },
]

CAPY_VOICES = [
    {
        "id": "capy:male",
        "name": "🦫 Capy ชาย (Local ~1MB ออฟไลน์ เร็วมาก ไทย+อังกฤษ)",
        "lang": "th-TH",
        "gender": "Male",
        "tier": "local",
    },
    {
        "id": "capy:female",
        "name": "🦫 Capy หญิง (Local ~1MB ออฟไลน์ เร็วมาก ไทย+อังกฤษ)",
        "lang": "th-TH",
        "gender": "Female",
        "tier": "local",
    },
]

EDGE_VOICES = [
    {
        "id": "en-US-AvaMultilingualNeural",
        "name": "👩 Ava (Copilot ธรรมชาติ - หญิง อบอุ่น ไทย+อังกฤษ)",
        "lang": "multi",
        "gender": "Female",
        "tier": "edge",
    },
    {
        "id": "en-US-AndrewMultilingualNeural",
        "name": "👨 Andrew (Copilot อบอุ่น - ชาย สุขุม ไทย+อังกฤษ)",
        "lang": "multi",
        "gender": "Male",
        "tier": "edge",
    },
    {
        "id": "en-US-EmmaMultilingualNeural",
        "name": "👩 Emma (Copilot สดใส - หญิง ชัดเจน)",
        "lang": "multi",
        "gender": "Female",
        "tier": "edge",
    },
    {
        "id": "en-US-BrianMultilingualNeural",
        "name": "👨 Brian (Copilot เป็นกันเอง - ชาย จริงใจ)",
        "lang": "multi",
        "gender": "Male",
        "tier": "edge",
    },
    {
        "id": "th-TH-NiwatNeural",
        "name": "👨 นิวัฒน์ (Edge ไทย - ชาย)",
        "lang": "th-TH",
        "gender": "Male",
        "tier": "edge",
    },
]

PERSONAS_PATH = os.environ.get("HOMELAB_PERSONAS_FILE", "/home/dev/.gemini/personas.json")

# Active assistant persona for the current synth request (set in synthesize_expressive_mp3).
# asyncio.to_thread copies this context, so worker threads see the same persona.
_PERSONA_CTX: contextvars.ContextVar = contextvars.ContextVar("tts_persona", default=None)
_PERSONA_FILE_CACHE: dict = {"mtime": None, "persona": None}


def _classify_register(p: dict) -> str:
    """butler = formal servant (นายท่าน/บ่าว) · casual = close-friend slang (กู/มึง) · neutral = anything else."""
    pid = str(p.get("id") or "").lower()
    me = str(p.get("selfPronoun") or "").strip()
    you = str(p.get("userTitle") or "").strip()
    if pid == "wahid" or me == "บ่าว" or you == "นายท่าน":
        return "butler"
    if me in ("กู", "ข้า") or you in ("มึง", "เอ็ง") or pid == "aiteng":
        return "casual"
    return "neutral"


def normalize_persona(raw) -> dict | None:
    """Reduce a persona record (from the dashboard or personas.json) to the fields TTS needs."""
    if not isinstance(raw, dict) or not raw.get("id"):
        return None
    p = {
        "id": str(raw.get("id")),
        "name": str(raw.get("name") or raw.get("id")).strip(),
        "englishName": str(raw.get("englishName") or "").strip(),
        "shortTitle": str(raw.get("shortTitle") or "").strip(),
        "tagline": str(raw.get("tagline") or "").strip(),
        "selfPronoun": str(raw.get("selfPronoun") or "").strip(),
        "userTitle": str(raw.get("userTitle") or "").strip(),
        "gender": str(raw.get("gender") or "male").strip().lower(),
        "personality": str(raw.get("chatPrompt") or raw.get("personality") or "").strip()[:900],
    }
    p["register"] = _classify_register(p)
    return p


def load_active_persona() -> dict | None:
    """Read the active persona straight from ~/.gemini/personas.json (cached by mtime)."""
    try:
        mtime = os.path.getmtime(PERSONAS_PATH)
    except OSError:
        return None
    if _PERSONA_FILE_CACHE["mtime"] == mtime:
        return _PERSONA_FILE_CACHE["persona"]
    persona = None
    try:
        with open(PERSONAS_PATH, "r", encoding="utf-8") as f:
            data = json.load(f)
        active_id = data.get("activeId")
        for item in data.get("personas") or []:
            if isinstance(item, dict) and item.get("id") == active_id:
                persona = normalize_persona(item)
                break
    except Exception:
        persona = None
    _PERSONA_FILE_CACHE["mtime"] = mtime
    _PERSONA_FILE_CACHE["persona"] = persona
    return persona


def current_persona() -> dict | None:
    return _PERSONA_CTX.get()


def _register() -> str:
    """No persona known at all -> legacy butler behaviour (what this engine was originally tuned for)."""
    p = _PERSONA_CTX.get()
    return p["register"] if p else "butler"


STYLE_PRESETS = {
    "natural": {
        "rate": 22, "pitch": -1, "volume": 0,
        "v_speed": 1.06, "v_noise": 0.52, "v_noise_w": 0.66, "atempo": 1.10,
        "gemini_prompt": (
            "Speak in a fluent, brisk, energetic yet composed, respectful male Thai butler voice "
            "at a lively conversational pace with crisp Thai consonant articulation, accurate Thai tones, and minimal pauses."
        ),
    },
    "warm": {
        "rate": 12, "pitch": -2, "volume": 0,
        "v_speed": 1.02, "v_noise": 0.56, "v_noise_w": 0.70, "atempo": 1.06,
        "gemini_prompt": (
            "Speak in a warm, respectful, clear, and well-paced male Thai butler voice "
            "with smooth natural flow, accurate Thai tones, and brief pauses."
        ),
    },
    "cheerful": {
        "rate": 26, "pitch": 2, "volume": 1,
        "v_speed": 1.08, "v_noise": 0.58, "v_noise_w": 0.72, "atempo": 1.14,
        "gemini_prompt": (
            "Speak in a lively, bright, upbeat, and crisp conversational Thai male voice "
            "at a brisk pace with clear Thai pronunciation and positive energy."
        ),
    },
    "calm": {
        "rate": 16, "pitch": -2, "volume": 0,
        "v_speed": 1.04, "v_noise": 0.50, "v_noise_w": 0.64, "atempo": 1.08,
        "gemini_prompt": (
            "Speak in a calm, composed, reassuring, and briskly paced male Thai voice "
            "with steady rhythm, crisp articulation, and accurate Thai tones."
        ),
    },
}

_THAI_DIGITS_TRANS = str.maketrans("๐๑๒๓๔๕๖๗๘๙", "0123456789")
_DIGIT_WORDS = {
    "0": "ศูนย์", "1": "หนึ่ง", "2": "สอง", "3": "สาม", "4": "สี่",
    "5": "ห้า", "6": "หก", "7": "เจ็ด", "8": "แปด", "9": "เก้า",
}
_THAI_MONTHS = {
    1: "มกราคม", 2: "กุมภาพันธ์", 3: "มีนาคม", 4: "เมษายน",
    5: "พฤษภาคม", 6: "มิถุนายน", 7: "กรกฎาคม", 8: "สิงหาคม",
    9: "กันยายน", 10: "ตุลาคม", 11: "พฤศจิกายน", 12: "ธันวาคม",
}
_THAI_ABBR_MONTHS = [
    ("ม.ค.", "มกราคม"), ("ก.พ.", "กุมภาพันธ์"), ("มี.ค.", "มีนาคม"),
    ("เม.ย.", "เมษายน"), ("พ.ค.", "พฤษภาคม"), ("มิ.ย.", "มิถุนายน"),
    ("ก.ค.", "กรกฎาคม"), ("ส.ค.", "สิงหาคม"), ("ก.ย.", "กันยายน"),
    ("ต.ค.", "ตุลาคม"), ("พ.ย.", "พฤศจิกายน"), ("ธ.ค.", "ธันวาคม"),
]
_ENG_LETTER_THAI = {
    "A": "เอ", "B": "บี", "C": "ซี", "D": "ดี", "E": "อี", "F": "เอฟ",
    "G": "จี", "H": "เอช", "I": "ไอ", "J": "เจ", "K": "เค", "L": "แอล",
    "M": "เอ็ม", "N": "เอ็น", "O": "โอ", "P": "พี", "Q": "คิว", "R": "อาร์",
    "S": "เอส", "T": "ที", "U": "ยู", "V": "วี", "W": "ดับเบิลยู",
    "X": "เอ็กซ์", "Y": "วาย", "Z": "แซด",
}

# Markdown/URL pre-stripping applied BEFORE Thai abbreviation & number expansion
_MARKDOWN_PRE_STRIP = [
    (r"```[\s\S]*?```", "{CODE_PHRASE}"),
    (r"\[([^\]]+)\]\((?:https?|file)://[^)]+\)", r"\1"),
    (r"\(\s*(?:https?|file)://[^\s)]+\s*\)", " "),
    (r"<\s*(?:https?|file)://[^\s>]+\s*>", " "),
    (r"https?://\S+", " "),
    (r"file://\S+", " "),
    (r"#L\d+(?:-L?\d+)?\b", " "),
]

# Tech & unit normalizations for smooth Thai spoken output
_SPOKEN_REPLACEMENTS = [
    (r"(\d+(?:\.\d+)?)\s*%", r"\1 เปอร์เซ็นต์"),
    (r"(\d+(?:\.\d+)?)\s*°\s*C\b", r"\1 องศาเซลเซียส"),
    (r"(\d+(?:\.\d+)?)\s*°\s*F\b", r"\1 องศาฟาเรนไฮต์"),
    (r"\bkWh\b", " กิโลวัตต์ชั่วโมง "),
    (r"\bkW\b", " กิโลวัตต์ "),
    (r"\bTHB\b", " บาท "),
    (r"฿\s*(\d[\d,]*(?:\.\d+)?)", r"\1 บาท"),
    (r"\bMbps\b", " เมกะบิตต่อวินาที "),
    (r"\bGbps\b", " กิกะบิตต่อวินาที "),
    (r"\bTB\b", " เทระไบต์ "),
    (r"\bGB\b", " กิกะไบต์ "),
    (r"\bMB\b", " เมกะไบต์ "),
    (r"\bKB\b", " กิโลไบต์ "),
    (r"\bms\b", " มิลลิวินาที "),
    (r"\bCPU\b", " ซีพียู "),
    (r"\bRAM\b", " แรม "),
    (r"\bGPU\b", " จีพียู "),
    (r"\bSSD\b", " เอสเอสดี "),
    (r"\bNVMe\b", " เอ็นวีเอ็มอี "),
    (r"\bAPI\b", " เอพีไอ "),
    (r"\bHTTPS\b", " เอชทีทีพีเอส "),
    (r"\bHTTP\b", " เอชทีทีพี "),
    (r"\bURL\b", " ยูอาร์แอล "),
    (r"\bDOM\b", " ดอม "),
    (r"\bHTML\b", " เอชทีเอ็มแอล "),
    (r"\bJSON\b", " เจสัน "),
    (r"\bWi-?Fi\b", " ไวไฟ "),
    (r"\bVPN\b", " วีพีเอ็น "),
    (r"\bDNS\b", " ดีเอ็นเอส "),
    (r"\bSSH\b", " เอสเอสเอช "),
    (r"\bMQTT\b", " เอ็มคิวทีที "),
    (r"\bPM2\b", " พีเอ็มทู "),
    (r"\bTTS\b", " ทีทีเอส "),
    (r"\bSTT\b", " เอสทีที "),
    (r"\bIoT\b", " ไอโอที "),
    (r"\bAI\b", " เอไอ "),
    (r"\bDocker\b", " ด็อกเกอร์ "),
    (r"\bServer\b", " เซิร์ฟเวอร์ "),
    (r"\bService\b", " เซอร์วิส "),
    (r"\bDashboard\b", " แดชบอร์ด "),
    (r"\bGemini\b", " เจมินาย "),
    (r"\bClaude\b", " คล็อด "),
    (r"\bHome Assistant\b", " โฮม แอสซิสแทนต์ "),
    (r"\bZigbee\b", " ซิกบี "),
    (r"\bTelegram\b", " เทเลแกรม "),
    (r"\bGitHub\b", " กิตฮับ "),
    (r"\bBrowser\b", " เบราว์เซอร์ "),
    (r"\bMarkdown\b", " มาร์กดาวน์ "),
    (r"\bSession\b", " เซสชัน "),
    (r"\bRouter\b", " เราเตอร์ "),
    (r"\bBanner\b", " แบนเนอร์ "),
    (r"\bPython\b", " ไพธอน "),
    (r"\bLinux\b", " ลินุกซ์ "),
    (r"\bScript\b", " สคริปต์ "),
    (r"\bTimeout\b", " ไทม์เอาต์ "),
    (r"\bToken\b", " โทเค็น "),
    (r"\bCache\b", " แคช "),
    (r"\bProxy\b", " พร็อกซี "),
    (r"\bModel\b", " โมเดล "),
    (r"\bFile\b", " ไฟล์ "),
    (r"\bFolder\b", " โฟลเดอร์ "),
    (r"\bCode\b", " โค้ด "),
    (r"\bUpdate\b", " อัปเดต "),
    (r"\bRestart\b", " รีสตาร์ต "),
    (r"\bBackup\b", " แบ็กอัป "),
    (r"\bQueue\b", " คิว "),
    (r"\bPrompt\b", " พรอมต์ "),
    (r"\bCommit\b", " คอมมิต "),
    (r"\bDisk\b", " ดิสก์ "),
    (r"\bError\b", " เออเร่อ "),
    (r"\bWarning\b", " คำเตือน "),
    (r"\bSuccess\b", " สำเร็จ "),
    (r"\bFailed\b", " ล้มเหลว "),
    (r"\bStatus\b", " สถานะ "),
    (r"\bOnline\b", " ออนไลน์ "),
    (r"\bOffline\b", " ออฟไลน์ "),
    (r"\s*(?:->|→|=>)\s*", " เป็น "),
]

# Conversational Thai phrasing softener — BUTLER register only (polite particles ขอรับ/ครับ + "บ่าว").
# Other personas must never get these injected into their speech.
_CONVERSATIONAL_SOFTENERS = [
    (r"ดำเนินการเสร็จสิ้น(?!\s*(?:ครับ|ขอรับ|ค่ะ|คะ|นะ))", "ดำเนินการเรียบร้อยแล้วขอรับ"),
    (r"ดำเนินการเสร็จสิ้น(?=\s*(?:ครับ|ขอรับ))", "ดำเนินการเรียบร้อยแล้ว"),
    (r"เสร็จสิ้นแล้ว(?!\s*(?:ครับ|ขอรับ|ค่ะ|คะ|นะ))", "เรียบร้อยแล้วขอรับ"),
    (r"เสร็จสิ้นแล้ว(?=\s*(?:ครับ|ขอรับ))", "เรียบร้อยแล้ว"),
    (r"เสร็จสิ้น(?!\s*(?:ครับ|ขอรับ|ค่ะ|คะ|นะ))", "เรียบร้อยแล้วครับ"),
    (r"เสร็จสิ้น(?=\s*(?:ครับ|ขอรับ))", "เรียบร้อยแล้ว"),
    (r"ไม่พบข้อมูล(?!\s*(?:ครับ|ขอรับ|ค่ะ|คะ|นะ))", "ไม่พบข้อมูลครับ"),
    (r"เกิดข้อผิดพลาด(?!\s*(?:ครับ|ขอรับ|ค่ะ|คะ|นะ))", "พบข้อขัดข้องเล็กน้อยครับ"),
    (r"เกิดข้อผิดพลาด(?=\s*(?:ครับ|ขอรับ))", "พบข้อขัดข้องเล็กน้อย"),
    (r"สถานะปกติ(?!\s*(?:ครับ|ขอรับ|ค่ะ|คะ|นะ))", "สถานะปกติดีทุกประการขอรับ"),
    (r"สถานะปกติ(?=\s*(?:ครับ|ขอรับ))", "สถานะปกติดีทุกประการ"),
    (r"คำแนะนำ\s*:", "บ่าวขอเรียนแนะนำดังนี้ครับ,"),
    (r"ข้อควรระวัง\s*:", "ข้อควรระวังครับ,"),
    (r"หมายเหตุ\s*:", "หมายเหตุเพิ่มเติมครับ,"),
    (r"สรุป\s*:", "โดยสรุปขอรับ,"),
]

# Label rewrites for non-butler personas: no polite particles, pronouns follow the persona.
_CASUAL_LABELS = [
    (r"คำแนะนำ\s*:", "{SELF}แนะนำนะ,"),
    (r"ข้อควรระวัง\s*:", "ระวังไว้ด้วย,"),
    (r"หมายเหตุ\s*:", "หมายเหตุ,"),
    (r"สรุป\s*:", "สรุปนะ,"),
]
_NEUTRAL_LABELS = [
    (r"คำแนะนำ\s*:", "คำแนะนำ,"),
    (r"ข้อควรระวัง\s*:", "ข้อควรระวัง,"),
    (r"หมายเหตุ\s*:", "หมายเหตุ,"),
    (r"สรุป\s*:", "โดยสรุป,"),
]

_CODE_PHRASE = {
    "butler": " ดูโค้ดบนหน้าจอได้เลยขอรับ ",
    "casual": " โค้ดดูบนจอเอาเองนะ ",
    "neutral": " ดูโค้ดบนหน้าจอได้เลย ",
}
_BULLET_INTRO = {
    "butler": ("ประการแรกครับ, ", "ประการถัดมาครับ, "),
    "casual": ("อย่างแรกเลย, ", "อย่างต่อมา, "),
    "neutral": ("ประการแรก, ", "ประการถัดมา, "),
}

# Additional English terms translated to Thai phonetics ONLY for VachanaTTS (pure Thai VITS)
_VACHANA_ENG_TERMS = [
    (r"\bText-to-Speech\b", "เท็กซ์ ทู สะปี๊ด"),
    (r"\bVachanaTTS\b", "วะชะนา ทีทีเอส"),
    (r"\bVachana\b", "วะชะนา"),
    (r"\bHomelab\b", "โฮมแล็บ"),
    (r"\bTailscale\b", "เทลสะเกล"),
    (r"\bWireGuard\b", "วายการ์ด"),
    (r"\bWhisper\b", "วิสเปอร์"),
    (r"\bRemotion\b", "รีโมชัน"),
    (r"\bBlender\b", "เบลนเดอร์"),
    (r"\bNginx\b", "เอ็นจินเอ็กซ์"),
    (r"\bMongoDB\b", "มองโกดีบี"),
    (r"\bSpO2\b", "เอสพีโอทู"),
    (r"\bHRV\b", "เอชอาร์วี"),
    (r"\bGPS\b", "จีพีเอส"),
    (r"\bAndroid\b", "แอนดรอยด์"),
    (r"\bSpeech\b", "สะปี๊ด"),
    (r"\bText\b", "เท็กซ์"),
    (r"\bVoice\b", "วอยซ์"),
    (r"\bLive\b", "ไลฟ์"),
    (r"\bLite\b", "ไลต์"),
    (r"\bCall\b", "คอล"),
    (r"\bRate\b", "เรต"),
    (r"\bSpeed\b", "สะปี๊ด"),
    (r"\bClear\b", "เคลียร์"),
    (r"\bAudio\b", "ออดิโอ"),
    (r"\bVideo\b", "วิดีโอ"),
    (r"\bSystem\b", "ซิสเต็ม"),
    (r"\bDefault\b", "ดีฟอลต์"),
    (r"\bMode\b", "โหมด"),
    (r"\bAuto\b", "ออโต้"),
    (r"\bManual\b", "แมนนวล"),
    (r"\bHost\b", "โฮสต์"),
    (r"\bPort\b", "พ็อต"),
    (r"\bNode\b", "โนด"),
    (r"\bWorker\b", "เวิร์กเกอร์"),
    (r"\bCron\b", "ครอน"),
    (r"\bLog\b", "ล็อก"),
    (r"\bTest\b", "เทสต์"),
    (r"\bOK\b", "โอเค"),
    (r"\bWeb\b", "เว็บ"),
    (r"\bApp\b", "แอป"),
    (r"\bCloud\b", "คลาวด์"),
    (r"\bLocal\b", "โลคอล"),
    (r"\bHealth\b", "เฮลท์"),
    (r"\bBattery\b", "แบตเตอรี่"),
    (r"\bWatch\b", "วอทช์"),
    (r"\bSleep\b", "สลีป"),
    (r"\bSteps\b", "สเต็ป"),
    (r"\bCharon\b", "แครอน"),
    (r"\bWahid\b", "วาฮิต"),
    (r"\bAi-?Teng\b", "ไอ้เท่ง"),
]

# Empirically verified Thai G2P phonetic fixes applied ONLY for VachanaTTS
_VACHANA_PHONETIC_FIXES = [
    ("วาฮิด", "วาฮิต"),
    ("แดชบอร์ด", "แด๊ชบอร์ด"),
    ("สคริปต์", "สะคริปต์"),
    ("เบราว์เซอร์", "บราวเซอร์"),
    ("ด็อกเกอร์", "ด็อกเก้อ"),
    ("เทเลแกรม", "เทเลแกม"),
    ("พอร์ต", "พ็อต"),
    ("พรอมต์", "พร็อม"),
    ("พรอมพ์", "พร็อม"),
    ("อัปเดต", "อัพเดท"),
    ("แบ็กอัป", "แบ็คอัพ"),
    ("รีสตาร์ต", "รีสตาร์ท"),
    ("เออร์เรอร์", "เออเร่อ"),
    ("แอสซิสแทนต์", "แอ็ด ซิต แทน"),
    ("มาร์กดาวน์", "มาร์ก ดาวน์"),
]

_POS_EMOJIS = set("🎉✨✅❤️🥰😊👍🔥💚💙🌟🥳")
_WARN_EMOJIS = set("⚠️❌🚨❗🔴⛔💔")
_CURIOUS_EMOJIS = set("🤔💡❓🧐")

_EMOJI_RE = re.compile(r"[\U0001F300-\U0001FAFF\u2600-\u27BF\uFE0F]")
_GREETING_RE = re.compile(r"^(สวัสดี|ได้เลย|ยินดี|โอเค|ครับ|ค่ะ|ได้ครับ|ได้ค่ะ|รับทราบ)")
_SOFT_ENDING_RE = re.compile(r"(นะคะ|นะครับ|เลยค่ะ|เลยครับ|ด้วยนะคะ|ด้วยนะครับ|นะ|ครับผม)\s*[.!?]*$")

_VACHANA_CACHE: dict[str, Voice] = {}
_VACHANA_THREAD_LOCK = threading.Lock()
_BRIEF_CACHE: OrderedDict[str, str] = OrderedDict()
_BRIEF_CACHE_MAX = 64


_BRIEF_PROFILES: dict[str, dict] = {
    "short": {
        "min_source_len": 260,
        "max_output_tokens": 240,
        "temperature": 0.3,
        "timeout": 5.5,
        "guide": (
            "สรุปแบบกระชับฉับไว (Short) ให้จบใน 3 ถึง 4 ประโยค (ความยาวรวม 240–400 ตัวอักษร):\n"
            "- เปิดด้วยคำตอบหลักหรือผลลัพธ์สำคัญที่สุดทันที\n"
            "- เสริมเหตุผลหรือสิ่งที่ต้องทำต่ออีกแค่ 1–2 ประโยคสั้นๆ ให้เข้าใจชัดเจน"
        ),
    },
    "medium": {
        "min_source_len": 380,
        "max_output_tokens": 420,
        "temperature": 0.42,
        "timeout": 6.5,
        "guide": (
            "สรุปแบบปานกลาง ฟังเพลิน เข้าใจง่าย (Medium) ความยาว 5 ถึง 7 ประโยค (ประมาณ 500–850 ตัวอักษร):\n"
            "- เล่าเหมือนผู้ช่วยคนสนิทเล่าให้เจ้าของระบบฟังตรงๆ (ห้ามพูดว่า 'สวัสดีครับท่านผู้ฟัง' หรือ 'ทีมงานของเรา')\n"
            "- เปิดด้วยภาพรวมหรือคำตอบหลักให้ชัด แล้วอธิบายสาเหตุ จุดสำคัญ และสิ่งที่ทำไปแล้วให้เชื่อมโยงกันไม่ตัดห้วน\n"
            "- ปิดท้ายด้วยผลลัพธ์และคำแนะนำที่นำไปใช้ต่อได้ทันที"
        ),
    },
    "long": {
        "min_source_len": 520,
        "max_output_tokens": 680,
        "temperature": 0.52,
        "timeout": 8.0,
        "guide": (
            "เล่าสรุปแบบละเอียด สนุก มีชีวิตชีวา เข้าใจทะลุปรุโปร่ง (Long Storytelling) ความยาว 8 ถึง 11 ประโยค (ประมาณ 900–1,400 ตัวอักษร):\n"
            "- เล่าเหมือนผู้ช่วยคู่ใจที่อธิบายเก่ง น้ำเสียงเป็นกันเอง สนุก น่าติดตาม (ห้ามพูดว่า 'สวัสดีท่านผู้ฟัง' หรือ 'ทีมงานของเรา')\n"
            "- เปิดเรื่องให้น่าสนใจว่าประเด็นหลักคืออะไรและสำคัญยังไง\n"
            "- เล่าไล่เรียงสาเหตุ เบื้องหลัง ประเด็นสำคัญแต่ละจุด และผลกระทบทีละขั้นพร้อมคำเชื่อมลื่นไหล เปรียบเทียบให้เห็นภาพง่าย ไม่ต้องยัดศัพท์โค้ดดิบ\n"
            "- ปิดท้ายด้วยสรุปผลลัพธ์และคำแนะนำหรือข้อควรระวังให้ครบถ้วนโดยผู้ฟังไม่ต้องอ่านข้อความบนจอ"
        ),
    },
}


def _summary_persona_prompt(persona: dict | None) -> tuple[str, str]:
    """(header line, bullet rules) telling the summarizer WHO is speaking, from the active persona."""
    if not persona:
        persona = {
            "name": "วาฮิด", "englishName": "Wahid", "shortTitle": "พ่อบ้านผู้ซื่อสัตย์",
            "selfPronoun": "บ่าว", "userTitle": "นายท่าน", "gender": "male",
            "personality": "สุขุม เยือกเย็น ซื่อสัตย์ภักดี", "register": "butler",
        }
    name = persona["name"] + (f" ({persona['englishName']})" if persona.get("englishName") else "")
    me = persona.get("selfPronoun") or "ฉัน"
    you = persona.get("userTitle") or "คุณ"
    reg = persona["register"]
    traits = persona.get("personality") or ""
    header = (
        f"คุณคือ '{name}' {persona.get('shortTitle') or ''} กำลังรายงานสรุปคำตอบให้ผู้ใช้ฟังทางเสียงอย่างเป็นธรรมชาติ "
        f"โดยต้องพูดด้วยบุคลิก น้ำเสียง และสรรพนามของตัวตนนี้เท่านั้น (ห้ามหลุดเป็นตัวตนอื่น)"
    )
    if traits:
        header += f"\nรายละเอียดบุคลิกของตัวตนนี้:\n{traits}"
    rules = [f"- แทนตัวเองว่า '{me}' เรียกผู้ใช้ว่า '{you}' ทุกครั้งที่ต้องอ้างถึง"]
    if reg == "butler":
        rules.append(
            "- พูดเป็นภาษาไทยสุภาพแบบพ่อบ้านชาย สุขุม ชัดเจน ลงท้าย 'ครับ' หรือ 'ขอรับ' และห้ามใช้คำว่า 'ค่ะ/คะ/นะคะ' โดยเด็ดขาด"
        )
    elif reg == "casual":
        rules.append(
            "- พูดภาษาไทยแบบเพื่อนสนิทตามบุคลิกข้างต้น ใช้ กู-มึง ปากร้าย กวนๆ จิกกัดได้ตามธรรมชาติ (คำหยาบแบบเพื่อนคุยกันได้) "
            "แต่เนื้อหาข้อมูลต้องเป๊ะและครบ"
        )
        rules.append(
            "- ห้ามใช้ภาษาสุภาพแบบพ่อบ้านหรือทางการเด็ดขาด: ห้ามลงท้าย ครับ/ขอรับ/ค่ะ/คะ ห้ามเรียก นายท่าน/บ่าว/คุณ/ผม"
        )
    else:
        g = persona.get("gender")
        if g == "female":
            rules.append("- พูดภาษาไทยเป็นธรรมชาติแบบผู้หญิง ลงท้าย 'ค่ะ/คะ' เมื่อเหมาะสม และห้ามใช้ 'ครับ/ขอรับ'")
        elif g == "male":
            rules.append("- พูดภาษาไทยเป็นธรรมชาติแบบผู้ชาย ลงท้าย 'ครับ' เมื่อเหมาะสม และห้ามใช้ 'ค่ะ/คะ'")
        else:
            rules.append("- พูดภาษาไทยเป็นธรรมชาติตามบุคลิกของตัวตนนี้ และห้ามพูดแบบพ่อบ้าน (นายท่าน/บ่าว/ขอรับ) เว้นแต่บุคลิกระบุไว้")
    return header, "\n".join(rules)


async def summarize_for_speech(context_text: str, fallback_text: str = "", mode: str = "medium") -> str:
    """Distill a long AI response into engaging spoken Thai at the requested detail level."""
    tier = "medium" if mode == "smart" else str(mode or "medium").strip().lower()
    if tier not in _BRIEF_PROFILES:
        tier = "medium"
    profile = _BRIEF_PROFILES[tier]

    src = re.sub(r"\s+", " ", str(context_text or "")).strip()
    fb = str(fallback_text or src).strip()
    if len(src) <= profile["min_source_len"]:
        return fb

    api_key = get_gemini_api_key()
    if not api_key:
        return fb

    persona = _PERSONA_CTX.get()
    persona_key = persona["id"] if persona else "default"
    cache_key = hashlib.sha256(f"{persona_key}:{tier}:{src}".encode("utf-8", errors="replace")).hexdigest()[:16]
    if cache_key in _BRIEF_CACHE:
        _BRIEF_CACHE.move_to_end(cache_key)
        return _BRIEF_CACHE[cache_key]

    persona_header, persona_rules = _summary_persona_prompt(persona)
    prompt = (
        f"{persona_header}\n"
        f"{profile['guide']}\n\n"
        "กติกาสำคัญ:\n"
        f"{persona_rules}\n"
        "- ห้ามอ่านชื่อไฟล์ พาธไฟล์ URL ชื่อฟังก์ชัน โค้ด ตาราง หมายเลขบรรทัด หรือป้ายสถานะระบบ (เช่น Auto, Acc2, ตรวจแล้วผ่าน)\n"
        "- แปลงศัพท์เทคนิคหรือตัวเลขผลลัพธ์ให้เป็นภาษาพูดที่ฟังแล้วเข้าใจทันที โดยไม่ต้องใส่เครื่องหมายคำพูดครอบศัพท์\n"
        "- ห้ามใส่หัวข้อย่อย ดอกจัน เครื่องหมาย Markdown อัญประกาศ หรืออีโมจิ\n"
        "- ข้อเท็จจริง ตัวเลข และผลลัพธ์ต้องตรงกับต้นฉบับทุกจุด ห้ามแต่งเพิ่มหรือตัดสาระสำคัญทิ้ง\n"
        "- ควบคุมความยาวให้พอดีตามระดับที่กำหนด และต้องเขียนให้จบประโยคบริบูรณ์ ห้ามตัดจบกลางคัน\n\n"
        f"ข้อความต้นฉบับ:\n{src[:7500]}"
    )

    url = f"https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash-lite:generateContent?key={api_key}"
    payload = {
        "contents": [{"parts": [{"text": prompt}]}],
        "generationConfig": {
            "temperature": profile["temperature"],
            "maxOutputTokens": profile["max_output_tokens"],
        },
    }
    if persona and persona["register"] == "casual":
        payload["safetySettings"] = [
            {"category": c, "threshold": "BLOCK_ONLY_HIGH"}
            for c in ("HARM_CATEGORY_HARASSMENT", "HARM_CATEGORY_HATE_SPEECH")
        ]

    try:
        async with aiohttp.ClientSession(timeout=aiohttp.ClientTimeout(total=profile["timeout"])) as session:
            async with session.post(url, json=payload) as resp:
                if resp.status != 200:
                    return fb
                data = await resp.json()
        parts = data.get("candidates", [{}])[0].get("content", {}).get("parts", [])
        brief = " ".join(str(p.get("text") or "").strip() for p in parts if p.get("text")).strip()
        brief = _EMOJI_RE.sub("", brief)
        brief = re.sub(r'[*_~`#>|•"]', " ", brief)
        brief = re.sub(r"\s+", " ", brief).strip()
        if len(brief) < 15:
            return fb
        _BRIEF_CACHE[cache_key] = brief
        while len(_BRIEF_CACHE) > _BRIEF_CACHE_MAX:
            _BRIEF_CACHE.popitem(last=False)
        return brief
    except Exception:
        return fb


def get_gemini_api_key() -> str:
    for env_name in ("GEMINI_TTS_API_KEY", "GEMINI_API_KEY"):
        key = os.environ.get(env_name, "").strip()
        if len(key) > 10:
            return key
    for env_path in (TTS_ENV_PATH, GEMINI_ENV_PATH):
        if os.path.exists(env_path):
            try:
                with open(env_path, "r", encoding="utf-8") as f:
                    for line in f:
                        m = re.match(r'^(?:GEMINI_TTS_API_KEY|GEMINI_API_KEY)=["\']?([^"\'\s]+)["\']?', line.strip())
                        if m and len(m.group(1)) > 10:
                            return m.group(1)
            except OSError:
                pass
    if os.path.exists(GEMINI_SETTINGS_PATH):
        try:
            with open(GEMINI_SETTINGS_PATH, "r", encoding="utf-8") as f:
                data = json.load(f)
                k = str(data.get("apiKey") or "").strip()
                if len(k) > 10:
                    return k
        except Exception:
            pass
    return ""


def get_default_voice() -> str:
    return "capy:male"


def get_available_voices() -> list[dict]:
    voices = list(CAPY_VOICES)
    if get_gemini_api_key():
        voices.extend(GEMINI_VOICES)
    voices.extend(VACHANA_VOICES)
    voices.extend(EDGE_VOICES)
    return voices


@dataclass
class SpeechSegment:
    text: str
    emotion: str = "neutral"
    rate_delta: int = 0
    pitch_delta: int = 0
    volume_delta: int = 0
    v_speed: float = 0.96
    v_noise: float = 0.72
    v_noise_w: float = 0.85
    pause_ms: int = 200


def _detect_emotion(raw_seg: str) -> str:
    chars = set(raw_seg)
    if chars & _WARN_EMOJIS or any(w in raw_seg for w in ("ผิดพลาด", "ระวัง", "ล้มเหลว", "อันตราย", "เตือน", "ไม่สำเร็จ", "ติดขัด")):
        return "cautious"
    if chars & _CURIOUS_EMOJIS or "?" in raw_seg or any(w in raw_seg for w in ("ไหม", "หรือเปล่า", "เหรอ", "ดีคะ", "ดีครับ")):
        return "curious"
    if chars & _POS_EMOJIS or "!" in raw_seg or any(w in raw_seg for w in ("สำเร็จ", "เรียบร้อย", "ยอดเยี่ยม", "ยินดี", "ดีมาก", "พร้อมใช้งาน", "ปกติ")):
        return "positive"
    return "neutral"


def _digits_to_thai(s: str) -> str:
    return " ".join(_DIGIT_WORDS.get(c, c) for c in s if c in _DIGIT_WORDS)


def _expand_thai_abbreviations(text: str) -> str:
    """Expand Thai abbreviations, dates, times, phone numbers, and numeric expressions cleanly."""
    t = text.translate(_THAI_DIGITS_TRANS)
    t = re.sub(r"[\u200b-\u200d\ufeff]", "", t)

    def _phone_repl(m: re.Match) -> str:
        groups = [g for g in re.split(r"[- ]+", m.group(0)) if g]
        return ", ".join(_digits_to_thai(g) for g in groups)

    t = re.sub(r"(?<!\d)0\d{1,2}[- ]\d{3,4}[- ]\d{4}(?!\d)", _phone_repl, t)
    t = re.sub(r"(?<!\d)0[2689]\d{8}(?!\d)", lambda m: _digits_to_thai(m.group(0)), t)

    def _time_repl(m: re.Match) -> str:
        h = int(m.group(1))
        mi = int(m.group(2))
        sec = int(m.group(3)) if len(m.groups()) >= 3 and m.group(3) is not None else None
        if h > 24 or mi > 59 or (sec is not None and sec > 59):
            return m.group(0)
        out = f"{h} นาฬิกา"
        if mi > 0:
            out += f" {mi} นาที"
        if sec is not None and sec > 0:
            out += f" {sec} วินาที"
        return out

    t = re.sub(r"(?<!\d)(\d{1,2})[:.](\d{2})\s*น\.", _time_repl, t)
    t = re.sub(r"(?<!\d)(\d{1,2})\s*น\.", lambda m: f"{int(m.group(1))} นาฬิกา" if int(m.group(1)) <= 24 else m.group(0), t)
    t = re.sub(r"(?<!\d)(\d{1,2}):(\d{2})(?::(\d{2}))?(?!\d)", _time_repl, t)

    def _dmy_repl(m: re.Match) -> str:
        d, mo, y = int(m.group(1)), int(m.group(2)), int(m.group(3))
        if 1 <= d <= 31 and 1 <= mo <= 12:
            return f"{d} {_THAI_MONTHS[mo]} {y}"
        return m.group(0)

    def _ymd_repl(m: re.Match) -> str:
        y, mo, d = int(m.group(1)), int(m.group(2)), int(m.group(3))
        if 1900 <= y <= 2600 and 1 <= mo <= 12 and 1 <= d <= 31:
            return f"{d} {_THAI_MONTHS[mo]} {y}"
        return m.group(0)

    t = re.sub(r"(?<!\d)(\d{1,2})/(\d{1,2})/(\d{4})(?!\d)", _dmy_repl, t)
    t = re.sub(r"(?<!\d)(\d{4})-(\d{1,2})-(\d{1,2})(?!\d)", _ymd_repl, t)

    for abbr, full in _THAI_ABBR_MONTHS:
        t = t.replace(abbr, f" {full} ")
    t = t.replace("กรุงเทพฯ", "กรุงเทพมหานคร")
    t = t.replace("ฯลฯ", " และอื่นๆ ")
    t = re.sub(r"พ\.ร\.บ\.", " พระราชบัญญัติ ", t)
    t = re.sub(r"พ\.ศ\.", " พุทธศักราช ", t)
    t = re.sub(r"ค\.ศ\.", " คริสต์ศักราช ", t)
    t = re.sub(r"รพ\.", " โรงพยาบาล", t)
    t = re.sub(r"ครม\.", " คณะรัฐมนตรี ", t)
    t = re.sub(r"กฟน\.", " การไฟฟ้านครหลวง ", t)
    t = re.sub(r"กฟภ\.", " การไฟฟ้าส่วนภูมิภาค ", t)
    t = re.sub(r"ตร\.ม\.", " ตารางเมตร ", t)
    t = re.sub(r"ลบ\.ม\.", " ลูกบาศก์เมตร ", t)
    t = re.sub(r"(\d+(?:\.\d+)?)\s*ชม\.", r"\1 ชั่วโมง ", t)
    t = re.sub(r"(?<=\s)ชม\.", " ชั่วโมง ", t)
    t = re.sub(r"(\d+(?:\.\d+)?)\s*กม\.", r"\1 กิโลเมตร ", t)
    t = re.sub(r"(\d+(?:\.\d+)?)\s*ซม\.", r"\1 เซนติเมตร ", t)
    t = re.sub(r"(\d+(?:\.\d+)?)\s*มม\.", r"\1 มิลลิเมตร ", t)
    t = re.sub(r"(\d+(?:\.\d+)?)\s*มล\.", r"\1 มิลลิลิตร ", t)
    t = re.sub(r"(\d+(?:\.\d+)?)\s*กก\.", r"\1 กิโลกรัม ", t)
    t = re.sub(r"(\d+(?:\.\d+)?)\s*ม\.", r"\1 เมตร ", t)
    t = re.sub(r"(\d+(?:\.\d+)?)\s*ก\.", r"\1 กรัม ", t)
    t = re.sub(r"(?:^|(?<=\s))จ\.(?=[ก-๙])", "จังหวัด", t)
    t = re.sub(r"(?:^|(?<=\s))อ\.(?=[ก-๙])", "อำเภอ", t)
    t = re.sub(r"(?:^|(?<=\s))ต\.(?=[ก-๙])", "ตำบล", t)
    t = re.sub(r"(?:^|(?<=\s))ถ\.(?=[ก-๙])", "ถนน", t)
    t = re.sub(r"(?:^|(?<=\s))ซ\.(?=[ก-๙])", "ซอย", t)

    t = re.sub(r"\bv(\d+)\.(\d+)(?:\.(\d+))?\b", lambda m: "เวอร์ชัน " + " จุด ".join(g for g in m.groups() if g is not None), t, flags=re.IGNORECASE)
    t = re.sub(r"(?<!\d)(\d+)\.(\d+)\.(\d+)(?!\d)", r"\1 จุด \2 จุด \3", t)
    t = re.sub(r"(?<![A-Za-z0-9ก-๙])-(\d[\d,]*(?:\.\d+)?)", r"ลบ\1", t)
    t = re.sub(r"(?<!\d)(\d+(?:\.\d+)?)\s*[-–—]\s*(\d+(?:\.\d+)?)(?!\d)", r"\1 ถึง \2", t)
    t = re.sub(r"(?<!\d)(\d+)\s*/\s*(\d+)(?!\d)", r"\1 ทับ \2", t)
    return t


def _numbers_to_thai(text: str) -> str:
    """Convert Arabic numbers (including decimals) into spoken Thai words."""
    def _repl(m: re.Match) -> str:
        raw = m.group(0).replace(",", "")
        try:
            if "." in raw:
                whole, frac = raw.split(".", 1)
                w_word = num_to_thaiword(int(whole)) if whole else "ศูนย์"
                f_word = "".join(_DIGIT_WORDS.get(c, c) for c in frac)
                return f"{w_word}จุด{f_word}"
            return num_to_thaiword(int(raw))
        except Exception:
            return raw

    return re.sub(r"(?<!\d)\d[\d,]*(?:\.\d+)?(?!\d)", _repl, text)


def _spell_acronym_thai(m: re.Match) -> str:
    word = m.group(0)
    if word.isupper() and 2 <= len(word) <= 6:
        return " ".join(_ENG_LETTER_THAI.get(c, c) for c in word)
    return " "


def prepare_spoken_text(raw_text: str, thai_only_phonetic: bool = False) -> str:
    """Normalize markdown/tech terms & soften phrasing into clear, accurate spoken Thai."""
    t = str(raw_text or "")
    reg = _register()
    persona = _PERSONA_CTX.get() or {}
    self_word = persona.get("selfPronoun") or "ฉัน"
    for pattern, repl in _MARKDOWN_PRE_STRIP:
        t = re.sub(pattern, repl.replace("{CODE_PHRASE}", _CODE_PHRASE[reg]), t)

    lines = t.splitlines()
    out_lines: list[str] = []
    bullet_idx = 0
    for line in lines:
        s = line.strip()
        if re.match(r"^(?:[-*•]|\d+\.)\s+", s):
            cleaned_item = re.sub(r"^(?:[-*•]|\d+\.)\s+", "", s)
            if bullet_idx == 0:
                out_lines.append(f"{_BULLET_INTRO[reg][0]}{cleaned_item}")
            elif bullet_idx == 1:
                out_lines.append(f"{_BULLET_INTRO[reg][1]}{cleaned_item}")
            else:
                out_lines.append(f"และ {cleaned_item}")
            bullet_idx += 1
        else:
            bullet_idx = 0
            out_lines.append(line)
    t = "\n".join(out_lines)

    t = _expand_thai_abbreviations(t)
    for pattern, repl in _SPOKEN_REPLACEMENTS:
        flags = re.IGNORECASE if pattern.startswith(r"\b") or "°" in pattern or "%" in pattern else 0
        t = re.sub(pattern, repl, t, flags=flags)

    if reg == "butler":
        for pattern, repl in _CONVERSATIONAL_SOFTENERS:
            t = re.sub(pattern, repl, t)
    else:
        labels = _CASUAL_LABELS if reg == "casual" else _NEUTRAL_LABELS
        for pattern, repl in labels:
            t = re.sub(pattern, repl.replace("{SELF}", self_word), t)

    t = re.sub(r"(ครับ|ขอรับ)(?:\s+\1)+", r"\1", t)
    t = re.sub(r"([ก-๙])\s+ๆ", r"\1ๆ", t)

    t = re.sub(r"[*_~`#>|]", " ", t)
    t = re.sub(r"(?<!\d):|:(?!\d)", ", ", t)
    t = re.sub(r"\s+(แต่ว่า|ส่วน|นอกจากนี้|สรุปคือ|อย่างไรก็ตาม)\s+", r", \1 ", t)
    if thai_only_phonetic:
        for pattern, repl in _VACHANA_ENG_TERMS:
            t = re.sub(pattern, f" {repl} ", t, flags=re.IGNORECASE)
        for src_w, dst_w in _VACHANA_PHONETIC_FIXES:
            t = t.replace(src_w, dst_w)
        t = _numbers_to_thai(t)
        t = re.sub(r"\b[A-Za-z]{2,}\b", _spell_acronym_thai, t)
        t = re.sub(r"(?<![ก-๙])[A-Za-z](?![ก-๙])", " ", t)
    t = re.sub(r"[ \t]+", " ", t)
    t = re.sub(r"\n{3,}", "\n\n", t)
    return t.strip()


def segment_with_prosody(
    text: str,
    style: str = "natural",
    thai_only_phonetic: bool = False,
    speed: float = 1.0,
) -> list[SpeechSegment]:
    """Split text into expressive spoken segments with dynamic prosody & tight natural pauses."""
    prepared = prepare_spoken_text(text, thai_only_phonetic=thai_only_phonetic)
    if not prepared:
        return []

    spd = max(0.75, min(1.60, float(speed or 1.0)))
    preset = STYLE_PRESETS.get(style, STYLE_PRESETS["natural"])
    raw_parts = re.split(r"(?<=[.!?\n])\s+|\n+", prepared)

    merged: list[str] = []
    buf = ""
    for part in raw_parts:
        p = part.strip()
        if not p:
            continue
        if len(buf) + len(p) < 130 and not buf.endswith(("!", "?", "...")):
            buf = f"{buf} {p}".strip()
        else:
            if buf:
                merged.append(buf)
            buf = p
    if buf:
        merged.append(buf)

    while len(merged) > 16:
        merged[-2] = f"{merged[-2]} {merged[-1]}".strip()
        merged.pop()

    segments: list[SpeechSegment] = []
    total = len(merged)
    rate_shift = round((spd - 1.0) * 75)
    for idx, raw_seg in enumerate(merged):
        emotion = _detect_emotion(raw_seg)
        clean_seg = _EMOJI_RE.sub("", raw_seg)
        clean_seg = re.sub(r"\s+", " ", clean_seg).strip(" ,")
        if not clean_seg or not re.search(r"[\wก-๙]", clean_seg):
            continue

        rate_d = preset["rate"] + rate_shift
        pitch_d = preset["pitch"]
        vol_d = preset["volume"]
        v_speed = preset["v_speed"]
        v_noise = preset["v_noise"]
        v_noise_w = preset["v_noise_w"]
        pause_ms = 100

        if idx == 0 and _GREETING_RE.search(clean_seg):
            pitch_d += 1
            v_noise += 0.02
        if emotion == "positive":
            pitch_d += 1
            rate_d += 2
            vol_d += 1
            v_speed += 0.02
            v_noise += 0.02
            pause_ms = 110
        elif emotion == "cautious":
            pitch_d -= 1
            rate_d -= 4
            v_speed -= 0.03
            v_noise -= 0.02
            pause_ms = 140
        elif emotion == "curious":
            pitch_d += 2
            v_noise_w += 0.02
            pause_ms = 120

        if idx == total - 1 and _SOFT_ENDING_RE.search(clean_seg):
            rate_d -= 1
            pitch_d -= 1
            vol_d -= 1
            v_speed -= 0.01
            pause_ms = 0
        elif idx == total - 1:
            pause_ms = 0
        elif "..." in raw_seg:
            pause_ms = 180

        segments.append(
            SpeechSegment(
                text=clean_seg,
                emotion=emotion,
                rate_delta=max(-25, min(60, rate_d)),
                pitch_delta=max(-12, min(12, pitch_d)),
                volume_delta=max(-15, min(15, vol_d)),
                v_speed=max(0.85, min(1.30, v_speed)),
                v_noise=max(0.45, min(0.80, v_noise)),
                v_noise_w=max(0.55, min(0.88, v_noise_w)),
                pause_ms=pause_ms,
            )
        )
    return segments


def _load_vachana_voice(voice_name: str) -> Voice:
    if voice_name in _VACHANA_CACHE:
        return _VACHANA_CACHE[voice_name]
    os.makedirs(VOICES_DIR, exist_ok=True)
    model_path = os.path.join(VOICES_DIR, f"{voice_name}.onnx")
    config_path = os.path.join(VOICES_DIR, "speaker_config.json")
    if not os.path.exists(model_path):
        download_voice(
            f"https://huggingface.co/VIZINTZOR/VachanaTTS/resolve/main/voices/{voice_name}.onnx",
            model_path,
        )
    if not os.path.exists(config_path):
        download_voice(
            "https://huggingface.co/VIZINTZOR/VachanaTTS/resolve/main/speaker_config.json",
            config_path,
        )
    v = Voice.load(model_path, config_path)
    _VACHANA_CACHE[voice_name] = v
    return v


def _vachana_synth_wav(voice_name: str, seg: SpeechSegment) -> str:
    syn_cfg = SpeechConfig(
        volume=1.0,
        length_scale=1.0 / seg.v_speed,
        noise_scale=seg.v_noise,
        noise_w_scale=seg.v_noise_w,
    )
    with tempfile.NamedTemporaryFile(delete=False, suffix=".wav") as tf:
        wav_path = tf.name
    with _VACHANA_THREAD_LOCK:
        v = _load_vachana_voice(voice_name)
        with wave.open(wav_path, "wb") as wf:
            v.synthesize_wav(seg.text, wf, syn_cfg)
    return wav_path


def _build_atempo_filters(tempo: float) -> list[str]:
    """Build FFmpeg atempo filter chain supporting any speed multiplier safely."""
    t = max(0.5, min(2.5, float(tempo)))
    if abs(t - 1.0) <= 0.01:
        return []
    filters = []
    while t > 2.0:
        filters.append("atempo=2.0")
        t /= 2.0
    while t < 0.5:
        filters.append("atempo=0.5")
        t /= 0.5
    if abs(t - 1.0) > 0.01:
        filters.append(f"atempo={t:.3f}")
    return filters


def _master_and_concat_mp3(
    part_files: list[tuple[str, int]],
    pitch_scale: float = 1.0,
    warm_male: bool = False,
    tempo: float = 1.0,
    trim_silence: bool = True,
    gain_db: float = 0.0,
) -> bytes:
    """Concatenate segment audio files with tight pauses, tempo scaling, and crisp vocal mastering."""
    if not part_files:
        return b""

    with tempfile.NamedTemporaryFile(delete=False, suffix=".mp3") as out_f:
        out_path = out_f.name

    try:
        cmd = ["/usr/bin/ffmpeg", "-y", "-nostdin", "-loglevel", "error"]
        filter_inputs = []
        input_idx = 0

        for path, pause_ms in part_files:
            cmd.extend(["-i", path])
            sil = (
                "silenceremove=start_periods=1:start_duration=0:start_threshold=-50dB"
                ":stop_periods=-1:stop_duration=0.18:stop_threshold=-50dB,"
                if trim_silence else ""
            )
            filter_inputs.append(f"[{input_idx}:a]{sil}aresample=24000,aformat=sample_fmts=fltp:channel_layouts=mono[s{input_idx}]")
            input_idx += 1
            if pause_ms > 0:
                dur = pause_ms / 1000.0
                cmd.extend(["-f", "lavfi", "-t", f"{dur:.3f}", "-i", "anullsrc=r=24000:cl=mono"])
                filter_inputs.append(f"[{input_idx}:a]aformat=sample_fmts=fltp:channel_layouts=mono[s{input_idx}]")
                input_idx += 1

        concat_refs = "".join(f"[s{i}]" for i in range(input_idx))
        safe_tempo = max(0.65, min(2.0, float(tempo or 1.0)))
        if pitch_scale < 0.995:
            speed_pitch_filter = (
                f"rubberband=tempo={safe_tempo:.3f}:pitch={pitch_scale:.3f}:formant=preserved"
                ":pitchq=quality:transients=crisp:detector=compound:window=standard,"
            )
        else:
            at_filters = _build_atempo_filters(safe_tempo)
            speed_pitch_filter = (",".join(at_filters) + ",") if at_filters else ""

        gain_filter = f"volume={gain_db:.1f}dB," if abs(gain_db) > 0.05 else ""
        if warm_male:
            master_chain = (
                f"{concat_refs}concat=n={input_idx}:v=0:a=1,"
                f"{speed_pitch_filter}"
                f"{gain_filter}"
                "highpass=f=80,"
                "equalizer=f=145:t=q:w=1.2:g=0.8,"
                "equalizer=f=320:t=q:w=1.2:g=-1.0,"
                "equalizer=f=2800:t=q:w=1.2:g=2.0,"
                "equalizer=f=5200:t=q:w=1.2:g=1.0,"
                "acompressor=threshold=-18dB:ratio=2.4:attack=10:release=140:makeup=2.4,"
                "alimiter=limit=0.92,"
                "afade=t=in:st=0:d=0.012[outa]"
            )
        else:
            master_chain = (
                f"{concat_refs}concat=n={input_idx}:v=0:a=1,"
                f"{speed_pitch_filter}"
                f"{gain_filter}"
                "highpass=f=85,"
                "equalizer=f=220:t=q:w=1.2:g=-0.8,"
                "equalizer=f=2800:t=q:w=1.2:g=2.0,"
                "equalizer=f=5200:t=q:w=1.3:g=1.2,"
                "acompressor=threshold=-18dB:ratio=2.4:attack=10:release=140:makeup=2.4,"
                "alimiter=limit=0.92,"
                "afade=t=in:st=0:d=0.012[outa]"
            )
        filter_complex = ";".join(filter_inputs) + ";" + master_chain

        cmd.extend([
            "-filter_complex", filter_complex,
            "-map", "[outa]",
            "-c:a", "libmp3lame",
            "-b:a", "128k",
            out_path,
        ])

        proc = subprocess.run(cmd, capture_output=True, timeout=35)
        if proc.returncode != 0:
            raise RuntimeError(proc.stderr.decode("utf-8", errors="replace").strip() or "ffmpeg mastering failed")

        with open(out_path, "rb") as f:
            return f.read()
    finally:
        if os.path.exists(out_path):
            try:
                os.remove(out_path)
            except OSError:
                pass


def _gemini_style_prompt(base: str) -> str:
    """Swap the hardcoded 'butler' voice direction for one matching the active persona."""
    persona = _PERSONA_CTX.get()
    if not persona or persona["register"] == "butler":
        return base
    gender_word = {"female": "female", "neutral": "natural"}.get(persona.get("gender"), "male")
    if persona["register"] == "casual":
        desc = (f"casual, blunt, teasing close-friend {gender_word} Thai voice "
                "(informal slangy banter, gruff and a little sassy, never formal or servile)")
    else:
        who = persona.get("shortTitle") or persona.get("name") or "assistant"
        desc = f"natural, friendly {gender_word} Thai voice fitting the character '{who}'"
    out = re.sub(r"(?:respectful\s+)?male Thai butler voice", desc, base)
    out = re.sub(r"\brespectful,\s*", "", out)
    return out


async def _synth_gemini_tts(text: str, voice_name: str, style: str, speed: float = 1.0) -> bytes:
    api_key = get_gemini_api_key()
    if not api_key:
        raise RuntimeError("GEMINI_API_KEY not configured")

    spoken = prepare_spoken_text(text, thai_only_phonetic=False)
    preset = STYLE_PRESETS.get(style, STYLE_PRESETS["natural"])
    spd = max(0.75, min(1.60, float(speed or 1.0)))
    tempo = preset.get("atempo", 1.15) * spd
    prompt = f"{_gemini_style_prompt(preset['gemini_prompt'])} Do not read symbols or formatting characters aloud.\n\nRead this aloud naturally and briskly:\n{spoken}"

    url = f"https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash-preview-tts:generateContent?key={api_key}"
    payload = {
        "contents": [{"parts": [{"text": prompt}]}],
        "generationConfig": {
            "responseModalities": ["AUDIO"],
            "speechConfig": {
                "voiceConfig": {
                    "prebuiltVoiceConfig": {"voiceName": voice_name}
                }
            },
        },
    }

    async with aiohttp.ClientSession(timeout=aiohttp.ClientTimeout(total=25)) as session:
        async with session.post(url, json=payload) as resp:
            if resp.status != 200:
                err_txt = await resp.text()
                raise RuntimeError(f"Gemini TTS HTTP {resp.status}: {err_txt[:200]}")
            data = await resp.json()

    parts = data.get("candidates", [{}])[0].get("content", {}).get("parts", [])
    inline = next((p.get("inlineData") for p in parts if p.get("inlineData")), None)
    if not inline or not inline.get("data"):
        raise RuntimeError("Gemini TTS returned no audio data")

    raw_audio = base64.b64decode(inline["data"])
    mime = (inline.get("mimeType") or "").lower()

    # Gemini TTS returns raw PCM L16 24kHz mono unless wrapped
    with tempfile.NamedTemporaryFile(delete=False, suffix=".wav") as wf_tmp:
        wav_path = wf_tmp.name
    try:
        if "wav" in mime:
            with open(wav_path, "wb") as f:
                f.write(raw_audio)
        else:
            with wave.open(wav_path, "wb") as wf:
                wf.setnchannels(1)
                wf.setsampwidth(2)
                wf.setframerate(24000)
                wf.writeframes(raw_audio)
        is_male_gemini = voice_name in ("Charon", "Orus", "Puck", "Fenrir")
        return await asyncio.to_thread(_master_and_concat_mp3, [(wav_path, 0)], 1.0, is_male_gemini, tempo, True)
    finally:
        if os.path.exists(wav_path):
            try:
                os.remove(wav_path)
            except OSError:
                pass


async def _synth_vachana_tts(text: str, voice_name: str, style: str, speed: float = 1.0) -> bytes:
    segments = segment_with_prosody(text, style=style, thai_only_phonetic=True, speed=speed)
    if not segments:
        # Pure English / symbol snippet stripped by thai_only_phonetic -> fallback to Edge multilingual voice
        if re.search(r"[A-Za-z0-9]", text or ""):
            fb = MALE_FALLBACK_EDGE_VOICE if "_m_" in voice_name else FALLBACK_EDGE_VOICE
            return await _synth_edge_tts(text, fb, style, speed=speed)
        return b""

    preset = STYLE_PRESETS.get(style, STYLE_PRESETS["natural"])
    spd = max(0.75, min(1.60, float(speed or 1.0)))
    tempo = preset.get("atempo", 1.15) * spd
    is_male = "_m_" in voice_name
    pitch_scale = 0.94 if voice_name == "th_m_1" else (0.97 if voice_name == "th_m_2" else 1.0)
    wav_files: list[tuple[str, int]] = []
    try:
        for seg in segments:
            wav_path = await asyncio.to_thread(_vachana_synth_wav, voice_name, seg)
            wav_files.append((wav_path, seg.pause_ms))
        return await asyncio.to_thread(_master_and_concat_mp3, wav_files, pitch_scale, is_male, tempo, True)
    finally:
        for path, _ in wav_files:
            if os.path.exists(path):
                try:
                    os.remove(path)
                except OSError:
                    pass


def _capy_synth_wav(text: str, voice_name: str) -> str:
    """Run the vendored Capy Nano TTS (Node, CPU) and return a temp wav path ('' when nothing to read)."""
    with tempfile.NamedTemporaryFile(delete=False, suffix=".wav") as tf:
        wav_path = tf.name
    cmd = [
        "/usr/bin/nice", "-n", "10", CAPY_NODE, os.path.join(CAPY_DIR, "cli.js"), "-", wav_path,
        "--voice", voice_name, "--speed", f"{CAPY_ENGINE_SPEED:.2f}",
    ]
    proc = subprocess.run(cmd, input=text.encode("utf-8"), capture_output=True, timeout=60)
    if proc.returncode != 0 or not os.path.getsize(wav_path):
        try:
            os.remove(wav_path)
        except OSError:
            pass
        err = proc.stderr.decode("utf-8", errors="replace").strip()
        if "nothing to read" in err:
            return ""
        raise RuntimeError(err or f"capy exited {proc.returncode}")
    return wav_path


async def _synth_capy_tts(text: str, voice_name: str, style: str, speed: float = 1.0) -> bytes:
    voice_name = voice_name if voice_name in ("male", "female") else "male"
    try:
        # Capy normalizes numbers/English itself, so skip the Vachana phonetic rewriting
        wav_path = await asyncio.to_thread(_capy_synth_wav, prepare_spoken_text(text, thai_only_phonetic=False), voice_name)
        if not wav_path:
            return b""
        try:
            return await asyncio.to_thread(
                _master_and_concat_mp3, [(wav_path, 0)], 1.0, voice_name == "male", speed, True, CAPY_GAIN_DB
            )
        finally:
            try:
                os.remove(wav_path)
            except OSError:
                pass
    except Exception:
        # Seamless fallback to Vachana if Capy fails for any reason
        fb = "th_m_1" if voice_name == "male" else "th_f_1"
        return await _synth_vachana_tts(text, fb, style, speed=speed)


def _fmt_pct(val: int) -> str:
    return f"+{val}%" if val >= 0 else f"{val}%"


def _fmt_hz(val: int) -> str:
    return f"+{val}Hz" if val >= 0 else f"{val}Hz"


async def _synth_edge_one(text: str, voice: str, rate: str, pitch: str, volume: str) -> bytes:
    comm = edge_tts.Communicate(text=text, voice=voice, rate=rate, pitch=pitch, volume=volume)
    chunks: list[bytes] = []
    async for chunk in comm.stream():
        if chunk["type"] == "audio":
            chunks.append(chunk["data"])
    return b"".join(chunks)


async def _synth_edge_resilient(seg: SpeechSegment, voice: str) -> bytes:
    try:
        return await _synth_edge_one(seg.text, voice, _fmt_pct(seg.rate_delta), _fmt_hz(seg.pitch_delta), _fmt_pct(seg.volume_delta))
    except Exception:
        pass
    try:
        return await _synth_edge_one(seg.text, voice, _fmt_pct(seg.rate_delta), "+0Hz", "+0%")
    except Exception:
        pass
    try:
        return await _synth_edge_one(seg.text, voice, "+0%", "+0Hz", "+0%")
    except Exception:
        pass
    fb = MALE_FALLBACK_EDGE_VOICE if "Niwat" in voice or "Andrew" in voice or "Brian" in voice else FALLBACK_EDGE_VOICE
    return await _synth_edge_one(seg.text, fb, _fmt_pct(seg.rate_delta), _fmt_hz(seg.pitch_delta), _fmt_pct(seg.volume_delta))


async def _synth_edge_tts(text: str, voice: str, style: str, speed: float = 1.0) -> bytes:
    segments = segment_with_prosody(text, style=style, thai_only_phonetic=False, speed=speed)
    if not segments:
        return b""

    sem = asyncio.Semaphore(2)

    async def _run(seg: SpeechSegment) -> bytes:
        async with sem:
            return await _synth_edge_resilient(seg, voice)

    audio_chunks = await asyncio.gather(*[_run(seg) for seg in segments])
    tmp_files: list[tuple[str, int]] = []
    try:
        for seg, data in zip(segments, audio_chunks):
            if not data:
                continue
            with tempfile.NamedTemporaryFile(delete=False, suffix=".mp3") as tf:
                tf.write(data)
                tmp_files.append((tf.name, seg.pause_ms))
        if not tmp_files:
            return b""
        is_male_edge = any(k in voice for k in ("Niwat", "Andrew", "Brian"))
        return await asyncio.to_thread(_master_and_concat_mp3, tmp_files, 1.0, is_male_edge, 1.0, True)
    finally:
        for path, _ in tmp_files:
            if os.path.exists(path):
                try:
                    os.remove(path)
                except OSError:
                    pass


async def synthesize_expressive_mp3(
    text: str,
    voice: str = "",
    style: str = "natural",
    mode: str = "full",
    context_text: str = "",
    speed: float = 1.0,
    persona: dict | None = None,
) -> bytes:
    """Synthesize expressive, brisk, clear spoken MP3 audio using the selected tier.

    `persona` = active assistant persona (dashboard-supplied). When omitted we read the
    active persona from personas.json so every caller speaks as whoever is currently selected.
    """
    _PERSONA_CTX.set(normalize_persona(persona) or load_active_persona())
    chosen = (voice or "").strip() or get_default_voice()
    spoken_input = (text or "").strip()
    spd = max(0.75, min(1.60, float(speed or 1.0)))

    norm_mode = "medium" if mode == "smart" else str(mode or "full").strip().lower()
    if norm_mode in _BRIEF_PROFILES:
        brief_source = (context_text or spoken_input).strip()
        if len(brief_source) > _BRIEF_PROFILES[norm_mode]["min_source_len"]:
            spoken_input = await summarize_for_speech(brief_source, fallback_text=spoken_input, mode=norm_mode)

    if chosen.startswith("gemini:"):
        g_voice = chosen.split(":", 1)[1] or "Charon"
        try:
            return await _synth_gemini_tts(spoken_input, g_voice, style, speed=spd)
        except Exception:
            # Seamless fallback to local VachanaTTS if Gemini API fails
            return await _synth_vachana_tts(spoken_input, "th_m_1", style, speed=spd)

    if chosen.startswith("capy:"):
        c_voice = chosen.split(":", 1)[1] or "male"
        return await _synth_capy_tts(spoken_input, c_voice, style, speed=spd)

    if chosen.startswith("vachana:"):
        v_voice = chosen.split(":", 1)[1] or "th_m_1"
        return await _synth_vachana_tts(spoken_input, v_voice, style, speed=spd)

    # Edge Neural TTS (with automatic fallback for retired voices)
    return await _synth_edge_tts(spoken_input, chosen, style, speed=spd)
