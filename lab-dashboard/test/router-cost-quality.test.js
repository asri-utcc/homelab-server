'use strict';
// สมองกลาง v5 (2026-11-30): เดี่ยว+ตรวจ, ด่านต้นทุน/โควตากลางงาน, ไต่ระดับ, สัญญาณคุณภาพ
// ไม่เรียก AI ไม่ใช้โควตา:  node --test test/router-cost-quality.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'router-v5-'));
process.env.AI_ROUTER_OUTCOMES_FILE = path.join(tmp, 'outcomes.jsonl');
process.env.AI_ROUTER_CONFIG_FILE = path.join(tmp, 'router-config.json');
process.env.AUDIT_DIR = path.join(tmp, 'audit');
process.env.VERIFY_GATE_JUNK_DIR = path.join(tmp, 'junk-archive');
process.env.VERIFY_EVIDENCE_DIR = path.join(tmp, 'evidence');
const quality = require('../router-quality');
const router = require('../ai-router');
const ct = require('../cross-team-orchestrator');

const win = (pct, hoursLeft, minutes) => ({ remainingPct: pct, resetTime: new Date(Date.now() + hoursLeft * 3600e3).toISOString(), usedPct: 100 - pct, windowMinutes: minutes });
router.setQuotaProvider(async () => ({ ok: false, error: 'stub' }));
router.setProviderQuotaProvider(async () => ({ claudeWeb: { ok: true, fiveHour: win(50, 2.5, 300), weekly: win(50, 84, 10080) }, deepseek: null }));

// ── ① สัญญาณจากข้อความ ────────────────────────────────────────────────────────
test('detectFeedback: จับคำบ่น/คำชมที่ต้นข้อความ ไม่จับคำสั่งงานใหม่', () => {
    assert.equal(quality.detectFeedback('ยังไม่ได้เลย error เหมือนเดิม'), 'bad');
    assert.equal(quality.detectFeedback('แก้ใหม่หน่อย ปุ่มไม่ทำงาน'), 'bad');
    assert.equal(quality.detectFeedback('still not working'), 'bad');
    assert.equal(quality.detectFeedback('ขอบคุณมากครับ'), 'good');
    assert.equal(quality.detectFeedback('ได้แล้ว เยี่ยม'), 'good');
    assert.equal(quality.detectFeedback('ช่วยสร้างหน้าใหม่ให้หน่อย'), null);
    assert.equal(quality.detectFeedback('ไม่ถูกใจสีเท่าไหร่ ลองโทนฟ้า'), null);
    assert.equal(quality.detectFeedback(''), null);
});

// ── ② บันทึกคุณภาพ + ยกระดับห้อง ──────────────────────────────────────────────
const fakeDecision = (tier = 'medium') => ({ classification: { type: 'code', tier, complexity: 50, risk: 0 }, promptSnippet: 'x' });

test('recordQuality: ต้องมีงานก่อนหน้า, 👎 ยกระดับ 1→2 ขั้น (เพดาน 2), 👍 ล้างการยกระดับ', () => {
    quality._resetForTests();
    assert.equal(quality.recordQuality({ sessionId: 's-none', quality: 'bad' }), null, 'ไม่มีงานให้ผูก');
    router.noteOutcome({ sessionId: 's1', decision: fakeDecision(), steps: 5, durationMs: 30000, model: 'gemini-4-hydrogen-medium' });
    const r1 = quality.recordQuality({ sessionId: 's1', quality: 'bad', source: 'explicit' });
    assert.equal(r1.event, 'quality');
    assert.equal(r1.ref.model, 'gemini-4-hydrogen-medium');
    assert.equal(quality.getEscalation('s1'), 1);
    quality.recordQuality({ sessionId: 's1', quality: 'bad' });
    quality.recordQuality({ sessionId: 's1', quality: 'bad' });
    assert.equal(quality.getEscalation('s1'), 2);
    quality.recordQuality({ sessionId: 's1', quality: 'good' });
    assert.equal(quality.getEscalation('s1'), 0);
    // implicit หลังหมดเวลา 45 นาที → ไม่ผูก
    assert.equal(quality.recordQuality({ sessionId: 's1', quality: 'bad', source: 'implicit', now: Date.now() + quality.FEEDBACK_WINDOW_MS + 60000 }), null);
    // การยกระดับหมดอายุเอง
    quality.recordQuality({ sessionId: 's1', quality: 'bad' });
    assert.equal(quality.getEscalation('s1', Date.now() + quality.ESCALATION_TTL_MS + 1000), 0);
});

test('recordQuality: ให้คะแนนข้อความเก่า (refTs) → เรียนรู้ แต่ไม่ยกระดับห้อง', () => {
    quality._resetForTests();
    const old = Date.now() - 20 * 60 * 1000;
    fs.appendFileSync(process.env.AI_ROUTER_OUTCOMES_FILE, JSON.stringify({ ts: new Date(old).toISOString(), sessionId: 's-old', model: 'claude-code-opus-high', ok: true, predicted: { tier: 'high' } }) + '\n');
    router.noteOutcome({ sessionId: 's-old', decision: fakeDecision(), steps: 3, durationMs: 20000, model: 'gemini-4-hydrogen-medium' });
    const rec = quality.recordQuality({ sessionId: 's-old', quality: 'bad', refTs: old + 5000 });
    assert.equal(rec.ref.model, 'claude-code-opus-high');
    assert.equal(quality.getEscalation('s-old'), 0);
});

test('qualityStats/penaltyFor: ตระกูลที่ล้ม/👎 เกิน 15% (n≥6) ถูกหักคะแนน · ไม่แยก effort', () => {
    quality._resetForTests();
    fs.writeFileSync(process.env.AI_ROUTER_OUTCOMES_FILE, '');
    const now = Date.now();
    const lines = [];
    for (let i = 0; i < 8; i++) lines.push({ ts: new Date(now - i * 1000).toISOString(), sessionId: `q${i}`, model: i % 2 ? 'gemini-4-neon-high' : 'gemini-4-neon-xhigh', ok: i >= 3, predicted: { tier: 'high' } });
    for (let i = 0; i < 8; i++) lines.push({ ts: new Date(now - i * 1000).toISOString(), sessionId: `h${i}`, model: 'gemini-4-hydrogen-medium', ok: true, predicted: { tier: 'medium' } });
    lines.push({ event: 'quality', ts: new Date(now).toISOString(), sessionId: 'q9', quality: 'bad', ref: { model: 'gemini-4-neon-high' } });
    fs.writeFileSync(process.env.AI_ROUTER_OUTCOMES_FILE, lines.map((l) => JSON.stringify(l)).join('\n') + '\n');
    const st = quality.qualityStats(now);
    assert.equal(st.families['gemini-4-neon'].runs, 8);
    assert.equal(st.families['gemini-4-neon'].badRate, 0.5);          // (3 ล้ม + 1 👎) / 8
    assert.equal(quality.penaltyFor('gemini-4-neon-medium'), 11);       // 30 × (0.5 − 0.15)
    assert.equal(quality.penaltyFor('gemini-4-hydrogen-high'), 0);
    assert.equal(quality.penaltyFor('unknown-model'), 0);
});

// ── ③ ต้นทุนจาก audit ────────────────────────────────────────────────────────
test('estimateCostPct: เทียบ token ใหม่กับงานทีม (ข้อมูลน้อย → ค่าเริ่มต้น)', () => {
    quality._resetForTests();
    assert.equal(quality.estimateCostPct('team', { teamRefPct: 25 }), 25);
    assert.equal(quality.estimateCostPct('orchestrator', { teamRefPct: 25 }), 20);   // ยังไม่มี audit
    const runs = path.join(process.env.AUDIT_DIR, 'runs');
    fs.mkdirSync(runs, { recursive: true });
    const row = (model, fresh) => JSON.stringify({ source: 'chat', model, tokenUsage: { inputTokens: fresh, outputTokens: 0 } });
    const lines = [];
    for (let i = 0; i < 6; i++) lines.push(row('cross-team', 400000), row('gemini-pro-orchestrator', 200000), row('gemini-4-hydrogen-medium', 8000));
    fs.writeFileSync(path.join(runs, '2026-11.jsonl'), lines.join('\n') + '\n');
    quality._resetForTests();
    assert.equal(quality.estimateCostPct('orchestrator', { teamRefPct: 25 }), 12.5);
    assert.equal(quality.estimateCostPct('single', { teamRefPct: 25 }), 0.5);
    assert.equal(quality.estimateCostPct('review', { teamRefPct: 25 }), 8, 'โหมดที่ยังไม่มีข้อมูลใช้ค่าเริ่มต้น');
});

// ── ④ เดี่ยว + ตรวจ ───────────────────────────────────────────────────────────
const cand = (over) => ({ budget: { mode: 'normal', windows: [] }, remainingPct: 80, score: 50, ...over });
const opus = cand({ engine: 'claude-code', family: 'claude-code-opus', model: 'claude-code-opus-xhigh', effort: 'xhigh', account: 'claude-pro', accountLabel: 'Claude Pro', label: 'Claude Code · Opus (XHigh)' });
const hyd = cand({ engine: 'agy', family: 'gemini-hydrogen', model: 'gemini-4-hydrogen-high', effort: 'high', account: 'g1', accountLabel: 'Google#1', label: 'Gemini 4 Hydrogen (High)' });

test('planSoloReview: เปิดเฉพาะงานโค้ดยากในแชท · ผู้ตรวจ Claude ใช้ effort medium/high · ผู้ลงมือถอยลง 1 ขั้น', async () => {
    router.resetConfig();
    const cls = { type: 'code', tier: 'high', complexity: 70, risk: 20 };
    const rp = await router.planSoloReview(cls, [hyd, opus], {}, 'chat', {});
    assert.equal(rp.enabled, true);
    assert.equal(rp.reviewers[0].family, 'claude-code-opus', 'Opus เป็นผู้ตรวจลำดับแรก');
    assert.equal(rp.reviewers[0].model, 'claude-code-opus-medium');
    assert.equal(rp.executorTier, 'medium');
    assert.deepEqual(rp.reworkCandidates.map((c) => c.model), ['gemini-4-hydrogen-high', 'claude-code-opus-xhigh'], 'รอบแก้ไขใช้ผู้สมัครระดับเต็ม');
    const rpX = await router.planSoloReview({ ...cls, tier: 'xhigh', complexity: 88 }, [hyd, opus], {}, 'chat', {});
    assert.equal(rpX.reviewers[0].model, 'claude-code-opus-high');
    assert.equal(rpX.executorTier, 'high');

    assert.equal((await router.planSoloReview({ ...cls, type: 'analysis' }, [hyd, opus], {}, 'chat', {})).enabled, false);
    assert.equal((await router.planSoloReview({ ...cls, tier: 'medium' }, [hyd, opus], {}, 'chat', {})).enabled, false);
    assert.equal((await router.planSoloReview({ ...cls, complexity: 55 }, [hyd, opus], {}, 'chat', {})).enabled, false);
    assert.equal((await router.planSoloReview(cls, [hyd, opus], {}, 'cron', {})).enabled, false);
    assert.equal((await router.planSoloReview(cls, [hyd, opus], { single: true }, 'chat', {})).enabled, false);
    // ยกระดับแล้ว / ผู้ใช้ระบุระดับเอง → ไม่ถอยผู้ลงมือ
    assert.equal((await router.planSoloReview(cls, [hyd, opus], { escalated: 1 }, 'chat', {})).executorTier, 'high');
    // ผู้ตรวจโควตาวิกฤตทั้งหมด → ปิด
    const critOpus = { ...opus, budget: { mode: 'critical', windows: [] }, remainingPct: 6 };
    const critHyd = { ...hyd, budget: { mode: 'critical', windows: [] }, remainingPct: 6 };
    assert.equal((await router.planSoloReview(cls, [critHyd, critOpus], {}, 'chat', {})).enabled, false);
    // ปิดในตั้งค่า
    router.updateConfig({ soloReviewEnabled: false });
    assert.equal((await router.planSoloReview(cls, [hyd, opus], {}, 'chat', {})).enabled, false);
    router.resetConfig();
});

test('parseSoloVerdict: PASS พร้อมข้อสังเกต / REWORK พร้อม issues', () => {
    const pass = ct.parseSoloVerdict('[[VERDICT:PASS]]\n- โค้ดถูกต้อง');
    assert.equal(pass.verdict, 'pass');
    assert.equal(pass.notes, '- โค้ดถูกต้อง');
    const rw = ct.parseSoloVerdict('[[VERDICT:REWORK]]\n```json\n{"issues":["ลืม import fs"],"fix_instructions":"เพิ่ม require(\'fs\') ใน a.js"}\n```');
    assert.equal(rw.verdict, 'rework');
    assert.deepEqual(rw.issues, ['ลืม import fs']);
    assert.match(rw.fixInstructions, /require/);
    assert.equal(ct.parseSoloVerdict('[[VERDICT:REWORK]] ไม่มี json', { allowRework: true }).verdict, 'pass', 'REWORK ที่ไม่บอกปัญหา = ผ่าน');
    assert.equal(ct.parseSoloVerdict('[[VERDICT:REWORK]]\n```json\n{"issues":["x"]}\n```', { allowRework: false }).verdict, 'pass');
});

test('runSoloReview: ส่งพรอมต์ read-only ให้ผู้ตรวจ พร้อมไฟล์ที่แก้ และคืนผลตรวจ', async () => {
    const seen = [];
    const runner = async (c, o) => {
        seen.push({ model: c.model, readOnly: o.readOnly, prompt: o.prompt });
        return { ok: true, output: '[[VERDICT:REWORK]]\n```json\n{"issues":["บั๊ก"],"fix_instructions":"แก้"}\n```', stepsCount: 2, durationMs: 1000, usage: { inputTokens: 10, outputTokens: 5 } };
    };
    const decision = { reviewPlan: { enabled: true, reviewers: [{ ...opus, model: 'claude-code-opus-medium' }] } };
    const h = ct.runSoloReview({
        decision, prompt: 'แก้บั๊ก', cwd: tmp, executorLabel: 'Hydrogen', executorOutput: 'แก้แล้ว',
        changedFiles: [{ path: '/x/a.js', action: 'modify', deltaBytes: 12 }], _deps: { runner }
    });
    const rv = await h.promise;
    assert.equal(rv.ok, true);
    assert.equal(rv.verdict, 'rework');
    assert.equal(seen.length, 1);
    assert.equal(seen[0].readOnly, true);
    assert.match(seen[0].prompt, /\/x\/a\.js/);
    assert.match(seen[0].prompt, /ห้ามแก้ไฟล์/);
});

test('runSoloReview: ไม่มีผู้ตรวจ → error ไม่ throw', async () => {
    const rv = await ct.runSoloReview({ decision: { reviewPlan: { reviewers: [] } }, prompt: 'x', cwd: tmp }).promise;
    assert.equal(rv.ok, false);
});

// ── ⑤ ทีม: ตรวจโควตาซ้ำก่อนรอบแก้ไข ─────────────────────────────────────────
test('ทีมข้ามค่าย: โควตา Worker ต่ำกลางงาน → งดรอบแก้ไข ให้ Reviewer สรุปรอบเดียว', async () => {
    const calls = [];
    // runner ได้ rolePrefix ไม่ได้ stageName → แยกบทบาทจาก prefix
    const stageOf = (o) => (/Architect/.test(o.rolePrefix) ? 'architect' : /Reviewer/.test(o.rolePrefix) ? 'reviewer' : /Worker\[r\d/.test(o.rolePrefix) ? 'rework' : 'worker');
    const runner = async (c, o) => {
        const stage = stageOf(o);
        calls.push(stage);
        if (stage === 'architect') {
            return { ok: true, output: '```json\n{"direct_answer":false,"summary":"s","acceptance_criteria":["a"],"tasks":[{"id":"t1","title":"ทำ","model":"hydrogen","access":"write","files":[],"depends_on":[],"instructions":"ทำ"}]}\n```', stepsCount: 1, durationMs: 10 };
        }
        if (stage === 'reviewer') {
            const final = /Final Review|รอบตรวจสุดท้าย/.test(o.prompt);
            return { ok: true, output: final ? '[[VERDICT:PASS]]\nสรุป' : '[[VERDICT:REWORK]]\n```json\n{"issues":["x"],"rework_tasks":[{"id":"r1","title":"แก้","model":"hydrogen","access":"write","files":[],"depends_on":[],"instructions":"แก้"}]}\n```', stepsCount: 1, durationMs: 10 };
        }
        return { ok: true, output: 'เสร็จ', stepsCount: 3, durationMs: 10 };
    };
    const decision = {
        classification: { type: 'code', tier: 'xhigh', complexity: 90 },
        overrides: {},
        teamPlan: {
            enabled: true, reason: 'test', architects: [opus], reviewers: [opus],
            workerAccounts: [{ account: 'g1', accountLabel: 'Google#1', remainingPct: 80 }],
            maxParallelWorkers: 1, maxWorkers: 3, maxReworkRounds: 1, minWorkerQuotaPct: 20, reviewMode: 'full', explore: false
        }
    };
    let out = '';
    const done = await new Promise((resolve) => {
        ct.runCrossTeamPipeline({
            decision, prompt: 'งาน', mode: 'exec', cwd: tmp, job: { output: '' },
            onChunk: (t, p) => { if (t === 'stdout') out += p; },
            onDone: (code, err, meta) => resolve({ code, err, meta }),
            _deps: { runner, buildWorkersFn: async () => [hyd], workerQuotaFn: async () => ({ ok: false, bestPct: 9 }) }
        });
    });
    assert.equal(done.code, 0, String(done.err));
    assert.match(out, /🪫/);
    assert.deepEqual(calls.filter((s) => s === 'rework'), [], 'ต้องไม่มีรอบแก้ไข');
    assert.equal(calls.filter((s) => s === 'reviewer').length, 1);
    assert.equal(calls.filter((s) => s === 'worker').length, 1);
});

test('ทีมข้ามค่าย (กลุ่มควบคุม): โควตาพอ → มีรอบแก้ไขตามที่ Reviewer สั่ง', async () => {
    const calls = [];
    // runner ได้ rolePrefix ไม่ได้ stageName → แยกบทบาทจาก prefix
    const stageOf = (o) => (/Architect/.test(o.rolePrefix) ? 'architect' : /Reviewer/.test(o.rolePrefix) ? 'reviewer' : /Worker\[r\d/.test(o.rolePrefix) ? 'rework' : 'worker');
    const runner = async (c, o) => {
        const stage = stageOf(o);
        calls.push(stage);
        if (stage === 'architect') {
            return { ok: true, output: '```json\n{"direct_answer":false,"summary":"s","acceptance_criteria":["a"],"tasks":[{"id":"t1","title":"ทำ","model":"hydrogen","access":"write","files":[],"depends_on":[],"instructions":"ทำ"}]}\n```', stepsCount: 1, durationMs: 10 };
        }
        if (stage === 'reviewer') {
            const final = /Final Review|รอบตรวจสุดท้าย/.test(o.prompt);
            return { ok: true, output: final ? '[[VERDICT:PASS]]\nสรุป' : '[[VERDICT:REWORK]]\n```json\n{"issues":["x"],"rework_tasks":[{"id":"r1","title":"แก้","model":"hydrogen","access":"write","files":[],"depends_on":[],"instructions":"แก้"}]}\n```', stepsCount: 1, durationMs: 10 };
        }
        return { ok: true, output: 'เสร็จ', stepsCount: 3, durationMs: 10 };
    };
    const decision = {
        classification: { type: 'code', tier: 'xhigh', complexity: 90 },
        overrides: {},
        teamPlan: {
            enabled: true, reason: 'test', architects: [opus], reviewers: [opus],
            workerAccounts: [{ account: 'g1', accountLabel: 'Google#1', remainingPct: 80 }],
            maxParallelWorkers: 1, maxWorkers: 3, maxReworkRounds: 1, minWorkerQuotaPct: 20, reviewMode: 'full', explore: false
        }
    };
    let out = '';
    const done = await new Promise((resolve) => {
        ct.runCrossTeamPipeline({
            decision, prompt: 'งาน', mode: 'exec', cwd: tmp, job: { output: '' },
            onChunk: (t, p) => { if (t === 'stdout') out += p; },
            onDone: (code, err, meta) => resolve({ code, err, meta }),
            _deps: { runner, buildWorkersFn: async () => [hyd], workerQuotaFn: async () => ({ ok: true, bestPct: 70 }) }
        });
    });
    assert.equal(done.code, 0, String(done.err));
    assert.doesNotMatch(out, /🪫/);
    assert.equal(calls.filter((s) => s === 'rework').length, 1);
    assert.equal(calls.filter((s) => s === 'reviewer').length, 2);
});

// ── ⑥ routeTask: ข้อความยืนยัน + ยกระดับจากคำบ่น ──────────────────────────────
test('routeTask: "ยังไม่ได้" หลังงานก่อนหน้า → บันทึก 👎 อัตโนมัติ และยกระดับงานนี้ +1', async () => {
    quality._resetForTests();
    router.resetConfig();
    router.noteOutcome({ sessionId: 'esc-1', decision: fakeDecision('low'), steps: 4, durationMs: 20000, model: 'claude-code-sonnet-low' });
    const d = await router.routeTask({ prompt: 'ok ยังไม่ได้', source: 'chat', sessionId: 'esc-1' });
    assert.equal(d.overrides.escalated, 1);
    assert.equal(d.classification.tier, 'medium');
    assert.equal(d.classification.escalatedFrom, 'low');
    const rows = fs.readFileSync(process.env.AI_ROUTER_OUTCOMES_FILE, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
    assert.ok(rows.some((r) => r.event === 'quality' && r.sessionId === 'esc-1' && r.source === 'implicit' && r.quality === 'bad'));
    // ปิดการเรียนรู้ → ไม่ยกระดับ
    quality._resetForTests();
    router.updateConfig({ qualityLearning: false });
    router.noteOutcome({ sessionId: 'esc-2', decision: fakeDecision('low'), steps: 4, durationMs: 20000, model: 'x' });
    const d2 = await router.routeTask({ prompt: 'ok ยังไม่ได้', source: 'chat', sessionId: 'esc-2' });
    assert.equal(d2.overrides.escalated, undefined);
    router.resetConfig();
});

test('noteOutcome: บันทึกโหมด (single/solo-review/team) และผลตรวจ', () => {
    const e = router.noteOutcome({ sessionId: 'm1', decision: fakeDecision('high'), steps: 9, durationMs: 60000, model: 'gemini-4-hydrogen-medium', mode: 'solo-review', review: { verdict: 'pass' } });
    assert.equal(e.mode, 'solo-review');
    assert.equal(e.review.verdict, 'pass');
    assert.equal(router.noteOutcome({ sessionId: 'm2', decision: fakeDecision(), team: true }).mode, 'team');
});

// ── ⑦ Verify Gate: syntax พัง → ส่ง Worker แก้ก่อนเรียก Reviewer ─────────────
test('ทีมข้ามค่าย: Verify Gate จับ syntax พัง → Worker แก้ก่อน แล้ว Reviewer ได้รายงาน gate', async () => {
    const ws = fs.mkdtempSync(path.join(tmp, 'gate-ws-'));
    const target = path.join(ws, 'app.js');
    fs.writeFileSync(target, 'module.exports = 1;\n');
    const calls = [];
    let reviewerPrompt = '';
    const stageOf = (o) => (/Architect/.test(o.rolePrefix) ? 'architect' : /Reviewer/.test(o.rolePrefix) ? 'reviewer' : /Worker\[gate/.test(o.rolePrefix) ? 'gate-rework' : 'worker');
    const runner = async (c, o) => {
        const stage = stageOf(o);
        calls.push(stage);
        if (stage === 'architect') {
            return { ok: true, output: '```json\n' + JSON.stringify({ direct_answer: false, summary: 's', acceptance_criteria: ['a'], tasks: [{ id: 't1', title: 'ทำ', model: 'hydrogen', access: 'write', files: [target], depends_on: [], instructions: 'ทำ' }] }) + '\n```', stepsCount: 1, durationMs: 10 };
        }
        if (stage === 'worker') {
            fs.writeFileSync(target, 'module.exports = function (\n');
            fs.writeFileSync(target + '.bak-test', 'backup');
            return { ok: true, output: 'เสร็จ', stepsCount: 3, durationMs: 10 };
        }
        if (stage === 'gate-rework') {
            assert.match(o.prompt, /node --check/);
            fs.writeFileSync(target, 'module.exports = 2;\n');
            return { ok: true, output: 'แก้แล้ว', stepsCount: 2, durationMs: 10 };
        }
        reviewerPrompt = o.prompt;
        return { ok: true, output: '[[VERDICT:PASS]]\nสรุป', stepsCount: 1, durationMs: 10 };
    };
    const decision = {
        classification: { type: 'code', tier: 'xhigh', complexity: 90 },
        overrides: {},
        teamPlan: {
            enabled: true, reason: 'test', architects: [opus], reviewers: [opus],
            workerAccounts: [{ account: 'g1', accountLabel: 'Google#1', remainingPct: 80 }],
            maxParallelWorkers: 1, maxWorkers: 3, maxReworkRounds: 0, minWorkerQuotaPct: 20, reviewMode: 'full', explore: false
        }
    };
    let out = '';
    const done = await new Promise((resolve) => {
        ct.runCrossTeamPipeline({
            decision, prompt: 'งาน', mode: 'exec', cwd: ws, job: { output: '' },
            onChunk: (t, p) => { if (t === 'stdout') out += p; },
            onDone: (code, err, meta) => resolve({ code, err, meta }),
            _deps: { runner, buildWorkersFn: async () => [hyd], workerQuotaFn: async () => ({ ok: true, bestPct: 70 }) }
        });
    });
    assert.equal(done.code, 0, String(done.err));
    assert.deepEqual(calls, ['architect', 'worker', 'gate-rework', 'reviewer']);
    assert.match(out, /Verify Gate\*\* — ไม่ผ่าน 1 จุด/);
    assert.match(out, /Verify Gate \(หลังแก้\)\*\* — ผ่าน/);
    assert.match(reviewerPrompt, /Verify Gate: PASS/);
    assert.equal(fs.existsSync(target + '.bak-test'), false, 'ไฟล์ .bak ที่สร้างระหว่างงานต้องถูกย้ายออก');
});

// ── ⑧ เฟส 3: หลักฐานของ Reviewer + สุ่มรันซ้ำ + คำตอบสะอาด ─────────────────────
test('ทีมข้ามค่าย: Reviewer แนบหลักฐาน → ระบบสุ่มรันซ้ำ แสดงสรุป และตัดหลักฐานออกจากคำตอบ', async () => {
    const ws = fs.mkdtempSync(path.join(tmp, 'evidence-ws-'));
    const target = path.join(ws, 'app.js');
    fs.writeFileSync(target, 'module.exports = 1;\n');
    const stageOf = (o) => (/Architect/.test(o.rolePrefix) ? 'architect' : /Reviewer/.test(o.rolePrefix) ? 'reviewer' : 'worker');
    let reviewerPrompt = '';
    const runner = async (c, o) => {
        const stage = stageOf(o);
        if (stage === 'architect') {
            return { ok: true, output: '```json\n' + JSON.stringify({ direct_answer: false, summary: 's', acceptance_criteria: ['a'], tasks: [{ id: 't1', title: 'ทำ', model: 'hydrogen', access: 'write', files: [target], targets: [{ file: target, symbol: 'x' }], depends_on: [], instructions: 'ทำ', verify_cmd: `node --check ${target}` }] }) + '\n```', stepsCount: 1, durationMs: 10 };
        }
        if (stage === 'worker') {
            fs.writeFileSync(target, 'module.exports = 2;\n');
            return { ok: true, output: `Scope: ทำ\nResult: แก้ app.js\nFiles changed: app.js\nVerify: node --check → ok\nIssues: ไม่มี`, stepsCount: 2, durationMs: 10 };
        }
        reviewerPrompt = o.prompt;
        return { ok: true, output: `กำลังตรวจอยู่ค่ะ…[[VERDICT:PASS]]\n<evidence>\n### Check: syntax\nCommand: \`node --check ${target}\`\nOutput: (no output)\nResult: PASS\n### Probe: require แล้วได้ค่า 2\nCommand: \`grep -c "exports = 2" ${target}\`\nOutput: 1\nResult: PASS\n</evidence>\nบังยีคะ เสร็จแล้วค่ะ`, stepsCount: 1, durationMs: 10 };
    };
    const decision = {
        classification: { type: 'code', tier: 'xhigh', complexity: 90 }, overrides: {},
        teamPlan: { enabled: true, reason: 'test', architects: [opus], reviewers: [opus], workerAccounts: [{ account: 'g1', accountLabel: 'Google#1', remainingPct: 80 }], maxParallelWorkers: 1, maxWorkers: 3, maxReworkRounds: 0, minWorkerQuotaPct: 20, reviewMode: 'full', explore: false }
    };
    let out = '';
    const done = await new Promise((resolve) => {
        ct.runCrossTeamPipeline({
            decision, prompt: 'งาน', mode: 'exec', cwd: ws, job: { output: '' },
            onChunk: (t, p) => { if (t === 'stdout') out += p; },
            onDone: (code, err, meta) => resolve({ code, err, meta }),
            _deps: { runner, buildWorkersFn: async () => [hyd], workerQuotaFn: async () => ({ ok: true, bestPct: 70 }) }
        });
    });
    assert.equal(done.code, 0, String(done.err));
    assert.match(reviewerPrompt, /<evidence>/);
    assert.match(reviewerPrompt, /Verify: node --check → ok/, 'reviewer sees the compact worker report');
    assert.match(out, /📦 \*\*Handoff\*\* — ระบุจุดแก้ 1\/1 ข้อ · มีคำสั่งตรวจ 1\/1 ข้อ/);
    assert.match(out, /🧾 \*\*หลักฐานการตรวจ\*\* — รันจริง 2 เช็ก · probe 1 · สุ่มรันซ้ำตรงกับรายงาน ✅/);
    assert.match(out, /---\n\nบังยีคะ เสร็จแล้วค่ะ$/);
    assert.doesNotMatch(out, /กำลังตรวจอยู่ค่ะ|<evidence>/);
});

// ── ⑨ เฟส 4: Verifier (Hydrogen) เก็บหลักฐาน → Advisor (Opus ไม่มีเครื่องมือ) ตัดสิน ─────────
test('ทีมข้ามค่าย (advisor): Verifier รันตรวจ → Advisor สั่งแก้ → Worker ได้ issues → รอบสองผ่าน', async () => {
    const ws = fs.mkdtempSync(path.join(tmp, 'advisor-ws-'));
    const target = path.join(ws, 'app.js');
    fs.writeFileSync(target, 'module.exports = 1;\n');
    const calls = [];
    const opts = {};
    const stageOf = (o) => (/Architect/.test(o.rolePrefix) ? 'architect' : /Advisor/.test(o.rolePrefix) ? 'advisor' : /Verifier/.test(o.rolePrefix) ? 'verifier' : /Worker\[r\d/.test(o.rolePrefix) ? 'rework' : 'worker');
    const evidence = (n) => `<evidence>\n### Check: syntax\nCommand: \`node --check ${target}\`\nOutput: (no output)\nResult: PASS\n### Probe: ค่าใหม่\nCommand: \`grep -c "exports = ${n}" ${target}\`\nOutput: 1\nResult: PASS\n</evidence>\nFindings:\n- ${n === 2 ? 'ค่ายังไม่ใช่ 3 ตามเกณฑ์' : 'ไม่พบปัญหา'}\nSuggested: ${n === 2 ? 'REWORK' : 'PASS'}`;
    const runner = async (c, o) => {
        const stage = stageOf(o);
        calls.push(stage);
        opts[stage] = o;
        if (stage === 'architect') {
            return { ok: true, output: '```json\n' + JSON.stringify({ direct_answer: false, summary: 's', acceptance_criteria: ['exports เท่ากับ 3'], tasks: [{ id: 't1', title: 'ทำ', model: 'hydrogen', access: 'write', files: [target], depends_on: [], instructions: 'ทำ', verify_cmd: `node --check ${target}` }] }) + '\n```', stepsCount: 1, durationMs: 10 };
        }
        if (stage === 'worker') { fs.writeFileSync(target, 'module.exports = 2;\n'); return { ok: true, output: 'Scope: s\nResult: =2\nFiles changed: app.js\nVerify: ok\nIssues: ไม่มี', stepsCount: 2, durationMs: 10 }; }
        if (stage === 'rework') { assert.match(o.prompt, /ค่ายังไม่ใช่ 3/); fs.writeFileSync(target, 'module.exports = 3;\n'); return { ok: true, output: 'Scope: s\nResult: =3\nFiles changed: app.js\nVerify: ok\nIssues: ไม่มี', stepsCount: 2, durationMs: 10 }; }
        if (stage === 'verifier') return { ok: true, output: evidence(fs.readFileSync(target, 'utf8').includes('3') ? 3 : 2), stepsCount: 4, durationMs: 10 };
        // advisor
        if (/Findings ของ Verifier ===\n- ค่ายังไม่ใช่ 3/.test(o.prompt)) {
            return { ok: true, output: '[[VERDICT:REWORK]]\n```json\n{"issues":["ค่ายังไม่ใช่ 3 ตามเกณฑ์"],"rework_tasks":[{"id":"r1","title":"แก้เป็น 3","model":"hydrogen","access":"write","files":["' + target + '"],"depends_on":[],"instructions":"เปลี่ยนเป็น 3"}]}\n```', stepsCount: 1, durationMs: 10 };
        }
        return { ok: true, output: '[[VERDICT:PASS]]\nบังยีคะ เรียบร้อยแล้วค่ะ', stepsCount: 1, durationMs: 10 };
    };
    const decision = {
        classification: { type: 'code', tier: 'xhigh', complexity: 90 }, overrides: {},
        teamPlan: { enabled: true, reason: 'test', architects: [opus], reviewers: [opus], workerAccounts: [{ account: 'g1', accountLabel: 'Google#1', remainingPct: 80 }], maxParallelWorkers: 1, maxWorkers: 3, maxReworkRounds: 1, minWorkerQuotaPct: 20, reviewMode: 'advisor', explore: false }
    };
    let out = '';
    const done = await new Promise((resolve) => {
        ct.runCrossTeamPipeline({
            decision, prompt: 'งาน', mode: 'exec', cwd: ws, job: { output: '' },
            onChunk: (t, p) => { if (t === 'stdout') out += p; },
            onDone: (code, err, meta) => resolve({ code, err, meta }),
            _deps: { runner, buildWorkersFn: async () => [hyd], workerQuotaFn: async () => ({ ok: true, bestPct: 70 }) }
        });
    });
    assert.equal(done.code, 0, String(done.err));
    assert.deepEqual(calls, ['architect', 'worker', 'verifier', 'advisor', 'rework', 'verifier', 'advisor']);
    assert.equal(opts.advisor.noTools, true, 'advisor runs without tools');
    assert.equal(opts.verifier.readOnly, true);
    assert.match(opts.advisor.prompt, /=== หลักฐานจาก Verifier ===/);
    assert.doesNotMatch(opts.advisor.prompt, /<evidence>/, 'advisor gets the compact evidence, not the raw block');
    assert.match(out, /🧪 \*\*Verifier .*\*\* — รันตรวจ 2 เช็ก · probe 1/);
    assert.match(out, /🧾 \*\*หลักฐานการตรวจ\*\* — รันจริง 2 เช็ก/);
    assert.match(out, /บังยีคะ เรียบร้อยแล้วค่ะ$/);
    assert.equal(fs.readFileSync(target, 'utf8'), 'module.exports = 3;\n');
});

test('ทีมข้ามค่าย (advisor): Verifier ล้ม → ใช้ Reviewer แบบเต็มแทน', async () => {
    const ws = fs.mkdtempSync(path.join(tmp, 'advisor-fb-'));
    const calls = [];
    const stageOf = (o) => (/Architect/.test(o.rolePrefix) ? 'architect' : /Advisor/.test(o.rolePrefix) ? 'advisor' : /Verifier/.test(o.rolePrefix) ? 'verifier' : /Reviewer/.test(o.rolePrefix) ? 'reviewer' : 'worker');
    const runner = async (c, o) => {
        const stage = stageOf(o);
        calls.push(stage);
        if (stage === 'architect') return { ok: true, output: '```json\n{"direct_answer":false,"summary":"s","acceptance_criteria":["a"],"tasks":[{"id":"t1","title":"ทำ","model":"hydrogen","access":"write","files":[],"depends_on":[],"instructions":"ทำ"}]}\n```', stepsCount: 1, durationMs: 10 };
        if (stage === 'verifier') return { ok: false, error: 'quota', output: '', stepsCount: 0, durationMs: 10 };
        if (stage === 'reviewer') return { ok: true, output: '[[VERDICT:PASS]]\nตรวจแบบเต็มแล้วค่ะ', stepsCount: 1, durationMs: 10 };
        return { ok: true, output: 'เสร็จ', stepsCount: 1, durationMs: 10 };
    };
    const decision = {
        classification: { type: 'code', tier: 'xhigh', complexity: 90 }, overrides: {},
        teamPlan: { enabled: true, reason: 'test', architects: [opus], reviewers: [opus], workerAccounts: [{ account: 'g1', accountLabel: 'Google#1', remainingPct: 80 }], maxParallelWorkers: 1, maxWorkers: 3, maxReworkRounds: 0, minWorkerQuotaPct: 20, reviewMode: 'advisor', explore: false }
    };
    let out = '';
    const done = await new Promise((resolve) => {
        ct.runCrossTeamPipeline({
            decision, prompt: 'งาน', mode: 'exec', cwd: ws, job: { output: '' },
            onChunk: (t, p) => { if (t === 'stdout') out += p; },
            onDone: (code, err, meta) => resolve({ code, err, meta }),
            _deps: { runner, buildWorkersFn: async () => [hyd], workerQuotaFn: async () => ({ ok: true, bestPct: 70 }) }
        });
    });
    assert.equal(done.code, 0, String(done.err));
    assert.ok(calls.includes('verifier') && calls.includes('reviewer') && !calls.includes('advisor'), calls.join(','));
    assert.match(out, /Verifier ทำงานไม่สำเร็จ/);
    assert.match(out, /ตรวจแบบเต็มแล้วค่ะ$/);
});

// ── ⑩ เฟส 5: Explorer (Hydrogen) สำรวจก่อน → Architect วางแผนจากรายงาน + แผนที่โค้ด ─────────
test('ทีมข้ามค่าย (explore): Explorer สำรวจ → Architect ได้รายงานและแผนที่โค้ดที่ชี้ช่วงบรรทัด', async () => {
    const ws = fs.mkdtempSync(path.join(tmp, 'explore-ws-'));
    const target = path.join(ws, 'app.js');
    fs.writeFileSync(target, 'function loadUser(id) {\n  return id;\n}\nmodule.exports = { loadUser };\n');
    const calls = [];
    let archPrompt = '';
    let expOpts = null;
    const stageOf = (o) => (/Explorer/.test(o.rolePrefix) ? 'explorer' : /Architect/.test(o.rolePrefix) ? 'architect' : /Advisor/.test(o.rolePrefix) ? 'advisor' : /Verifier/.test(o.rolePrefix) ? 'verifier' : /Reviewer/.test(o.rolePrefix) ? 'reviewer' : 'worker');
    const runner = async (c, o) => {
        const stage = stageOf(o);
        calls.push(stage);
        if (stage === 'explorer') { expOpts = o; return { ok: true, output: `Files:\n- ${target}#loadUser — คืนค่าผู้ใช้\n- /nope/missing.js#x — ไม่มีจริง\nReuse:\n- ไม่มี\nConventions:\n- node --check\nRisks:\n- ไม่มี\nUnknowns:\n- ไม่มี`, stepsCount: 3, durationMs: 10 }; }
        if (stage === 'architect') {
            archPrompt = o.prompt;
            return { ok: true, output: '```json\n' + JSON.stringify({ direct_answer: true, answer: 'ตอบเลยค่ะ', tasks: [] }) + '\n```', stepsCount: 1, durationMs: 10 };
        }
        return { ok: true, output: '[[VERDICT:PASS]]\nok', stepsCount: 1, durationMs: 10 };
    };
    const decision = {
        classification: { type: 'code', tier: 'xhigh', complexity: 90 }, overrides: {},
        teamPlan: { enabled: true, reason: 'test', architects: [opus], reviewers: [opus], workerAccounts: [{ account: 'g1', accountLabel: 'Google#1', remainingPct: 80 }], maxParallelWorkers: 1, maxWorkers: 3, maxReworkRounds: 0, minWorkerQuotaPct: 20 }
    };
    let out = '';
    const done = await new Promise((resolve) => {
        ct.runCrossTeamPipeline({
            decision, prompt: 'งาน', mode: 'exec', cwd: ws, job: { output: '' },
            onChunk: (t, p) => { if (t === 'stdout') out += p; },
            onDone: (code, err, meta) => resolve({ code, err, meta }),
            _deps: { runner, buildWorkersFn: async () => [hyd], workerQuotaFn: async () => ({ ok: true, bestPct: 70 }) }
        });
    });
    assert.equal(done.code, 0, String(done.err));
    assert.deepEqual(calls.slice(0, 2), ['explorer', 'architect']);
    assert.equal(expOpts.readOnly, true);
    assert.match(out, /🔭 \*\*Explorer .*\*\* — พบ 1 ไฟล์ · 1 จุดสำคัญ/);
    assert.match(archPrompt, /รายงานสำรวจจาก 🔭 Explorer/);
    assert.match(archPrompt, /ห้ามสำรวจซ้ำทั้งโปรเจกต์/);
    assert.match(archPrompt, new RegExp(`app\\.js:1-3 \`loadUser\``), 'architect gets resolved line ranges');
});

test('ทีมข้ามค่าย (explore): Explorer ล้ม → Architect สำรวจเองตามเดิม', async () => {
    const ws = fs.mkdtempSync(path.join(tmp, 'explore-fb-'));
    let archPrompt = '';
    const runner = async (c, o) => {
        if (/Explorer/.test(o.rolePrefix)) return { ok: false, error: 'quota', output: '', stepsCount: 0, durationMs: 10 };
        if (/Architect/.test(o.rolePrefix)) { archPrompt = o.prompt; return { ok: true, output: '```json\n{"direct_answer":true,"answer":"ok","tasks":[]}\n```', stepsCount: 1, durationMs: 10 }; }
        return { ok: true, output: 'x', stepsCount: 1, durationMs: 10 };
    };
    const decision = {
        classification: { type: 'code', tier: 'xhigh', complexity: 90 }, overrides: {},
        teamPlan: { enabled: true, reason: 'test', architects: [opus], reviewers: [opus], workerAccounts: [{ account: 'g1', accountLabel: 'Google#1', remainingPct: 80 }], maxParallelWorkers: 1, maxWorkers: 3, maxReworkRounds: 0, minWorkerQuotaPct: 20 }
    };
    let out = '';
    const done = await new Promise((resolve) => {
        ct.runCrossTeamPipeline({
            decision, prompt: 'งาน', mode: 'exec', cwd: ws, job: { output: '' },
            onChunk: (t, p) => { if (t === 'stdout') out += p; },
            onDone: (code, err, meta) => resolve({ code, err, meta }),
            _deps: { runner, buildWorkersFn: async () => [hyd], workerQuotaFn: async () => ({ ok: true, bestPct: 70 }) }
        });
    });
    assert.equal(done.code, 0, String(done.err));
    assert.match(out, /Explorer ทำงานไม่สำเร็จ/);
    assert.doesNotMatch(archPrompt, /รายงานสำรวจจาก/);
});
