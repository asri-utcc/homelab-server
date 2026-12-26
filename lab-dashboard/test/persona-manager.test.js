'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'persona-test-'));
const tmpPersonas = path.join(tmpDir, 'personas.json');
const tmpAgents = path.join(tmpDir, 'AGENTS.md');
fs.writeFileSync(tmpAgents, [
    '# Homelab Intelligence & System Context',
    '',
    'You are **วาฮิด (Wahid)**, old line.',
    '',
    '<!-- PERSONA:START -->',
    'old block',
    '<!-- PERSONA:END -->',
    '',
    '## Server Environment',
    '- Hostname: homelab',
].join('\n'), 'utf8');

process.env.HOMELAB_PERSONAS_FILE = tmpPersonas;
process.env.HOMELAB_AGENTS_MD_FILE = tmpAgents;

const pm = require('../persona-manager');
const vc = require('../voice-call-manager');

test('seeds wahid and aiteng built-ins and defaults to wahid', () => {
    const list = pm.listPersonas();
    assert.equal(list.length, 2);
    assert.equal(pm.getActivePersonaId(), 'wahid');
    assert.ok(list.some((p) => p.id === 'wahid'));
    assert.ok(list.some((p) => p.id === 'aiteng'));
    const teng = pm.getPersona('aiteng');
    assert.equal(teng.voice.liveVoice, 'Fenrir');
    assert.equal(teng.voice.liteVoice, 'vachana:th_m_2');
    assert.equal(teng.userTitle, 'มึง');
    assert.equal(teng.selfPronoun, 'กู');
});

test('switches persona to aiteng, syncs AGENTS.md, and switches back', async () => {
    const out = await pm.setActivePersona('ไอ้เท่ง');
    assert.equal(out.persona.id, 'aiteng');
    assert.equal(pm.getActivePersonaId(), 'aiteng');

    const md = fs.readFileSync(tmpAgents, 'utf8');
    assert.match(md, /ไอ้เท่ง/);
    assert.match(md, /Active Persona ID:\*\* `aiteng`/);
    assert.match(md, /## Server Environment/);

    const back = await pm.setActivePersona('wahid');
    assert.equal(back.persona.id, 'wahid');
    const md2 = fs.readFileSync(tmpAgents, 'utf8');
    assert.match(md2, /Active Persona ID:\*\* `wahid`/);
});

test('supports creating, switching, editing, and deleting future custom personas', async () => {
    const created = await pm.savePersona({
        name: 'จาร์วิส',
        englishName: 'Jarvis',
        shortTitle: 'AI สายไซไฟ',
        tagline: 'เย็นชา ฉลาดระดับอัจฉริยะ พูดกระชับ',
        emoji: '🤖',
        accent: '#a78bfa',
        userTitle: 'บอส',
        selfPronoun: 'จาร์วิส',
        aliases: 'จาร์วิส, jarvis, ไซไฟ',
        voice: { liveVoice: 'Orus', liteVoice: 'vachana:th_m_1', speed: 1.05 },
    });
    assert.equal(created.id, 'jarvis');
    assert.equal(created.builtin, false);

    await pm.setActivePersona('จาร์วิส');
    assert.equal(pm.getActivePersonaId(), 'jarvis');

    // Cannot delete built-in
    await assert.rejects(() => pm.deletePersona('aiteng'), /ไม่สามารถลบตัวตนหลัก/);

    // Deleting active custom persona falls back to wahid
    const del = await pm.deletePersona('jarvis');
    assert.equal(del.ok, true);
    assert.equal(pm.getActivePersonaId(), 'wahid');
});

test('detectChatPersonaSwitch handles slash, direct switch, switch+task, and ignores dev prompts', () => {
    const s1 = pm.detectChatPersonaSwitch('/persona aiteng');
    assert.equal(s1.matched, true);
    assert.equal(s1.action, 'switch');
    assert.equal(s1.persona.id, 'aiteng');
    assert.equal(s1.remainder, '');

    const s2 = pm.detectChatPersonaSwitch('เปลี่ยนเป็นไอ้เท่งหน่อย');
    assert.equal(s2.matched, true);
    assert.equal(s2.persona.id, 'aiteng');
    assert.equal(s2.remainder, '');

    const s3 = pm.detectChatPersonaSwitch('เรียกไอ้เท่งมาช่วยเช็กค่าไฟวันนี้');
    assert.equal(s3.matched, true);
    assert.equal(s3.persona.id, 'aiteng');
    assert.match(s3.remainder, /เช็กค่าไฟ/);

    const s4 = pm.detectChatPersonaSwitch('/persona list');
    assert.equal(s4.matched, true);
    assert.equal(s4.action, 'list');

    const s5 = pm.detectChatPersonaSwitch('ช่วยเพิ่มฟังก์ชันเปลี่ยนตัวตนเป็นไอ้เท่งหน่อย');
    assert.equal(s5, null);
});

test('voice call detects persona switch intent and builds aiteng wakeup scolding summary', () => {
    assert.equal(vc.needsTools('เปลี่ยนเป็นไอ้เท่งหน่อย'), true);
    assert.equal(vc.needsTools('ขอคุยกับวาฮิด'), true);
    assert.equal(vc.TOOL_DECLS.some((t) => t.name === 'switch_persona'), true);
    assert.equal(vc.TOOL_DECLS.some((t) => t.name === 'list_personas'), true);

    const teng = pm.getPersona('aiteng');
    const wake = pm.buildWakeupSummary({
        title: 'กินยาความดัน',
        message: 'อย่าลืมกินยาหลังอาหาร',
        timeHHMM: '08:00',
        persona: teng,
    });
    assert.match(wake, /กินยาความดัน/);
    assert.doesNotMatch(wake, /นายท่าน|ขอรับ/);
});

test.after(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
});
