'use strict';
// JSON state store for family-vpn: users, devices, requests, invites, sessions, audit.
// Single-process service, so an in-memory object + debounced atomic write is enough.

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const EMPTY = () => ({ users: {}, devices: {}, requests: {}, invites: {}, p2pRules: {}, magicLinks: {}, wolHosts: {}, dnsFilter: { allow: [], block: [] }, sessions: {}, audit: [] });

class Store {
    constructor(file) {
        this.file = file;
        this.data = EMPTY();
        this.timer = null;
        try {
            this.data = { ...EMPTY(), ...JSON.parse(fs.readFileSync(file, 'utf8')) };
        } catch (e) {
            if (e.code !== 'ENOENT') throw e; // never silently wipe a corrupt state file
        }
    }

    save() {
        if (this.timer) return;
        this.timer = setTimeout(() => { this.timer = null; this.flush(); }, 200);
    }

    flush() {
        const tmp = `${this.file}.${process.pid}.tmp`;
        fs.mkdirSync(path.dirname(this.file), { recursive: true, mode: 0o700 });
        fs.writeFileSync(tmp, JSON.stringify(this.data, null, 2), { mode: 0o600 });
        fs.renameSync(tmp, this.file);
    }

    audit(who, action, detail = {}) {
        this.data.audit.push({ t: Date.now(), who: who || 'system', action, detail });
        if (this.data.audit.length > 3000) this.data.audit.splice(0, this.data.audit.length - 3000);
        this.save();
    }

    newId(prefix) {
        return `${prefix}_${Date.now().toString(36)}${crypto.randomBytes(3).toString('hex')}`;
    }
}

module.exports = { Store };
