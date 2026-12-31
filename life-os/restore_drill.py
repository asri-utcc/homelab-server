#!/usr/bin/env python3
"""Monthly restore drill (#6): prove the newest backup can actually be restored.

1. Cloud copy of the newest local snapshot exists and has the same size.
2. Decrypt + extract it into a throwaway sandbox (nice/ionice, /home disk).
3. Critical files are present and non-empty; JSON configs parse.
4. Every SQLite DB in the sandbox passes PRAGMA integrity_check.
5. khaidee.pgdump is restored for real into a scratch DB inside khaidee-db,
   table count compared with production, scratch DB dropped.
6. Sandbox deleted, report to Telegram + ~/.gemini/life-os/restore-drill.json.
"""
from __future__ import annotations

import argparse
import json
import shutil
import sqlite3
import subprocess
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import lifeos_common as L  # noqa: E402

LOCAL_DIR = Path('/home/dev/backups/daily')
PASS_FILE = Path('/home/dev/.config/homelab-backup/passphrase')
RCLONE = ['rclone', '--config', '/home/dev/.config/rclone/rclone.conf', '--log-level', 'ERROR']
REMOTE = 'gdrive-pool:homelab-backups/daily/'
SANDBOX_ROOT = Path('/home/dev/.cache/restore-drill')
CRITICAL = [
    'home/dev/projects/lab-dashboard/server.js',
    'home/dev/projects/lab-dashboard/energy-config.json',
    'home/dev/.gemini/MEMORY.md',
    'home/dev/.gemini/personal-vault.db',
    'home/dev/.config/homelab-backup/passphrase',
    'home/dev/.pm2/dump.pm2',
    'home/dev/projects/lab-stack/compose.yaml',
    'home/dev/storage/obsidian/Homelab-Vault',
]
REPORT = L.STATE_DIR / 'restore-drill.json'


def nice(cmd: str) -> list[str]:
    return ['bash', '-c', f'nice -n 15 ionice -c3 {cmd}']


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument('--no-notify', action='store_true')
    ap.add_argument('--keep', action='store_true', help='keep sandbox for inspection')
    args = ap.parse_args()

    t0 = time.time()
    checks: list[tuple[str, bool, str]] = []

    def check(name, ok, detail=''):
        checks.append((name, bool(ok), str(detail)))
        L.log(('OK  ' if ok else 'FAIL'), name, detail)

    snaps = sorted(LOCAL_DIR.glob('homelab-*.tar.zst.gpg'), key=lambda p: p.stat().st_mtime)
    if not snaps:
        check('local snapshot exists', False, str(LOCAL_DIR))
        return finish(checks, None, t0, args)
    snap = snaps[-1]
    age_h = (time.time() - snap.stat().st_mtime) / 3600
    check('newest snapshot fresh (<36h)', age_h < 36, f'{snap.name} · {age_h:.1f}h old')

    rc, out = L.run(RCLONE + ['lsjson', REMOTE + snap.name], timeout=120)
    try:
        remote = json.loads(out)[0]['Size'] if rc == 0 and out.strip().startswith('[') else None
    except (IndexError, KeyError, ValueError):
        remote = None
    check('cloud copy matches size', remote == snap.stat().st_size,
          f'local {snap.stat().st_size} vs cloud {remote}')

    sandbox = SANDBOX_ROOT / snap.stem.split('.')[0]
    shutil.rmtree(SANDBOX_ROOT, ignore_errors=True)
    sandbox.mkdir(parents=True)
    sandbox.chmod(0o700)
    try:
        p = subprocess.run(nice(
            f'gpg --batch --pinentry-mode loopback --passphrase-file {PASS_FILE} -d "{snap}" 2>/dev/null'
            f' | zstd -dq | tar -x --no-same-owner -C "{sandbox}"'), capture_output=True, text=True, timeout=3600)
        files = sum(1 for _ in sandbox.rglob('*'))
        size_mb = sum(f.stat().st_size for f in sandbox.rglob('*') if f.is_file() and not f.is_symlink()) / 1e6
        check('decrypt + extract', p.returncode == 0 and files > 100,
              f'{files:,} entries · {size_mb:,.0f} MB' + (f' · {p.stderr[-200:]}' if p.returncode else ''))

        missing = []
        for rel in CRITICAL:
            f = sandbox / rel
            if not f.exists() or (f.is_file() and f.stat().st_size == 0):
                missing.append(rel)
        check('critical files present', not missing, ', '.join(missing) or f'{len(CRITICAL)} files')

        bad_json = []
        for rel in ('home/dev/projects/lab-dashboard/energy-config.json', 'home/dev/.gemini/settings.json',
                    'home/dev/.gemini/ai-router-config.json'):
            f = sandbox / rel
            if f.exists():
                try:
                    json.loads(f.read_text())
                except ValueError as e:
                    bad_json.append(f'{rel}: {e}')
        check('JSON configs parse', not bad_json, '; '.join(bad_json))

        dbs = [f for f in sandbox.rglob('*.db') if f.is_file() and f.stat().st_size > 0][:60]
        bad = []
        for db in dbs:
            try:
                c = sqlite3.connect(f'file:{db}?mode=ro', uri=True)
                r = c.execute('PRAGMA integrity_check').fetchone()[0]
                c.close()
                if r != 'ok':
                    bad.append(f'{db.relative_to(sandbox)}: {r[:80]}')
            except sqlite3.DatabaseError as e:
                if 'not a database' in str(e):
                    continue  # non-sqlite *.db (e.g. bolt/level files)
                bad.append(f'{db.relative_to(sandbox)}: {e}')
        check('SQLite integrity_check', not bad, (f'{len(dbs)} DBs clean' if not bad else '; '.join(bad[:4])))

        vault = sandbox / 'home/dev/.gemini/personal-vault.db'
        if vault.exists():
            try:
                c = sqlite3.connect(f'file:{vault}?mode=ro', uri=True)
                n = {t: c.execute(f'SELECT count(*) FROM {t}').fetchone()[0]
                     for t in ('health_samples', 'map_trips', 'phone_telemetry')}
                c.close()
                check('personal-vault rows readable', all(v > 0 for v in n.values()),
                      ' · '.join(f'{k}={v:,}' for k, v in n.items()))
            except sqlite3.DatabaseError as e:
                check('personal-vault rows readable', False, e)

        dumps = list(sandbox.rglob('khaidee.pgdump'))
        if dumps:
            check(*pg_restore_drill(dumps[0]))
        else:
            check('khaidee pg_restore', False, 'khaidee.pgdump missing from archive')
    finally:
        if not args.keep:
            shutil.rmtree(SANDBOX_ROOT, ignore_errors=True)
    return finish(checks, snap, t0, args)


def pg_restore_drill(dump: Path) -> tuple[str, bool, str]:
    name = 'khaidee'
    db = 'restore_drill_tmp'
    psql = ['docker', 'exec', '-i', 'khaidee-db', 'psql', '-U', 'postgres', '-tAc']
    subprocess.run(psql + [f'DROP DATABASE IF EXISTS {db}'], capture_output=True, timeout=60)
    r = subprocess.run(psql + [f'CREATE DATABASE {db}'], capture_output=True, text=True, timeout=60)
    if r.returncode:
        return 'khaidee pg_restore', False, r.stderr[-200:]
    try:
        with dump.open('rb') as fh:
            r = subprocess.run(['docker', 'exec', '-i', 'khaidee-db', 'pg_restore', '-U', 'postgres', '-d', db,
                                '--no-owner', '--exit-on-error'], stdin=fh, capture_output=True, text=True,
                               timeout=900)
        q = "SELECT count(*) FROM information_schema.tables WHERE table_schema NOT IN ('pg_catalog','information_schema')"
        got = subprocess.run(['docker', 'exec', 'khaidee-db', 'psql', '-U', 'postgres', '-d', db, '-tAc', q],
                             capture_output=True, text=True, timeout=60).stdout.strip()
        prod = subprocess.run(['docker', 'exec', 'khaidee-db', 'psql', '-U', 'postgres', '-d', name, '-tAc', q],
                              capture_output=True, text=True, timeout=60).stdout.strip()
        ok = r.returncode == 0 and got and got == prod
        return 'khaidee pg_restore (real)', ok, f'{got} tables restored vs {prod} live' + (
            f' · {r.stderr[-160:]}' if r.returncode else '')
    finally:
        subprocess.run(psql + [f'DROP DATABASE IF EXISTS {db}'], capture_output=True, timeout=60)


def finish(checks, snap, t0, args) -> int:
    ok = all(c[1] for c in checks)
    rep = {'at': L.now().isoformat(), 'ok': ok, 'snapshot': snap.name if snap else None,
           'seconds': round(time.time() - t0), 'checks': [{'name': n, 'ok': o, 'detail': d} for n, o, d in checks]}
    REPORT.write_text(json.dumps(rep, ensure_ascii=False, indent=1))
    lines = [f"{'🟢' if ok else '🔴'} <b>Restore drill {'ผ่าน' if ok else 'ไม่ผ่าน'}</b> · "
             f"{L.esc(rep['snapshot'])} · {rep['seconds']}s"]
    lines += [f"{'✅' if o else '❌'} {L.esc(n)} — <i>{L.esc(d[:160])}</i>" for n, o, d in checks]
    if not args.no_notify:
        L.notify('\n'.join(lines))
    print('\n'.join(lines))
    return 0 if ok else 1


if __name__ == '__main__':
    raise SystemExit(main())
