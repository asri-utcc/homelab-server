'use strict';
/**
 * เปิด/ปิดการเข้าถึง API จากภายนอกด้วย Tailscale
 *   off     : ใช้ได้เฉพาะในเครื่อง/คอนเทนเนอร์ (http://172.17.0.1:8097)
 *   tailnet : https://homelab.<tailnet>.ts.net:8443 (เฉพาะอุปกรณ์ใน Tailscale)
 *   public  : Tailscale Funnel → อินเทอร์เน็ตทั้งหมดเข้าได้ (ยังต้องมี API key)
 * พอร์ต 8443 แยกจาก dashboard (443) → เปิด public ได้โดยไม่เปิด dashboard ออกไปด้วย
 */
const { execFile } = require('child_process');

const PORT = parseInt(process.env.GATEWAY_PUBLIC_HTTPS_PORT || '8443', 10);
const UPSTREAM = `http://127.0.0.1:${process.env.GATEWAY_PORT || 8097}`;

function ts(args, timeout = 20000) {
    const tryRun = (cmd, a) => new Promise((resolve) => {
        execFile(cmd, a, { timeout }, (err, stdout, stderr) => resolve({ ok: !err, stdout: String(stdout || ''), stderr: String(stderr || (err && err.message) || '') }));
    });
    return tryRun('tailscale', args).then((r) => {
        if (r.ok || !/access denied|permission|operator|root/i.test(r.stderr)) return r;
        return tryRun('sudo', ['-n', 'tailscale', ...args]);
    });
}

async function status() {
    const r = await ts(['serve', 'status', '--json']);
    let j = {};
    try { j = JSON.parse(r.stdout || '{}'); } catch (_) { /* empty */ }
    const host = Object.keys(j.Web || {}).map((h) => h.split(':')[0])[0] || null;
    const key = host ? `${host}:${PORT}` : null;
    const rootMounted = Boolean(key && j.Web && j.Web[key] && j.Web[key].Handlers && j.Web[key].Handlers['/']);
    const funnel = Boolean(rootMounted && j.AllowFunnel && j.AllowFunnel[key]);
    const mode = funnel ? 'public' : rootMounted ? 'tailnet' : 'off';
    return { mode, host, port: PORT, url: host ? `https://${host}:${PORT}` : null, localUrl: 'http://172.17.0.1:8097' };
}

async function setMode(mode) {
    if (!['off', 'tailnet', 'public'].includes(mode)) throw new Error('mode must be off | tailnet | public');
    const steps = [];
    const run = async (args) => { const r = await ts(args); steps.push({ args: args.join(' '), ok: r.ok, err: r.ok ? undefined : r.stderr.slice(0, 300) }); return r; };
    // ปิดเฉพาะ path `/` ของ AI Gateway เพื่อไม่ให้กระทบ path อื่นบนพอร์ตเดียวกัน (เช่น /vpn)
    await run(['serve', `--https=${PORT}`, '--set-path=/', 'off']);
    let r = { ok: true };
    if (mode === 'tailnet') r = await run(['serve', '--bg', `--https=${PORT}`, '--set-path=/', UPSTREAM]);
    if (mode === 'public') r = await run(['funnel', '--bg', `--https=${PORT}`, '--set-path=/', UPSTREAM]);
    const st = await status();
    return { ok: r.ok && st.mode === mode, requested: mode, ...st, steps, error: r.ok ? null : r.stderr.slice(0, 400) };
}

module.exports = { status, setMode, PORT };
