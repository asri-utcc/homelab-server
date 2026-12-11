'use strict';

window.BrightSpeakApp = (function () {
  let catalog = { teachers: [], scenes: [], games: [] };
  let session = null;
  let pickedFamily = null;
  let pickedStudent = null;
  let pinBuffer = '';
  let pinSubmitting = false;

  function apiBase() {
    return window.location.pathname.startsWith('/brightspeak') ? '/brightspeak' : '';
  }

  async function api(path, opts = {}) {
    const res = await fetch(`${apiBase()}${path}`, {
      credentials: 'same-origin',
      cache: 'no-store',
      headers: { 'content-type': 'application/json', ...(opts.headers || {}) },
      ...opts
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
    return data;
  }

  function toast(msg) {
    const root = document.getElementById('toast-root');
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

  function fmtBkk(iso) {
    if (!iso) return '-';
    try {
      return new Date(iso).toLocaleString('th-TH', {
        weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Bangkok'
      });
    } catch (_) { return iso; }
  }

  function fmtBkkDateKey(isoOrMs) {
    const ms = typeof isoOrMs === 'number' ? isoOrMs : Date.parse(isoOrMs);
    if (!Number.isFinite(ms)) return '';
    const d = new Date(ms + 7 * 3600 * 1000); // Asia/Bangkok UTC+7
    return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
  }

  function fmtBkkTime(iso) {
    if (!iso) return '';
    try {
      return new Date(iso).toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Asia/Bangkok' });
    } catch (_) { return ''; }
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

  function renderCostChipHtml(b) {
    if (!b || (b.status !== 'completed' && b.status !== 'in_progress')) return '';
    const cost = Number(b.apiCostThb) || 0;
    if (b.hasExactMeter) {
      return `<span class="cost-pill" title="ค่าใช้จ่าย Gemini API จริงของคาบนี้ (${fmtTokCompact(b.apiTotalTokens)} tok)">💰 ฿${cost.toFixed(2)}</span>`;
    }
    if (b.apiEngineMode === 'gateway-hydrogen') {
      return '<span class="cost-pill free">฿0.00 (ฟรี)</span>';
    }
    return '';
  }

  function bkkDateTimeToIso(dateKey, hhmm) {
    const [y, m, d] = String(dateKey).split('-').map(Number);
    const [hh, mm] = String(hhmm || '17:30').split(':').map(Number);
    const utcMs = Date.UTC(y, (m || 1) - 1, d || 1, hh || 17, mm || 0, 0) - 7 * 3600 * 1000;
    return new Date(utcMs).toISOString();
  }

  const THAI_MONTHS = ['มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน', 'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม'];
  const THAI_DOW = ['อา', 'จ', 'อ', 'พ', 'พฤ', 'ศ', 'ส'];
  const QUICK_SLOTS = ['09:00', '10:00', '11:00', '14:00', '15:30', '16:00', '16:30', '17:00', '17:30', '18:00', '18:30', '19:00', '19:30', '20:00'];

  const calendarStates = {};

  function computeMonthAttendanceStats(year, monthIdx, dayMap, todayKey) {
    const daysInMonth = new Date(Date.UTC(year, monthIdx + 1, 0)).getUTCDate();
    const todayParts = todayKey.split('-').map(Number);
    const isCurrentMonth = todayParts[0] === year && (todayParts[1] - 1) === monthIdx;
    const isPastMonth = year < todayParts[0] || (year === todayParts[0] && monthIdx < (todayParts[1] - 1));
    const maxEvalDay = isPastMonth ? daysInMonth : (isCurrentMonth ? todayParts[2] : 0);

    let attendedDays = 0;
    let completedClasses = 0;
    let upcomingClasses = 0;
    let missedClasses = 0;
    let maxStudyStreak = 0;
    let curStudyStreak = 0;
    let maxRestGap = 0;
    let curRestGap = 0;
    let trailingRestDays = 0;

    for (let d = 1; d <= daysInMonth; d += 1) {
      const key = `${year}-${String(monthIdx + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      const list = (dayMap.get(key) || []).filter((b) => b.status !== 'cancelled');
      const doneCount = list.filter((b) => b.status === 'completed').length;
      const bookCount = list.filter((b) => b.status === 'booked' || b.status === 'in_progress').length;
      const missCount = list.filter((b) => b.status === 'missed').length;
      completedClasses += doneCount;
      upcomingClasses += bookCount;
      missedClasses += missCount;

      if (d <= maxEvalDay) {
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

    if (maxEvalDay > 0) {
      for (let d = maxEvalDay; d >= 1; d -= 1) {
        const key = `${year}-${String(monthIdx + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
        const list = dayMap.get(key) || [];
        if (list.some((b) => b.status === 'completed')) break;
        trailingRestDays += 1;
      }
    }

    return {
      daysInMonth,
      maxEvalDay,
      attendedDays,
      completedClasses,
      upcomingClasses,
      missedClasses,
      maxStudyStreak,
      curStudyStreak,
      maxRestGap,
      trailingRestDays
    };
  }

  /**
   * Reusable Interactive Monthly Booking Calendar + Attendance & Gap Insights!
   * Click any date -> picks that date -> tap time slot chip -> instant booking!
   */
  function renderBookingCalendar({ rootId, studentId, studentLabel = '', bookings = [], isParent = false, onChanged = () => {}, onEnterClass = null }) {
    const root = document.getElementById(rootId);
    if (!root) return;

    const todayKey = fmtBkkDateKey(Date.now());
    const [tY, tM] = todayKey.split('-').map(Number);

    if (!calendarStates[rootId]) {
      calendarStates[rootId] = {
        year: tY,
        month: tM - 1,
        selectedDate: todayKey,
        selectedTime: '17:30',
        selectedDuration: 15,
        selectedTeacherId: ''
      };
    }
    const st = calendarStates[rootId];

    // Filter bookings for this student (ignore cancelled for calendar clutter)
    const stuBookings = (bookings || []).filter((b) => (!studentId || b.studentId === studentId) && b.status !== 'cancelled');
    const dayMap = new Map();
    for (const b of stuBookings) {
      const dk = fmtBkkDateKey(b.scheduledStartIso);
      if (!dk) continue;
      if (!dayMap.has(dk)) dayMap.set(dk, []);
      dayMap.get(dk).push(b);
    }

    const stats = computeMonthAttendanceStats(st.year, st.month, dayMap, todayKey);
    const firstDow = new Date(Date.UTC(st.year, st.month, 1)).getUTCDay();
    const daysInMonth = stats.daysInMonth;

    const selBookings = (dayMap.get(st.selectedDate) || []).slice().sort((a, b) => {
      const aActive = a.status === 'booked' || a.status === 'in_progress';
      const bActive = b.status === 'booked' || b.status === 'in_progress';
      if (aActive !== bActive) return aActive ? -1 : 1;
      return aActive
        ? Date.parse(a.scheduledStartIso) - Date.parse(b.scheduledStartIso)
        : Date.parse(b.scheduledStartIso) - Date.parse(a.scheduledStartIso);
    });
    const selParts = st.selectedDate.split('-').map(Number);
    const selDatePretty = `${selParts[2]} ${THAI_MONTHS[(selParts[1] || 1) - 1]} ${selParts[0] + 543}`;
    const isSelToday = st.selectedDate === todayKey;
    const isSelPast = st.selectedDate < todayKey;

    const teacherOpts = `<option value="">🎲 สุ่มครูอัตโนมัติ (ก่อนเรียน 1 ชม.)</option>` +
      (catalog.teachers || []).map((t) => `<option value="${t.id}" ${st.selectedTeacherId === t.id ? 'selected' : ''}>${t.name} (${t.roleTitle})</option>`).join('');

    const cellsHtml = [];
    for (let pad = 0; pad < firstDow; pad += 1) {
      cellsHtml.push('<div class="cal-cell empty"></div>');
    }
    for (let d = 1; d <= daysInMonth; d += 1) {
      const dk = `${st.year}-${String(st.month + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      const list = dayMap.get(dk) || [];
      const doneList = list.filter((b) => b.status === 'completed');
      const upList = list.filter((b) => b.status === 'booked' || b.status === 'in_progress');
      const missList = list.filter((b) => b.status === 'missed');
      const isToday = dk === todayKey;
      const isSel = dk === st.selectedDate;
      const isPast = dk < todayKey;
      const isRest = isPast && !doneList.length && !upList.length && !missList.length;

      // Check consecutive study day with previous day for streak highlight
      const prevKey = d > 1 ? `${st.year}-${String(st.month + 1).padStart(2, '0')}-${String(d - 1).padStart(2, '0')}` : '';
      const prevDone = prevKey && (dayMap.get(prevKey) || []).some((b) => b.status === 'completed');
      const isStreakDay = doneList.length > 0 && prevDone;

      const cls = [
        'cal-cell',
        doneList.length ? 'has-done' : '',
        upList.length ? 'has-booked' : '',
        missList.length && !doneList.length && !upList.length ? 'has-missed' : '',
        isRest ? 'is-rest' : '',
        isStreakDay ? 'is-streak' : '',
        isToday ? 'is-today' : '',
        isSel ? 'is-selected' : ''
      ].filter(Boolean).join(' ');

      const pills = [];
      if (doneList.length) {
        const starsSum = doneList.reduce((acc, x) => acc + (Number(x.starsEarned) || 0), 0);
        pills.push(`<span class="cal-pill done">${isStreakDay ? '🔥' : '✓'} ${doneList.length > 1 ? `${doneList.length} คาบ` : (starsSum ? `⭐${starsSum}` : 'เรียนแล้ว')}</span>`);
      }
      if (upList.length) {
        pills.push(`<span class="cal-pill booked">🕒 ${fmtBkkTime(upList[0].scheduledStartIso)}${upList.length > 1 ? ` +${upList.length - 1}` : ''}</span>`);
      }
      if (missList.length && !doneList.length) {
        pills.push(`<span class="cal-pill missed">⏰ พลาด</span>`);
      }
      if (isRest) {
        pills.push('<span class="cal-rest-dot">พัก</span>');
      }

      cellsHtml.push(`
        <button type="button" class="${cls}" data-cal-date="${dk}">
          <span class="cal-day-num">${d}${isToday ? '<small class="cal-today-tag">วันนี้</small>' : ''}</span>
          <div class="cal-cell-pills">${pills.join('')}</div>
        </button>
      `);
    }

    const restStatText = stats.attendedDays === 0
      ? (stats.maxEvalDay > 0 ? `ยังไม่เริ่ม (${stats.maxEvalDay} วัน)` : 'เดือนหน้า')
      : stats.maxRestGap > 0
        ? `หยุดยาวสุด ${stats.maxRestGap} วัน`
        : 'ไม่เคยหยุดเลย! 🌟';

    root.innerHTML = `
      <div class="cal-shell">
        <div class="cal-stats-strip">
          <div class="cal-stat-card done">
            <div class="cal-stat-val">✅ ${stats.attendedDays} วัน</div>
            <div class="cal-stat-lbl">เรียนแล้วเดือนนี้ (${stats.completedClasses} คาบ)</div>
          </div>
          <div class="cal-stat-card booked">
            <div class="cal-stat-val">📅 ${stats.upcomingClasses} คาบ</div>
            <div class="cal-stat-lbl">คิวที่จองล่วงหน้า</div>
          </div>
          <div class="cal-stat-card streak">
            <div class="cal-stat-val">🔥 ${stats.maxStudyStreak} วันติด</div>
            <div class="cal-stat-lbl">เรียนต่อเนื่องสูงสุด (ตอนนี้ ${stats.curStudyStreak} วัน)</div>
          </div>
          <div class="cal-stat-card rest">
            <div class="cal-stat-val">💤 ${restStatText}</div>
            <div class="cal-stat-lbl">${stats.trailingRestDays > 1 && stats.attendedDays > 0 ? `พักมาแล้ว ${stats.trailingRestDays} วันล่าสุด` : (stats.missedClasses ? `พลาดนัด ${stats.missedClasses} คาบ` : 'ดูช่วงหยุดพักในเดือนนี้')}</div>
          </div>
        </div>

        <div class="cal-workspace">
          <div class="cal-month-pane">
            <div class="cal-nav-bar">
              <div class="cal-nav-group">
                <button type="button" class="btn btn-ghost btn-sm" data-cal-nav="-1">◀ เดือนก่อน</button>
              </div>
              <div class="cal-month-title">${THAI_MONTHS[st.month]} ${st.year + 543}${studentLabel ? ` · <small>${studentLabel}</small>` : ''}</div>
              <div class="cal-nav-group">
                <button type="button" class="btn btn-ghost btn-sm" data-cal-today="1">วันนี้</button>
                <button type="button" class="btn btn-ghost btn-sm" data-cal-nav="1">เดือนถัดไป ▶</button>
              </div>
            </div>
            <div class="cal-dow-row">${THAI_DOW.map((d) => `<div>${d}</div>`).join('')}</div>
            <div class="cal-grid">${cellsHtml.join('')}</div>
            <div class="cal-legend">
              <span><i class="dot done"></i> เรียนแล้ว (🔥 ติดกัน)</span>
              <span><i class="dot booked"></i> จองเวลาไว้</span>
              <span><i class="dot rest"></i> วันหยุดพัก</span>
              <span><i class="dot missed"></i> พลาดนัด</span>
            </div>
          </div>

          <div class="cal-drawer-pane">
            <div class="cal-drawer-head">
              <div>
                <div class="cal-drawer-kicker">${isSelToday ? '✨ วันนี้ (TODAY)' : isSelPast ? '📜 ย้อนหลัง' : '📌 เลือกเวลาจองคิว'}</div>
                <h4 class="cal-drawer-date">📅 ${selDatePretty}</h4>
              </div>
              ${isSelToday ? `<button type="button" class="btn btn-gold btn-xs" data-cal-book-now="1">⚡ จองเรียนตอนนี้เลย</button>` : ''}
            </div>

            ${selBookings.length ? `
              <div class="cal-day-existing">
                <div class="cal-subhead">คิวเรียนในวันนี้ (${selBookings.length} คาบ):</div>
                ${selBookings.map((b) => `
                  <div class="cal-existing-item ${b.status}">
                    <div>
                      <b>🕒 ${fmtBkkTime(b.scheduledStartIso)}</b> (${b.actualDurationSec ? fmtDurShort(b.actualDurationSec) : `${b.durationMin} นาที`})
                      <div class="muted text-xs">👩‍🏫 ${b.teacherName}${b.starsEarned ? ` · ⭐${b.starsEarned}` : ''}</div>
                    </div>
                    <div class="row gap-xs center">
                      ${renderCostChipHtml(b)}
                      ${b.canJoin && onEnterClass ? `<button type="button" class="btn btn-primary btn-xs" data-cal-enter="${b.id}">▶ เข้าเรียน</button>` : ''}
                      ${isParent && (b.status === 'missed' || (b.status === 'booked' && !b.canJoin)) ? `<button type="button" class="btn btn-gold btn-xs" data-cal-unlock="${b.id}">🎟️ เปิดเลย</button>` : ''}
                      ${b.status === 'booked' ? `<button type="button" class="btn btn-ghost btn-xs" data-cal-cancel="${b.id}" title="ยกเลิกคิวนี้">✕</button>` : `<span class="status-chip ${b.status}">${b.status === 'completed' ? 'เรียนแล้ว' : b.status}</span>`}
                    </div>
                  </div>
                `).join('')}
              </div>
            ` : `<div class="cal-empty-day">ยังไม่มีคิวเรียนในวันที่ ${selParts[2]} — กดเลือกเวลาด้านล่างเพื่อจองได้เลย!</div>`}

            ${(!isSelPast || isParent) ? `
              <div class="cal-book-box">
                <div class="cal-subhead">⏰ เลือกเวลาเรียน (แตะปุ่มเวลาได้เลย):</div>
                <div class="cal-slot-grid">
                  ${QUICK_SLOTS.map((tm) => `<button type="button" class="cal-slot-btn ${st.selectedTime === tm ? 'active' : ''}" data-cal-slot="${tm}">${tm}</button>`).join('')}
                </div>
                <div class="grid-2 gap-xs mt-xs">
                  <label class="lbl text-xs">หรือพิมพ์เวลาเอง
                    <input type="time" class="inp inp-sm" data-cal-custom-time="1" value="${st.selectedTime}" />
                  </label>
                  <label class="lbl text-xs">ระยะเวลาคาบ
                    <select class="inp inp-sm" data-cal-dur="1">
                      <option value="10" ${st.selectedDuration === 10 ? 'selected' : ''}>10 นาที</option>
                      <option value="15" ${st.selectedDuration === 15 ? 'selected' : ''}>15 นาที (แนะนำ)</option>
                      <option value="20" ${st.selectedDuration === 20 ? 'selected' : ''}>20 นาที</option>
                    </select>
                  </label>
                </div>
                <label class="lbl text-xs mt-xs">เลือกคุณครู
                  <select class="inp inp-sm" data-cal-teacher="1">${teacherOpts}</select>
                </label>
                <button type="button" class="btn btn-gold mt-sm" style="width:100%" data-cal-submit="1">
                  📌 ยืนยันจองวันที่ ${selParts[2]} ${THAI_MONTHS[(selParts[1] || 1) - 1]} เวลา ${st.selectedTime} น.
                </button>
              </div>
            ` : `<div class="muted text-xs mt-sm">วันที่ผ่านมาแล้ว (ผู้ปกครองสามารถจองชดเชยได้ในหน้าผู้ปกครองค่ะ)</div>`}
          </div>
        </div>
      </div>
    `;

    // Wire calendar events
    root.querySelectorAll('[data-cal-nav]').forEach((btn) => {
      btn.onclick = () => {
        const delta = Number(btn.dataset.calNav) || 0;
        const nextDate = new Date(Date.UTC(st.year, st.month + delta, 1));
        st.year = nextDate.getUTCFullYear();
        st.month = nextDate.getUTCMonth();
        st.selectedDate = `${st.year}-${String(st.month + 1).padStart(2, '0')}-01`;
        renderBookingCalendar({ rootId, studentId, studentLabel, bookings, isParent, onChanged, onEnterClass });
      };
    });
    const todayBtn = root.querySelector('[data-cal-today]');
    if (todayBtn) {
      todayBtn.onclick = () => {
        st.year = tY;
        st.month = tM - 1;
        st.selectedDate = todayKey;
        renderBookingCalendar({ rootId, studentId, studentLabel, bookings, isParent, onChanged, onEnterClass });
      };
    }
    root.querySelectorAll('[data-cal-date]').forEach((cell) => {
      cell.onclick = () => {
        st.selectedDate = cell.dataset.calDate;
        renderBookingCalendar({ rootId, studentId, studentLabel, bookings, isParent, onChanged, onEnterClass });
      };
    });
    root.querySelectorAll('[data-cal-slot]').forEach((slotBtn) => {
      slotBtn.onclick = () => {
        st.selectedTime = slotBtn.dataset.calSlot;
        renderBookingCalendar({ rootId, studentId, studentLabel, bookings, isParent, onChanged, onEnterClass });
      };
    });
    const customTime = root.querySelector('[data-cal-custom-time]');
    if (customTime) {
      customTime.onchange = () => {
        if (customTime.value) {
          st.selectedTime = customTime.value;
          const sub = root.querySelector('[data-cal-submit]');
          if (sub) sub.textContent = `📌 ยืนยันจองวันที่ ${selParts[2]} ${THAI_MONTHS[(selParts[1] || 1) - 1]} เวลา ${st.selectedTime} น.`;
        }
      };
    }
    const durSel = root.querySelector('[data-cal-dur]');
    if (durSel) durSel.onchange = () => { st.selectedDuration = Number(durSel.value) || 15; };
    const tSel = root.querySelector('[data-cal-teacher]');
    if (tSel) tSel.onchange = () => { st.selectedTeacherId = tSel.value || ''; };

    const doBook = async (iso) => {
      try {
        await api('/api/bookings', {
          method: 'POST',
          body: JSON.stringify({
            studentId: isParent ? studentId : undefined,
            scheduledStartIso: iso,
            durationMin: st.selectedDuration || 15,
            teacherId: st.selectedTeacherId || null
          })
        });
        toast(`✅ จองคลาสวันที่ ${selParts[2]} เรียบร้อยแล้วค่ะ!`);
        await onChanged();
      } catch (e) {
        toast(`❌ ${e.message}`);
      }
    };

    const submitBtn = root.querySelector('[data-cal-submit]');
    if (submitBtn) {
      submitBtn.onclick = () => doBook(bkkDateTimeToIso(st.selectedDate, st.selectedTime));
    }
    const nowBtn = root.querySelector('[data-cal-book-now]');
    if (nowBtn) {
      nowBtn.onclick = () => doBook(new Date(Date.now() + 90 * 1000).toISOString());
    }
    root.querySelectorAll('[data-cal-cancel]').forEach((b) => {
      b.onclick = async () => {
        if (!confirm('ยกเลิกคิวเรียนนี้ใช่ไหมคะ?')) return;
        try {
          await api(`/api/bookings/${b.dataset.calCancel}`, { method: 'DELETE' });
          toast('ยกเลิกคิวเรียนแล้วค่ะ');
          await onChanged();
        } catch (e) { toast(`❌ ${e.message}`); }
      };
    });
    root.querySelectorAll('[data-cal-unlock]').forEach((b) => {
      b.onclick = async () => {
        try {
          await api(`/api/bookings/${b.dataset.calUnlock}/unlock`, { method: 'POST' });
          toast('🎟️ ปลดล็อกเปิดห้องเรียนพิเศษให้แล้ว! เข้าเรียนได้ทันทีค่ะ');
          await onChanged();
        } catch (e) { toast(`❌ ${e.message}`); }
      };
    });
    root.querySelectorAll('[data-cal-enter]').forEach((b) => {
      b.onclick = () => {
        if (typeof onEnterClass === 'function') onEnterClass(b.dataset.calEnter);
      };
    });
  }

  function defaultFutureDatetimeLocal(hoursAhead = 2) {
    const d = new Date(Date.now() + hoursAhead * 3600 * 1000);
    const pad = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }

  function populateTeacherSelect(selId) {
    const sel = document.getElementById(selId);
    if (!sel) return;
    sel.innerHTML = '<option value="">🎲 สุ่มคุณครูอัตโนมัติ (Random 1 ชม. ก่อนเรียน)</option>';
    catalog.teachers.forEach((t) => {
      const o = document.createElement('option');
      o.value = t.id;
      o.textContent = `${t.name} (${t.gender === 'male' ? 'ชาย' : 'หญิง'} ${t.age} ปี · ${t.roleTitle})`;
      sel.appendChild(o);
    });
  }

  // ==================== GATE / AUTH ====================
  function bindGate() {
    document.querySelectorAll('.gate-tab').forEach((btn) => {
      btn.onclick = () => {
        document.querySelectorAll('.gate-tab').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        const target = btn.dataset.gate;
        ['student', 'parent', 'register'].forEach((g) => {
          document.getElementById(`gate-${g}`).classList.toggle('hidden', g !== target);
        });
      };
    });

    document.getElementById('btn-load-family').onclick = async () => {
      const code = document.getElementById('input-family-code').value.trim();
      if (!code) return toast('กรุณาใส่รหัสครอบครัวค่ะ');
      try {
        const r = await api('/api/auth/family-code', { method: 'POST', body: JSON.stringify({ familyCode: code }) });
        pickedFamily = r.family;
        document.getElementById('family-code-step').classList.add('hidden');
        document.getElementById('student-picker-step').classList.remove('hidden');
        document.getElementById('picked-family-badge').textContent = `${r.family.family_code} · ${r.family.plan_label}`;
        document.getElementById('picked-family-name').textContent = r.family.name;
        const grid = document.getElementById('student-avatar-grid');
        grid.innerHTML = '';
        if (!r.students.length) {
          grid.innerHTML = '<p class="muted">ยังไม่มีโปรไฟล์น้องในบ้านนี้ ให้ผู้ปกครองเพิ่มในหน้า Parent Login ก่อนนะคะ</p>';
        }
        r.students.forEach((s) => {
          const card = document.createElement('div');
          card.className = 'avatar-card';
          card.innerHTML = `<div class="emo">${s.avatar_emoji}</div><div class="nm">${s.nickname}</div><div class="meta">${s.name} · Lv.${s.level} · ⭐${s.total_stars}</div>`;
          card.onclick = () => {
            pickedStudent = s;
            pinBuffer = '';
            pinSubmitting = false;
            drawPinDots();
            document.getElementById('pin-student-title').textContent = `${s.avatar_emoji} รหัสลับ 4 หลักของ ${s.nickname}`;
            document.getElementById('pin-error').textContent = '';
            const stEl = document.getElementById('pin-status');
            if (stEl) stEl.textContent = '';
            document.getElementById('student-picker-step').classList.add('hidden');
            document.getElementById('student-pin-step').classList.remove('hidden');
          };
          grid.appendChild(card);
        });
      } catch (e) {
        toast(e.message);
      }
    };

    document.getElementById('btn-change-family').onclick = () => {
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
        if (stEl) stEl.textContent = '⏳ กำลังเข้าสู่ห้องเรียน VIP...';
        const pinToSend = pinBuffer;
        try {
          const r = await api('/api/auth/student-pin', {
            method: 'POST',
            body: JSON.stringify({ studentId: pickedStudent.id, pin: pinToSend })
          });
          pinBuffer = '';
          drawPinDots();
          if (stEl) stEl.textContent = '';
          // Use returned session immediately (zero race with second /api/auth/me fetch on iPad Safari!)
          if (r && r.authenticated && r.student) {
            session = r;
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
      e.preventDefault(); // Prevents iPad double-tap zoom & 300ms delay when tapping 1-1-1-1 rapidly!
      lastPinTouchTs = Date.now();
      handlePinInput(btn);
    }, { passive: false });
    pinPadEl.addEventListener('click', (e) => {
      if (Date.now() - lastPinTouchTs < 500) return; // Ignore synthetic click right after touchend
      const btn = e.target.closest('button');
      if (btn) handlePinInput(btn);
    });

    document.getElementById('form-parent-login').onsubmit = async (e) => {
      e.preventDefault();
      document.getElementById('login-error').textContent = '';
      try {
        await api('/api/auth/login', {
          method: 'POST',
          body: JSON.stringify({
            email: document.getElementById('login-email').value.trim(),
            password: document.getElementById('login-password').value
          })
        });
        await bootSession();
      } catch (err) {
        document.getElementById('login-error').textContent = err.message;
      }
    };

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

  // ==================== STUDENT VIP LOBBY ====================
  async function loadStudentLobby() {
    showView('view-student-lobby');
    const stu = session.student;
    document.getElementById('stu-stars').textContent = String(stu.totalStars);
    document.getElementById('stu-streak').textContent = String(stu.streakDays);
    document.getElementById('stu-level').textContent = String(stu.level);
    document.getElementById('stu-avatar').textContent = stu.avatarEmoji;
    document.getElementById('stu-welcome').textContent = `Hi ${stu.nickname}! Ready for VIP English?`;
    document.getElementById('stu-plan-label').textContent = (session.family && session.family.plan_label) || 'VIP 1-on-1 Academy Pass';
    document.getElementById('stu-placement-note').textContent = stu.placementDone
      ? `Last class: ${stu.lastLessonSummary || 'Great progress! Keep shining!'}`
      : '✨ คาบแรกของคุณคือ "Fun Placement Class" วัดระดับความเก่งแบบสนุกๆ ค่ะ!';

    const [bkRes, qRes, memRes] = await Promise.all([
      api('/api/bookings'),
      api('/api/quota-report'),
      api(`/api/students/${stu.id}/memories`)
    ]);

    // Monthly Quota Banner
    const myQ = (qRes.report || []).find((r) => r.studentId === stu.id);
    const qb = document.getElementById('stu-quota-banner');
    if (myQ) {
      qb.className = `quota-banner ${myQ.status}`;
      qb.textContent = myQ.alertText;
    }

    // Next Booked Class Hero
    const bookings = bkRes.bookings || [];
    const activeBk = bookings.find((b) => b.status === 'booked' || b.status === 'in_progress');
    const nextBox = document.getElementById('next-class-content');
    if (!activeBk) {
      nextBox.innerHTML = `
        <div class="stack gap-sm mt-sm">
          <div class="muted text-sm">ยังไม่ได้จองเวลาเรียนถัดไป — แตะเลือกวันที่และเวลาบนปฏิทินด้านล่าง หรือเริ่มเรียนทันทีได้เลยค่ะ</div>
          <div>
            <button type="button" id="btn-hero-book-now" class="btn btn-gold">⚡ จองเรียนตอนนี้เลย (เข้าห้องทันที)</button>
          </div>
        </div>
      `;
      const heroNow = document.getElementById('btn-hero-book-now');
      if (heroNow) {
        heroNow.onclick = async () => {
          try {
            await api('/api/bookings', {
              method: 'POST',
              body: JSON.stringify({ scheduledStartIso: new Date(Date.now() + 90 * 1000).toISOString(), durationMin: 15 })
            });
            toast('✅ จองคลาสตอนนี้เรียบร้อย! กดเข้าห้องเรียนสดได้เลยค่ะ');
            loadStudentLobby();
          } catch (e) { toast(`❌ ${e.message}`); }
        };
      }
    } else {
      const deadlineTxt = activeBk.entryDeadlineIso
        ? `⏰ เข้าเรียนได้ถึง ${new Date(activeBk.entryDeadlineIso).toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Bangkok' })} (รอไม่เกิน ${activeBk.graceMin || 30} นาทีหลังเวลาจอง)`
        : '';
      nextBox.innerHTML = `
        <div class="row between center mt-sm gap-sm">
          <div>
            <div style="font-size:1.15rem;font-weight:700">🗓️ ${fmtBkk(activeBk.scheduledStartIso)} (${activeBk.durationMin} นาที)</div>
            <div class="muted text-sm">👩‍🏫 ${activeBk.teacherName} ${activeBk.outfitLabel ? `· 👔 ${activeBk.outfitLabel}` : ''} ${activeBk.sceneName ? `· ${activeBk.sceneEmoji} ${activeBk.sceneName}` : ''}</div>
            <div class="muted text-sm">${deadlineTxt}</div>
            <div class="text-sm mt-xs" style="color:${activeBk.canJoin ? '#059669' : '#b45309'};font-weight:600">${activeBk.joinMessage}</div>
          </div>
          <button id="btn-enter-live-class" class="btn btn-gold btn-lg" ${activeBk.canJoin ? '' : 'disabled'}>📞 เข้าห้องเรียนสดเลย!</button>
        </div>
      `;
      const enterBtn = document.getElementById('btn-enter-live-class');
      if (enterBtn) {
        enterBtn.onclick = async () => {
          // CRITICAL FOR iPAD SAFARI: Unlock Web AudioContext synchronously inside user click gesture!
          if (window.BrightSpeakLive) window.BrightSpeakLive.unlockAudio();
          showView('view-classroom');
          try {
            await window.BrightSpeakClassroom.enter(activeBk.id, () => bootSession());
          } catch (e) {
            toast(e.message);
            showView('view-student-lobby');
          }
        };
      }
    }

    // Monthly API cost summary chip in Student Schedule card header
    const curMonthPrefix = fmtBkkDateKey(Date.now()).slice(0, 7);
    const monthCostSum = bookings
      .filter((b) => fmtBkkDateKey(b.startedAt || b.scheduledStartIso).startsWith(curMonthPrefix))
      .reduce((acc, b) => acc + (Number(b.apiCostThb) || 0), 0);
    const stuCostChip = document.getElementById('stu-month-cost-chip');
    if (stuCostChip) {
      stuCostChip.textContent = `💰 เดือนนี้ ฿${monthCostSum.toFixed(2)}`;
      stuCostChip.classList.toggle('hidden', monthCostSum <= 0);
    }

    // Sort Bookings: Upcoming/Active first (soonest first), then Completed/Past NEWEST FIRST!
    const sortedBookings = bookings
      .filter((b) => b.status !== 'cancelled')
      .slice()
      .sort((a, b) => {
        const aAct = a.status === 'booked' || a.status === 'in_progress';
        const bAct = b.status === 'booked' || b.status === 'in_progress';
        if (aAct !== bAct) return aAct ? -1 : 1;
        return aAct
          ? Date.parse(a.scheduledStartIso) - Date.parse(b.scheduledStartIso)
          : Date.parse(b.startedAt || b.scheduledStartIso) - Date.parse(a.startedAt || a.scheduledStartIso);
      });

    // Bookings List with 1-Hour Teacher Lock Picker & Per-Class Cost Badge
    const list = document.getElementById('stu-bookings-list');
    list.innerHTML = sortedBookings.length ? '' : '<p class="muted text-sm">ยังไม่มีประวัติการจอง</p>';
    sortedBookings.slice(0, 15).forEach((b) => {
      const div = document.createElement('div');
      div.className = `booking-item ${b.status}`;
      const lockInfo = b.status === 'booked'
        ? (b.teacherChangeLocked
          ? '<span class="muted text-sm">🔒 ล็อกครูแล้ว</span>'
          : `<select class="inp inp-sm" style="width:auto" data-change-teacher="${b.id}">
              <option value="">🎲 สุ่มอัตโนมัติ</option>
              ${catalog.teachers.map((t) => `<option value="${t.id}" ${b.teacherId === t.id ? 'selected' : ''}>${t.name}</option>`).join('')}
            </select>`)
        : '';
      const durLbl = b.actualDurationSec ? fmtDurShort(b.actualDurationSec) : `${b.durationMin}m`;
      const tokLbl = b.apiTotalTokens > 0 ? ` · 🪙 ${fmtTokCompact(b.apiTotalTokens)} tok` : '';
      div.innerHTML = `
        <div style="min-width:0;flex:1">
          <b>${fmtBkk(b.startedAt || b.scheduledStartIso)}</b> · ${durLbl}
          <div class="muted text-sm">👩‍🏫 ${b.teacherName}${b.starsEarned ? ` · ⭐${b.starsEarned}` : ''}${tokLbl}</div>
          ${b.summary ? `<div class="muted text-xs mt-xs" style="line-height:1.3">${b.summary}</div>` : ''}
        </div>
        <div class="row center gap-xs">
          ${renderCostChipHtml(b)}
          ${lockInfo}
          <span class="status-chip ${b.status}">${b.status === 'completed' ? 'เรียนแล้ว' : b.status.toUpperCase()}</span>
        </div>
      `;
      list.appendChild(div);
    });

    list.querySelectorAll('[data-change-teacher]').forEach((sel) => {
      sel.onchange = async () => {
        try {
          await api(`/api/bookings/${sel.dataset.changeTeacher}/teacher`, { method: 'PATCH', body: JSON.stringify({ teacherId: sel.value || null }) });
          toast('✅ อัปเดตคุณครูเรียบร้อย!');
          loadStudentLobby();
        } catch (e) {
          toast(`⚠️ ${e.message}`);
          loadStudentLobby();
        }
      };
    });

    // 5 Teachers Roster with Individual Relationship Memory
    const roster = document.getElementById('stu-teachers-roster');
    roster.innerHTML = '';
    const memMap = Object.fromEntries((memRes.memories || []).map((m) => [m.teacherId, m]));
    catalog.teachers.forEach((t) => {
      const m = memMap[t.id] || {};
      const metText = m.haveMetBefore
        ? (m.daysSinceMetMe === 0 ? 'เพิ่งเจอกันวันนี้!' : `ไม่เจอกัน ${m.daysSinceMetMe} วันแล้ว (ล่าสุด ${m.lastMetWeekday})`)
        : 'ยังไม่เคยเรียนด้วยกัน — ลองจองเลย!';
      const card = document.createElement('div');
      card.className = 't-card';
      card.innerHTML = `
        <img class="t-card-img" src="${apiBase()}${t.outfits[0].image}" alt="${t.name}" onerror="this.style.display='none'" />
        <div class="row between center"><b>${t.name}</b><span class="vip-badge">${t.badge}</span></div>
        <div class="muted text-sm">${t.roleTitle} · ${t.age}y</div>
        <div class="text-sm" style="color:#4338ca;font-weight:600">💬 ${metText}</div>
        <div class="t-outfits-dots" title="3 Outfits available">${t.outfits.map((o) => `<span style="background:${o.color}" title="${o.label}"></span>`).join('')}</div>
      `;
      roster.appendChild(card);
    });

    // Interactive Monthly Calendar Booking in Student Lobby!
    renderBookingCalendar({
      rootId: 'stu-calendar-root',
      studentId: stu.id,
      studentLabel: stu.nickname,
      bookings,
      isParent: false,
      onChanged: () => loadStudentLobby(),
      onEnterClass: async (bkId) => {
        if (window.BrightSpeakLive) window.BrightSpeakLive.unlockAudio();
        showView('view-classroom');
        try {
          await window.BrightSpeakClassroom.enter(bkId, () => bootSession());
        } catch (e) {
          toast(e.message);
          showView('view-student-lobby');
        }
      }
    });

    // Actions
    document.getElementById('btn-refresh-stu').onclick = () => loadStudentLobby();
    document.getElementById('btn-stu-logout').onclick = async () => { await api('/api/auth/logout', { method: 'POST' }); await bootSession(); };
    document.getElementById('btn-stu-autosched').onclick = async () => {
      try {
        const r = await api('/api/bookings/auto-schedule', { method: 'POST', body: JSON.stringify({ days: [1, 3, 5, 6], hour: 17, minute: 30 }) });
        toast(`✨ จัดตารางเรียนอัตโนมัติเพิ่มให้ ${r.createdCount} คาบ (รวมเดือนนี้ ${r.totalThisMonth}/${r.monthlyGoal} คาบ)!`);
        loadStudentLobby();
      } catch (e) { toast(e.message); }
    };
  }

  // ==================== PARENT & SUPER ADMIN PORTAL ====================
  async function loadPortal() {
    showView('view-portal');
    const isSuper = session.role === 'superadmin';
    document.getElementById('portal-role-badge').textContent = isSuper ? '👑 SUPER ADMIN' : '👨‍👩‍👧‍👦 PARENT';
    document.getElementById('portal-user-name').textContent = `${session.user.displayName} (${session.user.email})`;
    document.getElementById('portal-family-code-pill').textContent = session.family ? `🔑 รหัสบ้าน: ${session.family.family_code}` : '';
    document.getElementById('pnav-admin').classList.toggle('hidden', !isSuper);
    document.getElementById('admin-family-select-wrap').classList.toggle('hidden', !isSuper);
    document.getElementById('toggle-family-moments').checked = Boolean(!session.family || session.family.moments_enabled);

    const switchPortalTab = (tabName) => {
      document.querySelectorAll('.pnav-btn').forEach((b) => b.classList.toggle('active', b.dataset.tab === tabName));
      ['kids', 'schedule', 'costs', 'moments', 'admin'].forEach((t) => {
        const panel = document.getElementById(`ptab-${t}`);
        if (panel) panel.classList.toggle('hidden', t !== tabName);
      });
      if (tabName === 'costs') loadCostsTab();
      if (tabName === 'moments') loadMomentsTab();
      if (tabName === 'admin' && isSuper) loadAdminTab();
    };

    document.querySelectorAll('.pnav-btn').forEach((btn) => {
      btn.onclick = () => switchPortalTab(btn.dataset.tab);
    });

    const topCostPill = document.getElementById('portal-month-cost-pill');
    if (topCostPill) {
      topCostPill.onclick = () => switchPortalTab('costs');
    }

    const costStuSel = document.getElementById('cost-filter-student');
    const costPerSel = document.getElementById('cost-filter-period');
    const costReloadBtn = document.getElementById('btn-reload-costs');
    if (costStuSel) costStuSel.onchange = () => loadCostsTab();
    if (costPerSel) costPerSel.onchange = () => loadCostsTab();
    if (costReloadBtn) costReloadBtn.onclick = () => loadCostsTab();

    document.getElementById('btn-portal-logout').onclick = async () => {
      await api('/api/auth/logout', { method: 'POST' });
      await bootSession();
    };

    document.getElementById('toggle-family-moments').onchange = async (e) => {
      await api('/api/family/settings', { method: 'PATCH', body: JSON.stringify({ momentsEnabled: e.target.checked }) });
      toast(e.target.checked ? '🎬 เปิดการอัดคลิป Special Moments แล้ว' : '🔇 ปิดการอัดคลิป Special Moments แล้ว');
    };

    document.getElementById('form-add-student').onsubmit = async (e) => {
      e.preventDefault();
      try {
        await api('/api/students', {
          method: 'POST',
          body: JSON.stringify({
            name: document.getElementById('new-stu-name').value.trim(),
            nickname: document.getElementById('new-stu-nick').value.trim(),
            age: Number(document.getElementById('new-stu-age').value),
            pinCode: document.getElementById('new-stu-pin').value.trim(),
            monthlyTargetClasses: Number(document.getElementById('new-stu-target').value),
            dailyMinutesCap: Number(document.getElementById('new-stu-cap').value),
            avatarEmoji: document.getElementById('new-stu-emoji').value,
            familyId: isSuper ? (document.getElementById('new-stu-family').value || undefined) : undefined
          })
        });
        toast('✅ เพิ่มโปรไฟล์เด็กเรียบร้อย!');
        e.target.reset();
        await refreshPortalData();
      } catch (err) { toast(err.message); }
    };

    document.getElementById('form-parent-autosched').onsubmit = async (e) => {
      e.preventDefault();
      const days = [...document.querySelectorAll('#auto-days input:checked')].map((x) => Number(x.value));
      try {
        const r = await api('/api/bookings/auto-schedule', {
          method: 'POST',
          body: JSON.stringify({
            studentId: document.getElementById('auto-student').value,
            days,
            hour: Number(document.getElementById('auto-hour').value),
            minute: Number(document.getElementById('auto-min').value),
            targetCount: Number(document.getElementById('auto-target').value)
          })
        });
        toast(`✨ จัดตารางอัตโนมัติเพิ่ม ${r.createdCount} คาบ (รวมเดือนนี้ ${r.totalThisMonth}/${r.monthlyGoal})`);
        await refreshPortalData();
      } catch (err) { toast(err.message); }
    };

    document.getElementById('btn-reload-pbookings').onclick = () => refreshPortalData();
    document.getElementById('btn-close-mem').onclick = () => document.getElementById('teacher-memory-panel').classList.add('hidden');

    await refreshPortalData();
    await loadCostsTab();
    if (isSuper) await loadAdminTab();
  }

  async function refreshPortalData() {
    const [stuRes, bkRes, qRes] = await Promise.all([
      api('/api/students'),
      api('/api/bookings'),
      api('/api/quota-report')
    ]);
    const students = stuRes.students || [];

    // Quota alerts
    const alertBox = document.getElementById('portal-quota-alerts');
    alertBox.innerHTML = '';
    (qRes.report || []).forEach((r) => {
      const div = document.createElement('div');
      div.className = `booking-item ${r.status === 'behind' ? 'missed' : r.status === 'achieved' ? 'completed' : ''}`;
      div.innerHTML = `<span>${r.alertText}</span><span class="status-chip">${r.completed}/${r.target} คาบ (${r.progressPct}%)</span>`;
      alertBox.appendChild(div);
    });

    // Populate student dropdowns (keep selected student on calendar & cost filter!)
    const calStuSel = document.getElementById('cal-portal-student');
    const prevCalStuId = calStuSel ? calStuSel.value : '';
    ['cal-portal-student', 'auto-student'].forEach((id) => {
      const sel = document.getElementById(id);
      if (!sel) return;
      sel.innerHTML = students.map((s) => `<option value="${s.id}">${s.avatarEmoji} ${s.nickname} (${s.name})</option>`).join('');
    });
    if (calStuSel && prevCalStuId && students.some((s) => s.id === prevCalStuId)) {
      calStuSel.value = prevCalStuId;
    }
    const costFilterStu = document.getElementById('cost-filter-student');
    if (costFilterStu) {
      const prevCostStu = costFilterStu.value;
      costFilterStu.innerHTML = '<option value="">👧 นักเรียนทุกคน</option>' +
        students.map((s) => `<option value="${s.id}">${s.avatarEmoji} ${s.nickname} (${s.name})</option>`).join('');
      if (prevCostStu && students.some((s) => s.id === prevCostStu)) costFilterStu.value = prevCostStu;
    }

    // Render Interactive Monthly Booking Calendar in Parent/Admin Schedule Tab!
    const bks = bkRes.bookings || [];
    const drawPortalCal = () => {
      const activeStuId = (calStuSel && calStuSel.value) || (students[0] && students[0].id) || '';
      const activeStu = students.find((s) => s.id === activeStuId);
      renderBookingCalendar({
        rootId: 'portal-calendar-root',
        studentId: activeStuId,
        studentLabel: activeStu ? `${activeStu.avatarEmoji} ${activeStu.nickname}` : '',
        bookings: bks,
        isParent: true,
        onChanged: () => refreshPortalData(),
        onEnterClass: async (bkId) => {
          if (window.BrightSpeakLive) window.BrightSpeakLive.unlockAudio();
          showView('view-classroom');
          try { await window.BrightSpeakClassroom.enter(bkId, () => bootSession()); }
          catch (e) { toast(e.message); showView('view-portal'); }
        }
      });
    };
    if (calStuSel) calStuSel.onchange = drawPortalCal;
    drawPortalCal();

    // Students list (with 1-click Level selector Lv.0 Starter .. Lv.6!)
    const sList = document.getElementById('portal-students-list');
    sList.innerHTML = students.length ? '' : '<p class="muted">ยังไม่มีโปรไฟล์น้อง — เพิ่มได้ทางด้านขวาเลยค่ะ</p>';
    const lvNames = {
      0: '🌱 Lv.0 Starter (เริ่มจากศูนย์)',
      1: '📘 Lv.1 Beginner',
      2: '📗 Lv.2 Elementary',
      3: '📙 Lv.3 Pre-Int',
      4: '📕 Lv.4 Intermediate',
      5: '🚀 Lv.5 Advanced',
      6: '👑 Lv.6 Master'
    };
    students.forEach((s) => {
      const div = document.createElement('div');
      div.className = 'booking-item';
      div.innerHTML = `
        <div>
          <b>${s.avatarEmoji} ${s.nickname}</b> (${s.name}, ${s.age} ขวบ)
          <div class="muted text-sm">⭐${s.totalStars} · เป้า ${s.monthlyTargetClasses} คาบ/เดือน · จำคำได้ ${s.masteredWords.length} คำ</div>
        </div>
        <div class="row gap-xs center" style="flex-wrap:wrap">
          <select class="inp inp-sm" style="width:auto" data-stu-level="${s.id}" title="ปรับระดับความยากของน้อง">
            ${[0, 1, 2, 3, 4, 5, 6].map((lv) => `<option value="${lv}" ${Number(s.level) === lv ? 'selected' : ''}>${lvNames[lv]}</option>`).join('')}
          </select>
          <button class="btn btn-secondary btn-sm" data-view-mem="${s.id}">🧠 ความจำครู</button>
          <button class="btn btn-danger btn-sm" data-del-stu="${s.id}">ลบ</button>
        </div>
      `;
      sList.appendChild(div);
    });

    sList.querySelectorAll('[data-stu-level]').forEach((sel) => {
      sel.onchange = async () => {
        const newLv = Number(sel.value);
        try {
          await api(`/api/students/${sel.dataset.stuLevel}`, { method: 'PATCH', body: JSON.stringify({ level: newLv }) });
          toast(`✅ ปรับระดับน้องเป็น ${lvNames[newLv]} เรียบร้อย!`);
        } catch (err) { toast(`❌ ${err.message}`); }
      };
    });

    sList.querySelectorAll('[data-view-mem]').forEach((b) => {
      b.onclick = async () => {
        const m = await api(`/api/students/${b.dataset.viewMem}/memories`);
        document.getElementById('teacher-memory-panel').classList.remove('hidden');
        document.getElementById('mem-panel-title').textContent = `🧠 ความจำแยกของครู 5 ท่านต่อน้อง ${m.student.nickname}`;
        const grid = document.getElementById('mem-cards-grid');
        grid.innerHTML = m.memories.map((t) => `
          <div class="t-card">
            <b>${t.teacherName}</b>
            <div class="text-sm" style="color:#4338ca;font-weight:600">${t.haveMetBefore ? `เรียนด้วยกัน ${t.totalClassesTogether} คาบ · ไม่เจอกัน ${t.daysSinceMetMe} วัน` : 'ยังไม่เคยพบกัน'}</div>
            <div class="muted text-sm">Notes: ${(t.personalNotes || []).join(' • ') || '—'}</div>
            <div class="muted text-sm">Jokes: ${(t.insideJokes || []).join(' • ') || '—'}</div>
          </div>
        `).join('');
      };
    });

    sList.querySelectorAll('[data-del-stu]').forEach((b) => {
      b.onclick = async () => {
        if (!confirm('ยืนยันลบโปรไฟล์น้องคนนี้?')) return;
        await api(`/api/students/${b.dataset.delStu}`, { method: 'DELETE' });
        toast('ลบโปรไฟล์แล้ว');
        refreshPortalData();
      };
    });

    // Bookings list with Parent Secret Unlock & Inline Cost Pill
    const bList = document.getElementById('portal-bookings-list');
    bList.innerHTML = bks.length ? '' : '<p class="muted text-sm">ยังไม่มีตารางจองเรียน</p>';
    bks.slice(0, 30).forEach((b) => {
      const div = document.createElement('div');
      div.className = `booking-item ${b.status}`;
      const durTxt = b.actualDurationSec ? fmtDurShort(b.actualDurationSec) : `${b.durationMin}m`;
      div.innerHTML = `
        <div style="min-width:0;flex:1">
          <b>${b.studentEmoji} ${b.studentNickname}</b> · ${fmtBkk(b.startedAt || b.scheduledStartIso)} (${durTxt})
          <div class="muted text-sm">👩‍🏫 ${b.teacherName}${b.outfitLabel ? ` · 👔 ${b.outfitLabel}` : ''}${b.starsEarned ? ` · ⭐${b.starsEarned}` : ''}</div>
          ${b.summary ? `<div class="muted text-xs mt-xs">${b.summary}</div>` : ''}
        </div>
        <div class="row center gap-xs">
          ${renderCostChipHtml(b)}
          ${b.status === 'missed' || b.status === 'booked' ? `<button class="btn btn-gold btn-sm" data-unlock-bk="${b.id}">🎟️ เปิดคิวเรียนทันที</button>` : ''}
          ${b.canJoin ? `<button class="btn btn-primary btn-sm" data-test-cls="${b.id}">▶ ทดลองเข้าห้อง</button>` : ''}
          <span class="status-chip ${b.status}">${b.status === 'completed' ? 'เรียนแล้ว' : b.status.toUpperCase()}</span>
        </div>
      `;
      bList.appendChild(div);
    });

    bList.querySelectorAll('[data-unlock-bk]').forEach((btn) => {
      btn.onclick = async () => {
        await api(`/api/bookings/${btn.dataset.unlockBk}/unlock`, { method: 'POST' });
        toast('🎟️ ปลดล็อกเปิดห้องเรียนพิเศษให้แล้ว! เข้าเรียนได้ทันทีค่ะ');
        refreshPortalData();
      };
    });

    bList.querySelectorAll('[data-test-cls]').forEach((btn) => {
      btn.onclick = async () => {
        showView('view-classroom');
        try { await window.BrightSpeakClassroom.enter(btn.dataset.testCls, () => bootSession()); }
        catch (e) { toast(e.message); showView('view-portal'); }
      };
    });
  }

  async function loadCostsTab() {
    try {
      const stuId = (document.getElementById('cost-filter-student') && document.getElementById('cost-filter-student').value) || '';
      const period = (document.getElementById('cost-filter-period') && document.getElementById('cost-filter-period').value) || 'month';
      const curMonth = fmtBkkDateKey(Date.now()).slice(0, 7);
      const qs = new URLSearchParams();
      if (stuId) qs.set('studentId', stuId);
      qs.set('month', period === 'all' ? 'all' : curMonth);

      const data = await api(`/api/costs/lessons?${qs.toString()}`);
      const s = data.summary || {};
      const lessons = data.lessons || [];

      const topPill = document.getElementById('portal-month-cost-pill');
      if (topPill && !stuId) {
        topPill.textContent = `💰 เดือนนี้ ฿${Number(s.monthCostThb || 0).toFixed(2)}`;
      }
      const elMonth = document.getElementById('cost-kpi-month');
      if (elMonth) elMonth.textContent = `฿${Number(s.monthCostThb || 0).toFixed(2)}`;
      const elBudget = document.getElementById('cost-kpi-budget');
      if (elBudget) {
        const cap = Number(s.budgetCapThb) || 0;
        const pct = cap > 0 ? Math.min(100, Math.round((Number(s.monthCostThb || 0) / cap) * 100)) : 0;
        elBudget.textContent = cap > 0 ? `ใช้ไป ${pct}% ของงบ ฿${cap.toLocaleString()}` : 'ไม่ได้จำกัดงบรายเดือน';
      }
      const elAvg = document.getElementById('cost-kpi-avg');
      if (elAvg) elAvg.textContent = `฿${Number(s.avgCostPerClassThb || 0).toFixed(2)}`;
      const elCls = document.getElementById('cost-kpi-classes');
      if (elCls) elCls.textContent = `มีมิเตอร์ ${s.classesWithCost || 0} / ${s.classesCount || 0} คาบ`;
      const elToday = document.getElementById('cost-kpi-today');
      if (elToday) elToday.textContent = `฿${Number(s.todayCostThb || 0).toFixed(2)}`;
      const elFx = document.getElementById('cost-kpi-fx');
      if (elFx) elFx.textContent = `อัตรา ${Number(s.usdToThb || 34.5).toFixed(2)} ฿/USD`;
      const elTok = document.getElementById('cost-kpi-tokens');
      if (elTok) elTok.textContent = `${fmtTokCompact(s.monthTokens || 0)} tok`;
      const elDur = document.getElementById('cost-kpi-dur');
      if (elDur) elDur.textContent = `เวลาเรียนสะสม: ${((Number(s.monthDurationSec) || 0) / 60).toFixed(1)} นาที`;

      const cntEl = document.getElementById('cost-ledger-count');
      if (cntEl) cntEl.textContent = `แสดง ${lessons.length} คาบ · รวมทั้งหมด ฿${Number(s.totalCostThb || 0).toFixed(2)}`;

      const listEl = document.getElementById('cost-lessons-list');
      if (!listEl) return;
      if (!lessons.length) {
        listEl.innerHTML = '<div class="cal-empty-day">ยังไม่มีประวัติคาบเรียนในช่วงเวลานี้ค่ะ</div>';
        return;
      }

      listEl.innerHTML = lessons.map((l) => {
        const durTxt = l.actualDurationSec ? fmtDurShort(l.actualDurationSec) : `${l.durationMin} นาที (จอง)`;
        const modeLabel = String(l.brainProvider || '').startsWith('gemini-live')
          ? `⚡ Gemini Live${l.compressionEnabled ? ' 🗜️' : ''}`
          : l.engineMode === 'gateway-hydrogen'
            ? '🆓 Gateway (0 ฿)'
            : (l.engineMode ? `🤖 ${l.engineMode}` : '📝 โหมดเดิม');
        const tokPart = l.totalTokens > 0
          ? `🪙 ${fmtTokCompact(l.inputTokens)} in / ${fmtTokCompact(l.outputTokens)} out${l.peakContextTokens ? ` · peak ctx ${fmtTokCompact(l.peakContextTokens)}` : ''}`
          : (l.hasExactMeter ? `🔄 ${l.turnsCount} เทิร์น` : 'คาบก่อนเปิดใช้มิเตอร์ Live');
        const costMain = l.hasExactMeter
          ? `฿${Number(l.costThb || 0).toFixed(2)}`
          : (l.engineMode === 'gateway-hydrogen' ? '฿0.00' : '—');
        const costSub = l.hasExactMeter
          ? `${l.turnsCount || 1} เทิร์น${l.actualDurationSec >= 30 ? ` · ~฿${((l.costThb / (l.actualDurationSec / 60)) || 0).toFixed(2)}/น.` : ''}`
          : (l.engineMode === 'gateway-hydrogen' ? 'โหมดฟรี' : 'ก่อนติดมิเตอร์');

        return `
          <div class="cost-lesson-row ${l.hasExactMeter ? 'metered' : ''}">
            <div class="cost-lesson-main">
              <div class="cost-lesson-head">
                <b>${l.studentEmoji} ${l.studentNickname}</b>
                <span>·</span>
                <b>🗓️ ${fmtBkk(l.startedAt || l.scheduledStartIso)}</b>
                <span class="status-chip ${l.status}">${l.status === 'completed' ? 'เรียนแล้ว' : 'กำลังเรียน'}</span>
                <span class="muted text-xs">${modeLabel}</span>
              </div>
              <div class="cost-lesson-meta">
                <span>👩‍🏫 ${l.teacherName}</span>
                <span>⏱️ ${durTxt}</span>
                ${l.starsEarned ? `<span>⭐ ${l.starsEarned} ดาว</span>` : ''}
                <span>${tokPart}</span>
              </div>
              ${l.summary ? `<div class="cost-lesson-summary">${l.summary}</div>` : ''}
            </div>
            <div class="cost-amount-box ${l.hasExactMeter ? '' : 'zero'}">
              <div class="cost-amount-val">${costMain}</div>
              <div class="cost-amount-sub">${costSub}</div>
            </div>
          </div>
        `;
      }).join('');
    } catch (e) {
      const listEl = document.getElementById('cost-lessons-list');
      if (listEl) listEl.innerHTML = `<div class="err-msg">โหลดข้อมูลค่าใช้จ่ายไม่สำเร็จ: ${e.message}</div>`;
    }
  }

  async function loadMomentsTab() {
    const r = await api('/api/moments');
    const grid = document.getElementById('moments-grid');
    const list = r.moments || [];
    if (!list.length) {
      grid.innerHTML = '<div class="card muted">ยังไม่มีคลิป Special Moments ค่ะ — เมื่อน้องเข้าเรียน ระบบจะอัดโมเมนต์น่ารัก/ฮาๆ 15–25 วิ มาเก็บไว้ตรงนี้ให้ดูและดาวน์โหลดได้เลย!</div>';
      return;
    }
    grid.innerHTML = list.map((m) => `
      <div class="moment-card">
        <video controls playsinline src="${apiBase()}/api/moments/${m.id}/video"></video>
        <div class="moment-meta">
          <div class="row between center">
            <b>${m.avatar_emoji || '🧒'} ${m.student_nickname}</b>
            <span class="vip-badge">#${m.tag}</span>
          </div>
          <p class="text-sm mt-xs">${m.caption}</p>
          <div class="row between center mt-sm">
            <span class="muted text-sm">${fmtBkk(m.created_at)}</span>
            <div class="row gap-xs">
              <a class="btn btn-secondary btn-sm" href="${apiBase()}/api/moments/${m.id}/video" download="moment-${m.id}.webm">⬇ โหลดคลิป</a>
              <button class="btn btn-danger btn-sm" data-del-mom="${m.id}">ลบ</button>
            </div>
          </div>
        </div>
      </div>
    `).join('');
    grid.querySelectorAll('[data-del-mom]').forEach((b) => {
      b.onclick = async () => {
        await api(`/api/moments/${b.dataset.delMom}`, { method: 'DELETE' });
        toast('ลบคลิปแล้ว');
        loadMomentsTab();
      };
    });
  }

  async function loadAdminTab() {
    const data = await api('/api/admin/overview');
    const s = data.settings;
    document.getElementById('adm-engine-mode').value = s.engineMode;
    document.getElementById('adm-tts-provider').value = s.ttsProvider;
    document.getElementById('adm-avatar-provider').value = s.avatarProvider;
    document.getElementById('adm-camera-mode').value = s.cameraMode;
    document.getElementById('adm-live-video-sec').value = s.liveVideoIntervalSec ?? 4;
    document.getElementById('adm-comp-trigger').value = s.compressionTriggerTokens ?? 16000;
    document.getElementById('adm-comp-target').value = s.compressionTargetTokens ?? 8000;
    document.getElementById('adm-ctx-compression').checked = s.contextCompressionEnabled !== false;
    document.getElementById('adm-grace-min').value = s.punctualityGraceMin;
    document.getElementById('adm-budget-cap').value = s.monthlyBudgetCapThb;
    document.getElementById('adm-monthly-target').value = s.defaultMonthlyTarget;
    document.getElementById('adm-curriculum-preset').value = s.curriculumDifficultyPreset || 'starter';
    document.getElementById('adm-thai-ratio').value = String(s.teacherThaiRatioPct ?? 15);
    document.getElementById('adm-warmup-style').value = s.warmupTalkStyle || 'extended';
    document.getElementById('adm-victory-sec').value = String(s.victoryScreenSec ?? 8);
    document.getElementById('adm-show-board-controls').checked = Boolean(s.showStudentBoardControls);
    document.getElementById('adm-auto-level-up').checked = Boolean(s.autoLevelUp);
    document.getElementById('adm-auto-fallback').checked = Boolean(s.autoFallbackOnBudget);
    document.getElementById('adm-simli-status').textContent = s.hasSimliKey ? '(✅ ตั้งค่าแล้ว)' : '(ยังไม่ได้ใส่)';
    document.getElementById('adm-gemini-status').textContent = s.hasGeminiKey ? '(✅ พร้อมใช้)' : '(ยังไม่ได้ใส่)';
    document.getElementById('adm-month-cost').textContent = `฿${data.benchmark.monthCostThb}`;
    const tokEl = document.getElementById('adm-month-tokens');
    if (tokEl) {
      const fmtK = (n) => n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n || 0);
      tokEl.textContent = `${fmtK(data.benchmark.monthInputTokens)} in / ${fmtK(data.benchmark.monthOutputTokens)} out`;
    }
    const liveMinEl = document.getElementById('adm-month-live-min');
    if (liveMinEl) {
      liveMinEl.textContent = `${((Number(data.benchmark.monthLiveDurationSec) || 0) / 60).toFixed(1)} นาที (฿${data.benchmark.monthLiveCostThb || '0.00'})`;
    }

    // Populate family dropdown for adding student
    const famSel = document.getElementById('new-stu-family');
    famSel.innerHTML = data.families.map((f) => `<option value="${f.id}">${f.name} (${f.family_code})</option>`).join('');

    // Render Benchmark Table & Recent Exact Token Sessions
    renderBenchmark(data.benchmark.byMode, data.benchmark.recent);

    // Render Object Bank & Video Factory Lesson Studio
    const statsEl = document.getElementById('adm-content-stats');
    if (statsEl && data.objectBankStats) {
      const ob = data.objectBankStats;
      statsEl.textContent = `🧩 ${ob.totalObjects} Objects · 🎮 ${ob.totalGames} Modes · 🎵 ${ob.totalSongs} Songs`;
    }
    const vList = document.getElementById('adm-video-lessons-list');
    if (vList) {
      const vids = data.videoLessons || [];
      vList.innerHTML = vids.length
        ? vids.map((v) => `
          <div class="booking-item">
            <div>
              <b>${v.thumbnailEmoji} ${v.title}</b> <span class="status-chip ${v.status === 'ready' ? 'completed' : ''}">${v.status}</span>
              <div class="muted text-sm">Lv.${v.minLevel}–${v.maxLevel} · ${Math.round(v.durationSec)}s · 📌 ${(v.pausePoints || []).length} จุดหยุดอธิบาย</div>
            </div>
            <button class="btn btn-ghost btn-sm" data-del-vid="${v.id}">🗑️</button>
          </div>
        `).join('')
        : '<p class="muted text-sm">ยังไม่มีคลิปบทเรียน — กดสร้างคลิปด้านขวาหรือนำเข้าจาก Video Factory ได้เลยค่ะ!</p>';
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
        ? files.map((f) => `<option value="${f.relPath}">🎬 ${f.name} (${f.sizeMb} MB)</option>`).join('')
        : '<option value="">(ไม่พบไฟล์ MP4 ในโฟลเดอร์ Video Factory)</option>';
    }
    const genForm = document.getElementById('form-generate-video-lesson');
    if (genForm) {
      genForm.onsubmit = async (e) => {
        e.preventDefault();
        const btn = document.getElementById('btn-gen-video');
        btn.disabled = true;
        btn.textContent = '⏳ กำลังส่งไปเรนเดอร์บน Worker PC...';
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
          toast('🎬 สร้างคลิปบทเรียนพร้อมจุดหยุดอธิบายสำเร็จแล้วค่ะ!');
          genForm.reset();
          loadAdminTab();
        } catch (err) {
          toast(`❌ สร้างคลิปไม่สำเร็จ: ${err.message}`);
        } finally {
          btn.disabled = false;
          btn.textContent = '🚀 สร้างคลิปบทเรียน (เรนเดอร์บน Worker PC)';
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
          toast('📥 นำเข้าคลิปจาก Video Factory เข้าห้องเรียนแล้วค่ะ!');
          loadAdminTab();
        } catch (err) { toast(`❌ ${err.message}`); }
      };
    }

    // Render Families & Parents
    const fList = document.getElementById('adm-families-list');
    fList.innerHTML = data.families.map((f) => {
      const parents = data.users.filter((u) => u.family_id === f.id);
      const kids = data.students.filter((k) => k.familyId === f.id);
      return `
        <div class="booking-item">
          <div>
            <b>🏠 ${f.name}</b> · <code>${f.family_code}</code>
            <div class="muted text-sm">เด็ก ${kids.length} คน · ผู้ปกครอง: ${parents.map((u) => `${u.display_name} [${u.status}]`).join(', ')}</div>
          </div>
          <div class="row gap-xs">
            ${parents.filter((u) => u.status === 'pending').map((u) => `<button class="btn btn-gold btn-sm" data-approve-usr="${u.id}">✅ อนุมัติ ${u.display_name}</button>`).join('')}
          </div>
        </div>
      `;
    }).join('');

    fList.querySelectorAll('[data-approve-usr]').forEach((b) => {
      b.onclick = async () => {
        await api(`/api/admin/users/${b.dataset.approveUsr}`, { method: 'PATCH', body: JSON.stringify({ status: 'active' }) });
        toast('✅ อนุมัติบัญชีผู้ปกครองบ้านญาติเรียบร้อย!');
        loadAdminTab();
      };
    });

    document.getElementById('form-admin-settings').onsubmit = async (e) => {
      e.preventDefault();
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
        teacherThaiRatioPct: Number(document.getElementById('adm-thai-ratio').value),
        warmupTalkStyle: document.getElementById('adm-warmup-style').value,
        victoryScreenSec: Number(document.getElementById('adm-victory-sec').value),
        showStudentBoardControls: document.getElementById('adm-show-board-controls').checked,
        autoLevelUp: document.getElementById('adm-auto-level-up').checked,
        autoFallbackOnBudget: document.getElementById('adm-auto-fallback').checked
      };
      const sk = document.getElementById('adm-simli-key').value.trim();
      const gk = document.getElementById('adm-gemini-key').value.trim();
      if (sk) patch.simliApiKey = sk;
      if (gk) patch.geminiApiKeyOverride = gk;
      await api('/api/admin/settings', { method: 'PATCH', body: JSON.stringify(patch) });
      document.getElementById('adm-simli-key').value = '';
      document.getElementById('adm-gemini-key').value = '';
      toast('💾 บันทึกการตั้งค่าเครื่องยนต์ AI เรียบร้อย!');
      loadAdminTab();
    };

    document.getElementById('btn-notify-quota').onclick = async () => {
      await api('/api/quota-report?notify=1');
      toast('📲 ส่งรายงานแจ้งเตือนเป้าเรียนรายเดือนเข้า Telegram แล้วค่ะ!');
    };

    document.getElementById('btn-run-benchmark').onclick = async (e) => {
      const btn = e.target;
      btn.disabled = true;
      btn.textContent = '⏳ กำลังทดสอบเทียบทั้ง 2 โหมด...';
      try {
        const r = await api('/api/admin/benchmark', { method: 'POST' });
        const box = document.getElementById('adm-benchmark-results');
        box.innerHTML = r.results.map((x) => `
          <div class="booking-item">
            <div>
              <b>${x.mode}</b>
              <div class="muted text-sm">${x.error ? `❌ ${x.error}` : `สมอง ${(x.brainMs / 1000).toFixed(2)}s + เสียง ${(x.ttsMs / 1000).toFixed(2)}s · "${x.sample || ''}"`}</div>
            </div>
            ${x.error ? '' : `<span class="status-chip completed">รวม ${(x.totalMs / 1000).toFixed(2)}s · ฿${x.costThb}</span>`}
          </div>
        `).join('');
        toast('⚡ ทดสอบเทียบความเร็วเสร็จแล้วค่ะ!');
      } catch (err) { toast(err.message); }
      finally { btn.disabled = false; btn.textContent = '▶ ทดสอบเทียบความเร็วตอนนี้'; }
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
        toast(`✅ สร้างบ้าน "${r.family.name}" เรียบร้อย! รหัสบ้าน: ${r.family.family_code}`);
        e.target.reset();
        loadAdminTab();
      } catch (err) { toast(err.message); }
    };
  }

  function renderBenchmark(rows, recent = []) {
    const box = document.getElementById('adm-benchmark-results');
    const fmtTok = (n) => (Number(n) >= 1000 ? `${(Number(n) / 1000).toFixed(1)}k` : String(Number(n) || 0));
    if (!rows || !rows.length) {
      box.innerHTML = '<p class="muted text-sm">ยังไม่มีสถิติ — กดปุ่ม "ทดสอบเทียบความเร็วตอนนี้" เพื่อวัดดีเลย์จริงของ Gateway Hydrogen vs Direct Gemini ได้เลยค่ะ!</p>';
    } else {
      box.innerHTML = rows.map((r) => {
        const tokPart = (Number(r.input_tokens) || Number(r.output_tokens))
          ? ` · 🪙 ${fmtTok(r.input_tokens)} in / ${fmtTok(r.output_tokens)} out`
          : '';
        const durPart = Number(r.total_duration_sec) > 0
          ? ` · ⏱️ ${(Number(r.total_duration_sec) / 60).toFixed(1)} นาที`
          : '';
        const ttftTxt = r.avg_ttft_ms ? `${(r.avg_ttft_ms / 1000).toFixed(2)}s` : '—';
        return `
          <div class="booking-item">
            <div>
              <b>${r.engine_mode}</b> (${r.brain_provider} + ${r.tts_provider})
              <div class="muted text-sm">${r.turns} เทิร์น · TTFT ${ttftTxt}${durPart}${tokPart}</div>
            </div>
            <span class="status-chip">฿${Number(r.total_cost_thb || 0).toFixed(2)}</span>
          </div>
        `;
      }).join('');
    }

    const recBox = document.getElementById('adm-recent-telemetry');
    if (recBox) {
      const liveRows = (recent || []).filter((x) => String(x.brain_provider || '').startsWith('gemini-live') || (Number(x.input_tokens) > 0)).slice(0, 6);
      recBox.innerHTML = liveRows.length
        ? `<div class="text-sm mt-xs" style="font-weight:700">🧾 บันทึกมิเตอร์โทเค็นจริงล่าสุด:</div>` + liveRows.map((x) => {
          let details = {};
          try { details = JSON.parse(x.token_details_json || '{}'); } catch (_) {}
          const dt = new Date(x.updated_at || x.created_at).toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' });
          const comp = details.compressionEnabled ? ' · 🗜️ประหยัดบริบท' : '';
          const peak = details.peakContextTokens ? ` · peak ctx ${fmtTok(details.peakContextTokens)}` : '';
          const dur = Number(x.duration_sec) > 0 ? `${Math.round(x.duration_sec)}s` : `${((Number(x.total_ms) || 0) / 1000).toFixed(1)}s`;
          return `
            <div class="booking-item">
              <div class="text-sm">
                <b>${dt} · ${x.brain_provider}</b> (${x.turns_count || 1} เทิร์น · ${dur}${comp})
                <div class="muted">🪙 ${fmtTok(x.input_tokens)} in / ${fmtTok(x.output_tokens)} out${peak}</div>
              </div>
              <span class="status-chip completed">฿${Number(x.cost_thb || 0).toFixed(3)}</span>
            </div>
          `;
        }).join('')
        : '';
    }
  }

  async function bootSession() {
    const me = await api('/api/auth/me');
    session = me;
    if (!me.authenticated) {
      showView('view-gate');
      return;
    }
    if (me.role === 'student') await loadStudentLobby();
    else await loadPortal();
  }

  async function init() {
    bindGate();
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
