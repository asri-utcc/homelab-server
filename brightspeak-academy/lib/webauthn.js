'use strict';
const crypto = require('crypto');

const CHALLENGE_TTL_MS = 5 * 60 * 1000;
const challenges = new Map(); // challengeId -> { challenge, type, userId, familyId, rpId, origin, createdAt }

function toBase64Url(buf) {
  return Buffer.from(buf).toString('base64url');
}

function fromBase64Url(str) {
  if (Buffer.isBuffer(str)) return str;
  const s = String(str || '').trim();
  if (!s) return Buffer.alloc(0);
  return Buffer.from(s, 'base64url');
}

function sweepChallenges() {
  const now = Date.now();
  for (const [k, v] of challenges) {
    if (now - v.createdAt > CHALLENGE_TTL_MS) challenges.delete(k);
  }
}

function createChallenge(meta) {
  sweepChallenges();
  const id = crypto.randomBytes(16).toString('base64url');
  const challenge = crypto.randomBytes(32).toString('base64url');
  challenges.set(id, { ...meta, challenge, createdAt: Date.now() });
  return { challengeId: id, challenge };
}

function consumeChallenge(challengeId, expectedType) {
  sweepChallenges();
  const rec = challenges.get(challengeId);
  if (!rec) return null;
  challenges.delete(challengeId);
  if (Date.now() - rec.createdAt > CHALLENGE_TTL_MS) return null;
  if (expectedType && rec.type !== expectedType) return null;
  return rec;
}

/**
 * Derive WebAuthn rpId and origin from request headers (works behind Caddy HTTPS or localhost).
 */
function deriveRpContext(req) {
  const rawHost = String(req.headers['x-forwarded-host'] || req.headers.host || 'localhost').split(',')[0].trim();
  const rawProto = String(req.headers['x-forwarded-proto'] || (req.socket && req.socket.encrypted ? 'https' : 'http')).split(',')[0].trim().toLowerCase();
  const originHeader = String(req.headers.origin || '').trim();

  let hostNoPort = rawHost;
  let origin = `${rawProto}://${rawHost}`;
  try {
    const u = new URL(originHeader || origin);
    hostNoPort = u.hostname;
    origin = u.origin;
  } catch (_) {
    hostNoPort = rawHost.replace(/:\d+$/, '');
  }
  return {
    rpId: hostNoPort,
    origin,
    rpName: 'BrightSpeak Academy'
  };
}

// ── Minimal RFC 8949 CBOR Decoder (for WebAuthn attestationObject & COSE_Key) ──
function decodeCbor(buf, offset = 0) {
  if (offset >= buf.length) throw new Error('Unexpected end of CBOR data');
  const initial = buf[offset++];
  const major = initial >> 5;
  const ai = initial & 0x1f;

  let val;
  if (ai < 24) {
    val = ai;
  } else if (ai === 24) {
    val = buf[offset++];
  } else if (ai === 25) {
    val = buf.readUInt16BE(offset);
    offset += 2;
  } else if (ai === 26) {
    val = buf.readUInt32BE(offset);
    offset += 4;
  } else if (ai === 27) {
    val = Number(buf.readBigUInt64BE(offset));
    offset += 8;
  } else if (ai === 31) {
    val = -1; // indefinite length
  } else {
    throw new Error(`Unsupported CBOR additional info: ${ai}`);
  }

  switch (major) {
    case 0: // unsigned int
      return { value: val, offset };
    case 1: // negative int
      return { value: -1 - val, offset };
    case 2: { // byte string
      if (val === -1) {
        const chunks = [];
        while (offset < buf.length && buf[offset] !== 0xff) {
          const r = decodeCbor(buf, offset);
          chunks.push(r.value);
          offset = r.offset;
        }
        return { value: Buffer.concat(chunks), offset: offset + 1 };
      }
      const slice = buf.subarray(offset, offset + val);
      return { value: Buffer.from(slice), offset: offset + val };
    }
    case 3: { // UTF-8 text string
      if (val === -1) {
        let out = '';
        while (offset < buf.length && buf[offset] !== 0xff) {
          const r = decodeCbor(buf, offset);
          out += r.value;
          offset = r.offset;
        }
        return { value: out, offset: offset + 1 };
      }
      const str = buf.subarray(offset, offset + val).toString('utf8');
      return { value: str, offset: offset + val };
    }
    case 4: { // array
      const arr = [];
      if (val === -1) {
        while (offset < buf.length && buf[offset] !== 0xff) {
          const r = decodeCbor(buf, offset);
          arr.push(r.value);
          offset = r.offset;
        }
        return { value: arr, offset: offset + 1 };
      }
      for (let i = 0; i < val; i += 1) {
        const r = decodeCbor(buf, offset);
        arr.push(r.value);
        offset = r.offset;
      }
      return { value: arr, offset };
    }
    case 5: { // map (use Map so integer COSE keys stay numeric!)
      const map = new Map();
      if (val === -1) {
        while (offset < buf.length && buf[offset] !== 0xff) {
          const k = decodeCbor(buf, offset);
          const v = decodeCbor(buf, k.offset);
          map.set(k.value, v.value);
          offset = v.offset;
        }
        return { value: map, offset: offset + 1 };
      }
      for (let i = 0; i < val; i += 1) {
        const k = decodeCbor(buf, offset);
        const v = decodeCbor(buf, k.offset);
        map.set(k.value, v.value);
        offset = v.offset;
      }
      return { value: map, offset };
    }
    case 6: { // semantic tag — unwrap
      return decodeCbor(buf, offset);
    }
    case 7: { // simple values / floats
      if (ai === 20) return { value: false, offset };
      if (ai === 21) return { value: true, offset };
      if (ai === 22 || ai === 23) return { value: null, offset };
      if (ai === 25) return { value: 0, offset: offset + 2 };
      if (ai === 26) return { value: buf.readFloatBE(offset - 4), offset };
      if (ai === 27) return { value: buf.readDoubleBE(offset - 8), offset };
      return { value: null, offset };
    }
    default:
      throw new Error(`Unknown CBOR major type ${major}`);
  }
}

// ── ASN.1 DER helpers to convert COSE_Key -> SPKI PEM for Node crypto ──
function derLen(len) {
  if (len < 128) return Buffer.from([len]);
  const bytes = [];
  let n = len;
  while (n > 0) {
    bytes.unshift(n & 0xff);
    n >>= 8;
  }
  return Buffer.from([0x80 | bytes.length, ...bytes]);
}

function derSeq(...parts) {
  const body = Buffer.concat(parts);
  return Buffer.concat([Buffer.from([0x30]), derLen(body.length), body]);
}

function derInt(buf) {
  let b = Buffer.from(buf);
  while (b.length > 1 && b[0] === 0x00 && (b[1] & 0x80) === 0) b = b.subarray(1);
  if (b[0] & 0x80) b = Buffer.concat([Buffer.from([0x00]), b]);
  return Buffer.concat([Buffer.from([0x02]), derLen(b.length), b]);
}

function derBitString(buf) {
  const body = Buffer.concat([Buffer.from([0x00]), buf]);
  return Buffer.concat([Buffer.from([0x03]), derLen(body.length), body]);
}

function spkiDerToPem(der) {
  const b64 = der.toString('base64').match(/.{1,64}/g).join('\n');
  return `-----BEGIN PUBLIC KEY-----\n${b64}\n-----END PUBLIC KEY-----\n`;
}

/**
 * Convert a COSE public key Map (ES256 -7 or RS256 -257) into standard SPKI PEM.
 */
function coseKeyToSpkiPem(coseMap) {
  if (!(coseMap instanceof Map)) throw new Error('Invalid COSE key');
  const kty = coseMap.get(1);
  const alg = coseMap.get(3);

  // EC2 (P-256 / ES256)
  if (kty === 2) {
    const crv = coseMap.get(-1);
    const x = coseMap.get(-2);
    const y = coseMap.get(-3);
    if (crv !== 1 || !Buffer.isBuffer(x) || !Buffer.isBuffer(y) || x.length !== 32 || y.length !== 32) {
      throw new Error('Unsupported EC curve (only P-256 / ES256 is supported)');
    }
    // SubjectPublicKeyInfo header for ecPublicKey + prime256v1 (OID 1.2.840.10045.2.1 + 1.2.840.10045.3.1.7)
    const algId = Buffer.from('301306072a8648ce3d020106082a8648ce3d030107', 'hex');
    const uncompressedPoint = Buffer.concat([Buffer.from([0x04]), x, y]);
    const der = derSeq(algId, derBitString(uncompressedPoint));
    const pem = spkiDerToPem(der);
    // Sanity check with Node crypto
    crypto.createPublicKey(pem);
    return { publicKeySpki: pem, alg: alg || -7 };
  }

  // RSA (RS256)
  if (kty === 3) {
    const n = coseMap.get(-1);
    const e = coseMap.get(-2);
    if (!Buffer.isBuffer(n) || !Buffer.isBuffer(e)) {
      throw new Error('Invalid RSA COSE key');
    }
    const rsaPubKey = derSeq(derInt(n), derInt(e));
    // rsaEncryption OID 1.2.840.113549.1.1.1 + NULL
    const algId = Buffer.from('300d06092a864886f70d0101010500', 'hex');
    const der = derSeq(algId, derBitString(rsaPubKey));
    const pem = spkiDerToPem(der);
    crypto.createPublicKey(pem);
    return { publicKeySpki: pem, alg: alg || -257 };
  }

  throw new Error(`Unsupported COSE key type: ${kty}`);
}

function parseAuthenticatorData(authDataBuf) {
  if (!Buffer.isBuffer(authDataBuf) || authDataBuf.length < 37) {
    throw new Error('Authenticator data too short');
  }
  const rpIdHash = authDataBuf.subarray(0, 32);
  const flags = authDataBuf[32];
  const signCount = authDataBuf.readUInt32BE(33);
  const up = Boolean(flags & 0x01);
  const uv = Boolean(flags & 0x04);
  const at = Boolean(flags & 0x40);

  const result = { rpIdHash, flags, up, uv, at, signCount };
  if (at) {
    if (authDataBuf.length < 55) throw new Error('Attested credential data truncated');
    const aaguid = authDataBuf.subarray(37, 53);
    const credIdLen = authDataBuf.readUInt16BE(53);
    const credIdStart = 55;
    const credIdEnd = credIdStart + credIdLen;
    if (authDataBuf.length < credIdEnd) throw new Error('Credential ID truncated');
    const credentialId = authDataBuf.subarray(credIdStart, credIdEnd);
    const coseDecoded = decodeCbor(authDataBuf, credIdEnd);
    result.aaguid = aaguid;
    result.credentialId = toBase64Url(credentialId);
    result.cosePublicKey = coseDecoded.value;
  }
  return result;
}

function beginRegistration({ user, rpId, rpName, origin, existingCredentialIds = [] }) {
  const { challengeId, challenge } = createChallenge({
    type: 'register',
    userId: user.id,
    familyId: user.family_id || user.familyId || null,
    rpId,
    origin
  });

  return {
    challengeId,
    publicKey: {
      challenge,
      rp: { name: rpName || 'BrightSpeak Academy', id: rpId },
      user: {
        id: toBase64Url(Buffer.from(String(user.id), 'utf8')),
        name: user.email || user.id,
        displayName: user.display_name || user.displayName || 'Parent'
      },
      pubKeyCredParams: [
        { type: 'public-key', alg: -7 },   // ES256 (Face ID / Touch ID / Android / Windows Hello)
        { type: 'public-key', alg: -257 }  // RS256 fallback
      ],
      timeout: 60000,
      attestation: 'none',
      authenticatorSelection: {
        residentKey: 'preferred',
        userVerification: 'preferred'
      },
      excludeCredentials: existingCredentialIds.map((id) => ({
        type: 'public-key',
        id
      }))
    }
  };
}

function verifyRegistration({ challengeId, response, expectedOrigin, expectedRpId }) {
  const ch = consumeChallenge(challengeId, 'register');
  if (!ch) throw Object.assign(new Error('คำขอลงทะเบียนหมดอายุแล้ว กรุณาลองใหม่อีกครั้งครับ'), { status: 400 });

  const clientDataBuf = fromBase64Url(response && response.clientDataJSON);
  const attestationBuf = fromBase64Url(response && response.attestationObject);
  if (!clientDataBuf.length || !attestationBuf.length) {
    throw Object.assign(new Error('ข้อมูล Passkey ไม่ครบถ้วน'), { status: 400 });
  }

  let clientData;
  try { clientData = JSON.parse(clientDataBuf.toString('utf8')); } catch (_) {
    throw Object.assign(new Error('clientDataJSON ไม่ถูกต้อง'), { status: 400 });
  }

  if (clientData.type !== 'webauthn.create') {
    throw Object.assign(new Error('ประเภท Passkey ไม่ตรงกับการลงทะเบียน'), { status: 400 });
  }
  if (clientData.challenge !== ch.challenge) {
    throw Object.assign(new Error('Challenge ไม่ตรงกัน กรุณาลองใหม่ครับ'), { status: 400 });
  }
  const wantOrigin = expectedOrigin || ch.origin;
  if (wantOrigin && clientData.origin !== wantOrigin) {
    throw Object.assign(new Error(`Origin ไม่ตรงกัน (${clientData.origin} !== ${wantOrigin})`), { status: 400 });
  }

  const attObj = decodeCbor(attestationBuf, 0).value;
  if (!(attObj instanceof Map)) {
    throw Object.assign(new Error('attestationObject ไม่ถูกต้อง'), { status: 400 });
  }
  const authDataBuf = attObj.get('authData');
  const parsed = parseAuthenticatorData(authDataBuf);

  const wantRpId = expectedRpId || ch.rpId;
  const expectedRpHash = crypto.createHash('sha256').update(wantRpId).digest();
  if (!crypto.timingSafeEqual(parsed.rpIdHash, expectedRpHash)) {
    throw Object.assign(new Error('RP ID hash ไม่ตรงกัน'), { status: 400 });
  }
  if (!parsed.up) {
    throw Object.assign(new Error('ไม่ได้ยืนยันตัวตนผู้ใช้ (UP flag)'), { status: 400 });
  }
  if (!parsed.at || !parsed.credentialId || !parsed.cosePublicKey) {
    throw Object.assign(new Error('ไม่พบข้อมูล Public Key ใน Passkey'), { status: 400 });
  }

  const { publicKeySpki, alg } = coseKeyToSpkiPem(parsed.cosePublicKey);

  return {
    userId: ch.userId,
    credentialId: parsed.credentialId,
    publicKeySpki,
    alg,
    signCount: parsed.signCount,
    transports: Array.isArray(response.transports) ? response.transports.slice(0, 8) : []
  };
}

function beginAuthentication({ rpId, origin, familyId = null, allowCredentials = [] }) {
  const { challengeId, challenge } = createChallenge({
    type: 'authenticate',
    familyId,
    rpId,
    origin
  });

  const publicKey = {
    challenge,
    rpId,
    timeout: 60000,
    userVerification: 'preferred'
  };
  if (allowCredentials.length) {
    publicKey.allowCredentials = allowCredentials.map((c) => {
      const item = { type: 'public-key', id: c.credential_id || c.credentialId };
      let transports = [];
      try { transports = JSON.parse(c.transports_json || '[]'); } catch (_) {}
      if (Array.isArray(transports) && transports.length) item.transports = transports;
      return item;
    });
  }

  return { challengeId, publicKey };
}

function verifyAuthentication({ challengeId, response, credential, expectedOrigin, expectedRpId }) {
  const ch = consumeChallenge(challengeId, 'authenticate');
  if (!ch) throw Object.assign(new Error('คำขอสแกนหมดอายุแล้ว กรุณาลองใหม่อีกครั้งครับ'), { status: 400 });
  if (!credential || !credential.public_key_spki) {
    throw Object.assign(new Error('ไม่พบ Passkey นี้ในระบบ'), { status: 401 });
  }

  const clientDataBuf = fromBase64Url(response && response.clientDataJSON);
  const authDataBuf = fromBase64Url(response && response.authenticatorData);
  const sigBuf = fromBase64Url(response && response.signature);
  if (!clientDataBuf.length || !authDataBuf.length || !sigBuf.length) {
    throw Object.assign(new Error('ข้อมูลการยืนยัน Passkey ไม่ครบถ้วน'), { status: 400 });
  }

  let clientData;
  try { clientData = JSON.parse(clientDataBuf.toString('utf8')); } catch (_) {
    throw Object.assign(new Error('clientDataJSON ไม่ถูกต้อง'), { status: 400 });
  }

  if (clientData.type !== 'webauthn.get') {
    throw Object.assign(new Error('ประเภท Passkey ไม่ตรงกับการเข้าสู่ระบบ'), { status: 400 });
  }
  if (clientData.challenge !== ch.challenge) {
    throw Object.assign(new Error('Challenge ไม่ตรงกัน กรุณาลองใหม่ครับ'), { status: 400 });
  }
  const wantOrigin = expectedOrigin || ch.origin;
  if (wantOrigin && clientData.origin !== wantOrigin) {
    throw Object.assign(new Error('Origin ไม่ตรงกัน'), { status: 400 });
  }

  const parsed = parseAuthenticatorData(authDataBuf);
  const wantRpId = expectedRpId || ch.rpId;
  const expectedRpHash = crypto.createHash('sha256').update(wantRpId).digest();
  if (!crypto.timingSafeEqual(parsed.rpIdHash, expectedRpHash)) {
    throw Object.assign(new Error('RP ID hash ไม่ตรงกัน'), { status: 400 });
  }
  if (!parsed.up) {
    throw Object.assign(new Error('ไม่ได้ยืนยันตัวตนผู้ใช้ (UP flag)'), { status: 400 });
  }

  const clientDataHash = crypto.createHash('sha256').update(clientDataBuf).digest();
  const signedData = Buffer.concat([authDataBuf, clientDataHash]);
  const pubKey = crypto.createPublicKey(credential.public_key_spki);

  const verified = crypto.verify('sha256', signedData, pubKey, sigBuf);
  if (!verified) {
    throw Object.assign(new Error('ลายเซ็น Passkey ไม่ถูกต้อง'), { status: 401 });
  }

  // Monotonic counter check (WebAuthn spec: only enforce when authenticator uses non-zero counters)
  const prevCount = Number(credential.sign_count) || 0;
  if (prevCount > 0 && parsed.signCount > 0 && parsed.signCount <= prevCount) {
    throw Object.assign(new Error('พบความผิดปกติของตัวนับ Passkey (อาจถูกโคลน)'), { status: 401 });
  }

  return {
    verified: true,
    newSignCount: parsed.signCount
  };
}

module.exports = {
  toBase64Url,
  fromBase64Url,
  deriveRpContext,
  decodeCbor,
  coseKeyToSpkiPem,
  parseAuthenticatorData,
  beginRegistration,
  verifyRegistration,
  beginAuthentication,
  verifyAuthentication
};
