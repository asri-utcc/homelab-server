// lost update: researchAll รอ researcher นานหลายนาที — ถ้าระหว่างนั้นอีก process (สแกน) เขียนไฟล์,
// ผลราคาต้องถูกเขียนทับลงไฟล์ล่าสุด ไม่ใช่เอาสำเนาเก่าที่โหลดไว้ก่อนรอมาทับ (เคสจริง 2026-12-04: ราคา Carbon หาย)
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'regrace-'));
process.env.MODEL_REGISTRY_FILE = path.join(tmp, 'reg.json');
const model = (id, status) => ({ id, name: id, engine: 'agy', family: 'x', status, source: 'builtin', confidence: 98, suggested: { q: { code: 90, analysis: 90, chat: 90 }, cost: 1 } });
const write = (models) => fs.writeFileSync(process.env.MODEL_REGISTRY_FILE, JSON.stringify({ version: 1, models, customFamilies: [] }));
write({ 'x-a': model('x-a', 'active'), 'x-b': model('x-b', 'active') });

const researcher = require('../model-researcher');
const reg = require('../model-registry');

test('researchAll keeps registry changes written by another process while it waited', async () => {
    researcher.researchModels = async (entries) => {
        // อีก process สแกนแล้วปิด x-b ระหว่างที่เรากำลังรอ
        const raw = JSON.parse(fs.readFileSync(process.env.MODEL_REGISTRY_FILE, 'utf8'));
        raw.models['x-b'].status = 'disabled';
        fs.writeFileSync(process.env.MODEL_REGISTRY_FILE, JSON.stringify(raw));
        const t = Date.now() / 1000 + 5;
        fs.utimesSync(process.env.MODEL_REGISTRY_FILE, t, t); // mtime เปลี่ยนแน่นอน
        return entries.map((e) => ({ id: e.id, confidence: 90, meetsMinSources: true, pricing: { costSource: 'external', baseCost: 2.667 }, researchedAt: new Date().toISOString() }));
    };
    researcher.rankModels = (ev) => ev;
    const r = await reg.researchAll({});
    assert.equal(r.ok, true);
    const saved = JSON.parse(fs.readFileSync(process.env.MODEL_REGISTRY_FILE, 'utf8'));
    assert.equal(saved.models['x-b'].status, 'disabled', 'ผลสแกนต้องไม่ถูกทับ');
    assert.equal(saved.models['x-a'].research.pricing.baseCost, 2.667, 'ผลราคาต้องถูกบันทึก');
    assert.ok(saved.lastResearchAt);
});
