'use strict';

const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const crypto = require('crypto');
const { execFile } = require('child_process');
const { promisify } = require('util');

const execFileAsync = promisify(execFile);

const MAX_UPLOAD_BYTES = 200 * 1024 * 1024; // 200 MB
const MAX_OPTS_BYTES = 4096;
const JOB_TTL_MS = 24 * 60 * 60 * 1000;
const CLEANUP_INTERVAL_MS = 60 * 60 * 1000;

const ROOT_DIR = process.env.PDF_STUDIO_ROOT
    ? path.resolve(process.env.PDF_STUDIO_ROOT)
    : '/home/dev/.gemini/outputs/pdf-studio';

const AGENT_HUB_ROOT = process.env.AGENT_HUB_ROOT
    ? path.resolve(process.env.AGENT_HUB_ROOT)
    : '/home/dev/.gemini/agent-hub';

const WORKER_SCRIPT_SRC = path.join(__dirname, 'pdf-studio', 'pdf_studio_worker.py');

const PDF_STUDIO_OPS = {
    office2pdf: {
        label: 'Office เป็น PDF (Word / Excel / PowerPoint)',
        from: ['doc', 'docx', 'odt', 'rtf', 'txt', 'xls', 'xlsx', 'ods', 'csv', 'ppt', 'pptx', 'odp'],
        to: 'pdf',
    },
    pdf2docx: {
        label: 'PDF เป็น Word (DOCX)',
        from: ['pdf'],
        to: 'docx',
    },
    pdf2xlsx: {
        label: 'PDF เป็น Excel (XLSX)',
        from: ['pdf'],
        to: 'xlsx',
    },
    pdf2pptx: {
        label: 'PDF เป็น PowerPoint (PPTX)',
        from: ['pdf'],
        to: 'pptx',
    },
    pdf2epub: {
        label: 'PDF เป็น EPUB (E-Book)',
        from: ['pdf'],
        to: 'epub',
    },
    pdf2svg: {
        label: 'PDF เป็น SVG (ทีละหน้า)',
        from: ['pdf'],
        to: 'svg',
    },
    epub2pdf: {
        label: 'EPUB เป็น PDF',
        from: ['epub'],
        to: 'pdf',
    },
    dxf2pdf: {
        label: 'DXF เป็น PDF (CAD)',
        from: ['dxf'],
        to: 'pdf',
    },
    dwg2pdf: {
        label: 'DWG เป็น PDF (AutoCAD)',
        from: ['dwg'],
        to: 'pdf',
    },
    pdf2pdfa: {
        label: 'PDF เป็น PDF/A (เก็บถาวรมาตรฐาน ISO)',
        from: ['pdf'],
        to: 'pdf',
    },
    'compress-max': {
        label: 'บีบอัด PDF ขั้นสูง (Ghostscript)',
        from: ['pdf'],
        to: 'pdf',
    },
    protect: {
        label: 'ตั้งรหัสผ่าน / เข้ารหัส PDF (AES-256)',
        from: ['pdf'],
        to: 'pdf',
    },
    unlock: {
        label: 'ปลดล็อกรหัสผ่าน PDF',
        from: ['pdf'],
        to: 'pdf',
    },
    repair: {
        label: 'ซ่อมแซมไฟล์ PDF ที่เสียหาย',
        from: ['pdf'],
        to: 'pdf',
    },
};

const FILE_MIME = {
    '.pdf': 'application/pdf',
    '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    '.epub': 'application/epub+zip',
    '.svg': 'image/svg+xml',
    '.zip': 'application/zip',
    '.json': 'application/json; charset=utf-8',
    '.txt': 'text/plain; charset=utf-8',
};

const jobs = new Map();

function sanitizeFileName(name) {
    const normalized = String(name || '').replace(/\\/g, '/');
    let base = path.posix.basename(normalized);
    // Remove forbidden characters and control chars
    base = base.replace(/[/\\:*?"<>|\x00-\x1f\x7f]/g, '').trim();
    // Prevent '.' or '..' or leading dots only
    base = base.replace(/^\.+/, '');
    if (!base || base === '.' || base === '..') return 'file';
    if (base.length > 120) {
        const ext = path.extname(base);
        if (ext && ext.length < 20) {
            const stem = base.slice(0, 120 - ext.length);
            base = (stem || 'file') + ext;
        } else {
            base = base.slice(0, 120);
        }
    }
    return base || 'file';
}

function validateConvertRequest({ op, name, size, opts } = {}) {
    if (!op || !Object.prototype.hasOwnProperty.call(PDF_STUDIO_OPS, op)) {
        return { ok: false, status: 400, error: `ไม่รองรับคำสั่งแปลงไฟล์: ${op || '(ว่าง)'}` };
    }
    const spec = PDF_STUDIO_OPS[op];
    const safeName = sanitizeFileName(name);
    const ext = path.extname(safeName).slice(1).toLowerCase();
    if (!ext || !spec.from.includes(ext)) {
        return {
            ok: false,
            status: 400,
            error: `นามสกุลไฟล์ .${ext || '(ไม่มี)'} ไม่รองรับสำหรับ ${op} (รองรับ: ${spec.from.join(', ')})`,
        };
    }
    if (size !== undefined && size !== null) {
        const numSize = Number(size);
        if (!Number.isFinite(numSize) || numSize < 0) {
            return { ok: false, status: 400, error: 'ขนาดไฟล์ไม่ถูกต้อง' };
        }
        if (numSize > MAX_UPLOAD_BYTES) {
            return { ok: false, status: 413, error: 'ไฟล์มีขนาดเกิน 200 MB' };
        }
    }
    if (opts !== undefined && opts !== null) {
        const optsStr = typeof opts === 'string' ? opts : JSON.stringify(opts);
        if (Buffer.byteLength(optsStr, 'utf8') > MAX_OPTS_BYTES) {
            return { ok: false, status: 400, error: 'พารามิเตอร์ opts ยาวเกิน 4096 ไบต์' };
        }
    }
    return { ok: true, ext };
}

function buildJobSpec(arg, extraJobDir, extraInputName, extraHasOpts) {
    let op;
    let jobDir;
    let inputName;
    let hasOpts;
    if (typeof arg === 'string') {
        op = arg;
        jobDir = extraJobDir || path.join(ROOT_DIR, 'job');
        inputName = sanitizeFileName(extraInputName || 'input.pdf');
        hasOpts = extraHasOpts !== undefined ? Boolean(extraHasOpts) : true;
    } else {
        const cfg = arg || {};
        op = cfg.op;
        jobDir = cfg.jobDir || path.join(ROOT_DIR, 'job');
        inputName = sanitizeFileName(cfg.inputName || 'input.pdf');
        hasOpts = Boolean(cfg.hasOpts);
    }

    const ext = path.extname(inputName) || '.bin';
    const safeDiskInput = `input${ext.toLowerCase()}`;
    const inDir = path.join(jobDir, 'in');
    const inputs = [
        path.join(inDir, safeDiskInput),
        path.join(inDir, 'pdf_studio_worker.py'),
        path.join(inDir, 'opts.json'),
    ];

    const pipPkgs = 'pymupdf pikepdf pdf2docx python-docx pdfplumber openpyxl python-pptx ezdxf matplotlib ebooklib';
    const setup = {
        windows: `python -m venv venv && venv\\Scripts\\python.exe -m pip install --no-cache-dir ${pipPkgs}`,
        posix: `python3 -m venv venv && venv/bin/python -m pip install --no-cache-dir ${pipPkgs}`,
    };

    const optsWin = ' --opts "%LAB_IN_DIR%\\opts.json"';
    const optsPosix = ' --opts "$LAB_IN_DIR/opts.json"';

    const cmdWin = `set PYTHONUTF8=1&& "%LAB_CACHE_DIR%\\venv\\Scripts\\python.exe" "%LAB_IN_DIR%\\pdf_studio_worker.py" --op ${op} --input "%LAB_IN_DIR%\\${safeDiskInput}" --outdir "%LAB_OUT_DIR%"${optsWin}`;
    const cmdPosix = `PYTHONUTF8=1 "$LAB_CACHE_DIR/venv/bin/python" "$LAB_IN_DIR/pdf_studio_worker.py" --op ${op} --input "$LAB_IN_DIR/${safeDiskInput}" --outdir "$LAB_OUT_DIR"${optsPosix}`;

    return {
        name: `pdf-studio-${op}`,
        requires: ['python'],
        cacheKey: 'pdf-studio-py-v2',
        setup,
        inputs,
        command: {
            windows: cmdWin,
            posix: cmdPosix,
        },
        cmdWin,
        cmdPosix,
        timeoutSec: 900,
    };
}

function mapHubStatus(rawStatus) {
    const s = String(rawStatus || '').toLowerCase();
    if (s === 'pending' || s === 'queued') return 'queued';
    if (
        s === 'running' ||
        s === 'dispatched' ||
        s === 'installing' ||
        s === 'downloading' ||
        s === 'uploading' ||
        s === 'starting' ||
        s === 'preparing' ||
        s === 'processing'
    ) {
        return 'running';
    }
    if (s === 'completed' || s === 'done') return 'done';
    return 'failed';
}

function streamRequestToFile(req, destPath, maxBytes) {
    return new Promise((resolve, reject) => {
        let bytes = 0;
        let settled = false;
        const ws = fs.createWriteStream(destPath);

        const fail = (err) => {
            if (settled) return;
            settled = true;
            req.unpipe(ws);
            ws.destroy();
            reject(err);
        };

        req.on('data', (chunk) => {
            bytes += chunk.length;
            if (bytes > maxBytes) {
                const err = new Error('ไฟล์มีขนาดเกิน 200 MB');
                err.statusCode = 413;
                req.destroy();
                fail(err);
            }
        });

        req.on('aborted', () => {
            const err = new Error('การอัปโหลดถูกยกเลิก');
            err.statusCode = 400;
            fail(err);
        });

        req.on('error', fail);
        ws.on('error', fail);
        ws.on('finish', () => {
            if (settled) return;
            settled = true;
            resolve(bytes);
        });

        req.pipe(ws);
    });
}

async function listOutDirFiles(outDir, localId) {
    let entries = [];
    try {
        entries = await fsp.readdir(outDir, { withFileTypes: true });
    } catch {
        return [];
    }
    const out = [];
    for (const ent of entries) {
        if (!ent.isFile()) continue;
        if (ent.name === '_job.log' || ent.name.startsWith('.')) continue;
        const full = path.join(outDir, ent.name);
        try {
            const st = await fsp.stat(full);
            out.push({
                name: ent.name,
                size: st.size,
                url: `/api/pdf-studio/jobs/${encodeURIComponent(localId)}/file/${encodeURIComponent(ent.name)}`,
            });
        } catch {
            // ignore transient file errors
        }
    }
    out.sort((a, b) => a.name.localeCompare(b.name));
    return out;
}

async function cleanupExpiredJobs() {
    const now = Date.now();
    for (const [id, entry] of jobs.entries()) {
        if (now - entry.createdAt > JOB_TTL_MS) {
            jobs.delete(id);
            await fsp.rm(entry.jobDir, { recursive: true, force: true }).catch(() => {});
        }
    }
    try {
        const dirs = await fsp.readdir(ROOT_DIR, { withFileTypes: true });
        for (const d of dirs) {
            if (!d.isDirectory()) continue;
            const full = path.join(ROOT_DIR, d.name);
            const st = await fsp.stat(full).catch(() => null);
            if (st && now - st.mtimeMs > JOB_TTL_MS) {
                await fsp.rm(full, { recursive: true, force: true }).catch(() => {});
            }
        }
    } catch {
        // ROOT_DIR may not exist yet
    }
}

const cleanupTimer = setInterval(() => {
    cleanupExpiredJobs().catch(() => {});
}, CLEANUP_INTERVAL_MS);
if (typeof cleanupTimer.unref === 'function') {
    cleanupTimer.unref();
}

async function handle(req, res, p, url, ctx = {}) {
    const { sendJson, agentHub } = ctx;
    const method = String(req.method || 'GET').toUpperCase();

    // GET /api/pdf-studio/capabilities
    if (method === 'GET' && p === '/api/pdf-studio/capabilities') {
        let matched = [];
        try {
            if (agentHub && typeof agentHub.findMatchingGenericNodes === 'function') {
                matched = agentHub.findMatchingGenericNodes({ requires: ['python'] }) || [];
            }
        } catch {
            matched = [];
        }
        const nodes = matched.map((n) => ({
            id: n.nodeId,
            name: n.alias || (n.specs && n.specs.hostname) || n.nodeId,
            online: Boolean(n.online),
        }));
        const ops = Object.entries(PDF_STUDIO_OPS).map(([op, info]) => ({
            op,
            label: info.label,
            from: info.from,
            to: info.to,
        }));
        sendJson(res, 200, {
            ok: true,
            available: nodes.some((n) => n.online),
            nodes,
            ops,
            maxUploadMb: 200,
        });
        return true;
    }

    // POST /api/pdf-studio/convert
    if (method === 'POST' && p === '/api/pdf-studio/convert') {
        const op = String(url.searchParams.get('op') || '').trim();
        const rawName = String(url.searchParams.get('name') || 'file').trim();
        const rawOpts = url.searchParams.get('opts');

        const contentLen = req.headers['content-length'] !== undefined
            ? Number(req.headers['content-length'])
            : undefined;
        if (contentLen !== undefined && Number.isFinite(contentLen) && contentLen > MAX_UPLOAD_BYTES) {
            sendJson(res, 413, { ok: false, error: 'ไฟล์มีขนาดเกิน 200 MB' });
            return true;
        }

        let parsedOpts = null;
        let hasOpts = false;
        if (rawOpts !== null && rawOpts !== '') {
            if (Buffer.byteLength(rawOpts, 'utf8') > MAX_OPTS_BYTES) {
                sendJson(res, 400, { ok: false, error: 'พารามิเตอร์ opts ยาวเกิน 4096 ไบต์' });
                return true;
            }
            try {
                parsedOpts = JSON.parse(rawOpts);
                hasOpts = parsedOpts !== null && parsedOpts !== undefined;
            } catch {
                sendJson(res, 400, { ok: false, error: 'พารามิเตอร์ opts ไม่ใช่ JSON ที่ถูกต้อง' });
                return true;
            }
        }

        const validation = validateConvertRequest({
            op,
            name: rawName,
            size: Number.isFinite(contentLen) ? contentLen : undefined,
            opts: parsedOpts,
        });
        if (!validation.ok) {
            sendJson(res, validation.status, { ok: false, error: validation.error });
            return true;
        }

        if (!agentHub || typeof agentHub.createGenericJob !== 'function') {
            sendJson(res, 503, { ok: false, code: 'NO_NODE', error: 'ไม่มีเครื่องลูกข่ายออนไลน์' });
            return true;
        }

        const safeName = sanitizeFileName(rawName);
        const localId = `ps_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`;
        const jobDir = path.join(ROOT_DIR, localId);
        const inDir = path.join(jobDir, 'in');
        const outDir = path.join(jobDir, 'out');

        try {
            await fsp.mkdir(inDir, { recursive: true });
            await fsp.mkdir(outDir, { recursive: true });

            const ext = path.extname(safeName) || '.bin';
            const safeDiskInput = `input${ext.toLowerCase()}`;
            const inputFilePath = path.join(inDir, safeDiskInput);
            await streamRequestToFile(req, inputFilePath, MAX_UPLOAD_BYTES);

            await fsp.copyFile(WORKER_SCRIPT_SRC, path.join(inDir, 'pdf_studio_worker.py'));

            const optsPayload = (parsedOpts && typeof parsedOpts === 'object' && !Array.isArray(parsedOpts))
                ? { ...parsedOpts, _origName: safeName }
                : { _origName: safeName };
            const optsPath = path.join(inDir, 'opts.json');
            await fsp.writeFile(optsPath, JSON.stringify(optsPayload), { encoding: 'utf8', mode: 0o600 });

            const spec = buildJobSpec({ op, jobDir, inputName: safeName, hasOpts: true });
            const hubJob = await agentHub.createGenericJob(spec);

            jobs.set(localId, {
                hubJobId: hubJob.jobId,
                op,
                jobDir,
                inDir,
                outDir,
                optsPath,
                createdAt: Date.now(),
                extracted: false,
            });

            sendJson(res, 200, { ok: true, jobId: localId });
        } catch (err) {
            await fsp.rm(jobDir, { recursive: true, force: true }).catch(() => {});
            if (err && (err.code === 'NO_NODE' || err.statusCode === 409)) {
                sendJson(res, 503, { ok: false, code: 'NO_NODE', error: 'ไม่มีเครื่องลูกข่ายออนไลน์' });
            } else if (err && err.statusCode === 413) {
                sendJson(res, 413, { ok: false, error: err.message });
            } else {
                sendJson(res, err && err.statusCode ? err.statusCode : 500, {
                    ok: false,
                    error: (err && err.message) || 'เกิดข้อผิดพลาดในการสร้างงานแปลงไฟล์',
                });
            }
        }
        return true;
    }

    // GET /api/pdf-studio/jobs/:id
    const jobMatch = p.match(/^\/api\/pdf-studio\/jobs\/([a-zA-Z0-9_-]+)$/);
    if (method === 'GET' && jobMatch) {
        const localId = jobMatch[1];
        const entry = jobs.get(localId);
        if (!entry) {
            sendJson(res, 404, { ok: false, error: 'ไม่พบงานแปลงไฟล์นี้' });
            return true;
        }

        let hubJob = null;
        try {
            if (agentHub && typeof agentHub.listJobs === 'function') {
                const list = agentHub.listJobs({ kind: 'generic', limit: 200 }) || [];
                hubJob = list.find((j) => j.jobId === entry.hubJobId) || null;
            }
        } catch {
            hubJob = null;
        }

        const status = hubJob ? mapHubStatus(hubJob.status) : 'queued';
        const progress = hubJob && typeof hubJob.progress === 'number' ? hubJob.progress : 0;

        if (status === 'done' || status === 'failed') {
            if (entry.optsPath) {
                const pOpts = entry.optsPath;
                entry.optsPath = null;
                await fsp.unlink(pOpts).catch(() => {});
            }
        }

        if (status === 'done' && !entry.extracted) {
            const tarPath = path.join(AGENT_HUB_ROOT, 'jobs', entry.hubJobId, 'result.tar.gz');
            if (fs.existsSync(tarPath)) {
                try {
                    await execFileAsync('tar', ['-xzf', tarPath, '-C', entry.outDir], { timeout: 30000 });
                    entry.extracted = true;
                } catch {
                    // leave extracted=false if tar fails
                }
            }
        }

        const outputs = status === 'done' ? await listOutDirFiles(entry.outDir, localId) : [];
        sendJson(res, 200, {
            ok: true,
            status,
            progress,
            message: hubJob ? (hubJob.message || null) : null,
            error: hubJob ? (hubJob.error || null) : null,
            outputs,
        });
        return true;
    }

    // GET /api/pdf-studio/jobs/:id/file/:name
    const fileMatch = p.match(/^\/api\/pdf-studio\/jobs\/([a-zA-Z0-9_-]+)\/file\/(.+)$/);
    if (method === 'GET' && fileMatch) {
        const localId = fileMatch[1];
        const entry = jobs.get(localId);
        if (!entry) {
            sendJson(res, 404, { ok: false, error: 'ไม่พบงานแปลงไฟล์นี้' });
            return true;
        }

        let decodedName = '';
        try {
            decodedName = decodeURIComponent(fileMatch[2]);
        } catch {
            sendJson(res, 400, { ok: false, error: 'ชื่อไฟล์ไม่ถูกต้อง' });
            return true;
        }

        const safeName = sanitizeFileName(decodedName);
        const resolvedOutDir = path.resolve(entry.outDir);
        const targetPath = path.resolve(resolvedOutDir, safeName);
        if (!targetPath.startsWith(resolvedOutDir + path.sep)) {
            sendJson(res, 403, { ok: false, error: 'ไม่อนุญาตให้เข้าถึงไฟล์นอกขอบเขต' });
            return true;
        }

        try {
            const st = await fsp.stat(targetPath);
            if (!st.isFile()) {
                sendJson(res, 404, { ok: false, error: 'ไม่พบไฟล์ผลลัพธ์' });
                return true;
            }
            const ext = path.extname(safeName).toLowerCase();
            res.writeHead(200, {
                'Content-Type': FILE_MIME[ext] || 'application/octet-stream',
                'Content-Length': st.size,
                'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(safeName)}`,
                'Cache-Control': 'no-store',
            });
            fs.createReadStream(targetPath).pipe(res);
        } catch {
            sendJson(res, 404, { ok: false, error: 'ไม่พบไฟล์ผลลัพธ์' });
        }
        return true;
    }

    return false;
}

module.exports = {
    handle,
    PDF_STUDIO_OPS,
    validateConvertRequest,
    sanitizeFileName,
    buildJobSpec,
};
