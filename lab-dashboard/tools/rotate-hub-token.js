#!/usr/bin/env node
'use strict';
// Starts an Agent Hub token rotation by editing HUB_ROOT/config.json (the running hub keeps its in-memory
// token until it restarts). After the restart the hub accepts both tokens, pushes the new one to every
// node with agent >= 1.4.3 (agent.set-token) and revokes the old one once all recently seen nodes switched.
// The token is never printed.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const ROOT = process.env.AGENT_HUB_ROOT ? path.resolve(process.env.AGENT_HUB_ROOT) : '/home/dev/.gemini/agent-hub';
const CONFIG = path.join(ROOT, 'config.json');
const GRACE_MS = 14 * 24 * 60 * 60 * 1000;

const cfg = JSON.parse(fs.readFileSync(CONFIG, 'utf8'));
const prev = (Array.isArray(cfg.previousTokens) ? cfg.previousTokens : []).filter((e) => e && Date.parse(e.expiresAt) > Date.now());
if (cfg.token) prev.push({ token: cfg.token, expiresAt: new Date(Date.now() + GRACE_MS).toISOString() });
cfg.token = crypto.randomBytes(36).toString('base64url');
cfg.previousTokens = prev;

fs.copyFileSync(CONFIG, `${CONFIG}.bak-rotate-${Date.now()}`);
const tmp = `${CONFIG}.tmp-${process.pid}`;
fs.writeFileSync(tmp, JSON.stringify(cfg, null, 2), { mode: 0o600 });
fs.renameSync(tmp, CONFIG);
console.log(`rotation staged: new token written to ${CONFIG} (len ${cfg.token.length}), ${prev.length} previous token(s) kept for 14d`);
process.exit(0);
