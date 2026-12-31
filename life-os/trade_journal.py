#!/usr/bin/env python3
"""Trade journal + AI post-mortem (#20) for OnePercentBotTrade.

The bot already has History / PnL Calendar / Trade Analysis pages; this adds what they
don't: "why did we lose" grouped by exit reason/symbol/hour, a risk meter (drawdown,
losing streak, stuck recovery bags) and a short Gemini post-mortem.
Read-only: queries MongoDB through `docker exec lab-mongodb mongosh`.

  trade_journal.py [--days 7] [--ai] [--notify] [--json]
"""
from __future__ import annotations

import argparse
import json
import os
import subprocess
import sys
from collections import defaultdict
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import lifeos_common as L  # noqa: E402

BOT_ENV = Path('/home/dev/projects/OnePercentBotTrade/.env')


def mongo(js: str):
    uri = L.read_env(BOT_ENV).get('MONGODB_URI', '')
    p = subprocess.run(['docker', 'exec', '-i', '-e', f'MURI={uri}', 'lab-mongodb', 'mongosh', '--quiet', '--nodb',
                        '--eval', f'db = connect(process.env.MURI); print(EJSON.stringify(({js})))'],
                       capture_output=True, text=True, timeout=90)
    if p.returncode:
        raise RuntimeError(p.stderr.strip()[-300:])
    return json.loads(p.stdout.strip().splitlines()[-1])


def fetch(days: int) -> dict:
    since = f'new Date(Date.now() - {days} * 86400000)'
    sold = mongo(f"""db.trades.find({{state: 'sold', sellFilledAt: {{$gte: {since}}}}},
        {{symbol:1, timeframe:1, realizedPnl:1, pnlPercent:1, sellReason:1, buyFilledAt:1, sellFilledAt:1,
          buyQuoteQty:1, botId:1}}).sort({{sellFilledAt: 1}}).toArray()""")
    bags = mongo("""db.trades.find({state: 'waiting_sell_recovery'},
        {symbol:1, buyPrice:1, buyQty:1, buyQuoteQty:1, buyFilledAt:1}).toArray()""")
    return {'sold': sold, 'bags': bags}


def _ts(v):
    if isinstance(v, dict) and '$date' in v:
        d = v['$date']
        return d if isinstance(d, str) else str(d)
    return str(v or '')


def analyse(days: int = 7) -> dict:
    d = fetch(days)
    sold = d['sold']
    pnl = [float(t.get('realizedPnl') or 0) for t in sold]
    wins = [p for p in pnl if p > 0]
    losses = [p for p in pnl if p <= 0]
    eq, peak, mdd = 0.0, 0.0, 0.0
    streak = worst_streak = 0
    for p in pnl:
        eq += p
        peak = max(peak, eq)
        mdd = min(mdd, eq - peak)
        streak = streak + 1 if p <= 0 else 0
        worst_streak = max(worst_streak, streak)

    def group(key):
        g = defaultdict(lambda: {'n': 0, 'pnl': 0.0, 'losses': 0})
        for t in sold:
            k = key(t)
            g[k]['n'] += 1
            g[k]['pnl'] += float(t.get('realizedPnl') or 0)
            g[k]['losses'] += float(t.get('realizedPnl') or 0) <= 0
        return sorted(({'key': k, **v, 'pnl': round(v['pnl'], 4)} for k, v in g.items()), key=lambda x: x['pnl'])

    by_reason = group(lambda t: t.get('sellReason') or 'unknown')
    by_symbol = group(lambda t: t.get('symbol') or '?')
    by_hour = group(lambda t: (int(_ts(t.get('buyFilledAt'))[11:13] or 0) + 7) % 24 if _ts(t.get('buyFilledAt'))[11:13].isdigit() else -1)
    bag_usdt = sum(float(b.get('buyQuoteQty') or 0) for b in d['bags'])
    risk = 0
    risk += min(40, abs(mdd) * 8)
    risk += min(25, worst_streak * 3)
    risk += min(35, bag_usdt / 3)
    return {
        'days': days, 'trades': len(sold), 'net_usdt': round(sum(pnl), 4),
        'win_rate': round(len(wins) / len(pnl) * 100, 1) if pnl else None,
        'avg_win': round(sum(wins) / len(wins), 4) if wins else 0, 'avg_loss': round(sum(losses) / len(losses), 4) if losses else 0,
        'max_drawdown_usdt': round(mdd, 4), 'worst_losing_streak': worst_streak,
        'stuck_bags': len(d['bags']), 'stuck_bags_usdt': round(bag_usdt, 2),
        'risk_score': round(min(100, risk)), 'by_reason': by_reason, 'by_symbol_worst': by_symbol[:5],
        'by_symbol_best': by_symbol[-3:][::-1], 'by_hour_worst': [h for h in by_hour if h['pnl'] < 0][:4],
    }


def meter(score: int) -> str:
    n = round(score / 10)
    return ('🟩' * min(n, 4) + '🟨' * max(0, min(n, 7) - 4) + '🟥' * max(0, n - 7)).ljust(1) + '⬜' * (10 - n)


def render(a: dict, ai: str | None = None) -> str:
    lines = [f"📈 <b>สมุดเทรด {a['days']} วัน</b> · {a['trades']} ไม้ · สุทธิ <b>{a['net_usdt']:+.3f} USDT</b>",
             f"ชนะ {a['win_rate']}% · เฉลี่ยกำไร {a['avg_win']:+.4f} / ขาดทุน {a['avg_loss']:+.4f}",
             f"Max DD {a['max_drawdown_usdt']:+.3f} · แพ้ติดกันสูงสุด {a['worst_losing_streak']} ไม้ · "
             f"ติดดอย {a['stuck_bags']} ไม้ ({a['stuck_bags_usdt']} USDT)",
             f"มิเตอร์ความเสี่ยง {meter(a['risk_score'])} {a['risk_score']}/100", '<b>เหตุผลออก (แย่สุดก่อน)</b>']
    for r in a['by_reason'][:6]:
        lines.append(f"• {L.esc(r['key'])}: {r['n']} ไม้ ({r['losses']} แพ้) {r['pnl']:+.4f}")
    if a['by_symbol_worst']:
        lines.append('เหรียญที่ฉุด: ' + ', '.join(f"{s['key']} {s['pnl']:+.3f}" for s in a['by_symbol_worst'][:3]))
    if a['by_hour_worst']:
        lines.append('ชั่วโมงเข้าแล้วแพ้ (เวลาไทย): ' + ', '.join(f"{h['key']:02d}:00 {h['pnl']:+.3f}"
                                                              for h in a['by_hour_worst'] if h['key'] >= 0))
    if ai:
        lines += ['', f'🤖 {L.esc(ai)}']
    return '\n'.join(lines)


def ai_review(a: dict) -> str:
    prompt = ('คุณคือโค้ชเทรดคริปโตที่พูดตรง สรุปเป็นภาษาไทย 4-6 บรรทัด: ไม้ไหนแพ้เพราะอะไร (ดู sellReason), '
              'อะไรที่ควรทดลองเปลี่ยนโดยต้อง replay/backtest ก่อน (ห้ามแนะนำให้แก้บอทสด), และความเสี่ยงตอนนี้. '
              'อย่าแต่งตัวเลขที่ไม่มีในข้อมูล\n\n' + json.dumps(a, ensure_ascii=False))
    return L.gemini_text(prompt).replace('**', '').strip()


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument('--days', type=int, default=7)
    ap.add_argument('--ai', action='store_true')
    ap.add_argument('--notify', action='store_true')
    ap.add_argument('--json', action='store_true')
    args = ap.parse_args()
    a = analyse(args.days)
    if args.json:
        print(json.dumps(a, ensure_ascii=False, indent=1))
        return 0
    txt = render(a, ai_review(a) if args.ai else None)
    print(txt)
    if args.notify:
        L.notify(txt)
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
