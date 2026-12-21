#!/usr/bin/env python3
"""PDF Studio Worker — runs cross-format conversions on Agent Hub worker nodes."""

import argparse
import glob
import importlib.util
import json
import os
import shutil
import subprocess
import sys
import tempfile


def find_binary(names, extra_paths=None):
    for name in names:
        found = shutil.which(name)
        if found:
            return found
    for pattern in extra_paths or []:
        matches = glob.glob(pattern)
        for m in matches:
            if os.path.isfile(m):
                return m
    return None


def find_soffice():
    return find_binary(
        ["soffice", "libreoffice"],
        [
            r"C:\Program Files\LibreOffice\program\soffice.exe",
            r"C:\Program Files (x86)\LibreOffice\program\soffice.exe",
            "/usr/bin/soffice",
            "/usr/bin/libreoffice",
        ],
    )


def find_ghostscript():
    return find_binary(
        ["gs", "gswin64c", "gswin32c"],
        [
            r"C:\Program Files\gs\gs*\bin\gswin64c.exe",
            r"C:\Program Files (x86)\gs\gs*\bin\gswin32c.exe",
        ],
    )


def find_ebook_convert():
    return find_binary(
        ["ebook-convert"],
        [
            r"C:\Program Files\Calibre2\ebook-convert.exe",
            r"C:\Program Files (x86)\Calibre2\ebook-convert.exe",
        ],
    )


def find_oda_converter():
    return find_binary(
        ["ODAFileConverter", "ODAFileConverter.exe"],
        [
            r"C:\Program Files\ODA\ODAFileConverter*\ODAFileConverter.exe",
            r"C:\Program Files (x86)\ODA\ODAFileConverter*\ODAFileConverter.exe",
        ],
    )


def do_selftest():
    modules = [
        "fitz",
        "pikepdf",
        "pdf2docx",
        "pdfplumber",
        "openpyxl",
        "pptx",
        "ezdxf",
        "matplotlib",
        "ebooklib",
    ]
    mod_status = {m: importlib.util.find_spec(m) is not None for m in modules}
    tools_status = {
        "soffice": find_soffice() is not None,
        "ghostscript": find_ghostscript() is not None,
        "ebook-convert": find_ebook_convert() is not None,
        "ODAFileConverter": find_oda_converter() is not None,
    }
    return {
        "ok": True,
        "python": sys.version.split()[0],
        "platform": sys.platform,
        "modules": mod_status,
        "tools": tools_status,
    }


def get_stem(inp, opts):
    orig = (opts or {}).get("_origName")
    base = os.path.basename(str(orig)) if orig else os.path.basename(inp)
    stem = os.path.splitext(base)[0].strip()
    return stem or "output"


def _office_com_to_pdf(inp, out_path):
    """Use installed Microsoft Office via PowerShell COM on Windows."""
    if sys.platform != "win32":
        return False
    ext = os.path.splitext(inp)[1].lower()
    abs_in = os.path.abspath(inp).replace("'", "''")
    abs_out = os.path.abspath(out_path).replace("'", "''")
    if ext in (".doc", ".docx", ".rtf", ".odt", ".txt"):
        ps = (
            "$word = New-Object -ComObject Word.Application; "
            "$word.Visible = $false; $word.DisplayAlerts = 0; "
            "try { "
            f"$doc = $word.Documents.Open('{abs_in}', $false, $true); "
            f"$doc.ExportAsFixedFormat('{abs_out}', 17); "
            "$doc.Close($false); "
            "} finally { $word.Quit(); }"
        )
    elif ext in (".xls", ".xlsx", ".ods", ".csv"):
        ps = (
            "$excel = New-Object -ComObject Excel.Application; "
            "$excel.Visible = $false; $excel.DisplayAlerts = $false; "
            "try { "
            f"$wb = $excel.Workbooks.Open('{abs_in}', 0, $true); "
            f"$wb.ExportAsFixedFormat(0, '{abs_out}'); "
            "$wb.Close($false); "
            "} finally { $excel.Quit(); }"
        )
    elif ext in (".ppt", ".pptx", ".odp"):
        ps = (
            "$ppt = New-Object -ComObject PowerPoint.Application; "
            "try { "
            f"$pres = $ppt.Presentations.Open('{abs_in}', -1, 0, 0); "
            f"$pres.SaveAs('{abs_out}', 32); "
            "$pres.Close(); "
            "} finally { $ppt.Quit(); }"
        )
    else:
        return False
    try:
        proc = subprocess.run(
            ["powershell", "-NoProfile", "-NonInteractive", "-Command", ps],
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            text=True,
            timeout=120,
        )
        return proc.returncode == 0 and os.path.isfile(out_path) and os.path.getsize(out_path) > 0
    except Exception:
        return False


def _html_to_pdf_fitz(html_str, out_path):
    import fitz

    story = fitz.Story(html=html_str)
    writer = fitz.DocumentWriter(out_path)
    mediabox = fitz.paper_rect("a4")
    where = mediabox + (36, 36, -36, -36)
    more = 1
    while more:
        dev = writer.begin_page(mediabox)
        more, _ = story.place(where)
        story.draw(dev)
        writer.end_page()
    writer.close()


def _office_python_fallback(inp, out_path):
    """Pure-Python Office -> PDF fallback when neither LibreOffice nor MS Office is installed."""
    import csv
    import html as html_mod

    ext = os.path.splitext(inp)[1].lower()
    style = (
        "<style>"
        "body{font-family:sans-serif;font-size:11pt;line-height:1.45;color:#111;}"
        "h1,h2,h3{margin:0.6em 0 0.3em;}"
        "p{margin:0.3em 0;}"
        "table{border-collapse:collapse;width:100%;margin:0.5em 0;font-size:9.5pt;}"
        "th,td{border:1px solid #999;padding:4px 6px;text-align:left;vertical-align:top;}"
        "th{background:#f1f5f9;}"
        ".slide{border:1px solid #cbd5e1;padding:12px;margin:0 0 14px;page-break-inside:avoid;}"
        "</style>"
    )
    parts = [f"<html><head><meta charset='utf-8'>{style}</head><body>"]

    if ext == ".docx":
        import docx

        d = docx.Document(inp)
        for p in d.paragraphs:
            t = p.text.strip()
            if not t:
                continue
            sname = (p.style.name or "").lower() if p.style else ""
            if "heading 1" in sname:
                parts.append(f"<h1>{html_mod.escape(t)}</h1>")
            elif "heading 2" in sname:
                parts.append(f"<h2>{html_mod.escape(t)}</h2>")
            elif "heading" in sname:
                parts.append(f"<h3>{html_mod.escape(t)}</h3>")
            else:
                parts.append(f"<p>{html_mod.escape(t)}</p>")
        for tbl in d.tables:
            parts.append("<table>")
            for r_i, row in enumerate(tbl.rows):
                tag = "th" if r_i == 0 else "td"
                cells = "".join(f"<{tag}>{html_mod.escape(c.text.strip())}</{tag}>" for c in row.cells)
                parts.append(f"<tr>{cells}</tr>")
            parts.append("</table>")
    elif ext == ".xlsx":
        import openpyxl

        wb = openpyxl.load_workbook(inp, data_only=True)
        for name in wb.sheetnames:
            ws = wb[name]
            parts.append(f"<h2>{html_mod.escape(name)}</h2><table>")
            for r_i, row in enumerate(ws.iter_rows(values_only=True)):
                if all(v is None or str(v).strip() == "" for v in row):
                    continue
                tag = "th" if r_i == 0 else "td"
                cells = "".join(
                    f"<{tag}>{html_mod.escape('' if v is None else str(v))}</{tag}>" for v in row
                )
                parts.append(f"<tr>{cells}</tr>")
            parts.append("</table>")
    elif ext == ".csv":
        with open(inp, "r", encoding="utf-8", errors="replace", newline="") as f:
            reader = csv.reader(f)
            parts.append("<table>")
            for r_i, row in enumerate(reader):
                tag = "th" if r_i == 0 else "td"
                cells = "".join(f"<{tag}>{html_mod.escape(c)}</{tag}>" for c in row)
                parts.append(f"<tr>{cells}</tr>")
            parts.append("</table>")
    elif ext == ".pptx":
        from pptx import Presentation

        prs = Presentation(inp)
        for s_i, slide in enumerate(prs.slides, start=1):
            parts.append(f"<div class='slide'><h3>Slide {s_i}</h3>")
            for shape in slide.shapes:
                if shape.has_text_frame:
                    for para in shape.text_frame.paragraphs:
                        t = para.text.strip()
                        if t:
                            parts.append(f"<p>{html_mod.escape(t)}</p>")
                if shape.has_table:
                    parts.append("<table>")
                    for r_i, row in enumerate(shape.table.rows):
                        tag = "th" if r_i == 0 else "td"
                        cells = "".join(
                            f"<{tag}>{html_mod.escape(c.text.strip())}</{tag}>" for c in row.cells
                        )
                        parts.append(f"<tr>{cells}</tr>")
                    parts.append("</table>")
            parts.append("</div>")
    elif ext in (".txt", ".rtf"):
        with open(inp, "r", encoding="utf-8", errors="replace") as f:
            for line in f:
                parts.append(f"<p>{html_mod.escape(line.rstrip()) or '&nbsp;'}</p>")
    else:
        raise RuntimeError(
            f"ไม่พบ LibreOffice หรือ Microsoft Office บนเครื่องลูกข่ายสำหรับแปลงไฟล์นามสกุล {ext}"
        )

    parts.append("</body></html>")
    _html_to_pdf_fitz("\n".join(parts), out_path)
    return os.path.isfile(out_path) and os.path.getsize(out_path) > 0


def op_office2pdf(inp, outdir, opts):
    stem = get_stem(inp, opts)
    out_name = f"{stem}.pdf"
    out_path = os.path.join(outdir, out_name)

    soffice = find_soffice()
    if soffice:
        cmd = [soffice, "--headless", "--convert-to", "pdf", "--outdir", outdir, inp]
        proc = subprocess.run(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
        if proc.returncode == 0:
            raw_stem = os.path.splitext(os.path.basename(inp))[0]
            raw_expected = os.path.join(outdir, raw_stem + ".pdf")
            if os.path.isfile(raw_expected) and raw_expected != out_path:
                os.replace(raw_expected, out_path)
            if os.path.isfile(out_path):
                return [out_name]
            pdfs = [f for f in os.listdir(outdir) if f.lower().endswith(".pdf")]
            if pdfs:
                os.replace(os.path.join(outdir, pdfs[0]), out_path)
                return [out_name]

    if _office_com_to_pdf(inp, out_path):
        return [out_name]

    if _office_python_fallback(inp, out_path):
        return [out_name]

    raise RuntimeError("ไม่พบ LibreOffice หรือ Microsoft Office บนเครื่องลูกข่ายสำหรับแปลงไฟล์นี้")


def op_pdf2docx(inp, outdir, opts):
    from pdf2docx import Converter

    stem = get_stem(inp, opts)
    out_name = f"{stem}.docx"
    out_path = os.path.join(outdir, out_name)
    cv = Converter(inp)
    try:
        cv.convert(out_path)
    finally:
        cv.close()
    return [out_name]


def op_pdf2xlsx(inp, outdir, opts):
    import pdfplumber
    import openpyxl

    stem = get_stem(inp, opts)
    out_name = f"{stem}.xlsx"
    out_path = os.path.join(outdir, out_name)
    wb = openpyxl.Workbook()
    # remove default sheet after creating pages
    default_ws = wb.active
    created = 0
    with pdfplumber.open(inp) as pdf:
        for idx, page in enumerate(pdf.pages, start=1):
            ws = wb.create_sheet(title=f"Page_{idx}")
            created += 1
            tables = page.extract_tables() or []
            if tables:
                for table in tables:
                    for row in table:
                        ws.append([cell if cell is not None else "" for cell in row])
                    ws.append([])
            else:
                text = page.extract_text() or ""
                for line in text.splitlines():
                    ws.append([line])
    if created > 0:
        wb.remove(default_ws)
    wb.save(out_path)
    return [out_name]


def op_pdf2pptx(inp, outdir, opts):
    import fitz
    from pptx import Presentation
    from pptx.util import Inches

    stem = get_stem(inp, opts)
    out_name = f"{stem}.pptx"
    out_path = os.path.join(outdir, out_name)
    doc = fitz.open(inp)
    prs = Presentation()
    blank_layout = prs.slide_layouts[6]

    if len(doc) > 0:
        first_rect = doc[0].rect
        w_in = max(1.0, first_rect.width / 72.0)
        h_in = max(1.0, first_rect.height / 72.0)
        prs.slide_width = Inches(w_in)
        prs.slide_height = Inches(h_in)

    with tempfile.TemporaryDirectory() as tmpdir:
        for idx, page in enumerate(doc):
            pix = page.get_pixmap(dpi=150)
            img_path = os.path.join(tmpdir, f"page_{idx + 1}.png")
            pix.save(img_path)
            slide = prs.slides.add_slide(blank_layout)
            slide.shapes.add_picture(img_path, 0, 0, width=prs.slide_width, height=prs.slide_height)

    doc.close()
    prs.save(out_path)
    return [out_name]


def op_pdf2epub(inp, outdir, opts):
    import html
    import fitz
    from ebooklib import epub

    stem = get_stem(inp, opts)
    out_name = f"{stem}.epub"
    out_path = os.path.join(outdir, out_name)

    doc = fitz.open(inp)
    book = epub.EpubBook()
    book.set_identifier(f"pdf-studio-{stem}")
    book.set_title(stem)
    book.set_language("th")

    chapters = []
    for idx, page in enumerate(doc, start=1):
        text = page.get_text("text") or ""
        paras = "".join(f"<p>{html.escape(line)}</p>" for line in text.splitlines() if line.strip())
        if not paras:
            paras = "<p></p>"
        c = epub.EpubHtml(title=f"Page {idx}", file_name=f"page_{idx:04d}.xhtml", lang="th")
        c.content = f"<html><body><h2>Page {idx}</h2>{paras}</body></html>"
        book.add_item(c)
        chapters.append(c)

    doc.close()
    book.toc = tuple(chapters)
    book.add_item(epub.EpubNcx())
    book.add_item(epub.EpubNav())
    book.spine = ["nav"] + chapters
    epub.write_epub(out_path, book)
    return [out_name]


def op_pdf2svg(inp, outdir, opts):
    import fitz

    stem = get_stem(inp, opts)
    doc = fitz.open(inp)
    outputs = []
    for idx, page in enumerate(doc, start=1):
        svg_text = page.get_svg_image()
        out_name = f"{stem}_page_{idx:03d}.svg"
        out_path = os.path.join(outdir, out_name)
        with open(out_path, "w", encoding="utf-8") as f:
            f.write(svg_text)
        outputs.append(out_name)
    doc.close()
    return outputs


def op_epub2pdf(inp, outdir, opts):
    stem = get_stem(inp, opts)
    out_name = f"{stem}.pdf"
    out_path = os.path.join(outdir, out_name)
    ebook_conv = find_ebook_convert()
    if ebook_conv:
        proc = subprocess.run([ebook_conv, inp, out_path], stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
        if proc.returncode == 0 and os.path.isfile(out_path):
            return [out_name]
    import fitz

    doc = fitz.open(inp)
    pdf_bytes = doc.convert_to_pdf()
    doc.close()
    pdf_doc = fitz.open("pdf", pdf_bytes)
    pdf_doc.save(out_path)
    pdf_doc.close()
    return [out_name]


def op_dxf2pdf(inp, outdir, opts):
    import ezdxf
    import matplotlib
    matplotlib.use("Agg")
    import matplotlib.pyplot as plt
    from ezdxf.addons.drawing import Frontend, RenderContext
    from ezdxf.addons.drawing.matplotlib import MatplotlibBackend

    stem = get_stem(inp, opts)
    out_name = f"{stem}.pdf"
    out_path = os.path.join(outdir, out_name)

    doc = ezdxf.readfile(inp)
    msp = doc.modelspace()
    fig = plt.figure()
    ax = fig.add_axes([0, 0, 1, 1])
    ctx = RenderContext(doc)
    out = MatplotlibBackend(ax)
    Frontend(ctx, out).draw_layout(msp, finalize=True)
    fig.savefig(out_path, format="pdf", bbox_inches="tight")
    plt.close(fig)
    return [out_name]


def op_dwg2pdf(inp, outdir, opts):
    oda = find_oda_converter()
    if not oda:
        sys.stderr.write("ไม่พบ ODAFileConverter สำหรับแปลงไฟล์ DWG กรุณาติดตั้ง ODA File Converter หรือแปลงเป็น DXF ก่อน\n")
        sys.exit(2)
    with tempfile.TemporaryDirectory() as tmpdir:
        in_dir = os.path.join(tmpdir, "in")
        dxf_dir = os.path.join(tmpdir, "dxf")
        os.makedirs(in_dir, exist_ok=True)
        os.makedirs(dxf_dir, exist_ok=True)
        base = os.path.basename(inp)
        shutil.copy2(inp, os.path.join(in_dir, base))
        cmd = [oda, in_dir, dxf_dir, "ACAD2018", "DXF", "0", "1", base]
        proc = subprocess.run(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
        if proc.returncode != 0:
            raise RuntimeError(f"ODAFileConverter ล้มเหลว: {proc.stderr.strip()}")
        dxf_files = [f for f in os.listdir(dxf_dir) if f.lower().endswith(".dxf")]
        if not dxf_files:
            raise RuntimeError("ไม่พบไฟล์ DXF ที่แปลงจาก DWG")
        return op_dxf2pdf(os.path.join(dxf_dir, dxf_files[0]), outdir, opts)


def op_pdf2pdfa(inp, outdir, opts):
    stem = get_stem(inp, opts)
    out_name = f"{stem}_pdfa.pdf"
    out_path = os.path.join(outdir, out_name)

    gs = find_ghostscript()
    if gs:
        cmd = [
            gs,
            "-dPDFA=2",
            "-dBATCH",
            "-dNOPAUSE",
            "-sColorConversionStrategy=RGB",
            "-sDEVICE=pdfwrite",
            "-dPDFACompatibilityPolicy=1",
            f"-sOutputFile={out_path}",
            inp,
        ]
        proc = subprocess.run(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
        if proc.returncode == 0 and os.path.isfile(out_path):
            return [out_name]

    # Fallback without Ghostscript: clean PDF structure + embed PDF/A-2b XMP metadata via pikepdf
    import pikepdf

    with pikepdf.open(inp) as pdf:
        with pdf.open_metadata(set_pikepdf_as_editor=False) as meta:
            meta["pdfaid:part"] = "2"
            meta["pdfaid:conformance"] = "B"
            if not meta.get("dc:title"):
                meta["dc:title"] = stem
            meta["xmp:CreatorTool"] = "PDF Studio"
        pdf.save(out_path, linearize=True, compress_streams=True)
    return [out_name]


def op_compress_max(inp, outdir, opts):
    level = str((opts or {}).get("level") or "ebook").strip().lower()
    if level not in ("screen", "ebook", "printer"):
        level = "ebook"
    stem = get_stem(inp, opts)
    out_name = f"{stem}_compressed.pdf"
    out_path = os.path.join(outdir, out_name)

    gs = find_ghostscript()
    if gs:
        cmd = [
            gs,
            "-sDEVICE=pdfwrite",
            "-dCompatibilityLevel=1.4",
            f"-dPDFSETTINGS=/{level}",
            "-dNOPAUSE",
            "-dQUIET",
            "-dBATCH",
            f"-sOutputFile={out_path}",
            inp,
        ]
        proc = subprocess.run(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
        if proc.returncode == 0 and os.path.isfile(out_path):
            return [out_name]

    import fitz

    dpi_map = {"screen": 96, "ebook": 144, "printer": 200}
    qual_map = {"screen": 55, "ebook": 72, "printer": 85}
    dpi = dpi_map[level]
    jpg_q = qual_map[level]

    doc = fitz.open(inp)
    lossless_path = out_path + ".lossless.pdf"
    doc.save(lossless_path, garbage=4, deflate=True, clean=True)

    if level in ("screen", "ebook"):
        out_doc = fitz.open()
        for page in doc:
            pix = page.get_pixmap(dpi=dpi, alpha=False)
            img_bytes = pix.tobytes("jpeg", jpg_quality=jpg_q)
            new_page = out_doc.new_page(width=page.rect.width, height=page.rect.height)
            new_page.insert_image(new_page.rect, stream=img_bytes)
        out_doc.save(out_path, garbage=4, deflate=True)
        out_doc.close()
        doc.close()
        if os.path.getsize(lossless_path) < os.path.getsize(out_path):
            os.replace(lossless_path, out_path)
        else:
            os.remove(lossless_path)
    else:
        doc.close()
        os.replace(lossless_path, out_path)

    return [out_name]


def op_protect(inp, outdir, opts):
    import pikepdf

    opts = opts or {}
    user_pw = str(opts.get("userPassword") or "")
    owner_pw = str(opts.get("ownerPassword") or user_pw)
    if not user_pw and not owner_pw:
        raise ValueError("ต้องระบุรหัสผ่าน (userPassword หรือ ownerPassword)")

    stem = get_stem(inp, opts)
    out_name = f"{stem}_protected.pdf"
    out_path = os.path.join(outdir, out_name)

    with pikepdf.open(inp) as pdf:
        pdf.save(out_path, encryption=pikepdf.Encryption(user=user_pw, owner=owner_pw, R=6))
    return [out_name]


def op_unlock(inp, outdir, opts):
    import pikepdf

    opts = opts or {}
    pw = str(opts.get("password") or "")
    stem = get_stem(inp, opts)
    out_name = f"{stem}_unlocked.pdf"
    out_path = os.path.join(outdir, out_name)

    with pikepdf.open(inp, password=pw) as pdf:
        pdf.save(out_path)
    return [out_name]


def op_repair(inp, outdir, opts):
    import pikepdf

    stem = get_stem(inp, opts)
    out_name = f"{stem}_repaired.pdf"
    out_path = os.path.join(outdir, out_name)
    try:
        with pikepdf.open(inp) as pdf:
            pdf.save(out_path)
    except Exception:
        import fitz

        doc = fitz.open(inp)
        doc.save(out_path, garbage=3, deflate=True)
        doc.close()
    return [out_name]


OPS = {
    "office2pdf": op_office2pdf,
    "pdf2docx": op_pdf2docx,
    "pdf2xlsx": op_pdf2xlsx,
    "pdf2pptx": op_pdf2pptx,
    "pdf2epub": op_pdf2epub,
    "pdf2svg": op_pdf2svg,
    "epub2pdf": op_epub2pdf,
    "dxf2pdf": op_dxf2pdf,
    "dwg2pdf": op_dwg2pdf,
    "pdf2pdfa": op_pdf2pdfa,
    "compress-max": op_compress_max,
    "protect": op_protect,
    "unlock": op_unlock,
    "repair": op_repair,
}


def main():
    parser = argparse.ArgumentParser(description="PDF Studio Worker")
    parser.add_argument("--op", required=True, help="Operation name or selftest")
    parser.add_argument("--input", required=True, help="Input file path")
    parser.add_argument("--outdir", required=True, help="Output directory")
    parser.add_argument("--opts", default=None, help="Optional JSON options file")
    args = parser.parse_args()

    if args.op == "selftest":
        print(json.dumps(do_selftest(), ensure_ascii=False))
        return 0

    if args.op not in OPS:
        sys.stderr.write(f"ไม่รองรับคำสั่ง: {args.op}\n")
        return 1

    if not os.path.isfile(args.input):
        sys.stderr.write(f"ไม่พบไฟล์อินพุต: {args.input}\n")
        return 1

    os.makedirs(args.outdir, exist_ok=True)
    opts = {}
    if args.opts and os.path.isfile(args.opts):
        with open(args.opts, "r", encoding="utf-8") as f:
            opts = json.load(f) or {}

    try:
        outputs = OPS[args.op](args.input, args.outdir, opts)
        print(json.dumps({"ok": True, "outputs": outputs}, ensure_ascii=False))
        return 0
    except SystemExit:
        raise
    except Exception as exc:
        sys.stderr.write(f"เกิดข้อผิดพลาด ({args.op}): {exc}\n")
        return 1


if __name__ == "__main__":
    sys.exit(main())
