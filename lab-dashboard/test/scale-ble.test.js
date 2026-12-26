'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wahid-scale-ble-test-'));
process.env.PERSONAL_DB_PATH = path.join(tmpDir, 'personal-vault.db');
process.env.HOMELAB_DATA_DIR = tmpDir;

const SCALE_MAC = 'E8:4A:54:48:4D:FD';
const TEST_KEY_HEX = '00112233445566778899aabbccddeeff';
const EMPTY_HEARTBEAT_HEX = '1059d53b08fd4d48544ae8';

// Build a synthetic encrypted MiBeacon v5 S400 packet (object 0x6E16)
function buildS400Packet({ counter = 206, kg = 103.3, hr = 0, impedance = 364, profileId = 0 } = {}) {
    const mass = kg ? Math.round(kg * 10) : 0;
    const hrBits = hr > 50 ? hr - 50 : 0;
    const impBits = impedance ? Math.round(impedance * 10) : 0;
    const v = ((mass & 0x7ff) | ((hrBits & 0x7f) << 11) | (impBits << 18)) >>> 0;
    const objData = Buffer.alloc(9);
    objData[0] = profileId;
    objData.writeUInt32LE(v, 1);
    const plain = Buffer.concat([Buffer.from([0x16, 0x6e, 0x09]), objData]);

    const header = Buffer.from([0x48, 0x59, 0xd5, 0x3b, counter & 0xff]);
    const extCnt = Buffer.from([0x00, 0x00, 0x00]);
    const macRev = Buffer.from(SCALE_MAC.split(':').reverse().join(''), 'hex');
    const nonce = Buffer.concat([macRev, header.subarray(2, 5), extCnt]);

    const cipher = crypto.createCipheriv('aes-128-ccm', Buffer.from(TEST_KEY_HEX, 'hex'), nonce, { authTagLength: 4 });
    cipher.setAAD(Buffer.from([0x11]), { plaintextLength: plain.length });
    const enc = Buffer.concat([cipher.update(plain), cipher.final()]);
    const mic = cipher.getAuthTag();
    return Buffer.concat([header, enc, extCnt, mic]).toString('hex');
}

fs.mkdirSync(path.join(tmpDir, 'secrets'), { recursive: true });
fs.writeFileSync(path.join(tmpDir, 'secrets', 's400_bindkey.txt'), TEST_KEY_HEX);

const personalDb = require('../personal-db-manager');
const weightCoach = require('../weight-coach-manager');

function getScaleStatusRaw() {
    const db = personalDb.ensureDb();
    const row = db.prepare("SELECT value FROM wl_kv WHERE key = 'scale_ble_status'").get();
    return row ? JSON.parse(row.value) : null;
}

test.before(() => {
    personalDb.ensureDb();
    weightCoach.getSettings(); // initializes wl_* tables
});

test.after(() => {
    try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch (_) {}
});

test('empty MiBeacon heartbeat never returns stale lastLiveKg as weight', () => {
    const db = personalDb.ensureDb();
    db.prepare("INSERT OR REPLACE INTO wl_kv (key, value, updated_at) VALUES ('scale_ble_status', ?, ?)")
        .run(JSON.stringify({
            bridgeSeenTs: Date.now() - 1000,
            bridgeHost: 'android',
            scaleSeenTs: Date.now() - 2000,
            rssi: -80,
            packets: 1,
            lastPacketTs: Date.now() - 2 * 86400000,
            lastLiveKg: 103.2,
        }), Date.now());

    const out = weightCoach.ingestScaleBlePayload({
        mac: SCALE_MAC,
        serviceData: { fe95: EMPTY_HEARTBEAT_HEX },
        rssi: -80,
        ts: Date.now(),
        source: 'android',
    });

    assert.equal(out.ok, true);
    assert.equal(out.saved, 0);
    assert.equal(out.weight, null, 'must never echo stale lastLiveKg as weight');
    assert.equal(out.liveWeight, null, 'empty heartbeat must not report liveWeight');
    assert.equal(getScaleStatusRaw().lastLiveKg, undefined, 'stale lastLiveKg should be cleared when no pending session');
});

test('ignores Windows Bleak synthetic rssi=-127 disappearance events', () => {
    const now = Date.now();
    const before = getScaleStatusRaw();
    const saved = weightCoach.ingestScaleAdverts({
        host: 'AsriDayTrade',
        version: '1.1',
        adverts: [{
            addr: SCALE_MAC,
            rssi: -127,
            t: now / 1000,
            service_data: { fe95: EMPTY_HEARTBEAT_HEX },
        }],
    });
    assert.equal(saved.length, 0);
    const after = getScaleStatusRaw();
    assert.equal(after.rssi, before.rssi, 'rssi=-127 must not overwrite real rssi');
    assert.equal(after.scaleSeenTs, before.scaleSeenTs, 'rssi=-127 must not refresh scaleSeenTs');
});

test('real S400 packet reports liveWeight only (not weight) until committed, then clears state', () => {
    const ts = Date.now();
    const liveHex = buildS400Packet({ counter: 206, kg: 103.3, impedance: 364 });
    const out = weightCoach.ingestScaleBlePayload({
        mac: SCALE_MAC,
        serviceData: { fe95: liveHex },
        rssi: -72,
        ts,
        source: 'android',
    });
    assert.equal(out.ok, true);
    assert.equal(out.saved, 0);
    assert.equal(out.weight, null, 'weight stays null until committed so phone does not repeat mid-weigh');
    assert.equal(out.liveWeight, 103.3);
    assert.equal(getScaleStatusRaw().lastLiveKg, 103.3);

    // Repeating same packet counter within 10 minutes is skipped
    const dupOut = weightCoach.ingestScaleBlePayload({
        mac: SCALE_MAC,
        serviceData: { fe95: liveHex },
        rssi: -72,
        ts: ts + 30000,
        source: 'android',
    });
    assert.equal(dupOut.saved, 0);
    assert.equal(dupOut.weight, null);
    assert.equal(dupOut.liveWeight, null);

    // Stabilized packet commits once, returns weight=103.3, and clears lastLiveKg
    const stableHex = buildS400Packet({ counter: 207, kg: 0, hr: 0, impedance: 412 });
    const stableOut = weightCoach.ingestScaleBlePayload({
        mac: SCALE_MAC,
        serviceData: { fe95: stableHex },
        rssi: -72,
        ts: ts + 5000,
        source: 'android',
    });
    assert.equal(stableOut.saved, 1);
    assert.equal(stableOut.weight, 103.3);
    assert.equal(getScaleStatusRaw().lastLiveKg, undefined, 'commit must clear lastLiveKg');

    // Empty heartbeat after commit stays completely silent
    const postOut = weightCoach.ingestScaleBlePayload({
        mac: SCALE_MAC,
        serviceData: { fe95: EMPTY_HEARTBEAT_HEX },
        rssi: -75,
        ts: ts + 120000,
        source: 'android',
    });
    assert.equal(postOut.saved, 0);
    assert.equal(postOut.weight, null);
});
