#!/usr/bin/env python3
"""Homelab two-way Telegram bot (#1) — PM2 `lifeos-bot`, long-polling @asrida_homelab_bot.

Only the owner chat (TELEGRAM_CHAT_ID in projects/.telegram.env) is served; everything
else is ignored. Long jobs run in worker threads so polling never blocks. Also drives the
presence watcher (#4) once a minute.
"""
from __future__ import annotations

import json
import re
import shlex
import subprocess
import sys
import threading
import time
import traceback
import urllib.request
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import lifeos_common as L  # noqa: E402

HERE = Path(__file__).resolve().parent
TG = L.Telegram()
OWNER = str(TG.chat_id)
INBOX = L.STATE_DIR / 'inbox'
INBOX.mkdir(exist_ok=True)

HELP = """🤖 <b>Homelab Life OS</b> — สั่งได้เลย
<b>ระบบ</b>  /status · /backup · /drill · /canary
<b>บ้าน</b>  /energy · /cam [ชม.] [คำค้น] · /camnow · /away · /home
<b>คน</b>  /faces · /who 3 ชื่อ [กลุ่ม] [เป็นอะไร] · /merge 3 7 · /junk 5 · /people · /person ชื่อ [ที่=ร้าน เวลา=8-18 แจ้ง=ผิดปกติ] · /seen [ชื่อ] · /forget ชื่อ
<b>ชีวิต</b>  /review · /prayer · /car … · /pay 120 ข้าว · /income 500 ขายของ · /money
<b>งาน</b>  /trades [วัน] · /kids · /comments · /clip tech|health|history|islamic|tazkiyah · /vpn · /vpnlist · /vpnwol · /vpnlogin
<b>สมอง</b>  /ask คำถาม (หรือพิมพ์ถามมาเฉยๆ)
<b>ท่องจำ</b>  /hifz 1:1-7 แล้วส่งเสียงอ่าน
🎙️ ส่งข้อความเสียง → โน้ต Obsidian + Keep
🧾 ส่งรูปสลิป → ลงบัญชี (กดยืนยันก่อน)
🙂 ส่งรูปหน้าตรง + แคปชัน <code>/enroll ชื่อ [กลุ่ม]</code> → ลงทะเบียนหน้า"""


# ── helpers ─────────────────────────────────────────────────────────────────
def reply(text: str, buttons=None):
    TG.send(text, chat_id=OWNER, buttons=buttons)


def bg(fn, *args, label: str = ''):
    def wrap():
        try:
            fn(*args)
        except Exception as e:
            L.log('job failed', label, traceback.format_exc()[-800:])
            reply(f'❌ {L.esc(label)} ล้มเหลว: <code>{L.esc(str(e)[:300])}</code>')
    threading.Thread(target=wrap, daemon=True).start()


def py(script: str, *args, timeout: int = 600) -> tuple[int, str]:
    return L.run([sys.executable, str(HERE / script), *args], timeout=timeout)


def download(file_id: str, suffix: str) -> Path:
    info = TG.call('getFile', {'file_id': file_id})['result']
    url = f"https://api.telegram.org/file/bot{TG.token}/{info['file_path']}"
    dst = INBOX / f"{int(time.time())}-{file_id[-8:]}{suffix}"
    with urllib.request.urlopen(url, timeout=120) as r:
        dst.write_bytes(r.read())
    return dst


# ── commands ────────────────────────────────────────────────────────────────
def cmd_status(_):
    rc, out = L.run(['pm2', 'jlist'], timeout=30)
    procs = json.loads(out[out.find('['):]) if '[' in out else []
    bad = [p['name'] for p in procs if p['pm2_env']['status'] != 'online' and p['name'] not in ('valoria-rpg', 'iron-dominion')]
    load = Path('/proc/loadavg').read_text().split()[:3]
    mem = {ln.split(':')[0]: int(ln.split()[1]) for ln in Path('/proc/meminfo').read_text().splitlines()[:5]}
    rc, df = L.run(['df', '-h', '--output=pcent', '/home'], timeout=10)
    rc, nodes = L.run(['/home/dev/.local/bin/agent-ctl', 'nodes'], timeout=30)
    online = re.findall(r'• (\S+) .*?🟢', nodes)
    drill = json.loads((L.STATE_DIR / 'restore-drill.json').read_text()) if (L.STATE_DIR / 'restore-drill.json').exists() else {}
    canary = json.loads((L.STATE_DIR / 'integrity-last.json').read_text()) if (L.STATE_DIR / 'integrity-last.json').exists() else {}
    pres = L.kv_get('presence', {}) or {}
    reply('\n'.join([
        '🖥️ <b>homelab</b>',
        f"PM2: {sum(1 for p in procs if p['pm2_env']['status'] == 'online')}/{len(procs)} online" + (f" · ⚠️ {', '.join(bad)}" if bad else ''),
        f"load {' '.join(load)} · RAM ว่าง {mem['MemAvailable'] / 1024 / 1024:.1f}/{mem['MemTotal'] / 1024 / 1024:.1f} GB · ดิสก์ /home {df.split()[-1]}",
        f"Workers: {', '.join(online) or 'ไม่มีออนไลน์'}",
        f"Restore drill: {'✅' if drill.get('ok') else '❌' if drill else '–'} {(drill.get('at') or '')[:10]} · "
        f"Canary: {len(canary.get('findings', [])) if canary else '–'} ปัญหา",
        f"บ้าน: {'🏠 อยู่บ้าน' if pres.get('state', 'home') == 'home' else '🚪 ไม่อยู่ (เฝ้าบ้าน)'}",
    ]))


def cmd_energy(_):
    rc, out = py('energy_insight.py', timeout=120)
    reply(out[-3900:])


def cmd_backup(_):
    log = Path('/home/dev/projects/lab-dashboard/cron-logs/homelab_backup.log')
    tail = '\n'.join(log.read_text(errors='ignore').splitlines()[-3:]) if log.exists() else 'no log'
    reply(f'💾 <b>Backup ล่าสุด</b>\n<code>{L.esc(tail)}</code>\nกด /drill เพื่อทดลองกู้จริง')


def cmd_drill(_):
    reply('🧪 เริ่ม restore drill (ประมาณ 1-2 นาที)…')
    bg(lambda: py('restore_drill.py', timeout=3600), label='restore drill')  # script reports itself


def cmd_canary(_):
    reply('🧬 ตรวจ integrity (dpkg -V ~2 นาที)…')
    def job():
        rc, out = py('integrity_canary.py', '--no-notify', timeout=1800)
        reply(out[-3900:] if rc else '🟢 ' + L.esc(out[-500:]))
    bg(job, label='canary')


def cmd_cam(args):
    hours, q = 24.0, ''
    if args and re.fullmatch(r'\d+(\.\d+)?', args[0]):
        hours, args = float(args[0]), args[1:]
    q = ' '.join(args)
    import camera_watch
    reply(camera_watch.render_history(camera_watch.history(hours, q), hours))


def cmd_camnow(_):
    def job():
        import camera_watch
        for e, label, spec in camera_watch.cams(camera_watch.cfg()):
            b = camera_watch.snap_cam(e, spec, hd=True)
            if b:
                f = INBOX / f'cam-{label}.jpg'
                f.write_bytes(camera_watch.vision_jpeg(b))
                TG.send_file(f, caption=f'📷 {L.esc(label)} {L.now():%H:%M}', method='sendPhoto', field='photo',
                             chat_id=OWNER)
    bg(job, label='camnow')


def cmd_away(_):
    import presence_watch
    presence_watch.set_manual('away', 12)
    text, buttons = presence_watch.leave_card()
    reply(text + '\n<i>(ตั้งเองด้วยมือ 12 ชม.)</i>', buttons)


def cmd_home(_):
    import presence_watch
    st = L.kv_get('presence', {}) or {}
    reply(presence_watch.arrive_card(st.get('since', 0), st.get('kwh_start')))
    presence_watch.set_manual('home', 0.01)


def cmd_review(_):
    reply('🗓️ กำลังทำ Weekly Life Review…')
    bg(lambda: py('weekly_review.py', '--notify', timeout=900), label='weekly review')


def cmd_prayer(_):
    import prayer_guard
    k, v = prayer_guard.next_prayer()
    reply(f"🕌 {prayer_guard.summary_th()}\nถัดไป: <b>{prayer_guard.NAMES_TH[k]} {v:%H:%M}</b> "
          f"(อีก {int((v - L.now()).total_seconds() // 60)} นาที)")


def cmd_car(args):
    if not args:
        rc, out = py('car_log.py', 'status')
        reply(out + '\n\n<i>/car odo 45230 · /car fuel 1200 30 · /car service oil · /car due พรบ 2027-03-15</i>')
        return
    a = list(args)
    if a[0] == 'fuel' and len(a) >= 3:
        a = ['fuel', a[1], '--liters', a[2]] + a[3:]
    rc, out = py('car_log.py', *a)
    reply(('✅ ' if rc == 0 else '❌ ') + L.esc(out[-500:]))


def cmd_pay(args, direction='out'):
    if not args or not re.fullmatch(r'[\d,]+(\.\d+)?', args[0]):
        reply('ใช้แบบนี้: /pay 120 ข้าวมันไก่')
        return
    import ledger
    amt = float(args[0].replace(',', ''))
    note = ' '.join(args[1:])
    rid = ledger.add(amt, note, direction)
    with L.life_db() as c:
        cat = c.execute('SELECT category FROM ledger WHERE id=?', (rid,)).fetchone()['category']
    reply(f"{'💸' if direction == 'out' else '💰'} บันทึก {amt:,.2f} ฿ · {L.esc(cat)} · {L.esc(note)}",
          [[('↩️ ลบรายการนี้', f'ldel:{rid}')]])


def cmd_money(args):
    import ledger
    m = ledger.month_summary(args[0] if args else None)
    extra = {}
    try:
        e = json.loads((L.STATE_DIR / 'energy-insight.json').read_text())
        extra['⚡ คาดค่าไฟรอบนี้'] = f"{e['forecast_thb']:,} ฿"
    except Exception:
        pass
    try:
        import trade_journal
        t = trade_journal.analyse(30)
        extra['📈 บอท 30 วัน'] = f"{t['net_usdt']:+.2f} USDT"
    except Exception:
        pass
    reply(ledger.render_month(m, extra))


def cmd_trades(args):
    days = args[0] if args and args[0].isdigit() else '7'
    reply('📈 กำลังวิเคราะห์…')
    bg(lambda: reply(py('trade_journal.py', '--days', days, '--ai', timeout=300)[1][-3900:]), label='trades')


def cmd_kids(_):
    reply('📒 กำลังทำสมุดฝึกจุดอ่อน…')
    bg(lambda: py('bs_mistakes.py', '--notify', timeout=600), label='kids worksheet')


def cmd_comments(_):
    def job():
        rc, out = py('yt_comments.py', 'scan', '--notify', timeout=900)
        if 'no comments token' in out or out.strip().startswith('0'):
            reply('💬 ' + L.esc(out.strip().splitlines()[-1]) +
                  ('\nยังไม่ได้ให้สิทธิ์อ่าน/ตอบคอมเมนต์ → /ytauth main หรือ /ytauth islamic' if 'no comments token' in out else ''))
    bg(job, label='comments')


def cmd_ytauth(args):
    import yt_comments
    if args and args[0].startswith('http'):
        reply('✅ เชื่อมแล้ว: ' + L.esc(yt_comments.auth_finish(args[0])))
        return
    ch = args[0] if args else 'main'
    url = yt_comments.auth_url(ch)
    reply(f'1) เปิดลิงก์นี้ ล็อกอินช่อง <b>{L.esc(ch)}</b> แล้วกดอนุญาต\n2) หน้าเว็บจะโหลดไม่ขึ้น (localhost) — '
          f'ก๊อป URL ทั้งบรรทัดจากแถบที่อยู่\n3) ส่งกลับมา: <code>/ytauth http://localhost/?...</code>\n\n'
          f'<a href="{L.esc(url)}">🔐 ขอสิทธิ์คอมเมนต์ YouTube</a>')


CLIP_SLOTS = {'tech', 'health', 'history', 'islamic', 'tazkiyah'}


def cmd_clip(args):
    slot = args[0] if args else ''
    if slot not in CLIP_SLOTS:
        reply('เลือก slot: ' + ' · '.join(f'/clip {s}' for s in sorted(CLIP_SLOTS)))
        return
    reply(f'🎬 ทำคลิป <b>{slot}</b> ตอนนี้เลย? (ใช้เครดิต TTS/AI เหมือนรอบ cron)',
          [[('✅ ทำเลย', f'clip:{slot}'), ('ยกเลิก', 'noop')]])


def run_clip(slot: str):
    log = f'/home/dev/projects/lab-dashboard/cron-logs/daily_{slot}_clip.log'
    subprocess.Popen(['bash', '-c', f'/usr/bin/python3 /home/dev/projects/daily-content-clip.py --slot {shlex.quote(slot)} '
                      f'>> {shlex.quote(log)} 2>&1'], start_new_session=True)
    reply(f'🎬 เริ่มคลิป {slot} แล้ว — เสร็จแล้วระบบจะส่งเข้า Telegram เอง (log: <code>{log}</code>)')


def cmd_ask(args):
    q = ' '.join(args).strip()
    if not q:
        reply('ถามอะไร? เช่น /ask ปีที่แล้วตั้งค่า Caddy forward_auth ยังไง')
        return
    def job():
        import semantic_search
        reply(semantic_search.render_answer(semantic_search.ask(q)))
    bg(job, label='ask')


def cmd_hifz(args):
    import hifz_coach
    if not args:
        reply('ใช้: /hifz 1:1-7 (ซูเราะฮ์:อายะฮ์) แล้วส่งข้อความเสียงที่อ่าน')
        return
    ref = args[0]
    txt = hifz_coach.set_target(ref)
    reply(f'📖 เป้าหมาย <b>{L.esc(ref)}</b>\n\u200f{L.esc(txt[:600])}\n\n🎙️ ส่งเสียงอ่านมาได้เลย '
          f'(เสียงถัดไปจะถูกตรวจท่องจำ ไม่ใช่ทำโน้ต)')


def fv_internal(method: str, path: str, payload: dict | None = None) -> tuple[int, dict]:
    """Call family-vpn loopback internal API authenticated with HMAC(cfg.secret, 'fv-tg-internal')."""
    import hashlib
    import hmac as _hmac
    import urllib.error
    import urllib.request
    cfg_path = Path.home() / '.config' / 'family-vpn' / 'config.json'
    cfg = json.loads(cfg_path.read_text(encoding='utf-8'))
    secret = cfg.get('secret', '')
    port = int(cfg.get('port', 8112))
    sig = _hmac.new(secret.encode('utf-8'), b'fv-tg-internal', hashlib.sha256).hexdigest()
    url = f'http://127.0.0.1:{port}/vpn/internal/telegram{path}'
    data = json.dumps(payload).encode('utf-8') if payload is not None else None
    headers = {'X-FV-Internal': sig}
    if data is not None:
        headers['Content-Type'] = 'application/json'
    req = urllib.request.Request(url, data=data, headers=headers, method=method)
    try:
        with urllib.request.urlopen(req, timeout=15) as r:
            return r.status, json.loads(r.read().decode('utf-8'))
    except urllib.error.HTTPError as e:
        raw = e.read().decode('utf-8', errors='replace')
        try:
            return e.code, json.loads(raw)
        except Exception:
            return e.code, {'ok': False, 'error': raw[:200]}


def _fv_buttons(req: dict, admin_url: str) -> list:
    rid = req['id']
    rtype = req.get('type')
    if rtype == 'user':
        return [
            [{'text': '✅ อนุมัติ (🛡️ กันโฆษณา)', 'callback_data': f'fva_ads:{rid}'},
             {'text': '✅ อนุมัติ (👨‍👩‍👧 เด็ก)', 'callback_data': f'fva_fam:{rid}'}],
            [{'text': '✅ อนุมัติ (🔓 ไม่กรอง)', 'callback_data': f'fva_off:{rid}'},
             {'text': '❌ ไม่อนุมัติ', 'callback_data': f'fvd:{rid}'}],
            [{'text': '⏸️ ข้ามไว้ก่อน', 'callback_data': f'fvs:{rid}'},
             {'text': '🔗 เปิดหน้าแอดมิน', 'url': admin_url}],
        ]
    elif rtype == 'internet':
        days = req.get('days')
        ok_lbl = f"✅ อนุมัติ ({f'{days} วัน' if days else 'ถาวร'})"
    else:
        ok_lbl = '✅ อนุมัติสิทธิ์'
    return [
        [{'text': ok_lbl, 'callback_data': f'fva:{rid}'},
         {'text': '❌ ไม่อนุมัติ', 'callback_data': f'fvd:{rid}'}],
        [{'text': '⏸️ ข้ามไว้ก่อน', 'callback_data': f'fvs:{rid}'},
         {'text': '🔗 เปิดหน้าแอดมิน', 'url': admin_url}],
    ]


def _fmt_bytes(n: int) -> str:
    n = max(0, int(n or 0))
    for u in ('B', 'KB', 'MB', 'GB', 'TB'):
        if n < 1024 or u == 'TB':
            return f'{n:.1f} {u}' if u != 'B' else f'{n} B'
        n /= 1024
    return '0 B'


def _fv_device_card(d: dict, admin_url: str) -> tuple[str, list]:
    st_icon = '🟢 ออนไลน์' if d.get('online') else ('⛔ ถูกปิด' if d.get('status') == 'disabled' else '⚪ ออฟไลน์')
    cur_dns = d.get('dnsPolicy') or 'off'
    dns_lbl = {'off': 'ไม่กรอง', 'ads': 'กันโฆษณา', 'family': 'ครอบครัว+เด็ก'}.get(cur_dns, 'ไม่กรอง')
    net_txt = '🌐 ออกเน็ตได้' if d.get('internet') else '🏠 แอปบ้านอย่างเดียว'
    watch_txt = f" · 👁️ เฝ้าหลุด ({d.get('watchHours') or '24/7'})" if d.get('watchOffline') else ''
    quota_txt = f" · 📊 วันนี้ {_fmt_bytes(d.get('todayBytes', 0))}" + (f"/{d['dailyQuotaGb']} GB" if d.get('dailyQuotaGb') else '')
    spd_txt = f" · ⚡ {d['speedMbps']} Mbps" if d.get('speedMbps') else ''
    geo_parts = [x for x in (d.get('lastEndpointCountry'), d.get('lastEndpointIsp')) if x]
    geo_line = f"\n🌍 ล่าสุด: <code>{L.esc(d.get('lastEndpointIp', ''))}</code> ({L.esc(' · '.join(geo_parts))})" if d.get('lastEndpointIp') else ''
    anom = d.get('lastAnomaly') or {}
    anom_line = f"\n🚨 <i>เตือนผิดปกติ: {L.esc(anom.get('title', ''))}</i>" if anom.get('title') else ''
    text = (
        f"🖥️ <b>{L.esc(d.get('name', ''))}</b> ({L.esc(d.get('ownerName', d.get('owner', '')))})\n"
        f"{st_icon} · <code>{L.esc(d.get('address', ''))}</code> · {net_txt}\n"
        f"🛡️ DNS: {dns_lbl}{spd_txt}{quota_txt}{watch_txt}\n"
        f"รวม: ↓{_fmt_bytes(d.get('tx', 0))} ↑{_fmt_bytes(d.get('rx', 0))}"
        f"{geo_line}{anom_line}"
    )
    did = d['id']
    row1 = []
    if d.get('status') == 'disabled':
        row1.append({'text': '✅ เปิดเครื่อง', 'callback_data': f'fvd_on:{did}'})
    else:
        row1.append({'text': '⛔ ระงับเครื่อง', 'callback_data': f'fvd_off:{did}'})
    if d.get('internet'):
        row1.append({'text': '✂️ ตัดออกเน็ต', 'callback_data': f'fvd_noinet:{did}'})
    if d.get('wolMac'):
        row1.append({'text': '⚡ ปลุกเครื่อง', 'callback_data': f'fvd_wol:{did}'})

    row2 = [
        {'text': ('✓ ' if cur_dns == 'off' else '') + '🔓 ไม่กรอง', 'callback_data': f'fvd_dns_off:{did}'},
        {'text': ('✓ ' if cur_dns == 'ads' else '') + '🛡️ โฆษณา', 'callback_data': f'fvd_dns_ads:{did}'},
        {'text': ('✓ ' if cur_dns == 'family' else '') + '👨‍👩‍👧 เด็ก', 'callback_data': f'fvd_dns_fam:{did}'},
    ]

    row3 = []
    if d.get('allowed'):
        row3.append({'text': '🔗 ลิงก์ด่วน 15น.', 'callback_data': f'fvd_ml:{did}'})
    if d.get('watchOffline'):
        row3.append({'text': '🔕 เลิกเฝ้าหลุด', 'callback_data': f'fvd_watch0:{did}'})
    else:
        row3.append({'text': '👁️ เฝ้าหลุด', 'callback_data': f'fvd_watch1:{did}'})
    row3.append({'text': '🔗 แอดมิน', 'url': admin_url})
    return text, [row1, row2, row3]


def cmd_vpnstatus(_=None):
    try:
        code, res = fv_internal('GET', '/status')
    except Exception as e:
        reply(f'❌ ติดต่อ family-vpn ไม่ได้: <code>{L.esc(str(e)[:200])}</code>')
        return
    if code != 200 or not res.get('ok'):
        reply(f'❌ เช็กสถานะ Family VPN ไม่สำเร็จ ({code})')
        return
    fw = res.get('firewall', {})
    dns = res.get('dns', {})
    df = res.get('dnsFilter', {})
    ddns = res.get('ddns', {})
    rel = res.get('relay', {})
    cnt = res.get('counts', {})
    admin_url = res.get('adminUrl', 'https://homelab.tail285279.ts.net:8443/vpn/#admin')
    ddns_str = '✅ ตรง' if ddns.get('match') is True else ('🚨 ไม่ตรง!' if ddns.get('match') is False else '⏳ รอเช็ก')
    doh_txt = '🔐 DoH' if dns.get('dohEnabled') else 'UDP'
    cache_txt = f"⚡ Cache {dns.get('cacheHitRate', 0)}% ({dns.get('cacheSize', 0)})"
    text = (
        f"🛡️ <b>สถานะ Family VPN</b>\n"
        f"• Firewall: {'✅ OK' if fw.get('ok') else '🔴 FAIL'} · DNS: {'✅ OK' if dns.get('listening') else '🔴 DOWN'} ({doh_txt} · {cache_txt})\n"
        f"• DDNS ({L.esc(ddns.get('host', '-'))}): {ddns_str} ({L.esc(ddns.get('publicIp', '-'))})\n"
        f"• กรองโฆษณา/เว็บหลอก: บล็อกไปแล้ว <b>{df.get('blockedTotal', 0):,}</b> ครั้ง (list {df.get('adsCount', 0):,}/{df.get('familyCount', 0):,})\n"
        f"• TCP/TLS Relay: {'พร้อมใช้' if rel.get('enabled') else 'ปิด'} (กำลังต่อ {rel.get('activeSessions', 0)})\n"
        f"• สมาชิก {cnt.get('users', 0)} · เครื่อง {cnt.get('devices', 0)} (🟢 ออนไลน์ {cnt.get('online', 0)}) · รออนุมัติ {cnt.get('pending', 0)} · WoL {cnt.get('wolCount', 0)}"
    )
    TG.call('sendMessage', {
        'chat_id': OWNER,
        'text': text,
        'parse_mode': 'HTML',
        'disable_web_page_preview': True,
        'reply_markup': {'inline_keyboard': [
            [
                {'text': '🖥️ ดูทุกเครื่อง (/vpnlist)', 'callback_data': 'fv_list:1'},
                {'text': '⚡ ปลุกคอม (/vpnwol)', 'callback_data': 'fv_wol:1'},
            ],
            [
                {'text': '🔑 ล็อกอินด่วน (3 นาที)', 'callback_data': 'fv_login:1'},
                {'text': '🔗 เปิดหน้าแอดมิน', 'url': admin_url},
            ],
        ]},
    })


def cmd_vpnwol(_=None):
    try:
        code, res = fv_internal('GET', '/wol')
    except Exception as e:
        reply(f'❌ ติดต่อ family-vpn ไม่ได้: <code>{L.esc(str(e)[:200])}</code>')
        return
    if code != 200 or not res.get('ok'):
        reply(f'❌ อ่านรายการ Wake-on-LAN ไม่สำเร็จ ({code})')
        return
    targets = res.get('targets', [])
    admin_url = res.get('adminUrl', 'https://homelab.tail285279.ts.net:8443/vpn/#admin')
    if not targets:
        TG.call('sendMessage', {
            'chat_id': OWNER,
            'text': '🏠 <b>Wake-on-LAN</b>\nยังไม่ได้ตั้งค่า MAC Address ของคอมเลย\nเปิดหน้าแอดมินแล้วกด <b>🔍 สแกน LAN บ้าน</b> เพื่อเพิ่มเครื่องได้เลย',
            'parse_mode': 'HTML',
            'disable_web_page_preview': True,
            'reply_markup': {'inline_keyboard': [[{'text': '🔗 เปิดหน้าแอดมิน', 'url': admin_url}]]},
        })
        return
    lines = ['🏠 <b>Wake-on-LAN — เลือกเครื่องที่จะปลุก:</b>']
    kb = []
    for t in targets[:20]:
        st = ' 🟢' if t.get('online') else ''
        lines.append(f"• <b>{L.esc(t['name'])}</b>{st} · <code>{L.esc(t['mac'])}</code> → {L.esc(t.get('target', ''))}:{t.get('port', 9)}")
        kb.append([{'text': f"⚡ ปลุก {t['name']}", 'callback_data': f"fvwol:{t['id']}"}])
    kb.append([{'text': '🔗 จัดการในหน้าแอดมิน', 'url': admin_url}])
    TG.call('sendMessage', {
        'chat_id': OWNER,
        'text': '\n'.join(lines),
        'parse_mode': 'HTML',
        'disable_web_page_preview': True,
        'reply_markup': {'inline_keyboard': kb},
    })


def cmd_vpnlogin(_=None):
    try:
        code, res = fv_internal('POST', '/admin-login-link', {})
    except Exception as e:
        reply(f'❌ ติดต่อ family-vpn ไม่ได้: <code>{L.esc(str(e)[:200])}</code>')
        return
    if code != 200 or not res.get('ok') or not res.get('url'):
        reply(f'❌ สร้างลิงก์ล็อกอินด่วนไม่สำเร็จ ({code}): <code>{L.esc(res.get("error", ""))}</code>')
        return
    TG.call('sendMessage', {
        'chat_id': OWNER,
        'text': (
            '🔑 <b>ลิงก์เข้าหน้าแอดมิน Family VPN ด่วน</b>\n'
            '• กดปุ่มด้านล่างได้เลย ไม่ต้องเปิดแอป Tailscale และไม่ชนแอปฝากขายหน่อยนะ\n'
            '• ใช้ได้ <b>ครั้งเดียว</b> หมดอายุใน <b>3 นาที</b> (เข้าแล้วจำยาว 30 วัน)'
        ),
        'parse_mode': 'HTML',
        'disable_web_page_preview': True,
        'reply_markup': {'inline_keyboard': [[
            {'text': '🔓 เข้าหน้าแอดมินทันที (3 นาที)', 'url': res['url']},
        ]]},
    })


def cmd_vpnlist(_=None):
    try:
        code, res = fv_internal('GET', '/devices')
    except Exception as e:
        reply(f'❌ ติดต่อ family-vpn ไม่ได้: <code>{L.esc(str(e)[:200])}</code>')
        return
    if code != 200 or not res.get('ok'):
        reply(f'❌ อ่านรายการเครื่องไม่สำเร็จ ({code})')
        return
    devs = res.get('devices', [])
    admin_url = res.get('adminUrl', 'https://homelab.tail285279.ts.net:8443/vpn/#admin')
    if not devs:
        reply('🖥️ Family VPN ยังไม่มีเครื่องในระบบ')
        return
    for d in devs[:15]:
        text, kb = _fv_device_card(d, admin_url)
        TG.call('sendMessage', {
            'chat_id': OWNER,
            'text': text,
            'parse_mode': 'HTML',
            'disable_web_page_preview': True,
            'reply_markup': {'inline_keyboard': kb},
        })


def cmd_vpn(_):
    try:
        code, res = fv_internal('GET', '/requests')
    except Exception as e:
        reply(f'❌ ติดต่อ family-vpn ไม่ได้: <code>{L.esc(str(e)[:200])}</code>')
        return
    if code != 200 or not res.get('ok'):
        reply(f'❌ อ่านคิว Family VPN ไม่สำเร็จ: <code>{L.esc(res.get("error", code))}</code>')
        return
    reqs = res.get('requests', [])
    admin_url = res.get('adminUrl', 'https://homelab.tail285279.ts.net:8443/vpn/#admin')
    if not reqs:
        cmd_vpnstatus()
        return
    for r in reqs:
        name = L.esc(r.get('userName') or r.get('email', ''))
        email = L.esc(r.get('email', ''))
        if r.get('type') == 'user':
            via = L.esc(r.get('userVia') or '-')
            text = f'🔐 <b>Family VPN</b> คำขอเข้าวง (ค้างอยู่)\n👤 {name} &lt;{email}&gt;\nผ่าน: {via}\n\nกดตัดสินจากด้านล่างได้เลย:'
        elif r.get('type') == 'internet':
            days = r.get('days')
            dlabel = f'{days} วัน' if days else 'ถาวร'
            text = (f'🔔 <b>Family VPN</b> {name} &lt;{email}&gt;\n'
                    f'🌐 ขอออกเน็ตผ่านบ้าน เครื่อง <b>{L.esc(r.get("deviceName", ""))}</b> ({dlabel})\n'
                    f'เหตุผล: {L.esc(r.get("reason") or "-")}\n\nกดตัดสินจากด้านล่างได้เลย:')
        else:
            text = (f'🔔 <b>Family VPN</b> {name} &lt;{email}&gt;\n'
                    f'🧩 ขอสิทธิ์ <b>{L.esc(r.get("serviceName", ""))}</b>\n'
                    f'เหตุผล: {L.esc(r.get("reason") or "-")}\n\nกดตัดสินจากด้านล่างได้เลย:')
        TG.call('sendMessage', {
            'chat_id': OWNER,
            'text': text,
            'parse_mode': 'HTML',
            'disable_web_page_preview': True,
            'reply_markup': {'inline_keyboard': _fv_buttons(r, admin_url)},
        })


def _fv_edit_card(cb: dict, suffix_html: str, admin_url: str = 'https://homelab.tail285279.ts.net:8443/vpn/#admin'):
    msg = cb.get('message') or {}
    chat_id = msg.get('chat', {}).get('id')
    msg_id = msg.get('message_id')
    if not chat_id or not msg_id:
        return
    base = L.esc(msg.get('text') or '')
    base = base.replace('\n\nกดตัดสินจากด้านล่างได้เลย:', '')
    try:
        TG.call('editMessageText', {
            'chat_id': chat_id,
            'message_id': msg_id,
            'text': f'{base}\n\n{suffix_html}'[:4000],
            'parse_mode': 'HTML',
            'disable_web_page_preview': True,
            'reply_markup': {'inline_keyboard': [[{'text': '🔗 เปิดหน้าแอดมิน', 'url': admin_url}]]},
        })
    except Exception as e:
        L.log('fv editMessageText failed', e)


def _fv_callback(cb: dict, kind: str, rid: str):
    now_hm = L.now().strftime('%H:%M')
    if kind == 'fvs':
        TG.call('answerCallbackQuery', {'callback_query_id': cb['id'], 'text': '⏸️ ข้ามไว้ก่อน (พิมพ์ /vpn ดูใหม่ได้)'})
        _fv_edit_card(cb, f'⏸️ <b>ข้ามไว้ก่อน</b> · {now_hm}\n<i>(ยังค้างอยู่ในคิว · พิมพ์ /vpn หรือเปิดหน้าแอดมินมาตัดสินทีหลังได้)</i>')
        return
    dns_map = {'fva_ads': 'ads', 'fva_fam': 'family', 'fva_off': 'off'}
    dns_lbl = {'ads': '🛡️ กันโฆษณา', 'family': '👨‍👩‍👧 เด็ก+SafeSearch', 'off': '🔓 ไม่กรอง'}
    approve = kind in ('fva', 'fva_ads', 'fva_fam', 'fva_off')
    payload = {'approve': approve}
    if kind in dns_map:
        payload['dnsPolicy'] = dns_map[kind]
    try:
        code, res = fv_internal('POST', f'/requests/{rid}/decide', payload)
    except Exception as e:
        TG.call('answerCallbackQuery', {'callback_query_id': cb['id'], 'text': 'ติดต่อ family-vpn ไม่ได้', 'show_alert': True})
        reply(f'❌ ติดต่อ family-vpn ไม่ได้: <code>{L.esc(str(e)[:200])}</code>')
        return
    admin_url = res.get('adminUrl', 'https://homelab.tail285279.ts.net:8443/vpn/#admin')
    if code == 409:
        st = res.get('status', '')
        st_th = {'approved': 'อนุมัติแล้ว', 'denied': 'ไม่อนุมัติแล้ว', 'cancelled': 'ผู้ขอยกเลิกแล้ว'}.get(st, st or 'จัดการไปแล้ว')
        TG.call('answerCallbackQuery', {'callback_query_id': cb['id'], 'text': f'รายการนี้{st_th}', 'show_alert': True})
        _fv_edit_card(cb, f'ℹ️ <b>จัดการไปแล้ว:</b> {L.esc(st_th)}', admin_url)
        return
    if code != 200 or not res.get('ok'):
        err = str(res.get('error', code))
        TG.call('answerCallbackQuery', {'callback_query_id': cb['id'], 'text': f'ผิดพลาด: {err[:120]}', 'show_alert': True})
        return
    req = res.get('request', {})
    who = L.esc(res.get('userName') or req.get('email', ''))
    if approve:
        dp = req.get('grantedDnsPolicy') or payload.get('dnsPolicy')
        dp_txt = f' · DNS เริ่มต้น: {dns_lbl.get(dp, dp)}' if dp else ''
        TG.call('answerCallbackQuery', {'callback_query_id': cb['id'], 'text': f'✅ อนุมัติเรียบร้อย!{dp_txt}'})
        _fv_edit_card(cb, f'✅ <b>อนุมัติแล้ว</b> · {now_hm} (ทาง Telegram){L.esc(dp_txt)}\n📧 ส่งอีเมลแจ้ง {who} เรียบร้อย', admin_url)
    else:
        TG.call('answerCallbackQuery', {'callback_query_id': cb['id'], 'text': '❌ ไม่อนุมัติแล้ว'})
        _fv_edit_card(cb, f'❌ <b>ไม่อนุมัติ</b> · {now_hm} (ทาง Telegram)\n📧 ส่งอีเมลแจ้ง {who} เรียบร้อย', admin_url)


def _fv_device_callback(cb: dict, kind: str, did: str):
    now_hm = L.now().strftime('%H:%M')
    if kind == 'fvd_ml':
        try:
            code, res = fv_internal('POST', f'/devices/{did}/magic-link', {'variant': 'apps', 'minutes': 15})
        except Exception:
            TG.call('answerCallbackQuery', {'callback_query_id': cb['id'], 'text': 'ติดต่อ family-vpn ไม่ได้', 'show_alert': True})
            return
        if code != 200 or not res.get('ok') or not res.get('link'):
            TG.call('answerCallbackQuery', {'callback_query_id': cb['id'], 'text': str(res.get('error', code))[:120], 'show_alert': True})
            return
        TG.call('answerCallbackQuery', {'callback_query_id': cb['id'], 'text': '🔗 สร้างลิงก์ตั้งค่าด่วน 15 นาทีแล้ว!'})
        TG.call('sendMessage', {
            'chat_id': OWNER,
            'text': (
                f"🔗 <b>ลิงก์ตั้งค่าด่วน 15 นาที</b> · เครื่อง <b>{L.esc(res.get('deviceName', ''))}</b>\n"
                f"ส่งต่อให้ญาติทาง LINE ได้เลย (มีหน้ายืนยันก่อนแสดง QR กันบอทพรีวิวแอบอ่านคีย์):\n\n"
                f"<code>{L.esc(res['link'])}</code>"
            ),
            'parse_mode': 'HTML',
            'disable_web_page_preview': True,
        })
        return

    if kind in ('fva_lock', 'fva_trust'):
        action = 'rotate_and_disable' if kind == 'fva_lock' else 'trust_endpoint'
        try:
            code, res = fv_internal('POST', f'/devices/{did}/action', {'action': action})
        except Exception:
            TG.call('answerCallbackQuery', {'callback_query_id': cb['id'], 'text': 'ติดต่อ family-vpn ไม่ได้', 'show_alert': True})
            return
        if code != 200 or not res.get('ok'):
            TG.call('answerCallbackQuery', {'callback_query_id': cb['id'], 'text': str(res.get('error', code))[:120], 'show_alert': True})
            return
        admin_url = res.get('adminUrl', 'https://homelab.tail285279.ts.net:8443/vpn/#admin')
        if kind == 'fva_lock':
            TG.call('answerCallbackQuery', {'callback_query_id': cb['id'], 'text': '🔒 หมุนคีย์ + ระงับเครื่องแล้ว!'})
            _fv_edit_card(cb, f'🔒 <b>หมุนคีย์ใหม่ + ระงับเครื่องทันทีแล้ว</b> · {now_hm}\n<i>(ไฟล์ .conf เก่าใช้ไม่ได้ทันที · เปิดคืนและส่ง QR ใหม่ได้เมื่อตรวจสอบเสร็จ)</i>', admin_url)
        else:
            TG.call('answerCallbackQuery', {'callback_query_id': cb['id'], 'text': '✅ บันทึก IP นี้เป็นปกติแล้ว'})
            _fv_edit_card(cb, f'✅ <b>ยืนยันว่าปกติ (อนุญาต IP นี้แล้ว)</b> · {now_hm}', admin_url)
        return

    act_map = {
        'fvd_off': ('disable', '⛔ ระงับเครื่องแล้ว'),
        'fvd_on': ('enable', '✅ เปิดเครื่องแล้ว'),
        'fvd_noinet': ('revoke_internet', '✂️ ตัดสิทธิ์ออกเน็ตแล้ว'),
        'fvd_watch1': ('watch_on', '👁️ เปิดเฝ้าเตือนหลุดแล้ว'),
        'fvd_watch0': ('watch_off', '🔕 ปิดเฝ้าเตือนหลุดแล้ว'),
        'fvd_dns_off': ('dns_off', '🔓 ตั้ง DNS: ไม่กรองแล้ว'),
        'fvd_dns_ads': ('dns_ads', '🛡️ ตั้ง DNS: กันโฆษณา+เว็บหลอกแล้ว'),
        'fvd_dns_fam': ('dns_family', '👨‍👩‍👧 ตั้ง DNS: โหมดครอบครัว+เด็กแล้ว'),
        'fvd_wol': ('wake', '⚡ ส่ง Magic Packet ปลุกเครื่องแล้ว!'),
    }
    action, toast = act_map[kind]
    try:
        code, res = fv_internal('POST', f'/devices/{did}/action', {'action': action})
    except Exception:
        TG.call('answerCallbackQuery', {'callback_query_id': cb['id'], 'text': 'ติดต่อ family-vpn ไม่ได้', 'show_alert': True})
        return
    if code != 200 or not res.get('ok'):
        TG.call('answerCallbackQuery', {'callback_query_id': cb['id'], 'text': str(res.get('error', code))[:120], 'show_alert': True})
        return
    TG.call('answerCallbackQuery', {'callback_query_id': cb['id'], 'text': toast})
    if kind == 'fvd_wol':
        return
    d = res.get('device')
    admin_url = res.get('adminUrl', 'https://homelab.tail285279.ts.net:8443/vpn/#admin')
    msg = cb.get('message') or {}
    if d and msg.get('chat', {}).get('id') and msg.get('message_id'):
        text, kb = _fv_device_card(d, admin_url)
        try:
            TG.call('editMessageText', {
                'chat_id': msg['chat']['id'],
                'message_id': msg['message_id'],
                'text': text,
                'parse_mode': 'HTML',
                'disable_web_page_preview': True,
                'reply_markup': {'inline_keyboard': kb},
            })
        except Exception as e:
            L.log('fv device edit failed', e)


def _fv_wol_callback(cb: dict, target_id: str):
    try:
        code, res = fv_internal('POST', f'/wol/{target_id}/wake', {})
    except Exception:
        TG.call('answerCallbackQuery', {'callback_query_id': cb['id'], 'text': 'ติดต่อ family-vpn ไม่ได้', 'show_alert': True})
        return
    if code != 200 or not res.get('ok'):
        TG.call('answerCallbackQuery', {'callback_query_id': cb['id'], 'text': str(res.get('error', code))[:120], 'show_alert': True})
        return
    TG.call('answerCallbackQuery', {'callback_query_id': cb['id'], 'text': f"⚡ ปลุก {res.get('name', '')} แล้ว!"})
    reply(f"⚡ ส่ง Magic Packet ปลุก <b>{L.esc(res.get('name', ''))}</b> (<code>{L.esc(res.get('mac', ''))}</code> → {L.esc(res.get('target', ''))}:{res.get('port', 9)}) เรียบร้อย!")


# ── people / faces ──────────────────────────────────────────────────────────
def cmd_faces(args):
    def job():
        import people
        if not (args and args[0] == 'noscan'):
            reply('🔍 สแกนหน้าใหม่บนเครื่องลูกข่าย…')
            st = people.scan()
            if st['events']:
                reply(f"เจอ {st['faces']} หน้า (ชัดพอ {st['good']}) · จับคู่คนที่รู้จัก {st['matched']} · กลุ่มใหม่ {st['new_clusters']}")
        cls = people.clusters()
        f = people.sheet(cls)
        if f:
            TG.send_file(f, caption='❓ หน้าที่รอตั้งชื่อ', method='sendPhoto', field='photo', chat_id=OWNER)
        reply(people.cluster_text(cls))
    bg(job, label='faces')


def cmd_who(args):
    import people
    if len(args) < 2 or not args[0].lstrip('#').isdigit():
        reply('ใช้แบบนี้: <code>/who 3 ชื่อ [ครอบครัว|ญาติ|ลูกจ้าง|เพื่อน] [เป็นอะไร]</code>')
        return
    grp = args[2] if len(args) > 2 and args[2] in people.GROUP_ALIASES else None
    rel = ' '.join(args[3:] if grp else args[2:]) or None
    reply(people.name_cluster(int(args[0].lstrip('#')), args[1], grp, rel))


def cmd_merge(args):
    import people
    if len(args) != 2 or not all(a.lstrip('#').isdigit() for a in args):
        reply('ใช้แบบนี้: <code>/merge 3 7</code> (รวม #7 เข้า #3)')
        return
    reply(people.merge(int(args[0].lstrip('#')), int(args[1].lstrip('#'))))


def cmd_junk(args):
    import people
    if not args or not args[0].lstrip('#').isdigit():
        reply('ใช้แบบนี้: <code>/junk 5</code>')
        return
    reply(people.junk(int(args[0].lstrip('#'))))


def cmd_people(_):
    import people
    reply(people.list_people())


def cmd_person(args):
    import people
    if not args:
        reply('ใช้แบบนี้: <code>/person ชื่อ</code> หรือ <code>/person ชื่อ ที่=ร้าน เวลา=8-18 แจ้ง=ผิดปกติ|ไม่แจ้ง|ทุกครั้ง ยินยอม=ใช่</code>')
        return
    kv = dict(a.split('=', 1) for a in args[1:] if '=' in a)
    reply(people.set_fields(args[0], kv) if kv else people.show(args[0]))


def cmd_seen(args):
    import people
    hours = 48.0
    if args and re.fullmatch(r'\d+(\.\d+)?', args[-1]):
        hours, args = float(args[-1]), args[:-1]
    reply(people.seen(args[0] if args else None, hours))


def cmd_forget(args):
    import people
    r = people.get_person(people.db(), args[0]) if args else None
    if not r:
        reply('ใช้แบบนี้: <code>/forget ชื่อ</code> (ลบโปรไฟล์และข้อมูลใบหน้าทั้งหมดของคนนั้น)')
        return
    reply(f"ลบโปรไฟล์ <b>{L.esc(r['name'])}</b> และข้อมูลใบหน้าทั้งหมด? ย้อนกลับไม่ได้",
          [[('🧹 ลบเลย', f"pforget:{r['id']}"), ('ยกเลิก', 'pforget:0')]])


COMMANDS = {
    'start': lambda a: reply(HELP), 'help': lambda a: reply(HELP), 'status': cmd_status, 'energy': cmd_energy,
    'ไฟ': cmd_energy, 'backup': cmd_backup, 'drill': cmd_drill, 'canary': cmd_canary, 'cam': cmd_cam,
    'camnow': cmd_camnow, 'away': cmd_away, 'home': cmd_home, 'review': cmd_review, 'prayer': cmd_prayer,
    'car': cmd_car, 'pay': cmd_pay, 'จ่าย': cmd_pay, 'income': lambda a: cmd_pay(a, 'in'),
    'รับ': lambda a: cmd_pay(a, 'in'), 'money': cmd_money, 'trades': cmd_trades, 'kids': cmd_kids,
    'comments': cmd_comments, 'ytauth': cmd_ytauth, 'clip': cmd_clip, 'ask': cmd_ask, 'hifz': cmd_hifz,
    'vpn': cmd_vpn, 'vpnlist': cmd_vpnlist, 'vpnstatus': cmd_vpnstatus, 'vpnlogin': cmd_vpnlogin, 'vpnwol': cmd_vpnwol,
    'faces': cmd_faces, 'who': cmd_who, 'merge': cmd_merge, 'junk': cmd_junk, 'people': cmd_people,
    'person': cmd_person, 'seen': cmd_seen, 'forget': cmd_forget,
}


# ── media handlers ──────────────────────────────────────────────────────────
def on_voice(msg):
    v = msg.get('voice') or msg.get('audio')
    f = download(v['file_id'], '.ogg' if msg.get('voice') else Path(v.get('file_name', 'a.mp3')).suffix or '.mp3')
    target = L.kv_get('hifz_target')
    if target and time.time() - target.get('at', 0) < 3600:
        reply('📖 กำลังตรวจการท่องจำ (ถอดเสียงอาหรับบน worker)…')
        def job():
            import hifz_coach
            reply(hifz_coach.check(f))
        bg(job, label='hifz')
        return
    reply('🎙️ ได้เสียงแล้ว กำลังถอดเสียงบน worker → สรุป → Obsidian/Keep…')
    def job():
        import voice_note
        r = voice_note.process(f, keep=True, context=msg.get('caption', ''))
        tasks = '\n'.join(f'☐ {L.esc(t)}' for t in r['tasks']) or '–'
        reply(f"📝 <b>{L.esc(r['title'])}</b>\n{L.esc(r['summary'])}\n\n<b>To-do</b>\n{tasks}\n"
              f"{'✅ ส่งเข้า Keep แล้ว' if r['keep_ok'] else ''}\n<code>{L.esc(Path(r['note']).name)}</code>")
    bg(job, label='voice note')


def on_photo(msg):
    ph = msg['photo'][-1]
    f = download(ph['file_id'], '.jpg')
    cap = (msg.get('caption') or '').split()
    if cap and cap[0].split('@')[0].lower() == '/enroll':
        if len(cap) < 2:
            reply('ใส่ชื่อด้วย: แคปชัน <code>/enroll ชื่อ [กลุ่ม] [เป็นอะไร]</code>')
            return
        def enroll_job():
            import people
            grp = cap[2] if len(cap) > 2 and cap[2] in people.GROUP_ALIASES else None
            rel = ' '.join(cap[3:] if grp else cap[2:]) or None
            reply('🙂 กำลังอ่านหน้าบนเครื่องลูกข่าย…')
            reply(people.enroll(cap[1], f, grp, rel))
        bg(enroll_job, label='enroll')
        return
    def job():
        import ledger
        d = ledger.slip_vision(str(f))
        try:  # vision may return "1,250.00" or a missing/garbled amount
            d['amount'] = float(str(d.get('amount') or 0).replace(',', '').replace('฿', '').strip())
        except ValueError:
            d['amount'] = 0.0
        d['direction'] = 'in' if str(d.get('direction', 'out')).lower() in ('in', 'income') else 'out'
        if not d.get('is_slip') or not d['amount']:
            reply('🖼️ รูปนี้ไม่ใช่สลิป/ใบเสร็จ (ถ้าจะจดเงิน พิมพ์ /pay 120 ข้าว)')
            return
        pid = f"slip:{f.stem}"
        with L.life_db() as c:
            c.execute('INSERT OR REPLACE INTO pending(id,kind,payload,status,created_at) VALUES(?,?,?,?,?)',
                      (pid, 'slip', json.dumps(d, ensure_ascii=False), 'open', int(time.time())))
        reply(f"🧾 สลิป {d.get('amount'):,.2f} ฿ · {L.esc(d.get('payee', ''))} · {L.esc(d.get('date', ''))}\n"
              f"หมวด: {L.esc(d.get('category', ''))} · {'รายจ่าย' if d.get('direction', 'out') == 'out' else 'รายรับ'}",
              [[('✅ บันทึก', f'slipok:{f.stem}'), ('🗑️ ไม่ใช่', f'slipno:{f.stem}')]])
    bg(job, label='slip')


# ── callbacks ───────────────────────────────────────────────────────────────
def on_callback(cb):
    data = cb.get('data', '')
    kind, _, arg = data.partition(':')
    if kind in ('fva', 'fva_ads', 'fva_fam', 'fva_off', 'fvd', 'fvs'):
        _fv_callback(cb, kind, arg)
        return
    if kind in ('fvd_off', 'fvd_on', 'fvd_noinet', 'fvd_watch1', 'fvd_watch0', 'fvd_dns_off', 'fvd_dns_ads', 'fvd_dns_fam', 'fvd_ml', 'fvd_wol', 'fva_lock', 'fva_trust'):
        _fv_device_callback(cb, kind, arg)
        return
    if kind == 'fvwol':
        _fv_wol_callback(cb, arg)
        return
    if kind == 'fv_list':
        TG.call('answerCallbackQuery', {'callback_query_id': cb['id']})
        cmd_vpnlist()
        return
    if kind == 'fv_wol':
        TG.call('answerCallbackQuery', {'callback_query_id': cb['id']})
        cmd_vpnwol()
        return
    if kind == 'fv_login':
        TG.call('answerCallbackQuery', {'callback_query_id': cb['id'], 'text': '🔑 กำลังสร้างลิงก์ล็อกอินด่วน 3 นาที...'})
        cmd_vpnlogin()
        return
    TG.call('answerCallbackQuery', {'callback_query_id': cb['id']})
    if kind == 'haoff':
        import presence_watch
        ok = presence_watch.turn_off(arg)
        reply(('✅ ปิดแล้ว ' if ok else '⛔ ไม่อยู่ในรายการที่อนุญาต ') + L.esc(arg))
    elif kind == 'ldel':
        with L.life_db() as c:
            c.execute('DELETE FROM ledger WHERE id=?', (int(arg),))
        reply('↩️ ลบแล้ว')
    elif kind in ('slipok', 'slipno'):
        with L.life_db() as c:
            r = c.execute("SELECT payload, status FROM pending WHERE id=?", (f'slip:{arg}',)).fetchone()
        if not r or r['status'] != 'open':
            reply('รายการนี้จัดการไปแล้ว')
            return
        if kind == 'slipok':
            import ledger
            d = json.loads(r['payload'])
            ledger.add(d['amount'], f"{d.get('payee', '')} {d.get('note', '')}".strip(), d.get('direction', 'out'),
                       d.get('date'), d.get('category'), source='telegram-slip', ref=f'slip:{arg}')
            reply(f"✅ ลงบัญชี {float(d['amount']):,.2f} ฿ แล้ว")
        with L.life_db() as c:
            c.execute("UPDATE pending SET status=? WHERE id=?", ('done' if kind == 'slipok' else 'dismissed', f'slip:{arg}'))
    elif kind == 'ytok':
        import yt_comments
        reply(yt_comments.post(arg))
    elif kind == 'ytno':
        import yt_comments
        yt_comments.dismiss(arg)
        reply('🗑️ ข้ามคอมเมนต์นี้')
    elif kind == 'pforget':
        if arg != '0':
            import people
            r = people.db().execute('SELECT name FROM people WHERE id=?', (int(arg),)).fetchone()
            reply(people.forget(r['name']) if r else 'ลบไปแล้ว')
        else:
            reply('ยกเลิก')
    elif kind == 'clip' and arg in CLIP_SLOTS:
        run_clip(arg)


# ── main loop ───────────────────────────────────────────────────────────────
def handle(upd):
    if 'callback_query' in upd:
        cb = upd['callback_query']
        if str(cb.get('message', {}).get('chat', {}).get('id')) == OWNER:
            on_callback(cb)
        return
    msg = upd.get('message') or upd.get('edited_message')
    if not msg or str(msg.get('chat', {}).get('id')) != OWNER:
        return
    if msg.get('voice') or msg.get('audio'):
        return on_voice(msg)
    if msg.get('photo'):
        return on_photo(msg)
    text = (msg.get('text') or '').strip()
    if not text:
        return
    if text.startswith('/'):
        parts = text[1:].split()
        name = parts[0].split('@')[0].lower()
        fn = COMMANDS.get(name)
        if fn:
            L.log('cmd', name)
            try:
                fn(parts[1:])
            except Exception as e:
                L.log(traceback.format_exc()[-800:])
                reply(f'❌ /{L.esc(name)}: <code>{L.esc(str(e)[:300])}</code>')
        else:
            reply('ไม่รู้จักคำสั่งนี้ — /help')
    elif re.match(r'https?://localhost[/?]\S*[?&]code=', text):
        # a bare OAuth redirect URL pasted without "/ytauth " — never treat it as a search query
        try:
            cmd_ytauth([text.split()[0]])
        except Exception as e:
            L.log(traceback.format_exc()[-800:])
            reply(f'❌ ytauth: <code>{L.esc(str(e)[:300])}</code>\nโค้ดหมดอายุเร็ว (~10 นาที) หรือใช้ซ้ำไม่ได้ — พิมพ์ /ytauth main เพื่อเริ่มใหม่')
    else:
        cmd_ask(text.split())


def presence_loop():
    import presence_watch
    while True:
        try:
            presence_watch.tick(TG)
        except Exception as e:
            L.log('presence tick failed', e)
        time.sleep(60)


def set_commands():
    cmds = [('status', 'สถานะเซิร์ฟเวอร์'), ('energy', 'ไฟฟ้า + พยากรณ์บิล'), ('ask', 'ถามสมองรวม'),
            ('review', 'Weekly Life Review'), ('cam', 'เหตุการณ์กล้อง'), ('camnow', 'ภาพกล้องตอนนี้'),
            ('money', 'กระแสเงินสด'), ('pay', 'จดรายจ่าย'), ('car', 'สมุดรถ'), ('trades', 'สมุดเทรด'),
            ('kids', 'สมุดฝึกเด็ก'), ('prayer', 'เวลาละหมาด'), ('hifz', 'ตรวจท่องจำ'), ('comments', 'คอมเมนต์ YouTube'),
            ('vpn', 'คำขอเข้าและสถานะ Family VPN'), ('vpnlist', 'จัดการเครื่อง Family VPN'),
            ('vpnwol', 'ปลุกคอมผ่าน Wake-on-LAN'),
            ('vpnlogin', 'ลิงก์เข้าหน้าแอดมิน VPN ด่วน (3 นาที)'),
            ('clip', 'สั่งทำคลิป'), ('backup', 'สถานะ backup'), ('drill', 'ทดสอบกู้ backup'), ('canary', 'ตรวจไฟล์เพี้ยน'),
            ('faces', 'หน้าที่รอตั้งชื่อ'), ('people', 'คนที่รู้จัก'), ('seen', 'เห็นใครบ้าง'), ('away', 'โหมดเฝ้าบ้าน'), ('home', 'กลับบ้าน'), ('help', 'คำสั่งทั้งหมด')]
    TG.call('setMyCommands', {'commands': [{'command': c, 'description': d} for c, d in cmds]})


def main():
    if not TG.token or not OWNER:
        raise SystemExit('telegram env missing')
    set_commands()
    threading.Thread(target=presence_loop, daemon=True).start()
    offset = L.kv_get('tg_offset', 0)
    if not offset:  # first start: skip the backlog so stale commands are not replayed
        res = TG.call('getUpdates', {'offset': -1, 'timeout': 0})
        if res.get('result'):
            offset = res['result'][-1]['update_id'] + 1
            L.kv_set('tg_offset', offset)
    L.log('lifeos-bot polling as owner', OWNER[:3] + '…')
    while True:
        try:
            res = TG.call('getUpdates', {'offset': offset, 'timeout': 50,
                                         'allowed_updates': ['message', 'callback_query']}, timeout=70)
            for upd in res.get('result', []):
                offset = upd['update_id'] + 1
                L.kv_set('tg_offset', offset)
                try:
                    handle(upd)
                except Exception:
                    L.log(traceback.format_exc()[-1000:])
        except Exception as e:
            L.log('poll error', e)
            time.sleep(5)


if __name__ == '__main__':
    main()
