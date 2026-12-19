#!/usr/bin/env bash
# backup-personal-vault.sh — Atomic SQLite snapshot + AES-256-CBC (PBKDF2) encrypted daily backup
# Backs up personal-vault.db, voice-call schedules/policy, and MEMORY.md
# Local retention: 14 days · Google Drive (/mnt/gdrive) retention: 30 days

set -euo pipefail

GEMINI_DIR="/home/dev/.gemini"
BACKUP_DIR="${GEMINI_DIR}/backups/personal-vault"
KEY_DIR="/home/dev/.config/lab-backup"
KEY_FILE="${KEY_DIR}/vault-backup.key"
GDRIVE_DIR="/mnt/gdrive/Homelab-Backups/personal-vault"
STATUS_FILE="${BACKUP_DIR}/last-status.json"

mkdir -p "${BACKUP_DIR}" "${KEY_DIR}"
chmod 700 "${KEY_DIR}"

if [ ! -f "${KEY_FILE}" ]; then
    openssl rand -base64 32 > "${KEY_FILE}"
    chmod 600 "${KEY_FILE}"
fi

TS_STAMP="$(TZ=Asia/Bangkok date +%Y%m%d-%H%M%S)"
TS_HUMAN="$(TZ=Asia/Bangkok date '+%Y-%m-%d %H:%M:%S +07')"
TMP_DIR="$(mktemp -d /tmp/homelab-vault-bk-XXXXXX)"
ARCHIVE_TGZ="$(mktemp /tmp/homelab-vault-arc-XXXXXX.tar.gz)"
cleanup() { rm -rf "${TMP_DIR}" "${ARCHIVE_TGZ}"; }
trap cleanup EXIT

# 1) Atomic crash-safe SQLite snapshot via Node.js 24 node:sqlite VACUUM INTO
if [ -f "${GEMINI_DIR}/personal-vault.db" ]; then
    timeout 30 node - "${GEMINI_DIR}/personal-vault.db" "${TMP_DIR}/personal-vault.db" << 'NODE_EOF'
const { DatabaseSync } = require("node:sqlite");
const src = process.argv[2];
const dst = process.argv[3];
const db = new DatabaseSync(src, { readOnly: true });
const esc = dst.replace(/'/g, "''");
db.exec(`VACUUM INTO '${esc}'`);
db.close();
NODE_EOF
fi

# 2) Include voice-call schedules, policy & long-term memory
mkdir -p "${TMP_DIR}/voice-call"
for f in schedules.json policy.json; do
    if [ -f "${GEMINI_DIR}/voice-call/${f}" ]; then
        cp -a "${GEMINI_DIR}/voice-call/${f}" "${TMP_DIR}/voice-call/${f}"
    fi
done
if [ -f "${GEMINI_DIR}/MEMORY.md" ]; then
    cp -a "${GEMINI_DIR}/MEMORY.md" "${TMP_DIR}/MEMORY.md"
fi

# 3) Archive + Encrypt with AES-256-CBC PBKDF2
ENC_NAME="personal-vault-${TS_STAMP}.tar.gz.enc"
ENC_PATH="${BACKUP_DIR}/${ENC_NAME}"

tar -czf "${ARCHIVE_TGZ}" -C "${TMP_DIR}" .
openssl enc -aes-256-cbc -pbkdf2 -iter 200000 -salt \
    -in "${ARCHIVE_TGZ}" -out "${ENC_PATH}" -pass "file:${KEY_FILE}"
chmod 600 "${ENC_PATH}"

# 4) Verify decryptability immediately
VERIFY_COUNT="$(openssl enc -d -aes-256-cbc -pbkdf2 -iter 200000 -in "${ENC_PATH}" -pass "file:${KEY_FILE}" | tar -tzf - | wc -l)"
if [ "${VERIFY_COUNT}" -lt 1 ]; then
    echo "ERROR: backup verification failed" >&2
    exit 1
fi

SIZE_BYTES="$(stat -c%s "${ENC_PATH}")"
SIZE_HUMAN="$(du -h "${ENC_PATH}" | awk '{print $1}')"

# 5) Copy encrypted archive to Google Drive mount if healthy
GDRIVE_COPIED="false"
if mountpoint -q /mnt/gdrive 2>/dev/null || [ -d /mnt/gdrive ]; then
    if mkdir -p "${GDRIVE_DIR}" 2>/dev/null && cp -f "${ENC_PATH}" "${GDRIVE_DIR}/${ENC_NAME}" 2>/dev/null; then
        GDRIVE_COPIED="true"
        find "${GDRIVE_DIR}" -maxdepth 1 -name 'personal-vault-*.tar.gz.enc' -mtime +30 -delete 2>/dev/null || true
    fi
fi

# 6) Prune local backups older than 14 days
find "${BACKUP_DIR}" -maxdepth 1 -name 'personal-vault-*.tar.gz.enc' -mtime +14 -delete 2>/dev/null || true

# 7) Write status JSON for /health dashboard & API
node -e '
    const fs = require("fs");
    const status = {
        ok: true,
        timestamp: process.argv[1],
        ts: Date.now(),
        fileName: process.argv[2],
        path: process.argv[3],
        sizeBytes: Number(process.argv[4]),
        sizeHuman: process.argv[5],
        verifiedFiles: Number(process.argv[6]),
        cipher: "AES-256-CBC-PBKDF2",
        gdriveCopied: process.argv[7] === "true"
    };
    fs.writeFileSync(process.argv[8], JSON.stringify(status, null, 2), { mode: 0o600 });
    console.log(JSON.stringify(status));
' "${TS_HUMAN}" "${ENC_NAME}" "${ENC_PATH}" "${SIZE_BYTES}" "${SIZE_HUMAN}" "${VERIFY_COUNT}" "${GDRIVE_COPIED}" "${STATUS_FILE}"
