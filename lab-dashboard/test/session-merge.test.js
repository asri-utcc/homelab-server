'use strict';
// saveHistory ต้องไม่ให้เบราว์เซอร์ที่สตรีมขาดกลางทาง (dashboard restart) ส่งคำตอบครึ่งเดียวมาทับฉบับเต็ม
// รันใน child process ที่ HOME ชี้ไป temp dir เพื่อไม่แตะประวัติแชทจริงใน ~/.gemini
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const SCRIPT = `
const gm = require(${JSON.stringify(path.join(__dirname, '..', 'gemini-manager'))});
const full = '> 🧠 Auto [Cross-Team] header '.repeat(5) + '\\n\\n> 🔁 Reviewer rework\\n\\n---\\n\\nคำตอบสรุปฉบับสมบูรณ์';
(async () => {
  const r = gm.createSession(); const sid = (r.session || r).id;
  const out = {};
  await gm.saveHistory([{ role: 'user', content: 'q' }, { role: 'assistant', content: full, durationMs: 5 }], sid);
  await gm.saveHistory([{ role: 'assistant', content: 'greeting' }, { role: 'user', content: 'q' }, { role: 'assistant', content: full.slice(0, 160), durationMs: 99 }], sid);
  let h = await gm.loadHistory(sid);
  out.keptFull = h[2].content === full;
  out.keptDuration = h[2].durationMs;
  await gm.saveHistory([{ role: 'user', content: 'q' }, { role: 'assistant', content: 'สั้น' }], sid);
  h = await gm.loadHistory(sid);
  out.shortApplied = h[1].content === 'สั้น';
  process.stdout.write('RESULT' + JSON.stringify(out));
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
`;

test('saveHistory keeps the full server answer when the client sends a truncated copy', () => {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), 'session-merge-'));
    fs.mkdirSync(path.join(home, '.gemini', 'sessions'), { recursive: true });
    try {
        const stdout = execFileSync(process.execPath, ['-e', SCRIPT], { env: { ...process.env, HOME: home }, encoding: 'utf8', timeout: 60000 });
        const res = JSON.parse(stdout.slice(stdout.lastIndexOf('RESULT') + 6));
        assert.equal(res.keptFull, true);
        assert.equal(res.keptDuration, 5);
        assert.equal(res.shortApplied, true, 'unrelated new content must still be saved');
    } finally {
        fs.rmSync(home, { recursive: true, force: true });
    }
});
