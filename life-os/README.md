# Life OS — the homelab "wow" layer

Twenty features on top of the existing lab. All Python stdlib (plus PIL), with state in
`~/.gemini/life-os/` (`life-os.db`, `brain.db`, JSON reports) and outputs in
`~/.gemini/outputs/life-os/`. Heavy work goes to Agent Hub workers: STT through
`stt-offload`, ffmpeg mixing through `agent-ctl run`, face models through `agent-ctl run`.
Text/vision AI calls (`L.gemini_text`) go through the homelab AI Gateway (`127.0.0.1:8097`, key
`life-os` in `~/.gemini/life-os/.gateway.env`, no paid models) on subscription quota:
vision → gemini-web-hydrogen → gemini-web-acc2-hydrogen → claude-haiku; text → gemini-hydrogen first.
The pay-per-use Gemini API key is only used for brain embeddings, or as a fallback when `LIFEOS_ALLOW_PAID=1`.

| # | Feature | File | Runs |
|---|---|---|---|
| 1 | Two-way Telegram bot (@asrida_homelab_bot) | `telegram_bot.py` | PM2 `lifeos-bot` |
| 2 | Weekly Life Review PDF, plus a วาฮิด phone summary | `weekly_review.py` | Sun 20:00 |
| 3 | One-brain semantic search (Obsidian, memories, calls, photo OCR, PhD) | `semantic_search.py` | index hourly :45 |
| 4 | Presence: leave/arrive cards, Away Mode, one-tap switch-off (whitelist) | `presence_watch.py` | inside the bot, every 60 s |
| 5 | AI cameras — live Xiaomi P2P frames (diff → Gateway vision, event log, night/parcel/suspicious alerts) | `camera_watch.py`, `xiaomi_cam.py` | PM2 `lifeos-camwatch` + `go2rtc` |
| 5b | Known people: face scan on a worker (SCRFD + ArcFace) → clusters → /who names profiles, /enroll photo, /seen | `people.py`, `face/face_job.py` | scan hourly :17 + /faces |
| 5c | Web app `/people/` — name/merge/split/junk faces, edit profiles, enroll from photo, who-was-seen, live cams, alert rules | `lifeos_web.py`, `web/people.html` | PM2 `lifeos-web` (172.17.0.1:8114) |
| 6 | Monthly restore drill (real extract + sqlite integrity + pg_restore) | `restore_drill.py` | 2nd of month 04:50 |
| 7 | Integrity canary (dpkg -V, page-cache vs O_DIRECT, kernel errors) | `integrity_canary.py` | daily 04:20 |
| 8 | omsin DB secrets moved to `omsin/.env` (600), HA token 640 | — | — |
| 9 | Cash-flow ledger (/pay, slip photos via vision, Phone Bridge OCR) | `ledger.py` | scan hourly :50 |
| 10 | Car logbook (odometer from Personal Map trips, service/legal reminders) | `car_log.py` | daily 08:00 |
| 11 | Energy forecast to the billing day, baseload/anomaly, load signatures | `energy_insight.py` | daily 07:05 (alerts only) |
| 12 | Prayer-aware scheduling (`prayer_guard.py run -- CMD`) | `prayer_guard.py` | used by review call |
| 13 | YouTube comment reply drafts with Telegram approval | `yt_comments.py` | every 2 h (needs `/ytauth`) |
| 14 | Thumbnail A/B rotation (free PIL variants, views/hour proxy) | `thumb_ab.py` | tick hourly :25 |
| 15 | Podcast RSS from Novel Studio (license-gated) | `podcast_feed.py` | manual |
| 16 | Malay/English dubbing + SRT (review-only, never auto-published) | `dub.py` | manual |
| 17 | BrightSpeak mistake notebook (BrightSpeak's own generators → PDF) | `bs_mistakes.py` | Sat 09:00 |
| 18 | Hifz coach (word-level diff vs mushaf; not a tajweed judge) | `hifz_coach.py` | via bot `/hifz` |
| 19 | Voice memo → Obsidian `00-Inbox/Voice Notes` + Keep checklist | `voice_note.py` | via bot (voice msg) |
| 20 | Trade journal + AI post-mortem + risk meter | `trade_journal.py` | `/trades`, weekly review |

CLI: `lifeos <drill|canary|energy|prayer|ledger|car|brain|ask|trades|kids|voice|cam|presence|comments|podcast|review|dub|thumbs|hifz>`

Deploy: `pm2 start ecosystem.config.js && pm2 save`. The cron lines are in the user's crontab under `# ── Life OS`.

Safety notes
- The bot answers only `TELEGRAM_CHAT_ID`. `haoff:` only switches entities in `presence.json → offer_off`. The swiftlet-house prefixes are hard-blocked.
- `camera_watch` budget is ≤ 90 vision calls/hour with a 90 s per-camera cooldown. Snapshots are kept 14 days.
- Cameras = Asri's own house only: CW500 Dual `isa.camera.500dh` (lens 1 ประตูรั้ว, lens 2 โรงรถ) + PTZ `chuangmi.camera.ipc019` (ในบ้าน, log only).
  The other Mi cameras on the account (046a01 ×4, C301, 2nd CW500) are at บ้านอาเยาะ and are not watched.
- HA xiaomi_miot can't show these two (it only proxies the last cloud motion clip: 500dh → "视频文件被删除", Free Home
  Surveillance thumbnails → "storageId invalidate"). Instead `xiaomi_cam.MiCam.miss_url` asks Mi cloud for one-shot P2P keys
  with HA's stored login, and local go2rtc (PM2 `go2rtc`, 127.0.0.1:1984, inline config so keys never hit disk) pulls live
  frames: sd for diffing, 2.5K/1080p for vision. /etc/ufw/before.rules allows UDP by camera MAC
  (e4:aa:ec:d2:7a:a9 นอกบ้าน2, 60:7e:a4:1d:e2:8d ในบ้าน; CS2 replies from random ports), so a DHCP IP change needs
  no firewall edit — the LAN IP is re-read from HA's Mi Home device cache. New camera → add its MAC there + `ufw reload`.
- Alert rules assume the family is home all day: no alert for people in daytime or just because the owner is away;
  alert on people outside 22:00–05:00, parcels 07:00–21:00 (gate), Gemini `suspicious` at any time; nothing within 15 min
  of the owner arriving home. Tune in `~/.gemini/life-os/cameras.json` → `camera_rules`.
- Faces (`people.py`): models never run on homelab; exit 3 (no worker) just skips the scan. Quality gate before
  matching/clustering: face ≥ 24 px, det ≥ 0.5, frontal ≥ 0.35 (0.5 = 3/4 view), sharpness ≥ 20. Match a profile at
  cosine ≥ 0.45, join an unnamed cluster at ≥ 0.42; cluster numbers are stable (kv `face_cluster_seq`). Unnamed faces
  are purged after 30 days; `/forget` deletes a profile with all its faces (PDPA). Only ร้าน/C301 (father's house) give
  usable faces; own-house cams are wide angle. Profile fields (places, hours, alert never|unusual|always) are stored
  but not yet used by camwatch alerts.
- Web app (`lifeos_web.py`): stdlib server on the docker bridge only (172.17.0.1:8114, ufw allows 172.16.0.0/12),
  Caddy `handle_path /people/*` with `import auth` = dashboard login. POSTs need header `X-Requested-With: lifeos`.
  Scan/enroll run as background jobs (one at a time) and still go to workers. Rule edits write `cameras.json`
  atomically; camwatch re-reads it every loop. A turned-off time window is stored as `[]` (a missing key would fall
  back to the built-in default). Test against a DB copy (see `face-recognition-probe` notes) — never forget() live.
- PDFs come from `lab-browser pdf`, which only accepts http(s), so `L.html_to_pdf` serves the folder on a throwaway loopback port.
