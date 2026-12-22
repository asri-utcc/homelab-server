'use strict';
process.env.VOICE_CALL_LOG_DIR = require('node:path').join(require('node:os').tmpdir(), 'vclog-test-' + process.pid);
// Unit & behavioral tests for AI Call Lite (Local / Free) mode in public/call.js
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const CALL_JS = fs.readFileSync(path.join(__dirname, '..', 'public', 'call.js'), 'utf8');

function createHarness({ userAgent = 'Mozilla/5.0 (Linux; Android 14) Chrome/130', withSR = true, prefs = {}, brainHandler = null } = {}) {
  const elements = new Map();
  const makeEl = (id, tag = 'div') => {
    const classes = new Set();
    const listeners = {};
    const el = {
      id, tagName: tag.toUpperCase(), textContent: '', innerHTML: '', value: '', checked: false,
      style: {}, dataset: {}, children: [], isConnected: true, width: 660, height: 660,
      classList: {
        add: (...c) => c.forEach((x) => classes.add(x)),
        remove: (...c) => c.forEach((x) => classes.delete(x)),
        toggle: (c, f) => (f === undefined ? (classes.has(c) ? (classes.delete(c), false) : (classes.add(c), true)) : (f ? (classes.add(c), true) : (classes.delete(c), false))),
        contains: (c) => classes.has(c),
      },
      addEventListener: (ev, fn) => { (listeners[ev] ||= []).push(fn); },
      dispatch: (ev, arg = {}) => (listeners[ev] || []).forEach((fn) => fn(arg)),
      querySelectorAll: () => [],
      appendChild: (c) => { el.children.push(c); return c; },
      remove: () => { el.isConnected = false; },
      focus: () => {},
      setAttribute: () => {},
      getContext: () => ({
        clearRect() {}, beginPath() {}, arc() {}, fill() {}, stroke() {}, drawImage() {},
        set fillStyle(_) {}, set strokeStyle(_) {}, set globalAlpha(_) {}, set lineWidth(_) {},
      }),
    };
    Object.defineProperty(el, 'firstChild', { get: () => el.children[0] });
    elements.set(id, el);
    return el;
  };

  for (const id of [
    'status', 'toast', 'captions', 'timer', 'costNow', 'latency', 'orb', 'cam', 'tasks',
    'modeSeg', 'btnCall', 'btnMute', 'btnCam', 'btnFlip', 'btnScreen', 'btnMore',
    'typebar', 'typeInput', 'sheet', 'scrim', 'btnSettings', 'optLiveModel', 'optLiveVoice',
    'optLiteModel', 'optLiteVoice', 'optLiteStt', 'optGate', 'optCaptions', 'costInfo',
  ]) makeEl(id);

  const storage = new Map();
  storage.set('aiCall.prefs.v1', JSON.stringify(Object.assign({ mode: 'lite', liteStt: 'auto', liteVoice: 'vachana:th_f_1' }, prefs)));

  const stats = {
    getUserMediaCalls: 0,
    audioCtxResumeCalls: 0,
    srInstances: [],
    mediaRecorders: [],
    audioInstances: [],
    fetchCalls: [],
    speechSynthCalls: [],
  };

  let fakeRms = 0;

  class FakeAudioContext {
    constructor() { this.state = 'suspended'; this.currentTime = 0; }
    async resume() { stats.audioCtxResumeCalls++; this.state = 'running'; }
    close() { this.state = 'closed'; }
    createMediaStreamSource() { return { connect() {} }; }
    createAnalyser() {
      return {
        fftSize: 512,
        connect() {},
        getByteTimeDomainData(buf) {
          // Fill with square wave corresponding to fakeRms
          const amp = Math.min(127, Math.round(fakeRms * 128));
          for (let i = 0; i < buf.length; i++) buf[i] = i % 2 === 0 ? 128 + amp : 128 - amp;
        },
      };
    }
  }

  class FakeSR {
    constructor() {
      this.lang = '';
      this.interimResults = false;
      this.continuous = false;
      this.maxAlternatives = 1;
      stats.srInstances.push(this);
    }
    start() {
      this.started = true;
      if (this.onstart) this.onstart();
    }
    stop() {
      this.stopped = true;
      if (this.onend) this.onend();
    }
    abort() {
      this.aborted = true;
    }
  }

  class FakeMediaRecorder {
    constructor(stream, opts) {
      this.stream = stream;
      this.mimeType = (opts && opts.mimeType) || 'audio/webm;codecs=opus';
      this.state = 'inactive';
      this.stopCalls = 0;
      stats.mediaRecorders.push(this);
    }
    static isTypeSupported(m) { return m === 'audio/webm;codecs=opus'; }
    start() {
      this.state = 'recording';
      if (this.ondataavailable) {
        this.ondataavailable({ data: new Blob([new Uint8Array(2400)], { type: this.mimeType }) });
      }
    }
    stop() {
      this.stopCalls++;
      if (this.state === 'inactive') throw new Error('InvalidStateError: already inactive');
      this.state = 'inactive';
      // Async onstop like real browsers
      setTimeout(() => { if (this.onstop) this.onstop(); }, 30);
    }
  }

  let failAudioPlay = false;
  class FakeAudio {
    constructor() {
      this.muted = false;
      this.src = '';
      this.paused = true;
      stats.audioInstances.push(this);
    }
    setAttribute() {}
    play() {
      this.paused = false;
      if (this.src.startsWith('data:audio/wav')) return Promise.resolve();
      if (failAudioPlay) return Promise.reject(new Error('NotAllowedError'));
      setTimeout(() => {
        // Real browsers fire pause before ended — must NOT break playback!
        if (!this.paused && this.onended) this.onended();
      }, 20);
      return Promise.resolve();
    }
    pause() {
      this.paused = true;
      if (this.onpause) this.onpause();
    }
  }

  const fakeFetch = async (url, opts = {}) => {
    stats.fetchCalls.push({ url, opts });
    if (url === '/api/voice/config') {
      return {
        ok: true, status: 200,
        json: async () => ({
          ok: true, hasKey: true, usdThb: 34,
          live: { models: ['gemini-4-live'], voices: ['Aoede'] },
          lite: { models: ['gemini-3.1-flash-lite'], ttsVoices: ['vachana:th_f_1', 'device'] },
          prices: { live: { textIn: 0.75, audioIn: 3, videoIn: 1, textOut: 4.5, audioOut: 12 } },
          usage: { today: { live: { calls: 0, minutes: 0, thb: 0 }, lite: { turns: 0, thb: 0 } }, month: { live: { calls: 0, minutes: 0, thb: 0 }, lite: { turns: 0, thb: 0 } } },
          tasks: [],
        }),
      };
    }
    if (url.startsWith('/api/voice/tasks')) {
      return { ok: true, status: 200, json: async () => ({ ok: true, tasks: [] }) };
    }
    if (url === '/api/tts') {
      return { ok: true, status: 200, blob: async () => new Blob([new Uint8Array(500)], { type: 'audio/mpeg' }) };
    }
    if (url.startsWith('/api/stt/transcribe')) {
      return { ok: true, status: 200, json: async () => ({ ok: true, text: 'เช็คค่าไฟหน่อย' }) };
    }
    if (url === '/api/voice/brain') {
      const body = JSON.parse(opts.body || '{}');
      const payload = brainHandler
        ? brainHandler(body)
        : { ok: true, model: 'gemini-3.1-flash-lite', reply: `รับทราบเรื่อง ${body.text} ค่ะ`, tools: [], costThb: 0.01 };
      return {
        ok: true, status: 200,
        json: async () => payload,
      };
    }
    return { ok: true, status: 200, json: async () => ({ ok: true }) };
  };

  const sandbox = {
    console, setTimeout, clearTimeout, setInterval, clearInterval,
    URL: { createObjectURL: () => 'blob:fake', revokeObjectURL: () => {} },
    Blob, Uint8Array, Int16Array, Float32Array, AbortController, URLSearchParams,
    performance: { now: () => Date.now() },
    requestAnimationFrame: () => {},
    getComputedStyle: () => ({ getPropertyValue: () => '#34d399' }),
    localStorage: {
      getItem: (k) => (storage.has(k) ? storage.get(k) : null),
      setItem: (k, v) => storage.set(k, String(v)),
    },
    location: { search: '', pathname: '/call', href: 'https://homelab.local/call' },
    history: { replaceState: () => {} },
    document: {
      hidden: false,
      body: makeEl('body', 'body'),
      getElementById: (id) => elements.get(id) || makeEl(id),
      createElement: (tag) => makeEl(`dyn_${Math.random()}`, tag),
      addEventListener: () => {},
    },
    navigator: {
      userAgent,
      mediaDevices: {
        getUserMedia: async () => {
          stats.getUserMediaCalls++;
          return { getAudioTracks: () => [{ enabled: true, stop() {} }], getTracks: () => [{ stop() {} }] };
        },
      },
    },
    AudioContext: FakeAudioContext,
    MediaRecorder: FakeMediaRecorder,
    Audio: FakeAudio,
    fetch: fakeFetch,
    SpeechSynthesisUtterance: class { constructor(text) { this.text = text; } },
    speechSynthesis: {
      getVoices: () => [{ lang: 'th-TH' }],
      cancel: () => {},
      speak: (u) => { stats.speechSynthCalls.push(u.text); setTimeout(() => u.onend && u.onend(), 10); },
    },
  };
  sandbox.window = sandbox;
  sandbox.addEventListener = () => {};
  sandbox.isSecureContext = true;
  if (withSR) sandbox.SpeechRecognition = FakeSR;

  vm.runInNewContext(CALL_JS, sandbox);

  return {
    elements,
    stats,
    setFakeRms: (v) => { fakeRms = v; },
    setFailAudioPlay: (v) => { failAudioPlay = v; },
    hangup: () => elements.get('btnCall').dispatch('click'),
    startCall: () => elements.get('btnCall').dispatch('click'),
  };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

test('Lite auto + Web Speech does NOT open getUserMedia (zero Android mic contention)', async () => {
  const h = createHarness({ withSR: true, prefs: { liteStt: 'auto' } });
  h.startCall();
  await sleep(480); // greeting audio (20ms) + 350ms echo cooldown
  assert.equal(h.stats.getUserMediaCalls, 0, 'Must NOT hold getUserMedia while using Web Speech');
  assert.ok(h.stats.srInstances.length >= 1, 'SpeechRecognition should have started');
  h.hangup();
});

test('Web Speech preserves interim transcript when Android cuts off before isFinal', async () => {
  const h = createHarness({ withSR: true, prefs: { liteStt: 'auto' } });
  h.startCall();
  await sleep(480);
  const sr = h.stats.srInstances.at(-1);
  assert.ok(sr, 'SR instance must exist');
  // Emit ONLY interim result (isFinal: false), then browser cuts off with onend
  sr.onresult({ results: [{ isFinal: false, 0: { transcript: 'เช็คสถานะเซิร์ฟเวอร์' } }] });
  sr.onend();
  await sleep(80);
  const brainCall = h.stats.fetchCalls.find((c) => c.url === '/api/voice/brain');
  assert.ok(brainCall, 'Interim speech must be sent to /api/voice/brain instead of dropped');
  assert.equal(JSON.parse(brainCall.opts.body).text, 'เช็คสถานะเซิร์ฟเวอร์');
  h.hangup();
});

test('Web Speech audio-capture error auto-falls back to Whisper Local VAD with AudioContext.resume()', async () => {
  const h = createHarness({ withSR: true, prefs: { liteStt: 'auto' } });
  h.startCall();
  await sleep(480);
  const sr = h.stats.srInstances.at(-1);
  sr.onerror({ error: 'audio-capture' });
  sr.onend();
  await sleep(120);
  assert.equal(h.stats.getUserMediaCalls, 1, 'Fallback should acquire mic for Whisper VAD');
  assert.equal(h.stats.audioCtxResumeCalls, 1, 'Fallback must resume suspended AudioContext');
  h.hangup();
});

test('Whisper VAD detects speech, stops MediaRecorder ONCE, transcribes, and calls brain', async () => {
  const h = createHarness({ withSR: false, prefs: { liteStt: 'whisper' } });
  h.startCall();
  await sleep(480);
  assert.equal(h.stats.audioCtxResumeCalls, 1, 'AudioContext must be resumed in whisper mode');

  // Simulate speaking for ~400ms
  h.setFakeRms(0.25);
  await sleep(420);
  assert.equal(h.stats.mediaRecorders.length, 1, 'MediaRecorder should start on voice');

  // Tap orb to commit immediately (also tests single-stop guard!)
  h.elements.get('orb').dispatch('click');
  h.elements.get('orb').dispatch('click'); // second tap must NOT double-stop
  await sleep(120);

  assert.equal(h.stats.mediaRecorders[0].stopCalls, 1, 'MediaRecorder.stop() must be called exactly once');
  const sttCall = h.stats.fetchCalls.find((c) => c.url.startsWith('/api/stt/transcribe'));
  assert.ok(sttCall, 'Should POST recorded audio to /api/stt/transcribe');
  const brainCall = h.stats.fetchCalls.find((c) => c.url === '/api/voice/brain');
  assert.ok(brainCall, 'Transcribed Whisper text should be sent to /api/voice/brain');
  assert.equal(JSON.parse(brainCall.opts.body).text, 'เช็คค่าไฟหน่อย');
  h.hangup();
});

test('playBlob falls back to device speechSynthesis if Audio.play() is rejected', async () => {
  const h = createHarness({ withSR: true, prefs: { liteStt: 'auto', liteVoice: 'vachana:th_f_1' } });
  h.setFailAudioPlay(true);
  h.startCall();
  await sleep(120);
  assert.ok(h.stats.speechSynthCalls.length >= 1, 'Must fall back to device TTS when Audio.play rejects');
  h.hangup();
});

test('3 rapid empty Web Speech cut-offs auto-switch to Whisper Local instead of infinite loop', async () => {
  const h = createHarness({ withSR: true, prefs: { liteStt: 'auto' } });
  h.startCall();
  await sleep(480);
  // Rapid cut-off #1
  h.stats.srInstances.at(-1).onend();
  await sleep(850); // backoff 750ms
  // Rapid cut-off #2
  h.stats.srInstances.at(-1).onend();
  await sleep(1200); // backoff 1100ms
  // Rapid cut-off #3 -> triggers Whisper Local fallback!
  h.stats.srInstances.at(-1).onend();
  await sleep(120);
  assert.equal(h.stats.getUserMediaCalls, 1, 'Must switch to Whisper Local after 3 rapid cut-offs');
  assert.equal(h.stats.audioCtxResumeCalls, 1, 'Must resume AudioContext for Whisper VAD');
  h.hangup();
});

test('hangup_call / brain hangup=true speaks farewell first, then ends call without reopening mic', async () => {
  const h = createHarness({
    withSR: true,
    prefs: { liteStt: 'auto' },
    brainHandler: () => ({
      ok: true,
      model: 'gemini-3.1-flash-lite',
      reply: 'รับทราบครับ นายท่าน บ่าวขอวางสายเลยนะขอรับ',
      tools: [{ name: 'hangup_call', args: { reason: 'นายท่านสั่งวางสาย' }, result: { ok: true, hangup: true } }],
      hangup: true,
      hangupReason: 'นายท่านสั่งวางสาย',
      costThb: 0.01,
    }),
  });
  h.startCall();
  await sleep(480);
  const srCountBefore = h.stats.srInstances.length;
  const sr = h.stats.srInstances.at(-1);
  sr.onresult({ results: [{ isFinal: true, 0: { transcript: 'วางสายเลยครับ' } }] });
  sr.onend();

  // Wait for brain + farewell audio (20ms) + hangup
  await sleep(250);
  const ttsCalls = h.stats.fetchCalls.filter((c) => c.url === '/api/tts');
  assert.ok(ttsCalls.some((c) => JSON.parse(c.opts.body).text.includes('ขอวางสาย')), 'Should play farewell TTS audio before hanging up');
  assert.equal(h.elements.get('body').classList.contains('in-call'), false, 'Call must end after farewell finishes');
  assert.match(h.elements.get('status').textContent, /วางสายแล้ว/);
  assert.equal(h.stats.srInstances.length, srCountBefore, 'Must NOT reopen SpeechRecognition after hangup');
});

test('brain picker change listener is bound once even after repeated hangups re-run loadConfig()', async () => {
  const h = createHarness({ withSR: true, prefs: { liteStt: 'auto' } });
  for (let i = 0; i < 2; i++) {
    h.startCall();
    await sleep(120);
    h.hangup();
    await sleep(120);
  }
  const configLoads = h.stats.fetchCalls.filter((c) => c.url === '/api/voice/config').length;
  assert.ok(configLoads >= 3, `loadConfig should have re-run after each hangup (got ${configLoads})`);
  h.elements.get('optLiteModel').value = 'gemini-3.1-flash-lite';
  h.elements.get('optLiteModel').dispatch('change');
  await sleep(20);
  const prefPosts = h.stats.fetchCalls.filter((c) => c.url === '/api/voice/prefs').length;
  assert.equal(prefPosts, 1, 'one brain change must POST /api/voice/prefs exactly once');
});
