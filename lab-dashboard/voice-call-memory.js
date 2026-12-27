'use strict';
// Voice call memory — สรุปใจความรายสาย (วันที่/เวลา/เรื่องที่คุย/สิ่งที่สั่ง) จาก transcript ดิบของ voice-call-log
// เพื่อให้ผู้ช่วยทุกตัว (สายโทร Live/lite/agy + ทีม AI ในห้องแชท) รู้ว่าเคยคุยอะไรกับนายท่านมาบ้าง
// ไฟล์: ~/.gemini/voice-call/call-memory.json (ข้อมูลเต็ม) + CALL-MEMORY.md (สรุปอ่านง่ายสำหรับเอเจนต์อื่น)
// สรุปเมื่อสายเงียบเกิน idleMs (ถือว่าจบสาย) — ถ้ามีข้อความใหม่ต่อในสายเดิมจะสรุปใหม่ทับ

const fs = require('fs');
const fsp = fs.promises;
const os = require('os');
const path = require('path');

const DEFAULT_DIR = process.env.VOICE_CALL_MEMORY_DIR || path.join(os.homedir(), '.gemini', 'voice-call');
const RETENTION_DAYS = 90;
const IDLE_MS = 4 * 60 * 1000;
const MAX_PER_TICK = 6;
const MAX_ATTEMPTS = 3;
const TRANSCRIPT_CHARS = 12000;

function clip(s, n) {
    const t = String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
    return t.length > n ? t.slice(0, n - 1) + '…' : t;
}

function thaiWhen(iso) {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    const date = d.toLocaleDateString('th-TH', { timeZone: 'Asia/Bangkok', day: 'numeric', month: 'short', year: '2-digit' });
    const time = d.toLocaleTimeString('th-TH', { timeZone: 'Asia/Bangkok', hour: '2-digit', minute: '2-digit', hour12: false });
    return `${date} ${time} น.`;
}

function minutesBetween(a, b) {
    const ms = new Date(b) - new Date(a);
    return Number.isFinite(ms) && ms > 0 ? Math.max(1, Math.round(ms / 60000)) : 1;
}

// แปลง transcript ดิบเป็นข้อความสำหรับให้โมเดลสรุป
function transcriptText(entries, userName = 'นายท่าน', aiName = 'ผู้ช่วย') {
    const lines = [];
    for (const r of entries) {
        const t = new Date(r.at).toLocaleTimeString('th-TH', { timeZone: 'Asia/Bangkok', hour: '2-digit', minute: '2-digit', hour12: false });
        if (r.role === 'user') lines.push(`[${t}] ${userName}: ${clip(r.text, 600)}`);
        else if (r.role === 'model') lines.push(`[${t}] ${aiName}: ${clip(r.text, 600)}`);
        else if (r.role === 'tool') lines.push(`[${t}] (เครื่องมือ ${r.tool || ''} ${clip(r.args || '', 160)} → ${clip(r.result || '', 200)})`);
    }
    let text = lines.join('\n');
    if (text.length > TRANSCRIPT_CHARS) {
        // เก็บหัว+ท้ายสาย (คำสั่งแรก + ข้อสรุปสุดท้ายสำคัญสุด)
        const half = Math.floor(TRANSCRIPT_CHARS / 2);
        text = `${text.slice(0, half)}\n…(ตัดช่วงกลาง)…\n${text.slice(-half)}`;
    }
    return text;
}

// สรุปสำรองแบบไม่ใช้ AI (กรณี API ล่ม) — ข้อความแรก/สุดท้ายของนายท่าน + เครื่องมือที่เรียก
function heuristicSummary(entries) {
    const users = entries.filter((r) => r.role === 'user').map((r) => clip(r.text, 140));
    const tools = [...new Set(entries.filter((r) => r.role === 'tool' && r.tool).map((r) => r.tool))];
    const parts = [];
    if (users.length) parts.push(`นายท่านพูดว่า "${users[0]}"`);
    if (users.length > 1) parts.push(`และสุดท้าย "${users[users.length - 1]}"`);
    if (tools.length) parts.push(`(เรียกเครื่องมือ: ${tools.join(', ')})`);
    return {
        title: clip(users[0] || 'สายสั้น', 60),
        summary: parts.join(' ') || 'สายสั้น ไม่มีบทสนทนาสาระ',
        topics: [],
        actions: tools.map((t) => `เรียก ${t}`),
        followUps: [],
    };
}

function createVoiceCallMemory({
    callLog,
    summarize = null, // async (transcriptText, meta) => { title, summary, topics[], actions[], followUps[] }
    dir = DEFAULT_DIR,
    idleMs = IDLE_MS,
    retentionDays = RETENTION_DAYS,
    now = () => Date.now(),
    names = () => ({ user: 'นายท่าน', ai: 'ผู้ช่วย' }),
} = {}) {
    if (!callLog) throw new Error('voice-call-memory ต้องมี callLog');
    const file = path.join(dir, 'call-memory.json');
    const mdFile = path.join(dir, 'CALL-MEMORY.md');
    let db = null; // { version, sessions: { [id]: rec } }
    let busy = null;
    let timer = null;

    function loadSync() {
        if (db) return db;
        try {
            const j = JSON.parse(fs.readFileSync(file, 'utf8'));
            db = j && typeof j.sessions === 'object' ? j : { version: 1, sessions: {} };
        } catch (_) {
            db = { version: 1, sessions: {} };
        }
        return db;
    }

    function sorted() {
        return Object.values(loadSync().sessions).sort((a, b) => (a.startedAt < b.startedAt ? 1 : -1));
    }

    function renderMarkdown(list) {
        const out = [
            '# 📞 Voice Call Memory — สรุปการคุยโทรศัพท์กับผู้ช่วย AI',
            '',
            `อัปเดตอัตโนมัติจาก lab-dashboard (voice-call-memory.js) · เก็บ ${retentionDays} วัน · ใหม่สุดอยู่บน`,
            'ข้อมูลเต็ม: ~/.gemini/voice-call/call-memory.json · บทสนทนาดิบ: ~/.gemini/voice-call/transcripts/YYYY-MM-DD.jsonl',
            'ค้นจาก CLI: call-memory [คำค้น] · API: GET /api/voice/call-memory?q=',
            '',
        ];
        let day = '';
        for (const r of list) {
            const d = new Date(r.startedAt).toLocaleDateString('th-TH', { timeZone: 'Asia/Bangkok', weekday: 'short', day: 'numeric', month: 'long', year: 'numeric' });
            if (d !== day) { out.push(`## ${d}`, ''); day = d; }
            const t = new Date(r.startedAt).toLocaleTimeString('th-TH', { timeZone: 'Asia/Bangkok', hour: '2-digit', minute: '2-digit', hour12: false });
            out.push(`### ${t} น. · ${r.title || 'สายโทร'} (${r.mode}/${r.source}, ~${r.durationMin} นาที)`);
            out.push(r.summary || '');
            if (r.actions && r.actions.length) out.push(`- สั่ง/ทำ: ${r.actions.join('; ')}`);
            if (r.followUps && r.followUps.length) out.push(`- ค้างไว้/ต้องตามต่อ: ${r.followUps.join('; ')}`);
            out.push(`- session: \`${r.session}\``, '');
        }
        return out.join('\n');
    }

    async function save() {
        const d = loadSync();
        const cutoff = new Date(now() - retentionDays * 86400000).toISOString();
        for (const [id, r] of Object.entries(d.sessions)) if (r.startedAt < cutoff) delete d.sessions[id];
        await fsp.mkdir(dir, { recursive: true, mode: 0o700 });
        const tmp = `${file}.tmp`;
        await fsp.writeFile(tmp, JSON.stringify(d, null, 1), { mode: 0o600 });
        await fsp.rename(tmp, file);
        await fsp.writeFile(mdFile, renderMarkdown(sorted()), { mode: 0o600 });
    }

    async function summarizeOne(meta) {
        const entries = await callLog.getSession(meta.session);
        const talk = entries.filter((r) => r.role === 'user' || r.role === 'model');
        const n = names();
        const prev = loadSync().sessions[meta.session];
        const attempts = (prev && prev.endedAt === meta.endedAt ? prev.attempts || 0 : 0) + 1;
        let out = null;
        let by = 'heuristic';
        if (summarize && talk.length) {
            try {
                out = await summarize(transcriptText(entries, n.user, n.ai), { ...meta, when: thaiWhen(meta.startedAt) });
                if (out && out.summary) by = 'ai';
                else out = null;
            } catch (err) {
                console.warn('[call-memory] summarize failed:', err.message);
            }
        }
        if (!out) out = heuristicSummary(entries);
        loadSync().sessions[meta.session] = {
            session: meta.session,
            startedAt: meta.startedAt,
            endedAt: meta.endedAt,
            durationMin: minutesBetween(meta.startedAt, meta.endedAt),
            mode: meta.mode,
            source: meta.source,
            messages: meta.messages,
            tools: meta.tools,
            title: clip(out.title, 80),
            summary: clip(out.summary, 700),
            topics: (Array.isArray(out.topics) ? out.topics : []).map((t) => clip(t, 40)).slice(0, 8),
            actions: (Array.isArray(out.actions) ? out.actions : []).map((t) => clip(t, 160)).slice(0, 8),
            followUps: (Array.isArray(out.followUps) ? out.followUps : []).map((t) => clip(t, 160)).slice(0, 6),
            by,
            attempts,
            summarizedAt: new Date(now()).toISOString(),
        };
        return by;
    }

    // สรุปสายที่จบแล้ว (เงียบเกิน idleMs) และยังไม่มีสรุป/มีข้อความใหม่หลังสรุปล่าสุด
    async function summarizePending({ force = false, limit = MAX_PER_TICK, session = '' } = {}) {
        if (busy) return busy;
        busy = (async () => {
            const metas = await callLog.listSessions({ days: retentionDays });
            const d = loadSync();
            const cutoffIdle = new Date(now() - (force ? 0 : idleMs)).toISOString();
            const todo = metas.filter((m) => {
                if (session && m.session !== session) return false;
                if (m.endedAt > cutoffIdle) return false; // ยังคุยอยู่
                const r = d.sessions[m.session];
                if (!r) return true;
                if (r.endedAt !== m.endedAt) return true; // มีข้อความใหม่หลังสรุป
                return r.by === 'heuristic' && (r.attempts || 0) < MAX_ATTEMPTS && Boolean(summarize);
            }).slice(0, Math.max(1, limit));
            const done = { ai: 0, heuristic: 0 };
            for (const m of todo) done[await summarizeOne(m)] += 1;
            if (todo.length) await save();
            return { ok: true, summarized: todo.length, ...done, pending: Math.max(0, metas.length - Object.keys(d.sessions).length) };
        })();
        try { return await busy; } finally { busy = null; }
    }

    // บริบทสั้นสำหรับแปะใน system prompt ของสายใหม่ (sync — ใช้ cache ในหน่วยความจำ)
    function recentDigest({ limit = 8, maxChars = 2000, excludeSession = '' } = {}) {
        const lines = [];
        let used = 0;
        for (const r of sorted()) {
            if (r.session === excludeSession) continue;
            // สายทักทาย/ลาสั้นๆ ไม่มีคำสั่งหรือเรื่องค้าง → ไม่เปลืองที่ในคำสั่งระบบ (ยังค้นได้ผ่าน recall)
            if ((r.messages || 0) <= 2 && !(r.actions && r.actions.length) && !(r.followUps && r.followUps.length)) continue;
            const follow = r.followUps && r.followUps.length ? ` [ค้าง: ${r.followUps.join('; ')}]` : '';
            const line = `- ${thaiWhen(r.startedAt)} (~${r.durationMin} นาที): ${r.summary}${follow}`;
            if (used + line.length > maxChars) break;
            lines.push(line);
            used += line.length;
            if (lines.length >= limit) break;
        }
        return lines.join('\n');
    }

    // ค้นความจำสายเก่า: ค้นในสรุป + ในบทสนทนาดิบ (ได้ประโยคจริงพร้อมเวลา)
    async function recall({ query = '', days = 30, limit = 6 } = {}) {
        const q = String(query || '').trim().toLowerCase();
        const words = q.split(/\s+/).filter((w) => w.length > 1);
        const since = new Date(now() - Math.max(1, Math.min(retentionDays, Number(days) || 30)) * 86400000).toISOString();
        const list = sorted().filter((r) => r.startedAt >= since);
        const hay = (r) => `${r.title} ${r.summary} ${(r.topics || []).join(' ')} ${(r.actions || []).join(' ')} ${(r.followUps || []).join(' ')}`.toLowerCase();
        let hits = q ? list.filter((r) => words.some((w) => hay(r).includes(w))) : list;
        const quotes = [];
        if (q) {
            const metas = await callLog.listSessions({ days, q: words[0] || q });
            for (const m of metas.slice(0, limit)) {
                const entries = await callLog.getSession(m.session);
                for (const e of entries) {
                    if ((e.role === 'user' || e.role === 'model') && words.some((w) => String(e.text).toLowerCase().includes(w))) {
                        quotes.push({ when: thaiWhen(e.at), who: e.role === 'user' ? 'user' : 'ai', text: clip(e.text, 220), session: e.session });
                        if (quotes.length >= limit * 2) break;
                    }
                }
                if (!hits.some((h) => h.session === m.session) && loadSync().sessions[m.session]) hits.push(loadSync().sessions[m.session]);
            }
            hits.sort((a, b) => (a.startedAt < b.startedAt ? 1 : -1));
        }
        return {
            ok: true,
            query,
            totalCalls: list.length,
            calls: hits.slice(0, limit).map((r) => ({
                when: thaiWhen(r.startedAt), durationMin: r.durationMin, title: r.title, summary: r.summary,
                actions: r.actions, followUps: r.followUps, session: r.session,
            })),
            quotes: quotes.slice(0, limit * 2),
        };
    }

    function list({ limit = 50, q = '' } = {}) {
        const needle = String(q || '').trim().toLowerCase();
        return sorted().filter((r) => !needle || `${r.title} ${r.summary} ${(r.topics || []).join(' ')} ${(r.actions || []).join(' ')}`.toLowerCase().includes(needle)).slice(0, limit);
    }

    function start({ intervalMs = 2 * 60 * 1000 } = {}) {
        loadSync();
        if (timer) return;
        const tick = () => summarizePending().catch((e) => console.warn('[call-memory] tick:', e.message));
        setTimeout(tick, 20000).unref?.();
        timer = setInterval(tick, intervalMs);
        if (timer.unref) timer.unref();
    }

    function stop() {
        if (timer) clearInterval(timer);
        timer = null;
    }

    return { summarizePending, recentDigest, recall, list, start, stop, file, mdFile, renderMarkdown };
}

module.exports = { createVoiceCallMemory, transcriptText, heuristicSummary, thaiWhen };
