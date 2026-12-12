'use strict';
const http = require('http');
const https = require('https');
const env = require('./env');

const LAB_DASHBOARD_URL = () => env.getEnv('LAB_DASHBOARD_URL', 'http://127.0.0.1:8090');
const LAB_SESSION_COOKIE = 'lab_session';

function extractCookieValue(cookieHeader, name) {
  const raw = String(cookieHeader || '');
  if (!raw) return '';
  for (const part of raw.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    if (part.slice(0, idx).trim() === name) {
      return part.slice(idx + 1).trim();
    }
  }
  return '';
}

/**
 * Verifies the incoming request's `lab_session` cookie against Lab Dashboard's
 * authoritative `/auth` forward_auth endpoint (strictly requiring `X-Auth-Role: admin`).
 * Never trusts client-supplied X-Auth-* headers directly.
 */
async function verifyHomelabAdminSession(req, { dashboardUrl = LAB_DASHBOARD_URL(), timeoutMs = 1500 } = {}) {
  const labCookie = extractCookieValue(req && req.headers ? req.headers.cookie : '', LAB_SESSION_COOKIE);
  if (!labCookie) {
    return { available: false, reason: 'no_cookie' };
  }

  let target;
  try {
    target = new URL('/auth', dashboardUrl);
  } catch (_) {
    return { available: false, reason: 'invalid_url' };
  }

  const transport = target.protocol === 'https:' ? https : http;

  return new Promise((resolve) => {
    let settled = false;
    const finish = (result) => {
      if (settled) return;
      settled = true;
      resolve(result);
    };

    const probeReq = transport.request(
      target,
      {
        method: 'GET',
        timeout: timeoutMs,
        headers: {
          cookie: `${LAB_SESSION_COOKIE}=${labCookie}`,
          'x-forwarded-uri': '/api/brightspeak-sso-check',
          'x-forwarded-method': 'GET',
          'x-requested-with': 'fetch'
        }
      },
      (probeRes) => {
        // Drain response body so socket is released cleanly
        probeRes.resume();
        const status = probeRes.statusCode || 0;
        const user = String(probeRes.headers['x-auth-user'] || '').trim();
        const role = String(probeRes.headers['x-auth-role'] || '').trim().toLowerCase();
        const expiresAt = String(probeRes.headers['x-auth-expires'] || '').trim() || null;

        if (status === 200 && role === 'admin' && user && user !== 'public' && user !== 'agent-hub') {
          return finish({ available: true, user, role: 'admin', expiresAt });
        }
        if (status === 200 && role === 'family') {
          return finish({ available: false, reason: 'not_admin_role', role: 'family' });
        }
        return finish({ available: false, reason: 'unauthenticated', status });
      }
    );

    probeReq.on('timeout', () => {
      probeReq.destroy();
      finish({ available: false, reason: 'timeout' });
    });
    probeReq.on('error', () => {
      finish({ available: false, reason: 'unreachable' });
    });
    probeReq.end();
  });
}

module.exports = {
  LAB_SESSION_COOKIE,
  extractCookieValue,
  verifyHomelabAdminSession
};
