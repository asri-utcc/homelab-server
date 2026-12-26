'use strict';

/**
 * phone-bridge-manager.js
 * -----------------------------------------------------------------------------
 * Bidirectional Real-Time Bridge between Homelab Server & Homelab Android App:
 *   - Sends on-demand RPC commands over the existing SSE stream (`phone_cmd`)
 *   - Receives replies via POST /api/mobile/bridge/reply
 *   - Supports: Photos (search + thumbnails + full-res + Vision OCR/QA),
 *     PDF/Documents (search + read + text/Vision extraction),
 *     SMS, Contacts, Call Log, Calendar
 *   - Phase 2 Background Photo Memory Indexer (Metadata + Vision OCR -> SQLite FTS5)
 */

const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const { execFile } = require('child_process');

const GEMINI_DIR = process.env.HOMELAB_DATA_DIR
    || (fs.existsSync('/home/dev/.gemini') ? '/home/dev/.gemini' : path.join(os.homedir(), '.gemini'));
const INSPECT_DIR = path.join(GEMINI_DIR, 'outputs', 'phone-inspect');
const BACKUP_STATUS_FILE = path.join(GEMINI_DIR, 'backups', 'personal-vault', 'last-status.json');
const GEMINI_API = 'https://generativelanguage.googleapis.com/v1beta';
const VISION_MODELS = ['gemini-2.5-flash-lite', 'gemini-3.1-flash-lite', 'gemini-2.5-flash'];
const KEY_FILES = [
    ['/home/dev/projects/.tts.env', /^(?:GEMINI_TTS_API_KEY|GEMINI_API_KEY)=["']?([^"'\s#]+)/m],
    ['/home/dev/.gemini/.env', /^GEMINI_API_KEY=["']?([^"'\s#]+)/m],
];

let apiKeyCache = { at: 0, value: '' };
function readGeminiApiKey() {
    if (apiKeyCache.value && Date.now() - apiKeyCache.at < 60000) return apiKeyCache.value;
    for (const [file, re] of KEY_FILES) {
        try {
            const m = fs.readFileSync(file, 'utf8').match(re);
            if (m && m[1].length > 10) {
                apiKeyCache = { at: Date.now(), value: m[1] };
                return m[1];
            }
        } catch (_) {}
    }
    const envKey = process.env.GEMINI_API_KEY || '';
    if (envKey) apiKeyCache = { at: Date.now(), value: envKey };
    return envKey;
}

function runCmd(cmd, args, timeoutMs = 15000) {
    return new Promise((resolve) => {
        execFile(cmd, args, { timeout: timeoutMs, maxBuffer: 6 * 1024 * 1024 }, (err, stdout, stderr) => {
            resolve({ ok: !err, stdout: String(stdout || ''), stderr: String(stderr || ''), error: err ? err.message : null });
        });
    });
}

function extractPhoneNumbers(text = '') {
    const raw = String(text || '');
    const found = new Set();
    // Thai mobile/landline & hotline patterns (0x-xxxx-xxxx, 02-xxx-xxxx, +66..., 1xxx)
    const re = /(?:\+66|0)[\s.-]?\d(?:[\s.-]?\d){7,8}/g;
    let m;
    while ((m = re.exec(raw)) !== null) {
        const digits = m[0].replace(/[^\d+]/g, '');
        const cleanDigits = digits.replace(/^\+66/, '0');
        if (cleanDigits.length >= 9 && cleanDigits.length <= 10) {
            found.add(cleanDigits);
        }
    }
    return Array.from(found);
}

function parseJsonObjectLoose(text = '') {
    const raw = String(text || '').trim();
    if (!raw) return null;
    const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)```/i);
    const candidate = fenced ? fenced[1].trim() : raw;
    try {
        return JSON.parse(candidate);
    } catch (_) {
        const start = candidate.indexOf('{');
        const end = candidate.lastIndexOf('}');
        if (start >= 0 && end > start) {
            try { return JSON.parse(candidate.slice(start, end + 1)); } catch (_) {}
        }
    }
    return null;
}

function normalizeDateRange({ date = '', dateFrom = '', dateTo = '' } = {}) {
    const ymdRe = /^\d{4}-\d{2}-\d{2}$/;
    let from = ymdRe.test(String(dateFrom || '')) ? String(dateFrom) : '';
    let to = ymdRe.test(String(dateTo || '')) ? String(dateTo) : '';
    if (date && ymdRe.test(String(date))) {
        from = String(date);
        to = String(date);
    }
    const fromMs = from ? Date.parse(`${from}T00:00:00+07:00`) : null;
    const toMs = to ? Date.parse(`${to}T23:59:59.999+07:00`) : null;
    return { dateFrom: from, dateTo: to, fromMs, toMs };
}

function pruneInspectDir() {
    try {
        if (!fs.existsSync(INSPECT_DIR)) return;
        const files = fs.readdirSync(INSPECT_DIR)
            .map((name) => {
                const full = path.join(INSPECT_DIR, name);
                const st = fs.statSync(full);
                return { full, mtime: st.mtimeMs };
            })
            .sort((a, b) => b.mtime - a.mtime);
        for (const f of files.slice(60)) {
            try { fs.unlinkSync(f.full); } catch (_) {}
        }
    } catch (_) {}
}

function createPhoneBridgeManager({ pushManager, personalDb } = {}) {
    const pending = new Map(); // cmdId -> { resolve, reject, timer, action, createdAt }
    let bgOcrRunning = false;

    function isPhoneOnline() {
        if (!pushManager || typeof pushManager.getNativeStats !== 'function') return false;
        const stats = pushManager.getNativeStats();
        return Number(stats && stats.activeClients) > 0;
    }

    function getStatus() {
        const stats = (pushManager && typeof pushManager.getNativeStats === 'function')
            ? pushManager.getNativeStats()
            : { activeClients: 0, devices: [] };
        const photoStats = personalDb && typeof personalDb.getPhotoIndexStats === 'function'
            ? personalDb.getPhotoIndexStats()
            : null;
        return {
            ok: true,
            phoneOnline: Number(stats.activeClients || 0) > 0,
            activeClients: Number(stats.activeClients || 0),
            devices: stats.devices || [],
            pendingCommands: pending.size,
            photoIndex: photoStats,
            backup: getBackupStatus(),
        };
    }

    function getBackupStatus() {
        try {
            if (!fs.existsSync(BACKUP_STATUS_FILE)) return { ok: false, exists: false };
            const parsed = JSON.parse(fs.readFileSync(BACKUP_STATUS_FILE, 'utf8'));
            return { ok: true, exists: true, ...parsed };
        } catch (err) {
            return { ok: false, exists: false, error: err.message };
        }
    }

    async function callPhone(action, params = {}, { timeoutMs = 25000, caller = 'ai', source = '' } = {}) {
        const t0 = Date.now();
        const auditSource = source || String(action || 'phone').split('.')[0];
        if (!pushManager || typeof pushManager.emitNativeCommand !== 'function') {
            return { ok: false, offline: true, error: 'Push/SSE bridge ไม่พร้อมใช้งาน' };
        }
        if (!isPhoneOnline()) {
            if (personalDb) {
                personalDb.logPhoneAccess({
                    source: auditSource,
                    action,
                    query: params,
                    resultCount: 0,
                    caller,
                    status: 'offline',
                    durationMs: Date.now() - t0,
                });
            }
            return {
                ok: false,
                offline: true,
                error: 'มือถือยังไม่เชื่อมต่อท่อ SSE กับ Homelab ในขณะนี้ (กรุณาเปิดแอป Homelab หรือเช็กการเชื่อมต่อ Tailscale)',
            };
        }

        const cmdId = `pc_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`;
        // battery.diag samples up to 90 s (+20 s reply buffer), so allow up to 120 s
        const safeTimeout = Math.max(4000, Math.min(120000, Number(timeoutMs) || 25000));

        return await new Promise((resolve) => {
            const timer = setTimeout(() => {
                pending.delete(cmdId);
                if (personalDb) {
                    personalDb.logPhoneAccess({
                        source: auditSource,
                        action,
                        query: params,
                        resultCount: 0,
                        caller,
                        status: 'timeout',
                        durationMs: Date.now() - t0,
                    });
                }
                resolve({ ok: false, timeout: true, error: `มือถือไม่ตอบกลับภายใน ${Math.round(safeTimeout / 1000)} วินาที (อาจกำลังหลับลึกหรือปิดสิทธิ์ ${auditSource})` });
            }, safeTimeout);
            if (typeof timer.unref === 'function') timer.unref();

            pending.set(cmdId, {
                action,
                createdAt: t0,
                timer,
                resolve: (reply) => {
                    clearTimeout(timer);
                    pending.delete(cmdId);
                    const count = Array.isArray(reply && reply.data && reply.data.items)
                        ? reply.data.items.length
                        : (reply && reply.ok ? 1 : 0);
                    if (personalDb) {
                        personalDb.logPhoneAccess({
                            source: auditSource,
                            action,
                            query: params,
                            resultCount: count,
                            caller,
                            status: reply && reply.ok ? 'ok' : (reply && reply.permissionDenied ? 'denied' : 'error'),
                            durationMs: Date.now() - t0,
                        });
                    }
                    resolve(reply);
                },
            });

            const sent = pushManager.emitNativeCommand('phone_cmd', {
                cmdId,
                action,
                params: params || {},
                sentAt: Date.now(),
            });
            if (!sent.ok) {
                clearTimeout(timer);
                pending.delete(cmdId);
                resolve({ ok: false, offline: true, error: 'ไม่สามารถส่งคำสั่งไปยังมือถือได้ (ไม่มีการเชื่อมต่อ SSE)' });
            }
        });
    }

    function handleBridgeReply(body = {}) {
        const cmdId = String(body.cmdId || '').trim();
        if (!cmdId) return { ok: false, error: 'missing cmdId' };
        const entry = pending.get(cmdId);
        if (!entry) return { ok: false, expired: true, error: 'unknown or expired cmdId' };
        entry.resolve({
            ok: Boolean(body.ok),
            data: body.data || null,
            error: body.error ? String(body.error) : null,
            permissionDenied: Boolean(body.permissionDenied),
            disabledByUser: Boolean(body.disabledByUser),
        });
        return { ok: true, matched: true };
    }

    async function callGeminiVision(parts, { timeoutMs = 30000, maxOutputTokens = 1024 } = {}) {
        const key = readGeminiApiKey();
        if (!key) return { ok: false, error: 'ไม่พบ GEMINI_API_KEY สำหรับวิเคราะห์ภาพ' };
        let lastErr = 'Vision request failed';
        for (const model of VISION_MODELS) {
            try {
                const res = await fetch(`${GEMINI_API}/models/${encodeURIComponent(model)}:generateContent`, {
                    method: 'POST',
                    headers: { 'x-goog-api-key': key, 'content-type': 'application/json' },
                    body: JSON.stringify({
                        contents: [{ role: 'user', parts }],
                        generationConfig: {
                            temperature: 0.1,
                            maxOutputTokens,
                            responseMimeType: 'application/json',
                        },
                    }),
                    signal: AbortSignal.timeout(timeoutMs),
                });
                const j = await res.json().catch(() => ({}));
                if (!res.ok) {
                    lastErr = (j.error && j.error.message) || `HTTP ${res.status}`;
                    continue;
                }
                const cand = j.candidates && j.candidates[0];
                const text = cand && cand.content && Array.isArray(cand.content.parts)
                    ? cand.content.parts.map((p) => p.text || '').join('\n')
                    : '';
                return { ok: true, model, text, parsed: parseJsonObjectLoose(text) };
            } catch (err) {
                lastErr = err.message;
            }
        }
        return { ok: false, error: lastErr };
    }

    async function analyzePhotoBase64(base64Data, {
        mimeType = 'image/jpeg',
        question = '',
        mediaId = '',
        metadata = null,
        savePreview = true,
    } = {}) {
        const cleanB64 = String(base64Data || '').replace(/^data:[^;]+;base64,/, '').trim();
        if (!cleanB64) return { ok: false, error: 'ไม่พบข้อมูลภาพ' };

        let previewPath = '';
        if (savePreview && mediaId) {
            try {
                await fsp.mkdir(INSPECT_DIR, { recursive: true });
                const safeId = String(mediaId).replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 60);
                previewPath = path.join(INSPECT_DIR, `photo_${safeId}_${Date.now()}.jpg`);
                await fsp.writeFile(previewPath, Buffer.from(cleanB64, 'base64'));
                pruneInspectDir();
            } catch (_) {
                previewPath = '';
            }
        }

        const promptText = [
            'คุณคือระบบ OCR & Visual Memory ของพ่อบ้าน AI "วาฮิด" กรุณาอ่านและถอดข้อความทั้งหมดจากรูปภาพนี้อย่างละเอียดแม่นยำ (ทั้งภาษาไทย อังกฤษ ตัวเลข เบอร์โทรศัพท์ เลขบัญชี รหัส Wi-Fi ป้ายทะเบียน ราคา วันที่ สถานที่)',
            question ? `คำถามเฉพาะของนายท่าน: "${question}"` : 'สรุปเนื้อหาสำคัญในภาพเพื่อให้ค้นหาย้อนหลังได้ง่าย',
            'ตอบเป็น JSON เท่านั้นตามรูปแบบนี้:',
            '{"summary":"สรุปสั้นๆ 1-2 ประโยคว่าเป็นรูปอะไร","ocrText":"ข้อความทั้งหมดที่อ่านได้จากในภาพแบบครบถ้วน","phoneNumbers":["08xxxxxxxx"],"tags":["คำค้น1","คำค้น2"],"answer":"คำตอบตรงประเด็นสำหรับคำถามของนายท่าน (ถ้ามี)"}',
        ].join('\n');

        const vision = await callGeminiVision([
            { text: promptText },
            { inlineData: { mimeType: mimeType || 'image/jpeg', data: cleanB64 } },
        ], { timeoutMs: 32000, maxOutputTokens: 1400 });

        if (!vision.ok) {
            return { ok: false, error: vision.error, previewPath };
        }

        const obj = vision.parsed || {};
        const ocrText = String(obj.ocrText || obj.ocr_text || '').trim();
        const summaryText = String(obj.summary || obj.summaryText || '').trim();
        const answer = String(obj.answer || summaryText || '').trim();
        const tags = Array.isArray(obj.tags) ? obj.tags.map((x) => String(x || '').trim()).filter(Boolean) : [];
        const modelPhones = Array.isArray(obj.phoneNumbers) ? obj.phoneNumbers.map((x) => String(x || '').replace(/[^\d+]/g, '')).filter(Boolean) : [];
        const regexPhones = extractPhoneNumbers(`${ocrText}\n${summaryText}\n${answer}`);
        const phoneNumbers = Array.from(new Set([...modelPhones, ...regexPhones]));

        let savedRow = null;
        if (mediaId && personalDb && typeof personalDb.savePhotoOcrResult === 'function') {
            try {
                let placeLabel = (metadata && metadata.placeLabel) || '';
                if (!placeLabel && metadata && metadata.lat != null && metadata.lng != null) {
                    const savedPlace = personalDb.matchSavedPlace(metadata.lat, metadata.lng);
                    if (savedPlace) placeLabel = `${savedPlace.icon} ${savedPlace.name}`;
                }
                savedRow = personalDb.savePhotoOcrResult(mediaId, {
                    ocrText,
                    summaryText,
                    tags,
                    phoneNumbers,
                    placeLabel,
                    ocrStatus: 'indexed',
                    ocrModel: vision.model,
                    metadata,
                });
            } catch (_) {}
        }

        return {
            ok: true,
            mediaId,
            model: vision.model,
            summary: summaryText,
            ocrText,
            phoneNumbers,
            tags,
            answer,
            previewPath,
            previewUrl: previewPath ? `/api/gemini/local-file?path=${encodeURIComponent(previewPath)}` : '',
            indexedRow: savedRow,
        };
    }

    async function triageThumbnailsWithVision(items = [], question = '') {
        const withThumb = items.filter((it) => it && it.thumbnailBase64).slice(0, 12);
        if (!withThumb.length) return { ok: true, selectedIds: items.slice(0, 2).map((x) => x.mediaId), notes: '' };
        if (withThumb.length <= 2) {
            return { ok: true, selectedIds: withThumb.map((x) => x.mediaId), notes: 'few_candidates' };
        }

        const parts = [{
            text: [
                `นายท่านกำลังค้นหาข้อมูลในรูปถ่าย: "${question || 'เอกสาร/บัตร/ใบเสร็จ/เบอร์โทร/ข้อมูลสำคัญ'}"`,
                'ด้านล่างคือรูปย่อหลายใบพร้อมรหัส mediaId กรุณาเลือกรหัส mediaId สูงสุด 3 ใบที่มีโอกาสเกี่ยวข้องกับคำค้นหามากที่สุด (เรียงจากตรงที่สุดไปน้อยสุด)',
                'ตอบเป็น JSON เท่านั้น: {"selectedIds":["id1","id2"],"reason":"เหตุผลสั้นๆ"}',
            ].join('\n'),
        }];

        for (const it of withThumb) {
            const metaLine = `mediaId=${it.mediaId} | file=${it.displayName || ''} | folder=${it.bucketName || ''} | date=${it.dateYmd || ''}`;
            parts.push({ text: metaLine });
            parts.push({
                inlineData: {
                    mimeType: 'image/jpeg',
                    data: String(it.thumbnailBase64).replace(/^data:[^;]+;base64,/, ''),
                },
            });
        }

        const res = await callGeminiVision(parts, { timeoutMs: 30000, maxOutputTokens: 400 });
        if (!res.ok || !res.parsed || !Array.isArray(res.parsed.selectedIds)) {
            return { ok: true, selectedIds: withThumb.slice(0, 2).map((x) => x.mediaId), notes: 'fallback_first2' };
        }
        const validSet = new Set(withThumb.map((x) => String(x.mediaId)));
        const picked = res.parsed.selectedIds.map((x) => String(x)).filter((id) => validSet.has(id)).slice(0, 3);
        return {
            ok: true,
            selectedIds: picked.length ? picked : withThumb.slice(0, 2).map((x) => x.mediaId),
            notes: String(res.parsed.reason || ''),
        };
    }

    async function inspectPhoto(mediaId, { question = '', caller = 'ai', metadata = null } = {}) {
        const cleanId = String(mediaId || '').trim();
        if (!cleanId) return { ok: false, error: 'กรุณาระบุ mediaId ของรูปภาพ' };
        const res = await callPhone('photos.get', { mediaId: cleanId, maxPx: 1600, quality: 86 }, {
            timeoutMs: 40000,
            caller,
            source: 'photo_inspect',
        });
        if (!res.ok || !res.data || !res.data.base64) {
            return { ok: false, error: (res && res.error) || 'ไม่สามารถดึงรูปความละเอียดสูงจากมือถือได้', raw: res };
        }
        const meta = {
            ...(metadata || {}),
            ...(res.data.metadata || {}),
            mediaId: cleanId,
        };
        return await analyzePhotoBase64(res.data.base64, {
            mimeType: res.data.mimeType || 'image/jpeg',
            question,
            mediaId: cleanId,
            metadata: meta,
            savePreview: true,
        });
    }

    async function smartSearchPhotos({
        query = '',
        date = '',
        dateFrom = '',
        dateTo = '',
        bucket = '',
        hasPhone = false,
        lat = null,
        lng = null,
        radiusKm = null,
        autoInspect = true,
        maxInspect = 2,
        limit = 16,
        caller = 'ai',
    } = {}) {
        const range = normalizeDateRange({ date, dateFrom, dateTo });
        const q = String(query || '').trim();

        // 1) Search local SQLite Photo Memory Index first (instant, works offline & undated!)
        const indexedMatches = (personalDb && typeof personalDb.searchIndexedPhotos === 'function')
            ? personalDb.searchIndexedPhotos({
                query: q,
                dateFrom: range.dateFrom,
                dateTo: range.dateTo,
                bucket,
                hasPhone: Boolean(hasPhone),
                lat,
                lng,
                radiusKm,
                limit: 12,
            })
            : [];

        const online = isPhoneOnline();
        const strongIndexed = indexedMatches.filter((x) => x.ocrStatus === 'indexed' && (x.ocrText || x.summaryText));

        // If we already have strong indexed OCR hits and user did not specifically ask for a live date scan (or phone is offline)
        const shouldQueryLive = online && (
            Boolean(range.fromMs || range.toMs)
            || strongIndexed.length === 0
            || Boolean(bucket)
        );

        let livePhotos = [];
        let liveError = null;
        const inspectedPhotos = [];

        if (shouldQueryLive) {
            const liveRes = await callPhone('photos.search', {
                dateFromMs: range.fromMs,
                dateToMs: range.toMs,
                bucket: bucket || '',
                query: q,
                lat,
                lng,
                radiusKm,
                includeThumbnails: Boolean(autoInspect),
                thumbMaxPx: 384,
                limit: Math.max(1, Math.min(24, Number(limit) || 16)),
            }, {
                timeoutMs: 30000,
                caller,
                source: 'photos',
            });

            if (liveRes.ok && liveRes.data && Array.isArray(liveRes.data.items)) {
                livePhotos = liveRes.data.items;
                // Store fresh metadata into SQLite index
                if (personalDb && livePhotos.length > 0) {
                    personalDb.upsertPhonePhotosMetadata(livePhotos.map((x) => ({
                        mediaId: x.mediaId,
                        displayName: x.displayName,
                        bucketName: x.bucketName,
                        mimeType: x.mimeType,
                        takenAt: x.takenAt,
                        lat: x.lat,
                        lng: x.lng,
                        width: x.width,
                        height: x.height,
                        sizeBytes: x.sizeBytes,
                    })));
                }

                // Triage thumbnails & inspect top candidates at full resolution
                if (autoInspect && livePhotos.length > 0) {
                    const triage = await triageThumbnailsWithVision(livePhotos, q || `รูปถ่ายวันที่ ${range.dateFrom || ''}`);
                    const cap = Math.max(1, Math.min(3, Number(maxInspect) || 2));
                    const targetIds = (triage.selectedIds || []).slice(0, cap);
                    for (const mid of targetIds) {
                        const meta = livePhotos.find((x) => String(x.mediaId) === String(mid)) || null;
                        const detail = await inspectPhoto(mid, { question: q, caller, metadata: meta });
                        if (detail.ok) {
                            inspectedPhotos.push({
                                mediaId: mid,
                                displayName: meta ? meta.displayName : '',
                                bucketName: meta ? meta.bucketName : '',
                                takenAt: meta ? meta.takenAt : null,
                                lat: meta ? meta.lat : null,
                                lng: meta ? meta.lng : null,
                                summary: detail.summary,
                                answer: detail.answer,
                                ocrText: detail.ocrText,
                                phoneNumbers: detail.phoneNumbers,
                                tags: detail.tags,
                                previewPath: detail.previewPath,
                                previewUrl: detail.previewUrl,
                            });
                        }
                    }
                }
            } else if (!liveRes.ok) {
                liveError = liveRes.error || 'ไม่สามารถค้นหารูปบนมือถือได้';
            }
        }

        // Strip large thumbnailBase64 before returning JSON payload
        const compactLive = livePhotos.map(({ thumbnailBase64, ...rest }) => rest);

        return {
            ok: true,
            phoneOnline: online,
            query: q,
            dateRange: { dateFrom: range.dateFrom, dateTo: range.dateTo },
            inspectedPhotos,
            indexedMatches: strongIndexed.slice(0, 8),
            livePhotosCount: compactLive.length,
            livePhotos: compactLive.slice(0, 12),
            liveError,
        };
    }

    async function extractPdfContent(base64Data, { fileName = 'document.pdf', question = '' } = {}) {
        const cleanB64 = String(base64Data || '').replace(/^data:[^;]+;base64,/, '').trim();
        if (!cleanB64) return { ok: false, error: 'ไม่มีข้อมูลไฟล์ PDF' };
        const buf = Buffer.from(cleanB64, 'base64');
        const tmpFile = path.join(os.tmpdir(), `homelab_phone_${Date.now()}_${crypto.randomBytes(3).toString('hex')}.pdf`);
        let extractedText = '';
        try {
            await fsp.writeFile(tmpFile, buf);
            const r = await runCmd('pdftotext', ['-layout', tmpFile, '-'], 12000);
            if (r.ok && r.stdout.trim().length >= 30) {
                extractedText = r.stdout.trim().slice(0, 16000);
            }
        } catch (_) {
        } finally {
            try { await fsp.unlink(tmpFile); } catch (_) {}
        }

        if (extractedText) {
            return {
                ok: true,
                method: 'pdftotext',
                fileName,
                text: extractedText,
                phoneNumbers: extractPhoneNumbers(extractedText),
            };
        }

        // Fallback: Gemini Vision on scanned PDF (up to 4MB)
        if (buf.length <= 4 * 1024 * 1024) {
            const vision = await callGeminiVision([
                {
                    text: [
                        `อ่านและสรุปเนื้อหาจากไฟล์ PDF "${fileName}" นี้อย่างละเอียด (ทั้งข้อความ ตัวเลข เบอร์โทร วันที่ ยอดเงิน)`,
                        question ? `คำถามของนายท่าน: "${question}"` : '',
                        'ตอบเป็น JSON: {"summary":"...","ocrText":"...","phoneNumbers":[],"answer":"..."}',
                    ].filter(Boolean).join('\n'),
                },
                { inlineData: { mimeType: 'application/pdf', data: cleanB64 } },
            ], { timeoutMs: 35000, maxOutputTokens: 2048 });
            if (vision.ok) {
                const obj = vision.parsed || {};
                const txt = String(obj.ocrText || obj.summary || vision.text || '').trim();
                return {
                    ok: true,
                    method: `vision:${vision.model}`,
                    fileName,
                    summary: String(obj.summary || ''),
                    answer: String(obj.answer || ''),
                    text: txt.slice(0, 16000),
                    phoneNumbers: Array.from(new Set([...(Array.isArray(obj.phoneNumbers) ? obj.phoneNumbers : []), ...extractPhoneNumbers(txt)])),
                };
            }
        }
        return { ok: false, error: 'ไม่สามารถอ่านข้อความจาก PDF นี้ได้ (ไฟล์อาจเป็นภาพสแกนขนาดใหญ่หรือมีรหัสผ่าน)' };
    }

    async function searchPhoneData({
        source = 'sms',
        query = '',
        address = '',
        date = '',
        dateFrom = '',
        dateTo = '',
        uriOrPath = '',
        extensions = [],
        type = '',
        limit = 20,
        caller = 'ai',
    } = {}) {
        const src = String(source || '').trim().toLowerCase();
        const range = normalizeDateRange({ date, dateFrom, dateTo });
        const safeLimit = Math.max(1, Math.min(50, Number(limit) || 20));

        if (src === 'photos') {
            return await smartSearchPhotos({ query, date, dateFrom, dateTo, limit: safeLimit, caller });
        }
        if (src === 'buckets' || src === 'photo_buckets') {
            return await callPhone('photos.buckets', {}, { timeoutMs: 20000, caller, source: 'photos' });
        }
        if (src === 'location' || src === 'gps') {
            const parseChipBearing = (raw) => {
                if (raw == null || raw === '' || typeof raw === 'boolean') return null;
                const n = Number(raw);
                if (!Number.isFinite(n) || n < 0) return null;
                const norm = n % 360;
                const rounded = Math.round(norm * 10) / 10;
                return rounded >= 360 ? 0 : rounded;
            };
            const prevTele = personalDb && typeof personalDb.getLatestTelemetry === 'function'
                ? personalDb.getLatestTelemetry() : null;
            const prevGps = prevTele && prevTele.latest_gps ? prevTele.latest_gps : null;
            const res = await callPhone('location.now', {}, { timeoutMs: 15000, caller, source: 'location' });
            if (res && res.ok && res.data) {
                const d = res.data;
                const fixTs = Number(d.fixTimeMs || Date.now());
                const place = personalDb && typeof personalDb.matchSavedPlace === 'function'
                    ? personalDb.matchSavedPlace(d.lat, d.lng) : null;
                let haversineSpeed = null;
                if (prevGps && prevGps.lat != null && prevGps.lng != null && fixTs > Number(prevGps.ts || 0)
                    && personalDb && typeof personalDb.calculateHaversineSpeed === 'function') {
                    haversineSpeed = personalDb.calculateHaversineSpeed(prevGps, {
                        ts: fixTs,
                        lat: d.lat,
                        lng: d.lng,
                        accuracy_m: d.accuracyM,
                    }, { nowMs: Date.now() });
                }
                if (personalDb && typeof personalDb.recordTelemetry === 'function' && (!prevGps || fixTs > Number(prevGps.ts || 0))) {
                    try {
                        personalDb.recordTelemetry({
                            ts: fixTs,
                            lat: d.lat,
                            lng: d.lng,
                            accuracyM: d.accuracyM,
                            altitudeM: d.altitudeM,
                            speedMps: d.speedMps != null ? d.speedMps : (haversineSpeed && haversineSpeed.ok ? haversineSpeed.speedMps : null),
                            locationProvider: d.provider || 'live-bridge',
                        });
                    } catch (_) {}
                }
                if ((!haversineSpeed || !haversineSpeed.ok) && personalDb && typeof personalDb.getRealtimeGpsSpeed === 'function') {
                    haversineSpeed = personalDb.getRealtimeGpsSpeed();
                }
                const chipKmh = d.speedMps != null && Number(d.speedMps) >= 0 ? Math.round(Number(d.speedMps) * 3.6 * 100) / 100 : null;
                const speedKmh = haversineSpeed && haversineSpeed.ok ? haversineSpeed.speedKmh : chipKmh;
                const speedMps = haversineSpeed && haversineSpeed.ok ? haversineSpeed.speedMps : (d.speedMps != null ? Number(d.speedMps) : null);
                const chipBearing = parseChipBearing(d.bearing);
                const bearingDeg = (haversineSpeed && haversineSpeed.bearingDeg != null)
                    ? haversineSpeed.bearingDeg
                    : (chipBearing != null && (speedKmh ?? 0) >= 1.0 ? chipBearing : null);
                const geoCtx = personalDb && typeof personalDb.enrichLocationContext === 'function'
                    ? await personalDb.enrichLocationContext({
                        lat: d.lat,
                        lng: d.lng,
                        bearingDeg,
                        speedKmh: speedKmh ?? 0,
                        includeGeocode: process.env.VOICE_CALL_TEST !== '1',
                    }).catch(() => ({}))
                    : {};
                return {
                    ok: true,
                    live: true,
                    lat: d.lat,
                    lng: d.lng,
                    accuracyM: d.accuracyM,
                    ageSec: d.ageSec,
                    speedKmh: speedKmh ?? 0,
                    speedMps: speedMps ?? 0,
                    motionState: haversineSpeed && haversineSpeed.motionState ? haversineSpeed.motionState : 'stationary',
                    motionLabelTh: haversineSpeed && haversineSpeed.motionLabelTh ? haversineSpeed.motionLabelTh : '',
                    bearingDeg,
                    directionTh: geoCtx.directionTh || (haversineSpeed ? haversineSpeed.directionTh : ''),
                    directionEn: geoCtx.directionEn || (haversineSpeed ? haversineSpeed.directionEn : '-'),
                    distanceM: haversineSpeed ? haversineSpeed.distanceM : 0,
                    elapsedSec: haversineSpeed ? haversineSpeed.elapsedSec : 0,
                    road: geoCtx.road || '',
                    roadEn: geoCtx.roadEn || '',
                    locality: geoCtx.locality || '',
                    district: geoCtx.district || '',
                    province: geoCtx.province || '',
                    locationLabel: geoCtx.locationLabel || '',
                    headingTowards: geoCtx.headingTowards || (haversineSpeed ? haversineSpeed.headingTowards : null),
                    routeSummaryTh: geoCtx.routeSummaryTh || '',
                    routeSummaryEn: geoCtx.routeSummaryEn || '',
                    savedPlace: geoCtx.savedPlace || place || null,
                    mapUrl: `https://maps.google.com/?q=${d.lat},${d.lng}`,
                };
            }
            // Phone offline/timeout: fall back to the last stored telemetry fix
            const gps = prevGps;
            const storedSpeed = personalDb && typeof personalDb.getRealtimeGpsSpeed === 'function'
                ? personalDb.getRealtimeGpsSpeed() : null;
            if (gps && gps.lat != null) {
                const offKmh = storedSpeed && storedSpeed.ok ? storedSpeed.speedKmh : (gps.speed_kmh ?? null);
                const offChipBearing = parseChipBearing(gps.bearing);
                const offBearing = storedSpeed && storedSpeed.bearingDeg != null
                    ? storedSpeed.bearingDeg
                    : (offChipBearing != null && (offKmh ?? 0) >= 1.0 ? offChipBearing : null);
                const geoCtx = personalDb && typeof personalDb.enrichLocationContext === 'function'
                    ? await personalDb.enrichLocationContext({
                        lat: gps.lat,
                        lng: gps.lng,
                        bearingDeg: offBearing,
                        speedKmh: offKmh,
                        includeGeocode: process.env.VOICE_CALL_TEST !== '1',
                    }).catch(() => ({}))
                    : {};
                return {
                    ok: true,
                    live: false,
                    note: 'พิกัดล่าสุดที่แอปซิงก์ไว้ (ไม่ใช่พิกัดสด): ' + ((res && res.error) || ''),
                    lat: gps.lat,
                    lng: gps.lng,
                    accuracyM: gps.accuracy_m != null ? gps.accuracy_m : gps.accuracyM,
                    ts: gps.ts,
                    speedKmh: offKmh,
                    speedMps: storedSpeed && storedSpeed.ok ? storedSpeed.speedMps : (gps.speed_mps ?? null),
                    motionState: storedSpeed && storedSpeed.motionState ? storedSpeed.motionState : null,
                    motionLabelTh: storedSpeed && storedSpeed.motionLabelTh ? storedSpeed.motionLabelTh : '',
                    bearingDeg: offBearing,
                    directionTh: geoCtx.directionTh || (storedSpeed ? storedSpeed.directionTh : ''),
                    directionEn: geoCtx.directionEn || (storedSpeed ? storedSpeed.directionEn : '-'),
                    distanceM: storedSpeed ? storedSpeed.distanceM : 0,
                    elapsedSec: storedSpeed ? storedSpeed.elapsedSec : 0,
                    ageSec: storedSpeed ? storedSpeed.ageSec : null,
                    isRealtime: storedSpeed ? storedSpeed.isRealtime : false,
                    road: geoCtx.road || '',
                    roadEn: geoCtx.roadEn || '',
                    locality: geoCtx.locality || '',
                    district: geoCtx.district || '',
                    province: geoCtx.province || '',
                    locationLabel: geoCtx.locationLabel || '',
                    headingTowards: geoCtx.headingTowards || (storedSpeed ? storedSpeed.headingTowards : null),
                    routeSummaryTh: geoCtx.routeSummaryTh || '',
                    routeSummaryEn: geoCtx.routeSummaryEn || '',
                    savedPlace: geoCtx.savedPlace || null,
                    mapUrl: `https://maps.google.com/?q=${gps.lat},${gps.lng}`,
                };
            }
            return res;
        }
        if (src === 'sms') {
            return await callPhone('sms.search', {
                query: String(query || '').trim(),
                address: String(address || '').trim(),
                dateFromMs: range.fromMs,
                dateToMs: range.toMs,
                limit: safeLimit,
            }, { timeoutMs: 25000, caller, source: 'sms' });
        }
        if (src === 'contacts') {
            return await callPhone('contacts.search', {
                query: String(query || '').trim(),
                limit: safeLimit,
            }, { timeoutMs: 20000, caller, source: 'contacts' });
        }
        if (src === 'calls' || src === 'call_log') {
            return await callPhone('calls.search', {
                query: String(query || '').trim(),
                type: String(type || '').trim(),
                dateFromMs: range.fromMs,
                dateToMs: range.toMs,
                limit: safeLimit,
            }, { timeoutMs: 20000, caller, source: 'call_log' });
        }
        if (src === 'calendar') {
            return await callPhone('calendar.search', {
                query: String(query || '').trim(),
                dateFromMs: range.fromMs,
                dateToMs: range.toMs,
                limit: safeLimit,
            }, { timeoutMs: 20000, caller, source: 'calendar' });
        }
        if (src === 'files' || src === 'pdf' || src === 'documents') {
            return await callPhone('files.search', {
                query: String(query || '').trim(),
                extensions: Array.isArray(extensions) && extensions.length ? extensions : (src === 'pdf' ? ['pdf'] : []),
                dateFromMs: range.fromMs,
                dateToMs: range.toMs,
                limit: safeLimit,
            }, { timeoutMs: 25000, caller, source: 'files' });
        }
        if (src === 'file_read') {
            const target = String(uriOrPath || '').trim();
            if (!target) return { ok: false, error: 'กรุณาระบุ uriOrPath ของไฟล์ที่ต้องการอ่าน' };
            const res = await callPhone('files.read', { uriOrPath: target, maxBytes: 5 * 1024 * 1024 }, {
                timeoutMs: 40000,
                caller,
                source: 'files',
            });
            if (!res.ok || !res.data) return res;
            const d = res.data;
            if (d.textContent != null) {
                return {
                    ok: true,
                    fileName: d.displayName || target,
                    mimeType: d.mimeType || 'text/plain',
                    text: String(d.textContent).slice(0, 16000),
                    phoneNumbers: extractPhoneNumbers(d.textContent),
                };
            }
            if (d.base64 && (/pdf/i.test(d.mimeType || '') || /\.pdf$/i.test(d.displayName || target))) {
                return await extractPdfContent(d.base64, { fileName: d.displayName || 'document.pdf', question: query });
            }
            if (d.base64 && /^image\//i.test(d.mimeType || '')) {
                return await analyzePhotoBase64(d.base64, { mimeType: d.mimeType, question: query, savePreview: false });
            }
            return { ok: true, data: { displayName: d.displayName, mimeType: d.mimeType, sizeBytes: d.sizeBytes } };
        }
        return { ok: false, error: `ไม่รองรับแหล่งข้อมูล "${src}" (รองรับ: location, photos, files, pdf, file_read, sms, contacts, calls, calendar)` };
    }

    // Phase 2: Background Photo Metadata & Thumbnail Batch OCR Indexing
    async function handlePhotoSyncBatch(body = {}) {
        const deviceId = String(body.deviceId || 'primary-phone');
        const metadataItems = Array.isArray(body.photos) ? body.photos : [];
        const thumbnails = Array.isArray(body.thumbnails) ? body.thumbnails : [];

        const upsertRes = personalDb
            ? personalDb.upsertPhonePhotosMetadata(metadataItems, deviceId)
            : { ok: true, upserted: 0, newlyAdded: 0 };

        // Process up to 6 thumbnails sequentially in background (or inline if <= 3)
        let indexedNow = 0;
        if (thumbnails.length > 0 && !bgOcrRunning) {
            const batch = thumbnails.slice(0, 6);
            if (batch.length <= 2) {
                bgOcrRunning = true;
                try {
                    for (const item of batch) {
                        if (!item || !item.mediaId || !item.base64) continue;
                        const r = await analyzePhotoBase64(item.base64, {
                            mimeType: item.mimeType || 'image/jpeg',
                            mediaId: String(item.mediaId),
                            metadata: item,
                            savePreview: false,
                        });
                        if (r.ok) indexedNow++;
                    }
                } finally {
                    bgOcrRunning = false;
                }
            } else {
                bgOcrRunning = true;
                setImmediate(async () => {
                    try {
                        for (const item of batch) {
                            if (!item || !item.mediaId || !item.base64) continue;
                            await analyzePhotoBase64(item.base64, {
                                mimeType: item.mimeType || 'image/jpeg',
                                mediaId: String(item.mediaId),
                                metadata: item,
                                savePreview: false,
                            }).catch(() => {});
                            await new Promise((r) => setTimeout(r, 400));
                        }
                    } finally {
                        bgOcrRunning = false;
                    }
                });
            }
        }

        const pendingRows = personalDb ? personalDb.getPendingOcrPhotos({ limit: 8 }) : [];
        const stats = personalDb ? personalDb.getPhotoIndexStats() : null;
        return {
            ok: true,
            upserted: upsertRes.upserted,
            newlyAdded: upsertRes.newlyAdded,
            indexedNow,
            queuedBackground: thumbnails.length > 2 ? Math.min(6, thumbnails.length) : 0,
            pendingMediaIds: pendingRows.map((p) => p.mediaId),
            stats,
        };
    }

    return {
        isPhoneOnline,
        getStatus,
        getBackupStatus,
        callPhone,
        handleBridgeReply,
        analyzePhotoBase64,
        inspectPhoto,
        smartSearchPhotos,
        searchPhoneData,
        handlePhotoSyncBatch,
    };
}

module.exports = {
    createPhoneBridgeManager,
    extractPhoneNumbers,
    normalizeDateRange,
};
