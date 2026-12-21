'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const researcher = require('../model-researcher');
const pareto = require('../public/model-pareto');

test('parseModelDescriptor สกัด dynamic codename ให้รุ่นใหม่ (helium / lithium) และไม่จับมั่วรุ่นอื่น', () => {
    const dHelium = researcher.parseModelDescriptor('gemini-helium-high', 'Gemini Helium (High)');
    assert.equal(dHelium.provider, 'google');
    assert.ok(dHelium.codenames.includes('helium'));
    assert.equal(researcher.candidateMatchesDescriptor('google/gemini-helium', 'Google: Gemini Helium', dHelium), true);
    assert.equal(researcher.candidateMatchesDescriptor('gemini-2.5-pro', 'Gemini 2.5 Pro', dHelium), false);
    assert.equal(researcher.candidateMatchesDescriptor('google/gemini-4-neon', 'Gemini 4 Neon', dHelium), false);

    // โมเดลอนาคตที่ไม่ได้ hardcode ไว้ในโค้ดเลย
    const dLithium = researcher.parseModelDescriptor('gemini-lithium-xhigh', 'Gemini Lithium (XHigh)');
    assert.equal(dLithium.provider, 'google');
    assert.ok(dLithium.codenames.includes('lithium'));
    assert.equal(researcher.candidateMatchesDescriptor('google/gemini-lithium', 'Gemini Lithium', dLithium), true);
    assert.equal(researcher.candidateMatchesDescriptor('google/gemini-helium', 'Gemini Helium', dLithium), false);
    assert.equal(researcher.candidateMatchesDescriptor('gemini-2.5-pro', 'Gemini 2.5 Pro', dLithium), false);
});

test('matchFromCatalogs เลือกรุ่น canonical (ไม่หลงหยิบ :batch ที่ราคาครึ่งเดียว)', () => {
    const desc = researcher.parseModelDescriptor('gemini-helium-high', 'Gemini Helium (High)');
    const sources = researcher.matchFromCatalogs(desc, {
        openrouter: [
            { id: 'google/gemini-helium:batch', name: 'Google: Gemini Helium (batch)', inputUsdPer1M: 0.75, outputUsdPer1M: 3.75 },
            { id: '~google/gemini-helium-latest', name: 'Google: Gemini Helium Latest', inputUsdPer1M: 1.5, outputUsdPer1M: 7.5 },
            { id: 'google/gemini-helium', name: 'Google: Gemini Helium', inputUsdPer1M: 1.5, outputUsdPer1M: 7.5 }
        ],
        litellm: {
            'gemini-2.5-pro': { id: 'gemini-2.5-pro', inputUsdPer1M: 1.25, outputUsdPer1M: 10 },
            'gemini/gemini-helium': { id: 'gemini/gemini-helium', inputUsdPer1M: 1.5, outputUsdPer1M: 7.5 }
        },
        modelsdev: [
            { id: 'gemini-4-neon', provider: 'google', name: 'Gemini 4 Neon', inputUsdPer1M: 3, outputUsdPer1M: 15 },
            { id: 'gemini-helium', provider: 'google', name: 'Gemini Helium', inputUsdPer1M: 1.5, outputUsdPer1M: 7.5 }
        ]
    });
    assert.equal(sources.length, 3);
    for (const s of sources) {
        assert.equal(s.outputUsdPer1M, 7.5, `${s.provider} ต้องจับได้ราคา $7.50`);
    }
});

test('extractBenchmarksAndEfficiency + researchModel: ปรับ effective cost และ q จาก official benchmark จริง', async () => {
    const res = await researcher.researchModel(
        { id: 'gemini-helium-high', name: 'Gemini Helium (High)', source: 'discovered', suggested: { q: { code: 80, analysis: 80, chat: 80 }, cost: 1.89 } },
        {
            disableNetwork: true,
            skipCache: true,
            extraSources: [
                {
                    provider: 'antigravity-docs',
                    domain: 'antigravity.google',
                    quality: 'official',
                    title: 'Google Antigravity Official Docs: Gemini Helium',
                    url: 'https://antigravity.google/blog/gemini-helium-in-google-antigravity',
                    snippet: 'Artificial Analysis Intelligence Index (v5.1) with a score of 55 at Extra High, matches Gemini Hydrogen top intelligence while using over 40% fewer output tokens. SWE-sweep reaches 18.9%.',
                    inputUsdPer1M: null,
                    outputUsdPer1M: null
                },
                {
                    provider: 'openrouter',
                    domain: 'openrouter.ai',
                    quality: 'catalog',
                    title: 'OpenRouter: Gemini Helium',
                    url: 'https://openrouter.ai/google/gemini-helium',
                    snippet: 'Gemini Helium is Google successor to Gemini Hydrogen.',
                    inputUsdPer1M: 1.5,
                    outputUsdPer1M: 7.5
                },
                {
                    provider: 'hackernews',
                    domain: 'blog.google',
                    quality: 'official',
                    title: 'Introducing Gemini Helium',
                    url: 'https://blog.google/innovation-and-ai/models-and-research/gemini-models/introducing-gemini-helium/',
                    snippet: 'Gemini Helium uses over 40% fewer output tokens than Hydrogen.',
                    inputUsdPer1M: null,
                    outputUsdPer1M: null
                }
            ]
        }
    );
    assert.equal(res.meetsMinSources, true);
    assert.ok(res.confidence >= 80, `confidence=${res.confidence}`);
    assert.equal(res.pricing.listCost, 1);
    assert.equal(res.pricing.efficiencyFactor, 0.74);
    assert.equal(res.pricing.baseCost, 0.74);
    assert.equal(res.qSource, 'evidence');
    assert.equal(res.suggested.q.code, 92); // 56 + 55*0.64 = 91 + 1 SWE-sweep bonus
    assert.equal(res.suggested.q.analysis, 91);
    assert.equal(res.suggested.q.chat, 90);

    // Pareto: Helium ต้อง dominate Hydrogen ในถัง Gemini เดียวกัน
    const p = pareto.computePareto([
        { id: 'gemini-helium-high', engine: 'agy', status: 'active', confidence: res.confidence, suggested: { pool: 'gemini', q: res.suggested.q, cost: res.pricing.baseCost }, research: { effectiveQ: res.suggested.effectiveQ, pricing: res.pricing } },
        { id: 'gemini-4-hydrogen-high', engine: 'agy', status: 'active', confidence: 98, suggested: { pool: 'gemini', q: { code: 87, analysis: 88, chat: 88 }, cost: 1 }, research: { effectiveQ: { code: 91, analysis: 92, chat: 91 }, pricing: { effectiveCost: 1.5 } } }
    ]);
    assert.equal(p['gemini-helium-high'].tier, 'frontier');
    assert.equal(p['gemini-4-hydrogen-high'].tier, 'standby');
    assert.equal(p['gemini-4-hydrogen-high'].dominatedBy.code, 'gemini-helium-high');
});

test('model-registry: auto-promote โมเดลตระกูลใหม่หลังวิจัยผ่านเกณฑ์ + sync customFamilies + live q/cost', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'dyn-reg-'));
    const prevReg = process.env.MODEL_REGISTRY_FILE;
    const prevAlerts = process.env.MODEL_ALERTS_FILE;
    const prevAck = process.env.MODEL_ALERTS_ACK_FILE;
    const prevNotify = process.env.MODEL_REGISTRY_NO_NOTIFY;
    const prevCache = process.env.MODEL_RESEARCH_CACHE_FILE;

    process.env.MODEL_REGISTRY_FILE = path.join(tmp, 'reg.json');
    process.env.MODEL_ALERTS_FILE = path.join(tmp, 'alerts.jsonl');
    process.env.MODEL_ALERTS_ACK_FILE = path.join(tmp, 'ack.json');
    process.env.MODEL_REGISTRY_NO_NOTIFY = '1';
    process.env.MODEL_RESEARCH_CACHE_FILE = path.join(tmp, 'rcache.json');

    try {
        delete require.cache[require.resolve('../model-registry')];
        const reg = require('../model-registry');
        const baseFams = [
            { id: 'gemini-neon', engine: 'agy', label: 'Gemini 4 Neon', variants: ['high'], prefix: 'gemini-4-neon-', q: { code: 96, analysis: 96, chat: 92 }, cost: 2 },
            { id: 'gemini-helium', engine: 'agy', label: 'Gemini Helium', variants: ['low', 'high'], prefix: 'gemini-helium-', q: { code: 91, analysis: 91, chat: 90 }, cost: 0.74 }
        ];
        reg.init({ families: baseFams, listAccounts: () => [] });

        // จำลองว่ามีโมเดลตระกูลใหม่ gemini-lithium-high อยู่ในสถานะ pending
        const cur = reg.loadRegistry();
        cur.models['gemini-lithium-high'] = {
            id: 'gemini-lithium-high',
            name: 'Gemini Lithium (High)',
            engine: 'agy',
            family: null,
            status: 'pending',
            source: 'discovered',
            confidence: 45,
            suggested: { q: { code: 80, analysis: 80, chat: 80 }, cost: 1.5, pool: 'gemini', basis: 'เดาเบื้องต้น' },
            firstSeen: new Date().toISOString(),
            lastSeen: new Date().toISOString(),
            accounts: ['g1'],
            decidedBy: null,
            decidedAt: null,
            missedScans: 0
        };
        reg.saveRegistry(cur);

        // วิจัยด้วยแหล่งข้อมูล mock >= 3 แหล่งอิสระ → ต้อง Auto-Promote เป็น active + เพิ่ม customFamilies
        const r = await reg.researchModel('gemini-lithium-high', {
            disableNetwork: true,
            skipCache: true,
            extraSources: [
                {
                    provider: 'antigravity-docs',
                    domain: 'antigravity.google',
                    quality: 'official',
                    title: 'Antigravity: Gemini Lithium',
                    url: 'https://antigravity.google/blog/gemini-lithium',
                    snippet: 'Artificial Analysis Intelligence Index score of 58 and uses over 50% fewer output tokens.',
                    inputUsdPer1M: null,
                    outputUsdPer1M: null
                },
                {
                    provider: 'openrouter',
                    domain: 'openrouter.ai',
                    quality: 'catalog',
                    title: 'OpenRouter: Gemini Lithium',
                    url: 'https://openrouter.ai/google/gemini-lithium',
                    snippet: 'Gemini Lithium fast model',
                    inputUsdPer1M: 1.0,
                    outputUsdPer1M: 6.0
                },
                {
                    provider: 'hackernews',
                    domain: 'blog.google',
                    quality: 'official',
                    title: 'Introducing Gemini Lithium',
                    url: 'https://blog.google/gemini-lithium',
                    snippet: 'Faster and smarter successor',
                    inputUsdPer1M: null,
                    outputUsdPer1M: null
                }
            ]
        });

        assert.equal(r.ok, true);
        assert.equal(r.model.status, 'active', 'ต้อง Auto-Promote เป็น active อัตโนมัติ');
        assert.equal(r.model.decidedBy, 'auto-research');
        assert.equal(r.model.family, 'gemini-lithium');

        // getEffectiveFamilies ต้องคืนตระกูลใหม่พร้อม q และ cost สดจากงานวิจัย
        const eff = reg.getEffectiveFamilies(baseFams);
        const lith = eff.find((f) => f.id === 'gemini-lithium');
        assert.ok(lith, 'getEffectiveFamilies ต้องมี gemini-lithium');
        assert.ok(lith.cost < 0.74, `cost ของ lithium (${lith.cost}) ต้องต่ำกว่า helium (0.74)`);
        assert.ok(lith.q.code >= 93, `q.code ของ lithium (${lith.q.code}) ต้องอัปเดตจาก AA Index 58`);
    } finally {
        process.env.MODEL_REGISTRY_FILE = prevReg || '';
        process.env.MODEL_ALERTS_FILE = prevAlerts || '';
        process.env.MODEL_ALERTS_ACK_FILE = prevAck || '';
        process.env.MODEL_REGISTRY_NO_NOTIFY = prevNotify || '';
        process.env.MODEL_RESEARCH_CACHE_FILE = prevCache || '';
        if (!prevReg) delete process.env.MODEL_REGISTRY_FILE;
        if (!prevAlerts) delete process.env.MODEL_ALERTS_FILE;
        if (!prevAck) delete process.env.MODEL_ALERTS_ACK_FILE;
        if (!prevNotify) delete process.env.MODEL_REGISTRY_NO_NOTIFY;
        if (!prevCache) delete process.env.MODEL_RESEARCH_CACHE_FILE;
    }
});

test('ai-router.resolveDynamicRoles สลับ Workhorse อัตโนมัติเมื่อมีรุ่นใหม่ที่ดีกว่า Helium', () => {
    const router = require('../ai-router');
    const rolesNow = router.resolveDynamicRoles([
        { id: 'gemini-neon', engine: 'agy', label: 'Gemini 4 Neon', variants: ['high'], prefix: 'gemini-4-neon-', q: { code: 96, analysis: 96, chat: 92 }, cost: 2 },
        { id: 'gemini-helium', engine: 'agy', label: 'Gemini Helium', variants: ['low', 'high'], prefix: 'gemini-helium-', q: { code: 91, analysis: 91, chat: 90 }, cost: 0.74 },
        { id: 'gemini-hydrogen', engine: 'agy', label: 'Gemini 4 Hydrogen', variants: ['low', 'high'], prefix: 'gemini-4-hydrogen-', q: { code: 87, analysis: 88, chat: 88 }, cost: 1 }
    ]);
    assert.equal(rolesNow.googleWorkhorse[0], 'gemini-helium');
    assert.equal(rolesNow.googleFlagship[0], 'gemini-neon');

    // เมื่อมีตระกูลใหม่ gemini-lithium ที่ฉลาดกว่า + ถูกกว่า Helium → ต้องสลับขึ้นอันดับ 1 ทันที
    const rolesFuture = router.resolveDynamicRoles([
        { id: 'gemini-neon', engine: 'agy', label: 'Gemini 4 Neon', variants: ['high'], prefix: 'gemini-4-neon-', q: { code: 96, analysis: 96, chat: 92 }, cost: 2 },
        { id: 'gemini-helium', engine: 'agy', label: 'Gemini Helium', variants: ['low', 'high'], prefix: 'gemini-helium-', q: { code: 91, analysis: 91, chat: 90 }, cost: 0.74 },
        { id: 'gemini-lithium', engine: 'agy', label: 'Gemini Lithium', variants: ['low', 'high'], prefix: 'gemini-lithium-', q: { code: 93, analysis: 93, chat: 91 }, cost: 0.35 },
        { id: 'gemini-hydrogen', engine: 'agy', label: 'Gemini 4 Hydrogen', variants: ['low', 'high'], prefix: 'gemini-4-hydrogen-', q: { code: 87, analysis: 88, chat: 88 }, cost: 1 }
    ]);
    assert.equal(rolesFuture.googleWorkhorse[0], 'gemini-lithium');
    assert.equal(rolesFuture.googleFlagship[0], 'gemini-neon');
});
