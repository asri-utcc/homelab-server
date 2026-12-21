/* Classic Noir & Tactical SVG Motion Scene Renderer */
(function (global) {
  'use strict';

  const SCENE_ART = {
    shoes_haiti: () => `
      <g class="sc-anim-float">
        <line x1="120" y1="210" x2="680" y2="210" stroke="#485263" stroke-width="2" stroke-dasharray="6 6"/>
        <!-- Left Black Shoe -->
        <g transform="translate(170, 95)">
          <path d="M18,88 C18,62 34,38 56,36 L86,36 L98,64 C132,68 156,76 160,92 L16,94 Z" fill="#171B22" stroke="#D89A3C" stroke-width="2.2"/>
          <rect x="16" y="92" width="144" height="10" rx="3" fill="#0B0E14"/>
          <text x="86" y="128" text-anchor="middle" fill="#D5CEC0" font-size="13" font-family="Noto Sans Thai">ข้างซ้าย: สีดำ (1,100฿)</text>
        </g>
        <!-- VS / Split Warning -->
        <g transform="translate(400, 130)">
          <circle cx="0" cy="0" r="30" fill="#2A1D21" stroke="#C9534B" stroke-width="2.5"/>
          <text x="0" y="6" text-anchor="middle" fill="#F29B95" font-size="22" font-weight="700">✕</text>
          <text x="0" y="54" text-anchor="middle" fill="#E8B465" font-size="13" font-family="JetBrains Mono">NO SPLIT</text>
        </g>
        <!-- Right Brown Shoe -->
        <g transform="translate(470, 95)">
          <path d="M142,88 C142,62 126,38 104,36 L74,36 L62,64 C28,68 4,76 0,92 L144,94 Z" fill="#6E4427" stroke="#D89A3C" stroke-width="2.2"/>
          <rect x="0" y="92" width="144" height="10" rx="3" fill="#3B2314"/>
          <text x="72" y="128" text-anchor="middle" fill="#D5CEC0" font-size="13" font-family="Noto Sans Thai">ข้างขวา: สีน้ำตาล (800฿)</text>
        </g>
      </g>`,

    harvard_coffee: () => `
      <g>
        <!-- Coffee Table & Lamp -->
        <ellipse cx="400" cy="222" rx="210" ry="22" fill="#202835" stroke="#3D4A5D" stroke-width="2"/>
        <!-- Professor (Logic) -->
        <g transform="translate(215, 76)" class="sc-anim-float">
          <circle cx="40" cy="28" r="24" fill="#2D3748" stroke="#8FA1B8" stroke-width="2"/>
          <path d="M10,95 C10,64 70,64 70,95 Z" fill="#263142" stroke="#8FA1B8" stroke-width="2"/>
          <rect x="-15" y="-22" width="110" height="28" rx="6" fill="#2A1D21" stroke="#C9534B" stroke-width="1.5"/>
          <text x="40" y="-4" text-anchor="middle" fill="#F29B95" font-size="12" font-family="Noto Sans Thai">ตรรกะล้วน / ขู่ $1M</text>
        </g>
        <!-- Cup -->
        <g transform="translate(382, 178)">
          <rect x="0" y="12" width="36" height="26" rx="5" fill="#EDE6D6"/>
          <path d="M36,16 C46,16 46,32 36,32" fill="none" stroke="#EDE6D6" stroke-width="3"/>
          <path d="M12,4 Q16,-6 10,-14 M24,4 Q28,-6 22,-14" fill="none" stroke="#D89A3C" stroke-width="2" class="sc-anim-pulse"/>
        </g>
        <!-- Chris Voss (Tactical Empathy) -->
        <g transform="translate(505, 76)" class="sc-anim-float-delay">
          <circle cx="40" cy="28" r="24" fill="#243342" stroke="#D89A3C" stroke-width="2.5"/>
          <path d="M10,95 C10,64 70,64 70,95 Z" fill="#1E2B38" stroke="#D89A3C" stroke-width="2.5"/>
          <rect x="-35" y="-22" width="150" height="28" rx="6" fill="#1A2C27" stroke="#4EA87E" stroke-width="1.5"/>
          <text x="40" y="-4" text-anchor="middle" fill="#8EE0B7" font-size="12" font-family="Noto Sans Thai">“แล้วผมจะทำยังไงครับ?”</text>
        </g>
      </g>`,

    bank_mirror: () => `
      <g>
        <!-- Soundwave / Radio Mirror -->
        <rect x="130" y="54" width="540" height="164" rx="12" fill="#141B24" stroke="#313D50" stroke-width="2"/>
        <text x="400" y="84" text-anchor="middle" fill="#D89A3C" font-size="12" font-family="JetBrains Mono">CHASE MANHATTAN LINE · LATE-NIGHT FM DJ VOICE</text>
        <g transform="translate(175, 136)" class="sc-anim-pulse">
          <rect x="0" y="-18" width="8" height="36" rx="4" fill="#4EA87E"/>
          <rect x="18" y="-34" width="8" height="68" rx="4" fill="#4EA87E"/>
          <rect x="36" y="-24" width="8" height="48" rx="4" fill="#D89A3C"/>
          <rect x="54" y="-42" width="8" height="84" rx="4" fill="#D89A3C"/>
          <rect x="72" y="-20" width="8" height="40" rx="4" fill="#4EA87E"/>
          <rect x="90" y="-30" width="8" height="60" rx="4" fill="#4EA87E"/>
        </g>
        <!-- Mirror reflection line -->
        <line x1="400" y1="98" x2="400" y2="196" stroke="#D89A3C" stroke-width="2" stroke-dasharray="4 4"/>
        <g transform="translate(430, 108)">
          <rect x="0" y="0" width="205" height="34" rx="8" fill="#1D2735" stroke="#5F728F"/>
          <text x="102" y="21" text-anchor="middle" fill="#EDE6D6" font-size="13">“ลดราคาให้ไม่ได้ครับ”</text>
          <rect x="0" y="48" width="205" height="34" rx="8" fill="#1A2C27" stroke="#4EA87E" stroke-width="2"/>
          <text x="102" y="69" text-anchor="middle" fill="#8EE0B7" font-size="13">“ไม่ได้เลยหรือครับ?” (เงียบ 4วิ)</text>
        </g>
      </g>`,

    harlem_label: () => `
      <g>
        <!-- Apartment Door & Brain Calm Diagram -->
        <rect x="165" y="46" width="120" height="178" rx="4" fill="#232B38" stroke="#D89A3C" stroke-width="2"/>
        <circle cx="268" cy="138" r="6" fill="#D89A3C"/>
        <text x="225" y="92" text-anchor="middle" fill="#C7D0DE" font-size="12" font-family="JetBrains Mono">HARLEM</text>
        <text x="225" y="112" text-anchor="middle" fill="#D89A3C" font-size="12" font-family="JetBrains Mono">1998</text>
        <!-- Waves passing door -->
        <path d="M298,118 Q325,135 298,152 M318,106 Q352,135 318,164" fill="none" stroke="#4EA87E" stroke-width="3" class="sc-anim-pulse"/>
        <!-- Amygdala calm meter -->
        <g transform="translate(380, 72)">
          <rect x="0" y="0" width="265" height="130" rx="10" fill="#171E29" stroke="#39465B" stroke-width="1.5"/>
          <text x="20" y="30" fill="#EDE6D6" font-size="14" font-weight="700">สมองส่วน Amygdala (ความกลัว)</text>
          <rect x="20" y="48" width="220" height="16" rx="8" fill="#2B2125"/>
          <rect x="20" y="48" width="68" height="16" rx="8" fill="#4EA87E" class="sc-anim-bar"/>
          <text x="20" y="90" fill="#8EE0B7" font-size="13">✓ “ดูเหมือนว่าคุณกำลังกังวล...”</text>
          <text x="20" y="112" fill="#F29B95" font-size="12">✕ ห้ามขึ้นต้น “ผมคิดว่า / ฉันคิดว่า”</text>
        </g>
      </g>`,

    yes_no_lock: () => `
      <g>
        <g transform="translate(150, 70)">
          <rect x="0" y="0" width="210" height="132" rx="12" fill="#261C20" stroke="#C9534B" stroke-width="2"/>
          <text x="105" y="36" text-anchor="middle" fill="#F29B95" font-size="22" font-weight="700">“ใช่ (YES)”</text>
          <text x="105" y="64" text-anchor="middle" fill="#D5CEC0" font-size="13">1. ใช่ปลอม (ตัดรำคาญ)</text>
          <text x="105" y="86" text-anchor="middle" fill="#D5CEC0" font-size="13">2. ใช่ยืนยัน (รับทราบเฉยๆ)</text>
          <text x="105" y="108" text-anchor="middle" fill="#E8B465" font-size="13">3. ใช่ผูกมัด (หายากที่สุด)</text>
        </g>
        <g transform="translate(440, 70)" class="sc-anim-float">
          <rect x="0" y="0" width="210" height="132" rx="12" fill="#172A24" stroke="#4EA87E" stroke-width="2.5"/>
          <text x="105" y="36" text-anchor="middle" fill="#8EE0B7" font-size="22" font-weight="700">“ไม่ (NO)”</text>
          <text x="105" y="66" text-anchor="middle" fill="#EDE6D6" font-size="13">เกราะความปลอดภัยของอีกฝ่าย</text>
          <text x="105" y="90" text-anchor="middle" fill="#8EE0B7" font-size="13">“ตอนนี้ไม่สะดวกคุยใช่ไหม?”</text>
          <text x="105" y="112" text-anchor="middle" fill="#8EE0B7" font-size="13">“เลิกสนใจโปรเจ็กต์นี้แล้วหรือ?”</text>
        </g>
      </g>`,

    thats_right_bridge: () => `
      <g>
        <!-- Bridge across chasm -->
        <path d="M110,196 L270,196 L270,240 L110,240 Z" fill="#232B38"/>
        <path d="M530,196 L690,196 L690,240 L530,240 Z" fill="#232B38"/>
        <rect x="270" y="190" width="260" height="14" rx="4" fill="#4EA87E" class="sc-anim-pulse"/>
        <text x="400" y="88" text-anchor="middle" fill="#8EE0B7" font-size="26" font-weight="800">“ถูกต้องเลย” (That’s Right)</text>
        <text x="400" y="118" text-anchor="middle" fill="#EDE6D6" font-size="14">สะพานเชื่อมโลกของเขากับเรา → คดีอาบูไซยาฟรอดโดยไม่จ่าย $10M</text>
        <rect x="255" y="138" width="290" height="32" rx="8" fill="#2A1D21" stroke="#C9534B"/>
        <text x="400" y="159" text-anchor="middle" fill="#F29B95" font-size="13">⚠ ระวังคำลวง: “คุณพูดถูก (You’re right)” = หยุดพูดสักที!</text>
      </g>`,

    fair_numbers: () => `
      <g>
        <g transform="translate(135, 64)">
          <rect x="0" y="0" width="230" height="144" rx="10" fill="#1C2330" stroke="#485263"/>
          <text x="115" y="34" text-anchor="middle" fill="#9AA6B8" font-size="14">เลขกลมทั่วไป</text>
          <text x="115" y="82" text-anchor="middle" fill="#9AA6B8" font-size="34" font-family="JetBrains Mono">$5,000</text>
          <text x="115" y="118" text-anchor="middle" fill="#F29B95" font-size="13">ดูเหมือนยังต่อรองลดได้อีก</text>
        </g>
        <g transform="translate(435, 64)" class="sc-anim-float">
          <rect x="0" y="0" width="230" height="144" rx="10" fill="#1B2A25" stroke="#D89A3C" stroke-width="2.5"/>
          <text x="115" y="34" text-anchor="middle" fill="#E8B465" font-size="14">ตัวเลขเฉพาะ + ของแถม</text>
          <text x="115" y="82" text-anchor="middle" fill="#F3EFE6" font-size="34" font-family="JetBrains Mono">$4,751</text>
          <text x="115" y="118" text-anchor="middle" fill="#8EE0B7" font-size="13">+ เครื่องเล่น CD พกพา (สุดทางแล้ว)</text>
        </g>
      </g>`,

    what_how_spotlight: () => `
      <g>
        <polygon points="400,24 230,220 570,220" fill="url(#spotlightGrad)" opacity="0.35"/>
        <circle cx="400" cy="48" r="14" fill="#D89A3C"/>
        <g transform="translate(150, 92)">
          <rect x="0" y="0" width="220" height="106" rx="10" fill="#172A24" stroke="#4EA87E" stroke-width="2"/>
          <text x="110" y="36" text-anchor="middle" fill="#8EE0B7" font-size="22" font-weight="700">WHAT / HOW</text>
          <text x="110" y="64" text-anchor="middle" fill="#EDE6D6" font-size="13">“อะไรทำให้ตัดสินใจแบบนั้น?”</text>
          <text x="110" y="86" text-anchor="middle" fill="#EDE6D6" font-size="13">“เราจะแก้ปัญหานี้ยังไงดี?”</text>
        </g>
        <g transform="translate(430, 92)">
          <rect x="0" y="0" width="220" height="106" rx="10" fill="#2A1D21" stroke="#C9534B" stroke-width="2"/>
          <text x="110" y="36" text-anchor="middle" fill="#F29B95" font-size="22" font-weight="700">✕ WHY (ทำไม)</text>
          <text x="110" y="64" text-anchor="middle" fill="#D5CEC0" font-size="13">กระตุ้นสมองให้ตั้งการ์ด</text>
          <text x="110" y="86" text-anchor="middle" fill="#D5CEC0" font-size="13">ฟังเหมือนการกล่าวหาและสอบสวน</text>
        </g>
      </g>`,

    execution_ladder: () => `
      <g>
        <!-- 4 Steps Ladder -->
        <g transform="translate(135, 56)">
          <rect x="0" y="120" width="120" height="36" rx="6" fill="#223244" stroke="#6284A8"/>
          <text x="60" y="143" text-anchor="middle" fill="#EDE6D6" font-size="12">1. ทำได้ยังไง?</text>
          <rect x="110" y="86" width="140" height="36" rx="6" fill="#263B3A" stroke="#4EA87E"/>
          <text x="180" y="109" text-anchor="middle" fill="#EDE6D6" font-size="12">2. ใจกว้าง แต่ยังไม่ได้</text>
          <rect x="240" y="52" width="140" height="36" rx="6" fill="#3B3222" stroke="#D89A3C"/>
          <text x="310" y="75" text-anchor="middle" fill="#EDE6D6" font-size="12">3. เกรงว่าทำไม่ได้</text>
          <rect x="370" y="18" width="140" height="36" rx="6" fill="#3B2326" stroke="#C9534B"/>
          <text x="440" y="41" text-anchor="middle" fill="#F29B95" font-size="12">4. ขอโทษครับ ไม่ได้</text>
        </g>
        <text x="400" y="228" text-anchor="middle" fill="#D89A3C" font-size="13">Rule of 3: ยืนยัน 3 ครั้งด้วยวิธีต่างกัน · ระวัง “เดี๋ยวจะลองดู”</text>
      </g>`,

    ackerman_vault: () => `
      <g>
        <g transform="translate(115, 76)">
          <rect x="0" y="40" width="115" height="90" rx="8" fill="#1F2836" stroke="#5A6B84"/>
          <text x="57" y="78" text-anchor="middle" fill="#C7D0DE" font-size="22" font-family="JetBrains Mono">65%</text>
          <text x="57" y="106" text-anchor="middle" fill="#9AA6B8" font-size="12">เปิดเกม</text>

          <rect x="145" y="26" width="115" height="104" rx="8" fill="#1F2D3D" stroke="#6E92BA"/>
          <text x="202" y="68" text-anchor="middle" fill="#EDE6D6" font-size="22" font-family="JetBrains Mono">85%</text>
          <text x="202" y="96" text-anchor="middle" fill="#9AA6B8" font-size="12">+20% (ขยับ 1)</text>

          <rect x="290" y="14" width="115" height="116" rx="8" fill="#233330" stroke="#4EA87E"/>
          <text x="347" y="60" text-anchor="middle" fill="#8EE0B7" font-size="22" font-family="JetBrains Mono">95%</text>
          <text x="347" y="88" text-anchor="middle" fill="#8EE0B7" font-size="12">+10% (ขยับ 2)</text>

          <rect x="435" y="0" width="135" height="130" rx="8" fill="#2F2619" stroke="#D89A3C" stroke-width="2.5" class="sc-anim-float"/>
          <text x="502" y="52" text-anchor="middle" fill="#F3EFE6" font-size="24" font-family="JetBrains Mono">100%</text>
          <text x="502" y="78" text-anchor="middle" fill="#E8B465" font-size="12">เลขไม่กลม</text>
          <text x="502" y="98" text-anchor="middle" fill="#8EE0B7" font-size="12">+ ของแถมไม่ใช่เงิน</text>
        </g>
      </g>`,

    black_swan_radar: () => `
      <g>
        <g transform="translate(400, 130)">
          <circle cx="0" cy="0" r="88" fill="none" stroke="#2D3A4E" stroke-width="1.5"/>
          <circle cx="0" cy="0" r="56" fill="none" stroke="#2D3A4E" stroke-width="1.5"/>
          <circle cx="0" cy="0" r="24" fill="none" stroke="#D89A3C" stroke-width="1.5"/>
          <line x1="-96" y1="0" x2="96" y2="0" stroke="#2D3A4E"/>
          <line x1="0" y1="-96" x2="0" y2="96" stroke="#2D3A4E"/>
          <circle cx="42" cy="-34" r="7" fill="#D89A3C" class="sc-anim-pulse"/>
          <circle cx="-55" cy="24" r="6" fill="#4EA87E" class="sc-anim-pulse"/>
          <circle cx="22" cy="54" r="6" fill="#C9534B" class="sc-anim-pulse"/>
        </g>
        <text x="145" y="96" fill="#E8B465" font-size="13" font-weight="700">หงส์ดำ #1: ข้อมูลที่ผิด</text>
        <text x="145" y="136" fill="#8EE0B7" font-size="13" font-weight="700">หงส์ดำ #2: ข้อจำกัดลับ</text>
        <text x="145" y="176" fill="#F29B95" font-size="13" font-weight="700">หงส์ดำ #3: ผลประโยชน์แฝง</text>
        <text x="530" y="128" fill="#EDE6D6" font-size="13">“ทำไมเขาถึงเล่าเรื่องนี้</text>
        <text x="530" y="148" fill="#EDE6D6" font-size="13">ให้เราฟังตอนนี้?”</text>
      </g>`,

    critique_scale: () => `
      <g>
        <line x1="400" y1="54" x2="400" y2="206" stroke="#8FA1B8" stroke-width="3"/>
        <line x1="210" y1="90" x2="590" y2="90" stroke="#D89A3C" stroke-width="3"/>
        <g transform="translate(150, 90)">
          <rect x="0" y="28" width="140" height="70" rx="8" fill="#1B2A25" stroke="#4EA87E"/>
          <text x="70" y="58" text-anchor="middle" fill="#8EE0B7" font-size="14" font-weight="700">Influence</text>
          <text x="70" y="80" text-anchor="middle" fill="#EDE6D6" font-size="12">เข้าใจจริง + ทำได้จริง</text>
        </g>
        <g transform="translate(510, 90)">
          <rect x="0" y="28" width="140" height="70" rx="8" fill="#2A1D21" stroke="#C9534B"/>
          <text x="70" y="58" text-anchor="middle" fill="#F29B95" font-size="14" font-weight="700">Manipulation</text>
          <text x="70" y="80" text-anchor="middle" fill="#D5CEC0" font-size="12">หลอกเอาเปรียบ (พังทีหลัง)</text>
        </g>
        <text x="400" y="228" text-anchor="middle" fill="#D5CEC0" font-size="12">กฎ 7-38-55 ใช้จับความไม่สอดคล้อง · ปรับสูตรตามความสัมพันธ์</text>
      </g>`
  };

  class SceneTheater {
    constructor(containerEl) {
      this.el = containerEl;
      this.speaking = false;
    }

    setSpeaking(active) {
      this.speaking = Boolean(active);
      const wave = this.el.querySelector('.theater-voice-wave');
      if (wave) wave.classList.toggle('is-speaking', this.speaking);
    }

    render({
      chapterCode,
      phaseLabel,
      sceneType,
      headline,
      visualNote,
      caption,
      beatIdx,
      totalBeats,
      statusTone, // 'neutral' | 'correct' | 'wrong'
      compact
    }) {
      const artFn = SCENE_ART[sceneType] || SCENE_ART.shoes_haiti;
      const toneClass = statusTone ? `tone-${statusTone}` : 'tone-neutral';
      const compactClass = compact ? 'is-compact' : '';
      const dots = totalBeats > 1
        ? Array.from({ length: totalBeats }, (_, i) =>
            `<span class="beat-dot ${i === beatIdx ? 'is-active' : i < beatIdx ? 'is-done' : ''}"></span>`
          ).join('')
        : '';

      this.el.innerHTML = `
        <div class="theater-frame ${toneClass} ${compactClass}">
          <div class="theater-hud-top">
            <span class="theater-file-tag">${this.esc(chapterCode)} · ${this.esc(phaseLabel)}</span>
            <div class="theater-voice-wave ${this.speaking ? 'is-speaking' : ''}" aria-hidden="true">
              <span></span><span></span><span></span><span></span><span></span>
              <em>วาฮิดบรรยาย</em>
            </div>
          </div>

          <svg class="theater-svg" viewBox="0 0 800 260" preserveAspectRatio="xMidYMid meet" role="img" aria-label="${this.esc(headline)}">
            <defs>
              <linearGradient id="spotlightGrad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stop-color="#D89A3C" stop-opacity="0.45"/>
                <stop offset="100%" stop-color="#D89A3C" stop-opacity="0"/>
              </linearGradient>
              <pattern id="gridPat" width="40" height="40" patternUnits="userSpaceOnUse">
                <path d="M 40 0 L 0 0 0 40" fill="none" stroke="#1E2633" stroke-width="1"/>
              </pattern>
            </defs>
            <rect width="800" height="260" fill="#0F141C"/>
            <rect width="800" height="260" fill="url(#gridPat)" opacity="0.65"/>
            ${artFn()}
          </svg>

          <div class="theater-overlay-bottom">
            <div class="theater-headline-row">
              <h2 class="theater-headline">${this.esc(headline)}</h2>
              ${dots ? `<div class="theater-beats" aria-label="ความคืบหน้าฉาก">${dots}</div>` : ''}
            </div>
            ${visualNote ? `<div class="theater-note">${this.esc(visualNote)}</div>` : ''}
            <p class="theater-caption">${this.esc(caption)}</p>
          </div>
        </div>
      `;
    }

    esc(s) {
      return String(s || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
    }
  }

  global.SceneTheater = SceneTheater;
})(window);
