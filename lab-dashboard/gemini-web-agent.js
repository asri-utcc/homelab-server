'use strict';

/**
 * gemini-web-agent.js
 * -----------------------------------------------------------------------------
 * Bridge connecting lab-dashboard (models, AI Quota, chat execution, and
 * automatic shared-auth cookie reload/refresh) to gemini-web-mcp CLI.
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile, spawn } = require('child_process');

const HOME_DIR = (() => {
    try {
        const info = os.userInfo();
        if (info && info.homedir) return info.homedir;
    } catch (_) {}
    return os.homedir();
})();
const GEMINI_WEB_BIN = process.env.GEMINI_WEB_BIN || path.join(HOME_DIR, '.local', 'bin', 'gemini-web');
const REFRESH_SCRIPT = process.env.GEMINI_WEB_REFRESH_SCRIPT || '/home/dev/projects/homelab-server/gemini-web-mcp/refresh_cookies.py';
const AUTH_FILE = process.env.GEMINI_WEB_AUTH_FILE || path.join(HOME_DIR, '.local', 'share', 'lab-browser', 'auth', 'shared.json');
const COOKIE_STATE_FILE = process.env.GEMINI_WEB_COOKIE_STATE_FILE || path.join(HOME_DIR, '.gemini', 'gemini-web-cookie-state.json');

const QUOTA_OK_TTL_MS = 90 * 1000;
const QUOTA_ERR_TTL_MS = 20 * 1000;
const STATUS_TIMEOUT_MS = 28 * 1000;
const ASK_TIMEOUT_MS = 135 * 1000;

const KNOWN_WEB_MODELS = [
    {
        id: 'gemini-web-auto',
        name: 'Gemini Web · อัตโนมัติ (Web)',
        webModel: 'auto',
        webId: '8c46e95b1a07cecc',
        webName: 'gemini-อัตโนมัติ',
        displayName: 'อัตโนมัติ (Fast/Balanced)',
        role: 'fast'
    },
    {
        id: 'gemini-web-hydrogen',
        name: 'Gemini Web · 4 Hydrogen (Web)',
        webModel: 'gemini-4-hydrogen',
        webId: '56fdd199312815e2',
        webName: 'gemini-4-hydrogen',
        displayName: 'ความช่วยเหลือในเรื่องทั่วๆ ไป',
        role: 'general'
    },
    {
        id: 'gemini-web-neon',
        name: 'Gemini Web · Neon (Web)',
        webModel: 'gemini-neon',
        webId: 'e6fa609c3fa255c0',
        webName: 'gemini-neon',
        displayName: 'การวิเคราะห์ที่เจาะลึกยิ่งขึ้น',
        role: 'thinking'
    },
    {
        id: 'gemini-web-carbon',
        name: 'Gemini Web · Carbon (Web)',
        webModel: 'gemini-carbon',
        webId: '95a4c0abcba24364',
        webName: 'gemini-carbon',
        displayName: 'โค้ดและงานที่ซับซ้อน',
        role: 'pro'
    }
];

const KNOWN_BY_WEB_ID = new Map(KNOWN_WEB_MODELS.map((m) => [m.webId, m]));
const KNOWN_BY_WEB_NAME = new Map(KNOWN_WEB_MODELS.map((m) => [m.webName.toLowerCase(), m]));
const KNOWN_BY_DASH_ID = new Map(KNOWN_WEB_MODELS.map((m) => [m.id, m]));

let quotaCache = null; // { at, ok, authMtimeMs, data }
let quotaInFlight = null;
let refreshInFlight = null;
let discoveredModelsCache = [...KNOWN_WEB_MODELS];

function isGeminiWebModel(model) {
    return typeof model === 'string' && model.trim().toLowerCase().startsWith('gemini-web-');
}

function getAuthInfoQuick() {
    try {
        if (!fs.existsSync(AUTH_FILE)) return { exists: false, has1psid: false, mtimeMs: 0, version: null };
        const st = fs.statSync(AUTH_FILE);
        const raw = JSON.parse(fs.readFileSync(AUTH_FILE, 'utf8'));
        const cookies = Array.isArray(raw && raw.cookies) ? raw.cookies : [];
        let googleCount = 0;
        let has1psid = false;
        let has1psidts = false;
        for (const c of cookies) {
            const d = String((c && c.domain) || '');
            if (d === '.google.com' || d.endsWith('.google.com')) {
                googleCount += 1;
                if (c.name === '__Secure-1PSID') has1psid = true;
                else if (c.name === '__Secure-1PSIDTS') has1psidts = true;
            }
        }
        return {
            exists: true,
            mtimeMs: st.mtimeMs,
            version: raw && raw.version != null ? raw.version : null,
            updatedAt: (raw && raw.updatedAt) || null,
            googleCount,
            has1psid,
            has1psidts
        };
    } catch (err) {
        return { exists: false, has1psid: false, mtimeMs: 0, error: err.message };
    }
}

function readCookieRefreshState() {
    try {
        if (!fs.existsSync(COOKIE_STATE_FILE)) return null;
        return JSON.parse(fs.readFileSync(COOKIE_STATE_FILE, 'utf8'));
    } catch (_) {
        return null;
    }
}

function isConfigured() {
    if (!fs.existsSync(GEMINI_WEB_BIN)) return false;
    const auth = getAuthInfoQuick();
    return Boolean(auth.exists && auth.has1psid);
}

function clearQuotaCache() {
    quotaCache = null;
}

// Watch lab-browser shared.json so any login or background cookie refresh auto-invalidates quota cache
try {
    if (fs.existsSync(AUTH_FILE)) {
        fs.watchFile(AUTH_FILE, { interval: 15000, persistent: false }, (curr, prev) => {
            if (curr.mtimeMs !== prev.mtimeMs || curr.size !== prev.size) {
                quotaCache = null;
            }
        });
    }
} catch (_) {}

function mapWebModel(rawModel) {
    if (!rawModel || typeof rawModel !== 'object') return null;
    const webId = String(rawModel.id || '').trim();
    const webName = String(rawModel.name || '').trim();
    const displayName = String(rawModel.display_name || webName || webId).trim();

    const known = KNOWN_BY_WEB_ID.get(webId) || KNOWN_BY_WEB_NAME.get(webName.toLowerCase());
    if (known) {
        return {
            ...known,
            displayName: displayName || known.displayName,
            aliases: Array.isArray(rawModel.aliases) ? rawModel.aliases : []
        };
    }
    const slug = (webName || webId)
        .toLowerCase()
        .replace(/^gemini-/, '')
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '') || webId || 'custom';
    return {
        id: `gemini-web-${slug}`,
        name: `Gemini Web · ${webName || displayName} (Web)`,
        webModel: webName || webId,
        webId,
        webName,
        displayName,
        role: 'general',
        aliases: Array.isArray(rawModel.aliases) ? rawModel.aliases : []
    };
}

function resolveWebModelSelector(dashModelId) {
    const clean = String(dashModelId || '').trim().toLowerCase();
    const fromDiscovered = discoveredModelsCache.find((m) => m.id.toLowerCase() === clean);
    if (fromDiscovered) return fromDiscovered;
    const fromKnown = KNOWN_BY_DASH_ID.get(clean);
    if (fromKnown) return fromKnown;
    const stripped = clean.replace(/^gemini-web-/, '') || 'auto';
    return {
        id: clean || 'gemini-web-auto',
        name: `Gemini Web · ${stripped}`,
        webModel: stripped === 'auto' ? 'auto' : `gemini-${stripped}`,
        role: 'general'
    };
}

function modelLabel(dashModelId) {
    return resolveWebModelSelector(dashModelId).name;
}

function getAvailableModels() {
    if (!isConfigured()) return [];
    return discoveredModelsCache.map(({ id, name, webId, webName, displayName, role }) => ({
        id,
        name,
        webId,
        webName,
        displayName,
        role
    }));
}

function clampPct(v) {
    const n = Number(v);
    if (!Number.isFinite(n)) return 0;
    return Math.max(0, Math.min(100, n));
}

function round1(v) {
    return Math.round(v * 10) / 10;
}

function parseWindowQuota(win) {
    if (!win || typeof win !== 'object') return null;
    const hasLevel = win.usage_level !== undefined && win.usage_level !== null && Number.isFinite(Number(win.usage_level));
    const rawUsed = hasLevel ? (Number(win.usage_level) * 100) : Number(win.usage_percentage || 0);
    const usedPct = round1(clampPct(rawUsed));
    const remainingPct = round1(clampPct(100 - usedPct));
    return {
        window: win.window || null,
        remainingPct,
        usedPct,
        remainingCredits: win.remaining_credits ?? null,
        usageLevel: win.usage_level ?? null,
        resetTime: win.reset_at || null
    };
}

function runStatusCommand({ reload = false } = {}) {
    return new Promise((resolve, reject) => {
        if (!fs.existsSync(GEMINI_WEB_BIN)) {
            return reject(new Error('ไม่พบคำสั่ง gemini-web'));
        }
        const args = ['status'];
        if (reload) args.push('--reload');
        execFile(
            GEMINI_WEB_BIN,
            args,
            { timeout: STATUS_TIMEOUT_MS, maxBuffer: 2 * 1024 * 1024 },
            (err, stdout, stderr) => {
                if (err) {
                    const msg = String(stderr || err.message || 'gemini-web status failed').trim();
                    return reject(new Error(msg.slice(-300)));
                }
                try {
                    const parsed = JSON.parse(String(stdout || '').trim());
                    resolve(parsed);
                } catch (parseErr) {
                    reject(new Error(`Invalid JSON from gemini-web status: ${parseErr.message}`));
                }
            }
        );
    });
}

async function getGeminiWebQuota(opts = {}) {
    const force = Boolean(opts && opts.force);
    const authQuick = getAuthInfoQuick();

    if (!fs.existsSync(GEMINI_WEB_BIN)) {
        return { ok: false, configured: false, error: 'ไม่ได้ติดตั้ง gemini-web-mcp' };
    }
    if (!authQuick.exists || !authQuick.has1psid) {
        return {
            ok: false,
            configured: false,
            authError: true,
            needsLogin: true,
            error: 'ไม่พบคุกกี้ Google (__Secure-1PSID) ใน shared.json',
            cookieRefresh: readCookieRefreshState(),
            models: []
        };
    }

    const now = Date.now();
    const authChanged = Boolean(quotaCache && quotaCache.authMtimeMs !== authQuick.mtimeMs);
    if (!force && !authChanged && quotaCache) {
        const ttl = quotaCache.ok ? QUOTA_OK_TTL_MS : QUOTA_ERR_TTL_MS;
        if ((now - quotaCache.at) < ttl) {
            return {
                ...quotaCache.data,
                cached: true,
                cookieRefresh: readCookieRefreshState() || quotaCache.data.cookieRefresh || null
            };
        }
    }

    if (quotaInFlight) return quotaInFlight;

    quotaInFlight = (async () => {
        try {
            const raw = await runStatusCommand({ reload: force || authChanged });
            const usage = raw.usage_info || {};
            const fiveHour = parseWindowQuota(usage.current_5h);
            const weekly = parseWindowQuota(usage.weekly);
            const wins = [fiveHour, weekly].filter(Boolean);
            const tighter = wins.reduce((a, b) => (!a || b.remainingPct < a.remainingPct ? b : a), null);

            const mappedModels = Array.isArray(raw.models)
                ? raw.models.map(mapWebModel).filter(Boolean)
                : [];
            if (mappedModels.length > 0) {
                discoveredModelsCache = mappedModels;
            }

            const modelsWithQuota = (mappedModels.length ? mappedModels : discoveredModelsCache).map((m) => ({
                id: m.id,
                name: m.name,
                webId: m.webId,
                webName: m.webName,
                displayName: m.displayName,
                role: m.role,
                remainingPct: tighter ? tighter.remainingPct : 100,
                usedPct: tighter ? tighter.usedPct : 0,
                resetTime: tighter ? tighter.resetTime : null,
                fiveHour,
                weekly
            }));

            const accountStatus = raw.account_status || {};
            const available = Number(accountStatus.code) === 1000;
            const refreshState = raw.cookie_state || readCookieRefreshState();
            const result = {
                ok: true,
                configured: true,
                available,
                accountStatus: {
                    code: accountStatus.code ?? null,
                    name: accountStatus.name || 'UNKNOWN',
                    description: accountStatus.description || ''
                },
                tier: (usage.tier && usage.tier.label) || 'FREE',
                useOverageAiCredits: Boolean(usage.use_overage_ai_credits),
                aiCreditsRemaining: usage.ai_credits_remaining ?? null,
                remainingPct: tighter ? tighter.remainingPct : 100,
                usedPct: tighter ? tighter.usedPct : 0,
                resetTime: tighter ? tighter.resetTime : null,
                fiveHour,
                weekly,
                abuseStatus: raw.abuse_status || null,
                auth: {
                    source: (raw.auth && raw.auth.source) || 'shared-auth',
                    googleCookieCount: (raw.auth && raw.auth.google_cookie_count) || authQuick.googleCount || 0,
                    has1psid: Boolean((raw.auth && raw.auth.has_1psid) ?? authQuick.has1psid),
                    has1psidts: Boolean((raw.auth && raw.auth.has_1psidts) ?? authQuick.has1psidts),
                    authVersion: (raw.auth && raw.auth.auth_version) ?? authQuick.version,
                    authUpdatedAt: (raw.auth && raw.auth.auth_updated_at) ?? authQuick.updatedAt,
                    authFileMtime: authQuick.mtimeMs
                },
                cookieRefresh: refreshState || null,
                models: modelsWithQuota,
                updatedAt: new Date().toISOString()
            };
            quotaCache = { at: Date.now(), ok: true, authMtimeMs: authQuick.mtimeMs, data: result };
            return result;
        } catch (err) {
            const msg = String((err && err.message) || err);
            const authError = /unauthenticated|1016|expired|__Secure-1PSID|re-authenticate|login/i.test(msg);
            if (quotaCache && quotaCache.ok && Date.now() - quotaCache.at < 15 * 60 * 1000 && !force) {
                return {
                    ...quotaCache.data,
                    stale: true,
                    warning: msg,
                    cookieRefresh: readCookieRefreshState() || quotaCache.data.cookieRefresh || null
                };
            }
            const errObj = {
                ok: false,
                configured: true,
                authError,
                needsLogin: Boolean(readCookieRefreshState()?.needs_login) || authError,
                error: msg,
                auth: {
                    source: 'shared-auth',
                    googleCookieCount: authQuick.googleCount || 0,
                    has1psid: authQuick.has1psid,
                    has1psidts: authQuick.has1psidts,
                    authVersion: authQuick.version,
                    authUpdatedAt: authQuick.updatedAt
                },
                cookieRefresh: readCookieRefreshState(),
                models: [],
                updatedAt: new Date().toISOString()
            };
            quotaCache = { at: Date.now(), ok: false, authMtimeMs: authQuick.mtimeMs, data: errObj };
            return errObj;
        } finally {
            quotaInFlight = null;
        }
    })();

    return quotaInFlight;
}

async function refreshGeminiWebCookies({ force = true, reason = 'dashboard' } = {}) {
    if (refreshInFlight) return refreshInFlight;

    refreshInFlight = (async () => {
        try {
            const cmd = fs.existsSync(REFRESH_SCRIPT) ? REFRESH_SCRIPT : GEMINI_WEB_BIN;
            const args = fs.existsSync(REFRESH_SCRIPT)
                ? ['--json', '--reason', reason, ...(force ? ['--force'] : [])]
                : ['refresh-cookies', ...(force ? ['--force'] : [])];

            const res = await new Promise((resolve) => {
                execFile(cmd, args, { timeout: 65000, maxBuffer: 2 * 1024 * 1024 }, (err, stdout, stderr) => {
                    let parsed = null;
                    const outStr = String(stdout || '').trim();
                    if (outStr) {
                        try {
                            parsed = JSON.parse(outStr);
                        } catch (_) {
                            const idx = outStr.indexOf('{');
                            if (idx !== -1) {
                                try { parsed = JSON.parse(outStr.slice(idx)); } catch (__) {}
                            }
                        }
                    }
                    if (parsed && typeof parsed === 'object') {
                        return resolve(parsed);
                    }
                    resolve({
                        ok: !err,
                        error: err ? String(stderr || err.message || 'Refresh failed').trim() : null
                    });
                });
            });

            clearQuotaCache();
            const quota = await getGeminiWebQuota({ force: true });
            return {
                ok: Boolean(res.ok && quota.ok),
                refresh: res,
                geminiWeb: quota
            };
        } finally {
            refreshInFlight = null;
        }
    })();

    return refreshInFlight;
}

function buildContextualPrompt(prompt, history = []) {
    const clean = String(prompt || '').trim();
    if (!Array.isArray(history) || history.length === 0) return clean;
    const recent = history
        .filter((m) => m && (m.role === 'user' || m.role === 'assistant') && String(m.content || '').trim())
        .slice(-6);
    if (recent.length === 0) return clean;
    // Avoid duplicating the current prompt if it was already pre-saved as the last message
    const trimmed = recent[recent.length - 1].role === 'user' && recent[recent.length - 1].content.trim() === clean
        ? recent.slice(0, -1)
        : recent;
    if (trimmed.length === 0) return clean;
    const lines = trimmed.map((m) => {
        const who = m.role === 'user' ? 'User' : 'Assistant';
        const txt = String(m.content || '').trim().slice(0, 1200);
        return `${who}: ${txt}`;
    });
    return `[บริบทบทสนทนาก่อนหน้า]\n${lines.join('\n\n')}\n\n[คำถามล่าสุด]\n${clean}`;
}

function runGeminiWebPrompt({
    job,
    prompt,
    model = 'gemini-web-auto',
    history = [],
    onChunk = () => {},
    onDone = () => {}
}) {
    const resolved = resolveWebModelSelector(model);
    let aborted = false;
    let child = null;

    const abort = () => {
        aborted = true;
        if (job) {
            job.status = 'aborted';
            job.liveThought = null;
        }
        if (child && !child.killed) {
            try { child.kill('SIGTERM'); } catch (_) {}
            setTimeout(() => {
                try { if (child && !child.killed) child.kill('SIGKILL'); } catch (_) {}
            }, 1500);
        }
    };

    const fullPrompt = buildContextualPrompt(prompt, history);
    const args = ['ask', '--model', resolved.webModel, '--json'];
    if (job && job.sessionId) {
        args.push('--session', job.sessionId);
    }

    if (job) {
        job.liveThought = {
            title: `กำลังถาม ${resolved.name}...`,
            thinking: '',
            currentAction: `🌐 เชื่อมต่อ Gemini Web (${resolved.webModel})`,
            stepsCount: 1,
            timeline: [{ kind: 'status', text: `ส่งคำถามไปที่ ${resolved.name}`, ts: Date.now() }]
        };
    }

    child = spawn(GEMINI_WEB_BIN, args, {
        stdio: ['pipe', 'pipe', 'pipe'],
        env: { ...process.env }
    });

    let stdout = '';
    let stderr = '';
    const killTimer = setTimeout(() => {
        if (child && !child.killed) {
            try { child.kill('SIGTERM'); } catch (_) {}
        }
    }, ASK_TIMEOUT_MS);

    child.stdout.on('data', (chunk) => {
        stdout += chunk.toString('utf8');
    });
    child.stderr.on('data', (chunk) => {
        stderr += chunk.toString('utf8');
    });

    child.on('error', (err) => {
        clearTimeout(killTimer);
        if (job) {
            job.liveThought = null;
            job.status = aborted ? 'aborted' : 'error';
            job.error = err.message;
            job.exitCode = aborted ? 130 : 1;
            job.finishedAt = Date.now();
        }
        onChunk('stderr', `❌ Gemini Web spawn error: ${err.message}\n`);
        onDone(aborted ? 130 : 1, err.message);
    });

    child.on('close', (code) => {
        clearTimeout(killTimer);
        if (aborted || (job && job.status === 'aborted')) {
            if (job) {
                job.liveThought = null;
                job.status = 'aborted';
                job.exitCode = 130;
                job.finishedAt = Date.now();
            }
            return onDone(130, 'Aborted by user');
        }

        if (code !== 0) {
            const errMsg = (stderr || stdout || `gemini-web exited with code ${code}`).trim().slice(-500);
            if (job) {
                job.liveThought = null;
                job.status = 'error';
                job.error = errMsg;
                job.exitCode = code || 1;
                job.finishedAt = Date.now();
            }
            onChunk('stderr', `❌ ${errMsg}\n`);
            return onDone(code || 1, errMsg);
        }

        let answer = stdout.trim();
        let thoughts = null;
        try {
            const parsed = JSON.parse(answer);
            if (parsed && typeof parsed === 'object') {
                answer = String(parsed.text || '');
                thoughts = parsed.thoughts || null;
            }
        } catch (_) {}

        if (thoughts && job) {
            job.liveThought = {
                title: `ความคิดของ ${resolved.name}`,
                thinking: String(thoughts).slice(-3000),
                currentAction: 'กำลังเรียบเรียงคำตอบ',
                stepsCount: 2,
                timeline: []
            };
        }

        if (job) {
            job.output += answer;
            job.liveThought = null;
            job.status = 'completed';
            job.exitCode = 0;
            job.finishedAt = Date.now();
        }
        clearQuotaCache();
        onChunk('stdout', answer);
        onDone(0, null);
    });

    try {
        child.stdin.write(fullPrompt);
        child.stdin.end();
    } catch (_) {}

    return { abort };
}

module.exports = {
    KNOWN_WEB_MODELS,
    isGeminiWebModel,
    isConfigured,
    getAvailableModels,
    resolveWebModelSelector,
    modelLabel,
    getGeminiWebQuota,
    refreshGeminiWebCookies,
    clearQuotaCache,
    runGeminiWebPrompt
};
