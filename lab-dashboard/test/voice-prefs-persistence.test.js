'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');

const DASH_DIR = path.resolve(__dirname, '..');
const PREFS_SYNC_JS = fs.readFileSync(path.join(DASH_DIR, 'public', 'prefs-sync.js'), 'utf8');

function createPrefsSyncHarness({ initialLocal = {}, serverPrefs = {} } = {}) {
  const store = new Map(Object.entries(initialLocal));
  let remote = { ...serverPrefs };
  const calls = [];
  const winListeners = new Map();
  const docListeners = new Map();
  const timeouts = [];

  const localStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => { store.set(k, String(v)); },
    removeItem: (k) => { store.delete(k); },
  };

  const fetch = async (url, opts = {}) => {
    calls.push({ url, method: opts.method || 'GET', body: opts.body ? JSON.parse(opts.body) : null });
    if ((opts.method || 'GET') === 'GET') {
      return { ok: true, json: async () => ({ ok: true, prefs: { ...remote } }) };
    }
    remote = { ...remote, ...JSON.parse(opts.body || '{}'), updatedAt: Date.now() };
    return { ok: true, json: async () => ({ ok: true, prefs: { ...remote } }) };
  };

  const sandbox = {
    console,
    Date,
    Object,
    JSON,
    Promise,
    Set,
    String,
    Boolean,
    localStorage,
    fetch,
    setTimeout: (fn, ms) => {
      const id = timeouts.length + 1;
      timeouts.push({ id, fn, ms, cleared: false });
      return id;
    },
    clearTimeout: (id) => {
      const t = timeouts.find((x) => x.id === id);
      if (t) t.cleared = true;
    },
    document: {
      visibilityState: 'visible',
      addEventListener: (ev, fn) => docListeners.set(ev, fn),
    },
    addEventListener: (ev, fn) => winListeners.set(ev, fn),
  };
  sandbox.window = sandbox;
  vm.runInNewContext(PREFS_SYNC_JS, sandbox);

  const flushTimers = async () => {
    const pending = timeouts.filter((t) => !t.cleared);
    pending.forEach((t) => { t.cleared = true; });
    for (const t of pending) await t.fn();
    await new Promise((r) => setImmediate(r));
  };

  return {
    LabPrefs: sandbox.LabPrefs,
    store,
    calls,
    getRemote: () => ({ ...remote }),
    flushTimers,
  };
}

test('LabPrefs restores stt_engine=webspeech and all voice settings when localStorage is wiped', async () => {
  const h = createPrefsSyncHarness({
    initialLocal: {}, // simulates Android app restart on new ephemeral port
    serverPrefs: {
      defaultModel: 'auto',
      sttEngine: 'webspeech',
      autoTts: true,
      ttsMode: 'short',
      ttsVoice: 'th-TH-NiwatNeural',
      ttsStyle: 'expressive',
      thinkSound: 'pulse',
      soundFx: false,
      hudHidden: true,
      defaultCwd: '/home/dev/projects',
    },
  });

  await new Promise((r) => setImmediate(r));
  assert.equal(h.store.get('stt_engine'), 'webspeech');
  assert.equal(h.store.get('core_auto_tts'), '1');
  assert.equal(h.store.get('core_tts_mode'), 'short');
  assert.equal(h.store.get('core_tts_voice'), 'th-TH-NiwatNeural');
  assert.equal(h.store.get('core_tts_v3_wahid'), '1', 'Must lock migration flag when server has a voice');
  assert.equal(h.store.get('core_tts_style'), 'expressive');
  assert.equal(h.store.get('ai_thinking_sound'), 'pulse');
  assert.equal(h.store.get('homelab_sound_fx'), '0');
  assert.equal(h.store.get('gemini_sound_enabled'), '0', 'Must mirror legacy sound key');
  assert.equal(h.store.get('core_hud_hidden'), '1');
  assert.equal(h.store.get('core_default_cwd'), '/home/dev/projects');
  assert.equal(h.LabPrefs.hasServerValue('core_tts_voice'), true);
});

test('LabPrefs persists user changes to server and mirrors sound key', async () => {
  const h = createPrefsSyncHarness({
    initialLocal: {},
    serverPrefs: { sttEngine: 'whisper' },
  });
  await new Promise((r) => setImmediate(r));
  assert.equal(h.store.get('stt_engine'), 'whisper');

  h.LabPrefs.set('stt_engine', 'webspeech');
  h.LabPrefs.set('gemini_sound_enabled', '0'); // legacy alias
  h.LabPrefs.set('core_tts_mode', 'full');
  h.LabPrefs.set('ai_thinking_sound', 'rain');
  await h.flushTimers();

  const remote = h.getRemote();
  assert.equal(remote.sttEngine, 'webspeech');
  assert.equal(remote.soundFx, false);
  assert.equal(remote.ttsMode, 'full');
  assert.equal(remote.thinkSound, 'rain');
  assert.equal(h.store.get('homelab_sound_fx'), '0');
  assert.equal(h.store.get('gemini_sound_enabled'), '0');
});

test('LabPrefs backfills local-only keys without overwriting existing server values', async () => {
  const h = createPrefsSyncHarness({
    initialLocal: {
      stt_engine: 'whisper',
      ai_thinking_sound: 'lofi',
    },
    serverPrefs: {
      sttEngine: 'webspeech', // server already has this -> server MUST win!
    },
  });
  await new Promise((r) => setImmediate(r));
  await h.flushTimers();

  assert.equal(h.store.get('stt_engine'), 'webspeech', 'Server value must win over stale localStorage');
  assert.equal(h.getRemote().sttEngine, 'webspeech');
  assert.equal(h.getRemote().thinkSound, 'lofi', 'Missing server field should be backfilled once');
});

test('LabPrefs defaults unset stt_engine to webspeech', async () => {
  const h = createPrefsSyncHarness({ initialLocal: {}, serverPrefs: {} });
  await new Promise((r) => setImmediate(r));
  assert.equal(h.LabPrefs.get('stt_engine'), 'webspeech');
});

test('voice-call-manager persists all AI Call voice prefs across restarts', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vc-prefs-test-'));
  const prefsFile = path.join(tmpDir, 'prefs.json');
  const prevEnv = process.env.VOICE_CALL_PREFS_FILE;
  process.env.VOICE_CALL_PREFS_FILE = prefsFile;

  const makeMockRes = () => {
    const out = { status: 0, body: null };
    return {
      out,
      writeHead: (s) => { out.status = s; },
      end: (b) => { out.body = b; },
    };
  };
  const sendJson = (res, status, obj) => { res.writeHead(status); res.end(obj); };
  const readJsonBody = async (req) => req._body || {};

  try {
    const { createVoiceCallManager } = require(path.join(DASH_DIR, 'voice-call-manager.js'));
    const mgr1 = createVoiceCallManager({ dataDir: tmpDir });

    // POST all voice prefs
    const rPost = makeMockRes();
    await mgr1.handle(
      {
        method: 'POST',
        _body: {
          liteBrain: 'agy:gemini-helium-low',
          mode: 'lite',
          liveModel: 'gemini-4-live',
          liveVoice: 'Charon',
          liteVoice: 'vachana:th_m_2',
          liteStt: 'webspeech',
          liteSpeed: 1.15,
          gate: true,
          captions: false,
        },
      },
      rPost,
      '/api/voice/prefs',
      new URL('http://localhost/api/voice/prefs'),
      { sendJson, readJsonBody }
    );
    assert.equal(rPost.out.status, 200);
    assert.equal(rPost.out.body.ok, true);
    assert.equal(rPost.out.body.prefs.liteStt, 'webspeech');
    assert.equal(rPost.out.body.prefs.liteSpeed, 1.15);
    assert.equal(rPost.out.body.prefs.gate, true);
    assert.equal(rPost.out.body.prefs.captions, false);

    // Reject invalid liteStt
    const rBad = makeMockRes();
    await mgr1.handle(
      { method: 'POST', _body: { liteStt: 'invalid-engine' } },
      rBad,
      '/api/voice/prefs',
      new URL('http://localhost/api/voice/prefs'),
      { sendJson, readJsonBody }
    );
    assert.equal(rBad.out.status, 400);

    // Create a fresh instance simulating server restart
    const mgr2 = createVoiceCallManager({ dataDir: tmpDir });
    const rGet = makeMockRes();
    await mgr2.handle(
      { method: 'GET' },
      rGet,
      '/api/voice/prefs',
      new URL('http://localhost/api/voice/prefs'),
      { sendJson, readJsonBody }
    );
    assert.equal(rGet.out.status, 200);
    assert.deepEqual(rGet.out.body.prefs, {
      liteBrain: 'agy:gemini-helium-low',
      mode: 'lite',
      liveModel: 'gemini-4-live',
      liveVoice: 'Charon',
      liteVoice: 'vachana:th_m_2',
      liteStt: 'webspeech',
      liteSpeed: 1.15,
      gate: true,
      captions: false,
    });
  } finally {
    if (prevEnv === undefined) delete process.env.VOICE_CALL_PREFS_FILE;
    else process.env.VOICE_CALL_PREFS_FILE = prevEnv;
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
