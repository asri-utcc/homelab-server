'use strict';
const test = require('node:test');
process.env.VOICE_CALL_PREFS_FILE = require('node:path').join(require('node:os').tmpdir(), 'vcprefs-test-' + process.pid + '.json');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createVoiceCallLog, bangkokDay } = require('../voice-call-log');

const mkdir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'vclog-'));

test('append + getSession + listSessions', async () => {
  const dir = mkdir();
  const log = createVoiceCallLog({ dir });
  await log.append({ session: 's1', mode: 'lite', role: 'user', text: 'ตั้งปลุก 6 โมง' });
  await log.append({ session: 's1', mode: 'lite', role: 'tool', tool: 'schedule_call', args: { time_hhmm: '06:00' }, result: { ok: true }, text: 'เรียกเครื่องมือ' });
  await log.append({ session: 's1', mode: 'lite', role: 'model', text: 'รับทราบขอรับ' });
  await log.append({ session: 's2', mode: 'live', role: 'user', text: 'สวัสดี' });
  assert.equal((await log.getSession('s1')).length, 3);
  const sessions = await log.listSessions();
  assert.equal(sessions.length, 2);
  const s1 = sessions.find((s) => s.session === 's1');
  assert.equal(s1.messages, 2);
  assert.equal(s1.tools, 1);
  assert.equal(s1.firstUser, 'ตั้งปลุก 6 โมง');
  assert.equal((await log.listSessions({ q: 'schedule_call' })).length, 1);
  assert.equal(fs.statSync(path.join(dir, `${bangkokDay()}.jsonl`)).mode & 0o777, 0o600);
});

test('empty text is ignored and data URIs are stripped', async () => {
  const log = createVoiceCallLog({ dir: mkdir() });
  assert.equal(await log.append({ session: 'x', role: 'user', text: '   ' }), false);
  await log.append({ session: 'x', role: 'tool', tool: 't', result: { img: 'data:image/png;base64,AAAA' }, text: 'x' });
  const [r] = await log.getSession('x');
  assert.match(r.result, /\[data-uri\]/);
  assert.doesNotMatch(r.result, /AAAA/);
});

test('purge removes files older than 90 days and keeps the rest', async () => {
  const dir = mkdir();
  const now = Date.parse('2026-12-21T05:00:00Z');
  const log = createVoiceCallLog({ dir, now: () => now });
  assert.equal(log.retentionDays, 90);
  for (const d of ['2026-09-01', '2026-09-21', '2026-09-22', '2026-12-21']) fs.writeFileSync(path.join(dir, `${d}.jsonl`), '{}\n');
  fs.writeFileSync(path.join(dir, 'notes.txt'), 'keep');
  const out = await log.purge();
  assert.equal(out.cutoff, '2026-09-22');
  assert.equal(out.removed, 2);
  assert.deepEqual(fs.readdirSync(dir).sort(), ['2026-09-22.jsonl', '2026-12-21.jsonl', 'notes.txt']);
});

test('append on a new day triggers an automatic purge', async () => {
  const dir = mkdir();
  fs.writeFileSync(path.join(dir, '2026-01-01.jsonl'), '{}\n');
  const log = createVoiceCallLog({ dir });
  await log.append({ session: 'a', role: 'user', text: 'hi' });
  await new Promise((r) => setTimeout(r, 100));
  assert.ok(!fs.existsSync(path.join(dir, '2026-01-01.jsonl')));
});
