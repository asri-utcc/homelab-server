"""Xiaomi S400 scale -> Homelab /weight bridge (runs on a Bluetooth-equipped worker).

Listens passively for the scale's MiBeacon adverts (0xFE95) and forwards the raw
service data to homelab, which holds the bindkey and decodes/records the weight.
No secrets other than the bridge token live on this machine.

v1.2 improvements:
  - Default to passive BLE scanning (MiBeacon 0xFE95 lives in primary ADV packets,
    never needs SCAN_REQ). Prevents CSR8510 (VID_0A12) HCI buffer lockups / BTHUSB
    Event ID 3 timeouts while Classic BT devices are connected.
  - Periodic scanner recycle (every 10 min) + silence watchdog (restarts scanner
    if zero BLE adverts of any kind arrive for 120 s) so Windows Bleak never stays
    stuck in a zombie state.
  - Immediate forwarding for encrypted weight/impedance packets (frctrl bit 0x40),
    30 s dedupe only for empty idle beacons; skips synthetic Windows rssi=-127.
  - Sends live radio health stats in heartbeats so /weight & /health detect a
    wedged Bluetooth dongle instead of falsely showing healthy.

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

VERSION = "1.2"
HERE = os.path.dirname(os.path.abspath(__file__))
SCALE_MAC = os.environ.get("SCALE_MAC", "E8:4A:54:48:4D:FD").upper()
SCAN_MODE = os.environ.get("SCALE_SCAN_MODE", "passive").strip().lower()
if SCAN_MODE not in ("passive", "active"):
    SCAN_MODE = "passive"
ENDPOINTS = [u for u in os.environ.get("SCALE_ENDPOINTS", "").split(",") if u] or [
    "https://homelab.tail285279.ts.net/api/weight/scale-ble",
    "http://100.93.214.79:8090/api/weight/scale-ble",
]
HEARTBEAT_SEC = 60
SCAN_CYCLE_SEC = 600       # recycle BleakScanner every 10 min to prevent Windows watcher stall
SILENCE_RESTART_SEC = 120  # restart scanner early if zero BLE adverts of ANY device arrive for 2 min

log = logging.getLogger("s400")
log.setLevel(logging.INFO)
_h = logging.handlers.RotatingFileHandler(
    os.path.join(HERE, "bridge.log"), maxBytes=1_000_000, backupCount=3, encoding="utf-8"
)
_h.setFormatter(logging.Formatter("%(asctime)s %(levelname)s %(message)s"))
log.addHandler(_h)
if sys.stdout and sys.stdout.isatty():
    log.addHandler(logging.StreamHandler(sys.stdout))

TOKEN = open(os.path.join(HERE, "bridge-token.txt"), encoding="utf-8").read().strip()
queue = []
last_payload = {}
flush_event = None
stats = {
    "mode": SCAN_MODE,
    "startedAt": int(time.time() * 1000),
    "totalBleSeen": 0,
    "scaleIdleSeen": 0,
    "scaleDataSeen": 0,
    "scannerRestarts": 0,
    "lastAnyBleTs": 0,
    "silentCycles": 0,
    "degraded": False,
}


def _extract_fe95_hex(sd: dict) -> str:
    for k, v in sd.items():
        if "fe95" in str(k).lower():
            return v
    return ""


def _has_mibeacon_objects(fe95_hex: str) -> bool:
    if len(fe95_hex) < 2:
        return False
    try:
        return (int(fe95_hex[:2], 16) & 0x40) != 0
    except ValueError:
        return False


def on_advert(dev, adv):
    now = time.time()
    # Skip Windows Bleak synthetic out-of-range disappearance events (rssi=-127)
    if adv.rssi is not None and adv.rssi <= -120:
        return
    stats["totalBleSeen"] += 1
    stats["lastAnyBleTs"] = int(now * 1000)
    if stats["silentCycles"] or stats["degraded"]:
        stats["silentCycles"] = 0
        stats["degraded"] = False

    if dev.address.upper() != SCALE_MAC:
        return
    sd = {str(k): v.hex() for k, v in (adv.service_data or {}).items()}
    fe95 = _extract_fe95_hex(sd)
    if not fe95:
        return

    has_obj = _has_mibeacon_objects(fe95)
    key = json.dumps(sd, sort_keys=True)
    # Encrypted weight/impedance packets (bit 0x40): forward immediately (3 s dedupe);
    # empty idle beacons: forward once per 30 s (or immediately when counter changes).
    dedupe_sec = 3 if has_obj else 30
    if last_payload.get(key, 0) > now - dedupe_sec:
        return
    last_payload[key] = now
    queue.append({"t": round(now, 3), "addr": SCALE_MAC, "rssi": adv.rssi, "service_data": sd})
    if has_obj:
        stats["scaleDataSeen"] += 1
        log.info("DATA advert rssi=%s %s", adv.rssi, fe95)
    else:
        stats["scaleIdleSeen"] += 1
        log.info("advert rssi=%s %s", adv.rssi, fe95)
    if flush_event is not None:
        flush_event.set()


def post(body):
    data = json.dumps(body).encode()
    for url in ENDPOINTS:
        try:
            req = urllib.request.Request(
                url,
                data=data,
                method="POST",
                headers={"Content-Type": "application/json", "X-Scale-Token": TOKEN},
            )
            with urllib.request.urlopen(req, timeout=15) as r:
                return json.loads(r.read() or b"{}")
        except Exception as e:  # try next endpoint
            log.warning("post %s failed: %s", url, e)
    return None


async def sender():
    last_beat = 0.0
    retry_at, backoff = 0.0, 5
    while True:
        try:
            await asyncio.wait_for(flush_event.wait(), timeout=1.0)
            flush_event.clear()
        except asyncio.TimeoutError:
            pass
        now = time.time()
        if now < retry_at or (not queue and now - last_beat < HEARTBEAT_SEC):
            continue
        batch = queue[:100]
        payload = {
            "host": socket.gethostname(),
            "version": VERSION,
            "adverts": batch,
            "stats": dict(stats),
        }
        res = await asyncio.to_thread(post, payload)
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
    global flush_event
    flush_event = asyncio.Event()
    log.info("bridge %s start (mode=%s), watching %s", VERSION, SCAN_MODE, SCALE_MAC)
    send_task = asyncio.create_task(sender())
    while True:
        cycle_start = time.time()
        ble_at_start = stats["totalBleSeen"]
        try:
            async with BleakScanner(on_advert, scanning_mode=SCAN_MODE):
                while not send_task.done():
                    await asyncio.sleep(5)
                    now = time.time()
                    age = now - cycle_start
                    last_any = (stats["lastAnyBleTs"] / 1000.0) if stats["lastAnyBleTs"] else cycle_start
                    if age >= SCAN_CYCLE_SEC:
                        log.info("routine scanner recycle after %ds (totalBle=%d)", int(age), stats["totalBleSeen"])
                        break
                    if age >= SILENCE_RESTART_SEC and (now - last_any) >= SILENCE_RESTART_SEC:
                        stats["silentCycles"] += 1
                        if stats["silentCycles"] >= 3:
                            stats["degraded"] = True
                        log.warning(
                            "no BLE adverts for %ds (silentCycles=%d) — recycling scanner",
                            int(now - last_any),
                            stats["silentCycles"],
                        )
                        break
            if send_task.done():
                send_task.result()
            if stats["totalBleSeen"] > ble_at_start:
                stats["silentCycles"] = 0
                stats["degraded"] = False
            stats["scannerRestarts"] += 1
            await asyncio.sleep(2)
        except Exception as e:
            stats["scannerRestarts"] += 1
            stats["degraded"] = True
            log.error("scanner error: %s — restarting in 10 s", e)
            await asyncio.sleep(10)


if __name__ == "__main__":
    asyncio.run(main())
