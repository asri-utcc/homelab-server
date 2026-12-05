'use strict';

const fs = require('fs');
const fsp = require('fs/promises');
const path = require('path');

const SKILL_ID_RE = /^[a-z0-9][a-z0-9_-]{1,63}$/;

const SOURCES = {
    server: {
        id: 'server',
        label: 'Server Skills (antigravity-cli)',
        dir: '/home/dev/.gemini/antigravity-cli/skills',
        editable: true,
        description: 'สกิลเฉพาะของเซิร์ฟเวอร์ Homelab นี้ (เพิ่ม/แก้ไข/เปิด-ปิด/ลบได้)',
    },
    config: {
        id: 'config',
        label: 'Global Config Skills',
        dir: '/home/dev/.gemini/config/skills',
        editable: true,
        description: 'สกิลมาตรฐานระดับ Global เช่น frontend-design, brainstorming, pdf, security-audit (เพิ่ม/แก้ไข/เปิด-ปิด/ลบได้)',
    },
    builtin: {
        id: 'builtin',
        label: 'Builtin System Skills',
        dir: '/home/dev/.gemini/antigravity-cli/builtin/skills',
        editable: false,
        description: 'สกิลพื้นฐานที่มากับระบบ Antigravity (อ่านได้อย่างเดียว)',
    },
};

// Rich Thai explanations, categories, and example prompts for known skills
const SKILL_CATALOG_TH = {
    'frontend-design': {
        category: 'design',
        icon: '🎨',
        titleTh: 'ออกแบบ Frontend & UI อย่างมีเอกลักษณ์',
        summaryTh: 'ช่วยให้ AI ออกแบบหน้าเว็บและ UI โดยไม่ใช้เทมเพลตจำเจ วางระบบสี ฟอนต์ และเลย์เอาต์อย่างตั้งใจ พร้อมตรวจทานดีไซน์ก่อนเขียนโค้ด',
        triggersTh: 'เมื่อสั่งสร้างหน้าเว็บใหม่ ปรับโฉม UI/UX ออกแบบ Dashboard หรือจัดองค์ประกอบหน้าเว็บ',
        examples: ['ช่วยออกแบบหน้าเว็บใหม่ให้ดูโดดเด่นไม่ซ้ำใคร', 'ปรับปรุงดีไซน์หน้า Dashboard นี้ให้สวยขึ้น'],
    },
    brainstorming: {
        category: 'design',
        icon: '💡',
        titleTh: 'ระดมสมองและวางแผนก่อนลงมือสร้าง',
        summaryTh: 'บังคับให้ AI คิดทบทวนความต้องการ ออกแบบสถาปัตยกรรม และถามคำถามสำคัญก่อนเริ่มสร้างฟีเจอร์ใหม่ เพื่อไม่ให้หลงทาง',
        triggersTh: 'ก่อนเริ่มสร้างฟีเจอร์ใหม่ คิดระบบใหม่ หรือวางแผนโปรเจกต์',
        examples: ['อยากสร้างฟีเจอร์แจ้งเตือนอัจฉริยะ ช่วยวางแผนให้หน่อย'],
    },
    'motion-video-studio': {
        category: 'media',
        icon: '🎬',
        titleTh: 'สร้างวิดีโอแอนิเมชัน & คลิปเล่าเรื่อง AI',
        summaryTh: 'สร้างคลิปวิดีโออธิบาย คลิปแนวตั้ง 9:16 (Reels/TikTok/Shorts) ด้วย Remotion + Three.js/SVG 46 สไตล์ พร้อมเสียงพากย์ไทย TTS และส่ง Telegram อัตโนมัติ',
        triggersTh: 'เมื่อสั่ง "สร้างคลิป", "ทำวิดีโอเล่าเรื่อง", "ทำแอนิเมชัน", หรือสร้างแผนภาพเคลื่อนไหว',
        examples: ['สร้างคลิปสั้น 9:16 อธิบายการทำงานของ Homelab'],
    },
    'google-flow': {
        category: 'media',
        icon: '🖼️',
        titleTh: 'สร้างภาพ AI ผ่าน Google Flow',
        summaryTh: 'สั่งสร้างภาพ AI คุณภาพสูงบน Google Flow ผ่าน Shared Auth ของ Lab Browser และดาวน์โหลดไฟล์ความละเอียดเต็มมาเก็บในเซิร์ฟเวอร์',
        triggersTh: 'เมื่อสั่ง "สร้างรูป", "สร้างภาพ", "เจนภาพ", หรือ "Google Flow"',
        examples: ['ช่วยเจนภาพหน้าปกโปรเจกต์สไตล์ Cyberpunk'],
    },
    'remove-background': {
        category: 'media',
        icon: '✂️',
        titleTh: 'ลบพื้นหลังรูปภาพแบบออฟไลน์',
        summaryTh: 'ตัดพื้นหลังรูปภาพให้โปร่งใสหรือเปลี่ยนสีพื้นหลังแบบออฟไลน์ 100% บนเซิร์ฟเวอร์ด้วย rembg ไม่ส่งรูปขึ้นคลาวด์',
        triggersTh: 'เมื่อส่งรูปและสั่ง "ลบพื้นหลัง", "ตัดพื้นหลัง", หรือ "เปลี่ยนพื้นหลังเป็นสีขาว"',
        examples: ['ช่วยลบพื้นหลังรูปสินค้านี้ให้เป็นพื้นหลังใส'],
    },
    '3d-vault': {
        category: 'media',
        icon: '🧊',
        titleTh: 'คลังโมเดล 3D และสคริปต์ Blender',
        summaryTh: 'จัดเก็บ แปลงไฟล์ ค้นหา และจัดการเวอร์ชันโมเดล 3D (GLB/OBJ/STL/BLEND) พร้อมพรีวิวในหน้า /3d-vault',
        triggersTh: 'หลังเรนเดอร์งาน Blender 3D หรือเมื่อต้องการค้นหา/ส่งออกโมเดล 3D',
        examples: ['บันทึกโมเดล 3D นี้เข้าคลัง 3D Vault'],
    },
    'daily-news-broadcast': {
        category: 'media',
        icon: '📺',
        titleTh: 'รายการข่าวเช้า AI อัตโนมัติ',
        summaryTh: 'สร้างคลิปรายการข่าวเช้าแบบผู้ประกาศข่าวทีวี (6 ข่าว ไทย+ต่างประเทศ) พร้อมภาพข่าวและส่งเข้า Telegram อัตโนมัติ',
        triggersTh: 'เมื่อขอ "สรุปข่าว", "คลิปข่าวเช้า", หรือสั่งรัน/แก้ไข daily news',
        examples: ['ช่วยรันคลิปสรุปข่าวเช้าวันนี้ให้หน่อย'],
    },
    'web-browser': {
        category: 'system',
        icon: '🌐',
        titleTh: 'ควบคุมเบราว์เซอร์ & แคปหน้าจอเว็บ',
        summaryTh: 'เปิดดูหน้าเว็บ แคปหน้าจอ ตรวจสอบ Console Error หรือโต้ตอบกับหน้าเว็บด้วย Headless Chromium บนเซิร์ฟเวอร์',
        triggersTh: 'เมื่อสั่งเปิดเว็บ แคปหน้าจอเว็บ เช็ก Error บนหน้าเว็บ หรือทดสอบ UI',
        examples: ['เปิดหน้าเว็บ dashboard แล้วแคปหน้าจอมาเช็กหน่อย'],
    },
    'offload-jobs': {
        category: 'system',
        icon: '🛰️',
        titleTh: 'โยนงานหนักไปเครื่องลูกข่าย (Agent Hub)',
        summaryTh: 'ปกป้องเซิร์ฟเวอร์หลักโดยส่งงานหนัก (ถอดเสียง Whisper, เรนเดอร์วิดีโอ/3D, FFmpeg, ML) ไปรันบนเครื่องลูกข่ายเช่น asridaytrade',
        triggersTh: 'เมื่อมีงานประมวลผล CPU/RAM/GPU หนักๆ งานถอดเสียง หรือเรนเดอร์ไฟล์ใหญ่',
        examples: ['ถอดข้อความจากไฟล์เสียงนี้โดยส่งไปรันบนเครื่องลูกข่าย'],
    },
    'docker-stack-ops': {
        category: 'system',
        icon: '🐳',
        titleTh: 'ดูแลระบบ Docker Stack (13 Containers)',
        summaryTh: 'ตรวจสอบ วินิจฉัย แก้ปัญหา DNS จัดการ Lifecycle และกู้คืนระบบคอนเทนเนอร์ Docker ทั้งหมดใน Homelab',
        triggersTh: 'เมื่อตรวจสอบสถานะ Docker แก้ปัญหาคอนเทนเนอร์ล่ม หรือจัดการ Stack',
        examples: ['เช็กสถานะ Docker container ทั้งหมดและดู log ตัวที่มีปัญหา'],
    },
    'security-audit': {
        category: 'system',
        icon: '🛡️',
        titleTh: 'ตรวจสอบความปลอดภัยโค้ดและ API',
        summaryTh: 'แนวทางสแกนช่องโหว่ ตรวจสิทธิ์การเข้าถึง API ทดสอบความปลอดภัยเว็บแอป และแนะนำการอุดช่องโหว่ (Hardening)',
        triggersTh: 'เมื่อสั่งตรวจความปลอดภัยโค้ด API หรือทำ Security Audit',
        examples: ['ช่วยตรวจความปลอดภัยของ API endpoint ที่เพิ่งสร้าง'],
    },
    'crypto-trade-bot': {
        category: 'system',
        icon: '💹',
        titleTh: 'ดูแลบอทเทรดคริปโต (OnePercentBotTrade)',
        summaryTh: 'ตรวจสอบสถานะ วิเคราะห์ Log ตรวจการเชื่อมต่อ Binance และฐานข้อมูล Position ใน MongoDB ของบอทเทรด',
        triggersTh: 'เมื่อถามสถานะบอทเทรด ตรวจออเดอร์ หรือแก้ไขปัญหาบอทเทรด',
        examples: ['เช็กสถานะบอทเทรดและ log ล่าสุดหน่อย'],
    },
    pdf: {
        category: 'data',
        icon: '📄',
        titleTh: 'จัดการไฟล์ PDF ครบวงจร',
        summaryTh: 'อ่าน/ดึงข้อความและตารางจาก PDF รวมไฟล์ แยกหน้า หมุนหน้า ใส่ลายน้ำ กรอกฟอร์ม หรือสร้างไฟล์ PDF ใหม่',
        triggersTh: 'เมื่อมีการแนบหรือระบุถึงไฟล์ .pdf หรือสั่งสร้างเอกสาร PDF',
        examples: ['สรุปข้อมูลสำคัญจากไฟล์ report.pdf ให้หน่อย'],
    },
    'obsidian-vault': {
        category: 'data',
        icon: '📚',
        titleTh: 'คลังความรู้ Obsidian Vault',
        summaryTh: 'ค้นหาและบันทึกโน้ต ประวัติการแก้ปัญหา Runbook และการตัดสินใจทางเทคนิคลงใน Homelab Obsidian Vault',
        triggersTh: 'เมื่อต้องการบันทึกความรู้ ค้นประวัติเหตุการณ์ หรืออ่าน Runbook',
        examples: ['ค้นหา Runbook เรื่องการกู้ระบบใน Obsidian Vault'],
    },
    'google-keep': {
        category: 'data',
        icon: '📝',
        titleTh: 'จดโน้ตและเช็กลิสต์ Google Keep',
        summaryTh: 'เชื่อมต่อ ดู แก้ไข และจัดการโน้ต เช็กลิสต์ หรือรายการซื้อของใน Google Keep ผ่าน CLI และหน้าเว็บ /keep',
        triggersTh: 'เมื่อสั่งจดโน้ต เพิ่มเช็กลิสต์ หรือค้นหาโน้ตใน Google Keep',
        examples: ['จดโน้ตใน Google Keep ว่าพรุ่งนี้ต้องตรวจเซิร์ฟเวอร์'],
    },
    'mail-assistant': {
        category: 'data',
        icon: '✉️',
        titleTh: 'ผู้ช่วยอ่านและคัดแยกอีเมล',
        summaryTh: 'ตรวจสอบ อ่าน และสรุปอีเมลสำคัญจากบัญชี Gmail ผ่านสคริปต์ IMAP อย่างปลอดภัย',
        triggersTh: 'เมื่อสั่งเช็กเมล สรุปอีเมลใหม่ หรือค้นหาอีเมล',
        examples: ['เช็กอีเมลใหม่ที่เข้ามาวันนี้แล้วสรุปให้หน่อย'],
    },
    'homelab-energy': {
        category: 'smarthome',
        icon: '⚡',
        titleTh: 'ติดตามค่าไฟและพลังงาน (PZEM-01)',
        summaryTh: 'ดึงข้อมูลมิเตอร์ไฟ PZEM-01 ผ่าน Home Assistant คำนวณหน่วยไฟและค่าไฟรายวัน/รายเดือน พร้อมโหลดวัตต์แบบเรียลไทม์',
        triggersTh: 'เมื่อถามเรื่องค่าไฟ หน่วยไฟวันนี้/เดือนนี้ หรือกำลังไฟฟ้าปัจจุบัน',
        examples: ['ตรวจสอบค่าไฟวันนี้และเดือนนี้ให้หน่อย'],
    },
    'iot-manager': {
        category: 'smarthome',
        icon: '🏠',
        titleTh: 'ควบคุมอุปกรณ์ Smart Home & IoT',
        summaryTh: 'สั่งเปิด-ปิดและเช็กสถานะอุปกรณ์ Sonoff, Tuya และกล้อง Xiaomi 360 ผ่านระบบ iot-dashboard',
        triggersTh: 'เมื่อสั่งควบคุมอุปกรณ์ไฟ สวิตช์ หรือตรวจสถานะอุปกรณ์ IoT ในบ้าน',
        examples: ['เช็กสถานะอุปกรณ์ IoT ในบ้านทั้งหมด'],
    },
    generative_ui: {
        category: 'design',
        icon: '✨',
        titleTh: 'สร้าง Interactive UI Widget ในแชท',
        summaryTh: 'สร้างแผนภาพ กราฟ หรือ Widget HTML แบบโต้ตอบได้แสดงผลในห้องแชทโดยตรง',
        triggersTh: 'เมื่อต้องการแสดงกราฟ แผนภาพ หรือเครื่องมือโต้ตอบแบบเห็นภาพ',
        examples: ['สร้างแผนภาพอินเทอร์แอกทีฟอธิบายการไหลของข้อมูล'],
    },
    'run-workflow': {
        category: 'system',
        icon: '⚙️',
        titleTh: 'รันเวิร์กโฟลว์ Python แบบหลาย Agent',
        summaryTh: 'เขียนและรันสคริปต์ Python เพื่อกระจายงานให้ Subagent หลายตัวทำพร้อมกันหรือเป็นขั้นตอนแล้วรวมผลลัพธ์',
        triggersTh: 'เมื่อมีงานที่ต้องแตกให้ Agent หลายตัววิเคราะห์พร้อมกันหลายไฟล์',
        examples: ['รัน workflow ตรวจสอบโค้ดทุกโมดูลพร้อมกัน'],
    },
    automation: {
        category: 'system',
        icon: '⏰',
        titleTh: 'ตั้งเวลาทำงานอัตโนมัติ (Schedule)',
        summaryTh: 'ออกแบบและตั้งค่างานที่รันซ้ำตามเวลาหรือตั้ง Timer แจ้งเตือนอัตโนมัติ',
        triggersTh: 'เมื่อต้องการตั้งเวลาให้ AI สรุปงานหรือรันสคริปต์เป็นประจำ',
        examples: ['ตั้งเวลาให้สรุปสถานะเซิร์ฟเวอร์ทุกเช้า 8 โมง'],
    },
    conversations: {
        category: 'system',
        icon: '💬',
        titleTh: 'จัดการห้องแชทและประวัติสนทนา',
        summaryTh: 'สร้าง ค้นหา เปลี่ยนชื่อ ปักหมุด หรือจัดการห้องสนทนา Antigravity ผ่าน API',
        triggersTh: 'เมื่อต้องการจัดการรายการห้องแชทหรือเริ่มห้องสนทนาใหม่ผ่านโปรแกรม',
        examples: ['แสดงรายการห้องแชทล่าสุดทั้งหมด'],
    },
};

function inferCategory(id, desc) {
    const text = `${id} ${desc}`.toLowerCase();
    if (/design|ui|brainstorm|frontend|style/.test(text)) return 'design';
    if (/video|image|3d|flow|bg|remove|news|media|render|blender/.test(text)) return 'media';
    if (/energy|iot|smart|home|pzem|sonoff|tuya/.test(text)) return 'smarthome';
    if (/pdf|obsidian|keep|mail|note|doc|vault/.test(text)) return 'data';
    return 'system';
}

function parseFrontmatter(content) {
    const normalized = String(content || '').replace(/\r\n/g, '\n');
    if (!normalized.startsWith('---\n')) {
        return { frontmatter: {}, body: normalized, rawFrontmatter: '' };
    }
    const endIdx = normalized.indexOf('\n---\n', 4);
    if (endIdx === -1) {
        return { frontmatter: {}, body: normalized, rawFrontmatter: '' };
    }
    const rawFm = normalized.slice(4, endIdx);
    const body = normalized.slice(endIdx + 5);
    const frontmatter = {};
    const lines = rawFm.split('\n');
    let currentKey = null;
    let blockLines = [];
    let blockMode = null;

    function flushBlock() {
        if (currentKey && blockLines.length > 0) {
            frontmatter[currentKey] = blockLines.join(blockMode === '|' ? '\n' : ' ').trim();
        }
        currentKey = null;
        blockLines = [];
        blockMode = null;
    }

    for (const line of lines) {
        if (blockMode && (/^\s+/.test(line) || line.trim() === '')) {
            blockLines.push(line.replace(/^\s{2}/, '').trimEnd());
            continue;
        }
        flushBlock();
        const m = line.match(/^([A-Za-z0-9_-]+)\s*:\s*(.*)$/);
        if (m) {
            const key = m[1].trim();
            let val = m[2].trim();
            if (val === '>' || val === '|') {
                currentKey = key;
                blockMode = val;
                blockLines = [];
            } else {
                if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
                    val = val.slice(1, -1);
                }
                frontmatter[key] = val;
            }
        }
    }
    flushBlock();
    return { frontmatter, body, rawFrontmatter: rawFm };
}

function buildSkillMarkdown({ name, description, body }) {
    const cleanName = String(name || '').trim().replace(/\r?\n/g, ' ');
    const cleanDesc = String(description || '').trim().replace(/\r?\n/g, ' ');
    const cleanBody = String(body || '').trim();
    const quotedDesc = JSON.stringify(cleanDesc);
    return `---\nname: ${cleanName}\ndescription: ${quotedDesc}\n---\n\n${cleanBody}\n`;
}

async function listExtraFiles(dirPath) {
    try {
        const entries = await fsp.readdir(dirPath, { withFileTypes: true });
        return entries
            .filter((e) => e.name !== 'SKILL.md' && e.name !== 'SKILL.md.disabled' && !e.name.startsWith('.'))
            .map((e) => ({ name: e.name, isDir: e.isDirectory() }))
            .sort((a, b) => a.name.localeCompare(b.name));
    } catch (_) {
        return [];
    }
}

async function readSkillFromDir(sourceCfg, folderName, includeContent = false) {
    const skillDir = path.join(sourceCfg.dir, folderName);
    const activeFile = path.join(skillDir, 'SKILL.md');
    const disabledFile = path.join(skillDir, 'SKILL.md.disabled');

    let filePath = null;
    let enabled = true;
    if (fs.existsSync(activeFile)) {
        filePath = activeFile;
        enabled = true;
    } else if (fs.existsSync(disabledFile)) {
        filePath = disabledFile;
        enabled = false;
    } else {
        return null;
    }

    const rawContent = await fsp.readFile(filePath, 'utf8');
    const stat = await fsp.stat(filePath);
    const { frontmatter, body } = parseFrontmatter(rawContent);
    const skillName = frontmatter.name || folderName;
    const description = frontmatter.description || '';
    const thMeta = SKILL_CATALOG_TH[folderName] || SKILL_CATALOG_TH[skillName] || null;
    const category = thMeta ? thMeta.category : inferCategory(folderName, description);
    const extraFiles = await listExtraFiles(skillDir);

    const item = {
        id: folderName,
        name: skillName,
        source: sourceCfg.id,
        sourceLabel: sourceCfg.label,
        editable: sourceCfg.editable,
        enabled,
        filePath,
        dirPath: skillDir,
        description,
        category,
        icon: thMeta ? thMeta.icon : (category === 'design' ? '🎨' : category === 'media' ? '🎬' : category === 'smarthome' ? '⚡' : category === 'data' ? '📄' : '🔧'),
        titleTh: thMeta ? thMeta.titleTh : skillName,
        summaryTh: thMeta ? thMeta.summaryTh : (description || 'สกิลที่ผู้ใช้กำหนดเอง'),
        triggersTh: thMeta ? thMeta.triggersTh : '',
        examples: thMeta ? thMeta.examples : [],
        extraFiles,
        lineCount: rawContent.split('\n').length,
        updatedAt: stat.mtime.toISOString(),
    };

    if (includeContent) {
        item.rawContent = rawContent;
        item.body = body;
        item.frontmatter = frontmatter;
    }
    return item;
}

async function listAllSkills() {
    const skills = [];
    for (const sourceCfg of Object.values(SOURCES)) {
        if (!fs.existsSync(sourceCfg.dir)) continue;
        let entries = [];
        try {
            entries = await fsp.readdir(sourceCfg.dir, { withFileTypes: true });
        } catch (_) {
            continue;
        }
        for (const entry of entries) {
            if (!entry.isDirectory() && !entry.isSymbolicLink()) continue;
            if (entry.name.startsWith('.')) continue;
            try {
                const item = await readSkillFromDir(sourceCfg, entry.name, false);
                if (item) skills.push(item);
            } catch (_) {
                // Skip unreadable skill folder
            }
        }
    }

    skills.sort((a, b) => {
        const order = { config: 0, server: 1, builtin: 2 };
        if (order[a.source] !== order[b.source]) return order[a.source] - order[b.source];
        return a.id.localeCompare(b.id);
    });

    const stats = {
        total: skills.length,
        enabled: skills.filter((s) => s.enabled).length,
        disabled: skills.filter((s) => !s.enabled).length,
        editable: skills.filter((s) => s.editable).length,
        builtin: skills.filter((s) => s.source === 'builtin').length,
        bySource: {
            server: skills.filter((s) => s.source === 'server').length,
            config: skills.filter((s) => s.source === 'config').length,
            builtin: skills.filter((s) => s.source === 'builtin').length,
        },
    };

    return {
        ok: true,
        skills,
        stats,
        sources: Object.values(SOURCES).map((s) => ({
            id: s.id,
            label: s.label,
            dir: s.dir,
            editable: s.editable,
            description: s.description,
        })),
    };
}

function resolveSafeSkillDir(sourceId, skillId) {
    const sourceCfg = SOURCES[sourceId];
    if (!sourceCfg) {
        const err = new Error('ไม่พบแหล่งเก็บสกิลที่ระบุ');
        err.statusCode = 400;
        throw err;
    }
    if (!sourceCfg.editable) {
        const err = new Error('สกิล Builtin ของระบบไม่สามารถแก้ไขหรือลบได้');
        err.statusCode = 403;
        throw err;
    }
    if (!SKILL_ID_RE.test(String(skillId || ''))) {
        const err = new Error('รหัสสกิล (ID) ต้องเป็นตัวพิมพ์เล็ก ตัวเลข ขีดกลาง (-) หรือขีดล่าง (_) ความยาว 2-64 ตัวอักษร');
        err.statusCode = 400;
        throw err;
    }
    const base = path.resolve(sourceCfg.dir);
    const target = path.resolve(base, skillId);
    if (!target.startsWith(base + path.sep)) {
        const err = new Error('เส้นทางไฟล์ไม่ถูกต้อง');
        err.statusCode = 400;
        throw err;
    }
    return { sourceCfg, targetDir: target };
}

async function handleRequest(req, res, url, { readJsonBody, sendJson, serveStatic }) {
    const p = url.pathname;

    if (p === '/skills' || p === '/skills/') {
        await serveStatic(req, res, '/skills.html');
        return true;
    }

    if (req.method === 'GET' && p === '/api/skills') {
        try {
            sendJson(res, 200, await listAllSkills());
        } catch (err) {
            sendJson(res, 500, { ok: false, error: err.message });
        }
        return true;
    }

    if (req.method === 'GET' && p === '/api/skills/detail') {
        const sourceId = url.searchParams.get('source') || '';
        const skillId = url.searchParams.get('id') || '';
        const sourceCfg = SOURCES[sourceId];
        if (!sourceCfg || !SKILL_ID_RE.test(skillId)) {
            sendJson(res, 400, { ok: false, error: 'พารามิเตอร์ source หรือ id ไม่ถูกต้อง' });
            return true;
        }
        try {
            const detail = await readSkillFromDir(sourceCfg, skillId, true);
            if (!detail) {
                sendJson(res, 404, { ok: false, error: 'ไม่พบสกิลที่ระบุ' });
            } else {
                sendJson(res, 200, { ok: true, skill: detail });
            }
        } catch (err) {
            sendJson(res, 500, { ok: false, error: err.message });
        }
        return true;
    }

    if (req.method === 'POST' && p === '/api/skills/create') {
        try {
            const body = await readJsonBody(req, 512 * 1024);
            const sourceId = body.source === 'config' ? 'config' : 'server';
            const skillId = String(body.id || '').trim().toLowerCase();
            const { sourceCfg, targetDir } = resolveSafeSkillDir(sourceId, skillId);

            if (fs.existsSync(targetDir)) {
                sendJson(res, 409, { ok: false, error: `มีสกิลชื่อ "${skillId}" อยู่ใน ${sourceCfg.label} แล้ว` });
                return true;
            }

            const name = String(body.name || skillId).trim();
            const description = String(body.description || '').trim();
            const mdBody = String(body.body || '').trim();
            if (!description) {
                sendJson(res, 400, { ok: false, error: 'กรุณาระบุคำอธิบาย (description) เพื่อให้ AI รู้ว่าควรเรียกใช้สกิลนี้เมื่อใด' });
                return true;
            }

            await fsp.mkdir(targetDir, { recursive: true });
            const content = body.rawContent ? String(body.rawContent) : buildSkillMarkdown({ name, description, body: mdBody || `# ${name}\n\n${description}` });
            await fsp.writeFile(path.join(targetDir, 'SKILL.md'), content, 'utf8');
            const created = await readSkillFromDir(sourceCfg, skillId, true);
            sendJson(res, 201, { ok: true, skill: created });
        } catch (err) {
            sendJson(res, err.statusCode || 400, { ok: false, error: err.message });
        }
        return true;
    }

    if (req.method === 'POST' && p === '/api/skills/update') {
        try {
            const body = await readJsonBody(req, 1024 * 1024);
            const { sourceCfg, targetDir } = resolveSafeSkillDir(body.source, body.id);
            const activeFile = path.join(targetDir, 'SKILL.md');
            const disabledFile = path.join(targetDir, 'SKILL.md.disabled');
            const targetFile = fs.existsSync(activeFile) ? activeFile : (fs.existsSync(disabledFile) ? disabledFile : null);

            if (!targetFile) {
                sendJson(res, 404, { ok: false, error: 'ไม่พบไฟล์สกิลที่ต้องการแก้ไข' });
                return true;
            }

            let nextContent = '';
            if (typeof body.rawContent === 'string' && body.rawContent.trim()) {
                nextContent = body.rawContent;
            } else {
                nextContent = buildSkillMarkdown({
                    name: body.name || body.id,
                    description: body.description || '',
                    body: body.body || '',
                });
            }

            await fsp.writeFile(targetFile, nextContent, 'utf8');
            const updated = await readSkillFromDir(sourceCfg, body.id, true);
            sendJson(res, 200, { ok: true, skill: updated });
        } catch (err) {
            sendJson(res, err.statusCode || 400, { ok: false, error: err.message });
        }
        return true;
    }

    if (req.method === 'POST' && p === '/api/skills/toggle') {
        try {
            const body = await readJsonBody(req);
            const { sourceCfg, targetDir } = resolveSafeSkillDir(body.source, body.id);
            const activeFile = path.join(targetDir, 'SKILL.md');
            const disabledFile = path.join(targetDir, 'SKILL.md.disabled');
            const wantEnabled = Boolean(body.enabled);

            if (wantEnabled && fs.existsSync(disabledFile)) {
                await fsp.rename(disabledFile, activeFile);
            } else if (!wantEnabled && fs.existsSync(activeFile)) {
                await fsp.rename(activeFile, disabledFile);
            } else if (!fs.existsSync(activeFile) && !fs.existsSync(disabledFile)) {
                sendJson(res, 404, { ok: false, error: 'ไม่พบสกิลที่ระบุ' });
                return true;
            }

            const updated = await readSkillFromDir(sourceCfg, body.id, false);
            sendJson(res, 200, { ok: true, skill: updated });
        } catch (err) {
            sendJson(res, err.statusCode || 400, { ok: false, error: err.message });
        }
        return true;
    }

    if (req.method === 'POST' && p === '/api/skills/delete') {
        try {
            const body = await readJsonBody(req);
            const { targetDir } = resolveSafeSkillDir(body.source, body.id);
            if (!fs.existsSync(targetDir)) {
                sendJson(res, 404, { ok: false, error: 'ไม่พบโฟลเดอร์สกิลที่ระบุ' });
                return true;
            }
            await fsp.rm(targetDir, { recursive: true, force: true });
            sendJson(res, 200, { ok: true, deleted: body.id });
        } catch (err) {
            sendJson(res, err.statusCode || 400, { ok: false, error: err.message });
        }
        return true;
    }

    return false;
}

module.exports = {
    handleRequest,
    listAllSkills,
};
