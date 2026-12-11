'use strict';
// คำสั่ง/ประวัติที่ระบุห้องที่ไม่มีอยู่ ต้องไม่ fallback ไป "ห้องล่าสุด" (ซึ่งมักเป็นแชทใหม่ที่เพิ่งเปิด)
// รันใน child process ที่ HOME ชี้ไป temp dir เพื่อไม่แตะประวัติแชทจริงใน ~/.gemini
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const SCRIPT = `
const gm = require(${JSON.stringify(path.join(__dirname, '..', 'gemini-manager'))});
(async () => {
  const a = gm.createSession(); const sidA = (a.session || a).id;
  const b = gm.createSession(); const sidB = (b.session || b).id;
  const out = {};
  try { await gm.enqueueTask({ sessionId: 'sess_deleted_room', prompt: 'คำสั่งห้องเก่า' }); out.enqueueRejected = false; }
  catch (_) { out.enqueueRejected = true; }
  out.queueTotal = gm.getQueue().length;
  await gm.saveHistory([{ role: 'user', content: 'ข้อความห้องเก่า' }], 'sess_deleted_room');
  out.newRoomEmpty = (await gm.loadHistory(sidB)).length === 0;
  out.otherRoomEmpty = (await gm.loadHistory(sidA)).length === 0;
  process.stdout.write('RESULT' + JSON.stringify(out));
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
`;

test('unknown sessionId never leaks queue items or history into the newest room', () => {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), 'session-cross-room-'));
    fs.mkdirSync(path.join(home, '.gemini', 'sessions'), { recursive: true });
    try {
        const stdout = execFileSync(process.execPath, ['-e', SCRIPT], { env: { ...process.env, HOME: home, GEMINI_NO_QUEUE_AUTORUN: '1' }, encoding: 'utf8', timeout: 60000 });
        const res = JSON.parse(stdout.slice(stdout.lastIndexOf('RESULT') + 6));
        assert.equal(res.enqueueRejected, true);
        assert.equal(res.queueTotal, 0);
        assert.equal(res.newRoomEmpty, true);
        assert.equal(res.otherRoomEmpty, true);
    } finally {
        fs.rmSync(home, { recursive: true, force: true });
    }
});
