// Valoria Online — Procedural Web Audio Synthesizer (RO Action Combat + UI SFX)

class SoundEngine {
  constructor() {
    this.ctx = null;
    this.muted = localStorage.getItem('valoria_muted') === '1';
    this.volume = 0.24;
  }

  unlock() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (AC) this.ctx = new AC();
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
  }

  setMuted(m) {
    this.muted = !!m;
    localStorage.setItem('valoria_muted', this.muted ? '1' : '0');
  }

  toggleMute() {
    this.setMuted(!this.muted);
    return this.muted;
  }

  tone(freq, dur = 0.11, type = 'triangle', gainPeak = 0.22, slideTo = null, delay = 0) {
    if (this.muted) return;
    this.unlock();
    if (!this.ctx) return;
    const now = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(Math.max(30, slideTo), now + dur);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(gainPeak * this.volume, now + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + dur);

    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + dur + 0.02);
  }

  noise(dur = 0.07, gainPeak = 0.16, delay = 0) {
    if (this.muted) return;
    this.unlock();
    if (!this.ctx) return;
    const now = this.ctx.currentTime + delay;
    const len = Math.floor(this.ctx.sampleRate * dur);
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(gainPeak * this.volume, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    src.connect(gain);
    gain.connect(this.ctx.destination);
    src.start(now);
  }

  click()    { this.tone(580, 0.045, 'triangle', 0.14, 760); }
  step()     { this.tone(135 + Math.random() * 25, 0.035, 'sine', 0.04, 90); }
  slash()    { this.noise(0.09, 0.22); this.tone(440, 0.09, 'sawtooth', 0.18, 140); }
  arrow()    { this.noise(0.05, 0.14); this.tone(760, 0.08, 'triangle', 0.16, 320); }
  hit()      { this.noise(0.07, 0.20); this.tone(165, 0.09, 'square', 0.19, 62); }
  crit()     { this.noise(0.11, 0.28); this.tone(680, 0.08, 'sawtooth', 0.26, 980); this.tone(240, 0.14, 'square', 0.22, 80, 0.04); }
  magic()    { this.tone(390, 0.14, 'sine', 0.20, 920); this.tone(580, 0.18, 'triangle', 0.16, 1180, 0.05); }
  dash()     { this.noise(0.10, 0.20); this.tone(320, 0.12, 'sine', 0.16, 780); }
  sit()      { this.tone(330, 0.10, 'sine', 0.14, 440); }
  petLoot()  { this.tone(880, 0.06, 'triangle', 0.12, 1320); }
  flyWing()  { [523, 659, 880, 1175].forEach((f, i) => this.tone(f, 0.10, 'sine', 0.16, f * 1.25, i * 0.035)); }
  heal()     { this.tone(523, 0.13, 'sine', 0.20, 659, 0); this.tone(659, 0.15, 'sine', 0.20, 784, 0.08); this.tone(784, 0.20, 'triangle', 0.18, 1046, 0.16); }
  coin()     { this.tone(1046, 0.06, 'square', 0.13, 1396, 0); this.tone(1396, 0.12, 'square', 0.13, 1661, 0.05); }
  chest()    { [523, 659, 784, 1046].forEach((f, i) => this.tone(f, 0.15, 'triangle', 0.20, null, i * 0.065)); }
  portal()   { this.tone(280, 0.22, 'sine', 0.22, 820); this.tone(420, 0.24, 'triangle', 0.16, 1080, 0.05); }
  levelUp()  { [523, 659, 784, 1046, 1318, 1568].forEach((f, i) => this.tone(f, 0.22, 'triangle', 0.26, null, i * 0.075)); }
  jobUp()    { [587, 740, 880, 1175, 1480].forEach((f, i) => this.tone(f, 0.20, 'sine', 0.22, null, i * 0.07)); }
  bossWarn() { this.tone(140, 0.25, 'sawtooth', 0.22, 95); }
  ultimate() { this.noise(0.22, 0.30); [220, 440, 660, 880, 1320].forEach((f, i) => this.tone(f, 0.24, 'sawtooth', 0.22, f * 1.4, i * 0.05)); }
  fail()     { this.tone(240, 0.14, 'sawtooth', 0.18, 145); }
}

export const sfx = new SoundEngine();
