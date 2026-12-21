'use strict';
// Voice call transcript log — เก็บบทสนทนาทุกสายไว้ตรวจสอบย้อนหลัง 90 วัน แล้วลบทิ้งอัตโนมัติ
// ไฟล์: ~/.gemini/voice-call/transcripts/YYYY-MM-DD.jsonl (วันตามเวลา Asia/Bangkok), 1 บรรทัด = 1 เหตุการณ์
// ไม่เก็บภาพ/เสียง — เฉพาะข้อความ (ถอดเสียงนายท่าน, คำตอบวาฮิด, เครื่องมือที่เรียก)

const fs = require('fs');
const fsp = fs.promises;
const os = require('os');
const path = require('path');

const DEFAULT_DIR = process.env.VOICE_CALL_LOG_DIR || path.join(os.homedir(), '.gemini', 'voice-call', 'transcripts');
const RETENTION_DAYS = 90;
const MAX_TEXT = 4000;
const FILE_RE = /^(\d{4}-\d{2}-\d{2})\.jsonl$/;
const ROLES = new Set(['user', 'model', 'tool', 'sys']);

function bangkokDay(ms = Date.now()) {
    return new Date(ms).toLocaleDateString('en-CA', { timeZone: 'Asia/Bangkok' });
}

function clipText(s, n = MAX_TEXT) {
    const t = String(s == null ? '' : s);
    return t.length > n ? t.slice(0, n - 1) + '…' : t;
}

// ตัดผลลัพธ์เครื่องมือให้สั้นพอสำหรับตรวจสอบ (ไม่เก็บ data URI / ข้อมูลก้อนใหญ่)
function compactJson(v, n = 600) {
    let s;
    try { s = JSON.stringify(v); } catch (_) { s = String(v); }
    if (s == null) return '';
    s = s.replace(/data:[a-z]+\/[a-z0-9.+-]+;base64,[A-Za-z0-9+/=]+/gi, '[data-uri]');
    return clipText(s, n);
}

function createVoiceCallLog({ dir = DEFAULT_DIR, retentionDays = RETENTION_DAYS, now = () => Date.now() } = {}) {
    let lastPurgeDay = '';
    let timer = null;

    async function purge() {
        const cutoff = bangkokDay(now() - retentionDays * 86400000); // วันที่เก่ากว่านี้ (ไม่รวม) ถูกลบ
        let removed = 0;
        let names = [];
        try { names = await fsp.readdir(dir); } catch (_) { return { removed: 0, cutoff }; }
        for (const name of names) {
            const m = FILE_RE.exec(name);
            if (!m || m[1] >= cutoff) continue;
            try { await fsp.unlink(path.join(dir, name)); removed += 1; } catch (_) {}
        }
        lastPurgeDay = bangkokDay(now());
        return { removed, cutoff };
    }

    async function append(entry = {}) {
        const role = ROLES.has(entry.role) ? entry.role : 'sys';
        const text = clipText(entry.text).trim();
        if (!text && !entry.tool) return false;
        const ts = now();
        const rec = {
            at: new Date(ts).toISOString(),
            session: clipText(entry.session, 64) || 'unknown',
            mode: entry.mode === 'live' ? 'live' : 'lite',
            source: clipText(entry.source, 24) || 'web',
            role,
            text,
        };
        if (entry.tool) {
            rec.tool = clipText(entry.tool, 64);
            if (entry.args !== undefined) rec.args = compactJson(entry.args);
            if (entry.result !== undefined) rec.result = compactJson(entry.result);
        }
        await fsp.mkdir(dir, { recursive: true, mode: 0o700 });
        await fsp.appendFile(path.join(dir, `${bangkokDay(ts)}.jsonl`), JSON.stringify(rec) + '\n', { mode: 0o600 });
        if (lastPurgeDay !== bangkokDay(ts)) purge().catch(() => {}); // วันใหม่ → ล้างของเก่า 1 ครั้ง
        return true;
    }

    async function readDay(day) {
        let raw = '';
        try { raw = await fsp.readFile(path.join(dir, `${day}.jsonl`), 'utf8'); } catch (_) { return []; }
        const out = [];
        for (const line of raw.split('\n')) {
            if (!line) continue;
            try { out.push(JSON.parse(line)); } catch (_) {}
        }
        return out;
    }

    async function listDays() {
        let names = [];
        try { names = await fsp.readdir(dir); } catch (_) { return []; }
        return names.map((n) => FILE_RE.exec(n)).filter(Boolean).map((m) => m[1]).sort();
    }

    // รายการสายย้อนหลัง (ใหม่สุดก่อน): session, ช่วงเวลา, จำนวนข้อความ, ข้อความแรกของนายท่าน
    async function listSessions({ days = RETENTION_DAYS, q = '' } = {}) {
        const want = (await listDays()).slice(-Math.max(1, Math.min(RETENTION_DAYS, Number(days) || RETENTION_DAYS)));
        const needle = String(q || '').trim().toLowerCase();
        const map = new Map();
        for (const day of want) {
            for (const r of await readDay(day)) {
                let s = map.get(r.session);
                if (!s) {
                    s = { session: r.session, mode: r.mode, source: r.source, startedAt: r.at, endedAt: r.at, messages: 0, tools: 0, firstUser: '', match: !needle };
                    map.set(r.session, s);
                }
                s.endedAt = r.at;
                if (r.mode === 'live') s.mode = 'live';
                if (r.role === 'tool') s.tools += 1; else s.messages += 1;
                if (!s.firstUser && r.role === 'user') s.firstUser = clipText(r.text, 120);
                if (needle && !s.match && `${r.text} ${r.tool || ''} ${r.args || ''}`.toLowerCase().includes(needle)) s.match = true;
            }
        }
        return [...map.values()].filter((s) => s.match).map(({ match, ...s }) => s)
            .sort((a, b) => (a.startedAt < b.startedAt ? 1 : -1));
    }

    async function getSession(session) {
        const out = [];
        for (const day of await listDays()) {
            for (const r of await readDay(day)) if (r.session === session) out.push(r);
        }
        return out;
    }

    function start() {
        purge().catch(() => {});
        if (timer) return;
        timer = setInterval(() => purge().catch(() => {}), 6 * 3600 * 1000);
        if (timer.unref) timer.unref();
    }

    function stop() {
        if (timer) clearInterval(timer);
        timer = null;
    }

    return { append, purge, listSessions, getSession, listDays, start, stop, dir, retentionDays };
}

module.exports = { createVoiceCallLog, RETENTION_DAYS, bangkokDay };
