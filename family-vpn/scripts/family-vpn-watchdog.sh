#!/usr/bin/env bash
# family-vpn-watchdog.sh — Phase A reliability watchdog & rolling local config snapshot.
#   1. Checks http://127.0.0.1:8112/vpn/healthz (ok, firewall, dns). Restarts PM2 family-vpn if unhealthy.
#   2. Saves a daily mode-0600 local snapshot of ~/.config/family-vpn/{config,state}.json (7-day rolling)
#      as an instant local safety net alongside homelab-backup.sh's encrypted Google Drive backup.
set -euo pipefail

# Ensure cron finds pm2/node/local binaries reliably
export PATH="/home/dev/.gemini/bin:/home/dev/.local/bin:/home/dev/.local/pm2/node_modules/.bin:/usr/local/bin:/usr/bin:/bin"
PM2_BIN="$(command -v pm2 || echo /home/dev/.gemini/bin/pm2)"

HEALTH_URL="http://127.0.0.1:8112/vpn/healthz"
CONF_DIR="/home/dev/.config/family-vpn"
BAK_DIR="$CONF_DIR/backups"
NOTIFY="/home/dev/projects/notify-telegram.py"
STATE_FILE="/tmp/family-vpn-watchdog.state"

# 1. Daily local rolling snapshot (mode 0600)
TODAY=$(date +%F)
mkdir -p "$BAK_DIR"
chmod 700 "$BAK_DIR"
SNAP="$BAK_DIR/fv-$TODAY.tgz"
if [[ ! -f "$SNAP" && -f "$CONF_DIR/config.json" && -f "$CONF_DIR/state.json" ]]; then
  umask 077
  tar -czf "$SNAP.tmp" -C "$CONF_DIR" config.json state.json $( [[ -f "$CONF_DIR/metrics.json" ]] && echo metrics.json )
  mv "$SNAP.tmp" "$SNAP"
  chmod 600 "$SNAP"
  ls -1t "$BAK_DIR"/fv-*.tgz 2>/dev/null | tail -n +8 | xargs -r rm -f
fi

# 2. Health check
check_health() {
  local resp
  resp=$(curl -fsS --max-time 6 "$HEALTH_URL" 2>/dev/null || echo "")
  [[ -n "$resp" ]] || return 1
  python3 -c '
import json, sys
try:
    j = json.loads(sys.argv[1])
    ok = bool(j.get("ok")) and bool(j.get("dns")) and (j.get("firewall") is not False)
    sys.exit(0 if ok else 1)
except Exception:
    sys.exit(1)
' "$resp"
}

if check_health; then
  if [[ -f "$STATE_FILE" ]]; then
    rm -f "$STATE_FILE"
    python3 "$NOTIFY" "🟢 <b>Family VPN Watchdog</b>: ระบบกลับมาปกติแล้ว (HTTP + Firewall + DNS OK)" >/dev/null 2>&1 || true
  fi
  exit 0
fi

# Unhealthy -> attempt one clean restart via PM2
"$PM2_BIN" restart family-vpn >/dev/null 2>&1 || true
sleep 6

if check_health; then
  python3 "$NOTIFY" "🟡 <b>Family VPN Watchdog</b>: ตรวจพบระบบค้าง/ไม่ตอบ จึงรีสตาร์ต <code>family-vpn</code> ให้แล้ว — กลับมาปกติ" >/dev/null 2>&1 || true
  rm -f "$STATE_FILE"
  exit 0
fi

# Still unhealthy -> alert once per hour
NOW=$(date +%s)
LAST=$(cat "$STATE_FILE" 2>/dev/null || echo 0)
if (( NOW - LAST > 3600 )); then
  echo "$NOW" > "$STATE_FILE"
  RESP=$(curl -sS --max-time 4 "$HEALTH_URL" 2>&1 | head -c 220 || true)
  python3 "$NOTIFY" "🔴 <b>Family VPN Watchdog ALERT</b>: รีสตาร์ตแล้วยังไม่ผ่าน healthz!
<code>${RESP}</code>" >/dev/null 2>&1 || true
fi
exit 1
