"""Xiaomi S400 scale → Homelab /weight bridge (runs on a Bluetooth-equipped worker).

Listens for the scale's MiBeacon adverts and forwards the raw service data to
homelab, which holds the bindkey and decodes/records the weight. No secrets
other than the bridge token live on this machine.

Files next to this script:
  bridge-token.txt   token matching ~/.gemini/secrets/s400_bridge_token.txt on homelab
  bridge.log         rotating log (1 MB x 3)
"""
import asyncio
import json
import logging
import logging.handlers
import os
import socket
import sys
import time
import urllib.request

from bleak import BleakScanner

VERSION = "1.1"
HERE = os.path.dirname(os.path.abspath(__file__))
SCALE_MAC = os.environ.get("SCALE_MAC", "E8:4A:54:48:4D:FD").upper()
ENDPOINTS = [u for u in os.environ.get("SCALE_ENDPOINTS", "").split(",") if u] or [
    "https://homelab.tail285279.ts.net/api/weight/scale-ble",
    "http://100.93.214.79:8090/api/weight/scale-ble",
]
HEARTBEAT_SEC = 60

log = logging.getLogger("s400")
log.setLevel(logging.INFO)
_h = logging.handlers.RotatingFileHandler(os.path.join(HERE, "bridge.log"), maxBytes=1_000_000, backupCount=3, encoding="utf-8")
_h.setFormatter(logging.Formatter("%(asctime)s %(levelname)s %(message)s"))
log.addHandler(_h)
if sys.stdout and sys.stdout.isatty():
    log.addHandler(logging.StreamHandler(sys.stdout))

TOKEN = open(os.path.join(HERE, "bridge-token.txt"), encoding="utf-8").read().strip()
queue = []
last_payload = {}


def on_advert(dev, adv):
    if dev.address.upper() != SCALE_MAC:
        return
    # Skip Windows Bleak synthetic out-of-range disappearance events (rssi=-127)
    if adv.rssi is not None and adv.rssi <= -120:
        return
    sd = {str(k): v.hex() for k, v in (adv.service_data or {}).items()}
    if not sd:
        return
    key = json.dumps(sd, sort_keys=True)
    # Windows reports the same advert many times; forward each payload once per 30 s
    now = time.time()
    if last_payload.get(key, 0) > now - 30:
        return
    last_payload[key] = now
    queue.append({"t": round(now, 3), "addr": SCALE_MAC, "rssi": adv.rssi, "service_data": sd})
    log.info("advert rssi=%s %s", adv.rssi, list(sd.values())[0])


def post(body):
    data = json.dumps(body).encode()
    for url in ENDPOINTS:
        try:
            req = urllib.request.Request(url, data=data, method="POST", headers={
                "Content-Type": "application/json", "X-Scale-Token": TOKEN})
            with urllib.request.urlopen(req, timeout=15) as r:
                return json.loads(r.read() or b"{}")
        except Exception as e:  # try next endpoint
            log.warning("post %s failed: %s", url, e)
    return None


async def sender():
    last_beat = 0.0
    retry_at, backoff = 0.0, 5
    while True:
        await asyncio.sleep(1)
        now = time.time()
        if now < retry_at or (not queue and now - last_beat < HEARTBEAT_SEC):
            continue
        batch = queue[:100]
        res = await asyncio.to_thread(post, {"host": socket.gethostname(), "version": VERSION, "adverts": batch})
        if res is not None:
            del queue[:len(batch)]
            last_beat, backoff = now, 5
            if res.get("saved"):
                log.info("homelab saved %s weight(s)", res["saved"])
        else:
            retry_at, backoff = now + backoff, min(backoff * 2, 60)
            if len(queue) > 1000:
                del queue[:-500]
        for k in [k for k, t in last_payload.items() if t < now - 120]:
            last_payload.pop(k, None)


async def main():
    log.info("bridge %s start, watching %s", VERSION, SCALE_MAC)
    send_task = asyncio.create_task(sender())
    while True:
        try:
            async with BleakScanner(on_advert, scanning_mode="active"):
                while not send_task.done():
                    await asyncio.sleep(5)
            if send_task.done():
                send_task.result()
        except Exception as e:
            log.error("scanner error: %s — restarting in 10 s", e)
            await asyncio.sleep(10)


if __name__ == "__main__":
    asyncio.run(main())
