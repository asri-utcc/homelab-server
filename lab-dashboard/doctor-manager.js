'use strict';

const fs = require('fs');
const fsp = require('fs/promises');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');

const DOCTOR_SCRIPT = process.env.HOMELAB_DOCTOR_SCRIPT || '/home/dev/projects/homelab-doctor.py';
const DOCTOR_DIR = process.env.HOMELAB_DOCTOR_DIR || path.join(os.homedir(), '.gemini', 'doctor');
const STATE_FILE = path.join(DOCTOR_DIR, 'state.json');
const HISTORY_FILE = path.join(DOCTOR_DIR, 'history.jsonl');
const SCHEDULE_INFO = {
    cron: '15 0,6,12,18 * * *',
    label: 'ตรวจอัตโนมัติวันละ 4 ครั้ง (00:15 · 06:15 · 12:15 · 18:15 น.)',
};

let activePromise = null;
let activeStartedAt = null;

async function readJsonSafe(filePath) {
    try {
        const raw = await fsp.readFile(filePath, 'utf8');
        return JSON.parse(raw);
    } catch (_) {
        return null;
    }
}

async function readHistory(limit = 12) {
    try {
        const raw = await fsp.readFile(HISTORY_FILE, 'utf8');
        const lines = raw.split(/\r?\n/).filter((x) => x.trim());
        const items = [];
        for (const line of lines.slice(-limit).reverse()) {
            try {
                items.push(JSON.parse(line));
            } catch (_) { /* ignore malformed line */ }
        }
        return items;
    } catch (_) {
        return [];
    }
}

async function getStatus() {
    const [lastReport, history] = await Promise.all([
        readJsonSafe(STATE_FILE),
        readHistory(12),
    ]);
    return {
        ok: true,
        running: Boolean(activePromise),
        runningStartedAt: activeStartedAt,
        schedule: SCHEDULE_INFO,
        lastReport,
        history,
    };
}

function invokeDoctorProcess(opts = {}) {
    return new Promise((resolve, reject) => {
        const args = [DOCTOR_SCRIPT, '--source', 'dashboard', '--json'];
        if (opts.dryRun) args.push('--dry-run');
        if (opts.aiAlways) args.push('--ai-always');
        if (opts.noAi) args.push('--no-ai');
        if (opts.notifyAlways) {
            args.push('--notify-always');
        } else if (opts.notify !== false && !opts.dryRun) {
            args.push('--notify');
        }

        execFile('/usr/bin/python3', args, {
            timeout: 180000,
            maxBuffer: 4 * 1024 * 1024,
        }, (err, stdout, stderr) => {
            const text = String(stdout || '').trim();
            if (text) {
                try {
                    const parsed = JSON.parse(text);
                    return resolve(parsed);
                } catch (_) { /* fall through */ }
            }
            if (err) {
                return reject(new Error((stderr && stderr.trim()) || err.message || 'Doctor execution failed'));
            }
            reject(new Error('Invalid output from homelab-doctor.py'));
        });
    });
}

async function runDoctor(opts = {}, onAfterRun = null) {
    if (activePromise) {
        return activePromise;
    }
    activeStartedAt = new Date().toISOString();
    activePromise = (async () => {
        try {
            const report = await invokeDoctorProcess(opts);
            if (typeof onAfterRun === 'function') {
                try { await onAfterRun(report); } catch (_) { /* ignore */ }
            }
            const history = await readHistory(12);
            return {
                ok: Boolean(report && report.ok !== false),
                schedule: SCHEDULE_INFO,
                report,
                history,
            };
        } finally {
            activePromise = null;
            activeStartedAt = null;
        }
    })();
    return activePromise;
}

module.exports = {
    SCHEDULE_INFO,
    getStatus,
    runDoctor,
    _stateExists: () => fs.existsSync(STATE_FILE),
};
