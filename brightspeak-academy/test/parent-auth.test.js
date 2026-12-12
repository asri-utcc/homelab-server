'use strict';
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');

const dbMod = require('../lib/db');
const { createServer } = require('../server');
const homelabSso = require('../lib/homelab-sso');
const webauthnMod = require('../lib/webauthn');

// Minimal CBOR encoder for generating real WebAuthn test attestation objects
function cborUint(major, n) {
  const m = major << 5;
  if (n < 24) return Buffer.from([m | n]);
  if (n < 256) return Buffer.from([m | 24, n]);
  const b = Buffer.alloc(3);
  b[0] = m | 25;
  b.writeUInt16BE(n, 1);
  return b;
}
function cborInt(n) {
  return n >= 0 ? cborUint(0, n) : cborUint(1, -1 - n);
}
function cborBytes(buf) {
  return Buffer.concat([cborUint(2, buf.length), buf]);
}
function cborText(str) {
  const b = Buffer.from(str, 'utf8');
  return Buffer.concat([cborUint(3, b.length), b]);
}
function cborMap(entries) {
  const parts = [cborUint(5, entries.length)];
  for (const [k, v] of entries) parts.push(k, v);
  return Buffer.concat(parts);
}

function makeTestPasskeyPair(rpId, origin) {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const jwk = publicKey.export({ format: 'jwk' });
  const x = Buffer.from(jwk.x, 'base64url');
  const y = Buffer.from(jwk.y, 'base64url');
  const credentialIdBuf = crypto.randomBytes(32);
  const credentialId = credentialIdBuf.toString('base64url');

  const coseKeyBuf = cborMap([
    [cborInt(1), cborInt(2)],       // kty: EC2
    [cborInt(3), cborInt(-7)],      // alg: ES256
    [cborInt(-1), cborInt(1)],      // crv: P-256
    [cborInt(-2), cborBytes(x)],
    [cborInt(-3), cborBytes(y)]
  ]);

  const rpIdHash = crypto.createHash('sha256').update(rpId).digest();

  function buildRegistrationResponse(challenge) {
    const clientDataJSON = Buffer.from(JSON.stringify({
      type: 'webauthn.create',
      challenge,
      origin,
      crossOrigin: false
    }), 'utf8');
    const flags = Buffer.from([0x45]); // UP | UV | AT
    const signCount = Buffer.alloc(4);
    signCount.writeUInt32BE(1, 0);
    const aaguid = Buffer.alloc(16, 0);
    const credLen = Buffer.alloc(2);
    credLen.writeUInt16BE(credentialIdBuf.length, 0);
    const authData = Buffer.concat([rpIdHash, flags, signCount, aaguid, credLen, credentialIdBuf, coseKeyBuf]);
    const attObj = cborMap([
      [cborText('fmt'), cborText('none')],
      [cborText('attStmt'), cborMap([])],
      [cborText('authData'), cborBytes(authData)]
    ]);
    return {
      clientDataJSON: clientDataJSON.toString('base64url'),
      attestationObject: attObj.toString('base64url'),
      transports: ['internal']
    };
  }

  function buildAssertionResponse(challenge, counter = 2) {
    const clientDataJSON = Buffer.from(JSON.stringify({
      type: 'webauthn.get',
      challenge,
      origin,
      crossOrigin: false
    }), 'utf8');
    const flags = Buffer.from([0x05]); // UP | UV
    const signCount = Buffer.alloc(4);
    signCount.writeUInt32BE(counter, 0);
    const authData = Buffer.concat([rpIdHash, flags, signCount]);
    const clientHash = crypto.createHash('sha256').update(clientDataJSON).digest();
    const signed = Buffer.concat([authData, clientHash]);
    const signature = crypto.sign('sha256', signed, privateKey);
    return {
      credentialId,
      response: {
        clientDataJSON: clientDataJSON.toString('base64url'),
        authenticatorData: authData.toString('base64url'),
        signature: signature.toString('base64url')
      }
    };
  }

  return { credentialId, buildRegistrationResponse, buildAssertionResponse };
}

describe('BrightSpeak 3-Method Parent Auth, Admin Controls & Quick Child Preview', () => {
  let tmpDir;
  let conn;
  let server;
  let baseUrl;
  let mockSsoState = { available: false, reason: 'no_cookie' };

  async function req(method, urlPath, { body = null, cookie = '', headers = {} } = {}) {
    const res = await fetch(`${baseUrl}${urlPath}`, {
      method,
      headers: {
        ...(body ? { 'content-type': 'application/json' } : {}),
        ...(cookie ? { cookie } : {}),
        ...headers
      },
      body: body ? JSON.stringify(body) : undefined
    });
    const setCookie = res.headers.get('set-cookie') || '';
    const data = await res.json().catch(() => ({}));
    return { status: res.status, data, cookie: setCookie.split(';')[0] };
  }

  before(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bs-pauth-test-'));
    conn = dbMod.openDb(path.join(tmpDir, 'test.db'));
    server = createServer(conn, {
      verifyHomelabSso: async () => mockSsoState
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const addr = server.address();
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  after(async () => {
    await new Promise((resolve) => server.close(resolve));
    try { conn.close(); } catch (_) {}
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('Method 1: Parent 4-digit PIN login works with seeded PIN, custom PIN, and respects Admin toggle', async () => {
    const opt = await req('GET', '/api/auth/options?familyCode=VIP-HOME01');
    assert.equal(opt.status, 200);
    assert.equal(opt.data.defaultMethod, 'pin');
    assert.equal(opt.data.methods.pin.enabled, true);
    assert.equal(opt.data.methods.pin.hasFamily, true);

    // Wrong PIN fails
    const bad = await req('POST', '/api/auth/parent-pin', { body: { familyCode: 'VIP-HOME01', pin: '9999' } });
    assert.equal(bad.status, 401);

    // Default seeded PIN (2569) logs in immediately
    const ok = await req('POST', '/api/auth/parent-pin', { body: { familyCode: 'VIP-HOME01', pin: '2569' } });
    assert.equal(ok.status, 200);
    assert.equal(ok.data.role, 'superadmin');
    assert.equal(ok.data.method, 'pin');
    const adminCookie = ok.cookie;

    // Set custom 4-digit PIN (7788)
    const setPin = await req('POST', '/api/auth/parent-pin/set', { cookie: adminCookie, body: { pin: '7788' } });
    assert.equal(setPin.status, 200);
    assert.equal(setPin.data.hasCustomPin, true);

    // Old PIN no longer works, new PIN works
    const oldFail = await req('POST', '/api/auth/parent-pin', { body: { familyCode: 'VIP-HOME01', pin: '2569' } });
    assert.equal(oldFail.status, 401);
    const newOk = await req('POST', '/api/auth/parent-pin', { body: { familyCode: 'VIP-HOME01', pin: '7788' } });
    assert.equal(newOk.status, 200);

    // Admin disables PIN method -> 403
    await req('PATCH', '/api/admin/settings', { cookie: adminCookie, body: { parentAuthPinEnabled: false } });
    const blocked = await req('POST', '/api/auth/parent-pin', { body: { familyCode: 'VIP-HOME01', pin: '7788' } });
    assert.equal(blocked.status, 403);

    // Re-enable PIN & restore 2569
    await req('PATCH', '/api/admin/settings', { cookie: adminCookie, body: { parentAuthPinEnabled: true } });
    await req('POST', '/api/auth/parent-pin/set', { cookie: adminCookie, body: { pin: '' } });
  });

  it('Method 2: Homelab Dashboard Admin SSO logs in 1-tap, rejects non-admin, and respects Admin toggle', async () => {
    // No cookie -> 401
    mockSsoState = { available: false, reason: 'no_cookie' };
    const noAuth = await req('POST', '/api/auth/homelab-sso', { body: {} });
    assert.equal(noAuth.status, 401);

    // Family role -> 401
    mockSsoState = { available: false, reason: 'not_admin_role', role: 'family' };
    const famAuth = await req('POST', '/api/auth/homelab-sso', { body: {} });
    assert.equal(famAuth.status, 401);

    // Valid Homelab admin -> options reports ready + SSO logs in as superadmin
    mockSsoState = { available: true, user: 'bangyee', role: 'admin' };
    const opt = await req('GET', '/api/auth/options?familyCode=VIP-HOME01');
    assert.equal(opt.data.methods.sso.ready, true);
    assert.equal(opt.data.methods.sso.user, 'bangyee');

    const ssoOk = await req('POST', '/api/auth/homelab-sso', { body: {} });
    assert.equal(ssoOk.status, 200);
    assert.equal(ssoOk.data.role, 'superadmin');
    assert.equal(ssoOk.data.method, 'sso');
    const adminCookie = ssoOk.cookie;

    // Admin disables SSO -> 403 even when cookie valid
    await req('PATCH', '/api/admin/settings', { cookie: adminCookie, body: { parentAuthSsoEnabled: false } });
    const disabled = await req('POST', '/api/auth/homelab-sso', { body: {} });
    assert.equal(disabled.status, 403);

    // Re-enable SSO
    await req('PATCH', '/api/admin/settings', { cookie: adminCookie, body: { parentAuthSsoEnabled: true } });
  });

  it('Method 2 helper: homelab-sso.js verifies real loopback /auth endpoint strictly requiring X-Auth-Role=admin', async () => {
    let mockHeaderRole = 'admin';
    let mockStatus = 200;
    const mockDash = http.createServer((mReq, mRes) => {
      if (!String(mReq.headers.cookie || '').includes('lab_session=goodtok')) {
        mRes.writeHead(302, { Location: '/login' });
        return mRes.end();
      }
      mRes.writeHead(mockStatus, { 'X-Auth-User': 'admin', 'X-Auth-Role': mockHeaderRole });
      mRes.end('ok');
    });
    await new Promise((r) => mockDash.listen(0, '127.0.0.1', r));
    const dashUrl = `http://127.0.0.1:${mockDash.address().port}`;
    try {
      const ok = await homelabSso.verifyHomelabAdminSession({ headers: { cookie: 'lab_session=goodtok; foo=bar' } }, { dashboardUrl: dashUrl });
      assert.equal(ok.available, true);
      assert.equal(ok.role, 'admin');

      mockHeaderRole = 'family';
      const fam = await homelabSso.verifyHomelabAdminSession({ headers: { cookie: 'lab_session=goodtok' } }, { dashboardUrl: dashUrl });
      assert.equal(fam.available, false);
      assert.equal(fam.reason, 'not_admin_role');

      mockHeaderRole = 'admin';
      const badTok = await homelabSso.verifyHomelabAdminSession({ headers: { cookie: 'lab_session=wrong' } }, { dashboardUrl: dashUrl });
      assert.equal(badTok.available, false);
    } finally {
      await new Promise((r) => mockDash.close(r));
    }
  });

  it('Method 3: Passkey (WebAuthn ES256) registers, authenticates, blocks tampered sig & respects Admin toggle', async () => {
    const loginRes = await req('POST', '/api/auth/parent-pin', { body: { familyCode: 'VIP-HOME01', pin: '2569' } });
    const adminCookie = loginRes.cookie;
    const origin = baseUrl;
    const rpId = '127.0.0.1';
    const pair = makeTestPasskeyPair(rpId, origin);

    // 1. Register Passkey
    const regOpt = await req('POST', '/api/auth/passkey/register/options', {
      cookie: adminCookie,
      headers: { origin },
      body: {}
    });
    assert.equal(regOpt.status, 200);
    assert.ok(regOpt.data.challengeId);

    const regVer = await req('POST', '/api/auth/passkey/register/verify', {
      cookie: adminCookie,
      headers: { origin },
      body: {
        challengeId: regOpt.data.challengeId,
        deviceName: 'iPad Pro Test',
        response: pair.buildRegistrationResponse(regOpt.data.publicKey.challenge)
      }
    });
    assert.equal(regVer.status, 201);
    assert.equal(regVer.data.passkey.deviceName, 'iPad Pro Test');
    const pkDbId = regVer.data.passkey.id;

    // 2. Options now show registeredCount === 1
    const opt = await req('GET', '/api/auth/options?familyCode=VIP-HOME01');
    assert.equal(opt.data.methods.passkey.registeredCount, 1);

    // 3. Authenticate with Passkey
    const authOpt = await req('POST', '/api/auth/passkey/login/options', {
      headers: { origin },
      body: { familyCode: 'VIP-HOME01' }
    });
    assert.equal(authOpt.status, 200);
    const assertion = pair.buildAssertionResponse(authOpt.data.publicKey.challenge, 2);
    const authVer = await req('POST', '/api/auth/passkey/login/verify', {
      headers: { origin },
      body: { challengeId: authOpt.data.challengeId, ...assertion }
    });
    assert.equal(authVer.status, 200);
    assert.equal(authVer.data.role, 'superadmin');
    assert.equal(authVer.data.method, 'passkey');

    // 4. Tampered signature rejected
    const authOpt2 = await req('POST', '/api/auth/passkey/login/options', {
      headers: { origin },
      body: { familyCode: 'VIP-HOME01' }
    });
    const badAssert = pair.buildAssertionResponse(authOpt2.data.publicKey.challenge, 3);
    badAssert.response.signature = webauthnMod.toBase64Url(crypto.randomBytes(64));
    const badVer = await req('POST', '/api/auth/passkey/login/verify', {
      headers: { origin },
      body: { challengeId: authOpt2.data.challengeId, ...badAssert }
    });
    assert.equal(badVer.status, 401);

    // 5. Admin disables Passkey -> 403
    await req('PATCH', '/api/admin/settings', { cookie: adminCookie, body: { parentAuthPasskeyEnabled: false } });
    const disOpt = await req('POST', '/api/auth/passkey/login/options', { headers: { origin }, body: { familyCode: 'VIP-HOME01' } });
    assert.equal(disOpt.status, 403);
    await req('PATCH', '/api/admin/settings', { cookie: adminCookie, body: { parentAuthPasskeyEnabled: true } });

    // 6. Delete Passkey
    const del = await req('DELETE', `/api/auth/passkey/${pkDbId}`, { cookie: adminCookie });
    assert.equal(del.status, 200);
  });

  it('Quick Child Preview ("ดูหน้าลูก") switches between kids & returns to Parent in 1 tap, while blocking real student sessions', async () => {
    const loginRes = await req('POST', '/api/auth/parent-pin', { body: { familyCode: 'VIP-HOME01', pin: '2569' } });
    const adminCookie = loginRes.cookie;
    const me = await req('GET', '/api/auth/me', { cookie: adminCookie });
    assert.ok(me.data.students.length >= 2);
    const [stu1, stu2] = me.data.students;

    // 1. Parent enters preview for stu1
    const p1 = await req('POST', '/api/auth/preview-student', { cookie: adminCookie, body: { studentId: stu1.id } });
    assert.equal(p1.status, 200);
    const previewCookie1 = p1.cookie;

    const mePrev1 = await req('GET', '/api/auth/me', { cookie: previewCookie1 });
    assert.equal(mePrev1.data.role, 'student');
    assert.equal(mePrev1.data.student.id, stu1.id);
    assert.equal(mePrev1.data.parentPreview.active, true);
    assert.ok(mePrev1.data.parentPreview.students.length >= 2);

    // 2. Direct 1-tap sibling hop stu1 -> stu2
    const p2 = await req('POST', '/api/auth/preview-student', { cookie: previewCookie1, body: { studentId: stu2.id } });
    assert.equal(p2.status, 200);
    const mePrev2 = await req('GET', '/api/auth/me', { cookie: p2.cookie });
    assert.equal(mePrev2.data.student.id, stu2.id);
    assert.equal(mePrev2.data.parentPreview.active, true);

    // 3. 1-tap return to Parent Portal
    const ret = await req('POST', '/api/auth/exit-preview', { cookie: p2.cookie, body: {} });
    assert.equal(ret.status, 200);
    assert.equal(ret.data.role, 'superadmin');
    const meBack = await req('GET', '/api/auth/me', { cookie: ret.cookie });
    assert.equal(meBack.data.role, 'superadmin');

    // 4. Security check: real student PIN login CANNOT exit-preview or preview another student!
    const kidLogin = await req('POST', '/api/auth/student-pin', { body: { studentId: stu1.id, pin: '1111' } });
    assert.equal(kidLogin.status, 200);
    const kidExit = await req('POST', '/api/auth/exit-preview', { cookie: kidLogin.cookie, body: {} });
    assert.equal(kidExit.status, 403);
    const kidSwitch = await req('POST', '/api/auth/preview-student', { cookie: kidLogin.cookie, body: { studentId: stu2.id } });
    assert.equal(kidSwitch.status, 403);
  });
});
