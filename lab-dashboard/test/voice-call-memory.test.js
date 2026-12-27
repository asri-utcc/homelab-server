'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createVoiceCallLog } = require('../voice-call-log');
const { createVoiceCallMemory, heuristicSummary } = require('../voice-call-memory');

const mkdir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'vcmem-'));

async function seed(log) {
  await log.append({ session: 'a1', mode: 'lite', role: 'user', text: 'ตั้งปลุกตีห้าพรุ่งนี้' });
  await log.append({ session: 'a1', mode: 'lite', role: 'tool', tool: 'schedule_call', args: { time_hhmm: '05:00' }, result: { ok: true }, text: 'เรียกเครื่องมือ schedule_call' });
  await log.append({ session: 'a1', mode: 'lite', role: 'model', text: 'ตั้งปลุกตีห้าแล้ว' });
}

test('summarizes idle calls only, writes json + markdown, injects digest', async () => {
  const dir = mkdir();
  let clock = Date.now();
  const log = createVoiceCallLog({ dir: path.join(dir, 't'), now: () => clock });
  await seed(log);
  const seen = [];
  const mem = createVoiceCallMemory({
    callLog: log, dir, now: () => clock,
    summarize: async (text) => { seen.push(text); return { title: 'ตั้งปลุก', summary: 'นายท่านสั่งตั้งปลุก 05:00', actions: ['schedule_call 05:00'], followUps: ['ยืนยันการปลุก'] }; },
  });
  assert.equal((await mem.summarizePending()).summarized, 0, 'still in call → not summarized');
  clock += 5 * 60 * 1000;
  const r = await mem.summarizePending();
  assert.equal(r.summarized, 1);
  assert.equal(r.ai, 1);
  assert.match(seen[0], /ตั้งปลุกตีห้า/);
  assert.match(seen[0], /schedule_call/);
  assert.equal((await mem.summarizePending()).summarized, 0, 'no re-summary without new turns');
  const md = fs.readFileSync(mem.mdFile, 'utf8');
  assert.match(md, /นายท่านสั่งตั้งปลุก 05:00/);
  assert.match(mem.recentDigest(), /ตั้งปลุก 05:00.*\[ค้าง: ยืนยันการปลุก\]/);
  assert.equal(mem.recentDigest({ excludeSession: 'a1' }), '');
  // new turns in same session → re-summarized
  await log.append({ session: 'a1', mode: 'lite', role: 'user', text: 'เปลี่ยนเป็นหกโมง' });
  clock += 5 * 60 * 1000;
  assert.equal((await mem.summarizePending()).summarized, 1);
  // a fresh instance reads persisted data
  const mem2 = createVoiceCallMemory({ callLog: log, dir, now: () => clock });
  assert.equal(mem2.list().length, 1);
});

test('falls back to heuristic when summarizer fails, recall finds quotes', async () => {
  const dir = mkdir();
  let clock = Date.now();
  const log = createVoiceCallLog({ dir: path.join(dir, 't'), now: () => clock });
  await seed(log);
  clock += 10 * 60 * 1000;
  const mem = createVoiceCallMemory({ callLog: log, dir, now: () => clock, summarize: async () => { throw new Error('boom'); } });
  const r = await mem.summarizePending();
  assert.equal(r.heuristic, 1);
  assert.match(mem.list()[0].summary, /ตั้งปลุกตีห้า/);
  const rc = await mem.recall({ query: 'ตีห้า' });
  assert.equal(rc.calls.length, 1);
  assert.ok(rc.quotes.some((q) => q.who === 'user' && /ตีห้า/.test(q.text)));
  assert.equal((await mem.recall({ query: 'ไม่มีเรื่องนี้แน่นอน' })).calls.length, 0);
});

test('heuristicSummary handles empty session', () => {
  assert.match(heuristicSummary([]).summary, /สายสั้น/);
});
