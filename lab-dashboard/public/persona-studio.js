/* ── Homelab AI Persona Studio (Shared UI Component) ─────────────────────────
 * ใช้ร่วมกันใน /settings (settings.html) และ /#settings (index.html + app.js)
 * รองรับ: สลับตัวตน 1 คลิก · ทดสอบเสียงพูด · แก้ไขตัวตน · สร้างตัวตนใหม่ในอนาคต
 * Broadcast การสลับตัวตนข้ามแท็บผ่าน BroadcastChannel('homelab-persona')
 */
(function () {
    'use strict';

    const CHANNEL_NAME = 'homelab-persona';
    const bc = (typeof BroadcastChannel !== 'undefined') ? new BroadcastChannel(CHANNEL_NAME) : null;

    const EMOJI_PRESETS = ['🎩', '🔥', '🤖', '🧠', '🦊', '🐉', '⚡', '🕶️', '🦉', '⚔️', '🎙️', '☕'];
    const ACCENT_PRESETS = ['#00e5ff', '#ff6b2b', '#a78bfa', '#34d399', '#fbbf24', '#f43f5e', '#38bdf8', '#fb7185'];

    let state = {
        activeId: 'wahid',
        active: null,
        personas: [],
        voices: { live: [], lite: [], edge: [] },
        loaded: false,
    };
    const mountedHosts = new Set();
    let stylesInjected = false;
    let activeAudio = null;

    function esc(s) {
        return String(s == null ? '' : s)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;');
    }

    function injectStyles() {
        if (stylesInjected) return;
        stylesInjected = true;
        const css = `
.ps-root { display: flex; flex-direction: column; gap: 16px; }
.ps-spotlight {
    position: relative;
    display: flex; align-items: center; justify-content: space-between; gap: 16px; flex-wrap: wrap;
    padding: 18px 20px;
    border-radius: 12px;
    border: 1px solid var(--ps-accent, #00e5ff);
    border-left: 5px solid var(--ps-accent, #00e5ff);
    background: linear-gradient(125deg, color-mix(in srgb, var(--ps-accent, #00e5ff) 14%, rgba(6,18,28,0.94)) 0%, rgba(6,18,28,0.92) 68%);
    box-shadow: 0 8px 28px rgba(0, 0, 0, 0.28);
}
.ps-spot-left { display: flex; align-items: center; gap: 16px; min-width: 0; flex: 1; }
.ps-spot-avatar {
    width: 58px; height: 58px; flex: 0 0 58px;
    display: flex; align-items: center; justify-content: center;
    font-size: 30px; border-radius: 14px;
    background: color-mix(in srgb, var(--ps-accent, #00e5ff) 18%, rgba(2,10,16,0.9));
    border: 1px solid color-mix(in srgb, var(--ps-accent, #00e5ff) 55%, transparent);
    box-shadow: 0 0 18px color-mix(in srgb, var(--ps-accent, #00e5ff) 25%, transparent);
}
.ps-spot-meta { min-width: 0; flex: 1; }
.ps-spot-title-row { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.ps-spot-name { font-size: 19px; font-weight: 800; color: #f0faff; letter-spacing: 0.01em; }
.ps-spot-role { font-size: 12.5px; color: var(--ps-accent, #00e5ff); font-weight: 600; }
.ps-spot-pill {
    font-size: 11px; font-weight: 700; padding: 2px 8px; border-radius: 999px;
    background: color-mix(in srgb, var(--ps-accent, #00e5ff) 22%, transparent);
    border: 1px solid color-mix(in srgb, var(--ps-accent, #00e5ff) 55%, transparent);
    color: #fff;
}
.ps-spot-tagline { font-size: 13px; color: rgba(226,244,252,0.82); margin-top: 4px; line-height: 1.45; }
.ps-spot-specs { display: flex; gap: 10px; flex-wrap: wrap; margin-top: 8px; font-size: 11.5px; color: rgba(162,202,220,0.9); font-family: var(--mono, var(--fx-mono, monospace)); }
.ps-spot-actions { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; }

.ps-toolbar {
    display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap;
}
.ps-toolbar-title { font-size: 14px; font-weight: 700; color: var(--ink, var(--ink-1, #e6f4f8)); }
.ps-toolbar-sub { font-size: 12px; color: var(--ink-muted, #7aa3b8); }

.ps-grid {
    display: grid; grid-template-columns: repeat(auto-fill, minmax(290px, 1fr)); gap: 14px;
}
.ps-card {
    position: relative;
    display: flex; flex-direction: column; justify-content: space-between; gap: 12px;
    padding: 16px;
    border-radius: 12px;
    background: var(--panel, var(--surface-1, rgba(8,22,34,0.92)));
    border: 1px solid var(--border, rgba(0,229,255,0.22));
    transition: border-color .16s ease, box-shadow .16s ease;
}
.ps-card.is-active {
    border-color: var(--card-accent, #00e5ff);
    box-shadow: 0 0 0 1px color-mix(in srgb, var(--card-accent, #00e5ff) 45%, transparent), 0 10px 24px rgba(0,0,0,0.25);
}
.ps-card-top { display: flex; align-items: flex-start; gap: 12px; }
.ps-card-emoji {
    width: 44px; height: 44px; flex: 0 0 44px;
    display: flex; align-items: center; justify-content: center;
    font-size: 24px; border-radius: 10px;
    background: color-mix(in srgb, var(--card-accent, #00e5ff) 14%, rgba(2,10,16,0.85));
    border: 1px solid color-mix(in srgb, var(--card-accent, #00e5ff) 42%, transparent);
}
.ps-card-head { flex: 1; min-width: 0; }
.ps-card-name-row { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.ps-card-name { font-size: 15.5px; font-weight: 800; color: var(--ink, var(--ink-1, #e6f4f8)); }
.ps-card-id { font-size: 11px; font-family: var(--mono, var(--fx-mono, monospace)); color: var(--ink-muted, #7aa3b8); }
.ps-card-short { font-size: 12px; font-weight: 600; color: var(--card-accent, #00e5ff); margin-top: 2px; }
.ps-card-tagline { font-size: 12.5px; color: var(--ink-muted, #9ec0d1); line-height: 1.5; margin-top: 6px; }
.ps-card-chips { display: flex; gap: 6px; flex-wrap: wrap; }
.ps-chip {
    font-size: 11px; padding: 3px 8px; border-radius: 6px;
    background: rgba(255,255,255,0.04); border: 1px solid rgba(255,255,255,0.1);
    color: var(--ink-muted, #9ec0d1); font-family: var(--mono, var(--fx-mono, monospace));
}
.ps-card-foot { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; padding-top: 8px; border-top: 1px solid rgba(255,255,255,0.07); }

.ps-btn {
    padding: 7px 12px; border-radius: 8px; cursor: pointer;
    font: 600 12.5px/1.2 inherit;
    border: 1px solid rgba(255,255,255,0.16);
    background: rgba(255,255,255,0.05);
    color: var(--ink, var(--ink-1, #e6f4f8));
    display: inline-flex; align-items: center; justify-content: center; gap: 6px;
    transition: background .14s, border-color .14s, transform .08s;
}
.ps-btn:hover { background: rgba(255,255,255,0.1); }
.ps-btn:active { transform: translateY(1px); }
.ps-btn:disabled { opacity: 0.55; cursor: not-allowed; }
.ps-btn-primary {
    background: color-mix(in srgb, var(--btn-accent, #00e5ff) 20%, rgba(4,16,26,0.9));
    border-color: var(--btn-accent, #00e5ff);
    color: #fff;
}
.ps-btn-primary:hover {
    background: color-mix(in srgb, var(--btn-accent, #00e5ff) 32%, rgba(4,16,26,0.9));
}
.ps-btn-active-tag {
    background: rgba(52,211,153,0.16); border-color: rgba(52,211,153,0.55); color: #6ee7b7;
    cursor: default;
}
.ps-btn-danger {
    background: rgba(248,113,113,0.12); border-color: rgba(248,113,113,0.45); color: #fca5a5;
}
.ps-btn-danger:hover { background: rgba(248,113,113,0.22); }
.ps-btn-grow { flex: 1; }

.ps-guide {
    display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 10px;
    padding: 14px 16px; border-radius: 12px;
    background: rgba(255,255,255,0.025);
    border: 1px dashed rgba(0,229,255,0.24);
    font-size: 12px; color: var(--ink-muted, #8db4c7); line-height: 1.55;
}
.ps-guide strong { color: var(--ink, var(--ink-1, #e6f4f8)); display: block; margin-bottom: 3px; }
.ps-guide code {
    font-family: var(--mono, var(--fx-mono, monospace));
    background: rgba(0,229,255,0.1); color: #7aefff;
    padding: 1px 5px; border-radius: 4px; font-size: 11px;
}

/* Modal Editor */
.ps-modal-backdrop {
    position: fixed; inset: 0; z-index: 9999;
    background: rgba(2, 8, 14, 0.78); backdrop-filter: blur(8px);
    display: flex; align-items: center; justify-content: center; padding: 16px;
}
.ps-modal {
    width: 100%; max-width: 720px; max-height: 90vh;
    display: flex; flex-direction: column;
    background: #071622; color: #e6f4f8;
    border: 1px solid rgba(0,229,255,0.32); border-radius: 14px;
    box-shadow: 0 24px 64px rgba(0,0,0,0.65); overflow: hidden;
}
.ps-modal-head {
    display: flex; align-items: center; justify-content: space-between; gap: 12px;
    padding: 14px 18px; border-bottom: 1px solid rgba(255,255,255,0.1);
    background: rgba(0,229,255,0.05);
}
.ps-modal-head h3 { margin: 0; font-size: 16px; font-weight: 800; }
.ps-modal-body {
    padding: 16px 18px; overflow-y: auto; display: flex; flex-direction: column; gap: 14px;
}
.ps-modal-foot {
    padding: 12px 18px; border-top: 1px solid rgba(255,255,255,0.1);
    display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap;
    background: rgba(3,10,16,0.9);
}
.ps-form-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }
@media (max-width: 600px) { .ps-form-grid { grid-template-columns: 1fr; } }
.ps-field { display: flex; flex-direction: column; gap: 5px; }
.ps-field.full { grid-column: 1 / -1; }
.ps-field label { font-size: 12px; font-weight: 700; color: #9fd0e3; }
.ps-field input, .ps-field select, .ps-field textarea {
    width: 100%; box-sizing: border-box;
    padding: 8px 10px; border-radius: 8px;
    border: 1px solid rgba(0,229,255,0.25); background: rgba(2,10,16,0.85);
    color: #eaf8ff; font: inherit; font-size: 13px;
}
.ps-field textarea { resize: vertical; min-height: 78px; line-height: 1.5; }
.ps-field input:focus, .ps-field select:focus, .ps-field textarea:focus {
    outline: none; border-color: #00e5ff; box-shadow: 0 0 0 2px rgba(0,229,255,0.16);
}
.ps-field-hint { font-size: 11px; color: #6e9cb2; }
.ps-picker-row { display: flex; gap: 6px; flex-wrap: wrap; align-items: center; }
.ps-emoji-btn {
    width: 32px; height: 32px; border-radius: 7px; border: 1px solid rgba(255,255,255,0.14);
    background: rgba(255,255,255,0.04); font-size: 16px; cursor: pointer;
}
.ps-emoji-btn.on { border-color: #00e5ff; background: rgba(0,229,255,0.18); }
.ps-swatch {
    width: 24px; height: 24px; border-radius: 50%; border: 2px solid transparent; cursor: pointer;
}
.ps-swatch.on { border-color: #fff; transform: scale(1.1); }
.ps-sec-label {
    font-size: 12.5px; font-weight: 800; color: #00e5ff;
    padding-bottom: 4px; border-bottom: 1px solid rgba(0,229,255,0.18);
    margin-top: 4px;
}
`;
        const el = document.createElement('style');
        el.id = 'persona-studio-styles';
        el.textContent = css;
        document.head.appendChild(el);
    }

    function notify(msg, type = 'ok', opts = {}) {
        if (typeof opts.notify === 'function') {
            opts.notify(msg, type);
            return;
        }
        if (window.LabUX && typeof window.LabUX.toast === 'function') {
            window.LabUX.toast(msg, type === 'err' ? 'error' : 'success');
            return;
        }
        console.log('[PersonaStudio]', msg);
    }

    function broadcastPersona(persona) {
        try {
            window.dispatchEvent(new CustomEvent('homelab:persona-changed', { detail: persona }));
        } catch (_) {}
        try {
            if (bc) bc.postMessage({ type: 'persona-changed', persona });
        } catch (_) {}
    }

    if (bc) {
        bc.onmessage = (ev) => {
            if (ev && ev.data && ev.data.type === 'persona-changed') {
                loadPersonas().then(() => renderAll());
            }
        };
    }

    async function loadPersonas() {
        const res = await fetch('/api/personas', { cache: 'no-store' });
        const data = await res.json();
        if (!res.ok || !data.ok) throw new Error(data.error || 'โหลดข้อมูลตัวตนไม่สำเร็จ');
        state.activeId = data.activeId;
        state.active = data.active;
        state.personas = data.personas || [];
        state.voices = data.voices || { live: [], lite: [], edge: [] };
        state.loaded = true;
        return state;
    }

    async function switchPersona(id, opts = {}) {
        const res = await fetch('/api/personas/active', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ id, syncVoice: true, source: 'settings-ui' }),
        });
        const data = await res.json();
        if (!res.ok || !data.ok) throw new Error(data.error || 'สลับตัวตนไม่สำเร็จ');
        state.activeId = data.activeId;
        state.active = data.active;
        if (Array.isArray(data.personas)) state.personas = data.personas;
        // Sync client localStorage TTS voice immediately
        if (data.active && data.active.voice && data.active.voice.ttsVoice) {
            try {
                if (window.LabPrefs && typeof window.LabPrefs.set === 'function') {
                    window.LabPrefs.set('core_tts_voice', data.active.voice.ttsVoice);
                } else {
                    localStorage.setItem('core_tts_voice', data.active.voice.ttsVoice);
                }
            } catch (_) {}
        }
        broadcastPersona(data.active);
        renderAll();
        notify(`${data.active.emoji} สลับตัวตนเป็น "${data.active.name}" พร้อมซิงก์เสียงแล้ว`, 'ok', opts);
        if (typeof opts.onSwitch === 'function') opts.onSwitch(data.active);
        return data.active;
    }

    async function testVoice(persona, btnEl, opts = {}) {
        if (!persona) return;
        if (activeAudio) {
            try { activeAudio.pause(); } catch (_) {}
            activeAudio = null;
        }
        const voice = (persona.voice && (persona.voice.ttsVoice || persona.voice.liteVoice)) || 'vachana:th_m_1';
        const speed = (persona.voice && persona.voice.speed) || 1.0;
        const text = persona.testTtsPhrase || persona.greetingCall || `สวัสดี นี่คือ ${persona.name}`;
        const prev = btnEl ? btnEl.textContent : '';
        if (btnEl) { btnEl.disabled = true; btnEl.textContent = '⏳ กำลังสังเคราะห์เสียง...'; }
        try {
            const res = await fetch('/api/tts', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ text, voice: voice === 'device' ? 'vachana:th_m_1' : voice, speed }),
            });
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
            const blob = await res.blob();
            const url = URL.createObjectURL(blob);
            const audio = new Audio(url);
            activeAudio = audio;
            audio.onended = () => URL.revokeObjectURL(url);
            await audio.play();
        } catch (err) {
            notify('ทดสอบเสียงไม่สำเร็จ: ' + err.message, 'err', opts);
        } finally {
            if (btnEl) { btnEl.disabled = false; btnEl.textContent = prev || '🔊 ลองเสียง'; }
        }
    }

    function openEditorModal(personaOrNull, opts = {}) {
        const isEdit = Boolean(personaOrNull);
        const p = personaOrNull ? JSON.parse(JSON.stringify(personaOrNull)) : {
            id: '',
            builtin: false,
            name: '',
            englishName: '',
            shortTitle: '',
            tagline: '',
            emoji: '🤖',
            accent: '#a78bfa',
            callerName: '',
            userTitle: 'คุณ',
            selfPronoun: 'ผม',
            gender: 'male',
            aliases: [],
            voice: {
                liveVoice: 'Puck',
                liteVoice: 'vachana:th_m_2',
                ttsVoice: 'vachana:th_m_2',
                edgeVoice: 'th-TH-NiwatNeural',
                speed: 1.0,
            },
            chatPrompt: '',
            voicePrompt: '',
            wakeupPrompt: '',
            greetingChat: '',
            greetingCall: '',
            testTtsPhrase: '',
            switchAckChat: '',
            switchAckCall: '',
        };

        const existingModal = document.getElementById('ps-editor-backdrop');
        if (existingModal) existingModal.remove();

        const backdrop = document.createElement('div');
        backdrop.id = 'ps-editor-backdrop';
        backdrop.className = 'ps-modal-backdrop';

        const liveOpts = (state.voices.live || []).map((v) =>
            `<option value="${esc(v.id)}" ${p.voice.liveVoice === v.id ? 'selected' : ''}>${esc(v.label)}</option>`
        ).join('');
        const liteOpts = (state.voices.lite || []).map((v) =>
            `<option value="${esc(v.id)}" ${p.voice.liteVoice === v.id ? 'selected' : ''}>${esc(v.label)}</option>`
        ).join('');

        backdrop.innerHTML = `
<div class="ps-modal" role="dialog" aria-modal="true" aria-label="${isEdit ? 'แก้ไขตัวตน' : 'สร้างตัวตนใหม่'}">
    <div class="ps-modal-head">
        <h3>${isEdit ? `✏️ ปรับแต่งตัวตน: ${esc(p.emoji)} ${esc(p.name)}` : '➕ สร้างตัวตนผู้ช่วยใหม่'}</h3>
        <button type="button" class="ps-btn" data-ps-close>✕ ปิด</button>
    </div>
    <div class="ps-modal-body">
        <div class="ps-sec-label">1. ข้อมูลพื้นฐานและบุคลิกภายนอก</div>
        <div class="ps-form-grid">
            <div class="ps-field">
                <label>ชื่อตัวตน *</label>
                <input type="text" name="name" value="${esc(p.name)}" placeholder="เช่น ลุงตู่สายฮา, เจ๊แก้ว, จาร์วิส" autocomplete="off" data-lpignore="true">
            </div>
            <div class="ps-field">
                <label>ชื่ออังกฤษ / รหัสอ้างอิง</label>
                <input type="text" name="englishName" value="${esc(p.englishName)}" placeholder="เช่น Jarvis" autocomplete="off" data-lpignore="true">
            </div>
            <div class="ps-field">
                <label>บทบาท / ฉายาสั้น</label>
                <input type="text" name="shortTitle" value="${esc(p.shortTitle)}" placeholder="เช่น เพื่อนสนิทปากร้ายแต่ใจถึง" autocomplete="off" data-lpignore="true">
            </div>
            <div class="ps-field">
                <label>ชื่อผู้โทรบนหน้าจอสายเข้า</label>
                <input type="text" name="callerName" value="${esc(p.callerName)}" placeholder="เช่น ไอ้เท่ง (เพื่อนมึง)" autocomplete="off" data-lpignore="true">
            </div>
            <div class="ps-field">
                <label>สรรพนามแทนตัวเอง</label>
                <input type="text" name="selfPronoun" value="${esc(p.selfPronoun)}" placeholder="เช่น บ่าว / กู / ฉัน" autocomplete="off" data-lpignore="true">
            </div>
            <div class="ps-field">
                <label>คำเรียกคุณ (ผู้ใช้)</label>
                <input type="text" name="userTitle" value="${esc(p.userTitle)}" placeholder="เช่น นายท่าน / มึง / พี่" autocomplete="off" data-lpignore="true">
            </div>
            <div class="ps-field full">
                <label>คำอธิบายสั้น (Tagline)</label>
                <input type="text" name="tagline" value="${esc(p.tagline)}" placeholder="สรุปนิสัยเด่นของตัวตนนี้ใน 1 บรรทัด" autocomplete="off" data-lpignore="true">
            </div>
            <div class="ps-field full">
                <label>คำเรียกสำหรับสั่งสลับตัวตน (Aliases คั่นด้วยจุลภาค)</label>
                <input type="text" name="aliases" value="${esc((p.aliases || []).join(', '))}" placeholder="เช่น ไอ้เท่ง, เท่ง, เพื่อน, ปากร้าย" autocomplete="off" data-lpignore="true">
                <span class="ps-field-hint">ใช้เวลาพิมพ์ในแชทหรือพูดในสาย เช่น "เปลี่ยนเป็น [คำใดคำหนึ่งในนี้]"</span>
            </div>
            <div class="ps-field">
                <label>อิโมจิประจำตัว</label>
                <div class="ps-picker-row">
                    <input type="text" name="emoji" value="${esc(p.emoji)}" style="width:64px;text-align:center;font-size:18px" autocomplete="off" data-lpignore="true">
                    ${EMOJI_PRESETS.map((em) => `<button type="button" class="ps-emoji-btn ${p.emoji === em ? 'on' : ''}" data-pick-emoji="${em}">${em}</button>`).join('')}
                </div>
            </div>
            <div class="ps-field">
                <label>สีธีมประจำตัว</label>
                <div class="ps-picker-row">
                    <input type="color" name="accent" value="${esc(p.accent)}" style="width:44px;height:34px;padding:2px;cursor:pointer">
                    ${ACCENT_PRESETS.map((c) => `<button type="button" class="ps-swatch ${p.accent.toLowerCase() === c ? 'on' : ''}" data-pick-color="${c}" style="background:${c}" title="${c}"></button>`).join('')}
                </div>
            </div>
        </div>

        <div class="ps-sec-label">2. เสียงพูด (Voice Profile)</div>
        <div class="ps-form-grid">
            <div class="ps-field">
                <label>เสียงโหมด Gemini Live</label>
                <select name="liveVoice">${liveOpts}</select>
            </div>
            <div class="ps-field">
                <label>เสียงโหมดฟรี (Vachana TTS / แชท)</label>
                <select name="liteVoice">${liteOpts}</select>
            </div>
            <div class="ps-field">
                <label>ความเร็วเสียงพูด: <span data-speed-val>${Number(p.voice.speed || 1).toFixed(2)}x</span></label>
                <input type="range" name="speed" min="0.80" max="1.35" step="0.02" value="${Number(p.voice.speed || 1)}">
            </div>
            <div class="ps-field" style="justify-content:flex-end">
                <button type="button" class="ps-btn" data-ps-test-editor>🔊 ทดสอบเสียงจากค่านี้</button>
            </div>
            <div class="ps-field full">
                <label>ประโยคทดสอบเสียง</label>
                <input type="text" name="testTtsPhrase" value="${esc(p.testTtsPhrase)}" placeholder="ประโยคสำหรับกดทดสอบเสียง" autocomplete="off" data-lpignore="true">
            </div>
        </div>

        <div class="ps-sec-label">3. คำสั่งบุคลิก (Prompts & การโทรปลุก/เตือน)</div>
        <div class="ps-form-grid">
            <div class="ps-field full">
                <label>บุคลิกและกฎในแชท AI (Chat Prompt)</label>
                <textarea name="chatPrompt" rows="5" placeholder="ระบุนิสัย สรรพนาม น้ำเสียง สไตล์การตอบงาน และข้อห้าม..." autocomplete="off" data-lpignore="true">${esc(p.chatPrompt)}</textarea>
            </div>
            <div class="ps-field full">
                <label>บุคลิกเวลาคุยโทรศัพท์ (Voice Call Prompt)</label>
                <textarea name="voicePrompt" rows="3" placeholder="สไตล์ภาษาพูดเวลาคุยโทรศัพท์ (1-3 ประโยค ธรรมชาติ)" autocomplete="off" data-lpignore="true">${esc(p.voicePrompt)}</textarea>
            </div>
            <div class="ps-field full">
                <label>สไตล์เวลาโทรปลุก / โทรเตือนตามนัด (Wake-up & Reminder Prompt)</label>
                <textarea name="wakeupPrompt" rows="3" placeholder="เช่น โทรไปด่าปลุกตามเรื่องที่ตั้งเตือนไว้ หรือปลุกแบบนุ่มนวล..." autocomplete="off" data-lpignore="true">${esc(p.wakeupPrompt)}</textarea>
            </div>
            <div class="ps-field">
                <label>คำทักทายตอนรับสาย (Call Greeting)</label>
                <input type="text" name="greetingCall" value="${esc(p.greetingCall)}" autocomplete="off" data-lpignore="true">
            </div>
            <div class="ps-field">
                <label>คำพูดตอนสลับตัวตนกลางสาย (Switch Call Ack)</label>
                <input type="text" name="switchAckCall" value="${esc(p.switchAckCall)}" autocomplete="off" data-lpignore="true">
            </div>
            <div class="ps-field full">
                <label>ข้อความยืนยันตอนสลับตัวตนในแชท (Switch Chat Ack)</label>
                <textarea name="switchAckChat" rows="2" autocomplete="off" data-lpignore="true">${esc(p.switchAckChat)}</textarea>
            </div>
        </div>
    </div>
    <div class="ps-modal-foot">
        <div style="display:flex;gap:8px;flex-wrap:wrap">
            ${isEdit && p.builtin ? `<button type="button" class="ps-btn" data-ps-reset>↺ รีเซ็ตค่าเริ่มต้น</button>` : ''}
            ${isEdit && !p.builtin ? `<button type="button" class="ps-btn ps-btn-danger" data-ps-delete>🗑️ ลบตัวตนนี้</button>` : ''}
        </div>
        <div style="display:flex;gap:8px">
            <button type="button" class="ps-btn" data-ps-close>ยกเลิก</button>
            <button type="button" class="ps-btn ps-btn-primary" data-ps-save>💾 บันทึกตัวตน</button>
        </div>
    </div>
</div>`;

        document.body.appendChild(backdrop);

        const close = () => backdrop.remove();
        backdrop.addEventListener('click', (e) => { if (e.target === backdrop) close(); });
        backdrop.querySelectorAll('[data-ps-close]').forEach((b) => b.addEventListener('click', close));

        const speedInput = backdrop.querySelector('input[name="speed"]');
        const speedVal = backdrop.querySelector('[data-speed-val]');
        speedInput.addEventListener('input', () => {
            speedVal.textContent = `${Number(speedInput.value).toFixed(2)}x`;
        });

        backdrop.querySelectorAll('[data-pick-emoji]').forEach((btn) => {
            btn.addEventListener('click', () => {
                backdrop.querySelector('input[name="emoji"]').value = btn.dataset.pickEmoji;
                backdrop.querySelectorAll('[data-pick-emoji]').forEach((b) => b.classList.toggle('on', b === btn));
            });
        });
        backdrop.querySelectorAll('[data-pick-color]').forEach((btn) => {
            btn.addEventListener('click', () => {
                backdrop.querySelector('input[name="accent"]').value = btn.dataset.pickColor;
                backdrop.querySelectorAll('[data-pick-color]').forEach((b) => b.classList.toggle('on', b === btn));
            });
        });

        function collectForm() {
            const val = (n) => (backdrop.querySelector(`[name="${n}"]`)?.value || '').trim();
            const liteVoice = val('liteVoice') || 'vachana:th_m_1';
            return {
                id: isEdit ? p.id : undefined,
                name: val('name'),
                englishName: val('englishName'),
                shortTitle: val('shortTitle'),
                callerName: val('callerName'),
                selfPronoun: val('selfPronoun'),
                userTitle: val('userTitle'),
                tagline: val('tagline'),
                aliases: val('aliases'),
                emoji: val('emoji') || '🤖',
                accent: val('accent') || '#38bdf8',
                voice: {
                    liveVoice: val('liveVoice') || 'Charon',
                    liteVoice,
                    ttsVoice: liteVoice === 'device' ? 'vachana:th_m_1' : liteVoice,
                    edgeVoice: p.voice.edgeVoice || 'th-TH-NiwatNeural',
                    speed: Number(val('speed')) || 1.0,
                },
                testTtsPhrase: val('testTtsPhrase'),
                chatPrompt: val('chatPrompt'),
                voicePrompt: val('voicePrompt'),
                wakeupPrompt: val('wakeupPrompt'),
                greetingCall: val('greetingCall'),
                switchAckCall: val('switchAckCall'),
                switchAckChat: val('switchAckChat'),
            };
        }

        const testBtn = backdrop.querySelector('[data-ps-test-editor]');
        testBtn.addEventListener('click', () => testVoice(collectForm(), testBtn, opts));

        const saveBtn = backdrop.querySelector('[data-ps-save]');
        saveBtn.addEventListener('click', async () => {
            const payload = collectForm();
            if (!payload.name) {
                notify('กรุณากรอกชื่อตัวตนก่อนบันทึก', 'err', opts);
                backdrop.querySelector('input[name="name"]').focus();
                return;
            }
            saveBtn.disabled = true;
            saveBtn.textContent = '⏳ กำลังบันทึก...';
            try {
                const res = await fetch('/api/personas', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify(payload),
                });
                const data = await res.json();
                if (!res.ok || !data.ok) throw new Error(data.error || 'บันทึกไม่สำเร็จ');
                state.activeId = data.activeId;
                state.active = data.active;
                state.personas = data.personas || state.personas;
                broadcastPersona(data.active);
                renderAll();
                notify(`บันทึกตัวตน "${data.persona.name}" เรียบร้อยแล้ว`, 'ok', opts);
                close();
            } catch (err) {
                notify('บันทึกไม่สำเร็จ: ' + err.message, 'err', opts);
                saveBtn.disabled = false;
                saveBtn.textContent = '💾 บันทึกตัวตน';
            }
        });

        const resetBtn = backdrop.querySelector('[data-ps-reset]');
        if (resetBtn) {
            let armed = false;
            resetBtn.addEventListener('click', async () => {
                if (!armed) {
                    armed = true;
                    resetBtn.textContent = '⚠️ กดอีกครั้งเพื่อยืนยันรีเซ็ต';
                    setTimeout(() => { armed = false; if (resetBtn.isConnected) resetBtn.textContent = '↺ รีเซ็ตค่าเริ่มต้น'; }, 4000);
                    return;
                }
                resetBtn.disabled = true;
                try {
                    const res = await fetch(`/api/personas/${encodeURIComponent(p.id)}/reset`, { method: 'POST' });
                    const data = await res.json();
                    if (!res.ok || !data.ok) throw new Error(data.error || 'รีเซ็ตไม่สำเร็จ');
                    state.activeId = data.activeId;
                    state.active = data.active;
                    state.personas = data.personas || state.personas;
                    broadcastPersona(data.active);
                    renderAll();
                    notify(`รีเซ็ต "${data.persona.name}" กลับค่าเริ่มต้นแล้ว`, 'ok', opts);
                    close();
                } catch (err) {
                    notify('รีเซ็ตไม่สำเร็จ: ' + err.message, 'err', opts);
                    resetBtn.disabled = false;
                }
            });
        }

        const delBtn = backdrop.querySelector('[data-ps-delete]');
        if (delBtn) {
            let armed = false;
            delBtn.addEventListener('click', async () => {
                if (!armed) {
                    armed = true;
                    delBtn.textContent = '⚠️ กดอีกครั้งเพื่อยืนยันลบ';
                    setTimeout(() => { armed = false; if (delBtn.isConnected) delBtn.textContent = '🗑️ ลบตัวตนนี้'; }, 4000);
                    return;
                }
                delBtn.disabled = true;
                try {
                    const res = await fetch(`/api/personas/${encodeURIComponent(p.id)}`, { method: 'DELETE' });
                    const data = await res.json();
                    if (!res.ok || !data.ok) throw new Error(data.error || 'ลบไม่สำเร็จ');
                    state.activeId = data.activeId;
                    state.active = data.active;
                    state.personas = data.personas || state.personas;
                    broadcastPersona(data.active);
                    renderAll();
                    notify(`ลบตัวตน "${p.name}" เรียบร้อยแล้ว`, 'ok', opts);
                    close();
                } catch (err) {
                    notify('ลบไม่สำเร็จ: ' + err.message, 'err', opts);
                    delBtn.disabled = false;
                }
            });
        }
    }

    function renderInto(hostObj) {
        const { el, opts } = hostObj;
        if (!el || !el.isConnected) {
            mountedHosts.delete(hostObj);
            return;
        }
        const active = state.active || state.personas[0];
        if (!active) {
            el.innerHTML = '<div style="padding:18px;color:#7aa3b8">กำลังโหลดข้อมูลตัวตนผู้ช่วย...</div>';
            return;
        }

        const cardsHtml = state.personas.map((p) => {
            const isActive = p.id === state.activeId;
            return `
<div class="ps-card ${isActive ? 'is-active' : ''}" style="--card-accent:${esc(p.accent)}">
    <div>
        <div class="ps-card-top">
            <div class="ps-card-emoji">${esc(p.emoji)}</div>
            <div class="ps-card-head">
                <div class="ps-card-name-row">
                    <span class="ps-card-name">${esc(p.name)}</span>
                    <span class="ps-card-id">${esc(p.id)}</span>
                </div>
                <div class="ps-card-short">${esc(p.shortTitle)}</div>
            </div>
        </div>
        <div class="ps-card-tagline">${esc(p.tagline)}</div>
        <div class="ps-card-chips" style="margin-top:10px">
            <span class="ps-chip">แทนตัว: ${esc(p.selfPronoun)} / เรียกคุณ: ${esc(p.userTitle)}</span>
            <span class="ps-chip">Live: ${esc(p.voice.liveVoice)}</span>
            <span class="ps-chip">TTS: ${esc(p.voice.liteVoice.replace('vachana:', ''))} · ${Number(p.voice.speed || 1).toFixed(2)}x</span>
        </div>
    </div>
    <div class="ps-card-foot">
        ${isActive
            ? `<span class="ps-btn ps-btn-active-tag ps-btn-grow">✅ กำลังใช้งานอยู่</span>`
            : `<button type="button" class="ps-btn ps-btn-primary ps-btn-grow" style="--btn-accent:${esc(p.accent)}" data-ps-activate="${esc(p.id)}">สลับเป็น ${esc(p.name)}</button>`
        }
        <button type="button" class="ps-btn" data-ps-test="${esc(p.id)}" title="ทดสอบเสียงพูด">🔊</button>
        <button type="button" class="ps-btn" data-ps-edit="${esc(p.id)}" title="แก้ไขบุคลิกและเสียง">✏️</button>
    </div>
</div>`;
        }).join('');

        el.innerHTML = `
<div class="ps-root">
    <div class="ps-spotlight" style="--ps-accent:${esc(active.accent)}">
        <div class="ps-spot-left">
            <div class="ps-spot-avatar">${esc(active.emoji)}</div>
            <div class="ps-spot-meta">
                <div class="ps-spot-title-row">
                    <span class="ps-spot-name">${esc(active.name)}</span>
                    <span class="ps-spot-pill">กำลังใช้งาน</span>
                    <span class="ps-spot-role">${esc(active.shortTitle)}</span>
                </div>
                <div class="ps-spot-tagline">${esc(active.tagline)}</div>
                <div class="ps-spot-specs">
                    <span>🗣️ แทนตัว "${esc(active.selfPronoun)}" · เรียก "${esc(active.userTitle)}"</span>
                    <span>🎙️ Live: ${esc(active.voice.liveVoice)}</span>
                    <span>🔊 TTS: ${esc(active.voice.liteVoice)} (${Number(active.voice.speed || 1).toFixed(2)}x)</span>
                </div>
            </div>
        </div>
        <div class="ps-spot-actions">
            <button type="button" class="ps-btn" data-ps-test="${esc(active.id)}">🔊 ทดสอบเสียง</button>
            <button type="button" class="ps-btn" data-ps-edit="${esc(active.id)}">✏️ ปรับแต่ง</button>
        </div>
    </div>

    <div class="ps-toolbar">
        <div>
            <div class="ps-toolbar-title">เลือกตัวตนผู้ช่วย (${state.personas.length} ตัวตน)</div>
            <div class="ps-toolbar-sub">สลับแล้วมีผลทันทีทั้งแชท AI, สายโทรศัพท์, โทรปลุก/เตือน และเสียง TTS อัตโนมัติ</div>
        </div>
        <button type="button" class="ps-btn ps-btn-primary" style="--btn-accent:#00e5ff" data-ps-create>➕ เพิ่มตัวตนใหม่</button>
    </div>

    <div class="ps-grid">${cardsHtml}</div>

    <div class="ps-guide">
        <div>
            <strong>1. เปลี่ยนจากหน้าตั้งค่า</strong>
            กดเลือกจากรายการด้านบน หรือกดปุ่มตัวตนที่มุมบนของหน้าแชทและหน้าโทรได้เลย
        </div>
        <div>
            <strong>2. สั่งเปลี่ยนจากแชท AI</strong>
            พิมพ์เช่น <code>เปลี่ยนเป็นไอ้เท่ง</code>, <code>เปลี่ยนกลับเป็นวาฮิด</code>, หรือ <code>/persona aiteng</code> (หรือสั่งพ่วงงานได้เลย เช่น <code>เรียกไอ้เท่งมาเช็กค่าไฟ</code>)
        </div>
        <div>
            <strong>3. โทรเปลี่ยนตัวตนกลางสาย</strong>
            พูดกลางสายได้เลยว่า <code>เปลี่ยนเป็นไอ้เท่ง</code> หรือ <code>ขอคุยกับวาฮิด</code> ระบบจะสลับทั้งบุคลิกและเสียงพูดให้ทันที
        </div>
    </div>
</div>`;

        el.querySelectorAll('[data-ps-activate]').forEach((btn) => {
            btn.addEventListener('click', async () => {
                const id = btn.dataset.psActivate;
                btn.disabled = true;
                btn.textContent = '⏳ กำลังสลับ...';
                try {
                    await switchPersona(id, opts);
                } catch (err) {
                    notify('สลับตัวตนไม่สำเร็จ: ' + err.message, 'err', opts);
                    btn.disabled = false;
                }
            });
        });

        el.querySelectorAll('[data-ps-test]').forEach((btn) => {
            btn.addEventListener('click', () => {
                const target = state.personas.find((x) => x.id === btn.dataset.psTest);
                testVoice(target, btn, opts);
            });
        });

        el.querySelectorAll('[data-ps-edit]').forEach((btn) => {
            btn.addEventListener('click', () => {
                const target = state.personas.find((x) => x.id === btn.dataset.psEdit);
                if (target) openEditorModal(target, opts);
            });
        });

        const createBtn = el.querySelector('[data-ps-create]');
        if (createBtn) {
            createBtn.addEventListener('click', () => openEditorModal(null, opts));
        }
    }

    function renderAll() {
        for (const h of mountedHosts) renderInto(h);
    }

    async function mount(el, opts = {}) {
        if (!el) return;
        injectStyles();
        let hostObj = null;
        for (const h of mountedHosts) {
            if (h.el === el) { hostObj = h; break; }
        }
        if (!hostObj) {
            hostObj = { el, opts };
            mountedHosts.add(hostObj);
        } else {
            hostObj.opts = opts;
        }
        renderInto(hostObj);
        try {
            await loadPersonas();
            renderAll();
        } catch (err) {
            el.innerHTML = `<div style="padding:16px;color:#fca5a5">โหลดระบบตัวตนไม่สำเร็จ: ${esc(err.message)}</div>`;
        }
    }

    window.PersonaStudio = {
        mount,
        loadPersonas,
        switchPersona,
        getActive: () => state.active,
        getAll: () => state.personas,
        broadcastPersona,
    };
})();
