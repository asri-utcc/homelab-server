#!/usr/bin/env python3
"""Fetch & search recent emails from Gmail via IMAP.

Backward compatible:
  python3 check-mail.py [limit]
Extended flags (used by Wahid Voice Call & fast lookups):
  python3 check-mail.py --days 14 --limit 15 --query "flight" --snippet --json
"""

import argparse
import email
from email.header import decode_header
from email.message import Message
import html
import imaplib
import json
import os
import re
import sys
from datetime import datetime, timedelta


ENV_PATH = "/home/dev/projects/.gmail.env"


def load_env(path: str) -> dict[str, str]:
    env = {}
    if not os.path.exists(path):
        return env
    with open(path, "r", encoding="utf-8") as f:
        for line in f:
            line = line.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            k, v = line.split("=", 1)
            env[k.strip()] = v.strip().strip('"').strip("'")
    return env


def decode_mime_header(value: str | None) -> str:
    if not value:
        return ""
    parts = decode_header(value)
    decoded = []
    for part, charset in parts:
        if isinstance(part, bytes):
            decoded.append(part.decode(charset or "utf-8", errors="replace"))
        else:
            decoded.append(part)
    return re.sub(r"\s+", " ", "".join(decoded)).strip()


def extract_snippet(msg: Message, max_len: int = 700) -> str:
    plain_parts: list[str] = []
    html_parts: list[str] = []
    if msg.is_multipart():
        for part in msg.walk():
            ctype = (part.get_content_type() or "").lower()
            disp = (part.get("Content-Disposition") or "").lower()
            if "attachment" in disp:
                continue
            if ctype not in ("text/plain", "text/html"):
                continue
            payload = part.get_payload(decode=True)
            if not payload or payload.startswith(b"%PDF-"):
                continue
            charset = part.get_content_charset() or "utf-8"
            try:
                text = payload.decode(charset, errors="replace")
            except LookupError:
                text = payload.decode("utf-8", errors="replace")
            if ctype == "text/plain":
                plain_parts.append(text)
            else:
                html_parts.append(text)
    else:
        ctype = (msg.get_content_type() or "").lower()
        if ctype in ("text/plain", "text/html"):
            payload = msg.get_payload(decode=True)
            if payload and not payload.startswith(b"%PDF-"):
                charset = msg.get_content_charset() or "utf-8"
                try:
                    text = payload.decode(charset, errors="replace")
                except LookupError:
                    text = payload.decode("utf-8", errors="replace")
                if ctype == "text/html":
                    html_parts.append(text)
                else:
                    plain_parts.append(text)

    raw = "\n".join(plain_parts).strip()
    if not raw and html_parts:
        raw = "\n".join(html_parts)
        raw = re.sub(r"<(script|style)[^>]*>[\s\S]*?</\1>", " ", raw, flags=re.IGNORECASE)
        raw = re.sub(r"<[^>]+>", " ", raw)
        raw = html.unescape(raw)
    clean = re.sub(r"https?://\S+", "", raw)
    clean = re.sub(r"\s+", " ", clean).strip()
    if len(clean) > max_len:
        clean = clean[: max_len - 1] + "…"
    return clean


def parse_args(argv: list[str]) -> argparse.Namespace:
    # Support legacy positional invocation: check-mail.py 15
    if len(argv) == 1 and argv[0].isdigit():
        return argparse.Namespace(
            limit=int(argv[0]), days=0, query="", snippet=False, as_json=False
        )
    p = argparse.ArgumentParser(description="Read-only Gmail IMAP reader")
    p.add_argument("pos_limit", nargs="?", type=int, default=None)
    p.add_argument("--limit", type=int, default=None)
    p.add_argument("--days", type=int, default=0, help="Days back from today (0 = today)")
    p.add_argument("--query", type=str, default="", help="Filter keyword(s)")
    p.add_argument("--snippet", action="store_true", help="Include body snippet")
    p.add_argument("--json", dest="as_json", action="store_true", help="Output JSON")
    ns = p.parse_args(argv)
    if ns.limit is None:
        ns.limit = ns.pos_limit if ns.pos_limit is not None else 15
    return ns


def main() -> int:
    args = parse_args(sys.argv[1:])
    env = load_env(ENV_PATH)
    user = env.get("GMAIL_USER", "")
    password = env.get("GMAIL_APP_PASSWORD", "").replace(" ", "")

    if not user or not password or "PUT_YOUR_16_CHAR" in password:
        msg = f"กรุณาใส่ GMAIL_APP_PASSWORD ใน {ENV_PATH} ก่อนใช้งาน"
        if args.as_json:
            print(json.dumps({"ok": False, "error": msg}, ensure_ascii=False))
        else:
            print(f"Error: {msg}", file=sys.stderr)
        return 1

    limit = max(1, min(40, int(args.limit)))
    days = max(0, min(90, int(args.days)))
    query = (args.query or "").strip().lower()
    query_terms = [t for t in re.split(r"[\s,]+", query) if t]

    since_dt = datetime.now() - timedelta(days=days)
    since_str = since_dt.strftime("%d-%b-%Y")

    mail = imaplib.IMAP4_SSL("imap.gmail.com", 993, timeout=12)
    try:
        mail.login(user, password)
        mail.select("INBOX", readonly=True)

        msg_ids = []
        used_gm_raw = False
        if query_terms:
            # Prefer Gmail server-side full-text index (X-GM-RAW) for ASCII search terms — finds bookings/OTP across all mail in <2s!
            ascii_terms = [re.sub(r'[^a-zA-Z0-9._@:-]', '', t) for t in query_terms]
            ascii_terms = [t for t in ascii_terms if len(t) >= 2]
            if ascii_terms:
                gm_expr = " OR ".join(ascii_terms[:6])
                if days > 0:
                    gm_expr = f"({gm_expr}) newer_than:{days}d"
                try:
                    st_raw, dat_raw = mail.search(None, "X-GM-RAW", f'"{gm_expr}"')
                    if st_raw == "OK" and dat_raw and dat_raw[0]:
                        msg_ids = dat_raw[0].split()
                        used_gm_raw = True
                except Exception:
                    pass

        if not used_gm_raw:
            status, data = mail.search(None, f'(SINCE "{since_str}")')
            if status != "OK":
                if args.as_json:
                    print(json.dumps({"ok": False, "error": "ไม่สามารถค้นหาอีเมลได้"}, ensure_ascii=False))
                else:
                    print("Error: ไม่สามารถค้นหาอีเมลได้", file=sys.stderr)
                return 1
            msg_ids = data[0].split()

        # Scan up to last 60 headers when filtering client-side, else just `limit`
        scan_cap = min(len(msg_ids), limit if used_gm_raw else (60 if query_terms else limit))
        candidate_ids = list(reversed(msg_ids[-scan_cap:]))

        # Phase 1: fast header fetch in batch (1 IMAP round-trip!)
        header_rows: list[tuple[bytes, str, str, str]] = []
        if candidate_ids:
            id_set = b",".join(candidate_ids)
            res, fetched = mail.fetch(id_set, "(BODY.PEEK[HEADER.FIELDS (FROM SUBJECT DATE)])")
            by_id: dict[bytes, bytes] = {}
            if res == "OK" and fetched:
                for item in fetched:
                    if isinstance(item, tuple) and len(item) >= 2 and isinstance(item[0], bytes):
                        m = re.match(rb"^(\d+)\s+", item[0])
                        if m:
                            by_id[m.group(1)] = item[1]
            for mid in candidate_ids:
                raw_h = by_id.get(mid)
                if not raw_h:
                    continue
                msg = email.message_from_bytes(raw_h)
                subj = decode_mime_header(msg.get("Subject")) or "(ไม่มีหัวข้อ)"
                sender = decode_mime_header(msg.get("From"))
                date_str = (msg.get("Date") or "").strip()
                header_rows.append((mid, subj, sender, date_str))

        # Filter by query terms if we did not use Gmail full-text X-GM-RAW
        matched: list[tuple[bytes, str, str, str]] = []
        if query_terms and not used_gm_raw:
            for row in header_rows:
                hay = f"{row[1]} {row[2]}".lower()
                if any(t in hay for t in query_terms):
                    matched.append(row)
            # If header match found nothing, also inspect top 12 bodies for query terms
            if not matched:
                for row in header_rows[:12]:
                    res, mdata = mail.fetch(row[0], "(BODY.PEEK[])")
                    if res != "OK" or not mdata or not isinstance(mdata[0], tuple):
                        continue
                    full_msg = email.message_from_bytes(mdata[0][1])
                    snip = extract_snippet(full_msg, 600)
                    if any(t in snip.lower() for t in query_terms):
                        matched.append(row)
                        if len(matched) >= limit:
                            break
        else:
            matched = header_rows

        selected = matched[:limit]
        results = []
        fetch_snippets = args.snippet and len(selected) <= 10
        for mid, subj, sender, date_str in selected:
            snippet = ""
            if fetch_snippets:
                res, mdata = mail.fetch(mid, "(BODY.PEEK[])")
                if res == "OK" and mdata and isinstance(mdata[0], tuple):
                    full_msg = email.message_from_bytes(mdata[0][1])
                    snippet = extract_snippet(full_msg, 850)
            results.append({
                "id": mid.decode("ascii", errors="ignore"),
                "subject": subj,
                "from": sender,
                "date": date_str,
                "snippet": snippet,
            })

        if args.as_json:
            print(json.dumps({
                "ok": True,
                "since": since_str,
                "days": days,
                "query": args.query,
                "totalScanned": len(msg_ids),
                "matched": len(results),
                "emails": results,
            }, ensure_ascii=False))
        else:
            print(f"📬 อีเมลตั้งแต่ {since_str} — พบ {len(msg_ids)} ฉบับ (แสดง {len(results)} ฉบับ)\n")
            for item in results:
                print(f"• {item['subject']}")
                print(f"  จาก: {item['from']}")
                print(f"  เวลา: {item['date']}")
                if item["snippet"]:
                    print(f"  เนื้อหา: {item['snippet']}")
                print()
        return 0
    finally:
        try:
            mail.logout()
        except Exception:
            pass


if __name__ == "__main__":
    raise SystemExit(main())
