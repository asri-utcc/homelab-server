#!/usr/bin/env python3
"""
novel_extract.py — ดึงเนื้อหานิยายจาก PDF / EPUB / TXT / HTML / URL แล้วแบ่งเป็นตอน (chapter)

Usage (run via uv so homelab stays dependency-free):
  uv run -q --with pypdf --with trafilatura --with ebooklib python novel_extract.py --file book.pdf
  uv run -q --with trafilatura python novel_extract.py --url https://example.com/chapter-1

Output (stdout): JSON {"ok":true,"title":"...","source":"pdf|epub|txt|html|url","chapters":[{"title","text"}],"chars":N}
Light work only (text extraction) — no ML / OCR here.
"""
import argparse
import json
import re
import sys
import warnings

warnings.filterwarnings("ignore")


class ExtractError(Exception):
    """User-facing failure → printed as {"ok":false,"error":...} on stdout (the dashboard reads stdout only)."""

CHAPTER_RE = re.compile(
    r"^\s*(?:(?:chapter|ch\.?|episode|part|book|volume|vol\.?|prologue|epilogue|interlude|side story)\b[^\n]{0,90}"
    r"|第[0-9零一二三四五六七八九十百千]+[章回卷][^\n]{0,60}"
    r"|ตอนที่\s*[0-9๐-๙]+[^\n]{0,80}"
    r"|บทที่\s*[0-9๐-๙]+[^\n]{0,80})\s*$",
    re.IGNORECASE | re.MULTILINE,
)
NUM_HEADING_RE = re.compile(r"^\s*(?:chapter\s*)?(\d{1,4})\s*[:.\-–—]?\s*[^\n]{0,80}$", re.IGNORECASE)


def clean_text(text: str) -> str:
    text = text.replace("\r\n", "\n").replace("\r", "\n").replace(" ", " ")
    text = re.sub(r"[ \t]+", " ", text)
    # join hard-wrapped PDF lines: a line that doesn't end a sentence followed by a lowercase start
    text = re.sub(r"(?<![.!?\"'”’:;)\]])\n(?=[a-z(“‘\"'])", " ", text)
    text = re.sub(r"-\n(?=[a-z])", "", text)  # hy-\nphen
    text = re.sub(r"\n{3,}", "\n\n", text)
    lines = [ln.strip() for ln in text.split("\n")]
    # drop page numbers / running headers that are only digits
    lines = [ln for ln in lines if not re.fullmatch(r"(?:page\s*)?\d{1,4}(?:\s*/\s*\d{1,4})?", ln, re.IGNORECASE)]
    return "\n".join(lines).strip()


HEAD_MARK = "@@H@@ "
HEAD_END = " @@E@@."  # ends with "." so clean_text never glues the next paragraph onto a heading
HEAD_LINE_RE = re.compile(r"^@@H@@ ([^\n]*?) @@E@@\.$", re.MULTILINE)


def strip_boilerplate(text: str) -> str:
    """Project Gutenberg & similar: keep only the book body."""
    m = re.search(r"\*\*\*\s*START OF (?:THE|THIS) PROJECT GUTENBERG[^\n]*\*\*\*", text, re.IGNORECASE)
    if m:
        text = text[m.end():]
    m = re.search(r"\*\*\*\s*END OF (?:THE|THIS) PROJECT GUTENBERG", text, re.IGNORECASE)
    if m:
        text = text[: m.start()]
    return text.strip()


def split_chapters(text: str, fallback_title: str = "ตอนที่ 1"):
    text = strip_boilerplate(text)
    heads = list(HEAD_LINE_RE.finditer(text))
    chapterish = [m for m in heads if CHAPTER_RE.match(m.group(1)) or NUM_HEADING_RE.match(m.group(1))]
    if len(chapterish) >= 2:
        heads = chapterish
    if len(heads) >= 2:
        marks = heads
    else:
        text = HEAD_LINE_RE.sub(lambda m: m.group(1), text)
        marks = [m for m in CHAPTER_RE.finditer(text)]
    chapters = []
    if len(marks) >= 2 or (len(marks) == 1 and marks[0].start() < 400):
        pre = text[: marks[0].start()].strip()
        if len(pre) > 600:
            chapters.append({"title": "บทนำ / ก่อนเริ่มตอน", "text": pre})
        for i, m in enumerate(marks):
            end = marks[i + 1].start() if i + 1 < len(marks) else len(text)
            body = text[m.end():end].strip()
            title = (m.group(1) if m.re is HEAD_LINE_RE else m.group(0)).strip()
            if len(body) < 40 and chapters:
                # heading listed in a table of contents → merge into previous
                continue
            chapters.append({"title": title[:120], "text": body})
        chapters = [c for c in chapters if len(c["text"]) >= 40]
        for c in chapters:
            c["text"] = HEAD_LINE_RE.sub(lambda m: m.group(1), c["text"])
    if not chapters:
        chapters = [{"title": fallback_title, "text": text}]
    return chapters


def from_pdf(path):
    from pypdf import PdfReader

    reader = PdfReader(path)
    if reader.is_encrypted:
        try:
            reader.decrypt("")
        except Exception:
            raise ExtractError("PDF ติดรหัสผ่าน — ปลดรหัสก่อนแล้วค่อยเอามาใส่")
    pages = []
    for pg in reader.pages:
        try:
            pages.append(pg.extract_text() or "")
        except Exception:
            pages.append("")
    text = "\n".join(pages)
    title = ""
    try:
        title = (reader.metadata.title or "").strip() if reader.metadata else ""
    except Exception:
        pass
    if len(text.strip()) < 200 and len(reader.pages) > 0:
        raise ExtractError("PDF นี้เป็นภาพสแกน (ไม่มีชั้นข้อความ) — ต้อง OCR ก่อน ลองใช้ PDF Studio ทำ OCR แล้วค่อยเอามาใส่")
    return title, clean_text(text)


def mark_headings(html: str) -> str:
    """trafilatura drops <h1-4>; turn them into marked paragraphs so chapter titles survive."""
    def rep(m):
        inner = re.sub(r"<br\s*/?>", " — ", m.group(2), flags=re.IGNORECASE)
        inner = re.sub(r"<[^>]+>", "", inner)
        inner = re.sub(r"\s+", " ", inner).strip()
        return f"<p>{HEAD_MARK}{inner}{HEAD_END}</p>" if inner else ""
    return re.sub(r"<h([1-4])\b[^>]*>(.*?)</h\1>", rep, html, flags=re.IGNORECASE | re.DOTALL)


def html_to_text(html, url=None):
    import trafilatura

    html = mark_headings(html)
    text = trafilatura.extract(html, url=url, include_comments=False, include_tables=False, favor_recall=True) or ""
    meta = trafilatura.extract_metadata(html, default_url=url)
    title = (meta.title if meta and meta.title else "") or ""
    return title, clean_text(text)


def plain(text: str) -> str:
    return HEAD_LINE_RE.sub(lambda m: m.group(1), text)


def from_epub(path):
    import ebooklib
    from ebooklib import epub

    book = epub.read_epub(path)
    title = ""
    try:
        t = book.get_metadata("DC", "title")
        title = t[0][0] if t else ""
    except Exception:
        pass
    chapters = []
    for item in book.get_items_of_type(ebooklib.ITEM_DOCUMENT):
        html = item.get_content().decode("utf-8", "ignore")
        _, txt = html_to_text(html)
        txt = plain(txt)
        if len(txt) < 200:
            continue
        first = txt.split("\n", 1)[0].strip()
        if len(first) <= 120 and (CHAPTER_RE.match(first) or NUM_HEADING_RE.match(first)):
            body = txt.split("\n", 1)[1].strip() if "\n" in txt else txt
            chapters.append({"title": first, "text": body})
        else:
            chapters.append({"title": f"ตอนที่ {len(chapters) + 1}", "text": txt})
    return title, chapters


def fetch_url(url):
    import trafilatura

    html = trafilatura.fetch_url(url)
    if not html:
        import urllib.request

        req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/124 Safari/537.36"})
        with urllib.request.urlopen(req, timeout=40) as r:
            html = r.read().decode(r.headers.get_content_charset() or "utf-8", "ignore")
    return html


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--file")
    ap.add_argument("--url")
    ap.add_argument("--html-file", help="HTML already fetched (e.g. by lab-browser)")
    ap.add_argument("--kind", default="", help="pdf|epub|txt|html (auto from extension)")
    ap.add_argument("--no-split", action="store_true")
    a = ap.parse_args()

    title, chapters, source = "", None, ""
    if a.url:
        source = "url"
        html = fetch_url(a.url)
        title, text = html_to_text(html, a.url)
    elif a.html_file:
        source = "html"
        with open(a.html_file, encoding="utf-8", errors="ignore") as f:
            title, text = html_to_text(f.read(), a.url)
    elif a.file:
        kind = (a.kind or a.file.rsplit(".", 1)[-1]).lower()
        source = kind
        if kind == "pdf":
            title, text = from_pdf(a.file)
        elif kind == "epub":
            title, chapters = from_epub(a.file)
            text = "\n\n".join(c["text"] for c in chapters)
        elif kind in ("html", "htm"):
            with open(a.file, encoding="utf-8", errors="ignore") as f:
                title, text = html_to_text(f.read())
        else:
            with open(a.file, encoding="utf-8", errors="ignore") as f:
                text = clean_text(f.read())
    else:
        print(json.dumps({"ok": False, "error": "ต้องระบุ --file หรือ --url"}, ensure_ascii=False))
        return 2

    if chapters is None:
        if not text or len(text.strip()) < 40:
            print(json.dumps({"ok": False, "error": "ดึงเนื้อหาไม่ได้ (หน้าเว็บอาจต้องล็อกอิน/เป็น JavaScript ล้วน หรือไฟล์ว่าง)"}, ensure_ascii=False))
            return 1
        chapters = [{"title": title or "ตอนที่ 1", "text": plain(strip_boilerplate(text))}] if a.no_split else split_chapters(text, title or "ตอนที่ 1")
    print(json.dumps({"ok": True, "title": title, "source": source, "chapters": chapters,
                      "chars": sum(len(c["text"]) for c in chapters)}, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except ExtractError as e:
        print(json.dumps({"ok": False, "error": str(e)}, ensure_ascii=False))
        sys.exit(1)
    except Exception as e:  # network errors, broken EPUB/PDF … → readable message instead of a traceback tail
        msg = str(e) or type(e).__name__
        if "HTTP Error 403" in msg or "HTTP Error 429" in msg:
            msg = f"เว็บไม่ยอมให้ดึง ({msg}) — ลองคัดลอกเนื้อหามาวางแทน"
        print(json.dumps({"ok": False, "error": f"{type(e).__name__}: {msg}"[:400]}, ensure_ascii=False))
        sys.exit(1)
