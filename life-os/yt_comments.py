#!/usr/bin/env python3
"""YouTube comment assistant (#13): new comments → AI Thai reply drafts → approve in Telegram.

The upload tokens only have youtube.upload + readonly; commentThreads (read AND reply)
needs youtube.force-ssl, so this tool keeps its own token per channel
(~/.config/lab-social/youtube_token_comments[_<channel>].json, upload tokens untouched):
  yt_comments.py auth main|islamic  → open the URL, approve, copy the http://localhost/?code=…
  yt_comments.py auth-finish '<url>'  (or Telegram: /ytauth main, then paste the URL)
If posting still fails, [✅ ส่ง] falls back to the draft + a deep link to paste in one tap.

  yt_comments.py scan [--notify]     (cron every 2 h)
  yt_comments.py post <pending_id>   (called by the Telegram bot)
"""
from __future__ import annotations

import argparse
import json
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import lifeos_common as L  # noqa: E402

CFG = Path('/home/dev/.config/lab-social')
API = 'https://www.googleapis.com/youtube/v3'
CHANNELS = {'main': 'youtube_token.json', 'islamic': 'youtube_token_islamic.json'}
VOICE = {
    'main': 'แอดมินช่องสาระความรู้ (ข่าว/เทค/สุขภาพ/ประวัติศาสตร์) เป็นกันเอง สุภาพ ขอบคุณที่ดู ตอบสั้น 1-2 ประโยค',
    'islamic': 'แอดมินเพจ "ใจที่สงบเมื่อรำลึก" สุภาพ อ่อนโยน ใช้คำทักทายแบบมุสลิมได้ (อามีน, ญะซากัลลอฮุค็อยร็อน) '
               'ห้ามออกฟัตวา/ชี้ขาดประเด็นศาสนา ถ้าถามข้อกฎหมายศาสนาให้แนะนำถามอุละมาอ์ ตอบสั้น 1-2 ประโยค',
}


def access_token(fname: str) -> str:
    tok = json.loads((CFG / fname).read_text())
    if tok.get('expiry_ts', 0) > time.time() + 60 and tok.get('token'):
        return tok['token']
    body = urllib.parse.urlencode({'client_id': tok['client_id'], 'client_secret': tok['client_secret'],
                                   'refresh_token': tok['refresh_token'], 'grant_type': 'refresh_token'}).encode()
    with urllib.request.urlopen(urllib.request.Request(tok.get('token_uri', 'https://oauth2.googleapis.com/token'),
                                                       data=body), timeout=20) as r:
        d = json.loads(r.read())
    return d['access_token']  # not written back: the upload tool owns that file


def yt(fname: str, path: str, params: dict, body: dict | None = None) -> dict:
    url = f'{API}/{path}?{urllib.parse.urlencode(params)}'
    req = urllib.request.Request(url, data=json.dumps(body).encode() if body else None,
                                 headers={'Authorization': f'Bearer {access_token(fname)}',
                                          'Content-Type': 'application/json'},
                                 method='POST' if body else 'GET')
    with urllib.request.urlopen(req, timeout=30) as r:
        return json.loads(r.read())


SCOPES = ['https://www.googleapis.com/auth/youtube.upload', 'https://www.googleapis.com/auth/youtube.readonly',
          'https://www.googleapis.com/auth/youtube.force-ssl']
REDIRECT = 'http://localhost'


def comments_token(channel: str) -> str:
    return f"youtube_token_comments{'' if channel == 'main' else '_' + channel}.json"


def read_token(channel: str) -> str | None:
    """commentThreads.list needs youtube.force-ssl — only the comments token has it."""
    f = comments_token(channel)
    return f if (CFG / f).exists() else None


def auth_url(channel: str) -> str:
    sec = json.loads((CFG / 'youtube_client_secret.json').read_text())['installed']
    L.kv_set('ytauth_channel', channel)
    return 'https://accounts.google.com/o/oauth2/auth?' + urllib.parse.urlencode({
        'client_id': sec['client_id'], 'redirect_uri': REDIRECT, 'response_type': 'code', 'access_type': 'offline',
        'prompt': 'consent', 'scope': ' '.join(SCOPES), 'state': channel})


def auth_finish(redirected_url: str) -> str:
    """Paste the (failed-to-load) http://localhost/?code=… URL from the browser after consent."""
    q = urllib.parse.parse_qs(urllib.parse.urlparse(redirected_url.strip()).query)
    code = (q.get('code') or [redirected_url.strip()])[0]
    channel = (q.get('state') or [L.kv_get('ytauth_channel', 'main')])[0]
    sec = json.loads((CFG / 'youtube_client_secret.json').read_text())['installed']
    body = urllib.parse.urlencode({'code': code, 'client_id': sec['client_id'], 'client_secret': sec['client_secret'],
                                   'redirect_uri': REDIRECT, 'grant_type': 'authorization_code'}).encode()
    with urllib.request.urlopen(urllib.request.Request(sec['token_uri'], data=body), timeout=20) as r:
        d = json.loads(r.read())
    if 'refresh_token' not in d:
        raise RuntimeError('no refresh_token (ลองใหม่ด้วยลิงก์ใหม่)')
    f = CFG / comments_token(channel)
    f.write_text(json.dumps({'token': d['access_token'], 'refresh_token': d['refresh_token'],
                             'token_uri': sec['token_uri'], 'client_id': sec['client_id'],
                             'client_secret': sec['client_secret'], 'scopes': SCOPES}))
    f.chmod(0o600)
    me = yt(f.name, 'channels', {'part': 'snippet', 'mine': 'true'})['items'][0]['snippet']['title']
    return f'{channel} → {me}'


def draft(channel: str, video_title: str, comment: str) -> str:
    prompt = (f'คุณคือ{VOICE[channel]}\nคลิป: "{video_title}"\nคอมเมนต์: "{comment}"\n'
              'เขียนคำตอบภาษาเดียวกับคอมเมนต์ ห้ามใส่ลิงก์ ห้ามสัญญาสิ่งที่ทำไม่ได้ '
              'ถ้าคอมเมนต์เป็นสแปม/หยาบ/ด่า ตอบคำว่า SKIP เท่านั้น. ตอบเฉพาะข้อความคำตอบ')
    return L.gemini_text(prompt).strip().strip('"')


def scan(notify: bool = True, per_channel: int = 30) -> int:
    tg = L.Telegram() if notify else None
    n = 0
    for ch in CHANNELS:
        fname = read_token(ch)
        if not fname:
            L.log(ch, 'no comments token yet — run: yt_comments.py auth', ch)
            continue
        try:
            me = yt(fname, 'channels', {'part': 'id', 'mine': 'true'})['items'][0]['id']
            res = yt(fname, 'commentThreads', {'part': 'snippet', 'allThreadsRelatedToChannelId': me,
                                               'maxResults': per_channel, 'order': 'time', 'textFormat': 'plainText'})
        except urllib.error.HTTPError as e:
            L.log(ch, 'comment fetch failed', e.code, e.read()[:200])
            continue
        vids = {}
        with L.life_db() as c:
            seen = {r['id'] for r in c.execute("SELECT id FROM pending WHERE kind='ytc'")}
        for th in res.get('items', []):
            top = th['snippet']['topLevelComment']
            cid = top['id']
            sn = top['snippet']
            if f'ytc:{cid}' in seen or th['snippet'].get('totalReplyCount', 0) > 0 \
                    or sn.get('authorChannelId', {}).get('value') == me:
                continue
            vid = sn.get('videoId') or th['snippet'].get('videoId')
            if vid and vid not in vids:
                try:
                    vids[vid] = yt(fname, 'videos', {'part': 'snippet', 'id': vid})['items'][0]['snippet']['title']
                except Exception:
                    vids[vid] = ''
            text = sn.get('textDisplay', '')
            reply = draft(ch, vids.get(vid, ''), text)
            status = 'skip' if reply.upper().startswith('SKIP') else 'open'
            payload = {'channel': ch, 'comment_id': cid, 'video_id': vid, 'video_title': vids.get(vid, ''),
                       'author': sn.get('authorDisplayName'), 'text': text, 'draft': reply}
            with L.life_db() as c:
                c.execute('INSERT OR IGNORE INTO pending(id,kind,payload,status,created_at) VALUES(?,?,?,?,?)',
                          (f'ytc:{cid}', 'ytc', json.dumps(payload, ensure_ascii=False), status, int(time.time())))
            if status == 'open':
                n += 1
                if tg:
                    tg.send(f"💬 <b>{L.esc(payload['author'])}</b> · {L.esc(ch)} · <i>{L.esc(payload['video_title'][:60])}</i>\n"
                            f"«{L.esc(text[:500])}»\n\n✍️ ร่างตอบ:\n{L.esc(reply)}",
                            buttons=[[('✅ ส่ง', f'ytok:{cid}'), ('🗑️ ข้าม', f'ytno:{cid}')]])
    return n


def post(cid: str) -> str:
    with L.life_db() as c:
        r = c.execute("SELECT payload, status FROM pending WHERE id=?", (f'ytc:{cid}',)).fetchone()
    if not r:
        return 'ไม่เจอคอมเมนต์นี้ในคิว'
    p = json.loads(r['payload'])
    link = f"https://www.youtube.com/watch?v={p['video_id']}&lc={cid}"
    fname = comments_token(p['channel'])
    if (CFG / fname).exists():
        try:
            yt(fname, 'comments', {'part': 'snippet'}, {'snippet': {'parentId': cid, 'textOriginal': p['draft']}})
            with L.life_db() as c:
                c.execute("UPDATE pending SET status='posted' WHERE id=?", (f'ytc:{cid}',))
            return f'✅ ตอบแล้ว: {L.esc(p["draft"][:80])}'
        except urllib.error.HTTPError as e:
            L.log('reply failed', e.code)
    with L.life_db() as c:
        c.execute("UPDATE pending SET status='copied' WHERE id=?", (f'ytc:{cid}',))
    return (f'📋 token ยังไม่มีสิทธิ์ตอบ (ต้องอนุญาต youtube.force-ssl) — ก๊อปข้อความนี้ไปวาง:\n'
            f'<code>{L.esc(p["draft"])}</code>\n<a href="{link}">เปิดคอมเมนต์</a>')


def dismiss(cid: str):
    with L.life_db() as c:
        c.execute("UPDATE pending SET status='dismissed' WHERE id=?", (f'ytc:{cid}',))


def main() -> int:
    ap = argparse.ArgumentParser()
    sub = ap.add_subparsers(dest='cmd', required=True)
    s = sub.add_parser('scan')
    s.add_argument('--notify', action='store_true')
    p = sub.add_parser('post')
    p.add_argument('cid')
    au = sub.add_parser('auth')
    au.add_argument('channel', choices=list(CHANNELS))
    fi = sub.add_parser('auth-finish')
    fi.add_argument('url')
    a = ap.parse_args()
    if a.cmd == 'auth':
        print(auth_url(a.channel))
    elif a.cmd == 'auth-finish':
        print(auth_finish(a.url))
    elif a.cmd == 'scan':
        print(f'{scan(a.notify)} new comment drafts')
    else:
        print(post(a.cid))
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
