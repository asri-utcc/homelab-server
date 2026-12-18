/* ============================================================================
   Lab Dashboard — Mobile Web Push & AI Completion Notification Client
   - Subscribes Android PWA / Desktop browsers to native Web Push (RFC 8291/8292)
   - Controls Telegram + Web Push preferences (/api/push/config)
   - Mounts inside Settings (index.html) AND as quick 🔔 Bell sheet in AI Chat (gemini.html)
   ========================================================================== */
(function () {
    'use strict';

    function urlBase64ToUint8Array(base64String) {
        const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
        const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
        const rawData = atob(base64);
        const outputArray = new Uint8Array(rawData.length);
        for (let i = 0; i < rawData.length; i += 1) {
            outputArray[i] = rawData.charCodeAt(i);
        }
        return outputArray;
    }

    function detectDeviceLabel() {
        const ua = navigator.userAgent || '';
        const isStandalone = window.matchMedia && window.matchMedia('(display-mode: standalone)').matches;
        let os = 'Browser';
        if (/Android/i.test(ua)) os = 'Android';
        else if (/iPhone|iPad|iPod/i.test(ua)) os = 'iOS';
        else if (/Windows/i.test(ua)) os = 'Windows';
        else if (/Mac OS X/i.test(ua)) os = 'macOS';
        else if (/Linux/i.test(ua)) os = 'Linux';
        let br = '';
        if (/Edg\//i.test(ua)) br = 'Edge';
        else if (/Chrome\//i.test(ua)) br = 'Chrome';
        else if (/Firefox\//i.test(ua)) br = 'Firefox';
        else if (/Safari\//i.test(ua)) br = 'Safari';
        return `${os}${br ? ' ' + br : ''}${isStandalone ? ' (PWA)' : ''}`;
    }

    async function ensureServiceWorker() {
        if (!('serviceWorker' in navigator)) return null;
        try {
            let reg = await navigator.serviceWorker.getRegistration('/');
            if (!reg) reg = await navigator.serviceWorker.register('/sw.js');
            await navigator.serviceWorker.ready;
            return reg;
        } catch (_) {
            return null;
        }
    }

    function isHomelabAndroidApp() {
        return Boolean(window.HomelabAndroid) || /HomelabAndroid/i.test(navigator.userAgent || '');
    }

    function isPushSupported() {
        return ('serviceWorker' in navigator) && ('PushManager' in window) && ('Notification' in window) && window.isSecureContext;
    }

    async function getCurrentSubscription() {
        if (!isPushSupported()) return null;
        try {
            const reg = await ensureServiceWorker();
            if (!reg || !reg.pushManager) return null;
            return await reg.pushManager.getSubscription();
        } catch (_) {
            return null;
        }
    }

    async function fetchServerState() {
        const res = await fetch('/api/push/config', { cache: 'no-store', credentials: 'same-origin' });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return await res.json();
    }

    async function getState() {
        const supported = isPushSupported();
        const permission = ('Notification' in window) ? Notification.permission : 'unsupported';
        const [sub, srv] = await Promise.all([
            supported ? getCurrentSubscription() : Promise.resolve(null),
            fetchServerState().catch(() => null),
        ]);
        return {
            isNativeApp: isHomelabAndroidApp(),
            nativePermGranted: (window.HomelabAndroid && typeof window.HomelabAndroid.isNotificationGranted === 'function')
                ? Boolean(window.HomelabAndroid.isNotificationGranted())
                : null,
            nativeStats: (srv && srv.native) || { activeClients: 0, devices: [] },
            supported,
            secure: Boolean(window.isSecureContext),
            permission,
            subscribed: Boolean(sub && sub.endpoint),
            endpoint: sub ? sub.endpoint : null,
            config: (srv && srv.config) || { webPushEnabled: true, nativeAppEnabled: true, telegramEnabled: true, minDurationSec: 8, notifyOnError: true },
            vapidPublicKey: (srv && srv.vapidPublicKey) || '',
            subscriptions: (srv && Array.isArray(srv.subscriptions)) ? srv.subscriptions : [],
        };
    }

    async function enableOnThisDevice() {
        if (!window.isSecureContext) {
            throw new Error('ต้องเปิดผ่าน HTTPS (เช่น https://homelab.tail285279.ts.net) จึงจะเปิดแจ้งเตือนมือถือได้');
        }
        if (!isPushSupported()) {
            throw new Error('เบราว์เซอร์นี้ไม่รองรับ Web Push (แนะนำติดตั้ง PWA บน Android Chrome)');
        }
        const perm = await Notification.requestPermission();
        if (perm !== 'granted') {
            throw new Error(perm === 'denied'
                ? 'เบราว์เซอร์บล็อกการแจ้งเตือนไว้ — กรุณาเปิดอนุญาตในการตั้งค่าแอป/ไซต์ของ Android'
                : 'ยังไม่ได้กดอนุญาตการแจ้งเตือน');
        }
        const reg = await ensureServiceWorker();
        if (!reg || !reg.pushManager) throw new Error('Service Worker ยังไม่พร้อมใช้งาน');

        const keyRes = await fetch('/api/push/vapid-public-key', { cache: 'no-store', credentials: 'same-origin' });
        const keyData = await keyRes.json();
        if (!keyData || !keyData.publicKey) throw new Error('ไม่พบ VAPID Public Key จากเซิร์ฟเวอร์');

        let sub = await reg.pushManager.getSubscription();
        if (sub) {
            // Re-sync existing subscription to server
            try {
                const existingKey = sub.options && sub.options.applicationServerKey;
                const wantedKey = urlBase64ToUint8Array(keyData.publicKey);
                if (existingKey && existingKey.byteLength === wantedKey.byteLength) {
                    const a = new Uint8Array(existingKey);
                    let same = true;
                    for (let i = 0; i < a.length; i += 1) if (a[i] !== wantedKey[i]) { same = false; break; }
                    if (!same) {
                        await sub.unsubscribe().catch(() => {});
                        sub = null;
                    }
                }
            } catch (_) {}
        }
        if (!sub) {
            sub = await reg.pushManager.subscribe({
                userVisibleOnly: true,
                applicationServerKey: urlBase64ToUint8Array(keyData.publicKey),
            });
        }
        const saveRes = await fetch('/api/push/subscribe', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            credentials: 'same-origin',
            body: JSON.stringify({
                subscription: sub.toJSON(),
                label: detectDeviceLabel(),
            }),
        });
        const saveData = await saveRes.json();
        if (!saveRes.ok || !saveData.ok) throw new Error((saveData && saveData.error) || 'บันทึก Subscription ไม่สำเร็จ');
        return saveData;
    }

    async function disableOnThisDevice() {
        const sub = await getCurrentSubscription();
        const endpoint = sub ? sub.endpoint : '';
        if (sub) await sub.unsubscribe().catch(() => {});
        if (endpoint) {
            await fetch('/api/push/unsubscribe', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                credentials: 'same-origin',
                body: JSON.stringify({ endpoint }),
            }).catch(() => {});
        }
        return { ok: true };
    }

    async function saveConfig(patch) {
        const res = await fetch('/api/push/config', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            credentials: 'same-origin',
            body: JSON.stringify(patch || {}),
        });
        const data = await res.json();
        if (!res.ok || !data.ok) throw new Error((data && data.error) || 'บันทึกตั้งค่าไม่สำเร็จ');
        return data.config;
    }

    async function sendTest(channel = 'all') {
        const res = await fetch('/api/push/test', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            credentials: 'same-origin',
            body: JSON.stringify({ channel }),
        });
        const data = await res.json();
        if (!res.ok || !data.ok) throw new Error((data && data.error) || 'ส่งทดสอบไม่สำเร็จ');
        return data;
    }

    function esc(s) {
        return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({
            '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
        }[c]));
    }

    // ── Mount Settings Card (index.html Group 6) ────────────────────────────
    async function mountSettingsCard(container, notifyFn) {
        if (!container) return;
        const notify = typeof notifyFn === 'function' ? notifyFn : () => {};

        const render = async () => {
            const st = await getState();
            const cfg = st.config || {};
            const devCount = st.subscriptions.length;
            const nativeClients = (st.nativeStats && st.nativeStats.activeClients) || 0;
            const statusText = st.isNativeApp
                ? (st.nativePermGranted === false
                    ? '⚠️ แอป Android ยังไม่ได้รับสิทธิ์การแจ้งเตือน — กรุณากดเปิดสิทธิ์ด้านขวา'
                    : (nativeClients > 0
                        ? `🟢 แจ้งเตือน Native แอป Android ทำงานอยู่ (${nativeClients} ช่องทางเชื่อมต่อสด)`
                        : '🟡 แอป Android พร้อมรับแจ้งเตือน (กำลังเชื่อมต่อช่องทางเบื้องหลัง...)'))
                : !st.secure
                    ? '⚠️ ต้องเปิดผ่าน HTTPS เพื่อใช้งานแจ้งเตือนมือถือ'
                    : !st.supported
                        ? `ℹ️ เบราว์เซอร์นี้ไม่รองรับ Web Push (แอป Android เชื่อมต่ออยู่ ${nativeClients} เครื่อง)`
                        : st.subscribed
                            ? `🟢 เครื่องนี้เปิดรับแจ้งเตือนแล้ว (PWA ${devCount} · แอป Android ${nativeClients})`
                            : st.permission === 'denied'
                                ? '🔴 แอป/เบราว์เซอร์ถูกปิดสิทธิ์แจ้งเตือนอยู่'
                                : `⚪ เครื่องนี้ยังไม่เปิดรับ Push (PWA ${devCount} · แอป Android ${nativeClients})`;

            container.innerHTML = `
                <div style="display:flex;flex-direction:column;gap:12px;">
                    <div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px;padding:10px 12px;border-radius:10px;background:rgba(56,189,248,0.08);border:1px solid rgba(56,189,248,0.22);">
                        <div style="font-size:12.5px;line-height:1.45;">
                            <div style="font-weight:700;color:var(--ink-1);">${st.isNativeApp ? '📱 แจ้งเตือน Native แอป Homelab Android' : '📱 แจ้งเตือนมือถือ (Android App & PWA Push)'}</div>
                            <div style="font-size:11.5px;color:var(--ink-muted);margin-top:2px;">${esc(statusText)}</div>
                        </div>
                        <div style="display:flex;gap:8px;flex-wrap:wrap;">
                            ${st.isNativeApp && st.nativePermGranted === false
                                ? '<button type="button" class="btn btn--primary btn--sm" data-push-act="native-perm">🔔 เปิดสิทธิ์แจ้งเตือนแอป</button>'
                                : ''}
                            ${!st.isNativeApp && st.supported ? (
                                st.subscribed
                                    ? '<button type="button" class="btn btn--sm" data-push-act="disable">🔕 ปิดเครื่องนี้</button>'
                                    : '<button type="button" class="btn btn--primary btn--sm" data-push-act="enable">🔔 เปิดแจ้งเตือนบนเครื่องนี้</button>'
                            ) : ''}
                            <button type="button" class="btn btn--sm" data-push-act="test">🧪 ทดสอบแจ้งเตือน</button>
                        </div>
                    </div>

                    <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:10px;">
                        <label style="display:flex;align-items:center;gap:8px;font-size:12.5px;cursor:pointer;padding:8px 10px;border-radius:8px;border:1px solid var(--border);">
                            <input type="checkbox" data-push-cfg="nativeAppEnabled" ${cfg.nativeAppEnabled !== false ? 'checked' : ''}>
                            <span>📱 ส่งแจ้งเตือนเข้าแอป Android Native</span>
                        </label>
                        <label style="display:flex;align-items:center;gap:8px;font-size:12.5px;cursor:pointer;padding:8px 10px;border-radius:8px;border:1px solid var(--border);">
                            <input type="checkbox" data-push-cfg="webPushEnabled" ${cfg.webPushEnabled !== false ? 'checked' : ''}>
                            <span>📲 ส่ง Web Push (PWA/เบราว์เซอร์)</span>
                        </label>
                        <label style="display:flex;align-items:center;gap:8px;font-size:12.5px;cursor:pointer;padding:8px 10px;border-radius:8px;border:1px solid var(--border);">
                            <input type="checkbox" data-push-cfg="telegramEnabled" ${cfg.telegramEnabled !== false ? 'checked' : ''}>
                            <span>✈️ ส่งเข้า Telegram เมื่อ AI ทำเสร็จ</span>
                        </label>
                    </div>

                    <div style="display:flex;flex-wrap:wrap;align-items:center;gap:10px;font-size:12.5px;">
                        <span style="color:var(--ink-muted);">⏱ แจ้งเตือนเมื่อ AI ทำงานนานอย่างน้อย:</span>
                        <select class="input" data-push-cfg="minDurationSec" style="width:auto;padding:5px 10px;">
                            <option value="0" ${Number(cfg.minDurationSec) === 0 ? 'selected' : ''}>แจ้งเตือนทุกครั้ง (0 วิ)</option>
                            <option value="8" ${Number(cfg.minDurationSec) === 8 ? 'selected' : ''}>ตั้งแต่ 8 วินาทีขึ้นไป (แนะนำ)</option>
                            <option value="15" ${Number(cfg.minDurationSec) === 15 ? 'selected' : ''}>ตั้งแต่ 15 วินาทีขึ้นไป</option>
                            <option value="30" ${Number(cfg.minDurationSec) === 30 ? 'selected' : ''}>เฉพาะงานหนัก 30 วินาที+</option>
                        </select>
                        <span style="font-size:11px;color:var(--ink-muted);">* แจ้งเตือนทำงานแม้ปิดแอปหรือล็อกหน้าจอ</span>
                    </div>
                </div>
            `;

            container.querySelector('[data-push-act="enable"]')?.addEventListener('click', async (ev) => {
                const btn = ev.currentTarget;
                btn.disabled = true;
                try {
                    await enableOnThisDevice();
                    notify('🔔 เปิดแจ้งเตือนบนเครื่องนี้เรียบร้อยแล้ว!');
                    await render();
                } catch (e) {
                    notify('❌ ' + e.message);
                    btn.disabled = false;
                }
            });

            container.querySelector('[data-push-act="disable"]')?.addEventListener('click', async (ev) => {
                ev.currentTarget.disabled = true;
                await disableOnThisDevice();
                notify('🔕 ปิดรับ Push บนเครื่องนี้แล้ว');
                await render();
            });

            container.querySelector('[data-push-act="native-perm"]')?.addEventListener('click', async () => {
                if (window.HomelabAndroid && typeof window.HomelabAndroid.requestNotificationPermission === 'function') {
                    window.HomelabAndroid.requestNotificationPermission();
                    notify('🔔 กรุณากดอนุญาตการแจ้งเตือนในหน้าต่าง Android');
                    setTimeout(render, 2000);
                }
            });

            container.querySelector('[data-push-act="test"]')?.addEventListener('click', async (ev) => {
                const btn = ev.currentTarget;
                btn.disabled = true;
                try {
                    const r = await sendTest('all');
                    const nSent = r.results && r.results.native ? r.results.native.deliveredLive : 0;
                    const pSent = r.results && r.results.push ? r.results.push.sent : 0;
                    const tgOk = r.results && r.results.telegram && r.results.telegram.ok;
                    notify(`✅ ส่งทดสอบแล้ว (แอป Android: ${nSent} · PWA: ${pSent} · Telegram: ${tgOk ? 'OK' : 'ข้าม/ผิดพลาด'})`);
                } catch (e) {
                    notify('❌ ' + e.message);
                } finally {
                    btn.disabled = false;
                }
            });

            container.querySelectorAll('[data-push-cfg]').forEach((el) => {
                el.addEventListener('change', async () => {
                    const key = el.dataset.pushCfg;
                    const val = el.type === 'checkbox' ? el.checked : Number(el.value);
                    try {
                        await saveConfig({ [key]: val });
                        notify('💾 บันทึกการตั้งค่าแจ้งเตือน AI แล้ว');
                    } catch (e) {
                        notify('❌ ' + e.message);
                    }
                });
            });
        };

        await render();
    }

    // ── Quick 🔔 Bell Modal for AI Chat (gemini.html) ───────────────────────
    function mountChatBell(buttons) {
        const btnList = (Array.isArray(buttons) ? buttons : [buttons]).filter(Boolean);
        if (!btnList.length) return;

        let modal = document.getElementById('homelab-push-modal');
        if (!modal) {
            modal = document.createElement('div');
            modal.id = 'homelab-push-modal';
            modal.style.cssText = 'position:fixed;inset:0;z-index:9999;display:none;align-items:center;justify-content:center;background:rgba(3,7,18,0.68);backdrop-filter:blur(6px);padding:16px;';
            modal.innerHTML = `
                <div style="width:min(440px,100%);background:#0d1526;border:1px solid rgba(56,189,248,0.32);border-radius:16px;padding:16px;color:#e2e8f0;box-shadow:0 20px 50px rgba(0,0,0,0.55);">
                    <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:12px;">
                        <strong style="font-size:15px;">🔔 แจ้งเตือนเมื่อ AI ทำงานเสร็จ</strong>
                        <button type="button" id="hl-push-close" style="background:transparent;border:none;color:#94a3b8;font-size:18px;cursor:pointer;padding:2px 6px;">✕</button>
                    </div>
                    <div id="hl-push-body" style="font-size:13px;">กำลังโหลด…</div>
                    <div id="hl-push-msg" style="margin-top:10px;font-size:12px;color:#38bdf8;min-height:16px;"></div>
                </div>
            `;
            document.body.appendChild(modal);
            modal.addEventListener('click', (e) => { if (e.target === modal) modal.style.display = 'none'; });
            modal.querySelector('#hl-push-close').addEventListener('click', () => { modal.style.display = 'none'; });
        }

        const updateDots = async () => {
            try {
                const st = await getState();
                const nativeOnline = st.isNativeApp && st.nativePermGranted !== false && ((st.nativeStats && st.nativeStats.activeClients) > 0 || st.config.nativeAppEnabled !== false);
                const active = nativeOnline || st.subscribed || (st.config && st.config.telegramEnabled);
                btnList.forEach((b) => {
                    b.dataset.pushActive = active ? '1' : '0';
                    const dot = b.querySelector('.push-dot');
                    if (dot) dot.style.background = (nativeOnline || st.subscribed) ? '#34d399' : (active ? '#38bdf8' : '#64748b');
                    b.title = nativeOnline
                        ? 'แจ้งเตือน Native แอป Android เปิดอยู่ (แตะเพื่อตั้งค่า)'
                        : st.subscribed
                            ? 'แจ้งเตือนมือถือเปิดอยู่ (แตะเพื่อตั้งค่า)'
                            : 'ตั้งค่าแจ้งเตือนเข้ามือถือเมื่อ AI ทำงานเสร็จ';
                });
            } catch (_) {}
        };

        const openModal = async () => {
            modal.style.display = 'flex';
            const body = modal.querySelector('#hl-push-body');
            const msgEl = modal.querySelector('#hl-push-msg');
            msgEl.textContent = '';
            await mountSettingsCard(body, (m) => {
                msgEl.textContent = m;
                updateDots();
            });
        };

        btnList.forEach((b) => b.addEventListener('click', openModal));
        // Defer initial SW registration & dot sync so chat paints first
        setTimeout(() => {
            ensureServiceWorker().then(updateDots);
        }, 900);
    }

    window.HomelabPush = {
        getState,
        enableOnThisDevice,
        disableOnThisDevice,
        saveConfig,
        sendTest,
        mountSettingsCard,
        mountChatBell,
        ensureServiceWorker,
    };
})();
