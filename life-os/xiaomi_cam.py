#!/usr/bin/env python3
"""Xiaomi camera cloud client for Life OS — reuses the Mi Home login that HA xiaomi_miot
already stored (read-only), so no extra credentials live here.

Why: HA's camera entities only expose the *latest motion clip* as a m3u8 (H265 by default).
For isa.camera.500dh (dual lens) that clip request fails ("视频文件被删除") and for
chuangmi.camera.ipc019 the entity is unavailable, so camera_proxy returns 500. Event thumbnails
don't help either: these cameras use Free Home Surveillance (imgStoreId FREE_HOME_SUR_DEFAULT_STORE_ID
→ "storageId invalidate"); `thumb` only works for cloud-stored CAMERA_IMG_* events.
What works: miss_url() gets one-shot P2P keys (/v2/device/miss_get_vendor) and go2rtc pulls live
frames over the LAN — see camera_watch.snap_cam.

  xiaomi_cam.py events <did> [--hours 2]      list recent motion events
  xiaomi_cam.py thumb  <did> [--out f.jpg]    save newest event thumbnail
"""
from __future__ import annotations

import argparse
import base64
import hashlib
import json
import random
import sys
import time
import urllib.parse
from datetime import datetime
from pathlib import Path

import requests

AUTH_GLOB = '/home/dev/projects/lab-stack/homeassistant/config/.storage/xiaomi_miot/auth-*-sg.json'
UA = ('Android-7.1.1-1.0.0-ONEPLUS A3010-136-AAAAAAAAAAAAAAAA APP/xiaomi.smarthome APPV/62830')


DEVICES_GLOB = 'devices-*-sg.json'


def device_ip(did: str) -> str:
    """Camera LAN IP from the Mi Home device list HA caches (follows DHCP changes)."""
    for f in sorted(Path(AUTH_GLOB).parent.glob(DEVICES_GLOB)):
        d = json.loads(f.read_text()).get('data')
        devs = d.get('devices') if isinstance(d, dict) else d
        for x in devs or []:
            if str(x.get('did')) == str(did) and x.get('localip'):
                return x['localip']
    raise RuntimeError(f'no LAN IP for did {did}')


class RC4:
    def __init__(self, key: bytes):
        s = list(range(256))
        j = 0
        for i in range(256):
            j = (j + s[i] + key[i % len(key)]) & 255
            s[i], s[j] = s[j], s[i]
        self.s, self.i, self.j = s, 0, 0
        self.crypt(bytes(1024))

    def crypt(self, data: bytes) -> bytes:
        s, i, j, out = self.s, self.i, self.j, bytearray()
        for b in data:
            i = (i + 1) & 255
            j = (j + s[i]) & 255
            s[i], s[j] = s[j], s[i]
            out.append(b ^ s[(s[i] + s[j]) & 255])
        self.i, self.j = i, j
        return bytes(out)


def _nonce() -> str:
    b = random.getrandbits(64).to_bytes(8, 'big')
    m = int(time.time() * 1000) // 60000
    return base64.b64encode(b + m.to_bytes((m.bit_length() + 7) // 8, 'big')).decode()


def _signed_nonce(ssecurity: str, nonce: str) -> str:
    return base64.b64encode(hashlib.sha256(base64.b64decode(ssecurity) + base64.b64decode(nonce)).digest()).decode()


def _sha1_sign(method: str, url: str, params: dict, signed: str) -> str:
    path = urllib.parse.urlparse(url).path
    if path[:5] == '/app/':
        path = path[4:]
    arr = [method.upper(), path] + [f'{k}={v}' for k, v in params.items()] + [signed]
    return base64.b64encode(hashlib.sha1('&'.join(arr).encode()).digest()).decode()


class MiCam:
    def __init__(self):
        files = sorted(Path(AUTH_GLOB).parent.glob(Path(AUTH_GLOB).name))
        if not files:
            raise RuntimeError('xiaomi_miot auth file not found')
        a = json.loads(files[0].read_text())['data']
        self.user_id, self.token, self.ssecurity = a['user_id'], a['service_token'], a['ssecurity']
        self.region = a.get('server_country', 'sg').lower()
        self.s = requests.Session()
        self.s.headers.update({'User-Agent': UA, 'X-XIAOMI-PROTOCAL-FLAG-CLI': 'PROTOCAL-HTTP2'})
        self.s.cookies.update({'userId': str(self.user_id), 'serviceToken': self.token,
                               'yetAnotherServiceToken': self.token, 'locale': 'en_US',
                               'timezone': 'GMT+07:00', 'channel': 'MI_APP_STORE'})

    def api(self, host: str, path: str) -> str:
        return f'https://{self.region}.{host}/{path.lstrip("/")}' if self.region != 'cn' else f'https://{host}/{path}'

    def _rc4_params(self, method: str, url: str, data: dict) -> tuple[dict, str]:
        nonce = _nonce()
        signed = _signed_nonce(self.ssecurity, nonce)
        params = {'data': json.dumps(data, separators=(',', ':'))}
        params['rc4_hash__'] = _sha1_sign(method, url, params, signed)
        params = {k: base64.b64encode(RC4(base64.b64decode(signed)).crypt(v.encode())).decode() for k, v in params.items()}
        params.update({'signature': _sha1_sign(method, url, params, signed), 'ssecurity': self.ssecurity, '_nonce': nonce})
        return params, signed

    def get(self, host: str, path: str, data: dict, timeout: int = 20) -> dict:
        url = self.api(host, path)
        params, signed = self._rc4_params('GET', url, data)
        r = self.s.get(url, params=params, timeout=timeout,
                       headers={'MIOT-ENCRYPT-ALGORITHM': 'ENCRYPT-RC4', 'Accept-Encoding': 'identity'})
        txt = r.text
        try:
            return json.loads(RC4(base64.b64decode(signed)).crypt(base64.b64decode(txt)))
        except Exception:
            try:
                return json.loads(txt)
            except Exception:
                return {'code': r.status_code, 'raw': txt[:300]}

    def signed_url(self, host: str, path: str, data: dict) -> str:
        url = self.api(host, path)
        params, _ = self._rc4_params('GET', url, data)
        params['yetAnotherServiceToken'] = self.token
        return f'{url}?{urllib.parse.urlencode(params)}'

    def app_post(self, path: str, data: dict | str, timeout: int = 20):
        """Mi Home app API (https://<region>.api.io.mi.com/app<path>) — same RC4 scheme go2rtc uses."""
        url = f'https://{self.region}.api.io.mi.com/app{path}' if self.region != 'cn' else f'https://api.io.mi.com/app{path}'
        nonce = _nonce()
        signed = _signed_nonce(self.ssecurity, nonce)
        form = {'data': data if isinstance(data, str) else json.dumps(data, separators=(',', ':'))}
        form['rc4_hash__'] = _sha1_sign('POST', path, form, signed)
        form = {k: base64.b64encode(RC4(base64.b64decode(signed)).crypt(v.encode())).decode() for k, v in form.items()}
        form['signature'] = _sha1_sign('POST', path, form, signed)
        form['_nonce'] = nonce
        r = self.s.post(url, data=form, timeout=timeout, headers={'Content-Type': 'application/x-www-form-urlencoded',
                                                                       'MIOT-ENCRYPT-ALGORITHM': 'ENCRYPT-RC4'})
        r.raise_for_status()
        res = json.loads(RC4(base64.b64decode(signed)).crypt(base64.b64decode(r.text)))
        if res.get('code'):
            raise RuntimeError(f'xiaomi {path}: {res.get("message")}')
        return res.get('result')

    def miss_url(self, did: str, model: str, ip: str, channel: int | None = None, subtype: str = 'hd') -> str:
        """Pre-resolved go2rtc `xiaomi://<ip>?...` URL (no user part → go2rtc skips its own cloud login).
        Keys are one-shot: fetch a fresh URL for every new connection."""
        from cryptography.hazmat.primitives.asymmetric.x25519 import X25519PrivateKey
        priv = X25519PrivateKey.generate()
        pub = priv.public_key().public_bytes_raw()
        v = self.app_post('/v2/device/miss_get_vendor',
                          f'{{"app_pubkey":"{pub.hex()}","did":"{did}","support_vendors":"TUTK_CS2_MTP"}}')
        vendor = (v.get('vendor') or {})
        vid = vendor.get('vendor')
        q = {'did': did, 'model': model, 'client_public': pub.hex(), 'client_private': priv.private_bytes_raw().hex(),
             'device_public': v['public_key'], 'sign': v['sign'],
             'vendor': {1: 'tutk', 3: 'agora', 4: 'cs2', 6: 'mtp'}.get(vid, str(vid)), 'subtype': subtype}
        if vid == 1:
            q['uid'] = (vendor.get('vendor_params') or {}).get('p2p_id', '')
        if channel:
            q['channel'] = str(channel)
        return f'xiaomi://{ip}?{urllib.parse.urlencode(q)}'

    def events(self, did: str, model: str, hours: float = 2, limit: int = 20) -> list[dict]:
        now = int(time.time() * 1000)
        rdt = self.get('business.smartcamera.api.io.mi.com', 'common/app/get/eventlist', {
            'did': str(did), 'model': model, 'doorBell': False, 'eventType': 'Default', 'needMerge': True,
            'sortType': 'DESC', 'region': self.region.upper(), 'language': 'en_US',
            'beginTime': now - int(hours * 3600_000), 'endTime': now + 999, 'limit': limit})
        return (rdt.get('data') or {}).get('thirdPartPlayUnits') or []

    def thumbnail(self, did: str, ev: dict) -> bytes | None:
        """Download + decrypt an event thumbnail (AES-128-CBC, key = ssecurity, iv = random segmentIv)."""
        from cryptography.hazmat.primitives.ciphers import Cipher, algorithms, modes
        iv = random.randbytes(16)
        url = self.signed_url('processor.smartcamera.api.io.mi.com', 'miot/camera/app/v1/img', {
            'did': str(did), 'fileId': ev['fileId'], 'stoId': ev['imgStoreId'],
            'segmentIv': base64.b64encode(iv).decode()})
        r = self.s.get(url, timeout=20)
        if r.status_code != 200 or not r.content:
            return None
        body = r.content
        if body[:3] == b'\xff\xd8\xff':
            return body
        dec = Cipher(algorithms.AES(base64.b64decode(self.ssecurity)), modes.CBC(iv)).decryptor()
        out = dec.update(body) + dec.finalize()
        out = out[:-out[-1]] if 0 < out[-1] <= 16 else out
        return out if out[:3] == b'\xff\xd8\xff' else None


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('cmd', choices=['events', 'thumb'])
    ap.add_argument('did')
    ap.add_argument('--model', default='isa.camera.500dh')
    ap.add_argument('--hours', type=float, default=2)
    ap.add_argument('--out', default='/tmp/xiaomi_thumb.jpg')
    a = ap.parse_args()
    c = MiCam()
    evs = c.events(a.did, a.model, a.hours)
    if a.cmd == 'events':
        for e in evs:
            print(datetime.fromtimestamp(e['createTime'] / 1000), e.get('eventType'), e.get('fileId'),
                  'img' if e.get('imgStoreId') else '-', {k: v for k, v in e.items() if k not in ('fileId', 'imgStoreId', 'createTime')})
        print(len(evs), 'events')
        return
    if not evs:
        sys.exit('no events')
    img = c.thumbnail(a.did, evs[0])
    if not img:
        sys.exit('thumbnail failed')
    Path(a.out).write_bytes(img)
    print(a.out, len(img), datetime.fromtimestamp(evs[0]['createTime'] / 1000))


if __name__ == '__main__':
    main()
