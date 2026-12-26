(function () {
  'use strict';

  const SE = window.SnookerEngine;
  if (!SE) {
    console.error('[SnookerUI] SnookerEngine not loaded');
    return;
  }

  const TABLE = SE.TABLE;
  const POCKETS = SE.POCKETS;
  const SPOTS = SE.SPOTS;

  const STATS_KEY = 'homelab_snooker_stats_v1';
  const SOUND_KEY = 'homelab_snooker_sound_v1';

  // ---------------------------------------------------------------------------
  // 1. Game Zone Registry & Hub Lobby
  // ---------------------------------------------------------------------------
  function readJsonStat(key) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : null;
    } catch (_) {
      return null;
    }
  }

  const GAME_CATEGORIES = [
    { id: 'all', label: '✨ ทั้งหมด' },
    { id: 'brain', label: '🧠 ฝึกสมอง' },
    { id: 'arcade', label: '⚡ แอ็กชัน' },
    { id: 'puzzle', label: '🧩 คลายเครียด' },
    { id: 'club', label: '🏛️ กระดาน & คลับ' },
  ];
  let activeCategory = 'all';

  const GAME_CATALOG = [
    {
      id: 'nonogram',
      category: 'brain',
      colors: ['#e879f9', '#7c3aed'],
      title: 'Pixel Logic — ภาพปริศนา',
      subtitle: 'ระบายช่องตามตัวเลขใบ้เพื่อเผยภาพลับ • ตรรกะล้วน ไม่ต้องเดา • 5×5 ถึง 15×15',
      icon: '🎨',
      badge: 'ใหม่ · ฝึกตรรกะ',
      isNew: true,
      featured: true,
      status: 'playable',
      launchUrl: '/games/nonogram.html',
      getStatText: () => {
        const s = readJsonStat('homelab_nonogram_stats_v1');
        return s && s.solved > 0 ? `🏆 ไขภาพสำเร็จ ${s.solved} ภาพ` : '40+ ภาพ • สุ่มไม่จำกัด • คำใบ้อัจฉริยะ';
      },
      tags: ['Nonogram', 'ตรรกะล้วน', 'คำตอบเดียว', 'ลากระบายได้'],
    },
    {
      id: 'unblock',
      category: 'brain',
      colors: ['#fb7185', '#f59e0b'],
      title: 'Unblock Jam — ถอดรหัสรถติด',
      subtitle: 'เลื่อนรถให้รถแดงหลุดออกจากลานจอด • 4 ระดับ • ด่านเซียนต้องวางแผนล่วงหน้า 30+ ตา',
      icon: '🚗',
      badge: 'ใหม่ · วางแผน',
      isNew: true,
      featured: true,
      status: 'playable',
      launchUrl: '/games/unblock.html',
      getStatText: () => {
        const s = readJsonStat('homelab_unblock_stats_v1');
        const n = s && s.levels ? Object.keys(s.levels).length : 0;
        return n > 0 ? `🏆 ผ่านแล้ว ${n} ด่าน • ⭐ ${s.stars || 0}` : '120 ด่าน • เฉลยด้วย AI • ย้อนได้ไม่จำกัด';
      },
      tags: ['Rush Hour', 'วางแผนล่วงหน้า', 'มีเฉลย AI', 'ลากนิ้ว'],
    },
    {
      id: 'sudoku',
      category: 'brain',
      colors: ['#38bdf8', '#6366f1'],
      title: 'Sudoku Zen',
      subtitle: 'ปริศนาตัวเลข 9×9 คำตอบเดียวแน่นอน • จดโน้ต • คำใบ้ • 4 ระดับถึงเซียน',
      icon: '🔢',
      badge: 'ตรรกะตัวเลข',
      featured: true,
      status: 'playable',
      launchUrl: '/games/sudoku.html',
      getStatText: () => {
        const s = readJsonStat('homelab_sudoku_stats_v1');
        return s && s.solved > 0 ? `🏆 ไขสำเร็จ ${s.solved} กระดาน` : '4 ระดับ • เซฟอัตโนมัติ';
      },
      tags: ['ปริศนาตัวเลข', 'จดโน้ตได้', 'โหมด Zen'],
    },
    {
      id: 'reversi',
      category: 'club',
      colors: ['#34d399', '#0ea5e9'],
      title: 'Jade Reversi',
      subtitle: 'โอเทลโล่ 8×8 พลิกหมาก 3D • AI 3 ระดับถึง Minimax • เล่น 2 คนได้',
      icon: '⚪',
      badge: 'กลยุทธ์',
      status: 'playable',
      launchUrl: '/games/reversi.html',
      getStatText: () => {
        const s = readJsonStat('homelab_reversi_stats_v1');
        return s && s.wins > 0 ? `🏆 ชนะแล้ว ${s.wins} กระดาน` : 'AI 3 ระดับ • เล่น 2 คน';
      },
      tags: ['กระดาน 8×8', 'AI Minimax', 'เล่น 2 คน'],
    },
    {
      id: 'brick-breaker',
      category: 'arcade',
      colors: ['#22d3ee', '#a855f7'],
      title: 'Neon Brick Breaker',
      subtitle: 'ตีบล็อกนีออน 60fps • 6 ด่าน • Multi-ball / เลเซอร์ / ระเบิด',
      icon: '🌌',
      badge: 'อาร์เคด',
      status: 'playable',
      launchUrl: '/games/brick-breaker.html',
      getStatText: () => {
        const s = readJsonStat('homelab_brick_stats_v1');
        return s && s.bestScore > 0 ? `🏆 ${s.bestScore} แต้ม • ด่าน ${s.maxLevel || 1}` : '6 ด่าน • Power-ups 5 แบบ';
      },
      tags: ['แอ็กชัน 60fps', 'Power-ups', 'Haptics'],
    },
    {
      id: 'orbit-pulse',
      category: 'arcade',
      colors: ['#2dd4bf', '#8b5cf6'],
      title: 'Orbit Pulse',
      subtitle: 'เกมจับจังหวะเล่นมือเดียว • แตะตรงโซนเรืองแสงสร้างคอมโบ Fever',
      icon: '🪐',
      badge: 'มือเดียว',
      status: 'playable',
      launchUrl: '/games/orbit-pulse.html',
      getStatText: () => {
        const s = readJsonStat('homelab_orbit_stats_v1');
        return s && s.bestScore > 0 ? `🏆 ${s.bestScore} • คอมโบ ${s.maxCombo || 0}x` : 'โหมด Arcade & Zen';
      },
      tags: ['จับจังหวะ', 'Aurora Fever', 'เล่นมือเดียว'],
    },
    {
      id: 'zen-2048',
      category: 'puzzle',
      colors: ['#fbbf24', '#f97316'],
      title: '2048 Sunset',
      subtitle: 'ปัดรวมแผ่นตัวเลขให้ถึง 2048 • ย้อนกลับได้ 5 ตา • โหมดไม่รู้จบ',
      icon: '✨',
      badge: 'เล่นง่าย',
      status: 'playable',
      launchUrl: '/games/2048.html',
      getStatText: () => {
        const s = readJsonStat('homelab_2048_stats_v1');
        return s && s.bestScore > 0 ? `🏆 ${s.bestScore} แต้ม • สูงสุด ${s.maxTile || 0}` : 'Undo 5 ตา • ปัดนิ้วได้';
      },
      tags: ['รวมตัวเลข', 'Undo 5 ตา', 'ปัดนิ้ว'],
    },
    {
      id: 'block-puzzle',
      category: 'puzzle',
      colors: ['#f472b6', '#fb923c'],
      title: 'Block Candy 8×8',
      subtitle: 'วางบล็อกเติมแถวแนวนอน-แนวตั้งให้เคลียร์ • ไม่จับเวลา เล่นเพลิน',
      icon: '🧱',
      badge: 'คลายเครียด',
      status: 'playable',
      launchUrl: '/games/block-puzzle.html',
      getStatText: () => {
        const s = readJsonStat('homelab_block_stats_v1');
        return s && s.bestScore > 0 ? `🏆 ${s.bestScore} แต้ม • ${s.totalLines || 0} แถว` : 'ลากวางหรือแตะวาง';
      },
      tags: ['ต่อบล็อก', 'ไม่จับเวลา', 'คอมโบ'],
    },
    {
      id: 'memory-match',
      category: 'puzzle',
      colors: ['#c084fc', '#f472b6'],
      title: 'Memory Bloom',
      subtitle: 'พลิกการ์ดจับคู่ 3 ธีม (ธรรมชาติ / คาเฟ่ / อวกาศ) • 3 ขนาดกระดาน',
      icon: '🃏',
      badge: 'ฝึกความจำ',
      status: 'playable',
      launchUrl: '/games/memory-match.html',
      getStatText: () => {
        const s = readJsonStat('homelab_memory_stats_v1');
        return s && s.gamesWon > 0 ? `🏆 ผ่านแล้ว ${s.gamesWon} รอบ` : '3 ธีม • 4×3 ถึง 6×4';
      },
      tags: ['ฝึกความจำ', '3 ธีม', 'พลิกการ์ด 3D'],
    },
    {
      id: 'snooker',
      category: 'club',
      colors: ['#10b981', '#065f46'],
      title: 'Championship Snooker',
      subtitle: 'สนุกเกอร์มาตรฐาน WPBSA • ฟิสิกส์จริง + เส้นช่วยเล็ง + AI 3 ระดับ',
      icon: '🎱',
      badge: 'คลับ',
      status: 'playable',
      tags: ['ฟิสิกส์จริง', 'Spin & English', 'เล่น 2 คน'],
    },
    {
      id: 'iron-dominion',
      category: 'club',
      colors: ['#f59e0b', '#7c2d12'],
      title: 'Iron Dominion 3D',
      subtitle: 'เกมสร้างฐานวางแผนสงคราม 3D • 6 อารยธรรม • ช้างศึก-ม้าศึก-ป้อมปราการ',
      icon: '🏰',
      badge: '3D RTS',
      status: 'playable',
      launchUrl: '/war/',
      statText: 'ออนไลน์ • เซฟบนคลาวด์',
      tags: ['3D RTS', '6 อารยธรรม', 'สร้างฐาน'],
    },
    {
      id: 'valoria-rpg',
      category: 'club',
      colors: ['#f43f5e', '#7e22ce'],
      title: 'Valoria Online RPG',
      subtitle: 'ผจญภัย 8 อาณาจักร • 6 สายอาชีพ • 108 มอนสเตอร์ • Auto-Bot',
      icon: '⚔️',
      badge: 'Action RPG',
      status: 'playable',
      launchUrl: '/rpg/',
      statText: 'ออนไลน์ • เซฟบนคลาวด์ 4 ช่อง',
      tags: ['2.5D RPG', '6 อาชีพ', 'Auto-Bot'],
    },
    {
      id: '8ball',
      category: 'club',
      colors: ['#94a3b8', '#334155'],
      title: '8-Ball Pool',
      subtitle: 'พูล 8 ลูกคลาสสิก • แข่งขันสนุก เล่นเร็ว',
      icon: '🟡',
      badge: 'เร็วๆ นี้',
      status: 'coming_soon',
      tags: ['กำลังพัฒนา'],
    },
  ];

  function loadStats() {
    try {
      const raw = localStorage.getItem(STATS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        return {
          highBreak: Number(parsed.highBreak) || 0,
          framesWon: Number(parsed.framesWon) || 0,
          framesPlayed: Number(parsed.framesPlayed) || 0,
        };
      }
    } catch (_) {}
    return { highBreak: 0, framesWon: 0, framesPlayed: 0 };
  }

  function saveStats(stats) {
    try {
      localStorage.setItem(STATS_KEY, JSON.stringify(stats));
    } catch (_) {}
  }

  function loadSoundEnabled() {
    try {
      const v = localStorage.getItem(SOUND_KEY);
      return v === null ? true : v === '1';
    } catch (_) {
      return true;
    }
  }

  function saveSoundEnabled(enabled) {
    try {
      localStorage.setItem(SOUND_KEY, enabled ? '1' : '0');
    } catch (_) {}
  }

  // ---------------------------------------------------------------------------
  // 2. Web Audio Procedural Sound Synthesizer
  // ---------------------------------------------------------------------------
  class SoundSynth {
    constructor() {
      this.ctx = null;
      this.enabled = loadSoundEnabled();
      this.noiseBuffer = null;
    }

    ensureCtx() {
      if (!this.enabled) return null;
      if (!this.ctx) {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return null;
        this.ctx = new AC();
      }
      if (this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      if (!this.noiseBuffer && this.ctx) {
        const len = Math.floor(this.ctx.sampleRate * 0.6);
        const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
        const data = buf.getChannelData(0);
        for (let i = 0; i < len; i++) {
          data[i] = Math.random() * 2 - 1;
        }
        this.noiseBuffer = buf;
      }
      return this.ctx;
    }

    playCueHit(power) {
      const ctx = this.ensureCtx();
      if (!ctx) return;
      const now = ctx.currentTime;
      const vol = Math.min(1, Math.max(0.15, power));

      // Low thock
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(210, now);
      osc.frequency.exponentialRampToValueAtTime(65, now + 0.055);
      gain.gain.setValueAtTime(0.32 * vol, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.065);
      osc.connect(gain).connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.07);

      // Chalk tip crisp transient
      if (this.noiseBuffer) {
        const src = ctx.createBufferSource();
        src.buffer = this.noiseBuffer;
        const bp = ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.setValueAtTime(2200, now);
        bp.Q.setValueAtTime(2.5, now);
        const ng = ctx.createGain();
        ng.gain.setValueAtTime(0.18 * vol, now);
        ng.gain.exponentialRampToValueAtTime(0.001, now + 0.03);
        src.connect(bp).connect(ng).connect(ctx.destination);
        src.start(now);
        src.stop(now + 0.035);
      }
    }

    playBallClack(intensity) {
      const ctx = this.ensureCtx();
      if (!ctx) return;
      const now = ctx.currentTime;
      const vol = Math.min(0.9, Math.max(0.08, intensity));

      // Phenolic resin dual-resonance
      const freqs = [2850, 4620];
      freqs.forEach((f, idx) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(f + (Math.random() - 0.5) * 140, now);
        gain.gain.setValueAtTime((idx === 0 ? 0.24 : 0.14) * vol, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.042);
        osc.connect(gain).connect(ctx.destination);
        osc.start(now);
        osc.stop(now + 0.048);
      });
    }

    playCushionThud(intensity) {
      const ctx = this.ensureCtx();
      if (!ctx) return;
      const now = ctx.currentTime;
      const vol = Math.min(0.85, Math.max(0.08, intensity));

      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(145, now);
      osc.frequency.exponentialRampToValueAtTime(52, now + 0.08);
      gain.gain.setValueAtTime(0.28 * vol, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
      osc.connect(gain).connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.095);
    }

    playPocketDrop() {
      const ctx = this.ensureCtx();
      if (!ctx) return;
      const now = ctx.currentTime;

      [0, 0.075].forEach((offset, idx) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(idx === 0 ? 120 : 92, now + offset);
        osc.frequency.exponentialRampToValueAtTime(48, now + offset + 0.09);
        gain.gain.setValueAtTime(idx === 0 ? 0.26 : 0.16, now + offset);
        gain.gain.exponentialRampToValueAtTime(0.001, now + offset + 0.1);
        osc.connect(gain).connect(ctx.destination);
        osc.start(now + offset);
        osc.stop(now + offset + 0.11);
      });
    }

    playApplause(level = 1) {
      const ctx = this.ensureCtx();
      if (!ctx || !this.noiseBuffer) return;
      const now = ctx.currentTime;
      const dur = level >= 2 ? 0.55 : 0.35;

      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(1400, now);
      bp.Q.setValueAtTime(0.8, now);
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.11, now + 0.06);
      gain.gain.exponentialRampToValueAtTime(0.001, now + dur);
      src.connect(bp).connect(gain).connect(ctx.destination);
      src.start(now);
      src.stop(now + dur + 0.02);
    }
  }

  // ---------------------------------------------------------------------------
  // 3. Ball Visual Palette & Offscreen Felt Texture
  // ---------------------------------------------------------------------------
  const BALL_PALETTE = {
    cue: { base: '#f7f4e9', mid: '#e7e0cb', dark: '#a89f84', label: 'ขาว' },
    red: { base: '#e12638', mid: '#a81220', dark: '#54060d', label: 'แดง' },
    yellow: { base: '#ffe249', mid: '#d9a912', dark: '#7c5b04', label: 'เหลือง' },
    green: { base: '#27c268', mid: '#128240', dark: '#07401e', label: 'เขียว' },
    brown: { base: '#b06435', mid: '#783c19', dark: '#3e1c09', label: 'น้ำตาล' },
    blue: { base: '#3489ff', mid: '#1554b5', dark: '#08275c', label: 'น้ำเงิน' },
    pink: { base: '#ff8fb8', mid: '#d65285', dark: '#6d1f3e', label: 'ชมพู' },
    black: { base: '#383d47', mid: '#191c22', dark: '#060709', label: 'ดำ' },
  };

  function createFeltPattern(ctx) {
    const tile = document.createElement('canvas');
    tile.width = 96;
    tile.height = 96;
    const tctx = tile.getContext('2d');
    tctx.fillStyle = '#0e5b37';
    tctx.fillRect(0, 0, 96, 96);

    // Subtle Strachan cloth weave
    for (let y = 0; y < 96; y += 2) {
      for (let x = 0; x < 96; x += 2) {
        const n = (Math.sin(x * 12.9898 + y * 78.233) * 43758.5453) % 1;
        const alpha = Math.abs(n) * 0.045;
        tctx.fillStyle = n > 0 ? `rgba(255,255,255,${alpha})` : `rgba(0,0,0,${alpha * 1.2})`;
        tctx.fillRect(x, y, 2, 2);
      }
    }
    return ctx.createPattern(tile, 'repeat');
  }

  // ---------------------------------------------------------------------------
  // 4. Main Application Controller
  // ---------------------------------------------------------------------------
  const sound = new SoundSynth();
  let stats = loadStats();

  const dom = {
    hubView: document.getElementById('game-hub-view'),
    stageView: document.getElementById('game-stage-view'),
    catalogGrid: document.getElementById('game-catalog-grid'),
    hubStatsSummary: document.getElementById('hub-stats-summary'),
    hubFilterBar: document.getElementById('hub-filter-bar'),
    canvasWrap: document.getElementById('snooker-canvas-wrap'),
    canvas: document.getElementById('snooker-canvas'),
    btnBackHub: document.getElementById('btn-back-hub'),
    btnSoundToggle: document.getElementById('btn-sound-toggle'),
    btnRulesModal: document.getElementById('btn-rules-modal'),
    btnCloseRules: document.getElementById('btn-close-rules'),
    rulesModal: document.getElementById('rules-modal'),
    btnFullscreen: document.getElementById('btn-fullscreen'),
    btnFitTable: document.getElementById('btn-fit-table'),
    btnFitFloat: document.getElementById('btn-fit-float'),
    fitHud: document.getElementById('fit-hud'),
    fitTopbar: document.getElementById('fit-topbar'),
    fitScoreP1: document.getElementById('fit-score-p1'),
    fitScoreP2: document.getElementById('fit-score-p2'),
    fitTarget: document.getElementById('fit-target'),
    btnFitFineLeft: document.getElementById('btn-fit-fine-left'),
    btnFitFineRight: document.getElementById('btn-fit-fine-right'),
    fitPowerSlider: document.getElementById('fit-power-slider'),
    fitPowerValue: document.getElementById('fit-power-value'),
    btnFitShoot: document.getElementById('btn-fit-shoot'),
    btnFitExit: document.getElementById('btn-fit-exit'),
    ctrlMode: document.getElementById('ctrl-mode'),
    ctrlAiLevel: document.getElementById('ctrl-ai-level'),
    ctrlRack: document.getElementById('ctrl-rack'),
    ctrlAimAssist: document.getElementById('ctrl-aim-assist'),
    btnNewFrame: document.getElementById('btn-new-frame'),
    btnConcede: document.getElementById('btn-concede'),
    btnRepositionCue: document.getElementById('btn-reposition-cue'),
    sbP1Card: document.getElementById('sb-p1-card'),
    sbP2Card: document.getElementById('sb-p2-card'),
    sbP1Name: document.getElementById('sb-p1-name'),
    sbP2Name: document.getElementById('sb-p2-name'),
    sbP1Score: document.getElementById('sb-p1-score'),
    sbP2Score: document.getElementById('sb-p2-score'),
    sbP1Frames: document.getElementById('sb-p1-frames'),
    sbP2Frames: document.getElementById('sb-p2-frames'),
    sbBreakVal: document.getElementById('sb-break-val'),
    sbHighBreakVal: document.getElementById('sb-high-break-val'),
    sbRemainingVal: document.getElementById('sb-remaining-val'),
    sbTargetPill: document.getElementById('sb-target-pill'),
    sbStatusBanner: document.getElementById('sb-status-banner'),
    pottedTray: document.getElementById('snooker-potted-tray'),
    toast: document.getElementById('snooker-toast'),
    powerSlider: document.getElementById('power-slider'),
    powerValue: document.getElementById('power-value'),
    btnShoot: document.getElementById('btn-shoot'),
    btnFineLeft: document.getElementById('btn-fine-left'),
    btnFineRight: document.getElementById('btn-fine-right'),
    spinPad: document.getElementById('spin-pad'),
    spinDot: document.getElementById('spin-dot'),
    spinLabel: document.getElementById('spin-label'),
    btnSpinReset: document.getElementById('btn-spin-reset'),
    frameModal: document.getElementById('snooker-frame-modal'),
    frameModalTitle: document.getElementById('frame-modal-title'),
    frameModalBody: document.getElementById('frame-modal-body'),
    btnModalNewFrame: document.getElementById('btn-modal-new-frame'),
    btnModalBackHub: document.getElementById('btn-modal-back-hub'),
  };

  const ctx = dom.canvas ? dom.canvas.getContext('2d') : null;
  let feltPattern = ctx ? createFeltPattern(ctx) : null;

  // Game & UI state
  let game = SE.createGame({ mode: 'ai', aiLevel: 'medium', rack: 15 });
  let aimAssistLevel = 'full';
  let aimAngle = 0;
  let powerPct = dom.powerSlider ? Number(dom.powerSlider.value) : 45; // 1..100
  let tableFit = false;
  let tableRotated = false;
  let fitEnteredFullscreen = false;
  let fitHintShown = false;
  let spinX = 0;
  let spinY = 0;
  let pointerPos = { x: 217, y: 290 };
  let isDraggingShot = false;
  let isTouchAiming = false;
  let isPlacingCueDrag = false;
  let activePointerId = null;
  let dragStart = null;
  let touchAimLastAngle = 0;
  let dragPowerPct = 0;
  let cueStrikeAnim = 0; // 0..1 follow-through
  let pocketAnims = []; // { x, y, type, progress }
  let aiThinkingTimer = null;
  let toastTimer = null;
  let lastFrameTs = performance.now();
  let dpr = 1;
  let canvasScale = 1;

  function setVisible(el, visible) {
    if (!el) return;
    el.classList.toggle('hidden', !visible);
    el.hidden = !visible;
  }

  // ---------------------------------------------------------------------------
  // 5. Hub Rendering (XSS-safe DOM creation)
  // ---------------------------------------------------------------------------
  function launchCatalogItem(item) {
    window.GameShell?.haptic?.('tap');
    if (item.launchUrl) {
      window.location.href = item.launchUrl;
    } else {
      openSnookerStage();
    }
  }

  function catalogStatText(item) {
    return (typeof item.getStatText === 'function' ? item.getStatText() : item.statText)
      || `🏆 High Break ${stats.highBreak} • ชนะ ${stats.framesWon} เฟรม`;
  }

  function renderFeatured() {
    const wrap = document.getElementById('hub-featured');
    if (!wrap) return;
    wrap.textContent = '';
    GAME_CATALOG.filter((g) => g.featured && g.status === 'playable').forEach((item) => {
      const card = document.createElement('button');
      card.type = 'button';
      card.className = 'feat-card';
      card.style.setProperty('--c1', item.colors[0]);
      card.style.setProperty('--c2', item.colors[1]);

      const icon = document.createElement('span');
      icon.className = 'feat-card__icon';
      icon.setAttribute('aria-hidden', 'true');
      icon.textContent = item.icon;

      const badge = document.createElement('span');
      badge.className = 'feat-card__badge';
      badge.textContent = item.isNew ? `🆕 ${item.badge}` : item.badge;

      const title = document.createElement('h4');
      title.className = 'feat-card__title';
      title.textContent = item.title;

      const sub = document.createElement('p');
      sub.className = 'feat-card__sub';
      sub.textContent = catalogStatText(item);

      const cta = document.createElement('span');
      cta.className = 'feat-card__cta';
      cta.textContent = 'เล่นเลย ▶';

      card.append(icon, badge, title, sub, cta);
      card.addEventListener('click', () => launchCatalogItem(item));
      wrap.appendChild(card);
    });
  }

  function renderHub() {
    if (!dom.catalogGrid) return;
    dom.catalogGrid.textContent = '';

    if (dom.hubFilterBar) {
      dom.hubFilterBar.textContent = '';
      GAME_CATEGORIES.forEach((cat) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `gz-filter-pill${activeCategory === cat.id ? ' is-active' : ''}`;
        btn.setAttribute('role', 'tab');
        btn.setAttribute('aria-selected', activeCategory === cat.id ? 'true' : 'false');
        btn.textContent = cat.label;
        btn.addEventListener('click', () => {
          activeCategory = cat.id;
          window.GameShell?.haptic?.('tap');
          renderHub();
        });
        dom.hubFilterBar.appendChild(btn);
      });
    }

    if (dom.hubStatsSummary) {
      const playableCount = GAME_CATALOG.filter((g) => g.status === 'playable').length;
      const unblockStats = readJsonStat('homelab_unblock_stats_v1');
      const totalWins =
        (stats.framesWon || 0) +
        (readJsonStat('homelab_sudoku_stats_v1')?.solved || 0) +
        (readJsonStat('homelab_memory_stats_v1')?.gamesWon || 0) +
        (readJsonStat('homelab_reversi_stats_v1')?.wins || 0) +
        (readJsonStat('homelab_nonogram_stats_v1')?.solved || 0) +
        (unblockStats && unblockStats.levels ? Object.keys(unblockStats.levels).length : 0);
      const topArcade = Math.max(
        readJsonStat('homelab_brick_stats_v1')?.bestScore || 0,
        readJsonStat('homelab_orbit_stats_v1')?.bestScore || 0,
        readJsonStat('homelab_block_stats_v1')?.bestScore || 0,
        readJsonStat('homelab_2048_stats_v1')?.bestScore || 0
      );
      dom.hubStatsSummary.textContent = '';
      const pills = [
        ['🎮 พร้อมเล่น', `${playableCount} เกม`],
        ['🏆 ชัยชนะรวม', `${totalWins}`],
        ['⚡ แต้มสูงสุด', topArcade > 0 ? topArcade.toLocaleString('th-TH') : String(stats.highBreak)],
      ];
      pills.forEach(([label, val], idx) => {
        const pill = document.createElement('div');
        pill.className = `gz-stat${idx === 0 ? ' gz-stat--acc' : ''}`;
        const span = document.createElement('span');
        span.textContent = label;
        const strong = document.createElement('strong');
        strong.textContent = val;
        pill.append(span, strong);
        dom.hubStatsSummary.appendChild(pill);
      });
    }

    renderFeatured();

    const filtered = activeCategory === 'all'
      ? GAME_CATALOG
      : GAME_CATALOG.filter((g) => g.category === activeCategory);

    filtered.forEach((item) => {
      const playable = item.status === 'playable';
      const card = document.createElement('article');
      card.className = `game-card ${playable ? 'is-playable' : 'is-coming-soon'}`;
      card.style.setProperty('--c1', item.colors[0]);
      card.style.setProperty('--c2', item.colors[1]);

      const art = document.createElement('div');
      art.className = 'game-card__art';
      const icon = document.createElement('span');
      icon.className = 'game-card__icon';
      icon.setAttribute('aria-hidden', 'true');
      icon.textContent = item.icon;
      const badge = document.createElement('span');
      badge.className = `game-card__badge${item.isNew ? ' is-new' : ''}`;
      badge.textContent = item.badge;
      art.append(icon, badge);

      const body = document.createElement('div');
      body.className = 'game-card__body';

      const title = document.createElement('h3');
      title.className = 'game-card__title';
      title.textContent = item.title;

      const sub = document.createElement('p');
      sub.className = 'game-card__sub';
      sub.textContent = item.subtitle;

      const tagsWrap = document.createElement('div');
      tagsWrap.className = 'game-card__tags';
      item.tags.forEach((t) => {
        const tag = document.createElement('span');
        tag.className = 'game-card__tag';
        tag.textContent = t;
        tagsWrap.appendChild(tag);
      });

      const statLine = document.createElement('div');
      statLine.className = 'game-card__stat';
      statLine.textContent = playable ? catalogStatText(item) : '🛠️ กำลังพัฒนา';

      body.append(title, sub, tagsWrap, statLine);
      card.append(art, body);

      if (playable) {
        card.setAttribute('role', 'link');
        card.tabIndex = 0;
        card.setAttribute('aria-label', `เล่น ${item.title}`);
        card.addEventListener('click', () => launchCatalogItem(item));
        card.addEventListener('keydown', (e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            launchCatalogItem(item);
          }
        });
      }

      dom.catalogGrid.appendChild(card);
    });
  }

  const appbarTitle = document.querySelector('.gz-appbar h1');
  const appbarDefaultTitle = appbarTitle ? appbarTitle.textContent : '';

  function openSnookerStage() {
    document.body.classList.add('is-snooker');
    if (appbarTitle) appbarTitle.textContent = 'Championship Snooker';
    setVisible(dom.hubView, false);
    setVisible(dom.stageView, true);
    setVisible(dom.btnBackHub, true);
    if (window.location.hash !== '#snooker') {
      history.replaceState(null, '', '#snooker');
    }
    resizeCanvas();
    updateHud();
    if (!fitHintShown && typeof window.innerWidth === 'number' && window.innerWidth <= 900) {
      fitHintShown = true;
      showToast('แตะ ⤢ เพื่อขยายโต๊ะพอดีจอ', 'info');
    }
    try {
      window.HomelabAndroid?.setKeepScreenOn?.(true);
    } catch (_) {}
  }

  function backToHub() {
    clearAiTimer();
    if (tableFit) setTableFit(false);
    try {
      window.HomelabAndroid?.setKeepScreenOn?.(false);
    } catch (_) {}
    setVisible(dom.stageView, false);
    setVisible(dom.btnBackHub, false);
    setVisible(dom.hubView, true);
    document.body.classList.remove('is-snooker');
    if (appbarTitle) appbarTitle.textContent = appbarDefaultTitle;
    if (window.location.hash === '#snooker') {
      history.replaceState(null, '', window.location.pathname + window.location.search);
    }
    renderHub();
  }

  // ---------------------------------------------------------------------------
  // 6. Canvas Sizing & Coordinate Mapping
  // ---------------------------------------------------------------------------
  function syncPowerUi(pct) {
    powerPct = pct;
    if (dom.powerSlider) dom.powerSlider.value = String(pct);
    if (dom.powerValue) dom.powerValue.textContent = `${pct}%`;
    if (dom.fitPowerSlider) dom.fitPowerSlider.value = String(pct);
    if (dom.fitPowerValue) dom.fitPowerValue.textContent = `${pct}%`;
  }

  function setTableFit(on) {
    tableFit = Boolean(on);
    if (dom.stageView?.classList) {
      dom.stageView.classList.toggle('is-table-fit', tableFit);
    }
    if (document.body?.classList) {
      document.body.classList.toggle('gz-table-fit', tableFit);
    }
    if (dom.btnFitTable) {
      dom.btnFitTable.setAttribute('aria-pressed', tableFit ? 'true' : 'false');
      dom.btnFitTable.textContent = tableFit ? '↩' : '🔍';
    }
    if (tableFit) {
      syncPowerUi(powerPct);
      try {
        const fsPromise = document.documentElement?.requestFullscreen?.({ navigationUI: 'hide' });
        if (fsPromise && typeof fsPromise.then === 'function') {
          fsPromise
            .then(() => {
              fitEnteredFullscreen = true;
              try {
                window.screen?.orientation?.lock?.('landscape')?.catch?.(() => {});
              } catch (_) {}
            })
            .catch(() => {});
        }
      } catch (_) {}
    } else {
      if (fitEnteredFullscreen && document.fullscreenElement) {
        try {
          document.exitFullscreen?.()?.catch?.(() => {});
        } catch (_) {}
      }
      fitEnteredFullscreen = false;
      try {
        window.screen?.orientation?.unlock?.();
      } catch (_) {}
    }
    resizeCanvas();
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(resizeCanvas);
    }
    setTimeout(resizeCanvas, 250);
  }

  function resizeCanvas() {
    if (!dom.canvas || !dom.canvasWrap) return;
    const aspect = TABLE.height / TABLE.width;
    let cssW;
    let cssH;

    if (tableFit && typeof window.innerWidth === 'number' && typeof window.innerHeight === 'number') {
      const vw = window.visualViewport?.width || window.innerWidth;
      const vh = window.visualViewport?.height || window.innerHeight;
      const availW = Math.max(220, vw - 10);
      const availH = Math.max(220, vh - 102);
      tableRotated = vh > vw * 1.15;
      if (tableRotated) {
        cssW = Math.floor(Math.min(availH, availW / aspect));
      } else {
        cssW = Math.floor(Math.min(availW, availH / aspect));
      }
      cssH = Math.round(cssW * aspect);
    } else {
      tableRotated = false;
      const rect = dom.canvasWrap.getBoundingClientRect();
      const innerW = dom.canvasWrap.clientWidth || rect.width;
      const maxW = Math.max(240, Math.floor(innerW));
      cssW = maxW;
      cssH = Math.round(cssW * aspect);
    }

    dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    dom.canvas.style.width = `${cssW}px`;
    dom.canvas.style.height = `${cssH}px`;
    dom.canvas.style.transform = tableRotated ? 'rotate(90deg)' : '';
    dom.canvas.width = Math.round(cssW * dpr);
    dom.canvas.height = Math.round(cssH * dpr);
    canvasScale = cssW / TABLE.width;
  }

  function clientToTable(clientX, clientY) {
    const rect = dom.canvas.getBoundingClientRect();
    if (tableRotated) {
      const u = (clientY - rect.top) / rect.height;
      const v = (rect.left + rect.width - clientX) / rect.width;
      return { x: u * TABLE.width, y: v * TABLE.height };
    }
    const x = ((clientX - rect.left) / rect.width) * TABLE.width;
    const y = ((clientY - rect.top) / rect.height) * TABLE.height;
    return { x, y };
  }

  // ---------------------------------------------------------------------------
  // 7. Toast & Modal Helpers
  // ---------------------------------------------------------------------------
  function showToast(msg, tone = 'info') {
    if (!dom.toast) return;
    dom.toast.textContent = msg;
    dom.toast.className = `snooker-toast is-visible tone-${tone}`;
    setVisible(dom.toast, true);
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      dom.toast.classList.remove('is-visible');
      setVisible(dom.toast, false);
    }, 2600);
  }

  function updateSoundButton() {
    if (!dom.btnSoundToggle) return;
    dom.btnSoundToggle.textContent = sound.enabled ? '🔊' : '🔇';
  }

  // ---------------------------------------------------------------------------
  // 8. HUD & Scoreboard Updates
  // ---------------------------------------------------------------------------
  function formatTargetLabel(state) {
    if (state.respottedBlack) return 'ชิงดำ (Black)';
    if (state.targetMode === 'red') return 'ลูกแดง (1 แต้ม)';
    if (state.targetMode === 'color') return 'เลือกสี (2-7 แต้ม)';
    const order = SE.COLOR_ORDER;
    const color = order[state.clearanceIndex] || 'black';
    const pal = BALL_PALETTE[color];
    const val = SE.BALL_VALUES[color] || 7;
    return `เก็บสี: ${pal ? pal.label : color} (${val})`;
  }

  function updateHud() {
    const p1 = game.players[0];
    const p2 = game.players[1];
    if (dom.sbP1Name) dom.sbP1Name.textContent = p1.name;
    if (dom.sbP2Name) dom.sbP2Name.textContent = p2.name;
    if (dom.sbP1Score) dom.sbP1Score.textContent = String(p1.score);
    if (dom.sbP2Score) dom.sbP2Score.textContent = String(p2.score);
    if (dom.sbP1Frames) dom.sbP1Frames.textContent = `เฟรม: ${p1.framesWon ?? 0}`;
    if (dom.sbP2Frames) dom.sbP2Frames.textContent = `เฟรม: ${p2.framesWon ?? 0}`;

    if (dom.sbP1Card) {
      dom.sbP1Card.classList.toggle('sb-player--active', game.activePlayer === 0);
      dom.sbP1Card.classList.toggle('is-active', game.activePlayer === 0);
    }
    if (dom.sbP2Card) {
      dom.sbP2Card.classList.toggle('sb-player--active', game.activePlayer === 1);
      dom.sbP2Card.classList.toggle('is-active', game.activePlayer === 1);
    }

    if (dom.sbBreakVal) dom.sbBreakVal.textContent = String(game.currentBreak);
    if (dom.sbHighBreakVal) dom.sbHighBreakVal.textContent = String(stats.highBreak);
    if (dom.sbRemainingVal) dom.sbRemainingVal.textContent = String(SE.getRemainingPoints(game));
    const targetLabel = formatTargetLabel(game);
    if (dom.sbTargetPill) dom.sbTargetPill.textContent = targetLabel;
    if (dom.fitScoreP1) dom.fitScoreP1.textContent = `${game.activePlayer === 0 ? '● ' : ''}${p1.name}: ${p1.score}`;
    if (dom.fitScoreP2) dom.fitScoreP2.textContent = `${p2.name}: ${p2.score}${game.activePlayer === 1 ? ' ●' : ''}`;
    if (dom.fitTarget) dom.fitTarget.textContent = targetLabel;

    if (dom.sbStatusBanner) {
      if (game.frameOver) {
        const w = game.players[game.winner];
        dom.sbStatusBanner.textContent = `จบเฟรม • ${w ? w.name : ''} ชนะ!`;
      } else if (game.phase === 'place_cue') {
        dom.sbStatusBanner.textContent = 'แตะหรือลากวางลูกขาวในเขต D แล้วกดยืนยัน (หรือเล็งต่อได้ทันที)';
      } else if (game.phase === 'shooting') {
        dom.sbStatusBanner.textContent = 'ลูกกำลังเคลื่อนที่...';
      } else if (game.mode === 'ai' && game.activePlayer === 1) {
        dom.sbStatusBanner.textContent = 'AI กำลังวิเคราะห์โต๊ะ...';
      } else {
        dom.sbStatusBanner.textContent = `ตาของ ${game.players[game.activePlayer].name} • ลากบนโต๊ะเพื่อหมุนทิศทาง · ดึงไม้คิวหรือกดปุ่มแทง!`;
      }
    }

    if (dom.btnRepositionCue) {
      const humanTurn = !(game.mode === 'ai' && game.activePlayer === 1) && !game.frameOver;
      const canShow =
        humanTurn &&
        (game.phase === 'place_cue' ||
          (game.phase === 'aim' && game.history.length === 0) ||
          (game.phase === 'aim' && game.lastResolution && game.lastResolution.ballInHand));
      setVisible(dom.btnRepositionCue, Boolean(canShow));
      dom.btnRepositionCue.disabled = !canShow;
      dom.btnRepositionCue.textContent =
        game.phase === 'place_cue' ? '✅ ยืนยันจุดลูกขาว' : '🎯 ย้ายลูกขาวใน D';
    }
    if (dom.ctrlAiLevel) {
      dom.ctrlAiLevel.disabled = game.mode !== 'ai';
    }

    renderPottedTray();
  }

  function renderPottedTray() {
    if (!dom.pottedTray) return;
    dom.pottedTray.textContent = '';
    const recent = game.pottedInFrame.slice(-18);
    recent.forEach((type) => {
      const dot = document.createElement('span');
      dot.className = 'potted-ball-dot';
      const pal = BALL_PALETTE[type] || BALL_PALETTE.red;
      dot.style.background = `radial-gradient(circle at 32% 30%, ${pal.base}, ${pal.mid} 65%, ${pal.dark})`;
      dot.title = pal.label;
      dom.pottedTray.appendChild(dot);
    });
  }

  function updateSpinUi() {
    if (dom.spinDot) {
      const px = 50 + spinX * 42;
      const py = 50 - spinY * 42;
      dom.spinDot.style.left = `${px}%`;
      dom.spinDot.style.top = `${py}%`;
    }
    if (dom.spinLabel) {
      const parts = [];
      if (spinY > 0.18) parts.push('แทงตาม (Follow)');
      else if (spinY < -0.18) parts.push('แทงดึง (Screw)');
      if (spinX < -0.18) parts.push('ไซด์ซ้าย');
      else if (spinX > 0.18) parts.push('ไซด์ขวา');
      dom.spinLabel.textContent = parts.length ? parts.join(' + ') : 'กลางลูก (Stun)';
    }
  }

  // ---------------------------------------------------------------------------
  // 9. Shooting, AI Turn & Resolution Handling
  // ---------------------------------------------------------------------------
  function clearAiTimer() {
    if (aiThinkingTimer) {
      clearTimeout(aiThinkingTimer);
      aiThinkingTimer = null;
    }
  }

  function executeShot(angle, power01, sx, sy) {
    if (game.phase !== 'aim' && game.phase !== 'place_cue') return;
    if (game.phase === 'place_cue') {
      SE.confirmCuePlacement(game);
    }
    aimAngle = angle;
    cueStrikeAnim = 1;
    sound.playCueHit(power01);
    SE.strikeCueBall(game, { angle, power: power01, spinX: sx, spinY: sy });
    updateHud();
  }

  function scheduleAiIfNeeded() {
    clearAiTimer();
    if (game.frameOver || game.mode !== 'ai' || game.activePlayer !== 1) return;
    if (game.phase !== 'aim' && game.phase !== 'place_cue') return;

    updateHud();
    aiThinkingTimer = setTimeout(() => {
      if (game.frameOver || game.activePlayer !== 1) return;
      if (game.phase === 'place_cue') {
        SE.placeCueBall(game, TABLE.baulkX - 36, TABLE.centerY + (Math.random() - 0.5) * 60);
        SE.confirmCuePlacement(game);
      }
      const shot = SE.computeAiShot(game);
      if (shot) {
        executeShot(shot.angle, shot.power, shot.spinX || 0, shot.spinY || 0);
      }
    }, 650);
  }

  function handleShotResolved() {
    const res = game.lastResolution;
    if (!res) return;

    // Update high break stat
    if (game.currentBreak > stats.highBreak) {
      stats.highBreak = game.currentBreak;
      saveStats(stats);
    }

    if (res.foul) {
      showToast(res.summaryTh || `ฟาวล์! เสีย ${res.foulPoints || 4} แต้ม`, 'foul');
    } else if (res.pointsScored > 0) {
      if (game.currentBreak >= 50) {
        sound.playApplause(2);
        showToast(`สุดยอด! เบรก ${game.currentBreak} แต้ม 🔥`, 'great');
      } else if (game.currentBreak >= 20) {
        sound.playApplause(1);
        showToast(`เบรกสวย ${game.currentBreak} แต้ม!`, 'good');
      }
    }

    if (game.respottedBlack && !game.frameOver) {
      showToast('คะแนนเท่ากัน! ชิงดำ (Re-spotted Black)', 'info');
    }

    if (game.frameOver) {
      stats.framesPlayed += 1;
      if (game.winner === 0) {
        stats.framesWon += 1;
      }
      saveStats(stats);
      sound.playApplause(2);
      openFrameModal();
    } else {
      scheduleAiIfNeeded();
    }
    updateHud();
  }

  function openFrameModal() {
    if (!dom.frameModal) return;
    const w = game.players[game.winner];
    if (dom.frameModalTitle) {
      dom.frameModalTitle.textContent = `🏆 ${w ? w.name : ''} ชนะเฟรมนี้!`;
    }
    if (dom.frameModalBody) {
      dom.frameModalBody.textContent =
        `${game.players[0].name}: ${game.players[0].score} แต้ม  |  ${game.players[1].name}: ${game.players[1].score} แต้ม`;
    }
    setVisible(dom.frameModal, true);
  }

  // ---------------------------------------------------------------------------
  // 10. High-DPI Photorealistic Canvas 2D Renderer
  // ---------------------------------------------------------------------------
  function drawTable() {
    const W = TABLE.width;
    const H = TABLE.height;
    const C = TABLE.cushion;

    // Outer mahogany wood rail
    const woodGrad = ctx.createLinearGradient(0, 0, W, H);
    woodGrad.addColorStop(0, '#5a2e16');
    woodGrad.addColorStop(0.5, '#3b1c0c');
    woodGrad.addColorStop(1, '#261006');
    ctx.fillStyle = woodGrad;
    ctx.beginPath();
    ctx.roundRect(0, 0, W, H, 22);
    ctx.fill();

    // Subtle brass corner & middle plates
    ctx.fillStyle = '#d4af37';
    const cornerPts = [
      [8, 8],
      [W - 26, 8],
      [8, H - 26],
      [W - 26, H - 26],
    ];
    cornerPts.forEach(([x, y]) => {
      ctx.beginPath();
      ctx.roundRect(x, y, 18, 18, 5);
      ctx.fill();
    });

    // Pearl rail sights
    ctx.fillStyle = '#f3ebd3';
    for (let i = 1; i <= 3; i++) {
      const rx = TABLE.playLeft + (TABLE.playW * i) / 4;
      ctx.beginPath();
      ctx.arc(rx, C * 0.45, 2.5, 0, Math.PI * 2);
      ctx.arc(rx, H - C * 0.45, 2.5, 0, Math.PI * 2);
      ctx.fill();
    }

    // Felt surface
    ctx.save();
    ctx.beginPath();
    ctx.rect(TABLE.playLeft, TABLE.playTop, TABLE.playW, TABLE.playH);
    ctx.clip();

    ctx.fillStyle = feltPattern || '#0e5b37';
    ctx.fillRect(TABLE.playLeft, TABLE.playTop, TABLE.playW, TABLE.playH);

    // Overhead spotlight gradient
    const spot = ctx.createRadialGradient(W * 0.5, H * 0.5, 60, W * 0.5, H * 0.5, W * 0.58);
    spot.addColorStop(0, 'rgba(34, 168, 98, 0.24)');
    spot.addColorStop(0.6, 'rgba(10, 80, 46, 0.05)');
    spot.addColorStop(1, 'rgba(0, 0, 0, 0.36)');
    ctx.fillStyle = spot;
    ctx.fillRect(TABLE.playLeft, TABLE.playTop, TABLE.playW, TABLE.playH);

    // Inner cushion drop shadow
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.45)';
    ctx.lineWidth = 10;
    ctx.strokeRect(TABLE.playLeft, TABLE.playTop, TABLE.playW, TABLE.playH);

    // Baulk line & D semi-circle
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.42)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(TABLE.baulkX, TABLE.playTop);
    ctx.lineTo(TABLE.baulkX, TABLE.playBottom);
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(TABLE.baulkX, TABLE.centerY, TABLE.dRadius, Math.PI * 0.5, Math.PI * 1.5);
    ctx.stroke();

    // 6 Color spots
    ctx.fillStyle = 'rgba(255, 255, 255, 0.5)';
    Object.values(SPOTS).forEach((sp) => {
      ctx.beginPath();
      ctx.arc(sp.x, sp.y, 2.2, 0, Math.PI * 2);
      ctx.fill();
    });

    ctx.restore();

    // Cushion inner bevel
    ctx.strokeStyle = '#093d24';
    ctx.lineWidth = 2.5;
    ctx.strokeRect(TABLE.playLeft, TABLE.playTop, TABLE.playW, TABLE.playH);

    // 6 Pockets
    POCKETS.forEach((p) => {
      // Leather rim
      ctx.fillStyle = '#3b2112';
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r + 4, 0, Math.PI * 2);
      ctx.fill();

      // Deep pocket hole
      const pg = ctx.createRadialGradient(p.x, p.y, 2, p.x, p.y, p.r);
      pg.addColorStop(0, '#020203');
      pg.addColorStop(0.85, '#0b0c10');
      pg.addColorStop(1, '#1c140e');
      ctx.fillStyle = pg;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
      ctx.fill();
    });
  }

  function drawBall(x, y, type, alpha = 1, scale = 1) {
    const r = TABLE.ballR * scale;
    const pal = BALL_PALETTE[type] || BALL_PALETTE.red;

    ctx.save();
    ctx.globalAlpha = alpha;

    // Drop shadow
    ctx.fillStyle = 'rgba(0, 0, 0, 0.38)';
    ctx.beginPath();
    ctx.ellipse(x + 2.2, y + 3.2, r * 0.98, r * 0.85, 0, 0, Math.PI * 2);
    ctx.fill();

    // 3D phenolic sphere
    const grad = ctx.createRadialGradient(x - r * 0.34, y - r * 0.34, r * 0.1, x, y, r);
    grad.addColorStop(0, pal.base);
    grad.addColorStop(0.62, pal.mid);
    grad.addColorStop(1, pal.dark);

    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();

    // Specular highlight
    ctx.fillStyle = 'rgba(255, 255, 255, 0.65)';
    ctx.beginPath();
    ctx.ellipse(x - r * 0.32, y - r * 0.35, r * 0.28, r * 0.17, -Math.PI / 4, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  }

  function drawPlaceCueOverlay() {
    if (game.phase !== 'place_cue') return;
    if (game.mode === 'ai' && game.activePlayer === 1) return;

    // Highlight D zone
    ctx.save();
    ctx.strokeStyle = 'rgba(245, 196, 81, 0.85)';
    ctx.lineWidth = 2;
    ctx.setLineDash([6, 5]);
    ctx.beginPath();
    ctx.arc(TABLE.baulkX, TABLE.centerY, TABLE.dRadius, Math.PI * 0.5, Math.PI * 1.5);
    ctx.closePath();
    ctx.stroke();
    ctx.restore();

    const valid = SE.isValidCuePlacement(game, pointerPos.x, pointerPos.y);
    ctx.save();
    ctx.globalAlpha = 0.65;
    ctx.fillStyle = valid ? 'rgba(46, 204, 113, 0.35)' : 'rgba(231, 76, 60, 0.45)';
    ctx.strokeStyle = valid ? '#2ecc71' : '#e74c3c';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(pointerPos.x, pointerPos.y, TABLE.ballR + 2, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  function drawAimGuide() {
    if (aimAssistLevel === 'off') return;
    if (game.phase !== 'aim' && game.phase !== 'place_cue') return;
    if (game.mode === 'ai' && game.activePlayer === 1) return;

    const guide = SE.computeAimGuide(game, {
      angle: aimAngle,
      spinX,
      spinY,
      level: aimAssistLevel,
    });
    if (!guide || !guide.cueStart || !guide.ghost || Number.isNaN(guide.ghost.x)) return;

    ctx.save();

    // Primary aim line
    let lineColor = 'rgba(255, 255, 255, 0.6)';
    if (guide.hitType === 'ball') {
      lineColor = guide.isLegalTarget ? 'rgba(67, 233, 123, 0.88)' : 'rgba(255, 99, 132, 0.88)';
    }

    ctx.strokeStyle = lineColor;
    ctx.lineWidth = 1.7;
    ctx.setLineDash([6, 5]);
    ctx.beginPath();
    ctx.moveTo(guide.cueStart.x, guide.cueStart.y);
    ctx.lineTo(guide.ghost.x, guide.ghost.y);
    ctx.stroke();

    // Ghost ball circle
    ctx.setLineDash([]);
    ctx.strokeStyle = lineColor;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(guide.ghost.x, guide.ghost.y, TABLE.ballR, 0, Math.PI * 2);
    ctx.stroke();

    // Object ball path
    if (guide.objectPath && guide.objectPath.length >= 2) {
      ctx.strokeStyle = guide.isLegalTarget ? 'rgba(245, 196, 81, 0.9)' : 'rgba(255, 99, 132, 0.75)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(guide.objectPath[0].x, guide.objectPath[0].y);
      ctx.lineTo(guide.objectPath[1].x, guide.objectPath[1].y);
      ctx.stroke();
    }

    // Pocket highlight ring
    if (guide.objectHitsPocket && aimAssistLevel === 'full') {
      const pk = guide.objectHitsPocket;
      ctx.strokeStyle = '#f5c451';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(pk.x, pk.y, pk.r + 3, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Cue deflection path (full only)
    if (aimAssistLevel === 'full' && guide.cueDeflectPath && guide.cueDeflectPath.length >= 2) {
      ctx.strokeStyle = 'rgba(116, 185, 255, 0.8)';
      ctx.lineWidth = 1.5;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(guide.cueDeflectPath[0].x, guide.cueDeflectPath[0].y);
      ctx.lineTo(guide.cueDeflectPath[1].x, guide.cueDeflectPath[1].y);
      ctx.stroke();
    }

    // Cushion bounce path (full only)
    if (aimAssistLevel === 'full' && guide.cushionBouncePath && guide.cushionBouncePath.length >= 2) {
      const p0 = guide.cushionBouncePath[0];
      const p1 = guide.cushionBouncePath[1];
      if (!Number.isNaN(p0.x) && !Number.isNaN(p1.x)) {
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.45)';
        ctx.lineWidth = 1.3;
        ctx.setLineDash([3, 4]);
        ctx.beginPath();
        ctx.moveTo(p0.x, p0.y);
        ctx.lineTo(p1.x, p1.y);
        ctx.stroke();
      }
    }

    ctx.restore();
  }

  function drawCueStick() {
    if (game.phase !== 'aim' && game.phase !== 'place_cue' && cueStrikeAnim <= 0) return;
    const cue = game.balls.find((b) => b.type === 'cue' && !b.potted);
    if (!cue) return;

    const activePct = isDraggingShot ? dragPowerPct : powerPct;
    const pullBack = isDraggingShot ? 16 + activePct * 0.95 : 16 + activePct * 0.35;
    const strikeOffset = cueStrikeAnim > 0 ? -cueStrikeAnim * 18 : 0;
    const dist = TABLE.ballR + pullBack + strikeOffset;

    const cos = Math.cos(aimAngle);
    const sin = Math.sin(aimAngle);
    const tipX = cue.x - cos * dist;
    const tipY = cue.y - sin * dist;
    const buttX = cue.x - cos * (dist + 260);
    const buttY = cue.y - sin * (dist + 260);

    ctx.save();

    // Cue shadow
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.35)';
    ctx.lineWidth = 7;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(tipX + 4, tipY + 6);
    ctx.lineTo(buttX + 4, buttY + 6);
    ctx.stroke();

    // Ash shaft
    const shaftGrad = ctx.createLinearGradient(tipX, tipY, buttX, buttY);
    shaftGrad.addColorStop(0, '#f3dec0');
    shaftGrad.addColorStop(0.55, '#d6ad78');
    shaftGrad.addColorStop(0.56, '#231710');
    shaftGrad.addColorStop(1, '#120b07');

    ctx.strokeStyle = shaftGrad;
    ctx.lineWidth = 5.5;
    ctx.beginPath();
    ctx.moveTo(tipX, tipY);
    ctx.lineTo(buttX, buttY);
    ctx.stroke();

    // Brass ferrule
    ctx.strokeStyle = '#e0b84c';
    ctx.lineWidth = 5.5;
    ctx.beginPath();
    ctx.moveTo(tipX, tipY);
    ctx.lineTo(tipX - cos * 6, tipY - sin * 6);
    ctx.stroke();

    // Blue chalk tip
    ctx.fillStyle = '#3898ec';
    ctx.beginPath();
    ctx.arc(tipX, tipY, 2.8, 0, Math.PI * 2);
    ctx.fill();

    // Subtle touch pull-handle ring on the cue shaft (for mobile/touch clarity)
    if (!isDraggingShot && cueStrikeAnim <= 0 && !(game.mode === 'ai' && game.activePlayer === 1)) {
      const gripX = cue.x - cos * (dist + 95);
      const gripY = cue.y - sin * (dist + 95);
      ctx.save();
      ctx.strokeStyle = 'rgba(245, 196, 81, 0.55)';
      ctx.fillStyle = 'rgba(15, 23, 42, 0.55)';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(gripX, gripY, 9, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#f5c451';
      ctx.beginPath();
      ctx.arc(gripX, gripY, 2.4, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Power badge while dragging
    if (isDraggingShot && dragPowerPct > 2) {
      ctx.font = '600 13px system-ui, sans-serif';
      ctx.fillStyle = '#f5c451';
      ctx.fillText(`${Math.round(dragPowerPct)}%`, tipX - cos * 28 + 10, tipY - sin * 28 - 10);
    }

    ctx.restore();
  }

  function renderLoop(now) {
    const dt = Math.min(0.033, (now - lastFrameTs) / 1000);
    lastFrameTs = now;

    if (cueStrikeAnim > 0) {
      cueStrikeAnim = Math.max(0, cueStrikeAnim - dt * 11);
    }

    if (game.phase === 'shooting') {
      const res = SE.stepPhysics(game, dt);
      if (res.events && res.events.length) {
        res.events.forEach((ev) => {
          if (ev.type === 'ball') sound.playBallClack(ev.intensity || 0.5);
          else if (ev.type === 'cushion') sound.playCushionThud(ev.intensity || 0.4);
          else if (ev.type === 'pocket') {
            sound.playPocketDrop();
            const ballType = ev.ballType || (typeof ev.ball === 'string' && ev.ball.startsWith('red') ? 'red' : ev.ball) || 'red';
            pocketAnims.push({ x: ev.x, y: ev.y, type: ballType, progress: 0 });
          }
        });
      }
      if (!res.moving) {
        handleShotResolved();
      }
    }

    // Update pocket drop animations
    pocketAnims = pocketAnims.filter((pa) => {
      pa.progress += dt * 4.5;
      return pa.progress < 1;
    });

    if (ctx && dom.stageView && !dom.stageView.classList.contains('hidden')) {
      ctx.save();
      ctx.scale(dpr * canvasScale, dpr * canvasScale);
      drawTable();
      drawPlaceCueOverlay();
      drawAimGuide();

      // Pocketed shrink animations
      pocketAnims.forEach((pa) => {
        drawBall(pa.x, pa.y, pa.type, 1 - pa.progress, 1 - pa.progress * 0.65);
      });

      // Active balls
      game.balls.forEach((b) => {
        if (!b.potted) {
          drawBall(b.x, b.y, b.type);
        }
      });

      drawCueStick();
      ctx.restore();
    }

    if (!snookerSleeping) {
      snookerRafId = requestAnimationFrame(renderLoop);
    } else {
      snookerRafId = 0;
    }
  }

  let snookerSleeping = false;
  let snookerRafId = 0;
  if (window.GameShell && typeof window.GameShell.registerSleepHandler === 'function') {
    window.GameShell.registerSleepHandler({
      onSleep: () => {
        snookerSleeping = true;
        if (snookerRafId) {
          cancelAnimationFrame(snookerRafId);
          snookerRafId = 0;
        }
      },
      onWake: () => {
        snookerSleeping = false;
        if (!snookerRafId) {
          snookerRafId = requestAnimationFrame(renderLoop);
        }
      },
    });
  }

  // ---------------------------------------------------------------------------
  // 11. Input & Event Wiring
  // ---------------------------------------------------------------------------
  function bindEvents() {
    window.addEventListener('resize', resizeCanvas);
    window.addEventListener('orientationchange', resizeCanvas);
    window.visualViewport?.addEventListener?.('resize', resizeCanvas);
    document.addEventListener?.('fullscreenchange', resizeCanvas);
    if (typeof ResizeObserver === 'function' && dom.canvasWrap) {
      const ro = new ResizeObserver(() => resizeCanvas());
      ro.observe(dom.canvasWrap);
    }

    if (dom.btnBackHub) dom.btnBackHub.addEventListener('click', backToHub);
    if (dom.btnModalBackHub) {
      dom.btnModalBackHub.addEventListener('click', () => {
        setVisible(dom.frameModal, false);
        backToHub();
      });
    }

    if (dom.btnSoundToggle) {
      updateSoundButton();
      dom.btnSoundToggle.addEventListener('click', () => {
        sound.enabled = !sound.enabled;
        saveSoundEnabled(sound.enabled);
        updateSoundButton();
      });
    }

    if (dom.btnRulesModal && dom.rulesModal) {
      dom.btnRulesModal.addEventListener('click', () => {
        setVisible(dom.rulesModal, true);
      });
    }
    if (dom.btnCloseRules && dom.rulesModal) {
      dom.btnCloseRules.addEventListener('click', () => {
        setVisible(dom.rulesModal, false);
      });
    }
    [dom.rulesModal, dom.frameModal].forEach((modal) => {
      if (!modal) return;
      modal.addEventListener('click', (e) => {
        if (e.target && e.target.classList?.contains('gz-modal__backdrop')) {
          setVisible(modal, false);
        }
      });
    });

    if (dom.btnFullscreen && dom.stageView) {
      dom.btnFullscreen.addEventListener('click', () => {
        if (!document.fullscreenElement) {
          dom.stageView.requestFullscreen?.().catch(() => {});
        } else {
          document.exitFullscreen?.().catch(() => {});
        }
      });
    }

    if (dom.ctrlMode) {
      dom.ctrlMode.addEventListener('change', () => {
        clearAiTimer();
        game = SE.createGame({
          mode: dom.ctrlMode.value,
          aiLevel: dom.ctrlAiLevel ? dom.ctrlAiLevel.value : 'medium',
          rack: dom.ctrlRack ? Number(dom.ctrlRack.value) : 15,
        });
        updateHud();
      });
    }

    if (dom.ctrlAiLevel) {
      dom.ctrlAiLevel.addEventListener('change', () => {
        game.aiLevel = dom.ctrlAiLevel.value;
        if (game.mode === 'ai' && game.players[1]) {
          game.players[1].name = `AI (${dom.ctrlAiLevel.value.toUpperCase()})`;
          updateHud();
        }
      });
    }

    if (dom.ctrlRack) {
      dom.ctrlRack.addEventListener('change', () => {
        clearAiTimer();
        game = SE.createGame({
          mode: dom.ctrlMode ? dom.ctrlMode.value : 'ai',
          aiLevel: dom.ctrlAiLevel ? dom.ctrlAiLevel.value : 'medium',
          rack: Number(dom.ctrlRack.value),
        });
        updateHud();
      });
    }

    if (dom.ctrlAimAssist) {
      dom.ctrlAimAssist.addEventListener('change', () => {
        aimAssistLevel = dom.ctrlAimAssist.value;
      });
    }

    const startNewFrame = () => {
      clearAiTimer();
      setVisible(dom.frameModal, false);
      SE.resetFrame(game, {
        mode: dom.ctrlMode ? dom.ctrlMode.value : game.mode,
        aiLevel: dom.ctrlAiLevel ? dom.ctrlAiLevel.value : game.aiLevel,
        rack: dom.ctrlRack ? Number(dom.ctrlRack.value) : game.rack,
      });
      updateHud();
    };

    if (dom.btnNewFrame) dom.btnNewFrame.addEventListener('click', startNewFrame);
    if (dom.btnModalNewFrame) dom.btnModalNewFrame.addEventListener('click', startNewFrame);

    if (dom.btnConcede) {
      dom.btnConcede.addEventListener('click', () => {
        if (game.frameOver) return;
        SE.concedeFrame(game);
        openFrameModal();
        updateHud();
      });
    }

    if (dom.btnRepositionCue) {
      dom.btnRepositionCue.addEventListener('click', () => {
        if (game.phase === 'place_cue') {
          const cue = game.balls.find((b) => b.type === 'cue' && !b.potted);
          if (!cue || !SE.isValidCuePlacement(game, cue.x, cue.y)) {
            SE.placeCueBall(game, TABLE.baulkX - 36, TABLE.centerY);
          }
          SE.confirmCuePlacement(game);
          updateHud();
        } else if (
          game.phase === 'aim' &&
          (game.history.length === 0 || (game.lastResolution && game.lastResolution.ballInHand))
        ) {
          game.phase = 'place_cue';
          const cue = game.balls.find((b) => b.type === 'cue' && !b.potted);
          if (cue) pointerPos = { x: cue.x, y: cue.y };
          showToast('แตะหรือลากลูกขาวไปยังจุดที่ต้องการในครึ่งวงกลม D', 'info');
          updateHud();
        }
      });
    }

    if (dom.btnFitTable) {
      dom.btnFitTable.addEventListener('click', () => setTableFit(!tableFit));
    }
    if (dom.btnFitFloat) {
      dom.btnFitFloat.addEventListener('click', () => setTableFit(!tableFit));
    }
    if (dom.btnFitExit) {
      dom.btnFitExit.addEventListener('click', () => setTableFit(false));
    }
    if (dom.fitPowerSlider) {
      dom.fitPowerSlider.addEventListener('input', () => {
        syncPowerUi(Number(dom.fitPowerSlider.value));
      });
    }

    function shootFromUi() {
      if (game.mode === 'ai' && game.activePlayer === 1) return;
      executeShot(aimAngle, powerPct / 100, spinX, spinY);
    }

    // Power slider & Shoot button
    if (dom.powerSlider) {
      dom.powerSlider.addEventListener('input', () => {
        syncPowerUi(Number(dom.powerSlider.value));
      });
    }

    if (dom.btnShoot) {
      dom.btnShoot.addEventListener('click', shootFromUi);
    }
    if (dom.btnFitShoot) {
      dom.btnFitShoot.addEventListener('click', shootFromUi);
    }

    // Fine aim buttons (tap for 0.15° step + press-and-hold for smooth continuous fine rotation on mobile)
    const normalizeAngle = (a) => Math.atan2(Math.sin(a), Math.cos(a));
    const stepDeg = (deg) => {
      aimAngle = normalizeAngle(aimAngle + (deg * Math.PI) / 180);
    };
    const bindHoldFineButton = (btn, dir) => {
      if (!btn) return;
      let holdDelay = null;
      let holdInterval = null;
      let didHold = false;

      const clearHold = () => {
        if (holdDelay) {
          clearTimeout(holdDelay);
          holdDelay = null;
        }
        if (holdInterval) {
          clearInterval(holdInterval);
          holdInterval = null;
        }
      };

      btn.addEventListener('pointerdown', (e) => {
        if (e.button === 2) return;
        didHold = false;
        clearHold();
        btn.setPointerCapture?.(e.pointerId);
        holdDelay = setTimeout(() => {
          didHold = true;
          holdInterval = setInterval(() => {
            stepDeg(dir * 0.22);
          }, 32);
        }, 240);
      });

      ['pointerup', 'pointercancel', 'lostpointercapture'].forEach((evName) => {
        btn.addEventListener(evName, clearHold);
      });

      btn.addEventListener('click', () => {
        if (!didHold) stepDeg(dir * 0.15);
        didHold = false;
      });
    };
    bindHoldFineButton(dom.btnFineLeft, -1);
    bindHoldFineButton(dom.btnFineRight, 1);
    bindHoldFineButton(dom.btnFitFineLeft, -1);
    bindHoldFineButton(dom.btnFitFineRight, 1);

    // Spin Pad
    if (dom.spinPad) {
      let spinDragging = false;
      const updateSpinFromPointer = (e) => {
        const rect = dom.spinPad.getBoundingClientRect();
        const nx = ((e.clientX - rect.left) / rect.width) * 2 - 1;
        const ny = 1 - ((e.clientY - rect.top) / rect.height) * 2;
        const dist = Math.hypot(nx, ny);
        const clampDist = dist > 0.85 ? 0.85 / dist : 1;
        spinX = Math.max(-0.85, Math.min(0.85, nx * clampDist));
        spinY = Math.max(-0.85, Math.min(0.85, ny * clampDist));
        updateSpinUi();
      };
      dom.spinPad.addEventListener('pointerdown', (e) => {
        spinDragging = true;
        dom.spinPad.setPointerCapture?.(e.pointerId);
        updateSpinFromPointer(e);
      });
      dom.spinPad.addEventListener('pointermove', (e) => {
        if (spinDragging) updateSpinFromPointer(e);
      });
      dom.spinPad.addEventListener('pointerup', () => {
        spinDragging = false;
      });
    }

    if (dom.btnSpinReset) {
      dom.btnSpinReset.addEventListener('click', () => {
        spinX = 0;
        spinY = 0;
        updateSpinUi();
      });
    }

    // Canvas Pointer & Wheel Controls (Desktop mouse + Mobile touch friendly)
    const distToSegment = (px, py, x1, y1, x2, y2) => {
      const vx = x2 - x1;
      const vy = y2 - y1;
      const lenSq = vx * vx + vy * vy;
      if (lenSq <= 0.0001) return Math.hypot(px - x1, py - y1);
      const t = Math.max(0, Math.min(1, ((px - x1) * vx + (py - y1) * vy) / lenSq));
      return Math.hypot(px - (x1 + t * vx), py - (y1 + t * vy));
    };

    const isTouchOnCueStick = (pt, cue) => {
      if (!cue) return false;
      const activePct = powerPct;
      const pullBack = 16 + activePct * 0.35;
      const dist = TABLE.ballR + pullBack;
      const cos = Math.cos(aimAngle);
      const sin = Math.sin(aimAngle);
      const tipX = cue.x - cos * (dist - 8);
      const tipY = cue.y - sin * (dist - 8);
      const buttX = cue.x - cos * (dist + 265);
      const buttY = cue.y - sin * (dist + 265);
      return distToSegment(pt.x, pt.y, tipX, tipY, buttX, buttY) <= 34;
    };

    if (dom.canvas) {
      dom.canvas.addEventListener('contextmenu', (e) => {
        e.preventDefault();
        if (isDraggingShot) {
          isDraggingShot = false;
          dragPowerPct = 0;
        }
      });

      const resetPointerGesture = () => {
        isDraggingShot = false;
        isTouchAiming = false;
        isPlacingCueDrag = false;
        activePointerId = null;
        dragPowerPct = 0;
      };

      dom.canvas.addEventListener('pointerdown', (e) => {
        if (e.button === 2) return;
        if (activePointerId !== null && activePointerId !== e.pointerId) return;
        if (game.mode === 'ai' && game.activePlayer === 1) return;

        const pt = clientToTable(e.clientX, e.clientY);
        pointerPos = pt;
        const isTouchLike = e.pointerType === 'touch' || e.pointerType === 'pen';

        if (game.phase === 'place_cue') {
          if (isTouchLike) {
            const dZoneDist = Math.hypot(pt.x - TABLE.baulkX, pt.y - TABLE.centerY);
            if (pt.x <= TABLE.baulkX + 28 && dZoneDist <= TABLE.dRadius + 36) {
              activePointerId = e.pointerId;
              isPlacingCueDrag = true;
              if (SE.isValidCuePlacement(game, pt.x, pt.y)) {
                SE.placeCueBall(game, pt.x, pt.y);
              }
              dom.canvas.setPointerCapture?.(e.pointerId);
              updateHud();
            } else {
              // Tapping/dragging outside the D confirms current cue spot and starts aiming immediately!
              const cue = game.balls.find((b) => b.type === 'cue' && !b.potted);
              if (!cue || !SE.isValidCuePlacement(game, cue.x, cue.y)) {
                SE.placeCueBall(game, TABLE.baulkX - 36, TABLE.centerY);
              }
              SE.confirmCuePlacement(game);
              updateHud();
              const activeCue = game.balls.find((b) => b.type === 'cue' && !b.potted);
              if (activeCue) {
                activePointerId = e.pointerId;
                isTouchAiming = true;
                aimAngle = Math.atan2(pt.y - activeCue.y, pt.x - activeCue.x);
                touchAimLastAngle = aimAngle;
                dom.canvas.setPointerCapture?.(e.pointerId);
              }
            }
            return;
          }

          if (SE.isValidCuePlacement(game, pt.x, pt.y)) {
            SE.placeCueBall(game, pt.x, pt.y);
            SE.confirmCuePlacement(game);
            updateHud();
          } else {
            showToast('กรุณาวางลูกขาวภายในครึ่งวงกลม D โดยไม่ชนลูกอื่น', 'foul');
          }
          return;
        }

        if (game.phase === 'aim') {
          const cue = game.balls.find((b) => b.type === 'cue' && !b.potted);
          activePointerId = e.pointerId;
          dom.canvas.setPointerCapture?.(e.pointerId);

          if (isTouchLike) {
            if (cue && isTouchOnCueStick(pt, cue)) {
              // Touching directly on the cue stick pulls back to shoot
              isDraggingShot = true;
              isTouchAiming = false;
              dragStart = pt;
              dragPowerPct = 0;
            } else if (cue) {
              // Touching anywhere else on the table aims & rotates smoothly
              isTouchAiming = true;
              isDraggingShot = false;
              const distFromCue = Math.hypot(pt.x - cue.x, pt.y - cue.y);
              const touchVecAngle = Math.atan2(pt.y - cue.y, pt.x - cue.x);
              if (distFromCue > TABLE.ballR * 2.4) {
                // Initial tap points toward the tapped ball/pocket unless already very close
                const diff = Math.abs(normalizeAngle(touchVecAngle - aimAngle));
                if (diff > 0.03) {
                  aimAngle = touchVecAngle;
                }
              }
              touchAimLastAngle = touchVecAngle;
            }
          } else {
            // Mouse: hover already aimed, click-drag pulls cue stick (with subtle perpendicular fine-aim)
            isDraggingShot = true;
            isTouchAiming = false;
            dragStart = pt;
            dragPowerPct = 0;
          }
        }
      });

      dom.canvas.addEventListener('pointermove', (e) => {
        if (activePointerId !== null && e.pointerId !== activePointerId) return;
        const pt = clientToTable(e.clientX, e.clientY);
        pointerPos = pt;
        if (game.mode === 'ai' && game.activePlayer === 1) return;

        if (isPlacingCueDrag && game.phase === 'place_cue') {
          if (SE.isValidCuePlacement(game, pt.x, pt.y)) {
            SE.placeCueBall(game, pt.x, pt.y);
          }
          return;
        }

        if (isTouchAiming && game.phase === 'aim') {
          const cue = game.balls.find((b) => b.type === 'cue' && !b.potted);
          if (cue) {
            const distFromCue = Math.hypot(pt.x - cue.x, pt.y - cue.y);
            if (distFromCue > 8) {
              const curVecAngle = Math.atan2(pt.y - cue.y, pt.x - cue.x);
              let delta = normalizeAngle(curVecAngle - touchAimLastAngle);
              // Fine precision damping when finger is far from the cue ball, 1:1 natural tracking near target
              const sensitivity = distFromCue > 260 ? 0.85 : 1.0;
              aimAngle = normalizeAngle(aimAngle + delta * sensitivity);
              touchAimLastAngle = curVecAngle;
            }
          }
          return;
        }

        if (isDraggingShot && dragStart) {
          const dx = dragStart.x - pt.x;
          const dy = dragStart.y - pt.y;
          const proj = dx * Math.cos(aimAngle) + dy * Math.sin(aimAngle);
          dragPowerPct = Math.max(0, Math.min(100, (proj / 130) * 100));
          if (dom.powerSlider && dragPowerPct >= 5) {
            const rounded = Math.round(dragPowerPct);
            powerPct = rounded;
            dom.powerSlider.value = String(rounded);
            if (dom.powerValue) dom.powerValue.textContent = `${rounded}%`;
          }
          return;
        }

        // Mouse hover aiming (desktop)
        if (e.pointerType === 'mouse' && game.phase === 'aim') {
          const cue = game.balls.find((b) => b.type === 'cue' && !b.potted);
          if (cue) {
            aimAngle = Math.atan2(pt.y - cue.y, pt.x - cue.x);
          }
        }
      });

      const finishPointerGesture = (e) => {
        if (activePointerId !== null && e.pointerId !== activePointerId) return;

        if (isPlacingCueDrag) {
          isPlacingCueDrag = false;
          activePointerId = null;
          const cue = game.balls.find((b) => b.type === 'cue' && !b.potted);
          if (cue && SE.isValidCuePlacement(game, cue.x, cue.y)) {
            SE.confirmCuePlacement(game);
            updateHud();
          }
          return;
        }

        if (isTouchAiming) {
          isTouchAiming = false;
          activePointerId = null;
          return;
        }

        if (!isDraggingShot) {
          activePointerId = null;
          return;
        }

        isDraggingShot = false;
        activePointerId = null;
        if (dragPowerPct >= 5) {
          const p = dragPowerPct / 100;
          dragPowerPct = 0;
          executeShot(aimAngle, p, spinX, spinY);
        } else {
          dragPowerPct = 0;
        }
      };

      dom.canvas.addEventListener('pointerup', finishPointerGesture);
      dom.canvas.addEventListener('pointercancel', resetPointerGesture);

      dom.canvas.addEventListener(
        'wheel',
        (e) => {
          if (game.phase !== 'aim') return;
          e.preventDefault();
          const step = e.shiftKey ? 0.05 : 0.15;
          stepDeg(e.deltaY > 0 ? step : -step);
        },
        { passive: false }
      );
    }

    // Keyboard shortcuts
    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        if (dom.rulesModal && !dom.rulesModal.classList.contains('hidden')) {
          setVisible(dom.rulesModal, false);
          return;
        }
        if (dom.frameModal && !dom.frameModal.classList.contains('hidden')) {
          setVisible(dom.frameModal, false);
          return;
        }
        if (isDraggingShot) {
          isDraggingShot = false;
          dragPowerPct = 0;
          return;
        }
        if (tableFit) {
          setTableFit(false);
          return;
        }
      }
      if (!dom.stageView || dom.stageView.classList.contains('hidden')) return;
      if (game.mode === 'ai' && game.activePlayer === 1) return;
      if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') {
        stepDeg(-0.25);
      } else if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') {
        stepDeg(0.25);
      } else if (e.key === 'ArrowUp' || e.key === 'w' || e.key === 'W') {
        e.preventDefault();
        powerPct = Math.min(100, powerPct + 5);
        if (dom.powerSlider) dom.powerSlider.value = String(powerPct);
        if (dom.powerValue) dom.powerValue.textContent = `${powerPct}%`;
      } else if (e.key === 'ArrowDown' || e.key === 's' || e.key === 'S') {
        e.preventDefault();
        powerPct = Math.max(5, powerPct - 5);
        if (dom.powerSlider) dom.powerSlider.value = String(powerPct);
        if (dom.powerValue) dom.powerValue.textContent = `${powerPct}%`;
      } else if (e.key === ' ' && game.phase === 'aim') {
        e.preventDefault();
        executeShot(aimAngle, powerPct / 100, spinX, spinY);
      }
    });
  }

  // ---------------------------------------------------------------------------
  // 12. Bootstrap
  // ---------------------------------------------------------------------------
  bindEvents();
  if (dom.powerValue) dom.powerValue.textContent = `${powerPct}%`;
  renderHub();
  updateSpinUi();
  updateHud();

  if (window.location.hash === '#snooker') {
    openSnookerStage();
  } else {
    setVisible(dom.stageView, false);
    setVisible(dom.btnBackHub, false);
    setVisible(dom.hubView, true);
  }

  window.__snookerFit = {
    setTableFit,
    resizeCanvas,
    clientToTable,
    isFit: () => tableFit,
    isRotated: () => tableRotated,
  };

  snookerRafId = requestAnimationFrame(renderLoop);
})();
