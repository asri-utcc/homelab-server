'use strict';
// Outbound notifications. Credentials never enter this process:
//   email    -> python smtplib reading /home/dev/projects/.gmail.env (Gmail app password)
//   telegram -> /home/dev/projects/notify-telegram.py (reads its own env)

const { spawn } = require('child_process');

const MAIL_PY = `
import os, smtplib, ssl, sys
from email.mime.text import MIMEText
from email.utils import formataddr
env = {}
for line in open('/home/dev/projects/.gmail.env', encoding='utf-8'):
    if '=' in line and not line.lstrip().startswith('#'):
        k, v = line.split('=', 1)
        env[k.strip()] = v.strip().strip('"').strip("'")
user = env['GMAIL_USER']
pw = env['GMAIL_APP_PASSWORD'].replace(' ', '')
msg = MIMEText(os.environ['FV_BODY'], 'html', 'utf-8')
msg['Subject'] = os.environ['FV_SUBJECT']
msg['From'] = formataddr(('Homelab Family VPN', user))
msg['To'] = os.environ['FV_TO']
with smtplib.SMTP_SSL('smtp.gmail.com', 465, context=ssl.create_default_context(), timeout=20) as s:
    s.login(user, pw)
    s.sendmail(user, [os.environ['FV_TO']], msg.as_string())
print('sent')
`;

function run(cmd, args, env, timeoutMs) {
    return new Promise((resolve) => {
        const child = spawn(cmd, args, { env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
        let out = '';
        const timer = setTimeout(() => child.kill('SIGKILL'), timeoutMs);
        child.stdout.on('data', (c) => { out += c; });
        child.stderr.on('data', (c) => { out += c; });
        child.on('error', (e) => { clearTimeout(timer); resolve({ ok: false, out: e.message }); });
        child.on('close', (code) => { clearTimeout(timer); resolve({ ok: code === 0, out: out.trim().slice(-400) }); });
    });
}

function sendMail(to, subject, html) {
    return run('python3', ['-I', '-c', MAIL_PY], { FV_TO: to, FV_SUBJECT: subject, FV_BODY: html }, 30000);
}

function telegram(html) {
    return run('python3', ['/home/dev/projects/notify-telegram.py', html], {}, 20000);
}

function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

module.exports = { sendMail, telegram, esc };
