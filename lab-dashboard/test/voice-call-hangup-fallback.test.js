'use strict';
process.env.VOICE_CALL_LOG_DIR = require('node:path').join(require('node:os').tmpdir(), 'vclog-test-' + process.pid);
process.env.VOICE_CALL_PREFS_FILE = require('node:path').join(require('node:os').tmpdir(), 'vcprefs-test-' + process.pid + '.json');
// Tests for the live-mode fallback hangup in public/call.js
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const SRC = fs.readFileSync(path.join(__dirname, '..', 'public', 'call.js'), 'utf8');
const start = SRC.indexOf('const LIVE_HANGUP_RE');
const end = SRC.indexOf('function clearPendingHangup');
assert.ok(start > 0 && end > start, 'fallback helpers present in call.js');
const ctx = {};
vm.createContext(ctx);
vm.runInContext(SRC.slice(start, end) + '\nthis.shouldFallbackHangup = shouldFallbackHangup;', ctx);
const should = (t) => ctx.shouldFallbackHangup(t);

test('real hangup commands trigger fallback', () => {
  for (const t of ['วางสายเลย', 'ตัดสายได้', 'ขอบคุณครับ วางสายนะ', 'โอเค ปิดสายได้เลย', 'hang up', 'please end the call', 'แค่นี้ก่อน จบการสนทนา']) {
    assert.equal(should(t), true, t);
  }
});

test('negation, complaints and fix-the-system sentences do not hang up', () => {
  for (const t of [
    'อย่าเพิ่งวางสาย', 'ไม่ต้องตัดสาย', 'ห้ามวางสาย', 'ยังไม่ตัดสาย',
    'ไปแก้ไขมาเลย มันทำงานไม่ได้เนี่ยมันไม่ยอมตัดสาย ผมบอกให้วางสายคุณก็ไม่ตัดสาย',
    'ทำไมไม่ตัดสาย', 'ตัดสายไม่ได้', 'ระบบตัดสายพัง', 'ปัญหาคือวางสายไม่ได้',
    'ช่วยแก้ระบบวางสายหน่อยที่มันมีปัญหามากๆ ตอนนี้', 'ตรวจโค้ดตัดสายให้หน่อย', "don't hang up",
    '', '   ', 'สวัสดีครับ วันนี้อากาศดี',
  ]) assert.equal(should(t), false, t);
});

test('streamed chunks: only the full accumulated turn text decides', () => {
  const chunks = ['วาง', 'สายเลย', ' เอ๊ย อย่าเพิ่ง', 'วางสาย'];
  let acc = ''; const partial = [];
  for (const c of chunks) { acc += c; partial.push(should(acc)); }
  // evaluated once on turnComplete with the full text → negated
  assert.equal(should(acc), false);
  // a clean multi-chunk command still passes at turn end
  assert.equal(should(['วาง', 'สาย', 'เลยครับ'].join('')), true);
});

test('call.js evaluates fallback only at turnComplete, not per transcription chunk', () => {
  const inputBlock = SRC.slice(SRC.indexOf('if (sc.inputTranscription'), SRC.indexOf('if (sc.modelTurn'));
  assert.ok(!/armLiveHangup|shouldFallbackHangup/.test(inputBlock), 'no arming inside inputTranscription chunk handler');
  const tc = SRC.slice(SRC.indexOf('if (sc.turnComplete)'));
  assert.ok(tc.indexOf('shouldFallbackHangup') > 0 && tc.indexOf('shouldFallbackHangup') < tc.indexOf('flushLiveTurnHistory()'),
    'fallback check happens before flushLiveTurnHistory clears the turn text');
  assert.match(tc.slice(0, tc.indexOf('flushLiveTurnHistory()')), /!st\.liveTurnHadOtherTool/);
});

test('other tool in same turn cancels/blocks fallback', () => {
  const tools = SRC.slice(SRC.indexOf('async function handleLiveTools'), SRC.indexOf('const toolLabel'));
  assert.match(tools, /c\.name !== 'hangup_call'\) \{ st\.liveTurnHadOtherTool = true; clearPendingHangup\(\); \}/);
  assert.match(SRC, /sc\.interrupted\) \{[^}]*st\.liveTurnHadOtherTool = false/);
});
