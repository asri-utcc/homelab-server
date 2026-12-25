'use strict';

window.BrightSpeakApp = (function () {
  let catalog = { teachers: [], scenes: [], games: [] };
  let session = null;
  let pickedFamily = null;
  let pickedStudent = null;
  let pinBuffer = '';
  let pinSubmitting = false;

  // Portal Schedule tab state
  let portalSelectedStudentId = '';
  let portalScheduleView = 'agenda'; // 'agenda' | 'calendar'
  let portalCache = { students: [], bookings: [], quotaReport: [] };

  const LS_FAMILY_CODE = 'bs_family_code';
  const LS_MANUAL_FAMILY = 'bs_family_manual';

  function apiBase() {
    return window.location.pathname.startsWith('/brightspeak') ? '/brightspeak' : '';
  }

  function esc(v) {
    return String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  let apiBustSeq = 0;
  async function api(path, opts = {}) {
    const method = String(opts.method || 'GET').toUpperCase();
    let reqPath = path;
    if (method === 'GET' || method === 'HEAD') {
      const sep = reqPath.includes('?') ? '&' : '?';
      reqPath = `${reqPath}${sep}_t=${Date.now()}_${++apiBustSeq}`;
    }
    const res = await fetch(`${apiBase()}${reqPath}`, {
      credentials: 'same-origin',
      cache: 'no-store',
      headers: { 'content-type': 'application/json', ...(opts.headers || {}) },
      ...opts
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = new Error(data.error || `HTTP ${res.status}`);
      err.status = res.status;
      err.code = data.code || null;
      if (data.code === 'session_mismatch') {
        setTimeout(() => { bootSession().catch(() => {}); }, 250);
      }
      throw err;
    }
    return data;
  }

  function toast(msg) {
    const root = document.getElementById('toast-root');
    if (!root) return;
    const el = document.createElement('div');
    el.className = 'toast';
    el.textContent = msg;
    root.appendChild(el);
    setTimeout(() => el.remove(), 3600);
  }

  function showView(id) {
    ['view-loading', 'view-gate', 'view-student-lobby', 'view-classroom', 'view-portal'].forEach((v) => {
      const el = document.getElementById(v);
      if (el) el.classList.toggle('hidden', v !== id);
    });
  }

  // ==================== TIME & DISPLAY HELPERS (Asia/Bangkok) ====================
  const THAI_MONTHS = ['มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน', 'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม'];
  const THAI_MONTHS_SHORT = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
  const THAI_DOW = ['อา', 'จ', 'อ', 'พ', 'พฤ', 'ศ', 'ส'];
  const THAI_DOW_SHORT = ['อา.', 'จ.', 'อ.', 'พ.', 'พฤ.', 'ศ.', 'ส.'];
  const QUICK_SLOTS = ['09:00', '10:00', '11:00', '14:00', '15:30', '16:00', '16:30', '17:00', '17:30', '18:00', '18:30', '19:00', '19:30', '20:00', '20:30', '21:00'];
  const TIME_GROUPS = [
    { label: '☀️ ช่วงเช้า', slots: ['09:00', '10:00', '11:00'] },
    { label: '🌤️ ช่วงบ่าย', slots: ['14:00', '15:00', '16:00', '16:30'] },
    { label: '🌆 ช่วงเย็น–ค่ำ', slots: ['17:00', '17:30', '18:00', '18:30', '19:00', '19:30', '20:00', '20:30', '21:00'] }
  ];

  const EN_LV_NAMES = {
    0: '🌱 Pre-Starters (คำแรก · อนุบาล)',
    1: '📘 Starters A (ป.1)',
    2: '📗 Starters B (ป.2–3)',
    3: '📙 Movers (ป.4–5)',
    4: '📕 Flyers (ป.6)',
    5: '🚀 Key (ม.1–2)',
    6: '👑 Preliminary (ม.3)'
  };
  const MATH_LV_NAMES = {
    0: 'M0 อนุบาล 1 (3–4 ปี)', 1: 'M1 อนุบาล 2 (4–5 ปี)', 2: 'M2 อนุบาล 3 (5–6 ปี)',
    3: 'M3 ป.1 (6–7 ปี)', 4: 'M4 ป.2 (7–8 ปี)', 5: 'M5 ป.3 (8–9 ปี)',
    6: 'M6 ป.4 (9–10 ปี)', 7: 'M7 ป.5 (10–11 ปี)', 8: 'M8 ป.6 (11–12 ปี)'
  };
  const SUBJECT_CHOICES = [
    { id: 'english', emoji: '🗣️', label: 'ภาษาอังกฤษ', short: 'English', sprite: '/assets/sprites/subject-english.png' },
    { id: 'math', emoji: '🔢', label: 'คณิตศาสตร์', short: 'คณิตศาสตร์', sprite: '/assets/sprites/subject-math.png' }
  ];

  function subjectLabel(id) {
    return id === 'math' ? 'คณิตศาสตร์' : 'ภาษาอังกฤษ';
  }
  function subjectSprite(id) {
    return id === 'math' ? '/assets/sprites/subject-math.png' : '/assets/sprites/subject-english.png';
  }
  function subjectChipHtml(b) {
    const isMath = b && b.subject === 'math';
    return `<span class="subject-chip ${isMath ? 'math' : 'english'}">${isMath ? '🔢 คณิต' : '🗣️ อังกฤษ'}</span>`;
  }

  function fmtBkkDateKey(isoOrMs) {
    const ms = typeof isoOrMs === 'number' ? isoOrMs : Date.parse(isoOrMs);
    if (!Number.isFinite(ms)) return '';
    const d = new Date(ms + 7 * 3600 * 1000);
    return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
  }

  function bkkOffsetDateKey(daysAhead = 0) {
    return fmtBkkDateKey(Date.now() + daysAhead * 86400000);
  }

  function fmtBkkTime(iso) {
    if (!iso) return '';
    try {
      return new Date(iso).toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Asia/Bangkok' });
    } catch (_) { return ''; }
  }

  function fmtBkk(iso) {
    if (!iso) return '-';
    try {
      return new Date(iso).toLocaleString('th-TH', {
        weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Bangkok'
      });
    } catch (_) { return iso; }
  }

  function fmtFriendlyDateTime(iso) {
    if (!iso) return '-';
    const dk = fmtBkkDateKey(iso);
    const tm = fmtBkkTime(iso);
    const today = bkkOffsetDateKey(0);
    const tomorrow = bkkOffsetDateKey(1);
    const dayAfter = bkkOffsetDateKey(2);
    if (dk === today) return `วันนี้ ${tm} น.`;
    if (dk === tomorrow) return `พรุ่งนี้ ${tm} น.`;
    if (dk === dayAfter) return `มะรืนนี้ ${tm} น.`;
    const parts = dk.split('-').map(Number);
    const dow = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2])).getUTCDay();
    return `${THAI_DOW_SHORT[dow]} ${parts[2]} ${THAI_MONTHS_SHORT[(parts[1] || 1) - 1]} · ${tm} น.`;
  }

  function fmtDateShortThai(dateKey) {
    const parts = String(dateKey || '').split('-').map(Number);
    if (parts.length < 3) return dateKey;
    return `${parts[2]} ${THAI_MONTHS_SHORT[(parts[1] || 1) - 1]}`;
  }

  function fmtCountdownThai(iso) {
    const mins = Math.round((Date.parse(iso) - Date.now()) / 60000);
    if (!Number.isFinite(mins)) return '';
    if (mins <= 0) return 'ถึงเวลาเรียนแล้ว!';
    if (mins < 60) return `อีก ${mins} นาที`;
    const h = Math.floor(mins / 60);
    const m = mins % 60;
    if (h < 24) return m ? `อีก ${h} ชม. ${m} นาที` : `อีก ${h} ชั่วโมง`;
    const d = Math.floor(h / 24);
    return `อีก ${d} วัน`;
  }

  function fmtDurShort(sec) {
    const s = Math.max(0, Math.round(Number(sec) || 0));
    if (!s) return '';
    const m = Math.floor(s / 60);
    const rem = s % 60;
    if (m === 0) return `${rem} วิ`;
    return rem ? `${m} น. ${rem} วิ` : `${m} นาที`;
  }

  function fmtTokCompact(n) {
    const v = Number(n) || 0;
    if (v >= 1000000) return `${(v / 1000000).toFixed(2)}M`;
    if (v >= 1000) return `${(v / 1000).toFixed(1)}k`;
    return String(Math.round(v));
  }

  function bkkDateTimeToIso(dateKey, hhmm) {
    const [y, m, d] = String(dateKey).split('-').map(Number);
    const [hh, mm] = String(hhmm || '17:30').split(':').map(Number);
    const utcMs = Date.UTC(y, (m || 1) - 1, d || 1, Number.isFinite(hh) ? hh : 17, Number.isFinite(mm) ? mm : 0, 0) - 7 * 3600 * 1000;
    return new Date(utcMs).toISOString();
  }

  function formatDaysThai(days) {
    if (!Array.isArray(days) || !days.length) return 'ยังไม่กำหนดวัน';
    return days.map((d) => THAI_DOW_SHORT[Number(d)] || '').filter(Boolean).join(' ');
  }

  function renderCostChipHtml(b) {
    if (!b || (b.status !== 'completed' && b.status !== 'in_progress')) return '';
    const cost = Number(b.apiCostThb) || 0;
    if (b.hasExactMeter) {
      return `<span class="cost-pill" title="ค่าใช้จ่าย Gemini API จริงของคาบนี้ (${fmtTokCompact(b.apiTotalTokens)} tok)">💰 ฿${cost.toFixed(2)}</span>`;
    }
    if (b.apiEngineMode === 'gateway-hydrogen') {
      return '<span class="cost-pill free">฿0.00</span>';
    }
    return '';
  }

  function spriteImgHtml(url, fallbackEmoji = '🦁', cls = 'sprite-img', alt = '') {
    if (!url) return `<span class="sprite-fallback">${esc(fallbackEmoji)}</span>`;
    const full = url.startsWith('http') ? url : `${apiBase()}${url}`;
    const safeFb = esc(fallbackEmoji).replace(/'/g, '&#39;');
    return `<img class="${cls}" src="${esc(full)}" alt="${esc(alt)}" onerror="this.replaceWith(Object.assign(document.createElement('span'),{className:'sprite-fallback',textContent:'${safeFb}'}))" />`;
  }

  function openModal(id) {
    const el = document.getElementById(id);
    if (el) el.classList.remove('hidden');
  }
  function closeModal(id) {
    const el = document.getElementById(id);
    if (el) el.classList.add('hidden');
    if (id === 'modal-parent-login') clearParentPinKeyListener();
  }
  function bindGlobalModals() {
    document.querySelectorAll('[data-close-modal]').forEach((btn) => {
      btn.onclick = () => closeModal(btn.dataset.closeModal);
    });
    document.querySelectorAll('.modal-backdrop').forEach((bg) => {
      bg.addEventListener('click', (e) => {
        if (e.target === bg) closeModal(bg.id);
      });
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        document.querySelectorAll('.modal-backdrop:not(.hidden)').forEach((bg) => closeModal(bg.id));
      }
    });
  }

  function effectiveScheduleMode() {
    if (session && session.scheduleMode) return session.scheduleMode;
    if (session && session.family && session.family.student_schedule_mode) return session.family.student_schedule_mode;
    if (session && session.settings && session.settings.allowStudentBooking === false) return 'parent_only';
    if (session && session.settings && session.settings.studentScheduleMode) return session.settings.studentScheduleMode;
    return 'free';
  }

  async function enterLiveClass(bookingId, fallbackView = 'view-student-lobby') {
    // CRITICAL FOR iPAD SAFARI: Unlock Web AudioContext synchronously inside user click gesture!
    if (window.BrightSpeakLive) window.BrightSpeakLive.unlockAudio();
    showView('view-classroom');
    try {
      await window.BrightSpeakClassroom.enter(bookingId, () => bootSession());
    } catch (e) {
      toast(`❌ ${e.message}`);
      showView(fallbackView);
    }
  }

  // ==================== GATE / AUTH (Kids First + Clear 1-Tap Parent Toggle) ====================
  function showGatePanel(panelName) {
    ['student', 'parent', 'register'].forEach((g) => {
      const el = document.getElementById(`gate-${g}`);
      if (el) el.classList.toggle('hidden', g !== panelName);
    });
    const toggleBtn = document.getElementById('btn-gate-parent-toggle');
    if (toggleBtn) {
      if (panelName === 'student') {
        toggleBtn.textContent = '🔒 สำหรับผู้ปกครอง';
        toggleBtn.classList.remove('is-active');
      } else {
        toggleBtn.textContent = '🧒 กลับหน้าเด็ก';
        toggleBtn.classList.add('is-active');
      }
    }
    if (panelName === 'parent') {
      mountParentAuthWidget(document.getElementById('gate-parent-auth-root'), {
        onSuccess: async () => { await bootSession(); }
      });
    }
  }

  // ==================== WEBAUTHN (PASSKEY) & MULTI-METHOD PARENT AUTH ====================
  function b64urlToBuf(str) {
    const pad = '='.repeat((4 - (str.length % 4)) % 4);
    const b64 = (String(str || '') + pad).replace(/-/g, '+').replace(/_/g, '/');
    const bin = atob(b64);
    const arr = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i += 1) arr[i] = bin.charCodeAt(i);
    return arr.buffer;
  }

  function bufToB64url(buf) {
    const bytes = new Uint8Array(buf);
    let bin = '';
    for (let i = 0; i < bytes.length; i += 1) bin += String.fromCharCode(bytes[i]);
    return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
  }

  function supportsPasskey() {
    return typeof window !== 'undefined' && Boolean(window.PublicKeyCredential && navigator.credentials);
  }

  function getRememberedFamilyCode() {
    if (session && session.family && session.family.family_code) return session.family.family_code;
    if (pickedFamily && pickedFamily.family_code) return pickedFamily.family_code;
    try { return localStorage.getItem(LS_FAMILY_CODE) || 'VIP-HOME01'; } catch (_) { return 'VIP-HOME01'; }
  }

  function defaultDeviceLabel() {
    const ua = navigator.userAgent || '';
    if (/iPad/i.test(ua)) return 'iPad เครื่องนี้';
    if (/iPhone/i.test(ua)) return 'iPhone เครื่องนี้';
    if (/Macintosh/i.test(ua)) return 'Mac เครื่องนี้';
    if (/Android/i.test(ua)) return 'Android เครื่องนี้';
    if (/Windows/i.test(ua)) return 'Windows เครื่องนี้';
    return 'อุปกรณ์นี้ (Face ID / Touch ID)';
  }

  async function registerDevicePasskey(customName = '') {
    if (!supportsPasskey()) {
      throw new Error('เบราว์เซอร์หรือการเชื่อมต่อนี้ไม่รองรับ Passkey (ต้องเปิดผ่าน HTTPS เช่น homelab.tail285279.ts.net ค่ะ)');
    }
    const opt = await api('/api/auth/passkey/register/options', { method: 'POST', body: '{}' });
    const pk = opt.publicKey;
    const cred = await navigator.credentials.create({
      publicKey: {
        ...pk,
        challenge: b64urlToBuf(pk.challenge),
        user: { ...pk.user, id: b64urlToBuf(pk.user.id) },
        excludeCredentials: (pk.excludeCredentials || []).map((c) => ({ ...c, id: b64urlToBuf(c.id) }))
      }
    });
    if (!cred) throw new Error('ยกเลิกการลงทะเบียน Passkey ค่ะ');
    const transports = typeof cred.response.getTransports === 'function' ? cred.response.getTransports() : [];
    const res = await api('/api/auth/passkey/register/verify', {
      method: 'POST',
      body: JSON.stringify({
        challengeId: opt.challengeId,
        deviceName: (customName || '').trim() || defaultDeviceLabel(),
        response: {
          clientDataJSON: bufToB64url(cred.response.clientDataJSON),
          attestationObject: bufToB64url(cred.response.attestationObject),
          transports
        }
      })
    });
    return res.passkey;
  }

  async function loginWithPasskey(familyCode = '') {
    if (!supportsPasskey()) {
      throw new Error('เครื่องนี้ไม่รองรับ Passkey หรือไม่ได้เปิดผ่าน HTTPS ค่ะ');
    }
    const opt = await api('/api/auth/passkey/login/options', {
      method: 'POST',
      body: JSON.stringify({ familyCode })
    });
    const pk = opt.publicKey;
    const assertion = await navigator.credentials.get({
      publicKey: {
        ...pk,
        challenge: b64urlToBuf(pk.challenge),
        allowCredentials: (pk.allowCredentials || []).map((c) => ({ ...c, id: b64urlToBuf(c.id) }))
      }
    });
    if (!assertion) throw new Error('ยกเลิกการสแกน Passkey ค่ะ');
    return api('/api/auth/passkey/login/verify', {
      method: 'POST',
      body: JSON.stringify({
        challengeId: opt.challengeId,
        credentialId: assertion.id,
        response: {
          clientDataJSON: bufToB64url(assertion.response.clientDataJSON),
          authenticatorData: bufToB64url(assertion.response.authenticatorData),
          signature: bufToB64url(assertion.response.signature),
          userHandle: assertion.response.userHandle ? bufToB64url(assertion.response.userHandle) : null
        }
      })
    });
  }

  let activeParentPinKeyListener = null;
  function clearParentPinKeyListener() {
    if (activeParentPinKeyListener) {
      document.removeEventListener('keydown', activeParentPinKeyListener);
      activeParentPinKeyListener = null;
    }
  }

  async function mountParentAuthWidget(containerEl, { onSuccess = () => {}, testMode = false } = {}) {
    if (!containerEl) return;
    clearParentPinKeyListener();
    containerEl.innerHTML = '<div class="muted text-sm" style="text-align:center;padding:18px">⏳ กำลังโหลดวิธีเข้าสู่ระบบ...</div>';

    const famCode = getRememberedFamilyCode();
    let opts;
    try {
      opts = await api(`/api/auth/options?familyCode=${encodeURIComponent(famCode)}`);
    } catch (_) {
      opts = {
        defaultMethod: 'email',
        methods: {
          pin: { enabled: false, hasFamily: false },
          sso: { enabled: false, ready: false },
          passkey: { enabled: false, registeredCount: 0 },
          email: { enabled: true }
        }
      };
    }

    const m = opts.methods || {};
    const tabs = [];
    if (m.pin && m.pin.enabled && m.pin.hasFamily) tabs.push({ id: 'pin', label: '🔢 PIN', ready: true });
    if (m.sso && m.sso.enabled) tabs.push({ id: 'sso', label: '⚡ Homelab', ready: Boolean(m.sso.ready) });
    if (m.passkey && m.passkey.enabled) tabs.push({ id: 'passkey', label: '🪪 Face ID', ready: Boolean(m.passkey.registeredCount > 0 && supportsPasskey() && m.passkey.isHttps) });
    tabs.push({ id: 'email', label: '✉️ อีเมล', ready: true });

    const preferred = opts.defaultMethod || 'pin';
    let activeTab = 'email';
    if (tabs.some((t) => t.id === preferred)) {
      const prefTab = tabs.find((t) => t.id === preferred);
      // If preferred is passkey/sso and not ready on this device, fall back to a ready quick method unless testMode
      if (prefTab.ready || testMode) activeTab = preferred;
      else {
        const readyQuick = tabs.find((t) => t.ready && t.id !== 'email');
        activeTab = readyQuick ? readyQuick.id : 'email';
      }
    } else {
      const readyQuick = tabs.find((t) => t.ready && t.id !== 'email');
      activeTab = readyQuick ? readyQuick.id : 'email';
    }

    let pPinBuf = '';
    let pPinBusy = false;

    const render = () => {
      clearParentPinKeyListener();
      const tabsHtml = tabs.length > 1 ? `
        <div class="pauth-tabs" role="tablist">
          ${tabs.map((t) => `
            <button type="button" class="pauth-tab ${activeTab === t.id ? 'active' : ''}" data-pauth-tab="${t.id}" role="tab" aria-selected="${activeTab === t.id}">
              <span>${t.label}</span>
              ${t.ready && (t.id === 'sso' || t.id === 'passkey') ? '<span class="pauth-dot" title="พร้อมใช้งาน"></span>' : ''}
            </button>
          `).join('')}
        </div>
      ` : '';

      let bodyHtml = '';
      if (activeTab === 'pin') {
        bodyHtml = `
          <div class="pauth-pin-wrap">
            <div class="pauth-fam-pill">🏠 ${esc(m.pin.familyName || m.pin.familyCode)} · <code>${esc(m.pin.familyCode)}</code></div>
            <div class="muted text-xs mt-xs">กดรหัส PIN ผู้ปกครอง 4 หลักเพื่อเข้าใช้งานทันที</div>
            <div class="pauth-pin-dots" data-pauth-dots><span></span><span></span><span></span><span></span></div>
            <div class="pauth-pin-pad" data-pauth-pad>
              <button type="button" data-pdigit="1">1</button><button type="button" data-pdigit="2">2</button><button type="button" data-pdigit="3">3</button>
              <button type="button" data-pdigit="4">4</button><button type="button" data-pdigit="5">5</button><button type="button" data-pdigit="6">6</button>
              <button type="button" data-pdigit="7">7</button><button type="button" data-pdigit="8">8</button><button type="button" data-pdigit="9">9</button>
              <button type="button" data-paction="clear">ล้าง</button><button type="button" data-pdigit="0">0</button><button type="button" data-paction="back">⌫</button>
            </div>
            <div class="info-msg mt-xs" data-pauth-status></div>
            <div class="err-msg mt-xs" data-pauth-err></div>
          </div>
        `;
      } else if (activeTab === 'sso') {
        if (m.sso && m.sso.ready) {
          bodyHtml = `
            <div class="pauth-action-card sso-ready">
              <div class="pauth-action-ico">⚡</div>
              <b>พบการล็อกอิน Homelab Admin (${esc(m.sso.user || 'admin')})</b>
              <p class="muted text-xs mt-xs">แตะปุ่มด้านล่างเพื่อเข้าหน้าผู้ปกครอง/แอดมินทันที ไม่ต้องกรอกรหัสผ่านซ้ำค่ะ</p>
              <button type="button" class="btn btn-mint btn-lg mt-sm" style="width:100%" data-pauth-sso-go>⚡ เข้าทันที (บัญชี Homelab)</button>
              <div class="err-msg mt-xs" data-pauth-err></div>
            </div>
          `;
        } else {
          const why = m.sso && m.sso.reason === 'not_admin_role'
            ? 'เครื่องนี้ล็อกอิน Homelab เป็นบัญชีคนในบ้าน (Family) ไม่ใช่สิทธิ์ Admin ค่ะ'
            : 'ยังไม่พบการล็อกอินบัญชี Admin ของ Homelab Dashboard บนเบราว์เซอร์นี้ค่ะ';
          bodyHtml = `
            <div class="pauth-action-card">
              <div class="pauth-action-ico">🔐</div>
              <b>ยังไม่พร้อมเข้าด้วย Homelab SSO</b>
              <p class="muted text-xs mt-xs">${esc(why)}</p>
              <div class="row gap-xs mt-sm" style="justify-content:center;flex-wrap:wrap">
                <a href="/login?rd=%2Fbrightspeak%2F" class="btn btn-secondary btn-sm">🔑 ล็อกอิน Homelab</a>
                ${m.pin && m.pin.enabled && m.pin.hasFamily ? '<button type="button" class="btn btn-primary btn-sm" data-pauth-jump="pin">🔢 ใช้ PIN 4 หลักแทน</button>' : '<button type="button" class="btn btn-primary btn-sm" data-pauth-jump="email">✉️ ใช้อีเมลแทน</button>'}
              </div>
            </div>
          `;
        }
      } else if (activeTab === 'passkey') {
        const canScan = supportsPasskey() && m.passkey && m.passkey.isHttps && m.passkey.registeredCount > 0;
        if (canScan) {
          bodyHtml = `
            <div class="pauth-action-card">
              <div class="pauth-action-ico">🪪</div>
              <b>เข้าใช้งานด้วย Face ID / Touch ID</b>
              <p class="muted text-xs mt-xs">พร้อมใช้งาน (${m.passkey.registeredCount} อุปกรณ์ในระบบ) — สแกนหน้าหรือลายนิ้วมือได้เลยค่ะ</p>
              <button type="button" class="btn btn-primary btn-lg mt-sm" style="width:100%" data-pauth-passkey-go>🪪 สแกน Face ID / Touch ID</button>
              <div class="info-msg mt-xs" data-pauth-status></div>
              <div class="err-msg mt-xs" data-pauth-err></div>
            </div>
          `;
        } else {
          const reasonMsg = !supportsPasskey() || !(m.passkey && m.passkey.isHttps)
            ? 'Passkey ต้องเปิดผ่าน HTTPS (เช่น https://homelab.tail285279.ts.net/brightspeak/) และใช้เบราว์เซอร์ที่รองรับค่ะ'
            : 'ยังไม่ได้ลงทะเบียน Face ID / Touch ID ในระบบ — เข้าด้วย PIN หรืออีเมลก่อน แล้วกดปุ่ม "🔐 PIN / Face ID" ในหน้าผู้ปกครองเพื่อลงทะเบียนเครื่องนี้ค่ะ';
          bodyHtml = `
            <div class="pauth-action-card">
              <div class="pauth-action-ico">🪪</div>
              <b>ยังไม่ได้ตั้งค่า Face ID / Touch ID</b>
              <p class="muted text-xs mt-xs">${esc(reasonMsg)}</p>
              <div class="row gap-xs mt-sm" style="justify-content:center;flex-wrap:wrap">
                ${m.pin && m.pin.enabled && m.pin.hasFamily ? '<button type="button" class="btn btn-primary btn-sm" data-pauth-jump="pin">🔢 เข้าด้วย PIN 4 หลัก</button>' : ''}
                <button type="button" class="btn btn-secondary btn-sm" data-pauth-jump="email">✉️ เข้าด้วยอีเมล</button>
              </div>
            </div>
          `;
        }
      } else {
        bodyHtml = `
          <form class="stack gap-sm" data-pauth-email-form autocomplete="on">
            <label class="lbl">อีเมลผู้ปกครอง
              <input name="email" type="email" placeholder="parent@example.com" autocomplete="username" required class="inp inp-lg" />
            </label>
            <label class="lbl">รหัสผ่าน / PIN
              <input name="password" type="password" placeholder="••••" autocomplete="current-password" required class="inp inp-lg" />
            </label>
            <button type="submit" class="btn btn-primary btn-lg mt-xs">เข้าหน้าผู้ปกครอง</button>
            <div class="err-msg" data-pauth-err></div>
          </form>
        `;
      }

      // Quick shortcut strip when SSO is ready and user is currently viewing PIN/Email
      const quickStrip = (m.sso && m.sso.enabled && m.sso.ready && activeTab !== 'sso')
        ? `<div class="pauth-sso-quick-strip"><button type="button" class="btn btn-mint btn-sm" data-pauth-sso-go>⚡ เข้าทันทีด้วยบัญชี Homelab (${esc(m.sso.user || 'admin')})</button></div>`
        : '';

      containerEl.innerHTML = `${tabsHtml}${bodyHtml}${quickStrip}`;

      containerEl.querySelectorAll('[data-pauth-tab], [data-pauth-jump]').forEach((b) => {
        b.onclick = () => {
          activeTab = b.dataset.pauthTab || b.dataset.pauthJump;
          pPinBuf = '';
          pPinBusy = false;
          render();
        };
      });

      const errEl = containerEl.querySelector('[data-pauth-err]');
      const stEl = containerEl.querySelector('[data-pauth-status]');

      // Bind PIN keypad
      const pad = containerEl.querySelector('[data-pauth-pad]');
      if (pad) {
        const drawDots = () => {
          containerEl.querySelectorAll('[data-pauth-dots] span').forEach((sp, i) => sp.classList.toggle('filled', i < pPinBuf.length));
        };
        const submitParentPin = async (pinStr) => {
          pPinBusy = true;
          if (stEl) stEl.textContent = '⏳ กำลังตรวจสอบ PIN ผู้ปกครอง...';
          if (errEl) errEl.textContent = '';
          try {
            await api('/api/auth/parent-pin', {
              method: 'POST',
              body: JSON.stringify({ familyCode: m.pin.familyCode, pin: pinStr })
            });
            clearParentPinKeyListener();
            toast('🔓 เข้าสู่ระบบผู้ปกครองด้วย PIN เรียบร้อยค่ะ');
            await onSuccess('pin');
          } catch (err) {
            if (stEl) stEl.textContent = '';
            if (errEl) errEl.textContent = err.message;
            pPinBuf = '';
            drawDots();
          } finally {
            pPinBusy = false;
          }
        };
        const onKey = (digit, action) => {
          if (pPinBusy) return;
          if (errEl) errEl.textContent = '';
          if (action === 'clear') pPinBuf = '';
          else if (action === 'back') pPinBuf = pPinBuf.slice(0, -1);
          else if (digit && pPinBuf.length < 4) pPinBuf += digit;
          drawDots();
          if (pPinBuf.length === 4) submitParentPin(pPinBuf);
        };
        let lastTouch = 0;
        pad.addEventListener('touchend', (e) => {
          const btn = e.target.closest('button');
          if (!btn) return;
          e.preventDefault();
          lastTouch = Date.now();
          onKey(btn.dataset.pdigit, btn.dataset.paction);
        }, { passive: false });
        pad.addEventListener('click', (e) => {
          if (Date.now() - lastTouch < 500) return;
          const btn = e.target.closest('button');
          if (btn) onKey(btn.dataset.pdigit, btn.dataset.paction);
        });
        activeParentPinKeyListener = (e) => {
          if (!document.body.contains(pad)) { clearParentPinKeyListener(); return; }
          if (e.target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName)) return;
          if (/^\d$/.test(e.key)) { e.preventDefault(); onKey(e.key, null); }
          else if (e.key === 'Backspace') { e.preventDefault(); onKey(null, 'back'); }
        };
        document.addEventListener('keydown', activeParentPinKeyListener);
      }

      // Bind Homelab SSO buttons
      containerEl.querySelectorAll('[data-pauth-sso-go]').forEach((btn) => {
        btn.onclick = async () => {
          btn.disabled = true;
          if (errEl) errEl.textContent = '';
          try {
            await api('/api/auth/homelab-sso', { method: 'POST', body: '{}' });
            clearParentPinKeyListener();
            toast('⚡ เข้าสู่ระบบด้วยบัญชี Homelab เรียบร้อยค่ะ');
            await onSuccess('sso');
          } catch (err) {
            if (errEl) errEl.textContent = err.message;
            else toast(`❌ ${err.message}`);
            btn.disabled = false;
          }
        };
      });

      // Bind Passkey button
      const pkBtn = containerEl.querySelector('[data-pauth-passkey-go]');
      if (pkBtn) {
        pkBtn.onclick = async () => {
          pkBtn.disabled = true;
          if (errEl) errEl.textContent = '';
          if (stEl) stEl.textContent = '🪪 กรุณาสแกน Face ID / Touch ID...';
          try {
            await loginWithPasskey(m.pin && m.pin.hasFamily ? m.pin.familyCode : '');
            clearParentPinKeyListener();
            toast('🪪 ยืนยันตัวตนด้วย Passkey เรียบร้อยค่ะ');
            await onSuccess('passkey');
          } catch (err) {
            if (stEl) stEl.textContent = '';
            if (errEl) errEl.textContent = err.name === 'NotAllowedError' ? 'ยกเลิกการสแกน Face ID / Touch ID ค่ะ' : err.message;
            pkBtn.disabled = false;
          }
        };
      }

      // Bind Email form
      const emailForm = containerEl.querySelector('[data-pauth-email-form]');
      if (emailForm) {
        emailForm.onsubmit = async (e) => {
          e.preventDefault();
          if (errEl) errEl.textContent = '';
          const email = emailForm.querySelector('input[name="email"]').value.trim();
          const password = emailForm.querySelector('input[name="password"]').value;
          try {
            await api('/api/auth/login', {
              method: 'POST',
              body: JSON.stringify({ email, password })
            });
            clearParentPinKeyListener();
            await onSuccess('email');
          } catch (err) {
            if (errEl) errEl.textContent = err.message;
          }
        };
      }
    };

    render();
  }

  async function loadFamilyByCode(code, { silent = false } = {}) {
    const clean = String(code || '').trim().toUpperCase();
    if (!clean) {
      if (!silent) toast('กรุณาใส่รหัสบ้านค่ะ');
      return false;
    }
    try {
      const r = await api('/api/auth/family-code', { method: 'POST', body: JSON.stringify({ familyCode: clean }) });
      pickedFamily = r.family;
      try {
        localStorage.setItem(LS_FAMILY_CODE, r.family.family_code);
        localStorage.removeItem(LS_MANUAL_FAMILY);
      } catch (_) {}

      const inp = document.getElementById('input-family-code');
      if (inp) inp.value = r.family.family_code;
      document.getElementById('family-code-step').classList.add('hidden');
      document.getElementById('student-pin-step').classList.add('hidden');
      document.getElementById('student-picker-step').classList.remove('hidden');
      document.getElementById('picked-family-name').textContent = r.family.name;
      const badge = document.getElementById('picked-family-badge');
      if (badge) badge.textContent = r.family.family_code;

      const grid = document.getElementById('student-avatar-grid');
      grid.innerHTML = '';
      if (!r.students.length) {
        grid.innerHTML = `
          <div class="empty-kid-box">
            <p class="muted">ยังไม่มีโปรไฟล์น้องในบ้านนี้</p>
            <button type="button" class="btn btn-primary btn-sm mt-xs" id="btn-empty-go-parent">🔒 ผู้ปกครองเข้าเพิ่มโปรไฟล์ลูก</button>
          </div>
        `;
        const goP = document.getElementById('btn-empty-go-parent');
        if (goP) goP.onclick = () => showGatePanel('parent');
      }
      r.students.forEach((s) => {
        const card = document.createElement('button');
        card.type = 'button';
        card.className = 'avatar-card';
        const enrIds = Array.isArray(s.enrolled_subjects) ? s.enrolled_subjects : [];
        const subjTags = enrIds.length
          ? enrIds.map((id) => `<span class="mini-subj-pill ${id}">${id === 'math' ? '🔢 คณิต' : '🗣️ อังกฤษ'}</span>`).join('')
          : '<span class="mini-subj-pill none">รอผู้ปกครองเปิดวิชา</span>';
        card.innerHTML = `
          <div class="avatar-sprite-box">${spriteImgHtml(s.avatar_sprite_url, s.avatar_emoji, 'avatar-sprite-img', s.nickname)}</div>
          <div class="nm">${esc(s.nickname)}</div>
          <div class="meta">⭐ ${s.total_stars} ดาว</div>
          <div class="row center gap-xs mt-xs" style="justify-content:center;flex-wrap:wrap">${subjTags}</div>
        `;
        card.onclick = () => {
          pickedStudent = s;
          pinBuffer = '';
          pinSubmitting = false;
          drawPinDots();
          document.getElementById('pin-student-title').textContent = `ใส่รหัสลับ 4 หลักของ ${s.nickname}`;
          const avBox = document.getElementById('pin-student-avatar');
          if (avBox) avBox.innerHTML = spriteImgHtml(s.avatar_sprite_url, s.avatar_emoji, 'pin-avatar-img', s.nickname);
          document.getElementById('pin-error').textContent = '';
          const stEl = document.getElementById('pin-status');
          if (stEl) stEl.textContent = '';
          document.getElementById('student-picker-step').classList.add('hidden');
          document.getElementById('student-pin-step').classList.remove('hidden');
        };
        grid.appendChild(card);
      });
      return true;
    } catch (e) {
      if (!silent) toast(`❌ ${e.message}`);
      document.getElementById('family-code-step').classList.remove('hidden');
      document.getElementById('student-picker-step').classList.add('hidden');
      document.getElementById('student-pin-step').classList.add('hidden');
      return false;
    }
  }

  function bindGate() {
    const parentToggle = document.getElementById('btn-gate-parent-toggle');
    if (parentToggle) {
      parentToggle.onclick = () => {
        const isParentOpen = !document.getElementById('gate-parent').classList.contains('hidden') ||
          !document.getElementById('gate-register').classList.contains('hidden');
        showGatePanel(isParentOpen ? 'student' : 'parent');
      };
    }
    const backKids = document.getElementById('btn-back-to-kids');
    if (backKids) backKids.onclick = () => showGatePanel('student');
    const showReg = document.getElementById('btn-show-register');
    if (showReg) showReg.onclick = () => showGatePanel('register');
    const backParLogin = document.getElementById('btn-back-to-parent-login');
    if (backParLogin) backParLogin.onclick = () => showGatePanel('parent');

    document.getElementById('btn-load-family').onclick = () => {
      loadFamilyByCode(document.getElementById('input-family-code').value);
    };
    document.getElementById('input-family-code').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        loadFamilyByCode(e.target.value);
      }
    });

    document.getElementById('btn-change-family').onclick = () => {
      try { localStorage.setItem(LS_MANUAL_FAMILY, '1'); } catch (_) {}
      document.getElementById('student-picker-step').classList.add('hidden');
      document.getElementById('family-code-step').classList.remove('hidden');
    };
    document.getElementById('btn-back-avatars').onclick = () => {
      document.getElementById('student-pin-step').classList.add('hidden');
      document.getElementById('student-picker-step').classList.remove('hidden');
    };

    const handlePinInput = async (btn) => {
      if (!btn || !pickedStudent || pinSubmitting) return;
      const errEl = document.getElementById('pin-error');
      const stEl = document.getElementById('pin-status');
      if (errEl) errEl.textContent = '';
      if (btn.dataset.action === 'clear') pinBuffer = '';
      else if (btn.dataset.action === 'back') pinBuffer = pinBuffer.slice(0, -1);
      else if (btn.dataset.digit && pinBuffer.length < 4) pinBuffer += btn.dataset.digit;
      drawPinDots();
      if (pinBuffer.length === 4) {
        pinSubmitting = true;
        if (stEl) stEl.textContent = '⏳ กำลังเข้าห้องเรียน...';
        const pinToSend = pinBuffer;
        try {
          const r = await api('/api/auth/student-pin', {
            method: 'POST',
            body: JSON.stringify({ studentId: pickedStudent.id, pin: pinToSend })
          });
          pinBuffer = '';
          drawPinDots();
          if (stEl) stEl.textContent = '';
          if (r && r.authenticated && r.student) {
            session = r;
            if (r.family && r.family.family_code) {
              try { localStorage.setItem(LS_FAMILY_CODE, r.family.family_code); } catch (_) {}
            }
            await loadStudentLobby();
          } else {
            await bootSession();
          }
        } catch (err) {
          if (stEl) stEl.textContent = '';
          if (errEl) errEl.textContent = err.message;
          pinBuffer = '';
          drawPinDots();
        } finally {
          pinSubmitting = false;
        }
      }
    };

    const pinPadEl = document.getElementById('pin-pad');
    let lastPinTouchTs = 0;
    pinPadEl.addEventListener('touchend', (e) => {
      const btn = e.target.closest('button');
      if (!btn) return;
      e.preventDefault();
      lastPinTouchTs = Date.now();
      handlePinInput(btn);
    }, { passive: false });
    pinPadEl.addEventListener('click', (e) => {
      if (Date.now() - lastPinTouchTs < 500) return;
      const btn = e.target.closest('button');
      if (btn) handlePinInput(btn);
    });

    // Register Relative Parent
    document.getElementById('form-register-parent').onsubmit = async (e) => {
      e.preventDefault();
      const msg = document.getElementById('reg-msg');
      msg.textContent = '';
      try {
        const r = await api('/api/auth/register-parent', {
          method: 'POST',
          body: JSON.stringify({
            familyName: document.getElementById('reg-family').value.trim(),
            displayName: document.getElementById('reg-name').value.trim(),
            email: document.getElementById('reg-email').value.trim(),
            password: document.getElementById('reg-pass').value
          })
        });
        msg.textContent = `✅ ${r.message} (รหัสบ้าน: ${r.familyCode})`;
        e.target.reset();
      } catch (err) {
        msg.textContent = `❌ ${err.message}`;
      }
    };
  }

  function drawPinDots() {
    const dots = document.querySelectorAll('#pin-dots span');
    dots.forEach((d, i) => d.classList.toggle('filled', i < pinBuffer.length));
  }

  function openParentQuickLogin({ testMode = false } = {}) {
    const titleEl = document.getElementById('plogin-title');
    const subEl = document.getElementById('plogin-sub');
    if (titleEl) titleEl.textContent = testMode ? '🧪 ทดสอบวิธีเข้าสู่ระบบผู้ปกครอง' : '🔒 เข้าโหมดผู้ปกครอง';
    if (subEl) subEl.textContent = testMode
      ? 'ลองสลับแท็บและทดสอบวิธีที่เปิดใช้งานไว้ได้เลยค่ะ (กดบันทึกการตั้งค่าก่อนเพื่อให้ผลล่าสุด)'
      : 'สำหรับคุณพ่อคุณแม่จัดการวิชาและเวลาเรียน';
    openModal('modal-parent-login');
    mountParentAuthWidget(document.getElementById('modal-parent-auth-root'), {
      testMode,
      onSuccess: async () => {
        closeModal('modal-parent-login');
        await bootSession();
      }
    });
  }

  async function openMyAuthModal() {
    openModal('modal-my-auth');
    const body = document.getElementById('myauth-body');
    body.innerHTML = '<div class="muted text-sm" style="text-align:center;padding:24px">⏳ กำลังโหลดข้อมูล...</div>';
    try {
      const pkRes = await api('/api/auth/passkey/list');
      const passkeys = pkRes.passkeys || [];
      const hasCustomPin = Boolean(session && session.user && session.user.hasCustomPin);
      const canPk = supportsPasskey();
      body.innerHTML = `
        <div class="stack gap-md">
          <div class="enroll-sched-box">
            <div class="row between center gap-xs">
              <b>🔢 PIN ผู้ปกครอง 4 หลักของฉัน</b>
              <span class="status-chip completed">${hasCustomPin ? 'ตั้ง PIN แยกไว้แล้ว' : 'ใช้รหัส 4 หลักเดิม'}</span>
            </div>
            <p class="muted text-xs mt-xs">ใช้กดเข้าหน้าผู้ปกครองแบบไวบน iPad (ไม่ต้องพิมพ์อีเมล)</p>
            <div class="row gap-xs mt-sm">
              <input id="myauth-pin-input" type="password" inputmode="numeric" maxlength="4" pattern="\\d{4}" placeholder="ใส่เลข 4 หลักใหม่ เช่น 2569" autocomplete="off" class="inp flex-1" />
              <button type="button" id="btn-myauth-save-pin" class="btn btn-gold btn-sm">💾 บันทึก PIN</button>
            </div>
          </div>

          <div class="enroll-sched-box">
            <div class="row between center gap-xs">
              <b>🪪 Face ID / Touch ID (Passkey)</b>
              <span class="status-chip">${passkeys.length} เครื่อง</span>
            </div>
            <p class="muted text-xs mt-xs">${canPk
              ? 'ลงทะเบียนเครื่องนี้ไว้สแกนหน้า/ลายนิ้วมือเข้าหน้าผู้ปกครองได้ใน 1 แตะค่ะ'
              : 'เบราว์เซอร์นี้หรือการเชื่อมต่อแบบ HTTP ไม่รองรับ Passkey (ต้องเปิดผ่าน HTTPS ค่ะ)'}</p>
            ${canPk ? `
              <div class="row gap-xs mt-sm">
                <input id="myauth-pk-name" type="text" placeholder="ชื่อเครื่อง เช่น ${esc(defaultDeviceLabel())}" class="inp flex-1" />
                <button type="button" id="btn-myauth-add-pk" class="btn btn-primary btn-sm">➕ ลงทะเบียนเครื่องนี้</button>
              </div>
            ` : ''}
            <div class="stack gap-xs mt-sm" id="myauth-pk-list">
              ${passkeys.length ? passkeys.map((pk) => `
                <div class="auth-passkey-row">
                  <div>
                    <b>🪪 ${esc(pk.deviceName)}</b>
                    <div class="muted text-xs">เพิ่มเมื่อ ${esc(fmtDateShortThai(pk.createdAt.slice(0, 10)))}${pk.lastUsedAt ? ` · ใช้ล่าสุด ${esc(fmtBkkTime(pk.lastUsedAt))}` : ''}</div>
                  </div>
                  <button type="button" class="btn btn-ghost btn-xs" data-myauth-del-pk="${pk.id}">🗑️</button>
                </div>
              `).join('') : '<div class="muted text-xs">ยังไม่มีอุปกรณ์ที่ลงทะเบียน Passkey</div>'}
            </div>
          </div>
        </div>
      `;

      const savePinBtn = document.getElementById('btn-myauth-save-pin');
      if (savePinBtn) {
        savePinBtn.onclick = async () => {
          const pinVal = (document.getElementById('myauth-pin-input').value || '').trim();
          if (!/^\d{4}$/.test(pinVal)) return toast('❌ กรุณาใส่ตัวเลข 4 หลักค่ะ');
          try {
            await api('/api/auth/parent-pin/set', { method: 'POST', body: JSON.stringify({ pin: pinVal }) });
            if (session && session.user) session.user.hasCustomPin = true;
            toast('✅ บันทึก PIN ผู้ปกครอง 4 หลักเรียบร้อยค่ะ!');
            openMyAuthModal();
          } catch (err) { toast(`❌ ${err.message}`); }
        };
      }
      const addPkBtn = document.getElementById('btn-myauth-add-pk');
      if (addPkBtn) {
        addPkBtn.onclick = async () => {
          addPkBtn.disabled = true;
          try {
            const devName = document.getElementById('myauth-pk-name').value.trim();
            await registerDevicePasskey(devName);
            toast('✅ ลงทะเบียน Face ID / Touch ID เรียบร้อยค่ะ!');
            openMyAuthModal();
          } catch (err) {
            toast(`❌ ${err.name === 'NotAllowedError' ? 'ยกเลิกการลงทะเบียน Passkey ค่ะ' : err.message}`);
            addPkBtn.disabled = false;
          }
        };
      }
      body.querySelectorAll('[data-myauth-del-pk]').forEach((b) => {
        b.onclick = async () => {
          if (!confirm('ลบ Passkey ของอุปกรณ์นี้ใช่ไหมคะ?')) return;
          await api(`/api/auth/passkey/${b.dataset.myauthDelPk}`, { method: 'DELETE' });
          toast('ลบ Passkey แล้วค่ะ');
          openMyAuthModal();
        };
      });
    } catch (err) {
      body.innerHTML = `<div class="err-msg">${esc(err.message)}</div>`;
    }
  }

  // ==================== SUPER-SIMPLE 2-STEP TIME PICKER & RESCHEDULE SHEET ====================
  function openSimpleTimeModal({
    mode = 'book', // 'book' | 'reschedule'
    student = null,
    enrollments = [],
    booking = null,
    defaultSubject = 'english',
    isParent = false,
    scheduleMode = 'free',
    onDone = () => {}
  }) {
    const titleEl = document.getElementById('stime-title');
    const subEl = document.getElementById('stime-sub');
    const body = document.getElementById('stime-body');
    const isResched = mode === 'reschedule' && Boolean(booking);
    const needsApproval = isResched && !isParent && scheduleMode === 'approval';

    const enrolledSubjects = (enrollments || []).filter((e) => e.isEnrolled);
    let selectedSubject = isResched
      ? (booking.subject || 'english')
      : (enrolledSubjects.some((e) => e.subjectId === defaultSubject)
        ? defaultSubject
        : (enrolledSubjects[0] ? enrolledSubjects[0].subjectId : 'english'));

    // Smart default date & time (avoid past slots automatically)
    const nowBkk = new Date(Date.now() + 7 * 3600 * 1000);
    const nowHour = nowBkk.getUTCHours();
    const nowMin = nowBkk.getUTCMinutes();
    const todayKey = bkkOffsetDateKey(0);
    const tomorrowKey = bkkOffsetDateKey(1);
    const dayAfterKey = bkkOffsetDateKey(2);

    let selectedDate = nowHour >= 21 ? tomorrowKey : todayKey;
    let selectedTime = '17:30';
    let showOtherDate = false;
    let selectedDuration = booking ? (booking.durationMin || 15) : 15;
    let selectedTeacherId = booking ? (booking.teacherId || '') : '';
    let noteText = '';

    // Pick first available upcoming time slot for default date
    const isSlotInPast = (dateKey, hhmm) => {
      if (isParent) return false;
      const ms = Date.parse(bkkDateTimeToIso(dateKey, hhmm));
      return ms < Date.now() + 2 * 60 * 1000;
    };
    const pickValidSlot = (dk) => {
      const allSlots = TIME_GROUPS.flatMap((g) => g.slots);
      if (!isSlotInPast(dk, selectedTime)) return selectedTime;
      const firstOk = allSlots.find((tm) => !isSlotInPast(dk, tm));
      if (firstOk) return firstOk;
      if (dk === todayKey) {
        const soonMs = Date.now() + 5 * 60 * 1000;
        if (fmtBkkDateKey(soonMs) === todayKey) {
          const soonBkk = new Date(soonMs + 7 * 3600 * 1000);
          return `${String(soonBkk.getUTCHours()).padStart(2, '0')}:${String(soonBkk.getUTCMinutes()).padStart(2, '0')}`;
        }
        return '23:59';
      }
      return '17:30';
    };
    selectedTime = pickValidSlot(selectedDate);

    if (isResched) {
      titleEl.textContent = needsApproval ? '🕐 ขอเลื่อนเวลาเรียน' : '🕐 เปลี่ยนเวลาเรียน';
      subEl.textContent = needsApproval
        ? 'กดขอเรียนตอนนี้เลย หรือเลือกวัน-เวลาใหม่แล้วรอผู้ปกครองอนุมัติค่ะ'
        : 'กดเรียนตอนนี้เลย หรือเลือกวันและเวลาใหม่ที่สะดวกได้เลยค่ะ';
    } else {
      titleEl.textContent = isParent
        ? `📅 นัดเวลาเรียนให้น้อง ${student ? student.nickname : ''}`
        : '📅 เลือกเวลาเรียน';
      subEl.textContent = 'กดเรียนตอนนี้เลย หรือเลือกวัน → แตะเวลา → ยืนยัน';
    }

    openModal('modal-simple-time');

    const draw = () => {
      const isCustomDate = ![todayKey, tomorrowKey, dayAfterKey].includes(selectedDate);
      const dayLabelShort = selectedDate === todayKey ? 'วันนี้'
        : selectedDate === tomorrowKey ? 'พรุ่งนี้'
          : selectedDate === dayAfterKey ? 'มะรืนนี้'
            : fmtDateShortThai(selectedDate);

      const confirmBtnLabel = isResched
        ? (needsApproval
          ? `📩 ส่งคำขอเลื่อนเป็น ${dayLabelShort} ${selectedTime} น.`
          : `✅ เปลี่ยนเป็น ${dayLabelShort} ${selectedTime} น.`)
        : `✅ ยืนยันเรียน${subjectLabel(selectedSubject)} ${dayLabelShort} ${selectedTime} น.`;

      const teacherOpts = '<option value="">🎲 ให้ระบบสุ่มคุณครูให้ (แนะนำ)</option>' +
        (catalog.teachers || []).map((t) => `<option value="${t.id}" ${selectedTeacherId === t.id ? 'selected' : ''}>${esc(t.name)} (${esc(t.roleTitle)})</option>`).join('');

      const allPresetsDisabled = !isParent && TIME_GROUPS.every((g) => g.slots.every((tm) => isSlotInPast(selectedDate, tm)));
      let instantSectionHtml = '';
      if (isParent && !isResched) {
        instantSectionHtml = `
          <div class="stime-now-bar">
            <button type="button" class="btn btn-mint-soft flex-1" id="btn-st-parent-now">
              ⚡ เปิดห้องให้น้องเรียนตอนนี้เลย
            </button>
            <button type="button" class="btn btn-mint" id="btn-st-parent-test-now">
              ▶ เปิด &amp; เข้าทดสอบทันที
            </button>
          </div>
          <div class="stime-or-divider"><span>หรือเลือกวันและเวลาล่วงหน้า</span></div>
        `;
      } else if (isParent && isResched) {
        instantSectionHtml = `
          <div class="stime-now-bar">
            <button type="button" class="btn btn-mint-soft flex-1" id="btn-st-parent-resched-now">
              ⚡ เลื่อนมาเรียนตอนนี้เลย
            </button>
            <button type="button" class="btn btn-mint" id="btn-st-parent-resched-test-now">
              ▶ เลื่อน &amp; เข้าทดสอบทันที
            </button>
          </div>
          <div class="stime-or-divider"><span>หรือเลือกวันและเวลาใหม่</span></div>
        `;
      } else if (!isParent && !isResched && scheduleMode !== 'parent_only') {
        instantSectionHtml = `
          <button type="button" class="btn btn-mint stime-now-btn" id="btn-st-kid-now">
            ⚡ จองเรียน${esc(subjectLabel(selectedSubject))}ตอนนี้เลย (เข้าห้องได้ทันที!)
          </button>
          <div class="stime-or-divider"><span>หรือนัดเวลาล่วงหน้า</span></div>
        `;
      } else if (!isParent && isResched && scheduleMode !== 'parent_only') {
        instantSectionHtml = `
          <button type="button" class="btn ${needsApproval ? 'btn-mint-soft' : 'btn-mint'} stime-now-btn" id="btn-st-kid-resched-now">
            ${needsApproval
              ? '⚡ ขอเลื่อนมาเรียนตอนนี้เลย (รอผู้ปกครองอนุมัติ)'
              : '⚡ เลื่อนมาเรียนตอนนี้เลย (เข้าห้องได้ทันที!)'}
          </button>
          <div class="stime-or-divider"><span>หรือเลือกวันและเวลาใหม่</span></div>
        `;
      }

      body.innerHTML = `
        <div class="stack gap-md">
          ${isResched ? `
            <div class="stime-current-pill">
              ${subjectChipHtml(booking)}
              <span>เวลาเดิม: <b>${esc(fmtFriendlyDateTime(booking.scheduledStartIso))}</b></span>
            </div>
          ` : (enrolledSubjects.length > 1 ? `
            <div>
              <div class="stime-step-lbl">เลือกวิชา</div>
              <div class="stime-subj-row">
                ${enrolledSubjects.map((e) => `
                  <button type="button" class="stime-subj-btn ${selectedSubject === e.subjectId ? 'active ' + e.subjectId : ''}" data-st-subj="${e.subjectId}">
                    ${spriteImgHtml(subjectSprite(e.subjectId), e.emoji, 'stime-subj-sprite', e.label.th)}
                    <span>${esc(e.label.th)}</span>
                  </button>
                `).join('')}
              </div>
            </div>
          ` : `
            <div class="stime-current-pill">
              <span class="subject-chip ${selectedSubject}">${selectedSubject === 'math' ? '🔢 คณิตศาสตร์' : '🗣️ ภาษาอังกฤษ'}</span>
              <span>นัดเวลาเรียนวิชานี้</span>
            </div>
          `)}

          ${instantSectionHtml}

          <div>
            <div class="stime-step-lbl">1. เลือกวัน</div>
            <div class="stime-day-row">
              <button type="button" class="stime-day-btn ${selectedDate === todayKey && !showOtherDate ? 'active' : ''}" data-st-day="${todayKey}">
                <b>วันนี้</b><span>${fmtDateShortThai(todayKey)}</span>
              </button>
              <button type="button" class="stime-day-btn ${selectedDate === tomorrowKey && !showOtherDate ? 'active' : ''}" data-st-day="${tomorrowKey}">
                <b>พรุ่งนี้</b><span>${fmtDateShortThai(tomorrowKey)}</span>
              </button>
              <button type="button" class="stime-day-btn ${selectedDate === dayAfterKey && !showOtherDate ? 'active' : ''}" data-st-day="${dayAfterKey}">
                <b>มะรืนนี้</b><span>${fmtDateShortThai(dayAfterKey)}</span>
              </button>
              <button type="button" class="stime-day-btn ${showOtherDate || isCustomDate ? 'active' : ''}" id="btn-st-other-day">
                <b>วันอื่น</b><span>${isCustomDate ? fmtDateShortThai(selectedDate) : 'เลือกวัน'}</span>
              </button>
            </div>
            <div class="mt-xs ${showOtherDate || isCustomDate ? '' : 'hidden'}" id="st-other-date-wrap">
              <input type="date" id="inp-st-date" class="inp" value="${selectedDate}" ${isParent ? '' : `min="${todayKey}"`} />
            </div>
          </div>

          <div>
            <div class="stime-step-lbl">2. เลือกเวลา</div>
            ${allPresetsDisabled ? '<div class="stime-late-hint mb-xs">🌙 เลยช่วงเวลาแนะนำวันนี้แล้ว — กดปุ่ม <b>⚡ เรียนตอนนี้เลย</b> ด้านบน หรือพิมพ์เวลาเองด้านล่างได้เลยค่ะ</div>' : ''}
            <div class="stack gap-xs">
              ${TIME_GROUPS.map((grp) => `
                <div class="stime-group">
                  <div class="stime-grp-lbl">${grp.label}</div>
                  <div class="stime-slot-grid">
                    ${grp.slots.map((tm) => {
                      const disabled = isSlotInPast(selectedDate, tm);
                      return `<button type="button" class="stime-slot-btn ${selectedTime === tm ? 'active' : ''}" data-st-slot="${tm}" ${disabled ? 'disabled' : ''}>${tm}</button>`;
                    }).join('')}
                  </div>
                </div>
              `).join('')}
            </div>
            <div class="stime-custom-row mt-xs">
              <span class="muted text-xs">หรือพิมพ์เวลาเอง:</span>
              <input type="time" id="inp-st-custom-time" class="inp inp-sm" style="width:auto" value="${selectedTime}" />
            </div>
          </div>

          ${needsApproval ? `
            <label class="lbl">บอกคุณพ่อคุณแม่สั้นๆ (ไม่บังคับ)
              <input type="text" id="inp-st-note" class="inp" maxlength="100" placeholder="เช่น เพิ่งกลับจากข้างนอก พร้อมเรียนตอนนี้เลยค่ะ" value="${esc(noteText)}" autocomplete="off" data-lpignore="true" />
            </label>
          ` : ''}

          ${!isResched ? `
            <details class="stime-more">
              <summary>ตัวเลือกเพิ่มเติม (ความยาวคาบ / เลือกคุณครู)</summary>
              <div class="grid-2 gap-sm mt-xs">
                <label class="lbl text-xs">ความยาวคาบ
                  <select id="sel-st-dur" class="inp inp-sm">
                    <option value="10" ${selectedDuration === 10 ? 'selected' : ''}>10 นาที</option>
                    <option value="15" ${selectedDuration === 15 ? 'selected' : ''}>15 นาที (แนะนำ)</option>
                    <option value="20" ${selectedDuration === 20 ? 'selected' : ''}>20 นาที</option>
                  </select>
                </label>
                <label class="lbl text-xs">เลือกคุณครู
                  <select id="sel-st-teacher" class="inp inp-sm">${teacherOpts}</select>
                </label>
              </div>
            </details>
          ` : ''}

          <button type="button" class="btn btn-gold btn-lg stime-submit-btn" id="btn-st-confirm">${esc(confirmBtnLabel)}</button>
        </div>
      `;

      body.querySelectorAll('[data-st-subj]').forEach((b) => {
        b.onclick = () => { selectedSubject = b.dataset.stSubj; draw(); };
      });
      body.querySelectorAll('[data-st-day]').forEach((b) => {
        b.onclick = () => {
          selectedDate = b.dataset.stDay;
          showOtherDate = false;
          selectedTime = pickValidSlot(selectedDate);
          draw();
        };
      });
      const otherBtn = document.getElementById('btn-st-other-day');
      if (otherBtn) {
        otherBtn.onclick = () => {
          showOtherDate = true;
          const wrap = document.getElementById('st-other-date-wrap');
          if (wrap) wrap.classList.remove('hidden');
          const inp = document.getElementById('inp-st-date');
          if (inp) inp.focus();
        };
      }
      const dateInp = document.getElementById('inp-st-date');
      if (dateInp) {
        dateInp.onchange = () => {
          if (dateInp.value) {
            selectedDate = dateInp.value;
            selectedTime = pickValidSlot(selectedDate);
            draw();
          }
        };
      }
      body.querySelectorAll('[data-st-slot]').forEach((b) => {
        b.onclick = () => { selectedTime = b.dataset.stSlot; draw(); };
      });
      const customTime = document.getElementById('inp-st-custom-time');
      if (customTime) {
        customTime.onchange = () => {
          if (customTime.value) { selectedTime = customTime.value; draw(); }
        };
      }
      const noteInp = document.getElementById('inp-st-note');
      if (noteInp) noteInp.oninput = () => { noteText = noteInp.value; };
      const durSel = document.getElementById('sel-st-dur');
      if (durSel) durSel.onchange = () => { selectedDuration = Number(durSel.value) || 15; };
      const teaSel = document.getElementById('sel-st-teacher');
      if (teaSel) teaSel.onchange = () => { selectedTeacherId = teaSel.value || ''; };

      const parentBookNow = async (enterImmediately) => {
        if (enterImmediately && window.BrightSpeakLive) window.BrightSpeakLive.unlockAudio();
        const b1 = document.getElementById('btn-st-parent-now');
        const b2 = document.getElementById('btn-st-parent-test-now');
        if (b1) b1.disabled = true;
        if (b2) b2.disabled = true;
        try {
          const r = await api('/api/bookings', {
            method: 'POST',
            body: JSON.stringify({
              studentId: student.id,
              scheduledStartIso: new Date(Date.now() + 30 * 1000).toISOString(),
              durationMin: selectedDuration || 15,
              teacherId: selectedTeacherId || null,
              subject: selectedSubject
            })
          });
          closeModal('modal-simple-time');
          if (enterImmediately && r.booking && r.booking.id) {
            toast(`▶ กำลังเข้าห้องทดสอบวิชา${subjectLabel(selectedSubject)}...`);
            enterLiveClass(r.booking.id, 'view-portal');
          } else {
            toast(`⚡ เปิดห้องเรียน${subjectLabel(selectedSubject)}ให้เข้าเรียนได้ทันทีแล้วค่ะ!`);
            await onDone();
          }
        } catch (err) {
          toast(`❌ ${err.message}`);
          if (b1) b1.disabled = false;
          if (b2) b2.disabled = false;
        }
      };
      const parentNowBtn = document.getElementById('btn-st-parent-now');
      if (parentNowBtn) parentNowBtn.onclick = () => parentBookNow(false);
      const parentTestNowBtn = document.getElementById('btn-st-parent-test-now');
      if (parentTestNowBtn) parentTestNowBtn.onclick = () => parentBookNow(true);

      const parentReschedNow = async (enterImmediately) => {
        if (enterImmediately && window.BrightSpeakLive) window.BrightSpeakLive.unlockAudio();
        const b1 = document.getElementById('btn-st-parent-resched-now');
        const b2 = document.getElementById('btn-st-parent-resched-test-now');
        if (b1) b1.disabled = true;
        if (b2) b2.disabled = true;
        try {
          await api(`/api/bookings/${booking.id}/unlock`, { method: 'POST' });
          closeModal('modal-simple-time');
          if (enterImmediately) {
            toast('▶ กำลังเข้าห้องทดสอบทันที...');
            enterLiveClass(booking.id, 'view-portal');
          } else {
            toast('⚡ เลื่อนมาเรียนตอนนี้เลยเรียบร้อยค่ะ!');
            await onDone();
          }
        } catch (err) {
          toast(`❌ ${err.message}`);
          if (b1) b1.disabled = false;
          if (b2) b2.disabled = false;
        }
      };
      const parentReschedNowBtn = document.getElementById('btn-st-parent-resched-now');
      if (parentReschedNowBtn) parentReschedNowBtn.onclick = () => parentReschedNow(false);
      const parentReschedTestBtn = document.getElementById('btn-st-parent-resched-test-now');
      if (parentReschedTestBtn) parentReschedTestBtn.onclick = () => parentReschedNow(true);

      const kidNowBtn = document.getElementById('btn-st-kid-now');
      if (kidNowBtn) {
        kidNowBtn.onclick = async () => {
          kidNowBtn.disabled = true;
          try {
            await api('/api/bookings', {
              method: 'POST',
              body: JSON.stringify({
                scheduledStartIso: new Date(Date.now() + 30 * 1000).toISOString(),
                durationMin: selectedDuration || 15,
                teacherId: null,
                subject: selectedSubject
              })
            });
            toast(`⚡ จองเรียน${subjectLabel(selectedSubject)}ตอนนี้เลยเรียบร้อย! กดปุ่มสีเขียว "▶ เข้าห้องเรียนเลย!" ได้ทันทีค่ะ`);
            closeModal('modal-simple-time');
            await onDone();
          } catch (err) {
            toast(`❌ ${err.message}`);
            kidNowBtn.disabled = false;
          }
        };
      }

      const kidReschedNowBtn = document.getElementById('btn-st-kid-resched-now');
      if (kidReschedNowBtn) {
        kidReschedNowBtn.onclick = async () => {
          kidReschedNowBtn.disabled = true;
          try {
            const r = await api(`/api/bookings/${booking.id}/reschedule`, {
              method: 'POST',
              body: JSON.stringify({
                newStartIso: new Date(Date.now() + 30 * 1000).toISOString(),
                note: noteText || (needsApproval ? 'พร้อมเรียนตอนนี้เลยค่ะ' : '')
              })
            });
            if (r.mode === 'pending') {
              toast('📩 ส่งคำขอเรียนตอนนี้เลยให้ผู้ปกครองแล้วค่ะ รอผู้ปกครองกดอนุมัติแป๊บเดียวนะ');
            } else {
              toast('⚡ เลื่อนมาเรียนตอนนี้เลยแล้ว! กดปุ่มสีเขียว "▶ เข้าห้องเรียนเลย!" ได้ทันทีค่ะ');
            }
            closeModal('modal-simple-time');
            await onDone();
          } catch (err) {
            toast(`❌ ${err.message}`);
            kidReschedNowBtn.disabled = false;
          }
        };
      }

      const confirmBtn = document.getElementById('btn-st-confirm');
      if (confirmBtn) {
        confirmBtn.onclick = async () => {
          const iso = bkkDateTimeToIso(selectedDate, selectedTime);
          confirmBtn.disabled = true;
          try {
            if (isResched) {
              const r = await api(`/api/bookings/${booking.id}/reschedule`, {
                method: 'POST',
                body: JSON.stringify({ newStartIso: iso, note: noteText })
              });
              if (r.mode === 'pending') {
                toast(`📩 ส่งคำขอเลื่อนเป็น ${dayLabelShort} ${selectedTime} น. ให้ผู้ปกครองแล้วค่ะ`);
              } else {
                toast(`✅ เปลี่ยนเวลาเรียนเป็น ${dayLabelShort} ${selectedTime} น. เรียบร้อยค่ะ!`);
              }
            } else {
              await api('/api/bookings', {
                method: 'POST',
                body: JSON.stringify({
                  studentId: isParent && student ? student.id : undefined,
                  scheduledStartIso: iso,
                  durationMin: selectedDuration || 15,
                  teacherId: selectedTeacherId || null,
                  subject: selectedSubject
                })
              });
              toast(`✅ นัดเรียน${subjectLabel(selectedSubject)} ${dayLabelShort} ${selectedTime} น. เรียบร้อยค่ะ!`);
            }
            closeModal('modal-simple-time');
            await onDone();
          } catch (err) {
            toast(`❌ ${err.message}`);
            confirmBtn.disabled = false;
          }
        };
      }
    };

    draw();
  }

  // ==================== STUDENT SCHEDULE MODAL (Clean, Kid-Friendly, Zero Cost/Tokens!) ====================
  function openStudentScheduleModal({ student, bookings = [], enrollments = [], scheduleMode = 'free', onChanged = () => {} }) {
    openModal('modal-student-schedule');
    const body = document.getElementById('ssched-body');
    const active = bookings
      .filter((b) => b.status === 'booked' || b.status === 'in_progress')
      .sort((a, b) => Date.parse(a.scheduledStartIso) - Date.parse(b.scheduledStartIso));
    const past = bookings
      .filter((b) => b.status === 'completed')
      .sort((a, b) => Date.parse(b.startedAt || b.scheduledStartIso) - Date.parse(a.startedAt || a.scheduledStartIso));
    const canKidEdit = scheduleMode !== 'parent_only';
    const enrolledList = enrollments.filter((e) => e.isEnrolled);

    body.innerHTML = `
      <div class="stack gap-md">
        <div>
          <div class="row between center mb-xs">
            <h4>📌 คิวเรียนที่จะถึง (${active.length})</h4>
            ${canKidEdit && enrolledList.length ? '<button type="button" class="btn btn-gold btn-xs" id="btn-ssched-add">+ นัดเวลาเพิ่ม</button>' : ''}
          </div>
          ${active.length ? `
            <div class="stack gap-xs">
              ${active.map((b) => `
                <div class="simple-bk-row">
                  <div class="flex-1" style="min-width:0">
                    <div class="row center gap-xs">${subjectChipHtml(b)} <b>${esc(fmtFriendlyDateTime(b.scheduledStartIso))}</b></div>
                    <div class="muted text-xs mt-xs">👩‍🏫 ${esc(b.teacherName === 'Auto-Assigned 1h Before Class' ? 'สุ่มคุณครูก่อนเรียน 1 ชม.' : b.teacherName)} · ${b.durationMin} นาที</div>
                    ${b.rescheduleStatus === 'pending' && b.rescheduleRequestedIso ? `<div class="resched-pending-tag mt-xs">⏳ ขอเลื่อนเป็น ${esc(fmtFriendlyDateTime(b.rescheduleRequestedIso))} (รอผู้ปกครองอนุมัติ)</div>` : ''}
                  </div>
                  <div class="row center gap-xs">
                    ${b.canJoin ? `<button type="button" class="btn btn-gold btn-sm" data-ss-enter="${b.id}">▶ เข้าเรียน</button>` : ''}
                    ${canKidEdit && b.canReschedule ? `<button type="button" class="btn btn-secondary btn-xs" data-ss-resched="${b.id}">🕐 เลื่อนเวลา</button>` : ''}
                    ${canKidEdit && b.status === 'booked' ? `<button type="button" class="btn btn-ghost btn-xs" data-ss-cancel="${b.id}" title="ยกเลิกคิว">✕</button>` : ''}
                  </div>
                </div>
              `).join('')}
            </div>
          ` : '<div class="cal-empty-day">ยังไม่มีคิวเรียนที่นัดไว้ค่ะ</div>'}
        </div>

        <div>
          <h4 class="mb-xs">⭐ คาบที่เรียนจบแล้ว (${past.length})</h4>
          ${past.length ? `
            <div class="stack gap-xs">
              ${past.slice(0, 10).map((b) => `
                <div class="simple-bk-row done">
                  <div class="flex-1" style="min-width:0">
                    <div class="row center gap-xs">${subjectChipHtml(b)} <b>${esc(fmtFriendlyDateTime(b.startedAt || b.scheduledStartIso))}</b></div>
                    <div class="muted text-xs">👩‍🏫 ${esc(b.teacherName)}</div>
                  </div>
                  <span class="kid-star-earned">⭐ +${Number(b.starsEarned) || 0}</span>
                </div>
              `).join('')}
            </div>
          ` : '<div class="muted text-sm">ยังไม่มีประวัติคาบเรียน ลองเข้าคาบแรกเพื่อสะสมดาวเลย!</div>'}
        </div>
      </div>
    `;

    const addBtn = document.getElementById('btn-ssched-add');
    if (addBtn) {
      addBtn.onclick = () => {
        closeModal('modal-student-schedule');
        openSimpleTimeModal({
          mode: 'book', student, enrollments, isParent: false, scheduleMode, onDone: onChanged
        });
      };
    }
    body.querySelectorAll('[data-ss-enter]').forEach((btn) => {
      btn.onclick = () => {
        closeModal('modal-student-schedule');
        enterLiveClass(btn.dataset.ssEnter, 'view-student-lobby');
      };
    });
    body.querySelectorAll('[data-ss-resched]').forEach((btn) => {
      btn.onclick = () => {
        const bk = bookings.find((x) => x.id === btn.dataset.ssResched);
        if (!bk) return;
        closeModal('modal-student-schedule');
        openSimpleTimeModal({
          mode: 'reschedule', student, enrollments, booking: bk, isParent: false, scheduleMode, onDone: onChanged
        });
      };
    });
    body.querySelectorAll('[data-ss-cancel]').forEach((btn) => {
      btn.onclick = async () => {
        if (!confirm('ยกเลิกคิวเรียนนี้ใช่ไหมคะ?')) return;
        try {
          await api(`/api/bookings/${btn.dataset.ssCancel}`, { method: 'DELETE' });
          toast('ยกเลิกคิวเรียนแล้วค่ะ');
          closeModal('modal-student-schedule');
          await onChanged();
        } catch (err) { toast(`❌ ${err.message}`); }
      };
    });
  }

  // ==================== STAR SHOP & FREE REVIEW DECK MODALS ====================
  async function openStarShopModal(studentId, onUpdated = () => {}) {
    openModal('modal-shop');
    const body = document.getElementById('shop-modal-body');
    const sub = document.getElementById('shop-wallet-sub');
    body.innerHTML = '<div class="muted" style="padding:24px;text-align:center">⏳ กำลังเปิดร้านรางวัล...</div>';
    try {
      const res = await api(`/api/students/${studentId}/rewards`);
      const rw = res.rewards;
      if (sub) {
        sub.textContent = `ดาวที่ใช้แลกได้: ${rw.availableStars} ⭐ · ดาวสะสมทั้งหมด: ${rw.totalStars} ⭐`;
      }
      const companions = (rw.items || []).filter((x) => x.category === 'companion');
      const frames = (rw.items || []).filter((x) => x.category === 'frame');
      const stickers = (rw.items || []).filter((x) => x.category === 'sticker');
      const badges = rw.badges || [];

      const renderItemBtn = (it, equippedId) => {
        const isEq = it.id === equippedId;
        if (isEq) return '<button type="button" class="btn btn-secondary btn-xs" disabled>✓ ใช้อยู่</button>';
        if (it.owned) return `<button type="button" class="btn btn-primary btn-xs" data-shop-equip="${it.id}">✨ ใช้เลย</button>`;
        return `<button type="button" class="btn btn-gold btn-xs" data-shop-buy="${it.id}" ${it.canAfford ? '' : 'disabled'}>${it.canAfford ? `🎁 แลก ${it.cost} ⭐` : `🔒 ขาด ${it.cost - rw.availableStars} ⭐`}</button>`;
      };

      body.innerHTML = `
        <div class="shop-wallet-bar">
          <div class="shop-wallet-pill gold">⭐ ใช้แลกได้ <b>${rw.availableStars}</b> ดาว</div>
          <div class="shop-wallet-pill">🏆 สะสมทั้งหมด <b>${rw.totalStars}</b> ดาว</div>
          <div class="shop-wallet-pill">🏅 เหรียญ <b>${badges.filter((b) => b.earned).length}/${badges.length}</b></div>
        </div>

        <h4 class="shop-sec-title">🐾 คู่หู 3D ของฉัน</h4>
        <div class="shop-grid">
          ${companions.map((it) => `
            <div class="shop-card rarity-${esc(it.rarity)} ${it.id === rw.avatarSprite ? 'equipped' : ''}">
              <span class="rarity-pill ${esc(it.rarity)}">${esc(it.rarity.toUpperCase())}</span>
              <div class="shop-sprite-wrap">${spriteImgHtml(it.sprite, it.emoji, 'shop-sprite-img', it.name)}</div>
              <div class="shop-item-name">${esc(it.name)}</div>
              <div class="shop-item-tag">${esc(it.tagline)}</div>
              <div class="mt-xs">${renderItemBtn(it, rw.avatarSprite)}</div>
            </div>
          `).join('')}
        </div>

        <h4 class="shop-sec-title mt-md">🖼️ ธีมสีการ์ดหน้าแรก</h4>
        <div class="shop-grid frames-grid">
          ${frames.map((it) => `
            <div class="shop-card rarity-${esc(it.rarity)} ${it.id === rw.equippedFrame ? 'equipped' : ''}">
              <span class="rarity-pill ${esc(it.rarity)}">${esc(it.rarity.toUpperCase())}</span>
              <div class="frame-swatch" style="background:${it.previewBg}"><span>${esc(it.emoji)}</span></div>
              <div class="shop-item-name">${esc(it.name)}</div>
              <div class="shop-item-tag">${esc(it.tagline)}</div>
              <div class="mt-xs">${renderItemBtn(it, rw.equippedFrame)}</div>
            </div>
          `).join('')}
        </div>

        <h4 class="shop-sec-title mt-md">✨ สติกเกอร์แต่งสมุดนิทาน</h4>
        <div class="shop-grid">
          ${stickers.map((it) => `
            <div class="shop-card rarity-${esc(it.rarity)} ${it.owned ? 'equipped' : ''}">
              <span class="rarity-pill ${esc(it.rarity)}">${esc(it.rarity.toUpperCase())}</span>
              <div class="shop-sprite-wrap" style="font-size:3rem">${esc(it.emoji)}</div>
              <div class="shop-item-name">${esc(it.name)}</div>
              <div class="shop-item-tag">${esc(it.tagline)}</div>
              <div class="mt-xs">
                ${it.owned
                  ? '<button type="button" class="btn btn-secondary btn-xs" disabled>✓ สะสมแล้ว</button>'
                  : `<button type="button" class="btn btn-gold btn-xs" data-shop-buy="${it.id}" ${it.canAfford ? '' : 'disabled'}>${it.canAfford ? `🎁 แลก ${it.cost} ⭐` : `🔒 ขาด ${it.cost - rw.availableStars} ⭐`}</button>`}
              </div>
            </div>
          `).join('')}
        </div>

        <h4 class="shop-sec-title mt-md">🏅 เหรียญความสำเร็จ</h4>
        <div class="badges-grid">
          ${badges.map((b) => `
            <div class="badge-card ${b.earned ? 'earned' : 'locked'}">
              <div class="badge-em">${esc(b.emoji)}</div>
              <div class="flex-1" style="min-width:0">
                <div class="badge-title">${esc(b.title)}</div>
                <div class="muted text-xs">${esc(b.desc)}</div>
              </div>
              <span class="status-chip ${b.earned ? 'completed' : ''}">${esc(b.progress)}</span>
            </div>
          `).join('')}
        </div>
      `;

      body.querySelectorAll('[data-shop-buy]').forEach((btn) => {
        btn.onclick = async () => {
          btn.disabled = true;
          try {
            const r = await api(`/api/students/${studentId}/rewards/buy`, {
              method: 'POST',
              body: JSON.stringify({ itemId: btn.dataset.shopBuy })
            });
            if (r.student && session && session.student && session.student.id === studentId) {
              session.student = r.student;
            }
            if (window.BrightSpeakGames && typeof window.BrightSpeakGames.burstConfetti === 'function') {
              window.BrightSpeakGames.burstConfetti(30);
            }
            toast(`🎉 แลก "${r.item.name}" และเปลี่ยนให้แล้วค่ะ!`);
            await onUpdated();
            await openStarShopModal(studentId, onUpdated);
          } catch (err) {
            toast(`❌ ${err.message}`);
            btn.disabled = false;
          }
        };
      });

      body.querySelectorAll('[data-shop-equip]').forEach((btn) => {
        btn.onclick = async () => {
          btn.disabled = true;
          try {
            const r = await api(`/api/students/${studentId}/rewards/equip`, {
              method: 'POST',
              body: JSON.stringify({ itemId: btn.dataset.shopEquip })
            });
            if (r.student && session && session.student && session.student.id === studentId) {
              session.student = r.student;
            }
            toast('✨ เปลี่ยนลุคเรียบร้อยค่ะ!');
            await onUpdated();
            await openStarShopModal(studentId, onUpdated);
          } catch (err) {
            toast(`❌ ${err.message}`);
            btn.disabled = false;
          }
        };
      });
    } catch (e) {
      body.innerHTML = `<div class="err-msg">โหลดร้านรางวัลไม่สำเร็จ: ${esc(e.message)}</div>`;
    }
  }

  async function openReviewDeckModal(studentId) {
    openModal('modal-review');
    const body = document.getElementById('review-modal-body');
    body.innerHTML = '<div class="muted" style="padding:24px;text-align:center">⏳ กำลังเตรียมการ์ดทบทวน...</div>';
    try {
      const res = await api(`/api/students/${studentId}/review-deck`);
      const cards = res.cards || [];
      const mathFocus = res.mathFocus || [];
      let idx = 0;
      let flipped = false;

      const speakWord = (word) => {
        try {
          if (!('speechSynthesis' in window)) return toast('เบราว์เซอร์นี้ไม่รองรับเสียงอ่านฟรีค่ะ');
          window.speechSynthesis.cancel();
          const u = new SpeechSynthesisUtterance(word);
          u.lang = 'en-US';
          u.rate = 0.84;
          window.speechSynthesis.speak(u);
        } catch (_) {}
      };

      const draw = () => {
        const c = cards[idx] || null;
        const badgeTxt = !c ? ''
          : c.status === 'practice' ? '🎯 ฝึกคำนี้ซ้ำ'
            : c.status === 'mastered' ? '⭐ จำได้แล้ว' : '✨ ศัพท์สนุกวันนี้';
        body.innerHTML = `
          ${c ? `
            <div class="flashcard-stage">
              <div class="row between center mb-xs">
                <span class="status-chip ${c.status === 'mastered' ? 'completed' : ''}">${badgeTxt}</span>
                <span class="muted text-xs">${idx + 1} / ${cards.length}</span>
              </div>
              <button type="button" class="flashcard-card ${flipped ? 'flipped' : ''}" id="fc-card-btn">
                <div class="fc-emoji">${esc(c.emoji)}</div>
                <div class="fc-word">${esc(c.word)}</div>
                ${flipped
                  ? `<div class="fc-answer"><b>🇹🇭 ${esc(c.th || 'ฝึกออกเสียงให้ชัดนะ!')}</b>${c.clue ? `<div class="muted text-sm mt-xs">${esc(c.clue)}</div>` : ''}</div>`
                  : '<div class="muted text-sm mt-xs">👆 แตะการ์ดเพื่อดูคำแปล</div>'}
              </button>
              <div class="row center gap-sm mt-sm" style="justify-content:center;flex-wrap:wrap">
                <button type="button" class="btn btn-ghost btn-sm" id="fc-prev" ${cards.length <= 1 ? 'disabled' : ''}>◀ ก่อนหน้า</button>
                <button type="button" class="btn btn-gold btn-sm" id="fc-speak">🔊 ฟังเสียงอ่าน</button>
                <button type="button" class="btn btn-primary btn-sm" id="fc-next" ${cards.length <= 1 ? 'disabled' : ''}>ถัดไป ▶</button>
              </div>
            </div>
          ` : '<div class="cal-empty-day">ยังไม่มีคำศัพท์ในชุดทบทวน</div>'}

          ${mathFocus.length ? `
            <div class="mt-md">
              <h4 class="shop-sec-title">🔢 ทักษะคณิตศาสตร์ระดับ ${esc(res.mathLevel || '')}</h4>
              <div class="stack gap-xs mt-xs">
                ${mathFocus.map((sk) => {
                  const pct = sk.mastery === null ? null : Math.round(sk.mastery * 100);
                  const icon = pct === null ? '⚪' : pct >= 75 ? '🟢' : pct >= 40 ? '🟡' : '🔴';
                  return `<div class="booking-item"><span>${icon} <b>${esc(sk.title)}</b></span><span class="muted text-xs">${pct === null ? 'ยังไม่เคยฝึก' : `${pct}% (${sk.attempts} ครั้ง)`}</span></div>`;
                }).join('')}
              </div>
            </div>
          ` : ''}
        `;
        const fcBtn = document.getElementById('fc-card-btn');
        if (fcBtn) fcBtn.onclick = () => { flipped = !flipped; draw(); };
        const spBtn = document.getElementById('fc-speak');
        if (spBtn && c) spBtn.onclick = () => speakWord(c.word);
        const prevBtn = document.getElementById('fc-prev');
        if (prevBtn) prevBtn.onclick = () => { idx = (idx - 1 + cards.length) % cards.length; flipped = false; draw(); };
        const nextBtn = document.getElementById('fc-next');
        if (nextBtn) nextBtn.onclick = () => { idx = (idx + 1) % cards.length; flipped = false; draw(); };
      };
      draw();
    } catch (e) {
      body.innerHTML = `<div class="err-msg">โหลดชุดทบทวนไม่สำเร็จ: ${esc(e.message)}</div>`;
    }
  }

  // ==================== STUDENT HOME (Calm, Focused, Unmistakable!) ====================
  async function loadStudentLobby() {
    showView('view-student-lobby');
    const stu = session.student;
    const scheduleMode = effectiveScheduleMode();
    const canKidSchedule = scheduleMode !== 'parent_only';
    const availStars = stu.availableStars !== undefined ? stu.availableStars : stu.totalStars;

    document.getElementById('stu-stars').textContent = String(stu.totalStars);
    document.getElementById('stu-streak').textContent = String(stu.streakDays);
    document.getElementById('stu-welcome').textContent = `สวัสดี ${stu.nickname}!`;
    const availLbl = document.getElementById('stu-avail-stars-lbl');
    if (availLbl) availLbl.textContent = `${availStars} ⭐`;

    const avatarBox = document.getElementById('stu-avatar');
    if (avatarBox) {
      avatarBox.innerHTML = spriteImgHtml(stu.avatarSpriteUrl, stu.avatarEmoji, 'kid-top-avatar-img', stu.nickname);
    }

    const heroCard = document.getElementById('stu-hero-card');
    if (heroCard) {
      heroCard.className = `kid-hero-card ${stu.equippedFrame || 'frame-classic'}`;
    }

    const [bkRes, enrRes] = await Promise.all([
      api('/api/bookings'),
      api(`/api/students/${stu.id}/enrollments`)
    ]);

    const bookings = (bkRes.bookings || []).filter((b) => b.status !== 'cancelled' && (!b.studentId || b.studentId === stu.id));
    const enrollments = enrRes.enrollments || stu.enrollments || [];
    const enrolledList = enrollments.filter((e) => e.isEnrolled);
    const upcomingBks = bookings
      .filter((b) => b.status === 'in_progress' || b.status === 'booked')
      .sort((a, b) => {
        if (a.status === 'in_progress' && b.status !== 'in_progress') return -1;
        if (b.status === 'in_progress' && a.status !== 'in_progress') return 1;
        return Date.parse(a.scheduledStartIso) - Date.parse(b.scheduledStartIso);
      });
    const activeBk = upcomingBks[0] || null;

    const upLbl = document.getElementById('stu-upcoming-count-lbl');
    if (upLbl) upLbl.textContent = upcomingBks.length ? `มี ${upcomingBks.length} คิว` : 'ดูคิวเรียน';
    const subGreet = document.getElementById('stu-sub-greeting');
    if (subGreet) {
      subGreet.textContent = activeBk
        ? (activeBk.canJoin ? 'ถึงเวลาเข้าห้องเรียนแล้ว!' : `คาบต่อไป: ${fmtFriendlyDateTime(activeBk.scheduledStartIso)}`)
        : (enrolledList.length ? 'พร้อมเลือกเวลาเรียนได้เลย' : 'รอผู้ปกครองเปิดวิชาเรียน');
    }

    // 1. HERO CARD (ONE unmistakable focus!)
    const nextBox = document.getElementById('next-class-content');
    if (!enrolledList.length) {
      nextBox.innerHTML = `
        <div class="kid-hero-empty">
          <div class="kid-hero-sprite-lg">${spriteImgHtml('/assets/sprites/avatar-lion.png', '🦁', 'kid-hero-sprite-img', 'BrightSpeak')}</div>
          <div class="kid-hero-text">
            <div class="kid-hero-badge">พร้อมเริ่มเรียน</div>
            <h2>รอคุณพ่อหรือคุณแม่เปิดวิชาให้ก่อนนะ</h2>
            <p class="kid-hero-meta">เมื่อผู้ปกครองเลือกเปิดวิชาภาษาอังกฤษหรือคณิตศาสตร์แล้ว หนูจะเห็นวิชาและนัดเวลาเรียนตรงนี้ได้เลยค่ะ</p>
            <div class="kid-hero-actions mt-sm">
              <button type="button" class="btn btn-gold btn-lg" id="btn-hero-open-parent">🔒 ผู้ปกครองเข้าเปิดวิชา</button>
              <button type="button" class="btn btn-hero-soft" id="btn-hero-review">🃏 เล่นแฟลชการ์ดรอ</button>
            </div>
          </div>
        </div>
      `;
      const pBtn = document.getElementById('btn-hero-open-parent');
      if (pBtn) pBtn.onclick = () => openParentQuickLogin();
      const rBtn = document.getElementById('btn-hero-review');
      if (rBtn) rBtn.onclick = () => openReviewDeckModal(stu.id);
    } else if (!activeBk) {
      nextBox.innerHTML = `
        <div class="kid-hero-empty">
          <div class="kid-hero-sprite-lg">${spriteImgHtml(subjectSprite(enrolledList[0].subjectId), enrolledList[0].emoji, 'kid-hero-sprite-img', enrolledList[0].label.th)}</div>
          <div class="kid-hero-text">
            <div class="kid-hero-badge">พร้อมเรียนแล้ว</div>
            <h2>${canKidSchedule ? 'พร้อมเรียนตอนนี้เลยไหม?' : 'ยังไม่มีคิวเรียนตอนนี้'}</h2>
            <p class="kid-hero-meta">${canKidSchedule
              ? `หนูมีวิชา ${enrolledList.map((e) => e.label.th).join(' และ ')} — กดจองเรียนตอนนี้เลย หรือนัดเวลาล่วงหน้าก็ได้ค่ะ`
              : 'ให้คุณพ่อหรือคุณแม่ช่วยนัดเวลาเรียนให้ก่อนนะ'}</p>
            <div class="kid-hero-actions mt-sm">
              ${canKidSchedule
                ? `<button type="button" class="btn btn-mint btn-lg" id="btn-hero-learn-now">⚡ จองเรียนตอนนี้เลย</button>
                   <button type="button" class="btn btn-hero-soft" id="btn-hero-pick-time">📅 นัดเวลาล่วงหน้า</button>`
                : '<button type="button" class="btn btn-hero-soft" id="btn-hero-open-parent">🔒 ให้ผู้ปกครองนัดเวลา</button>'}
              <button type="button" class="btn btn-hero-soft" id="btn-hero-review">🃏 ทบทวนศัพท์ฟรี</button>
            </div>
          </div>
        </div>
      `;
      const learnNowBtn = document.getElementById('btn-hero-learn-now');
      if (learnNowBtn) {
        learnNowBtn.onclick = async () => {
          if (enrolledList.length === 1) {
            learnNowBtn.disabled = true;
            try {
              await api('/api/bookings', {
                method: 'POST',
                body: JSON.stringify({
                  scheduledStartIso: new Date(Date.now() + 30 * 1000).toISOString(),
                  durationMin: 15,
                  teacherId: null,
                  subject: enrolledList[0].subjectId
                })
              });
              toast(`⚡ จองเรียน${enrolledList[0].label.th}ตอนนี้เลยแล้ว! กดปุ่มสีเขียว "▶ เข้าห้องเรียนเลย!" ได้เลยค่ะ`);
              await loadStudentLobby();
            } catch (err) {
              toast(`❌ ${err.message}`);
              learnNowBtn.disabled = false;
            }
          } else {
            openSimpleTimeModal({
              mode: 'book', student: stu, enrollments, defaultSubject: enrolledList[0].subjectId,
              isParent: false, scheduleMode, onDone: () => loadStudentLobby()
            });
          }
        };
      }
      const pickBtn = document.getElementById('btn-hero-pick-time');
      if (pickBtn) {
        pickBtn.onclick = () => openSimpleTimeModal({
          mode: 'book', student: stu, enrollments, defaultSubject: enrolledList[0].subjectId,
          isParent: false, scheduleMode, onDone: () => loadStudentLobby()
        });
      }
      const pBtn = document.getElementById('btn-hero-open-parent');
      if (pBtn) pBtn.onclick = () => openParentQuickLogin();
      const rBtn = document.getElementById('btn-hero-review');
      if (rBtn) rBtn.onclick = () => openReviewDeckModal(stu.id);
    } else {
      const teacherDisp = activeBk.teacherName === 'Auto-Assigned 1h Before Class'
        ? 'สุ่มคุณครูให้ก่อนเรียน 1 ชม.'
        : (activeBk.teacherName.startsWith('Teacher ') ? activeBk.teacherName : `คุณครู ${activeBk.teacherName}`);
      const isPendingResched = activeBk.rescheduleStatus === 'pending' && activeBk.rescheduleRequestedIso;
      const canInstantResched = !activeBk.canJoin && scheduleMode === 'free' && activeBk.canReschedule;
      nextBox.innerHTML = `
        <div class="kid-hero-class">
          <div class="kid-hero-sprite-lg">${spriteImgHtml(subjectSprite(activeBk.subject), activeBk.subjectEmoji, 'kid-hero-sprite-img', activeBk.subjectLabel)}</div>
          <div class="kid-hero-text">
            <div class="row center gap-xs" style="flex-wrap:wrap">
              <span class="kid-hero-badge ${activeBk.canJoin ? 'live' : ''}">
                ${activeBk.canJoin ? '🟢 เปิดห้องเรียนแล้ว!' : `⏰ ${esc(fmtCountdownThai(activeBk.scheduledStartIso))}`}
              </span>
              <span class="kid-hero-subj-pill">${esc(activeBk.subjectEmoji)} ${esc(activeBk.subjectLabel)}</span>
            </div>
            <h2 class="mt-xs">${esc(fmtFriendlyDateTime(activeBk.scheduledStartIso))}</h2>
            <p class="kid-hero-meta">👩‍🏫 ${esc(teacherDisp)} · ${activeBk.durationMin} นาที</p>
            ${isPendingResched ? `
              <div class="kid-pending-resched mt-xs">
                <span>⏳ ขอเลื่อนเป็น <b>${esc(fmtFriendlyDateTime(activeBk.rescheduleRequestedIso))}</b> (รอผู้ปกครองอนุมัติ)</span>
                <button type="button" class="link-btn-light" id="btn-hero-cancel-resched">ยกเลิกคำขอ</button>
              </div>
            ` : ''}
            <div class="kid-hero-actions mt-sm">
              ${activeBk.canJoin
                ? `<button type="button" id="btn-enter-live-class" class="btn btn-mint btn-xl">${activeBk.status === 'in_progress' ? '▶ กลับเข้าห้องเรียน!' : '▶ เข้าห้องเรียนเลย!'}</button>`
                : (canInstantResched
                  ? '<button type="button" id="btn-hero-resched-now" class="btn btn-mint btn-lg">⚡ เลื่อนมาเรียนตอนนี้เลย</button>'
                  : '<span class="kid-wait-pill">ห้องเปิดก่อนเวลาเรียน 10 นาที</span>')}
              ${canKidSchedule && activeBk.canReschedule
                ? `<button type="button" id="btn-hero-reschedule" class="btn btn-hero-soft">${isPendingResched ? '🕐 เปลี่ยนเวลาที่ขอใหม่' : (canInstantResched ? '🕐 เลื่อนเวลาอื่น' : '🕐 ขอเลื่อนเวลา')}</button>`
                : ''}
            </div>
          </div>
        </div>
      `;
      const enterBtn = document.getElementById('btn-enter-live-class');
      if (enterBtn) enterBtn.onclick = () => enterLiveClass(activeBk.id, 'view-student-lobby');
      const reschedNowBtn = document.getElementById('btn-hero-resched-now');
      if (reschedNowBtn) {
        reschedNowBtn.onclick = async () => {
          reschedNowBtn.disabled = true;
          try {
            await api(`/api/bookings/${activeBk.id}/reschedule`, {
              method: 'POST',
              body: JSON.stringify({ newStartIso: new Date(Date.now() + 30 * 1000).toISOString() })
            });
            toast('⚡ เลื่อนมาเรียนตอนนี้เลยแล้ว! กดปุ่มสีเขียว "▶ เข้าห้องเรียนเลย!" ได้ทันทีค่ะ');
            await loadStudentLobby();
          } catch (err) {
            toast(`❌ ${err.message}`);
            reschedNowBtn.disabled = false;
          }
        };
      }
      const reschedBtn = document.getElementById('btn-hero-reschedule');
      if (reschedBtn) {
        reschedBtn.onclick = () => openSimpleTimeModal({
          mode: 'reschedule', student: stu, enrollments, booking: activeBk,
          isParent: false, scheduleMode, onDone: () => loadStudentLobby()
        });
      }
      const cancelReqBtn = document.getElementById('btn-hero-cancel-resched');
      if (cancelReqBtn) {
        cancelReqBtn.onclick = async () => {
          try {
            await api(`/api/bookings/${activeBk.id}/reschedule`, { method: 'DELETE' });
            toast('ยกเลิกคำขอเลื่อนเวลาแล้วค่ะ');
            await loadStudentLobby();
          } catch (err) { toast(`❌ ${err.message}`); }
        };
      }
    }

    // 1.5. STORYWORLD INTERACTIVE WIDGETS (Companion Pet, Daily Quest, Interactive Storybooks, Phonics, Bedtime Audio, Sticker Album)
    if (window.BrightSpeakStoryWorld && typeof window.BrightSpeakStoryWorld.mountLobbyWidgets === 'function') {
      window.BrightSpeakStoryWorld.mountLobbyWidgets(stu, {
        onStarsChanged: (updatedStu) => {
          if (!updatedStu) return;
          if (session && session.student && session.student.id === updatedStu.id) {
            session.student = updatedStu;
          }
          document.getElementById('stu-stars').textContent = String(updatedStu.totalStars);
          const av = updatedStu.availableStars !== undefined ? updatedStu.availableStars : updatedStu.totalStars;
          const avEl = document.getElementById('stu-avail-stars-lbl');
          if (avEl) avEl.textContent = `${av} ⭐`;
        }
      });
    }

    // 2. MY ENROLLED SUBJECTS ONLY (Parent controls what subjects appear here!)
    const subjSec = document.getElementById('stu-subjects-section');
    const coursesGrid = document.getElementById('stu-courses-grid');
    const modeHint = document.getElementById('stu-schedule-mode-hint');
    if (subjSec && coursesGrid) {
      subjSec.classList.toggle('hidden', enrolledList.length === 0);
      if (modeHint) {
        modeHint.textContent = scheduleMode === 'parent_only'
          ? 'ผู้ปกครองเป็นผู้จัดเวลาให้'
          : (scheduleMode === 'approval' ? 'เลือกเวลาหรือขอเลื่อนเวลาได้ (ผู้ปกครองอนุมัติ)' : 'แตะเลือกหรือเลื่อนเวลาได้');
      }
      coursesGrid.innerHTML = enrolledList.map((enr) => {
        const nextForSubj = upcomingBks.find((b) => b.subject === enr.subjectId) || null;
        const nextLine = nextForSubj
          ? `นัดไว้: <b>${esc(fmtFriendlyDateTime(nextForSubj.scheduledStartIso))}</b>`
          : 'ยังไม่ได้นัดเวลา';
        let actionHtml = '';
        if (canKidSchedule) {
          if (nextForSubj && nextForSubj.canReschedule) {
            actionHtml = `
              <div class="row gap-xs mt-xs">
                <button type="button" class="btn btn-secondary btn-sm" data-kid-subj-resched="${nextForSubj.id}">🕐 เลื่อนเวลา</button>
                <button type="button" class="btn btn-ghost btn-sm" data-kid-subj-book="${enr.subjectId}">+ นัดเพิ่ม</button>
              </div>
            `;
          } else {
            actionHtml = `<button type="button" class="btn btn-gold btn-sm mt-xs" data-kid-subj-book="${enr.subjectId}">📅 เลือกเวลาเรียน</button>`;
          }
        }
        return `
          <div class="kid-subject-card ${enr.subjectId}">
            <div class="kid-subj-sprite-wrap">${spriteImgHtml(subjectSprite(enr.subjectId), enr.emoji, 'kid-subj-sprite', enr.label.th)}</div>
            <div class="flex-1" style="min-width:0">
              <div class="kid-subj-name">${esc(enr.label.th)}</div>
              <div class="kid-subj-next">${nextLine}</div>
              ${actionHtml}
            </div>
          </div>
        `;
      }).join('');

      coursesGrid.querySelectorAll('[data-kid-subj-book]').forEach((btn) => {
        btn.onclick = () => openSimpleTimeModal({
          mode: 'book', student: stu, enrollments, defaultSubject: btn.dataset.kidSubjBook,
          isParent: false, scheduleMode, onDone: () => loadStudentLobby()
        });
      });
      coursesGrid.querySelectorAll('[data-kid-subj-resched]').forEach((btn) => {
        btn.onclick = () => {
          const bk = upcomingBks.find((x) => x.id === btn.dataset.kidSubjResched);
          if (!bk) return;
          openSimpleTimeModal({
            mode: 'reschedule', student: stu, enrollments, booking: bk,
            isParent: false, scheduleMode, onDone: () => loadStudentLobby()
          });
        };
      });
    }

    // 0. PARENT QUICK PREVIEW BAR (1-tap return to Parent Portal & instant sibling switcher!)
    const prevBar = document.getElementById('parent-preview-bar');
    const prevInfo = session && session.parentPreview && session.parentPreview.active ? session.parentPreview : null;
    if (prevBar) {
      if (prevInfo) {
        const siblings = prevInfo.students || [];
        prevBar.innerHTML = `
          <div class="parent-preview-inner">
            <div class="row center gap-sm" style="flex-wrap:wrap">
              <span class="parent-preview-label">👁️ โหมดดูหน้าลูก (${esc(prevInfo.displayName || 'ผู้ปกครอง')})</span>
              ${siblings.length > 1 ? `
                <div class="preview-kid-pills">
                  ${siblings.map((k) => `<button type="button" class="preview-kid-pill ${k.id === stu.id ? 'active' : ''}" data-prev-switch="${k.id}">${esc(k.avatarEmoji || '🧒')} ${esc(k.nickname)}</button>`).join('')}
                </div>
              ` : ''}
            </div>
            <div class="row center gap-xs">
              <button type="button" id="btn-exit-parent-preview" class="btn-preview-return">↩ กลับหน้าผู้ปกครอง</button>
              <button type="button" id="btn-preview-handoff-kid" class="btn-preview-handoff" title="ออกจากโหมดผู้ปกครองแล้วส่งหน้าเลือกน้องให้ลูกเล่น">🔒 ส่งให้ลูกจริง</button>
            </div>
          </div>
        `;
        prevBar.classList.remove('hidden');
        const retBtn = document.getElementById('btn-exit-parent-preview');
        if (retBtn) {
          retBtn.onclick = async () => {
            retBtn.disabled = true;
            try {
              await api('/api/auth/exit-preview', { method: 'POST', body: '{}' });
              await bootSession();
            } catch (err) {
              toast(`❌ ${err.message}`);
              retBtn.disabled = false;
            }
          };
        }
        const handoffBtn = document.getElementById('btn-preview-handoff-kid');
        if (handoffBtn) {
          handoffBtn.onclick = async () => {
            await api('/api/auth/logout', { method: 'POST' });
            await bootSession();
          };
        }
        prevBar.querySelectorAll('[data-prev-switch]').forEach((b) => {
          b.onclick = async () => {
            if (b.dataset.prevSwitch === stu.id) return;
            b.disabled = true;
            try {
              await api('/api/auth/preview-student', {
                method: 'POST',
                body: JSON.stringify({ studentId: b.dataset.prevSwitch })
              });
              await bootSession();
            } catch (err) {
              toast(`❌ ${err.message}`);
              b.disabled = false;
            }
          };
        });
      } else {
        prevBar.innerHTML = '';
        prevBar.classList.add('hidden');
      }
    }

    // 3. TOP BAR & BOTTOM DOCK ACTIONS
    const openShop = () => openStarShopModal(stu.id, () => loadStudentLobby());
    const openReview = () => openReviewDeckModal(stu.id);
    const openMySched = () => openStudentScheduleModal({
      student: stu, bookings, enrollments, scheduleMode, onChanged: () => loadStudentLobby()
    });
    document.getElementById('stu-profile-chip').onclick = openShop;
    document.getElementById('stu-stars-pill').onclick = openShop;
    document.getElementById('btn-open-shop').onclick = openShop;
    document.getElementById('btn-open-review').onclick = openReview;
    document.getElementById('btn-open-my-schedule').onclick = openMySched;
    const stuParentBtn = document.getElementById('btn-stu-parent-mode');
    if (stuParentBtn) {
      stuParentBtn.textContent = prevInfo ? '↩ กลับผู้ปกครอง' : '🔒 ผู้ปกครอง';
      stuParentBtn.onclick = async () => {
        if (prevInfo) {
          await api('/api/auth/exit-preview', { method: 'POST', body: '{}' });
          await bootSession();
          return;
        }
        openParentQuickLogin();
      };
    }
    document.getElementById('btn-stu-logout').onclick = async () => {
      await api('/api/auth/logout', { method: 'POST' });
      await bootSession();
    };
  }

  // ==================== PARENT: ENROLL & WEEKLY SCHEDULE MODAL ====================
  function openEnrollScheduleModal({ student, enrollments = [], defaultSubject = 'english', onDone = () => {} }) {
    openModal('modal-enroll-sched');
    const titleEl = document.getElementById('enroll-modal-title');
    const subEl = document.getElementById('enroll-modal-sub');
    const body = document.getElementById('enroll-modal-body');

    const enrMap = new Map((enrollments || []).map((e) => [e.subjectId, e]));
    let selectedSubject = defaultSubject || 'english';

    const drawForm = () => {
      const curEnr = enrMap.get(selectedSubject) || {
        subjectId: selectedSubject,
        status: 'not_enrolled',
        weeklyDays: selectedSubject === 'math' ? [2, 4, 6] : [1, 3, 5],
        preferredHour: 17,
        preferredMinute: 30,
        durationMin: 15,
        monthlyTarget: 12
      };
      const enLv = student.subjects ? student.subjects.english.level : Number(student.level || 0);
      const mLv = student.subjects ? student.subjects.math.level : 0;
      const daysSet = new Set(curEnr.weeklyDays || [1, 3, 5]);
      const dayLabels = [[1, 'จ.'], [2, 'อ.'], [3, 'พ.'], [4, 'พฤ.'], [5, 'ศ.'], [6, 'ส.'], [0, 'อา.']];

      titleEl.textContent = `📚 จัดการวิชาเรียนของ ${student.nickname}`;
      subEl.textContent = 'เลือกเปิดวิชา ปรับระดับเรียน และตั้งตารางประจำสัปดาห์ (หรือเปิดวิชาไว้ให้ลูกเลือกเวลาเอง)';

      body.innerHTML = `
        <form id="form-modal-enroll-sched" class="stack gap-md" autocomplete="off">
          <div class="stime-subj-row">
            ${SUBJECT_CHOICES.map((sj) => {
              const e = enrMap.get(sj.id);
              const badge = e && e.isEnrolled ? ' ✓' : (e && e.isPending ? ' ⏳' : '');
              return `<button type="button" class="stime-subj-btn ${selectedSubject === sj.id ? 'active ' + sj.id : ''}" data-es-subj="${sj.id}">
                ${spriteImgHtml(sj.sprite, sj.emoji, 'stime-subj-sprite', sj.label)}
                <span>${esc(sj.label)}${badge}</span>
              </button>`;
            }).join('')}
          </div>

          <div class="grid-2 gap-sm">
            <label class="lbl">สถานะวิชา
              <select id="es-status" class="inp">
                <option value="enrolled" ${curEnr.status !== 'paused' ? 'selected' : ''}>✅ เปิดเรียนวิชานี้</option>
                <option value="paused" ${curEnr.status === 'paused' ? 'selected' : ''}>⏸️ พักการเรียนชั่วคราว</option>
              </select>
            </label>
            <label class="lbl">${selectedSubject === 'math' ? 'ระดับคณิตศาสตร์' : 'ระดับภาษาอังกฤษ'}
              <select id="es-level" class="inp">
                ${selectedSubject === 'math'
                  ? Object.entries(MATH_LV_NAMES).map(([k, v]) => `<option value="${k}" ${Number(k) === mLv ? 'selected' : ''}>${v}</option>`).join('')
                  : Object.entries(EN_LV_NAMES).map(([k, v]) => `<option value="${k}" ${Number(k) === enLv ? 'selected' : ''}>${v}</option>`).join('')}
              </select>
            </label>
          </div>

          <div class="enroll-sched-box">
            <label class="switch-row">
              <input id="es-auto-gen" type="checkbox" checked />
              <span><b>✨ สร้างตารางเรียนประจำเดือนอัตโนมัติ</b> (เอาติ๊กออกได้ถ้าอยากเปิดแค่วิชาไว้ให้ลูกเลือกเวลาเอง)</span>
            </label>

            <div id="es-weekly-fields" class="stack gap-sm mt-sm">
              <div>
                <div class="lbl mb-xs">วันที่เรียนประจำ</div>
                <div class="day-chips" id="es-days">
                  ${dayLabels.map(([val, lbl]) => `<label><input type="checkbox" value="${val}" ${daysSet.has(val) ? 'checked' : ''} /> ${lbl}</label>`).join('')}
                </div>
              </div>
              <div class="grid-3 gap-sm">
                <label class="lbl">เวลาเริ่ม
                  <input id="es-time" type="time" value="${String(curEnr.preferredHour ?? 17).padStart(2, '0')}:${String(curEnr.preferredMinute ?? 30).padStart(2, '0')}" class="inp" />
                </label>
                <label class="lbl">ความยาว/คาบ
                  <select id="es-dur" class="inp">
                    <option value="10" ${curEnr.durationMin === 10 ? 'selected' : ''}>10 นาที</option>
                    <option value="15" ${(curEnr.durationMin || 15) === 15 ? 'selected' : ''}>15 นาที</option>
                    <option value="20" ${curEnr.durationMin === 20 ? 'selected' : ''}>20 นาที</option>
                  </select>
                </label>
                <label class="lbl">เป้า/เดือน (คาบ)
                  <input id="es-target" type="number" min="4" max="28" value="${curEnr.monthlyTarget ?? 12}" class="inp" />
                </label>
              </div>
            </div>
          </div>

          <div class="row gap-sm" style="justify-content:flex-end">
            ${curEnr.isEnrolled ? '<button type="button" class="btn btn-ghost btn-sm" id="es-unenroll" style="color:#dc2626">ปิด/ถอนวิชานี้</button>' : ''}
            <button type="submit" class="btn btn-gold btn-lg flex-1">✅ บันทึกวิชา${subjectLabel(selectedSubject)}</button>
          </div>
        </form>
      `;

      const autoChk = document.getElementById('es-auto-gen');
      const wkFields = document.getElementById('es-weekly-fields');
      if (autoChk && wkFields) {
        autoChk.onchange = () => wkFields.classList.toggle('hidden', !autoChk.checked);
      }

      body.querySelectorAll('[data-es-subj]').forEach((b) => {
        b.onclick = () => { selectedSubject = b.dataset.esSubj; drawForm(); };
      });

      const unBtn = document.getElementById('es-unenroll');
      if (unBtn) {
        unBtn.onclick = async () => {
          if (!confirm(`ยืนยันปิดการเรียนวิชา${subjectLabel(selectedSubject)}ของน้อง ${student.nickname}?`)) return;
          try {
            await api(`/api/students/${student.id}/enrollments/${selectedSubject}`, { method: 'DELETE' });
            toast(`ปิดวิชา${subjectLabel(selectedSubject)}เรียบร้อยแล้วค่ะ`);
            closeModal('modal-enroll-sched');
            await onDone();
          } catch (err) { toast(`❌ ${err.message}`); }
        };
      }

      document.getElementById('form-modal-enroll-sched').onsubmit = async (e) => {
        e.preventDefault();
        const status = document.getElementById('es-status').value;
        const level = Number(document.getElementById('es-level').value);
        const autoSchedule = Boolean(document.getElementById('es-auto-gen').checked) && status === 'enrolled';
        const days = [...document.querySelectorAll('#es-days input:checked')].map((x) => Number(x.value));
        if (autoSchedule && !days.length) return toast('กรุณาเลือกวันเรียนอย่างน้อย 1 วันค่ะ');
        const [hh, mm] = String(document.getElementById('es-time').value || '17:30').split(':').map(Number);
        const durationMin = Number(document.getElementById('es-dur').value) || 15;
        const targetCount = Number(document.getElementById('es-target').value) || 12;

        try {
          const r = await api(`/api/students/${student.id}/enrollments`, {
            method: 'POST',
            body: JSON.stringify({
              subjectId: selectedSubject,
              status,
              level,
              weeklyDays: days.length ? days : [1, 3, 5],
              preferredHour: Number.isFinite(hh) ? hh : 17,
              preferredMinute: Number.isFinite(mm) ? mm : 30,
              durationMin,
              monthlyTarget: targetCount,
              autoSchedule
            })
          });
          const created = r.scheduleResult ? r.scheduleResult.createdCount : 0;
          toast(autoSchedule && created > 0
            ? `✅ เปิดวิชา${subjectLabel(selectedSubject)} และสร้างคิวเรียนเพิ่ม ${created} คาบแล้วค่ะ!`
            : `✅ บันทึกวิชา${subjectLabel(selectedSubject)}เรียบร้อยค่ะ!`);
          closeModal('modal-enroll-sched');
          await onDone();
        } catch (err) {
          toast(`❌ ${err.message}`);
        }
      };
    };

    drawForm();
  }

  // ==================== PARENT: CHILD SETTINGS & REPORTS MODAL ====================
  function openChildDetailModal(student, onChanged = () => {}) {
    openModal('modal-child-detail');
    const titleEl = document.getElementById('cdetail-title');
    const subEl = document.getElementById('cdetail-sub');
    const body = document.getElementById('cdetail-body');
    const isAdmin = Boolean(session && session.role === 'superadmin');
    const sj = student.subjects || null;
    const enLv = sj ? sj.english.level : Number(student.level || 0);
    const mLv = sj ? sj.math.level : 0;

    titleEl.textContent = `${student.avatarEmoji} ตั้งค่า & รายงานของ ${student.nickname}`;
    subEl.textContent = `${student.name} · อายุ ${student.age} ปี · ⭐ ${student.totalStars} ดาว · จำคำได้ ${student.masteredWords.length} คำ`;

    let activeTab = 'settings';
    const pronOpts = [
      ['', 'ตามค่าระบบ'], ['participation', '🙌 เน้นร่วมกิจกรรม'], ['gentle', '🌱 ยืดหยุ่น'],
      ['standard', '⭐ มาตรฐาน'], ['strict', '🎯 เข้มงวด']
    ];

    const renderTab = async () => {
      body.innerHTML = `
        <div class="seg-toggle mb-md" style="width:100%">
          <button type="button" class="seg-btn flex-1 ${activeTab === 'settings' ? 'active' : ''}" data-cd-tab="settings">⚙️ ระดับ &amp; ข้อมูลน้อง</button>
          <button type="button" class="seg-btn flex-1 ${activeTab === 'math' ? 'active' : ''}" data-cd-tab="math">📊 ทักษะคณิต</button>
          <button type="button" class="seg-btn flex-1 ${activeTab === 'memory' ? 'active' : ''}" data-cd-tab="memory">🧠 ความจำครู</button>
        </div>
        <div id="cd-pane"></div>
      `;
      body.querySelectorAll('[data-cd-tab]').forEach((b) => {
        b.onclick = () => { activeTab = b.dataset.cdTab; renderTab(); };
      });
      const pane = document.getElementById('cd-pane');

      if (activeTab === 'settings') {
        pane.innerHTML = `
          <form id="form-edit-child" class="stack gap-sm" autocomplete="off">
            <div class="grid-2 gap-sm">
              <label class="lbl">🗣️ ระดับภาษาอังกฤษ (Cambridge YLE)
                <select id="cd-en-lv" class="inp">
                  ${Object.entries(EN_LV_NAMES).map(([k, v]) => `<option value="${k}" ${Number(k) === enLv ? 'selected' : ''}>${v}</option>`).join('')}
                </select>
              </label>
              <label class="lbl">🔢 ระดับคณิตศาสตร์ (สสวท.)
                <select id="cd-math-lv" class="inp">
                  ${Object.entries(MATH_LV_NAMES).map(([k, v]) => `<option value="${k}" ${Number(k) === mLv ? 'selected' : ''}>${v}</option>`).join('')}
                </select>
              </label>
            </div>
            ${isAdmin ? `
              <label class="lbl">🎙️ ความเข้มงวดการออกเสียงของน้องคนนี้ (Admin)
                <select id="cd-pron" class="inp">
                  ${pronOpts.map(([v, lbl]) => `<option value="${v}" ${(student.pronunciationStrictness || '') === v ? 'selected' : ''}>${lbl}</option>`).join('')}
                </select>
              </label>
            ` : ''}
            <hr class="soft-hr" />
            <div class="grid-2 gap-sm">
              <label class="lbl">ชื่อแสดง
                <input id="cd-name" type="text" class="inp" value="${esc(student.name)}" required autocomplete="off" data-lpignore="true" />
              </label>
              <label class="lbl">ชื่อเล่น (ให้ครูเรียก)
                <input id="cd-nick" type="text" class="inp" value="${esc(student.nickname)}" required autocomplete="off" data-lpignore="true" />
              </label>
            </div>
            <div class="grid-3 gap-sm">
              <label class="lbl">อายุ (3–12 ปี)
                <input id="cd-age" type="number" min="3" max="14" class="inp" value="${student.age}" />
              </label>
              <label class="lbl">เป้าคาบ/เดือน
                <input id="cd-target" type="number" min="4" max="30" class="inp" value="${student.monthlyTargetClasses}" />
              </label>
              <label class="lbl">เปลี่ยนรหัส PIN 4 หลัก
                <input id="cd-pin" type="text" maxlength="4" placeholder="เว้นว่างถ้าไม่เปลี่ยน" class="inp" autocomplete="off" data-lpignore="true" />
              </label>
            </div>
            <div class="row between center mt-sm gap-sm">
              <button type="button" class="btn btn-ghost btn-sm" id="btn-cd-delete" style="color:#dc2626">🗑️ ลบโปรไฟล์นี้</button>
              <button type="submit" class="btn btn-gold">💾 บันทึกการเปลี่ยนแปลง</button>
            </div>
          </form>
        `;

        document.getElementById('form-edit-child').onsubmit = async (e) => {
          e.preventDefault();
          const patch = {
            englishLevel: Number(document.getElementById('cd-en-lv').value),
            mathLevel: Number(document.getElementById('cd-math-lv').value),
            name: document.getElementById('cd-name').value.trim(),
            nickname: document.getElementById('cd-nick').value.trim(),
            age: Number(document.getElementById('cd-age').value),
            monthlyTargetClasses: Number(document.getElementById('cd-target').value)
          };
          const pinVal = document.getElementById('cd-pin').value.trim();
          if (pinVal.length === 4) patch.pinCode = pinVal;
          if (isAdmin) {
            const prEl = document.getElementById('cd-pron');
            if (prEl) patch.pronunciationStrictness = prEl.value;
          }
          try {
            await api(`/api/students/${student.id}`, { method: 'PATCH', body: JSON.stringify(patch) });
            toast(`✅ บันทึกข้อมูลของ ${patch.nickname} เรียบร้อยค่ะ!`);
            closeModal('modal-child-detail');
            await onChanged();
          } catch (err) { toast(`❌ ${err.message}`); }
        };

        document.getElementById('btn-cd-delete').onclick = async () => {
          if (!confirm(`ยืนยันลบโปรไฟล์น้อง ${student.nickname}? ประวัติและคิวเรียนจะถูกลบทั้งหมด`)) return;
          try {
            await api(`/api/students/${student.id}`, { method: 'DELETE' });
            toast('ลบโปรไฟล์เรียบร้อยค่ะ');
            closeModal('modal-child-detail');
            await onChanged();
          } catch (err) { toast(`❌ ${err.message}`); }
        };
      } else if (activeTab === 'math') {
        pane.innerHTML = '<div class="muted text-sm">⏳ กำลังโหลดรายงานทักษะคณิตศาสตร์...</div>';
        try {
          const r = await api(`/api/students/${student.id}/math-skills`);
          const rep = r.report;
          const show = rep.skills.filter((sk) => sk.level >= rep.level - 1 && sk.level <= rep.level + 1);
          const lvTitle = (lv) => { const L = (r.levels || []).find((x) => x.level === lv); return L ? `${L.code} · ${L.grade}` : `M${lv}`; };
          const groups = [...new Set(show.map((sk) => sk.level))];
          pane.innerHTML = `<div class="stack gap-sm">${groups.map((lv) => `
            <div class="t-card">
              <b>${esc(lvTitle(lv))}${lv === rep.level ? ' (ระดับปัจจุบัน)' : ''}</b>
              ${show.filter((sk) => sk.level === lv).map((sk) => {
                const pct = sk.mastery === null ? null : Math.round(sk.mastery * 100);
                const icon = pct === null ? '⚪' : pct >= 75 ? '🟢' : pct >= 40 ? '🟡' : '🔴';
                return `<div class="text-sm">${icon} ${esc(sk.title)} <span class="muted">${pct === null ? 'ยังไม่เคยฝึก' : `${pct}% · ${sk.attempts} ครั้ง`}</span></div>`;
              }).join('')}
            </div>
          `).join('')}</div>`;
        } catch (err) {
          pane.innerHTML = `<div class="err-msg">${esc(err.message)}</div>`;
        }
      } else if (activeTab === 'memory') {
        pane.innerHTML = '<div class="muted text-sm">⏳ กำลังโหลดความจำของคุณครู...</div>';
        try {
          const m = await api(`/api/students/${student.id}/memories`);
          pane.innerHTML = `<div class="teacher-cards">${m.memories.map((t) => `
            <div class="t-card">
              <b>${esc(t.teacherName)}</b>
              <div class="text-sm" style="color:#4338ca;font-weight:600">${t.haveMetBefore ? `เรียนด้วยกัน ${t.totalClassesTogether} คาบ` : 'ยังไม่เคยพบกัน'}</div>
              <div class="muted text-xs">บันทึก: ${esc((t.personalNotes || []).join(' • ')) || '—'}</div>
            </div>
          `).join('')}</div>`;
        } catch (err) {
          pane.innerHTML = `<div class="err-msg">${esc(err.message)}</div>`;
        }
      }
    };

    renderTab();
  }

  // ==================== OPTIONAL MONTHLY CALENDAR (Parent Schedule Tab -> Calendar View) ====================
  const calendarStates = {};

  function computeMonthAttendanceStats(year, monthIdx, dayMap, todayKey, minStartDateKey = '') {
    const daysInMonth = new Date(Date.UTC(year, monthIdx + 1, 0)).getUTCDate();
    const todayParts = todayKey.split('-').map(Number);
    const isCurrentMonth = todayParts[0] === year && (todayParts[1] - 1) === monthIdx;
    const isPastMonth = year < todayParts[0] || (year === todayParts[0] && monthIdx < (todayParts[1] - 1));
    const maxEvalDay = isPastMonth ? daysInMonth : (isCurrentMonth ? todayParts[2] : 0);

    let attendedDays = 0; let completedClasses = 0; let upcomingClasses = 0; let missedClasses = 0;
    let maxStudyStreak = 0; let curStudyStreak = 0; let maxRestGap = 0; let curRestGap = 0;

    for (let d = 1; d <= daysInMonth; d += 1) {
      const key = `${year}-${String(monthIdx + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      const list = (dayMap.get(key) || []).filter((b) => b.status !== 'cancelled');
      const doneCount = list.filter((b) => b.status === 'completed').length;
      const bookCount = list.filter((b) => b.status === 'booked' || b.status === 'in_progress').length;
      const missCount = list.filter((b) => b.status === 'missed').length;
      completedClasses += doneCount;
      upcomingClasses += bookCount;
      missedClasses += missCount;
      const beforeStart = minStartDateKey && key < minStartDateKey;
      if (d <= maxEvalDay && !beforeStart) {
        if (doneCount > 0) {
          attendedDays += 1;
          curStudyStreak += 1;
          if (curStudyStreak > maxStudyStreak) maxStudyStreak = curStudyStreak;
          curRestGap = 0;
        } else {
          curStudyStreak = 0;
          if (attendedDays > 0 || d < maxEvalDay) {
            curRestGap += 1;
            if (curRestGap > maxRestGap) maxRestGap = curRestGap;
          }
        }
      }
    }
    return { daysInMonth, maxEvalDay, attendedDays, completedClasses, upcomingClasses, missedClasses, maxStudyStreak, curStudyStreak, maxRestGap };
  }

  function renderParentMonthlyCalendar({ student, bookings = [], onChanged = () => {} }) {
    const root = document.getElementById('portal-calendar-root');
    if (!root) return;
    if (!student) {
      root.innerHTML = '<div class="cal-empty-day">เลือกนักเรียนด้านบนเพื่อดูปฏิทินรายเดือนค่ะ</div>';
      return;
    }

    const rootId = 'portal-calendar-root';
    const todayKey = bkkOffsetDateKey(0);
    const [tY, tM] = todayKey.split('-').map(Number);
    if (!calendarStates[rootId]) {
      calendarStates[rootId] = { year: tY, month: tM - 1, selectedDate: todayKey };
    }
    const st = calendarStates[rootId];
    const stuBookings = bookings.filter((b) => b.studentId === student.id && b.status !== 'cancelled');
    const dayMap = new Map();
    for (const b of stuBookings) {
      const dk = fmtBkkDateKey(b.scheduledStartIso);
      if (!dk) continue;
      if (!dayMap.has(dk)) dayMap.set(dk, []);
      dayMap.get(dk).push(b);
    }
    const stats = computeMonthAttendanceStats(st.year, st.month, dayMap, todayKey, student.createdAt ? fmtBkkDateKey(student.createdAt) : '');
    const firstDow = new Date(Date.UTC(st.year, st.month, 1)).getUTCDay();
    const selBookings = (dayMap.get(st.selectedDate) || []).slice().sort((a, b) => Date.parse(a.scheduledStartIso) - Date.parse(b.scheduledStartIso));

    const cellsHtml = [];
    for (let pad = 0; pad < firstDow; pad += 1) cellsHtml.push('<div class="cal-cell empty"></div>');
    for (let d = 1; d <= stats.daysInMonth; d += 1) {
      const dk = `${st.year}-${String(st.month + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      const list = dayMap.get(dk) || [];
      const doneList = list.filter((b) => b.status === 'completed');
      const upList = list.filter((b) => b.status === 'booked' || b.status === 'in_progress');
      const missList = list.filter((b) => b.status === 'missed');
      const cls = [
        'cal-cell',
        doneList.length ? 'has-done' : '',
        upList.length ? 'has-booked' : '',
        missList.length && !doneList.length && !upList.length ? 'has-missed' : '',
        dk === todayKey ? 'is-today' : '',
        dk === st.selectedDate ? 'is-selected' : ''
      ].filter(Boolean).join(' ');
      const pills = [];
      if (doneList.length) pills.push(`<span class="cal-pill done">✓ ${doneList.length}</span>`);
      if (upList.length) {
        const isMath = upList[0].subject === 'math';
        pills.push(`<span class="cal-pill booked ${isMath ? 'math-pill' : ''}">${isMath ? '🔢' : '🗣️'} ${fmtBkkTime(upList[0].scheduledStartIso)}</span>`);
      }
      if (missList.length && !doneList.length) pills.push('<span class="cal-pill missed">พลาด</span>');
      cellsHtml.push(`
        <button type="button" class="${cls}" data-cal-date="${dk}">
          <span class="cal-day-num">${d}</span>
          <div class="cal-cell-pills">${pills.join('')}</div>
        </button>
      `);
    }

    root.innerHTML = `
      <div class="cal-shell">
        <div class="cal-stats-strip">
          <div class="cal-stat-card done"><div class="cal-stat-val">✅ ${stats.completedClasses} คาบ</div><div class="cal-stat-lbl">เรียนจบเดือนนี้</div></div>
          <div class="cal-stat-card booked"><div class="cal-stat-val">📅 ${stats.upcomingClasses} คาบ</div><div class="cal-stat-lbl">คิวที่นัดไว้</div></div>
          <div class="cal-stat-card streak"><div class="cal-stat-val">🔥 ${stats.maxStudyStreak} วัน</div><div class="cal-stat-lbl">เรียนติดกันสูงสุด</div></div>
          <div class="cal-stat-card rest"><div class="cal-stat-val">⏰ ${stats.missedClasses} คาบ</div><div class="cal-stat-lbl">พลาดนัดเดือนนี้</div></div>
        </div>
        <div class="cal-workspace">
          <div class="cal-month-pane">
            <div class="cal-nav-bar">
              <button type="button" class="btn btn-ghost btn-sm" data-cal-nav="-1">◀</button>
              <div class="cal-month-title">${THAI_MONTHS[st.month]} ${st.year + 543} · ${esc(student.nickname)}</div>
              <div class="cal-nav-group">
                <button type="button" class="btn btn-ghost btn-sm" data-cal-today="1">วันนี้</button>
                <button type="button" class="btn btn-ghost btn-sm" data-cal-nav="1">▶</button>
              </div>
            </div>
            <div class="cal-dow-row">${THAI_DOW.map((d) => `<div>${d}</div>`).join('')}</div>
            <div class="cal-grid">${cellsHtml.join('')}</div>
          </div>
          <div class="cal-drawer-pane">
            <div class="row between center mb-sm">
              <h4>📅 ${fmtDateShortThai(st.selectedDate)}</h4>
              <button type="button" class="btn btn-gold btn-xs" id="btn-cal-quick-add">+ นัดเรียนวันนี้</button>
            </div>
            ${selBookings.length ? `
              <div class="stack gap-xs">
                ${selBookings.map((b) => `
                  <div class="simple-bk-row ${b.status === 'completed' ? 'done' : ''}">
                    <div>
                      <b>${fmtBkkTime(b.scheduledStartIso)}</b> ${subjectChipHtml(b)}
                      <div class="muted text-xs">${esc(b.teacherName)}</div>
                    </div>
                    <div class="row gap-xs center">
                      ${renderCostChipHtml(b)}
                      ${b.status === 'booked' || b.status === 'missed' ? `<button type="button" class="btn btn-gold btn-xs" data-cal-unlock="${b.id}">🎟️ เปิดเลย</button>` : ''}
                      ${b.status === 'booked' ? `<button type="button" class="btn btn-ghost btn-xs" data-cal-cancel="${b.id}">✕</button>` : `<span class="status-chip ${b.status}">${b.status === 'completed' ? 'จบแล้ว' : b.status}</span>`}
                    </div>
                  </div>
                `).join('')}
              </div>
            ` : '<div class="cal-empty-day">ยังไม่มีคิวเรียนในวันนี้</div>'}
          </div>
        </div>
      </div>
    `;

    root.querySelectorAll('[data-cal-nav]').forEach((b) => {
      b.onclick = () => {
        const next = new Date(Date.UTC(st.year, st.month + Number(b.dataset.calNav), 1));
        st.year = next.getUTCFullYear();
        st.month = next.getUTCMonth();
        st.selectedDate = `${st.year}-${String(st.month + 1).padStart(2, '0')}-01`;
        renderParentMonthlyCalendar({ student, bookings, onChanged });
      };
    });
    const td = root.querySelector('[data-cal-today]');
    if (td) td.onclick = () => { st.year = tY; st.month = tM - 1; st.selectedDate = todayKey; renderParentMonthlyCalendar({ student, bookings, onChanged }); };
    root.querySelectorAll('[data-cal-date]').forEach((c) => {
      c.onclick = () => { st.selectedDate = c.dataset.calDate; renderParentMonthlyCalendar({ student, bookings, onChanged }); };
    });
    const qAdd = document.getElementById('btn-cal-quick-add');
    if (qAdd) {
      qAdd.onclick = () => {
        const enr = (student.enrollments || []).filter((e) => e.isEnrolled);
        if (!enr.length) {
          return openEnrollScheduleModal({ student, enrollments: student.enrollments || [], onDone: onChanged });
        }
        openSimpleTimeModal({ mode: 'book', student, enrollments: student.enrollments || [], isParent: true, onDone: onChanged });
      };
    }
    root.querySelectorAll('[data-cal-unlock]').forEach((b) => {
      b.onclick = async () => {
        await api(`/api/bookings/${b.dataset.calUnlock}/unlock`, { method: 'POST' });
        toast('🎟️ เปิดห้องเรียนให้เข้าได้ทันทีแล้วค่ะ!');
        await onChanged();
      };
    });
    root.querySelectorAll('[data-cal-cancel]').forEach((b) => {
      b.onclick = async () => {
        if (!confirm('ยกเลิกคิวเรียนนี้ใช่ไหมคะ?')) return;
        await api(`/api/bookings/${b.dataset.calCancel}`, { method: 'DELETE' });
        toast('ยกเลิกคิวเรียนแล้วค่ะ');
        await onChanged();
      };
    });
  }

  // ==================== PARENT & SUPER ADMIN PORTAL ====================
  async function loadPortal() {
    showView('view-portal');
    const isSuper = session.role === 'superadmin';
    document.getElementById('portal-role-badge').textContent = isSuper ? 'แอดมิน' : 'ผู้ปกครอง';
    document.getElementById('portal-user-name').textContent = session.user ? session.user.displayName : '';
    const famCode = session.family ? session.family.family_code : '';
    document.getElementById('portal-family-code-pill').textContent = famCode ? `🔑 ${famCode}` : '';
    if (famCode) {
      try { localStorage.setItem(LS_FAMILY_CODE, famCode); } catch (_) {}
    }
    document.getElementById('pnav-admin').classList.toggle('hidden', !isSuper);
    const pnavGames = document.getElementById('pnav-games-catalog');
    if (pnavGames) pnavGames.classList.toggle('hidden', !isSuper);
    document.getElementById('admin-family-select-wrap').classList.toggle('hidden', !isSuper);
    document.getElementById('toggle-family-moments').checked = Boolean(!session.family || session.family.moments_enabled);

    const switchPortalTab = (tabName) => {
      document.querySelectorAll('.pnav-btn').forEach((b) => b.classList.toggle('active', b.dataset.tab === tabName));
      ['kids', 'schedule', 'costs', 'moments', 'games-catalog', 'admin'].forEach((t) => {
        const panel = document.getElementById(`ptab-${t}`);
        if (panel) panel.classList.toggle('hidden', t !== tabName);
      });
      if (tabName === 'schedule') renderPortalScheduleTab();
      if (tabName === 'costs') loadCostsTab();
      if (tabName === 'moments') loadMomentsTab();
      if (tabName === 'games-catalog' && isSuper && window.BrightSpeakGameCatalog) window.BrightSpeakGameCatalog.load();
      if (tabName === 'admin' && isSuper) loadAdminTab();
    };

    const jumpGamesBtn = document.getElementById('btn-adm-open-games-catalog');
    if (jumpGamesBtn) jumpGamesBtn.onclick = () => switchPortalTab('games-catalog');

    document.querySelectorAll('.pnav-btn').forEach((btn) => {
      btn.onclick = () => switchPortalTab(btn.dataset.tab);
    });
    switchPortalTab('kids');
    const topCostPill = document.getElementById('portal-month-cost-pill');
    if (topCostPill) topCostPill.onclick = () => switchPortalTab('costs');

    document.getElementById('btn-portal-switch-kid').onclick = async () => {
      if (famCode) {
        try {
          localStorage.setItem(LS_FAMILY_CODE, famCode);
          localStorage.removeItem(LS_MANUAL_FAMILY);
        } catch (_) {}
      }
      await api('/api/auth/logout', { method: 'POST' });
      await bootSession();
    };

    const authSetupBtn = document.getElementById('btn-portal-auth-setup');
    if (authSetupBtn) authSetupBtn.onclick = () => openMyAuthModal();

    document.getElementById('btn-portal-logout').onclick = async () => {
      await api('/api/auth/logout', { method: 'POST' });
      await bootSession();
    };

    document.getElementById('btn-open-add-student').onclick = () => openModal('modal-add-student');

    // Family schedule mode 3-pill selector
    const updatePolicyPills = (mode) => {
      document.querySelectorAll('#portal-schedule-policy [data-sched-mode]').forEach((btn) => {
        btn.classList.toggle('active', btn.dataset.schedMode === mode);
      });
    };
    updatePolicyPills(effectiveScheduleMode());
    document.querySelectorAll('#portal-schedule-policy [data-sched-mode]').forEach((btn) => {
      btn.onclick = async () => {
        const nextMode = btn.dataset.schedMode;
        try {
          const r = await api('/api/family/settings', {
            method: 'PATCH',
            body: JSON.stringify({ studentScheduleMode: nextMode })
          });
          if (r.family) session.family = r.family;
          session.scheduleMode = r.scheduleMode || nextMode;
          updatePolicyPills(session.scheduleMode);
          const labels = {
            free: '🟢 เปิดให้ลูกเลือกและเลื่อนเวลาเองได้แล้วค่ะ',
            approval: '🟡 ตั้งเป็นโหมดรออนุมัติเมื่อลูกขอเลื่อนเวลาแล้วค่ะ',
            parent_only: '🔒 ตั้งให้ผู้ปกครองจัดเวลาเรียนให้เท่านั้นแล้วค่ะ'
          };
          toast(labels[nextMode] || '✅ บันทึกแล้วค่ะ');
        } catch (err) { toast(`❌ ${err.message}`); }
      };
    });

    // Schedule tab view toggle (Agenda vs Monthly Calendar)
    document.querySelectorAll('[data-sched-view]').forEach((btn) => {
      btn.onclick = () => {
        portalScheduleView = btn.dataset.schedView;
        document.querySelectorAll('[data-sched-view]').forEach((b) => b.classList.toggle('active', b.dataset.schedView === portalScheduleView));
        renderPortalScheduleTab();
      };
    });
    document.getElementById('btn-reload-pbookings').onclick = () => refreshPortalData();

    document.getElementById('btn-portal-quick-book').onclick = () => {
      const stu = portalCache.students.find((s) => s.id === portalSelectedStudentId) || portalCache.students[0];
      if (!stu) return toast('กรุณาเพิ่มโปรไฟล์ลูกก่อนค่ะ');
      const enr = (stu.enrollments || []).filter((e) => e.isEnrolled);
      if (!enr.length) {
        toast(`กรุณาเปิดวิชาก่อนนัดเวลาให้น้อง ${stu.nickname} ค่ะ`);
        return openEnrollScheduleModal({ student: stu, enrollments: stu.enrollments || [], onDone: () => refreshPortalData() });
      }
      openSimpleTimeModal({ mode: 'book', student: stu, enrollments: stu.enrollments || [], isParent: true, onDone: () => refreshPortalData() });
    };

    document.getElementById('btn-portal-weekly-sched').onclick = () => {
      const stu = portalCache.students.find((s) => s.id === portalSelectedStudentId) || portalCache.students[0];
      if (!stu) return toast('กรุณาเพิ่มโปรไฟล์ลูกก่อนค่ะ');
      openEnrollScheduleModal({ student: stu, enrollments: stu.enrollments || [], onDone: () => refreshPortalData() });
    };

    const costStuSel = document.getElementById('cost-filter-student');
    const costPerSel = document.getElementById('cost-filter-period');
    const costReloadBtn = document.getElementById('btn-reload-costs');
    if (costStuSel) costStuSel.onchange = () => loadCostsTab();
    if (costPerSel) costPerSel.onchange = () => loadCostsTab();
    if (costReloadBtn) costReloadBtn.onclick = () => loadCostsTab();

    document.getElementById('toggle-family-moments').onchange = async (e) => {
      await api('/api/family/settings', { method: 'PATCH', body: JSON.stringify({ momentsEnabled: e.target.checked }) });
      toast(e.target.checked ? '🎬 เปิดอัดคลิป Special Moments แล้ว' : '🔇 ปิดอัดคลิป Special Moments แล้ว');
    };

    document.getElementById('form-add-student').onsubmit = async (e) => {
      e.preventDefault();
      const enrollSubjects = [...document.querySelectorAll('#new-stu-enroll-subjects input:checked')].map((x) => x.value);
      try {
        const res = await api('/api/students', {
          method: 'POST',
          body: JSON.stringify({
            name: document.getElementById('new-stu-name').value.trim(),
            nickname: document.getElementById('new-stu-nick').value.trim(),
            age: Number(document.getElementById('new-stu-age').value),
            pinCode: document.getElementById('new-stu-pin').value.trim(),
            monthlyTargetClasses: Number(document.getElementById('new-stu-target').value),
            dailyMinutesCap: Number(document.getElementById('new-stu-cap').value),
            avatarEmoji: document.getElementById('new-stu-emoji').value,
            enrollSubjects,
            familyId: isSuper ? (document.getElementById('new-stu-family').value || undefined) : undefined
          })
        });
        toast(`✅ เพิ่มน้อง ${res.student.nickname} เรียบร้อยค่ะ!`);
        e.target.reset();
        closeModal('modal-add-student');
        await refreshPortalData();
      } catch (err) { toast(`❌ ${err.message}`); }
    };

    await refreshPortalData();
    await loadCostsTab();
    if (isSuper) await loadAdminTab();
  }

  async function refreshPortalData() {
    const [stuRes, bkRes, qRes, pendEnrRes, pendReschedRes] = await Promise.all([
      api('/api/students'),
      api('/api/bookings'),
      api('/api/quota-report'),
      api('/api/enrollments/pending').catch(() => ({ pending: [] })),
      api('/api/reschedules/pending').catch(() => ({ pending: [] }))
    ]);

    const students = stuRes.students || [];
    const bookings = (bkRes.bookings || []).filter((b) => b.status !== 'cancelled');
    const quotaReport = qRes.report || [];
    const pendingEnrollments = pendEnrRes.pending || [];
    const pendingReschedules = pendReschedRes.pending || [];
    portalCache = { students, bookings, quotaReport };

    // 1. Needs Attention Inbox (Hidden when empty!)
    const inbox = document.getElementById('portal-inbox');
    if (inbox) {
      const items = [];
      pendingReschedules.forEach((p) => {
        items.push(`
          <div class="inbox-banner">
            <div class="flex-1" style="min-width:0">
              <b>🕐 น้อง ${esc(p.studentNickname)} ขอเลื่อนเวลา${esc(p.subjectLabel)}</b>
              <div class="text-sm mt-xs">เดิม ${esc(fmtFriendlyDateTime(p.originalStartIso))} → <b>ใหม่ ${esc(fmtFriendlyDateTime(p.requestedStartIso))}</b>${p.note ? ` · "${esc(p.note)}"` : ''}</div>
            </div>
            <div class="row gap-xs center">
              <button type="button" class="btn btn-gold btn-sm" data-decide-resched="${p.bookingId}" data-approve="1">✅ อนุมัติ</button>
              <button type="button" class="btn btn-ghost btn-sm" data-decide-resched="${p.bookingId}" data-approve="0">✕ คงเวลาเดิม</button>
            </div>
          </div>
        `);
      });
      pendingEnrollments.forEach((p) => {
        items.push(`
          <div class="inbox-banner">
            <div class="flex-1" style="min-width:0">
              <b>📝 คำขอเรียนวิชา${esc(p.subjectLabel)} ของน้อง ${esc(p.studentNickname)}</b>
              <div class="muted text-xs">กดเปิดเรียนเพื่อเลือกระดับและนัดเวลาให้น้องได้เลยค่ะ</div>
            </div>
            <div class="row gap-xs center">
              <button type="button" class="btn btn-gold btn-sm" data-approve-enr-stu="${p.studentId}" data-approve-enr-subj="${p.subjectId}">✅ เปิดเรียน &amp; จัดเวลา</button>
              <button type="button" class="btn btn-ghost btn-sm" data-reject-enr-stu="${p.studentId}" data-reject-enr-subj="${p.subjectId}">✕ ยกเลิก</button>
            </div>
          </div>
        `);
      });
      inbox.innerHTML = items.join('');
      inbox.classList.toggle('hidden', items.length === 0);

      inbox.querySelectorAll('[data-decide-resched]').forEach((btn) => {
        btn.onclick = async () => {
          const approve = btn.dataset.approve === '1';
          try {
            await api(`/api/bookings/${btn.dataset.decideResched}/reschedule/decide`, {
              method: 'POST',
              body: JSON.stringify({ approve })
            });
            toast(approve ? '✅ อนุมัติเปลี่ยนเวลาเรียนแล้วค่ะ!' : 'คงเวลาเรียนเดิมไว้แล้วค่ะ');
            await refreshPortalData();
          } catch (err) { toast(`❌ ${err.message}`); }
        };
      });
      inbox.querySelectorAll('[data-approve-enr-stu]').forEach((btn) => {
        btn.onclick = () => {
          const stObj = students.find((x) => x.id === btn.dataset.approveEnrStu);
          if (!stObj) return;
          openEnrollScheduleModal({
            student: stObj, enrollments: stObj.enrollments || [],
            defaultSubject: btn.dataset.approveEnrSubj, onDone: () => refreshPortalData()
          });
        };
      });
      inbox.querySelectorAll('[data-reject-enr-stu]').forEach((btn) => {
        btn.onclick = async () => {
          await api(`/api/students/${btn.dataset.rejectEnrStu}/enrollments/${btn.dataset.rejectEnrSubj}`, { method: 'DELETE' });
          toast('ยกเลิกคำขอแล้วค่ะ');
          await refreshPortalData();
        };
      });
    }

    // 2. Clean Child Cards (3 crisp rows per child — ZERO crowding!)
    const sList = document.getElementById('portal-students-list');
    if (!students.length) {
      sList.innerHTML = '<div class="card" style="text-align:center;padding:36px"><p class="muted">ยังไม่มีโปรไฟล์ลูก กดปุ่ม "➕ เพิ่มโปรไฟล์ลูก" ด้านบนได้เลยค่ะ</p></div>';
    } else {
      sList.innerHTML = '';
      students.forEach((s) => {
        const q = quotaReport.find((r) => r.studentId === s.id);
        const enrMap = new Map((s.enrollments || []).map((e) => [e.subjectId, e]));
        const stuUpcoming = bookings
          .filter((b) => b.studentId === s.id && (b.status === 'booked' || b.status === 'in_progress'))
          .sort((a, b) => Date.parse(a.scheduledStartIso) - Date.parse(b.scheduledStartIso));
        const nextBk = stuUpcoming[0] || null;
        const enrolledCount = (s.enrollments || []).filter((e) => e.isEnrolled).length;

        const subjTilesHtml = SUBJECT_CHOICES.map((sj) => {
          const e = enrMap.get(sj.id);
          const isEnr = Boolean(e && e.isEnrolled);
          const isPend = Boolean(e && e.isPending);
          const lvCode = e && e.levelInfo ? e.levelInfo.code : '';
          const nextSubjBk = stuUpcoming.find((b) => b.subject === sj.id) || null;
          return `
            <div class="pkid-subj-tile ${isEnr ? 'on ' + sj.id : 'off'}">
              <div class="row between center gap-xs">
                <div class="row center gap-xs">
                  ${spriteImgHtml(sj.sprite, sj.emoji, 'pkid-subj-ico', sj.label)}
                  <div>
                    <div class="pkid-subj-name">${esc(sj.label)}</div>
                    <div class="muted text-xs">${isEnr
                      ? `${esc(lvCode)} · ${nextSubjBk ? esc(fmtFriendlyDateTime(nextSubjBk.scheduledStartIso)) : 'ยังไม่ได้นัดเวลา'}`
                      : (isPend ? '⏳ รอผู้ปกครองเปิดเรียน' : 'ยังไม่ได้เปิดเรียน')}</div>
                  </div>
                </div>
                ${isEnr
                  ? `<span class="pkid-on-badge">เรียนอยู่ ✓</span>`
                  : `<button type="button" class="btn btn-gold btn-xs" data-p-open-subj="${s.id}" data-subj="${sj.id}">${isPend ? '✅ เปิดเลย' : '+ เปิดเรียน'}</button>`}
              </div>
              ${isEnr ? `
                <div class="row gap-xs mt-xs">
                  <button type="button" class="btn btn-secondary btn-xs flex-1" data-p-book-subj="${s.id}" data-subj="${sj.id}">📅 นัดเวลา</button>
                  <button type="button" class="btn btn-ghost btn-xs" data-p-cfg-subj="${s.id}" data-subj="${sj.id}">⚙️ ตั้งตาราง</button>
                </div>
              ` : ''}
            </div>
          `;
        }).join('');

        const nextBarHtml = nextBk ? `
          <div class="pkid-next-bar">
            <div class="flex-1" style="min-width:0">
              <div class="text-xs muted">คาบเรียนถัดไป</div>
              <div class="row center gap-xs mt-xs" style="flex-wrap:wrap">
                ${subjectChipHtml(nextBk)}
                <b>${esc(fmtFriendlyDateTime(nextBk.scheduledStartIso))}</b>
                ${nextBk.rescheduleStatus === 'pending' ? '<span class="resched-pending-tag">⏳ ขอเลื่อน</span>' : ''}
              </div>
            </div>
            <div class="row gap-xs center" style="flex-wrap:wrap">
              ${nextBk.canJoin
                ? `<button type="button" class="btn btn-mint btn-sm" data-test-cls="${nextBk.id}">▶ เข้าห้องเรียน</button>`
                : `<button type="button" class="btn btn-gold btn-sm" data-p-unlock="${nextBk.id}">🎟️ เปิดเรียนตอนนี้</button>`}
              <button type="button" class="btn btn-ghost btn-sm" data-p-resched="${nextBk.id}">🕐 เลื่อน</button>
            </div>
          </div>
        ` : `
          <div class="pkid-next-bar empty">
            <span class="muted text-sm">${enrolledCount ? 'ยังไม่มีคิวเรียนถัดไป' : 'เปิดวิชาด้านบนเพื่อเริ่มเรียน'}</span>
            ${enrolledCount ? `<button type="button" class="btn btn-gold btn-sm" data-p-book-any="${s.id}">⚡ เรียนตอนนี้ / นัดเวลา</button>` : ''}
          </div>
        `;

        const canPreview = !(session && session.settings && session.settings.parentQuickChildPreviewEnabled === false);
        const card = document.createElement('div');
        card.className = 'card pkid-card';
        card.innerHTML = `
          <div class="row between center gap-sm" style="flex-wrap:wrap">
            <div class="row center gap-sm" style="min-width:0">
              <div class="portal-stu-sprite">${spriteImgHtml(s.avatarSpriteUrl, s.avatarEmoji, 'portal-sprite-img', s.nickname)}</div>
              <div style="min-width:0">
                <div class="pkid-name">${esc(s.nickname)} <span class="muted text-sm" style="font-weight:500">(${s.age} ขวบ)</span></div>
                <div class="muted text-xs">⭐ ${s.totalStars} ดาว${q ? ` · เดือนนี้ ${q.completed}/${q.target} คาบ` : ''}</div>
              </div>
            </div>
            <div class="row center gap-xs" style="flex-wrap:wrap">
              ${canPreview ? `<button type="button" class="btn btn-secondary btn-sm" data-p-preview="${s.id}" title="สลับไปดูหน้าของน้องและกลับหน้าผู้ปกครองได้ใน 1 แตะ">👁️ ดูหน้าลูก</button>` : ''}
              <button type="button" class="btn btn-ghost btn-sm" data-p-detail="${s.id}">⚙️ ตั้งค่า / รายงาน</button>
            </div>
          </div>
          <div class="pkid-subj-grid mt-sm">${subjTilesHtml}</div>
          <div class="mt-sm">${nextBarHtml}</div>
        `;
        sList.appendChild(card);
      });

      sList.querySelectorAll('[data-p-preview]').forEach((b) => {
        b.onclick = async () => {
          b.disabled = true;
          try {
            await api('/api/auth/preview-student', {
              method: 'POST',
              body: JSON.stringify({ studentId: b.dataset.pPreview })
            });
            await bootSession();
          } catch (err) {
            toast(`❌ ${err.message}`);
            b.disabled = false;
          }
        };
      });

      sList.querySelectorAll('[data-p-detail]').forEach((b) => {
        b.onclick = () => {
          const stObj = students.find((x) => x.id === b.dataset.pDetail);
          if (stObj) openChildDetailModal(stObj, () => refreshPortalData());
        };
      });
      sList.querySelectorAll('[data-p-open-subj], [data-p-cfg-subj]').forEach((b) => {
        b.onclick = () => {
          const stObj = students.find((x) => x.id === (b.dataset.pOpenSubj || b.dataset.pCfgSubj));
          if (!stObj) return;
          openEnrollScheduleModal({
            student: stObj, enrollments: stObj.enrollments || [],
            defaultSubject: b.dataset.subj || 'english', onDone: () => refreshPortalData()
          });
        };
      });
      sList.querySelectorAll('[data-p-book-subj], [data-p-book-any]').forEach((b) => {
        b.onclick = () => {
          const stObj = students.find((x) => x.id === (b.dataset.pBookSubj || b.dataset.pBookAny));
          if (!stObj) return;
          openSimpleTimeModal({
            mode: 'book', student: stObj, enrollments: stObj.enrollments || [],
            defaultSubject: b.dataset.subj || 'english', isParent: true, onDone: () => refreshPortalData()
          });
        };
      });
      sList.querySelectorAll('[data-p-unlock]').forEach((b) => {
        b.onclick = async () => {
          await api(`/api/bookings/${b.dataset.pUnlock}/unlock`, { method: 'POST' });
          toast('🎟️ เปิดห้องเรียนตอนนี้แล้ว! กดปุ่มสีเขียว "▶ เข้าห้องเรียน" หรือเข้าจากหน้าเด็กได้เลยค่ะ');
          await refreshPortalData();
        };
      });
      sList.querySelectorAll('[data-p-resched]').forEach((b) => {
        b.onclick = () => {
          const bk = bookings.find((x) => x.id === b.dataset.pResched);
          if (!bk) return;
          const stObj = students.find((x) => x.id === bk.studentId);
          openSimpleTimeModal({
            mode: 'reschedule', student: stObj, enrollments: stObj ? stObj.enrollments : [],
            booking: bk, isParent: true, onDone: () => refreshPortalData()
          });
        };
      });
      sList.querySelectorAll('[data-test-cls]').forEach((b) => {
        b.onclick = () => {
          if (window.BrightSpeakLive) window.BrightSpeakLive.unlockAudio();
          enterLiveClass(b.dataset.testCls, 'view-portal');
        };
      });
    }

    // Populate cost filter dropdown
    const costFilterStu = document.getElementById('cost-filter-student');
    if (costFilterStu) {
      const prev = costFilterStu.value;
      costFilterStu.innerHTML = '<option value="">👧 นักเรียนทุกคน</option>' +
        students.map((s) => `<option value="${s.id}">${esc(s.avatarEmoji)} ${esc(s.nickname)}</option>`).join('');
      if (prev && students.some((s) => s.id === prev)) costFilterStu.value = prev;
    }

    renderPortalScheduleTab();
  }

  function renderPortalScheduleTab() {
    const { students, bookings } = portalCache;
    const pillsEl = document.getElementById('sched-student-pills');
    if (pillsEl) {
      pillsEl.innerHTML = `<button type="button" class="filter-pill ${!portalSelectedStudentId ? 'active' : ''}" data-sf="">ทุกคน</button>` +
        students.map((s) => `<button type="button" class="filter-pill ${portalSelectedStudentId === s.id ? 'active' : ''}" data-sf="${s.id}">${esc(s.avatarEmoji)} ${esc(s.nickname)}</button>`).join('');
      pillsEl.querySelectorAll('[data-sf]').forEach((b) => {
        b.onclick = () => { portalSelectedStudentId = b.dataset.sf; renderPortalScheduleTab(); };
      });
    }

    const agendaWrap = document.getElementById('portal-agenda-wrap');
    const calWrap = document.getElementById('portal-calendar-wrap');
    if (agendaWrap) agendaWrap.classList.toggle('hidden', portalScheduleView !== 'agenda');
    if (calWrap) calWrap.classList.toggle('hidden', portalScheduleView !== 'calendar');

    if (portalScheduleView === 'calendar') {
      const activeStu = students.find((s) => s.id === portalSelectedStudentId) || students[0] || null;
      renderParentMonthlyCalendar({ student: activeStu, bookings, onChanged: () => refreshPortalData() });
      return;
    }

    const filtered = portalSelectedStudentId ? bookings.filter((b) => b.studentId === portalSelectedStudentId) : bookings;
    const upcoming = filtered
      .filter((b) => b.status === 'booked' || b.status === 'in_progress')
      .sort((a, b) => Date.parse(a.scheduledStartIso) - Date.parse(b.scheduledStartIso));
    const past = filtered
      .filter((b) => b.status === 'completed' || b.status === 'missed')
      .sort((a, b) => Date.parse(b.startedAt || b.scheduledStartIso) - Date.parse(a.startedAt || a.scheduledStartIso));

    const upBox = document.getElementById('portal-upcoming-list');
    if (upBox) {
      upBox.innerHTML = upcoming.length ? upcoming.map((b) => `
        <div class="simple-bk-row">
          <div class="flex-1" style="min-width:0">
            <div class="row center gap-xs" style="flex-wrap:wrap">
              <b>${esc(b.studentEmoji)} ${esc(b.studentNickname)}</b>
              ${subjectChipHtml(b)}
              <span>${esc(fmtFriendlyDateTime(b.scheduledStartIso))} (${b.durationMin} น.)</span>
            </div>
            <div class="muted text-xs mt-xs">👩‍🏫 ${esc(b.teacherName === 'Auto-Assigned 1h Before Class' ? 'สุ่มครูก่อนเรียน 1 ชม.' : b.teacherName)}</div>
            ${b.rescheduleStatus === 'pending' && b.rescheduleRequestedIso ? `<div class="resched-pending-tag mt-xs">⏳ น้องขอเลื่อนเป็น ${esc(fmtFriendlyDateTime(b.rescheduleRequestedIso))}</div>` : ''}
          </div>
          <div class="row center gap-xs" style="flex-wrap:wrap">
            ${b.canJoin
              ? `<button type="button" class="btn btn-primary btn-xs" data-test-cls="${b.id}">▶ ทดลองเข้า</button>`
              : `<button type="button" class="btn btn-gold btn-xs" data-unlock-bk="${b.id}">🎟️ เปิดเลย</button>`}
            <button type="button" class="btn btn-secondary btn-xs" data-ag-resched="${b.id}">🕐 เลื่อน</button>
            <button type="button" class="btn btn-ghost btn-xs" data-ag-cancel="${b.id}">✕</button>
          </div>
        </div>
      `).join('') : '<div class="cal-empty-day">ยังไม่มีคิวเรียนที่จะถึง กด "➕ นัดเวลาเรียน" ด้านบนได้เลยค่ะ</div>';

      upBox.querySelectorAll('[data-unlock-bk]').forEach((btn) => {
        btn.onclick = async () => {
          await api(`/api/bookings/${btn.dataset.unlockBk}/unlock`, { method: 'POST' });
          toast('🎟️ เปิดห้องเรียนให้เข้าได้ทันทีแล้วค่ะ!');
          await refreshPortalData();
        };
      });
      upBox.querySelectorAll('[data-test-cls]').forEach((btn) => {
        btn.onclick = () => {
          if (window.BrightSpeakLive) window.BrightSpeakLive.unlockAudio();
          enterLiveClass(btn.dataset.testCls, 'view-portal');
        };
      });
      upBox.querySelectorAll('[data-ag-resched]').forEach((btn) => {
        btn.onclick = () => {
          const bk = bookings.find((x) => x.id === btn.dataset.agResched);
          const stObj = bk && students.find((x) => x.id === bk.studentId);
          if (bk) openSimpleTimeModal({ mode: 'reschedule', student: stObj, enrollments: stObj ? stObj.enrollments : [], booking: bk, isParent: true, onDone: () => refreshPortalData() });
        };
      });
      upBox.querySelectorAll('[data-ag-cancel]').forEach((btn) => {
        btn.onclick = async () => {
          if (!confirm('ยกเลิกคิวเรียนนี้ใช่ไหมคะ?')) return;
          await api(`/api/bookings/${btn.dataset.agCancel}`, { method: 'DELETE' });
          toast('ยกเลิกคิวเรียนแล้วค่ะ');
          await refreshPortalData();
        };
      });
    }

    const pastBox = document.getElementById('portal-past-list');
    if (pastBox) {
      pastBox.innerHTML = past.length ? past.slice(0, 15).map((b) => `
        <div class="simple-bk-row ${b.status === 'completed' ? 'done' : 'missed'}">
          <div class="flex-1" style="min-width:0">
            <div class="row center gap-xs" style="flex-wrap:wrap">
              <b>${esc(b.studentEmoji)} ${esc(b.studentNickname)}</b>
              ${subjectChipHtml(b)}
              <span>${esc(fmtBkk(b.startedAt || b.scheduledStartIso))}</span>
            </div>
            <div class="muted text-xs">👩‍🏫 ${esc(b.teacherName)}${b.starsEarned ? ` · ⭐ ${b.starsEarned}` : ''}</div>
            ${b.summary ? `<div class="muted text-xs mt-xs">${esc(b.summary)}</div>` : ''}
          </div>
          <div class="row center gap-xs">
            ${renderCostChipHtml(b)}
            ${b.status === 'missed' ? `<button type="button" class="btn btn-gold btn-xs" data-past-unlock="${b.id}">🎟️ เปิดชดเชย</button>` : `<span class="status-chip completed">เรียนแล้ว</span>`}
          </div>
        </div>
      `).join('') : '<div class="muted text-sm">ยังไม่มีประวัติคาบเรียน</div>';

      pastBox.querySelectorAll('[data-past-unlock]').forEach((btn) => {
        btn.onclick = async () => {
          await api(`/api/bookings/${btn.dataset.pastUnlock}/unlock`, { method: 'POST' });
          toast('🎟️ เปิดคิวชดเชยให้เข้าเรียนได้ทันทีแล้วค่ะ!');
          await refreshPortalData();
        };
      });
    }
  }

  // ==================== COSTS, MOMENTS & SUPER ADMIN TABS ====================
  async function loadCostsTab() {
    try {
      const stuId = (document.getElementById('cost-filter-student') && document.getElementById('cost-filter-student').value) || '';
      const period = (document.getElementById('cost-filter-period') && document.getElementById('cost-filter-period').value) || 'month';
      const curMonth = bkkOffsetDateKey(0).slice(0, 7);
      const qs = new URLSearchParams();
      if (stuId) qs.set('studentId', stuId);
      qs.set('month', period === 'all' ? 'all' : curMonth);

      const data = await api(`/api/costs/lessons?${qs.toString()}`);
      const s = data.summary || {};
      const lessons = data.lessons || [];

      const topPill = document.getElementById('portal-month-cost-pill');
      if (topPill && !stuId) topPill.textContent = `💰 ฿${Number(s.monthCostThb || 0).toFixed(2)}`;
      const setTxt = (id, t) => { const el = document.getElementById(id); if (el) el.textContent = t; };
      setTxt('cost-kpi-month', `฿${Number(s.monthCostThb || 0).toFixed(2)}`);
      const cap = Number(s.budgetCapThb) || 0;
      const pct = cap > 0 ? Math.min(100, Math.round((Number(s.monthCostThb || 0) / cap) * 100)) : 0;
      setTxt('cost-kpi-budget', cap > 0 ? `ใช้ไป ${pct}% ของงบ ฿${cap.toLocaleString()}` : 'ไม่ได้จำกัดงบ');
      setTxt('cost-kpi-avg', `฿${Number(s.avgCostPerClassThb || 0).toFixed(2)}`);
      setTxt('cost-kpi-classes', `${s.classesWithCost || 0} / ${s.classesCount || 0} คาบ`);
      setTxt('cost-kpi-today', `฿${Number(s.todayCostThb || 0).toFixed(2)}`);
      setTxt('cost-kpi-fx', `อัตรา ${Number(s.usdToThb || 34.5).toFixed(2)} ฿/$`);
      setTxt('cost-kpi-tokens', `${fmtTokCompact(s.monthTokens || 0)} tok`);
      setTxt('cost-kpi-dur', `เวลาเรียนสะสม: ${((Number(s.monthDurationSec) || 0) / 60).toFixed(1)} นาที`);
      setTxt('cost-ledger-count', `แสดง ${lessons.length} คาบ · รวม ฿${Number(s.totalCostThb || 0).toFixed(2)}`);

      const listEl = document.getElementById('cost-lessons-list');
      if (!listEl) return;
      if (!lessons.length) {
        listEl.innerHTML = '<div class="cal-empty-day">ยังไม่มีประวัติคาบเรียนในช่วงนี้</div>';
        return;
      }
      listEl.innerHTML = lessons.map((l) => `
        <div class="cost-lesson-row">
          <div class="flex-1" style="min-width:0">
            <div class="row center gap-xs" style="flex-wrap:wrap">
              <b>${esc(l.studentEmoji)} ${esc(l.studentNickname)}</b>
              ${subjectChipHtml(l)}
              <span class="muted text-xs">${fmtBkk(l.startedAt || l.scheduledStartIso)}</span>
            </div>
            <div class="muted text-xs mt-xs">👩‍🏫 ${esc(l.teacherName)} · ⏱️ ${fmtDurShort(l.durationSec || (l.durationMin * 60))} · 🪙 ${fmtTokCompact(l.totalTokens)} tok (${esc(l.engineMode || '-')})</div>
          </div>
          <div class="cost-amount-box">
            <div class="cost-amount-val">฿${Number(l.costThb || 0).toFixed(2)}</div>
            <div class="muted text-xs">${l.hasExactMeter ? 'มิเตอร์จริง' : 'ฟรี'}</div>
          </div>
        </div>
      `).join('');
    } catch (err) {
      const listEl = document.getElementById('cost-lessons-list');
      if (listEl) listEl.innerHTML = `<div class="err-msg">${esc(err.message)}</div>`;
    }
  }

  async function loadMomentsTab() {
    const r = await api('/api/moments');
    const grid = document.getElementById('moments-grid');
    if (!r.moments || !r.moments.length) {
      grid.innerHTML = '<div class="card"><p class="muted">ยังไม่มีคลิป Special Moments — คลิปจะบันทึกอัตโนมัติระหว่างเรียนค่ะ</p></div>';
      return;
    }
    grid.innerHTML = r.moments.map((m) => `
      <div class="card moment-card">
        <video controls playsinline src="${apiBase()}/api/moments/${m.id}/video" style="width:100%;border-radius:14px;background:#000"></video>
        <div class="row between center mt-xs">
          <b>${esc(m.studentEmoji)} ${esc(m.studentNickname)} · ${esc(m.tag)}</b>
          <button type="button" class="btn btn-ghost btn-xs" data-del-moment="${m.id}">🗑️</button>
        </div>
        <div class="muted text-sm">${esc(m.caption)}</div>
        <div class="muted text-xs">${fmtBkk(m.createdAt)}</div>
      </div>
    `).join('');
    grid.querySelectorAll('[data-del-moment]').forEach((b) => {
      b.onclick = async () => {
        if (!confirm('ลบคลิปนี้ใช่ไหมคะ?')) return;
        await api(`/api/moments/${b.dataset.delMoment}`, { method: 'DELETE' });
        toast('ลบคลิปแล้วค่ะ');
        loadMomentsTab();
      };
    });
  }

  async function loadAdminTab() {
    const data = await api('/api/admin/overview');
    const s = data.settings;
    // Parent Auth Control Center (3 Methods + Quick Preview)
    const authDefEl = document.getElementById('adm-auth-default');
    if (authDefEl) authDefEl.value = s.parentAuthDefaultMethod || 'pin';
    const authPinEl = document.getElementById('adm-auth-pin');
    if (authPinEl) authPinEl.checked = s.parentAuthPinEnabled !== false;
    const authSsoEl = document.getElementById('adm-auth-sso');
    if (authSsoEl) authSsoEl.checked = s.parentAuthSsoEnabled !== false;
    const authPkEl = document.getElementById('adm-auth-passkey');
    if (authPkEl) authPkEl.checked = s.parentAuthPasskeyEnabled !== false;
    const authPrevEl = document.getElementById('adm-auth-preview');
    if (authPrevEl) authPrevEl.checked = s.parentQuickChildPreviewEnabled !== false;

    const diag = data.authDiagnostics || {};
    const pinBadge = document.getElementById('adm-pin-badge');
    if (pinBadge) pinBadge.textContent = diag.hasCustomPin ? 'ตั้ง PIN แยกแล้ว' : 'ใช้รหัส 4 หลักเดิม';
    const ssoBadge = document.getElementById('adm-sso-badge');
    if (ssoBadge) {
      const ssoOk = Boolean(diag.homelabSso && diag.homelabSso.available);
      ssoBadge.className = `status-chip ${ssoOk ? 'completed' : ''}`;
      ssoBadge.textContent = ssoOk ? `🟢 พร้อม (${diag.homelabSso.user})` : '⚪ ยังไม่ล็อกอิน Lab Admin';
    }
    const passkeys = data.passkeys || [];
    const pkBadge = document.getElementById('adm-passkey-badge');
    if (pkBadge) {
      pkBadge.className = `status-chip ${passkeys.length ? 'completed' : ''}`;
      pkBadge.textContent = passkeys.length ? `✅ ${passkeys.length} เครื่อง` : 'ยังไม่ได้ลงทะเบียน';
    }
    const pkList = document.getElementById('adm-passkey-list');
    if (pkList) {
      pkList.innerHTML = passkeys.length ? passkeys.map((pk) => `
        <div class="auth-passkey-row">
          <div style="min-width:0">
            <b>🪪 ${esc(pk.deviceName)}</b>
            <div class="muted text-xs">${esc(pk.ownerName)}${pk.lastUsedAt ? ` · ใช้ล่าสุด ${esc(fmtBkkTime(pk.lastUsedAt))}` : ''}</div>
          </div>
          <button type="button" class="btn btn-ghost btn-xs" data-adm-del-pk="${pk.id}">🗑️</button>
        </div>
      `).join('') : '<div class="muted text-xs">ยังไม่มีอุปกรณ์ที่ลงทะเบียน Passkey</div>';
      pkList.querySelectorAll('[data-adm-del-pk]').forEach((b) => {
        b.onclick = async () => {
          if (!confirm('ลบ Passkey ของอุปกรณ์นี้ใช่ไหมคะ?')) return;
          await api(`/api/auth/passkey/${b.dataset.admDelPk}`, { method: 'DELETE' });
          toast('ลบ Passkey เรียบร้อยค่ะ');
          loadAdminTab();
        };
      });
    }
    const savePinBtn = document.getElementById('btn-adm-save-pin');
    if (savePinBtn) {
      savePinBtn.onclick = async () => {
        const inp = document.getElementById('adm-my-pin-input');
        const val = (inp ? inp.value : '').trim();
        if (!/^\d{4}$/.test(val)) return toast('❌ กรุณาใส่ตัวเลข 4 หลักค่ะ (เช่น 2569)');
        try {
          await api('/api/auth/parent-pin/set', { method: 'POST', body: JSON.stringify({ pin: val }) });
          if (inp) inp.value = '';
          toast('✅ บันทึก PIN ผู้ปกครอง 4 หลักใหม่เรียบร้อยค่ะ!');
          loadAdminTab();
        } catch (err) { toast(`❌ ${err.message}`); }
      };
    }
    const addPkBtn = document.getElementById('btn-adm-add-passkey');
    if (addPkBtn) {
      addPkBtn.onclick = async () => {
        addPkBtn.disabled = true;
        try {
          const inp = document.getElementById('adm-passkey-device');
          await registerDevicePasskey(inp ? inp.value.trim() : '');
          if (inp) inp.value = '';
          toast('✅ ลงทะเบียน Face ID / Touch ID เครื่องนี้เรียบร้อยค่ะ!');
          loadAdminTab();
        } catch (err) {
          toast(`❌ ${err.name === 'NotAllowedError' ? 'ยกเลิกการลงทะเบียน Passkey ค่ะ' : err.message}`);
        } finally {
          addPkBtn.disabled = false;
        }
      };
    }
    const testAuthBtn = document.getElementById('btn-adm-test-auth-modal');
    if (testAuthBtn) {
      testAuthBtn.onclick = () => openParentQuickLogin({ testMode: true });
    }

    document.getElementById('adm-engine-mode').value = s.engineMode;
    document.getElementById('adm-tts-provider').value = s.ttsProvider;
    document.getElementById('adm-avatar-provider').value = s.avatarProvider;
    document.getElementById('adm-camera-mode').value = s.cameraMode;
    document.getElementById('adm-live-video-sec').value = s.liveVideoIntervalSec ?? 4;
    document.getElementById('adm-ctx-compression').checked = s.contextCompressionEnabled !== false;
    document.getElementById('adm-comp-trigger').value = s.compressionTriggerTokens ?? 16000;
    document.getElementById('adm-comp-target').value = s.compressionTargetTokens ?? 8000;
    document.getElementById('adm-grace-min').value = s.punctualityGraceMin;
    document.getElementById('adm-budget-cap').value = s.monthlyBudgetCapThb;
    document.getElementById('adm-monthly-target').value = s.defaultMonthlyTarget;
    document.getElementById('adm-curriculum-preset').value = s.curriculumDifficultyPreset || 'age';
    document.getElementById('adm-math-lang').value = s.mathInstructionLang || 'th';
    document.getElementById('adm-math-offset').value = String(Math.max(-1, Math.min(1, Number(s.mathLevelOffset) || 0)));
    document.getElementById('adm-math-per-game').value = String(Number(s.mathProblemsPerGame) || 0);
    document.getElementById('adm-math-thai-numerals').checked = s.mathShowThaiNumerals !== false;
    document.getElementById('adm-math-auto-level').checked = s.mathAutoLevel !== false;
    document.getElementById('adm-thai-ratio').value = String(s.teacherThaiRatioPct ?? 15);
    document.getElementById('adm-pron-strictness').value = s.pronunciationStrictness || 'standard';
    document.getElementById('adm-warmup-style').value = s.warmupTalkStyle || 'extended';
    document.getElementById('adm-victory-sec').value = String(s.victoryScreenSec ?? 8);
    document.getElementById('adm-show-board-controls').checked = Boolean(s.showStudentBoardControls);
    document.getElementById('adm-auto-level-up').checked = Boolean(s.autoLevelUp);
    const schedModeEl = document.getElementById('adm-schedule-mode');
    if (schedModeEl) schedModeEl.value = s.allowStudentBooking === false ? 'parent_only' : (s.studentScheduleMode || 'free');
    document.getElementById('adm-auto-fallback').checked = Boolean(s.autoFallbackOnBudget);
    document.getElementById('adm-simli-status').textContent = s.hasSimliKey ? '(✅ ตั้งค่าแล้ว)' : '(ยังไม่ได้ใส่)';
    document.getElementById('adm-gemini-status').textContent = s.hasGeminiKey ? '(✅ พร้อมใช้)' : '(ยังไม่ได้ใส่)';
    document.getElementById('adm-month-cost').textContent = `฿${data.benchmark.monthCostThb}`;
    const tokEl = document.getElementById('adm-month-tokens');
    if (tokEl) tokEl.textContent = `${fmtTokCompact(data.benchmark.monthInputTokens)} in / ${fmtTokCompact(data.benchmark.monthOutputTokens)} out`;
    const liveMinEl = document.getElementById('adm-month-live-min');
    if (liveMinEl) liveMinEl.textContent = `${((Number(data.benchmark.monthLiveDurationSec) || 0) / 60).toFixed(1)} นาที`;

    const famSel = document.getElementById('new-stu-family');
    if (famSel) famSel.innerHTML = data.families.map((f) => `<option value="${f.id}">${esc(f.name)} (${esc(f.family_code)})</option>`).join('');

    renderBenchmark(data.benchmark.byMode, data.benchmark.recent);

    const statsEl = document.getElementById('adm-content-stats');
    if (statsEl && data.objectBankStats) {
      const ob = data.objectBankStats;
      statsEl.textContent = `🧩 ${ob.totalObjects} Objects · 🎮 ${ob.totalGames} Modes`;
    }
    const vList = document.getElementById('adm-video-lessons-list');
    if (vList) {
      const vids = data.videoLessons || [];
      vList.innerHTML = vids.length ? vids.map((v) => `
        <div class="booking-item">
          <div>
            <b>${esc(v.thumbnailEmoji)} ${esc(v.title)}</b> <span class="status-chip ${v.status === 'ready' ? 'completed' : ''}">${v.status}</span>
            <div class="muted text-xs">Lv.${v.minLevel}–${v.maxLevel} · ${Math.round(v.durationSec)}s</div>
          </div>
          <button type="button" class="btn btn-ghost btn-sm" data-del-vid="${v.id}">🗑️</button>
        </div>
      `).join('') : '<p class="muted text-sm">ยังไม่มีคลิปบทเรียน</p>';
      vList.querySelectorAll('[data-del-vid]').forEach((b) => {
        b.onclick = async () => {
          await api(`/api/admin/video-lessons/${b.dataset.delVid}`, { method: 'DELETE' });
          toast('ลบคลิปบทเรียนแล้ว');
          loadAdminTab();
        };
      });
    }

    const facSel = document.getElementById('adm-factory-file-sel');
    if (facSel) {
      const files = data.factoryFiles || [];
      facSel.innerHTML = files.length
        ? files.map((f) => `<option value="${esc(f.relPath)}">🎬 ${esc(f.name)} (${f.sizeMb} MB)</option>`).join('')
        : '<option value="">(ไม่พบไฟล์ใน Video Factory)</option>';
    }
    const genForm = document.getElementById('form-generate-video-lesson');
    if (genForm) {
      genForm.onsubmit = async (e) => {
        e.preventDefault();
        const btn = document.getElementById('btn-gen-video');
        btn.disabled = true;
        btn.textContent = '⏳ กำลังส่งเรนเดอร์...';
        try {
          await api('/api/admin/video-lessons/generate', {
            method: 'POST',
            body: JSON.stringify({
              title: document.getElementById('vid-gen-title').value.trim(),
              topic: document.getElementById('vid-gen-topic').value.trim(),
              minLevel: Number(document.getElementById('vid-gen-minlv').value),
              maxLevel: Number(document.getElementById('vid-gen-maxlv').value)
            })
          });
          toast('🎬 สร้างคลิปบทเรียนสำเร็จแล้วค่ะ!');
          genForm.reset();
          loadAdminTab();
        } catch (err) {
          toast(`❌ ${err.message}`);
        } finally {
          btn.disabled = false;
          btn.textContent = '🚀 สร้างคลิปบทเรียน';
        }
      };
    }
    const impBtn = document.getElementById('btn-import-factory-vid');
    if (impBtn) {
      impBtn.onclick = async () => {
        const relPath = facSel && facSel.value;
        if (!relPath) return toast('กรุณาเลือกไฟล์วิดีโอก่อนค่ะ');
        try {
          await api('/api/admin/video-lessons/import', {
            method: 'POST',
            body: JSON.stringify({ relPath, title: relPath.replace(/\.[^.]+$/, '') })
          });
          toast('📥 นำเข้าคลิปแล้วค่ะ!');
          loadAdminTab();
        } catch (err) { toast(`❌ ${err.message}`); }
      };
    }

    const fList = document.getElementById('adm-families-list');
    fList.innerHTML = data.families.map((f) => {
      const parents = data.users.filter((u) => u.family_id === f.id);
      const kids = data.students.filter((k) => k.familyId === f.id);
      return `
        <div class="booking-item">
          <div>
            <b>🏠 ${esc(f.name)}</b> · <code>${esc(f.family_code)}</code>
            <div class="muted text-xs">เด็ก ${kids.length} คน · ${parents.map((u) => `${esc(u.display_name)} (${esc(u.email)}) [${u.status}]`).join(', ')}</div>
          </div>
          <div class="row gap-xs">
            ${parents.filter((u) => u.status === 'pending').map((u) => `<button type="button" class="btn btn-gold btn-sm" data-approve-usr="${u.id}">✅ อนุมัติ</button>`).join('')}
          </div>
        </div>
      `;
    }).join('');
    fList.querySelectorAll('[data-approve-usr]').forEach((b) => {
      b.onclick = async () => {
        await api(`/api/admin/users/${b.dataset.approveUsr}`, { method: 'PATCH', body: JSON.stringify({ status: 'active' }) });
        toast('✅ อนุมัติบัญชีผู้ปกครองเรียบร้อย!');
        loadAdminTab();
      };
    });

    document.getElementById('form-admin-settings').onsubmit = async (e) => {
      e.preventDefault();
      const sMode = document.getElementById('adm-schedule-mode') ? document.getElementById('adm-schedule-mode').value : 'free';
      const patch = {
        engineMode: document.getElementById('adm-engine-mode').value,
        ttsProvider: document.getElementById('adm-tts-provider').value,
        avatarProvider: document.getElementById('adm-avatar-provider').value,
        cameraMode: document.getElementById('adm-camera-mode').value,
        liveVideoIntervalSec: Number(document.getElementById('adm-live-video-sec').value) || 4,
        contextCompressionEnabled: document.getElementById('adm-ctx-compression').checked,
        compressionTriggerTokens: Number(document.getElementById('adm-comp-trigger').value) || 16000,
        compressionTargetTokens: Number(document.getElementById('adm-comp-target').value) || 8000,
        punctualityGraceMin: Number(document.getElementById('adm-grace-min').value),
        monthlyBudgetCapThb: Number(document.getElementById('adm-budget-cap').value),
        defaultMonthlyTarget: Number(document.getElementById('adm-monthly-target').value),
        curriculumDifficultyPreset: document.getElementById('adm-curriculum-preset').value,
        mathInstructionLang: document.getElementById('adm-math-lang').value,
        mathLevelOffset: Number(document.getElementById('adm-math-offset').value) || 0,
        mathProblemsPerGame: Number(document.getElementById('adm-math-per-game').value) || 0,
        mathShowThaiNumerals: document.getElementById('adm-math-thai-numerals').checked,
        mathAutoLevel: document.getElementById('adm-math-auto-level').checked,
        teacherThaiRatioPct: Number(document.getElementById('adm-thai-ratio').value),
        pronunciationStrictness: document.getElementById('adm-pron-strictness').value,
        warmupTalkStyle: document.getElementById('adm-warmup-style').value,
        victoryScreenSec: Number(document.getElementById('adm-victory-sec').value),
        showStudentBoardControls: document.getElementById('adm-show-board-controls').checked,
        autoLevelUp: document.getElementById('adm-auto-level-up').checked,
        studentScheduleMode: sMode,
        allowStudentBooking: sMode !== 'parent_only',
        autoFallbackOnBudget: document.getElementById('adm-auto-fallback').checked,
        parentAuthDefaultMethod: document.getElementById('adm-auth-default') ? document.getElementById('adm-auth-default').value : 'pin',
        parentAuthPinEnabled: document.getElementById('adm-auth-pin') ? document.getElementById('adm-auth-pin').checked : true,
        parentAuthSsoEnabled: document.getElementById('adm-auth-sso') ? document.getElementById('adm-auth-sso').checked : true,
        parentAuthPasskeyEnabled: document.getElementById('adm-auth-passkey') ? document.getElementById('adm-auth-passkey').checked : true,
        parentQuickChildPreviewEnabled: document.getElementById('adm-auth-preview') ? document.getElementById('adm-auth-preview').checked : true
      };
      const sk = document.getElementById('adm-simli-key').value.trim();
      const gk = document.getElementById('adm-gemini-key').value.trim();
      if (sk) patch.simliApiKey = sk;
      if (gk) patch.geminiApiKeyOverride = gk;
      const saved = await api('/api/admin/settings', { method: 'PATCH', body: JSON.stringify(patch) });
      if (session && saved && saved.settings) session.settings = saved.settings;
      document.getElementById('adm-simli-key').value = '';
      document.getElementById('adm-gemini-key').value = '';
      toast('💾 บันทึกการตั้งค่าระบบเรียบร้อย!');
      await refreshPortalData();
      loadAdminTab();
    };

    document.getElementById('btn-notify-quota').onclick = async () => {
      await api('/api/quota-report?notify=1');
      toast('📲 ส่งรายงานสรุปเข้า Telegram แล้วค่ะ!');
    };

    document.getElementById('btn-run-benchmark').onclick = async (e) => {
      const btn = e.target;
      btn.disabled = true;
      btn.textContent = '⏳ กำลังทดสอบ...';
      try {
        const r = await api('/api/admin/benchmark', { method: 'POST' });
        const box = document.getElementById('adm-benchmark-results');
        box.innerHTML = r.results.map((x) => `
          <div class="booking-item">
            <div>
              <b>${esc(x.mode)}</b>
              <div class="muted text-xs">${x.error ? `❌ ${esc(x.error)}` : `สมอง ${(x.brainMs / 1000).toFixed(2)}s + เสียง ${(x.ttsMs / 1000).toFixed(2)}s`}</div>
            </div>
            ${x.error ? '' : `<span class="status-chip completed">${(x.totalMs / 1000).toFixed(2)}s · ฿${x.costThb}</span>`}
          </div>
        `).join('');
        toast('⚡ ทดสอบความเร็วเสร็จแล้วค่ะ!');
      } catch (err) { toast(err.message); }
      finally { btn.disabled = false; btn.textContent = '▶ ทดสอบความเร็วตอนนี้'; }
    };

    document.getElementById('form-admin-create-family').onsubmit = async (e) => {
      e.preventDefault();
      try {
        const r = await api('/api/admin/families', {
          method: 'POST',
          body: JSON.stringify({
            familyName: document.getElementById('adm-fam-name').value.trim(),
            parentName: document.getElementById('adm-par-name').value.trim(),
            parentEmail: document.getElementById('adm-par-email').value.trim(),
            parentPassword: document.getElementById('adm-par-pass').value
          })
        });
        toast(`✅ สร้างบ้าน "${r.family.name}" เรียบร้อย! รหัส: ${r.family.family_code}`);
        e.target.reset();
        loadAdminTab();
      } catch (err) { toast(err.message); }
    };
  }

  function renderBenchmark(rows, recent = []) {
    const box = document.getElementById('adm-benchmark-results');
    if (!box) return;
    if (!rows || !rows.length) {
      box.innerHTML = '<p class="muted text-sm">ยังไม่มีสถิติ</p>';
    } else {
      box.innerHTML = rows.map((r) => `
        <div class="booking-item">
          <div>
            <b>${esc(r.engine_mode)}</b> <span class="muted text-xs">(${esc(r.brain_provider)} + ${esc(r.tts_provider)})</span>
            <div class="muted text-xs">${r.turns} เทิร์น · 🪙 ${fmtTokCompact(r.input_tokens)} in / ${fmtTokCompact(r.output_tokens)} out</div>
          </div>
          <span class="status-chip">฿${Number(r.total_cost_thb || 0).toFixed(2)}</span>
        </div>
      `).join('');
    }
    const recBox = document.getElementById('adm-recent-telemetry');
    if (recBox) {
      const liveRows = (recent || []).filter((x) => String(x.brain_provider || '').startsWith('gemini-live') || (Number(x.input_tokens) > 0)).slice(0, 5);
      recBox.innerHTML = liveRows.length ? liveRows.map((x) => `
        <div class="booking-item">
          <div class="text-xs"><b>${esc(x.brain_provider)}</b> · 🪙 ${fmtTokCompact(x.input_tokens)} in / ${fmtTokCompact(x.output_tokens)} out</div>
          <span class="status-chip completed">฿${Number(x.cost_thb || 0).toFixed(3)}</span>
        </div>
      `).join('') : '';
    }
  }

  // ==================== BOOT & GATE RESET ====================
  function resetGateState() {
    clearParentPinKeyListener();
    pickedStudent = null;
    pinBuffer = '';
    pinSubmitting = false;
    drawPinDots();
    showGatePanel('student');
    ['pin-error'].forEach((id) => { const el = document.getElementById(id); if (el) el.textContent = ''; });
    const prevBar = document.getElementById('parent-preview-bar');
    if (prevBar) { prevBar.innerHTML = ''; prevBar.classList.add('hidden'); }
    ['portal-calendar-root', 'portal-students-list', 'portal-upcoming-list', 'portal-past-list', 'stu-courses-grid', 'next-class-content'].forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.innerHTML = '';
    });
  }

  async function bootSession() {
    const me = await api('/api/auth/me');
    session = me;
    if (!me.authenticated) {
      resetGateState();
      showView('view-gate');
      // Auto-load remembered family (or default primary home) so kids go straight to tapping their avatar!
      let savedCode = '';
      let isManual = false;
      try {
        savedCode = localStorage.getItem(LS_FAMILY_CODE) || '';
        isManual = localStorage.getItem(LS_MANUAL_FAMILY) === '1';
      } catch (_) {}
      const targetCode = savedCode || (!isManual ? 'VIP-HOME01' : '');
      if (targetCode) {
        await loadFamilyByCode(targetCode, { silent: true });
      }
      return;
    }
    if (me.role === 'student') await loadStudentLobby();
    else await loadPortal();
  }

  // ==================== STANDALONE PWA (IPAD & TABLET) ====================
  let deferredInstallPrompt = null;

  function isStandalonePwa() {
    try {
      return Boolean(
        window.navigator.standalone === true ||
        (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches)
      );
    } catch (_) {
      return false;
    }
  }

  function registerBrightSpeakSw() {
    if (!('serviceWorker' in navigator)) return;
    const base = apiBase();
    const swUrl = `${base}/sw.js`;
    const scope = `${base}/`;
    navigator.serviceWorker.register(swUrl, { scope })
      .then((reg) => {
        reg.update().catch(() => {});
      })
      .catch((err) => {
        console.warn('[BrightSpeak PWA] SW registration skipped:', err && err.message ? err.message : err);
      });
  }

  function initPwaInstall() {
    const btn = document.getElementById('btn-gate-pwa-install');
    const modal = document.getElementById('modal-pwa-install');
    const nativeWrap = document.getElementById('pwa-native-install-wrap');
    const nativeBtn = document.getElementById('btn-pwa-native-prompt');
    if (!btn || !modal) return;

    const standalone = isStandalonePwa();
    if (standalone) {
      document.documentElement.classList.add('is-standalone-pwa');
      btn.classList.add('hidden');
      return;
    }

    const ua = navigator.userAgent || '';
    const isIpadOrIos = /iPad|iPhone|iPod/i.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    btn.textContent = isIpadOrIos ? '📲 ติดตั้งบน iPad' : '📲 ติดตั้งเป็นแอป';
    btn.classList.remove('hidden');

    btn.addEventListener('click', () => {
      if (nativeWrap) nativeWrap.classList.toggle('hidden', !deferredInstallPrompt);
      modal.classList.remove('hidden');
    });

    window.addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault();
      deferredInstallPrompt = e;
      if (nativeWrap) nativeWrap.classList.remove('hidden');
    });

    if (nativeBtn) {
      nativeBtn.addEventListener('click', async () => {
        if (!deferredInstallPrompt) return;
        deferredInstallPrompt.prompt();
        const choice = await deferredInstallPrompt.userChoice.catch(() => null);
        deferredInstallPrompt = null;
        if (nativeWrap) nativeWrap.classList.add('hidden');
        if (choice && choice.outcome === 'accepted') {
          modal.classList.add('hidden');
          btn.classList.add('hidden');
          toast('🎉 ติดตั้งแอป BrightSpeak เรียบร้อยแล้วค่ะ!');
        }
      });
    }

    window.addEventListener('appinstalled', () => {
      deferredInstallPrompt = null;
      btn.classList.add('hidden');
      modal.classList.add('hidden');
    });
  }

  async function init() {
    registerBrightSpeakSw();
    initPwaInstall();
    bindGate();
    bindGlobalModals();
    try {
      catalog = await api('/api/catalog');
      await bootSession();
    } catch (e) {
      showView('view-gate');
      toast(`Startup note: ${e.message}`);
    }
  }

  document.addEventListener('DOMContentLoaded', init);
  return { toast, bootSession };
})();
