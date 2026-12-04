'use strict';
// ปุ่ม "สรุปแล้วคุยต่อในแชทใหม่": สรุปแชทเดิม → ห้องใหม่มีสรุปเป็นข้อความแรก และสรุปถูกปักหมุดใน history bridge
// รันใน child process ที่ HOME ชี้ไป temp dir (ไม่แตะประวัติแชทจริง · ไม่เรียก AI)
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const SCRIPT = `
const gm = require(${JSON.stringify(path.join(__dirname, '..', 'gemini-manager'))});
(async () => {
  const out = {};
  const src = gm.createSession({ title: 'งานใหญ่', cwd: '/tmp', mode: 'exec' }).session;
  const msgs = [{ role: 'user', content: 'เป้าหมาย: ปรับราคา router' }];
  for (let i = 0; i < 60; i++) {
    msgs.push({ role: 'user', content: 'ขั้นที่ ' + i });
    msgs.push({ role: 'assistant', content: 'ผลขั้นที่ ' + i + ' ' + 'ก'.repeat(4000) });
  }
  await gm.saveHistory(msgs, src.id);

  // 1) transcript ไม่เกินงบ bytes ของ argv และยังมีเป้าหมายแรก + ข้อความล่าสุด
  const hist = await gm.loadHistory(src.id);
  const t = gm._buildHandoffTranscript(hist);
  out.tBytes = Buffer.byteLength(t, 'utf8');
  out.tHasLast = t.includes('ขั้นที่ 59');
  out.tHasGap = t.includes('ข้าม');

  // 2) ใช้ผลจากโมเดล (runner จำลอง)
  let calls = 0;
  const runner = async (acc) => { calls++; return acc.id === 'g1' ? null : '## 🎯 เป้าหมายหลัก\\n' + 'สรุป'.repeat(100); };
  const r = await gm.createHandoffSession(src.id, { runner, accounts: [{ id: 'g1' }, { id: 'g2' }] });
  out.ok = r.ok; out.engine = r.summaryEngine; out.calls = calls;
  out.title = r.session.title; out.cwd = r.session.cwd;
  const nh = await gm.loadHistory(r.session.id);
  out.firstIsHandoff = nh.length === 1 && nh[0].handoff === true && nh[0].content.includes('สรุปสรุป');

  // 3) bridge ปักหมุดสรุปแม้จะมีข้อความใหม่เกิน 14 ข้อความ และไม่ตัดที่ 3,500 ตัวอักษร
  const long = { role: 'assistant', handoff: true, content: 'S'.repeat(9000) };
  const later = Array.from({ length: 30 }, (_, i) => ({ role: i % 2 ? 'assistant' : 'user', content: 'm' + i }));
  const b = gm._formatSessionHistoryBridge([long, ...later]);
  out.bridgePinned = b.includes('S'.repeat(9000)) && b.includes('m29');
  out.bridgeOnlySummary = gm._formatSessionHistoryBridge([long]).includes('สรุปจากแชทก่อนหน้า');

  // 4) ไม่มีบัญชี/โมเดลล้ม → สรุปสำรองแบบไม่ใช้ AI
  const r2 = await gm.createHandoffSession(src.id, { runner: async () => null, accounts: [{ id: 'g1' }] });
  const nh2 = await gm.loadHistory(r2.session.id);
  out.fallback = r2.summaryEngine === 'fallback' && nh2[0].content.includes('ขั้นที่ 59') && nh2[0].content.includes('สรุปแบบย่อ');
  process.stdout.write('RESULT' + JSON.stringify(out));
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
`;

test('handoff: summarize old chat into a new session and pin the summary', () => {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), 'chat-handoff-'));
    fs.mkdirSync(path.join(home, '.gemini', 'sessions'), { recursive: true });
    try {
        const stdout = execFileSync(process.execPath, ['-e', SCRIPT], { env: { ...process.env, HOME: home }, encoding: 'utf8', timeout: 60000 });
        const res = JSON.parse(stdout.slice(stdout.lastIndexOf('RESULT') + 6));
        assert.ok(res.tBytes <= 110 * 1024, `transcript ${res.tBytes} bytes must fit one argv`);
        assert.equal(res.tHasLast, true);
        assert.equal(res.tHasGap, true);
        assert.equal(res.ok, true);
        assert.equal(res.engine, 'gemini-4-hydrogen-low');
        assert.equal(res.calls, 2, 'falls through to the next account when one fails');
        assert.equal(res.title, '↪️ งานใหญ่');
        assert.equal(res.cwd, '/tmp');
        assert.equal(res.firstIsHandoff, true);
        assert.equal(res.bridgePinned, true);
        assert.equal(res.bridgeOnlySummary, true);
        assert.equal(res.fallback, true);
    } finally {
        fs.rmSync(home, { recursive: true, force: true });
    }
});
