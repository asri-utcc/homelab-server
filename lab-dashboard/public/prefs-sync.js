/* ── Shared Homelab Preferences Sync (server-backed + localStorage cache) ──
 * Keeps voice/STT/TTS/sound/UI preferences persistent across:
 *   - Android app restarts & updates (even when localProxyUrl changes port)
 *   - Different origins/devices (ts.net, LAN, PWA, desktop)
 *   - Browser cache/storage clears
 *
 * Server (/api/gemini/prefs -> ~/.gemini/webui-prefs.json) is the source of truth.
 * localStorage is a 0ms instant cache updated optimistically on every write.
 */
(function () {
  'use strict';

  const ENDPOINT = '/api/gemini/prefs';
  const RESYNC_MIN_INTERVAL_MS = 30000;

  const SCHEMA = {
    stt_engine:         { field: 'sttEngine',    type: 'enum', allowed: ['webspeech', 'whisper'], def: 'webspeech' },
    core_auto_tts:      { field: 'autoTts',      type: 'bool01' },
    core_tts_mode:      { field: 'ttsMode',      type: 'enum', allowed: ['short', 'medium', 'long', 'full'], def: 'medium' },
    core_tts_voice:     { field: 'ttsVoice',     type: 'string' },
    core_tts_style:     { field: 'ttsStyle',     type: 'string' },
    ai_thinking_sound:  { field: 'thinkSound',   type: 'string' },
    homelab_sound_fx:   { field: 'soundFx',      type: 'bool01', mirror: 'gemini_sound_enabled' },
    core_hud_hidden:    { field: 'hudHidden',    type: 'bool01' },
    core_warp_fx:       { field: 'warpFx',       type: 'bool01' },
    core_default_cwd:   { field: 'defaultCwd',   type: 'string' },
    core_default_model: { field: 'defaultModel', type: 'string' },
  };

  const ALIASES = { gemini_sound_enabled: 'homelab_sound_fx' };
  const FIELD_TO_KEY = {};
  Object.keys(SCHEMA).forEach((k) => { FIELD_TO_KEY[SCHEMA[k].field] = k; });

  const listeners = new Set();
  const serverSnapshot = {};
  let pendingPatch = {};
  let flushTimer = null;
  let flushResolvers = [];
  let syncedOnce = false;
  let lastSyncAt = 0;
  let syncInFlight = null;

  function safeGet(k) {
    try { return localStorage.getItem(k); } catch (_) { return null; }
  }
  function safeSet(k, v) {
    try { localStorage.setItem(k, String(v)); } catch (_) {}
  }

  function normKey(key) {
    return ALIASES[key] || key;
  }

  function toServerValue(meta, raw) {
    if (meta.type === 'bool01') {
      if (typeof raw === 'boolean') return raw;
      return String(raw) === '1' || String(raw) === 'true';
    }
    if (meta.type === 'enum') {
      const v = String(raw || '').trim().toLowerCase();
      return meta.allowed.includes(v) ? v : null;
    }
    const s = String(raw == null ? '' : raw).trim();
    return s || null;
  }

  function toLocalString(meta, serverVal) {
    if (meta.type === 'bool01') return serverVal ? '1' : '0';
    return String(serverVal);
  }

  function emit(changed, source) {
    if (!changed || !Object.keys(changed).length) return;
    listeners.forEach((fn) => {
      try { fn(changed, source); } catch (err) { console.warn('[LabPrefs] listener error:', err); }
    });
  }

  function applyLocal(key, localStr, meta) {
    safeSet(key, localStr);
    if (meta && meta.mirror) safeSet(meta.mirror, localStr);
    if (key === 'core_tts_voice') safeSet('core_tts_v3_wahid', '1');
  }

  function flushPatch() {
    flushTimer = null;
    const patch = pendingPatch;
    const resolvers = flushResolvers;
    pendingPatch = {};
    flushResolvers = [];
    if (!Object.keys(patch).length) {
      resolvers.forEach((r) => r(null));
      return Promise.resolve(null);
    }
    return fetch(ENDPOINT, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      keepalive: true,
      body: JSON.stringify(patch),
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data && data.ok && data.prefs && typeof data.prefs === 'object') {
          Object.assign(serverSnapshot, data.prefs);
        }
        resolvers.forEach((r) => r(data));
        return data;
      })
      .catch((err) => {
        console.warn('[LabPrefs] sync save failed:', err && err.message ? err.message : err);
        resolvers.forEach((r) => r(null));
        return null;
      });
  }

  function queueServerPatch(patch) {
    Object.assign(pendingPatch, patch);
    return new Promise((resolve) => {
      flushResolvers.push(resolve);
      if (flushTimer) clearTimeout(flushTimer);
      flushTimer = setTimeout(flushPatch, 60);
    });
  }

  function setMany(map, opts) {
    const push = !(opts && opts.localOnly);
    const changed = {};
    const patch = {};
    Object.keys(map || {}).forEach((rawKey) => {
      const key = normKey(rawKey);
      const meta = SCHEMA[key];
      if (!meta) return;
      const srvVal = toServerValue(meta, map[rawKey]);
      if (srvVal === null) return;
      const localStr = toLocalString(meta, srvVal);
      applyLocal(key, localStr, meta);
      serverSnapshot[meta.field] = srvVal;
      changed[key] = localStr;
      if (push) patch[meta.field] = srvVal;
    });
    if (Object.keys(changed).length) emit(changed, 'local');
    if (push && Object.keys(patch).length) return queueServerPatch(patch);
    return Promise.resolve(null);
  }

  function set(key, value, opts) {
    const o = {};
    o[key] = value;
    return setMany(o, opts);
  }

  function get(rawKey, fallback) {
    const key = normKey(rawKey);
    const meta = SCHEMA[key];
    let val = safeGet(key);
    if (val === null && meta && meta.mirror) {
      val = safeGet(meta.mirror);
      if (val !== null) safeSet(key, val);
    }
    if (val !== null) {
      if (meta && meta.type === 'enum' && !meta.allowed.includes(String(val).trim().toLowerCase())) {
        return fallback !== undefined ? fallback : meta.def;
      }
      return val;
    }
    return fallback !== undefined ? fallback : (meta && meta.def !== undefined ? meta.def : null);
  }

  function sync(force) {
    const now = Date.now();
    if (syncInFlight) return syncInFlight;
    if (!force && syncedOnce && (now - lastSyncAt) < RESYNC_MIN_INTERVAL_MS) {
      return Promise.resolve(serverSnapshot);
    }
    lastSyncAt = now;
    syncInFlight = fetch(ENDPOINT, {
      method: 'GET',
      credentials: 'same-origin',
      cache: 'no-store',
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!data || !data.ok || !data.prefs || typeof data.prefs !== 'object') return null;
        const srv = data.prefs;
        const changed = {};
        const backfillPatch = {};

        Object.keys(SCHEMA).forEach((key) => {
          const meta = SCHEMA[key];
          const field = meta.field;
          // Do not overwrite a value the user just changed locally while this GET was in flight
          if (Object.prototype.hasOwnProperty.call(pendingPatch, field)) return;

          if (Object.prototype.hasOwnProperty.call(srv, field) && srv[field] !== undefined && srv[field] !== null) {
            const localStr = toLocalString(meta, srv[field]);
            const prev = safeGet(key);
            serverSnapshot[field] = srv[field];
            applyLocal(key, localStr, meta);
            if (prev !== localStr || !syncedOnce) {
              changed[key] = localStr;
            }
          } else {
            // One-time bootstrap: if server lacks this field yet, push existing local value up
            let existing = safeGet(key);
            if (existing === null && meta.mirror) existing = safeGet(meta.mirror);
            if (existing !== null) {
              const sv = toServerValue(meta, existing);
              if (sv !== null) {
                backfillPatch[field] = sv;
                serverSnapshot[field] = sv;
              }
            }
          }
        });

        syncedOnce = true;
        if (Object.keys(changed).length) emit(changed, 'server');
        if (Object.keys(backfillPatch).length) queueServerPatch(backfillPatch);
        return srv;
      })
      .catch((err) => {
        console.warn('[LabPrefs] initial sync failed:', err && err.message ? err.message : err);
        return null;
      })
      .finally(() => {
        syncInFlight = null;
      });
    return syncInFlight;
  }

  window.addEventListener('storage', (ev) => {
    if (!ev || !ev.key || ev.newValue === null) return;
    const key = normKey(ev.key);
    const meta = SCHEMA[key];
    if (!meta) return;
    const sv = toServerValue(meta, ev.newValue);
    if (sv !== null) serverSnapshot[meta.field] = sv;
    const changed = {};
    changed[key] = ev.newValue;
    emit(changed, 'storage');
  });

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') sync(false);
  });

  window.addEventListener('pagehide', () => {
    if (flushTimer) {
      clearTimeout(flushTimer);
      flushPatch();
    }
  });

  window.LabPrefs = {
    get,
    set,
    setMany,
    sync,
    onChange(fn) {
      if (typeof fn === 'function') listeners.add(fn);
      return () => listeners.delete(fn);
    },
    hasServerValue(rawKey) {
      const meta = SCHEMA[normKey(rawKey)];
      return !!(meta && Object.prototype.hasOwnProperty.call(serverSnapshot, meta.field));
    },
    getServerSnapshot() {
      return { ...serverSnapshot };
    },
    KEY_TO_FIELD: Object.fromEntries(Object.keys(SCHEMA).map((k) => [k, SCHEMA[k].field])),
    FIELD_TO_KEY: { ...FIELD_TO_KEY },
  };

  sync(true);
})();
