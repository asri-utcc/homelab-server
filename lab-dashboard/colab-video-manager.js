'use strict';
// Colab Video Studio: drives `tela serve` (MiniMax-H3) running on Google Colab GPUs.
// The Colab notebook (colab-video/Tela_MiniMaxH3_Studio.ipynb) exposes tela through a
// token-protected Cloudflare quick tunnel and publishes {url, token} to
// MyDrive/TelaStudio/endpoint.json, which we read back here via rclone.

const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const crypto = require('crypto');
const { execFile } = require('child_process');
const { promisify } = require('util');

const execFileAsync = promisify(execFile);

const DATA_DIR = '/home/dev/.gemini/colab-video';
const REFS_DIR = path.join(DATA_DIR, 'refs');
const STATE_FILE = path.join(DATA_DIR, 'state.json');
const JOBS_FILE = path.join(DATA_DIR, 'jobs.json');
// ~/.gemini/outputs/videos is a symlink into the Google Drive mount, keeping videos off local disk
const OUT_DIR = '/home/dev/.gemini/outputs/videos/colab-video';
const NOTEBOOK = path.join(__dirname, 'colab-video', 'Tela_MiniMaxH3_Studio.ipynb');
const DRIVE_FOLDER = 'TelaStudio';
const SEND_TELEGRAM_SCRIPT = '/home/dev/.local/share/motion-studio/scripts/send_telegram_video.py';
const MAX_BODY = 96 * 1024 * 1024;
const POLL_MS = 4000;
const LOST_AFTER_MS = 10 * 60 * 1000;

// Both Google AI Pro accounts are wired to rclone remotes; CU balances were read from
// colab.research.google.com/signup and are informational only (Colab has no CU API).
const ACCOUNTS = [
    { id: 'gdrive', email: 'asri.utcc@gmail.com', label: 'บัญชี 1 · asri.utcc', browserProfile: 'shared', cuSnapshot: { units: 400, checkedAt: '2026-12-09' } },
    { id: 'gdrive2', email: 'j.hudajuma@gmail.com', label: 'บัญชี 2 · j.hudajuma', browserProfile: 'pro2', cuSnapshot: { units: 200, checkedAt: '2026-12-09' } }
];

const SIZES = ['736x1024', '1024x736', '704x1280', '1280x704', '960x960'];
const FRAME_OPTIONS = [73, 124, 175, 243];
const ACTIVE = new Set(['uploading', 'queued', 'in_progress', 'downloading']);

let state = { endpoints: {}, notebooks: {} };
let jobs = [];
let pollTimer = null;
let polling = false;

function loadJson(file, fallback) {
    try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (_) { return fallback; }
}

async function saveJson(file, data) {
    await fsp.mkdir(path.dirname(file), { recursive: true });
    const tmp = `${file}.tmp`;
    await fsp.writeFile(tmp, JSON.stringify(data, null, 2), { mode: 0o600 });
    await fsp.rename(tmp, file);
}

const saveState = () => saveJson(STATE_FILE, state);
const saveJobs = () => saveJson(JOBS_FILE, jobs.slice(0, 300));

function init() {
    fs.mkdirSync(REFS_DIR, { recursive: true, mode: 0o700 });
    state = { endpoints: {}, notebooks: {}, ...loadJson(STATE_FILE, {}) };
    jobs = loadJson(JOBS_FILE, []);
    if (jobs.some((j) => ACTIVE.has(j.status))) schedulePoll();
}

function publicEndpoint(ep) {
    if (!ep) return null;
    const { token, ...rest } = ep;
    return { ...rest, hasToken: Boolean(token) };
}

async function remote(ep, method, p, { body, headers = {}, timeoutMs = 30000, raw = false } = {}) {
    const res = await fetch(ep.url.replace(/\/+$/, '') + p, {
        method,
        headers: { 'X-Tela-Token': ep.token, ...headers },
        body,
        signal: AbortSignal.timeout(timeoutMs)
    });
    if (raw) return res;
    const text = await res.text();
    let data;
    try { data = text ? JSON.parse(text) : {}; } catch (_) { data = { raw: text.slice(0, 500) }; }
    if (!res.ok) {
        const msg = data?.error?.message || data?.error || data?.raw || `HTTP ${res.status}`;
        const err = new Error(typeof msg === 'string' ? msg : JSON.stringify(msg));
        err.status = res.status;
        throw err;
    }
    return data;
}

async function probe(ep) {
    try {
        const [ping, health] = await Promise.all([
            remote(ep, 'GET', '/_ctl/ping', { timeoutMs: 12000 }),
            remote(ep, 'GET', '/health', { timeoutMs: 12000 }).catch((e) => ({ error: e.message }))
        ]);
        ep.online = true;
        ep.ping = ping;
        ep.health = health;
        ep.error = null;
    } catch (e) {
        ep.online = false;
        ep.error = e.message;
    }
    ep.checkedAt = Date.now();
    return ep;
}

async function readDriveEndpoint(account) {
    try {
        const { stdout } = await execFileAsync('rclone', ['cat', `${account.id}:${DRIVE_FOLDER}/endpoint.json`], { timeout: 45000, maxBuffer: 1024 * 1024 });
        return JSON.parse(stdout);
    } catch (_) {
        return null;
    }
}

async function discover() {
    const found = [];
    await Promise.all(ACCOUNTS.map(async (acc) => {
        const info = await readDriveEndpoint(acc);
        if (!info || !info.url || !info.token) return;
        const ep = {
            id: acc.id, source: 'drive', account: acc.email, label: acc.label,
            url: info.url, token: info.token, gpu: info.gpu, started: info.started, updated: info.updated,
            stopped: Boolean(info.stopped)
        };
        if (ep.stopped) {
            ep.online = false;
            ep.error = 'Colab รายงานว่าปิดรันไทม์แล้ว';
            ep.checkedAt = Date.now();
        } else {
            await probe(ep);
        }
        state.endpoints[acc.id] = ep;
        found.push(publicEndpoint(ep));
    }));
    await saveState();
    return found;
}

function parseManual(input) {
    const s = String(input || '').trim();
    const m = s.match(/^(https?:\/\/[a-z0-9.-]+(?::\d+)?)\/?#(.+)$/i);
    if (!m) return null;
    // plain http only for local testing; the token must never cross the network unencrypted
    if (/^http:/i.test(m[1]) && !/^http:\/\/(127\.0\.0\.1|localhost)(:|$)/i.test(m[1])) return null;
    return { url: m[1], token: m[2].trim() };
}

function pickEndpoint(preferId) {
    const eps = Object.values(state.endpoints).filter((e) => e.online);
    if (preferId && preferId !== 'auto') return eps.find((e) => e.id === preferId) || null;
    if (!eps.length) return null;
    const load = (e) => jobs.filter((j) => j.endpointId === e.id && ACTIVE.has(j.status)).length;
    return eps.sort((a, b) => load(a) - load(b))[0];
}

function decodeDataUrl(dataUrl) {
    const m = /^data:([^;,]+)?(?:;[^,]*)?;base64,(.+)$/s.exec(String(dataUrl || ''));
    if (!m) throw new Error('ไฟล์อ้างอิงไม่ถูกต้อง (ต้องเป็น dataUrl base64)');
    return { mime: m[1] || 'application/octet-stream', buf: Buffer.from(m[2], 'base64') };
}

function extFor(mime, name) {
    const fromName = path.extname(String(name || '')).toLowerCase();
    if (/^\.(png|jpe?g|webp|mp4|mov|webm|wav|mp3|m4a|flac|ogg)$/.test(fromName)) return fromName;
    if (mime.includes('png')) return '.png';
    if (mime.includes('jpeg')) return '.jpg';
    if (mime.includes('webp')) return '.webp';
    if (mime.startsWith('video/')) return '.mp4';
    if (mime.startsWith('audio/')) return '.wav';
    return '.bin';
}

function newId() {
    return `cv_${Date.now().toString(36)}${crypto.randomBytes(3).toString('hex')}`;
}

async function createJob(body) {
    const prompt = String(body.prompt || '').trim();
    if (!prompt) throw new Error('กรุณาใส่ Prompt');
    if (prompt.length > 20000) throw new Error('Prompt ยาวเกินไป');
    const size = SIZES.includes(body.size) ? body.size : SIZES[0];
    const frames = FRAME_OPTIONS.includes(Number(body.frames)) ? Number(body.frames) : 73;
    const seed = Number.isInteger(Number(body.seed)) ? Number(body.seed) : -1;
    const audio = ['generate', 'forced', 'none'].includes(body.audio) ? body.audio : 'generate';
    const refsIn = Array.isArray(body.refs) ? body.refs.slice(0, 8) : [];
    const ep = pickEndpoint(body.endpointId);
    if (!ep) throw new Error('ยังไม่มี Colab ที่ออนไลน์ — เปิด Notebook แล้วกด "ค้นหา Colab" ก่อน');

    const job = {
        id: newId(), createdAt: Date.now(), status: 'uploading', progress: 0,
        prompt, size, frames, seed, audio, endpointId: ep.id, account: ep.account || 'manual',
        autoTelegram: Boolean(body.autoTelegram), refs: [], remoteId: null, error: null
    };
    for (const [i, r] of refsIn.entries()) {
        const { mime, buf } = decodeDataUrl(r.dataUrl);
        const file = path.join(REFS_DIR, `${job.id}_${i + 1}${extFor(mime, r.name)}`);
        await fsp.writeFile(file, buf);
        job.refs.push({ file, name: String(r.name || path.basename(file)).slice(0, 120), kind: mime.split('/')[0], scale: String(r.scale || '').replace(/[^0-9a-z.]/gi, '').slice(0, 12) });
    }
    jobs.unshift(job);
    await saveJobs();
    submitJob(job).catch(() => {});
    return job;
}

async function submitJob(job) {
    const ep = state.endpoints[job.endpointId];
    try {
        if (!ep) throw new Error('endpoint หายไป');
        const refs = [];
        for (const r of job.refs) {
            const buf = await fsp.readFile(r.file);
            const up = await remote(ep, 'PUT', `/_ctl/upload?name=${encodeURIComponent(path.basename(r.file))}`, {
                body: buf, headers: { 'Content-Type': 'application/octet-stream' }, timeoutMs: 180000
            });
            refs.push(r.scale ? `${up.path}:${r.scale}` : up.path);
        }
        const payload = { prompt: job.prompt, size: job.size, frames: job.frames, audio: job.audio, seed: job.seed };
        if (refs.length) payload.refs = refs;
        const res = await remote(ep, 'POST', '/v1/videos', {
            body: JSON.stringify(payload), headers: { 'Content-Type': 'application/json' }, timeoutMs: 60000
        });
        if (!res.id) throw new Error(`tela ไม่คืน job id: ${JSON.stringify(res).slice(0, 200)}`);
        job.remoteId = res.id;
        job.status = 'queued';
        job.lastSeen = Date.now();
    } catch (e) {
        job.status = 'failed';
        job.error = `ส่งงานไม่สำเร็จ: ${e.message}`;
    }
    await saveJobs();
    schedulePoll();
}

function schedulePoll() {
    if (pollTimer) return;
    pollTimer = setInterval(pollOnce, POLL_MS);
}

async function pollOnce() {
    if (polling) return;
    polling = true;
    try {
        const active = jobs.filter((j) => (j.status === 'queued' || j.status === 'in_progress') && j.remoteId);
        if (!jobs.some((j) => ACTIVE.has(j.status))) {
            clearInterval(pollTimer);
            pollTimer = null;
            return;
        }
        for (const job of active) await pollJob(job);
        await saveJobs();
    } finally {
        polling = false;
    }
}

async function pollJob(job) {
    const ep = state.endpoints[job.endpointId];
    if (!ep) { job.status = 'failed'; job.error = 'endpoint หายไป'; return; }
    try {
        const r = await remote(ep, 'GET', `/v1/videos/${encodeURIComponent(job.remoteId)}`, { timeoutMs: 15000 });
        job.lastSeen = Date.now();
        job.progress = Number.isFinite(Number(r.progress)) ? Number(r.progress) : job.progress;
        job.elapsed = r.elapsed_s ?? job.elapsed;
        const st = String(r.status || '').toLowerCase();
        if (st === 'completed' || st === 'succeeded' || st === 'done') {
            await downloadResult(job, ep);
        } else if (st === 'failed' || st === 'error' || st === 'cancelled') {
            job.status = 'failed';
            job.error = typeof r.error === 'string' ? r.error : JSON.stringify(r.error || r).slice(0, 400);
        } else {
            job.status = st === 'queued' ? 'queued' : 'in_progress';
        }
    } catch (e) {
        if (job.status === 'downloading') job.status = 'in_progress';
        if (e.status === 404) {
            job.status = 'failed';
            job.error = 'Colab ไม่พบงานนี้แล้ว (รันไทม์อาจถูกรีสตาร์ต)';
        } else if (Date.now() - (job.lastSeen || job.createdAt) > LOST_AFTER_MS) {
            job.status = 'failed';
            job.error = `ติดต่อ Colab ไม่ได้เกิน 10 นาที: ${e.message}`;
        }
    }
}

async function downloadResult(job, ep) {
    job.status = 'downloading';
    await fsp.mkdir(OUT_DIR, { recursive: true });
    const res = await remote(ep, 'GET', `/v1/videos/${encodeURIComponent(job.remoteId)}/content`, { raw: true, timeoutMs: 300000 });
    if (!res.ok) throw Object.assign(new Error(`download HTTP ${res.status}`), { status: res.status });
    const buf = Buffer.from(await res.arrayBuffer());
    const file = path.join(OUT_DIR, `${job.id}.mp4`);
    await fsp.writeFile(file, buf);
    job.output = file;
    job.bytes = buf.length;
    job.status = 'completed';
    job.progress = 100;
    job.finishedAt = Date.now();
    remote(ep, 'DELETE', `/v1/videos/${encodeURIComponent(job.remoteId)}`, { timeoutMs: 15000 }).catch(() => {});
    if (job.autoTelegram) sendTelegram(job).catch(() => {});
}

async function sendTelegram(job) {
    if (!job.output) throw new Error('ยังไม่มีไฟล์วิดีโอ');
    const caption = `🎬 Colab · MiniMax-H3 (${job.size}, ${job.frames}f)\n${job.prompt.slice(0, 700)}`;
    await execFileAsync('python3', [SEND_TELEGRAM_SCRIPT, job.output, caption], { timeout: 180000 });
    job.telegramAt = Date.now();
    await saveJobs();
}

async function uploadNotebook() {
    const out = {};
    for (const acc of ACCOUNTS) {
        try {
            const dest = `${acc.id}:${DRIVE_FOLDER}/Tela_MiniMaxH3_Studio.ipynb`;
            await execFileAsync('rclone', ['copyto', NOTEBOOK, dest], { timeout: 120000 });
            const { stdout } = await execFileAsync('rclone', ['lsjson', '--original', `${acc.id}:${DRIVE_FOLDER}/`, '--include', 'Tela_MiniMaxH3_Studio.ipynb'], { timeout: 60000 });
            const meta = JSON.parse(stdout)[0] || {};
            const fileId = meta.ID || meta.OrigID;
            out[acc.id] = {
                fileId,
                colabUrl: fileId ? `https://colab.research.google.com/drive/${fileId}?authuser=${encodeURIComponent(acc.email)}` : null,
                uploadedAt: Date.now()
            };
        } catch (e) {
            out[acc.id] = { error: e.message };
        }
    }
    state.notebooks = out;
    await saveState();
    return out;
}

function publicJob(j) {
    return {
        ...j,
        refs: j.refs.map((r) => ({ name: r.name, kind: r.kind, scale: r.scale })),
        url: j.output ? `/api/gemini/local-file?path=${encodeURIComponent(j.output)}` : null,
        downloadUrl: j.output ? `/api/gemini/local-file?path=${encodeURIComponent(j.output)}&download=1` : null
    };
}

function status() {
    return {
        accounts: ACCOUNTS.map((a) => ({ ...a, notebook: state.notebooks[a.id] || null })),
        endpoints: Object.values(state.endpoints).map(publicEndpoint),
        options: { sizes: SIZES, frames: FRAME_OPTIONS },
        jobs: jobs.slice(0, 60).map(publicJob)
    };
}

async function handleRequest(req, res, url, { readJsonBody, sendJson, serveStatic }) {
    const p = url.pathname;
    if (p === '/colab-video' || p === '/colab-video/') {
        await serveStatic(req, res, '/colab-video.html');
        return true;
    }
    if (!p.startsWith('/api/colab-video/')) return false;
    const route = p.slice('/api/colab-video/'.length);
    try {
        if (req.method === 'GET' && route === 'status') {
            sendJson(res, 200, status());
        } else if (req.method === 'POST' && route === 'refresh') {
            await Promise.all(Object.values(state.endpoints).map((ep) => (ep.stopped ? ep : probe(ep))));
            await saveState();
            sendJson(res, 200, status());
        } else if (req.method === 'POST' && route === 'discover') {
            const found = await discover();
            sendJson(res, 200, { found, ...status() });
        } else if (req.method === 'POST' && route === 'connect') {
            const body = await readJsonBody(req);
            const parsed = parseManual(body.connection);
            if (!parsed) return sendJson(res, 400, { error: 'รูปแบบต้องเป็น https://xxxx.trycloudflare.com#TOKEN' }), true;
            const ep = { id: 'manual', source: 'manual', label: 'เชื่อมต่อด้วยมือ', ...parsed };
            await probe(ep);
            state.endpoints.manual = ep;
            await saveState();
            sendJson(res, ep.online ? 200 : 502, { endpoint: publicEndpoint(ep), ...status() });
        } else if (req.method === 'POST' && route === 'disconnect') {
            const body = await readJsonBody(req);
            delete state.endpoints[body.id];
            await saveState();
            sendJson(res, 200, status());
        } else if (req.method === 'POST' && route === 'shutdown') {
            const body = await readJsonBody(req);
            const ep = state.endpoints[body.id];
            if (!ep) return sendJson(res, 404, { error: 'ไม่พบ endpoint' }), true;
            const r = await remote(ep, 'POST', '/_ctl/shutdown', { timeoutMs: 15000 });
            ep.online = false;
            ep.stopped = true;
            ep.error = 'สั่งปิดรันไทม์แล้ว';
            await saveState();
            sendJson(res, 200, { result: r, ...status() });
        } else if (req.method === 'GET' && route === 'logs') {
            const ep = state.endpoints[url.searchParams.get('id')];
            if (!ep) return sendJson(res, 404, { error: 'ไม่พบ endpoint' }), true;
            sendJson(res, 200, await remote(ep, 'GET', '/_ctl/logs', { timeoutMs: 15000 }));
        } else if (req.method === 'POST' && route === 'notebook') {
            sendJson(res, 200, { notebooks: await uploadNotebook(), ...status() });
        } else if (req.method === 'GET' && route === 'notebook.ipynb') {
            const data = await fsp.readFile(NOTEBOOK);
            res.writeHead(200, { 'Content-Type': 'application/x-ipynb+json', 'Content-Disposition': 'attachment; filename="Tela_MiniMaxH3_Studio.ipynb"' });
            res.end(data);
        } else if (req.method === 'POST' && route === 'jobs') {
            const body = await readJsonBody(req, MAX_BODY);
            const job = await createJob(body);
            sendJson(res, 202, { job: publicJob(job) });
        } else if (req.method === 'POST' && /^jobs\/[\w-]+\/telegram$/.test(route)) {
            const job = jobs.find((j) => j.id === route.split('/')[1]);
            if (!job) return sendJson(res, 404, { error: 'ไม่พบงาน' }), true;
            await sendTelegram(job);
            sendJson(res, 200, { job: publicJob(job) });
        } else if (req.method === 'POST' && /^jobs\/[\w-]+\/retry$/.test(route)) {
            const job = jobs.find((j) => j.id === route.split('/')[1]);
            if (!job) return sendJson(res, 404, { error: 'ไม่พบงาน' }), true;
            const ep = pickEndpoint('auto');
            if (!ep) return sendJson(res, 409, { error: 'ไม่มี Colab ออนไลน์' }), true;
            Object.assign(job, { status: 'uploading', progress: 0, error: null, remoteId: null, endpointId: ep.id, account: ep.account || 'manual' });
            await saveJobs();
            submitJob(job).catch(() => {});
            sendJson(res, 202, { job: publicJob(job) });
        } else if (req.method === 'DELETE' && /^jobs\/[\w-]+$/.test(route)) {
            const idx = jobs.findIndex((j) => j.id === route.split('/')[1]);
            if (idx < 0) return sendJson(res, 404, { error: 'ไม่พบงาน' }), true;
            const [job] = jobs.splice(idx, 1);
            const ep = state.endpoints[job.endpointId];
            if (ep && job.remoteId && ACTIVE.has(job.status)) {
                remote(ep, 'DELETE', `/v1/videos/${encodeURIComponent(job.remoteId)}`, { timeoutMs: 15000 }).catch(() => {});
            }
            for (const r of job.refs) fsp.unlink(r.file).catch(() => {});
            if (url.searchParams.get('deleteFile') === '1' && job.output) fsp.unlink(job.output).catch(() => {});
            await saveJobs();
            sendJson(res, 200, { ok: true });
        } else {
            sendJson(res, 404, { error: 'not found' });
        }
    } catch (e) {
        sendJson(res, e.status && e.status >= 400 && e.status < 600 ? e.status : 500, { error: e.message });
    }
    return true;
}

init();

module.exports = { handleRequest, uploadNotebook, _test: { parseManual, decodeDataUrl, pickEndpoint } };
