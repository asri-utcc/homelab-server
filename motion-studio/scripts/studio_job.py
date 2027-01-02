#!/usr/bin/env python3
"""Studio Job Runner for Video Studio (/video-studio).

Handles:
  - oneshot    : research -> script -> tts -> render -> mix -> preview -> copy -> telegram
  - draft      : research -> script -> draft_ready
  - build      : lock -> tts (cached) -> props -> render -> mix -> preview -> copy -> telegram
  - resume     : continue an interrupted/failed job: draft if script.json is missing, then build that
                 skips render/mix/preview when their outputs are still valid (newer than their inputs)
  - edit-scene : lock -> tts (cached) -> props -> render -> mix -> final_v{N}.mp4
  - rebuild    : lock -> tts (cached) -> props -> render -> mix -> final_v{N}.mp4 (all scenes)
  - remix      : lock -> mix latest render_v{N}/render.mp4 + work/timeline.json -> final_v{N}.mp4
  - trim       : ffmpeg trim [start, end] -> final_v{N}.mp4
  - cut        : ffmpeg cut out [from, to] -> final_v{N}.mp4
  - export     : lock -> ffmpeg EDL export from editor_project.json -> final_v{N}.mp4
"""

from __future__ import annotations

import argparse
import contextlib
import fcntl
import hashlib
import json
import os
import random
import re
import shlex
import shutil
import signal
import subprocess
import sys
import threading
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Iterator

BASE_DIR = Path("/home/dev/.local/share/motion-studio")
SCRIPTS_DIR = BASE_DIR / "scripts"
AUDIO_ASSETS_DIR = BASE_DIR / "assets" / "audio"
if str(SCRIPTS_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPTS_DIR))
import credit_ledger  # noqa: E402

PRESETS_PATH = BASE_DIR / "assets" / "studio_style_presets.json"
CUSTOM_STYLES_PATH = BASE_DIR / "assets" / "studio_custom_styles.json"

MOTION_STUDIO_BIN = "/home/dev/.local/bin/motion-studio"
AGENT_CTL_BIN = "/home/dev/.local/bin/agent-ctl"
AGY_BIN = os.environ.get("AGY_BIN", "/home/dev/.local/bin/agy")
PROFILES_DIR = Path("/home/dev/.agy-profiles")
MAIN_TOKEN_REL = Path(".gemini/antigravity-cli/antigravity-oauth-token")

OUTPUT_VIDEOS_DIR = Path("/home/dev/.gemini/outputs/videos")
STUDIO_ROOT_DIR = Path("/home/dev/.gemini/outputs/video-studio")
RENDER_LOCK_PATH = STUDIO_ROOT_DIR / "render.lock"
DASHBOARD_ORIGIN = "https://homelab.tail285279.ts.net"

PRIMARY_MODEL = "gemini-4-neon-high"
FALLBACK_MODEL = "gemini-4-hydrogen-medium"  # Gemini 3.8 Flash ถูกถอดจาก agy เมื่อ 2026-12-01

VALID_BGMS = ("warm_tech", "story_cinematic", "dawn_ambient", "none")
VALID_SFX = ("soft_impact", "spark", "riser", "pop", "shimmer", "click", "chime", "whoosh")
VALID_VISUALS = ("title", "bullets", "stat", "steps", "compare", "quote", "image", "icon")
SACRED_KINDS = ("hook", "evidence", "meaning", "icon", "stat", "reflection", "cta")
SACRED_ICONS = ("moon", "stars", "hands", "mihrab", "clock", "door")
SACRED_SKY_MODES = ("night", "dawn", "sunset")

# Illustrated (hand-drawn, per-scene staged) styles — rendered by src/studio/director/*
ILLUSTRATED_STYLES = {"look-5", "look-7", "look-8"}
DIRECTION_SHOTS = ("pov-desk", "interview", "whiteboard", "closeup", "crowd", "split", "stairs", "held-paper", "door", "phone")
DIRECTION_MOODS = ("confident", "worried", "panic", "happy", "think", "smug", "tired", "shock")
DIRECTION_POSES = ("type", "stand", "point", "shrug", "cheer", "facepalm", "think", "wave", "hold", "present")
DIRECTION_PROPS = (
    "laptop", "mug", "cup-tower", "calendar", "clock", "resume", "chair", "phone", "bulb", "money", "trophy",
    "plant", "window", "briefcase", "rocket", "chart", "question", "check", "cross", "robot", "book", "star", "heart", "fire",
)
DIRECTION_CAST = ("hero", "interviewer", "boss", "friend", "crowd")

# Style-directed (per-style bespoke shot) catalog — synchronized with src/studio/styleDirector/*
STYLE_DIRECTOR_SHOTS: dict[str, dict[str, str]] = {
    "look-1": {
        "glow-portal": "ประตูวงแหวนแสงที่ข้อความลอยออกมา",
        "orb-core": "ลูกแก้วพลังงานกลางจอพร้อมวงโคจรคีย์เวิร์ด",
        "light-path": "เส้นทางแสงคดเคี้ยวจากล่างขึ้นบนพร้อมจุดเช็กพอยต์",
    },
    "look-3": {
        "holo-table": "โต๊ะฉายโฮโลแกรม 3 มิติหมุนได้พร้อมโนดประเด็นลอยรอบแกน",
        "mission-route": "เส้นทางภารกิจโฮโลแกรมที่จุดเช็กพอยต์สว่างขึ้นทีละด่าน",
        "radar-scan": "จอเรดาร์โฮโลแกรมกวาดคลื่นตรวจจับเป้าหมายและตัวเลขสำคัญ",
        "hud-briefing": "เงาร่างโฮโลแกรมบรรยายสรุปข้างแผงข้อมูล HUD ลอยกลางอากาศ",
    },
    "look-4": {
        "relief-map": "แผนที่นูนสีแดงพร้อมหมุดปักตำแหน่งและลูกศรกวาดข้ามอาณาเขต",
        "battle-arrows": "ลูกศรสองฝ่ายปะทะกันบนแผนที่นูนสำหรับเปรียบเทียบ",
        "era-scroll": "ม้วนคัมภีร์และแผ่นศิลาจารึกปีคลี่ออกตามลำดับเหตุการณ์",
    },
    "look-6": {
        "cosmic-zoom": "ซูมจักรวาลจากกาแล็กซีสู่ดาวเคราะห์และจุดข้อมูลสำคัญ",
        "strata-layers": "ชั้นหินธรณีวิทยาที่แต่ละประเด็นคือหนึ่งยุคสมัย",
        "clock-spiral": "เกลียวเวลาขนาดมหึมาสำหรับตัวเลขใหญ่และสเกลนับล้านปี",
        "planet-orbit": "ระบบดาวเคราะห์โคจรรอบดวงอาทิตย์โดยแต่ละดวงติดป้ายประเด็นสำคัญ",
    },
    "look-9": {
        "gear-mechanism": "เฟืองกลไกหลายตัวหมุนประสานกันพร้อมป้ายชื่อแต่ละประเด็น",
        "flow-schematic": "ผังวงจรและท่อส่งสัญญาณไหลทีละขั้นพร้อมจุดวาล์ว",
        "spec-sheet": "ตารางสเปกเทคนิคพร้อมเส้นบอกขนาดและตัวเลขหลักใหญ่",
    },
    "look-10": {
        "turntable-spin": "แท่นหมุนโชว์สินค้า 360 องศาในสตูดิโอพร้อมแสงริมไลต์และเงาตกกระทบ",
        "hotspot-callouts": "จุดฮอตสปอตบนตัวสินค้าพร้อมเส้นชี้จุดเด่นรอบชิ้นงาน",
        "exploded-features": "แยกชิ้นส่วนสินค้าเป็นชั้นลอยแนวตั้งพร้อมคำอธิบายแต่ละชั้น",
        "price-reveal": "สปอตไลต์ส่องตัวสินค้าพร้อมป้ายราคาหรือตัวเลขหลักขนาดใหญ่",
    },
    "look-11": {
        "cash-tower": "กองธนบัตรซ้อนสูง",
        "coin-rain": "เหรียญทองโปรยลงโถ",
        "piggy-bank": "กระปุกออมสิน",
        "debt-pit": "หลุมหนี้กับบันไดกองเงิน",
        "gold-vault": "ตู้เซฟประตูกลมกับแท่งทอง",
        "money-scale": "ตาชั่งสองแขนเทียบมูลค่า",
        "cash-conveyor": "สายพานโรงงานคัดแยกธนบัตร",
    },
    "look-12": {
        "card-flip": "บัตรพรีเมียมพลิกจากด้านหน้าไปด้านหลังเผยข้อความและข้อเสนอหลัก",
        "card-fan": "บัตรสิทธิพิเศษหลายใบกางออกเป็นพัด แต่ละใบแสดงหนึ่งประเด็นสำคัญ",
        "scratch-reveal": "บัตรขูดฟอยล์สีเงินค่อยๆ ขูดเผยตัวเลขหรือรางวัลใหญ่ด้านใน",
        "compare-cards": "บัตรสองใบวางเทียบกันซ้าย-ขวาพร้อมป้าย VS และไฮไลต์ใบที่คุ้มกว่า",
    },
    "look-13": {
        "receipt-print": "เครื่องพิมพ์ใบเสร็จ",
        "itemized-zoom": "ซูมรายการวงปากกาแดง",
        "total-stamp": "ยอดรวมพร้อมตราประทับ",
    },
    "look-14": {
        "iceberg-reveal": "ผิวน้ำแบ่งจอเผยฐานใต้น้ำ",
        "dive-down": "ดำดิ่งเปิดชั้นความลึก",
        "hidden-labels": "ชี้ป้ายส่วนที่ซ่อนอยู่",
        "tip-only": "ยอดน้ำแข็งเหนือผิวน้ำ",
    },
    "look-15": {
        "chat-burst": "บับเบิลแชทเด้งรัวสลับซ้ายขวา",
        "typing-reveal": "จุดกำลังพิมพ์ (...) แล้วเฉลยคำตอบ",
        "screenshot-zoom": "ซูมหน้าจอโทรศัพท์ + ไฮไลต์ข้อความ",
        "group-chat": "แชทกลุ่มหลายคนพร้อมอวาตาร์",
        "voice-note": "ข้อความเสียงพร้อมคลื่นเสียงวิ่ง",
    },
    "look-16": {
        "size-lineup": "เรียงวัตถุ 3 มิติจากเล็กไปใหญ่บนเส้นไม้บรรทัดพร้อมเงาคนเทียบสเกล",
        "zoom-ladder": "ซูมไล่ระดับจากวัตถุเล็กไปใหญ่ทีละขั้นพร้อมวงเล็งขยายสเกล",
        "stack-tower": "ซ้อนวัตถุ 3 มิติเป็นหอคอยเทียบความสูงกับตัวเลขสถิติยักษ์",
        "side-by-side-giant": "เทียบวัตถุเล็กกับวัตถุยักษ์ข้างกันให้เห็นความต่างชัดเจน",
    },
    "look-17": {
        "trophy-podium": "ถ้วยรางวัลทองคำ 3 มิติบนแท่นโพเดียมพร้อมพลุกระดาษและตัวเลขเป้าหมาย",
        "progress-mountain": "ปีนยอดเขา 3 มิติผ่านธงเช็กพอยต์ทีละขั้นสู่ยอดเป้าหมาย",
        "medal-wall": "กำแพงเหรียญรางวัล 3 มิติแสดงทีละเหรียญตามประเด็นสำคัญ",
        "celebration-burst": "พลุและสายรุ้งทองระเบิดฉลองพร้อมข้อความสรุปความสำเร็จ",
    },
    "look-18": {
        "donut-build": "กราฟโดนัท 3 มิติค่อยๆ วาดทีละชิ้นพร้อมป้ายเปอร์เซ็นต์",
        "exploded-donut": "ดึงชิ้นส่วนโดนัท 3 มิติชิ้นหลักออกมาซูมขยายพร้อมคำอธิบาย",
        "coin-jars": "โหลเหรียญ 3 มิติแยกสัดส่วนงบประมาณตามหมวดหมู่",
        "budget-stack-bar": "แท่งสัดส่วน 100% แบบ 3 มิติเปรียบเทียบสองกลุ่ม",
    },
    "look-19": {
        "globe-arcs": "ลูกโลก 3 มิติหมุนช้าๆ พร้อมเส้นโค้งเรืองแสงเชื่อมศูนย์กลางโลกและการ์ดสรุป",
        "corridor-telemetry": "แผนที่เส้นทางเชื่อมต่อสองฝั่งพร้อมโค้งเปรียบเทียบระยะทางและความเร็ว",
        "hub-constellation": "เครือข่ายฮับโลกกระจายเส้นโค้งสู่ภูมิภาคพร้อมตัวเลขสถิติเด่นกลางฮับ",
        "flight-board": "บอร์ดเส้นทางระดับโลกและมินิโกลบสำหรับฉากหลายขั้นตอนหรือรายการสำคัญ",
    },
    "look-20": {
        "lid-open-hero": "แล็ปท็อปอะลูมิเนียมเปิดฝาสาดแสงโชว์หน้า Hero และป้ายฟีเจอร์ลอย",
        "browser-showcase": "หน้าต่างเบราว์เซอร์ macOS พร้อม URL bar แอนิเมชัน เคอร์เซอร์คลิกและการ์ดฟีเจอร์",
        "split-dashboard": "จอแล็ปท็อปแสดงแดชบอร์ด 2 คอลัมน์ กราฟสถิติเด่นและข้อมูลเปรียบเทียบ",
        "window-cascade": "หน้าต่างแอปแบบ Glass ซ้อนกัน 2–3 ชั้นเลื่อนเปิดตัวตามลำดับขั้น",
    },
    "look-21": {
        "conveyor-pipeline": "สายพานไอโซเมตริก 3–4 สถานีพร้อมแพ็กเก็ตพลังงานวิ่งผ่านและป้ายคำอธิบาย",
        "layered-stack": "บล็อกสถาปัตยกรรมไอโซเมตริก 3–4 ชั้นลอยแยกแนวตั้งพร้อมเส้นโยงการ์ดอธิบาย",
        "hub-router": "แท่นไอโซเมตริกศูนย์กลางกระจายโฟลว์สู่บล็อกปลายทางพร้อมตัวเลขไฮไลต์",
        "kpi-towers": "เสาแท่งไอโซเมตริก 3 มิติสูงไล่ระดับเรืองแสงสำหรับตัวเลขสำคัญและสรุปผล",
    },
    "look-22": {
        "lockscreen-flood": "หน้าจอล็อกสมาร์ตโฟนที่มีแจ้งเตือนเด้งซ้อนเข้ามาทีละใบพร้อมตัวนับยอด",
        "cash-register": "แจ้งเตือนยอดขายและเงินเข้าเด้งรัวพร้อมเครื่องคิดเงินที่ตัวเลขยอดรวมวิ่งขึ้น",
        "wrist-buzz": "สมาร์ตวอตช์สั่นแจ้งเตือนข้อความสั้นและด่วนบนข้อมือ",
        "dashboard-ping": "แดชบอร์ดยอดขายบนจอเดสก์ท็อปที่มีป๊อปอัปแจ้งเตือนเด้งเข้ามุมจอ",
    },
    "look-23": {
        "split-slider": "เส้นแบ่งสไลเดอร์เลื่อนกวาดซ้าย-ขวาเทียบก่อนหน้ากับหลังเปลี่ยน",
        "room-makeover": "ห้องทำงานภาพประกอบ SVG ที่เปลี่ยนจากรกวุ่นวายเป็นระเบียบเรียบร้อย",
        "graph-flip": "กราฟแท่งและเส้นแนวโน้มที่พลิกจากขาลงก่อนหน้าเป็นขาขึ้นหลังเปลี่ยน",
        "mirror-portrait": "ซิลลูเอตตัวละครในกระจกเทียบก่อนและหลังพร้อมลูกศรชี้จุดเปลี่ยน",
    },
    "look-24": {
        "race-bars": "แท่งแนวนอนวิ่งแข่งตามตัวเลข",
        "top-list-scroll": "ลิสต์อันดับ #5→#1 ระเบิดแสงที่ #1",
        "versus-gap": "2 แท่งเทียบส่วนต่างพร้อมลูกศรวัด",
    },
    "look-25": {
        "post-card": "การ์ดโพสต์โซเชียลพร้อมอวาตาร์ ชื่อผู้โพสต์ และยอดไลก์/แชร์ที่วิ่งขึ้น",
        "screenshot-evidence": "ภาพแคปโพสต์ปักหมุดบนบอร์ดหลักฐานพร้อมปากกาไฮไลต์ขีดทับประโยคสำคัญ",
        "comment-storm": "คอมเมนต์จากผู้ใช้หลั่งไหลเข้ามาต่อเนื่องใต้โพสต์ต้นทาง",
        "viral-meter": "แผนผังเครือข่ายการแชร์ต่อของโพสต์พร้อมตัวเลขการเข้าถึง (Reach)",
    },
    "look-26": {
        "flip-calendar": "ปฏิทินพลิกกลไก split-flap ขนาดใหญ่พลิกตัวเลขวัน/ตัวเลขสำคัญพร้อมป้ายไฟ streak และการ์ดสรุป",
        "streak-grid": "ตารางชาเลนจ์ 30 วันแบบ Habit Contribution Grid ที่แต่ละช่องค่อยๆ สว่างไล่สีพร้อมการ์ดประเด็น",
        "milestone-track": "แทร็กความคืบหน้าทีละวันและสัปดาห์พร้อมหมุดเช็กถูกเด้งขึ้นทีละขั้น",
        "challenge-ring": "วงแหวนความสำเร็จของชาเลนจ์แสดงเปอร์เซ็นต์พร้อมเทียบก่อน-หลังหรือคำคมปิดท้าย",
    },
    "look-27": {
        "split-duel": "แบ่งจอเฉียงปะทะกัน + สัญลักษณ์ VS",
        "tug-of-war": "ชักเย่อดึงเชือกชี้ฝั่งที่ชนะ",
    },
    "look-28": {
        "tilted-city-route": "แผนที่เมือง 3D เอียงพร้อมตึกไอโซเมตริกสีหินอ่อน เส้นทางเรืองแสง และจุดนำทางเคลื่อนที่",
        "waypoint-stops": "เส้นทางบนแผนที่ 3D พร้อมหมุดปัก 3 จุด (Pin 01/02/03) เด้งขึ้นตามลำดับและการ์ดอธิบาย",
        "elevation-profile": "ภาพตัดขวางเส้นทางและกราฟระดับความสูง 3D พร้อมตัวเลขสถิติและข้อมูลเปรียบเทียบ",
        "aerial-zone-pin": "มุมมองดาวเทียมซูมเป้าหมายพร้อมวงคลื่นเรดาร์และแผง telemetry สรุปประเด็นสำคัญ",
    },
    "look-29": {
        "vertical-explode": "ไดอะแกรมแยกชิ้นส่วน 3–4 เลเยอร์ลอยแยกตามแกนแนวตั้งด้วยเส้นประพร้อมเส้นโยงและการ์ดระบุหน้าที่",
        "assembly-callouts": "ภาพโครงสร้างแกนกลางพร้อมหมุดหมายเลข 01–03 ชี้ออกไปยังการ์ดคำอธิบายบนกระดาษร่างเทคนิค",
        "cutaway-spec": "ภาพผ่าครึ่งโชว์ชั้นนอก-ชั้นกลาง-แกนในพร้อมแถบสเปกและตัวเลขสำคัญ",
        "knolling-bom": "การจัดเรียงชิ้นส่วนแบบ Knolling ในตารางสเปก (Bill of Materials) พร้อมกรอบหมายเลขชิ้นส่วนและบทสรุป",
    },
    "look-30": {
        "ink-landscape-title": "ทิวเขาหมึกจีน 3 ชั้นวาดตัวเองบนกระดาษสา พร้อมดวงอาทิตย์แดง หน้าผาต้นสน เรือลอยน้ำ หัวข้อแนวตั้ง 2 คอลัมน์ และตราประทับแดง",
        "scroll-unroll-steps": "ม้วนภาพพู่กันคลี่ลงบนกระดาษสาพร้อมเส้นหมึกเชื่อมลำดับขั้นตอนและหมุดวงกลมพู่กันทีละขั้น",
        "enso-stat": "วงเอนโซ (Ensō) ตวัดพู่กันหมึกดำรอบตัวเลขสถิติขนาดใหญ่ พร้อมตราประทับแดงและคำอธิบายด้านล่าง",
        "seal-quote": "คำคมบนกระดาษสาประดับกิ่งไผ่หมึกจางและตราประทับสีแดงกดลงท้ายประโยคอย่างสงบ",
    },
    "look-31": {
        "desk-overhead": "มุมมองโต๊ะจากด้านบนพร้อมเอกสาร ปากกา แก้วกาแฟ และมือวางกระดาษ",
        "sticky-wall": "บอร์ดโพสต์อิทหลายสีแปะทีละใบจากประเด็นสำคัญ",
        "folder-open": "แฟ้มเอกสารเปิดกางเผยหน้าเอกสารและหัวเรื่องด้านใน",
        "highlight-doc": "หน้าเอกสารซูมใกล้พร้อมปากกาไฮไลต์ลากผ่านคำสำคัญ",
    },
    "look-32": {
        "tilted-article-flyin": "หน้าบทความข่าวบินเข้าแบบเอียง 3D บนกำแพงบทความเบลอที่ลอยช้าๆ พร้อมไฮไลต์เขียวมะนาวและการ์ดโพสต์ยืนยันมุมล่างขวา",
        "highlight-sweep": "ดอลลี่ซูมเข้าหาย่อหน้าสำคัญของบทความแล้วปาดไฮไลต์เขียวมะนาวทีละบรรทัดจากซ้ายไปขวาด้วยโหมด multiply",
        "evidence-post-pop": "การ์ดโพสต์อ้างอิงสีขาวพร้อมเครื่องหมายยืนยันสีฟ้าเด้งขึ้นหน้าบทความด้วยสปริงเพื่อโชว์หลักฐานคำพูด",
        "clipping-compare": "ข่าวตัด 2 ชิ้นวางเอียงเปรียบเทียบกัน หรือการ์ดตัวเลขสถิติพร้อม delta ที่ถูกปาดไฮไลต์เขียวมะนาว",
    },
    "look-33": {
        "counter-line": "ตัวเลขสถิติขนาดใหญ่นับขึ้นแบบ tabular พร้อมเส้นกราฟที่วาดซ้ายไปขวาและเปลี่ยนเป็นสีส้มตรงจุดเปลี่ยน",
        "event-marker": "เส้นแนวตั้งบอกจุดเหตุการณ์สำคัญพร้อมการ์ดป้ายอธิบาย และเส้นกราฟเปลี่ยนจากขาวเป็นส้มหลังจุดนั้น",
        "bar-compare": "กราฟแท่งเปรียบเทียบซ้ายสีขาวนวลกับขวาสีส้มพร้อมตัวเลขส่วนต่างและรายการสรุปสองฝั่ง",
        "ticker-rows": "รายการประเด็นแบบแถวหน้าจอเทอร์มินัลพร้อมกราฟสปาร์กไลน์ขนาดเล็กและป้ายเดลต้าแต่ละแถว",
    },
    "look-34": {
        "phone-hero-rotate": "มือถือ 3D หมุนสปริงเข้ามุมบนฉากสตูดิโอฟ้าเทาพร้อมหน้าจอแอป UI จริงและตัวเลขนับขึ้น",
        "floating-ui-cards": "การ์ด UI สีขาว 3–4 ใบเด้งออกมารอบมือถือ 3D พร้อมกราฟแท่งจิ๋ว วงแหวนความคืบหน้า และพารัลแลกซ์",
        "kpi-screen": "หน้าจอ KPI แสดงตัวเลขสถิติใหญ่ ชิปส่วนต่างสีเขียว และกราฟเส้นขนาดเล็กบนมือถือสตูดิโอ",
        "onboarding-steps": "หน้าจอ Onboarding แสดงขั้นตอนทีละข้อพร้อมจุดบอกความคืบหน้าและปุ่มเริ่มใช้งานบนมือถือ 3D",
    },
    "look-35": {
        "window-zoom-click": "หน้าต่างแอปโหมดมืดเต็มบานบนฉากหลังมิ้นต์ กล้องร่อนซูมเข้าปุ่มน้ำเงินพร้อมเคอร์เซอร์คลิกและวงกระเพื่อม",
        "step-click-path": "รายการองค์ประกอบ UI ที่มีหมายเลขขั้นตอน โดยเคอร์เซอร์ไล่คลิกเปิดทีละขั้นพร้อมแถบความคืบหน้า",
        "toggle-before-after": "แผงตั้งค่าเปรียบเทียบก่อน-หลังพร้อมสวิตช์ที่เคอร์เซอร์คลิกเลื่อนจากปิดเป็นเปิด",
        "success-toast": "หน้าต่างแจ้งเตือนสำเร็จ (Success Toast) พร้อมไอคอนเครื่องหมายถูกแอนิเมชันและตัวเลขหรือข้อความสรุป",
    },
    "look-36": {
        "horizontal-track": "เส้นเวลาแนวนอนที่กล้องเลื่อนผ่านจุดปีและเหตุการณ์",
        "vertical-scroll": "ไทม์ไลน์แนวตั้งเลื่อนขึ้นพร้อมไอคอนแต่ละขั้น",
        "milestone-zoom": "ซูมโฟกัสหมุดเหตุการณ์สำคัญพร้อมตัวเลข/วันที่ใหญ่",
        "then-vs-now": "เทียบซ้ายตอนนั้นโทนซีเปียกับขวาตอนนี้โทนสีสด",
    },
    "look-37": {
        "breathing-orb-line": "ลูกแก้วเรืองแสงหายใจช้าๆ บนพื้นมืดพร้อมวงกลมเส้นบางและข้อความบรรทัดเดียวอย่างมินิมอล",
        "orbit-rings-points": "ลูกแก้วกลางเฟรมรายล้อมด้วยวงโคจรเส้นบางและป้ายประเด็นสำคัญบนจุดโคจร",
        "orb-stat": "ตัวเลขสถิติหลักลอยอยู่ในแสงลูกแก้วพร้อมวงแหวนความคืบหน้าและป้ายคำอธิบายด้านล่าง",
        "twin-orb-compare": "ลูกแก้วเรืองแสงคู่สำหรับเปรียบเทียบสองมุมมองหรือแสดงคำคมสำคัญอย่างสงบ",
    },
    "look-38": {
        "glass-search-type": "ช่องค้นหากระจกฝ้ากว้างบนฉากพลบค่ำหลุดโฟกัส เด้งเข้าพร้อมพิมพ์ข้อความทีละตัวอักษรและเคอร์เซอร์กะพริบ",
        "glass-results-select": "ช่องค้นหาร่อนขึ้นพร้อมแผงผลลัพธ์กระจกฝ้าคลี่ลงมา แถวรายการตกลงทีละขั้นและแถบไฮไลต์ยืดเลือกพร้อมปุ่ม return",
        "glass-stat-card": "การ์ดกระจกฝ้าแสดงตัวเลขสถิติหลักนับขึ้นพร้อมแถบความคืบหน้าเรืองแสงและคำอธิบาย",
        "glass-compare-panes": "แผงกระจกฝ้าคู่สำหรับเปรียบเทียบสองมุมมองหรือแสดงคำคมสำคัญอย่างนุ่มนวล",
    },
    "look-39": {
        "one-take-hero-morph": "จุดแดงขยายเป็นแคปซูลแล้วเปลี่ยนรูปเป็นการ์ดคีย์โน้ตต่อเนื่องช็อตเดียว พร้อมหัวข้อเผยขึ้นผ่านมาสก์",
        "one-take-feature-list": "การ์ดพาหะยืดเป็นแผงรายการจุดเด่นพร้อมจุดแดงหนึ่งจุดเคลื่อนไล่ลงตามแต่ละแถวอย่างนุ่มนวล",
        "one-take-stat-reveal": "การ์ดหดรูปต่อเนื่องเป็นพิลล์ใหญ่แสดงตัวเลขสถิตินับขึ้นแบบตารางพร้อมจุดแดงโฟกัส",
        "one-take-split-compare": "การ์ดพาหะใบเดียวแยกออกเป็นสองใบอย่างต่อเนื่องสำหรับเปรียบเทียบสองฝั่งหรือแสดงคำคม",
    },
    "look-40": {
        "crt-power-on": "จอทีวีหลอดเรโทรเปิดจากเส้นแนวนอนสว่างแล้วคลี่เต็มจอ พร้อมหัวข้อฟอสฟอร์เรืองแสงและบรรทัดสถานะระบบพิมพ์ทีละตัว",
        "crt-channel-list": "รายการประเด็นสำคัญในรูปแบบเมนูช่องทีวีและเทเลเท็กซ์ พร้อมเคอร์เซอร์บล็อกฟอสฟอร์เลื่อนสแกนลงตามแถว",
        "crt-stat-broadcast": "หน้าจอประกาศตัวเลขสถิติขนาดใหญ่สไตล์สกอร์บอร์ดออกอากาศ พร้อมแถบวัดสัญญาณและแถบข่าวล่าง (Lower-Third)",
        "crt-split-signal": "จอทีวีแบ่งสัญญาณสองฝั่งสำหรับเปรียบเทียบหรือหน้าต่างคำคมออกอากาศ พร้อมจังหวะสัญญาณซ่าและภาพกลิ้งช่วงสลับช่อง",
    },
    "look-41": {
        "scope-trace-title": "เส้นสัญญาณออสซิลโลสโคปสีเขียวฟอสฟอร์วาดผ่านกริด 10×8 พร้อมหางแสงค้างภาพและหัวข้อลอยขึ้นเหนือเส้นคลื่น",
        "scope-multi-channel": "หน้าจอสโคปหลายช่องสัญญาณ CH1–CH4 แสดงคลื่นไซน์ สี่เหลี่ยม ฟันเลื่อย และพัลส์ ควบคู่ประเด็นสำคัญแต่ละข้อ",
        "scope-measure-stat": "โหมดวัดค่าสัญญาณพร้อมเคอร์เซอร์เส้นประคู่แกน X/Y แสดงตัวเลขสถิติหลักและแผงค่าอ่านจากเครื่องมือวัด",
        "scope-xy-compare": "โหมด XY แสดงรูปลิสซาจูส 2:3 หมุนช้าๆ พร้อมหางฟอสฟอร์ สำหรับเปรียบเทียบสองช่องสัญญาณหรือนำเสนอคำคมสำคัญ",
    },
    "look-42": {
        "mag-spread-headline": "เลย์เอาต์หน้านิตยสารแบบ spread หัวข้อเซริฟขึ้นทีละบรรทัด พร้อมภาพดูโอโทนและปากกาแดงวงคำสำคัญ",
        "mag-column-notes": "คอลัมน์บทความเรียงประเด็นสำคัญพร้อมเลขข้อใหญ่ เครื่องหมายถูกและขีดเส้นใต้ปากกาแดงไล่ทีละข้อ",
        "mag-pull-stat": "ตัวเลขสถิติแบบ pull-quote ขนาดใหญ่กลางหน้านิตยสาร พร้อมวงกลมปากกาแดงและลูกศรโน้ตลายมือชี้ประกอบ",
        "mag-quote-margin": "หน้าคู่สำหรับคำคมหรือเปรียบเทียบสองมุมมอง พร้อมแถบและหมายเหตุลายมือปากกาแดงที่ขอบกระดาษ",
    },
    "look-43": {
        "blue-sliced-title": "ปกนิตยสารสีน้ำเงินอัลตรามารีนพร้อมหัวข้อขาวหนาที่ถูกหั่นเป็นแถบแนวนอนเลื่อนสวนกันแล้วประกบสนิท",
        "blue-cover-lines": "ปกนิตยสารพร้อมหัว masthead และ cover-lines แบบอสมมาตรจากรายการประเด็นสำคัญคั่นด้วยเส้นขาวบาง",
        "blue-big-number": "ตัวเลขสถิติสีขาวขนาดยักษ์หั่นเป็นแถบแนวนอนแล้วประกบเข้าล็อก พร้อมคำอธิบายสไตล์เอดิทอเรียล",
        "blue-manifesto-quote": "ประโยคแถลงการณ์หรือข้อเปรียบเทียบบนพื้นน้ำเงินเรียบที่เผยทีละคำอย่างคมชัดและมั่นใจ",
    },
    "look-44": {
        "riso-poster-title": "โปสเตอร์ริโซสองหมึก (ชมพูสะท้อนแสงและน้ำเงิน) หัวข้อเต็มกว้าง วงกลมสองวงซ้อนเป็นม่วง แถบลายทแยงคืบช้า ๆ และแถวจุดฮาล์ฟโทนไล่ขนาดแบบ on-twos",
        "riso-lineup-list": "ป้ายรายการสองหมึกปั๊มและสไลด์ลงทีละแถวแบบสต็อปโมชัน on-twos พร้อมวงกลมเลขข้อเจาะทะลุกระดาษและเพลตเหลื่อม",
        "riso-big-stat": "ตัวเลขสถิติยักษ์พิมพ์ซ้อนสองหมึกนับขึ้นแบบ on-twos บนวงกลมฮาล์ฟโทนซ้อนกัน พร้อมแถบจุดฮาล์ฟโทนและกรอบคำอธิบายลายทแยง",
        "riso-split-compare": "โปสเตอร์แบ่งสองฝั่งชมพูกับน้ำเงินที่ซ้อนกันตรงกลางเป็นสีม่วงเข้ม หรือหน้าคำคมสองหมึกพร้อมแถบลายทแยงและเพลตดีดแยกกลางช็อต",
    },
    "look-45": {
        "swiss-manifesto-title": "โปสเตอร์แถลงการณ์กริดสวิส 4 คอลัมน์ พื้นแดงงอกตามเส้นกริด วงกลมดำก้าวแบบเรือพร้อมโมชันเบลอ และหัวข้อชิดซ้าย 2–3 แถวพิมพ์ทับพื้นแดง",
        "swiss-numbered-list": "รายการลำดับหมายเลข 01/02/03 หล่นจากเส้นกริดโมดูล พร้อมข้อความชิดซ้ายดันออกจากเส้นคอลัมน์และวงกลมดำล็อกบนกริด",
        "swiss-kpi-field": "ตัวเลขสถิติขนาดยักษ์ชิดซ้ายบนพื้นแดงสัญญาณ พร้อมวงกลมสองโมดูลบนจุดตัดกริดและคำอธิบายแบบตัวเลขหมึกเต็ม",
        "swiss-two-column-compare": "ตารางเปรียบเทียบสองคอลัมน์แบ่งด้วยเส้นกริดกลางพร้อมพื้นแดงเน้นฝั่งเด่น หรือจัดวางคำคมแถลงการณ์บนกริดสวิส",
    },
    "look-46": {
        "blueprint-object-title": "สเก็ตช์ดินสอวัตถุด้านข้างบนกระดาษกราฟแล้วหมึกพิมพ์เขียวท่วมเปลี่ยนเป็นเส้นขาวตรงคมพร้อมระยะวัดและป้ายหัวข้อบนซ้าย",
        "blueprint-process-steps": "วัตถุดินสอสู่พิมพ์เขียวพร้อมเส้นชี้และป้ายคำอธิบายแบบมีหมายเลขชี้ตรงไปยังส่วนประกอบต่าง ๆ ของวัตถุสูงสุด 4 จุด",
        "blueprint-dimension-stat": "แบบพิมพ์เขียวที่แสดงตัวเลขสถิติหลักเป็นค่าระยะวัดขนาดใหญ่พร้อมหน่วยและลูกศรวัดระยะแบบวิศวกรรม",
        "blueprint-sketch-vs-spec": "ภาพวาดเดียวแบ่งด้วยแนวขอบหมึกเปียก ฝั่งซ้ายเป็นสเก็ตช์ดินสอ ฝั่งขวาเป็นแบบพิมพ์เขียว สำหรับเปรียบเทียบหรือคำคม",
    },
    "look-47": {
        "diorama-build-title": "ซีนเปิด: วัตถุจริงที่ AI วาดเฉพาะเรื่องตั้งบนเกาะกระดาษ/แท่นวงกลมพร้อมเส้นวงโคจรและของประกอบเด้งตามจังหวะคำพูด",
        "diorama-steps-stack": "ขั้นตอน/ลำดับ: วัตถุหลักคู่กับโหนดตัวเลขวงกลมเชื่อมเส้นประและไอคอนประกอบแต่ละขั้น (ไม่วางกล่องสี่เหลี่ยมทื่อๆ)",
        "diorama-measure-stat": "ตัวเลขสถิติ: วัตถุจริงคู่มาตรวัดหลากหลาย (เส้นวัดระยะแดง / หน้าปัดครึ่งวงกลม / เกจแนวนอน) — ใช้เฉพาะซีนที่มี field stat จริงเท่านั้น",
        "diorama-compare-twin": "เปรียบเทียบ: แท่นวงรีคู่ซ้าย-ขวาเทียบวัตถุต่างกันจริง พร้อมป้าย VS และเครื่องหมาย ✓/✕ (ใช้กับ compare)",
        "diorama-xray-reveal": "เจาะลึก/คำคม: วัตถุจริงพร้อมวงสแกนทองเผยแกนภายใน/รายละเอียดสำคัญ และหมุดป้ายอธิบายรอบตัว (ใช้กับ quote/สรุป)",
        "diorama-prop-hero": "วัตถุเฉพาะเรื่อง (สลับ 4 เลย์เอาต์อัตโนมัติ: กลางเกาะ / ซ้าย-ข้อความขวา / ขวา-ข้อความซ้าย / วงไฮไลต์เรดาร์ — ใช้ซ้ำได้)",
        "diorama-cutaway-lens": "แว่นขยายผ่าตัดขวาง: โชว์วัตถุจริงเต็มตาแล้วใช้เลนส์ขยายซูมจุดสำคัญพร้อมเส้นโยงประ (เหมาะกับกลไกวิทยาศาสตร์/ฟิสิกส์/โครงสร้าง — ใช้ซ้ำได้)",
        "diorama-flow-path": "เส้นทางกระบวนการ: วางวัตถุ 2–3 ชิ้นตามเส้นโค้ง S-curve เชื่อมด้วยลูกศรประ (เหมาะกับกระบวนการผลิต/เหตุ→ผล — ใช้ซ้ำได้)",
        "diorama-stage-diorama": "เวทีเกาะไดโอรามาเล่าเหตุการณ์: ฉากหลังภูเขากระดาษ + เกาะชั้นเดียววางวัตถุหลักกับของประกอบมีมิติหน้า-หลัง (เหมาะกับประวัติศาสตร์/เรื่องเล่า — ใช้ซ้ำได้)",
    },
    "look-48": {
        "sil-lane-walk": "ภาพกว้างในซอยโทนทองยามเย็น ตัวละครเงาเดินจริงตามรอยเท้าผ่านผู้คนและเด็กวิ่ง พร้อมหัวข้อเปิดบนท้องฟ้า (ซีนเปิด/เดินเรื่อง)",
        "sil-pause-act": "ภาพกลาง-ใกล้ ตัวเอกเดินหยุด ก้มตัวเก็บ/หยิบของบนพื้น (branch/parcel/lantern/book/bag) แล้วย้ายวางอย่างเรียบร้อย (ซีนเหตุการณ์สำคัญ)",
        "sil-encounter": "ซีนพบปะหน้าร้านชำ ตัวละครสองคนเดินเข้าหากันพร้อมถือของและป้ายชื่อ/ประเด็นเปรียบเทียบเหนือศีรษะ (ใช้กับ compare/ปฏิสัมพันธ์)",
        "sil-journey-steps": "ตัวเอกเดินผ่านซอยต่อเนื่องพร้อมป้ายลำดับขั้นตอนหรือตัวเลขสถิติเด้งขึ้นบนท้องฟ้าทีละข้อ (ใช้กับ steps/bullets/stat)",
        "sil-sky-hadith": "กล้องเงยขึ้นสู่ท้องฟ้าน้ำเงินพร้อมฝูงนกบินผ่าน แสดงตัวบทอาหรับ คำแปล/คำคมสำคัญทีละบรรทัด และแหล่งอ้างอิง (ซีนหะดีษ/หลักฐาน)",
        "sil-maghrib-moral": "กล้องก้มลงสู่ซอยยามมัฆริบ ทุกคนเดินเข้ามัสยิด พร้อมสรุปบทเรียนและการ์ดปิดเบลอ (ซีนปิด/ข้อคิด — เฉพาะเนื้อหาศาสนา)",
        "sil-prop-scene": "ตัวละครเงาเดินเข้ามาหยุดหน้า 'วัตถุใหม่ที่วาดเฉพาะเรื่อง' (ตาม direction.propBrief) ขนาดใหญ่ในซอย ถือของที่เกี่ยวข้องในมือ และของประกอบเด้งขึ้นตามจังหวะคำพูด (ใช้ซ้ำได้ — ช็อตหลักของเนื้อหาที่ไม่ใช่นิทานศาสนา)",
    },
    "look-49": {
        "parable-city-rain": "เมืองตึกระฟ้าวินเทจเอียงบีบเข้ากลางสายฝน รถสีแดงวิ่งผ่าน ตัวละครยืนตัวเล็กบนทางเท้า (ซีนเปิด/อุปมาความกดดัน)",
        "parable-burden-stack": "ภาพใกล้แบบ rack-focus ฉากหลังเบลอ ตัวละครรับกล่องภาระที่หล่นซ้อนลงในมือทีละใบตามจังหวะคำพูด (ใช้กับ bullets/ภาระ)",
        "parable-storm-sea": "เรือลำเล็กโคลงบนคลื่นพายุหลายชั้นท่ามกลางฝนเฉียงและแสงฟ้าแลบ (อุปมาความไม่แน่นอน/มรสุม/compare)",
        "parable-golden-sky": "ท้องฟ้าสีทองเหนือทะเลสงบพร้อมแสงตะวันลอยขึ้น แสดงโองการอาหรับหรือคำคม/ตัวเลขสำคัญพร้อมป้ายแหล่งอ้างอิง (ซีนอายะฮ์/หลักฐาน/stat)",
        "parable-sprout-earth": "ภาพตัดขวางใต้ดินและพื้นถนนคอนกรีต เมล็ดงอกรากดันรอยร้าวแตกออกจนผลิใบและบานดอกไม้กลางฝน (อุปมาความหวัง/steps)",
        "parable-dawn-pier": "ท่าเรือไม้ยามรุ่งอรุณ ตึกเปิดไฟอุ่น ทะเลสงบ เรือจอดปลอดภัย ตัวละครเงยหน้าเอื้อมมือรับแสงตะวัน (ซีนปิด/บทสรุป)",
        "parable-prop-stage": "ตัวละคร Everyman ยืนคู่กับ 'วัตถุใหม่ที่วาดเฉพาะเรื่อง' (ตาม direction.propBrief) ขนาดใหญ่บนฉากกระดาษวินเทจ ถือของในมือได้ และของประกอบเด้งขึ้นตามจังหวะคำพูด (ใช้ซ้ำได้ — ช็อตหลักของเนื้อหาเทคโนโลยี/วิทยาศาสตร์/ประวัติศาสตร์)",
    },
    "look-50": {
        "cutout-prop-stage": "เวทีกระดาษตัดโชว์ 'วัตถุใหม่ที่วาดเฉพาะเรื่อง' (ตาม direction.propBrief) ขนาดใหญ่กลางฉาก + ของประกอบเด้งรอบๆ + ป้ายกระดาษฉีกแปะเทปตาม direction.beats (ช็อตหลักที่ใช้ซ้ำได้ — เหมาะกับทุกเรื่องเพื่อให้ภาพใหม่ไม่ซ้ำคลิปอื่น)",
        "cutout-scene-diorama": "กรอบภาพกระดาษตัดหลายชั้น (Multi-layer cutout diorama card) จัดวางวัตถุเฉพาะเรื่อง (propBrief) คู่กับฟองคำพูด/ป้ายกระดาษฉีกเด้งตามจังหวะคำพูด (ใช้ซ้ำได้ — เหมาะกับซีนเล่าเหตุการณ์/สถานการณ์ชีวิตจริง)",
        "cutout-split-contrast": "เวทีกระดาษตัดแบ่ง 2 ฝั่งเปรียบเทียบ 2 มุมมอง / 2 ทางเลือก / ก่อน-หลัง พร้อมวัตถุเฉพาะเรื่องและป้ายกระดาษฉีก (ใช้กับ compare หรือเทียบความต่าง)",
        "cutout-evidence-scroll": "การ์ดกระดาษฉีก/ม้วนสารโองการอัลกุรอานหรือหะดีษเศาะฮีหฺ (arabic + source) คู่กับวัตถุกระดาษตัดเฉพาะเรื่องของซีนด้านล่าง (ใช้กับซีนหลักฐาน/คำสอน — ไม่ซ้ำกับกระจกวงรี)",
        "cutout-polaroid-wall": "(ตัวเลือกเสริม) กำแพงโพลารอยด์แปะเทปใสเด้งขึ้นทีละใบตาม direction.beats (ใช้เมื่อยกตัวอย่างหลายภาพจริงๆ เท่านั้น)",
        "cutout-story-frame": "(ตัวเลือกเสริม) กรอบมือถือ/สตอรีขอบครีมพร้อมฟองคำพูดเด้งทีละฟอง (ใช้เฉพาะเมื่อเนื้อหาเกี่ยวกับมือถือ/โซเชียลจริงๆ)",
        "cutout-label-storm": "(ตัวเลือกเสริม) ตัวละครไร้หน้ากลางจอพร้อมป้ายกระดาษฉีกแปะเทปเด้งล้อมรอบทีละคำตาม direction.beats",
        "cutout-shelf-showcase": "(ตัวเลือกเสริม) ชั้นวาง 3 ชั้นแสดงสิ่งของกระดาษตัดเด้งขึ้นทีละชิ้น (ใช้เมื่อเล่าสิ่งของ/นิสัยที่สะสมเป็นรายการ)",
        "cutout-heart-unmask": "(ตัวเลือกเสริม — ใช้เฉพาะเมื่อเรื่องเกี่ยวกับการซ่อนเจตนาจริงๆ) หัวใจทองลอกเทปคำอ้างแล้วเผยป้ายเจตนาที่ซ่อนอยู่",
        "cutout-mirror-polish": "(ตัวเลือกเสริม) หัวใจทองส่องกระจกวงรีกรอบทองเห็นจุดด่างแล้วขัดจนส่องประกาย + การ์ดอายะฮ์/หะดีษด้านบน",
        "cutout-two-hearts": "(ตัวเลือกเสริม) หัวใจสองดวงกับแว่นขยาย ระวังใจตัวเอง (✓) vs อย่ารีบตัดสินใคร (✕) หรือวงสนทนากับเงาในกระจก",
    },
    "look-51": {
        "ink-sketch-hero": "ภาพสเก็ตช์ใหญ่เต็มการ์ดของวัตถุหลัก วาดเส้นหมึกทีละเส้นพร้อมของประกอบ ลูกศรสีส้มอิฐ และป้ายลายมือรอบตัว (ไม่มีตัวละคร — ช็อตหลักสำหรับอธิบายโครงสร้าง/สิ่งของ)",
        "ink-cause-effect": "แผนภาพเหตุ→ผล 2 ชั้น วาดวัตถุสาเหตุด้านบน มีลูกศรหมึกโค้งชี้ลงสู่ผลลัพธ์ด้านล่าง (เหมาะกับกลไกวิทยาศาสตร์/เหตุ-ผล)",
        "ink-zoom-lens": "ฉากแว่นขยายเจาะลึก ซูมจากวัตถุหลักเข้าสู่วงแว่นขยายขนาดใหญ่เพื่อเผยกลไกหรือรายละเอียดที่มองไม่เห็น",
        "ink-comic-panels": "ช่องการ์ตูนลายเส้น 2–3 ช่อง วาดกรอบทีละช่องตามจังหวะคำพูด เล่าลำดับเหตุการณ์หรือตัวอย่างชีวิตประจำวัน",
        "ink-spotlight": "เวทีไฮไลต์วัตถุหลักกลางจอ พร้อมแถบสีน้ำ เส้นรัศมี Action Lines ลายหมึก และคีย์เวิร์ดลอย (ซีนพีค/ข้อเท็จจริงเด่น)",
        "ink-compare": "การ์ดกระดาษแบ่งครึ่งด้วยเส้นประหมึก วัตถุฝั่งซ้าย-ขวาวาดทีละฝั่ง พร้อม ✓/✕ ลายมือ (ใช้กับ compare)",
        "ink-steps": "วงกลมเลขลายมือขีดวนขึ้นทีละข้อตามจังหวะคำพูด ข้างวัตถุหลักขนาดใหญ่ (ใช้กับ steps/bullets)",
        "ink-stat": "ตัวเลขลายมือนับขึ้นในวงหมึกขีดวน พร้อมวัตถุประกอบเด่นกลางล่าง (ใช้กับ stat)",
        "ink-quote": "กรอบหมึกวาดรอบคำคม/โองการ/หะดีษ/สรุป พร้อมแหล่งอ้างอิงและภาพประกอบด้านล่าง (ใช้กับ quote/สรุป/หลักฐาน)",
        "ink-walk-in": "ตัวละครลายเส้นเดินเข้ามาหยุดข้างวัตถุหลัก (ใช้เป็นซีน cameo พิเศษสูงสุดแค่ 1–2 ซีนต่อคลิป ห้ามใช้ซ้ำติดกัน)",
        "ink-plain": "หน้ากระดาษลายเส้นพื้นฐาน (สำรองเมื่อไม่มีวัตถุ)",
    },
}

# Self-contained animated visual worlds — never inject generic data-* shots, Flow JPEGs, Blender art, or DynamicMotionStage
PURE_WORLD_STYLES = frozenset({"look-47", "look-48", "look-49", "look-50", "look-51"})

# Pure worlds whose objects are AI-drawn per scene (scripts/scene_props.py). The world/palette/drawing grammar stay
# fixed; the objects must come from the topic. PROP_SHOTS may repeat; METAPHOR_SHOTS are the old fixed metaphors,
# rationed for non-religious topics so a Bluetooth clip never becomes a rainy city + boat + sprout again.
STORY_PROP_STYLES = frozenset({"look-47", "look-48", "look-49", "look-50", "look-51"})
GENERIC_PROP_STYLES = frozenset(f"look-{i}" for i in range(1, 47)) - {"look-32"}
PROP_SHOTS: dict[str, str] = {
    "look-47": "diorama-prop-hero",
    "look-48": "sil-prop-scene",
    "look-49": "parable-prop-stage",
    "look-50": "cutout-prop-stage",
    "look-51": "ink-sketch-hero",
}
METAPHOR_SHOTS: dict[str, frozenset[str]] = {
    "look-48": frozenset({"sil-pause-act", "sil-encounter", "sil-maghrib-moral"}),
    "look-49": frozenset({"parable-city-rain", "parable-burden-stack", "parable-storm-sea", "parable-sprout-earth", "parable-dawn-pier"}),
    "look-50": frozenset({
        "cutout-polaroid-wall",
        "cutout-story-frame",
        "cutout-label-storm",
        "cutout-shelf-showcase",
        "cutout-heart-unmask",
        "cutout-mirror-polish",
        "cutout-two-hearts",
    }),
}
RELIGIOUS_SHOTS = frozenset({"sil-maghrib-moral"})

SILHOUETTE_PROPS: dict[str, str] = {
    "branch": "กิ่งไม้หนามบนทางเดิน (การขจัดสิ่งกีดขวาง/ความดีเล็กๆ)",
    "parcel": "กล่องของขวัญ/อาหารแบ่งปัน (การให้ทาน/ช่วยเหลือ/เศาะดะเกาะฮ์)",
    "lantern": "ตะเกียงแสงอุ่น (ทางนำ/ความหวัง/ปัญญา)",
    "book": "หนังสือ/ตำรา (ความรู้/อัลกุรอาน/การเรียนรู้)",
    "bag": "ถุงผ้า/สัมภาระ (การเดินทาง/ทรัพย์สิน/ความรับผิดชอบ)",
}

# look-47 Diorama Explainer: hero object vocabulary (synchronized with src/components/diorama/objects.tsx)
DIORAMA_OBJECTS: dict[str, str] = {
    "tower": "หอคอยบล็อกซ้อน (ค่าเริ่มต้น / แนวคิดทั่วไป)",
    "building": "ตึกสำนักงาน (บริษัท องค์กร เมือง)",
    "house": "บ้านหลังเล็ก (ครอบครัว ที่อยู่อาศัย)",
    "mosque": "มัสยิดโดม + หออะซาน (ศาสนา ชุมชนมุสลิม)",
    "kaaba": "กะอ์บะฮ์ผ้าคิสวะฮ์ดำแถบทอง (ฮัจญ์ อุมเราะฮ์ กิบลัต)",
    "coins": "กองเหรียญทอง (เงิน การลงทุน ราคา)",
    "server": "ตู้เซิร์ฟเวอร์ (ข้อมูล AI ไอที)",
    "phone": "สมาร์ตโฟน (แอป โซเชียล)",
    "tree": "ต้นไม้ (ธรรมชาติ การเติบโต)",
    "pyramid": "พีระมิดขั้นบันได (ประวัติศาสตร์ ลำดับชั้น)",
    "factory": "โรงงาน + ปล่องควัน (อุตสาหกรรม การผลิต)",
    "books": "กองหนังสือ (ความรู้ การเรียน)",
    "bridge": "สะพาน (การเชื่อมต่อ การเดินทาง)",
}


DATA_DIRECTOR_SHOTS: dict[str, str] = {
    "data-counter": "ตัวเลขสถิติใหญ่นับขึ้น",
    "data-steps": "ไปป์ไลน์ขั้นตอนเชื่อมโหนด",
    "data-versus": "จอแยกเปรียบเทียบซ้าย/ขวา",
    "data-list": "การ์ดรายการซ้อนโผล่ทีละใบ",
    "data-quote": "คำคมตัวใหญ่ปรากฏทีละคำ",
    "data-chart": "กราฟแท่ง/เส้นจากตัวเลขในซีน",
}


def sanitize_direction(raw: Any, style_id: str | None = None) -> dict[str, Any] | None:
    """Keep only known vocabulary from the AI's per-scene staging directions."""
    if not isinstance(raw, dict):
        return None
    out: dict[str, Any] = {}
    sid = str(style_id or "").strip().lower()
    is_style_directed = sid in STYLE_DIRECTOR_SHOTS
    style_shots = STYLE_DIRECTOR_SHOTS.get(sid) or {}
    shot = str(raw.get("shot") or "").strip().lower()
    allow_data = is_style_directed and sid not in PURE_WORLD_STYLES
    if shot in DIRECTION_SHOTS or shot in style_shots or (allow_data and shot in DATA_DIRECTOR_SHOTS):
        out["shot"] = shot
    mood = str(raw.get("mood") or "").strip().lower()
    if mood in DIRECTION_MOODS:
        out["mood"] = mood
    pose = str(raw.get("pose") or "").strip().lower()
    if pose in DIRECTION_POSES:
        out["pose"] = pose
    props = [str(p).strip().lower() for p in (raw.get("props") or []) if isinstance(p, str)]
    props = [p for p in props if p in DIRECTION_PROPS][:4]
    if props:
        out["props"] = props
    cast = [str(c).strip().lower() for c in (raw.get("cast") or []) if isinstance(c, str)]
    cast = [c for c in cast if c in DIRECTION_CAST][:3]
    if cast:
        out["cast"] = cast
    env = str(raw.get("env") or "").strip().lower()
    if env in ("indoor", "outdoor"):
        out["env"] = env
    obj = str(raw.get("object") or "").strip().lower()
    if sid == "look-47" and obj in DIORAMA_OBJECTS:
        out["object"] = obj
    prop = str(raw.get("prop") or "").strip().lower()
    if sid == "look-48" and prop in SILHOUETTE_PROPS:
        out["prop"] = prop
    raw_beats = raw.get("beats")
    if isinstance(raw_beats, list):
        clean_beats = [str(b).strip()[:22] for b in raw_beats if str(b).strip()][:6]
        if clean_beats:
            out["beats"] = clean_beats
    action = str(raw.get("action") or "").strip()
    if action:
        out["action"] = action[:160]
    if sid in STORY_PROP_STYLES or sid in GENERIC_PROP_STYLES:
        brief = re.sub(r"[<>]", "", str(raw.get("propBrief") or "")).strip()
        if brief:
            out["propBrief"] = brief[:220]
    return out or None

VISUAL_ALIASES = {"hero": "title", "outro": "quote", "diagram": "steps"}

NARRATION_CHARS_PER_SEC = 10  # Measured at speed 1.12 (~808 Thai chars -> ~78s)
SCRIPT_CHAR_TOLERANCE = 1.25  # Max ratio over character budget before repair/shorten
TTS_DURATION_TOLERANCE = 1.3  # Max ratio over durationSec (+ leadIn + holdEnd) before post-TTS shorten

DEFAULT_TTS_PROMPT = (
    "Narrate as a calm, charismatic, warm Thai documentary storyteller with a confident, smooth tone. "
    "Speak fluently at a crisp, engaging Thai narration pace (~14-15 syllables per second) with brief "
    "natural breaths between clauses and NO slow dragging or long dramatic pauses. "
    "Pronounce Thai and English terms cleanly and naturally."
)

RELIGIOUS_TTS_PROMPT = (
    "Narrate as a mature, dignified Thai male lecturer or documentary narrator delivering respectful "
    "religious or Dhamma/khutbah knowledge. Speak at a normal, clearly audible speaking volume with a "
    "full chest voice from the very first word—steady, clear, warm, and sincere. Keep a natural, "
    "measured pace (~13-14 syllables per second) with short pauses only at sentence ends. "
    "Pronounce Thai and Arabic-origin terms cleanly and accurately. "
    "Maintain a clear, full-volume speaking tone throughout, never soft-spoken or sing-song."
)

MUHASABAH_TTS_PROMPT = (
    "Narrate as a warm, sincere, thoughtful Thai male friend having an honest heart-to-heart "
    "self-reflection conversation (Muhasabah). Speak at a clear, normal full speaking volume from "
    "the very first word—gentle, empathetic, reflective, never preachy, never scolding, and never "
    "soft-spoken or breathy. Keep a smooth conversational rhythm (~12.5-13.5 syllables per second) "
    "with crisp articulation on key self-questioning words so each visual cutout beat lands naturally. "
    "Pronounce Thai and Arabic-origin Islamic terms cleanly and accurately."
)

RELIGIOUS_KEYWORDS = (
    "อิสลาม", "ศาสนา", "หะดีษ", "อัลกุรอาน", "ละหมาด", "ดุอา", "อัลลอฮ์", "นบี",
    "รอมฎอน", "ซุนนะฮ์", "ศาสดา", "พุทธ", "ธรรมะ", "คริสต์",
    "islam", "hadith", "quran", "dua", "prayer", "sunnah",
)

FEMALE_VOICES = {
    "gemini:Aoede",
    "gemini:Sulafat",
    "gemini:Kore",
    "gemini:Leda",
    "gemini:Zephyr",
    "gemini:Vindemiatrix",
}

_WHISPER_WORDS_RE = re.compile(
    r"\b(?:whisper(?:ing|ed|s)?|breathy|asmr|intimate(?:ly)?|hushed|sensual(?:ly)?)\b|กระซิบ|แผ่วเบา",
    re.I,
)
_NEGATION_PREFIX_RE = re.compile(
    r"^(?:(?:and|or|but|yet|nor|และ|หรือ|แต่)\s+)?"
    r"(?:never\b|no\b|not\b|don['’]t\b|do\s+not\b|avoid\b|without\b|ห้าม|ไม่)",
    re.I,
)
_SENTENCE_SPLIT_RE = re.compile(r"((?<!\d)\.(?!\d)|[!?]|\n+)")
_CLAUSE_SPLIT_RE = re.compile(r"([,;—])")


def is_religious_topic(topic: str, notes: str = "") -> bool:
    """Return True when topic or notes match religious/spiritual keywords (case-insensitive)."""
    haystack = f"{topic or ''} {notes or ''}".lower()
    return any(kw in haystack for kw in RELIGIOUS_KEYWORDS)


def _is_female_voice(voice: str) -> bool:
    v = str(voice or "").strip()
    return v in FEMALE_VOICES or v.startswith("vachana:th_f_")


def _strip_whisper_words(text: str) -> str:
    """Drop positive whisper/ASMR/breathy/intimate/hushed/sensual clauses while keeping negated clauses intact."""
    if not text:
        return ""
    sent_parts = _SENTENCE_SPLIT_RE.split(str(text))
    rebuilt_sentences: list[str] = []

    for i in range(0, len(sent_parts), 2):
        sent = sent_parts[i]
        sent_delim = sent_parts[i + 1] if i + 1 < len(sent_parts) else ""
        if not sent.strip():
            continue

        clause_parts = _CLAUSE_SPLIT_RE.split(sent)
        kept: list[tuple[str, str]] = []
        for j in range(0, len(clause_parts), 2):
            clause = clause_parts[j]
            lead_delim = clause_parts[j - 1] if j > 0 else ""
            stripped = clause.strip()
            if not stripped:
                continue
            if _WHISPER_WORDS_RE.search(stripped) and not _NEGATION_PREFIX_RE.match(stripped):
                continue
            kept.append((lead_delim, stripped))

        if not kept:
            continue

        out_sent = kept[0][1]
        for delim, cl in kept[1:]:
            if delim == "—":
                out_sent += f"—{cl}"
            elif delim in (",", ";"):
                out_sent += f"{delim} {cl}"
            else:
                out_sent += f", {cl}"

        if sent_delim in (".", "!", "?"):
            out_sent += sent_delim
        rebuilt_sentences.append(out_sent)

    result = " ".join(rebuilt_sentences)
    return re.sub(r"[ \t]{2,}", " ", result).strip()

CRASH_RE = re.compile(
    r"unexpected fault address|fatal error: (fault|unexpected signal)|SIGSEGV|SIGBUS|SIGILL|"
    r"segmentation (fault|violation)|oh no: Bun has crashed|panic\(main thread\)|"
    r"Segmentation fault at address|bun\.report/\d+\.\d+",
    re.I,
)

# Active child processes for clean SIGTERM termination
_active_procs: set[subprocess.Popen[Any]] = set()
_current_job_dir: Path | None = None
_aborted = False


class AbortedError(BaseException):
    """Raised when SIGTERM/SIGINT aborts the job so finally blocks still run."""


def now_iso() -> str:
    return datetime.now(timezone.utc).astimezone().isoformat(timespec="seconds")


def clamp(val: int, lo: int, hi: int) -> int:
    return max(lo, min(hi, val))


def safe_slug(job_id: str) -> str:
    cleaned = re.sub(r"[^a-zA-Z0-9_-]", "-", job_id.strip()) or "job"
    return f"studio_{cleaned}"


def make_watch_url(abs_path: str | Path) -> str:
    return f"{DASHBOARD_ORIGIN}/api/gemini/local-file?path={abs_path}"


def make_download_url(abs_path: str | Path) -> str:
    return f"{DASHBOARD_ORIGIN}/api/gemini/local-file?path={abs_path}&download=1"


def atomic_write_json(path: Path, data: Any) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.parent / f".{path.name}.tmp.{os.getpid()}"
    tmp.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")
    os.replace(tmp, path)


def read_json(path: Path, default: Any = None) -> Any:
    if not path.exists():
        return default
    with path.open("r", encoding="utf-8") as f:
        return json.load(f)


def append_log(job_dir: Path, message: str) -> None:
    job_dir.mkdir(parents=True, exist_ok=True)
    ts = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
    log_path = job_dir / "log.txt"
    with log_path.open("a", encoding="utf-8") as f:
        for line in str(message).splitlines() or [""]:
            f.write(f"[{ts}] {line}\n")
        f.flush()


def write_status(job_dir: Path, **fields: Any) -> dict[str, Any]:
    """Atomically update <job_dir>/job.json with merged fields, updatedAt, pid, pgid."""
    job_path = job_dir / "job.json"
    current: dict[str, Any] = {}
    if job_path.exists():
        try:
            loaded = read_json(job_path, {})
            if isinstance(loaded, dict):
                current = loaded
        except Exception:
            current = {}

    now = now_iso()
    current.setdefault("id", job_dir.name)
    current.setdefault("createdAt", now)
    current.setdefault("versions", [])
    current.update(fields)
    current["updatedAt"] = now
    current["pid"] = os.getpid()
    try:
        current["pgid"] = os.getpgrp()
    except OSError:
        pass
    atomic_write_json(job_path, current)
    return current


def _kill_active_children() -> None:
    for proc in list(_active_procs):
        try:
            pgid = os.getpgid(proc.pid)
            os.killpg(pgid, signal.SIGTERM)
        except Exception:
            try:
                proc.terminate()
            except Exception:
                pass
    deadline = time.monotonic() + 2.0
    for proc in list(_active_procs):
        rem = max(0.0, deadline - time.monotonic())
        try:
            proc.wait(timeout=rem)
        except Exception:
            try:
                os.killpg(os.getpgid(proc.pid), signal.SIGKILL)
            except Exception:
                try:
                    proc.kill()
                except Exception:
                    pass
        _active_procs.discard(proc)


def _handle_signal(signum: int, _frame: Any) -> None:
    global _aborted
    _aborted = True
    _kill_active_children()
    if _current_job_dir is not None:
        try:
            append_log(_current_job_dir, f"Received signal {signum}; aborting job.")
            write_status(
                _current_job_dir,
                status="aborted",
                stage="aborted",
                error="ถูกยกเลิกโดยผู้ใช้",
            )
        except Exception:
            pass
    raise AbortedError(f"Aborted by signal {signum}")


def _install_signal_handlers() -> None:
    signal.signal(signal.SIGTERM, _handle_signal)
    signal.signal(signal.SIGINT, _handle_signal)


@contextlib.contextmanager
def acquire_render_lock(job_dir: Path) -> Iterator[None]:
    """Serialize heavy render/build jobs using fcntl.flock on render.lock."""
    RENDER_LOCK_PATH.parent.mkdir(parents=True, exist_ok=True)
    lock_file = open(RENDER_LOCK_PATH, "a+", encoding="utf-8")
    acquired = False
    try:
        try:
            fcntl.flock(lock_file.fileno(), fcntl.LOCK_EX | fcntl.LOCK_NB)
            acquired = True
        except BlockingIOError:
            append_log(job_dir, "Another render is active; status=queued, waiting for render.lock...")
            write_status(
                job_dir,
                status="queued",
                stage="queued",
                message="รอคิวเรนเดอร์ (มีงานอื่นกำลังทำงาน)",
            )
            fcntl.flock(lock_file.fileno(), fcntl.LOCK_EX)
            acquired = True
            append_log(job_dir, "Acquired render.lock.")
        yield
    finally:
        if acquired:
            try:
                fcntl.flock(lock_file.fileno(), fcntl.LOCK_UN)
            except OSError:
                pass
        try:
            lock_file.close()
        except OSError:
            pass


def _run_subprocess(
    cmd: list[str],
    *,
    cwd: str | Path | None = None,
    env: dict[str, str] | None = None,
    timeout: int | None = None,
) -> tuple[int, str, str]:
    """Run a subprocess in its own process group without shell=True, tracked for SIGTERM."""
    proc = subprocess.Popen(
        cmd,
        cwd=str(cwd) if cwd else None,
        env=env,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        text=True,
        start_new_session=True,
    )
    _active_procs.add(proc)
    try:
        stdout, stderr = proc.communicate(timeout=timeout)
        return proc.returncode, stdout, stderr
    except subprocess.TimeoutExpired:
        try:
            os.killpg(os.getpgid(proc.pid), signal.SIGTERM)
        except Exception:
            proc.terminate()
        try:
            proc.communicate(timeout=3)
        except Exception:
            try:
                os.killpg(os.getpgid(proc.pid), signal.SIGKILL)
            except Exception:
                proc.kill()
        raise TimeoutError(f"Command timed out after {timeout}s: {cmd[0]}")
    finally:
        _active_procs.discard(proc)


def _direct_sha256_and_copy(src: str, dst: str | None = None) -> str:
    size = os.stat(src).st_size
    aligned = (size // 4096) * 4096
    import hashlib, mmap
    h = hashlib.sha256()
    fd = os.open(src, os.O_RDONLY | os.O_DIRECT)
    buf = mmap.mmap(-1, 65536)
    out_f = open(dst, "wb") if dst else None
    try:
        pos = 0
        while pos < aligned:
            want = min(65536, aligned - pos)
            n = os.preadv(fd, [buf], pos)
            if n <= 0:
                break
            chunk = bytes(buf[:min(n, want)])
            h.update(chunk)
            if out_f:
                out_f.write(chunk)
            pos += len(chunk)
    finally:
        buf.close()
        os.close(fd)
    with open(src, "rb") as f:
        f.seek(aligned)
        tail = f.read()
        h.update(tail)
        if out_f:
            out_f.write(tail)
            out_f.flush()
            os.fsync(out_f.fileno())
            out_f.close()
    return h.hexdigest()


def _evict_page_cache(path: str) -> None:
    try:
        import hashlib
        real = os.path.realpath(path)
        fd = os.open(real, os.O_RDONLY)
        try:
            os.posix_fadvise(fd, 0, 0, os.POSIX_FADV_DONTNEED)
        finally:
            os.close(fd)
        # If another process currently has the binary mmap'd, POSIX_FADV_DONTNEED
        # cannot evict mapped pages. Verify --version; if still crashing, refresh inode
        # via 64KB O_DIRECT copy with strict SHA-256 + --version verification before replace.
        chk = subprocess.run([real, "--version"], capture_output=True, timeout=10)
        if chk.returncode != 0 and os.access(os.path.dirname(real), os.W_OK):
            tmp_p = f"{real}.refresh.{os.getpid()}"
            try:
                expected = _direct_sha256_and_copy(real, tmp_p)
                disk_h = _direct_sha256_and_copy(tmp_p, None)
                with open(tmp_p, "rb") as vf:
                    mem_h = hashlib.file_digest(vf, "sha256").hexdigest()
                os.chmod(tmp_p, 0o755)
                vchk = subprocess.run([tmp_p, "--version"], capture_output=True, timeout=10)
                if expected == disk_h == mem_h and vchk.returncode == 0:
                    os.replace(tmp_p, real)
            finally:
                if os.path.exists(tmp_p):
                    os.unlink(tmp_p)
    except Exception:
        pass


def _list_agy_homes() -> list[str | None]:
    homes: list[str | None] = []
    if (Path("/home/dev") / MAIN_TOKEN_REL).exists():
        homes.append(None)
    if PROFILES_DIR.is_dir():
        for name in sorted(d for d in os.listdir(PROFILES_DIR) if not d.startswith(".")):
            p = PROFILES_DIR / name
            if (p / MAIN_TOKEN_REL).exists():
                homes.append(str(p))
    return homes or [None]


def run_agy(
    prompt: str,
    model: str = PRIMARY_MODEL,
    timeout: int = 180,
    home: str | None = None,
) -> str:
    """Invoke headless agy CLI following cron-ai-runner.py pattern."""
    cmd = [
        AGY_BIN,
        "-p",
        prompt,
        "--model",
        model,
        "--disable-slash-commands",
        "--dangerously-skip-permissions",
        "--print-timeout",
        f"{timeout}s",
    ]
    env = {**os.environ, "HOME": home} if home else None
    rc, stdout, stderr = _run_subprocess(cmd, cwd="/home/dev/projects", env=env, timeout=timeout + 25)
    if rc != 0:
        err = (stderr or "").strip() or (stdout or "").strip() or f"agy exited with {rc}"
        if rc < 0 or rc in (132, 134, 135, 139) or CRASH_RE.search(err):
            _evict_page_cache(AGY_BIN)
        raise RuntimeError(err)
    out = (stdout or "").strip()
    if not out:
        raise RuntimeError("agy returned empty output")
    return out


def run_agy_with_fallback(
    job_dir: Path,
    prompt: str,
    *,
    primary_model: str = PRIMARY_MODEL,
    fallback_model: str = FALLBACK_MODEL,
    timeout: int = 180,
    task: str | None = None,
) -> tuple[str, str]:
    """Pick models via the dashboard AI Router (สมองกลาง) for this task, then fall back to the fixed list.

    task = ชื่องานใน TASK_PROFILES (เช่น video.script) → สมองกลางเรียงโมเดล/บัญชีตามโควตาและต้นทุน
    ถ้าแดชบอร์ดไม่ตอบ จะใช้ primary_model → fallback_model เหมือนเดิม
    """
    homes = _list_agy_homes()
    fixed: list[tuple[str, str | None]] = []
    for h in homes:
        fixed.append((primary_model, h))
    for h in homes:
        if fallback_model and fallback_model != primary_model:
            fixed.append((fallback_model, h))
    attempts = fixed
    if task:
        try:
            if "/home/dev/projects" not in sys.path:
                sys.path.insert(0, "/home/dev/projects")
            from ai_router_client import agy_attempts  # type: ignore

            attempts, source = agy_attempts(task, fallback=fixed)
            append_log(job_dir, f"AI Router [{task}]: {source}")
        except Exception as exc:  # noqa: BLE001
            append_log(job_dir, f"AI Router [{task}] unavailable ({exc}); using fixed models")
            attempts = fixed

    errors: list[str] = []
    for model, home in attempts:
        acc_label = Path(home).name if home else "primary"
        append_log(job_dir, f"Calling agy model={model} account={acc_label} timeout={timeout}s")
        try:
            text = run_agy(prompt, model=model, timeout=timeout, home=home)
            return text, model
        except AbortedError:
            raise
        except Exception as exc:
            short_err = str(exc).splitlines()[-1][:200] if str(exc) else repr(exc)
            append_log(job_dir, f"agy failed (model={model}, account={acc_label}): {short_err}")
            errors.append(f"{model}@{acc_label}: {short_err}")
    raise RuntimeError("AI ไม่สามารถตอบกลับได้: " + " | ".join(errors[-2:]))


def load_style_presets() -> dict[str, Any]:
    """Load all 46 built-in presets + custom styles via studio_styles.py with JSON fallback."""
    try:
        if str(SCRIPTS_DIR) not in sys.path:
            sys.path.insert(0, str(SCRIPTS_DIR))
        from studio_styles import load_all_styles  # type: ignore

        styles = load_all_styles()
        if isinstance(styles, dict) and styles:
            return styles
    except Exception:
        pass

    merged: dict[str, Any] = {}
    for path, is_custom in ((PRESETS_PATH, False), (CUSTOM_STYLES_PATH, True)):
        data = read_json(path, {})
        if isinstance(data, dict):
            presets = data.get("presets") or {}
            if isinstance(presets, dict):
                for k, v in presets.items():
                    if isinstance(v, dict):
                        merged[k] = {**v, "isCustom": is_custom}
    return merged


def get_style_preset(style_id: str) -> dict[str, Any]:
    styles = load_style_presets()
    if style_id in styles:
        return styles[style_id]
    if "look-1" in styles:
        return styles["look-1"]
    if styles:
        return next(iter(styles.values()))
    return {
        "id": style_id or "look-1",
        "enName": "Glow World",
        "thName": "โลกเรืองแสง",
        "category": "ลุคช่อง YouTube",
        "summary": "ฉากอธิบายแนวคิดแบบเรืองแสง",
        "tokens": {
            "family": "glow-world",
            "palette": {
                "bg": "#0B0E1E",
                "bgSecondary": "#161B38",
                "fg": "#F4F7FF",
                "muted": "#9AA5CE",
                "accent": "#38BDF8",
                "accent2": "#818CF8",
                "cardBg": "#141933",
                "border": "#2A3466",
            },
            "typography": {
                "fontFamily": "Noto Sans Thai, Kanit, sans-serif",
                "titleWeight": 800,
                "subtitleStyle": "pill",
            },
            "motion": {
                "springDamping": 14,
                "springStiffness": 140,
                "transitionType": "spring",
                "parallaxStrength": 0.65,
                "glowIntensity": 0.75,
            },
            "background": {"pattern": "radial", "vignette": 0.45, "grain": 0.12},
            "promptHints": "เล่าเรื่องกระชับ ชัดเจน ทันสมัย",
        },
    }


def extract_json_object(text: str) -> dict[str, Any]:
    """Extract and parse the first valid JSON object from LLM text."""
    stripped = text.strip()
    fence = re.search(r"```(?:json)?\s*(\{.*\})\s*```", stripped, re.DOTALL)
    if fence:
        return json.loads(fence.group(1))
    first = stripped.find("{")
    last = stripped.rfind("}")
    if first != -1 and last > first:
        return json.loads(stripped[first : last + 1])
    return json.loads(stripped)


def count_narration_chars(script: Any) -> tuple[int, list[tuple[str, int]]]:
    """Count total and per-scene narration characters across all scenes."""
    if not isinstance(script, dict):
        return 0, []
    scenes = script.get("scenes")
    if not isinstance(scenes, list):
        return 0, []
    per_scene: list[tuple[str, int]] = []
    total = 0
    for idx, sc in enumerate(scenes):
        if not isinstance(sc, dict):
            continue
        sid = str(sc.get("id") or f"s{idx + 1}").strip()
        chars = len(str(sc.get("narration") or "").strip())
        per_scene.append((sid, chars))
        total += chars
    return total, per_scene


def check_script_length(script: Any, duration_sec: int) -> list[str]:
    """Check whether total narration characters exceed 1.25x of the Thai character budget."""
    if duration_sec <= 0 or not isinstance(script, dict):
        return []
    total_chars, per_scene = count_narration_chars(script)
    if not per_scene:
        return []
    budget_chars = max(1, int(round(duration_sec * NARRATION_CHARS_PER_SEC)))
    max_chars = int(round(budget_chars * SCRIPT_CHAR_TOLERANCE))
    if total_chars <= max_chars:
        return []
    cut_to_budget = total_chars - budget_chars
    cut_min = total_chars - max_chars
    per_scene_target = max(25, int(round(budget_chars / max(1, len(per_scene)))))
    scene_detail = ", ".join(f"{sid}={c}" for sid, c in per_scene)
    return [
        f"บทพากย์ (narration) ยาวเกินงบ: รวม {total_chars} ตัวอักษร "
        f"(งบเป้าหมาย {budget_chars} ตัวอักษร, เกณฑ์สูงสุด 1.25x = {max_chars} ตัวอักษร) "
        f"— ต้องตัดออก {cut_to_budget} ตัวอักษร (อย่างน้อยที่สุดต้องตัดออก {cut_min} ตัวอักษร) "
        f"ให้เหลือประมาณ {budget_chars} ตัวอักษร และห้ามเกิน {max_chars} ตัวอักษร "
        f"(เฉลี่ยซีนละ ~{per_scene_target} ตัวอักษร) พร้อมย่อ narrationPhonetic และ subtitles ให้สั้นลงตามไปด้วย "
        f"[รายซีนปัจจุบัน: {scene_detail}]"
    ]


def validate_script(script: Any, *, duration_sec: int | None = None) -> tuple[bool, list[str]]:
    errors: list[str] = []
    if not isinstance(script, dict):
        return False, ["script ต้องเป็น JSON object"]
    scenes = script.get("scenes")
    if not isinstance(scenes, list) or len(scenes) < 2:
        return False, ["scenes ต้องเป็น array ที่มีอย่างน้อย 2 ซีน"]
    seen_ids: set[str] = set()
    for idx, sc in enumerate(scenes):
        if not isinstance(sc, dict):
            errors.append(f"scenes[{idx}] ต้องเป็น object")
            continue
        sid = str(sc.get("id") or "").strip()
        if not sid:
            errors.append(f"scenes[{idx}] ขาด id")
        elif sid in seen_ids:
            errors.append(f"scenes[{idx}] มี id ซ้ำ: {sid}")
        else:
            seen_ids.add(sid)
        if not str(sc.get("narration") or "").strip():
            errors.append(f"scenes[{idx}] ({sid or '?'}) ขาด narration")
        if not str(sc.get("title") or "").strip():
            errors.append(f"scenes[{idx}] ({sid or '?'}) ขาด title")
    if duration_sec is not None and duration_sec > 0:
        errors.extend(check_script_length(script, duration_sec))
    return len(errors) == 0, errors


def normalize_script(
    script: dict[str, Any],
    request: dict[str, Any],
    preset: dict[str, Any],
) -> dict[str, Any]:
    """Ensure all required TTS + StudioScene fields exist with clean defaults."""
    topic = str(request.get("topic") or "วิดีโอสรุปความรู้").strip()
    notes = str(request.get("notes") or "").strip()
    sacred = is_sacred_request(request)
    explicit_voice = str(request.get("voice") or "").strip()
    voice = (
        explicit_voice
        or str(preset.get("defaultVoice") or "").strip()
        or str(script.get("voice") or "").strip()
        or "gemini:Charon"
    )
    religious = sacred or str(request.get("slot") or "").strip().lower() in ("islamic", "tazkiyah") or is_religious_topic(topic, notes)
    style_id_norm = str(preset.get("id") or request.get("styleId") or "").strip().lower()
    raw_script_style = str(script.get("ttsStyle") or "").strip()
    tts_style = raw_script_style or str(preset.get("defaultTtsStyle") or "storytelling")
    raw_tts_prompt = str(script.get("ttsPrompt") or preset.get("defaultTtsPrompt") or "").strip()
    tts_prompt = raw_tts_prompt or DEFAULT_TTS_PROMPT

    if style_id_norm == "look-50":
        if not explicit_voice and _is_female_voice(voice):
            voice = "gemini:Charon"
        tts_style = "religious"
        tts_prompt = MUHASABAH_TTS_PROMPT
    elif religious and not explicit_voice:
        if _is_female_voice(voice):
            voice = "gemini:Charon"
        if raw_script_style not in ("gravitas", "religious"):
            tts_style = "religious"
        tts_prompt = RELIGIOUS_TTS_PROMPT

    if sacred and _is_female_voice(voice):
        voice = "gemini:Charon"
    if sacred:
        tts_style = "religious"
        tts_prompt = RELIGIOUS_TTS_PROMPT

    if tts_prompt not in (RELIGIOUS_TTS_PROMPT, MUHASABAH_TTS_PROMPT, DEFAULT_TTS_PROMPT):
        tts_prompt = _strip_whisper_words(tts_prompt) or (RELIGIOUS_TTS_PROMPT if religious else DEFAULT_TTS_PROMPT)

    default_speed = (
        1.04
        if style_id_norm == "look-50"
        else (
            1.1
            if style_id_norm in ("look-48", "look-51")
            else (1.05 if (sacred or style_id_norm == "look-49") else 1.12)
        )
    )
    speed_raw = request.get("speed") if request.get("speed") is not None else script.get("speed", default_speed)
    try:
        speed = round(float(speed_raw), 2)
    except (TypeError, ValueError):
        speed = default_speed
    speed = max(0.85, min(1.4, speed))

    out: dict[str, Any] = {
        "title": str(script.get("title") or topic).strip(),
        "fps": int(script.get("fps") or 30),
        "width": int(script.get("width") or 1080),
        "height": int(script.get("height") or 1920),
        "voice": voice,
        "ttsModel": str(script.get("ttsModel") or "gemini-2.5-flash-preview-tts"),
        "ttsStyle": tts_style,
        "ttsPrompt": tts_prompt,
        "masterPreset": str(script.get("masterPreset") or "light"),
        "speed": speed,
        "leadInSec": float(script.get("leadInSec") if script.get("leadInSec") is not None else (0.4 if sacred else 0.35)),
        "holdEndSec": float(script.get("holdEndSec") if script.get("holdEndSec") is not None else (1.8 if sacred else 1.4)),
        "scenes": [],
    }
    if sacred:
        out["skyMode"] = _resolve_sacred_sky_mode(request, script)

    raw_scenes = script.get("scenes") or []
    total = len(raw_scenes)
    for idx, sc in enumerate(raw_scenes):
        if not isinstance(sc, dict):
            continue
        sid = re.sub(r"[^a-zA-Z0-9_-]", "_", str(sc.get("id") or f"s{idx + 1}")).strip("_") or f"s{idx + 1}"
        narration = str(sc.get("narration") or "").strip()
        phonetic = str(sc.get("narrationPhonetic") or narration).strip()
        title = str(sc.get("title") or f"ซีนที่ {idx + 1}").strip()
        subtitle = str(sc.get("subtitle") or "").strip()
        badge = str(sc.get("badge") or ("HOOK" if idx == 0 else f"{idx:02d}")).strip()

        visual = str(sc.get("visual") or "").strip().lower()
        visual = VISUAL_ALIASES.get(visual, visual)
        if visual not in VALID_VISUALS:
            if idx == 0:
                visual = "title"
            elif idx == total - 1:
                visual = "quote" if sc.get("quote") else "title"
            else:
                visual = "bullets"

        pad_default = 1.4 if idx == total - 1 else 0.35
        try:
            pad_after = float(sc.get("padAfterSec") if sc.get("padAfterSec") is not None else pad_default)
        except (TypeError, ValueError):
            pad_after = pad_default

        clean_sfx = []
        for ev in sc.get("sfx") or []:
            if isinstance(ev, dict) and str(ev.get("name") or "") in VALID_SFX:
                clean_sfx.append(
                    {
                        "name": str(ev["name"]),
                        "offsetSec": float(ev.get("offsetSec", 0.15)),
                        "volume": float(ev.get("volume", 0.24)),
                    }
                )
        if not clean_sfx:
            clean_sfx = [{"name": "soft_impact" if idx == 0 else "pop", "offsetSec": 0.12, "volume": 0.22}]

        clean_subs = []
        for sb in sc.get("subtitles") or []:
            if isinstance(sb, dict) and str(sb.get("text") or "").strip():
                item: dict[str, Any] = {"text": str(sb["text"]).strip()}
                if sb.get("highlight"):
                    item["highlight"] = str(sb["highlight"]).strip()
                clean_subs.append(item)

        scene_obj: dict[str, Any] = {
            "id": sid,
            "badge": badge,
            "title": title,
            "subtitle": subtitle,
            "narration": narration,
            "narrationPhonetic": phonetic,
            "padAfterSec": pad_after,
            "visual": visual,
            "sfx": clean_sfx,
        }
        if clean_subs:
            scene_obj["subtitles"] = clean_subs
        for opt_key in ("bullets", "stat", "steps", "compare", "quote", "icon", "highlightWord", "highlight"):
            if sc.get(opt_key) not in (None, "", [], {}):
                val = sc[opt_key]
                if opt_key == "steps" and isinstance(val, list):
                    norm_steps = []
                    for st_i, item in enumerate(val, 1):
                        if isinstance(item, dict):
                            st_title = str(item.get("title") or item.get("label") or "").strip()
                            if st_title:
                                entry: dict[str, Any] = {"step": str(item.get("step") or f"{st_i:02d}"), "title": st_title}
                                if item.get("detail"):
                                    entry["detail"] = str(item["detail"]).strip()
                                norm_steps.append(entry)
                        elif isinstance(item, str) and item.strip():
                            norm_steps.append(item.strip())
                    val = norm_steps
                scene_obj[opt_key] = val
        if scene_obj.get("highlightWord") and not scene_obj.get("highlight"):
            scene_obj["highlight"] = scene_obj["highlightWord"]
        for news_key in ("sourceUrl", "mediaQuery", "mediaLabel"):
            if isinstance(sc.get(news_key), str) and sc[news_key].strip():
                scene_obj[news_key] = sc[news_key].strip()[:400]
        if isinstance(sc.get("media"), dict) and sc["media"].get("src"):
            scene_obj["media"] = sc["media"]
        if isinstance(sc.get("flowImage"), dict) and sc["flowImage"].get("src"):
            scene_obj["flowImage"] = sc["flowImage"]
        if sc.get("ttsPrompt"):
            raw_scene_prompt = str(sc.get("ttsPrompt") or "").strip()
            if raw_scene_prompt in (RELIGIOUS_TTS_PROMPT, DEFAULT_TTS_PROMPT):
                cleaned_scene_prompt = raw_scene_prompt
            else:
                cleaned_scene_prompt = _strip_whisper_words(raw_scene_prompt)
            if cleaned_scene_prompt:
                scene_obj["ttsPrompt"] = cleaned_scene_prompt
        style_id = str(preset.get("id") or request.get("styleId") or "").strip().lower()
        direction = sanitize_direction(sc.get("direction"), style_id)
        if direction and not sacred:
            scene_obj["direction"] = direction
        for rel_k in ("source", "sourceNarrator", "arabic", "arabicMeaning"):
            rval = str(sc.get(rel_k) or "").strip()
            if rval:
                scene_obj[rel_k] = rval
        if sacred:
            raw_kind = str(sc.get("kind") or "").strip().lower()
            if raw_kind not in SACRED_KINDS:
                if idx == 0:
                    raw_kind = "hook"
                elif idx == total - 1:
                    raw_kind = "cta"
                elif sc.get("arabic") or sc.get("source"):
                    raw_kind = "evidence"
                elif idx == total - 2:
                    raw_kind = "reflection"
                else:
                    raw_kind = "meaning"
            scene_obj["kind"] = raw_kind

            raw_icon = str(sc.get("icon") or "").strip().lower()
            if raw_icon not in SACRED_ICONS:
                default_icons = ("moon", "stars", "hands", "mihrab", "clock", "door")
                raw_icon = default_icons[idx % len(default_icons)]
            scene_obj["icon"] = raw_icon
            scene_obj["badge"] = str(sc.get("badge") or f"{idx + 1:02d}").strip()

            for sk in ("source", "arabic", "arabicMeaning", "statPrefix", "statSuffix", "statLabel"):
                sval = str(sc.get(sk) or "").strip()
                if sval:
                    scene_obj[sk] = sval
            if sc.get("statValue") is not None:
                try:
                    scene_obj["statValue"] = float(sc["statValue"])
                except (TypeError, ValueError):
                    pass
        out["scenes"].append(scene_obj)
    return out


def is_news_request(request: dict[str, Any] | None) -> bool:
    return str((request or {}).get("contentMode") or "").strip().lower() == "news"


def is_sacred_request(request: dict[str, Any] | None) -> bool:
    req = request or {}
    style_id = str(req.get("styleId") or "").strip().lower()
    if style_id in PURE_WORLD_STYLES:
        return False
    return str(req.get("contentMode") or "").strip().lower() == "sacred"


def resolve_brand_mode(request: dict[str, Any] | None) -> str:
    """Resolve standard branding mode: 'yaolok' (default), 'jaisangob', 'dual', or 'none'."""
    req = request or {}
    raw = str(req.get("brand") or "").strip().lower()
    if raw in ("yaolok", "jaisangob", "dual", "none"):
        return raw
    if str(req.get("slot") or "").strip().lower() == "islamic":
        return "dual"
    if is_sacred_request(req):
        return "jaisangob"
    return "yaolok"


def _resolve_sacred_sky_mode(request: dict[str, Any] | None, script: dict[str, Any] | None = None) -> str:
    candidates = [
        (script or {}).get("skyMode"),
        (request or {}).get("skyMode"),
    ]
    style_id = str((request or {}).get("styleId") or "").strip().lower()
    if style_id.startswith("sacred-"):
        candidates.append(style_id.split("sacred-", 1)[1])
    for cand in candidates:
        val = str(cand or "").strip().lower()
        if val in SACRED_SKY_MODES:
            return val
    return "night"


def build_news_research_prompt(
    topic: str, duration_sec: int, notes: str = "", story_date: str = "", stale: list[str] | None = None
) -> str:
    extra = f"\nรายละเอียดเพิ่มเติมจากผู้ใช้: {notes}\n" if notes else ""
    if story_date:
        extra += (
            f"\nวันที่ของข่าวคือ {story_date} (ปี ค.ศ. {story_date[:4]} = พ.ศ. {int(story_date[:4]) + 543}) "
            f"ทุกข่าวต้องเกิดหรือรายงานในวันนั้นจริง ตรวจวันที่เผยแพร่ของบทความทุกลิงก์ "
            f"ห้ามใช้ข่าวปีก่อนๆ ที่บังเอิญตรงวันเดือนเดียวกัน\n"
        )
    if stale:
        extra += (
            "\n⚠️ รอบก่อนได้ข่าวเก่า (ตรวจวันที่บทความแล้วไม่ใช่ปีนี้) ห้ามใช้ข่าวเหล่านี้อีก ให้หาข่าวใหม่แทน:\n"
            + "\n".join(f"- {x}" for x in stale)
            + "\n"
        )
    return (
        f'ค้นหาข่าวจริงล่าสุดจากเว็บสำนักข่าวสำหรับหัวข้อ: "{topic}"{extra}\n'
        f"เตรียมข้อมูลสำหรับรายการข่าวสรุปความยาวประมาณ {duration_sec} วินาที ให้คนดูเข้าใจเรื่องจริง ไม่ใช่สรุปให้ท่องจำ\n"
        "สำหรับแต่ละข่าว ให้เขียนเป็นหัวข้อ Markdown แยกกัน และมีครบทุกข้อ:\n"
        "- พาดหัว และหมวด (ข่าวในประเทศ / ข่าวต่างประเทศ)\n"
        "- เกิดอะไรขึ้น ที่ไหน เมื่อไร ใครเกี่ยวข้อง (ชื่อคน/หน่วยงานจริง)\n"
        "- รายละเอียดและตัวเลขสำคัญจากแหล่งข่าว (ห้ามแต่งเอง)\n"
        "- ที่มาที่ไป/เบื้องหลังของเรื่อง และผลกระทบต่อคนทั่วไปหรือต่อประเทศ\n"
        "- ขั้นต่อไป หรือสิ่งที่ต้องติดตาม\n"
        "- URL บทความต้นฉบับ 1-2 ลิงก์ (ต้องเป็น URL จริงของหน้าข่าวนั้นโดยตรง ไม่ใช่หน้าแรกเว็บ)\n"
        "- คำค้นหาวิดีโอข่าวบน YouTube 1 วลี (ข่าวไทยใช้ภาษาไทย ข่าวต่างประเทศใช้ภาษาอังกฤษ) ที่น่าจะเจอคลิปรายงานข่าวนี้\n"
        "ห้ามใส่ส่วน 'ประเด็นจำง่าย' หรือ 'สรุปให้ท่องจำ' ตอบเป็น Markdown ภาษาไทยโดยตรง ไม่ต้องอธิบายขั้นตอนการทำงาน"
    )


def ensure_fresh_news(job_dir: Path, research_md: str, topic: str, duration_sec: int, notes: str, story_date: str) -> str:
    """Verify article publish dates; re-research once if stories are from another year; fail if too few fresh."""
    import news_media
    from datetime import date as _date

    target = _date.fromisoformat(story_date)
    log = lambda m: append_log(job_dir, m)  # noqa: E731
    write_status(job_dir, status="researching", stage="researching", progress=10, message="กำลังตรวจวันที่ของแหล่งข่าว...")
    stale, ok = news_media.check_research_freshness(research_md, target, log)
    if not stale:
        return research_md
    (job_dir / "research_stale.md").write_text(research_md + "\n", encoding="utf-8")
    append_log(job_dir, f"[news-fresh] {len(stale)} stale stories; re-researching once")
    write_status(job_dir, status="researching", stage="researching", progress=12, message="พบข่าวเก่าปนมา กำลังค้นข่าวใหม่...")
    prompt = build_news_research_prompt(topic, duration_sec, notes, story_date, stale)
    research_md, model = run_agy_with_fallback(job_dir, prompt, timeout=420, task="video.research.news")
    append_log(job_dir, f"Re-research done ({len(research_md)} chars, model={model})")
    stale2, ok2 = news_media.check_research_freshness(research_md, target, log)
    if stale2 and ok2 < 4:
        raise RuntimeError(f"AI หาข่าวของวันที่ {story_date} ได้ไม่พอ (ข่าวเก่าปนมา {len(stale2)} ข่าว, ข่าวใช้ได้ {ok2} ข่าว)")
    if stale2:
        research_md += (
            "\n\n## ⚠️ ห้ามใช้ข่าวต่อไปนี้ (ตรวจแล้วเป็นข่าวเก่า ไม่ใช่ของวันนี้)\n"
            + "\n".join(f"- {x}" for x in stale2)
            + "\n"
        )
    return research_md


def build_research_prompt(topic: str, duration_sec: int, notes: str = "", *, sacred: bool = False) -> str:
    extra = f"\nรายละเอียดเพิ่มเติมจากผู้ใช้: {notes}\n" if notes else ""
    religious_note = ""
    if sacred or is_religious_topic(topic, notes):
        religious_note = (
            "\nกติกาเพิ่มเติมสำหรับเนื้อหาศาสนาอิสลาม (สำคัญมาก):\n"
            "- ใช้เฉพาะหะดีษเศาะฮีหฺ (Sahih) หรือหะซัน (Hasan) จากตำรามาตรฐาน (บุคอรี, มุสลิม, ติรมิซี, อบูดาวูด, อันนะซาอี, อิบนุมาญะฮ์) หรืออายะฮ์อัลกุรอานเท่านั้น ห้ามใช้หะดีษเฎาะอีฟหรือเรื่องเล่าไม่มีสายรายงาน\n"
            "- ระบุแหล่งอ้างอิงให้ชัดเจน (เช่น บันทึกโดย บุคอรี 6406 · มุสลิม 2694 หรือ อัลกุรอาน ซูเราะฮ์... อายะฮ์...)\n"
            "- ให้ตัวบทภาษาอาหรับสั้นๆ ที่สำคัญพร้อมสระตัชกีลครบถ้วน และคำแปลภาษาไทยที่ถูกต้องแม่นยำ\n"
            "- ห้ามแต่งหรือเดาหมายเลขหะดีษ/อายะฮ์เอง หากไม่แน่ใจหมายเลขให้ระบุว่า \"มีรายงานในหะดีษ\" โดยไม่ต้องใส่ตัวเลข\n"
            "- แยกหลักฐานแต่ละประเด็นให้ชัดเจน ไม่นำหลายหะดีษมาปะปนกัน และไม่ใส่ตัวเลข/สถิติที่ไม่มีแหล่งยืนยัน\n"
        )
    return (
        f'ค้นหาข้อมูลล่าสุดจากเว็บเกี่ยวกับหัวข้อ: "{topic}"{extra}\n'
        f"สรุปเป็นรายงานข้อเท็จจริงภาษาไทยที่ถูกต้อง กระชับ และน่าสนใจสำหรับทำวิดีโออธิบายความยาวประมาณ {duration_sec} วินาที\n"
        "ให้จัดโครงสร้างเป็น Markdown ดังนี้:\n"
        "1. ประเด็นหลักและ Hook ที่น่าดึงดูด\n"
        "2. ข้อเท็จจริง กลไก หรือขั้นตอนสำคัญ (พร้อมตัวเลข/สถิติจริงถ้ามี)\n"
        "3. ข้อเปรียบเทียบหรือประเด็นสรุปที่คนดูจำได้ง่าย\n"
        "4. แหล่งอ้างอิง (ชื่อแหล่งและ URL ถ้ามี)\n"
        f"{religious_note}"
        "ตอบเป็น Markdown ภาษาไทยโดยตรง ไม่ต้องอธิบายขั้นตอนการทำงานของคุณ"
    )


NARRATIVE_FRAMEWORKS: list[dict[str, Any]] = [
    {
        "id": "step-by-step-mechanism",
        "name_th": "ผ่ากระบวนการทีละขั้น (ต้นทาง → กลไก → ผลลัพธ์)",
        "beats": [
            "แนะนำตัวตน/รูปร่างหน้าตาของวัตถุหรือสิ่งที่กำลังเล่าให้เห็นภาพจริง",
            "หลักการพื้นฐานทางวิทยาศาสตร์/ฟิสิกส์ที่เข้าใจง่ายใน 1 ภาพ",
            "ขั้นที่ 1–2: จุดเริ่มต้นและกระบวนการเปลี่ยนแปลง (ผ่านอะไร เกิดอะไรขึ้น)",
            "ขั้นที่ 3–4: หัวใจของกลไกเบื้องหลังที่ทำให้มันทำงานได้จริง",
            "การใช้งานจริง/ผลลัพธ์ที่ได้ + ทวนเส้นทางทั้งหมดตั้งแต่ต้นจนจบ",
        ],
    },
    {
        "id": "object-anatomy",
        "name_th": "ผ่าโครงสร้างวัตถุและหลักฟิสิกส์เบื้องหลัง",
        "beats": [
            "เปิดให้เห็นตัวตนและหน้าตาจริงของวัตถุ/ปรากฏการณ์นั้นอย่างชัดตา",
            "ผ่าเข้าไปดูโครงสร้างภายใน (ทำมาจากอะไร มีส่วนประกอบอะไรบ้าง)",
            "หลักฟิสิกส์/วิทยาศาสตร์ที่เกิดขึ้นข้างในเมื่อทำงานจริง",
            "ตัวอย่างการใช้งานจริงหรือเปรียบเทียบกับของทั่วไปให้เห็นความต่าง",
            "สรุปแก่นความรู้ทั้งหมดให้เข้าใจจบในภาพเดียว",
        ],
    },
    {
        "id": "mystery",
        "name_th": "สืบสวนไขปริศนา",
        "beats": ["ปริศนาชวนสงสัย + แสดงวัตถุ/สถานที่จริงที่เป็นศูนย์กลางเรื่อง", "เบาะแสและโครงสร้างที่ซ่อนอยู่", "กลไกหรือจุดพลิกความคาดหมาย", "เฉลยความจริงพร้อมหลักฐาน/หลักการชัดเจน", "ข้อคิดและการนำไปใช้จริง"],
    },
    {
        "id": "myth-buster",
        "name_th": "ทลายความเชื่อผิด",
        "beats": ["ความเชื่อผิดที่คุ้นเคย", "ทำไมคนถึงเชื่อแบบนั้น + เห็นวัตถุ/เหตุการณ์จริง", "กลไกวิทยาศาสตร์/หลักฐานจริงหักล้างทีละขั้น", "ความจริงที่ถูกต้องและทำงานยังไง", "ทำอย่างไรในชีวิตจริง"],
    },
    {
        "id": "before-after",
        "name_th": "เทียบโลกก่อนและหลัง",
        "beats": ["โลกยุคก่อนและข้อจำกัดเดิม (เห็นภาพอุปกรณ์/สภาพจริง)", "จุดเปลี่ยนสำคัญและกลไกที่พลิกเกม", "วิธีทำงานของสิ่งใหม่ทีละขั้น", "ผลกระทบจริงต่อชีวิตเราและสรุปจบสมบูรณ์"],
    },
    {
        "id": "human-story",
        "name_th": "เรื่องจริงผ่านตัวละครและสถานที่จริง",
        "beats": ["ตัวละครจริง/นักวิทยาศาสตร์และสถานที่จริงในเหตุการณ์", "อุปสรรคสำคัญที่ต้องเผชิญ", "จุดค้นพบ กลไก หรือทางออกที่คิดค้นขึ้น", "ผลลัพธ์ต่อโลกและบทเรียนที่ใช้ได้จริง"],
    },
    {
        "id": "zoom-in",
        "name_th": "ซูมเจาะลึกชั้นต่อชั้น",
        "beats": ["ภาพใหญ่ใกล้ตัวและรูปร่างจริงที่เห็นทุกวัน", "เจาะลึกชั้นต่อชั้นเข้าไปข้างในโครงสร้าง", "กลไกฟิสิกส์/ชีววิทยาระดับลึกเบื้องหลัง", "การทำงานร่วมกันทั้งระบบและสรุปเชื่อมกลับสู่ภาพรวม"],
    },
    {
        "id": "what-if",
        "name_th": "จำลองสถานการณ์สมมุติ",
        "beats": ["สมมุติโจทย์ท้าทายชวนคิด", "กลไกและผลลัพธ์ลูกโซ่ที่เกิดขึ้นตามหลักวิทยาศาสตร์ทีละขั้น", "เทียบกับข้อมูลจริงในธรรมชาติ/วิศวกรรม", "ข้อคิดและคำตอบสุดท้ายที่ครบจบ"],
    },
]


TAZKIYAH_NARRATIVE_ARCS: list[dict[str, Any]] = [
    {
        "id": "object-parable",
        "name_th": "อุปมาจากวัตถุใกล้ตัว 1 ชิ้น",
        "beats": ["หยิบวัตถุรูปธรรมใกล้ตัวมาเปิดฉาก (เช่น นาฬิกาทราย เข็มทิศ ตะเกียง แบตเตอรี่)", "กลไกของวัตถุนั้นที่สะท้อนสภาพใจคนเราแบบคาดไม่ถึง", "จุดเปลี่ยนมุมมองที่ทำให้เห็นความจริงชัดขึ้น", "หลักฐานอัลกุรอาน/หะดีษเศาะฮีหฺที่รองรับ", "ข้อคิดเรียบง่ายที่พกติดตัวไปใช้ได้วันนี้"],
    },
    {
        "id": "everyday-moment",
        "name_th": "ซูม 1 ชั่วขณะเล็กๆ ที่ถูกมองข้าม",
        "beats": ["พาเข้าไปอยู่ในโมเมนต์สั้นๆ 1 ฉากของวัน (เช่น 30 วิก่อนตักบีร, ตอนติดไฟแดง, ตอนปิดไฟนอน)", "สิ่งที่เกิดขึ้นเงียบๆ ในหัวใจระหว่างชั่วขณะนั้น", "มุมมองใหม่จากคำสอนอิสลามที่เปลี่ยนโมเมนต์ธรรมดาให้มีคุณค่า", "หลักฐานอัลกุรอาน/หะดีษเศาะฮีหฺ", "คำชวนลองทำครั้งต่อไปแบบสั้นและอบอุ่น"],
    },
    {
        "id": "myth-reframe",
        "name_th": "พลิกมุมคิดที่เคยเข้าใจคลาดเคลื่อน",
        "beats": ["เปิดด้วยความเชื่อหรือความเข้าใจเดิมที่หลายคนคิดแบบนั้น", "ชี้ให้เห็นว่าทำไมมุมมองเดิมถึงทำให้ใจเหนื่อยหรือหนัก", "พลิกมุมมองใหม่ด้วยปัญญาจากอิสลามที่ทำให้ใจเบาขึ้นทันที", "หลักฐานอัลกุรอาน/หะดีษเศาะฮีหฺ", "สรุปประโยคเดียวที่จำแม่น"],
    },
    {
        "id": "historical-spark",
        "name_th": "เรื่องเล่า/ถ้อยคำจากยุคสลัฟสู่ชีวิตวันนี้",
        "beats": ["เปิดด้วยเหตุการณ์จริงหรือคำสอนคมๆ จากยุคท่านนบี ﷺ / ชนรุ่นสลัฟ", "บรรยากาศและจุดพลิกที่ทำให้เรื่องนั้นลึกซึ้ง", "เชื่อมกลับมาสู่ชีวิตคนยุคปัจจุบันอย่างแนบเนียน", "หลักฐานอ้างอิงที่ตรวจสอบได้", "ข้อคิดปิดท้ายที่ตราตรึง"],
    },
    {
        "id": "two-paths",
        "name_th": "เทียบ 2 เส้นทาง / 2 สภาพใจ",
        "beats": ["วางภาพ 2 ทางเลือกหรือ 2 ปฏิกิริยาต่อสถานการณ์เดียวกัน", "ผลลัพธ์ระยะสั้นและระยะยาวที่ต่างกันอย่างชัดเจน", "กุญแจเล็กๆ ที่แยกสองเส้นทางนี้ออกจากกัน", "หลักฐานอัลกุรอาน/หะดีษเศาะฮีหฺ", "สรุปทางเลือกที่เรียบง่ายและทำได้จริง"],
    },
    {
        "id": "micro-habit",
        "name_th": "ก้าวเล็กๆ 3 ขั้นที่เปลี่ยนใจได้จริง",
        "beats": ["เปิดด้วยโจทย์จริงในชีวิตประจำวัน (ไม่ต้องทำให้รู้สึกผิด)", "ขั้นที่ 1: สิ่งเล็กที่สุดที่เริ่มได้ใน 10 วินาที", "ขั้นที่ 2–3: จังหวะต่อเนื่องที่ทำให้ใจนิ่งและมั่นคงขึ้น", "หลักฐานอัลกุรอาน/หะดีษเศาะฮีหฺที่หนุนใจ", "ปิดท้ายด้วยกำลังใจสั้นๆ"],
    },
    {
        "id": "curiosity-question",
        "name_th": "คำถามชวนคิดเชิงลึก (ไม่ใช่คำถามจับผิด)",
        "beats": ["ตั้งคำถามชวนฉุกคิดที่กระตุ้นความอยากรู้ (เช่น ทำไมหัวใจถึงสงบเมื่อ...)", "คำอธิบายเชิงเหตุผลและจิตวิทยาควบคู่หลักศาสนา", "ภาพเปรียบเทียบรูปธรรมที่ทำให้ร้องอ๋อ", "หลักฐานอัลกุรอาน/หะดีษเศาะฮีหฺ", "บทสรุปชวนเก็บไปคิดต่อ"],
    },
    {
        "id": "gentle-dialogue",
        "name_th": "บทสนทนาสั้นๆ กับใจตัวเอง",
        "beats": ["ประโยคที่ใจเรามักบอกตัวเองในวันเหนื่อยล้า", "ลองหยุดฟังเสียงนั้นอย่างเข้าใจโดยไม่รีบตัดสิน", "คำตอบที่นุ่มนวลและหนักแน่นจากทางนำของอัลลอฮ์ ﷻ", "หลักฐานอัลกุรอาน/หะดีษเศาะฮีหฺ", "ปิดท้ายด้วยความหวังและ วัลลอฮุอะอฺลัม"],
    },
]

ISLAMIC_NARRATIVE_ARCS: list[dict[str, Any]] = [
    {
        "id": "scene-first",
        "name_th": "เปิดด้วยภาพเหตุการณ์จริงก่อนเข้าหลักฐาน",
        "beats": ["วาดภาพช่วงเวลาจริงในชีวิตที่ทุกคนสัมผัสได้", "ความหมายลึกซึ้งที่ซ่อนอยู่ในช่วงเวลานั้น", "หลักฐานหะดีษ/อัลกุรอานพร้อมตัวบทอาหรับ", "วิธีน้อมนำมาใช้แบบเรียบง่าย", "ปิดท้ายด้วย วัลลอฮุอะอฺลัม"],
    },
    {
        "id": "question-reveal",
        "name_th": "ตั้งคำถามชวนสงสัยแล้วเฉลยด้วยหลักฐาน",
        "beats": ["คำถามเปิดที่ชวนใคร่ครวญ", "บริบทและที่มาของคำตอบ", "หลักฐานหะดีษ/อัลกุรอานพร้อมตัวบทอาหรับ", "ข้อคิดที่นำไปใช้ได้จริง", "ปิดท้ายด้วย วัลลอฮุอะอฺลัม"],
    },
    {
        "id": "contrast-wisdom",
        "name_th": "เทียบมุมมองดุนยากับมุมมองอาคิเราะฮ์",
        "beats": ["สิ่งที่โลกมักวัดค่า vs สิ่งที่อัลลอฮ์ ﷻ ทรงมองเห็น", "จุดเปลี่ยนมุมมองที่ทำให้ใจสงบ", "หลักฐานหะดีษ/อัลกุรอานพร้อมตัวบทอาหรับ", "ก้าวเล็กๆ ในชีวิตประจำวัน", "ปิดท้ายด้วย วัลลอฮุอะอฺลัม"],
    },
    {
        "id": "hidden-blessing",
        "name_th": "ความเมตตาที่ซ่อนอยู่ในเรื่องเล็กๆ",
        "beats": ["ชี้ให้เห็นนิอฺมะฮ์หรือความเมตตาที่เรามักมองข้าม", "ความหมายและคุณค่าที่แท้จริง", "หลักฐานหะดีษ/อัลกุรอานพร้อมตัวบทอาหรับ", "การขอบคุณและการปฏิบัติ", "ปิดท้ายด้วย วัลลอฮุอะอฺลัม"],
    },
    {
        "id": "prophetic-habit",
        "name_th": "ซุนนะฮ์เรียบง่ายที่ทำได้ทันทีวันนี้",
        "beats": ["เปิดด้วยจริยวัตรสั้นๆ ของท่านนบี ﷺ ที่ใกล้ตัว", "ผลลัพธ์ต่อจิตใจและชีวิตประจำวัน", "หลักฐานหะดีษ/อัลกุรอานพร้อมตัวบทอาหรับ", "ขั้นตอนง่ายๆ สำหรับคืนนี้/วันนี้", "ปิดท้ายด้วย วัลลอฮุอะอฺลัม"],
    },
    {
        "id": "word-deep-dive",
        "name_th": "เจาะความหมายลึกซึ้งของ 1 คำสำคัญ",
        "beats": ["หยิบ 1 คำสำคัญในอัลกุรอาน/หะดีษมาเปิดประเด็น", "รากความหมายที่ลึกกว่าที่หลายคนคุ้นเคย", "หลักฐานหะดีษ/อัลกุรอานพร้อมตัวบทอาหรับ", "ความหมายต่อหัวใจเราในวันนี้", "ปิดท้ายด้วย วัลลอฮุอะอฺลัม"],
    },
]


def _select_narrative_framework(
    topic: str,
    override_id: str | None = None,
    date_str: str | None = None,
    mode: str = "general",
) -> dict[str, Any]:
    """Deterministically select a narrative framework from hash(topic + date), with optional id override."""
    pool = (
        TAZKIYAH_NARRATIVE_ARCS
        if mode == "tazkiyah"
        else (ISLAMIC_NARRATIVE_ARCS if mode == "sacred" else NARRATIVE_FRAMEWORKS)
    )
    if override_id:
        wanted = str(override_id).strip().lower()
        for fw in (pool + NARRATIVE_FRAMEWORKS + TAZKIYAH_NARRATIVE_ARCS + ISLAMIC_NARRATIVE_ARCS):
            if fw["id"] == wanted:
                return fw
    day = (date_str or datetime.now().strftime("%Y-%m-%d")).strip()
    digest = hashlib.sha256(f"{mode}|{topic.strip()}|{day}".encode("utf-8")).digest()
    seed = int.from_bytes(digest[:8], "big")
    if mode == "general":
        # Bias science/physics/object/mechanism topics toward rich visual explainer arcs
        sci_re = re.compile(
            r"(ฟิสิกส์|เคมี|วัสดุ|กลไก|ทำงานยังไง|โครงสร้าง|ฉนวน|แบต|ชิป|เซนเซอร์|คลื่น|แสง|เสียง|ไฟฟ้า|"
            r"มอเตอร์|เครื่อง|โรงงาน|กลั่น|กรอง|ควอนตัม|นาโน|อวกาศ|ดาวเทียม|อวัยวะ|เซลล์|สมอง|หัวใจ|เลือด|กล้ามเนื้อ|ฟัน|"
            r"aerogel|laser|radar|plasma|quantum|battery|sensor|motor|engine)",
            re.IGNORECASE,
        )
        if sci_re.search(topic):
            sci_pool = [fw for fw in pool if fw["id"] in ("step-by-step-mechanism", "object-anatomy", "zoom-in", "mystery", "before-after")]
            if sci_pool:
                return random.Random(seed).choice(sci_pool)
    return random.Random(seed).choice(pool)


def build_script_prompt(
    topic: str,
    research_md: str,
    preset: dict[str, Any],
    duration_sec: int,
    scene_count: int,
    notes: str = "",
    retry_errors: list[str] | None = None,
    previous_output: str | None = None,
    news: bool = False,
    sacred: bool = False,
    sky_mode: str = "night",
) -> str:
    tokens = preset.get("tokens") or {}
    family = tokens.get("family", "glow-world")
    prompt_hints = tokens.get("promptHints", "")
    style_desc = (
        f"{preset.get('thName', '')} ({preset.get('enName', '')}) "
        f"[หมวด: {preset.get('category', '')}, family: {family}] — {preset.get('summary', '')}"
    )
    total_chars = int(round(duration_sec * NARRATION_CHARS_PER_SEC))
    max_total_chars = int(round(total_chars * SCRIPT_CHAR_TOLERANCE))
    per_scene_chars = max(25, int(round(total_chars / max(1, scene_count))))
    max_per_scene_chars = max(per_scene_chars + 5, int(round(max_total_chars / max(1, scene_count))))
    extra = f"\nคำสั่งเพิ่มเติมจากผู้ใช้: {notes}\n" if notes else ""
    religious = sacred or is_religious_topic(topic, notes)
    example_tts_style = "religious" if religious else ("gravitas" if news else "storytelling")
    min_news_chars = int(round(total_chars * 0.80))

    retry_block = ""
    if retry_errors:
        retry_block = (
            "\n⚠️ คำตอบรอบก่อนไม่ผ่านการตรวจสอบ กรุณาแก้ไขข้อผิดพลาดต่อไปนี้ทั้งหมด:\n"
            + "\n".join(f"- {e}" for e in retry_errors)
            + "\n"
        )
        if previous_output:
            retry_block += f"\nผลลัพธ์รอบก่อน:\n{previous_output[:16000]}\n"

    if sacred:
        sacred_scene_count = max(5, min(7, scene_count))
        sacred_per_scene = max(35, int(round(total_chars / sacred_scene_count)))
        sacred_max_per_scene = max(sacred_per_scene + 10, int(round(max_total_chars / sacred_scene_count)))
        sacred_fw = _select_narrative_framework(topic, mode="sacred")
        sacred_beats = " → ".join(sacred_fw["beats"])
        return (
            "คุณคือนักเขียนบทวิดีโอสั้นอิสลามแนวสารคดีจิตวิญญาณ (9:16 1080x1920) สำหรับเทมเพลต SacredStoryReel (แนวคลิปหนึ่งในสามสุดท้ายของค่ำคืน)\n"
            f'หัวข้อ: "{topic}"\n'
            f"บรรยากาศท้องฟ้า (skyMode): {sky_mode}\n"
            f"กรอบการเล่าเรื่องของคลิปนี้ ({sacred_fw['id']}: {sacred_fw['name_th']}): {sacred_beats}\n"
            f"ความยาวเป้าหมาย: {duration_sec} วินาที | จำนวนซีนที่ต้องเขียน: {sacred_scene_count} ซีน\n"
            "งบความยาวบทพากย์ (narration) — กฎเหล็กห้ามเกินเด็ดขาด:\n"
            f"- เป้าหมาย narration รวมทุกซีน: ประมาณ {total_chars} ตัวอักษร (ขีดจำกัดสูงสุดเด็ดขาด: ห้ามเกิน {max_total_chars} ตัวอักษร)\n"
            f"- ความยาวต่อซีน: เฉลี่ยซีนละ ~{sacred_per_scene} ตัวอักษร (ไม่เกิน {sacred_max_per_scene} ตัวอักษร)\n"
            f"{extra}"
            f"\n=== ข้อมูลจากการค้นคว้า (research.md) ===\n{research_md[:8000]}\n"
            f"{retry_block}\n"
            "=== กติกาเฉพาะ SacredStoryReel (ต้องปฏิบัติตามทุกข้อ) ===\n"
            f"1. โครงเรื่อง 1 ซีนต่อ 1 ประเด็น เล่าตามกรอบ \"{sacred_fw['name_th']}\" ({sacred_beats}) อย่างสร้างสรรค์ ห้ามใช้แพทเทิร์นพูดซ้ำจำเจ (เช่น ถามให้รู้สึกผิดแล้วปลอบใจซ้ำๆ) ให้เปลี่ยนมุมเปิดและจังหวะเล่าให้สดใหม่ตามเนื้อหาแต่ละเรื่อง\n"
            "2. ใช้เฉพาะหะดีษเศาะฮีหฺ/หะซัน หรืออัลกุรอานที่ตรวจสอบได้จาก research.md เท่านั้น ห้ามแต่งเลขหะดีษหรืออายะฮ์เองเด็ดขาด\n"
            "3. ซีนหลักฐาน (kind='evidence') ต้องใส่ field \"source\" (เช่น 'บันทึกโดย บุคอรี 6406 · มุสลิม 2694'), \"arabic\" (ตัวบทอาหรับแท้พร้อมสระตัชกีล), และ \"arabicMeaning\" (คำแปลไทย)\n"
            "4. ซีนปิด (kind='cta') ให้จบด้วย \"วัลลอฮุอะอฺลัม\" และใส่ \"arabic\": \"وَاللَّهُ أَعْلَمُ\", \"arabicMeaning\": \"“และอัลลอฮ์ ﷻ ทรงรู้ดียิ่ง”\"\n"
            "5. ห้ามวาดหรือเอ่ยถึงภาพใบหน้ามนุษย์/นบี ห้ามโทนสยองขวัญ/ลึกลับ ห้ามกระซิบหรือ ASMR ใช้ระดับเสียงปกติชัดเจนตั้งแต่คำแรก\n"
            "6. ใช้คำไทยให้สม่ำเสมอ: อัลลอฮ์ ﷻ, ศ็อลลัลลอฮุอะลัยฮิวะซัลลัม (หรือ ﷺ), ร็อกอะฮ์, เศาะดะเกาะฮ์\n"
            "7. ซับไตเติล (subtitles) แต่ละท่อนต้องไม่เกิน 18 ตัวอักษรไทย ตัดแบ่งตามขอบคำ/วลี ครอบคลุมบทพูดทั้งซีน\n\n"
            "=== กติการูปแบบ JSON ที่ต้องตอบ ===\n"
            "ตอบเป็น JSON object เดียวเท่านั้น (ใส่ใน ```json ... ``` ได้) ห้ามมีข้อความอธิบายอื่น โครงสร้าง:\n"
            "{\n"
            '  "title": "ชื่อคลิปภาษาไทยสุภาพและชวนคิด",\n'
            f'  "skyMode": "{sky_mode}",\n'
            '  "fps": 30,\n'
            '  "width": 1080,\n'
            '  "height": 1920,\n'
            '  "voice": "gemini:Charon",\n'
            '  "ttsModel": "gemini-2.5-flash-preview-tts",\n'
            '  "ttsStyle": "religious",\n'
            f'  "ttsPrompt": {json.dumps(RELIGIOUS_TTS_PROMPT, ensure_ascii=False)},\n'
            '  "masterPreset": "light",\n'
            '  "speed": 1.05,\n'
            '  "leadInSec": 0.4,\n'
            '  "holdEndSec": 1.8,\n'
            '  "scenes": [\n'
            "    {\n"
            '      "id": "s1_hook",\n'
            f'      "kind": "{" | ".join(SACRED_KINDS)}",\n'
            f'      "icon": "{" | ".join(SACRED_ICONS)}",\n'
            '      "badge": "01",\n'
            '      "title": "หัวข้อบนจอสั้นกระชับตรงเสียงพูด",\n'
            '      "subtitle": "คำขยาย 1 บรรทัด",\n'
            '      "highlight": "คำเด่นที่จะไล่สีทอง",\n'
            '      "source": "แหล่งอ้างอิง (ใส่ในซีนหลักฐานและซีนปิด)",\n'
            '      "arabic": "ตัวบทอาหรับพร้อมตัชกีล (ใส่ในซีนหลักฐาน/ซีนปิด ถ้าไม่มีให้ละเว้น)",\n'
            '      "arabicMeaning": "คำแปลไทยของตัวบทอาหรับ",\n'
            '      "narration": "บทพากย์ภาษาไทยสุภาพ สำรวม เต็มเสียง",\n'
            '      "narrationPhonetic": "คำอ่านภาษาไทยที่ชัดเจนสำหรับคำทับศัพท์อาหรับ",\n'
            '      "padAfterSec": 0.5,\n'
            '      "subtitles": [{"text": "ไม่เกิน 18 ตัวอักษร", "highlight": "คำเน้น"}],\n'
            '      "sfx": [{"name": "riser", "offsetSec": 0.0, "volume": 0.18}, {"name": "shimmer", "offsetSec": 2.6, "volume": 0.22}]\n'
            "    }\n"
            "  ]\n"
            "}\n"
            f"sfx.name ต้องเลือกจากรายการนี้เท่านั้น: {', '.join(VALID_SFX)}"
        )

    fw_override = (
        str(preset.get("_narrativeFramework") or preset.get("narrativeFramework") or "").strip().lower() or None
    )
    if not fw_override and notes:
        fw_match = re.search(r"narrativeFramework\s*[:=]\s*([a-z0-9_-]+)", notes, re.IGNORECASE)
        if fw_match:
            fw_override = fw_match.group(1).lower()
    preset_sid = str(preset.get("id") or "").strip().lower()
    fw_mode = "tazkiyah" if (preset_sid == "look-50" or "tazkiyah" in (notes or "").lower() or "มุหาสะบะฮ์" in (notes or "")) else "general"
    selected_fw = _select_narrative_framework(topic, override_id=fw_override, mode=fw_mode)
    fw_beats_str = (
        " → ".join(selected_fw["beats"])
        if isinstance(selected_fw["beats"], (list, tuple))
        else str(selected_fw["beats"])
    )

    clarity_rules = (
        f"\n=== กรอบการเล่าเรื่องและกติกาความชัดเจนของเนื้อหา ({selected_fw['id']}: {selected_fw['name_th']}) ===\n"
        f"- กรอบเล่าเรื่องของคลิปนี้คือ \"{selected_fw['name_th']}\" ({selected_fw['id']}): "
        f"Hook (3 วินาทีแรก) → {fw_beats_str} → Closing (สรุปปิดท้ายทวนภาพรวมให้จบสมบูรณ์)\n"
        "- **กฎความสร้างสรรค์และห้ามซ้ำแพทเทิร์น (สำคัญมาก):** ห้ามใช้โครงสร้างคำพูดสำเร็จรูปซ้ำซาก (เช่น ห้ามวนสูตร ถามให้รู้สึกผิด → ปลอบใจ 'ไม่ได้บอกว่าเราไม่ดีนะ' → ถามใหม่ → ให้เหตุผล) ให้คิดวิธีเปิดเรื่อง มุมเปรียบเทียบ จังหวะการเล่า และวัตถุภาพใหม่ให้เข้ากับเนื้อหาเฉพาะของคลิปนี้จริงๆ\n"
        "- **กฎภาพประกอบวัตถุ/กลไก/สถานที่ (Visual Grounding — ห้ามทำคลิปที่มีแต่ตัวเลขสถิติลอยๆ เด็ดขาด):**\n"
        "  1) ถ้าเรื่องเกี่ยวกับ **วัตถุ วัสดุ เครื่องมือ อวัยวะ หรือสิ่งประดิษฐ์**: ซีนต้นเรื่องต้องอธิบายให้ชัดว่ามันคืออะไร รูปร่างหน้าตาเป็นยังไง ทำมาจากอะไร ไม่ใช่ข้ามไปโยนแต่ตัวเลขสถิติเลย!\n"
        "  2) ถ้าเรื่องเกี่ยวกับ **ฟิสิกส์ วิทยาศาสตร์ ชีววิทยา หรือกระบวนการทำงาน**: ต้องเล่าเหตุ-ผลทีละขั้นอย่างชัดเจนว่า เริ่มจากจุดไหน → ผ่านขั้นตอนหรือกลไกอะไร → เกิดอะไรขึ้นระดับแรง/ความร้อน/พลังงาน/เซลล์ → ได้ผลลัพธ์ยังไง (เหมือนคลิปอธิบาย 'โรงงานเปลี่ยนน้ำทะเลเป็นเกลือ' ที่เห็นชัดตั้งแต่สูบน้ำ → กรอง → ตาก → ต้มสุญญากาศ → อบแห้ง → บรรจุ)\n"
        "  3) ถ้าเรื่องเกี่ยวกับ **นักวิทยาศาสตร์ บุคคล หรือเหตุการณ์ประวัติศาสตร์**: ต้องเล่าสถานที่จริง ยุคสมัย บริบท และสั่งวาดภาพสถานที่/สถาปัตยกรรม/อุปกรณ์ในยุคนั้นให้เห็นภาพ\n"
        "  4) **จำกัดซีนตัวเลขสถิติล้วน (`visual: 'stat'`) ไม่เกิน 1 ซีนต่อทั้งคลิป!** ซีนส่วนใหญ่ (อย่างน้อย 70% ของคลิป) ต้องเป็นซีนอธิบายภาพวัตถุหรือแผนภาพกลไก (`visual: 'title'`, `'icon'`, `'steps'`, `'bullets'`) ที่ระบุ `direction.propBrief` ละเอียดว่าควรวาดวัตถุอะไร ผ่าตัดขวางตรงไหน มีลูกศรไหลจากไหนไปไหน\n"
        "- (ก) ทุกซีนต้องมีข้อมูลขึ้นจอ (onScreen payload) ที่จับต้องได้เสมอ: ชื่อวัตถุ/ส่วนประกอบ (`direction.propBrief` + `direction.beats`), ลำดับขั้นตอน (`steps`), การเปรียบเทียบ A vs B (`compare`), หรือตัวเลขสำคัญ (`stat` — ใช้เฉพาะซีนที่จำเป็นจริงๆ)\n"
        "- (ข) ห้ามมีซีนที่มีแต่คำบรรยายนามธรรมลอยๆ หรือเล่าไม่จบแล้วตัดห้วน ทุกซีนต้องเขียนบทพากย์เป็นประโยคสมบูรณ์ที่เชื่อมร้อยกันเป็นเรื่องเดียวตั้งแต่ต้นจนจบ\n"
        "- (ค) ใช้ตัวอย่าง สถานการณ์ หรือฉากเปรียบเทียบที่เป็นรูปธรรมในชีวิตคนไทย เพื่อให้คนดูเห็นภาพทันที\n"
        "- (ง) Hook ใน 3 วินาทีแรกของซีนเปิดต้องเป็นคำถามชวนสงสัยหรือข้อเท็จจริงที่ทำให้คนดูสะดุดหยุดดูทันที (ด้วยน้ำเสียงปกติชัดเจน ห้ามกระซิบ) ห้ามเปิดด้วยคำจำเจอย่าง 'วันนี้เราจะมาพูดถึง' หรือ 'สวัสดีครับ วันนี้...' เด็ดขาด\n"
        "- หนึ่งซีนต่อหนึ่งประเด็นเท่านั้น (One idea per scene) ห้ามอัดหลายประเด็นในซีนเดียว\n"
        "- ทุกซีนต้องเชื่อมโยงต่อเนื่องจากซีนก่อนหน้าตามจังหวะของกรอบเล่าเรื่องอย่างมีเหตุผล ไม่กระโดดข้ามประเด็น\n"
        "- ซับไตเติล (subtitles) แต่ละท่อนต้องไม่เกิน 18 ตัวอักษรภาษาไทย และต้องตัดแบ่งที่ขอบคำหรือวลีที่อ่านเข้าใจง่าย (ห้ามตัดกลางคำ)\n"
        "- ข้อความหัวข้อบนจอ (title) ต้องตรงกับสิ่งที่กำลังพูดในซีนนั้น\n"
        "- ห้ามใส่ตัวเลขหรือสถิติใดๆ ที่ไม่มีอยู่ในข้อมูลจากการค้นคว้า (research.md)\n"
    )
    if news:
        clarity_rules = (
            "\n=== กติกาสำหรับรายการข่าว (สำคัญกว่ากติกาทั่วไป) ===\n"
            "- นี่คือรายการข่าวทีวีที่อธิบายให้ผู้ชมเข้าใจรายละเอียดของข่าวในระดับหนึ่ง ไม่ใช่สไลด์สรุปผู้บริหาร และไม่ใช่สรุปให้นักเรียนท่องจำ: ห้ามมีซีน 'จำง่าย', 'สรุป 3 คำ', takeaway หรือคำคมเด็ดขาด\n"
            "- โครงเรื่อง: ซีนเปิด (เปิดเข้าข่าวที่กระทบผู้ชมมากที่สุดในประโยคแรกทันที ห้ามทักทายหรือแนะนำรายการ บอกวันที่สั้นๆ แล้วพรีวิวข่าวเด่น) → ข่าวละ 2 ซีนติดกัน → ซีนปิดสั้นๆ\n"
            f"- ความละเอียดของเนื้อหาสำคัญมาก: ความยาว narration รวมทั้งคลิปต้องไม่ต่ำกว่า {min_news_chars} ตัวอักษร และแต่ละซีนของตัวข่าวต้องยาวประมาณ {max(120, per_scene_chars - 15)}–{max_per_scene_chars} ตัวอักษร (พูดต่อเนื่อง 3–4 ประโยคสมบูรณ์ ไม่ตัดสั้นห้วน)\n"
            "- ซีนแรกของแต่ละข่าว: เล่าให้เห็นภาพชัดเจนว่าเกิดอะไรขึ้น ที่ไหน เมื่อไร ใครหรือหน่วยงานใดเกี่ยวข้อง ลำดับเหตุการณ์และตัวเลขสำคัญเป็นอย่างไร\n"
            "- ซีนที่สองของข่าวเดียวกัน: ขยายความเบื้องหลังที่มาที่ไป สาเหตุ ผลกระทบต่อประชาชน เศรษฐกิจ หรือสังคม ท่าทีการรับมือของหน่วยงาน และสิ่งที่ต้องจับตาต่อ\n"
            "- narration เป็นภาษาพูดแบบผู้ประกาศข่าวมืออาชีพ ประโยคสมบูรณ์ลื่นไหลต่อเนื่องเป็นเรื่องราวเดียวกัน ห้ามเขียนเป็นวลีสั้นห้วนหรือรายการหัวข้อ\n"
            "- ใช้คำเชื่อมระหว่างข่าวอย่างเป็นธรรมชาติ เช่น 'ไปต่อกันที่ข่าวเศรษฐกิจครับ', 'ข้ามไปดูสถานการณ์ต่างประเทศกันบ้าง'\n"
            "- ทุกซีนข่าวต้องมี field เพิ่ม: \"sourceUrl\" (URL หน้าข่าวจริงจาก research), \"mediaQuery\" (คำค้นวิดีโอข่าวบน YouTube จาก research — ซีนที่ 1 และ 2 ของข่าวเดียวกันต้องใช้ค่าเดียวกันทุกตัวอักษร), \"mediaLabel\" (\"ข่าวในประเทศ\" หรือ \"ข่าวต่างประเทศ\")\n"
            "- ซีนข่าวต้องมี bullets 3 ข้อ เป็นข้อเท็จจริงสำคัญสั้นๆ (ไม่เกิน 42 ตัวอักษรต่อข้อ) ที่สอดคล้องกับเนื้อข่าว เพื่อแสดงประกอบใต้ภาพ/คลิปข่าว\n"
            "- title คือพาดหัวข่าวที่สื่อความชัดเจน (ไม่เกิน 38 ตัวอักษร) subtitle คือคำโปรยขยายความ 1 บรรทัด\n"
            "- ซับไตเติล (subtitles) แต่ละท่อนไม่เกิน 18 ตัวอักษร ตัดแบ่งที่ขอบคำให้อ่านง่าย และครอบคลุมเนื้อหาที่พูดครบถ้วน\n"
            "- ห้ามใส่ตัวเลขหรือข้อเท็จจริงที่ไม่มีอยู่ใน research.md\n"
        )
    if religious:
        clarity_rules += (
            "- [เฉพาะเนื้อหาศาสนา] ระบุแหล่งอ้างอิงให้ชัดเจนตามที่มีในข้อมูลค้นคว้า (เช่น \"บันทึกโดยบุคอรี หมายเลข ...\") ห้ามแต่งหรือเดาหมายเลขหะดีษหรืออายะฮ์เองเด็ดขาด หากไม่แน่ใจหมายเลขให้เขียนว่า \"มีรายงานในหะดีษ\" โดยไม่ต้องใส่ตัวเลข\n"
            "- [เฉพาะเนื้อหาศาสนา] ห้ามนำหลายหะดีษมาปะปนกันในซีนเดียวกัน\n"
            "- [เฉพาะเนื้อหาศาสนา] ใช้น้ำเสียงและภาษาที่สุภาพ สำรวม ให้เกียรติ ไม่เร้าอารมณ์เกินจริง และไม่ทำโทนลึกลับหรือน่ากลัว (horror)\n"
            "- [เฉพาะเนื้อหาศาสนา] ใช้เสียงผู้ชาย (\"voice\": \"gemini:Charon\") และ \"ttsStyle\": \"religious\" พูดด้วยระดับเสียงปกติชัดเจนตั้งแต่คำแรก\n"
        )

    return (
        "คุณคือนักเขียนบทวิดีโอสั้นแนวตั้ง (9:16 1080x1920) มืออาชีพภาษาไทย\n"
        f'หัวข้อ: "{topic}"\n'
        f"สไตล์ภาพที่เลือก: {style_desc}\n"
        f"คำแนะนำสไตล์: {prompt_hints}\n"
        f"ความยาวเป้าหมาย: {duration_sec} วินาที | จำนวนซีนที่ต้องเขียน: {scene_count} ซีน\n"
        f"งบความยาวบทพากย์ (narration) — กฎเหล็กห้ามเกินเด็ดขาด:\n"
        f"- อัตราพูดจริงของ TTS ภาษาไทยที่ speed 1.12 อยู่ที่ประมาณ {NARRATION_CHARS_PER_SEC} ตัวอักษร/วินาที (วัดจริง ~808 ตัวอักษร = ~78 วินาที)\n"
        f"- เป้าหมาย narration รวมทุกซีน: ประมาณ {total_chars} ตัวอักษร (ขีดจำกัดสูงสุดเด็ดขาด: ห้ามเกิน {max_total_chars} ตัวอักษร — เกินถือว่าไม่ผ่าน)\n"
        f"- ความยาวต่อซีน: เฉลี่ยซีนละ ~{per_scene_chars} ตัวอักษร (ขีดจำกัดสูงสุดต่อซีน: ห้ามเกิน {max_per_scene_chars} ตัวอักษร{'' if news else ' หรือประมาณ 1-2 ประโยคสั้นกระชับ'})\n"
        + (
            "- ใช้งบตัวอักษรให้เต็ม เล่ารายละเอียดข่าวให้คนดูเข้าใจเรื่องจริง และเขียน narrationPhonetic ให้ตรงกับ narration\n"
            if news
            else "- เขียนให้สั้น คม กระชับ ไม่เกริ่นเยิ่นเย้อ และเขียน narrationPhonetic ให้สั้นกระชับใกล้เคียงกับ narration\n"
        )
        + f"{extra}"
        f"\n=== ข้อมูลจากการค้นคว้า (research.md) ===\n{research_md[:20000 if news else 6000]}\n"
        f"{retry_block}\n"
        "=== กติการูปแบบ JSON ที่ต้องตอบ ===\n"
        "ตอบเป็น JSON object เดียวเท่านั้น (ใส่ใน ```json ... ``` ได้) ห้ามมีข้อความอธิบายอื่น โครงสร้าง:\n"
        "{\n"
        '  "title": "ชื่อคลิปภาษาไทยสั้นกระชับน่าคลิก",\n'
        '  "fps": 30,\n'
        '  "width": 1080,\n'
        '  "height": 1920,\n'
        '  "voice": "gemini:Charon",\n'
        '  "ttsModel": "gemini-2.5-flash-preview-tts",\n'
        f'  "ttsStyle": "{example_tts_style}",\n'
        '  "ttsPrompt": "...",\n'
        '  "masterPreset": "light",\n'
        '  "speed": 1.12,\n'
        '  "leadInSec": 0.35,\n'
        '  "holdEndSec": 1.4,\n'
        '  "scenes": [\n'
        "    {\n"
        '      "id": "s1_hook",\n'
        '      "badge": "HOOK",\n'
        '      "title": "หัวข้อสั้น 3-7 คำ",\n'
        '      "subtitle": "คำขยายสั้นๆ",\n'
        '      "narration": "บทพากย์ภาษาไทยธรรมชาติ",\n'
        '      "narrationPhonetic": "บทพากย์ที่เขียนคำอ่านภาษาไทยให้ TTS อ่านชัด เช่น ซีพียู แรม เอไอ",\n'
        '      "padAfterSec": 0.35,\n'
        '      "visual": "title | bullets | stat | steps | compare | quote | icon",\n'
        '      "highlightWord": "คำเด่นในซีน",\n'
        '      "icon": "cpu | bolt | spark | chart | shield | globe | rocket | clock | brain | layers",\n'
        '      "bullets": ["ข้อ 1", "ข้อ 2", "ข้อ 3"],\n'
        '      "stat": {"value": "3.5B", "label": "รอบต่อวินาที", "unit": "Hz"},\n'
        '      "steps": [{"step": "01", "title": "ขั้นที่ 1", "detail": "รายละเอียดสั้น"}],\n'
        '      "compare": {"leftTitle": "แบบเก่า", "leftItems": ["..."], "rightTitle": "แบบใหม่", "rightItems": ["..."]},\n'
        '      "quote": {"text": "คำคมหรือข้อสรุปเด่น", "author": "แหล่งที่มา"},\n'
        + (
            '      "arabic": "ตัวบทอาหรับแท้พร้อมสระตัชกีล (ใส่เฉพาะซีนหลักฐานหะดีษ/อายะฮ์ ใช้ | แบ่งบรรทัด)",\n'
            '      "source": "แหล่งอ้างอิงจริง เช่น บันทึกโดย บุคอรี 652 · มุสลิม 1914",\n'
            '      "sourceNarrator": "ชื่อผู้รายงาน เช่น รายงานโดย อบูฮุร็อยเราะฮ์ ร.ฎ.",\n'
            if religious
            else ""
        )
        + '      "subtitles": [{"text": "ซับสั้นๆ 1 บรรทัด", "highlight": "คำเน้น"}],\n'
        '      "sfx": [{"name": "soft_impact", "offsetSec": 0.15, "volume": 0.24}]\n'
        "    }\n"
        "  ]\n"
        "}\n"
        "ข้อกำหนดสำคัญ:\n"
        f"- ต้องมีซีนครบ {scene_count} ซีน id ไม่ซ้ำกัน (เช่น s1_hook, s2_..., ..., s{scene_count}_outro)\n"
        f"- [ขีดจำกัดความยาวบังคับ] ความยาว narration รวมทุกซีนต้องไม่เกิน {max_total_chars} ตัวอักษร (เป้าหมาย ~{total_chars} ตัวอักษร, ซีนละไม่เกิน {max_per_scene_chars} ตัวอักษร)\n"
        "- ทุกซีนต้องมี id, title, narration, visual ที่ไม่ว่าง และเลือกใส่ field ภาพ (bullets/stat/steps/compare/quote) ให้ตรงกับ visual ของซีนนั้นๆ อย่างหลากหลาย\n"
        "- ซีนแรกควรใช้ visual='title' ซีนสุดท้ายใช้ visual='quote' หรือ 'title' และ padAfterSec=1.4\n"
        f"- sfx.name ต้องเลือกจากรายการนี้เท่านั้น: {', '.join(VALID_SFX)}\n"
        "- ห้ามใส่เครื่องหมายพิเศษที่อ่านยากใน narrationPhonetic ให้ถอดคำทับศัพท์เป็นภาษาไทยที่อ่านออกเสียงถูกต้อง\n"
        + clarity_rules
        + (
            build_direction_rules(scene_count, str(preset.get("id") or "").strip().lower())
            if (
                str(preset.get("id") or "").strip().lower() in ILLUSTRATED_STYLES
                or str(preset.get("id") or "").strip().lower() in STYLE_DIRECTOR_SHOTS
                or str(preset.get("id") or "").strip().lower() in GENERIC_PROP_STYLES
            )
            else ""
        )
    )


def build_direction_rules(scene_count: int, style_id: str | None = None) -> str:
    """Extra staging instructions for illustrated and style-directed styles."""
    sid = str(style_id or "").strip().lower()
    if sid in STYLE_DIRECTOR_SHOTS:
        is_pure = sid in PURE_WORLD_STYLES
        shots_map = dict(STYLE_DIRECTOR_SHOTS[sid]) if is_pure else {**STYLE_DIRECTOR_SHOTS[sid], **DATA_DIRECTOR_SHOTS}
        shot_ids = ", ".join(shots_map.keys())
        shot_desc = "\n".join(f"  - {k}: {v}" for k, v in shots_map.items())
        extra_style_rules = ""
        if sid == "look-47":
            extra_style_rules = (
                "- สไตล์ไดโอรามา v2 (look-47 — ห้ามกล่องสี่เหลี่ยมซ้ำซาก!): ระบบเรนเดอร์วัตถุเฉพาะเรื่องด้วย AI (`scene_props.py`) ทุกช็อตแล้ว!\n"
                "- **บังคับใส่ \"propBrief\" ให้ละเอียดทุกซีน** บรรยายรูปร่างจริงของวัตถุ/หน้าตัด/กลไก/สถานที่ที่เห็นปุ๊บเข้าใจเลย (เช่น ซุ้มโค้ง, ถ้วยดินเผา, หน้าตัดชั้นดิน, เลนส์, ใบพัด, อวัยวะ) "
                "และ **ห้ามสั่งให้วาดเป็นแค่กล่องสี่เหลี่ยมซ้อนๆ หรือหอคอยบล็อก!**\n"
                "- **สลับช็อตให้สร้างสรรค์และหลากหลาย ห้ามใช้ช็อตเดียวกันติดกัน 2 ซีน!**\n"
                "  - ซีนเปิด: diorama-build-title หรือ diorama-stage-diorama\n"
                "  - กลไก/วิทยาศาสตร์/ฟิสิกส์: สลับใช้ diorama-cutaway-lens (แว่นขยายผ่าตัดขวาง), diorama-flow-path (เส้นทางกระบวนการ S-curve), diorama-prop-hero (สลับ 4 เลย์เอาต์)\n"
                "  - เหตุการณ์/ประวัติศาสตร์/เรื่องเล่า: diorama-stage-diorama, diorama-flow-path, diorama-prop-hero\n"
                "  - ขั้นตอน: diorama-steps-stack (โหนดวงกลมเชื่อมเส้นประ)\n"
                "  - ตัวเลขสถิติ: diorama-measure-stat (ใช้เฉพาะซีนที่มี field \"stat\" จริงๆ เท่านั้น! ห้ามใส่กับซีนที่ไม่มี stat)\n"
                "  - เปรียบเทียบ: diorama-compare-twin (แท่นคู่เทียบ 2 วัตถุต่างกันจริง — บรรยายทั้ง 2 ฝั่งใน propBrief)\n"
                "  - คำคม/สรุป: diorama-xray-reveal (วงสแกนทองเผยแกนสำคัญ)\n"
                "- ไม่จำเป็นต้องใส่ \"object\" เว้นแต่ต้องการ fallback เมื่อ AI วาดไม่ได้ (รายการ fallback: "
                + ", ".join(DIORAMA_OBJECTS.keys())
                + ") — ถ้าเป็นเนื้อหาศาสนาให้กำกับใน propBrief ว่าห้ามวาดใบหน้าบุคคลเสมอ\n"
            )
        elif sid == "look-48":
            extra_style_rules = (
                '- สไตล์ตัวละครเงา (look-48): เลือกช็อตให้หลากหลายตามเนื้อหาจริง ห้ามใช้สูตรเรียงซีนเดิมซ้ำทุกคลิป '
                '(ซีนที่มีหลักฐาน/หะดีษหรือคำคมใช้ sil-sky-hadith พร้อม field "arabic", "source", "sourceNarrator" ถ้าเป็นศาสนา)\n'
                '- ใช้ช็อต sil-prop-scene (วาดวัตถุใหม่เฉพาะเรื่องตาม propBrief) ได้ตลอดทั้งคลิปแม้เป็นเรื่องศาสนา เพื่อไม่ให้วนอยู่แค่ของเดิม 5 ชิ้น '
                '(เลือกใช้ sil-pause-act / sil-encounter พร้อม prop จากรายการด้านล่างเฉพาะเมื่อตรงกับเนื้อหาจริงเท่านั้น):\n'
                + "\n".join(f"  - {k}: {v}" for k, v in SILHOUETTE_PROPS.items())
                + "\n- ถ้าหัวข้อไม่ใช่นิทาน/หะดีษ ห้ามใช้ sil-maghrib-moral (มีมัสยิด) และห้ามใช้ prop 5 ชิ้นข้างบนแทนของในเรื่อง\n"
            )
        elif sid == "look-49":
            extra_style_rules = (
                "- สไตล์นิทานอุปมา (look-49): ใช้ parable-prop-stage เป็นช็อตหลัก (ใช้ซ้ำได้) เพื่อวาดวัตถุอุปมาใหม่เฉพาะเรื่องตาม propBrief ทุกคลิป ไม่ต้องวนภาพเดิม (เมืองฝน/กล่อง/เรือ/ต้นกล้า/ท่าเรือ) ซ้ำทุกครั้ง\n"
                "- ใช้ภาพอุปมาเดิม (parable-city-rain, parable-burden-stack, parable-storm-sea, parable-sprout-earth, parable-dawn-pier) ได้เป็นตัวเลือกเสริมไม่เกิน 1–2 ซีนเฉพาะเมื่อตรงกับเนื้อหาจริงๆ เท่านั้น; ซีนหลักฐานศาสนาใช้ parable-golden-sky พร้อม arabic/source\n"
                "- ซับไตเติลแต่ละท่อนสั้นกระชับไม่เกิน 18–20 ตัวอักษรไทย เพื่อวางกลางบนสวยๆ\n"
            )
        elif sid == "look-50":
            extra_style_rules = (
                "- สไตล์กระดาษตัด 2D โทนฟ้าครามหม่น-ครีม-ทอง (look-50 — Muhasabah Cutout v2): คงเอกลักษณ์ภาพกระดาษตัด 5 สีและซับแถบกระดาษฉีกด้านล่าง แต่ **ห้ามล็อกแพทเทิร์นการเล่าเรื่องหรือวัตถุภาพเดิมซ้ำซากเด็ดขาด!**\n"
                "- **กฎความสร้างสรรค์และการเล่าเรื่อง (บังคับเด็ดขาด!):**\n"
                "  1. ใช้สรรพนาม 'เรา' / 'ตัวเรา' ด้วยน้ำเสียงอบอุ่นเป็นกันเอง ห้ามชี้นิ้วสั่งสอนหรือดุว่า และ **ห้ามใช้สูตรสำเร็จเดิมซ้ำทุกคลิป** (ห้ามบังคับเปิดด้วยคำถามทำให้รู้สึกผิด → ปลอบใจ 'ไม่ได้บอกว่าเราไม่ดีนะ' → ลอกเทปหัวใจ → กระจกส่องใจ → หัวใจ 2 ดวง เด็ดขาด!)\n"
                "  2. เล่าเรื่องตามกรอบ Narrative Arc ที่ได้รับข้างต้นอย่างเป็นธรรมชาติและแหวกแนวตามเนื้อหาเฉพาะของแต่ละคลิป (เช่น เปิดด้วยอุปมาสิ่งของ, ซูมโมเมนต์สั้นๆ ในชีวิต, เรื่องเล่าจากยุคสลัฟ, เทียบ 2 เส้นทาง, หรือก้าวเล็กๆ 3 ขั้น)\n"
                "  3. ซีนที่มีหลักฐานอัลกุรอาน/หะดีษเศาะฮีหฺจริง ให้ใส่ field 'arabic' (ใช้ | แบ่งบรรทัดถ้ามี 2 บรรทัด) และ 'source' และซีนปิดจบด้วย 'วัลลอฮุอะอฺลัม' เมื่อเป็นเนื้อหาศาสนา\n"
                "- **กฎความหลากหลายของช็อตและวัตถุใหม่ทุกซีน (ห้ามใช้ของเดิมซ้ำๆ!):**\n"
                "  - ใช้ช็อตวาดวัตถุเฉพาะเรื่อง (`cutout-prop-stage`, `cutout-scene-diorama`, `cutout-split-contrast`, `cutout-evidence-scroll`) เป็นแกนหลักของคลิป (สลับกัน ห้ามใช้ช็อตเดิมติดกัน 2 ซีน!) เพื่อเรนเดอร์วัตถุกระดาษตัดใหม่ตามเนื้อหาจริงทุกซีน\n"
                "  - ช็อตเก่า (`cutout-polaroid-wall`, `cutout-story-frame`, `cutout-label-storm`, `cutout-shelf-showcase`, `cutout-heart-unmask`, `cutout-mirror-polish`, `cutout-two-hearts`) เป็นเพียง **ตัวเลือกเสริม** ใช้ได้รวมกันไม่เกิน 1–2 ซีนต่อคลิปเฉพาะเมื่อเข้ากับเนื้อหาจริงๆ เท่านั้น!\n"
                "- **กฎการเด้งภาพทีละคำ (Word-Synced Beats — บังคับใส่ทุกซีน!):**\n"
                "  - ทุกซีนต้องใส่ \"beats\": [\"คำสั้น1\", \"คำสั้น2\", \"คำสั้น3\"] (2–5 คำสั้นๆ คำละ 3–14 ตัวอักษร ที่ตรงกับคำที่พูดในซีนนั้นตามลำดับเวลา) ใน direction\n"
                "  - ทุกซีนต้องใส่ \"propBrief\" ใน direction เพื่อสั่ง AI วาดวัตถุกระดาษตัดชิ้นใหม่ที่ตรงกับเนื้อหาซีนนั้นจริงๆ (ห้ามวนหัวใจ/กระจก/มือถือเดิมทุกซีน!)\n"
                "- ซับไตเติลแต่ละท่อนสั้นกระชับ 14–22 ตัวอักษรไทย ตรงตามคำพูดเป๊ะ เพื่อวางบนแถบกระดาษฉีกสีครีมด้านล่างได้สวย 1–2 บรรทัด\n"
            )
        elif sid == "look-51":
            extra_style_rules = (
                "- สไตล์ลายเส้นหมึกบนกระดาษ (look-51 — Ink Line Art v2): ทุกช็อตวาดวัตถุเฉพาะเนื้อหาด้วยเส้นหมึกดำทีละเส้นแล้วระบายสีน้ำอ่อนบนการ์ดกระดาษขาว\n"
                "- **กฎความสร้างสรรค์และห้ามจำเจ (บังคับเด็ดขาด!):**\n"
                "  - สลับช็อตให้หลากหลายตลอดทั้งคลิป ห้ามให้ 2 ซีนติดกันใช้ช็อตเดียวกัน!\n"
                "  - เลือกใช้ช็อตให้เหมาะกับบทบาทซีน: ink-comic-panels (เล่าเหตุการณ์ 2–3 ช่อง), ink-cause-effect (เหตุ→ผล/กลไก), "
                "ink-zoom-lens (แว่นขยายซูมเจาะลึก), ink-sketch-hero (สเก็ตช์ใหญ่+ลูกศรชี้จุด), ink-spotlight (ไฮไลต์กลางจอ+เส้นรัศมี), "
                "ink-compare (เปรียบเทียบ), ink-steps (ขั้นตอน), ink-stat (ตัวเลขสถิติ), ink-quote (สรุป/คำคม/โองการ)\n"
                "  - ช็อต `ink-walk-in` (ตัวละครเดินเข้าฉาก) **ใช้ได้สูงสุดไม่เกิน 1 ซีนต่อคลิป** (เฉพาะซีนที่จำเป็นต้องมีคนจริงๆ) ห้ามใช้ซ้ำหลายซีนเด็ดขาด!\n"
                "- ใส่ \"beats\": [\"คำสั้น1\", \"คำสั้น2\", \"คำสั้น3\"] (2–3 ป้ายสั้นๆ) ใน direction สำหรับทุกซีนเพื่อให้ป้ายลายมือและช่องการ์ตูนขึ้นตรงจังหวะคำพูด\n"
                "- ซับไตเติลแต่ละท่อนสั้นกระชับ 16–26 ตัวอักษรไทย วางใต้การ์ดกระดาษพร้อมขีดเส้นใต้คำสำคัญด้วยหมึกส้มอิฐ\n"
            )
        wants_prop_brief = (sid in STORY_PROP_STYLES or sid in GENERIC_PROP_STYLES) and sid != "look-32" and not sid.startswith("sacred-")
        if sid in STORY_PROP_STYLES:
            extra_style_rules += (
                "- **วาดวัตถุใหม่ตามเนื้อหา (บังคับทุกซีน):** สไตล์นี้กำหนดแค่โลก/โทนสี/วิธีวาด แต่วัตถุในภาพต้องมาจากเรื่องที่เล่าจริง "
                "ระบบจะให้ AI วาดวัตถุใหม่ตาม \"propBrief\" ใน direction ของแต่ละซีน ให้บรรยาย 1–3 วัตถุที่เป็นรูปธรรม เจาะจง และตรงกับประโยคที่พูดในซีน "
                "ระบุว่าอะไรคือวัตถุหลัก อะไรถือในมือ และอะไรเด้งขึ้นประกอบ เช่น:\n"
                '  "propBrief": "หลัก: สมาร์ตโฟนจอ OLED ครึ่งจอดำ พิกเซลดับทีละจุด; ในมือ: แบตเตอรี่ขีดเขียว; ประกอบ: พิกเซล RGB 3 ดวง"\n'
                '  "propBrief": "หลัก: กษัตริย์ไวกิ้งไร้หน้าสวมหมวกเหล็ก ยิ้มโชว์ฟันสีน้ำเงินคล้ำ; ประกอบ: หินแกะอักษรรูน ᚼ และ ᛒ"\n'
                "- ห้ามใช้ภาพอุปมาทั่วไปที่ไม่เกี่ยวกับเนื้อหา (คนยืนกลางตึก/ฝน/กล่องหล่น/เรือ/ต้นกล้า) กับหัวข้อเทคโนโลยี/วิทยาศาสตร์/ประวัติศาสตร์\n"
            )
        elif wants_prop_brief:
            extra_style_rules += (
                '- **วาดวัตถุหลักประจำซีน (บังคับทุกซีน):** ทุกซีนต้องใส่ "propBrief" ใน direction เป็นภาษาอังกฤษสั้นๆ (ไม่เกิน 220 ตัวอักษร) '
                "ระบุวัตถุหลักที่เป็นรูปธรรมซึ่งควรวาดใหม่ขึ้นจอให้ตรงกับเนื้อหาที่พูดในซีนนั้น เช่น:\n"
                '  "propBrief": "hero: glowing silicon microchip wafer with circuit traces; extra: heat arrows, stopwatch"\n'
                "- ห้ามเว้นว่างและห้ามเขียนคำนามธรรมลอยๆ ที่วาดเป็นวัตถุไม่ได้\n"
            )
        direction_example = (
            '"direction": {"shot": "...", "action": "อธิบายสั้นๆ ว่าซีนนี้เน้นภาพอะไร"}\n'
            if sid == "look-32"
            else (
                '"direction": {"shot": "...", "beats": ["คำสั้น 1", "คำสั้น 2"], "propBrief": "hero: concrete main object in English", "action": "อธิบายสั้นๆ ว่าซีนนี้เน้นภาพอะไร"}\n'
                if (wants_prop_brief and sid not in STORY_PROP_STYLES)
                else '"direction": {"shot": "...", "beats": ["คำสั้น 1", "คำสั้น 2"], "action": "อธิบายสั้นๆ ว่าซีนนี้เน้นภาพอะไร"}\n'
            )
        )
        return (
            f"\n=== การกำกับช็อตประจำสไตล์ ({sid}) ===\n"
            "ทุกซีนต้องมี field \"direction\" เพื่อเลือกมุมภาพ/ช็อตที่เหมาะกับเนื้อหาซีนนั้น:\n"
            + direction_example
            + f"- shot ต้องเลือกจากรายการนี้เท่านั้น: {shot_ids}\n"
            f"{shot_desc}\n"
            + (
                "- สำหรับ look-50 สามารถใช้ช็อตหมวดวัตถุเฉพาะเรื่องซ้ำได้ตลอดคลิป (cutout-prop-stage, cutout-scene-diorama, cutout-split-contrast, cutout-evidence-scroll) แต่ห้ามใช้ช็อตเดิมซ้ำใน 2 ซีนติดกัน และช็อตเดิม (polaroid/story-frame/heart-unmask/mirror-polish/two-hearts) ใช้รวมกันไม่เกิน 2 ซีนต่อคลิป\n"
                if sid == "look-50"
                else (
                    "- สำหรับ look-51 สามารถใช้ช็อตหมวดภาพวาดซ้ำได้ตลอดคลิป (ink-sketch-hero, ink-cause-effect, ink-zoom-lens, ink-comic-panels, ink-spotlight) แต่ห้ามใช้ช็อตเดิมซ้ำใน 2 ซีนติดกัน และห้ามใช้ ink-walk-in เกิน 1 ซีนต่อคลิป\n"
                    if sid == "look-51"
                    else (
                        f"- ห้ามใช้ช็อตซ้ำกันเลยในคลิป ยกเว้น {PROP_SHOTS[sid]} ที่ใช้ซ้ำได้ทุกซีน (แต่ควรสลับใช้ช็อตประจำสไตล์ให้หลากหลายที่สุด และหลีกเลี่ยงการใช้ช็อตเดิมติดกันเมื่อเลือกช็อตอื่นได้)\n"
                        if sid in PROP_SHOTS
                        else "- ห้ามใช้ช็อตเดียวกันติดกันเด็ดขาด และต้องสลับใช้ช็อตประจำสไตล์ให้หลากหลายที่สุด (ห้ามใช้ช็อตซ้ำกันเลยในคลิปถ้าจำนวนซีนไม่เกินจำนวนช็อต)\n"
                    )
                )
            )
            + (
                "- กฎทั่วไปบังคับ: ห้ามใช้ช็อตเดียวกันติดกันโดยไม่จำเป็น และเลือกใช้ช็อตประจำสไตล์ให้หลากหลายที่สุด\n"
                if sid == "look-32"
                else "- กฎทั่วไปบังคับทุกสไตล์: ห้ามใช้ช็อตเดียวกันติดกันโดยไม่จำเป็น, เลือกใช้ช็อตประจำสไตล์ให้หลากหลายที่สุด, และทุกซีนต้องมี \"beats\": [\"คำสั้น 1\", \"คำสั้น 2\", ...] (2–6 คำสั้นๆ คำละไม่เกิน 22 ตัวอักษร) ที่สรุปข้อมูล/ตัวเลขสำคัญให้ขึ้นจอตามจังหวะเล่า\n"
            )
            + (
                "- ห้ามใช้ช็อต data-* ในสไตล์นี้ ให้ใช้เฉพาะช็อตประจำสไตล์ข้างต้นเท่านั้น\n"
                if is_pure
                else "- ซีนที่มี stat/steps/compare/bullets/quote ให้พิจารณา data-* ที่ตรงชนิดหรือช็อตเฉพาะสไตล์ที่สื่อเนื้อหานั้น\n"
            )
            + "- ซีนแรกและซีนสุดท้ายให้ใช้ช็อตเฉพาะสไตล์\n"
            "- action ต้องบรรยายภาพที่ไม่ซ้ำกับซีนอื่น\n"
            + extra_style_rules
        )

    wants_prop_brief = (sid in STORY_PROP_STYLES or sid in GENERIC_PROP_STYLES) and sid != "look-32" and not sid.startswith("sacred-")
    fallback_prop_rule = (
        '- ทุกซีนต้องใส่ "propBrief" ใน direction เป็นภาษาอังกฤษสั้นๆ (ไม่เกิน 220 ตัวอักษร) ระบุวัตถุหลักที่เป็นรูปธรรมที่ควรวาดขึ้นจอให้ตรงกับเนื้อหาซีนนั้น '
        '(เช่น "propBrief": "hero: open mechanical watch gears; extra: lightning bolt, magnifying glass")\n'
        if wants_prop_brief
        else ""
    )
    return (
        "\n=== การกำกับภาพ (สไตล์นี้วาดเป็นฉากการ์ตูนลายเส้นแยกทุกซีน) ===\n"
        "ทุกซีนต้องมี field \"direction\" เพื่อบอกว่าซีนนี้ต้องวาดอะไร ตัวละครทำอะไร มีของอะไรในฉาก:\n"
        '"direction": {"shot": "...", "mood": "...", "pose": "...", "cast": ["hero", ...], "props": ["...", "..."], "env": "indoor|outdoor", "beats": ["คำสั้น 1", "คำสั้น 2"], "action": "อธิบายสั้นๆ ว่าตัวละครกำลังทำอะไร"}\n'
        f"- shot (มุมกล้อง/ฉาก) เลือกจาก: {', '.join(DIRECTION_SHOTS)}\n"
        "  pov-desk=ตัวเอกนั่งโต๊ะหันหน้าเข้ากล้อง+โน้ตบนผนัง | interview=คนสองคนคุยกันข้ามโต๊ะ มีบอลลูนคำพูด | whiteboard=ตัวเอกยืนชี้กระดาน |"
        " closeup=หน้าตัวเอกเต็มจอ+ลูกโป่งความคิด | crowd=ฝูงคน 100 หัว ไฮไลต์บางคน (ใช้กับสถิติ X ใน 100 หรือ %) |"
        " split=ช่องการ์ตูนสองช่อง ผิด vs ถูก (ใช้กับ compare) | stairs=ตัวเอกเดินขึ้นบันไดทีละขั้น (ใช้กับ steps) |"
        " held-paper=มุมมองบุคคลที่หนึ่ง มือเราถือกระดาษที่มีรายการ | door=เปิดประตูเข้าห้อง (ฉากเปิด) | phone=มือเราถือมือถือ อ่านแชท\n"
        f"- mood เลือกจาก: {', '.join(DIRECTION_MOODS)} | pose เลือกจาก: {', '.join(DIRECTION_POSES)}\n"
        f"- cast เลือกจาก: {', '.join(DIRECTION_CAST)} | props (ของในฉาก 1-4 ชิ้นที่เล่าเรื่องได้) เลือกจาก: {', '.join(DIRECTION_PROPS)}\n"
        f"- ห้ามใช้ช็อตเดียวกันติดกันเด็ดขาด และต้องใช้ช็อตประจำสไตล์ให้หลากหลายที่สุด (ใน {scene_count} ซีนต้องใช้ shot ต่างกันอย่างน้อย {min(scene_count, 5)} แบบ)\n"
        "- เลือก shot ให้เข้ากับข้อมูลของซีน: compare→split หรือ interview, steps→stairs, stat→crowd หรือ closeup, bullets→held-paper/whiteboard/pov-desk\n"
        "- อารมณ์ตัวละครต้องเปลี่ยนตามเรื่อง (เช่น ตกใจตอนเปิด กังวลตอนเจอปัญหา ดีใจตอนจบ)\n"
        '- ทุกซีนต้องมี "beats": ["คำสั้น 1", "คำสั้น 2", ...] (2–6 คำสั้นๆ คำละไม่เกิน 22 ตัวอักษร) ใน direction ที่สรุปข้อมูลให้ขึ้นจอ\n'
        + fallback_prop_rule
    )


def stage_draft(job_dir: Path) -> dict[str, Any]:
    """Run researching + scripting stages and produce validated script.json."""
    request = read_json(job_dir / "request.json")
    if not isinstance(request, dict) or not str(request.get("topic") or "").strip():
        raise ValueError("ไม่พบไฟล์ request.json หรือไม่ได้ระบุหัวข้อ (topic)")

    topic = str(request["topic"]).strip()
    style_id = str(request.get("styleId") or "look-1").strip()
    news = is_news_request(request)
    sacred = is_sacred_request(request)
    sky_mode = _resolve_sacred_sky_mode(request)
    max_dur_allowed = 300 if news else 180
    try:
        duration_sec = clamp(int(round(float(request.get("durationSec") or 30))), 12, max_dur_allowed)
    except (TypeError, ValueError):
        duration_sec = 30
    notes = str(request.get("notes") or "").strip()

    preset = get_style_preset(style_id)
    # News: keep 14 scenes (intro + 6 stories * 2 scenes + outro) so each story gets ~30-35s of rich detail
    if news:
        scene_count = 14 if duration_sec >= 140 else clamp(round(duration_sec / 11.0), 6, 14)
    elif sacred:
        scene_count = clamp(round(duration_sec / 7.0), 5, 7)
    else:
        # ~6.2s per scene gives room for 2-3 complete explanatory sentences per scene (like SaltFactory)
        scene_count = clamp(round(duration_sec / 6.2), 5, 11)

    # (a) Researching
    append_log(job_dir, f"Stage draft: researching topic='{topic}' styleId='{style_id}' durationSec={duration_sec}")
    write_status(
        job_dir,
        status="researching",
        stage="researching",
        progress=5,
        topic=topic,
        styleId=style_id,
        durationSec=duration_sec,
        mode=str(request.get("mode") or "draft"),
        error=None,
    )

    story_date = str(request.get("storyDate") or "").strip() if news else ""
    if not re.fullmatch(r"\d{4}-\d{2}-\d{2}", story_date):
        story_date = ""
    research_prompt = (
        build_news_research_prompt(topic, duration_sec, notes, story_date)
        if news
        else build_research_prompt(topic, duration_sec, notes, sacred=sacred)
    )
    research_md, research_model = run_agy_with_fallback(job_dir, research_prompt, timeout=420 if news else 180, task="video.research.news" if news else "video.research")
    if news and story_date:
        research_md = ensure_fresh_news(job_dir, research_md, topic, duration_sec, notes, story_date)
    (job_dir / "research.md").write_text(research_md + "\n", encoding="utf-8")
    append_log(job_dir, f"Research saved to research.md ({len(research_md)} chars, model={research_model})")

    # (b) Scripting
    if not news and not sacred:
        req_fw = str(request.get("narrativeFramework") or "").strip().lower() or None
        chosen_fw = _select_narrative_framework(topic, override_id=req_fw)
        preset = {**preset, "_narrativeFramework": chosen_fw["id"]}
        append_log(job_dir, f"Selected narrative framework: {chosen_fw['id']} ({chosen_fw['name_th']})")
    write_status(job_dir, status="scripting", stage="scripting", progress=15, researchModel=research_model)
    script_prompt = build_script_prompt(
        topic,
        research_md,
        preset,
        duration_sec,
        scene_count,
        notes,
        news=news,
        sacred=sacred,
        sky_mode=sky_mode,
    )
    raw_script_text, script_model = run_agy_with_fallback(job_dir, script_prompt, timeout=300 if news else 180, task="video.script")

    parsed: dict[str, Any] | None = None
    struct_ok = False
    val_errors: list[str] = []
    cur_chars = 0
    budget_chars = int(round(duration_sec * NARRATION_CHARS_PER_SEC))
    max_chars = int(round(budget_chars * SCRIPT_CHAR_TOLERANCE))
    try:
        parsed = extract_json_object(raw_script_text)
        struct_ok, struct_errors = validate_script(parsed)
        len_errors = check_script_length(parsed, duration_sec)
        cur_chars, _ = count_narration_chars(parsed)
        if news and not len_errors and cur_chars < int(round(budget_chars * 0.72)):
            len_errors = [
                f"บทพากย์สั้นเกินไปสำหรับรายการข่าว: รวม {cur_chars} ตัวอักษร (ต้องมีอย่างน้อย {int(round(budget_chars * 0.80))} ตัวอักษร เป้าหมาย ~{budget_chars} ตัวอักษร) — กรุณาขยายรายละเอียดแต่ละข่าวให้ครบถ้วนเข้าใจง่ายขึ้น ทั้งที่มาที่ไป ตัวเลข และผลกระทบ"
            ]
        val_errors = [*struct_errors, *len_errors]
        ok = struct_ok and not len_errors
        append_log(
            job_dir,
            f"Draft script narration check: chars={cur_chars}, budget={budget_chars}, max={max_chars}, struct_ok={struct_ok}",
        )
    except Exception as exc:
        ok = False
        struct_ok = False
        val_errors = [f"JSON ไม่ถูกต้อง: {exc}"]

    # Single repair/shorten pass if structural validation or 1.25x character budget failed
    if not ok:
        only_length_issue = struct_ok and bool(val_errors)
        append_log(job_dir, f"Script validation/length check failed ({val_errors}); running 1 repair/shorten attempt...")
        write_status(
            job_dir,
            status="scripting",
            stage="scripting",
            progress=20,
            message="บทพากย์ยาวเกินงบ กำลังกระชับบทให้พอดีความยาว..." if only_length_issue else "กำลังปรับปรุงโครงสร้างบท...",
        )
        prev_for_repair = (
            json.dumps(parsed, ensure_ascii=False, indent=2) if parsed is not None else raw_script_text
        )
        repair_prompt = build_script_prompt(
            topic,
            research_md,
            preset,
            duration_sec,
            scene_count,
            notes,
            retry_errors=val_errors,
            previous_output=prev_for_repair,
            news=news,
            sacred=sacred,
            sky_mode=sky_mode,
        )
        repaired_text, script_model = run_agy_with_fallback(job_dir, repair_prompt, timeout=300 if news else 180, task="video.script.repair")
        try:
            repaired_parsed = extract_json_object(repaired_text)
            rep_struct_ok, rep_struct_errs = validate_script(repaired_parsed)
        except Exception as exc:
            repaired_parsed = None
            rep_struct_ok = False
            rep_struct_errs = [f"JSON รอบซ่อมไม่ถูกต้อง: {exc}"]

        if rep_struct_ok and repaired_parsed is not None:
            rep_chars, _ = count_narration_chars(repaired_parsed)
            rep_len_errs = check_script_length(repaired_parsed, duration_sec)
            if only_length_issue and parsed is not None and rep_len_errs and rep_chars > cur_chars:
                append_log(
                    job_dir,
                    f"Shorten pass became longer ({cur_chars} -> {rep_chars} chars); keeping shorter round-1 draft.",
                )
            else:
                parsed = repaired_parsed
                if rep_len_errs:
                    append_log(
                        job_dir,
                        f"Warning: narration still exceeds 1.25x after repair ({rep_chars} chars vs max {max_chars}); "
                        "will verify actual duration after TTS.",
                    )
                else:
                    append_log(
                        job_dir,
                        f"Repair/shorten pass succeeded: narration chars {cur_chars} -> {rep_chars} (budget={budget_chars}).",
                    )
            ok = True
            val_errors = []
        elif only_length_issue and parsed is not None:
            append_log(
                job_dir,
                f"Shorten pass returned invalid JSON/structure ({rep_struct_errs}); keeping valid round-1 draft.",
            )
            ok = True
            val_errors = []
        else:
            ok = False
            val_errors = rep_struct_errs

    if not ok or parsed is None:
        raise RuntimeError(f"AI สร้างบทไม่ผ่านการตรวจสอบ: {'; '.join(val_errors)}")

    final_script = normalize_script(parsed, request, preset)
    atomic_write_json(job_dir / "script.json", final_script)
    append_log(job_dir, f"Script saved to script.json ({len(final_script['scenes'])} scenes, model={script_model})")

    write_status(
        job_dir,
        status="draft_ready",
        stage="draft_ready",
        progress=25,
        title=final_script["title"],
        sceneCount=len(final_script["scenes"]),
        scriptModel=script_model,
        message="ร่างบทเสร็จแล้ว พร้อมตรวจสอบหรือสั่งสร้างวิดีโอ",
    )
    return final_script


def compute_tts_hash(script: dict[str, Any]) -> str:
    """Hash narration + voice + speed + TTS-relevant fields to skip redundant TTS calls."""
    payload = {
        "voice": script.get("voice"),
        "speed": script.get("speed"),
        "ttsModel": script.get("ttsModel"),
        "ttsStyle": script.get("ttsStyle"),
        "ttsPrompt": script.get("ttsPrompt"),
        "masterPreset": script.get("masterPreset"),
        "leadInSec": script.get("leadInSec"),
        "holdEndSec": script.get("holdEndSec"),
        "fps": script.get("fps", 30),
        "scenes": [
            {
                "id": s.get("id"),
                "narration": s.get("narration"),
                "narrationPhonetic": s.get("narrationPhonetic"),
                "padAfterSec": s.get("padAfterSec"),
                "subtitles": s.get("subtitles"),
                "sfx": s.get("sfx"),
            }
            for s in (script.get("scenes") or [])
        ],
    }
    blob = json.dumps(payload, ensure_ascii=False, sort_keys=True)
    return hashlib.sha256(blob.encode("utf-8")).hexdigest()


def run_tts_stage(job_dir: Path, script: dict[str, Any]) -> dict[str, Any]:
    """Run motion-studio tts with cache check via work/tts_hash.json."""
    work_dir = job_dir / "work"
    work_dir.mkdir(parents=True, exist_ok=True)
    timeline_path = work_dir / "timeline.json"
    hash_path = work_dir / "tts_hash.json"

    cur_hash = compute_tts_hash(script)
    cached = read_json(hash_path, {})
    if (
        isinstance(cached, dict)
        and cached.get("hash") == cur_hash
        and timeline_path.exists()
    ):
        tl = read_json(timeline_path, {})
        narration_path = Path(str(tl.get("narrationPath") or ""))
        if isinstance(tl, dict) and tl.get("scenes") and narration_path.exists():
            append_log(job_dir, f"TTS cache hit (hash={cur_hash[:12]}); skipping motion-studio tts.")
            write_status(job_dir, status="tts", stage="tts", progress=38, message="ใช้ไฟล์เสียงจากแคช")
            return tl

    scene_count = len(script.get("scenes") or [])
    tts_timeout = min(1200, max(600, scene_count * 90))
    write_status(job_dir, status="tts", stage="tts", progress=30, message="กำลังสร้างเสียงพากย์ภาษาไทย...")
    append_log(job_dir, f"Running motion-studio tts -> {work_dir} (scenes={scene_count}, timeout={tts_timeout}s)")
    cmd = [MOTION_STUDIO_BIN, "tts", str(job_dir / "script.json"), "-o", str(work_dir)]

    def _run_tts_once() -> tuple[int, str, str]:
        try:
            return _run_subprocess(cmd, cwd=BASE_DIR, timeout=tts_timeout)
        except TimeoutError as exc:
            return -1, "", str(exc)

    rc, stdout, stderr = _run_tts_once()
    # Per-scene audio is cached, so re-running only re-synthesizes the scene(s) that failed or timed out.
    for tts_try in (2, 3):
        if rc == 0:
            break
        tail_lines = [ln for ln in (stderr or stdout or "").strip().splitlines() if ln.strip()][-3:]
        append_log(job_dir, f"TTS error (will retry, attempt {tts_try}/3): {' | '.join(tail_lines)}")
        time.sleep(20)
        rc, stdout, stderr = _run_tts_once()
    if rc != 0:
        err = (stderr or stdout or f"tts exited {rc}").strip()
        append_log(job_dir, f"TTS error: {err}")
        raise RuntimeError(f"สร้างเสียงพากย์ไม่สำเร็จ: {err.splitlines()[-1][:200]}")

    if not timeline_path.exists():
        raise RuntimeError("ไม่พบไฟล์ work/timeline.json หลังรัน TTS")

    atomic_write_json(hash_path, {"hash": cur_hash, "updatedAt": now_iso()})
    tl = read_json(timeline_path)
    append_log(job_dir, f"TTS completed: totalSec={tl.get('totalSec')}, scenes={len(tl.get('scenes') or [])}")
    write_status(job_dir, status="tts", stage="tts", progress=38)
    return tl


def build_post_tts_shorten_prompt(
    script: dict[str, Any],
    timeline: dict[str, Any],
    target_duration_sec: int,
    max_allowed_sec: float,
) -> str:
    """Build a focused prompt to shorten only over-length narration scenes using measured TTS timing."""
    script_scenes = [s for s in (script.get("scenes") or []) if isinstance(s, dict)]
    tl_scenes = [s for s in (timeline.get("scenes") or []) if isinstance(s, dict)]
    tl_by_id = {str(s.get("id") or ""): s for s in tl_scenes}

    actual_total_sec = float(timeline.get("totalSec") or 0.0)
    actual_speech_total = sum(float(s.get("speechDurSec") or 0.0) for s in tl_scenes)
    overhead_sec = max(0.0, actual_total_sec - actual_speech_total)
    target_speech_sec = max(target_duration_sec * 0.72, target_duration_sec - overhead_sec)

    total_chars, _ = count_narration_chars(script)
    measured_cps = (total_chars / actual_speech_total) if actual_speech_total > 0.5 else float(NARRATION_CHARS_PER_SEC)
    measured_cps = max(5.0, min(18.0, measured_cps))

    # Never ask for more characters than the nominal durationSec * 10 budget
    target_total_chars = min(
        int(round(target_duration_sec * NARRATION_CHARS_PER_SEC)),
        max(60, int(round(target_speech_sec * measured_cps))),
    )
    scene_count = max(1, len(script_scenes))
    fair_scene_sec = target_speech_sec / scene_count

    # Identify scenes already short enough to stay verbatim (preserving per-scene TTS cache)
    scene_durs: list[tuple[dict[str, Any], float]] = []
    for idx, sc in enumerate(script_scenes):
        sid = str(sc.get("id") or f"s{idx + 1}")
        tl_sc = tl_by_id.get(sid) or (tl_scenes[idx] if idx < len(tl_scenes) else {})
        speech_dur = float(tl_sc.get("speechDurSec") or 0.0)
        scene_durs.append((sc, speech_dur))

    keep_ids: set[str] = set()
    kept_sec = 0.0
    candidate_keep = [(sc, d) for sc, d in scene_durs if 0.1 < d <= fair_scene_sec * 1.05]
    if 0 < len(candidate_keep) < scene_count:
        remaining_count = scene_count - len(candidate_keep)
        kept_sum = sum(d for _, d in candidate_keep)
        if (target_speech_sec - kept_sum) / remaining_count >= 2.0:
            keep_ids = {str(sc.get("id") or "") for sc, _ in candidate_keep}
            kept_sec = kept_sum

    shrink_count = max(1, scene_count - len(keep_ids))
    shrink_target_sec = max(2.0, (target_speech_sec - kept_sec) / shrink_count)
    shrink_target_chars = max(25, int(round(shrink_target_sec * measured_cps)))

    guidance_lines: list[str] = []
    compact_scenes: list[dict[str, Any]] = []
    for idx, (sc, speech_dur) in enumerate(scene_durs):
        sid = str(sc.get("id") or f"s{idx + 1}")
        narr = str(sc.get("narration") or "").strip()
        cur_len = len(narr)
        if sid in keep_ids:
            guidance_lines.append(
                f"- {sid}: เสียงจริง {speech_dur:.2f}s ({cur_len} ตัวอักษร) -> [คงเดิมห้ามแก้ เพื่อใช้แคชเสียง]"
            )
        else:
            cut_n = max(0, cur_len - shrink_target_chars)
            guidance_lines.append(
                f"- {sid}: เสียงจริง {speech_dur:.2f}s ({cur_len} ตัวอักษร) -> "
                f"[ต้องย่อให้เหลือไม่เกิน ~{shrink_target_chars} ตัวอักษร (ตัดออก ~{cut_n} ตัวอักษร)]"
            )
        compact_scenes.append(
            {
                "id": sid,
                "title": str(sc.get("title") or ""),
                "narration": narr,
                "narrationPhonetic": str(sc.get("narrationPhonetic") or narr).strip(),
                "subtitles": sc.get("subtitles") or [],
            }
        )

    total_cut = max(1, total_chars - target_total_chars)
    return (
        "คุณคือบรรณาธิการบทพากย์วิดีโอสั้นภาษาไทยที่ต้องย่อบทพากย์ให้พอดีเวลาเสียงจริง\n"
        f"เวลาเสียงพากย์หลังรัน TTS จริง: {actual_total_sec:.2f} วินาที "
        f"(เกินเกณฑ์สูงสุด {max_allowed_sec:.2f} วินาที | เป้าหมายคลิป: {target_duration_sec} วินาที)\n"
        f"อัตราพูดจริงที่วัดได้: ~{measured_cps:.1f} ตัวอักษร/วินาที\n"
        f"ปัจจุบันรวม {total_chars} ตัวอักษร -> ต้องย่อรวมลงอย่างน้อย {total_cut} ตัวอักษร "
        f"ให้รวมทุกซีนเหลือไม่เกิน ~{target_total_chars} ตัวอักษร\n\n"
        "คำสั่งรายซีน:\n"
        + "\n".join(guidance_lines)
        + "\n\nบทพากย์ปัจจุบัน (JSON):\n"
        + json.dumps({"scenes": compact_scenes}, ensure_ascii=False, indent=2)
        + "\n\nกติกาตอบกลับ:\n"
        "- ตอบเป็น JSON object เดียวเท่านั้นในรูปแบบ:\n"
        '  {"scenes": [{"id": "...", "narration": "...", "narrationPhonetic": "...", "subtitles": [{"text": "...", "highlight": "..."}]}]}\n'
        "- คงลำดับและ id ของทุกซีนให้ครบเหมือนเดิมทุกตัว\n"
        "- ซีนที่ระบุว่า [คงเดิมห้ามแก้] ให้คัดลอก narration และ narrationPhonetic เดิมเป๊ะๆ ห้ามเปลี่ยนแม้แต่ตัวอักษรเดียว\n"
        "- ซีนที่ระบุว่า [ต้องย่อ] ให้เขียนใหม่ให้กระชับ คงใจความสำคัญ ภาษาไทยธรรมชาติ ตามจำนวนตัวอักษรเป้าหมาย พร้อมแก้ narrationPhonetic และ subtitles ให้ตรงกับบทใหม่\n"
        "- ห้ามใส่ข้อความอธิบายอื่นนอกจาก JSON\n"
    )


def maybe_shorten_after_tts(
    job_dir: Path,
    script: dict[str, Any],
    timeline: dict[str, Any],
    request: dict[str, Any],
) -> tuple[dict[str, Any], dict[str, Any]]:
    """If measured TTS timeline exceeds durationSec*1.3 + leadIn + holdEnd, ask AI once to shorten and re-run TTS."""
    timeline_path = job_dir / "work" / "timeline.json"
    tl_disk = read_json(timeline_path, None)
    if isinstance(tl_disk, dict) and tl_disk.get("totalSec") is not None:
        timeline = tl_disk

    dur_raw = request.get("durationSec")
    if dur_raw is None:
        job_meta = read_json(job_dir / "job.json", {}) or {}
        dur_raw = job_meta.get("durationSec")
    max_dur_allowed = 300 if is_news_request(request) else 180
    try:
        target_duration_sec = clamp(int(round(float(dur_raw))), 12, max_dur_allowed) if dur_raw is not None else 0
    except (TypeError, ValueError):
        target_duration_sec = 0

    if target_duration_sec <= 0:
        return script, timeline

    actual_total_sec = float(timeline.get("totalSec") or 0.0)
    lead_in = float(script.get("leadInSec") if script.get("leadInSec") is not None else 0.35)
    hold_end = float(script.get("holdEndSec") if script.get("holdEndSec") is not None else 1.4)
    max_allowed_sec = target_duration_sec * TTS_DURATION_TOLERANCE + lead_in + hold_end

    append_log(
        job_dir,
        f"Post-TTS duration check: actual={actual_total_sec:.2f}s vs limit={max_allowed_sec:.2f}s "
        f"(target={target_duration_sec}s * {TTS_DURATION_TOLERANCE} + leadIn={lead_in:.2f}s + holdEnd={hold_end:.2f}s)",
    )
    if actual_total_sec <= max_allowed_sec:
        return script, timeline

    old_chars, _ = count_narration_chars(script)
    append_log(
        job_dir,
        f"TTS duration exceeded limit ({actual_total_sec:.2f}s > {max_allowed_sec:.2f}s, {old_chars} chars); "
        "requesting 1-shot AI narration shortening and cached TTS re-run...",
    )
    write_status(
        job_dir,
        status="tts",
        stage="tts",
        progress=34,
        message=f"เสียงพากย์ยาวเกินกำหนด ({actual_total_sec:.1f}s > {max_allowed_sec:.1f}s) กำลังกระชับบทและสร้างเสียงใหม่...",
    )

    try:
        shorten_prompt = build_post_tts_shorten_prompt(script, timeline, target_duration_sec, max_allowed_sec)
        raw_text, used_model = run_agy_with_fallback(job_dir, shorten_prompt, timeout=180, task="video.shorten")
        parsed = extract_json_object(raw_text)
        upd_scenes_raw = parsed.get("scenes") if isinstance(parsed, dict) else None
        if not isinstance(upd_scenes_raw, list) or not upd_scenes_raw:
            append_log(job_dir, f"Post-TTS shorten warning: AI ({used_model}) returned no scenes; keeping current TTS.")
            return script, timeline
    except AbortedError:
        raise
    except Exception as exc:
        append_log(job_dir, f"Post-TTS shorten failed (non-fatal): {exc}; proceeding with existing TTS audio.")
        return script, timeline

    upd_by_id: dict[str, dict[str, Any]] = {}
    for item in upd_scenes_raw:
        if isinstance(item, dict) and str(item.get("id") or "").strip():
            upd_by_id[str(item["id"]).strip()] = item

    updated_script = json.loads(json.dumps(script, ensure_ascii=False))
    changed_ids: list[str] = []
    unchanged_ids: list[str] = []

    for idx, sc in enumerate(updated_script.get("scenes") or []):
        if not isinstance(sc, dict):
            continue
        sid = str(sc.get("id") or f"s{idx + 1}").strip()
        upd = upd_by_id.get(sid)
        if upd is None and len(upd_scenes_raw) == len(updated_script["scenes"]) and isinstance(upd_scenes_raw[idx], dict):
            upd = upd_scenes_raw[idx]
        if not isinstance(upd, dict):
            unchanged_ids.append(sid)
            continue

        old_narr = str(sc.get("narration") or "").strip()
        old_phon = str(sc.get("narrationPhonetic") or old_narr).strip()
        new_narr = str(upd.get("narration") or "").strip()
        if not new_narr or new_narr == old_narr:
            unchanged_ids.append(sid)
            continue

        sc["narration"] = new_narr
        new_phon = str(upd.get("narrationPhonetic") or "").strip()
        if new_phon and new_phon != old_phon and len(new_phon) <= max(int(len(new_narr) * 1.45) + 20, 40):
            sc["narrationPhonetic"] = new_phon
        else:
            sc["narrationPhonetic"] = new_narr

        clean_subs = []
        for sb in upd.get("subtitles") or []:
            if isinstance(sb, dict) and str(sb.get("text") or "").strip():
                entry: dict[str, Any] = {"text": str(sb["text"]).strip()}
                if sb.get("highlight"):
                    entry["highlight"] = str(sb["highlight"]).strip()
                clean_subs.append(entry)
        if clean_subs:
            sc["subtitles"] = clean_subs
        elif sc.get("subtitles"):
            fallback_sub: dict[str, Any] = {"text": new_narr}
            if sc.get("highlight"):
                fallback_sub["highlight"] = str(sc["highlight"])
            sc["subtitles"] = [fallback_sub]

        changed_ids.append(sid)

    new_chars, _ = count_narration_chars(updated_script)
    if not changed_ids or new_chars >= old_chars:
        append_log(
            job_dir,
            f"Post-TTS shorten did not reduce length (chars {old_chars} -> {new_chars}, changed={changed_ids}); "
            "keeping original script and TTS.",
        )
        return script, timeline

    atomic_write_json(job_dir / "script.json", updated_script)
    append_log(
        job_dir,
        f"Post-TTS shorten applied (model={used_model}): chars {old_chars} -> {new_chars}, "
        f"changed={changed_ids}, cached={unchanged_ids}; re-running TTS...",
    )
    new_timeline = run_tts_stage(job_dir, updated_script)
    new_total_sec = float(new_timeline.get("totalSec") or 0.0)
    append_log(
        job_dir,
        f"Post-TTS re-run completed: totalSec {actual_total_sec:.2f}s -> {new_total_sec:.2f}s "
        f"(target={target_duration_sec}s, limit={max_allowed_sec:.2f}s)",
    )
    return updated_script, new_timeline


def run_news_media_step(job_dir: Path, script: dict[str, Any], request: dict[str, Any]) -> None:
    """Attach real news photos / short clips to news scenes (non-fatal)."""
    try:
        write_status(job_dir, status="rendering", stage="news-media", progress=34, message="กำลังดึงภาพและคลิปข่าวจริงประกอบแต่ละข่าว...")
        import news_media  # local module in scripts/
        from datetime import date as _date

        story_date = None
        raw_date = str(request.get("storyDate") or "").strip()
        if re.fullmatch(r"\d{4}-\d{2}-\d{2}", raw_date):
            story_date = _date.fromisoformat(raw_date)
        count = news_media.attach_news_media(job_dir, script, story_date, lambda m: append_log(job_dir, m))
        append_log(job_dir, f"[news-media] attached media to {count} scene(s)")
    except Exception as exc:  # never block the video on optional media
        append_log(job_dir, f"[news-media] skipped: {exc}")


def run_flow_media_step(job_dir: Path, script: dict[str, Any], request: dict[str, Any]) -> dict[str, Any]:
    """Generate 0..5 Google Flow AI illustrations for eligible scenes (non-fatal unless haltOnGate)."""
    try:
        import flow_media  # local module in scripts/

        policy = flow_media.resolve_flow_policy(request, script)
        if not policy.get("enabled"):
            return {"ok": True, "enabled": False, "count": 0, "images": []}
        write_status(
            job_dir,
            status="rendering",
            stage="flow-media",
            progress=35,
            message="กำลังวางแผนและสร้างภาพประกอบด้วย Google Flow...",
        )
        summary = flow_media.attach_flow_media(job_dir, script, request, lambda m: append_log(job_dir, m))
        append_log(
            job_dir,
            f"[flow-media] attached {summary.get('count', 0)}/{summary.get('plannedCount', 0)} Google Flow image(s)",
        )
        return summary
    except Exception as exc:
        raw_cfg = request.get("flowImages")
        halt_gate = isinstance(raw_cfg, dict) and bool(raw_cfg.get("haltOnGate"))
        if halt_gate:
            raise
        append_log(job_dir, f"[flow-media] skipped: {exc}")
        return {"ok": False, "count": 0, "error": str(exc), "images": []}


def run_scene_art_step(job_dir: Path, script: dict[str, Any], request: dict[str, Any]) -> None:
    """Render a distinct 3D hero object per scene on the Blender nodes (non-fatal; skipped when disabled)."""
    if request.get("sceneArt") is False or os.environ.get("MS_SCENE_ART") == "0":
        return
    try:
        write_status(job_dir, status="rendering", stage="scene-art", progress=36, message="กำลังสร้างวัตถุ 3D ประจำซีน (Blender)...")
        import scene_art  # local module in scripts/

        scene_art.run_scene_art_stage(job_dir, script, {**request, "id": request.get("id") or job_dir.name})
    except Exception as exc:  # never block the video on optional art
        append_log(job_dir, f"[scene-art] skipped: {exc}")


def _trim_scene_art_png(src: str) -> str:
    """Autocrop transparent margins (alpha > 16) with 4% padding, caching <name>_trim.png beside original.

    Never modifies the original file; returns original src on any error.
    """
    if not src or src.startswith(("http://", "https://")):
        return src
    try:
        public_dir = BASE_DIR / "public"
        if src.startswith("/") and Path(src).is_file():
            orig_path = Path(src)
            is_public_rel = False
        else:
            orig_path = public_dir / src.lstrip("/")
            is_public_rel = True

        if orig_path.suffix.lower() != ".png" or not orig_path.is_file():
            return src
        if orig_path.stem.endswith("_trim"):
            return src

        trim_path = orig_path.with_name(f"{orig_path.stem}_trim{orig_path.suffix}")
        if is_public_rel:
            rel_str = str(trim_path.relative_to(public_dir)).replace("\\", "/")
            trim_src = f"/{rel_str}" if src.startswith("/") else rel_str
        else:
            trim_src = str(trim_path)

        if (
            trim_path.is_file()
            and trim_path.stat().st_size > 0
            and trim_path.stat().st_mtime >= orig_path.stat().st_mtime
        ):
            return trim_src

        from PIL import Image

        with Image.open(orig_path) as im:
            rgba = im.convert("RGBA")
            w, h = rgba.size
            alpha = rgba.getchannel("A")
            mask = alpha.point(lambda v: 255 if v > 16 else 0)
            bbox = mask.getbbox()
            if not bbox:
                return src
            x0, y0, x1, y1 = bbox
            bw = x1 - x0
            bh = y1 - y0
            if bw <= 0 or bh <= 0:
                return src
            pad_x = int(round(bw * 0.04))
            pad_y = int(round(bh * 0.04))
            crop_box = (
                max(0, x0 - pad_x),
                max(0, y0 - pad_y),
                min(w, x1 + pad_x),
                min(h, y1 + pad_y),
            )
            cropped = rgba.crop(crop_box)
            tmp_path = trim_path.with_name(f".{trim_path.name}.tmp.{os.getpid()}")
            cropped.save(tmp_path, format="PNG")
            tmp_path.replace(trim_path)
        return trim_src
    except Exception:
        return src


def scene_art_for(job_dir: Path, scene_id: str) -> dict[str, Any] | None:
    doc = read_json(job_dir / "scene_art.json", None)
    entry = ((doc or {}).get("scenes") or {}).get(scene_id) if isinstance(doc, dict) else None
    if not isinstance(entry, dict) or not entry.get("src"):
        return None
    return {k: entry[k] for k in ("src", "composition", "motionHint", "hero") if entry.get(k)}


def run_scene_vector_step(job_dir: Path, script: dict[str, Any], request: dict[str, Any]) -> None:
    """Generate AI vector motion-stage specs per selected scene (non-fatal; skipped when disabled)."""
    mode = str(request.get("dynamicStage") or os.environ.get("MS_DYNAMIC_STAGE") or "auto").strip().lower()
    if mode in ("off", "0", "false", "none"):
        return
    try:
        write_status(
            job_dir,
            status="rendering",
            stage="scene-vector",
            progress=38,
            message="กำลังออกแบบฉากเวกเตอร์แอนิเมชันด้วย AI...",
        )
        import scene_vector  # local module in scripts/

        scene_vector.run_scene_vector_stage(job_dir, script, {**request, "id": request.get("id") or job_dir.name})
    except Exception as exc:  # never block the video on optional vector stage
        append_log(job_dir, f"[scene-vector] skipped: {exc}")


RELIGIOUS_SLOTS = frozenset({"islamic", "tazkiyah"})


def is_religious_job(script: dict[str, Any], request: dict[str, Any]) -> bool:
    if str(request.get("slot") or "").strip().lower() in RELIGIOUS_SLOTS:
        return True
    scenes = [sc for sc in script.get("scenes") or [] if isinstance(sc, dict)]
    return any(sc.get("arabic") for sc in scenes)


def enforce_story_prop_shots(script: dict[str, Any], style_id: str, religious: bool) -> list[str]:
    """Route topic scenes of look-47/48/49/50/51 to AI-prop shots; ration the fixed metaphor shots.

    Returns a list of change notes (empty if nothing changed). Mutates script in place.
    """
    sid = str(style_id or "").strip().lower()
    prop_shot = PROP_SHOTS.get(sid)
    if not prop_shot:
        return []
    metaphors = METAPHOR_SHOTS.get(sid, frozenset())
    scenes = [sc for sc in script.get("scenes") or [] if isinstance(sc, dict)]
    notes: list[str] = []
    metaphor_budget = 1
    if sid == "look-47":
        # Guarantee varied, topic-accurate StoryProp visuals in look-47 v2:
        # - Never fall back to repetitive box towers just because direction.object is set
        # - Never allow diorama-measure-stat on scenes without an actual stat value
        # - Never use the same shot back-to-back
        rotate_pool = ["diorama-stage-diorama", "diorama-cutaway-lens", "diorama-flow-path", "diorama-prop-hero"]
        prev_shot = ""
        rot_idx = 0
        for i, sc in enumerate(scenes):
            d = sc.get("direction") if isinstance(sc.get("direction"), dict) else {}
            shot = str(d.get("shot") or "").strip().lower()
            stat_obj = sc.get("stat") if isinstance(sc.get("stat"), dict) else None
            has_stat = bool(stat_obj and str(stat_obj.get("value") if stat_obj.get("value") is not None else "").strip())
            has_compare = bool(sc.get("compare"))
            has_steps = isinstance(sc.get("steps"), list) and len(sc.get("steps")) >= 2
            has_quote = bool((sc.get("quote") or {}).get("text")) if isinstance(sc.get("quote"), dict) else False
            new_shot = shot

            if shot == "diorama-measure-stat" and not has_stat:
                new_shot = rotate_pool[rot_idx % len(rotate_pool)]
                rot_idx += 1
            elif not new_shot:
                if i == 0:
                    new_shot = "diorama-build-title"
                elif has_stat:
                    new_shot = "diorama-measure-stat"
                elif has_compare:
                    new_shot = "diorama-compare-twin"
                elif has_steps:
                    new_shot = "diorama-steps-stack"
                elif has_quote and i == len(scenes) - 1:
                    new_shot = "diorama-xray-reveal"
                else:
                    new_shot = rotate_pool[rot_idx % len(rotate_pool)]
                    rot_idx += 1
            elif new_shot == "diorama-build-title" and i > 0:
                new_shot = rotate_pool[rot_idx % len(rotate_pool)]
                rot_idx += 1

            if new_shot == prev_shot:
                for _ in range(len(rotate_pool)):
                    cand = rotate_pool[rot_idx % len(rotate_pool)]
                    rot_idx += 1
                    if cand != prev_shot:
                        new_shot = cand
                        break
            prev_shot = new_shot

            needs_brief = not d.get("propBrief")
            if new_shot != shot or needs_brief:
                d = {**d, "shot": new_shot}
                if needs_brief:
                    d["propBrief"] = str(d.get("action") or sc.get("title") or "")[:220]
                sc["direction"] = d
                if new_shot != shot:
                    notes.append(f"{sc.get('id') or i + 1}: {shot or '-'} → {new_shot}")
        return notes
    if sid == "look-50":
        # Guarantee fresh visuals in look-50: prefer AI-drawn StoryProp shots, cap old cliché shots at 2/clip,
        # and never use the same shot back-to-back (except evidence scenes, which must never lose arabic/source).
        rotate_pool = ["cutout-prop-stage", "cutout-scene-diorama", "cutout-split-contrast"]
        cliche_budget = 2
        prev_shot = ""
        rot_idx = 0
        for i, sc in enumerate(scenes):
            d = sc.get("direction") if isinstance(sc.get("direction"), dict) else {}
            shot = str(d.get("shot") or "").strip().lower()
            is_evidence = bool(sc.get("arabic") or sc.get("source"))
            new_shot = shot
            if is_evidence:
                if shot not in ("cutout-evidence-scroll", "cutout-mirror-polish"):
                    new_shot = "cutout-evidence-scroll"
                elif shot == "cutout-mirror-polish" and cliche_budget <= 0:
                    new_shot = "cutout-evidence-scroll"
                if new_shot == prev_shot:
                    if new_shot == "cutout-evidence-scroll" and cliche_budget > 0:
                        new_shot = "cutout-mirror-polish"
                    elif new_shot == "cutout-mirror-polish":
                        new_shot = "cutout-evidence-scroll"
                if new_shot == "cutout-mirror-polish" and cliche_budget > 0:
                    cliche_budget -= 1
            elif not new_shot:
                new_shot = rotate_pool[rot_idx % len(rotate_pool)]
                rot_idx += 1
            elif new_shot in metaphors:
                if cliche_budget > 0 and i > 0:
                    cliche_budget -= 1
                else:
                    new_shot = rotate_pool[rot_idx % len(rotate_pool)]
                    rot_idx += 1
            if not is_evidence and new_shot == prev_shot:
                for _ in range(len(rotate_pool)):
                    cand = rotate_pool[rot_idx % len(rotate_pool)]
                    rot_idx += 1
                    if cand != prev_shot:
                        new_shot = cand
                        break
            prev_shot = new_shot
            needs_brief = (not is_evidence) and (not d.get("propBrief"))
            if new_shot != shot or needs_brief:
                d = {**d, "shot": new_shot}
                if needs_brief:
                    d["propBrief"] = str(d.get("action") or sc.get("title") or "")[:220]
                sc["direction"] = d
                if new_shot != shot:
                    notes.append(f"{sc.get('id') or i + 1}: {shot or '-'} → {new_shot}")
        return notes
    if sid == "look-51":
        # Guarantee visual variety in look-51: max 1 ink-walk-in per clip, and never two identical shots back-to-back.
        rotate_pool = ["ink-comic-panels", "ink-cause-effect", "ink-zoom-lens", "ink-sketch-hero", "ink-spotlight"]
        walk_budget = 1
        prev_shot = ""
        rot_idx = 0
        for i, sc in enumerate(scenes):
            d = sc.get("direction") if isinstance(sc.get("direction"), dict) else {}
            shot = str(d.get("shot") or "").strip().lower()
            new_shot = shot
            if not new_shot:
                new_shot = rotate_pool[rot_idx % len(rotate_pool)]
                rot_idx += 1
            elif new_shot == "ink-walk-in":
                if walk_budget > 0:
                    walk_budget -= 1
                else:
                    new_shot = rotate_pool[rot_idx % len(rotate_pool)]
                    rot_idx += 1
            if new_shot == prev_shot:
                for _ in range(len(rotate_pool)):
                    cand = rotate_pool[rot_idx % len(rotate_pool)]
                    rot_idx += 1
                    if cand != prev_shot:
                        new_shot = cand
                        break
            prev_shot = new_shot
            if new_shot != shot:
                d = {**d, "shot": new_shot}
                if not d.get("propBrief"):
                    d["propBrief"] = str(d.get("action") or sc.get("title") or "")[:220]
                sc["direction"] = d
                notes.append(f"{sc.get('id') or i + 1}: {shot or '-'} → {new_shot}")
        return notes

    metaphor_budget = 2 if religious else 1
    for i, sc in enumerate(scenes):
        if sc.get("arabic") or sc.get("source"):
            continue
        d = sc.get("direction") if isinstance(sc.get("direction"), dict) else {}
        shot = str(d.get("shot") or "").strip().lower()
        new_shot = shot
        if not religious and shot in RELIGIOUS_SHOTS:
            new_shot = prop_shot
        elif shot in metaphors:
            # keep at most one fixed metaphor, and never on the hook — the hook must show the topic
            if i == 0 or metaphor_budget <= 0:
                new_shot = prop_shot
            else:
                metaphor_budget -= 1
        elif not shot:
            new_shot = prop_shot
        if new_shot != shot:
            d = {**d, "shot": new_shot}
            if not d.get("propBrief"):
                d["propBrief"] = str(d.get("action") or sc.get("title") or "")[:220]
            sc["direction"] = d
            notes.append(f"{sc.get('id') or i + 1}: {shot or '-'} → {new_shot}")
    return notes


def run_scene_props_step(
    job_dir: Path,
    script: dict[str, Any],
    request: dict[str, Any],
    *,
    save_script: dict[str, Any] | None = None,
) -> None:
    style_id = str(request.get("styleId") or "").strip().lower()
    is_story_prop = style_id in STORY_PROP_STYLES
    is_generic_prop = style_id in GENERIC_PROP_STYLES
    if not (is_story_prop or is_generic_prop):
        return
    try:
        import scene_props  # local module in scripts/

        religious = is_religious_job(script, request)
        prop_shot = PROP_SHOTS.get(style_id, "")
        planned = scene_props.plan_prop_briefs(
            job_dir, script, style_id, STYLE_DIRECTOR_SHOTS.get(style_id, {}), prop_shot, religious
        )
        if planned:
            append_log(job_dir, f"[scene-props] planned briefs: {'; '.join(planned)}")
        notes: list[str] = []
        if is_story_prop:
            notes = enforce_story_prop_shots(script, style_id, religious)
        if planned or notes:
            atomic_write_json(job_dir / "script.json", save_script if save_script is not None else script)
        if notes:
            append_log(job_dir, f"[scene-props] shot routing: {'; '.join(notes)}")

        stage_req = {**request, "id": request.get("id") or job_dir.name}
        if is_generic_prop and not is_story_prop:
            scene_props.run_scene_props_stage(job_dir, script, stage_req, max_props=1, roles=("hero",))
        else:
            scene_props.run_scene_props_stage(job_dir, script, stage_req)
        # A prop shot without props would be an empty stage — let the planner pick a style shot instead
        if prop_shot:
            drawn = (read_json(job_dir / "scene_props.json", {}) or {}).get("scenes") or {}
            dropped = []
            for sc in script.get("scenes") or []:
                d = sc.get("direction") if isinstance(sc, dict) else None
                if isinstance(d, dict) and d.get("shot") == prop_shot and not drawn.get(str(sc.get("id"))):
                    d.pop("shot", None)
                    dropped.append(str(sc.get("id")))
            if dropped:
                append_log(job_dir, f"[scene-props] no props drawn for {', '.join(dropped)} → planner picks the shot")
                atomic_write_json(job_dir / "script.json", save_script if save_script is not None else script)
    except Exception as exc:  # noqa: BLE001
        append_log(job_dir, f"[scene-props] skipped: {exc}")


def scene_props_for(job_dir: Path, scene_id: str, palette: dict[str, str] | None = None) -> list[dict[str, Any]]:
    try:
        import scene_props  # local module in scripts/

        return scene_props.scene_props_for(job_dir, scene_id, palette)
    except Exception:
        return []


def scene_vector_for(
    job_dir: Path,
    scene_id: str,
    palette: dict[str, str] | None = None,
) -> dict[str, Any] | None:
    doc = read_json(job_dir / "scene_vector.json", None)
    entry = ((doc or {}).get("scenes") or {}).get(scene_id) if isinstance(doc, dict) else None
    if not isinstance(entry, dict) or not entry.get("elements"):
        return None
    try:
        import scene_vector  # local module in scripts/

        return scene_vector.validate_vector_spec(entry, palette or {})
    except Exception:
        return None


def build_props(
    job_dir: Path,
    script: dict[str, Any],
    timeline: dict[str, Any],
    request: dict[str, Any],
) -> Path:
    """Merge timeline.json (frames/cues) with script.json visual fields + style tokens."""
    sacred = is_sacred_request(request)
    style_id = str(request.get("styleId") or "look-1").strip()
    preset = get_style_preset(style_id)
    tokens = preset.get("tokens") or {}

    script_scenes = script.get("scenes") or []
    by_id: dict[str, dict[str, Any]] = {
        str(s.get("id")): s for s in script_scenes if isinstance(s, dict) and s.get("id")
    }

    religious_job = is_religious_job(script, request)
    merged_scenes: list[dict[str, Any]] = []
    tl_scenes = timeline.get("scenes") or []
    for idx, tl_sc in enumerate(tl_scenes):
        sid = str(tl_sc.get("id") or "")
        sc_src = by_id.get(sid) or (script_scenes[idx] if idx < len(script_scenes) else {})
        merged = {**sc_src, **tl_sc}
        # Prefer script.json editorial text & visual fields in case user edited them without changing narration
        for k in (
            "badge",
            "title",
            "subtitle",
            "visual",
            "bullets",
            "stat",
            "steps",
            "compare",
            "quote",
            "icon",
            "highlightWord",
            "highlight",
            "direction",
            "media",
            "flowImage",
            "kind",
            "source",
            "sourceNarrator",
            "arabic",
            "arabicMeaning",
            "statValue",
            "statPrefix",
            "statSuffix",
            "statLabel",
        ):
            if k in sc_src and sc_src[k] is not None:
                merged[k] = sc_src[k]
        if isinstance(merged.get("visual"), str):
            merged["visual"] = VISUAL_ALIASES.get(merged["visual"].lower(), merged["visual"].lower())
        if merged.get("highlightWord") and not merged.get("highlight"):
            merged["highlight"] = merged["highlightWord"]
        if isinstance(merged.get("steps"), list):
            merged["steps"] = [
                {
                    "step": str(it.get("step") or f"{i:02d}"),
                    "title": str(it.get("title") or it.get("label") or ""),
                    **({"detail": str(it["detail"])} if it.get("detail") else {}),
                }
                if isinstance(it, dict)
                else it
                for i, it in enumerate(merged["steps"], 1)
            ]
        if not sacred and style_id.lower() not in PURE_WORLD_STYLES:
            art = scene_art_for(job_dir, str(merged.get("id") or ""))
            if art:
                if isinstance(art.get("src"), str):
                    art["src"] = _trim_scene_art_png(art["src"])
                merged["art"] = art
            else:
                merged.pop("art", None)
            vec = scene_vector_for(
                job_dir,
                str(merged.get("id") or ""),
                palette=tokens.get("palette") if isinstance(tokens, dict) else None,
            )
            if vec:
                merged["vector"] = vec
            else:
                merged.pop("vector", None)
        else:
            merged.pop("art", None)
            merged.pop("vector", None)
            if style_id.lower() in PURE_WORLD_STYLES:
                merged.pop("flowImage", None)
        merged.pop("storyProps", None)
        sid_lower = style_id.lower()
        if sid_lower in STORY_PROP_STYLES:
            merged["worldTheme"] = "religious" if religious_job else "secular"
            sprops = scene_props_for(job_dir, str(merged.get("id") or ""))
            if sprops:
                merged["storyProps"] = sprops
        elif not sacred and sid_lower in GENERIC_PROP_STYLES:
            sprops = scene_props_for(
                job_dir,
                str(merged.get("id") or ""),
                palette=tokens.get("palette") if isinstance(tokens, dict) else None,
            )
            if sprops:
                merged["storyProps"] = sprops
        merged_scenes.append(merged)

    fps = int(timeline.get("fps") or script.get("fps") or 30)
    total_sec = float(timeline.get("totalSec") or 20.0)
    total_frames = int(timeline.get("totalFrames") or max(90, round(total_sec * fps)))
    brand_mode = resolve_brand_mode(request)
    remotion_brand = "none" if brand_mode in ("none", "dual") else brand_mode

    if sacred:
        sky_mode = _resolve_sacred_sky_mode(request, script)
        props: dict[str, Any] = {
            "title": str(script.get("title") or timeline.get("title") or ""),
            "fps": fps,
            "width": int(timeline.get("width") or script.get("width") or 1080),
            "height": int(timeline.get("height") or script.get("height") or 1920),
            "totalSec": total_sec,
            "totalFrames": total_frames,
            "skyMode": sky_mode,
            "brand": remotion_brand,
            "scenes": merged_scenes,
            "cues": timeline.get("cues") or [],
        }
    else:
        props = {
            "title": str(script.get("title") or timeline.get("title") or ""),
            "fps": fps,
            "width": int(timeline.get("width") or script.get("width") or 1080),
            "height": int(timeline.get("height") or script.get("height") or 1920),
            "totalSec": total_sec,
            "totalFrames": total_frames,
            "styleId": style_id,
            "styleName": preset.get("thName") or preset.get("enName") or style_id,
            "brand": remotion_brand,
            "tokens": tokens,
            "style": tokens,
            "scenes": merged_scenes,
            "cues": timeline.get("cues") or [],
        }
    props_path = job_dir / "props.json"
    atomic_write_json(props_path, props)
    append_log(
        job_dir,
        f"Built props.json: totalFrames={total_frames} fps={fps} scenes={len(merged_scenes)} "
        f"mode={'sacred' if sacred else 'studio'} style={style_id} brand={brand_mode} (remotion={remotion_brand})",
    )
    return props_path


def _extract_tag_value(text: str, prefix: str) -> str:
    for raw_line in (text or "").splitlines():
        s = raw_line.strip()
        if s.startswith(prefix):
            return s[len(prefix):].strip()
    return ""


def run_render_stage(
    job_dir: Path,
    props_path: Path,
    out_mp4: Path,
    *,
    composition: str = "StudioEngine",
) -> str:
    """Run motion-studio render <composition>, stream % progress (40..85), and record [render-node]."""
    write_status(job_dir, status="rendering", stage="rendering", progress=40, message="กำลังส่งงานเรนเดอร์ไปยังเครื่องลูกข่าย...")
    cmd = [
        MOTION_STUDIO_BIN,
        "render",
        composition,
        "-o",
        str(out_mp4),
        "--props",
        str(props_path),
        "--concurrency",
        "2",
    ]
    append_log(job_dir, f"Running render: {' '.join(cmd)}")
    proc = subprocess.Popen(
        cmd,
        cwd=str(BASE_DIR),
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        text=True,
        bufsize=1,
        start_new_session=True,
    )
    _active_procs.add(proc)
    last_progress = 40
    last_write_ts = time.monotonic()
    tail_lines: list[str] = []
    render_node = ""
    render_fallback = False
    pct_re = re.compile(r"(\d{1,3})%")
    frac_re = re.compile(r"Rendered\s+(\d+)\s*/\s*(\d+)", re.I)

    try:
        assert proc.stdout is not None
        buf = ""
        while True:
            ch = proc.stdout.read(1)
            if not ch:
                break
            if ch in ("\r", "\n"):
                line = buf.strip()
                buf = ""
                if not line:
                    continue
                tail_lines.append(line)
                if len(tail_lines) > 40:
                    tail_lines.pop(0)

                if line.startswith("[render-node]"):
                    append_log(job_dir, line)
                    node_val = line[len("[render-node]"):].strip()
                    if node_val and not node_val.startswith("none:"):
                        render_node = node_val
                        if node_val.startswith("homelab"):
                            render_fallback = True
                        write_status(
                            job_dir,
                            status="rendering",
                            stage="rendering",
                            progress=last_progress,
                            renderNode=render_node,
                            **({"renderFallback": True} if render_fallback else {}),
                            message=f"กำลังเรนเดอร์วิดีโอบน {render_node}...",
                        )
                    continue

                if line.startswith(("[render-wait]", "[render-retry]", "[render-fallback]", "[render-error]")):
                    append_log(job_dir, line)
                    is_fallback = line.startswith("[render-fallback]")
                    if is_fallback:
                        render_fallback = True
                    human_msg = re.sub(r"^\[render-[a-z]+\]\s*", "", line).strip()
                    if human_msg and not line.startswith("[render-error]"):
                        write_status(
                            job_dir,
                            status="rendering",
                            stage="rendering",
                            progress=last_progress,
                            **({"renderFallback": True} if is_fallback else {}),
                            message=human_msg,
                        )
                    continue

                pct: float | None = None
                m_frac = frac_re.search(line)
                if m_frac:
                    cur, tot = int(m_frac.group(1)), max(1, int(m_frac.group(2)))
                    pct = min(100.0, (cur / tot) * 100.0)
                else:
                    m_pct = pct_re.findall(line)
                    if m_pct:
                        val = int(m_pct[-1])
                        if 0 <= val <= 100:
                            pct = float(val)

                if pct is not None:
                    mapped = 40 + int(round(pct * 0.45))
                    mapped = clamp(mapped, 40, 85)
                    now_t = time.monotonic()
                    if mapped >= last_progress + 2 or (mapped > last_progress and now_t - last_write_ts >= 1.5):
                        last_progress = mapped
                        last_write_ts = now_t
                        node_txt = f"บน {render_node} " if render_node else ""
                        write_status(
                            job_dir,
                            status="rendering",
                            stage="rendering",
                            progress=mapped,
                            **({"renderNode": render_node} if render_node else {}),
                            message=f"กำลังเรนเดอร์วิดีโอ{node_txt}({int(round(pct))}%)",
                        )
            else:
                buf += ch

        if buf.strip():
            line = buf.strip()
            tail_lines.append(line)
            if line.startswith(("[render-node]", "[render-wait]", "[render-retry]", "[render-fallback]", "[render-error]")):
                append_log(job_dir, line)

        rc = proc.wait()
    finally:
        _active_procs.discard(proc)

    if rc != 0 or not out_mp4.exists():
        err_tail = " | ".join(tail_lines[-5:]) if tail_lines else f"render exited {rc}"
        append_log(job_dir, f"Render failed (rc={rc}): {err_tail}")
        raise RuntimeError(f"เรนเดอร์วิดีโอไม่สำเร็จ: {err_tail[:240]}")
    write_status(
        job_dir,
        status="rendering",
        stage="rendering",
        progress=85,
        **({"renderNode": render_node} if render_node else {}),
        **({"renderFallback": True} if render_fallback else {}),
    )
    append_log(job_dir, f"Render finished on {render_node or 'unknown'}: {out_mp4} ({out_mp4.stat().st_size} bytes)")
    return render_node


def run_mix_stage(
    job_dir: Path,
    render_mp4: Path,
    timeline_path: Path,
    final_mp4: Path,
    bgm: str,
    bgm_vol: float | None = None,
    duck_db: float | None = None,
) -> str:
    write_status(job_dir, status="mixing", stage="mixing", progress=87, message="กำลังส่งงานผสมเสียงไปยังเครื่องลูกข่าย...")
    if bgm not in VALID_BGMS and not Path(bgm).exists():
        bgm = "warm_tech"
    cmd = [
        MOTION_STUDIO_BIN,
        "mix",
        str(render_mp4),
        str(timeline_path),
        "-o",
        str(final_mp4),
        "--bgm",
        bgm,
    ]
    if bgm_vol is not None:
        cmd.extend(["--bgm-vol", f"{bgm_vol:.3f}"])
    if duck_db is not None:
        cmd.extend(["--duck-db", f"{duck_db:.1f}"])
    append_log(
        job_dir,
        f"Running mix: bgm={bgm}"
        + (f", bgm_vol={bgm_vol:.3f}" if bgm_vol is not None else "")
        + (f", duck_db={duck_db:.1f}" if duck_db is not None else ""),
    )
    rc, stdout, stderr = _run_subprocess(
        cmd,
        cwd=BASE_DIR,
        timeout=600,
    )
    mix_node = _extract_tag_value(stderr, "[mix-node]")
    if not mix_node and stdout.strip():
        try:
            mix_meta = json.loads(stdout.strip())
            if isinstance(mix_meta, dict) and mix_meta.get("node"):
                mix_node = str(mix_meta["node"])
        except Exception:
            pass
    if mix_node:
        append_log(job_dir, f"[mix-node] {mix_node}")
    if rc != 0 or not final_mp4.exists():
        err = (stderr or stdout or f"mix exited {rc}").strip()
        append_log(job_dir, f"Mix failed: {err}")
        raise RuntimeError(f"ผสมเสียงไม่สำเร็จ: {err.splitlines()[-1][:200]}")
    write_status(
        job_dir,
        status="mixing",
        stage="mixing",
        progress=90,
        **({"mixNode": mix_node} if mix_node else {}),
    )
    append_log(job_dir, f"Mix finished on {mix_node or 'unknown'}: {final_mp4} ({final_mp4.stat().st_size} bytes)")
    return mix_node


def run_brand_stage(
    job_dir: Path,
    src_mp4: Path,
    out_mp4: Path,
    *,
    brand: str,
    add_watermark: bool = False,
    add_bumper: bool = True,
) -> str:
    """Apply corner watermark (optional) and/or outro bumper via motion-studio brand (offloaded)."""
    write_status(
        job_dir,
        status="mixing",
        stage="branding",
        progress=91,
        message=f"กำลังใส่โลโก้ลอยและต่อท้าย Bumper ({brand})...",
    )
    cmd = [
        MOTION_STUDIO_BIN,
        "brand",
        str(src_mp4),
        "-o",
        str(out_mp4),
        "--brand",
        brand,
    ]
    if add_watermark:
        cmd.append("--watermark")
    if not add_bumper:
        cmd.append("--no-bumper")
    append_log(
        job_dir,
        f"Running brand: brand={brand}, watermark={add_watermark}, bumper={add_bumper} -> {out_mp4.name}",
    )
    rc, stdout, stderr = _run_subprocess(cmd, cwd=BASE_DIR, timeout=660)
    brand_node = _extract_tag_value(stderr, "[brand-node]")
    if not brand_node and stdout.strip():
        try:
            meta = json.loads(stdout.strip().splitlines()[-1])
            if isinstance(meta, dict) and meta.get("node"):
                brand_node = str(meta["node"])
        except Exception:
            pass
    if brand_node:
        append_log(job_dir, f"[brand-node] {brand_node}")
    if rc != 0 or not out_mp4.exists() or out_mp4.stat().st_size == 0:
        err = (stderr or stdout or f"brand exited {rc}").strip()
        append_log(job_dir, f"Brand failed ({brand}): {err}")
        raise RuntimeError(f"ใส่โลโก้/Bumper ({brand}) ไม่สำเร็จ: {err.splitlines()[-1][:200]}")
    append_log(
        job_dir,
        f"Brand ({brand}) finished on {brand_node or 'unknown'}: {out_mp4.name} ({out_mp4.stat().st_size} bytes)",
    )
    return brand_node


def run_preview_stage(job_dir: Path, video_mp4: Path, timeline_path: Path | None) -> dict[str, str]:
    write_status(job_dir, status="preview", stage="preview", progress=92, message="กำลังสร้างภาพตัวอย่างและ Storyboard บนเครื่องลูกข่าย...")
    preview_dir = job_dir / "preview"
    preview_dir.mkdir(parents=True, exist_ok=True)
    cmd = [
        MOTION_STUDIO_BIN,
        "preview",
        str(video_mp4),
        "-o",
        str(preview_dir),
        "--prefix",
        "preview",
    ]
    if timeline_path and timeline_path.exists():
        cmd.extend(["--timeline", str(timeline_path)])
    rc, stdout, stderr = _run_subprocess(
        cmd,
        cwd=BASE_DIR,
        timeout=600,
    )
    preview_node = _extract_tag_value(stderr, "[preview-node]")
    if not preview_node and stdout.strip():
        try:
            prev_meta = json.loads(stdout.strip())
            if isinstance(prev_meta, dict) and prev_meta.get("node"):
                preview_node = str(prev_meta["node"])
        except Exception:
            pass
    if preview_node:
        append_log(job_dir, f"[preview-node] {preview_node}")
    if rc != 0:
        err = (stderr or stdout or f"preview exited {rc}").strip()
        append_log(job_dir, f"Preview warning (non-fatal): {err}")
        return {}
    sb = preview_dir / "preview_storyboard.png"
    gif = preview_dir / "preview_preview.gif"
    res: dict[str, str] = {}
    if sb.exists():
        res["storyboardFile"] = "preview/preview_storyboard.png"
        res["storyboardPath"] = str(sb)
    if gif.exists():
        res["gifFile"] = "preview/preview_preview.gif"
        res["gifPath"] = str(gif)
    if preview_node:
        res["previewNode"] = preview_node
        write_status(job_dir, previewNode=preview_node)
    append_log(job_dir, f"Preview generated on {preview_node or 'unknown'}: {list(res.keys())}")
    return res


def probe_duration(video_path: Path) -> float:
    rc, stdout, _stderr = _run_subprocess(
        [
            "ffprobe",
            "-v",
            "error",
            "-show_entries",
            "format=duration",
            "-of",
            "default=noprint_wrappers=1:nokey=1",
            str(video_path),
        ],
        timeout=30,
    )
    if rc == 0:
        try:
            return round(float(stdout.strip()), 3)
        except ValueError:
            pass
    return 0.0


def copy_to_videos_dir(src_mp4: Path, dest_name: str) -> Path:
    last_err: Exception | None = None
    for attempt in range(4):
        try:
            target_dir = OUTPUT_VIDEOS_DIR.resolve() if OUTPUT_VIDEOS_DIR.is_symlink() else OUTPUT_VIDEOS_DIR
            os.makedirs(target_dir, exist_ok=True)
            dest_real = target_dir / dest_name
            tmp_real = target_dir / f".{dest_name}.tmp.{os.getpid()}"
            try:
                shutil.copyfile(src_mp4, tmp_real)
                os.replace(tmp_real, dest_real)
            finally:
                try:
                    tmp_real.unlink(missing_ok=True)
                except OSError:
                    pass
            return OUTPUT_VIDEOS_DIR / dest_name
        except OSError as exc:
            last_err = exc
            time.sleep(2.0 * (attempt + 1))
    assert last_err is not None
    raise last_err


def copy_preview_to_videos_dir(
    job_dir: Path,
    preview_info: dict[str, str],
    stem: str,
) -> dict[str, str]:
    """Copy preview storyboard PNG and preview GIF to OUTPUT_VIDEOS_DIR as <stem>_storyboard.png / <stem>_preview.gif."""
    copied: dict[str, str] = {}
    sb_raw = preview_info.get("storyboardPath")
    if sb_raw:
        sb_src = Path(sb_raw)
        if sb_src.exists():
            sb_dest = copy_to_videos_dir(sb_src, f"{stem}_storyboard.png")
            copied["storyboardOutPath"] = str(sb_dest)
            append_log(job_dir, f"Copied storyboard to {sb_dest}")
    gif_raw = preview_info.get("gifPath")
    if gif_raw:
        gif_src = Path(gif_raw)
        if gif_src.exists():
            gif_dest = copy_to_videos_dir(gif_src, f"{stem}_preview.gif")
            copied["gifOutPath"] = str(gif_dest)
            append_log(job_dir, f"Copied preview GIF to {gif_dest}")
    return copied


def maybe_send_telegram(job_dir: Path, video_path: Path, caption: str, enabled: bool) -> tuple[bool, str | None]:
    if not enabled:
        return False, None
    write_status(job_dir, status="delivering", stage="delivering", progress=97, message="กำลังส่งวิดีโอเข้า Telegram...")
    cmd = [MOTION_STUDIO_BIN, "send-telegram", str(video_path), caption]
    append_log(job_dir, f"Sending video to Telegram: {video_path.name}")
    try:
        # nén ไฟล์ >48MB + อัปโหลดช้า (Telegram uplink บางช่วงเหลือ ~60KB/s) ต้องเผื่อเวลาให้พอ
        rc, stdout, stderr = _run_subprocess(cmd, cwd=BASE_DIR, timeout=900)
    except TimeoutError as exc:
        append_log(job_dir, f"Telegram send failed (non-fatal): {exc}")
        return False, str(exc)[:200]
    if rc != 0:
        err = (stderr or stdout or f"send-telegram exited {rc}").strip()
        append_log(job_dir, f"Telegram send failed (non-fatal): {err}")
        return False, err.splitlines()[-1][:200]
    append_log(job_dir, "Telegram delivery succeeded.")
    return True, None


def _next_version_number(job_dir: Path) -> int:
    job = read_json(job_dir / "job.json", {}) or {}
    versions = job.get("versions") if isinstance(job, dict) else []
    max_v = 1 if (job_dir / "final.mp4").exists() else 0
    if isinstance(versions, list):
        for v in versions:
            if isinstance(v, dict):
                try:
                    max_v = max(max_v, int(v.get("version", 0)))
                except (TypeError, ValueError):
                    pass
    return max_v + 1


def _latest_video_path(job_dir: Path) -> Path:
    job = read_json(job_dir / "job.json", {}) or {}
    versions = job.get("versions") if isinstance(job, dict) else []
    if isinstance(versions, list) and versions:
        last = versions[-1]
        if isinstance(last, dict) and last.get("file"):
            cand = job_dir / str(last["file"])
            if cand.exists():
                return cand
    cand = job_dir / "final.mp4"
    if cand.exists():
        return cand
    raise FileNotFoundError("ไม่พบไฟล์วิดีโอต้นฉบับ (final.mp4) กรุณาสร้างวิดีโอก่อนตัดต่อ")


def _latest_render_path(job_dir: Path) -> Path:
    best_v = -1
    best_path: Path | None = None
    for p in job_dir.glob("render_v*.mp4"):
        m = re.fullmatch(r"render_v(\d+)\.mp4", p.name)
        if m:
            v = int(m.group(1))
            if v > best_v:
                best_v = v
                best_path = p
    if best_path is not None and best_path.exists():
        return best_path
    cand = job_dir / "render.mp4"
    if cand.exists():
        return cand
    raise RuntimeError("ไม่พบไฟล์วิดีโอที่เรนเดอร์ไว้ (render.mp4) กรุณาสร้างวิดีโอก่อนผสมเสียงใหม่")


def _resume_output_ok(out: Path, *, newer_than: float, video: bool = False) -> bool:
    """True when out exists, is at least as new as its input and (for videos) ffprobe can read it."""
    try:
        st = out.stat()
    except OSError:
        return False
    if st.st_size <= 0 or st.st_mtime + 1 < newer_than:
        return False
    return not video or probe_duration(out) > 0


def _resume_preview_info(job_dir: Path, final_mp4: Path, job: dict[str, Any]) -> dict[str, str] | None:
    sb = job_dir / "preview" / "preview_storyboard.png"
    gif = job_dir / "preview" / "preview_preview.gif"
    final_mtime = final_mp4.stat().st_mtime
    if not (_resume_output_ok(sb, newer_than=final_mtime) and _resume_output_ok(gif, newer_than=final_mtime)):
        return None
    info = {
        "storyboardFile": "preview/preview_storyboard.png",
        "storyboardPath": str(sb),
        "gifFile": "preview/preview_preview.gif",
        "gifPath": str(gif),
    }
    if job.get("previewNode"):
        info["previewNode"] = str(job["previewNode"])
    return info


def stage_resume(job_dir: Path) -> dict[str, Any]:
    """Continue a failed/interrupted job from the first stage whose output is missing or stale."""
    request = read_json(job_dir / "request.json", {}) or {}
    if not (job_dir / "script.json").exists():
        append_log(job_dir, "[resume] script.json missing -> restarting from draft (research + script)")
        result = stage_draft(job_dir)
        if str(request.get("mode") or "oneshot") == "draft":
            return result
    return stage_build(job_dir, resume=True)


def stage_build(
    job_dir: Path,
    *,
    as_new_version: bool = False,
    edit_scene_id: str | None = None,
    resume: bool = False,
) -> dict[str, Any]:
    """Run build pipeline (or edit-scene rebuild as final_v{N}.mp4).

    resume=True reuses render.mp4 / final.mp4 / preview from a previous run when each is newer than its
    input (script.json as of job start -> render -> final -> preview); a script edit forces a re-render.
    """
    request = read_json(job_dir / "request.json", {}) or {}
    # Captured before news-media may rewrite script.json during this run.
    script_mtime = (job_dir / "script.json").stat().st_mtime if (job_dir / "script.json").exists() else 0.0
    script = read_json(job_dir / "script.json")
    if not isinstance(script, dict):
        raise FileNotFoundError("ไม่พบไฟล์ script.json กรุณาร่างบทก่อนสั่งสร้างวิดีโอ")
    ok, errs = validate_script(script)
    if not ok:
        raise ValueError(f"ไฟล์ script.json ไม่ถูกต้อง: {'; '.join(errs)}")

    sacred = is_sacred_request(request)
    style_id = str(request.get("styleId") or "look-1").strip()
    preset = get_style_preset(style_id)
    bgm = str(request.get("bgm") or preset.get("defaultBgm") or ("dawn_ambient" if sacred else "warm_tech")).strip()
    if sacred and bgm != "none":
        bgm = "dawn_ambient"
    composition = "SacredStoryReel" if sacred else "StudioEngine"
    slug = safe_slug(job_dir.name)
    title = str(script.get("title") or request.get("topic") or job_dir.name)

    with acquire_render_lock(job_dir):
        ledger_start = credit_ledger.count_ledger_lines()
        timeline = run_tts_stage(job_dir, script)
        if not as_new_version:
            script, timeline = maybe_shorten_after_tts(job_dir, script, timeline, request)
        timeline_path = job_dir / "work" / "timeline.json"
        if request.get("newsMedia") and not as_new_version and not sacred:
            run_news_media_step(job_dir, script, request)
        is_pure_world = style_id.lower() in PURE_WORLD_STYLES
        flow_summary: dict[str, Any] = {}
        if not as_new_version and not is_pure_world:
            flow_summary = run_flow_media_step(job_dir, script, request)
        if not flow_summary and not is_pure_world:
            flow_summary = read_json(job_dir / "flow_images.json", {}) or {}
        if not sacred and not is_pure_world:
            art_script = {
                **script,
                "scenes": [
                    s
                    for s in script.get("scenes") or []
                    if not (isinstance(s, dict) and (s.get("media") or s.get("flowImage")))
                ],
            }
            # Stock 20-icon Blender scene_art (coin-stack/server-rack/shield-lock) is opt-in only
            # because topic-specific scene_vector + scene_props draw the actual scientific objects/diagrams.
            scene_art_mode = str(request.get("sceneArt") or os.environ.get("MS_SCENE_ART") or "off").strip().lower()
            if scene_art_mode in ("on", "1", "true", "auto-3d"):
                run_scene_art_step(job_dir, art_script, request)
            run_scene_vector_step(job_dir, art_script, request)
        news = is_news_request(request)
        if (
            not news
            and (
                style_id.lower() in STORY_PROP_STYLES
                or (not sacred and style_id.lower() in GENERIC_PROP_STYLES)
            )
            and not as_new_version
        ):
            props_script = {
                **script,
                "scenes": [
                    s
                    for s in script.get("scenes") or []
                    if not (isinstance(s, dict) and (s.get("media") or s.get("flowImage")))
                ],
            }
            if props_script["scenes"]:
                run_scene_props_step(job_dir, props_script, request, save_script=script)
                props_by_id = {
                    str(s.get("id")): s
                    for s in props_script["scenes"]
                    if isinstance(s, dict) and s.get("id")
                }
                for sc in script.get("scenes") or []:
                    if not isinstance(sc, dict):
                        continue
                    updated = props_by_id.get(str(sc.get("id") or ""))
                    if updated is None:
                        continue
                    if "direction" in updated:
                        sc["direction"] = updated["direction"]
                    if "storyProps" in updated:
                        sc["storyProps"] = updated["storyProps"]
        props_path = build_props(job_dir, script, timeline, request)

        delta = credit_ledger.summarize_ledger_slice(ledger_start)
        credit_summary = credit_ledger.get_credit_summary()
        tl_cost = timeline.get("ttsCost") if isinstance(timeline, dict) and isinstance(timeline.get("ttsCost"), dict) else {}
        voice_name = str(script.get("voice") or timeline.get("voice") or "")
        cost_thb = round(float(delta.get("costThb") or 0.0), 2)
        cost_usd = round(float(delta.get("costUsd") or 0.0), 4)
        clip_total_thb = round(float(tl_cost.get("clipTotalThb") if tl_cost.get("clipTotalThb") is not None else cost_thb), 2)
        rem_thb = credit_summary.get("remainingThb") if credit_summary.get("ok") else None
        low_thb = float(credit_summary.get("lowThb") if credit_summary.get("lowThb") is not None else 10.0)
        is_low_credit = bool(credit_summary.get("isLow")) if credit_summary.get("ok") else False

        if delta.get("calls", 0) > 0 and credit_summary.get("ok"):
            alert_res = credit_ledger.maybe_send_low_credit_alert(credit_summary, source=f"video-studio:{job_dir.name}")
            if alert_res.get("alerted"):
                append_log(job_dir, f"Low Gemini credit Telegram alert sent (remaining=฿{rem_thb:.2f} < ฿{low_thb:.0f})")

        cost_details = {
            "costThb": cost_thb,
            "costUsd": cost_usd,
            "clipTotalThb": clip_total_thb,
            "apiCalls": int(delta.get("calls") or 0),
            "cachedScenes": int(tl_cost.get("cachedScenes") or 0),
            "inputTokens": int(delta.get("inputTokens") or 0),
            "outputTokens": int(delta.get("outputTokens") or 0),
            "thoughtsTokens": int(delta.get("thoughtsTokens") or 0),
            "voice": voice_name,
            "engine": str(tl_cost.get("engine") or ("gemini" if voice_name.startswith("gemini:") else "edge-tts")),
            "remainingThb": rem_thb,
            "lowThb": low_thb,
            "isLowCredit": is_low_credit,
        }
        append_log(
            job_dir,
            f"TTS cost: this_build=฿{cost_thb:.2f} (${cost_usd:.4f}, calls={cost_details['apiCalls']}), "
            f"clip_total=฿{clip_total_thb:.2f}, remaining=~฿{rem_thb if rem_thb is not None else '?'}",
        )

        brand_mode = resolve_brand_mode(request)
        if as_new_version and (job_dir / "final.mp4").exists():
            ver = _next_version_number(job_dir)
            render_mp4 = job_dir / f"render_v{ver}.mp4"
            mixed_mp4 = job_dir / f"mixed_v{ver}.mp4"
            final_mp4 = job_dir / f"final_v{ver}.mp4"
            fb_final_mp4 = job_dir / f"final_v{ver}_jaisangob.mp4"
            dest_name = f"{slug}_v{ver}.mp4"
            fb_dest_name = f"{slug}_v{ver}_jaisangob.mp4"
            kind = f"edit-scene:{edit_scene_id}" if edit_scene_id else "edit-scene"
        else:
            ver = 1
            render_mp4 = job_dir / "render.mp4"
            mixed_mp4 = job_dir / "mixed.mp4"
            final_mp4 = job_dir / "final.mp4"
            fb_final_mp4 = job_dir / "final_jaisangob.mp4"
            dest_name = f"{slug}.mp4"
            fb_dest_name = f"{slug}_jaisangob.mp4"
            kind = "build"

        prev_job = (read_json(job_dir / "job.json", {}) or {}) if resume else {}
        prev_outputs = prev_job.get("outputs") if isinstance(prev_job.get("outputs"), dict) else {}
        if resume and _resume_output_ok(render_mp4, newer_than=script_mtime, video=True):
            render_node = str(prev_job.get("renderNode") or "")
            append_log(job_dir, f"[resume] reuse {render_mp4.name} (skip render)")
        else:
            render_node = run_render_stage(job_dir, props_path, render_mp4, composition=composition)

        brand_node = ""
        fb_master_copy: Path | None = None
        if brand_mode == "none":
            if resume and _resume_output_ok(final_mp4, newer_than=render_mp4.stat().st_mtime, video=True):
                mix_node = str(prev_job.get("mixNode") or "")
                append_log(job_dir, f"[resume] reuse {final_mp4.name} (skip mix)")
            else:
                mix_node = run_mix_stage(job_dir, render_mp4, timeline_path, final_mp4, bgm)
        else:
            if resume and _resume_output_ok(mixed_mp4, newer_than=render_mp4.stat().st_mtime, video=True):
                mix_node = str(prev_job.get("mixNode") or "")
                append_log(job_dir, f"[resume] reuse {mixed_mp4.name} (skip mix)")
            else:
                mix_node = run_mix_stage(job_dir, render_mp4, timeline_path, mixed_mp4, bgm)

            reuse_brand = (
                resume
                and bool(prev_outputs.get("bumperApplied"))
                and _resume_output_ok(final_mp4, newer_than=mixed_mp4.stat().st_mtime, video=True)
                and (brand_mode != "dual" or _resume_output_ok(fb_final_mp4, newer_than=mixed_mp4.stat().st_mtime, video=True))
            )
            if reuse_brand:
                brand_node = str(prev_outputs.get("brandNode") or "")
                append_log(job_dir, f"[resume] reuse branded {final_mp4.name} (skip brand)")
            elif brand_mode == "dual":
                # Render once, then stamp 2 channel-specific versions:
                # 1) YouTube / default -> ย่อโลกมายำ (watermark + bumper)
                # 2) Facebook Page -> ใจที่สงบเมื่อรำลึก (watermark + bumper)
                brand_node = run_brand_stage(
                    job_dir,
                    mixed_mp4,
                    final_mp4,
                    brand="yaolok",
                    add_watermark=True,
                    add_bumper=True,
                )
                fb_brand_node = run_brand_stage(
                    job_dir,
                    mixed_mp4,
                    fb_final_mp4,
                    brand="jaisangob",
                    add_watermark=True,
                    add_bumper=True,
                )
                brand_node = brand_node or fb_brand_node
            else:
                # Single-brand: Remotion already rendered <CornerWatermark>, append bumper cleanly
                brand_node = run_brand_stage(
                    job_dir,
                    mixed_mp4,
                    final_mp4,
                    brand=brand_mode,
                    add_watermark=False,
                    add_bumper=True,
                )

        preview_info = _resume_preview_info(job_dir, final_mp4, prev_job) if resume else None
        if preview_info is not None:
            append_log(job_dir, "[resume] reuse preview storyboard/GIF (skip preview)")
        else:
            preview_info = run_preview_stage(job_dir, final_mp4, timeline_path)
        preview_node = preview_info.get("previewNode") or ""
        preview_out = copy_preview_to_videos_dir(job_dir, preview_info, Path(dest_name).stem)

        master_copy = copy_to_videos_dir(final_mp4, dest_name)
        append_log(job_dir, f"Copied master video to {master_copy}")
        if brand_mode == "dual" and fb_final_mp4.exists():
            fb_master_copy = copy_to_videos_dir(fb_final_mp4, fb_dest_name)
            append_log(job_dir, f"Copied Facebook (jaisangob) video to {fb_master_copy}")

        send_tg = bool(request.get("sendTelegram", True)) and not as_new_version
        if cost_thb > 0:
            cost_line = f"💸 ค่าเสียงพากย์คลิปนี้: ฿{cost_thb:.2f}"
        elif voice_name.startswith("gemini:") and clip_total_thb > 0:
            cost_line = f"💸 ค่าเสียงรอบนี้: ฿0.00 (แคช · รวมทั้งคลิป ฿{clip_total_thb:.2f})"
        else:
            cost_line = "💸 ค่าเสียงพากย์คลิปนี้: ฿0.00 (ฟรี)"
        rem_line = f" · เครดิตคงเหลือ ~฿{rem_thb:.2f}" if rem_thb is not None else ""
        low_line = f"\n⚠️ เครดิต Gemini API ใกล้หมด (ต่ำกว่า ฿{low_thb:.0f})!" if is_low_credit else ""
        tg_video = fb_master_copy if (brand_mode == "dual" and fb_master_copy is not None and fb_master_copy.exists()) else master_copy
        tg_caption = f"{title}\n{cost_line}{rem_line}{low_line}"
        tg_ok, tg_err = maybe_send_telegram(job_dir, tg_video, tg_caption, send_tg)

        dur = probe_duration(final_mp4) or float(timeline.get("totalSec") or 0.0)
        size_bytes = master_copy.stat().st_size

        node_fields: dict[str, Any] = {}
        if render_node:
            node_fields["renderNode"] = render_node
        if mix_node:
            node_fields["mixNode"] = mix_node
        if brand_node:
            node_fields["brandNode"] = brand_node
        if preview_node:
            node_fields["previewNode"] = preview_node

        outputs: dict[str, Any] = {
            "videoPath": str(master_copy),
            "jobVideoFile": final_mp4.name,
            "watchUrl": make_watch_url(master_copy),
            "downloadUrl": make_download_url(master_copy),
            "durationSec": dur,
            "sizeBytes": size_bytes,
            "telegramSent": tg_ok,
            "brand": brand_mode,
            "watermarkApplied": brand_mode != "none",
            "bumperApplied": brand_mode != "none",
            "costThb": cost_thb,
            "costUsd": cost_usd,
            "costDetails": cost_details,
            **node_fields,
            **preview_info,
            **preview_out,
        }
        if fb_master_copy is not None and fb_master_copy.exists():
            outputs["facebookVideoPath"] = str(fb_master_copy)
            outputs["facebookJobVideoFile"] = fb_final_mp4.name
            outputs["facebookWatchUrl"] = make_watch_url(fb_master_copy)
            outputs["facebookDownloadUrl"] = make_download_url(fb_master_copy)
        flow_imgs = flow_summary.get("images") if isinstance(flow_summary, dict) and isinstance(flow_summary.get("images"), list) else []
        if flow_imgs:
            outputs["flowImageCount"] = len(flow_imgs)
            outputs["flowImages"] = flow_imgs
        if tg_err:
            outputs["telegramError"] = tg_err

        job = read_json(job_dir / "job.json", {}) or {}
        versions = list(job.get("versions") or [])
        version_entry: dict[str, Any] = {
            "version": ver,
            "kind": kind,
            "file": final_mp4.name,
            "videoPath": str(master_copy),
            "watchUrl": make_watch_url(master_copy),
            "downloadUrl": make_download_url(master_copy),
            "durationSec": dur,
            "sizeBytes": size_bytes,
            "costThb": cost_thb,
            "costUsd": cost_usd,
            "costDetails": cost_details,
            "createdAt": now_iso(),
            **node_fields,
            **preview_out,
        }
        if ver == 1:
            versions = [v for v in versions if v.get("version") != 1]
            versions.insert(0, version_entry)
        else:
            versions.append(version_entry)

        done_msg = f"สร้างวิดีโอเสร็จสมบูรณ์ · ค่าใช้จ่าย ฿{cost_thb:.2f}"
        if rem_thb is not None:
            done_msg += f" (คงเหลือ ~฿{rem_thb:.2f})"
        if render_node:
            done_msg += f" · เรนเดอร์บน {render_node}"
        return write_status(
            job_dir,
            status="done",
            stage="done",
            progress=100,
            title=title,
            outputs=outputs,
            versions=versions,
            error=None,
            message=done_msg,
            **node_fields,
        )


def stage_trim(job_dir: Path, start_sec: float, end_sec: float) -> dict[str, Any]:
    """Trim active video to [start_sec, end_sec] into final_v{N}.mp4 without overwriting original."""
    src_mp4 = _latest_video_path(job_dir)
    total_dur = probe_duration(src_mp4)
    if start_sec < 0 or end_sec <= start_sec:
        raise ValueError(f"ช่วงเวลา trim ไม่ถูกต้อง (start={start_sec}, end={end_sec})")
    if total_dur > 0 and start_sec >= total_dur:
        raise ValueError(f"เวลาเริ่มต้น ({start_sec}s) เกินความยาววิดีโอ ({total_dur}s)")
    clamped_end = min(end_sec, total_dur) if total_dur > 0 else end_sec

    ver = _next_version_number(job_dir)
    out_mp4 = job_dir / f"final_v{ver}.mp4"
    slug = safe_slug(job_dir.name)

    write_status(job_dir, status="editing", stage="trim", progress=50, message=f"กำลังตัดหัวท้าย ({start_sec:.2f}s–{clamped_end:.2f}s)...")
    append_log(job_dir, f"Trimming {src_mp4.name} [{start_sec:.3f}, {clamped_end:.3f}] -> {out_mp4.name}")

    argv = [
        "-ss",
        f"{start_sec:.3f}",
        "-to",
        f"{clamped_end:.3f}",
        "-i",
        str(src_mp4),
        "-c:v",
        "libx264",
        "-crf",
        "18",
        "-preset",
        "veryfast",
        "-pix_fmt",
        "yuv420p",
        "-c:a",
        "aac",
        "-b:a",
        "192k",
        "-movflags",
        "+faststart",
    ]
    offload_rc = _offload_ffmpeg(
        job_dir,
        argv,
        [src_mp4],
        out_mp4,
        label="trim",
        stage="trim",
        timeout_sec=600,
        status_msg="กำลังตัดต่อบนเครื่องลูกข่าย...",
        progress=50,
    )
    if offload_rc != 0 or not out_mp4.exists():
        reason = "no worker node online (rc=3)" if offload_rc == 3 else f"offload rc={offload_rc}"
        append_log(job_dir, f"Trim offload fallback to local throttled ffmpeg ({reason})")
        cmd = ["nice", "-n", "15", "ffmpeg", "-y", "-v", "error", *argv, "-threads", "2", str(out_mp4)]
        rc, stdout, stderr = _run_subprocess(cmd, timeout=300)
        if rc != 0 or not out_mp4.exists():
            err = (stderr or stdout or f"ffmpeg trim exited {rc}").strip()
            raise RuntimeError(f"ตัดหัวท้ายวิดีโอไม่สำเร็จ: {err.splitlines()[-1][:200]}")

    return _finalize_edit_version(job_dir, out_mp4, ver, f"trim:{start_sec:.2f}-{clamped_end:.2f}", f"{slug}_v{ver}.mp4")


def stage_cut(job_dir: Path, cut_from: float, cut_to: float) -> dict[str, Any]:
    """Cut out middle segment [cut_from, cut_to] into final_v{N}.mp4 without overwriting original."""
    src_mp4 = _latest_video_path(job_dir)
    total_dur = probe_duration(src_mp4)
    if total_dur <= 0:
        raise RuntimeError("ไม่สามารถอ่านความยาวของวิดีโอต้นฉบับได้")
    if cut_from < 0 or cut_to <= cut_from or cut_from >= total_dur:
        raise ValueError(f"ช่วงเวลา cut ไม่ถูกต้อง (from={cut_from}, to={cut_to}, duration={total_dur})")
    cut_to = min(cut_to, total_dur)
    if cut_from <= 0.05 and cut_to >= total_dur - 0.05:
        raise ValueError("ไม่สามารถตัดวิดีโอออกทั้งหมดได้")

    ver = _next_version_number(job_dir)
    out_mp4 = job_dir / f"final_v{ver}.mp4"
    slug = safe_slug(job_dir.name)

    write_status(job_dir, status="editing", stage="cut", progress=50, message=f"กำลังตัดช่วงกลาง ({cut_from:.2f}s–{cut_to:.2f}s)...")
    append_log(job_dir, f"Cutting {src_mp4.name} out [{cut_from:.3f}, {cut_to:.3f}] (dur={total_dur:.3f}) -> {out_mp4.name}")

    if cut_from <= 0.05:
        # Cut from start -> keep [cut_to, end]
        argv = [
            "-ss", f"{cut_to:.3f}", "-i", str(src_mp4),
            "-c:v", "libx264", "-crf", "18", "-preset", "veryfast", "-pix_fmt", "yuv420p",
            "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart",
        ]
    elif cut_to >= total_dur - 0.05:
        # Cut to end -> keep [0, cut_from]
        argv = [
            "-to", f"{cut_from:.3f}", "-i", str(src_mp4),
            "-c:v", "libx264", "-crf", "18", "-preset", "veryfast", "-pix_fmt", "yuv420p",
            "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart",
        ]
    else:
        filter_complex = (
            f"[0:v]trim=start=0:end={cut_from:.3f},setpts=PTS-STARTPTS[v0];"
            f"[0:a]atrim=start=0:end={cut_from:.3f},asetpts=PTS-STARTPTS[a0];"
            f"[0:v]trim=start={cut_to:.3f},setpts=PTS-STARTPTS[v1];"
            f"[0:a]atrim=start={cut_to:.3f},asetpts=PTS-STARTPTS[a1];"
            f"[v0][a0][v1][a1]concat=n=2:v=1:a=1[vout][aout]"
        )
        argv = [
            "-i", str(src_mp4),
            "-filter_complex", filter_complex,
            "-map", "[vout]", "-map", "[aout]",
            "-c:v", "libx264", "-crf", "18", "-preset", "veryfast", "-pix_fmt", "yuv420p",
            "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart",
        ]

    offload_rc = _offload_ffmpeg(
        job_dir,
        argv,
        [src_mp4],
        out_mp4,
        label="cut",
        stage="cut",
        timeout_sec=600,
        status_msg="กำลังตัดต่อบนเครื่องลูกข่าย...",
        progress=50,
    )
    if offload_rc != 0 or not out_mp4.exists():
        reason = "no worker node online (rc=3)" if offload_rc == 3 else f"offload rc={offload_rc}"
        append_log(job_dir, f"Cut offload fallback to local throttled ffmpeg ({reason})")
        cmd = ["nice", "-n", "15", "ffmpeg", "-y", "-v", "error", *argv, "-threads", "2", str(out_mp4)]
        rc, stdout, stderr = _run_subprocess(cmd, timeout=300)
        if rc != 0 or not out_mp4.exists():
            err = (stderr or stdout or f"ffmpeg cut exited {rc}").strip()
            raise RuntimeError(f"ตัดท่อนกลางวิดีโอไม่สำเร็จ: {err.splitlines()[-1][:200]}")

    return _finalize_edit_version(job_dir, out_mp4, ver, f"cut:{cut_from:.2f}-{cut_to:.2f}", f"{slug}_v{ver}.mp4")


def stage_remix(job_dir: Path, bgm: str, bgm_vol: float, duck_db: float) -> dict[str, Any]:
    """Re-mix latest rendered silent video with new BGM/volume/ducking settings into final_v{N}.mp4."""
    if bgm not in VALID_BGMS and not Path(bgm).exists():
        bgm = "warm_tech"
    src_mp4 = _latest_render_path(job_dir)
    timeline_path = job_dir / "work" / "timeline.json"
    if not timeline_path.exists():
        raise RuntimeError("ไม่พบไฟล์ work/timeline.json กรุณาสร้างวิดีโอก่อนผสมเสียงใหม่")

    ver = _next_version_number(job_dir)
    out_mp4 = job_dir / f"final_v{ver}.mp4"
    slug = safe_slug(job_dir.name)

    with acquire_render_lock(job_dir):
        write_status(
            job_dir,
            status="mixing",
            stage="remix",
            progress=30,
            bgm=bgm,
            message=f"กำลังผสมเสียงใหม่ (BGM {bgm})...",
        )
        append_log(
            job_dir,
            f"Remixing {src_mp4.name} + {timeline_path.name} -> {out_mp4.name} "
            f"(bgm={bgm}, bgm_vol={bgm_vol:.3f}, duck_db={duck_db:.1f})",
        )
        run_mix_stage(job_dir, src_mp4, timeline_path, out_mp4, bgm, bgm_vol=bgm_vol, duck_db=duck_db)

        req_path = job_dir / "request.json"
        req = read_json(req_path, {})
        if not isinstance(req, dict):
            req = {}
        req["bgm"] = bgm
        atomic_write_json(req_path, req)

        return _finalize_edit_version(job_dir, out_mp4, ver, "remix", f"{slug}_v{ver}.mp4")


# ---------------------------------------------------------------------------
# Multi-track Video Editor Export (EDL -> FFmpeg filter_complex)
# ---------------------------------------------------------------------------

_IMAGE_EXTS = {".png", ".jpg", ".jpeg", ".webp", ".bmp"}
_DRAWTEXT_AVAILABLE: bool | None = None
_THAI_FONT_PATH: str | None = None


def _ffmpeg_has_drawtext() -> bool:
    global _DRAWTEXT_AVAILABLE
    if _DRAWTEXT_AVAILABLE is not None:
        return _DRAWTEXT_AVAILABLE
    try:
        rc, stdout, _stderr = _run_subprocess(["ffmpeg", "-hide_banner", "-filters"], timeout=15)
        _DRAWTEXT_AVAILABLE = rc == 0 and bool(re.search(r"\bdrawtext\b", stdout))
    except Exception:
        _DRAWTEXT_AVAILABLE = False
    return _DRAWTEXT_AVAILABLE


def _find_thai_font() -> str:
    global _THAI_FONT_PATH
    if _THAI_FONT_PATH is not None:
        return _THAI_FONT_PATH
    candidates: list[str] = []
    try:
        rc, stdout, _stderr = _run_subprocess(["fc-list", ":lang=th", "file"], timeout=15)
        if rc == 0:
            for line in stdout.splitlines():
                p = line.split(":", 1)[0].strip()
                if p and p.lower().endswith((".ttf", ".otf")) and Path(p).exists():
                    candidates.append(p)
    except Exception:
        pass

    preferred = ("NotoLoopedThai-Bold", "NotoSansThai-Bold", "NotoSansThai", "Waree-Bold", "Kinnari-Bold")
    chosen = ""
    for pref in preferred:
        for c in candidates:
            if pref.lower() in Path(c).name.lower():
                chosen = c
                break
        if chosen:
            break
    if not chosen and candidates:
        chosen = candidates[0]
    _THAI_FONT_PATH = chosen
    return chosen


def _escape_drawtext_path(path_str: str) -> str:
    """Escape path for ffmpeg drawtext option value (single-quoted)."""
    return path_str.replace("\\", "/").replace(":", "\\:").replace("'", "\\'")


def _build_atempo_chain(speed: float) -> str:
    """Split arbitrary playback speed into valid ffmpeg atempo filters in [0.5, 2.0]."""
    if abs(speed - 1.0) < 0.001:
        return ""
    parts: list[str] = []
    s = max(0.1, min(16.0, float(speed)))
    while s > 2.0:
        parts.append("atempo=2.0")
        s /= 2.0
    while s < 0.5:
        parts.append("atempo=0.5")
        s /= 0.5
    if abs(s - 1.0) >= 0.001:
        parts.append(f"atempo={s:.6f}")
    return ",".join(parts)


def _has_audio_stream(media_path: Path, cache: dict[Path, bool]) -> bool:
    if media_path in cache:
        return cache[media_path]
    if media_path.suffix.lower() in _IMAGE_EXTS:
        cache[media_path] = False
        return False
    try:
        rc, stdout, _stderr = _run_subprocess(
            [
                "ffprobe",
                "-v",
                "error",
                "-select_streams",
                "a",
                "-show_entries",
                "stream=codec_type",
                "-of",
                "default=noprint_wrappers=1:nokey=1",
                str(media_path),
            ],
            timeout=20,
        )
        has_a = rc == 0 and bool(stdout.strip())
    except Exception:
        has_a = False
    cache[media_path] = has_a
    return has_a


def resolve_editor_src(job_dir: Path, src: Any) -> Path:
    """Resolve an editor clip src descriptor into a safe, existing local Path."""
    if not isinstance(src, dict):
        raise ValueError("ข้อมูลแหล่งสื่อ (src) ไม่ถูกต้อง")
    src_type = str(src.get("type") or "").strip().lower()

    if src_type == "render":
        return _latest_render_path(job_dir)

    if src_type == "final":
        return _latest_video_path(job_dir)

    if src_type == "narration":
        tl_path = job_dir / "timeline.json"
        if not tl_path.exists():
            tl_path = job_dir / "work" / "timeline.json"
        tl = read_json(tl_path, None)
        if not isinstance(tl, dict) or not tl.get("narrationPath"):
            raise FileNotFoundError("ไม่พบไฟล์เสียงพากย์ (narrationPath) ใน timeline.json")
        narr = Path(str(tl["narrationPath"]))
        if not narr.is_absolute():
            narr = (job_dir / narr).resolve()
        if not narr.exists():
            raise FileNotFoundError(f"ไม่พบไฟล์เสียงพากย์: {narr}")
        return narr

    if src_type == "bgm":
        name = str(src.get("name") or "").strip()
        if not name or name.lower() == "none":
            raise ValueError("ไม่ได้ระบุชื่อเพลงประกอบ (BGM)")
        safe_name = Path(name).name
        if safe_name != name or "/" in name or "\\" in name or ".." in name:
            raise ValueError(f"ชื่อเพลงประกอบไม่ถูกต้อง: {name}")
        cand = AUDIO_ASSETS_DIR / (safe_name if safe_name.startswith("bgm_") and safe_name.endswith(".wav") else f"bgm_{safe_name}.wav")
        if not cand.exists():
            raise FileNotFoundError(f"ไม่พบไฟล์เพลงประกอบ: {name}")
        return cand

    if src_type == "sfx":
        name = str(src.get("name") or "").strip()
        if not name:
            raise ValueError("ไม่ได้ระบุชื่อเอฟเฟกต์เสียง (SFX)")
        safe_name = Path(name).name
        if safe_name != name or "/" in name or "\\" in name or ".." in name:
            raise ValueError(f"ชื่อเอฟเฟกต์เสียงไม่ถูกต้อง: {name}")
        cand = AUDIO_ASSETS_DIR / (safe_name if safe_name.startswith("sfx_") and safe_name.endswith(".wav") else f"sfx_{safe_name}.wav")
        if not cand.exists():
            raise FileNotFoundError(f"ไม่พบไฟล์เอฟเฟกต์เสียง: {name}")
        return cand

    if src_type == "jobasset":
        file_name = str(src.get("file") or "").strip()
        if not file_name:
            raise ValueError("ไม่ได้ระบุชื่อไฟล์สื่อในโปรเจกต์ (jobasset)")
        assets_root = (job_dir / "editor_assets").resolve()
        cand = (assets_root / file_name).resolve()
        if cand == assets_root or assets_root not in cand.parents:
            raise ValueError(f"พาธไฟล์ jobasset ไม่อยู่ในโฟลเดอร์ที่อนุญาต: {file_name}")
        if not cand.exists() or not cand.is_file():
            raise FileNotFoundError(f"ไม่พบไฟล์สื่อในโปรเจกต์: {file_name}")
        return cand

    raise ValueError(f"ไม่รู้จักชนิดแหล่งสื่อ (src.type): {src_type or '(ว่าง)'}")


def _clip_timeline_duration(clip: dict[str, Any], is_image_or_text: bool = False, src_path: Path | None = None) -> float:
    speed = max(0.1, min(16.0, float(clip.get("speed") or 1.0)))
    in_pt = max(0.0, float(clip.get("in") or 0.0))
    out_raw = clip.get("out")
    out_pt = float(out_raw) if out_raw is not None else 0.0
    if out_pt > in_pt:
        return (out_pt - in_pt) / (1.0 if is_image_or_text else speed)
    dur_raw = clip.get("duration")
    if dur_raw is not None and float(dur_raw) > 0:
        return float(dur_raw)
    end_raw = clip.get("end")
    start_pt = max(0.0, float(clip.get("start") or 0.0))
    if end_raw is not None and float(end_raw) > start_pt:
        return float(end_raw) - start_pt
    if src_path is not None and not is_image_or_text and src_path.exists():
        probed = probe_duration(src_path)
        if probed > in_pt:
            return (probed - in_pt) / speed
    return 3.0 if is_image_or_text else 0.0


def build_export_ffmpeg(job_dir: Path, project: dict[str, Any]) -> tuple[list[str], list[Path], float]:
    """Build ffmpeg arguments (excluding binary/global flags and output path), input list, and total duration."""
    if not isinstance(project, dict):
        raise ValueError("ข้อมูลโปรเจกต์ตัดต่อไม่ถูกต้อง")

    width = max(64, int(project.get("width") or 1080))
    height = max(64, int(project.get("height") or 1920))
    # Ensure even dimensions for yuv420p
    width = width - (width % 2)
    height = height - (height % 2)
    fps = max(1, min(120, int(round(float(project.get("fps") or 30)))))

    tracks = project.get("tracks")
    if not isinstance(tracks, list) or not tracks:
        raise ValueError("โปรเจกต์ไม่มีแทร็กสำหรับ Export")

    master = project.get("master") if isinstance(project.get("master"), dict) else {}
    master_vol = max(0.0, float(master.get("volume") if master.get("volume") is not None else 1.0))
    master_lufs = float(master.get("lufs") if master.get("lufs") is not None else -14.0)
    master_lufs = max(-36.0, min(-5.0, master_lufs))

    # Separate active tracks
    video_tracks: list[dict[str, Any]] = []
    text_tracks: list[dict[str, Any]] = []
    voice_tracks: list[dict[str, Any]] = []
    music_tracks: list[dict[str, Any]] = []
    sfx_tracks: list[dict[str, Any]] = []

    for tr in tracks:
        if not isinstance(tr, dict):
            continue
        kind = str(tr.get("kind") or "").strip().lower()
        clips = tr.get("clips")
        if not isinstance(clips, list) or not clips:
            continue
        if kind == "video":
            if not tr.get("hidden"):
                video_tracks.append(tr)
        elif kind == "text":
            if not tr.get("hidden"):
                text_tracks.append(tr)
        elif kind == "voice":
            if not tr.get("muted"):
                voice_tracks.append(tr)
        elif kind == "music":
            if not tr.get("muted"):
                music_tracks.append(tr)
        elif kind == "sfx":
            if not tr.get("muted"):
                sfx_tracks.append(tr)

    # First pass: compute total_sec across all active clips
    max_end = 0.0
    resolved_cache: dict[str, Path] = {}
    audio_stream_cache: dict[Path, bool] = {}

    def _resolve_cached(src_obj: Any) -> Path:
        key = json.dumps(src_obj, sort_keys=True, ensure_ascii=False)
        if key not in resolved_cache:
            resolved_cache[key] = resolve_editor_src(job_dir, src_obj)
        return resolved_cache[key]

    for tr in video_tracks + voice_tracks + music_tracks + sfx_tracks:
        for cl in tr.get("clips") or []:
            if not isinstance(cl, dict) or not cl.get("src"):
                continue
            sp = _resolve_cached(cl["src"])
            is_img = sp.suffix.lower() in _IMAGE_EXTS
            st = max(0.0, float(cl.get("start") or 0.0))
            dur = _clip_timeline_duration(cl, is_image_or_text=is_img, src_path=sp)
            if dur > 0:
                max_end = max(max_end, st + dur)

    for tr in text_tracks:
        for cl in tr.get("clips") or []:
            if not isinstance(cl, dict):
                continue
            st = max(0.0, float(cl.get("start") or 0.0))
            dur = _clip_timeline_duration(cl, is_image_or_text=True)
            if dur > 0:
                max_end = max(max_end, st + dur)

    total_sec = round(max_end, 3)
    if total_sec < 0.05:
        raise ValueError("โปรเจกต์ไม่มีคลิปที่มีความยาวมากกว่า 0 วินาทีสำหรับ Export")

    # Input management: keep exact 1-to-1 mapping between -i occurrences and `inputs` list
    input_args: list[str] = []
    inputs: list[Path] = []
    dedup_input_idx: dict[Path, int] = {}

    def add_media_input(path: Path) -> int:
        if path in dedup_input_idx:
            return dedup_input_idx[path]
        idx = len(inputs)
        inputs.append(path)
        input_args.extend(["-i", str(path)])
        dedup_input_idx[path] = idx
        return idx

    def add_image_input(path: Path, dur_sec: float) -> int:
        idx = len(inputs)
        inputs.append(path)
        input_args.extend(["-loop", "1", "-t", f"{max(0.05, dur_sec):.3f}", "-i", str(path)])
        return idx

    filter_parts: list[str] = []

    # ------------------------------------------------------------------
    # 1. Video tracks: main track (v1) + overlay tracks (v2+)
    # ------------------------------------------------------------------
    main_vtrack: dict[str, Any] | None = None
    overlay_vtracks: list[dict[str, Any]] = []
    for tr in video_tracks:
        if main_vtrack is None and (str(tr.get("id") or "") == "v1" or not overlay_vtracks):
            main_vtrack = tr
        else:
            overlay_vtracks.append(tr)

    # Extra audio clips from video tracks with volume > 0
    extra_audio_entries: list[tuple[dict[str, Any], Path, int]] = []

    v_cur_label = "vbase"
    if main_vtrack is not None:
        v1_clips = sorted(
            [c for c in (main_vtrack.get("clips") or []) if isinstance(c, dict) and c.get("src")],
            key=lambda c: float(c.get("start") or 0.0),
        )
        v1_segs: list[str] = []
        cursor = 0.0
        seg_idx = 0
        v1_track_muted = bool(main_vtrack.get("muted"))

        for cl in v1_clips:
            sp = _resolve_cached(cl["src"])
            is_img = sp.suffix.lower() in _IMAGE_EXTS
            raw_start = max(0.0, float(cl.get("start") or 0.0))
            in_pt = max(0.0, float(cl.get("in") or 0.0))
            speed = max(0.1, min(16.0, float(cl.get("speed") or 1.0)))
            dur = _clip_timeline_duration(cl, is_image_or_text=is_img, src_path=sp)
            if dur < 0.02:
                continue

            # If clip starts after cursor, fill gap with black
            if raw_start > cursor + 0.005:
                gap = raw_start - cursor
                lbl = f"vseg{seg_idx}"
                seg_idx += 1
                filter_parts.append(
                    f"color=c=black:s={width}x{height}:r={fps}:d={gap:.3f},format=yuv420p,setsar=1[{lbl}]"
                )
                v1_segs.append(f"[{lbl}]")
                cursor = raw_start
            elif raw_start < cursor - 0.005:
                # Trim overlapping head so timeline stays aligned
                overlap = cursor - raw_start
                if overlap >= dur - 0.02:
                    continue
                if not is_img:
                    in_pt += overlap * speed
                dur -= overlap

            lbl = f"vseg{seg_idx}"
            seg_idx += 1
            fade_in = max(0.0, float(cl.get("fadeIn") or 0.0))
            fade_out = max(0.0, float(cl.get("fadeOut") or 0.0))
            fade_str = ""
            if fade_in > 0:
                fade_str += f",fade=t=in:st=0:d={min(fade_in, dur):.3f}"
            if fade_out > 0:
                fade_str += f",fade=t=out:st={max(0.0, dur - fade_out):.3f}:d={min(fade_out, dur):.3f}"

            if is_img:
                idx = add_image_input(sp, dur)
                filter_parts.append(
                    f"[{idx}:v]trim=duration={dur:.3f},setpts=PTS-STARTPTS,"
                    f"scale={width}:{height}:force_original_aspect_ratio=decrease,"
                    f"pad={width}:{height}:(ow-iw)/2:(oh-ih)/2:black,"
                    f"fps={fps},format=yuv420p,setsar=1{fade_str}[{lbl}]"
                )
            else:
                out_pt = in_pt + dur * speed
                idx = add_media_input(sp)
                filter_parts.append(
                    f"[{idx}:v]trim=start={in_pt:.3f}:end={out_pt:.3f},"
                    f"setpts=(PTS-STARTPTS)/{speed:.6f},"
                    f"scale={width}:{height}:force_original_aspect_ratio=decrease,"
                    f"pad={width}:{height}:(ow-iw)/2:(oh-ih)/2:black,"
                    f"fps={fps},format=yuv420p,setsar=1{fade_str}[{lbl}]"
                )
                cl_vol = float(cl.get("volume") or 0.0)
                if not v1_track_muted and cl_vol > 0 and _has_audio_stream(sp, audio_stream_cache):
                    adj = dict(cl)
                    adj["start"] = cursor
                    adj["in"] = in_pt
                    adj["out"] = out_pt
                    extra_audio_entries.append((adj, sp, idx))

            v1_segs.append(f"[{lbl}]")
            cursor += dur

        if total_sec > cursor + 0.005:
            gap = total_sec - cursor
            lbl = f"vseg{seg_idx}"
            seg_idx += 1
            filter_parts.append(
                f"color=c=black:s={width}x{height}:r={fps}:d={gap:.3f},format=yuv420p,setsar=1[{lbl}]"
            )
            v1_segs.append(f"[{lbl}]")

        if not v1_segs:
            filter_parts.append(
                f"color=c=black:s={width}x{height}:r={fps}:d={total_sec:.3f},format=yuv420p,setsar=1[vbase]"
            )
        elif len(v1_segs) == 1:
            filter_parts.append(f"{v1_segs[0]}null[vbase]")
        else:
            filter_parts.append(f"{''.join(v1_segs)}concat=n={len(v1_segs)}:v=1:a=0[vbase]")
    else:
        filter_parts.append(
            f"color=c=black:s={width}x{height}:r={fps}:d={total_sec:.3f},format=yuv420p,setsar=1[vbase]"
        )

    # Overlay tracks (v2+)
    ov_idx = 0
    for tr in overlay_vtracks:
        tr_muted = bool(tr.get("muted"))
        for cl in sorted(
            [c for c in (tr.get("clips") or []) if isinstance(c, dict) and c.get("src")],
            key=lambda c: float(c.get("start") or 0.0),
        ):
            sp = _resolve_cached(cl["src"])
            is_img = sp.suffix.lower() in _IMAGE_EXTS
            start_pt = max(0.0, float(cl.get("start") or 0.0))
            in_pt = max(0.0, float(cl.get("in") or 0.0))
            speed = max(0.1, min(16.0, float(cl.get("speed") or 1.0)))
            dur = _clip_timeline_duration(cl, is_image_or_text=is_img, src_path=sp)
            if dur < 0.02:
                continue
            end_pt = start_pt + dur

            tf = cl.get("transform") if isinstance(cl.get("transform"), dict) else {}
            tx = float(tf.get("x") if tf.get("x") is not None else 0.5)
            ty = float(tf.get("y") if tf.get("y") is not None else 0.5)
            sc = max(0.05, min(5.0, float(tf.get("scale") if tf.get("scale") is not None else 1.0)))
            ow = max(2, int(round(width * sc / 2) * 2))
            oh = max(2, int(round(height * sc / 2) * 2))

            ov_lbl = f"ov{ov_idx}"
            next_v_lbl = f"vov{ov_idx}"
            ov_idx += 1

            if is_img:
                idx = add_image_input(sp, dur)
                filter_parts.append(
                    f"[{idx}:v]trim=duration={dur:.3f},setpts=PTS-STARTPTS+{start_pt:.3f}/TB,"
                    f"scale={ow}:{oh}:force_original_aspect_ratio=decrease,format=rgba[{ov_lbl}]"
                )
            else:
                out_pt = in_pt + dur * speed
                idx = add_media_input(sp)
                filter_parts.append(
                    f"[{idx}:v]trim=start={in_pt:.3f}:end={out_pt:.3f},"
                    f"setpts=(PTS-STARTPTS)/{speed:.6f}+{start_pt:.3f}/TB,"
                    f"scale={ow}:{oh}:force_original_aspect_ratio=decrease,fps={fps},format=rgba[{ov_lbl}]"
                )
                cl_vol = float(cl.get("volume") or 0.0)
                if not tr_muted and cl_vol > 0 and _has_audio_stream(sp, audio_stream_cache):
                    extra_audio_entries.append((cl, sp, idx))

            x_expr = f"({tx:.4f}*W-w/2)"
            y_expr = f"({ty:.4f}*H-h/2)"
            filter_parts.append(
                f"[{v_cur_label}][{ov_lbl}]overlay=x={x_expr}:y={y_expr}:"
                f"enable='between(t,{start_pt:.3f},{end_pt:.3f})':eof_action=pass[{next_v_lbl}]"
            )
            v_cur_label = next_v_lbl

    # ------------------------------------------------------------------
    # 2. Text tracks (drawtext + textfile under job_dir/editor_tmp)
    # ------------------------------------------------------------------
    has_text_clips = any(tr.get("clips") for tr in text_tracks)
    if has_text_clips:
        if not _ffmpeg_has_drawtext():
            append_log(job_dir, "Warning: ffmpeg lacks drawtext filter; skipping text clips.")
        else:
            tmp_dir = job_dir / "editor_tmp"
            tmp_dir.mkdir(parents=True, exist_ok=True)
            thai_font = _find_thai_font()
            txt_idx = 0
            for tr in text_tracks:
                for cl in tr.get("clips") or []:
                    if not isinstance(cl, dict):
                        continue
                    text_val = str(cl.get("text") if cl.get("text") is not None else cl.get("label") or "").strip()
                    if not text_val:
                        continue
                    start_pt = max(0.0, float(cl.get("start") or 0.0))
                    dur = _clip_timeline_duration(cl, is_image_or_text=True)
                    if dur < 0.02:
                        continue
                    end_pt = start_pt + dur

                    txt_file = tmp_dir / f"text_{txt_idx}.txt"
                    txt_file.write_text(text_val, encoding="utf-8")

                    style = cl.get("style") if isinstance(cl.get("style"), dict) else {}
                    font_size = int(cl.get("fontSize") or style.get("fontSize") or max(20, round(width * 0.055)))
                    font_size = max(12, min(300, font_size))
                    raw_color = str(cl.get("color") or style.get("color") or "#ffffff").strip()
                    color = raw_color if re.fullmatch(r"#[0-9a-fA-F]{6,8}|[a-zA-Z]+(@[0-9.]+)?", raw_color) else "white"
                    raw_bg = str(cl.get("bg") or cl.get("background") or style.get("bg") or "").strip()
                    box_opts = ""
                    if raw_bg and raw_bg.lower() not in ("none", "transparent"):
                        bg_col = raw_bg if re.fullmatch(r"#[0-9a-fA-F]{6,8}|[a-zA-Z]+(@[0-9.]+)?", raw_bg) else "black@0.55"
                        box_opts = f":box=1:boxcolor={bg_col}:boxborderw=10"

                    x_val = cl.get("x") if cl.get("x") is not None else style.get("x")
                    y_val = cl.get("y") if cl.get("y") is not None else style.get("y")
                    tx = float(x_val) if x_val is not None else 0.5
                    ty = float(y_val) if y_val is not None else 0.8
                    x_expr = f"(w*{tx:.4f}-text_w/2)"
                    y_expr = f"(h*{ty:.4f}-text_h/2)"

                    font_opt = f"fontfile='{_escape_drawtext_path(thai_font)}':" if thai_font else ""
                    next_v_lbl = f"vtxt{txt_idx}"
                    txt_idx += 1
                    filter_parts.append(
                        f"[{v_cur_label}]drawtext={font_opt}"
                        f"textfile='{_escape_drawtext_path(str(txt_file))}':"
                        f"fontsize={font_size}:fontcolor={color}:borderw=2:bordercolor=black@0.75{box_opts}:"
                        f"x={x_expr}:y={y_expr}:enable='between(t,{start_pt:.3f},{end_pt:.3f})'[{next_v_lbl}]"
                    )
                    v_cur_label = next_v_lbl

    # Ensure final video stream is yuv420p and capped at total_sec
    filter_parts.append(f"[{v_cur_label}]trim=duration={total_sec:.3f},setpts=PTS-STARTPTS,format=yuv420p[vout]")

    # ------------------------------------------------------------------
    # 3. Audio tracks: voice bus, sfx bus, music bus (+ sidechain ducking)
    # ------------------------------------------------------------------
    voice_labels: list[str] = []
    sfx_labels: list[str] = []
    music_labels: list[str] = []
    max_duck_db = 0.0
    a_clip_idx = 0

    def _add_audio_clip(cl: dict[str, Any], sp: Path, idx: int, *, is_music: bool = False) -> str | None:
        nonlocal a_clip_idx, max_duck_db
        vol = float(cl.get("volume") if cl.get("volume") is not None else (0.14 if is_music else 1.0))
        if vol <= 0.0:
            return None
        start_pt = max(0.0, float(cl.get("start") or 0.0))
        in_pt = max(0.0, float(cl.get("in") or 0.0))
        speed = max(0.1, min(16.0, float(cl.get("speed") or 1.0)))
        fade_in = max(0.0, float(cl.get("fadeIn") or 0.0))
        fade_out = max(0.0, float(cl.get("fadeOut") or 0.0))
        loop_flag = bool(cl.get("loop")) if is_music else False

        if is_music:
            duck_val = float(cl.get("duckDb") or 0.0)
            if duck_val > max_duck_db:
                max_duck_db = duck_val

        out_raw = cl.get("out")
        out_pt = float(out_raw) if out_raw is not None else 0.0
        if loop_flag:
            if out_pt > in_pt:
                clip_dur = (out_pt - in_pt) / speed
            elif cl.get("duration") and float(cl["duration"]) > 0:
                clip_dur = float(cl["duration"])
            else:
                clip_dur = max(0.05, total_sec - start_pt)
            chain = (
                f"[{idx}:a]aformat=sample_rates=44100:channel_layouts=stereo,"
                f"aloop=loop=-1:size=2000000000,"
                f"atrim=start={in_pt:.3f}:duration={clip_dur * speed:.3f},asetpts=PTS-STARTPTS"
            )
        else:
            if out_pt <= in_pt:
                probed = probe_duration(sp)
                if probed <= in_pt:
                    return None
                out_pt = probed
            clip_dur = (out_pt - in_pt) / speed
            if clip_dur < 0.02:
                return None
            chain = (
                f"[{idx}:a]aformat=sample_rates=44100:channel_layouts=stereo,"
                f"atrim=start={in_pt:.3f}:end={out_pt:.3f},asetpts=PTS-STARTPTS"
            )

        atempo = _build_atempo_chain(speed)
        if atempo:
            chain += f",{atempo}"
        chain += f",volume={vol:.4f}"
        if fade_in > 0:
            chain += f",afade=t=in:st=0:d={min(fade_in, clip_dur):.3f}"
        if fade_out > 0:
            chain += f",afade=t=out:st={max(0.0, clip_dur - fade_out):.3f}:d={min(fade_out, clip_dur):.3f}"
        delay_ms = int(round(start_pt * 1000.0))
        if delay_ms > 0:
            chain += f",adelay={delay_ms}|{delay_ms}"
        lbl = f"ac{a_clip_idx}"
        a_clip_idx += 1
        chain += f",apad=whole_dur={total_sec:.3f},atrim=0:{total_sec:.3f}[{lbl}]"
        filter_parts.append(chain)
        return f"[{lbl}]"

    for tr in voice_tracks:
        for cl in tr.get("clips") or []:
            if not isinstance(cl, dict) or not cl.get("src") or cl.get("muted"):
                continue
            sp = _resolve_cached(cl["src"])
            idx = add_media_input(sp)
            lbl = _add_audio_clip(cl, sp, idx, is_music=False)
            if lbl:
                voice_labels.append(lbl)

    for cl, sp, idx in extra_audio_entries:
        lbl = _add_audio_clip(cl, sp, idx, is_music=False)
        if lbl:
            voice_labels.append(lbl)

    for tr in sfx_tracks:
        for cl in tr.get("clips") or []:
            if not isinstance(cl, dict) or not cl.get("src") or cl.get("muted"):
                continue
            sp = _resolve_cached(cl["src"])
            idx = add_media_input(sp)
            lbl = _add_audio_clip(cl, sp, idx, is_music=False)
            if lbl:
                sfx_labels.append(lbl)

    for tr in music_tracks:
        for cl in tr.get("clips") or []:
            if not isinstance(cl, dict) or not cl.get("src") or cl.get("muted"):
                continue
            sp = _resolve_cached(cl["src"])
            idx = add_media_input(sp)
            lbl = _add_audio_clip(cl, sp, idx, is_music=True)
            if lbl:
                music_labels.append(lbl)

    voice_bus = ""
    if len(voice_labels) == 1:
        filter_parts.append(f"{voice_labels[0]}anull[vbus_raw]")
        voice_bus = "vbus_raw"
    elif len(voice_labels) > 1:
        filter_parts.append(
            f"{''.join(voice_labels)}amix=inputs={len(voice_labels)}:duration=longest:dropout_transition=0:normalize=0[vbus_raw]"
        )
        voice_bus = "vbus_raw"

    sfx_bus = ""
    if len(sfx_labels) == 1:
        filter_parts.append(f"{sfx_labels[0]}anull[sbus_mix]")
        sfx_bus = "sbus_mix"
    elif len(sfx_labels) > 1:
        filter_parts.append(
            f"{''.join(sfx_labels)}amix=inputs={len(sfx_labels)}:duration=longest:dropout_transition=0:normalize=0[sbus_mix]"
        )
        sfx_bus = "sbus_mix"

    music_bus = ""
    if len(music_labels) == 1:
        filter_parts.append(f"{music_labels[0]}anull[mbus_raw]")
        music_bus = "mbus_raw"
    elif len(music_labels) > 1:
        filter_parts.append(
            f"{''.join(music_labels)}amix=inputs={len(music_labels)}:duration=longest:dropout_transition=0:normalize=0[mbus_raw]"
        )
        music_bus = "mbus_raw"

    mix_buses: list[str] = []
    if voice_bus and music_bus and max_duck_db > 0.0:
        ratio = max(2.0, min(20.0, max_duck_db / 2.0))
        filter_parts.append(f"[{voice_bus}]asplit=2[vbus_mix][vbus_key]")
        filter_parts.append(
            f"[{music_bus}][vbus_key]sidechaincompress=threshold=0.03:ratio={ratio:.2f}:attack=30:release=350:makeup=1[mbus_mix]"
        )
        mix_buses.extend(["[vbus_mix]", "[mbus_mix]"])
    else:
        if voice_bus:
            mix_buses.append(f"[{voice_bus}]")
        if music_bus:
            mix_buses.append(f"[{music_bus}]")
    if sfx_bus:
        mix_buses.append(f"[{sfx_bus}]")

    if not mix_buses:
        filter_parts.append(f"anullsrc=r=44100:cl=stereo,atrim=0:{total_sec:.3f}[aout]")
    else:
        if len(mix_buses) == 1:
            filter_parts.append(f"{mix_buses[0]}anull[amix_raw]")
        else:
            filter_parts.append(
                f"{''.join(mix_buses)}amix=inputs={len(mix_buses)}:duration=longest:dropout_transition=0:normalize=0[amix_raw]"
            )
        filter_parts.append(
            f"[amix_raw]volume={master_vol:.4f},loudnorm=I={master_lufs:.1f}:TP=-1.5:LRA=11,"
            f"atrim=0:{total_sec:.3f}[aout]"
        )

    filter_complex = ";".join(filter_parts)

    argv: list[str] = [
        *input_args,
        "-filter_complex",
        filter_complex,
        "-map",
        "[vout]",
        "-map",
        "[aout]",
        "-t",
        f"{total_sec:.3f}",
        "-c:v",
        "libx264",
        "-crf",
        "18",
        "-preset",
        "veryfast",
        "-pix_fmt",
        "yuv420p",
        "-c:a",
        "aac",
        "-b:a",
        "192k",
        "-movflags",
        "+faststart",
    ]
    return argv, inputs, total_sec


PROXY_VIDEO_EXTS = {".mp4", ".mov", ".webm", ".mkv", ".m4v"}


def _quote_win_arg(arg: str) -> str:
    """Quote a single argument for Windows cmd.exe /S /C invocation."""
    if not arg or any(ch in arg for ch in (' ', '\t', '"', ';', '[', ']', '(', ')', ',', "'", '*', '&', '|', '<', '>', '^', '=')):
        escaped = arg.replace('"', '\\"')
        return f'"{escaped}"'
    return arg


def _offload_ffmpeg(
    job_dir: Path,
    argv: list[str],
    inputs: list[Path],
    out_path: Path,
    *,
    label: str,
    stage: str,
    timeout_sec: int = 1800,
    status_msg: str | None = None,
    progress: int = 20,
    log_fn: Any = None,
) -> int:
    """Offload an ffmpeg command via agent-ctl run --requires ffmpeg.

    Returns:
      0 = succeeded and copied output to out_path
      3 = no worker node online (or agent-ctl unavailable)
      other non-zero = disabled / failed
    """
    _log = log_fn if callable(log_fn) else (lambda msg: append_log(job_dir, msg))

    if os.environ.get("STUDIO_OFFLOAD", "").strip().lower() == "off":
        _log(f"Offload ({label}) disabled via STUDIO_OFFLOAD=off.")
        return 2

    if not Path(AGENT_CTL_BIN).exists():
        _log(f"Offload ({label}) unavailable: {AGENT_CTL_BIN} not found.")
        return 3

    safe_label = re.sub(r"[^a-zA-Z0-9._-]+", "_", label).strip("_") or "job"
    stage_dir = job_dir / "editor_tmp" / f"offload_{safe_label}_stage"
    offload_out_dir = job_dir / "editor_tmp" / f"offload_{safe_label}_out"
    shutil.rmtree(stage_dir, ignore_errors=True)
    shutil.rmtree(offload_out_dir, ignore_errors=True)
    stage_dir.mkdir(parents=True, exist_ok=True)
    offload_out_dir.mkdir(parents=True, exist_ok=True)

    try:
        staged_files: list[Path] = []
        staged_names: list[str] = []
        seen_inodes: set[tuple[int, int]] = set()
        for i, orig in enumerate(inputs):
            ext = orig.suffix or ".bin"
            name = f"in{i}{ext}"
            dest = stage_dir / name
            real_orig = orig.resolve()
            st = real_orig.stat()
            inode_key = (st.st_dev, st.st_ino)
            linked = False
            if inode_key not in seen_inodes:
                try:
                    os.link(real_orig, dest)
                    seen_inodes.add(inode_key)
                    linked = True
                except OSError:
                    pass
            if not linked:
                shutil.copy2(real_orig, dest)
            staged_files.append(dest)
            staged_names.append(name)

        # Rewrite argv for remote execution (inputs -> staged basenames, filter_complex -> script file)
        remote_argv: list[str] = []
        in_idx = 0
        fc_raw = ""
        i = 0
        while i < len(argv):
            tok = argv[i]
            if tok == "-i" and i + 1 < len(argv):
                remote_argv.extend(["-i", staged_names[in_idx]])
                in_idx += 1
                i += 2
                continue
            if tok == "-filter_complex" and i + 1 < len(argv):
                fc_raw = argv[i + 1]
                remote_argv.extend(["-filter_complex_script", "fc_remote.txt"])
                i += 2
                continue
            remote_argv.append(tok)
            i += 1

        # Stage any drawtext textfiles and rewrite their paths to relative basenames
        if fc_raw:
            txt_counter = 0

            def _repl_textfile(m: re.Match[str]) -> str:
                nonlocal txt_counter
                raw_p = m.group(1).replace("\\:", ":").replace("\\'", "'")
                p = Path(raw_p)
                if p.exists():
                    tname = f"txt{txt_counter}.txt"
                    txt_counter += 1
                    dest = stage_dir / tname
                    shutil.copy2(p, dest)
                    staged_files.append(dest)
                    return f"textfile='{tname}'"
                return m.group(0)

            fc_remote = re.sub(r"textfile='([^']+)'", _repl_textfile, fc_raw)
            # Drop homelab-specific fontfile path on remote workers (may be Windows/different font path)
            fc_remote = re.sub(r"fontfile='[^']+':", "", fc_remote)
            fc_file = stage_dir / "fc_remote.txt"
            fc_file.write_text(fc_remote, encoding="utf-8")
            staged_files.append(fc_file)

        out_ext = out_path.suffix or ".mp4"
        remote_out_name = f"out{out_ext}"

        posix_args = " ".join(shlex.quote(a) for a in remote_argv)
        win_args = " ".join(_quote_win_arg(a) for a in remote_argv)

        cmd_posix = f'cd "$LAB_IN_DIR" && ffmpeg -y -hide_banner -v error {posix_args} "$LAB_OUT_DIR/{remote_out_name}"'
        cmd_win = f'cd /d "%LAB_IN_DIR%" && ffmpeg -y -hide_banner -v error {win_args} "%LAB_OUT_DIR%\\{remote_out_name}"'

        ctl_cmd: list[str] = [
            AGENT_CTL_BIN,
            "run",
            "--name",
            f"editor-{safe_label}-{safe_slug(job_dir.name)}",
            "--requires",
            "ffmpeg",
        ]
        for sf in staged_files:
            ctl_cmd.extend(["--input", str(sf)])
        ctl_cmd.extend([
            "--cmd-posix",
            cmd_posix,
            "--cmd-win",
            cmd_win,
            "--timeout",
            str(int(timeout_sec)),
            "--out-dir",
            str(offload_out_dir),
        ])

        _log(f"Attempting remote offload {label} via agent-ctl ({len(staged_files)} staged inputs)...")
        if status_msg:
            write_status(
                job_dir,
                status="editing",
                stage=stage,
                progress=progress,
                message=status_msg,
            )
        try:
            rc, stdout, stderr = _run_subprocess(ctl_cmd, timeout=int(timeout_sec) + 60)
        except AbortedError:
            raise
        except TimeoutError as exc:
            _log(f"Offload {label} timed out: {exc}")
            return 124
        except Exception as exc:
            _log(f"Offload {label} exception: {exc}")
            return 1

        offload_node = _extract_tag_value(stdout, "[render-node]")
        remote_out = offload_out_dir / remote_out_name
        if rc == 0 and remote_out.exists() and remote_out.stat().st_size > 0:
            out_path.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(remote_out, out_path)
            node_info = f" on {offload_node}" if offload_node else ""
            if offload_node:
                _log(f"[offload-node] {label}: {offload_node}")
            _log(f"Remote offload {label} succeeded{node_info} -> {out_path.name} ({out_path.stat().st_size} bytes)")
            if status_msg:
                done_msg = (
                    f"Export วิดีโอบน {offload_node or 'เครื่องลูกข่าย'} เสร็จสิ้น"
                    if stage == "export"
                    else f"ประมวลผล {stage} บน {offload_node or 'เครื่องลูกข่าย'} เสร็จสิ้น"
                )
                write_status(
                    job_dir,
                    status="editing",
                    stage=stage,
                    progress=95,
                    message=done_msg,
                    **({"editNode": offload_node} if offload_node else {}),
                )
            elif offload_node and stage != "proxy":
                write_status(job_dir, editNode=offload_node)
            return 0

        if rc == 3:
            _log(f"No worker node online for {label} (agent-ctl exit 3).")
        else:
            err_tail = (stderr or stdout or f"exit {rc}").strip().splitlines()[-1:] or [f"exit {rc}"]
            _log(f"Offload {label} unavailable/failed (rc={rc}: {err_tail[0][:200]}).")
        return rc if rc != 0 else 1
    finally:
        shutil.rmtree(stage_dir, ignore_errors=True)
        shutil.rmtree(offload_out_dir, ignore_errors=True)


def _try_offload_export_ffmpeg(
    job_dir: Path,
    argv: list[str],
    inputs: list[Path],
    out_mp4: Path,
) -> bool:
    """Attempt to offload ffmpeg export via agent-ctl run --requires ffmpeg. Returns True on success."""
    return (
        _offload_ffmpeg(
            job_dir,
            argv,
            inputs,
            out_mp4,
            label="export",
            stage="export",
            timeout_sec=1800,
            status_msg="กำลังส่งงาน Export วิดีโอไปยังเครื่องลูกข่าย...",
            progress=20,
        )
        == 0
    )


def _append_proxy_log(job_dir: Path, message: str) -> None:
    proxy_dir = job_dir / "editor_assets" / "proxy"
    proxy_dir.mkdir(parents=True, exist_ok=True)
    ts = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
    log_path = proxy_dir / "proxy.log"
    with log_path.open("a", encoding="utf-8") as f:
        for line in str(message).splitlines() or [""]:
            f.write(f"[{ts}] {line}\n")
        f.flush()


def run_proxy(job_dir: Path, filename: str) -> int:
    """Generate a lightweight 540p preview proxy on a worker node only (never runs ffmpeg on homelab)."""
    if not filename or "/" in filename or "\\" in filename or ".." in filename or Path(filename).name != filename:
        msg = f"Invalid proxy filename (must be a single filename without '/' or '..'): {filename!r}"
        _append_proxy_log(job_dir, msg)
        print(msg, file=sys.stderr)
        return 1

    assets_dir = job_dir / "editor_assets"
    src_path = assets_dir / filename
    if not src_path.is_file():
        _append_proxy_log(job_dir, f"skip proxy (source not found): {filename}")
        return 0

    if src_path.suffix.lower() not in PROXY_VIDEO_EXTS:
        _append_proxy_log(job_dir, f"skip proxy (non-video extension {src_path.suffix}): {filename}")
        return 0

    stem = src_path.stem
    proxy_dir = assets_dir / "proxy"
    proxy_dir.mkdir(parents=True, exist_ok=True)
    out_proxy = proxy_dir / f"{stem}_proxy.mp4"
    failed_marker = proxy_dir / f"{stem}_proxy.failed"

    if out_proxy.exists():
        try:
            if out_proxy.stat().st_size > 0 and out_proxy.stat().st_mtime >= src_path.stat().st_mtime:
                _append_proxy_log(job_dir, f"skip proxy (up-to-date): {out_proxy.name}")
                return 0
        except OSError:
            pass

    tmp_proxy = proxy_dir / f".{stem}_proxy.tmp.{os.getpid()}.mp4"
    argv = [
        "-i",
        str(src_path),
        "-vf",
        "scale='min(960,iw)':'min(960,ih)':force_original_aspect_ratio=decrease,scale=trunc(iw/2)*2:trunc(ih/2)*2",
        "-c:v",
        "libx264",
        "-preset",
        "veryfast",
        "-crf",
        "28",
        "-g",
        "30",
        "-pix_fmt",
        "yuv420p",
        "-c:a",
        "aac",
        "-b:a",
        "96k",
        "-movflags",
        "+faststart",
    ]
    _append_proxy_log(job_dir, f"Starting remote proxy for {filename} -> {out_proxy.name}")
    try:
        rc = _offload_ffmpeg(
            job_dir,
            argv,
            [src_path],
            tmp_proxy,
            label=f"proxy_{stem}",
            stage="proxy",
            timeout_sec=900,
            status_msg=None,
            log_fn=lambda msg: _append_proxy_log(job_dir, msg),
        )
        if rc == 0 and tmp_proxy.exists() and tmp_proxy.stat().st_size > 0:
            os.replace(tmp_proxy, out_proxy)
            try:
                failed_marker.unlink()
            except OSError:
                pass
            _append_proxy_log(job_dir, f"Proxy ready: {out_proxy.name} ({out_proxy.stat().st_size} bytes)")
            return 0
        if rc != 0:
            try:
                failed_marker.write_text(
                    json.dumps({"rc": rc, "ts": int(time.time())}),
                    encoding="utf-8",
                )
            except OSError:
                pass
        _append_proxy_log(job_dir, f"skip proxy (no worker / failed, rc={rc}): {filename}")
        return 0
    finally:
        if tmp_proxy.exists():
            try:
                tmp_proxy.unlink()
            except OSError:
                pass


def run_export_ffmpeg(
    job_dir: Path,
    argv: list[str],
    inputs: list[Path],
    out_mp4: Path,
    total_sec: float,
) -> None:
    """Run export ffmpeg: try Homelab Agent Hub offload first, else throttled local ffmpeg with progress."""
    force_local = os.environ.get("STUDIO_EXPORT_LOCAL") == "1"
    if not force_local and Path(AGENT_CTL_BIN).exists():
        try:
            if _try_offload_export_ffmpeg(job_dir, argv, inputs, out_mp4):
                return
        except Exception as exc:
            append_log(job_dir, f"Offload export exception ({exc}); falling back to local ffmpeg.")

    local_cmd = [
        "nice",
        "-n",
        "15",
        "ffmpeg",
        "-y",
        "-hide_banner",
        "-v",
        "error",
        "-threads",
        "2",
        "-filter_complex_threads",
        "2",
        "-progress",
        "pipe:1",
        "-nostats",
        *argv,
        str(out_mp4),
    ]
    append_log(job_dir, f"Running local throttled ffmpeg export (total={total_sec:.2f}s) -> {out_mp4.name}")
    write_status(
        job_dir,
        status="editing",
        stage="export",
        progress=10,
        message="กำลัง Export วิดีโอจากโปรแกรมตัดต่อ...",
    )

    proc = subprocess.Popen(
        local_cmd,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        text=True,
        start_new_session=True,
    )
    _active_procs.add(proc)

    stderr_chunks: list[str] = []

    def _drain_stderr() -> None:
        assert proc.stderr is not None
        for line in proc.stderr:
            stderr_chunks.append(line)

    stderr_thread = threading.Thread(target=_drain_stderr, daemon=True)
    stderr_thread.start()

    timeout_sec = 1800.0
    deadline = time.monotonic() + timeout_sec
    last_report_ts = 0.0
    last_pct = 10

    try:
        assert proc.stdout is not None
        for line in proc.stdout:
            if time.monotonic() > deadline:
                raise TimeoutError(f"Export ffmpeg timed out after {int(timeout_sec)}s")
            sline = line.strip()
            if sline.startswith("out_time_ms=") or sline.startswith("out_time_us="):
                val_str = sline.split("=", 1)[1].strip()
                try:
                    us = int(val_str)
                    cur_sec = max(0.0, us / 1_000_000.0)
                    pct = clamp(10 + int((cur_sec / max(0.1, total_sec)) * 85), 10, 95)
                    now_ts = time.monotonic()
                    if pct > last_pct and (pct - last_pct >= 3 or now_ts - last_report_ts >= 1.5):
                        last_pct = pct
                        last_report_ts = now_ts
                        write_status(
                            job_dir,
                            status="editing",
                            stage="export",
                            progress=pct,
                            message="กำลัง Export วิดีโอจากโปรแกรมตัดต่อ...",
                        )
                except ValueError:
                    pass

        rem = max(1.0, deadline - time.monotonic())
        proc.wait(timeout=rem)
        stderr_thread.join(timeout=5.0)
    except (subprocess.TimeoutExpired, TimeoutError):
        try:
            os.killpg(os.getpgid(proc.pid), signal.SIGTERM)
        except Exception:
            proc.terminate()
        try:
            proc.wait(timeout=3)
        except Exception:
            try:
                os.killpg(os.getpgid(proc.pid), signal.SIGKILL)
            except Exception:
                proc.kill()
        raise TimeoutError(f"Export ffmpeg timed out after {int(timeout_sec)}s")
    finally:
        _active_procs.discard(proc)

    stderr_text = "".join(stderr_chunks).strip()
    if proc.returncode != 0 or not out_mp4.exists() or out_mp4.stat().st_size == 0:
        last_line = stderr_text.splitlines()[-1] if stderr_text else f"ffmpeg exited {proc.returncode}"
        raise RuntimeError(f"Export วิดีโอไม่สำเร็จ: {last_line[:240]}")


def stage_export(job_dir: Path) -> dict[str, Any]:
    """Export multi-track EDL from <jobDir>/editor_project.json into final_v{N}.mp4."""
    project_path = job_dir / "editor_project.json"
    if not project_path.exists():
        raise ValueError("ยังไม่มีโปรเจกต์ตัดต่อ")
    project = read_json(project_path, None)
    if not isinstance(project, dict):
        raise ValueError("ไฟล์โปรเจกต์ตัดต่อ (editor_project.json) ไม่ถูกต้อง")

    ver = _next_version_number(job_dir)
    out_mp4 = job_dir / f"final_v{ver}.mp4"
    slug = safe_slug(job_dir.name)

    with acquire_render_lock(job_dir):
        write_status(
            job_dir,
            status="editing",
            stage="export",
            progress=10,
            message="กำลังเตรียม Export วิดีโอจากโปรแกรมตัดต่อ...",
        )
        append_log(job_dir, f"Starting editor export -> {out_mp4.name}")
        argv, inputs, total_sec = build_export_ffmpeg(job_dir, project)
        run_export_ffmpeg(job_dir, argv, inputs, out_mp4, total_sec)
        shutil.rmtree(job_dir / "editor_tmp", ignore_errors=True)
        return _finalize_edit_version(job_dir, out_mp4, ver, "export:editor", f"{slug}_v{ver}.mp4")


def _finalize_edit_version(
    job_dir: Path,
    out_mp4: Path,
    ver: int,
    kind: str,
    dest_name: str,
) -> dict[str, Any]:
    pre_job = read_json(job_dir / "job.json", {}) or {}
    edit_node = str(pre_job.get("editNode") or pre_job.get("mixNode") or "") if isinstance(pre_job, dict) else ""

    preview_info = run_preview_stage(job_dir, out_mp4, None)
    preview_node = preview_info.get("previewNode") or ""
    preview_out = copy_preview_to_videos_dir(job_dir, preview_info, Path(dest_name).stem)

    master_copy = copy_to_videos_dir(out_mp4, dest_name)
    dur = probe_duration(out_mp4)
    size_bytes = master_copy.stat().st_size

    job = read_json(job_dir / "job.json", {}) or {}
    versions = list(job.get("versions") or [])
    prev_outputs = dict(job.get("outputs") or {})
    render_node = str(job.get("renderNode") or prev_outputs.get("renderNode") or "")
    mix_node = str(job.get("mixNode") or prev_outputs.get("mixNode") or "")

    ver_nodes: dict[str, Any] = {}
    if render_node:
        ver_nodes["renderNode"] = render_node
    if mix_node and kind == "remix":
        ver_nodes["mixNode"] = mix_node
    if edit_node and kind != "remix":
        ver_nodes["editNode"] = edit_node
    if preview_node:
        ver_nodes["previewNode"] = preview_node

    entry: dict[str, Any] = {
        "version": ver,
        "kind": kind,
        "file": out_mp4.name,
        "videoPath": str(master_copy),
        "watchUrl": make_watch_url(master_copy),
        "downloadUrl": make_download_url(master_copy),
        "durationSec": dur,
        "sizeBytes": size_bytes,
        "createdAt": now_iso(),
        **ver_nodes,
        **preview_out,
    }
    versions.append(entry)

    outputs = {
        **prev_outputs,
        "videoPath": str(master_copy),
        "jobVideoFile": out_mp4.name,
        "watchUrl": make_watch_url(master_copy),
        "downloadUrl": make_download_url(master_copy),
        "durationSec": dur,
        "sizeBytes": size_bytes,
        **ver_nodes,
        **preview_info,
        **preview_out,
    }
    append_log(job_dir, f"Saved edited version v{ver} ({kind}) -> {master_copy}")
    return write_status(
        job_dir,
        status="done",
        stage="done",
        progress=100,
        outputs=outputs,
        versions=versions,
        error=None,
        message=f"บันทึกเวอร์ชัน v{ver} เรียบร้อยแล้ว",
    )


def parse_args(argv: list[str]) -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Video Studio Job Runner")
    sub = parser.add_subparsers(dest="cmd", required=True)

    for name in ("oneshot", "draft", "build", "rebuild", "resume"):
        p = sub.add_parser(name)
        p.add_argument("--job", required=True, help="Job directory path")

    p_es = sub.add_parser("edit-scene")
    p_es.add_argument("--job", required=True, help="Job directory path")
    p_es.add_argument("--scene", "--scene-id", dest="scene", default="", help="Edited scene ID")

    p_rm = sub.add_parser("remix")
    p_rm.add_argument("--job", required=True, help="Job directory path")
    p_rm.add_argument("--bgm", default="warm_tech", help="BGM preset name or path")
    p_rm.add_argument("--bgm-vol", type=float, default=0.14, dest="bgm_vol", help="BGM volume multiplier (0..1)")
    p_rm.add_argument("--duck-db", type=float, default=12.0, dest="duck_db", help="Sidechain ducking depth in dB (0..30)")

    p_tr = sub.add_parser("trim")
    p_tr.add_argument("--job", required=True, help="Job directory path")
    p_tr.add_argument("--start", type=float, required=True, help="Start time in seconds")
    p_tr.add_argument("--end", type=float, required=True, help="End time in seconds")

    p_cut = sub.add_parser("cut")
    p_cut.add_argument("--job", required=True, help="Job directory path")
    p_cut.add_argument("--from", "--cut-from", dest="cut_from", type=float, required=True, help="Cut start in seconds")
    p_cut.add_argument("--to", "--cut-to", dest="cut_to", type=float, required=True, help="Cut end in seconds")

    p_ex = sub.add_parser("export")
    p_ex.add_argument("--job", required=True, help="Job directory path")

    p_px = sub.add_parser("proxy")
    p_px.add_argument("--job", required=True, help="Job directory path")
    p_px.add_argument("--file", required=True, help="Single video filename inside job/editor_assets")

    return parser.parse_args(argv)


def main(argv: list[str] | None = None) -> int:
    global _current_job_dir
    args = parse_args(argv if argv is not None else sys.argv[1:])
    job_dir = Path(args.job).resolve()
    job_dir.mkdir(parents=True, exist_ok=True)

    if args.cmd == "proxy":
        _install_signal_handlers()
        try:
            return run_proxy(job_dir, args.file)
        except AbortedError:
            return 143
        except Exception as exc:
            _append_proxy_log(job_dir, f"ERROR (proxy): {exc}")
            return 0

    _current_job_dir = job_dir
    _install_signal_handlers()

    append_log(job_dir, f"=== studio_job.py {args.cmd} started (pid={os.getpid()}) ===")
    try:
        if args.cmd == "draft":
            stage_draft(job_dir)
        elif args.cmd == "build":
            stage_build(job_dir, as_new_version=False)
        elif args.cmd == "resume":
            stage_resume(job_dir)
        elif args.cmd == "oneshot":
            stage_draft(job_dir)
            stage_build(job_dir, as_new_version=False)
        elif args.cmd == "edit-scene":
            stage_build(job_dir, as_new_version=True, edit_scene_id=args.scene or None)
        elif args.cmd == "rebuild":
            stage_build(job_dir, as_new_version=True, edit_scene_id=None)
        elif args.cmd == "remix":
            stage_remix(job_dir, args.bgm, args.bgm_vol, args.duck_db)
        elif args.cmd == "trim":
            stage_trim(job_dir, args.start, args.end)
        elif args.cmd == "cut":
            stage_cut(job_dir, args.cut_from, args.cut_to)
        elif args.cmd == "export":
            stage_export(job_dir)
        else:
            raise ValueError(f"ไม่รู้จักคำสั่ง: {args.cmd}")
        append_log(job_dir, f"=== studio_job.py {args.cmd} completed ===")
        return 0
    except AbortedError:
        return 143
    except Exception as exc:
        short_err = str(exc).strip() or exc.__class__.__name__
        if len(short_err) > 300:
            short_err = short_err[:297] + "..."
        append_log(job_dir, f"ERROR ({args.cmd}): {short_err}")
        failed_stage = str((read_json(job_dir / "job.json", {}) or {}).get("stage") or "")
        write_status(
            job_dir,
            status="error",
            stage="error",
            interruptedStage=failed_stage if failed_stage not in ("", "error") else None,
            error=short_err,
            message=f"เกิดข้อผิดพลาด: {short_err}",
        )
        print(json.dumps({"ok": False, "error": short_err}, ensure_ascii=False), file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
