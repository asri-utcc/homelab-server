#!/usr/bin/env python3
"""Personal cash-flow ledger (#9).

Sources: Telegram (/จ่าย 120 ข้าว, /รับ 500 ขายของ, slip photos), Phone Bridge OCR
(phone_photo_index rows that look like Thai bank slips), plus read-only context
(PEA bill forecast, OnePercentBot realised PnL) for the one-page cash-flow view.

  ledger.py add 120 ข้าวกลางวัน [--in] [--date 2026-12-31]
  ledger.py slip <image>            Gemini flash-lite vision → amount/date/payee
  ledger.py scan-phone              ingest slip-like OCR rows from Phone Bridge
  ledger.py month [YYYY-MM]         monthly summary
"""
from __future__ import annotations

import argparse
import base64
import datetime as dt
import json
import mimetypes
import re
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import lifeos_common as L  # noqa: E402

CATEGORIES = ['อาหาร', 'เดินทาง/น้ำมัน', 'บ้าน/ค่าน้ำค่าไฟ', 'ครอบครัว', 'สุขภาพ', 'การศึกษา', 'ช้อปปิ้ง',
              'บริการ/ซับสคริปชัน', 'ทำบุญ/ซะกาต', 'ธุรกิจ', 'อื่นๆ']
KEYWORDS = {
    'อาหาร': r'ข้าว|กาแฟ|อาหาร|ก๋วยเตี๋ยว|ชา|ขนม|ร้าน|food|7-?eleven|เซเว่น|น้ำดื่ม',
    'เดินทาง/น้ำมัน': r'น้ำมัน|ปตท|ptt|บางจาก|shell|caltex|ทางด่วน|grab|แท็กซี่|รถ',
    'บ้าน/ค่าน้ำค่าไฟ': r'ไฟฟ้า|pea|การไฟฟ้า|ประปา|ค่าน้ำ|ค่าเช่า|เน็ต|true|ais|3bb|dtac',
    'สุขภาพ': r'ยา|หมอ|คลินิก|โรงพยาบาล|ฟิตเนส|gym',
    'การศึกษา': r'หนังสือ|เรียน|คอร์ส|โรงเรียน|ค่าเทอม',
    'บริการ/ซับสคริปชัน': r'netflix|youtube|google|claude|openai|spotify|icloud|subscription',
    'ทำบุญ/ซะกาต': r'ทำบุญ|ซะกาต|zakat|บริจาค|มัสยิด|ศอดาเกาะฮ์|sadaqah',
}
SLIP_HINT = re.compile(r'โอนเงินสำเร็จ|ชำระเงินสำเร็จ|รายการสำเร็จ|transfer success|เลขที่รายการ|รหัสอ้างอิง|PromptPay|พร้อมเพย์',
                       re.I)


def guess_category(note: str) -> str:
    for cat, pat in KEYWORDS.items():
        if re.search(pat, note or '', re.I):
            return cat
    return 'อื่นๆ'


def add(amount: float, note: str = '', direction: str = 'out', date: str | None = None, category: str | None = None,
        source: str = 'manual', ref: str | None = None) -> int | None:
    d = date or L.now().date().isoformat()
    direction = 'in' if str(direction).strip().lower() in ('in', 'income', 'รับ', 'รายรับ') else 'out'
    amount = float(str(amount).replace(',', '').replace('฿', '').strip())
    with L.life_db() as c:
        cur = c.execute('INSERT OR IGNORE INTO ledger(ts,date,amount,direction,category,note,source,ref,created_at) '
                        'VALUES(?,?,?,?,?,?,?,?,?)', (int(time.time() * 1000), d, abs(float(amount)), direction,
                                                     category or guess_category(note), note, source, ref,
                                                     int(time.time())))
        return cur.lastrowid if cur.rowcount else None


def parse_slip_text(text: str) -> dict | None:
    """Cheap regex pass over OCR text; returns None when it does not look like a slip."""
    if not SLIP_HINT.search(text or ''):
        return None
    amt = None
    for m in re.finditer(r'(?:จำนวน(?:เงิน)?|amount|ยอด)\s*[:：]?\s*([\d,]+\.\d{2})', text, re.I):
        amt = float(m.group(1).replace(',', ''))
    if amt is None:
        m = re.search(r'([\d,]+\.\d{2})\s*(?:บาท|THB|฿)', text)
        amt = float(m.group(1).replace(',', '')) if m else None
    return {'amount': amt} if amt else None


def slip_vision(path: str) -> dict:
    mime = mimetypes.guess_type(path)[0] or 'image/jpeg'
    data = base64.b64encode(Path(path).read_bytes()).decode()
    prompt = ('นี่คือรูปจากมือถือ ถ้าเป็นสลิปโอนเงิน/ใบเสร็จ ให้ตอบ JSON: {"is_slip":true,"amount":<number>,'
              '"date":"YYYY-MM-DD","payee":"ชื่อผู้รับ/ร้าน","direction":"out|in","category":"หนึ่งใน ' +
              '/'.join(CATEGORIES) + '","note":"สั้นๆ"} ถ้าไม่ใช่ ตอบ {"is_slip":false}. ปี พ.ศ. ให้แปลงเป็น ค.ศ.')
    raw = L.gemini_text(prompt, parts=[{'inline_data': {'mime_type': mime, 'data': data}}], json_mode=True)
    try:
        return json.loads(raw)
    except ValueError:
        m = re.search(r'\{.*\}', raw, re.S)
        return json.loads(m.group(0)) if m else {'is_slip': False}


def scan_phone() -> int:
    with L.life_db() as c:
        seen = {r['ref'] for r in c.execute("SELECT ref FROM ledger WHERE source='phone-ocr'")}
    n = 0
    with L.ro(L.VAULT_DB) as v:
        rows = v.execute("SELECT media_id, date_ymd, ocr_text, summary_text FROM phone_photo_index "
                         "WHERE ocr_status='indexed' AND ocr_text IS NOT NULL").fetchall()
    for r in rows:
        ref = f"phone:{r['media_id']}"
        if ref in seen:
            continue
        p = parse_slip_text((r['ocr_text'] or '') + '\n' + (r['summary_text'] or ''))
        if p:
            note = (r['summary_text'] or '')[:80]
            if add(p['amount'], note, date=r['date_ymd'], source='phone-ocr', ref=ref):
                n += 1
    return n


def month_summary(ym: str | None = None) -> dict:
    ym = ym or L.now().strftime('%Y-%m')
    with L.life_db() as c:
        rows = c.execute("SELECT direction, category, sum(amount) s, count(*) n FROM ledger WHERE date LIKE ? "
                         "GROUP BY 1,2 ORDER BY s DESC", (ym + '%',)).fetchall()
    out = {'month': ym, 'out': 0.0, 'in': 0.0, 'by_cat': []}
    for r in rows:
        out['in' if r['direction'] == 'in' else 'out'] += r['s']
        if r['direction'] != 'in':
            out['by_cat'].append({'category': r['category'], 'thb': round(r['s'], 2), 'n': r['n']})
    return out


def render_month(m: dict, extra: dict | None = None) -> str:
    lines = [f"💸 <b>กระแสเงินสด {m['month']}</b>",
             f"รายจ่ายจดไว้ {L.baht(m['out'])} ฿ · รายรับ {L.baht(m['in'])} ฿ · สุทธิ {L.baht(m['in'] - m['out'])} ฿"]
    for cat in m['by_cat'][:8]:
        pct = cat['thb'] / m['out'] * 100 if m['out'] else 0
        lines.append(f"• {L.esc(cat['category'])}: {L.baht(cat['thb'])} ฿ ({pct:.0f}%, {cat['n']} รายการ)")
    for k, v in (extra or {}).items():
        lines.append(f"{k}: {v}")
    return '\n'.join(lines)


def main() -> int:
    ap = argparse.ArgumentParser()
    sub = ap.add_subparsers(dest='cmd', required=True)
    a = sub.add_parser('add')
    a.add_argument('amount', type=float)
    a.add_argument('note', nargs='*')
    a.add_argument('--in', dest='inc', action='store_true')
    a.add_argument('--date')
    s = sub.add_parser('slip')
    s.add_argument('image')
    sub.add_parser('scan-phone')
    m = sub.add_parser('month')
    m.add_argument('ym', nargs='?')
    args = ap.parse_args()
    if args.cmd == 'add':
        rid = add(args.amount, ' '.join(args.note), 'in' if args.inc else 'out', args.date)
        print(f'added #{rid}')
    elif args.cmd == 'slip':
        print(json.dumps(slip_vision(args.image), ensure_ascii=False))
    elif args.cmd == 'scan-phone':
        print(f'ingested {scan_phone()} slips from Phone Bridge OCR')
    elif args.cmd == 'month':
        print(render_month(month_summary(args.ym)))
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
