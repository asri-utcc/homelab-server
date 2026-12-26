#!/usr/bin/env bash
# homelab-backup.sh — daily disaster-recovery backup of homelab config + state.
#
# 1. Builds an encrypted snapshot (tar | zstd | gpg AES256) of everything needed
#    to rebuild the server: lab-dashboard (not a git repo!), lab-stack configs,
#    bot/iot/gateway state, ~/.gemini state (MEMORY, registry, router), Obsidian
#    vault, crontab, PM2 dump, rclone/lab-browser auth, Claude settings/memory.
#    Big regenerable data (outputs, models, venvs, node_modules, HA DB) is skipped.
# 2. Keeps KEEP_LOCAL snapshots in /home/dev/backups/daily.
# 3. Uploads the snapshot + newest Home Assistant automatic backup to
#    gdrive-pool:homelab-backups/ and prunes cloud copies older than KEEP_CLOUD_DAYS.
# 4. Telegram alert on failure (and a short OK line with --notify-ok).
#
# Passphrase: ~/.config/homelab-backup/passphrase (chmod 600). Keep a copy OFF
# this server (password manager) or the cloud copies cannot be restored.
# Restore:  gpg -d homelab-*.tar.zst.gpg | zstd -d | tar -x -C /
set -euo pipefail

KEEP_LOCAL=${KEEP_LOCAL:-7}
KEEP_CLOUD_DAYS=${KEEP_CLOUD_DAYS:-30}
LOCAL_DIR=/home/dev/backups/daily
REMOTE=${BACKUP_REMOTE:-gdrive-pool:homelab-backups}
PASS_FILE=/home/dev/.config/homelab-backup/passphrase
RCLONE_CONF=/home/dev/.config/rclone/rclone.conf
NOTIFY=/home/dev/projects/notify-telegram.py
HA_BACKUPS=/home/dev/projects/lab-stack/homeassistant/config/backups

NOTIFY_OK=0; NO_UPLOAD=0
for a in "$@"; do
  case "$a" in
    --notify-ok) NOTIFY_OK=1 ;;
    --no-upload) NO_UPLOAD=1 ;;
    *) echo "usage: $0 [--notify-ok] [--no-upload]" >&2; exit 2 ;;
  esac
done

log() { echo "[$(date '+%F %T')] $*"; }
fail() {
  log "FAIL: $*"
  python3 "$NOTIFY" "🔴 <b>Homelab backup FAILED</b>
$*" >/dev/null 2>&1 || true
  exit 1
}
trap 'fail "line $LINENO exited with status $?"' ERR

# Be gentle with production services.
renice -n 15 $$ >/dev/null 2>&1 || true
ionice -c3 -p $$ >/dev/null 2>&1 || true

mkdir -p "$LOCAL_DIR" "$(dirname "$PASS_FILE")"
chmod 700 "$LOCAL_DIR" "$(dirname "$PASS_FILE")"
if [[ ! -s "$PASS_FILE" ]]; then
  umask 077
  openssl rand -base64 33 > "$PASS_FILE"
  log "generated new passphrase at $PASS_FILE — copy it off-server!"
fi

STAMP=$(date +%Y%m%d-%H%M)
OUT="$LOCAL_DIR/homelab-$STAMP.tar.zst.gpg"
STAGE=$(mktemp -d /tmp/homelab-backup.XXXXXX)
trap 'rm -rf "$STAGE"' EXIT

# Volatile state that tar can't snapshot directly.
crontab -l > "$STAGE/crontab.txt" 2>/dev/null || true
pm2 save --force >/dev/null 2>&1 || true
dpkg --get-selections > "$STAGE/dpkg-selections.txt" 2>/dev/null || true
sqlite_snap() {  # consistent copy of a live sqlite DB
  [[ -f "$1" ]] && command -v sqlite3 >/dev/null && sqlite3 "$1" ".backup '$STAGE/$(basename "$1")'" || true
}
sqlite_snap /home/dev/.gemini/antigravity-cli/conversation_summaries.db
# Mizan POS (khaidee) Postgres — logical dump (restore: pg_restore -d khaidee --clean).
docker exec khaidee-db pg_dump -U postgres -Fc khaidee > "$STAGE/khaidee.pgdump" 2>/dev/null \
  || { rm -f "$STAGE/khaidee.pgdump"; log "WARN khaidee pg_dump failed"; }

H=/home/dev
PATHS=(
  "$H/projects/lab-dashboard"
  "$H/projects/lab-stack"
  "$H/projects/iot-dashboard"
  "$H/projects/OnePercentBotTrade"
  "$H/projects/api-gateway"
  "$H/projects/stt-service"
  "$H/projects/homelab-agent"
  "$H/projects/homelab-server/gemini-web-mcp"
  "$H/projects/khaidee"
  "$H/.gemini"
  "$H/storage/obsidian/Homelab-Vault"
  "$H/.pm2/dump.pm2"
  "$H/.config"
  "$H/.local/bin"
  "$H/.local/share/lab-browser"
  "$H/.claude/settings.json"
  "$H/.claude/CLAUDE.md"
  "$H/.claude/skills"
  "$H/.claude/projects"
  "$H/.ssh"
  "$STAGE"
)
# Loose top-level scripts/configs in ~/projects (secrets included — archive is encrypted).
while IFS= read -r f; do PATHS+=("$f"); done < <(find "$H/projects" -maxdepth 1 -type f \
  ! -name 'core.*' ! -name '*.bak*' ! -name '-o' | sort)
EXISTING=(); for p in "${PATHS[@]}"; do [[ -e "$p" ]] && EXISTING+=("$p"); done

EXCLUDES=(
  --exclude=node_modules --exclude=.git --exclude=__pycache__ --exclude=.venv --exclude=venv
  --exclude='core.[0-9]*' --exclude='*.tmp' --exclude=.cache --exclude=cache
  --exclude="$H/.gemini/outputs" --exclude="$H/.gemini/agent-hub" --exclude="$H/.gemini/backups"
  --exclude="$H/.gemini/uploads" --exclude="$H/.gemini/work-vtut" --exclude="$H/.gemini/tmp"
  --exclude="$H/.gemini/router-tmp" --exclude="$H/.gemini/audit"
  --exclude="$H/.gemini/antigravity-cli/conversations" --exclude="$H/.gemini/antigravity-cli/log"
  --exclude="$H/.gemini/antigravity-cli/brain" --exclude="$H/.gemini/antigravity-cli/conversation_summaries.db"
  --exclude="$H/projects/lab-stack/homeassistant/config/backups"
  --exclude="$H/projects/lab-stack/homeassistant/config/db-backup-*"
  --exclude="$H/projects/lab-stack/homeassistant/config/home-assistant_v2.db*"
  --exclude="$H/projects/lab-stack/homeassistant/media"
  --exclude="$H/projects/stt-service/models" --exclude="$H/projects/stt-service/voices"
  --exclude="$H/projects/OnePercentBotTrade/logs"
  --exclude="$H/.config/google-chrome" --exclude="$H/.config/chromium"
  # reinstallable binaries + chat transcripts (memory/ dirs are kept)
  --exclude="$H/.local/bin/agy" --exclude="$H/.local/bin/uv" --exclude="$H/.local/bin/uvx"
  --exclude="$H/.gemini/antigravity-cli/bin" --exclude="$H/.claude/projects/*/*.jsonl"
  --exclude="$H/.claude/projects/*/*/subagents"
)

log "creating $OUT (${#EXISTING[@]} paths)"
umask 077
# tar exit 1 = "file changed as we read it" (live logs) — acceptable; >1 is fatal.
set +e
tar --create --warning=no-file-changed --warning=no-file-removed --ignore-failed-read \
    "${EXCLUDES[@]}" --absolute-names -f - "${EXISTING[@]}" 2>"$STAGE/tar.err" \
  | zstd -q -T2 -10 \
  | gpg --batch --yes --pinentry-mode loopback --passphrase-file "$PASS_FILE" \
        --symmetric --cipher-algo AES256 -o "$OUT"
rc=("${PIPESTATUS[@]}")
set -e
if (( rc[0] > 1 || rc[1] != 0 || rc[2] != 0 )); then
  fail "archive pipeline status tar=${rc[0]} zstd=${rc[1]} gpg=${rc[2]}: $(tail -3 "$STAGE/tar.err")"
fi
SIZE=$(du -h "$OUT" | cut -f1)
# Verify the archive decrypts and lists cleanly before trusting it.
gpg --batch --pinentry-mode loopback --passphrase-file "$PASS_FILE" -d "$OUT" 2>/dev/null \
  | zstd -dq | tar -t >/dev/null || fail "verification of $OUT failed"
log "archive OK ($SIZE, verified)"

# Local rotation.
ls -1t "$LOCAL_DIR"/homelab-*.tar.zst.gpg 2>/dev/null | tail -n +$((KEEP_LOCAL + 1)) | xargs -r rm -f

CLOUD="skipped"
if (( ! NO_UPLOAD )); then
  RC=(rclone --config "$RCLONE_CONF" --log-level ERROR --retries 5 --low-level-retries 10)
  "${RC[@]}" copy "$OUT" "$REMOTE/daily/" || fail "rclone upload of $(basename "$OUT") failed"
  HA_LATEST=$(ls -1t "$HA_BACKUPS"/*.tar 2>/dev/null | head -1 || true)
  if [[ -n "$HA_LATEST" ]]; then
    "${RC[@]}" copy "$HA_LATEST" "$REMOTE/homeassistant/" || fail "rclone upload of HA backup failed"
  fi
  "${RC[@]}" delete --min-age "${KEEP_CLOUD_DAYS}d" "$REMOTE/daily/" || true
  "${RC[@]}" delete --min-age "${KEEP_CLOUD_DAYS}d" "$REMOTE/homeassistant/" || true
  CLOUD="$REMOTE"
fi

log "done: $OUT -> $CLOUD"
if (( NOTIFY_OK )); then
  python3 "$NOTIFY" "🟢 <b>Homelab backup OK</b> · $SIZE · local ${KEEP_LOCAL} · cloud ${CLOUD}" >/dev/null 2>&1 || true
fi
