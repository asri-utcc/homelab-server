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

const TG_BTN_PY = `
import json, os, re, time, urllib.request

env = {}
for line in open('/home/dev/projects/.telegram.env', encoding='utf-8'):
    line = line.strip()
    if line and not line.startswith('#') and '=' in line:
        k, v = line.split('=', 1)
        env[k.strip()] = v.strip().strip('"').strip("'")

token = env['TELEGRAM_BOT_TOKEN']
chat_id = env['TELEGRAM_CHAT_ID']
text = os.environ['FV_TG_TEXT']
buttons = json.loads(os.environ['FV_TG_BUTTONS'])
payload = json.dumps({
    'chat_id': chat_id,
    'text': text[:4000],
    'parse_mode': 'HTML',
    'disable_web_page_preview': True,
    'reply_markup': {'inline_keyboard': buttons},
}).encode('utf-8')
req = urllib.request.Request(
    f'https://api.telegram.org/bot{token}/sendMessage',
    data=payload,
    headers={'Content-Type': 'application/json'},
    method='POST',
)
ok = False
try:
    with urllib.request.urlopen(req, timeout=15) as r:
        res = json.loads(r.read().decode('utf-8'))
    ok = bool(res.get('ok'))
    if not ok:
        raise RuntimeError(str(res))
finally:
    try:
        audit = '/home/dev/.gemini/telegram-audit.jsonl'
        preview = re.sub(r'<[^>]+>', '', text).replace('\\n', ' ').strip()[:100]
        rec = json.dumps({
            'ts': int(time.time()),
            'iso': time.strftime('%Y-%m-%dT%H:%M:%S%z'),
            'via': 'family-vpn:button',
            'caller': 'family-vpn/lib/notify.js',
            'ok': ok,
            'preview': preview,
        }, ensure_ascii=False)
        lines = [ln.rstrip('\\n') for ln in open(audit, encoding='utf-8', errors='ignore') if ln.strip()] if os.path.exists(audit) else []
        lines.append(rec)
        open(audit, 'w', encoding='utf-8').write('\\n'.join(lines[-500:]) + '\\n')
    except Exception:
        pass
print('sent')
`;

function telegram(html, buttons) {
    if (Array.isArray(buttons) && buttons.length) {
        return run('python3', ['-I', '-c', TG_BTN_PY], { FV_TG_TEXT: html, FV_TG_BUTTONS: JSON.stringify(buttons) }, 20000);
    }
    return run('python3', ['/home/dev/projects/notify-telegram.py', html], {}, 20000);
}

function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

module.exports = { sendMail, telegram, esc };
