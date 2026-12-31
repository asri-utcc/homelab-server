#!/usr/bin/env python3
"""Nightly integrity canary (#7) — catch RAM bit flips before they crash services.

* `dpkg -V` (md5 of every packaged file) — alerts only on NEW mismatches versus the
  accepted baseline (intentional edits like cockpit login.html stay quiet).
* sha256 of ELF binaries in ~/.local/bin + PM2 node + key node_modules JSON, compared
  against the last run; for any mismatch the file is re-read with O_DIRECT so we can
  tell "page cache flipped" (RAM) from "disk changed" (update / corruption).
* kernel log scan for MCE / EDAC / ext4 checksum errors since the last run.

`--accept` records the current state as the new baseline (after you fixed or approved it).
"""
from __future__ import annotations

import argparse
import hashlib
import json
import mmap
import os
import subprocess
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import lifeos_common as L  # noqa: E402

STATE = L.STATE_DIR / 'integrity-baseline.json'
REPORT = L.STATE_DIR / 'integrity-last.json'
WATCH_GLOBS = [
    ('/home/dev/.local/bin', '*'),
    ('/home/dev/.local/share/lab-browser/bin', '*'),
]
WATCH_FILES = ['/usr/bin/node', '/usr/bin/python3', '/usr/bin/ffmpeg', '/usr/bin/dockerd', '/usr/sbin/tailscaled',
               '/home/dev/projects/OnePercentBotTrade/node_modules/tr46/lib/mappingTable.json']
KERNEL_PAT = r'mce:|machine check|EDAC|checksum invalid|corrupt extent|I/O error|EXT4-fs error|segfault'


def is_elf(p: Path) -> bool:
    try:
        with p.open('rb') as f:
            return f.read(4) == b'\x7fELF'
    except OSError:
        return False


def sha(p: Path) -> str:
    h = hashlib.sha256()
    with p.open('rb') as f:
        for b in iter(lambda: f.read(1 << 20), b''):
            h.update(b)
    return h.hexdigest()


def sha_direct(p: Path) -> str | None:
    """Hash bypassing the page cache (O_DIRECT, aligned buffer)."""
    try:
        fd = os.open(p, os.O_RDONLY | os.O_DIRECT)
    except OSError:
        return None
    h = hashlib.sha256()
    buf = mmap.mmap(-1, 1 << 20)
    size = p.stat().st_size
    try:
        done = 0
        while done < size:
            n = os.readv(fd, [buf])
            if n <= 0:
                break
            h.update(buf[:min(n, size - done)])
            done += n
    finally:
        os.close(fd)
        buf.close()
    return h.hexdigest()


def watched() -> list[Path]:
    out = []
    for d, g in WATCH_GLOBS:
        for p in sorted(Path(d).glob(g)):
            rp = p.resolve()
            if rp.is_file() and (is_elf(rp) or rp.suffix in ('.js', '.json')) and rp.stat().st_size < 400e6:
                out.append(rp)
    out += [Path(f) for f in WATCH_FILES if Path(f).is_file()]
    return sorted(set(out))


def dpkg_verify() -> list[str]:
    p = subprocess.run(['nice', '-n', '15', 'ionice', '-c3', 'dpkg', '-V'], capture_output=True, text=True,
                       timeout=1800)
    lines = []
    for ln in p.stdout.splitlines():
        if 'Permission denied' in ln:
            continue
        flags = ln[:9]
        # only content (md5 '5') mismatches of non-config files matter for bit flips
        if len(ln) > 12 and flags[2] == '5' and ln[10] != 'c':
            lines.append(ln[12:].strip())
    return lines


def kernel_errors(since: str | None) -> list[str]:
    # dev can't read the kernel ring buffer; passwordless sudo -n is available on homelab
    cmd = ['sudo', '-n', 'journalctl', '-k', '-q', '--no-pager', '-o', 'short-iso', '--grep', KERNEL_PAT]
    cmd += ['--since', since] if since else ['--since', '-1d']
    rc, out = L.run(cmd, timeout=120)
    if rc not in (0, 1):  # 1 = no matches
        return [f'kernel log unreadable (rc={rc}): {out[:120]}']
    return [ln for ln in out.splitlines() if ln and not ln.startswith('-- ')][-20:]


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument('--accept', action='store_true', help='accept current state as baseline')
    ap.add_argument('--no-notify', action='store_true')
    ap.add_argument('--skip-dpkg', action='store_true')
    args = ap.parse_args()

    base = json.loads(STATE.read_text()) if STATE.exists() else {}
    first_run = not base
    findings: list[str] = []

    dpkg = [] if args.skip_dpkg else dpkg_verify()
    known = set(base.get('dpkg', []))
    new_dpkg = [f for f in dpkg if f not in known]
    for f in new_dpkg:
        findings.append(f'📦 dpkg md5 mismatch: <code>{L.esc(f)}</code>')

    hashes = {}
    prev = base.get('files', {})
    for p in watched():
        try:
            st = p.stat()
            h = sha(p)
        except OSError:
            continue
        hashes[str(p)] = {'sha': h, 'mtime': int(st.st_mtime), 'size': st.st_size}
        old = prev.get(str(p))
        if old and old['sha'] != h:
            if old['mtime'] == int(st.st_mtime) and old['size'] == st.st_size:
                d = sha_direct(p)
                where = ('page cache only → RAM flip (evict/swap file)' if d == old['sha']
                         else 'on disk with same mtime → corruption')
                findings.append(f'🧬 <code>{L.esc(p)}</code> changed without mtime change — {where}')
            # changed mtime/size = legit update; silently re-baselined

    kern = kernel_errors(base.get('kernel_since'))
    for ln in kern:
        findings.append(f'🧯 kernel: <code>{L.esc(ln[:180])}</code>')

    # dpkg mismatches stay alerting every night until explicitly accepted
    accepted = sorted(set(dpkg)) if (args.accept or first_run) and not args.skip_dpkg else sorted(known)
    new_base = {'dpkg': accepted, 'files': hashes, 'kernel_since': L.now().strftime('%Y-%m-%d %H:%M:%S')}
    STATE.write_text(json.dumps(new_base, indent=1))
    rep = {'at': L.now().isoformat(), 'first_run': first_run, 'dpkg_total': len(dpkg), 'files': len(hashes),
           'findings': findings}
    REPORT.write_text(json.dumps(rep, ensure_ascii=False, indent=1))

    if first_run or args.accept:
        msg = (f'🧪 <b>Integrity canary baseline</b> · dpkg mismatches accepted {len(dpkg)} · '
               f'watching {len(hashes)} binaries')
    elif findings:
        msg = ('🚨 <b>Integrity canary: พบไฟล์เพี้ยน</b>\n' + '\n'.join(findings[:25]) +
               '\n\nดู runbook: dd iflag=direct เทียบ, apt-get download + dpkg-deb -x แล้ว install+mv. '
               'ยอมรับสถานะใหม่: <code>lifeos canary --accept</code>')
    else:
        msg = None
    print(msg or f'canary clean · dpkg {len(accepted)} known · {len(hashes)} files')
    if msg and not args.no_notify:
        L.notify(msg)
    return 1 if findings and not (first_run or args.accept) else 0


if __name__ == '__main__':
    raise SystemExit(main())
