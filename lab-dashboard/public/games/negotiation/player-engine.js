/* Never Split the Difference — Continuous Interactive Video Course Player Engine
 * Plays full narrated video lessons seamlessly, pauses at interactive checkpoints/drills,
 * speaks full feedback, and automatically resumes the lesson timeline.
 */
(function (global) {
  'use strict';

  const STORAGE_KEY = 'nsd_video_course_v2';

  const PHRASEBOOK = [
    { tech: 'Mirroring', th: '(ทวน 1–3 คำสุดท้าย) "...หรือครับ?"', en: '"[Last 1-3 words]?"', when: 'อยากรู้เหตุผลลึกๆ โดยไม่ตั้งคำถามตรงๆ' },
    { tech: 'สูตร 4 ขั้น (งานด่วน)', th: '"ขอโทษนะครับ... [ทวนคำ] เหรอครับ?" → (เงียบ 4 วิ)', en: '"I\'m sorry, [Mirror]?" → (4s silence)', when: 'หัวหน้าหรือลูกค้าโยนงานด่วน/ขอเงื่อนไขตึงมือ' },
    { tech: 'Labeling (อารมณ์)', th: '"ดูเหมือนว่าคุณกำลังกังวลเรื่อง..." / "ฟังดูเหมือนว่า..."', en: '"It seems like..." / "It sounds like..."', when: 'อีกฝ่ายหงุดหงิด ลังเล หรือเงียบใส่' },
    { tech: 'Accusation Audit', th: '"คุณคงคิดว่าผม [ข้อครหาแย่ที่สุด] ใช่ไหมครับ?"', en: '"You probably think I\'m [worst label]..."', when: 'เปิดหัวก่อนคุยเรื่องยาก ทวงเงิน หรือขอปรับราคา' },
    { tech: 'No-Oriented (นัดคุย)', th: '"ตอนนี้ไม่สะดวกคุยใช่ไหมครับ?"', en: '"Is now a bad time to talk?"', when: 'แทนคำว่า "ขอเวลาสักครู่ได้ไหม"' },
    { tech: 'No-Oriented (ตามงาน)', th: '"คุณเลิกสนใจโปรเจ็กต์นี้แล้วหรือครับ?"', en: '"Have you given up on this project?"', when: 'ส่งใบเสนอราคาไปแล้วลูกค้าเงียบหาย' },
    { tech: 'ล่าคำว่า "ถูกต้องเลย"', th: '"ขอผมสรุปดูนะครับ คุณรู้สึกว่า... เพราะ... และกังวลที่สุดคือ..."', en: '"Let me make sure I understand..."', when: 'ก่อนเข้าสู่ช่วงเสนอทางออกหรือต่อรองราคา' },
    { tech: 'Calibrated (How)', th: '"แล้วผมจะทำแบบนั้นได้ยังไงครับ?"', en: '"How am I supposed to do that?"', when: 'โดนต่อราคาแรง หรือโดนเรียกร้องเกินจริง' },
    { tech: 'Calibrated (What)', th: '"อะไรทำให้คุณตัดสินใจแบบนั้นครับ?"', en: '"What made you decide that?"', when: 'ใช้แทนคำว่า "ทำไมคุณทำแบบนั้น"' },
    { tech: 'ตั้งรับคำว่า Fair', th: '"Fair หรือครับ? ไม่ทราบว่าคำนวณจากส่วนไหนบ้างครับ?"', en: '"Fair? Tell me how you got there?"', when: 'อีกฝ่ายใช้คำว่าแฟร์มากดดันให้เรายอม' },
    { tech: 'บันไดปฏิเสธ 4 ขั้น', th: '"ข้อเสนอใจกว้างมากครับ ขอโทษจริงๆ แต่มันยังไม่ได้สำหรับผม" → "ขอโทษครับ ไม่ได้"', en: '"Your offer is very generous, I\'m sorry, that just doesn\'t work for me."', when: 'ปฏิเสธข้อเสนอที่ไม่คุ้มโดยไม่เสียสัมพันธ์' },
    { tech: 'Rule of 3 / Execution', th: '"เราจะรู้ได้ยังไงว่ามาถูกทาง? และถ้าหลุดทางจะแก้อย่างไรครับ?"', en: '"How will we know we\'re on track?"', when: 'หลังได้คำว่า "ตกลง/ใช่" แล้วเพื่อกันโดนเบี้ยว' }
  ];

  const SEVEN_DAY_PLAN = [
    { day: 1, title: 'วันที่ 1 — Mirroring', desc: 'ทวน 1–3 คำสุดท้ายของคู่สนทนาอย่างน้อยวันละ 3 ครั้ง แล้วนับ 1–4 ในใจอย่างเงียบๆ' },
    { day: 2, title: 'วันที่ 2 — คุมน้ำเสียง', desc: 'ใช้เสียงยิ้มเป็นมิตรเป็นหลัก และสลับใช้เสียงดีเจรอบดึกตอนเจอสถานการณ์รีบหรือเครียด' },
    { day: 3, title: 'วันที่ 3 — Labeling', desc: 'ขึ้นต้นด้วย "ดูเหมือนว่า..." / "ฟังดูเหมือนว่า..." โดยห้ามขึ้นต้นด้วย "ผม/ฉัน" อย่างน้อยวันละ 2 ครั้ง' },
    { day: 4, title: 'วันที่ 4 — เปลี่ยนคำถามเป็น "ไม่"', desc: 'เปลี่ยนคำขออนุญาต 1 ประโยคต่อวัน เช่น "ไม่สะดวกคุยตอนนี้ใช่ไหมครับ?"' },
    { day: 5, title: 'วันที่ 5 — ล่าคำว่า "ถูกต้องเลย"', desc: 'สรุปความต้องการของอีกฝ่ายกลับไปให้ครบก่อนเสนอความเห็นจนเขาตอบว่า "ถูกต้องเลย"' },
    { day: 6, title: 'วันที่ 6 — เปลี่ยน "ทำไม" เป็น What/How', desc: 'เมื่อเกิดปัญหา ให้ถามว่า "อะไรทำให้เกิดเรื่องนี้" หรือ "เราจะแก้ยังไงดี" แทนคำว่า "ทำไม"' },
    { day: 7, title: 'วันที่ 7 — ซ้อม Ackerman & หาหงส์ดำ', desc: 'ลองต่อรองราคาด้วยเลขไม่กลม + ของแถม หรือฝึกสังเกตข้อมูลนอกห้องประชุมช่วงพัก' }
  ];

  function loadState() {
    const defaults = {
      xp: 0,
      completedChapters: [],
      seenQuestions: {},
      lastChapterId: 0,
      sevenDays: {},
      oneSheet: { goal: '', audit: '', labels: '', questions: '', ackerman: '' },
      playbackRate: 1.0,
      captionsOn: true,
      voiceOn: true,
      sfxOn: true,
      autoContinue: true
    };
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return defaults;
      return { ...defaults, ...JSON.parse(raw) };
    } catch (_) {
      return defaults;
    }
  }

  function shuffleArray(arr) {
    const copy = arr.slice();
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
  }

  function fmtTime(sec) {
    const s = Math.max(0, Math.floor(sec || 0));
    const m = Math.floor(s / 60);
    const r = s % 60;
    return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
  }

  /* ── Audio & SFX Manager ─────────────────────────────────────────── */
  class CourseMediaEngine {
    constructor() {
      this.manifest = {};
      this.audioEl = new Audio();
      this.audioEl.preload = 'auto';
      this.preloadEl = new Audio();
      this.preloadEl.preload = 'auto';
      this.sfxCtx = null;
      this.sfxOn = true;
      this.voiceOn = true;
      this.playbackRate = 1.0;
      this.liveCache = new Map();
      this.playToken = 0;

      this.onTimeUpdate = null;
      this.onEnded = null;
      this.onStateChange = null;

      this.audioEl.addEventListener('timeupdate', () => {
        if (typeof this.onTimeUpdate === 'function') {
          this.onTimeUpdate(this.audioEl.currentTime || 0, this.audioEl.duration || 0);
        }
      });
      this.audioEl.addEventListener('ended', () => {
        if (typeof this.onEnded === 'function') this.onEnded();
      });
      this.audioEl.addEventListener('play', () => {
        if (typeof this.onStateChange === 'function') this.onStateChange(true);
      });
      this.audioEl.addEventListener('pause', () => {
        if (typeof this.onStateChange === 'function') this.onStateChange(false);
      });
    }

    async loadManifest() {
      try {
        const res = await fetch('/games/negotiation/audio/manifest.json?v=20261221-3', { cache: 'no-cache' });
        if (!res.ok) return;
        const data = await res.json();
        if (data && data.items) this.manifest = data.items;
      } catch (_) {}
    }

    getEntry(id) {
      return (id && this.manifest[id]) || null;
    }

    setRate(rate) {
      this.playbackRate = rate;
      try {
        this.audioEl.playbackRate = rate;
        this.audioEl.preservesPitch = true;
      } catch (_) {}
    }

    ensureSfxCtx() {
      if (!this.sfxOn) return null;
      if (!this.sfxCtx) {
        const AC = global.AudioContext || global.webkitAudioContext;
        if (AC) this.sfxCtx = new AC();
      }
      if (this.sfxCtx && this.sfxCtx.state === 'suspended') {
        this.sfxCtx.resume().catch(() => {});
      }
      return this.sfxCtx;
    }

    playSfx(kind) {
      const ctx = this.ensureSfxCtx();
      if (!ctx) return;
      const now = ctx.currentTime;
      const tone = (freq, start, dur, type = 'sine', gain = 0.06, endFreq = null) => {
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
      if (kind === 'click') tone(540, 0, 0.045, 'triangle', 0.045, 320);
      else if (kind === 'gate') { tone(440, 0, 0.08, 'sine', 0.05); tone(660, 0.07, 0.14, 'triangle', 0.055); }
      else if (kind === 'correct') { tone(523.25, 0, 0.12, 'triangle', 0.07); tone(659.25, 0.08, 0.14, 'triangle', 0.07); tone(783.99, 0.16, 0.25, 'sine', 0.08); }
      else if (kind === 'wrong') { tone(280, 0, 0.14, 'sawtooth', 0.045, 220); tone(210, 0.12, 0.22, 'triangle', 0.055, 165); }
      else if (kind === 'tick') tone(880, 0, 0.04, 'sine', 0.04);
      else if (kind === 'unlock') { tone(440, 0, 0.1, 'triangle', 0.06); tone(554.37, 0.09, 0.1, 'triangle', 0.06); tone(659.25, 0.18, 0.12, 'triangle', 0.06); tone(880, 0.28, 0.3, 'sine', 0.08); }
    }

    stop() {
      this.playToken += 1;
      try {
        this.audioEl.pause();
        this.audioEl.removeAttribute('src');
        this.audioEl.load();
      } catch (_) {}
      if (typeof this.onStateChange === 'function') this.onStateChange(false);
    }

    pause() {
      try { this.audioEl.pause(); } catch (_) {}
    }

    async resume() {
      if (!this.voiceOn) return false;
      try {
        this.audioEl.playbackRate = this.playbackRate;
        await this.audioEl.play();
        return true;
      } catch (_) {
        return false;
      }
    }

    seekBy(deltaSec) {
      if (!this.audioEl.src || !isFinite(this.audioEl.duration)) return false;
      const target = Math.max(0, Math.min(this.audioEl.duration - 0.15, (this.audioEl.currentTime || 0) + deltaSec));
      this.audioEl.currentTime = target;
      return true;
    }

    seekTo(sec) {
      if (!this.audioEl.src || !isFinite(this.audioEl.duration)) return;
      this.audioEl.currentTime = Math.max(0, Math.min(this.audioEl.duration - 0.1, sec));
    }

    preloadId(id) {
      const entry = this.getEntry(id);
      if (entry && entry.url) {
        try {
          if (this.preloadEl.src !== location.origin + entry.url) {
            this.preloadEl.src = entry.url;
          }
        } catch (_) {}
      }
    }

    async playClip(id, fallbackText) {
      const token = ++this.playToken;
      try { this.audioEl.pause(); } catch (_) {}
      if (!this.voiceOn) return { started: false, blocked: false, noVoice: true };

      const entry = this.getEntry(id);
      let url = entry && entry.url ? entry.url : null;

      if (!url && fallbackText) {
        url = await this.fetchLiveTts(fallbackText);
        if (token !== this.playToken) return { started: false, blocked: false };
      }
      if (!url) return { started: false, blocked: false };

      this.audioEl.src = url;
      this.audioEl.playbackRate = this.playbackRate;
      this.audioEl.preservesPitch = true;
      try {
        await this.audioEl.play();
        return { started: true, blocked: false };
      } catch (err) {
        return { started: false, blocked: true, error: err };
      }
    }

    async fetchLiveTts(text) {
      const clean = String(text || '').replace(/\*\*|`/g, '').trim();
      if (!clean) return null;
      if (this.liveCache.has(clean)) return this.liveCache.get(clean);
      try {
        const res = await fetch('/api/tts', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ text: clean, voice: 'gemini:Puck', style: 'natural', speed: 1.0 })
        });
        if (!res.ok) return null;
        const blob = await res.blob();
        const url = URL.createObjectURL(blob);
        this.liveCache.set(clean, url);
        return url;
      } catch (_) {
        return null;
      }
    }
  }

  /* ── Interactive Video Course Controller ─────────────────────────── */
  class NegotiationVideoCourse {
    constructor() {
      this.chapters = []
        .concat(global.COURSE_PART_1 || [])
        .concat(global.COURSE_PART_2 || []);
      this.state = loadState();
      this.media = new CourseMediaEngine();
      this.media.sfxOn = this.state.sfxOn !== false;
      this.media.voiceOn = this.state.voiceOn !== false;
      this.media.playbackRate = Number(this.state.playbackRate) || 1.0;

      this.screen = 'welcome'; // 'welcome' | 'player'
      this.chapterIdx = Math.min(this.chapters.length - 1, Math.max(0, Number(this.state.lastChapterId) || 0));
      this.segIdx = 0;

      // Interactive gate state
      this.gateStage = 'idle'; // 'idle' | 'intro' | 'question' | 'feedback'
      this.currentQuestion = null;
      this.shuffledChoices = [];
      this.selectedChoice = null;

      // Playback & timers
      this.isPlaying = false;
      this.autoplayBlocked = false;
      this.curSec = 0;
      this.curDur = 1;
      this.countdownTimer = null;
      this.countdownSec = 0;
      this.silenceTimer = null;
      this.silenceElapsed = 0;
      this.ackMode = 'buyer';
      this.ackTarget = 10000;
      this.activeTab = 'transcript'; // 'transcript' | 'chapters' | 'tools'
      this.lastCueIdx = -1;
      this.lastRevealBucket = -1;

      this.root = document.getElementById('na-app');
      this.modalEl = document.getElementById('na-modal-backdrop');
      this.modalBody = document.getElementById('na-modal-body');
      this.modalTitle = document.getElementById('na-modal-title');

      this.bindMediaEvents();
      this.bindGlobalEvents();
      this.init();
    }

    async init() {
      await this.media.loadManifest();
      this.render();
    }

    saveState() {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(this.state));
      } catch (_) {}
    }

    getRankLabel() {
      const n = this.state.completedChapters.length;
      if (n >= 12) return 'Master Negotiator';
      if (n >= 8) return 'Senior Tactician';
      if (n >= 4) return 'Active Listener';
      return 'Course Learner';
    }

    toast(msg, type = 'ok') {
      if (global.LabUX && typeof global.LabUX.toast === 'function') {
        global.LabUX.toast(msg, { type });
      }
    }

    clearCountdown() {
      if (this.countdownTimer) {
        clearInterval(this.countdownTimer);
        this.countdownTimer = null;
      }
      this.countdownSec = 0;
    }

    clearSilenceTimer() {
      if (this.silenceTimer) {
        clearInterval(this.silenceTimer);
        this.silenceTimer = null;
      }
    }

    bindMediaEvents() {
      this.media.onStateChange = (playing) => {
        this.isPlaying = playing;
        this.updatePlayButtonDom();
      };

      this.media.onTimeUpdate = (cur, dur) => {
        this.curSec = cur || 0;
        if (dur && isFinite(dur)) this.curDur = dur;
        this.syncTimelineDom();
      };

      this.media.onEnded = () => {
        this.handleAudioEnded();
      };
    }

    bindGlobalEvents() {
      document.addEventListener('keydown', (e) => {
        if (this.modalEl && this.modalEl.classList.contains('is-open')) {
          if (e.key === 'Escape') this.closeModal();
          return;
        }
        if (this.screen !== 'player') return;
        const tag = (e.target && e.target.tagName) || '';
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

        const seg = this.getCurrentSegment();
        if (seg && seg.type === 'checkpoint' && this.gateStage === 'question' && ['1', '2', '3'].includes(e.key)) {
          const idx = Number(e.key) - 1;
          if (this.shuffledChoices[idx]) this.answerCheckpoint(idx);
          return;
        }

        if (e.code === 'Space') {
          e.preventDefault();
          this.togglePlayPause();
        } else if (e.key === 'ArrowLeft') {
          e.preventDefault();
          this.rewind10();
        } else if (e.key === 'ArrowRight') {
          e.preventDefault();
          this.forward10();
        }
      });

      const bindClick = (id, fn) => {
        const el = document.getElementById(id);
        if (el) el.addEventListener('click', fn);
      };
      bindClick('btn-mission-map', () => this.openChapterDrawer());
      bindClick('btn-phrasebook', () => this.openPhrasebook());
      bindClick('btn-7day', () => this.openSevenDayPlan());
      bindClick('btn-onesheet-top', () => this.openOneSheetModal());
      bindClick('btn-reset-progress', () => this.resetProgressWithUndo());

      const closeBtn = document.getElementById('na-modal-close');
      if (closeBtn) closeBtn.addEventListener('click', () => this.closeModal());
      if (this.modalEl) {
        this.modalEl.addEventListener('click', (e) => {
          if (e.target === this.modalEl) this.closeModal();
        });
      }
    }

    resetProgressWithUndo() {
      const snapshot = JSON.stringify(this.state);
      this.state = { ...this.state, xp: 0, completedChapters: [], seenQuestions: {}, lastChapterId: 0, sevenDays: {} };
      this.saveState();
      this.chapterIdx = 0;
      this.render();
      if (global.LabUX && typeof global.LabUX.undoable === 'function') {
        global.LabUX.undoable('รีเซ็ตความคืบหน้าการเรียนแล้ว', () => {}, {
          onUndo: () => {
            try {
              this.state = JSON.parse(snapshot);
              this.saveState();
              this.render();
              this.toast('กู้คืนความคืบหน้าเดิมแล้วครับ');
            } catch (_) {}
          }
        });
      }
    }

    getCurrentChapter() {
      return this.chapters[this.chapterIdx] || this.chapters[0];
    }

    getCurrentSegment() {
      const ch = this.getCurrentChapter();
      return (ch && ch.timeline && ch.timeline[this.segIdx]) || null;
    }

    getChapterTotalSec(ch) {
      return (ch.timeline || []).reduce((sum, s) => {
        const entry = this.media.getEntry(s.id);
        return sum + (entry ? entry.durationSec : (s.type === 'checkpoint' ? 8 : 25));
      }, 0);
    }

    startChapter(idx, startSeg = 0, autoPlay = true) {
      this.clearCountdown();
      this.clearSilenceTimer();
      this.media.stop();
      this.chapterIdx = Math.max(0, Math.min(this.chapters.length - 1, idx));
      this.segIdx = Math.max(0, Math.min(this.getCurrentChapter().timeline.length - 1, startSeg));
      this.state.lastChapterId = this.chapterIdx;
      this.saveState();

      this.screen = 'player';
      this.gateStage = 'idle';
      this.selectedChoice = null;
      this.currentQuestion = null;
      this.render();
      if (autoPlay) this.playCurrentSegment();
    }

    jumpToSegment(segIndex) {
      this.clearCountdown();
      this.clearSilenceTimer();
      this.media.stop();
      const ch = this.getCurrentChapter();
      this.segIdx = Math.max(0, Math.min(ch.timeline.length - 1, segIndex));
      this.gateStage = 'idle';
      this.selectedChoice = null;
      this.currentQuestion = null;
      this.renderPlayerStageOnly();
      this.playCurrentSegment();
    }

    async playCurrentSegment() {
      this.clearCountdown();
      const ch = this.getCurrentChapter();
      const seg = this.getCurrentSegment();
      if (!seg) return;

      this.autoplayBlocked = false;
      this.lastCueIdx = -1;
      this.lastRevealBucket = -1;

      // Preload next segment audio
      const nextSeg = ch.timeline[this.segIdx + 1];
      if (nextSeg) this.media.preloadId(nextSeg.id);

      if (seg.type === 'video' || seg.type === 'drill') {
        const entry = this.media.getEntry(seg.id);
        this.curSec = 0;
        this.curDur = entry ? entry.durationSec : 25;
        this.renderPlayerStageOnly();
        const res = await this.media.playClip(seg.id, seg.narration);
        if (res.blocked) {
          this.autoplayBlocked = true;
          this.renderPlayerStageOnly();
        } else if (res.noVoice) {
          this.isPlaying = false;
          this.updatePlayButtonDom();
        }
        return;
      }

      if (seg.type === 'checkpoint') {
        this.media.playSfx('gate');
        this.pickRandomQuestion();
        this.gateStage = 'intro';
        const introEntry = this.media.getEntry(seg.id);
        this.curSec = 0;
        this.curDur = introEntry ? introEntry.durationSec : 8;
        this.renderPlayerStageOnly();
        // Preload the selected question audio right away
        if (this.currentQuestion) this.media.preloadId(this.currentQuestion.id);

        const res = await this.media.playClip(seg.id, seg.introNarration);
        if (res.blocked) {
          this.autoplayBlocked = true;
          this.renderPlayerStageOnly();
        } else if (res.noVoice) {
          // If voice muted, immediately show question
          this.gateStage = 'question';
          this.renderPlayerStageOnly();
        }
      }
    }

    async handleAudioEnded() {
      const ch = this.getCurrentChapter();
      const seg = this.getCurrentSegment();
      if (!seg) return;

      if (seg.type === 'video') {
        this.advanceAfterVideoSegment();
        return;
      }

      if (seg.type === 'checkpoint') {
        if (this.gateStage === 'intro') {
          this.gateStage = 'question';
          const q = this.currentQuestion;
          const qEntry = q ? this.media.getEntry(q.id) : null;
          this.curSec = 0;
          this.curDur = qEntry ? qEntry.durationSec : 12;
          this.renderPlayerStageOnly();
          if (q) {
            await this.media.playClip(q.id, `${q.context} ${q.prompt}`);
          }
        } else if (this.gateStage === 'feedback') {
          if (this.state.autoContinue) {
            this.startAutoContinueCountdown(3, () => this.advanceAfterVideoSegment());
          }
        }
      }
    }

    advanceAfterVideoSegment() {
      this.clearCountdown();
      const ch = this.getCurrentChapter();
      if (this.segIdx + 1 < ch.timeline.length) {
        this.segIdx += 1;
        this.gateStage = 'idle';
        this.playCurrentSegment();
      } else {
        // Chapter finished! Mark complete & offer 5s auto-next-chapter
        if (!this.state.completedChapters.includes(ch.id)) {
          this.state.completedChapters = [...this.state.completedChapters, ch.id];
          this.state.xp = (this.state.xp || 0) + 150;
          this.saveState();
          this.updateTopHud();
          this.media.playSfx('unlock');
        }
        if (this.chapterIdx + 1 < this.chapters.length && this.state.autoContinue) {
          this.startAutoContinueCountdown(5, () => this.startChapter(this.chapterIdx + 1, 0, true), true);
        }
      }
    }

    startAutoContinueCountdown(seconds, onDone, isChapterEnd = false) {
      this.clearCountdown();
      this.countdownSec = seconds;
      this.updateCountdownDom(isChapterEnd);
      this.countdownTimer = setInterval(() => {
        this.countdownSec -= 1;
        if (this.countdownSec <= 0) {
          this.clearCountdown();
          onDone();
        } else {
          this.updateCountdownDom(isChapterEnd);
        }
      }, 1000);
    }

    updateCountdownDom(isChapterEnd = false) {
      const el = document.getElementById('na-autocont-banner');
      if (!el) return;
      if (this.countdownSec <= 0) {
        el.innerHTML = '';
        return;
      }
      const nextCh = this.chapters[this.chapterIdx + 1];
      const msg = isChapterEnd && nextCh
        ? `จบบทนี้แล้ว — กำลังเล่น <strong>${this.esc(nextCh.code)}: ${this.esc(nextCh.title)}</strong> ต่อใน <strong>${this.countdownSec}</strong> วินาที...`
        : `กำลังเล่นเนื้อหาบทเรียนต่ออัตโนมัติใน <strong>${this.countdownSec}</strong> วินาที...`;
      el.innerHTML = `
        <div class="na-autocont-pill">
          <span>${msg}</span>
          <button type="button" id="btn-cancel-autocont" class="na-btn na-btn--ghost" style="padding:4px 10px;font-size:12px;">⏸ หยุดรอก่อน</button>
          <button type="button" id="btn-go-autocont-now" class="na-btn na-btn--primary" style="padding:4px 10px;font-size:12px;">▶ ไปต่อเลย</button>
        </div>
      `;
      const cancelBtn = document.getElementById('btn-cancel-autocont');
      const goBtn = document.getElementById('btn-go-autocont-now');
      if (cancelBtn) cancelBtn.addEventListener('click', () => { this.clearCountdown(); el.innerHTML = ''; });
      if (goBtn) goBtn.addEventListener('click', () => {
        this.clearCountdown();
        if (isChapterEnd) this.startChapter(this.chapterIdx + 1, 0, true);
        else this.advanceAfterVideoSegment();
      });
    }

    pickRandomQuestion() {
      const ch = this.getCurrentChapter();
      const bank = ch.preTests || [];
      if (!bank.length) return;
      const seenMap = this.state.seenQuestions || {};
      let seen = Array.isArray(seenMap[ch.id]) ? seenMap[ch.id].slice() : [];
      let pool = bank.filter((q) => !seen.includes(q.id));
      if (!pool.length) {
        seen = [];
        pool = bank.slice();
      }
      if (pool.length > 1 && this.currentQuestion) {
        const filtered = pool.filter((q) => q.id !== this.currentQuestion.id);
        if (filtered.length) pool = filtered;
      }
      const chosen = pool[Math.floor(Math.random() * pool.length)];
      seen.push(chosen.id);
      this.state.seenQuestions = { ...seenMap, [ch.id]: seen };
      this.saveState();
      this.currentQuestion = chosen;
      this.shuffledChoices = shuffleArray(chosen.choices);
    }

    async answerCheckpoint(choiceIdx) {
      const choice = this.shuffledChoices[choiceIdx];
      const q = this.currentQuestion;
      if (!choice || !q) return;
      this.clearCountdown();
      this.selectedChoice = choice;
      this.gateStage = 'feedback';

      if (choice.isCorrect) {
        this.media.playSfx('correct');
        this.state.xp = (this.state.xp || 0) + 100;
        this.saveState();
        this.updateTopHud();
      } else {
        this.media.playSfx('wrong');
      }

      const fbId = `${q.id}_${choice.id}`;
      const fbEntry = this.media.getEntry(fbId);
      this.curSec = 0;
      this.curDur = fbEntry ? fbEntry.durationSec : 14;
      this.renderPlayerStageOnly();

      const fallbackText = `${choice.isCorrect ? 'เยี่ยมเลยครับ!' : 'ระวังนิดนึงนะครับ'} ${choice.counterpartReply} ${choice.why} ${choice.mindsetShift}`;
      const res = await this.media.playClip(fbId, fallbackText);
      if (res.noVoice && this.state.autoContinue) {
        // When voice is off, user clicks Continue manually
      }
    }

    async togglePlayPause() {
      this.clearCountdown();
      if (this.autoplayBlocked) {
        this.autoplayBlocked = false;
        const ok = await this.media.resume();
        if (!ok) this.playCurrentSegment();
        else this.renderPlayerStageOnly();
        return;
      }
      if (this.isPlaying) {
        this.media.pause();
      } else {
        const ok = await this.media.resume();
        if (!ok) this.playCurrentSegment();
      }
    }

    rewind10() {
      this.clearCountdown();
      const seg = this.getCurrentSegment();
      if (this.curSec > 3 && this.media.seekBy(-10)) {
        return;
      }
      if (this.segIdx > 0) {
        this.jumpToSegment(this.segIdx - 1);
      } else if (seg) {
        this.media.seekTo(0);
      }
    }

    forward10() {
      this.clearCountdown();
      if (this.curDur - this.curSec > 11 && this.media.seekBy(10)) {
        return;
      }
      const ch = this.getCurrentChapter();
      if (this.segIdx + 1 < ch.timeline.length) {
        this.jumpToSegment(this.segIdx + 1);
      }
    }

    cycleSpeed() {
      const speeds = [0.85, 1.0, 1.15, 1.25, 1.5];
      const idx = speeds.indexOf(this.media.playbackRate);
      const next = speeds[(idx + 1) % speeds.length];
      this.media.setRate(next);
      this.state.playbackRate = next;
      this.saveState();
      const btn = document.getElementById('btn-speed');
      if (btn) btn.textContent = `${next}x`;
    }

    updateTopHud() {
      const pill = document.getElementById('na-rank-pill');
      if (pill) {
        pill.textContent = `${this.getRankLabel()} · ${this.state.completedChapters.length}/${this.chapters.length} บท · ${this.state.xp} XP`;
      }
    }

    updatePlayButtonDom() {
      const btn = document.getElementById('btn-play-pause');
      if (btn) {
        btn.innerHTML = this.isPlaying ? '⏸' : '▶';
        btn.title = this.isPlaying ? 'หยุดชั่วคราว (Space)' : 'เล่นต่อ (Space)';
      }
      const stageImg = document.getElementById('na-stage-art');
      if (stageImg) {
        stageImg.classList.toggle('is-playing', this.isPlaying);
      }
    }

    getActiveAudioId() {
      const seg = this.getCurrentSegment();
      if (!seg) return null;
      if (seg.type === 'video' || seg.type === 'drill') return seg.id;
      if (seg.type === 'checkpoint') {
        if (this.gateStage === 'intro') return seg.id;
        if (this.gateStage === 'question' && this.currentQuestion) return this.currentQuestion.id;
        if (this.gateStage === 'feedback' && this.currentQuestion && this.selectedChoice) {
          return `${this.currentQuestion.id}_${this.selectedChoice.id}`;
        }
      }
      return null;
    }

    syncTimelineDom() {
      // Update progress bar fill for active segment
      const bar = document.getElementById(`seg-fill-${this.segIdx}`);
      const pct = this.curDur > 0 ? Math.min(100, Math.max(0, (this.curSec / this.curDur) * 100)) : 0;
      if (bar) bar.style.width = `${pct.toFixed(2)}%`;

      const timeEl = document.getElementById('na-time-readout');
      if (timeEl) timeEl.textContent = `${fmtTime(this.curSec)} / ${fmtTime(this.curDur)}`;

      // Sync subtitles from manifest cues
      const audioId = this.getActiveAudioId();
      const entry = this.media.getEntry(audioId);
      const subEl = document.getElementById('na-subtitle-text');
      if (subEl && this.state.captionsOn && entry && entry.cues && entry.cues.length) {
        let cueIdx = entry.cues.findIndex((c) => this.curSec >= c.startSec && this.curSec <= c.endSec);
        if (cueIdx < 0) cueIdx = entry.cues.length - 1;
        if (cueIdx !== this.lastCueIdx) {
          this.lastCueIdx = cueIdx;
          subEl.textContent = entry.cues[cueIdx].text;
        }
      }

      // Progressive reveal for visual bullet points / dialogue bubbles
      const seg = this.getCurrentSegment();
      if (seg && seg.type === 'video') {
        const count = (seg.visualPoints && seg.visualPoints.length) ||
          (seg.dialogue && seg.dialogue.length) ||
          (seg.compareRows && seg.compareRows.length) || 0;
        if (count > 0) {
          const ratio = this.curDur > 0 ? this.curSec / this.curDur : 1;
          const activeIdx = Math.min(count - 1, Math.floor(ratio * count));
          if (activeIdx !== this.lastRevealBucket) {
            this.lastRevealBucket = activeIdx;
            document.querySelectorAll('[data-reveal-idx]').forEach((el) => {
              const i = Number(el.getAttribute('data-reveal-idx'));
              el.classList.toggle('is-revealed', i <= activeIdx || !this.isPlaying);
              el.classList.toggle('is-active-cue', i === activeIdx && this.isPlaying);
            });
          }
        }
      }
    }

    render() {
      this.updateTopHud();
      if (!this.root) return;
      if (this.screen === 'welcome') this.renderWelcome();
      else this.renderPlayerLayout();
    }

    renderWelcome() {
      const doneCount = this.state.completedChapters.length;
      const resumeCh = this.chapters[this.chapterIdx] || this.chapters[0];
      const totalQ = this.chapters.reduce((s, c) => s + c.preTests.length, 0);
      const totalMin = Math.round(this.chapters.reduce((s, c) => s + this.getChapterTotalSec(c), 0) / 60) || 45;

      this.root.innerHTML = `
        <section class="na-hero">
          <div class="na-hero-media">
            <img src="${this.esc(resumeCh.image)}" alt="Never Split the Difference MasterClass" />
            <div class="na-hero-scrim"></div>
            <div class="na-hero-content">
              <span class="na-pill-tag">Interactive Video Course · 12 บทเรียนพร้อมพากย์ไทยเต็มรูปแบบ</span>
              <h2>จิตวิทยาการต่อรอง: Never Split the Difference</h2>
              <p>
                เรียนรู้เหมือนนั่งดูคอร์สวิดีโอที่มีโค้ชเล่าให้ฟังแบบต่อเนื่องตั้งแต่ต้นจนจบ
                มีภาพประกอบเฉพาะบท พร้อม<strong>จุดทดสอบความคิดแบบ Interactive</strong> แทรกอยู่ในวิดีโอ —
                พอคุณตอบปุ๊บ ระบบจะอธิบายเหตุผลให้ฟังแล้วเล่นบทเรียนต่อให้อัตโนมัติครับ
              </p>
              <div class="na-hero-actions">
                <button type="button" id="btn-start-course" class="na-btn na-btn--primary na-btn--lg">
                  ▶ ${doneCount > 0 ? `ดูต่อจาก ${resumeCh.code}: ${resumeCh.shortTitle}` : 'เริ่มดูบทนำทันที'}
                </button>
                ${doneCount > 0 ? '<button type="button" id="btn-start-ch0" class="na-btn">↺ ดูใหม่ตั้งแต่บทนำ</button>' : ''}
                <button type="button" id="btn-browse-chapters" class="na-btn na-btn--ghost">🗺️ เลือกดูรายบท (${this.chapters.length} บท)</button>
              </div>
              <div class="na-hero-stats">
                <span>🎬 วิดีโอพากย์เต็ม ~${totalMin} นาที</span>
                <span>🎲 สุ่มสถานการณ์ทดสอบ ${totalQ} ข้อ</span>
                <span>🛠️ เครื่องมือฝึก 4 วิ &amp; สูตร Ackerman</span>
              </div>
            </div>
          </div>
        </section>

        <section class="na-chapter-preview-grid">
          ${this.chapters.map((c, idx) => {
            const isDone = this.state.completedChapters.includes(c.id);
            const mins = Math.max(1, Math.round(this.getChapterTotalSec(c) / 60));
            return `
              <button type="button" class="na-preview-card ${isDone ? 'is-done' : ''}" data-pick-ch="${idx}">
                <div class="na-preview-thumb">
                  <img src="${this.esc(c.image)}" alt="${this.esc(c.title)}" loading="lazy" />
                  <span class="na-preview-badge">${this.esc(c.code)} · ~${mins} นาที</span>
                  ${isDone ? '<span class="na-preview-done">✓ เรียนจบแล้ว</span>' : ''}
                </div>
                <div class="na-preview-body">
                  <strong>${this.esc(c.title)}</strong>
                  <span>${this.esc(c.subtitle)}</span>
                </div>
              </button>
            `;
          }).join('')}
        </section>
      `;

      document.getElementById('btn-start-course').addEventListener('click', () => this.startChapter(this.chapterIdx, 0, true));
      const ch0Btn = document.getElementById('btn-start-ch0');
      if (ch0Btn) ch0Btn.addEventListener('click', () => this.startChapter(0, 0, true));
      document.getElementById('btn-browse-chapters').addEventListener('click', () => this.openChapterDrawer());
      this.root.querySelectorAll('[data-pick-ch]').forEach((b) => {
        b.addEventListener('click', () => this.startChapter(Number(b.getAttribute('data-pick-ch')), 0, true));
      });
    }

    renderPlayerLayout() {
      const ch = this.getCurrentChapter();
      const stripHtml = this.chapters.map((c, idx) => {
        const isDone = this.state.completedChapters.includes(c.id);
        const isCur = idx === this.chapterIdx;
        return `<button type="button" class="na-chap-chip ${isCur ? 'is-current' : ''} ${isDone ? 'is-done' : ''}" data-chap-idx="${idx}">
          ${isDone ? '✓' : idx} <span>${this.esc(c.shortTitle)}</span>
        </button>`;
      }).join('');

      this.root.innerHTML = `
        <nav class="na-chapter-strip" aria-label="สารบัญบทเรียน">${stripHtml}</nav>

        <div class="na-cinema-wrap" id="na-cinema-wrap">
          <div class="na-cinema-stage" id="na-stage-mount"></div>
          <div class="na-player-bar" id="na-player-bar"></div>
        </div>

        <section class="na-companion-panel">
          <div class="na-tab-bar">
            <button type="button" class="na-tab-btn ${this.activeTab === 'transcript' ? 'is-active' : ''}" data-tab="transcript">📜 สคริปต์ตามช่วงเวลา (${ch.timeline.length} ช่วง)</button>
            <button type="button" class="na-tab-btn ${this.activeTab === 'chapters' ? 'is-active' : ''}" data-tab="chapters">🗺️ สารบัญทั้ง 12 บท</button>
            <button type="button" class="na-tab-btn ${this.activeTab === 'tools' ? 'is-active' : ''}" data-tab="tools">🛠️ เครื่องมือฝึกประจำคอร์ส</button>
          </div>
          <div id="na-tab-body" class="na-tab-body"></div>
        </section>
      `;

      this.root.querySelectorAll('[data-chap-idx]').forEach((btn) => {
        btn.addEventListener('click', () => this.startChapter(Number(btn.getAttribute('data-chap-idx')), 0, true));
      });
      this.root.querySelectorAll('[data-tab]').forEach((btn) => {
        btn.addEventListener('click', () => {
          this.activeTab = btn.getAttribute('data-tab');
          this.root.querySelectorAll('[data-tab]').forEach((b) => b.classList.toggle('is-active', b === btn));
          this.renderCompanionTab();
        });
      });

      this.renderPlayerStageOnly();
    }

    renderPlayerStageOnly() {
      const ch = this.getCurrentChapter();
      const seg = this.getCurrentSegment();
      const stage = document.getElementById('na-stage-mount');
      const bar = document.getElementById('na-player-bar');
      if (!stage || !bar || !seg) return;

      const isQuestionMode = seg.type === 'checkpoint' && (this.gateStage === 'question' || this.gateStage === 'feedback');
      const isDrillMode = seg.type === 'drill';

      let overlayHtml = '';
      if (seg.type === 'video') {
        overlayHtml = this.buildVideoSlideHtml(ch, seg);
      } else if (seg.type === 'checkpoint') {
        overlayHtml = this.buildCheckpointHtml(ch, seg);
      } else if (seg.type === 'drill') {
        overlayHtml = this.buildDrillGateHtml(ch, seg);
      }

      const clickToPlayOverlay = this.autoplayBlocked ? `
        <div class="na-autoplay-cover" id="na-autoplay-cover">
          <button type="button" class="na-big-play" id="btn-unlock-play">▶ กดเพื่อเริ่มเล่นวิดีโอพร้อมเสียงพากย์</button>
        </div>
      ` : '';

      stage.innerHTML = `
        <img id="na-stage-art" class="na-stage-art ${this.isPlaying ? 'is-playing' : ''} ${isQuestionMode || isDrillMode ? 'is-dimmed' : ''}"
             src="${this.esc(ch.image)}" alt="${this.esc(ch.title)}" />
        <div class="na-stage-scrim ${isQuestionMode || isDrillMode ? 'is-deep' : ''}"></div>

        <div class="na-stage-hud">
          <span class="na-hud-pill">${this.esc(ch.code)} · ${this.esc(seg.badge)}</span>
          <span class="na-hud-status">${this.isPlaying ? '● กำลังบรรยาย' : (isQuestionMode ? '⏸ รอคำตอบของคุณ' : '⏸ หยุดชั่วคราว')}</span>
        </div>

        <div class="na-stage-body">${overlayHtml}</div>

        ${this.state.captionsOn ? `<div class="na-subtitle-bar"><span id="na-subtitle-text" class="na-subtitle-chip">${this.esc(this.getInitialCaptionText(seg))}</span></div>` : ''}
        ${clickToPlayOverlay}
      `;

      this.renderPlayerControls(ch, bar);
      this.bindStageEvents(ch, seg);
      this.renderCompanionTab();
    }

    getInitialCaptionText(seg) {
      const audioId = this.getActiveAudioId();
      const entry = this.media.getEntry(audioId);
      if (entry && entry.cues && entry.cues.length) return entry.cues[0].text;
      if (seg.type === 'checkpoint') return seg.introNarration || seg.headline;
      return seg.headline || '';
    }

    buildVideoSlideHtml(ch, seg) {
      let bodyBlock = '';
      if (seg.dialogue && seg.dialogue.length) {
        bodyBlock = `
          <div class="na-slide-dialogue">
            ${seg.dialogue.map((d, i) => `
              <div class="na-chat-bubble ${d.side === 'me' ? 'is-me' : 'is-other'} is-revealed" data-reveal-idx="${i}">
                <span class="na-chat-who">${this.esc(d.speaker)}</span>
                <div>${this.esc(d.text)}</div>
              </div>
            `).join('')}
          </div>
        `;
      } else if (seg.compareRows && seg.compareRows.length) {
        bodyBlock = `
          <div class="na-slide-compare">
            ${seg.compareRows.map((r, i) => `
              <div class="na-compare-row is-revealed" data-reveal-idx="${i}">
                <strong>${this.esc(r.label)}</strong>
                <span>${this.esc(r.desc)}</span>
              </div>
            `).join('')}
          </div>
        `;
      } else if (seg.visualPoints && seg.visualPoints.length) {
        bodyBlock = `
          <ul class="na-slide-points">
            ${seg.visualPoints.map((pt, i) => `
              <li class="na-slide-point is-revealed" data-reveal-idx="${i}">
                <span class="na-pt-dot"></span>
                <span>${this.esc(pt)}</span>
              </li>
            `).join('')}
          </ul>
        `;
      }

      const quoteHtml = seg.quote ? `<blockquote class="na-slide-quote">${this.esc(seg.quote)}</blockquote>` : '';

      return `
        <div class="na-slide-panel">
          <h2 class="na-slide-title">${this.esc(seg.headline)}</h2>
          ${bodyBlock}
          ${quoteHtml}
          <div id="na-autocont-banner"></div>
        </div>
      `;
    }

    buildCheckpointHtml(ch, seg) {
      if (this.gateStage === 'intro' || this.gateStage === 'idle') {
        return `
          <div class="na-slide-panel">
            <span class="na-gate-chip">❓ จุดทดสอบแบบโต้ตอบ</span>
            <h2 class="na-slide-title">${this.esc(seg.headline)}</h2>
            <p class="na-gate-intro">${this.esc(seg.introNarration)}</p>
            <div style="margin-top:14px;">
              <button type="button" id="btn-enter-question-now" class="na-btn na-btn--primary">เข้าสู่คำถามทันที ▶</button>
            </div>
          </div>
        `;
      }

      const q = this.currentQuestion;
      if (!q) return '';

      if (this.gateStage === 'question') {
        const choicesHtml = this.shuffledChoices.map((c, idx) => `
          <button type="button" class="na-q-choice" data-choice-idx="${idx}">
            <span class="na-q-key">${idx + 1}</span>
            <span>${this.esc(c.text)}</span>
          </button>
        `).join('');

        return `
          <div class="na-gate-card">
            <div class="na-gate-head">
              <span class="na-badge">${this.esc(q.badge)} · สุ่มจากคลัง ${ch.preTests.length} ข้อ</span>
              <div style="display:flex;gap:6px;flex-wrap:wrap;">
                <button type="button" id="btn-reroll-q" class="na-btn na-btn--ghost" style="padding:5px 10px;font-size:12px;">🎲 สุ่มสถานการณ์ใหม่</button>
                <button type="button" id="btn-skip-q" class="na-btn na-btn--ghost" style="padding:5px 10px;font-size:12px;">ข้ามไปดูบทเรียน ▶</button>
              </div>
            </div>
            <div class="na-q-context">${this.formatBold(q.context)}</div>
            <h3 class="na-q-prompt">${this.esc(q.prompt)}</h3>
            <div class="na-q-choices">${choicesHtml}</div>
          </div>
        `;
      }

      // Feedback stage
      const c = this.selectedChoice;
      const isOk = Boolean(c && c.isCorrect);
      return `
        <div class="na-gate-card">
          <div class="na-fb-banner ${isOk ? 'is-ok' : 'is-bad'}">
            <span style="font-size:22px;">${isOk ? '✅' : '🧭'}</span>
            <div>
              <strong>${isOk ? 'เยี่ยมเลยครับ! (+100 XP) — เดี๋ยวพาเข้าเนื้อหาต่อทันที' : 'ระวังกับดักจุดนี้ครับ — มาปรับมุมมองก่อนไปต่อกัน'}</strong>
              <div style="font-size:12.5px;color:var(--ink-muted);">คำตอบที่คุณเลือก: ${this.esc(c.text)}</div>
            </div>
          </div>

          <div class="na-fb-cols">
            <div class="na-fb-box">
              <h4>ปฏิกิริยาของอีกฝ่าย</h4>
              <p>${this.esc(c.counterpartReply)}</p>
            </div>
            <div class="na-fb-box">
              <h4>${isOk ? 'ทำไมวิธีนี้ถึงได้ผล' : 'ทำไมข้อนี้ถึงพลาดเป้า'}</h4>
              <p>${this.esc(c.why)}</p>
            </div>
            <div class="na-fb-box is-shift">
              <h4>กรอบความคิดที่ควรจำ</h4>
              <p>${this.esc(c.mindsetShift)}</p>
            </div>
          </div>

          <div id="na-autocont-banner"></div>

          <div style="display:flex;justify-content:space-between;flex-wrap:wrap;gap:8px;margin-top:12px;">
            <div style="display:flex;gap:8px;flex-wrap:wrap;">
              <button type="button" id="btn-replay-fb" class="na-btn">🔊 ฟังคำอธิบายซ้ำ</button>
              <button type="button" id="btn-try-another-q" class="na-btn">🎲 สุ่มลองอีกข้อในบทนี้</button>
            </div>
            <button type="button" id="btn-resume-video" class="na-btn na-btn--primary">▶ เรียนเนื้อหาบทนี้ต่อทันที</button>
          </div>
        </div>
      `;
    }

    buildDrillGateHtml(ch, seg) {
      const drill = (ch.postDrills || []).find((d) => d.id === seg.drillId);
      if (!drill) return '';
      let inner = '';
      if (drill.type === 'silence_timer') {
        inner = `
          <p class="na-q-context">${this.esc(drill.instruction)}</p>
          <div style="display:flex;align-items:center;gap:14px;flex-wrap:wrap;margin:10px 0;">
            <button type="button" id="btn-silence-start" class="na-btn na-btn--primary">⏱️ เริ่มจับเวลาเงียบ 4 วินาที</button>
            <span id="silence-readout" class="na-mono-readout">0.0 / 4.0 วินาที</span>
          </div>
          <div id="silence-status" style="font-size:13.5px;color:#8ee0b7;min-height:20px;"></div>
        `;
      } else if (drill.type === 'mini_quiz') {
        inner = `
          <p class="na-q-prompt" style="margin-bottom:10px;">${this.esc(drill.question)}</p>
          <div class="na-q-choices">
            ${drill.options.map((o, i) => `
              <button type="button" class="na-q-choice" data-mini-drill="${drill.id}" data-mini-idx="${i}">
                <span class="na-q-key">${i + 1}</span>
                <span>${this.esc(o.text)}</span>
              </button>
            `).join('')}
          </div>
          <div id="mini-res-${drill.id}" style="margin-top:10px;"></div>
        `;
      } else if (drill.type === 'ackerman_calc') {
        inner = `
          <p class="na-q-context">${this.esc(drill.instruction)}</p>
          <div class="na-ack-controls">
            <select id="sel-ack-mode" class="na-select" aria-label="ฝั่งการเจรจา">
              <option value="buyer" ${this.ackMode === 'buyer' ? 'selected' : ''}>ฝั่งผู้ซื้อ (65% → 85% → 95% → 100%)</option>
              <option value="seller" ${this.ackMode === 'seller' ? 'selected' : ''}>ฝั่งผู้ขายสมมาตร (135% → 115% → 105% → 100%)</option>
            </select>
            <input id="inp-ack-target" type="number" class="na-input" value="${this.ackTarget}" min="100" step="100" autocomplete="off" data-lpignore="true" placeholder="ราคาเป้าหมาย (บาท)">
            <button type="button" id="btn-ack-calc" class="na-btn na-btn--primary">คำนวณแผน</button>
          </div>
          <div id="ack-steps-out" class="na-ack-grid">${this.computeAckermanSteps(this.ackTarget, this.ackMode)}</div>
        `;
      } else if (drill.type === 'one_sheet_builder') {
        const os = this.state.oneSheet || {};
        inner = `
          <p class="na-q-context">${this.esc(drill.instruction)}</p>
          <div class="na-onesheet-grid">
            <input id="os-goal" class="na-input" autocomplete="off" data-lpignore="true" placeholder="1. เป้าหมายจริง & เส้นถอย (Walk-away point)" value="${this.esc(os.goal || '')}">
            <input id="os-audit" class="na-input" autocomplete="off" data-lpignore="true" placeholder="2. Accusation Audit (ข้อครหาที่อีกฝ่ายอาจคิด)" value="${this.esc(os.audit || '')}">
            <input id="os-labels" class="na-input" autocomplete="off" data-lpignore="true" placeholder="3. Labeling ที่เตรียมไว้ (ดูเหมือนว่าเขากำลัง...)" value="${this.esc(os.labels || '')}">
            <input id="os-questions" class="na-input" autocomplete="off" data-lpignore="true" placeholder="4. คำถาม What / How 3 ข้อ" value="${this.esc(os.questions || '')}">
            <input id="os-ackerman" class="na-input" autocomplete="off" data-lpignore="true" placeholder="5. แผนตัวเลข Ackerman & ของแถมที่ไม่ใช่เงิน" value="${this.esc(os.ackerman || '')}">
          </div>
          <div style="margin-top:10px;">
            <button type="button" id="btn-save-onesheet" class="na-btn na-btn--sage">💾 บันทึกแผ่นเตรียมตัว One-Sheet</button>
          </div>
        `;
      }

      return `
        <div class="na-gate-card">
          <div class="na-gate-head">
            <span class="na-badge">🛠️ ${this.esc(drill.title)}</span>
            <button type="button" id="btn-resume-video" class="na-btn na-btn--primary" style="padding:5px 12px;font-size:12.5px;">▶ จบช่วงฝึก · เล่นวิดีโอต่อ</button>
          </div>
          ${inner}
          <div id="na-autocont-banner"></div>
        </div>
      `;
    }

    renderPlayerControls(ch, bar) {
      const segsHtml = ch.timeline.map((s, idx) => {
        const entry = this.media.getEntry(s.id);
        const dur = entry ? entry.durationSec : (s.type === 'checkpoint' ? 8 : 25);
        const isPast = idx < this.segIdx;
        const isCur = idx === this.segIdx;
        const pct = isCur && this.curDur > 0 ? Math.min(100, (this.curSec / this.curDur) * 100) : (isPast ? 100 : 0);
        const markerClass = s.type === 'checkpoint' ? 'is-question-seg' : (s.type === 'drill' ? 'is-drill-seg' : '');
        return `
          <button type="button" class="na-tl-seg ${markerClass} ${isCur ? 'is-current' : ''}"
                  style="flex-grow:${Math.max(6, Math.round(dur))};"
                  data-jump-seg="${idx}" title="${this.esc(s.headline)}">
            <span class="na-tl-fill" id="seg-fill-${idx}" style="width:${pct.toFixed(1)}%"></span>
            ${s.type === 'checkpoint' ? '<span class="na-tl-pin" title="จุดทดสอบความคิด">❓</span>' : ''}
            ${s.type === 'drill' ? '<span class="na-tl-pin" title="ฝึกปฏิบัติ">🛠️</span>' : ''}
          </button>
        `;
      }).join('');

      bar.innerHTML = `
        <div class="na-timeline-track">${segsHtml}</div>
        <div class="na-player-controls">
          <div class="na-ctrl-group">
            <button type="button" id="btn-play-pause" class="na-ctrl-btn na-ctrl-btn--main" title="เล่น/หยุด (Space)">${this.isPlaying ? '⏸' : '▶'}</button>
            <button type="button" id="btn-rew-10" class="na-ctrl-btn" title="ถอยหลัง 10 วินาที (◀)">↺ 10วิ</button>
            <button type="button" id="btn-fwd-10" class="na-ctrl-btn" title="ข้ามไปข้างหน้า 10 วินาที (▶)">10วิ ↻</button>
            <button type="button" id="btn-prev-ch" class="na-ctrl-btn" ${this.chapterIdx <= 0 ? 'disabled' : ''} title="บทก่อนหน้า">⏮</button>
            <button type="button" id="btn-next-ch" class="na-ctrl-btn" ${this.chapterIdx + 1 >= this.chapters.length ? 'disabled' : ''} title="บทถัดไป">⏭</button>
            <span id="na-time-readout" class="na-time-readout">${fmtTime(this.curSec)} / ${fmtTime(this.curDur)}</span>
          </div>
          <div class="na-ctrl-group">
            <button type="button" id="btn-speed" class="na-ctrl-btn" title="ความเร็วในการพูด">${this.media.playbackRate}x</button>
            <button type="button" id="btn-cc" class="na-ctrl-btn ${this.state.captionsOn ? 'is-on' : ''}" title="เปิด/ปิดคำบรรยาย">CC</button>
            <button type="button" id="btn-voice" class="na-ctrl-btn ${this.state.voiceOn ? 'is-on' : ''}" title="เปิด/ปิดเสียงพากย์">${this.state.voiceOn ? '🔊 เสียง' : '🔇 ปิดเสียง'}</button>
            <button type="button" id="btn-autocont-toggle" class="na-ctrl-btn ${this.state.autoContinue ? 'is-on' : ''}" title="เล่นต่อเนื่องอัตโนมัติ">🔁 ต่อเนื่อง</button>
            <button type="button" id="btn-fullscreen" class="na-ctrl-btn" title="ขยายเต็มจอ">⛶</button>
          </div>
        </div>
      `;

      bar.querySelectorAll('[data-jump-seg]').forEach((b) => {
        b.addEventListener('click', (e) => {
          const idx = Number(b.getAttribute('data-jump-seg'));
          if (idx === this.segIdx && this.media.audioEl.duration) {
            const rect = b.getBoundingClientRect();
            const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
            this.media.seekTo(ratio * this.media.audioEl.duration);
          } else {
            this.jumpToSegment(idx);
          }
        });
      });

      document.getElementById('btn-play-pause').addEventListener('click', () => this.togglePlayPause());
      document.getElementById('btn-rew-10').addEventListener('click', () => this.rewind10());
      document.getElementById('btn-fwd-10').addEventListener('click', () => this.forward10());
      document.getElementById('btn-prev-ch').addEventListener('click', () => this.startChapter(this.chapterIdx - 1, 0, true));
      document.getElementById('btn-next-ch').addEventListener('click', () => this.startChapter(this.chapterIdx + 1, 0, true));
      document.getElementById('btn-speed').addEventListener('click', () => this.cycleSpeed());
      document.getElementById('btn-cc').addEventListener('click', () => {
        this.state.captionsOn = !this.state.captionsOn;
        this.saveState();
        this.renderPlayerStageOnly();
      });
      document.getElementById('btn-voice').addEventListener('click', () => {
        this.state.voiceOn = !this.state.voiceOn;
        this.media.voiceOn = this.state.voiceOn;
        this.saveState();
        if (!this.state.voiceOn) this.media.stop();
        else this.playCurrentSegment();
        this.renderPlayerStageOnly();
      });
      document.getElementById('btn-autocont-toggle').addEventListener('click', () => {
        this.state.autoContinue = !this.state.autoContinue;
        this.saveState();
        this.toast(this.state.autoContinue ? 'เปิดโหมดเล่นต่อเนื่องอัตโนมัติแล้วครับ' : 'ปิดโหมดเล่นต่อเนื่องอัตโนมัติ');
        this.renderPlayerStageOnly();
      });
      document.getElementById('btn-fullscreen').addEventListener('click', () => {
        const wrap = document.getElementById('na-cinema-wrap');
        if (!wrap) return;
        if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
        else wrap.requestFullscreen().catch(() => {});
      });
    }

    bindStageEvents(ch, seg) {
      const unlock = document.getElementById('btn-unlock-play');
      if (unlock) unlock.addEventListener('click', () => this.togglePlayPause());

      const enterQ = document.getElementById('btn-enter-question-now');
      if (enterQ) {
        enterQ.addEventListener('click', async () => {
          this.media.stop();
          this.gateStage = 'question';
          const q = this.currentQuestion;
          this.renderPlayerStageOnly();
          if (q) await this.media.playClip(q.id, `${q.context} ${q.prompt}`);
        });
      }

      document.querySelectorAll('[data-choice-idx]').forEach((btn) => {
        btn.addEventListener('click', () => this.answerCheckpoint(Number(btn.getAttribute('data-choice-idx'))));
      });

      const reroll = document.getElementById('btn-reroll-q');
      if (reroll) {
        reroll.addEventListener('click', async () => {
          this.media.playSfx('gate');
          this.pickRandomQuestion();
          this.renderPlayerStageOnly();
          if (this.currentQuestion) {
            await this.media.playClip(this.currentQuestion.id, `${this.currentQuestion.context} ${this.currentQuestion.prompt}`);
          }
        });
      }

      const skipQ = document.getElementById('btn-skip-q');
      if (skipQ) skipQ.addEventListener('click', () => this.advanceAfterVideoSegment());

      const replayFb = document.getElementById('btn-replay-fb');
      if (replayFb && this.currentQuestion && this.selectedChoice) {
        replayFb.addEventListener('click', () => {
          this.clearCountdown();
          const c = this.selectedChoice;
          const txt = `${c.isCorrect ? 'เยี่ยมเลยครับ!' : 'ระวังนิดนึงนะครับ'} ${c.counterpartReply} ${c.why} ${c.mindsetShift}`;
          this.media.playClip(`${this.currentQuestion.id}_${c.id}`, txt);
        });
      }

      const tryOther = document.getElementById('btn-try-another-q');
      if (tryOther) {
        tryOther.addEventListener('click', async () => {
          this.clearCountdown();
          this.media.stop();
          this.gateStage = 'question';
          this.selectedChoice = null;
          this.pickRandomQuestion();
          this.renderPlayerStageOnly();
          if (this.currentQuestion) {
            await this.media.playClip(this.currentQuestion.id, `${this.currentQuestion.context} ${this.currentQuestion.prompt}`);
          }
        });
      }

      const resumeVid = document.getElementById('btn-resume-video');
      if (resumeVid) resumeVid.addEventListener('click', () => this.advanceAfterVideoSegment());

      // Drill events
      const silBtn = document.getElementById('btn-silence-start');
      if (silBtn) {
        silBtn.addEventListener('click', () => {
          this.clearSilenceTimer();
          this.silenceElapsed = 0;
          const readEl = document.getElementById('silence-readout');
          const statEl = document.getElementById('silence-status');
          if (statEl) statEl.textContent = 'กำลังนับความเงียบ... ลองอดทนห้ามพูดแทรกจนครบ 4 วินาทีนะครับ!';
          this.media.playSfx('tick');
          this.silenceTimer = setInterval(() => {
            this.silenceElapsed += 0.2;
            if (readEl) readEl.textContent = `${Math.min(4.0, this.silenceElapsed).toFixed(1)} / 4.0 วินาที`;
            if (this.silenceElapsed >= 4.0) {
              this.clearSilenceTimer();
              this.media.playSfx('correct');
              if (statEl) statEl.textContent = '✓ ครบ 4 วินาทีแล้ว! เห็นไหมครับว่าความเงียบ 4 วินาทีนานพอจะบีบให้อีกฝ่ายต้องพูดขยายความออกมาเองเลย';
            }
          }, 200);
        });
      }

      document.querySelectorAll('[data-mini-drill]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const dId = btn.getAttribute('data-mini-drill');
          const idx = Number(btn.getAttribute('data-mini-idx'));
          const drill = (ch.postDrills || []).find((d) => d.id === dId);
          if (!drill) return;
          const opt = drill.options[idx];
          if (opt.isCorrect) this.media.playSfx('correct');
          else this.media.playSfx('wrong');
          const out = document.getElementById(`mini-res-${dId}`);
          if (out) {
            out.innerHTML = `<div class="na-fb-banner ${opt.isCorrect ? 'is-ok' : 'is-bad'}" style="margin:0;">
              <div><strong>${opt.isCorrect ? '✓ ถูกต้องครับ' : '✕ ลองดูอีกมุม'}</strong> — ${this.esc(opt.feedback)}</div>
            </div>`;
          }
          this.media.playClip(`${dId}_${idx}`, `${opt.isCorrect ? 'ถูกต้องครับ!' : 'ลองดูอีกมุมนะครับ'} ${opt.feedback}`);
        });
      });

      const ackBtn = document.getElementById('btn-ack-calc');
      if (ackBtn) {
        const recalc = () => {
          this.ackMode = document.getElementById('sel-ack-mode').value;
          this.ackTarget = Number(document.getElementById('inp-ack-target').value) || 10000;
          document.getElementById('ack-steps-out').innerHTML = this.computeAckermanSteps(this.ackTarget, this.ackMode);
          this.media.playSfx('click');
        };
        ackBtn.addEventListener('click', recalc);
        document.getElementById('sel-ack-mode').addEventListener('change', recalc);
      }

      const osBtn = document.getElementById('btn-save-onesheet');
      if (osBtn) {
        osBtn.addEventListener('click', () => {
          this.state.oneSheet = {
            goal: document.getElementById('os-goal').value,
            audit: document.getElementById('os-audit').value,
            labels: document.getElementById('os-labels').value,
            questions: document.getElementById('os-questions').value,
            ackerman: document.getElementById('os-ackerman').value
          };
          this.saveState();
          this.media.playSfx('correct');
          this.toast('บันทึก Negotiation One-Sheet เรียบร้อยแล้วครับ');
        });
      }
    }

    computeAckermanSteps(target, mode) {
      const t = Math.max(100, Number(target) || 10000);
      const pcts = mode === 'seller' ? [1.35, 1.15, 1.05, 1.0] : [0.65, 0.85, 0.95, 1.0];
      const labels = mode === 'seller'
        ? ['เปิดเกม (135%)', 'ขยับลด 1 (115%)', 'ขยับลด 2 (105%)', 'ปิดดีล (100% เลขไม่กลม)']
        : ['เปิดเกม (65%)', 'ขยับ 1 (85%)', 'ขยับ 2 (95%)', 'ปิดดีล (100% เลขไม่กลม)'];
      return pcts.map((p, i) => {
        let val = Math.round(t * p);
        if (i === 3) val = mode === 'seller' ? Math.max(1, val - 50) : Math.max(1, val - 30);
        const extra = i === 3
          ? (mode === 'seller' ? '+ แถมบริการดูแล/คู่มือ' : '+ ขอส่งฟรี/ประกันเพิ่ม')
          : 'รอเขาเสนอสวนก่อนขยับ';
        return `<div class="na-ack-step">
          <div style="font-size:11.5px;color:var(--ink-muted);">${labels[i]}</div>
          <strong>${val.toLocaleString('th-TH')} ฿</strong>
          <div style="font-size:11.5px;color:#8ee0b7;">${extra}</div>
        </div>`;
      }).join('');
    }

    renderCompanionTab() {
      const body = document.getElementById('na-tab-body');
      if (!body) return;
      const ch = this.getCurrentChapter();

      if (this.activeTab === 'transcript') {
        body.innerHTML = `
          <div class="na-script-list">
            ${ch.timeline.map((s, idx) => {
              const entry = this.media.getEntry(s.id);
              const durTxt = entry ? fmtTime(entry.durationSec) : (s.type === 'checkpoint' ? 'Quiz' : '0:25');
              const txt = s.type === 'checkpoint' ? s.introNarration : s.narration;
              const isCur = idx === this.segIdx;
              return `
                <button type="button" class="na-script-item ${isCur ? 'is-current' : ''}" data-script-jump="${idx}">
                  <div class="na-script-meta">
                    <span>${s.type === 'checkpoint' ? '❓ ทดสอบความคิด' : (s.type === 'drill' ? '🛠️ ฝึกปฏิบัติ' : '🎬 บทเรียน')} · ${this.esc(s.badge)}</span>
                    <span class="na-mono">${durTxt}</span>
                  </div>
                  <strong>${this.esc(s.headline)}</strong>
                  <p>${this.esc(txt)}</p>
                </button>
              `;
            }).join('')}
          </div>
        `;
        body.querySelectorAll('[data-script-jump]').forEach((b) => {
          b.addEventListener('click', () => this.jumpToSegment(Number(b.getAttribute('data-script-jump'))));
        });
      } else if (this.activeTab === 'chapters') {
        body.innerHTML = `
          <div class="na-map-grid">
            ${this.chapters.map((c, idx) => {
              const done = this.state.completedChapters.includes(c.id);
              const isCur = idx === this.chapterIdx;
              return `
                <button type="button" class="na-map-card ${isCur ? 'is-current' : ''}" data-jump-chap="${idx}">
                  <div style="display:flex;justify-content:space-between;font-size:12px;color:var(--accent-amber);margin-bottom:4px;">
                    <span>${this.esc(c.code)}</span>
                    <span>${done ? '✓ จบแล้ว' : `คลัง ${c.preTests.length} ข้อ`}</span>
                  </div>
                  <div style="font-weight:700;font-size:14px;margin-bottom:4px;">${this.esc(c.title)}</div>
                  <div style="font-size:12px;color:var(--ink-muted);">${this.esc(c.subtitle)}</div>
                </button>
              `;
            }).join('')}
          </div>
        `;
        body.querySelectorAll('[data-jump-chap]').forEach((b) => {
          b.addEventListener('click', () => this.startChapter(Number(b.getAttribute('data-jump-chap')), 0, true));
        });
      } else {
        body.innerHTML = `
          <div style="display:flex;gap:10px;flex-wrap:wrap;">
            <button type="button" id="tool-open-phrase" class="na-btn na-btn--primary">💬 เปิดคลังประโยคไทย–อังกฤษพร้อมเสียง</button>
            <button type="button" id="tool-open-7day" class="na-btn">📅 เปิดแผนฝึก 7 วัน</button>
            <button type="button" id="tool-open-onesheet" class="na-btn">📋 เปิดแบบฟอร์ม One-Sheet</button>
            <button type="button" id="tool-jump-ackerman" class="na-btn">🧮 เปิดเครื่องคำนวณ Ackerman (บทที่ 9)</button>
          </div>
        `;
        document.getElementById('tool-open-phrase').addEventListener('click', () => this.openPhrasebook());
        document.getElementById('tool-open-7day').addEventListener('click', () => this.openSevenDayPlan());
        document.getElementById('tool-open-onesheet').addEventListener('click', () => this.openOneSheetModal());
        document.getElementById('tool-jump-ackerman').addEventListener('click', () => {
          const ch9 = this.chapters[9];
          const drillIdx = ch9.timeline.findIndex((s) => s.type === 'drill');
          this.startChapter(9, Math.max(0, drillIdx), true);
        });
      }
    }

    openModal(title, html) {
      this.modalTitle.textContent = title;
      this.modalBody.innerHTML = html;
      this.modalEl.classList.add('is-open');
    }

    closeModal() {
      this.modalEl.classList.remove('is-open');
    }

    openChapterDrawer() {
      const cards = this.chapters.map((c, idx) => {
        const done = this.state.completedChapters.includes(c.id);
        return `
          <button type="button" class="na-map-card" data-jump-chap="${idx}">
            <div style="display:flex;justify-content:space-between;font-size:12px;color:var(--accent-amber);margin-bottom:4px;">
              <span>${this.esc(c.code)}</span>
              <span>${done ? '✓ ผ่านแล้ว' : `คลัง ${c.preTests.length} ข้อ`}</span>
            </div>
            <div style="font-weight:700;font-size:14px;margin-bottom:4px;">${this.esc(c.title)}</div>
            <div style="font-size:12px;color:var(--ink-muted);">${this.esc(c.accentLabel)}</div>
          </button>
        `;
      }).join('');
      this.openModal(`สารบัญบทเรียนทั้ง 12 บท (${this.state.completedChapters.length}/12)`, `<div class="na-map-grid">${cards}</div>`);
      this.modalBody.querySelectorAll('[data-jump-chap]').forEach((b) => {
        b.addEventListener('click', () => {
          this.closeModal();
          this.startChapter(Number(b.getAttribute('data-jump-chap')), 0, true);
        });
      });
    }

    openPhrasebook() {
      const renderList = (q = '') => {
        const term = q.trim().toLowerCase();
        const items = PHRASEBOOK.filter((p) =>
          !term || p.tech.toLowerCase().includes(term) || p.th.toLowerCase().includes(term) || p.en.toLowerCase().includes(term)
        );
        return items.map((p, i) => `
          <div class="na-phrase-item">
            <div style="display:flex;justify-content:space-between;gap:8px;align-items:center;">
              <strong style="color:var(--accent-amber);">${this.esc(p.tech)}</strong>
              <button type="button" class="na-btn na-btn--ghost" data-say-phrase="${i}" style="padding:3px 8px;font-size:12px;">🔊 ฟังเสียง</button>
            </div>
            <div style="font-size:14.5px;margin:4px 0;">${this.esc(p.th)}</div>
            <div style="font-size:12.5px;color:var(--ink-muted);">${this.esc(p.en)} · ใช้เมื่อ: ${this.esc(p.when)}</div>
          </div>
        `).join('') || '<p style="color:var(--ink-muted);">ไม่พบประโยคที่ค้นหา</p>';
      };

      this.openModal('คลังประโยคพร้อมใช้ (Thai-English Phrasebook)', `
        <input id="na-phrase-search" type="search" class="na-input" style="width:100%;margin-bottom:12px;"
               autocomplete="off" data-lpignore="true" placeholder="ค้นหาเทคนิค เช่น Mirroring, Fair, No, How...">
        <div id="na-phrase-list">${renderList('')}</div>
      `);

      const input = document.getElementById('na-phrase-search');
      const list = document.getElementById('na-phrase-list');
      const bindSpeak = () => {
        list.querySelectorAll('[data-say-phrase]').forEach((b) => {
          b.addEventListener('click', () => {
            const term = (input.value || '').trim().toLowerCase();
            const items = PHRASEBOOK.filter((p) =>
              !term || p.tech.toLowerCase().includes(term) || p.th.toLowerCase().includes(term) || p.en.toLowerCase().includes(term)
            );
            const item = items[Number(b.getAttribute('data-say-phrase'))];
            if (item) this.media.playClip(null, item.th);
          });
        });
      };
      bindSpeak();
      input.addEventListener('input', () => {
        list.innerHTML = renderList(input.value);
        bindSpeak();
      });
    }

    openSevenDayPlan() {
      const html = SEVEN_DAY_PLAN.map((d) => {
        const checked = Boolean(this.state.sevenDays && this.state.sevenDays[d.day]);
        return `
          <label class="na-checklist-item">
            <input type="checkbox" data-day-check="${d.day}" ${checked ? 'checked' : ''} style="margin-top:4px;">
            <div>
              <strong>${this.esc(d.title)}</strong>
              <div style="font-size:13.5px;color:var(--ink-muted);">${this.esc(d.desc)}</div>
            </div>
          </label>
        `;
      }).join('');
      this.openModal('แผนฝึกปฏิบัติจริง 7 วัน (วันละ 1 เทคนิค)', html);
      this.modalBody.querySelectorAll('[data-day-check]').forEach((cb) => {
        cb.addEventListener('change', () => {
          const day = cb.getAttribute('data-day-check');
          this.state.sevenDays = { ...(this.state.sevenDays || {}), [day]: cb.checked };
          this.saveState();
          if (cb.checked) this.media.playSfx('correct');
        });
      });
    }

    openOneSheetModal() {
      const os = this.state.oneSheet || {};
      this.openModal('แผ่นเตรียมตัวก่อนเจรจา (Negotiation One-Sheet)', `
        <p style="margin-top:0;color:var(--ink-muted);font-size:13.5px;">จด 5 ข้อนี้ลงกระดาษ 1 แผ่นก่อนเข้าเจรจาทุกครั้ง ข้อมูลจะบันทึกไว้ในเครื่องของคุณอัตโนมัติ</p>
        <div class="na-onesheet-grid">
          <input id="m-os-goal" class="na-input" autocomplete="off" data-lpignore="true" placeholder="1. เป้าหมายจริง & เส้นถอย (Walk-away point)" value="${this.esc(os.goal || '')}">
          <input id="m-os-audit" class="na-input" autocomplete="off" data-lpignore="true" placeholder="2. Accusation Audit (ข้อครหาที่อีกฝ่ายอาจคิด)" value="${this.esc(os.audit || '')}">
          <input id="m-os-labels" class="na-input" autocomplete="off" data-lpignore="true" placeholder="3. Labeling ที่เตรียมไว้ (ดูเหมือนว่าเขากำลัง...)" value="${this.esc(os.labels || '')}">
          <input id="m-os-questions" class="na-input" autocomplete="off" data-lpignore="true" placeholder="4. คำถาม What / How 3 ข้อ" value="${this.esc(os.questions || '')}">
          <input id="m-os-ackerman" class="na-input" autocomplete="off" data-lpignore="true" placeholder="5. แผนตัวเลข Ackerman & ของแถมที่ไม่ใช่เงิน" value="${this.esc(os.ackerman || '')}">
        </div>
        <div style="margin-top:12px;">
          <button type="button" id="m-os-save" class="na-btn na-btn--sage">💾 บันทึกข้อมูล</button>
        </div>
      `);
      document.getElementById('m-os-save').addEventListener('click', () => {
        this.state.oneSheet = {
          goal: document.getElementById('m-os-goal').value,
          audit: document.getElementById('m-os-audit').value,
          labels: document.getElementById('m-os-labels').value,
          questions: document.getElementById('m-os-questions').value,
          ackerman: document.getElementById('m-os-ackerman').value
        };
        this.saveState();
        this.media.playSfx('correct');
        this.toast('บันทึก One-Sheet เรียบร้อยแล้วครับ');
        this.closeModal();
      });
    }

    formatBold(s) {
      return this.esc(s).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
    }

    esc(s) {
      return String(s || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
    }
  }

  document.addEventListener('DOMContentLoaded', () => {
    global.negotiationCourse = new NegotiationVideoCourse();
  });
})(window);
