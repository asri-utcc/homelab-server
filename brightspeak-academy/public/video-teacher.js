'use strict';

/**
 * BrightSpeak "Living Video" Teacher — real-video webcam loops instead of a still portrait.
 * - Every clip (listen / talk / celebrate / wave) was generated on Google Flow (Omni, Frames mode)
 *   with the SAME start and end frame, so each loops seamlessly and any clip can follow any other.
 * - Two stacked <video> players crossfade: at a clip's end into the next clip's start (same pose → invisible),
 *   and mid-clip when the teacher starts/stops talking (short blend).
 * - Clips are fetched whole into Blob URLs: instant switching, and iPad Safari plays them even though
 *   our static server has no HTTP Range support.
 * - Video is always muted; the voice stays Gemini Live / TTS.
 * - Optional variants (talk2, listen2, ...) share the anchor pose; loops alternate between them so a long
 *   class doesn't show the same nod every 8 s. Variants load after the core clips, never delaying start.
 */
window.BrightSpeakVideoTeacher = (function () {
  const FADE_MS = 280;
  const END_LEAD_SEC = FADE_MS / 1000 + 0.04;
  const STOP_TALK_HOLD_MS = 650;      // pauses between sentences shouldn't flip back to listening
  const LET_FINISH_SEC = 0.9;         // a clip this close to its (neutral) end just finishes first
  const CELEBRATE_COOLDOWN_MS = 7000;

  let manifest = null;
  let layer = null;
  let players = [];
  let activeIdx = 0;
  let clipUrls = {};
  let clipName = '';
  let oneShot = false;
  let speaking = false;
  let stopTalkTimer = null;
  let lastCelebrateAt = 0;
  let rafId = null;
  let switching = false;
  let starsObserver = null;
  let lastStars = null;

  function apiBase() {
    return window.location.pathname.startsWith('/brightspeak') ? '/brightspeak' : '';
  }

  function forcedOff() {
    try {
      return new URLSearchParams(window.location.search).get('teacher') === '2d' || window.BRIGHTSPEAK_VIDEO_TEACHER === false;
    } catch (_) {
      return false;
    }
  }

  async function loadManifest() {
    if (manifest) return manifest;
    try {
      const r = await fetch(`${apiBase()}/assets/teachers/video-loops/manifest.json?v=1`, { cache: 'no-store' });
      manifest = r.ok ? await r.json() : {};
    } catch (_) {
      manifest = {};
    }
    return manifest;
  }

  async function hasLoops(outfitId) {
    if (forcedOff()) return false;
    const m = await loadManifest();
    return Boolean(m[outfitId] && m[outfitId].clips && m[outfitId].clips.listen);
  }

  async function fetchBlobUrl(url) {
    const r = await fetch(url);
    if (!r.ok) throw new Error(`HTTP ${r.status} for ${url}`);
    return URL.createObjectURL(await r.blob());
  }

  function makePlayer() {
    const v = document.createElement('video');
    v.muted = true;
    v.defaultMuted = true;
    v.playsInline = true;
    v.setAttribute('playsinline', '');
    v.setAttribute('webkit-playsinline', '');
    v.setAttribute('muted', '');
    v.preload = 'auto';
    v.className = 'video-teacher-player';
    return v;
  }

  // Returns true when the outfit has video loops and the layer is playing.
  async function attach(stageEl, outfitId, opts = {}) {
    detach();
    if (!stageEl || !(await hasLoops(outfitId))) return false;
    const entry = manifest[outfitId];
    const base = apiBase();

    layer = document.createElement('div');
    layer.className = 'video-teacher-layer';
    if (entry.poster) layer.style.backgroundImage = `url('${base}${entry.poster}')`;
    players = [makePlayer(), makePlayer()];
    players.forEach((p) => layer.appendChild(p));
    stageEl.appendChild(layer);

    const myLayer = layer;
    const names = Object.keys(entry.clips);
    const core = names.filter((n) => !/\d$/.test(n));
    try {
      const urls = await Promise.all(core.map((n) => fetchBlobUrl(`${base}${entry.clips[n]}`)));
      if (layer !== myLayer) { urls.forEach((u) => URL.revokeObjectURL(u)); return false; }
      core.forEach((n, i) => { clipUrls[n] = urls[i]; });
    } catch (e) {
      console.warn('[VideoTeacher] clip load failed, using photo rig:', e.message);
      detach();
      return false;
    }

    activeIdx = 0;
    const first = opts.greet && clipUrls.wave ? 'wave' : 'listen';
    await startClip(players[0], first);
    players[0].classList.add('on');
    clipName = first;
    oneShot = first === 'wave';
    rafId = requestAnimationFrame(tick);

    // Variants are a bonus: fetch them in the background and skip any that fail.
    names.filter((n) => !core.includes(n)).forEach((n) => {
      fetchBlobUrl(`${base}${entry.clips[n]}`).then((u) => {
        if (layer === myLayer) clipUrls[n] = u; else URL.revokeObjectURL(u);
      }).catch(() => {});
    });
    return true;
  }

  async function startClip(player, name) {
    player.src = clipUrls[name];
    player.currentTime = 0;
    try {
      await player.play();
    } catch (_) {
      // Autoplay of muted inline video is allowed on iPad; if a browser still refuses,
      // retry on the next user tap.
      const retry = () => { player.play().catch(() => {}); document.removeEventListener('pointerdown', retry); };
      document.addEventListener('pointerdown', retry);
    }
  }

  function baseState() {
    return speaking && clipUrls.talk ? 'talk' : 'listen';
  }

  const stateOf = (name) => name.replace(/\d+$/, '');

  // Next clip for a state: prefer a variant other than the one just played.
  function pickClip(state) {
    const all = Object.keys(clipUrls).filter((n) => stateOf(n) === state);
    const others = all.filter((n) => n !== clipName);
    const pool = others.length ? others : all;
    return pool[Math.floor(Math.random() * pool.length)];
  }

  async function crossfadeTo(name, isOneShot = false) {
    if (!layer || !clipUrls[name] || switching) return;
    switching = true;
    const cur = players[activeIdx];
    const nextIdx = 1 - activeIdx;
    const next = players[nextIdx];
    await startClip(next, name);
    if (!layer) { switching = false; return; }
    next.classList.add('on');
    cur.classList.remove('on');
    activeIdx = nextIdx;
    clipName = name;
    oneShot = isOneShot;
    setTimeout(() => {
      if (players[activeIdx] !== cur) cur.pause();
      switching = false;
      syncBase(); // speaking may have changed during the fade
    }, FADE_MS + 40);
  }

  function tick() {
    if (!layer) return;
    rafId = requestAnimationFrame(tick);
    const cur = players[activeIdx];
    if (switching || !cur || !cur.duration || !isFinite(cur.duration)) return;
    if (cur.currentTime >= cur.duration - END_LEAD_SEC) {
      // Every clip ends on the shared anchor pose, so this boundary crossfade is seamless.
      crossfadeTo(pickClip(baseState()), false);
    }
  }

  function remainingSec() {
    const cur = players[activeIdx];
    return cur && cur.duration ? cur.duration - cur.currentTime : 0;
  }

  // Swap base loop (talk <-> listen) now, unless a one-shot is playing or the clip is about to end anyway.
  function syncBase() {
    if (!layer || oneShot) return;
    const want = baseState();
    if (want === stateOf(clipName) || remainingSec() < LET_FINISH_SEC) return;
    crossfadeTo(pickClip(want), false);
  }

  function setSpeaking(isSpk) {
    const spk = Boolean(isSpk);
    clearTimeout(stopTalkTimer);
    if (spk) {
      speaking = true;
      syncBase();
    } else if (speaking) {
      stopTalkTimer = setTimeout(() => { speaking = false; syncBase(); }, STOP_TALK_HOLD_MS);
    }
  }

  function playOneShot(name) {
    if (!layer || !clipUrls[name]) return false;
    if (oneShot && clipName === name) return false;
    crossfadeTo(name, true);
    return true;
  }

  function celebrate() {
    const now = Date.now();
    if (now - lastCelebrateAt < CELEBRATE_COOLDOWN_MS) return false;
    if (playOneShot('celebrate')) { lastCelebrateAt = now; return true; }
    return false;
  }

  function wave() {
    return playOneShot('wave');
  }

  function setEmotion(emotion) {
    if (emotion === 'excited' || emotion === 'surprised') celebrate();
  }

  // Celebrate whenever the star counter goes up (covers every scoring path in the classroom).
  function watchStars(el) {
    if (starsObserver) { starsObserver.disconnect(); starsObserver = null; }
    if (!el || typeof MutationObserver === 'undefined') return;
    lastStars = Number(el.textContent) || 0;
    starsObserver = new MutationObserver(() => {
      const n = Number(el.textContent) || 0;
      if (n > lastStars) celebrate();
      lastStars = n;
    });
    starsObserver.observe(el, { childList: true, characterData: true, subtree: true });
  }

  function detach() {
    if (rafId) { cancelAnimationFrame(rafId); rafId = null; }
    clearTimeout(stopTalkTimer);
    if (starsObserver) { starsObserver.disconnect(); starsObserver = null; }
    players.forEach((p) => { try { p.pause(); p.removeAttribute('src'); p.load(); } catch (_) {} });
    players = [];
    if (layer && layer.parentNode) layer.parentNode.removeChild(layer);
    layer = null;
    Object.values(clipUrls).forEach((u) => URL.revokeObjectURL(u));
    clipUrls = {};
    clipName = '';
    oneShot = false;
    speaking = false;
    switching = false;
  }

  return {
    hasLoops,
    attach,
    detach,
    setSpeaking,
    setEmotion,
    celebrate,
    wave,
    watchStars,
    isActive: () => Boolean(layer),
    currentClip: () => clipName
  };
})();
