/* lab-ux.js — ชั้น Micro-interaction กลางของ Lab Dashboard (2026-12-16)
 *
 * สรุปจากคลิป BreakfastZ "เว็บที่ AI ทำ กดแล้วเงียบ?" ตอน 1–2 (18 ท่า) — ท่าที่ทำแบบ
 * อัตโนมัติได้ทุกหน้า รวมไว้ที่นี่ ท่าที่ต้องรู้บริบทของหน้าให้เรียกผ่าน API window.LabUX
 *
 *   อัตโนมัติ:  Loading Button (กันกดซ้ำ) · Copy feedback ✓ · Show Password 👁
 *              Character Counter · Inline Validation (เตือนตอนออกจากช่อง ไม่แดงตั้งแต่ตัวแรก)
 *              Focus Ring (คีย์บอร์ด) · Pull-to-Refresh (เฉพาะโหมดแอป PWA)
 *   API:       LabUX.toast(msg, opts) · LabUX.undoable(msg, commit, opts) · LabUX.busy(btn, promise)
 *              LabUX.bump(badgeEl)
 *
 *   ปิดรายตัว: data-lux-nobusy / data-lux-noeye / data-lux-nocount / data-lux-novalidate / data-lux-noptr
 *   เอกสาร:   /docs/ux-micro-interactions.md (ใน lab-dashboard)
 */
(function () {
    'use strict';
    if (window.LabUX) return;

    const CSS = `
:where(button,a,summary,select,[role=button],[role=switch],[role=tab],[tabindex],input[type=checkbox],input[type=radio],input[type=range]):focus-visible{
  outline:2px solid #38bdf8 !important;outline-offset:2px !important}
.lux-busy{cursor:progress !important;opacity:.78}
.lux-busy.lux-spin::before{content:'';display:inline-block;width:.85em;height:.85em;margin-right:.4em;vertical-align:-.12em;
  border:2px solid currentColor;border-right-color:transparent;border-radius:50%;animation:lux-rot .7s linear infinite}
@keyframes lux-rot{to{transform:rotate(360deg)}}
.lux-pw{position:relative;display:inline-block;vertical-align:middle;max-width:100%}
.lux-pw>input{width:100%;padding-right:36px !important;box-sizing:border-box}
.lux-eye{position:absolute;right:4px;top:50%;transform:translateY(-50%);width:28px;height:28px;display:grid;place-items:center;
  border:0;border-radius:6px;background:transparent;color:inherit;opacity:.65;cursor:pointer;padding:0}
.lux-eye:hover{opacity:1;background:rgba(127,127,127,.15)}
.lux-eye svg{width:17px;height:17px;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}
.lux-count{display:block;text-align:right;font-size:11px;line-height:1.4;opacity:.6;margin-top:2px;font-variant-numeric:tabular-nums}
.lux-count.warn{color:#f59e0b;opacity:1}.lux-count.full{color:#ef4444;opacity:1}
.lux-invalid{border-color:#ef4444 !important;box-shadow:0 0 0 1px rgba(239,68,68,.35) !important}
.lux-msg{display:block;font-size:12px;line-height:1.4;color:#f87171;margin-top:3px}
.lux-msg::before{content:'⚠ '}
.lux-bubble{position:fixed;z-index:2147483600;pointer-events:none;padding:4px 9px;border-radius:7px;font:600 12px/1.3 system-ui,sans-serif;
  background:#16a34a;color:#fff;box-shadow:0 4px 14px rgba(0,0,0,.3);transform:translate(-50%,-100%);animation:lux-pop 1.3s ease forwards}
@keyframes lux-pop{0%{opacity:0;margin-top:4px}12%{opacity:1;margin-top:-4px}80%{opacity:1}100%{opacity:0;margin-top:-8px}}
.lux-toasts{position:fixed;left:50%;bottom:calc(18px + env(safe-area-inset-bottom,0px));transform:translateX(-50%);z-index:2147483601;
  display:flex;flex-direction:column;gap:8px;align-items:center;pointer-events:none;width:max-content;max-width:calc(100vw - 24px)}
.lux-toast{pointer-events:auto;display:flex;align-items:center;gap:12px;padding:10px 14px;border-radius:10px;background:#1e293b;color:#f1f5f9;
  font:14px/1.4 system-ui,sans-serif;box-shadow:0 8px 28px rgba(0,0,0,.4);border:1px solid rgba(148,163,184,.25);animation:lux-in .18s ease-out}
.lux-toast.ok{border-color:rgba(34,197,94,.5)}.lux-toast.err{border-color:rgba(239,68,68,.6)}
.lux-toast button{border:0;background:transparent;color:#38bdf8;font:700 14px system-ui,sans-serif;cursor:pointer;padding:2px 4px}
@keyframes lux-in{from{opacity:0;transform:translateY(8px)}}
.lux-bump{animation:lux-bump .45s cubic-bezier(.3,1.6,.5,1)}
@keyframes lux-bump{0%{transform:scale(1)}40%{transform:scale(1.45)}100%{transform:scale(1)}}
.lux-ptr{position:fixed;left:50%;top:calc(8px + env(safe-area-inset-top,0px));z-index:2147483602;width:34px;height:34px;margin-left:-17px;border-radius:50%;
  background:#1e293b;color:#38bdf8;display:grid;place-items:center;box-shadow:0 4px 14px rgba(0,0,0,.35);font:18px system-ui;pointer-events:none;opacity:0}
.lux-ptr.go{color:#22c55e}
`;
    function injectCss() {
        if (document.getElementById('lux-css')) return;
        const s = document.createElement('style');
        s.id = 'lux-css';
        s.textContent = CSS;
        (document.head || document.documentElement).appendChild(s);
    }

    const optedOut = (el, flag) => !!(el && el.closest && el.closest(`[data-lux-${flag}]`));

    // ── Toast / Undo Toast ───────────────────────────────────────────────────
    let toastBox = null;
    function toast(msg, opts = {}) {
        if (!toastBox || !toastBox.isConnected) {
            toastBox = document.createElement('div');
            toastBox.className = 'lux-toasts';
            toastBox.setAttribute('role', 'status');
            toastBox.setAttribute('aria-live', 'polite');
            document.body.appendChild(toastBox);
        }
        const t = document.createElement('div');
        t.className = 'lux-toast' + (opts.type ? ' ' + opts.type : '');
        const span = document.createElement('span');
        span.textContent = msg;
        t.appendChild(span);
        let timer = null;
        const close = () => { clearTimeout(timer); t.remove(); };
        if (opts.action && opts.action.label) {
            const b = document.createElement('button');
            b.type = 'button';
            b.textContent = opts.action.label;
            b.addEventListener('click', () => { close(); try { opts.action.fn && opts.action.fn(); } catch (e) { console.error(e); } });
            t.appendChild(b);
        }
        toastBox.appendChild(t);
        timer = setTimeout(() => { close(); opts.onTimeout && opts.onTimeout(); }, opts.timeout || 3000);
        return close;
    }

    // ทำงานจริงหลังหมดเวลา ถ้ากด "เลิกทำ" ทันก็ไม่ทำ — ใช้แทน confirm() กับเรื่องเล็กที่ย้อนได้
    // คืน Promise<boolean>: true = commit แล้ว, false = ผู้ใช้กดเลิกทำ
    function undoable(msg, commit, opts = {}) {
        return new Promise((resolve) => {
            let done = false;
            const finish = (ok) => {
                if (done) return;
                done = true;
                window.removeEventListener('pagehide', onLeave);
                if (ok) Promise.resolve().then(commit).then(() => resolve(true), (e) => { console.error(e); toast('ทำรายการไม่สำเร็จ', { type: 'err' }); opts.onUndo && opts.onUndo(); resolve(false); });
                else { opts.onUndo && opts.onUndo(); resolve(false); }
            };
            const onLeave = () => finish(true);     // ปิดหน้าก่อนหมดเวลา = ถือว่ายืนยัน
            window.addEventListener('pagehide', onLeave);
            toast(msg, {
                timeout: opts.timeout || 5000,
                action: { label: opts.undoLabel || 'เลิกทำ', fn: () => finish(false) },
                onTimeout: () => finish(true),
            });
        });
    }

    // ── Loading Button: ปุ่มที่กดแล้วยิง fetch → หมุน + กดซ้ำไม่ได้ จนกว่าเซิร์ฟเวอร์ตอบ ──
    const BUSY_SPIN_DELAY = 180;   // ตอบเร็วกว่านี้ไม่ต้องโชว์วงหมุน (กันกระพริบ)
    const BUSY_MAX_MS = 20000;     // กันปุ่มค้างถ้า promise ไม่จบ
    let lastClick = { btn: null, t: 0, text: '' };
    let copyClick = lastClick;       // แยกจาก lastClick เพราะ fetch จะ "ยึด" lastClick.btn ไป

    function busy(btn, promise) {
        if (!btn || btn.classList.contains('lux-busy')) return promise;
        btn.classList.add('lux-busy');
        btn.setAttribute('aria-busy', 'true');
        const spinT = setTimeout(() => {
            if (btn.offsetWidth >= 44) btn.classList.add('lux-spin');
        }, BUSY_SPIN_DELAY);
        let released = false;
        const release = () => {
            if (released) return;
            released = true;
            clearTimeout(spinT);
            clearTimeout(capT);
            btn.classList.remove('lux-busy', 'lux-spin');
            btn.removeAttribute('aria-busy');
        };
        const capT = setTimeout(release, BUSY_MAX_MS);
        Promise.resolve(promise).then(release, release);
        return promise;
    }

    function busyEligible(b) {
        if (!b || !b.isConnected || b.disabled || optedOut(b, 'nobusy')) return false;
        if (b.closest('.lux-toast')) return false;
        return b.offsetWidth > 0;
    }

    document.addEventListener('click', (e) => {
        const b = e.target && e.target.closest ? e.target.closest('button,[role=button]') : null;
        if (b && b.classList.contains('lux-busy')) {
            e.preventDefault();
            e.stopImmediatePropagation();
            return;
        }
        if (b) copyClick = lastClick = { btn: b, t: performance.now(), text: b.textContent };
    }, true);

    if (typeof window.fetch === 'function') {
        const origFetch = window.fetch;
        window.fetch = function (...args) {
            const p = origFetch.apply(this, args);
            const b = lastClick.btn;
            // เกาะเฉพาะ fetch แรกที่เกิดภายใน 300ms หลังคลิก; ปล่อยเมื่อได้ response header (stream ยาวไม่ล็อกปุ่ม)
            if (b && performance.now() - lastClick.t < 300 && busyEligible(b)) {
                lastClick = { btn: null, t: 0, text: '' };
                busy(b, p);
            }
            return p;
        };
    }

    // ── Copy feedback: คัดลอกสำเร็จ → ป้าย ✓ เด้งเหนือปุ่ม (ถ้าหน้าไม่ได้เปลี่ยนข้อความปุ่มเอง) ──
    function bubble(text, anchor) {
        const el = document.createElement('div');
        el.className = 'lux-bubble';
        el.textContent = text;
        const r = anchor.getBoundingClientRect();
        el.style.left = Math.min(Math.max(r.left + r.width / 2, 50), innerWidth - 50) + 'px';
        el.style.top = Math.max(r.top - 6, 30) + 'px';
        document.body.appendChild(el);
        setTimeout(() => el.remove(), 1400);
    }
    function copied() {
        const { btn, t, text } = copyClick;
        if (!btn || performance.now() - t > 2000) return;
        setTimeout(() => {
            if (!btn.isConnected || btn.textContent !== text) return;   // หน้าแสดงผลเองแล้ว
            const r = btn.getBoundingClientRect();
            if (r.width && r.bottom > 0 && r.top < innerHeight) bubble('✓ คัดลอกแล้ว', btn);
            else toast('✓ คัดลอกแล้ว', { type: 'ok', timeout: 1500 });
        }, 120);
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
        const origWrite = navigator.clipboard.writeText.bind(navigator.clipboard);
        navigator.clipboard.writeText = function (s) {
            const p = origWrite(s);
            p.then(copied, () => {});
            return p;
        };
    }
    if (document.execCommand) {
        const origExec = document.execCommand.bind(document);
        document.execCommand = function (cmd, ...rest) {
            const ok = origExec(cmd, ...rest);
            if (ok && String(cmd).toLowerCase() === 'copy') copied();
            return ok;
        };
    }

    // ── วางข้อความใต้ช่อง: ถ้าช่องอยู่ในแถว flex ให้ไปวางใต้แถวแทน (ไม่ดันเลย์เอาต์ข้างๆ) ──
    function isRow(el) {
        const cs = getComputedStyle(el);
        return (cs.display.includes('flex') && !cs.flexDirection.startsWith('column')) || cs.display.includes('grid');
    }
    function anchorOf(el) {
        let a = el.parentElement && el.parentElement.classList.contains('lux-pw') ? el.parentElement : el;
        for (let i = 0; i < 3 && a.parentElement && a.parentElement !== document.body && isRow(a.parentElement); i++) a = a.parentElement;
        return a;
    }
    function attachBelow(el, node) {
        const a = anchorOf(el);
        a.insertAdjacentElement('afterend', node);
    }

    // ── Show Password 👁 ────────────────────────────────────────────────────
    const EYE = '<svg viewBox="0 0 24 24"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>';
    const EYE_OFF = '<svg viewBox="0 0 24 24"><path d="M17.9 17.9A10.8 10.8 0 0 1 12 20c-7 0-11-8-11-8a19.8 19.8 0 0 1 5.1-5.9M9.9 4.2A10 10 0 0 1 12 4c7 0 11 8 11 8a19.6 19.6 0 0 1-2.2 3.2M1 1l22 22"/><path d="M14.1 14.1a3 3 0 1 1-4.2-4.2"/></svg>';
    function hasOwnToggle(inp) {
        const scope = inp.parentElement;      // เทียบแค่พี่น้องในแถวเดียวกัน ไม่งั้นไปเจอปุ่มของช่องอื่น
        if (!scope) return false;
        return [...scope.querySelectorAll('button')].some((b) =>
            /eye|reveal|show|toggle-?p|แสดง/i.test(`${b.id} ${b.className} ${b.title} ${b.getAttribute('aria-label') || ''}`));
    }
    function enhancePassword(inp) {
        inp.dataset.lux = '1';
        if (optedOut(inp, 'noeye') || hasOwnToggle(inp)) return;
        const parent = inp.parentElement;
        const wrap = document.createElement('span');
        wrap.className = 'lux-pw';
        const ics = inp.style;
        if (parent && isRow(parent)) {
            wrap.style.flex = ics.flex || getComputedStyle(inp).flex;
            if (ics.minWidth) wrap.style.minWidth = ics.minWidth;
        } else {
            wrap.style.display = 'block';
            if (ics.width && !ics.width.endsWith('%')) wrap.style.width = ics.width;
        }
        ics.flex = '';
        ics.minWidth = '';
        inp.replaceWith(wrap);
        wrap.appendChild(inp);
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'lux-eye';
        b.dataset.luxNobusy = '1';
        b.tabIndex = 0;
        const sync = () => {
            const shown = inp.type === 'text';
            b.innerHTML = shown ? EYE_OFF : EYE;
            b.title = shown ? 'ซ่อนรหัส' : 'แสดงรหัส';
            b.setAttribute('aria-label', b.title);
            b.setAttribute('aria-pressed', String(shown));
        };
        b.addEventListener('mousedown', (e) => e.preventDefault());   // ไม่แย่งโฟกัสจากช่อง
        b.addEventListener('click', () => {
            inp.type = inp.type === 'password' ? 'text' : 'password';
            sync();
        });
        // กลับเป็น password ก่อน submit/ออกจากหน้า เพื่อไม่ให้เบราว์เซอร์จำเป็นข้อความธรรมดา
        if (inp.form) inp.form.addEventListener('submit', () => { inp.type = 'password'; sync(); });
        sync();
        wrap.appendChild(b);
    }

    // ── Character Counter (เฉพาะช่องที่มี maxlength ≥ 20) ──────────────────────
    const TEXTISH = /^(text|search|url|email|tel|)$/;
    function enhanceCounter(el) {
        el.dataset.lux = '1';
        const max = el.maxLength;
        if (!(max >= 20) || optedOut(el, 'nocount')) return;
        if (el.tagName === 'INPUT' && !TEXTISH.test(el.getAttribute('type') || '')) return;
        const c = document.createElement('span');
        c.className = 'lux-count';
        c.setAttribute('aria-live', 'polite');
        const upd = () => {
            const n = el.value.length;
            c.textContent = `${n}/${max}`;
            c.classList.toggle('warn', n >= max * 0.9 && n < max);
            c.classList.toggle('full', n >= max);
            c.hidden = n === 0 && document.activeElement !== el;
        };
        el.addEventListener('input', upd);
        el.addEventListener('focus', upd);
        el.addEventListener('blur', upd);
        attachBelow(el, c);
        upd();
    }

    // ── Inline Validation: แจ้งใต้ช่องตอนออกจากช่อง/กด submit, หายทันทีเมื่อแก้ถูก ───
    const msgs = new WeakMap();
    const dirty = new WeakSet();
    const CONSTRAINED = 'required,pattern,min,max,minlength,maxlength,step'.split(',');
    function validatable(el) {
        if (!el || !/^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) || !el.willValidate) return false;
        if (optedOut(el, 'novalidate') || (el.form && el.form.noValidate && !el.form.hasAttribute('data-lux-validate'))) return false;
        const type = el.getAttribute('type') || '';
        return CONSTRAINED.some((a) => el.hasAttribute(a)) || /^(email|url|number)$/.test(type);
    }
    function showMsg(el) {
        let m = msgs.get(el);
        if (!m || !m.isConnected) {
            m = document.createElement('span');
            m.className = 'lux-msg';
            m.id = 'lux-msg-' + Math.random().toString(36).slice(2, 8);
            msgs.set(el, m);
            attachBelow(el, m);
        }
        m.textContent = el.validationMessage;
        el.classList.add('lux-invalid');
        el.setAttribute('aria-invalid', 'true');
        el.setAttribute('aria-describedby', m.id);
    }
    function clearMsg(el) {
        const m = msgs.get(el);
        if (m) m.remove();
        msgs.delete(el);
        el.classList.remove('lux-invalid');
        el.removeAttribute('aria-invalid');
    }
    document.addEventListener('input', (e) => {
        const el = e.target;
        if (!validatable(el)) return;
        dirty.add(el);
        if (msgs.has(el) && el.validity.valid) clearMsg(el);    // แก้ถูกแล้ว → หายทันที
    }, true);
    document.addEventListener('focusout', (e) => {
        const el = e.target;
        if (!validatable(el) || !dirty.has(el)) return;          // ยังไม่ได้พิมพ์ = ยังไม่ดุ
        if (el.validity.valid) clearMsg(el); else showMsg(el);
    }, true);
    document.addEventListener('invalid', (e) => {                // ตอนกด submit
        if (validatable(e.target)) { dirty.add(e.target); showMsg(e.target); }
    }, true);

    // ── Badge bump: ให้ตัวเลขบนไอคอนเด้งเมื่อค่าเปลี่ยน ──────────────────────────
    function bump(el) {
        if (!el) return;
        el.classList.remove('lux-bump');
        void el.offsetWidth;
        el.classList.add('lux-bump');
    }

    // ── Pull-to-Refresh (เฉพาะเปิดแบบแอป PWA ซึ่งเบราว์เซอร์ไม่มีให้) ─────────────────
    function setupPullToRefresh() {
        const standalone = (window.matchMedia && matchMedia('(display-mode: standalone)').matches) || navigator.standalone;
        if (!standalone || !('ontouchstart' in window) || window.top !== window) return;
        const root = document.scrollingElement || document.documentElement;
        const locked = () => [document.documentElement, document.body].some((n) => n && getComputedStyle(n).overflowY === 'hidden');
        const scrolledAncestor = (el) => {
            for (let n = el; n && n !== document.body; n = n.parentElement) {
                if (n.scrollTop > 0) return true;
                if (/^(INPUT|TEXTAREA|SELECT|CANVAS|VIDEO|IFRAME)$/.test(n.tagName) || n.isContentEditable) return true;
            }
            return false;
        };
        let ind = null, y0 = null, dy = 0;
        const THRESH = 80;
        document.addEventListener('touchstart', (e) => {
            y0 = null;
            if (e.touches.length !== 1 || root.scrollTop > 0 || locked()) return;
            if (optedOut(e.target, 'noptr') || scrolledAncestor(e.target)) return;
            y0 = e.touches[0].clientY;
            dy = 0;
        }, { passive: true });
        document.addEventListener('touchmove', (e) => {
            if (y0 === null) return;
            dy = e.touches[0].clientY - y0;
            if (dy <= 10 || root.scrollTop > 0) { if (ind) ind.style.opacity = 0; return; }
            if (!ind) {
                ind = document.createElement('div');
                ind.className = 'lux-ptr';
                ind.textContent = '↻';
                document.body.appendChild(ind);
            }
            const k = Math.min(dy / THRESH, 1);
            ind.style.opacity = k;
            ind.style.transform = `translateY(${Math.min(dy, THRESH) * 0.6}px) rotate(${k * 270}deg)`;
            ind.classList.toggle('go', k >= 1);
        }, { passive: true });
        document.addEventListener('touchend', () => {
            if (y0 === null) return;
            y0 = null;
            if (dy >= THRESH && ind) {
                ind.textContent = '⟳';
                ind.style.animation = 'lux-rot .7s linear infinite';
                setTimeout(() => location.reload(), 120);
            } else if (ind) {
                ind.style.opacity = 0;
            }
        }, { passive: true });
    }

    // ── สแกนช่องใหม่ (หน้าแบบ SPA สร้าง DOM ทีหลัง) แบบหน่วงเวลา ไม่กินแรง ──────────
    const SEL_PW = 'input[type=password]:not([data-lux])';
    const SEL_COUNT = 'textarea[maxlength]:not([data-lux]),input[maxlength]:not([data-lux]):not([type=password])';
    function scan() {
        document.querySelectorAll(SEL_PW).forEach(enhancePassword);
        document.querySelectorAll(SEL_COUNT).forEach(enhanceCounter);
    }
    let scanQueued = false;
    function queueScan() {
        if (scanQueued) return;
        scanQueued = true;
        setTimeout(() => { scanQueued = false; try { scan(); } catch (e) { console.warn('[lab-ux]', e); } }, 700);
    }

    function init() {
        injectCss();
        try { scan(); } catch (e) { console.warn('[lab-ux]', e); }
        new MutationObserver((list) => {
            for (const m of list) if (m.addedNodes.length) { queueScan(); return; }
        }).observe(document.body, { childList: true, subtree: true });
        setupPullToRefresh();
    }

    window.LabUX = { toast, undoable, busy, bump, scan, version: '20261216-1' };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
    else init();
})();
