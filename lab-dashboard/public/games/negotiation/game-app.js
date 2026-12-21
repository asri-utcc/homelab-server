/* Never Split the Difference — Interactive Tactical Academy Controller */
(function (global) {
  'use strict';

  const STORAGE_KEY = 'wahid_negotiation_academy_v1';

  const CHAPTER_SHORT_NAMES = [
    'บทนำ', 'Empathy', 'Mirroring', 'Labeling', 'คำว่า "ไม่"', 'ถูกต้องเลย',
    'Fair & ตัวเลข', 'What / How', 'Execution', 'Ackerman', 'หงส์ดำ', 'ข้อวิจารณ์'
  ];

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
      voiceId: 'vachana:th_m_1',
      voiceEnabled: true,
      sfxEnabled: true
    };
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return defaults;
      const parsed = JSON.parse(raw);
      return { ...defaults, ...parsed };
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

  class NegotiationAcademyApp {
    constructor() {
      this.chapters = []
        .concat(global.NEGOTIATION_CHAPTERS_PART_1 || [])
        .concat(global.NEGOTIATION_CHAPTERS_PART_2 || []);
      this.state = loadState();
      this.audio = new global.TacticalAudioEngine();
      this.audio.voiceId = this.state.voiceId || 'vachana:th_m_1';
      this.audio.voiceEnabled = this.state.voiceEnabled !== false;
      this.audio.sfxEnabled = this.state.sfxEnabled !== false;

      this.screen = 'welcome'; // 'welcome' | 'play'
      this.chapterIdx = Math.min(this.chapters.length - 1, Math.max(0, Number(this.state.lastChapterId) || 0));
      this.phase = 'intro'; // 'intro' | 'pretest' | 'feedback' | 'lesson'
      this.beatIdx = 0;
      this.currentQuestion = null;
      this.shuffledChoices = [];
      this.selectedChoice = null;
      this.drillResults = {};
      this.silenceTimerId = null;
      this.silenceElapsed = 0;
      this.ackMode = 'buyer';
      this.ackTarget = 10000;

      this.root = document.getElementById('na-app');
      this.modalEl = document.getElementById('na-modal-backdrop');
      this.modalBody = document.getElementById('na-modal-body');
      this.modalTitle = document.getElementById('na-modal-title');
      this.theater = null;

      this.audio.onSpeakingChange = (speaking) => {
        if (this.theater) this.theater.setSpeaking(speaking);
      };

      this.bindGlobalEvents();
      this.render();
    }

    saveState() {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(this.state));
      } catch (_) {}
    }

    getRankLabel() {
      const n = this.state.completedChapters.length;
      if (n >= 12) return 'Black Swan Master';
      if (n >= 8) return 'Lead FBI Negotiator';
      if (n >= 4) return 'Tactical Listener';
      return 'Field Recruit';
    }

    bindGlobalEvents() {
      document.addEventListener('keydown', (e) => {
        if (this.modalEl && this.modalEl.classList.contains('is-open')) {
          if (e.key === 'Escape') this.closeModal();
          return;
        }
        if (this.screen !== 'play') return;
        const tag = (e.target && e.target.tagName) || '';
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

        if (this.phase === 'pretest' && ['1', '2', '3', '4'].includes(e.key)) {
          const idx = Number(e.key) - 1;
          if (this.shuffledChoices[idx]) this.answerPreTest(idx);
        } else if (this.phase === 'intro' && e.key === 'ArrowRight') {
          this.nextIntroBeat();
        } else if (this.phase === 'intro' && e.key === 'ArrowLeft') {
          this.prevIntroBeat();
        }
      });

      const btnMap = document.getElementById('btn-mission-map');
      const btnPhrase = document.getElementById('btn-phrasebook');
      const btn7Day = document.getElementById('btn-7day');
      const btnReset = document.getElementById('btn-reset-progress');
      const voiceSel = document.getElementById('sel-voice');
      const btnSfx = document.getElementById('btn-sfx-toggle');

      if (btnMap) btnMap.addEventListener('click', () => this.openMissionMap());
      if (btnPhrase) btnPhrase.addEventListener('click', () => this.openPhrasebook());
      if (btn7Day) btn7Day.addEventListener('click', () => this.openSevenDayPlan());
      if (btnReset) btnReset.addEventListener('click', () => this.resetProgressWithUndo());
      if (voiceSel) {
        voiceSel.value = this.state.voiceEnabled ? this.state.voiceId : 'off';
        voiceSel.addEventListener('change', () => {
          if (voiceSel.value === 'off') {
            this.state.voiceEnabled = false;
            this.audio.voiceEnabled = false;
            this.audio.stopVoice();
          } else {
            this.state.voiceEnabled = true;
            this.state.voiceId = voiceSel.value;
            this.audio.voiceEnabled = true;
            this.audio.voiceId = voiceSel.value;
          }
          this.saveState();
          this.toast('อัปเดตเสียงพากย์ของวาฮิดเรียบร้อยขอรับ');
        });
      }
      if (btnSfx) {
        const syncSfxLabel = () => {
          btnSfx.textContent = this.audio.sfxEnabled ? '🔔 ซาวด์: เปิด' : '🔕 ซาวด์: ปิด';
          btnSfx.setAttribute('aria-pressed', String(this.audio.sfxEnabled));
        };
        syncSfxLabel();
        btnSfx.addEventListener('click', () => {
          this.audio.sfxEnabled = !this.audio.sfxEnabled;
          this.state.sfxEnabled = this.audio.sfxEnabled;
          this.saveState();
          syncSfxLabel();
          if (this.audio.sfxEnabled) this.audio.playSfx('click');
        });
      }

      const closeBtn = document.getElementById('na-modal-close');
      if (closeBtn) closeBtn.addEventListener('click', () => this.closeModal());
      if (this.modalEl) {
        this.modalEl.addEventListener('click', (e) => {
          if (e.target === this.modalEl) this.closeModal();
        });
      }
    }

    toast(msg, type = 'ok') {
      if (global.LabUX && typeof global.LabUX.toast === 'function') {
        global.LabUX.toast(msg, { type });
      }
    }

    resetProgressWithUndo() {
      const snapshot = JSON.stringify(this.state);
      const clearNow = () => {
        this.state = {
          ...this.state,
          xp: 0,
          completedChapters: [],
          seenQuestions: {},
          lastChapterId: 0,
          sevenDays: {}
        };
        this.saveState();
        this.chapterIdx = 0;
        this.render();
      };
      clearNow();
      if (global.LabUX && typeof global.LabUX.undoable === 'function') {
        global.LabUX.undoable('รีเซ็ตความคืบหน้าการเรียนแล้ว', () => {}, {
          onUndo: () => {
            try {
              this.state = JSON.parse(snapshot);
              this.saveState();
              this.render();
              this.toast('กู้คืนความคืบหน้าเดิมแล้วขอรับ');
            } catch (_) {}
          }
        });
      }
    }

    startChapter(idx, forcePhase = 'intro') {
      this.audio.stopVoice();
      this.clearSilenceTimer();
      this.chapterIdx = Math.max(0, Math.min(this.chapters.length - 1, idx));
      this.state.lastChapterId = this.chapterIdx;
      this.saveState();
      this.screen = 'play';
      this.phase = forcePhase;
      this.beatIdx = 0;
      this.selectedChoice = null;
      this.currentQuestion = null;
      this.audio.playSfx('projector');
      if (forcePhase === 'pretest') {
        this.pickRandomQuestion();
      }
      this.render();
    }

    pickRandomQuestion() {
      const ch = this.chapters[this.chapterIdx];
      const bank = ch.preTests || [];
      if (!bank.length) return;
      const seenMap = this.state.seenQuestions || {};
      let seen = Array.isArray(seenMap[ch.id]) ? seenMap[ch.id].slice() : [];
      let pool = bank.filter((q) => !seen.includes(q.id));
      if (!pool.length) {
        seen = [];
        pool = bank.slice();
      }
      // Avoid repeating the exact same question immediately if bank > 1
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

    prevIntroBeat() {
      if (this.beatIdx > 0) {
        this.audio.playSfx('click');
        this.beatIdx -= 1;
        this.render();
      }
    }

    nextIntroBeat() {
      const ch = this.chapters[this.chapterIdx];
      this.audio.playSfx('click');
      if (this.beatIdx + 1 < ch.introBeats.length) {
        this.beatIdx += 1;
        this.render();
      } else {
        this.enterPreTest();
      }
    }

    enterPreTest() {
      this.audio.stopVoice();
      this.audio.playSfx('projector');
      this.phase = 'pretest';
      this.selectedChoice = null;
      this.pickRandomQuestion();
      this.render();
    }

    answerPreTest(choiceIdx) {
      const choice = this.shuffledChoices[choiceIdx];
      if (!choice) return;
      this.selectedChoice = choice;
      this.phase = 'feedback';
      if (choice.isCorrect) {
        this.audio.playSfx('correct');
        this.state.xp = (this.state.xp || 0) + 100;
        this.saveState();
      } else {
        this.audio.playSfx('wrong');
      }
      this.render();
    }

    enterLesson() {
      this.audio.stopVoice();
      this.audio.playSfx('unlock');
      this.phase = 'lesson';
      const ch = this.chapters[this.chapterIdx];
      if (!this.state.completedChapters.includes(ch.id)) {
        this.state.completedChapters = [...this.state.completedChapters, ch.id];
        this.state.xp = (this.state.xp || 0) + 150;
        this.saveState();
      }
      this.render();
    }

    clearSilenceTimer() {
      if (this.silenceTimerId) {
        clearInterval(this.silenceTimerId);
        this.silenceTimerId = null;
      }
    }

    updateTopHud() {
      const pill = document.getElementById('na-rank-pill');
      if (pill) {
        pill.textContent = `${this.getRankLabel()} · ${this.state.completedChapters.length}/${this.chapters.length} บท · ${this.state.xp} XP`;
      }
    }

    render() {
      this.updateTopHud();
      if (!this.root) return;
      if (this.screen === 'welcome') {
        this.renderWelcome();
      } else {
        this.renderPlayStage();
      }
    }

    renderWelcome() {
      const doneCount = this.state.completedChapters.length;
      const resumeCh = this.chapters[this.chapterIdx] || this.chapters[0];
      this.root.innerHTML = `
        <section class="na-welcome">
          <div>
            <span class="na-welcome-tag">Interactive Tactical Game · Never Split the Difference</span>
            <h2>ห้องยุทธวิธีเจรจา: เรียนรู้ผ่านฉากจำลองและด่านทดสอบ</h2>
            <p>
              บ่าวได้แปลงองค์ความรู้ทั้งหมดจากหนังสือ <em>Never Split the Difference</em> เป็นเกมฝึกยุทธวิธี
              ครบทั้ง <strong>12 บทเรียน (บทนำ + 10 บทหลัก + ข้อวิจารณ์)</strong> พร้อมคลังโจทย์ <strong>${this.chapters.reduce((s, c) => s + c.preTests.length, 0)} สถานการณ์จริง</strong> ที่จะสุ่มเปลี่ยนตัวอย่างไม่ซ้ำกันทุกครั้งที่เปิดเล่นขอรับ
            </p>
            <div class="na-welcome-actions">
              <button type="button" id="btn-start-fresh" class="na-btn na-btn--primary">
                ▶ ${doneCount > 0 ? 'เริ่มจากบทล่าสุด (' + resumeCh.code + ')' : 'เริ่มภารกิจบทแรกทันที'}
              </button>
              ${doneCount > 0 ? '<button type="button" id="btn-start-ch0" class="na-btn">↺ เริ่มใหม่ตั้งแต่บทนำ</button>' : ''}
              <button type="button" id="btn-open-map-hero" class="na-btn na-btn--ghost">🗺️ เลือกบทเรียนเอง</button>
            </div>
          </div>

          <aside class="na-dossier-preview">
            <h3>ขั้นตอนการฝึกในแต่ละบท</h3>
            <ol class="na-dossier-list">
              <li><strong>วิดีโอกราฟิกเกริ่นนำ:</strong> ชมฉากแอนิเมชันพร้อมเสียงบรรยายของวาฮิด</li>
              <li><strong>ทดสอบก่อนเรียน (สุ่มโจทย์):</strong> เจอสถานการณ์จำลองที่เปลี่ยนไปทุกรอบ</li>
              <li><strong>วิเคราะห์เหตุผล &amp; ปรับ Mindset:</strong> ตอบถูกอธิบายเหตุผลและเข้าบทเรียนทันที ตอบผิดช่วยปรับกรอบความคิดให้ถูกต้อง</li>
              <li><strong>สรุปแก่นวิชา &amp; เครื่องมือฝึกจริง:</strong> จับเวลาเงียบ 4 วิ, สูตร Ackerman, และ One-Sheet</li>
            </ol>
          </aside>
        </section>
      `;

      document.getElementById('btn-start-fresh').addEventListener('click', () => {
        this.startChapter(this.chapterIdx, 'intro');
      });
      const ch0Btn = document.getElementById('btn-start-ch0');
      if (ch0Btn) ch0Btn.addEventListener('click', () => this.startChapter(0, 'intro'));
      document.getElementById('btn-open-map-hero').addEventListener('click', () => this.openMissionMap());
    }

    renderPlayStage() {
      const ch = this.chapters[this.chapterIdx];
      const stripHtml = this.chapters.map((c, idx) => {
        const isDone = this.state.completedChapters.includes(c.id);
        const isCur = idx === this.chapterIdx;
        const shortName = CHAPTER_SHORT_NAMES[idx] || c.code;
        return `<button type="button" class="na-chap-chip ${isCur ? 'is-current' : ''} ${isDone ? 'is-done' : ''}" data-chap-idx="${idx}">
          ${isDone ? '✓' : idx} <span>${this.esc(shortName)}</span>
        </button>`;
      }).join('');

      this.root.innerHTML = `
        <nav class="na-chapter-strip" aria-label="แผนที่บทเรียน">${stripHtml}</nav>
        <div id="na-theater-mount"></div>
        <section id="na-deck-mount" class="na-panel"></section>
      `;

      this.root.querySelectorAll('[data-chap-idx]').forEach((btn) => {
        btn.addEventListener('click', () => {
          this.startChapter(Number(btn.getAttribute('data-chap-idx')), 'intro');
        });
      });

      this.theater = new global.SceneTheater(document.getElementById('na-theater-mount'));
      const deck = document.getElementById('na-deck-mount');

      if (this.phase === 'intro') this.renderIntroPhase(ch, deck);
      else if (this.phase === 'pretest') this.renderPreTestPhase(ch, deck);
      else if (this.phase === 'feedback') this.renderFeedbackPhase(ch, deck);
      else if (this.phase === 'lesson') this.renderLessonPhase(ch, deck);
    }

    renderIntroPhase(ch, deck) {
      const beat = ch.introBeats[this.beatIdx] || ch.introBeats[0];
      this.theater.render({
        chapterCode: ch.code,
        phaseLabel: `ฉากนำ · ${ch.title}`,
        sceneType: ch.sceneType,
        headline: beat.headline,
        visualNote: beat.visualNote,
        caption: beat.caption,
        beatIdx: this.beatIdx,
        totalBeats: ch.introBeats.length,
        statusTone: 'neutral'
      });

      const nextBeat = ch.introBeats[this.beatIdx + 1];
      if (nextBeat) this.audio.prefetch(nextBeat.narration);

      deck.innerHTML = `
        <div class="na-narration-box">
          <strong>วาฮิดบรรยาย:</strong> ${this.esc(beat.narration)}
        </div>
        <div class="na-controls-bar">
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            <button type="button" id="btn-replay-voice" class="na-btn">🔊 ฟังเสียงบรรยายซ้ำ</button>
            ${this.beatIdx > 0 ? '<button type="button" id="btn-prev-beat" class="na-btn">◀ ฉากก่อนหน้า</button>' : ''}
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            <button type="button" id="btn-skip-test" class="na-btn na-btn--ghost">ข้ามไปทดสอบก่อนเรียน</button>
            <button type="button" id="btn-next-beat" class="na-btn na-btn--primary">
              ${this.beatIdx + 1 < ch.introBeats.length ? 'ฉากถัดไป ▶' : 'เข้าสู่แบบทดสอบก่อนเรียน ▶'}
            </button>
          </div>
        </div>
      `;

      document.getElementById('btn-replay-voice').addEventListener('click', () => this.audio.speak(beat.narration));
      const prevBtn = document.getElementById('btn-prev-beat');
      if (prevBtn) prevBtn.addEventListener('click', () => this.prevIntroBeat());
      document.getElementById('btn-next-beat').addEventListener('click', () => this.nextIntroBeat());
      document.getElementById('btn-skip-test').addEventListener('click', () => this.enterPreTest());

      this.audio.speak(beat.narration);
    }

    renderPreTestPhase(ch, deck) {
      const q = this.currentQuestion;
      this.theater.render({
        chapterCode: ch.code,
        phaseLabel: 'ด่านทดสอบก่อนเรียน (Pre-Test)',
        sceneType: ch.sceneType,
        headline: ch.title,
        visualNote: `${q.badge} · สุ่มจากคลัง ${ch.preTests.length} กรณีศึกษา`,
        caption: 'เลือกแนวทางที่คิดว่าได้ผลที่สุด — กดปุ่มตัวเลข 1–3 หรือคลิกตัวเลือกด้านล่าง',
        beatIdx: 0,
        totalBeats: 1,
        statusTone: 'neutral',
        compact: true
      });

      const choicesHtml = this.shuffledChoices.map((c, idx) => `
        <button type="button" class="na-choice-btn" data-choice-idx="${idx}">
          <span class="na-choice-key">${idx + 1}</span>
          <span>${this.esc(c.text)}</span>
        </button>
      `).join('');

      deck.innerHTML = `
        <div class="na-scenario-header">
          <span class="na-badge">${this.esc(q.badge)}</span>
          <button type="button" id="btn-reroll-test" class="na-btn na-btn--ghost">🎲 สุ่มตัวอย่างใหม่ในบทนี้</button>
        </div>
        <div class="na-scenario-context">${this.formatBold(q.context)}</div>
        <h3 class="na-question-prompt">${this.esc(q.prompt)}</h3>
        <div class="na-choices">${choicesHtml}</div>
        <div style="margin-top:14px;display:flex;justify-content:space-between;flex-wrap:wrap;gap:8px;">
          <button type="button" id="btn-back-intro" class="na-btn na-btn--ghost">◀ ดูฉากเกริ่นนำอีกครั้ง</button>
          <button type="button" id="btn-speak-question" class="na-btn">🔊 ให้อ่านสถานการณ์</button>
        </div>
      `;

      deck.querySelectorAll('[data-choice-idx]').forEach((btn) => {
        btn.addEventListener('click', () => this.answerPreTest(Number(btn.getAttribute('data-choice-idx'))));
      });
      document.getElementById('btn-reroll-test').addEventListener('click', () => {
        this.audio.playSfx('projector');
        this.pickRandomQuestion();
        this.render();
      });
      document.getElementById('btn-back-intro').addEventListener('click', () => {
        this.phase = 'intro';
        this.beatIdx = 0;
        this.render();
      });
      document.getElementById('btn-speak-question').addEventListener('click', () => {
        this.audio.speak(`${q.context} ${q.prompt}`);
      });

      this.audio.speak(`${q.badge} ${q.prompt}`);
    }

    renderFeedbackPhase(ch, deck) {
      const c = this.selectedChoice;
      const isOk = Boolean(c && c.isCorrect);
      this.theater.render({
        chapterCode: ch.code,
        phaseLabel: isOk ? 'ผ่านด่านทดสอบ — วิเคราะห์เหตุผล' : 'ปรับแก้กรอบความคิด (Mindset Correction)',
        sceneType: ch.sceneType,
        headline: isOk ? 'วิเคราะห์ได้เฉียบคมมากขอรับ!' : 'ระวังกับดักความคิดในจังหวะนี้ขอรับ',
        visualNote: isOk ? '✓ เลือกกลยุทธ์ตรงหลัก Tactical Empathy' : '✕ ลองดูปฏิกิริยาและเหตุผลทางจิตวิทยาด้านล่าง',
        caption: c.counterpartReply,
        beatIdx: 0,
        totalBeats: 1,
        statusTone: isOk ? 'correct' : 'wrong',
        compact: true
      });

      const spokenFeedback = `${isOk ? 'ถูกต้องขอรับ' : 'ยังไม่ตรงจุดขอรับ'} ${c.why} ${c.mindsetShift}`;

      deck.innerHTML = `
        <div class="na-feedback-banner ${isOk ? 'is-correct' : 'is-wrong'}">
          <div style="font-size:24px;">${isOk ? '✅' : '🧭'}</div>
          <div>
            <strong>${isOk ? 'ตอบถูกต้อง (+100 XP) — พร้อมเข้าสู่บทเรียนทันที' : 'ตอบผิด — มาปรับแก้กรอบความคิดกันก่อนเข้าบทเรียนครับ'}</strong>
            <div style="font-size:13.5px;color:var(--ink-muted);">ตัวเลือกที่นายท่านเลือก: ${this.esc(c.text)}</div>
          </div>
        </div>

        <div class="na-feedback-grid">
          <div class="na-fb-card">
            <h4>ปฏิกิริยาของคู่สนทนาทันที</h4>
            <div>${this.esc(c.counterpartReply)}</div>
          </div>
          <div class="na-fb-card">
            <h4>${isOk ? 'เหตุผลที่วิธีนี้ได้ผลจริง' : 'เหตุใดตัวเลือกนี้จึงพลาดเป้า'}</h4>
            <div>${this.esc(c.why)}</div>
          </div>
          <div class="na-fb-card is-mindset">
            <h4>การปรับกรอบความคิด (Mindset Shift)</h4>
            <div>${this.esc(c.mindsetShift)}</div>
          </div>
        </div>

        <div class="na-controls-bar">
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            <button type="button" id="btn-replay-fb" class="na-btn">🔊 ฟังคำอธิบายซ้ำ</button>
            <button type="button" id="btn-retry-other" class="na-btn">🎲 ลองสุ่มโจทย์ข้ออื่นในบทนี้</button>
          </div>
          <button type="button" id="btn-go-lesson" class="na-btn ${isOk ? 'na-btn--sage' : 'na-btn--primary'}">
            ${isOk ? 'เข้าสู่บทเรียนหลักทันที ▶' : 'เข้าใจแล้ว · เข้าสู่บทเรียนหลัก ▶'}
          </button>
        </div>
      `;

      document.getElementById('btn-replay-fb').addEventListener('click', () => this.audio.speak(spokenFeedback));
      document.getElementById('btn-retry-other').addEventListener('click', () => this.enterPreTest());
      document.getElementById('btn-go-lesson').addEventListener('click', () => this.enterLesson());

      this.audio.speak(spokenFeedback);
    }

    renderLessonPhase(ch, deck) {
      this.theater.render({
        chapterCode: ch.code,
        phaseLabel: `เนื้อหาบทเรียน · ${ch.accentLabel}`,
        sceneType: ch.sceneType,
        headline: ch.title,
        visualNote: ch.subtitle,
        caption: 'สรุปแก่นความรู้สำคัญและแบบฝึกโต้ตอบประจำบท',
        beatIdx: ch.introBeats.length - 1,
        totalBeats: ch.introBeats.length,
        statusTone: 'correct',
        compact: true
      });

      const cardsHtml = ch.lessonPoints.map((pt) => `
        <article class="na-lesson-card">
          <div class="na-lesson-tag">${this.esc(pt.tag)}</div>
          <h3>${this.esc(pt.title)}</h3>
          <p>${this.esc(pt.body)}</p>
        </article>
      `).join('');

      const drillsHtml = (ch.postDrills || []).map((d) => this.renderDrillHtml(d)).join('');
      const hasNext = this.chapterIdx + 1 < this.chapters.length;

      deck.innerHTML = `
        <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px;margin-bottom:14px;">
          <div>
            <span class="na-badge">✓ บันทึกความคืบหน้าบทนี้แล้ว (+150 XP)</span>
          </div>
          <button type="button" id="btn-speak-lesson" class="na-btn">🔊 ให้วาฮิดสรุปบทเรียนให้ฟัง</button>
        </div>

        <div class="na-lesson-grid">${cardsHtml}</div>
        ${drillsHtml}

        <div class="na-controls-bar">
          <button type="button" id="btn-more-quiz" class="na-btn">🎲 ฝึกทำข้อสอบบทนี้เพิ่มอีกข้อ</button>
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            ${this.chapterIdx > 0 ? '<button type="button" id="btn-prev-chap" class="na-btn na-btn--ghost">◀ บทก่อนหน้า</button>' : ''}
            ${hasNext
              ? `<button type="button" id="btn-next-chap" class="na-btn na-btn--primary">ไปบทถัดไป (${this.chapters[this.chapterIdx + 1].code}) ▶</button>`
              : `<button type="button" id="btn-complete-course" class="na-btn na-btn--sage">🏆 ดูสรุปภารกิจทั้งหมด</button>`}
          </div>
        </div>
      `;

      document.getElementById('btn-speak-lesson').addEventListener('click', () => {
        const text = ch.lessonPoints.map((p) => `${p.title}. ${p.body}`).join(' ');
        this.audio.speak(`สรุปแก่นสำคัญของ${ch.title}ขอรับ ${text}`);
      });
      document.getElementById('btn-more-quiz').addEventListener('click', () => this.enterPreTest());
      const prevBtn = document.getElementById('btn-prev-chap');
      if (prevBtn) prevBtn.addEventListener('click', () => this.startChapter(this.chapterIdx - 1, 'intro'));
      const nextBtn = document.getElementById('btn-next-chap');
      if (nextBtn) nextBtn.addEventListener('click', () => this.startChapter(this.chapterIdx + 1, 'intro'));
      const finBtn = document.getElementById('btn-complete-course');
      if (finBtn) finBtn.addEventListener('click', () => this.openMissionMap());

      this.bindDrills(ch);
    }

    renderDrillHtml(drill) {
      if (drill.type === 'silence_timer') {
        return `
          <div class="na-drill-box">
            <h3>⏱️ ${this.esc(drill.title)}</h3>
            <p style="margin:0 0 12px;color:var(--ink-muted);font-size:14px;">${this.esc(drill.instruction)}</p>
            <div style="display:flex;align-items:center;gap:14px;flex-wrap:wrap;">
              <button type="button" id="btn-silence-start" class="na-btn na-btn--primary">เริ่มจับเวลาเงียบ 4 วินาที</button>
              <span id="silence-readout" style="font-family:var(--font-mono);font-size:18px;color:var(--accent-amber);">0.0 / 4.0 วินาที</span>
            </div>
            <div id="silence-status" style="margin-top:8px;font-size:13.5px;color:#8ee0b7;"></div>
          </div>
        `;
      }
      if (drill.type === 'mini_quiz') {
        const opts = drill.options.map((o, i) => `
          <button type="button" class="na-choice-btn" data-mini-drill="${drill.id}" data-mini-idx="${i}">
            <span class="na-choice-key">${i + 1}</span>
            <span>${this.esc(o.text)}</span>
          </button>
        `).join('');
        return `
          <div class="na-drill-box">
            <h3>🎯 ${this.esc(drill.title)}</h3>
            <p style="margin:0 0 10px;font-weight:600;">${this.esc(drill.question)}</p>
            <div class="na-choices">${opts}</div>
            <div id="mini-res-${drill.id}" style="margin-top:10px;font-size:14px;"></div>
          </div>
        `;
      }
      if (drill.type === 'ackerman_calc') {
        const steps = this.computeAckermanSteps(this.ackTarget, this.ackMode);
        return `
          <div class="na-drill-box">
            <h3>🧮 ${this.esc(drill.title)}</h3>
            <p style="margin:0 0 10px;color:var(--ink-muted);font-size:14px;">${this.esc(drill.instruction)}</p>
            <div class="na-ackerman-row">
              <select id="sel-ack-mode" class="na-select" aria-label="ฝั่งการเจรจา">
                <option value="buyer" ${this.ackMode === 'buyer' ? 'selected' : ''}>ฝั่งผู้ซื้อ (65% → 85% → 95% → 100%)</option>
                <option value="seller" ${this.ackMode === 'seller' ? 'selected' : ''}>ฝั่งผู้ขายสมมาตร (135% → 115% → 105% → 100%)</option>
              </select>
              <input id="inp-ack-target" type="number" class="na-input" value="${this.ackTarget}" min="100" step="100" autocomplete="off" data-lpignore="true" placeholder="ราคาเป้าหมาย (บาท)">
              <button type="button" id="btn-ack-calc" class="na-btn na-btn--primary">คำนวณแผน</button>
            </div>
            <div id="ack-steps-out" class="na-ack-steps">${steps}</div>
          </div>
        `;
      }
      if (drill.type === 'one_sheet_builder') {
        const os = this.state.oneSheet || {};
        return `
          <div class="na-drill-box">
            <h3>📋 ${this.esc(drill.title)}</h3>
            <p style="margin:0 0 12px;color:var(--ink-muted);font-size:14px;">${this.esc(drill.instruction)}</p>
            <div style="display:grid;gap:10px;">
              <input id="os-goal" class="na-input" autocomplete="off" data-lpignore="true" placeholder="1. เป้าหมายจริง / เส้นถอย (Walk-away point)" value="${this.esc(os.goal || '')}">
              <input id="os-audit" class="na-input" autocomplete="off" data-lpignore="true" placeholder="2. Accusation Audit (ข้อครหาที่อีกฝ่ายอาจคิดต่อเรา)" value="${this.esc(os.audit || '')}">
              <input id="os-labels" class="na-input" autocomplete="off" data-lpignore="true" placeholder="3. Labeling ที่เตรียมไว้ (ดูเหมือนว่าเขากำลังกังวล...)" value="${this.esc(os.labels || '')}">
              <input id="os-questions" class="na-input" autocomplete="off" data-lpignore="true" placeholder="4. คำถาม What / How ที่เตรียมไว้ 3 ข้อ" value="${this.esc(os.questions || '')}">
              <input id="os-ackerman" class="na-input" autocomplete="off" data-lpignore="true" placeholder="5. ตัวเลข Ackerman & ของแถมที่ไม่ใช่เงิน" value="${this.esc(os.ackerman || '')}">
              <div>
                <button type="button" id="btn-save-onesheet" class="na-btn na-btn--sage">💾 บันทึกแผ่นเตรียมตัว One-Sheet</button>
              </div>
            </div>
          </div>
        `;
      }
      return '';
    }

    computeAckermanSteps(target, mode) {
      const t = Math.max(100, Number(target) || 10000);
      const pcts = mode === 'seller' ? [1.35, 1.15, 1.05, 1.0] : [0.65, 0.85, 0.95, 1.0];
      const labels = mode === 'seller'
        ? ['เปิดเกม (135%)', 'ขยับลด 1 (115%)', 'ขยับลด 2 (105%)', 'ปิดดีล (100% เลขไม่กลม)']
        : ['เปิดเกม (65%)', 'ขยับ 1 (85%)', 'ขยับ 2 (95%)', 'ปิดดีล (100% เลขไม่กลม)'];
      return pcts.map((p, i) => {
        let val = Math.round(t * p);
        if (i === 3) {
          val = mode === 'seller' ? Math.max(1, val - 50) : Math.max(1, val - 30);
        }
        const extra = i === 3
          ? (mode === 'seller' ? '+ แถมบริการดูแล/คู่มือ' : '+ ขอส่งฟรี/ประกันเพิ่ม')
          : 'รอเขาเสนอสวนก่อนขยับ';
        return `<div class="na-ack-step">
          <div style="font-size:12px;color:var(--ink-muted);">${labels[i]}</div>
          <strong>${val.toLocaleString('th-TH')} ฿</strong>
          <div style="font-size:12px;color:#8ee0b7;">${extra}</div>
        </div>`;
      }).join('');
    }

    bindDrills(ch) {
      const silBtn = document.getElementById('btn-silence-start');
      if (silBtn) {
        silBtn.addEventListener('click', () => {
          this.clearSilenceTimer();
          this.silenceElapsed = 0;
          const readEl = document.getElementById('silence-readout');
          const statEl = document.getElementById('silence-status');
          statEl.textContent = 'กำลังนับความเงียบ... ห้ามพูดแทรกคู่สนทนาเด็ดขาดครับ!';
          this.audio.playSfx('tick');
          this.silenceTimerId = setInterval(() => {
            this.silenceElapsed += 0.2;
            if (readEl) readEl.textContent = `${Math.min(4.0, this.silenceElapsed).toFixed(1)} / 4.0 วินาที`;
            if (this.silenceElapsed >= 4.0) {
              this.clearSilenceTimer();
              this.audio.playSfx('correct');
              if (statEl) statEl.textContent = '✓ ครบ 4 วินาทีสมบูรณ์! สังเกตไหมครับว่าความเงียบ 4 วินาทีนานพอที่จะบีบให้อีกฝ่ายต้องเปิดข้อมูลออกมาเอง';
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
          const out = document.getElementById(`mini-res-${dId}`);
          if (opt.isCorrect) this.audio.playSfx('correct');
          else this.audio.playSfx('wrong');
          if (out) {
            out.innerHTML = `<div class="na-feedback-banner ${opt.isCorrect ? 'is-correct' : 'is-wrong'}" style="margin:0;">
              <div><strong>${opt.isCorrect ? '✓ ถูกต้อง' : '✕ ลองดูใหม่'}</strong> — ${this.esc(opt.feedback)}</div>
            </div>`;
          }
          this.audio.speak(opt.feedback);
        });
      });

      const ackBtn = document.getElementById('btn-ack-calc');
      if (ackBtn) {
        const recalc = () => {
          const m = document.getElementById('sel-ack-mode').value;
          const t = Number(document.getElementById('inp-ack-target').value) || 10000;
          this.ackMode = m;
          this.ackTarget = t;
          document.getElementById('ack-steps-out').innerHTML = this.computeAckermanSteps(t, m);
          this.audio.playSfx('click');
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
          this.audio.playSfx('correct');
          this.toast('บันทึก Negotiation One-Sheet ลงเครื่องเรียบร้อยขอรับ');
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

    openMissionMap() {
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
      this.openModal(`แผนที่บทเรียนทั้ง 12 บท (${this.state.completedChapters.length}/12)`, `<div class="na-map-grid">${cards}</div>`);
      this.modalBody.querySelectorAll('[data-jump-chap]').forEach((b) => {
        b.addEventListener('click', () => {
          this.closeModal();
          this.startChapter(Number(b.getAttribute('data-jump-chap')), 'intro');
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
            if (item) this.audio.speak(item.th);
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
          if (cb.checked) this.audio.playSfx('correct');
        });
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
    global.negotiationGame = new NegotiationAcademyApp();
  });
})(window);
