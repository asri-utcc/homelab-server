// Procedural Web Audio Synthesizer for AAA RTS Sound Effects & Tactical Ambience

export class SoundEngine {
  constructor() {
    this.ctx = null;
    this.noiseBuffer = null;
    this.muted = false;
    this.volume = 0.45;
    this.lastPlayed = new Map();
    this.musicPlaying = false;
    this.musicTimer = null;
    this.musicStep = 0;
  }

  unlock() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this._buildNoiseBuffer();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
  }

  _buildNoiseBuffer() {
    const sr = this.ctx.sampleRate;
    const buf = this.ctx.createBuffer(1, sr * 2, sr);
    const data = buf.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    this.noiseBuffer = buf;
  }

  _canPlay(key, minGapMs = 55) {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return false;
    const now = performance.now();
    const prev = this.lastPlayed.get(key) || 0;
    if (now - prev < minGapMs) return false;
    this.lastPlayed.set(key, now);
    return true;
  }

  _out(pan = 0) {
    const g = this.ctx.createGain();
    g.gain.value = this.volume;
    if (typeof this.ctx.createStereoPanner === 'function') {
      const p = this.ctx.createStereoPanner();
      p.pan.value = Math.max(-0.85, Math.min(0.85, pan));
      g.connect(p);
      p.connect(this.ctx.destination);
    } else {
      g.connect(this.ctx.destination);
    }
    return g;
  }

  play(type, pan = 0) {
    if (!this._canPlay(type, type === 'bullet' ? 65 : 45)) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const out = this._out(pan);

    switch (type) {
      case 'ui_click': {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(620, now);
        osc.frequency.exponentialRampToValueAtTime(940, now + 0.045);
        g.gain.setValueAtTime(0.22, now);
        g.gain.exponentialRampToValueAtTime(0.001, now + 0.055);
        osc.connect(g); g.connect(out);
        osc.start(now); osc.stop(now + 0.06);
        break;
      }

      case 'order': {
        [520, 680].forEach((freq, i) => {
          const osc = ctx.createOscillator();
          const g = ctx.createGain();
          osc.type = 'sine';
          osc.frequency.setValueAtTime(freq, now + i * 0.05);
          g.gain.setValueAtTime(0.2, now + i * 0.05);
          g.gain.exponentialRampToValueAtTime(0.001, now + i * 0.05 + 0.08);
          osc.connect(g); g.connect(out);
          osc.start(now + i * 0.05); osc.stop(now + i * 0.05 + 0.09);
        });
        break;
      }

      case 'build': {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'square';
        osc.frequency.setValueAtTime(160, now);
        osc.frequency.exponentialRampToValueAtTime(95, now + 0.14);
        g.gain.setValueAtTime(0.26, now);
        g.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
        osc.connect(g); g.connect(out);
        osc.start(now); osc.stop(now + 0.17);
        break;
      }

      case 'coin': {
        [880, 1175].forEach((f, i) => {
          const osc = ctx.createOscillator();
          const g = ctx.createGain();
          osc.type = 'sine';
          osc.frequency.setValueAtTime(f, now + i * 0.06);
          g.gain.setValueAtTime(0.16, now + i * 0.06);
          g.gain.exponentialRampToValueAtTime(0.001, now + i * 0.06 + 0.15);
          osc.connect(g); g.connect(out);
          osc.start(now + i * 0.06); osc.stop(now + i * 0.06 + 0.16);
        });
        break;
      }

      case 'bullet': {
        const src = ctx.createBufferSource();
        src.buffer = this.noiseBuffer;
        const flt = ctx.createBiquadFilter();
        flt.type = 'bandpass';
        flt.frequency.setValueAtTime(1800 + Math.random() * 600, now);
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.18, now);
        g.gain.exponentialRampToValueAtTime(0.001, now + 0.055);
        src.connect(flt); flt.connect(g); g.connect(out);
        src.start(now); src.stop(now + 0.06);
        break;
      }

      case 'cannon': {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(150 + Math.random() * 25, now);
        osc.frequency.exponentialRampToValueAtTime(34, now + 0.24);
        g.gain.setValueAtTime(0.45, now);
        g.gain.exponentialRampToValueAtTime(0.001, now + 0.26);
        osc.connect(g); g.connect(out);
        osc.start(now); osc.stop(now + 0.27);
        this._noiseBurst(now, out, 900, 120, 0.22, 0.3);
        break;
      }

      case 'missile': {
        this._noiseBurst(now, out, 2200, 600, 0.28, 0.24);
        break;
      }

      case 'prism': {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(1320, now);
        osc.frequency.exponentialRampToValueAtTime(340, now + 0.22);
        g.gain.setValueAtTime(0.28, now);
        g.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
        osc.connect(g); g.connect(out);
        osc.start(now); osc.stop(now + 0.25);
        break;
      }

      case 'lightning': {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(420, now);
        osc.frequency.linearRampToValueAtTime(1600, now + 0.06);
        osc.frequency.exponentialRampToValueAtTime(90, now + 0.26);
        g.gain.setValueAtTime(0.32, now);
        g.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
        osc.connect(g); g.connect(out);
        osc.start(now); osc.stop(now + 0.29);
        this._noiseBurst(now, out, 3500, 400, 0.2, 0.28);
        break;
      }

      case 'flame': {
        this._noiseBurst(now, out, 650, 180, 0.24, 0.26);
        break;
      }

      case 'explosion': {
        this._noiseBurst(now, out, 750, 42, 0.65, 0.65);
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(95, now);
        osc.frequency.exponentialRampToValueAtTime(24, now + 0.45);
        g.gain.setValueAtTime(0.55, now);
        g.gain.exponentialRampToValueAtTime(0.001, now + 0.48);
        osc.connect(g); g.connect(out);
        osc.start(now); osc.stop(now + 0.5);
        break;
      }

      case 'nuke': {
        this._noiseBurst(now, out, 900, 28, 1.8, 0.95);
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(110, now);
        osc.frequency.exponentialRampToValueAtTime(18, now + 1.5);
        g.gain.setValueAtTime(0.75, now);
        g.gain.exponentialRampToValueAtTime(0.001, now + 1.6);
        osc.connect(g); g.connect(out);
        osc.start(now); osc.stop(now + 1.65);
        break;
      }

      case 'alarm': {
        for (let i = 0; i < 2; i++) {
          const osc = ctx.createOscillator();
          const g = ctx.createGain();
          osc.type = 'sawtooth';
          osc.frequency.setValueAtTime(520, now + i * 0.24);
          osc.frequency.linearRampToValueAtTime(380, now + i * 0.24 + 0.18);
          g.gain.setValueAtTime(0.24, now + i * 0.24);
          g.gain.exponentialRampToValueAtTime(0.001, now + i * 0.24 + 0.2);
          osc.connect(g); g.connect(out);
          osc.start(now + i * 0.24); osc.stop(now + i * 0.24 + 0.21);
        }
        break;
      }

      case 'skill': {
        [330, 440, 660, 880].forEach((f, i) => {
          const osc = ctx.createOscillator();
          const g = ctx.createGain();
          osc.type = 'triangle';
          osc.frequency.setValueAtTime(f, now + i * 0.055);
          g.gain.setValueAtTime(0.22, now + i * 0.055);
          g.gain.exponentialRampToValueAtTime(0.001, now + i * 0.055 + 0.22);
          osc.connect(g); g.connect(out);
          osc.start(now + i * 0.055); osc.stop(now + i * 0.055 + 0.24);
        });
        break;
      }

      case 'victory': {
        [440, 554, 659, 880].forEach((f, i) => {
          const osc = ctx.createOscillator();
          const g = ctx.createGain();
          osc.type = 'triangle';
          osc.frequency.setValueAtTime(f, now + i * 0.12);
          g.gain.setValueAtTime(0.3, now + i * 0.12);
          g.gain.exponentialRampToValueAtTime(0.001, now + i * 0.12 + 0.55);
          osc.connect(g); g.connect(out);
          osc.start(now + i * 0.12); osc.stop(now + i * 0.12 + 0.58);
        });
        break;
      }
    }
  }

  _noiseBurst(now, out, fStart, fEnd, dur, amp) {
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const flt = ctx.createBiquadFilter();
    flt.type = 'lowpass';
    flt.frequency.setValueAtTime(fStart, now);
    flt.frequency.exponentialRampToValueAtTime(Math.max(20, fEnd), now + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(amp, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + dur);
    src.connect(flt); flt.connect(g); g.connect(out);
    src.start(now); src.stop(now + dur + 0.02);
  }

  startWarDrums() {
    if (this.musicPlaying) return;
    this.musicPlaying = true;
    const bassNotes = [73.4, 73.4, 87.3, 82.4, 73.4, 73.4, 98.0, 82.4]; // D-minor martial march
    this.musicTimer = setInterval(() => {
      if (this.muted || !this.ctx || this.ctx.state !== 'running') return;
      const now = this.ctx.currentTime;
      const step = this.musicStep++ % 8;
      // Subtle martial war-drum thump + dark brass bass pulse
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = step % 2 === 0 ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(bassNotes[step], now);
      osc.frequency.exponentialRampToValueAtTime(bassNotes[step] * 0.92, now + 0.28);
      g.gain.setValueAtTime(this.volume * (step % 4 === 0 ? 0.14 : 0.08), now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.3);
      osc.connect(g);
      g.connect(this.ctx.destination);
      osc.start(now);
      osc.stop(now + 0.32);
    }, 380);
  }

  stopWarDrums() {
    this.musicPlaying = false;
    if (this.musicTimer) {
      clearInterval(this.musicTimer);
      this.musicTimer = null;
    }
  }
}
