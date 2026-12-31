#!/usr/bin/env python3
"""Weekly Life Review (#2) — every Sunday night, one PDF for the whole life.

Health (steps, sleep, weight), energy + bill forecast, driving, trading bot, YouTube/FB,
Mizan POS sales, cash-flow ledger, BrightSpeak kids, home cameras, server safety
(restore drill / canary / backup) + a short Gemini narrative. Sent to Telegram as a PDF,
and วาฮิด (AI Call) is scheduled to phone a 2-minute summary outside prayer times.

  weekly_review.py [--notify] [--call] [--days 7]
"""
from __future__ import annotations

import argparse
import datetime as dt
import html
import json
import subprocess
import sys
import time
import urllib.request
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import lifeos_common as L  # noqa: E402

E = html.escape
DASH = 'http://172.17.0.1:8090'


def safe(fn, *a, **k):
    try:
        return fn(*a, **k)
    except Exception as e:  # one broken source must not kill the review
        L.log(f'{fn.__name__} failed: {e}')
        return {'error': str(e)[:160]}


def health(days):
    since = int((time.time() - days * 86400) * 1000)
    prev = int((time.time() - 2 * days * 86400) * 1000)
    with L.ro(L.VAULT_DB) as c:
        def steps(a, b):
            rows = c.execute("SELECT date(ts/1000,'unixepoch','+7 hours') d, max(value) v FROM health_samples "
                             "WHERE metric='steps_daily_agg' AND ts>=? AND ts<? GROUP BY d", (a, b)).fetchall()
            if not rows:
                rows = c.execute("SELECT date(ts/1000,'unixepoch','+7 hours') d, sum(value) v FROM health_samples "
                                 "WHERE metric='steps' AND ts>=? AND ts<? GROUP BY d", (a, b)).fetchall()
            return {r['d']: r['v'] for r in rows}
        now_ms = int(time.time() * 1000)
        s_now, s_prev = steps(since, now_ms), steps(prev, since)
        sleep = c.execute("SELECT ts, end_ts FROM health_samples WHERE metric='sleep_session' AND ts>=?",
                          (since,)).fetchall()
        nights: dict[str, float] = {}
        for r in sleep:  # the watch splits a night into several sessions → sum per wake-up date
            if r['end_ts'] and r['end_ts'] > r['ts']:
                day = dt.datetime.fromtimestamp(r['end_ts'] / 1000, L.TZ).date().isoformat()
                nights[day] = nights.get(day, 0) + (r['end_ts'] - r['ts']) / 3.6e6
        hrs = list(nights.values())
        w = c.execute('SELECT date, kg FROM wl_weights ORDER BY ts DESC LIMIT 14').fetchall()
    week_w = [r for r in w if r['date'] >= (L.now().date() - dt.timedelta(days=days)).isoformat()]
    return {'steps_avg': round(sum(s_now.values()) / max(1, len(s_now))) if s_now else None,
            'steps_prev_avg': round(sum(s_prev.values()) / max(1, len(s_prev))) if s_prev else None,
            'steps_by_day': s_now, 'sleep_avg_h': round(sum(hrs) / len(hrs), 1) if hrs else None,
            'sleep_nights': len(hrs), 'weight_last': w[0]['kg'] if w else None,
            'weight_change': round(week_w[0]['kg'] - week_w[-1]['kg'], 1) if len(week_w) >= 2 else None}


def energy(days):
    import energy_insight
    a = energy_insight.analyse()
    last = list(a['daily'].items())[-days:]
    return {'week_kwh': round(sum(v for _, v in last), 1), 'by_day': dict(last), 'forecast_thb': a['forecast_thb'],
            'forecast_kwh': a['forecast_kwh'], 'cycle_end': a['cycle_end'], 'baseload_w': a['baseload_w'],
            'alerts': a['alerts'], 'rate': a['rate']}


def driving(days):
    with L.ro(L.VAULT_DB) as c:
        r = c.execute('SELECT count(*) n, COALESCE(sum(distance_km),0) km, COALESCE(max(max_speed_kmh),0) vmax, '
                      'COALESCE(sum(duration_min),0) mins FROM map_trips WHERE start_ts>?',
                      (int((time.time() - days * 86400) * 1000),)).fetchone()
    return {'trips': r['n'], 'km': round(r['km'], 1), 'max_kmh': round(r['vmax']), 'hours': round(r['mins'] / 60, 1)}


def trading(days):
    import trade_journal
    a = trade_journal.analyse(days)
    return {k: a[k] for k in ('trades', 'net_usdt', 'win_rate', 'max_drawdown_usdt', 'stuck_bags', 'stuck_bags_usdt',
                              'risk_score')} | {'worst_reason': a['by_reason'][0] if a['by_reason'] else None}


def media(days):
    d = json.loads(Path('/home/dev/.gemini/outputs/video-studio/youtube_analytics_history.json').read_text())
    snaps = d['snapshots']
    last = snaps[-1]
    cutoff = (L.now().date() - dt.timedelta(days=days)).isoformat()
    base = next((s for s in snaps if s['date'] >= cutoff), snaps[0])
    ch, b = last['channel'], base['channel']
    fb, fb0 = last.get('facebook') or {}, base.get('facebook') or {}
    return {'yt_views_week': ch['totalViews'] - b['totalViews'], 'yt_subs': ch['subscribers'],
            'yt_subs_week': ch['subscribers'] - b['subscribers'],
            'islamic_subs': (ch.get('islamicChannel') or {}).get('subscribers'),
            'fb_views_week': (fb.get('views') or 0) - (fb0.get('views') or 0) if fb0.get('views') else None,
            'fb_followers': fb.get('followers'), 'as_of': last['date']}


def pos_sales(days):
    q = ("SELECT t.name, count(*), COALESCE(sum(s.total),0), COALESCE(sum(s.total-s.cost_total),0) FROM sales s "
         "JOIN tenants t ON t.id=s.tenant_id WHERE s.voided_at IS NULL AND s.sold_at > now() - interval "
         f"'{int(days)} days' GROUP BY t.name")
    p = subprocess.run(['docker', 'exec', 'khaidee-db', 'psql', '-U', 'postgres', '-d', 'khaidee', '-tA', '-F', '|',
                        '-c', q], capture_output=True, text=True, timeout=30)
    rows = [ln.split('|') for ln in p.stdout.strip().splitlines() if ln]
    return {'shops': [{'name': r[0], 'bills': int(r[1]), 'total': float(r[2]), 'gross_profit': float(r[3])}
                      for r in rows]}


def money(days):
    since = (L.now().date() - dt.timedelta(days=days)).isoformat()
    with L.life_db() as c:
        rows = c.execute("SELECT direction, category, sum(amount) s FROM ledger WHERE date>=? GROUP BY 1,2 "
                         "ORDER BY s DESC", (since,)).fetchall()
    return {'out': round(sum(r['s'] for r in rows if r['direction'] == 'out'), 2),
            'in': round(sum(r['s'] for r in rows if r['direction'] == 'in'), 2),
            'top': [(r['category'], round(r['s'], 2)) for r in rows if r['direction'] == 'out'][:4]}


def kids(days):
    import sqlite3
    c = sqlite3.connect('file:/home/dev/projects/brightspeak-academy/data/brightspeak.db?mode=ro', uri=True)
    c.row_factory = sqlite3.Row
    since = (L.now() - dt.timedelta(days=days)).astimezone(dt.timezone.utc).isoformat()
    out = []
    for s in c.execute('SELECT id, name, nickname, total_stars, streak_days FROM students'):
        r = c.execute('SELECT count(*) n, COALESCE(sum(attempts),0) a FROM student_skill_mastery WHERE student_id=? '
                      'AND last_seen_at>?', (s['id'], since)).fetchone()
        out.append({'name': s['nickname'] or s['name'], 'stars': s['total_stars'], 'streak': s['streak_days'],
                    'skills_practised': r['n']})
    return {'kids': out}


def cameras(days):
    import camera_watch
    ev = camera_watch.history(days * 24)
    return {'events': len(ev), 'people': sum(1 for e in ev if e['people']), 'packages': sum(1 for e in ev if e['packages'])}


def safety(days):
    def j(name):
        f = L.STATE_DIR / name
        return json.loads(f.read_text()) if f.exists() else {}
    dr, ca = j('restore-drill.json'), j('integrity-last.json')
    log = Path('/home/dev/projects/lab-dashboard/cron-logs/homelab_backup.log')
    last_ok = next((ln[1:20] for ln in reversed(log.read_text(errors='ignore').splitlines()) if 'done:' in ln), None) \
        if log.exists() else None
    return {'drill_ok': dr.get('ok'), 'drill_at': (dr.get('at') or '')[:10], 'canary_findings': len(ca.get('findings', [])),
            'canary_at': (ca.get('at') or '')[:10], 'last_backup': last_ok}


def collect(days: int) -> dict:
    return {'period': f"{(L.now() - dt.timedelta(days=days)):%d/%m} – {L.now():%d/%m/%Y}",
            'health': safe(health, days), 'energy': safe(energy, days), 'driving': safe(driving, days),
            'trading': safe(trading, days), 'media': safe(media, days), 'pos': safe(pos_sales, days),
            'money': safe(money, days), 'kids': safe(kids, days), 'cameras': safe(cameras, days),
            'safety': safe(safety, days)}


def narrative(d: dict) -> dict:
    prompt = ('คุณคือเพื่อนสนิทปากร้ายแต่ใจดี (ไอ้เท่ง ใช้ กู/มึง ได้ แต่ไม่หยาบเกิน) สรุปชีวิตสัปดาห์นี้จากข้อมูล JSON '
              'ตอบ JSON: {"headline":"ประโยคเดียวแซ่บๆ","wins":["3 เรื่องดี"],"watch":["3 เรื่องต้องระวัง"],'
              '"next_week":["3 ข้อทำได้จริง"],"call_script":"บทพูดโทรศัพท์ภาษาสุภาพแบบวาฮิด (ใช้ครับ/นายท่าน) ≤280 ตัวอักษร"} '
              'ใช้เฉพาะตัวเลขที่มีจริง ถ้าแหล่งไหน error ให้ข้าม\n\n' + json.dumps(d, ensure_ascii=False, default=str))
    try:
        return json.loads(L.gemini_text(prompt, json_mode=True))
    except Exception as e:
        L.log('narrative failed', e)
        return {'headline': 'สรุปสัปดาห์', 'wins': [], 'watch': [], 'next_week': [], 'call_script': ''}


def bars(series: dict, unit: str, color: str) -> str:
    if not series:
        return '<p class=muted>ไม่มีข้อมูล</p>'
    mx = max(series.values()) or 1
    cols = ''.join(f'<div class="bar"><span style="height:{v / mx * 100:.0f}%;background:{color}"></span>'
                   f'<b>{v:,.0f}</b><i>{k[-5:].replace("-", "/")}</i></div>' for k, v in series.items())
    return f'<div class="bars" title="{E(unit)}">{cols}</div>'


def card(title, body, icon):
    return f'<section class="card"><h3>{icon} {E(title)}</h3>{body}</section>'


def kv(rows):
    return '<table>' + ''.join(f'<tr><td>{E(str(k))}</td><td><b>{E(str(v))}</b></td></tr>' for k, v in rows
                               if v not in (None, '', 'None')) + '</table>'


def render_html(d: dict, n: dict) -> str:
    h, e, dr, t, m, p, mo, k, ca, sf = (d[x] for x in ('health', 'energy', 'driving', 'trading', 'media', 'pos', 'money',
                                                        'kids', 'cameras', 'safety'))
    cards = [
        card('สุขภาพ', kv([('ก้าวเฉลี่ย/วัน', f"{h.get('steps_avg') or 0:,}" + (f" (สัปดาห์ก่อน {h['steps_prev_avg']:,})" if h.get('steps_prev_avg') else '')),
                           ('นอนเฉลี่ย', f"{h['sleep_avg_h']} ชม. ({h['sleep_nights']} คืน)" if h.get('sleep_avg_h') else None),
                           ('น้ำหนักล่าสุด', f"{h['weight_last']} กก." if h.get('weight_last') else None),
                           ('เปลี่ยนในสัปดาห์', f"{h['weight_change']:+} กก." if h.get('weight_change') is not None else None)])
             + bars(h.get('steps_by_day') or {}, 'steps', '#22c55e'), '💪'),
        card('ไฟฟ้า', kv([('ใช้ 7 วัน', f"{e.get('week_kwh')} kWh ≈ {round((e.get('week_kwh') or 0) * (e.get('rate') or 4.42)):,} ฿"),
                          ('คาดบิลรอบนี้', f"{e.get('forecast_thb', 0):,} ฿ ({e.get('forecast_kwh')} kWh) ตัดรอบ {e.get('cycle_end', '')[5:]}"),
                          ('โหลดตลอดเวลา', f"{e.get('baseload_w')} W")]) + bars(e.get('by_day') or {}, 'kWh', '#f59e0b')
             + ''.join(f'<p class=warn>🚨 {E(a)}</p>' for a in e.get('alerts') or []), '⚡'),
        card('การเดินทาง', kv([('ทริป', dr.get('trips')), ('ระยะทาง', f"{dr.get('km')} กม."),
                               ('เวลาบนถนน', f"{dr.get('hours')} ชม."), ('เร็วสุด', f"{dr.get('max_kmh')} กม./ชม.")]), '🚗'),
        card('บอทเทรด', kv([('ไม้ที่ปิด', t.get('trades')), ('สุทธิ', f"{t.get('net_usdt', 0):+.3f} USDT"),
                            ('ชนะ', f"{t.get('win_rate')}%"), ('Max DD', t.get('max_drawdown_usdt')),
                            ('ติดดอย', f"{t.get('stuck_bags')} ไม้ / {t.get('stuck_bags_usdt')} USDT"),
                            ('ความเสี่ยง', f"{t.get('risk_score')}/100")]), '📈'),
        card('ช่องคอนเทนต์', kv([('YouTube วิวสัปดาห์นี้', f"{m.get('yt_views_week', 0):,}"),
                                 ('ผู้ติดตาม YT', f"{m.get('yt_subs')} ({m.get('yt_subs_week', 0):+})"),
                                 ('ใจที่สงบเมื่อรำลึก', f"{m.get('islamic_subs')} subs"),
                                 ('Facebook วิว', f"{m['fb_views_week']:,}" if m.get('fb_views_week') is not None else None),
                                 ('FB followers', m.get('fb_followers'))]), '🎬'),
        card('ร้านค้า (Mizan POS)', kv([(s['name'], f"{s['bills']} บิล · {s['total']:,.0f} ฿ · กำไรขั้นต้น {s['gross_profit']:,.0f} ฿")
                                        for s in p.get('shops', [])]) or '<p class=muted>ไม่มีบิลสัปดาห์นี้</p>', '🛒'),
        card('เงิน', kv([('รายจ่ายที่จด', f"{mo.get('out', 0):,.2f} ฿"), ('รายรับที่จด', f"{mo.get('in', 0):,.2f} ฿")]
                        + [(c, f'{v:,.2f} ฿') for c, v in mo.get('top', [])]), '💸'),
        card('เด็กๆ (BrightSpeak)', kv([(x['name'], f"⭐ {x['stars']} · 🔥 {x['streak']} วัน · ฝึก {x['skills_practised']} ทักษะ")
                                        for x in k.get('kids', [])]), '🧒'),
        card('บ้าน & กล้อง', kv([('เหตุการณ์กล้อง', ca.get('events')), ('เห็นคน', ca.get('people')),
                                 ('พัสดุ', ca.get('packages'))]), '📷'),
        card('ความปลอดภัยเซิร์ฟเวอร์', kv([('Backup ล่าสุด', sf.get('last_backup')),
                                           ('Restore drill', ('✅ ผ่าน ' if sf.get('drill_ok') else '❌ ') + str(sf.get('drill_at'))),
                                           ('Integrity canary', f"{sf.get('canary_findings')} ปัญหา ({sf.get('canary_at')})")]), '🛡️'),
    ]
    li = lambda xs: ''.join(f'<li>{E(x)}</li>' for x in xs or [])
    return f'''<!doctype html><html lang="th"><meta charset="utf-8"><title>Weekly Life Review</title>
<style>@page{{size:A4;margin:10mm}}body{{font-family:"Noto Sans Thai","Sarabun",sans-serif;color:#0f172a;margin:0}}
.hero{{background:linear-gradient(135deg,#0f172a,#1e3a8a 60%,#7c3aed);color:#fff;padding:22px 26px;border-radius:18px}}
.hero h1{{margin:0;font-size:26px}}.hero p{{margin:6px 0 0;opacity:.9}}.hl{{font-size:18px;margin-top:10px!important;font-weight:700}}
.trio{{display:grid;grid-template-columns:repeat(3,1fr);gap:10px;margin:12px 0}}.trio div{{border-radius:14px;padding:10px 14px;font-size:12.5px}}
.trio h4{{margin:0 0 4px}}.trio ul{{margin:0;padding-left:16px}}.g{{background:#dcfce7}}.y{{background:#fef3c7}}.b{{background:#e0e7ff}}
.grid{{display:grid;grid-template-columns:1fr 1fr;gap:10px}}.card{{border:1px solid #e2e8f0;border-radius:14px;padding:10px 14px;break-inside:avoid}}
.card h3{{margin:0 0 6px;font-size:15px}}table{{width:100%;font-size:12px;border-collapse:collapse}}td{{padding:2px 0}}td:last-child{{text-align:right}}
.bars{{display:flex;gap:4px;align-items:flex-end;height:70px;margin-top:6px}}.bar{{flex:1;display:flex;flex-direction:column;align-items:center;justify-content:flex-end;height:100%;font-size:8px}}
.bar span{{width:100%;border-radius:4px 4px 0 0;min-height:2px}}.bar b{{font-weight:600}}.bar i{{color:#64748b;font-style:normal}}
.warn{{color:#b91c1c;font-size:12px;margin:4px 0}}.muted{{color:#94a3b8;font-size:12px}}footer{{text-align:center;color:#94a3b8;font-size:10px;margin-top:8px}}</style>
<div class="hero"><h1>🗓️ Weekly Life Review</h1><p>{E(d['period'])} · homelab Life OS</p><p class="hl">{E(n.get('headline', ''))}</p></div>
<div class="trio"><div class="g"><h4>✅ เรื่องดี</h4><ul>{li(n.get('wins'))}</ul></div>
<div class="y"><h4>⚠️ ต้องระวัง</h4><ul>{li(n.get('watch'))}</ul></div>
<div class="b"><h4>🎯 สัปดาห์หน้า</h4><ul>{li(n.get('next_week'))}</ul></div></div>
<div class="grid">{"".join(cards)}</div><footer>สร้างอัตโนมัติ {L.now():%d/%m/%Y %H:%M} · ข้อมูลจาก PZEM, Bio-OS, Personal Map, OnePercentBot, YouTube, Mizan POS, BrightSpeak</footer></html>'''


def schedule_call(script: str) -> str:
    import prayer_guard
    at = L.now() + dt.timedelta(minutes=10)
    for _ in range(12):  # step past any prayer quiet window
        q = prayer_guard.quiet_now(at)
        if not q:
            break
        at = q[1] + dt.timedelta(minutes=5)
    body = {'title': 'สรุปชีวิตประจำสัปดาห์', 'message': script[:300], 'run_at_iso': at.strftime('%Y-%m-%dT%H:%M:00+07:00'),
            'briefing': False, 'mode': 'lite'}
    req = urllib.request.Request(f'{DASH}/api/voice/schedules', data=json.dumps(body).encode(),
                                 headers={'Content-Type': 'application/json'})
    with urllib.request.urlopen(req, timeout=20) as r:
        out = json.loads(r.read())
    return out.get('confirmedThaiTime') or out.get('error') or str(out)[:120]


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument('--days', type=int, default=7)
    ap.add_argument('--notify', action='store_true')
    ap.add_argument('--call', action='store_true')
    a = ap.parse_args()
    d = collect(a.days)
    n = narrative(d)
    out = L.OUT_DIR / 'weekly'
    out.mkdir(parents=True, exist_ok=True)
    page = out / f'weekly-review-{L.now():%Y%m%d}.html'
    page.write_text(render_html(d, n), encoding='utf-8')
    (out / f'weekly-review-{L.now():%Y%m%d}.json').write_text(json.dumps({'data': d, 'narrative': n}, ensure_ascii=False,
                                                                         default=str, indent=1))
    pdf = L.html_to_pdf(page)
    print(pdf)
    print(n.get('headline'))
    if a.notify:
        cap = (f"🗓️ <b>Weekly Life Review</b> {E(d['period'])}\n{E(n.get('headline', ''))}\n"
               f"<a href=\"{L.local_file_url(pdf)}\">เปิด PDF</a>")
        L.Telegram().send_file(pdf, caption=cap)
    if a.call and n.get('call_script'):
        print('call scheduled:', schedule_call(n['call_script']))
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
