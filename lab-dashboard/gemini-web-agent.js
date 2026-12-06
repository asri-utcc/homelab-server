'use strict';

/**
 * gemini-web-agent.js
 * -----------------------------------------------------------------------------
 * Multi-account bridge connecting lab-dashboard (models, AI Quota, chat
 * execution, and automatic auth-profile cookie reload/refresh) to gemini-web-mcp CLI.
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
const AUTH_DIR = process.env.GEMINI_WEB_AUTH_DIR || path.join(HOME_DIR, '.local', 'share', 'lab-browser', 'auth');
const COOKIE_STATE_FILE = process.env.GEMINI_WEB_COOKIE_STATE_FILE || path.join(HOME_DIR, '.gemini', 'gemini-web-cookie-state.json');

const ACCOUNT_SPECS = [
    {
        id: 'acc1',
        label: 'Web #1',
        authProfile: process.env.GEMINI_WEB_AUTH_PROFILE || 'shared',
        authFile: process.env.GEMINI_WEB_AUTH_FILE || path.join(AUTH_DIR, 'shared.json'),
        modelPrefix: 'gemini-web-'
    },
    {
        id: 'acc2',
        label: 'Web #2',
        authProfile: 'pro2',
        authFile: path.join(AUTH_DIR, 'pro2.json'),
        modelPrefix: 'gemini-web-acc2-'
    }
];

const QUOTA_OK_TTL_MS = 90 * 1000;
const QUOTA_ERR_TTL_MS = 20 * 1000;
const STATUS_TIMEOUT_MS = 35 * 1000;
const ASK_TIMEOUT_MS = 135 * 1000;

const KNOWN_WEB_MODELS = [
    {
        slug: 'auto',
        baseName: 'อัตโนมัติ (Web)',
        webModel: 'auto',
        webId: '8c46e95b1a07cecc',
        webName: 'gemini-อัตโนมัติ',
        displayName: 'อัตโนมัติ (Fast/Balanced)',
        role: 'fast'
    },
    {
        slug: 'hydrogen',
        baseName: '4 Hydrogen (Web)',
        webModel: 'gemini-4-hydrogen',
        webId: '56fdd199312815e2',
        webName: 'gemini-4-hydrogen',
        displayName: 'ความช่วยเหลือในเรื่องทั่วๆ ไป',
        role: 'general'
    },
    {
        slug: 'neon',
        baseName: 'Neon (Web)',
        webModel: 'gemini-neon',
        webId: 'e6fa609c3fa255c0',
        webName: 'gemini-neon',
        displayName: 'การวิเคราะห์ที่เจาะลึกยิ่งขึ้น',
        role: 'thinking'
    },
    {
        slug: 'carbon',
        baseName: 'Carbon (Web)',
        webModel: 'gemini-carbon',
        webId: '95a4c0abcba24364',
        webName: 'gemini-carbon',
        displayName: 'โค้ดและงานที่ซับซ้อน',
        role: 'pro'
    }
];

const KNOWN_BY_WEB_ID = new Map(KNOWN_WEB_MODELS.map((m) => [m.webId, m]));
const KNOWN_BY_WEB_NAME = new Map(KNOWN_WEB_MODELS.map((m) => [m.webName.toLowerCase(), m]));
const KNOWN_BY_SLUG = new Map(KNOWN_WEB_MODELS.map((m) => [m.slug, m]));

let quotaCache = null; // { at, ok, authSig, data }
let quotaInFlight = null;
let refreshInFlight = null;
const discoveredBaseByAccount = new Map(); // accountId -> baseModels[]

function isGeminiWebModel(model) {
    return typeof model === 'string' && model.trim().toLowerCase().startsWith('gemini-web-');
}

function getAuthInfoForFile(authFile) {
    try {
        if (!fs.existsSync(authFile)) return { exists: false, has1psid: false, mtimeMs: 0, size: 0, version: null };
        const st = fs.statSync(authFile);
        const raw = JSON.parse(fs.readFileSync(authFile, 'utf8'));
        const cookies = Array.isArray(raw && raw.cookies) ? raw.cookies : [];
        let googleCount = 0;
        let has1psid = false;
        let has1psidts = false;
        for (const c of cookies) {
            const d = String((c && c.domain) || '');
            if (d === '.google.com' || d.endswith?.('.google.com') || d.endsWith('.google.com')) {
                googleCount += 1;
                if (c.name === '__Secure-1PSID') has1psid = true;
                else if (c.name === '__Secure-1PSIDTS') has1psidts = true;
            }
        }
        return {
            exists: true,
            mtimeMs: st.mtimeMs,
            size: st.size,
            version: raw && raw.version != null ? raw.version : null,
            updatedAt: (raw && raw.updatedAt) || null,
            googleCount,
            has1psid,
            has1psidts
        };
    } catch (err) {
        return { exists: false, has1psid: false, mtimeMs: 0, size: 0, error: err.message };
    }
}

function getActiveAccountSpecs() {
    const out = [];
    for (let i = 0; i < ACCOUNT_SPECS.length; i += 1) {
        const spec = ACCOUNT_SPECS[i];
        const info = getAuthInfoForFile(spec.authFile);
        if (i === 0 || info.exists) {
            out.push({ ...spec, authQuick: info });
        }
    }
    return out;
}

function getAuthSignature() {
    return ACCOUNT_SPECS.map((s) => {
        try {
            if (!fs.existsSync(s.authFile)) return `${s.id}:0:0`;
            const st = fs.statSync(s.authFile);
            return `${s.id}:${st.mtimeMs}:${st.size}`;
        } catch (_) {
            return `${s.id}:err`;
        }
    }).join('|');
}

function readCookieRefreshState(accountId = null) {
    try {
        if (!fs.existsSync(COOKIE_STATE_FILE)) return null;
        const data = JSON.parse(fs.readFileSync(COOKIE_STATE_FILE, 'utf8'));
        if (!data || typeof data !== 'object') return null;
        if (accountId) {
            if (data.accounts && typeof data.accounts[accountId] === 'object') {
                return data.accounts[accountId];
            }
            if (accountId === 'acc1' && data.last_refresh_at) return data;
            return null;
        }
        return data;
    } catch (_) {
        return null;
    }
}

function isConfigured() {
    if (!fs.existsSync(GEMINI_WEB_BIN)) return false;
    return getActiveAccountSpecs().some((s) => s.authQuick && s.authQuick.exists && s.authQuick.has1psid);
}

function clearQuotaCache() {
    quotaCache = null;
}

// Watch lab-browser auth profiles so any login or background cookie refresh invalidates quota cache
for (const spec of ACCOUNT_SPECS) {
    try {
        fs.watchFile(spec.authFile, { interval: 15000, persistent: false }, (curr, prev) => {
            if (curr.mtimeMs !== prev.mtimeMs || curr.size !== prev.size) {
                quotaCache = null;
            }
        });
    } catch (_) {}
}

function mapBaseWebModel(rawModel) {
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
        slug,
        baseName: `${webName || displayName} (Web)`,
        webModel: webName || webId,
        webId,
        webName,
        displayName,
        role: 'general',
        aliases: Array.isArray(rawModel.aliases) ? rawModel.aliases : []
    };
}

function toAccountModel(base, spec, multiAccount) {
    const id = `${spec.modelPrefix}${base.slug}`;
    const prefixLabel = multiAccount ? `Gemini ${spec.label}` : 'Gemini Web';
    return {
        id,
        name: `${prefixLabel} · ${base.baseName}`,
        slug: base.slug,
        webModel: base.webModel,
        webId: base.webId,
        webName: base.webName,
        displayName: base.displayName,
        role: base.role,
        accountId: spec.id,
        accountLabel: spec.label,
        authProfile: spec.authProfile
    };
}

function accountOfModel(dashModelId) {
    const clean = String(dashModelId || '').trim().toLowerCase();
    for (const spec of ACCOUNT_SPECS) {
        if (spec.id !== 'acc1' && clean.startsWith(spec.modelPrefix)) {
            return spec.id;
        }
    }
    if (clean.startsWith('gemini-web-acc1-')) return 'acc1';
    return 'acc1';
}

function resolveWebModelSelector(dashModelId) {
    const clean = String(dashModelId || '').trim().toLowerCase();
    const accId = accountOfModel(clean);
    const spec = ACCOUNT_SPECS.find((s) => s.id === accId) || ACCOUNT_SPECS[0];
    const multiAccount = getActiveAccountSpecs().length > 1;

    let slug = clean;
    if (clean.startsWith(spec.modelPrefix)) {
        slug = clean.slice(spec.modelPrefix.length);
    } else if (clean.startsWith('gemini-web-acc1-')) {
        slug = clean.slice('gemini-web-acc1-'.length);
    } else if (clean.startsWith('gemini-web-')) {
        slug = clean.slice('gemini-web-'.length);
    }
    slug = slug || 'auto';

    const cachedList = discoveredBaseByAccount.get(spec.id) || KNOWN_WEB_MODELS;
    const foundBase = cachedList.find((m) => m.slug === slug) || KNOWN_BY_SLUG.get(slug);
    if (foundBase) {
        return toAccountModel(foundBase, spec, multiAccount);
    }
    return toAccountModel({
        slug,
        baseName: `${slug} (Web)`,
        webModel: slug === 'auto' ? 'auto' : `gemini-${slug}`,
        webId: '',
        webName: slug,
        displayName: slug,
        role: 'general'
    }, spec, multiAccount);
}

function modelLabel(dashModelId) {
    return resolveWebModelSelector(dashModelId).name;
}

function getAvailableModels() {
    if (!isConfigured()) return [];
    const specs = getActiveAccountSpecs().filter((s) => s.authQuick && s.authQuick.exists && s.authQuick.has1psid);
    const multiAccount = specs.length > 1;
    const out = [];
    for (const spec of specs) {
        const baseList = discoveredBaseByAccount.get(spec.id) || KNOWN_WEB_MODELS;
        for (const base of baseList) {
            const m = toAccountModel(base, spec, multiAccount);
            out.push({
                id: m.id,
                name: m.name,
                webId: m.webId,
                webName: m.webName,
                displayName: m.displayName,
                role: m.role,
                accountId: m.accountId,
                accountLabel: m.accountLabel,
                authProfile: m.authProfile
            });
        }
    }
    return out;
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

function runStatusCommand({ reload = false, account = 'all' } = {}) {
    return new Promise((resolve, reject) => {
        if (!fs.existsSync(GEMINI_WEB_BIN)) {
            return reject(new Error('ไม่พบคำสั่ง gemini-web'));
        }
        const args = ['status', '--no-auto-refresh', '--account', account];
        if (reload) args.push('--reload');
        execFile(
            GEMINI_WEB_BIN,
            args,
            { timeout: STATUS_TIMEOUT_MS, maxBuffer: 4 * 1024 * 1024 },
            (err, stdout, stderr) => {
                const outStr = String(stdout || '').trim();
                if (outStr) {
                    try {
                        const parsed = JSON.parse(outStr);
                        if (parsed && typeof parsed === 'object') return resolve(parsed);
                    } catch (_) {}
                }
                if (err) {
                    const msg = String(stderr || err.message || 'gemini-web status failed').trim();
                    return reject(new Error(msg.slice(-300)));
                }
                reject(new Error('Invalid JSON from gemini-web status'));
            }
        );
    });
}

function normalizeAccountQuota(spec, raw, multiAccount) {
    const authQuick = spec.authQuick || getAuthInfoForFile(spec.authFile);
    const refreshState = (raw && raw.cookie_state) || readCookieRefreshState(spec.id);

    if (!authQuick.exists || !authQuick.has1psid) {
        return {
            id: spec.id,
            label: spec.label,
            authProfile: spec.authProfile,
            ok: false,
            configured: false,
            available: false,
            authError: true,
            needsLogin: true,
            error: `ไม่พบคุกกี้ Google (__Secure-1PSID) ใน ${path.basename(spec.authFile)}`,
            auth: {
                source: spec.authProfile === 'shared' ? 'shared-auth' : `auth-profile:${spec.authProfile}`,
                authProfile: spec.authProfile,
                googleCookieCount: authQuick.googleCount || 0,
                has1psid: Boolean(authQuick.has1psid),
                has1psidts: Boolean(authQuick.has1psidts),
                authVersion: authQuick.version,
                authUpdatedAt: authQuick.updatedAt,
                authFileMtime: authQuick.mtimeMs
            },
            cookieRefresh: refreshState || null,
            models: [],
            updatedAt: new Date().toISOString()
        };
    }

    if (!raw || raw.ok === false) {
        const msg = String((raw && raw.error) || 'ไม่สามารถดึงสถานะบัญชีได้');
        const authError = Boolean(raw && raw.needs_login) || /unauthenticated|1016|expired|__Secure-1PSID|re-authenticate|login/i.test(msg);
        return {
            id: spec.id,
            label: spec.label,
            authProfile: spec.authProfile,
            ok: false,
            configured: true,
            available: false,
            authError,
            needsLogin: Boolean(refreshState?.needs_login) || authError,
            error: msg,
            auth: {
                source: spec.authProfile === 'shared' ? 'shared-auth' : `auth-profile:${spec.authProfile}`,
                authProfile: spec.authProfile,
                googleCookieCount: authQuick.googleCount || 0,
                has1psid: Boolean(authQuick.has1psid),
                has1psidts: Boolean(authQuick.has1psidts),
                authVersion: authQuick.version,
                authUpdatedAt: authQuick.updatedAt,
                authFileMtime: authQuick.mtimeMs
            },
            cookieRefresh: refreshState || null,
            models: [],
            updatedAt: new Date().toISOString()
        };
    }

    const usage = raw.usage_info || {};
    const fiveHour = parseWindowQuota(usage.current_5h);
    const weekly = parseWindowQuota(usage.weekly);
    const wins = [fiveHour, weekly].filter(Boolean);
    const tighter = wins.reduce((a, b) => (!a || b.remainingPct < a.remainingPct ? b : a), null);

    const mappedBase = Array.isArray(raw.models)
        ? raw.models.map(mapBaseWebModel).filter(Boolean)
        : [];
    if (mappedBase.length > 0) {
        discoveredBaseByAccount.set(spec.id, mappedBase);
    }
    const baseList = mappedBase.length ? mappedBase : (discoveredBaseByAccount.get(spec.id) || KNOWN_WEB_MODELS);
    const modelsWithQuota = baseList.map((base) => {
        const m = toAccountModel(base, spec, multiAccount);
        return {
            ...m,
            remainingPct: tighter ? tighter.remainingPct : 100,
            usedPct: tighter ? tighter.usedPct : 0,
            resetTime: tighter ? tighter.resetTime : null,
            fiveHour,
            weekly
        };
    });

    const accountStatus = raw.account_status || {};
    const available = Number(accountStatus.code) === 1000;
    return {
        id: spec.id,
        label: spec.label,
        authProfile: spec.authProfile,
        ok: true,
        configured: true,
        available,
        authError: false,
        needsLogin: false,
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
            source: (raw.auth && raw.auth.source) || (spec.authProfile === 'shared' ? 'shared-auth' : `auth-profile:${spec.authProfile}`),
            authProfile: spec.authProfile,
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
}

async function getGeminiWebQuota(opts = {}) {
    const force = Boolean(opts && opts.force);
    const activeSpecs = getActiveAccountSpecs();
    const authSig = getAuthSignature();

    if (!fs.existsSync(GEMINI_WEB_BIN)) {
        return { ok: false, configured: false, error: 'ไม่ได้ติดตั้ง gemini-web-mcp', accounts: [], accountsById: {}, models: [] };
    }
    const anyCookies = activeSpecs.some((s) => s.authQuick && s.authQuick.exists && s.authQuick.has1psid);
    if (!anyCookies) {
        return {
            ok: false,
            configured: false,
            authError: true,
            needsLogin: true,
            error: 'ไม่พบคุกกี้ Google (__Secure-1PSID) ใน shared.json / pro2.json',
            cookieRefresh: readCookieRefreshState(),
            accounts: activeSpecs.map((s) => normalizeAccountQuota(s, null, activeSpecs.length > 1)),
            accountsById: {},
            models: []
        };
    }

    const now = Date.now();
    const authChanged = Boolean(quotaCache && quotaCache.authSig !== authSig);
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
            const raw = await runStatusCommand({ reload: force || authChanged, account: 'all' });
            const rawAccounts = (raw && raw.accounts && typeof raw.accounts === 'object')
                ? raw.accounts
                : { acc1: raw };

            const multiAccount = activeSpecs.length > 1;
            const accounts = activeSpecs.map((spec) => normalizeAccountQuota(spec, rawAccounts[spec.id] || null, multiAccount));
            const accountsById = {};
            for (const acc of accounts) accountsById[acc.id] = acc;

            const okAccounts = accounts.filter((a) => a.ok);
            const primary = okAccounts[0] || accounts[0];
            const allModels = accounts.flatMap((a) => (a.ok && Array.isArray(a.models)) ? a.models : []);

            const result = {
                ok: okAccounts.length > 0,
                configured: accounts.some((a) => a.configured),
                available: okAccounts.some((a) => a.available),
                multiAccount,
                accountCount: accounts.length,
                accountStatus: primary.accountStatus || { code: null, name: 'UNKNOWN', description: '' },
                tier: primary.tier || 'PRO',
                useOverageAiCredits: Boolean(primary.useOverageAiCredits),
                aiCreditsRemaining: primary.aiCreditsRemaining ?? null,
                remainingPct: primary.remainingPct ?? 0,
                usedPct: primary.usedPct ?? 0,
                resetTime: primary.resetTime || null,
                fiveHour: primary.fiveHour || null,
                weekly: primary.weekly || null,
                abuseStatus: primary.abuseStatus || null,
                auth: primary.auth,
                cookieRefresh: readCookieRefreshState() || primary.cookieRefresh || null,
                needsLogin: accounts.some((a) => a.needsLogin),
                error: okAccounts.length > 0 ? null : (primary.error || 'Gemini Web unavailable'),
                accounts,
                accountsById,
                models: allModels,
                updatedAt: new Date().toISOString()
            };
            quotaCache = { at: Date.now(), ok: result.ok, authSig, data: result };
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
            const errAccounts = activeSpecs.map((s) => normalizeAccountQuota(s, { ok: false, error: msg, needs_login: authError }, activeSpecs.length > 1));
            const accountsById = {};
            for (const acc of errAccounts) accountsById[acc.id] = acc;
            const errObj = {
                ok: false,
                configured: true,
                available: false,
                multiAccount: activeSpecs.length > 1,
                accountCount: activeSpecs.length,
                authError,
                needsLogin: Boolean(readCookieRefreshState()?.needs_login) || authError,
                error: msg,
                auth: errAccounts[0]?.auth || null,
                cookieRefresh: readCookieRefreshState(),
                accounts: errAccounts,
                accountsById,
                models: [],
                updatedAt: new Date().toISOString()
            };
            quotaCache = { at: Date.now(), ok: false, authSig, data: errObj };
            return errObj;
        } finally {
            quotaInFlight = null;
        }
    })();

    return quotaInFlight;
}

async function refreshGeminiWebCookies({ force = true, reason = 'dashboard', account = 'all' } = {}) {
    if (refreshInFlight) return refreshInFlight;

    refreshInFlight = (async () => {
        try {
            const targetAcc = String(account || 'all').trim() || 'all';
            const cmd = fs.existsSync(REFRESH_SCRIPT) ? REFRESH_SCRIPT : GEMINI_WEB_BIN;
            const args = fs.existsSync(REFRESH_SCRIPT)
                ? ['--json', '--account', targetAcc, '--reason', reason, ...(force ? ['--force'] : [])]
                : ['refresh-cookies', '--account', targetAcc, ...(force ? ['--force'] : [])];

            const res = await new Promise((resolve) => {
                execFile(cmd, args, { timeout: 110000, maxBuffer: 4 * 1024 * 1024 }, (err, stdout, stderr) => {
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
    const args = ['ask', '--account', resolved.accountId, '--model', resolved.webModel, '--json'];
    if (job && job.sessionId) {
        args.push('--session', job.sessionId);
    }

    if (job) {
        job.liveThought = {
            title: `กำลังถาม ${resolved.name}...`,
            thinking: '',
            currentAction: `🌐 เชื่อมต่อ Gemini Web · ${resolved.accountLabel} (${resolved.webModel})`,
            stepsCount: 1,
            timeline: [{ kind: 'status', text: `ส่งคำถามไปที่ ${resolved.name}`, ts: Date.now() }]
        };
    }

    child = spawn(GEMINI_WEB_BIN, args, {
        stdio: ['pipe', 'pipe', 'pipe'],
        env: { ...process.env }
    });
    if (child.stdin) child.stdin.on('error', () => {});

    let stdout = '';
    let stderr = '';
    let settled = false;
    const killTimer = setTimeout(() => {
        if (child && !child.killed) {
            try { child.kill('SIGTERM'); } catch (_) {}
        }
    }, ASK_TIMEOUT_MS);

    const finish = (code, errMsg) => {
        if (settled) return;
        settled = true;
        clearTimeout(killTimer);
        onDone(code, errMsg);
    };

    child.stdout.on('data', (chunk) => {
        stdout += chunk.toString('utf8');
    });
    child.stderr.on('data', (chunk) => {
        stderr += chunk.toString('utf8');
    });

    child.on('error', (err) => {
        if (settled) return;
        if (job) {
            job.liveThought = null;
            job.status = aborted ? 'aborted' : 'error';
            job.error = err.message;
            job.exitCode = aborted ? 130 : 1;
            job.finishedAt = Date.now();
        }
        onChunk('stderr', `❌ Gemini Web spawn error: ${err.message}\n`);
        finish(aborted ? 130 : 1, err.message);
    });

    child.on('close', (code) => {
        if (settled) return;
        if (aborted || (job && job.status === 'aborted')) {
            if (job) {
                job.liveThought = null;
                job.status = 'aborted';
                job.exitCode = 130;
                job.finishedAt = Date.now();
            }
            return finish(130, 'Aborted by user');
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
            return finish(code || 1, errMsg);
        }

        let answer = stdout.trim();
        try {
            const parsed = JSON.parse(answer);
            if (parsed && typeof parsed === 'object') {
                answer = String(parsed.text || '');
            }
        } catch (_) {}

        if (job) {
            job.output += answer;
            job.liveThought = null;
            job.status = 'completed';
            job.exitCode = 0;
            job.finishedAt = Date.now();
        }
        clearQuotaCache();
        onChunk('stdout', answer);
        finish(0, null);
    });

    try {
        child.stdin.write(fullPrompt);
        child.stdin.end();
    } catch (_) {}

    return { abort };
}

module.exports = {
    ACCOUNT_SPECS,
    KNOWN_WEB_MODELS,
    isGeminiWebModel,
    isConfigured,
    accountOfModel,
    getActiveAccountSpecs,
    getAvailableModels,
    resolveWebModelSelector,
    modelLabel,
    getGeminiWebQuota,
    refreshGeminiWebCookies,
    clearQuotaCache,
    runGeminiWebPrompt
};
