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


def op_office2pdf(inp, outdir, opts):
    soffice = find_soffice()
    if not soffice:
        raise RuntimeError("ไม่พบ LibreOffice (soffice) บนเครื่องลูกข่ายสำหรับแปลง Office เป็น PDF")
    cmd = [soffice, "--headless", "--convert-to", "pdf", "--outdir", outdir, inp]
    proc = subprocess.run(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
    if proc.returncode != 0:
        raise RuntimeError(f"LibreOffice แปลงไฟล์ไม่สำเร็จ: {proc.stderr.strip() or proc.stdout.strip()}")
    stem = os.path.splitext(os.path.basename(inp))[0]
    expected = os.path.join(outdir, stem + ".pdf")
    if not os.path.isfile(expected):
        pdfs = [f for f in os.listdir(outdir) if f.lower().endswith(".pdf")]
        if not pdfs:
            raise RuntimeError("ไม่พบไฟล์ PDF หลังแปลงด้วย LibreOffice")
        return [pdfs[0]]
    return [os.path.basename(expected)]


def op_pdf2docx(inp, outdir, opts):
    from pdf2docx import Converter

    stem = os.path.splitext(os.path.basename(inp))[0]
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

    stem = os.path.splitext(os.path.basename(inp))[0]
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

    stem = os.path.splitext(os.path.basename(inp))[0]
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

    stem = os.path.splitext(os.path.basename(inp))[0]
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

    stem = os.path.splitext(os.path.basename(inp))[0]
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
    stem = os.path.splitext(os.path.basename(inp))[0]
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

    stem = os.path.splitext(os.path.basename(inp))[0]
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
    gs = find_ghostscript()
    if not gs:
        sys.stderr.write("ไม่พบ Ghostscript (gs/gswin64c) สำหรับแปลงไฟล์เป็น PDF/A\n")
        sys.exit(2)
    stem = os.path.splitext(os.path.basename(inp))[0]
    out_name = f"{stem}_pdfa.pdf"
    out_path = os.path.join(outdir, out_name)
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
    if proc.returncode != 0:
        raise RuntimeError(f"Ghostscript PDF/A ล้มเหลว: {proc.stderr.strip()}")
    return [out_name]


def op_compress_max(inp, outdir, opts):
    level = str((opts or {}).get("level") or "ebook").strip().lower()
    if level not in ("screen", "ebook", "printer"):
        level = "ebook"
    stem = os.path.splitext(os.path.basename(inp))[0]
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

    doc = fitz.open(inp)
    doc.save(out_path, garbage=4, deflate=True, clean=True)
    doc.close()
    return [out_name]


def op_protect(inp, outdir, opts):
    import pikepdf

    opts = opts or {}
    user_pw = str(opts.get("userPassword") or "")
    owner_pw = str(opts.get("ownerPassword") or user_pw)
    if not user_pw and not owner_pw:
        raise ValueError("ต้องระบุรหัสผ่าน (userPassword หรือ ownerPassword)")

    stem = os.path.splitext(os.path.basename(inp))[0]
    out_name = f"{stem}_protected.pdf"
    out_path = os.path.join(outdir, out_name)

    with pikepdf.open(inp) as pdf:
        pdf.save(out_path, encryption=pikepdf.Encryption(user=user_pw, owner=owner_pw, R=6))
    return [out_name]


def op_unlock(inp, outdir, opts):
    import pikepdf

    opts = opts or {}
    pw = str(opts.get("password") or "")
    stem = os.path.splitext(os.path.basename(inp))[0]
    out_name = f"{stem}_unlocked.pdf"
    out_path = os.path.join(outdir, out_name)

    with pikepdf.open(inp, password=pw) as pdf:
        pdf.save(out_path)
    return [out_name]


def op_repair(inp, outdir, opts):
    import pikepdf

    stem = os.path.splitext(os.path.basename(inp))[0]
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
