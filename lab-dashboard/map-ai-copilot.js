'use strict';

/**
 * map-ai-copilot.js
 * -----------------------------------------------------------------------------
 * AI Intelligence & Copilot Layer for Personal Map OS.
 *
 * Uses Gemini Flash (via ~/.tts.env / ~/.gemini/.env key) with a deterministic
 * local rule-based fallback so map intelligence works even offline or under
 * API quota limits. Always honours the active persona (Ai-Teng / Wahid / custom).
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const personaManager = require('./persona-manager');

const GEMINI_DIR = process.env.HOMELAB_DATA_DIR
    || (fs.existsSync('/home/dev/.gemini') ? '/home/dev/.gemini' : path.join(os.homedir(), '.gemini'));
const GEMINI_API = 'https://generativelanguage.googleapis.com/v1beta';
const AI_MODELS = ['gemini-2.5-flash', 'gemini-2.5-flash-lite', 'gemini-3.1-flash-lite'];
const FUEL_BAHT_PER_KM = 3.2;

let keyCache = { at: 0, value: '' };
function readGeminiApiKey() {
    if (keyCache.value && Date.now() - keyCache.at < 60000) return keyCache.value;
    const candidates = [
        ['/home/dev/projects/.tts.env', /^(?:GEMINI_TTS_API_KEY|GEMINI_API_KEY)=["']?([^"'\s#]+)/m],
        [path.join(GEMINI_DIR, '.env'), /^GEMINI_API_KEY=["']?([^"'\s#]+)/m],
    ];
    for (const [file, re] of candidates) {
        try {
            const m = fs.readFileSync(file, 'utf8').match(re);
            if (m && m[1].length > 10) {
                keyCache = { at: Date.now(), value: m[1] };
                return m[1];
            }
        } catch (_) {}
    }
    return process.env.GEMINI_API_KEY || '';
}

function parseJsonLoose(text = '') {
    const clean = String(text || '').replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '').trim();
    try { return JSON.parse(clean); } catch (_) {}
    const a = clean.indexOf('{');
    const b = clean.lastIndexOf('}');
    if (a >= 0 && b > a) {
        try { return JSON.parse(clean.slice(a, b + 1)); } catch (_) {}
    }
    return null;
}

function personaStyleGuide() {
    const p = personaManager.getActivePersona ? personaManager.getActivePersona() : null;
    if (p && p.id === 'aiteng') {
        return {
            id: 'aiteng',
            name: p.name || 'ไอ้เท่ง',
            emoji: p.emoji || '🔥',
            instruction: 'ใช้บุคลิก "ไอ้เท่ง" เพื่อนสนิทปากร้ายแต่ใจถึง พูดกู-มึง กวนๆ จิกกัดนิดๆ แต่ข้อมูลแม่นยำ 100% ครบถ้วน ชัดเจน กระชับ ห้ามใช้คำว่า ครับ/ขอรับ/ค่ะ/คะ/นายท่าน/บ่าว/ผม/คุณ เด็ดขาด!',
        };
    }
    return {
        id: (p && p.id) || 'wahid',
        name: (p && p.name) || 'วาฮิด',
        emoji: (p && p.emoji) || '🎩',
        instruction: 'ใช้บุคลิก "วาฮิด" พ่อบ้านชายสุภาพ สุขุม เยือกเย็น แทนตัวเองว่า "บ่าว" เรียกผู้ใช้ว่า "นายท่าน" ลงท้ายด้วย "ครับ" หรือ "ขอรับ" ห้ามใช้ ค่ะ/คะ โดยเด็ดขาด กระชับแม่นยำ',
    };
}

async function callGemini({ system, prompt, json = false, timeoutMs = 28000, fetchImpl = null } = {}) {
    const key = readGeminiApiKey();
    if (!key) return { ok: false, error: 'no_api_key' };
    const f = fetchImpl || fetch;
    let lastErr = 'ai_unavailable';
    for (const model of AI_MODELS) {
        try {
            const payload = {
                ...(system ? { systemInstruction: { parts: [{ text: system }] } } : {}),
                contents: [{ role: 'user', parts: [{ text: prompt }] }],
                generationConfig: {
                    temperature: json ? 0.25 : 0.45,
                    maxOutputTokens: json ? 1400 : 1200,
                    ...(json ? { responseMimeType: 'application/json' } : {}),
                },
            };
            const resp = await f(`${GEMINI_API}/models/${encodeURIComponent(model)}:generateContent`, {
                method: 'POST',
                headers: { 'x-goog-api-key': key, 'content-type': 'application/json' },
                body: JSON.stringify(payload),
                signal: AbortSignal.timeout(timeoutMs),
            });
            const data = await resp.json().catch(() => ({}));
            if (!resp.ok) {
                lastErr = (data && data.error && data.error.message) || `HTTP ${resp.status}`;
                continue;
            }
            const parts = data && data.candidates && data.candidates[0] && data.candidates[0].content && data.candidates[0].content.parts;
            const text = Array.isArray(parts) ? parts.map((x) => x.text || '').join('').trim() : '';
            if (!text) { lastErr = 'empty_response'; continue; }
            if (json) {
                const parsed = parseJsonLoose(text);
                if (parsed) return { ok: true, model, text, parsed };
                lastErr = 'invalid_json';
                continue;
            }
            return { ok: true, model, text };
        } catch (err) {
            lastErr = err.message;
        }
    }
    return { ok: false, error: lastErr };
}

function round(v, d = 1) {
    const f = 10 ** d;
    return Math.round(v * f) / f;
}

// Parse Thai natural-language map intent for route scan / departure planning
function detectRouteIntent(message) {
    const msg = String(message || '').trim();
    if (!msg) return null;
    // Detect time target: "ถึง 17:00", "ถึง 5 โมง", "ถึง 09.30", "ก่อน 14:30"
    let arriveBy = null;
    const hm = msg.match(/(?:ถึง|ก่อน|เวลา|ตอน)\s*(\d{1,2})[:.](\d{2})/);
    if (hm) {
        arriveBy = `${hm[1].padStart(2, '0')}:${hm[2]}`;
    } else {
        const thaiHr = msg.match(/(?:ถึง|ก่อน)\s*(\d{1,2})\s*(โมงเย็น|โมงเช้า|ทุ่ม|โมง)/);
        if (thaiHr) {
            let h = Number(thaiHr[1]);
            const u = thaiHr[2];
            if (u === 'โมงเย็น' && h < 12) h += 12;
            else if (u === 'ทุ่ม' && h < 12) h += 18;
            if (h >= 0 && h <= 23) arriveBy = `${String(h).padStart(2, '0')}:00`;
        }
    }
    const roundTrip = /ไป[- ]?กลับ|ขากลับ|ทั้งไปทั้งกลับ/.test(msg);
    const mDest = msg.match(/(?:เส้นทางไป|ทางไป|ขับไป|เดินทางไป|จะไป|ไปที่|ไป|ถึง)\s*([ก-๙a-zA-Z0-9._-]{2,40})/);
    if (!mDest) return null;
    let to = mDest[1]
        .replace(/(?:ไป[- ]?กลับ|ขากลับ|ทั้งไปทั้งกลับ|ให้ถึง|ถึง|มีด่าน|มีกล้อง|กี่โมง|ต้องออก|ยังไง|ไหม|หน่อย|นะ|ครับ|โว้ย|บ้าง|เท่าไหร่|ภายใน|ก่อน|เวลา).*$/u, '')
        .trim();
    if (!to || to.length < 2 || /^(ไหน|ไหนบ้าง|ที่ไหน|ยังไง|กี่|อะไร|นี่|นั่น)$/.test(to)) return null;
    return { to, arriveBy, roundTrip };
}

// Detect quick control intents like "ปิดเตือนด่าน", "เปิดเตือนด่าน", "พักเตือนด่าน 1 ชม."
function detectControlIntent(message) {
    const msg = String(message || '').trim();
    if (!msg) return null;
    const isCheckpoint = /ด่าน|ด่านตรวจ|ด่านตำรวจ/.test(msg);
    const isCamera = /กล้อง/.test(msg);
    const isAll = /เตือนทั้งหมด|แจ้งเตือนทั้งหมด|เตือนขับรถ|ระบบเตือน/.test(msg);
    if (!isCheckpoint && !isCamera && !isAll) return null;

    // Snooze pattern: "พักเตือนด่าน 30 นาที" / "ปิดเตือนด่าน 1 ชม." / "ปิดด่าน 2 ชั่วโมง"
    const mSnooze = msg.match(/(?:พัก|หยุด|(?<!เ)ปิด|เงียบ)[^0-9]{0,20}(\d{1,3})\s*(นาที|ชม\.?|ชั่วโมง)/);
    if (mSnooze && isCheckpoint) {
        const n = Number(mSnooze[1]);
        const mins = /ชม|ชั่วโมง/.test(mSnooze[2]) ? n * 60 : n;
        if (mins > 0) return { type: 'snooze_checkpoint', minutes: Math.min(1440, mins) };
    }
    const wantOff = /(?:(?<!เ)ปิด|หยุด|เงียบ|งด|ไม่ต้องเตือน|เลิกเตือน|ไม่เอาเตือน)/.test(msg);
    const wantOn = /(?:เปิด|เริ่มเตือน|กลับมาเตือน|เอาเตือน)/.test(msg);
    if (wantOff === wantOn) return null; // ambiguous or pure question (e.g. "มีด่านไหม")
    if (isCheckpoint && !isCamera && !isAll) return { type: 'toggle', target: 'checkpoint', enabled: wantOn };
    if (isCamera && !isCheckpoint && !isAll) return { type: 'toggle', target: 'camera', enabled: wantOn };
    if (isAll) return { type: 'toggle', target: 'all', enabled: wantOn };
    return null;
}

function createMapAiCopilot({
    getDiagnostics,
    getTripAnalytics,
    listTrips,
    getTrip,
    updateTrip,
    listPlaces,
    listHazards,
    liveSnapshot,
    routeScan,
    planDeparture,
    applyQuickAlertToggle,
    getAlertStatus,
    getChatHistory,
    saveChatMessage,
    kvGet,
    kvSet,
    fetchImpl = null,
} = {}) {
    function buildLocalInsights(analytics, diag) {
        const p = personaStyleGuide();
        const isTeng = p.id === 'aiteng';
        const km = analytics.totalKm || 0;
        const trips = analytics.tripsCount || 0;
        const fuel = analytics.estFuelThb || Math.round(km * FUEL_BAHT_PER_KM);
        const top = (analytics.topPlaces || []).slice(0, 3).map((x) => x.label).join(', ') || 'ยังไม่มีข้อมูลพอ';
        const overlaps = (diag && diag.geofence && diag.geofence.overlaps) || [];

        const highlights = [
            `วิ่งทั้งหมด ${trips} ทริป รวม ${round(km, 1)} กม. (เฉลี่ย ${trips ? round(km / trips, 1) : 0} กม./ทริป)`,
            `ประเมินค่าน้ำมันช่วงนี้ราว ฿${fuel.toLocaleString()} (อิง ~${FUEL_BAHT_PER_KM} บ./กม.)`,
            `ความเร็วสูงสุด ${Math.round(analytics.maxSpeedKmh || 0)} กม./ชม. · คะแนนการขับ ${analytics.drivingScore}/100`,
            `จุดที่ไปบ่อย: ${top}`,
        ];
        const tips = [];
        if (overlaps.length) {
            const ov = overlaps[0];
            tips.push(isTeng
                ? `หมุด "${ov.a.name}" กับ "${ov.b.name}" แม่งปักทับกันห่างแค่ ${ov.distanceM} ม.! แยกพิกัดหรือปิดเสียงตัวนึงซะ จะได้ไม่เด้งซ้อนกัน`
                : `หมุด "${ov.a.name}" และ "${ov.b.name}" อยู่ห่างกันเพียง ${ov.distanceM} เมตร แนะนำให้ปรับพิกัดหรือปิดเสียงแจ้งเตือนจุดหนึ่งครับ`);
        }
        if ((analytics.maxSpeedKmh || 0) >= 100) {
            tips.push(isTeng
                ? `มึงมีซิ่งแตะ ${Math.round(analytics.maxSpeedKmh)} กม./ชม. ด้วยนะ ระวังกล้องจับความเร็วทางหลวงหน่อย อย่าลืมปักกล้องใหม่ๆ เพิ่มไว้`
                : `พบช่วงความเร็วสูงสุด ${Math.round(analytics.maxSpeedKmh)} กม./ชม. แนะนำเปิดระบบเตือนกล้องและปักจุดกล้องเพิ่มเติมบนเส้นทางประจำครับ`);
        }
        if ((analytics.alertsCount || 0) > 0) {
            tips.push(isTeng
                ? `ช่วงนี้ระบบเตือนด่าน/กล้องช่วยมึงไปแล้ว ${analytics.alertsCount} รอบ ใช้งานได้จริงไม่จกตา`
                : `ระบบเตือนกล้องและด่านตรวจทำงานช่วยแจ้งเตือนไปแล้ว ${analytics.alertsCount} ครั้งในช่วงนี้ครับ`);
        }
        if (!tips.length) {
            tips.push(isTeng
                ? 'บันทึกสถานที่ประจำอย่างบ้านญาติ ปั๊ม หรือร้านประจำเพิ่มพร้อมโน้ตไว้ เวลากูพาไปถึงจะได้เตือนของฝากให้ตรงเป๊ะ!'
                : 'แนะนำบันทึกสถานที่ประจำพร้อมโน้ตเตือนความจำ เพื่อให้ระบบช่วยแจ้งเตือนอัตโนมัติเมื่อเดินทางไปถึงครับ');
        }
        const headline = isTeng
            ? `สรุปการเดินทาง ${analytics.days} วัน: ${trips} ทริป ${round(km, 1)} กม. — ${analytics.drivingScore >= 85 ? 'ขับเรียบร้อยดีว่ะ ไม่ซิ่งมั่ว' : 'มีจังหวะซิ่งบ้าง ระวังด่านกับกล้องด้วยมึง'}`
            : `สรุปการเดินทาง ${analytics.days} วัน: ${trips} ทริป รวม ${round(km, 1)} กม. (คะแนนความปลอดภัย ${analytics.drivingScore}/100) ครับ`;
        return { headline, highlights, tips, riskLevel: (analytics.maxSpeedKmh || 0) >= 110 ? 'medium' : 'low' };
    }

    async function generateInsights({ days = 30, force = false } = {}) {
        const persona = personaStyleGuide();
        const cacheKey = `ai_insights_${days}_${persona.id}`;
        if (!force && typeof kvGet === 'function') {
            const cached = kvGet(cacheKey, null);
            if (cached && cached.at && Date.now() - cached.at < 6 * 3600 * 1000) {
                return { ok: true, cached: true, ...cached };
            }
        }
        const analytics = getTripAnalytics({ days });
        const diag = getDiagnostics();
        const recentTrips = listTrips({ days, limit: 15 }).map((t) => ({
            date: t.date,
            time: `${t.start_hhmm}-${t.end_hhmm}`,
            from: t.start_label,
            via: t.via_label || '',
            to: t.end_label,
            km: t.distance_km,
            min: Math.round(t.duration_min),
            maxKmh: Math.round(t.max_speed_kmh || 0),
            alerts: t.alerts_count || 0,
            category: t.category || '',
        }));
        const fallback = buildLocalInsights(analytics, diag);
        const ai = await callGemini({
            system: `คุณคือ AI ผู้ช่วยวิเคราะห์แผนที่และการเดินทางส่วนตัว\n${persona.instruction}\nตอบเป็น JSON เท่านั้นตามสคีมา: {"headline":"พาดหัวสรุปสั้น 1 ประโยค","highlights":["จุดเด่น/สถิติสำคัญ 3-4 ข้อ"],"tips":["คำแนะนำเชิงรุกที่ใช้ได้จริง 2-3 ข้อ"],"riskLevel":"low|medium|high"}`,
            prompt: `วิเคราะห์ข้อมูลการเดินทาง ${days} วันล่าสุด:\n`
                + `สถิติรวม: ${JSON.stringify({ ...analytics, byDay: undefined })}\n`
                + `หมุดซ้อนทับ/ปัญหา Geofence: ${JSON.stringify((diag.geofence && diag.geofence.overlaps) || [])}\n`
                + `ทริปล่าสุด: ${JSON.stringify(recentTrips)}`,
            json: true,
            fetchImpl,
        });
        const out = {
            at: Date.now(),
            days,
            persona: { id: persona.id, name: persona.name, emoji: persona.emoji },
            source: ai.ok ? ai.model : 'local-engine',
            headline: (ai.ok && ai.parsed.headline) || fallback.headline,
            highlights: (ai.ok && Array.isArray(ai.parsed.highlights) && ai.parsed.highlights.length) ? ai.parsed.highlights.slice(0, 5) : fallback.highlights,
            tips: (ai.ok && Array.isArray(ai.parsed.tips) && ai.parsed.tips.length) ? ai.parsed.tips.slice(0, 4) : fallback.tips,
            riskLevel: (ai.ok && ['low', 'medium', 'high'].includes(ai.parsed.riskLevel)) ? ai.parsed.riskLevel : fallback.riskLevel,
            analytics,
        };
        if (typeof kvSet === 'function') kvSet(cacheKey, out);
        return { ok: true, cached: false, ...out };
    }

    async function briefRoute({ from = 'current', to = '', roundTrip = false, legs = null } = {}) {
        const persona = personaStyleGuide();
        let scanLegs = Array.isArray(legs) && legs.length ? legs : null;
        if (!scanLegs) {
            if (!to) return { ok: false, error: 'กรุณาระบุปลายทาง' };
            const scan = await routeScan({ from, to, roundTrip, fetchImpl });
            if (!scan.ok) return scan;
            scanLegs = scan.legs;
        }
        const totalKm = round(scanLegs.reduce((s, l) => s + (Number(l.distance_km) || 0), 0), 1);
        const totalMin = Math.round(scanLegs.reduce((s, l) => s + (Number(l.duration_min) || 0), 0));
        const allHazards = scanLegs.flatMap((l) => (l.hazards || []).map((h) => ({ leg: l.name, ...h })));
        const cams = allHazards.filter((h) => h.group === 'camera');
        const strictCps = allHazards.filter((h) => h.group === 'checkpoint' && (h.severity || 2) >= 3);
        const cps = allHazards.filter((h) => h.group === 'checkpoint');
        const estFuelThb = Math.round(totalKm * FUEL_BAHT_PER_KM);
        const riskLevel = (cams.length >= 2 || strictCps.length >= 2) ? 'high' : (allHazards.length >= 2 ? 'medium' : 'low');

        const isTeng = persona.id === 'aiteng';
        const fallbackSummary = isTeng
            ? `เส้นทางรวม ${totalKm} กม. (~${totalMin} นาที, ค่าน้ำมันราว ฿${estFuelThb}) เจอกล้อง ${cams.length} จุด ด่านตรวจ ${cps.length} จุด${strictCps.length ? ` (ด่านเข้มงวด ${strictCps.length} จุด อย่าลืมเปิดไฟในเก๋งเตรียมบัตร)` : ''} — ขับคุมความเร็วไว้ดีๆ นะมึง!`
            : `เส้นทางรวม ${totalKm} กม. ประมาณ ${totalMin} นาที (ค่าน้ำมันประมาณ ฿${estFuelThb}) พบกล้อง ${cams.length} จุด และด่านตรวจ ${cps.length} จุด${strictCps.length ? ` (เข้มงวด ${strictCps.length} จุด)` : ''} ครับ`;

        const compactLegs = scanLegs.map((l) => ({
            leg: l.name,
            from: l.from && l.from.label,
            to: l.to && l.to.label,
            km: l.distance_km,
            min: l.duration_min,
            hazards: (l.hazards || []).slice(0, 12).map((h) => ({
                km: round((h.along_m || 0) / 1000, 1),
                type: h.category_th,
                name: h.label || h.name,
                limit: h.maxspeed_kmh || null,
                strict: (h.severity || 2) >= 3,
            })),
        }));

        const ai = await callGemini({
            system: `คุณคือ AI Co-driver ผู้ช่วยวางแผนการขับรถในประเทศไทย (โดยเฉพาะภาคใต้/นราธิวาส/ถนนทางหลวง)\n${persona.instruction}\nตอบเป็น JSON เท่านั้น: {"summary":"สรุปแผนขับรถ 2-3 ประโยคชัดเจน","voiceBrief":"ข้อความสั้น 1-2 ประโยคสำหรับอ่านออกเสียงก่อนออกรถ","watchPoints":["จุดที่ต้องระวังเป็นพิเศษสูงสุด 4 ข้อ"],"recommendedSpeedKmh":85,"estFuelThb":${estFuelThb},"riskLevel":"low|medium|high"}`,
            prompt: `สรุปจุดเสี่ยงและคำแนะนำการขับรถสำหรับเส้นทางนี้:\n${JSON.stringify(compactLegs)}`,
            json: true,
            fetchImpl,
        });

        const defaultWatch = allHazards.slice(0, 4).map((h) => `${h.icon || '⚠️'} [${h.leg}] กม. ${round((h.along_m || 0) / 1000, 1)} ${h.label || h.name || h.category_th}${h.maxspeed_kmh ? ` (จำกัด ${h.maxspeed_kmh})` : ''}${(h.severity || 2) >= 3 ? ' — เข้มงวด' : ''}`);
        return {
            ok: true,
            source: ai.ok ? ai.model : 'local-engine',
            persona: { id: persona.id, name: persona.name, emoji: persona.emoji },
            totalKm,
            totalMin,
            estFuelThb: (ai.ok && Number(ai.parsed.estFuelThb)) || estFuelThb,
            recommendedSpeedKmh: (ai.ok && Number(ai.parsed.recommendedSpeedKmh)) || (cams.length ? Math.min(...cams.map((c) => c.maxspeed_kmh || 90)) : 90),
            riskLevel: (ai.ok && ['low', 'medium', 'high'].includes(ai.parsed.riskLevel)) ? ai.parsed.riskLevel : riskLevel,
            summary: (ai.ok && ai.parsed.summary) || fallbackSummary,
            voiceBrief: (ai.ok && ai.parsed.voiceBrief) || fallbackSummary,
            watchPoints: (ai.ok && Array.isArray(ai.parsed.watchPoints) && ai.parsed.watchPoints.length) ? ai.parsed.watchPoints.slice(0, 5) : (defaultWatch.length ? defaultWatch : [isTeng ? 'ไม่มีกล้อง/ด่านในฐานข้อมูล แต่ยังต้องตาไวไว้นะมึง' : 'ไม่พบกล้องหรือด่านในฐานข้อมูลบนเส้นทางนี้ครับ']),
        };
    }

    async function enrichTrip(tripId) {
        const trip = getTrip(tripId);
        if (!trip) return { ok: false, error: 'ไม่พบทริปนี้' };
        const persona = personaStyleGuide();
        const isLoop = trip.start_label && trip.end_label && trip.start_label === trip.end_label;
        const defaultCat = trip.distance_km >= 30 ? 'travel' : (trip.duration_min <= 20 && isLoop ? 'errand' : 'other');
        const defaultTitle = isLoop
            ? (trip.via_label ? `วนธุระผ่าน ${trip.via_label}` : `เดินทางไป-กลับ (${trip.start_label.replace(/^[^\s]+\s/, '')})`)
            : `${trip.start_label} → ${trip.end_label}`;
        const estFuel = Math.round(trip.distance_km * FUEL_BAHT_PER_KM);
        const fallbackSummary = persona.id === 'aiteng'
            ? `วิ่งไป ${trip.distance_km} กม. ใช้เวลา ${Math.round(trip.duration_min)} นาที (ขับจริง ${Math.round(trip.moving_min)} นาที) ความเร็วสูงสุด ${Math.round(trip.max_speed_kmh || 0)} กม./ชม. ค่าน้ำมันราว ฿${estFuel}${trip.alerts_count ? ` เจอแจ้งเตือน ${trip.alerts_count} จุด` : ''}`
            : `ระยะทาง ${trip.distance_km} กม. ใช้เวลา ${Math.round(trip.duration_min)} นาที ความเร็วสูงสุด ${Math.round(trip.max_speed_kmh || 0)} กม./ชม. ประเมินค่าน้ำมันราว ฿${estFuel} ครับ`;

        const ai = await callGemini({
            system: `คุณคือ AI ช่วยจัดระเบียบและสรุปบันทึกการเดินทาง\n${persona.instruction}\nตอบเป็น JSON เท่านั้น: {"title":"ชื่อทริปภาษาไทยสั้นๆ น่าอ่าน ไม่เกิน 45 ตัวอักษร","category":"work|family|errand|travel|food|health|other","tags":["แท็กสั้น 1-3 คำ"],"summary":"สรุปทริป 1-2 ประโยค กระชับได้ใจความ"}`,
            prompt: `ทริปวันที่ ${trip.date} เวลา ${trip.start_hhmm}–${trip.end_hhmm}\nต้นทาง: ${trip.start_label}\nจุดแวะ/ไกลสุด: ${trip.via_label || '-'}\nปลายทาง: ${trip.end_label}\nระยะทาง: ${trip.distance_km} กม., เวลาทั้งหมด: ${trip.duration_min} นาที, เคลื่อนที่จริง: ${trip.moving_min} นาที, ความเร็วเฉลี่ย: ${trip.avg_speed_kmh || '-'} กม./ชม., สูงสุด: ${trip.max_speed_kmh || '-'} กม./ชม., แจ้งเตือนระหว่างทาง: ${trip.alerts_count || 0} ครั้ง, โน้ตเดิม: ${trip.notes || '-'}`,
            json: true,
            fetchImpl,
        });

        const VALID_CATS = ['work', 'family', 'errand', 'travel', 'food', 'health', 'other'];
        const patch = {
            title: (ai.ok && ai.parsed.title ? String(ai.parsed.title) : defaultTitle).slice(0, 80),
            category: (ai.ok && VALID_CATS.includes(ai.parsed.category)) ? ai.parsed.category : defaultCat,
            tags: (ai.ok && Array.isArray(ai.parsed.tags) && ai.parsed.tags.length)
                ? ai.parsed.tags.map((x) => String(x).trim().slice(0, 24)).filter(Boolean).slice(0, 5)
                : [trip.date.slice(0, 7), isLoop ? 'ไป-กลับ' : 'เที่ยวเดียว'],
            ai_summary: (ai.ok && ai.parsed.summary ? String(ai.parsed.summary) : fallbackSummary).slice(0, 400),
            fuel_cost_thb: trip.fuel_cost_thb != null ? trip.fuel_cost_thb : estFuel,
        };
        const updated = updateTrip(trip.id, patch);
        return { ok: true, source: ai.ok ? ai.model : 'local-engine', trip: updated };
    }

    async function ask({ message = '' } = {}) {
        const q = String(message || '').trim().slice(0, 600);
        if (!q) return { ok: false, error: 'กรุณาพิมพ์คำถามหรือคำสั่ง' };
        const persona = personaStyleGuide();
        const isTeng = persona.id === 'aiteng';
        const live = liveSnapshot();
        const diag = getDiagnostics();
        const analytics = getTripAnalytics({ days: 30 });
        const places = listPlaces();
        const trips = listTrips({ days: 30, limit: 12 });

        // 0) Direct control intents: toggle/snooze checkpoint or camera alerts right from AI chat!
        const ctrl = detectControlIntent(q);
        if (ctrl && typeof applyQuickAlertToggle === 'function') {
            let out = null;
            if (ctrl.type === 'snooze_checkpoint') {
                out = applyQuickAlertToggle({ checkpointSnoozeMin: ctrl.minutes });
            } else if (ctrl.target === 'checkpoint') {
                out = applyQuickAlertToggle({ checkpointAlertsEnabled: ctrl.enabled });
            } else if (ctrl.target === 'camera') {
                out = applyQuickAlertToggle({ cameraAlertsEnabled: ctrl.enabled });
            } else if (ctrl.target === 'all') {
                out = applyQuickAlertToggle({ alertsEnabled: ctrl.enabled });
            }
            if (out && out.ok) {
                const st = out.alertStatus;
                let reply = '';
                if (ctrl.type === 'snooze_checkpoint') {
                    reply = isTeng
                        ? `จัดให้แล้วโว้ย! กูพักเสียงเตือนด่านตรวจให้ ${ctrl.minutes} นาที (ถึง ${st.checkpointSnoozeUntilHHMM} น.) ขี่รถสบายหูได้เลย เดี๋ยวครบเวลามันเปิดคืนให้เอง!`
                        : `พักการแจ้งเตือนด่านตรวจให้แล้ว ${ctrl.minutes} นาที (ถึงเวลา ${st.checkpointSnoozeUntilHHMM} น.) ครับ`;
                } else if (ctrl.target === 'checkpoint') {
                    reply = ctrl.enabled
                        ? (isTeng ? 'เปิดเสียงแจ้งเตือนด่านตรวจให้แล้วนะมึง (ระบบกันเตือนรัว + เช็กถนนจริง OSRM ทำงานพร้อมกัน!)' : 'เปิดการแจ้งเตือนด่านตรวจเรียบร้อยแล้วครับ')
                        : (isTeng ? 'ปิดแจ้งเตือนด่านตรวจให้แล้วโว้ย! ขี่มอเตอร์ไซค์ใส่หูฟังสบายหูได้เลย ส่วนเตือนกล้องจับความเร็วยังเปิดดูแลให้เหมือนเดิมนะมึง' : 'ปิดการแจ้งเตือนด่านตรวจเรียบร้อยแล้วครับ ส่วนเตือนกล้องจับความเร็วยังคงทำงานตามปกติครับ');
                } else if (ctrl.target === 'camera') {
                    reply = ctrl.enabled
                        ? (isTeng ? 'เปิดแจ้งเตือนกล้องจับความเร็วให้แล้วโว้ย!' : 'เปิดการแจ้งเตือนกล้องจับความเร็วแล้วครับ')
                        : (isTeng ? 'ปิดแจ้งเตือนกล้องจับความเร็วให้แล้ว ระวังเท้าขวาตัวเองด้วยนะมึง!' : 'ปิดการแจ้งเตือนกล้องจับความเร็วแล้วครับ');
                } else {
                    reply = ctrl.enabled
                        ? (isTeng ? 'เปิดระบบเตือนขับรถทั้งหมดให้แล้วโว้ย!' : 'เปิดระบบแจ้งเตือนขณะขับรถทั้งหมดแล้วครับ')
                        : (isTeng ? 'ปิดระบบเตือนขับรถทั้งหมดให้แล้ว เงียบกริบแน่นอน!' : 'ปิดระบบแจ้งเตือนขณะขับรถทั้งหมดแล้วครับ');
                }
                const mapAction = { type: 'settings_updated', settings: out.settings, alertStatus: st };
                if (typeof saveChatMessage === 'function') {
                    saveChatMessage('user', q);
                    saveChatMessage('assistant', reply, mapAction);
                }
                return {
                    ok: true,
                    reply,
                    source: 'map-control',
                    persona: { id: persona.id, name: persona.name, emoji: persona.emoji },
                    mapAction,
                };
            }
        }

        // Execute live route / departure tools when user asks about going somewhere
        let mapAction = null;
        let toolContext = null;
        const intent = detectRouteIntent(q);
        if (intent) {
            try {
                if (intent.arriveBy) {
                    const plan = await planDeparture({ to: intent.to, arriveBy: intent.arriveBy, fetchImpl });
                    if (plan && plan.ok) {
                        toolContext = { type: 'departure_plan', plan: { ...plan, route: { ...plan.route, geometry: undefined } } };
                        mapAction = { type: 'show_route', legs: [plan.route], plan: { leaveHHMM: plan.leaveHHMM, arriveHHMM: plan.arriveHHMM, message_th: plan.message_th } };
                    }
                } else {
                    const scan = await routeScan({ to: intent.to, roundTrip: intent.roundTrip, fetchImpl });
                    if (scan && scan.ok) {
                        toolContext = { type: 'route_scan', summary: scan.summary_th, legs: scan.legs.map((l) => ({ name: l.name, from: l.from.label, to: l.to.label, km: l.distance_km, min: l.duration_min, hazards: l.hazards.length })) };
                        mapAction = { type: 'show_route', legs: scan.legs };
                    }
                }
            } catch (_) {}
        }

        const context = {
            live: live.fix ? {
                location: live.fix.label,
                lat: round(live.fix.lat, 5),
                lng: round(live.fix.lng, 5),
                ageSec: live.fix.ageSec,
                speedKmh: live.motion && live.motion.speedKmh,
                driving: live.driving && live.driving.active,
                ahead: (live.ahead || []).map((h) => `${h.category_th} ${h.name || ''} (${h.distance_m}m)`),
            } : null,
            alertStatus: typeof getAlertStatus === 'function' ? getAlertStatus() : (live.alertStatus || null),
            diagnostics: {
                appVersion: diag.telemetry && diag.telemetry.appVersion,
                overlaps: (diag.geofence && diag.geofence.overlaps) || [],
                mutedCount: (diag.geofence && diag.geofence.mutedPlaceIds && diag.geofence.mutedPlaceIds.length) || 0,
            },
            places: places.map((p) => ({ name: p.name, category: p.category, radius_m: p.radius_m, notes: p.notes || '' })),
            stats30d: {
                trips: analytics.tripsCount,
                km: analytics.totalKm,
                estFuelThb: analytics.estFuelThb,
                maxKmh: analytics.maxSpeedKmh,
                score: analytics.drivingScore,
            },
            recentTrips: trips.slice(0, 8).map((t) => ({
                id: t.id, date: t.date, time: `${t.start_hhmm}-${t.end_hhmm}`,
                title: t.title || `${t.start_label} → ${t.end_label}`,
                km: t.distance_km, min: Math.round(t.duration_min), maxKmh: Math.round(t.max_speed_kmh || 0),
            })),
            ...(toolContext ? { liveToolResult: toolContext } : {}),
        };

        const history = typeof getChatHistory === 'function' ? getChatHistory(6) : [];
        const histText = history.length
            ? `บทสนทนาก่อนหน้า:\n${history.map((m) => `${m.role === 'user' ? 'ผู้ใช้' : persona.name}: ${m.text}`).join('\n')}\n\n`
            : '';

        const ai = await callGemini({
            system: `คุณคือ AI Map Copilot ผู้ช่วยประจำแผนที่ส่วนตัวและระบบติดตามการเดินทาง Homelab\n${persona.instruction}\nตอบกระชับ อ่านง่าย เป็นข้อๆ เมื่อเหมาะสม อ้างอิงตัวเลขจริงจากบริบทเท่านั้น ห้ามแต่งข้อมูลเอง`,
            prompt: `${histText}ข้อมูลแผนที่สด:\n${JSON.stringify(context)}\n\nคำถาม/คำสั่งผู้ใช้: ${q}`,
            json: false,
            fetchImpl,
        });

        let reply = ai.ok ? ai.text : '';
        if (!reply) {
            if (toolContext && toolContext.type === 'departure_plan') {
                reply = toolContext.plan.message_th;
            } else if (toolContext && toolContext.type === 'route_scan') {
                reply = toolContext.summary;
            } else if (/ทับซ้อน|ซ้ำ|บ้าน|ที่ทำงาน|geofence|พูดซ้ำ|สุขภาพ|ระบบ/i.test(q)) {
                const ovs = context.diagnostics.overlaps;
                reply = ovs.length
                    ? (isTeng
                        ? `เช็กแล้วมึง! แอปตอนนี้ v${context.diagnostics.appVersion || '?'} แต่มีหมุดทับซ้อนกัน ${ovs.length} คู่: "${ovs[0].a.name}" กับ "${ovs[0].b.name}" ห่างกันแค่ ${ovs[0].distanceM} ม. ตอนนี้กูกันพูดซ้อนให้ฝั่งเซิร์ฟเวอร์แล้ว แต่แนะนำให้แก้พิกัดหรือปิดเสียงสักอันในแท็บ 📍 หมุด!`
                        : `ตรวจสอบแล้วครับ แอปเวอร์ชัน ${context.diagnostics.appVersion || '-'} พบหมุดซ้อนทับ ${ovs.length} คู่ เช่น "${ovs[0].a.name}" และ "${ovs[0].b.name}" ห่างกัน ${ovs[0].distanceM} เมตร ระบบฝั่งเซิร์ฟเวอร์ป้องกันการพูดซ้ำแล้ว แต่แนะนำปรับพิกัดหรือปิดเสียงในแท็บหมุดครับ`)
                    : (isTeng ? 'ระบบแผนที่และ Geofence ตอนนี้ปกติ ไม่มีหมุดทับซ้อนแล้วโว้ย!' : 'ระบบแผนที่และ Geofence ปกติ ไม่พบหมุดซ้อนทับครับ');
            } else {
                reply = isTeng
                    ? `ตอนนี้มึงอยู่แถว ${context.live ? context.live.location : 'ไม่ทราบพิกัด'} · 30 วันล่าสุดวิ่งไป ${analytics.tripsCount} ทริป รวม ${analytics.totalKm} กม. (ค่าน้ำมันราว ฿${analytics.estFuelThb}) คะแนนขับ ${analytics.drivingScore}/100 — ลองถามเส้นทางเช่น "ไปนราธิวาสมีด่านไหม" หรือ "ไปหาดใหญ่ถึง 17:00 ต้องออกกี่โมง" ได้เลย!`
                    : `ตำแหน่งปัจจุบัน: ${context.live ? context.live.location : 'ไม่พบพิกัด'} · รอบ 30 วันเดินทาง ${analytics.tripsCount} ทริป รวม ${analytics.totalKm} กม. (ประมาณค่าน้ำมัน ฿${analytics.estFuelThb}) ครับ`;
            }
        }

        if (typeof saveChatMessage === 'function') {
            saveChatMessage('user', q);
            saveChatMessage('assistant', reply, mapAction);
        }

        return {
            ok: true,
            reply,
            source: ai.ok ? ai.model : 'local-engine',
            persona: { id: persona.id, name: persona.name, emoji: persona.emoji },
            mapAction,
        };
    }

    return {
        generateInsights,
        briefRoute,
        enrichTrip,
        ask,
        detectRouteIntent,
        detectControlIntent,
    };
}

module.exports = { createMapAiCopilot, detectRouteIntent, detectControlIntent };
