#!/usr/bin/env bash
set -u

get_pm2_info() {
  timeout 10 pm2 jlist 2>/dev/null | node -e '
    let d = "";
    process.stdin.on("data", c => d += c);
    process.stdin.on("end", () => {
      try {
        const list = JSON.parse(d);
        const app = list.find(x => x.name === "lab-dashboard");
        if (!app) { console.log("0 unknown"); process.exit(0); }
        console.log((app.pid || 0) + " " + (app.pm2_env && app.pm2_env.status || "unknown"));
      } catch (e) { console.log("0 error"); }
    });
  '
}

read -r INITIAL_PID INITIAL_STATUS <<< "$(get_pm2_info)"
echo "[$(date -Iseconds)] Initial lab-dashboard pid=${INITIAL_PID} status=${INITIAL_STATUS}"

MAX_ITER=180
ITER=0
NEW_PID="$INITIAL_PID"
NEW_STATUS="$INITIAL_STATUS"

while [ "$ITER" -lt "$MAX_ITER" ]; do
  sleep 15
  ITER=$((ITER + 1))
  read -r NEW_PID NEW_STATUS <<< "$(get_pm2_info)"
  if [ "$NEW_PID" != "$INITIAL_PID" ] && [ "$NEW_PID" != "0" ] && [ "$NEW_STATUS" = "online" ]; then
    echo "[$(date -Iseconds)] Restart detected: pid=${NEW_PID} status=${NEW_STATUS}"
    break
  fi
done

if [ "$NEW_PID" = "$INITIAL_PID" ] || [ "$NEW_STATUS" != "online" ]; then
  echo "[$(date -Iseconds)] Timeout waiting for lab-dashboard restart (pid=${NEW_PID}, status=${NEW_STATUS})"
  timeout 20 python3 /home/dev/projects/notify-telegram.py "❌ <b>PDF Studio Post-Restart Check</b>: Timeout 45 นาที lab-dashboard ยังไม่ restart (pid=${NEW_PID}, status=${NEW_STATUS})" || true
  exit 1
fi

sleep 2

# 1. curl -I /pdf -> 200
CODE_PDF=$(timeout 15 curl -sS -o /dev/null -w "%{http_code}" -I http://127.0.0.1:8090/pdf || echo "000")
[ "$CODE_PDF" = "200" ] && R_PDF="✅" || R_PDF="❌"

# 2. Content-Type /vendor/pdf-studio/pdfjs/pdf.min.mjs -> text/javascript
CT_MJS=$(timeout 15 curl -sS -I http://127.0.0.1:8090/vendor/pdf-studio/pdfjs/pdf.min.mjs | grep -i '^content-type:' | tr -d '\r' || true)
echo "$CT_MJS" | grep -qi 'text/javascript' && R_MJS="✅" || R_MJS="❌"

# 3. Content-Type /vendor/pdf-studio/tesseract/core/tesseract-core-lstm.wasm -> application/wasm
CT_WASM=$(timeout 15 curl -sS -I http://127.0.0.1:8090/vendor/pdf-studio/tesseract/core/tesseract-core-lstm.wasm | grep -i '^content-type:' | tr -d '\r' || true)
echo "$CT_WASM" | grep -qi 'application/wasm' && R_WASM="✅" || R_WASM="❌"

# 4. GET /api/pdf-studio/capabilities -> 200 or 503 NO_NODE (not 404)
CAP_OUT=$(timeout 15 curl -sS -w "\n%{http_code}" http://127.0.0.1:8090/api/pdf-studio/capabilities || echo -e "\n000")
CAP_CODE=$(echo "$CAP_OUT" | tail -n1)
CAP_BODY=$(echo "$CAP_OUT" | sed '$d')
if [ "$CAP_CODE" = "200" ]; then
  R_CAP="✅"
elif [ "$CAP_CODE" = "503" ] && echo "$CAP_BODY" | grep -q 'NO_NODE'; then
  R_CAP="✅"
else
  R_CAP="❌"
fi

# 5. lab-browser check http://172.17.0.1:8090/pdf -> healthy:true
LB_OUT=$(timeout 25 /home/dev/.local/bin/lab-browser check http://172.17.0.1:8090/pdf 2>&1 || true)
echo "$LB_OUT" | grep -qE '"healthy"\s*:\s*true|healthy:\s*true' && R_LB="✅" || R_LB="❌"

MSG="<b>PDF Studio Post-Restart Verification</b> (pid ${INITIAL_PID} → ${NEW_PID})
${R_PDF} GET /pdf: HTTP ${CODE_PDF}
${R_MJS} pdf.min.mjs: ${CT_MJS:-none}
${R_WASM} tesseract-core-lstm.wasm: ${CT_WASM:-none}
${R_CAP} /api/pdf-studio/capabilities: HTTP ${CAP_CODE}
${R_LB} lab-browser check /pdf
🔗 <a href=\"https://homelab.tail285279.ts.net/pdf\">เปิด PDF Studio</a>"

echo "[$(date -Iseconds)] $MSG"
timeout 20 python3 /home/dev/projects/notify-telegram.py "$MSG" || true
