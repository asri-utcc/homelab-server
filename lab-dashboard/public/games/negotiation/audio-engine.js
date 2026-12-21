/* Tactical SFX Synthesizer + Male Butler TTS Voice Engine (/api/tts) */
(function (global) {
  'use strict';

  class TacticalAudioEngine {
    constructor() {
      this.ctx = null;
      this.sfxEnabled = true;
      this.voiceEnabled = true;
      this.voiceId = 'vachana:th_m_1';
      this.speed = 1.05;
      this.cache = new Map();
      this.currentAudio = null;
      this.playGen = 0;
      this.onSpeakingChange = null;
    }

    ensureCtx() {
      if (!this.sfxEnabled) return null;
      if (!this.ctx) {
        const AC = global.AudioContext || global.webkitAudioContext;
        if (AC) this.ctx = new AC();
      }
      if (this.ctx && this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      return this.ctx;
    }

    playSfx(kind) {
      const ctx = this.ensureCtx();
      if (!ctx) return;
      const now = ctx.currentTime;

      const tone = (freq, start, dur, type = 'sine', gain = 0.08, endFreq = null) => {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = type;
        osc.frequency.setValueAtTime(freq, now + start);
        if (endFreq) osc.frequency.exponentialRampToValueAtTime(endFreq, now + start + dur);
        g.gain.setValueAtTime(0.0001, now + start);
        g.gain.linearRampToValueAtTime(gain, now + start + 0.012);
        g.gain.exponentialRampToValueAtTime(0.0001, now + start + dur);
        osc.connect(g);
        g.connect(ctx.destination);
        osc.start(now + start);
        osc.stop(now + start + dur + 0.02);
      };

      if (kind === 'click') {
        tone(520, 0, 0.055, 'triangle', 0.06, 280);
      } else if (kind === 'projector') {
        tone(180, 0, 0.04, 'square', 0.03, 120);
        tone(340, 0.06, 0.07, 'triangle', 0.04, 480);
      } else if (kind === 'correct') {
        tone(523.25, 0, 0.14, 'triangle', 0.09);
        tone(659.25, 0.09, 0.16, 'triangle', 0.09);
        tone(783.99, 0.18, 0.28, 'sine', 0.1);
      } else if (kind === 'wrong') {
        tone(280, 0, 0.16, 'sawtooth', 0.055, 220);
        tone(210, 0.14, 0.24, 'triangle', 0.065, 165);
      } else if (kind === 'tick') {
        tone(880, 0, 0.04, 'sine', 0.045);
      } else if (kind === 'unlock') {
        tone(440, 0, 0.12, 'triangle', 0.08);
        tone(554.37, 0.1, 0.12, 'triangle', 0.08);
        tone(659.25, 0.2, 0.14, 'triangle', 0.08);
        tone(880, 0.32, 0.34, 'sine', 0.1);
      }
    }

    stopVoice() {
      this.playGen += 1;
      if (this.currentAudio) {
        try {
          this.currentAudio.pause();
          this.currentAudio.src = '';
        } catch (_) {}
        this.currentAudio = null;
      }
      if (global.speechSynthesis) {
        try { global.speechSynthesis.cancel(); } catch (_) {}
      }
      if (typeof this.onSpeakingChange === 'function') this.onSpeakingChange(false);
    }

    splitSegments(text) {
      const clean = String(text || '').replace(/\*\*|__|`/g, '').trim();
      if (!clean) return [];
      const raw = clean.split(/(?<=[.!?…\n])\s+|(?<=ครับ|ขอรับ)\s+/).filter(Boolean);
      const out = [];
      for (const piece of raw) {
        if (piece.length <= 160) {
          out.push(piece);
        } else {
          const words = piece.split(' ');
          let buf = '';
          for (const w of words) {
            if ((buf + ' ' + w).trim().length > 150 && buf) {
              out.push(buf.trim());
              buf = w;
            } else {
              buf = (buf ? buf + ' ' : '') + w;
            }
          }
          if (buf.trim()) out.push(buf.trim());
        }
      }
      return out;
    }

    async fetchTtsUrl(text) {
      const key = `${this.voiceId}|${this.speed}|${text}`;
      if (this.cache.has(key)) return this.cache.get(key);
      const res = await fetch('/api/tts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text, voice: this.voiceId, speed: this.speed })
      });
      if (!res.ok) throw new Error('TTS HTTP ' + res.status);
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      if (this.cache.size > 60) {
        const firstKey = this.cache.keys().next().value;
        const oldUrl = this.cache.get(firstKey);
        this.cache.delete(firstKey);
        try { URL.revokeObjectURL(oldUrl); } catch (_) {}
      }
      this.cache.set(key, url);
      return url;
    }

    prefetch(text) {
      if (!this.voiceEnabled || !text) return;
      const segs = this.splitSegments(text);
      if (segs[0]) this.fetchTtsUrl(segs[0]).catch(() => {});
    }

    speak(text, onEnded) {
      this.stopVoice();
      if (!this.voiceEnabled || !text) {
        if (typeof onEnded === 'function') onEnded();
        return;
      }
      const gen = this.playGen;
      const segs = this.splitSegments(text);
      if (!segs.length) {
        if (typeof onEnded === 'function') onEnded();
        return;
      }

      const playIndex = async (idx) => {
        if (gen !== this.playGen) return;
        if (idx >= segs.length) {
          if (typeof this.onSpeakingChange === 'function') this.onSpeakingChange(false);
          if (typeof onEnded === 'function') onEnded();
          return;
        }
        if (idx === 0 && typeof this.onSpeakingChange === 'function') {
          this.onSpeakingChange(true);
        }
        if (segs[idx + 1]) {
          this.fetchTtsUrl(segs[idx + 1]).catch(() => {});
        }
        try {
          const url = await this.fetchTtsUrl(segs[idx]);
          if (gen !== this.playGen) return;
          const audio = new Audio(url);
          this.currentAudio = audio;
          audio.onended = () => {
            if (gen === this.playGen) playIndex(idx + 1);
          };
          audio.onerror = () => {
            if (gen === this.playGen) playIndex(idx + 1);
          };
          await audio.play();
        } catch (_) {
          // Graceful fallback to browser speech synthesis if server TTS unavailable or autoplay blocked
          if (gen !== this.playGen) return;
          if (global.speechSynthesis && typeof SpeechSynthesisUtterance !== 'undefined') {
            try {
              const u = new SpeechSynthesisUtterance(segs[idx]);
              u.lang = 'th-TH';
              u.rate = 1.02;
              u.onend = () => { if (gen === this.playGen) playIndex(idx + 1); };
              u.onerror = () => {
                if (typeof this.onSpeakingChange === 'function') this.onSpeakingChange(false);
              };
              global.speechSynthesis.speak(u);
              return;
            } catch (_) {}
          }
          if (typeof this.onSpeakingChange === 'function') this.onSpeakingChange(false);
        }
      };

      playIndex(0);
    }
  }

  global.TacticalAudioEngine = TacticalAudioEngine;
})(window);
