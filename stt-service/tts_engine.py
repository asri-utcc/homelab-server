#!/usr/bin/env python3
"""Multi-tier Expressive Neural TTS engine:
1. Google Gemini 2.5 Flash TTS (Studio human-like emotional Thai, if GEMINI_API_KEY is set)
2. VachanaTTS (Local Thai VITS ONNX on CPU, 100% free & offline, 0.6s latency)
3. Microsoft Edge Neural TTS (Multilingual fallback)
"""

import asyncio
import base64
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

STYLE_PRESETS = {
    "natural": {
        "rate": -6, "pitch": -3, "volume": 0,
        "v_speed": 0.92, "v_noise": 0.60, "v_noise_w": 0.74,
        "gemini_prompt": "Speak in a deep, warm, resonant, calm, and composed Thai male butler voice with natural conversational phrasing, unhurried steady pacing, and dignified clarity.",
    },
    "warm": {
        "rate": -9, "pitch": -3, "volume": -2,
        "v_speed": 0.89, "v_noise": 0.64, "v_noise_w": 0.78,
        "gemini_prompt": "Speak in a deeply warm, soft, soothing, and intimate Thai tone, unhurried with gentle pauses and comforting emotional warmth.",
    },
    "cheerful": {
        "rate": -1, "pitch": 3, "volume": 2,
        "v_speed": 1.01, "v_noise": 0.76, "v_noise_w": 0.90,
        "gemini_prompt": "Speak in lively, bright, cheerful, and friendly conversational Thai with genuine enthusiasm and expressive upward inflection.",
    },
    "calm": {
        "rate": -7, "pitch": -4, "volume": 0,
        "v_speed": 0.90, "v_noise": 0.58, "v_noise_w": 0.72,
        "gemini_prompt": "Speak in a deeply calm, composed, reassuring, low-pitched Thai male voice with unhurried rhythm, gentle warmth, and clear articulation.",
    },
}

# Tech & unit normalizations for smooth Thai spoken output
_SPOKEN_REPLACEMENTS = [
    (r"```[\s\S]*?```", " ดูโค้ดบนหน้าจอได้เลยขอรับ "),
    (r"\[([^\]]+)\]\((?:https?|file)://[^)]+\)", r"\1"),
    (r"https?://\S+", " "),
    (r"file://\S+", " "),
    (r"#L\d+(?:-L?\d+)?\b", " "),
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

# Conversational Thai phrasing softener: makes stiff reports sound warm and human
_CONVERSATIONAL_SOFTENERS = [
    (r"ดำเนินการเสร็จสิ้น", "ดำเนินการเรียบร้อยแล้วขอรับ"),
    (r"เสร็จสิ้นแล้ว", "เรียบร้อยแล้วขอรับ"),
    (r"เสร็จสิ้น", "เรียบร้อยแล้วครับ"),
    (r"ไม่พบข้อมูล", "ไม่พบข้อมูลครับ"),
    (r"เกิดข้อผิดพลาด", "พบข้อขัดข้องเล็กน้อยครับ"),
    (r"สถานะปกติ", "สถานะปกติดีทุกประการขอรับ"),
    (r"คำแนะนำ\s*:", "บ่าวขอเรียนแนะนำดังนี้ครับ,"),
    (r"ข้อควรระวัง\s*:", "ข้อควรระวังครับ,"),
    (r"หมายเหตุ\s*:", "หมายเหตุเพิ่มเติมครับ,"),
    (r"สรุป\s*:", "โดยสรุปขอรับ,"),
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

    cache_key = hashlib.sha256(f"{tier}:{src}".encode("utf-8", errors="replace")).hexdigest()[:16]
    if cache_key in _BRIEF_CACHE:
        _BRIEF_CACHE.move_to_end(cache_key)
        return _BRIEF_CACHE[cache_key]

    prompt = (
        "คุณคือ 'วาฮิด (Wahid)' พ่อบ้านชายผู้สุขุม เยือกเย็น ซื่อสัตย์ภักดี ที่รายงานสรุปคำตอบให้นายท่านฟังทางเสียงอย่างเป็นระเบียบและเป็นธรรมชาติ\n"
        f"{profile['guide']}\n\n"
        "กติกาสำคัญ:\n"
        "- พูดเป็นภาษาไทยสุภาพแบบพ่อบ้านชาย สุขุม ชัดเจน เรียกผู้ใช้ว่า 'นายท่าน' แทนตัวเองว่า 'บ่าว' ลงท้าย 'ครับ' หรือ 'ขอรับ' และห้ามใช้คำว่า 'ค่ะ/คะ/นะคะ' โดยเด็ดขาด\n"
        "- ห้ามอ่านชื่อไฟล์ พาธไฟล์ URL ชื่อฟังก์ชัน โค้ด ตาราง หมายเลขบรรทัด หรือป้ายสถานะระบบ (เช่น Auto, Acc2, ตรวจแล้วผ่าน)\n"
        "- แปลงศัพท์เทคนิคหรือตัวเลขผลลัพธ์ให้เป็นภาษาพูดที่ฟังแล้วเข้าใจทันที โดยไม่ต้องใส่เครื่องหมายคำพูดครอบศัพท์\n"
        "- ห้ามใส่หัวข้อย่อย ดอกจัน เครื่องหมาย Markdown อัญประกาศ หรืออีโมจิ\n"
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
    return "gemini:Charon" if get_gemini_api_key() else "vachana:th_m_1"


def get_available_voices() -> list[dict]:
    voices = []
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


def _numbers_to_thai(text: str) -> str:
    """Convert Arabic numbers (including decimals) into spoken Thai words."""
    def _repl(m: re.Match) -> str:
        raw = m.group(0).replace(",", "")
        try:
            if "." in raw:
                whole, frac = raw.split(".", 1)
                w_word = num_to_thaiword(int(whole)) if whole else "ศูนย์"
                digit_map = {"0": "ศูนย์", "1": "หนึ่ง", "2": "สอง", "3": "สาม", "4": "สี่",
                             "5": "ห้า", "6": "หก", "7": "เจ็ด", "8": "แปด", "9": "เก้า"}
                f_word = " ".join(digit_map.get(c, c) for c in frac)
                return f"{w_word}จุด{f_word}"
            return num_to_thaiword(int(raw))
        except Exception:
            return raw

    return re.sub(r"\b\d[\d,]*(?:\.\d+)?\b", _repl, text)


def prepare_spoken_text(raw_text: str, thai_only_phonetic: bool = False) -> str:
    """Normalize markdown/tech terms & soften phrasing into warm, spoken Thai."""
    t = str(raw_text or "")
    for pattern, repl in _SPOKEN_REPLACEMENTS:
        flags = re.IGNORECASE if pattern.startswith(r"\b") or "°" in pattern or "%" in pattern else 0
        t = re.sub(pattern, repl, t, flags=flags)

    for pattern, repl in _CONVERSATIONAL_SOFTENERS:
        t = re.sub(pattern, repl, t)

    # Turn bullet/numbered list items into natural spoken transitions
    lines = t.splitlines()
    out_lines: list[str] = []
    bullet_idx = 0
    for line in lines:
        s = line.strip()
        if re.match(r"^(?:[-*•]|\d+\.)\s+", s):
            cleaned_item = re.sub(r"^(?:[-*•]|\d+\.)\s+", "", s)
            if bullet_idx == 0:
                out_lines.append(f"ประการแรกครับ, {cleaned_item}")
            elif bullet_idx == 1:
                out_lines.append(f"ประการถัดมาครับ, {cleaned_item}")
            else:
                out_lines.append(f"และ {cleaned_item}")
            bullet_idx += 1
        else:
            bullet_idx = 0
            out_lines.append(line)
    t = "\n".join(out_lines)

    # Strip markdown decorators but preserve ! ? ... and newlines
    t = re.sub(r"[*_~`#>|]", " ", t)
    t = re.sub(r"(?<!\d):|:(?!\d)", ", ", t)
    t = re.sub(r"\s+(แต่ว่า|ส่วน|นอกจากนี้|สรุปคือ|อย่างไรก็ตาม)\s+", r", \1 ", t)
    if thai_only_phonetic:
        t = _numbers_to_thai(t)
        # Strip stray Latin words that a pure Thai VITS model cannot pronounce
        t = re.sub(r"\b[A-Za-z]{2,}\b", " ", t)
    t = re.sub(r"[ \t]+", " ", t)
    t = re.sub(r"\n{3,}", "\n\n", t)
    return t.strip()


def segment_with_prosody(text: str, style: str = "natural", thai_only_phonetic: bool = False) -> list[SpeechSegment]:
    """Split text into expressive spoken segments with dynamic prosody & pauses."""
    prepared = prepare_spoken_text(text, thai_only_phonetic=thai_only_phonetic)
    if not prepared:
        return []

    preset = STYLE_PRESETS.get(style, STYLE_PRESETS["natural"])
    raw_parts = re.split(r"(?<=[.!?\n])\s+|\n+", prepared)

    merged: list[str] = []
    buf = ""
    for part in raw_parts:
        p = part.strip()
        if not p:
            continue
        if len(buf) + len(p) < 75 and not buf.endswith(("!", "?", "...")):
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
    for idx, raw_seg in enumerate(merged):
        emotion = _detect_emotion(raw_seg)
        clean_seg = _EMOJI_RE.sub("", raw_seg)
        clean_seg = re.sub(r"\s+", " ", clean_seg).strip(" ,")
        if not clean_seg or not re.search(r"[\wก-๙]", clean_seg):
            continue

        rate_d = preset["rate"]
        pitch_d = preset["pitch"]
        vol_d = preset["volume"]
        v_speed = preset["v_speed"]
        v_noise = preset["v_noise"]
        v_noise_w = preset["v_noise_w"]
        pause_ms = 220

        if idx == 0 and _GREETING_RE.search(clean_seg):
            pitch_d += 2
            rate_d -= 2
            v_speed -= 0.02
            v_noise += 0.03
        if emotion == "positive":
            pitch_d += 2
            rate_d += 2
            vol_d += 2
            v_speed += 0.03
            v_noise += 0.04
            pause_ms = 240
        elif emotion == "cautious":
            pitch_d -= 2
            rate_d -= 4
            v_speed -= 0.05
            v_noise -= 0.04
            pause_ms = 290
        elif emotion == "curious":
            pitch_d += 2
            rate_d -= 2
            v_noise_w += 0.04
            pause_ms = 260

        if idx == total - 1 and _SOFT_ENDING_RE.search(clean_seg):
            rate_d -= 3
            pitch_d -= 1
            vol_d -= 3
            v_speed -= 0.04
            pause_ms = 0
        elif idx == total - 1:
            pause_ms = 0
        elif "..." in raw_seg:
            pause_ms = 340

        segments.append(
            SpeechSegment(
                text=clean_seg,
                emotion=emotion,
                rate_delta=max(-25, min(25, rate_d)),
                pitch_delta=max(-12, min(12, pitch_d)),
                volume_delta=max(-15, min(15, vol_d)),
                v_speed=max(0.82, min(1.12, v_speed)),
                v_noise=max(0.50, min(0.88, v_noise)),
                v_noise_w=max(0.65, min(0.95, v_noise_w)),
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


def _master_and_concat_mp3(
    part_files: list[tuple[str, int]],
    pitch_scale: float = 1.0,
    warm_male: bool = False,
) -> bytes:
    """Concatenate segment audio files with natural pauses and warm studio mastering."""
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
            filter_inputs.append(f"[{input_idx}:a]aresample=24000,aformat=sample_fmts=fltp:channel_layouts=mono[s{input_idx}]")
            input_idx += 1
            if pause_ms > 0:
                dur = pause_ms / 1000.0
                cmd.extend(["-f", "lavfi", "-t", f"{dur:.3f}", "-i", "anullsrc=r=24000:cl=mono"])
                filter_inputs.append(f"[{input_idx}:a]aformat=sample_fmts=fltp:channel_layouts=mono[s{input_idx}]")
                input_idx += 1

        concat_refs = "".join(f"[s{i}]" for i in range(input_idx))
        pitch_filter = (
            f"rubberband=pitch={pitch_scale:.3f}:formant=preserved:pitchq=quality:transients=smooth:detector=soft:window=long,"
            if pitch_scale < 0.995
            else ""
        )
        if warm_male:
            master_chain = (
                f"{concat_refs}concat=n={input_idx}:v=0:a=1,"
                f"{pitch_filter}"
                "highpass=f=65,"
                "equalizer=f=135:t=q:w=1.1:g=2.8,"
                "equalizer=f=260:t=q:w=1.2:g=1.4,"
                "equalizer=f=3200:t=q:w=1.4:g=-2.5,"
                "equalizer=f=6500:t=q:w=1.1:g=-2.2,"
                "acompressor=threshold=-19dB:ratio=2.2:attack=20:release=200:makeup=2.0,"
                "alimiter=limit=0.95,"
                "afade=t=in:st=0:d=0.018[outa]"
            )
        else:
            master_chain = (
                f"{concat_refs}concat=n={input_idx}:v=0:a=1,"
                f"{pitch_filter}"
                "highpass=f=75,"
                "equalizer=f=220:t=q:w=1.2:g=2.4,"
                "equalizer=f=3600:t=q:w=1.5:g=-2.8,"
                "equalizer=f=7500:t=q:w=1.0:g=-1.8,"
                "acompressor=threshold=-18dB:ratio=2.4:attack=15:release=180:makeup=2.2,"
                "alimiter=limit=0.95,"
                "afade=t=in:st=0:d=0.015[outa]"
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


async def _synth_gemini_tts(text: str, voice_name: str, style: str) -> bytes:
    api_key = get_gemini_api_key()
    if not api_key:
        raise RuntimeError("GEMINI_API_KEY not configured")

    spoken = prepare_spoken_text(text, thai_only_phonetic=False)
    preset = STYLE_PRESETS.get(style, STYLE_PRESETS["natural"])
    prompt = f"{preset['gemini_prompt']} Do not read symbols or formatting characters aloud.\n\nRead this aloud naturally:\n{spoken}"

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
        return await asyncio.to_thread(_master_and_concat_mp3, [(wav_path, 0)], 1.0, is_male_gemini)
    finally:
        if os.path.exists(wav_path):
            try:
                os.remove(wav_path)
            except OSError:
                pass


async def _synth_vachana_tts(text: str, voice_name: str, style: str) -> bytes:
    segments = segment_with_prosody(text, style=style, thai_only_phonetic=True)
    if not segments:
        # Pure English / symbol snippet stripped by thai_only_phonetic -> fallback to Edge multilingual voice
        if re.search(r"[A-Za-z0-9]", text or ""):
            fb = MALE_FALLBACK_EDGE_VOICE if "_m_" in voice_name else FALLBACK_EDGE_VOICE
            return await _synth_edge_tts(text, fb, style)
        return b""

    is_male = "_m_" in voice_name
    pitch_scale = 0.91 if voice_name == "th_m_1" else (0.95 if voice_name == "th_m_2" else 1.0)
    wav_files: list[tuple[str, int]] = []
    try:
        for seg in segments:
            wav_path = await asyncio.to_thread(_vachana_synth_wav, voice_name, seg)
            wav_files.append((wav_path, seg.pause_ms))
        return await asyncio.to_thread(_master_and_concat_mp3, wav_files, pitch_scale, is_male)
    finally:
        for path, _ in wav_files:
            if os.path.exists(path):
                try:
                    os.remove(path)
                except OSError:
                    pass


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


async def _synth_edge_tts(text: str, voice: str, style: str) -> bytes:
    segments = segment_with_prosody(text, style=style, thai_only_phonetic=False)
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
        return await asyncio.to_thread(_master_and_concat_mp3, tmp_files, 1.0, is_male_edge)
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
) -> bytes:
    """Synthesize expressive, warm, human-paced MP3 audio using the selected tier."""
    chosen = (voice or "").strip() or get_default_voice()
    spoken_input = (text or "").strip()

    norm_mode = "medium" if mode == "smart" else str(mode or "full").strip().lower()
    if norm_mode in _BRIEF_PROFILES:
        brief_source = (context_text or spoken_input).strip()
        if len(brief_source) > _BRIEF_PROFILES[norm_mode]["min_source_len"]:
            spoken_input = await summarize_for_speech(brief_source, fallback_text=spoken_input, mode=norm_mode)

    if chosen.startswith("gemini:"):
        g_voice = chosen.split(":", 1)[1] or "Charon"
        try:
            return await _synth_gemini_tts(spoken_input, g_voice, style)
        except Exception:
            # Seamless fallback to local VachanaTTS if Gemini API fails
            return await _synth_vachana_tts(spoken_input, "th_m_1", style)

    if chosen.startswith("vachana:"):
        v_voice = chosen.split(":", 1)[1] or "th_m_1"
        return await _synth_vachana_tts(spoken_input, v_voice, style)

    # Edge Neural TTS (with automatic fallback for retired voices)
    return await _synth_edge_tts(spoken_input, chosen, style)
